// @ts-nocheck
// مسیر سروری واکشی و فیلتر هدف‌ها. ارزیابی شرط‌ها از همان قرارداد مشترک
// workflow-interval-runner استفاده می‌کند تا نتیجهٔ اهداف و گردش‌کارها هم‌معنا باشد.

import {
  evaluateWorkflowConditionCollectionWithResolver,
  evaluateWorkflowConditionWithResolver,
} from "./_runtime-deps/workflowConditionRuntime.ts";
import { getConditionRecordField, getTableRowRelationId } from "./_runtime-deps/recordRuntime.ts";
import { loadOrgPlanAccess } from "../_shared/org-plan-access.ts";
import { TASK_TYPE_FIELD_RUNTIME_CONFIG } from "./_runtime-deps/taskRuntimeCatalog.ts";
import { REPORT_FIELD_CATALOG, REPORT_FINANCIAL_LABELS } from "../_shared/report-field-catalog.generated.ts";
import { formatReportFieldValue, reportLookupValue, reportOptionLabel, reportValueItems } from "../_shared/report-field-presentation.ts";
import { formatReportUserIdentity, isReportAssigneeField, isReportUserIdentityField, reportIdentityUserId, type ReportUserIdentityRow } from "../_shared/report-user-identity.ts";
import {
  getOfficialCalendarEventsForDate,
  isFridayAtTehranDate,
} from "../_shared/persian-calendar-resolver.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, payload: Record<string, unknown>) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "X-Kalam-Function-Build": "goal-progress-2026-11-30-report-labels",
    },
  });

const PAGE_SIZE = 1000;
const ROW_CACHE_TTL_MS = 60_000;
const ROW_CACHE_MAX_ENTRIES = 240;
const rowCache = new Map<string, { expiresAt: number; rows: any[] }>();
const rowPromises = new Map<string, Promise<any[]>>();
type ReportLabelCache<T> = Map<string, { expiresAt: number; value: Promise<T> }>;
const orgModuleFieldConfigCache: ReportLabelCache<{ fields: Map<string, any>; tableFields: Map<string, any> }> = new Map();
const dynamicOptionLabelCache: ReportLabelCache<string | null> = new Map();
const dynamicOptionValueCache: ReportLabelCache<string | null> = new Map();
const identityLabelCache: ReportLabelCache<string | null> = new Map();

const readReportLabelCache = <T>(cache: ReportLabelCache<T>, key: string, load: () => Promise<T>) => {
  const existing = cache.get(key);
  if (existing && existing.expiresAt > Date.now()) return existing.value;
  const value = load();
  cache.set(key, { expiresAt: Date.now() + ROW_CACHE_TTL_MS, value });
  if (cache.size > 1000) cache.delete(cache.keys().next().value!);
  return value;
};

const safeTableName = (value: unknown) =>
  /^[a-z][a-z0-9_]*$/.test(String(value || "").trim());
const safeRecordId = (value: unknown) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "").trim(),
  );
const safeColumns = (value: unknown) =>
  String(value || "")
    .split(",")
    .map((column) => column.trim())
    .filter((column) => /^[A-Za-z][A-Za-z0-9_]*$/.test(column));

// «نوع فعالیت» ستونی واقعی و scalar در جدول tasks است. آن را تنها برای
// شرطِ ALL به PostgREST می‌سپاریم؛ شرط‌های مجازی/رابطه‌ای همچنان با همان
// evaluator مشترک بررسی می‌شوند تا نتیجهٔ اهداف و گزارش‌ها از هم جدا نشود.
// بیش از یک شرط را عمداً به SQL تبدیل نمی‌کنیم، چون تفسیر تقاطعِ گزینه‌های
// پویا باید دقیقاً در runtime واحد باقی بماند.
const getSafeTaskTypePrefilter = (moduleId: unknown, conditions: unknown) => {
  if (String(moduleId || "").trim() !== "tasks" || !Array.isArray(conditions)) return [];
  const matching = conditions.filter((condition: any) =>
    String(condition?.field || "").trim() === "task_type"
    && ["eq", "in"].includes(String(condition?.operator || "eq").trim()),
  );
  if (matching.length !== 1) return [];
  const condition = matching[0] || {};
  const rawValues = String(condition?.operator || "eq").trim() === "in"
    ? condition?.value
    : [condition?.value];
  if (!Array.isArray(rawValues)) return [];
  const values = Array.from(new Set(rawValues
    .map((value) => String(value ?? "").trim())
    .filter((value) => value.length > 0 && value.length <= 160)))
    .slice(0, 25);
  return values;
};

const getSafeTaskAssigneePrefilter = (moduleId: unknown, conditions: unknown) => {
  if (String(moduleId || "").trim() !== "tasks" || !Array.isArray(conditions)) return null;
  const matching = conditions.filter((condition: any) =>
    String(condition?.field || "").trim() === "__workflow_assignee"
    && String(condition?.operator || "eq").trim() === "eq",
  );
  if (matching.length !== 1) return null;
  const [kind, id] = String(matching[0]?.value || "").trim().split(":", 2);
  return (kind === "user" || kind === "role") && safeRecordId(id)
    ? { kind, id }
    : null;
};

const toPostgrestInFilter = (values: string[]) =>
  `in.(${values.map((value) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")})`;

const toEnglishDigits = (value: unknown) =>
  String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
const getHolidayEvents = async (value: unknown): Promise<any[]> => {
  const lookup = await getOfficialCalendarEventsForDate(value);
  return lookup.events;
};
const occasionValues = (value: any): string[] =>
  (Array.isArray(value) ? value : [value])
    .flatMap((item) =>
      item && typeof item === "object"
        ? [item.value, item.label, item.title, item.event]
        : [item],
    )
    .map((item) => toEnglishDigits(item).trim().toLocaleLowerCase("fa-IR"))
    .filter(Boolean);
const dateHasOccasion = async (value: unknown, expected: unknown) => {
  const values = occasionValues(expected);
  if (values.length === 0) return false;
  const titles = (await getHolidayEvents(value))
    .map((event) =>
      toEnglishDigits(event?.event).trim().toLocaleLowerCase("fa-IR"),
    )
    .filter(Boolean);
  return titles.some((title) =>
    values.some(
      (candidate) =>
        title === candidate ||
        title.includes(candidate) ||
        candidate.includes(title),
    ),
  );
};

