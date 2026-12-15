import { loadConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export default function Home() {
  const local = loadConfig().localMode;
  return (
    <main style={{ padding: 24 }}>
      <h1 style={{ fontSize: 20 }}>Zyvilo showroom hygiene</h1>
      <p>This service runs on WhatsApp. There is no public sign-up.</p>
      {local && (
        <p>
          Local mode is on: <a href="/dev/chat" style={{ color: "#53bdeb" }}>open the WhatsApp simulator</a>.
        </p>
      )}
    </main>
  );
}
