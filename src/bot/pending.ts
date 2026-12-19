import { t } from "@/i18n/messages";
import { localDate } from "@/lib/time";
import type { Intent } from "@/providers/ai";
import { listBranches, resolveByName } from "@/domain/branches";
import type { BranchRow } from "@/domain/types";
import { extractDate, extractTimes, extractWeekdays, ruleParse, splitBranches } from "./ruleParser";
import { clearConv, setConv, type Session } from "./session";

/**
 * Follow-up questions for incomplete owner requests. When a request lacks something (task name, branch, due time,
 * how often), the partial request is kept in the conversation and the owner is asked one focused question.
 * The next message is read as the answer and merged into the kept request.
 */
export type PendingField = "task_title" | "branch" | "due_time" | "schedule" | "weekdays";

const FIELD_ALIASES: Record<PendingField, string[]> = {
  task_title: ["task_title", "title"],
  branch: ["branch", "branches", "branch_names"],
  due_time: ["due_time", "due_times", "time"],
  schedule: ["schedule", "schedule_kind"],
  weekdays: ["weekdays"],
};

const ALL_WORDS = /^(all|all branches|every branch|everywhere|both|sab|sabhi|sab mein|dono|सभी|सब|सर्व|दोन्ही)\b/i;
const CANCEL_WORDS = /^(cancel|stop|nevermind|never mind|leave it|chhodo|rehne do|रद्द|छोड़ो|राहू द्या)$/i;

export async function askFor(s: Session, intent: Intent, field: PendingField, prefix?: string): Promise<void> {
  await setConv(s.ctx.db, s.user!.id, "intent_pending", { intent, field }, s.now);
  const l = s.lang;
  const lead = prefix ? `${prefix}\n\n` : "";
  const title = intent.task_title ?? "";
  switch (field) {
    case "task_title":
      return s.reply(lead + t(l, "ask_task_title"));
    case "branch": {
      const branches = await listBranches(s.ctx.db, { activeOnly: true });
      const text = lead + (intent.intent === "add_task" && title ? t(l, "ask_task_branch", { title }) : t(l, "ask_branch"));
      return s.reply({
        type: "list",
        text,
        button: t(l, "pick_branch"),
        sections: [
          {
            title: t(l, "pick_branch"),
            rows: [{ id: "ans:all", title: t(l, "all_branches") }, ...branches.slice(0, 9).map((b) => ({ id: `ans:${b.name}`, title: b.name.slice(0, 24) }))],
          },
        ],
      });
    }
    case "due_time":
      return s.reply(lead + t(l, "ask_task_due", { title }));
    case "schedule":
      return s.reply({
        type: "buttons",
        text: lead + t(l, "ask_task_schedule", { title }),
        buttons: [
          { id: "ans:daily", title: t(l, "ans_daily") },
          { id: "ans:today", title: t(l, "ans_today") },
          { id: "ans:weekly", title: t(l, "ans_weekly") },
        ],
      });
    case "weekdays":
      return s.reply(lead + t(l, "ask_task_weekdays", { title }));
  }
}

/** Reads schedule words from an answer. Returns false when nothing schedule-like was said. */
function applySchedule(x: Intent, text: string, today: string): boolean {
  const tl = text.toLowerCase();
  const days = extractWeekdays(tl);
  if (/\b(daily|every ?day|everyday|roz|rozana|har din)\b|दररोज|रोज़|रोज|हर दिन/.test(tl)) {
    x.schedule_kind = "daily";
    x.date = null;
    return true;
  }
  if (/\b(weekly|every week|har hafte)\b|साप्ताहिक|हर हफ्ते/.test(tl) || days.length) {
    x.schedule_kind = "weekly";
    x.weekdays = days;
    x.date = null;
    return true;
  }
  if (/\b(monthly|every month)\b|मासिक/.test(tl)) {
    x.schedule_kind = "monthly";
    const n = [...tl.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\b/g)].map((m) => Number(m[1])).filter((d) => d >= 1 && d <= 31);
    x.month_days = n.length ? n : [1];
    x.date = null;
    return true;
  }
  const d = extractDate(tl, today);
  if (d || /\b(once|one time|only once|ek baar|just once)\b|एक बार|एकदा/.test(tl)) {
    x.schedule_kind = "once";
    x.date = d ?? today;
    return true;
  }
  return false;
}

