# TazeSystem — Agent Instructions (مرجع واحد تمام ایجنت‌ها)

> این فایل **تنها مرجع رسمی قوانین پروژه (Single Source of Truth)** برای همهٔ ایجنت‌های کدنویسی (Codex، Claude، Antigravity، Manus و سایر ابزارها) است.
> فایل‌های `claude.md`، `docs/AGENTS.md` و `.claude/rules/*` صرفاً مکمل یا ارجاع‌دهنده هستند و نباید با این فایل تناقض داشته باشند.

---

## قوانین مشترک — همیشه رعایت شود

### ۰.۱. مبنای بررسی و دسترسی عملیاتی
- پیش از بررسی یا اصلاح هر تابع، رفتار یا منطق، ابتدا آخرین تغییرات همان بخش (شامل تغییرات محلی، commitهای اخیر، migrationها و تغییرات وابسته) را بررسی کن؛ نتیجه‌گیری بر مبنای نسخه‌های قدیمی یا صرفاً نام فایل ممنوع است.
- Agent با کلید deploy به سرور دسترسی دارد و می‌تواند لاگ‌های واقعی را برای عیب‌یابی بخواند. اجرای استقرار frontend، Edge Function و migration فقط پس از تأیید صریح کاربر در همان گفتگو مجاز است؛ پیش از هر استقرار، build و بررسی متناسب با تغییر را انجام بده و نتیجه را گزارش کن.

### ۰.۲. انتشار PWA و جلوگیری از نسخهٔ قدیمی
- در هر انتشار frontend، نسخهٔ `package.json`، `package-lock.json` و `.version-changes.json` باید هم‌راستا باشند و پس از build، `dist/sw.js` باید cache version مهرشدهٔ همان نسخه و بدون token خام داشته باشد؛ `dist/version.json` نیز باید همان نسخه را اعلام کند. اسکریپت deploy این کنترل را قبل از بسته‌بندی اجباری می‌کند.
- پس از استقرار frontend، روی دامنهٔ واقعی PWA بررسی کن که `sw.js`، `index.html` و `version.json` با `Cache-Control: no-cache, no-store, must-revalidate` عرضه می‌شوند و `sw.js` نسخهٔ تازه را دارد. بدون این بررسی، انتشار PWA کامل تلقی نمی‌شود.
- ثبت Service Worker باید به نسخهٔ build گره بخورد و هنگام جایگزین‌شدن کنترلر قدیمی، فقط یک‌بار شِل قدیمی برنامه را تازه کند؛ نصب نخست یا کار آفلاین کاربر نباید حلقهٔ reload ایجاد کند.

### ۰.۲.۱. تکمیل انتشار اندروید در تنظیمات حساب
- در هر انتشار تأییدشدهٔ اندروید، APK امضاشدهٔ همان نسخه و commit را از ساخت موفق دریافت و هش بسته را بررسی کن. فایل را با نام نسخه‌دار در مسیر عمومی `images/mobile-releases/tazesystem-android-<version>.apk` بگذار. پیش از فعال‌سازی، پاسخ ۲۰۰، نوع فایل و برابری SHA-256 دانلود عمومی با APK امضاشده را بررسی کن.
- نسخه، لینک و توضیح فارسی را در فهرست انتشار اندروید پنل SaaS فعال کن. حداقل نسخهٔ اجباری را بدون درخواست تغییر نده. نسخهٔ جدیدتر هم‌زمان را جایگزین نکن. با `get_current_mobile_app_release` برای عضو سازمان مجاز، شماره نسخه و لینک مورد استفادهٔ کارت «تنظیمات حساب» و کد QR را بررسی کن. تا این مرحله انتشار اپ را کامل اعلام نکن.

### ۰.۳. مرجع زنده SEO و انتشار محتوا
- مرجع عملیاتی SEO پروژه فایل `docs/SEO_GOOGLE_OPERATIONS_FA.md` است.
- هر Agent که تغییری مرتبط با سایت عمومی، SEO، sitemap، robots، canonical، structured data، Search Console، تحلیل جستجو یا انتشار محتوای عمومی انجام می‌دهد، باید در همان تغییر وضعیت، تاریخ، شواهد بررسی و اقدام بعدی این فایل را به‌روز کند.
- ادعای «انجام شد» در این فایل فقط با بررسی خروجی واقعی دامنه یا ابزار مربوط ثبت شود؛ موارد نیازمند حساب مالک، DNS یا تأیید بیرونی باید صریحاً با وضعیت «در انتظار اقدام مالک» باقی بمانند.

