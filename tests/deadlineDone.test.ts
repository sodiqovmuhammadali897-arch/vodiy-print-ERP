import { describe, expect, it } from "vitest";
import { deadlineDone } from "../src/lib/orderConstants";

describe("deadlineDone", () => {
  it("stops lateness once the order is ready or later", () => {
    for (const s of ["ready", "ready_to_deliver", "delivered", "closed", "cancelled"]) expect(deadlineDone(s)).toBe(true);
  });
  it("keeps lateness for orders still in work", () => {
    for (const s of ["new", "design", "production", "quality_control", "", null, undefined]) expect(deadlineDone(s)).toBe(false);
  });
});
