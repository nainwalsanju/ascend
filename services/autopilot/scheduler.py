"""Background loops: discover -> triage -> prepare, inbox sync, and one-at-a-time submission.

Every loop honours the `paused` setting (dashboard kill switch). Submissions never retry on their own:
a failed or unclear attempt waits for you on the dashboard.
"""

from __future__ import annotations

import os
import random
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import db
import inbox
import submitter
import triage

CAREER_OPS_DIR = Path(os.getenv("CAREER_OPS_DIR", "/app/career-ops"))
TASKS = ("cycle", "discover", "screen", "triage", "prepare", "inbox", "submit")
_locks = {name: threading.Lock() for name in TASKS}
_status: dict[str, dict] = {name: {"running": False, "last_start": None, "last_end": None, "last_result": None,
                                   "last_error": None} for name in TASKS}
_started = False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def run_task(name: str, fn, *args, **kwargs):
    lock = _locks[name]
    if not lock.acquire(blocking=False):
        return {"skipped": f"{name} already running"}
    st = _status[name]
    st.update(running=True, last_start=_now())
    try:
        result = fn(*args, **kwargs)
        st.update(last_result=result, last_error=None)
        return result
    except Exception as exc:
        st.update(last_error=str(exc)[:300])
        db.log_event(name, f"error: {exc}")
        return {"error": str(exc)}
    finally:
        st.update(running=False, last_end=_now())
        lock.release()


def status() -> dict:
    return {k: dict(v) for k, v in _status.items()}


def is_running(name: str) -> bool:
    return _locks[name].locked()


# ---------------------------------------------------------------- tasks
def discover() -> dict:
    env = {**os.environ, "DATA_DIR": str(db.DB_PATH.parent), "EXTRA_BOARDS": db.setting("extra_boards")}
    proc = subprocess.run([sys.executable, "pipeline.py"], cwd=str(CAREER_OPS_DIR), env=env,
                          capture_output=True, text=True, timeout=1800)
    lines = [ln.strip() for ln in (proc.stdout or "").splitlines() if "Evaluated & Saved" in ln or "Top Tier" in ln]
    summary = "; ".join(lines) or (proc.stderr or "")[-300:]
    db.save_settings({"state_last_discover": _now()})
    db.log_event("discover", f"job scan exit {proc.returncode}: {summary}")
    return {"exit": proc.returncode, "summary": summary}


_screen_lock = threading.Lock()  # triage and prepare never run twice at once, whoever starts them


def _exclusive(fn):
    def wrapper(*args, **kwargs):
        if not _screen_lock.acquire(blocking=False):
            return {"skipped": "screening is already running"}
        try:
            return fn(*args, **kwargs)
        finally:
            _screen_lock.release()
    return wrapper


triage_jobs = _exclusive(lambda limit=None: triage.triage(limit))
prepare_jobs = _exclusive(lambda limit=None: triage.prepare_pending(limit=limit or db.setting_int("triage_batch", 40)))


@_exclusive
def screen() -> dict:
    """Screens the next batch of new jobs and fetches/answers forms for queued ones (runs every 20 minutes)."""
    return {"triage": triage.triage(), "prepare": triage.prepare_pending(limit=db.setting_int("triage_batch", 40))}


def cycle() -> dict:
    return {"discover": discover(), **screen()}


def submit_next() -> dict:
    if db.setting("paused") == "1":
        return {"skipped": "paused"}
    limit = db.setting_int("daily_apply_limit", 10)
    done = db.submitted_today()
    if done >= limit:
        return {"skipped": f"daily limit reached ({done}/{limit})"}
    candidates = [r for r in db.queue_list([db.APPROVED], limit=100) if not r.get("unresolved")]
    candidates.sort(key=lambda r: r.get("approved_at") or "")
    if not candidates and db.setting("apply_mode") == "auto":
        min_fit = db.setting_float("min_fit_score", 3.5)
        # auto mode only sends jobs the AI screen scored; jobs you queued by hand wait for your approval
        ready = [r for r in db.queue_list([db.READY], limit=300)
                 if not r.get("unresolved") and (r.get("fit_score") or 0) >= min_fit and r.get("fit_reason")
                 and r.get("eligibility") != triage.ADDED_BY_YOU]
        ready.sort(key=lambda r: -(r.get("fit_score") or 0))
        candidates = ready
    if not candidates:
        return {"skipped": "nothing to submit"}
    item = candidates[0]
    return submit_one(item["job_id"])