### ۰.۴. نگهداری سکشن مداری زیست‌بوم صفحه اصلی
- مرجع دادهٔ عمومی مدارها `shared/publicEcosystem.mjs`، راهنمای دسته‌بندی و شواهد `docs/PUBLIC_ECOSYSTEM_FA.md` و کامپوننت نمایش `components/publicSite/sections/EcosystemOrbitSection.tsx` است؛ کلید سکشن در صفحه‌ساز همچنان `integrations` باقی می‌ماند.
- در انتشار هر زیرساخت مهم، خانوادهٔ مدل هوش مصنوعی، پیام‌رسان، سامانهٔ پیامکی، اتصال فروشگاهی، مالی یا سرویس دیگری که مناسب این سکشن است، همان تغییر باید نماد، توضیح فارسی، دسته و وضعیت آن را در فهرست مشترک به‌روز کند. هنگام انتشار اتصالِ قبلاً معرفی‌شده، وضعیت «در حال توسعه» نیز باید بازبینی شود.
- چهار مدار فعلی: «زیرساخت»، «هوش مصنوعی»، «ارتباطات» و «کسب‌وکار و مالی». برای افزودن مدار تازه ابتدا تناسب موضوع و خوانایی گوشی بررسی شود؛ نام چند مدل از یک خانواده، نمادهای تکراری نسازند.
- وضعیت «پشتیبانی می‌شود» فقط با شاهد کد و بررسی متناسب ثبت شود و به معنی اتصال فعال همهٔ سازمان‌ها نیست. فعال‌شدن در محیط واقعی، پلن و تنظیمات سازمان جدا بررسی می‌شوند. بنا به انتخاب کاربر، اتصال آینده در رابط تصویری فقط با لوگوی خاکستری کم‌رنگ نمایش داده شود؛ برچسب وضعیت و توضیح توسعه در صفحه نمایش داده نشود. وضعیت دقیق در دادهٔ مشترک، متن دسترس‌پذیر و HTML مخصوص موتور جستجو حفظ شود و اتصال آینده هرگز قابل استفاده معرفی نشود.
- لوگوها محلی، با منبع ثبت‌شده در `public/assets/ecosystem/sources.json` نگهداری شوند. فهرست عمومی هرگز از تنظیمات، حساب‌ها یا کلیدهای tenantها ساخته نشود. راهنمای SEO نیز با تاریخ، شواهد و وضعیت انتشار به‌روز شود.

### ۰.۵. استاندارد پرسونای Cameo و افزودن ایجنت جدید
- سبک رسمی آواتار ایجنت‌های هوش مصنوعی سامانه، سبک پرستیژ **Cameo (بر پایه DiceBear)** با وکتور خالص و محلی SVG، سر بدون چشم، لایهٔ موی نیمه‌شفاف و کانتور اکسسوری تخصصی است.
- اگر ایجنت جدیدی به زیست‌بوم ایجنت‌ها افزوده شود، علاوه بر تعریف در `AI_AGENT_CATALOG` (`utils/aiAgentCatalog.ts`):
  1. باید تنظیمات پرسونای Cameo اختصاصی آن (شامل فرم سر `headType`، فرم مو `hairType`، فرم دهان `mouthType` و اکسسوری نمادین `accessory`) در جدول مشخصات `CAMEO_AGENT_PROFILES` در `components/ai/AiAgentIcon.tsx` تعریف شود.
  2. رنگ و نماد ایجنت باید منحصربه‌فرد باشد و در کامپوننت‌های `AiAgentCameoFigure`، `DashboardAgentDeskStrip.tsx` و سکشن پایش شبانه‌روزی `AutonomousNightShiftHub.tsx` ثبت شود تا خودکار علامت و چهرهٔ شایستهٔ خود را به دست آورد.
  3. استفاده از تصاویر پیکسلی، طرح‌های کارتونی اسباب‌بازی یا فایل‌های خارجی برای ایجنت ممنوع است؛ تمام پرسوناهای ایجنت باید وکتور محلی SVG و سازگار با حالت روز و شب باشند.

### ۰.۶. پیام‌های مرکزی و اقدام بعدی
- سیاست مشترک زمان، ظرفیت، تعداد اقدام‌ها و اندازهٔ پیام در `utils/feedbackPolicy.ts` است؛ Refine از `utils/refineFeedbackProvider.ts` استفاده کند. اعلان پیشرفته نیز باید با `publishNativeFeedback` زیر همان چرخهٔ عمر، کلید و پاک‌سازی سازمان قرار بگیرد. ساخت صف با `message.useMessage`، `notification.useNotification` یا نصب کتابخانهٔ پیام دیگر در ماژول‌ها ممنوع است؛ آزمون معماری CI این مرز را کنترل می‌کند.
- مرجع پیام‌های کوتاه `utils/appFeedback.ts`، میزبان `components/feedback/AppFeedbackHost.tsx` و راهنمای قرارداد `docs/APP_FEEDBACK_FA.md` است. از کنترلر upstream Sileo یا صف‌های مستقل در صفحات استفاده نشود؛ فقط نمای محلی آن با موتور انیمیشن موجود پروژه استفاده می‌شود.
- پیام و دکمه‌ها فارسی و سازگار با روز/شب باشند؛ نام واقعی افراد و سرویس‌ها حفظ شود. دکمه‌های پس از ثبت از `createdFeedback` در تعریف ماژول پیروی کنند و مجوز کاربر و امکانات پلن را جدا کنترل کنند.
- آیکون تماس فقط شماره‌گیر دارای اطلاعات مخاطب را باز کند؛ شروع تماس نیازمند کلیک جداگانهٔ «برقراری تماس» است. دکمهٔ پیام نیز فقط فرم ارسال را باز کند.
- حالت کوچک‌شدن پنجرهٔ اعلان برای هر کاربر و سازمان حفظ شود؛ تغییر صفحه، pagination و پیشرفت آپلود نباید آن را خودکار باز کنند. نمای کامل و انیمیشن پیام هنگام نیاز بارگیری شوند و سقف نمایش هم‌زمان و آزمون‌های عملکرد حفظ شوند.

