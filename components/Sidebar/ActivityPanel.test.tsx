import React from 'react';
import { App, ConfigProvider } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActivityPanel from './ActivityPanel';

const mocks = vi.hoisted(() => ({
  insertNotesWithFallback: vi.fn(),
  sendInternalMessageV2: vi.fn(),
}));

const makeQuery = (result: any = { data: [], error: null }) => {
  const query: any = {};
  ['select', 'eq', 'neq', 'in', 'is', 'or', 'order', 'limit', 'single', 'maybeSingle'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);
  return query;
};

vi.mock('../../supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => makeQuery()),
  },
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
}));

vi.mock('../../utils/sessionCache', () => ({
  fetchSessionBootstrap: vi.fn(async () => ({
    user: { id: 'user-1' },
    profile: { full_name: 'کاربر تست', avatar_url: null },
    orgId: 'org-1',
    roleId: 'role-1',
    permissions: {},
  })),
}));

vi.mock('../../utils/referenceData', () => ({
  getCachedAssigneeDirectory: vi.fn(() => ({
    users: [{ id: 'user-1', full_name: 'کاربر تست', display_name: 'کاربر تست', avatar_url: null }],
    roles: [],
  })),
  fetchAssigneeDirectory: vi.fn(async () => ({
    users: [{ id: 'user-1', full_name: 'کاربر تست', display_name: 'کاربر تست', avatar_url: null }],
    roles: [],
  })),
}));

vi.mock('../../utils/noteDispatch', () => ({
  insertNotesWithFallback: mocks.insertNotesWithFallback,
  sendInternalMessageV2: mocks.sendInternalMessageV2,
  sendNoteSmsNotifications: vi.fn(async () => undefined),
  sendInvoiceReplySmsToCustomer: vi.fn(async () => undefined),
}));

describe('ActivityPanel notes composer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('prevents duplicate submissions and shows optimistic note immediately while saving', async () => {
    let resolveInsert!: (rows: any[]) => void;
    mocks.insertNotesWithFallback.mockImplementation(
      () => new Promise((resolve) => { resolveInsert = resolve; }),
    );

    render(
      <ConfigProvider>
        <App>
          <ActivityPanel
            moduleId="tasks"
            recordId="11111111-1111-4111-8111-111111111111"
            view="notes"
            compact
          />
        </App>
      </ConfigProvider>,
    );

    const textarea = await screen.findByPlaceholderText('یادداشت جدید...');
    fireEvent.change(textarea, { target: { value: 'پیام اول آزمایشی' } });

    const sendButton = screen.getByRole('button', { name: 'ارسال پیام' });
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);

    expect(mocks.insertNotesWithFallback).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('پیام اول آزمایشی')).toBeInTheDocument();
    expect((textarea as HTMLTextAreaElement).value).toBe('');
    expect(sendButton).toBeDisabled();

    resolveInsert([{
      id: '22222222-2222-4222-8222-222222222222',
      module_id: 'tasks',
      record_id: '11111111-1111-4111-8111-111111111111',
      content: 'پیام اول آزمایشی',
      author_id: 'user-1',
      author_name: 'کاربر تست',
      created_at: new Date().toISOString(),
    }]);

    await waitFor(() => {
      expect(mocks.insertNotesWithFallback).toHaveBeenCalledTimes(1);
      expect(screen.getByText('پیام اول آزمایشی')).toBeInTheDocument();
    });
  });
});
