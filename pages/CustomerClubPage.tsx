import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  App,
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Statistic,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRightOutlined,
  DeleteOutlined,
  GiftOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import WorkflowConditionsGroup from "../components/workflows/WorkflowConditionsGroup";
import SmartFieldRenderer from "../components/SmartFieldRenderer";
import CustomerClubNotificationActions, {
  type CustomerClubNotificationConfig,
} from "../components/customerClub/CustomerClubNotificationActions";
import CustomerLevelingTab from "./Settings/CustomerLevelingTab";
import {
  CustomerClubPlanGiftFields, CustomerClubPromotionFields, CustomerClubScheduleFields, createClubRewardItem, type ClubRewardItem, type ClubRewardTiming,
} from "../components/customerClub/CustomerClubRewardFields";
import { type CustomerClubLevel, loadCustomerClubLevelSettings } from "../utils/customerClubLevels";
import CustomerClubGiftFulfillment from "../components/customerClub/CustomerClubGiftFulfillment";
import { AddCustomerClubPlanCard, CustomerClubPlanCard } from "../components/customerClub/CustomerClubPlanCard";
import { customerModule } from "../modules/customerConfig";
import { invoicesConfig } from "../modules/invoicesConfig";
import { FieldType, type ModuleField } from "../types";
import { supabase } from "../supabaseClient";
import { useCurrencyConfig } from "../utils/currency";
import { getRecordTitle } from "../utils/recordTitle";
import { toFaErrorMessage } from "../utils/errorMessageFa";
import {
  formatPersianPrice,
  safeJalaliFormat,
  toPersianNumber,
} from "../utils/persianNumberFormatter";
import { hasCurrentOrgPlanFeature } from "../utils/saasPlanFeatures";
import {
  CUSTOMER_CLUB_FEATURE,
  CUSTOMER_CLUB_PERMISSION_KEY,
  customerClubRuleSupportsOnlinePaymentMessage,
  getCustomerClubRequiredConditions,
  validateCustomerClubCouponValue,
  normalizeCustomerClubCode,
} from "../utils/customerClub";
import { fetchCurrentUserRoleContext } from "../utils/permissions";
import { getWorkflowConditionFields } from "../utils/workflowHelpers";
import { loadWorkflowConditionEditorOptions } from "../utils/workflowConditionOptions";
import { getCustomerClubInvoiceConditionTables, getCustomerClubInvoiceConditionFields, getCustomerClubServerOperatorOptions, hasInvalidCustomerClubServerCondition } from "../utils/customerClubConditions";
import { hasIncompleteTableCondition } from "../utils/conditionTableFields";
import { isTableConditionOperator } from "../shared/recordRuntime";
import { parseWorkflowRelatedFieldKey, type WorkflowCondition } from "../utils/workflowTypes";
import { hasCurrentOrgPlanModule } from "../utils/saasPlanModules";
import { resolveOverlayPopupContainer } from "../utils/popupContainer";

const { Text } = Typography;
const CUSTOMER_CLUB_MODAL_Z_INDEX = 31000;
const CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX = CUSTOMER_CLUB_MODAL_Z_INDEX + 200;

type LoyaltyRule = {
  id: string;
  name: string;
  rule_type: string;
  reward_type: string;
  reward_amount: number;
  reward_percent: number;
  max_reward_amount: number | null;
  conditions_all: WorkflowCondition[];
  conditions_any: WorkflowCondition[];
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  club_activated_at?: string | null;
  config?: {
    timing?: ClubRewardTiming;
    max_uses?: number;
    per_customer_max_uses?: number;
    usage_mode?: "once" | "continuous";
    rewards?: ClubRewardItem[];
    extra_gifts?: Array<Pick<ClubRewardItem, "key" | "title" | "instructions">>;
    archived_at?: string;
    target_level?: string;
    notifications?: CustomerClubNotificationConfig;
    online_payment_success_message?: string;
    invoice_conditions?: WorkflowCondition[];
    invoice_customer_conditions_all?: WorkflowCondition[];
    invoice_customer_conditions_any?: WorkflowCondition[];
  };
  created_at: string;
  updated_at?: string;
};

type DiscountCode = {
  id: string;
  code: string;
  title: string;
  discount_type: string;
  discount_value: number;
  max_discount_amount: number | null;
  starts_at: string | null;
  ends_at: string | null;
  max_uses: number | null;
  per_customer_max_uses: number | null;
  conditions_all: WorkflowCondition[];
  conditions_any: WorkflowCondition[];
  is_active: boolean;
  customer_id?: string | null;
  invoice_conditions?: WorkflowCondition[];
  metadata?: {
    notifications?: CustomerClubNotificationConfig;
    code_scope?: "public" | "private";
    award_id?: string;
  };
  created_at: string;
};

type LedgerRow = {
  id: string;
  customer_id: string;
  entry_type: string;
  source_type: string;
  amount: number;
  effective_date: string | null;
  description: string | null;
  created_at: string;
  customer?: Record<string, any> | null;
};

type ClubEvent = {
  id: string;
  event_type: string;
  title: string;
  customer_id?: string | null;
  created_at: string;
  payload?: Record<string, any>;
  customer?: Record<string, any> | null;
};

const ruleTypeOptions = [
  { label: "پورسانت معرفی مشتری", value: "referral" },
  { label: "هدیه تولد", value: "birthday" },
  { label: "کش‌بک", value: "cashback" },
  { label: "هدیه اولین خرید", value: "first_purchase" },
  { label: "تخفیف همین خرید", value: "invoice_discount" },
];

const ruleTypeLabel: Record<string, string> = Object.fromEntries(
  [...ruleTypeOptions.map((item) => [item.value, item.label]), ["leveling", "پاداش ارتقای سطح"]],
);

const rewardTypeOptions = [
  { label: "مبلغ ثابت", value: "amount" },
  { label: "درصد از فاکتور", value: "percent" },
];

const entryTypeLabel: Record<string, string> = {
  credit: "افزایش اعتبار",
  debit: "مصرف اعتبار",
  adjustment: "اصلاح اعتبار",
};

const conditionFields = getWorkflowConditionFields("customers");
const invoiceConditionFields = getCustomerClubInvoiceConditionFields(invoicesConfig.fields || []);
const reservationConditionFields = getCustomerClubInvoiceConditionFields(getWorkflowConditionFields("invoices"))
  .filter(({ key }) => parseWorkflowRelatedFieldKey(key)?.targetModuleId === "reservations");
const customerServerConditionFields = getCustomerClubInvoiceConditionFields(customerModule.fields || []);
const customerClubVariableFields: ModuleField[] = Array.from(
  new Map(
    [...(customerModule.fields || []), ...(invoicesConfig.fields || [])].map(
      (field: ModuleField) => [field.key, field],
    ),
  ).values(),
);

