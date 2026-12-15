import QRCode from "qrcode";
import type { Queryable } from "@/lib/db";
import { digest, newToken } from "@/lib/crypto";
import type { AppConfig } from "@/lib/config";
import { audit } from "./audit";
import type { BranchRow } from "./types";

export function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(showroom|branch|shakha|शाखा|शोरूम)\b/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface Resolution<T> {
  ok: T[];
  ambiguous: { name: string; options: T[] }[];
  missing: string[];
}

/** Resolve free-text names to records. Exact (normalised) match wins, then unique prefix/substring match. */
export function resolveByName<T extends { name?: string; title?: string }>(items: T[], names: string[]): Resolution<T> {
  const label = (x: T) => normName((x.name ?? x.title ?? "") as string);
  const out: Resolution<T> = { ok: [], ambiguous: [], missing: [] };
  for (const raw of names) {
    const n = normName(raw);
    if (!n) continue;
    const exact = items.filter((x) => label(x) === n);
    if (exact.length === 1) {
      if (!out.ok.includes(exact[0])) out.ok.push(exact[0]);
      continue;
    }
    const partial = items.filter((x) => label(x).startsWith(n) || label(x).includes(n) || (n.includes(label(x)) && label(x).length >= 3));
    if (partial.length === 1) {
      if (!out.ok.includes(partial[0])) out.ok.push(partial[0]);
    } else if (partial.length > 1) out.ambiguous.push({ name: raw, options: partial });
    else out.missing.push(raw);
  }
  return out;
}

export async function listBranches(q: Queryable, opts: { activeOnly?: boolean } = {}): Promise<BranchRow[]> {
  return (await q.query<BranchRow>(`select * from branches ${opts.activeOnly ? "where active" : ""} order by name`)).rows;
}

export async function getBranch(q: Queryable, id: string): Promise<BranchRow | null> {
  return (await q.query<BranchRow>(`select * from branches where id = $1`, [id])).rows[0] ?? null;
}

export function waLink(config: AppConfig, text: string): string {
  return `https://wa.me/${config.whatsapp.botNumber}?text=${encodeURIComponent(text)}`;
}

export function branchJoinText(code: string): string {
  return `JOIN BR-${code}`;
}

export async function qrPngBase64(link: string): Promise<string> {
  const buf = await QRCode.toBuffer(link, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 600 });
  return buf.toString("base64");
}

/** Revoke the live code (if any) and mint a new one. Returns the plaintext code (only its digest is stored). */
export async function rotateBranchCode(q: Queryable, branchId: string, now: Date): Promise<string> {
  await q.query(`update branch_codes set revoked_at = $2 where branch_id = $1 and revoked_at is null`, [branchId, now]);
  const code = newToken(9);
  await q.query(`insert into branch_codes (branch_id, code_digest, created_at) values ($1,$2,$3)`, [branchId, digest(code), now]);
  return code;
}

export interface NewBranch {
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  radiusM?: number;
  maxAccuracyM?: number;
  openingDays?: number[];
  holidays?: string[];
}

export async function createBranch(q: Queryable, b: NewBranch, actor: string | null, now: Date): Promise<{ branch: BranchRow; code: string }> {
  const r = await q.query<BranchRow>(
    `insert into branches (name, address, lat, lng, radius_m, max_accuracy_m, opening_days, holidays, active_since, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$9) returning *`,
    [b.name.trim(), b.address, b.lat, b.lng, b.radiusM ?? 100, b.maxAccuracyM ?? 50, b.openingDays ?? [1, 2, 3, 4, 5, 6, 7], b.holidays ?? [], now],
  );
  const branch = r.rows[0];
  const code = await rotateBranchCode(q, branch.id, now);
  await audit(q, { actor, action: "branch.create", entity: "branch", entityId: branch.id, details: { name: branch.name } }, now);
  return { branch, code };
}

