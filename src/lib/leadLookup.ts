import { auth } from "./firebase";
import { listAll } from "./firestoreDb";
import type { Lead } from "./types";

// «Is there a lead with this phone?» (2026-12-14). A manager may read only
// their own and unclaimed leads (Firestore rules), so the server answers
// (meta-webhook/phoneLeads.js). Customer name and brand come back only for a
// lead the caller may see. Before the server knows the route (or offline),
// the old way — reading every lead — is tried.
export type PhoneLead = Pick<Lead, "id" | "lead_number" | "status" | "assigned_to_email" | "assigned_to_name"> & {
  open: boolean;
  converted_order_id: string | null;
  full_name?: string;
  brand?: string;
};

export const digits9 = (p: string | null | undefined) => String(p || "").replace(/\D/g, "").slice(-9);

const fromLead = (l: Lead): PhoneLead => ({
  id: l.id,
  lead_number: l.lead_number,
  status: l.status,
  assigned_to_email: l.assigned_to_email,
  assigned_to_name: l.assigned_to_name,
  open: l.status !== "lost" && !l.converted_order_id,
  converted_order_id: l.converted_order_id || null,
  full_name: l.full_name,
  brand: l.brand,
});

// Same choice as the server: an open lead first, else the newest.
export function pickByPhone(leads: Lead[], d: string): PhoneLead | null {
  let best: Lead | null = null;
  for (const l of leads) {
    if (digits9(l.phone) !== d) continue;
    const open = (x: Lead) => x.status !== "lost" && !x.converted_order_id;
    if (!best || (open(l) && !open(best)) || (open(l) === open(best) && String(l.created_at || "") > String(best.created_at || ""))) best = l;
  }
  return best ? fromLead(best) : null;
}

export async function phoneLeads(phones: string[]): Promise<Record<string, PhoneLead | null>> {
  const wanted = [...new Set(phones.map(digits9).filter((d) => d.length === 9))];
  if (!wanted.length) return {};
  try {
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch("/webhooks/crm/phone-leads", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ phones: wanted }),
    });
    if (res.ok) return ((await res.json()) as { leads: Record<string, PhoneLead | null> }).leads || {};
  } catch {
    // fall through
  }
  const leads = await listAll<Lead>("leads");
  return Object.fromEntries(wanted.map((d) => [d, pickByPhone(leads, d)]));
}
