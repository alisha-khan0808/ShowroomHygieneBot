import { t, weekdayNames } from "@/i18n/messages";
import { addDays, fmtDate, fmtDateTime, fmtTime, isoWeekday, localDate, localToUtc, parseHHMM } from "@/lib/time";
import type { Intent } from "@/providers/ai";
import { isOpenOn, listBranches, normName, resolveByName, countCancellableWork } from "@/domain/branches";
import { activateMembership, listStaff, rejectMembership } from "@/domain/onboarding";
import { approveReview, branchChecklist, getOcc, requestRetake } from "@/domain/occurrences";
import { createGrant, evidenceForOccurrence } from "@/domain/evidence";
import { branchDetailsText, currentStatusText, missedDeadlines, reportMessages } from "@/domain/reports";
import { nextRunFor } from "@/domain/scheduling";
import { countBranchDefs, defaultRelease, listTaskDefs, type Slot } from "@/domain/tasks";
import { getUser, normalizeWa, sendTo } from "@/domain/users";
import { lang, type BranchRow, type OccurrenceRow, type UserRow } from "@/domain/types";
import { checklistMessage } from "./render";
import { cancelConfirmation, confirm, propose, type Operation } from "./operations";
import { clearConv, setConv, type Conversation, type Session } from "./session";
import { answerPending, askFor, type PendingField } from "./pending";

// ---------------------------------------------------------------------------
// Resolution helpers: identifiers are always resolved against authorised records; ambiguity -> one focused question.
// ---------------------------------------------------------------------------
/**
 * Resolve branch names. When `pending` is given and the branch is missing or unclear, the request is kept and the
 * owner is asked which branch (their next message is read as the answer, see ./pending).
 */
async function resolveBranches(s: Session, names: string[], all: boolean, opts: { includeInactive?: boolean; pending?: Intent } = {}): Promise<BranchRow[] | null> {
  const branches = await listBranches(s.ctx.db, { activeOnly: !opts.includeInactive });
  if (all) return branches.filter((b) => b.active);
  const ask = async (prefix?: string) => {
    if (opts.pending) await askFor(s, opts.pending, "branch", prefix);
    else await s.reply(prefix ?? t(s.lang, "clarify_branch", { options: branches.map((b) => b.name).join(", ") }));
  };
  if (!names.length) {
    await ask();
    return null;
  }
  const r = resolveByName(branches, names);
  if (r.ambiguous.length) {
    await ask(t(s.lang, "clarify_branch", { options: r.ambiguous[0].options.map((b) => b.name).join(", ") }));
    return null;
  }
  if (r.missing.length) {
    await ask(t(s.lang, "unknown_branch", { name: r.missing[0], options: branches.map((b) => b.name).join(", ") }));
    return null;
  }
  return r.ok;
}

async function resolveOneBranch(s: Session, names: string[], opts: { includeInactive?: boolean } = {}): Promise<BranchRow | null> {
  const r = await resolveBranches(s, names, false, opts);
  if (!r) return null;
  if (r.length !== 1) {
    await s.reply(t(s.lang, "clarify_branch", { options: r.map((b) => b.name).join(", ") }));
    return null;
  }
  return r[0];
}

async function resolveEmployee(s: Session, name: string | null): Promise<UserRow | null> {
  const staff = (await s.ctx.db.query<UserRow>(`select * from users where role = 'employee' and status in ('active','pending')`)).rows;
  const r = resolveByName(staff.map((u) => ({ ...u, name: u.name ?? u.wa_id })), name ? [name] : []);
  if (r.ok.length === 1) return r.ok[0];
  if (r.ambiguous.length) await s.reply(t(s.lang, "clarify_branch", { options: r.ambiguous[0].options.map((u) => u.name).join(", ") }).replace(/branch|शाखा/gi, "person"));
  else await s.reply(t(s.lang, "unknown_person", { name: name ?? "?" }));
  return null;
}

/** Occurrences on a date at branches whose title matches. */
async function findOccurrences(s: Session, branchIds: string[], title: string | null, date: string, states?: string[]): Promise<(OccurrenceRow & { branch_name: string })[] | null> {
  const rows = (
    await s.ctx.db.query<OccurrenceRow & { branch_name: string }>(
      `select o.*, b.name branch_name from occurrences o join branches b on b.id = o.branch_id
       where o.branch_id = any($1::uuid[]) and o.service_date = $2 ${states ? "and o.state = any($3::text[])" : ""}
       order by b.name, o.due_at`,
      states ? [branchIds, date, states] : [branchIds, date],
    )
  ).rows;
  if (!title) return rows;
  const titles = [...new Set(rows.map((r) => r.title))].map((x) => ({ name: x }));
  const res = resolveByName(titles, [title]);
  if (res.ambiguous.length) {
    await s.reply(t(s.lang, "clarify_task", { options: res.ambiguous[0].options.map((x) => x.name).join(", ") }));
    return null;
  }
  if (!res.ok.length) {
    await s.reply(t(s.lang, "no_occurrence", { date: fmtDate(date, (await s.settings()).timezone, s.lang) }));
    return null;
  }
  return rows.filter((r) => r.title === res.ok[0].name);
}

