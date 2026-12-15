import { AsyncLocalStorage } from "node:async_hooks";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, types, type PGliteInterface } from "@electric-sql/pglite";
import sharp from "sharp";
import type { Db, Queryable, QueryResult } from "@/lib/db";
import { ManualClock } from "@/lib/clock";
import type { AppConfig } from "@/lib/config";
import type { Ctx } from "@/providers";
import { MockAi } from "@/providers/mockAi";
import { MockStt } from "@/providers/stt";
import { MemoryStorage } from "@/providers/storage";
import { MockWhatsApp, msgText, type OutMsg } from "@/providers/whatsapp";
import { applySetup, type SetupConfig } from "@/domain/setup";
import { ingestWebhook, runWorker, tick } from "@/jobs/worker";
import { submitAttempt, type SubmitResult } from "@/domain/capture";

// DATE as YYYY-MM-DD strings, matching the pg type parser used in production.
const QOPTS = { parsers: { [types.DATE]: (v: string) => v } };

/** PGlite-backed Db with the same ambient-transaction semantics as PgDb. */
class PgliteDb implements Db {
  private als = new AsyncLocalStorage<Queryable>();
  private chain: Promise<unknown> = Promise.resolve();
  constructor(public pg: PGliteInterface) {}
  private wrap(r: { rows: any[]; affectedRows?: number }): QueryResult<any> {
    // pg reports the row count for SELECTs too; PGlite reports affectedRows = 0 there.
    return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0 };
  }
  async query<T = any>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const inTx = this.als.getStore();
    if (inTx) return inTx.query<T>(sql, params);
    // Serialise with transactions (single connection).
    const run = this.chain.then(() => this.pg.query(sql, params as any[], QOPTS));
    this.chain = run.catch(() => undefined);
    return this.wrap(await run);
  }
  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const outer = this.als.getStore();
    if (outer) return fn(outer);
    const run = this.chain.then(() =>
      this.pg.transaction(async (tx) => {
        const q: Queryable = { query: async <R = any>(sql: string, params: unknown[] = []) => this.wrap(await tx.query<R>(sql, params as any[], QOPTS)) as QueryResult<R> };
        return this.als.run(q, () => fn(q));
      }),
    );
    this.chain = run.catch(() => undefined);
    return run as Promise<T>;
  }
}

let template: Promise<PGlite> | null = null;

/** Migrate once per test file, then clone the migrated database for each world (much faster than re-initialising). */
export async function makeDb(): Promise<PgliteDb> {
  template ??= (async () => {
    const pg = new PGlite({ parsers: { [types.DATE]: (v: string) => v } });
    const dir = path.resolve(__dirname, "../supabase/migrations");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(path.join(dir, f), "utf8"));
    return pg;
  })();
  return new PgliteDb(await (await template).clone());
}

export const OWNER = "919000000001";
export const BOT = "919999999999";

export const BRANCHES = {
  Baner: { lat: 18.559, lng: 73.7868 },
  Wakad: { lat: 18.599, lng: 73.76 },
  Kharadi: { lat: 18.5515, lng: 73.9442 },
  Hadapsar: { lat: 18.5089, lng: 73.926 },
};

export function testConfig(): AppConfig {
  return {
    appUrl: "https://bot.example.test",
    databaseUrl: "",
    cronSecret: "cron-secret",
    whatsapp: { provider: "mock", accessToken: "", phoneNumberId: "1", appSecret: "app-secret", verifyToken: "verify", graphVersion: "v23.0", botNumber: BOT },
    ai: { provider: "mock", intentModel: "mock", visionModel: "mock", insightModel: "mock", useServerFallbacks: false },
    stt: { provider: "mock", apiKey: "", model: "mock" },
    storage: { provider: "memory", supabaseUrl: "", serviceRoleKey: "", bucket: "evidence" },
  };
}

