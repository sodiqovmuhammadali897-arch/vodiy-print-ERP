import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { create, dueNow, pickNext, captionFromVideo } = require("../meta-webhook/portfolio.js");

const at = (hm: string, day = "2026-12-29") => Date.parse(`${day}T${hm}:00+05:00`);

function fakeDb(staff: Record<string, unknown>[], config: Record<string, unknown> = {}) {
  const store: Record<string, Map<string, any>> = { portfolio_queue: new Map(), crm_meta: new Map(), telegram_config: new Map([["main", config]]) };
  const snap = (id: string, d: any) => ({ id, exists: !!d, data: () => d });
  const col = (name: string): any => {
    if (name === "staff") return { where: () => ({ get: async () => ({ docs: staff.map((s, i) => snap(String(i), s)) }) }) };
    const m = store[name];
    return {
      get: async () => ({ docs: [...m.entries()].map(([id, d]) => snap(id, d)) }),
      doc: (id: string) => ({
        get: async () => snap(id, m.get(id)),
        set: async (patch: any, opt?: { merge?: boolean }) => void m.set(id, opt?.merge ? { ...m.get(id), ...patch } : patch),
      }),
    };
  };
  return { db: { collection: col }, store };
}

const owner = { role: "admin", telegram_chat_id: 7 };

describe("portfolio", () => {
  it("is due once a day from 17:30 Tashkent", () => {
    expect(dueNow(at("17:29"), undefined)).toBe(false);
    expect(dueNow(at("17:30"), undefined)).toBe(true);
    expect(dueNow(at("17:31"), "2026-12-29")).toBe(false);
    expect(dueNow(at("23:00"), undefined)).toBe(false);
  });

  it("asks the waiting video again before a new one", () => {
    const items = [{ id: "b", seq: 2, status: "queued" }, { id: "a", seq: 1, status: "posted" }, { id: "c", seq: 3, status: "asked" }];
    expect(pickNext(items).id).toBe("c");
    expect(pickNext(items.slice(0, 2)).id).toBe("b");
    expect(pickNext([])).toBeNull();
  });

  it("queues only videos captioned «portfolio»", () => {
    expect(captionFromVideo("portfolio Yangi vizitka")).toBe("Yangi vizitka");
    expect(captionFromVideo("#Portfolio: Paket")).toBe("Paket");
    expect(captionFromVideo("portfolio")).toBe("");
    expect(captionFromVideo("portfoliomiz haqida")).toBeNull();
    expect(captionFromVideo("Reklama videosi")).toBeNull();
  });

  it("posts to the channel only after the owner approves", async () => {
    const { db, store } = fakeDb([owner], { portfolio_channel: { chat_id: -100, title: "Portfolio" } });
    store.portfolio_queue.set("v1", { seq: 1, file_id: "F1", caption: "Vizitka", status: "queued" });
    const sent: { method: string; body: any }[] = [];
    const tg = async (method: string, body: any) => {
      sent.push({ method, body });
      return { ok: true, result: { video: { file_id: "F1" } } };
    };
    const p = create(db, { tg });
    await p.tick(at("17:30"));
    expect(sent.filter((s) => s.method === "sendVideo").map((s) => s.body.chat_id)).toEqual([7]);
    expect(store.portfolio_queue.get("v1").status).toBe("asked");

    await p.handleCallback({ id: "x", data: "pf:v1:ok", from: { id: 99 }, message: { chat: { id: 99 }, message_id: 1 } });
    expect(store.portfolio_queue.get("v1").status).toBe("asked");

    await p.handleCallback({ id: "y", data: "pf:v1:ok", from: { id: 7 }, message: { chat: { id: 7 }, message_id: 1 } });
    expect(sent.filter((s) => s.method === "sendVideo").map((s) => s.body.chat_id)).toEqual([7, -100]);
    expect(store.portfolio_queue.get("v1").status).toBe("posted");
  });
});
