import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/providers";
import { safeEqual } from "@/lib/crypto";
import { runWorker } from "@/jobs/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: NextRequest, secret: string): boolean {
  const h = req.headers.get("authorization") ?? "";
  return Boolean(secret) && safeEqual(h, `Bearer ${secret}`);
}

/** Authenticated worker entry: scheduler tick, due jobs (verification, inbound), outbound messages and deletion. */
async function handle(req: NextRequest) {
  const ctx = getCtx();
  if (!authorised(req, ctx.config.cronSecret)) return new NextResponse("unauthorised", { status: 401 });
  let mode = "tick";
  try {
    if (req.method === "POST") mode = ((await req.json()) as { mode?: string }).mode ?? "tick";
  } catch {
    /* empty body */
  }
  const result = await runWorker(ctx, { tick: mode === "tick", budgetMs: 50_000 });
  return NextResponse.json(result);
}

export const GET = handle; // Vercel Cron sends GET with "Authorization: Bearer $CRON_SECRET"
export const POST = handle;
