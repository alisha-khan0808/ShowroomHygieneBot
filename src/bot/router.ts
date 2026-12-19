import type { Ctx } from "@/providers";
import { t } from "@/i18n/messages";
import { localDate } from "@/lib/time";
import { errMsg, log } from "@/lib/log";
import type { Intent } from "@/providers/ai";
import { audit } from "@/domain/audit";
import { listBranches } from "@/domain/branches";
import { optIn, optOut, pendingMembership } from "@/domain/onboarding";
import { findUserByWa, sendTo } from "@/domain/users";
import { ruleParse } from "./ruleParser";
import { Session, getConv, setConv } from "./session";
import { languageMessage } from "./render";
import { handleJoinInvitation, handleJoinQr, handleOnboardingStep, routeOptOutToOwner } from "./onboardingFlow";
import { handleEmployeeIntent, newLink, releaseTask, showChecklist, showTask, startTask } from "./employee";
import { handleOwnerButton, handleOwnerIntent, handleOwnerStep } from "./owner";
import { answerConfirmationByText } from "./operations";
import type { Inbound } from "./webhook";

/** Structured intent: deterministic parse first, Claude for anything free-form; rule result is the outage fallback. */
async function interpret(s: Session, text: string): Promise<Intent | null> {
  const st = await s.settings();
  const today = localDate(s.now, st.timezone);
  const role = s.user!.role;
  // Exact command forms skip the AI; everyday sentences go to Claude (or, offline, to the natural-language layer).
  const rule = ruleParse({ text, today, role }, { natural: false });
  if (rule.intent !== "unknown" && !rule.missing_fields.length) return rule;
  const branches = role === "owner" ? (await listBranches(s.ctx.db)).map((b) => b.name) : [];
  const tasks = role === "owner" ? (await s.ctx.db.query<{ title: string }>(`select distinct title from task_definitions where status <> 'archived'`)).rows.map((r) => r.title) : [];
  try {
    return await s.ctx.ai.interpret({
      text,
      role,
      language: s.lang,
      localNow: new Intl.DateTimeFormat("en-IN", { timeZone: st.timezone, dateStyle: "full", timeStyle: "short" }).format(s.now),
      today,
      timezone: st.timezone,
      branches,
      tasks,
    });
  } catch (e) {
    log.warn("intent interpretation unavailable", { error: errMsg(e) });
    const fallback = ruleParse({ text, today, role, branches, tasks });
    return fallback.intent !== "unknown" ? fallback : null;
  }
}

