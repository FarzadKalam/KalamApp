import { appFeedback } from './appFeedback';
import { isNativeCapacitorApp } from './nativeBridge';

type Attachment = { url?: string | null; name?: string | null; mimeType?: string | null };

export async function saveMessageAttachment(file: Attachment) {
  try {
    const url = new URL(file.url || '', location.href);
    if (!file.url || !['https:', 'blob:', 'data:', 'http:'].includes(url.protocol)) throw new Error();
    const name = (file.name || 'attachment').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'attachment';
    if (isNativeCapacitorApp()) {
      const plugin = (window as any).Capacitor?.Plugins?.TazeDownloads;
      if (!plugin?.save) {
        appFeedback.warning('برای ذخیرهٔ پیوست، اپ اندروید را از تنظیمات حساب به‌روز کنید.');
        return;
      }
      let base64: string | undefined;
      if (url.protocol === 'blob:' || url.protocol === 'data:') {
        const blob = await (await fetch(url)).blob();
        if (blob.size > 12 * 1024 * 1024) throw new Error();
        base64 = await new Promise<string>((resolve,reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else if (url.protocol !== 'https:') throw new Error();
      const result = await plugin.save({ name, mime: file.mimeType || 'application/octet-stream',
        ...(base64 ? {base64} : {url:url.href}) });
      if (result.saved) appFeedback.success('پیوست ذخیره شد.');
      return;
    }
    const response = await fetch(url);
    if (!response.ok || response.headers.get('content-type')?.startsWith('text/html')) throw new Error();
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(await response.blob());
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
  } catch {
    appFeedback.error('ذخیرهٔ پیوست انجام نشد. اتصال و فضای ذخیره‌سازی را بررسی کنید.');
  }
}
