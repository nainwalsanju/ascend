"""Gmail inbox watcher (IMAP, read-only) for replies about your applications.

Uses the same Gmail address and app password as SMTP (SMTP_USER / SMTP_PASS). Opens INBOX read-only
and fetches with BODY.PEEK, so nothing is marked as read. Only job-search messages are stored:
mail from ATS platforms, from companies you applied to, or replies to your outreach. Classification
is rule-based (no LLM), so email content never leaves your machine unless you click "Draft reply".
"""

from __future__ import annotations

import email
import email.header
import email.utils
import html
import imaplib
import os
import re
import time
from datetime import datetime, timedelta, timezone

import db
import llm
import candidate as profile

ATS_SENDERS = re.compile(r"(?<![a-z0-9])(greenhouse|lever\.co|ashbyhq|ashby|workday|myworkday|smartrecruiters|icims|jobvite|"
                         r"bamboohr|workable|recruitee|teamtailor|rippling|personio|hackerrank|codesignal|codility|"
                         r"karat|calendly|goodtime|gem\.com|linkedin\.com)", re.I)  # boundary: "clever.com" is not Lever

VERIFICATION_RE = re.compile(r"(security|verification|confirmation|one.?time) code|verify your (email|application)", re.I)
# "pleased to offer you an interview" and "we can discuss the compensation package" are not offers
OFFER_RE = re.compile(r"offer letter|offer of employment|(formal|written|verbal) offer\b|"
                      r"extend(ing)? (you )?(an?|our|this|the) (formal |written |verbal )?offer\b|"
                      r"pleased to offer you (the|a|this) (position|role|job)", re.I)
# words just before the offer phrase that turn it around: "we will not be extending an offer", scam-warning footers
OFFER_DOUBT = re.compile(r"\b(no|nothing|neither|not|never|unable|won.?t|cannot|can.?t|no longer|without|unfortunately|regret|fraud\w*|"
                         r"fake|scam\w*|beware|cautious|suspicious)\b", re.I)
_STRONG_DOUBT = re.compile(r"\b(no|nothing|neither|not|never|without|won.?t|cannot|can.?t|unable)\b", re.I)
# specific wording only: a bare "unfortunately" ("unfortunately Thursday is full") is not a rejection
REJECTION_RE = re.compile(r"not (be )?moving forward|decided not to (move|proceed|progress|continue)\b|"
                          r"decided not to take\b[^.]{0,60}\bfurther\b|decided (not )?to (move|proceed) forward with other|"
                          r"(move|moving|go|going|proceed|proceeding) (ahead|forward) with (other|another|a different|"
                          r"more suitable) (candidate|applicant|profile)|"
                          r"will not be (moving|proceeding|progressing|extending|offering)|"
                          r"not (be )?(extending|making) (you )?(an? )?offer|not to proceed|(role|position) has (been|now been) filled|"
                          r"\b(we|i) ?(are|were|am|.re|.m) (unable|not able) to (proceed|move forward|move ahead|progress|offer|extend)|"
                          r"your (application|candidacy|profile) (was|is|has|has been) not (been )?"
                          r"(successful|selected|progressed|shortlisted|chosen)|\b(was|is) unsuccessful\b|"
                          r"other candidates (whose|who)|not selected|regret to inform|no longer under consideration|"
                          r"decided to pursue other|unfortunately,? (we (have|had|will not|won.?t|are not|aren.?t|decided|"
                          r"cannot|can.?t offer)|after (careful )?(review|consideration)|the (role|position) has|"
                          r"your (application|profile) (was|has|is) not)", re.I)
ASSESSMENT_RE = re.compile(r"assessment|coding (challenge|exercise|test)|take.?home|hackerrank|codesignal|codility|karat|"
                           r"technical (exercise|test)", re.I)
INTERVIEW_STRONG = re.compile(r"(like|love|want) to (invite you|schedule|set up|arrange|chat|speak|talk|connect)|invite you to|"
                              r"(share|send) (me |us )?your availability|what (times|days) work|calendly\.com|book a time|"
                              r"phone screen|recruiter (call|screen)|move you forward|move you to the next|"
                               r"moving you forward|next (round|stage)|"
                              r"schedule (a|an|some|your) (time|call|chat|interview|conversation)|"
                              r"interview (is |has been |was )?(confirmed|scheduled|booked)|confirm(ing|ed)? (your|the|our) interview|"
                              r"interview (invitation|invite|confirmation)|invit(e|ing|ation) (you )?to (an? |the )?interview", re.I)
