import type { Queryable } from "@/lib/db";
import type { OutMsg } from "@/providers/whatsapp";

export interface JobRow {
  id: number;
  type: string;
  payload: any;
  attempts: number;
  max_attempts: number;
}

export async function enqueueJob(
  q: Queryable,
  type: string,
  payload: Record<string, unknown>,
  now: Date,
  opts: { uniqueKey?: string; runAt?: Date; maxAttempts?: number } = {},
): Promise<boolean> {
  const r = await q.query(
    `insert into jobs (type, payload, unique_key, run_at, max_attempts, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$6) on conflict (unique_key) do nothing`,
    [type, JSON.stringify(payload), opts.uniqueKey ?? null, opts.runAt ?? now, opts.maxAttempts ?? 5, now],
  );
  return r.rowCount > 0;
}

/** Lease due jobs in a small batch. Expired leases (crashed workers) are re-leased. */
export async function leaseJobs(q: Queryable, now: Date, limit = 5, leaseMs = 120_000): Promise<JobRow[]> {
  const r = await q.query<JobRow>(
    `update jobs set state = 'running', attempts = attempts + 1, lease_until = $2, updated_at = $1
     where id in (
       select id from jobs
       where (state = 'queued' and run_at <= $1) or (state = 'running' and lease_until < $1)
       order by run_at, id limit $3 for update skip locked)
     returning id, type, payload, attempts, max_attempts`,
    [now, new Date(now.getTime() + leaseMs), limit],
  );
  return r.rows;
}

export async function completeJob(q: Queryable, id: number, now: Date): Promise<void> {
  await q.query(`update jobs set state = 'done', lease_until = null, updated_at = $2 where id = $1`, [id, now]);
}

/** Retry with exponential backoff; exhausted jobs go to the review queue (state 'dead'). */
export async function failJob(q: Queryable, job: JobRow, error: string, now: Date): Promise<"retry" | "dead"> {
  if (job.attempts >= job.max_attempts) {
    await q.query(`update jobs set state = 'dead', last_error = $2, lease_until = null, updated_at = $3 where id = $1`, [job.id, error.slice(0, 500), now]);
    return "dead";
  }
  const backoff = Math.min(15_000 * 2 ** (job.attempts - 1), 15 * 60_000);
  await q.query(
    `update jobs set state = 'queued', last_error = $2, run_at = $3, lease_until = null, updated_at = $4 where id = $1`,
    [job.id, error.slice(0, 500), new Date(now.getTime() + backoff), now],
  );
  return "retry";
}

export type MessageKind =
  | "reply" // in-session reply to an inbound message
  | "checklist"
  | "reminder"
  | "approval"
  | "escalation"
  | "daily_summary"
  | "result"
  | "system";

/** Transactional outbox: messages are written in the same transaction as the state change they describe. */
export async function enqueueMessage(
  q: Queryable,
  m: { key: string; userId: string | null; waId: string; kind: MessageKind; msg: OutMsg; now: Date; dueAt?: Date },
): Promise<boolean> {
  const r = await q.query(
    `insert into outbound_messages (logical_key, user_id, wa_id, kind, payload, due_at, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$7) on conflict (logical_key) do nothing`,
    [m.key, m.userId, m.waId, m.kind, JSON.stringify(m.msg), m.dueAt ?? m.now, m.now],
  );
  return r.rowCount > 0;
}
