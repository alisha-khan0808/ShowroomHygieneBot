import type { Ctx } from "@/providers";
import { SendError, msgText, type OutMsg } from "@/providers/whatsapp";
import { operatorAlert } from "@/domain/audit";
import { errMsg, log } from "@/lib/log";
import type { Lang } from "@/i18n/messages";
import type { MessageKind } from "./queue";

const WINDOW_MS = 24 * 60 * 60_000;
const MAX_SEND_ATTEMPTS = 5;

/**
 * Approved template register for proactive messages outside the 24-hour customer-service window.
 * Each template has a single body variable carrying the localised text (flattened: Meta forbids newlines in params).
 * See docs/templates.md. Hinglish copy is registered under en_IN; verify availability with Meta before launch.
 */
export const TEMPLATE_REGISTER: Partial<Record<MessageKind, string>> = {
  checklist: "hygiene_checklist",
  reminder: "hygiene_reminder",
  approval: "hygiene_approval",
  escalation: "hygiene_escalation",
  daily_summary: "hygiene_daily_summary",
  result: "hygiene_result",
};
export const TEMPLATE_LANG: Record<Lang, string> = { en: "en", hi: "hi", hinglish: "en_IN", mr: "mr" };

function asTemplate(kind: MessageKind, lang: Lang, msg: OutMsg): OutMsg | null {
  const name = TEMPLATE_REGISTER[kind];
  if (!name) return null;
  const flat = msgText(msg).replace(/\s*\n+\s*/g, " · ").replace(/\s{4,}/g, "   ").slice(0, 1000);
  return { type: "template", name, lang: TEMPLATE_LANG[lang], params: [flat] };
}

interface OutRow {
  id: string;
  user_id: string | null;
  wa_id: string;
  kind: MessageKind;
  payload: OutMsg;
  attempts: number;
}

/** Send due outbound messages. Safe to run concurrently (rows are leased with SKIP LOCKED). */
export async function drainOutbound(ctx: Ctx, limit = 20): Promise<number> {
  const now = ctx.clock.now();
  // Crashed mid-send: we cannot know whether Meta accepted it. Flag instead of resending.
  const stuck = await ctx.db.query<{ id: string; logical_key: string }>(
    `update outbound_messages set state = 'ambiguous', last_error = 'lease expired during send', updated_at = $1
     where state = 'sending' and lease_until < $1 returning id, logical_key`,
    [now],
  );
  for (const s of stuck.rows) await operatorAlert(ctx.db, `ambiguous:${s.id}`, "ambiguous_send", `Outbound ${s.logical_key} may or may not have been delivered`, now);

  const leased = await ctx.db.query<OutRow>(
    `update outbound_messages set state = 'sending', attempts = attempts + 1, lease_until = $2, updated_at = $1
     where id in (select id from outbound_messages where state = 'queued' and due_at <= $1 order by due_at, created_at limit $3 for update skip locked)
     returning id, user_id, wa_id, kind, payload, attempts`,
    [now, new Date(now.getTime() + 60_000), limit],
  );
  // Preserve creation order within a batch so multi-part messages arrive in sequence.
  const rows = leased.rows;
  let sent = 0;
  for (const row of rows) {
    const user = row.user_id
      ? (await ctx.db.query<{ opted_out: boolean; last_inbound_at: Date | null; language: Lang | null }>(
          `select opted_out, last_inbound_at, language from users where id = $1`,
          [row.user_id],
        )).rows[0]
      : undefined;
    if (user?.opted_out && row.kind !== "system") {
      await ctx.db.query(`update outbound_messages set state = 'skipped', last_error = 'opted out', updated_at = $2 where id = $1`, [row.id, now]);
      continue;
    }
    let msg: OutMsg = row.payload;
    const inWindow = user?.last_inbound_at ? now.getTime() - new Date(user.last_inbound_at).getTime() < WINDOW_MS : false;
    if (!inWindow) {
      const tpl = asTemplate(row.kind, user?.language ?? "en", msg);
      if (tpl) msg = tpl;
    }
    try {
      const { providerMessageId } = await ctx.wa.send(row.wa_id, msg);
      await ctx.db.query(
        `update outbound_messages set state = 'sent', provider_message_id = $2, sent_at = $3, lease_until = null, last_error = null, updated_at = $3 where id = $1`,
        [row.id, providerMessageId, now],
      );
      sent++;
    } catch (e) {
      const kind = e instanceof SendError ? e.kind : "transient";
      const error = errMsg(e).slice(0, 300);
      if (kind === "ambiguous") {
        await ctx.db.query(`update outbound_messages set state = 'ambiguous', last_error = $2, updated_at = $3 where id = $1`, [row.id, error, now]);
        await operatorAlert(ctx.db, `ambiguous:${row.id}`, "ambiguous_send", `Outbound ${row.id} outcome unknown: ${error}`, now);
      } else if (kind === "transient" && row.attempts < MAX_SEND_ATTEMPTS) {
        const backoff = Math.min(30_000 * 2 ** (row.attempts - 1), 10 * 60_000);
        await ctx.db.query(
          `update outbound_messages set state = 'queued', last_error = $2, due_at = $3, lease_until = null, updated_at = $4 where id = $1`,
          [row.id, error, new Date(now.getTime() + backoff), now],
        );
      } else {
        await ctx.db.query(`update outbound_messages set state = 'failed', last_error = $2, updated_at = $3 where id = $1`, [row.id, error, now]);
        await operatorAlert(ctx.db, `send_failed:${row.id}`, "delivery_failure", `Outbound ${row.kind} to user ${row.user_id ?? "?"} failed: ${error}`, now);
      }
      log.warn("outbound send failed", { id: row.id, kind, error });
    }
  }
  return sent;
}

/** Reconcile delivery callbacks from the webhook. */
export async function applyDeliveryStatus(ctx: Ctx, providerMessageId: string, status: string, errorText: string | null): Promise<void> {
  const now = ctx.clock.now();
  const map: Record<string, string> = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" };
  const state = map[status];
  if (!state) return;
  const r = await ctx.db.query<{ id: string; kind: string }>(
    `update outbound_messages set state = $2, last_error = coalesce($3, last_error), updated_at = $4
     where provider_message_id = $1 and not (state = 'read' and $2 <> 'failed') returning id, kind`,
    [providerMessageId, state, errorText, now],
  );
  if (state === "failed" && r.rows[0]) {
    await operatorAlert(ctx.db, `delivery_failed:${r.rows[0].id}`, "delivery_failure", `WhatsApp reported failure for ${r.rows[0].kind}: ${errorText ?? ""}`, now);
  }
}
