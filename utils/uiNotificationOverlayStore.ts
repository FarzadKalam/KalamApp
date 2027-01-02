import { useSyncExternalStore } from 'react';
import type { NoteAttachment } from './noteContent';
import { setFeedbackScope } from './appFeedback';
import { aggregateOverlayNotificationItems, type GroupedNotificationPreview } from './notificationOverlayGrouping';

export type OverlayNotificationKind = 'note' | 'task' | 'responsibility' | 'approval' | 'bot' | 'assistant' | 'agent' | 'voip_call' | 'sms' | 'email' | 'instagram';
export type OverlayNotificationChannel = 'internal' | 'groups' | 'system' | 'approvals' | 'bot' | 'whatsapp' | 'instagram' | 'agent' | 'sms' | 'voip' | 'generic' | 'email';

export type FloatingOrbKind = 'bell' | 'upload';
export type FloatingOrbPosition = { side: 'left' | 'right'; bottom: number };

export interface UiNotificationOverlayItem {
  id: string;
  kind: OverlayNotificationKind;
  channel?: OverlayNotificationChannel;
  kindLabel?: string;
  priority?: number;
  title: string;
  subtitle?: string | null;
  body: string;
  attachments?: NoteAttachment[];
  avatarUrl?: string | null;
  avatarName?: string | null;
  createdAt: string | null;
  hasAttachments?: boolean;
  groupKey?: string | null;
  groupedCount?: number;
  groupedItems?: GroupedNotificationPreview[];
  groupedSourceIds?: string[];
  latestSourceId?: string | null;
  taskId?: string | null;
  taskData?: Record<string, any> | null;
  onOpen: () => void;
  linkAction?: { label: string; target: string; open: () => void };
  onDismiss?: () => void | Promise<void>;
  onSnooze?: (until: string) => void;
  onCallback?: () => void;
  callbackPhone?: string | null;
  callbackContactName?: string | null;
  callbackModuleId?: string | null;
  callbackRecordId?: string | null;
  onReply?: (text: string) => Promise<void>;
  onApprove?: () => Promise<void>;
  onReject?: (note: string) => Promise<void>;
}

const listeners = new Set<() => void>();
let notificationsBySource: Record<string, UiNotificationOverlayItem[]> = {};
let notifications: UiNotificationOverlayItem[] = [];
const suppressedSources = new Set<string>();
const dismissedForSessionIds = new Set<string>();
let viewerScope = '';
let viewerStartedAt = Date.now();
let panelExpanded = false;
let dockHidden = false;
let autoOpenedInSession = false;
const announcedIds = new Set<string>();
const presentationKey = () => `taze:overlay-presentation:v2:${viewerScope}`;
const orbPositionKey = (kind: FloatingOrbKind) => `taze:floating-orb-pos:v1:${viewerScope || 'guest'}:${kind}`;
export const loadFloatingOrbPosition = (kind: FloatingOrbKind, fallback: FloatingOrbPosition): FloatingOrbPosition => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = JSON.parse(window.localStorage.getItem(orbPositionKey(kind)) || 'null');
    if ((raw?.side === 'left' || raw?.side === 'right') && typeof raw?.bottom === 'number' && Number.isFinite(raw.bottom)) {
      return { side: raw.side, bottom: Math.max(8, Math.min(window.innerHeight - 80, raw.bottom)) };
    }
  } catch { /* Ignore blocked or corrupt storage. */ }
  return fallback;
};
export const saveFloatingOrbPosition = (kind: FloatingOrbKind, pos: FloatingOrbPosition) => {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(orbPositionKey(kind), JSON.stringify(pos)); }
  catch { /* Optional local UI position storage. */ }
};
const persistPanel = () => {
  if (!viewerScope || typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(presentationKey(), JSON.stringify({ expanded: panelExpanded, dockHidden, autoOpenedInSession, announced: [...announcedIds].slice(-100) })); } catch { /* Optional viewer-local presentation storage. */ }
};
export const setUiNotificationOverlayExpanded = (expanded: boolean) => {
  if (expanded === panelExpanded && (!expanded || !dockHidden)) return;
  panelExpanded = expanded;
  if (expanded) {
    dockHidden = false;
    autoOpenedInSession = true;
  }
  persistPanel();
  emit();
};
/** Opens the notification popover automatically once per browser session per org/user. */
export const tryAutoOpenUiNotificationOverlayOnce = (): boolean => {
  if (!viewerScope || autoOpenedInSession || dockHidden || panelExpanded) return false;
  autoOpenedInSession = true;
  panelExpanded = true;
  persistPanel();
  emit();
  return true;
};
export const useUiNotificationOverlayExpanded = () => useSyncExternalStore(
  listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => panelExpanded, () => false,
);
export const useUiNotificationOverlayDockHidden = () => useSyncExternalStore(
  listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => dockHidden, () => false,
);
export const claimFreshOverlayAnnouncements = (items: UiNotificationOverlayItem[]) => {
  const fresh = items.filter((item) => {
    const announceKey = item.latestSourceId || item.id;
    return !announcedIds.has(announceKey) && Date.parse(item.createdAt || '') >= viewerStartedAt;
  });
  items.forEach((item) => announcedIds.add(item.latestSourceId || item.id));
  // Bounded session state: old pages are already excluded by viewerStartedAt.
  if (announcedIds.size > 200) [...announcedIds].slice(0, announcedIds.size - 100).forEach(id => announcedIds.delete(id));
  persistPanel();
  return fresh;
};
let closedThrough = 0;
const dismissalStorageKey = () => `taze:overlay-dismissed:v1:${viewerScope}`;
const persistDismissals = () => {
  if (!viewerScope || typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(dismissalStorageKey(), JSON.stringify({ ids: [...dismissedForSessionIds], closedThrough })); }
  catch { /* A blocked/full session store must not prevent local dismissal. */ }
};
const snoozedUntilById = new Map<string, number>();
const EMPTY_NOTIFICATIONS: UiNotificationOverlayItem[] = [];
let currentLoadMore: (() => void) | null = null;
const loadMoreCurrentPage = () => currentLoadMore?.();
let paginationSnapshot = {
  hasMore: false,
  loading: false,
  loadMore: null as (() => void) | null,
};

