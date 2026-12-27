# سایت‌ساز اختصاصی سازمان و کارت ویزیت دیجیتال (فاز ۱ — v4.49.0)

این سند مرجع زندهٔ معماری، امنیت، قالب‌ها، موتور ضدتشابه (Design DNA) و نقشهٔ راه «سایت‌ساز» در **TazeSystem / KalamApp** است.

## ۱. خلاصهٔ معماری

سایت‌ساز بر پایهٔ همان جداول نسخه‌بندی‌شدهٔ `public.site_pages` و `public.site_page_versions` ساخته شده که پیش‌تر در فاز ۵۹۰ (صفحات ساده) و فاز ۶۵۴ (کارت ویزیت دیجیتال `/card/:token`) ایجاد شدند؛ بدون شکستن سازگاری با:

- کارت ویزیت دیجیتال دائمی (`/card/:token`)
- صفحات قدیمی منتشرشده (`/site/:orgSlug/:pageSlug`)
- پل ووکامرس / کلام‌شهر (`external-connectors` و `product_site_content`)

### جداول و RPCهای جدید (`database_v1_phase682_tenant_site_builder_v2.sql`)

- **`public.tenant_sites`**: یک رکورد برای هر سازمان شامل `site_slug`، `template_key`، `theme_config`، `header_config`، `footer_config`، `seo_defaults`، `store_config`، `is_published` و `published_snapshot` تغییرناپذیر.
- **گسترش `site_pages` و `site_page_versions`**: ستون‌های `page_type`، `is_in_nav`، `sort_order` و `seo_meta` (با سقف حجم ۱۶ کیلوبایت).
- **RPCهای مدیریتی (`authenticated`)**: `get_tenant_site_studio`، `save_tenant_site_config`، `apply_tenant_site_template`، `save_tenant_site_page_v2`، `delete_tenant_site_page` و `unpublish_tenant_site`.
- **RPCهای عمومی (`anon, authenticated`)**:
  - `get_published_tenant_site_bundle(p_org_slug, p_page_slug)`
  - `get_published_tenant_site_product(p_org_slug, p_product_slug)`

## ۲. امنیت و چندسازمانی بودن

- **جداسازی کامل پیش‌نویس و نسخهٔ زنده**: هر ذخیرهٔ پیش‌نویس یا اعمال قالب فقط `draft_version_id` را تغییر می‌دهد؛ مسیر عمومی فقط `published_snapshot` و `published_version_id` را برمی‌گرداند.
- **حداقل‌سازی دادهٔ عمومی محصول**: RPCهای عمومی هرگز `buy_price`، `production_cost` یا `stock` دقیق را برنمی‌گردانند (تنها `in_stock: boolean` و `sell_price` مشروط به `store_config.showPrices`).
- **اعتبارسنجی ضد XSS**: تمام پیوندها و تصاویر با `is_safe_tenant_site_url` و `is_safe_tenant_site_image_url` در دیتابیس و `validateSiteBlocks` در فرانت‌اند بررسی می‌شوند؛ پروتکل‌های `javascript:`، `http:`، `//`، `\` و کاراکترهای کنترلی رد می‌شوند.
- **مجوز نقش‌محور**: توابع `can_manage_tenant_site_pages` و `can_publish_tenant_site_pages` مستقیماً `org_roles.permissions->'__site_builder'` را می‌خوانند و به `software_role` ثابت قفل نمی‌شوند.
- **خواندن فقط (readonly)**: تریگرهای `enforce_tenant_sites_readonly` و `enforce_site_pages_readonly` از ویرایش سازمان‌های منقضی‌شده جلوگیری می‌کنند.

## ۳. موتور «هویت بصری یکتا» (Design DNA)

برای اینکه سایت‌های مشتریان شبیه هم نشوند، ظاهر هر سایت از ترکیب مستقل محورهای زیر در `utils/siteBuilderDesignDna.ts` ساخته می‌شود:

- ۱۰ پالت رنگ استاندارد (شامل حالت «همگام با برند سازمان») + انتخابگر رنگ اصلی و مکمل دلخواه
- حالت روشنایی: روشن، تیره، یا هماهنگ با دستگاه بازدیدکننده (`auto`)
- ۴ سبک هدر: کلاسیک یک‌خطی، وسط‌چین مجله‌ای، کپسولی شناور، مینیمال دوقسمتی
- ۵ ساختار هیرو: دوقسمتی مجله‌ای، تمام‌عرض تصویری، بنتو چندکارتی، وسط‌چین لوکس با قاب، متمرکز بر جست‌وجو
- ۵ سبک کارت محصول/معرفی: عمودی لوک‌بوک (۳:۴)، قاب‌دار ظریف، مشخصات‌محور، شیشه‌ای شناور، فروشگاهی فشرده
- ۴ هندسهٔ گوشه، ۵ بافت سطح، ۳ تراکم، ۵ بافت پس‌زمینه و ۴ شخصیت تایپوگرافی

تمام CSS رندرکننده با `@container tsb-site` در `components/siteBuilder/tenantSite.css` نوشته شده تا پیش‌نمایش موبایل/تبلت/دسکتاپ داخل استودیو با سایت واقعی هم‌رفتار باشد.

## ۴. ۶ قالب صنفی آماده (`utils/siteBuilderTemplates.ts`)

| کلید | نام قالب | صنف |
|---|---|---|
| `fashion` | نگار | پوشاک و بوتیک |
| `jewelry` | زرین | بدلیجات و زیورآلات |
| `real_estate` | بام | مشاوره املاک |
| `academy` | دانا | آموزشگاه و دوره‌ها |
| `beauty_salon` | آرامش | سالن زیبایی و کلینیک |
| `service_studio` | پیشه | خدمات حرفه‌ای و فروشگاه مدرن |

هر قالب دارای تصاویر برداری محلی SVG واکنش‌گرا به رنگ تم (`components/siteBuilder/TemplateArtwork.tsx`) است و از طریق «مدیریت فایل‌ها» (`FileManagerPickerModal`) با تصاویر واقعی سازمان جایگزین می‌شود.

## ۵. کلیدهای پلن و دسترسی

- **`site_builder`**: فعال روی «پایه»، «رشد»، «سازمانی» و «دموی کامل».
- **`site_store`**: فعال روی «رشد»، «سازمانی» و «دموی کامل».
- **`site_booking`**: فعال روی «رشد»، «سازمانی» و «دموی کامل».
- کلید مجوز نقش: `__site_builder` (مشاهده، ویرایش و فیلد `publish`).

## ۶. نقشهٔ راه فازهای بعدی

- **فاز ۲ (فروشگاه)**: سبد خرید، تسویه با OTP، اعمال کد تخفیف باشگاه مشتریان، رزرو موقت موجودی، ثبت فاکتور (`sale_source = website`) و اتصال به `payment-gateway`.
- **فاز ۳ (مدیریت ارسال)**: روش‌ها و مناطق ارسال، ماژول `shipments`، کد رهگیری، اتصال به `delivery_forms` و الگوهای فرآیند (`process_template_id`).
- **فاز ۴ (رزرو آنلاین)**: ویجت عمومی انتخاب خدمت/منبع/زمان روی `reservation_resources` و `reservations` همراه با پیش‌پرداخت.
- **فاز ۵ (دامنه و سئو سرور)**: زیردامنه و دامنهٔ اختصاصی (`custom_domain`)، متا و JSON-LD سمت سرور، sitemap اختصاصی هر سازمان.
- **فاز ۶ (رشد)**: آمار بازدید با retention دوره‌ای، تولید خودکار متن صفحات با AI و وبلاگ سازمانی.