INTERVIEW_WEAK = re.compile(r"interview|next steps|hiring manager|availability", re.I)
ACK_RE = re.compile(r"thank(s| you) for (applying|your application|your interest)|received your application|"
                    r"application (has been )?(received|submitted)|we.ll (review|be in touch)|we have received", re.I)
# "if your background matches, we'll reach out to schedule an interview" describes the future, not an invite
CONDITIONAL_RE = re.compile(r"\b(if|should|once|in case)\b[^.!?\n]{0,140}\b(will|'ll|would|may)\b|"
                            r"\b(will|'ll|may|might)\b[^.!?\n]{0,40}\b(reach out|contact you|be in touch|get back to you|be contacted)", re.I)
CRM_RANK = {"OFFER": 3, "INTERVIEWING": 2}


def _safe_decode(raw: bytes, charset: str | None) -> str:
    try:
        return raw.decode(charset or "utf-8", errors="replace")
    except LookupError:  # charsets Python does not know ("unknown-8bit") must not stop the sync
        return raw.decode("utf-8", errors="replace")


def _decode(value: str | None) -> str:
    if not value:
        return ""
    parts = []
    try:
        pieces = email.header.decode_header(value)
    except Exception:
        return str(value)
    for text, charset in pieces:
        parts.append(_safe_decode(text, charset) if isinstance(text, bytes) else text)
    return "".join(parts)


NO_REPLY = re.compile(r"^(no-?reply|do-?not-?reply|notifications?)@", re.I)


def clean_snippet(body: str, limit: int = 1500) -> str:
    """Readable preview: drops HTML, tracking links and quoted history, collapses whitespace."""
    text = body or ""
    if re.search(r"<(p|div|br|a|span|table|html)\b", text, re.I):
        text = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", text)
        text = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", text)
        text = html.unescape(re.sub(r"<[^>]*$", " ", re.sub(r"<[^>]+>", " ", text)))  # also a tag cut off at the end
    text = re.sub(r"[(<\[]?\s*https?://\S+\s*[)>\]]?", " ", text)
    text = QUOTE_SPLIT.split(text, maxsplit=1)[0]
    text = re.sub(r"^\s*>.*$", "", text, flags=re.M)
    return re.sub(r"\s+", " ", text).strip()[:limit]


# a quote header at the very start counts too; "From:" only when an Outlook "Sent:"/"Date:" line follows it,
# so "From: the hiring team" inside a message is kept
QUOTE_SPLIT = re.compile(r"(?:\A|\n)\s*(On [^\n]{5,200}?(\n[^\n]{0,120}?)?wrote:|-{2,} ?Original Message|"
                         r"From: [^\n]+\n\s*(Sent|Date):|_{8,})")


def strip_quoted(text: str) -> str:
    """Drops the quoted thread under a reply, so old mail in it is never classified as new."""
    text = QUOTE_SPLIT.split(text, maxsplit=1)[0]
    return re.sub(r"^\s*>.*$", "", text, flags=re.M)


def html_to_text(markup: str) -> str:
    text = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", markup)
    text = re.sub(r"(?is)<blockquote\b.*?</blockquote>", " ", text)  # quoted history, before its tags become newlines
    text = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", text)
    return html.unescape(re.sub(r"<[^>]*$", " ", re.sub(r"<[^>]+>", " ", text)))


def _tidy(text: str) -> str:
    text = strip_quoted(text.replace("\r\n", "\n").replace("\xa0", " "))
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n\s*\n+", "\n", text).strip()


