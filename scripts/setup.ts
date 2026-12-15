/**
 * Restricted setup CLI (Zyvilo operators only). Seeds the verified owner, branches and initial schedules.
 * Usage: DATABASE_URL=... APP_URL=... WHATSAPP_BOT_NUMBER=... npm run setup -- path/to/setup.json
 * Prints each branch's QR join link once (only digests are stored).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { PgDb } from "../src/lib/db";
import { loadConfig } from "../src/lib/config";
import { applySetup, type SetupConfig } from "../src/domain/setup";
import { branchJoinText, qrPngBase64, waLink } from "../src/domain/branches";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: npm run setup -- setup.json");
  const cfg = JSON.parse(readFileSync(file, "utf8")) as SetupConfig;
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required");
  if (!config.whatsapp.botNumber) throw new Error("WHATSAPP_BOT_NUMBER is required to print QR links");
  const db = PgDb.fromUrl(config.databaseUrl);
  try {
    const res = await db.tx((q) => applySetup(q, cfg, new Date()));
    console.log(`owner ${res.ownerId} ready; ${res.tasks} task definition(s) created`);
    for (const b of res.branches) {
      const link = waLink(config, branchJoinText(b.code));
      const png = `qr-${b.name.replace(/\W+/g, "_")}.png`;
      writeFileSync(png, Buffer.from(await qrPngBase64(link), "base64"));
      console.log(`branch ${b.name}: ${link}  (QR saved to ${png})`);
    }
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
