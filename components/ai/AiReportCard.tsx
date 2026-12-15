import React, { useMemo, useState } from 'react';
import { App, Button, Empty, Segmented, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  BarChartOutlined,
  CheckCircleOutlined,
  DownOutlined,
  ExportOutlined,
  LineChartOutlined,
  PieChartOutlined,
  SaveOutlined,
  TableOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import { readCurrencyConfig } from '../../utils/currency';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import { formatReportMetricValue } from '../../supabase/functions/_shared/report-field-presentation';
import type { AiReportCardPayload, AiReportCardRow, ReportOutputMode } from '../../supabase/functions/_shared/ai-report-tools';
import SimpleBarChart from '../reports/SimpleBarChart';
import SimpleLineChart from '../reports/SimpleLineChart';
import SimplePieChart from '../reports/SimplePieChart';

type Props = {
  card: AiReportCardPayload;
  messageId?: string;
  threadId?: string | null;
  onSavedReport?: (cardId: string, reportId: string, name: string) => void;
};

const INITIAL_VISIBLE_ROWS = 6;
const EXPAND_STEP_ROWS = 10;

const MODE_OPTIONS: Array<{ value: ReportOutputMode; label: React.ReactNode }> = [
  { value: 'table', label: <span className="inline-flex items-center gap-1"><TableOutlined />جدول</span> },
  { value: 'bar', label: <span className="inline-flex items-center gap-1"><BarChartOutlined />میله‌ای</span> },
  { value: 'line', label: <span className="inline-flex items-center gap-1"><LineChartOutlined />خطی</span> },
  { value: 'pie', label: <span className="inline-flex items-center gap-1"><PieChartOutlined />دایره‌ای</span> },
];

const AiReportCard: React.FC<Props> = ({ card, messageId, threadId, onSavedReport }) => {
  const { message } = App.useApp();
  const rows = useMemo(() => (Array.isArray(card?.rows) ? card.rows : []), [card?.rows]);
  const [viewMode, setViewMode] = useState<ReportOutputMode>(() => {
    const preferred = card?.defaultMode || 'table';
    if (rows.length <= 1 && preferred !== 'table') return 'table';
    return preferred;
  });
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_ROWS);
  const [saving, setSaving] = useState(false);
  const [savedReportId, setSavedReportId] = useState<string | null>(() => card?.reportId || null);

  const currencyLabel = readCurrencyConfig().label || 'تومان';
  const moduleLabel = card?.moduleLabel || MODULES[String(card?.moduleId || '')]?.titles?.fa || card?.moduleId || '';
  const mode = card?.mode || 'normal';
  const metricType = card?.metricFieldType || 'number';
  const metricLabel = card?.metricLabel || 'مقدار';

  const chartItems = useMemo(
    () =>
      rows.slice(0, 20).map((row) => ({
        label: row.label || '—',
        value: Number(row.value || 0),
        count: Number(row.count || 0),
        tone: row.tone,
      })),
    [rows],
  );

  const availableModes = useMemo(() => {
    const base: ReportOutputMode[] = ['table'];
    if (chartItems.length >= 1) base.push('bar');
    if (chartItems.length >= 2) base.push('line', 'pie');
    const configured = Array.isArray(card?.outputModes) ? card.outputModes : [];
    const merged = Array.from(new Set([...base, ...configured])).filter((m) =>
      m === 'table' ? true : m === 'line' ? chartItems.length >= 2 : chartItems.length >= 1,
    );
    return MODE_OPTIONS.filter((opt) => merged.includes(opt.value));
  }, [card?.outputModes, chartItems.length]);

  const visibleRows = useMemo(() => rows.slice(0, visibleCount), [rows, visibleCount]);
  const remainingCount = Math.max(0, rows.length - visibleRows.length);

  const columns = useMemo<ColumnsType<AiReportCardRow>>(() => {
    const cols: ColumnsType<AiReportCardRow> = [
      {
        title: '#',
        key: 'idx',
        width: 44,
        render: (_v, _r, index) => <span className="persian-number text-slate-400">{toPersianNumber(index + 1)}</span>,
      },
      {
        title: 'عنوان / گروه',
        dataIndex: 'label',
        key: 'label',
        ellipsis: true,
        render: (text) => <span className="font-semibold text-slate-800 dark:text-slate-100">{text || '—'}</span>,
      },
    ];
    if (mode === 'difference') {
      cols.push(
        {
          title: 'افزاینده',
          key: 'increase',
          render: (_v, row) => <span className="persian-number">{formatReportMetricValue(row.increase || 0, metricType, currencyLabel)}</span>,
        },
        {
          title: 'کاهنده',
          key: 'decrease',
          render: (_v, row) => <span className="persian-number">{formatReportMetricValue(row.decrease || 0, metricType, currencyLabel)}</span>,
        },
        {
          title: 'خالص',
          key: 'value',
          render: (_v, row) => <span className="persian-number font-bold">{formatReportMetricValue(row.value || 0, metricType, currencyLabel)}</span>,
        },
      );
      return cols;
    }
    if (mode === 'percentage') {
      cols.push(
        {
          title: 'تعداد',
          dataIndex: 'count',
          key: 'count',
          width: 72,
          render: (v) => <span className="persian-number">{toPersianNumber(Number(v || 0))}</span>,
        },
        {
          title: 'نرخ',
          key: 'rate',
          width: 84,
          render: (_v, row) => <span className="persian-number font-bold">{`${toPersianNumber(Number(row.value || 0).toFixed(1))}٪`}</span>,
        },
      );
      return cols;
    }
    cols.push({
      title: metricLabel,
      key: 'value',
      render: (_v, row) => (
        <span className="persian-number font-bold text-slate-900 dark:text-white">
          {formatReportMetricValue(row.value || 0, metricType, currencyLabel)}
        </span>
      ),
    });
    if (card?.metricType !== 'count') {
      cols.push({
        title: 'تعداد',
        dataIndex: 'count',
        key: 'count',
        width: 70,
        render: (v) => <span className="persian-number text-slate-500">{toPersianNumber(Number(v || 0))}</span>,
      });
    }
    return cols;
  }, [card?.metricType, currencyLabel, metricLabel, metricType, mode]);

  const handleSaveInstantReport = async () => {
    if (!card?.draftDefinition || saving || savedReportId) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: {
          action: 'save_instant_report_definition',
          draft: card.draftDefinition,
          messageId: messageId || undefined,
          threadId: threadId || undefined,
          cardId: card.id,
        },
      });
      if (error) throw error;
      if (!data?.success || !data?.reportId) {
        throw new Error(String(data?.message || 'ذخیره گزارش در گزارش‌ساز ناموفق بود.'));
      }
      const nextId = String(data.reportId);
      setSavedReportId(nextId);
      onSavedReport?.(card.id, nextId, String(data.name || card.name));
      message.success('گزارش در گزارش‌ساز ذخیره شد.');
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'ذخیره گزارش در گزارش‌ساز ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  };

  if (!card) return null;

  return (
    <section
      dir="rtl"
      data-testid="ai-report-card"
      className="mt-2.5 overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 p-3 shadow-sm dark:border-white/10 dark:bg-white/[0.04]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-white/10">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-extrabold text-slate-900 dark:text-white">{card.name}</span>
            {moduleLabel ? <Tag color="blue" className="m-0 text-[10.5px]">{moduleLabel}</Tag> : null}
            {card.isInstant && !savedReportId ? (
              <Tag color="purple" className="m-0 text-[10.5px]">گزارش لحظه‌ای</Tag>
            ) : null}
          </div>
          {card.description ? (
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{card.description}</div>
          ) : null}
        </div>
        {availableModes.length > 1 ? (
          <Segmented
            size="small"
            value={viewMode}
            onChange={(val) => setViewMode(val as ReportOutputMode)}
            options={availableModes}
          />
        ) : null}
      </div>

      {Array.isArray(card.summaryStats) && card.summaryStats.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {card.summaryStats.map((stat, idx) => (
            <div
              key={`${stat.label}-${idx}`}
              className="rounded-xl border border-slate-200/70 bg-slate-50/80 px-2.5 py-1 text-[11px] dark:border-white/10 dark:bg-white/[0.03]"
            >
              <span className="text-slate-500 dark:text-slate-400">{stat.label}: </span>
              <b className="persian-number text-slate-900 dark:text-slate-100">{stat.value}</b>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-2.5">
        {rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="داده‌ای مطابق شرایط این گزارش پیدا نشد." />
        ) : viewMode === 'table' ? (
          <>
            <Table<AiReportCardRow>
              rowKey="key"
              size="small"
              columns={columns}
              dataSource={visibleRows}
              pagination={false}
              scroll={{ x: true }}
            />
            {(remainingCount > 0 || visibleCount > INITIAL_VISIBLE_ROWS) ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="persian-number text-slate-500">
                  نمایش {toPersianNumber(visibleRows.length)} از {toPersianNumber(rows.length)} ردیف
                </span>
                <Space size={6}>
                  {remainingCount > 0 ? (
                    <Button
                      size="small"
                      type="link"
                      icon={<DownOutlined />}
                      onClick={() => setVisibleCount((prev) => Math.min(rows.length, prev + EXPAND_STEP_ROWS))}
                    >
                      مشاهده بیشتر ({toPersianNumber(Math.min(EXPAND_STEP_ROWS, remainingCount))} مورد)
                    </Button>
                  ) : null}
                  {visibleCount > INITIAL_VISIBLE_ROWS ? (
                    <Button
                      size="small"
                      type="link"
                      icon={<UpOutlined />}
                      onClick={() => setVisibleCount(INITIAL_VISIBLE_ROWS)}
                    >
                      بستن موارد بیشتر
                    </Button>
                  ) : null}
                </Space>
              </div>
            ) : null}
          </>
        ) : viewMode === 'bar' ? (
          <SimpleBarChart
            items={chartItems}
            valueLabel={metricLabel}
            valueFormatter={(val) => formatReportMetricValue(val, metricType, currencyLabel)}
          />
        ) : viewMode === 'line' ? (
          <SimpleLineChart
            items={chartItems}
            valueFormatter={(val) => formatReportMetricValue(val, metricType, currencyLabel)}
          />
        ) : (
          <SimplePieChart
            items={chartItems}
            valueLabel={metricLabel}
            valueFormatter={(val) => formatReportMetricValue(val, metricType, currencyLabel)}
          />
        )}
      </div>

      {(savedReportId || (card.isInstant && card.canSaveToBuilder && card.draftDefinition)) ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-white/10">
          {savedReportId ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {card.isInstant ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircleOutlined />
                  در گزارش‌ساز ذخیره شد
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">اجرای زنده از گزارش‌ساز</span>
              )}
              <Link to={`/reports/${savedReportId}`}>
                <Button size="small" icon={<ExportOutlined />}>
                  باز کردن گزارش کامل
                </Button>
              </Link>
            </div>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                اگر این گزارش برایتان کاربردی است با یک کلیک دائمی‌اش کنید:
              </span>
              <Button
                size="small"
                type="primary"
                ghost
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSaveInstantReport()}
              >
                ذخیره در گزارش‌ساز
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};

export default AiReportCard;