### ۰.۷. تک‌منبعی بودن و چرخهٔ نگهداری راهنماها
- `AGENTS.md` تنها مرجع قوانین مشترک پروژه است. هر تغییر قانونی ابتدا در همین فایل اعمال شود و فایل‌های جانبی فقط به آن ارجاع دهند.
- ماتریس به‌روزرسانی راهنماها بر اساس نوع تغییر:
  - **هر تغییر در کد:** هم‌راستاسازی ۳-بخشی نسخه در `package.json`، `package-lock.json` و `.version-changes.json` (متن ساده و غیرفنی فارسی برای کاربر عمومی).
  - **هر ویژگی محصولی جدید:** علاوه بر موارد بالا، ثبت در `shared/publicProductUpdates.mjs` (صفحهٔ «تازه‌ها»)، بررسی و افزودن آن به کاتالوگ پلن و امکانات (`utils/saasOfferingCatalog.ts`، `utils/saasPlanFeatures.ts`، تابع دیتابیس `public.saas_offering_keys()` و `utils/permissionAvailability.ts`)، بررسی نیاز به به‌روزرسانی صفحهٔ اصلی (`components/publicSite/defaultLandingConfig.ts`، `shared/publicEcosystem.mjs`) و صفحهٔ تعرفه‌ها (`saas_plans.display_features`)، به‌روزرسانی سند تخصصی مرتبط در `docs/` و `docs/DOCUMENTATION_INDEX.md`، و در صورت اثر بر راهنمای کاربری یا ایجنت، به‌روزرسانی `supabase/functions/_shared/ai-skills/system-guide.ts` و `content/tutorials/launch-fa.json`. اگر مشخص نیست ویژگی جدید روی کدام پلن‌های تجاری («پایه»، «رشد»، «سازمانی»، «دموی کامل») فعال شود، حتماً پیش از فرض‌کردن از کاربر بپرس.
  - **تغییر کلان معماری، ماژول‌های اصلی، ساختار پوشه‌ها، متغیرهای محیطی یا اسکریپت‌ها:** به‌روزرسانی `README.md`.
  - **تغییر SEO/سایت عمومی یا اتصالات زیست‌بوم:** طبق بندهای `۰.۳` و `۰.۴`.
  - **پس از استقرار migration جدید:** همگام‌سازی `database_v1_bootstrap_clean.sql` و `installer/sql/bootstrap.sql`.

### ۰.۸. همکاری هم‌زمان چند ایجنت و فایل‌های تولیدشده (Generated)
- پیش از هر commit، push یا deploy حتماً `git fetch origin main` بزن و آخرین commitهای هم‌زمان را بررسی کن؛ هرگز کار ایجنت دیگر را revert یا force-push نکن.
- هرگاه `modules/*Config.ts`، `moduleRegistry.ts` یا فیلدهای قابل گزارش تغییر کنند، حتماً `npm run ai:schemas` و `npm run report:fields` را اجرا کن و با `npm run ai:schemas:check` و `npm run report:fields:check` بررسی کن تا مرحلهٔ `AI assistant dependency checks` در CI شکست نخورد.
- فایل‌های محلی و نامرتبط workspace (مثل `.claude/settings.local.json`، کلیدها/فایل‌های VPN یا دَمپ‌های HTML تست لوکال) را هرگز stage یا commit نکن.

### ۰.۹. محدودیت منابع محیط و الگوی استقرار
- در محیط‌های محلی با حافظهٔ محدود (RAM کم)، بیلد کامل (`vite build`)، تایپ‌چک کامل (`tsc --noEmit`) و اجرای گستردهٔ Vitest را لوکال اجرا نکن؛ فقط بررسی نحو سریع (`esbuild`) و تست‌های هدفمند تک‌ورکری (`--maxWorkers=1`) را اجرا کن و بیلد/تست کامل و استقرار frontend را به GitHub Actions (`ci-cd.yml`) بسپار.
- هنگام تغییر در `supabase/functions/_shared/*`، همهٔ Edge Functionهای وابسته را شناسایی کن و (فقط پس از تأیید صریح کاربر) مستقر کن. هنگام اجرای `scripts/deploy-supabase-function.ps1` روی سرور فعلی، مقادیر `DEPLOY_FUNCTIONS_RESTART_EXISTING=true` و `DEPLOY_FUNCTIONS_RESTART_WITH_SUDO=false` را تنظیم کن.

