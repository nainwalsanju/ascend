import json

import ats
import inbox
import triage
from ats import ashby, greenhouse, lever


def test_detect_platforms():
    gh = ats.detect({"url": "https://www.coinbase.com/careers/positions/8431811?gh_jid=8431811", "source": "Greenhouse",
                     "company": "Coinbase"})
    assert gh["ats"] == "greenhouse" and gh["board"] == "coinbase" and gh["job_id"] == "8431811"
    assert "embed/job_app?for=coinbase&token=8431811" in gh["apply_url"]
    gh2 = ats.detect({"url": "https://job-boards.greenhouse.io/anthropic/jobs/5456619008", "source": "Greenhouse"})
    assert gh2["board"] == "anthropic" and gh2["job_id"] == "5456619008"
    ash = ats.detect({"url": "https://jobs.ashbyhq.com/ramp/f90d32c1-7c10-4161-8913-075e1b423697?utm=x", "source": "Ashby"})
    assert ash["apply_url"] == "https://jobs.ashbyhq.com/ramp/f90d32c1-7c10-4161-8913-075e1b423697/application"
    lv = ats.detect({"url": "https://jobs.lever.co/palantir/6ed76ce8-4156-4b60-b120-403538bd66cd", "source": "Lever"})
    assert lv["apply_url"].endswith("/6ed76ce8-4156-4b60-b120-403538bd66cd/apply")
    assert ats.detect({"url": "https://builtin.com/job/x/1", "source": "Agent-Reach / Exa"}) is None


def test_greenhouse_parse():
    data = {
        "questions": [
            {"label": "First Name", "required": True, "fields": [{"name": "first_name", "type": "input_text", "values": []}]},
            {"label": "Resume/CV", "required": True, "fields": [{"name": "resume", "type": "input_file"},
                                                               {"name": "resume_text", "type": "textarea"}]},
            {"label": "Authorized?", "required": True,
             "fields": [{"name": "question_1", "type": "multi_value_single_select", "values": [{"label": "Yes", "value": 1}, {"label": "No", "value": 0}]}]},
            {"label": "Languages", "required": False,
             "fields": [{"name": "question_2[]", "type": "multi_value_multi_select", "values": [{"label": "Go", "value": 1}]}]},
        ],
        "location_questions": [{"label": "Location", "required": True, "fields": [{"name": "location", "type": "input_text"},
                                                                                 {"name": "latitude", "type": "input_hidden"}]}],
        "compliance": [{"type": "eeoc", "questions": [{"label": "Gender", "required": False,
                                                       "fields": [{"name": "gender", "type": "multi_value_single_select",
                                                                   "values": [{"label": "Decline To Self Identify", "value": "3"}]}]}]}],
        "demographic_questions": {"questions": [{"id": 9, "label": "Race?", "required": True, "type": "multi_value_single_select",
                                                 "answer_options": [{"id": 1, "label": "I prefer not to say"}]}]},
    }
    fields = {f["key"]: f for f in greenhouse.parse(data)}
    assert fields["resume"]["type"] == "file" and fields["resume"]["text_alt"] == "resume_text"
    assert fields["question_1"]["options"] == ["Yes", "No"]
    assert fields["question_2[]"]["type"] == "multiselect"
    assert fields["location"]["type"] == "location" and fields["location"]["section"] == "standard"
    assert fields["gender"]["section"] == "eeo"
    assert fields["demographic_9"]["required"] is True


def test_ashby_parse():
    data = {"data": {"jobPosting": {"title": "X", "applicationForm": {"sections": [{"fieldEntries": [
        {"isRequired": True, "field": {"path": "_systemfield_name", "title": "Legal Name", "type": "String"}},
        {"isRequired": True, "field": {"path": "_systemfield_resume", "title": "Resume", "type": "File"}},
        {"isRequired": False, "field": {"path": "abc", "title": "Authorized?", "type": "Boolean"}},
        {"isRequired": True, "field": {"path": "def", "title": "Years?", "type": "ValueSelect",
                                       "selectableValues": [{"label": "0-3"}, {"label": "7+"}]}},
        {"isRequired": True, "isHidden": True, "field": {"path": "hid", "title": "hidden", "type": "String"}},
    ]}]}}}}
    fields, title = ashby.parse(data)
    keys = [f["key"] for f in fields]
    assert title == "X" and "hid" not in keys
    assert fields[2]["type"] == "boolean" and fields[3]["options"] == ["0-3", "7+"]


