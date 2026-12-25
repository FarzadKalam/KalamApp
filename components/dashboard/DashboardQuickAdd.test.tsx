import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardQuickAdd from './DashboardQuickAdd';

const data = vi.hoisted(() => {
  const titles = {
    customers: 'مشتری', tasks: 'فعالیت', products: 'کالا', projects: 'پروژه',
    invoices: 'فاکتور فروش', suppliers: 'تأمین‌کننده', assets: 'اموال',
    surveys: 'نظرسنجی', employees: 'کارمند', instructions: 'دستورالعمل',
    restricted: 'ماژول بدون مجوز', content_calendars: 'تقویم محتوایی',
  };
  return {
    titles,
    filters: [] as [string, string][],
    bootstrapCalls: [] as Array<unknown>,
    holdHistory: false,
    history: ['customers', 'tasks', 'customers'].map((module_id, index) => ({ module_id, record_id: String(index) })),
  };
});

vi.mock('../../moduleRegistry', () => ({
  MODULES: Object.fromEntries(Object.entries(data.titles)
    .map(([id, fa]) => [id, { id, titles: { fa, faSingular: fa, en: id } }])),
}));
vi.mock('../../utils/moduleIcons', () => ({ renderModuleIcon: () => null }));
vi.mock('../../utils/sessionCache', () => ({
  fetchSessionBootstrap: async (_client: unknown, options?: unknown) => {
    data.bootstrapCalls.push(options);
    return {
      orgId: 'org-a', user: { id: 'user-a' },
      permissions: { restricted: { view: true, edit: false } },
    };
  },
}));
vi.mock('../../hooks/usePermissionAvailability', () => ({
  fetchPermissionAvailability: async () => ({
    modules: Object.fromEntries(Object.keys(data.titles).map(id => [id, true])),
    features: { content_calendar: false },
  }),
}));
vi.mock('../../supabaseClient', () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query,
        eq: (field: string, value: string) => { data.filters.push([field, value]); return query; },
        gte: () => query,
        order: () => query,
        limit: () => query,
        abortSignal: () => query,
        then: (resolve: (value: { data: typeof data.history; error: null }) => unknown) =>
          (data.holdHistory ? new Promise<{ data: typeof data.history; error: null }>(() => {}) : Promise.resolve({ data: data.history, error: null })).then(resolve),
      };
      return query;
    },
  },
}));

const Location = () => <output data-testid="location">{useLocation().pathname}</output>;
const mountQuickAdd = (isMobile = false) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><DashboardQuickAdd orgId="org-a" userId="user-a" isMobile={isMobile} /><Location /></MemoryRouter>
  </QueryClientProvider>,
);

describe('dashboard quick add', () => {
  afterEach(() => {
    cleanup();
    data.filters.length = 0;
    data.bootstrapCalls.length = 0;
    data.holdHistory = false;
  });

  it('opens from the existing create shortcut, ranks usage and selects the first module with Alt+1', async () => {
    mountQuickAdd();
    fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, code: 'KeyN', key: 'د' });
    const picker = within(await screen.findByRole('dialog', { name: 'افزودن سریع' }));
    await waitFor(() => expect(picker.getByRole('searchbox')).toHaveFocus());
    const items = await picker.findByRole('list', { name: 'ماژول‌های قابل ایجاد' });
    expect(within(items).getAllByRole('button')).toHaveLength(8);
    expect(within(items).getAllByRole('button')[0]).toHaveTextContent('ایجاد مشتری');
    expect(data.filters).toEqual(expect.arrayContaining([['org_id', 'org-a'], ['user_id', 'user-a'], ['action', 'create']]));
    fireEvent.keyDown(picker.getByRole('searchbox'), { altKey: true, code: 'Digit1', key: '1' });
    expect(screen.getByTestId('location')).toHaveTextContent('/customers/create');
  });

  it('searches beyond the first page and excludes modules without create or plan access', async () => {
    mountQuickAdd();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن سریع' }));
    const picker = within(await screen.findByRole('dialog', { name: 'افزودن سریع' }));
    await picker.findByRole('list', { name: 'ماژول‌های قابل ایجاد' });
    fireEvent.click(picker.getByLabelText('صفحهٔ ۲'));
    expect(picker.getByRole('button', { name: 'ایجاد کارمند' })).not.toHaveAttribute('aria-keyshortcuts');
    const input = picker.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'تقويم' } });
    expect(picker.getByText('ماژولی پیدا نشد.')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'بدون مجوز' } });
    expect(picker.getByText('ماژولی پیدا نشد.')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'كارمند' } });
    const result = picker.getByRole('button', { name: 'ایجاد کارمند' });
    expect(result).not.toHaveAttribute('aria-keyshortcuts');
    fireEvent.click(result);
    expect(screen.getByTestId('location')).toHaveTextContent('/employees/create');
  });

  it('opens the adaptive picker on mobile without displaying desktop shortcuts', async () => {
    mountQuickAdd(true);
    fireEvent.click(screen.getByRole('button', { name: 'افزودن سریع' }));
    const picker = within(await screen.findByRole('dialog'));
    const customer = await picker.findByRole('button', { name: 'ایجاد مشتری' });
    expect(customer).not.toHaveAttribute('aria-keyshortcuts');
    fireEvent.click(picker.getByRole('button', { name: 'بستن' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'افزودن سریع' })).toHaveAttribute('aria-expanded', 'false'));
  });

  it('renders allowed modules immediately while changelogs history is pending and skips force bootstrap', async () => {
    data.holdHistory = true;
    mountQuickAdd();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن سریع' }));
    const picker = within(await screen.findByRole('dialog', { name: 'افزودن سریع' }));
    const items = await picker.findByRole('list', { name: 'ماژول‌های قابل ایجاد' });
    expect(within(items).getAllByRole('button')).toHaveLength(8);
    expect(picker.queryByText('در حال دریافت ماژول‌ها')).not.toBeInTheDocument();
    expect(data.bootstrapCalls.length).toBeGreaterThan(0);
    expect(data.bootstrapCalls.every((options) => !options || (options as { force?: boolean }).force !== true)).toBe(true);

    fireEvent.keyDown(picker.getByRole('searchbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'افزودن سریع' })).toHaveAttribute('aria-expanded', 'false'));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن سریع' }));
    const reopened = within(await screen.findByRole('dialog', { name: 'افزودن سریع' }));
    expect(reopened.getByRole('list', { name: 'ماژول‌های قابل ایجاد' })).toBeInTheDocument();
    expect(reopened.queryByText('در حال دریافت ماژول‌ها')).not.toBeInTheDocument();
  });
});
