import base64
import csv
import io
import json
import os
import random
import sqlite3
import urllib.parse
from collections import defaultdict
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, RedirectResponse, Response
from pydantic import BaseModel

from answers import generate_application_answers_bundle
from dispatcher import EmailDispatcher, is_verified_recipient
from followup import FollowupManager

DB_PATH = Path(os.getenv("DB_PATH", "/app/data/career_tracker.db"))
REPORTS_DIR = Path(os.getenv("REPORTS_DIR", "/app/data/reports"))
RESUME_DIR = Path(os.getenv("RESUMES_DIR", "/app/resume"))

ALLOWED_CRM_STATUSES = {
    "IDENTIFIED",
    "TAILORED",
    "APPLIED",
    "OUTREACH_SENT",
    "INTERVIEWING",
    "OFFER",
    "REJECTED",
}

app = FastAPI(title="Ascend Command Center & Telemetry Server", version="3.0.0")

TRANSPARENT_1X1_GIF = base64.b64decode(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
)


class ContactPayload(BaseModel):
    job_id: Optional[str] = None
    company: str
    name: str
    title: Optional[str] = ""
    email: Optional[str] = ""
    linkedin_url: Optional[str] = ""


class CsvImportPayload(BaseModel):
    csv_text: str


class SendEmailPayload(BaseModel):
    outreach_id: int
    to_email: Optional[str] = None
    recipient_name: Optional[str] = None
    subject: Optional[str] = None
    plain_body: Optional[str] = None
    attach_cv: bool = True


class DigestPayload(BaseModel):
    to_email: Optional[str] = None


class ApplicationStatusPayload(BaseModel):
    job_id: str
    status: str
    notes: Optional[str] = None


def get_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
    conn.execute("PRAGMA journal_mode = MEMORY;")
    conn.execute("PRAGMA synchronous = OFF;")
    return conn


def _find_resume_pdf() -> Optional[Path]:
    candidates = sorted((RESUME_DIR / "rendercv_output").glob("*.pdf")) + sorted(RESUME_DIR.glob("*.pdf"))
    return candidates[0] if candidates else None


def _load_candidate_basics() -> dict:
    basics = {
        "name": os.getenv("CANDIDATE_NAME", "Sanjay Nainwal"),
        "email": os.getenv("CANDIDATE_EMAIL", "sanjaynainwal129@gmail.com"),
        "phone": os.getenv("CANDIDATE_PHONE", "+91 97204 23975"),
        "location": os.getenv("CANDIDATE_LOCATION", "Dehradun, India"),
        "website": os.getenv("CANDIDATE_PORTFOLIO", "https://sanjaynainwal.vercel.app"),
        "linkedin": "https://www.linkedin.com/in/sanjay-nainwal",
        "github": "https://github.com/nainwalsanju",
    }
    yaml_path = RESUME_DIR / "master_resume.yaml"
    if yaml_path.exists():
        try:
            import yaml

            data = yaml.safe_load(yaml_path.read_text(encoding="utf-8")) or {}
            cv = data.get("cv", {})
            basics["name"] = cv.get("name") or basics["name"]
            basics["email"] = cv.get("email") or basics["email"]
            basics["phone"] = cv.get("phone") or basics["phone"]
            basics["location"] = cv.get("location") or basics["location"]
            basics["website"] = cv.get("website") or basics["website"]
            for s in cv.get("social_networks") or []:
                net = (s.get("network") or "").lower()
                user = (s.get("username") or "").strip()
                if net == "linkedin" and user:
                    basics["linkedin"] = f"https://www.linkedin.com/in/{user}"
                elif net == "github" and user:
                    basics["github"] = f"https://github.com/{user}"
        except Exception:
            pass
    return basics


def _linkedin_search_links(company: str) -> dict:
    clean = (company or "").strip()
    hm_q = urllib.parse.quote(f'site:linkedin.com/in/ "{clean}" ("Engineering Manager" OR "Head of Engineering" OR "VP Engineering")')
    rec_q = urllib.parse.quote(f'site:linkedin.com/in/ "{clean}" ("Technical Recruiter" OR "Engineering Recruiter" OR "Talent Partner")')
    cto_q = urllib.parse.quote(f'site:linkedin.com/in/ "{clean}" ("CTO" OR "Co-Founder" OR "Founder")')
    return {
        "hm_search": f"https://www.google.com/search?q={hm_q}",
        "recruiter_search": f"https://www.google.com/search?q={rec_q}",
        "founder_search": f"https://www.google.com/search?q={cto_q}",
    }


@app.get("/health")
def health():
    return {"status": "healthy", "service": "ascend-command-center"}


@app.get("/t/o/{tracking_id}")
def track_open(tracking_id: str, request: Request):
    """Serves a 1x1 transparent GIF and records open telemetry."""
    user_agent = request.headers.get("user-agent", "Unknown")[:300]
    try:
        with get_db() as conn:
            conn.execute(
                """
                UPDATE outreach_logs
                SET opened_at = COALESCE(opened_at, CURRENT_TIMESTAMP),
                    open_count = open_count + 1,
                    status = CASE WHEN status = 'sent' THEN 'opened' ELSE status END,
                    last_user_agent = ?
                WHERE tracking_id = ?
                """,
                (user_agent, tracking_id),
            )
            conn.commit()
    except Exception as e:
        print(f"[Tracker Error on Open]: {e}")
    return Response(content=TRANSPARENT_1X1_GIF, media_type="image/gif")


