"""Ascend autopilot: Action Center dashboard + background workers, served on one port (8085).

With OUTREACH_ENABLED=1 it also serves the outreach engine (tracking pixel, contacts, cold email, Linki export);
its old dashboard moves to /classic. The packaged edition ships without it.
"""

from __future__ import annotations

import ipaddress
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
OUTREACH_DIR = Path(os.getenv("OUTREACH_DIR", "/app/outreach-engine"))
sys.path.insert(0, str(HERE))
sys.path.append(str(OUTREACH_DIR))

import connections  # noqa: E402
import db  # noqa: E402

connections.load()
db.init()

from fastapi import FastAPI, Request  # noqa: E402
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse  # noqa: E402

import auth  # noqa: E402
from api import router  # noqa: E402
import scheduler  # noqa: E402

OUTREACH = os.getenv("OUTREACH_ENABLED", "1") == "1" and (OUTREACH_DIR / "tracker_server.py").exists()
if OUTREACH:
    import tracker_server as legacy  # noqa: E402

    app = legacy.app
    app.title = "Ascend Action Center"
    app.router.routes = [r for r in app.router.routes if getattr(r, "path", None) != "/"]
    app.add_api_route("/classic", legacy.dashboard, methods=["GET"], response_class=HTMLResponse)
else:
    app = FastAPI(title="Ascend Action Center", docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/health")
    def health():
        return {"status": "healthy", "service": "ascend"}
app.include_router(router)


_EXTRA_HOSTS = {h.strip().lower() for h in os.getenv("ALLOWED_HOSTS", "").split(",") if h.strip()}
_TRACK_HOST = (urlsplit(os.getenv("TRACKING_BASE_URL", "")).hostname or "").lower()


def _trusted_host(host_header: str) -> bool:
    """DNS rebinding sends the attacker's own domain as Host. Only IP addresses, localhost, the public tracking
    host and names listed in ALLOWED_HOSTS pass, so opening the dashboard by IP (127.0.0.1, 192.168.x.x) keeps working."""
    try:
        host = (urlsplit("//" + host_header).hostname or "").lower()
    except ValueError:
        return False
    if host in ("localhost", "host.docker.internal") or host in _EXTRA_HOSTS or (host and host == _TRACK_HOST):
        return True
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


@app.middleware("http")
async def same_origin_writes(request: Request, call_next):
    """Any web page open in your browser could otherwise POST to 127.0.0.1:8085 (approve, submit, skip).
    Browsers label such requests; scripts and curl send no Origin and are not affected."""
    if not request.url.path.startswith("/t/") and not _trusted_host(request.headers.get("host", "")):
        return JSONResponse({"detail": "Blocked: unknown host name. Open Ascend by IP address or localhost, "
                                       "or add the name to ALLOWED_HOSTS."}, 403)
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        cross = request.headers.get("sec-fetch-site") == "cross-site"
        if cross or (origin is not None and origin.split("://", 1)[-1] != request.headers.get("host", "")):
            return JSONResponse({"detail": "Blocked: this action can only be started from the Ascend dashboard."}, 403)
    path = request.url.path
    # open without a login: the health check, the sign-in page and its two calls, and email tracking links
    if path not in ("/health", "/login", "/api/ap/auth/login", "/api/ap/auth/create") and not path.startswith("/t/") \
            and not auth.valid_session(request.cookies.get(auth.COOKIE)):
        if request.method == "GET" and not path.startswith("/api/"):
            return RedirectResponse("/login", 303)
        return JSONResponse({"detail": "Please sign in."}, 401)
    response = await call_next(request)
    if not path.startswith("/t/"):  # your answers and mail: no framing by other sites, no copies in a shared cache
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/login", response_class=HTMLResponse)
def login_page() -> str:
    page = (HERE / "login.html").read_text(encoding="utf-8")
    return page.replace("{{MODE}}", "login" if auth.configured() else "create")


@app.get("/", response_class=HTMLResponse)
def action_center() -> str:
    page = (HERE / "dashboard.html").read_text(encoding="utf-8")
    return page.replace("{{OUTREACH}}", "" if OUTREACH else "hidden")


if __name__ == "__main__":
    import uvicorn

    scheduler.start()
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8085")), log_level="warning")
