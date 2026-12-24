import { describe, expect, it } from "vitest";
import { createRequire } from "module";
import { reorderCounts, reorderFilter, stateChip, type ReorderRow } from "../src/lib/reorder";
const require = createRequire(import.meta.url);
const RO = require("../meta-webhook/reorder.js");
const R = require("../meta-webhook/recall.js");

const today = "2026-12-24";
const order = (id: string, customer: string, day: string, total = 1e6, manager = "Nuriddin", status = "closed") => ({ id, customer_id: customer, order_date: day, total_amount: total, manager_name: manager, status });
const orders = [
  order("a1", "A", "2026-10-05"), order("a2", "A", "2026-11-14"), order("a3", "A", "2026-11-16"), // every ~40 days
  order("b1", "B", "2026-11-09"), // once: 45 days → due today
  order("c1", "C", "2026-12-20"), // just bought
  order("d1", "D", "2026-04-01"), // long ago
  order("e1", "E", "2026-10-01", 1e6, "Nuriddin", "production"), // still open
];
const customers = ["A", "B", "C", "D", "E"].map((id) => ({ id, first_name: `Mijoz ${id}`, phone: "+998900000000" }));
const lines = [{ order_id: "a3", product_name: "Paket 14 (30x40)", quantity: 1000, total: 8e6 }];

describe("reorder rhythm", () => {
  it("takes orders within a week as one buy; median gap", () => {
    expect(RO.purchases(["2026-11-14", "2026-10-05", "2026-11-16"])).toEqual(["2026-10-05", "2026-11-14"]);
    expect(RO.rhythm(["2026-10-05", "2026-11-14", "2026-11-16"])).toEqual({ gap: 40, own: true, count: 2 });
    expect(RO.rhythm(["2026-11-09"], 45)).toEqual({ gap: 45, own: false, count: 1 });
    expect(RO.rhythm(["2026-01-01", "2026-01-09"]).gap).toBe(14);
  });
  it("the bot gives due customers before the oldest ones", () => {
    const stats = R.customerStats(orders, lines);
    const { plan } = R.planDay({ customers, stats, calls: [], managerIds: ["m1"], today, perDay: 5 });
    expect(plan.m1.map((x: any) => [x.customer_id, x.why])).toEqual([["B", "reorder"], ["A", "reorder"], ["D", "old"]]);
  });
  it("«Endi olmaydi» never comes back", () => {
    const stats = R.customerStats(orders, lines);
    const calls = [{ customer_id: "B", day: "2026-01-01", status: "done", result: "no", reason: "never" }];
    const { plan } = R.planDay({ customers, stats, calls, managerIds: ["m1"], today, perDay: 5 });
    expect(plan.m1.map((x: any) => x.customer_id)).not.toContain("B");
  });
  it("writes the card with what they buy and a line to say", () => {
    const stats = R.customerStats(orders, lines);
    const text = R.reorderText(customers[0], stats.get("A"), 1, 20, today);
    expect(text).toContain("🔁 Qayta buyurtma vaqti · 1/20");
    expect(text).toContain("1 000 ta Paket 14");
    expect(text).not.toContain("30x40");
    expect(text).toMatch(/Odatda har ~40 kunda oladi — 38 kun o'tdi/);
  });
  it("lists due, soon and later rows per seller, open orders left out", () => {
    const stats = R.customerStats(orders, lines);
    const calls = [{ customer_id: "B", day: "2026-12-20", status: "done", result: "later", next_day: "2027-01-05" }];
    const rows = RO.buildRows({ customers, stats, calls, sellers: [{ email: "n@x", name: "Nuriddin" }], today });
    expect(rows.map((r: any) => [r.id, r.state, r.seller_email])).toEqual([["A", "due", "n@x"], ["B", "later", "n@x"]]);
    expect(rows[0]).toMatchObject({ product: "Paket 14", qty: 1000, gap: 40, elapsed: 38 });
  });
  it("counts this month's repeat buys", () => {
    const got = RO.returnedThisMonth([...orders, order("c0", "C", "2026-10-01", 2e6)], today);
    expect(got).toEqual([{ sum: 1e6, manager: "nuriddin" }]);
  });
});

describe("reorder page", () => {
  const row = (state: ReorderRow["state"], late = 0): ReorderRow => ({ id: state, name: "", phone: "", product: "", qty: 0, sum: 0, last: "", gap: 40, own: true, elapsed: 0, late, due: "", state, until: "2027-01-05", seller_email: "", seller: "" });
  it("counts and filters", () => {
    const rows = [row("due"), row("sent"), row("late", 30), row("soon", -8), row("later")];
    expect(reorderCounts(rows)).toEqual({ due: 2, late: 1, soon: 1 });
    expect(reorderFilter(rows, "due")).toHaveLength(2);
    expect(stateChip(row("soon", -8)).text).toBe("8 kundan keyin");
    expect(stateChip(row("later")).text).toBe("Keyinroq: 05.01");
  });
});
