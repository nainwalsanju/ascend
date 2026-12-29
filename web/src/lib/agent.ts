import "server-only";
import { query, transaction } from "./db";
import { findJobs } from "./match";
import { prepare } from "./drafts";
import { Refused } from "./hire";
import { getPerson } from "./person";
import type { Outcome, Run, Settings } from "./workflow";
import { COMPANIES } from "./boards";
import { EMPTY_SEARCH, type Search } from "./types";
import { arm, nextTime, validatePlan } from "./timing";
import { signature } from "./agent-consent";
const scope = `from search_agents s join profiles p on p.user_id=s.user_id`;
const empty: Settings = { mode: "off", daily: 3, ai: false, revision: null };
export async function agentInfo(user: string) {
  // Return the exact choices covered by this version, even if another tab changed the profile.
  const [profile] = await query<{
    version: string;
    search: Search;
    skills: string[];
    pdf: string | null;
    config: Settings | null;
    changed: boolean;
  }>(
    `select ${signature} as version,p.search,p.skills,f.name pdf,
     case when s.user_id is not null then jsonb_build_object('mode',s.mode,'daily',s.daily,'ai',s.ai,'revision',s.revision,'plan',s.plan,'next',s.next_run,'missed',s.missed_at) end config,
     s.consent<>${signature} as changed
     from profiles p left join search_agents s on p.user_id=s.user_id left join resume_files f on f.user_id=p.user_id
     where p.user_id=$1`,
    [user],
  );
  if (!profile) throw new Refused("Finish setting up your profile first.");
  const runs = await query<Run>(
    "select started_at,finished_at,results,note from search_runs where user_id=$1 order by day desc limit 7",
    [user],
  );
  const [scan] = await query<{ finished_at: string; boards_ok: number; failed: number; jobs_seen: number }>(
    `select finished_at,boards_ok,cardinality(boards_failed) as failed,jobs_seen from scans where finished_at is not null order by finished_at desc limit 1`,
  );
  const counts = await query<{ ats: string; count: number }>(
    `select ats,count(*)::int as count from jobs where live and closed_at is null and (expires_at is null or expires_at>now()) group by ats`,
  );
  return {
    version: profile.version,
    search: { ...EMPTY_SEARCH, ...profile.search },
    skills: profile.skills,
    pdf: profile.pdf,
    config: profile.config ?? empty,
    paused: !!(profile.config && profile.config.mode !== "off" && profile.changed),
    runs,
    scan,
    counts,
    boards: COMPANIES.length,
  };
}
export async function configure(user: string, input: Settings, version: string) {
  if (
    !input ||
    !["off", "draft", "apply"].includes(input.mode) ||
    typeof input.ai !== "boolean" ||
    !Number.isInteger(input.daily) ||
    input.daily < 1 ||
    input.daily > 10 ||
    (input.revision !== null && typeof input.revision !== "string")
  )
    throw new Refused("Choose a mode and a daily limit between 1 and 10.");
  const { mode, daily, ai, revision } = input;
  const profile = await getPerson(user);
  if (mode !== "off" && (!profile.search.roles.length || !profile.search.workIn.length || !profile.skills.length))
    throw new Refused("Choose roles, work countries and skills in Profile first.");
  if (
    mode === "apply" &&
    (!profile.facts.first_name ||
      !profile.facts.last_name ||
      !profile.facts.email ||
      !profile.search.levels.length ||
      !(await query("select 1 from resume_files where user_id=$1", [user])).length)
  )
    throw new Refused("Direct applications need your full name, contact email, job levels and a saved PDF resume.");
  const plan = input.plan == null ? null : validatePlan(input.plan);
  const next = plan && mode !== "off" ? await nextTime(plan) : null;
  const changed = await query<{ revision: string }>(
    `insert into search_agents(user_id,mode,daily,ai,consent,plan,next_run)
   select p.user_id,$2,$3,$4,${signature},$7,$8 from profiles p where p.user_id=$1 and ($2='off' or ${signature}=$6)
   on conflict(user_id) do update set mode=excluded.mode,daily=excluded.daily,ai=excluded.ai,consent=excluded.consent,
   plan=excluded.plan,next_run=excluded.next_run,missed_at=null,revision=gen_random_uuid(),updated_at=now() where search_agents.revision::text=$5 returning revision`,
    [user, mode, daily, mode !== "off" && ai, revision, version, plan ? JSON.stringify(plan) : null, next],
  );
  if (!changed.length) throw new Refused("Settings changed in another tab. Refresh and try again.");
  if (next && !(await arm({ kind: "search", revision: changed[0].revision }, next)))
    throw new Refused("Settings saved. Timed delivery is unavailable. Refresh to see the schedule or run manually.");
}

