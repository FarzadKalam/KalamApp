# TazeSystem — راهنمای Claude Code

> **مرجع واحد و رسمی قوانین پروژه:** [AGENTS.md](./AGENTS.md)
> برای جلوگیری از تناقض و اطلاعات قدیمی، تمام قوانین معماری، امنیت دیتابیس، نسخه‌بندی، همکاری چندایجنتی، استقرار و استانداردهای UI/AI فقط در `AGENTS.md` نگهداری می‌شوند.

## یادآوری‌های اختصاصی کار با Claude در این مخزن
- پیش از هر تغییر، `AGENTS.md` و (برای انتخاب سند درست) `docs/DOCUMENTATION_INDEX.md` را مبنا قرار بده.
- همهٔ فایل‌های فارسی را با انکودینگ **UTF-8** بخوان و ویرایش کن؛ متن فارسی را تبدیل یا خراب نکن.
- برای فایل‌های بزرگ (مثل `components/NotificationsPopover.tsx` یا `supabase/functions/ai-assistant/index.ts`)، ابتدا با جستجوی هدفمند خط دقیق را پیدا کن و فقط همان بخش را بخوان/ویرایش کن.
- قواعد تکمیلی هر حوزه در `.claude/rules/` قرار دارند:
  - `.claude/rules/database.md` (قواعد SQL و RLS همگام با `AGENTS.md`)
  - `.claude/rules/notifications.md` (محافظت از الگوهای حساس اعلان و پیام‌رسانی)
  - `.claude/rules/saas-admin.md` (زمینهٔ پنل مدیریت SaaS و لایه‌بندی)
- پس از تغییر `modules/*Config.ts` یا `moduleRegistry.ts`، حتماً `npm run ai:schemas` و `npm run report:fields` را همگام کن.
- هرگز بدون تأیید صریح کاربر در همان گفتگو، migration دیتابیس، Edge Function یا استقرار production را اجرا نکن.
