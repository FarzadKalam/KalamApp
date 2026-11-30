import React, { useMemo } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MessagingSurfacePrototype from './MessagingSurfacePrototype';

const callHistoryFixture = vi.hoisted(() => ({ enabled: false }));

vi.mock('./useMessagingOmniLiveData', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useMessagingOmniLiveData')>();
  const call: import('./useMessagingOmniLiveData').MessagingOmniConversation = {
    key: 'call:sample', channel: 'call', title: 'تماس آزمایشی', subtitle: '', preview: '',
    time: '', unread: 0, tone: '', avatarText: '', status: '', actions: [],
  };
  return {
    ...actual,
    useMessagingOmniLiveData(options: Parameters<typeof actual.useMessagingOmniLiveData>[0]) {
      const liveData = actual.useMessagingOmniLiveData(options);
      const withCallHistory = callHistoryFixture.enabled && options?.includeCalls;
      return useMemo(() => withCallHistory
        ? { ...liveData, loading: false, conversations: [...liveData.conversations, call], hasMoreCalls: true }
        : liveData, [liveData, withCallHistory]);
    },
  };
});

describe('MessagingSurfacePrototype', () => {
  afterEach(() => { callHistoryFixture.enabled = false; });
  it('renders the omnichannel messaging v2 surface without mixing AI threads into messaging', () => {
    render(<MessagingSurfacePrototype />);

    expect(screen.getByTestId('messaging-v2-prototype')).toBeInTheDocument();
    expect(screen.getAllByText('پیام رسانی')[0]).toBeInTheDocument();
    expect(screen.getAllByLabelText('باز کردن فهرست گفتگوها')[0]).toBeInTheDocument();
    expect(screen.queryByText('گروه فروش و پشتیبانی')).not.toBeInTheDocument();
    expect(screen.queryByText('دستیار هوش مصنوعی فروش')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('ارسال پیام')).not.toBeInTheDocument();
  }, 15000);

  it('shows call history under the call filter and keeps it out of the all filter', async () => {
    callHistoryFixture.enabled = true;
    const user = userEvent.setup();
    render(<MessagingSurfacePrototype />);

    expect(screen.queryByText('تماس آزمایشی')).not.toBeInTheDocument();
    expect(screen.queryByText('مشاهده تماس‌های قدیمی‌تر')).not.toBeInTheDocument();

    await user.click(screen.getAllByText('تماس', { selector: 'button span' })[0]);
    expect((await screen.findAllByText('تماس آزمایشی')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('مشاهده تماس‌های قدیمی‌تر').length).toBeGreaterThan(0);

    await user.click(screen.getAllByText('همه', { selector: 'button span' })[0]);
    expect(screen.queryByText('تماس آزمایشی')).not.toBeInTheDocument();
  }, 15000);

  it('opens and closes the mobile full-screen conversation list', async () => {
    const user = userEvent.setup();
    render(<MessagingSurfacePrototype />);

    await user.click(screen.getAllByLabelText('باز کردن فهرست گفتگوها')[0]);
    expect(screen.getByText('گفتگوها')).toBeInTheDocument();

    await user.click(screen.getByLabelText('بستن فهرست گفتگوها'));
    expect(screen.queryByText('گفتگوها')).not.toBeInTheDocument();
  }, 15000);
});