def test_lever_parse():
    template = json.dumps({"fields": [{"type": "multiple-choice", "text": "Authorized?", "required": True,
                                       "options": [{"text": "Yes"}, {"text": "No"}]}]})
    html = f"""<form><input type="file" name="resume"><input name="name"><input name="email" required>
      <input name="urls[LinkedIn]"><input type="hidden" name="cards[abc][baseTemplate]" value='{template}'>
      <input type="hidden" name="surveysResponses[s1][baseTemplate]" value='{json.dumps({"fields": [{"type": "dropdown", "text": "Gender", "options": [{"text": "Prefer not to say"}]}]})}'>
      </form>"""
    fields = {f["key"]: f for f in lever.parse(html)}
    assert fields["cards[abc][field0]"]["options"] == ["Yes", "No"] and fields["cards[abc][field0]"]["required"]
    assert fields["surveysResponses[s1][responses][field0]"]["section"] == "eeo"
    assert fields["email"]["required"] is True and fields["urls[LinkedIn]"]["required"] is False


def test_inbox_classify_and_code():
    assert inbox.classify("Update on your application", "Unfortunately we have decided to move forward with other candidates")[0] == "REJECTION"
    assert inbox.classify("Next steps", "We'd love to schedule a phone screen. What's your availability?") == ("INTERVIEW", True)
    assert inbox.classify("Coding challenge", "Please complete the HackerRank assessment") == ("ASSESSMENT", True)
    assert inbox.classify("Thank you for applying", "We have received your application")[0] == "ACK"
    body = "Copy and paste this code into the security code field on your application: aB3dE9xZ Thanks"
    assert inbox.extract_code("Security code for your application", body) == "aB3dE9xZ"
    assert inbox.extract_code("Your code", "Use the security code provided below when ready") is None


def test_eligibility(clean_profile):
    ok = lambda title, loc, desc="": triage.eligibility({"title": title, "location": loc, "description": desc})  # noqa: E731
    assert ok("Senior Backend Engineer", "Bengaluru, India")[0]
    assert ok("AI Platform Engineer", "Remote")[0]
    assert ok("AI Platform Engineer", "Remote - Worldwide")[0]
    assert not ok("AI Platform Engineer", "Remote - US")[0]
    assert not ok("AI Platform Engineer", "Remote", "Candidates must be located in the US.")[0]
    assert not ok("Staff Engineer", "San Francisco, CA")[0]
    assert not ok("Software Engineer Intern", "Remote")[0]
    assert not ok("Principal Engineer", "Remote")[0]
    assert not ok("Sr. Engineer, Platform", "NAMER (Remote)")[0]
    assert not ok("Member of Technical Staff, Cloud", "San Mateo (Remote)")[0]
    assert not ok("Sr. Engineer, Infrastructure Security", "Remote")[0]
    assert ok("Backend Engineer", "Remote", "We are a remote-first team and hire engineers in India and Europe.")[0]
    assert ok("Staff Software Engineer, Platform", "Remote - USA / Remote - India")[0]


def test_clean_snippet_drops_tracking_links_and_quotes():
    import inbox
    body = "( http://url9074.example.com/ls/click?upn=abc123 )\nHi Sanjay, are you free Thursday?\n\nOn Mon, Dec 1, 2026 at 10:00 Bob wrote:\n> old text"
    assert inbox.clean_snippet(body) == "Hi Sanjay, are you free Thursday?"
    html_body = '<p>Next step: open the <strong>Apply now</strong> page &amp; finish.</p><p><a href="https://x.example/l">link</a></p>'
    assert inbox.clean_snippet(html_body) == "Next step: open the Apply now page & finish. link"


def test_open_questions_group_profile_facts(clean_profile):
    import api
    import db
    with db.tx() as conn:
        conn.execute("INSERT OR IGNORE INTO jobs (id, title, company, location) VALUES ('job_a', 'Backend Engineer', 'Acme', 'Bengaluru, India')")
    db.queue_upsert("job_a", state=db.NEEDS_INPUT, unresolved=[
        {"key": "q1", "label": "Authorized to work in the country you are applying in?", "type": "select", "options": ["Yes", "No"],
         "reason": "profile:work_auth_india", "qkey": "x@india"},
        {"key": "q2", "label": "Need sponsorship in the country you are applying in?", "type": "select", "options": ["Yes", "No"],
         "reason": "profile:work_auth_india", "qkey": "y@india"}])
    groups = api.open_questions()
    g = next(g for g in groups if g["qkey"] == "profile:work_auth_india")
    assert g["count"] == 1 and len(g["asked_as"]) == 2 and g["options"] == ["Yes", "No"]
    r = api.answer_question(api.QuestionPayload(qkey="profile:work_auth_india", question=g["label"], answer="Yes"))
    assert db.get_profile_values().get("work_auth_india") == "Yes"
    db.queue_upsert("job_a", state=db.SKIPPED, unresolved=[])
