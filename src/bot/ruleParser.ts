import { emptyIntent, type Intent, type InterpretInput } from "@/providers/ai";
import { addDays, parseHHMM } from "@/lib/time";
import { naturalParse, normalizeText } from "./naturalParser";

/**
 * Deterministic keyword parser. Used when the AI provider is unavailable (fallback text menus)
 * and as the mock interpreter in tests. Accepts simple mixed-language phrases.
 */
export const WEEKDAYS: Record<string, number> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };

function has(text: string, words: (string | RegExp)[]): boolean {
  return words.some((w) => (typeof w === "string" ? text.includes(w) : w.test(text)));
}

export function extractTimes(s: string): string[] {
  const out: string[] = [];
  const re = /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/gi;
  for (const m of s.matchAll(re)) {
    const raw = m[1];
    if (!/[:apm]/i.test(raw) && Number(raw) > 23) continue;
    const t = parseHHMM(raw);
    if (t) out.push(t);
  }
  return out;
}

export function extractDate(s: string, today: string): string | null {
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(s);
  if (iso) return iso[1];
  if (/\b(tomorrow|kal|udya)\b|उद्या|कल/.test(s)) return addDays(today, 1);
  if (/\b(yesterday)\b|काल/.test(s)) return addDays(today, -1);
  if (/\b(today|aaj)\b|आज/.test(s)) return today;
  return null;
}

export function splitBranches(s: string): string[] {
  return s
    .split(/,|\band\b|&/)
    .map((x) => x.replace(/\b(showroom|branch|branches)\b/gi, "").trim())
    .filter(Boolean);
}

/** "X at Baner", "X in Baner", "X for Baner" -> [X, Baner] */
function splitAt(s: string): [string, string | null] {
  const m = /^(.*?)\s+(?:at|in|for|@)\s+(.+)$/i.exec(s);
  return m ? [m[1].trim(), m[2].trim()] : [s.trim(), null];
}

function stripTrailingWhen(s: string): string {
  return s.replace(/\b(today|tomorrow|yesterday|this week|\d{4}-\d{2}-\d{2})\b.*$/i, "").trim();
}

type ParseInput = Pick<InterpretInput, "text" | "today" | "role"> & Partial<Pick<InterpretInput, "branches" | "tasks">>;

/**
 * Exact command forms first; then (unless `natural` is false) the same forms with polite filler removed, then the
 * everyday-language layer, which uses the known branch and task names (see ./naturalParser).
 */
export function ruleParse(input: ParseInput, opts: { natural?: boolean } = {}): Intent {
  const core = coreParse(input);
  if (opts.natural === false || core.intent !== "unknown") return core;
  const n = normalizeText(input.text);
  if (n && n !== input.text.trim()) {
    const again = coreParse({ ...input, text: n });
    if (again.intent !== "unknown") return again;
  }
  const nat = naturalParse(input.text, { today: input.today, role: input.role, known: { branches: input.branches ?? [], tasks: input.tasks ?? [] } });
  return nat.intent !== "unknown" ? nat : core;
}

