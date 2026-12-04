import React, { useMemo } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MessagingSurfacePrototype from './MessagingSurfacePrototype';

const callHistoryFixture = vi.hoisted(() => ({ enabled: false,instagram:false,lastEnabled:true }));
vi.mock('../../../pages/InstagramInboxPage',()=>({default:({embedded,directOnly}:any)=><div data-testid="instagram-reused-inbox">{String(embedded&&directOnly)}</div>}));
vi.mock('../../../utils/permissions',async importOriginal=>{
 const actual=await importOriginal<typeof import('../../../utils/permissions')>();
 return {...actual,fetchCurrentUserRoleContext:(...args:Parameters<typeof actual.fetchCurrentUserRoleContext>)=>callHistoryFixture.instagram?Promise.resolve({orgId:'org',userId:'viewer',permissions:{instagram_conversations:{view:true}}}):actual.fetchCurrentUserRoleContext(...args)};
});
vi.mock('../../../utils/saasPlanFeatures',async importOriginal=>{
 const actual=await importOriginal<typeof import('../../../utils/saasPlanFeatures')>();
 return {...actual,hasCurrentOrgPlanFeature:(...args:Parameters<typeof actual.hasCurrentOrgPlanFeature>)=>callHistoryFixture.instagram?Promise.resolve(true):actual.hasCurrentOrgPlanFeature(...args)};
});

vi.mock('./useMessagingOmniLiveData', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useMessagingOmniLiveData')>();
  const calls: import('./useMessagingOmniLiveData').MessagingOmniConversation[] = ['تماس آزمایشی', 'تماس دوم', 'تماس سوم'].map((title, index) => ({
    key: `call:sample-${index}`, channel: 'call', title, subtitle: '', preview: '',
    time: '', unread: 0, tone: '', avatarText: '', status: '', actions: [],
  }));
  const events: import('./useMessagingOmniLiveData').MessagingOmniTimelineEvent[] = calls.map((call, index) => ({
    id: `event-${index}`, conversationKey: call.key, kind: 'message', direction: 'inbound',
    text: `متن ${call.title}`, author: 'مخاطب', time: '',
  }));
  return {
    ...actual,
    useMessagingOmniLiveData(options: Parameters<typeof actual.useMessagingOmniLiveData>[0]) {
      callHistoryFixture.lastEnabled=options?.enabled!==false;
      const liveData = actual.useMessagingOmniLiveData(options);
      const withCallHistory = callHistoryFixture.enabled && options?.includeCalls;
      return useMemo(() => withCallHistory
        ? { ...liveData, loading: false, conversations: [...liveData.conversations, ...calls], events: [...liveData.events, ...events], hasMoreCalls: true }
        : liveData, [liveData, withCallHistory]);
    },
  };
});

describe('MessagingSurfacePrototype', () => {
  afterEach(() => { cleanup();callHistoryFixture.enabled = false;callHistoryFixture.instagram=false; });
  it('loads the reused Instagram inbox only on selection and pauses other channel loading',async()=>{
    callHistoryFixture.instagram=true;
    const user=userEvent.setup();render(<MessagingSurfacePrototype />);
    expect(screen.queryByTestId('instagram-reused-inbox')).not.toBeInTheDocument();
    await user.click((await screen.findAllByText('اینستاگرام',{selector:'button span'}))[0]);
    expect(await screen.findByTestId('instagram-reused-inbox')).toHaveTextContent('true');
    expect(callHistoryFixture.lastEnabled).toBe(false);
    await user.click(screen.getAllByText('داخلی',{selector:'button span'})[0]);
    expect(screen.queryByTestId('instagram-reused-inbox')).not.toBeInTheDocument();
    expect(callHistoryFixture.lastEnabled).toBe(true);
  },15000);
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

  it('replaces the previous timeline when switching between conversations', async () => {
    callHistoryFixture.enabled = true;
    const user = userEvent.setup();
    render(<MessagingSurfacePrototype initialFilter="call" />);

    for (const title of ['تماس آزمایشی', 'تماس دوم', 'تماس سوم', 'تماس آزمایشی']) {
      await user.click(screen.getAllByLabelText('باز کردن فهرست گفتگوها')[0]);
      const list = screen.getByLabelText('بستن فهرست گفتگوها').closest('div.fixed');
      const conversation = screen.getAllByRole('button', { name: title }).find((button) => list?.contains(button));
      await user.click(conversation!);
      expect(screen.getAllByText(/^متن تماس /)).toHaveLength(1);
      expect(screen.getByText(`متن ${title}`)).toBeInTheDocument();
    }
  }, 15000);
});
