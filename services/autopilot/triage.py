"""Picks which scraped jobs are worth applying to, then prepares their applications.

Eligibility (rules, no LLM): a candidate based in India can take India roles and remote roles that
are not restricted to another country. Seniority outside the target band is skipped.
Fit (free LLM, rule fallback): 1-5 score from resume vs job description.
"""

from __future__ import annotations

import re
from datetime import datetime

import ats
import answerer
import db
import llm
import candidate as profile

# word boundaries: "Indiana" / "Indianapolis" are not India; APAC / Asia only count when the role is remote
INDIA_LOC = re.compile(r"\b(india|bengaluru|bangalore|gurugram|gurgaon|noida|delhi|hyderabad|pune|mumbai|chennai)\b|"
                       r"remote[^;|]*\b(apac|asia)\b|\b(apac|asia)\b[^;|]*remote", re.I)
GLOBAL_REMOTE = re.compile(r"anywhere|worldwide|global|international|any location|distributed", re.I)
REMOTE = re.compile(r"remote", re.I)
RESTRICTED_REMOTE = re.compile(
    r"remote\s*[-,(:/]?\s*(us|usa|u\.s\.|united states|canada|north america|americas|namer|amer|na|uk|united kingdom|europe|"
    r"eu|emea|latam|germany|australia|brazil|mexico|ireland|netherlands|spain|france|poland|israel|japan|singapore)\b|"
    r"\b(us|usa|u\.s\.|united states|canada|north america|namer|amer|uk|europe|emea|latam)\b[^,;]*remote",
    re.I,
)
DESC_RESTRICTION = re.compile(
    r"must (be|reside|live) (located |based )?in the (us|u\.s\.|united states)|"
    r"(us|u\.s\.)-based (candidates|applicants) only|only (consider|accept) (candidates|applicants) (located|based|residing) in|"
    r"must be authori[sz]ed to work in the (us|u\.s\.|united states)|this role is (only )?open to (candidates|residents) in",
    re.I,
)
SENIORITY_SKIP = re.compile(
    r"\b(intern|internship|new grad|graduate program|phd|principal|distinguished|fellow|director|head of|vp|vice president|"
    r"chief|manager|lead recruiter|apprentice|junior|associate engineer|entry level)\b",
    re.I,
)
DESC_INDIA = re.compile(r"(remote|hire|hiring|based|located|work from)[^.]{0,60}\bindia\b|\bindia\b[^.]{0,40}(remote|eligible|welcome)", re.I)
OFF_TRACK = re.compile(
    r"\b(security|research scientist|scientist|post-training|hardware|firmware|asic|fpga|mechanical|electrical|"
    r"ios|android|mobile engineer|frontend engineer|front-end|designer|data analyst|support|sales|solutions|account)\b",
    re.I,
)


def eligibility(job: dict) -> tuple[bool, str]:
    title = job.get("title") or ""
    loc = job.get("location") or ""
    desc = (job.get("description") or "")[:4000]
    if SENIORITY_SKIP.search(title):
        return False, f"seniority/track not targeted ({SENIORITY_SKIP.search(title).group(0)})"
    if OFF_TRACK.search(title):
        return False, f"different track ({OFF_TRACK.search(title).group(0)})"
    prof = profile.effective()
    us_ok = answerer._yes(prof.get("work_auth_us")) is True
    if INDIA_LOC.search(loc):
        return True, "India-based role"
    if REMOTE.search(loc) and DESC_INDIA.search(desc) and not DESC_RESTRICTION.search(desc):
        return True, "remote, description welcomes India"
    if RESTRICTED_REMOTE.search(loc) or (REMOTE.search(loc) and DESC_RESTRICTION.search(desc)):
        return (True, "remote, US-restricted (you are US-authorized)") if us_ok else (False, "remote but restricted to another country")
    if GLOBAL_REMOTE.search(loc):
        return True, "remote, worldwide"
    if REMOTE.search(loc):
        country = answerer.job_country(job)
        if country in ("us", "other"):  # "San Mateo (Remote)" means remote within that country
            if country == "us" and us_ok:
                return True, "remote in the US (you are US-authorized)"
            return False, f"remote within another country ({loc})"
        return True, "remote, no country restriction"
    country = answerer.job_country(job)
    if country == "us" and us_ok:
        return True, "US role (you are US-authorized)"
    if db.setting("allow_onsite_abroad") == "1":
        return True, "on-site abroad (allowed in settings)"
    return False, f"on-site outside India ({loc or 'unknown location'})"


