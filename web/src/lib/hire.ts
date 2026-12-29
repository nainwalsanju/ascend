import "server-only";
import { COUNTRIES, LEVELS, ROLES } from "./classify";
import { query, transaction } from "./db";
import { EMPLOYMENT, MOVES, WORKPLACE, type Candidate, type Company, type CompanyInput, type HireJob, type HireStage, type JobInput, type PersonCard, type Shared } from "./hire-types";
import { planOf } from "./plans";
import { cleanSkills, findSkills } from "./skills";

/**
 * Everything one company stored. Every function takes the company of the signed-in person first and every query filters on it.
 * Two rules protect the people on the other side: a person appears in search only if they switched that on, and their name,
 * contact details and resume are readable only after they applied or said yes to this company.
 */

/** A message for the person at the keyboard, not a fault. */
export class Refused extends Error {}

export const JOB_DAYS = 30;
const LIMITS = { jobs: 200, questions: 5, about: 1200, description: 8000, logo: 60_000 };
const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const block = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const uuid = (v: unknown) => (typeof v === "string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(v) ? v : "00000000-0000-0000-0000-000000000000");

// ------------------------------------------------------------------ the company

const COMPANY = "c.id, c.name, c.website, c.city, c.country, c.about, c.status, c.plan, c.plan_until, c.logo is not null as has_logo";

export async function companyOf(userId: string): Promise<Company | null> {
  const [row] = await query<Company>(`select ${COMPANY} from companies c join company_people p on p.company_id = c.id where p.user_id = $1`, [userId]);
  return row ?? null;
}

export function cleanCompany(input: Partial<Record<keyof CompanyInput, unknown>>): CompanyInput {
  const website = line(input.website, 200).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  const out = { name: line(input.name, 80), website, city: line(input.city, 60), country: line(input.country, 2), about: block(input.about, LIMITS.about) };
  if (out.name.length < 2) throw new Refused("Enter the company name.");
  if (!/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(website)) throw new Refused("Enter the company website, for example example.com.");
  if (!(out.country in COUNTRIES)) throw new Refused("Choose the country the company is in.");
  if (!out.city) throw new Refused("Enter the city the company is in.");
  return out;
}

/** Anyone can have an address at these, so one proves nothing about a company. */
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|ymail|icloud|me|aol|proton|protonmail|zoho|zohomail|rediffmail|gmx|mail|yandex)\./;

export async function createCompany(user: { id: string; email: string }, input: Partial<Record<keyof CompanyInput, unknown>>): Promise<void> {
  const c = cleanCompany(input);
  const host = user.email.split("@")[1]?.toLowerCase() ?? "";
  await transaction(async (q) => {
    const [{ id }] = await q<{ id: string }>("insert into companies (name, website, city, country, about, same_domain) values ($1, $2, $3, $4, $5, $6) returning id", [
      c.name, c.website, c.city, c.country, c.about, !FREE_MAIL.test(host) && (host === c.website || host.endsWith(`.${c.website}`)),
    ]);
    await q("insert into company_people (user_id, company_id, email) values ($1, $2, $3)", [user.id, id, user.email]); // a second company for one account fails here and undoes both
  });
}

/** A new name or website has to be checked again, so an approved company cannot turn into another one. */
export async function saveCompany(company: Company, input: Partial<Record<keyof CompanyInput, unknown>>): Promise<void> {
  const c = cleanCompany(input);
  const renamed = c.name !== company.name || c.website !== company.website;
  await transaction(async (q) => {
    await q(
      `update companies set name = $2, website = $3, city = $4, country = $5, about = $6, updated_at = now(), same_domain = same_domain and not $7,
         status = case when $7 and status = 'approved' then 'waiting' else status end where id = $1`,
      [company.id, c.name, c.website, c.city, c.country, c.about, renamed],
    );
    if (renamed) await q("update jobs set company = $2, live = false where company_id = $1", [company.id, c.name]);
  });
}

/** Only a small PNG is accepted. The browser makes it from whatever image was chosen. */
export async function saveLogo(company: Company, png: Buffer | null): Promise<void> {
  if (png) {
    const ok = png.length <= LIMITS.logo && png.length > 33 && png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && png.readUInt32BE(16) <= 256 && png.readUInt32BE(20) <= 256;
    if (!ok) throw new Refused("That image could not be used. Try a square PNG or JPG.");
  }
  await query("update companies set logo = $2, updated_at = now() where id = $1", [company.id, png]);
}

