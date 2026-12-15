import type { Queryable } from "@/lib/db";

export interface Settings {
  name: string;
  timezone: string;
  report_time: string;
  notice_version: string;
  reservation_minutes: number;
  capture_minutes: number;
  invitation_hours: number;
  review_threshold: number;
}

export async function getSettings(q: Queryable): Promise<Settings> {
  const r = await q.query<Settings>("select * from business_settings where id = 1");
  if (!r.rows[0]) throw new Error("business_settings not initialised: run the setup script");
  return r.rows[0];
}
