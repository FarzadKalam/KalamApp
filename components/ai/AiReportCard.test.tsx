import React from 'react';
import { App } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AiReportCard from './AiReportCard';
import type { AiReportCardPayload } from '../../supabase/functions/_shared/ai-report-tools';

const mockInvoke = vi.fn();

vi.mock('../../supabaseClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../supabaseClient')>();
  return {
    ...actual,
    supabase: {
      ...actual.supabase,
      functions: {
        invoke: (...args: any[]) => mockInvoke(...args),
      },
    },
  };
});

afterEach(() => {
  cleanup();
  mockInvoke.mockReset();
});

const buildSampleCard = (rowCount = 12): AiReportCardPayload => ({
  id: 'card-1',
  reportId: null,
  isInstant: true,
  canSaveToBuilder: true,
  name: 'گزارش فروش مشتریان',
  moduleId: 'invoices',
  moduleLabel: 'فاکتور فروش',
  mode: 'normal',
  metricType: 'sum',
  metricLabel: 'مجموع مبلغ',
  metricFieldType: 'price',
  defaultMode: 'table',
  outputModes: ['table', 'bar', 'line', 'pie'],
  totalRowCount: rowCount,
  summaryStats: [{ label: 'کل رکوردها', value: '۱۲' }],
  rows: Array.from({ length: rowCount }, (_, i) => ({
    key: `row-${i + 1}`,
    label: `مشتری شماره ${i + 1}`,
    value: (i + 1) * 10000,
    count: i + 1,
  })),
  draftDefinition: {
    name: 'گزارش فروش مشتریان',
    module_id: 'invoices',
    config: { metric_type: 'sum', metric_fields: ['total_invoice_amount'] },
  },
  generatedAt: '2026-12-14T10:00:00.000Z',
});

describe('AiReportCard', () => {
  it('paginates rows with "مشاهده بیشتر", switches to chart, and saves instant report with one click', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: { success: true, reportId: 'rep-999', name: 'گزارش فروش مشتریان' },
      error: null,
    });
    const onSaved = vi.fn();

    render(
      <MemoryRouter>
        <App>
          <AiReportCard card={buildSampleCard(12)} messageId="msg-1" threadId="thr-1" onSavedReport={onSaved} />
        </App>
      </MemoryRouter>,
    );

    expect(screen.getByText('مشتری شماره 1')).toBeTruthy();
    expect(screen.queryByText('مشتری شماره 10')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /مشاهده بیشتر/ }));
    expect(screen.getByText('مشتری شماره 10')).toBeTruthy();

    fireEvent.click(screen.getByText('میله‌ای'));
    expect(screen.getByText(/مشتری شماره 12/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /ذخیره در گزارش‌ساز/ }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('ai-assistant', expect.objectContaining({
        body: expect.objectContaining({ action: 'save_instant_report_definition', cardId: 'card-1' }),
      }));
      expect(onSaved).toHaveBeenCalledWith('card-1', 'rep-999', 'گزارش فروش مشتریان');
    });
    expect(screen.getByText('در گزارش‌ساز ذخیره شد')).toBeTruthy();
  });
});
