import type { Ctx } from "@/providers";
import type { Queryable } from "@/lib/db";
import { enqueueMessage } from "@/jobs/queue";
import type { OutMsg } from "@/providers/whatsapp";
import type { Lang } from "@/i18n/messages";
import type { UserRow } from "@/domain/types";
import { getSettings, type Settings } from "@/domain/settings";

/** Per-inbound-message context. Replies are keyed by the inbound event so a retried event never double-replies. */
export class Session {
  private seq = 0;
  private settingsCache: Settings | null = null;
  constructor(
    public ctx: Ctx,
    public eventKey: string,
    public waId: string,
    public user: UserRow | null,
  ) {}

  get lang(): Lang {
    return this.user?.language ?? "en";
  }
  get now(): Date {
    return this.ctx.clock.now();
  }
  async settings(): Promise<Settings> {
    return (this.settingsCache ??= await getSettings(this.ctx.db));
  }

  async reply(msg: OutMsg | string, q: Queryable = this.ctx.db): Promise<void> {
    const m: OutMsg = typeof msg === "string" ? { type: "text", text: msg } : msg;
    await enqueueMessage(q, { key: `reply:${this.eventKey}:${this.seq++}`, userId: this.user?.id ?? null, waId: this.waId, kind: "reply", msg: m, now: this.now });
  }
}

// ---------------------------------------------------------------------------
// Multi-step conversation state
// ---------------------------------------------------------------------------
export interface Conversation {
  step: string;
  data: Record<string, any>;
}

const CONV_TTL_MS = 30 * 60_000;

export async function getConv(q: Queryable, userId: string, now: Date): Promise<Conversation | null> {
  const r = await q.query<Conversation>(`select step, data from conversations where user_id = $1 and expires_at > $2`, [userId, now]);
  return r.rows[0] ?? null;
}

export async function setConv(q: Queryable, userId: string, step: string, data: Record<string, unknown>, now: Date, ttlMs = CONV_TTL_MS): Promise<void> {
  await q.query(
    `insert into conversations (user_id, step, data, expires_at, updated_at) values ($1,$2,$3,$4,$5)
     on conflict (user_id) do update set step = excluded.step, data = excluded.data, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
    [userId, step, JSON.stringify(data), new Date(now.getTime() + ttlMs), now],
  );
}

export async function clearConv(q: Queryable, userId: string): Promise<void> {
  await q.query(`delete from conversations where user_id = $1`, [userId]);
}
