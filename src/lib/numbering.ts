import { doc, runTransaction } from "firebase/firestore";
import { db } from "./firebase";
import { listAll } from "./firestoreDb";

const pad = (n: number, width = 3) => String(n).padStart(width, "0");

const nextSequence = (values: (string | null | undefined)[], prefix: string): number => {
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const v of values) {
    if (!v) continue;
    const m = v.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return max + 1;
};

export const nextOrderNumber = async (): Promise<string> => {
  const rows = await listAll<{ order_number: string | null }>("orders");
  return `VP-${pad(nextSequence(rows.map((r) => r.order_number), "VP"))}`;
};

export const nextCustomerNumber = async (): Promise<string> => {
  const rows = await listAll<{ customer_number: string | null }>("customers");
  return `CL-${pad(nextSequence(rows.map((r) => r.customer_number), "CL"))}`;
};

export const nextTextileCompanyNumber = async (): Promise<string> => {
  const rows = await listAll<{ company_number: string | null }>("textile_companies");
  return `TXT-${pad(nextSequence(rows.map((r) => r.company_number), "TXT"))}`;
};

// LID numbers come from the counter counters/leads {n} (2026-12-14), so a
// manager needs no right to read every lead to get the next number (the
// rules lock leads to their mas'ul). The server keeps the counter too
// (meta-webhook/leads.js). Whoever may still read all leads (the owner, or
// anyone before the new rules) also scans, so numbers never go backwards.
export const leadNumberFrom = (counter: number, scanned: number) => Math.max(counter, scanned) + 1;
export const nextLeadNumber = async (): Promise<string> => {
  let scanned = 0;
  try {
    const rows = await listAll<{ lead_number: string | null }>("leads");
    scanned = nextSequence(rows.map((r) => r.lead_number), "LID") - 1;
  } catch {
    // no right to read all leads — the counter alone
  }
  try {
    const n = await runTransaction(db, async (tx) => {
      const ref = doc(db, "counters", "leads");
      const snap = await tx.get(ref);
      const next = leadNumberFrom(snap.exists() ? Number(snap.data().n) || 0 : 0, scanned);
      tx.set(ref, { n: next, updated_at: new Date().toISOString() });
      return next;
    });
    return `LID-${pad(n)}`;
  } catch {
    // counter not reachable (old rules) — the scan, as before
    return `LID-${pad(scanned + 1)}`;
  }
};
