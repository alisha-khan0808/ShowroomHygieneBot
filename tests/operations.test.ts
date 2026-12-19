import { describe, expect, it } from "vitest";
import { createGrant, resolveGrant } from "@/domain/evidence";
import { runWorker } from "@/jobs/worker";
import { SendError } from "@/providers/whatsapp";
import { addEmployee, enablePhotoCheck, advanceTo, BASE_SETUP, buttonsOf, extractToken, ist, lastTo, makeWorld, occ, occState, OWNER, photo, runTick, send, startAndGetToken, upload } from "./harness";

const FLOOR = { title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible"], branches: "all" as const, schedule: { kind: "daily" as const, due: ["10:00"] } };
const E1 = "919800000011";
const E2 = "919800000021";

async function world(start = ist("08:05")) {
  const w = await makeWorld({ ...BASE_SETUP, tasks: [FLOOR] }, start);
  await addEmployee(w, "Ravi", E1, "Baner");
  await addEmployee(w, "Asha", E2, "Wakad");
  return w;
}

async function completeBaner(w: Awaited<ReturnType<typeof world>>, seed = 1) {
  const o = await occ(w, "Baner", "Floor cleaning");
  const token = await startAndGetToken(w, E1, o.id);
  await upload(w, token, await photo(seed));
  await runWorker(w.ctx, { budgetMs: 30_000 });
  return o;
}

describe("AT14 evidence lifetime", () => {
  it("the owner can open a photo before 360 h; at 360 h access ends and the image is deleted", async () => {
    const w = await world();
    const o = await completeBaner(w);
    const ev = (await w.db.query(`select e.* from evidence e join submissions s on s.id = e.submission_id where s.occurrence_id = $1`, [o.id])).rows[0];
    expect(ev.expires_at.getTime() - ev.created_at.getTime()).toBe(360 * 3600_000);
    expect(w.storage.objects.has(ev.object_key)).toBe(true);

    // Owner asks for the photo through the bot and gets a short-lived link that resolves.
    const texts = await send(w, OWNER, "photo Floor cleaning at Baner");
    const link = texts.find((x) => x.includes("/evidence/"));
    expect(link, texts.join(" | ")).toBeTruthy();
    const tok = extractToken(link!, "evidence");
    expect((await resolveGrant(w.db, tok, w.clock.now())).ok).toBe(true);

    // One minute before expiry: still viewable with a fresh grant (capped at the photo's expiry).
    w.clock.set(new Date(ev.expires_at.getTime() - 60_000));
    const g = await w.db.tx((q) => createGrant(q, ev.id, w.ownerId, w.clock.now()));
    expect(g!.expiresAt.getTime()).toBe(ev.expires_at.getTime());
    expect((await resolveGrant(w.db, g!.token, w.clock.now())).ok).toBe(true);

    // At exactly 360 h access is denied and cleanup deletes the object and scrubs derivatives.
    w.clock.set(ev.expires_at);
    expect(await resolveGrant(w.db, g!.token, w.clock.now())).toEqual({ ok: false, reason: "expired" });
    expect(await w.db.tx((q) => createGrant(q, ev.id, w.ownerId, w.clock.now()))).toBeNull();
    await runTick(w);
    const after = (await w.db.query(`select * from evidence where id = $1`, [ev.id])).rows[0];
    expect(after.deleted_at).not.toBeNull();
    expect(after.sha256).toBeNull();
    expect(after.lat).toBeNull();
    expect(w.storage.objects.has(ev.object_key)).toBe(false);
    // The task record survives.
    expect(await occState(w, o.id)).toBe("completed");
  });
});

describe("AT15 languages and voice", () => {
  it("answers typed and spoken requests in each employee's language", async () => {
    const w = await world();
    const ids = {
      en: await addEmployee(w, "E", "919800000031", "Baner", "en"),
      hi: await addEmployee(w, "H", "919800000032", "Baner", "hi"),
      hinglish: await addEmployee(w, "G", "919800000033", "Baner", "hinglish"),
      mr: await addEmployee(w, "M", "919800000034", "Baner", "mr"),
    };
    expect(Object.keys(ids)).toHaveLength(4);
    const expectSummary = { en: /0 of 1 done/, hi: /1 में से 0 पूरे/, hinglish: /1 mein se 0 done/, mr: /1 पैकी 0 पूर्ण/ };
    const typed = { "919800000031": "checklist", "919800000032": "काम", "919800000033": "kaam", "919800000034": "यादी" };
    const langs = ["en", "hi", "hinglish", "mr"] as const;
    for (const [i, [wa, text]] of Object.entries(typed).entries()) {
      const out = await send(w, wa, text);
      expect(out.join("\n"), `${langs[i]} typed`).toMatch(expectSummary[langs[i]]);
      const voice = await send(w, wa, { audio: text });
      expect(voice.join("\n"), `${langs[i]} voice`).toMatch(expectSummary[langs[i]]);
    }
    // A failed transcription asks the user to type instead and does nothing else.
    const failed = await send(w, "919800000034", { audio: "FAIL" });
    expect(failed).toHaveLength(1);
    expect(await occState(w, (await occ(w, "Baner", "Floor cleaning")).id)).toBe("pending");
  });
});

describe("AT16 branch disable and AI outage", () => {
  it("disabling a branch stops its notifications and blocks staff work there", async () => {
    const w = await world(ist("09:00"));
    await send(w, OWNER, "disable branch Wakad");
    const btn = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"))!;
    await send(w, OWNER, { button: btn });
    expect((await w.db.query(`select active from branches where name = 'Wakad'`)).rows[0].active).toBe(false);

    await advanceTo(w, ist("10:45"));
    const toAsha = (await w.db.query(`select count(*)::int n from outbound_messages where wa_id = $1 and kind in ('reminder','release')`, [E2])).rows[0].n;
    expect(toAsha).toBe(0);
    const esc = (await w.db.query(`select payload from outbound_messages where kind = 'escalation'`)).rows;
    expect(esc).toHaveLength(1);
    expect(JSON.stringify(esc[0].payload)).not.toContain("Wakad");
    // Baner staff still got reminders.
    expect((await w.db.query(`select count(*)::int n from outbound_messages where wa_id = $1 and kind = 'reminder'`, [E1])).rows[0].n).toBe(3);

    const wak = await occ(w, "Wakad", "Floor cleaning");
    const r = await send(w, E2, { button: `start:${wak.id}` });
    expect(r.join(" ")).not.toContain("/capture/");
  });

  it("an AI outage retries, then sends the photo to owner review instead of failing the employee", async () => {
    const w = await world();
    enablePhotoCheck(w);
    w.ai.vision.push("outage", "outage", "outage", "outage", "outage", "outage");
    const o = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, E1, o.id);
    const r = await upload(w, token, await photo(3));
    expect(r.status).toBe("verifying");
    for (let i = 0; i < 20 && (await occState(w, o.id)) === "verifying"; i++) {
      w.clock.advanceMinutes(5);
      await runWorker(w.ctx, { budgetMs: 30_000 });
    }
    expect(await occState(w, o.id)).toBe("needs_review");
    expect(w.ai.visionCalls).toBeGreaterThan(1);
    const sub = (await w.db.query(`select status from submissions where occurrence_id = $1`, [o.id])).rows[0];
    expect(sub.status).toBe("needs_review");
    // Owner can approve from review.
    expect((await w.db.query(`select count(*)::int n from outbound_messages where wa_id = $1`, [OWNER])).rows[0].n).toBeGreaterThan(0);
  });
});