const clubFields = {
  ruleName: { key: "name", labels: { fa: "عنوان طرح" }, type: FieldType.TEXT },
  ruleType: {
    key: "rule_type",
    labels: { fa: "نوع طرح" },
    type: FieldType.SELECT,
    options: ruleTypeOptions,
  },
  rewardType: {
    key: "reward_type",
    labels: { fa: "نوع پاداش" },
    type: FieldType.SELECT,
    options: rewardTypeOptions,
  },
  amount: {
    key: "reward_amount",
    labels: { fa: "مبلغ ثابت" },
    type: FieldType.PRICE,
  },
  percent: {
    key: "reward_percent",
    labels: { fa: "درصد از فاکتور" },
    type: FieldType.PERCENTAGE,
  },
  maxAmount: {
    key: "max_reward_amount",
    labels: { fa: "سقف پاداش" },
    type: FieldType.PRICE,
  },
  start: { key: "starts_at", labels: { fa: "شروع" }, type: FieldType.DATE },
  end: { key: "ends_at", labels: { fa: "پایان" }, type: FieldType.DATE },
  active: {
    key: "is_active",
    labels: { fa: "فعال" },
    type: FieldType.CHECKBOX,
  },
  discountCode: { key: "code", labels: { fa: "کد" }, type: FieldType.TEXT },
  discountTitle: {
    key: "title",
    labels: { fa: "عنوان" },
    type: FieldType.TEXT,
  },
  discountScope: {
    key: "code_scope",
    labels: { fa: "نوع کد تخفیف" },
    type: FieldType.SELECT,
    options: [
      { label: "عمومی", value: "public" },
      { label: "اختصاصی", value: "private" },
    ],
  },
  discountType: {
    key: "discount_type",
    labels: { fa: "نوع تخفیف" },
    type: FieldType.SELECT,
    options: [
      { label: "مبلغ ثابت", value: "amount" },
      { label: "درصدی", value: "percent" },
    ],
  },
  discountValue: {
    key: "discount_value",
    labels: { fa: "مقدار تخفیف" },
    type: FieldType.PRICE,
  },
  maxDiscount: {
    key: "max_discount_amount",
    labels: { fa: "سقف تخفیف" },
    type: FieldType.PRICE,
  },
  maxUses: {
    key: "max_uses",
    labels: { fa: "حداکثر تعداد مصرف کل" },
    type: FieldType.NUMBER,
  },
  perCustomerUses: {
    key: "per_customer_max_uses",
    labels: { fa: "حداکثر مصرف هر مشتری" },
    type: FieldType.NUMBER,
  },
  customer: {
    key: "customer_id",
    labels: { fa: "مشتری" },
    type: FieldType.RELATION,
    relationConfig: { targetModule: "customers" },
  },
  entryType: {
    key: "entry_type",
    labels: { fa: "نوع ثبت" },
    type: FieldType.SELECT,
    options: [
      { label: "افزایش اعتبار", value: "credit" },
      { label: "مصرف اعتبار", value: "debit" },
      { label: "اصلاح اعتبار", value: "adjustment" },
    ],
  },
  ledgerAmount: {
    key: "amount",
    labels: { fa: "مبلغ" },
    type: FieldType.PRICE,
  },
  effectiveDate: {
    key: "effective_date",
    labels: { fa: "تاریخ اثر" },
    type: FieldType.DATE,
  },
  description: {
    key: "description",
    labels: { fa: "توضیحات" },
    type: FieldType.LONG_TEXT,
  },
} as Record<string, ModuleField>;

const ClubField = ({
  form,
  name,
  field,
  required = false,
  onChange,
}: {
  form: any;
  name: string;
  field: ModuleField;
  required?: boolean;
  onChange?: (value: any) => void;
}) => (
  <Form.Item
    name={name}
    noStyle
    rules={
      required
        ? [
            {
              required: true,
              message: `${field.labels?.fa || "این فیلد"} را وارد کنید`,
            },
          ]
        : undefined
    }
    valuePropName={field.type === FieldType.CHECKBOX ? "checked" : "value"}
  >
    <SmartFieldRenderer
      field={field}
      value={Form.useWatch(name, form)}
      onChange={(value) => {
        form.setFieldValue(name, value);
        onChange?.(value);
      }}
      forceEditMode
      moduleId="customers"
      allValues={form.getFieldsValue(true)}
      overlayZIndexBase={31000}
    />
  </Form.Item>
);

const dateText = (value?: string | null) =>
  value ? toPersianNumber(safeJalaliFormat(value, "YYYY/MM/DD") || value) : "-";

const getCustomerTitle = (record?: Record<string, any> | null) =>
  record ? getRecordTitle(record, customerModule as any) : "-";

