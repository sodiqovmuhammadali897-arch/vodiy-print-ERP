import { describe, expect, it } from "vitest";
import { catalogQuote } from "../src/lib/priceTiers";

const paket = { base_price: 13500, price_tiers: [{ min_qty: 100, price: 13500 }, { min_qty: 500, price: 8900 }, { min_qty: 200, price: 11900 }, { min_qty: 1000, price: 6900 }] };

describe("commercial offer price by quantity", () => {
  it("takes the tier of the quantity and shows the next cheaper one", () => {
    expect(catalogQuote(paket, 100)).toMatchObject({ price: 13500, from: 100, next: { min_qty: 200 } });
    expect(catalogQuote(paket, 700)).toMatchObject({ price: 8900, from: 500, next: { min_qty: 1000 } });
    expect(catalogQuote(paket, 5000)).toMatchObject({ price: 6900, from: 1000, next: null });
  });
  it("below the minimum uses the first tier; no tiers → base price", () => {
    expect(catalogQuote(paket, 1)).toMatchObject({ price: 13500, min: 100, next: { min_qty: 200 } });
    expect(catalogQuote({ base_price: 5000 }, 10)).toMatchObject({ price: 5000, next: null });
    expect(catalogQuote(null, 10)).toBeNull();
  });
});
