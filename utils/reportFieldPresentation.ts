import type { ModuleField } from '../types';
import { formatReportFieldValue, isReportRecordId, isReportRelationType, reportLookupValue, reportOptionLabel, reportValueItems } from '../supabase/functions/_shared/report-field-presentation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { findRelationOption } from './optionHelpers';
import { localizeFinancialValue } from './financialValueLabels';
import { getTaskReportProcessSnapshotField, isReportTaskProcessFieldKey } from './reportTaskProcessFields';
import { getTaskStatusLabel } from './processTaskStatusOptions';
import { parseReportTableFieldKey } from './reporting';
import { buildSurveyReportFieldsFromSnapshot, parseSurveyTemplateFieldKey } from './surveyTemplates';
import { formatReportUserIdentity, isReportAssigneeField, isReportUserIdentityField, reportIdentityUserId, type ReportUserIdentityRow } from '../supabase/functions/_shared/report-user-identity';

export const formatReportCellValue = (
  field: ModuleField & { __reportTaskRuntimeStatus?: boolean },
  row: Record<string, any>,
  relationOptions: Record<string, Array<{ label: string; value: string }>>,
  currencyLabel = '',
) => {
  const value = row[field.key];
  if (field.__reportTaskRuntimeStatus) {
    return formatReportFieldValue({ type: 'status' }, value, () => getTaskStatusLabel(value, row, field.options));
  }

  const snapshot = isReportTaskProcessFieldKey(field.key)
    ? getTaskReportProcessSnapshotField(row, field.key)
    : parseSurveyTemplateFieldKey(field.key) && row.template_schema_snapshot
      ? buildSurveyReportFieldsFromSnapshot(row.template_schema_snapshot).find(candidate => candidate.key === field.key)
      : null;
  const effective = snapshot || field;
  const table = parseReportTableFieldKey(field.key);
  const storedRow = table ? row.__report_table_rows?.[table.blockId] : row;
  const storedKey = table?.columnKey || field.key;
  const fallbackLabel = isReportRelationType(effective.type)
    ? storedRow?.[storedKey + '_label'] || storedRow?.[storedKey + '_name'] || storedRow?.[storedKey + '_title']
      || storedRow?.[storedKey + '_bank_name'] || storedRow?.[storedKey + '_full_name'] || storedRow?.[storedKey + '_display']
    : null;
  const userField = isReportAssigneeField(field.key) || isReportUserIdentityField(effective);
  const lookup = (item: unknown) => (userField && row.__report_user_labels?.get(reportIdentityUserId(item)))
    || reportOptionLabel(field.options, item)
    || row.__report_value_labels?.[field.key]?.get(String(item))
    || reportOptionLabel(relationOptions[field.key], item)
    || findRelationOption({ ...effective, key: field.key }, item, relationOptions)?.label
    || (effective.type === 'status' ? localizeFinancialValue(item, 'status')
      : ['payment_method', 'payment_type'].includes(storedKey) ? localizeFinancialValue(item, 'payment_type') : '')
    || fallbackLabel;
  const presentation = isReportAssigneeField(field.key) ? { type: 'user' } : effective;
  const shownValue = effective.type === 'percentage_or_amount' && value != null && typeof value !== 'object'
    ? { value, type: storedRow?.[storedKey + '_type'] || 'amount' } : value;
  return formatReportFieldValue(presentation, shownValue, lookup, currencyLabel);
};

export async function loadReportResultUserLabels(client: SupabaseClient, fields: ModuleField[], rows: Record<string, any>[]) {
  const ids = new Set<string>();
  const userFields = fields.filter(field => isReportAssigneeField(field.key) || isReportUserIdentityField(field));
  for (const row of rows) for (const field of userFields) {
    for (const item of reportValueItems(row[field.key])) {
      const id = reportIdentityUserId(reportLookupValue(item));
      if (id) ids.add(id);
    }
  }
  const requested = [...ids];
  const labels = new Map<string, string>();
  for (let offset = 0; offset < requested.length; offset += 100) {
    const { data, error } = await client.rpc('get_report_user_identities', { p_user_ids: requested.slice(offset, offset + 100) });
    if (error) break;
    for (const identity of (data || []) as ReportUserIdentityRow[]) labels.set(identity.id, formatReportUserIdentity(identity));
  }
  return labels;
}

