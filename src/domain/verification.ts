import type { Ctx } from "@/providers";
import type { Queryable } from "@/lib/db";
import { AiUnavailableError, type VisionResult } from "@/providers/ai";
import { t, type Lang } from "@/i18n/messages";
import { fmtTime } from "@/lib/time";
import { hamming, SIMILAR_MAX_DISTANCE } from "./image";
import { recordEvent } from "./occurrences";
import { getSettings } from "./settings";
import { activeOwners, getUser, sendTo } from "./users";
import type { OccurrenceRow, UserRow } from "./types";
import { lang } from "./types";

interface SubRow {
  id: string;
  occurrence_id: string;
  submitter_id: string;
  branch_id: string;
  receipt_at: Date;
  status: string;
}
interface EvRow {
  id: string;
  object_key: string;
  sha256: string | null;
  dhash: string | null;
}
interface VrRow {
  location_check: string;
  reuse_check: string | null;
  reuse_ref: string | null;
  area: string | null;
  quality: string | null;
  cleanliness: string | null;
  observations: string[] | null;
  suggested_action: string | null;
  ai_attempts: number;
}

export type RetakeCode = "outside" | "wrong_area" | "unusable" | "dirty" | "uncertain";
export type ReviewCode = "reuse" | "location" | "attempts" | "ai";

export class RetryLater extends Error {}

/** Exact and perceptual hash comparison against retained photos from *other* occurrences. */
async function reuseCheck(q: Queryable, ev: EvRow, occId: string): Promise<{ result: "none" | "exact" | "similar"; ref: string | null }> {
  if (ev.sha256) {
    const ex = await q.query<{ id: string }>(
      `select id from evidence where sha256 = $1 and occurrence_id <> $2 and deleted_at is null and id <> $3 limit 1`,
      [ev.sha256, occId, ev.id],
    );
    if (ex.rows[0]) return { result: "exact", ref: ex.rows[0].id };
  }
  if (ev.dhash) {
    const cands = await q.query<{ id: string; dhash: string }>(
      `select id, dhash from evidence where dhash is not null and occurrence_id <> $1 and deleted_at is null and id <> $2`,
      [occId, ev.id],
    );
    for (const c of cands.rows) if (hamming(c.dhash, ev.dhash) <= SIMILAR_MAX_DISTANCE) return { result: "similar", ref: c.id };
  }
  return { result: "none", ref: null };
}

export function retakeText(l: Lang, code: RetakeCode, occ: Pick<OccurrenceRow, "expected_area">, vr?: Partial<VisionResult> | null): string {
  switch (code) {
    case "outside":
      return t(l, "reason_outside");
    case "wrong_area":
      return t(l, "reason_wrong_area", { area: occ.expected_area });
    case "unusable":
      return t(l, "reason_unusable");
    case "uncertain":
      return t(l, "reason_uncertain");
    case "dirty":
      // Model observations are in English; they are short factual descriptions.
      return t(l, "reason_dirty", { observations: (vr?.observations ?? []).join(" "), action: vr?.suggested_action ?? "" }).trim();
  }
}

function reviewText(l: Lang, code: ReviewCode, attempts: number): string {
  switch (code) {
    case "reuse":
      return t(l, "reason_review_reuse");
    case "location":
      return t(l, "reason_review_location");
    case "attempts":
      return t(l, "reason_review_attempts", { n: attempts });
    case "ai":
      return t(l, "reason_review_ai");
  }
}

/**
 * Verification worker for one attempt (job "verify"). Basic checks first, then the vision review.
 * Only match + usable + clear with passing basic checks completes work automatically.
 * Provider outages raise RetryLater (technical retry) until the final job attempt, then route to owner review.
 */
