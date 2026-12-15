/** Redacted structured logger: never log tokens, photos, raw payloads or exact coordinates. */
const REDACT = /(token|secret|authorization|password|lat|lng|latitude|longitude|image|photo|payload|body)/i;

function redact(v: unknown, depth = 0): unknown {
  if (depth > 4 || v == null) return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = REDACT.test(k) ? "[redacted]" : redact(val, depth + 1);
    return out;
  }
  if (typeof v === "string" && v.length > 300) return v.slice(0, 300) + "…";
  return v;
}

export const log = {
  info(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV !== "test") console.log(JSON.stringify({ level: "info", msg, ...(redact(meta) as object) }));
  },
  warn(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV !== "test") console.warn(JSON.stringify({ level: "warn", msg, ...(redact(meta) as object) }));
  },
  error(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV !== "test") console.error(JSON.stringify({ level: "error", msg, ...(redact(meta) as object) }));
  },
};

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