/** Removes the company, its posts and its hiring lists. */
export async function deleteCompanyOf(userId: string): Promise<void> {
  await query("delete from companies where id = (select company_id from company_people where user_id = $1)", [userId]);
}

// ------------------------------------------------------------------ jobs

const JOB = `j.id, j.title, j.description, j.roles, j.level, j.employment, j.skills, j.questions, j.live, j.held, j.pay_currency, j.pay_period, j.first_seen_at as created_at, j.expires_at,
  split_part(j.location, ', ', 1) as city, coalesce(j.countries[1], '') as country, case when j.remote then 'remote' when j.location like '%(partly from home)' then 'hybrid' else 'onsite' end as workplace,
  (case when j.pay_period = 'month' then j.pay_min / 12 else j.pay_min end) as pay_min, (case when j.pay_period = 'month' then j.pay_max / 12 else j.pay_max end) as pay_max,
  (j.closed_at is null and j.expires_at > now()) as open`;

export const listJobs = (company: Company): Promise<HireJob[]> => query<HireJob>(`select ${JOB} from jobs j where j.company_id = $1 order by open desc, j.first_seen_at desc`, [company.id]);

/** Asking people for money to get a job is the most common job scam, so such a post waits for the owner. */
const ASKS_MONEY = /\b(?:registration|joining|training|security|refundable|processing|application|uniform|id[- ]card|documentation) (?:fees?|deposits?|charges?|amount)\b|\bdeposit of (?:rs\.?|inr|₹)|\bpay (?:rs\.?|inr|₹)|\b(?:telegram|whats ?app)\b/i;

export function cleanJob(input: Partial<Record<keyof JobInput, unknown>>) {
  const title = line(input.title, 100);
  const description = block(input.description, LIMITS.description);
  const country = line(input.country, 2);
  const period = input.pay_period === "month" ? ("month" as const) : ("year" as const);
  const amount = (v: unknown) => Math.round(Number(v)) * (period === "month" ? 12 : 1);
  const [min, max] = [amount(input.pay_min), amount(input.pay_max || input.pay_min)];
  const currency = line(input.pay_currency, 3).toUpperCase();
  const workplace = (typeof input.workplace === "string" && input.workplace in WORKPLACE ? input.workplace : "onsite") as keyof typeof WORKPLACE;
  const city = line(input.city, 60).replace(/,/g, " ").trim();
  if (title.length < 3) throw new Refused("Enter the job title.");
  if (typeof input.role !== "string" || !(input.role in ROLES)) throw new Refused("Choose the kind of work.");
  if (!(country in COUNTRIES)) throw new Refused("Choose the country the job is in.");
  if (!city) throw new Refused("Enter the city. For a remote job, use the city of your office.");
  if (description.length < 120) throw new Refused("Say a little more about the job: what the person will do, and what they need. At least 120 characters.");
  if (!(min > 0)) throw new Refused("Enter the pay. Every job posted on Ascend shows it.");
  if (max < min) throw new Refused("The highest pay is lower than the lowest pay.");
  if (max > min * 3) throw new Refused("The pay range is too wide to be useful. Keep the highest within three times the lowest.");
  if (max > 2_000_000_000) throw new Refused("Check the pay: that amount is too high.");
  if (!/^[A-Z]{3}$/.test(currency)) throw new Refused("Choose a currency.");
  const questions = (Array.isArray(input.questions) ? input.questions : []).map((q) => line(q, 200)).filter(Boolean).slice(0, LIMITS.questions);
  const place = `${city}, ${COUNTRIES[country].name}`;
  return {
    title, description, questions, pay_min: min, pay_max: max, pay_currency: currency, pay_period: period, countries: [country], remote: workplace === "remote",
    roles: [input.role], level: typeof input.level === "string" && input.level in LEVELS ? input.level : "mid",
    employment: typeof input.employment === "string" && input.employment in EMPLOYMENT ? input.employment : "full_time",
    location: workplace === "hybrid" ? `${place} (partly from home)` : place,
    skills: cleanSkills(Array.isArray(input.skills) && input.skills.length ? input.skills.map(String) : findSkills(`${title}\n${description}`)).slice(0, 20),
    held: ASKS_MONEY.test(`${title}\n${description}\n${questions.join("\n")}`) ? "It mentions a fee, a deposit, WhatsApp or Telegram." : "",
  };
}

/** Editing a post the owner took down does not bring it back. */
const TAKEN_DOWN = "Taken down by Ascend.";

