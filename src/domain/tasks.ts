import type { Queryable } from "@/lib/db";
import { audit } from "./audit";

export interface Slot {
  release: string; // HH:MM local
  due: string; // HH:MM local
}

export interface NewSchedule {
  kind: "once" | "daily" | "weekly" | "monthly";
  slots: Slot[];
  weekdays?: number[];
  monthDays?: number[];
  onceDate?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  skipClosed?: boolean;
}

export interface NewTask {
  title: string;
  instructions?: string;
  expectedArea: string;
  criteria: string[];
  privacyNote?: string | null;
  urgent?: boolean;
  branchIds: string[];
  schedule: NewSchedule;
}

export interface TaskDefRow {
  id: string;
  title: string;
  expected_area: string;
  criteria: string[];
  status: "active" | "paused" | "archived";
  urgent: boolean;
  version: number;
}

const WASHROOM = /wash ?room|toilet|restroom|bathroom|शौचालय|वॉशरूम|स्वच्छतागृह/i;

export function defaultPrivacyNote(title: string, area: string): string | null {
  return WASHROOM.test(`${title} ${area}`) ? "washroom" : null;
}

/** Default release: 2 hours before due (never before local midnight). */
export function defaultRelease(due: string): string {
  const [h, m] = due.split(":").map(Number);
  const rh = Math.max(0, h - 2);
  return `${String(rh).padStart(2, "0")}:${String(rh === 0 && h < 2 ? 0 : m).padStart(2, "0")}`;
}

export async function createTask(q: Queryable, t: NewTask, actor: string | null, now: Date): Promise<{ definitionId: string; scheduleId: string }> {
  const d = await q.query<{ id: string }>(
    `insert into task_definitions (title, instructions, expected_area, criteria, privacy_note, urgent, created_by, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$8) returning id`,
    [t.title.trim(), t.instructions ?? "", t.expectedArea, JSON.stringify(t.criteria), t.privacyNote ?? defaultPrivacyNote(t.title, t.expectedArea), t.urgent ?? false, actor, now],
  );
  const definitionId = d.rows[0].id;
  for (const b of t.branchIds) {
    await q.query(`insert into task_definition_branches (definition_id, branch_id) values ($1,$2)`, [definitionId, b]);
  }
  const s = await q.query<{ id: string }>(
    `insert into schedules (definition_id, kind, slots, weekdays, month_days, once_date, start_date, end_date, skip_closed, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [
      definitionId,
      t.schedule.kind,
      JSON.stringify(t.schedule.slots),
      t.schedule.weekdays ?? null,
      t.schedule.monthDays ?? null,
      t.schedule.onceDate ?? null,
      t.schedule.startDate ?? null,
      t.schedule.endDate ?? null,
      t.schedule.skipClosed ?? true,
      now,
    ],
  );
  await audit(q, { actor, action: "task.create", entity: "task_definition", entityId: definitionId, details: { title: t.title, branches: t.branchIds.length, kind: t.schedule.kind } }, now);
  return { definitionId, scheduleId: s.rows[0].id };
}

export async function listTaskDefs(q: Queryable, opts: { includeArchived?: boolean } = {}): Promise<(TaskDefRow & { branches: string[]; kind: string; slots: Slot[] })[]> {
  return (
    await q.query(
      `select d.id, d.title, d.expected_area, d.criteria, d.status, d.urgent, d.version,
              coalesce(array_agg(distinct b.name) filter (where b.name is not null), '{}') as branches,
              min(s.kind) as kind, (array_agg(s.slots))[1] as slots
       from task_definitions d
       left join task_definition_branches m on m.definition_id = d.id
       left join branches b on b.id = m.branch_id
       left join schedules s on s.definition_id = d.id and s.active
       ${opts.includeArchived ? "" : "where d.status <> 'archived'"}
       group by d.id order by d.title`,
    )
  ).rows;
}

/** Definitions mapped to a branch (used for "copy from branch" previews). */
export async function countBranchDefs(q: Queryable, branchId: string): Promise<number> {
  const r = await q.query<{ n: string }>(
    `select count(*) n from task_definitions d join task_definition_branches m on m.definition_id = d.id
     where m.branch_id = $1 and d.status <> 'archived' and d.urgent = false
       and exists (select 1 from schedules s where s.definition_id = d.id and s.active and s.kind <> 'once')`,
    [branchId],
  );
  return Number(r.rows[0].n);
}

export async function setTaskStatus(
  q: Queryable,
  definitionId: string,
  status: "active" | "paused" | "archived",
  actor: string | null,
  now: Date,
  reason?: string | null,
): Promise<number> {
  await q.query(
    `update task_definitions set status = $2, version = version + 1, updated_at = $3, archived_at = case when $2 = 'archived' then $3 else archived_at end where id = $1`,
    [definitionId, status, now],
  );
  let cancelled = 0;
  if (status !== "active") {
    // Stop future (unreleased) occurrences; released work and completed history are preserved.
    const r = await q.query(
      `update occurrences set state = 'cancelled', cancelled_at = $2, cancel_reason = $3, revision = revision + 1, updated_at = $2
       where definition_id = $1 and state = 'pending' and release_at > $2`,
      [definitionId, now, status === "paused" ? "task paused" : "task removed"],
    );
    cancelled = r.rowCount;
  } else {
    // Resume: future slots cancelled by the pause become pending again.
    await q.query(
      `update occurrences set state = 'pending', cancelled_at = null, cancel_reason = null, revision = revision + 1, updated_at = $2
       where definition_id = $1 and state = 'cancelled' and cancel_reason = 'task paused' and release_at > $2`,
      [definitionId, now],
    );
  }
  await audit(q, { actor, action: `task.${status === "active" ? "resume" : status === "paused" ? "pause" : "remove"}`, entity: "task_definition", entityId: definitionId, reason }, now);
  return cancelled;
}
