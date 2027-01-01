import { describe, expect, it } from "vitest";
import { deadlineProblem, READY_TIMES } from "../src/lib/orderDeadline";

const s = { asDraft: false, isNew: true, wasDraft: false };

describe("ready day and hour", () => {
  it("both are needed for a new real order", () => {
    expect(deadlineProblem({}, s)).toContain("qaysi kuni");
    expect(deadlineProblem({ deadline: "2027-01-07" }, s)).toContain("soat nechada");
    expect(deadlineProblem({ deadline: "2027-01-07", deadline_time: "14:00" }, s)).toBeNull();
    expect(deadlineProblem({ deadline: "2027-01-01", deadline_time: "14:00", order_date: "2027-01-02" }, s)).toContain("oldin");
  });
  it("a draft and an older order may go without", () => {
    expect(deadlineProblem({}, { ...s, asDraft: true })).toBeNull();
    expect(deadlineProblem({}, { asDraft: false, isNew: false, wasDraft: false })).toBeNull();
    expect(deadlineProblem({}, { asDraft: false, isNew: false, wasDraft: true })).toBeTruthy();
  });
  it("offers 08:00 to 21:00 by half hours", () => {
    expect(READY_TIMES[0]).toBe("08:00");
    expect(READY_TIMES.at(-1)).toBe("21:00");
    expect(READY_TIMES).toContain("14:00");
  });
});