def _body_text(msg: email.message.Message) -> str:
    """Message text with line breaks kept and the quoted thread removed."""
    plain, markup = "", ""
    for part in msg.walk() if msg.is_multipart() else [msg]:
        ctype = part.get_content_type()
        if part.get_content_disposition() == "attachment":
            continue
        try:
            payload = part.get_payload(decode=True)
        except Exception:
            continue
        if not payload:
            continue
        text = _safe_decode(payload, part.get_content_charset())
        if ctype == "text/plain" and not plain:
            plain = text
        elif ctype == "text/html" and not markup:
            markup = text
    body = _tidy(plain) if plain else ""
    if not body and markup:  # no plain part, or one that held only the quoted thread
        body = _tidy(html_to_text(markup))
    return body


def _sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]


def _firm(text: str) -> str:
    """The sentences that are not conditional ("if ... we will reach out")."""
    return " ".join(s for s in _sentences(text) if not CONDITIONAL_RE.search(s))


def _is_offer(firm: str) -> bool:
    for sentence in _sentences(firm):
        for m in OFFER_RE.finditer(sentence):
            window = sentence[max(0, m.start() - 60):m.end() + 60]
            if not OFFER_DOUBT.search(window):
                return True
    return False


def _is_strong_interview(firm: str) -> bool:
    for sentence in _sentences(firm):
        for m in INTERVIEW_STRONG.finditer(sentence):
            if not _STRONG_DOUBT.search(sentence[max(0, m.start() - 40):m.start()]):
                return True
    return False


def classify(subject: str, body: str) -> tuple[str, bool]:
    """(category, needs a reply). Order matters: an offer that mentions next steps is an offer, a rejection that
    thanks you for applying is a rejection, and an acknowledgement that promises a future interview is not an invite."""
    text = f"{subject}\n{body[:3000]}"
    if VERIFICATION_RE.search(text):
        return "VERIFICATION_CODE", False
    firm = _firm(text)
    if _is_offer(firm):
        return "OFFER", True
    if REJECTION_RE.search(firm):
        return "REJECTION", False
    if ASSESSMENT_RE.search(firm):
        return "ASSESSMENT", True
    if _is_strong_interview(firm):
        return "INTERVIEW", True
    if ACK_RE.search(text):
        return "ACK", False
    if INTERVIEW_WEAK.search(firm):
        return "INTERVIEW", True
    return "OTHER", "?" in body[:1500]


_CODE_STOPWORDS = {"APPLICATION", "SECURITY", "IMPORTANT", "REQUIRED", "VERIFICATION", "CONFIRM", "EXPIRES", "MINUTES"}
_BRAND_WORD = re.compile(r"[A-Z]?[a-z]+(?:[A-Z][a-z]+)+")


def extract_code(subject: str, body: str) -> str | None:
    """A one-time code from the message body: a 6-10 character token after the word "code" that has a digit, or
    mixed case inside the word ("hGjK8sLm"). Ordinary capitalised words ("Coinbase", "Please") never qualify,
    and the subject is ignored (it names the company, not the code)."""
    text = body or ""
    for m in re.finditer(r"code", text, re.I):
        window = text[m.end(): m.end() + 220]
        for tok in re.findall(r"\b[A-Za-z0-9]{6,10}\b", window):
            if tok.upper() in _CODE_STOPWORDS or (not re.search(r"\d", tok) and _BRAND_WORD.fullmatch(tok)
                                                  and re.search(r"[a-z]{3}", tok)):
                continue  # "LinkedIn", "McKinsey", "HackerRank" are names, not codes
            if re.search(r"\d", tok) or (re.search(r"[a-z]", tok) and re.search(r"[A-Z]", tok[1:])):
                return tok
    return None


def _companies() -> dict[str, str]:
    """company (lowercase) -> job_id for companies you applied to or contacted."""
    queries = [
        """SELECT j.company, q.job_id FROM apply_queue q JOIN jobs j ON j.id = q.job_id
           WHERE q.state IN ('SUBMITTED', 'APPROVED', 'SUBMITTING', 'NEEDS_MANUAL')""",
        "SELECT company, job_id FROM outreach_logs WHERE status IN ('sent', 'opened', 'replied')",
        """SELECT j.company, a.job_id FROM applications a JOIN jobs j ON j.id = a.job_id
           WHERE a.status IN ('APPLIED', 'OUTREACH_SENT', 'INTERVIEWING', 'OFFER')""",
    ]
    out: dict[str, str] = {}
    with db.ro() as conn:
        for sql in queries:
            try:
                for company, job_id in conn.execute(sql).fetchall():
                    if company:
                        out[company.lower()] = job_id
            except Exception:  # table missing on a fresh database
                continue
    return out


