import { isNativeCapacitorApp } from './nativeBridge';

export type NativeNotificationState = 'unsupported' | 'prompt' | 'granted' | 'denied';
export type NativeNotificationChannelKey = 'messages' | 'calls' | 'tasks' | 'agents' | 'system';

type LocalNotificationsPlugin = {
  checkPermissions?: () => Promise<{ display?: string }>;
  requestPermissions?: () => Promise<{ display?: string }>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    sound?: string;
    vibration?: boolean;
    lights?: boolean;
  }) => Promise<void>;
  schedule?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      largeBody?: string;
      summaryText?: string;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      extra?: Record<string, any>;
    }>;
  }) => Promise<unknown>;
  addListener?: (
    eventName: 'localNotificationActionPerformed',
    listener: (event: any) => void,
  ) => Promise<{ remove?: () => Promise<void> | void }> | { remove?: () => Promise<void> | void };
};

export const NATIVE_NOTIFICATION_CHANNELS: ReadonlyArray<{
  key: NativeNotificationChannelKey;
  id: string;
  name: string;
  description: string;
  importance: number;
}> = [
  {
    key: 'messages',
    id: 'taze_messages',
    name: 'پیام‌ها و گفتگوها',
    description: 'پیام‌های داخلی، گروه‌ها، واتساپ، اینستاگرام، پیامک و بات',
    importance: 4,
  },
  {
    key: 'calls',
    id: 'taze_calls',
    name: 'تماس‌ها (VoIP)',
    description: 'تماس‌های دریافتی و ازدست‌رفتهٔ مرکز تماس',
    importance: 4,
  },
  {
    key: 'tasks',
    id: 'taze_tasks',
    name: 'فعالیت‌ها و ارجاعات',
    description: 'وظایف محول‌شده، ارجاعات و درخواست‌های تأیید',
    importance: 4,
  },
  {
    key: 'agents',
    id: 'taze_agents',
    name: 'ایجنت‌های هوشمند',
    description: 'گزارش‌ها، پاسخ‌ها و درخواست‌های تأیید ایجنت‌های هوش مصنوعی',
    importance: 4,
  },
  {
    key: 'system',
    id: 'taze_system',
    name: 'اعلان‌های سیستم',
    description: 'اطلاعیه‌ها و هشدارهای عمومی سامانه',
    importance: 4,
  },
] as const;

const CHANNEL_ID_BY_KEY: Record<NativeNotificationChannelKey, string> = {
  messages: 'taze_messages',
  calls: 'taze_calls',
  tasks: 'taze_tasks',
  agents: 'taze_agents',
  system: 'taze_system',
};

let channelsEnsured = false;

const getLocalNotificationsPlugin = (win?: any): LocalNotificationsPlugin | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const plugin = target?.Capacitor?.Plugins?.LocalNotifications;
  return plugin && typeof plugin === 'object' ? (plugin as LocalNotificationsPlugin) : null;
};

const normalizeDisplayPermission = (display: unknown): NativeNotificationState => {
  const value = String(display || '').trim().toLowerCase();
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  return 'prompt';
};

export const hashNotificationGroupId = (groupKey: string): number => {
  const source = String(groupKey || 'taze-default');
  let hash = 2166136261;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash >>> 1; // guaranteed 0 .. 2^31 - 1
  return positive === 0 ? 1 : positive;
};

export const ensureNativeNotificationChannels = async (win?: any): Promise<void> => {
  if (channelsEnsured) return;
  if (!isNativeCapacitorApp(win)) return;
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin?.createChannel) return;
  for (const ch of NATIVE_NOTIFICATION_CHANNELS) {
    try {
      await plugin.createChannel({
        id: ch.id,
        name: ch.name,
        description: ch.description,
        importance: ch.importance,
        visibility: 1,
        vibration: true,
        lights: true,
      });
    } catch {
      // Ignore unsupported channel creation on older Android APIs.
    }
  }
  channelsEnsured = true;
};

