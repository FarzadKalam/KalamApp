export type ProductSiteContentSuggestion = {
  title?: string;
  short_description: string;
  description: string;
  seo_title: string;
  seo_description: string;
  slug: string;
  focus_keyword: string;
  site_image_alt?: string;
};

export type CompactProductForAi = {
  id: string;
  name: string;
  category?: string;
  subgroup?: string;
  product_type?: string;
  main_unit?: string;
  delivery_time?: string;
  existing?: {
    title?: string;
    short_description?: string;
    description?: string;
    seo_title?: string;
    seo_description?: string;
    slug?: string;
    focus_keyword?: string;
  };
};

export type BulkContentMode = 'fill_missing' | 'rewrite_all' | 'edit_with_instruction';

const trim = (value: unknown): string => String(value ?? '').trim();

const stripUnsafe = (value: unknown, maxLen: number): string => {
  return String(value ?? '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?(script|iframe|style)[^>]*>/gi, '')
    .replace(/^```[\s\S]*?\n/, '')
    .replace(/\n```$/g, '')
    .trim()
    .slice(0, maxLen);
};

export const normalizeSafeProductSlug = (rawSlug: unknown, fallbackName: string): string => {
  const candidate = trim(rawSlug) || trim(fallbackName);
  const cleaned = candidate
    .replace(/[\u200c]+/g, '\u200c')
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-zA-Z0-9\u0600-\u06FF\u200c-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 90);
  return cleaned || 'product';
};

export const toDbEncodedProductSlug = (rawSlug: unknown, fallbackName: string, suffix = ''): string => {
  const cleanSuffix = suffix ? `-${trim(suffix).replace(/[^a-z0-9]/gi, '').toLowerCase()}` : '';
  const clean = normalizeSafeProductSlug(rawSlug, fallbackName);
  const decoded = (clean + cleanSuffix).replace(/-+/g, '-').replace(/^-|-$/g, '');
  const encoded = encodeURIComponent(decoded).toLowerCase();
  if (/^([a-z0-9]|%[a-f0-9]{2})+(-([a-z0-9]|%[a-f0-9]{2})+)*$/.test(encoded)) {
    return encoded;
  }
  return cleanSuffix ? `product${cleanSuffix}` : 'product';
};

export const sanitizeSuggestion = (
  raw: Record<string, unknown>,
  fallbackName: string,
): ProductSiteContentSuggestion => {
  const name = trim(fallbackName) || 'محصول';
  const title = stripUnsafe(raw.title, 120);
  const focusKeyword = stripUnsafe(raw.focus_keyword || name, 80) || name.slice(0, 80);
  const seoTitle = stripUnsafe(raw.seo_title || name, 60) || name.slice(0, 60);
  const shortDesc = stripUnsafe(raw.short_description, 380);
  const description = stripUnsafe(raw.description, 3200);
  const seoDesc = stripUnsafe(raw.seo_description || shortDesc, 160);
  const slug = normalizeSafeProductSlug(raw.slug, name);
  const alt = stripUnsafe(raw.site_image_alt || title || name, 120);

  return {
    ...(title ? { title } : {}),
    short_description: shortDesc,
    description,
    seo_title: seoTitle,
    seo_description: seoDesc,
    slug,
    focus_keyword: focusKeyword,
    ...(alt ? { site_image_alt: alt } : {}),
  };
};

export const buildCompactProductPayload = (
  product: Record<string, any>,
  existingContent: Record<string, any> | null,
  labelMap: Map<string, string>,
  includeExisting: boolean,
): CompactProductForAi => {
  const cat = trim(product.product_category || product.category);
  const sub = trim(product.service_subgroup || product.goods_subgroup);
  const catLabel = labelMap.get(cat) || cat;
  const subLabel = labelMap.get(sub) || sub;

  const out: CompactProductForAi = {
    id: trim(product.id),
    name: trim(product.name),
    ...(catLabel ? { category: catLabel } : {}),
    ...(subLabel ? { subgroup: subLabel } : {}),
    ...(trim(product.product_type) ? { product_type: trim(product.product_type) } : {}),
    ...(trim(product.main_unit) ? { main_unit: trim(product.main_unit) } : {}),
    ...(trim(product.delivery_time) ? { delivery_time: trim(product.delivery_time) } : {}),
  };

  if (includeExisting && existingContent) {
    const existing: NonNullable<CompactProductForAi['existing']> = {};
    if (trim(existingContent.title)) existing.title = trim(existingContent.title).slice(0, 120);
    if (trim(existingContent.short_description)) existing.short_description = trim(existingContent.short_description).slice(0, 220);
    if (trim(existingContent.description)) existing.description = trim(existingContent.description).slice(0, 600);
    if (trim(existingContent.seo_title)) existing.seo_title = trim(existingContent.seo_title).slice(0, 80);
    if (trim(existingContent.seo_description)) existing.seo_description = trim(existingContent.seo_description).slice(0, 180);
    if (trim(existingContent.slug)) existing.slug = trim(existingContent.slug).slice(0, 100);
    if (trim(existingContent.focus_keyword)) existing.focus_keyword = trim(existingContent.focus_keyword).slice(0, 80);
    if (Object.keys(existing).length) out.existing = existing;
  }

  return out;
};

