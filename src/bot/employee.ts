import { t } from "@/i18n/messages";
import { fmtTime } from "@/lib/time";
import type { Intent } from "@/providers/ai";
import { OWNER_ONLY_INTENTS } from "@/providers/ai";
import { audit } from "@/domain/audit";
import { resolveByName } from "@/domain/branches";
import { issueCaptureSession } from "@/domain/capture";
import { branchChecklist, getOcc, release, reserve } from "@/domain/occurrences";
import { activeBranchFor } from "@/domain/users";
import type { BranchRow, OccurrenceRow } from "@/domain/types";
import { checklistMessage, stateLabel } from "./render";
import type { Session } from "./session";

/** Employee's own active branch, or null (pending approval / transferred out / deactivated). */
async function myBranch(s: Session): Promise<BranchRow | null> {
  return s.user ? activeBranchFor(s.ctx.db, s.user.id) : null;
}

export async function showChecklist(s: Session): Promise<void> {
  const branch = await myBranch(s);
  if (!branch) return s.reply(t(s.lang, "account_inactive"));
  const st = await s.settings();
  const occs = await branchChecklist(s.ctx.db, branch.id, s.now, st.timezone);
  await s.reply(checklistMessage(branch.name, occs, s.lang, s.now, st.timezone, true));
}

/** Load an occurrence and enforce that it belongs to the employee's current branch. */
async function ownOcc(s: Session, occId: string): Promise<{ occ: OccurrenceRow; branch: BranchRow } | null> {
  const branch = await myBranch(s);
  const occ = await getOcc(s.ctx.db, occId);
  if (!branch || !occ || occ.branch_id !== branch.id) {
    await audit(s.ctx.db, { actor: s.user?.id ?? null, action: "access_denied", entity: "occurrence", entityId: occId, details: { reason: "not own branch" } }, s.now);
    await s.reply(t(s.lang, branch ? "owner_only" : "account_inactive"));
    return null;
  }
  return { occ, branch };
}

export async function showTask(s: Session, occId: string): Promise<void> {
  const own = await ownOcc(s, occId);
  if (!own) return;
  const { occ } = own;
  const st = await s.settings();
  const holder = occ.reserved_by ? (await s.ctx.db.query<{ name: string }>(`select name from users where id = $1`, [occ.reserved_by])).rows[0]?.name : null;
  const text = t(s.lang, "task_detail", {
    title: occ.title,
    area: occ.expected_area,
    due: fmtTime(occ.due_at, st.timezone, s.lang),
    state: stateLabel({ ...occ, holder_name: holder }, s.lang, s.now),
    instructions: [occ.instructions, occ.retake_reason && occ.state === "retake_required" ? `🔁 ${occ.retake_reason}` : ""].filter(Boolean).join("\n"),
  }).trim();
  const actionable = ["pending", "retake_required"].includes(occ.state) || (occ.state === "reserved" && occ.reservation_expires_at! < s.now);
  const mine = occ.state === "reserved" && occ.reserved_by === s.user!.id;
  const buttons = actionable
    ? [{ id: `start:${occ.id}`, title: t(s.lang, "btn_start") }, { id: "checklist", title: t(s.lang, "btn_checklist") }]
    : mine
      ? [{ id: `link:${occ.id}`, title: t(s.lang, "btn_new_link") }, { id: `rel:${occ.id}`, title: t(s.lang, "btn_release") }]
      : [{ id: "checklist", title: t(s.lang, "btn_checklist") }];
  await s.reply({ type: "buttons", text, buttons });
}

