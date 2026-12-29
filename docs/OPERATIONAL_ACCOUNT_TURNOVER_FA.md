# گردش حساب عملیاتی مخاطبین (`operational_account_turnovers`)

**نسخه معرفی:** `4.55.0`  
**تاریخ به‌روزرسانی:** `2026-12-29`

## ۱. هدف و معماری
ماژول `operational_account_turnovers` نمای یکپارچه گردش مالی عملیاتی تمام مشتریان، تامین‌کنندگان و کارمندان سازمان را بدون وابستگی به صدور سند حسابداری در اختیار کاربر قرار می‌دهد.

- **فهرست استاندارد (`ModuleListRefine`):** مسیر `/operational_account_turnovers` از فهرست استاندارد ماژول‌ها استفاده می‌کند و تمام امکانات نماهای ذخیره‌شده، جدول، کارت، کانبان (بر اساس بدهکار / بستانکار / تسویه)، جستجو، مرتب‌سازی، فیلتر پیشرفته، چاپ فهرست و خروجی اکسل را دارد.
- **صفحه اختصاصی کارت حساب (`OperationalAccountCardPage`):** مسیر `/operational_account_turnovers/:id` اطلاعات کامل مخاطب، لینک مستقیم به تمام نقش‌های متصل (`customers` / `suppliers` / `employees`)، کارت‌های خلاصه و کامپوننت [`OperationalFinancialOverviewPanel`](../components/accounting/OperationalFinancialOverviewPanel.tsx) را شامل ریز گردش، فیلترهای ستونی، چاپ با قالب‌های چاپی و لینک کارت حساب آنلاین (`/account-card/:token`) نمایش می‌دهد.

## ۲. منبع محاسبه واحد و تجمیع چندنقشی
- مایگریشن: `database_v1_phase691_operational_account_turnover.sql`
- تابع امنیتی `public._operational_account_turnovers_rows()` و نمای `public.operational_account_turnovers`:
  - سخت‌گیرانه بر پایه `public.current_org_id()` و مجوزهای نقش (`__accounting`، `operational_account_turnovers` و مجوز مشاهده هر نقش).
  - تجمیع خودکار مخاطبین چندنقشی بر اساس گراف دوطرفه `linked_customer_id / linked_supplier_id / linked_employee_id` در یک ردیف واحد (Connected Component).
  - محاسبه `opening_debit`، `opening_credit`، `opening_balance`، `turnover_debit`، `turnover_credit`، `total_debit`، `total_credit`، `final_balance`، `balance_status`، `transaction_count` و `last_activity_at` دقیقاً مطابق قواعد `public._get_operational_financial_history`.
- وراثت پلن از `cash_bank_operations` در `utils/saasOfferingCatalog.ts` و `public.saas_offering_keys()`.
