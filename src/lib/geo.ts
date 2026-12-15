/** Great-circle distance in metres (haversine). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type LocationDecision =
  | { result: "pass"; distance: number }
  | { result: "fail"; distance: number } // clearly outside
  | { result: "retry"; distance: number | null; reason: "stale" | "inaccurate" | "boundary" | "missing" }
  | { result: "uncertain"; distance: number | null; reason: string }; // persistent uncertainty -> owner review

export interface FixInput {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  fixAt: Date | null;
}

export interface Geofence {
  lat: number;
  lng: number;
  radiusM: number;
  maxAccuracyM: number;
}

export const MAX_FIX_AGE_MS = 2 * 60_000;
export const MAX_LOCATION_RETRIES = 3;

/**
 * PRD §6 location rule. Accept if the accuracy circle lies inside the radius; reject clearly outside fixes;
 * retry stale/inaccurate/boundary fixes; escalate persistent uncertainty.
 */
export function decideLocation(fix: FixInput, fence: Geofence, receiptAt: Date, priorRetries: number): LocationDecision {
  const escalate = priorRetries + 1 >= MAX_LOCATION_RETRIES;
  if (fix.lat == null || fix.lng == null || fix.accuracy == null || fix.fixAt == null || !isFinite(fix.lat) || !isFinite(fix.lng)) {
    return escalate ? { result: "uncertain", distance: null, reason: "missing" } : { result: "retry", distance: null, reason: "missing" };
  }
  const d = distanceMeters(fix.lat, fix.lng, fence.lat, fence.lng);
  const age = receiptAt.getTime() - fix.fixAt.getTime();
  if (age > MAX_FIX_AGE_MS || age < -60_000) {
    return escalate ? { result: "uncertain", distance: d, reason: "stale" } : { result: "retry", distance: d, reason: "stale" };
  }
  // Clearly outside: even the most favourable point of the accuracy circle is beyond the radius.
  if (d - fix.accuracy > fence.radiusM) return { result: "fail", distance: d };
  if (fix.accuracy > fence.maxAccuracyM) {
    return escalate ? { result: "uncertain", distance: d, reason: "inaccurate" } : { result: "retry", distance: d, reason: "inaccurate" };
  }
  if (d + fix.accuracy <= fence.radiusM) return { result: "pass", distance: d };
  return escalate ? { result: "uncertain", distance: d, reason: "boundary" } : { result: "retry", distance: d, reason: "boundary" };
}