const emit = () => {
  listeners.forEach((listener) => listener());
};

const snapshot = () => (suppressedSources.size > 0 ? EMPTY_NOTIFICATIONS : notifications);
export const getUiNotificationOverlayItemsSnapshot = snapshot;

/** Viewer-local presentation state; closing the overlay does not mark messages read. */
export const setUiNotificationOverlayViewer = (orgId: string, userId: string) => {
  const nextScope = orgId && userId ? JSON.stringify([orgId, userId]) : '';
  if (nextScope === viewerScope) return;
  viewerScope = nextScope;
  viewerStartedAt = Date.now();
  panelExpanded = false;
  dockHidden = false;
  autoOpenedInSession = false;
  announcedIds.clear();
  setFeedbackScope(nextScope);
  if (viewerScope && typeof window !== 'undefined') {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(presentationKey()) || '{}');
      panelExpanded = saved?.expanded === true;
      dockHidden = saved?.dockHidden === true;
      autoOpenedInSession = saved?.autoOpenedInSession === true;
      if (Array.isArray(saved?.announced)) saved.announced.forEach((id: unknown) => { if (typeof id === 'string') announcedIds.add(id); });
    } catch { /* Keep the compact default for unavailable or corrupt storage. */ }
  }
  dismissedForSessionIds.clear();
  closedThrough = 0;
  snoozedUntilById.clear();
  if (viewerScope && typeof window !== 'undefined') {
    try {
      const stored: unknown = JSON.parse(window.sessionStorage.getItem(dismissalStorageKey()) || '[]');
      const saved = stored as { ids?: unknown; closedThrough?: unknown } | null;
      const ids = Array.isArray(stored) ? stored : saved?.ids;
      if (Array.isArray(ids)) ids.forEach((id) => { if (typeof id === 'string') dismissedForSessionIds.add(id); });
      if (typeof saved?.closedThrough === 'number' && Number.isFinite(saved.closedThrough)) closedThrough = saved.closedThrough;
    } catch { /* Ignore corrupt or unavailable presentation storage. */ }
  }
  notificationsBySource = {};
  notifications = [];
  unreadSummarySnapshot = DEFAULT_UNREAD_SUMMARY;
  currentLoadMore = null;
  paginationSnapshot = { hasMore: false, loading: false, loadMore: null };
  emit();
};

