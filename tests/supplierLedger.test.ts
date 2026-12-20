import { describe, expect, it } from "vitest";
import { ledgerEntries, ledgerMonths, monthLedger, similarVendors } from "../src/lib/supplierLedger";
import type { MarginRow } from "../src/lib/margin";

const row = (vendorId: string, day: string, cost: number, key: string) =>
  ({ key, vendorId, vendorName: vendorId, cost, quantity: 10, name: "Bloknot", order: { id: "o" + key, order_number: "VP-" + key, order_date: day } }) as unknown as MarginRow;
const pay = (vendor_id: string, date: string, amount: number, id: string) => ({ id, category: "Ta'minotchiga to'lov", vendor_id, vendor_name: vendor_id, amount, date, note: "" });
const vendors = [
  { id: "k", name: "Kans print" },
  { id: "z", name: "Zafar aka Bakalga" },
  { id: "e", name: "Bo'sh" },
  { id: "v", name: "Vodiyprint", is_internal: true },
];

describe("supplier ledger", () => {
  const entries = ledgerEntries(
    [row("k", "2026-12-03", 40, "1"), row("k", "2026-12-11", 24.8, "2"), row("z", "2026-12-05", 10.9, "3"), row("k", "2027-01-04", 5, "4"), row("k", "2026-10-01", 99, "old"), row("v", "2026-12-02", 1, "5")],
    [{ id: "i1", vendor_id: "z", vendor_name: "z", amount: 2, date: "2027-01-09", order_number: "", note: "" }],
    [pay("k", "2026-12-05", 10, "p1"), pay("k", "2026-12-16", 16, "p2"), pay("z", "2026-09-10", 2.8, "old"), pay("k", "2027-01-02", 30, "p3"), { ...pay("k", "2026-12-07", 5, "x"), category: "Ijara" }],
  );
  it("sums one month and hides suppliers with nothing", () => {
    const d = monthLedger(entries, vendors, "2026-12");
    expect(d.rows.map((r) => [r.name, r.opening, Math.round(r.cost * 10) / 10, r.paid, Math.round(r.closing * 10) / 10, r.costLines])).toEqual([
      ["Kans print", 0, 64.8, 26, 38.8, 2],
      ["Zafar aka Bakalga", 0, 10.9, 0, 10.9, 1],
    ]);
    expect(d.hidden).toEqual(["Bo'sh"]);
    expect(Math.round(d.closing * 10) / 10).toBe(49.7);
  });
  it("carries the rest into the next month and shows paid ahead", () => {
    const j = monthLedger(entries, vendors, "2027-01");
    const k = j.rows.find((r) => r.name === "Kans print")!;
    expect([Math.round(k.opening * 10) / 10, k.cost, k.paid, Math.round(k.closing * 10) / 10]).toEqual([38.8, 5, 30, 13.8]);
    const z = j.rows.find((r) => r.name === "Zafar aka Bakalga")!;
    expect([z.opening, z.cost, z.paid]).toEqual([10.9, 2, 0]);
    expect(z.entries[0].kind).toBe("invoice");
  });
  it("offers months from the start", () => {
    expect(ledgerMonths("2027-02-10")).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(ledgerMonths("2026-11-01")).toEqual(["2026-11"]);
  });
  it("finds names that are probably one supplier", () => {
    const v = [
      { id: "1", name: "Kans print" },
      { id: "2", name: "Kans print Abdulhamid aka" },
      { id: "3", name: "Andijon Status" },
      { id: "4", name: "Status Andijon" },
      { id: "5", name: "Farruh solnichniy" },
      { id: "6", name: "Farruh vs logo" },
      { id: "7", name: "Limon Solnichniy" },
    ];
    expect(similarVendors(v)).toEqual([["1", "2"], ["3", "4"]]);
  });
});