### ۰.۱۰. استاندارد هوش مصنوعی (AaaS)
- برای پایداری Prompt Caching در مدل‌های Claude، بخش‌های متغیر (مثل تاریخ و ساعت جاری تهران) را پس از محتوای ثابت و grounding مجاز قرار بده و ساختار prefix پرامپت را پایدار نگه دار.
- Failover / circuit-breaker میان providerها و مدل‌ها رعایت شود، خطای ابزارها شفاف گزارش شود و هر اقدام انجام‌شده توسط ایجنت با هویت ایجنت و کاربر درخواست‌کننده ثبت شود (نه صرفاً برچسب خام «سیستم»).
- پس از تغییر پرامپت‌ها، مهارت‌ها یا ابزارهای هوش مصنوعی، آزمون `npm run ai:eval` و تست‌های بودجهٔ متن راهنماها (`ai-process-data.test.ts`، `data-tool-loop.test.ts`) را بررسی کن.

### ۱. قبل از پیاده‌سازی — ابهام را هدفمند روشن کن
اول از خود repo، کد موجود، migrationها، تست‌ها و رفتار قابل مشاهده استفاده کن. فقط وقتی سوال بپرس که جواب آن واقعاً روی spec، امنیت، داده، دسترسی یا تجربه کاربر اثر دارد و از کد/محیط قابل کشف نیست.

برای هر تسک جدیدی که تغییری در کد ایجاد می‌کند، بدون پرسیدن از کاربر، نوع تغییر را طبق اصول استاندارد **نسخه‌بندی سه‌بخشی (`Major.Minor.Patch` مانند `3.0.0`)** تشخیص بده و `package.json`، `package-lock.json` و `.version-changes.json` را هم‌زمان به‌روزرسانی کن. برای تغییرات سازگار و رفع ایراد patch، برای قابلیت سازگار جدید minor، و برای بازطراحی بزرگ یا تغییرات اساسی محصول major در نظر بگیر. ساختار نسخه‌بندی قدیمی ۵ بخشی منسوخ شده و همیشه از الگوی ۳ رقمی استفاده شود.

متن تغییرات نسخه در `.version-changes.json` باید برای کاربر عمومی و غیرتوسعه‌دهنده نوشته شود: نتیجه و اثر قابل مشاهده تغییر را با زبان ساده فارسی بیان کن و از اصطلاحات فنی، نام فایل، نام تابع، جزئیات دیتابیس و واژه‌های داخلی توسعه تا حد ممکن پرهیز کن.

هر زمان یک ویژگی جدید محصولی به پروژه اضافه شد، همان قابلیت را با متن قابل فهم برای کاربر عمومی در صفحه عمومی «تازه‌ها» هم ثبت کن. صفحه «تازه‌ها» فقط برای معرفی ویژگی‌های جدید است؛ رفع ایرادها، بهینه‌سازی‌های داخلی، تغییرات جزئی و اصلاحات رفتاری، حتی اگر اثر قابل مشاهده داشته باشند، نباید در صفحه «تازه‌ها» درج شوند و فقط باید در `.version-changes.json` نسخه اخیر ثبت شوند.

این موارد checklist فیچرهای محصولی هستند، نه الزام کورکورانه برای هر bugfix/hotfix:
- رفتار دقیق موردنظر، اگر از متن تسک یا کد موجود مشخص نیست
- role/access، اگر تغییر سطح دسترسی یا policy داریم
- دیتابیس، اگر table/view/function/index/policy جدید یا تغییر داده لازم است
- Realtime/notification، اگر رفتار زنده یا اطلاع‌رسانی تغییر می‌کند
- موبایل، اگر UI یا interaction جدید داریم

### ۲. دیتابیس — فقط فایل جدید
- هرگز فایل SQL قدیمی ویرایش نکن
- فرمت: `database_v1_phase###_توضیح.sql`
- **شمارهٔ phase بعدی را همیشه پویا تعیین کن:** پس از `git fetch origin main`، بیشترین شمارهٔ **عددی** فایل‌های `database_v1_phase*.sql` را (نه مرتب‌سازی الفبایی) پیدا کن و یکی به آن اضافه کن.
  - مثال در PowerShell: `Get-ChildItem -Name -Filter 'database_v1_phase*.sql' | ForEach-Object { if ($_ -match '^database_v1_phase(\d+)_') { [int]$matches[1] } } | Sort-Object -Descending | Select-Object -First 1`
- همه دستورات باید idempotent باشند (`if not exists` / `if exists` / `create or replace`)
- **سیاست Retention و سقف حجم داده (مقیاس‌پذیری SaaS):** هر جدول جدید لاگ، رویداد، کش یا اسنپ‌شات دوره‌ای باید از روز اول سقف اندازهٔ داده (مثل محدودیت `payload_bytes` در جداول snapshot/summary) و پاک‌سازی دوره‌ای دسته‌ای (`pg_cron` با `batch_limit`) داشته باشد تا رشد سازمان‌ها دیسک سرور را پر نکند.
- **مرجع ساختار تجمیعی دیتابیس:** فایل `database_v1_bootstrap_clean.sql` (و کپی آن در `installer/sql/bootstrap.sql` برای اینستالر لوکال) منبع واحد و تمیز ساختار فعلی دیتابیس است. ایجنت‌ها برای بررسی جداول، ستون‌ها، روابط و RLSها باید این فایل تجمیعی را چک کنند تا نیاز به مرور صدها فایل مایگریشن نباشد.
- **به‌روزرسانی پس از استقرار:** پس از هر استقرار موفق مایگریشن جدید روی دیتابیس، فایل مرجع دیتابیس لوکال نیز باید به‌روزرسانی شود (یا خروجی تمیز بدون داده از سرور دریافت و جایگزین شود) تا همسویی نسخهٔ لوکال و پروداکشن حفظ شود.

