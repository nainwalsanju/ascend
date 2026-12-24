"""Answers application questions truthfully, or flags them for you.

Resolution order per field:
  1. your saved answer for the same question (answer bank)
  2. a rule that maps the question to a profile fact (name, links, work authorization, salary...)
  3. the free LLM, grounded in the resume, for non-sensitive questions only (motivation, tech experience)
  4. otherwise: required -> "needs your input" on the dashboard; optional -> left blank

Legal and personal questions (work authorization, sponsorship, salary, notice period, EEO, criminal
history...) are never answered by the LLM. They come from your saved profile or wait for you.
"""

from __future__ import annotations

import json
import re
from typing import Any

import db
import llm
import candidate as profile

RESUME_TOKEN = "__RESUME__"

SENSITIVE = re.compile(
    r"authori[sz]|sponsor|visa|citizen|clearance|salary|compensation|\bctc\b|\blpa\b|pay (range|expectation)|"
    r"notice period|start date|when can you start|relocat|criminal|convict|felony|background check|non-?compete|"
    r"gender|\brace\b|ethnic|hispanic|latin|veteran|disabilit|pronoun|sexual orientation|transgender|lgbt|"
    r"date of birth|\bage\b|18 years|over 18|previously (been )?(employed|worked|applied|interviewed)|ever (been )?(employed|worked)|"
    r"referr|referred|relative|family member|government (official|employee)|export control|itar|"
    r"office .*days|days .*office|in-office|on-?site|hybrid|commut|located in|reside|time ?zone|overlap|"
    r"social security|\bssn\b|passport|national id|aadhaar|pan card|sanction|embargo|nationality|"
    r"permanent resident|green card|asylum|refugee|cuba|\biran\b|north korea|syria|crimea|"
    r"work permit|eligib|right to work|legally|lawful|immigration|residency|entitled to work",
    re.I,
)
DECLINE_RE = re.compile(r"decline|prefer not|don.?t wish|do not wish|not to (answer|disclose|say)|choose not|rather not", re.I)
CONSENT_RE = re.compile(r"\b(i agree|agree to|consent|acknowledg|i certify|certify that|i confirm|privacy (policy|notice)|"
                        r"data (processing|protection)|gdpr|terms)\b", re.I)

US_LOC_RE = re.compile(r"\b(u\.?s\.?a?|united states|america|us-based)\b", re.I)  # job locations: "Remote - US"
# question text is lowercased, so the bare word "us" ("work with us") must not count as the United States
US_RE = re.compile(r"\bu\.s\.?a?\b|\busa\b|united states|\bamerica\b|\bus-based\b|\b(?:the|in) us\b|^us\b", re.I)
INDIA_RE = re.compile(r"\b(india|bengaluru|bangalore|gurugram|gurgaon|noida|delhi|hyderabad|pune|mumbai|chennai)\b", re.I)  # not "Indiana"
OTHER_COUNTRY_RE = re.compile(r"\b(uk|united kingdom|canada|europe|eu\b|germany|ireland|netherlands|france|spain|poland|"
                              r"singapore|australia|japan|israel|switzerland|mexico|brazil|uae)\b", re.I)


def _options_text(field: dict) -> str:
    opts = field.get("options") or []
    return " | ".join(o if isinstance(o, str) else str(o.get("label") or o.get("value") or "") for o in opts)


def qkey(label: str) -> str:
    text = re.sub(r"[^a-z0-9 ]+", " ", (label or "").lower())
    return re.sub(r"\s+", " ", text).strip()[:200]


# ---------------------------------------------------------------- option matching
def _norm(s: str) -> str:
    return qkey(s)


_ASKED_VERB = {"are": "am", "will": "will", "do": "do", "have": "have"}
_NEGATED = {"am": r"i am not|i m not", "will": r"i will not|i won t", "do": r"i do not|i don t", "have": r"i have not|i haven t"}


def _yes_no_option(head: str, options: list[str], label: str) -> str | None:
    """Yes/no onto "I am / I am not" options, only when the option answers the verb the question asked:
    "Will you require sponsorship?" answered No must never pick "I am not authorized to work"."""
    asked = re.search(r"\b(are|will|do|have) you\b", _norm(label))
    if not asked:
        return None
    verb = _ASKED_VERB[asked.group(1)]
    negative = [o for o in options if re.match(rf"^({_NEGATED[verb]})\b", _norm(o))]
    positive = [o for o in options if re.match(rf"^i {verb}\b", _norm(o)) and o not in negative]
    picked = negative if head == "no" else positive
    # with several ("I am a U.S. citizen", "I am a permanent resident"...) a bare yes/no cannot pick one
    return picked[0] if len(picked) == 1 and positive and negative else None


