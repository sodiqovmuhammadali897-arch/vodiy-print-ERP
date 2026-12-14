import type { MissingKey } from "../../../lib/leadReady";

// The board refused to move a lead to «Dizayn / avans» (details missing) and
// opened its card: the card shows the red «ma'lumotlar kiritilmagan» banner
// at once (2026-12-14).
const pending = new Map<string, MissingKey[]>();
export const requestFill = (leadId: string, keys: MissingKey[]) => void pending.set(leadId, keys);
export const takeFill = (leadId: string): MissingKey[] | null => {
  const k = pending.get(leadId) || null;
  pending.delete(leadId);
  return k;
};
