import type { Expense, SupplierInvoice } from "./types";
import type { MarginRow } from "./margin";
import { VENDOR_EXPENSE_CATEGORY } from "./orderConstants";
import { saleDay } from "./salesPeriod";

// Moliya → «Ta'minotchilar hisobi», month by month (owner 2026-12-20: «har
// oyniki chiqib turishi kerak»). What we owe a supplier in a month = the
// cost typed on the Marja page with «Kimga» = that supplier (by the order's
// sale month) + their invoices that month; minus our «Ta'minotchiga to'lov»
// expenses that month. The rest carries into the next month.
//
// The ledger starts on LEDGER_FROM: costs before December 2026 have no
// «Kimga», so counting September's 42.2 mln of payments would show every
// supplier as «paid ahead».
export const LEDGER_FROM = "2026-12";

export type LedgerEntry = {
  vendorId: string;
  vendorName: string;
  month: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  kind: "cost" | "invoice" | "payment";
  amount: number;
  label: string;
  orderId?: string;
  orderNumber?: string;
  id: string;
};

const ym = (d: string) => String(d || "").slice(0, 7);

export function ledgerEntries(
  rows: MarginRow[],
  invoices: Pick<SupplierInvoice, "id" | "vendor_id" | "vendor_name" | "amount" | "date" | "order_number" | "note">[],
  expenses: Pick<Expense, "id" | "category" | "vendor_id" | "vendor_name" | "amount" | "date" | "note">[],
): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  for (const r of rows) {
    if (!r.vendorId || !r.cost || r.cost <= 0) continue;
    const day = saleDay(r.order);
    out.push({
      vendorId: r.vendorId,
      vendorName: r.vendorName,
      month: ym(day),
      date: day,
      kind: "cost",
      amount: r.cost,
      label: `${r.name}${r.quantity ? ` · ${r.quantity.toLocaleString("ru-RU")}` : ""}`,
      orderId: r.order.id,
      orderNumber: r.order.order_number || "",
      id: r.key,
    });
  }
  for (const i of invoices) {
    if (!i.vendor_id || !(Number(i.amount) > 0)) continue;
    out.push({
      vendorId: i.vendor_id,
      vendorName: i.vendor_name || "",
      month: ym(i.date),
      date: String(i.date || "").slice(0, 10),
      kind: "invoice",
      amount: Number(i.amount),
      label: ["Hisob-faktura", i.order_number, i.note].filter(Boolean).join(" · "),
      id: i.id,
    });
  }
  for (const e of expenses) {
    if (e.category !== VENDOR_EXPENSE_CATEGORY || !e.vendor_id || !(Number(e.amount) > 0)) continue;
    out.push({
      vendorId: e.vendor_id,
      vendorName: e.vendor_name || "",
      month: ym(e.date),
      date: String(e.date || "").slice(0, 10),
      kind: "payment",
      amount: Number(e.amount),
      label: e.note ? `To'lov · ${e.note}` : "To'lov",
      id: e.id,
    });
  }
  return out;
}

export type LedgerRow = {
  vendorId: string;
  name: string;
  opening: number; // owed at the start of the month (negative = paid ahead)
  cost: number; // costs + invoices this month
  costLines: number;
  paid: number;
  closing: number; // opening + cost − paid
  entries: LedgerEntry[]; // this month, newest first
};

export type MonthLedger = {
  rows: LedgerRow[]; // with money in or before this month
  hidden: string[]; // known suppliers with nothing up to this month
  opening: number;
  cost: number;
  paid: number;
  closing: number; // Σ of positive closings — what we owe
  ahead: number; // Σ paid ahead
};

export function monthLedger(
  entries: LedgerEntry[],
  vendors: { id: string; name: string; is_internal?: boolean }[],
  month: string,
  from = LEDGER_FROM,
): MonthLedger {
  const names = new Map(vendors.map((v) => [v.id, v.name]));
  const internal = new Set(vendors.filter((v) => v.is_internal).map((v) => v.id));
  const by = new Map<string, LedgerRow>();
  const rowOf = (e: LedgerEntry) => {
    let r = by.get(e.vendorId);
    if (!r) {
      r = { vendorId: e.vendorId, name: names.get(e.vendorId) || e.vendorName || "Ta'minotchi", opening: 0, cost: 0, costLines: 0, paid: 0, closing: 0, entries: [] };
      by.set(e.vendorId, r);
    }
    return r;
  };
  for (const e of entries) {
    if (internal.has(e.vendorId) || e.month < from || e.month > month) continue;
    const r = rowOf(e);
    const sign = e.kind === "payment" ? -1 : 1;
    if (e.month < month) r.opening += sign * e.amount;
    else {
      if (e.kind === "payment") r.paid += e.amount;
      else {
        r.cost += e.amount;
        if (e.kind === "cost") r.costLines++;
      }
      r.entries.push(e);
    }
  }
  const rows = [...by.values()]
    .map((r) => ({ ...r, closing: r.opening + r.cost - r.paid, entries: r.entries.sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind)) }))
    .filter((r) => Math.abs(r.opening) >= 1 || r.cost > 0 || r.paid > 0)
    .sort((a, b) => b.closing - a.closing || a.name.localeCompare(b.name));
  const shown = new Set(rows.map((r) => r.vendorId));
  return {
    rows,
    hidden: vendors.filter((v) => !v.is_internal && !shown.has(v.id)).map((v) => v.name),
    opening: rows.reduce((s, r) => s + r.opening, 0),
    cost: rows.reduce((s, r) => s + r.cost, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    closing: rows.reduce((s, r) => s + Math.max(0, r.closing), 0),
    ahead: rows.reduce((s, r) => s + Math.max(0, -r.closing), 0),
  };
}

// Months the picker offers: from the ledger start to this month.
export function ledgerMonths(today: string, from = LEDGER_FROM): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const end = ym(today);
  for (let i = 0; i < 120; i++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > end) break;
    out.push(k);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out.length ? out : [end];
}

// Names that are probably one supplier: same words in another order
// («Andijon Status» / «Status Andijon»), or one name inside the other
// («Kans print» / «Kans print Abdulhamid aka»).
const words = (s: string) =>
  String(s || "")
    .toLowerCase()
    .replace(/[ʻʼ'`’]/g, "")
    .split(/[^a-z0-9а-яё]+/i)
    .filter((w) => w.length > 1);

export function similarVendors(vendors: { id: string; name: string; is_internal?: boolean }[]): [string, string][] {
  const list = vendors.filter((v) => !v.is_internal).map((v) => ({ id: v.id, w: words(v.name) })).filter((v) => v.w.length);
  const out: [string, string][] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const [s, l] = a.w.length <= b.w.length ? [a, b] : [b, a];
      const inside = s.w.every((w) => l.w.includes(w));
      const sameSet = inside && s.w.length === l.w.length;
      if (sameSet || (inside && s.w.length >= 2) || (inside && s.w.length === 1 && s.w[0].length >= 5 && l.w[0] === s.w[0]))
        out.push([a.id, b.id]);
    }
  return out;
}

export const monthName = (m: string) => {
  const M = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentyabr", "Oktyabr", "Noyabr", "Dekabr"];
  return `${M[Number(m.slice(5, 7)) - 1] || ""} ${m.slice(0, 4)}`;
};
