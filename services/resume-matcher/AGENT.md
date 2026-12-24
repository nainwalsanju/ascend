# resume-matcher: checks the resume against job descriptions

Compares `resume/master_resume.yaml` with every file in `job_descriptions/` and writes `ats_audit_report.md` and `interview_defense_prep.md` to `resume/reports/`.

```powershell
docker compose run --rm resume-matcher
```

- **Score without an AI:** 60% keywords found in both texts, 40% bullets with a strong verb, a number and a method. **With an AI:** 35%, 25%, and 40% for the AI's view. The target is 85%.
- The score is our own estimate. No employer's system produces it, so never present it as one.
- `refinement.py` flags overused AI phrases and weak wording.
- The PDF check looks for readable text, contact details and the usual headings.
- Links, email and phone are removed before the text goes to an AI (`PRIVATE` in `matcher.py`), and the name is never included when the resume file is used.
- The answers in `interview_defense_prep.md` are the same for every job. They are prompts, not facts about the person.

A missing keyword is a question for the person, not something to add. Put it on the resume only if they have done it.
