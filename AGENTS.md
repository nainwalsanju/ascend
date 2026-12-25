# Working on Ascend

For coding agents and people changing the code. What the product does is in [README.md](README.md); how it is used is in [USER_GUIDE.md](USER_GUIDE.md).

## Never do this

1. Never submit a real application or send an email while testing. Do not start a second copy of the autopilot: two copies can apply to the same job twice.
2. Never commit or print `.env`, `tracker/`, `resume/master_resume.yaml` or anything else in `.gitignore`. They hold a real person's details, passwords and keys.
3. Never let the AI answer legal or personal questions: work authorization, sponsorship, salary, notice period, equality questions, criminal history. They come from the saved profile or wait for the person.
4. Never send a name, email, phone or link to an AI. `candidate.py`, `candidate_info.py` and `matcher.py` take them out, and `test_product.py` checks it.
5. Never retry a submission automatically. An unclear result becomes `NEEDS_MANUAL`.
6. Never run `docker system prune`. It removes other projects' containers and build cache.

## What is where

| Folder | What it is | Runs as |
| --- | --- | --- |
| `services/autopilot` | The product: dashboard, background work, forms, inbox, login | `autopilot`, always on, port 8085 |
| `services/career-ops` | Scans Greenhouse, Ashby and Lever and scores jobs. The autopilot also uses it | `career-ops`, runs once |
| `services/outreach-engine` | Cold email, contacts, follow-ups and the `/classic` screen. Not in the packaged version | `outreach-engine`, runs once |
| `services/resume-matcher` | Compares the resume with job descriptions | `resume-matcher`, runs once |
| `services/rendercv` | Turns the resume file into a PDF | `rendercv`, runs once |
| `services/linki` | Add-on for the separate Linki app. Linki's licence does not allow selling it | `docker-compose.linki.yml` |
| `web` | The hosted edition with accounts: Next.js, Neon and Vercel. Shares no code or data with the services. Start with `web/README.md` | Vercel project `ascend` |
| `product` | Customer guide, licence, start scripts and `package.ps1` | not a service |

The one-shot services have the `batch` profile, so `docker compose up` starts only the autopilot. Each has its own `AGENT.md`.

Inside `services/autopilot`:

| File | Job |
| --- | --- |
| `main.py` | Starts everything; login check, allowed host names, same-site check |
| `api.py` | Every dashboard call, under `/api/ap` |
| `scheduler.py` | Background loops: scan, screen and prepare, send one at a time, read mail |
| `triage.py` | Which jobs suit the person, and the 1 to 5 fit score |
| `answerer.py` | Answers form questions: saved answer, then profile rule, then AI, then ask the person |
| `candidate.py` | Facts from the resume, and the resume text the AI may see |
| `submitter.py` | Fills in and submits a form in a real browser |
| `ats/` | One reader per platform, all returning the same list of fields |
| `inbox.py` | Reads job mail over IMAP, read-only |
| `llm.py` | Tries the AI providers in `LLM_CHAIN` in turn |
| `connections.py`, `auth.py` | AI and mailbox settings from the dashboard; the password |
| `db.py` | SQLite storage and default settings |

All services share one SQLite file, `tracker/career_tracker.db`.

## Changing code

- Install nothing on the computer itself. Everything runs in Docker.
- Many files use Windows line endings. Keep the ones a file already has.
- The packaged version leaves out `outreach-engine`, so the autopilot must work without it.
- Text on the dashboard and in customer files is plain English for people who are not developers.
- When behaviour changes, update the README, the user guide and `product/START-HERE.md` in the same change.

## Testing

```powershell
docker compose build autopilot
docker compose run --rm --no-deps --entrypoint python autopilot -m pytest -q /app/autopilot/tests
```

The image holds a copy of the code, so build first or you test the old version. To test the working folder without building, mount it and point `OUTREACH_DIR` at it:

```bash
docker run --rm --network none --entrypoint python -e OUTREACH_DIR=/src/services/outreach-engine \
  -v "$PWD/services:/src/services:ro" -w /src/services/autopilot ascend-autopilot:latest \
  -m pytest -q -p no:cacheprovider tests
```

The tests use their own temporary database and resume, and the AI is switched off. The resume matcher part runs only the second way, because that service is not in the autopilot image.

GitHub Actions runs the same tests, plus a syntax and lint check of the three other Python services.

## Deploying

- One always-on copy, built from `services/autopilot/Dockerfile`. Its port is bound to `127.0.0.1` in `docker-compose.yml`. If you open it to a network, create the password first: whoever visits first gets to choose it.
- No image runs as root: each ends as user `app`, number 1000. The `data-owner` service runs first and hands `tracker/`, `resume/` and the browser profile to that user. A new service that writes there needs the same user and `depends_on: *after-data-owner`.
- `docker-compose.coolify.yml` and `Dockerfile.coolify` are the older dashboard. They have no login and no autopilot, and they open the port to the network. Do not use them for a new install.
