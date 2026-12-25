---
description: context بخش Notifications و Messaging — فقط وقتی روی NotificationsPopover یا فایل‌های مرتبط کار می‌کنی
paths:
  - "components/NotificationsPopover.tsx"
  - "utils/notificationViewModels.ts"
  - "utils/uiNotificationOverlayStore.ts"
  - "utils/notificationConversationRpc.ts"
  - "hooks/useNotification*.ts"
  - "hooks/use*Timeline.ts"
---

# Context: Notifications & Messaging

> مرجع اصلی: `AGENTS.md` (بخش‌های `۰.۶` پیام‌های مرکزی و `۷.۴` کنترل دسترسی سه‌لایه و واحد ارتباطات).
> راهنمای قرارداد پیام‌ها و اعلان‌های مرکزی: `docs/APP_FEEDBACK_FA.md`.

## فایل‌های کلیدی
- `components/NotificationsPopover.tsx` — کامپوننت اصلی (~8000 خط)
- `utils/uiNotificationOverlayStore.ts` — Zustand store برای overlay
- `utils/notificationViewModels.ts` — view model مکالمات
- `utils/notificationConversationRpc.ts` — RPC calls
- `hooks/useNotificationConversationList.ts` — لیست مکالمات
- `hooks/useNotificationRealtimeSync.ts` — realtime sync
- `hooks/useBotConversationTimeline.ts` — timeline bot
- `hooks/useInternalConversationTimeline.ts` — timeline داخلی
- `utils/appFeedback.ts` و `components/feedback/AppFeedbackHost.tsx` — میزبان مرکزی پیام‌های کوتاه و اعلان‌ها

## الگوهای مهم (باگ‌های قبلی)
- **Bot read state**: از `seenBotMessageIds.has(id)` استفاده کن — **نه** hardcoded `false`.
- **Mark as read**: `markNotificationEntriesRead()` باید خارج از `if (messageIds.size === 0) return` باشد.
- **Drawer close**: عملیات سنگین بعد از animation با `window.setTimeout(..., 80)`.
- **Page resume**: کلاس `page-resuming` روی body اضافه و بعد 400ms حذف شود.
- **visibilitychange**: debounce 600ms قبل از `refreshAll(false, { force: true })`.
- **دسترسی ارتباطات**: دسترسی پیامک/تماس/واتساپ/اینستاگرام/بات باید از بخش واحد دسترسی ارتباطات خوانده شود و دسترسی موازی در ماژول‌های دیگر ساخته نشود.
- **پیام‌های مرکزی**: ساخت صف مستقل با `message.useMessage` یا `notification.useNotification` ممنوع است؛ از `utils/appFeedback.ts` و `publishNativeFeedback` استفاده کن.

## Realtime
- channel مکالمه: `message-events-${convoId}`
- channel سازمانی: `org-notifications-${orgId}` (همیشه server-side filtered با `org_id`).

## احتیاط
این فایل بسیار بزرگ است (~8000 خط). قبل از ویرایش:
1. خط دقیق را با Grep پیدا کن
2. فقط آن بخش را Read کن
3. با Edit تغییر بده — هرگز کل فایل را بازنویسی نکن
