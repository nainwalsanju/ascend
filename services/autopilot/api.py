"""HTTP API for the Action Center dashboard (all routes under /api/ap)."""

from __future__ import annotations

import json
import threading
from collections import defaultdict
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

import answerer
import ats
import auth
import connections
import db
import inbox
import llm
import candidate as profile
import scheduler
import submitter
import triage

router = APIRouter(prefix="/api/ap")


class AnswersPayload(BaseModel):
    answers: dict[str, Any]
    remember: bool = True


class QuestionPayload(BaseModel):
    qkey: str
    question: str
    answer: str | list[str]


def _bank_text(value: Any) -> str:
    """Multi-select answers are stored as a JSON list: their options often contain commas."""
    return json.dumps(value) if isinstance(value, list) else str(value)


class DictPayload(BaseModel):
    values: dict[str, Any]


class PasswordPayload(BaseModel):
    password: str
    current: str = ""


# ---------------------------------------------------------------- sign-in
def _signed_in(request: Request) -> JSONResponse:
    res = JSONResponse({"ok": True})
    https = "https" in (request.url.scheme, request.headers.get("x-forwarded-proto", ""))
    res.set_cookie(auth.COOKIE, auth.new_session(), max_age=auth.SESSION_SECONDS, httponly=True, samesite="lax", secure=https)
    return res


def _password_ok(password: str, request: Request) -> bool:
    try:
        return auth.check_password(password, request.client.host if request.client else "")
    except PermissionError as exc:
        raise HTTPException(429, str(exc))


