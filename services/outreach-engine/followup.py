import os
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

DB_PATH = Path(os.getenv("DB_PATH", "/app/data/career_tracker.db"))

class FollowupManager:
    def __init__(self, db_path: Path = DB_PATH):
        self.db_path = db_path

    def get_connection(self):
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.execute("PRAGMA journal_mode = MEMORY;")
        conn.execute("PRAGMA synchronous = OFF;")
        return conn

    def schedule_cadence(self, outreach_log_id: int):
        """
        Schedules a 3-step follow-up sequence: Day 3, Day 7, Day 14.
        """
        now = datetime.utcnow()
        steps = [
            (outreach_log_id, 1, (now + timedelta(days=3)).strftime("%Y-%m-%d"), "Polite Check-in"),
            (outreach_log_id, 2, (now + timedelta(days=7)).strftime("%Y-%m-%d"), "Value-add Architecture Insight"),
            (outreach_log_id, 3, (now + timedelta(days=14)).strftime("%Y-%m-%d"), "Graceful Closeout")
        ]
        with self.get_connection() as conn:
            cursor = conn.cursor()
            existing = cursor.execute(
                "SELECT COUNT(*) FROM followup_schedules WHERE outreach_log_id = ?",
                (outreach_log_id,),
            ).fetchone()[0]
            if existing:
                return
            cursor.executemany("""
                INSERT INTO followup_schedules (outreach_log_id, step_number, due_date, step_label, status)
                VALUES (?, ?, ?, ?, 'pending')
            """, steps)
            conn.commit()
            print(f"[Followup] Scheduled 3-step cadence for outreach ID {outreach_log_id}")

    def get_due_followups(self) -> list[dict]:
        """Returns due follow-ups ONLY for emails actually sent to verified addresses."""
        today_str = datetime.utcnow().strftime("%Y-%m-%d")
        with self.get_connection() as conn:
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute("""
                SELECT 
                    f.id as schedule_id,
                    f.step_number,
                    f.step_label,
                    f.due_date,
                    o.id as outreach_id,
                    o.channel,
                    o.recipient_name,
                    o.recipient_email,
                    o.job_title,
                    o.company,
                    o.subject,
                    o.tracking_id,
                    o.status as outreach_status
                FROM followup_schedules f
                JOIN outreach_logs o ON f.outreach_log_id = o.id
                WHERE f.due_date <= ?
                  AND f.status = 'pending'
                  AND o.status IN ('sent', 'opened')
                ORDER BY f.due_date ASC
            """, (today_str,))
            return [dict(row) for row in cursor.fetchall()]

    def mark_completed(self, schedule_id: int):
        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("UPDATE followup_schedules SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = ?", (schedule_id,))
            conn.commit()

    def dispatch_due_followups(self, dispatcher) -> dict:
        """Sends due follow-ups when SMTP/Resend is configured and under the daily limit."""
        due = self.get_due_followups()
        if not due or not dispatcher.is_configured():
            return {"due": len(due), "sent": 0, "skipped": len(due)}

        sent_count = 0
        with self.get_connection() as conn:
            remaining = dispatcher.remaining_daily_quota(conn)
            for item in due:
                if remaining <= 0:
                    break
                name = (item.get("recipient_name") or "Hiring Team").split()[0]
                if name.lower() in ("head", "hiring", "vp"):
                    greeting = f"Hi {item['company']} Engineering Team"
                else:
                    greeting = f"Hi {name}"
                body = (
                    f"{greeting},\n\n"
                    f"Following up ({item['step_label']}) regarding the {item['job_title']} opening at {item['company']}. "
                    "Happy to share concise notes on my Spot Ocean FinOps/AI SDLC agent workflows or BharatPe 50M+ txn/day systems work if helpful.\n\n"
                    "Best regards,\nSanjay Nainwal"
                )
                plain, html = dispatcher.inject_tracking(body, item.get("tracking_id") or "")
                res = dispatcher.send_email(
                    to_email=item.get("recipient_email") or "",
                    subject=f"Re: {item.get('subject') or item['job_title']}",
                    plain_body=plain,
                    html_body=html,
                )
                if res.get("status") == "sent":
                    self.mark_completed(item["schedule_id"])
                    sent_count += 1
                    remaining -= 1
        return {"due": len(due), "sent": sent_count, "skipped": len(due) - sent_count}
