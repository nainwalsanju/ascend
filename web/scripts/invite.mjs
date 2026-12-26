// Makes a one-time link that opens a new account with its profile already filled in. Valid for 7 days.
//   node --env-file=<env file> scripts/invite.mjs <profile.json> [--owner]
// profile.json: { "facts": {}, "search": {}, "skills": [] }, as in src/lib/types.ts. Keep that file out of git.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const [file, flag] = process.argv.slice(2);
const { facts = {}, search = {}, skills = [] } = JSON.parse(readFileSync(file, "utf8"));
const token = randomBytes(24).toString("base64url");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query("insert into invites (token_hash, facts, search, skills, is_owner, expires_at) values ($1, $2, $3, $4, $5, now() + interval '7 days')", [
  createHash("sha256").update(token).digest("hex"), JSON.stringify(facts), JSON.stringify(search), skills, flag === "--owner",
]);
await db.end();
console.log(`${process.env.SITE_URL ?? "https://ascendjobs.vercel.app"}/invite/${token}`);