FIT_SYSTEM = (
    "You screen jobs for one candidate. Score how well the candidate fits on a 1-5 scale (5 = strong match on stack, "
    "seniority and domain; 3 = plausible; 1 = poor). Judge only from the resume and job text. Be strict about required "
    "years, domain (e.g. ML research vs infra) and seniority."
)


def fit_score(job: dict) -> tuple[float, str]:
    user = (
        f"RESUME:\n{profile.resume_summary(2500)}\n\nJOB: {job.get('title')} at {job.get('company')} ({job.get('location')})\n"
        f"{(job.get('description') or '')[:2500]}\n\n"
        'Return {"score": <1-5 number>, "reason": "<one sentence: strongest match and biggest gap>"}'
    )
    for _ in range(2):  # one retry when the model answers but not in the asked shape
        data = llm.complete_json(FIT_SYSTEM, user)
        if data is None:
            return None, AI_DOWN
        score = _parse_score(data)
        if score is not None:
            return max(1.0, min(5.0, score)), str(data.get("reason") or "")[:300]
    return None, AI_UNREADABLE


AI_DOWN = "AI screen unavailable"
AI_UNREADABLE = "AI reply had no readable score"


def _parse_score(data: dict) -> float | None:
    """Accepts 4, "4", "4.5/5", "4 out of 5" under the usual key names."""
    for k in ("score", "rating", "fit", "fit_score"):
        v = data.get(k)
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)):
            return float(v)
        if isinstance(v, str):
            m = re.search(r"\d+(?:\.\d+)?", v)
            if m:
                return float(m.group())
    return None


MAX_ACTIVE_PER_COMPANY = 2  # applying to many roles at one company reads as spam
UNSUPPORTED_SITE = "apply on the company site (form not supported yet)"


def candidates(limit: int) -> list[dict]:
    with db.ro() as conn:
        rows = conn.execute(
            """
            SELECT j.*, e.final_score FROM jobs j JOIN job_evaluations e ON e.job_id = j.id
            LEFT JOIN apply_queue q ON q.job_id = j.id
            LEFT JOIN applications a ON a.job_id = j.id
            WHERE q.job_id IS NULL AND (a.status IS NULL OR a.status IN ('IDENTIFIED', 'TAILORED'))
              AND e.final_score >= 3.5
            ORDER BY e.final_score DESC, j.salary_max DESC
            LIMIT ?
            """,
            (limit * 6,),
        ).fetchall()
    return [dict(r) for r in rows]


