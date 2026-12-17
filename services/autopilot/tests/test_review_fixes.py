"""Regression tests for the defects found by the 2026-12-09 multi-agent review."""
import email
from datetime import datetime

import pytest
from fastapi import HTTPException

import answerer
import api
import candidate
import db
import inbox
import scheduler
import triage
from answerer import match_option, resolve, rule_answer
from ats import ashby, greenhouse, lever

INDIA_JOB = {"company": "Acme", "title": "Senior Backend Engineer", "location": "Bengaluru, India"}
US_JOB = {"company": "Acme", "title": "Senior Backend Engineer", "location": "San Francisco, CA"}


def f(label, type_="select", options=None, key="question_1", required=True, section="custom"):
    return {"key": key, "label": label, "type": type_, "options": options or [], "required": required, "section": section}


@pytest.fixture(autouse=True)
def clean_queue():
    def reset():
        with db.tx() as conn:
            for table in ("apply_queue", "applications", "jobs", "settings"):
                conn.execute(f"DELETE FROM {table}")
        db.init()
    reset()
    yield
    reset()


def add_jobs(*ids):
    with db.tx() as conn:
        for job_id in ids:
            conn.execute("INSERT OR IGNORE INTO jobs (id, title, company) VALUES (?, 'Backend Engineer', 'Acme')", (job_id,))


# ---------------------------------------------------------------- legal answers
def test_visa_questions_other_than_sponsorship_wait_for_you(clean_profile):
    db.save_profile_values({"sponsorship_us": "Yes", "work_auth_us": "No"})
    prof = candidate.effective()
    hold = f("Do you currently hold a valid work visa for the United States?", "boolean", key="hold")
    status = f("What is your current visa status in the United States?", "select",
               ["I am a U.S. citizen", "I am a permanent resident", "I hold an H-1B visa", "Other"], key="status")
    assert rule_answer(hold, US_JOB, prof, {}) == (None, None)
    assert rule_answer(status, US_JOB, prof, {}) == (None, None)
    need = f("Will you now or in the future require visa sponsorship to work in the US?", "boolean")
    assert rule_answer(need, US_JOB, prof, {})[0] == "Yes"
    answers, unresolved = resolve(US_JOB, [hold, status], use_llm=False)
    assert answers == {} and {u["key"] for u in unresolved} == {"hold", "status"}


def test_bare_yes_never_picks_one_of_several_i_am_options():
    assert match_option("Yes", ["I am a U.S. citizen", "I am a permanent resident", "I am not authorized"]) is None
    assert match_option("No", ["I am authorized to work", "I am not authorized to work"],
                        "Are you authorized to work in India?") == "I am not authorized to work"
    assert match_option("30 days", ["Immediately", "Less than 30 days", "30 days notice", "60 days"]) == "30 days notice"


def test_saved_sponsorship_answer_is_per_country_and_profile_wins(clean_profile):
    db.save_profile_values({"sponsorship_us": "Yes"})
    q = f("Will you now or in the future require sponsorship?", "boolean")
    db.bank_save(answerer.bank_key(q["label"], INDIA_JOB), q["label"], "No")  # answered once for an India job
    answers, _ = resolve(US_JOB, [q], use_llm=False)
    assert answers["question_1"]["value"] == "Yes"
    db.bank_save(answerer.bank_key(q["label"], US_JOB), q["label"], "No")  # even a US-scoped saved answer
    answers, _ = resolve(US_JOB, [q], use_llm=False)
    assert answers["question_1"]["value"] == "Yes" and answers["question_1"]["source"] == "profile"


def test_work_permit_questions_never_reach_the_ai(clean_profile, monkeypatch):
    sent = []
    monkeypatch.setattr(answerer, "llm_answers", lambda fields, job: sent.extend(fields) or {})
    qs = [f("Do you require a work permit to work in Germany?", "text", key="a"),
          f("Are you legally allowed to work in Canada?", "text", key="b"),
          {**f("Can you confirm you meet the requirement above?", "text", key="c"),
           "description": "<p>You must be authorized to work in the US without sponsorship.</p>"}]
    _, unresolved = resolve(US_JOB, qs)
    assert sent == [] and {u["key"] for u in unresolved} == {"a", "b", "c"}