GENERIC_NAME = re.compile(r"\b(ai|labs?|inc|technologies|technology|tech|hq|io|co|corp|corporation|software|systems|"
                          r"india|the|limited|ltd|pvt|private|global|group)\b")
_ATS_HOST_LABELS = {"ashbyhq", "greenhouse", "leverco", "workday", "myworkday", "smartrecruiters", "icims",
                    "jobvite", "bamboohr", "workable", "recruitee", "teamtailor", "rippling", "personio"}


def match_company(from_addr: str, subject: str, body: str, companies: dict[str, str],
                  trust_body: bool = False) -> tuple[str | None, str | None]:
    """Sender domain or subject must name the company; the body only counts for ATS mail (avoids
    newsletters that happen to say "linear" or "render")."""
    # whole domain labels only: "hongkongbank.com" is not Kong, but "together.ai" is Together AI
    labels = [x for x in re.sub(r"[^a-z0-9.]", "", from_addr.split("@")[-1].lower()).split(".") if x]
    domain_names = {"".join(labels[i:j]) for i in range(len(labels)) for j in range(i + 1, len(labels) + 1)}
    domain_names |= {x[:-2] for x in labels if x.endswith("hq") and len(x) > 5
                     and x not in _ATS_HOST_LABELS}  # konghq.com is Kong; ashbyhq.com is the ATS, not Ashby
    subj = subject.lower()
    text = body[:2500].lower() if trust_body else ""
    best = None
    for company, job_id in companies.items():
        slug = re.sub(r"[^a-z0-9]", "", company)
        if len(slug) < 3:
            continue
        core = re.sub(r"[^a-z0-9]", "", GENERIC_NAME.sub(" ", company))  # "scale ai" sends from scale.com
        slug_core = re.sub(r"(ai|labs?|inc|hq|io|co)$", "", slug)  # glued names: "scaleai" also sends from scale.com
        core_core = re.sub(r"(ai|labs?|inc|hq|io|co)$", "", core)
        pattern = rf"\b{re.escape(company)}\b"
        if (slug in domain_names or (len(core) >= 4 and core in domain_names)
                or (len(slug_core) >= 4 and slug_core in domain_names)
                or (len(core_core) >= 4 and core_core in domain_names)
                or re.search(pattern, subj) or (text and re.search(pattern, text))):
            if best is None or len(company) > len(best[0]):
                best = (company, job_id)
    return (best[1], best[0]) if best else (None, None)


def _is_ats(from_addr: str, subject: str) -> bool:
    if "linkedin.com" in from_addr:
        return bool(re.search(r"sent you a (new )?message|inmail|recruiter|your application", subject, re.I))
    return bool(ATS_SENDERS.search(from_addr))


SUBJECT_HINT = re.compile(r"application|applying|applied|interview|position|\brole\b|opportunit|candida|recruit|offer|"
                          r"assessment|hiring|next steps|security code|verification code|thank you for your interest", re.I)
MAX_MESSAGE_BYTES = 4_000_000
BULK_WORDS = {"newsletter", "newsletters", "digest", "news", "marketing", "notification", "notifications", "updates",
              "mailer", "alerts", "promo", "promotions"}
GENERIC_LOCAL = {"info", "hello", "team"}  # whole local part only: "talent-team@" is a recruiting team, not a list


def _is_bulk(addr: str) -> bool:
    """A mailing-list sender. Whole words only, so "andrew.newsome@company.com" is a person."""
    local, _, domain = addr.lower().partition("@")
    if re.search(r"no-?reply|do-?not-?reply|donotreply", local) or local in GENERIC_LOCAL:
        return True
    words = set(re.split(r"[.+_-]", local)) | set(domain.split(".")[:-1])
    return bool(words & BULK_WORDS)


