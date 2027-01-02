import { appFeedback } from './appFeedback';

export const nativeAlerts = () => typeof window !== 'undefined'
  ? (window as any).Capacitor?.Plugins?.TazeAlerts : null;

export type NativeRouteEvent = { route: string; org?: string; viewer?: string };

const isSafeInternalRoute = (route: unknown): route is string =>
  typeof route === 'string' && /^\/(?![/\\])/.test(route.trim());

export async function consumeInitialNativeRoute(timeoutMs = 150): Promise<NativeRouteEvent | null> {
  const plugin = nativeAlerts();
  if (!plugin || typeof plugin.consumeRoute !== 'function') return null;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      Promise.resolve(plugin.consumeRoute()),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), Math.max(20, timeoutMs));
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (!result || !isSafeInternalRoute(result.route)) return null;
    return {
      route: String(result.route).trim(),
      org: result.org ? String(result.org).trim() : undefined,
      viewer: result.viewer ? String(result.viewer).trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function listenForNativeRouteAndPhoneEvents(
  onRoute: (event: NativeRouteEvent) => void,
  onPhoneAction: (action: 'open_voip' | 'hangup' | 'stop_standby') => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const win = window as any;
  const plugin = nativeAlerts();
  let disposed = false;
  const handles: Array<{ remove?: () => Promise<void> | void }> = [];

  let lastRoute = '';
  let lastAt = 0;
  const handleRoute = (raw: any) => {
    if (disposed || !raw || !isSafeInternalRoute(raw.route)) return;
    const fingerprint = JSON.stringify([raw.org, raw.viewer, raw.route]);
    const now = Date.now();
    if (lastRoute === fingerprint && now - lastAt < 600) return;
    lastRoute = fingerprint;
    lastAt = now;
    onRoute({
      route: String(raw.route).trim(),
      org: raw.org ? String(raw.org).trim() : undefined,
      viewer: raw.viewer ? String(raw.viewer).trim() : undefined,
    });
  };

  const handlePhone = (rawAction: unknown) => {
    if (disposed) return;
    if (rawAction === 'open_voip' || rawAction === 'hangup' || rawAction === 'stop_standby') {
      onPhoneAction(rawAction);
    }
  };

  const handleVoip = () => handlePhone('open_voip');
  const prevOpenRoute = win.__TAZE_OPEN_NATIVE_ROUTE__;
  const prevOpenVoip = win.__TAZE_OPEN_NATIVE_VOIP__;
  win.__TAZE_OPEN_NATIVE_ROUTE__ = handleRoute;
  win.__TAZE_OPEN_NATIVE_VOIP__ = handleVoip;

  // Consume any route stashed before mount (e.g. cross-org cold start warning).
  if (win.__TAZE_PENDING_NATIVE_ROUTE__) {
    const stashed = win.__TAZE_PENDING_NATIVE_ROUTE__;
    win.__TAZE_PENDING_NATIVE_ROUTE__ = null;
    handleRoute(stashed);
  }

  const track = (maybePromise: any) => {
    if (!maybePromise) return;
    Promise.resolve(maybePromise)
      .then((h) => {
        if (disposed) void h?.remove?.();
        else if (h) handles.push(h);
      })
      .catch(() => undefined);
  };

  if (plugin?.addListener) {
    track(plugin.addListener('openRoute', (event: any) => {
      handleRoute(event);
      void plugin.consumeRoute?.().catch(() => undefined);
    }));
    track(plugin.addListener('openVoip', () => {
      handlePhone('open_voip');
      void plugin.consumePhoneAction?.().catch(() => undefined);
    }));
    track(plugin.addListener('phoneAction', (event: any) => {
      handlePhone(event?.action);
      void plugin.consumePhoneAction?.().catch(() => undefined);
    }));
  }

  const drainPending = async () => {
    if (disposed || !plugin) return;
    try {
      if (typeof plugin.consumeRoute === 'function') {
        const routeRes = await plugin.consumeRoute();
        if (routeRes?.route) handleRoute(routeRes);
      }
      if (typeof plugin.consumePhoneAction === 'function') {
        for (let i = 0; i < 5 && !disposed; i += 1) {
          const phoneRes = await plugin.consumePhoneAction();
          if (!phoneRes?.action) break;
          handlePhone(phoneRes.action);
        }
      }
    } catch {
      // Ignore bridge errors on older APK versions.
    }
  };
  void drainPending();

  return () => {
    disposed = true;
    if (win.__TAZE_OPEN_NATIVE_ROUTE__ === handleRoute) {
      win.__TAZE_OPEN_NATIVE_ROUTE__ = prevOpenRoute;
    }
    if (win.__TAZE_OPEN_NATIVE_VOIP__ === handleVoip) {
      win.__TAZE_OPEN_NATIVE_VOIP__ = prevOpenVoip;
    }
    handles.forEach((h) => { void h?.remove?.(); });
  };
}

export async function requestCallAudio() {
  const plugin = nativeAlerts();
  if (!plugin) return;
  if (!(await plugin.microphone())?.granted) {
    throw new Error('برای تماس، اجازهٔ میکروفون را در تنظیمات اندروید، برنامه‌ها، تازه سیستم، مجوزها فعال کنید.');
  }
}

export async function setNativeCallSpeaker(enabled: boolean): Promise<boolean> {
  const plugin = nativeAlerts();
  if (!plugin || typeof plugin.setSpeaker !== 'function') return false;
  try {
    const res = await plugin.setSpeaker({ enabled });
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

export async function getNativeCallSpeaker(): Promise<boolean | null> {
  const plugin = nativeAlerts();
  if (!plugin || typeof plugin.getSpeaker !== 'function') return null;
  try {
    const res = await plugin.getSpeaker();
    return typeof res?.enabled === 'boolean' ? res.enabled : null;
  } catch {
    return null;
  }
}

export function setNativeIncomingCall(call?: {callId:string;remoteDisplayName:string;remoteNumber:string;avatarUrl?:string|null} | null) {
  void nativeAlerts()?.ring({
    itemId:call?.callId || '',
    caller:call?.remoteDisplayName || call?.remoteNumber || 'تماس ورودی',
    avatarUrl:call?.avatarUrl || '',
  })
    .catch(() => appFeedback.warning('نمایش اعلان تماس ممکن نشد. مجوز اعلان‌های اپ را بررسی کنید.'));
}

type Action = { action:string;org:string;viewer:string;itemId:string;text?:string;route?:string;tag:string };
export function listenForNativeActions(org:string,viewer:string,handle:(event:Action)=>Promise<void>) {
  const plugin=nativeAlerts();
  if (!plugin || !org || !viewer) return;
  let disposed=false, draining=false, again=false;
  const drain=async()=>{
    if (draining) { again=true; return; }
    draining=true;
    try {
      while (!disposed) {
        const event:Action=await plugin.take();
        if (disposed || !event?.action) break;
        try {
          if (event.tag==='taze_live_call') {
            const phone=await import('./voipStore');
            const active=phone.getVoipSnapshot().activeCall;
            if (!active || active.callId!==event.itemId || active.direction!=='incoming' || active.state!=='ringing') {
              appFeedback.info('تماس ورودی پایان یافته است.');
              continue;
            }
            phone.setVoipPanelOpen(true);
            if (event.action==='answer') await phone.answerWebPhoneCall();
            if (event.action==='decline') await phone.rejectOrHangupWebPhoneCall();
          } else if (event.org===org && event.viewer===viewer) {
            await handle(event);
            await plugin.dismiss({tag:event.tag});
          } else {
            appFeedback.info('ابتدا به حساب و سازمان دریافت‌کنندهٔ اعلان بروید.');
          }
        } catch {
          appFeedback.error('اقدام اعلان انجام نشد. لطفاً آن را داخل برنامه بررسی کنید.');
        }
      }
    } finally {
      draining=false;
      if (again && !disposed) {again=false;void drain();}
    }
  };
  const listener=plugin.addListener('pending',drain);
  void drain();
  return ()=>{disposed=true;void Promise.resolve(listener).then(h=>h?.remove());};
}