export async function runVerification(ctx: Ctx, submissionId: string, jobAttempt: number, maxAttempts: number): Promise<void> {
  const sub = (await ctx.db.query<SubRow>(`select * from submissions where id = $1`, [submissionId])).rows[0];
  if (!sub || sub.status !== "verifying") return; // idempotent
  const ev = (await ctx.db.query<EvRow>(`select id, object_key, sha256, dhash from evidence where submission_id = $1`, [submissionId])).rows[0];
  const occ = (await ctx.db.query<OccurrenceRow>(`select * from occurrences where id = $1`, [sub.occurrence_id])).rows[0];
  let vr = (await ctx.db.query<VrRow>(`select * from verification_results where submission_id = $1`, [submissionId])).rows[0];
  const settings = await getSettings(ctx.db);

  if (vr.reuse_check == null) {
    const reuse = await reuseCheck(ctx.db, ev, occ.id);
    await ctx.db.query(`update verification_results set reuse_check = $2, reuse_ref = $3, updated_at = $4 where submission_id = $1`, [submissionId, reuse.result, reuse.ref, ctx.clock.now()]);
    vr = { ...vr, reuse_check: reuse.result, reuse_ref: reuse.ref };
  }

  type Decision = { kind: "accept" } | { kind: "retake"; code: RetakeCode; visual: boolean } | { kind: "review"; code: ReviewCode };
  let decision: Decision;
  let vision: (VisionResult & { model: string }) | null = null;

  if (vr.location_check === "fail") decision = { kind: "retake", code: "outside", visual: false };
  else if (vr.location_check === "uncertain") decision = { kind: "review", code: "location" };
  else if (vr.reuse_check === "exact" || vr.reuse_check === "similar") decision = { kind: "review", code: "reuse" };
  // AI photo check switched off (PHOTO_AI_CHECK): live capture, time, location and reuse checks have all passed.
  else if (!ctx.config.ai.photoCheck) decision = { kind: "accept" };
  else {
    const jpeg = await ctx.storage.get(ev.object_key);
    if (!jpeg) throw new Error("evidence object missing");
    try {
      vision = await ctx.ai.reviewImage({ jpeg, title: occ.title, expectedArea: occ.expected_area, criteria: occ.criteria });
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      await ctx.db.query(`update verification_results set ai_attempts = ai_attempts + 1, updated_at = $2 where submission_id = $1`, [submissionId, ctx.clock.now()]);
      if (jobAttempt < maxAttempts) throw new RetryLater(e.message);
      vision = null;
    }
    if (!vision) decision = { kind: "review", code: "ai" };
    else if (vision.quality === "unusable") decision = { kind: "retake", code: "unusable", visual: true };
    else if (vision.area === "mismatch") decision = { kind: "retake", code: "wrong_area", visual: true };
    else if (vision.cleanliness === "issue") decision = { kind: "retake", code: "dirty", visual: true };
    else if (vision.area === "uncertain" || vision.cleanliness === "uncertain") decision = { kind: "retake", code: "uncertain", visual: true };
    else decision = { kind: "accept" };
  }

  // Repeated unsuccessful visual attempts go to owner review instead of another retake.
  if (decision.kind === "retake" && decision.visual && occ.unsuccessful_attempts + 1 >= settings.review_threshold) {
    decision = { kind: "review", code: "attempts" };
  }

  const now = ctx.clock.now();
  const submitter = (await getUser(ctx.db, sub.submitter_id)) as UserRow;
  const ul = lang(submitter);

  await ctx.db.tx(async (q) => {
    const still = await q.query(`select 1 from submissions where id = $1 and status = 'verifying' for update`, [submissionId]);
    if (!still.rowCount) return;
    if (vision) {
      await q.query(
        `update verification_results set area = $2, quality = $3, cleanliness = $4, observations = $5, suggested_action = $6, model = $7,
           ai_attempts = ai_attempts + 1, updated_at = $8 where submission_id = $1`,
        [submissionId, vision.area, vision.quality, vision.cleanliness, JSON.stringify(vision.observations), vision.suggested_action, vision.model, now],
      );
    }
    await q.query(`update verification_results set outcome = $2, updated_at = $3 where submission_id = $1`, [submissionId, decision.kind === "retake" ? `retake:${decision.code}` : decision.kind === "review" ? `review:${decision.code}` : "accepted", now]);

    if (decision.kind === "accept") {
      const late = sub.receipt_at > occ.due_at;
      await q.query(`update submissions set status = 'accepted', late = $2 where id = $1`, [submissionId, late]);
      await q.query(
        `update occurrences set state = 'completed', accepted_submission_id = $2, completed_at = $3, completed_late = $4,
           reserved_by = null, reservation_expires_at = null, retake_reason = null, revision = revision + 1, updated_at = $5
         where id = $1 and state = 'verifying'`,
        [occ.id, submissionId, sub.receipt_at, late, now],
      );
      await recordEvent(q, occ.id, sub.submitter_id, "accepted", now, null, { attempt: submissionId, late });
      await sendTo(q, submitter, "result", { type: "text", text: t(ul, late ? "result_ok_late" : "result_ok", { title: occ.title }) }, `result:${submissionId}`, now);
    } else if (decision.kind === "retake") {
      const reasonEn = retakeText("en", decision.code, occ, vision);
      await q.query(`update submissions set status = 'retake_required', decision_reason = $2 where id = $1`, [submissionId, reasonEn]);
      await q.query(
        `update occurrences set state = 'retake_required', retake_reason = $2, reserved_by = null, reservation_expires_at = null, release_state = null,
           unsuccessful_attempts = unsuccessful_attempts + $3, revision = revision + 1, updated_at = $4
         where id = $1 and state = 'verifying'`,
        [occ.id, reasonEn, decision.visual ? 1 : 0, now],
      );
      await recordEvent(q, occ.id, null, "retake_required", now, reasonEn, { attempt: submissionId, code: decision.code });
      await sendTo(
        q,
        submitter,
        "result",
        {
          type: "buttons",
          text: t(ul, "result_retake", { title: occ.title, reason: retakeText(ul, decision.code, occ, vision) }),
          buttons: [
            { id: `start:${occ.id}`, title: t(ul, "btn_start") },
            { id: "checklist", title: t(ul, "btn_checklist") },
          ],
        },
        `result:${submissionId}`,
        now,
      );
    } else {
      const attempts = occ.unsuccessful_attempts + (decision.code === "attempts" ? 1 : 0);
      const reasonEn = reviewText("en", decision.code, attempts);
      await q.query(`update submissions set status = 'needs_review', review_reason = $2 where id = $1`, [submissionId, reasonEn]);
      await q.query(
        `update occurrences set state = 'needs_review', reserved_by = null, reservation_expires_at = null,
           unsuccessful_attempts = $2, revision = revision + 1, updated_at = $3 where id = $1 and state = 'verifying'`,
        [occ.id, attempts, now],
      );
      await recordEvent(q, occ.id, null, "needs_review", now, reasonEn, { attempt: submissionId, code: decision.code });
      await sendTo(q, submitter, "result", { type: "text", text: t(ul, "result_review", { title: occ.title }) }, `result:${submissionId}`, now);
      const branch = (await q.query<{ name: string }>(`select name from branches where id = $1`, [occ.branch_id])).rows[0];
      for (const o of await activeOwners(q)) {
        const ol = lang(o);
        await sendTo(
          q,
          o,
          "approval",
          {
            type: "buttons",
            text: t(ol, "review_request", {
              title: occ.title,
              branch: branch.name,
              name: submitter.name ?? submitter.wa_id,
              time: fmtTime(sub.receipt_at, settings.timezone, ol),
              reason: reviewText(ol, decision.code, attempts),
            }),
            buttons: [
              { id: `ev:${occ.id}`, title: t(ol, "btn_view_photo") },
              { id: `rva:${occ.id}`, title: t(ol, "btn_approve") },
              { id: `rvr:${occ.id}`, title: t(ol, "btn_retake_req") },
            ],
          },
          `review:${submissionId}:${o.id}`,
          now,
        );
      }
    }
  });
}