const CustomerClubPage: React.FC = () => {
  const { message, modal } = App.useApp();
  const { label: currencyLabel } = useCurrencyConfig();
  const [searchParams, setSearchParams] = useSearchParams();
  const [levelOptions, setLevelOptions] = useState<CustomerClubLevel[]>([]);
  const [loading, setLoading] = useState(true);
  const [canView, setCanView] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [tenantCodePrefix, setTenantCodePrefix] = useState("CLUB");
  const [summary, setSummary] = useState({
    customerCount: 0,
    totalCredit: 0,
    totalBalance: 0,
    activeRules: 0,
    activeDiscounts: 0,
  });
  const [rules, setRules] = useState<LoyaltyRule[]>([]);
  const [discountCodes, setDiscountCodes] = useState<DiscountCode[]>([]);
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);
  const [clubEvents, setClubEvents] = useState<ClubEvent[]>([]);
  const summaryClubEvents = useMemo(() => {
    const displayedLevelChanges = new Set<string>();
    return clubEvents.filter((event) => {
      if (event.event_type !== "level_changed") return true;
      const customerId = String(event.customer_id || event.customer?.id || "").trim();
      if (!customerId) return true;
      if (displayedLevelChanges.has(customerId)) return false;
      displayedLevelChanges.add(customerId);
      return true;
    });
  }, [clubEvents]);
  const [dynamicOptions, setDynamicOptions] = useState<
    Record<string, Array<{ label: string; value: string }>>
  >({});
  const [relationOptions, setRelationOptions] = useState<
    Record<string, Array<{ label: string; value: string }>>
  >({});

  const [ruleEditor, setRuleEditor] = useState<"plans" | "level" | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const ruleModalOpen = ruleEditor !== null;
  const [editingRule, setEditingRule] = useState<LoyaltyRule | null>(null);
  const [ruleConditionsAll, setRuleConditionsAll] = useState<
    WorkflowCondition[]
  >([]);
  const [ruleConditionsAny, setRuleConditionsAny] = useState<
    WorkflowCondition[]
  >([]);
  const [invoiceConditions, setInvoiceConditions] = useState<WorkflowCondition[]>([]);
  const [availableInvoiceConditionFields, setAvailableInvoiceConditionFields] = useState(invoiceConditionFields.filter(({ key }) => key !== "reservation_id"));
  const [invoiceConditionOptions, setInvoiceConditionOptions] = useState<Awaited<ReturnType<typeof loadWorkflowConditionEditorOptions>>>();
  const [ruleForm] = Form.useForm();
  const selectedRuleType = String(Form.useWatch("rule_type", { form: ruleForm, preserve: true }) || (ruleEditor === "level" ? "leveling" : "cashback"));
  const ruleRewardType = Form.useWatch("reward_type", { form: ruleForm, preserve: true }) || "amount";
  const timingMode = Form.useWatch("timing_mode", ruleForm) || "fixed";
  const ruleStartsAt = Form.useWatch("starts_at", ruleForm);
  const ruleEndsAt = Form.useWatch("ends_at", ruleForm);
  const requiredRuleConditions = getCustomerClubRequiredConditions(selectedRuleType, timingMode === "fixed" && Boolean(ruleStartsAt || ruleEndsAt));
  const supportsOnlinePaymentMessage = customerClubRuleSupportsOnlinePaymentMessage(selectedRuleType);
  const supportsInvoiceConditions = supportsOnlinePaymentMessage || ["referral", "leveling", "invoice_discount"].includes(selectedRuleType);
  const customerClubInvoiceConditionTables = useMemo(() => getCustomerClubInvoiceConditionTables(), [ruleModalOpen, selectedRuleType]);

  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [discountInvoiceConditions, setDiscountInvoiceConditions] = useState<WorkflowCondition[]>([]);
  const [editingDiscount, setEditingDiscount] = useState<DiscountCode | null>(
    null,
  );
  const [discountConditionsAll, setDiscountConditionsAll] = useState<
    WorkflowCondition[]
  >([]);
  const [discountConditionsAny, setDiscountConditionsAny] = useState<
    WorkflowCondition[]
  >([]);
  const [discountNotifications, setDiscountNotifications] =
    useState<CustomerClubNotificationConfig>({});
  const [discountForm] = Form.useForm();
  const discountType = Form.useWatch("discount_type", { form: discountForm, preserve: true });

  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerNotifications, setLedgerNotifications] =
    useState<CustomerClubNotificationConfig>({});
  const [ledgerForm] = Form.useForm();

  const loadAccess = useCallback(async () => {
    const [roleContext, hasFeature] = await Promise.all([
      fetchCurrentUserRoleContext(supabase, { force: true }),
      hasCurrentOrgPlanFeature(CUSTOMER_CLUB_FEATURE, { defaultEnabled: true }),
    ]);
    const perms = roleContext.permissions?.[CUSTOMER_CLUB_PERMISSION_KEY] || {};
    setFeatureEnabled(hasFeature);
    setCanView(hasFeature && perms.view !== false);
    setCanEdit(hasFeature && perms.view !== false && perms.edit !== false);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      await loadAccess();
      const [
        customersRes,
        rulesRes,
        discountsRes,
        ledgerRes,
        conditionOptions,
        eventsRes,
      ] = await Promise.all([
        supabase
          .from("customers")
          .select(
            "id, full_name, business_name, system_code, total_balance, loyalty_credit_balance",
            { count: "exact" },
          )
          .order("updated_at", { ascending: false })
          .limit(500),
        supabase
          .from("customer_loyalty_rules")
          .select("*")
          .is("config->>archived_at", null)
          .order("created_at", { ascending: false })
          .limit(200),
        supabase
          .from("customer_discount_codes")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
        supabase
          .from("customer_loyalty_ledger")
          .select(
            "id, customer_id, entry_type, source_type, amount, effective_date, description, created_at, customer:customers(id, full_name, business_name, system_code)",
          )
          .order("created_at", { ascending: false })
          .limit(300),
        loadWorkflowConditionEditorOptions("customers", conditionFields),
        supabase
          .from("customer_club_events")
          .select(
            "id, event_type, title, customer_id, created_at, payload, customer:customers(id, full_name, business_name, system_code)",
          )
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      const firstError =
        customersRes.error ||
        rulesRes.error ||
        discountsRes.error ||
        ledgerRes.error;
      if (firstError) throw firstError;

      const customerRows = customersRes.data || [];
      const ruleRows = (rulesRes.data || []) as LoyaltyRule[];
      const discountRows = (discountsRes.data || []) as DiscountCode[];
      const ledger = (ledgerRes.data || []) as LedgerRow[];

      setRules(ruleRows);
      setDiscountCodes(discountRows);
      setLedgerRows(ledger);
      setClubEvents(
        eventsRes.error ? [] : ((eventsRes.data || []) as ClubEvent[]),
      );
      setDynamicOptions(conditionOptions.dynamicOptions);
      setRelationOptions(conditionOptions.relationOptions);
      setSummary({
        customerCount: customersRes.count || customerRows.length,
        totalCredit: customerRows.reduce(
          (sum: number, row: any) =>
            sum + Number(row?.loyalty_credit_balance || 0),
          0,
        ),
        totalBalance: customerRows.reduce(
          (sum: number, row: any) => sum + Number(row?.total_balance || 0),
          0,
        ),
        activeRules: ruleRows.filter((row) => row.is_active !== false).length,
        activeDiscounts: discountRows.filter((row) => row.is_active !== false)
          .length,
      });
    } catch (err: any) {
      message.error(
        toFaErrorMessage(err, "خطا در دریافت اطلاعات باشگاه مشتریان"),
      );
    } finally {
      setLoading(false);
    }
  }, [loadAccess, message]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const hostPart =
      typeof window === "undefined"
        ? ""
        : window.location.hostname.split(".")[0];
    const normalized = hostPart
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 10)
      .toUpperCase();
    if (normalized && !["WWW", "LOCALHOST"].includes(normalized))
      setTenantCodePrefix(normalized);
  }, []);

  const openRuleModal = (row?: LoyaltyRule, target?: CustomerClubLevel) => {
    setEditingRule(row || null);
    setRuleConditionsAll(
      row?.config?.invoice_customer_conditions_all || (Array.isArray(row?.conditions_all) ? row.conditions_all : []),
    );
    setRuleConditionsAny(
      row?.config?.invoice_customer_conditions_any || (Array.isArray(row?.conditions_any) ? row.conditions_any : []),
    );
    setInvoiceConditions(Array.isArray(row?.config?.invoice_conditions) ? row.config.invoice_conditions : []);
    ruleForm.resetFields();
    ruleForm.setFieldsValue({
      name: row?.name || "",
      rule_type: row?.rule_type || (target ? "leveling" : "cashback"),
      target_level: row?.config?.target_level || target?.key,
      rewards: row?.config?.rewards || (target || row?.rule_type === "leveling" ? [createClubRewardItem(row?.name, row?.reward_amount)] : []),
      extra_gifts: row?.config?.extra_gifts || [],
      timing_mode: row?.config?.timing?.mode || "fixed",
      timing_days: row?.config?.timing?.days,
      usage_mode: row?.config?.usage_mode || (target ? "once" : "continuous"),
      reward_type: row?.reward_type || "amount",
      reward_amount: Number(row?.reward_amount || 0),
      reward_percent: Number(row?.reward_percent || 0),
      max_reward_amount: row?.max_reward_amount ?? undefined,
      max_uses: row?.config?.max_uses,
      per_customer_max_uses: row?.config?.per_customer_max_uses,
      starts_at: row?.starts_at || "",
      ends_at: row?.ends_at || "",
      is_active: row && !row.config?.timing && ["birthday", "leveling"].includes(row.rule_type) ? false : row?.is_active !== false,
      online_payment_success_message:
        row?.config?.online_payment_success_message || "",
    });
    setRuleEditor(target || row?.rule_type === "leveling" ? "level" : "plans");
    void loadCustomerClubLevelSettings(supabase).then((settings) => setLevelOptions(settings?.levels || [])).catch(() => setLevelOptions([]));
  };

  useEffect(() => {
    if ((!ruleModalOpen || !supportsInvoiceConditions) && !discountModalOpen) return;
    let active = true;
    const load = async () => {
      const context = await fetchCurrentUserRoleContext(supabase);
      const canViewReservation = !!context.orgId && context.permissions?.reservations?.view !== false
        && context.permissions?.invoices?.fields?.reservation_id !== false
        && context.permissions?.invoices?.field_actions?.reservation_id?.view !== false
        && await hasCurrentOrgPlanModule("reservations", { defaultEnabled: false });
      const fields = [
        ...invoiceConditionFields.filter(({ key }) => context.permissions?.invoices?.fields?.[key] !== false
          && context.permissions?.invoices?.field_actions?.[key]?.view !== false
          && (key !== "reservation_id" || canViewReservation)),
        ...(canViewReservation ? reservationConditionFields.filter(({ key }) => {
          const targetField = parseWorkflowRelatedFieldKey(key)?.targetFieldKey || "";
          return context.permissions?.reservations?.fields?.[targetField] !== false
            && context.permissions?.reservations?.field_actions?.[targetField]?.view !== false;
        }) : []),
      ];
      if (!active) return;
      setAvailableInvoiceConditionFields(fields);
      const options = await loadWorkflowConditionEditorOptions("invoices", [...fields, ...customerClubInvoiceConditionTables.flatMap(table => table.fields)]);
      if (active) setInvoiceConditionOptions(options);
    };
    void load().catch(() => undefined);
    return () => { active = false; };
  }, [ruleModalOpen, discountModalOpen, supportsInvoiceConditions, customerClubInvoiceConditionTables]);

  const hasInvalidInvoiceConditions = (conditions: WorkflowCondition[]) =>
    hasIncompleteTableCondition(conditions, customerClubInvoiceConditionTables)
    || conditions.some(condition => isTableConditionOperator(condition.operator)
      ? hasInvalidCustomerClubServerCondition(condition.value, customerClubInvoiceConditionTables.find(({ key }) => key === condition.field)?.fields || [])
      : hasInvalidCustomerClubServerCondition([condition], availableInvoiceConditionFields));

  const renderInvoiceConditionEditor = (value: WorkflowCondition[], onChange: (value: WorkflowCondition[]) => void) => (
    <section aria-label="شرط‌های فاکتور مشتری" className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
      <div className="mb-2 text-sm font-semibold">شرط‌های فاکتور مشتری</div>
      <WorkflowConditionsGroup value={value} onChange={onChange}
        fields={availableInvoiceConditionFields} tableSources={customerClubInvoiceConditionTables} matchingTableRows priceCurrencyLabel={currencyLabel}
        getOperatorOptions={getCustomerClubServerOperatorOptions}
        dynamicOptions={invoiceConditionOptions?.dynamicOptions || {}}
        relationOptions={invoiceConditionOptions?.relationOptions || {}}
        popupContainer={resolveOverlayPopupContainer}
        overlayZIndexBase={CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX} />
    </section>
  );

  const saveRule = async () => {
    const values = await ruleForm.validateFields();
    const ruleType = String(values.rule_type || "").trim();
    const nextConfig = {
      ...(editingRule?.config || {}),
      timing: { mode: values.timing_mode, ...(values.timing_mode !== "fixed" && { days: values.timing_days }) },
      usage_mode: values.usage_mode,
      ...(ruleType === "leveling" && { target_level: values.target_level, rewards: values.rewards }),
    } as NonNullable<LoyaltyRule["config"]>;
    if (ruleType !== "leveling") {
      delete nextConfig.rewards;
      delete nextConfig.target_level;
      nextConfig.extra_gifts = values.extra_gifts || [];
    }
    if (values.timing_mode === "fixed" && values.starts_at && values.ends_at && values.starts_at > values.ends_at) {
      message.error("تاریخ پایان باید بعد از شروع طرح باشد.");
      return;
    }
    const checkoutRule = ruleType === "invoice_discount" || ruleType === "leveling";
    if (ruleType === "invoice_discount") {
      nextConfig.max_uses = values.max_uses || undefined;
      nextConfig.per_customer_max_uses = values.per_customer_max_uses || undefined;
      if ([nextConfig.max_uses, nextConfig.per_customer_max_uses].some(value => value != null && (!Number.isInteger(value) || value < 1))) {
        throw new Error("سقف دفعات استفاده باید عدد صحیح مثبت باشد.");
      }
      const reward = Number(values.reward_type === "percent" ? values.reward_percent : values.reward_amount);
      if (!(reward > 0) || (values.reward_type === "percent" && reward > 100)) {
        throw new Error("مبلغ یا درصد تخفیف را وارد کنید.");
      }
    }
    const canSaveInvoiceConditions = customerClubRuleSupportsOnlinePaymentMessage(ruleType) || ruleType === "referral" || checkoutRule;
    if (!canSaveInvoiceConditions && invoiceConditions.length > 0) {
      message.error("برای تغییر نوع طرح، ابتدا شرط‌های فاکتور را حذف کنید.");
      return;
    }
    const hasInvoiceConditions = invoiceConditions.length > 0;
    if (ruleType === "leveling" && (values.rewards as ClubRewardItem[]).some(reward =>
      reward.kind === "discount" && hasInvalidInvoiceConditions(reward.invoice_conditions || []))) {
      throw new Error("شرط‌های فاکتور در پاداش‌های ارتقا را کامل کنید.");
    }
    if (hasInvoiceConditions) {
      if (hasInvalidInvoiceConditions(invoiceConditions)) {
        message.error("شرط‌های فاکتور و ردیف‌های آن را کامل کنید.");
        return;
      }
      if (hasInvalidCustomerClubServerCondition([...ruleConditionsAll, ...ruleConditionsAny], customerServerConditionFields)) {
        message.error("برای ترکیب شرط فاکتور با شرط مشتری، از فیلدهای مستقیم مشتری و عملگرهای قابل اجرا استفاده کنید.");
        return;
      }
      const { error } = await supabase.rpc("record_scope_condition_matches", { p_record: {}, p_condition: {} });
      if (error) {
        message.error("اجرای سروری شرط‌های فاکتور هنوز در دسترس نیست.");
        return;
      }
      nextConfig.invoice_conditions = invoiceConditions;
      nextConfig.invoice_customer_conditions_all = ruleConditionsAll;
      nextConfig.invoice_customer_conditions_any = ruleConditionsAny;
    } else {
      delete nextConfig.invoice_conditions;
      delete nextConfig.invoice_customer_conditions_all;
      delete nextConfig.invoice_customer_conditions_any;
    }
    if (!hasInvoiceConditions && hasInvalidCustomerClubServerCondition([...ruleConditionsAll, ...ruleConditionsAny], customerServerConditionFields)) {
      message.error("برای اجرای طرح از فیلدهای مستقیم مشتری و عملگرهای قابل اجرا استفاده کنید.");
      return;
    }
    if (customerClubRuleSupportsOnlinePaymentMessage(ruleType)) {
      nextConfig.online_payment_success_message =
        String(values.online_payment_success_message || "").trim() || undefined;
    } else {
      delete nextConfig.online_payment_success_message;
    }
    const payload = {
      name: values.name,
      rule_type: ruleType,
      reward_type: ruleType === "birthday" || ruleType === "leveling" ? "amount" : values.reward_type || "amount",
      reward_amount: Number(values.reward_amount || 0),
      reward_percent: Number(values.reward_percent || 0),
      max_reward_amount:
        values.max_reward_amount === undefined ||
        values.max_reward_amount === null
          ? null
          : Number(values.max_reward_amount),
      starts_at: values.timing_mode === "fixed" ? String(values.starts_at || "").trim() || null : null,
      ends_at: values.timing_mode === "fixed" ? String(values.ends_at || "").trim() || null : null,
      conditions_all: hasInvoiceConditions && !checkoutRule ? [] : ruleConditionsAll,
      conditions_any: hasInvoiceConditions && !checkoutRule ? [] : ruleConditionsAny,
      config: nextConfig,
      is_active: values.is_active !== false,
    };
    if (editingRule?.id && ruleType === "leveling") {
      const input = { p_rule: editingRule.id, p_changes: { ...payload, expected_updated_at: editingRule.updated_at } };
      const { data: affected, error: previewError } = await supabase.rpc("save_customer_club_level_discounts", input);
      if (previewError) throw previewError;
      let propagate = false;
      if (Number(affected) > 0) {
        const count = Number(affected).toLocaleString("fa-IR");
        const choice = await new Promise<boolean | undefined>((resolve) => {
          const dialog = modal.confirm({
            title: "تغییر کدهای پاداش صادرشده",
            zIndex: CUSTOMER_CLUB_MODAL_Z_INDEX + 300,
            content: <p>{count} کد فعال و استفاده‌نشده از این طرح وجود دارد.</p>,
            footer: (_, { OkBtn, CancelBtn }) => (
              <div className="flex flex-wrap justify-end gap-2">
                <CancelBtn />
                <Button onClick={() => { resolve(false); dialog.destroy(); }}>فقط کدهای جدید</Button>
                <OkBtn />
              </div>
            ),
            okText: "کدهای جدید و فعال قبلی",
            cancelText: "انصراف",
            onOk: () => resolve(true),
            onCancel: () => resolve(undefined),
          });
        });
        if (choice === undefined) return;
        propagate = choice;
      }
      const { error } = await supabase.rpc("save_customer_club_level_discounts", { ...input, p_apply_to_issued: propagate });
      if (error) throw error;
    } else {
      const query = editingRule?.id
        ? supabase.from("customer_loyalty_rules").update(payload).eq("id", editingRule.id)
          .is("config->>archived_at", null)
        : supabase.from("customer_loyalty_rules").insert(payload);
      const { data, error } = await query.select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("طرح دیگر در دسترس نیست. فهرست طرح‌ها را تازه کنید.");
    }
    message.success("طرح باشگاه مشتریان ذخیره شد");
    setRuleEditor(null);
    await loadData();
  };

  async function submitRule() {
    if (!canEdit || savingRule) return;
    setSavingRule(true);
    try {
      await saveRule();
    } catch (error) {
      const firstInvalid = (error as { errorFields?: Array<{ name: Array<string | number> }> })?.errorFields?.[0];
      if (firstInvalid) ruleForm.scrollToField(firstInvalid.name, { focus: true });
      else message.error(toFaErrorMessage(error, "ذخیره طرح ناموفق بود"));
    } finally {
      setSavingRule(false);
    }
  }

  function confirmRemoveRule() {
    if (!canEdit || !editingRule) return;
    const { id, name } = editingRule;
    modal.confirm({
      title: `حذف طرح «${name}»`,
      zIndex: CUSTOMER_CLUB_MODAL_Z_INDEX + 300,
      content: "طرح از فهرست حذف می‌شود و پاداش تازه‌ای صادر نمی‌کند. سوابق و پاداش‌های صادرشده در پروندهٔ مشتری باقی می‌مانند.",
      okText: "حذف طرح",
      cancelText: "انصراف",
      okButtonProps: { danger: true },
      onOk: async () => {
        const { error } = await supabase.rpc("archive_customer_club_rule", { p_rule_id: id });
        if (error) {
          message.error(toFaErrorMessage(error, "حذف طرح ناموفق بود."));
          throw error;
        }
        setRuleEditor(null);
        message.success("طرح از فهرست حذف شد.");
        await loadData();
      },
    });
  }

  const openDiscountModal = (row?: DiscountCode) => {
    setEditingDiscount(row || null);
    setDiscountInvoiceConditions(row?.invoice_conditions || []);
    setDiscountConditionsAll(
      Array.isArray(row?.conditions_all) ? row!.conditions_all : [],
    );
    setDiscountConditionsAny(
      Array.isArray(row?.conditions_any) ? row!.conditions_any : [],
    );
    setDiscountNotifications(row?.metadata?.notifications || {});
    discountForm.setFieldsValue({
      code: row?.code || "",
      title: row?.title || "",
      discount_type: row?.discount_type || "amount",
      discount_value: Number(row?.discount_value || 0),
      max_discount_amount: row?.max_discount_amount ?? undefined,
      starts_at: row?.starts_at || "",
      ends_at: row?.ends_at || "",
      max_uses: row?.max_uses ?? undefined,
      per_customer_max_uses: row?.per_customer_max_uses ?? undefined,
      is_active: row?.is_active !== false,
      code_scope:
        row?.metadata?.code_scope || (row?.customer_id ? "private" : "public"),
      customer_id: row?.customer_id || undefined,
    });
    setDiscountModalOpen(true);
  };

  const saveDiscount = async () => {
    const values = await discountForm.validateFields();
    if (hasInvalidInvoiceConditions(discountInvoiceConditions)) throw new Error("شرط‌های فاکتور و ردیف‌های آن را کامل کنید.");
    if (hasInvalidCustomerClubServerCondition([...discountConditionsAll, ...discountConditionsAny], customerServerConditionFields)) {
      throw new Error("شرط‌های مشتری را کامل کنید.");
    }
    const discountValue = validateCustomerClubCouponValue(values.discount_type, values.discount_value);
    if (values.starts_at && values.ends_at && values.starts_at > values.ends_at) throw new Error("تاریخ پایان باید بعد از شروع کد باشد.");
    if (
      values.code_scope === "private" &&
      !String(values.customer_id || "").trim()
    ) {
      throw new Error("برای کد تخفیف اختصاصی، مشتری را انتخاب کنید.");
    }
    const payload = {
      code: normalizeCustomerClubCode(values.code),
      title: values.title,
      discount_type: values.discount_type,
      discount_value: discountValue,
      max_discount_amount:
        values.max_discount_amount === undefined ||
        values.max_discount_amount === null
          ? null
          : Number(values.max_discount_amount),
      starts_at: String(values.starts_at || "").trim() || null,
      ends_at: String(values.ends_at || "").trim() || null,
      max_uses:
        values.max_uses === undefined || values.max_uses === null
          ? null
          : Number(values.max_uses),
      per_customer_max_uses:
        values.per_customer_max_uses === undefined ||
        values.per_customer_max_uses === null
          ? null
          : Number(values.per_customer_max_uses),
      invoice_conditions: discountInvoiceConditions,
      conditions_all: discountConditionsAll,
      conditions_any: discountConditionsAny,
      customer_id:
        values.code_scope === "private"
          ? String(values.customer_id || "").trim() || null
          : null,
      metadata: {
        ...editingDiscount?.metadata,
        notifications: discountNotifications,
        code_scope: values.code_scope === "private" ? "private" : "public",
      },
      is_active: values.is_active !== false,
    };
    const query = editingDiscount?.id
      ? supabase
          .from("customer_discount_codes")
          .update(payload)
          .eq("id", editingDiscount.id)
      : supabase.from("customer_discount_codes").insert([payload]);
    const { error } = await query;
    if (error) throw error;
    message.success("کد تخفیف ذخیره شد");
    setDiscountModalOpen(false);
    await loadData();
  };

  const openLedgerModal = () => {
    ledgerForm.resetFields();
    setLedgerNotifications({});
    ledgerForm.setFieldsValue({
      entry_type: "credit",
      effective_date: new Date().toISOString().slice(0, 10),
    });
    setLedgerModalOpen(true);
  };

  const saveLedgerEntry = async () => {
    const values = await ledgerForm.validateFields();
    const customerId = String(values.customer_id || "").trim();
    const payload = {
      customer_id: customerId,
      entry_type: values.entry_type,
      source_type: "manual",
      amount: Math.max(0, Number(values.amount || 0)),
      effective_date:
        String(values.effective_date || "").trim() ||
        new Date().toISOString().slice(0, 10),
      idempotency_key: `manual:${customerId}:${Date.now()}`,
      description: String(values.description || "").trim() || null,
      metadata: { notifications: ledgerNotifications },
    };
    const { error } = await supabase
      .from("customer_loyalty_ledger")
      .insert([payload]);
    if (error) throw error;
    await supabase.rpc("sync_customer_loyalty_balance", {
      p_customer_id: customerId,
    });
    message.success("اعتبار مشتری ثبت شد");
    setLedgerModalOpen(false);
    await loadData();
  };

  const renderPlanCard = (rule: LoyaltyRule, onEdit?: () => void) => {
    const timing = rule.config?.timing;
    const schedule = timing?.mode === "global" || timing?.mode === "personal"
      ? `${toPersianNumber(String(timing.days || 0))} روز از ${timing.mode === "global" ? "فعال‌سازی طرح" : "احراز شرایط مشتری"}`
      : [rule.starts_at && `از ${dateText(rule.starts_at)}`, rule.ends_at && `تا ${dateText(rule.ends_at)}`].filter(Boolean).join(" ") || "بدون محدودیت زمانی";
    const amount = rule.reward_type === "percent" ? rule.reward_percent : rule.reward_amount;
    const rewards = (rule.config?.extra_gifts || []).map(({ title, instructions }) => ({ title, detail: instructions }));
    if (amount > 0) {
      const value = rule.reward_type === "percent" ? `${toPersianNumber(String(amount))}٪` : formatPersianPrice(amount);
      rewards.unshift({ title: rule.rule_type === "invoice_discount" ? "تخفیف فاکتور" : "اعتبار باشگاه", detail: value });
    }
    return <CustomerClubPlanCard key={rule.id} name={rule.name} kind={rule.rule_type}
      kindLabel={ruleTypeLabel[rule.rule_type] || "طرح باشگاه"} active={rule.is_active} schedule={schedule} rewards={rewards} onEdit={onEdit} />;
  };

  const discountColumns: ColumnsType<DiscountCode> = useMemo(
    () => [
      {
        title: "کد",
        dataIndex: "code",
        key: "code",
        render: (value) => <Tag>{value}</Tag>,
      },
      { title: "عنوان", dataIndex: "title", key: "title" },
      {
        title: "تخفیف",
        key: "discount",
        render: (_, row) =>
          row.discount_type === "percent"
            ? `${toPersianNumber(String(row.discount_value || 0))}٪`
            : formatPersianPrice(row.discount_value || 0),
      },
      {
        title: "شروع",
        dataIndex: "starts_at",
        key: "starts_at",
        render: dateText,
      },
      {
        title: "پایان",
        dataIndex: "ends_at",
        key: "ends_at",
        render: dateText,
      },
      {
        title: "وضعیت",
        dataIndex: "is_active",
        key: "is_active",
        render: (value) => (
          <Tag color={value !== false ? "green" : "default"}>
            {value !== false ? "فعال" : "غیرفعال"}
          </Tag>
        ),
      },
      {
        title: "عملیات",
        key: "actions",
        render: (_, row) => (
          <Button
            size="small"
            onClick={() => openDiscountModal(row)}
            disabled={!canEdit}
          >
            ویرایش
          </Button>
        ),
      },
    ],
    [canEdit],
  );

  const ledgerColumns: ColumnsType<LedgerRow> = useMemo(
    () => [
      {
        title: "مشتری",
        key: "customer",
        render: (_, row) => getCustomerTitle(row.customer),
      },
      {
        title: "نوع",
        dataIndex: "entry_type",
        key: "entry_type",
        render: (value) => entryTypeLabel[String(value)] || value,
      },
      { title: "منبع", dataIndex: "source_type", key: "source_type" },
      {
        title: "مبلغ",
        dataIndex: "amount",
        key: "amount",
        align: "right",
        render: (value) => (
          <span className="persian-number">
            {formatPersianPrice(value || 0)}
          </span>
        ),
      },
      {
        title: "تاریخ اثر",
        dataIndex: "effective_date",
        key: "effective_date",
        render: dateText,
      },
      {
        title: "توضیحات",
        dataIndex: "description",
        key: "description",
        render: (value) => value || "-",
      },
    ],
    [],
  );

  const eventColumns: ColumnsType<ClubEvent> = useMemo(
    () => [
      { title: "رویداد", dataIndex: "title", key: "title" },
      {
        title: "مشتری",
        key: "customer",
        render: (_, row) => getCustomerTitle(row.customer),
      },
      {
        title: "جزئیات",
        key: "details",
        render: (_, row) =>
          row.payload?.amount
            ? formatPersianPrice(Number(row.payload.amount))
            : row.payload?.to
              ? `سطح ${row.payload.to}`
              : "-",
      },
      {
        title: "زمان",
        dataIndex: "created_at",
        key: "created_at",
        render: dateText,
      },
    ],
    [],
  );

  const ruleFormContent = ruleEditor && (
    <Form form={ruleForm} layout="vertical" disabled={!canEdit || savingRule}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <ClubField
          form={ruleForm}
          name="name"
          field={clubFields.ruleName}
          required
        />
        {selectedRuleType === "leveling" ? <Form.Item name="rule_type" hidden><Input /></Form.Item> : (
          <ClubField form={ruleForm} name="rule_type" field={clubFields.ruleType} required />
        )}
        {selectedRuleType === "invoice_discount" && <>
          <ClubField form={ruleForm} name="max_uses" field={clubFields.maxUses} />
          <ClubField form={ruleForm} name="per_customer_max_uses" field={clubFields.perCustomerUses} />
        </>}
        <CustomerClubScheduleFields form={ruleForm} locked={Boolean(editingRule?.club_activated_at)} fixedDates={<>
        <ClubField
          form={ruleForm}
          name="starts_at"
          field={clubFields.start}
        />
        <ClubField form={ruleForm} name="ends_at" field={clubFields.end} />
        </>} />
        <ClubField
          form={ruleForm}
          name="is_active"
          field={clubFields.active}
        />
      </div>
      <section aria-label="پاداش‌های طرح" className="mb-5 rounded-xl border border-gray-200 p-3 dark:border-gray-700">
        <Typography.Title level={5}>پاداش‌های طرح</Typography.Title>
        {selectedRuleType === "leveling" ? <CustomerClubPromotionFields form={ruleForm} levels={levelOptions} renderDiscountConditions={renderInvoiceConditionEditor} /> : (
          <>
            <div className="grid gap-x-3 md:grid-cols-2">
              {selectedRuleType !== "birthday" && <ClubField form={ruleForm} name="reward_type" field={clubFields.rewardType} />}
              {selectedRuleType === "birthday" || ruleRewardType === "amount"
                ? <ClubField form={ruleForm} name="reward_amount" field={clubFields.amount} />
                : <ClubField form={ruleForm} name="reward_percent" field={clubFields.percent} />}
              {selectedRuleType !== "birthday" && <ClubField form={ruleForm} name="max_reward_amount" field={clubFields.maxAmount} />}
            </div>
            <CustomerClubPlanGiftFields />
          </>
        )}
      </section>
      <div className="mt-2 space-y-4">
        {supportsOnlinePaymentMessage && <>
          <Form.Item
            name="online_payment_success_message"
            label="پیام پس از پرداخت آنلاین"
          >
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 5 }}
              placeholder="مثال: {{نام مشتری}} عزیز، {{مبلغ پاداش}} اعتبار از طرح {{نام طرح}} به شما تعلق گرفت."
            />
          </Form.Item>
          <Text type="secondary" className="!block !text-xs">
            {
              "متغیرهای قابل استفاده: {{نام مشتری}}، {{نام طرح}}، {{مبلغ پاداش}}، {{مبلغ پرداخت}} و {{کد تخفیف}}"
            }
          </Text>
        </>}
        {selectedRuleType === "referral" && <Alert
          type="info"
          showIcon
          message="پاداش این طرح به معرف مشتری تعلق می‌گیرد"
          description="در پروندهٔ مشتری جدید، نوع معرف و رکورد معرف را انتخاب کنید. برای ثبت هدیه در پنل، معرفِ کارمند یا تأمین‌کننده باید به پروندهٔ مشتری متصل باشد."
        />}
        {requiredRuleConditions.length > 0 && <section aria-label="شرط‌های الزامی طرح"
          className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
          <div className="mb-2 text-sm font-semibold">شرط‌های الزامی طرح</div>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {requiredRuleConditions.map((condition) => <li key={condition}>{condition}</li>)}
          </ul>
        </section>}
        <div>
          <div className="mb-2 text-sm font-semibold">
            همهٔ شرط‌های مشتری
          </div>
          <WorkflowConditionsGroup
            value={ruleConditionsAll}
            onChange={setRuleConditionsAll}
            fields={conditionFields}
            priceCurrencyLabel={currencyLabel}
            dynamicOptions={dynamicOptions}
            relationOptions={relationOptions}
            popupContainer={resolveOverlayPopupContainer}
            overlayZIndexBase={CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX}
          />
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold">
            حداقل یکی از شرط‌های مشتری
          </div>
          <WorkflowConditionsGroup
            value={ruleConditionsAny}
            onChange={setRuleConditionsAny}
            fields={conditionFields}
            priceCurrencyLabel={currencyLabel}
            dynamicOptions={dynamicOptions}
            relationOptions={relationOptions}
            popupContainer={resolveOverlayPopupContainer}
            overlayZIndexBase={CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX}
          />
        </div>
        {(supportsInvoiceConditions || invoiceConditions.length > 0) &&
          renderInvoiceConditionEditor(invoiceConditions, setInvoiceConditions)}
      </div>
    </Form>
  );

  if (!featureEnabled || !canView) {
    return (
      <div className="p-4 md:p-8 max-w-[1200px] mx-auto">
        <Empty
          description={
            !featureEnabled
              ? "باشگاه مشتریان در پلن فعلی فعال نیست"
              : "دسترسی مشاهده باشگاه مشتریان را ندارید"
          }
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1500px] mx-auto animate-fadeIn">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold text-gray-900 dark:text-gray-100">
            باشگاه مشتریان
          </h1>
          <Text type="secondary">
            مدیریت اعتبار، طرح‌های تشویقی، سطح‌بندی و کدهای تخفیف روی همان
            رکوردهای مشتریان
          </Text>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => void loadData()}
          loading={loading}
        >
          بروزرسانی
        </Button>
      </div>

      <Tabs
        activeKey={searchParams.get("tab") || "summary"}
        onChange={(tab) => {
          if (tab !== "rules" && ruleEditor === "plans") setRuleEditor(null);
          setSearchParams({ tab }, { replace: true });
        }}
        items={[
          {
            key: "summary",
            label: "خلاصه",
            children: (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                  <Card>
                    <Statistic title="مشتریان" value={summary.customerCount} />
                  </Card>
                  <Card>
                    <Statistic
                      title="اعتبار فعال"
                      value={summary.totalCredit}
                      formatter={(value) =>
                        formatPersianPrice(Number(value || 0))
                      }
                    />
                  </Card>
                  <Card>
                    <Statistic
                      title="مانده مشتریان"
                      value={summary.totalBalance}
                      formatter={(value) =>
                        formatPersianPrice(Number(value || 0))
                      }
                    />
                  </Card>
                  <Card>
                    <Statistic
                      title="طرح‌های فعال"
                      value={summary.activeRules}
                    />
                  </Card>
                  <Card>
                    <Statistic
                      title="کدهای فعال"
                      value={summary.activeDiscounts}
                    />
                  </Card>
                </div>
                <Card title="آخرین رویدادهای باشگاه">
                  <Table
                    rowKey="id"
                    loading={loading}
                    dataSource={summaryClubEvents.slice(0, 12)}
                    columns={eventColumns}
                    pagination={false}
                    size="small"
                  />
                </Card>
              </div>
            ),
          },
          {
            key: "rules",
            label: "طرح‌ها",
            children: ruleEditor === "plans" ? (
              <div dir="rtl" className={editingRule ? "grid items-start gap-4 lg:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]" : "mx-auto max-w-5xl"}>
                {editingRule && renderPlanCard(editingRule)}
                <Card className="min-w-0" title={editingRule ? "ویرایش طرح" : "طرح جدید"} extra={
                  <Button type="text" icon={<ArrowRightOutlined />} disabled={savingRule} onClick={() => setRuleEditor(null)}>بازگشت به طرح‌ها</Button>
                }>
                  {ruleFormContent}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                    <Button type="primary" icon={<SaveOutlined />} loading={savingRule} onClick={() => void submitRule()}>ذخیرهٔ طرح</Button>
                    {editingRule && <Button danger type="text" icon={<DeleteOutlined />} disabled={savingRule} onClick={confirmRemoveRule}>حذف طرح</Button>}
                  </div>
                </Card>
              </div>
            ) : (
              <Spin spinning={loading}>
                <div dir="rtl" className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {rules.filter(({ rule_type }) => rule_type !== "leveling").map((rule) => renderPlanCard(rule, canEdit ? () => openRuleModal(rule) : undefined))}
                  {canEdit && <AddCustomerClubPlanCard onClick={() => openRuleModal()} />}
                </div>
                {!canEdit && !rules.some(({ rule_type }) => rule_type !== "leveling") && <Empty description="طرحی ثبت نشده است." />}
              </Spin>
            ),
          },
          {
            key: "leveling",
            label: "سطح‌بندی",
            children: (
              <CustomerLevelingTab canEdit={canEdit} notificationVariableFields={customerClubVariableFields}
                rewardPlans={rules.filter(({ rule_type }) => rule_type === "leveling").map((rule) => ({ id: rule.id, name: rule.name, levelKey: rule.config?.target_level }))}
                onAddReward={(level) => openRuleModal(undefined, level)}
                onEditReward={(id) => openRuleModal(rules.find((rule) => rule.id === id))} />
            ),
          },
          {
            key: "gifts",
            label: "تحویل هدیه‌ها",
            children: <CustomerClubGiftFulfillment canEdit={canEdit} />,
          },
          {
            key: "discounts",
            label: "کدهای تخفیف",
            children: (
              <Card
                title="کدهای تخفیف"
                extra={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => openDiscountModal()}
                    disabled={!canEdit}
                  >
                    کد جدید
                  </Button>
                }
              >
                <Table
                  rowKey="id"
                  loading={loading}
                  dataSource={discountCodes}
                  columns={discountColumns}
                  size="small"
                />
              </Card>
            ),
          },
          {
            key: "ledger",
            label: "دفتر اعتبار",
            children: (
              <Card
                title="دفتر اعتبار مشتریان"
                extra={
                  <Button
                    type="primary"
                    icon={<GiftOutlined />}
                    onClick={openLedgerModal}
                    disabled={!canEdit}
                  >
                    ثبت اعتبار
                  </Button>
                }
              >
                <Table
                  rowKey="id"
                  loading={loading}
                  dataSource={ledgerRows}
                  columns={ledgerColumns}
                  size="small"
                />
              </Card>
            ),
          },
        ]}
      />

      {ruleEditor === "level" && <Modal
        title={editingRule ? "ویرایش طرح پاداش ارتقا" : "طرح جدید پاداش ارتقا"}
        open
        onCancel={() => setRuleEditor(null)}
        onOk={() => void submitRule()}
        okText="ذخیره"
        cancelText="انصراف"
        width={980}
        zIndex={CUSTOMER_CLUB_MODAL_Z_INDEX}
        confirmLoading={savingRule}
        okButtonProps={{ icon: <SaveOutlined />, disabled: !canEdit }}
        footer={(_, { OkBtn, CancelBtn }) => <div className="flex flex-wrap items-center justify-between gap-2">
          {canEdit && editingRule && <Button danger type="text" icon={<DeleteOutlined />} disabled={savingRule} onClick={confirmRemoveRule}>حذف طرح</Button>}
          <div className="ms-auto"><CancelBtn /><OkBtn /></div>
        </div>}
      >
        {ruleFormContent}
      </Modal>}

      <Modal
        title={editingDiscount ? "ویرایش کد تخفیف" : "کد تخفیف جدید"}
        open={discountModalOpen}
        onCancel={() => setDiscountModalOpen(false)}
        onOk={() =>
          void saveDiscount().catch((err) =>
            message.error(toFaErrorMessage(err, "ذخیره کد تخفیف ناموفق بود")),
          )
        }
        okText="ذخیره"
        cancelText="انصراف"
        width={980}
        zIndex={CUSTOMER_CLUB_MODAL_Z_INDEX}
      >
        <Form form={discountForm} layout="vertical">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ClubField
              form={discountForm}
              name="code_scope"
              field={{ ...clubFields.discountScope, readonly: Boolean(editingDiscount?.metadata?.award_id) }}
            />
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <ClubField
                  form={discountForm}
                  name="code"
                  field={{ ...clubFields.discountCode, readonly: Boolean(editingDiscount?.metadata?.award_id) }}
                  required
                  onChange={(value) =>
                    discountForm.setFieldValue(
                      "code",
                      normalizeCustomerClubCode(value),
                    )
                  }
                />
              </div>
              <Button
                aria-label="ساخت کد پیشنهادی"
                disabled={Boolean(editingDiscount?.metadata?.award_id)}
                icon={<ThunderboltOutlined />}
                onClick={() =>
                  discountForm.setFieldValue(
                    "code",
                    `${tenantCodePrefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
                  )
                }
              />
            </div>
            <ClubField
              form={discountForm}
              name="customer_id"
              field={{ ...clubFields.customer, readonly: Boolean(editingDiscount?.metadata?.award_id) }}
            />
            <ClubField
              form={discountForm}
              name="title"
              field={clubFields.discountTitle}
              required
            />
            <ClubField
              form={discountForm}
              name="discount_type"
              field={clubFields.discountType}
            />
            <ClubField
              form={discountForm}
              name="discount_value"
              field={discountType === "percent"
                ? { ...clubFields.discountValue, type: FieldType.PERCENTAGE, labels: { fa: "درصد تخفیف" } }
                : clubFields.discountValue}
            />
            <ClubField
              form={discountForm}
              name="max_discount_amount"
              field={clubFields.maxDiscount}
            />
            <ClubField
              form={discountForm}
              name="max_uses"
              field={clubFields.maxUses}
            />
            <ClubField
              form={discountForm}
              name="per_customer_max_uses"
              field={clubFields.perCustomerUses}
            />
            <ClubField
              form={discountForm}
              name="starts_at"
              field={clubFields.start}
            />
            <ClubField
              form={discountForm}
              name="ends_at"
              field={clubFields.end}
            />
            <ClubField
              form={discountForm}
              name="is_active"
              field={clubFields.active}
            />
          </div>
          <div className="mt-2 space-y-4">
            <div>
              <div className="mb-2 text-sm font-semibold">
                همه شرط‌های هدف‌گیری
              </div>
              <WorkflowConditionsGroup
                value={discountConditionsAll}
                onChange={setDiscountConditionsAll}
                fields={conditionFields}
                priceCurrencyLabel={currencyLabel}
                dynamicOptions={dynamicOptions}
                relationOptions={relationOptions}
                popupContainer={resolveOverlayPopupContainer}
                overlayZIndexBase={CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX}
              />
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold">
                حداقل یکی از شرط‌ها
              </div>
              <WorkflowConditionsGroup
                value={discountConditionsAny}
                onChange={setDiscountConditionsAny}
                fields={conditionFields}
                priceCurrencyLabel={currencyLabel}
                dynamicOptions={dynamicOptions}
                relationOptions={relationOptions}
                popupContainer={resolveOverlayPopupContainer}
                overlayZIndexBase={CUSTOMER_CLUB_CONDITION_OVERLAY_Z_INDEX}
              />
            </div>
          </div>
          {renderInvoiceConditionEditor(discountInvoiceConditions, setDiscountInvoiceConditions)}
          <CustomerClubNotificationActions
            value={discountNotifications}
            onChange={setDiscountNotifications}
            variableFields={customerClubVariableFields}
            disabled={!canEdit}
          />
        </Form>
      </Modal>

      <Modal
        title="ثبت اعتبار مشتری"
        open={ledgerModalOpen}
        onCancel={() => setLedgerModalOpen(false)}
        onOk={() =>
          void saveLedgerEntry().catch((err) =>
            message.error(toFaErrorMessage(err, "ثبت اعتبار ناموفق بود")),
          )
        }
        okText="ثبت"
        cancelText="انصراف"
        zIndex={CUSTOMER_CLUB_MODAL_Z_INDEX}
      >
        <Form form={ledgerForm} layout="vertical">
          <ClubField
            form={ledgerForm}
            name="customer_id"
            field={clubFields.customer}
            required
          />
          <ClubField
            form={ledgerForm}
            name="entry_type"
            field={clubFields.entryType}
          />
          <ClubField
            form={ledgerForm}
            name="amount"
            field={clubFields.ledgerAmount}
            required
          />
          <ClubField
            form={ledgerForm}
            name="effective_date"
            field={clubFields.effectiveDate}
          />
          <ClubField
            form={ledgerForm}
            name="description"
            field={clubFields.description}
          />
          <CustomerClubNotificationActions
            value={ledgerNotifications}
            onChange={setLedgerNotifications}
            variableFields={customerClubVariableFields}
            disabled={!canEdit}
          />
        </Form>
      </Modal>
    </div>
  );
};

export default CustomerClubPage;
