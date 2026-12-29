# Ascend on the web

The hosted edition: https://ascendjobs.vercel.app, with two sides.

- **Looking for work.** People add their resume and see the open jobs they can take, in every kind of work, with their answers ready for each application form. They can schedule applications to jobs posted here and Gmail messages they approve. They complete outside forms on the employer’s site. They can also let companies find them.
- **Hiring.** Companies post jobs, see who fits each one and why, and invite people who said companies may ask them.

The edition in the rest of this repository runs on your own computer, and fills in and sends forms after you approve them.

| Part | How it works |
|---|---|
| Jobs | Once a day, `/api/scan` reads the public job boards of the companies in `src/lib/companies.json` (Greenhouse, Ashby, Lever, and the India jobs of large employers on SmartRecruiters). Rules in `src/lib/classify.ts` and `src/lib/skills.ts` read the kind of work, place, level, pay and skills. No AI. Unchanged jobs are skipped; raise `RULES` after changing a rule so every job is read again. |
| Hiring | `src/lib/hire.ts` holds everything a company can do, limited to that company. `src/lib/apply.ts` holds what a person sends. A company's jobs are public only after the site's owner approves it, and posts that mention fees wait for the owner too. |
| Who sees whom | A person is in company search only after switching it on, and then without name, contact details, current company, pay or resume. Those are readable only once the person applies or says yes. `tests/hire.test.ts` checks this. |
| Prices | `src/lib/plans.ts`. Everything is free until `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set. Then the price list appears, the limits apply, and `src/lib/pay.ts` takes payments for 30 days at a time. |
| Matching | `src/lib/match.ts` keeps jobs in countries where the person can work, plus remote jobs open to any country, and ranks them by shared skills. |
| Answers | `src/lib/form.ts` reads the real form. `src/lib/answers.ts` fills in only what the person has said, and leaves personal questions to them. |
| Accounts | Neon's managed sign-in (Better Auth): email and password with an emailed code. |
| Data | `db/schema.sql`. Every query in `src/lib/person.ts` is limited to one person's id, and in `src/lib/hire.ts` to one company's, both taken from the session. |
| Demos | `/demo` uses today's real jobs and a made-up person. `/demo/hire` uses a made-up company and people. Neither saves anything. |

## Run it on your computer

You need Node 24 and a Postgres database.

```sh
cp .env.example .env.local                                   # then fill it in
npm ci
node --env-file=.env.local scripts/migrate.mjs               # create the tables
npx tsx --env-file=.env.local scripts/scan.mts               # fill the job list, under a minute
npm run dev
```

Without the two `NEON_AUTH_` settings, the front page and the demo work but signing in does not. The live database refuses sign-ins from localhost, so make a Neon branch for development, turn on "Allow Localhost" there, and use its settings.

## Check a change

```sh
npm run typecheck && npm run lint
TEST_DATABASE_URL=postgres://... npm test                    # a throwaway database with db/schema.sql applied
npm run build && npm start -- -p 3010                        # then, in another window:
npm run test:e2e                                             # desktop and phone, with accessibility checks. Add --workers=1 on a laptop
ACCOUNT_TEST_DATABASE_URL=postgres://... npm run test:e2e    # also the whole life of an account, against real sign-in
```

To test both sides of hiring without real accounts, run `node e2e/sign-in-stand-in.mjs`, start the app with `NEON_AUTH_BASE_URL=http://localhost:3011`, and set `STAND_IN_DATABASE_URL` to the app's own throwaway database. The checks on GitHub do this.

## Common jobs

- **Add a company:** add a line to `src/lib/companies.json`, then `node scripts/logos.mjs` to save its icon.
- **Invite someone with a filled-in profile:** `node --env-file=<env file> scripts/invite.mjs profile.json`. Add `--owner` for the person who runs the site: they also see the account count and scan history.
- **Bring in desktop application history.** Use `node scripts/import-desktop-history.mts <sqlite-snapshot>` to count the rows that can be imported. Use a consistent SQLite backup and keep it outside Git. After verifying the destination and its signed-in owner, supply `DATABASE_URL` securely and append `--apply <owner-id>`. The import preserves existing cloud records and removes email addresses from imported history text.
- **Approve companies, held posts and reports:** sign in as the owner and open Account.
- **Start charging:** move the Vercel project to a paid plan first, because its free plan is for non-commercial use. Then add the two Razorpay keys and redeploy.
- **Change the database:** edit `db/schema.sql` so it can be run twice, run it on a Neon branch first, then on production before the code that needs it goes live.

## Going live

The site is the Vercel project `ascend`, with this folder as its root directory. The database is a Neon project added through Vercel. Merging to `main` publishes.

Never put a real person's details in this repository, including in tests and examples. Use `example.com` addresses.

## Candidate drafts and delivery

