# پکیج‌های پیام‌رسان سازمانی و اصلاح ردیف اطلاع‌رسانی اعتبار اول دوره (`v4.56.0`)

**تاریخ به‌روزرسانی:** `2026-12-29`

## ۱. اصلاح `opening_credit` در آمار مالی و گردش حساب
- **علت خطای قبلی:** ردیف‌های «پرداخت از اعتبار اول دوره» (`opening_credit`) روی فاکتور فروش صرفاً تخصیص بخشی از مانده بستانکاری اول دوره برای تسویه همان فاکتور هستند، اما پیش‌تر هم وارد `cash_bank_operations` می‌شدند و هم در گردش حساب به‌عنوان بستانکار جدید دوباره‌شماری می‌شدند. همچنین `opening_credit` در `FINANCIAL_PAYMENT_TYPE_LABELS_FA` تعریف نشده بود و برچسب «روش پرداخت تعریف‌نشده» نمایش داده می‌شد.
- **راه‌حل پیاده‌سازی‌شده (حالت اطلاع‌رسانی بدون اثر مجدد):**
  - `FINANCIAL_PAYMENT_TYPE_LABELS_FA` از `SALES_INVOICE_PAYMENT_TYPE_OPTIONS` ساخته می‌شود تا `opening_credit` با عنوان فارسی «پرداخت از اعتبار اول دوره» نمایش یابد.
  - `CASH_BANK_PAYMENT_TYPE_OPTIONS` دست‌نخورده می‌ماند تا عملیات دستی نقد و بانک این گزینه را عرضه نکند.
  - تابع `isNonTreasuryPaymentType()` در `utils/operationalCashBankSources.ts` مانع ثبت `opening_credit` در `cash_bank_operations` (در `invoicePaymentOperationSync.ts`، `cashBankBackfill.ts` و `cashBankFallbackRows.ts`) می‌شود و ردیف‌های قدیمی را لغو می‌کند.
  - در مایگریشن `database_v1_phase692_opening_credit_ledger_and_messaging_plans.sql`:
    - ردیف‌های قدیمی `opening_credit` در `cash_bank_operations` لغو می‌شوند.
    - `public._get_operational_financial_history()` ردیف‌های `opening_credit` را از `cash_bank_operations` و `legacy_payment` حذف کرده و یک ردیف اطلاع‌رسانی با `row_type = 'opening_credit'`، `debit = 0`، `credit = 0` و `opening_credit_amount = مبلغ` اضافه می‌کند.
    - `public._operational_account_turnovers_rows()` نیز `opening_credit` را از جمع‌های بدهکار/بستانکار مستثنا می‌کند.
    - آمار مالی کش‌شده مشتریان دارای فاکتور `opening_credit` مجدداً همگام‌سازی می‌شود.
  - در جدول `OperationalFinancialOverviewPanel.tsx` برچسب `اطلاع‌رسانی: مبلغ (بدون اثر مجدد روی مانده)` کنار منبع نمایش داده می‌شود و در `RelatedRecordsPanel.tsx` نیز از رنگ و مبلغ اختصاصی استفاده می‌شود.

## ۲. پکیج‌های پیام‌رسان سازمانی (مدل ۲ — شامل ۱ پیج اینستاگرام فعال)
| پلن | کد | ماهانه (به‌ازای هر کاربر) | سالانه | فضا | سهمیه‌های پایه |
|---|---|---:|---:|---:|---|
| پیام‌رسان سازمانی پایه | `cloud_messaging_basic` | `590,000` تومان | `5,900,000` تومان | `5GB` | `1` پیج اینستاگرام، `2` بات |
| پیام‌رسان سازمانی پیشرفته | `cloud_messaging_pro` | `850,000` تومان | `8,500,000` تومان | `15GB` | `1` پیج اینستاگرام، `5` بات، `5` گردش‌کار فعال، `3` زمان‌بندی خودکار، `3` وب‌هوک |

- **پایه:** چت داخلی، چارت سازمانی، دفترچه مشتریان (`customers`)، واتساپ، اینستاگرام، تلگرام، بله، روبیکا، ایمیل سازمانی، پیامک (`campaign_sms` و `sms_credit_topup`) و اپ اندروید.
- **پیشرفته:** تمام امکانات پایه + تلفن اینترنتی (`voip_webphone` و `voip_call_reports`)، سرنخ‌های بازاریابی (`marketing_leads`)، فعالیت‌ها (`tasks`)، کارمندان (`employees`)، تامین‌کنندگان (`suppliers`)، کمپین‌های تبلیغاتی چندکاناله، اتوماسیون/وب‌هوک و هوش مصنوعی (`ai_chat`، `ai_knowledge`، `ai_staff_bot`، `ai_agent:customer_response`، `ai_agent:instagrammer`).
- هدیه اعتبار اولیه در `grant_saas_consumption_welcome_credit`: پایه `100,000` تومان پیامک؛ پیشرفته `150,000` تومان هوش مصنوعی + `150,000` تومان پیامک.

## ۳. تکمیل سهمیه‌ها و افزودنی‌های صفحه تنظیمات حساب
- در `public.saas_account_overview_payload()` شمارنده‌های واقعی و سقف `active_workflows`، `bot_connections` و `webhooks` اضافه شدند.
- در `pages/Settings/AccountStatusTab.tsx` کارت تکراری «سهمیهٔ پیامک» با کارت **«سهمیه اتوماسیون و اتصالات»** جایگزین شد.
- اقلام جاافتاده کاتالوگ فروشگاه (`saas_catalog_items`) با `on conflict (code) do nothing` اضافه شدند تا قیمت‌های ویرایش‌شده توسط مدیر هرگز بازنویسی نشوند.

## ۴. جدول مقایسه کامل تعرفه‌ها، کارت‌های بدون تکرار و جابه‌جایی امکانات
- **صفحه عمومی `/pricing`:** کامپوننت `PlanComparisonMatrix.tsx` به‌صورت lazy-load روی حالت `detailed` نمایش داده می‌شود و تمام ماژول‌ها، امکانات، سهمیه‌ها و ایجنت‌های هوش مصنوعی را در ۹ دسته با جستجو، فیلتر دسته‌بندی، نمایش تفاوت‌ها و نشان «قابل افزودن» مقایسه می‌کند.
- **کارت‌های تعرفه بدون تکرار:** در `PricingSection.tsx` و `AccountPlanCards.tsx` موارد تکراری پلن‌های قبلی حذف می‌شوند (هم با اصلاح `display_features` در دیتابیس و هم به‌صورت دفاعی با `buildNonRepeatingPlanCardFeatures()`).
- **چیدمان و ترتیب جدید پلن‌ها:** `cloud_starter` (`sort_order=10`)، `cloud_growth` (`20`)، `cloud_enterprise` (`30`)، `cloud_messaging_basic` (`40`)، `cloud_messaging_pro` (`50`).
- **سایت‌ساز (`site_builder`، `site_store`، `site_booking`):** منتقل‌شده به پلن **سازمانی** (و دموی کامل)؛ همچنین از طریق افزودنی ماهانه `bundle:site_builder` برای سایر پلن‌ها قابل خرید است.
- **اپلیکیشن موبایل اندروید (`mobile_android_app`):** فعال از پلن **رشد** به بالا (و پیام‌رسان سازمانی پایه/پیشرفته و دموی کامل)؛ در پلن پایه غیرفعال است.
- **`get_public_plans()`:** فیلد `included_quotas` به خروجی RPC عمومی اضافه شد.

