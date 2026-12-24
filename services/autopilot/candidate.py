"""Candidate profile: facts read from master_resume.yaml plus the answers only you can give.

PROFILE_FIELDS is the "fill this once" list shown on the dashboard's Profile tab. Fields marked
`confirm` carry a suggestion but are NOT used on an application until you save them, because they
are legal or personal statements (work authorization, salary, notice period, ...).
"""

from __future__ import annotations

import io
import os
import re
from datetime import date
from functools import lru_cache
from pathlib import Path

import yaml

import db

RESUME_DIR = Path(os.getenv("RESUMES_DIR", "/app/resume"))

EXAMPLE_EMAIL = "candidate@example.com"
UPLOAD_DIR = RESUME_DIR / "uploaded"  # one PDF (its name is what employers see) and resume.txt, the text read from it
MAX_PDF_BYTES = 8 * 1024 * 1024
# 10-13 digits with spaces, dashes or brackets, but not a date range such as "2019-06 - 2021-05"
PHONE = re.compile(r"(?<![\w-])(?!\(?(?:19|20)\d\d[ )]*[-/ ])\+?\(?\d(?:[ ()-]{0,3}\d){9,12}(?!\d)")

LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")  # [text](address) in the resume file

DECLINE = "Decline to self-identify"

# key, label, group, suggestion, needs_confirm, help
PROFILE_FIELDS: list[dict] = [
    # ---- identity (from resume)
    {"key": "first_name", "label": "First name", "group": "Identity"},
    {"key": "last_name", "label": "Last name", "group": "Identity"},
    {"key": "email", "label": "Email", "group": "Identity"},
    {"key": "phone", "label": "Phone (with country code)", "group": "Identity"},
    {"key": "city", "label": "City", "group": "Identity"},
    {"key": "state", "label": "State / region", "group": "Identity"},
    {"key": "country", "label": "Country", "group": "Identity"},
    {"key": "linkedin", "label": "LinkedIn URL", "group": "Identity"},
    {"key": "github", "label": "GitHub URL", "group": "Identity"},
    {"key": "website", "label": "Portfolio / website", "group": "Identity"},
    {"key": "current_company", "label": "Current company", "group": "Experience"},
    {"key": "current_title", "label": "Current title", "group": "Experience"},
    {"key": "years_experience", "label": "Years of professional experience", "group": "Experience"},
    {"key": "school", "label": "University", "group": "Experience"},
    {"key": "degree", "label": "Degree", "group": "Experience"},
    {"key": "field_of_study", "label": "Field of study", "group": "Experience"},
    {"key": "graduation_year", "label": "Graduation year", "group": "Experience"},
    # ---- legal / personal: must be confirmed by you
    {"key": "work_auth_india", "label": "Legally authorized to work in India?", "group": "Work authorization",
     "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "work_auth_us", "label": "Legally authorized to work in the United States?", "group": "Work authorization",
     "suggest": "No", "confirm": True, "options": ["Yes", "No"]},
    {"key": "sponsorship_us", "label": "Will you need visa sponsorship to work in the US?", "group": "Work authorization",
     "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "work_auth_other", "label": "Authorized to work in the UK / EU / Canada / elsewhere?", "group": "Work authorization",
     "suggest": "No", "confirm": True, "options": ["Yes", "No"]},
    {"key": "sponsorship_other", "label": "Need sponsorship for UK / EU / Canada / elsewhere?", "group": "Work authorization",
     "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "remote_contractor_ok", "label": "OK to work remotely from India as a contractor / via an EOR?", "group": "Work authorization",
     "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "relocate", "label": "Willing to relocate?", "group": "Logistics",
     "suggest": "Open to relocation for the right role, with visa sponsorship", "confirm": True},
    {"key": "notice_period", "label": "Notice period", "group": "Logistics", "suggest": "", "confirm": True,
     "help": "e.g. 30 days, 60 days, Immediate"},
    {"key": "earliest_start", "label": "Earliest start date", "group": "Logistics", "suggest": "", "confirm": True,
     "help": "e.g. 30 days after offer, or a date"},
    {"key": "timezone_overlap", "label": "Can you overlap with US working hours?", "group": "Logistics",
     "suggest": "Yes, I can overlap 4+ hours with US time zones", "confirm": True},
    {"key": "salary_usd", "label": "Salary expectation for global remote roles (USD)", "group": "Compensation",
     "suggest": "USD 100,000 - 140,000 base, flexible for the right role", "confirm": True},
    {"key": "salary_inr", "label": "Expected CTC for India roles (INR)", "group": "Compensation", "suggest": "", "confirm": True,
     "help": "e.g. 30 LPA"},
    {"key": "current_ctc", "label": "Current CTC (INR)", "group": "Compensation", "suggest": "", "confirm": True,
     "help": "Indian forms often ask; leave empty to answer per job"},
    {"key": "how_heard", "label": "How did you hear about us? (default)", "group": "Defaults",
     "suggest": "Company careers page", "confirm": True},
    {"key": "age_18", "label": "Are you 18 or older?", "group": "Defaults", "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "background_check", "label": "Willing to undergo a background check?", "group": "Defaults",
     "suggest": "Yes", "confirm": True, "options": ["Yes", "No"]},
    {"key": "non_compete", "label": "Bound by a non-compete or similar agreement?", "group": "Defaults",
     "suggest": "No", "confirm": True, "options": ["Yes", "No"]},
    {"key": "security_clearance", "label": "Do you hold an active security clearance?", "group": "Defaults",
     "suggest": "No", "confirm": True, "options": ["Yes", "No"]},
    # ---- voluntary self-identification (US EEO); default is decline
    {"key": "eeo_gender", "label": "Gender (voluntary)", "group": "Voluntary self-ID", "suggest": DECLINE, "confirm": True},
    {"key": "eeo_race", "label": "Race / ethnicity (voluntary)", "group": "Voluntary self-ID", "suggest": DECLINE, "confirm": True},
    {"key": "eeo_veteran", "label": "Veteran status (voluntary)", "group": "Voluntary self-ID", "suggest": DECLINE, "confirm": True},
    {"key": "eeo_disability", "label": "Disability status (voluntary)", "group": "Voluntary self-ID", "suggest": DECLINE, "confirm": True},
    {"key": "pronouns", "label": "Pronouns (optional)", "group": "Voluntary self-ID", "suggest": "", "confirm": True},
]

