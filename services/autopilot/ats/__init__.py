"""ATS adapters: detect the platform behind a job URL and fetch its application form.

Every adapter returns the same normalized field list:
    {"key", "label", "type", "required", "options": [str], "section", "description"}
type is one of: text, textarea, file, select, multiselect, checkbox, boolean, date, number, location.
section is one of: standard, custom, eeo, location.
"""

from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

SUPPORTED = ("greenhouse", "ashby", "lever")

_GH_PATH = re.compile(r"greenhouse\.io/(?:embed/job_app)?/?([A-Za-z0-9_-]+)/jobs/(\d+)")
_ASHBY_PATH = re.compile(r"jobs\.ashbyhq\.com/([^/?#]+)/([0-9a-f-]{36})", re.I)
_LEVER_PATH = re.compile(r"jobs\.(?:eu\.)?lever\.co/([^/?#]+)/([0-9a-f-]{36})", re.I)


def detect(job: dict) -> dict | None:
    """Returns {"ats", "board", "job_id", "apply_url"} or None when the platform is not supported."""
    url = (job.get("url") or "").strip()
    source = (job.get("source") or "").lower()
    board = (job.get("ats_board") or "").strip()
    job_id = str(job.get("ats_job_id") or "").strip()

    m = _ASHBY_PATH.search(url)
    if m or source == "ashby":
        if m:
            board, job_id = board or m.group(1), job_id or m.group(2)
        if board and job_id:
            return {"ats": "ashby", "board": board, "job_id": job_id,
                    "apply_url": f"https://jobs.ashbyhq.com/{board}/{job_id}/application"}

    m = _LEVER_PATH.search(url)
    if m or source == "lever":
        if m:
            board, job_id = board or m.group(1), job_id or m.group(2)
        if board and job_id:
            host = "jobs.eu.lever.co" if "eu.lever.co" in url else "jobs.lever.co"
            return {"ats": "lever", "board": board, "job_id": job_id,
                    "apply_url": f"https://{host}/{board}/{job_id}/apply"}

    if "greenhouse" in url or source == "greenhouse" or "gh_jid=" in url:
        m = _GH_PATH.search(url)
        query = parse_qs(urlparse(url).query)
        if m:
            board, job_id = board or m.group(1), job_id or m.group(2)
        else:
            job_id = job_id or (query.get("gh_jid") or query.get("token") or [""])[0]
            board = board or (query.get("for") or [""])[0] or (job.get("company") or "").strip().lower()
        if board and job_id:
            return {"ats": "greenhouse", "board": board, "job_id": job_id,
                    "apply_url": f"https://job-boards.greenhouse.io/embed/job_app?for={board}&token={job_id}"}
    return None


def fetch_form(ats: str, board: str, job_id: str) -> dict:
    """Returns {"fields": [...], "open": bool, "title": str}. Raises on network errors."""
    if ats == "greenhouse":
        from . import greenhouse
        return greenhouse.fetch_form(board, job_id)
    if ats == "ashby":
        from . import ashby
        return ashby.fetch_form(board, job_id)
    if ats == "lever":
        from . import lever
        return lever.fetch_form(board, job_id)
    raise ValueError(f"unsupported ATS {ats}")
