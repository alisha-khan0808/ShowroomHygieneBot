import { randomBytes } from "node:crypto";
import type { Queryable } from "@/lib/db";
import { t } from "@/i18n/messages";
import { fmtDateTime, localToUtc } from "@/lib/time";
import type { OutMsg } from "@/providers/whatsapp";
import {
  branchJoinText,
  copyChecklist,
  createBranch,
  deactivateBranch,
  editBranch,
  qrPngBase64,
  reactivateBranch,
  rotateBranchCode,
  waLink,
  type BranchEdit,
} from "@/domain/branches";
import { createInvitation, deactivateEmployee, transferEmployee } from "@/domain/onboarding";
import { cancelOcc, extendDeadline, getOcc, reopen } from "@/domain/occurrences";
import { remindStaffNow } from "@/domain/reminders";
import { generateOccurrences, nextRunForBranch } from "@/domain/scheduling";
import { createTask, setTaskStatus, type NewTask } from "@/domain/tasks";
import { getUser, isActiveOwner, sendTo } from "@/domain/users";
import { lang } from "@/domain/types";
import { confirmButtons } from "./render";
import type { Session } from "./session";

export type Operation =
  | { op: "add_branch"; name: string; address: string | null; lat: number; lng: number; radiusM: number; copyFromBranchId: string | null }
  | { op: "deactivate_branch"; branchId: string }
  | { op: "reactivate_branch"; branchId: string }
  | { op: "rotate_qr"; branchId: string }
  | { op: "edit_branch"; branchId: string; changes: BranchEdit }
  | { op: "invite"; branchId: string; waId: string; name: string; responsibility: string | null }
  | { op: "transfer"; userId: string; toBranchId: string }
  | { op: "deactivate_employee"; userId: string }
  | { op: "add_task"; task: NewTask }
  | { op: "task_status"; definitionId: string; status: "active" | "paused" | "archived" }
  | { op: "copy_tasks"; fromId: string; toId: string }
  | { op: "extend"; occs: { id: string; revision: number }[]; minutes: number | null; time: string | null }
  | { op: "reopen"; occId: string; revision: number; reason: string }
  | { op: "cancel_occ"; occId: string; revision: number; reason: string }
  | { op: "remind"; branchIds: string[] };

const CONFIRM_TTL_MS = 30 * 60_000;

class StaleError extends Error {}

