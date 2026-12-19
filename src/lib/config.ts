/** Centralised environment configuration. Provider names, model IDs and versions stay configurable. */
export interface AppConfig {
  /** LOCAL_MODE=1: embedded database in .data/, files on disk, WhatsApp simulated at /dev/chat. Never in production. */
  localMode?: boolean;
  appUrl: string;
  databaseUrl: string;
  cronSecret: string;
  whatsapp: {
    provider: "cloud" | "mock";
    accessToken: string;
    phoneNumberId: string;
    appSecret: string;
    verifyToken: string;
    graphVersion: string;
    botNumber: string; // E.164 digits, used for wa.me links
  };
  ai: {
    provider: "anthropic" | "mock";
    intentModel: string;
    visionModel: string;
    insightModel: string;
    useServerFallbacks: boolean;
    /** Claude looks at each photo against the task's criteria. Off: photos pass on live capture, location, time and reuse checks only. */
    photoCheck: boolean;
  };
  stt: { provider: "openai" | "mock"; apiKey: string; model: string };
  storage: { provider: "supabase" | "memory"; supabaseUrl: string; serviceRoleKey: string; bucket: string };
}

function env(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export function loadConfig(): AppConfig {
  const localMode = ["1", "true"].includes(env("LOCAL_MODE").toLowerCase());
  return {
    localMode,
    appUrl: env("APP_URL", "http://localhost:3000").replace(/\/$/, ""),
    databaseUrl: env("DATABASE_URL"),
    cronSecret: env("CRON_SECRET"),
    whatsapp: {
      provider: (env("WHATSAPP_PROVIDER", "cloud") as "cloud" | "mock"),
      accessToken: env("WHATSAPP_ACCESS_TOKEN"),
      phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"),
      appSecret: env("WHATSAPP_APP_SECRET"),
      verifyToken: env("WHATSAPP_VERIFY_TOKEN"),
      graphVersion: env("WHATSAPP_GRAPH_VERSION", "v23.0"),
      botNumber: env("WHATSAPP_BOT_NUMBER"),
    },
    ai: {
      provider: (env("AI_PROVIDER", "anthropic") as "anthropic" | "mock"),
      intentModel: env("ANTHROPIC_INTENT_MODEL", "claude-opus-5-5"),
      visionModel: env("ANTHROPIC_VISION_MODEL", "claude-opus-5-5"),
      insightModel: env("ANTHROPIC_INSIGHT_MODEL", "claude-opus-5-5"),
      useServerFallbacks: env("ANTHROPIC_SERVER_FALLBACKS", "true") === "true",
      photoCheck: ["1", "true", "on"].includes(env("PHOTO_AI_CHECK", "off").toLowerCase()),
    },
    stt: {
      provider: (env("STT_PROVIDER", "openai") as "openai" | "mock"),
      apiKey: env("OPENAI_API_KEY"),
      model: env("STT_MODEL", "gpt-4o-transcribe"),
    },
    storage: {
      provider: (env("STORAGE_PROVIDER", "supabase") as "supabase" | "memory"),
      supabaseUrl: env("SUPABASE_URL"),
      serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
      bucket: env("EVIDENCE_BUCKET", "evidence"),
    },
  };
}
