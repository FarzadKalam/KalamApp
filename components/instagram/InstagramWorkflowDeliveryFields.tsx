import { Input, Switch } from 'antd';
import AdaptiveSelectField from '../AdaptiveSelectField';
import InstagramAttachmentsField from './InstagramAttachmentsField';

export default function InstagramWorkflowDeliveryFields({ config, onChange, disabled, showcases }: {
  config: Record<string, any>; onChange: (patch: Record<string, any>) => void; disabled?: boolean;
  showcases: Array<{ value: string; label: string }>;
}) {
  return <div className="space-y-3">
    <AdaptiveSelectField allowClear value={config.showcase_id || undefined} options={showcases} disabled={disabled}
      onChange={value => onChange({ showcase_id: value || '' })} placeholder="انتخاب ویترین یا کارت (اختیاری)" pickerTitle="ویترین‌ها و کارت‌های اینستاگرام" />
    <InstagramAttachmentsField value={config.instagram_attachments || []} onChange={value => onChange({ instagram_attachments: value })} disabled={disabled} />
    <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <div className="flex items-center justify-between gap-3"><span className="font-medium">درخواست فالو و سپس ارسال پاسخ</span><Switch disabled={disabled}
        aria-label="ارسال پس از تأیید فالو" checked={config.instagram_require_follow === true} onChange={value => onChange({ instagram_require_follow: value })} /></div>
      {config.instagram_require_follow ? <div className="mt-3 space-y-2">
        <label className="block text-xs">متن درخواست فالو<Input.TextArea rows={3} disabled={disabled} value={config.instagram_follow_prompt || ''} onChange={event => onChange({ instagram_follow_prompt: event.target.value })} placeholder="برای دریافت پاسخ، پیج را دنبال کنید و سپس دکمهٔ بررسی را بزنید." /></label>
        <div className="grid gap-2 sm:grid-cols-2"><label className="block text-xs">عنوان دکمهٔ پیج<Input disabled={disabled} maxLength={20} value={config.instagram_follow_page_title || ''} placeholder="مشاهدهٔ پیج" onChange={event => onChange({ instagram_follow_page_title: event.target.value })} /></label>
          <label className="block text-xs">عنوان دکمهٔ بررسی<Input disabled={disabled} maxLength={20} value={config.instagram_follow_check_title || ''} placeholder="فالو کردم؛ بررسی کن" onChange={event => onChange({ instagram_follow_check_title: event.target.value })} /></label></div>
        <div className="text-xs leading-5 text-slate-500">پس از تأیید فالو، متن اصلی، کارت و پیوست‌ها ارسال می‌شوند. برای کامنت، ابتدا یک پاسخ خصوصی مجاز ارسال می‌شود؛ ادامه به پاسخ یا کلیک مخاطب نیاز دارد.</div>
      </div> : null}
    </div>
  </div>;
}
