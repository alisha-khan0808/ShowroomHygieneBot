import { describe, expect, it } from "vitest";
import { addEmployee, BASE_SETUP, BRANCHES, buttonsOf, extractToken, ist, lastTo, makeWorld, occ, OWNER, photo, send, sentTo, startAndGetToken, upload } from "./harness";

const TASKS = {
  ...BASE_SETUP,
  tasks: [{ title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible"], branches: "all" as const, schedule: { kind: "daily" as const, due: ["10:00"] } }],
};

/** Owner creates an invitation through the bot and returns the JOIN text from the wa.me link. */
async function inviteViaBot(w: Awaited<ReturnType<typeof makeWorld>>, name: string, phone: string, branch: string): Promise<string> {
  await send(w, OWNER, `invite ${name} ${phone} to ${branch}`);
  const confirmBtn = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"))!;
  const texts = await send(w, OWNER, { button: confirmBtn });
  const link = texts.find((x) => x.includes("wa.me"))!;
  return decodeURIComponent(/text=([^\s]+)/.exec(link)![1]);
}

describe("AT01 invitation forwarded to a different number", () => {
  it("denies activation for the wrong number; the intended recipient can still accept once", async () => {
    const w = await makeWorld(TASKS);
    const join = await inviteViaBot(w, "Ravi", "9800000001", "Baner");
    expect(join).toMatch(/^JOIN INV-/);

    const intruder = await send(w, "919811111111", join);
    expect(intruder.join(" ")).toMatch(/invalid, expired, already used or meant for a different number/);
    expect((await w.db.query(`select count(*)::int n from users where wa_id = '919811111111'`)).rows[0].n).toBe(0);

    // Intended number accepts: language -> notice -> active, sees checklist.
    await send(w, "919800000001", join);
    await send(w, "919800000001", { button: "lang:hinglish" });
    const after = await send(w, "919800000001", { button: "notice:agree" });
    expect(after.join("\n")).toMatch(/Welcome Ravi! Ab aap Baner ka hissa hain/);
    const m = await w.db.query(`select m.status from memberships m join users u on u.id = m.user_id where u.wa_id = '919800000001'`);
    expect(m.rows.map((r) => r.status)).toEqual(["active"]);

    // Single use: replaying the invitation (even by the intended number) does not create anything new.
    const replay = await send(w, "919800000001", join);
    expect(replay.join(" ")).toMatch(/already registered|pehle se/i);
    expect((await w.db.query(`select count(*)::int n from memberships`)).rows[0].n).toBe(1);
  });

  it("rejects an expired invitation", async () => {
    const w = await makeWorld(TASKS);
    const join = await inviteViaBot(w, "Asha", "9800000002", "Wakad");
    w.clock.advanceMinutes(24 * 60 + 1);
    const texts = await send(w, "919800000002", join);
    expect(texts.join(" ")).toMatch(/invalid, expired/);
  });
});

describe("AT02 branch QR before approval, then rotation", () => {
  it("pending users cannot see tasks and an old QR cannot start new registrations", async () => {
    const w = await makeWorld(TASKS);
    w.clock.set(ist("08:30"));
    const code = w.branchCodes.Baner;
    await send(w, "919800000010", `JOIN BR-${code}`);
    await send(w, "919800000010", { button: "lang:en" });
    await send(w, "919800000010", "Sunil Patil");
    const pending = await send(w, "919800000010", { button: "notice:agree" });
    expect(pending.join(" ")).toMatch(/sent to the owner/);

    // Owner sees branch, name and sender number for approval.
    const req = sentTo(w, OWNER).find((m) => m.type === "buttons" && m.text.includes("New staff request"))!;
    expect(req.type === "buttons" && req.text).toMatch(/Baner[\s\S]*Sunil Patil[\s\S]*\+919800000010/);

    // Before approval: no task access by text or by button.
    expect((await send(w, "919800000010", "checklist")).join(" ")).toMatch(/waiting for the owner's approval/);
    const o = await occ(w, "Baner", "Floor cleaning");
    expect((await send(w, "919800000010", { button: `start:${o.id}` })).join(" ")).not.toMatch(/capture/);
    expect((await w.db.query(`select state from occurrences where id = $1`, [o.id])).rows[0].state).toBe("pending");

    // Owner rotates the QR; the old code no longer starts a registration.
    await send(w, OWNER, "rotate qr Baner");
    const cfm = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"))!;
    await send(w, OWNER, { button: cfm });
    expect(sentTo(w, OWNER).some((m) => m.type === "image")).toBe(true);
    const old = await send(w, "919800000011", `JOIN BR-${code}`);
    expect(old.join(" ")).toMatch(/no longer valid/);
    expect((await w.db.query(`select count(*)::int n from users where wa_id = '919800000011'`)).rows[0].n).toBe(0);

    // Approval of the earlier request still works and unlocks tasks.
    const approve = buttonsOf(req).find((b) => b.startsWith("reg_ok:"))!;
    await send(w, OWNER, { button: approve });
    expect((await send(w, "919800000010", "checklist")).join("\n")).toContain("Floor cleaning");
  });
});

describe("AT03 transfer with an open capture page", () => {
  it("rejects the old upload; only the new branch is accessible", async () => {
    const w = await makeWorld(TASKS);
    w.clock.set(ist("08:30"));
    await addEmployee(w, "Ravi", "919800000001", "Baner");
    const o = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, "919800000001", o.id);

    await send(w, OWNER, "transfer Ravi to Wakad");
    const cfm = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"))!;
    await send(w, OWNER, { button: cfm });

    const res = await upload(w, token, await photo(1));
    expect(res).toEqual({ status: "rejected", reason: "revoked" });
    expect((await w.db.query(`select state, reserved_by from occurrences where id = $1`, [o.id])).rows[0]).toEqual({ state: "pending", reserved_by: null });

    const list = await send(w, "919800000001", "checklist");
    expect(list.join("\n")).toMatch(/Wakad/);
    // Old branch task is now off-limits.
    const denied = await send(w, "919800000001", { button: `start:${o.id}` });
    expect(denied.join(" ")).toMatch(/only available to the owner/);
  });
});

describe("AT17 employee requests owner report or another branch's evidence", () => {
  it("denies access, records it and leaks nothing", async () => {
    const w = await makeWorld(TASKS);
    w.clock.set(ist("08:30"));
    await addEmployee(w, "Ravi", "919800000001", "Baner");
    const report = await send(w, "919800000001", "report");
    expect(report).toEqual(["Sorry, that's only available to the owner."]);
    const ev = await send(w, "919800000001", "photo floor cleaning at Wakad");
    expect(ev).toEqual(["Sorry, that's only available to the owner."]);
    const wakadOcc = await occ(w, "Wakad", "Floor cleaning");
    const btn = await send(w, "919800000001", { button: `ev:${wakadOcc.id}` });
    expect(btn).toEqual(["Sorry, that's only available to the owner."]);
    const audits = await w.db.query(`select count(*)::int n from audit_events where action = 'access_denied'`);
    expect(audits.rows[0].n).toBe(3);
    expect((await w.db.query(`select count(*)::int n from evidence_grants`)).rows[0].n).toBe(0);
  });
});

describe("Onboarding notice and opt-out", () => {
  it("declining leaves the account inactive and routes to the owner", async () => {
    const w = await makeWorld(TASKS);
    await send(w, "919800000020", `JOIN BR-${w.branchCodes.Wakad}`);
    await send(w, "919800000020", { button: "lang:mr" });
    await send(w, "919800000020", "Ganesh");
    const declined = await send(w, "919800000020", { button: "notice:decline" });
    expect(declined.join(" ")).toMatch(/निष्क्रिय/);
    expect((await w.db.query(`select status from users where wa_id = '919800000020'`)).rows[0].status).toBe("declined");
    expect(sentTo(w, OWNER).some((m) => m.type === "text" && /declined the WhatsApp notice/.test(m.text))).toBe(true);
  });

  it("STOP opts out, releases reservations and informs the owner", async () => {
    const w = await makeWorld(TASKS);
    w.clock.set(ist("08:30"));
    await addEmployee(w, "Ravi", "919800000001", "Baner");
    const o = await occ(w, "Baner", "Floor cleaning");
    extractToken((await send(w, "919800000001", { button: `start:${o.id}` })).join(" "));
    await send(w, "919800000001", "STOP");
    expect((await w.db.query(`select opted_out from users where wa_id = '919800000001'`)).rows[0].opted_out).toBe(true);
    expect((await w.db.query(`select state from occurrences where id = $1`, [o.id])).rows[0].state).toBe("pending");
    expect(sentTo(w, OWNER).some((m) => m.type === "text" && /stopped WhatsApp messages/.test(m.text))).toBe(true);
    void BRANCHES;
  });
});