### ۳. انکودینگ
- UTF-8 برای همه فایل‌ها
- متن فارسی را تبدیل نکن

### ۴. هرگز UUID به کاربر نشان نده
```typescript
import { getRecordTitle } from 'utils/recordTitle';
const title = getRecordTitle(record, moduleConfig);
// اولویت: system_code > فیلدهای isKey > name/title > '[بدون عنوان]'
```
هیچ‌وقت `record.id` یا UUID خام در UI نمایش نده.

### ۵. همه لیبل‌ها فارسی
- از `getFieldLabelFa(field, { moduleId })` در `utils/fieldLabel.ts` استفاده کن
- از `utils/errorMessageFa.ts` برای پیام خطا
- placeholder، tooltip، عنوان ستون — همه فارسی

### ۶. طراحی یکدست
- از کامپوننت‌های موجود استفاده کن، چیز جدید اختراع نکن
- `AdaptivePickerSurface` برای picker، `Modal` برای فرم
- الگوی موجود در پروژه را تکرار کن

### ۷. تغییرات مقیاس‌پذیر و اصولی
- hardcode کردن ID یا string ممنوع
- تغییرات برای همه tenant ها باید کار کنند
- index گذاری دیتابیس را جدی بگیر

### ۷.۱. اصل SaaS و per-org بودن
- این پروژه ذاتاً SaaS و multi-tenant است؛ پیش‌فرض همه طراحی‌ها، تنظیمات، queryها، cacheها، permissionها و UI stateها باید `per-org` باشد مگر اینکه صریحاً ثابت شود متعلق به لایه ۱ یا SaaS Admin است
- هر تنظیم، فیچر، workflow، automation، branding، notification config و integration config باید در سطح سازمان قابل تفکیک باشد و نباید به‌صورت global برای همه tenantها فرض شود مگر با دلیل مستند
- در طراحی دیتابیس، API، module config و frontend state، همیشه مسیر scale برای چندسازمانی را در نظر بگیر و از هر پیاده‌سازی‌ای که باعث leakage یا coupling بین orgها شود پرهیز کن

### ۷.۲. ویژگی‌های پلن و همگام‌سازی معرفی محصول
- هر قابلیتی که ماهیت plan/اشتراکی دارد باید از بخش `ویژگی‌های پلن` قابل اضافه/حذف باشد و به‌صورت hardcode در UI، permission یا business logic قفل نشود
- پیش‌فرض پیاده‌سازی feature gating باید data-driven و قابل مدیریت باشد تا بتوان برای هر پلن، feature را فعال/غیرفعال کرد بدون fork کردن کد
- اگر فیچری علاوه بر permission به plan dependency هم نیاز دارد، هر دو لایه باید جداگانه بررسی شوند: access control و plan feature availability
- **قفل‌نکردن دسترسی با `software_role` ثابت:** هرگاه `org_roles.permissions` برای کاربر تعریف شده باشد، Edge Functionها و UI باید به همان مجوزهای نقش (از جمله دسترسی جزئی بخش‌های اتصالات) تکیه کنند و صرفاً به نام ثابت `software_role` (مثل `editor`) محدود نکنند؛ `software_role` فقط fallback کاربر بدون `role_id` است.
- **چک‌لیست اجباری افزودن ویژگی/ماژول جدید:** هنگام افزودن هر ویژگی یا ماژول جدید، ایجنت باید وضعیت آن را در ۴ نقطه بررسی کند: (۱) `utils/saasOfferingCatalog.ts`، `utils/saasPlanFeatures.ts` و `public.saas_offering_keys()`؛ (۲) `utils/permissionAvailability.ts` و مجوزهای جزئی نقش در `utils/permissions.ts`؛ (۳) صفحهٔ اصلی (`components/publicSite/defaultLandingConfig.ts` و در صورت ارتباط `shared/publicEcosystem.mjs`)؛ (۴) صفحهٔ تعرفه‌ها (`saas_plans.display_features`). اگر مشخص نباشد ویژگی جدید به کدام پلن‌ها («پایه»، «رشد»، «سازمانی»، «دموی کامل») افزوده شود، **حتماً از کاربر سؤال شود** و حدس زده نشود.

