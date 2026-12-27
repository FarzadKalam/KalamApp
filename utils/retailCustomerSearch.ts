import { digitsToEnglish } from "./persianSearchText";

export function retailCustomerQuery(input: string) {
  const text = digitsToEnglish(input).trim();
  const numeric = /^\+?[\d ()-]+$/.test(text);
  const digits = numeric ? text.replace(/\D/g, "") : "";
  const local = digits.replace(/^(?:0098|98)(?=9)/, "0").replace(/^9(?=\d{9}$)/, "09");
  const exact = /^09\d{9}$/.test(local);
  const terms = numeric && local.startsWith("09")
    ? [local, "98" + local.slice(1), "+98" + local.slice(1), "0098" + local.slice(1), local.slice(1)]
    : [numeric ? digits : text];
  return { numeric, exact, terms, mobile: exact ? local : numeric ? text : "",
    searchable: numeric ? digits.length >= 3 : text.length >= 2 };
}

export type RetailCustomer = {
  id: string; full_name: string; first_name: string; last_name: string; prefix: string;
  mobile_1: string; mobile_2: string; business_name: string;
  updated_at: string; last_purchase_date: string; purchase_count: number;
};

export function rankRetailCustomers(rows: RetailCustomer[], now = Date.now()) {
  const score = (row: RetailCustomer) => {
    const recent = Math.max(Date.parse(row.updated_at) || 0, Date.parse(row.last_purchase_date) || 0);
    const days = Math.max(0, (now - recent) / 86400000);
    return Math.log2(1 + Math.max(0, Number(row.purchase_count) || 0)) - Math.log2(1 + days);
  };
  return [...rows].sort((a, b) => score(b) - score(a));
}
