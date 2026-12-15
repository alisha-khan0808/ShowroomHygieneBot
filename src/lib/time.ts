import { DateTime } from "luxon";
import type { Lang } from "@/i18n/messages";

/** Local date (YYYY-MM-DD) in the business zone for an instant. */
export function localDate(at: Date, zone: string): string {
  return DateTime.fromJSDate(at, { zone }).toISODate()!;
}

/** Convert a local date + HH:MM in zone to a UTC instant. */
export function localToUtc(date: string, hhmm: string, zone: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const dt = DateTime.fromISO(date, { zone }).set({ hour: h, minute: m, second: 0, millisecond: 0 });
  if (!dt.isValid) throw new Error(`Invalid local time ${date} ${hhmm} ${zone}`);
  return dt.toJSDate();
}

export function addDays(date: string, n: number): string {
  return DateTime.fromISO(date, { zone: "UTC" }).plus({ days: n }).toISODate()!;
}

/** ISO weekday 1=Mon..7=Sun of a YYYY-MM-DD. */
export function isoWeekday(date: string): number {
  return DateTime.fromISO(date, { zone: "UTC" }).weekday;
}

export function dayOfMonth(date: string): number {
  return DateTime.fromISO(date, { zone: "UTC" }).day;
}

export function localHHMM(at: Date, zone: string): string {
  return DateTime.fromJSDate(at, { zone }).toFormat("HH:mm");
}

const LOCALE: Record<Lang, string> = { en: "en-IN", hinglish: "en-IN", hi: "hi-IN", mr: "mr-IN" };

function zoneAbbr(zone: string): string {
  return zone === "Asia/Kolkata" ? "IST" : zone;
}

/** "16 December 2026" — exact dates are shown when confirming relative phrases. */
export function fmtDate(date: string | Date, zone: string, lang: Lang): string {
  const dt = typeof date === "string" ? DateTime.fromISO(date, { zone }) : DateTime.fromJSDate(date, { zone });
  return dt.setLocale(LOCALE[lang]).toFormat("d MMMM yyyy");
}

/** "11:00 AM IST" */
export function fmtTime(at: Date, zone: string, lang: Lang): string {
  return `${DateTime.fromJSDate(at, { zone }).setLocale(LOCALE[lang]).toFormat("h:mm a")} ${zoneAbbr(zone)}`;
}

export function fmtDateTime(at: Date, zone: string, lang: Lang): string {
  return `${fmtDate(at, zone, lang)}, ${fmtTime(at, zone, lang)}`;
}

export function parseHHMM(s: string): string | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
