import { getPublicBaseUrl } from './recordShortLinks';
import { isSelfHostedDeployment } from './runtimeConfig';
import type { SiteSectionBlockType, TenantSiteBlock } from './siteBuilderTypes';

export type SiteBlock = { type: 'heading' | 'paragraph' | 'button'; text: string; href?: string; level?: number };

const SECTION_BLOCK_TYPES: SiteSectionBlockType[] = [
  'hero',
  'product_grid',
  'categories',
  'services_menu',
  'showcase_cards',
  'features',
  'gallery',
  'stats',
  'testimonials',
  'faq',
  'cta_banner',
  'contact_map',
  'rich_text',
];

const URL_KEYS = new Set(['href', 'ctaHref', 'secondaryCtaHref', 'buttonHref', 'link', 'url']);
const IMAGE_KEYS = new Set(['imageUrl', 'secondaryImageUrl', 'backgroundImageUrl', 'coverUrl', 'avatarUrl', 'logoUrl', 'ogImageUrl']);

export const isSafeSiteHref = (value: unknown, allowContact = false): boolean => {
  if (typeof value !== 'string') return false;
  const href = value.trim();
  if (!href) return true;
  if (href.length > 2048 || /[\\\u0000-\u001f\u007f]/.test(href)) return false;
  if (/^https:\/\/[^\s]+$/i.test(href)) return true;
  if (href.startsWith('/') && !href.startsWith('//') && !/\s/.test(href)) return true;
  if (allowContact) {
    if (/^#[a-zA-Z0-9_-]{1,80}$/.test(href)) return true;
    if (/^tel:\+?\d{3,18}$/i.test(href)) return true;
    if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(href)) return true;
  }
  return false;
};

export const isSafeSiteImageUrl = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (!url) return true;
  if (/^artwork:[a-z0-9][a-z0-9-]{1,63}$/.test(url)) return true;
  return isSafeSiteHref(url, false);
};

