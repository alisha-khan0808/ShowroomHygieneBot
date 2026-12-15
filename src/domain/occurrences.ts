import type { Queryable } from "@/lib/db";
import { localDate, addDays } from "@/lib/time";
import { audit } from "./audit";
import type { OccurrenceRow } from "./types";

export async function recordEvent(
  q: Queryable,
  occId: string,
  actor: string | null,
  action: string,
  now: Date,
  reason: string | null = null,
  details: Record<string, unknown> = {},
): Promise<void> {
  await q.query(
    `insert into occurrence_events (occurrence_id, actor_user_id, action, reason, details, created_at) values ($1,$2,$3,$4,$5,$6)`,
    [occId, actor, action, reason, JSON.stringify(details), now],
  );
}

export async function getOcc(q: Queryable, id: string): Promise<OccurrenceRow | null> {
  return (await q.query<OccurrenceRow>(`select * from occurrences where id = $1`, [id])).rows[0] ?? null;
}

export type ReserveResult =
  | { ok: true; occ: OccurrenceRow; already: boolean }
  | { ok: false; reason: "taken"; holderName: string; occ: OccurrenceRow }
  | { ok: false; reason: "unavailable"; occ: OccurrenceRow | null };

/**
 * Atomic reservation (PRD §5): a single conditional UPDATE, so when two employees start together exactly one wins.
 * Expired reservations are treated as free. Membership and branch state are rechecked inside the same statement.
 */
export async function reserve(q: Queryable, occId: string, userId: string, now: Date, minutes: number): Promise<ReserveResult> {
  const until = new Date(now.getTime() + minutes * 60_000);
  const r = await q.query<OccurrenceRow>(
    `update occurrences o set
        release_state = case when o.state = 'reserved' then o.release_state else o.state end,
        state = 'reserved', reserved_by = $2, reservation_expires_at = $3, revision = o.revision + 1, updated_at = $4
     from branches b
     where o.id = $1 and b.id = o.branch_id and b.active and o.release_at <= $4
       and (o.state in ('pending','retake_required') or (o.state = 'reserved' and o.reservation_expires_at < $4))
       and exists (select 1 from memberships m join users u on u.id = m.user_id
                   where m.user_id = $2 and m.branch_id = o.branch_id and m.status = 'active' and u.status = 'active')
     returning o.*`,
    [occId, userId, until, now],
  );
  if (r.rows[0]) {
    await recordEvent(q, occId, userId, "reserve", now);
    return { ok: true, occ: r.rows[0], already: false };
  }
  const occ = await getOcc(q, occId);
  if (occ && occ.state === "reserved" && occ.reserved_by === userId && occ.reservation_expires_at && occ.reservation_expires_at > now) {
    return { ok: true, occ, already: true };
  }
  if (occ && occ.state === "reserved" && occ.reserved_by) {
    const h = await q.query<{ name: string }>(`select coalesce(name, 'Someone') name from users where id = $1`, [occ.reserved_by]);
    return { ok: false, reason: "taken", holderName: h.rows[0]?.name ?? "Someone", occ };
  }
  return { ok: false, reason: "unavailable", occ };
}

/** Holder releases a reservation; open capture links for it are revoked. */
export async function release(q: Queryable, occId: string, userId: string, now: Date): Promise<OccurrenceRow | null> {
  const r = await q.query<OccurrenceRow>(
    `update occurrences set state = coalesce(release_state, 'pending'), reserved_by = null, reservation_expires_at = null,
        revision = revision + 1, updated_at = $3
     where id = $1 and state = 'reserved' and reserved_by = $2 returning *`,
    [occId, userId, now],
  );
  if (!r.rows[0]) return null;
  await q.query(`update capture_sessions set revoked_at = $3 where occurrence_id = $1 and user_id = $2 and consumed_at is null and revoked_at is null`, [occId, userId, now]);
  await recordEvent(q, occId, userId, "release", now);
  return r.rows[0];
}

