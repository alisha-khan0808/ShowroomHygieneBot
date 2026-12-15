import { after, NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/providers";
import { submitAttempt } from "@/domain/capture";
import { MAX_UPLOAD_BYTES } from "@/domain/image";
import { errMsg, log } from "@/lib/log";
import { runWorker } from "@/jobs/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const num = (v: FormDataEntryValue | null) => (v == null || v === "" ? null : Number(v));

/** Validate image, fix and reservation; return attempt ID and state. Retries with the same request ID are idempotent. */
export async function POST(req: NextRequest) {
  const ctx = getCtx();
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) return NextResponse.json({ status: "rejected", reason: "bad_image" }, { status: 413 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ status: "rejected", reason: "bad_request" }, { status: 400 });
  }
  const file = form.get("image");
  if (!(file instanceof Blob)) return NextResponse.json({ status: "rejected", reason: "bad_image" }, { status: 400 });
  const fixAtRaw = num(form.get("fixAt"));
  try {
    const result = await submitAttempt(ctx, {
      token: String(form.get("token") ?? ""),
      requestId: String(form.get("requestId") ?? ""),
      image: Buffer.from(await file.arrayBuffer()),
      lat: num(form.get("lat")),
      lng: num(form.get("lng")),
      accuracy: num(form.get("accuracy")),
      fixAt: fixAtRaw ? new Date(fixAtRaw) : null,
    });
    if (result.status === "verifying") {
      after(async () => {
        try {
          await runWorker(ctx, { budgetMs: 40_000 });
        } catch (e) {
          log.error("post-submission worker failed", { error: errMsg(e) });
        }
      });
    }
    const code = result.status === "rejected" ? 409 : result.status === "location_retry" ? 422 : 200;
    return NextResponse.json(result, { status: code, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    log.error("submission failed", { error: errMsg(e) });
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
