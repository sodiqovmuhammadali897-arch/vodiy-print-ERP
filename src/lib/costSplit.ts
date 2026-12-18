import type { Expense } from "./types";
import type { MarginRow } from "./margin";
import { VENDOR_EXPENSE_CATEGORY } from "./orderConstants";

// Moliya → «Tannarx taqsimoti»: the typed cost (Marja) of the period split
// by who the money goes to (the cost's «Kimga»), by producer (the line's
// «Ishlab chiqaruvchi»), by product category and by manager. For suppliers
// the period's «Ta'minotchiga to'lov» expenses are set against it.

export type SplitBy = "vendor" | "producer" | "product" | "manager";

export const SPLIT_TABS: { key: SplitBy; label: string }[] = [
  { key: "vendor", label: "Kimga (ta'minotchi)" },
  { key: "producer", label: "Ishlab chiqaruvchi" },
  { key: "product", label: "Mahsulot" },
  { key: "manager", label: "Menejer" },
];

export const UNSET = "__unset__";

export type SplitGroup = {
  key: string; // vendor id / name; UNSET when not filled in
  name: string;
  cost: number;
  revenue: number; // what these costed lines sold for (their share of the order total)
  profit: number; // revenue − cost
  margin: number | null; // % of revenue
  profitShare: number; // % of the period's profit
  share: number; // % of the period's cost
  lines: MarginRow[];
  orders: number;
  paid: number | null; // vendor tab only
  debt: number | null; // cost − paid (negative = paid ahead)
};

export type CostSplit = {
  total: number;
  revenue: number;
  profit: number;
  margin: number | null;
  lineCount: number;
  orderCount: number;
  groups: SplitGroup[];
  unset: { cost: number; lines: number; orders: number };
  linked: number; // cost with a vendor (vendor tab)
  paid: number; // vendor payments in the period
  debt: number; // Σ max(0, cost − paid) over vendors
};

const clean = (s: string | null | undefined) => String(s || "").trim();

function keyOf(r: MarginRow, by: SplitBy): { key: string; name: string } {
  if (by === "vendor") return r.vendorId ? { key: r.vendorId, name: r.vendorName || "Ta'minotchi" } : { key: UNSET, name: "Belgilanmagan" };
  if (by === "producer") {
    const p = clean(r.line?.production_company);
    return p ? { key: p.toLowerCase(), name: p } : { key: UNSET, name: "Belgilanmagan" };
  }
  if (by === "product") {
    const c = clean(r.line?.category);
    return c ? { key: c.toLowerCase(), name: c } : { key: UNSET, name: "Kategoriyasiz" };
  }
  const m = clean(r.order.manager_name);
  return m ? { key: m.toLowerCase(), name: m } : { key: UNSET, name: "Menejersiz" };
}

export function vendorPayments(expenses: Pick<Expense, "category" | "vendor_id" | "vendor_name" | "amount">[]) {
  const m = new Map<string, { name: string; paid: number }>();
  for (const e of expenses) {
    if (e.category !== VENDOR_EXPENSE_CATEGORY || !e.vendor_id) continue;
    const x = m.get(e.vendor_id) || { name: clean(e.vendor_name), paid: 0 };
    x.paid += Number(e.amount || 0);
    m.set(e.vendor_id, x);
  }
  return m;
}

export function costSplit(
  rows: MarginRow[],
  by: SplitBy,
  expenses: Pick<Expense, "category" | "vendor_id" | "vendor_name" | "amount">[] = [],
  vendorNames: Map<string, string> = new Map(),
): CostSplit {
  const costed = rows.filter((r) => r.cost !== null && (r.cost || 0) > 0);
  const total = costed.reduce((s, r) => s + (r.cost || 0), 0);
  const revenue = costed.reduce((s, r) => s + r.revenue, 0);
  const profit = revenue - total;
  const map = new Map<string, { name: string; cost: number; lines: MarginRow[] }>();
  for (const r of costed) {
    const k = keyOf(r, by);
    const name = by === "vendor" && k.key !== UNSET ? vendorNames.get(k.key) || k.name : k.name;
    const g = map.get(k.key) || { name, cost: 0, lines: [] };
    g.cost += r.cost || 0;
    g.lines.push(r);
    map.set(k.key, g);
  }
  const pays = by === "vendor" ? vendorPayments(expenses) : new Map<string, { name: string; paid: number }>();
  // A supplier paid in the period with no cost of it: still shown (paid ahead).
  for (const [id, p] of pays) if (!map.has(id)) map.set(id, { name: vendorNames.get(id) || p.name || "Ta'minotchi", cost: 0, lines: [] });

  const groups: SplitGroup[] = [...map.entries()].map(([key, g]) => {
    const paid = by === "vendor" && key !== UNSET ? pays.get(key)?.paid || 0 : null;
    const rev = g.lines.reduce((s, r) => s + r.revenue, 0);
    return {
      key,
      name: g.name,
      cost: g.cost,
      revenue: rev,
      profit: rev - g.cost,
      margin: rev > 0 ? ((rev - g.cost) / rev) * 100 : null,
      profitShare: profit > 0 ? ((rev - g.cost) / profit) * 100 : 0,
      share: total > 0 ? (g.cost / total) * 100 : 0,
      lines: g.lines.sort((a, b) => (b.cost || 0) - (a.cost || 0)),
      orders: new Set(g.lines.map((r) => r.order.id)).size,
      paid,
      debt: paid === null ? null : g.cost - paid,
    };
  });
  // Biggest first; the unfilled group always last.
  groups.sort((a, b) => (a.key === UNSET ? 1 : 0) - (b.key === UNSET ? 1 : 0) || b.cost - a.cost || (b.paid || 0) - (a.paid || 0));
  const u = groups.find((g) => g.key === UNSET);
  const paid = [...pays.values()].reduce((s, p) => s + p.paid, 0);
  return {
    total,
    revenue,
    profit,
    margin: revenue > 0 ? (profit / revenue) * 100 : null,
    lineCount: costed.length,
    orderCount: new Set(costed.map((r) => r.order.id)).size,
    groups,
    unset: { cost: u?.cost || 0, lines: u?.lines.length || 0, orders: u?.orders || 0 },
    linked: by === "vendor" ? total - (u?.cost || 0) : total,
    paid,
    debt: groups.reduce((s, g) => s + (g.debt !== null && g.debt > 0 ? g.debt : 0), 0),
  };
}