def test_required_eeo_question_waits_instead_of_going_blank(clean_profile):
    q = f("Do you identify as a member of an underrepresented group?", "select", ["Yes", "No"], key="u", section="eeo")
    answers, unresolved = resolve(INDIA_JOB, [q], use_llm=False)
    assert answers == {} and [u["key"] for u in unresolved] == ["u"]


def test_indiana_is_not_india():
    assert answerer.job_country({"location": "Indianapolis, IN"}) != "india"
    assert triage.eligibility({"title": "Software Engineer", "location": "Indianapolis, Indiana"})[0] is False
    assert triage.eligibility({"title": "Software Engineer", "location": "Singapore, APAC"})[0] is False
    assert triage.eligibility({"title": "Software Engineer", "location": "Remote - APAC"})[0] is True


def test_resume_summary_sends_no_name_or_contact_details():
    s = candidate.resume_summary()
    assert "Asha" not in s and "asha@example.com" not in s and "Dehradun" not in s
    assert s.startswith("Based in India") and "Education:" in s


# ---------------------------------------------------------------- submission state machine
def test_sent_applications_cannot_be_requeued_or_refetched():
    add_jobs("j_sent")
    db.queue_upsert("j_sent", state=db.SUBMITTED, ats="greenhouse", board="acme", ats_job_id="1")
    with pytest.raises(ValueError):
        triage.prepare_one("j_sent", regenerate=True)
    with pytest.raises(ValueError):
        triage.enqueue("j_sent")
    db.queue_upsert("j_sent", state=db.NEEDS_MANUAL, submit_clicked_at="2026-12-01T10:00:00")
    with pytest.raises(ValueError):
        triage.prepare_one("j_sent", regenerate=True)
    assert db.queue_get("j_sent")["state"] == db.NEEDS_MANUAL


def test_auto_mode_never_sends_jobs_you_queued_by_hand(monkeypatch):
    sent = []
    monkeypatch.setattr(scheduler, "submit_one", lambda job_id, dry_run=False: sent.append(job_id) or {"status": "SUBMITTED"})
    add_jobs("j_hand")
    db.save_settings({"apply_mode": "auto"})
    db.queue_upsert("j_hand", state=db.READY, unresolved=[], fit_score=4.9, fit_reason="old screen", eligibility=triage.ADDED_BY_YOU)
    assert scheduler.submit_next() == {"skipped": "nothing to submit"} and sent == []


def test_daily_limit_counts_every_click_whatever_the_outcome(monkeypatch):
    monkeypatch.setattr(scheduler.submitter, "run", lambda job_id, dry_run=False: {"status": "SUBMITTED"})
    add_jobs("j_a", "j_b")
    db.queue_upsert("j_a", state=db.NEEDS_MANUAL)
    with db.tx() as conn:
        conn.execute("UPDATE apply_queue SET submit_clicked_at = datetime('now') WHERE job_id = 'j_a'")
    assert db.submitted_today() == 1
    db.save_settings({"daily_apply_limit": "1"})
    db.queue_upsert("j_b", state=db.APPROVED, unresolved=[])
    assert "daily limit" in scheduler.submit_one("j_b")["message"]


def test_an_error_after_the_click_is_never_failed_or_overwritten(monkeypatch):
    add_jobs("j_c")
    db.queue_upsert("j_c", state=db.APPROVED, unresolved=[])

    def clicked_then_crash(job_id, dry_run=False):
        db.queue_upsert(job_id, submit_clicked_at=datetime.utcnow().isoformat(timespec="seconds"))
        raise OSError("IMAP connection reset")
    monkeypatch.setattr(scheduler.submitter, "run", clicked_then_crash)
    assert scheduler.submit_one("j_c")["status"] == db.NEEDS_MANUAL
    assert db.queue_get("j_c")["state"] == db.NEEDS_MANUAL

    db.queue_upsert("j_c", state=db.APPROVED, submit_clicked_at=None)

    def sent_then_crash(job_id, dry_run=False):
        db.queue_upsert(job_id, state=db.SUBMITTED, submitted_at="2026-12-10T10:00:00")
        raise RuntimeError("browser close failed")
    monkeypatch.setattr(scheduler.submitter, "run", sent_then_crash)
    assert scheduler.submit_one("j_c")["status"] == db.SUBMITTED
    assert db.queue_get("j_c")["state"] == db.SUBMITTED


