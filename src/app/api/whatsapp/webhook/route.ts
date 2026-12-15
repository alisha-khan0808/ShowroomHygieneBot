import { after, NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/providers";
import { safeEqual, verifyMetaSignature } from "@/lib/crypto";
import { errMsg, log } from "@/lib/log";
import { ingestWebhook, runWorker } from "@/jobs/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Subscription verification challenge. */
export async function GET(req: NextRequest) {
  const ctx = getCtx();
  const p = req.nextUrl.searchParams;
  if (p.get("hub.mode") === "subscribe" && safeEqual(p.get("hub.verify_token") ?? "", ctx.config.whatsapp.verifyToken) && ctx.config.whatsapp.verifyToken) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("forbidden", { status: 403 });
}

/** Verify signature over the raw body, persist unique events, acknowledge promptly, process after the response. */
export async function POST(req: NextRequest) {
  const ctx = getCtx();
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), ctx.config.whatsapp.appSecret)) {
    log.warn("webhook signature rejected");
    return new NextResponse("invalid signature", { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("bad request", { status: 400 });
  }
  const res = await ingestWebhook(ctx, body);
  if (res.accepted) {
    // Durable: the jobs are already in the database; the minute cron picks them up if this invocation dies.
    after(async () => {
      try {
        await runWorker(ctx, { budgetMs: 25_000 });
      } catch (e) {
        log.error("post-webhook worker failed", { error: errMsg(e) });
      }
    });
  }
  return NextResponse.json({ ok: true });
}
