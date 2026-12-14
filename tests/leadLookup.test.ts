import { describe, expect, it, vi } from "vitest";
vi.mock("../src/lib/firebase", () => ({ db: {}, auth: {} }));
import { pickByPhone } from "../src/lib/leadLookup";
import { leadNumberFrom } from "../src/lib/numbering";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const P = require("../meta-webhook/phoneLeads");

const L = (id: string, phone: string, status: string, created_at: string, extra: Record<string, unknown> = {}) =>
  ({ id, phone, status, created_at, lead_number: `LID-${id}`, assigned_to_email: "", assigned_to_name: "", full_name: "Ali", brand: "B", ...extra }) as never;

describe("which lead a phone has", () => {
  const leads = [L("1", "+998 90 123 45 67", "lost", "2026-11-01"), L("2", "901234567", "accepted", "2026-10-01"), L("3", "901234567", "lost", "2026-12-01")];
  it("an open lead first, else the newest — the same on app and server", () => {
    expect(pickByPhone(leads, "901234567")?.id).toBe("2");
    expect(P.indexByPhone(leads).get("901234567").id).toBe("2");
    expect(pickByPhone([leads[0], leads[2]], "901234567")?.id).toBe("3");
  });
  it("the server names the customer only to whom may see the lead", () => {
    const mine = { ...leads[1], assigned_to_email: "a@x.uz", assigned_to_name: "Nuriddin" };
    expect(P.rowFor(mine, { email: "a@x.uz", role: "staff" }).full_name).toBe("Ali");
    expect(P.rowFor(mine, { email: "b@x.uz", role: "staff" }).full_name).toBeUndefined();
    expect(P.rowFor(mine, { email: "b@x.uz", role: "staff" }).assigned_to_name).toBe("Nuriddin");
    expect(P.rowFor(mine, { email: "o@x.uz", role: "admin" }).brand).toBe("B");
    expect(P.rowFor(leads[1], { email: "b@x.uz", role: "staff" }).full_name).toBe("Ali");
  });
  it("lead numbers never go backwards", () => {
    expect(leadNumberFrom(1250, 0)).toBe(1251);
    expect(leadNumberFrom(1250, 1260)).toBe(1261);
    expect(leadNumberFrom(0, 0)).toBe(1);
  });
});
