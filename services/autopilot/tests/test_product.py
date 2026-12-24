"""What a new customer depends on: login, guided setup, their own resume, and nobody else's facts."""

import asyncio
import importlib
import json
import sys
from pathlib import Path

import pytest

import answerer
import auth
import candidate
import connections
import db
import inbox
import llm
import triage

SERVICES = Path(__file__).resolve().parents[2]
RESUME_LINES = [
    "RAVI KUMAR", "ravi.kumar@example.com | +91 98765 43210 | linkedin.com/in/ravik | github.com/ravik",
    "Backend engineer who will own services end to end.",
    "Software Engineer, Orbit Pay, 2019-06 - 2021-05", "Cut p99 latency by 45 percent on a Kafka pipeline.",
    "Senior Engineer, Lumen Labs, 2021-06 - present", "Led a zero-downtime Postgres migration.",
    "Skills: Python, Go, Kafka, Postgres, Kubernetes, Terraform, AWS",
]


def make_pdf(lines) -> bytes:
    text = "BT /F1 11 Tf 14 TL 50 780 Td " + " ".join(f"({ln}) Tj T*" for ln in lines) + " ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(text)} >>\nstream\n{text}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offsets = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{o}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    return (out + f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF").encode()


@pytest.fixture()
def new_customer(tmp_path, monkeypatch, clean_profile):
    """An install with no resume, password or connections."""
    monkeypatch.setattr(candidate, "RESUME_DIR", tmp_path)
    monkeypatch.setattr(candidate, "UPLOAD_DIR", tmp_path / "uploaded")
    monkeypatch.setattr(auth, "FILE", tmp_path / "auth.json")
    monkeypatch.setattr(auth, "_fails", {})
    monkeypatch.setattr(connections, "FILE", tmp_path / "connections.json")
    for key in connections.KEYS | {"CANDIDATE_NAME", "CANDIDATE_EMAIL", "CANDIDATE_PHONE"}:
        monkeypatch.setenv(key, "")  # setenv first, so values saved during the test are undone afterwards
    candidate.resume_data.cache_clear()
    yield tmp_path
    candidate.resume_data.cache_clear()


def call(method, path, body=None, cookie="", headers=None, raw=None):
    """One request straight into the app (httpx, which TestClient needs, is not installed)."""
    main = importlib.import_module("main")
    path, _, query = path.partition("?")
    data = raw if raw is not None else (b"" if body is None else json.dumps(body).encode())
    head = {"host": "127.0.0.1:8085", "content-type": "application/json", "cookie": cookie, **(headers or {})}
    sent, inbox_ = [], [{"type": "http.request", "body": data, "more_body": False}]

    async def receive():
        return inbox_.pop(0) if inbox_ else {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http", "path": path,
             "raw_path": path.encode(), "query_string": query.encode(), "root_path": "", "server": ("127.0.0.1", 8085),
             "client": ("10.0.0.9", 1), "headers": [(k.encode(), v.encode()) for k, v in head.items()]}
    asyncio.run(main.app(scope, receive, send))
    out = {k.decode().lower(): v.decode() for k, v in sent[0]["headers"]}
    return sent[0]["status"], out, b"".join(m.get("body", b"") for m in sent[1:]).decode()


# ---------------------------------------------------------------- login
def test_everything_private_needs_the_password(new_customer):
    for path in ("/", "/classic", "/docs", "/openapi.json"):
        status, head, _ = call("GET", path)
        assert status == 303 and head["location"] == "/login", path
    for method, path in (("GET", "/api/ap/summary"), ("GET", "/api/ap/setup"), ("GET", "/api/jobs"), ("POST", "/api/ap/run/submit"),
                         ("POST", "/api/ap/auth/change"), ("POST", "/api/ap/setup/connections"), ("GET", "/api/ap/evidence/x.png")):
        assert call(method, path, {} if method == "POST" else None)[0] == 401, path
    assert call("GET", "/health")[0] == 200
    assert 'data-mode="create"' in call("GET", "/login")[2]


