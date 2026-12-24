# outreach-engine: cold email and follow-ups

Drafts emails, LinkedIn notes and form answers, and sends emails to contacts you have checked. Its screen is `/classic` in the autopilot. It is not part of the packaged version.

**This service can send real email.** `python pipeline.py` drafts new messages, then sends every follow-up that is due when a mailbox is set up. To draft only, clear the mailbox for that run:

```powershell
docker compose run --rm -e SMTP_USER= -e SMTP_PASS= -e RESEND_API_KEY= outreach-engine python pipeline.py
```

| File | Job |
| --- | --- |
| `candidate_info.py` | Who the message is from, read from the resume file. Nothing is made up when a fact is missing |
| `composer.py` | Email and LinkedIn note |
| `answers.py` | Draft answers for common form questions |
| `dispatcher.py` | Sends through Gmail or Resend. Refuses unchecked addresses and stops at `DAILY_OUTREACH_LIMIT` (15) |
| `followup.py` | Follow-ups on days 3, 7 and 14 |
| `tracker_server.py` | The `/classic` screen, open and click tracking, contact import, Linki export |

`tracker_server.py` has no login of its own. The autopilot adds one, so do not run it alone on an open port.
