# Daily applications and interview follow-up

## Acceptance criteria

1. A signed-in candidate can see where each job came from, the form coverage, and the difference between a draft, a reminder, a submitted application and a delivery that needs checking. A missing board or invalid response cannot close an entire board accidentally.
2. The daily worker uses existing search preferences, caps work per person, excludes prior decisions and duplicates and records outcomes. Default off. A candidate can stop future runs. Uncertain results are never retried. Outside applications require the employer site unless an authorized adapter exists.
3. A candidate can open a specific draft, missing setup, invitation, delivery check or interview from Tasks. HR sees incomplete setup, held posts, applications awaiting a decision and unanswered proposals. Existing actions resolve tasks from the underlying records.
4. An approved employer can propose an interview to one of its applicants. The applicant can reply and download a calendar event. Both sides get practice questions based on the post. No invented employer questions, third-party tracking or candidate ranking.
5. Test with isolated Postgres, mock boards and synthetic accounts. Check keyboard access, narrow screens, unauthorized requests, stale writes, daily caps and duplicate attempts. Run web build, CI and review before release. Production database changes and publishing require the workspace checkpoints.

## Integration decisions

[Greenhouse](https://docs.greenhouse.io/job-board.html) exposes form questions. [Lever](https://github.com/lever/postings-api) exposes the posting and application link. [Ashby](https://developers.ashbyhq.com/docs/creating-a-custom-careers-page) may expose fields on its hosted form. [SmartRecruiters](https://developers.smartrecruiters.com/docs/partners-post-an-application) requires an authorized application integration. Keep the employer handoff explicit on all four. [Structured interview guidance](https://www.opm.gov/policy-data-oversight/assessment-and-selection/structured-interviews/) informs the common role prompts. These are desk research and design reviews. No user interviews were conducted.

[Jobicy](https://jobicy.com/jobs-rss-feed) and [Himalayas](https://himalayas.app/api) add remote jobs without employer keys. Retain source links and attribution. Discovery does not grant permission to submit. Greenhouse, Lever, Ashby and SmartRecruiters need an employer or partner grant to integrate direct submissions reliably. LinkedIn messages remain manual.

## Rollout

Run daily matching separately from the board scan and approved deliveries, with the same account boundary. Add private data with cascade deletion and export. Revert the web build if checks fail. Leave additive data intact. No real messages, submissions or candidate decisions during verification.