def test_create_password_once_then_sign_in(new_customer):
    assert call("POST", "/api/ap/auth/create", {"password": "short"})[0] == 400
    status, head, _ = call("POST", "/api/ap/auth/create", {"password": "correct horse"})
    cookie = head["set-cookie"].split(";")[0]
    assert status == 200 and "HttpOnly" in head["set-cookie"] and "samesite=lax" in head["set-cookie"].lower()
    assert call("GET", "/api/ap/summary", cookie=cookie)[0] == 200
    assert call("POST", "/api/ap/auth/create", {"password": "someone else"})[0] == 409  # nobody can claim it again
    assert 'data-mode="login"' in call("GET", "/login")[2]
    assert "correct horse" not in auth.FILE.read_text()
    # tampered, expired and signed-with-an-old-key cookies
    name, _, value = cookie.partition("=")
    expires, _, sig = value.partition(".")
    assert call("GET", "/api/ap/summary", cookie=f"{name}={int(expires) + 1}.{sig}")[0] == 401
    old_key = json.loads(auth.FILE.read_text())["key"]
    assert not auth.valid_session("1000." + auth._sign("1000", old_key))
    assert call("POST", "/api/ap/auth/change", {"current": "wrong one", "password": "new password"}, cookie)[0] == 400
    assert call("POST", "/api/ap/auth/change", {"current": "correct horse", "password": "new password"}, cookie)[0] == 200
    assert call("GET", "/api/ap/summary", cookie=cookie)[0] == 401


def test_password_guessing_is_slowed_down(new_customer):
    auth.set_password("correct horse")
    assert [call("POST", "/api/ap/auth/login", {"password": "guess"})[0] for _ in range(6)] == [401] * 5 + [429]
    assert call("POST", "/api/ap/auth/login", {"password": "correct horse"})[0] == 429  # locked for a minute
    auth._fails["10.0.0.9"] = (5, 0.0)
    assert call("POST", "/api/ap/auth/login", {"password": "correct horse"})[0] == 200


def test_a_damaged_password_file_does_not_reopen_setup(new_customer):
    auth.FILE.write_text("{broken")
    with pytest.raises(ValueError):
        auth.configured()


# ---------------------------------------------------------------- resume
def test_the_example_person_never_reaches_an_application(new_customer):
    example = {"cv": {"name": "Candidate Name", "email": "candidate@example.com", "phone": "+1-415-555-0199"}}
    (new_customer / "master_resume.example.yaml").write_text(json.dumps(example))
    assert candidate.derived_from_resume() == {}
    candidate.resume_data.cache_clear()
    (new_customer / "master_resume.yaml").write_text(json.dumps(example))  # what setup.sh leaves behind
    assert candidate.derived_from_resume() == {} and candidate.resume_summary() == ""


def test_uploaded_resume_is_attached_and_read_without_contact_details(new_customer):
    found = candidate.save_resume_pdf(make_pdf(RESUME_LINES), "../../Ravi Kumar <CV>.pdf")
    assert found == {"first_name": "Ravi", "last_name": "Kumar", "email": "ravi.kumar@example.com", "phone": "+91 98765 43210",
                     "linkedin": "https://www.linkedin.com/in/ravik", "github": "https://github.com/ravik"}
    assert candidate.resume_pdf().parent == candidate.UPLOAD_DIR and candidate.resume_pdf().name == "Ravi Kumar _CV_.pdf"
    db.save_profile_values({**found, "first_name": "Will", "country": "India"})
    sent_to_ai = candidate.resume_summary()
    for private in ("Kumar", "KUMAR", "ravi", "98765", "linkedin"):
        assert private not in sent_to_ai, private
    for kept in ("Based in India", "2019-06 - 2021-05", "will own services", "Kafka", "45 percent"):
        assert kept in sent_to_ai, kept
    candidate.save_resume_pdf(make_pdf(RESUME_LINES), "new.pdf")
    assert [p.name for p in candidate.UPLOAD_DIR.glob("*.pdf")] == ["new.pdf"]


