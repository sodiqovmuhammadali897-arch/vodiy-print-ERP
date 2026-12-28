// Ishlab chiqarish as a table (2026-12-09, the owner: «zamonaviy, tushunarli
// … mijoz shaxsiy ma'lumotlari ishlab chiqarishga ko'rinishi shart emas …
// buyurtmalar paneli kabi ketma-ketlikda»; «mahsulot yonida Fayl ustuni»).
// One row = one order line; no customer name, phone, brand or price.
import type { Holiday, Order, OrderProduct, OrderStatus } from "./types";
import { ORDER_CLOSED_STATUSES, deadlineDone } from "./orderConstants";
import { deadlineInfo } from "./workingDays";

export type ProdRow = {
  id: string;
  status: OrderStatus; // the line's production_status ("new" when empty)
  category: string;
  company: string;
  printer: string; // assigned printer e-mail, "" = nobody
  overdue: boolean;
  daysLeft: number | null; // working days to the deadline (overdue → negative), null = no deadline
  deadline: string | null;
  text: string; // order number + product name, for the search
};

export type ProdLine = ProdRow & { product: OrderProduct; order: Order };

// One row per product line of every order that is still open — the same list
// for the Ishlab chiqarish page and the production Bosh sahifa.
export function buildProdRows(products: OrderProduct[], orders: Order[], holidays: Holiday[], brandName: (id: string) => string): ProdLine[] {
  const ordersMap = new Map(orders.map((o) => [o.id, o]));
  const out: ProdLine[] = [];
  for (const product of products) {
    const order = ordersMap.get(product.order_id);
    if (!order || ORDER_CLOSED_STATUSES.includes(order.status)) continue;
    const dl = deadlineDone(order.status) ? null : deadlineInfo(order.deadline, holidays);
    out.push({
      id: product.id,
      product,
      order,
      status: product.production_status || "new",
      category: product.category || "",
      company: product.production_company || "",
      printer: product.assigned_printer_email || "",
      overdue: !!dl?.overdue,
      daysLeft: dl ? (dl.overdue ? -dl.days : dl.days) : null,
      deadline: order.deadline || null,
      text: `${order.order_number || ""} ${product.product_name || ""} ${(order.brand_id && brandName(order.brand_id)) || ""}`,
    });
  }
  return out;
}

export type ProdTile = "all" | "late" | "soon" | "noprinter" | "qc" | "ready";
export type ProdTab = "all" | OrderStatus;
export type ProdFilters = { tile: ProdTile; tab: ProdTab; category: string; company: string; printer: string; q: string };

export const NO_PRINTER = "__none__";
export const needsPrinter = (r: Pick<ProdRow, "category">) => r.category === "Textil";

const isReady = (r: ProdRow) => r.status === "ready";

export function prodCounts(rows: ProdRow[]) {
  const live = rows.filter((r) => !isReady(r));
  return {
    all: live.length,
    late: live.filter((r) => r.overdue).length,
    soon: live.filter((r) => !r.overdue && r.daysLeft !== null && r.daysLeft <= 1).length,
    noprinter: live.filter((r) => needsPrinter(r) && !r.printer).length,
    qc: live.filter((r) => r.status === "quality_control").length,
    ready: rows.filter(isReady).length,
  };
}

export function tabCounts(rows: ProdRow[]): Record<string, number> {
  const c: Record<string, number> = { all: rows.filter((r) => !isReady(r)).length };
  for (const r of rows) c[r.status] = (c[r.status] || 0) + 1;
  return c;
}

function passTile(r: ProdRow, tile: ProdTile): boolean {
  if (tile === "ready") return isReady(r);
  if (isReady(r)) return false;
  if (tile === "late") return r.overdue;
  if (tile === "soon") return !r.overdue && r.daysLeft !== null && r.daysLeft <= 1;
  if (tile === "noprinter") return needsPrinter(r) && !r.printer;
  if (tile === "qc") return r.status === "quality_control";
  return true;
}

export function prodVisible<T extends ProdRow>(rows: T[], f: ProdFilters): T[] {
  const q = f.q.trim().toLowerCase();
  return rows
    .filter((r) => passTile(r, f.tile))
    .filter((r) => (f.tab === "all" ? f.tile === "ready" || !isReady(r) : r.status === f.tab))
    .filter((r) => !f.category || r.category === f.category)
    .filter((r) => !f.company || r.company === f.company)
    .filter((r) => !f.printer || (f.printer === NO_PRINTER ? needsPrinter(r) && !r.printer : r.printer === f.printer))
    .filter((r) => !q || r.text.toLowerCase().includes(q))
    .sort((a, b) => {
      const da = a.deadline ? Date.parse(a.deadline) : Infinity;
      const db = b.deadline ? Date.parse(b.deadline) : Infinity;
      return (Number.isNaN(da) ? Infinity : da) - (Number.isNaN(db) ? Infinity : db);
    });
}

// «35 kun kechikdi» / «bugun» / «ertaga» / «4 ish kuni».
export function dueText(r: Pick<ProdRow, "overdue" | "daysLeft">): { text: string; tone: "rose" | "amber" | "emerald" | "" } {
  if (r.daysLeft === null) return { text: "", tone: "" };
  if (r.overdue) return { text: `${Math.abs(r.daysLeft)} kun kechikdi`, tone: "rose" };
  if (r.daysLeft === 0) return { text: "bugun", tone: "amber" };
  if (r.daysLeft === 1) return { text: "ertaga", tone: "amber" };
  return { text: `${r.daysLeft} ish kuni`, tone: r.daysLeft <= 2 ? "amber" : "emerald" };
}

// Size breakdown grouped by colour: [{color, total, sizes: [{size, qty}]}].
export function byColor(entries: { color: string; size: string; qty: number }[]) {
  const m = new Map<string, { color: string; total: number; sizes: { size: string; qty: number }[] }>();
  for (const e of entries) {
    const k = e.color || "—";
    const g = m.get(k) || { color: k, total: 0, sizes: [] };
    g.total += Number(e.qty) || 0;
    g.sizes.push({ size: e.size || "—", qty: Number(e.qty) || 0 });
    m.set(k, g);
  }
  return [...m.values()];
}
