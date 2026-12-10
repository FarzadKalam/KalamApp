import { iranMobileAuth, phoneDigits } from './phone-number.ts';

/** Normalizes a phone number or WhatsApp JID into a WAHA-compatible chat ID. */
export const normalizeWhatsAppChatId = (value: unknown): string => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const direct = raw.replace(/@s\.whatsapp\.net$/i, '@c.us');
  if (/^[0-9]{5,30}@(c\.us|lid)$/i.test(direct)) {
    return direct.toLowerCase();
  }
  const irMobile = iranMobileAuth(raw);
  if (irMobile) return `${irMobile}@c.us`;
  const ascii = raw
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\s().\-\u200c-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (/^(?:\+|00)[1-9]\d{7,14}$/.test(ascii)) {
    const digits = phoneDigits(ascii).replace(/^00/, '');
    return /^[1-9]\d{7,14}$/.test(digits) ? `${digits}@c.us` : '';
  }
  if (/^[1-9]\d{9,14}$/.test(ascii)) {
    return `${ascii}@c.us`;
  }
  return '';
};
