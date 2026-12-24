"""SQLite storage for the autopilot: apply queue, answer bank, profile, inbox, settings, events.

Shares career_tracker.db with career-ops (jobs, job_evaluations, applications) and the
outreach engine, so the pipeline, CRM and dashboard all read one source of truth.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DB_PATH = Path(os.getenv("DB_PATH", "/app/data/career_tracker.db"))
_WRITE_LOCK = threading.RLock()

# Apply queue states, in pipeline order.
QUEUED = "QUEUED"            # picked by triage, form not fetched yet
NEEDS_INPUT = "NEEDS_INPUT"  # form fetched, some required questions need the user
READY = "READY"              # every required question answered, waiting for approval (review mode) or auto-submit
APPROVED = "APPROVED"        # user approved, submitter will send it
SUBMITTING = "SUBMITTING"
SUBMITTED = "SUBMITTED"
NEEDS_MANUAL = "NEEDS_MANUAL"  # captcha, unsupported form or validation error: finish by hand
FAILED = "FAILED"
SKIPPED = "SKIPPED"          # ineligible or rejected by the user

ALL_STATES = [QUEUED, NEEDS_INPUT, READY, APPROVED, SUBMITTING, SUBMITTED, NEEDS_MANUAL, FAILED, SKIPPED]

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, company TEXT NOT NULL, location TEXT,
    salary_min REAL, salary_max REAL, salary_raw TEXT, url TEXT, source TEXT, description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS job_evaluations (
    job_id TEXT PRIMARY KEY, final_score REAL, rating_label TEXT, comp_score INTEGER, tech_score INTEGER,
    is_tier1 INTEGER, matched_keywords TEXT, evaluated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT UNIQUE, status TEXT DEFAULT 'IDENTIFIED',
    notes TEXT, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS apply_queue (
    job_id TEXT PRIMARY KEY,
    ats TEXT, board TEXT, ats_job_id TEXT, apply_url TEXT,
    state TEXT NOT NULL DEFAULT 'QUEUED',
    fit_score REAL, fit_reason TEXT, eligibility TEXT,
    fields_json TEXT, answers_json TEXT, unresolved_json TEXT,
    attempts INTEGER DEFAULT 0, last_error TEXT, evidence_json TEXT, confirmation TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    prepared_at TEXT, approved_at TEXT, submitted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_apply_queue_state ON apply_queue(state);
CREATE TABLE IF NOT EXISTS answer_bank (
    qkey TEXT PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL,
    source TEXT DEFAULT 'user', updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS profile (
    key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS inbox_messages (
    msg_id TEXT PRIMARY KEY, uid INTEGER, from_addr TEXT, from_name TEXT, subject TEXT, snippet TEXT,
    received_at TEXT, job_id TEXT, company TEXT, category TEXT,
    needs_reply INTEGER DEFAULT 0, handled INTEGER DEFAULT 0, suggested_reply TEXT, code TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_inbox_needs ON inbox_messages(needs_reply, handled);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT DEFAULT CURRENT_TIMESTAMP,
    job_id TEXT, kind TEXT, message TEXT
);
"""

DEFAULT_SETTINGS = {
    "apply_mode": "review",          # review: you approve each application; auto: submit when READY
    "paused": "0",                   # kill switch for every background worker
    "daily_apply_limit": "10",
    "min_fit_score": "3.5",          # 1-5 fit score needed to queue a job
    "triage_batch": "40",            # jobs triaged per cycle
    "scrape_interval_hours": "12",
    "inbox_interval_minutes": "10",
    "submit_gap_seconds": "180",     # pause between two real submissions
    "allow_onsite_abroad": "0",      # queue on-site roles outside India (needs relocation + visa)
    "auto_consent": "1",             # tick privacy / data-processing consent boxes
    "extra_boards": "",              # more job boards to scan: careers-page links, separated by commas or spaces
    # job titles containing any of these are never queued
    "skip_title_words": "intern, internship, new grad, graduate program, phd, principal, distinguished, fellow, director, "
                        "head of, vp, vice president, chief, manager, lead recruiter, apprentice, junior, associate engineer, "
                        "entry level, security, research scientist, scientist, post-training, hardware, firmware, asic, fpga, "
                        "mechanical, electrical, ios, android, mobile engineer, frontend engineer, front-end, designer, "
                        "data analyst, support, sales, solutions, account",
}


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Windows bind mounts do not support WAL shared memory. TRUNCATE keeps an on-disk rollback journal, so a
    # container stopped mid-write cannot corrupt the tracker (MEMORY mode can).
    conn.execute("PRAGMA journal_mode = TRUNCATE;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn


@contextmanager
def tx() -> Iterator[sqlite3.Connection]:
    """Serialized write transaction (one writer at a time across worker threads)."""
    with _WRITE_LOCK:
        conn = connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


@contextmanager
def ro() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def init() -> None:
    with tx() as conn:
        conn.executescript(SCHEMA)
        for table, col in (("jobs", "ats_board TEXT"), ("jobs", "ats_job_id TEXT"), ("apply_queue", "submit_clicked_at TEXT")):
            try:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col}")
            except sqlite3.OperationalError:
                pass
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute("INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)", (k, v))


