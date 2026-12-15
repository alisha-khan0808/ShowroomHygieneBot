import { loadConfig, type AppConfig } from "@/lib/config";
import { PgDb, type Db } from "@/lib/db";
import { systemClock, type Clock } from "@/lib/clock";
import { ClaudeAi, type AiProvider } from "./ai";
import { MockAi } from "./mockAi";
import { CloudWhatsApp, MockWhatsApp, type WhatsAppProvider } from "./whatsapp";
import { MockStt, OpenAiStt, type SttProvider } from "./stt";
import { MemoryStorage, SupabaseStorage, type StorageProvider } from "./storage";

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

let cached: Ctx | null = null;

/** Production context (lazily created per serverless instance). */
export function getCtx(): Ctx {
  if (cached) return cached;
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error("DATABASE_URL is not set");
  cached = {
    db: PgDb.fromUrl(config.databaseUrl),
    clock: systemClock,
    config,
    wa: config.whatsapp.provider === "mock" ? new MockWhatsApp() : new CloudWhatsApp(config.whatsapp),
    ai: config.ai.provider === "mock" ? new MockAi() : new ClaudeAi(config.ai),
    stt: config.stt.provider === "mock" ? new MockStt() : new OpenAiStt(config.stt),
    storage: config.storage.provider === "memory" ? new MemoryStorage() : new SupabaseStorage(config.storage),
  };
  return cached;
}
