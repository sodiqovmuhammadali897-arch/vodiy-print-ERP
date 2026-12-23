import { describe, expect, it } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { create } = require("../meta-webhook/callRop.js");

function fakeDb(data: Record<string, Record<string, any>>) {
  const col = (name: string) => {
    data[name] = data[name] || {};
    const snap = () => {
      const docs = Object.entries(data[name]).map(([id, v]) => ({ id, data: () => v }));
      return { size: docs.length, docs };
    };
    return {
      doc: (id: string) => ({
        get: async () => ({ exists: id in data[name], data: () => JSON.parse(JSON.stringify(data[name][id])) }),
        set: async (v: any) => void (data[name][id] = JSON.parse(JSON.stringify(v))),
      }),
      where: () => ({ get: async () => snap() }),
      get: async () => snap(),
    };
  };
  return { collection: col };
}

const at = (hm: string) => Date.parse(`2026-12-23T${hm}:00+05:00`);
const call = (id: string, hm: string) => ({ answered: true, recording_url: "u", answer_time: new Date(at(hm)).toISOString(), end_time: new Date(at(hm) + 150e3).toISOString(), created_at: new Date(at(hm)).toISOString(), staff_email: "n@x", direction: "out", lead_id: "L1" });

describe("AI ROP daily run", () => {
  it("reviews at 19:30, retries once, sends the summary at 20:00 once", async () => {
    const data: any = {
      calls: { a: call("a", "10:00"), b: call("b", "11:00") },
      staff: { "n@x": { full_name: "Nuriddin", role: "user" }, "boss@x": { role: "admin", telegram_chat_id: "1" } },
      leads: { L1: { lead_number: "LID-7", source: "Instagram" } },
    };
    let clockNow = at("19:00");
    const sent: any[] = [];
    let bTries = 0;
    const agent = create(fakeDb(data), {
      clock: () => clockNow,
      log: () => {},
      telegram: async (_m: string, p: any) => void sent.push(p),
      transcriber: async () => ({ text: "[0:01] Menejer: salom", model: "g" }),
      reviewer: async (c: any) => {
        if (c.id === "b") {
          bTries++;
          if (bTries === 1) throw new Error("band");
        }
        return { review: { sales_call: true, score: 40, steps: [], moments: [], recoverable: false, outcome: "rad etdi", best: "x", topic: "t" }, usage: {} };
      },
    });
    expect(await agent.tick()).toBeNull(); // too early
    clockNow = at("19:31");
    await agent.tick();
    expect(Object.keys(data.call_reviews).sort()).toEqual(["a", "b"]);
    expect(data.call_reviews.a).toMatchObject({ lead_number: "LID-7", lead_source: "Instagram", manager: "Nuriddin" });
    expect(bTries).toBe(2);
    expect(sent).toHaveLength(0);
    clockNow = at("20:01");
    await agent.tick();
    await agent.tick();
    expect(sent).toHaveLength(1);
    expect(sent[0].chat_id).toBe("1");
    expect(sent[0].text).toContain("bugun, 2 ta qo'ng'iroq");
    expect(data.crm_meta.ai_rop).toMatchObject({ day: "2026-12-23", last_avg: 40 });
  });
});
