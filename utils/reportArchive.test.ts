import { describe, expect, it } from 'vitest';
import {
  buildKeysetCursorFilter,
  compactSnapshotPayload,
  compareReportSnapshots,
  computeAggregateMetricTotal,
  computeReportConfigFingerprint,
  REPORT_COMPARE_MAX_ITEMS,
  REPORT_SNAPSHOT_MAX_BYTES,
  type ReportSnapshotSummaryPayload,
} from './reportArchive';
import { normalizeReportArchiveScheduleConfig } from './reporting';
import { resolveReportsAccessPermissions } from './permissions';

const makePayload = (overrides?: Partial<ReportSnapshotSummaryPayload>): ReportSnapshotSummaryPayload => ({
  version: 1,
  report_name: 'گزارش فروش',
  module_id: 'invoices',
  calculation_mode: 'normal',
  metric_type: 'sum',
  active_metric_key: 'total_invoice_amount',
  active_metric_label: 'مجموع فروش',
  active_metric_field_type: 'price',
  output_modes: ['table', 'bar'],
  total_row_count: 10,
  group_count: 2,
  total_metric_value: 1000,
  metric_cards: [],
  groups: [
    { key: 'a', label: 'تهران', row_count: 6, value: 600, metrics: { total_invoice_amount: 600 } },
    { key: 'b', label: 'مشهد', row_count: 4, value: 400, metrics: { total_invoice_amount: 400 } },
  ],
  captured_at: '2026-12-25T10:00:00.000Z',
  ...overrides,
});

