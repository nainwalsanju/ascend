import hashlib
import sqlite3
from datetime import datetime
from pathlib import Path


class CareerTracker:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.init_db()

    def get_connection(self):
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.execute("PRAGMA journal_mode = MEMORY;")
        conn.execute("PRAGMA synchronous = OFF;")
        return conn

    def init_db(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self.get_connection() as conn:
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
                CREATE TABLE IF NOT EXISTS applications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    job_id TEXT UNIQUE,
                    status TEXT DEFAULT 'IDENTIFIED',
                    notes TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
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
            for col in ("ats_board TEXT", "ats_job_id TEXT"):
                try:
                    cursor.execute(f"ALTER TABLE jobs ADD COLUMN {col}")
                except sqlite3.OperationalError:
                    pass  # column already exists
            conn.commit()

    def update_application_status(self, job_id: str, new_status: str, notes: str = None):
        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO applications (job_id, status, notes, updated_at)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(job_id) DO UPDATE SET
                    status = excluded.status,
                    notes = COALESCE(excluded.notes, applications.notes),
                    updated_at = CURRENT_TIMESTAMP;
                """,
                (job_id, new_status, notes),
            )
            conn.commit()

    def save_all_evaluated(self, items: list[tuple[dict, dict]]):
        """Batch save with stable hashed IDs so distinct roles never collide."""
        if not items:
            return
        with self.get_connection() as conn:
            cursor = conn.cursor()
            job_rows = []
            eval_rows = []

            for job, eval_res in items:
                url = (job.get("url") or "").strip()
                identity = url or f"{job.get('company', '')}:{job.get('title', '')}:{job.get('location', '')}:{job.get('source', '')}"
                digest = hashlib.sha1(identity.encode("utf-8")).hexdigest()[:12]
                prefix = f"{job.get('company', '')}_{job.get('title', '')}".lower()
                prefix = "".join(ch if ch.isalnum() else "_" for ch in prefix)[:48].strip("_")
                job_id = f"{prefix}_{digest}"

                job_rows.append(
                    (
                        job_id,
                        job.get("title", ""),
                        job.get("company", ""),
                        job.get("location", ""),
                        job.get("salary_min", 0),
                        job.get("salary_max", 0),
                        job.get("salary_raw", ""),
                        url,
                        job.get("source", ""),
                        job.get("description", ""),
                        job.get("ats_board", ""),
                        job.get("ats_job_id", ""),
                    )
                )
                eval_rows.append(
                    (
                        job_id,
                        eval_res.get("final_score", 0),
                        eval_res.get("rating_label", ""),
                        eval_res.get("comp_score", 0),
                        eval_res.get("tech_score", 0),
                        1 if eval_res.get("is_tier1") else 0,
                        ", ".join(eval_res.get("matched_keywords", [])),
                    )
                )

            cursor.executemany(
                """
                INSERT INTO jobs (id, title, company, location, salary_min, salary_max, salary_raw, url, source, description, ats_board, ats_job_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET title = excluded.title, company = excluded.company, location = excluded.location,
                    salary_min = excluded.salary_min, salary_max = excluded.salary_max, salary_raw = excluded.salary_raw,
                    url = excluded.url, source = excluded.source, description = excluded.description,
                    ats_board = excluded.ats_board, ats_job_id = excluded.ats_job_id
                """,
                job_rows,
            )
            cursor.executemany(
                """
                INSERT OR REPLACE INTO job_evaluations (job_id, final_score, rating_label, comp_score, tech_score, is_tier1, matched_keywords)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                eval_rows,
            )
            conn.commit()

    def get_top_jobs(self, min_score: float = 3.0, limit: int = 80):
        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT j.id, j.title, j.company, j.location, j.salary_min, j.salary_max, j.salary_raw, j.url, j.source,
                       e.final_score, e.rating_label, e.matched_keywords
                FROM jobs j
                JOIN job_evaluations e ON j.id = e.job_id
                WHERE e.final_score >= ?
                ORDER BY e.final_score DESC, j.salary_max DESC, j.company ASC
                LIMIT ?
                """,
                (min_score, limit),
            )
            columns = [col[0] for col in cursor.description]
            return [dict(zip(columns, row)) for row in cursor.fetchall()]

    def export_report(self, output_path: Path):
        from funding import get_company_funding_info

        top_jobs = self.get_top_jobs(min_score=3.5, limit=80)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            f.write("# AI Infrastructure, Agentic Systems & High-Comp Engineering Opportunities\n\n")
            f.write(f"*Report Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')} | Showing {len(top_jobs)} roles scoring >= 3.5*\n\n")
            f.write("| Score | Company | Role | Target Comp | Signal / Funding | Location | Apply Link |\n")
            f.write("| :---: | :--- | :--- | :--- | :--- | :--- | :--- |\n")
            for j in top_jobs:
                if j["salary_raw"]:
                    comp_display = j["salary_raw"]
                elif j["salary_min"] or j["salary_max"]:
                    comp_display = f"${int(j['salary_min']):,} - ${int(j['salary_max']):,}"
                else:
                    comp_display = "Undisclosed / Market"
                apply_link = f"[Apply / JD]({j['url']})" if j["url"] else "Company Portal"
                funding_info = get_company_funding_info(j["company"])
                if funding_info:
                    funding_badge = f"`{funding_info['round']} ({funding_info['raised']})`"
                else:
                    funding_badge = f"`{j['source']}`"
                loc = (j["location"] or "Remote").replace("|", "/")
                title = (j["title"] or "").replace("|", "/")
                f.write(f"| **{j['final_score']}** | **{j['company']}** | {title} | `{comp_display}` | {funding_badge} | {loc} | {apply_link} |\n")
