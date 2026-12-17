"""Greenhouse: the public Job Board API returns the full question schema with `?questions=true`."""

from __future__ import annotations

import requests

API = "https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{job_id}?questions=true"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}

TYPE_MAP = {
    "input_text": "text",
    "textarea": "textarea",
    "input_file": "file",
    "multi_value_single_select": "select",
    "multi_value_multi_select": "multiselect",
    "input_hidden": None,
}
STANDARD_KEYS = {"first_name", "last_name", "preferred_name", "email", "phone", "resume", "cover_letter", "location"}


def _options(values) -> list[str]:
    return [str(v.get("label", "")).strip() for v in values or [] if str(v.get("label", "")).strip()]


def _pick_field(question: dict) -> dict | None:
    """A question can hold a file input plus a paste-text fallback; prefer the file for resumes."""
    fields = [f for f in question.get("fields") or [] if TYPE_MAP.get(f.get("type"), "x")]
    if not fields:
        return None
    for f in fields:
        if f.get("type") == "input_file":
            return f
    return fields[0]


def parse(data: dict) -> list[dict]:
    out: list[dict] = []

    def add(q: dict, section: str) -> None:
        f = _pick_field(q)
        if not f:
            return
        name = f.get("name") or ""
        ftype = TYPE_MAP.get(f.get("type"), "text")
        if name == "location":
            ftype = "location"  # autocomplete that also fills the hidden latitude/longitude
        text_alt = next((x.get("name") for x in q.get("fields") or [] if x.get("type") == "textarea" and x is not f), None)
        out.append({
            "key": name,
            "label": (q.get("label") or name).strip(),
            "type": ftype,
            "required": bool(q.get("required")),
            "options": _options(f.get("values")),
            "section": "standard" if name in STANDARD_KEYS else section,
            "description": (q.get("description") or "")[:500],
            "text_alt": text_alt,
        })

    for q in data.get("questions") or []:
        add(q, "custom")
    for q in data.get("location_questions") or []:
        add(q, "location")
    for block in data.get("compliance") or []:
        for q in block.get("questions") or []:
            add(q, "eeo")
    demo = data.get("demographic_questions") or {}
    for q in demo.get("questions") or []:
        qtype = TYPE_MAP.get(q.get("type"), "select")
        out.append({
            "key": f"demographic_{q.get('id')}",
            "label": (q.get("label") or "").strip(),
            "type": qtype or "select",
            "required": bool(q.get("required")),
            "options": [str(o.get("label", "")).strip() for o in q.get("answer_options") or []],
            "section": "eeo",
            "description": "",
        })
    # Required education / employment blocks (school, degree, dates as searchable dropdowns) are not filled
    # automatically yet. Modelled as a required hand-finished step, so the submitter stops before the click
    # instead of sending a form the employer will reject.
    for block in ("education", "employment"):
        if data.get(block) == f"{block}_required":
            out.append({"key": f"__{block}__", "label": f"{block.title()} section (finish by hand)", "type": "manual",
                        "required": True, "options": [], "section": "manual", "description": ""})
    return out


def fetch_form(board: str, job_id: str) -> dict:
    res = requests.get(API.format(board=board, job_id=job_id), headers=UA, timeout=20)
    if res.status_code == 404:
        return {"open": False, "fields": [], "title": ""}
    res.raise_for_status()
    data = res.json()
    return {"open": True, "fields": parse(data), "title": data.get("title", "")}