### ۷.۳. قرارداد فروش و دسترسی SaaS
- تغییر پلن، ماژول، ویژگی یا افزونه را همراه با کاتالوگ فروش سازمان ارائه‌دهنده، اقلام فاکتور، حساب و اشتراک مشتری و فعال‌سازی پس از پرداخت بررسی کن. کلیدهای پایدار پلن و امکان مرجع پیوندند. عنوان نمایش و مبلغ فاکتور هیچ‌گاه مجوز تولید نمی‌کنند.
- هر پلن به پکیج و هر ماژول یا ویژگی به محصول همان سازمان ارائه‌دهنده وصل است. کالا و خدمت دستی در اقلام و مبلغ فاکتور می‌آیند و دسترسی اشتراک از اقلام متصل به کاتالوگ محاسبه می‌شود.
- مشتری CRM یک‌بار به سازمان SaaS وصل می‌شود. درخواست دمو از ارتباط سازمان ساخته‌شده استفاده می‌کند. تطبیق مبهم را به مدیر ارجاع بده و مشتری موجود را بدون تأیید ادغام نکن.
- فاکتور ارسالی به حساب سازمان مقصد، سفارش قابل پرداخت مشخص دارد. تأیید پرداخت باید همان فاکتور را تسویه کند. صدور، پرداخت و اعمال دسترسی باید در برابر اجرای دوباره مقاوم باشند. تغییر مبلغ و اقلام بعد از ارسال را از مسیرهای معمول ویرایش و پرداخت باز نکن.
- تنظیمات و اقدام‌های داخلی فقط با مجوز فعال SaaS در سازمان ارائه‌دهنده نمایش داده و از سرور پذیرفته شوند. پنل مشتری فقط عنوان، اقلام، مبلغ و وضعیت فاکتور خودش را دریافت کند. اعلان تیکت از عضویت فعال و مجوز پشتیبانی همان سازمان محاسبه شود.
- مرجع جریان، سناریوی گردش‌کار و ترتیب بررسی در `docs/SAAS_WORKFLOW_RELATED_RECORDS_FA.md` است.

### ۷.۴. کنترل دسترسی سه‌لایه و فیلترهای استاندارد
- هر دسترسی جدید باید هم‌زمان در هر سه لایه اعمال شود: **UI + RLS دیتابیس + Edge Functionها**. تنظیمات دسترسی پیام‌رسانی و اعلان‌ها فقط در پنل واحد ارتباطات نگهداری شوند و دسترسی موازی در ماژول‌های دیگر ساخته نشود.
- در فیلتر کردن نماهای ذخیره‌شده (`ViewManager`) و شرط‌های گردش‌کار/گزارش، از عملگرها و ارزیاب‌های استاندارد پروژه (`utils/filterUtils.tsx` / `shared/workflowConditionRuntime.ts`) استفاده کن؛ نوشتن ارزیاب دستی ناقص که برخی عملگرها را نادیده بگیرد ممنوع است.

### ۸. معماری سه‌لایه — تداخل ممنوع
```
لایه ۱: پنل داخلی (اپراتور TazeSystem)
  └── لایه ۲: SaaS Admin (/taze-system/*) — فقط با __saas_admin permission
لایه ۳: پنل‌های tenant (هر سازمان جداگانه)
```
- کد لایه ۳ هرگز به `/taze-system/*` دسترسی ندارد
- برندینگ هر tenant از `saas_org_settings` بارگذاری می‌شود
- `isSaasAppHost()` / `isMarketingHost()` در `utils/hostRouting.ts`

### ۹. امنیت دیتابیس — قوانین سخت‌گیرانه (اجباری)

#### RLS و Policy
- **ممنوع:** هر policy با `using (true)`، `with check (true)`، `org_id is null` یا `current_org_id() is null` برای داده tenant
- هر policy tenant-owned باید دقیقاً `org_id = public.current_org_id()` باشد — نه looser، نه nullable
- اگر `current_org_id()` مقدار null برگرداند، دسترسی باید **fail-closed** باشد (هیچ داده‌ای لیک نشود)
- هر جدول جدید public حتماً باید RLS داشته باشد یا دلیل مستند برای public بودنش ثبت شده باشد

#### Views و Functions
- **ممنوع:** `security definer view` بدون justification صریح و review امنیتی
- همه views حساس (مخصوصاً SaaS admin) باید `with (security_invoker = true)` داشته باشند
- همه `security definer` functions باید `set search_path = public` داشته باشند
- `system_code_counters` و `app_schema_migrations` فقط از طریق function کنترل‌شده، نه دسترسی مستقیم authenticated

#### قبل از هر feature جدید
اگر table یا function جدید ساخته می‌شود، حتماً چک کن:
- آیا RLS فعال است؟ آیا policy های آن fail-closed هستند؟
- آیا grants به authenticated فقط برای آنچه واقعاً نیاز است؟
- آیا index روی `org_id` و ستون‌های پرکاربرد وجود دارد؟
- آیا `search_path` برای functions تعریف شده؟

#### Production Drift
بررسی drift بین migration repo و Supabase production در حالت عادی فقط دستی انجام می‌شود و Agent نباید خودسرانه دستورهای remote migration/drift یا اسکریپت‌های نیازمند SSH/سرور را اجرا کند.

