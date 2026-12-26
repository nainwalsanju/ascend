// Applies db/schema.sql. Uses the direct connection when there is one, as Neon advises for schema changes.
import { readFileSync } from "node:fs";
import pg from "pg";
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL first.");
const db = new pg.Client({ connectionString: url });
await db.connect();
await db.query("begin");
await db.query(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
await db.query("commit");
const { rows } = await db.query("select table_name from information_schema.tables where table_schema = 'public' order by 1");
console.log("tables:", rows.map((r) => r.table_name).join(", "));
await db.end();
