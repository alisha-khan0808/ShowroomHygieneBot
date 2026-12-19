/**
 * Builds .env.vercel: every environment variable the online deployment needs, ready to paste into
 * Vercel (Project -> Settings -> Environment Variables -> paste the file's contents).
 *
 *   npm run golive:env     create or update .env.vercel (keeps values you already filled in)
 *   npm run golive:check   list what is still missing (never prints secret values)
 *
 * Supabase values come from .env.supabase. App secrets (CRON_SECRET, WHATSAPP_VERIFY_TOKEN) are generated once.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = ".env.vercel";
const mode = process.argv[2] ?? "write";

function parseEnv(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const x = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (x) m.set(x[1], x[2].trim());
  }
  return m;
}

const existing = existsSync(FILE) ? parseEnv(readFileSync(FILE, "utf8")) : new Map<string, string>();
const isBlank = (v: string | undefined) => !v || v.startsWith("paste-") || v.includes("[YOUR-PASSWORD]");
const keep = (k: string, fallback: string) => (isBlank(existing.get(k)) ? fallback : existing.get(k)!);
const secret = () => randomBytes(32).toString("base64url");

/** Serverless functions open many short connections: use Supabase's transaction pooler (port 6543). */
function serverlessDbUrl(url: string): string {
  if (isBlank(url)) return "paste-database-url";
  try {
    const u = new URL(url);
    if (u.hostname.endsWith(".pooler.supabase.com") && u.port === "5432") u.port = "6543";
    return u.toString();
  } catch {
    return url;
  }
}

type Row = { key: string; value: string; note: string; required: boolean; secret?: boolean };

function build(): Row[] {
  const env = process.env;
  return [
    { key: "APP_URL", value: keep("APP_URL", "paste-your-vercel-url"), note: "Your Vercel address, e.g. https://showroom-hygiene-bot.vercel.app (after the first deploy)", required: true },
    { key: "DATABASE_URL", value: keep("DATABASE_URL", serverlessDbUrl(env.DATABASE_URL ?? "")), note: "From .env.supabase (transaction pooler, port 6543)", required: true, secret: true },
    { key: "CRON_SECRET", value: keep("CRON_SECRET", secret()), note: "Generated. Protects the scheduler endpoint", required: true, secret: true },
    { key: "SUPABASE_URL", value: keep("SUPABASE_URL", env.SUPABASE_URL || "paste-supabase-url"), note: "From .env.supabase", required: true },
    { key: "SUPABASE_SERVICE_ROLE_KEY", value: keep("SUPABASE_SERVICE_ROLE_KEY", env.SUPABASE_SERVICE_ROLE_KEY || "paste-supabase-secret-key"), note: "From .env.supabase", required: true, secret: true },
    { key: "EVIDENCE_BUCKET", value: keep("EVIDENCE_BUCKET", env.EVIDENCE_BUCKET || "evidence"), note: "", required: true },
    { key: "STORAGE_PROVIDER", value: "supabase", note: "", required: true },
    { key: "AI_PROVIDER", value: "anthropic", note: "", required: true },
    { key: "ANTHROPIC_API_KEY", value: keep("ANTHROPIC_API_KEY", "paste-anthropic-api-key"), note: "console.anthropic.com -> API Keys. Needed for everyday-language understanding", required: true, secret: true },
    { key: "PHOTO_AI_CHECK", value: keep("PHOTO_AI_CHECK", "off"), note: "off = photos accepted on live capture, time, location and reuse checks. on = Claude also checks the photo content", required: true },
    { key: "WHATSAPP_PROVIDER", value: "cloud", note: "", required: true },
    { key: "WHATSAPP_ACCESS_TOKEN", value: keep("WHATSAPP_ACCESS_TOKEN", "paste-meta-access-token"), note: "Meta app -> WhatsApp -> API Setup -> access token", required: true, secret: true },
    { key: "WHATSAPP_PHONE_NUMBER_ID", value: keep("WHATSAPP_PHONE_NUMBER_ID", "paste-phone-number-id"), note: "Meta app -> WhatsApp -> API Setup -> Phone number ID", required: true },
    { key: "WHATSAPP_APP_SECRET", value: keep("WHATSAPP_APP_SECRET", "paste-meta-app-secret"), note: "Meta app -> App settings -> Basic -> App secret", required: true, secret: true },
    { key: "WHATSAPP_VERIFY_TOKEN", value: keep("WHATSAPP_VERIFY_TOKEN", secret()), note: "Generated. Enter the same value in Meta's webhook settings", required: true, secret: true },
    { key: "WHATSAPP_BOT_NUMBER", value: keep("WHATSAPP_BOT_NUMBER", "paste-bot-number-digits"), note: "The bot's WhatsApp number with country code, digits only (Meta test number is fine)", required: true },
    { key: "WHATSAPP_GRAPH_VERSION", value: keep("WHATSAPP_GRAPH_VERSION", "v23.0"), note: "", required: true },
    { key: "STT_PROVIDER", value: "openai", note: "", required: false },
    { key: "OPENAI_API_KEY", value: keep("OPENAI_API_KEY", ""), note: "Optional: voice notes. Without it the bot asks people to type", required: false, secret: true },
  ];
}

const rows = build();

if (mode === "check") {
  const missing = rows.filter((r) => r.required && isBlank(r.value));
  for (const r of rows) {
    const state = isBlank(r.value) ? (r.required ? "✗ missing" : "– optional, empty") : r.secret ? "✓ set (hidden)" : `✓ ${r.value}`;
    console.log(`${r.key.padEnd(27)} ${state}`);
  }
  console.log(missing.length ? `\n${missing.length} value(s) still to fill in ${FILE}.` : `\nAll required values are filled in. Paste ${FILE} into Vercel.`);
  process.exit(missing.length ? 1 : 0);
}

const out = [
  "# Online (Vercel) settings. Ignored by git. Never share this file or paste it into chat.",
  "# Paste the whole file into Vercel: Project -> Settings -> Environment Variables -> paste (it fills every row).",
  "# Fill the 'paste-...' values, then run: npm run golive:check",
  "",
  ...rows.flatMap((r) => [...(r.note ? [`# ${r.note}`] : []), `${r.key}=${r.value}`, ""]),
].join("\n");
writeFileSync(FILE, out, { mode: 0o600 });
console.log(`Wrote ${FILE}. Still to fill in: ${rows.filter((r) => r.required && isBlank(r.value)).map((r) => r.key).join(", ") || "nothing"}`);
