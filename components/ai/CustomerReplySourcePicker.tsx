import { useEffect, useState } from 'react';
import { Select, Typography } from 'antd';
import { supabase } from '../../supabaseClient';
import { MAX_CUSTOMER_REPLY_DOCUMENTS } from '../../supabase/functions/_shared/ai-customer-resources';

type Option = { value: string; label: string };

export default function CustomerReplySourcePicker({ value, onChange, disabled }: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<Option[]>([]);
  const [selectedOptions, setSelectedOptions] = useState<Option[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    if (!value.length) return;
    void supabase.from('org_documents').select('id,title').in('id', value)
      .abortSignal(controller.signal).then(({ data }) => {
        if (!controller.signal.aborted) setSelectedOptions((data || []).map(row => ({ value: row.id, label: row.title })));
      });
    return () => controller.abort();
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      const term = search.trim().slice(0, 80).replace(/[%_*\\]/g, '');
      let query = supabase.from('org_documents').select('id,title')
        .eq('status', 'active').eq('use_for_ai', true)
        .eq('allowed_user_ids', '{}').eq('allowed_role_ids', '{}')
        .order('updated_at', { ascending: false }).limit(25);
      if (term) query = query.ilike('title', `%${term}%`);
      void query.abortSignal(controller.signal).then(({ data, error: readError }) => {
        if (controller.signal.aborted) return;
        setOptions((data || []).map(row => ({ value: row.id, label: row.title })));
        setError(Boolean(readError));
        setLoading(false);
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, search]);

  const labels = new Map([...selectedOptions, ...options].map(option => [option.value, option.label]));
  const currentOptions = [...value.map(id => ({ value: id, label: labels.get(id) || 'سند انتخاب‌شده' })),
    ...options.filter(option => !value.includes(option.value))];

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <label htmlFor="customer-reply-sources" className="block text-sm font-semibold">منابع مجاز برای پاسخ به مشتری</label>
      <Typography.Text type="secondary" className="text-xs">
        فقط سندهایی را انتخاب کنید که بیان محتوای آن‌ها برای مشتری مجاز است. ایجنت در پاسخ خودکار گروه بات و مکالمهٔ تلفنی، بخش‌های مرتبط همین سندها را جست‌وجو می‌کند.
      </Typography.Text>
      <Select id="customer-reply-sources" className="w-full" mode="multiple" maxCount={MAX_CUSTOMER_REPLY_DOCUMENTS}
        disabled={disabled} value={value} options={currentOptions} onChange={onChange} loading={loading}
        showSearch filterOption={false} onSearch={setSearch} onOpenChange={setOpen}
        placeholder="جست‌وجو و انتخاب سند" notFoundContent={error ? 'دریافت سندها ناموفق بود.' : 'سند قابل انتخاب پیدا نشد.'} />
    </div>
  );
}
