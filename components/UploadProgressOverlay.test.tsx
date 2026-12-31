import React from 'react';
import App from 'antd/es/app';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UploadProgressOverlay from './UploadProgressOverlay';
import './notifications/NotificationOverlayPanel';
import {
  setUiNotificationOverlayItems,
  setUiNotificationOverlayViewer,
  setUiNotificationOverlayExpanded,
  setUiNotificationOverlayUnreadSummary,
} from '../utils/uiNotificationOverlayStore';
import type { UploadTask } from '../utils/uploadProgressStore';

let mockedTasks: UploadTask[] = [];

vi.mock('../utils/uploadProgressStore', () => ({
  useUploadTasks: () => mockedTasks,
  cancelUploadTask: vi.fn(),
  retryUploadTask: vi.fn(),
}));

beforeEach(() => {
  mockedTasks = [];
  if (typeof window !== 'undefined') {
    window.sessionStorage?.clear();
    window.localStorage?.clear();
  }
});

afterEach(() => {
  cleanup();
});

describe('floating notification & upload orbs', () => {
  it('auto-opens once per session, has no permanent close button on the bell orb, and stays minimized across route changes and new notifications', async () => {
    setUiNotificationOverlayViewer('session-org', 'session-user');
    const item = {
      id: 'initial-note',
      kind: 'note' as const,
      channel: 'internal' as const,
      title: 'اعلان اولیه',
      body: 'متن پیام',
      createdAt: new Date().toISOString(),
      onOpen: vi.fn(),
      onDismiss: vi.fn(),
    };
    setUiNotificationOverlayUnreadSummary({ ready: true, communicationUnread: 5, alertsUnread: 1, summary: {} });
    setUiNotificationOverlayItems([item], 'runtime');

    const tree = (route: string) => (
      <App>
        <MemoryRouter key={route} initialEntries={[route]}>
          <UploadProgressOverlay />
        </MemoryRouter>
      </App>
    );

    const { rerender } = render(tree('/leads'));
    // First entry auto-opens the notification popover once
    await screen.findByText('اعلان اولیه', {}, { timeout: 15000 });
    expect(screen.queryByRole('button', { name: 'بستن اعلان‌های گوشهٔ صفحه' })).not.toBeInTheDocument();

    // User minimizes
    fireEvent.click(screen.getByRole('button', { name: 'کوچک کردن پنجره' }));
    expect(item.onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'نمایش اعلان‌ها' })).toHaveAttribute('aria-expanded', 'false');

    // Navigate & receive more items — must stay minimized!
    rerender(tree('/customers'));
    act(() => {
      setUiNotificationOverlayItems([
        item,
        { ...item, id: 'fresh-two', title: 'اعلان بعدی', createdAt: new Date(Date.now() + 1000).toISOString() },
      ], 'runtime');
    });
    expect(screen.queryByRole('button', { name: 'کوچک کردن پنجره' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'نمایش اعلان‌ها' })).toBeVisible();

    // Explicit click reopens popover
    fireEvent.click(screen.getByRole('button', { name: 'نمایش اعلان‌ها' }));
    await screen.findByText('اعلان بعدی', {}, { timeout: 15000 });
  });

  it('preserves minimization when explicitly set before mount', async () => {
    setUiNotificationOverlayViewer('compact-org', 'compact-user');
    setUiNotificationOverlayExpanded(false);
    const item = {
      id: 'compact-one',
      kind: 'note' as const,
      title: 'پیام خوانده‌نشده',
      body: 'متن',
      createdAt: new Date().toISOString(),
      onOpen: vi.fn(),
    };
    setUiNotificationOverlayItems([item]);
    render(
      <App>
        <MemoryRouter initialEntries={['/leads']}>
          <UploadProgressOverlay />
        </MemoryRouter>
      </App>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'کوچک کردن پنجره' }));
    act(() => {
      setUiNotificationOverlayItems([item, { ...item, id: 'compact-two' }]);
    });
    expect(screen.getByRole('button', { name: 'نمایش اعلان‌ها' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows a separate upload orb with aggregate progress for multiple simultaneous uploads', async () => {
    setUiNotificationOverlayViewer('upload-org', 'upload-user');
    setUiNotificationOverlayExpanded(false);
    mockedTasks = [
      { id: 'u1', name: 'a.pdf', loaded: 50, total: 100, progress: 50, status: 'uploading', startedAt: 1 },
      { id: 'u2', name: 'b.png', loaded: 150, total: 200, progress: 75, status: 'uploading', startedAt: 2 },
    ];
    render(
      <App>
        <MemoryRouter initialEntries={['/leads']}>
          <UploadProgressOverlay />
        </MemoryRouter>
      </App>,
    );
    const uploadOrb = screen.getByRole('button', { name: 'نمایش آپلودها' });
    expect(uploadOrb).toBeVisible();
    // Aggregate bytes: (50+150)/(100+200) = 67%
    expect(uploadOrb).toHaveTextContent('۶۷٪');
    expect(uploadOrb).toHaveTextContent('۲');

    // New uploads auto-open the upload popover immediately.
    await screen.findByText('a.pdf', {}, { timeout: 15000 });
    expect(screen.getByText('b.png')).toBeVisible();

    // Clicking the upload orb toggles it closed and back open.
    fireEvent.click(uploadOrb);
    expect(uploadOrb).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(uploadOrb);
    await screen.findByText('a.pdf', {}, { timeout: 15000 });
  });

  it('shows upload orb and progress popover on public web-form routes while keeping notification bell hidden', async () => {
    setUiNotificationOverlayViewer('public-org', 'public-user');
    setUiNotificationOverlayExpanded(false);
    setUiNotificationOverlayItems([{
      id: 'hidden-note',
      kind: 'note' as const,
      channel: 'internal' as const,
      title: 'اعلان داخلی پنهان',
      body: 'نباید نمایش داده شود',
      createdAt: new Date().toISOString(),
      onOpen: vi.fn(),
    }]);
    mockedTasks = [
      { id: 'pub-1', name: 'resume.pdf', loaded: 40, total: 100, progress: 40, status: 'uploading', startedAt: 1 },
    ];

    render(
      <App>
        <MemoryRouter initialEntries={['/inquiry/test-form']}>
          <UploadProgressOverlay />
        </MemoryRouter>
      </App>,
    );

    expect(screen.queryByRole('button', { name: 'نمایش اعلان‌ها' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'نمایش آپلودها' })).toBeVisible();
    await screen.findByText('resume.pdf', {}, { timeout: 15000 });
    expect(screen.queryByText('اعلان داخلی پنهان')).not.toBeInTheDocument();
  });
});
