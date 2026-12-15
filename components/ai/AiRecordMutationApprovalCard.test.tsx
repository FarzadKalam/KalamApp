import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AiRecordMutationApprovalCard from './AiRecordMutationApprovalCard';

const mockFetchRelationOptions = vi.fn();
const capturedEditableTableProps: any[] = [];

vi.mock('../../supabaseClient', () => ({
  supabase: {}, supabasePublic: {}, supabaseSignUpClient: {},
  SUPABASE_URL: 'https://supabase.invalid', SUPABASE_ANON_KEY: 'isolated-test-only',
  SUPABASE_AUTH_STORAGE_KEY: 'isolated-ai-test',
}));

vi.mock('../../utils/relationOptions', () => ({
  fetchRelationOptionsForField: (...args: any[]) => mockFetchRelationOptions(...args),
}));

vi.mock('../../moduleRegistry', () => ({
  MODULES: {
    marketing_leads: {
      fields: [
        { key: 'full_name', type: 'text', labels: { fa: 'نام کامل' } },
        { key: 'mobile', type: 'phone', labels: { fa: 'موبایل' } },
        { key: 'description', type: 'long_text', labels: { fa: 'توضیحات' } },
      ],
    },
    price_lists: {
      fields: [
        { key: 'name', type: 'text', labels: { fa: 'نام لیست قیمت' } },
      ],
      blocks: [
        {
          id: 'items',
          type: 'TABLE',
          tableColumns: [
            {
              key: 'product_id',
              title: 'کالا / خدمت',
              type: 'relation',
              relationConfig: { targetModule: 'products', targetField: 'name' },
            },
            { key: 'price', title: 'قیمت فروش', type: 'price' },
          ],
        },
      ],
    },
  },
}));

vi.mock('../SmartFieldRenderer', () => ({
  default: ({ field, value, onChange }: any) => (
    <button type="button" onClick={() => onChange(`${String(value || '')}-ویرایش`)}>
      {field.labels.fa}: {String(value || 'خالی')}
    </button>
  ),
}));
vi.mock('../EditableTable', () => ({
  default: (props: any) => {
    capturedEditableTableProps.push(props);
    return null;
  },
}));

describe('AiRecordMutationApprovalCard', () => {
  afterEach(() => {
    cleanup();
    mockFetchRelationOptions.mockReset();
    capturedEditableTableProps.length = 0;
  });

  it('renders multi-record drafts without exposing raw record ids and edits fields inline', () => {
    const onChange = vi.fn();
    render(
      <AiRecordMutationApprovalCard
        actionType="update_record_from_prompt"
        moduleId="marketing_leads"
        schema={{ fields: [{ key: 'full_name' }, { key: 'mobile' }, { key: 'description' }] }}
        records={[
          { record_id: '11111111-1111-4111-8111-111111111111', record_title: 'لید آرمان', fields: { full_name: 'آرمان' } },
          { record_id: '22222222-2222-4222-8222-222222222222', record_title: 'لید بهار', fields: { full_name: 'بهار' } },
        ]}
        onChange={onChange}
      />,
    );

    expect(screen.getByText('رکورد ۱ از ۲')).toBeTruthy();
    expect(screen.getAllByText('نام کامل',{exact:true}).length).toBeGreaterThan(0);
    expect(screen.queryByText('11111111-1111-4111-8111-111111111111')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /نام کامل: آرمان/ }));
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ fields: { full_name: 'آرمان-ویرایش' } }),
      expect.objectContaining({ fields: { full_name: 'بهار' } }),
    ]);
  });

  it('shows untouched module fields only after the user enables the toggle', () => {
    render(
      <AiRecordMutationApprovalCard
        actionType="create_record_from_prompt"
        moduleId="marketing_leads"
        schema={{ fields: [{ key: 'full_name' }, { key: 'mobile' }, { key: 'description' }] }}
        records={[{ fields: { full_name: 'سارا' } }]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.queryByText(/موبایل:/)).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'مشاهده دیگر فیلدها' }));
    expect(screen.getByText(/موبایل:/)).toBeTruthy();
    expect(screen.getByText(/توضیحات:/)).toBeTruthy();
  });

  it.each(['create_record_from_prompt', 'update_record_from_prompt'] as const)('supports selecting multiple drafts for %s and discloses new options', (actionType) => {
    const onChange = vi.fn();
    render(<AiRecordMutationApprovalCard actionType={actionType} moduleId="marketing_leads"
      schema={{ fields: [{ key: 'full_name', label: 'نام کامل' }, { key: 'city', label: 'شهر', type: 'select', options: [{ label: 'گلبهار', value: 'گلبهار' }] }],
        optionProposals: [{ fieldKey: 'city', fieldLabel: 'شهر', label: 'گلبهار', value: 'گلبهار' }] }}
      records={[{ record_id: 'a', fields: { full_name: 'مهدخت', city: 'گلبهار' } }, { record_id: 'b', selected: false, fields: { full_name: 'دیگر' } }]} onChange={onChange} />);
    expect(screen.getAllByText('شهر: گلبهار').length).toBeGreaterThan(0);
    expect(screen.getByText('گزینه‌های تازه همراه ثبت اضافه می‌شوند')).toBeTruthy();
    const switches = screen.getAllByRole('switch', { name: actionType === 'update_record_from_prompt' ? 'انتخاب برای ویرایش' : 'انتخاب برای ثبت' });
    fireEvent.click(switches[0]);
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ selected: false }), expect.objectContaining({ selected: false })]);
  });

  it('resolves relation options for nested table rows including exact UUIDs so labels never show as کالای مرتبط', async () => {
    const prodUuid = '33333333-3333-4333-8333-333333333333';
    mockFetchRelationOptions.mockImplementation(async (_sb: any, _field: any, opts: any) => {
      if (opts?.exactId === prodUuid) {
        return [{ value: prodUuid, label: 'چاپ بنر ایرانی ۱۵۰' }];
      }
      return [];
    });

    render(
      <AiRecordMutationApprovalCard
        actionType="update_record_from_prompt"
        moduleId="price_lists"
        schema={{
          fields: [{ key: 'name', label: 'نام لیست قیمت' }],
          tables: [{ key: 'items', label: 'اقلام لیست قیمت', columns: [{ key: 'product_id' }, { key: 'price' }] }],
        }}
        records={[
          {
            record_id: '44444444-4444-4444-8444-444444444444',
            record_title: 'لیست همکار',
            fields: { name: 'لیست همکار' },
            tables: { items: [{ product_id: prodUuid, price: 300000 }] },
          },
        ]}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      const latest = capturedEditableTableProps[capturedEditableTableProps.length - 1];
      expect(latest?.relationOptions?.items_product_id).toEqual(
        expect.arrayContaining([expect.objectContaining({ value: prodUuid, label: 'چاپ بنر ایرانی ۱۵۰' })]),
      );
      expect(latest?.relationOptions?.product_id).toEqual(
        expect.arrayContaining([expect.objectContaining({ value: prodUuid, label: 'چاپ بنر ایرانی ۱۵۰' })]),
      );
    });
  });
});
