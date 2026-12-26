import { describe, expect, it, vi } from 'vitest';
import {
  compareSemver,
  getNativeAppVersion,
  getNativePlatform,
  isNativeCapacitorApp,
  registerNativeBackButton,
  registerNativeIncomingShareHandler,
  shareContentWithNativeFallback,
  syncNativeStatusBar,
} from './nativeBridge';

describe('nativeBridge', () => {
  it('safely detects web when Capacitor is absent', async () => {
    const fakeWin = {};
    expect(isNativeCapacitorApp(fakeWin)).toBe(false);
    expect(getNativePlatform(fakeWin)).toBe('web');
    await expect(syncNativeStatusBar(true, fakeWin)).resolves.toBeUndefined();
    const cleanup = registerNativeBackButton(() => true, fakeWin);
    expect(typeof cleanup).toBe('function');
    cleanup();
  });

  it('syncs dark/light status bar colors on native Android', async () => {
    const setStyle = vi.fn();
    const setBackgroundColor = vi.fn();
    const fakeWin = {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: { StatusBar: { setStyle, setBackgroundColor } },
      },
    };

    await syncNativeStatusBar(true, fakeWin);
    expect(setStyle).toHaveBeenCalledWith({ style: 'DARK' });
    expect(setBackgroundColor).toHaveBeenCalledWith({ color: '#141414' });

    await syncNativeStatusBar(false, fakeWin);
    expect(setStyle).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(setBackgroundColor).toHaveBeenCalledWith({ color: '#f3f7fb' });
  });

  it('routes Android back button to callback and exits only when unhandled', async () => {
    let listener: ((e: any) => void) | null = null;
    const exitApp = vi.fn();
    const remove = vi.fn();
    const fakeWin = {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          App: {
            addListener: (_event: string, cb: (e: any) => void) => {
              listener = cb;
              return { remove };
            },
            exitApp,
          },
        },
      },
    };

    const cleanup = registerNativeBackButton((canGoBack) => canGoBack, fakeWin);
    await Promise.resolve();
    listener?.({ canGoBack: true });
    expect(exitApp).not.toHaveBeenCalled();

    listener?.({ canGoBack: false });
    expect(exitApp).toHaveBeenCalledTimes(1);

    cleanup();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('uses Capacitor Share plugin on native and navigator.share on web', async () => {
    const nativeShare = vi.fn().mockResolvedValue({});
    const nativeWin = {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: { Share: { share: nativeShare } },
      },
    };
    await expect(shareContentWithNativeFallback({ title: 'فاکتور', url: 'https://app.tazesystem.ir/i/1' }, nativeWin)).resolves.toBe(true);
    expect(nativeShare).toHaveBeenCalledTimes(1);

    const webShare = vi.fn().mockResolvedValue(undefined);
    const webWin = { navigator: { share: webShare } };
    await expect(shareContentWithNativeFallback({ title: 'فاکتور', text: 'تست' }, webWin)).resolves.toBe(true);
    expect(webShare).toHaveBeenCalledTimes(1);
  });

  it('compares semver strings and reads native app version', () => {
    expect(compareSemver('4.47.1', '4.47.0')).toBe(1);
    expect(compareSemver('4.47.0', '4.47.0')).toBe(0);
    expect(compareSemver('4.46.9', '4.47.0')).toBe(-1);
    expect(getNativeAppVersion({ __TAZE_NATIVE_APP_VERSION__: '4.47.0' })).toBe('4.47.0');
    expect(getNativeAppVersion({})).toBeNull();
  });

  it('drains pending incoming native share payload and handles subsequent events', () => {
    const received: any[] = [];
    const fakeWin: any = {
      __TAZE_PENDING_NATIVE_SHARE__: { text: 'سلام از تلگرام', files: [] },
    };
    const cleanup = registerNativeIncomingShareHandler((p) => received.push(p), fakeWin);
    expect(received).toHaveLength(1);
    expect(received[0].text).toBe('سلام از تلگرام');
    expect(fakeWin.__TAZE_PENDING_NATIVE_SHARE__).toBeNull();

    fakeWin.__TAZE_RECEIVE_NATIVE_SHARE__({ title: 'عکس جدید', files: [] });
    expect(received).toHaveLength(2);
    expect(received[1].title).toBe('عکس جدید');

    cleanup();
    expect(fakeWin.__TAZE_RECEIVE_NATIVE_SHARE__).toBeUndefined();
  });
});