const WORKFLOW_RELATED_FIELD_PREFIX = "__workflow_related__";
const WORKFLOW_MULTI_RELATION_PREFIX = "__workflow_multi_relation__";
const PROCESS_LINKED_FIELD_PREFIX = "__linked__";
const TASK_PROCESS_FIELD_PREFIX = "__report_task_process_field__";
const SURVEY_TEMPLATE_FIELD_PREFIX = "__survey_template__::";
const REPORT_TABLE_FIELD_PREFIX = "__report_table_field__";
const REPORT_TABLE_RELATION_FIELD_PREFIX = "__report_table_relation_field__";

const getOrgModuleFieldConfigs = async (
  url: string,
  headers: Record<string, string>,
  orgId: string,
  moduleId: string,
) => {
  const cacheKey = `${orgId}:${moduleId}`;
  return readReportLabelCache(orgModuleFieldConfigCache, cacheKey, async () => {
      const query = new URL(`${url}/rest/v1/integration_settings`);
      query.searchParams.set("select", "settings");
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("connection_type", "eq.module_settings");
      query.searchParams.set("is_active", "eq.true");
      query.searchParams.set("order", "updated_at.desc");
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers });
      const settings = response.ok ? (await response.json())?.[0]?.settings : null;
      const schema = settings?.modules?.[moduleId]?.schema || {};
      const fields = Array.isArray(schema?.fields) ? schema.fields : [];
      const blocks = Array.isArray(schema?.blocks) ? schema.blocks : [];
      const tableFields = new Map(blocks.flatMap((block: any) =>
        (Array.isArray(block?.tableColumns) ? block.tableColumns : []).map((field: any) => [
          `${String(block?.id || "").trim()}::${String(field?.key || "").trim()}`,
          field,
        ] as const)
      ).filter(([fieldKey]) => fieldKey !== "::"));
      return {
        fields: new Map(fields
        .map((field: any) => [String(field?.key || "").trim(), field] as const)
        .filter(([fieldKey]) => !!fieldKey)),
        tableFields,
      };
  });
};

const getDynamicOptionLabel = async (
  url: string,
  headers: Record<string, string>,
  orgId: string,
  category: string,
  value: unknown,
) => {
  const normalizedValue = String(value ?? "").trim();
  if (!orgId || !category || !normalizedValue) return null;
  const cacheKey = `${orgId}:${category}:${normalizedValue}`;
  return readReportLabelCache(dynamicOptionLabelCache, cacheKey, async () => {
      const query = new URL(`${url}/rest/v1/dynamic_options`);
      query.searchParams.set("select", "label");
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("category", `eq.${category}`);
      query.searchParams.set("value", `eq.${normalizedValue}`);
      query.searchParams.set("order", "is_active.desc");
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers });
      return response.ok ? String((await response.json())?.[0]?.label || "").trim() || null : null;
  });
};

const getDynamicOptionValueByLabel = async (
  url: string,
  headers: Record<string, string>,
  orgId: string,
  category: string,
  label: unknown,
) => {
  const normalizedLabel = String(label ?? "").trim();
  if (!orgId || !category || !normalizedLabel) return null;
  const cacheKey = `${orgId}:${category}:label:${normalizedLabel}`;
  return readReportLabelCache(dynamicOptionValueCache, cacheKey, async () => {
      const query = new URL(`${url}/rest/v1/dynamic_options`);
      query.searchParams.set("select", "value");
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("category", `eq.${category}`);
      query.searchParams.set("label", `eq.${normalizedLabel}`);
      query.searchParams.set("is_active", "eq.true");
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers });
      return response.ok ? String((await response.json())?.[0]?.value || "").trim() || null : null;
  });
};

const getIdentityLabel = async (
  url: string,
  headers: Record<string, string>,
  orgId: string,
  identity: unknown,
) => {
  const token = String(identity ?? "").trim();
  const [kind, id] = token.split(":", 2);
  if ((kind !== "user" && kind !== "role") || !safeRecordId(id)) return null;
  const cacheKey = `${orgId}:${token}`;
  return readReportLabelCache(identityLabelCache, cacheKey, async () => {
      if (kind === "user") {
        const response = await fetch(`${url}/rest/v1/rpc/get_report_user_identities`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ p_user_ids: [id], p_org_id: orgId }),
        });
        const identity = response.ok ? (await response.json())?.[0] as ReportUserIdentityRow | undefined : undefined;
        return identity ? formatReportUserIdentity(identity) : null;
      }
      const query = new URL(`${url}/rest/v1/org_roles`);
      query.searchParams.set("select", "title");
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("id", `eq.${id}`);
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers });
      const row = response.ok ? (await response.json())?.[0] : null;
      return String(row?.title || "").trim() || null;
  });
};

const parseLooseObject = (value: any): Record<string, any> => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};
const normalizeTaskStatusConditionForRecord = (condition: any, record: any) => {
  if (String(condition?.field || "").trim() !== "status") return condition;
  const recurrence = parseLooseObject(record?.recurrence_info);
  const options = Array.isArray(recurrence?.process_task_status_options)
    ? recurrence.process_task_status_options
    : [];
  const resolve = (candidate: any) => {
    const raw = String(candidate ?? "").trim();
    if (!raw) return candidate;
    const match = options.find((option: any) => (
      String(option?.value || "").trim() === raw
      || String(option?.label || "").trim() === raw
    ));
    return match?.value ?? candidate;
  };
  const rawValue = condition?.value;
  return { ...condition, value: Array.isArray(rawValue) ? rawValue.map(resolve) : resolve(rawValue) };
};

