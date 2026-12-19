import { describe, expect, it } from "vitest";
import { ruleParse } from "@/bot/ruleParser";

const today = "2026-12-19";
const known = { branches: ["Baner", "Wakad"], tasks: ["Floor cleaning", "Entrance cleaning", "Demo floor check", "Glass doors"] };
const owner = (text: string) => ruleParse({ text, today, role: "owner", ...known });
const employee = (text: string) => ruleParse({ text, today, role: "employee" });

describe("everyday language without Claude (owner)", () => {
  it.each([
    ["How are things going?", "show_status"],
    ["can you please show me the status", "show_status"],
    ["what's pending", "show_status"],
    ["kya chal raha hai", "show_status"],
    ["Send me today's report please", "show_report"],
    ["how did we do today", "show_report"],
    ["who works for me?", "list_staff"],
    ["show my team", "list_staff"],
    ["which showrooms do I have", "list_branches"],
    ["what tasks have we set up?", "list_tasks"],
    ["which tasks were missed this week?", "query_missed"],
    ["what can you do?", "help"],
    ["Good morning", "greeting"],
  ])("%s → %s", (text, intent) => {
    expect(owner(text).intent).toBe(intent);
  });

  it("reads a branch question as that branch's checklist", () => {
    for (const text of ["What's left at Baner?", "is everything done at Wakad", "how is baner doing"]) {
      const x = owner(text);
      expect(x.intent, text).toBe("show_checklist");
      expect(x.branch_names.length, text).toBe(1);
    }
  });

  it("understands deadline extensions in any word order", () => {
    let x = owner("Can you give Baner 30 more minutes for floor cleaning?");
    expect(x).toMatchObject({ intent: "extend_deadline", task_title: "Floor cleaning", branch_names: ["Baner"], minutes: 30 });
    x = owner("floor cleaning at wakad needs an hour more time");
    expect(x).toMatchObject({ intent: "extend_deadline", task_title: "Floor cleaning", branch_names: ["Wakad"], minutes: 60 });
    x = owner("push entrance cleaning at Wakad to 6 pm");
    expect(x).toMatchObject({ intent: "extend_deadline", task_title: "Entrance cleaning", branch_names: ["Wakad"], due_times: ["18:00"] });
    x = owner("give everyone half an hour extra");
    expect(x).toMatchObject({ intent: "extend_deadline", minutes: 30, all_branches: true });
  });

  it("understands photo and who-did-it questions with dates", () => {
    expect(owner("Show me yesterday's floor cleaning photo at Baner")).toMatchObject({ intent: "view_evidence", task_title: "Floor cleaning", branch_names: ["Baner"], date: "2026-12-18" });
    expect(owner("can I see the entrance pic for wakad")).toMatchObject({ intent: "view_evidence", task_title: "Entrance cleaning", branch_names: ["Wakad"], date: today });
    expect(owner("Who cleaned the entrance at Wakad?")).toMatchObject({ intent: "query_submitter", task_title: "Entrance cleaning", branch_names: ["Wakad"] });
    expect(owner("who did floor cleaning at baner yesterday")).toMatchObject({ intent: "query_submitter", date: "2026-12-18" });
  });

  it("understands reminders, redo and skip", () => {
    expect(owner("Send a reminder to the Baner team")).toMatchObject({ intent: "remind_staff", branch_names: ["Baner"] });
    expect(owner("remind everyone")).toMatchObject({ intent: "remind_staff", all_branches: true });
    expect(owner("please remind them").intent).toBe("remind_staff"); // branch is asked next
    expect(owner("Floor cleaning at Baner wasn't done properly because there are stains")).toMatchObject({ intent: "reopen_task", task_title: "Floor cleaning", branch_names: ["Baner"], reason: "there are stains" });
    expect(owner("ask them to redo the entrance at Wakad")).toMatchObject({ intent: "reopen_task", task_title: "Entrance cleaning" });
    expect(owner("Skip floor cleaning at Wakad today")).toMatchObject({ intent: "cancel_task", task_title: "Floor cleaning", branch_names: ["Wakad"], date: today });
  });

  it("understands staff and task changes", () => {
    expect(owner("Add Neha 98000 00005 to Baner as cleaner")).toMatchObject({ intent: "invite_employee", person_name: "Neha", phone: "9800000005", branch_names: ["Baner"], responsibility: "cleaner" });
    expect(owner("please hire Sunil 9800000006 for wakad")).toMatchObject({ intent: "invite_employee", person_name: "Sunil", branch_names: ["Wakad"] });
    expect(owner("Move Ravi to Wakad")).toMatchObject({ intent: "transfer_employee", person_name: "Ravi", target_branch_name: "Wakad" });
    expect(owner("Asha has left")).toMatchObject({ intent: "deactivate_employee", person_name: "Asha" });
    expect(owner("put glass doors on hold")).toMatchObject({ intent: "pause_task", task_title: "Glass doors" });
    expect(owner("resume the glass doors task")).toMatchObject({ intent: "resume_task", task_title: "Glass doors" });
    expect(owner("we don't need glass doors anymore")).toMatchObject({ intent: "remove_task", task_title: "Glass doors" });
    expect(owner("We opened a new showroom in Kharadi")).toMatchObject({ intent: "add_branch", branch_names: ["Kharadi"] });
  });

  it("understands everyday task creation", () => {
    const x = owner("Can you create a task for glass cleaning at Baner every day at 11am?");
    expect(x).toMatchObject({ intent: "add_task", task_title: "glass cleaning", branch_names: ["Baner"], schedule_kind: "daily", due_times: ["11:00"] });
    const y = owner("add a new task Mirror wipe at all branches every monday and thursday at 10");
    expect(y).toMatchObject({ intent: "add_task", task_title: "Mirror wipe", all_branches: true, schedule_kind: "weekly", weekdays: [1, 4], due_times: ["10:00"] });
  });

  it("still parses the exact commands, and leaves nonsense as unknown", () => {
    expect(owner("extend Floor cleaning at Baner by 30")).toMatchObject({ intent: "extend_deadline", minutes: 30 });
    expect(owner("status").intent).toBe("show_status");
    expect(owner("the weather is nice").intent).toBe("unknown");
  });
});

describe("everyday language without Claude (employee)", () => {
  it.each([
    ["what do I need to do today?", "show_checklist"],
    ["aaj kya kaam hai", "show_checklist"],
    ["any work pending?", "show_checklist"],
    ["show my tasks please", "show_checklist"],
    ["I have cleaned the floor", "claim_done"],
    ["start floor cleaning", "claim_done"],
    ["send me the report", "show_report"],
  ])("%s → %s", (text, intent) => {
    expect(employee(text).intent).toBe(intent);
  });
  it("picks the task named in 'start …'", () => {
    expect(employee("start the entrance cleaning").task_title).toBe("entrance cleaning");
  });
});