export interface World {
  ctx: Ctx;
  db: PgliteDb;
  clock: ManualClock;
  wa: MockWhatsApp;
  ai: MockAi;
  storage: MemoryStorage;
  ownerId: string;
  branchIds: Record<string, string>;
  branchCodes: Record<string, string>;
}

/** Local IST wall time on 15 Dec 2026 (or another date) as a UTC Date. */
export function ist(hhmm: string, date = "2026-12-15"): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

export const BASE_SETUP: SetupConfig = {
  business: { name: "Test Motors", timezone: "Asia/Kolkata", reportTime: "20:30" },
  owner: { name: "Owner", waId: OWNER, language: "en" },
  branches: [
    { name: "Baner", ...BRANCHES.Baner, radiusM: 100 },
    { name: "Wakad", ...BRANCHES.Wakad, radiusM: 100 },
  ],
  tasks: [],
};

export async function makeWorld(setup: SetupConfig = BASE_SETUP, start = ist("07:30")): Promise<World> {
  const db = await makeDb();
  const clock = new ManualClock(start);
  const wa = new MockWhatsApp();
  const ai = new MockAi();
  const storage = new MemoryStorage();
  const ctx: Ctx = { db, clock, config: testConfig(), wa, ai, stt: new MockStt(), storage };
  const res = await db.tx((q) => applySetup(q, setup, clock.now()));
  const branchIds: Record<string, string> = {};
  const branchCodes: Record<string, string> = {};
  for (const b of res.branches) {
    branchIds[b.name] = b.id;
    branchCodes[b.name] = b.code;
  }
  // Owner has been chatting recently (inside the 24 h window) unless a test says otherwise.
  await db.query(`update users set last_inbound_at = $1`, [clock.now()]);
  return { ctx, db, clock, wa, ai, storage, ownerId: res.ownerId, branchIds, branchCodes };
}

let msgSeq = 0;

export type In = string | { button: string; title?: string } | { location: { lat: number; lng: number; address?: string } } | { audio: string };

export function metaPayload(from: string, input: In, id = `wamid.in.${++msgSeq}`): unknown {
  let message: Record<string, unknown>;
  if (typeof input === "string") message = { type: "text", text: { body: input } };
  else if ("button" in input) message = { type: "interactive", interactive: { type: "button_reply", button_reply: { id: input.button, title: input.title ?? input.button } } };
  else if ("location" in input) message = { type: "location", location: { latitude: input.location.lat, longitude: input.location.lng, address: input.location.address } };
  else message = { type: "audio", audio: { id: `media-${id}`, mime_type: "audio/ogg" } };
  return { object: "whatsapp_business_account", entry: [{ id: "x", changes: [{ field: "messages", value: { messages: [{ from, id, timestamp: "0", ...message }] } }] }] };
}

/** Deliver an inbound message through the webhook pipeline and run the worker. Returns texts sent to `from`. */
export async function send(w: World, from: string, input: In): Promise<string[]> {
  const before = w.wa.sent.length;
  if (typeof input === "object" && "audio" in input) {
    const id = `wamid.in.${++msgSeq}`;
    w.wa.media.set(`media-${id}`, { data: Buffer.from(input.audio, "utf8"), mime: "audio/ogg" });
    await ingestWebhook(w.ctx, metaPayload(from, input, id));
  } else await ingestWebhook(w.ctx, metaPayload(from, input));
  await runWorker(w.ctx, { budgetMs: 30_000 });
  return w.wa.sent.slice(before).filter((s) => s.to === from).map((s) => msgText(s.msg));
}

/** Messages (full objects) sent to a number since index. */
export function sentTo(w: World, to: string, since = 0): OutMsg[] {
  return w.wa.sent.slice(since).filter((s) => s.to === to).map((s) => s.msg);
}

export function lastTo(w: World, to: string): OutMsg | undefined {
  const all = sentTo(w, to);
  return all[all.length - 1];
}

export function buttonsOf(m: OutMsg | undefined): string[] {
  if (!m) return [];
  if (m.type === "buttons") return m.buttons.map((b) => b.id);
  if (m.type === "list") return m.sections.flatMap((s) => s.rows.map((r) => r.id));
  return [];
}

