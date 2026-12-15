import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/providers";
import { resolveGrant } from "@/domain/evidence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "private, no-store, no-cache, max-age=0, must-revalidate",
  Pragma: "no-cache",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** Validate the short-lived owner grant on every view and stream the unexpired image privately. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = getCtx();
  const g = await resolveGrant(ctx.db, token, ctx.clock.now());
  if (!g.ok) {
    const msg = g.reason === "expired" ? "Photo expired or link no longer valid." : "Not available.";
    return new NextResponse(msg, { status: g.reason === "expired" ? 410 : 404, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const data = await ctx.storage.get(g.objectKey);
  if (!data) return new NextResponse("Photo expired.", { status: 410, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
  return new NextResponse(new Uint8Array(data), { status: 200, headers: { ...NO_STORE, "Content-Type": "image/jpeg", "Content-Disposition": "inline" } });
}
