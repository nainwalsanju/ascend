"""Candidate profile: facts read from master_resume.yaml plus the answers only you can give.

PROFILE_FIELDS is the "fill this once" list shown on the dashboard's Profile tab. Fields marked
`confirm` carry a suggestion but are NOT used on an application until you save them, because they
are legal or personal statements (work authorization, salary, notice period, ...).
"""

from __future__ import annotations

import os
from datetime import date
from functools import lru_cache
from pathlib import Path

import yaml

import db

RESUME_DIR = Path(os.getenv("RESUMES_DIR", "/app/resume"))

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
     "help": "e.g. 45 LPA"},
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
    for name in ("master_resume.yaml", "master_resume.example.yaml"):
        p = RESUME_DIR / name
        if p.exists():
            try:
                return (yaml.safe_load(p.read_text(encoding="utf-8")) or {}).get("cv", {})
            except yaml.YAMLError:
                return {}
    return {}


def resume_pdf() -> Path | None:
    out = RESUME_DIR / "rendercv_output"
    candidates = sorted(out.glob("*_CV.pdf")) + sorted(out.glob("*.pdf")) + sorted(RESUME_DIR.glob("*.pdf"))
    return candidates[0] if candidates else None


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
    if out.get("city", "").lower() == "dehradun":
        out["state"] = "Uttarakhand"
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


def resume_summary(max_chars: int = 3500) -> str:
    """Compact, factual resume text used to ground every LLM answer."""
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
        lines.append(f"- {e.get('position')} at {e.get('company')} ({e.get('start_date')} to {e.get('end_date')}):")
        for h in (e.get("highlights") or [])[:3]:
            lines.append(f"  * {h}")
    for p in sections.get("projects") or []:
        lines.append(f"- Project {p.get('name')}: " + " ".join((p.get("highlights") or [])[:1]))
    return "\n".join(lines)[:max_chars]


def past_employers() -> set[str]:
    out = set()
    for e in (resume_data().get("sections") or {}).get("experience") or []:
        name = (e.get("company") or "").split("(")[0].strip().lower()
        if name:
            out.add(name.replace(" ltd.", "").replace(" inc.", "").strip())
    return out
