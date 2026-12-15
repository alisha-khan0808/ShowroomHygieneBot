import { describe, expect, it } from "vitest";
import { ingestWebhook, runWorker } from "@/jobs/worker";
import { addEmployee, advanceTo, BASE_SETUP, BRANCHES, buttonsOf, ist, lastTo, makeWorld, metaPayload, occ, occState, OWNER, photo, runTick, send, startAndGetToken, upload } from "./harness";

const FLOOR = { title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible"], branches: "all" as const, schedule: { kind: "daily" as const, due: ["10:00"] } };

async function confirmLast(w: Awaited<ReturnType<typeof makeWorld>>): Promise<string[]> {
  const btn = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"));
  if (!btn) throw new Error(`no confirm button; last: ${JSON.stringify(lastTo(w, OWNER))}`);
  return send(w, OWNER, { button: btn });
}

/** Outbound rows of a kind, per recipient wa_id. */
async function outbound(w: Awaited<ReturnType<typeof makeWorld>>, kind: string): Promise<{ wa_id: string; created_at: Date; payload: any }[]> {
  return (await w.db.query(`select wa_id, created_at, payload from outbound_messages where kind = $1 order by created_at`, [kind])).rows;
}

describe("AT05 schedule from chat", () => {
  it("three daily cycles plus a one-time task gives 4 today and 3 tomorrow", async () => {
    const w = await makeWorld(BASE_SETUP, ist("07:00"));
    await send(w, OWNER, "add task Glass cleaning at Baner due 10:00, 14:00, 18:00 daily area glass doors criteria no smudges");
    await confirmLast(w);
    await send(w, OWNER, "add task Deep clean at Baner due 19:00 today area service bay");
    await confirmLast(w);

    const count = async (date: string) =>
      (await w.db.query(`select count(*)::int n from occurrences where branch_id = $1 and service_date = $2`, [w.branchIds.Baner, date])).rows[0].n;
    expect(await count("2026-12-15")).toBe(4);
    expect(await count("2026-12-16")).toBe(3);
    // Nothing leaked to the other branch.
    expect((await w.db.query(`select count(*)::int n from occurrences where branch_id = $1`, [w.branchIds.Wakad])).rows[0].n).toBe(0);
    // Generation is idempotent across ticks.
    await runTick(w);
    await runTick(w);
    expect(await count("2026-12-15")).toBe(4);
  });
});

describe("AT06 duplicate delivery", () => {
  it("processes a repeated webhook once and executes a confirmation once", async () => {
    const w = await makeWorld({ ...BASE_SETUP, tasks: [FLOOR] }, ist("08:05"));
    await addEmployee(w, "Ravi", "919800000011", "Baner");
    const payload = metaPayload("919800000011", "checklist", "wamid.dup.1");
    const before = w.wa.sent.length;
    const r1 = await ingestWebhook(w.ctx, payload);
    const r2 = await ingestWebhook(w.ctx, payload);
    await runWorker(w.ctx, { budgetMs: 30_000 });
    expect(r1.accepted).toBe(1);
    expect(r2.duplicates).toBe(1);
    expect(w.wa.sent.slice(before).filter((s) => s.to === "919800000011")).toHaveLength(1);

    await send(w, OWNER, "pause task Floor cleaning");
    const btn = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"))!;
    await send(w, OWNER, { button: btn });
    const again = await send(w, OWNER, { button: btn });
    expect(again.join(" ")).toMatch(/no longer valid|already/i);
    const ev = (await w.db.query(`select count(*)::int n from audit_events where action like 'task.%paus%'`)).rows[0].n;
    expect(ev).toBeLessThanOrEqual(1);
    expect((await w.db.query(`select status from task_definitions`)).rows.every((r) => r.status === "paused")).toBe(true);
  });
});

describe("AT11 reminders and consolidated escalation", () => {
  it("sends employee reminders at 9:30, 10:00, 10:15 and one owner alert at 10:30 covering both branches", async () => {
    const w = await makeWorld({ ...BASE_SETUP, tasks: [FLOOR] }, ist("09:00"));
    await addEmployee(w, "Ravi", "919800000011", "Baner");
    await addEmployee(w, "Asha", "919800000021", "Wakad");
    await advanceTo(w, ist("10:45"));

    const rem = await outbound(w, "reminder");
    for (const wa of ["919800000011", "919800000021"]) {
      const mine = rem.filter((r) => r.wa_id === wa);
      expect(mine.map((r) => r.created_at.toISOString())).toEqual([ist("09:30"), ist("10:00"), ist("10:15")].map((d) => d.toISOString()));
    }
    const esc = await outbound(w, "escalation");
    expect(esc).toHaveLength(1);
    expect(esc[0].wa_id).toBe(OWNER);
    expect(esc[0].created_at.toISOString()).toBe(ist("10:30").toISOString());
    const text = JSON.stringify(esc[0].payload);
    expect(text).toContain("Baner");
    expect(text).toContain("Wakad");
    // Owner never receives the employee reminders.
    expect(rem.some((r) => r.wa_id === OWNER)).toBe(false);
  });
});

describe("AT12 late completion and extension", () => {
  it("a late completion stops escalation; an extension replaces the old reminder schedule", async () => {
    const w = await makeWorld({ ...BASE_SETUP, tasks: [FLOOR] }, ist("09:50"));
    await addEmployee(w, "Ravi", "919800000011", "Baner");
    await addEmployee(w, "Asha", "919800000021", "Wakad");

    // Owner extends Wakad by 30 minutes before the deadline.
    await advanceTo(w, ist("10:05"));
    await send(w, OWNER, "extend Floor cleaning at Wakad by 30");
    await confirmLast(w);
    const wak = await occ(w, "Wakad", "Floor cleaning");
    expect(new Date(wak.due_at).toISOString()).toBe(ist("10:30").toISOString());

    // Baner completes late at 10:20.
    await advanceTo(w, ist("10:16"));
    const ban = await occ(w, "Baner", "Floor cleaning");
    const token = await startAndGetToken(w, "919800000011", ban.id);
    w.clock.set(ist("10:20"));
    await upload(w, token, await photo(5));
    await runWorker(w.ctx, { budgetMs: 30_000 });
    const done = await occ(w, "Baner", "Floor cleaning");
    expect(done.state).toBe("completed");
    expect(done.completed_late).toBe(true);

    await advanceTo(w, ist("11:05"));
    const esc = await outbound(w, "escalation");
    // No alert at 10:30 (Baner done, Wakad extended); one at 11:00 for Wakad only.
    expect(esc).toHaveLength(1);
    expect(esc[0].created_at.toISOString()).toBe(ist("11:00").toISOString());
    expect(JSON.stringify(esc[0].payload)).toContain("Wakad");
    expect(JSON.stringify(esc[0].payload)).not.toContain("Baner");

    const wakRem = (await outbound(w, "reminder")).filter((r) => r.wa_id === "919800000021").map((r) => r.created_at.toISOString());
    // Before the extension: the 10:00 "due" reminder. After it: due at 10:30, overdue at 10:45 — never the old 10:15.
    expect(wakRem).toContain(ist("10:30").toISOString());
    expect(wakRem).toContain(ist("10:45").toISOString());
    expect(wakRem).not.toContain(ist("10:15").toISOString());
  });
});

describe("AT13 daily report", () => {
  it("reports 17/20 (85%), 2 late, 3 outstanding and a closed branch", async () => {
    const due = Array.from({ length: 10 }, (_, i) => `${String(9 + i).padStart(2, "0")}:00`);
    const w = await makeWorld(
      {
        ...BASE_SETUP,
        branches: [...BASE_SETUP.branches, { name: "Kharadi", ...BRANCHES.Kharadi, radiusM: 100, holidays: ["2026-12-15"] }],
        tasks: [{ title: "Floor cleaning", area: "floor", criteria: ["floor visible"], branches: ["Baner", "Wakad"], schedule: { kind: "daily", due } }],
      },
      ist("06:00"),
    );
    const occs = (await w.db.query(`select id, due_at from occurrences where service_date = '2026-12-15' order by branch_id, due_at`)).rows;
    expect(occs).toHaveLength(20);
    for (let i = 0; i < 17; i++) {
      const late = i < 2;
      const at = new Date(occs[i].due_at.getTime() + (late ? 20 : -20) * 60_000);
      await w.db.query(`update occurrences set state = 'completed', completed_at = $2, completed_late = $3 where id = $1`, [occs[i].id, at, late]);
    }
    // Quiet the reminder machinery for this fixture.
    await w.db.query(`update occurrences set reminder_rev = deadline_rev, reminder_stage = 3, escalated_rev = deadline_rev`);
    w.clock.set(ist("20:29"));
    await runTick(w);
    expect(await outbound(w, "daily_summary")).toHaveLength(0);
    w.clock.set(ist("20:30"));
    await runTick(w);
    await runTick(w); // idempotent
    const rep = await outbound(w, "daily_summary");
    expect(rep.length).toBeGreaterThan(0);
    const text = rep.map((r) => JSON.stringify(r.payload)).join(" ");
    expect(text).toContain("17 of 20 tasks completed (85%)");
    expect(text).toMatch(/2 completed late/);
    expect(text).toContain("Kharadi* — Closed today");
    expect(new Set(rep.map((r) => r.wa_id))).toEqual(new Set([OWNER]));
    expect((await w.db.query(`select count(*)::int n from report_snapshots`)).rows[0].n).toBe(1);
  });
});
