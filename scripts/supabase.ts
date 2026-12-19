/**
 * Supabase connection helper. Reads settings from .env.supabase (see npm scripts).
 *   npm run supabase:check   read-only: database connection, applied migrations, storage bucket
 *   npm run supabase:init    creates the private evidence bucket if missing, then runs migrations (npm script)
 *   npm run golive:scheduler     every-minute call from Supabase (pg_cron + pg_net) to {APP_URL}/api/internal/jobs;
 *                                the CRON_SECRET is kept in Supabase Vault. Reads .env.vercel.
 *   npm run golive:scheduler-off removes that schedule
 * Secrets are never printed.
 */
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { pgConnection } from "../src/lib/db";
import { MAX_UPLOAD_BYTES } from "../src/domain/image";

const mode = process.argv[2] ?? "check";

function need(name: string): string {
  const v = (process.env[name] ?? "").trim();
  if (!v || v.includes("[YOUR-PASSWORD]") || v.startsWith("paste-")) {
    throw new Error(`${name} is not filled in yet. Open the settings file (.env.supabase, or .env.vercel for golive commands) and paste it in.`);
  }
  return v;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    throw new Error("DATABASE_URL is not a valid URL. Copy it again from Supabase (Connect -> Session pooler).");
  }
}

async function checkDatabase(): Promise<boolean> {
  const url = need("DATABASE_URL");
  console.log(`Database: connecting to ${hostOf(url)} …`);
  const client = new Client({ ...pgConnection(url), connectionTimeoutMillis: 15_000 });
  try {
    await client.connect();
    const v = await client.query<{ v: string }>(`select split_part(version(), ' ', 2) v`);
    console.log(`  ✓ connected (Postgres ${v.rows[0].v})${process.env.DATABASE_SSL_CA ? ", certificate verified" : ", encrypted"}`);
    const t = await client.query<{ n: number }>(`select count(*)::int n from information_schema.tables where table_schema = 'public' and table_name = 'schema_migrations'`);
    if (!t.rows[0].n) {
      console.log("  • no tables yet (run: npm run supabase:init)");
      return true;
    }
    const m = await client.query<{ version: string }>(`select version from schema_migrations order by version`);
    console.log(`  ✓ migrations applied: ${m.rows.map((r) => r.version).join(", ") || "none"}`);
    // Supabase's public API roles must see nothing: every table has row-level security and no grants to anon/authenticated.
    const sec = await client.query<{ n: number; rls: number; grants: number }>(
      `select count(*)::int n, count(*) filter (where c.relrowsecurity)::int rls,
              (select count(*)::int from information_schema.role_table_grants g
               where g.table_schema = 'public' and g.grantee in ('anon','authenticated')) grants
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`,
    );
    const { n, rls, grants } = sec.rows[0];
    if (rls === n && grants === 0) console.log(`  ✓ ${n} tables, all locked to the server (row-level security on, no public API access)`);
    else console.log(`  ✗ ${n} tables, ${rls} with row-level security, ${grants} public API grant(s). Re-run npm run supabase:init.`);
    const b = await client.query<{ n: number }>(`select count(*)::int n from branches`).catch(() => ({ rows: [{ n: -1 }] }));
    if (b.rows[0].n >= 0) console.log(`  • branches: ${b.rows[0].n}${b.rows[0].n ? "" : " (load your business data with npm run golive:data)"}`);
    return true;
  } catch (e) {
    const msg = (e as Error).message;
    console.log(`  ✗ ${msg}`);
    if (/password authentication failed/i.test(msg)) console.log("    The database password in DATABASE_URL is wrong. Reset it in Supabase: Database -> Settings -> Reset password.");
    else if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ETIMEDOUT|timeout/i.test(msg)) console.log("    Can't reach the host. Use the *Session pooler* string from Supabase (Connect button); the direct one needs IPv6.");
    else if (/Tenant or user not found/i.test(msg)) console.log("    The user name must be postgres.<project-ref> for the pooler. Copy the string again from the Connect button.");
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function checkStorage(create: boolean): Promise<boolean> {
  const url = need("SUPABASE_URL");
  const key = need("SUPABASE_SERVICE_ROLE_KEY");
  const bucket = process.env.EVIDENCE_BUCKET || "evidence";
  console.log(`Storage: ${new URL(url).host}, bucket "${bucket}" …`);
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await sb.storage.getBucket(bucket);
  if (data) {
    if (data.public) {
      console.log(`  ✗ bucket "${bucket}" is PUBLIC. Photos must be private: in Supabase Storage, edit the bucket and turn off "Public bucket".`);
      return false;
    }
    console.log(`  ✓ private bucket "${bucket}" exists`);
    return true;
  }
  if (error && !/not found/i.test(error.message)) {
    console.log(`  ✗ ${error.message}`);
    if (/invalid|jwt|signature|unauthori/i.test(error.message)) console.log("    The service key looks wrong. Copy the service_role (secret) key from Project Settings -> API Keys.");
    return false;
  }
  if (!create) {
    console.log(`  • bucket "${bucket}" does not exist yet (run: npm run supabase:init)`);
    return true;
  }
  const res = await sb.storage.createBucket(bucket, { public: false, fileSizeLimit: MAX_UPLOAD_BYTES, allowedMimeTypes: ["image/jpeg"] });
  if (res.error) {
    console.log(`  ✗ could not create bucket: ${res.error.message}`);
    return false;
  }
  console.log(`  ✓ created private bucket "${bucket}" (JPEG only, max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`);
  return true;
}

const JOB = "hygiene-bot-every-minute";
const VAULT_NAME = "hygiene_bot_cron_secret";

async function scheduler(on: boolean): Promise<void> {
  const client = new Client({ ...pgConnection(need("DATABASE_URL")), connectionTimeoutMillis: 15_000 });
  await client.connect();
  try {
    if (!on) {
      const r = await client.query(`select cron.unschedule(jobid) from cron.job where jobname = $1`, [JOB]).catch(() => ({ rowCount: 0 }));
      console.log(r.rowCount ? `✓ schedule "${JOB}" removed` : "• no schedule to remove");
      return;
    }
    const appUrl = need("APP_URL").replace(/\/$/, "");
    if (!/^https:\/\//.test(appUrl)) throw new Error("APP_URL must be your https:// Vercel address");
    const secret = need("CRON_SECRET");
    // Reachability first: the endpoint must exist and accept the secret.
    const probe = await fetch(`${appUrl}/api/internal/jobs`, { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: '{"mode":"drain"}' });
    if (probe.status === 401) throw new Error("The deployed app rejected CRON_SECRET. Make sure Vercel has the same value as .env.vercel, then redeploy.");
    if (!probe.ok) throw new Error(`The deployed app answered ${probe.status} at /api/internal/jobs. Check the deployment first.`);
    console.log(`✓ ${appUrl}/api/internal/jobs answers`);

    await client.query(`create extension if not exists pg_cron`);
    await client.query(`create extension if not exists pg_net`);
    const existing = await client.query<{ id: string }>(`select id from vault.secrets where name = $1`, [VAULT_NAME]);
    if (existing.rows[0]) await client.query(`select vault.update_secret($1, $2)`, [existing.rows[0].id, secret]);
    else await client.query(`select vault.create_secret($1, $2, 'Bearer secret for the hygiene bot scheduler')`, [secret, VAULT_NAME]);
    console.log("✓ scheduler secret stored in Supabase Vault");

    const url = `${appUrl}/api/internal/jobs`.replace(/'/g, "''");
    const command = `select net.http_post(
      url := '${url}',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
                 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = '${VAULT_NAME}')),
      body := '{"mode":"tick"}'::jsonb,
      timeout_milliseconds := 55000)`;
    await client.query(`select cron.schedule($1, '* * * * *', $2)`, [JOB, command]);
    console.log(`✓ Supabase now calls the bot every minute (job "${JOB}")`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function main() {
  if (mode === "scheduler" || mode === "scheduler-off") return scheduler(mode === "scheduler");
  if (!["check", "init"].includes(mode)) throw new Error("usage: tsx scripts/supabase.ts check|init|scheduler|scheduler-off");
  const db = await checkDatabase();
  const st = await checkStorage(mode === "init");
  if (!db || !st) process.exit(1);
  if (mode === "init") console.log("Next: database tables are created by the migration step that runs after this.");
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
