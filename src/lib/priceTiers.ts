import type { CostTier, PriceTier } from "./types";

// Picks the applicable price for a quantity: the highest tier whose
// min_qty does not exceed the quantity. Falls back to the lowest tier
// (or 0) if quantity is below every tier's threshold.
export const tierPriceFor = (tiers: PriceTier[], quantity: number): number => {
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  let price = sorted[0]?.price ?? 0;
  for (const t of sorted) {
    if (quantity >= t.min_qty) price = t.price;
    else break;
  }
  return price;
};

// Same tier-selection logic as tierPriceFor, applied to cost price instead
// of sale price — the supplier's per-unit cost usually drops with volume
// too, so cost is tiered by the same min_qty breakpoints.
export const tierCostFor = (tiers: CostTier[], quantity: number): number => {
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  let cost = sorted[0]?.cost_price ?? 0;
  for (const t of sorted) {
    if (quantity >= t.min_qty) cost = t.cost_price;
    else break;
  }
  return cost;
};

export const sortTiers = <T extends { min_qty: number }>(tiers: T[]): T[] =>
  [...tiers].sort((a, b) => a.min_qty - b.min_qty);

// A catalog product's price for a quantity (its first tier below the
// minimum), and the next step where it gets cheaper — used by the
// commercial offer (2026-12-24: it kept the first tier's price for any
// quantity).
export const catalogQuote = (product: { base_price?: number; price_tiers?: PriceTier[] } | null | undefined, quantity: number) => {
  const tiers = sortTiers(product?.price_tiers || []);
  if (!tiers.length) return product ? { price: Number(product.base_price) || 0, from: 0, min: 0, next: null as PriceTier | null } : null;
  const price = tierPriceFor(tiers, quantity);
  const from = [...tiers].reverse().find((t) => quantity >= t.min_qty)?.min_qty ?? tiers[0].min_qty;
  const next = tiers.find((t) => t.min_qty > Math.max(quantity, tiers[0].min_qty) && t.price < price) || null;
  return { price, from, min: tiers[0].min_qty, next };
};

// «Qulay narx» (2026-12-26): the tier the admin marked to advertise on the
// customer price sheet («Qulay narx: 1000 donadan — 1 dona 4 900 so'm»).
// null when nothing is marked or the marked tier was removed.
export const bestOfferTier = (tiers: PriceTier[] | undefined, bestQty: number | null | undefined): PriceTier | null => {
  if (!bestQty || bestQty <= 0) return null;
  return (tiers || []).find((t) => t.min_qty === bestQty && t.price > 0) || null;
};
