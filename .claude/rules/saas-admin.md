---
description: context پنل مدیریت SaaS (تازه سیستم) — فقط وقتی روی SaasAdmin یا multi-tenant کار می‌کنی
paths:
  - "pages/SaasAdmin/**"
  - "utils/saasAdminModules.ts"
  - "utils/saasOnboarding.ts"
  - "utils/orgSaasStatus.ts"
  - "utils/hostRouting.ts"
  - "pages/SaasPortalPage.tsx"
---

# Context: SaaS Admin Panel (تازه سیستم)

> مرجع اصلی: `AGENTS.md` (بخش‌های `۷.۱`، `۷.۲`، `۷.۳` و `۸`).
> اسناد تکمیلی زنده: `docs/SAAS_WORKFLOW_RELATED_RECORDS_FA.md` و `docs/PRODUCTION_READINESS_FA.md`.

## معماری سه‌لایه و Routeها
- `/taze-system` — داشبورد SaaS Admin (فقط لایه ۱ و ۲ با مجوز `__saas_admin`)
- `/taze-system/orgs` — مدیریت سازمان‌ها، اشتراک‌ها و مصرف منابع
- `/taze-system/requests` — درخواست‌های دمو و ثبت‌نام
- `/taze-system/plans` — پلن‌ها، ویژگی‌های پلن (`plan_features`) و اتصال به کاتالوگ فروش سازمان ارائه‌دهنده

## فعال‌سازی دسترسی
```json
{ "__saas_admin": { "view": true, "edit": true, "demo_override": true } }
```
در جدول `org_roles` برای نقش مجاز در سازمان ارائه‌دهنده ثبت می‌شود. کد لایه ۳ (tenantها) هرگز به `/taze-system/*` دسترسی ندارد.

## جداول کلیدی
- مرجع کامل ساختار جاری جداول و policyها: `database_v1_bootstrap_clean.sql`.
- جداول اصلی: `organizations`، `saas_onboarding_requests`، `saas_org_settings`، `saas_plans` و جداول اتصال کاتالوگ/اشتراک/صورتحساب SaaS.

## نکات برندینگ و مسیریابی Multi-tenant
- برندینگ هر tenant از `saas_org_settings` (شامل `resolved_host`) بارگذاری می‌شود.
- `utils/hostRouting.ts`: تشخیص نوع host با `isSaasAppHost()` و `isMarketingHost()`.
- `utils/brandingRuntime.ts`: بارگذاری و اعمال برندینگ با `loadRuntimeBranding()` و `applyBrandingRuntime()`.
- هنگام تغییر پلن، ماژول یا ویژگی، جریان کاتالوگ فروش، فاکتور، پرداخت و فعال‌سازی idempotent را طبق `docs/SAAS_WORKFLOW_RELATED_RECORDS_FA.md` بررسی کن.
