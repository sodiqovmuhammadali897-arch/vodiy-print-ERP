import { describe, expect, it } from "vitest";
import { inPeriod, ropSummary, type CallReview } from "../src/lib/aiRop";

const now = Date.parse("2026-12-22T12:00:00+05:00");
const r = (id: string, at: string, o: Partial<CallReview["review"]> = {}, manager = "Nur"): CallReview => ({ id, at, manager, review: { sales_call: true, score: 60, outcome: "aniq kelishuv yo'q", steps: [], ...o } });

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