FIELD_BY_KEY = {f["key"]: f for f in PROFILE_FIELDS}


@lru_cache(maxsize=1)
def resume_data() -> dict:
    """Your own master_resume.yaml, if you keep one. The bundled example is never read: its invented person
    would otherwise end up on real applications."""
    p = RESUME_DIR / "master_resume.yaml"
    if not p.exists():
        return {}
    try:
        cv = (yaml.safe_load(p.read_text(encoding="utf-8")) or {}).get("cv") or {}
    except yaml.YAMLError:
        return {}
    return {} if cv.get("email") == EXAMPLE_EMAIL else cv  # an unedited copy of the example


def resume_pdf() -> Path | None:
    out = RESUME_DIR / "rendercv_output"
    candidates = (sorted(UPLOAD_DIR.glob("*.pdf")) + sorted(out.glob("*_CV.pdf")) + sorted(out.glob("*.pdf"))
                  + sorted(RESUME_DIR.glob("*.pdf")))
    return candidates[0] if candidates else None


def uploaded_text() -> str:
    p = UPLOAD_DIR / "resume.txt"
    return p.read_text(encoding="utf-8") if p.exists() else ""


def save_resume_pdf(data: bytes, filename: str) -> dict[str, str]:
    """Replaces the uploaded resume. Returns the contact details found in it, for you to check before saving."""
    from pypdf import PdfReader  # only needed here
    from pypdf.errors import PyPdfError

    if len(data) > MAX_PDF_BYTES:
        raise ValueError("That PDF is larger than 8 MB.")
    if not data.startswith(b"%PDF"):
        raise ValueError("Upload your resume as a PDF file.")
    try:
        text = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(data)).pages[:10])
    except (PyPdfError, ValueError, KeyError, TypeError) as exc:
        raise ValueError("This PDF could not be read. Export it again without a password.") from exc
    text = re.sub(r"[ \t]+", " ", text).strip()
    if len(text) < 200:
        raise ValueError("No text found in this PDF (it looks like a scan). Export it from your editor as a normal PDF.")
    stem = re.sub(r"[^A-Za-z0-9 _.-]+", "_", Path(filename or "").stem).strip(" .") or "Resume"
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    target = UPLOAD_DIR / f"{stem[:80]}.pdf"
    target.write_bytes(data)
    (UPLOAD_DIR / "resume.txt").write_text(text, encoding="utf-8")
    for old in UPLOAD_DIR.glob("*.pdf"):
        if old != target:
            old.unlink()
    return contact_details(text)


