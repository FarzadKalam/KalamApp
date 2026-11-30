export type ReportUserIdentityRow = {
  id: string;
  display_name?: string | null;
  lifecycle_state: "active" | "inactive" | "deleted";
  total_count?: number;
};

export const reportIdentityUserId = (input: unknown): string | null => {
  const id = String(input ?? "").trim().replace(/^user[:_]/i, "").toLowerCase();
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ? id : null;
};

export const isReportAssigneeField = (fieldKey: string) =>
  fieldKey === "__workflow_assignee" || fieldKey.endsWith("::__workflow_assignee") || fieldKey.endsWith("____workflow_assignee");

export function formatReportUserIdentity(row: ReportUserIdentityRow): string {
  const rawName = String(row.display_name || "").trim();
  const name = (!reportIdentityUserId(rawName) && rawName
    .replace(/\s*\((?:غیرفعال|غیر فعال|حذف شده|حذف‌شده)\)\s*$/u, "").trim()) || "کاربر بدون نام";
  if (row.lifecycle_state === "deleted") return name + " (حذف‌شده)";
  if (row.lifecycle_state === "inactive") return name + " (غیرفعال)";
  return name;
}

export const isReportUserIdentityField = (field?: {
  type?: string;
  relationConfig?: { targetModule?: string; sourceModules?: ReadonlyArray<{ targetModule?: string }> };
  multiRelationConfig?: { targetModule?: string; sourceModules?: ReadonlyArray<{ targetModule?: string }> };
} | null) => {
  if (field?.type === "user") return true;
  if (field?.type !== "relation" && field?.type !== "multi_relation") return false;
  const relation = field.multiRelationConfig || field.relationConfig;
  const sources = relation?.sourceModules?.length ? relation.sourceModules : [relation];
  return sources.every(source => ["profiles", "users"].includes(source?.targetModule || ""));
};
