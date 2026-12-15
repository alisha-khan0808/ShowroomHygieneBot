import { t, isLang, LANG_NAMES, LANGS, type Lang } from "@/i18n/messages";
import {
  acceptInvitation,
  acceptNotice,
  activateMembership,
  declineNotice,
  pendingMembership,
  setLanguage,
  setName,
  startQrRegistration,
} from "@/domain/onboarding";
import { activeOwners, getUser, sendTo } from "@/domain/users";
import { lang, type UserRow } from "@/domain/types";
import { clearConv, setConv, type Conversation, type Session } from "./session";
import { languageMessage } from "./render";
import { showChecklist } from "./employee";

const ONBOARDING_TTL = 24 * 3600_000;

export async function handleJoinInvitation(s: Session, token: string): Promise<void> {
  const res = await s.ctx.db.tx((q) => acceptInvitation(q, s.waId, token, s.now));
  if (!res.ok) {
    if (res.reason === "already_active") {
      const br = await s.ctx.db.query<{ name: string }>(
        `select b.name from memberships m join branches b on b.id = m.branch_id join users u on u.id = m.user_id where u.wa_id = $1 and m.status = 'active'`,
        [s.waId],
      );
      return s.reply(t(s.lang, "already_member", { branch: br.rows[0]?.name ?? "" }));
    }
    return s.reply(t(s.lang, "invite_invalid"));
  }
  s.user = res.user;
  await setConv(s.ctx.db, res.user.id, "onb_lang", { membershipId: res.membership.id, source: "invitation" }, s.now, ONBOARDING_TTL);
  await s.reply(languageMessage());
}

export async function handleJoinQr(s: Session, code: string): Promise<void> {
  const res = await s.ctx.db.tx((q) => startQrRegistration(q, s.waId, code, s.now));
  if (!res.ok) {
    if (res.reason === "already_active") {
      const br = await s.ctx.db.query<{ name: string }>(
        `select b.name from memberships m join branches b on b.id = m.branch_id join users u on u.id = m.user_id where u.wa_id = $1 and m.status = 'active'`,
        [s.waId],
      );
      return s.reply(t(s.lang, "already_member", { branch: br.rows[0]?.name ?? "" }));
    }
    return s.reply(t(s.lang, "qr_invalid"));
  }
  s.user = res.user;
  await setConv(s.ctx.db, res.user.id, "onb_lang", { membershipId: res.membership.id, source: "branch_qr" }, s.now, ONBOARDING_TTL);
  await s.reply(languageMessage());
}

/** Accept a language from a list reply id ("lang:mr") or typed text ("Marathi", "मराठी", "2"). */
export function parseLanguage(input: string): Lang | null {
  const x = input.trim().toLowerCase().replace(/^lang:/, "");
  if (isLang(x)) return x;
  const byIndex = Number(x);
  if (byIndex >= 1 && byIndex <= LANGS.length) return LANGS[byIndex - 1];
  for (const l of LANGS) if (LANG_NAMES[l].toLowerCase() === x) return l;
  if (/^(english|eng)$/.test(x)) return "en";
  if (/^(hindi|हिन्दी)$/.test(x)) return "hi";
  if (/^(marathi)$/.test(x)) return "mr";
  if (/^(hinglish)$/.test(x)) return "hinglish";
  return null;
}

async function sendNotice(s: Session): Promise<void> {
  const st = await s.settings();
  await s.reply({
    type: "buttons",
    text: t(s.lang, "notice", { version: st.notice_version }),
    buttons: [
      { id: "notice:agree", title: t(s.lang, "btn_agree") },
      { id: "notice:decline", title: t(s.lang, "btn_decline") },
    ],
  });
}

/** Notify owners that someone opted out or declined, so they can arrange an alternative process. */
export async function routeOptOutToOwner(s: Session, user: UserRow, what: "what_optout" | "what_declined"): Promise<void> {
  const br = await s.ctx.db.query<{ name: string }>(
    `select b.name from memberships m join branches b on b.id = m.branch_id where m.user_id = $1 order by m.created_at desc limit 1`,
    [user.id],
  );
  for (const o of await activeOwners(s.ctx.db)) {
    const ol = lang(o);
    await sendTo(
      s.ctx.db,
      o,
      "system",
      { type: "text", text: t(ol, "optout_owner", { name: user.name ?? user.wa_id, phone: user.wa_id, branch: br.rows[0]?.name ?? "-", what: t(ol, what) }) },
      `optout:${user.id}:${s.eventKey}:${o.id}`,
      s.now,
    );
  }
}

