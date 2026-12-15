import type { Queryable } from "@/lib/db";
import { enqueueMessage, type MessageKind } from "@/jobs/queue";
import type { OutMsg } from "@/providers/whatsapp";
import type { BranchRow, UserRow } from "./types";

export function normalizeWa(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  // Indian 10-digit mobile without country code.
  return digits.length === 10 ? `91${digits}` : digits;
}

export async function findUserByWa(q: Queryable, waId: string): Promise<UserRow | null> {
  return (await q.query<UserRow>(`select * from users where wa_id = $1`, [normalizeWa(waId)])).rows[0] ?? null;
}

export async function getUser(q: Queryable, id: string): Promise<UserRow | null> {
  return (await q.query<UserRow>(`select * from users where id = $1`, [id])).rows[0] ?? null;
}

export async function activeOwners(q: Queryable): Promise<UserRow[]> {
  return (await q.query<UserRow>(`select * from users where role = 'owner' and status = 'active' order by created_at`)).rows;
}

export async function isActiveOwner(q: Queryable, userId: string): Promise<boolean> {
  return (await q.query(`select 1 from users where id = $1 and role = 'owner' and status = 'active'`, [userId])).rowCount > 0;
}

/** The single active branch membership for an employee (v1), or null. */
export async function activeBranchFor(q: Queryable, userId: string): Promise<BranchRow | null> {
  return (
    (
      await q.query<BranchRow>(
        `select b.* from memberships m join branches b on b.id = m.branch_id
         where m.user_id = $1 and m.status = 'active' and b.active`,
        [userId],
      )
    ).rows[0] ?? null
  );
}

/** Employees who may receive branch notifications: active membership, active account, notice accepted, not opted out. */
export async function notifiableEmployees(q: Queryable, branchId: string): Promise<UserRow[]> {
  return (
    await q.query<UserRow>(
      `select u.* from memberships m join users u on u.id = m.user_id join branches b on b.id = m.branch_id
       where m.branch_id = $1 and m.status = 'active' and b.active and u.status = 'active' and not u.opted_out
             and u.notice_accepted_at is not null and u.role = 'employee'
       order by u.name`,
      [branchId],
    )
  ).rows;
}

export async function sendTo(
  q: Queryable,
  user: Pick<UserRow, "id" | "wa_id">,
  kind: MessageKind,
  msg: OutMsg,
  key: string,
  now: Date,
): Promise<boolean> {
  return enqueueMessage(q, { key, userId: user.id, waId: user.wa_id, kind, msg, now });
}

export async function sendToOwners(q: Queryable, kind: MessageKind, build: (owner: UserRow) => OutMsg, key: string, now: Date): Promise<void> {
  for (const o of await activeOwners(q)) {
    if (o.opted_out) continue;
    await sendTo(q, o, kind, build(o), `${key}:${o.id}`, now);
  }
}