@app.get("/t/c/{tracking_id}")
def track_click(tracking_id: str, url: str, request: Request):
    """Records click telemetry and redirects strictly to safe http/https URLs."""
    dest_url = urllib.parse.unquote(url).strip()
    parsed = urllib.parse.urlparse(dest_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Invalid redirect URL")

    user_agent = request.headers.get("user-agent", "Unknown")[:300]
    try:
        with get_db() as conn:
            conn.execute(
                """
                UPDATE outreach_logs
                SET clicked_at = COALESCE(clicked_at, CURRENT_TIMESTAMP),
                    click_count = click_count + 1,
                    last_user_agent = ?
                WHERE tracking_id = ?
                """,
                (user_agent, tracking_id),
            )
            conn.commit()
    except Exception as e:
        print(f"[Tracker Error on Click]: {e}")
    return RedirectResponse(url=dest_url, status_code=307)


@app.get("/api/stats")
def get_stats():
    """Returns outreach funnel, tracked job counts, CRM stats, and delivery configuration."""
    dispatcher = EmailDispatcher()
    try:
        with get_db() as conn:
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            total = opened = clicked = replied = sent_count = 0
            try:
                row = cursor.execute(
                    """
                    SELECT
                        COUNT(*) as total_outreach,
                        SUM(CASE WHEN status IN ('sent', 'opened', 'replied') THEN 1 ELSE 0 END) as sent_count,
                        SUM(CASE WHEN open_count > 0 THEN 1 ELSE 0 END) as opened,
                        SUM(CASE WHEN click_count > 0 THEN 1 ELSE 0 END) as clicked,
                        SUM(CASE WHEN status = 'replied' THEN 1 ELSE 0 END) as replied
                    FROM outreach_logs
                    """
                ).fetchone()
                total = row["total_outreach"] or 0
                sent_count = row["sent_count"] or 0
                opened = row["opened"] or 0
                clicked = row["clicked"] or 0
                replied = row["replied"] or 0
            except sqlite3.OperationalError:
                pass

            jobs_total = high_fit = india_jobs = remote_jobs = applied_jobs = verified_contacts = 0
            try:
                jrow = cursor.execute(
                    """
                    SELECT
                        COUNT(*) as jobs_total,
                        SUM(CASE WHEN e.final_score >= 4.0 THEN 1 ELSE 0 END) as high_fit,
                        SUM(CASE WHEN lower(j.location) LIKE '%india%' OR lower(j.location) LIKE '%bengaluru%' OR lower(j.location) LIKE '%bangalore%' OR lower(j.location) LIKE '%noida%' OR lower(j.location) LIKE '%gurugram%' OR lower(j.location) LIKE '%hyderabad%' OR lower(j.location) LIKE '%pune%' THEN 1 ELSE 0 END) as india_jobs,
                        SUM(CASE WHEN lower(j.location) LIKE '%remote%' OR lower(j.location) LIKE '%anywhere%' OR lower(j.location) LIKE '%global%' THEN 1 ELSE 0 END) as remote_jobs
                    FROM jobs j
                    JOIN job_evaluations e ON j.id = e.job_id
                    """
                ).fetchone()
                jobs_total = jrow["jobs_total"] or 0
                high_fit = jrow["high_fit"] or 0
                india_jobs = jrow["india_jobs"] or 0
                remote_jobs = jrow["remote_jobs"] or 0
            except sqlite3.OperationalError:
                pass

            try:
                applied_jobs = cursor.execute(
                    "SELECT COUNT(*) FROM applications WHERE status IN ('APPLIED', 'OUTREACH_SENT', 'INTERVIEWING', 'OFFER')"
                ).fetchone()[0]
            except sqlite3.OperationalError:
                pass

            try:
                verified_contacts = cursor.execute(
                    "SELECT COUNT(*) FROM outreach_contacts WHERE email != '' OR lower(linkedin_url) LIKE '%linkedin.com/in/%'"
                ).fetchone()[0]
            except sqlite3.OperationalError:
                pass

            remaining = dispatcher.remaining_daily_quota(conn)

            return {
                "total_outreach": total,
                "sent_count": sent_count,
                "opened": opened,
                "clicked": clicked,
                "replied": replied,
                "open_rate": f"{(opened / sent_count * 100):.1f}%" if sent_count > 0 else "0.0%",
                "click_rate": f"{(clicked / sent_count * 100):.1f}%" if sent_count > 0 else "0.0%",
                "reply_rate": f"{(replied / sent_count * 100):.1f}%" if sent_count > 0 else "0.0%",
                "jobs_total": jobs_total,
                "high_fit_jobs": high_fit,
                "india_jobs": india_jobs,
                "remote_jobs": remote_jobs,
                "applied_jobs": applied_jobs,
                "verified_contacts": verified_contacts,
                "delivery_provider": dispatcher.active_provider(),
                "daily_limit": dispatcher.daily_limit,
                "daily_remaining": remaining,
            }
    except Exception as e:
        return {"error": str(e)}


@app.get("/api/jobs")
def get_jobs(min_score: float = 3.5, region: str = "all", limit: int = 100):
    """Returns ranked jobs from SQLite with SQL-level region filtering before LIMIT."""
    try:
        with get_db() as conn:
            conn.row_factory = sqlite3.Row
            where_clauses = ["e.final_score >= ?"]
            params: list[object] = [min_score]

            if region == "india":
                where_clauses.append(
                    "("
                    "lower(j.location) LIKE '%india%' OR "
                    "lower(j.location) LIKE '%bengaluru%' OR "
                    "lower(j.location) LIKE '%bangalore%' OR "
                    "lower(j.location) LIKE '%gurugram%' OR "
                    "lower(j.location) LIKE '%noida%' OR "
                    "lower(j.location) LIKE '%delhi%' OR "
                    "lower(j.location) LIKE '%hyderabad%' OR "
                    "lower(j.location) LIKE '%pune%'"
                    ")"
                )
            elif region == "remote":
                where_clauses.append(
                    "("
                    "lower(j.location) LIKE '%remote%' OR "
                    "lower(j.location) LIKE '%anywhere%' OR "
                    "lower(j.location) LIKE '%global%'"
                    ")"
                )

            query = f"""
                SELECT j.id, j.title, j.company, j.location, j.salary_min, j.salary_max,
                       j.salary_raw, j.url, j.source, e.final_score, e.rating_label, e.matched_keywords,
                       COALESCE(a.status, 'IDENTIFIED') as crm_status
                FROM jobs j
                JOIN job_evaluations e ON j.id = e.job_id
                LEFT JOIN applications a ON j.id = a.job_id
                WHERE {' AND '.join(where_clauses)}
                ORDER BY e.final_score DESC, j.salary_max DESC, j.company ASC
                LIMIT ?
            """
            params.append(min(max(limit, 1), 300))
            rows = [dict(r) for r in conn.execute(query, params).fetchall()]
            for r in rows:
                r["linkedin_links"] = _linkedin_search_links(r.get("company") or "")
            return {"count": len(rows), "jobs": rows}
    except Exception as e:
        return {"count": 0, "jobs": [], "error": str(e)}


@app.get("/api/jobs/{job_id}/answers")
def get_job_answers(job_id: str):
    """Generates per-job portal answers & LinkedIn note for any role on demand."""
    with get_db() as conn:
        conn.row_factory = sqlite3.Row
        row = conn.execute(
            "SELECT id, company, title, url, location FROM jobs WHERE id = ?",
            (job_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Job not found")

    bundle = generate_application_answers_bundle(row["company"], row["title"], api_key=None)
    note = (
        f"Hi {row['company']} Engineering Team, saw you are hiring for {row['title']}. "
        "I build Spot Ocean/Console backend infra & SDLC AI agents at Flexera (ex-BharatPe 50M+ txn/day). Would love to connect!"
    )[:280]
    return {
        "job_id": row["id"],
        "company": row["company"],
        "role": row["title"],
        "linkedin_note": note,
        "linkedin_links": _linkedin_search_links(row["company"]),
        "answers": list(bundle.values()),
    }


@app.post("/api/applications/status")
def update_application_status(payload: ApplicationStatusPayload):
    status_val = payload.status.strip().upper()
    if status_val not in ALLOWED_CRM_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {sorted(ALLOWED_CRM_STATUSES)}")
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO applications (job_id, status, notes, updated_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(job_id) DO UPDATE SET
                status = excluded.status,
                notes = COALESCE(excluded.notes, applications.notes),
                updated_at = CURRENT_TIMESTAMP
            """,
            (payload.job_id, status_val, payload.notes),
        )
        conn.commit()
    return {"status": "ok", "job_id": payload.job_id, "crm_status": status_val}


@app.get("/api/outreach")
def get_outreach():
    """Returns outreach drafts, full email bodies, verified contact bindings, and pending follow-ups."""
    try:
        with get_db() as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                """
                SELECT o.id, o.job_id, o.company, o.job_title, o.recipient_name, o.recipient_email,
                       o.subject, o.plain_body, o.linkedin_note, o.tracking_id, o.status,
                       o.sent_at, o.open_count, o.click_count, j.url as job_url, j.location
                FROM outreach_logs o
                LEFT JOIN jobs j ON o.job_id = j.id
                ORDER BY CASE o.status WHEN 'sent' THEN 1 WHEN 'opened' THEN 2 ELSE 0 END ASC, o.id ASC
                LIMIT 60
                """
            ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                if (d.get("recipient_email") or "").startswith("engineering-recruiting@"):
                    d["recipient_email"] = ""
                d["email_verified"] = is_verified_recipient(d.get("recipient_email") or "")
                d["linkedin_links"] = _linkedin_search_links(d.get("company") or "")
                items.append(d)

            due = FollowupManager().get_due_followups()
            return {"count": len(items), "drafts": items, "due_followups": due}
    except Exception as e:
        return {"count": 0, "drafts": [], "due_followups": [], "error": str(e)}


@app.post("/api/contacts")
def save_verified_contact(payload: ContactPayload):
    email = (payload.email or "").strip()
    li_url = (payload.linkedin_url or "").strip()
    has_email = bool(email and is_verified_recipient(email))
    has_linkedin = "linkedin.com/in/" in li_url.lower()
    if email and not has_email:
        raise HTTPException(status_code=400, detail="Enter a real, non-placeholder recipient email address.")
    if not has_email and not has_linkedin:
        raise HTTPException(status_code=400, detail="Provide at least a real recipient email or a valid linkedin.com/in/ URL.")

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO outreach_contacts (job_id, company, name, title, email, linkedin_url)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (payload.job_id, payload.company.strip(), payload.name.strip(), (payload.title or "").strip(), email if has_email else "", li_url),
        )
        if has_email:
            if payload.job_id:
                conn.execute(
                    "UPDATE outreach_logs SET recipient_name = ?, recipient_email = ? WHERE job_id = ?",
                    (payload.name.strip(), email, payload.job_id),
                )
            else:
                conn.execute(
                    "UPDATE outreach_logs SET recipient_name = ?, recipient_email = ? WHERE lower(company) = lower(?) AND (recipient_email = '' OR recipient_email LIKE 'engineering-recruiting@%')",
                    (payload.name.strip(), email, payload.company.strip()),
                )
        conn.commit()
    return {"status": "saved", "company": payload.company, "email": email if has_email else "", "linkedin_url": li_url}


@app.post("/api/contacts/import")
def import_contacts_csv(payload: CsvImportPayload):
    """Bulk imports verified contacts from CSV (Apollo / Linki / manual contact export)."""
    reader = csv.DictReader(io.StringIO(payload.csv_text.strip()))
    imported = 0
    skipped = 0
    with get_db() as conn:
        for row in reader:
            norm = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            email = norm.get("email") or norm.get("work_email") or ""
            company = norm.get("company") or norm.get("organization") or ""
            name = norm.get("name") or f"{norm.get('first_name', '')} {norm.get('last_name', '')}".strip() or "Hiring Contact"
            title = norm.get("title") or ""
            li_url = norm.get("linkedin_url") or norm.get("linkedin") or ""
            has_email = bool(email and is_verified_recipient(email))
            has_linkedin = "linkedin.com/in/" in li_url.lower()
            if not company or (not has_email and not has_linkedin):
                skipped += 1
                continue
            clean_email = email if has_email else ""
            conn.execute(
                "INSERT INTO outreach_contacts (company, name, title, email, linkedin_url) VALUES (?, ?, ?, ?, ?)",
                (company, name, title, clean_email, li_url),
            )
            if has_email:
                conn.execute(
                    "UPDATE outreach_logs SET recipient_name = ?, recipient_email = ? WHERE lower(company) = lower(?) AND (recipient_email = '' OR recipient_email LIKE 'engineering-recruiting@%')",
                    (name, clean_email, company),
                )
            imported += 1
        conn.commit()
    return {"imported": imported, "skipped": skipped}


@app.post("/api/outreach/send")
def send_outreach_email(payload: SendEmailPayload):
    """Sends one verified outreach draft via Gmail SMTP or Resend API with optional PDF CV attached."""
    dispatcher = EmailDispatcher()
    if not dispatcher.is_configured():
        raise HTTPException(
            status_code=400,
            detail="Email delivery not configured. Set SMTP_USER + SMTP_PASS (Gmail App Password) or RESEND_API_KEY + RESEND_FROM_EMAIL.",
        )

    with get_db() as conn:
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT * FROM outreach_logs WHERE id = ?", (payload.outreach_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Outreach draft not found")

        if dispatcher.remaining_daily_quota(conn) <= 0:
            raise HTTPException(status_code=429, detail=f"Daily volume limit ({dispatcher.daily_limit}/day) reached.")

        to_email = (payload.to_email or row["recipient_email"] or "").strip()
        if not is_verified_recipient(to_email):
            raise HTTPException(status_code=400, detail="Valid verified recipient email required before sending.")

        rec_name = (payload.recipient_name or row["recipient_name"] or "Hiring Team").strip()
        subject = (payload.subject or row["subject"] or "").strip()
        plain_body = (payload.plain_body or row["plain_body"] or "").strip()
        _, html_body = dispatcher.inject_tracking(plain_body, row["tracking_id"], external_safe=True)
        cv_path = _find_resume_pdf() if payload.attach_cv else None

        res = dispatcher.send_email(
            to_email=to_email,
            subject=subject,
            plain_body=plain_body,
            html_body=html_body,
            attachment_path=cv_path,
        )
        if res.get("status") != "sent":
            raise HTTPException(status_code=502, detail=res.get("error") or res.get("hint") or "Send failed")

        conn.execute(
            """
            UPDATE outreach_logs
            SET recipient_name = ?, recipient_email = ?, subject = ?, plain_body = ?, html_body = ?,
                status = 'sent', sent_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (rec_name, to_email, subject, plain_body, html_body, payload.outreach_id),
        )
        if row["job_id"]:
            conn.execute(
                """
                INSERT INTO applications (job_id, status, updated_at)
                VALUES (?, 'OUTREACH_SENT', CURRENT_TIMESTAMP)
                ON CONFLICT(job_id) DO UPDATE SET status = 'OUTREACH_SENT', updated_at = CURRENT_TIMESTAMP
                """,
                (row["job_id"],),
            )
        conn.commit()
        return {"status": "sent", "to": to_email, "provider": res.get("provider"), "cv_attached": bool(cv_path)}


@app.post("/api/followups/dispatch")
def dispatch_followups():
    dispatcher = EmailDispatcher()
    if not dispatcher.is_configured():
        raise HTTPException(status_code=400, detail="Configure Gmail SMTP or Resend credentials first.")
    return FollowupManager().dispatch_due_followups(dispatcher)


@app.post("/api/digest/send")
def send_digest_now(payload: DigestPayload):
    dispatcher = EmailDispatcher()
    if not dispatcher.is_configured():
        raise HTTPException(status_code=400, detail="Configure Gmail SMTP or Resend credentials first.")

    target = (payload.to_email or os.getenv("DIGEST_TO_EMAIL") or dispatcher.smtp_user or "").strip()
    if not is_verified_recipient(target):
        raise HTTPException(status_code=400, detail="Provide a valid recipient email for the digest.")

    with get_db() as conn:
        conn.row_factory = sqlite3.Row
        india = conn.execute(
            """
            SELECT e.final_score, j.company, j.title, j.location, j.salary_raw, j.url
            FROM jobs j JOIN job_evaluations e ON j.id = e.job_id
            WHERE e.final_score >= 4.0 AND (
                lower(j.location) LIKE '%india%' OR lower(j.location) LIKE '%bengaluru%' OR lower(j.location) LIKE '%bangalore%'
            )
            ORDER BY e.final_score DESC, j.salary_max DESC LIMIT 8
            """
        ).fetchall()
        remote = conn.execute(
            """
            SELECT e.final_score, j.company, j.title, j.location, j.salary_raw, j.url
            FROM jobs j JOIN job_evaluations e ON j.id = e.job_id
            WHERE e.final_score >= 4.5 AND (
                lower(j.location) LIKE '%remote%' OR lower(j.location) LIKE '%global%'
            )
            ORDER BY e.final_score DESC, j.salary_max DESC LIMIT 8
            """
        ).fetchall()

    lines = ["Ascend Job Radar Digest", "", "=== Top India Roles ==="]
    for r in india:
        lines.append(f"- [{r['final_score']}] {r['company']} | {r['title']} ({r['location']}) {r['salary_raw']} -> {r['url']}")
    lines.extend(["", "=== Top Global / Remote Roles ==="])
    for r in remote:
        lines.append(f"- [{r['final_score']}] {r['company']} | {r['title']} ({r['location']}) {r['salary_raw']} -> {r['url']}")

    plain = "\n".join(lines)
    _, html = dispatcher.inject_tracking(plain, "digest", external_safe=True)
    res = dispatcher.send_email(target, "Ascend Job Digest — Top India & Global Remote Roles", plain, html, attachment_path=_find_resume_pdf())
    if res.get("status") != "sent":
        raise HTTPException(status_code=502, detail=res.get("error") or "Digest send failed")
    return {"status": "sent", "to": target}


def _spread_shuffled_by_company(records: list[dict]) -> list[dict]:
    """Shuffles leads inside each company bucket and interleaves companies randomly to avoid burst detection."""
    buckets: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        key = (rec.get("company") or "_unknown").strip().lower() or "_unknown"
        buckets[key].append(rec)

    for items in buckets.values():
        random.shuffle(items)

    ordered: list[dict] = []
    active_keys = [k for k, v in buckets.items() if v]
    while active_keys:
        random.shuffle(active_keys)
        next_keys: list[str] = []
        for k in active_keys:
            ordered.append(buckets[k].pop())
            if buckets[k]:
                next_keys.append(k)
        active_keys = next_keys
    return ordered


@app.get("/api/export/linki.csv")
def export_linki_csv(shuffle: int = 1, include_unverified: int = 0):
    """Exports shuffled, company-spread opportunities & contacts matching moaljumaa/linki importCsv schema."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["linkedin_url", "sales_nav_url", "email", "first_name", "last_name", "title", "company", "location", "headline", "notes"])

    records: list[dict] = []
    seen_keys: set[tuple[str, str, str]] = set()
    with get_db() as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            """
            SELECT o.company, o.job_title, o.recipient_name, o.recipient_email, o.linkedin_note, j.url, j.location,
                   c.name AS contact_name, c.title AS contact_title, c.email AS contact_email, c.linkedin_url
            FROM outreach_logs o
            LEFT JOIN jobs j ON o.job_id = j.id
            LEFT JOIN outreach_contacts c ON o.job_id = c.job_id OR lower(o.company) = lower(c.company)
            ORDER BY o.id ASC LIMIT 250
            """
        ).fetchall()
        for r in rows:
            li_url = (r["linkedin_url"] or "").strip()
            raw_email = (r["contact_email"] or r["recipient_email"] or "").strip()
            email = raw_email if is_verified_recipient(raw_email) else ""
            has_linkedin = "linkedin.com/in/" in li_url.lower()
            if not include_unverified and not has_linkedin and not email:
                continue

            full_name = (r["contact_name"] or r["recipient_name"] or "").strip()
            parts = full_name.split()
            first = parts[0] if parts and parts[0].lower() not in ("head", "hiring") else ""
            last = " ".join(parts[1:]) if first and len(parts) > 1 else ""
            company = (r["company"] or "").strip()
            title = (r["contact_title"] or r["job_title"] or "").strip()
            dedup = (li_url.lower(), email.lower(), f"{company.lower()}:{title.lower()}")
            if dedup in seen_keys:
                continue
            seen_keys.add(dedup)

            note_parts = [p for p in [(r["linkedin_note"] or "").strip(), (r["url"] or "").strip()] if p]
            headline = f"{title} @ {company}".strip(" @") if title or company else ""
            records.append(
                {
                    "linkedin_url": li_url,
                    "sales_nav_url": "",
                    "email": email,
                    "first_name": first,
                    "last_name": last,
                    "title": title,
                    "company": company,
                    "location": (r["location"] or "").strip(),
                    "headline": headline,
                    "notes": " | ".join(note_parts),
                }
            )

        extra_contacts = conn.execute(
            "SELECT company, name, title, email, linkedin_url FROM outreach_contacts ORDER BY id DESC LIMIT 250"
        ).fetchall()
        for c in extra_contacts:
            li_url = (c["linkedin_url"] or "").strip()
            raw_email = (c["email"] or "").strip()
            email = raw_email if is_verified_recipient(raw_email) else ""
            has_linkedin = "linkedin.com/in/" in li_url.lower()
            if not include_unverified and not has_linkedin and not email:
                continue
            company = (c["company"] or "").strip()
            title = (c["title"] or "").strip()
            dedup = (li_url.lower(), email.lower(), f"{company.lower()}:{title.lower()}")
            if dedup in seen_keys:
                continue
            seen_keys.add(dedup)
            parts = (c["name"] or "").strip().split()
            first = parts[0] if parts and parts[0].lower() not in ("head", "hiring") else ""
            last = " ".join(parts[1:]) if first and len(parts) > 1 else ""
            headline = f"{title} @ {company}".strip(" @") if title or company else ""
            records.append(
                {
                    "linkedin_url": li_url,
                    "sales_nav_url": "",
                    "email": email,
                    "first_name": first,
                    "last_name": last,
                    "title": title,
                    "company": company,
                    "location": "",
                    "headline": headline,
                    "notes": "",
                }
            )

    if shuffle:
        records = _spread_shuffled_by_company(records)

    for rec in records:
        writer.writerow(
            [
                rec["linkedin_url"],
                rec["sales_nav_url"],
                rec["email"],
                rec["first_name"],
                rec["last_name"],
                rec["title"],
                rec["company"],
                rec["location"],
                rec["headline"],
                rec["notes"],
            ]
        )
    return PlainTextResponse(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="ascend_linki_leads.csv"'},
    )


@app.get("/api/bookmarklet")
def get_bookmarklet():
    """Returns a client-side form prefill bookmarklet for Greenhouse/Ashby/Lever tabs."""
    basics = _load_candidate_basics()
    first, _, last = basics["name"].partition(" ")
    payload = {
        "name": basics["name"],
        "first": first,
        "last": last,
        "email": basics["email"],
        "phone": basics["phone"],
        "location": basics["location"],
        "website": basics["website"],
        "linkedin": basics["linkedin"],
        "github": basics["github"],
    }
    js = (
        "javascript:(function(){const d="
        + json.dumps(payload).replace("</", "<\\/")
        + ";function s(el,v){if(!el||!v)return;const dsc=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');"
        + "if(dsc&&dsc.set)dsc.set.call(el,v);else el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}"
        + "document.querySelectorAll('input').forEach(i=>{const k=((i.name||'')+' '+(i.id||'')+' '+(i.placeholder||'')+' '+(i.getAttribute('aria-label')||'')).toLowerCase();"
        + "if(i.type==='hidden'||i.type==='file'||i.disabled)return;"
        + "if(k.includes('first'))s(i,d.first);"
        + "else if(k.includes('last'))s(i,d.last);"
        + "else if(k.includes('name')&&!k.includes('company'))s(i,d.name);"
        + "else if(k.includes('email'))s(i,d.email);"
        + "else if(k.includes('phone')||i.type==='tel')s(i,d.phone);"
        + "else if(k.includes('linkedin'))s(i,d.linkedin);"
        + "else if(k.includes('github'))s(i,d.github);"
        + "else if(k.includes('portfolio')||k.includes('website')||k.includes('url'))s(i,d.website);"
        + "else if(k.includes('location')||k.includes('city'))s(i,d.location);});"
        + "alert('Ascend pre-filled standard fields! Upload your PDF & verify before submitting.');})();"
    )
    return {"bookmarklet": js, "profile": basics}


@app.get("/api/reports")
def get_reports():
    """Returns markdown summaries for ATS audit, outreach, and application answers."""
    files = {
        "ats_audit": RESUME_DIR / "reports" / "ats_audit_report.md",
        "interview_defense": RESUME_DIR / "reports" / "interview_defense_prep.md",
        "top_opportunities": REPORTS_DIR / "top_opportunities.md",
        "outreach_pipeline": REPORTS_DIR / "outreach_pipeline.md",
        "application_answers": REPORTS_DIR / "application_answers.md",
    }
    return {k: (p.read_text(encoding="utf-8")[:40000] if p.exists() else "") for k, p in files.items()}


@app.get("/api/resume/pdf")
def get_resume_pdf():
    """Serves the compiled 2-page master resume PDF if present."""
    pdf_path = _find_resume_pdf()
    if not pdf_path:
        raise HTTPException(status_code=404, detail="Compiled resume PDF not found")
    return FileResponse(path=str(pdf_path), media_type="application/pdf", filename=pdf_path.name)


DASHBOARD_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Ascend — AI Infra, Outreach & Career Command Center</title>
  <style>
    :root { color-scheme: dark; --bg:#0b1020; --card:#131b31; --card2:#182341; --border:#243154; --text:#e8eefc; --muted:#9fb0d6; --accent:#4cc9f0; --ok:#38d39f; --warn:#f7b955; --err:#ff6b7a; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background: var(--bg); color: var(--text); }
    .wrap { max-width: 1240px; margin: 0 auto; padding: 22px 16px; }
    header { display:flex; flex-wrap:wrap; gap:12px; align-items:center; justify-content:space-between; margin-bottom:16px; }
    h1 { font-size: 22px; margin:0; }
    .sub { color: var(--muted); font-size: 13px; margin-top:4px; }
    .actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
    .btn { display:inline-block; padding:7px 12px; border-radius:8px; border:1px solid var(--border); background:var(--card); color:var(--text); text-decoration:none; font-size:12.5px; cursor:pointer; }
    .btn.primary { background:#1c3d6e; border-color:var(--accent); }
    .btn.ok { background:#133d33; border-color:var(--ok); }
    .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-bottom:16px; }
    .kpi { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:12px; }
    .kpi .label { font-size:11.5px; color:var(--muted); }
    .kpi .val { font-size:21px; font-weight:700; margin-top:4px; color:var(--accent); }
    .tabs { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px; }
    .tab.active { background:#1c3d6e; border-color:var(--accent); }
    .panel { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:16px; overflow:auto; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { text-align:left; padding:9px 8px; border-bottom:1px solid var(--border); vertical-align:top; }
    th { color:var(--muted); font-weight:600; }
    .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:600; background:#1b2c4e; color:var(--ok); }
    .pre { white-space:pre-wrap; font-family:ui-monospace,Consolas,monospace; font-size:12px; line-height:1.5; color:#d7e2ff; }
    .card { background:var(--card2); border:1px solid var(--border); border-radius:8px; padding:12px; margin-bottom:12px; }
    input, textarea, select { background:#0d1428; color:var(--text); border:1px solid var(--border); border-radius:6px; padding:6px 8px; font-size:12.5px; }
    textarea { width:100%; min-height:105px; font-family:inherit; }
    .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:8px; }
    .muted { color:var(--muted); font-size:12px; }
    a { color: var(--accent); }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Ascend — AI Infra, Outreach & Portal Command Center</h1>
        <div class="sub" id="providerBanner">Checking delivery status...</div>
      </div>
      <div class="actions">
        <a class="btn primary" href="/api/resume/pdf" target="_blank" rel="noopener">Resume PDF</a>
        <a class="btn" href="/api/export/linki.csv" title="Shuffled, company-spread CSV formatted for Linki import (verified email or linkedin.com/in/ URL required)">Export Linki CSV</a>
        <a class="btn" href="http://192.168.1.10:3456" target="_blank" rel="noopener" title="Open Linki LinkedIn + Email Sequencer">Open Linki</a>
        <button class="btn" id="btnBookmarklet">Copy Portal Autofill JS</button>
        <button class="btn" id="btnDigest">Email Digest to Me</button>
        <button class="btn" id="btnFollowups">Run Due Follow-ups</button>
      </div>
    </header>

    <div class="kpis" id="kpis"></div>

    <div class="tabs">
      <button class="btn tab active" data-view="jobs-all">All Matched Jobs</button>
      <button class="btn tab" data-view="jobs-india">India Roles</button>
      <button class="btn tab" data-view="jobs-remote">Global Remote</button>
      <button class="btn tab" data-view="outreach-desk">Outreach & Gmail Send</button>
      <button class="btn tab" data-view="ats">ATS Audit</button>
      <button class="btn tab" data-view="answers">Portal Q&A Report</button>
      <button class="btn tab" data-view="prep">Interview Prep</button>
    </div>

    <div class="panel" id="content">Loading...</div>
  </div>

  <script>
    const CRM_OPTIONS = ['IDENTIFIED','TAILORED','APPLIED','OUTREACH_SENT','INTERVIEWING','OFFER','REJECTED'];
    let state = { stats: {}, jobsByRegion: { all: [], india: [], remote: [] }, outreach: [], reports: {}, view: 'jobs-all', openDrawerJobId: null };

    function el(tag, cls, text) {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined && text !== null) n.textContent = String(text);
      return n;
    }

    async function copyText(txt, btn) {
      try {
        await navigator.clipboard.writeText(txt);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = orig; }, 1200);
      } catch {
        prompt('Copy text:', txt);
      }
    }

    function renderKpis() {
      const s = state.stats || {};
      const banner = document.getElementById('providerBanner');
      const prov = (s.delivery_provider || 'dry_run').toUpperCase();
      banner.textContent = `Delivery Mode: ${prov} | Daily Email Quota Remaining: ${s.daily_remaining ?? 15}/${s.daily_limit ?? 15} | Verified Contacts: ${s.verified_contacts ?? 0}`;

      const root = document.getElementById('kpis');
      root.replaceChildren();
      const items = [
        ['Tracked Eng Jobs', s.jobs_total ?? 0],
        ['High-Fit (>= 4.0)', s.high_fit_jobs ?? 0],
        ['India Roles', s.india_jobs ?? 0],
        ['Remote Roles', s.remote_jobs ?? 0],
        ['Applied / Outreach', s.applied_jobs ?? 0],
        ['Emails Sent / Opens', `${s.sent_count ?? 0} / ${s.opened ?? 0}`]
      ];
      for (const [label, val] of items) {
        const card = el('div', 'kpi');
        card.appendChild(el('div', 'label', label));
        card.appendChild(el('div', 'val', val));
        root.appendChild(card);
      }
    }

    async function openJobToolkit(j, trAnchor) {
      const existing = document.getElementById('toolkit-' + j.id);
      if (existing) { existing.remove(); return; }
      document.querySelectorAll('.toolkit-row').forEach(r => r.remove());

      const tr = el('tr', 'toolkit-row');
      tr.id = 'toolkit-' + j.id;
      const td = el('td');
      td.colSpan = 8;
      const box = el('div', 'card');
      box.appendChild(el('div', '', `Loading tailored Portal Q&A & LinkedIn links for ${j.company}...`));
      td.appendChild(box);
      tr.appendChild(td);
      trAnchor.after(tr);

      const data = await fetch(`/api/jobs/${encodeURIComponent(j.id)}/answers`).then(r => r.json());
      box.replaceChildren();

      const linksRow = el('div', 'row');
      linksRow.appendChild(el('strong', '', 'LinkedIn Quick-Reach: '));
      for (const [lbl, href] of [['Find Hiring Manager', data.linkedin_links.hm_search], ['Find Recruiter', data.linkedin_links.recruiter_search], ['Find Founder/CTO', data.linkedin_links.founder_search]]) {
        const a = el('a', 'btn', lbl);
        a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
        linksRow.appendChild(a);
      }
      const copyNoteBtn = el('button', 'btn primary', 'Copy 280-char Connect Note');
      copyNoteBtn.onclick = () => copyText(data.linkedin_note, copyNoteBtn);
      linksRow.appendChild(copyNoteBtn);
      box.appendChild(linksRow);

      const notePreview = el('div', 'muted', 'LinkedIn Note: ' + data.linkedin_note);
      notePreview.style.marginTop = '6px';
      box.appendChild(notePreview);

      for (const qa of (data.answers || [])) {
        const qBox = el('div', '');
        qBox.style.marginTop = '10px';
        const qHdr = el('div', 'row');
        qHdr.appendChild(el('strong', '', qa.question));
        const cp = el('button', 'btn', 'Copy Answer');
        cp.onclick = () => copyText(qa.answer, cp);
        qHdr.appendChild(cp);
        qBox.appendChild(qHdr);
        qBox.appendChild(el('div', 'muted', qa.answer));
        box.appendChild(qBox);
      }
    }

    function renderJobs(filter) {
      const root = document.getElementById('content');
      root.replaceChildren();
      const rows = (state.jobsByRegion && state.jobsByRegion[filter]) || [];
      if (!rows.length) {
        root.appendChild(el('div', 'sub', 'No jobs matched this filter yet.'));
        return;
      }
      const tbl = el('table');
      const thead = el('thead');
      const hr = el('tr');
      for (const h of ['Score', 'Company', 'Role', 'Comp', 'Location', 'CRM', 'Apply', 'Reach & Q&A']) {
        hr.appendChild(el('th', '', h));
      }
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = el('tbody');
      for (const j of rows) {
        const tr = el('tr');
        const tdScore = el('td');
        tdScore.appendChild(el('span', 'badge', j.final_score));
        tr.appendChild(tdScore);
        tr.appendChild(el('td', '', j.company));
        tr.appendChild(el('td', '', j.title));
        const comp = j.salary_raw || (j.salary_max ? `$${Math.round(j.salary_min).toLocaleString()} - $${Math.round(j.salary_max).toLocaleString()}` : 'Market');
        tr.appendChild(el('td', '', comp));
        tr.appendChild(el('td', '', j.location || 'Remote'));

        const tdCrm = el('td');
        const sel = el('select');
        for (const st of CRM_OPTIONS) {
          const opt = el('option', '', st);
          opt.value = st;
          if ((j.crm_status || 'IDENTIFIED') === st) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.onchange = async () => {
          await fetch('/api/applications/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ job_id: j.id, status: sel.value })
          });
          j.crm_status = sel.value;
        };
        tdCrm.appendChild(sel);
        tr.appendChild(tdCrm);

        const tdLink = el('td');
        if (j.url && (j.url.startsWith('https://') || j.url.startsWith('http://'))) {
          const a = el('a', 'btn primary', 'Open Portal');
          a.href = j.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          tdLink.appendChild(a);
        } else {
          tdLink.textContent = '-';
        }
        tr.appendChild(tdLink);

        const tdTools = el('td');
        const btnTool = el('button', 'btn', 'LinkedIn + Q&A');
        btnTool.onclick = () => openJobToolkit(j, tr);
        tdTools.appendChild(btnTool);
        tr.appendChild(tdTools);

        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      root.appendChild(tbl);
    }

    function renderOutreachDesk() {
      const root = document.getElementById('content');
      root.replaceChildren();

      const importCard = el('div', 'card');
      importCard.appendChild(el('strong', '', 'Bulk Import Verified Contacts (CSV / Apollo CSV Export)'));
      importCard.appendChild(el('div', 'muted', 'Columns supported: company,name,title,email,linkedin_url (rejects placeholder emails automatically)'));
      const csvArea = el('textarea');
      csvArea.placeholder = 'company,name,title,email,linkedin_url\nCoinbase,Jane Doe,Engineering Manager,jane@coinbase.com,https://linkedin.com/in/janedoe';
      csvArea.style.marginTop = '8px';
      importCard.appendChild(csvArea);
      const importRow = el('div', 'row');
      const importBtn = el('button', 'btn primary', 'Import Contacts CSV');
      const importMsg = el('span', 'muted', '');
      importBtn.onclick = async () => {
        const res = await fetch('/api/contacts/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv_text: csvArea.value })
        }).then(r => r.json());
        importMsg.textContent = `Imported: ${res.imported ?? 0}, Skipped: ${res.skipped ?? 0}`;
        load();
      };
      importRow.appendChild(importBtn);
      importRow.appendChild(importMsg);
      importCard.appendChild(importRow);
      root.appendChild(importCard);

      if (!state.outreach.length) {
        root.appendChild(el('div', 'sub', 'No outreach drafts prepared yet.'));
        return;
      }

      for (const d of state.outreach) {
        const card = el('div', 'card');
        card.appendChild(el('strong', '', `${d.company} — ${d.job_title} (${d.location || 'Remote'}) [${d.status.toUpperCase()}]`));

        const linksRow = el('div', 'row');
        if (d.job_url) {
          const ja = el('a', 'btn', 'Job Portal'); ja.href = d.job_url; ja.target = '_blank'; ja.rel = 'noopener noreferrer';
          linksRow.appendChild(ja);
        }
        for (const [lbl, href] of [['Find Hiring Mgr', d.linkedin_links.hm_search], ['Find Recruiter', d.linkedin_links.recruiter_search]]) {
          const a = el('a', 'btn', lbl); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
          linksRow.appendChild(a);
        }
        const cpLi = el('button', 'btn', 'Copy LinkedIn Note');
        cpLi.onclick = () => copyText(d.linkedin_note || '', cpLi);
        linksRow.appendChild(cpLi);
        card.appendChild(linksRow);

        const recRow = el('div', 'row');
        const inName = el('input'); inName.value = d.recipient_name || ''; inName.placeholder = 'Recipient Name';
        const inEmail = el('input'); inEmail.value = d.recipient_email || ''; inEmail.placeholder = 'Verified recruiter/HM email'; inEmail.style.minWidth = '240px';
        const inSubj = el('input'); inSubj.value = d.subject || ''; inSubj.style.minWidth = '300px';
        recRow.appendChild(inName);
        recRow.appendChild(inEmail);
        recRow.appendChild(inSubj);
        card.appendChild(recRow);

        const bodyArea = el('textarea');
        bodyArea.value = d.plain_body || '';
        bodyArea.style.marginTop = '8px';
        card.appendChild(bodyArea);

        const actionRow = el('div', 'row');
        const saveBtn = el('button', 'btn', 'Save Contact');
        const sendBtn = el('button', 'btn ok', 'Send Email + CV PDF');
        const cpBodyBtn = el('button', 'btn', 'Copy Email Body');
        const statusMsg = el('span', 'muted', d.sent_at ? `Last sent: ${d.sent_at} (Opens: ${d.open_count}, Clicks: ${d.click_count})` : 'Draft ready');

        saveBtn.onclick = async () => {
          const r = await fetch('/api/contacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ job_id: d.job_id, company: d.company, name: inName.value, email: inEmail.value })
          });
          const jr = await r.json();
          statusMsg.textContent = r.ok ? `Saved verified email: ${jr.email}` : (jr.detail || 'Error');
        };
        sendBtn.onclick = async () => {
          statusMsg.textContent = 'Sending...';
          const r = await fetch('/api/outreach/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ outreach_id: d.id, to_email: inEmail.value, recipient_name: inName.value, subject: inSubj.value, plain_body: bodyArea.value, attach_cv: true })
          });
          const jr = await r.json();
          statusMsg.textContent = r.ok ? `SENT via ${jr.provider} to ${jr.to}` : (jr.detail || 'Send failed');
          if (r.ok) load();
        };
        cpBodyBtn.onclick = () => copyText(`Subject: ${inSubj.value}\n\n${bodyArea.value}`, cpBodyBtn);

        actionRow.appendChild(saveBtn);
        actionRow.appendChild(sendBtn);
        actionRow.appendChild(cpBodyBtn);
        actionRow.appendChild(statusMsg);
        card.appendChild(actionRow);
        root.appendChild(card);
      }
    }

    function renderReport(key) {
      const root = document.getElementById('content');
      root.replaceChildren();
      root.appendChild(el('div', 'pre', (state.reports && state.reports[key]) || 'Report not generated yet.'));
    }

    function render() {
      renderKpis();
      const v = state.view;
      if (v === 'jobs-all') renderJobs('all');
      else if (v === 'jobs-india') renderJobs('india');
      else if (v === 'jobs-remote') renderJobs('remote');
      else if (v === 'outreach-desk') renderOutreachDesk();
      else if (v === 'ats') renderReport('ats_audit');
      else if (v === 'answers') renderReport('application_answers');
      else if (v === 'prep') renderReport('interview_defense');
    }

    document.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.view = btn.dataset.view;
        render();
      });
    });

    document.getElementById('btnBookmarklet').onclick = async () => {
      const r = await fetch('/api/bookmarklet').then(res => res.json());
      copyText(r.bookmarklet, document.getElementById('btnBookmarklet'));
    };
    document.getElementById('btnDigest').onclick = async () => {
      const to = prompt('Enter email address to send digest to (or leave blank for DIGEST_TO_EMAIL / SMTP_USER):', '') || '';
      const r = await fetch('/api/digest/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to_email: to || null }) });
      const jr = await r.json();
      alert(r.ok ? `Digest sent to ${jr.to}` : (jr.detail || 'Not configured'));
    };
    document.getElementById('btnFollowups').onclick = async () => {
      const r = await fetch('/api/followups/dispatch', { method: 'POST' });
      const jr = await r.json();
      alert(r.ok ? `Due: ${jr.due}, Sent: ${jr.sent}, Skipped: ${jr.skipped}` : (jr.detail || 'Not configured'));
    };

    async function load() {
      const [stats, jobsAll, jobsIndia, jobsRemote, outreachRes, reports] = await Promise.all([
        fetch('/api/stats').then(r => r.json()),
        fetch('/api/jobs?min_score=3.5&region=all&limit=100').then(r => r.json()),
        fetch('/api/jobs?min_score=3.5&region=india&limit=100').then(r => r.json()),
        fetch('/api/jobs?min_score=3.5&region=remote&limit=100').then(r => r.json()),
        fetch('/api/outreach').then(r => r.json()),
        fetch('/api/reports').then(r => r.json())
      ]);
      state.stats = stats;
      state.jobsByRegion = { all: jobsAll.jobs || [], india: jobsIndia.jobs || [], remote: jobsRemote.jobs || [] };
      state.outreach = outreachRes.drafts || [];
      state.reports = reports;
      render();
    }
    load();
  </script>
</body>
</html>
"""


@app.get("/", response_class=HTMLResponse)
def dashboard():
    return HTMLResponse(content=DASHBOARD_HTML)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8085)