def match_option(value: Any, options: list[str], label: str = "") -> str | None:
    if value is None or not options:
        return None
    v = _norm(str(value))
    if not v:
        return None
    by_norm = {_norm(o): o for o in options}
    if v in by_norm:
        return by_norm[v]
    if v in ("yes", "no") or v.startswith(("yes ", "no ")):
        head = v.split()[0]
        for o in options:
            on = _norm(o)
            if on == head or on.startswith(head + " "):
                return o
        picked = _yes_no_option(head, options, label)
        if picked:
            return picked
    if DECLINE_RE.search(v):
        for o in options:
            if DECLINE_RE.search(o):
                return o
    num = re.match(r"^(\d+(?:\.\d+)?)\+?(?: years?)?$", v)
    if num:
        n = float(num.group(1))
        for o in options:
            on = _norm(o)
            rng = re.search(r"(\d+)\s*(?:to|-)\s*(\d+)", o)
            if rng and float(rng.group(1)) <= n <= float(rng.group(2)):
                return o
            plus = re.search(r"(\d+)\s*\+|(\d+) or more|more than (\d+)|over (\d+)", o, re.I)
            if plus:
                lo = float(next(g for g in plus.groups() if g))
                if n >= lo:
                    return o
            if on == str(int(n)):
                return o
    # containment on word boundaries: the longest option inside the answer, else the shortest option holding it
    # ("30 days" must pick "30 days", not "Less than 30 days")
    inside = [o for o in options if len(_norm(o)) >= 3 and f" {_norm(o)} " in f" {v} "]
    if inside:
        return max(inside, key=lambda o: len(_norm(o)))
    holding = [o for o in options if len(v) >= 3 and f" {v} " in f" {_norm(o)} "]
    if holding:
        return min(holding, key=lambda o: len(_norm(o)))
    vt = set(v.split())
    best, score = None, 0.0
    for o in options:
        ot = set(_norm(o).split())
        if not ot:
            continue
        s = len(vt & ot) / len(vt | ot)
        if s > score:
            best, score = o, s
    return best if score >= 0.5 else None


# ---------------------------------------------------------------- job context helpers
def job_country(job: dict) -> str:
    if job.get("_country"):
        return job["_country"]
    loc = f"{job.get('location', '')}"
    if INDIA_RE.search(loc):
        return "india"
    if US_LOC_RE.search(loc) or re.search(r",\s*(CA|NY|WA|TX|MA|IL|CO|GA|FL|NJ|VA|OR|PA|NC|DC)\b", loc) or \
            re.search(r"san francisco|san mateo|palo alto|mountain view|sunnyvale|san jose|redwood city|menlo park|oakland|"
                      r"berkeley|los angeles|san diego|new york|nyc|brooklyn|seattle|bellevue|portland|austin|dallas|"
                      r"houston|boston|chicago|denver|boulder|atlanta|miami|washington|philadelphia|pittsburgh|"
                      r"salt lake|phoenix|raleigh|minneapolis|detroit|nashville|\bsf\b|bay area", loc, re.I):
        return "us"
    if OTHER_COUNTRY_RE.search(loc) or re.search(r"london|toronto|berlin|dublin|amsterdam|paris|vancouver|sydney|tel aviv", loc, re.I):
        return "other"
    return "unknown"


def _country_in(text: str, job: dict) -> str:
    if INDIA_RE.search(text):
        return "india"
    if US_RE.search(text):
        return "us"
    if OTHER_COUNTRY_RE.search(text):
        return "other"
    return job_country(job)


COUNTRY_RELATIVE = re.compile(r"(the|this) country|country (in which|where|of (this|the) (role|job|position))|"
                              r"location of (this|the) (role|job|position)|where (this|the) (role|job) is", re.I)
WORK_ELIGIBILITY = re.compile(r"authori[sz]|sponsor|visa|eligible to work|right to work|legally", re.I)


def form_country(fields: list[dict]) -> str | None:
    """The one country the form's work-eligibility questions name, e.g. a 'Remote' job asking about the United States."""
    found = set()
    for f in fields:
        label = f.get("label") or ""
        if not WORK_ELIGIBILITY.search(label):
            continue
        if INDIA_RE.search(label):
            found.add("india")
        if US_RE.search(label):
            found.add("us")
        if OTHER_COUNTRY_RE.search(label):
            found.add("other")
    return found.pop() if len(found) == 1 else None