/** Release every reservation a user holds (transfer, deactivation, opt-out). Verifying work is left to finish. */
export async function releaseAllForUser(q: Queryable, userId: string, now: Date): Promise<void> {
  const r = await q.query<{ id: string }>(
    `update occurrences set state = coalesce(release_state, 'pending'), reserved_by = null, reservation_expires_at = null,
        revision = revision + 1, updated_at = $2
     where state = 'reserved' and reserved_by = $1 returning id`,
    [userId, now],
  );
  for (const o of r.rows) await recordEvent(q, o.id, userId, "release", now, "access revoked");
  await q.query(`update capture_sessions set revoked_at = $2 where user_id = $1 and consumed_at is null and revoked_at is null`, [userId, now]);
}

/** Expire abandoned reservations. Returns the rows so holders can be told. */
export async function expireReservations(q: Queryable, now: Date): Promise<(OccurrenceRow & { prev_holder: string })[]> {
  const r = await q.query<OccurrenceRow & { prev_holder: string }>(
    `with expired as (
       select id, reserved_by from occurrences where state = 'reserved' and reservation_expires_at < $1 for update skip locked)
     update occurrences o set state = coalesce(o.release_state, 'pending'), reserved_by = null, reservation_expires_at = null,
        revision = o.revision + 1, updated_at = $1
     from expired e where o.id = e.id
     returning o.*, e.reserved_by as prev_holder`,
    [now],
  );
  for (const o of r.rows) {
    await q.query(`update capture_sessions set revoked_at = $2 where occurrence_id = $1 and consumed_at is null and revoked_at is null`, [o.id, now]);
    await recordEvent(q, o.id, null, "reservation_expired", now);
  }
  return r.rows;
}

/** Extend the effective deadline. Bumps deadline_rev so obsolete reminders/escalations are replaced. */
export async function extendDeadline(q: Queryable, occId: string, newDue: Date, actor: string, reason: string | null, now: Date): Promise<OccurrenceRow | null> {
  const before = await getOcc(q, occId);
  if (!before || ["completed", "cancelled"].includes(before.state)) return null;
  const r = await q.query<OccurrenceRow>(
    `update occurrences set due_at = $2, deadline_rev = deadline_rev + 1, reminder_stage = 0, revision = revision + 1, updated_at = $3
     where id = $1 and state not in ('completed','cancelled') returning *`,
    [occId, newDue, now],
  );
  if (!r.rows[0]) return null;
  await recordEvent(q, occId, actor, "extend_deadline", now, reason, { from: before.due_at, to: newDue });
  await audit(q, { actor, action: "occurrence.extend", entity: "occurrence", entityId: occId, reason }, now);
  return r.rows[0];
}

/** Owner reopens completed work: previous acceptance is superseded, attempts stay immutable. */
export async function reopen(q: Queryable, occId: string, actor: string, reason: string, now: Date): Promise<OccurrenceRow | null> {
  const prev = (await q.query<{ accepted_submission_id: string | null }>(`select accepted_submission_id from occurrences where id = $1 and state = 'completed' for update`, [occId])).rows[0];
  if (!prev) return null;
  const r = await q.query<OccurrenceRow>(
    `update occurrences set state = 'pending', accepted_submission_id = null, completed_at = null, completed_late = null,
        manual_approval = false, unsuccessful_attempts = 0, retake_reason = null, release_state = null,
        reminder_stage = 0, revision = revision + 1, updated_at = $2
     where id = $1 and state = 'completed' returning *`,
    [occId, now],
  );
  const occ = r.rows[0];
  if (!occ) return null;
  if (prev.accepted_submission_id) await q.query(`update submissions set status = 'superseded' where id = $1`, [prev.accepted_submission_id]);
  await recordEvent(q, occId, actor, "reopen", now, reason, { superseded: prev.accepted_submission_id });
  await audit(q, { actor, action: "occurrence.reopen", entity: "occurrence", entityId: occId, reason }, now);
  return occ;
}

