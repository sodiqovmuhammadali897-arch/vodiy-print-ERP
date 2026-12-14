// A lead becomes an order only with the customer's details filled in
// (2026-12-14, the owner: «buyurtma olindiga o'tkazayotganda mijoz to'liq
// malumoti yozilmasa o'tmasin, tepada malumotlar kiritilmadi chiqsin»).
// Customers named «Noma'lum (qo'ng'iroq)» or «Avtokontakt +998…» kept turning
// up in Mijozlar: the lead's placeholder name went straight onto the customer.

export type MissingKey = "full_name" | "phone" | "region" | "product_types";
export const MISSING_LABEL: Record<MissingKey, string> = {
  full_name: "Ism",
  phone: "Telefon",
  region: "Viloyat",
  product_types: "Mahsulot",
};

// A name that names nobody: empty, only digits, or what the system or
// amoCRM puts in when nobody typed one.
const PLACEHOLDER = /^(noma.?lum|номаълум|неизвестн|avto\s*kontakt|автоконтакт|без имени|no name|unknown)/i;
export function isPlaceholderName(name: string | null | undefined): boolean {
  const s = String(name || "").trim();
  if (!s) return true;
  if (/^[\d\s+()\-.]+$/.test(s)) return true;
  return PLACEHOLDER.test(s);
}

type LeadLike = {
  full_name?: string | null;
  phone?: string | null;
  region?: string | null;
  product_types?: string[] | null;
  interested_product_name?: string | null;
};

// What is still missing before this lead can become an order (in form order).
export function leadMissing(l: LeadLike): MissingKey[] {
  const out: MissingKey[] = [];
  if (isPlaceholderName(l.full_name)) out.push("full_name");
  if (String(l.phone || "").replace(/\D/g, "").length < 9) out.push("phone");
  if (!String(l.region || "").trim()) out.push("region");
  if (!(l.product_types || []).some((p) => String(p).trim()) && !String(l.interested_product_name || "").trim()) out.push("product_types");
  return out;
}

export const missingText = (keys: MissingKey[]) => keys.map((k) => MISSING_LABEL[k]).join(", ");

export class LeadInfoError extends Error {
  missing: MissingKey[];
  constructor(missing: MissingKey[]) {
    super(`Buyurtmaga o'tkazib bo'lmaydi — mijoz ma'lumotlari kiritilmagan: ${missingText(missing)}.`);
    this.missing = missing;
  }
}

// A customer picked for a new order (or a draft made real) whose name names
// nobody — the order isn't saved until a real name is typed.
export function customerNameProblem(
  customer: { first_name?: string | null; last_name?: string | null } | null,
  o: { asDraft: boolean; isNew: boolean; wasDraft: boolean },
): string | null {
  if (!customer || o.asDraft || !(o.isNew || o.wasDraft)) return null;
  const name = `${customer.first_name || ""} ${customer.last_name || ""}`.trim();
  if (!isPlaceholderName(name)) return null;
  return "Mijozning ismi yozilmagan — «Noma'lum» yoki «Avtokontakt» nomi bilan buyurtma saqlanmaydi. «Mijoz» qadamida haqiqiy ismini yozing.";
}
