# TazeSystem Platform (کلام‌اپ / تازه‌سیستم)

[راهنمای نصب TinyASR فارسی و تست محلی میکروفون](docs/TINYASR_FA.md) مسیر گفتارنویسی زنده و سرویس داخلی برنامه را توضیح می‌دهد.

پیکربندی ساخت اندروید، سرویس اعلان، پل تماس و سرویس آماده‌باش اختیاری تلفن را از `scripts/android/native` اضافه می‌کند. [راهنمای آزمون و انتشار](docs/ANDROID_ALERTS_FA.md)

اسکریپت استقرار، منطق مشترک نقشهٔ فرآیند و ارزیابی شرط‌ها را در بستهٔ مستقل `mcp-server` قرار می‌دهد. آزمون خواندنی همهٔ ماژول‌های یک اتصال با `node scripts/qa/mcp-coverage.mjs` اجرا می‌شود. قرارداد ابزارها در [راهنمای MCP](docs/MCP_WORKSPACE_ACCESS_FA.md) آمده است.

منطق مشترک تقویم برای ایجنت و MCP و ثبت یکجای تغییرات مرحلهٔ ۶۸۸ در [راهنمای تقویم و قیمت‌گذاری](docs/AI_CALENDAR_PRICING_FA.md) آمده است.

پلتفرم جامع **B2B SaaS** و **AaaS (ایجنت‌های هوش مصنوعی سازمانی)** چندسازمانی (`multi-tenant`) برای مدیریت یکپارچهٔ کسب‌وکار، فروش، عملیات، مالی، منابع انسانی، اتوماسیون و ارتباطات هوشمند.

> **مرجع قوانین توسعه و همکاری ایجنت‌ها:** [`AGENTS.md`](./AGENTS.md)
> **فهرست وضعیت تمام مستندات:** [`docs/DOCUMENTATION_INDEX.md`](./docs/DOCUMENTATION_INDEX.md)

---

## قابلیت‌ها و حوزه‌های اصلی

- **CRM و فروش:** سرنخ‌ها، مشتریان، فاکتور فروش و برگشت، دریافت/پرداخت و مدیریت چک‌ها، کاتالوگ محصولات/خدمات و تخفیف‌ها.
- **مالی و حسابداری:** اسناد حسابداری، نقد و بانک، هزینه‌ها و دارایی‌های/اموال سازمانی، اتصال به سامانهٔ مودیان.
- **انبار و تولید:** تأمین‌کنندگان، فاکتور خرید، حواله/گردش انبار، ساختار درختی **BOM** و فرمول تولید مرحله‌ای.
- **منابع انسانی و عملکرد:** پروندهٔ کارکنان، تردد و شیفت کاری، مرخصی/مأموریت، محاسبهٔ کمیسیون و حقوق، اهداف سازمانی.
- **گردش‌کار و اتوماسیون فرآیندهای V2:** طراح کلاسیک و دیاگرامی (`ReactFlow`)، الگوهای فرآیند با مراحل پیش‌نویس/فعال، سیستم **تأییدیه‌ها**، زمان‌بندی سروری و اعلان چندکاناله.
- **گزارش‌ساز و آرشیو گزارش‌ها:** گزارش‌های جدولی و نموداری، محاسبهٔ سروری برای داده‌های سنگین، **آرشیو گزارش** (ذخیرهٔ دستی و دوره‌ای با مقایسهٔ نسخه‌ها، برچسب‌ها و سیاست نگهداری خودکار) و نماهای ذخیره‌شده (`Saved Views`).
- **ارتباطات یکپارچه و پیام‌رسانی:** گفتگوی داخلی و گروه‌ها، پیامک، **VoIP / تلفنچی**، **واتساپ**، **اینستاگرام دایرکت/کامنت**، بات‌های **روبیکا / بله / تلگرام**، ایمیل سازمانی و دسترسی واحد ارتباطات.
- **هوش مصنوعی و ایجنت‌ها (AaaS):** ایجنت‌های تخصصی با آواتار وکتور `Cameo`، ابزارهای خواندن/اجرای عملیات سازمانی با تأیید کاربر، Prompt Caching، failover خودکار مدل‌ها، پشتیبانی صوتی (STT)، Memory v2، زیر‌ایجنت‌ها، مشاهده‌پذیری (Langfuse)، سوئیت Eval فارسی و سرور **MCP**.
- **باشگاه مشتریان، سایت عمومی و SEO:** پورتال اختصاصی مشتری، اسکن بارکد/QR، کمپین‌های تبلیغاتی، صفحه‌ساز عمومی، تازه‌های محصول و مدیریت SEO فنی.
- **مدیریت SaaS و استقرار محلی:** پنل چندسازمانی `/taze-system` (سازمان‌ها، پلن‌ها، ویژگی‌های پلن، درخواست‌های دمو، صورتحساب و پایش) به‌همراه **اینستالر لوکال آفلاین** (`installer/`).

