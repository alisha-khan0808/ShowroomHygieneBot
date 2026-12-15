import { randomUUID } from "node:crypto";
import type { Ctx } from "@/providers";
import type { Queryable } from "@/lib/db";
import { digest, newToken } from "@/lib/crypto";
import { decideLocation } from "@/lib/geo";
import { errMsg, log } from "@/lib/log";
import { localDate } from "@/lib/time";
import { enqueueJob } from "@/jobs/queue";
import { t } from "@/i18n/messages";
import { ImageRejected, processUpload } from "./image";
import { recordEvent } from "./occurrences";
import { getSettings } from "./settings";
import { sendTo } from "./users";
import type { BranchRow, OccurrenceRow, UserRow } from "./types";
import { lang } from "./types";

export const EVIDENCE_LIFETIME_MS = 360 * 3600_000; // exactly 15 days

export async function issueCaptureSession(q: Queryable, occ: OccurrenceRow, user: UserRow, now: Date, minutes: number, appUrl: string): Promise<{ link: string; expiresAt: Date }> {
  // A fresh link supersedes earlier unused links for the same reservation.
  await q.query(`update capture_sessions set revoked_at = $3 where occurrence_id = $1 and user_id = $2 and consumed_at is null and revoked_at is null`, [occ.id, user.id, now]);
  const token = newToken(24);
  const expiresAt = new Date(now.getTime() + minutes * 60_000);
  await q.query(
    `insert into capture_sessions (token_digest, occurrence_id, user_id, branch_id, expires_at, created_at) values ($1,$2,$3,$4,$5,$6)`,
    [digest(token), occ.id, user.id, occ.branch_id, expiresAt, now],
  );
  return { link: `${appUrl}/capture/${token}`, expiresAt };
}

interface SessionRow {
  id: string;
  occurrence_id: string;
  user_id: string;
  branch_id: string;
  expires_at: Date;
  consumed_at: Date | null;
  revoked_at: Date | null;
  location_retries: number;
}

export type InspectResult =
  | { ok: true; session: SessionRow; occ: OccurrenceRow; user: UserRow; branch: BranchRow }
  | { ok: false; reason: "invalid" | "expired" | "used" | "revoked" | "no_access" | "not_reserved" };

/** Read-only token validation for GET /capture/{token}. Preview crawlers cannot consume the token. */
export async function inspectCaptureToken(q: Queryable, token: string, now: Date): Promise<InspectResult> {
  if (!token || token.length > 100) return { ok: false, reason: "invalid" };
  const s = (await q.query<SessionRow>(`select * from capture_sessions where token_digest = $1`, [digest(token)])).rows[0];
  if (!s) return { ok: false, reason: "invalid" };
  if (s.consumed_at) return { ok: false, reason: "used" };
  if (s.revoked_at) return { ok: false, reason: "revoked" };
  if (s.expires_at <= now) return { ok: false, reason: "expired" };
  const user = (await q.query<UserRow>(`select * from users where id = $1`, [s.user_id])).rows[0];
  const branch = (await q.query<BranchRow>(`select * from branches where id = $1`, [s.branch_id])).rows[0];
  const member = await q.query(`select 1 from memberships where user_id = $1 and branch_id = $2 and status = 'active'`, [s.user_id, s.branch_id]);
  if (!user || user.status !== "active" || user.opted_out || !branch?.active || !member.rowCount) return { ok: false, reason: "no_access" };
  const occ = (await q.query<OccurrenceRow>(`select * from occurrences where id = $1`, [s.occurrence_id])).rows[0];
  if (!occ || occ.state !== "reserved" || occ.reserved_by !== s.user_id) return { ok: false, reason: "not_reserved" };
  return { ok: true, session: s, occ, user, branch };
}

export interface SubmitInput {
  token: string;
  requestId: string;
  image: Buffer;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  fixAt: Date | null;
}

export type SubmitResult =
  | { status: "verifying" | "accepted" | "retake_required" | "needs_review" | "approved_manual" | "superseded"; attemptId: string }
  | { status: "location_retry"; reason: string; attemptsLeft: number }
  | { status: "rejected"; reason: RejectReason };

export type RejectReason = "invalid" | "expired" | "used" | "revoked" | "no_access" | "not_reserved" | "bad_image" | "bad_request";

/**
 * POST /api/submissions. Validates session, membership, reservation, image and location fix on the server.
 * The token is consumed once, only when an upload is accepted as an attempt. A repeated request ID returns the existing result.
 */
