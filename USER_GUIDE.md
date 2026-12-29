# Using Ascend

## On the hosted website

Open **Tasks → Search settings**. Choose your time zone, days and daily limit. **Prepare for review** creates drafts. **Apply to eligible Ascend jobs** also needs your consent. For outside jobs, check the answers and finish on the employer’s site.

Open **Tasks → Add employer update** to track a reply from outside Ascend. Select the job, paste the relevant lines and check the type, link and local time. Only you see this note. **Schedule** shows approved sends and delivery outcomes. Gmail can send approved messages only.

Hiring teams can open an applicant and select **Assign an assessment**. The applicant completes the exercise on the linked site and reports their response in **Tasks**. Both sides can see the response.

The rest of this guide covers the desktop edition.

For installing and starting it, see the [README](README.md). This page is about using it.

## On the website

Open Profile to search and edit saved answers. Entries marked for review stay out of autofill. Save jobs, open Applications and select up to ten. Ascend checks your answers and profile first. Optional AI drafts cover supported skills and motivation questions. Review each draft. Use Save for reuse only for answers that apply to other jobs.

Submit outside forms on the employer’s site. For jobs posted here, review what the employer will receive and choose a time. If the employer accepts email, connect Gmail and enter the recipient, subject and message. An email sends only that text. Check your local time before confirming. The daily run may deliver the next day. You can cancel until processing starts. Check uncertain deliveries before scheduling anything again.

Open **Schedule** to see the next daily check, filter by day or channel and inspect each job before it goes out. Cancel a schedule to edit it or choose a new time. If delivery is uncertain, check Gmail Sent or your applications before recording the outcome.

Use **Messages** to write to a recruiter about a job. Choose Gmail or LinkedIn, enter a recipient and review the text. A Gmail outreach message leaves the job stage unchanged. A LinkedIn reminder appears inside Ascend. Copy the draft, open the recipient’s profile, send it on LinkedIn and mark it sent yourself. Messages shows outgoing activity only.

The [optional Chrome helper](web/form-helper) fills selected fields on supported Greenhouse, Lever and Ashby forms. It skips uploads and existing answers. Check the form, submit it on the employer’s site and record the result back in Ascend.

## The dashboard

Open http://127.0.0.1:8085 and sign in.

| Tab | What it is for |
| --- | --- |
| **Needs you** | Questions only you can answer, applications ready to send, forms to finish by hand, replies waiting |
| **Pipeline** | Every application and where it stands |
| **Find jobs** | All jobs found so far. Add any of them to the queue yourself |
| **Profile & answers** | Your details and saved answers. Everything Ascend writes on a form comes from here or from your resume |
| **Settings & activity** | Minimum fit score, titles to skip, extra careers pages, daily limit, pause, and a log of what happened |
| **Setup** | The five first-time steps. Come back here to change the AI or the mailbox |

## A normal day

1. Open **Needs you** and answer any new questions. Each one is asked once.
2. Read the applications under **Ready to send**, including the answers. They go out under your name.
3. Approve the good ones and skip the rest.
4. Finish the captcha forms by hand. The answers are ready to paste.
5. Answer the replies. **Draft a reply** writes a first version for you to check.

Turn on automatic sending only once you trust the answers. It sends every ready application without asking, up to your daily limit.

## Changing your resume

Ascend reads the first of these that exists:

1. a PDF you uploaded in **Setup** (kept in `resume/uploaded/`);
2. `resume/master_resume.yaml`, with the PDF made from it in `resume/rendercv_output/`.

To change the second one:

1. Edit `resume/master_resume.yaml`.
2. Run `docker compose run --rm rendercv`. It needs the internet to download an icon set.
3. Open the PDF in `resume/rendercv_output/` and check the page count, dates and links.
4. Run `docker compose restart autopilot`, so Ascend reads the new file.
5. Update every other copy of your resume: your website, LinkedIn, GitHub and any document you send people.

Good to know when you edit the file:

- Projects can carry links, such as `"Tally, a ledger app, live at [tally.example](https://tally.example)"`. The PDF shows the link. The AI never sees it.
- Write a renamed employer as `New Name (formerly Old Name)`. Ascend then answers "Have you worked here before?" correctly for both names.
- A short job can use one `date:` instead of `start_date` and `end_date`.
- Only write what you can defend in an interview. Every number may be asked about.

## The resume and interview reports

`docker compose run --rm resume-matcher` writes two files to `resume/reports/`:

- `ats_audit_report.md` scores the resume against each file in `job_descriptions/`: 60% matching keywords, 40% bullets with a clear result. With an AI set up it is 35%, 25%, and 40% for the AI's own view. The score is Ascend's own estimate. No employer uses it.
- `interview_defense_prep.md` lists questions to expect. The model answers in it are the same for every job, so use the questions and prepare your own answers.

## Cold email (optional)

The screen at `/classic` drafts emails, notes and follow-ups for people you add as contacts.

- Emails go only to addresses you have checked. Guessed ones are refused.
- At most 15 go out per day (`DAILY_OUTREACH_LIMIT` in `.env`).
- Follow-ups are scheduled for days 3, 7 and 14. **Running the outreach tool or the full pipeline sends the ones that are due**, if a mailbox is set up. Use `.\run_pipeline.ps1 -DryRun` or `./run_pipeline.sh --dry-run` to draft without sending.

## Backing up and moving

Stop Ascend with `docker compose down`, then copy `resume/`, `tracker/` and `.env`. They hold your answers, passwords and keys, so keep the copy private.

On the new computer, put the three back and start it. Then make sure the old copy stays off: two running copies can apply to the same job twice.

## When something is wrong

| Problem | What to do |
| --- | --- |
| Forgot the password | `docker compose exec autopilot python auth.py reset`, then create a new one |
| The page does not open | Start Docker Desktop, then run `docker compose up -d` |
| Linux: you cannot edit a file in `resume/` or `tracker/` | Ascend's files belong to user number 1000, usually the first account on the computer. From another account, edit them with `sudo` |
| "Blocked: unknown host name" | Open it by address (`127.0.0.1`), or add the name to `ALLOWED_HOSTS` in `.env` |
| No new jobs | Check it is not paused, then lower the minimum score or shorten the list of skipped titles |
| Replies are not found | Gmail needs an [app password](https://myaccount.google.com/apppasswords), not your normal one |
| The AI is busy | Ascend tries the next one after a failure and rests the failed one for 10 minutes. Without any AI it uses simple rules and asks you more questions |
| Anything else | `docker compose logs --tail 100 autopilot` |