---

## پشتهٔ فنی (Tech Stack)

| لایه | فناوری |
|------|--------|
| **Frontend** | React 18، TypeScript، Vite |
| **UI & Styling** | Ant Design 5، Tailwind CSS، تقویم شمسی (`antd-jalali` / `dayjs` + `jalaliday`) |
| **Routing & Data** | React Router، Refine، React Query، Zustand |
| **Backend & DB** | Supabase (PostgreSQL + `fail-closed` RLS + Realtime + Edge Functions / Deno) |
| **Testing & CI** | Vitest، Testing Library، Playwright، k6، GitHub Actions |

---

## شروع به کار (توسعهٔ محلی)

### ۱. پیش‌نیازها
- Node.js 18+ و npm
- یک پروژهٔ Supabase (محلی یا ابری) همراه با URL و Anon Key

### ۲. نصب وابستگی‌ها
```bash
npm install
```

### ۳. تنظیم متغیرهای محیطی
یک فایل `.env` در ریشهٔ پروژه بسازید:
```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

### ۴. آماده‌سازی دیتابیس
- مرجع ساختار تمیز و کامل دیتابیس فعلی فایل [`database_v1_bootstrap_clean.sql`](./database_v1_bootstrap_clean.sql) است (کپی آن برای اینستالر لوکال در [`installer/sql/bootstrap.sql`](./installer/sql/bootstrap.sql) قرار دارد).
- برای تغییرات جدید دیتابیس، هرگز فایل‌های قدیمی را ویرایش نکنید؛ همیشه migration جدید با شمارهٔ عددی بعدی (`database_v1_phase###_*.sql`) بسازید. قواعد کامل در [`AGENTS.md`](./AGENTS.md) بخش `۲` و `۹` آمده است.

### ۵. اجرای سرور توسعه
```bash
npm run dev
```

---

## اسکریپت‌های مهم (`package.json`)

```bash
npm run dev                  # اجرای محیط توسعه
npm run build                # بیلد + تولید SEO + مهر نسخهٔ SW + اطلاعات انتشار
npm run test                 # اجرای کامل تست‌های Vitest
npm run test:critical-ui     # تست‌های بحرانی UI
npm run test:notifications   # تست‌های پیام‌رسانی و اعلان‌ها
npm run test:processes       # تست‌های فرآیندها
npm run test:view-filters    # تست‌های فیلتر و شرط‌ساز
npm run test:local-installer # تست‌های اینستالر لوکال (Python)
npm run ai:schemas           # بازسازی اسکیماهای AI از تعریف ماژول‌ها
npm run ai:schemas:check     # بررسی همگامی اسکیماهای AI (کنترل CI)
npm run report:fields        # بازسازی کاتالوگ فیلدهای گزارش‌ساز
npm run report:fields:check  # بررسی همگامی کاتالوگ فیلدها (کنترل CI)
npm run ai:eval              # اجرای آزمون‌های ارزیابی ایجنت هوش مصنوعی
npm run deploy:function      # استقرار یک Edge Function
```

> **نکتهٔ منابع:** در محیط‌های با حافظهٔ محدود، از `vite build` / تست کامل لوکال خودداری کنید و بررسی نهایی و استقرار frontend را به GitHub Actions (`ci-cd.yml`) بسپارید.

---

## ساختار کلیدی پروژه

