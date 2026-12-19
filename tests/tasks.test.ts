import { describe, expect, it } from "vitest";
import { runWorker } from "@/jobs/worker";
import { PASS } from "@/providers/mockAi";
import { addEmployee, enablePhotoCheck, advanceTo, BASE_SETUP, BRANCHES, ist, makeWorld, occ, occState, OWNER, photo, send, sentTo, startAndGetToken, upload } from "./harness";

const TASKS = {
  ...BASE_SETUP,
  tasks: [{ title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible", "no dust"], branches: "all" as const, schedule: { kind: "daily" as const, due: ["10:00"] } }],
};

const E1 = "919800000011";
const E2 = "919800000012";

async function world(start = ist("08:05")) {
  const w = await makeWorld(TASKS, start);
  await addEmployee(w, "Ravi", E1, "Baner");
  await addEmployee(w, "Asha", E2, "Baner");
  return w;
}

describe("AT04 concurrent reservation", () => {
  it("lets exactly one employee win; the other sees who holds it; expiry frees the task", async () => {
    const w = await world();
    const o = await occ(w, "Baner", "Floor cleaning");
    const mark = w.wa.sent.length;
    await Promise.all([send(w, E1, { button: `start:${o.id}` }), send(w, E2, { button: `start:${o.id}` })]);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    const texts = (to: string) => sentTo(w, to, mark).map((m) => JSON.stringify(m));
    const [a, b] = [texts(E1), texts(E2)];
    const winners = [a, b].filter((r) => r.some((x) => x.includes("/capture/")));
    expect(winners).toHaveLength(1);
    const loser = winners[0] === a ? b : a;
    expect(loser.join(" ")).toMatch(/Ravi|Asha/);
    expect(await occState(w, o.id)).toBe("reserved");

    // After the 15-minute reservation lapses, the other employee can start.
    await advanceTo(w, ist("08:21"));
    expect(await occState(w, o.id)).toBe("pending");
    const other = winners[0] === a ? E2 : E1;
    await startAndGetToken(w, other, o.id);
    const holder = (await w.db.query(`select u.wa_id from occurrences o join users u on u.id = o.reserved_by where o.id = $1`, [o.id])).rows[0].wa_id;
    expect(holder).toBe(other);
  });
});

describe("AT07 location and link checks", () => {
  it("asks for a better fix when GPS is inaccurate, rejects outside the radius, and refuses expired links", async () => {
    const w = await world();
    const o = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, E1, o.id);

    const inaccurate = await upload(w, token, await photo(1), { ...BRANCHES.Baner, accuracy: 400 });
    expect(inaccurate.status).toBe("location_retry");
    const stale = await upload(w, token, await photo(1), { ...BRANCHES.Baner, fixAgeMs: 10 * 60_000 });
    expect(stale.status).toBe("location_retry");
    // The link was not consumed by location retries.
    const outside = await upload(w, token, await photo(1), { lat: BRANCHES.Baner.lat + 0.02, lng: BRANCHES.Baner.lng, accuracy: 10 });
    expect(outside.status).toBe("verifying");
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, o.id)).toBe("retake_required");
    expect(w.ai.visionCalls).toBe(0); // no AI spend on a location failure
    expect(sentTo(w, E1).map((m) => JSON.stringify(m)).join(" ")).toMatch(/outside|location|branch/i);

    // Used link cannot be reused.
    const reuse = await upload(w, token, await photo(2));
    expect(reuse).toMatchObject({ status: "rejected", reason: "used" });

    // A fresh link that expires before use.
    const token2 = await startAndGetToken(w, E1, o.id);
    w.clock.advanceMinutes(16);
    const late = await upload(w, token2, await photo(3));
    expect(late.status).toBe("rejected");
    expect(["expired", "not_reserved"]).toContain((late as { reason: string }).reason);
  });

  it("returns the same result for a repeated request ID", async () => {
    const w = await world();
    const o = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, E1, o.id);
    const img = await photo(4);
    const r1 = await upload(w, token, img, undefined, "same-request-0001");
    const r2 = await upload(w, token, img, undefined, "same-request-0001");
    expect(r1.status).toBe("verifying");
    expect(r2).toEqual(r1);
    expect((await w.db.query(`select count(*)::int n from submissions`)).rows[0].n).toBe(1);
  });
});