/** Copy schedule definitions only (no occurrences/history) into independent definitions for the target branch. */
export async function copyChecklist(q: Queryable, fromBranchId: string, toBranchId: string, actor: string | null, now: Date): Promise<number> {
  const defs = await q.query<{ id: string }>(
    `select d.id from task_definitions d join task_definition_branches m on m.definition_id = d.id
     where m.branch_id = $1 and d.status <> 'archived' and d.urgent = false
       and exists (select 1 from schedules s where s.definition_id = d.id and s.active and s.kind <> 'once')`,
    [fromBranchId],
  );
  for (const d of defs.rows) {
    const nd = await q.query<{ id: string }>(
      `insert into task_definitions (title, instructions, expected_area, criteria, privacy_note, urgent, status, created_by, created_at, updated_at)
       select title, instructions, expected_area, criteria, privacy_note, urgent, status, $2, $3, $3 from task_definitions where id = $1 returning id`,
      [d.id, actor, now],
    );
    const newId = nd.rows[0].id;
    await q.query(`insert into task_definition_branches (definition_id, branch_id) values ($1,$2)`, [newId, toBranchId]);
    await q.query(
      `insert into schedules (definition_id, kind, slots, weekdays, month_days, once_date, start_date, end_date, skip_closed, active, created_at)
       select $2, kind, slots, weekdays, month_days, once_date, start_date, end_date, skip_closed, active, $3
       from schedules where definition_id = $1 and active and kind <> 'once'`,
      [d.id, newId, now],
    );
  }
  await audit(q, { actor, action: "branch.copy_checklist", entity: "branch", entityId: toBranchId, details: { from: fromBranchId, count: defs.rows.length } }, now);
  return defs.rows.length;
}

/** Count of open future work that deactivation would cancel (for the preview). */
export async function countCancellableWork(q: Queryable, branchId: string): Promise<number> {
  const r = await q.query<{ n: string }>(
    `select count(*) n from occurrences where branch_id = $1 and state in ('pending','reserved','retake_required')`,
    [branchId],
  );
  return Number(r.rows[0].n);
}

/**
 * Deactivate: revoke open links and reservations, cancel future work, suppress registrations/reminders/escalations.
 * Historical results are preserved. Work already being verified or reviewed is left to finish.
 */
export async function deactivateBranch(q: Queryable, branchId: string, actor: string | null, now: Date): Promise<number> {
  await q.query(`update branches set active = false, deactivated_at = $2, updated_at = $2 where id = $1`, [branchId, now]);
  await q.query(`update capture_sessions set revoked_at = $2 where branch_id = $1 and consumed_at is null and revoked_at is null`, [branchId, now]);
  await q.query(`update invitations set revoked_at = $2 where branch_id = $1 and consumed_at is null and revoked_at is null`, [branchId, now]);
  await q.query(`update memberships set status = 'rejected', effective_to = $2 where branch_id = $1 and status = 'pending_approval'`, [branchId, now]);
  const r = await q.query<{ id: string }>(
    `update occurrences set state = 'cancelled', cancelled_at = $2, cancel_reason = 'branch deactivated', reserved_by = null,
            reservation_expires_at = null, revision = revision + 1, updated_at = $2
     where branch_id = $1 and state in ('pending','reserved','retake_required') returning id`,
    [branchId, now],
  );
  for (const o of r.rows) {
    await q.query(`insert into occurrence_events (occurrence_id, actor_user_id, action, reason, created_at) values ($1,$2,'cancel','branch deactivated',$3)`, [o.id, actor, now]);
  }
  await audit(q, { actor, action: "branch.deactivate", entity: "branch", entityId: branchId, details: { cancelled: r.rows.length } }, now);
  return r.rows.length;
}

/** Reactivation resumes future cycles without backfilling closed dates (generation honours active_since). */
export async function reactivateBranch(q: Queryable, branchId: string, actor: string | null, now: Date): Promise<void> {
  await q.query(`update branches set active = true, active_since = $2, deactivated_at = null, updated_at = $2 where id = $1`, [branchId, now]);
  await audit(q, { actor, action: "branch.reactivate", entity: "branch", entityId: branchId }, now);
}

export interface BranchEdit {
  address?: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
  openingDays?: number[];
  addHolidays?: string[];
}

export async function editBranch(q: Queryable, branchId: string, e: BranchEdit, actor: string | null, now: Date): Promise<void> {
  await q.query(
    `update branches set address = coalesce($2, address), lat = coalesce($3, lat), lng = coalesce($4, lng),
       radius_m = coalesce($5, radius_m), opening_days = coalesce($6, opening_days),
       holidays = (select array(select distinct unnest(holidays || coalesce($7::text[], '{}')))), updated_at = $8
     where id = $1`,
    [branchId, e.address ?? null, e.lat ?? null, e.lng ?? null, e.radiusM ?? null, e.openingDays ?? null, e.addHolidays ?? null, now],
  );
  await audit(q, { actor, action: "branch.edit", entity: "branch", entityId: branchId, details: { fields: Object.keys(e) } }, now);
}

export function isOpenOn(branch: Pick<BranchRow, "opening_days" | "holidays">, date: string, weekday: number): boolean {
  const hol = (branch.holidays ?? []).map((h) => (typeof h === "string" ? h : new Date(h as unknown as Date).toISOString().slice(0, 10)));
  return branch.opening_days.includes(weekday) && !hol.includes(date);
}
