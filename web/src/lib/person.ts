import "server-only";
import { createHash } from "node:crypto";
import { COUNTRIES, LEVELS, ROLES, type Level, type Role } from "./classify";
import { savedKey, type JobContext } from "./answers";
import { query, transaction } from "./db";
import { cleanSkills } from "./skills";
import { EMPTY_SEARCH, FACTS, STAGES, type Application, type FactKey, type Facts, type Search, type Stage } from "./types";

/**
 * Everything one person stored. Every function takes the signed-in person's id first and every query filters on it.
 * Callers get that id from the session, never from the browser.
 */

export type Person = {
  facts: Facts; search: Search; skills: string[]; resume_name: string | null; resume_text: string | null; open_to_work: boolean; is_owner: boolean; ready_at: string | null;
};

const LIMITS = { applications: 2000, answers: 500, answer: 5000, note: 4000, fact: 300 };

export async function getPerson(userId: string): Promise<Person> {
  const [row] = await query<Person>(
    `insert into profiles (user_id) values ($1) on conflict (user_id) do update set user_id = excluded.user_id
     returning facts, search, skills, resume_name, resume_text, open_to_work, is_owner, ready_at`,
    [userId],
  );
  return { ...row, search: { ...EMPTY_SEARCH, ...row.search } };
}

