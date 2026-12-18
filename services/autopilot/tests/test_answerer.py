import answerer
import db
from answerer import match_option, rule_answer

INDIA_JOB = {"company": "Acme", "title": "Senior Backend Engineer", "location": "Bengaluru, India"}
US_JOB = {"company": "Acme", "title": "Senior Backend Engineer", "location": "San Francisco, CA"}
REMOTE_JOB = {"company": "Acme", "title": "Senior Backend Engineer", "location": "Remote"}


def f(label, type_="select", options=None, key="question_1", required=True, section="custom"):
    return {"key": key, "label": label, "type": type_, "options": options or [], "required": required, "section": section}


def test_match_option_yes_no_and_decline():
    assert match_option("Yes", ["Yes", "No"]) == "Yes"
    assert match_option("no", ["Yes, I am", "No, I am not"]) == "No, I am not"
    assert match_option("Decline to self-identify", ["Male", "Female", "I don't wish to answer"]) == "I don't wish to answer"


def test_match_option_years_ranges():
    assert match_option("6", ["0-2", "3-5", "6-8", "9+"]) == "6-8"
    assert match_option("12", ["0-2", "3-5", "6-8", "9+"]) == "9+"
    assert match_option("6", ["Less than 5 years", "5+ years"]) == "5+ years"


def test_match_option_no_guess_when_unrelated():
    assert match_option("Bananas", ["Yes", "No"]) is None


def test_identity_rules_use_resume(clean_profile):
    import candidate
    prof = candidate.effective()
    assert rule_answer(f("First Name", "text", key="first_name"), INDIA_JOB, prof, {})[0] == "Asha"
    assert rule_answer(f("LinkedIn Profile", "text"), INDIA_JOB, prof, {})[0] == "https://www.linkedin.com/in/asha-verma"
    assert rule_answer(f("Resume/CV", "file", key="resume"), INDIA_JOB, prof, {})[0] == answerer.RESUME_TOKEN


def test_work_auth_needs_confirmed_profile(clean_profile):
    import candidate
    value, missing = rule_answer(f("Are you legally authorized to work in the United States?", options=["Yes", "No"]), US_JOB,
                                 candidate.effective(), {})
    assert value is None and missing == "work_auth_us"  # suggestions are never used until saved


def test_sponsorship_direction(clean_profile):
    import candidate
    db.save_profile_values({"work_auth_us": "No", "sponsorship_us": "Yes"})
    prof = candidate.effective()
    assert rule_answer(f("Will you now or in the future require visa sponsorship to work in the US?"), US_JOB, prof, {})[0] == "Yes"
    assert rule_answer(f("Are you authorized to work in the U.S. without company sponsorship?"), US_JOB, prof, {})[0] == "No"


def test_unknown_country_is_not_guessed(clean_profile):
    import candidate
    db.save_profile_values({"work_auth_us": "No", "work_auth_india": "Yes"})
    assert rule_answer(f("Are you legally authorized to work in the country this role is based?"), REMOTE_JOB,
                       candidate.effective(), {}) == (None, None)


def test_salary_picks_currency_by_job(clean_profile):
    import candidate
    db.save_profile_values({"salary_usd": "USD 120,000", "salary_inr": "45 LPA"})
    prof = candidate.effective()
    assert rule_answer(f("Expected salary", "text"), INDIA_JOB, prof, {})[0] == "45 LPA"
    assert rule_answer(f("Expected salary", "text"), US_JOB, prof, {})[0] == "USD 120,000"
    assert rule_answer(f("Desired salary (number)", "number"), US_JOB, prof, {})[0] == "120000"


def test_previous_employer_from_resume(clean_profile):
    import candidate
    prof = candidate.effective()
    q = f("Have you previously been employed by BharatPe?")
    assert rule_answer(q, {"company": "BharatPe", "location": "India"}, prof, {})[0] == "Yes"
    assert rule_answer(q, {"company": "Stripe", "location": "Remote"}, prof, {})[0] == "Yes"  # true whatever the job
    stripe = f("Have you previously worked at Stripe?")
    assert rule_answer(stripe, {"company": "Stripe", "location": "Remote"}, prof, {})[0] == "No"
    scale = f("Have you ever worked for Scale before?")
    assert rule_answer(scale, {"company": "Scale AI", "location": "Remote"}, prof, {})[0] == "No"
    startup = f("Have you ever worked at an early-stage startup before?")
    assert rule_answer(startup, {"company": "Stripe", "location": "Remote"}, prof, {}) == (None, None)


def test_consent_box(clean_profile):
    import candidate
    q = f("I agree to the privacy policy", "checkbox")
    assert rule_answer(q, INDIA_JOB, candidate.effective(), {"auto_consent": "1"})[0] == "Yes"
    assert rule_answer(q, INDIA_JOB, candidate.effective(), {"auto_consent": "0"})[0] is None


