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
    expect(moveSettings({ minute: 99, duration: 0, emails: [" A@B.uz ", ""] } as never)).toEqual({ enabled: false, minute: 55, duration: 5, emails: ["a@b.uz"], hours: [] });
  });
});

describe("moveBreak — any length, ends on the hour", () => {
  it("3 minutes → 10:57–11:00", () => {
    const t = moveSettings({ enabled: true, duration: 3, minute: 55, emails: ["m@vp.uz"] } as never);
    expect(t.minute).toBe(57);
    expect(breakSlots(t, sch).map(hhmm)[1]).toBe("10:57");
    const b = moveState(Date.parse("2026-12-21T10:58:00+05:00"), t, sch, new Set(), "m@vp.uz");
    expect([b.phase, b.secondsLeft, b.ends]).toEqual(["break", 120, "11:00"]);
    expect(moveState(Date.parse("2026-12-21T10:56:30+05:00"), t, sch, new Set(), "m@vp.uz").phase).toBe("warn");
  });
  it("30 minutes still keeps lunch free", () => {
    const t = moveSettings({ enabled: true, duration: 30, emails: [] });
    expect(breakSlots(t, sch).map(hhmm)).toEqual(["09:30", "10:30", "11:30", "13:30", "14:30", "15:30", "16:30", "17:30"]);
  });
});

describe("moveBreak — hours picked by the owner", () => {
  const sch: DaySchedule = { workStart: "09:00", workEnd: "18:00", breakStart: "12:00", breakEnd: "13:00", offDays: [0] };
  const s = moveSettings({ enabled: true, duration: 3, emails: ["m@vp.uz"], hours: [16, 11, 13, 18, 19, 11, 99] } as never);
  it("keeps clean, sorted hours", () => {
    expect(s.hours).toEqual([11, 13, 16, 18, 19]);
  });
  it("only the picked hours, inside work time, never on lunch", () => {
    // 12:57–13:00 is lunch, 18:57–19:00 is after 18:00; 17:57–18:00 is allowed when picked
    expect(breakSlots(s, sch).map(hhmm)).toEqual(["10:57", "15:57", "17:57"]);
  });
  it("no 17:57 unless picked", () => {
    const t = moveSettings({ enabled: true, duration: 3, emails: ["m@vp.uz"], hours: [11, 15, 17] } as never);
    expect(breakSlots(t, sch).map(hhmm)).toEqual(["10:57", "14:57", "16:57"]);
    const at = (hms: string) => Date.parse(`2026-12-22T${hms}+05:00`);
    expect(moveState(at("17:57:30"), t, sch, new Set(), "m@vp.uz").phase).toBe("off");
    expect(moveState(at("16:57:30"), t, sch, new Set(), "m@vp.uz").phase).toBe("break");
  });
  it("a break must start after work starts", () => {
    const t = moveSettings({ enabled: true, duration: 5, emails: [], hours: [10, 11] } as never);
    expect(breakSlots(t, { ...sch, workStart: "10:00" }).map(hhmm)).toEqual(["10:55"]);
  });
});