# ---------------------------------------------------------------- settings / profile
def get_settings() -> dict[str, str]:
    with ro() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    out = dict(DEFAULT_SETTINGS)
    out.update({r["key"]: r["value"] for r in rows})
    return out


def jobs_total() -> int:
    with ro() as conn:
        return conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]


def setting(key: str) -> str:
    return get_settings().get(key, DEFAULT_SETTINGS.get(key, ""))


def setting_int(key: str, fallback: int = 0) -> int:
    try:
        return int(float(setting(key)))
    except (TypeError, ValueError):
        return fallback


def setting_float(key: str, fallback: float = 0.0) -> float:
    try:
        return float(setting(key))
    except (TypeError, ValueError):
        return fallback


def save_settings(values: dict[str, Any]) -> None:
    with tx() as conn:
        for k, v in values.items():
            if k in DEFAULT_SETTINGS or k.startswith(("inbox_", "state_")):
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (k, str(v)),
                )


def get_profile_values() -> dict[str, str]:
    with ro() as conn:
        rows = conn.execute("SELECT key, value FROM profile").fetchall()
    return {r["key"]: r["value"] for r in rows if r["value"] is not None}


def save_profile_values(values: dict[str, Any]) -> None:
    with tx() as conn:
        for k, v in values.items():
            v = "" if v is None else str(v).strip()
            if v:
                conn.execute(
                    "INSERT INTO profile(key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
                    (k, v),
                )
            else:
                conn.execute("DELETE FROM profile WHERE key = ?", (k,))


# ---------------------------------------------------------------- answer bank
def bank_all() -> dict[str, dict]:
    with ro() as conn:
        rows = conn.execute("SELECT qkey, question, answer, source FROM answer_bank").fetchall()
    return {r["qkey"]: dict(r) for r in rows}


def bank_save(qkey: str, question: str, answer: str, source: str = "user") -> None:
    with tx() as conn:
        conn.execute(
            "INSERT INTO answer_bank(qkey, question, answer, source, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) "
            "ON CONFLICT(qkey) DO UPDATE SET question = excluded.question, answer = excluded.answer, "
            "source = excluded.source, updated_at = CURRENT_TIMESTAMP",
            (qkey, question, answer, source),
        )


def bank_delete(qkey: str) -> None:
    with tx() as conn:
        conn.execute("DELETE FROM answer_bank WHERE qkey = ?", (qkey,))


# ---------------------------------------------------------------- events
def log_event(kind: str, message: str, job_id: str | None = None) -> None:
    print(f"[autopilot:{kind}] {job_id or '-'} {message}", flush=True)
    try:
        with tx() as conn:
            conn.execute("INSERT INTO events(job_id, kind, message) VALUES (?, ?, ?)", (job_id, kind, message[:2000]))
    except sqlite3.Error:
        pass