const getFieldValue = (
  record: Record<string, any> | null | undefined,
  field: string,
) => {
  if (!record) return null;
  if (Object.prototype.hasOwnProperty.call(record, field)) return record[field];
  return field.split(".").reduce((value, key) => value?.[key], record as any);
};
const parseRelatedField = (value: string) => {
  const parts = String(value || "")
    .trim()
    .startsWith(WORKFLOW_RELATED_FIELD_PREFIX)
    ? String(value).slice(WORKFLOW_RELATED_FIELD_PREFIX.length).split("::")
    : [];
  return parts.length >= 3 && parts.every(Boolean)
    ? {
        relationFieldKey: parts[0],
        targetModuleId: parts[1],
        targetFieldKey: parts[2],
      }
    : null;
};
const parseMultiRelationField = (value: string) => {
  const parts = String(value || "")
    .trim()
    .startsWith(WORKFLOW_MULTI_RELATION_PREFIX)
    ? String(value).slice(WORKFLOW_MULTI_RELATION_PREFIX.length).split("::")
    : [];
  return parts.length >= 3 && parts.every(Boolean)
    ? { fieldKey: parts[0], targetModuleId: parts[1], targetFieldKey: parts[2] }
    : null;
};
const normalizeIds = (value: any): string[] => {
  if (Array.isArray(value)) return value.flatMap(normalizeIds);
  if (value && typeof value === "object")
    return [value.id, value.value, value.record_id].map(String).filter(Boolean);
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      return normalizeIds(JSON.parse(value));
    } catch {
      /* direct id below */
    }
  }
  return value === null || value === undefined || value === ""
    ? []
    : [String(value)];
};
const parseObject = (value: any): Record<string, any> => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return {};
};
const resolveTable = (moduleId: string) =>
  (
    ({
      productBundles: "product_bundles",
      purchaseInvoices: "purchase_invoices",
      priceLists: "price_lists",
      marketingLeads: "marketing_leads",
      deliveryForms: "delivery_forms",
      salesCatalog: "sales_catalog",
      stockTransfers: "stock_transfers",
      productionBOM: "production_bom",
      productionOrders: "production_orders",
      productionGroupOrders: "production_group_orders",
      fiscalYears: "fiscal_years",
      chartOfAccounts: "chart_of_accounts",
      journalEntries: "journal_entries",
      accountingEventRules: "accounting_event_rules",
      costCenters: "cost_centers",
      cashBoxes: "cash_boxes",
      bankAccounts: "bank_accounts",
      pettyFunds: "petty_funds",
      cashBankOperations: "cash_bank_operations",
      expenseDocuments: "expense_documents",
      attendanceLogs: "attendance_logs",
      workSchedules: "work_schedules",
      leaveRequests: "leave_requests",
      overtimeRequests: "overtime_requests",
      missionRequests: "mission_requests",
      employeeAdvances: "employee_advances",
      employeeBonusRequests: "employee_bonus_requests",
      employeePenaltyRequests: "employee_penalty_requests",
      employeeContracts: "employee_contracts",
      jobDescriptions: "job_descriptions",
      payrollSlips: "payroll_slips",
      recruitmentApplicants: "recruitment_applicants",
      processTemplates: "process_templates",
      processRuns: "process_runs",
      webForms: "web_forms",
      secretariatDocuments: "secretariat_documents",
      smsDeliveryReports: "sms_delivery_reports",
      voipCallReports: "voip_call_reports",
      automationExecutionReports: "automation_execution_reports",
      counterpartyBotGroups: "counterparty_bot_groups",
    }) as Record<string, string>
  )[moduleId] || moduleId;