export const hideUiNotificationOverlayItems = (ids: string[]) => {
  ids.forEach((id) => dismissedForSessionIds.add(id));
  persistDismissals();
  Object.keys(notificationsBySource).forEach((source) => {
    notificationsBySource[source] = notificationsBySource[source].filter((item) => !dismissedForSessionIds.has(item.id));
  });
  recompute();
  emit();
};

export const closeUiNotificationOverlay = () => {
  dockHidden = true;
  setUiNotificationOverlayExpanded(false);
  persistPanel();
  // A later feed page may contain unseen old rows. They are not new events.
  closedThrough = Date.now();
  const idsToHide = notifications.flatMap((item) => (
    item.groupedSourceIds?.length ? item.groupedSourceIds : [item.id]
  ));
  hideUiNotificationOverlayItems(idsToHide);
};

const normalizeItems = (items: UiNotificationOverlayItem[]) => {
  const unique = new Map<string, UiNotificationOverlayItem>();
  (items || []).forEach((item) => {
    const id = String(item?.id || '').trim();
    if (!id || dismissedForSessionIds.has(id)) return;
    const createdAt = Date.parse(item.createdAt || '');
    if (closedThrough && (!Number.isFinite(createdAt) || createdAt <= closedThrough)) return;
    const snoozedUntil = snoozedUntilById.get(id) || 0;
    if (snoozedUntil > Date.now()) return;
    if (snoozedUntil) snoozedUntilById.delete(id);
    unique.set(id, { ...item, id });
  });
  return Array.from(unique.values());
};

const areItemsPresentationEqual = (left: UiNotificationOverlayItem[], right: UiNotificationOverlayItem[]) => {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const leftItem = left[index];
    const rightItem = right[index];
    const leftAttachments = leftItem?.attachments || [];
    const rightAttachments = rightItem?.attachments || [];
    const attachmentsEqual = leftAttachments.length === rightAttachments.length
      && leftAttachments.every((attachment, attachmentIndex) => {
        const other = rightAttachments[attachmentIndex];
        return String(attachment?.url || '') === String(other?.url || '')
          && String(attachment?.name || '') === String(other?.name || '')
          && String(attachment?.mimeType || '') === String(other?.mimeType || '')
          && String(attachment?.fileType || '') === String(other?.fileType || '');
      });
    if (
      leftItem?.id !== rightItem?.id
      || leftItem?.kind !== rightItem?.kind
      || leftItem?.channel !== rightItem?.channel
      || leftItem?.kindLabel !== rightItem?.kindLabel
      || Number(leftItem?.priority || 0) !== Number(rightItem?.priority || 0)
      || leftItem?.title !== rightItem?.title
      || leftItem?.subtitle !== rightItem?.subtitle
      || leftItem?.body !== rightItem?.body
      || leftItem?.linkAction?.label !== rightItem?.linkAction?.label
      || leftItem?.linkAction?.target !== rightItem?.linkAction?.target
      || leftItem?.avatarUrl !== rightItem?.avatarUrl
      || leftItem?.avatarName !== rightItem?.avatarName
      || leftItem?.createdAt !== rightItem?.createdAt
      || Boolean(leftItem?.hasAttachments) !== Boolean(rightItem?.hasAttachments)
      || String(leftItem?.groupKey || '') !== String(rightItem?.groupKey || '')
      || Number(leftItem?.groupedCount || 1) !== Number(rightItem?.groupedCount || 1)
      || String(leftItem?.latestSourceId || '') !== String(rightItem?.latestSourceId || '')
      || (leftItem?.groupedItems?.length || 0) !== (rightItem?.groupedItems?.length || 0)
      || !attachmentsEqual
    ) {
      return false;
    }
  }
  return true;
};

const recompute = () => {
  const unique = new Map<string, UiNotificationOverlayItem>();
  Object.values(notificationsBySource)
    .flat()
    .sort((a, b) => {
      const priorityDiff = Number(b.priority || 0) - Number(a.priority || 0);
      if (priorityDiff !== 0) return priorityDiff;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    })
    .forEach((item) => {
      if (!unique.has(item.id)) unique.set(item.id, item);
    });
  notifications = aggregateOverlayNotificationItems(Array.from(unique.values()));
};