Apply the additive candidate tables in `db/schema.sql` before release. The account owns each draft, mailbox and delivery record. The owner can download the redacted desktop archive separately. Archived work never enters the sending queue.

Applications reads saved jobs in groups of up to ten, with a limit of 40 preparations per account per day. AI is opt-in. The server passes a fixed skill vocabulary, numeric years, supported question categories and eligible choices to Vercel AI Gateway using deployment OIDC. Set `ASCEND_DRAFT_MODEL` to override the default. A provider failure leaves a usable manual draft.

Enable the Gmail API and register a Google web client with the production origin followed by `/api/gmail/callback`. Request OpenID, email and Gmail send access. Set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_TOKEN_KEY` (32 random bytes encoded as base64) in production only. Keep the encryption key stable. To rotate it, first disconnect existing mailboxes and cancel pending mail. Never use a mailbox password. Disconnecting removes the stored grant. Users can also revoke it at Google.

The authenticated daily scan also claims due items in batches of ten. Times are lower bounds. A backlog can push delivery to another day. Each job has a delivery record shared by both channels. An uncertain result needs manual confirmation. Recipients get a snapshot of the resume approved for their application. To stop deliveries, pause both the queue consumer and the scheduled scan. Already claimed items require manual reconciliation.

## Schedule and Messages

The signed-in workspace reads drafts, delivery receipts and private outreach from the current user’s account. Apply the additive `candidate_outreach` table and partial index from `db/schema.sql` before deploying. Existing applications and delivery receipts need no conversion. Older releases can still send queued email. Apply the [durable pause before rollback](tasks/application-desk.md#rollback).

Outreach supports one message per job and channel. Gmail requires explicit approval with an open posting and a connected sender. Each candidate can queue up to ten outreach emails including attempts during the past day. The delivery worker claims three at a time. Reconnecting Gmail returns pending email to drafts. If the job changes, the worker pauses the message. A crash or uncertain provider response requires manual review. Outreach never changes the application stage.

LinkedIn links and scheduled reminders are manual. No LinkedIn account credentials or API access are needed. The optional [Chrome helper](form-helper) only fills reviewed answers on supported employer forms. Users submit on the employer site.

## Candidate schedules and assessment tracking

A shared scan refreshes the job catalog once a day. Each candidate chooses local weekdays, a time zone, a match time and a suggested email time. Matches and any eligible auto-applications run together. Run now uses the same UTC daily allowance. Email times are editable and require individual approval.

Vercel Queues wakes the production handler in `/api/queues/due` near the requested time. Only the current saved revision can start a due search. A missed search over one hour late advances to the next slot. Delivery workers recheck approvals against the database. The daily maintenance job schedules upcoming wakes, including dates beyond the queue window. For any rollback, follow the [pause procedure](tasks/application-desk.md#rollback) before promoting an older build. Queue messages follow the current deployment. Check the queue, the protected daily jobs and the candidate activity log after deployment.

Candidates can paste an employer reply in Tasks, confirm the proposed type, date and HTTPS destination, then save, close or delete it. These are private notes, separate from delivery receipts. Approved hiring teams can share an exercise and deadline with an active applicant. Completion is self-reported. Withdrawing clears the shared task.

## Tasks and daily matching

Apply the additive tables in `db/schema.sql` first. The existing protected scan at 01:30 UTC includes remote listings from [Jobicy](https://jobicy.com/jobs-rss-feed) and [Himalayas](https://himalayas.app/api). Rolling feeds expire by date. Failed snapshots preserve prior listings. The protected `/api/daily-search` route runs separately at 03:00 UTC. Both routes use `CRON_SECRET`. Each runs once daily. Start times are approximate.

Open `/app?view=tasks` to enable matching. Each account starts off, with one claim per UTC day across scheduled runs and Run now. Select 1–10 matches. Automatic submissions require separate consent, an unchanged profile and PDF, an approved native posting, no screening questions, matching preferences and all requested skills. Other jobs stay drafts. Unfinished preparation can recover once as a draft. An attempted delivery never retries automatically. Review deferred counts in the daily response. At capacity, the next run favors accounts waiting longest.

Hiring teams use `/hire?view=tasks` to review posts and applicants, then propose 30-minute interview slots. The candidate can reply, request another time or download a confirmed calendar file. Stage changes and withdrawal clear the active interview. Calendar downloads are snapshots. No calendar permissions are needed.

### Release checks

- Confirm that one account cannot read or modify another account’s messages, and cancellation and mailbox changes invalidate stale approvals.
- Verify that concurrent workers make one simulated send, an uncertain result stays in review, and closed posts return to drafts.
- Check the local-time schedule, channel and date filters, manual LinkedIn handoff, external form tracking and keyboard controls on desktop and mobile.
- Exercise the helper with isolated form fixtures, including multiple forms, existing values, duplicate names, password fields and the wrong job URL.