async function sendCaptureLink(s: Session, occ: OccurrenceRow): Promise<void> {
  const st = await s.settings();
  const { link } = await issueCaptureSession(s.ctx.db, occ, s.user!, s.now, st.capture_minutes, s.ctx.config.appUrl);
  const criteria = occ.criteria.length ? occ.criteria.map((c) => `✓ ${c}`).join("\n") : "";
  await s.reply({
    type: "buttons",
    text: t(s.lang, "capture_instructions", {
      title: occ.title,
      area: occ.expected_area,
      criteria,
      privacy: occ.privacy_note === "washroom" ? t(s.lang, "privacy_washroom") : "",
      minutes: st.capture_minutes,
      link,
      until: fmtTime(occ.reservation_expires_at ?? s.now, st.timezone, s.lang),
    }),
    buttons: [
      { id: `link:${occ.id}`, title: t(s.lang, "btn_new_link") },
      { id: `rel:${occ.id}`, title: t(s.lang, "btn_release") },
    ],
  });
}

export async function startTask(s: Session, occId: string): Promise<void> {
  const own = await ownOcc(s, occId);
  if (!own) return;
  const st = await s.settings();
  const res = await s.ctx.db.tx((q) => reserve(q, occId, s.user!.id, s.now, st.reservation_minutes));
  if (!res.ok) {
    if (res.reason === "taken") return s.reply(t(s.lang, "reserved_other", { name: res.holderName, title: res.occ.title }));
    return s.reply({
      type: "buttons",
      text: t(s.lang, "task_not_available", { title: own.occ.title, state: res.occ ? stateLabel({ ...res.occ, holder_name: null }, s.lang, s.now) : "?" }),
      buttons: [{ id: "checklist", title: t(s.lang, "btn_checklist") }],
    });
  }
  await sendCaptureLink(s, res.occ);
}

export async function newLink(s: Session, occId: string): Promise<void> {
  const own = await ownOcc(s, occId);
  if (!own) return;
  if (own.occ.state !== "reserved" || own.occ.reserved_by !== s.user!.id) return startTask(s, occId);
  await sendCaptureLink(s, own.occ);
}

export async function releaseTask(s: Session, occId: string): Promise<void> {
  const own = await ownOcc(s, occId);
  if (!own) return;
  const r = await s.ctx.db.tx((q) => release(q, occId, s.user!.id, s.now));
  if (!r) return s.reply(t(s.lang, "task_not_available", { title: own.occ.title, state: stateLabel({ ...own.occ, holder_name: null }, s.lang, s.now) }));
  await s.reply(t(s.lang, "released_ok", { title: own.occ.title }));
}

/** Free text / voice from an employee. A claim of completion only ever leads to a photo prompt. */
export async function handleEmployeeIntent(s: Session, intent: Intent): Promise<void> {
  if (OWNER_ONLY_INTENTS.has(intent.intent)) {
    await audit(s.ctx.db, { actor: s.user!.id, action: "access_denied", details: { intent: intent.intent } }, s.now);
    return s.reply(t(s.lang, "owner_only"));
  }
  switch (intent.intent) {
    case "show_checklist":
    case "greeting":
      return showChecklist(s);
    case "help":
      return s.reply(t(s.lang, "help_employee"));
    case "claim_done": {
      const branch = await myBranch(s);
      if (!branch) return s.reply(t(s.lang, "account_inactive"));
      const st = await s.settings();
      const open = (await branchChecklist(s.ctx.db, branch.id, s.now, st.timezone)).filter((o) =>
        ["pending", "retake_required"].includes(o.state) || (o.state === "reserved" && o.reserved_by === s.user!.id),
      );
      const match = intent.task_title ? resolveByName(open.map((o) => ({ ...o, name: o.title })), [intent.task_title]) : null;
      const occ = match?.ok.length === 1 ? match.ok[0] : open.length === 1 ? open[0] : null;
      if (occ) {
        return s.reply({ type: "buttons", text: t(s.lang, "claim_done", { title: occ.title }), buttons: [{ id: `start:${occ.id}`, title: t(s.lang, "btn_capture") }] });
      }
      await s.reply(t(s.lang, "claim_done_generic"));
      return showChecklist(s);
    }
    default:
      return s.reply(t(s.lang, "unknown_employee"));
  }
}
