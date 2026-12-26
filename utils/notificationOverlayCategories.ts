import type { UiNotificationOverlayItem } from './uiNotificationOverlayStore';

export type NotificationOverlayTab =
  | 'all'
  | 'approvals'
  | 'agent'
  | 'groups'
  | 'internal'
  | 'activities'
  | 'responsibilities'
  | 'system'
  | 'bot'
  | 'whatsapp'
  | 'instagram'
  | 'sms'
  | 'voip'
  | 'uploads'
  | 'email';

/** Categorize the published item, including independent sources such as email, WhatsApp, and groups. */
export const resolveNotificationOverlayTab = (item: Pick<UiNotificationOverlayItem, 'kind' | 'channel'>): Exclude<NotificationOverlayTab, 'all' | 'uploads'> => {
  if (item.kind === 'approval' || item.channel === 'approvals') return 'approvals';
  if (item.kind === 'agent' || item.channel === 'agent') return 'agent';
  if (item.kind === 'task') return 'activities';
  if (item.kind === 'responsibility') return 'responsibilities';
  if (item.kind === 'email' || item.channel === 'email') return 'email';
  if (item.channel === 'whatsapp') return 'whatsapp';
  if (item.kind === 'instagram' || item.channel === 'instagram') return 'instagram';
  if (item.kind === 'bot' || item.channel === 'bot') return 'bot';
  if (item.kind === 'sms' || item.channel === 'sms') return 'sms';
  if (item.kind === 'voip_call' || item.channel === 'voip') return 'voip';
  if (item.kind === 'assistant' || item.channel === 'system') return 'system';
  if (item.channel === 'groups') return 'groups';
  return 'internal';
};

export const countNotificationOverlayTabs = (items: UiNotificationOverlayItem[], uploadCount: number): Record<NotificationOverlayTab, number> => {
  const counts: Record<NotificationOverlayTab, number> = {
    all: items.length + uploadCount,
    uploads: uploadCount,
    approvals: 0,
    agent: 0,
    groups: 0,
    internal: 0,
    activities: 0,
    responsibilities: 0,
    system: 0,
    bot: 0,
    whatsapp: 0,
    instagram: 0,
    sms: 0,
    voip: 0,
    email: 0,
  };
  for (const item of items) counts[resolveNotificationOverlayTab(item)] += 1;
  return counts;
};
