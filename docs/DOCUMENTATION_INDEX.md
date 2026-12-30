# Documentation Index

**Last Updated:** 2026-12-29

- [اعلان‌های اندروید، پاسخ به تماس و آماده‌باش در پس‌زمینه](ANDROID_ALERTS_FA.md)
- [فعالیت‌های تقویم، اتصال استودیو و تغییر قیمت خرید](AI_CALENDAR_PRICING_FA.md)
- [هاب مهاجرت از نرم‌افزارهای ایرانی و ارتقای حسابداری](DATA_MIGRATION_AND_ACCOUNTING_UPGRADE_FA.md)
- [بانک ایده‌های محتوایی و برنامه‌ریزی تولید با MCP](CONTENT_CALENDAR_IDEAS_FA.md)
- [گردش حساب عملیاتی مخاطبین (`operational_account_turnovers`)](OPERATIONAL_ACCOUNT_TURNOVER_FA.md)
- [پکیج‌های پیام‌رسان سازمانی و اصلاح اعتبار اول دوره](MESSAGING_PLANS_AND_OPENING_CREDIT_FA.md)

**Purpose:** تفکیک روشن بین مراجع زنده و رسمی پروژه، اسناد نیازمند بازبینی و گزارش‌های مقطعی/تاریخی تا هیچ توسعه‌دهنده یا ایجنتی به منبع قدیمی استناد نکند.

---

## 1) مراجع اصلی زنده (Primary Live Sources)

- [راهنمای ابزارهای MCP برای گردش‌کار، طراحی فرآیند، گزارش، پیام و فایل](MCP_WORKSPACE_ACCESS_FA.md)

این فایل‌ها مرجع رسمی تصمیم، قرارداد و پیاده‌سازی فعلی هستند:

1. [`../AGENTS.md`](../AGENTS.md) — مرجع واحد قوانین پروژه برای همهٔ ایجنت‌ها (Codex، Claude، Antigravity، Manus و ...)
2. [`../README.md`](../README.md) — نمای کلی فعلی پلتفرم، پشتهٔ فنی، ساختار مخزن و شروع به کار
3. [`../database_v1_bootstrap_clean.sql`](../database_v1_bootstrap_clean.sql) — مرجع تجمیعی و تمیز ساختار فعلی دیتابیس (همگام با `installer/sql/bootstrap.sql`)
4. [`PRODUCTION_READINESS_FA.md`](./PRODUCTION_READINESS_FA.md) — وضعیت آمادگی تولید، بکاپ، hardening و load testing
5. [`AI_AAAS_EXECUTION_AUDIT_FA.md`](./AI_AAAS_EXECUTION_AUDIT_FA.md) — ممیزی و معماری فعلی بخش AaaS / ایجنت‌های هوش مصنوعی
   - [راهنمای TinyASR فارسی](./TINYASR_FA.md) — نصب مدل و آزمون میکروفون و راه‌اندازی سرویس داخلی
6. [`APP_FEEDBACK_FA.md`](./APP_FEEDBACK_FA.md) — قرارداد پیام‌های مرکزی، toast و اعلان‌های اقدام‌پذیر
7. [`PROCESS_V2_PRODUCT_CONTRACT_FA.md`](./PROCESS_V2_PRODUCT_CONTRACT_FA.md) — قرارداد رسمی رفتار پیش‌نویس، اجرای واقعی و فعالیت در فرآیندهای V2
8. [`SAAS_WORKFLOW_RELATED_RECORDS_FA.md`](./SAAS_WORKFLOW_RELATED_RECORDS_FA.md) — قرارداد فروش، کاتالوگ، فاکتور، اشتراک و دسترسی SaaS
9. [`SEO_GOOGLE_OPERATIONS_FA.md`](./SEO_GOOGLE_OPERATIONS_FA.md) — مرجع عملیاتی زندهٔ SEO و سایت عمومی
10. [`PUBLIC_ECOSYSTEM_FA.md`](./PUBLIC_ECOSYSTEM_FA.md) — راهنمای سکشن مداری زیست‌بوم صفحهٔ اصلی (همراه با `shared/publicEcosystem.mjs`)
11. [`CENTRAL_RECORD_RUNTIME_FA.md`](./CENTRAL_RECORD_RUNTIME_FA.md) — قرارداد مرکزی شرط‌ها، متغیرها، اکشن‌ها و Scope
12. [`PERFORMANCE_RUNTIME_GUIDE_FA.md`](./PERFORMANCE_RUNTIME_GUIDE_FA.md) — قواعد کارایی برای Dashboard، ModuleList، ModuleShow و lookupها
13. [`AI_AGENTS_PRESENTATION_CONTRACT_FA.md`](./AI_AGENTS_PRESENTATION_CONTRACT_FA.md) — قرارداد نمایش ایجنت‌ها
14. [`VOIP_TELEFONCHY_IMPLEMENTATION_GUIDE_FA.md`](./VOIP_TELEFONCHY_IMPLEMENTATION_GUIDE_FA.md) — راهنمای پیاده‌سازی VoIP / تلفنچی
15. [`SITE_BUILDER_FA.md`](./SITE_BUILDER_FA.md) — معماری، قالب‌ها و هویت بصری یکتا در سایت‌ساز و کارت ویزیت دیجیتال
16. [`../installer/INSTALL_FA.md`](../installer/INSTALL_FA.md) — راهنمای نصب اینستالر محلی آفلاین