const validateJsonUrls = (value: unknown, depth = 0): string | null => {
  if (value === null || value === undefined) return null;
  if (depth > 6) return 'ساختار بخش بیش از حد تودرتو است.';
  if (Array.isArray(value)) {
    if (value.length > 100) return 'تعداد آیتم‌های یک بخش بیش از حد مجاز است.';
    for (const item of value) {
      const err = validateJsonUrls(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (typeof val === 'string') {
        if (URL_KEYS.has(key) && !isSafeSiteHref(val, true)) {
          return 'نشانی پیوند باید HTTPS یا مسیر نسبی امن باشد.';
        }
        if (IMAGE_KEYS.has(key) && !isSafeSiteImageUrl(val)) {
          return 'نشانی تصویر باید HTTPS یا مسیر امن باشد.';
        }
      } else if (val && typeof val === 'object') {
        const err = validateJsonUrls(val, depth + 1);
        if (err) return err;
      }
    }
  }
  return null;
};

export const validateSiteBlocks = (value: unknown): string | null => {
  if (!Array.isArray(value)) return 'بلوک‌ها باید آرایه باشند.';
  if (value.length > 100) return 'حداکثر ۱۰۰ بلوک مجاز است.';
  for (const block of value) {
    if (!block || typeof block !== 'object') return 'هر بلوک باید type و text معتبر داشته باشد.';
    const rec = block as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? rec.type : '';
    if (['heading', 'paragraph', 'button'].includes(type)) {
      if (typeof rec.text !== 'string') return 'هر بلوک باید type و text معتبر داشته باشد.';
      if (rec.text.length > 10000) return 'متن هر بلوک حداکثر ۱۰٬۰۰۰ نویسه است.';
      if (
        type === 'heading'
        && rec.level !== undefined
        && (!Number.isInteger(Number(rec.level)) || Number(rec.level) < 1 || Number(rec.level) > 4)
      ) {
        return 'سطح تیتر باید بین ۱ و ۴ باشد.';
      }
      if (type === 'button') {
        const href = typeof rec.href === 'string' ? rec.href.trim() : '';
        if (!href || !isSafeSiteHref(href, false)) {
          return 'نشانی پیوند باید HTTPS یا مسیر نسبی امن باشد.';
        }
      }
    } else if (SECTION_BLOCK_TYPES.includes(type as SiteSectionBlockType)) {
      if (typeof rec.id !== 'string' || !rec.id.trim() || rec.id.trim().length > 64) {
        return 'هر بخش باید شناسهٔ معتبر داشته باشد.';
      }
      if (!rec.data || typeof rec.data !== 'object' || Array.isArray(rec.data)) {
        return 'داده‌های یکی از بخش‌ها معتبر نیست.';
      }
      const urlErr = validateJsonUrls(rec.data, 0);
      if (urlErr) return urlErr;
    } else {
      return 'هر بلوک باید type و text معتبر داشته باشد.';
    }
  }
  return null;
};

export const isSectionBlock = (block: TenantSiteBlock): block is Exclude<TenantSiteBlock, SiteBlock> =>
  SECTION_BLOCK_TYPES.includes(block.type as SiteSectionBlockType);

export const renderSiteBlocks = (value: unknown) => {
  if (validateSiteBlocks(value)) return <div />;
  const blocks = value as TenantSiteBlock[];
  return (
    <div>
      {blocks.map((block, i) => {
        if (isSectionBlock(block)) {
          const title = typeof (block.data as { title?: unknown }).title === 'string'
            ? (block.data as { title?: string }).title
            : block.type;
          return <section key={block.id || i}><h2>{title}</h2></section>;
        }
        if (block.type === 'heading') {
          const Tag = `h${Math.min(4, Math.max(1, Number(block.level) || 2))}` as keyof JSX.IntrinsicElements;
          return <Tag key={i}>{block.text}</Tag>;
        }
        if (block.type === 'button') return <p key={i}><a href={block.href || '#'}>{block.text}</a></p>;
        return <p key={i}>{block.text}</p>;
      })}
    </div>
  );
};

export const isPublicPageVisible = (
  page: { orgSlug: string; pageSlug: string; publishedBlocks?: unknown } | null,
  orgSlug: string,
  pageSlug: string,
) => Boolean(
  page
  && page.orgSlug.toLowerCase() === orgSlug.toLowerCase()
  && page.pageSlug === pageSlug
  && validateSiteBlocks(page.publishedBlocks) === null,
);

const getSiteOrigin = () => {
  if (typeof window !== 'undefined' && isSelfHostedDeployment()) return window.location.origin;
  return getPublicBaseUrl('https://tazesystem.ir');
};

export const buildTenantSitePath = (orgSlug: string, pageSlug?: string | null) => {
  const cleanOrg = encodeURIComponent(String(orgSlug || '').trim());
  if (!cleanOrg) return '';
  const cleanPage = String(pageSlug || '').trim();
  return cleanPage && cleanPage !== 'home' ? `/site/${cleanOrg}/${encodeURIComponent(cleanPage)}` : `/site/${cleanOrg}`;
};

export const buildTenantSiteUrl = (orgSlug: string, pageSlug?: string | null) => {
  const path = buildTenantSitePath(orgSlug, pageSlug);
  if (!path) return '';
  return new URL(path, getSiteOrigin()).href;
};

export const buildTenantProductPath = (orgSlug: string, productSlug: string) => {
  const cleanOrg = encodeURIComponent(String(orgSlug || '').trim());
  const cleanProd = encodeURIComponent(String(productSlug || '').trim());
  if (!cleanOrg || !cleanProd) return '';
  return `/site/${cleanOrg}/p/${cleanProd}`;
};

export const formatSitePrice = (price: number | null | undefined, currencyLabel = 'تومان') => {
  if (price === null || price === undefined || !Number.isFinite(Number(price)) || Number(price) <= 0) {
    return 'استعلام قیمت';
  }
  return `${Math.round(Number(price)).toLocaleString('fa-IR')} ${currencyLabel}`;
};
