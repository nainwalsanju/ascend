import "server-only";
import { answerForm } from "./answers";
import { COUNTRIES } from "./classify";
import { query, transaction } from "./db";
import { Refused } from "./hire";
import type { Invitation, Shared } from "./hire-types";
import { getPerson, pauseOutreach, savedAnswers } from "./person";
import type { Question } from "./types";

/** Applying to jobs posted on Ascend, and answering companies that asked. Applicants can review each application or authorize a limited set of native jobs in advance. */

/** The name given at sign-up is used until the profile has one. */
type Applicant = { id: string; email: string; name?: string };
type Job = { id: string; company_id: string; company: string; countries: string[]; questions: string[] };
const OPEN = "j.company_id is not null and j.live and j.closed_at is null and j.expires_at > now()";
const PER_DAY = 40;

/** What this company would receive now. Pay, eligibility answers and anything else in the profile stay private. */
async function details(user: Applicant): Promise<Shared> {
  const { facts, skills } = await getPerson(user.id);
  const [file] = await query<{ name: string }>("select name from resume_files where user_id = $1", [user.id]);
  return {
    name: [facts.first_name, facts.last_name].filter(Boolean).join(" ") || (user.name ?? "").trim(), email: facts.email || user.email, phone: facts.phone ?? "", city: facts.city ?? "",
    country: facts.country ? COUNTRIES[facts.country].name : "", links: [facts.linkedin, facts.github, facts.website].filter((l): l is string => !!l),
    title: facts.current_title ?? "", company: facts.current_company ?? "", years: facts.years ?? "", notice: facts.notice ?? "", skills, resume: file?.name ?? "", answers: [], message: "",
  };
}

export type Preview = { shared: Shared; questions: Question[]; sent: boolean };

export async function preview(user: Applicant, jobId: string): Promise<Preview | null> {
  const [job] = await query<Job & { sent: boolean }>(
    `select j.id, j.company_id, j.company, j.countries, j.questions, exists (select 1 from candidates x where x.job_id = j.id and x.user_id = $2 and x.stage not in ('invited', 'declined')) as sent
     from jobs j where j.id = $1 and ${OPEN}`,
    [jobId, user.id],
  );
  if (!job) return null;
  const [{ facts, search, resume_name }, saved] = await Promise.all([getPerson(user.id), savedAnswers(user.id)]);
  const fields = job.questions.map((label) => ({ key: label, label, type: "long" as const, required: true, options: [], personal: false }));
  return { shared: await details(user), questions: answerForm(fields, job, facts, search.workIn, Object.fromEntries(saved.map((a) => [a.qkey, a.answer])), resume_name), sent: job.sent };
}

/** Sends the application, or says yes to an invitation. Both share the same details, read from the profile here and not from the browser. */
export async function send(user: Applicant, jobId: string, answers: Record<string, unknown> = {}, message: unknown = ""): Promise<void> {
  const shared = await details(user);
  if (!shared.name) throw new Refused("Add your name in your profile first, so the company knows who you are.");
  await transaction(q => submit(q, user.id, jobId, shared, answers, message));
}