def with_form_country(job: dict, fields: list[dict]) -> dict:
    if job_country(job) != "unknown":
        return job
    hinted = form_country(fields)
    return {**job, "_country": hinted} if hinted else job


def bank_key(label: str, job: dict) -> str:
    """Answer-bank key. Work-eligibility questions ("will you require sponsorship?") and questions about 'the
    country you are applying in' are stored per country, so an answer given for an India job is never reused
    for a US job."""
    key = qkey(label)
    return f"{key}@{job_country(job)}" if COUNTRY_RELATIVE.search(label) or WORK_ELIGIBILITY.search(label) else key


def _yes(v: str | None) -> bool | None:
    if not v:
        return None
    v = v.strip().lower()
    if v.startswith("yes"):
        return True
    if v.startswith("no"):
        return False
    return None


# ---------------------------------------------------------------- rules
def rule_answer(field: dict, job: dict, prof: dict, settings: dict) -> tuple[str | None, str | None]:
    """Returns (value, missing_profile_key). value None + missing key => needs that profile fact."""
    label = (field.get("label") or "").lower()
    key = (field.get("key") or "").lower()
    text = f"{label} {key}"
    company = (job.get("company") or "").lower()

    def need(k: str):
        v = prof.get(k)
        return (v, None) if v else (None, k)

    if field.get("type") == "file":
        if "resume" in text or re.search(r"\bcv\b", text):
            return RESUME_TOKEN, None
        return None, None  # cover letters handled by the LLM step when required

    # ---- identity
    if key in ("first_name", "firstname") or re.search(r"\b(first|given) name\b", label) or "preferred first name" in label:
        return need("first_name")
    if key in ("last_name", "lastname") or re.search(r"\b(last|family) name\b|surname", label):
        return need("last_name")
    if key in ("name", "_systemfield_name") or re.fullmatch(r"(full |legal |your )?name", label.strip(" *:")) or "full name" in label or "legal name" in label:
        return need("full_name")
    if key in ("email", "_systemfield_email") or re.search(r"\be-?mail\b", label):
        return need("email")
    if re.search(r"\bphone\b|mobile|contact number", text):
        return need("phone")
    if "linkedin" in text:
        return need("linkedin")
    if "github" in text:
        return need("github")
    if re.search(r"website|portfolio|personal (site|url|link)|urls\[other\]|other (url|link)", text):
        return need("website")
    if re.search(r"current (company|employer|firm|organi[sz]ation)|most recent (company|employer)|^org$", text) or key == "org":
        return need("current_company")
    if re.search(r"current (job )?(title|role|position)|most recent (title|role)", text):
        return need("current_title")
    if re.search(r"\b(school|university|college)\b", label):
        return need("school")
    if re.search(r"\bdegree\b", label) and "years" not in label:
        return need("degree")
    if re.search(r"discipline|field of study|major", label):
        return need("field_of_study")
    if re.search(r"graduat.*year|year of graduation", label):
        return need("graduation_year")

    # ---- consent boxes
    if CONSENT_RE.search(label) and not SENSITIVE.search(label):
        return ("Yes", None) if settings.get("auto_consent", "1") == "1" else (None, None)

    # ---- EEO / voluntary self-identification
    if re.search(r"gender|\bsex\b", label) and "orientation" not in label:
        return need("eeo_gender")
    if re.search(r"\brace\b|ethnic|hispanic|latin", label):
        return need("eeo_race")
    if "veteran" in label:
        return need("eeo_veteran")
    if "disabilit" in label:
        return need("eeo_disability")
    if re.search(r"sexual orientation|transgender|lgbt", label):
        return need("eeo_gender") if prof.get("eeo_gender", "").lower().startswith("decline") else (None, "eeo_gender")
    if "pronoun" in label:
        return need("pronouns")

    # ---- work authorization and sponsorship (direction-aware)
    # Only two wordings are answered from the profile: "authorized to work ... without sponsorship" and "will you
    # (now or in the future) require/need sponsorship". Any other visa question ("which visa do you hold?",
    # "what is your visa status?") is left to you.
    if re.search(r"sponsor|visa", label):
        authorized_q = "without" in label and re.search(r"authori[sz]|eligible|able to work", label)
        needs_q = re.search(r"\b(require|requiring|need|needing)\b.{0,80}\bsponsor|\bsponsor\w*\b.{0,60}\b(require|required|need|needed)\b", label)
        if not (authorized_q or needs_q):
            return None, None
        country = _country_in(label, job)
        if country == "unknown":
            return None, None
        auth_key = {"india": "work_auth_india", "us": "work_auth_us"}.get(country, "work_auth_other")
        spon_key = {"us": "sponsorship_us"}.get(country, "sponsorship_other")
        if country == "india":
            needs = None if prof.get("work_auth_india") is None else (not _yes(prof.get("work_auth_india")))
        else:
            needs = _yes(prof.get(spon_key))
        if needs is None:
            return None, (auth_key if country == "india" else spon_key)
        if authorized_q:
            authorized = _yes(prof.get(auth_key))
            if authorized is None:
                return None, auth_key
            return ("Yes" if authorized and not needs else "No"), None
        return ("Yes" if needs else "No"), None
    if re.search(r"authori[sz]ed to work|work authori[sz]ation|right to work|eligible to work|legally (able|permitted|allowed)", label):
        country = _country_in(label, job)
        if country == "unknown":
            return None, None
        return need({"india": "work_auth_india", "us": "work_auth_us"}.get(country, "work_auth_other"))
    if re.search(r"\bcitizen", label):
        return None, None

    # ---- logistics and compensation
    if "relocat" in label:
        return need("relocate")
    if "notice period" in label:
        return need("notice_period")
    if re.search(r"start date|when can you start|earliest .*start|available to start", label):
        return need("earliest_start")
    if re.search(r"(what|which|your|current) time ?zone|time ?zone (are you|do you)", label) and "overlap" not in label:
        return ("IST (UTC+5:30)", None) if (prof.get("country") or "").lower() == "india" else (None, None)
    if re.search(r"time ?zone|overlap", label):
        return need("timezone_overlap")
    m = re.search(r"(currently )?(located|based|residing|reside|living|live) in (the )?(.+?)\??$", label)
    if m and field.get("type") in ("boolean", "select", "checkbox") and not re.search(r"willing|open to|plan|able to", label):
        home = (prof.get("country") or "").lower()
        place = m.group(4)
        if home and (INDIA_RE.search(place) or US_RE.search(place) or OTHER_COUNTRY_RE.search(place)):
            return ("Yes" if home == "india" and INDIA_RE.search(place) else "No"), None
    if re.search(r"current (ctc|compensation|salary)", label):
        return need("current_ctc")
    if re.search(r"salary|compensation|\bctc\b|\blpa\b|pay (range|expectation)|desired pay", label):
        india = job_country(job) == "india" or re.search(r"inr|lpa|ctc|lakh|₹", label)
        k = "salary_inr" if india else "salary_usd"
        v, miss = need(k)
        if v and field.get("type") == "number":
            nums = re.findall(r"\d[\d,]*", v)
            return (nums[0].replace(",", ""), None) if nums else (None, k)
        return v, miss
    if re.search(r"how did you (hear|find|learn)|where did you (hear|find)|source of (application|referral)", label):
        return need("how_heard")
    if re.search(r"referred by|were you referred|employee referral|referral", label):
        return "No", None
    if re.search(r"(previously|ever|before) .*(employed|worked) (by|at|for)|former employee|worked (at|for) .* before", label):
        # Answer only what the question names: one of your past employers (Yes), or this job's company / "us"
        # (from your resume). "Ever worked at an early-stage startup?" names neither and is left to you.
        squash = lambda s: re.sub(r"[^a-z0-9]", "", s)  # noqa: E731
        past = profile.past_employers()
        if any(len(squash(p)) >= 3 and squash(p) in squash(label) for p in past):
            return "Yes", None
        # the whole name, or the name without "Software"/"Labs"/"AI": "worked at a software company" is not Acme Software
        core = re.sub(r"\s+", " ", re.sub(r"\b(ai|labs?|inc|technologies|technology|tech|software|systems|corp|"
                                          r"corporation|limited|ltd|pvt|private|india|global|group|the)\b", " ", company)).strip()
        names_job = company and (squash(company) in squash(label)
                                 or (len(squash(core)) >= 4 and re.search(rf"\b{re.escape(core)}\b", label)))
        # "us" as in "worked for us", never "a US-based company" or "for US companies"
        for_us = re.search(r"\b(for|at|by|with) us\b(?![- ]*(based|compan|firm|organi[sz]ation|employer|entit|business|"
                           r"startup|corporat|multinational|mnc))", label)
        if not (names_job or for_us or re.search(r"\b(this|our) company\b", label)):
            return None, None
        worked = any(company and (company in p or p in company) for p in past)
        if not worked and not past:  # an uploaded PDF has no employer list: "No" only when it never names the company
            resume = squash(profile.uploaded_text().lower())
            if not resume or (squash(core) or squash(company)) in resume:
                return None, None
        return ("Yes" if worked else "No"), None
    if re.search(r"18 years|over 18|age of 18|at least 18", label):
        return need("age_18")
    if "background check" in label:
        return need("background_check")
    if re.search(r"non-?compete|restrictive covenant|non-?solicit", label):
        return need("non_compete")
    if "clearance" in label:
        return need("security_clearance")

    # ---- location
    if key in ("location", "_systemfield_location") or field.get("type") == "location" or \
            re.search(r"(current )?location|where (are you|do you) (located|based|live)|plan on working from|\bcity\b", label):
        if re.search(r"willing|open to|able to work (from|in)", label):
            return None, None
        return need("location")
    if re.fullmatch(r"country( of residence)?", label.strip(" *:?")):
        return need("country")

    # ---- generic years of experience (not tool-specific)
    if re.search(r"years of (professional |relevant |industry |total |software )?(engineering )?experience", label) and \
            not re.search(r"\b(with|in|using)\b", label):
        return need("years_experience")
    return None, None


