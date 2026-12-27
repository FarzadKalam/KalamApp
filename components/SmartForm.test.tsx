import React from 'react';
import { App, ConfigProvider } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockType, FieldLocation, FieldType } from '../types';
import { supabase } from '../supabaseClient';
import { fetchCurrentUserRoleContext } from '../utils/permissions';

const makeSupabaseQuery = (result: any = { data: [], error: null }) => {
  const query: any = {};
  [
    'select',
    'eq',
    'neq',
    'in',
    'is',
    'or',
    'order',
    'limit',
    'single',
    'maybeSingle',
    'insert',
    'update',
    'upsert',
    'delete',
  ].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);
  return query;
};

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => makeSupabaseQuery()),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'current-user' } }, error: null })),
    },
  },
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
}));

vi.mock('../utils/permissions', () => ({
  fetchCurrentUserRoleContext: vi.fn(async () => ({
    roleId: 'admin',
    permissions: {},
  })),
}));

vi.mock('../utils/referenceData', () => ({
  fetchAssigneeDirectory: vi.fn(async () => ({ users: [], roles: [] })),
  fetchDynamicOptionsMap: vi.fn(async () => ({})),
  fetchFormulaOptions: vi.fn(async () => ({})),
}));

vi.mock('../utils/relationOptions', () => ({
  fetchRelationOptionsForField: vi.fn(async () => []),
}));

vi.mock('../utils/sessionCache', () => ({
  getCachedAuthUser: vi.fn(async () => ({ id: 'current-user' })),
}));

vi.mock('../utils/channelSettings', () => ({
  ACTIVE_NOTIFICATION_BOTS_CATEGORY: '__active_notification_bots__',
  listActiveNotificationBotOptions: vi.fn(async () => []),
}));

vi.mock('../utils/moduleOptionSnapshot', () => ({
  mergeOptionLists: (...lists: any[][]) => lists.flat().filter(Boolean),
  mergeOptionMaps: (...maps: any[]) => Object.assign({}, ...maps.filter(Boolean)),
  readModuleOptionSnapshot: vi.fn(() => null),
  writeModuleOptionSnapshot: vi.fn(),
}));

vi.mock('./SmartFieldRenderer', () => ({
  default: ({ field, value, onChange }: any) => (
    <input
      aria-label={field?.labels?.fa || field?.key}
      value={value ?? ''}
      onChange={(event) => onChange?.(event.currentTarget.value)}
    />
  ),
}));

vi.mock('./EditableTable.tsx', () => ({
  default: () => <div data-testid="editable-table" />,
}));

vi.mock('./GridTable', () => ({
  default: () => <div data-testid="grid-table" />,
}));

vi.mock('./SmartTableRenderer', () => ({
  default: () => <div data-testid="smart-table-renderer" />,
}));

vi.mock('./SummaryCard', () => ({
  default: () => <div data-testid="summary-card" />,
}));

vi.mock('./ProductionStagesField', () => ({
  default: () => <div data-testid="production-stages-field" />,
}));

import SmartForm from './SmartForm';

const buildLargeModule = () => ({
  id: 'critical_smart_form',
  table: 'critical_smart_form',
  titles: { fa: 'فرم تست', faSingular: 'رکورد تست' },
  fields: Array.from({ length: 90 }, (_, index) => ({
    key: `field_${index}`,
    type: FieldType.TEXT,
    labels: { fa: `فیلد فارسی ${index}` },
    location: FieldLocation.BLOCK,
    blockId: 'main',
    order: index,
  })),
  blocks: [
    {
      id: 'main',
      type: BlockType.FIELD_GROUP,
      titles: { fa: 'اطلاعات اصلی' },
      order: 1,
    },
  ],
});

const buildBulkProductModule = () => ({
  id: 'products',
  table: 'products',
  titles: { fa: 'Products', faSingular: 'Product' },
  fields: [
    {
      key: 'status',
      type: FieldType.STATUS,
      labels: { fa: 'Status' },
      location: FieldLocation.HEADER,
      order: 1,
      options: [
        { label: 'Active', value: 'active' },
        { label: 'Draft', value: 'draft' },
      ],
    },
    {
      key: 'auto_name_enabled',
      type: FieldType.CHECKBOX,
      labels: { fa: 'Auto name' },
      location: FieldLocation.BLOCK,
      blockId: 'main',
      order: 2,
      defaultValue: false,
    },
  ],
  blocks: [
    {
      id: 'main',
      type: BlockType.FIELD_GROUP,
      titles: { fa: 'Main' },
      order: 1,
    },
  ],
});

const renderSmartForm = (initialValues: Record<string, any> = {
  field_0: 'مقدار اولیه',
  field_5: 'متن فارسی',
}) => render(
  <ConfigProvider direction="rtl">
    <App>
      <SmartForm
        module={buildLargeModule() as any}
        visible
        onCancel={vi.fn()}
        onSave={vi.fn()}
        displayMode="embedded"
        initialValues={initialValues}
      />
    </App>
  </ConfigProvider>
);