function coreParse(input: ParseInput): Intent {
  const raw = input.text.trim();
  const t = raw.toLowerCase();
  const i = (name: Intent["intent"]) => emptyIntent(name);

  // --- universal -----------------------------------------------------------
  if (/^(stop|unsubscribe|बंद|band karo)$/i.test(t)) return i("stop");
  if (/^(help|madad|मदद|मदत|\?)$/.test(t)) return i("help");
  if (/^(language|bhasha|भाषा)\b/.test(t)) return i("change_language");
  if (/^(hi|hello|namaste|नमस्ते|नमस्कार)\b/.test(t) && t.length < 15) return i("greeting");

  const doneWords = ["done", "finished", "completed", "kar di", "kar diya", "ho gaya", "ho gayi", "कर दी", "कर दिया", "हो गया", "झाले", "केले", "केली", "पूर्ण"];
  if (input.role !== "owner" && has(t, doneWords) && !/^(reopen|extend)/.test(t)) {
    const x = i("claim_done");
    x.task_title = raw.replace(/\b(maine|mene|i have|i've|i)\b/gi, "").replace(/(done|finished|completed|kar di|kar diya|hai|ho gaya|ho gayi|कर दी|कर दिया|है|हो गया|झाले|केले|केली|पूर्ण)/gi, "").trim() || null;
    return x;
  }

  if (/^(checklist|tasks?|list|kaam|my tasks|काम|यादी|सूची)$/.test(t) || /^(show )?(today'?s )?checklist\b/.test(t)) {
    // An owner saying "tasks" means definitions; "checklist <branch>" means a branch checklist.
    if (input.role === "owner" && /^tasks?$/.test(t)) return i("list_tasks");
    const x = i("show_checklist");
    const m = /checklist\s+(?:for|at|of)?\s*(.+)$/i.exec(raw);
    if (m) x.branch_names = splitBranches(m[1]);
    return x;
  }

  if (input.role !== "owner") {
    // Employees asking for owner-level information: classify so access can be denied and recorded.
    if (/\b(report|status|summary)\b/.test(t)) return i("show_report");
    if (/\b(photo|evidence)\b/.test(t)) {
      const x = i("view_evidence");
      const [task, br] = splitAt(stripTrailingWhen(raw.replace(/^(show\s+)?(photo|evidence)\s+(of\s+)?/i, "")));
      x.task_title = task || null;
      if (br) x.branch_names = splitBranches(br);
      return x;
    }
    return i("unknown");
  }

  // --- owner ---------------------------------------------------------------
  if (/^(status|current status|show current status)$/.test(t)) return i("show_status");
  if (/^(report|daily report|today'?s report)$/.test(t)) return i("show_report");
  if (/^(branches|list branches|showrooms)$/.test(t)) return i("list_branches");
  if (/^(staff|employees|list staff|team)$/.test(t)) return i("list_staff");
  if (/^(tasks|list tasks|task list)$/.test(t)) return i("list_tasks");

  let m: RegExpExecArray | null;

  if ((m = /^add\s+(?:branch\s+)?(.+?)\s+(?:showroom|branch)$/i.exec(raw)) || (m = /^add\s+branch\s+(.+)$/i.exec(raw))) {
    const x = i("add_branch");
    x.branch_names = [m[1].trim()];
    return x;
  }
  if ((m = /^(deactivate|disable|close)\s+(?:branch\s+)?(.+)$/i.exec(raw))) {
    const x = i("deactivate_branch");
    x.branch_names = splitBranches(m[2]);
    return x;
  }
  if ((m = /^(reactivate|enable|reopen branch)\s+(?:branch\s+)?(.+)$/i.exec(raw))) {
    const x = i("reactivate_branch");
    x.branch_names = splitBranches(m[2]);
    return x;
  }
  if ((m = /^(?:rotate\s+)?qr\s+(?:for\s+)?(.+)$/i.exec(raw))) {
    const x = i("rotate_qr");
    x.branch_names = splitBranches(m[1]);
    return x;
  }
  if ((m = /^edit\s+(?:branch\s+)?(.+?)\s+radius\s+(\d+)/i.exec(raw))) {
    const x = i("edit_branch");
    x.branch_names = splitBranches(m[1]);
    x.radius_m = Number(m[2]);
    return x;
  }
  if ((m = /^(?:change\s+)?location\s+(?:of\s+)?(.+)$/i.exec(raw))) {
    const x = i("edit_branch");
    x.branch_names = splitBranches(m[1]);
    x.missing_fields = ["location"];
    return x;
  }
  if ((m = /^invite\s+(.+?)\s+\+?(\d[\d\s-]{8,})\s+(?:to|at|for)\s+(.+?)(?:\s+as\s+(.+))?$/i.exec(raw))) {
    const x = i("invite_employee");
    x.person_name = m[1].trim();
    x.phone = m[2].replace(/\D/g, "");
    x.branch_names = splitBranches(m[3]);
    x.responsibility = m[4]?.trim() ?? null;
    return x;
  }
  if (/^invite\b/i.test(raw)) {
    const x = i("invite_employee");
    x.missing_fields = ["person_name", "phone", "branch"];
    return x;
  }
  if ((m = /^transfer\s+(.+?)\s+to\s+(.+)$/i.exec(raw))) {
    const x = i("transfer_employee");
    x.person_name = m[1].trim();
    x.target_branch_name = m[2].replace(/\b(showroom|branch)\b/gi, "").trim();
    return x;
  }
  if ((m = /^(?:remove|deactivate)\s+(?:employee|staff)\s+(.+)$/i.exec(raw))) {
    const x = i("deactivate_employee");
    x.person_name = m[1].trim();
    return x;
  }
  if ((m = /^copy\s+(?:tasks|checklist)\s+from\s+(.+?)\s+to\s+(.+)$/i.exec(raw))) {
    const x = i("copy_tasks");
    x.branch_names = splitBranches(m[1]);
    x.target_branch_name = m[2].replace(/\b(showroom|branch)\b/gi, "").trim();
    return x;
  }

  if ((m = /^(?:add|new|create)\s+(?:an?\s+)?(?:new\s+)?(urgent\s+)?task\b[:\s]*(.*)$/i.exec(raw))) {
    const x = i("add_task");
    x.urgent = Boolean(m[1]);
    let rest = m[2].trim().replace(/^(?:for|to|called|named|of)\s+/i, "").replace(/^(?:a|an|the)\s+/i, "");
    if (!rest) {
      // "add a task" on its own: the owner bot asks for the details step by step.
      x.missing_fields = ["task_title"];
      return x;
    }
    const area = /\barea\s+([^;]+?)(?=\s+(?:due|by|daily|weekly|monthly|from|criteria|today|tomorrow|on)\b|$)/i.exec(rest);
    if (area) x.expected_area = area[1].trim();
    const crit = /\bcriteria\s+(.+)$/i.exec(rest);
    if (crit) {
      x.criteria = crit[1].split(/;|\|/).map((c) => c.trim()).filter(Boolean);
      rest = rest.slice(0, crit.index);
    }
    const due = /\b(?:due|by)\s+([\d:apm,\s]+?)(?=\s+(?:from|area|daily|weekly|monthly|today|tomorrow|on)\b|$)/i.exec(rest);
    if (due) x.due_times = extractTimes(due[1]);
    else {
      // "at 11am", "before 10:30", "at 9 and 5"
      const at = /\b(?:at|before)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*(?:,|and|&)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)*)(?=\s|$)/i.exec(rest);
      if (at) {
        x.due_times = extractTimes(at[1]);
        rest = rest.slice(0, at.index) + rest.slice(at.index + at[0].length);
      }
    }
    const rel = /\bfrom\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i.exec(rest);
    if (rel) x.release_time = parseHHMM(rel[1]);
    const everyDay = /\bevery\s+((?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?:\s*(?:,|and|&)\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)*)/i.exec(rest);
    if (/\bdaily|every\s*day|everyday|roz\b/i.test(rest)) x.schedule_kind = "daily";
    else if (everyDay) {
      x.schedule_kind = "weekly";
      x.weekdays = extractWeekdays(everyDay[1]);
    }
    else if ((m = /\bweekly(?:\s+on\s+([a-z,\s]+))?/i.exec(rest))) {
      x.schedule_kind = "weekly";
      x.weekdays = (m[1] ?? "").split(/[,\s]+/).map((d) => WEEKDAYS[d.slice(0, 3).toLowerCase()]).filter(Boolean);
    } else if ((m = /\bmonthly(?:\s+on\s+([\d,\s]+))?/i.exec(rest))) {
      x.schedule_kind = "monthly";
      x.month_days = (m[1] ?? "1").split(/[,\s]+/).map(Number).filter((n) => n >= 1 && n <= 31);
    } else {
      // Only a stated date makes it one-time; otherwise the owner is asked how often.
      const d = extractDate(rest.toLowerCase(), input.today);
      if (d) {
        x.schedule_kind = "once";
        x.date = d;
      }
    }
    // Title and branches: "<title> at <branches>" before the first keyword.
    const head = rest.split(/\s+(?:due|by|from|area|daily|weekly|monthly|today|tomorrow|on|criteria|every|everyday)\b/i)[0];
    const [title, br] = splitAt(head);
    x.task_title = title || null;
    if (br) {
      if (/^all\b/i.test(br)) x.all_branches = true;
      else x.branch_names = splitBranches(br);
    }
    if (!x.expected_area && x.task_title) x.expected_area = x.task_title.replace(/\b(cleaning|clean|wipe|safai)\b/gi, "").trim() || x.task_title;
    if (!x.due_times.length) x.missing_fields.push("due_time");
    if (!x.all_branches && !x.branch_names.length) x.missing_fields.push("branch");
    return x;
  }

  const taskVerb = /^(pause|resume|remove|delete)\s+task\s+(.+)$/i.exec(raw);
  if (taskVerb) {
    const verb = taskVerb[1].toLowerCase();
    const x = i(verb === "pause" ? "pause_task" : verb === "resume" ? "resume_task" : "remove_task");
    x.task_title = taskVerb[2].trim();
    return x;
  }

  if ((m = /^extend\s+(.+?)\s+(?:by\s+(\d+)\s*(?:m|min|mins|minutes)?|to\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))\s*$/i.exec(raw))) {
    const x = i("extend_deadline");
    const [task, br] = splitAt(m[1]);
    x.task_title = task;
    if (br) x.branch_names = splitBranches(br);
    if (m[2]) x.minutes = Number(m[2]);
    if (m[3]) x.due_times = [parseHHMM(m[3])!].filter(Boolean);
    x.date = input.today;
    return x;
  }
  if ((m = /^(reopen|cancel)\s+(.+)$/i.exec(raw))) {
    const x = i(m[1].toLowerCase() === "reopen" ? "reopen_task" : "cancel_task");
    const when = extractDate(m[2].toLowerCase(), input.today);
    const reasonM = /\bbecause\s+(.+)$/i.exec(m[2]);
    const body = stripTrailingWhen(m[2].replace(/\bbecause\s+.+$/i, ""));
    const [task, br] = splitAt(body);
    x.task_title = task;
    if (br) x.branch_names = splitBranches(br);
    x.date = when ?? input.today;
    x.reason = reasonM?.[1] ?? null;
    return x;
  }
  if ((m = /^remind\s+(?:staff\s+)?(?:at\s+)?(.+)$/i.exec(raw))) {
    const x = i("remind_staff");
    if (/^(all|everyone|everybody)\b/i.test(m[1])) x.all_branches = true;
    else x.branch_names = splitBranches(m[1]);
    return x;
  }
  if ((m = /^who\s+submitted\s+(.+)$/i.exec(raw))) {
    const x = i("query_submitter");
    const when = extractDate(m[1].toLowerCase(), input.today);
    const body = m[1].replace(/\?$/, "").replace(/\b(yesterday'?s|today'?s)\b/gi, "").replace(/\bphoto\b/gi, "");
    const [task, br] = splitAt(stripTrailingWhen(body));
    x.task_title = task.trim();
    if (br) x.branch_names = splitBranches(br);
    x.date = when ?? (/yesterday/i.test(m[1]) ? addDays(input.today, -1) : input.today);
    return x;
  }
  if (/\bmissed\b|\blate\b.*\bweek\b/i.test(t)) return i("query_missed");
  if ((m = /^(?:show\s+)?(?:photo|evidence)\s+(?:of\s+|for\s+)?(.+)$/i.exec(raw))) {
    const x = i("view_evidence");
    const when = extractDate(m[1].toLowerCase(), input.today);
    const [task, br] = splitAt(stripTrailingWhen(m[1]));
    x.task_title = task;
    if (br) x.branch_names = splitBranches(br);
    x.date = when ?? input.today;
    return x;
  }
  return i("unknown");
}

/** Weekday names/abbreviations in a phrase ("mon, thu", "Monday and Friday") as ISO weekday numbers. */
export function extractWeekdays(s: string): number[] {
  const out = new Set<number>();
  for (const m of s.toLowerCase().matchAll(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/g)) out.add(WEEKDAYS[m[1]]);
  return [...out].sort();
}