def contact_details(text: str) -> dict[str, str]:
    found = {}
    first_line = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    if re.fullmatch(r"[^\W\d_][\w.'’-]*( [^\W\d_][\w.'’-]*){1,3}", first_line) and "resume" not in first_line.lower():
        name = first_line.title() if first_line.isupper() else first_line
        found["first_name"], _, found["last_name"] = name.partition(" ")
    if m := re.search(r"[\w.+-]+@[\w-]+(\.[\w-]+)+", text):
        found["email"] = m.group(0)
    if m := PHONE.search(text):
        found["phone"] = m.group(0)
    if m := re.search(r"linkedin\.com/in/([\w%-]+)", text, re.I):
        found["linkedin"] = f"https://www.linkedin.com/in/{m.group(1)}"
    if m := re.search(r"github\.com/([\w-]+)", text, re.I):
        found["github"] = f"https://github.com/{m.group(1)}"
    return found


def ready() -> bool:
    """Screening and form filling wait for a resume and the contact details every form asks for."""
    prof = effective()
    return bool(resume_pdf() and all(prof.get(k) for k in ("first_name", "last_name", "email", "phone", "country")))


def home() -> str:
    """Where you are based, in words for the AI and reply drafts. No city: the free AI routers do not need it."""
    country = effective().get("country", "")
    return f"{country} (IST, UTC+5:30)" if country.lower() == "india" else country


