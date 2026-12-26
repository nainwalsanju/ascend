import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { importHistory, planHistory } from "../scripts/import-desktop-history.mjs";

function desktopFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    create table jobs (id text primary key, title text, company text, url text, source text, ats_board text, ats_job_id text);
    create table applications (job_id text primary key, status text, notes text, updated_at text);
    create table apply_queue (job_id text primary key, ats text, board text, ats_job_id text, submitted_at text);
    insert into jobs values ('first', 'Engineer', 'Example', 'https://example.com/jobs/1', 'lever', 'example', 'job-1');
    insert into applications values ('first', 'INTERVIEWING', 'Note from user@example.com', '2026-12-20 12:00:00');
    insert into apply_queue values ('first', 'lever', 'example', 'job-1', '2026-12-19 12:00:00');
  `);
  return db;
}

it("maps desktop history and preserves the recorded submission time", () => {
  const db = desktopFixture();
  try {
    expect(planHistory(db)).toMatchObject({
      rows: [{
        id: "lever:example:job-1",
        stage: "interview",
        domain: "example.com",
        note: "Note from [email removed]",
        updatedAt: "2026-12-20T12:00:00.000Z",
        appliedAt: "2026-12-19T12:00:00.000Z",
      }],
      invalid: 0,
      duplicateIds: 0,
    });
  } finally {
    db.close();
  }
});

it("flags unknown stages and colliding board IDs for review", () => {
  const db = desktopFixture();
  try {
    db.exec(`
      insert into jobs select 'duplicate', title, company, url, source, ats_board, ats_job_id from jobs;
      insert into applications values ('duplicate', 'APPLIED', '', '2026-12-20 12:00:00');
      insert into applications values ('unknown', 'UNMAPPED', '', '2026-12-20 12:00:00');
    `);
    expect(planHistory(db)).toEqual({ rows: [], invalid: 1, duplicateIds: 1 });
  } finally {
    db.close();
  }
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("desktop history import into test Postgres", () => {
  it("accepts only an owner and preserves existing account data on replay", async () => {
    const owner = `test-owner-${randomUUID()}`;
    const other = `test-other-${randomUUID()}`;
    const db = desktopFixture();
    const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    try {
      const plan = planHistory(db);
      await client.query("insert into profiles (user_id, is_owner) values ($1, true), ($2, false)", [owner, other]);
      await expect(importHistory(client, other, plan)).rejects.toThrow("OWNER_REQUIRED");
      expect(await importHistory(client, owner, plan)).toEqual({ imported: 1, existing: 0 });
      await client.query("update applications set note = 'Changed online' where user_id = $1", [owner]);
      expect(await importHistory(client, owner, plan)).toEqual({ imported: 0, existing: 1 });
      const { rows } = await client.query("select user_id, note from applications where user_id in ($1, $2)", [owner, other]);
      expect(rows).toEqual([{ user_id: owner, note: "Changed online" }]);
    } finally {
      await client.query("delete from profiles where user_id in ($1, $2)", [owner, other]);
      await client.end();
      db.close();
    }
  });
});