# ---------------------------------------------------------------- LLM step
LLM_SYSTEM = (
    "You fill job application questions for one candidate. Use ONLY facts from the candidate resume below. "
    "Never invent employers, numbers, degrees, certifications or experience. Write in first person, plain and specific, "
    "no buzzwords, no em dashes, no cliches like 'passionate' or 'leverage'. For a question with options, the answer MUST be "
    "one option copied exactly (or a list of exact options for multi-select). If the resume does not support a truthful "
    "answer, return null for that key."
)


AI_UNAVAILABLE = "AI answer unavailable"
NO_TRUTHFUL_ANSWER = "no truthful answer found"


def llm_answers(fields: list[dict], job: dict) -> dict[str, Any] | None:
    """Answers by key, or None when no AI provider answered (so the job can be retried, not shown to you)."""
    if not fields:
        return {}
    questions = []
    for f in fields:
        q = {"key": f["key"], "question": f["label"], "type": f["type"]}
        if f.get("options"):
            q["options"] = f["options"][:40]
        if f.get("description"):
            q["help"] = re.sub(r"<[^>]+>", " ", f["description"])[:300]
        if f["type"] == "textarea" or "cover" in f["label"].lower():
            q["length"] = "80-150 words" if "cover" not in f["label"].lower() else "150-220 words"
        elif f["type"] == "text":
            q["length"] = "under 25 words"
        questions.append(q)
    user = (
        f"CANDIDATE RESUME:\n{profile.resume_summary()}\n\n"
        f"JOB: {job.get('title')} at {job.get('company')} ({job.get('location')})\n"
        f"JOB DESCRIPTION (excerpt): {(job.get('description') or '')[:1800]}\n\n"
        f"QUESTIONS (JSON): {questions}\n\n"
        'Return {"answers": {"<key>": <answer or null>}}.'
    )
    data = llm.complete_json(LLM_SYSTEM, user, max_tokens=2200, temperature=0.3)
    if not isinstance(data, dict):
        return None
    answers = data.get("answers")
    return answers if isinstance(answers, dict) else None


