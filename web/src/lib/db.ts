import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";

// timestamps travel to the browser as text, so keep them as text from the start
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());

let pool: pg.Pool | undefined;

function getPool(): pg.Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    // Neon's address says "require"; "verify-full" also checks the certificate, which pg wants spelled out
    const url = process.env.DATABASE_URL.replace("sslmode=require", "sslmode=verify-full");
    pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5000 });
    attachDatabasePool(pool); // lets Vercel close idle connections before it pauses the server
  }
  return pool;
}

export async function query<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  return (await getPool().query<T>(text, values)).rows;
}

export async function transaction<T>(run: (q: typeof query) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await run(async (text, values = []) => (await client.query(text, values)).rows as never);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
