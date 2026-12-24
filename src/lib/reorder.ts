// «Qayta buyurtma» page (2026-12-24): the list the server writes
// (meta-webhook/reorder.js → reorder_lists/{email} | all). Pure.
export type ReorderState = "sent" | "due" | "soon" | "late" | "later" | "noanswer" | "order";

export type ReorderRow = {
  id: string; // customer id
  name: string;
  phone: string;
  product: string;
  qty: number;
  sum: number;
  last: string;
  gap: number;
  own: boolean;
  elapsed: number;
  late: number; // days after the due day; negative: days left
  due: string;
  state: ReorderState;
  until: string | null;
  seller_email: string;
  seller: string;
};

export type ReorderList = { updated_at: string; today: string; default_gap: number; rows: ReorderRow[]; returned: { n: number; sum: number } };

export type ReorderFilter = "all" | "due" | "late" | "soon";

export const reorderCounts = (rows: ReorderRow[]) => ({
  due: rows.filter((r) => r.state === "due" || r.state === "sent").length,
  late: rows.filter((r) => r.state === "late").length,
  soon: rows.filter((r) => r.state === "soon").length,
});

export const reorderFilter = (rows: ReorderRow[], f: ReorderFilter) =>
  f === "all" ? rows : rows.filter((r) => (f === "due" ? r.state === "due" || r.state === "sent" : r.state === f));

const dm = (day: string | null) => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : "");

export function stateChip(r: ReorderRow): { text: string; tone: "due" | "late" | "soon" | "ok" | "muted" } {
  if (r.state === "sent") return { text: "Bugun botda berildi", tone: "due" };
  if (r.state === "due") return { text: r.late > 0 ? `Vaqti keldi · ${r.late} kun o'tdi` : "Vaqti keldi", tone: "due" };
  if (r.state === "late") return { text: `${r.late} kun kechikdi`, tone: "late" };
  if (r.state === "soon") return { text: `${-r.late} kundan keyin`, tone: "soon" };
  if (r.state === "later") return { text: `Keyinroq: ${dm(r.until)}`, tone: "ok" };
  if (r.state === "noanswer") return { text: `Javob bermadi → ${dm(r.until)}`, tone: "muted" };
  return { text: `Buyurtma beradi (${dm(r.until)})`, tone: "ok" };
}