export const setUiNotificationOverlayItems = (items: UiNotificationOverlayItem[], source = 'default') => {
  const normalizedItems = normalizeItems(items);
  if (dockHidden && normalizedItems.some(item => Date.parse(item.createdAt || '') > closedThrough)) {
    dockHidden = false;
    persistPanel();
  }
  const previous = notificationsBySource[source] || [];
  if (areItemsPresentationEqual(previous, normalizedItems)) {
    notificationsBySource[source] = normalizedItems;
    return;
  }
  notificationsBySource[source] = normalizedItems;
  recompute();
  emit();
};

export const setUiNotificationOverlaySuppressed = (suppressed: boolean, source = 'default') => {
  const normalizedSource = String(source || 'default').trim() || 'default';
  const hadSource = suppressedSources.has(normalizedSource);
  if (suppressed) {
    if (hadSource) return;
    suppressedSources.add(normalizedSource);
    emit();
    return;
  }
  if (!hadSource) return;
  suppressedSources.delete(normalizedSource);
  emit();
};

export const setUiNotificationOverlayPagination = (
  hasMore: boolean,
  loading: boolean,
  loadMore: (() => void) | null,
) => {
  currentLoadMore = loadMore;
  const stableLoadMore = loadMore ? loadMoreCurrentPage : null;
  if (paginationSnapshot.hasMore === hasMore && paginationSnapshot.loading === loading && paginationSnapshot.loadMore === stableLoadMore) return;
  paginationSnapshot = { hasMore, loading, loadMore: stableLoadMore };
  emit();
};

export const dismissUiNotificationOverlayItem = (id: string) => {
  const target = notifications.find((item) => item.id === id);
  if (!target) return;
  const targetIds = target.groupedSourceIds?.length ? target.groupedSourceIds : [target.id];
  hideUiNotificationOverlayItems(targetIds);
  // Network failures cannot undo the user's local close action.
  try { void Promise.resolve(target.onDismiss?.()).catch(() => undefined); }
  catch { /* Keep the local dismissal even if a source callback fails. */ }
};

export const snoozeUiNotificationOverlayItem = (id: string, until: string) => {
  const target = notifications.find((item) => item.id === id);
  if (!target?.onSnooze) return;
  const targetIds = new Set(target.groupedSourceIds?.length ? target.groupedSourceIds : [target.id]);
  const snoozedUntil = new Date(until).getTime();
  if (Number.isFinite(snoozedUntil)) {
    targetIds.forEach((targetId) => snoozedUntilById.set(targetId, snoozedUntil));
  }
  target.onSnooze(until);
  Object.keys(notificationsBySource).forEach((source) => {
    notificationsBySource[source] = (notificationsBySource[source] || []).filter((item) => !targetIds.has(item.id));
  });
  recompute();
  emit();
};

export const removeUiNotificationOverlayItem = (id: string) => {
  const target = notifications.find((item) => item.id === id);
  const targetIds = new Set(target?.groupedSourceIds?.length ? target.groupedSourceIds : [id]);
  Object.keys(notificationsBySource).forEach((source) => {
    notificationsBySource[source] = (notificationsBySource[source] || []).filter((item) => !targetIds.has(item.id));
  });
  recompute();
  emit();
};

export const useUiNotificationOverlayItems = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    snapshot,
  );

export const useUiNotificationOverlayPagination = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => paginationSnapshot,
    () => paginationSnapshot,
  );

export type UiNotificationOverlayUnreadSummary = {
  ready: boolean;
  communicationUnread: number;
  notifyCommunicationUnread?: number;
  alertsUnread: number;
  summary: Record<string, number>;
};

const DEFAULT_UNREAD_SUMMARY: UiNotificationOverlayUnreadSummary = {
  ready: false,
  communicationUnread: 0,
  notifyCommunicationUnread: 0,
  alertsUnread: 0,
  summary: {},
};

let unreadSummarySnapshot: UiNotificationOverlayUnreadSummary = DEFAULT_UNREAD_SUMMARY;

export const setUiNotificationOverlayUnreadSummary = (patch: Partial<UiNotificationOverlayUnreadSummary>) => {
  unreadSummarySnapshot = {
    ...unreadSummarySnapshot,
    ...patch,
    ready: patch.ready ?? true,
  };
  emit();
};

export const useUiNotificationOverlayUnreadSummary = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => unreadSummarySnapshot,
    () => DEFAULT_UNREAD_SUMMARY,
  );