def test_unusable_resume_files_are_refused_with_a_reason(new_customer):
    for data, why in ((b"PK\x03\x04 a docx", "PDF"), (b"%PDF-1.4 garbage", "read"), (make_pdf(["scan"]), "scan"),
                      (b"%PDF" + b"0" * candidate.MAX_PDF_BYTES, "8 MB")):
        with pytest.raises(ValueError, match=why):
            candidate.save_resume_pdf(data, "x.pdf")
    assert candidate.resume_pdf() is None


def test_worked_here_before_is_not_denied_when_the_resume_names_the_company(new_customer):
    q = {"key": "q", "label": "Have you previously worked for Orbit Pay?", "type": "boolean"}
    ask = lambda company, label=None: answerer.rule_answer({**q, "label": label or q["label"]}, {"company": company}, {}, {})[0]  # noqa: E731
    assert ask("Orbit Pay") is None  # no resume at all: yours to answer
    candidate.save_resume_pdf(make_pdf(RESUME_LINES), "cv.pdf")
    assert ask("Orbit Pay") is None  # the resume names it: never a false "No"
    assert ask("Zenith", "Have you previously worked for Zenith?") == "No"


def test_nothing_is_screened_or_prepared_before_setup(new_customer, monkeypatch):
    monkeypatch.setattr(triage, "candidates", lambda limit: pytest.fail("screened jobs without a resume"))
    monkeypatch.setattr(db, "queue_list", lambda *a, **k: pytest.fail("prepared forms without a resume"))
    assert "Setup" in triage.triage()["skipped"] and "Setup" in triage.prepare_pending()["skipped"]


# ---------------------------------------------------------------- setup API and connections
def test_setup_flow_end_to_end(new_customer):
    _, head, _ = call("POST", "/api/ap/auth/create", {"password": "correct horse"})
    cookie = head["set-cookie"].split(";")[0]
    assert json.loads(call("GET", "/api/ap/summary", cookie=cookie)[2])["setup_ready"] is False
    status, _, body = call("POST", "/api/ap/setup/resume?name=cv.pdf", cookie=cookie, raw=make_pdf(RESUME_LINES))
    assert status == 200, body
    found = json.loads(body)["found"]
    assert call("POST", "/api/ap/profile", {"values": {**found, "country": "India"}}, cookie)[0] == 200
    assert call("POST", "/api/ap/setup/connections", {"values": {"LLM_CHAIN": "gemini"}}, cookie)[0] == 400  # no key yet
    status, _, body = call("POST", "/api/ap/setup/connections",
                           {"values": {"LLM_CHAIN": "gemini", "GEMINI_API_KEY": "secret-key-1", "SMTP_USER": "me@example.com",
                                       "SMTP_PASS": "app pass word"}}, cookie)
    assert status == 200 and "secret-key-1" not in body and "app pass word" not in body
    status, _, body = call("GET", "/api/ap/setup", cookie=cookie)
    setup = json.loads(body)
    assert setup["ready"] and setup["connections"]["ai_ready"] and setup["connections"]["mail_ready"]
    for path in ("/api/ap/setup", "/api/ap/summary", "/api/ap/settings", "/api/ap/events"):
        body = call("GET", path, cookie=cookie)[2]
        assert "secret-key-1" not in body and "app pass word" not in body, path
    assert json.loads(call("GET", "/api/ap/summary", cookie=cookie)[2])["setup_ready"] is True


def test_connections_keep_saved_secrets_and_use_only_the_chosen_ai(new_customer, monkeypatch):
    connections.save({"LLM_CHAIN": "gemini", "GEMINI_API_KEY": "k1"})
    connections.save({"LLM_CHAIN": "gemini", "GEMINI_API_KEY": ""})  # the box is shown empty; saving again keeps the key
    assert connections._read()["GEMINI_API_KEY"] == "k1"
    assert llm._chain() == ["gemini"]  # your own key never falls back to the shared free AI
    with pytest.raises(ValueError):
        connections.save({"LLM_CHAIN": "openai_compat", "OPENAI_COMPAT_BASE_URL": "ftp://x", "OPENAI_COMPAT_MODEL": "m"})
    with pytest.raises(ValueError):
        connections.save({"SMTP_USER": "a@example.com\nBcc: x"})
    monkeypatch.setenv("SMTP_USER", "your_email@gmail.com")  # .env.example placeholders are not a mailbox
    monkeypatch.setenv("SMTP_PASS", "your_gmail_app_password")
    assert not connections.mail_ready()


