# بانک ایده‌های محتوایی (`content_calendar_ideas`)

**نسخه معرفی:** `4.55.0`  
**تاریخ به‌روزرسانی:** `2026-12-29`

## ۱. هدف و معماری
ماژول `content_calendar_ideas` به‌عنوان زیرماژول کامل `content_calendars` طراحی شده است تا تیم‌های محتوا بتوانند پیش از ورود سوژه‌ها به زمان‌بندی قطعی تقویم، ایده‌ها را ثبت، دسته‌بندی، اولویت‌بندی، بررسی و با یک کلیک به فعالیت تقویم (`tasks`) تبدیل کنند.

- **نمایش درون هر تقویم محتوایی:** در صفحه جزئیات `content_calendars` (`pages/ModuleShow.tsx`)، درست زیر `<ContentCalendarRuntime />`، کامپوننت استاندارد `ModuleListRefine` با حالت `embedded` و `forcedFilters` قفل‌شده روی `content_calendar_id` بارگیری می‌شود. بدین ترتیب تغییر نمای ذخیره‌شده یا پاک‌کردن فیلترها هرگز ایده‌های تقویم‌های دیگر را نمایش نمی‌دهد.
- **نمایش سراسری در منو:** آیتم «بانک ایده‌ها» (`/content_calendar_ideas`) زیر «تقویم‌های محتوایی» در نوار کناری قرار دارد و از همان امکانات پلن (`content_calendar`) و مجوز نقش پیروی می‌کند.
- **چرخه کامل ماژول:** پشتیبانی از کد سیستمی (`system_code`)، یادداشت، پیوست، برچسب، تاریخچه تغییرات، مسئول کاربر/نقش، گردش‌کار و اهداف.

## ۲. فیلدها و وضعیت‌ها
- **سربرگ (Hero / Header):** `name`، `system_code`، `status` (`raw`، `reviewing`، `approved`، `scheduled`، `published`، `archived`)، `priority`، `content_calendar_id`، `related_task_id`، `assignee_id`، `assignee_role_id`.
- **مشخصات محتوایی:** `content_type`، `platform` (چندانتخابی)، `category`، `target_date`.
- **جزئیات ایده:** `hook` (قلاب/شروع)، `description`، `reference_url`.

## ۳. ارسال به تقویم (تکی و گروهی)
- سرویس `sendIdeasToContentCalendar` در `utils/contentCalendarIdeas.ts` برای هر ایده بدون فعالیت متصل:
  1. یک رکورد در `tasks` متصل به همان `content_calendar_id` (با عنوان، توضیحات شامل هوک و لینک مرجع، اولویت، مسئول و `due_date`) می‌سازد.
  2. فیلد `related_task_id` را روی ایده ثبت و `status` را به `scheduled` تغییر می‌دهد.
- دکمه «ارسال به تقویم» هم در نوار ابزار صفحه جزئیات ایده (`ModuleShow`) و هم در نوار اقدامات گروهی فهرست (`ModuleListRefine`) فعال است.

## ۴. دیتابیس، امنیت و پلن
- مایگریشن: `database_v1_phase690_content_calendar_ideas.sql`
- سیاست‌های RLS به‌صورت fail-closed شامل `org_id = public.current_org_id()`، `current_user_can_access_content_calendar()` و `current_user_has_role_permission_entry('content_calendar_ideas', ...)` هستند.
- تریگر `validate_content_calendar_link()` از هم‌سازمانی‌بودن تقویم و فعال‌بودن ویژگی پلن `content_calendar` اطمینان می‌یابد.
- ماژول `content_calendar_ideas` در `utils/saasOfferingCatalog.ts` و `public.saas_offering_keys()` به‌عنوان زیرماژول وارث `content_calendars` ثبت شده است.

## ۵. دسترسی ایجنت محتوا (`instagrammer`)
- `content_calendar_ideas` به `primaryModules` ایجنت `instagrammer` در `supabase/functions/_shared/ai-agent-catalog.ts` اضافه شده است.
- مسیریابی خودکار در `supabase/functions/_shared/ai-agent-kernel.ts` برای صفحه `content_calendar_ideas` و کلیدواژه‌های «بانک ایده»، «سوژه‌های محتوا» و «ایده‌های محتوا» فعال است.
- قرارداد تخصصی در `supabase/functions/_shared/ai-skills/instagrammer.ts` و طرحواره تولیدشده (`ai-module-schemas.generated.ts`) دسترسی خواندن، ثبت و به‌روزرسانی ایده‌ها را پوشش می‌دهند.
