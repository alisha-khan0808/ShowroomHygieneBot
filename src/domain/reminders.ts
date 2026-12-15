import { createHash } from "node:crypto";
import type { Queryable } from "@/lib/db";
import { t, type Lang, type MsgKey } from "@/i18n/messages";
import { fmtTime, MINUTE } from "@/lib/time";
import { activeOwners, notifiableEmployees, sendTo } from "./users";
import type { OccurrenceRow } from "./types";
import { lang } from "./types";

/** Employee reminder stages relative to the effective deadline (PRD §7). Owner escalation is at +30 min. */
const STAGES: { stage: number; offset: number; key: MsgKey }[] = [
  { stage: 1, offset: -30 * MINUTE, key: "reminder_pre" },
  { stage: 2, offset: 0, key: "reminder_due" },
  { stage: 3, offset: 15 * MINUTE, key: "reminder_overdue" },
];
export const ESCALATION_OFFSET = 30 * MINUTE;

const hashIds = (ids: string[]) => createHash("sha1").update([...ids].sort().join(",")).digest("hex").slice(0, 16);

function taskLines(occs: Pick<OccurrenceRow, "title" | "due_at">[], tz: string, l: Lang): string {
  return occs.map((o) => `• ${o.title} — ${t(l, "due_label", { time: fmtTime(o.due_at, tz, l) })}`).join("\n");
}

/** Notify branch employees when work is released. One grouped message per branch and recipient. */
export async function sendReleaseNotices(q: Queryable, now: Date, tz: string): Promise<number> {
  const r = await q.query<OccurrenceRow & { branch_name: string }>(
    `update occurrences o set release_notified_at = $1
     from branches b
     where b.id = o.branch_id and b.active and o.release_at <= $1 and o.release_notified_at is null
       and o.state = 'pending' and o.due_at > $1
     returning o.*, b.name branch_name`,
    [now],
  );
  // Rows past their deadline at first sight are marked but not announced (reminders cover them).
  await q.query(`update occurrences set release_notified_at = $1 where release_at <= $1 and release_notified_at is null`, [now]);
  const byBranch = groupBy(r.rows, (o) => o.branch_id);
  let sent = 0;
  for (const [branchId, occs] of byBranch) {
    for (const u of await notifiableEmployees(q, branchId)) {
      const l = lang(u);
      const ok = await sendTo(
        q,
        u,
        "checklist",
        { type: "buttons", text: t(l, "release_new", { branch: occs[0].branch_name, list: taskLines(occs, tz, l) }), buttons: [{ id: "checklist", title: t(l, "btn_checklist") }] },
        `release:${u.id}:${hashIds(occs.map((o) => o.id))}`,
        now,
      );
      if (ok) sent++;
    }
  }
  return sent;
}

/**
 * Employee reminders and the consolidated owner escalation. State is rechecked at send time; after downtime only the
 * latest applicable stage is sent. Stages before release, verifying/under-review work, inactive branches and opted-out
 * recipients are skipped. Each stage is claimed with a conditional update, so concurrent ticks cannot double-send.
 */
