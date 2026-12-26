# Ascend on the web

The hosted edition: https://ascendjobs.vercel.app, with two sides.

- **Looking for work.** People add their resume and see the open jobs they can take, in every kind of work, with their answers ready for each application form. They send every application themselves. They can also let companies find them.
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