def _connect() -> imaplib.IMAP4_SSL | None:
    user, password = os.getenv("SMTP_USER", ""), os.getenv("SMTP_PASS", "").replace(" ", "")
    if not user or not password or "your_" in user:
        return None
    conn = imaplib.IMAP4_SSL(os.getenv("IMAP_HOST") or "imap.gmail.com", 993, timeout=40)
    conn.login(user, password)
    return conn


def _headers(imap, uids: list[int]) -> list[tuple[int, int, email.message.Message]]:
    """(uid, size, header message) for each uid, fetched in batches without bodies."""
    out = []
    for i in range(0, len(uids), 100):
        chunk = ",".join(str(u) for u in uids[i:i + 100])
        typ, data = imap.uid("fetch", chunk, "(UID RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID LIST-UNSUBSCRIBE)])")
        if typ != "OK":
            continue
        for part in data or []:
            if not isinstance(part, tuple):
                continue
            meta = part[0].decode(errors="replace")
            m_uid, m_size = re.search(r"UID (\d+)", meta), re.search(r"RFC822\.SIZE (\d+)", meta)
            if m_uid:
                out.append((int(m_uid.group(1)), int(m_size.group(1)) if m_size else 0, email.message_from_bytes(part[1])))
    return out


def poll(days: int = 21, max_messages: int = 600) -> dict:
    stats = {"scanned": 0, "fetched": 0, "stored": 0, "status_updates": 0}
    imap = _connect()
    if imap is None:
        return {**stats, "skipped": "no mailbox connected (Setup, step 4)"}
    try:
        imap.select("INBOX", readonly=True)
        last_uid = db.setting("inbox_last_uid")
        raw_validity = imap.untagged_responses.get("UIDVALIDITY") or [b""]
        uidvalidity = raw_validity[0].decode() if isinstance(raw_validity[0], bytes) else str(raw_validity[0])
        resume = bool(last_uid) and db.setting("inbox_uidvalidity") == uidvalidity
        if resume:
            typ, data = imap.uid("search", None, f"UID {int(last_uid) + 1}:*")
        else:
            since = (datetime.now() - timedelta(days=days)).strftime("%d-%b-%Y")
            typ, data = imap.uid("search", None, f'(SINCE "{since}")')
        uids = [int(u) for u in (data[0] or b"").split()] if typ == "OK" else []
        if resume:  # "N:*" always returns the newest message; oldest first, the rest follow on the next poll
            uids = sorted(u for u in uids if u > int(last_uid))[:max_messages]
        else:
            uids = uids[-max_messages:]  # first sync: the newest mail only
        companies = _companies()
        my_addr = os.getenv("SMTP_USER", "").lower()
        max_uid = int(last_uid) if resume else 0

        wanted = []
        for uid, size, hdr in _headers(imap, uids):
            stats["scanned"] += 1
            max_uid = max(max_uid, uid)
            try:
                from_name, from_addr = email.utils.parseaddr(_decode(hdr.get("From")))
                from_addr = from_addr.lower()
                subject = _decode(hdr.get("Subject"))
                if from_addr == my_addr or size > MAX_MESSAGE_BYTES:
                    continue
                is_ats = _is_ats(from_addr, subject)
                is_reply = subject.lower().startswith(("re:", "re :"))
                job_id, _ = match_company(from_addr, subject, "", companies)
                personal = not hdr.get("List-Unsubscribe") and not _is_bulk(from_addr)
                if is_ats or job_id or (is_reply and SUBJECT_HINT.search(subject)):
                    wanted.append(uid)
                elif personal and SUBJECT_HINT.search(subject):
                    wanted.append(uid)  # e.g. a recruiter writing from their own address about a role
            except Exception as exc:  # one malformed header must never stop the sync
                print(f"[inbox] skipped header of uid {uid}: {exc}", flush=True)

        for uid in wanted:
            try:
                if _store_message(imap, uid, companies, stats):
                    stats["stored"] += 1
            except Exception as exc:  # one malformed message must never stop the sync
                print(f"[inbox] skipped message uid {uid}: {type(exc).__name__}: {exc}", flush=True)
        db.save_settings({"inbox_last_uid": max_uid, "inbox_uidvalidity": uidvalidity,
                          "inbox_last_sync": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    finally:
        try:
            imap.logout()
        except Exception:
            pass
    return stats


def _store_message(imap, uid: int, companies: dict[str, str], stats: dict) -> bool:
    """Fetches one message (read-only), stores it if it is about your job search, and applies its status changes."""
    typ, msg_data = imap.uid("fetch", str(uid), "(BODY.PEEK[])")
    if typ != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
        return False
    stats["fetched"] += 1
    msg = email.message_from_bytes(msg_data[0][1])
    from_name, from_addr = email.utils.parseaddr(_decode(msg.get("From")))
    from_addr = from_addr.lower()
    subject = _decode(msg.get("Subject"))
    body = _body_text(msg)
    is_ats = _is_ats(from_addr, subject)
    is_reply = subject.lower().startswith(("re:", "re :"))
    job_id, company = match_company(from_addr, subject, body, companies, trust_body=is_ats)
    category, needs_reply = classify(subject, body)
    reply_to = email.utils.parseaddr(_decode(msg.get("Reply-To")))[1].lower() or from_addr
    if NO_REPLY.search(reply_to):
        needs_reply = False  # you cannot answer a no-reply sender; it still shows in the inbox list
    personal = not msg.get("List-Unsubscribe") and not _is_bulk(from_addr)
    about_jobs = bool(SUBJECT_HINT.search(subject))
    if not is_ats:
        if job_id and not (personal or is_reply or about_jobs):
            return False  # product mail, receipts and alerts from a company you applied to
        if not job_id and (category in ("OTHER", "ACK") or not (personal or is_reply)):
            return False  # not clearly about your job search: never stored
    if category == "VERIFICATION_CODE" and not is_ats:
        return False  # login codes (Vercel, banks, the company's own product) are never stored
    # only mail that is clearly about the application may change its status
    trusted = is_ats or is_reply or (personal and (about_jobs or bool(job_id)))
    code = extract_code(subject, body) if category == "VERIFICATION_CODE" else None
    if category == "VERIFICATION_CODE":
        needs_reply = False
    msg_id = (msg.get("Message-ID") or f"uid-{uid}").strip()
    try:
        received = email.utils.parsedate_to_datetime(msg.get("Date")).astimezone(timezone.utc).isoformat(timespec="seconds")
    except (TypeError, ValueError):
        received = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with db.tx() as conn:
        cur = conn.execute(
            """INSERT OR IGNORE INTO inbox_messages
               (msg_id, uid, from_addr, from_name, subject, snippet, received_at, job_id, company, category, needs_reply, code)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (msg_id, uid, from_addr, from_name, subject[:300], clean_snippet(body), received, job_id, company, category,
             1 if needs_reply else 0, code),
        )
        if cur.rowcount == 0:
            return False
    if job_id and trusted and category in ("REJECTION", "INTERVIEW", "ASSESSMENT", "OFFER"):
        status = {"REJECTION": "REJECTED", "INTERVIEW": "INTERVIEWING", "ASSESSMENT": "INTERVIEWING", "OFFER": "OFFER"}[category]
        current = _crm_status(job_id)
        if CRM_RANK.get(current, 0) <= CRM_RANK.get(status, 0) or status == "REJECTED":  # never OFFER -> INTERVIEWING
            db.set_crm_status(job_id, status, f"{category.lower()} email: {subject[:120]}")
            stats["status_updates"] += 1
        db.log_event("inbox", f"{category}: {subject[:140]}", job_id)
    if job_id and trusted and category == "ACK":
        if db.queue_update_if(job_id, (db.NEEDS_MANUAL,), state=db.SUBMITTED, last_error=None,
                              confirmation=f"confirmed by email: {subject[:120]}", submitted_at=received.replace("+00:00", "")):
            db.set_crm_status(job_id, "APPLIED", "confirmed by email")  # unclear submit, but the company confirmed it
    if is_reply and job_id:
        with db.tx() as conn:
            try:
                conn.execute("UPDATE outreach_logs SET status = 'replied' WHERE job_id = ? AND status IN ('sent', 'opened')", (job_id,))
            except Exception:
                pass
    return True


def _crm_status(job_id: str) -> str:
    with db.ro() as conn:
        row = conn.execute("SELECT status FROM applications WHERE job_id = ?", (job_id,)).fetchone()
    return row[0] if row else ""


def wait_for_code(since: datetime, sender_hint: str = "greenhouse", timeout: int = 150) -> str | None:
    """Polls the inbox for an application security code that arrived after `since`. Returns None on any mail
    error: the submitter then leaves the job for you to finish (the form was already sent once)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        time.sleep(12)
        try:
            code = _find_code(since, sender_hint)
        except (imaplib.IMAP4.error, OSError, EOFError) as exc:
            print(f"[inbox] code lookup failed: {exc}", flush=True)
            continue
        if code:
            return code
    return None


def _find_code(since: datetime, sender_hint: str) -> str | None:
    imap = _connect()
    if imap is None:
        return None
    try:
        imap.select("INBOX", readonly=True)
        typ, data = imap.uid("search", None, f'(SINCE "{since.strftime("%d-%b-%Y")}")')
        uids = [int(u) for u in (data[0] or b"").split()][-15:] if typ == "OK" else []
        for uid in reversed(uids):
            typ, msg_data = imap.uid("fetch", str(uid), "(BODY.PEEK[])")
            if typ != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
                continue
            msg = email.message_from_bytes(msg_data[0][1])
            try:
                when = email.utils.parsedate_to_datetime(msg.get("Date"))
            except (TypeError, ValueError):
                continue
            if when.astimezone(timezone.utc) < since.astimezone(timezone.utc) - timedelta(seconds=30):
                continue
            sender = email.utils.parseaddr(_decode(msg.get("From")))[1].lower()
            # only this application system's own mail: a LinkedIn, bank or other ATS code arriving meanwhile
            # must never be typed into the employer's form
            hint = (sender_hint or "").lower()
            hint_re = rf"(?<![a-z0-9]){re.escape(hint)}(?![a-z0-9])" if hint else ""
            if (hint and not re.search(hint_re, sender)) or (not hint and not ATS_SENDERS.search(sender)):
                continue
            code = extract_code(_decode(msg.get("Subject")), _body_text(msg))
            if code:
                return code
    finally:
        try:
            imap.logout()
        except Exception:
            pass
    return None


REPLY_SYSTEM = (
    "You draft short, warm, professional email replies for a job candidate. Plain text, under 120 words, no subject line, "
    "no placeholders except [TIME SLOTS] where availability is needed. Never commit to salary numbers or dates the "
    "candidate has not given. Sign off with the candidate's first name."
)


def draft_reply(msg_id: str) -> str:
    with db.ro() as conn:
        row = conn.execute("SELECT * FROM inbox_messages WHERE msg_id = ?", (msg_id,)).fetchone()
    if not row:
        raise KeyError(msg_id)
    prof = profile.effective()
    # first name only, no email addresses or city: the free AI routers do not need them
    user = (
        f"Candidate first name: {prof.get('first_name') or 'the candidate'}; {prof.get('current_title')} at "
        f"{prof.get('current_company')}; based in {profile.home() or 'an unstated country'}.\nEmail from {row['from_name'] or 'the sender'} "
        f"about {row['company'] or 'a role'}\n"
        f"Subject: {row['subject']}\nCategory: {row['category']}\nBody: {row['snippet'][:1400]}\n\nWrite the reply."
    )
    text = llm.complete(REPLY_SYSTEM, user, max_tokens=600, temperature=0.4)
    if not text:
        first = prof.get("first_name", "")
        if row["category"] in ("INTERVIEW", "ASSESSMENT"):
            text = (f"Hi {row['from_name'].split()[0] if row['from_name'] else 'there'},\n\nThank you for getting back to me. "
                    "I'd be glad to take the next step. "
                    f"{'I am based in ' + profile.home() + ' and can' if profile.home() else 'I can'} make these times work: "
                    f"[TIME SLOTS].\n\nLooking forward to it.\n\nBest,\n{first}")
        else:
            text = f"Hi,\n\nThank you for the update.\n\nBest,\n{first}"
    with db.tx() as conn:
        conn.execute("UPDATE inbox_messages SET suggested_reply = ? WHERE msg_id = ?", (text, msg_id))
    return text