---

## 2) راهنماهای نیازمند بازبینی (Partially Stale / Needs Refresh)

این اسناد هنوز حاوی ایده‌ها یا ساختارهای مفیدند اما با وضعیت `v4.46+` کامل همگام نیستند؛ پیش از استناد، کد فعلی و `AGENTS.md` را مبنا قرار دهید:

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — معماری اولیه (نیازمند به‌روزرسانی برای AaaS، آرشیو گزارش‌ها و ارتباطات یکپارچه)
- [`PROJECT_GUIDE.md`](./PROJECT_GUIDE.md) — راهنمای فنی قدیمی
- [`BLUEPRINT_V1.md`](./BLUEPRINT_V1.md) — نقشهٔ راه اولیهٔ v1
- [`WORKFLOWS_PROCESS_AUTOMATION_FA.md`](./WORKFLOWS_PROCESS_AUTOMATION_FA.md) — نیازمند همگام‌سازی با دیاگرام جدید، چندشرطی، تأییدیه‌ها و قفل `first_match`
- [`RELATIONS_GUIDE.md`](./RELATIONS_GUIDE.md) — نیازمند همگام‌سازی با مدل tenant-safe فعلی
- [`FIELD_CONFIGURATION.md`](./FIELD_CONFIGURATION.md) — نیازمند تکمیل برای نوع فیلدهای جدید
- [`PRODUCTION_WORKFLOW_GUIDE.md`](./PRODUCTION_WORKFLOW_GUIDE.md) — نیازمند بازبینی با گردش تولید فعلی
- [`DATABASE_SETUP.md`](./DATABASE_SETUP.md) و [`DATABASE_V1_FULL.md`](./DATABASE_V1_FULL.md) — جایگزین‌شده در عمل با `database_v1_bootstrap_clean.sql`
- [`app-versioning.md`](./app-versioning.md) — الگوی ۵-بخشی قدیمی منسوخ شده؛ مرجع رسمی اکنون نسخه‌بندی ۳-بخشی در `AGENTS.md` است
- [`../content/tutorials/launch-fa.json`](../content/tutorials/launch-fa.json) — آموزش‌های درون‌برنامه‌ای (نیازمند همگام‌سازی با ویژگی‌های جدید)
- [`../supabase/functions/_shared/ai-skills/system-guide.ts`](../supabase/functions/_shared/ai-skills/system-guide.ts) — دانش ایجنت راهنمای سامانه (نیازمند به‌روزرسانی برای قابلیت‌های جدید پس از `3.26.2`)

---

## 3) گزارش‌های مقطعی و تاریخی (Historical Audits & Release Evidence)

فایل‌های دارای تاریخ یا شمارهٔ نسخهٔ قدیمی (مانند `*_2026*.md`، `*_4_*_FA.md`، `*_AUDIT_FA.md`، `*_REVIEW_FA.md`، `DATE_FIX_SUMMARY.md`، `AUTO_FILL_COMPLETE_GUIDE.md`، `RAHNAMA_FARSI.md` و گزارش‌های رفع باگ خاص) **ثبت تاریخی در زمان خود** هستند و نباید به‌عنوان قانون فعلی یا بالاتر از کد زنده و `AGENTS.md` در نظر گرفته شوند.

---

## 4) قواعد نگهداری اسناد

قواعد رسمی به‌روزرسانی `AGENTS.md`، `README.md`، اسناد `docs/`، صفحهٔ «تازه‌ها» (`shared/publicProductUpdates.mjs`)، آموزش‌های درون‌برنامه‌ای و دانش ایجنت راهنمای سامانه در بند `۰.۷` فایل [`../AGENTS.md`](../AGENTS.md) تعریف شده است.

- [چک‌لیست و مسئول بازبینی فعالیت‌ها](./TASK_CHECKLISTS_FA.md)


## نسخهٔ ۴.۶۳.۰

راهنمای اعلان تماس و پیگیری در [راهنمای اندروید](ANDROID_ALERTS_FA.md). برای اشاره در گروه، @ و بخشی از نام کاربر یا نقش را بنویسید. این تغییرات از امکانات فعلی پیام داخلی، تلفن اینترنتی و اپ اندروید پیروی می‌کنند.
