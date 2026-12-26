import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { Stage } from "../src/lib/types";

const stages: ReadonlyMap<string, Stage> = new Map([
  ["IDENTIFIED", "saved"],
  ["TAILORED", "saved"],
  ["OUTREACH_SENT", "saved"],
  ["APPLIED", "applied"],
  ["INTERVIEWING", "interview"],
  ["OFFER", "offer"],
  ["REJECTED", "closed"],
]);
const supportedBoards = new Set(["ashby", "greenhouse", "lever", "smartrecruiters"]);
const emailAddress = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu;

type SourceRow = {
  job_id: string;
  status: string;
  notes: string | null;
  updated_at: string | null;
  title: string | null;
  company: string | null;
  url: string | null;
  ats: string | null;
  board: string | null;
  external_id: string | null;
  submitted_at: string | null;
};

type HistoryRow = {
  id: string;
  stage: Stage;
  company: string;
  domain: string;
  title: string;
  url: string;
  note: string;
  updatedAt: string;
  appliedAt: string | null;
};

function sqliteTime(value: string | null): string | null {
  if (!value) return null;
  const zoned = value.replace(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/,
    "$1T$2Z",
  );
  const time = new Date(zoned);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

function historyRow(row: SourceRow): HistoryRow | null {
  const stage = stages.get(row.status);
  const updatedAt = sqliteTime(row.updated_at);
  if (!stage || !updatedAt || !row.company?.trim() || !row.title?.trim() || !row.url) return null;
  const url = URL.parse(row.url);
  if (!url || url.protocol !== "https:" || url.username || url.password) return null;
  try {
    if (decodeURIComponent(url.href).match(emailAddress)) return null;
  } catch {
    return null;
  }
  url.hash = "";
  const ats = row.ats?.toLowerCase() ?? "";
  const board = row.board?.toLowerCase() ?? "";
  const externalId = row.external_id ?? "";
  const id = supportedBoards.has(ats) && /^[\w.-]+$/.test(board) && /^[\w.-]+$/.test(externalId)
    ? `${ats}:${board}:${externalId}`
    : `desktop:${createHash("sha256").update(row.job_id).digest("hex")}`;
  return {
    id, stage, updatedAt,
    appliedAt: sqliteTime(row.submitted_at),
    company: row.company.trim().replace(emailAddress, "[email removed]"),
    title: row.title.trim().replace(emailAddress, "[email removed]"),
    domain: url.hostname,
    url: url.href,
    note: (row.notes ?? "").replace(emailAddress, "[email removed]"),
  };
}

/** Reads a consistent copy. The caller opens desktop databases read-only. */
export function planHistory(db: DatabaseSync) {
  const source = db.prepare(`
    select a.job_id, a.status, a.notes, a.updated_at, j.title, j.company, j.url,
      coalesce(q.ats, j.source) as ats, coalesce(q.board, j.ats_board) as board,
      coalesce(q.ats_job_id, j.ats_job_id) as external_id, q.submitted_at
    from applications a left join jobs j on a.job_id = j.id
    left join apply_queue q on a.job_id = q.job_id
    order by a.job_id
  `).all() as SourceRow[];
  const byId = new Map<string, HistoryRow | null>();
  let invalid = 0;
  let duplicateIds = 0;
  for (const row of source) {
    const mapped = historyRow(row);
    if (!mapped) {
      invalid++;
    } else if (byId.has(mapped.id)) {
      if (byId.get(mapped.id) !== null) duplicateIds++;
      byId.set(mapped.id, null);
    } else {
      byId.set(mapped.id, mapped);
    }
  }
  const rows = [...byId.values()].filter((row) => row !== null);
  return { rows, invalid, duplicateIds };
}

export async function importHistory(client: pg.Client, ownerId: string, plan: ReturnType<typeof planHistory>) {
  if (plan.invalid || plan.duplicateIds) throw new Error("HISTORY_NEEDS_REVIEW");
  await client.query("begin");
  try {
    const owner = await client.query<{ user_id: string }>(
      "select user_id from profiles where user_id = $1 and is_owner for update",
      [ownerId],
    );
    if (owner.rowCount !== 1) throw new Error("OWNER_REQUIRED");
    let imported = 0;
    for (const row of plan.rows) {
      const result = await client.query(`
        insert into applications (user_id, job_id, stage, company, domain, title, url, note, applied_at, created_at, updated_at)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, coalesce($9::timestamptz, $10::timestamptz), $10::timestamptz)
        on conflict (user_id, job_id) do nothing
      `, [ownerId, row.id, row.stage, row.company, row.domain, row.title, row.url, row.note, row.appliedAt, row.updatedAt]);
      imported += result.rowCount ?? 0;
    }
    await client.query("commit");
    return { imported, existing: plan.rows.length - imported };
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function main([snapshot, apply, ownerId, ...extra]: string[]) {
  if (!snapshot || extra.length || (apply !== undefined && (apply !== "--apply" || !ownerId))) {
    console.error("Usage: import-desktop-history.mts <read-only-snapshot.db> [--apply <verified-owner-id>]");
    process.exitCode = 1;
    return;
  }

  const db = new DatabaseSync(snapshot, { readOnly: true });
  const plan = (() => {
    try { return planHistory(db); } finally { db.close(); }
  })();
  console.log(JSON.stringify({ ready: plan.rows.length, invalid: plan.invalid, duplicateIds: plan.duplicateIds }));
  if (plan.invalid || plan.duplicateIds) {
    process.exitCode = 1;
    return;
  }
  if (!apply) return;

  const connection = URL.parse(process.env.DATABASE_URL ?? "");
  if (!connection || !["postgres:", "postgresql:"].includes(connection.protocol) || !connection.hostname.endsWith(".neon.tech")) {
    throw new Error("NEON_CONNECTION_REQUIRED");
  }
  connection.searchParams.set("sslmode", "verify-full");
  const client = new pg.Client({
    connectionString: connection.toString(),
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
  });
  await client.connect();
  try {
    console.log(JSON.stringify(await importHistory(client, ownerId, plan)));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    const reason = error instanceof Error && ["NEON_CONNECTION_REQUIRED", "OWNER_REQUIRED", "HISTORY_NEEDS_REVIEW"].includes(error.message)
      ? error.message : code ?? "IMPORT_FAILED";
    console.error(reason);
    process.exitCode = 1;
  }
}
