"""Lever: no public question API, so parse the hosted /apply page.

Standard inputs use fixed names (name, email, phone, org, urls[LinkedIn], resume, comments).
Custom question cards carry their schema as JSON in hidden `cards[<id>][baseTemplate]` inputs,
and their answers go to `cards[<id>][field<n>]`.
"""

from __future__ import annotations

import json

import requests
from bs4 import BeautifulSoup

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}

STANDARD = [
    ("resume", "Resume/CV", "file", True),
    ("name", "Full name", "text", True),
    ("email", "Email", "text", True),
    ("phone", "Phone", "text", False),
    ("location", "Current location", "location", False),
    ("pronouns", "Pronouns", "text", False),
    ("org", "Current company", "text", False),
    ("urls[LinkedIn]", "LinkedIn URL", "text", False),
    ("urls[GitHub]", "GitHub URL", "text", False),
    ("urls[Portfolio]", "Portfolio URL", "text", False),
    ("urls[Other]", "Other website", "text", False),
    ("comments", "Additional information", "textarea", False),
]
CARD_TYPES = {
    "text": "text",
    "textarea": "textarea",
    "multiple-choice": "select",
    "multiple-select": "multiselect",
    "dropdown": "select",
    "file-upload": "file",
    "date": "date",
}


def parse(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    present = {i.get("name") for i in soup.select("input[name], textarea[name], select[name]")}
    out = []
    for key, label, ftype, required in STANDARD:
        if key in present:
            node = soup.find(attrs={"name": key})
            req = required or bool(node is not None and node.has_attr("required"))
            options: list[str] = []
            boxes = soup.select(f'input[type="checkbox"][name="{key}"]')
            if boxes:  # e.g. pronouns is a group of checkboxes, not a text box
                ftype = "multiselect"
                options = [b.get("value", "").strip() for b in boxes if b.get("value", "").strip()]
            out.append({"key": key, "label": label, "type": ftype, "required": req, "options": options, "section": "standard", "description": ""})

    for hidden in soup.select('input[name$="[baseTemplate]"]'):
        prefix = hidden["name"][: -len("[baseTemplate]")]  # cards[<id>] or surveysResponses[<id>]
        answer_prefix = f"{prefix}[responses]" if prefix.startswith("surveysResponses") else prefix
        try:
            template = json.loads(hidden.get("value") or "{}")
        except ValueError:
            continue
        for idx, f in enumerate(template.get("fields") or []):
            out.append({
                "key": f"{answer_prefix}[field{idx}]",
                "label": (f.get("text") or "").strip(),
                "type": CARD_TYPES.get(f.get("type"), "text"),
                "required": bool(f.get("required")),
                "options": [str(o.get("text", "")).strip() for o in f.get("options") or []],
                "section": "eeo" if prefix.startswith("surveysResponses") else "custom",
                "description": (f.get("description") or "")[:500],
            })

    for sel in soup.select('select[name^="eeo["]'):
        label_node = sel.find_previous(class_="application-label") or sel.find_previous("label")
        out.append({
            "key": sel["name"],
            "label": (label_node.get_text(" ", strip=True) if label_node else sel["name"]),
            "type": "select",
            "required": False,
            "options": [o.get_text(strip=True) for o in sel.find_all("option") if o.get("value")],
            "section": "eeo",
            "description": "",
        })
    return out


def fetch_form(board: str, job_id: str) -> dict:
    res = requests.get(f"https://jobs.lever.co/{board}/{job_id}/apply", headers=UA, timeout=20)
    if res.status_code == 404:
        return {"open": False, "fields": [], "title": ""}
    res.raise_for_status()
    title_node = BeautifulSoup(res.text, "html.parser").select_one(".posting-headline h2, .posting-header h2, h2")
    fields = parse(res.text)
    return {"open": bool(fields), "fields": fields, "title": title_node.get_text(strip=True) if title_node else ""}
