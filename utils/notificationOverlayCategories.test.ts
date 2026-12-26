import { describe, expect, it } from 'vitest';
import { countNotificationOverlayTabs, resolveNotificationOverlayTab } from './notificationOverlayCategories';
import type { UiNotificationOverlayItem } from './uiNotificationOverlayStore';

describe('notification popup categories', () => {
  it.each([
    ['note', 'internal', 'internal'], ['note', 'groups', 'groups'], ['note', 'system', 'system'], ['assistant', 'internal', 'system'],
    ['agent', 'system', 'agent'], ['task', 'system', 'activities'], ['responsibility', 'system', 'responsibilities'],
    ['bot', 'bot', 'bot'], ['bot', 'whatsapp', 'whatsapp'], ['instagram', 'instagram', 'instagram'], ['sms', 'sms', 'sms'], ['voip_call', 'voip', 'voip'], ['email', 'email', 'email'],
  ] as const)('maps real source %s/%s to %s', (kind, channel, expected) => {
    expect(resolveNotificationOverlayTab({ kind, channel })).toBe(expected);
  });
  it('counts separately published email, whatsapp, groups and agent rows once, independently of global unread counters', () => {
    const items = [
      { kind: 'email', channel: 'email' }, { kind: 'note', channel: 'system' },
      { kind: 'note', channel: 'groups' }, { kind: 'bot', channel: 'whatsapp' },
      { kind: 'agent', channel: 'agent' }, { kind: 'task', channel: 'system' },
    ] as UiNotificationOverlayItem[];
    const counts = countNotificationOverlayTabs(items, 2);
    expect(counts).toMatchObject({ all: 8, email: 1, groups: 1, whatsapp: 1, agent: 1, system: 1, activities: 1, bot: 0, uploads: 2 });
    expect(Object.entries(counts).filter(([key]) => key !== 'all').reduce((sum, [, count]) => sum + count, 0)).toBe(counts.all);
  });
});
