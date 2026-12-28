import { createHash } from "node:crypto";
import { COMPANIES, jobId, rolling, readBoard, readWhole, toJob, type Raw, type ScannedJob } from "./boards";
import { RULES } from "./classify";

type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;

const COLUMNS = `id text, ats text, board text, ats_job_id text, company text, domain text, title text, location text, url text, apply_url text,
  description text, pay_min integer, pay_max integer, pay_currency text, countries text[], remote boolean, worldwide boolean, roles text[],
  level text, skills text[], posted_at timestamptz, expires_at timestamptz, content_hash text`;
const NAMES = COLUMNS.split(",").map((c) => c.trim().split(" ")[0]);
const CHANGING = NAMES.filter((n) => n !== "id");
const DETAILS_FOR = 200_000; // leaves room to finish inside the server's five minutes

const hash = (r: Raw) => createHash("sha256").update(`${RULES}${JSON.stringify(r)}`).digest("hex").slice(0, 24);

/** Reads every company's job board and updates the shared job list. Only new and changed jobs are worked through. */
export async function scanJobs(query: Query, companies = COMPANIES) {
  const started = Date.now();
  const [{ id }] = await query("insert into scans default values returning id");
  const stats = { boards_ok: 0, boards_failed: [] as string[], jobs_seen: 0, jobs_new: 0, jobs_closed: 0 };
  const queue = [...companies];

  const save = async (rows: (ScannedJob & { content_hash: string })[]) => {
    if (rows.length === 0) return;
    const saved = await query(
      `insert into jobs (${NAMES.join(", ")}) select ${NAMES.join(", ")} from jsonb_to_recordset($1::jsonb) as t(${COLUMNS})
       on conflict (id) do update set ${CHANGING.map((n) => `${n} = excluded.${n}`).join(", ")}, closed_at = null, last_seen_at = now()
       returning (xmax = 0) as is_new`,
      [JSON.stringify(rows)],
    );
    stats.jobs_new += saved.filter((r) => r.is_new).length;
  };

  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      let jobs: Raw[];
      try {
        jobs = await readBoard(c);
      } catch {
        stats.boards_failed.push(c.name);
        continue;
      }
      const known = new Map((await query("select id, content_hash from jobs where ats = $1 and board = $2 and closed_at is null", [c.ats, c.board])).map((r) => [r.id, r.content_hash]));
      const changed = jobs.map((r) => ({ r, content_hash: hash(r) })).filter(({ r, content_hash }) => known.get(jobId(c, r)) !== content_hash);
      for (let i = 0; i < changed.length; i += 50) {
        const rows = await Promise.all(changed.slice(i, i + 50).map(async ({ r, content_hash }) => {
          // a job whose text could not be read, or not in time, is picked up by the next scan
          if (r.more && Date.now() - started > DETAILS_FOR) return null;
          const whole = await readWhole(c, r).catch(() => null);
          return whole && { ...toJob(c, whole), content_hash };
        }));
        await save(rows.filter((r) => r !== null));
      }
      const closed = rolling(c.ats)?await query("update jobs set closed_at=now() where ats=$1 and board=$2 and closed_at is null and expires_at<=now() returning 1",[c.ats,c.board]):await query(
        "update jobs set closed_at = now() where ats = $1 and board = $2 and closed_at is null and not (id = any($3)) returning 1",
        [c.ats, c.board, jobs.map((r) => jobId(c, r))],
      );
      stats.jobs_closed += closed.length;
      stats.jobs_seen += jobs.length;
      stats.boards_ok += 1;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  // people keep their own copy of what they applied to, so old closed posts can go; posts made on Ascend stay with their employer
  await query("delete from jobs where closed_at < now() - interval '60 days' and company_id is null");
  await query("update scans set finished_at = now(), boards_ok = $2, boards_failed = $3, jobs_seen = $4, jobs_new = $5, jobs_closed = $6 where id = $1", [
    id, stats.boards_ok, stats.boards_failed, stats.jobs_seen, stats.jobs_new, stats.jobs_closed,
  ]);
  return stats;
}