def test_resolve_flags_personal_questions_and_uses_bank(clean_profile):
    fields = [
        f("First Name", "text", key="first_name"),
        f("Resume", "file", key="resume"),
        f("Are you comfortable working from our NYC office 3 days per week?", "boolean", key="q_office"),
        f("Why do you want to work here?", "textarea", key="q_why"),
        f("Gender", "select", ["Male", "Female", "Decline to self identify"], key="gender", required=False, section="eeo"),
    ]
    answers, unresolved = answerer.resolve(US_JOB, fields)
    assert answers["first_name"]["value"] == "Asha"
    assert answers["resume"]["value"] == answerer.RESUME_TOKEN
    open_keys = {u["key"]: u["reason"] for u in unresolved}
    assert open_keys["q_office"] == "personal question"
    assert "q_why" in open_keys  # LLM disabled in tests: required essay waits for you
    assert "gender" not in answers  # optional EEO stays blank until you save a preference

    db.bank_save(answerer.qkey(fields[2]["label"]), fields[2]["label"], "No")
    answers, unresolved = answerer.resolve(US_JOB, fields)
    assert answers["q_office"]["value"] == "No" and answers["q_office"]["source"] == "bank"


def test_user_answers_survive_reresolve(clean_profile):
    fields = [f("Pick one", "select", ["Alpha", "Beta"], key="q_pick")]
    prev = {"q_pick": {"label": "Pick one", "type": "select", "value": "Beta", "source": "user"}}
    answers, unresolved = answerer.resolve(INDIA_JOB, fields, prev, use_llm=False)
    assert answers["q_pick"]["value"] == "Beta" and not unresolved


def test_sanctions_followup_is_never_ai_answered(clean_profile):
    # label alone looks harmless; the options reveal a legal attestation
    q = f("If you selected a response to the prior question other than none of the above, confirm which also applies.",
          "multiselect", ["U.S. citizen", "Individual granted citizenship in a country other than Cuba, Iran, North Korea, or Syria",
                          "Not applicable"], key="q_export")
    prev = {"q_export": {"label": q["label"], "type": "multiselect", "value": ["U.S. citizen"], "source": "llm"}}
    answers, unresolved = answerer.resolve(INDIA_JOB, [q], prev, use_llm=False)
    assert "q_export" not in answers  # stale AI answer is dropped
    assert {u["key"]: u["reason"] for u in unresolved}["q_export"] == "personal question"


def test_current_firm_comes_from_resume(clean_profile):
    import candidate
    value, _ = rule_answer(f("Current firm you're part of?", "text"), INDIA_JOB, candidate.effective(), {})
    assert value and "(" not in value


def test_multiselect_options_with_commas_round_trip():
    opts = ["Citizen or permanent resident of Cuba, Iran, North Korea, or Syria", "None of the above"]
    q = f("Which applies?", "multiselect", opts)
    assert answerer._coerce(q, '["None of the above"]') == ["None of the above"]
    assert answerer._coerce(q, ["None of the above"]) == ["None of the above"]
    # a comma-joined legacy answer must map to the whole option, never to fragments
    assert answerer._coerce(q, opts[0]) == [opts[0]]


def test_bare_us_is_not_the_united_states(clean_profile):
    import candidate
    db.save_profile_values({"work_auth_india": "Yes", "sponsorship_us": "Yes"})
    q = f("Will you require visa sponsorship to work with us?", options=["Yes", "No"])
    assert rule_answer(q, INDIA_JOB, candidate.effective(), {})[0] == "No"  # India job, Indian citizen


def test_country_relative_answers_are_banked_per_country():
    label = "Are you legally authorized to work in the country in which you are applying?"
    assert answerer.bank_key(label, INDIA_JOB) != answerer.bank_key(label, US_JOB)
    assert answerer.bank_key("Why do you want to work here?", INDIA_JOB) == answerer.bank_key("Why do you want to work here?", US_JOB)


def test_remote_job_country_comes_from_the_form(clean_profile):
    db.save_profile_values({"work_auth_us": "No", "sponsorship_us": "Yes"})
    fields = [
        f("Are you currently authorized to work lawfully in the United States?", "boolean", key="q_auth"),
        f("Will you now or in the future require employment-based immigration sponsorship to work for our company?",
          "boolean", key="q_spon"),
    ]
    answers, unresolved = answerer.resolve(REMOTE_JOB, fields, use_llm=False)
    assert answers["q_auth"]["value"] == "No" and answers["q_spon"]["value"] == "Yes" and not unresolved
