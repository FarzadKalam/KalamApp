import type { ReportDefinitionConfig } from './reporting';

export const REPORT_ARCHIVE_MODULE_ID = 'report_result_snapshots';
export const REPORTS_TAG_MODULE_ID = 'reports';
export const REPORT_SNAPSHOT_MAX_BYTES = 512 * 1024;
export const REPORT_SNAPSHOT_MAX_GROUPS = 250;
export const REPORT_SNAPSHOT_MAX_SAMPLE_ROWS = 50;
export const REPORT_COMPARE_MAX_ITEMS = 4;

export type ReportSnapshotSource = 'manual' | 'scheduled';

export type ReportSnapshotTag = {
  id: string;
  title: string;
  color: string;
};

export type ReportSnapshotMetricCard = {
  key: string;
  label: string;
  value: number;
  fieldType: string;
  tone?: 'increase' | 'decrease';
};

export type ReportSnapshotGroup = {
  key: string;
  label: string;
  row_count: number;
  value: number;
  metrics: Record<string, number>;
  tone?: 'increase' | 'decrease';
};

export type ReportSnapshotSummaryPayload = {
  version: 1;
  report_name: string;
  module_id: string;
  calculation_mode: 'normal' | 'difference' | 'percentage';
  metric_type: 'count' | 'sum' | 'avg' | 'difference';
  active_metric_key: string;
  active_metric_label: string;
  active_metric_field_type: string;
  output_modes: Array<'table' | 'bar' | 'pie' | 'line'>;
  total_row_count: number;
  group_count: number;
  total_metric_value: number;
  grouping_summary_label?: string | null;
  conditions_summary?: string[];
  metric_cards: ReportSnapshotMetricCard[];
  groups: ReportSnapshotGroup[];
  groups_truncated?: boolean;
  sample_columns?: Array<{ key: string; label: string; type?: string }>;
  sample_rows?: Array<Record<string, string | number | boolean | null>>;
  captured_from?: 'client' | 'server_runtime';
  captured_at: string;
};

export type ReportSnapshotMetadata = {
  id: string;
  org_id: string;
  report_id: string;
  name: string;
  description: string | null;
  source: ReportSnapshotSource;
  config_fingerprint: string;
  row_count: number;
  payload_bytes: number;
  captured_at: string;
  expires_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  tags?: ReportSnapshotTag[];
};

export type ReportSnapshotRecord = ReportSnapshotMetadata & {
  summary_payload: ReportSnapshotSummaryPayload;
};

export type ReportSnapshotComparisonItem = {
  id: string;
  label: string;
  captured_at: string;
  source: ReportSnapshotSource | 'live';
  config_fingerprint: string;
  row_count: number;
  total_metric_value: number;
  metric_label: string;
  metric_field_type: string;
};

export type ReportSnapshotComparisonRow = {
  key: string;
  label: string;
  values: Record<string, number | null>;
  counts: Record<string, number | null>;
  delta_from_first: number | null;
  delta_percent: number | null;
};

export type ReportSnapshotComparisonResult = {
  items: ReportSnapshotComparisonItem[];
  structure_mismatch: boolean;
  common_group_count: number;
  rows: ReportSnapshotComparisonRow[];
  total_delta: number | null;
  total_delta_percent: number | null;
};

const stableSortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableSortKeys);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return entries.reduce<Record<string, unknown>>((acc, [key, val]) => {
      acc[key] = stableSortKeys(val);
      return acc;
    }, {});
  }
  return value;
};