def recent_events(limit: int = 200) -> list[dict]:
    with ro() as conn:
        rows = conn.execute("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


# ---------------------------------------------------------------- apply queue
JSON_COLUMNS = ("fields_json", "answers_json", "unresolved_json", "evidence_json")


def _decode(row: sqlite3.Row | dict) -> dict:
    d = dict(row)
    for col in JSON_COLUMNS:
        key = col.replace("_json", "")
        raw = d.pop(col, None)
        try:
            d[key] = json.loads(raw) if raw else ([] if col != "answers_json" else {})
        except (TypeError, ValueError):
            d[key] = [] if col != "answers_json" else {}
    return d


QUEUE_SELECT = """
SELECT q.*, j.title, j.company, j.location, j.url, j.salary_raw, j.source, j.description,
       e.final_score, COALESCE(a.status, 'IDENTIFIED') AS crm_status
FROM apply_queue q
JOIN jobs j ON j.id = q.job_id
LEFT JOIN job_evaluations e ON e.job_id = q.job_id
LEFT JOIN applications a ON a.job_id = q.job_id
"""


def queue_get(job_id: str) -> dict | None:
    with ro() as conn:
        row = conn.execute(QUEUE_SELECT + " WHERE q.job_id = ?", (job_id,)).fetchone()
    return _decode(row) if row else None


def queue_list(states: list[str] | None = None, limit: int = 300) -> list[dict]:
    sql = QUEUE_SELECT
    params: list[Any] = []
    if states:
        sql += f" WHERE q.state IN ({','.join('?' for _ in states)})"
        params.extend(states)
    # active applications first, so the unfiltered list is not buried under thousands of skipped jobs
    sql += " ORDER BY CASE q.state WHEN 'SKIPPED' THEN 2 WHEN 'SUBMITTED' THEN 1 ELSE 0 END, q.updated_at DESC LIMIT ?"
    params.append(limit)
    with ro() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [_decode(r) for r in rows]


def _encode(fields: dict[str, Any]) -> dict[str, Any]:
    for col in JSON_COLUMNS:
        key = col.replace("_json", "")
        if key in fields:
            fields[col] = json.dumps(fields.pop(key), ensure_ascii=False)
    return fields


def queue_update_if(job_id: str, states: tuple[str, ...] | list[str], *, unchanged_since: str | None = None,
                    **fields: Any) -> bool:
    """Updates the row only while it is still in one of `states` (and, with `unchanged_since`, nobody wrote it after
    that updated_at): the check and the write are one statement, so a worker thread cannot overwrite a state or an
    answer another thread changed in between (e.g. SUBMITTING back to APPROVED)."""
    fields = _encode(fields)
    sets = "".join(f"{c} = ?, " for c in fields)
    sql = (f"UPDATE apply_queue SET {sets}updated_at = CURRENT_TIMESTAMP "
           f"WHERE job_id = ? AND state IN ({','.join('?' for _ in states)})")
    params = [*fields.values(), job_id, *states]
    if unchanged_since is not None:
        sql += " AND updated_at IS ?"
        params.append(unchanged_since)
    with tx() as conn:
        return conn.execute(sql, params).rowcount > 0


def queue_upsert(job_id: str, **fields: Any) -> None:
    fields = _encode(fields)
    cols = ", ".join(fields)
    placeholders = ", ".join("?" for _ in fields)
    updates = ", ".join(f"{c} = excluded.{c}" for c in fields)
    sql = (
        f"INSERT INTO apply_queue (job_id{', ' + cols if cols else ''}) VALUES (?{', ' + placeholders if placeholders else ''}) "
        f"ON CONFLICT(job_id) DO UPDATE SET {updates + ', ' if updates else ''}updated_at = CURRENT_TIMESTAMP"
    )
    with tx() as conn:
        conn.execute(sql, [job_id, *fields.values()])


def queue_state_counts() -> dict[str, int]:
    with ro() as conn:
        rows = conn.execute("SELECT state, COUNT(*) AS n FROM apply_queue GROUP BY state").fetchall()
    counts = {s: 0 for s in ALL_STATES}
    counts.update({r["state"]: r["n"] for r in rows})
    return counts


def submitted_today() -> int:
    """Applications sent today: every row whose submit button was clicked today, whatever the outcome (an unclear
    result may still have reached the employer), plus rows marked submitted today."""
    with ro() as conn:
        return conn.execute(
            "SELECT COUNT(*) FROM apply_queue WHERE date(submit_clicked_at) = date('now') "
            "OR (state = ? AND date(submitted_at) = date('now'))", (SUBMITTED,)
        ).fetchone()[0]


def set_crm_status(job_id: str, status: str, note: str | None = None) -> None:
    with tx() as conn:
        conn.execute(
            """
            INSERT INTO applications (job_id, status, notes, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(job_id) DO UPDATE SET status = excluded.status,
                notes = COALESCE(excluded.notes, applications.notes), updated_at = CURRENT_TIMESTAMP
            """,
            (job_id, status, note),
        )


def job_get(job_id: str) -> dict | None:
    with ro() as conn:
        row = conn.execute(
            "SELECT j.*, e.final_score, e.matched_keywords FROM jobs j LEFT JOIN job_evaluations e ON e.job_id = j.id WHERE j.id = ?",
            (job_id,),
        ).fetchone()
    return dict(row) if row else None