**استثنای تأییدشده توسط کاربر:** اگر کاربر در همان گفتگو صریحاً اجازهٔ استقرار migration با کلید deploy را بدهد، Agent مجاز است migrationها را با این ترتیب مستقر کند: ابتدا فهرست و hash فایل‌های مشخص را بررسی کند، فقط همان فایل‌ها را به‌ترتیب phase اجرا کند، در اولین خطا متوقف شود و نتیجهٔ هر فایل را گزارش کند. در این حالت اجرای کورِ همهٔ migrationهای pending ممنوع است، مگر کاربر صریحاً همان مجموعه را تأیید کرده باشد. اگر history migration خالی یا نامطمئن است، Agent باید به‌جای حدس‌زدن baseline، فقط فایل‌های جدید و تأییدشده را با `-SqlFiles` اجرا کند. پس از اجرا نیز باید سلامت migrationهای اعمال‌شده و endpointهای وابسته را بررسی کند. هیچ رمز، کلید یا مقدار حساس نباید در خروجی یا گزارش نمایش داده شود.

---

## Stack فنی
- **Frontend:** React 18 + TypeScript + Ant Design + Refine
- **Backend:** Supabase (PostgreSQL + RLS + Realtime + Edge Functions)
- **State:** Zustand + React Query
- **Build:** Vite | **Test:** Vitest

---

## ساختار پروژه

```
/pages          — صفحات route
/components     — کامپوننت‌های React
/hooks          — custom hooks
/utils          — utilities و stores
/modules        — تعریف ماژول‌های داده (*Config.ts)
/supabase/functions — Edge Functions (Deno)
```

---

## سیستم ماژول — معماری مرکزی

هر entity در پروژه یک `ModuleDefinition` دارد. همه صفحات لیست/نمایش/ایجاد از کامپوننت‌های جنریک استفاده می‌کنند.

```
modules/*Config.ts → moduleRegistry.ts → ModuleList / ModuleShow / SmartForm
```

| کامپوننت | کاربرد |
|---------|--------|
| `SmartForm` | فرم ایجاد/ویرایش جنریک |
| `SmartFieldRenderer` | رندر تک‌فیلد (همه FieldType ها) |
| `SmartTableRenderer` | ستون‌های جدول با فیلتر و sort |
| `AdaptivePickerSurface` | Modal/Drawer برای picker |
| `AdaptiveSelectField` | Select با جستجو و lazy load |
| `EditableTable` | جدول inline-edit (ردیف‌های فاکتور، BOM) |
| `FilterBuilder` | فیلتر چندشرطی |

---

## الگوهای کد

### Permission Keys
```typescript
SETTINGS_PERMISSION_KEY   = '__settings_tabs'
ACCOUNTING_PERMISSION_KEY = '__accounting'
STORIES_PERMISSION_KEY    = '__stories'
SAAS_ADMIN_PERMISSION_KEY = '__saas_admin'
```

### Realtime
```typescript
const channel = supabase
  .channel(`channel-name-${id}`)
  .on('postgres_changes', { event: '*', schema: 'public', table: '...' }, handler)
  .subscribe();
return () => { supabase.removeChannel(channel); };
```

> **قانون:** Realtime subscription باید تا حد ممکن server-side filtered باشد (مثل `filter: \`org_id=eq.${orgId}\``). subscription بدون filter که سمت client فیلتر می‌شود ممنوع است مگر با دلیل مستند.

### Query بهینه
- **ممنوع:** `select('*')` در صفحات سنگین بدون دلیل روشن — فقط ستون‌های مورد نیاز را fetch کن
- **ممنوع:** `limit(3000)` یا `limit(5000)` بدون pagination یا lazy loading
- fetch های چند‌هزار‌تایی فقط با دلیل روشن مجازند — ترجیحاً pagination یا summary query جایگزین شود

### State
- UI/Drawer: Zustand store
- Server data: React Query
- Module data: Refine data provider

---

## بخش‌های حساس — احتیاط ویژه

### قرارداد محصول فرآیندهای V2
- مرجع رسمی رفتار فرآیندها: `docs/PROCESS_V2_PRODUCT_CONTRACT_FA.md`
- پیش‌نویس، اجرای واقعی و حالت ترکیبی باید هم‌زمان و بدون حذف ضمنی یکدیگر قابل نمایش باشند.
- ایجاد یا تبدیل موفق باید همان لحظه در UI دیده شود؛ هیچ خطای ذخیره‌ای نباید بلعیده شود یا موفقیت کاذب نشان دهد.
- پس از تبدیل یک مرحله پیش‌نویس به فعالیت واقعی، فقط همان پیش‌نویس متناظر حذف می‌شود و فعالیت واقعی جای آن را می‌گیرد.
- تعریف فیلدها و وضعیت‌های اختصاصی همراه فعالیت snapshot می‌شود و مودال V2 از هر مسیر ورود باید context کامل و tenant-safe را بارگذاری کند.
- لینک رکوردها، وابستگی مرحله‌ها و اکشن‌های اتوماسیون بخشی از هویت اجرای فرآیندند و هنگام copy/append/assign نباید از بین بروند.
- نماهای کامل، فشرده و ستونی باید از منبع runtime مشترک، کش per-org و invalidation یکسان استفاده کنند.

