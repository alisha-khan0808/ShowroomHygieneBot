import type { Queryable } from "@/lib/db";
import { addDays, dayOfMonth, isoWeekday, localDate, localToUtc } from "@/lib/time";
import { isOpenOn } from "./branches";
import type { Slot } from "./tasks";
import type { BranchRow } from "./types";

interface ScheduleCombo {
  schedule_id: string;
  definition_id: string;
  kind: "once" | "daily" | "weekly" | "monthly";
  slots: Slot[];
  weekdays: number[] | null;
  month_days: number[] | null;
  once_date: string | null;
  start_date: string | null;
  end_date: string | null;
  skip_closed: boolean;
  schedule_created_at: Date;
  title: string;
  instructions: string;
  expected_area: string;
  criteria: string[];
  privacy_note: string | null;
  version: number;
  def_status: string;
  paused_from: string | null;
  paused_until: string | null;
  def_created_at: Date;
}

export function scheduleMatches(s: Pick<ScheduleCombo, "kind" | "weekdays" | "month_days" | "once_date" | "start_date" | "end_date">, date: string): boolean {
  if (s.start_date && date < s.start_date) return false;
  if (s.end_date && date > s.end_date) return false;
  switch (s.kind) {
    case "once":
      return s.once_date === date;
    case "daily":
      return true;
    case "weekly":
      return (s.weekdays ?? []).includes(isoWeekday(date));
    case "monthly":
      return (s.month_days ?? []).includes(dayOfMonth(date));
  }
}

function pausedOn(c: ScheduleCombo, date: string): boolean {
  if (c.def_status !== "paused") return false;
  if (c.paused_from && date < c.paused_from) return false;
  if (c.paused_until && date > c.paused_until) return false;
  return true;
}

/**
 * Generate occurrences once per branch and schedule slot for today and tomorrow (business-local).
 * Idempotent: the unique (branch, schedule, slot_key) constraint absorbs repeats and concurrent ticks.
 * Slots whose deadline precedes the branch activation or the schedule creation are never backfilled.
 */
export async function generateOccurrences(q: Queryable, now: Date, tz: string, days = 2): Promise<number> {
  const today = localDate(now, tz);
  const branches = (await q.query<BranchRow>(`select * from branches where active`)).rows;
  if (!branches.length) return 0;
  const combos = (
    await q.query<ScheduleCombo & { branch_id: string }>(
      `select s.id schedule_id, s.definition_id, s.kind, s.slots, s.weekdays, s.month_days, s.once_date, s.start_date, s.end_date,
              s.skip_closed, s.created_at schedule_created_at, d.title, d.instructions, d.expected_area, d.criteria, d.privacy_note,
              d.version, d.status def_status, d.paused_from, d.paused_until, d.created_at def_created_at, m.branch_id
       from schedules s join task_definitions d on d.id = s.definition_id
       join task_definition_branches m on m.definition_id = d.id
       where s.active and d.status in ('active','paused')`,
    )
  ).rows;
  const byId = new Map(branches.map((b) => [b.id, b]));
  let created = 0;
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const wd = isoWeekday(date);
    for (const c of combos) {
      const branch = byId.get(c.branch_id);
      if (!branch) continue;
      if (!scheduleMatches(c, date) || pausedOn(c, date)) continue;
      if (c.skip_closed && !isOpenOn(branch, date, wd)) continue;
      const notBefore = Math.max(new Date(branch.active_since).getTime(), new Date(c.schedule_created_at).getTime());
      for (let si = 0; si < c.slots.length; si++) {
        const slot = c.slots[si];
        const dueAt = localToUtc(date, slot.due, tz);
        let releaseAt = localToUtc(date, slot.release, tz);
        if (releaseAt > dueAt) releaseAt = dueAt;
        if (dueAt.getTime() <= notBefore) continue;
        const r = await q.query(
          `insert into occurrences (branch_id, definition_id, schedule_id, slot_key, service_date, title, instructions, expected_area,
             criteria, privacy_note, definition_version, release_at, original_due_at, due_at, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14,$14)
           on conflict (branch_id, schedule_id, slot_key) do nothing`,
          [branch.id, c.definition_id, c.schedule_id, `${date}#${si}`, date, c.title, c.instructions, c.expected_area,
            JSON.stringify(c.criteria), c.privacy_note, c.version, releaseAt, dueAt, now],
        );
        created += r.rowCount;
      }
    }
  }
  return created;
}

/** Next scheduled release for a branch within the coming two weeks (for previews), or null. */
export async function nextRunForBranch(q: Queryable, branchId: string, now: Date, tz: string, extraBranch?: Pick<BranchRow, "opening_days" | "holidays">): Promise<Date | null> {
  const combos = (
    await q.query<ScheduleCombo>(
      `select s.kind, s.slots, s.weekdays, s.month_days, s.once_date, s.start_date, s.end_date, s.skip_closed
       from schedules s join task_definition_branches m on m.definition_id = s.definition_id
       join task_definitions d on d.id = s.definition_id
       where m.branch_id = $1 and s.active and d.status = 'active'`,
      [branchId],
    )
  ).rows;
  const branch = extraBranch ?? (await q.query<BranchRow>(`select * from branches where id = $1`, [branchId])).rows[0];
  return nextRunFor(combos, branch, now, tz);
}

export function nextRunFor(
  combos: Pick<ScheduleCombo, "kind" | "slots" | "weekdays" | "month_days" | "once_date" | "start_date" | "end_date" | "skip_closed">[],
  branch: Pick<BranchRow, "opening_days" | "holidays">,
  now: Date,
  tz: string,
): Date | null {
  const today = localDate(now, tz);
  let best: Date | null = null;
  for (let i = 0; i < 14; i++) {
    const date = addDays(today, i);
    for (const c of combos) {
      if (!scheduleMatches(c, date)) continue;
      if (c.skip_closed && !isOpenOn(branch, date, isoWeekday(date))) continue;
      for (const s of c.slots) {
        const rel = localToUtc(date, s.release, tz);
        const due = localToUtc(date, s.due, tz);
        if (due <= now) continue;
        const at = rel < now ? now : rel;
        if (!best || at < best) best = at;
      }
    }
    if (best) return best;
  }
  return best;
}
