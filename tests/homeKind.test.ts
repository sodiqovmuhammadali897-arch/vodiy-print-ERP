import { describe, expect, it } from "vitest";
import { homeKind } from "../src/lib/homeKind";
import { buildProdRows } from "../src/lib/productionBoard";
import type { Order, OrderProduct } from "../src/lib/types";

describe("homeKind", () => {
  it("gives the company totals only to an admin who is not a manager account", () => {
    expect(homeKind({ role: "admin" })).toBe("owner");
    expect(homeKind({ role: "admin", report_manager_id: "m1" })).toBe("seller");
    expect(homeKind({ role: "staff" })).toBe("work");
  });
  it("follows Lavozim first, then the Managerlar link", () => {
    expect(homeKind({ role: "staff", position: "sales" })).toBe("seller");
    expect(homeKind({ role: "staff", position: "sales", report_manager_id: "m1" })).toBe("seller");
    expect(homeKind({ role: "staff", position: "production", report_manager_id: "m1" })).toBe("work");
    expect(homeKind({ role: "staff", position: "printer" })).toBe("work");
    expect(homeKind({ role: "staff", report_manager_id: "m1" })).toBe("seller");
    expect(homeKind(null)).toBe("work");
  });
});

describe("buildProdRows", () => {
  it("leaves out lines of delivered and cancelled orders", () => {
    const order = (id: string, status: Order["status"]) => ({ id, status, order_number: id, deadline: null }) as unknown as Order;
    const line = (id: string, order_id: string) => ({ id, order_id, product_name: "Paket" }) as unknown as OrderProduct;
    const rows = buildProdRows(
      [line("a", "o1"), line("b", "o2"), line("c", "o3"), line("d", "none")],
      [order("o1", "production"), order("o2", "delivered"), order("o3", "cancelled")],
      [],
      () => "",
    );
    expect(rows.map((r) => r.id)).toEqual(["a"]);
    expect(rows[0].status).toBe("new");
  });
});
