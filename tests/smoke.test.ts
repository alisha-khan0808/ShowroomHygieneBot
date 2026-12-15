import { describe, expect, it } from "vitest";
import { addEmployee, BASE_SETUP, ist, makeWorld, OWNER, send } from "./harness";

describe("smoke", () => {
  it("seeds, generates occurrences and serves a checklist", async () => {
    const w = await makeWorld({
      ...BASE_SETUP,
      tasks: [{ title: "Floor cleaning", area: "showroom floor", criteria: ["floor visible"], branches: "all", schedule: { kind: "daily", due: ["10:00"] } }],
    });
    const n = await w.db.query(`select count(*)::int n from occurrences`);
    expect(n.rows[0].n).toBe(4); // 2 branches x today + tomorrow
    const d = await w.db.query(`select service_date from occurrences order by service_date limit 1`);
    expect(d.rows[0].service_date).toBe("2026-12-15");
    const w2 = await makeWorld();
    expect((await w2.db.query(`select count(*)::int n from occurrences`)).rows[0].n).toBe(0);
    await addEmployee(w, "Ravi", "919800000001", "Baner");
    w.clock.set(ist("08:05"));
    const texts = await send(w, "919800000001", "checklist");
    expect(texts.join("\n")).toContain("Floor cleaning");
    const owner = await send(w, OWNER, "status");
    expect(owner.join("\n")).toContain("0 of 2 tasks completed");
  });
});