/** Run the minute scheduler at the current clock, then drain jobs and outbound. */
export async function runTick(w: World): Promise<void> {
  await tick(w.ctx);
  await runWorker(w.ctx, { budgetMs: 30_000 });
}

/** Advance minute by minute (each minute runs a tick) until `until`. */
export async function advanceTo(w: World, until: Date): Promise<void> {
  while (w.clock.now() < until) {
    w.clock.advance(Math.min(60_000, until.getTime() - w.clock.now().getTime()));
    await runTick(w);
  }
}

/** Directly provision an active employee (bypassing onboarding) for tests that are not about onboarding. */
export async function addEmployee(w: World, name: string, waId: string, branch: string, language: "en" | "hi" | "hinglish" | "mr" = "en"): Promise<string> {
  const now = w.clock.now();
  const u = await w.db.query<{ id: string }>(
    `insert into users (wa_id, name, role, language, status, notice_version, notice_accepted_at, messaging_opt_in_at, last_inbound_at, created_at, updated_at)
     values ($1,$2,'employee',$3,'active','2026-12-v1',$4,$4,$4,$4,$4) returning id`,
    [waId, name, language, now],
  );
  await w.db.query(`insert into memberships (user_id, branch_id, status, source, effective_from, created_at) values ($1,$2,'active','setup',$3,$3)`, [u.rows[0].id, w.branchIds[branch], now]);
  return u.rows[0].id;
}

/** Deterministic pseudo-random noise photo; different seeds give perceptually different images. */
export async function photo(seed: number, opts: { brightness?: number } = {}): Promise<Buffer> {
  let x = seed * 2654435761 + 1;
  const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // 16x12 blocks upscaled: strong structure so dHash is meaningful.
  const w = 16;
  const h = 12;
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.min(255, Math.floor(rnd() * 255 * (opts.brightness ?? 1)));
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).resize(800, 600, { kernel: "nearest" }).jpeg({ quality: 90 }).toBuffer();
}

export function extractToken(text: string, kind: "capture" | "evidence" = "capture"): string {
  const m = new RegExp(`/${kind}/([A-Za-z0-9_-]+)`).exec(text);
  if (!m) throw new Error(`no ${kind} link in: ${text}`);
  return m[1];
}

/** Employee presses "Start" on an occurrence and gets the capture token from the reply. */
export async function startAndGetToken(w: World, waId: string, occId: string): Promise<string> {
  const texts = await send(w, waId, { button: `start:${occId}` });
  const withLink = texts.find((x) => x.includes("/capture/"));
  if (!withLink) throw new Error(`no capture link; got: ${texts.join(" | ")}`);
  return extractToken(withLink);
}

let reqSeq = 0;
export async function upload(
  w: World,
  token: string,
  img: Buffer,
  where: { lat: number; lng: number; accuracy?: number; fixAgeMs?: number } = { ...BRANCHES.Baner },
  requestId = `req-${Date.now()}-${++reqSeq}`,
): Promise<SubmitResult> {
  const now = w.clock.now();
  return submitAttempt(w.ctx, {
    token,
    requestId,
    image: img,
    lat: where.lat,
    lng: where.lng,
    accuracy: where.accuracy ?? 10,
    fixAt: new Date(now.getTime() - (where.fixAgeMs ?? 5_000)),
  });
}

export async function occ(w: World, branch: string, title: string, slot = 0) {
  const r = await w.db.query(
    `select * from occurrences where branch_id = $1 and title = $2 order by service_date, slot_key limit 1 offset $3`,
    [w.branchIds[branch], title, slot],
  );
  if (!r.rows[0]) throw new Error(`no occurrence ${branch}/${title}/${slot}`);
  return r.rows[0];
}

export async function occState(w: World, id: string): Promise<string> {
  return (await w.db.query<{ state: string }>(`select state from occurrences where id = $1`, [id])).rows[0].state;
}
