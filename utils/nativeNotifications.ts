import { supabase } from '../supabaseClient';
import { isNativeCapacitorApp, getNativePlatform } from './nativeBridge';

export type NativeNotificationState = 'unsupported' | 'prompt' | 'granted' | 'denied';
export type NativeNotificationChannelKey = 'messages' | 'calls' | 'tasks' | 'agents' | 'system';

const FCM_TOKEN_STORAGE_KEY = 'taze:native-fcm-token:v1';

type PluginHandle = { remove?: () => Promise<void> | void };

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
  ) => Promise<PluginHandle> | PluginHandle;
};

type PushNotificationsPlugin = {
  checkPermissions?: () => Promise<{ receive?: string }>;
  requestPermissions?: () => Promise<{ receive?: string }>;
  register?: () => Promise<void>;
  addListener?: (
    eventName: 'registration' | 'registrationError' | 'pushNotificationReceived' | 'pushNotificationActionPerformed',
    listener: (event: any) => void,
  ) => Promise<PluginHandle> | PluginHandle;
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
let fcmListenersAttached = false;

const getLocalNotificationsPlugin = (win?: any): LocalNotificationsPlugin | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const plugin = target?.Capacitor?.Plugins?.LocalNotifications;
  return plugin && typeof plugin === 'object' ? (plugin as LocalNotificationsPlugin) : null;
};

const getPushNotificationsPlugin = (win?: any): PushNotificationsPlugin | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const plugin = target?.Capacitor?.Plugins?.PushNotifications;
  return plugin && typeof plugin === 'object' ? (plugin as PushNotificationsPlugin) : null;
};

const getCachedFcmToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const val = String(window.localStorage.getItem(FCM_TOKEN_STORAGE_KEY) || '').trim();
    return val.length >= 20 ? val : null;
  } catch {
    return null;
  }
};

