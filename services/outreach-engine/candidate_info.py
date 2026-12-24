"""Who the outreach is from. Read from resume/master_resume.yaml, then the CANDIDATE_* variables.

Anything missing stays empty: a cold email must never carry someone else's name or an invented achievement.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import yaml

RESUME_FILE = Path(os.getenv("RESUMES_DIR", "/app/resume")) / "master_resume.yaml"
EXAMPLE_EMAIL = "candidate@example.com"  # an unedited copy of the bundled example does not count


def _no_links(text, heading: bool = False) -> str:
    """Resume text without [text](address) links. A heading also loses its ", live at [address](...)" part."""
    text = str(text or "").strip()
    return re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", re.sub(r",[^,\[]*\[[^\]]*\]\(.*", "", text) if heading else text)


def load() -> dict:
    cv = {}
    if RESUME_FILE.exists():
        try:
            cv = (yaml.safe_load(RESUME_FILE.read_text(encoding="utf-8")) or {}).get("cv") or {}
        except yaml.YAMLError as exc:
            print(f"[Outreach] master_resume.yaml could not be read: {exc}")
    if cv.get("email") == EXAMPLE_EMAIL:
        cv = {}
    social = {(s.get("network") or "").lower(): (s.get("username") or "").strip() for s in cv.get("social_networks") or []}
    sections = cv.get("sections") or {}
    jobs = sections.get("experience") or []
    wins = [((e.get("company") or "").strip(), _no_links(h)) for e in jobs for h in e.get("highlights") or [] if h]
    wins += [(_no_links(p.get("name"), heading=True), _no_links(h)) for p in sections.get("projects") or [] for h in p.get("highlights") or [] if h]
    env = lambda key: os.getenv(f"CANDIDATE_{key}", "").strip()  # noqa: E731
    return {
        "name": cv.get("name") or env("NAME"),
        "email": cv.get("email") or env("EMAIL"),
        "phone": str(cv.get("phone") or env("PHONE")),
        "location": cv.get("location") or env("LOCATION"),
        "website": cv.get("website") or env("PORTFOLIO"),
        "linkedin": f"https://www.linkedin.com/in/{social['linkedin']}" if social.get("linkedin") else env("LINKEDIN"),
        "github": f"https://github.com/{social['github']}" if social.get("github") else env("GITHUB"),
        "title": env("TITLE") or ((jobs[0].get("position") or "").split("—")[0].strip() if jobs else ""),
        "wins": wins,  # (employer or project, resume bullet)
    }


def connection_note(greeting: str, company: str, role: str) -> str:
    """LinkedIn note, under 280 characters."""
    me = load()
    about = f"I'm a {me['title']}. " if me["title"] else ""
    return f"Hi {greeting}, saw {company} is hiring for {role}. {about}Would love to connect!"[:280]
