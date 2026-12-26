import React, { useEffect, useState } from 'react';
import { Alert, Button, Result } from 'antd';
import { DownloadOutlined, LogoutOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { signOutLocalSession } from '../../utils/authSession';
import {
  compareSemver,
  getNativeAppVersion,
  isNativeCapacitorApp,
  registerNativeIncomingShareHandler,
} from '../../utils/nativeBridge';
import { saveSharedInboxPayload } from '../../utils/webShareInbox';

type ReleasePayload = {
  allowed: boolean;
  release: {
    version: string;
    min_required_version?: string | null;
    download_url: string;
    release_notes?: string | null;
  } | null;
};

const NativeAppRuntimeOverlay: React.FC = () => {
  const navigate = useNavigate();
  const [state, setState] = useState<ReleasePayload | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);

  // Always wire native incoming share handler inside Capacitor.
  useEffect(() => {
    if (!isNativeCapacitorApp()) return undefined;
    return registerNativeIncomingShareHandler((payload) => {
      void saveSharedInboxPayload({
        id: `native-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: String(payload.title || ''),
        text: String(payload.text || ''),
        url: String(payload.url || ''),
        files: Array.isArray(payload.files) ? payload.files : [],
        createdAt: Date.now(),
      })
        .then((saved) => {
          navigate(`/share-target?share_id=${encodeURIComponent(saved.id)}`);
        })
        .catch(() => undefined);
    });
  }, [navigate]);

  // Inside native Android app, check plan gate and latest published APK version.
  useEffect(() => {
    if (!isNativeCapacitorApp()) return undefined;
    let active = true;
    void supabase
      .rpc('get_current_mobile_app_release', { p_platform: 'android' })
      .then(({ data, error }) => {
        if (!active || error || !data) return;
        setState({
          allowed: data.allowed === true,
          release: data.release || null,
        });
      });
    return () => {
      active = false;
    };
  }, []);

  if (!isNativeCapacitorApp() || !state) return null;

  if (!state.allowed) {
    return (
      <div className="fixed inset-0 z-[15000] flex items-center justify-center bg-slate-50 p-6 dark:bg-[#141414]" dir="rtl">
        <Result
          status="warning"
          title="اپلیکیشن اندروید روی پلن فعلی سازمان فعال نیست"
          subTitle="برای استفاده از اپلیکیشن موبایل تازه‌سیستم، لطفاً با مدیر سازمان خود هماهنگ کنید تا قابلیت «اپلیکیشن موبایل اندروید» از بخش ویژگی‌های پلن فعال شود."
          extra={[
            <Button
              key="logout"
              icon={<LogoutOutlined />}
              onClick={() => {
                void signOutLocalSession().then(() => navigate('/login', { replace: true }));
              }}
            >
              خروج از حساب کاربری
            </Button>,
          ]}
        />
      </div>
    );
  }

  const currentVersion = getNativeAppVersion();
  const latestVersion = state.release?.version;
  const minRequired = state.release?.min_required_version;
  const hasUpdate = Boolean(currentVersion && latestVersion && compareSemver(latestVersion, currentVersion) > 0);
  const forceUpdate = Boolean(currentVersion && minRequired && compareSemver(minRequired, currentVersion) > 0);

  if (!hasUpdate || (!forceUpdate && dismissedUpdate) || !state.release?.download_url) {
    return null;
  }

  return (
    <div
      dir="rtl"
      className="fixed left-3 right-3 top-2 z-[14000]"
      style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <Alert
        type={forceUpdate ? 'error' : 'info'}
        showIcon
        closable={!forceUpdate}
        onClose={() => setDismissedUpdate(true)}
        className="!rounded-2xl shadow-lg"
        message={`نسخهٔ جدید اپلیکیشن (${latestVersion}) موجود است`}
        description={state.release.release_notes || 'برای تجربهٔ بهتر و پایداری بیشتر، نسخهٔ جدید را نصب کنید.'}
        action={
          <Button
            type="primary"
            size="small"
            icon={<DownloadOutlined />}
            href={state.release.download_url}
            target="_blank"
            rel="noopener noreferrer"
          >
            دانلود آپدیت
          </Button>
        }
      />
    </div>
  );
};

export default NativeAppRuntimeOverlay;
