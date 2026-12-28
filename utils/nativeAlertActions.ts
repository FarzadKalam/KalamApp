import { appFeedback } from './appFeedback';

export const nativeAlerts = () => typeof window !== 'undefined'
  ? (window as any).Capacitor?.Plugins?.TazeAlerts : null;

export async function requestCallAudio() {
  const plugin = nativeAlerts();
  if (!plugin) return;
  if (!(await plugin.microphone())?.granted) {
    throw new Error('برای تماس، اجازهٔ میکروفون را در تنظیمات اندروید، برنامه‌ها، تازه سیستم، مجوزها فعال کنید.');
  }
}

export function setNativeIncomingCall(call?: {callId:string;remoteDisplayName:string;remoteNumber:string} | null) {
  void nativeAlerts()?.ring({itemId:call?.callId || '',caller:call?.remoteDisplayName || call?.remoteNumber || 'تماس ورودی'})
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