export async function unavailableBoards() {
  const [last] = await query<{ boards_failed: string[] }>(
    "select boards_failed from scans where finished_at>now()-interval '36 hours' order by finished_at desc limit 1",
  );
  return last?.boards_failed ?? COMPANIES.map((c) => c.name);
}
function unavailable(job: { company: string; id: string }, failed: string[]) {
  const [ats, board] = job.id.split(":");
  return failed.includes(job.company) || failed.includes(COMPANIES.find((c) => c.ats === ats && c.board === board)?.name ?? "");
}
const keyOf = (company: string, title: string) => (company + " " + title).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export async function runAgent(user: string, failed: string[] = [], expected?: string) {
  const [claim] = await query<Settings & { day: string; changed: boolean }>(
    `with claimed as (
   insert into search_runs(user_id) select user_id from search_agents where user_id=$1 and mode<>'off' and ($2::text is null or revision::text=$2)
   on conflict do nothing returning user_id,day::text)
   select mode,revision,daily,ai,day,consent<>${signature} as changed ${scope}
   join claimed r on r.user_id=s.user_id where s.user_id=$1 and ($2::text is null or s.revision::text=$2)`,
    [user, expected ?? null],
  );
  if (!claim) return false;
  let note = "";
  let results: Outcome[] = [];
  try {
    if (claim.changed) throw new Refused("Your profile changed. Confirm your settings to resume.");
    const p = await getPerson(user);
    // Recover at most once, only for jobs saved by a previous run. Never retry a submission.
    const unfinished = await query<{ entry: Outcome }>(
      `
      select entry from (select results from search_runs where user_id=$1 and day<$2 order by day desc limit 1) prev
      cross join lateral jsonb_array_elements(prev.results) entry
      join applications a on a.user_id=$1 and a.job_id=entry->>'id'
      join jobs j on j.id=a.job_id
      where entry->>'result'='manual' and not (entry ? 'recovered') and a.stage='saved' and a.applied_at is null
      and j.live and j.closed_at is null and (j.expires_at is null or j.expires_at>now())
      and not exists(select 1 from candidate_drafts d where d.user_id=$1 and d.job_id=j.id)
      and not exists(select 1 from candidate_deliveries d where d.user_id=$1 and d.job_id=j.id)
      and not exists(select 1 from candidates c where c.user_id=$1 and c.job_id=j.id)`,
      [user, claim.day],
    );
    const recover = unfinished
      .map((r) => ({ ...r.entry, recovered: true }))
      .filter((r) => !unavailable(r, failed))
      .slice(0, claim.daily);
    const prior = await query<{ id: string; company: string; title: string }>(
      `select job_id id,company,title from applications where user_id=$1
      union select job_id,'','' from candidates where user_id=$1 union select job_id,'','' from candidate_deliveries where user_id=$1
      union select j.id,'','' from jobs j join company_people c on c.company_id=j.company_id where c.user_id=$1`,
      [user],
    );
    const { jobs } = await findJobs(p.search, p.skills, { hide: prior.map((row) => row.id), days: 30, exactRole: true });
    const seen = new Set(prior.map((r) => keyOf(r.company, r.title)));
    const matches = jobs
      .filter((j) => {
        const key = keyOf(j.company, j.title);
        if (!j.matched || !key || seen.has(key) || unavailable(j, failed)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, claim.daily - recover.length);
    results = await transaction(async (q) => {
      const [active] = await q(
        `select 1 ${scope} where s.user_id=$1 and s.revision=$2 and s.consent=${signature} for update of s`,
        [user, claim.revision],
      );
      if (!active) throw new Refused("Settings changed. No new jobs were selected.");
      const saved = await q<{ job_id: string }>(
        `insert into applications(user_id,job_id,stage,company,domain,title,url)
       select $1,j.id,'saved',j.company,j.domain,j.title,j.url from jobs j
       where j.id=any($2) and j.live and j.closed_at is null and (j.expires_at is null or j.expires_at>now())
       and not exists(select 1 from candidate_deliveries d where d.user_id=$1 and d.job_id=j.id)
       and not exists(select 1 from candidates x where x.user_id=$1 and x.job_id=j.id)
       limit greatest(0,2000-(select count(*) from applications where user_id=$1))
       on conflict do nothing returning job_id`,
        [user, matches.map((j) => j.id)],
      );
      const selected: Outcome[] = [
        ...recover,
        ...matches
          .filter((j) => saved.some((s) => s.job_id === j.id))
          .map(({ id, title, company, matched, asked }) => ({ id, title, company, matched, asked, result: "manual" as const })),
      ];
      await q("update search_runs set results=$3 where user_id=$1 and day=$2", [user, claim.day, JSON.stringify(selected)]);
      return selected;
    });
    const ids = results.map((r) => r.id);
    if (!ids.length) note = "No new matching jobs to prepare.";
    else {
      const completed = await prepare({ id: user, name: "", email: "" }, ids, claim.ai, {
        revision: claim.revision!,
        apply: claim.mode === "apply",
        results,
      });
      note = completed;
    }
  } catch (e) {
    note =
      e instanceof Refused ? e.message : "Preparation stopped. Check Applications for saved jobs and receipts before continuing.";
  }
  await query("update search_runs set finished_at=now(),results=$3,note=$4 where user_id=$1 and day=$2", [
    user,
    claim.day,
    JSON.stringify(results),
    note,
  ]);
  return true;
}

export async function dailyAgents(deadline: number, failed: string[]) {
  // Seek pending accounts in fair slices. Older unfinished work leads the next day's queue.
  const attempted: string[] = [];
  const pending = `from search_agents s where mode<>'off' and plan is null and not (s.user_id=any($1::text[]))
    and not exists(select 1 from search_runs r where r.user_id=s.user_id and r.day=(now() at time zone 'UTC')::date)`;
  let processed = 0,
    errors = 0;
  // Three sequential form batches may need 45s, plus 20s for optional suggestions.
  while (Date.now() + 80000 < deadline) {
    const users = await query<{ user_id: string; revision: string }>(
      `select s.user_id,s.revision ${pending}
      order by (select max(day) from search_runs r where r.user_id=s.user_id) asc nulls first,s.updated_at,s.user_id limit 24`,
      [attempted],
    );
    if (!users.length) break;
    const worker = async () => {
      while (Date.now() + 80000 < deadline) {
        const u = users.shift();
        if (!u) return;
        attempted.push(u.user_id);
        try {
          if (await runAgent(u.user_id, failed, u.revision)) processed++;
        } catch {
          errors++;
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  const [{ count }] = await query<{ count: number }>(`select count(*)::int as count ${pending}`, [attempted]);
  return { processed, errors, deferred: count };
}