def triage(limit: int | None = None) -> dict:
    limit = limit or db.setting_int("triage_batch", 40)
    min_fit = db.setting_float("min_fit_score", 3.5)
    stats = {"seen": 0, "screened": 0, "queued": 0, "skipped": 0, "unsupported": 0}
    with db.ro() as conn:
        active = {r[0]: r[1] for r in conn.execute(
            "SELECT lower(j.company), COUNT(*) FROM apply_queue q JOIN jobs j ON j.id = q.job_id "
            "WHERE q.state != 'SKIPPED' GROUP BY lower(j.company)").fetchall()}
    for job in candidates(limit):
        if stats["queued"] >= limit:
            break
        stats["seen"] += 1
        target = ats.detect(job)
        if not target:
            # recorded once so later scans stop re-reading it; it stays listed under Find jobs as "apply on site"
            db.queue_upsert(job["id"], state=db.SKIPPED, apply_url=job.get("url"),
                            eligibility=UNSUPPORTED_SITE)
            stats["unsupported"] += 1
            continue
        ok, why = eligibility(job)
        if not ok:
            db.queue_upsert(job["id"], **target_fields(target), state=db.SKIPPED, eligibility=why)
            stats["skipped"] += 1
            continue
        company = (job.get("company") or "").lower()
        if active.get(company, 0) >= MAX_ACTIVE_PER_COMPANY:
            db.queue_upsert(job["id"], **target_fields(target), state=db.SKIPPED,
                            eligibility=f"{why}; already {MAX_ACTIVE_PER_COMPANY} roles in progress at {job['company']}")
            stats["skipped"] += 1
            continue
        if stats["screened"] >= limit:  # each screen is one AI call: keep a scan's cost bounded
            break
        stats["screened"] += 1
        score, reason = fit_score(job)
        if score is None and reason == AI_UNREADABLE:  # this job only: do not block the rest of the batch on it
            db.queue_upsert(job["id"], **target_fields(target), state=db.SKIPPED,
                            eligibility=f"{why}; could not be screened (unreadable AI reply): queue it yourself if it fits")
            stats["skipped"] += 1
            continue
        if score is None:  # never fall back to the inflated rule score: retry next cycle
            stats["deferred"] = "AI screen unavailable; remaining jobs wait for the next cycle"
            db.log_event("triage", "AI screen unavailable; stopped early, will retry next cycle")
            break
        if score < min_fit:
            db.queue_upsert(job["id"], **target_fields(target), state=db.SKIPPED, fit_score=score, fit_reason=reason,
                            eligibility=f"{why}; fit {score:.1f} < {min_fit}")
            stats["skipped"] += 1
            continue
        active[company] = active.get(company, 0) + 1
        db.queue_upsert(job["id"], **target_fields(target), state=db.QUEUED, fit_score=score, fit_reason=reason, eligibility=why)
        db.log_event("triage", f"queued {job['company']} / {job['title']} (fit {score:.1f}: {reason})", job["id"])
        stats["queued"] += 1
    return stats


def target_fields(target: dict) -> dict:
    return {"ats": target["ats"], "board": target["board"], "ats_job_id": target["job_id"], "apply_url": target["apply_url"]}


ADDED_BY_YOU = "added by you"  # auto mode never sends these without your approval


def sent_or_sending(item: dict | None) -> bool:
    """The application went out, is going out, or its submit button was already clicked once."""
    return bool(item) and (item["state"] in (db.SUBMITTING, db.SUBMITTED) or bool(item.get("submit_clicked_at")))


def _values(answers: dict) -> dict:
    return {k: a.get("value") for k, a in (answers or {}).items()}


def next_state(item: dict, answers: dict, unresolved: list) -> str:
    """NEEDS_INPUT while questions are open. An approval only stands for the answers you approved: if they
    change (new AI answers, a newly saved answer), the job goes back to READY for you to approve again.
    A new job whose AI answers failed (provider down) stays QUEUED and is prepared again next cycle."""
    if item["state"] == db.QUEUED and any(u.get("reason") == answerer.AI_UNAVAILABLE for u in unresolved):
        return db.QUEUED
    if unresolved:
        return db.NEEDS_INPUT
    if item["state"] == db.APPROVED and _values(answers) == _values(item.get("answers")):
        return db.APPROVED
    return db.READY


def enqueue(job_id: str) -> dict:
    """Manually queue one job (skips eligibility and fit checks)."""
    job = db.job_get(job_id)
    if not job:
        raise KeyError(job_id)
    if sent_or_sending(db.queue_get(job_id)):
        raise ValueError("This application was already sent (or its submit button was clicked).")
    target = ats.detect(job)
    if not target:
        raise ValueError("This job's ATS is not supported for auto-apply (Greenhouse, Ashby and Lever are).")
    db.queue_upsert(job_id, **target_fields(target), state=db.QUEUED, eligibility=ADDED_BY_YOU, last_error=None)
    return prepare_one(job_id)


