import { describe, expect, it } from "vitest";
import { createRequire } from "module";
import { takePatch as takeApp, workDue as dueApp } from "../src/lib/firstTask";

const require = createRequire(import.meta.url);
const FT = require("../meta-webhook/firstTask.js");
const at = (s: string) => Date.parse(`${s}:00+05:00`);

describe("first task — working hours", () => {
  it("a lead at night gets its call at 09:15 the next work day", () => {
    expect(FT.workDue(15, at("2026-12-09T19:15"))).toMatchObject({ due_date: "2026-12-10", due_time: "09:15" });
    expect(FT.workDue(15, at("2026-12-10T06:30"))).toMatchObject({ due_date: "2026-12-10", due_time: "09:15" });
    // Saturday evening → Monday (Sunday off)
    expect(FT.workDue(15, at("2026-12-12T20:00"))).toMatchObject({ due_date: "2026-12-14", due_time: "09:15" });
    // a holiday is skipped
    expect(FT.workDue(15, at("2026-12-09T22:00"), new Set(["2026-12-10"]))).toMatchObject({ due_date: "2026-12-11", due_time: "09:15" });
  });
  it("in working hours it is now + 15 min; past 19:00 it moves to the morning", () => {
    expect(FT.workDue(15, at("2026-12-10T10:05"))).toMatchObject({ due_date: "2026-12-10", due_time: "10:20" });
    expect(FT.workDue(15, at("2026-12-10T18:50"))).toMatchObject({ due_date: "2026-12-11", due_time: "09:15" });
    expect(FT.workDue(24 * 60, at("2026-12-12T15:00"))).toMatchObject({ due_date: "2026-12-14", due_time: "09:15" });
  });
});

describe("first task — taking it (LID-1140)", () => {
  const task = { status: "open", due_date: "2026-12-09", due_time: "19:30", missed: "2026-12" };
  it("«Qabul qildim» at 11:45 gives it 12:45 (1 hour) and clears the late marks", () => {
    const p = FT.takePatch(task, at("2026-12-11T11:45"));
    expect(p).toMatchObject({ due_date: "2026-12-11", due_time: "12:45", missed: null, late_alerted: null });
  });
  it("LID-1850: taken 14:49, done 15:05 — on time now (due 15:49)", () => {
    expect(FT.takePatch({ status: "open", due_date: "2026-12-22", due_time: "09:15" }, at("2026-12-22T14:49"))).toMatchObject({ due_time: "15:49" });
  });
  it("taken at 18:30 → 10:00 next work day", () => {
    expect(FT.takePatch(task, at("2026-12-11T18:30"))).toMatchObject({ due_date: "2026-12-12", due_time: "10:00" });
  });
  it("a later time stays; a done task is untouched", () => {
    expect(FT.takePatch({ status: "open", due_date: "2026-12-12", due_time: "10:00" }, at("2026-12-11T11:45"))).toEqual({});
    expect(FT.takePatch({ ...task, status: "done" }, at("2026-12-11T11:45"))).toEqual({});
  });
  it("taken at night → 10:00 next work day (an hour from 09:00)", () => {
    expect(FT.takePatch(task, at("2026-12-09T23:00"))).toMatchObject({ due_date: "2026-12-10", due_time: "10:00" });
  });
  it("the app copy gives the same", () => {
    const now = at("2026-12-11T11:45");
    expect(takeApp(task as never, now)).toMatchObject({ due_date: "2026-12-11", due_time: "12:45" });
    expect(dueApp(15, at("2026-12-09T19:15"))).toMatchObject({ due_date: "2026-12-10", due_time: "09:15" });
  });
});

describe("first task — a call attempt closes it (2026-12-22)", () => {
  const first = (o = {}) => ({ id: "t", status: "open", note: FT.FIRST_NOTE, assigned_to_email: "Nur@vp.uz", ...o });
  it("only the caller's open first task", () => {
    const tasks = [first(), first({ id: "x", assigned_to_email: "b@vp.uz" }), first({ id: "d", status: "done" }), first({ id: "c", cancelled: true }), { id: "o", status: "open", note: "Boshqa", assigned_to_email: "nur@vp.uz" }];
    expect(FT.firstTasksDoneByCall(tasks, "nur@vp.uz").map((t: { id: string }) => t.id)).toEqual(["t"]);
  });
  it("no caller, nothing", () => {
    expect(FT.firstTasksDoneByCall([first()], "")).toEqual([]);
  });
});

describe("unclaimed leads", () => {
  const since = "2026-12-11T00:00:00.000Z";
  const lead = (id: string, created: string, o = {}) => ({ id, status: "new", assigned_to_email: "", created_at: new Date(at(created)).toISOString(), lead_number: "LID-" + id, source: "Instagram", ...o });
  it("30 working minutes without a taker → alert once", () => {
    const now = at("2026-12-11T10:40");
    const leads = [lead("1", "2026-12-11T10:05"), lead("2", "2026-12-11T10:20"), lead("3", "2026-12-11T10:00", { assigned_to_email: "a@x" }), lead("4", "2026-12-11T09:00", { unclaimed_alerted: "x" })];
    expect(FT.unclaimedDue(leads, now, null, since).map((l: { id: string }) => l.id)).toEqual(["1"]);
  });
  it("a night lead counts from 09:00", () => {
    const leads = [lead("5", "2026-12-11T06:30")];
    expect(FT.unclaimedDue(leads, at("2026-12-11T09:20"), null, since)).toHaveLength(0);
    expect(FT.unclaimedDue(leads, at("2026-12-11T09:31"), null, since)).toHaveLength(1);
  });
  it("text has no customer name", () => {
    expect(FT.unclaimedText(lead("9", "2026-12-11T10:05", { full_name: "Ali" }))).toContain("LID-9 · Instagram · 10:05 da keldi");
    expect(FT.unclaimedText(lead("9", "2026-12-11T10:05", { full_name: "Ali" }))).not.toContain("Ali");
  });
});