const openJobs = async (q: typeof query, company: Company, except = "") =>
  (await q<{ n: number }>("select count(*)::int as n from jobs where company_id = $1 and closed_at is null and expires_at > now() and id <> $2", [company.id, except]))[0].n;

const FULL = (jobs: number) => `Your plan covers ${jobs} open ${jobs === 1 ? "job" : "jobs"}. Close one first.`;

/** Posts a new job, or changes one of the company's own. Returns its id. */
export async function saveJob(company: Company, input: Partial<Record<keyof JobInput, unknown>>, jobId?: string): Promise<string> {
  const j = cleanJob(input);
  const values = [j.title, j.description, j.location, j.countries, j.remote, j.roles, j.level, j.skills, j.employment, j.pay_min, j.pay_max, j.pay_currency, j.pay_period, JSON.stringify(j.questions), j.held];
  return transaction(async (q) => {
    const [{ status }] = await q<{ status: string }>("select status from companies where id = $1 for update", [company.id]); // one post at a time, so the limit holds
    if (status === "blocked") throw new Refused("This company cannot post on Ascend.");
    if (jobId) {
      const rows = await q(
        `update jobs set title = $3, description = $4, location = $5, countries = $6, remote = $7, roles = $8, level = $9, skills = $10, employment = $11, pay_min = $12, pay_max = $13,
           pay_currency = $14, pay_period = $15, questions = $16, held = case when held = '${TAKEN_DOWN}' then held else $17 end, live = $17 = '' and $18 and held <> '${TAKEN_DOWN}', last_seen_at = now() where id = $1 and company_id = $2 returning 1`,
        [jobId, company.id, ...values, status === "approved"],
      );
      if (rows.length === 0) throw new Refused("That job was not found.");
      return jobId;
    }
    const { jobs } = planOf(company);
    if ((await openJobs(q, company)) >= jobs) throw new Refused(FULL(jobs));
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from jobs where company_id = $1", [company.id]);
    if (n >= LIMITS.jobs) throw new Refused("This company has posted as many jobs as Ascend keeps.");
    const [{ id }] = await q<{ id: string }>(
      `insert into jobs (id, ats, board, ats_job_id, company, domain, url, apply_url, content_hash, company_id, expires_at, title, description, location, countries, remote, roles, level, skills, employment,
         pay_min, pay_max, pay_currency, pay_period, questions, held, live)
       select 'ascend:' || x, 'ascend', $1::text, x::text, $2, 'ascend:' || $1, '/jobs/' || x, '/jobs/' || x, '', $1::uuid, now() + interval '${JOB_DAYS} days', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $17 = '' and $18
       from gen_random_uuid() x returning id`,
      [company.id, company.name, ...values, status === "approved"],
    );
    return id;
  });
}

export async function closeJob(company: Company, jobId: string): Promise<void> {
  await query("update jobs set closed_at = now() where id = $1 and company_id = $2 and closed_at is null", [jobId, company.id]);
}

/** Opens a closed post again, or gives an open one another 30 days from today. */
export async function renewJob(company: Company, jobId: string): Promise<void> {
  await transaction(async (q) => {
    await q("select 1 from companies where id = $1 for update", [company.id]);
    const { jobs } = planOf(company);
    if ((await openJobs(q, company, jobId)) >= jobs) throw new Refused(FULL(jobs));
    await q(`update jobs set closed_at = null, expires_at = now() + interval '${JOB_DAYS} days' where id = $1 and company_id = $2`, [jobId, company.id]);
  });
}

// ------------------------------------------------------------------ people

/** The only facts an employer sees about someone who has not said yes. */
const CARD = "p.people_id, p.facts->>'current_title' as title, p.facts->>'years' as years, p.facts->>'city' as city, p.facts->>'country' as country, p.facts->>'notice' as notice, p.skills";
type CardRow = { people_id: string; title: string | null; years: string | null; city: string | null; country: string | null; notice: string | null; skills: string[] };
const card = (r: CardRow, wanted: string[]): PersonCard => ({
  person: r.people_id, title: r.title ?? "", years: r.years ?? "", city: r.city ?? "", country: r.country ?? "", notice: r.notice ?? "", skills: r.skills,
  matched: wanted.filter((s) => r.skills.includes(s)).length, asked: wanted.length,
});

