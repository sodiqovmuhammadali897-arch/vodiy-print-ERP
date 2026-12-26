import { describe, expect, it } from "vitest";
import { bestOfferTier } from "../src/lib/priceTiers";

const tiers = [{ min_qty: 50, price: 11380 }, { min_qty: 200, price: 9900 }, { min_qty: 1000, price: 4900 }];

describe("bestOfferTier (qulay narx)", () => {
  it("finds the marked tier", () => {
    expect(bestOfferTier(tiers, 1000)).toEqual({ min_qty: 1000, price: 4900 });
  });
  it("is null when nothing is marked", () => {
    expect(bestOfferTier(tiers, null)).toBeNull();
    expect(bestOfferTier(tiers, 0)).toBeNull();
    expect(bestOfferTier(tiers, undefined)).toBeNull();
  });
  it("is null when the marked tier was removed or has no price", () => {
    expect(bestOfferTier(tiers, 500)).toBeNull();
    expect(bestOfferTier([{ min_qty: 1000, price: 0 }], 1000)).toBeNull();
    expect(bestOfferTier(undefined, 1000)).toBeNull();
  });
});
