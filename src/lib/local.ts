import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DateTime } from "luxon";
import { PGlite, types } from "@electric-sql/pglite";
import { applySetup, type SetupConfig } from "@/domain/setup";
import { PgliteDb } from "./pgliteDb";
import { log } from "./log";

/**
 * Local mode (LOCAL_MODE=1) for running the bot on a laptop without Supabase or Meta:
 * an embedded Postgres in .data/pglite, migrated and seeded on first start.
 */
export const LOCAL_DIR = path.resolve(process.cwd(), ".data");

export const DEMO_OWNER = "919000000001";
export const DEMO_EMPLOYEES = [
  { name: "Ravi", waId: "919800000001", branch: "Baner", language: "en" },
  { name: "Asha", waId: "919800000002", branch: "Wakad", language: "hinglish" },
] as const;

function demoSetup(now: Date): SetupConfig {
  const file = path.resolve(process.cwd(), "setup.local.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as SetupConfig;
  // A task due within the hour so there is always something to try, plus the usual daily checklist.
  const soon = DateTime.fromJSDate(now, { zone: "Asia/Kolkata" }).plus({ minutes: 60 });
  const soonDue = soon.day === DateTime.fromJSDate(now, { zone: "Asia/Kolkata" }).day ? soon.toFormat("HH:mm") : "23:59";
  return {
    business: { name: "Demo Motors", timezone: "Asia/Kolkata", reportTime: "20:30" },
    owner: { name: "Owner", waId: DEMO_OWNER, language: "en" },
    branches: [
      { name: "Baner", address: "Baner Road, Pune", lat: 18.559, lng: 73.7868, radiusM: 100 },
      { name: "Wakad", address: "Wakad, Pune", lat: 18.599, lng: 73.76, radiusM: 100 },
    ],
    tasks: [
      {
        title: "Demo floor check",
        area: "the floor in front of you",
        criteria: ["A floor area is visible", "No obvious litter or spills"],
        branches: "all",
        schedule: { kind: "once", onceDate: DateTime.fromJSDate(now, { zone: "Asia/Kolkata" }).toISODate()!, due: [soonDue] },
      },
      {
        title: "Entrance cleaning",
        area: "showroom entrance and doormat",
        criteria: ["Entrance floor and doormat are visible", "No litter, mud or spills at the entrance"],
        branches: "all",
        schedule: { kind: "daily", due: ["10:00"] },
      },
      {
        title: "Floor cleaning",
        area: "showroom floor",
        criteria: ["A wide view of the showroom floor is visible", "No litter, dust patches, stains or spills"],
        branches: "all",
        schedule: { kind: "daily", due: ["10:30", "14:00", "18:00"] },
      },
    ],
  };
}

async function migrate(pg: PGlite): Promise<void> {
  await pg.exec(`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await pg.query<{ version: string }>(`select version from schema_migrations`)).rows.map((r) => r.version));
  const dir = path.resolve(process.cwd(), "supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    await pg.exec(readFileSync(path.join(dir, f), "utf8"));
    await pg.query(`insert into schema_migrations (version) values ($1)`, [f]);
    log.info("local migration applied", { file: f });
  }
  // Simulator transcript (local mode only; never part of the real schema).
  await pg.exec(`create table if not exists dev_inbound (id bigint generated always as identity primary key, wa_id text not null, text text not null, at timestamptz not null default now())`);
}

async function seed(db: PgliteDb): Promise<void> {
  const has = await db.query(`select 1 from business_settings`);
  if (has.rowCount) return;
  const now = new Date();
  await db.tx(async (q) => {
    await applySetup(q, demoSetup(now), now);
    const branches = (await q.query<{ id: string; name: string }>(`select id, name from branches`)).rows;
    for (const e of DEMO_EMPLOYEES) {
      const b = branches.find((x) => x.name === e.branch);
      if (!b) continue;
      const u = await q.query<{ id: string }>(
        `insert into users (wa_id, name, role, language, status, notice_version, notice_accepted_at, messaging_opt_in_at, last_inbound_at, created_at, updated_at)
         values ($1,$2,'employee',$3,'active','2026-12-v1',$4,$4,$4,$4,$4) on conflict (wa_id) do nothing returning id`,
        [e.waId, e.name, e.language, now],
      );
      if (u.rows[0]) {
        await q.query(`insert into memberships (user_id, branch_id, status, source, effective_from, created_at) values ($1,$2,'active','setup',$3,$3)`, [u.rows[0].id, b.id, now]);
      }
    }
    // Everyone is "inside the 24 h window" so the simulator never needs templates.
    await q.query(`update users set last_inbound_at = $1`, [now]);
  });
  log.info("local demo data created");
}

export function openLocalDb(): PgliteDb {
  return new PgliteDb(
    (async () => {
      mkdirSync(LOCAL_DIR, { recursive: true });
      const pg = new PGlite(path.join(LOCAL_DIR, "pglite"), { parsers: { [types.DATE]: (v: string) => v } });
      await pg.waitReady;
      await migrate(pg);
      const db = new PgliteDb(pg);
      await seed(db);
      return pg;
    })(),
  );
}
