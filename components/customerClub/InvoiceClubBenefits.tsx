import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Collapse, Input, Space, Tag } from 'antd';
import { GiftOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { useOrgPlanFeature } from '../../hooks/useOrgPlanFeature';
import { formatPersianPrice } from '../../utils/persianNumberFormatter';
import { normalizeCustomerClubCode } from '../../utils/customerClub';
import { fetchSessionBootstrap } from '../../utils/sessionCache';
import { getSelectedOrganizationId } from '../../utils/organizationContext';
import { getCustomerClubInvoiceConditionTables, getCustomerClubServerOperatorOptions } from '../../utils/customerClubConditions';
import { getWorkflowConditionFields } from '../../utils/workflowHelpers';
import type { WorkflowCondition } from '../../utils/workflowTypes';
import { loadWorkflowConditionEditorOptions } from '../../utils/workflowConditionOptions';
import { getFieldLabelFa } from '../../utils/fieldLabel';

export type InvoiceClubPart = { title: string; type: 'percent' | 'amount'; value: number; amount: number };
export type InvoiceClubCalculation = {
  rows: { club: number; total: number; vat: number; parts?: InvoiceClubPart[] }[];
  applications: (InvoiceClubPart & { key: string; scope: 'row' | 'invoice' })[];
  issues: { key: string; message: string }[];
  manualGlobal: number;
  clubGlobal: number;
  total: number;
};
type ClubOption = {
  key: string;
  title: string;
  code?: string;
  discount_type: 'percent' | 'amount';
  discount_value: number;
  cap?: number;
  ends_at?: string;
  conditions: WorkflowCondition[];
};
type ClubAward = { id: string; title: string; instructions?: string; remaining?: number; expiresAt?: string; kind: string; code?: string };
type Checkout = { options: ClubOption[]; awards: ClubAward[]; calculation?: InvoiceClubCalculation };
export type InvoiceClubDraft = {
  [field: string]: unknown;
  club_discount_selections: string[];
  invoiceItems: Record<string, any>[];
  payments?: Record<string, any>[];
  global_discount_type?: string;
  global_discount_value?: number;
};
const emptyCheckout: Checkout = { options: [], awards: [] };

export async function fetchInvoiceClubCheckout(customerId: string, invoiceId?: string, draft?: InvoiceClubDraft) {
  const { data, error } = await supabase.rpc('invoice_club_checkout', {
    p_customer: customerId,
    p_invoice: invoiceId || null,
    p_draft: draft || null,
  });
  if (error) throw error;
  return (data || emptyCheckout) as Checkout;
}

export function useInvoiceClubCheckout({
  customerId, orgId, invoiceId, draft, enabled = true,
}: {
  customerId?: string; orgId?: string; invoiceId?: string; draft?: InvoiceClubDraft; enabled?: boolean;
}) {
  const [activeOrg, setActiveOrg] = React.useState<string>();
  const selectedOrg = orgId || getSelectedOrganizationId();
  React.useEffect(() => {
    if (!enabled || selectedOrg || !customerId) return;
    let live = true;
    void fetchSessionBootstrap(supabase).then(session => { if (live) setActiveOrg(session.orgId || undefined); }).catch(() => {});
    return () => { live = false; };
  }, [enabled, selectedOrg, customerId]);
  const scope = selectedOrg || activeOrg;
  const allowed = useOrgPlanFeature('customer_club', enabled ? scope || '' : '');
  const canLoad = Boolean(allowed && enabled && customerId && scope);
  const query = useQuery({
    queryKey: ['invoice-club-options', scope, customerId, invoiceId],
    queryFn: () => fetchInvoiceClubCheckout(customerId!, invoiceId),
    enabled: canLoad,
    staleTime: 10_000,
  });
  const preview = useQuery({
    queryKey: ['invoice-club-preview', scope, customerId, invoiceId, draft],
    queryFn: () => fetchInvoiceClubCheckout(customerId!, invoiceId, draft),
    enabled: canLoad && Boolean(draft?.club_discount_selections.length),
    staleTime: 10_000,
    retry: false,
  });
  const checkout = canLoad ? query.data || emptyCheckout : emptyCheckout;
  const options = [...new Map([...checkout.options, ...(canLoad ? preview.data?.options || [] : [])].map(option => [option.key, option])).values()];
  return { allowed: canLoad, checkout: { ...checkout, options },
    calculation: canLoad ? preview.data?.calculation : undefined,
    retryOptions: canLoad && query.isError ? () => void query.refetch() : undefined,
    fetchingOptions: query.isFetching,
    loading: canLoad && preview.isFetching,
    failed: canLoad && Boolean(draft?.club_discount_selections.length) && preview.isError };
}

const dateLabel = (value?: string) => value
  ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran' }).format(new Date(value)) : '';
const amountLabel = (type: string, value: number) => type === 'percent'
  ? `${formatPersianPrice(value)}٪` : formatPersianPrice(value);

function ConditionDetails({ conditions }: { conditions: WorkflowCondition[] }) {
  const tables = getCustomerClubInvoiceConditionTables();
  const fields = getWorkflowConditionFields('invoices');
  const usedFields = [...fields, ...tables.flatMap(table => table.fields)].filter(field =>
    conditions.some(condition => condition.field === field.key ||
      (Array.isArray(condition.value) && condition.value.some(child => child?.field === field.key))));
  const [options, setOptions] = React.useState<Awaited<ReturnType<typeof loadWorkflowConditionEditorOptions>>>();
  React.useEffect(() => {
    let current = true;
    void loadWorkflowConditionEditorOptions('invoices', usedFields)
      .then(values => { if (current) setOptions(values); }).catch(() => {});
    return () => { current = false; };
  }, [conditions]);
  const renderCondition = (condition: WorkflowCondition) => {
    const field = usedFields.find(field => field.key === condition.field);
    if (!field) return 'شرط ثبت‌شده در طرح';
    const formatValue = (value: unknown) => {
      const raw = String(value ?? '');
      if (!raw || typeof value === 'object') return '';
      const available = [
        ...(field.options || []),
        ...(options?.relationOptions[field.key] || []),
        ...(field.dynamicOptionsCategory ? options?.dynamicOptions[field.dynamicOptionsCategory] || [] : []),
      ];
      return available.find(option => String(option.value) === raw)?.label
        || (field.type === 'relation' || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw) ? 'مقدار تعیین‌شده' : raw);
    };
    const values = Array.isArray(condition.value) ? condition.value : [condition.value];
    const operator = getCustomerClubServerOperatorOptions(field).find(option => option.value === condition.operator);
    return [getFieldLabelFa(field), operator?.label, values.map(formatValue).filter(Boolean).join('، ')].filter(Boolean).join(' · ');
  };
  return <ul className="m-0 list-inside list-disc space-y-1">
    {conditions.map((condition, index) => {
      const table = tables.find(table => table.key === condition.field);
      return <li key={condition.id || index}>
        {table && Array.isArray(condition.value)
          ? <>{table.label} · {table.key === 'invoiceItems' ? 'هر قلم واجد شرایط' : 'ردیف پرداخت واجد شرایط'}
              <ul className="list-inside list-disc pr-4">{condition.value.map((child, childIndex) =>
                <li key={child.id || childIndex}>{renderCondition(child)}</li>)}</ul></>
          : renderCondition(condition)}
      </li>;
    })}
  </ul>;
}

