import type { Ctx } from "@/providers";
import type { Queryable } from "@/lib/db";
import { t, type Lang } from "@/i18n/messages";
import { addDays, fmtDate, fmtTime, isoWeekday, localDate, localToUtc } from "@/lib/time";
import type { OutMsg } from "@/providers/whatsapp";
import { isOpenOn } from "./branches";
import { getSettings } from "./settings";
import { activeOwners, sendTo } from "./users";
import type { BranchRow } from "./types";
import { lang } from "./types";

// ---------------------------------------------------------------------------
// Deterministic metrics (PRD §8 "Metric definitions"). All numbers come from database queries.
// ---------------------------------------------------------------------------
export interface BranchMetrics {
  branchId: string;
  name: string;
  status: "open" | "closed" | "inactive" | "no_tasks";
  total: number; // denominator: released, non-cancelled occurrences for the service date through the cutoff
  completed: number;
  late: number; // subset of completed: accepted evidence after the effective deadline
  missedOriginal: number; // completed on time only thanks to an extension
  pendingOrReserved: number;
  retake: number;
  verifying: number;
  review: number;
  overdue: number; // flag across outstanding categories
  future: number; // not yet released at cutoff
  retakeAttempts: number; // attempts, never additional tasks
  pendingTitles: string[];
  retakeTitles: string[];
}

export interface RecurringIssue {
  branchId: string;
  branch: string;
  definitionId: string;
  task: string;
  missed: number;
  opportunities: number;
}

export interface DailyMetrics {
  serviceDate: string;
  cutoff: Date;
  totals: { total: number; completed: number; late: number; outstanding: number; pct: number | null };
  branches: BranchMetrics[];
  recurring: RecurringIssue[];
}

export async function computeMetrics(q: Queryable, serviceDate: string, cutoff: Date, tz: string): Promise<DailyMetrics> {
  const branches = (await q.query<BranchRow>(`select * from branches order by name`)).rows;
  const rows = (
    await q.query<{
      branch_id: string;
      state: string;
      completed_late: boolean | null;
      completed_at: Date | null;
      original_due_at: Date;
      due_at: Date;
      release_at: Date;
      title: string;
      retakes: string;
    }>(
      `select o.branch_id, o.state, o.completed_late, o.completed_at, o.original_due_at, o.due_at, o.release_at, o.title,
              (select count(*) from submissions s where s.occurrence_id = o.id and s.status = 'retake_required') retakes
       from occurrences o where o.service_date = $1 and o.state <> 'cancelled'`,
      [serviceDate],
    )
  ).rows;
  const wd = isoWeekday(serviceDate);
  const out: BranchMetrics[] = [];
  for (const b of branches) {
    const mine = rows.filter((r) => r.branch_id === b.id);
    const released = mine.filter((r) => r.release_at <= cutoff);
    const m: BranchMetrics = {
      branchId: b.id,
      name: b.name,
      status: "open",
      total: released.length,
      completed: 0,
      late: 0,
      missedOriginal: 0,
      pendingOrReserved: 0,
      retake: 0,
      verifying: 0,
      review: 0,
      overdue: 0,
      future: mine.length - released.length,
      retakeAttempts: 0,
      pendingTitles: [],
      retakeTitles: [],
    };
    for (const r of released) {
      m.retakeAttempts += Number(r.retakes);
      if (r.state === "completed") {
        m.completed++;
        if (r.completed_late) m.late++;
        else if (r.completed_at && r.completed_at > r.original_due_at) m.missedOriginal++;
        continue;
      }
      if (r.due_at < cutoff) m.overdue++;
      if (r.state === "pending" || r.state === "reserved") {
        m.pendingOrReserved++;
        m.pendingTitles.push(r.title);
      } else if (r.state === "retake_required") {
        m.retake++;
        m.retakeTitles.push(r.title);
      } else if (r.state === "verifying") m.verifying++;
      else if (r.state === "needs_review") m.review++;
    }
    if (!b.active && m.total === 0) m.status = "inactive";
    else if (m.total === 0 && m.future === 0) m.status = isOpenOn(b, serviceDate, wd) ? "no_tasks" : "closed";
    out.push(m);
  }
  const total = out.reduce((a, b) => a + b.total, 0);
  const completed = out.reduce((a, b) => a + b.completed, 0);
  const late = out.reduce((a, b) => a + b.late, 0);
  const outstanding = out.reduce((a, b) => a + b.pendingOrReserved + b.retake + b.verifying + b.review, 0);
  return {
    serviceDate,
    cutoff,
    totals: { total, completed, late, outstanding, pct: total ? Math.round((completed / total) * 100) : null },
    branches: out,
    recurring: await recurringIssues(q, serviceDate, cutoff),
  };
}