export async function listCandidates(company: Company): Promise<Candidate[]> {
  const rows = await query<CardRow & Omit<Candidate, "card" | "shared" | "has_resume"> & { shared: Shared; wanted: string[]; has_resume: boolean }>(
    `select x.id, x.job_id, x.source, x.stage, x.message, x.note, x.created_at, x.updated_at, x.shared,
       (select to_jsonb(t)-'candidate_id' from assessments t where t.candidate_id=x.id) as assessment,
       case when x.stage='interview' then (select to_jsonb(i)-'candidate_id' from interviews i where i.candidate_id=x.id) end as meeting, j.skills as wanted, r.candidate_id is not null as has_resume, ${CARD}
     from candidates x join jobs j on j.id = x.job_id join profiles p on p.user_id = x.user_id left join submitted_resumes r on r.candidate_id = x.id
     where x.company_id = $1 order by x.created_at desc limit 2000`,
    [company.id],
  );
  return rows.map((r) => {
    const said = r.stage !== "invited" && r.stage !== "declined";
    return {
      id: r.id, job_id: r.job_id, source: r.source, stage: r.stage, message: r.message, note: r.note, created_at: r.created_at, updated_at: r.updated_at,
      assessment:r.assessment, meeting: r.meeting, card: card(r, r.wanted), shared: said ? r.shared : null, has_resume: said && r.has_resume && !!r.shared.resume,
    };
  });
}

export async function moveCandidate(company: Company, id: string, stage: HireStage): Promise<void> {
  if (!MOVES.includes(stage)) throw new Refused("Choose a stage from the list.");
  await transaction(async q => {
  const changed = await q(
    `update candidates set stage = $3, updated_at = now(), answered_at = case when $3 = 'new' then answered_at else coalesce(answered_at, now()) end
     where id = $1 and company_id = $2 and stage not in ('invited', 'declined') returning id`,
    [uuid(id), company.id, stage],
  );
  if(!changed.length)return;
  if(!["new","shortlist","interview"].includes(stage))await q("delete from assessments where candidate_id=$1 and status='pending'",[id]);
  if(stage!=="interview") await q("delete from interviews where candidate_id=$1",[id]);
  });
}

export async function noteCandidate(company: Company, id: string, note: string): Promise<void> {
  await query("update candidates set note = $3 where id = $1 and company_id = $2", [uuid(id), company.id, block(note, 4000)]);
}

/** The resume of someone who applied to, or said yes to, this company. */
export async function resumeOf(company: Company, id: string): Promise<{ name: string; pdf: Buffer } | null> {
  const [row] = await query<{ name: string; pdf: Buffer }>(
    `select r.name, r.pdf from candidates x join submitted_resumes r on r.candidate_id = x.id
     where x.id = $1 and x.company_id = $2 and x.stage not in ('invited', 'declined') and x.shared->>'resume' <> ''`,
    [uuid(id), company.id],
  );
  return row ?? null;
}

/**
 * People who switched on "let employers find me", can work where this job is, and are not in its list yet. Best match first.
 * Only an approved company can look.
 */
export async function findPeople(company: Company, jobId: string, text = ""): Promise<{ people: PersonCard[]; total: number }> {
  if (company.status !== "approved") return { people: [], total: 0 };
  const [job] = await query<{ skills: string[]; roles: string[]; countries: string[]; level: string }>("select skills, roles, countries, level from jobs where id = $1 and company_id = $2", [jobId, company.id]);
  if (!job) return { people: [], total: 0 };
  const words = line(text, 80).toLowerCase().split(" ").filter(Boolean);
  const rows = await query<CardRow & { total: number }>(
    `select ${CARD}, (count(*) over ())::int as total,
       (select count(*) from unnest(p.skills) s where s = any($2::text[])) as same, (p.search->'roles' ?| $3::text[])::int as role_fits, (p.search->'levels' ? $5)::int as level_fits
     from profiles p
     where p.open_to_work and p.ready_at is not null and p.search->'workIn' ?| $4::text[]
       and (p.search->'roles' = '[]' or p.search->'roles' ?| $3::text[] or p.skills && $2::text[])
       and not exists (select 1 from unnest($6::text[]) w where strpos(lower(concat_ws(' ', p.facts->>'current_title', p.facts->>'city', array_to_string(p.skills, ' '))), w) = 0)
       and not exists (select 1 from candidates x where x.user_id = p.user_id and x.job_id = $1)
       and not exists (select 1 from company_people m where m.user_id = p.user_id and m.company_id = $7)
     order by same desc, role_fits desc, level_fits desc, p.updated_at desc limit 60`,
    [jobId, job.skills, job.roles, job.countries, job.level, words, company.id],
  );
  return { total: rows[0]?.total ?? 0, people: rows.map((r) => card(r, job.skills)) };
}