def test_approve_needs_a_fetched_fully_answered_form():
    add_jobs("j_q")
    db.queue_upsert("j_q", state=db.QUEUED, unresolved=[])
    with pytest.raises(HTTPException):
        api.approve("j_q")
    db.queue_upsert("j_q", state=db.READY, unresolved=[], fields=[])
    with pytest.raises(HTTPException):
        api.approve("j_q")


def test_approval_resets_when_answers_change_and_writes_are_guarded():
    approved = {"state": db.APPROVED, "answers": {"a": {"value": "Yes"}}}
    assert triage.next_state(approved, {"a": {"value": "Yes"}}, []) == db.APPROVED
    assert triage.next_state(approved, {"a": {"value": "No"}}, []) == db.READY
    assert triage.next_state({"state": db.QUEUED, "answers": {}}, {}, [{"reason": answerer.AI_UNAVAILABLE}]) == db.QUEUED
    add_jobs("j_g")
    db.queue_upsert("j_g", state=db.SUBMITTING)
    assert not db.queue_update_if("j_g", (db.APPROVED,), state=db.APPROVED)
    assert db.queue_get("j_g")["state"] == db.SUBMITTING


def test_skip_refuses_a_sent_application():
    add_jobs("j_s")
    db.queue_upsert("j_s", state=db.SUBMITTED)
    with pytest.raises(HTTPException):
        api.skip("j_s")
    assert db.queue_get("j_s")["state"] == db.SUBMITTED


# ---------------------------------------------------------------- screening and forms
def test_fit_score_reads_common_shapes():
    assert triage._parse_score({"score": "4/5"}) == 4.0
    assert triage._parse_score({"rating": 4}) == 4.0
    assert triage._parse_score({"score": "4.5 out of 5"}) == 4.5
    assert triage._parse_score({"reason": "no score"}) is None


def test_required_greenhouse_education_is_a_hand_finished_step(clean_profile):
    fields = greenhouse.parse({"questions": [], "education": "education_required", "employment": "employment_optional"})
    assert [x["type"] for x in fields] == ["manual"] and fields[0]["required"]
    assert resolve(INDIA_JOB, fields, use_llm=False) == ({}, [])


def test_lever_checkbox_groups_and_ashby_api_errors(monkeypatch):
    html = ('<form><input type="checkbox" name="pronouns" value="He/him">'
            '<input type="checkbox" name="pronouns" value="She/her"></form>')
    lv = {x["key"]: x for x in lever.parse(html)}
    assert lv["pronouns"]["type"] == "multiselect" and lv["pronouns"]["options"] == ["He/him", "She/her"]

    class Reply:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return {"errors": [{"message": "GRAPHQL_VALIDATION_FAILED"}]}
    monkeypatch.setattr(ashby.requests, "post", lambda *a, **k: Reply())
    with pytest.raises(RuntimeError):
        ashby.fetch_form("acme", "1")  # an API change must not read as "posting closed"


# ---------------------------------------------------------------- inbox
def test_security_code_ignores_capitalised_words():
    assert inbox.extract_code("Security code for your application to Coinbase",
                              "Please enter the code below. Please\n\nhGjK8sLm") == "hGjK8sLm"
    assert inbox.extract_code("Your Coinbase code", "Use this code to sign in: Coinbase team") is None


