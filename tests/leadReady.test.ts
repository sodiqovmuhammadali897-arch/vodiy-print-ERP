import { describe, expect, it } from "vitest";
import { customerNameProblem, isPlaceholderName, leadMissing, missingText } from "../src/lib/leadReady";

describe("a lead becomes an order only with the customer's details", () => {
  it("knows names that name nobody", () => {
    for (const n of ["", "  ", "Noma'lum (qo'ng'iroq)", "Nomaʼlum", "Avtokontakt +998947555456", "Автоконтакт", "+998 94 755 54 56", "998901234567", "Без имени"]) expect(isPlaceholderName(n)).toBe(true);
    for (const n of ["Akmal Karimov", "Nodira", "«Asia Textile» Dilshod", "Nomoz"]) expect(isPlaceholderName(n)).toBe(false);
  });
  it("lists what is missing, in form order", () => {
    expect(leadMissing({ full_name: "Noma'lum (qo'ng'iroq)", phone: "+998901234567" })).toEqual(["full_name", "region", "product_types"]);
    expect(missingText(leadMissing({ full_name: "Akmal", phone: "12345" , region: "Farg'ona", product_types: [] }))).toBe("Telefon, Mahsulot");
    expect(leadMissing({ full_name: "Akmal", phone: "+998 90 123 45 67", region: "Farg'ona", product_types: ["Paket"] })).toEqual([]);
    expect(leadMissing({ full_name: "Akmal", phone: "901234567", region: "Farg'ona", interested_product_name: "Bloknot" })).toEqual([]);
  });
  it("a new order or a draft made real needs a customer with a real name", () => {
    const bad = { first_name: "Avtokontakt", last_name: "+998947555456" };
    expect(customerNameProblem(bad, { asDraft: false, isNew: true, wasDraft: false })).toMatch(/ismi yozilmagan/);
    expect(customerNameProblem(bad, { asDraft: false, isNew: false, wasDraft: true })).toMatch(/ismi yozilmagan/);
    expect(customerNameProblem(bad, { asDraft: true, isNew: true, wasDraft: false })).toBeNull();
    expect(customerNameProblem(bad, { asDraft: false, isNew: false, wasDraft: false })).toBeNull();
    expect(customerNameProblem({ first_name: "Akmal", last_name: "" }, { asDraft: false, isNew: true, wasDraft: false })).toBeNull();
  });
});
