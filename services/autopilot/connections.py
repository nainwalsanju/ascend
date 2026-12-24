"""AI provider and mailbox, set from the dashboard instead of editing .env.

Values are kept in the data folder (never in the database, whose settings the dashboard reads back) and copied into
the environment, which is where llm.py and inbox.py look. A saved value wins over .env. Secrets are write-only:
`view()` says whether one is set, never what it is.
"""

from __future__ import annotations

import imaplib
import json
import os
import re
import threading
from pathlib import Path

FILE = Path(os.getenv("DATA_DIR", "/app/data")) / "connections.json"
SECRETS = {"GEMINI_API_KEY", "OPENAI_COMPAT_API_KEY", "SMTP_PASS"}
KEYS = SECRETS | {"LLM_CHAIN", "GEMINI_MODEL", "OPENAI_COMPAT_BASE_URL", "OPENAI_COMPAT_MODEL", "SMTP_USER", "IMAP_HOST"}
# One provider at a time: someone who brings their own key does not expect their resume to reach the shared free AI.
PROVIDERS = {"gemini": ("GEMINI_API_KEY",), "openai_compat": ("OPENAI_COMPAT_BASE_URL", "OPENAI_COMPAT_MODEL"), "kilo": ()}

_lock = threading.Lock()


def _read() -> dict[str, str]:
    try:
        return {k: str(v) for k, v in json.loads(FILE.read_text(encoding="utf-8")).items() if k in KEYS}
    except (FileNotFoundError, ValueError):
        return {}


def load() -> None:
    os.environ.update(_read())


def _set(key: str) -> bool:
    value = os.getenv(key, "").strip()
    return bool(value) and "your_" not in value  # .env.example placeholders do not count


def save(values: dict[str, str]) -> None:
    clean = {k: str(v).strip() for k, v in values.items() if k in KEYS}
    if any(re.search(r"[\x00-\x1f]", v) for v in clean.values()):
        raise ValueError("Values must be a single line.")
    clean = {k: v for k, v in clean.items() if v or k not in SECRETS}  # an empty secret box means "keep the saved one"
    if "LLM_CHAIN" in clean:
        provider = clean["LLM_CHAIN"]
        if provider not in PROVIDERS:
            raise ValueError("Choose one of the listed AI options.")
        missing = [k for k in PROVIDERS[provider] if not (clean.get(k) or _set(k))]
        if missing:
            raise ValueError("Paste your API key first." if provider == "gemini" else "Fill in the address and the model name.")
        base = clean.get("OPENAI_COMPAT_BASE_URL")
        if provider == "openai_compat" and base and not re.match(r"https?://", base):
            raise ValueError("The address must start with https:// (or http:// for a server on your own network).")
    with _lock:
        merged = {**_read(), **clean}
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(merged, indent=1), encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(FILE)
        os.environ.update(clean)


def ai_ready() -> bool:
    chain = [p.strip() for p in os.getenv("LLM_CHAIN", "").split(",") if p.strip()]
    return any(p in PROVIDERS and all(_set(k) for k in PROVIDERS[p]) for p in chain) or "ollama" in chain


def mail_ready() -> bool:
    return _set("SMTP_USER") and _set("SMTP_PASS")


def view() -> dict:
    chain = [p.strip() for p in os.getenv("LLM_CHAIN", "").split(",") if p.strip()]
    return {
        "ai_ready": ai_ready(), "mail_ready": mail_ready(), "chain": chain,
        "values": {k: os.getenv(k, "") for k in sorted(KEYS - SECRETS) if k == "LLM_CHAIN" or _set(k)},
        "saved_secrets": sorted(k for k in SECRETS if _set(k)),
    }


def test_mail() -> str:
    if not mail_ready():
        raise ValueError("Save your email address and app password first.")
    try:
        conn = imaplib.IMAP4_SSL(os.getenv("IMAP_HOST") or "imap.gmail.com", 993, timeout=20)
    except OSError as exc:
        raise ValueError(f"Could not reach the mail server: {exc}") from exc
    try:
        conn.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"].replace(" ", ""))
        conn.select("INBOX", readonly=True)
    except imaplib.IMAP4.error as exc:
        raise ValueError("The mailbox refused the sign-in. Use an app password, not your normal password.") from exc
    finally:
        try:
            conn.logout()
        except (OSError, imaplib.IMAP4.error):
            pass
    return "Mailbox connected (read-only)."