describe("AT18 failure recovery", () => {
  it("retries transient send failures and alerts the operator on permanent ones", async () => {
    const w = await world();
    w.wa.failNext.push(new SendError("rate limited", "transient"));
    await send(w, E1, "checklist");
    let row = (await w.db.query(`select state, attempts from outbound_messages where wa_id = $1 order by created_at desc limit 1`, [E1])).rows[0];
    expect(row.state).toBe("queued");
    w.clock.advanceMinutes(2);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    row = (await w.db.query(`select state, attempts from outbound_messages where wa_id = $1 order by created_at desc limit 1`, [E1])).rows[0];
    expect(row.state).toBe("sent");
    expect(row.attempts).toBe(2);
    expect(w.wa.sent.filter((s) => s.to === E1)).toHaveLength(1);

    w.wa.failNext.push(new SendError("recipient not on WhatsApp", "permanent"));
    await send(w, E2, "checklist");
    const failed = (await w.db.query(`select state from outbound_messages where wa_id = $1 order by created_at desc limit 1`, [E2])).rows[0];
    expect(failed.state).toBe("failed");
    expect((await w.db.query(`select count(*)::int n from operator_alerts where kind = 'delivery_failure'`)).rows[0].n).toBe(1);
  });

  it("retries a failed deletion while access stays denied, and alerts when deletion is overdue", async () => {
    const w = await world();
    const o = await completeBaner(w);
    const ev = (await w.db.query(`select e.* from evidence e join submissions s on s.id = e.submission_id where s.occurrence_id = $1`, [o.id])).rows[0];
    const g = await w.db.tx((q) => createGrant(q, ev.id, w.ownerId, w.clock.now()));
    w.storage.failDeletes = 20;
    w.clock.set(ev.expires_at);
    await runTick(w);
    expect(w.storage.objects.has(ev.object_key)).toBe(true);
    expect((await resolveGrant(w.db, g!.token, w.clock.now())).ok).toBe(false);
    await advanceTo(w, new Date(ev.expires_at.getTime() + 12 * 60_000));
    expect((await w.db.query(`select count(*)::int n from operator_alerts where kind = 'deletion_overdue'`)).rows[0].n).toBe(1);
    w.storage.failDeletes = 0;
    await runTick(w);
    expect(w.storage.objects.has(ev.object_key)).toBe(false);
    expect((await w.db.query(`select deleted_at from evidence where id = $1`, [ev.id])).rows[0].deleted_at).not.toBeNull();
  });
});