# ---------------------------------------------------------------- orchestration
def _coerce(field: dict, value: Any) -> Any:
    """Maps a raw answer onto the field's options. Returns None when it cannot be mapped."""
    if value is None:
        return None
    ftype = field.get("type")
    options = field.get("options") or []
    if ftype == "multiselect":
        if isinstance(value, str) and value.strip().startswith("["):
            try:
                value = json.loads(value)
            except ValueError:
                pass
        if not isinstance(value, list):
            text = str(value).lower()
            # options often contain commas ("Cuba, Iran, North Korea, or Syria"): match whole options first
            whole = [o for o in options if str(o).lower() in text]
            value = whole or [v.strip() for v in re.split(r"[;,]", str(value))]
        mapped = []
        for v in value:
            exact = next((o for o in options if str(o).strip().lower() == str(v).strip().lower()), None)
            m = exact or match_option(str(v), options)
            if m and m not in mapped:
                mapped.append(m)
        return mapped or None
    if isinstance(value, list):
        value = value[0] if value else None
        if value is None:
            return None
    value = str(value).strip()
    if not value:
        return None
    if ftype == "boolean":
        y = _yes(value)
        return None if y is None else ("Yes" if y else "No")
    if ftype == "checkbox":
        return "Yes" if _yes(value) else None
    if ftype == "select" and options:
        return match_option(value, options, field.get("label") or "")
    return value


