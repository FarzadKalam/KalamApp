import { expect, it } from "vitest";
import { retailCustomerQuery, rankRetailCustomers, type RetailCustomer } from "./retailCustomerSearch";

it("searches names without treating them as phone numbers", () => {
  expect(retailCustomerQuery("رضا").searchable).toBe(true);
  expect(retailCustomerQuery("رضا ۲").mobile).toBe("");
  expect(retailCustomerQuery("09").searchable).toBe(false);
  expect(retailCustomerQuery("۰۹۱").terms).toContain("9891");
});
it("recognizes exact international and Persian mobile numbers", () => {
  for (const text of ["۰۹۱۲۳۴۵۶۷۸۹", "+98 912 345 6789", "00989123456789"]) {
    expect(retailCustomerQuery(text)).toMatchObject({ exact: true, mobile: "09123456789" });
  }
});
it("balances recent activity and repeated purchases", () => {
  const rows = [
    { id: "old", updated_at: "2025-01-01", purchase_count: 2 },
    { id: "recent", updated_at: "2026-01-01", purchase_count: 0 },
    { id: "repeat", last_purchase_date: "2025-12-31", purchase_count: 10 },
  ] as RetailCustomer[];
  expect(rankRetailCustomers(rows, Date.parse("2026-01-01")).map(row => row.id)).toEqual(["repeat","recent","old"]);
});