export async function invitesUsed(company: Company): Promise<number> {
  return (await query<{ n: number }>("select count(*)::int as n from candidates where company_id = $1 and source = 'invited' and created_at > now() - interval '30 days'", [company.id]))[0].n;
}

/** Asks one person about one open job. The person decides whether the company learns who they are. */
export async function invite(company: Company, jobId: string, person: string, message: string): Promise<void> {
  const text = block(message, 1000);
  if (text.length < 20) throw new Refused("Write a sentence or two about why you are asking them.");
  if (ASKS_MONEY.test(text)) throw new Refused("Leave out fees, deposits, WhatsApp and Telegram. If they say yes, you get their contact details.");
  await transaction(async (q) => {
    const [{ status }] = await q<{ status: string }>("select status from companies where id = $1 for update", [company.id]);
    if (status !== "approved") throw new Refused("You can invite people once your company is approved.");
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from candidates where company_id = $1 and source = 'invited' and created_at > now() - interval '30 days'", [company.id]);
    const { invites } = planOf(company);
    if (n >= invites) throw new Refused(`You have used all ${invites} invitations for these 30 days.`);
    const rows = await q(
      `insert into candidates (company_id, job_id, user_id, source, stage, message)
       select $1, j.id, p.user_id, 'invited', 'invited', $4 from jobs j, profiles p
       where j.id = $2 and j.company_id = $1 and j.live and j.closed_at is null and j.expires_at > now() and p.people_id = $3 and p.open_to_work
         and not exists (select 1 from candidates x where x.company_id = $1 and x.user_id = p.user_id and x.source = 'invited' and x.stage in ('invited', 'declined') and x.created_at > now() - interval '30 days')
       on conflict (job_id, user_id) do nothing returning 1`,
      [company.id, jobId, uuid(person), text],
    );
    if (rows.length === 0) throw new Refused("This person cannot be invited now. They may have switched off invitations, or you asked them in the last 30 days.");
  });
}

// ------------------------------------------------------------------ the owner of the site

export type Review = {
  companies: { id: string; name: string; website: string; city: string; country: string; about: string; status: string; same_domain: boolean; email: string; created_at: string; jobs: number }[];
  jobs: { id: string; title: string; company: string; held: string; description: string }[];
  reports: { id: string; job_id: string; title: string; company: string; company_id: string; reason: string; created_at: string }[];
};

export async function reviewQueue(): Promise<Review> {
  const [companies, jobs, reports] = await Promise.all([
    query<Review["companies"][number]>(
      `select c.id, c.name, c.website, c.city, c.country, c.about, c.status, c.same_domain, c.created_at, (select email from company_people p where p.company_id = c.id limit 1) as email,
         (select count(*)::int from jobs j where j.company_id = c.id) as jobs from companies c order by c.status = 'waiting' desc, c.created_at desc limit 200`,
    ),
    query<Review["jobs"][number]>("select j.id, j.title, j.company, j.held, j.description from jobs j join companies c on c.id = j.company_id where j.held <> '' and j.closed_at is null and c.status <> 'blocked' order by j.last_seen_at"),
    query<Review["reports"][number]>("select r.id, r.job_id, j.title, j.company, j.company_id, r.reason, r.created_at from reports r join jobs j on j.id = r.job_id where r.handled_at is null order by r.created_at"),
  ]);
  return { companies, jobs, reports };
}

/** Approving puts the company's posts online, except held ones. Blocking takes them all down. */
export async function decideCompany(id: string, status: "approved" | "blocked"): Promise<void> {
  await transaction(async (q) => {
    await q("update companies set status = $2, updated_at = now() where id = $1", [uuid(id), status]);
    await q("update jobs set live = $2 and held = '' where company_id = $1", [uuid(id), status === "approved"]);
  });
}
export async function decideJob(id: string, ok: boolean): Promise<void> {
  if (ok) await query("update jobs j set held = '', live = c.status = 'approved' from companies c where c.id = j.company_id and j.id = $1", [id]);
  else await query("update jobs set closed_at = now(), live = false, held = $2 where id = $1 and company_id is not null", [id, TAKEN_DOWN]);
}
export async function closeReport(id: string, takeDown: boolean): Promise<void> {
  const [r] = await query<{ job_id: string }>("update reports set handled_at = now() where id = $1 returning job_id", [Number(id) || 0]);
  if (r && takeDown) await decideJob(r.job_id, false);
}

