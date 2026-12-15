import type { Lang } from "@/i18n/messages";

export interface UserRow {
  id: string;
  wa_id: string;
  name: string | null;
  role: "owner" | "employee";
  language: Lang | null;
  status: "pending" | "active" | "inactive" | "declined";
  notice_version: string | null;
  notice_accepted_at: Date | null;
  opted_out: boolean;
  last_inbound_at: Date | null;
}

export interface BranchRow {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  radius_m: number;
  max_accuracy_m: number;
  opening_days: number[];
  holidays: string[];
  active: boolean;
  active_since: Date;
}

export type OccState = "pending" | "reserved" | "verifying" | "retake_required" | "needs_review" | "completed" | "cancelled";

export interface OccurrenceRow {
  id: string;
  branch_id: string;
  definition_id: string;
  schedule_id: string;
  slot_key: string;
  service_date: string;
  title: string;
  instructions: string;
  expected_area: string;
  criteria: string[];
  privacy_note: string | null;
  definition_version: number;
  release_at: Date;
  original_due_at: Date;
  due_at: Date;
  deadline_rev: number;
  state: OccState;
  revision: number;
  reserved_by: string | null;
  reservation_expires_at: Date | null;
  release_state: "pending" | "retake_required" | null;
  retake_reason: string | null;
  unsuccessful_attempts: number;
  accepted_submission_id: string | null;
  completed_at: Date | null;
  completed_late: boolean | null;
  manual_approval: boolean;
  reminder_rev: number;
  reminder_stage: number;
  escalated_rev: number | null;
}

export const OPEN_STATES: OccState[] = ["pending", "reserved", "verifying", "retake_required", "needs_review"];
export const lang = (u: { language: Lang | null }): Lang => u.language ?? "en";
