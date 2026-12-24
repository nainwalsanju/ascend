"""One password protects the dashboard: this app can send applications and read job mail.

The first visit creates the password. It is stored as a salted scrypt hash in the data folder, and the session
is a signed cookie, so nothing here needs a database or an account.

Forgot it?  docker compose exec autopilot python auth.py reset
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sys
import threading
import time
from pathlib import Path

FILE = Path(os.getenv("DATA_DIR", "/app/data")) / "auth.json"
COOKIE = "ascend_session"
SESSION_SECONDS = 30 * 86400
MIN_LENGTH = 8
MAX_FAILS, LOCK_SECONDS = 5, 60

_lock = threading.Lock()
_fails: dict[str, tuple[int, float]] = {}  # client address -> (failures, time of the last one)


def _load() -> dict:
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    # A damaged file must not reopen the "create a password" page to whoever visits next, so ValueError propagates.


def _hash(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1).hex()


def configured() -> bool:
    return bool(_load().get("hash"))


def set_password(password: str, *, first: bool = False) -> None:
    """Also signs out every open session, because the signing key changes with the password."""
    if len(password) < MIN_LENGTH:
        raise ValueError(f"Use at least {MIN_LENGTH} characters.")
    with _lock:
        if first and configured():
            raise PermissionError("A password is already set.")
        salt = secrets.token_hex(16)
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps({"salt": salt, "hash": _hash(password, salt), "key": secrets.token_hex(32)}), encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(FILE)


def check_password(password: str, client: str) -> bool:
    """Raises PermissionError while this address is locked out after repeated wrong passwords."""
    with _lock:
        count, last = _fails.get(client, (0, 0.0))
        if count >= MAX_FAILS and time.time() - last < LOCK_SECONDS:
            raise PermissionError("Too many wrong passwords. Wait a minute and try again.")
        saved = _load()
        ok = bool(saved.get("hash")) and hmac.compare_digest(_hash(password, saved["salt"]), saved["hash"])
        if ok:
            _fails.pop(client, None)
        else:
            _fails[client] = (count + 1, time.time())
        return ok


def _sign(expires: str, key: str) -> str:
    return hmac.new(bytes.fromhex(key), expires.encode(), hashlib.sha256).hexdigest()


def new_session() -> str:
    expires = str(int(time.time()) + SESSION_SECONDS)
    return f"{expires}.{_sign(expires, _load()['key'])}"


def valid_session(cookie: str | None) -> bool:
    expires, _, signature = (cookie or "").partition(".")
    key = _load().get("key")
    if not key or not expires.isdigit() or not hmac.compare_digest(signature.encode(), _sign(expires, key).encode()):
        return False
    return int(expires) > time.time()


if __name__ == "__main__":
    if sys.argv[1:] != ["reset"]:
        sys.exit("usage: python auth.py reset")
    FILE.unlink(missing_ok=True)
    print("Password removed. Open the dashboard to create a new one.")