/** Merge a deterministic reading of the answer into the pending request, or null if it does not answer it. */
export function fillPending(pending: Intent, field: PendingField, answer: string, today: string, branches: BranchRow[]): Intent | null {
  const x: Intent = structuredClone(pending);
  const text = answer.trim();
  if (!text) return null;
  switch (field) {
    case "task_title": {
      // The title answer may carry more ("Vehicle cleaning at Baner daily 10am"): read it as a full add-task request.
      const body = text.replace(/^(?:add|new|create)\s+(?:an?\s+)?(?:new\s+)?task\b[:\s]*/i, "");
      const sub = ruleParse({ text: `add task ${body}`, today, role: "owner" });
      if (!sub.task_title) return null;
      x.task_title = sub.task_title;
      x.expected_area = pending.expected_area ?? sub.expected_area;
      if (sub.branch_names.length || sub.all_branches) {
        x.branch_names = sub.branch_names;
        x.all_branches = sub.all_branches;
      }
      if (sub.due_times.length) x.due_times = sub.due_times;
      if (sub.schedule_kind) {
        x.schedule_kind = sub.schedule_kind;
        x.date = sub.date;
        x.weekdays = sub.weekdays;
        x.month_days = sub.month_days;
      }
      if (sub.criteria.length) x.criteria = sub.criteria;
      break;
    }
    case "branch": {
      if (ALL_WORDS.test(text)) {
        x.all_branches = true;
        x.branch_names = [];
        break;
      }
      const r = resolveByName(branches, splitBranches(text));
      if (!r.ok.length || r.missing.length || r.ambiguous.length) return null;
      x.branch_names = r.ok.map((b) => b.name);
      x.all_branches = false;
      break;
    }
    case "due_time": {
      const times = extractTimes(text);
      if (!times.length) return null;
      x.due_times = times;
      applySchedule(x, text, today); // "10am daily" answers both questions
      break;
    }
    case "schedule":
      if (!applySchedule(x, text, today)) return null;
      break;
    case "weekdays": {
      const days = extractWeekdays(text);
      if (!days.length) return null;
      x.schedule_kind = "weekly";
      x.weekdays = days;
      break;
    }
  }
  x.missing_fields = x.missing_fields.filter((f) => !FIELD_ALIASES[field].includes(f));
  x.clarification_question = null;
  return x;
}

/** Fields the AI filled in on top of the pending request (AI answers never erase what is already known). */
function mergeIntent(base: Intent, ai: Intent): Intent {
  const out: Intent = { ...base };
  for (const [k, v] of Object.entries(ai) as [keyof Intent, unknown][]) {
    if (k === "intent" || k === "missing_fields" || k === "clarification_question") continue;
    const empty = v == null || v === false || (Array.isArray(v) && !v.length) || v === "";
    if (!empty) (out as Record<string, unknown>)[k] = v;
  }
  out.missing_fields = ai.missing_fields;
  out.clarification_question = null;
  return out;
}

export type PendingOutcome = { kind: "filled"; intent: Intent } | { kind: "new"; intent: Intent | null } | { kind: "handled" };

/**
 * Interpret a message while a request is pending. "filled": continue the pending request. "new": the owner moved on
 * to something else (intent given if the AI already read it). "handled": a reply was sent (cancel or re-ask).
 */
export async function answerPending(s: Session, data: { intent: Intent; field: PendingField }, input: { text?: string; buttonId?: string }): Promise<PendingOutcome> {
  const { intent: pending, field } = data;
  const fromButton = input.buttonId?.startsWith("ans:") ? input.buttonId.slice(4) : null;
  const answer = (fromButton ?? input.text ?? "").trim();
  if (!answer) return { kind: "new", intent: null };
  if (CANCEL_WORDS.test(answer)) {
    await clearConv(s.ctx.db, s.user!.id);
    await s.reply(t(s.lang, "cancelled"));
    return { kind: "handled" };
  }
  const st = await s.settings();
  const today = localDate(s.now, st.timezone);
  const branches = await listBranches(s.ctx.db, { activeOnly: true });

  // A complete, different command abandons the pending one (checked first for free-text task names).
  // Only an exact command abandons the question; everyday-sentence guesses would misread plain answers ("mon and thu").
  const fresh = fromButton ? null : ruleParse({ text: answer, today, role: "owner" }, { natural: false });
  const isNewCommand = fresh && fresh.intent !== "unknown" && !(fresh.intent === pending.intent && field === "task_title");
  if (field === "task_title" && isNewCommand) {
    await clearConv(s.ctx.db, s.user!.id);
    return { kind: "new", intent: null };
  }

  const filled = fillPending(pending, field, answer, today, branches);
  if (filled) {
    await clearConv(s.ctx.db, s.user!.id);
    return { kind: "filled", intent: filled };
  }
  if (isNewCommand) {
    await clearConv(s.ctx.db, s.user!.id);
    return { kind: "new", intent: null };
  }

  // Let the AI read the answer in the context of the pending request (no-op offline: the mock has no context).
  try {
    const ai = await s.ctx.ai.interpret({
      text: answer,
      role: "owner",
      language: s.lang,
      localNow: new Intl.DateTimeFormat("en-IN", { timeZone: st.timezone, dateStyle: "full", timeStyle: "short" }).format(s.now),
      today,
      timezone: st.timezone,
      branches: branches.map((b) => b.name),
      tasks: [],
      pending: { intent: pending, field },
    });
    if (ai.intent === pending.intent) {
      await clearConv(s.ctx.db, s.user!.id);
      return { kind: "filled", intent: mergeIntent(pending, ai) };
    }
    if (ai.intent !== "unknown") {
      await clearConv(s.ctx.db, s.user!.id);
      return { kind: "new", intent: ai };
    }
  } catch {
    // AI unavailable: fall through to asking again.
  }
  await askFor(s, pending, field, t(s.lang, "pending_retry"));
  return { kind: "handled" };
}
