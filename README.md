# Ascend

For the hosted edition, see [candidate schedules and assessment tracking](web/README.md#candidate-schedules-and-assessment-tracking). Candidates can plan matching, opt into eligible submissions and track replies. Hiring teams can share an assessment and coordinate interviews.

Ascend finds software engineering jobs that suit you, fills in the application forms, waits for your approval, sends them, and tracks the replies. It runs on your own computer, in Docker.

It is written for software engineers living in India who want India roles, or remote roles open worldwide. It scans company careers pages hosted on Greenhouse, Ashby and Lever.

| Read this | For |
| --- | --- |
| This page | What Ascend is, how to start it, how to package it |
| [USER_GUIDE.md](USER_GUIDE.md) | Using it day to day, changing your resume, fixing problems |
| [AGENTS.md](AGENTS.md) | Working on the code |
| [product/START-HERE.md](product/START-HERE.md) | The guide a customer gets with the packaged version |

## Two ways to use it

| | On the web | On your own computer |
| --- | --- | --- |
| Where | [ascendjobs.vercel.app](https://ascendjobs.vercel.app), code in [`web`](web/README.md) | The rest of this repository |
| Finds jobs that fit you | Yes, in every kind of work | Yes, software engineering |
| Gets your answers ready | Up to ten saved jobs, with optional AI drafts | Yes, and an AI you choose drafts the longer ones |
| Companies can post jobs and find people | Yes | No |
| Fills in and sends the form | Schedule approved Ascend applications or Gmail messages. The [Chrome helper](web/form-helper) can fill selected fields on supported outside forms. You submit those forms. | Yes, after you approve each one |
| Tracks outreach | Schedule and Messages show drafts, upcoming sends, manual LinkedIn reminders and history | Use the desktop tracker |
| Reads replies in your mailbox | No | Yes |
| Your data | In your account, until you delete it | Stays on your computer |

The rest of this page is about the edition for your own computer.

## Start it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/), about 6 GB of free disk space and 4 GB of free memory.

```powershell
docker compose up -d --build
start http://127.0.0.1:8085
```

The first visit asks you to create a password. The **Setup** tab then takes you through five steps: resume PDF, contact details, AI, mailbox, first scan. You don't need to edit any file. Optional settings are listed in `.env.example`.

Run Ascend in **one place only**. Two copies with the same answers can apply to the same job twice.

## What it does in the background

| Step | What happens | Where you come in |
| --- | --- | --- |
| Scan | Every 12 hours it reads the careers pages listed in `services/career-ops/config.yaml` | Add more careers-page links in **Settings & activity** |
| Screen | Every 20 minutes. Keeps India roles and remote roles not tied to another country, skips job titles you don't want, and scores the fit from 1 to 5 against your resume | Set the minimum score (3.5 by default) and the titles to skip |
| Prepare | Reads each form's questions and answers them from your profile, then your saved answers, then the AI | Questions only you can answer appear once and are reused |
| Send | You approve each application. A real browser fills in the form, uploads your resume and takes pictures before and after | **Needs you** lists what is ready to send, and what to finish by hand |
| Track | Every 10 minutes it reads job-search mail, without changing anything in your mailbox | Replies wait for you, with a **Draft a reply** button |

## Rules it never breaks

- Work authorization, sponsorship, salary, notice period and personal questions are answered only from what you saved. The AI never answers them.
- The submit button is clicked once per attempt. If the result is unclear, the job moves to **Finish by hand** and is never retried on its own.
- Captchas are not solved. Those forms are left for you, with the answers ready to paste.
- **Pause** stops everything. Automatic sending is off until you turn it on, and then stops at your daily limit (10 by default).

## What leaves your computer

- The application you approved, to that employer.
- Job descriptions and your resume text, to the AI you chose. Your name, email, phone and links are taken out first.
- When you press **Draft a reply**: first name, job title, employer and the email being answered, to the same AI.

Your resume, answers, passwords and keys stay in `resume/`, `tracker/` and `.env`. Git ignores all of them.

## Extra tools

These run once and stop. They are not part of the packaged version.

| Command | What it does | Result |
| --- | --- | --- |
| `docker compose run --rm rendercv` | Turns `resume/master_resume.yaml` into a PDF | `resume/rendercv_output/` |
| `docker compose run --rm resume-matcher` | Compares the resume with the job descriptions in `job_descriptions/` | `resume/reports/` |
| `docker compose run --rm career-ops` | Scans the careers pages now | `tracker/reports/top_opportunities.md` |
| `docker compose run --rm outreach-engine python pipeline.py` | Drafts cold emails and form answers. **Sends follow-up emails that are due**, if a mailbox is set up | `tracker/reports/` |

`run_pipeline.ps1` (or `run_pipeline.sh`) runs all four and then starts Ascend. Add `-DryRun` (or `--dry-run`) to be sure no email goes out.

The cold-email screen is at `/classic`. Set `OUTREACH_ENABLED=0` in `.env` to switch it off. [Linki](https://github.com/moaljumaa/linki) can use its contact list for LinkedIn messages (`docker-compose.linki.yml`). LinkedIn does not allow automated tools and can restrict accounts that use them.

## Package it for a customer

```powershell
.\product\package.ps1 -Seller "Your name or company" -Support "support address or link"
```

This builds `dist/ascend-<version>.zip` from a fixed list of files. It holds the job finder and the application tool only: no cold email, no LinkedIn tools and none of your data. The script stops if it finds a personal mailbox, a phone number, a private network address or a Google API key. The version number is in `product/VERSION`.

## Tests

```powershell
docker compose build autopilot       # the tests run on the code inside the image
docker compose run --rm --no-deps --entrypoint python autopilot -m pytest -q /app/autopilot/tests
```

`run_e2e.ps1` tests the four extra tools and the cold-email screen in a separate `.e2e/` folder, with email switched off.

## Built on

[RenderCV](https://github.com/rendercv/rendercv) makes the PDF. The resume checks and the job scanner borrow ideas from [Resume-Matcher](https://github.com/srbhr/Resume-Matcher) and [career-ops](https://github.com/santifer/career-ops). Licences for the packaged version are in [product/THIRD-PARTY-NOTICES.md](product/THIRD-PARTY-NOTICES.md).