/** Steps: onb_lang -> (onb_name for QR) -> onb_notice. Returns true when the input was consumed. */
export async function handleOnboardingStep(s: Session, conv: Conversation, input: { text?: string; buttonId?: string }): Promise<boolean> {
  const user = s.user!;
  const raw = input.buttonId ?? input.text ?? "";
  if (conv.step === "onb_lang" || conv.step === "lang") {
    const l = parseLanguage(raw);
    if (!l) {
      await s.reply(languageMessage());
      return true;
    }
    await setLanguage(s.ctx.db, user.id, l, s.now);
    user.language = l;
    await s.reply(t(l, "lang_set"));
    if (conv.step === "lang") {
      await clearConv(s.ctx.db, user.id);
      return true;
    }
    if (conv.data.source === "branch_qr" && !user.name) {
      await setConv(s.ctx.db, user.id, "onb_name", conv.data, s.now, ONBOARDING_TTL);
      await s.reply(t(l, "ask_name"));
    } else {
      await setConv(s.ctx.db, user.id, "onb_notice", conv.data, s.now, ONBOARDING_TTL);
      await sendNotice(s);
    }
    return true;
  }
  if (conv.step === "onb_name") {
    const name = (input.text ?? "").trim();
    if (name.length < 2 || name.length > 80) {
      await s.reply(t(s.lang, "ask_name"));
      return true;
    }
    await setName(s.ctx.db, user.id, name, s.now);
    user.name = name;
    await setConv(s.ctx.db, user.id, "onb_notice", conv.data, s.now, ONBOARDING_TTL);
    await sendNotice(s);
    return true;
  }
  if (conv.step === "onb_notice") {
    if (raw === "notice:decline") {
      await declineNotice(s.ctx.db, user.id, s.now);
      await clearConv(s.ctx.db, user.id);
      await s.reply(t(s.lang, "notice_declined"));
      await routeOptOutToOwner(s, user, "what_declined");
      return true;
    }
    if (raw !== "notice:agree" && !/^(yes|agree|ok|haan|हाँ|हो|i agree)$/i.test(raw.trim())) {
      await sendNotice(s);
      return true;
    }
    const st = await s.settings();
    await acceptNotice(s.ctx.db, user.id, st.notice_version, s.now);
    await clearConv(s.ctx.db, user.id);
    if (conv.data.source === "invitation") {
      const m = await s.ctx.db.tx((q) => activateMembership(q, conv.data.membershipId, null, s.now));
      if (!m) return s.reply(t(s.lang, "invite_invalid")).then(() => true);
      s.user = (await getUser(s.ctx.db, user.id))!;
      await s.reply(t(s.lang, "reg_approved", { name: user.name ?? "", branch: m.branch_name }));
      await showChecklist(s);
      return true;
    }
    // Branch QR: owner approval required before any task is accessible.
    const pm = await pendingMembership(s.ctx.db, user.id);
    if (!pm) return s.reply(t(s.lang, "qr_invalid")).then(() => true);
    await s.reply(t(s.lang, "reg_pending", { name: user.name ?? "", branch: pm.branch_name }));
    for (const o of await activeOwners(s.ctx.db)) {
      const ol = lang(o);
      await sendTo(
        s.ctx.db,
        o,
        "approval",
        {
          type: "buttons",
          text: t(ol, "reg_request", { branch: pm.branch_name, name: user.name ?? "?", phone: user.wa_id }),
          buttons: [
            { id: `reg_ok:${pm.id}`, title: t(ol, "btn_approve") },
            { id: `reg_no:${pm.id}`, title: t(ol, "btn_reject") },
          ],
        },
        `regreq:${pm.id}:${o.id}`,
        s.now,
      );
    }
    return true;
  }
  return false;
}