export const getNativeNotificationState = async (win?: any): Promise<NativeNotificationState> => {
  if (!isNativeCapacitorApp(win)) return 'unsupported';
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin?.checkPermissions) return 'unsupported';
  try {
    const result = await plugin.checkPermissions();
    return normalizeDisplayPermission(result?.display);
  } catch {
    return 'unsupported';
  }
};

export const enableNativeNotifications = async (win?: any): Promise<NativeNotificationState> => {
  if (!isNativeCapacitorApp(win)) return 'unsupported';
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin?.requestPermissions) return 'unsupported';
  try {
    const current = await getNativeNotificationState(win);
    const next = current === 'granted'
      ? 'granted'
      : normalizeDisplayPermission((await plugin.requestPermissions())?.display);
    if (next === 'granted') {
      await ensureNativeNotificationChannels(win);
    }
    return next;
  } catch {
    return 'denied';
  }
};

export const ensureNativeNotificationChannelsIfGranted = async (win?: any): Promise<boolean> => {
  const state = await getNativeNotificationState(win);
  if (state !== 'granted') return false;
  await ensureNativeNotificationChannels(win);
  return true;
};

export const scheduleNativeOverlayNotification = async (
  params: {
    groupKey: string;
    channelKey: NativeNotificationChannelKey;
    title: string;
    body: string;
    route: string;
    groupedCount?: number;
  },
  win?: any,
): Promise<boolean> => {
  if (!isNativeCapacitorApp(win)) return false;
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin?.schedule) return false;
  const granted = await ensureNativeNotificationChannelsIfGranted(win);
  if (!granted) return false;

  const title = String(params.title || 'اعلان جدید در تازه سیستم').trim();
  const rawBody = String(params.body || '').replace(/\s+/g, ' ').trim();
  const count = Math.max(1, Number(params.groupedCount || 1));
  const body = rawBody || 'برای مشاهده جزئیات، پیام را باز کنید.';

  try {
    await plugin.schedule({
      notifications: [{
        id: hashNotificationGroupId(params.groupKey),
        channelId: CHANNEL_ID_BY_KEY[params.channelKey] || 'taze_system',
        title,
        body,
        largeBody: body,
        summaryText: count > 1 ? `${count} پیام در این گفتگو` : undefined,
        schedule: { at: new Date(Date.now() + 250), allowWhileIdle: true },
        extra: {
          route: params.route || '/messages',
          groupKey: params.groupKey,
        },
      }],
    });
    return true;
  } catch {
    return false;
  }
};

export const sendNativeTestNotification = async (win?: any): Promise<boolean> => {
  const state = await enableNativeNotifications(win);
  if (state !== 'granted') return false;
  return scheduleNativeOverlayNotification({
    groupKey: 'taze-native-test',
    channelKey: 'system',
    title: 'اعلان تستی تازه سیستم',
    body: 'مجوز اعلان اپلیکیشن اندروید فعال است و اعلان‌ها به‌درستی نمایش داده می‌شوند.',
    route: '/messages',
  }, win);
};

export const registerNativeNotificationTapListener = (
  onNavigate: (route: string) => void,
  win?: any,
): (() => void) => {
  if (!isNativeCapacitorApp(win)) return () => undefined;
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin?.addListener) return () => undefined;

  let handle: { remove?: () => Promise<void> | void } | null = null;
  let disposed = false;

  Promise.resolve(
    plugin.addListener('localNotificationActionPerformed', (event: any) => {
      const route = String(event?.notification?.extra?.route || '').trim();
      if (route) onNavigate(route);
    }),
  )
    .then((resolved) => {
      if (disposed) {
        void resolved?.remove?.();
      } else {
        handle = resolved || null;
      }
    })
    .catch(() => undefined);

  return () => {
    disposed = true;
    void handle?.remove?.();
  };
};
