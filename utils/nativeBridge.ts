export type NativePlatform = 'android' | 'ios' | 'web';

type CapacitorPluginHandle = {
  remove?: () => Promise<void> | void;
};

type CapacitorRuntime = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: {
      addListener?: (
        eventName: 'backButton' | 'appUrlOpen',
        listenerFunc: (event: any) => void,
      ) => Promise<CapacitorPluginHandle> | CapacitorPluginHandle;
      exitApp?: () => Promise<void> | void;
    };
    StatusBar?: {
      setStyle?: (options: { style: 'DARK' | 'LIGHT' }) => Promise<void> | void;
      setBackgroundColor?: (options: { color: string }) => Promise<void> | void;
      setOverlaysWebView?: (options: { overlay: boolean }) => Promise<void> | void;
    };
    Share?: {
      share?: (options: {
        title?: string;
        text?: string;
        url?: string;
        dialogTitle?: string;
      }) => Promise<unknown>;
    };
  };
};

const getCapacitorRuntime = (win?: any): CapacitorRuntime | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const cap = target?.Capacitor;
  return cap && typeof cap === 'object' ? (cap as CapacitorRuntime) : null;
};

export const getNativePlatform = (win?: any): NativePlatform => {
  const cap = getCapacitorRuntime(win);
  const platform = String(cap?.getPlatform?.() || '').trim().toLowerCase();
  if (platform === 'android' || platform === 'ios') return platform;
  return 'web';
};

export const isNativeCapacitorApp = (win?: any): boolean => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (target?.__TAZE_NATIVE_APP_VERSION__) {
    return true;
  }
  const cap = getCapacitorRuntime(win);
  if (typeof cap?.isNativePlatform === 'function') {
    try {
      return Boolean(cap.isNativePlatform());
    } catch {
      return false;
    }
  }
  const platform = getNativePlatform(win);
  return platform === 'android' || platform === 'ios';
};

export const syncNativeStatusBar = async (isDarkMode: boolean, win?: any): Promise<void> => {
  if (!isNativeCapacitorApp(win)) return;
  const statusBar = getCapacitorRuntime(win)?.Plugins?.StatusBar;
  if (!statusBar) return;
  try {
    // In Capacitor StatusBar: DARK means light icons on dark background; LIGHT means dark icons on light background.
    await statusBar.setStyle?.({ style: isDarkMode ? 'DARK' : 'LIGHT' });
    if (getNativePlatform(win) === 'android') {
      await statusBar.setBackgroundColor?.({ color: isDarkMode ? '#141414' : '#f3f7fb' });
    }
  } catch {
    // Ignore unsupported platform/plugin calls
  }
};

export const registerNativeBackButton = (
  onBack: (canGoBack: boolean) => boolean,
  win?: any,
): (() => void) => {
  if (!isNativeCapacitorApp(win)) return () => undefined;
  const appPlugin = getCapacitorRuntime(win)?.Plugins?.App;
  if (!appPlugin?.addListener) return () => undefined;

  let handle: CapacitorPluginHandle | null = null;
  let disposed = false;

  Promise.resolve(
    appPlugin.addListener('backButton', (event: { canGoBack?: boolean } = {}) => {
      const handled = onBack(Boolean(event?.canGoBack));
      if (!handled) {
        void appPlugin.exitApp?.();
      }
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

export const shareContentWithNativeFallback = async (
  payload: { title?: string; text?: string; url?: string; dialogTitle?: string },
  win?: any,
): Promise<boolean> => {
  const nativeShare = getCapacitorRuntime(win)?.Plugins?.Share;
  if (isNativeCapacitorApp(win) && nativeShare?.share) {
    try {
      await nativeShare.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
        dialogTitle: payload.dialogTitle || payload.title || 'اشتراک‌گذاری',
      });
      return true;
    } catch {
      return false;
    }
  }
  const nav = (win ?? (typeof navigator !== 'undefined' ? { navigator } : null))?.navigator;
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
};

export type NativeIncomingShareFile = {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  dataBase64: string;
};

export type NativeIncomingSharePayload = {
  title?: string;
  text?: string;
  url?: string;
  files?: NativeIncomingShareFile[];
};

export const getNativeAppVersion = (win?: any): string | null => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  const raw = String(target?.__TAZE_NATIVE_APP_VERSION__ || '').trim();
  return raw || null;
};

export const compareSemver = (a?: string | null, b?: string | null): number => {
  const parse = (value?: string | null) =>
    String(value || '')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .slice(0, 3)
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const lv = left[i] || 0;
    const rv = right[i] || 0;
    if (lv !== rv) return lv > rv ? 1 : -1;
  }
  return 0;
};

export const registerNativeIncomingShareHandler = (
  onReceive: (payload: NativeIncomingSharePayload) => void,
  win?: any,
): (() => void) => {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return () => undefined;

  const handler = (payload: NativeIncomingSharePayload) => {
    if (!payload || typeof payload !== 'object') return;
    target.__TAZE_PENDING_NATIVE_SHARE__ = null;
    onReceive(payload);
  };

  target.__TAZE_RECEIVE_NATIVE_SHARE__ = handler;
  if (target.__TAZE_PENDING_NATIVE_SHARE__) {
    handler(target.__TAZE_PENDING_NATIVE_SHARE__);
  }

  return () => {
    if (target.__TAZE_RECEIVE_NATIVE_SHARE__ === handler) {
      target.__TAZE_RECEIVE_NATIVE_SHARE__ = undefined;
    }
  };
};