/**
 * Same branch and task missed the deadline at least twice in the rolling seven-day window, counted over distinct
 * scheduled occurrences. A miss is "no accepted evidence by the effective deadline" (receipt time, so provider delays
 * never count when timely evidence later passes).
 */
export async function recurringIssues(q: Queryable, serviceDate: string, cutoff: Date, minMisses = 2): Promise<RecurringIssue[]> {
  const r = await q.query<{ branch_id: string; branch: string; definition_id: string; task: string; missed: string; opportunities: string }>(
    `select o.branch_id, b.name branch, o.definition_id, min(o.title) task,
            count(*) filter (where (o.completed_at is null and o.due_at < $3) or o.completed_at > o.due_at) missed,
            count(*) opportunities
     from occurrences o join branches b on b.id = o.branch_id
     where o.service_date between $1 and $2 and o.state <> 'cancelled' and o.due_at <= $3
     group by o.branch_id, b.name, o.definition_id
     having count(*) filter (where (o.completed_at is null and o.due_at < $3) or o.completed_at > o.due_at) >= $4
     order by missed desc, b.name`,
    [addDays(serviceDate, -6), serviceDate, cutoff, minMisses],
  );
  return r.rows.map((x) => ({ branchId: x.branch_id, branch: x.branch, definitionId: x.definition_id, task: x.task, missed: Number(x.missed), opportunities: Number(x.opportunities) }));
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function branchLine(m: BranchMetrics, l: Lang): string {
  if (m.status === "closed") return t(l, "report_closed", { branch: m.name });
  if (m.status === "inactive") return t(l, "report_inactive", { branch: m.name });
  if (m.status === "no_tasks") return t(l, "report_no_tasks", { branch: m.name });
  const head = t(l, "report_branch", { branch: m.name, done: m.completed, total: m.total });
  const issues: string[] = [];
  if (m.retakeTitles.length) issues.push(t(l, "report_retake", { tasks: m.retakeTitles.join(", ") }));
  if (m.pendingTitles.length) issues.push(t(l, "report_pending", { tasks: m.pendingTitles.join(", ") }));
  if (m.verifying) issues.push(t(l, "report_verifying", { n: m.verifying }));
  if (m.review) issues.push(t(l, "report_review", { n: m.review }));
  if (m.overdue) issues.push(t(l, "report_overdue", { n: m.overdue }));
  if (m.late) issues.push(t(l, "report_n_late", { n: m.late }).replace(/[.।]$/, ""));
  if (m.future) issues.push(t(l, "report_future", { n: m.future }));
  if (!issues.length) return `${head} ${t(l, "report_all_on_time")}`;
  const s = issues.join(", ");
  return `${head} ${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

function severity(m: BranchMetrics): number {
  if (m.status !== "open") return m.status === "no_tasks" ? 4 : 5;
  if (m.pendingOrReserved + m.retake + m.verifying + m.review > 0) return 0;
  if (m.late) return 1;
  return 2;
}

export function renderReport(metrics: DailyMetrics, l: Lang, tz: string, kind: "daily" | "status", narrative: string | null): string {
  const lines: string[] = [];
  lines.push(t(l, kind === "daily" ? "report_title" : "status_title", { date: fmtDate(metrics.serviceDate, tz, l), time: fmtTime(metrics.cutoff, tz, l) }));
  const tt = metrics.totals;
  lines.push(
    tt.total === 0
      ? t(l, "report_headline_none")
      : t(l, "report_headline", { done: tt.completed, total: tt.total, pct: tt.pct ?? 0 }) + (tt.late ? t(l, "report_late", { n: tt.late }) : ""),
  );
  // Lead with exceptions; every branch is listed.
  const ordered = [...metrics.branches].sort((a, b) => severity(a) - severity(b) || a.name.localeCompare(b.name));
  for (const m of ordered) lines.push(branchLine(m, l));
  for (const r of metrics.recurring) {
    lines.push(t(l, "report_recurring", { branch: r.branch, task: r.task, n: r.missed, m: r.opportunities }));
  }
  const suggestion = narrative ?? (metrics.recurring[0] ? t(l, "suggest_recurring", { branch: metrics.recurring[0].branch, task: metrics.recurring[0].task }) : null);
  if (suggestion) lines.push(t(l, "report_suggest", { text: suggestion }));
  return lines.join("\n");
}

/** Split into numbered parts when needed; the final part carries the drill-down buttons. */
export function reportMessages(text: string, l: Lang, buttons = true): OutMsg[] {
  const LIMIT = 1000; // interactive body limit is 1024
  const chunks: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if ((cur + "\n" + line).length > LIMIT - 20 && cur) {
      chunks.push(cur);
      cur = line;
    } else cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) chunks.push(cur);
  const n = chunks.length;
  const msgs: OutMsg[] = chunks.map((c, i) => ({ type: "text", text: n > 1 ? `${t(l, "report_part", { i: i + 1, n })}\n${c}` : c }));
  if (buttons) {
    const last = msgs[n - 1] as { type: "text"; text: string };
    msgs[n - 1] = {
      type: "buttons",
      text: last.text,
      buttons: [
        { id: "rep_branch", title: t(l, "btn_branch_details") },
        { id: "rep_evidence", title: t(l, "btn_view_evidence") },
        { id: "rep_ask", title: t(l, "btn_ask") },
      ],
    };
  }
  return msgs;
}

/** Aggregates passed to the narrative model: counts only, no names of people, no photos. */
function authorisedAggregates(m: DailyMetrics) {
  return {
    totals: m.totals,
    branches: m.branches.map((b) => ({ branch: b.name, status: b.status, total: b.total, completed: b.completed, late: b.late, retake: b.retake, pending: b.pendingOrReserved, review: b.review, overdue: b.overdue })),
    recurring: m.recurring.map((r) => ({ branch: r.branch, task: r.task, missed: r.missed, opportunities: r.opportunities })),
  };
}

/**
 * Send the daily report once per service date (snapshot row is the idempotency key).
 * Returns true if a report was produced on this call.
 */
export async function maybeSendDailyReport(ctx: Ctx, force = false): Promise<boolean> {
  const now = ctx.clock.now();
  const s = await getSettings(ctx.db);
  const today = localDate(now, s.timezone);
  const reportAt = localToUtc(today, s.report_time, s.timezone);
  if (!force && now < reportAt) return false;
  const metrics = await computeMetrics(ctx.db, today, now, s.timezone);
  const owners = await activeOwners(ctx.db);
  const narrativeByLang = new Map<Lang, string | null>();
  for (const o of owners) {
    const l = lang(o);
    if (!narrativeByLang.has(l) && metrics.recurring.length) narrativeByLang.set(l, await ctx.ai.narrate(authorisedAggregates(metrics), l));
  }
  const enText = renderReport(metrics, "en", s.timezone, "daily", narrativeByLang.get("en") ?? null);
  return ctx.db.tx(async (q) => {
    const snap = await q.query(
      `insert into report_snapshots (kind, service_date, cutoff_at, counts, text, sent_at, created_at) values ('daily',$1,$2,$3,$4,$2,$2)
       on conflict (kind, service_date) do nothing`,
      [today, now, JSON.stringify({ totals: metrics.totals, branches: metrics.branches, recurring: metrics.recurring }), enText],
    );
    if (!snap.rowCount) return false;
    for (const o of owners) {
      if (o.opted_out) continue;
      const l = lang(o);
      const msgs = reportMessages(renderReport(metrics, l, s.timezone, "daily", narrativeByLang.get(l) ?? null), l);
      for (let i = 0; i < msgs.length; i++) await sendTo(q, o, "daily_summary", msgs[i], `report:${today}:${o.id}:${i}`, now);
    }
    return true;
  });
}

export async function currentStatusText(q: Queryable, now: Date, l: Lang): Promise<string> {
  const s = await getSettings(q);
  const metrics = await computeMetrics(q, localDate(now, s.timezone), now, s.timezone);
  return renderReport(metrics, l, s.timezone, "status", null);
}

// ---------------------------------------------------------------------------
// Drill-downs and conversational queries
// ---------------------------------------------------------------------------
export async function branchDetailsText(q: Queryable, branchId: string, serviceDate: string, l: Lang, tz: string): Promise<string> {
  const b = (await q.query<{ name: string }>(`select name from branches where id = $1`, [branchId])).rows[0];
  const occs = (
    await q.query<{ id: string; title: string; state: string; due_at: Date; completed_at: Date | null; completed_late: boolean | null; manual_approval: boolean; submitter: string | null; retakes: string; reasons: string[] | null }>(
      `select o.id, o.title, o.state, o.due_at, o.completed_at, o.completed_late, o.manual_approval, u.name submitter,
              (select count(*) from submissions s where s.occurrence_id = o.id and s.status = 'retake_required') retakes,
              (select array_agg(distinct s.decision_reason) from submissions s where s.occurrence_id = o.id and s.status = 'retake_required') reasons
       from occurrences o left join submissions acc on acc.id = o.accepted_submission_id left join users u on u.id = acc.submitter_id
       where o.branch_id = $1 and o.service_date = $2 and o.state <> 'cancelled' order by o.due_at, o.title`,
      [branchId, serviceDate],
    )
  ).rows;
  const stateLabel: Record<string, string> = {
    pending: t(l, "st_pending"),
    reserved: t(l, "st_pending"),
    verifying: t(l, "st_verifying"),
    retake_required: t(l, "st_retake"),
    needs_review: t(l, "st_review"),
    completed: t(l, "st_completed"),
  };
  const lines = [`*${b.name} · ${fmtDate(serviceDate, tz, l)}*`];
  const contrib = new Map<string, number>();
  for (const o of occs) {
    let line = `• ${o.title} (${t(l, "due_label", { time: fmtTime(o.due_at, tz, l) })}): ${stateLabel[o.state] ?? o.state}`;
    if (o.state === "completed" && o.completed_at) {
      line += ` — ${o.submitter ?? "?"}, ${fmtTime(o.completed_at, tz, l)}${o.completed_late ? t(l, "late_tag") : ""}${o.manual_approval ? t(l, "manual_tag") : ""}`;
      if (o.submitter) contrib.set(o.submitter, (contrib.get(o.submitter) ?? 0) + 1);
    }
    if (Number(o.retakes)) line += `\n  ${t(l, "details_retakes", { n: o.retakes, reasons: o.reasons?.length ? ` — ${o.reasons.join("; ")}` : "" })}`;
    lines.push(line);
  }
  if (contrib.size) {
    lines.push(t(l, "details_contrib", { list: [...contrib].map(([n, c]) => `${n} ×${c}`).join(", ") }));
    lines.push(`_${t(l, "details_note")}_`);
  }
  return lines.join("\n");
}

export async function missedDeadlines(q: Queryable, from: string, to: string, cutoff: Date): Promise<RecurringIssue[]> {
  const r = await q.query<{ branch_id: string; branch: string; definition_id: string; task: string; missed: string; opportunities: string }>(
    `select o.branch_id, b.name branch, o.definition_id, min(o.title) task,
            count(*) filter (where (o.completed_at is null and o.due_at < $3) or o.completed_at > o.due_at) missed,
            count(*) opportunities
     from occurrences o join branches b on b.id = o.branch_id
     where o.service_date between $1 and $2 and o.state <> 'cancelled' and o.due_at <= $3
     group by o.branch_id, b.name, o.definition_id
     having count(*) filter (where (o.completed_at is null and o.due_at < $3) or o.completed_at > o.due_at) > 0
     order by b.name, task`,
    [from, to, cutoff],
  );
  return r.rows.map((x) => ({ branchId: x.branch_id, branch: x.branch, definitionId: x.definition_id, task: x.task, missed: Number(x.missed), opportunities: Number(x.opportunities) }));
}