export const buildProductSiteContentSystemPrompt = (params: {
  orgName: string;
  toneGuidance: string;
  customInstructions?: string;
  persona?: string;
  seoGuidelines?: string;
  batchMode: boolean;
  userInstruction?: string;
  mode?: BulkContentMode;
}): string => {
  const stableHeader = [
    `شما «ایجنت محتوا» برای سازمان «${trim(params.orgName) || 'فروشگاه'}» هستید.`,
    `وظیفهٔ شما نوشتن محتوای فروشگاهی و سئوی فارسی استاندارد، کاربردی و حرفه‌ای برای محصولات سایت است.`,
    params.toneGuidance,
    params.persona ? `شخصیت و لحن برند: ${trim(params.persona).slice(0, 1000)}` : '',
    params.customInstructions ? `دستورالعمل‌های عمومی سازمان:\n${trim(params.customInstructions).slice(0, 1500)}` : '',
    params.seoGuidelines ? `قوانین اختصاصی محتوا و سئوی محصولات سایت:\n${trim(params.seoGuidelines).slice(0, 2000)}` : '',
    `قوانین اجباری:
1. فارسی روان و املای استاندارد با رعایت نیم‌فاصله (مثلاً «می‌شود»، «اینترنتی»، «باکیفیت») بنویس.
2. هرگز قیمت، تخفیف، گارانتی، استاندارد یا ویژگی فنی غیرمستند که در داده‌های محصول نیست اختراع نکن.
3. از هرگونه فیلد مالی صرف‌نظر کن؛ فقط بر کاربرد، مزایا، راهنمای سفارش و نکات مرتبط با نوع و واحد کالا تمرکز کن.
4. فیلدها:
   - title: عنوان نمایشی تمیز و جذاب محصول در سایت (حداکثر ۸۵ کاراکتر)
   - short_description: معرفی کوتاه ۲ تا ۳ جمله‌ای برای بالای صفحه محصول (حداکثر ۲۵۰ کاراکتر)
   - description: توضیحات کامل ساختارمند و خوانا (۱۵۰ تا ۲۵۰ کلمه با پاراگراف کوتاه و بولت کاربرد/مزایا)
   - focus_keyword: عبارت کلیدی اصلی فارسی (۲ تا ۴ کلمه)
   - seo_title: عنوان سئو حاوی عبارت کلیدی (حداکثر ۶۰ کاراکتر)
   - seo_description: توضیح متای ترغیب‌کننده (۱۲۰ تا ۱۵۵ کاراکتر)
   - slug: نامک کوتاه و تمیز با خط تیره (بدون فاصله یا کاراکتر اضافی)
   - site_image_alt: متن جایگزین تصویر توصیفی و سئوپسند (حداکثر ۱۰۰ کاراکتر)`,
  ].filter(Boolean).join('\n\n');

  const modeNote = params.mode === 'edit_with_instruction'
    ? 'حالت اجرا: محتوای موجود (`existing`) را بر اساس دستور کاربر اصلاح و بهینه‌سازی کن.'
    : params.mode === 'fill_missing'
      ? 'حالت اجرا: بخش‌های خالی یا ضعیف را با حفظ هویت موجود محصول تکمیل کن.'
      : 'حالت اجرا: محتوای کامل و سئوشده برای تمام فیلدها تولید کن.';

  const formatInstruction = params.batchMode
    ? `فقط و فقط یک JSON معتبر با ساختار زیر برگردان (هیچ متن اضافه خارج از JSON ننویس):
{"items":[{"id":"UUID_محصول","title":"...","short_description":"...","description":"...","focus_keyword":"...","seo_title":"...","seo_description":"...","slug":"...","site_image_alt":"..."}]}`
    : `فقط و فقط یک JSON معتبر با ساختار زیر برگردان (هیچ متن اضافه خارج از JSON ننویس):
{"title":"...","short_description":"...","description":"...","focus_keyword":"...","seo_title":"...","seo_description":"...","slug":"...","site_image_alt":"..."}`;

  return [
    stableHeader,
    modeNote,
    params.userInstruction ? `دستور مشخص کاربر برای این درخواست: ${trim(params.userInstruction).slice(0, 600)}` : '',
    formatInstruction,
  ].filter(Boolean).join('\n\n');
};

const extractJsonObject = (rawText: string): any => {
  const cleaned = trim(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
};

export const parseSingleProductSuggestion = (
  rawText: string,
  fallbackName: string,
): ProductSiteContentSuggestion | null => {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = Array.isArray(parsed.items) && parsed.items[0] && typeof parsed.items[0] === 'object'
    ? (parsed.items[0] as Record<string, unknown>)
    : (parsed as Record<string, unknown>);
  if (!trim(candidate.short_description) && !trim(candidate.description) && !trim(candidate.seo_title)) {
    return null;
  }
  return sanitizeSuggestion(candidate, fallbackName);
};

export const parseBatchProductSuggestions = (
  rawText: string,
  productsById: Map<string, { name: string }>,
): Map<string, ProductSiteContentSuggestion> => {
  const result = new Map<string, ProductSiteContentSuggestion>();
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') return result;
  const list = Array.isArray(parsed.items)
    ? parsed.items
    : (Array.isArray(parsed) ? parsed : []);

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const id = trim(rec.id);
    if (!id || !productsById.has(id)) continue;
    const prod = productsById.get(id)!;
    if (!trim(rec.short_description) && !trim(rec.description) && !trim(rec.seo_title)) continue;
    result.set(id, sanitizeSuggestion(rec, prod.name));
  }
  return result;
};