def derived_from_resume() -> dict[str, str]:
    cv = resume_data()
    name = (cv.get("name") or os.getenv("CANDIDATE_NAME", "")).strip()
    first, _, last = name.partition(" ")
    out = {
        "first_name": first,
        "last_name": last,
        "email": cv.get("email") or os.getenv("CANDIDATE_EMAIL", ""),
        "phone": str(cv.get("phone") or os.getenv("CANDIDATE_PHONE", "")),
        "website": cv.get("website") or os.getenv("CANDIDATE_PORTFOLIO", ""),
    }
    loc = (cv.get("location") or "").split("(")[0].strip()
    parts = [p.strip() for p in loc.split(",") if p.strip()]
    if parts:
        out["city"] = parts[0]
        out["country"] = parts[-1] if len(parts) > 1 else ""
        out["state"] = parts[1] if len(parts) > 2 else ""
    for s in cv.get("social_networks") or []:
        net, user = (s.get("network") or "").lower(), (s.get("username") or "").strip()
        if net == "linkedin" and user:
            out["linkedin"] = f"https://www.linkedin.com/in/{user}"
        elif net == "github" and user:
            out["github"] = f"https://github.com/{user}"
    sections = cv.get("sections") or {}
    exp = sections.get("experience") or []
    if exp:
        out["current_company"] = (exp[0].get("company") or "").split("(")[0].strip()
        out["current_title"] = (exp[0].get("position") or "").split("—")[0].strip()
        starts = [str(e.get("start_date")) for e in exp if e.get("start_date")]
        if starts:
            parts = (min(starts)[:7] + "-01").split("-")
            first_year, first_month = int(parts[0]), int(parts[1] or 1)
            months = (date.today().year - first_year) * 12 + date.today().month - first_month
            out["years_experience"] = str(max(months // 12, 0))
    edu = (sections.get("education") or [{}])[0]
    if edu:
        out["school"] = edu.get("institution", "")
        out["degree"] = edu.get("degree", "")
        out["field_of_study"] = edu.get("area", "")
        out["graduation_year"] = str(edu.get("end_date", ""))[:4]
    return {k: v for k, v in out.items() if v}


def effective() -> dict[str, str]:
    """Values used for applications: resume-derived facts overridden by what you saved.

    Suggestions for `confirm` fields are deliberately NOT included."""
    values = derived_from_resume()
    values.update(db.get_profile_values())
    values["full_name"] = f"{values.get('first_name', '')} {values.get('last_name', '')}".strip()
    values["location"] = ", ".join(v for v in (values.get("city"), values.get("state"), values.get("country")) if v)
    return values


def form_view() -> list[dict]:
    saved = db.get_profile_values()
    derived = derived_from_resume()
    rows = []
    for f in PROFILE_FIELDS:
        value = saved.get(f["key"]) or derived.get(f["key"], "")
        rows.append({
            **f,
            "value": value,
            "saved": f["key"] in saved,
            "missing": bool(f.get("confirm")) and f["key"] not in saved,
        })
    return rows


def _no_links(text, heading: bool = False) -> str:
    """Your links name you, so they stay out of what the AI reads. A heading also loses its ", live at [address](...)" part."""
    text = str(text or "")
    return LINK.sub(r"\1", re.sub(r",[^,\[]*\[[^\]]*\]\(.*", "", text) if heading else text)


def resume_summary(max_chars: int = 3500) -> str:
    """Compact, factual resume text used to ground every LLM answer."""
    if uploaded_text():
        return _anonymous(uploaded_text())[:max_chars]
    cv = resume_data()
    sections = cv.get("sections") or {}
    # No name, city, email or phone: the free AI routers never need them. Country only, for context.
    loc = str(cv.get("location") or "")
    lines = []
    if "india" in loc.lower():
        lines.append("Based in India" + (", open to remote work" if "remote" in loc.lower() else ""))
    for s in sections.get("summary") or []:
        lines.append(f"Summary: {s}")
    # skills and education first: long experience sections used to push them past the length cut
    for s in sections.get("skills") or []:
        lines.append(f"Skills ({s.get('label')}): {s.get('details')}")
    for e in sections.get("education") or []:
        lines.append(f"Education: {e.get('degree')} {e.get('area')}, {e.get('institution')} ({str(e.get('end_date'))[:4]})")
    for e in sections.get("experience") or []:
        when = e.get("date") or f"{e.get('start_date')} to {e.get('end_date')}"
        lines.append(f"- {e.get('position')} at {e.get('company')} ({when}):")
        for h in (e.get("highlights") or [])[:3]:
            lines.append(f"  * {_no_links(h)}")
    for p in sections.get("projects") or []:
        lines.append(f"- Project {_no_links(p.get('name'), heading=True)}: " + " ".join(_no_links(h) for h in (p.get("highlights") or [])[:1]))
    return "\n".join(lines)[:max_chars]


def _anonymous(text: str) -> str:
    """The uploaded resume without your name, email, phone and links: the AI never needs them."""
    text = re.sub(r"[\w.+-]+@[\w-]+(\.[\w-]+)+|(https?://|www\.)\S+|\b(linkedin|github)\.com/\S+", "", text)
    text = PHONE.sub("", text)
    prof = effective()
    for key in ("full_name", "first_name", "last_name", "city"):
        if len(prof.get(key, "")) >= 3:
            word = re.escape(prof[key])  # "Will" and "WILL", but never the verb "will"
            text = re.sub(rf"\b({word}|{word.upper()})\b", "", text)
    country = prof.get("country")
    return (f"Based in {country}\n" if country else "") + re.sub(r"\n\s*\n+", "\n", text).strip()


def past_employers() -> set[str]:
    out = set()
    for e in (resume_data().get("sections") or {}).get("experience") or []:
        company = (e.get("company") or "").lower()
        # "New Name (formerly Old Name)" is both names, or "ever worked at Old Name?" would get a false "No"
        for name in (company.split("(")[0], *re.findall(r"\((?:formerly|previously|now) ([^)]+)\)", company)):
            if name.strip():
                out.add(name.replace(" ltd.", "").replace(" inc.", "").strip())
    return out