export function cleanFacts(input: Record<string, unknown>): Facts {
  const out: Facts = {};
  for (const key of Object.keys(FACTS) as FactKey[]) {
    const value = input[key];
    if (typeof value !== "string") continue;
    let v = value.replace(/\s+/g, " ").trim().slice(0, LIMITS.fact);
    if (key === "country" && !(v in COUNTRIES)) v = "";
    if (["linkedin", "github", "website"].includes(key) && v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
    out[key] = v;
  }
  return out;
}

export function cleanSearch(input: Partial<Search> | null | undefined): Search {
  const only = <T extends string>(list: unknown, known: object) => (Array.isArray(list) ? [...new Set(list)].filter((v): v is T => typeof v === "string" && v in known) : []);
  return {
    roles: only<Role>(input?.roles, ROLES),
    levels: only<Level>(input?.levels, LEVELS),
    workIn: only<string>(input?.workIn, COUNTRIES),
    remoteOnly: input?.remoteOnly === true,
  };
}

/** Merges the facts given; the others stay as they were. */
export async function saveFacts(userId: string, facts: Record<string, unknown>): Promise<void> {
  await getPerson(userId);
  await query("update profiles set facts = facts || $2::jsonb, updated_at = now() where user_id = $1", [userId, JSON.stringify(cleanFacts(facts))]);
}

export async function saveSearch(userId: string, search: Partial<Search>): Promise<void> {
  await getPerson(userId);
  await query("update profiles set search = $2::jsonb, ready_at = coalesce(ready_at, now()), updated_at = now() where user_id = $1", [userId, JSON.stringify(cleanSearch(search))]);
}

export async function saveSkills(userId: string, skills: string[]): Promise<void> {
  await getPerson(userId);
  await query("update profiles set skills = $2, updated_at = now() where user_id = $1", [userId, cleanSkills(skills)]);
}

/** Larger files are read for their text but not kept, so an application here goes without the PDF. */
export const MAX_KEPT_RESUME = 2 * 1024 * 1024;

export async function saveResume(userId: string, name: string, text: string, skills: string[], found: Facts, pdf?: Buffer): Promise<void> {
  await getPerson(userId);
  await transaction(async q=>{
  const [person]=await q<Pick<Person,"facts"|"skills">>("select facts,skills from profiles where user_id=$1 for update",[userId]);
  const blanks = Object.fromEntries(Object.entries(cleanFacts(found)).filter(([k, v]) => v && !person.facts[k as FactKey])); // never overwrite what they typed
  await q("update profiles set resume_name = $2, resume_text = $3, skills = $4, facts = facts || $5::jsonb, updated_at = now() where user_id = $1", [
    userId, name.slice(0, 120), text.slice(0, 40_000), cleanSkills([...person.skills, ...skills]), JSON.stringify(blanks),
  ]);
  if (pdf && pdf.length <= MAX_KEPT_RESUME) await q("insert into resume_files (user_id, name, pdf) values ($1, $2, $3) on conflict (user_id) do update set name = excluded.name, pdf = excluded.pdf", [userId, name.slice(0, 120), pdf]);
  else await q("delete from resume_files where user_id = $1", [userId]); // never leave an older resume behind the new name
  });
}

// ------------------------------------------------------------------ applications

export async function listApplications(userId: string): Promise<Application[]> {
  return query<Application>(
    `select a.job_id, a.stage, a.company, a.domain, a.title, a.url, a.note, a.applied_at, a.updated_at, (j.id is not null and j.closed_at is null and j.live and (j.expires_at is null or j.expires_at > now())) as job_open,
       x.stage as their_stage, x.updated_at as their_date,
       (select to_jsonb(t)-'candidate_id' from assessments t where t.candidate_id=x.id) as assessment,
       case when x.stage='interview' then (select to_jsonb(i)-'candidate_id' from interviews i where i.candidate_id=x.id) end as meeting
     from applications a left join jobs j on j.id = a.job_id left join candidates x on x.job_id = a.job_id and x.user_id = a.user_id and x.stage not in ('invited', 'declined') where a.user_id = $1 and a.stage <> 'hidden' order by a.updated_at desc`,
    [userId],
  );
}

export async function applicationStages(userId: string): Promise<Record<string, string>> {
  const rows = await query<{ job_id: string; stage: string }>("select job_id, stage from applications where user_id = $1", [userId]);
  return Object.fromEntries(rows.map((r) => [r.job_id, r.stage]));
}

export async function pauseOutreach(q: typeof query, userId: string, jobId: string) {
  await q(`update candidate_outreach set state='draft',due_at=null,sender=null,mailbox_version=null,
    revision=gen_random_uuid(),updated_at=now(),pause_reason='Job removed or closed. Schedule cancelled.'
    where user_id=$1 and job_id=$2 and state='scheduled'`,[userId,jobId]);
}

export async function setStage(userId: string, jobId: string, stage: Stage | "hidden" | null): Promise<void> {
  if (stage !== "saved") {
    if ((await query("select 1 from candidate_deliveries where user_id=$1 and job_id=$2 and state='review' and channel<>'desktop'", [userId,jobId])).length)
      throw new Error("Confirm delivery before changing the stage.");
    await query("update candidate_drafts set state='draft',due_at=null,revision=gen_random_uuid() where user_id=$1 and job_id=$2 and state='scheduled'", [userId, jobId]);
  }
  if (stage === null) {
    await transaction(async q=>{
      await q("delete from applications where user_id = $1 and job_id = $2", [userId, jobId]);
      await pauseOutreach(q,userId,jobId);
    });
    return;
  }
  if (!(stage in STAGES) && stage !== "hidden") throw new Error("unknown stage");
  await getPerson(userId);
  await query(
    `insert into applications (user_id, job_id, stage, company, domain, title, url, applied_at)
     select $1, id, $3, company, domain, title, url, case when $3 in ('applied', 'interview', 'offer') then now() end from jobs
     where id = $2 and (select count(*) from applications where user_id = $1) < ${LIMITS.applications}
     on conflict (user_id, job_id) do update set stage = excluded.stage, updated_at = now(), applied_at = coalesce(applications.applied_at, excluded.applied_at),
       title = case when excluded.stage='saved' and applications.applied_at is null then excluded.title else applications.title end,
       company = case when excluded.stage='saved' and applications.applied_at is null then excluded.company else applications.company end`,
    [userId, jobId, stage],
  );
  // a job that was taken down is no longer in the list, but the person still has it
  await query(
    `update applications set stage = $3, updated_at = now(), applied_at = coalesce(applied_at, case when $3 in ('applied', 'interview', 'offer') then now() end)
     where user_id = $1 and job_id = $2 and stage <> $3`,
    [userId, jobId, stage],
  );
  if (stage==="closed" || stage==="hidden") await pauseOutreach(query,userId,jobId);
}

export async function saveNote(userId: string, jobId: string, note: string): Promise<void> {
  await query("update applications set note = $3, updated_at = now() where user_id = $1 and job_id = $2", [userId, jobId, note.slice(0, LIMITS.note)]);
}

// ------------------------------------------------------------------ saved answers

export async function savedAnswers(userId: string): Promise<{ qkey: string; question: string; answer: string }[]> {
  return query("select qkey, question, answer from saved_answers where user_id = $1 order by updated_at desc", [userId]);
}

export async function saveAnswer(userId: string, question: string, answer: string, job: JobContext): Promise<string> {
  const key = savedKey(question, job);
  await getPerson(userId);
  await query(
    `insert into saved_answers (user_id, qkey, question, answer) select $1, $2, $3, $4
     where (select count(*) from saved_answers where user_id = $1) < ${LIMITS.answers}
     on conflict (user_id, qkey) do update set answer = excluded.answer, question = excluded.question, updated_at = now()`,
    [userId, key, question.slice(0, 500), answer.trim().slice(0, LIMITS.answer)],
  );
  return key;
}

export async function deleteAnswer(userId: string, qkey: string): Promise<void> {
  await query("delete from saved_answers where user_id = $1 and qkey = $2", [userId, qkey]);
}

// ------------------------------------------------------------------ your data

export async function exportPerson(userId: string) {
  const { facts, search, skills, resume_name, resume_text, open_to_work } = await getPerson(userId);
  const profile = { facts, search, skills, resume_name, resume_text };
  const applications = await query("select job_id, stage, company, title, url, note, applied_at, created_at, updated_at from applications where user_id = $1", [userId]);
  const [sent, company, posts] = await Promise.all([
    query("select j.company, j.title, x.source, x.stage, x.message, x.shared, x.created_at from candidates x join jobs j on j.id = x.job_id where x.user_id = $1", [userId]),
    query("select c.name, c.website, c.city, c.country, c.about, c.status, c.plan, c.plan_until, p.email from companies c join company_people p on p.company_id = c.id where p.user_id = $1", [userId]),
    query("select j.title, j.location, j.description, j.pay_min, j.pay_max, j.pay_currency, j.questions, j.first_seen_at, j.closed_at from jobs j join company_people p on p.company_id = j.company_id where p.user_id = $1", [userId]),
  ]);
  const drafts = await query("select job_id, data, state, channel, due_at from candidate_drafts where user_id=$1", [userId]);
  const deliveries = await query("select job_id,state,channel,started_at from candidate_deliveries where user_id=$1", [userId]);
  const outreach = await query("select job_id,company,title,channel,recipient,subject,body,state,sender,due_at,attempted_at,sent_at,manual from candidate_outreach where user_id=$1", [userId]);
  const interviews=await query(`select x.job_id,i.starts,i.format,i.instructions,i.status,i.reply from interviews i join candidates x on x.id=i.candidate_id where x.user_id=$1`,[userId]);
  const automation=await query("select mode,daily,ai,updated_at,plan,next_run from search_agents where user_id=$1",[userId]);
  const runs=await query("select day,started_at,finished_at,results,note from search_runs where user_id=$1",[userId]);
  const assessments=await query("select x.job_id,a.title,a.link,a.due,a.status,a.updated_at from assessments a join candidates x on x.id=a.candidate_id where x.user_id=$1",[userId]);
  const updates=await query("select job_id,kind,body,link,due,done,created_at from application_updates where user_id=$1",[userId]);
  return { assessments,updates,interviews,automation,runs,drafts, deliveries, outreach, exported_at: new Date().toISOString(), profile: { ...profile, open_to_work }, applications, saved_answers: await savedAnswers(userId), sent_to_companies: sent, company: company[0] ?? null, jobs_posted: posts };
}

export async function deletePerson(userId: string): Promise<void> {
  await transaction(async (q) => {
    await q("update invites set claimed_by = null where claimed_by = $1", [userId]);
    await q("delete from companies where id in (select company_id from company_people where user_id = $1)", [userId]); // its jobs and hiring lists go with it
    await q("delete from profiles where user_id = $1", [userId]); // applications, saved answers, the resume and everything shared with companies go with it
  });
}

// ------------------------------------------------------------------ invites

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function inviteIsOpen(token: string): Promise<boolean> {
  const rows = await query("select 1 from invites where token_hash = $1 and claimed_at is null and expires_at > now()", [hashToken(token)]);
  return rows.length === 1;
}

/** Uses the link once: marks it claimed and fills the new account in one step, so two people can never both use it. */
export async function claimInvite(userId: string, token: string): Promise<boolean> {
  await getPerson(userId);
  return transaction(async (q) => {
    const [invite] = await q<{ facts: Facts; search: Partial<Search>; skills: string[]; is_owner: boolean }>(
      `update invites set claimed_by = $1, claimed_at = now() where token_hash = $2 and claimed_at is null and expires_at > now()
       returning facts, search, skills, is_owner`,
      [userId, hashToken(token)],
    );
    if (!invite) return false;
    await q(
      `update profiles set facts = $2::jsonb || facts, search = case when ready_at is null then $3::jsonb else search end,
         skills = case when skills = '{}' then $4 else skills end, is_owner = is_owner or $5, ready_at = coalesce(ready_at, now()), updated_at = now()
       where user_id = $1`,
      [userId, JSON.stringify(cleanFacts(invite.facts)), JSON.stringify(cleanSearch(invite.search)), cleanSkills(invite.skills), invite.is_owner],
    );
    return true;
  });
}

// ------------------------------------------------------------------ owner

export async function ownerNumbers() {
  const [people] = await query<{ people: number; this_week: number; tracking: number }>(
    `select count(*)::int as people, count(*) filter (where created_at > now() - interval '7 days')::int as this_week,
       (select count(*)::int from applications where stage <> 'hidden') as tracking from profiles`,
  );
  const scans = await query<{ id: string; started_at: string; finished_at: string | null; boards_ok: number; boards_failed: string[]; jobs_seen: number; jobs_new: number; jobs_closed: number }>(
    "select * from scans order by id desc limit 7",
  );
  const [hiring] = await query<{ companies: number; open_jobs: number; findable: number; sent: number; hired: number }>(
    `select (select count(*)::int from companies where status = 'approved') as companies,
       (select count(*)::int from jobs where company_id is not null and live and closed_at is null and expires_at > now()) as open_jobs,
       (select count(*)::int from profiles where open_to_work) as findable,
       (select count(*)::int from candidates where stage not in ('invited', 'declined')) as sent,
       (select count(*)::int from candidates where stage = 'hired') as hired`,
  );
  return { ...people, ...hiring, scans };
}
