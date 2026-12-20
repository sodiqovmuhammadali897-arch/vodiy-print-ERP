import { deleteOne, listWhere, updateOne } from "./firestoreDb";

// Two names of one supplier → one (Moliya → Ta'minotchilar hisobi,
// «Birlashtirish», owner only). Every cost («Kimga»), «Ta'minotchiga to'lov»
// expense and invoice of `drop` moves to `keep`; then `drop` is removed.
export async function mergeVendors(keep: string, keepName: string, drop: string) {
  if (!keep || !drop || keep === drop) throw new Error("Ikki xil ta'minotchini tanlang");
  const [costs, payments, invoices] = await Promise.all([
    listWhere<{ id: string }>("order_costs", "vendor_id", drop),
    listWhere<{ id: string }>("expenses", "vendor_id", drop),
    listWhere<{ id: string }>("supplier_invoices", "vendor_id", drop),
  ]);
  const patch = { vendor_id: keep, vendor_name: keepName };
  for (const c of costs) await updateOne("order_costs", c.id, patch);
  for (const p of payments) await updateOne("expenses", p.id, patch);
  for (const i of invoices) await updateOne("supplier_invoices", i.id, patch);
  await deleteOne("production_companies", drop);
  return { costs: costs.length, payments: payments.length, invoices: invoices.length };
}
