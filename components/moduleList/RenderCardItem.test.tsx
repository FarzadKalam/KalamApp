import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RenderCardItem from './RenderCardItem';
import { FieldType } from '../../types';

vi.mock('../../moduleRegistry', () => ({ MODULES: {} }));
vi.mock('../../supabaseClient', () => ({ supabase: {}, supabasePublic: {}, supabaseSignUpClient: {}, SUPABASE_URL: 'https://api.example.test', SUPABASE_ANON_KEY: 'test', SUPABASE_AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../common/AssigneeAvatarDisplay', () => ({ default: () => null }));
vi.mock('../recordLocks/RecordLockControl', () => ({ default: () => <button aria-label="کنترل قفل">قفل</button> }));
vi.mock('./RelatedActivityIndicators', () => ({ default: () => null }));

afterEach(cleanup);
const config = { id: 'marketing_leads', titles: { fa: 'لیدها' }, relatedTabs: [], fields: [
  { key: 'name', isKey: true, type: FieldType.TEXT, labels: { fa: 'عنوان' } },
  { key: 'status', type: FieldType.STATUS, labels: { fa: 'وضعیت' }, options: [{ value: 'new', label: 'جدید' }] },
  { key: 'phone', type: FieldType.PHONE, labels: { fa: 'تلفن' } },
] };

describe('card status badge', () => {
  it('keeps the lock control inside expanded kanban details, including locked cards without selection or drag controls', () => {
    render(<RenderCardItem item={{ id: 'locked-lead', name: 'سرنخ قفل‌شده', status: 'new', is_locked: true }}
      moduleId="marketing_leads" moduleConfig={config} kanbanCompact minimal hideSelection canUnlockRecord
      selectedRowKeys={[]} setSelectedRowKeys={vi.fn()} navigate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'کنترل قفل' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'نمایش جزئیات' }));
    expect(screen.getByRole('button', { name: 'کنترل قفل' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'بستن جزئیات' }));
    expect(screen.queryByRole('button', { name: 'کنترل قفل' })).toBeNull();
  });

  it('omits the redundant badge in status-grouped kanban while preserving it in other views', () => {
    const props = { item: { id: 'lead', name: 'سرنخ آزمایشی', status: 'new' }, moduleId: 'marketing_leads', moduleConfig: config,
      statusField: 'status', minimal: true, kanbanCompact: true, selectedRowKeys: [], setSelectedRowKeys: vi.fn(), navigate: vi.fn() };
    const { rerender } = render(<RenderCardItem {...props} hideStatusBadge />);
    expect(screen.getByText('سرنخ آزمایشی')).toBeTruthy();
    expect(screen.queryByText('جدید')).toBeNull();
    rerender(<RenderCardItem {...props} hideStatusBadge={false} />);
    expect(screen.getByText('جدید')).toBeTruthy();
  });

  it('opens and closes the shared compact kanban details control without opening the record', () => {
    const navigate = vi.fn();
    render(<RenderCardItem
      item={{ id: 'details-lead', name: 'سرنخ جزئیات', status: 'new', phone: '02112345678' }}
      moduleId="marketing_leads"
      moduleConfig={config}
      kanbanCompact
      minimal
      selectedRowKeys={[]}
      setSelectedRowKeys={vi.fn()}
      navigate={navigate}
    />);
    const openButton = screen.getByRole('button', { name: 'نمایش جزئیات' });
    expect(openButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.pointerDown(openButton);
    fireEvent.click(openButton);
    expect(screen.getByRole('button', { name: 'بستن جزئیات' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('سرنخ جزئیات')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'بستن جزئیات' }));
    expect(screen.getByRole('button', { name: 'نمایش جزئیات' })).toHaveAttribute('aria-pressed', 'false');
  });
});