const setCachedFcmToken = (token: string) => {
  if (typeof window === 'undefined') return;
  try {
    const clean = String(token || '').trim();
    if (clean.length >= 20) {
      window.localStorage.setItem(FCM_TOKEN_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage quota errors
  }
};

export const hasCachedNativeFcmToken = (): boolean => Boolean(getCachedFcmToken());

const getAppVersion = (win?: any): string | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const v = String(target?.__TAZE_NATIVE_APP_VERSION__ || '').trim();
  return v || null;
};

const persistTokenToServer = async (token: string, win?: any): Promise<boolean> => {
  const clean = String(token || '').trim();
  if (clean.length < 20) return false;
  try {
    const platform = getNativePlatform(win) === 'ios' ? 'ios' : 'android';
    const { data, error } = await supabase.rpc('register_native_push_token_v1', {
      p_token: clean,
      p_platform: platform,
      p_app_version: (win ?? window as any)?.Capacitor?.Plugins?.TazeAlerts
        ? (getAppVersion(win) || 'android') + '+alerts2' : getAppVersion(win),
      p_device_label: typeof navigator !== 'undefined' ? String(navigator.userAgent || '').slice(0, 120) : null,
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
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
  const positive = hash >>> 1;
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
  const pushPlugin = getPushNotificationsPlugin(win);
  if (pushPlugin?.checkPermissions) {
    try {
      const res = await pushPlugin.checkPermissions();
      return normalizeDisplayPermission(res?.receive);
    } catch {
      // Fall back to LocalNotifications check
    }
  }
  const localPlugin = getLocalNotificationsPlugin(win);
  if (!localPlugin?.checkPermissions) return 'unsupported';
  try {
    const result = await localPlugin.checkPermissions();
    return normalizeDisplayPermission(result?.display);
  } catch {
    return 'unsupported';
  }
};

const attachFcmRegistrationListeners = (pushPlugin: PushNotificationsPlugin, win?: any) => {
  if (fcmListenersAttached || !pushPlugin?.addListener) return;
  fcmListenersAttached = true;

  void Promise.resolve(
    pushPlugin.addListener('registration', (tokenObj: { value?: string }) => {
      const token = String(tokenObj?.value || '').trim();
      if (token.length >= 20) {
        setCachedFcmToken(token);
        void persistTokenToServer(token, win);
      }
    }),
  ).catch(() => undefined);

  void Promise.resolve(
    pushPlugin.addListener('registrationError', (err: any) => {
      console.warn('FCM registration error:', err);
    }),
  ).catch(() => undefined);
};

export const registerNativeFcmPush = async (win?: any): Promise<boolean> => {
  if (!isNativeCapacitorApp(win)) return false;
  const pushPlugin = getPushNotificationsPlugin(win);
  if (!pushPlugin?.register) return false;
  try {
    await ensureNativeNotificationChannels(win);
    attachFcmRegistrationListeners(pushPlugin, win);
    await pushPlugin.register();
    const cached = getCachedFcmToken();
    if (cached) {
      void persistTokenToServer(cached, win);
    }
    return true;
  } catch {
    return false;
  }
};

export const syncNativeFcmTokenToServer = async (win?: any): Promise<void> => {
  if (!isNativeCapacitorApp(win)) return;
  const state = await getNativeNotificationState(win);
  if (state !== 'granted') return;
  await ensureNativeNotificationChannels(win);
  const cached = getCachedFcmToken();
  if (cached) {
    void persistTokenToServer(cached, win);
  }
  await registerNativeFcmPush(win);
};

export const enableNativeNotifications = async (win?: any): Promise<NativeNotificationState> => {
  if (!isNativeCapacitorApp(win)) return 'unsupported';
  const pushPlugin = getPushNotificationsPlugin(win);
  const localPlugin = getLocalNotificationsPlugin(win);
  if (!pushPlugin?.requestPermissions && !localPlugin?.requestPermissions) return 'unsupported';

  try {
    let next: NativeNotificationState = await getNativeNotificationState(win);
    if (next !== 'granted') {
      if (pushPlugin?.requestPermissions) {
        const res = await pushPlugin.requestPermissions();
        next = normalizeDisplayPermission(res?.receive);
      } else if (localPlugin?.requestPermissions) {
        const res = await localPlugin.requestPermissions();
        next = normalizeDisplayPermission(res?.display);
      }
    }
    if (next === 'granted') {
      await ensureNativeNotificationChannels(win);
      await registerNativeFcmPush(win);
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

export const sendNativeTestNotification = async (
  win?: any,
): Promise<{ ok: boolean; via: 'fcm' | 'local' | 'none' }> => {
  const state = await enableNativeNotifications(win);
  if (state !== 'granted') return { ok: false, via: 'none' };

  // Prefer real end-to-end Firebase FCM test push if registered on the server.
  try {
    const { data, error } = await supabase.functions.invoke('web-push', {
      body: {
        action: 'test_self',
        title: 'اعلان تستی تازه سیستم (FCM)',
        message: 'پوش واقعی Firebase متصل است؛ حتی با بسته‌بودن اپلیکیشن هم اعلان می‌رسد.',
        url: '/messages',
      },
    });
    if (!error && Number((data as any)?.native?.sent || 0) > 0) {
      return { ok: true, via: 'fcm' };
    }
  } catch {
    // Fall back to local notification if server push is transiently unreachable.
  }

  const localOk = await scheduleNativeOverlayNotification({
    groupKey: 'taze-native-test',
    channelKey: 'system',
    title: 'اعلان تستی تازه سیستم',
    body: 'مجوز اعلان اپلیکیشن اندروید فعال است. برای ثبت کامل FCM، چند ثانیه صبر کرده و دوباره تست کنید.',
    route: '/messages',
  }, win);
  return { ok: localOk, via: localOk ? 'local' : 'none' };
};

export const registerNativeNotificationTapListener = (
  onNavigate: (route: string) => void,
  win?: any,
): (() => void) => {
  if (!isNativeCapacitorApp(win)) return () => undefined;
  const localPlugin = getLocalNotificationsPlugin(win);
  const pushPlugin = getPushNotificationsPlugin(win);
  const handles: PluginHandle[] = [];
  let disposed = false;

  const trackHandle = (maybePromise: Promise<PluginHandle> | PluginHandle | undefined) => {
    if (!maybePromise) return;
    Promise.resolve(maybePromise)
      .then((resolved) => {
        if (disposed) {
          void resolved?.remove?.();
        } else if (resolved) {
          handles.push(resolved);
        }
      })
      .catch(() => undefined);
  };

  if (localPlugin?.addListener) {
    trackHandle(
      localPlugin.addListener('localNotificationActionPerformed', (event: any) => {
        const route = String(event?.notification?.extra?.route || '').trim();
        if (route) onNavigate(route);
      }),
    );
  }

  if (pushPlugin?.addListener) {
    trackHandle(
      pushPlugin.addListener('pushNotificationActionPerformed', (event: any) => {
        const route = String(event?.notification?.data?.route || '').trim();
        if (route) onNavigate(route);
      }),
    );
  }

  return () => {
    disposed = true;
    handles.forEach((h) => {
      void h?.remove?.();
    });
  };
};
