import { describe, expect, it } from "vitest";
import { DRILLS, drillFor, inPeriod, momentSeconds, recoverable, ropSummary, taskSlot, type CallReview } from "../src/lib/aiRop";

const now = Date.parse("2026-12-22T12:00:00+05:00");
const r = (id: string, at: string, o: Partial<CallReview["review"]> = {}, manager = "Nur"): CallReview => ({ id, at, manager, review: { sales_call: true, score: 60, outcome: "aniq kelishuv yo'q", steps: [], ...o } });

describe("AI ROP — moments, tasks, drill", () => {
  it("reads the moment's time within the call", () => {
    expect(momentSeconds("1:05", 250)).toBe(65);
    expect(momentSeconds("[0:08]")).toBe(8);
    expect(momentSeconds("9:00", 120)).toBe(119);
    expect(momentSeconds("")).toBe(0);
  });
  it("sets the next step's task time", () => {
    const at = (h: string) => Date.parse(`2026-12-23T${h}:00+05:00`);
    expect(taskSlot("bugun", at("10:30"))).toEqual({ date: "2026-12-23", time: "12:30" });
    expect(taskSlot("bugun", at("07:00"))).toEqual({ date: "2026-12-23", time: "09:00" });
    expect(taskSlot("bugun", at("17:00"))).toEqual({ date: "2026-12-24", time: "10:00" });
    expect(taskSlot("ertaga", at("10:00"))).toEqual({ date: "2026-12-24", time: "10:00" });
    expect(taskSlot("shu hafta", at("10:00"))).toEqual({ date: "2026-12-25", time: "10:00" });
  });
  it("drills the step missed most, same text as the server", async () => {
    const at = "2026-12-23T11:00:00+05:00";
    const rows: CallReview[] = [{ id: "a", at, review: { sales_call: true, recoverable: true, steps: [{ key: "ehtiyoj", done: "yo'q" }] } }];
    expect(drillFor(rows, Date.parse(at))).toEqual({ key: "ehtiyoj", text: DRILLS.ehtiyoj, done: 0, of: 1 });
    expect(recoverable(rows)).toHaveLength(1);
    const { createRequire } = await import("module");
    expect(createRequire(import.meta.url)("../meta-webhook/callReview.js").DRILLS).toEqual(DRILLS);
  });
});

describe("AI ROP page", () => {
  const rows = [
    r("a", "2026-12-22T09:00:00+05:00", { score: 80, outcome: "keyingi qadam kelishildi", steps: [{ key: "yopish", done: "yo'q" }], advice: "A" }),
    r("b", "2026-12-18T09:00:00+05:00", { score: 40, steps: [{ key: "yopish", done: "yo'q" }], advice: "B" }, "Muh"),
    r("c", "2026-12-01T09:00:00+05:00"),
    r("d", "2026-12-22T10:00:00+05:00", { sales_call: false }),
  ];
  it("periods by the call's day", () => {
    expect(inPeriod(rows, "today", now).map((x) => x.id)).toEqual(["a", "d"]);
    expect(inPeriod(rows, "week", now).map((x) => x.id)).toEqual(["a", "b", "d"]);
    expect(inPeriod(rows, "month", now)).toHaveLength(4);
  });
  it("sums sales calls only", () => {
    const s = ropSummary(inPeriod(rows, "week", now));
    expect(s).toMatchObject({ calls: 2, skipped: 1, score: 60, next: 1, none: 1, tip: "A" });
    expect(s.weak[0]).toMatchObject({ key: "yopish", n: 2, share: 100 });
    expect(s.managers.map((m) => m.name)).toEqual(["Nur", "Muh"]);
  });
});
