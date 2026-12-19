import { describe, expect, it } from "vitest";
import { BASE_SETUP, buttonsOf, ist, lastTo, makeWorld, OWNER, runTick, send } from "./harness";

type W = Awaited<ReturnType<typeof makeWorld>>;

const defs = async (w: W) =>
  (
    await w.db.query(
      `select d.title, s.kind, s.slots, s.once_date, array_agg(b.name order by b.name) branches
       from task_definitions d join schedules s on s.definition_id = d.id
       join task_definition_branches tb on tb.definition_id = d.id join branches b on b.id = tb.branch_id
       group by d.title, s.kind, s.slots, s.once_date`,
    )
  ).rows;

async function confirm(w: W) {
  const btn = buttonsOf(lastTo(w, OWNER)).find((b) => b.startsWith("cfm:"));
  if (!btn) throw new Error(`no confirm button; last: ${JSON.stringify(lastTo(w, OWNER))}`);
  return send(w, OWNER, { button: btn });
}

describe("guided task creation", () => {
  it("'Add a task' asks for each missing detail and remembers earlier answers", async () => {
    const w = await makeWorld(BASE_SETUP, ist("09:00"));
    expect((await send(w, OWNER, "Add a task")).join(" ")).toMatch(/What should it be called/);
    expect((await send(w, OWNER, "vehicle cleaning")).join(" ")).toMatch(/Which branch should do “vehicle cleaning”/);
    expect((await send(w, OWNER, "Baner, Wakad")).join(" ")).toMatch(/By what time/);
    expect((await send(w, OWNER, "10am")).join(" ")).toMatch(/How often/);
    expect(buttonsOf(lastTo(w, OWNER))).toEqual(["ans:daily", "ans:today", "ans:weekly"]);
    const summary = await send(w, OWNER, { button: "ans:daily", title: "Every day" });
    expect(summary.join(" ")).toMatch(/vehicle cleaning/);
    await confirm(w);
    const d = await defs(w);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ title: "vehicle cleaning", kind: "daily", branches: ["Baner", "Wakad"] });
    expect(d[0].slots.map((x: { due: string }) => x.due)).toEqual(["10:00"]);
  });

  it("reproduces the reported chat: branch answer after a partial command is understood", async () => {
    const w = await makeWorld(BASE_SETUP, ist("09:00"));
    expect((await send(w, OWNER, "add task vehicle cleaning")).join(" ")).toMatch(/Which branch/);
    expect((await send(w, OWNER, "Baner, Wakad")).join(" ")).toMatch(/By what time/);
    // One answer can cover two questions.
    const out = await send(w, OWNER, "10:30 daily");
    expect(out.join(" ")).not.toMatch(/How often/);
    await confirm(w);
    expect((await defs(w))[0]).toMatchObject({ kind: "daily", branches: ["Baner", "Wakad"] });
  });

  it("accepts a branch picked from the list, 'all', weekdays, and a full answer to the first question", async () => {
    const w = await makeWorld(BASE_SETUP, ist("09:00"));
    await send(w, OWNER, "create task");
    await send(w, OWNER, "Glass cleaning at all branches due 17:00 weekly");
    expect((await send(w, OWNER, "mon and thu")).join(" ")).toMatch(/Glass cleaning/);
    await confirm(w);
    const d = (await defs(w))[0];
    expect(d).toMatchObject({ title: "Glass cleaning", kind: "weekly", branches: ["Baner", "Wakad"] });

    await send(w, OWNER, "add task Deep clean");
    expect(buttonsOf(lastTo(w, OWNER))).toContain("ans:Baner");
    await send(w, OWNER, { button: "ans:Baner", title: "Baner" });
    await send(w, OWNER, "7pm");
    await send(w, OWNER, { button: "ans:today", title: "Today only" });
    await confirm(w);
    expect((await defs(w)).find((x) => x.title === "Deep clean")).toMatchObject({ kind: "once", once_date: "2026-12-15", branches: ["Baner"] });
  });

  it("re-asks an unclear answer, allows cancel, and lets a new command take over", async () => {
    const w = await makeWorld(BASE_SETUP, ist("09:00"));
    await send(w, OWNER, "add task vehicle cleaning");
    expect((await send(w, OWNER, "Pune")).join(" ")).toMatch(/didn't catch that[\s\S]*Which branch/);
    expect((await send(w, OWNER, "cancel")).join(" ")).toMatch(/Cancelled/);
    expect((await send(w, OWNER, "Baner")).join(" ")).not.toMatch(/By what time/);

    await send(w, OWNER, "add task vehicle cleaning");
    const status = await send(w, OWNER, "status");
    expect(status.join(" ")).toMatch(/Current status/);
    expect(await defs(w)).toHaveLength(0);
  });
});

const WITH_TASK = {
  ...BASE_SETUP,
  tasks: [{ title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible"], branches: "all" as const, schedule: { kind: "daily" as const, due: ["10:00"] } }],
};

describe("everyday sentences end to end (no Claude)", () => {
  it("extends a deadline from a free-form sentence; typed 'yes' confirms and typed 'cancel' cancels", async () => {
    const w = await makeWorld(WITH_TASK, ist("09:00"));
    await runTick(w);
    const first = (await w.db.query(`select title from task_definitions order by title limit 1`)).rows[0].title as string;
    const out = await send(w, OWNER, `Can you give Baner 30 more minutes for ${first.toLowerCase()}?`);
    expect(out.join(" ")).toMatch(new RegExp(`Extend “${first}”.*Baner`));
    expect((await send(w, OWNER, "cancel")).join(" ")).toMatch(/Cancelled/i);
    // Nothing waiting any more: a second "cancel" is not read as cancelling a task.
    expect((await send(w, OWNER, "cancel")).join(" ")).not.toMatch(/Which branch/);

    await send(w, OWNER, `give Baner 30 more minutes for ${first.toLowerCase()}`);
    const before = (await w.db.query(`select o.due_at from occurrences o join branches b on b.id = o.branch_id where b.name = 'Baner' and o.title = $1 order by o.due_at limit 1`, [first])).rows[0].due_at as Date;
    await send(w, OWNER, "yes");
    const after = (await w.db.query(`select o.due_at from occurrences o join branches b on b.id = o.branch_id where b.name = 'Baner' and o.title = $1 order by o.due_at limit 1`, [first])).rows[0].due_at as Date;
    expect(after.getTime() - before.getTime()).toBe(30 * 60_000);
  });

  it("answers status, staff and branch questions asked normally", async () => {
    const w = await makeWorld(WITH_TASK, ist("09:00"));
    await runTick(w);
    expect((await send(w, OWNER, "How are things going?")).join(" ")).toMatch(/Current status/);
    expect((await send(w, OWNER, "What's left at Wakad?")).join(" ")).toMatch(/Wakad/);
    expect((await send(w, OWNER, "who works for me?")).join(" ")).toMatch(/Staff/);
  });
});
