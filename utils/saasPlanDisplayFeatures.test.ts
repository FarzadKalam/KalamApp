import { describe, expect, it } from 'vitest';
import {
  buildNonRepeatingPlanCardFeatures,
  getPlanCardDisplayFeatures,
  normalizePlanFeatureBulletText,
  parseSaasPlanDisplayFeatures,
} from './saasPlanDisplayFeatures';

describe('parseSaasPlanDisplayFeatures', () => {
  it('keeps the configured text and featured order for both pricing views', () => {
    expect(parseSaasPlanDisplayFeatures([
      { text: 'همه امکانات پایه', featured: true },
      { text: 'اتصال به وردپرس', featured: false },
      '  خدمات افزوده  ',
      { text: '  ', featured: true },
    ])).toEqual([
      { text: 'همه امکانات پایه', featured: true },
      { text: 'اتصال به وردپرس', featured: false },
      { text: 'خدمات افزوده', featured: true },
    ]);
  });
});

describe('normalizePlanFeatureBulletText', () => {
  it('normalizes Arabic letters, ZWNJ, punctuation, and extra spaces', () => {
    expect(normalizePlanFeatureBulletText('  چت  داخلي،‌ گروه‌كاری! '))
      .toBe('چت داخلی گروه کاری');
  });
});

describe('buildNonRepeatingPlanCardFeatures', () => {
  it('removes features repeated from ancestor CRM plans while keeping inheritance headers', () => {
    const plans = [
      {
        code: 'cloud_starter',
        display_features: [
          { text: 'مشتریان، سرنخ‌ها و بازاریابی', featured: true },
          { text: 'چت داخلی و چارت سازمانی', featured: true },
        ],
      },
      {
        code: 'cloud_growth',
        display_features: [
          { text: 'همه امکانات پلن پایه، به‌علاوه:', featured: true },
          { text: 'مشتریان، سرنخ‌ها و بازاریابی', featured: true },
          { text: 'چت داخلي و چارت سازمانی', featured: false },
          { text: 'اپلیکیشن موبایل اندروید', featured: true },
        ],
      },
      {
        code: 'cloud_enterprise',
        display_features: [
          { text: 'همه امکانات پلن رشد، به‌علاوه:', featured: true },
          { text: 'مشتریان، سرنخ‌ها و بازاریابی', featured: true },
          { text: 'اپلیکیشن موبایل اندروید', featured: true },
          { text: 'سایت‌ساز اختصاصی، فروشگاه و رزرو آنلاین', featured: true },
        ],
      },
    ];

    const map = buildNonRepeatingPlanCardFeatures(plans);
    expect(getPlanCardDisplayFeatures(plans[0], map).map((item) => item.text)).toEqual([
      'مشتریان، سرنخ‌ها و بازاریابی',
      'چت داخلی و چارت سازمانی',
    ]);
    expect(getPlanCardDisplayFeatures(plans[1], map).map((item) => item.text)).toEqual([
      'همه امکانات پلن پایه، به‌علاوه:',
      'اپلیکیشن موبایل اندروید',
    ]);
    expect(getPlanCardDisplayFeatures(plans[2], map).map((item) => item.text)).toEqual([
      'همه امکانات پلن رشد، به‌علاوه:',
      'سایت‌ساز اختصاصی، فروشگاه و رزرو آنلاین',
    ]);
  });

  it('removes features repeated from basic messaging plan in pro messaging plan without touching CRM ladder', () => {
    const plans = [
      {
        code: 'cloud_starter',
        display_features: [{ text: 'چت داخلی', featured: true }],
      },
      {
        code: 'cloud_messaging_basic',
        display_features: [
          { text: 'چت داخلی', featured: true },
          { text: 'دفترچه مخاطبین مشتریان', featured: true },
        ],
      },
      {
        code: 'cloud_messaging_pro',
        display_features: [
          { text: 'همه امکانات پیام‌رسان سازمانی پایه، به‌علاوه:', featured: true },
          { text: 'دفترچه مخاطبین مشتریان', featured: true },
          { text: 'تلفن اینترنتی تحت وب (VoIP)', featured: true },
        ],
      },
    ];

    const map = buildNonRepeatingPlanCardFeatures(plans);
    expect(getPlanCardDisplayFeatures(plans[1], map).map((item) => item.text)).toEqual([
      'چت داخلی',
      'دفترچه مخاطبین مشتریان',
    ]);
    expect(getPlanCardDisplayFeatures(plans[2], map).map((item) => item.text)).toEqual([
      'همه امکانات پیام‌رسان سازمانی پایه، به‌علاوه:',
      'تلفن اینترنتی تحت وب (VoIP)',
    ]);
  });
});
