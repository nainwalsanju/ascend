# From discovery to interview

## What should work

1. Give a visitor a working example before signup, with paths for applicants and employers. Use a legible phone layout, readable dark theme, keyboard controls and clear error messages.
2. Show the next interview, assessments, employer updates and delivery receipts in Tasks. A candidate can paste a message, check its type, date and destination before saving it, then close or delete it. Never read Gmail or trust pasted text as proof of delivery.
3. Approved employers can assign and cancel an assessment for their own active applicants, see their replies and inspect portfolios they have permission to see. Only the applicant can respond. Withdrawal clears shared assessments.
4. Let the candidate choose local weekdays, time and daily cap. Run matching and eligible native submissions together once per UTC day against the latest catalog. Give approved application emails and outreach individual times. No invisible defaults for consent. Recheck the current settings at execution. Keep existing daily schedules as recovery.
5. Suggest grounded answers across the batch. Exact skill choices must match candidate facts. Personal fields, unknown options, login and unsupported submission go to the candidate. The Chrome helper stays optional. No automated hiring decisions.
6. Verify with synthetic accounts, stale approvals, duplicate runs, timezone changes, keyboard, phone and desktop checks. No real submissions. Require passing tests before additive DDL and green final checks before release.

## Integration decisions

[Hobby cron](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) is daily. [Delayed queues](https://vercel.com/docs/queues/sdk) wake workers without copying personal data. [Gmail send](https://developers.google.com/workspace/gmail/api/auth/scopes) does not allow reading mail. [Greenhouse](https://docs.greenhouse.io/job-board.html) and [Lever](https://github.com/lever/postings-api) require employer authorization for submission. Keep their application links and show the handoff.

## One release

Search → prepare answers → check consent → submit or request review → record outcome
Employer update → confirm details → assessment or interview → reply → follow up

## Rollback

Follow the current production deployment for queue routing. Before reverting to a build that predates personal schedules, stop incoming scheduling actions, the queue and both cron jobs. Wait for claimed work to settle. With operator approval, persist a pause in one transaction. This uses the existing states understood by both releases.

```sql
begin;
update search_agents set mode='off', revision=gen_random_uuid(), next_run=null where mode<>'off';
update candidate_drafts set state='draft', revision=gen_random_uuid(), due_at=null where state='scheduled';
update candidate_outreach set state='draft', revision=gen_random_uuid(), due_at=null,
  pause_reason='Delivery paused for maintenance. Review before scheduling again.' where state='scheduled' and channel='gmail';
commit;
```

Verify no active search or scheduled delivery remains. Revert the deployment, keep the additive tables and require fresh approval for any paused item. Reconcile uncertain deliveries manually. Never retry an attempted submission automatically.
