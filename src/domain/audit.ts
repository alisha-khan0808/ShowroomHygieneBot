import type { Queryable } from "@/lib/db";

export interface AuditInput {
  actor: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  reason?: string | null;
  details?: Record<string, unknown>;
}

/** Privileged changes, reviews, evidence access and denials. Never include raw tokens, photos or exact GPS. */
export async function audit(q: Queryable, a: AuditInput, now: Date): Promise<void> {
  await q.query(
    `insert into audit_events (actor_user_id, action, entity, entity_id, reason, details, created_at) values ($1,$2,$3,$4,$5,$6,$7)`,
    [a.actor, a.action, a.entity ?? null, a.entityId ?? null, a.reason ?? null, JSON.stringify(a.details ?? {}), now],
  );
}

export async function operatorAlert(q: Queryable, key: string, kind: string, message: string, now: Date): Promise<void> {
  await q.query(
    `insert into operator_alerts (key, kind, message, created_at) values ($1,$2,$3,$4) on conflict (key) do nothing`,
    [key, kind, message, now],
  );
}
