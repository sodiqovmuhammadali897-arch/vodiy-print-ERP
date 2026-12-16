import { describe, expect, it } from "vitest";
import { appCheckKey } from "../src/lib/appCheck";

describe("appCheckKey", () => {
  it("is off without a key", () => {
    expect(appCheckKey(undefined, "printvodiy.uz")).toBeNull();
    expect(appCheckKey("  ", "printvodiy.uz")).toBeNull();
  });
  it("uses the build key on the site", () => {
    expect(appCheckKey("6Labc", "printvodiy.uz")).toBe("6Labc");
  });
  it("stays off on local test pages", () => {
    expect(appCheckKey("6Labc", "localhost")).toBeNull();
    expect(appCheckKey("6Labc", "127.0.0.1")).toBeNull();
  });
});