def test_classification_order():
    assert inbox.classify("Thanks for applying", "We have received your application. If your background matches, "
                          "we'll reach out to schedule an interview.")[0] == "ACK"
    assert inbox.classify("Application received", "Unfortunately we are unable to respond to every applicant. "
                          "Thank you for your interest.")[0] == "ACK"
    assert inbox.classify("Update", "Thank you for your interest. Unfortunately, we have decided to move forward "
                          "with other candidates.") == ("REJECTION", False)
    assert inbox.classify("Your offer", "We are pleased to extend an offer. Next steps: sign below.") == ("OFFER", True)
    assert inbox.classify("Next steps", "We'd love to chat. Unfortunately Thursday is full; what else works?") == ("INTERVIEW", True)
    assert inbox.classify("Interview invitation", "We'd like to invite you to a phone screen. Please share your availability.")[0] == "INTERVIEW"


def test_quoted_history_is_ignored():
    text = "Thanks, passed this along.\n\nOn Mon, Dec 8, 2026 at 10:00 AM Jane <j@x.com> wrote:\n> Unfortunately I missed your call"
    assert "missed" not in inbox.strip_quoted(text)


def test_company_match_uses_whole_domain_labels():
    companies = {"kong": "j_kong", "together ai": "j_tai"}
    assert inbox.match_company("alerts@hongkongbank.com", "Statement", "", companies) == (None, None)
    assert inbox.match_company("recruiting@together.ai", "Hello", "", companies)[0] == "j_tai"
    assert not inbox._is_ats("news@clever.com", "Update")
    assert inbox._is_ats("no-reply@hire.lever.co", "Your application")


def test_unknown_charsets_do_not_stop_the_sync():
    assert "Hello" in inbox._decode("=?unknown-8bit?q?Hello?=")
    msg = email.message_from_string('Content-Type: text/plain; charset="unknown-8bit"\n\nHi there')
    assert inbox._body_text(msg) == "Hi there"


def test_ai_timeouts_are_retried_not_counted_as_your_questions(monkeypatch):
    add_jobs("j_ai")
    q = {"key": "why", "label": "Why do you want to join?", "type": "textarea", "required": True,
         "options": [], "qkey": "why do you want to join", "reason": answerer.AI_UNAVAILABLE}
    db.queue_upsert("j_ai", state=db.NEEDS_INPUT, fields=[{k: q[k] for k in ("key", "label", "type", "required")}],
                    answers={}, unresolved=[q])
    groups = api.open_questions()
    assert len(groups) == 1 and groups[0]["ai_retry"] and api.summary()["needs_you"]["questions"] == 0

    monkeypatch.setattr(triage.llm, "available", lambda: True)
    monkeypatch.setattr(answerer, "llm_answers", lambda fields, job: {"why": "I build backend systems at scale."})
    assert triage.prepare_pending(limit=5)["ai_retried"] == 1
    assert db.queue_get("j_ai")["state"] == db.READY


# ---------------------------------------------------------------- round 2 review (2026-12-10)
def test_yes_no_only_maps_onto_options_answering_the_question_asked():
    opts = ["I am authorized to work in the US and will not require sponsorship",
            "I will require sponsorship now or in the future", "I am not authorized to work in the US"]
    q = "Will you now or in the future require sponsorship to work in the US?"
    assert match_option("No", opts, q) is None and match_option("Yes", opts, q) is None
    auth = ["I am authorized to work", "I am not authorized to work"]
    assert match_option("No", auth) is None  # no question, no guess


def test_ever_worked_rule_needs_the_company_name_or_for_us(clean_profile):
    prof = candidate.effective()
    acme = {"company": "Acme Software", "location": "Remote"}
    for label in ("Have you previously worked for a US-based company?",
                  "Have you ever worked at a software company before?",
                  "Have you ever worked for US companies before?"):
        assert rule_answer(f(label), acme, prof, {}) == (None, None), label
    assert rule_answer(f("Have you ever worked for us before?"), acme, prof, {})[0] == "No"
    assert rule_answer(f("Have you previously worked at Acme?"), acme, prof, {})[0] == "No"


