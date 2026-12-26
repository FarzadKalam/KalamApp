import { describe, expect, it, vi } from 'vitest';
import { aggregateOverlayNotificationItems } from './notificationOverlayGrouping';
import {
  dismissUiNotificationOverlayItem,
  getUiNotificationOverlayItemsSnapshot,
  setUiNotificationOverlayItems,
  setUiNotificationOverlayViewer,
  type UiNotificationOverlayItem,
} from './uiNotificationOverlayStore';

const makeBotMsg = (index: number, groupId = 'g1', dismiss = vi.fn()): UiNotificationOverlayItem => ({
  id: `bot_messages:bot_message:m${index}`,
  groupKey: `bot_group:${groupId}`,
  kind: 'bot',
  channel: 'bot',
  title: 'گروه بات فروش',
  subtitle: `مشتری ${index}`,
  body: `پیام شماره ${index}`,
  createdAt: new Date(Date.parse('2026-12-26T10:00:00.000Z') + index * 1000).toISOString(),
  onOpen: vi.fn(),
  onDismiss: dismiss,
});

describe('notification overlay conversation grouping', () => {
  it('merges 10 bot group messages into a single bubble with newest preview and capped history', async () => {
    const dismissals = Array.from({ length: 10 }, () => vi.fn());
    const items = dismissals.map((fn, idx) => makeBotMsg(idx + 1, 'bot-sales', fn));

    const merged = aggregateOverlayNotificationItems(items);
    expect(merged).toHaveLength(1);
    const bubble = merged[0];
    expect(bubble.id).toBe('group:bot_group:bot-sales');
    expect(bubble.groupedCount).toBe(10);
    expect(bubble.body).toBe('پیام شماره 10');
    expect(bubble.groupedItems).toHaveLength(8);
    expect(bubble.groupedItems?.[0].body).toBe('پیام شماره 10');
    expect(bubble.groupedSourceIds).toHaveLength(10);

    await bubble.onDismiss?.();
    dismissals.forEach((fn) => expect(fn).toHaveBeenCalledOnce());
  });

  it('keeps distinct conversations grouped separately and leaves ungrouped tasks/approvals separate', () => {
    const baseTime = '2026-12-26T12:00:00.000Z';
    const items: UiNotificationOverlayItem[] = [
      { id: 'n1', groupKey: 'internal_direct:direct:a:b', kind: 'note', channel: 'internal', title: 'علی', body: 'سلام', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'n2', groupKey: 'internal_direct:direct:a:b', kind: 'note', channel: 'internal', title: 'علی', body: 'خوبی؟', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'grp1', groupKey: 'internal_group:grp-1', kind: 'note', channel: 'groups', title: 'تیم فنی', body: 'گزارش', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'sms1', groupKey: 'sms:sms:9121112233', kind: 'sms', channel: 'sms', title: '09121112233', body: 'کد', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'voip1', groupKey: 'voip:voip:9121112233', kind: 'voip_call', channel: 'voip', title: '09121112233', body: 'تماس بی‌پاسخ', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'em1', groupKey: 'email:thread-1', kind: 'email', channel: 'email', title: 'فاکتور', body: 'متن ۱', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'em2', groupKey: 'email:thread-1', kind: 'email', channel: 'email', title: 'فاکتور', body: 'متن ۲', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'ag1', groupKey: 'agent:agent:sales', kind: 'agent', channel: 'agent', title: 'ایجنت فروش', body: 'گزارش ۱', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'task1', kind: 'task', channel: 'system', title: 'کار ۱', body: 'شرح', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'task2', kind: 'task', channel: 'system', title: 'کار ۲', body: 'شرح', createdAt: baseTime, onOpen: vi.fn() },
      { id: 'app1', kind: 'approval', channel: 'approvals', title: 'تاییدیه ۱', body: 'شرح', createdAt: baseTime, onOpen: vi.fn() },
    ];

    const grouped = aggregateOverlayNotificationItems(items);
    expect(grouped).toHaveLength(9);
    expect(grouped.find((item) => item.groupKey === 'internal_direct:direct:a:b')?.groupedCount).toBe(2);
    expect(grouped.find((item) => item.groupKey === 'email:thread-1')?.groupedCount).toBe(2);
  });

  it('dismissing a grouped bubble hides its old messages while allowing a new 11th message to appear immediately', () => {
    setUiNotificationOverlayViewer('grp-org', 'grp-user');
    const oldBatch = Array.from({ length: 10 }, (_, idx) => makeBotMsg(idx + 1, 'bot-reopen'));
    setUiNotificationOverlayItems(oldBatch, 'feed');
    expect(getUiNotificationOverlayItemsSnapshot()).toHaveLength(1);
    expect(getUiNotificationOverlayItemsSnapshot()[0].groupedCount).toBe(10);

    dismissUiNotificationOverlayItem('group:bot_group:bot-reopen');
    expect(getUiNotificationOverlayItemsSnapshot()).toHaveLength(0);

    // Refreshing with the same 10 old messages keeps them hidden
    setUiNotificationOverlayItems(oldBatch, 'feed');
    expect(getUiNotificationOverlayItemsSnapshot()).toHaveLength(0);

    // A brand-new 11th message arrives in the same conversation and reappears cleanly
    setUiNotificationOverlayItems([...oldBatch, makeBotMsg(11, 'bot-reopen')], 'feed');
    const reopened = getUiNotificationOverlayItemsSnapshot();
    expect(reopened).toHaveLength(1);
    expect(reopened[0].groupedCount).toBe(1);
    expect(reopened[0].body).toBe('پیام شماره 11');
  });
});