export async function runReminders(q: Queryable, now: Date, tz: string): Promise<{ employee: number; owner: number }> {
  let employee = 0;
  const candidates = await q.query<OccurrenceRow & { branch_name: string }>(
    `select o.*, b.name branch_name from occurrences o join branches b on b.id = o.branch_id
     where b.active and o.state in ('pending','reserved','retake_required') and o.release_at <= $1 and o.due_at - interval '30 minutes' <= $1`,
    [now],
  );
  const groups = new Map<string, { stage: (typeof STAGES)[number]; occs: (OccurrenceRow & { branch_name: string })[] }>();
  for (const o of candidates.rows) {
    const current = o.reminder_rev === o.deadline_rev ? o.reminder_stage : 0;
    const due = STAGES.filter((s) => o.due_at.getTime() + s.offset <= now.getTime());
    const latest = due[due.length - 1];
    if (!latest || latest.stage <= current) continue;
    const claimed = await q.query(
      `update occurrences set reminder_rev = deadline_rev, reminder_stage = $2
       where id = $1 and deadline_rev = $3 and (reminder_rev <> deadline_rev or reminder_stage < $2)`,
      [o.id, latest.stage, o.deadline_rev],
    );
    if (!claimed.rowCount) continue;
    if (o.due_at.getTime() + latest.offset < o.release_at.getTime()) continue; // stage precedes release
    const key = `${o.branch_id}|${latest.stage}|${o.due_at.toISOString()}`;
    const g = groups.get(key) ?? { stage: latest, occs: [] };
    g.occs.push(o);
    groups.set(key, g);
  }
  for (const { stage, occs } of groups.values()) {
    const ids = occs.map((o) => o.id);
    for (const u of await notifiableEmployees(q, occs[0].branch_id)) {
      const l = lang(u);
      const ok = await sendTo(
        q,
        u,
        "reminder",
        {
          type: "buttons",
          text: t(l, stage.key, {
            branch: occs[0].branch_name,
            list: taskLines(occs, tz, l),
            time: fmtTime(new Date(occs[0].due_at.getTime() + ESCALATION_OFFSET), tz, l),
          }),
          buttons: [{ id: "checklist", title: t(l, "btn_checklist") }],
        },
        // Include the deadline revision: after an extension, the new schedule must not be deduplicated against the old one.
        `rem:${stage.stage}:${u.id}:${hashIds(occs.map((o) => `${o.id}@${o.deadline_rev}`))}`,
        now,
      );
      if (ok) employee++;
    }
  }

  // Owner escalation: once per occurrence and deadline version, one consolidated alert across branches.
  const esc = await q.query<OccurrenceRow & { branch_name: string }>(
    `update occurrences o set escalated_rev = o.deadline_rev
     from branches b
     where b.id = o.branch_id and b.active and o.state in ('pending','reserved','retake_required','verifying','needs_review')
       and o.due_at + interval '30 minutes' <= $1 and (o.escalated_rev is null or o.escalated_rev < o.deadline_rev)
     returning o.*, b.name branch_name`,
    [now],
  );
  let owner = 0;
  if (esc.rows.length) {
    const staff = esc.rows.filter((o) => ["pending", "reserved", "retake_required"].includes(o.state));
    const unresolved = esc.rows.filter((o) => ["verifying", "needs_review"].includes(o.state));
    const ids = esc.rows.map((o) => o.id);
    for (const o of await activeOwners(q)) {
      if (o.opted_out) continue;
      const l = lang(o);
      const section = (rows: typeof esc.rows) =>
        [...groupBy(rows, (r) => r.branch_name)].map(([b, rs]) => `*${b}*\n${taskLines(rs, tz, l)}`).join("\n");
      const parts = [t(l, "escalation_title", { time: fmtTime(now, tz, l) })];
      if (staff.length) parts.push(section(staff));
      if (unresolved.length) parts.push(`${t(l, "escalation_unresolved")}\n${section(unresolved)}`);
      const branchIds = [...new Set(staff.map((r) => r.branch_id))];
      // Button payloads are size-limited: keep the escalation context server-side and reference it by id.
      const ctxRow = await q.query<{ id: string }>(
        `insert into confirmations (user_id, operation, params, summary, nonce, expires_at, created_at)
         values ($1,'esc_ctx',$2,'',$3,$4,$5) returning id`,
        [o.id, JSON.stringify({ occIds: ids, staffOccIds: staff.map((s) => s.id), branchIds: [...new Set(esc.rows.map((r) => r.branch_id))], staffBranchIds: branchIds }), "ctx", new Date(now.getTime() + 24 * 3600_000), now],
      );
      const cid = ctxRow.rows[0].id;
      const ok = await sendTo(
        q,
        o,
        "escalation",
        {
          type: "buttons",
          text: parts.join("\n\n"),
          buttons: [
            { id: `esc_details:${cid}`, title: t(l, "btn_details") },
            ...(branchIds.length ? [{ id: `esc_remind:${cid}`, title: t(l, "btn_remind") }] : []),
            ...(staff.length ? [{ id: `esc_extend:${cid}`, title: t(l, "btn_extend30") }] : []),
          ],
        },
        `esc:${o.id}:${hashIds(esc.rows.map((r) => `${r.id}@${r.deadline_rev}`))}`,
        now,
      );
      if (ok) owner++;
    }
  }
  return { employee, owner };
}

/** Owner-triggered reminder to branch staff about currently open work. */
export async function remindStaffNow(q: Queryable, branchIds: string[], now: Date, tz: string): Promise<number> {
  let n = 0;
  for (const branchId of branchIds) {
    const occs = (
      await q.query<OccurrenceRow & { branch_name: string }>(
        `select o.*, b.name branch_name from occurrences o join branches b on b.id = o.branch_id
         where o.branch_id = $1 and b.active and o.state in ('pending','reserved','retake_required') and o.release_at <= $2 order by o.due_at`,
        [branchId, now],
      )
    ).rows;
    if (!occs.length) continue;
    for (const u of await notifiableEmployees(q, branchId)) {
      const l = lang(u);
      const ok = await sendTo(
        q,
        u,
        "reminder",
        { type: "buttons", text: t(l, "reminder_manual", { branch: occs[0].branch_name, list: taskLines(occs, tz, l) }), buttons: [{ id: "checklist", title: t(l, "btn_checklist") }] },
        `manual_rem:${u.id}:${now.toISOString()}`,
        now,
      );
      if (ok) n++;
    }
  }
  return n;
}

export function groupBy<T, K>(rows: T[], key: (r: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    const arr = m.get(k) ?? [];
    arr.push(r);
    m.set(k, arr);
  }
  return m;
}
