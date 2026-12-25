# راهنمای آماده‌سازی Production — KalamApp / تازه‌سیستم

این سند اقدامات عملی انجام‌شده در مخزن، بخش مدیریت سادهٔ بکاپ در پنل تازه‌سیستم و مراحل دستی/اجرایی باقی‌مانده روی سرور را ثبت می‌کند.

---

## ۱. اقدامات انجام‌شده در مخزن

| حوزه | تغییر | فایل |
|---|---|---|
| **امنیت Compose** | حذف خطوط کامنت‌شدهٔ کلیدهای قبلی S3 و بایند پیش‌فرض پورت‌های `5432` و `6543` روی `127.0.0.1` (`DB_BIND_ADDRESS`) | `docker-compose.yml` |
| **محدودیت منابع** | افزودن `mem_limit` و `cpus` قابل تنظیم با متغیر محیطی برای همهٔ سرویس‌های Docker Compose | `docker-compose.yml` |
| **Rate Limiting** | قالب آمادهٔ Nginx برای مسیرهای `auth/v1/otp`، `auth/v1/token`، `invoice-otp`، `send-sms`، webhookها و `rest/v1` | `ops/nginx/rate-limiting.conf` |
| **بکاپ دیتابیس** | اسکریپت بکاپ روزانه با `pg_dump -Fc`، چک‌سام SHA-256، نگهداری محلی، آپلود اختیاری به S3/rclone، فایل وضعیت و هشدار بله | `scripts/backup-postgres.sh` و `ops/backup.env.example` |
| **آزمایش بازیابی** | تست Restore روی دیتابیس موقت و ایزوله با بررسی چک‌سام و حذف خودکار دیتابیس موقت | `scripts/test-backup-restore.sh` |
| **نگهداری لاگ `_analytics`** | پاک‌سازی لاگ‌های قدیمی‌تر از ۶۰ روز (پیش‌فرض `--dry-run`) | `scripts/prune-analytics-logs.sh` |
| **پنل سادهٔ بکاپ و بازیابی** | صفحهٔ **`/taze-system/backups`** ویژهٔ `__saas_admin` با دکمهٔ «گرفتن بکاپ همین الان»، «تست امن» و «بازگردانی» با تأیید `RESTORE` و بکاپ ایمنی پیش از بازگردانی | `pages/SaasAdmin/SaasAdminBackups.tsx`، `database_v1_phase675_system_backups.sql` و `scripts/backup-worker.sh` |
| **پایش RAM / CPU / تازگی بکاپ** | افزودن بررسی مصرف RAM، بار CPU (اختیاری) و تازگی آخرین بکاپ به watchdog | `scripts/server-health-watchdog.sh` و `ops/monitor.env.example` |
| **نصب خودکار روی سرور (GitHub Actions)** | workflow دستی برای نصب اسکریپت‌ها، worker، cron و به‌روزرسانی watchdog با secrets موجود GitHub | `.github/workflows/install-server-maintenance.yml` |
| **محیط Staging و Load Test** | فایل Compose مجزا، قالب Nginx غیرقابل ایندکس (`noindex`)، اسکریپت `k6` و workflow دستی اجرای آن | `docker-compose.staging.yml`، `ops/nginx/staging.conf.example`، `tests/load/k6-smoke-and-load.js` و `.github/workflows/k6-load-test.yml` |

---

## ۲. مدیریت سادهٔ بکاپ‌ها از داخل پنل

پس از استقرار **فرانت‌اند**، **مایگریشن `database_v1_phase675_system_backups.sql`** و اجرای workflow **«Install server maintenance and backup scripts»**:

1. وارد پنل مدیریت **تازه سیستم** شوید و منوی **«بکاپ و بازیابی»** (`/taze-system/backups`) را باز کنید.
2. بکاپ‌های شبانه به‌صورت خودکار ظرف یک دقیقه توسط `kalamapp-backup-worker` در لیست نمایش داده می‌شوند.
3. با یک کلیک می‌توانید:
   - **گرفتن بکاپ همین الان** (ثبت درخواست دستی)
   - **تست امن** (بازیابی روی دیتابیس موقت بدون دست‌زدن به داده‌های زنده)
   - **بازگردانی** (نیازمند تایپ `RESTORE` و گرفتن خودکار بکاپ ایمنی پیش از بازگردانی)

---

## ۳. استقرار و مراحل دستی باقی‌مانده

1. **امنیت فوری (دستی):**
   - کلیدهای قبلی S3/ParsPack که در تاریخچهٔ `docker-compose.yml` بوده‌اند را **Rotate/Revoke** کنید.
   - کلید خصوصی ردیابی‌شده در `.ssh-control/kalamapp-monitor-ed25519` را روی سرور **Revoke/Rotate** کرده و از git خارج کنید.
2. **استقرار اسکریپت‌های نگهداری روی سرور:**
   - پس از push روی `main`، workflow دستی `Install server maintenance and backup scripts` را در GitHub Actions اجرا کنید (به‌صورت پیش‌فرض cron بکاپ، تست هفتگی Restore و worker دقیقه‌ای را نصب می‌کند و فایل `/etc/kalamapp-backup.env` موجود را بازنویسی نمی‌کند).
   - روی سرور، در `/etc/kalamapp-monitor.env` مقدار `MONITOR_HEARTBEAT_URL` بیرونی و `MONITOR_BACKUP_STATUS_FILE=/var/lib/kalamapp-monitor/last-backup.status` را تنظیم کنید.
   - پیش از فعال‌سازی cron پاک‌سازی لاگ، یک‌بار `sudo /usr/local/sbin/kalamapp-prune-analytics-logs --dry-run` را اجرا و خروجی را بررسی کنید.
3. **استقرار UI و مایگریشن ۶۷۵:**
   - `database_v1_phase675_system_backups.sql` را روی دیتابیس اعمال و فرانت‌اند را از مسیر معمول (`CI-CD` با `deploy=true`) منتشر کنید.
4. **Staging و Load Test:**
   - روی سرور/VPS مجزا، با `.env.staging` جداگانه، `docker-compose.staging.yml` و `ops/nginx/staging.conf.example` محیط Staging را بالا بیاورید.
   - سپس workflow `Run k6 smoke or load test` را با آدرس Staging و پروفایل `smoke` (و بعد `load`) اجرا کنید.
5. **Rate Limiting در Nginx:**
   - دستورهای `ops/nginx/rate-limiting.conf` را به Nginx سرور اضافه و پس از `nginx -t && systemctl reload nginx` خطاهای `429` را پایش کنید.
