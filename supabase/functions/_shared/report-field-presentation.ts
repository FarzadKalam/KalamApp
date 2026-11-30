export type ReportFieldPresentation = {
  type?: string;
  options?: ReadonlyArray<{ value: unknown; label?: unknown; labels?: { fa?: string }; label_fa?: string }>;
  dynamicOptionsCategory?: string;
  dynamic_options_category?: string;
  relationConfig?: { targetModule?: string; targetField?: string; sourceModules?: ReadonlyArray<{ targetModule?: string; targetField?: string }> };
  multiRelationConfig?: ReportFieldPresentation["relationConfig"];
};

const internalId = /^(?:(?:user|role)[:_])?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const persianText = /[آ-ی]/;
const choiceTypes = new Set(["select", "status", "multi_select", "checklist"]);
const relationTypes = new Set(["relation", "multi_relation", "user", "tags"]);
const jalaliDateFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
});
const jalaliDateTimeFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const reportNumberFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 4 });
export const isReportRelationType = (type: string) => relationTypes.has(type);
export const isReportRecordId = (value: unknown) => typeof value === "string" && internalId.test(value.trim());
export const reportDigits = (value: unknown) => String(value ?? "").replace(/[0-9]/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
const asText = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";

export const formatReportMetricValue = (value: unknown, type = "number", currencyLabel = "") => {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "—";
  return type === "price" || type === "percentage"
    ? formatReportFieldValue({ type }, amount, undefined, currencyLabel)
    : reportNumberFormatter.format(amount);
};

export function reportLookupValue(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const entry = value as Record<string, unknown>;
  return entry.value ?? entry.id ?? entry.record_id ?? null;
}

export function reportOptionLabel(options: ReportFieldPresentation["options"], value: unknown) {
  const key = asText(reportLookupValue(value));
  if (!key) return "";
  const option = options?.find(item => asText(item.value) === key);
  const label = asText(option?.labels?.fa || option?.label_fa || option?.label);
  return label && !internalId.test(label) ? label : "";
}

export function reportValueItems(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim().startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch { /* Keep text that happens to begin with a bracket. */ }
  }
  return [value];
}

const formatReportDate = (value: unknown, includeTime: boolean) => {
  const raw = asText(value);
  if (/^1[2345]\d{2}[/-]\d{1,2}[/-]\d{1,2}(?:\s|$)/.test(raw)) return reportDigits(raw);
  if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(raw)) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return (includeTime ? jalaliDateTimeFormatter : jalaliDateFormatter).format(date).replace("،", "");
};

export function formatReportFieldValue(
  field: ReportFieldPresentation | undefined,
  value: unknown,
  lookupLabel?: (value: unknown) => string | null | undefined,
  currencyLabel = "",
): string {
  const type = field?.type || "";
  const isChoice = choiceTypes.has(type) || !!(field?.dynamicOptionsCategory || field?.dynamic_options_category);
  const items = isChoice || relationTypes.has(type) || Array.isArray(value)
    ? reportValueItems(value) : [value];
  const output = items.map(item => {
    if (item === null || item === undefined || item === "") return "";
    const key = reportLookupValue(item);
    const text = asText(key);
    const node = item && typeof item === "object" ? item as Record<string, unknown> : null;
    const embedded = asText(node?.label || node?.title || node?.name || node?.full_name || node?.system_code);
    const option = reportOptionLabel(field?.options, key) || asText(lookupLabel?.(key)) || embedded;
    if (option && !internalId.test(option) && (!isChoice || option !== text || persianText.test(option))) return reportDigits(option);
    if (isChoice) return persianText.test(text) ? reportDigits(text) : type === "status" ? "وضعیت ثبت‌شده" : "گزینهٔ ثبت‌شده";
    if (relationTypes.has(type)) {
      if (typeof item === "boolean" || /^(true|false|null|undefined)$/i.test(text)) return "";
      if (text && !internalId.test(text)) return reportDigits(text);
      return type === "user" ? "کاربر مرتبط" : type === "tags" ? "برچسب ثبت‌شده" : "رکورد مرتبط";
    }
    if (type === "checkbox") {
      if (item === true || item === 1 || /^(true|1|yes|on)$/i.test(text)) return "بله";
      if (item === false || item === 0 || /^(false|0|no|off)$/i.test(text)) return "خیر";
      return "";
    }
    if (type === "date" || type === "datetime") return formatReportDate(item, type === "datetime");
    if (type === "percentage_or_amount") {
      const amount = asText(node?.value ?? node?.amount ?? item);
      if ((node?.type || node?.unit) === "percent") return amount ? `${reportDigits(amount)}٪` : "";
      return formatReportFieldValue({ type: "price" }, amount, undefined, currencyLabel);
    }
    if (type === "price" || type === "percentage") {
      const amount = Number(text.replaceAll(",", ""));
      if (!text || !Number.isFinite(amount)) return "";
      const localized = reportNumberFormatter.format(amount);
      return type === "percentage" ? `${localized}٪` : [localized, currencyLabel].filter(Boolean).join(" ");
    }
    return text && !internalId.test(text) ? reportDigits(text) : "";
  });
  return output.filter(Boolean).join("، ") || "—";
}
