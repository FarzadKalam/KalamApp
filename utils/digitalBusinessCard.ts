import { getPublicBaseUrl } from './recordShortLinks';
import { isSelfHostedDeployment } from './runtimeConfig';
import { isValidLatLng, type LocationLatLng } from './location';

export const BUSINESS_CARD_PATH = '/card/';

export const CARD_WIDGETS = {
  title: 'عنوان',
  subtitle: 'زیرعنوان',
  text: 'متن',
  social: 'شبکهٔ اجتماعی',
  link: 'پیوند',
  phone: 'شمارهٔ تماس',
  address: 'نشانی',
  location: 'موقعیت روی نقشه',
} as const;

export type CardWidgetType = keyof typeof CARD_WIDGETS;
export type CardWidget = {
  id: string;
  type: CardWidgetType;
  text: string;
  value?: string;
  network?: SocialNetwork;
  point?: LocationLatLng;
};

export type CardBrand = {
  name: string;
  logo_url?: string | null;
  palette_key?: string | null;
  theme?: Record<string, unknown> | null;
};

type NetworkDefinition = { label: string; color: string; base?: string; asset?: string };
export const CARD_NETWORKS = {
  instagram: { label: 'اینستاگرام', color: '#d62976', base: 'https://www.instagram.com/', asset: '/assets/ecosystem/instagram.svg' },
  telegram: { label: 'تلگرام', color: '#187da9', base: 'https://t.me/', asset: '/assets/bot-platforms/telegram.svg' },
  whatsapp: { label: 'واتس‌اپ', color: '#087e57', base: 'https://wa.me/', asset: '/assets/ecosystem/whatsapp.svg' },
  bale: { label: 'بله', color: '#008767', base: 'https://ble.ir/', asset: '/assets/bot-platforms/bale.svg' },
  eitaa: { label: 'ایتا', color: '#b94c05', base: 'https://eitaa.com/', asset: '/assets/bot-platforms/eitaa.png' },
  rubika: { label: 'روبیکا', color: '#762781', base: 'https://rubika.ir/', asset: '/assets/bot-platforms/rubika.svg' },
  aparat: { label: 'آپارات', color: '#cf1251', base: 'https://www.aparat.com/', asset: '/assets/bot-platforms/aparat.png' },
  splus: { label: 'سروش‌پلاس', color: '#086a81', asset: '/assets/bot-platforms/soroush-plus.png' },
  youtube: { label: 'یوتیوب', color: '#be1717', base: 'https://www.youtube.com/@' },
  linkedin: { label: 'لینکدین', color: '#0a66c2', base: 'https://www.linkedin.com/in/' },
  x: { label: 'ایکس', color: '#18181b', base: 'https://x.com/' },
  facebook: { label: 'فیسبوک', color: '#145cbe', base: 'https://www.facebook.com/' },
  tiktok: { label: 'تیک‌تاک', color: '#202024', base: 'https://www.tiktok.com/@' },
  threads: { label: 'تردز', color: '#282828', base: 'https://www.threads.com/@', asset: '/assets/bot-platforms/threads.png' },
  pinterest: { label: 'پینترست', color: '#b80c24', base: 'https://www.pinterest.com/' },
  github: { label: 'گیت‌هاب', color: '#24292f', base: 'https://github.com/' },
  discord: { label: 'دیسکورد', color: '#4655c5', base: 'https://discord.gg/' },
  twitch: { label: 'توییچ', color: '#7140bf', base: 'https://www.twitch.tv/' },
  other: { label: 'شبکهٔ دیگر', color: '#52525b' },
} satisfies Record<string, NetworkDefinition>;

export type SocialNetwork = keyof typeof CARD_NETWORKS;

export const isCardNetwork = (network: unknown): network is SocialNetwork =>
  typeof network === 'string' && Object.prototype.hasOwnProperty.call(CARD_NETWORKS, network);

export const getCardNetwork = (network: unknown): NetworkDefinition =>
  CARD_NETWORKS[isCardNetwork(network) ? network : 'other'];

export const buildBusinessCardUrl = (token: string) => {
  if (!/^[0-9a-f]{32}$/.test(token)) return '';
  const path = `${BUSINESS_CARD_PATH}${token}`;
  const origin = isSelfHostedDeployment() ? window.location.origin : getPublicBaseUrl('https://tazesystem.ir');
  return new URL(path, origin).href;
};

export const safeCardWebUrl = (value: string | undefined): string | null => {
  const text = value?.trim() || '';
  if (!/^https:\/\/[^/\s?#]/i.test(text) || /[\s\\\u0000-\u001f\u007f]/.test(text) || text.length > 2048) return null;
  try {
    const url = new URL(text);
    return url.hostname && !url.username && !url.password && url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
};

export const normalizeCardPhone = (value: string | undefined) => (value || '')
  .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[\s().-]/g, '');

export const getCardPhoneHref = (value: string | undefined) => {
  const phone = normalizeCardPhone(value);
  return /^\+?\d{3,18}$/.test(phone) ? `tel:${phone}` : null;
};

export const getCardSocialUrl = (network: unknown, value: string | undefined): string | null => {
  const text = value?.trim() || '';
  const url = safeCardWebUrl(text);
  if (url) return url;
  if (!isCardNetwork(network)) return null;
  const { base } = getCardNetwork(network);
  if (!base) return null;
  if (network === 'whatsapp') {
    const phone = normalizeCardPhone(text).replace(/^\+/, '');
    return /^[1-9]\d{6,14}$/.test(phone) ? `${base}${phone}` : null;
  }
  const handle = text.replace(/^@/, '');
  return /^[\w.-]{1,100}$/.test(handle) && handle !== '.' && handle !== '..' ? `${base}${handle}` : null;
};

export const getCardDirectionsUrl = ({ lat, lng }: LocationLatLng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;

export const serializeCardWidgets = (widgets: CardWidget[], publishing: boolean): CardWidget[] =>
  widgets.map((widget, index) => {
    const label = `ویجت ${(index + 1).toLocaleString('fa-IR')} (${CARD_WIDGETS[widget.type]})`;
    const text = widget.text.trim();
    if (widget.type === 'link') {
      const href = safeCardWebUrl(widget.value);
      if (publishing && (!href || !text)) throw new Error(`${label} به عنوان و پیوند HTTPS نیاز دارد.`);
      return { ...widget, text, value: href || widget.value?.trim() || '' };
    }
    if (widget.type === 'social') {
      const href = getCardSocialUrl(widget.network, widget.value);
      if (publishing && (!href || !isCardNetwork(widget.network) || (widget.network === 'other' && !text))) {
        throw new Error(`نام یا پیوند ${label} را بررسی کنید.`);
      }
      return { ...widget, text, value: href || widget.value?.trim() || '' };
    }
    if (widget.type === 'phone') {
      if (publishing && !getCardPhoneHref(widget.value)) throw new Error(`شمارهٔ ${label} معتبر نیست.`);
      return { ...widget, text, value: normalizeCardPhone(widget.value) };
    }
    if (publishing && widget.type === 'location' && (!widget.point || !isValidLatLng(widget.point.lat, widget.point.lng))) {
      throw new Error(`نقطهٔ ${label} را روی نقشه انتخاب کنید.`);
    }
    if (publishing && widget.type !== 'location' && !text) throw new Error(`متن ${label} را وارد کنید.`);
    return { ...widget, text };
  });
