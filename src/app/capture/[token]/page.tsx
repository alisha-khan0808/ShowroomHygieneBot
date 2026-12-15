import { getCtx } from "@/providers";
import { inspectCaptureToken } from "@/domain/capture";
import { CAPTURE_STRINGS } from "@/i18n/capture";
import { isLang } from "@/i18n/messages";
import CaptureClient from "./CaptureClient";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/** Read-only validation: rendering (or a link-preview crawler fetching) this page never consumes the token. */
export default async function CapturePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = getCtx();
  const r = await inspectCaptureToken(ctx.db, token, ctx.clock.now());
  if (!r.ok) {
    const s = CAPTURE_STRINGS.en;
    return (
      <main style={{ padding: 24 }}>
        <p>{s.errors[r.reason] ?? s.errors.invalid}</p>
      </main>
    );
  }
  const l = isLang(r.user.language) ? r.user.language : "en";
  return (
    <CaptureClient
      token={token}
      strings={CAPTURE_STRINGS[l]}
      title={r.occ.title}
      area={r.occ.expected_area}
      criteria={r.occ.criteria}
      washroom={r.occ.privacy_note === "washroom"}
      maxAccuracy={r.branch.max_accuracy_m}
      expiresAt={r.session.expires_at.toISOString()}
    />
  );
}