def submit_one(job_id: str, dry_run: bool = False) -> dict:
    item = db.queue_get(job_id)
    if not item:
        raise KeyError(job_id)
    if not dry_run:
        if item["state"] == db.SUBMITTED:
            return {"status": "SUBMITTED", "message": "already submitted"}
        if item["state"] not in (db.APPROVED, db.READY):
            return {"status": item["state"], "message": f"cannot submit from state {item['state']}"}
        if db.setting("paused") == "1":
            return {"status": item["state"], "message": "autopilot is paused"}
        limit = db.setting_int("daily_apply_limit", 10)
        if db.submitted_today() >= limit:
            return {"status": item["state"], "message": f"daily limit reached ({limit}); it stays approved for tomorrow"}
        if item.get("unresolved"):
            db.queue_update_if(job_id, (item["state"],), state=db.NEEDS_INPUT)
            return {"status": "NEEDS_INPUT", "message": "answer the open questions first"}
        if not db.queue_update_if(job_id, (item["state"],), state=db.SUBMITTING, attempts=(item.get("attempts") or 0) + 1):
            return {"status": (db.queue_get(job_id) or item)["state"], "message": "state changed meanwhile; not sent"}
    started = datetime.utcnow().isoformat(timespec="seconds")
    try:
        return submitter.run(job_id, dry_run=dry_run)
    except Exception as exc:
        error = f"{type(exc).__name__}: {str(exc)[:400]}"
        db.log_event("submit", f"error ({'dry run' if dry_run else 'submit'}): {exc}", job_id)
        if dry_run:
            db.queue_upsert(job_id, last_error=error)
            return {"status": "FAILED", "message": str(exc)[:400]}
        now = db.queue_get(job_id) or {}
        if now.get("state") == db.SUBMITTED:  # the result was already recorded; never overwrite it
            return {"status": db.SUBMITTED, "message": "submitted"}
        if (now.get("submit_clicked_at") or "") >= started:  # the click happened: it may have reached the employer
            db.queue_upsert(job_id, state=db.NEEDS_MANUAL, last_error="Error after the submit click (" + error[:200] +
                            "). Check your inbox for a confirmation before retrying.")
            return {"status": db.NEEDS_MANUAL, "message": error}
        db.queue_upsert(job_id, state=db.FAILED, last_error=error)
        return {"status": "FAILED", "message": str(exc)[:400]}


# ---------------------------------------------------------------- loops
def _loop(name: str, fn, interval_s, first_delay_s: float) -> None:
    time.sleep(first_delay_s)
    while True:
        if db.setting("paused") != "1":
            run_task(name, fn)
        time.sleep(max(30.0, interval_s()))


def _hours_since_discover() -> float:
    last = db.setting("state_last_discover")
    if not last:
        return 1e9
    try:
        return (datetime.now(timezone.utc) - datetime.fromisoformat(last)).total_seconds() / 3600
    except ValueError:
        return 1e9


def recover_interrupted() -> None:
    for item in db.queue_list([db.SUBMITTING], limit=100):
        db.queue_upsert(item["job_id"], state=db.NEEDS_MANUAL,
                        last_error="Interrupted while submitting. Check your inbox for a confirmation before retrying.")


def start() -> None:
    global _started
    if _started or os.getenv("AUTOPILOT_SCHEDULER", "1") != "1":
        return
    _started = True
    recover_interrupted()
    interval_h = lambda: db.setting_float("scrape_interval_hours", 12) * 3600  # noqa: E731
    first_cycle = max(20.0, interval_h() - _hours_since_discover() * 3600)
    threading.Thread(target=_loop, args=("cycle", cycle, interval_h, first_cycle), daemon=True, name="cycle").start()
    threading.Thread(target=_loop, args=("screen", screen, lambda: 20 * 60, 90), daemon=True, name="screen").start()
    threading.Thread(target=_loop, args=("inbox", inbox.poll, lambda: db.setting_float("inbox_interval_minutes", 10) * 60, 15),
                     daemon=True, name="inbox").start()
    threading.Thread(target=_loop, args=("submit", submit_next,
                                         lambda: db.setting_float("submit_gap_seconds", 180) * random.uniform(0.8, 1.5), 60),
                     daemon=True, name="submit").start()
    db.log_event("scheduler", f"started; next job scan in {int(first_cycle / 60)} min")
