import type { Ctx } from "@/providers";
import type { Queryable } from "@/lib/db";
import { digest, newToken } from "@/lib/crypto";
import { errMsg } from "@/lib/log";
import { audit, operatorAlert } from "./audit";

export const GRANT_TTL_MS = 15 * 60_000;

export interface EvidenceInfo {
  evidence_id: string;
  object_key: string;
  expires_at: Date;
  deleted_at: Date | null;
  submission_id: string;
  receipt_at: Date;
  late: boolean | null;
  submission_status: string;
  submitter_name: string | null;
  occurrence_id: string;
  title: string;
  service_date: string;
  branch_name: string;
}

/** Evidence for an occurrence: the accepted attempt, else the latest attempt (e.g. under review). */
export async function evidenceForOccurrence(q: Queryable, occId: string): Promise<EvidenceInfo | null> {
  return (
    (
      await q.query<EvidenceInfo>(
        `select e.id evidence_id, e.object_key, e.expires_at, e.deleted_at, s.id submission_id, s.receipt_at, s.late, s.status submission_status,
                u.name submitter_name, o.id occurrence_id, o.title, o.service_date, b.name branch_name
         from occurrences o join submissions s on s.occurrence_id = o.id join evidence e on e.submission_id = s.id
         join users u on u.id = s.submitter_id join branches b on b.id = o.branch_id
         where o.id = $1
         order by (s.id = o.accepted_submission_id) desc, s.receipt_at desc limit 1`,
        [occId],
      )
    ).rows[0] ?? null
  );
}

/** Short-lived private viewer grant, capped at the photo's own expiry. Returns null when the photo has expired. */
export async function createGrant(q: Queryable, evidenceId: string, ownerId: string, now: Date): Promise<{ token: string; expiresAt: Date } | null> {
  const ev = (await q.query<{ expires_at: Date; deleted_at: Date | null }>(`select expires_at, deleted_at from evidence where id = $1`, [evidenceId])).rows[0];
  if (!ev || ev.deleted_at || ev.expires_at <= now) return null;
  const token = newToken(24);
  const expiresAt = new Date(Math.min(now.getTime() + GRANT_TTL_MS, ev.expires_at.getTime()));
  await q.query(`insert into evidence_grants (token_digest, evidence_id, owner_id, expires_at, created_at) values ($1,$2,$3,$4,$5)`, [digest(token), evidenceId, ownerId, expiresAt, now]);
  await audit(q, { actor: ownerId, action: "evidence.grant", entity: "evidence", entityId: evidenceId }, now);
  return { token, expiresAt };
}

export type GrantCheck = { ok: true; objectKey: string; evidenceId: string } | { ok: false; reason: "invalid" | "expired" | "forbidden" };

/** Revalidated on every view: grant expiry, photo expiry (360 h), deletion, and the owner's current role. */
export async function resolveGrant(q: Queryable, token: string, now: Date): Promise<GrantCheck> {
  if (!token || token.length > 100) return { ok: false, reason: "invalid" };
  const g = (
    await q.query<{ id: string; evidence_id: string; owner_id: string; expires_at: Date; ev_expires: Date; deleted_at: Date | null; object_key: string }>(
      `select g.id, g.evidence_id, g.owner_id, g.expires_at, e.expires_at ev_expires, e.deleted_at, e.object_key
       from evidence_grants g join evidence e on e.id = g.evidence_id where g.token_digest = $1`,
      [digest(token)],
    )
  ).rows[0];
  if (!g) return { ok: false, reason: "invalid" };
  if (g.expires_at <= now || g.ev_expires <= now || g.deleted_at) return { ok: false, reason: "expired" };
  const owner = await q.query(`select 1 from users where id = $1 and role = 'owner' and status = 'active'`, [g.owner_id]);
  if (!owner.rowCount) return { ok: false, reason: "forbidden" };
  await q.query(`update evidence_grants set view_count = view_count + 1 where id = $1`, [g.id]);
  await audit(q, { actor: g.owner_id, action: "evidence.view", entity: "evidence", entityId: g.evidence_id }, now);
  return { ok: true, objectKey: g.object_key, evidenceId: g.evidence_id };
}

const OVERDUE_ALERT_MS = 10 * 60_000;

/**
 * Delete expired evidence (originals, rejected photos — every attempt has its own row) and scrub derivatives:
 * hashes and exact coordinates. Access is already denied at expiry by resolveGrant; this tracks physical deletion.
 */
export async function cleanupExpiredEvidence(ctx: Ctx, limit = 50): Promise<{ deleted: number; failed: number }> {
  const now = ctx.clock.now();
  const due = await ctx.db.query<{ id: string; object_key: string; expires_at: Date; delete_attempts: number }>(
    `select id, object_key, expires_at, delete_attempts from evidence where deleted_at is null and expires_at <= $1 order by expires_at limit $2`,
    [now, limit],
  );
  let deleted = 0;
  let failed = 0;
  for (const e of due.rows) {
    try {
      await ctx.storage.delete(e.object_key);
      await ctx.db.query(
        `update evidence set deleted_at = $2, sha256 = null, dhash = null, lat = null, lng = null, accuracy_m = null, fix_at = null, last_delete_error = null
         where id = $1`,
        [e.id, now],
      );
      await ctx.db.query(`delete from evidence_grants where evidence_id = $1`, [e.id]);
      deleted++;
    } catch (err) {
      failed++;
      await ctx.db.query(`update evidence set delete_attempts = delete_attempts + 1, last_delete_error = $2 where id = $1`, [e.id, errMsg(err).slice(0, 300)]);
      if (now.getTime() - e.expires_at.getTime() > OVERDUE_ALERT_MS) {
        await operatorAlert(ctx.db, `deletion_overdue:${e.id}`, "deletion_overdue", `Evidence ${e.id} is past expiry and not yet deleted: ${errMsg(err)}`, now);
      }
    }
  }
  return { deleted, failed };
}

/** Daily reconciliation of storage against the database. Orphans are deleted; missing objects are reported. */
export async function reconcileStorage(ctx: Ctx): Promise<{ orphans: number; missing: number }> {
  const now = ctx.clock.now();
  const keys = new Set(await ctx.storage.list(""));
  const live = await ctx.db.query<{ id: string; object_key: string }>(`select id, object_key from evidence where deleted_at is null`);
  const liveKeys = new Set(live.rows.map((r) => r.object_key));
  let orphans = 0;
  for (const k of keys) {
    if (!liveKeys.has(k)) {
      orphans++;
      await ctx.storage.delete(k).catch(() => undefined);
    }
  }
  let missing = 0;
  for (const r of live.rows) if (!keys.has(r.object_key)) missing++;
  if (orphans || missing) {
    await operatorAlert(ctx.db, `reconcile:${now.toISOString().slice(0, 10)}`, "storage_reconcile", `Storage reconciliation: ${orphans} orphan object(s) removed, ${missing} missing object(s)`, now);
  }
  return { orphans, missing };
}
