import { describe, expect, it } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const R = require("../meta-webhook/callReview");

const now = Date.parse("2026-11-04T15:00:00+05:00");
const call = (id: string, ago: number, extra = {}) => ({ id, manager: "Ali", dir: "out", duration: 150, record: "https://x/r.aac", at: new Date(now - ago * 3600000).toISOString(), ...extra });

describe("AI ROP", () => {
  it("picks recent long recorded amoCRM calls, spread over managers", () => {
    const calls = [
      call("1", 1),
      call("2", 2),
      call("3", 3, { manager: "Vali" }),
      call("4", 4, { duration: 40 }), // too short
      call("5", 5, { record: "" }), // no recording
      call("6", 24 * 9), // too old
      call("7", 6, { manager: "" }), // no manager
    ];
    const picked = R.pickCalls({ calls, reviewed: new Set(["2x"]), n: 3, now });
    expect(picked.map((c: { id: string }) => c.id)).toEqual(["1", "3", "2"]); // Ali, Vali, then Ali again
    expect(R.pickCalls({ calls, reviewed: new Set(["1", "2", "3"]), n: 5, now }).map((c: { id: string }) => c.id)).toEqual(["7"]);
  });

  it("asks Claude for every step", () => {
    expect(R.REVIEW_TOOL.input_schema.properties.steps.items.properties.key.enum).toEqual(R.STEPS.map((s: { key: string }) => s.key));
    expect(R.SYSTEM).toContain("Kontakt");
  });
});

describe("AI ROP — ERP calls", () => {
  const rows = [
    { id: "a", answered: true, recording_url: "u", answer_time: "2026-12-22T05:00:00Z", end_time: "2026-12-22T05:02:00Z", duration_seconds: 140, staff_email: "M@vp.uz", direction: "out", created_at: "2026-12-22T05:02:00Z" },
    { id: "b", answered: false, recording_url: "u" },
    { id: "c", answered: true, contact: { id: "x" }, recording_url: "u", duration_seconds: 300 },
  ];
  it("answered, no contacts; talk time is answer → end", () => {
    const out = R.erpCalls(rows, new Map([["m@vp.uz", "Nuriddin"]]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "a", duration: 120, manager: "Nuriddin", record: "u", dir: "out" });
  });
});

const rv = (o = {}) => ({
  sales_call: true, topic: "Paket narxi", score: 50, outcome: "aniq kelishuv yo'q", recoverable: true, recover_reason: "maket kutyapti", best: "Tez javob", missed: "Yopish yo'q", advice: "A",
  steps: [{ key: "kontakt", done: "ha", note: "" }, { key: "ehtiyoj", done: "yo'q", note: "" }],
  moments: [{ time: "0:08", kind: "yaxshi", title: "Salomlashish yaxshi", said: "", better: "", why: "" }],
  ...o,
});

describe("AI ROP — daily", () => {
  it("today's calls first, then older ones", () => {
    const calls = [call("t1", 1), call("y1", 26), call("y2", 27), call("old", 24 * 6)];
    const r = R.pickDay({ calls, reviewed: new Set(), n: 3, now });
    expect(r.picked.map((c: { id: string }) => c.id)).toEqual(["t1", "y1", "y2"]);
    expect(r.today).toBe(1);
  });
  it("blanks phone numbers, keeps prices", () => {
    expect(R.scrub({ a: "raqami +998 90 123 45 67", b: ["901234567 ga yozing"], c: "1 800 000 so'm, 90 000 000" })).toEqual({ a: "raqami …", b: ["… ga yozing"], c: "1 800 000 so'm, 90 000 000" });
  });
  it("drills the habit missed most", () => {
    const at = new Date(now).toISOString();
    const d = R.drillFor([{ at, review: rv() }], now);
    expect(d).toMatchObject({ key: "ehtiyoj", done: 0, of: 1, text: R.DRILLS.ehtiyoj });
  });
  it("sums the day up without names or phones", () => {
    const at = new Date(now).toISOString();
    const reviews = [
      { at, manager: "Nuriddin", staff_email: "n@x", lead_number: "LID-12", review: rv(), phone: "+998901234567" },
      { at, manager: "Ali", staff_email: "a@x", lead_number: "LID-13", review: rv({ score: 70, recoverable: false }) },
    ];
    const text = R.summaryText({ reviews, all: reviews, prevAvg: 46, fromToday: 1, failed: 1, now });
    expect(text).toContain("bugun, 2 ta qo'ng'iroq");
    expect(text).toContain("(bugungisi 1 ta");
    expect(text).toContain("O'rtacha: 60/100 (oldingi 46 → +14)");
    expect(text).toContain("ehtiyoj (spin) yo'q — 2 tadan 2 tasida");
    expect(text).toContain("• LID-12 (Nuriddin) — maket kutyapti");
    expect(text).not.toContain("LID-13 (");
    expect(text).toContain("Eng yaxshi: Ali, 70/100 — 0:08 Salomlashish yaxshi");
    expect(text).toContain("Mashq (Nuriddin)");
    expect(text).toContain("tahlil qilib bo'lmadi");
    expect(text).not.toContain("998901234567");
  });
});