describe('SmartForm critical render', () => {
  it('portals a modal above isolated page containers while keeping embedded forms in place',async()=>{
    const isolated=document.createElement('div');isolated.style.transform='translateZ(0)';isolated.style.isolation='isolate';document.body.appendChild(isolated);
    const view=render(<ConfigProvider direction="rtl"><App><SmartForm module={buildLargeModule() as any} visible onCancel={vi.fn()} title="فرم روی پنجرهٔ اتصال" initialValues={{field_0:'پیش‌نویس'}} overlayZIndex={12620} /></App></ConfigProvider>,{container:isolated});
    const heading=await screen.findByText('فرم روی پنجرهٔ اتصال');
    expect(isolated.contains(heading)).toBe(false);
    const overlay=heading.closest('.fixed') as HTMLElement;
    expect(overlay?.parentElement).toBe(document.body);
    expect(overlay.style.zIndex).toBe('12620');
    expect(screen.getByLabelText('فیلد فارسی 0')).toHaveValue('پیش‌نویس');
    view.unmount();isolated.remove();
  });
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a large Persian form without crashing or losing initial values', async () => {
    const startedAt = performance.now();
    renderSmartForm();

    expect(await screen.findByText('افزودن رکورد تست جدید')).toBeInTheDocument();
    expect(screen.getByText('اطلاعات اصلی')).toBeInTheDocument();
    expect(screen.getByLabelText('فیلد فارسی 0')).toHaveValue('مقدار اولیه');
    expect(screen.getByLabelText('فیلد فارسی 5')).toHaveValue('متن فارسی');
    expect(screen.getByLabelText('فیلد فارسی 89')).toBeInTheDocument();

    await waitFor(() => {
      expect(performance.now() - startedAt).toBeLessThan(5000);
    });
  });

  it('keeps typed values when the parent re-renders with equivalent initial values', async () => {
    const { rerender } = render(
      <ConfigProvider direction="rtl">
        <App>
          <SmartForm
            module={buildLargeModule() as any}
            visible
            onCancel={vi.fn()}
            onSave={vi.fn()}
            displayMode="embedded"
            initialValues={{}}
          />
        </App>
      </ConfigProvider>
    );

    const field = await screen.findByLabelText('فیلد فارسی 0');
    fireEvent.change(field, { target: { value: 'مقدار تایپ شده' } });

    rerender(
      <ConfigProvider direction="rtl">
        <App>
          <SmartForm
            module={buildLargeModule() as any}
            visible
            onCancel={vi.fn()}
            onSave={vi.fn()}
            displayMode="embedded"
            initialValues={{}}
          />
        </App>
      </ConfigProvider>
    );

    expect(screen.getByLabelText('فیلد فارسی 0')).toHaveValue('مقدار تایپ شده');
  });

  it('submits a bulk-edited product status selected from the action strip', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <ConfigProvider direction="rtl">
        <App>
          <SmartForm
            module={buildBulkProductModule() as any}
            visible
            onCancel={vi.fn()}
            onSave={onSave}
            displayMode="embedded"
            isBulkEdit
          />
        </App>
      </ConfigProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'تغییر وضعیت به Active' }));

    const submitButton = container.querySelector('button.ant-btn-primary');
    expect(submitButton).not.toBeNull();
    fireEvent.click(submitButton as HTMLButtonElement);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
        expect.any(Object)
      );
    });
  });

  it('renders the primary status action strip before auto-name and other header fields', async () => {
    const { container } = render(
      <ConfigProvider direction="rtl">
        <App>
          <SmartForm
            module={{
              id: 'invoices',
              table: 'invoices',
              titles: { fa: 'فاکتورها', faSingular: 'فاکتور' },
              fields: [
                { key: 'name', type: FieldType.TEXT, labels: { fa: 'عنوان فاکتور' }, location: FieldLocation.HEADER, order: 1 },
                { key: 'auto_name_enabled', type: FieldType.CHECKBOX, labels: { fa: 'نامگذاری خودکار' }, location: FieldLocation.HEADER, order: 1.5, defaultValue: false },
                {
                  key: 'status',
                  type: FieldType.STATUS,
                  labels: { fa: 'وضعیت' },
                  location: FieldLocation.HEADER,
                  order: 4,
                  options: [
                    { label: 'ایجاد شده', value: 'created' },
                    { label: 'تایید شده', value: 'confirmed' },
                  ],
                },
              ],
              blocks: [],
            } as any}
            visible
            onCancel={vi.fn()}
            onSave={vi.fn()}
            displayMode="embedded"
          />
        </App>
      </ConfigProvider>
    );

    const statusButton = await screen.findByRole('button', { name: 'تغییر وضعیت به ایجاد شده' });
    const titleInput = screen.getByLabelText('عنوان فاکتور');
    const autoNameLabel = screen.getByText('نامگذاری خودکار');

    expect(Boolean(statusButton.compareDocumentPosition(autoNameLabel) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(Boolean(statusButton.compareDocumentPosition(titleInput) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(container.querySelector('form')).not.toBeNull();
  });

  it('renders modern RecordImageBox alongside vertical-mobile status panel for image modules', async () => {
    render(
      <ConfigProvider direction="rtl">
        <App>
          <SmartForm
            module={{
              id: 'invoices',
              table: 'invoices',
              titles: { fa: 'فاکتورها', faSingular: 'فاکتور' },
              fields: [
                { key: 'tags', type: FieldType.TAGS, labels: { fa: 'برچسب‌ها' }, location: FieldLocation.HEADER, order: 3 },
                { key: 'image_url', type: FieldType.IMAGE, labels: { fa: 'تصویر فاکتور' }, location: FieldLocation.HEADER, order: 0 },
                { key: 'name', type: FieldType.TEXT, labels: { fa: 'عنوان فاکتور' }, location: FieldLocation.HEADER, order: 1 },
                {
                  key: 'status',
                  type: FieldType.STATUS,
                  labels: { fa: 'وضعیت' },
                  location: FieldLocation.HEADER,
                  order: 2,
                  options: [
                    { label: 'ایجاد شده', value: 'created' },
                    { label: 'تایید شده', value: 'confirmed' },
                  ],
                },
              ],
              blocks: [],
            } as any}
            visible
            onCancel={vi.fn()}
            onSave={vi.fn()}
            displayMode="embedded"
          />
        </App>
      </ConfigProvider>
    );

    const mediaBox = await screen.findByTestId('smart-form-media-box');
    const statusPanel = screen.getByTestId('smart-form-status-panel');
    const statusGroup = screen.getByRole('group', { name: 'وضعیت فعالیت' });

    expect(mediaBox).toContainElement(screen.getByLabelText('برچسب‌ها'));
    expect(mediaBox.className).toContain('col-span-1');
    expect(mediaBox.innerHTML).toContain('aspect-[3/4]');
    expect(statusPanel.className).toContain('col-span-1');
    expect(statusPanel.className).toContain('self-stretch');
    expect(statusGroup).toHaveAttribute('data-orientation', 'vertical-mobile');
  });
});

describe('employee job description confirmation', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(fetchCurrentUserRoleContext).mockResolvedValue({
      userId: 'current-user', orgId: 'test-org', roleId: 'admin', permissions: {},
    });
    vi.mocked(supabase.from).mockImplementation((table: string) => makeSupabaseQuery(
      table === 'job_descriptions'
        ? { data: { job_goal: 'هدف شرح شغل جدید' }, error: null }
        : { data: [], error: null }
    ));
  });
  afterEach(cleanup);

  const renderEmployee = () => render(
    <ConfigProvider direction="rtl"><App><SmartForm
      module={{
        id: 'employees', table: 'employees', titles: { fa: 'کارکنان' },
        fields: [
          {
            key: 'job_description_id', type: FieldType.RELATION, labels: { fa: 'شرح شغل مرتبط' }, blockId: 'job',
            relationConfig: {
              targetModule: 'job_descriptions', populateFields: { job_goal: 'job_goal' },
              populateConfirmation: { title: 'فیلدهای شرح شغل به‌روز شوند؟', okText: 'به‌روزرسانی فیلدها', cancelText: 'فقط اتصال' },
            },
          },
          { key: 'job_goal', type: FieldType.LONG_TEXT, labels: { fa: 'هدف کارمند' }, blockId: 'job' },
        ],
        blocks: [{ id: 'job', titles: { fa: 'اطلاعات شرح شغل' }, type: BlockType.FIELD_GROUP }],
      } as any}
      visible displayMode="embedded" onCancel={vi.fn()} onSave={vi.fn()}
      initialValues={{ job_description_id: 'old-description', job_goal: 'متن اختصاصی کارمند' }}
    /></App></ConfigProvider>
  );

  it('keeps the employee text until the user confirms replacing it', async () => {
    renderEmployee();
    fireEvent.change(await screen.findByLabelText('شرح شغل مرتبط'), { target: { value: 'new-description' } });
    await screen.findAllByText('فیلدهای شرح شغل به‌روز شوند؟');
    expect(screen.getByLabelText('هدف کارمند')).toHaveValue('متن اختصاصی کارمند');
    fireEvent.click(screen.getByRole('button', { name: 'به‌روزرسانی فیلدها' }));
    await waitFor(() => expect(screen.getByLabelText('هدف کارمند')).toHaveValue('هدف شرح شغل جدید'));
  });

  it('keeps the chosen relation and existing text when only linking is selected', async () => {
    renderEmployee();
    fireEvent.change(await screen.findByLabelText('شرح شغل مرتبط'), { target: { value: 'new-description' } });
    fireEvent.click(await screen.findByRole('button', { name: 'فقط اتصال' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /ثبت نهایی/ })).toBeEnabled());
    expect(screen.getByLabelText('شرح شغل مرتبط')).toHaveValue('new-description');
    expect(screen.getByLabelText('هدف کارمند')).toHaveValue('متن اختصاصی کارمند');
  });
});
