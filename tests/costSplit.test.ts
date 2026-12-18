import { describe, expect, it } from "vitest";
import { buildMarginRows, lineCostKey } from "../src/lib/margin";
import { costSplit, UNSET } from "../src/lib/costSplit";
import type { Order, OrderCost, OrderProduct } from "../src/lib/types";

const order = (id: string, manager: string) => ({ id, order_number: `VP-${id}`, order_date: "2026-12-05", total_amount: 1000, manager_name: manager, status: "delivered" }) as unknown as Order;
const line = (id: string, orderId: string, pos: number, company: string, category: string) =>
  ({ id, order_id: orderId, position: pos, product_name: `P${id}`, quantity: 10, unit_price: 50, total: 500, production_company: company, category }) as unknown as OrderProduct;
const cost = (orderId: string, i: number, total: number, vendor?: [string, string]) =>
  ({ id: lineCostKey(orderId, i), order_id: orderId, total_cost: total, unit_cost: total / 10, source: "manual", product_name: `P${orderId === "1" ? ["a", "b"][i] : "c"}`, vendor_id: vendor?.[0] ?? null, vendor_name: vendor?.[1] ?? "" }) as OrderCost;

const orders = [order("1", "Nuriddin"), order("2", "Muhammadiyor")];
const lines = [line("a", "1", 0, "Vodiy Print", "Textil"), line("b", "1", 1, "Kans Print", "Poligrafiya"), line("c", "2", 0, "Vodiy Print", "Textil")];
const costs = new Map([cost("1", 0, 300, ["v1", "Xusanboy"]), cost("1", 1, 200), cost("2", 0, 500, ["v1", "Xusanboy"])].map((c) => [c.id, c]));
const rows = buildMarginRows(orders, lines, costs);

describe("costSplit", () => {
  it("splits by vendor with payments and the unset group last", () => {
    const s = costSplit(rows, "vendor", [
      { category: "Ta'minotchiga to'lov", vendor_id: "v1", vendor_name: "Xusanboy", amount: 600 },
      { category: "Ta'minotchiga to'lov", vendor_id: "v2", vendor_name: "Shoxruh", amount: 100 },
      { category: "Ijara", vendor_id: null, vendor_name: "", amount: 999 },
    ]);
    expect(s.total).toBe(1000);
    expect(s.linked).toBe(800);
    expect(s.paid).toBe(700);
    expect(s.groups.map((g) => [g.name, g.cost, g.paid, g.debt])).toEqual([
      ["Xusanboy", 800, 600, 200],
      ["Shoxruh", 0, 100, -100],
      ["Belgilanmagan", 200, null, null],
    ]);
    expect(s.debt).toBe(200);
    expect([s.revenue, s.profit, s.margin]).toEqual([2000, 1000, 50]);
    const x = s.groups[0];
    expect([x.revenue, x.profit, Math.round(x.margin!), Math.round(x.profitShare)]).toEqual([1500, 700, 47, 70]);
    expect(s.groups[1].margin).toBeNull();
    expect(s.unset).toEqual({ cost: 200, lines: 1, orders: 1 });
    expect(s.groups[0].orders).toBe(2);
  });
  it("splits by producer, category and manager", () => {
    expect(costSplit(rows, "producer").groups.map((g) => [g.name, g.cost, Math.round(g.share)])).toEqual([["Vodiy Print", 800, 80], ["Kans Print", 200, 20]]);
    expect(costSplit(rows, "product").groups.map((g) => g.name)).toEqual(["Textil", "Poligrafiya"]);
    expect(costSplit(rows, "manager").groups.map((g) => [g.name, g.cost]).sort()).toEqual([["Muhammadiyor", 500], ["Nuriddin", 500]]);
    expect(costSplit(rows, "manager").groups.every((g) => g.key !== UNSET)).toBe(true);
  });
  it("ignores lines without a cost", () => {
    const s = costSplit(buildMarginRows(orders, lines, new Map()), "vendor");
    expect(s.total).toBe(0);
    expect(s.groups).toEqual([]);
  });
});
