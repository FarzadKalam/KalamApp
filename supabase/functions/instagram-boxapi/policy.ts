import { getInstagramDirectWindow } from './directWindow.ts';

export const INSTAGRAM_DIRECT_WINDOW_CLOSED_MESSAGE = 'مهلت پاسخ به این گفتگو پایان یافته است یا پیام ورودی معتبری ثبت نشده است. با پیام جدید مخاطب، امکان پاسخ دوباره باز می‌شود.';
// Meta HUMAN_AGENT is for a person resolving a customer inquiry. BoxAPI handles
// the provider tag. Never extend a workflow, comment reply or Studio dispatch.
export function assertDirectWindow(lastEligibleInbound: string | null, at = Date.now(), humanSupport = false) {
  const window = getInstagramDirectWindow(lastEligibleInbound, at);
  if (window.status === 'open' || (window.status === 'support' && humanSupport)) return;
  if (window.status === 'support') throw new Error('برای ارسال عادی مهلت پایان یافته است. تا ۷ روز فقط پاسخ دستی پشتیبانی به درخواست مخاطب مجاز است.');
  throw new Error(INSTAGRAM_DIRECT_WINDOW_CLOSED_MESSAGE);
}
export function validateInstagramOperation(operation: string, body: Record<string, any>) {
  if (!String(body.account_id || '').trim()) throw new Error('پیج مقصد مشخص نیست.');
  if (['send_message', 'private_reply'].includes(operation)) {
    const value = String(body.message || '').trim();
    if (!value || new TextEncoder().encode(value).length > 1000) throw new Error('متن دایرکت باید حداکثر ۱۰۰۰ بایت باشد؛ متن فارسی را کوتاه‌تر کنید.');
  }
  if (operation === 'send_generic_template' && (!Array.isArray(body.elements) || body.elements.length < 1 || body.elements.length > 10)) throw new Error('تعداد کارت‌های پیام باید بین یک تا ده باشد.');
  if (['send_attachment', 'send_image'].includes(operation)) {
    if(operation==='send_image') {
      if(!Array.isArray(body.images) || body.images.length<1 || body.images.length>10)throw new Error('تعداد تصاویر باید بین یک تا ده باشد.');
      for(const image of body.images) { const parsed=new URL(image.url);if(parsed.protocol!=='https:')throw new Error('نشانی تصویر باید امن باشد.'); }
      return;
    }
    if(!['audio','video','file'].includes(body.attachment_type))throw new Error('نوع پیوست معتبر نیست.');
    const raw = body.url || body.attachment_url || body.image_url;
    let parsed: URL;
    try { parsed = new URL(raw); } catch { throw new Error('نشانی فایل معتبر نیست.'); }
    if (parsed.protocol !== 'https:') throw new Error('نشانی فایل باید امن باشد.');
  }
}
export async function verifyBoxSignature(raw: string, headers: Headers, secret: string, at = Date.now()) {
  const stamp = headers.get('x-boxapi-timestamp') || '';
  const signature = headers.get('x-boxapi-signature') || '';
  if (!secret || !/^\d+$/.test(stamp) || Math.abs(at / 1000 - Number(stamp)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${stamp}.${raw}`)));
  const expected = 'sha256=' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  if (signature.length !== expected.length) return false;
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
export function safeOrganizationOrigin(host: string) {
  const value = String(host || '').trim();
  const parsed = new URL(value.includes('://') ? value : `https://${value}`);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('دامنهٔ سازمان معتبر نیست.');
  return parsed.origin;
}
