import { t, LANGS, LANG_NAMES, type Lang } from "@/i18n/messages";
import { fmtDate, fmtTime, localDate } from "@/lib/time";
import type { OutMsg } from "@/providers/whatsapp";
import type { OccurrenceRow } from "@/domain/types";

export function stateLabel(o: Pick<OccurrenceRow, "state" | "due_at"> & { holder_name?: string | null }, l: Lang, now: Date): string {
  const overdue = !["completed", "cancelled"].includes(o.state) && o.due_at < now ? ` · ${t(l, "st_overdue")}` : "";
  switch (o.state) {
    case "pending":
      return t(l, "st_pending") + overdue;
    case "reserved":
      return t(l, "st_reserved", { name: o.holder_name ?? "?" }) + overdue;
    case "verifying":
      return t(l, "st_verifying");
    case "retake_required":
      return t(l, "st_retake") + overdue;
    case "needs_review":
      return t(l, "st_review");
    case "completed":
      return t(l, "st_completed");
    case "cancelled":
      return t(l, "st_cancelled");
  }
}

/** Interactive checklist. Rows open the task detail; the message is a snapshot, the list is re-read on every open. */
export function checklistMessage(
  branchName: string,
  occs: (OccurrenceRow & { holder_name: string | null })[],
  l: Lang,
  now: Date,
  tz: string,
  interactive: boolean,
): OutMsg {
  const done = occs.filter((o) => o.state === "completed").length;
  const open = occs.filter((o) => o.state !== "completed");
  const header = t(l, "checklist_title", { branch: branchName, date: fmtDate(localDate(now, tz), tz, l) });
  if (!open.length) return { type: "text", text: `${header}\n${t(l, "checklist_none")}${occs.length ? `\n${done}/${occs.length} ✅` : ""}` };
  const summary = t(l, "checklist_summary", { done, total: occs.length });
  const lines = occs.map((o) => `${o.state === "completed" ? "✅" : o.due_at < now ? "⚠️" : "▫️"} ${o.title} — ${stateLabel(o, l, now)} · ${fmtTime(o.due_at, tz, l)}`);
  const text = `${header}\n${lines.join("\n")}\n\n${summary}`;
  if (!interactive) return { type: "text", text };
  return {
    type: "list",
    text,
    button: t(l, "btn_open_tasks"),
    sections: [
      {
        title: t(l, "section_tasks"),
        rows: open.slice(0, 10).map((o) => ({
          id: `task:${o.id}`,
          title: o.title,
          description: `${stateLabel(o, l, now)} · ${t(l, "due_label", { time: fmtTime(o.due_at, tz, l) })}`,
        })),
      },
    ],
  };
}

export function languageMessage(): OutMsg {
  return {
    type: "list",
    text: t("en", "lang_prompt"),
    button: "Language / भाषा",
    sections: [{ title: "Language", rows: LANGS.map((code) => ({ id: `lang:${code}`, title: LANG_NAMES[code] })) }],
  };
}

export function confirmButtons(id: string, nonce: string, l: Lang) {
  return [
    { id: `cfm:${id}:${nonce}`, title: t(l, "btn_confirm") },
    { id: `edt:${id}`, title: t(l, "btn_edit") },
    { id: `cnl:${id}`, title: t(l, "btn_cancel") },
  ];
}