export function InvoiceClubBenefits({
  state, selections, onChange, snapshot,
}: {
  state: ReturnType<typeof useInvoiceClubCheckout>;
  selections: string[];
  onChange?: (selections: string[]) => void;
  snapshot?: InvoiceClubCalculation;
}) {
  const [code, setCode] = React.useState('');
  const [showCode, setShowCode] = React.useState(false);
  const { checkout, calculation, allowed, loading, failed } = state;
  const selectionKey = (option: ClubOption) => {
    const typedKey = option.code ? `text:${normalizeCustomerClubCode(option.code)}` : '';
    return typedKey && selections.includes(typedKey) ? typedKey : option.key;
  };
  const registeredOptions = new Set(checkout.options.map(selectionKey));
  const rewardCodes = new Set(checkout.options.map(option => option.code).filter(Boolean));
  const awards = checkout.awards.filter(award => award.kind !== 'discount' || !rewardCodes.has(award.code));
  const extraSelections = selections.filter(key => !registeredOptions.has(key));
  const visibleCount = checkout.options.length + awards.length + extraSelections.length;
  const applied = calculation?.applications || snapshot?.applications || [];
  const canEdit = allowed && Boolean(onChange);
  if (!visibleCount && !applied.length && !canEdit) return null;
  const toggle = (key: string) => onChange?.(selections.includes(key)
    ? selections.filter(value => value !== key) : [...selections, key]);
  const addCode = () => {
    const normalized = normalizeCustomerClubCode(code);
    if (!normalized) return;
    const known = checkout.options.find(option => option.code === normalized)?.key || `text:${normalized}`;
    if (!selections.includes(known)) toggle(known);
    setCode('');
  };
  const items = [
    ...checkout.options.map(option => ({
      key: option.key,
      label: <span>{option.title} <Tag>{amountLabel(option.discount_type, option.discount_value)}</Tag></span>,
      extra: canEdit && <Button size="small" type={selections.includes(selectionKey(option)) ? 'default' : 'primary'}
        onClick={event => { event.stopPropagation(); toggle(selectionKey(option)); }}>
        {selections.includes(selectionKey(option)) ? 'برداشتن' : 'اعمال'}
      </Button>,
      children: <Space direction="vertical" size={4}>
        {option.code && <span>کد تخفیف {option.code}</span>}
        {option.ends_at && <span>انقضا {dateLabel(option.ends_at)}</span>}
        {option.cap && <span>سقف تخفیف {formatPersianPrice(option.cap)}</span>}
        {option.conditions.length > 0 && <ConditionDetails conditions={option.conditions} />}
        {calculation?.issues.filter(issue => issue.key === selectionKey(option)).map(issue =>
          <span key={issue.message} className="text-red-600 dark:text-red-300">{issue.message}</span>)}
      </Space>,
    })),
    ...awards.map(award => ({
      key: award.id,
      label: <span>{award.title} {award.kind === 'credit' ? <Tag>اعتبار {formatPersianPrice(award.remaining || 0)}</Tag> : award.kind === 'gift' ? <Tag>هدیه</Tag> : null}</span>,
      children: <Space direction="vertical" size={4}>
        {award.instructions && <span>{award.instructions}</span>}
        {award.expiresAt && <span>انقضا {dateLabel(award.expiresAt)}</span>}
      </Space>,
    })),
  ];
  return <div className="mb-3 space-y-2" dir="rtl">
    {(visibleCount > 0 || applied.length > 0) && <Collapse size="small" items={[{
      key: 'benefits',
      label: <span><GiftOutlined className="ml-2" />پاداش‌های باشگاه مشتریان{visibleCount > 0 ? ` (${visibleCount.toLocaleString('fa-IR')})` : ''}</span>,
      children: <div className="space-y-2">
        {items.length > 0 && <Collapse size="small" ghost items={items} />}
        {extraSelections.map(key => <div key={key} className="flex flex-wrap items-center gap-2">
          <span>{applied.find(entry => entry.key === key)?.title || (key.startsWith('text:') ? key.slice(5) : 'پاداش انتخاب‌شده')}</span>
          {canEdit && <Button size="small" onClick={() => toggle(key)}>برداشتن</Button>}
        </div>)}
        {applied.map(entry => <Tag key={entry.key}>{entry.title} · {formatPersianPrice(entry.amount)}</Tag>)}
      </div>,
    }]} />}
    {canEdit && (showCode
      ? <Space.Compact>
          <Input aria-label="کد تخفیف" placeholder="کد تخفیف" value={code} maxLength={80}
            onChange={event => setCode(event.target.value)} onPressEnter={event => { event.preventDefault(); addCode(); }} />
          <Button onClick={addCode}>اعمال کد</Button>
        </Space.Compact>
      : <Button type="link" size="small" onClick={() => setShowCode(true)}>وارد کردن کد تخفیف</Button>)}
    {canEdit && state.retryOptions && (
      <Button type="link" size="small" loading={state.fetchingOptions} onClick={state.retryOptions}>
        دریافت دوبارهٔ فهرست پاداش‌ها
      </Button>
    )}
    {loading && <span role="status" className="block text-xs">در حال بررسی پاداش‌ها…</span>}
    {(failed || calculation?.issues.length) ? <Alert type="warning" showIcon
      message={calculation?.issues[0]?.message || 'محاسبهٔ پاداش انتخاب‌شده انجام نشد. دوباره تلاش کنید.'} /> : null}
  </div>;
}
