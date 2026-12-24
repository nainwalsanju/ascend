# career-ops: finds and scores jobs

Reads public careers pages on Greenhouse, Ashby and Lever, scores each job, and stores it in `tracker/career_tracker.db`. The autopilot runs it every 12 hours. `docker compose run --rm career-ops` runs it once.

| File | Job |
| --- | --- |
| `config.yaml` | Companies to scan, job titles, locations, pay range |
| `scrapers.py` | Reads the careers pages |
| `posting_guard.py` | Removes hidden text from postings, such as instructions aimed at an AI, and lists the signs of a closed job |
| `evaluator.py` | Scores each job from 1 to 5 |
| `funding.py` | Known funding rounds, shown beside a company |
| `tracker.py` | Saves to the database and writes `tracker/reports/top_opportunities.md` |
| `pipeline.py` | Runs all of it, including careers pages added in the dashboard |

The score is 40% technology match, 30% pay, 15% company, 15% location. India roles and remote roles open worldwide get full marks for location. The weights are written in `evaluator.py`; `scoring_weights` in `config.yaml` only records them. This score ranks the list. The autopilot's own fit check, in `triage.py`, decides what gets prepared.

Before adding a company, check that its careers page answers: a wrong name returns 404. Keep the timeouts, so a slow page cannot hold up the scan.