def _open(job_id, fld, reason):
    db.queue_upsert(job_id, state=db.NEEDS_INPUT, fields=[fld], answers={},
                    unresolved=[{**fld, "options": [], "qkey": answerer.qkey(fld["label"]), "reason": reason}])


def test_recheck_keeps_your_questions_and_mixed_groups_stay_yours():
    add_jobs("j_a", "j_b")
    fld = {"key": "proud", "label": "Describe a system you are proud of", "type": "textarea", "required": True}
    _open("j_a", fld, answerer.NO_TRUTHFUL_ANSWER)
    _open("j_b", fld, answerer.AI_UNAVAILABLE)
    triage.refresh_needs_input()
    assert db.queue_get("j_a")["unresolved"][0]["reason"] == answerer.NO_TRUTHFUL_ANSWER
    groups = api.open_questions()
    assert len(groups) == 1 and not groups[0]["ai_retry"] and api.summary()["needs_you"]["questions"] == 1


def test_answers_saved_during_the_ai_call_win(monkeypatch):
    add_jobs("j_lu")
    why = {"key": "why", "label": "Why do you want to join?", "type": "textarea", "required": True}
    team = {"key": "team", "label": "Which team interests you most?", "type": "select", "options": ["Payments", "Infra"],
            "required": True}
    db.queue_upsert("j_lu", state=db.NEEDS_INPUT, fields=[why, team], answers={}, unresolved=[])
    yours = {"label": team["label"], "type": "select", "required": True, "options": team["options"],
             "qkey": answerer.qkey(team["label"]), "value": "Infra", "source": "user"}

    def slow_ai(fields, job):  # you save an answer while the AI is still working
        db.queue_upsert("j_lu", answers={"team": yours})
        return {"why": "I build payment systems.", "team": "Payments"}

    monkeypatch.setattr(answerer, "llm_answers", slow_ai)
    item = triage.prepare_one("j_lu")
    assert item["answers"]["team"]["value"] == "Infra" and item["answers"]["team"]["source"] == "user"
    assert item["answers"]["why"]["source"] == "llm" and item["state"] == db.READY


def test_guarded_write_refuses_a_row_changed_since_it_was_read():
    add_jobs("j_g")
    db.queue_upsert("j_g", state=db.NEEDS_INPUT)
    assert not db.queue_update_if("j_g", (db.NEEDS_INPUT,), unchanged_since="2000-01-01 00:00:00", state=db.READY)
    seen = db.queue_get("j_g")["updated_at"]
    assert db.queue_update_if("j_g", (db.NEEDS_INPUT,), unchanged_since=seen, state=db.READY)


def test_inbox_rejections_interviews_and_offers_round_two():
    c = inbox.classify
    for body in ("Thank you for applying. After careful consideration, the role has been filled.",
                 "Your application was not successful.",
                 "After careful consideration, we are unable to proceed with your candidacy.",
                 "Thank you for your interest. We have decided to move ahead with other candidates.",
                 "Thank you for your interest. We will not be extending an offer at this time."):
        assert c("Update", body)[0] == "REJECTION", body
    assert c("Interview", "Thank you for applying to Acme. Your interview is confirmed for Thursday 4pm IST.") == ("INTERVIEW", True)
    assert c("Next steps", "Looking forward to our call; we can discuss the compensation package then.")[0] != "OFFER"
    assert c("Great news", "We're pleased to offer you an interview with the team.")[0] == "INTERVIEW"
    assert c("Application received", "Thanks for applying. Beware of fraudulent offer letters; we never ask for payment.")[0] == "ACK"
    assert c("Your offer", "We are pleased to extend you an offer! We can't wait to have you.") == ("OFFER", True)