describe("AT08 AI verification outcomes (optional AI photo check on)", () => {
  it("wrong area, dirt and blur each ask for a retake with a reason; a valid retake completes", async () => {
    const w = await world();
    enablePhotoCheck(w);
    await w.db.query(`update business_settings set review_threshold = 5`);
    const o = await occ(w, "Baner", "Floor cleaning");
    const cases = [
      { ...PASS, area: "mismatch" as const, observations: ["shows the parking lot"] },
      { ...PASS, cleanliness: "issue" as const, observations: ["dust near the entrance"], suggested_action: "Wipe the entrance tiles" },
      { ...PASS, quality: "unusable" as const, observations: ["blurry"] },
    ];
    let seed = 10;
    for (const vr of cases) {
      w.ai.vision.push(vr);
      const token = await startAndGetToken(w, E1, o.id);
      const r = await upload(w, token, await photo(seed++));
      expect(r.status).toBe("verifying");
      await runWorker(w.ctx, { budgetMs: 30_000 });
      expect(await occState(w, o.id)).toBe("retake_required");
    }
    const reasons = (await w.db.query(`select decision_reason from submissions order by created_at`)).rows.map((r) => r.decision_reason);
    expect(reasons).toHaveLength(3);
    expect(new Set(reasons).size).toBe(3);

    const token = await startAndGetToken(w, E1, o.id);
    await upload(w, token, await photo(seed++));
    await runWorker(w.ctx, { budgetMs: 30_000 });
    const done = await occ(w, "Baner", "Floor cleaning");
    expect(done.state).toBe("completed");
    expect(done.completed_late).toBe(false);
    expect(done.unsuccessful_attempts).toBe(3);
  });

  it("sends the task to owner review after repeated visual failures", async () => {
    const w = await world();
    enablePhotoCheck(w);
    const o = await occ(w, "Baner", "Floor cleaning");
    const before = w.wa.sent.length;
    for (let i = 0; i < 3; i++) {
      w.ai.vision.push({ ...PASS, cleanliness: "issue", observations: ["stain"] });
      const token = await startAndGetToken(w, E1, o.id);
      await upload(w, token, await photo(40 + i));
      await runWorker(w.ctx, { budgetMs: 30_000 });
    }
    expect(await occState(w, o.id)).toBe("needs_review");
    expect(sentTo(w, OWNER, before).length).toBeGreaterThan(0);
  });
});

describe("AT09 photo reuse", () => {
  it("routes a near-identical photo from an earlier cycle to owner review", async () => {
    const w = await world();
    const day1 = await occ(w, "Baner", "Floor cleaning");
    const img = await photo(77);
    const t1 = await startAndGetToken(w, E1, day1.id);
    await upload(w, t1, img);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, day1.id)).toBe("completed");

    await advanceTo(w, ist("08:05", "2026-12-16"));
    const day2 = await occ(w, "Baner", "Floor cleaning", 1);
    expect(day2.service_date).toBe("2026-12-16");
    const t2 = await startAndGetToken(w, E2, day2.id);
    // Re-encoded at a different quality: not byte-identical, but perceptually the same.
    const sharp = (await import("sharp")).default;
    const recompressed = await sharp(img).jpeg({ quality: 60 }).toBuffer();
    await upload(w, t2, recompressed);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, day2.id)).toBe("needs_review");
    const vr = (await w.db.query(`select v.reuse_check from verification_results v join submissions s on s.id = v.submission_id where s.occurrence_id = $1`, [day2.id])).rows[0];
    expect(["exact", "similar"]).toContain(vr.reuse_check);
  });
});

describe("AT10 on-time evidence verified later", () => {
  it("uses the upload receipt time; no reminder fires while verifying", async () => {
    const w = await world(ist("09:56"));
    enablePhotoCheck(w);
    const o = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, E1, o.id);
    w.clock.set(ist("09:59"));
    w.ai.vision.push("outage", "outage");
    const r = await upload(w, token, await photo(90));
    expect(r.status).toBe("verifying");
    const before = w.wa.sent.length;
    await advanceTo(w, ist("10:05"));
    // Make sure verification completes (the AI recovered) by 10:05.
    await runWorker(w.ctx, { budgetMs: 30_000 });
    for (let i = 0; i < 10 && (await occState(w, o.id)) === "verifying"; i++) {
      w.clock.advanceMinutes(1);
      await runWorker(w.ctx, { budgetMs: 30_000 });
    }
    const done = await occ(w, "Baner", "Floor cleaning");
    expect(done.state).toBe("completed");
    expect(done.completed_late).toBe(false);
    const reminders = w.wa.sent.slice(before).filter((s) => /reminder|due|overdue|yaad/i.test(JSON.stringify(s.msg)) && s.to !== E1);
    expect(reminders).toHaveLength(0);
    const toE1 = sentTo(w, E1, before).map((m) => JSON.stringify(m)).join(" ");
    expect(toE1).not.toMatch(/overdue/i);
  });
});

describe("AI photo check switched off (default)", () => {
  it("accepts a live, on-site, original photo without calling Claude; reuse and location checks still apply", async () => {
    const w = await world();
    expect(w.ctx.config.ai.photoCheck).toBe(false);
    // Even if the AI would have flagged dirt, it is never asked.
    w.ai.vision.push({ ...PASS, cleanliness: "issue", observations: ["dust"] });
    const o = await occ(w, "Baner", "Floor cleaning");
    const img = await photo(501);
    await upload(w, await startAndGetToken(w, E1, o.id), img);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, o.id)).toBe("completed");
    expect(w.ai.visionCalls).toBe(0);
    expect(sentTo(w, E1).map((m) => JSON.stringify(m)).join(" ")).toMatch(/verified and completed/);

    // Outside the branch radius: still a retake.
    const wak = await occ(w, "Wakad", "Floor cleaning");
    await addEmployee(w, "Kiran", "919800000031", "Wakad");
    await upload(w, await startAndGetToken(w, "919800000031", wak.id), await photo(502), { lat: BRANCHES.Wakad.lat + 0.02, lng: BRANCHES.Wakad.lng });
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, wak.id)).toBe("retake_required");

    // The same photo reused for another task the next day: still sent to the owner.
    await advanceTo(w, ist("08:05", "2026-12-16"));
    const day2 = await occ(w, "Baner", "Floor cleaning", 1);
    await upload(w, await startAndGetToken(w, E2, day2.id), img);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(await occState(w, day2.id)).toBe("needs_review");
    expect(w.ai.visionCalls).toBe(0);
  });
});
