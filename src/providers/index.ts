import { loadConfig, type AppConfig } from "@/lib/config";
import { PgDb, type Db } from "@/lib/db";
import { systemClock, type Clock } from "@/lib/clock";
import { LOCAL_DIR, openLocalDb } from "@/lib/local";
import { ClaudeAi, type AiProvider } from "./ai";
import { MockAi } from "./mockAi";
import { CloudWhatsApp, MockWhatsApp, type WhatsAppProvider } from "./whatsapp";
import { MockStt, OpenAiStt, type SttProvider } from "./stt";
import { LocalFsStorage, MemoryStorage, SupabaseStorage, type StorageProvider } from "./storage";

/** Everything a domain function needs. Passed explicitly; no hidden globals in domain code. */
export interface Ctx {
  db: Db;
  clock: Clock;
  config: AppConfig;
  wa: WhatsAppProvider;
  ai: AiProvider;
  stt: SttProvider;
  storage: StorageProvider;
}

// Kept on globalThis so dev-server hot reloads reuse one context (local mode must open its database only once).
const g = globalThis as unknown as { __hygieneCtx?: Ctx };

/** Production context (lazily created per serverless instance). */
export function getCtx(): Ctx {
  if (g.__hygieneCtx) return g.__hygieneCtx;
  const config = loadConfig();
  if (config.localMode) return (g.__hygieneCtx = localCtx(config));
  if (!config.databaseUrl) throw new Error("DATABASE_URL is not set");
  g.__hygieneCtx = {
    db: PgDb.fromUrl(config.databaseUrl),
    clock: systemClock,
    config,
    wa: config.whatsapp.provider === "mock" ? new MockWhatsApp() : new CloudWhatsApp(config.whatsapp),
    ai: config.ai.provider === "mock" ? new MockAi() : new ClaudeAi(config.ai),
    stt: config.stt.provider === "mock" ? new MockStt() : new OpenAiStt(config.stt),
    storage: config.storage.provider === "memory" ? new MemoryStorage() : new SupabaseStorage(config.storage),
  };
  return g.__hygieneCtx;
}

/**
 * LOCAL_MODE=1: embedded database and files under .data/, WhatsApp simulated (messages are read back from the
 * outbox by /dev/chat). Uses real Claude when ANTHROPIC_API_KEY is set, otherwise the offline mock.
 */
function localCtx(config: AppConfig): Ctx {
  if (process.env.VERCEL) throw new Error("LOCAL_MODE is for running on your own computer, not on Vercel");
  const useClaude = Boolean(process.env.ANTHROPIC_API_KEY) && config.ai.provider !== "mock";
  return {
    db: openLocalDb(),
    clock: systemClock,
    config: { ...config, whatsapp: { ...config.whatsapp, botNumber: config.whatsapp.botNumber || "919999999999" } },
    wa: new MockWhatsApp(),
    ai: useClaude ? new ClaudeAi(config.ai) : new MockAi(),
    stt: new MockStt(),
    storage: new LocalFsStorage(`${LOCAL_DIR}/evidence`),
  };
}