const fnv1aHash = (input: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

export const computeReportConfigFingerprint = (
  moduleId: string,
  config: Partial<ReportDefinitionConfig> | null | undefined,
): string => {
  const safe = config || {};
  const signature = stableSortKeys({
    module_id: String(moduleId || '').trim(),
    calculation_mode: safe.calculation_mode || 'normal',
    secondary_module_ids: Array.isArray(safe.secondary_module_ids) ? [...safe.secondary_module_ids].sort() : [],
    columns: Array.isArray(safe.columns) ? safe.columns : [],
    group_bys: Array.isArray(safe.group_bys) ? safe.group_bys : [],
    metric_type: safe.metric_type || 'count',
    metric_fields: Array.isArray(safe.metric_fields) ? [...safe.metric_fields].sort() : [],
    conditions_all: Array.isArray(safe.conditions_all) ? safe.conditions_all : [],
    conditions_any: Array.isArray(safe.conditions_any) ? safe.conditions_any : [],
    reference_report_ids: Array.isArray(safe.reference_report_ids) ? [...safe.reference_report_ids].sort() : [],
  });
  return `cfg-${fnv1aHash(JSON.stringify(signature))}`;
};

export const computeAggregateMetricTotal = (input: {
  mode: 'normal' | 'difference' | 'percentage';
  metricType: 'count' | 'sum' | 'avg' | 'difference';
  groups: ReadonlyArray<{
    value: number;
    row_count: number;
    increase?: number;
    decrease?: number;
    target?: number;
    total?: number;
  }>;
}): number => {
  const groups = Array.isArray(input.groups) ? input.groups : [];
  if (groups.length === 0) return 0;

  if (input.mode === 'difference') {
    const sumIncrease = groups.reduce((s, g) => s + Number(g.increase || 0), 0);
    const sumDecrease = groups.reduce((s, g) => s + Number(g.decrease || 0), 0);
    return Number((sumIncrease - sumDecrease).toFixed(2));
  }
  if (input.mode === 'percentage') {
    const sumTarget = groups.reduce((s, g) => s + Number(g.target || 0), 0);
    const sumTotal = groups.reduce((s, g) => s + Number(g.total || 0), 0);
    return sumTotal > 0 ? Number(((sumTarget / sumTotal) * 100).toFixed(2)) : 0;
  }
  if (input.metricType === 'avg') {
    const totalWeight = groups.reduce((s, g) => s + Math.max(0, Number(g.row_count || 0)), 0);
    if (totalWeight > 0) {
      const weightedSum = groups.reduce((s, g) => s + Number(g.value || 0) * Math.max(0, Number(g.row_count || 0)), 0);
      return Number((weightedSum / totalWeight).toFixed(2));
    }
    const simpleAvg = groups.reduce((s, g) => s + Number(g.value || 0), 0) / groups.length;
    return Number(simpleAvg.toFixed(2));
  }
  const sum = groups.reduce((s, g) => s + Number(g.value || 0), 0);
  return Number(sum.toFixed(2));
};

export const estimateJsonBytes = (value: unknown): number => {
  try {
    const json = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length;
    return unescape(encodeURIComponent(json)).length;
  } catch {
    return REPORT_SNAPSHOT_MAX_BYTES + 1;
  }
};

/**
 * Ensures the serialized summary payload always stays within REPORT_SNAPSHOT_MAX_BYTES
 * by progressively trimming sample rows and trailing groups rather than failing silently.
 */
export const compactSnapshotPayload = (
  rawPayload: ReportSnapshotSummaryPayload,
  maxBytes: number = REPORT_SNAPSHOT_MAX_BYTES,
): { payload: ReportSnapshotSummaryPayload; bytes: number } => {
  let payload: ReportSnapshotSummaryPayload = {
    ...rawPayload,
    groups: (rawPayload.groups || []).slice(0, REPORT_SNAPSHOT_MAX_GROUPS),
    groups_truncated: Boolean(rawPayload.groups_truncated) || (rawPayload.groups || []).length > REPORT_SNAPSHOT_MAX_GROUPS,
    sample_rows: (rawPayload.sample_rows || []).slice(0, REPORT_SNAPSHOT_MAX_SAMPLE_ROWS),
  };

  let bytes = estimateJsonBytes(payload);
  if (bytes <= maxBytes) return { payload, bytes };

  if (payload.sample_rows && payload.sample_rows.length > 0) {
    payload = { ...payload, sample_rows: [], sample_columns: undefined };
    bytes = estimateJsonBytes(payload);
    if (bytes <= maxBytes) return { payload, bytes };
  }

  let limit = payload.groups.length;
  while (bytes > maxBytes && limit > 0) {
    limit = Math.floor(limit * 0.6);
    payload = {
      ...payload,
      groups: payload.groups.slice(0, limit),
      groups_truncated: true,
    };
    bytes = estimateJsonBytes(payload);
  }

  return { payload, bytes };
};

export const buildKeysetCursorFilter = (cursor: { captured_at: string; id: string } | null | undefined): string | null => {
  if (!cursor?.captured_at || !cursor?.id) return null;
  const ts = String(cursor.captured_at).trim();
  const id = String(cursor.id).trim();
  if (!ts || !id) return null;
  return `captured_at.lt.${ts},and(captured_at.eq.${ts},id.lt.${id})`;
};

export const compareReportSnapshots = (
  entries: Array<{
    id: string;
    label: string;
    captured_at: string;
    source: ReportSnapshotSource | 'live';
    config_fingerprint: string;
    payload: ReportSnapshotSummaryPayload;
  }>,
  maxRows: number = 100,
): ReportSnapshotComparisonResult => {
  const limited = entries.slice(0, REPORT_COMPARE_MAX_ITEMS);
  const fingerprints = new Set(limited.map((item) => item.config_fingerprint).filter(Boolean));
  const structureMismatch = fingerprints.size > 1;

  const items: ReportSnapshotComparisonItem[] = limited.map((entry) => ({
    id: entry.id,
    label: entry.label,
    captured_at: entry.captured_at,
    source: entry.source,
    config_fingerprint: entry.config_fingerprint,
    row_count: Number(entry.payload?.total_row_count || 0),
    total_metric_value: Number(entry.payload?.total_metric_value || 0),
    metric_label: entry.payload?.active_metric_label || 'تعداد',
    metric_field_type: entry.payload?.active_metric_field_type || 'number',
  }));

  const groupMap = new Map<string, { label: string; values: Record<string, number | null>; counts: Record<string, number | null> }>();
  limited.forEach((entry) => {
    const groups = Array.isArray(entry.payload?.groups) ? entry.payload.groups : [];
    groups.forEach((group) => {
      const key = String(group?.key || group?.label || '');
      if (!key) return;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          label: String(group?.label || key),
          values: {},
          counts: {},
        });
      }
      const row = groupMap.get(key)!;
      row.values[entry.id] = Number(group?.value ?? 0);
      row.counts[entry.id] = Number(group?.row_count ?? 0);
    });
  });

  const firstId = limited[0]?.id;
  const lastId = limited[limited.length - 1]?.id;
  const allRows: ReportSnapshotComparisonRow[] = Array.from(groupMap.entries()).map(([key, data]) => {
    const values: Record<string, number | null> = {};
    const counts: Record<string, number | null> = {};
    limited.forEach((entry) => {
      values[entry.id] = data.values[entry.id] ?? null;
      counts[entry.id] = data.counts[entry.id] ?? null;
    });
    const firstVal = firstId ? values[firstId] : null;
    const lastVal = lastId && lastId !== firstId ? values[lastId] : null;
    const delta = firstVal !== null && lastVal !== null ? lastVal - firstVal : null;
    const deltaPercent = delta !== null && firstVal !== null && firstVal !== 0
      ? Number(((delta / Math.abs(firstVal)) * 100).toFixed(2))
      : null;
    return {
      key,
      label: data.label,
      values,
      counts,
      delta_from_first: delta !== null ? Number(delta.toFixed(2)) : null,
      delta_percent: deltaPercent,
    };
  });

  const commonGroupCount = allRows.filter((row) => limited.every((entry) => row.values[entry.id] !== null)).length;
  const firstTotal = items[0]?.total_metric_value ?? null;
  const lastTotal = items.length > 1 ? items[items.length - 1]?.total_metric_value ?? null : null;
  const totalDelta = firstTotal !== null && lastTotal !== null ? Number((lastTotal - firstTotal).toFixed(2)) : null;
  const totalDeltaPercent = totalDelta !== null && firstTotal !== null && firstTotal !== 0
    ? Number(((totalDelta / Math.abs(firstTotal)) * 100).toFixed(2))
    : null;

  return {
    items,
    structure_mismatch: structureMismatch,
    common_group_count: commonGroupCount,
    rows: allRows.slice(0, maxRows),
    total_delta: totalDelta,
    total_delta_percent: totalDeltaPercent,
  };
};