def prepare_one(job_id: str, regenerate: bool = False) -> dict:
    item = db.queue_get(job_id)
    if not item:
        raise KeyError(job_id)
    if sent_or_sending(item):
        raise ValueError("This application was already sent (or its submit button was clicked); its form is not re-fetched.")
    job = db.job_get(job_id) or {}
    fields = item.get("fields") or []
    if not fields or regenerate:
        form = ats.fetch_form(item["ats"], item["board"], item["ats_job_id"])
        if not form["open"]:
            if db.queue_update_if(job_id, (item["state"],), state=db.SKIPPED, last_error="posting closed or form not found"):
                db.log_event("prepare", "posting closed, skipped", job_id)
            return db.queue_get(job_id)
        fields = form["fields"]
    previous = {} if regenerate else (item.get("answers") or {})
    if regenerate:
        previous = {k: v for k, v in (item.get("answers") or {}).items() if v.get("source") == "user"}
    answers, unresolved = answerer.resolve(job, fields, previous)
    # the AI call takes a while: answers you saved meanwhile win over what it produced
    current = db.queue_get(job_id) or item
    mine = {k: v for k, v in (current.get("answers") or {}).items() if v.get("source") == "user"}
    if any(answers.get(k) != v for k, v in mine.items()):
        answers, unresolved = answerer.resolve(job, fields, {**answers, **mine}, use_llm=False, prior_unresolved=unresolved)
    state = next_state(current, answers, unresolved)
    if not db.queue_update_if(job_id, (current["state"],), unchanged_since=current.get("updated_at"), fields=fields,
                              answers=answers, unresolved=unresolved, state=state,
                              prepared_at=datetime.utcnow().isoformat(timespec="seconds")):
        return db.queue_get(job_id)  # changed meanwhile (approved, sent, skipped, edited): keep that
    db.log_event("prepare", f"{state}: {len(answers)} answered, {len(unresolved)} need you", job_id)
    return db.queue_get(job_id)


def prepare_pending(limit: int = 25) -> dict:
    """Prepares new jobs, then retries jobs whose AI answers failed earlier (provider timeout), so questions the
    AI can answer do not sit on your dashboard."""
    stats = {"prepared": 0, "ai_retried": 0, "errors": 0}
    todo = [(i, "prepared") for i in db.queue_list([db.QUEUED], limit=limit)]
    if llm.available():
        todo += [(i, "ai_retried") for i in db.queue_list([db.NEEDS_INPUT], limit=500)
                 if any(u.get("reason") == answerer.AI_UNAVAILABLE for u in i.get("unresolved") or [])]
    for item, kind in todo[:limit]:
        try:
            prepare_one(item["job_id"])
            stats[kind] += 1
        except Exception as exc:
            stats["errors"] += 1
            db.queue_upsert(item["job_id"], last_error=str(exc)[:500])
            db.log_event("prepare", f"error: {exc}", item["job_id"])
    return stats


def refresh_needs_input() -> int:
    """Re-resolves NEEDS_INPUT/READY jobs after you save profile facts or answers (no new LLM calls)."""
    n = 0
    for item in db.queue_list([db.NEEDS_INPUT, db.READY, db.APPROVED], limit=500):
        job = db.job_get(item["job_id"]) or {}
        answers, unresolved = answerer.resolve(job, item.get("fields") or [], item.get("answers") or {}, use_llm=False,
                                               prior_unresolved=item.get("unresolved"))
        # keep previously generated LLM answers; fields still waiting on the LLM stay unresolved
        state = next_state(item, answers, unresolved)
        if not db.queue_update_if(item["job_id"], (item["state"],), unchanged_since=item.get("updated_at"),
                                  answers=answers, unresolved=unresolved, state=state):
            continue  # the submit thread (or you) changed it meanwhile
        if item["state"] == db.APPROVED and state == db.READY:
            db.log_event("prepare", "answers changed after approval; approve it again", item["job_id"])
        n += 1
    return n