export async function submitAttempt(ctx: Ctx, input: SubmitInput): Promise<SubmitResult> {
  const receiptAt = ctx.clock.now(); // server receipt time is the evidence time
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(input.requestId)) return { status: "rejected", reason: "bad_request" };

  const existing = (
    await ctx.db.query<{ id: string; status: string; token_digest: string }>(
      `select s.id, s.status, c.token_digest from submissions s join capture_sessions c on c.id = s.capture_session_id where s.request_id = $1`,
      [input.requestId],
    )
  ).rows[0];
  if (existing) {
    if (existing.token_digest !== digest(input.token)) return { status: "rejected", reason: "bad_request" };
    return { status: existing.status as "verifying", attemptId: existing.id };
  }

  const insp = await inspectCaptureToken(ctx.db, input.token, receiptAt);
  if (!insp.ok) return { status: "rejected", reason: insp.reason };
  const { session, occ, user, branch } = insp;

  let img;
  try {
    img = await processUpload(input.image);
  } catch (e) {
    if (e instanceof ImageRejected) return { status: "rejected", reason: "bad_image" };
    throw e;
  }

  const loc = decideLocation(
    { lat: input.lat, lng: input.lng, accuracy: input.accuracy, fixAt: input.fixAt },
    { lat: branch.lat, lng: branch.lng, radiusM: branch.radius_m, maxAccuracyM: branch.max_accuracy_m },
    receiptAt,
    session.location_retries,
  );
  if (loc.result === "retry") {
    const r = await ctx.db.query<{ location_retries: number }>(
      `update capture_sessions set location_retries = location_retries + 1 where id = $1 returning location_retries`,
      [session.id],
    );
    return { status: "location_retry", reason: loc.reason, attemptsLeft: Math.max(0, 3 - r.rows[0].location_retries) };
  }

  const settings = await getSettings(ctx.db);
  const attemptId = randomUUID();
  const objectKey = `${localDate(receiptAt, settings.timezone)}/${attemptId}.jpg`;
  await ctx.storage.put(objectKey, img.jpeg, "image/jpeg");

  try {
    await ctx.db.tx(async (q) => {
      const consumed = await q.query(
        `update capture_sessions set consumed_at = $2 where id = $1 and consumed_at is null and revoked_at is null and expires_at > $2`,
        [session.id, receiptAt],
      );
      if (!consumed.rowCount) throw new SubmitConflict("used");
      const moved = await q.query(
        `update occurrences set state = 'verifying', reservation_expires_at = null, revision = revision + 1, updated_at = $3
         where id = $1 and state = 'reserved' and reserved_by = $2`,
        [occ.id, user.id, receiptAt],
      );
      if (!moved.rowCount) throw new SubmitConflict("not_reserved");
      await q.query(
        `insert into submissions (id, occurrence_id, capture_session_id, submitter_id, branch_id, request_id, receipt_at, status, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,'verifying',$7)`,
        [attemptId, occ.id, session.id, user.id, branch.id, input.requestId, receiptAt],
      );
      await q.query(
        `insert into evidence (submission_id, occurrence_id, object_key, content_type, bytes, width, height, sha256, dhash,
           lat, lng, accuracy_m, fix_at, distance_m, expires_at, created_at)
         values ($1,$2,$3,'image/jpeg',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [attemptId, occ.id, objectKey, img.jpeg.length, img.width, img.height, img.sha256, img.dhash,
          input.lat, input.lng, input.accuracy, input.fixAt, loc.distance, new Date(receiptAt.getTime() + EVIDENCE_LIFETIME_MS), receiptAt],
      );
      await q.query(
        `insert into verification_results (submission_id, time_check, location_check, created_at, updated_at) values ($1,$2,$3,$4,$4)`,
        [attemptId, receiptAt > occ.due_at ? "late" : "on_time", loc.result, receiptAt],
      );
      await recordEvent(q, occ.id, user.id, "submit", receiptAt, null, { attempt: attemptId });
      await enqueueJob(q, "verify", { submissionId: attemptId }, receiptAt, { uniqueKey: `verify:${attemptId}`, maxAttempts: 4 });
      await sendTo(q, user, "result", { type: "text", text: t(lang(user), "photo_received", { title: occ.title }) }, `received:${attemptId}`, receiptAt);
    });
  } catch (e) {
    await ctx.storage.delete(objectKey).catch((err) => log.warn("orphan evidence cleanup failed", { error: errMsg(err) }));
    if (e instanceof SubmitConflict) return { status: "rejected", reason: e.reason };
    throw e;
  }
  return { status: "verifying", attemptId };
}

class SubmitConflict extends Error {
  constructor(public reason: "used" | "not_reserved") {
    super(reason);
  }
}
