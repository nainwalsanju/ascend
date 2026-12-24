import { createHash } from "node:crypto";
import { COMPANIES, readBoard, type ScannedJob } from "./boards";

type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;

const COLUMNS = `id text, ats text, board text, ats_job_id text, company text, domain text, title text, location text, url text, apply_url text,
  description text, pay_min integer, pay_max integer, pay_currency text, countries text[], remote boolean, worldwide boolean, roles text[],
  level text, skills text[], posted_at timestamptz, content_hash text`;
const NAMES = COLUMNS.split(",").map((c) => c.trim().split(" ")[0]);
const CHANGING = NAMES.filter((n) => n !== "id");

const hash = (j: ScannedJob) => createHash("sha256").update(JSON.stringify(j)).digest("hex").slice(0, 24);

/** Reads every company's job board and updates the shared job list. Unchanged jobs are not rewritten. */
export async function scanJobs(query: Query, companies = COMPANIES) {
  const [{ id }] = await query("insert into scans default values returning id");
  const stats = { boards_ok: 0, boards_failed: [] as string[], jobs_seen: 0, jobs_new: 0, jobs_closed: 0 };
  const queue = [...companies];

  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      let jobs: ScannedJob[];
      try {
        jobs = await readBoard(c);
      } catch {
        stats.boards_failed.push(c.name);
        continue;
      }
      for (let i = 0; i < jobs.length; i += 100) {
        const rows = jobs.slice(i, i + 100).map((j) => ({ ...j, content_hash: hash(j) }));
        const saved = await query(
          `insert into jobs (${NAMES.join(", ")}) select ${NAMES.join(", ")} from jsonb_to_recordset($1::jsonb) as t(${COLUMNS})
           on conflict (id) do update set ${CHANGING.map((n) => `${n} = excluded.${n}`).join(", ")}, closed_at = null, last_seen_at = now()
           where jobs.content_hash <> excluded.content_hash or jobs.closed_at is not null
           returning (xmax = 0) as is_new`,
          [JSON.stringify(rows)],
        );
        stats.jobs_new += saved.filter((r) => r.is_new).length;
      }
      const closed = await query(
        "update jobs set closed_at = now() where ats = $1 and board = $2 and closed_at is null and not (id = any($3)) returning 1",
        [c.ats, c.board, jobs.map((j) => j.id)],
      );
      stats.jobs_closed += closed.length;
      stats.jobs_seen += jobs.length;
      stats.boards_ok += 1;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  // people keep their own copy of what they applied to, so old closed posts can go
  await query("delete from jobs where closed_at < now() - interval '60 days'");
  await query("update scans set finished_at = now(), boards_ok = $2, boards_failed = $3, jobs_seen = $4, jobs_new = $5, jobs_closed = $6 where id = $1", [
    id, stats.boards_ok, stats.boards_failed, stats.jobs_seen, stats.jobs_new, stats.jobs_closed,
  ]);
  return stats;
}