def test_ai_errors_are_explained_in_plain_words():
    for error, words in (('gemini: HTTP 400: {"error": {"message": "API key not valid. Please pass a valid API key."', "key was refused"),
                         ("openai_compat: HTTP 401: no auth", "key was refused"), ("kilo: HTTP 429: slow down", "limit"),
                         ("gemini: HTTPSConnectionPool(host='x', port=443): Max retries exceeded with url", "could not be reached"),
                         ("openai_compat: HTTP 404: no such model", "model name")):
        assert words in llm.explain(error), error


# ---------------------------------------------------------------- your own search
def test_you_choose_which_titles_to_skip(clean_profile):
    job = {"title": "Junior Frontend Engineer", "location": "Bengaluru, India"}
    try:
        assert triage.eligibility(job) == (False, "title not targeted (Junior)")
        db.save_settings({"skip_title_words": "sales, c++"})
        assert triage.eligibility(job)[0]
        assert not triage.eligibility({**job, "title": "C++ Engineer"})[0]
        db.save_settings({"skip_title_words": ""})
        assert triage.eligibility({**job, "title": "Sales Engineer"})[0]
    finally:
        db.save_settings({"skip_title_words": db.DEFAULT_SETTINGS["skip_title_words"]})


def test_reply_draft_states_your_country_not_the_developers(new_customer, monkeypatch):
    monkeypatch.setattr(llm, "complete", lambda *a, **k: None)
    with db.tx() as conn:
        conn.execute("INSERT OR REPLACE INTO inbox_messages(msg_id, from_name, subject, category, snippet) VALUES ('d1','Ana','Hi','INTERVIEW','x')")
    assert "India" not in inbox.draft_reply("d1")
    db.save_profile_values({"first_name": "Ravi", "country": "India"})
    assert "based in India (IST, UTC+5:30)" in inbox.draft_reply("d1")


def _service(monkeypatch, folder, module):
    if not (SERVICES / folder).exists():
        pytest.skip(f"{folder} is not part of this build")
    monkeypatch.syspath_prepend(str(SERVICES / folder))
    return importlib.import_module(module)


def test_extra_careers_pages_are_added_to_the_scan(monkeypatch):
    pipeline = _service(monkeypatch, "career-ops", "pipeline")
    config = {"high_signal_boards": {"lever": ["zeta"]}}
    links = "https://jobs.lever.co/zeta, https://jobs.lever.co/acme/123\nhttps://boards.greenhouse.io/embed/job_board?for=orbit " \
            "https://job-boards.greenhouse.io/lumen/jobs/1 https://jobs.ashbyhq.com/nova https://example.com/jobs"
    assert pipeline.add_boards(config, links) == 4
    assert config["high_signal_boards"] == {"lever": ["zeta", "acme"], "greenhouse": ["orbit", "lumen"], "ashby": ["nova"]}


