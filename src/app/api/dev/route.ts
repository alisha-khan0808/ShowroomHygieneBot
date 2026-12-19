import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/providers";
import { ingestWebhook, runWorker } from "@/jobs/worker";
import { errMsg } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WhatsApp simulator backend for local mode only (LOCAL_MODE=1). Returns 404 otherwise.
 * Inbound messages go through the same webhook ingestion and worker as production; replies are read from the outbox.
 */
function localOnly() {
  const ctx = getCtx();
  return ctx.config.localMode ? ctx : null;
}

type Input = { text: string } | { button: { id: string; title: string } } | { location: { lat: number; lng: number } };

function metaPayload(from: string, input: Input) {
  let message: Record<string, unknown>;
  if ("text" in input) message = { type: "text", text: { body: input.text } };
  else if ("button" in input) message = { type: "interactive", interactive: { type: "button_reply", button_reply: input.button } };
  else message = { type: "location", location: { latitude: input.location.lat, longitude: input.location.lng } };
  const id = `wamid.dev.${randomUUID()}`;
  return { object: "whatsapp_business_account", entry: [{ id: "dev", changes: [{ field: "messages", value: { messages: [{ from, id, timestamp: "0", ...message }] } }] }] };
}

export async function GET(req: NextRequest) {
  const ctx = localOnly();
  if (!ctx) return new NextResponse("not found", { status: 404 });
  const wa = req.nextUrl.searchParams.get("wa") ?? "";
  try {
    const users = (
      await ctx.db.query(
        `select u.wa_id, u.name, u.role, u.status, u.language,
                (select b.name from memberships m join branches b on b.id = m.branch_id where m.user_id = u.id and m.status in ('active','pending_approval') order by m.created_at desc limit 1) branch
         from users u order by u.role desc, u.created_at`,
      )
    ).rows;
    const inbound = (await ctx.db.query(`select text, at from dev_inbound where wa_id = $1`, [wa])).rows.map((r) => ({ dir: "in", at: r.at, text: r.text }));
    const outbound = (
      await ctx.db.query(`select payload, coalesce(sent_at, created_at) at, state from outbound_messages where wa_id = $1 and state <> 'queued'`, [wa])
    ).rows.map((r) => ({ dir: "out", at: r.at, msg: r.payload, state: r.state }));
    const messages = [...inbound, ...outbound].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const branches = (await ctx.db.query(`select name, lat, lng, radius_m, active from branches order by name`)).rows;
    return NextResponse.json({ users, messages, branches, ai: ctx.ai.constructor.name, photoCheck: ctx.config.ai.photoCheck });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const ctx = localOnly();
  if (!ctx) return new NextResponse("not found", { status: 404 });
  const body = (await req.json()) as
    | { action: "send"; from: string; input: Input; label?: string }
    | { action: "tick" }
    | { action: "branches_here"; lat: number; lng: number };
  try {
    if (body.action === "send") {
      const from = body.from.replace(/\D/g, "");
      if (!/^\d{10,15}$/.test(from)) return NextResponse.json({ error: "number must be 10-15 digits incl. country code" }, { status: 400 });
      const label = body.label ?? ("text" in body.input ? body.input.text : "button" in body.input ? `[${body.input.button.title}]` : "📍 location");
      await ctx.db.query(`insert into dev_inbound (wa_id, text, at) values ($1,$2,$3)`, [from, label, ctx.clock.now()]);
      await ingestWebhook(ctx, metaPayload(from, body.input));
      await runWorker(ctx, { budgetMs: 25_000 });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "tick") {
      const r = await runWorker(ctx, { tick: true, budgetMs: 25_000 });
      return NextResponse.json({ ok: true, result: r });
    }
    if (body.action === "branches_here") {
      // Demo convenience: put every branch at the browser's location with a generous radius for laptop GPS.
      await ctx.db.query(`update branches set lat = $1, lng = $2, radius_m = 2000, max_accuracy_m = 2000`, [body.lat, body.lng]);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
