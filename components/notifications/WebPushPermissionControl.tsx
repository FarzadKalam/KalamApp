import React, { useCallback, useEffect, useState } from 'react';
import { AndroidBatterySettings } from '../voip/AndroidPhoneBackground';
import BellOutlined from '@ant-design/icons/BellOutlined';
import CheckCircleOutlined from '@ant-design/icons/CheckCircleOutlined';
import LoadingOutlined from '@ant-design/icons/LoadingOutlined';
import SendOutlined from '@ant-design/icons/SendOutlined';
import StopOutlined from '@ant-design/icons/StopOutlined';
import Button from 'antd/es/button';
import Popover from 'antd/es/popover';
import Tooltip from 'antd/es/tooltip';
import theme from 'antd/es/theme';
import { appFeedback } from '../../utils/appFeedback';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { FEEDBACK_POLICY } from '../../utils/feedbackPolicy';
import { isNativeCapacitorApp } from '../../utils/nativeBridge';
import {
  enableNativeNotifications,
  getNativeNotificationState,
  sendNativeTestNotification,
} from '../../utils/nativeNotifications';
import {
  disableWebPush,
  enableWebPush,
  getWebPushState,
  sendSelfTestWebPush,
  type WebPushState,
} from '../../utils/webPush';

type UnifiedPushState = WebPushState | 'granted';

const STATUS_LABEL: Record<UnifiedPushState, string> = {
  unsupported: 'این دستگاه از اعلان سیستمی پشتیبانی نمی‌کند',
  unconfigured: 'زیرساخت اعلان هنوز آماده نشده است',
  denied: 'مجوز اعلان در تنظیمات دستگاه/مرورگر مسدود شده است',
  prompt: 'اعلان گوشی / مرورگر غیرفعال است',
  disabled: 'اعلان روی این دستگاه غیرفعال است',
  enabled: 'اعلان روی این دستگاه فعال است',
  granted: 'اعلان اپلیکیشن فعال است',
};

const useDevicePushController = () => {
  const isNative = isNativeCapacitorApp();
  const [state, setState] = useState<UnifiedPushState>('unsupported');
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      if (isNative) {
        const next = await getNativeNotificationState();
        setState(next === 'granted' ? 'granted' : next);
      } else {
        setState(await getWebPushState());
      }
    } finally {
      setLoading(false);
    }
  }, [isNative]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const isEnabled = state === 'enabled' || state === 'granted';
  const canEnable = state === 'prompt' || state === 'disabled';

  const enable = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    try {
      if (isNative) {
        const next = await enableNativeNotifications();
        setState(next);
        if (next === 'granted') {
          appFeedback.success({
            title: FEEDBACK_POLICY.titles.confirmed,
            description: 'اعلان‌های اپلیکیشن اندروید فعال شد.',
          });
        } else if (next === 'denied') {
          appFeedback.warning({
            title: 'مجوز اعلان داده نشد',
            description: 'از بخش تنظیمات گوشی ← برنامه‌ها ← تازه سیستم ← اعلان‌ها، مجوز را فعال کنید.',
          });
        }
      } else {
        const next = await enableWebPush();
        setState(next);
        if (next === 'enabled') {
          appFeedback.success({
            title: FEEDBACK_POLICY.titles.confirmed,
            description: 'اعلان مرورگر / PWA روی این دستگاه فعال شد.',
          });
        } else if (next === 'denied') {
          appFeedback.warning({
            title: 'مجوز اعلان مسدود است',
            description: 'از کنار نوار آدرس مرورگر، مجوز Notifications را روی Allow بگذارید.',
          });
        }
      }
    } catch (error) {
      appFeedback.error({
        title: FEEDBACK_POLICY.titles.error,
        description: toFaErrorMessage(error, 'فعال‌سازی اعلان روی این دستگاه انجام نشد.'),
      });
      await refresh();
    } finally {
      setLoading(false);
    }
  }, [isNative, loading, refresh]);

  const disable = useCallback(async () => {
    if (loading || isNative) return;
    setLoading(true);
    try {
      const next = await disableWebPush();
      setState(next);
      appFeedback.success({
        title: FEEDBACK_POLICY.titles.updated,
        description: 'اعلان مرورگر روی این دستگاه غیرفعال شد.',
      });
    } catch (error) {
      appFeedback.error({
        title: FEEDBACK_POLICY.titles.error,
        description: toFaErrorMessage(error, 'غیرفعال‌سازی اعلان انجام نشد.'),
      });
    } finally {
      setLoading(false);
    }
  }, [isNative, loading]);

  const sendTest = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    try {
      if (isNative) {
        const res = await sendNativeTestNotification();
        if (res.ok && res.via === 'fcm') {
          appFeedback.success({
            title: 'پوش Firebase ارسال شد',
            description: 'اعلان واقعی FCM از سرور برای این گوشی ارسال شد (حتی با بسته‌بودن اپ کار می‌کند).',
          });
        } else if (res.ok) {
          appFeedback.success({
            title: 'اعلان تستی محلی نمایش داده شد',
            description: 'مجوز اعلان فعال است؛ توکن FCM در حال ثبت است، چند لحظه بعد دوباره تست کنید.',
          });
        } else {
          appFeedback.warning({
            title: 'مجوز اعلان لازم است',
            description: 'ابتدا مجوز اعلان اپلیکیشن اندروید را فعال کنید.',
          });
        }
      } else {
        const res = await sendSelfTestWebPush();
        if (res.sent > 0) {
          appFeedback.success({
            title: 'اعلان تستی ارسال شد',
            description: 'پوش واقعی برای مرورگر/دستگاه شما ارسال شد.',
          });
        } else if (res.targeted === 0) {
          appFeedback.warning({
            title: 'دستگاهی ثبت نشده است',
            description: 'ابتدا دکمهٔ «فعال‌سازی اعلان» را بزنید تا این مرورگر ثبت شود.',
          });
        } else {
          appFeedback.error({
            title: 'ارسال اعلان ناموفق بود',
            description: 'ارتباط با سرویس پوش برقرار نشد؛ یک‌بار غیرفعال و دوباره فعال کنید.',
          });
        }
      }
    } catch (error) {
      appFeedback.error({
        title: FEEDBACK_POLICY.titles.error,
        description: toFaErrorMessage(error, 'ارسال اعلان تستی انجام نشد.'),
      });
    } finally {
      setTesting(false);
    }
  }, [isNative, testing]);

  return { isNative, state, loading, testing, isEnabled, canEnable, enable, disable, sendTest };
};

