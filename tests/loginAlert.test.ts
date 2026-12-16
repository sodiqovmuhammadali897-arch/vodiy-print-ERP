import { describe, expect, it } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const L = require("../meta-webhook/loginAlert.js");

const fakeDb = (staff: Array<Record<string, unknown>>) => ({
  collection: () => ({ get: async () => ({ docs: staff.map((s) => ({ id: s.id, data: () => s })) }) }),
});

describe("loginAlert", () => {
  it("knows Firebase's sign-in errors, ignores others", () => {
    expect(L.reasonText("auth/invalid-credential")).toContain("parol");
    expect(L.reasonText("auth/network-request-failed")).toBeNull();
  });
  it("sends on the 1st, 3rd, 10th, 25th, then every 50th try", () => {
    const sent = Array.from({ length: 120 }, (_, i) => i + 1).filter(L.shouldSend);
    expect(sent).toEqual([1, 3, 10, 25, 50, 100]);
  });
  it("names browser and system", () => {
    expect(L.uaText("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("Chrome · Windows");
    expect(L.uaText("Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36")).toBe("Chrome · Android");
  });
  it("tells the admins whose e-mail was typed", async () => {
    const msgs: Array<{ chat_id: number; text: string }> = [];
    const telegram = async (_m: string, p: { chat_id: number; text: string }) => { msgs.push(p); };
    const db = fakeDb([
      { id: "owner@x.uz", full_name: "Owner", role: "admin", telegram_chat_id: "11" },
      { id: "nur@x.uz", full_name: "Nuriddin", role: "staff", telegram_chat_id: "22" },
      { id: "boss@x.uz", full_name: "Admin manager", role: "admin", report_manager_id: "m1", telegram_chat_id: "33" },
    ]);
    const a = L.create(db, { telegram });
    const now = Date.parse("2026-12-16T09:05:00Z");
    expect(await a.report({ email: "Nur@x.uz", code: "auth/invalid-credential", ip: "1.2.3.4", ua: "Chrome/1 Windows", now })).toBe("sent");
    expect(msgs).toHaveLength(1);
    expect(msgs[0].chat_id).toBe(11);
    expect(msgs[0].text).toContain("nur@x.uz — Nuriddin (xodim)");
    expect(msgs[0].text).toContain("1-urinish");
    expect(msgs[0].text).toContain("14:05");
    expect(await a.report({ email: "nur@x.uz", code: "auth/invalid-credential", ip: "1.2.3.4", now })).toBe("counted");
    expect(await a.report({ email: "x@y.z", code: "auth/invalid-credential", ip: "1.2.3.4", now })).toBe("sent");
    expect(msgs[1].text).toContain("xodim emas");
    expect(msgs[1].text).toContain("3-urinish");
    expect(await a.report({ email: "x@y.z", code: "auth/network-request-failed", ip: "9.9.9.9", now })).toBe("ignored");
  });
  it("stops after the day's cap with one note", async () => {
    const msgs: string[] = [];
    const a = L.create(fakeDb([{ id: "o@x.uz", role: "admin", telegram_chat_id: "1" }]), { telegram: async (_m: string, p: { text: string }) => { msgs.push(p.text); } });
    const now = Date.parse("2026-12-16T09:05:00Z");
    for (let i = 0; i < L.DAY_CAP + 5; i++) await a.report({ email: "a@b.c", code: "auth/invalid-credential", ip: `10.0.0.${i}`, now });
    expect(msgs).toHaveLength(L.DAY_CAP + 1);
    expect(msgs[msgs.length - 1]).toContain("to'xtatildi");
  });
});
