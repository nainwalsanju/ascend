import base64
import ipaddress
import os
import re
import smtplib
import urllib.parse
from email.header import Header
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
import requests


def _load_env_if_needed():
    """Fallback loader for .env without requiring python-dotenv."""
    for base_dir in [Path.cwd(), Path(__file__).resolve().parent.parent.parent]:
        env_file = base_dir / ".env"
        if env_file.exists():
            try:
                with open(env_file, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip('"').strip("'")
                        if k not in os.environ:
                            os.environ[k] = v
                break
            except Exception:
                pass


_load_env_if_needed()

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
PLACEHOLDER_PREFIXES = ("engineering-recruiting@", "example@", "noreply@", "no-reply@")


def is_verified_recipient(email: str) -> bool:
    """Rejects malformed or synthetic placeholder emails before SMTP/API dispatch."""
    addr = (email or "").strip().lower()
    if not addr or not EMAIL_REGEX.match(addr):
        return False
    if any(addr.startswith(p) for p in PLACEHOLDER_PREFIXES):
        return False
    if addr.endswith(("@example.com", "@company.com", "@invalid.local")):
        return False
    return True


def _is_public_tracking_url(url: str) -> bool:
    parsed = urllib.parse.urlparse((url or "").strip())
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        return not (ip.is_private or ip.is_loopback)
    except ValueError:
        return True


def _env_int(name: str, default: int) -> int:
    """Reads an integer env var, tolerating unset, empty, or malformed values."""
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


class EmailDispatcher:
    def __init__(self):
        _load_env_if_needed()
        self.smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
        self.smtp_port = _env_int("SMTP_PORT", 587)
        self.smtp_user = os.getenv("SMTP_USER", "").strip()
        self.smtp_pass = os.getenv("SMTP_PASS", "").strip()
        self.resend_api_key = os.getenv("RESEND_API_KEY", "").strip()
        self.resend_from = os.getenv("RESEND_FROM_EMAIL", "").strip()
        self.tracking_url = os.getenv("TRACKING_BASE_URL", "http://localhost:8085").strip().rstrip("/")
        self.daily_limit = _env_int("DAILY_OUTREACH_LIMIT", 15)

    def active_provider(self) -> str:
        if self.smtp_user and self.smtp_pass:
            return "smtp"
        if self.resend_api_key and self.resend_from:
            return "resend"
        return "dry_run"

    def is_configured(self) -> bool:
        return self.active_provider() != "dry_run"

    def inject_tracking(
        self,
        text_body: str,
        tracking_id: str,
        links_to_wrap: list[str] = None,
        external_safe: bool = True,
    ) -> tuple[str, str]:
        """Produces plaintext and HTML bodies.

        Tracking pixels/redirects are only embedded when TRACKING_BASE_URL is public HTTPS
        (or external_safe=False) so external recipients do not hit broken LAN pixels.
        """
        links_to_wrap = links_to_wrap or []
        html_paragraphs = "".join([f"<p>{p.replace(chr(10), '<br/>')}</p>" for p in text_body.split("\n\n")])

        use_tracking = (not external_safe) or _is_public_tracking_url(self.tracking_url)
        wrapped_html = html_paragraphs
        if use_tracking:
            for link in links_to_wrap:
                encoded = urllib.parse.quote(link, safe="")
                tracked_link = f"{self.tracking_url}/t/c/{tracking_id}?url={encoded}"
                wrapped_html = wrapped_html.replace(link, f'<a href="{tracked_link}" target="_blank">{link}</a>')
            pixel_tag = f'<img src="{self.tracking_url}/t/o/{tracking_id}" width="1" height="1" alt="" style="display:none;" />'
        else:
            for link in links_to_wrap:
                wrapped_html = wrapped_html.replace(link, f'<a href="{link}" target="_blank">{link}</a>')
            pixel_tag = ""

        final_html = f"<html><body>{wrapped_html}{pixel_tag}</body></html>"
        return text_body, final_html

    def remaining_daily_quota(self, conn) -> int:
        try:
            row = conn.execute(
                "SELECT COUNT(*) FROM outreach_logs WHERE status IN ('sent', 'opened', 'replied') AND date(sent_at) = date('now')"
            ).fetchone()
            sent_today = int(row[0]) if row else 0
            return max(0, self.daily_limit - sent_today)
        except Exception:
            return self.daily_limit

    def send_email(
        self,
        to_email: str,
        subject: str,
        plain_body: str,
        html_body: str,
        attachment_path: Path = None,
        allow_unverified: bool = False,
    ) -> dict:
        """Sends email via SMTP (Gmail App Password) or Resend API, else DRY_RUN."""
        if not allow_unverified and not is_verified_recipient(to_email):
            return {
                "status": "blocked",
                "error": f"Refused unverified/placeholder recipient address: '{to_email}'",
            }

        provider = self.active_provider()
        if provider == "dry_run":
            print(f"[Dispatcher DRY_RUN] Would send to {to_email} with subject: {subject}")
            return {"status": "dry_run", "message": "SMTP/Resend credentials not provided; logged as dry run."}

        if provider == "resend":
            return self._send_via_resend(to_email, subject, plain_body, html_body, attachment_path)

        return self._send_via_smtp(to_email, subject, plain_body, html_body, attachment_path)

    def _send_via_resend(
        self,
        to_email: str,
        subject: str,
        plain_body: str,
        html_body: str,
        attachment_path: Path = None,
    ) -> dict:
        payload: dict = {
            "from": self.resend_from,
            "to": [to_email],
            "subject": subject,
            "text": plain_body,
            "html": html_body,
        }
        if attachment_path and attachment_path.exists():
            payload["attachments"] = [
                {
                    "filename": attachment_path.name,
                    "content": base64.b64encode(attachment_path.read_bytes()).decode("ascii"),
                }
            ]
        try:
            res = requests.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {self.resend_api_key}", "Content-Type": "application/json"},
                json=payload,
                timeout=20,
            )
            if 200 <= res.status_code < 300:
                return {"status": "sent", "provider": "resend", "id": res.json().get("id")}
            return {"status": "failed", "provider": "resend", "error": res.text[:300]}
        except Exception as e:
            return {"status": "failed", "provider": "resend", "error": str(e)}

    def _send_via_smtp(
        self,
        to_email: str,
        subject: str,
        plain_body: str,
        html_body: str,
        attachment_path: Path = None,
    ) -> dict:
        sender_name = os.getenv("CANDIDATE_NAME", "Sanjay Nainwal")
        msg = MIMEMultipart("alternative")
        msg["From"] = f"{sender_name} <{self.smtp_user}>"
        msg["To"] = to_email
        msg["Subject"] = Header(subject, "utf-8")

        # Preserve Unicode punctuation (curly quotes, em dashes, Hindi, etc.) in
        # both body variants. The default MIMEText charset is US-ASCII, which
        # makes recipients display these characters as question marks.
        msg.attach(MIMEText(plain_body, "plain", "utf-8"))
        msg.attach(MIMEText(html_body, "html", "utf-8"))

        if attachment_path and attachment_path.exists():
            with open(attachment_path, "rb") as f:
                attach = MIMEApplication(f.read(), _subtype="pdf")
                attach.add_header("Content-Disposition", "attachment", filename=attachment_path.name)
                msg.attach(attach)

        clean_pass = self.smtp_pass.replace(" ", "").strip()

        def _attempt_send(server):
            server.ehlo()
            server.login(self.smtp_user, clean_pass)
            server.sendmail(self.smtp_user, [to_email], msg.as_string())

        try:
            if self.smtp_port == 465:
                with smtplib.SMTP_SSL(self.smtp_host, self.smtp_port, timeout=15) as server:
                    _attempt_send(server)
            else:
                try:
                    with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=15) as server:
                        server.ehlo()
                        server.starttls()
                        server.ehlo()
                        _attempt_send(server)
                except (smtplib.SMTPServerDisconnected, ConnectionError):
                    with smtplib.SMTP_SSL(self.smtp_host, 465, timeout=15) as server:
                        _attempt_send(server)

            print(f"[Dispatcher Success] Email dispatched to {to_email}")
            return {"status": "sent", "provider": "smtp", "message": f"Email sent successfully to {to_email}."}
        except smtplib.SMTPAuthenticationError as auth_err:
            err_str = str(auth_err)
            if "5.7.9" in err_str or "Application-specific password" in err_str:
                hint = (
                    "Gmail requires a 16-character App Password at https://myaccount.google.com/apppasswords"
                )
            else:
                hint = "SMTP Authentication failed. Verify SMTP_USER and SMTP_PASS."
            print(f"[Dispatcher Error]: {auth_err}\n[Hint]: {hint}")
            return {"status": "failed", "error": err_str, "hint": hint}
        except Exception as e:
            print(f"[Dispatcher Error]: {e}")
            return {"status": "failed", "error": str(e)}

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Ascend Outreach Email Dispatcher")
    parser.add_argument("--to", required=True, help="Recipient email address")
    parser.add_argument("--subject", default="⚡ Ascend Engine: Test Outreach Dispatch", help="Email subject")
    parser.add_argument("--attach-cv", action="store_true", help="Attach generated CV PDF if found")
    args = parser.parse_args()

    dispatcher = EmailDispatcher()
    sample_text = (
        "Hello,\n\n"
        "This is an automated test dispatch from the Ascend Career Acceleration Engine.\n"
        "All telemetry tracking links and SMTP delivery pipelines are functioning.\n\n"
        "Target Scale Repository: https://github.com/nainwalsanju/ascend\n\n"
        "Best regards,\n"
        f"{os.getenv('CANDIDATE_NAME', 'Candidate')}"
    )
    plain, html = dispatcher.inject_tracking(sample_text, "cli-test-tracking-001", ["https://github.com/nainwalsanju/ascend"])
    
    cv_path = None
    if args.attach_cv:
        possible = Path.cwd() / "resume" / "rendercv_output" / "Sanjay_Nainwal_CV.pdf"
        if possible.exists():
            cv_path = possible

    result = dispatcher.send_email(
        to_email=args.to,
        subject=args.subject,
        plain_body=plain,
        html_body=html,
        attachment_path=cv_path
    )
    print("\nResult:", result)