export const DeviceNotificationPromptBanner: React.FC = () => {
  const { token } = theme.useToken();
  const { isNative, state, loading, isEnabled, canEnable, enable } = useDevicePushController();

  if (loading || isEnabled || state === 'unsupported' || state === 'unconfigured') return null;

  const isDenied = state === 'denied';
  return (
    <div
      dir="rtl"
      className="mx-2 mt-2 flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px]"
      style={{
        borderColor: isDenied ? token.colorWarningBorder : token.colorPrimaryBorder,
        background: isDenied ? token.colorWarningBg : token.colorPrimaryBg,
        color: token.colorText,
      }}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {isDenied ? (
          <StopOutlined style={{ color: token.colorWarning, fontSize: 13 }} />
        ) : (
          <BellOutlined style={{ color: token.colorPrimary, fontSize: 13 }} />
        )}
        <span className="leading-4">
          {isDenied
            ? (isNative
              ? 'مجوز اعلان اندروید بسته است؛ از تنظیمات برنامه آن را روشن کنید.'
              : 'مجوز اعلان مرورگر مسدود است؛ از تنظیمات سایت آن را مجاز کنید.')
            : (isNative
              ? 'برای دریافت اعلان در نوار بالای گوشی، مجوز را فعال کنید.'
              : 'برای دریافت اعلان حتی هنگام بسته‌بودن مرورگر، پوش را فعال کنید.')}
        </span>
      </div>
      {canEnable ? (
        <Button
          type="primary"
          size="small"
          loading={loading}
          onClick={() => void enable()}
          className="shrink-0 !rounded-lg !text-[11px]"
        >
          فعال‌سازی
        </Button>
      ) : null}
    </div>
  );
};

const WebPushPermissionControl: React.FC = () => {
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const { isNative, state, loading, testing, isEnabled, canEnable, enable, disable, sendTest } = useDevicePushController();

  const content = (
    <div dir="rtl" className="w-60 space-y-2.5 text-xs">
      <div className="flex items-start gap-2">
        {isEnabled ? (
          <CheckCircleOutlined style={{ color: token.colorSuccess, fontSize: 15, marginTop: 2 }} />
        ) : state === 'denied' ? (
          <StopOutlined style={{ color: token.colorWarning, fontSize: 15, marginTop: 2 }} />
        ) : (
          <BellOutlined style={{ color: token.colorPrimary, fontSize: 15, marginTop: 2 }} />
        )}
        <div className="leading-5">
          <div className="font-bold">{isNative ? 'اعلان اپلیکیشن اندروید' : 'اعلان مرورگر و PWA'}</div>
          <div className="text-[11px] opacity-75">{STATUS_LABEL[state]}</div>
        </div>
      </div>
      {isNative && open && <AndroidBatterySettings />}

      {canEnable ? (
        <Button
          type="primary"
          size="small"
          block
          loading={loading}
          icon={<BellOutlined />}
          onClick={() => void enable()}
        >
          فعال‌سازی اعلان روی این دستگاه
        </Button>
      ) : null}

      {isEnabled ? (
        <div className="flex flex-col gap-1.5">
          <Button
            type="primary"
            size="small"
            block
            loading={testing}
            icon={<SendOutlined />}
            onClick={() => void sendTest()}
          >
            ارسال اعلان تستی
          </Button>
          {!isNative ? (
            <Button
              size="small"
              block
              loading={loading}
              onClick={() => void disable()}
            >
              غیرفعال‌سازی روی این مرورگر
            </Button>
          ) : null}
        </div>
      ) : null}

      {state === 'denied' ? (
        <div className="text-[11px] leading-4 opacity-80">
          {isNative
            ? 'به تنظیمات گوشی ← برنامه‌ها ← تازه سیستم ← اعلان‌ها بروید و مجوز نمایش را روشن کنید.'
            : 'روی آیکون قفل / تنظیمات کنار آدرس سایت بزنید و گزینه Notifications را روی Allow قرار دهید.'}
        </div>
      ) : null}
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomLeft"
      content={content}
    >
      <Tooltip title={STATUS_LABEL[state]}>
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-80 md:h-8 md:w-8"
          aria-label={STATUS_LABEL[state]}
          aria-pressed={isEnabled}
          style={{ color: isEnabled ? token.colorSuccess : state === 'denied' ? token.colorWarning : undefined }}
        >
          {loading ? <LoadingOutlined /> : state === 'denied' ? <StopOutlined /> : isEnabled ? <CheckCircleOutlined /> : <BellOutlined />}
        </button>
      </Tooltip>
    </Popover>
  );
};

export default WebPushPermissionControl;
