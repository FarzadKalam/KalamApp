import { describe, expect, it } from 'vitest';
import {
  buildCompactProductPayload,
  buildProductSiteContentSystemPrompt,
  parseBatchProductSuggestions,
  parseSingleProductSuggestion,
  toDbEncodedProductSlug,
} from './product-site-content-ai';

describe('product-site-content-ai helpers', () => {
  it('includes org SEO guidelines and forbids inventing prices in system prompt', () => {
    const prompt = buildProductSiteContentSystemPrompt({
      orgName: 'کلام‌شهر',
      toneGuidance: 'لحن حرفه‌ای و صمیمی',
      seoGuidelines: 'حداقل دو مزیت چاپ باکیفیت را ذکر کن.',
      batchMode: false,
      userInstruction: 'روی تحویل سریع هم تأکید کن.',
    });
    expect(prompt).toContain('ایجنت محتوا');
    expect(prompt).toContain('کلام‌شهر');
    expect(prompt).toContain('حداقل دو مزیت چاپ باکیفیت را ذکر کن.');
    expect(prompt).toContain('روی تحویل سریع هم تأکید کن.');
    expect(prompt).toContain('هرگز قیمت، تخفیف، گارانتی');
  });

  it('strips financial columns from compact product payload', () => {
    const labels = new Map<string, string>([['print_banner', 'چاپ بنر']]);
    const payload = buildCompactProductPayload(
      {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'چاپ بنر ایرانی',
        product_category: 'print_banner',
        main_unit: 'متر مربع',
        sell_price: 3000000,
        buy_price: 1500000,
        stock: 25,
      },
      null,
      labels,
      false,
    );
    expect(payload).toEqual({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'چاپ بنر ایرانی',
      category: 'چاپ بنر',
      main_unit: 'متر مربع',
    });
    expect((payload as any).sell_price).toBeUndefined();
    expect((payload as any).buy_price).toBeUndefined();
    expect((payload as any).stock).toBeUndefined();
  });

  it('parses and sanitizes single fenced JSON product suggestion', () => {
    const raw = '```json\n{"title":"چاپ بنر فوری","short_description":"معرفی کوتاه محصول","description":"<p>توضیحات کامل</p><script>alert(1)</script>","seo_title":"عنوان بسیار طولانی که باید دقیقاً در شصت کاراکتر محدود شود برای گوگل و سئو","seo_description":"متا دسکریپشن استاندارد","slug":"چاپ بنر فوری!","focus_keyword":"چاپ بنر"}\n```';
    const parsed = parseSingleProductSuggestion(raw, 'بنر');
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe('چاپ بنر فوری');
    expect(parsed?.description).toBe('<p>توضیحات کامل</p>');
    expect((parsed?.seo_title || '').length).toBeLessThanOrEqual(60);
    expect(parsed?.slug).toBe('چاپ-بنر-فوری');
  });

  it('parses batch suggestions mapped by UUID', () => {
    const id1 = '11111111-1111-1111-1111-111111111111';
    const id2 = '22222222-2222-2222-2222-222222222222';
    const map = new Map([
      [id1, { name: 'تراکت گلاسه' }],
      [id2, { name: 'کارت ویزیت لمینت' }],
    ]);
    const raw = JSON.stringify({
      items: [
        {
          id: id1,
          short_description: 'تراکت تبلیغاتی با چاپ افست',
          description: 'توضیح کامل تراکت',
          seo_title: 'چاپ تراکت گلاسه',
          seo_description: 'سفارش آنلاین تراکت گلاسه',
          slug: 'glossy-flyer',
          focus_keyword: 'چاپ تراکت',
        },
        {
          id: 'unknown-id',
          short_description: 'باید نادیده گرفته شود',
        },
      ],
    });
    const res = parseBatchProductSuggestions(raw, map);
    expect(res.size).toBe(1);
    expect(res.get(id1)?.seo_title).toBe('چاپ تراکت گلاسه');
    expect(res.get(id2)).toBeUndefined();
  });

  it('produces DB-valid lowercase percent-encoded slugs', () => {
    const encoded = toDbEncodedProductSlug('چاپ بنر فوری', 'بنر', 'ab12');
    expect(encoded).toMatch(/^([a-z0-9]|%[a-f0-9]{2})+(-([a-z0-9]|%[a-f0-9]{2})+)*$/);
    expect(encoded).toContain('-ab12');
  });
});
