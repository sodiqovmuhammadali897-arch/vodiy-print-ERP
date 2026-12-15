import { describe, expect, it } from "vitest";
import { formatUsd, limitsUsd, somToUsd, ADS_DEFAULTS } from "../src/lib/ads";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const M = require("../meta-webhook/adsMoney");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SP = require("../meta-webhook/adsSpend");

describe("Reklama puli dollarda (2026-12-15)", () => {
  it("writes dollars with grouped thousands", () => {
    expect(formatUsd(164.59)).toBe("$164.59");
    expect(formatUsd(1234.5)).toBe("$1 234.50");
    expect(formatUsd(0)).toBe("$0.00");
    expect(M.usdText(92.2)).toBe("$92.20");
    expect(M.usdText(12345.678)).toBe("$12 345.68");
  });
  it("turns stored so'm back into dollars", () => {
    expect(somToUsd(120000, 12000)).toBe(10);
    expect(somToUsd(5, 0)).toBe(0);
    expect(M.moneyText(120000, 12000)).toBe("$10.00");
    expect(M.moneyText(120000, 0)).toBe("120 000 so'm");
  });
  it("reads the limits in dollars, falling back to the so'm ones", () => {
    expect(limitsUsd({ ...ADS_DEFAULTS, daily_limit_usd: 15, monthly_limit_usd: 400 }, 12000)).toEqual({ daily: 15, monthly: 400 });
    expect(limitsUsd({ ...ADS_DEFAULTS, daily_limit: 240000, monthly_limit: 6000000 }, 12000)).toEqual({ daily: 20, monthly: 500 });
    expect(M.limitsSom({ daily_limit_usd: 15, monthly_limit_usd: 400, daily_limit: 1, monthly_limit: 1 }, 12000)).toEqual({ daily: 180000, monthly: 4800000 });
    expect(M.limitsSom({ daily_limit: 200000, monthly_limit: 6000000 }, 12000)).toEqual({ daily: 200000, monthly: 6000000 });
  });
  it("sends the limit alerts in dollars, the rate in so'm", () => {
    const a = SP.limitAlerts({ today: 100000, month: 6000000, activeDaily: 0, dailyLimit: 200000, monthlyLimit: 4800000, daysLeft: 6, rate: 12000 });
    expect(a[0].text).toContain("$500.00 / $400.00");
    expect(a[a.length - 1].text).toContain("1 $ = 12 000 so'm");
  });
});
