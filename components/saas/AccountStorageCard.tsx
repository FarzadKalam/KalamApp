import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Modal, Progress, Skeleton, Statistic, Typography } from 'antd';
import { CloudOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';

const categories = [
  ['records', 'پیوست رکوردها'],
  ['messaging', 'پیام‌رسانی و بات‌ها'],
  ['instagram', 'اینستاگرام'],
  ['ai', 'هوش مصنوعی'],
  ['other', 'سایر فایل‌ها'],
] as const;

type StorageTotal = { bytes: number; files: number };
type StorageReport = StorageTotal & {
  unknown_sizes: number;
  categories: Partial<Record<typeof categories[number][0], StorageTotal>>;
};

const formatNumber = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });
const gibibyte = 1024 ** 3;

function formatSize(bytes: number) {
  const units = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  const index = Math.min(units.length - 1, Math.floor(Math.log2(Math.max(bytes, 1)) / 10));
  return `${formatNumber.format(bytes / 1024 ** index)} ${units[index]}`;
}

function StorageBreakdown({ limitGb }: { limitGb: number | null }) {
  const [report, setReport] = useState<StorageReport>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const { data, error } = await supabase
          .rpc('get_current_saas_storage_breakdown')
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !data) throw error ?? new Error('Missing storage usage');
        setReport(data as StorageReport);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [attempt]);

  if (failed) {
    return <Alert type="error" showIcon message="گزارش مصرف در دسترس نیست."
      action={<Button onClick={() => setAttempt((value) => value + 1)}>تلاش دوباره</Button>} />;
  }
  if (!report) return <Skeleton active aria-label="در حال دریافت گزارش مصرف" />;

  const limitBytes = limitGb === null ? null : limitGb * gibibyte;
  const percent = limitBytes ? Math.round(report.bytes * 100 / limitBytes) : 0;

  return (
    <div className="space-y-4">
      <Statistic title="فضای مصرف‌شده" value={formatSize(report.bytes)}
        suffix={<span className="text-sm">· {formatNumber.format(report.files)} فایل</span>} />
      {limitBytes ? (
        <div>
          <Progress percent={Math.min(100, percent)} status={percent >= 90 ? 'exception' : 'normal'} showInfo={false} />
          <Typography.Text type="secondary">
            {report.bytes > limitBytes
              ? `${formatSize(report.bytes - limitBytes)} بیشتر از ظرفیت پلن`
              : `${formatSize(limitBytes - report.bytes)} از ${formatSize(limitBytes)} باقی مانده`}
          </Typography.Text>
        </div>
      ) : null}
      <dl className="divide-y divide-slate-200 dark:divide-slate-700">
        {categories.map(([key, label]) => {
          const total = report.categories[key];
          return (
            <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
              <dt>{label}</dt>
              <dd className="m-0">
                {formatSize(total?.bytes ?? 0)}
                <Typography.Text type="secondary" className="ms-2">
                  {formatNumber.format(total?.files ?? 0)} فایل
                </Typography.Text>
              </dd>
            </div>
          );
        })}
      </dl>
      {report.unknown_sizes > 0 && (
        <Alert type="warning" showIcon message={`اندازهٔ ${formatNumber.format(report.unknown_sizes)} فایل در دسترس نیست.`} />
      )}
      <Typography.Text type="secondary">
        گزارش بر اساس فایل‌های قابل انتساب به این سازمان است. داده‌های دیتابیس و نسخه‌های پشتیبان جدا از فضای فایل‌ها هستند.
      </Typography.Text>
    </div>
  );
}

export default function AccountStorageCard({ limitGb }: { limitGb: number | null }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Card className="relative h-full rounded-2xl">
        <Statistic title="فضای ذخیره‌سازی" value={limitGb === null ? 'نامحدود' : formatSize(limitGb * gibibyte)}
          prefix={<CloudOutlined className="text-sky-600" />} />
        <Button type="link" className="mt-1 min-h-11 px-0 after:absolute after:inset-0 after:rounded-2xl after:content-['']"
          onClick={() => setOpen(true)}>
          مشاهدهٔ مصرف
        </Button>
      </Card>
      <Modal title="مصرف فضای سازمان" open={open} onCancel={() => setOpen(false)} footer={null}>
        {open && <StorageBreakdown limitGb={limitGb} />}
      </Modal>
    </>
  );
}