/** Also used inside the scheduled delivery transaction, with the exact details reviewed by the candidate. */
export async function submit(q: typeof query, userId: string, jobId: string, shared: Shared, answers: Record<string, unknown>, message: unknown, revision?: string, approvedPdf?: string|null) {
    const user = { id: userId };
    const [job] = await q<Job>(`select j.id, j.company_id, j.questions from jobs j where j.id = $1 and ${OPEN}`, [jobId]);
    if (!job) throw new Refused("This job has closed.");
    const claimed = await q(`insert into candidate_deliveries(user_id,job_id,state,channel) values ($1,$2,'sent','ascend')
      on conflict(user_id,job_id) do update set state='sent' where candidate_deliveries.state='review'
        and candidate_deliveries.revision=$3 and candidate_deliveries.channel='ascend' returning 1`, [userId,jobId,revision]);
    if (!claimed.length) throw new Refused("You have already applied or need to check a previous delivery.");
    const own = await q("select 1 from company_people where user_id = $1 and company_id = $2", [user.id, job.company_id]);
    if (own.length) throw new Refused("This is your own company's job.");
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from candidates where user_id = $1 and source = 'applied' and created_at > now() - interval '1 day'", [user.id]);
    if (n >= PER_DAY) throw new Refused("You have applied to a lot of jobs today. Try again tomorrow.");
    shared.message = typeof message === "string" ? message.trim().slice(0, 2000) : "";
    shared.answers = job.questions.map((question) => ({ question, answer: typeof answers[question] === "string" ? (answers[question] as string).trim().slice(0, 3000) : "" }));
    const rows = await q(
      `insert into candidates (company_id, job_id, user_id, source, stage, shared) values ($1, $2, $3, 'applied', 'new', $4)
       on conflict (job_id, user_id) do update set stage = 'new', shared = excluded.shared, updated_at = now() where candidates.stage in ('invited', 'declined') returning id`,
      [job.company_id, job.id, user.id, JSON.stringify(shared)],
    );
    if (rows.length === 0) throw new Refused("You have already applied to this job.");
    if (shared.resume) {
      const copied = await q(`insert into submitted_resumes(candidate_id,name,pdf)
        select $1,name,pdf from resume_files where user_id=$2 and name=$3 and ($4 or encode(sha256(pdf),'hex')=$5) returning 1`, [rows[0].id,userId,shared.resume,approvedPdf===undefined,approvedPdf??null]);
      if (!copied.length) throw new Refused("Check your resume before submitting.");
    }
    await q(
      `insert into applications (user_id, job_id, stage, company, domain, title, url, applied_at) select $1, id, 'applied', company, domain, title, url, now() from jobs where id = $2
       on conflict (user_id, job_id) do update set stage = 'applied', applied_at = now(), updated_at = now()`,
      [user.id, jobId],
    );
    await q("update candidate_drafts set state='sent',revision=gen_random_uuid(),due_at=null where user_id=$1 and job_id=$2", [user.id, jobId]);
}

/** Takes an application back. The company no longer sees anything about it. */
export async function withdraw(userId: string, jobId: string): Promise<void> {
  await transaction(async (q) => {
    // A scheduled submission holds this lock while it creates the shared candidate and resume.
    await q("select 1 from applications where user_id=$1 and job_id=$2 for update",[userId,jobId]);
    await q("delete from candidates where user_id = $1 and job_id = $2 and stage not in ('invited', 'declined')", [userId, jobId]);
    await q("update applications set stage = 'closed', updated_at = now() where user_id = $1 and job_id = $2", [userId, jobId]);
    await pauseOutreach(q,userId,jobId);
  });
}

export async function invitations(userId: string): Promise<Invitation[]> {
  return query<Invitation>(
    `select x.id, x.job_id, j.title, j.company, j.domain, c.website, x.message, x.created_at from candidates x join jobs j on j.id = x.job_id join companies c on c.id = x.company_id
     where x.user_id = $1 and x.stage = 'invited' and ${OPEN} order by x.created_at desc`,
    [userId],
  );
}

export async function sayNo(userId: string, jobId: string): Promise<void> {
  await query("update candidates set stage = 'declined', updated_at = now() where user_id = $1 and job_id = $2 and stage = 'invited'", [userId, jobId]);
}

export async function setOpenToWork(userId: string, open: boolean): Promise<void> {
  await getPerson(userId);
  await query("update profiles set open_to_work = $2, updated_at = now() where user_id = $1", [userId, open]);
}

export async function report(userId: string, jobId: string, reason: unknown): Promise<void> {
  const text = typeof reason === "string" ? reason.trim().slice(0, 1000) : "";
  if (!text) throw new Refused("Say what is wrong with this job.");
  await getPerson(userId);
  await query(
    "insert into reports (job_id, user_id, reason) select id, $2, $3 from jobs where id = $1 and company_id is not null on conflict (job_id, user_id) do update set reason = excluded.reason, handled_at = null, created_at = now()",
    [jobId, userId, text],
  );
}
