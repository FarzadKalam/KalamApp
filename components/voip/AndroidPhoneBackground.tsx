import { useCallback, useEffect, useState } from 'react';
import Button from 'antd/es/button';
import Switch from 'antd/es/switch';
import { appFeedback } from '../../utils/appFeedback';
import { nativeAlerts } from '../../utils/nativeAlertActions';
import { enableNativeNotifications } from '../../utils/nativeNotifications';

type Mode = 'off' | 'standby' | 'audio';
type Status = { restricted:boolean; unrestricted:boolean; mode:Mode };

export function phoneMode(allowed:boolean, standby:boolean, registered:boolean, inCall:boolean):Mode {
  if (!allowed) return 'off';
  if (inCall) return 'audio';
  return standby && registered ? 'standby' : 'off';
}

type PhoneCallMeta = {
  caller?: string;
  startedAtMs?: number | null;
  extension?: string | null;
};

// The parent widget stays mounted even when the dial pad closes. Layout keys it
// by organization and account, so a different viewer gets a fresh preference.
export function usePhoneBackground(scope:string, registered:boolean, inCall:boolean, callMeta?: PhoneCallMeta) {
  const plugin = nativeAlerts();
  const supported = !!scope && typeof plugin?.phoneService === 'function';
  const key = 'taze:phone-standby:' + scope;
  const [enabled, setEnabled] = useState(() => {
    try { return supported && localStorage.getItem(key) === '1'; } catch { return false; }
  });
  const [failed,setFailed] = useState(false);
  const mode = phoneMode(supported,enabled,registered,inCall);
  const caller = callMeta?.caller || '';
  const startedAtMs = callMeta?.startedAtMs || 0;
  const extension = callMeta?.extension || '';
  useEffect(() => {
    if (!supported) return;
    return () => { void plugin.phoneService({mode:'off'}).catch(()=>undefined); };
  },[plugin,supported]);
  useEffect(() => {
    if (!supported || typeof window === 'undefined') return;
    const handleStopStandby = () => {
      try { localStorage.setItem(key, '0'); } catch { /* ignore */ }
      setEnabled(false);
    };
    window.addEventListener('taze:native-stop-standby', handleStopStandby);
    return () => window.removeEventListener('taze:native-stop-standby', handleStopStandby);
  }, [key, supported]);
  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    let check: ReturnType<typeof setTimeout>;
    const payload = mode === 'off'
      ? { mode }
      : mode === 'audio'
        ? (callMeta ? { mode, caller, startedAtMs } : { mode })
        : (callMeta && extension ? { mode, extension } : { mode });
    const sync = async () => {
      try {
        await plugin.phoneService(payload);
        if (disposed) return;
        clearTimeout(check);
        check = setTimeout(async () => {
          const status:Status|null = await plugin.backgroundStatus().catch(()=>null);
          if (!disposed) setFailed(mode !== 'off' && status?.mode !== mode);
        }, 1500);
      } catch {
        if (!disposed) setFailed(mode !== 'off');
      }
    };
    const resume = () => { if (!document.hidden) void sync(); };
    void sync();
    document.addEventListener('visibilitychange',resume);
    return () => { disposed = true; clearTimeout(check); document.removeEventListener('visibilitychange',resume); };
  },[plugin,supported,mode,caller,startedAtMs,extension,Boolean(callMeta)]);
  const toggle = async (next:boolean) => {
    try {
      if (next && await enableNativeNotifications() !== 'granted') {
        appFeedback.warning('برای آماده‌باش تلفن، مجوز اعلان‌های برنامه را فعال کنید.');
        return;
      }
      localStorage.setItem(key,next ? '1' : '0');
      setEnabled(next);
    } catch { appFeedback.error('تنظیم آماده‌باش تلفن ذخیره نشد.'); }
  };
  if (!supported) return null;
  return <div className="space-y-1 text-xs leading-5">
    <label className="flex items-center justify-between gap-2">
      آماده‌باش تلفن در پس‌زمینه
      <Switch checked={enabled} onChange={toggle} aria-label="آماده‌باش تلفن در پس‌زمینه" />
    </label>
    <p className="opacity-80">هنگام اتصال تلفن، اعلان تماس پایدار نمایش داده می‌شود و مصرف باتری ممکن است بیشتر شود.</p>
    {failed && <p role="alert" className="text-amber-700 dark:text-amber-300">اجرای پس‌زمینه فعال نشد. مجوز اعلان و محدودیت باتری را بررسی کنید.</p>}
    <AndroidBatterySettings />
  </div>;
}

export function AndroidBatterySettings() {
  const plugin = nativeAlerts();
  const [status,setStatus] = useState<Status>();
  const refresh = useCallback(() => {
    if (!document.hidden) void plugin?.backgroundStatus?.().then(setStatus).catch(()=>undefined);
  },[plugin]);
  useEffect(() => {
    if (!plugin?.backgroundStatus) return;
    refresh();
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('focus',refresh);
    return () => { document.removeEventListener('visibilitychange',refresh); window.removeEventListener('focus',refresh); };
  },[plugin,refresh]);
  if (!plugin?.batterySettings) return null;
  return <div className="space-y-1 text-[11px] leading-5">
    {status && <p>{status.restricted ? 'اندروید اجرای برنامه در پس‌زمینه را محدود کرده است.' :
      status.unrestricted ? 'برنامه از بهینه‌سازی باتری معاف است.' :
      'اگر تماس یا اعلان دیر می‌رسد، در بخش باتری برنامه اجرای پس‌زمینه را مجاز کنید.'}</p>}
    <Button size="small" block onClick={()=>void plugin.batterySettings().catch(()=>
      appFeedback.warning('از تنظیمات گوشی ← باتری (یا برنامه‌ها ← تازه سیستم ← مصرف باتری برنامه) گزینهٔ «نامحدود» را انتخاب کنید.'))}>
      تنظیمات باتری و اجرای پس‌زمینه
    </Button>
  </div>;
}
