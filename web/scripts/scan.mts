// Fills the job list from your own computer: npx tsx --env-file=<env file> scripts/scan.mts
import pg from "pg";
import { scanJobs } from "../src/lib/scan";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
const started = Date.now();
const stats = await scanJobs(async (text, values) => (await pool.query(text, values)).rows);
console.log(JSON.stringify(stats), `${Math.round((Date.now() - started) / 1000)}s`);
await pool.end();