export async function loadReportResultValueLabels(
  client: SupabaseClient,
  fields: ModuleField[],
  rows: Record<string, any>[],
  relationOptions: Record<string, Array<{ label: string; value: string }>>,
  orgId?: string | null,
) {
  const labels: Record<string, Map<string, string>> = {};
  for (const field of fields) {
    const category = field.dynamicOptionsCategory;
    const relationField = (field.type === 'relation' || field.type === 'multi_relation') && !isReportUserIdentityField(field);
    if (!relationField && !(category && orgId)) continue;
    const relation = field.multiRelationConfig || field.relationConfig;
    const sources = relation?.sourceModules?.length ? relation.sourceModules : [relation];
    const known = new Set([...(field.options || []), ...(relationOptions[field.key] || [])].map(option => String(option.value)));
    const ids = new Set<string>();
    for (const row of rows) {
      for (const raw of reportValueItems(row[field.key])) {
        const value = reportLookupValue(raw);
        if (typeof value !== 'string' || !value || known.has(value)) continue;
        if (!relationField || (isReportRecordId(value) && !value.includes(':') && !value.includes('_'))) ids.add(value);
      }
    }
    if (!ids.size) continue;
    const pending = [...ids];
    const fieldLabels = new Map<string, string>();
    labels[field.key] = fieldLabels;
    if (category && orgId) {
      for (let offset = 0; offset < pending.length; offset += 100) {
        const { data, error } = await client.from('dynamic_options').select('value,label')
          .eq('org_id', orgId).eq('category', category).in('value', pending.slice(offset, offset + 100));
        if (error) break;
        for (const option of data || []) if (option.label) fieldLabels.set(String(option.value), String(option.label));
      }
    }
    for (const source of sources) {
      if (!source?.targetModule) continue;
      for (let offset = 0; offset < pending.length; offset += 100) {
        const chunk = pending.slice(offset, offset + 100).filter(id => !fieldLabels.has(id));
        if (!chunk.length) continue;
        const { data, error } = await client.rpc('search_relation_options_v1', {
          p_target_module: source.targetModule,
          p_target_field: source.targetField || null,
          p_exact_ids: chunk,
          p_limit: chunk.length,
        });
        if (error) break;
        for (const option of data || []) {
          if (option.label && !isReportRecordId(option.label)) fieldLabels.set(String(option.value), String(option.label));
        }
      }
    }
  }
  return labels;
}

const reportChoiceTypes = new Set(['select', 'status', 'multi_select', 'checklist']);

export function decorateReportConditionOptions(field: ModuleField, value: unknown, options: Array<{ value: string; label: string }>) {
  const type = isReportAssigneeField(field.key) ? 'user' : field.type;
  if (!field.dynamicOptionsCategory && !reportChoiceTypes.has(type) && !isReportRelationType(type)) return options;
  const presentation = { ...field, type };
  const byValue = new Map<string, { value: string; label: string; disabled?: boolean }>(
    (field.options || []).map(option => [String(option.value), { value: String(option.value), label: option.label, disabled: option.disabled }]),
  );
  for (const option of options) byValue.set(option.value, option);
  for (const item of reportValueItems(value)) {
    const key = reportLookupValue(item);
    if ((typeof key !== 'string' && typeof key !== 'number') || key === '' || byValue.has(String(key))) continue;
    byValue.set(String(key), {
      value: String(key), disabled: true,
      label: formatReportFieldValue(presentation, item, raw => localizeFinancialValue(raw, field.type === 'status' ? 'status' : 'auto')),
    });
  }
  return [...byValue.values()].map(option => ({
    ...option,
    label: formatReportFieldValue({ ...presentation, options: [option] }, option.value),
  }));
}