async function pickOccurrence(s: Session, occs: (OccurrenceRow & { branch_name: string })[], prefix: string): Promise<OccurrenceRow | null> {
  if (occs.length === 1) return occs[0];
  if (!occs.length) return null;
  const tz = (await s.settings()).timezone;
  await s.reply({
    type: "list",
    text: t(s.lang, "pick_task_evidence"),
    button: t(s.lang, "btn_open_tasks"),
    sections: [{ title: t(s.lang, "section_tasks"), rows: occs.slice(0, 10).map((o) => ({ id: `${prefix}:${o.id}`, title: o.title, description: `${o.branch_name} · ${fmtTime(o.due_at, tz, s.lang)}` })) }],
  });
  return null;
}

// ---------------------------------------------------------------------------
// Intents
// ---------------------------------------------------------------------------
export async function handleOwnerIntent(s: Session, intent: Intent): Promise<void> {
  const st = await s.settings();
  const tz = st.timezone;
  const l = s.lang;
  const today = localDate(s.now, tz);

  if (intent.clarification_question && intent.intent !== "add_task") return s.reply(intent.clarification_question);

  switch (intent.intent) {
    case "help":
    case "greeting":
      return s.reply(t(l, "help_owner"));
    case "unknown":
    case "claim_done":
      // Running locally without Claude: say why everyday sentences are not understood.
      if (s.ctx.config.localMode && (s.ctx.ai as { offline?: boolean }).offline) return s.reply(`${t(l, "unknown_owner")}\n\n${t(l, "offline_hint")}`);
      return s.reply(t(l, "unknown_owner"));

    case "show_checklist": {
      if (!intent.branch_names.length) return pickBranch(s, "br_cl");
      const b = await resolveOneBranch(s, intent.branch_names);
      if (!b) return;
      return s.reply(checklistMessage(b.name, await branchChecklist(s.ctx.db, b.id, s.now, tz), l, s.now, tz, false));
    }
    case "show_status":
      return s.reply({ type: "buttons", ...reportButtonsMsg(await currentStatusText(s.ctx.db, s.now, l), l) });
    case "show_report": {
      // The sent report is a timestamped snapshot; "status" is live.
      const snap = (await s.ctx.db.query<{ text: string }>(`select text from report_snapshots where kind = 'daily' order by service_date desc limit 1`)).rows[0];
      const text = snap && l === "en" ? snap.text : await currentStatusText(s.ctx.db, s.now, l);
      for (const m of reportMessages(text, l)) await s.reply(m);
      return;
    }
    case "list_branches": {
      const bs = await listBranches(s.ctx.db);
      return s.reply(t(l, "branches_list", { list: bs.map((b) => `• ${b.name}${b.active ? "" : ` ${t(l, "inactive_tag")}`} — ${b.radius_m} m`).join("\n") || t(l, "none") }));
    }
    case "list_staff": {
      const staff = await listStaff(s.ctx.db);
      return s.reply(t(l, "staff_list", { list: staff.map((u) => `• ${u.name ?? "?"} (+${u.wa_id}) — ${u.branch ?? "-"}${u.responsibility ? `, ${u.responsibility}` : ""} [${u.status}${u.opted_out ? ", STOP" : ""}]`).join("\n") || t(l, "none") }));
    }
    case "list_tasks": {
      const defs = await listTaskDefs(s.ctx.db);
      return s.reply(t(l, "tasks_list", { list: defs.map((d) => `• ${d.title} — ${d.kind ?? "?"} ${(d.slots ?? []).map((x) => x.due).join(", ")} · ${d.branches.join(", ")}${d.status === "paused" ? " (paused)" : ""}`).join("\n") || t(l, "none") }));
    }

    case "add_branch": {
      const name = intent.branch_names[0]?.trim();
      if (!name) return s.reply(t(l, "missing_fields", { fields: "name" }));
      const existing = await listBranches(s.ctx.db);
      if (existing.some((b) => normName(b.name) === normName(name))) return s.reply(t(l, "unknown_branch", { name, options: existing.map((b) => b.name).join(", ") }).replace(/couldn't find a branch called/, "already have a branch called"));
      const data = { name: titleCase(name), address: intent.address, radiusM: intent.radius_m ?? 100 };
      if (!data.address) {
        await setConv(s.ctx.db, s.user!.id, "add_branch_address", data, s.now);
        return s.reply(t(l, "ask_branch_address", { name: data.name }));
      }
      await setConv(s.ctx.db, s.user!.id, "add_branch_pin", data, s.now);
      return s.reply(t(l, "ask_branch_pin", { name: data.name }));
    }
    case "edit_branch": {
      const b = await resolveOneBranch(s, intent.branch_names, { includeInactive: true });
      if (!b) return;
      if (intent.missing_fields.includes("location")) {
        await setConv(s.ctx.db, s.user!.id, "edit_branch_pin", { branchId: b.id, name: b.name }, s.now);
        return s.reply(t(l, "ask_branch_pin", { name: b.name }));
      }
      const changes: Record<string, unknown> = {};
      const lines: string[] = [];
      if (intent.radius_m) {
        changes.radiusM = Math.round(intent.radius_m);
        lines.push(`Radius: ${b.radius_m} m → ${changes.radiusM} m`);
      }
      if (intent.address) {
        changes.address = intent.address;
        lines.push(`Address: ${intent.address}`);
      }
      if (intent.weekdays.length) {
        changes.openingDays = intent.weekdays;
        lines.push(`Open days: ${weekdayNames(intent.weekdays, l)}`);
      }
      if (intent.date && !intent.radius_m && !intent.address) {
        changes.addHolidays = [intent.date];
        lines.push(`Holiday: ${fmtDate(intent.date, tz, l)}`);
      }
      if (!lines.length) return s.reply(t(l, "missing_fields", { fields: "radius / address / open days / holiday" }));
      return propose(s, { op: "edit_branch", branchId: b.id, changes }, t(l, "sum_edit_branch", { name: b.name, changes: lines.join("\n") }));
    }
    case "deactivate_branch": {
      const b = await resolveOneBranch(s, intent.branch_names);
      if (!b) return;
      return propose(s, { op: "deactivate_branch", branchId: b.id }, t(l, "sum_deactivate", { name: b.name, n: await countCancellableWork(s.ctx.db, b.id) }));
    }
    case "reactivate_branch": {
      const b = await resolveOneBranch(s, intent.branch_names, { includeInactive: true });
      if (!b) return;
      return propose(s, { op: "reactivate_branch", branchId: b.id }, t(l, "sum_reactivate", { name: b.name }));
    }
    case "rotate_qr": {
      const b = await resolveOneBranch(s, intent.branch_names);
      if (!b) return;
      return propose(s, { op: "rotate_qr", branchId: b.id }, t(l, "sum_rotate_qr", { name: b.name }));
    }

    case "invite_employee": {
      const missing = [!intent.person_name && "name", !intent.phone && "WhatsApp number", !intent.branch_names.length && "branch"].filter(Boolean);
      if (missing.length) return s.reply(t(l, "missing_fields", { fields: missing.join(", ") }) + "\n" + "invite Ravi 9876543210 to Baner as housekeeping");
      const b = await resolveOneBranch(s, intent.branch_names);
      if (!b) return;
      const wa = normalizeWa(intent.phone!);
      if (wa.length < 11 || wa.length > 15) return s.reply(t(l, "missing_fields", { fields: "WhatsApp number" }));
      const expires = new Date(s.now.getTime() + st.invitation_hours * 3600_000);
      return propose(
        s,
        { op: "invite", branchId: b.id, waId: wa, name: intent.person_name!, responsibility: intent.responsibility },
        t(l, "sum_invite", { name: intent.person_name!, phone: wa, branch: b.name, resp: intent.responsibility ? ` (${intent.responsibility})` : "", expires: fmtDateTime(expires, tz, l) }),
      );
    }
    case "transfer_employee": {
      const u = await resolveEmployee(s, intent.person_name);
      if (!u) return;
      const to = await resolveOneBranch(s, [intent.target_branch_name ?? intent.branch_names[0] ?? ""].filter(Boolean));
      if (!to) return;
      const from = (await s.ctx.db.query<{ name: string }>(`select b.name from memberships m join branches b on b.id = m.branch_id where m.user_id = $1 and m.status = 'active'`, [u.id])).rows[0]?.name ?? "-";
      return propose(s, { op: "transfer", userId: u.id, toBranchId: to.id }, t(l, "sum_transfer", { name: u.name ?? u.wa_id, from, to: to.name }));
    }
    case "deactivate_employee": {
      const u = await resolveEmployee(s, intent.person_name);
      if (!u) return;
      return propose(s, { op: "deactivate_employee", userId: u.id }, t(l, "sum_deactivate_employee", { name: u.name ?? u.wa_id }));
    }

    case "add_task":
      return proposeAddTask(s, intent);
    case "pause_task":
    case "resume_task":
    case "remove_task": {
      const defs = await listTaskDefs(s.ctx.db);
      const r = resolveByName(defs.map((d) => ({ ...d, name: d.title })), intent.task_title ? [intent.task_title] : []);
      if (r.ambiguous.length) return s.reply(t(l, "clarify_task", { options: r.ambiguous[0].options.map((d) => `${d.title} (${d.branches.join(", ")})`).join("; ") }));
      if (r.ok.length !== 1) return s.reply(t(l, "unknown_task"));
      const d = r.ok[0];
      const status = intent.intent === "pause_task" ? "paused" : intent.intent === "resume_task" ? "active" : "archived";
      const action = t(l, intent.intent === "pause_task" ? "act_pause" : intent.intent === "resume_task" ? "act_resume" : "act_remove");
      return propose(s, { op: "task_status", definitionId: d.id, status }, t(l, "sum_task_status", { action, title: d.title, branches: d.branches.join(", ") }));
    }
    case "copy_tasks": {
      const from = await resolveOneBranch(s, intent.branch_names);
      if (!from) return;
      const to = await resolveOneBranch(s, [intent.target_branch_name ?? ""].filter(Boolean));
      if (!to) return;
      return propose(s, { op: "copy_tasks", fromId: from.id, toId: to.id }, t(l, "sum_copy_tasks", { n: await countBranchDefs(s.ctx.db, from.id), from: from.name, to: to.name }));
    }

    case "extend_deadline": {
      const branches = await resolveBranches(s, intent.branch_names, intent.all_branches || !intent.branch_names.length);
      if (!branches) return;
      const occs = await findOccurrences(s, branches.map((b) => b.id), intent.task_title, intent.date ?? today, ["pending", "reserved", "retake_required", "verifying", "needs_review"]);
      if (!occs) return;
      if (!occs.length) return s.reply(t(l, "nothing_open"));
      const minutes = intent.minutes ?? null;
      const time = intent.due_times[0] ? parseHHMM(intent.due_times[0]) : null;
      if (minutes == null && !time) return s.reply(t(l, "missing_fields", { fields: "new time or minutes" }));
      const first = occs[0];
      const newDue = minutes != null ? new Date(first.due_at.getTime() + minutes * 60_000) : localToUtc(first.service_date, time!, tz);
      return propose(
        s,
        { op: "extend", occs: occs.map((o) => ({ id: o.id, revision: o.revision })), minutes, time },
        t(l, "sum_extend", { title: [...new Set(occs.map((o) => o.title))].join(", "), branches: [...new Set(occs.map((o) => o.branch_name))].join(", "), old: fmtDateTime(first.due_at, tz, l), new: fmtDateTime(newDue, tz, l) }),
      );
    }
    case "reopen_task":
    case "cancel_task": {
      const b = await resolveOneBranch(s, intent.branch_names);
      if (!b) return;
      const states = intent.intent === "reopen_task" ? ["completed"] : ["pending", "reserved", "retake_required", "needs_review"];
      const occs = await findOccurrences(s, [b.id], intent.task_title, intent.date ?? today, states);
      if (!occs) return;
      if (!occs.length) return s.reply(t(l, "nothing_open"));
      const occ = await pickOccurrence(s, occs, intent.intent === "reopen_task" ? "reo" : "cxl");
      if (!occ) return;
      return askOccReason(s, intent.intent === "reopen_task" ? "reopen" : "cancel_occ", occ, intent.reason);
    }
    case "remind_staff": {
      const branches = await resolveBranches(s, intent.branch_names, intent.all_branches, { pending: intent });
      if (!branches) return;
      const open = (await s.ctx.db.query<{ n: string }>(`select count(*) n from occurrences where branch_id = any($1::uuid[]) and state in ('pending','reserved','retake_required') and release_at <= $2`, [branches.map((b) => b.id), s.now])).rows[0];
      if (!Number(open.n)) return s.reply(t(l, "nothing_open"));
      return propose(s, { op: "remind", branchIds: branches.map((b) => b.id) }, t(l, "sum_remind", { branches: branches.map((b) => b.name).join(", "), n: open.n }));
    }

    case "view_evidence":
    case "query_submitter": {
      if (!intent.branch_names.length) return pickBranch(s, intent.intent === "view_evidence" ? "br_ev" : "br_dt");
      const b = await resolveOneBranch(s, intent.branch_names, { includeInactive: true });
      if (!b) return;
      const date = intent.date ?? today;
      const occs = await findOccurrences(s, [b.id], intent.task_title, date);
      if (!occs) return;
      if (!occs.length) return s.reply(t(l, "no_occurrence", { date: fmtDate(date, tz, l) }));
      const prefix = intent.intent === "view_evidence" ? "evo" : "who";
      const occ = await pickOccurrence(s, occs.filter((o) => o.state !== "cancelled"), prefix);
      if (!occ) return;
      return intent.intent === "view_evidence" ? sendEvidence(s, occ.id) : sendSubmitter(s, occ.id);
    }
    case "query_missed": {
      const from = addDays(today, -(isoWeekday(today) - 1)); // Monday of this week
      const rows = await missedDeadlines(s.ctx.db, from, today, s.now);
      const f = fmtDate(from, tz, l);
      const to = fmtDate(today, tz, l);
      if (!rows.length) return s.reply(t(l, "q_missed_none", { from: f, to }));
      return s.reply(`${t(l, "q_missed_title", { from: f, to })}\n${rows.map((r) => t(l, "q_missed_line", { branch: r.branch, task: r.task, n: r.missed, m: r.opportunities })).join("\n")}`);
    }
    case "change_language":
    case "stop":
      return; // handled by the router
  }
}

function titleCase(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

function reportButtonsMsg(text: string, l: Session["lang"]) {
  return {
    text: text.slice(0, 1024),
    buttons: [
      { id: "rep_branch", title: t(l, "btn_branch_details") },
      { id: "rep_evidence", title: t(l, "btn_view_evidence") },
      { id: "rep_ask", title: t(l, "btn_ask") },
    ],
  };
}

async function pickBranch(s: Session, prefix: string): Promise<void> {
  const bs = await listBranches(s.ctx.db);
  await s.reply({
    type: "list",
    text: t(s.lang, "pick_branch"),
    button: t(s.lang, "pick_branch"),
    sections: [{ title: t(s.lang, "pick_branch"), rows: bs.slice(0, 10).map((b) => ({ id: `${prefix}:${b.id}`, title: b.name })) }],
  });
}

async function askOccReason(s: Session, op: "reopen" | "cancel_occ", occ: OccurrenceRow, reason: string | null): Promise<void> {
  if (!reason) {
    await setConv(s.ctx.db, s.user!.id, "occ_reason", { op, occId: occ.id, revision: occ.revision }, s.now);
    return s.reply(t(s.lang, "ask_reason"));
  }
  const tz = (await s.settings()).timezone;
  const b = (await s.ctx.db.query<{ name: string }>(`select name from branches where id = $1`, [occ.branch_id])).rows[0];
  const vars = { title: occ.title, branch: b.name, date: fmtDate(occ.service_date, tz, s.lang) };
  const summary = `${t(s.lang, op === "reopen" ? "sum_reopen" : "sum_cancel_occ", vars)}\n“${reason}”`;
  const operation: Operation = op === "reopen" ? { op, occId: occ.id, revision: occ.revision, reason } : { op, occId: occ.id, revision: occ.revision, reason };
  return propose(s, operation, summary);
}

const DEFAULT_CRITERIA = (area: string) => [`${area} is clearly visible and fills most of the frame`, "No visible litter, dust, stains or spills"];

async function proposeAddTask(s: Session, intent: Intent): Promise<void> {
  const st = await s.settings();
  const tz = st.timezone;
  const l = s.lang;
  // Missing details are asked one at a time; each answer is merged into this request (see ./pending).
  if (!intent.task_title?.trim()) return askFor(s, intent, "task_title");
  if (intent.missing_fields.includes("criteria")) return s.reply(intent.clarification_question ?? t(l, "missing_fields", { fields: "photo criteria" }));
  const branches = await resolveBranches(s, intent.branch_names, intent.all_branches, { pending: intent });
  if (!branches) return;
  const dues = [...new Set(intent.due_times.map((x) => parseHHMM(x)).filter((x): x is string => Boolean(x)))].sort();
  if (!dues.length) return askFor(s, intent, "due_time");
  if (!intent.schedule_kind && !intent.date) return askFor(s, intent, "schedule");
  const kind = intent.schedule_kind ?? "once";
  const date = kind === "once" ? intent.date ?? localDate(s.now, tz) : null;
  if (kind === "weekly" && !intent.weekdays.length) return askFor(s, intent, "weekdays");
  const rel = intent.release_time ? parseHHMM(intent.release_time) : null;
  const slots: Slot[] = dues.map((due, i) => ({ due, release: i === 0 ? (rel && rel <= due ? rel : defaultRelease(due)) : dues[i - 1] }));
  if (intent.urgent && date === localDate(s.now, tz)) slots[0].release = "00:00"; // urgent: available immediately
  const area = intent.expected_area?.trim() || intent.task_title;
  const criteria = intent.criteria.length ? intent.criteria : DEFAULT_CRITERIA(area);
  const scheduleText =
    kind === "once"
      ? t(l, "sched_once", { date: fmtDate(date!, tz, l) })
      : kind === "daily"
        ? t(l, "sched_daily")
        : kind === "weekly"
          ? t(l, "sched_weekly", { days: weekdayNames(intent.weekdays, l) })
          : t(l, "sched_monthly", { days: (intent.month_days.length ? intent.month_days : [1]).join(", ") });
  // "All branches" is resolved to a named list at confirmation. Closed branches on a one-off date are called out.
  const closed = date ? branches.filter((b) => !isOpenOn(b, date, isoWeekday(date))).map((b) => b.name) : [];
  const schedule = {
    kind,
    slots,
    weekdays: kind === "weekly" ? intent.weekdays : undefined,
    monthDays: kind === "monthly" ? (intent.month_days.length ? intent.month_days : [1]) : undefined,
    onceDate: date,
    skipClosed: true,
  } as const;
  const next = branches.map((b) => nextRunFor([{ kind, slots, weekdays: schedule.weekdays ?? null, month_days: schedule.monthDays ?? null, once_date: date, start_date: null, end_date: null, skip_closed: true }], b, s.now, tz)).filter(Boolean) as Date[];
  next.sort((a, b) => a.getTime() - b.getTime());
  const summary =
    t(l, "sum_add_task", {
      title: intent.task_title,
      branches: branches.map((b) => b.name).join(", "),
      schedule: scheduleText,
      due: dues.map((d) => fmtTime(localToUtc(date ?? localDate(s.now, tz), d, tz), tz, l)).join(", ") + (date ? ` · ${fmtDate(date, tz, l)}` : ""),
      release: fmtTime(localToUtc(date ?? localDate(s.now, tz), slots[0].release, tz), tz, l),
      area,
      criteria: criteria.map((c) => `• ${c}`).join("\n"),
      closed: closed.length ? t(l, "closed_note", { branches: closed.join(", ") }) : "",
    }) + (next[0] ? `\n${t(l, "next_run", { when: fmtDateTime(next[0], tz, l) })}` : "");
  return propose(
    s,
    { op: "add_task", task: { title: intent.task_title, expectedArea: area, criteria, urgent: intent.urgent, branchIds: branches.map((b) => b.id), schedule: { ...schedule } } },
    summary,
  );
}

// ---------------------------------------------------------------------------
// Evidence and queries
// ---------------------------------------------------------------------------
export async function sendEvidence(s: Session, occId: string): Promise<void> {
  const tz = (await s.settings()).timezone;
  const l = s.lang;
  const ev = await evidenceForOccurrence(s.ctx.db, occId);
  if (!ev) return s.reply(t(l, "evidence_none"));
  const vars = {
    title: ev.title,
    branch: ev.branch_name,
    date: fmtDate(ev.service_date, tz, l),
    name: ev.submitter_name ?? "?",
    time: fmtTime(ev.receipt_at, tz, l),
    late: ev.late ? t(l, "late_tag") : "",
  };
  // Explicit request only; never a raw attachment. The grant is capped at the photo's expiry.
  const grant = await createGrant(s.ctx.db, ev.evidence_id, s.user!.id, s.now);
  if (!grant) return s.reply(t(l, "evidence_expired", vars));
  return s.reply(t(l, "evidence_link", { ...vars, until: fmtTime(grant.expiresAt, tz, l), link: `${s.ctx.config.appUrl}/evidence/${grant.token}` }));
}

async function sendSubmitter(s: Session, occId: string): Promise<void> {
  const tz = (await s.settings()).timezone;
  const l = s.lang;
  const occ = await getOcc(s.ctx.db, occId);
  if (!occ) return s.reply(t(l, "evidence_none"));
  const b = (await s.ctx.db.query<{ name: string }>(`select name from branches where id = $1`, [occ.branch_id])).rows[0];
  const base = { title: occ.title, branch: b.name, date: fmtDate(occ.service_date, tz, l) };
  if (!occ.accepted_submission_id) {
    return s.reply(t(l, "q_not_completed", { ...base, state: occ.state }));
  }
  const sub = (await s.ctx.db.query<{ name: string; receipt_at: Date; late: boolean }>(`select u.name, s.receipt_at, s.late from submissions s join users u on u.id = s.submitter_id where s.id = $1`, [occ.accepted_submission_id])).rows[0];
  return s.reply(t(l, "q_submitter", { ...base, name: sub.name, time: fmtTime(sub.receipt_at, tz, l), late: sub.late ? t(l, "late_tag") : "" }));
}

// ---------------------------------------------------------------------------
// Multi-step owner conversations
// ---------------------------------------------------------------------------
export async function handleOwnerStep(
  s: Session,
  conv: Conversation,
  input: { text?: string; buttonId?: string; location?: { lat: number; lng: number; address?: string; name?: string } },
): Promise<boolean> {
  const l = s.lang;
  const d = conv.data;
  switch (conv.step) {
    case "intent_pending": {
      if (input.buttonId && !input.buttonId.startsWith("ans:")) return false;
      const out = await answerPending(s, d as { intent: Intent; field: PendingField }, input);
      if (out.kind === "handled") return true;
      if (out.kind === "filled") {
        await handleOwnerIntent(s, out.intent);
        return true;
      }
      if (out.intent) {
        await handleOwnerIntent(s, out.intent);
        return true;
      }
      return false; // a new command: the router interprets it as usual
    }
    case "add_branch_address": {
      if (!input.text) return false;
      await setConv(s.ctx.db, s.user!.id, "add_branch_pin", { ...d, address: input.text.trim() }, s.now);
      await s.reply(t(l, "ask_branch_pin", { name: d.name }));
      return true;
    }
    case "add_branch_pin":
    case "edit_branch_pin": {
      if (!input.location) {
        if (input.text && /^(cancel|stop|रद्द)$/i.test(input.text.trim())) {
          await clearConv(s.ctx.db, s.user!.id);
          await s.reply(t(l, "cancelled"));
          return true;
        }
        await s.reply(t(l, "need_location_pin"));
        return true;
      }
      if (conv.step === "edit_branch_pin") {
        await clearConv(s.ctx.db, s.user!.id);
        await propose(
          s,
          { op: "edit_branch", branchId: d.branchId, changes: { lat: input.location.lat, lng: input.location.lng, ...(input.location.address ? { address: input.location.address } : {}) } },
          t(l, "sum_edit_branch", { name: d.name, changes: `Pin: ${input.location.lat.toFixed(6)}, ${input.location.lng.toFixed(6)}${input.location.address ? `\n${input.location.address}` : ""}` }),
        );
        return true;
      }
      const next = { ...d, lat: input.location.lat, lng: input.location.lng, address: d.address ?? input.location.address ?? null };
      const others = await listBranches(s.ctx.db, { activeOnly: true });
      if (others.length) {
        await setConv(s.ctx.db, s.user!.id, "add_branch_copy", next, s.now);
        await s.reply(t(l, "ask_copy_from", { name: d.name, options: others.map((b) => b.name).join(", ") }));
        return true;
      }
      await clearConv(s.ctx.db, s.user!.id);
      await proposeBranch(s, next, null);
      return true;
    }
    case "add_branch_copy": {
      const text = (input.text ?? "").trim();
      if (!text) return false;
      let from: BranchRow | null = null;
      if (!/^(new|nayi|नई|नवीन|none|no)$/i.test(text)) {
        from = await resolveOneBranch(s, [text]);
        if (!from) return true;
      }
      await clearConv(s.ctx.db, s.user!.id);
      await proposeBranch(s, d, from);
      return true;
    }
    case "occ_reason": {
      const reason = (input.text ?? "").trim();
      if (reason.length < 3) {
        await s.reply(t(l, "ask_reason"));
        return true;
      }
      await clearConv(s.ctx.db, s.user!.id);
      const occ = await getOcc(s.ctx.db, d.occId);
      if (!occ || occ.revision !== d.revision) {
        await s.reply(t(l, "confirm_invalid"));
        return true;
      }
      await askOccReason(s, d.op, occ, reason);
      return true;
    }
    case "review_reason": {
      const reason = (input.text ?? "").trim();
      if (reason.length < 3) {
        await s.reply(t(l, "ask_reason"));
        return true;
      }
      await clearConv(s.ctx.db, s.user!.id);
      await executeReview(s, d.action, d.occId, reason);
      return true;
    }
  }
  return false;
}

async function proposeBranch(s: Session, d: Record<string, any>, from: BranchRow | null): Promise<void> {
  const l = s.lang;
  const n = from ? await countBranchDefs(s.ctx.db, from.id) : 0;
  await propose(
    s,
    { op: "add_branch", name: d.name, address: d.address ?? null, lat: d.lat, lng: d.lng, radiusM: d.radiusM ?? 100, copyFromBranchId: from?.id ?? null },
    t(l, "sum_add_branch", {
      name: d.name,
      address: d.address ?? "-",
      lat: Number(d.lat).toFixed(6),
      lng: Number(d.lng).toFixed(6),
      radius: d.radiusM ?? 100,
      days: weekdayNames([1, 2, 3, 4, 5, 6, 7], l),
      copy: from ? t(l, "copy_from", { branch: from.name, n }) : t(l, "copy_new"),
    }),
  );
}

async function executeReview(s: Session, action: "approve" | "retake", occId: string, reason: string): Promise<void> {
  const l = s.lang;
  const occ = await getOcc(s.ctx.db, occId);
  if (!occ) return s.reply(t(l, "not_in_review"));
  if (action === "approve") {
    const r = await s.ctx.db.tx(async (q) => {
      const res = await approveReview(q, occId, s.user!.id, reason, s.now);
      if (res) {
        const sub = await getUser(q, res.submitterId);
        if (sub) await sendTo(q, sub, "result", { type: "text", text: t(lang(sub), "result_ok", { title: occ.title }) }, `review_ok:${occId}:${res.occ.revision}`, s.now);
      }
      return res;
    });
    return s.reply(r ? t(l, "review_approved", { title: occ.title }) : t(l, "not_in_review"));
  }
  const r = await s.ctx.db.tx(async (q) => {
    const res = await requestRetake(q, occId, s.user!.id, reason, s.now);
    if (res?.submitterId) {
      const sub = await getUser(q, res.submitterId);
      if (sub)
        await sendTo(
          q,
          sub,
          "result",
          { type: "buttons", text: t(lang(sub), "owner_retake", { title: occ.title, reason }), buttons: [{ id: `start:${occId}`, title: t(lang(sub), "btn_start") }] },
          `review_retake:${occId}:${res.occ.revision}`,
          s.now,
        );
    }
    return res;
  });
  return s.reply(r ? t(l, "review_retake_sent", { title: occ.title }) : t(l, "not_in_review"));
}

// ---------------------------------------------------------------------------
// Owner buttons
// ---------------------------------------------------------------------------
export async function handleOwnerButton(s: Session, id: string): Promise<boolean> {
  const [kind, arg, arg2] = id.split(":");
  const l = s.lang;
  const tz = (await s.settings()).timezone;
  const today = localDate(s.now, tz);
  switch (kind) {
    case "cfm":
      await confirm(s, arg, arg2);
      return true;
    case "cnl":
    case "edt":
      await cancelConfirmation(s, arg, kind === "edt");
      return true;
    case "reg_ok":
    case "reg_no": {
      const m = await s.ctx.db.tx((q) => (kind === "reg_ok" ? activateMembership(q, arg, s.user!.id, s.now) : rejectMembership(q, arg, s.user!.id, s.now)));
      if (!m) {
        await s.reply(t(l, "confirm_invalid"));
        return true;
      }
      const emp = await getUser(s.ctx.db, m.user_id);
      if (emp) {
        const el = lang(emp);
        await sendTo(s.ctx.db, emp, "approval", { type: "buttons", text: t(el, kind === "reg_ok" ? "reg_approved" : "reg_rejected", { name: emp.name ?? "", branch: m.branch_name }), buttons: kind === "reg_ok" ? [{ id: "checklist", title: t(el, "btn_checklist") }] : [{ id: "help", title: "Help" }] }, `regres:${m.id}`, s.now);
      }
      await s.reply(t(l, "done_ok"));
      return true;
    }
    case "ev":
    case "evo":
      await sendEvidence(s, arg);
      return true;
    case "who":
      await sendSubmitter(s, arg);
      return true;
    case "reo":
    case "cxl": {
      const occ = await getOcc(s.ctx.db, arg);
      if (occ) await askOccReason(s, kind === "reo" ? "reopen" : "cancel_occ", occ, null);
      return true;
    }
    case "rva":
    case "rvr": {
      const occ = await getOcc(s.ctx.db, arg);
      if (!occ || occ.state !== "needs_review") {
        await s.reply(t(l, "not_in_review"));
        return true;
      }
      await setConv(s.ctx.db, s.user!.id, "review_reason", { action: kind === "rva" ? "approve" : "retake", occId: arg }, s.now);
      await s.reply(t(l, "ask_reason"));
      return true;
    }
    case "esc_details":
    case "esc_remind":
    case "esc_extend": {
      const c = (await s.ctx.db.query<{ params: any }>(`select params from confirmations where id = $1 and user_id = $2 and operation = 'esc_ctx' and expires_at > $3`, [arg, s.user!.id, s.now])).rows[0];
      if (!c) {
        await s.reply(t(l, "confirm_invalid"));
        return true;
      }
      if (kind === "esc_details") {
        for (const b of c.params.branchIds as string[]) await s.reply(await branchDetailsText(s.ctx.db, b, today, l, tz));
      } else if (kind === "esc_remind") {
        const names = (await s.ctx.db.query<{ name: string }>(`select name from branches where id = any($1::uuid[])`, [c.params.staffBranchIds])).rows.map((r) => r.name);
        await propose(s, { op: "remind", branchIds: c.params.staffBranchIds }, t(l, "sum_remind", { branches: names.join(", "), n: c.params.staffOccIds.length }));
      } else {
        const occs = (await s.ctx.db.query<OccurrenceRow & { branch_name: string }>(`select o.*, b.name branch_name from occurrences o join branches b on b.id = o.branch_id where o.id = any($1::uuid[]) and o.state not in ('completed','cancelled')`, [c.params.staffOccIds])).rows;
        if (!occs.length) {
          await s.reply(t(l, "nothing_open"));
          return true;
        }
        const lines = occs.map((o) => `• ${o.title} — ${o.branch_name}: ${fmtTime(o.due_at, tz, l)} → ${fmtTime(new Date(o.due_at.getTime() + 30 * 60_000), tz, l)}`);
        await propose(s, { op: "extend", occs: occs.map((o) => ({ id: o.id, revision: o.revision })), minutes: 30, time: null }, `*${t(l, "btn_extend30")}*\n${lines.join("\n")}`);
      }
      return true;
    }
    case "rep_branch":
      await pickBranch(s, "br_dt");
      return true;
    case "rep_evidence":
      await pickBranch(s, "br_ev");
      return true;
    case "rep_ask":
      await s.reply(t(l, "ask_prompt"));
      return true;
    case "br_dt":
      await s.reply(await branchDetailsText(s.ctx.db, arg, today, l, tz));
      return true;
    case "br_cl": {
      const b = (await s.ctx.db.query<BranchRow>(`select * from branches where id = $1`, [arg])).rows[0];
      if (b) await s.reply(checklistMessage(b.name, await branchChecklist(s.ctx.db, b.id, s.now, tz), l, s.now, tz, false));
      return true;
    }
    case "br_ev": {
      const occs = (await s.ctx.db.query<OccurrenceRow & { branch_name: string }>(
        `select o.*, b.name branch_name from occurrences o join branches b on b.id = o.branch_id
         where o.branch_id = $1 and o.service_date = $2 and exists (select 1 from submissions s where s.occurrence_id = o.id) order by o.due_at`,
        [arg, today],
      )).rows;
      if (!occs.length) await s.reply(t(l, "evidence_none"));
      else {
        const one = await pickOccurrence(s, occs, "evo");
        if (one) await sendEvidence(s, one.id);
      }
      return true;
    }
    case "checklist":
      await pickBranch(s, "br_cl");
      return true;
  }
  return false;
}