/** Render a confirmation bound to sender, operation, parameters and a one-time nonce. Older pending ones are superseded. */
export async function propose(s: Session, operation: Operation, summary: string): Promise<void> {
  const nonce = randomBytes(6).toString("hex");
  const id = await s.ctx.db.tx(async (q) => {
    await q.query(`update confirmations set status = 'cancelled' where user_id = $1 and status = 'pending' and operation <> 'esc_ctx'`, [s.user!.id]);
    const r = await q.query<{ id: string }>(
      `insert into confirmations (user_id, operation, params, summary, nonce, expires_at, created_at) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [s.user!.id, operation.op, JSON.stringify(operation), summary, nonce, new Date(s.now.getTime() + CONFIRM_TTL_MS), s.now],
    );
    return r.rows[0].id;
  });
  await s.reply({ type: "buttons", text: summary, buttons: confirmButtons(id, nonce, s.lang) });
}

const TYPED_YES = /^(yes|yes please|yeah|yep|confirm|confirmed|go ahead|do it|ok do it|okay do it|sure|haan|haan ji|ha|han|ho|hoy|हाँ|हां|होय|theek hai|thik hai|kar do)$/i;
const TYPED_NO = /^(no|nope|cancel|cancel it|cancel that|don'?t|do not|never ?mind|leave it|forget it|rehne do|nahi|nahin|nako|नहीं|नको|रद्द करा|cancel karo)$/i;

/**
 * A typed "yes" / "cancel" while a Confirm / Edit / Cancel summary is waiting answers that summary, like its buttons.
 * Returns false when the text is not such an answer or nothing is waiting.
 */
export async function answerConfirmationByText(s: Session, text: string): Promise<boolean> {
  const word = text.trim().replace(/[.!]+$/, "").toLowerCase();
  const yes = TYPED_YES.test(word);
  if (!yes && !TYPED_NO.test(word)) return false;
  const c = (
    await s.ctx.db.query<{ id: string; nonce: string }>(
      `select id, nonce from confirmations where user_id = $1 and status = 'pending' and operation <> 'esc_ctx' and expires_at > $2 order by created_at desc limit 1`,
      [s.user!.id, s.now],
    )
  ).rows[0];
  if (!c) return false;
  if (yes) await confirm(s, c.id, c.nonce);
  else await cancelConfirmation(s, c.id, false);
  return true;
}

export async function cancelConfirmation(s: Session, id: string, edit: boolean): Promise<void> {
  await s.ctx.db.query(`update confirmations set status = 'cancelled' where id = $1 and user_id = $2 and status = 'pending'`, [id, s.user!.id]);
  await s.reply(t(s.lang, edit ? "edit_hint" : "cancelled"));
}

/** Execute a confirmed operation exactly once. Repeated or stale confirmations change nothing. */
export async function confirm(s: Session, id: string, nonce: string): Promise<void> {
  let replies: OutMsg[] = [];
  try {
    replies = await s.ctx.db.tx(async (q) => {
      const c = (
        await q.query<{ params: Operation }>(
          `update confirmations set status = 'executed', executed_at = $4
           where id = $1 and nonce = $2 and user_id = $3 and status = 'pending' and expires_at > $4 returning params`,
          [id, nonce, s.user!.id, s.now],
        )
      ).rows[0];
      if (!c) throw new StaleError("not pending");
      // Permissions are rechecked when executing, not only when proposing.
      if (!(await isActiveOwner(q, s.user!.id))) throw new StaleError("not owner");
      return execute(q, s, c.params);
    });
  } catch (e) {
    if (e instanceof StaleError) {
      await s.ctx.db.query(`update confirmations set status = 'failed' where id = $1 and status = 'pending' and user_id = $2`, [id, s.user!.id]);
      return s.reply(t(s.lang, "confirm_invalid"));
    }
    throw e;
  }
  for (const r of replies) await s.reply(r);
}

async function freshOcc(q: Queryable, id: string, revision: number) {
  const o = await getOcc(q, id);
  if (!o || o.revision !== revision) throw new StaleError("occurrence changed");
  return o;
}

async function execute(q: Queryable, s: Session, op: Operation): Promise<OutMsg[]> {
  const actor = s.user!.id;
  const now = s.now;
  const l = s.lang;
  const st = await s.settings();
  switch (op.op) {
    case "add_branch": {
      const { branch, code } = await createBranch(q, { name: op.name, address: op.address, lat: op.lat, lng: op.lng, radiusM: op.radiusM }, actor, now);
      if (op.copyFromBranchId) await copyChecklist(q, op.copyFromBranchId, branch.id, actor, now);
      await generateOccurrences(q, now, st.timezone);
      const next = await nextRunForBranch(q, branch.id, now, st.timezone);
      const link = waLink(s.ctx.config, branchJoinText(code));
      return [
        { type: "text", text: t(l, "branch_created", { name: branch.name, next: next ? fmtDateTime(next, st.timezone, l) : "-" }) },
        { type: "image", pngBase64: await qrPngBase64(link), caption: t(l, "qr_caption", { name: branch.name, link }) },
      ];
    }
    case "deactivate_branch":
      await deactivateBranch(q, op.branchId, actor, now);
      return [{ type: "text", text: t(l, "done_ok") }];
    case "reactivate_branch":
      await reactivateBranch(q, op.branchId, actor, now);
      await generateOccurrences(q, now, st.timezone);
      return [{ type: "text", text: t(l, "done_ok") }];
    case "rotate_qr": {
      const code = await rotateBranchCode(q, op.branchId, now);
      const b = (await q.query<{ name: string }>(`select name from branches where id = $1`, [op.branchId])).rows[0];
      const link = waLink(s.ctx.config, branchJoinText(code));
      return [{ type: "image", pngBase64: await qrPngBase64(link), caption: t(l, "qr_caption", { name: b.name, link }) }];
    }
    case "edit_branch":
      await editBranch(q, op.branchId, op.changes, actor, now);
      return [{ type: "text", text: t(l, "done_ok") }];
    case "invite": {
      const { token } = await createInvitation(q, { branchId: op.branchId, waId: op.waId, name: op.name, responsibility: op.responsibility }, actor, now, st.invitation_hours);
      return [{ type: "text", text: t(l, "invite_created", { name: op.name, link: waLink(s.ctx.config, `JOIN INV-${token}`) }) }];
    }
    case "transfer": {
      const u = await getUser(q, op.userId);
      if (!u) throw new StaleError("user gone");
      await transferEmployee(q, u, op.toBranchId, actor, now);
      const b = (await q.query<{ name: string }>(`select name from branches where id = $1`, [op.toBranchId])).rows[0];
      await sendTo(q, u, "system", { type: "text", text: t(lang(u), "transferred_notice", { branch: b.name }) }, `transfer:${u.id}:${now.toISOString()}`, now);
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "deactivate_employee": {
      const u = await getUser(q, op.userId);
      if (!u) throw new StaleError("user gone");
      await deactivateEmployee(q, u, actor, now);
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "add_task": {
      // Re-resolve scope at execution: deactivated branches are dropped.
      const active = (await q.query<{ id: string }>(`select id from branches where active and id = any($1::uuid[])`, [op.task.branchIds])).rows.map((r) => r.id);
      if (!active.length) throw new StaleError("no active branches");
      await createTask(q, { ...op.task, branchIds: active }, actor, now);
      await generateOccurrences(q, now, st.timezone);
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "task_status":
      await setTaskStatus(q, op.definitionId, op.status, actor, now);
      if (op.status === "active") await generateOccurrences(q, now, st.timezone);
      return [{ type: "text", text: t(l, "done_ok") }];
    case "copy_tasks":
      await copyChecklist(q, op.fromId, op.toId, actor, now);
      await generateOccurrences(q, now, st.timezone);
      return [{ type: "text", text: t(l, "done_ok") }];
    case "extend": {
      for (const ref of op.occs) {
        const o = await freshOcc(q, ref.id, ref.revision);
        const newDue = op.minutes != null ? new Date(o.due_at.getTime() + op.minutes * 60_000) : localToUtc(o.service_date, op.time!, st.timezone);
        if (newDue <= o.due_at) throw new StaleError("not an extension");
        if (!(await extendDeadline(q, o.id, newDue, actor, null, now))) throw new StaleError("closed");
      }
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "reopen": {
      await freshOcc(q, op.occId, op.revision);
      if (!(await reopen(q, op.occId, actor, op.reason, now))) throw new StaleError("not completed");
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "cancel_occ": {
      await freshOcc(q, op.occId, op.revision);
      if (!(await cancelOcc(q, op.occId, actor, op.reason, now))) throw new StaleError("not cancellable");
      return [{ type: "text", text: t(l, "done_ok") }];
    }
    case "remind": {
      const n = await remindStaffNow(q, op.branchIds, now, st.timezone);
      return [{ type: "text", text: t(l, "reminded", { n }) }];
    }
  }
}
