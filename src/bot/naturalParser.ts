import { emptyIntent, type Intent } from "@/providers/ai";
import { addDays } from "@/lib/time";
import { extractDate, extractTimes, splitBranches } from "./ruleParser";

/**
 * Everyday-language layer on top of the keyword parser, for running without Claude (the local simulator) and as the
 * fallback when Claude is unavailable. It uses the business's own branch and task names, so word order is free:
 * "can you give Baner 30 more minutes for floor cleaning?" → extend Floor cleaning at Baner by 30.
 * Every change still goes through the Confirm / Edit / Cancel summary, so a wrong guess is never applied silently.
 */
export interface Known {
  branches: string[];
  tasks: string[];
}

const LEAD = [
  "hey bot", "hi bot", "hello bot", "hey", "hi", "hello", "ok", "okay", "so", "and", "also", "now", "bhai", "ji", "sir",
  "please", "pls", "plz", "kindly", "just", "quickly", "zara", "jara",
  "can you", "could you", "would you", "will you", "can u", "could u", "pls can you",
  "i want to", "i want you to", "i'd like to", "i would like to", "i need to", "i need you to", "i wanna", "let's", "lets",
  "help me", "tell me", "show me", "let me see", "let me know", "give me", "send me", "get me",
];
const TRAIL = ["please", "pls", "plz", "for me", "now", "right now", "asap", "thanks", "thank you", "na", "ji", "bhai", "kindly", "batao", "bata do", "dikhao", "bhejo"];

/** Strip polite filler and punctuation so the core command patterns can match ("Can you please show status?" → "status"). */
export function normalizeText(raw: string): string {
  let s = raw.trim().replace(/[?!.。]+$/g, "").replace(/\s+/g, " ").trim();
  for (let changed = true; changed; ) {
    changed = false;
    for (const w of LEAD) {
      const re = new RegExp(`^${esc(w)}\\b[,\\s]*`, "i");
      if (re.test(s)) {
        s = s.replace(re, "").trim();
        changed = true;
      }
    }
    for (const w of TRAIL) {
      const re = new RegExp(`[,\\s]*\\b${esc(w)}$`, "i");
      if (re.test(s) && s.length > w.length) {
        s = s.replace(re, "").trim();
        changed = true;
      }
    }
    const before = s;
    s = s.replace(/[?!.,]+$/g, "").trim();
    if (s !== before) changed = true;
  }
  return s;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/** Known branch names mentioned anywhere in the text ("Baner", "baner's"). */
export function findBranches(text: string, branches: string[]): string[] {
  const t = norm(text);
  return branches.filter((b) => new RegExp(`(^|[^\\p{L}])${esc(norm(b))}('s)?([^\\p{L}]|$)`, "u").test(t));
}

const GENERIC = new Set(["cleaning", "clean", "check", "task", "the", "and", "area", "daily", "safai", "wipe", "wiping"]);

/** Known task mentioned in the text: the full title, or (if unique) a task whose distinctive words all appear. */
export function findTask(text: string, tasks: string[]): string | null {
  const t = norm(text);
  const full = tasks.filter((x) => t.includes(norm(x))).sort((a, b) => b.length - a.length);
  if (full.length) return full[0];
  const words = new Set(t.split(/[^\p{L}\p{N}]+/u));
  const hits = tasks.filter((x) => {
    const key = norm(x).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !GENERIC.has(w));
    return key.length > 0 && key.every((w) => words.has(w) || words.has(w.replace(/s$/, "")) || words.has(`${w}s`));
  });
  return hits.length === 1 ? hits[0] : null;
}

function allBranches(t: string): boolean {
  return /\b(all|every|each)\s+(the\s+)?(branch|branches|showroom|showrooms|stores?)\b|\b(everywhere|everyone|everybody)\b|\bsab(hi)?\s+(branch|showroom)|\bsabko\b/.test(t);
}