def test_quoted_history_in_html_and_plain_parts_is_dropped():
    from email.mime.multipart import MIMEMultipart
    from email.mime.text import MIMEText
    html_only = email.message_from_string("Content-Type: text/html\n\n<p>Ok, see you then.</p>"
                                          "<blockquote>Thanks, but we are not moving forward with other candidates.</blockquote>")
    body = inbox._body_text(html_only)
    assert "see you then" in body and "moving forward" not in body
    both = MIMEMultipart("alternative")
    both.attach(MIMEText("On Mon, Dec 8, 2026 Jane <j@x.com> wrote:\n> We are not moving forward.", "plain"))
    both.attach(MIMEText("<p>Thursday works for me.</p><blockquote>We are not moving forward.</blockquote>", "html"))
    assert inbox._body_text(both) == "Thursday works for me."
    assert "Salary: 40L" in inbox.strip_quoted("Here are the details.\nFrom: the hiring team\nSalary: 40L")
    assert "old" not in inbox.strip_quoted("New text.\nFrom: Jane\nSent: Monday\nold")


def test_codes_brands_companies_and_bulk_senders():
    assert inbox.extract_code("", "Enter this code to continue signing in to LinkedIn") is None
    assert inbox.extract_code("", "Use the one-time code in the form. McKinsey Recruiting") is None
    assert inbox.extract_code("", "Your security code is: Xk9mPqRt") == "Xk9mPqRt"
    assert inbox.extract_code("", "Your security code is: hGjKsLmQ") == "hGjKsLmQ"
    companies = {"scale ai": "j_scale", "kong": "j_kong"}
    assert inbox.match_company("recruiting@scale.com", "Interview availability", "", companies)[0] == "j_scale"
    assert inbox.match_company("jobs@konghq.com", "Hello", "", companies)[0] == "j_kong"
    assert inbox.match_company("alerts@hongkongbank.com", "Statement", "", companies) == (None, None)
    assert not inbox._is_bulk("andrew.newsome@acme.com") and not inbox._is_bulk("talent-team@acme.com")
    for addr in ("news@acme.com", "no-reply@acme.com", "team@acme.com", "jobs@notifications.acme.com"):
        assert inbox._is_bulk(addr), addr


def test_round_three_inbox_classification_guards():
    c = inbox.classify
    assert c("Final interview with Acme",
             "We'd like to invite you to a final interview on Monday at 4pm IST. "
             "Please note: no offer of employment has been made at this stage.") == ("INTERVIEW", True)
    assert c("Your application to Acme", "Your offer letter has not been issued.")[0] != "OFFER"
    assert c("Thanks for applying to Acme",
             "Thanks for applying to Acme. Your application is under review. "
             "If the position has been filled by another candidate, we will let you know.")[0] == "ACK"
    assert c("Your application to Acme", "We have decided not to move forward with your application.")[0] == "REJECTION"
    assert c("Your application to Acme", "We have decided not to take your application further.")[0] == "REJECTION"
    assert c("Your application to Acme", "Your application was unsuccessful on this occasion.")[0] == "REJECTION"
    assert c("Your application to Acme",
             "Thank you for your interest in Acme. We will not be sending an interview invitation at this time.")[0] != "INTERVIEW"
    assert c("Acme", "You have been selected for the next stage. Let us know when you can talk.")[0] == "INTERVIEW"


def test_round_three_company_and_code_sender_boundaries(monkeypatch):
    assert inbox.match_company("no-reply@scale.com", "Thanks for applying", "", {"scaleai": "J5"}) == ("J5", "scaleai")
    assert inbox.match_company("no-reply@ashbyhq.com", "Thanks for applying to OtherCo", "", {"ashby": "J3"}) == (None, None)
    clever = _mail("no-reply@clever.com", "Your verification code is 445566")
    monkeypatch.setattr(inbox, "_connect", lambda: _FakeImap({1: clever}))
    assert inbox._find_code(datetime.now().astimezone(), "lever") is None