const getConditionResolver = ({ url, headers, orgId, moduleId, rowRelationHeaders = headers }: any) => {
  const relatedCache = new Map<string, Promise<Record<string, any> | null>>();
  const tagCache = new Map<string, Promise<string[]>>();
  const processLinkCache = new Map<string, Promise<string | null>>();
  const serviceRoleKey = String(
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  ).trim();
  const internalHeaders = serviceRoleKey
    ? { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` }
    : headers;
  let planAccess: ReturnType<typeof loadOrgPlanAccess> | undefined;
  const rowFieldCache = new Map<string, Promise<unknown>>();
  const rowFieldPermissionCache = new Map<string, Promise<boolean>>();
  const canReadRowField = (targetModule: string, targetField: string) => {
    if (serviceRoleKey && rowRelationHeaders.authorization === `Bearer ${serviceRoleKey}`) return true;
    const key = `${targetModule}:${targetField}`;
    if (!rowFieldPermissionCache.has(key)) rowFieldPermissionCache.set(key, (async () => {
      const result = await fetch(`${url}/rest/v1/rpc/current_user_can_module_field`, {
        method: "POST",
        headers: { ...rowRelationHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ p_module: targetModule, p_action: "view", p_field: targetField }),
      });
      return result.ok && await result.json() === true;
    })());
    return rowFieldPermissionCache.get(key);
  };
  const resolveTableRowValue = async (field: string, row: Record<string, unknown>) => {
    const related = parseRelatedField(field);
    if (!related) return getConditionRecordField(row, field);
    const { targetModuleId, relationFieldKey, targetFieldKey } = related;
    const table = resolveTable(targetModuleId);
    const id = getTableRowRelationId(row, relationFieldKey, targetModuleId);
    if (!id || !orgId || !safeTableName(table) || !safeTableName(targetFieldKey)) return undefined;
    if (targetModuleId === "billboards" || targetModuleId === "reservations") {
      planAccess ??= loadOrgPlanAccess(url, serviceRoleKey, orgId);
      const access = await planAccess;
      if (!access.available || access.enabledModules?.[targetModuleId] !== true) return undefined;
    }
    if (!await canReadRowField(targetModuleId, targetFieldKey)) return undefined;
    const cacheKey = `${table}:${id}:${targetFieldKey}`;
    if (!rowFieldCache.has(cacheKey)) rowFieldCache.set(cacheKey, (async () => {
      const query = new URL(`${url}/rest/v1/${table}`);
      query.searchParams.set("select", targetFieldKey);
      query.searchParams.set("id", `eq.${id}`);
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers: rowRelationHeaders });
      return response.ok ? getConditionRecordField((await response.json())?.[0], targetFieldKey) : undefined;
    })());
    return rowFieldCache.get(cacheKey);
  };
  const fetchRelated = (targetModuleId: string, id: string) => {
    const table = resolveTable(targetModuleId);
    const cacheKey = `${table}:${id}`;
    if (!relatedCache.has(cacheKey))
      relatedCache.set(
        cacheKey,
        (async () => {
          if (!safeTableName(table) || !id) return null;
          const query = new URL(`${url}/rest/v1/${table}`);
          query.searchParams.set("select", "*");
          query.searchParams.set("id", `eq.${id}`);
          query.searchParams.set("org_id", `eq.${orgId}`);
          query.searchParams.set("limit", "1");
          const response = await fetch(query, { headers: internalHeaders });
          if (!response.ok) return null;
          return (await response.json())?.[0] || null;
        })(),
      );
    return relatedCache.get(cacheKey)!;
  };
  const fetchTags = (targetModuleId: string, id: string) => {
    const cacheKey = `${targetModuleId}:${id}`;
    if (!tagCache.has(cacheKey))
      tagCache.set(
        cacheKey,
        (async () => {
          if (!targetModuleId || !id) return [];
          const query = new URL(`${url}/rest/v1/record_tags`);
          query.searchParams.set("select", "tag_id");
          query.searchParams.set("module_id", `eq.${targetModuleId}`);
          query.searchParams.set("record_id", `eq.${id}`);
          query.searchParams.set("org_id", `eq.${orgId}`);
          const response = await fetch(query, { headers: internalHeaders });
          if (!response.ok) return [];
          return Array.from(
            new Set(
              (await response.json())
                .map((row: any) => String(row?.tag_id || "").trim())
                .filter(Boolean),
            ),
          );
        })(),
      );
    return tagCache.get(cacheKey)!;
  };
  const assignee = (record: any) =>
    String(record?.assignee_type || "").toLowerCase() === "role" ||
    record?.assignee_role_id
      ? record?.assignee_role_id || record?.assignee_id
        ? `role:${record?.assignee_role_id || record?.assignee_id}`
        : null
      : record?.assignee_id
        ? `user:${record.assignee_id}`
        : null;
  const resolveProcessLinkId = (record: any, linkedModuleId: string) => {
    const recurrence = parseObject(record?.recurrence_info);
    const direct = String(
      parseObject(record?.process_links)?.[linkedModuleId] ||
        parseObject(record?.process_link_map)?.[linkedModuleId] ||
        parseObject(recurrence?.process_links)?.[linkedModuleId] ||
        record?.[`__linked__${linkedModuleId}__id`] ||
        "",
    ).trim();
    const processRunId = String(
      record?.process_run_id || recurrence?.process_run_id || "",
    ).trim();
    if (!processRunId || !linkedModuleId)
      return Promise.resolve(direct || null);
    const cacheKey = `${processRunId}:${linkedModuleId}`;
    if (!processLinkCache.has(cacheKey))
      processLinkCache.set(
        cacheKey,
        (async () => {
          const query = new URL(`${url}/rest/v1/process_run_links`);
          query.searchParams.set("select", "record_id");
          query.searchParams.set("org_id", `eq.${orgId}`);
          query.searchParams.set("process_run_id", `eq.${processRunId}`);
          query.searchParams.set("module_id", `eq.${linkedModuleId}`);
          query.searchParams.set("order", "is_primary.desc,created_at.asc");
          query.searchParams.set("limit", "1");
          const response = await fetch(query, { headers: internalHeaders });
          if (!response.ok) return null;
          return (
            String((await response.json())?.[0]?.record_id || "").trim() || null
          );
        })(),
      );
    return processLinkCache
      .get(cacheKey)!
      .then((canonicalLinkId) => canonicalLinkId || direct || null);
  };
  const resolveTaskProcessField = (fieldKey: string, record: any) => {
    if (!fieldKey.startsWith(TASK_PROCESS_FIELD_PREFIX)) return null;
    const [templateId, processNodeKey, customFieldKey] = fieldKey
      .slice(TASK_PROCESS_FIELD_PREFIX.length)
      .split("::");
    if (!templateId || !processNodeKey || !customFieldKey) return null;
    const recurrence = parseObject(record?.recurrence_info);
    const group = parseObject(recurrence?.process_group);
    const actualTemplateId = String(
      record?.source_template_id || group?.template_id || "",
    ).trim();
    const actualNodeKey = String(
      record?.process_node_key || recurrence?.process_node_key || "",
    ).trim();
    if (actualTemplateId !== templateId || actualNodeKey !== processNodeKey)
      return null;
    const fields = Array.isArray(recurrence?.process_task_custom_fields)
      ? recurrence.process_task_custom_fields
      : [];
    if (
      !fields.some(
        (field: any) => String(field?.key || "").trim() === customFieldKey,
      )
    )
      return null;
    return (
      parseObject(recurrence?.process_task_custom_field_values)?.[
        customFieldKey
      ] ?? null
    );
  };
  const getRuntimeFieldConfig = async (fieldKey: string, record: any) => {
    const tableMatch = fieldKey.startsWith(REPORT_TABLE_FIELD_PREFIX)
      ? fieldKey.slice(REPORT_TABLE_FIELD_PREFIX.length).split("::")
      : null;
    const normalizedFieldKey = tableMatch?.[1] || fieldKey;
    const tableRelationMatch = fieldKey.startsWith(REPORT_TABLE_RELATION_FIELD_PREFIX)
      ? fieldKey.slice(REPORT_TABLE_RELATION_FIELD_PREFIX.length).split("::")
      : null;
    const relatedMatch = fieldKey.startsWith(WORKFLOW_RELATED_FIELD_PREFIX)
      ? fieldKey.slice(WORKFLOW_RELATED_FIELD_PREFIX.length).split("::")
      : fieldKey.startsWith(WORKFLOW_MULTI_RELATION_PREFIX)
        ? fieldKey.slice(WORKFLOW_MULTI_RELATION_PREFIX.length).split("::")
        : null;
    const linkedMatch = fieldKey.match(/^__linked__(.+?)__(.+)$/);
    if (fieldKey.startsWith(TASK_PROCESS_FIELD_PREFIX)) {
      const customFieldKey = fieldKey.slice(TASK_PROCESS_FIELD_PREFIX.length).split("::")[2] || "";
      const recurrence = parseObject(record?.recurrence_info);
      return (Array.isArray(recurrence?.process_task_custom_fields) ? recurrence.process_task_custom_fields : [])
        .find((field: any) => String(field?.key || "").trim() === customFieldKey) || null;
    }
    if (fieldKey.startsWith(SURVEY_TEMPLATE_FIELD_PREFIX)) {
      const key = fieldKey.slice(SURVEY_TEMPLATE_FIELD_PREFIX.length);
      const fields = parseObject(record?.template_schema_snapshot).fields;
      const field = Array.isArray(fields) ? fields.find((item: any) => item.field_key === key) : null;
      if (!field) return null;
      const typeAliases: Record<string, string> = { dropdown: "select", radio: "select", multiselect: "multi_select", boolean: "checkbox", tel: "phone" };
      return {
        type: typeAliases[field.field_type] || field.field_type,
        options: field.options,
        dynamicOptionsCategory: field.config?.dynamic_options_category,
        relationConfig: { targetModule: field.config?.relation_target_module },
      };
    }
    const configModuleId = tableRelationMatch?.[2] || relatedMatch?.[1] || linkedMatch?.[1] || moduleId;
    const configFieldKey = tableRelationMatch?.[3] || relatedMatch?.[2] || linkedMatch?.[2] || normalizedFieldKey;
    const configs = await getOrgModuleFieldConfigs(url, internalHeaders, orgId, configModuleId);
    const base = REPORT_FIELD_CATALOG[configModuleId]?.[tableMatch ? fieldKey : configFieldKey];
    const override = tableMatch ? configs.tableFields.get(tableMatch.join("::")) : configs.fields.get(configFieldKey);
    if (!base && !override) return null;
    return { ...base, ...override,
      dynamicOptionsCategory: override?.dynamicOptionsCategory ?? override?.dynamic_options_category ?? base?.dynamicOptionsCategory,
      options: [...new Map([...(base?.options || []), ...(Array.isArray(override?.options) ? override.options : [])]
        .map((option: any) => [String(option.value), option])).values()],
    };
  };
  const getResolvedRuntimeFieldConfig = async (fieldKey: string, record: any) => {
    const configured = await getRuntimeFieldConfig(fieldKey, record);
    if (moduleId !== "tasks" || fieldKey !== "task_type") return configured;
    const configuredOptions = Array.isArray(configured?.options) ? configured.options : [];
    const optionsByValue = new Map(configuredOptions.map((option: any) => [String(option?.value ?? '').trim(), option]));
    const mergedOptions = [
      ...TASK_TYPE_FIELD_RUNTIME_CONFIG.options.map((option) => optionsByValue.get(option.value) || option),
      ...configuredOptions.filter((option: any) => {
        const value = String(option?.value ?? '').trim();
        return value && !TASK_TYPE_FIELD_RUNTIME_CONFIG.options.some((base) => base.value === value);
      }),
    ];
    return {
      ...TASK_TYPE_FIELD_RUNTIME_CONFIG,
      ...(configured || {}),
      options: mergedOptions,
      dynamicOptionsCategory: String(configured?.dynamicOptionsCategory || configured?.dynamic_options_category || 'task_type').trim() || 'task_type',
    };
  };
  const relatedTitles = new Map<string, Promise<string | null>>();
  const resolveReportRelationLabel = (targetModule: string, targetField: string, id: string) => {
    const table = resolveTable(targetModule);
    if (!safeTableName(table) || !safeRecordId(id)) return Promise.resolve(null);
    const key = `${targetModule}:${targetField}:${id}`;
    if (!relatedTitles.has(key)) relatedTitles.set(key, (async () => {
      if (["billboards", "reservations"].includes(targetModule)) {
        planAccess ??= loadOrgPlanAccess(url, serviceRoleKey, orgId);
        const access = await planAccess;
        if (!access.available || access.enabledModules?.[targetModule] !== true) return null;
      }
      const availableFields = REPORT_FIELD_CATALOG[targetModule] || {};
      const candidates = [...new Set([targetField, "full_name", "name", "title", "system_code"])]
        .filter(field => field && (field === targetField || availableFields[field]) && safeTableName(field));
      const permitted = (await Promise.all(candidates.map(async field => await canReadRowField(targetModule, field) ? field : ""))).filter(Boolean);
      if (!permitted.length) return null;
      const query = new URL(`${url}/rest/v1/${table}`);
      query.searchParams.set("select", permitted.join(","));
      query.searchParams.set("id", `eq.${id}`);
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set("limit", "1");
      const response = await fetch(query, { headers: rowRelationHeaders });
      const record = response.ok ? (await response.json())?.[0] : null;
      return permitted.map(field => String(record?.[field] || "").trim()).find(label => label && !safeRecordId(label)) || null;
    })());
    return relatedTitles.get(key)!;
  };
  const resolveDisplayValue = async (fieldKey: string, record: any, value: any, currencyLabel: string) => {
    if (value === null || value === undefined || value === "") return "";
    if (isReportAssigneeField(fieldKey)) {
      const label = await getIdentityLabel(url, internalHeaders, orgId, value);
      return formatReportFieldValue({ type: "user" }, value, () => label);
    }
    if (moduleId === "tasks" && fieldKey === "status") {
      const recurrence = parseObject(record?.recurrence_info);
      const taskLabel = reportOptionLabel(recurrence?.process_task_status_options, value)
        || String(record?.status_label || record?.task_status_label || "").trim();
      if (taskLabel) return taskLabel;
    }
    const field = await getResolvedRuntimeFieldConfig(fieldKey, record);
    const category = String(field?.dynamicOptionsCategory || field?.dynamic_options_category || "").trim();
    const labelMap = new Map<string, string>();
    await Promise.all(reportValueItems(value).map(async item => {
      const raw = reportLookupValue(item);
      const key = String(raw ?? "").trim();
      if (!key || reportOptionLabel(field?.options, raw)) return;
      let label = category ? await getDynamicOptionLabel(url, internalHeaders, orgId, category, raw) : null;
      if (!label && isReportUserIdentityField(field)) {
        const userId = reportIdentityUserId(raw);
        if (userId) label = await getIdentityLabel(url, internalHeaders, orgId, `user:${userId}`);
      }
      if (!label && (field?.type === "relation" || field?.type === "multi_relation" || field?.type === "tags" || fieldKey === "tags")) {
        const relation = field?.multiRelationConfig || field?.relationConfig;
        const sources = relation?.sourceModules?.length ? relation.sourceModules : [relation];
        for (const source of sources) {
          const module = String(source?.targetModule || (fieldKey === "tags" || field?.type === "tags" ? "tags" : ""));
          if (!module) continue;
          label = await resolveReportRelationLabel(module, String(source?.targetField || (module === "tags" ? "title" : "")), key);
          if (label) break;
        }
      }
      if (label) labelMap.set(key, label);
    }));
    const presentation = field || (fieldKey === "tags" ? { type: "tags" } : undefined);
    const amount = field?.type === "percentage_or_amount" && typeof value !== "object"
      ? { value, type: record?.[fieldKey + "_type"] } : value;
    const leafKey = fieldKey.split("::").at(-1) || fieldKey;
    const financialLabels = field?.type === "status" ? REPORT_FINANCIAL_LABELS.status
      : REPORT_FINANCIAL_LABELS[leafKey === "payment_method" ? "payment_type" : leafKey];
    return formatReportFieldValue(presentation, amount, item => {
      const raw = String(item ?? "").trim();
      return labelMap.get(raw) || financialLabels?.[raw.toLowerCase()];
    }, currencyLabel);
  };
  const normalizeCondition = async (condition: any, record: any) => {
    const statusNormalized = normalizeTaskStatusConditionForRecord(condition, record);
    const fieldKey = String(statusNormalized?.field || "").trim();
    if (!fieldKey || !Object.prototype.hasOwnProperty.call(statusNormalized || {}, "value")) return statusNormalized;
    const field = await getResolvedRuntimeFieldConfig(fieldKey, record);
    if (!field) return statusNormalized;
    const resolveOptionValue = async (candidate: any) => {
      const raw = String(candidate ?? "").trim();
      if (!raw) return candidate;
      const staticOption = Array.isArray(field?.options)
        ? field.options.find((option: any) => String(option?.value ?? "").trim() === raw || String(option?.label ?? "").trim() === raw)
        : null;
      if (staticOption?.value !== undefined) return staticOption.value;
      const category = String(field?.dynamicOptionsCategory || field?.dynamic_options_category || "").trim();
      return category ? await getDynamicOptionValueByLabel(url, internalHeaders, orgId, category, raw) || candidate : candidate;
    };
    const rawValue = statusNormalized.value;
    return {
      ...statusNormalized,
      value: Array.isArray(rawValue)
        ? await Promise.all(rawValue.map(resolveOptionValue))
        : await resolveOptionValue(rawValue),
    };
  };
  const resolve = async (fieldKey: string, record: any): Promise<any> => {
    if (!record) return null;
    if (fieldKey === "__workflow_assignee") return assignee(record);
    if (fieldKey.startsWith(REPORT_TABLE_FIELD_PREFIX) || fieldKey.startsWith(REPORT_TABLE_RELATION_FIELD_PREFIX)) return record[fieldKey];
    if (fieldKey === "tags")
      return fetchTags(moduleId, String(record.id || ""));
    if (fieldKey.startsWith(TASK_PROCESS_FIELD_PREFIX))
      return resolveTaskProcessField(fieldKey, record);
    const surveyField = fieldKey.startsWith(SURVEY_TEMPLATE_FIELD_PREFIX)
      ? fieldKey.slice(SURVEY_TEMPLATE_FIELD_PREFIX.length)
      : "";
    if (surveyField)
      return record?.template_field_values?.[surveyField] ?? null;
    const linked = fieldKey.match(/^__linked__(.+?)__(.+)$/);
    if (linked?.[1] && linked?.[2]) {
      const linkedId = await resolveProcessLinkId(record, linked[1]);
      const linkedRecord = linkedId
        ? await fetchRelated(linked[1], linkedId)
        : null;
      if (!linkedRecord) return linked[2] === "tags" ? [] : null;
      if (linked[2] === "__workflow_assignee") return assignee(linkedRecord);
      if (linked[2] === "tags") return fetchTags(linked[1], linkedId);
      return getFieldValue(linkedRecord, linked[2]);
    }
    const related = parseRelatedField(fieldKey);
    if (related) {
      const relatedId = String(
        getFieldValue(record, related.relationFieldKey) || "",
      ).trim();
      if (related.targetModuleId === "reservations") {
        planAccess ??= loadOrgPlanAccess(url, serviceRoleKey, orgId);
        const access = await planAccess;
        if (!access.available || access.enabledModules?.reservations !== true
          || !await canReadRowField(related.targetModuleId, related.targetFieldKey)) return undefined;
      }
      const relatedRecord = relatedId
        ? await fetchRelated(related.targetModuleId, relatedId)
        : null;
      if (!relatedRecord) return related.targetFieldKey === "tags" ? [] : null;
      if (related.targetFieldKey === "__workflow_assignee")
        return assignee(relatedRecord);
      if (related.targetFieldKey === "tags")
        return fetchTags(related.targetModuleId, relatedId);
      return getFieldValue(relatedRecord, related.targetFieldKey);
    }
    const multi = parseMultiRelationField(fieldKey);
    if (multi) {
      const records = await Promise.all(
        Array.from(
          new Set(normalizeIds(getFieldValue(record, multi.fieldKey))),
        ).map((id) => fetchRelated(multi.targetModuleId, id)),
      );
      return records.flatMap((relatedRecord) => {
        if (!relatedRecord) return [];
        const value =
          multi.targetFieldKey === "__workflow_assignee"
            ? assignee(relatedRecord)
            : getFieldValue(relatedRecord, multi.targetFieldKey);
        return Array.isArray(value)
          ? value
          : value === null || value === undefined || value === ""
            ? []
            : [value];
      });
    }
    return getFieldValue(record, fieldKey);
  };
  return { resolve, resolveDisplayValue, getRuntimeFieldConfig, normalizeCondition, resolveTableRowValue };
};

const evaluateAsyncWorkflowOperator = async ({
  operator,
  currentValue,
  expectedValue,
}: any) => {
  if (operator === "is_friday")
    return isFridayAtTehranDate(currentValue);
  if (operator === "is_official_holiday")
    return (await getHolidayEvents(currentValue)).some(
      (event) => event?.isHoliday === true,
    );
  if (operator === "occasion_eq" || operator === "occasion_contains")
    return dateHasOccasion(currentValue, expectedValue);
  if (operator === "occasion_neq" || operator === "occasion_not_contains")
    return !(await dateHasOccasion(currentValue, expectedValue));
  if (operator === "days_before_occasion") {
    const date = currentValue ? new Date(String(currentValue)) : null;
    const config =
      expectedValue &&
      typeof expectedValue === "object" &&
      !Array.isArray(expectedValue)
        ? expectedValue
        : {};
    const days = Number(config.days ?? config.count ?? 0);
    const occasion = config.occasion ?? config.event ?? config.value;
    if (
      !date ||
      Number.isNaN(date.getTime()) ||
      !Number.isFinite(days) ||
      days < 0 ||
      occasionValues(occasion).length === 0
    )
      return false;
    const target = new Date(date);
    target.setDate(target.getDate() + days);
    return dateHasOccasion(target.toISOString(), occasion);
  }
  return false;
};

const passesConditions = async (
  record: Record<string, any>,
  conditionsAll: any[],
  conditionsAny: any[],
  resolveField: any,
  resolveTableRowValue?: any,
) =>
  evaluateWorkflowConditionCollectionWithResolver({
    conditionsAll,
    conditionsAny,
    evaluate: (condition) =>
      evaluateWorkflowConditionWithResolver({
        condition,
        resolveValues: async () => ({
          currentValue: await resolveField(
            String(condition?.field || ""),
            record,
          ),
        }),
        evaluateAsyncOperator: evaluateAsyncWorkflowOperator,
        resolveTableRowValue,
      }),
  });

const fetchRows = async ({
  url,
  headers,
  table,
  columns,
  orgId,
  dateField,
  startIso,
  endIso,
  taskTypeValues = [],
  taskAssignee = null,
  cacheKey,
}: any) => {
  const cached = rowCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  const pending = rowPromises.get(cacheKey);
  if (pending) return pending;
  const request = (async () => {
    const rows: any[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const query = new URL(`${url}/rest/v1/${table}`);
      query.searchParams.set("select", columns.join(","));
      query.searchParams.set("org_id", `eq.${orgId}`);
      query.searchParams.set(dateField, `gte.${startIso}`);
      query.searchParams.append(dateField, `lte.${endIso}`);
      if (Array.isArray(taskTypeValues) && taskTypeValues.length > 0) {
        query.searchParams.set("task_type", toPostgrestInFilter(taskTypeValues));
      }
      if (taskAssignee?.kind === "user" && safeRecordId(taskAssignee?.id)) {
        query.searchParams.set("assignee_id", `eq.${taskAssignee.id}`);
      }
      if (taskAssignee?.kind === "role" && safeRecordId(taskAssignee?.id)) {
        query.searchParams.set("assignee_type", "eq.role");
        query.searchParams.set("assignee_role_id", `eq.${taskAssignee.id}`);
      }
      query.searchParams.set("offset", String(offset));
      query.searchParams.set("limit", String(PAGE_SIZE));
      const response = await fetch(query, { headers });
      if (!response.ok)
        throw new Error(`goal_rows_fetch_failed:${response.status}`);
      const page = await response.json();
      rows.push(...(Array.isArray(page) ? page : []));
      if (!Array.isArray(page) || page.length < PAGE_SIZE) break;
    }
    return rows;
  })();
  rowPromises.set(cacheKey, request);
  try {
    const rows = await request;
    rowCache.set(cacheKey, { rows, expiresAt: Date.now() + ROW_CACHE_TTL_MS });
    while (rowCache.size > ROW_CACHE_MAX_ENTRIES) {
      const oldestKey = rowCache.keys().next().value;
      if (!oldestKey) break;
      rowCache.delete(oldestKey);
    }
    return rows;
  } finally {
    rowPromises.delete(cacheKey);
  }
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST")
    return json(405, { error: "method_not_allowed" });
  const authorization = String(
    request.headers.get("authorization") || "",
  ).trim();
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(
    /\/+$/,
    "",
  );
  const anonKey = String(Deno.env.get("SUPABASE_ANON_KEY") || "");
  const serviceRoleKey = String(
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  ).trim();
  if (!authorization || !supabaseUrl || !anonKey)
    return json(401, { error: "unauthorized" });

  try {
    const body = await request.json();
    const items = Array.isArray(body?.items) ? body.items : [];
    const headers = { apikey: anonKey, authorization };
    const output: Record<string, any> = {};
    await Promise.all(
      items.map(async (item: any) => {
        const key = String(item?.key || "").trim();
        try {
          if (item?.kind === "report_conditions") {
            const table = String(item?.table || "").trim();
            const moduleId = String(item?.moduleId || "").trim();
            // فقط Runtime گزارش، که با کلید سرویس فراخوانی می‌شود، اجازه دارد
            // کاندیدهای بازشده از جدول داخلی را بفرستد. فراخوانی عادی همیشه
            // دوباره رکوردهای مجاز را با JWT کاربر می‌خواند.
            const internalReportRuntime =
              !!serviceRoleKey && authorization === `Bearer ${serviceRoleKey}`;
            const reportFieldKeys = internalReportRuntime && Array.isArray(item?.reportFieldKeys)
              ? Array.from(new Set(item.reportFieldKeys
                .map((field: any) => String(field || "").trim())
                .filter((field: string) => safeTableName(field)
                  || field === "tags"
                  || field === "__workflow_assignee"
                  || field.startsWith("__workflow_related__")
                  || field.startsWith("__workflow_multi_relation__")
                  || field.startsWith("__linked__")
                  || field.startsWith(TASK_PROCESS_FIELD_PREFIX)
                  || field.startsWith(SURVEY_TEMPLATE_FIELD_PREFIX)
                  || field.startsWith(REPORT_TABLE_FIELD_PREFIX)
                  || field.startsWith(REPORT_TABLE_RELATION_FIELD_PREFIX))))
                .slice(0, 48)
              : [];
            const recordOverrides =
              internalReportRuntime && Array.isArray(item?.recordOverrides)
                ? item.recordOverrides
                    .filter(
                      (row: any) =>
                        row && typeof row === "object" && safeRecordId(row?.id),
                    )
                    .slice(0, 500)
                : [];
            const recordIds = Array.from(
              new Set(
                (Array.isArray(item?.recordIds) ? item.recordIds : [])
                  .map((id) => String(id || "").trim())
                  .filter(safeRecordId),
              ),
            ).slice(0, 1000);
            const columns = Array.from(
              new Set(["id", "org_id", ...safeColumns(item?.selectColumns)]),
            ).filter(Boolean);
            // Report runtime uses this same resolver for every module.  Keeping the
            // condition evaluator here prevents server reports from drifting away
            // from workflow operators (relations, tags, dates and process fields).
            if (
              !key ||
              !moduleId ||
              !safeTableName(table) ||
              (recordOverrides.length === 0 && recordIds.length === 0)
            ) {
              output[key] = { mode: "fallback" };
              return;
            }
            let rows: any[];
            if (recordOverrides.length > 0) {
              rows = recordOverrides;
            } else {
              const query = new URL(`${supabaseUrl}/rest/v1/${table}`);
              query.searchParams.set("select", columns.join(","));
              query.searchParams.set("id", `in.(${recordIds.join(",")})`);
              query.searchParams.set("limit", String(recordIds.length));
              // فهرست فعالیت‌ها با توکن کاربر خوانده می‌شود تا محدودهٔ دسترسی خودِ فعالیت
              // حفظ شود؛ فقط حل داخلی لینک‌های فرآیند مجاز است از کلید سرویس استفاده کند.
              const response = await fetch(query, { headers });
              if (!response.ok)
                throw new Error(`report_rows_fetch_failed:${response.status}`);
              rows = await response.json();
            }
            const orgId = String(rows?.[0]?.org_id || "").trim();
            if (!orgId) {
              output[key] = { mode: "server", passedIds: [] };
              return;
            }
            const fieldResolver = getConditionResolver({
              url: supabaseUrl,
              headers,
              orgId,
              moduleId,
              rowRelationHeaders: internalReportRuntime && typeof item.relatedAuthorization === "string"
                ? { apikey: anonKey, authorization: item.relatedAuthorization, "x-client-info": String(item.clientInfo || "") }
                : headers,
            });
            const passedIds: string[] = [];
            const resolvedRows: Record<string, Record<string, { value: any; label: string }>> = {};
            for (const row of Array.isArray(rows) ? rows : []) {
              if (String(row?.org_id || "").trim() !== orgId) continue;
              const conditionsAll = await Promise.all((item?.conditionsAll || []).map((condition: any) => fieldResolver.normalizeCondition(condition, row)));
              const conditionsAny = await Promise.all((item?.conditionsAny || []).map((condition: any) => fieldResolver.normalizeCondition(condition, row)));
              if (
                await passesConditions(
                  row,
                  conditionsAll,
                  conditionsAny,
                  fieldResolver.resolve,
                  fieldResolver.resolveTableRowValue,
                )
              ) {
                const id = String(
                  row?.__report_runtime_key || row?.id || "",
                ).trim();
                if (id) {
                  passedIds.push(id);
                  if (reportFieldKeys.length > 0) {
                    const values = await Promise.all(reportFieldKeys.map(async (fieldKey: string) => {
                      const value = await fieldResolver.resolve(fieldKey, row);
                      const label = await fieldResolver.resolveDisplayValue(fieldKey, row, value, String(item.currencyLabel || ""));
                      return [fieldKey, { value, label }] as const;
                    }));
                    resolvedRows[id] = Object.fromEntries(values);
                  }
                }
              }
            }
            output[key] = { mode: "server", passedIds, resolvedRows };
            return;
          }
          const goalId = String(item?.goalId || "").trim();
          const table = String(item?.table || "").trim();
          const moduleId = String(item?.moduleId || "").trim();
          const dateField = String(item?.dateField || "").trim();
          const columns = Array.from(
            new Set([
              "id",
              "org_id",
              ...safeColumns(item?.selectColumns),
              dateField,
            ]),
          ).filter(Boolean);
          const conditionsAll = Array.isArray(item?.conditionsAll)
            ? item.conditionsAll
            : [];
          const conditionsAny = Array.isArray(item?.conditionsAny)
            ? item.conditionsAny
            : [];
          if (
            !key ||
            !goalId ||
            !moduleId ||
            !safeTableName(table) ||
            !/^[a-z][a-z0-9_]*$/.test(dateField)
          ) {
            output[key] = { mode: "fallback" };
            return;
          }
          const goalUrl = new URL(`${supabaseUrl}/rest/v1/goals`);
          goalUrl.searchParams.set("select", "id,org_id,updated_at");
          goalUrl.searchParams.set("id", `eq.${goalId}`);
          goalUrl.searchParams.set("is_active", "eq.true");
          const goalResponse = await fetch(goalUrl, { headers });
          if (!goalResponse.ok)
            throw new Error(`goal_access_failed:${goalResponse.status}`);
          const goal = (await goalResponse.json())?.[0];
          if (!goal?.org_id) {
            output[key] = { mode: "fallback" };
            return;
          }
          const startIso = String(item?.startIso || "").trim();
          const endIso = String(item?.endIso || "").trim();
          if (!startIso || !endIso) {
            output[key] = { mode: "fallback" };
            return;
          }
          const dateOnly = item?.dateOnly === true;
          const rangeStart = dateOnly ? startIso.slice(0, 10) : startIso;
          const rangeEnd = dateOnly ? endIso.slice(0, 10) : endIso;
          const taskTypeValues = getSafeTaskTypePrefilter(moduleId, conditionsAll);
          const taskAssignee = getSafeTaskAssigneePrefilter(moduleId, conditionsAll);
          // نتیجهٔ خام به تعریف یک هدف وابسته نیست؛ اشتراک آن بین هدف‌های هم‌ماژول
          // فشار N×M را حذف می‌کند. کلید شامل کاربر و سازمان است تا پاسخ RLS هرگز
          // میان دو کاربر یا tenant مشترک نشود.
          const cacheKey = [
            authorization.slice(-32),
            goal.org_id,
            table,
            dateField,
            columns.join(","),
            rangeStart,
            rangeEnd,
            taskTypeValues.join(","),
            `${taskAssignee?.kind || ""}:${taskAssignee?.id || ""}`,
          ].join("::");
          const rows = await fetchRows({
            url: supabaseUrl,
            headers,
            table,
            columns,
            orgId: goal.org_id,
            dateField,
            startIso: rangeStart,
            endIso: rangeEnd,
            taskTypeValues,
            taskAssignee,
            cacheKey,
          });
          const fieldResolver = getConditionResolver({
            url: supabaseUrl,
            headers,
            orgId: goal.org_id,
            moduleId,
          });
          const passed = await Promise.all(
            rows.map(async (row) => {
              const normalizedAll = await Promise.all(conditionsAll.map((condition: any) => fieldResolver.normalizeCondition(condition, row)));
              const normalizedAny = await Promise.all(conditionsAny.map((condition: any) => fieldResolver.normalizeCondition(condition, row)));
              return (await passesConditions(
                row,
                normalizedAll,
                normalizedAny,
                fieldResolver.resolve,
                fieldResolver.resolveTableRowValue,
              ))
                ? row
                : null;
            }),
          );
          output[key] = { mode: "server", rows: passed.filter(Boolean), tableConditionsSupported: true };
        } catch {
          // یک هدف ناسازگار یا موقتاً غیرقابل‌دسترسی نباید کل کارت‌های هدف را از کار بیندازد.
          if (key) output[key] = { mode: "fallback" };
        }
      }),
    );
    return json(200, { items: output });
  } catch (error) {
    return json(500, {
      error: String((error as Error)?.message || "goal_progress_failed"),
    });
  }
});
