import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Card, Skeleton, Space, Tag, Typography } from 'antd';
import { AndroidOutlined, CopyOutlined, DownloadOutlined, LockOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { buildQrSvgData, buildQrSvgPath } from '../../utils/simpleQrSvg';

const { Text, Title } = Typography;

type MobileReleaseInfo = {
  id?: string;
  version: string;
  min_required_version?: string | null;
  download_url: string;
  release_notes?: string | null;
  published_at?: string | null;
};

type ReleaseResponse = {
  allowed: boolean;
  platform: string;
  release: MobileReleaseInfo | null;
};

const MobileAndroidAppCard: React.FC = () => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ReleaseResponse | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const { data: res, error: rpcError } = await supabase.rpc('get_current_mobile_app_release', {
        p_platform: 'android',
      });
      if (rpcError) throw rpcError;
      setData({
        allowed: res?.allowed === true,
        platform: String(res?.platform || 'android'),
        release: res?.release || null,
      });
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const qrSvg = useMemo(() => {
    const url = String(data?.release?.download_url || '').trim();
    if (!url) return null;
    try {
      const matrix = buildQrSvgData(url);
      return { size: matrix.size, d: buildQrSvgPath(matrix) };
    } catch {
      return null;
    }
  }, [data?.release?.download_url]);

  const handleCopyLink = async () => {
    const url = String(data?.release?.download_url || '').trim();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      message.success('لینک دانلود اپلیکیشن اندروید کپی شد.');
    } catch {
      message.error('کپی لینک انجام نشد.');
    }
  };

  if (loading) {
    return (
      <Card className="rounded-2xl">
        <Skeleton active paragraph={{ rows: 2 }} />
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="rounded-2xl">
        <Alert
          type="warning"
          showIcon
          message="دریافت اطلاعات اپلیکیشن موبایل اندروید انجام نشد."
          action={<Button size="small" onClick={() => void load()}>تلاش دوباره</Button>}
        />
      </Card>
    );
  }

  if (!data?.allowed) {
    return (
      <Card className="rounded-2xl border-slate-200 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-xl text-slate-400 dark:bg-white/10 dark:text-slate-500">
              <LockOutlined />
            </span>
            <div>
              <Title level={5} className="!m-0">اپلیکیشن موبایل اندروید</Title>
              <Text type="secondary" className="text-xs">
                این قابلیت روی پلن فعلی سازمان فعال نیست. می‌توانید از بخش «ویژگی‌های پلن» آن را فعال کنید.
              </Text>
            </div>
          </div>
          <Tag>غیرفعال در پلن فعلی</Tag>
        </div>
      </Card>
    );
  }

  const release = data.release;

  return (
    <Card className="rounded-2xl border-emerald-300/70 bg-gradient-to-l from-emerald-50/80 to-white dark:border-emerald-500/30 dark:from-emerald-950/30 dark:to-[#1c1c1f]">
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-xl text-emerald-600 dark:text-emerald-400">
              <AndroidOutlined />
            </span>
            <Title level={5} className="!m-0">اپلیکیشن موبایل اندروید تازه‌سیستم</Title>
            {release?.version ? (
              <Tag color="green" className="!m-0">نسخه {release.version}</Tag>
            ) : (
              <Tag color="blue" className="!m-0">فعال در پلن</Tag>
            )}
          </div>

          {release?.download_url ? (
            <>
              <Text type="secondary" className="block text-xs leading-6">
                برای دریافت اعلان‌های آنی، تماس VoIP پایدار و اشتراک‌گذاری مستقیم فایل‌ها از سایر برنامه‌های گوشی، اپلیکیشن بومی اندروید را نصب کنید.
              </Text>
              {release.release_notes ? (
                <div className="rounded-xl border border-emerald-200/70 bg-white/70 px-3 py-2 text-xs leading-6 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
                  {release.release_notes}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="primary"
                  icon={<DownloadOutlined />}
                  href={release.download_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  دانلود فایل نصب اندروید (APK)
                </Button>
                <Button icon={<CopyOutlined />} onClick={() => void handleCopyLink()}>
                  کپی لینک دانلود
                </Button>
                {release.published_at ? (
                  <Text type="secondary" className="text-[11px]">
                    انتشار: {new Date(release.published_at).toLocaleDateString('fa-IR')}
                  </Text>
                ) : null}
              </div>
            </>
          ) : (
            <Alert
              type="info"
              showIcon
              className="mt-2 !rounded-xl"
              message="دسترسی اپلیکیشن اندروید برای سازمان شما فعال است"
              description="به‌محض انتشار اولین فایل نصب رسمی از پنل مدیریت تازه‌سیستم، لینک دانلود مستقیم و کد QR همین‌جا نمایش داده می‌شود."
            />
          )}
        </div>

        {qrSvg ? (
          <div className="flex shrink-0 flex-col items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-white/15">
            <svg
              width="124"
              height="124"
              viewBox={`-2 -2 ${qrSvg.size + 4} ${qrSvg.size + 4}`}
              role="img"
              aria-label="کد QR دانلود اپلیکیشن اندروید"
              shapeRendering="crispEdges"
            >
              <rect x="-2" y="-2" width={qrSvg.size + 4} height={qrSvg.size + 4} fill="#ffffff" />
              <path d={qrSvg.d} fill="#111827" />
            </svg>
            <Space size={4}>
              <Text className="!text-[11px] !font-bold !text-slate-700">اسکن با دوربین گوشی</Text>
            </Space>
          </div>
        ) : null}
      </div>
    </Card>
  );
};

export default MobileAndroidAppCard;
