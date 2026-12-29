# هاب مهاجرت از نرم‌افزارهای ایرانی و ارتقای حسابداری (v4.54.0)

**تاریخ به‌روزرسانی:** 2026-12-29

این سند معماری، مسیرها، تنظیمات و چک‌لیست استقرار تغییرات نسخهٔ `4.54.0` را مستند می‌کند.

---

## ۱) هاب مهاجرت و ورود اطلاعات (`/data-migration`)

- **کلید ویژگی پلن:** `data_migration_hub` (ثبت‌شده در `utils/saasOfferingCatalog.ts`، `utils/saasPlanFeatures.ts` و `public.saas_offering_keys()` در مایگریشن `database_v1_phase689_accounting_closing_and_migration_hub.sql`).
- **پلن‌های فعال پیش‌فرض:** `cloud_starter`، `cloud_growth`، `cloud_enterprise`، `public_demo_full` و `is_demo_default = true`.
- **نرم‌افزارهای پشتیبانی‌شده (`utils/iranianSoftwareMigrationPresets.ts`):**
  محک، سپیدار سیستم، هلو، باران، حسابفا، دشت، پارسیان، قیاس، پارمیس و اکسل/دیتابیس عمومی.
- **فرمت‌های قابل خواندن در مرورگر (`utils/migrationFileParsers.ts`):**
  `.xlsx`، `.xls` (چندشیت)، `.csv`، `.tsv` (تشخیص جداکننده و رمزنگاری UTF-8 / Windows-1256)، `.json`، `.xml`، `.sql` (پشتیبانی از نحو T-SQL و MySQL)، `.sqlite`/`.sqlite3`/`.db` (خوانندهٔ باینری SQLite3 بدون وابستگی بیرونی).
- **فایل‌های باینری قفل‌شده (`.bak` / `.mdf` / `.mdb` / `.accdb`):**
  شناسایی امن و راهنمای فارسی به همراه دانلود اسکریپت PowerShell فقط‌خواندنی (`Read-Only`) برای استخراج CSV/UTF-8 روی سیستم دارای SQL Server (بدون نیاز به بازگردانی `.bak` روی سرور ابری).
- **بهبودهای ویزارد `ExcelImportWizard.tsx`:**
  - انتخاب نرم‌افزار مبدأ و اعمال خودکار نگاشت ستون‌ها و کلیدهای تشخیص تکراری پیش‌فرض.
  - انتخاب شیت یا جدول در فایل‌های چندجدولی.
  - تبدیل واحد پولی (`بدون تبدیل` / `ریال به تومان ÷۱۰` / `تومان به ریال ×۱۰`) روی فیلدهای قیمتی.
  - تاب‌آوری برای داده‌های حجیم: پیش‌واکشی کلید تکراری تک‌ستونه در بسته‌های ۵۰۰تایی، ثبت گروهی ۱۰۰تایی با بازگشت خودکار به ثبت تک‌ردیفی در صورت خطا، دکمه «توقف ایمن»، نوار پیشرفت، دانلود ردیف‌های خطادار (CSV) و ثبت تاریخچه در `public.data_migration_jobs`.

---

## ۲) ارتقای هستهٔ حسابداری و گزارش‌های مالی

- **سیاست صدور سند خودکار سازمان (`utils/invoiceAccountingPolicy.ts`):**
  - حالت‌ها: `manual` (دستی)، `auto_draft` (خودکار - پیش‌نویس)، `auto_posted` (خودکار - قطعی).
  - تنظیم در `integration_settings.settings.modules.accounting.posting_policy` از طریق `/accounting/settings` (`AutoPostingPolicyModal`).
  - اتصال‌شده در `ModuleCreate.tsx`، `ModuleShow.tsx` و `EditableTable.tsx` برای فاکتور فروش/خرید، برگشت از فروش/خرید، اسناد عملیاتی (`expense_documents`، `payroll_slips`، `employee_advances`) و خزانه (`cash_bank_operations`، `cheques`، `barters`).
- **اصلاح تراز حقوق و مساعده (`utils/operationalAccounting.ts`):**
  - ثبت هم‌زمان بدهکار و بستانکار بیمه سهم کارفرما (`5203` / `2123` یا `default_employer_insurance_payable_id`).
  - تسویه مساعده حقوقی از حساب `1122` (`default_employee_advance_id`).
  - ثبت خط تخفیف فروش در صورت باقی‌ماندن مانده منفی در `accountingAutoPosting.ts`.
- **صدور سند گروهی و قطعی‌سازی گروهی (`/accounting/batch-posting`):**
  - فیلتر بر اساس ماژول، بازه تاریخ، جستجو و وضعیت سندنشده.
  - عملیات گروهی در `ModuleList_Refine.tsx` از طریق `BulkAccountingIssueModal.tsx` روی تمام ماژول‌های قابل سند و اسناد پیش‌نویس `journal_entries`.
- **مرور حساب‌ها (`/accounting/account-review`) و داشبورد حسابداری (`/accounting`):**
  - گزینه نمایش اسناد پیش‌نویس (`includeDrafts`)، نمایش پیش‌فرض همه گروه‌ها، شروع بازه از ابتدای سال مالی فعال، هشدار اسناد در انتظار و باز کردن ریز گردش حساب (`subsidiary_ledger`).
- **صورت‌های مالی و بستن سال مالی (`/accounting/fiscal-closing`):**
  - افزودن گزارش‌های «صورت سود و زیان» (`income_statement`) و «ترازنامه» (`balance_sheet`) در `utils/accountingFinancialStatements.ts`، `utils/accountingReports.tsx` و `AccountingReportViewerPage.tsx`.
  - ویزارد ۴مرحله‌ای بستن سال مالی: بررسی چک‌لیست، بستن حساب‌های موقت (با امکان عبور مستقیم اگر مانده صفر باشد)، صدور سند اختتامیه پیش از بستن سال و صدور سند افتتاحیه در سال جدید.
  - پشتیبانی از `?kind=opening` در `JournalEntryCreatePage.tsx` برای ثبت سند افتتاحیه مستقل.

---

## ۳) دیتابیس و مجوزها

- **فایل مایگریشن:** `database_v1_phase689_accounting_closing_and_migration_hub.sql`
  - به‌روزرسانی `public.saas_offering_keys()` و فعال‌سازی `data_migration_hub`.
  - افزودن سرفصل‌های `3202`، `9`، `99`، `990`، `9901`، `9902` و کلیدهای پیش‌فرض حسابداری.
  - ایجاد جدول `public.data_migration_jobs` با RLS مبتنی بر `org_id = public.current_org_id()`، سقف حجم `jsonb` و پاک‌سازی دوره‌ای `cleanup_old_data_migration_jobs(180, 500)`.
- **کلیدهای دسترسی جدید در `__accounting`:** `batch_posting` و `fiscal_closing` (`utils/permissions.ts` و `utils/permissionAvailability.ts`).
- **یادآوری استقرار:** مایگریشن دیتابیس و استقرار frontend/Edge Function فقط پس از تأیید صریح مالک اجرا می‌شوند. پس از استقرار مایگریشن، `database_v1_bootstrap_clean.sql` و `installer/sql/bootstrap.sql` همگام‌سازی شوند.
