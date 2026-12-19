import { describe, expect, it } from "vitest";
import { breakSlots, hhmm, moveSettings, moveState, type DaySchedule } from "../src/lib/moveBreak";

const sch: DaySchedule = { workStart: "09:00", workEnd: "19:00", breakStart: "12:00", breakEnd: "13:00", offDays: [0] };
const s = moveSettings({ enabled: true, emails: ["M@vp.uz"] });
// 2026-12-21 is a Monday. Tashkent = UTC+5.
const at = (t: string, day = "2026-12-21") => Date.parse(`${day}T${t}+05:00`);

describe("moveBreak", () => {
  it("places breaks at :55 inside working hours, not at lunch or before going home", () => {
    expect(breakSlots(s, sch).map(hhmm)).toEqual(["09:55", "10:55", "11:55", "13:55", "14:55", "15:55", "16:55", "17:55"]);
    expect(breakSlots(s, { ...sch, workEnd: "18:00", breakStart: "13:00", breakEnd: "14:00" }).map(hhmm)).toEqual([
      "09:55", "10:55", "11:55", "12:55", "14:55", "15:55", "16:55",
    ]);
  });
  it("covers the screen for 5 minutes and warns a minute before", () => {
    expect(moveState(at("09:53:59"), s, sch, new Set(), "m@vp.uz").phase).toBe("off");
    const w = moveState(at("09:54:30"), s, sch, new Set(), "m@vp.uz");
    expect([w.phase, w.secondsLeft, w.next]).toEqual(["warn", 30, "09:55"]);
    const b = moveState(at("09:57:00"), s, sch, new Set(), "m@vp.uz");
    expect([b.phase, b.secondsLeft, b.ends, b.next]).toEqual(["break", 180, "10:00", "10:55"]);
    expect(moveState(at("10:00:00"), s, sch, new Set(), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("12:56:00"), s, sch, new Set(), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("17:56:00"), s, sch, new Set(), "m@vp.uz").next).toBeNull();
  });
  it("skips people not ticked, Sundays, holidays and when off", () => {
    expect(moveState(at("09:57:00"), s, sch, new Set(), "x@vp.uz").phase).toBe("off");
    expect(moveState(at("09:57:00", "2026-12-20"), s, sch, new Set(), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("09:57:00"), s, sch, new Set(["2026-12-21"]), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("09:57:00"), { ...s, enabled: false }, sch, new Set(), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("09:57:00"), s, null, new Set(), "m@vp.uz").phase).toBe("off");
  });
  it("cleans settings", () => {
    expect(moveSettings({ minute: 99, duration: 0, emails: [" A@B.uz ", ""] } as never)).toEqual({ enabled: false, minute: 55, duration: 5, emails: ["a@b.uz"] });
  });
});