describe('reportArchive helpers', () => {
  it('computes stable config fingerprints regardless of key order', () => {
    const fp1 = computeReportConfigFingerprint('invoices', {
      metric_type: 'sum',
      metric_fields: ['b', 'a'],
      columns: ['x', 'y'],
      secondary_module_ids: ['customers', 'products'],
    });
    const fp2 = computeReportConfigFingerprint('invoices', {
      secondary_module_ids: ['products', 'customers'],
      columns: ['x', 'y'],
      metric_fields: ['a', 'b'],
      metric_type: 'sum',
    });
    const fp3 = computeReportConfigFingerprint('invoices', {
      metric_type: 'count',
      columns: ['x', 'y'],
    });
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);
  });

  it('compacts oversized payloads to fit within byte budget', () => {
    const largeGroups = Array.from({ length: 400 }, (_, i) => ({
      key: `g-${i}`,
      label: `گروه ${i} `.repeat(20),
      row_count: i,
      value: i * 10,
      metrics: { a: i * 10 },
    }));
    const { payload, bytes } = compactSnapshotPayload(makePayload({ groups: largeGroups }), 20_000);
    expect(bytes).toBeLessThanOrEqual(20_000);
    expect(payload.groups_truncated).toBe(true);
    expect(REPORT_SNAPSHOT_MAX_BYTES).toBeGreaterThan(20_000);
  });

  it('compares up to 4 snapshots deterministically and detects structure mismatch', () => {
    const result = compareReportSnapshots([
      {
        id: 's1',
        label: 'نسخه ۱',
        captured_at: '2026-12-01T10:00:00.000Z',
        source: 'scheduled',
        config_fingerprint: 'cfg-11111111',
        payload: makePayload({ total_metric_value: 1000 }),
      },
      {
        id: 's2',
        label: 'نسخه ۲',
        captured_at: '2026-12-10T10:00:00.000Z',
        source: 'manual',
        config_fingerprint: 'cfg-22222222',
        payload: makePayload({
          total_metric_value: 1500,
          groups: [
            { key: 'a', label: 'تهران', row_count: 8, value: 900, metrics: { total_invoice_amount: 900 } },
            { key: 'b', label: 'مشهد', row_count: 5, value: 600, metrics: { total_invoice_amount: 600 } },
          ],
        }),
      },
      {
        id: 's3',
        label: 'نسخه ۳',
        captured_at: '2026-12-15T10:00:00.000Z',
        source: 'manual',
        config_fingerprint: 'cfg-22222222',
        payload: makePayload({ total_metric_value: 1600 }),
      },
      {
        id: 's4',
        label: 'نسخه ۴',
        captured_at: '2026-12-20T10:00:00.000Z',
        source: 'manual',
        config_fingerprint: 'cfg-22222222',
        payload: makePayload({ total_metric_value: 1800 }),
      },
      {
        id: 's5',
        label: 'نسخه ۵ (اضافی)',
        captured_at: '2026-12-25T10:00:00.000Z',
        source: 'manual',
        config_fingerprint: 'cfg-22222222',
        payload: makePayload({ total_metric_value: 2000 }),
      },
    ]);
    expect(result.items).toHaveLength(REPORT_COMPARE_MAX_ITEMS);
    expect(result.structure_mismatch).toBe(true);
    expect(result.total_delta).toBe(800);
    expect(result.total_delta_percent).toBe(80);
  });

  it('builds safe keyset cursor filter', () => {
    expect(buildKeysetCursorFilter(null)).toBeNull();
    expect(
      buildKeysetCursorFilter({ captured_at: '2026-12-25T10:00:00.000Z', id: 'abc' }),
    ).toBe('captured_at.lt.2026-12-25T10:00:00.000Z,and(captured_at.eq.2026-12-25T10:00:00.000Z,id.lt.abc)');
  });

  it('normalizes archive schedule config with day/week/month and retention_days', () => {
    const normalized = normalizeReportArchiveScheduleConfig({
      enabled: true,
      interval_value: 2,
      interval_unit: 'week',
      interval_at: '08:30',
      retention_days: 15,
    });
    expect(normalized.enabled).toBe(true);
    expect(normalized.interval_unit).toBe('week');
    expect(normalized.interval_value).toBe(2);
    expect(normalized.interval_at).toBe('08:30');
    expect(normalized.retention_days).toBe(15);

    const fallback = normalizeReportArchiveScheduleConfig({ interval_unit: 'hour', retention_days: 0 });
    expect(fallback.interval_unit).toBe('day');
    expect(fallback.retention_days).toBe(1);
  });

  it('enforces granular delete and archive permissions for reports', () => {
    const perms = resolveReportsAccessPermissions({
      __reports: {
        view: true,
        edit: true,
        delete: true,
        fields: {
          hub_page: true,
          builder_page: true,
          archive_view: true,
          archive_save: false,
          delete_reports: false,
          delete_snapshots: true,
        },
      },
    } as any);
    expect(perms.canViewArchive).toBe(true);
    expect(perms.canSaveSnapshots).toBe(false);
    expect(perms.canDeleteReports).toBe(false);
    expect(perms.canDeleteSnapshots).toBe(true);

    const noArchive = resolveReportsAccessPermissions({
      __reports: {
        view: true,
        delete: true,
        fields: {
          hub_page: true,
          archive_view: false,
        },
      },
    } as any);
    expect(noArchive.canViewArchive).toBe(false);
    expect(noArchive.canSaveSnapshots).toBe(false);
    expect(noArchive.canDeleteSnapshots).toBe(false);
  });

  it('computes accurate aggregate totals for avg, percentage, difference, and sum', () => {
    expect(computeAggregateMetricTotal({
      mode: 'percentage',
      metricType: 'count',
      groups: [
        { value: 70, row_count: 10, target: 7, total: 10 },
        { value: 80, row_count: 20, target: 16, total: 20 },
      ],
    })).toBe(76.67);

    expect(computeAggregateMetricTotal({
      mode: 'normal',
      metricType: 'avg',
      groups: [
        { value: 100, row_count: 1 },
        { value: 200, row_count: 3 },
      ],
    })).toBe(175);

    expect(computeAggregateMetricTotal({
      mode: 'difference',
      metricType: 'difference',
      groups: [
        { value: 30, row_count: 5, increase: 100, decrease: 70 },
        { value: -10, row_count: 3, increase: 20, decrease: 30 },
      ],
    })).toBe(20);

    expect(computeAggregateMetricTotal({
      mode: 'normal',
      metricType: 'sum',
      groups: [
        { value: 120, row_count: 2 },
        { value: 80, row_count: 1 },
      ],
    })).toBe(200);
  });
});
