"""Ashby: the hosted job page loads its form schema from a public GraphQL endpoint."""

from __future__ import annotations

import requests

API = "https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting"
QUERY = (
    "query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) {"
    " jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) {"
    " id title applicationForm { id sections { title fieldEntries { ... on FormFieldEntry {"
    " id field isRequired descriptionHtml isHidden } } } } } }"
)
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      "Content-Type": "application/json"}

TYPE_MAP = {
    "String": "text",
    "Email": "text",
    "Phone": "text",
    "LongText": "textarea",
    "File": "file",
    "Boolean": "boolean",
    "ValueSelect": "select",
    "MultiValueSelect": "multiselect",
    "Location": "location",
    "Date": "date",
    "Number": "number",
    "SocialLink": "text",
    "Url": "text",
}
STANDARD = {"_systemfield_name", "_systemfield_email", "_systemfield_resume", "_systemfield_location"}


def parse(data: dict) -> tuple[list[dict], str]:
    posting = (data.get("data") or {}).get("jobPosting")
    if not posting:
        return [], ""
    out = []
    for section in (posting.get("applicationForm") or {}).get("sections") or []:
        for entry in section.get("fieldEntries") or []:
            field = entry.get("field") or {}
            if entry.get("isHidden") or field.get("isDeactivated"):
                continue
            ftype = TYPE_MAP.get(field.get("type"), "text")
            path = field.get("path") or ""
            label = (field.get("title") or field.get("humanReadablePath") or path).strip()
            if field.get("type") == "Phone":
                label = label or "Phone"
            out.append({
                "key": path,
                "label": label,
                "type": ftype,
                "required": bool(entry.get("isRequired")),
                "options": [o for o in (str(v.get("label", "")).strip() for v in field.get("selectableValues") or []) if o],
                "section": "standard" if path in STANDARD else "custom",
                "description": (entry.get("descriptionHtml") or "")[:500],
                "ashby_type": field.get("type"),
            })
    return out, posting.get("title", "")


def fetch_form(board: str, job_id: str) -> dict:
    body = {"operationName": "ApiJobPosting",
            "variables": {"organizationHostedJobsPageName": board, "jobPostingId": job_id},
            "query": QUERY}
    res = requests.post(API, json=body, headers=UA, timeout=20)
    res.raise_for_status()
    data = res.json()
    if data.get("errors"):  # an API change must not read as "posting closed" and skip every Ashby job
        raise RuntimeError(f"Ashby API error: {str(data['errors'])[:200]}")
    fields, title = parse(data)
    closed = not (data.get("data") or {}).get("jobPosting")
    return {"open": not closed and bool(fields), "fields": fields, "title": title}