```text
/
├── components/           # کامپوننت‌های UI (SmartForm، EditableTable، Dashboard، AI، Workflows، Reports، Feedback)
├── modules/              # تعاریف ماژول‌های داده (*Config.ts)
├── moduleRegistry.ts     # رجیستری مرکزی ماژول‌ها
├── pages/                # صفحات اصلی برنامه، گزارش‌ها، تنظیمات، SaaS Admin و سایت عمومی
├── hooks/                # هوک‌های سفارشی (دسترسی، کش، Realtime، تایم‌لاین ارتباطات)
├── utils/                # ابزارهای مشترک، دسترسی‌ها، کش سشن، گزارش‌ها، پیام‌های مرکزی
├── shared/               # داده و منطق مشترک بین frontend و Edge Functions (زیست‌بوم، تازه‌ها، runtime شرط‌ها)
├── content/tutorials/    # محتوای آموزش‌های درون‌برنامه‌ای
├── supabase/functions/   # Edge Functions (Deno) از جمله ai-assistant، workflow-interval-runner، report-runtime و _shared
├── scripts/              # اسکریپت‌های بیلد، همگام‌سازی اسکیماها، بکاپ، نگهداری و استقرار
├── installer/            # اینستالر محلی آفلاین و فایل bootstrap لوکال
├── tests/                # تست‌های یکپارچگی، RLS و load testing (k6)
├── docs/                 # مستندات تخصصی، قراردادهای محصول و گزارش‌های ممیزی
├── database_v1_bootstrap_clean.sql  # مرجع ساختار فعلی دیتابیس
└── AGENTS.md             # مرجع واحد قوانین توسعه و ایجنت‌ها
```

---

## افزودن ایمن یک ماژول جدید (مقیاس‌پذیر و multi-tenant)

1. **ساخت migration جدید (`database_v1_phase###_*.sql`)** با `org_id` و RLS کاملاً `fail-closed`:
   ```sql
   create table if not exists public.sample_items (
     id uuid primary key default gen_random_uuid(),
     org_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
     name text not null,
     created_by uuid null references auth.users(id) on delete set null,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );

   create index if not exists idx_sample_items_org_created
     on public.sample_items (org_id, created_at desc);

   alter table public.sample_items enable row level security;
   revoke all on table public.sample_items from public, anon;
   grant select, insert, update, delete on table public.sample_items to authenticated;
   grant all on table public.sample_items to service_role;

   create policy p_sample_items_select on public.sample_items
     for select using (org_id = public.current_org_id());
   create policy p_sample_items_insert on public.sample_items
     for insert with check (org_id = public.current_org_id());
   ```
2. **تعریف ماژول** در `modules/sampleItemsConfig.ts` و ثبت آن در `moduleRegistry.ts`.
3. **همگام‌سازی فایل‌های تولیدشده (الزامی برای CI):**
   ```bash
   npm run ai:schemas && npm run report:fields
   ```
4. **دسترسی سه‌لایه:** تعریف و بررسی مجوز در UI، RLS دیتابیس و Edge Functionهای مرتبط.
5. **مستندسازی و نسخه:** به‌روزرسانی `.version-changes.json`، `shared/publicProductUpdates.mjs` (در صورت ویژگی جدید) و راهنمای مرتبط طبق `AGENTS.md`.

---

## مستندات کلیدی

- [`AGENTS.md`](./AGENTS.md) — مرجع واحد قوانین توسعه، امنیت، استقرار و همکاری ایجنت‌ها
- [`docs/DOCUMENTATION_INDEX.md`](./docs/DOCUMENTATION_INDEX.md) — فهرست تفکیک‌شدهٔ اسناد زنده و تاریخی
- [`docs/PRODUCTION_READINESS_FA.md`](./docs/PRODUCTION_READINESS_FA.md) — چک‌لیست و وضعیت آمادگی تولید و نگهداری
- [`docs/AI_AAAS_EXECUTION_AUDIT_FA.md`](./docs/AI_AAAS_EXECUTION_AUDIT_FA.md) — معماری و ممیزی اجرای AaaS / ایجنت‌ها
- [`docs/SAAS_WORKFLOW_RELATED_RECORDS_FA.md`](./docs/SAAS_WORKFLOW_RELATED_RECORDS_FA.md) — قرارداد فروش، اشتراک و دسترسی SaaS
- [`docs/APP_FEEDBACK_FA.md`](./docs/APP_FEEDBACK_FA.md) — قرارداد پیام‌های مرکزی و اقدام بعدی
- [`docs/SEO_GOOGLE_OPERATIONS_FA.md`](./docs/SEO_GOOGLE_OPERATIONS_FA.md) — مرجع زندهٔ SEO و سایت عمومی
- [`installer/INSTALL_FA.md`](./installer/INSTALL_FA.md) — راهنمای نصب اینستالر محلی آفلاین
