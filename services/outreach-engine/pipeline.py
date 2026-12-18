import os
import sqlite3
import sys
import urllib.parse
import uuid
from pathlib import Path
from composer import OutreachComposer
from dispatcher import EmailDispatcher
from followup import FollowupManager

DB_PATH = Path(os.getenv("DB_PATH", "/app/data/career_tracker.db"))
REPORTS_DIR = Path(os.getenv("REPORTS_DIR", "/app/data/reports"))


def init_outreach_schema():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
    conn.execute("PRAGMA journal_mode = MEMORY;")
    conn.execute("PRAGMA synchronous = OFF;")
    with conn:
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                company TEXT NOT NULL,
                location TEXT,
                salary_min REAL,
                salary_max REAL,
                salary_raw TEXT,
                url TEXT,
                source TEXT,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS job_evaluations (
                job_id TEXT PRIMARY KEY,
                final_score REAL,
                rating_label TEXT,
                comp_score INTEGER,
                tech_score INTEGER,
                is_tier1 INTEGER,
                matched_keywords TEXT,
                evaluated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(job_id) REFERENCES jobs(id)
            );
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS outreach_contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT,
                company TEXT NOT NULL,
                name TEXT NOT NULL,
                title TEXT,
                email TEXT,
                linkedin_url TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(job_id) REFERENCES jobs(id)
            );
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS outreach_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT,
                company TEXT NOT NULL,
                job_title TEXT NOT NULL,
                recipient_name TEXT NOT NULL,
                recipient_email TEXT,
                channel TEXT NOT NULL,
                subject TEXT,
                plain_body TEXT,
                html_body TEXT,
                linkedin_note TEXT,
                tracking_id TEXT UNIQUE,
                sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                opened_at TIMESTAMP,
                open_count INTEGER DEFAULT 0,
                clicked_at TIMESTAMP,
                click_count INTEGER DEFAULT 0,
                last_user_agent TEXT,
                status TEXT DEFAULT 'drafted',
                FOREIGN KEY(job_id) REFERENCES jobs(id)
            );
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS followup_schedules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                outreach_log_id INTEGER,
                step_number INTEGER,
                due_date DATE,
                step_label TEXT,
                status TEXT DEFAULT 'pending',
                completed_at TIMESTAMP,
                FOREIGN KEY(outreach_log_id) REFERENCES outreach_logs(id)
            );
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS applications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT UNIQUE,
                status TEXT DEFAULT 'IDENTIFIED',
                notes TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(job_id) REFERENCES jobs(id)
            );
        """)
        conn.commit()


def run_outreach_generation():
    print("=" * 66)
    print("   ASCEND-OUTREACH: EXECUTIVE OUTREACH & TELEMETRY ENGINE       ")
    print("=" * 66)
    init_outreach_schema()

    conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    # Select balanced top high-signal opportunities across India + Global Remote
    cursor.execute("""
        SELECT j.id, j.title, j.company, j.location, j.url, j.salary_raw, e.final_score, e.matched_keywords, j.description
        FROM jobs j
        JOIN job_evaluations e ON j.id = e.job_id
        WHERE e.final_score >= 4.0
          AND (
            lower(j.location) LIKE '%india%' OR lower(j.location) LIKE '%bengaluru%'
            OR lower(j.location) LIKE '%bangalore%' OR lower(j.location) LIKE '%noida%'
            OR lower(j.location) LIKE '%gurugram%' OR lower(j.location) LIKE '%hyderabad%'
            OR lower(j.location) LIKE '%pune%'
          )
        ORDER BY e.final_score DESC, j.salary_max DESC
        LIMIT 6
    """)
    india_top = [dict(row) for row in cursor.fetchall()]

    cursor.execute("""
        SELECT j.id, j.title, j.company, j.location, j.url, j.salary_raw, e.final_score, e.matched_keywords, j.description
        FROM jobs j
        JOIN job_evaluations e ON j.id = e.job_id
        WHERE e.final_score >= 4.0
        ORDER BY e.final_score DESC, j.salary_max DESC
        LIMIT 12
    """)
    global_pool = [dict(row) for row in cursor.fetchall()]

    top_jobs = []
    seen_ids = set()
    for row in india_top + global_pool:
        if row["id"] not in seen_ids and len(top_jobs) < 12:
            seen_ids.add(row["id"])
            top_jobs.append(row)

    if not top_jobs:
        cursor.execute("""
            SELECT j.id, j.title, j.company, j.location, j.url, j.salary_raw, e.final_score, e.matched_keywords, j.description
            FROM jobs j
            JOIN job_evaluations e ON j.id = e.job_id
            ORDER BY e.final_score DESC
            LIMIT 10
        """)
        top_jobs = [dict(row) for row in cursor.fetchall()]

    if not top_jobs:
        print("[Info] Database has no scraped jobs yet. Run career-ops first to populate live roles.")
        return

    print(f"[Info] Found {len(top_jobs)} high-signal opportunities for outreach & answers.")

    composer = OutreachComposer()
    dispatcher = EmailDispatcher()
    followup_mgr = FollowupManager()

    outreach_records = []

    for job in top_jobs:
        job_id = job["id"]
        company = job["company"]
        role = job["title"]

        cursor.execute(
            "SELECT name, email, linkedin_url FROM outreach_contacts WHERE job_id = ? OR lower(company) = lower(?) ORDER BY job_id DESC, id DESC LIMIT 1",
            (job_id, company),
        )
        saved_contact = cursor.fetchone()

        cursor.execute(
            "SELECT id, subject, plain_body, recipient_name, recipient_email, linkedin_note, tracking_id, status FROM outreach_logs WHERE job_id = ? LIMIT 1",
            (job_id,),
        )
        existing = cursor.fetchone()
        if existing:
            rec_email = existing["recipient_email"] or ""
            if rec_email.startswith("engineering-recruiting@"):
                rec_email = ""
            outreach_records.append(
                {
                    "company": company,
                    "role": role,
                    "location": job.get("location", ""),
                    "score": job["final_score"],
                    "subject": existing["subject"],
                    "plain_body": existing["plain_body"] or "",
                    "contact": existing["recipient_name"] or f"Head of Engineering ({company})",
                    "recipient_email": rec_email,
                    "linkedin_note": existing["linkedin_note"],
                    "tracking_id": existing["tracking_id"],
                    "status": existing["status"] or "drafted",
                    "url": job["url"],
                }
            )
            continue

        verified_email = saved_contact["email"] if (saved_contact and saved_contact["email"]) else ""
        contact_name = saved_contact["name"] if (saved_contact and saved_contact["name"]) else f"Head of Engineering ({company})"
        contact = {
            "name": contact_name,
            "title": f"VP / Director of Engineering, {role.split(' - ')[0]}",
            "email": verified_email,
            "linkedin": (saved_contact["linkedin_url"] if (saved_contact and saved_contact["linkedin_url"]) else f"https://www.linkedin.com/company/{company.lower().replace(' ', '-')}/people/"),
        }

        bundle = composer.compose_outreach_bundle(job, contact)
        tracking_id = str(uuid.uuid4())
        plain_body, html_body = dispatcher.inject_tracking(bundle["cold_email_body"], tracking_id)

        with conn:
            c = conn.cursor()
            c.execute(
                """
                INSERT INTO outreach_logs (
                    job_id, company, job_title, recipient_name, recipient_email,
                    channel, subject, plain_body, html_body, linkedin_note,
                    tracking_id, status
                ) VALUES (?, ?, ?, ?, ?, 'email', ?, ?, ?, ?, ?, 'drafted')
                """,
                (
                    job_id,
                    company,
                    role,
                    contact["name"],
                    verified_email,
                    bundle["cold_email_subject"],
                    plain_body,
                    html_body,
                    bundle["linkedin_connection_note"],
                    tracking_id,
                ),
            )
            outreach_log_id = c.lastrowid
            conn.commit()

        followup_mgr.schedule_cadence(outreach_log_id)

        outreach_records.append(
            {
                "company": company,
                "role": role,
                "location": job.get("location", ""),
                "score": job["final_score"],
                "subject": bundle["cold_email_subject"],
                "plain_body": plain_body,
                "contact": contact["name"],
                "recipient_email": verified_email,
                "linkedin_note": bundle["linkedin_connection_note"],
                "tracking_id": tracking_id,
                "status": "drafted",
                "url": job["url"],
            }
        )

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "outreach_pipeline.md"
    mode_label = f"{dispatcher.active_provider().upper()} READY (Verified-Contact Guard ON)" if dispatcher.is_configured() else "SAFE DRAFT (DRY_RUN)"
    with open(report_path, "w", encoding="utf-8") as f:
        f.write("# Executive Outreach & Follow-up Telemetry Pipeline\n\n")
        f.write(
            f"**Generated Outreach Drafts:** `{len(outreach_records)}` | **Mode:** `{mode_label}`\n\n"
        )
        f.write("---\n\n")
        for rec in outreach_records:
            hm_q = urllib.parse.quote(f'site:linkedin.com/in/ "{rec["company"]}" ("Engineering Manager" OR "Head of Engineering" OR "VP Engineering")')
            rec_q = urllib.parse.quote(f'site:linkedin.com/in/ "{rec["company"]}" ("Technical Recruiter" OR "Talent Partner")')
            f.write(f"## {rec['company']} — {rec['role']} (`{rec.get('location') or 'Remote'}` | Fit: `{rec['score']}`)\n")
            if rec.get("url"):
                f.write(f"- **Apply Link:** {rec['url']}\n")
            f.write(f"- **Target Contact:** {rec['contact']} | **Email:** `{rec.get('recipient_email') or 'Not set (add verified email in dashboard)'}` | **Status:** `{rec.get('status', 'drafted')}`\n")
            f.write(f"- **Find People on LinkedIn:** [Hiring Managers](https://www.google.com/search?q={hm_q}) | [Technical Recruiters](https://www.google.com/search?q={rec_q})\n")
            f.write(f"- **Email Subject:** `{rec['subject']}`\n")
            f.write(f"- **Tracking ID:** `{rec['tracking_id']}`\n")
            f.write("- **LinkedIn Connection Note (280 chars):**\n")
            f.write(f"> {rec['linkedin_note']}\n\n")
            f.write("---\n\n")

    print(f"\n[Success] Prepared {len(outreach_records)} outreach drafts ({mode_label}).")
    print(f"[Success] Executive outreach report saved to: {report_path}")

    from answers import export_application_answers_report

    answers_report_path = REPORTS_DIR / "application_answers.md"
    export_application_answers_report(outreach_records[:12], answers_report_path)
    print(f"[Success] Application form auto-answers saved to: {answers_report_path}")

    followup_res = followup_mgr.dispatch_due_followups(dispatcher)
    if followup_res.get("sent"):
        print(f"[Followup] Dispatched {followup_res['sent']} due follow-up emails.")

    digest_to = os.getenv("DIGEST_TO_EMAIL", "").strip()
    if digest_to and os.getenv("AUTO_SELF_DIGEST", "false").lower() == "true" and dispatcher.is_configured():
        digest_lines = [
            f"Ascend 12h Job & Outreach Summary ({len(outreach_records)} top roles):",
            "",
        ]
        for rec in outreach_records[:10]:
            digest_lines.append(
                f"- [{rec['score']}] {rec['company']} — {rec['role']} ({rec.get('location')}) -> {rec.get('url', '')}"
            )
        plain_d = "\n".join(digest_lines)
        _, html_d = dispatcher.inject_tracking(plain_d, "self-digest", external_safe=True)
        dres = dispatcher.send_email(digest_to, "Ascend Radar Digest: Top India & Global Remote AI/Infra Roles", plain_d, html_d)
        print(f"[Digest] Self-digest result: {dres.get('status')}")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--serve":
        init_outreach_schema()
        import uvicorn
        from tracker_server import app

        uvicorn.run(app, host="0.0.0.0", port=8085)
    elif len(sys.argv) > 1 and sys.argv[1] == "--all":
        run_outreach_generation()
        import uvicorn
        from tracker_server import app

        print("\n[Outreach-Dispatcher] Launching Ascend dashboard & telemetry server on port 8085...")
        uvicorn.run(app, host="0.0.0.0", port=8085)
    else:
        run_outreach_generation()