### NotificationsPopover.tsx (~8000 خط)
- فقط با Grep خط دقیق را پیدا کن، سپس فقط همان بخش را ویرایش کن
- Bug قبلی: bot read state باید از `seenBotMessageIds.has(id)` استفاده کند، نه `false`

### SaaS Admin (تازه سیستم)
- Route: `/taze-system/*`
- فعال‌سازی: `{ "__saas_admin": { "view": true, "edit": true } }` در `org_roles`

---

## Naming Conventions
| نوع | قالب | مثال |
|-----|------|------|
| کامپوننت | PascalCase | `StoryEditorModal.tsx` |
| Hook | use* | `useOrgStories.ts` |
| Store | *Store | `uiNotificationOverlayStore.ts` |
| Config ماژول | *Config | `invoicesConfig.ts` |
| Migration | `database_v1_phase###_*.sql` | `database_v1_phase161_*.sql` |
| Edge Function | kebab-case | `send-sms/` |

---

## ۱۰. کیفیت رابط کاربری و جلوگیری از باگ‌های تکرارشونده
- از قرار دادن `<Drawer>` سنگین Ant Design درون `<Modal>` یا بوم دیاگرام ReactFlow خودداری کن (باعث فریز و scroll-lock می‌شود)؛ در این موارد از پنل سبک بومی/شناور استفاده کن.
- تمام React Hookها باید پیش از هر `early return` فراخوانی شوند و dependencyهای ناپایدار که حلقهٔ reload می‌سازند وارد `useEffect`/`useCallback` نشوند.
- در گردش‌کارهای چندکاناله با حالت `first_match`، خطای کانال ثانویه نباید باعث ارسال دوبارهٔ پیامک یا پیام قبلاً تحویل‌شده در ویرایش‌های بعدی رکورد شود.
- پیکرهای سریع و سراسری (مثل «افزودن سریع» داشبورد) نباید با `fetchSessionBootstrap({ force: true })` یا انتظار مسدودکننده روی اسکن‌های سنگین `changelogs` باز شوند؛ دادهٔ پایه را کش و پیش‌بارگذاری کن و رتبه‌بندی تاریخچه را غیرمسدودکننده و با timeout کوتاه اجرا کن.

---

## اجرا و تست

```bash
npm run dev                  # محیط توسعه
npm run build                # build + SEO + SW stamp + central release
npm run test                 # همه تست‌ها
npm run test:critical-ui     # تست‌های بحرانی UI
npm run test:notifications   # تست‌های پیام‌رسانی و اعلان‌ها
npm run test:processes       # تست‌های runtime فرآیندها
npm run test:view-filters    # تست‌های فیلتر و شرط‌ساز
npm run test:local-installer # تست‌های اینستالر لوکال (Python)
npm run ai:schemas           # بازسازی اسکیماهای AI از تعریف ماژول‌ها
npm run ai:schemas:check     # بررسی همگامی اسکیماهای AI (اجباری در CI)
npm run report:fields        # بازسازی کاتالوگ فیلدهای گزارش‌ساز
npm run report:fields:check  # بررسی همگامی کاتالوگ فیلدها (اجباری در CI)
npm run ai:eval              # اجرای آزمون‌های ارزیابی ایجنت هوش مصنوعی
npm run deploy:function      # deploy یک Edge Function
```

---

## یادداشت برای همکاری Codex + Claude

### ارسال در KalamApp / کلام‌اپ
- وقتی کاربر گفت «این را در KalamApp / کلام‌اپ بفرست»، منظور ارسال محتوا و فایل‌ها به‌صورت چند یادداشت یا پیام سیستمی داخلی است.
- مقصد پیش‌فرض این درخواست‌ها، حساب «مجتبی جعفری» با ایمیل `fj.lyric@gmail.com` است؛ پیش از ارسال، کاربر و سازمان او را با یک query محدود و دقیق تأیید کن.
- پیام‌های سیستمی باید فقط برای همین گیرنده scope شوند؛ هرگز org-wide نباشند و شناسهٔ خام کاربر در متن پیام یا UI نمایش داده نشود.
- متن و فایل‌ها را در چند پیام کوتاه، عنوان‌دار و قابل پیگیری ارسال کن و پس از ثبت، وجود پیام‌ها و پیوست‌ها را بررسی کن.

- هر دو ابزار باید این فایل را راهنمای اصلی بدانند
- اگر Claude تغییری داد، Codex باید همان کد را ادامه دهد و نه revert کند
- اگر Codex تغییری داد، Claude همان را ادامه می‌دهد
- migration های دیتابیس: هر دو ابزار فقط فایل جدید می‌سازند

<!-- TARS-CONTEXT-BEGIN -->
For code exploration, query this project's Graphify knowledge graph before broad file searches. In PowerShell, run & "$env:USERPROFILE/.local/bin/graphify.exe" query "<focused question>" --budget 1500 --graph .tars-graphs/codex/graph.json from the project root. Read only the relevant source files afterward. Never load the entire graphify-out/graph.json into context. If the graph is missing, stale or unhelpful, use direct source search. Tars refreshes the code graph in the background while context saving is enabled.
<!-- TARS-CONTEXT-END -->
