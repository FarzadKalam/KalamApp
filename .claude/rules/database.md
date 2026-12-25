---
description: قوانین و الگوهای دیتابیس — همگام با AGENTS.md برای فایل‌های SQL، migration و Edge Functionها
paths:
  - "database_v1_phase*.sql"
  - "supabase/**/*.sql"
  - "supabase/functions/**/*.ts"
---

# قوانین دیتابیس TazeSystem

> مرجع اصلی: `AGENTS.md` (بخش‌های `۲` و `۹`). در صورت هرگونه تفاوت، `AGENTS.md` ملاک قطعی است.

## ساختار جداول و مقیاس‌پذیری
- کلید سازمانی در همهٔ جداول tenant-owned:
  `org_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade`
- برای بررسی ساختار فعلی جداول، ستون‌ها و policyها به `database_v1_bootstrap_clean.sql` (و کپی آن در `installer/sql/bootstrap.sql`) مراجعه کن.
- timestamps استاندارد: `created_at timestamptz not null default now()` و `updated_at timestamptz not null default now()`.
- **سیاست Retention و سقف حجم:** هر جدول جدید لاگ، رویداد، کش یا اسنپ‌شات دوره‌ای باید سقف اندازه (`payload_bytes`) و پاک‌سازی دوره‌ای دسته‌ای (`pg_cron` با `batch_limit`) داشته باشد.

## RLS اجباری و fail-closed
- **ممنوع:** `using (true)`، `with check (true)`، `org_id is null` یا `current_org_id() is null` برای دادهٔ tenant.
- هر policy tenant-owned باید در هر دو بخش `using` و `with check` صریحاً `org_id = public.current_org_id()` داشته باشد تا اگر `current_org_id()` مقدار `null` برگرداند، دسترسی کاملاً بسته (`fail-closed`) شود.
- هرگز `grant` عمومی به `anon` نده مگر با دلیل امنیتی مستند برای دادهٔ واقعاً عمومی:

```sql
alter table public.my_table enable row level security;

revoke all on table public.my_table from public, anon;
grant select, insert, update, delete on table public.my_table to authenticated;
grant all on table public.my_table to service_role;

create policy p_my_table_select on public.my_table
  for select using (org_id = public.current_org_id());

create policy p_my_table_insert on public.my_table
  for insert with check (org_id = public.current_org_id());
```

## Views و Functions
- هر `security definer` function حتماً باید `set search_path = public` داشته باشد و دسترسی اجرا را با `revoke all from public, anon` و `grant execute` دقیق محدود کند.
- Views حساس (به‌خصوص SaaS Admin) باید `with (security_invoker = true)` داشته باشند؛ ساخت `security definer view` بدون توجیه و بررسی امنیتی ممنوع است.
- جداول حساس مثل `system_code_counters` و `app_schema_migrations` فقط از طریق function کنترل‌شده قابل تغییرند.

## Migrations
- هرگز فایل SQL قدیمی را ویرایش نکن؛ همیشه فایل جدید بساز: `database_v1_phase###_توضیح.sql`.
- **تعیین شمارهٔ phase بعدی:** پس از `git fetch origin main`، بیشترین شمارهٔ **عددی** فایل‌های `database_v1_phase*.sql` را پیدا کن (نه مرتب‌سازی الفبایی) و یکی اضافه کن.
- همه دستورات باید idempotent باشند (`if not exists` / `if exists` / `create or replace`).
- پس از استقرار موفق migration (فقط با تأیید صریح کاربر)، `database_v1_bootstrap_clean.sql` و `installer/sql/bootstrap.sql` همگام شوند.

## ایندکس‌گذاری
- ایندکس روی `org_id` و ستون‌های پرکاربرد فیلتر/مرتب‌سازی (مثل `(org_id, created_at desc)` یا partial covering index برای جداول حجیم مثل `changelogs`).