def test_cold_email_only_uses_the_senders_own_facts(monkeypatch, tmp_path):
    info = _service(monkeypatch, "outreach-engine", "candidate_info")
    for key in ("NAME", "EMAIL", "PHONE", "LOCATION", "PORTFOLIO", "LINKEDIN", "GITHUB", "TITLE"):
        monkeypatch.setenv(f"CANDIDATE_{key}", "")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    composer, answers = importlib.import_module("composer"), importlib.import_module("answers")
    monkeypatch.setattr(composer, "GEMINI_API_KEY", "")
    job, contact = {"company": "Nova", "title": "Backend Engineer"}, {"name": "Ana Roy"}

    monkeypatch.setattr(info, "RESUME_FILE", tmp_path / "missing.yaml")
    mail = composer.OutreachComposer().compose_outreach_bundle(job, contact)["cold_email_body"]
    assert "highlights" not in mail and "http" not in mail  # nothing known, so nothing claimed
    assert all("Write this one yourself" in a["answer"] for a in answers.generate_application_answers_bundle("Nova", "Backend").values())

    cv = {"cv": {"name": "Ravi Kumar", "email": "ravi@example.com", "sections": {"experience": [
        {"company": "Orbit Pay", "position": "Backend Engineer", "highlights": ["Cut latency by 45% on a Kafka pipeline."]}]}}}
    (tmp_path / "me.yaml").write_text(json.dumps(cv))
    monkeypatch.setattr(info, "RESUME_FILE", tmp_path / "me.yaml")
    bundle = composer.OutreachComposer().compose_outreach_bundle(job, contact)
    assert "Cut latency by 45%" in bundle["cold_email_body"] and "Ravi Kumar" in bundle["cold_email_body"]
    assert bundle["linkedin_connection_note"] == "Hi Ana, saw Nova is hiring for Backend Engineer. I'm a Backend Engineer. Would love to connect!"
    drafted = answers.generate_application_answers_bundle("Nova", "Backend")
    assert drafted["production_incident_defense"]["answer"] == "At Orbit Pay: Cut latency by 45% on a Kafka pipeline."
    assert "Write this one yourself" in drafted["fullstack_ai_experience"]["answer"]


def test_dashboard_page_has_no_leftover_placeholders(new_customer):
    _, head, _ = call("POST", "/api/ap/auth/create", {"password": "correct horse"})
    status, head, page = call("GET", "/", cookie=head["set-cookie"].split(";")[0])
    assert status == 200 and "{{" not in page and head["x-frame-options"] == "DENY"


def test_links_and_contact_details_in_the_resume_file_never_reach_the_ai(monkeypatch, tmp_path):
    cv = {"cv": {"name": "Ravi Kumar", "email": "ravi@example.com", "phone": "+91 98765 43210", "sections": {
        "experience": [{"company": "Orbit POS (formerly Zentap)", "position": "Engineer", "date": "Dec 2025",
                        "highlights": ["Wrote [LogKit](https://github.com/ravik/logkit), used by 40 teams."]}],
        "projects": [{"name": "Tally, a ledger app, live at [ravik.example.com](https://ravik.example.com)",
                      "highlights": ["Also open source: [TallyCLI](https://github.com/ravik/cli)."]}]}}}
    (tmp_path / "master_resume.yaml").write_text(json.dumps(cv))

    monkeypatch.setattr(candidate, "RESUME_DIR", tmp_path)
    monkeypatch.setattr(candidate, "UPLOAD_DIR", tmp_path / "uploaded")
    candidate.resume_data.cache_clear()
    try:
        summary, employers = candidate.resume_summary(), candidate.past_employers()
    finally:
        candidate.resume_data.cache_clear()
    assert "Engineer at Orbit POS (formerly Zentap) (Dec 2025):" in summary and "None" not in summary
    assert "Wrote LogKit, used by 40 teams." in summary and "Project Tally, a ledger app: Also open source: TallyCLI." in summary
    assert employers == {"orbit pos", "zentap"}  # both names, so neither gets a false "never worked there"

    outreach = _service(monkeypatch, "outreach-engine", "candidate_info")
    monkeypatch.setattr(outreach, "RESUME_FILE", tmp_path / "master_resume.yaml")
    wins = outreach.load()["wins"]
    assert ("Tally, a ledger app", "Also open source: TallyCLI.") in wins

    matcher = _service(monkeypatch, "resume-matcher", "matcher")
    monkeypatch.setattr(matcher, "RESUMES_DIR", tmp_path)
    prompts = []
    monkeypatch.setattr(matcher, "call_gemini", lambda prompt: prompts.append(prompt) or "{}")
    text, bullets, _ = matcher.load_resume_text()
    matcher.analyze_job_match(text + " ravi@example.com +91 98765 43210", bullets, "job", "Python engineer")
    assert "used by 40 teams" in prompts[0]
    for sent in (summary, str(wins), prompts[0]):
        for private in ("ravik", "Kumar", "ravi@", "98765", "http"):
            assert private not in sent, private
