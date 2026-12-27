import { useEffect, useState } from "react";
import { Input } from "antd";
import { supabase } from "../../supabaseClient";
import { buildRelationTextSearchPredicates } from "../../utils/relationOptions";
import { rankRetailCustomers, retailCustomerQuery, type RetailCustomer } from "../../utils/retailCustomerSearch";

export default function RetailCustomerPicker({ orgId, initial, selected, onPending, onNew, onSelect }: {
  orgId?: string; initial: string; selected: boolean;
  onPending: (value: string) => void;
  onNew: (mobile: string) => void;
  onSelect: (row: RetailCustomer) => void;
}) {
  const [customerInput, setInput] = useState(initial);
  const [customerLookupState, setCustomerLookupState] = useState<
    "idle" | "looking" | "new" | "error"
  >("idle");
  const [customers, setCustomers] = useState<RetailCustomer[]>([]);
  const chooseCustomer = (row: RetailCustomer) => {
    setInput(row.mobile_1 || row.mobile_2 || row.full_name || row.business_name || "");
    onSelect(row);
  };
  useEffect(() => {
    setCustomers([]);
    setCustomerLookupState("idle");
    const query = retailCustomerQuery(customerInput);
    if (!orgId || selected || !query.searchable) return;
    const controller = new AbortController();
    setCustomerLookupState("looking");
    const timer = window.setTimeout(async () => {
      const fields = query.numeric ? ["mobile_1", "mobile_2"] : ["full_name", "first_name", "last_name", "business_name"];
      const terms = query.numeric ? [query.terms[query.terms.length - 1]] : query.terms;
      const predicates = query.exact
        ? fields.map(field => field + ".in.(" + query.terms.join(",") + ")")
        : [...new Set(terms.flatMap(term => buildRelationTextSearchPredicates(fields, term)))];
      if (!predicates.length) { setCustomerLookupState("idle"); return; }
      const { data, error } = await supabase.from("customers")
        .select("id,full_name,prefix,first_name,last_name,business_name,mobile_1,mobile_2,updated_at,last_purchase_date,purchase_count")
        .eq("org_id", orgId).or(predicates.join(","))
        .order("updated_at", { ascending: false }).order("purchase_count", { ascending: false })
        .limit(60).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) { setCustomerLookupState("error"); return; }
      const rows = rankRetailCustomers(data || []);
      if (query.exact && rows.length === 1) chooseCustomer(rows[0]);
      else if (query.exact && !rows.length) onNew(query.mobile);
      else setCustomers(rows.slice(0, 10));
      setCustomerLookupState(rows.length ? "idle" : "new");
    }, query.exact ? 0 : 120);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [orgId, selected, customerInput]);

  return (
    <div className="min-w-0 space-y-1">
      <Input allowClear placeholder="شماره تماس، نام مشتری یا کسب‌وکار" value={customerInput}
        onChange={({ target: { value } }) => {
          setInput(value);
          setCustomers([]);
          setCustomerLookupState("idle");
          onPending(value);
        }} />
      {selected && <span className="text-xs text-emerald-600">مشتری موجود انتخاب شد.</span>}
      {customerLookupState === "looking" && <span role="status" className="text-xs">در حال جستجو…</span>}
      {customerLookupState === "error" && <span role="alert">جستجوی مشتری انجام نشد. دوباره تلاش کنید.</span>}
      {customerLookupState === "new" && <span className="text-xs">{retailCustomerQuery(customerInput).exact
        ? "شماره ثبت نشده است. برای ثبت مشتری جدید نام و نام خانوادگی را وارد کنید."
        : "مشتری پیدا نشد. برای ثبت مشتری جدید شمارهٔ کامل را وارد کنید."}</span>}
      {!selected && customers.length > 0 && (
        <div className="max-h-56 overflow-y-auto divide-y rounded-xl border dark:divide-slate-700 dark:border-slate-700">
          {customers.map(row => (
            <button type="button" key={row.id} onClick={() => chooseCustomer(row)}
              className="flex w-full flex-wrap items-center justify-between gap-2 p-3 text-start hover:bg-slate-50 dark:hover:bg-slate-800">
              <span>{row.full_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.business_name || "بدون نام"}</span>
              <span dir="ltr" className="text-xs">{[row.mobile_1, row.mobile_2].filter(Boolean).join(" / ")}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
