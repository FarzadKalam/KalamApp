import type { UiNotificationOverlayItem } from './uiNotificationOverlayStore';

export type GroupedNotificationPreview = {
  id: string;
  subtitle?: string | null;
  body: string;
  createdAt: string | null;
};

const MAX_GROUPED_PREVIEWS = 8;

const toEpochMs = (value?: string | null) => {
  const ms = Date.parse(String(value || ''));
  return Number.isFinite(ms) ? ms : 0;
};

const sortNewestFirst = (a: UiNotificationOverlayItem, b: UiNotificationOverlayItem) => {
  const priorityDiff = Number(b.priority || 0) - Number(a.priority || 0);
  if (priorityDiff !== 0) return priorityDiff;
  const timeDiff = toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return String(b.id || '').localeCompare(String(a.id || ''));
};

const expandSourceIds = (item: UiNotificationOverlayItem): string[] => {
  if (Array.isArray(item.groupedSourceIds) && item.groupedSourceIds.length > 0) {
    return item.groupedSourceIds.map((id) => String(id || '').trim()).filter(Boolean);
  }
  const id = String(item.id || '').trim();
  return id ? [id] : [];
};

const buildPreviewItems = (members: UiNotificationOverlayItem[]): GroupedNotificationPreview[] => {
  const seen = new Set<string>();
  const previews: GroupedNotificationPreview[] = [];
  for (const member of members) {
    if (Array.isArray(member.groupedItems) && member.groupedItems.length > 0) {
      for (const entry of member.groupedItems) {
        const entryId = String(entry?.id || '').trim();
        if (!entryId || seen.has(entryId)) continue;
        seen.add(entryId);
        previews.push({
          id: entryId,
          subtitle: entry.subtitle || null,
          body: String(entry.body || '').trim(),
          createdAt: entry.createdAt || null,
        });
        if (previews.length >= MAX_GROUPED_PREVIEWS) return previews;
      }
      continue;
    }
    const id = String(member.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    previews.push({
      id,
      subtitle: member.subtitle || null,
      body: String(member.body || '').trim(),
      createdAt: member.createdAt || null,
    });
    if (previews.length >= MAX_GROUPED_PREVIEWS) return previews;
  }
  return previews;
};

/**
 * Merges overlay notification items sharing a non-empty `groupKey` into a
 * single conversation bubble while keeping ungrouped items (tasks, approvals,
 * responsibilities, system notices) independent.
 */
export const aggregateOverlayNotificationItems = (
  items: UiNotificationOverlayItem[],
): UiNotificationOverlayItem[] => {
  const result: UiNotificationOverlayItem[] = [];
  const buckets = new Map<string, UiNotificationOverlayItem[]>();

  for (const item of items || []) {
    const groupKey = String(item?.groupKey || '').trim();
    if (!groupKey) {
      result.push(item);
      continue;
    }
    const existing = buckets.get(groupKey);
    if (existing) existing.push(item);
    else buckets.set(groupKey, [item]);
  }

  for (const [groupKey, members] of buckets.entries()) {
    const sorted = [...members].sort(sortNewestFirst);
    const head = sorted[0];
    const sourceIds = Array.from(new Set(sorted.flatMap(expandSourceIds)));
    const totalCount = sorted.reduce((sum, item) => sum + Math.max(1, Number(item.groupedCount || 1)), 0);
    const maxPriority = sorted.reduce((max, item) => Math.max(max, Number(item.priority || 0)), 0);
    const attachmentMember = sorted.find((item) => (item.attachments && item.attachments.length > 0) || item.hasAttachments);
    const dismissFns = Array.from(new Set(sorted.map((item) => item.onDismiss).filter((fn): fn is () => void | Promise<void> => typeof fn === 'function')));
    const snoozeFns = Array.from(new Set(sorted.map((item) => item.onSnooze).filter((fn): fn is (until: string) => void => typeof fn === 'function')));

    if (sorted.length === 1 && totalCount <= 1) {
      result.push({
        ...head,
        groupKey,
        groupedCount: 1,
        groupedSourceIds: sourceIds,
        latestSourceId: head.latestSourceId || head.id,
      });
      continue;
    }

    const groupedItems = buildPreviewItems(sorted);
    const merged: UiNotificationOverlayItem = {
      ...head,
      id: `group:${groupKey}`,
      groupKey,
      priority: maxPriority,
      groupedCount: totalCount,
      groupedItems,
      groupedSourceIds: sourceIds,
      latestSourceId: head.latestSourceId || head.id,
      attachments: head.attachments?.length ? head.attachments : (attachmentMember?.attachments || head.attachments),
      hasAttachments: Boolean(head.hasAttachments || attachmentMember?.hasAttachments),
      onDismiss: dismissFns.length > 0
        ? async () => {
          await Promise.allSettled(dismissFns.map((fn) => Promise.resolve().then(() => fn())));
        }
        : undefined,
      onSnooze: snoozeFns.length > 0
        ? (until: string) => {
          snoozeFns.forEach((fn) => fn(until));
        }
        : undefined,
    };

    result.push(merged);
  }

  return result.sort((a, b) => {
    const priorityDiff = Number(b.priority || 0) - Number(a.priority || 0);
    const timeDiff = toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
    return priorityDiff || timeDiff || String(a.id).localeCompare(String(b.id));
  });
};