@router.post("/auth/create")
def auth_create(payload: PasswordPayload, request: Request):
    try:
        auth.set_password(payload.password, first=True)
    except PermissionError as exc:
        raise HTTPException(409, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return _signed_in(request)


@router.post("/auth/login")
def auth_login(payload: PasswordPayload, request: Request):
    if not _password_ok(payload.password, request):
        raise HTTPException(401, "Wrong password.")
    return _signed_in(request)


@router.post("/auth/change")
def auth_change(payload: PasswordPayload, request: Request):
    if not _password_ok(payload.current, request):
        raise HTTPException(400, "Your current password is not right.")
    try:
        auth.set_password(payload.password)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return _signed_in(request)


@router.post("/auth/logout")
def auth_logout():
    res = JSONResponse({"ok": True})
    res.delete_cookie(auth.COOKIE)
    return res


# ---------------------------------------------------------------- setup
@router.get("/setup")
def setup():
    prof = profile.effective()
    pdf = profile.resume_pdf()
    return {
        "resume": pdf.name if pdf else None,
        "ready": profile.ready(),
        "about": {k: prof.get(k, "") for k in ("first_name", "last_name", "email", "phone", "city", "state", "country", "linkedin",
                                               "github", "website", "current_company", "current_title", "years_experience")},
        "connections": connections.view(),
        "jobs_total": db.jobs_total(),
    }


@router.post("/setup/resume")
async def upload_resume(request: Request, name: str = "resume.pdf"):
    """The PDF is the raw request body, so no form-parsing library is needed."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > profile.MAX_PDF_BYTES:
            raise HTTPException(413, "That PDF is larger than 8 MB.")
    try:
        found = await run_in_threadpool(profile.save_resume_pdf, bytes(data), name)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    db.log_event("setup", "resume uploaded")
    return {"resume": profile.resume_pdf().name, "found": found}


@router.post("/setup/connections")
def save_connections(payload: DictPayload):
    try:
        connections.save(payload.values)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    llm.reset_cooldowns()
    db.log_event("setup", "connections updated: " + ", ".join(sorted(k for k in payload.values if k in connections.KEYS)))
    return connections.view()


@router.post("/setup/test/{what}")
def test_connection(what: str):
    if what == "mail":
        try:
            return {"ok": True, "message": connections.test_mail()}
        except ValueError as exc:
            raise HTTPException(400, str(exc))
    if what == "ai":
        if not connections.ai_ready():
            raise HTTPException(400, "Choose an AI and save it first.")
        llm.reset_cooldowns()
        if llm.complete("Reply with the single word OK.", "Are you there?", max_tokens=200, timeout=40):
            return {"ok": True, "message": f"AI connected ({llm.status()['last']['model']})."}
        raise HTTPException(400, "The AI did not answer. " + llm.explain(llm.status()["last"]["error"] or ""))
    raise HTTPException(404, "unknown test")


def _bg(name: str, fn, *args, **kwargs) -> dict:
    if scheduler.is_running(name):
        busy = "the browser is busy with another application; try again in a minute" if name == "submit" else f"{name} is already running"
        return {"skipped": busy}
    threading.Thread(target=scheduler.run_task, args=(name, fn, *args), kwargs=kwargs, daemon=True).start()
    return {"started": name}


def _card(item: dict) -> dict:
    """Queue row trimmed for list views."""
    return {
        "job_id": item["job_id"], "title": item.get("title"), "company": item.get("company"),
        "location": item.get("location"), "url": item.get("url"), "apply_url": item.get("apply_url"),
        "ats": item.get("ats"), "state": item.get("state"), "fit_score": item.get("fit_score"),
        "fit_reason": item.get("fit_reason"), "eligibility": item.get("eligibility"), "salary": item.get("salary_raw"),
        "unresolved": len(item.get("unresolved") or []), "answered": len(item.get("answers") or {}),
        "last_error": item.get("last_error"), "updated_at": item.get("updated_at"), "submitted_at": item.get("submitted_at"),
        "crm_status": item.get("crm_status"), "evidence": item.get("evidence") or [],
        "submit_clicked_at": item.get("submit_clicked_at"),
        "manual_steps": [f["label"] for f in item.get("fields") or [] if f.get("type") == "manual" and f.get("required")],
    }


# ---------------------------------------------------------------- overview
@router.get("/summary")
def summary():
    counts = db.queue_state_counts()
    with db.ro() as conn:
        replies = conn.execute("SELECT COUNT(*) FROM inbox_messages WHERE needs_reply = 1 AND handled = 0").fetchone()[0]
        crm = {r[0]: r[1] for r in conn.execute("SELECT status, COUNT(*) FROM applications GROUP BY status").fetchall()}
    questions = sum(1 for q in open_questions() if not q["ai_retry"])  # only what truly needs you
    missing_profile = [f["label"] for f in profile.form_view() if f["missing"] and f["group"] != "Voluntary self-ID"]
    return {
        "needs_you": {
            "replies": replies,
            "questions": questions,
            "approve": counts.get(db.READY, 0) if db.setting("apply_mode") == "review" else 0,
            "manual": counts.get(db.NEEDS_MANUAL, 0) + counts.get(db.FAILED, 0),
            "profile_missing": len(missing_profile),
        },
        "queue": counts,
        "crm": crm,
        "jobs_total": db.jobs_total(),
        "setup_ready": profile.ready() and connections.ai_ready(),
        "mail_ready": connections.mail_ready(),
        "submitted_today": db.submitted_today(),
        "settings": db.get_settings(),
        "llm": llm.status(),
        "tasks": scheduler.status(),
        "resume_pdf": profile.resume_pdf().name if profile.resume_pdf() else None,
        "missing_profile": missing_profile,
    }


@router.get("/events")
def events(limit: int = 150):
    return db.recent_events(min(limit, 500))


# ---------------------------------------------------------------- queue
@router.get("/queue")
def queue(state: Optional[str] = None, limit: int = 200):
    states = [s.strip().upper() for s in state.split(",")] if state else None
    return [_card(i) for i in db.queue_list(states, limit=min(limit, 500))]


@router.get("/queue/{job_id}")
def queue_item(job_id: str):
    item = db.queue_get(job_id)
    if not item:
        raise HTTPException(404, "not in queue")
    item["description"] = (item.get("description") or "")[:3000]
    return item


@router.post("/queue/{job_id}/answers")
def save_answers(job_id: str, payload: AnswersPayload):
    item = db.queue_get(job_id)
    if not item:
        raise HTTPException(404, "not in queue")
    if item["state"] in (db.SUBMITTING, db.SUBMITTED):
        raise HTTPException(400, "This application was already sent; its answers can no longer change.")
    fields = {f["key"]: f for f in item.get("fields") or []}
    answers = dict(item.get("answers") or {})
    job = db.job_get(job_id) or {}
    scoped = answerer.with_form_country(job, list(fields.values()))
    for key, value in payload.answers.items():
        f = fields.get(key)
        if not f:
            continue
        if value in (None, "", []):
            answers.pop(key, None)
            continue
        coerced = answerer._coerce(f, value)
        if coerced is None:
            raise HTTPException(400, f"'{value}' is not a valid choice for: {f['label']}")
        qk = answerer.bank_key(f["label"], scoped)
        answers[key] = {"label": f["label"], "type": f["type"], "required": f.get("required", False),
                        "options": f.get("options") or [], "qkey": qk, "value": coerced, "source": "user"}
        if payload.remember:
            db.bank_save(qk, f["label"], _bank_text(coerced))
    answers, unresolved = answerer.resolve(job, item.get("fields") or [], answers, use_llm=False,
                                           prior_unresolved=item.get("unresolved"))
    state = item["state"]
    if state in (db.NEEDS_INPUT, db.READY, db.QUEUED, db.APPROVED):  # your own edits keep your approval
        state = db.NEEDS_INPUT if unresolved else (db.APPROVED if state == db.APPROVED else db.READY)
    if not db.queue_update_if(job_id, (item["state"],), answers=answers, unresolved=unresolved, state=state):
        raise HTTPException(409, "This application changed while you were editing (it may be sending). Reload and try again.")
    if payload.remember:
        triage.refresh_needs_input()
    return db.queue_get(job_id)


@router.post("/queue/{job_id}/approve")
def approve(job_id: str):
    item = db.queue_get(job_id)
    if not item:
        raise HTTPException(404, "not in queue")
    if item["state"] == db.SUBMITTED:
        raise HTTPException(400, "Already submitted.")
    if item.get("unresolved"):
        raise HTTPException(400, "Answer the open questions first.")
    approvable = (db.READY, db.APPROVED, db.NEEDS_MANUAL, db.FAILED)
    if item["state"] not in approvable or not item.get("fields"):
        raise HTTPException(400, f"Cannot approve from {item['state']}: the form must be fetched and fully answered first.")
    if not db.queue_update_if(job_id, approvable, state=db.APPROVED,
                              approved_at=datetime.utcnow().isoformat(timespec="seconds"), last_error=None):
        raise HTTPException(409, "This application changed meanwhile. Reload and try again.")
    db.log_event("approve", "approved for submission", job_id)
    return {"ok": True}


@router.post("/queue/{job_id}/submit-now")
def submit_now(job_id: str):
    approve(job_id)
    return _bg("submit", scheduler.submit_one, job_id)


@router.post("/queue/{job_id}/dry-run")
def dry_run(job_id: str):
    if not db.queue_get(job_id):
        raise HTTPException(404, "not in queue")
    return _bg("submit", scheduler.submit_one, job_id, dry_run=True)


@router.post("/queue/{job_id}/skip")
def skip(job_id: str):
    skippable = tuple(s for s in db.ALL_STATES if s not in (db.SUBMITTING, db.SUBMITTED))
    if not db.queue_update_if(job_id, skippable, state=db.SKIPPED, eligibility="skipped by you"):
        raise HTTPException(400, "Not in the queue, or already sent.")
    db.log_event("skip", "skipped by you", job_id)
    return {"ok": True}


@router.post("/queue/{job_id}/mark-submitted")
def mark_submitted(job_id: str):
    db.queue_upsert(job_id, state=db.SUBMITTED, submitted_at=datetime.utcnow().isoformat(timespec="seconds"),
                    confirmation="marked as submitted by you", last_error=None)
    db.set_crm_status(job_id, "APPLIED", "submitted manually")
    db.log_event("submit", "marked submitted by you", job_id)
    return {"ok": True}


@router.post("/queue/{job_id}/reprepare")
def reprepare(job_id: str):
    try:
        return triage.prepare_one(job_id, regenerate=True)
    except KeyError:
        raise HTTPException(404, "not in queue")
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.post("/jobs/{job_id}/enqueue")
def enqueue(job_id: str):
    try:
        return triage.enqueue(job_id)
    except KeyError:
        raise HTTPException(404, "job not found")
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/jobs")
def jobs(q: str = "", limit: int = 150, include_queued: int = 0):
    sql = """
        SELECT j.id, j.title, j.company, j.location, j.salary_raw, j.url, j.source, e.final_score,
               q.state AS queue_state, q.eligibility, COALESCE(a.status, 'IDENTIFIED') AS crm_status
        FROM jobs j LEFT JOIN job_evaluations e ON e.job_id = j.id
        LEFT JOIN apply_queue q ON q.job_id = j.id
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE 1 = 1
    """
    params: list[Any] = []
    if q:
        sql += " AND (lower(j.title) LIKE ? OR lower(j.company) LIKE ? OR lower(j.location) LIKE ?)"
        params += [f"%{q.lower()}%"] * 3
    if not include_queued:
        sql += " AND (q.state IS NULL OR q.state = 'SKIPPED')"
    sql += " ORDER BY e.final_score DESC, j.salary_max DESC LIMIT ?"
    params.append(min(limit, 500))
    with db.ro() as conn:
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    for r in rows:
        r["supported"] = bool(ats.detect(r))
    return rows


# ---------------------------------------------------------------- open questions (answer once, reuse everywhere)
PROFILE_BY_KEY = {f["key"]: f for f in profile.PROFILE_FIELDS}
COUNTRY_NAMES = {"india": "India", "us": "US", "other": "outside India/US", "unknown": "location-unclear"}


def open_questions() -> list[dict]:
    """Open questions grouped so each is answered once. Questions that a profile fact answers
    (work authorization, salary, notice period...) are shown as that profile question, because the
    rules turn one profile fact into the right answer for each job's country and wording."""
    grouped: dict[str, dict] = {}
    jobs_by_q: dict[str, list] = defaultdict(list)
    reasons_by_q: dict[str, set] = defaultdict(set)
    for item in db.queue_list([db.NEEDS_INPUT], limit=500):
        for u in item.get("unresolved") or []:
            reason = u.get("reason") or ""
            pf = PROFILE_BY_KEY.get(reason.split(":", 1)[1]) if reason.startswith("profile:") else None
            if pf:
                qk = f"profile:{pf['key']}"
                g = grouped.setdefault(qk, {"qkey": qk, "label": pf["label"], "type": "select" if pf.get("options") else "text",
                                            "options": pf.get("options") or [], "reason": reason, "profile_key": pf["key"],
                                            "asked_as": [], "jobs": []})
                if u["label"] not in g["asked_as"]:
                    g["asked_as"].append(u["label"])
            else:
                qk = u.get("qkey") or answerer.qkey(u["label"])
                label = u["label"]
                if "@" in qk:
                    label = f"{label} (for {COUNTRY_NAMES.get(qk.rsplit('@', 1)[1], 'these')} jobs)"
                g = grouped.setdefault(qk, {"qkey": qk, "label": label, "type": u["type"], "options": u.get("options") or [],
                                            "reason": reason, "jobs": []})
                if u.get("options") and not g["options"]:
                    g["options"] = u["options"]
            jobs_by_q[qk].append({"job_id": item["job_id"], "company": item.get("company"), "title": item.get("title"),
                                  "key": u["key"]})
            reasons_by_q[qk].add(reason)
    for qk, g in grouped.items():
        g["jobs"] = jobs_by_q[qk]
        g["count"] = len({j["job_id"] for j in g["jobs"]})
        # the free AI retries these on its own; a group where any job truly needs you stays yours
        g["ai_retry"] = reasons_by_q[qk] == {answerer.AI_UNAVAILABLE}
    return sorted(grouped.values(), key=lambda g: (g["ai_retry"], not g.get("profile_key"), -g["count"]))


@router.get("/questions")
def questions():
    return open_questions()


@router.post("/questions")
def answer_question(payload: QuestionPayload):
    """Saves your answer (to the profile, or to the answer bank) and applies it to every waiting application."""
    if payload.qkey.startswith("profile:"):
        key = payload.qkey.split(":", 1)[1]
        if key not in PROFILE_BY_KEY or isinstance(payload.answer, list):
            raise HTTPException(400, "unknown profile item")
        db.save_profile_values({key: payload.answer})
    else:
        db.bank_save(payload.qkey, payload.question, _bank_text(payload.answer))
    updated = triage.refresh_needs_input()
    remaining = [g for g in open_questions() if g["qkey"] == payload.qkey]
    if remaining:  # value did not match some job's options: tell the user which
        opts = remaining[0].get("options") or []
        return {"ok": False, "updated": updated,
                "message": f"Saved, but it does not match the options for {remaining[0]['count']} job(s): {', '.join(opts[:10])}"}
    return {"ok": True, "updated": updated}


@router.get("/bank")
def bank():
    return sorted(db.bank_all().values(), key=lambda r: r["question"].lower())


@router.delete("/bank/{qkey}")
def bank_delete(qkey: str):
    db.bank_delete(qkey)
    return {"ok": True}


# ---------------------------------------------------------------- profile & settings
@router.get("/profile")
def get_profile():
    return {"fields": profile.form_view(), "resume_pdf": profile.resume_pdf().name if profile.resume_pdf() else None}


@router.post("/profile")
def save_profile(payload: DictPayload):
    allowed = {f["key"] for f in profile.PROFILE_FIELDS}
    db.save_profile_values({k: v for k, v in payload.values.items() if k in allowed})
    return {"ok": True, "updated": triage.refresh_needs_input()}


@router.get("/settings")
def get_settings():
    return db.get_settings()


@router.post("/settings")
def save_settings(payload: DictPayload):
    values = {k: v for k, v in payload.values.items() if k in db.DEFAULT_SETTINGS}
    if "apply_mode" in values and values["apply_mode"] not in ("review", "auto"):
        raise HTTPException(400, "apply_mode must be review or auto")
    db.save_settings(values)
    db.log_event("settings", ", ".join(f"{k}={v}" for k, v in values.items()))
    return db.get_settings()


# ---------------------------------------------------------------- inbox
@router.get("/inbox")
def inbox_list(filter: str = "needs_reply", limit: int = 100):
    sql = "SELECT * FROM inbox_messages"
    if filter == "needs_reply":
        sql += " WHERE needs_reply = 1 AND handled = 0"
    elif filter == "open":
        sql += " WHERE handled = 0"
    sql += " ORDER BY received_at DESC LIMIT ?"
    with db.ro() as conn:
        rows = [dict(r) for r in conn.execute(sql, (min(limit, 500),)).fetchall()]
    for r in rows:
        mid = (r.get("msg_id") or "").strip("<>")
        r["gmail_link"] = f"https://mail.google.com/mail/u/0/#search/rfc822msgid%3A{mid}"
    return rows


@router.post("/inbox/{msg_id:path}/done")
def inbox_done(msg_id: str):
    with db.tx() as conn:
        conn.execute("UPDATE inbox_messages SET handled = 1 WHERE msg_id = ?", (msg_id,))
    return {"ok": True}


@router.post("/inbox/{msg_id:path}/draft")
def inbox_draft(msg_id: str):
    try:
        return {"draft": inbox.draft_reply(msg_id)}
    except KeyError:
        raise HTTPException(404, "message not found")


# ---------------------------------------------------------------- manual triggers & evidence
@router.post("/run/{task}")
def run(task: str):
    fns = {"cycle": scheduler.cycle, "discover": scheduler.discover, "screen": scheduler.screen, "triage": scheduler.triage_jobs,
           "prepare": scheduler.prepare_jobs, "inbox": inbox.poll, "submit": scheduler.submit_next}
    if task not in fns:
        raise HTTPException(404, "unknown task")
    return _bg(task, fns[task])


@router.get("/evidence/{name}")
def evidence(name: str):
    base = submitter.EVIDENCE_DIR.resolve()
    if not name or "\x00" in name or "/" in name or "\\" in name or name in (".", ".."):
        raise HTTPException(404, "not found")
    try:
        path = (base / name).resolve()
    except (OSError, ValueError):
        raise HTTPException(404, "not found")
    if path.parent != base or not path.is_file():
        raise HTTPException(404, "not found")
    return FileResponse(path)
