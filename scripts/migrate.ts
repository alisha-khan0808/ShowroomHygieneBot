/**
 * Apply SQL migrations in supabase/migrations (lexical order) that have not been applied yet.
 * Usage: DATABASE_URL=... npm run db:migrate
 * Rollback: migrations are forward-only; see docs/RUNBOOK.md ("Rollback") for the restore procedure.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { pgConnection } from "../src/lib/db";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const dir = path.resolve("supabase/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const client = new Client(pgConnection(url));
  await client.connect();
  try {
    await client.query(`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await client.query<{ version: string }>(`select version from schema_migrations`)).rows.map((r) => r.version));
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = readFileSync(path.join(dir, f), "utf8");
      console.log(`applying ${f}`);
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query(`insert into schema_migrations (version) values ($1)`, [f]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw e;
      }
    }
    console.log("migrations up to date");
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