def resolve(job: dict, fields: list[dict], previous: dict | None = None, use_llm: bool = True,
            prior_unresolved: list[dict] | None = None) -> tuple[dict, list[dict]]:
    """Returns (answers by key, unresolved list). `prior_unresolved` (the last result) keeps a re-check without the
    AI from relabelling "no truthful answer found" as an AI timeout."""
    previous = previous or {}
    prior_reasons = {u.get("key"): u.get("reason") for u in prior_unresolved or []}
    prof = profile.effective()
    bank = db.bank_all()
    settings = db.get_settings()
    answers: dict[str, dict] = {}
    unresolved: list[dict] = []
    llm_needed: list[dict] = []
    job = with_form_country(job, fields)

    for f in fields:
        k, label, required = f["key"], f["label"], f.get("required", False)
        if f.get("type") == "manual":  # a form section you finish by hand; the submitter stops before the click
            continue
        qk = bank_key(label, job)
        record = {"label": label, "type": f["type"], "required": required, "options": f.get("options") or [], "qkey": qk}

        prev = previous.get(k)
        if prev and prev.get("source") == "user":
            answers[k] = prev
            continue
        # work-eligibility questions: your profile is the source of truth, so it wins over an old saved answer
        legal = bool(WORK_ELIGIBILITY.search(label))
        banked = _coerce(f, bank[qk]["answer"]) if qk in bank else None
        if banked is not None and not legal:
            answers[k] = {**record, "value": banked, "source": "bank"}
            continue
        value, missing = rule_answer(f, job, prof, settings)
        if value is not None:
            v = value if value == RESUME_TOKEN else _coerce(f, value)
            if v is not None:
                answers[k] = {**record, "value": v, "source": "profile"}
                continue
            missing = missing or "option-mismatch"
        if banked is not None:
            answers[k] = {**record, "value": banked, "source": "bank"}
            continue
        if missing:
            if required:
                unresolved.append({**record, "key": k, "reason": f"profile:{missing}"})
            continue
        help_text = re.sub(r"<[^>]+>", " ", f.get("description") or "")
        sensitive = bool(SENSITIVE.search(label) or SENSITIVE.search(_options_text(f)) or SENSITIVE.search(help_text))
        if prev and prev.get("source") == "llm" and not sensitive:
            answers[k] = prev
            continue
        is_cover = "cover" in label.lower()
        if f["type"] == "file" and not (is_cover and required):
            if required:
                unresolved.append({**record, "key": k, "reason": "file upload"})
            continue
        if sensitive:
            if required:
                unresolved.append({**record, "key": k, "reason": "personal question"})
            continue
        if not required and f["type"] in ("textarea", "file") and not is_cover:
            continue  # optional essays stay blank
        if f.get("section") == "eeo":  # never AI-answered; a required one waits for you instead of going blank
            if required:
                unresolved.append({**record, "key": k, "reason": "personal question"})
            continue
        llm_needed.append(f)

    generated = llm_answers(llm_needed, job) if llm_needed and use_llm else None
    for f in llm_needed:
        record = {"label": f["label"], "type": f["type"], "required": f.get("required", False),
                  "options": f.get("options") or [], "qkey": bank_key(f["label"], job)}
        v = _coerce(f, generated.get(f["key"])) if generated is not None else None
        if v is not None:
            answers[f["key"]] = {**record, "value": v, "source": "llm"}
        elif f.get("required"):
            reason = NO_TRUTHFUL_ANSWER if generated is not None else AI_UNAVAILABLE
            if not use_llm and prior_reasons.get(f["key"]) == NO_TRUTHFUL_ANSWER:
                reason = NO_TRUTHFUL_ANSWER  # a re-check without the AI keeps what the last AI attempt concluded
            unresolved.append({**record, "key": f["key"], "reason": reason})
    return answers, unresolved