/** "30 more minutes", "1 hour", "half an hour", "aadha ghanta" → minutes. */
export function extractMinutes(t: string): number | null {
  let m = /(\d+(?:\.\d+)?)\s*(?:more\s+|extra\s+|aur\s+)?(?:h|hr|hrs|hour|hours|ghanta|ghante)\b/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60);
  m = /(\d+)\s*(?:more\s+|extra\s+|aur\s+)?(?:m|min|mins|minute|minutes|minat)\b/.exec(t);
  if (m) return Number(m[1]);
  if (/\bhalf\s+(an\s+)?hour\b|\baadha\s+ghanta\b/.test(t)) return 30;
  if (/\b(an|one|1|ek)\s+(more\s+)?(hour|ghanta)\b/.test(t)) return 60;
  return null;
}

/** Time after "to / until / till / at" ("push it to 6 pm"). */
function extractTargetTime(t: string): string | null {
  const m = /\b(?:to|until|till|upto|up to|at)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/.exec(t);
  if (!m) return null;
  if (!/[:apm]/i.test(m[1]) && Number(m[1]) > 12 && Number(m[1]) > 23) return null;
  return extractTimes(m[1])[0] ?? null;
}

function resolveDate(t: string, today: string): string {
  if (/\byesterday'?s?\b|\bkal\s+ka\b/.test(t)) return addDays(today, -1);
  return extractDate(t, today) ?? today;
}

/** Leftover words after removing known names and filler: a best-effort task title when no known task matched. */
function residualTitle(raw: string, remove: (string | RegExp)[]): string | null {
  let s = ` ${raw.toLowerCase()} `;
  for (const r of remove) s = s.replace(typeof r === "string" ? new RegExp(`\\b${esc(r.toLowerCase())}('s)?\\b`, "g") : r, " ");
  s = s
    .replace(/\b(yesterday'?s?|today'?s?|tomorrow'?s?|this morning|tonight)\b/g, " ")
    .replace(/\b(the|a|an|of|for|at|in|on|to|by|from|task|tasks|job|work|showroom|branch|photo|picture|pic|image|please|me|my|our|is|was|it|that|this|again|properly|kaam)\b/g, " ")
    .replace(/[?.,!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length >= 3 ? s : null;
}

export function naturalParse(raw: string, input: { today: string; role: "owner" | "employee"; known?: Known }): Intent {
  const text = normalizeText(raw);
  const t = norm(text);
  const known = input.known ?? { branches: [], tasks: [] };
  const i = (name: Intent["intent"]) => emptyIntent(name);
  const branches = findBranches(t, known.branches);
  const all = allBranches(t);
  const task = findTask(t, known.tasks);
  const withPlace = (x: Intent) => {
    if (branches.length) x.branch_names = branches;
    else if (all) x.all_branches = true;
    return x;
  };
  const titleOr = (drop: (string | RegExp)[]) => task ?? (known.tasks.length ? null : residualTitle(text, [...known.branches, ...drop]));

  // --- any role ------------------------------------------------------------
  if (/^(good\s+(morning|afternoon|evening)|namaskar|ram ram|salaam|hii+|helo|hey there)\b/.test(t) && t.length < 25) return i("greeting");
  if (/\b(what can you do|how does (this|it) work|how to use|what (are|r) (the )?(commands|options)|commands|options|menu|guide me|kaise use)\b/.test(t)) return i("help");
  if (/\b(change|switch|set)\b.*\b(language|bhasha|hindi|marathi|english|hinglish)\b|\b(in|mein)\s+(hindi|marathi|english)\b/.test(t)) return i("change_language");

  if (input.role === "employee") {
    if (/\b(what|which|kya|kaunsa|konsa)\b.*\b(do|karna|karu|karun|work|kaam|tasks?|job|duty)\b|\b(my|mera|meri|aaj ka|today'?s)\s+(work|tasks?|kaam|duty|list|jobs?)\b|\b(any|koi)\s+(work|tasks?|kaam)\b|\b(pending|baaki|bacha)\b/.test(t))
      return i("show_checklist");
    let m: RegExpExecArray | null;
    if ((m = /^(?:start|begin|do|doing|i'?ll do|i will do|i am doing|i'?m doing|let me do|shuru karo|shuru)\s+(?:the\s+)?(.+?)(?:\s+(?:task|now|kaam))?$/.exec(t))) {
      const x = i("claim_done");
      x.task_title = m[1];
      return x;
    }
    if (/\b(cleaned|wiped|mopped|swept|tidied|saaf kar (diya|di|liya)|safai (ho gayi|kar di))\b/.test(t)) {
      const x = i("claim_done");
      x.task_title = residualTitle(text, [/\b(i|i've|i have|have|just|cleaned|wiped|mopped|swept|tidied|saaf|kar|diya|di|liya|safai|ho|gayi)\b/g]);
      return x;
    }
    if (/\b(report|status|summary)\b/.test(t)) return i("show_report");
    return i("unknown");
  }

  // --- owner: questions ----------------------------------------------------
  let m: RegExpExecArray | null;

  // Who did it: "who did floor cleaning at Baner yesterday", "who cleaned the entrance", "kisne kiya"
  if (/^(who|kisne|kaun)\b.*\b(did|done|cleaned|submitted|completed|finished|uploaded|took|kiya|ki|kari|banaya)\b|\bwho\s+(cleaned|did|submitted)\b/.test(t)) {
    const x = withPlace(i("query_submitter"));
    x.task_title = titleOr([/\b(who|kisne|kaun|did|done|cleaned|submitted|completed|finished|uploaded|took|kiya|ki|kari|photo)\b/g]);
    x.date = resolveDate(t, input.today);
    return x;
  }
  // Missed / late
  if (/\b(missed|miss|late|overdue|delayed|not done on time|skipped|chhoot|chhut)\b/.test(t) && !extractMinutes(t) && !/\b(extend|give|push|delay it|postpone)\b/.test(t)) {
    if (/\b(week|this week|so far|recently|hafte|lately)\b/.test(t) || !branches.length) return i("query_missed");
  }
  // Photo
  if (/\b(photo|photos|pic|pics|picture|pictures|image|images|evidence|proof|snap)\b/.test(t) && !/\b(who)\b/.test(t)) {
    const x = withPlace(i("view_evidence"));
    x.task_title = titleOr([/\b(show|see|view|send|get|open|check|look|can|i|photo|photos|pic|pics|picture|pictures|image|images|evidence|proof|snap|dikhao|bhejo)\b/g]);
    x.date = resolveDate(t, input.today);
    return x;
  }

  // --- owner: changes ------------------------------------------------------
  // Extend: "give Baner 30 more minutes for floor cleaning", "push floor cleaning at Wakad to 6 pm"
  const minutes = extractMinutes(t);
  const extendVerb = /\b(extend|extension|more time|extra time|give|push|delay|postpone|move|shift|aur time|time do|time de)\b/.test(t);
  if (extendVerb && (minutes != null || /\b(push|postpone|delay|move|shift|extend)\b.*\b(to|until|till)\s+\d/.test(t))) {
    const target = minutes == null ? extractTargetTime(t) : null;
    if (minutes != null || target) {
      const x = withPlace(i("extend_deadline"));
      x.task_title = task ?? (known.tasks.length ? null : residualTitle(text, [...known.branches, /\b\d+(\.\d+)?\s*\w*\b/g, /\b(extend|extension|the|deadline|more|extra|time|give|push|delay|postpone|move|shift|by|minutes?|mins?|hours?|hrs?|half|an|until|till|am|pm)\b/g]));
      if (minutes != null) x.minutes = minutes;
      if (target) x.due_times = [target];
      x.date = input.today;
      return x;
    }
  }
  // Remind: "send a reminder to Baner", "remind everyone", "nudge the Wakad team", "sabko yaad dilao"
  if (/\b(remind|reminder|nudge|ping|chase|follow up|followup|yaad dila|yaad dilao)\b/.test(t)) {
    const x = i("remind_staff");
    if (branches.length) x.branch_names = branches;
    else if (all || /\b(everyone|everybody|all staff|all of them|whole team|sabko|sab ko|all)\b/.test(t)) x.all_branches = true;
    return x;
  }
  // Reopen: "redo floor cleaning at Baner", "floor cleaning at Baner wasn't done properly", "do it again"
  if (/\b(redo|re-do|reopen|re-open|do (it )?again|once more|not (done )?(properly|right|clean)|wasn'?t (done )?(properly|right|clean)|not clean|dirty again|phir se|dobara|fir se)\b/.test(t)) {
    const x = withPlace(i("reopen_task"));
    x.task_title = titleOr([/\b(redo|re-do|reopen|re-open|do|again|once|more|not|done|properly|right|clean|wasn'?t|dirty|phir|se|dobara|fir|get|ask|them|to|it|have|be|been|has|was|should)\b/g]);
    x.date = resolveDate(t, input.today);
    x.reason = /\b(?:because|as|since|kyunki)\s+(.+)$/.exec(text)?.[1] ?? null;
    return x;
  }
  // Cancel today's run: "skip floor cleaning at Baner today", "no need for ... today"
  if ((task || branches.length) && /\b(skip|no need|not needed|cancel|don'?t need .* today|nahi chahiye)\b/.test(t) && !/\b(task)\b.*\b(for good|forever|permanently)\b/.test(t)) {
    const x = withPlace(i("cancel_task"));
    x.task_title = titleOr([/\b(skip|no|need|not|needed|cancel|don'?t|nahi|chahiye|for|today|it)\b/g]);
    x.date = resolveDate(t, input.today);
    x.reason = /\b(?:because|as|since|kyunki)\s+(.+)$/.exec(text)?.[1] ?? null;
    return x;
  }
  // Pause / resume / remove a task definition
  if (task && /\b(pause|hold|on hold|suspend|stop .* for (now|a while|some time)|band karo)\b/.test(t)) {
    const x = i("pause_task");
    x.task_title = task;
    return x;
  }
  if (task && /\b(resume|restart|unpause|start again|turn .* back on|chalu karo|wapas shuru)\b/.test(t)) {
    const x = i("resume_task");
    x.task_title = task;
    return x;
  }
  if (task && /\b(remove|delete|drop|get rid of|don'?t need .* anymore|no longer needed|hata do|hatao)\b/.test(t)) {
    const x = i("remove_task");
    x.task_title = task;
    return x;
  }
  // Invite: "add Neha 9800000005 to Baner", "Neha 98000 00005 will join Wakad as cleaner"
  const phone = /\+?\d[\d\s-]{8,}\d/.exec(text)?.[0];
  if (phone && /\b(invite|add|hire|hired|onboard|join|joining|new|staff|employee|member|register)\b/.test(t)) {
    const x = i("invite_employee");
    x.phone = phone.replace(/\D/g, "");
    const before = text.slice(0, text.indexOf(phone));
    const name = before
      .replace(/\b(invite|add|hire|hired|onboard|register|new|employee|staff|member|person|named|called|our|a|an|the|to|team|please|number|no|whatsapp|with|phone|mobile|ka|is|and)\b/gi, " ")
      .replace(/[:,]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    x.person_name = name || null;
    if (branches.length) x.branch_names = branches;
    else {
      const b = /\b(?:to|at|in|for)\s+(.+?)(?:\s+as\s+.+)?$/i.exec(text.slice(text.indexOf(phone) + phone.length));
      if (b) x.branch_names = splitBranches(b[1].replace(/\b(team|showroom|branch)\b/gi, ""));
    }
    x.responsibility = /\bas\s+(?:a\s+|an\s+|the\s+)?(.+)$/i.exec(text)?.[1]?.trim() ?? null;
    return x;
  }
  // Transfer: "move Ravi to Wakad", "shift Ravi to the Wakad showroom"
  if ((m = /^(?:move|shift|send|transfer|post)\s+(.+?)\s+(?:to|in|into)\s+(?:the\s+)?(.+?)(?:\s+(?:showroom|branch|team))?(?:\s+from\s+.+)?$/i.exec(text)) && !task) {
    const x = i("transfer_employee");
    x.person_name = m[1].trim();
    x.target_branch_name = findBranches(m[2], known.branches)[0] ?? m[2].trim();
    return x;
  }
  // Employee left: "Ravi has left", "Ravi quit", "remove Ravi"
  if (
    (m = /^(.+?)\s+(?:has\s+|have\s+)?(?:left|quit|resigned|is leaving|no longer works here|stopped coming|chala gaya|chhod diya)\b/i.exec(text)) &&
    /^[\p{L} .]{2,30}$/u.test(m[1]) &&
    !/\b(what|what'?s|whats|which|who|is|anything|how|much|kya|kitna|tasks?|work|kaam)\b/i.test(m[1]) &&
    !findBranches(m[1], known.branches).length
  ) {
    const x = i("deactivate_employee");
    x.person_name = m[1].replace(/\b(employee|staff|our)\b/gi, "").trim();
    return x;
  }
  if ((m = /^(?:remove|fire|let go|deactivate|block)\s+(?:employee\s+|staff\s+)?(.+)$/i.exec(text)) && !task && !findBranches(m[1], known.branches).length) {
    const x = i("deactivate_employee");
    x.person_name = m[1].trim();
    return x;
  }
  // New branch: "open a new showroom in Kharadi", "we opened Kharadi showroom"
  if ((m = /\b(?:open(?:ed|ing)?|add|new|start(?:ed)?)\s+(?:a\s+)?(?:new\s+)?(?:showroom|branch)\s+(?:in|at|called|named)?\s*(.+)$/i.exec(text)) || (m = /\b(?:opened|opening)\s+(?:a\s+|our\s+)?(?:new\s+)?(.+?)\s+(?:showroom|branch)$/i.exec(text))) {
    const x = i("add_branch");
    x.branch_names = [m[1].trim()];
    return x;
  }

  // --- owner: lists and overviews -------------------------------------------
  if (/\b(report|summary|hisaab|hisab)\b|\bhow did (we|it|today|the day|things) (go|do)\b/.test(t)) return i("show_report");
  if (/\b(staff|employees|team|workers|people|cleaners|log)\b/.test(t) && /\b(who|show|list|my|all|how many|kaun|kitne|see|our)\b/.test(t)) return i("list_staff");
  if (/\b(who (works|is working)|who'?s working)\b/.test(t)) return i("list_staff");
  if (/\b(branches|showrooms|locations|stores)\b/.test(t) && !branches.length) return i("list_branches");
  // A branch named with a progress question → that branch's checklist
  if (branches.length === 1 && /\b(left|pending|remaining|done|finished|complete|completed|checklist|tasks?|status|progress|update|how|what'?s|kya|baaki|bacha|going)\b/.test(t)) {
    const x = i("show_checklist");
    x.branch_names = branches;
    return x;
  }
  if (/\b(tasks|task list|all tasks)\b/.test(t) && /\b(what|which|show|list|all|my|set up|setup|have|kaun|kya)\b/.test(t) && !/\b(pending|left|remaining|due|open)\b/.test(t)) return i("list_tasks");
  if (/\b(status|update|updates|progress|overview|pending|remaining|left|going on|happening|how('?s| is| are) (it|things|everything|work|we|the showrooms|my showrooms)|kya chal raha|sab theek|kitna (kaam )?baaki|anything (due|pending|left))\b/.test(t))
    return i("show_status");
  return i("unknown");
}
