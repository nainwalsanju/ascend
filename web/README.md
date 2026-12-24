# Ascend on the web

The hosted edition: https://ascendjobs.vercel.app. People sign up, add their resume, and see the open software jobs they can take, with their answers ready for each application form. They send every application themselves.

The edition in the rest of this repository runs on your own computer, and fills in and sends forms after you approve them.

| Part | How it works |
|---|---|
| Jobs | Once a day, `/api/scan` reads the public job boards of the companies in `src/lib/companies.json` (Greenhouse, Ashby and Lever). Rules in `src/lib/classify.ts` and `src/lib/skills.ts` read the place, level, pay and skills. No AI. |
| Matching | `src/lib/match.ts` keeps jobs in countries where the person can work, plus remote jobs open to any country, and ranks them by shared skills. |
| Answers | `src/lib/form.ts` reads the real form. `src/lib/answers.ts` fills in only what the person has said, and leaves personal questions to them. |
| Accounts | Neon's managed sign-in (Better Auth): email and password with an emailed code. |
| Data | `db/schema.sql`. Every query in `src/lib/person.ts` is limited to one person's id, taken from the session. |
| Demo | `/demo` uses today's real jobs and a made-up person. It saves nothing. |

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
npm run test:e2e                                             # desktop and phone, with accessibility checks
ACCOUNT_TEST_DATABASE_URL=postgres://... npm run test:e2e    # also the whole life of an account, against real sign-in
```

## Common jobs

- **Add a company:** add a line to `src/lib/companies.json`, then `node scripts/logos.mjs` to save its icon.
- **Invite someone with a filled-in profile:** `node --env-file=<env file> scripts/invite.mjs profile.json`. Add `--owner` for the person who runs the site: they also see the account count and scan history.
- **Change the database:** edit `db/schema.sql` so it can be run twice, run it on a Neon branch first, then on production before the code that needs it goes live.

## Going live

The site is the Vercel project `ascend`, with this folder as its root directory. The database is a Neon project added through Vercel. Merging to `main` publishes.

Never put a real person's details in this repository, including in tests and examples. Use `example.com` addresses.