export async function cancelOcc(q: Queryable, occId: string, actor: string, reason: string, now: Date): Promise<OccurrenceRow | null> {
  const r = await q.query<OccurrenceRow>(
    `update occurrences set state = 'cancelled', cancelled_at = $3, cancel_reason = $2, reserved_by = null, reservation_expires_at = null,
        revision = revision + 1, updated_at = $3
     where id = $1 and state in ('pending','reserved','retake_required','needs_review') returning *`,
    [occId, reason, now],
  );
  if (!r.rows[0]) return null;
  await q.query(`update capture_sessions set revoked_at = $2 where occurrence_id = $1 and consumed_at is null and revoked_at is null`, [occId, now]);
  await recordEvent(q, occId, actor, "cancel", now, reason);
  await audit(q, { actor, action: "occurrence.cancel", entity: "occurrence", entityId: occId, reason }, now);
  return r.rows[0];
}

/** Owner approves a submission under review. Recorded distinctly as a manual approval. */
export async function approveReview(q: Queryable, occId: string, actor: string, reason: string, now: Date): Promise<{ occ: OccurrenceRow; submitterId: string } | null> {
  const sub = (
    await q.query<{ id: string; receipt_at: Date; submitter_id: string }>(
      `select s.id, s.receipt_at, s.submitter_id from submissions s join occurrences o on o.id = s.occurrence_id
       where s.occurrence_id = $1 and s.status = 'needs_review' and o.state = 'needs_review'
       order by s.receipt_at desc limit 1 for update`,
      [occId],
    )
  ).rows[0];
  if (!sub) return null;
  await q.query(`update submissions set status = 'approved_manual', reviewed_by = $2, reviewed_at = $3, review_note = $4 where id = $1`, [sub.id, actor, now, reason]);
  const r = await q.query<OccurrenceRow>(
    `update occurrences set state = 'completed', accepted_submission_id = $2, completed_at = $3, completed_late = ($3 > due_at),
        manual_approval = true, reserved_by = null, reservation_expires_at = null, revision = revision + 1, updated_at = $4
     where id = $1 and state = 'needs_review' returning *`,
    [occId, sub.id, sub.receipt_at, now],
  );
  await recordEvent(q, occId, actor, "approve_manual", now, reason, { submission: sub.id });
  await audit(q, { actor, action: "review.approve", entity: "occurrence", entityId: occId, reason }, now);
  return { occ: r.rows[0], submitterId: sub.submitter_id };
}

/** Owner requests a retake: the task is released for any authorised employee to retry. */
export async function requestRetake(q: Queryable, occId: string, actor: string, reason: string, now: Date): Promise<{ occ: OccurrenceRow; submitterId: string | null } | null> {
  const r = await q.query<OccurrenceRow>(
    `update occurrences set state = 'retake_required', retake_reason = $2, reserved_by = null, reservation_expires_at = null,
        release_state = null, reminder_stage = 0, revision = revision + 1, updated_at = $3
     where id = $1 and state = 'needs_review' returning *`,
    [occId, reason, now],
  );
  if (!r.rows[0]) return null;
  const s = await q.query<{ submitter_id: string }>(
    `update submissions set status = 'retake_required', reviewed_by = $2, reviewed_at = $3, review_note = $4
     where id = (select id from submissions where occurrence_id = $1 and status = 'needs_review' order by receipt_at desc limit 1)
     returning submitter_id`,
    [occId, actor, now, reason],
  );
  await recordEvent(q, occId, actor, "retake_requested", now, reason);
  await audit(q, { actor, action: "review.retake", entity: "occurrence", entityId: occId, reason }, now);
  return { occ: r.rows[0], submitterId: s.rows[0]?.submitter_id ?? null };
}

/**
 * Current checklist for a branch: released work for today plus anything still open from the last two days.
 * Always read live; old WhatsApp messages are only snapshots.
 */
export async function branchChecklist(q: Queryable, branchId: string, now: Date, tz: string): Promise<(OccurrenceRow & { holder_name: string | null })[]> {
  const today = localDate(now, tz);
  return (
    await q.query(
      `select o.*, u.name holder_name from occurrences o left join users u on u.id = o.reserved_by
       where o.branch_id = $1 and o.release_at <= $2 and o.state <> 'cancelled'
         and (o.service_date = $3 or (o.state not in ('completed') and o.service_date >= $4))
       order by (o.state = 'completed'), o.due_at, o.title`,
      [branchId, now, today, addDays(today, -2)],
    )
  ).rows;
}
