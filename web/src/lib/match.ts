import "server-only";
import { query } from "./db";
import type { JobDetail, JobRow, Search } from "./types";

export const PAGE = 25;

const LISTED = "coalesce(j.posted_at, j.first_seen_at)";
const ROW = `j.id, j.company, j.domain, j.title, j.location, j.pay_min, j.pay_max, j.pay_currency, j.remote, j.worldwide, j.level, j.roles, ${LISTED} as listed_at`;
const MATCHED = "(select count(*)::int from unnest(j.skills) s where s = any($1::text[]))";

export type Filters = { text?: string; days?: number; offset?: number; hide?: string[] };

/**
 * Open jobs this person can take, best match first. A job counts when it is in a country where they can already work,
 * or when it is remote and names no country. Ranking is skills in common, then a title that names the
 * kind of work they picked, then freshness, with one company's many
 * posts spread out so it cannot fill the page.
 */
export async function findJobs(search: Search, skills: string[], f: Filters = {}): Promise<{ jobs: JobRow[]; total: number }> {
  // "Software Engineer" on its own fits anyone who writes product code
  const roles = search.roles.some((r) => r === "backend" || r === "fullstack" || r === "frontend") ? [...search.roles, "other"] : search.roles;
  const rows = await query<JobRow & { total: number }>(
    `with fit as (
       select ${ROW}, ${MATCHED} as matched, cardinality(j.skills) as asked
       from jobs j
       where j.closed_at is null
         and (j.countries && $2::text[] or (j.remote and j.countries = '{}'))
         and (not $3 or j.remote)
         and ($4::text[] = '{}' or j.roles && $4::text[])
         and ($5::text[] = '{}' or j.level = any($5::text[]))
         and ($6 = '' or strpos(lower(j.title || ' ' || j.company || ' ' || j.location), $6) > 0)
         and ($7::int is null or ${LISTED} > now() - make_interval(days => $7))
         and not (j.id = any($8::text[]))
     ), scored as (
       select *, (matched + 0.5) / (greatest(asked, 5) + 1.0)
         + case when roles && $10::text[] then 0.25 else 0 end
         + 0.15 * greatest(0, 1 - extract(epoch from now() - listed_at) / (86400 * 45)) as score
       from fit
     ), spread as (
       select *, score - 0.04 * (row_number() over (partition by company order by score desc, id) - 1) as final from scored
     )
     select id, company, domain, title, location, pay_min, pay_max, pay_currency, remote, worldwide, level, roles, listed_at, matched, asked,
       (count(*) over ())::int as total
     from spread order by final desc, listed_at desc, id limit ${PAGE} offset $9`,
    [skills, search.workIn, search.remoteOnly, roles, search.levels, (f.text ?? "").trim().toLowerCase().slice(0, 80), f.days ?? null, f.hide ?? [], Math.max(0, f.offset ?? 0), search.roles],
  );
  return { total: rows[0]?.total ?? 0, jobs: rows.map((row) => { const job: JobRow & { total?: number } = { ...row }; delete job.total; return job; }) };
}

export async function getJob(id: string, skills: string[]): Promise<JobDetail | null> {
  const rows = await query<JobDetail>(
    `select ${ROW}, ${MATCHED} as matched, cardinality(j.skills) as asked, j.skills, j.description, j.url, j.apply_url, j.ats, j.closed_at is not null as closed
     from jobs j where j.id = $2`,
    [skills, id],
  );
  return rows[0] ?? null;
}

export async function countOpenJobs(): Promise<{ jobs: number; companies: number; scanned_at: string | null }> {
  const [row] = await query<{ jobs: number; companies: number; scanned_at: string | null }>(
    `select count(*)::int as jobs, count(distinct company)::int as companies,
       (select max(finished_at) from scans) as scanned_at from jobs where closed_at is null`,
  );
  return row;
}