class _FakeImap:
    def __init__(self, msgs):
        self.msgs = msgs
        self.untagged_responses = {"UIDVALIDITY": [b"1"]}

    def select(self, *a, **k):
        return "OK", [str(len(self.msgs)).encode()]

    def uid(self, cmd, *args):
        if cmd == "search":
            return "OK", [" ".join(str(u) for u in self.msgs).encode()]
        uids = [int(x) for x in args[0].split(",")]
        if "HEADER.FIELDS" in args[1]:
            return "OK", [(f"{u} (UID {u} RFC822.SIZE 100 BODY[HEADER] {{1}}".encode(),
                           b"From: someone@example.com\r\nSubject: Weekly digest\r\n\r\n") for u in uids]
        return "OK", [(b"1 (BODY[] {1}", self.msgs[uids[0]].as_bytes())]

    def logout(self):
        pass


def _mail(sender, body):
    msg = email.message_from_string(f"From: {sender}\nSubject: Your code\nContent-Type: text/plain\n\n{body}")
    msg["Date"] = email.utils.format_datetime(datetime.now().astimezone())
    return msg


def test_security_code_only_from_this_applications_system(monkeypatch):
    linkedin = _mail("security-noreply@linkedin.com", "Your verification code is 482913")
    monkeypatch.setattr(inbox, "_connect", lambda: _FakeImap({1: linkedin}))
    since = datetime.now().astimezone()
    assert inbox._find_code(since, "greenhouse") is None
    greenhouse = _mail("no-reply@us.greenhouse-mail.io", "Copy and paste this code into the security code field: Xk9mPqRt")
    monkeypatch.setattr(inbox, "_connect", lambda: _FakeImap({1: linkedin, 2: greenhouse}))
    assert inbox._find_code(since, "greenhouse") == "Xk9mPqRt"


def test_inbox_catches_up_oldest_first_after_a_long_gap(monkeypatch):
    db.save_settings({"inbox_last_uid": "10", "inbox_uidvalidity": "1"})
    monkeypatch.setattr(inbox, "_connect", lambda: _FakeImap({u: None for u in range(11, 21)}))
    monkeypatch.setattr(inbox, "_companies", lambda: {})
    inbox.poll(max_messages=3)
    assert db.setting("inbox_last_uid") == "13"  # 14-20 follow on the next poll instead of being skipped


def test_dashboard_refuses_unknown_host_names():
    main = pytest.importorskip("main")
    for ok in ("127.0.0.1:8085", "localhost:8085", "[::1]:8085", "192.168.1.10:8085"):
        assert main._trusted_host(ok), ok
    for bad in ("evil.example.com:8085", "127.0.0.1.nip.io:8085", ""):
        assert not main._trusted_host(bad), bad


def _browser_page():
    sync_api = pytest.importorskip("patchright.sync_api")
    pw = sync_api.sync_playwright().start()
    browser = pw.chromium.launch(headless=True)
    return pw, browser, browser.new_page()


def test_a_newline_in_a_short_answer_never_submits_the_form():
    import submitter
    pw, browser, page = _browser_page()
    try:
        page.set_content('<form onsubmit="window.sent=(window.sent||0)+1; return false">'
                         '<input id="a"><textarea id="b"></textarea><button>Send</button></form>')
        filler = submitter.Filler(page, "greenhouse")
        filler.fill_text(page.locator("#a"), "Payments infra at BharatPe.\nScaled ledger service.")
        filler.fill_text(page.locator("#b"), "Line one.\nLine two.")
        assert page.evaluate("window.sent || 0") == 0
        assert page.input_value("#a") == "Payments infra at BharatPe. Scaled ledger service."
        assert page.input_value("#b") == "Line one.\nLine two."
    finally:
        browser.close()
        pw.stop()


def test_error_text_already_on_the_page_is_not_a_rejection():
    import submitter
    pw, browser, page = _browser_page()
    try:
        page.set_content("<p>Burden statement: no person is required to respond unless a valid number is shown.</p>"
                         "<input aria-invalid='true'>"
                         "<script>setTimeout(() => document.body.insertAdjacentHTML('beforeend',"
                         " '<h1>Thank you for applying. Your application has been submitted.</h1>'), 7500)</script>")
        before = submitter._body(page)
        assert submitter._wait_outcome(page, before, timeout_s=15,
                                       invalid_before=submitter._invalid_count(page)) == "success"
    finally:
        browser.close()
        pw.stop()