/** Entry point for one inbound message. Sender is verified by looking up the WhatsApp identity on every message. */
export async function handleInbound(ctx: Ctx, ev: Inbound): Promise<void> {
  const now = ctx.clock.now();
  const user = await findUserByWa(ctx.db, ev.from);
  if (user) await ctx.db.query(`update users set last_inbound_at = $2 where id = $1`, [user.id, now]);
  const s = new Session(ctx, ev.key, ev.from, user);

  let text = ev.text?.trim() ?? "";
  if (ev.kind === "audio") {
    // Transcribe, then treat like typed text. Audio is held in memory only and dropped on every path.
    let audio: { data: Buffer; mime: string } | null = null;
    try {
      audio = await ctx.wa.downloadMedia(ev.mediaId ?? "");
      text = (await ctx.stt.transcribe(audio.data, audio.mime, s.lang)).trim();
    } catch (e) {
      log.warn("voice transcription failed", { error: errMsg(e) });
      return s.reply(t(s.lang, "voice_failed"));
    } finally {
      if (audio) audio.data.fill(0);
      audio = null;
    }
    if (!text) return s.reply(t(s.lang, "voice_failed"));
    await s.reply(t(s.lang, "voice_heard", { text: text.slice(0, 300) }));
  }

  const inv = /^JOIN\s+INV-([A-Za-z0-9_-]{10,64})\b/i.exec(text);
  if (inv) return handleJoinInvitation(s, inv[1]);
  const qr = /^JOIN\s+BR-([A-Za-z0-9_-]{6,64})\b/i.exec(text);
  if (qr) return handleJoinQr(s, qr[1]);

  if (!user) return s.reply(t("en", "not_registered"));

  // Messaging opt-out / opt-in works for every user at any step.
  if (/^(stop|unsubscribe)$/i.test(text)) {
    await ctx.db.tx((q) => optOut(q, user, now));
    await sendTo(ctx.db, user, "system", { type: "text", text: t(s.lang, "opted_out_ack") }, `optout_ack:${ev.key}`, now);
    if (user.role === "employee") await routeOptOutToOwner(s, user, "what_optout");
    return;
  }
  if (/^start$/i.test(text) && user.opted_out) {
    await optIn(ctx.db, user, now);
    user.opted_out = false;
    return s.reply(t(s.lang, "resumed"));
  }
  if (user.opted_out) {
    return void (await sendTo(ctx.db, user, "system", { type: "text", text: t(s.lang, "opted_out_ack") }, `optout_ack:${ev.key}`, now));
  }

  let conv = await getConv(ctx.db, user.id, now);
  const buttonId = ev.kind === "interactive" ? ev.buttonId : undefined;

  if (/^(language|bhasha|भाषा)$/i.test(text) && !conv?.step.startsWith("onb_")) {
    await setConv(ctx.db, user.id, "lang", {}, now);
    return s.reply(languageMessage());
  }
  if (buttonId?.startsWith("lang:") && !conv) conv = { step: "lang", data: {} };
  if (conv && (conv.step.startsWith("onb_") || conv.step === "lang")) {
    if (await handleOnboardingStep(s, conv, { text, buttonId })) return;
  }

  if (user.role === "owner") {
    if (user.status !== "active") return s.reply(t(s.lang, "account_inactive"));
    if (buttonId && (await handleOwnerButton(s, buttonId))) return;
    if (conv && (await handleOwnerStep(s, conv, { text: buttonId ? undefined : text, buttonId, location: ev.location }))) return;
    if (!text) return s.reply(t(s.lang, "unknown_owner"));
    if (await answerConfirmationByText(s, text)) return;
    const intent = await interpret(s, text);
    if (!intent) return s.reply(t(s.lang, "ai_fallback"));
    if (intent.intent === "change_language") {
      await setConv(ctx.db, user.id, "lang", {}, now);
      return s.reply(languageMessage());
    }
    return handleOwnerIntent(s, intent);
  }

  // Employee
  if (user.status === "pending") {
    const pm = await pendingMembership(ctx.db, user.id);
    if (pm && !user.notice_accepted_at) {
      // Resume interrupted onboarding.
      await setConv(ctx.db, user.id, "onb_lang", { membershipId: pm.id, source: pm.source }, now, 24 * 3600_000);
      return s.reply(languageMessage());
    }
    return s.reply(t(s.lang, pm ? "awaiting_approval" : "account_inactive"));
  }
  if (user.status !== "active") return s.reply(t(s.lang, "account_inactive"));

  if (buttonId) {
    const [kind, arg] = buttonId.split(":");
    switch (kind) {
      case "checklist":
        return showChecklist(s);
      case "help":
        return s.reply(t(s.lang, "help_employee"));
      case "task":
        return showTask(s, arg);
      case "start":
        return startTask(s, arg);
      case "rel":
        return releaseTask(s, arg);
      case "link":
        return newLink(s, arg);
      default:
        await audit(ctx.db, { actor: user.id, action: "access_denied", details: { button: kind } }, now);
        return s.reply(t(s.lang, "owner_only"));
    }
  }
  if (ev.kind === "image") return s.reply(t(s.lang, "claim_done_generic"));
  if (!text) return showChecklist(s);
  const intent = await interpret(s, text);
  if (!intent) return showChecklist(s);
  if (intent.intent === "change_language") {
    await setConv(ctx.db, user.id, "lang", {}, now);
    return s.reply(languageMessage());
  }
  return handleEmployeeIntent(s, intent);
}
