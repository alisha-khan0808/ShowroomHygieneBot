import type { Queryable } from "@/lib/db";
import { digest, newToken } from "@/lib/crypto";
import { audit } from "./audit";
import { releaseAllForUser } from "./occurrences";
import { normalizeWa } from "./users";
import type { BranchRow, UserRow } from "./types";

export interface MembershipRow {
  id: string;
  user_id: string;
  branch_id: string;
  status: "pending_approval" | "active" | "ended" | "rejected";
  source: "invitation" | "branch_qr" | "transfer" | "setup";
  responsibility: string | null;
}

export async function createInvitation(
  q: Queryable,
  inv: { branchId: string; waId: string; name: string; responsibility: string | null },
  actor: string,
  now: Date,
  hours: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken(18);
  const expiresAt = new Date(now.getTime() + hours * 3600_000);
  // A new invitation for the same number supersedes older unused ones.
  await q.query(`update invitations set revoked_at = $2 where intended_wa_id = $1 and consumed_at is null and revoked_at is null`, [normalizeWa(inv.waId), now]);
  await q.query(
    `insert into invitations (token_digest, branch_id, intended_wa_id, name, responsibility, created_by, expires_at, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [digest(token), inv.branchId, normalizeWa(inv.waId), inv.name, inv.responsibility, actor, expiresAt, now],
  );
  await audit(q, { actor, action: "invitation.create", entity: "branch", entityId: inv.branchId }, now);
  return { token, expiresAt };
}

async function upsertEmployee(q: Queryable, waId: string, name: string | null, now: Date): Promise<UserRow> {
  const r = await q.query<UserRow>(
    `insert into users (wa_id, name, role, status, created_at, updated_at, last_inbound_at) values ($1,$2,'employee','pending',$3,$3,$3)
     on conflict (wa_id) do update set name = coalesce(excluded.name, users.name), updated_at = $3
     returning *`,
    [normalizeWa(waId), name, now],
  );
  return r.rows[0];
}

export type AcceptResult = { ok: true; user: UserRow; membership: MembershipRow; branch: BranchRow } | { ok: false; reason: "invalid" | "already_active" };

/**
 * Invitation acceptance: the sender must be the intended number; expired, consumed or revoked tokens are rejected.
 * Membership becomes active after language selection and notice acknowledgement.
 */
export async function acceptInvitation(q: Queryable, senderWa: string, token: string, now: Date): Promise<AcceptResult> {
  const sender = normalizeWa(senderWa);
  // An already-active employee gets a friendly answer regardless of the token (reveals nothing about the token).
  const active = await q.query(
    `select 1 from users u join memberships m on m.user_id = u.id where u.wa_id = $1 and u.role = 'employee' and m.status = 'active'`,
    [sender],
  );
  if (active.rowCount) return { ok: false, reason: "already_active" };
  const inv = (
    await q.query<{ id: string; branch_id: string; intended_wa_id: string; name: string; responsibility: string | null }>(
      `select i.* from invitations i join branches b on b.id = i.branch_id
       where i.token_digest = $1 and i.consumed_at is null and i.revoked_at is null and i.expires_at > $2 and b.active
       for update of i`,
      [digest(token), now],
    )
  ).rows[0];
  if (!inv || inv.intended_wa_id !== sender) {
    await audit(q, { actor: null, action: "invitation.rejected", details: { reason: inv ? "sender_mismatch" : "invalid_or_expired" } }, now);
    return { ok: false, reason: "invalid" };
  }
  const existing = (await q.query<UserRow>(`select * from users where wa_id = $1`, [sender])).rows[0];
  if (existing?.role === "owner") return { ok: false, reason: "invalid" };
  if (existing && (await q.query(`select 1 from memberships where user_id = $1 and status = 'active'`, [existing.id])).rowCount) {
    return { ok: false, reason: "already_active" };
  }
  const user = await upsertEmployee(q, sender, inv.name, now);
  await q.query(`update invitations set consumed_at = $2, consumed_by = $3 where id = $1`, [inv.id, now, user.id]);
  await q.query(`update memberships set status = 'rejected', effective_to = $2 where user_id = $1 and status = 'pending_approval'`, [user.id, now]);
  const m = await q.query<MembershipRow>(
    `insert into memberships (user_id, branch_id, responsibility, status, source, created_at) values ($1,$2,$3,'pending_approval','invitation',$4) returning *`,
    [user.id, inv.branch_id, inv.responsibility, now],
  );
  const branch = (await q.query<BranchRow>(`select * from branches where id = $1`, [inv.branch_id])).rows[0];
  await audit(q, { actor: user.id, action: "invitation.accepted", entity: "membership", entityId: m.rows[0].id }, now);
  return { ok: true, user, membership: m.rows[0], branch };
}

export type QrResult = { ok: true; user: UserRow; membership: MembershipRow; branch: BranchRow } | { ok: false; reason: "invalid" | "already_active" | "owner" };

/** Branch QR: identifies the branch only. Creates a pending registration that the owner must approve. */
export async function startQrRegistration(q: Queryable, senderWa: string, code: string, now: Date): Promise<QrResult> {
  const branch = (
    await q.query<BranchRow>(
      `select b.* from branch_codes c join branches b on b.id = c.branch_id where c.code_digest = $1 and c.revoked_at is null and b.active`,
      [digest(code)],
    )
  ).rows[0];
  if (!branch) return { ok: false, reason: "invalid" };
  const sender = normalizeWa(senderWa);
  const existing = (await q.query<UserRow>(`select * from users where wa_id = $1`, [sender])).rows[0];
  if (existing?.role === "owner") return { ok: false, reason: "owner" };
  if (existing && (await q.query(`select 1 from memberships where user_id = $1 and status = 'active'`, [existing.id])).rowCount) {
    return { ok: false, reason: "already_active" };
  }
  const user = await upsertEmployee(q, sender, null, now);
  await q.query(`update memberships set status = 'rejected', effective_to = $2 where user_id = $1 and status = 'pending_approval'`, [user.id, now]);
  const m = await q.query<MembershipRow>(
    `insert into memberships (user_id, branch_id, status, source, created_at) values ($1,$2,'pending_approval','branch_qr',$3) returning *`,
    [user.id, branch.id, now],
  );
  await audit(q, { actor: user.id, action: "registration.qr_started", entity: "branch", entityId: branch.id }, now);
  return { ok: true, user, membership: m.rows[0], branch };
}

export async function pendingMembership(q: Queryable, userId: string): Promise<(MembershipRow & { branch_name: string }) | null> {
  return (
    (
      await q.query<MembershipRow & { branch_name: string }>(
        `select m.*, b.name branch_name from memberships m join branches b on b.id = m.branch_id where m.user_id = $1 and m.status = 'pending_approval'`,
        [userId],
      )
    ).rows[0] ?? null
  );
}

export async function setLanguage(q: Queryable, userId: string, lang: string, now: Date): Promise<void> {
  await q.query(`update users set language = $2, updated_at = $3 where id = $1`, [userId, lang, now]);
}

export async function setName(q: Queryable, userId: string, name: string, now: Date): Promise<void> {
  await q.query(`update users set name = $2, updated_at = $3 where id = $1`, [userId, name.trim().slice(0, 80), now]);
}

export async function acceptNotice(q: Queryable, userId: string, version: string, now: Date): Promise<void> {
  await q.query(
    `update users set notice_version = $2, notice_accepted_at = $3, messaging_opt_in_at = coalesce(messaging_opt_in_at, $3), opted_out = false, updated_at = $3 where id = $1`,
    [userId, version, now],
  );
  await audit(q, { actor: userId, action: "notice.accepted", details: { version } }, now);
}

export async function declineNotice(q: Queryable, userId: string, now: Date): Promise<void> {
  await q.query(`update users set status = 'declined', updated_at = $2 where id = $1`, [userId, now]);
  await q.query(`update memberships set status = 'rejected', effective_to = $2 where user_id = $1 and status = 'pending_approval'`, [userId, now]);
  await audit(q, { actor: userId, action: "notice.declined" }, now);
}

/** Activate a pending membership (invitation after notice, or owner approval of a QR registration). */
export async function activateMembership(q: Queryable, membershipId: string, actor: string | null, now: Date): Promise<(MembershipRow & { branch_name: string }) | null> {
  const r = await q.query<MembershipRow>(
    `update memberships m set status = 'active', effective_from = $2
     from branches b, users u
     where m.id = $1 and m.status = 'pending_approval' and b.id = m.branch_id and b.active and u.id = m.user_id and u.notice_accepted_at is not null
     returning m.*`,
    [membershipId, now],
  );
  const m = r.rows[0];
  if (!m) return null;
  await q.query(`update users set status = 'active', updated_at = $2 where id = $1`, [m.user_id, now]);
  await audit(q, { actor, action: "membership.activate", entity: "membership", entityId: m.id }, now);
  const b = await q.query<{ name: string }>(`select name from branches where id = $1`, [m.branch_id]);
  return { ...m, branch_name: b.rows[0].name };
}

export async function rejectMembership(q: Queryable, membershipId: string, actor: string, now: Date): Promise<(MembershipRow & { branch_name: string }) | null> {
  const r = await q.query<MembershipRow>(`update memberships set status = 'rejected', effective_to = $2 where id = $1 and status = 'pending_approval' returning *`, [membershipId, now]);
  const m = r.rows[0];
  if (!m) return null;
  await q.query(`update users set status = 'inactive', updated_at = $2 where id = $1 and status = 'pending'`, [m.user_id, now]);
  await audit(q, { actor, action: "membership.reject", entity: "membership", entityId: m.id }, now);
  const b = await q.query<{ name: string }>(`select name from branches where id = $1`, [m.branch_id]);
  return { ...m, branch_name: b.rows[0].name };
}

/** Revoke everything tied to a user's current access: reservations, capture links, pending invitations. */
async function revokeAccess(q: Queryable, user: UserRow, now: Date): Promise<void> {
  await releaseAllForUser(q, user.id, now);
  await q.query(`update invitations set revoked_at = $2 where intended_wa_id = $1 and consumed_at is null and revoked_at is null`, [user.wa_id, now]);
}

/** Transfer: old access ends immediately; historical attribution stays on the original branch (submissions keep branch_id). */
export async function transferEmployee(q: Queryable, user: UserRow, toBranchId: string, actor: string, now: Date): Promise<void> {
  await q.query(`update memberships set status = 'ended', effective_to = $2 where user_id = $1 and status = 'active'`, [user.id, now]);
  await revokeAccess(q, user, now);
  await q.query(
    `insert into memberships (user_id, branch_id, status, source, effective_from, created_at) values ($1,$2,'active','transfer',$3,$3)`,
    [user.id, toBranchId, now],
  );
  await audit(q, { actor, action: "employee.transfer", entity: "user", entityId: user.id, details: { to: toBranchId } }, now);
}

export async function deactivateEmployee(q: Queryable, user: UserRow, actor: string, now: Date): Promise<void> {
  await q.query(`update memberships set status = 'ended', effective_to = $2 where user_id = $1 and status in ('active','pending_approval')`, [user.id, now]);
  await q.query(`update users set status = 'inactive', updated_at = $2 where id = $1`, [user.id, now]);
  await revokeAccess(q, user, now);
  await audit(q, { actor, action: "employee.deactivate", entity: "user", entityId: user.id }, now);
}

export async function optOut(q: Queryable, user: UserRow, now: Date): Promise<void> {
  await q.query(`update users set opted_out = true, updated_at = $2 where id = $1`, [user.id, now]);
  await releaseAllForUser(q, user.id, now);
  await audit(q, { actor: user.id, action: "messaging.opt_out" }, now);
}

export async function optIn(q: Queryable, user: UserRow, now: Date): Promise<void> {
  await q.query(`update users set opted_out = false, messaging_opt_in_at = $2, updated_at = $2 where id = $1`, [user.id, now]);
  await audit(q, { actor: user.id, action: "messaging.opt_in" }, now);
}

export async function listStaff(q: Queryable): Promise<{ id: string; name: string | null; wa_id: string; branch: string | null; status: string; responsibility: string | null; opted_out: boolean }[]> {
  return (
    await q.query(
      `select u.id, u.name, u.wa_id, b.name branch, coalesce(m.status, u.status) status, m.responsibility, u.opted_out
       from users u
       left join lateral (select * from memberships where user_id = u.id and status in ('active','pending_approval') order by created_at desc limit 1) m on true
       left join branches b on b.id = m.branch_id
       where u.role = 'employee' and u.status <> 'declined'
       order by b.name nulls last, u.name`,
    )
  ).rows;
}
