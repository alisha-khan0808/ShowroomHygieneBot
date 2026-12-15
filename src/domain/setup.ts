import type { Queryable } from "@/lib/db";
import { audit } from "./audit";
import { createBranch } from "./branches";
import { generateOccurrences } from "./scheduling";
import { createTask, defaultRelease, type NewSchedule } from "./tasks";
import { normalizeWa } from "./users";

/**
 * Restricted setup (PRD §2, §4.1): Zyvilo seeds the verified owner, branches and initial schedules.
 * There is no public owner sign-up; this is the only way to create an owner.
 */
export interface SetupConfig {
  business: { name: string; timezone?: string; reportTime?: string; noticeVersion?: string; historyMonths?: number };
  owner: { name: string; waId: string; language?: "en" | "hi" | "hinglish" | "mr" };
  branches: {
    name: string;
    address?: string;
    lat: number;
    lng: number;
    radiusM?: number;
    maxAccuracyM?: number;
    openingDays?: number[];
    holidays?: string[];
  }[];
  tasks?: {
    title: string;
    area: string;
    instructions?: string;
    criteria: string[];
    branches: string[] | "all";
    schedule: Omit<NewSchedule, "slots"> & { slots?: { release?: string; due: string }[]; due?: string[] };
  }[];
}

export interface SetupResult {
  ownerId: string;
  branches: { id: string; name: string; code: string }[];
  tasks: number;
}

export async function applySetup(q: Queryable, cfg: SetupConfig, now: Date): Promise<SetupResult> {
  const tz = cfg.business.timezone ?? "Asia/Kolkata";
  const noticeVersion = cfg.business.noticeVersion ?? "2026-12-v1";
  await q.query(
    `insert into business_settings (id, name, timezone, report_time, notice_version, history_months, created_at, updated_at)
     values (1,$1,$2,$3,$4,$5,$6,$6)
     on conflict (id) do update set name = excluded.name, timezone = excluded.timezone, report_time = excluded.report_time,
       notice_version = excluded.notice_version, history_months = excluded.history_months, updated_at = excluded.updated_at`,
    [cfg.business.name, tz, cfg.business.reportTime ?? "20:30", noticeVersion, cfg.business.historyMonths ?? 12, now],
  );
  const owner = await q.query<{ id: string }>(
    `insert into users (wa_id, name, role, language, status, notice_version, notice_accepted_at, messaging_opt_in_at, created_at, updated_at)
     values ($1,$2,'owner',$3,'active',$4,$5,$5,$5,$5)
     on conflict (wa_id) do update set name = excluded.name, role = 'owner', status = 'active', updated_at = excluded.updated_at
     returning id`,
    [normalizeWa(cfg.owner.waId), cfg.owner.name, cfg.owner.language ?? "en", noticeVersion, now],
  );
  const ownerId = owner.rows[0].id;
  await audit(q, { actor: null, action: "setup.owner", entity: "user", entityId: ownerId }, now);

  const branches: SetupResult["branches"] = [];
  for (const b of cfg.branches) {
    const exists = await q.query<{ id: string }>(`select id from branches where lower(name) = lower($1)`, [b.name]);
    if (exists.rows[0]) continue;
    const { branch, code } = await createBranch(
      q,
      { name: b.name, address: b.address ?? null, lat: b.lat, lng: b.lng, radiusM: b.radiusM, maxAccuracyM: b.maxAccuracyM, openingDays: b.openingDays, holidays: b.holidays },
      null,
      now,
    );
    branches.push({ id: branch.id, name: branch.name, code });
  }

  let tasks = 0;
  const all = (await q.query<{ id: string; name: string }>(`select id, name from branches where active`)).rows;
  for (const t of cfg.tasks ?? []) {
    const ids = t.branches === "all" ? all.map((b) => b.id) : all.filter((b) => (t.branches as string[]).some((n) => n.toLowerCase() === b.name.toLowerCase())).map((b) => b.id);
    if (!ids.length) continue;
    const slots = t.schedule.slots ?? (t.schedule.due ?? []).map((d, i, arr) => ({ due: d, release: i === 0 ? defaultRelease(d) : arr[i - 1] }));
    await createTask(
      q,
      {
        title: t.title,
        expectedArea: t.area,
        instructions: t.instructions,
        criteria: t.criteria,
        branchIds: ids,
        schedule: { ...t.schedule, slots: slots.map((s) => ({ due: s.due, release: s.release ?? defaultRelease(s.due) })) },
      },
      ownerId,
      now,
    );
    tasks++;
  }
  await generateOccurrences(q, now, tz);
  return { ownerId, branches, tasks };
}
