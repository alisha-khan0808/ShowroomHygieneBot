import type { Ctx } from "@/providers";
import { t } from "@/i18n/messages";
import { errMsg, log } from "@/lib/log";
import { localDate, localHHMM } from "@/lib/time";
import { operatorAlert } from "@/domain/audit";
import { cleanupExpiredEvidence, reconcileStorage } from "@/domain/evidence";
import { expireReservations } from "@/domain/occurrences";
import { runReminders, sendReleaseNotices } from "@/domain/reminders";
import { maybeSendDailyReport } from "@/domain/reports";
import { generateOccurrences } from "@/domain/scheduling";
import { getSettings } from "@/domain/settings";
import { getUser, sendTo } from "@/domain/users";
import { RetryLater, runVerification } from "@/domain/verification";
import { lang } from "@/domain/types";
import { handleInbound } from "@/bot/router";
import { parseWebhook, type Inbound } from "@/bot/webhook";
import { applyDeliveryStatus, drainOutbound } from "./outbound";
import { completeJob, enqueueJob, failJob, leaseJobs, type JobRow } from "./queue";

// ---------------------------------------------------------------------------
// Webhook ingestion: persist unique events, enqueue processing, acknowledge promptly.
// ---------------------------------------------------------------------------
export async function ingestWebhook(ctx: Ctx, body: unknown): Promise<{ accepted: number; duplicates: number }> {
  const now = ctx.clock.now();
  const { messages, statuses } = parseWebhook(body);
  let accepted = 0;
  let duplicates = 0;
  for (const m of messages) {
    const inserted = await ctx.db.tx(async (q) => {
      const r = await q.query<{ id: string }>(
        `insert into inbound_events (provider_key, wa_from, kind, payload, received_at) values ($1,$2,$3,$4,$5)
         on conflict (provider_key) do nothing returning id`,
        [m.key, m.from, m.kind, JSON.stringify(m), now],
      );
      if (!r.rows[0]) return false;
      await enqueueJob(q, "inbound", { eventId: r.rows[0].id }, now, { uniqueKey: `inbound:${r.rows[0].id}`, maxAttempts: 3 });
      return true;
    });
    if (inserted) accepted++;
    else duplicates++;
  }
  for (const s of statuses) await applyDeliveryStatus(ctx, s.id, s.status, s.error);
  return { accepted, duplicates };
}

async function processInbound(ctx: Ctx, eventId: string): Promise<void> {
  const ev = (await ctx.db.query<{ payload: Inbound | null; processed_at: Date | null }>(`select payload, processed_at from inbound_events where id = $1`, [eventId])).rows[0];
  if (!ev || ev.processed_at || !ev.payload) return;
  await handleInbound(ctx, ev.payload);
  // Minimise retention: keep only the event key and kind once processed.
  await ctx.db.query(`update inbound_events set processed_at = $2, status = 'processed', payload = null where id = $1`, [eventId, ctx.clock.now()]);
}

// ---------------------------------------------------------------------------
// Job dispatch
// ---------------------------------------------------------------------------
async function runJob(ctx: Ctx, job: JobRow): Promise<void> {
  switch (job.type) {
    case "inbound":
      return processInbound(ctx, job.payload.eventId);
    case "verify":
      return runVerification(ctx, job.payload.submissionId, job.attempts, job.max_attempts);
    case "reconcile_storage":
      await reconcileStorage(ctx);
      return;
    default:
      throw new Error(`unknown job type ${job.type}`);
  }
}

export async function drainJobs(ctx: Ctx, deadline: number): Promise<number> {
  let done = 0;
  while (Date.now() < deadline) {
    const batch = await leaseJobs(ctx.db, ctx.clock.now(), 5);
    if (!batch.length) break;
    for (const job of batch) {
      try {
        await runJob(ctx, job);
        await completeJob(ctx.db, job.id, ctx.clock.now());
        done++;
      } catch (e) {
        const outcome = await failJob(ctx.db, job, errMsg(e), ctx.clock.now());
        if (!(e instanceof RetryLater)) log.error("job failed", { type: job.type, id: job.id, error: errMsg(e) });
        if (outcome === "dead") {
          await operatorAlert(ctx.db, `job_dead:${job.id}`, "job_exhausted", `Job ${job.type}#${job.id} moved to review queue: ${errMsg(e)}`, ctx.clock.now());
          if (job.type === "inbound") await ctx.db.query(`update inbound_events set status = 'failed' where id = $1`, [job.payload.eventId]);
        }
      }
    }
  }
  return done;
}

// ---------------------------------------------------------------------------
// Scheduler tick (every minute)
// ---------------------------------------------------------------------------
export async function tick(ctx: Ctx): Promise<Record<string, number | boolean>> {
  const now = ctx.clock.now();
  const st = await getSettings(ctx.db);
  const tz = st.timezone;
  const out: Record<string, number | boolean> = {};
  const step = async (name: string, fn: () => Promise<number | boolean>) => {
    try {
      out[name] = await fn();
    } catch (e) {
      out[name] = -1;
      log.error("tick step failed", { step: name, error: errMsg(e) });
      await operatorAlert(ctx.db, `tick:${name}:${now.toISOString().slice(0, 13)}`, "tick_failure", `Scheduler step ${name} failed: ${errMsg(e)}`, now).catch(() => undefined);
    }
  };
  await step("generated", () => generateOccurrences(ctx.db, now, tz));
  await step("expired", async () => {
    const rows = await ctx.db.tx((q) => expireReservations(q, now));
    for (const o of rows) {
      const u = await getUser(ctx.db, o.prev_holder);
      if (u) await sendTo(ctx.db, u, "reminder", { type: "text", text: t(lang(u), "reservation_expired", { title: o.title }) }, `resexp:${o.id}:${o.revision}`, now);
    }
    return rows.length;
  });
  await step("released", () => ctx.db.tx((q) => sendReleaseNotices(q, now, tz)));
  await step("reminders", async () => {
    const r = await ctx.db.tx((q) => runReminders(q, now, tz));
    return r.employee + r.owner;
  });
  await step("report", () => maybeSendDailyReport(ctx));
  await step("evidence_deleted", async () => (await cleanupExpiredEvidence(ctx)).deleted);
  await step("reconcile", async () => {
    if (localHHMM(now, tz) < "03:00") return false;
    return enqueueJob(ctx.db, "reconcile_storage", {}, now, { uniqueKey: `reconcile:${localDate(now, tz)}`, maxAttempts: 3 });
  });
  await step("confirmations_expired", async () => (await ctx.db.query(`update confirmations set status = 'expired' where status = 'pending' and expires_at <= $1`, [now])).rowCount);
  return out;
}

/** One worker invocation: optional tick, then due jobs and outbound messages within a time budget. */
export async function runWorker(ctx: Ctx, opts: { tick?: boolean; budgetMs?: number } = {}): Promise<Record<string, unknown>> {
  const deadline = Date.now() + (opts.budgetMs ?? 45_000);
  const result: Record<string, unknown> = {};
  if (opts.tick) result.tick = await tick(ctx);
  let jobs = 0;
  let sent = 0;
  // Interleave: processing a job usually queues replies; verification results queue more messages.
  for (let i = 0; i < 20 && Date.now() < deadline; i++) {
    const j = await drainJobs(ctx, deadline);
    const s = await drainOutbound(ctx);
    jobs += j;
    sent += s;
    if (!j && !s) break;
  }
  result.jobs = jobs;
  result.sent = sent;
  return result;
}
