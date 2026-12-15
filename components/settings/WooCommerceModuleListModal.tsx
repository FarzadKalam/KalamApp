import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Modal, Select, Space, Spin, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import WooCommerceSyncModal from './WooCommerceSyncModal';

type WooConnection = {
  id: string;
  name: string;
  base_url: string;
  is_active: boolean;
  sync_policy?: { products: string; customers: string; invoices: string };
};

type Props = {
  open: boolean;
  orgId: string | null;
  moduleId: string;
  onClose: () => void;
};

const WooCommerceModuleListModal: React.FC<Props> = ({ open, orgId, moduleId, onClose }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [connections, setConnections] = useState<WooConnection[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [featureDisabled, setFeatureDisabled] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const call = useCallback(async (body: Record<string, unknown>) => {
    if (!orgId) throw new Error('سازمان جاری مشخص نیست.');
    const { data, error } = await supabase.functions.invoke('external-connectors', {
      body: { ...body, orgId },
    });
    if (error) {
      let payload: { error?: string; message?: string } | null = null;
      try { payload = await error.context?.json(); } catch { /* غیر JSON */ }
      const err = new Error(payload?.message || 'ارتباط با سرویس اتصال ناموفق بود.') as Error & { code?: string };
      err.code = payload?.error;
      throw err;
    }
    if (data?.error) throw new Error(String(data.message || 'عملیات اتصال ناموفق بود.'));
    return data;
  }, [orgId]);

  useEffect(() => {
    if (!open || !orgId) return;
    let active = true;
    setLoading(true);
    setFeatureDisabled(false);
    setErrorMsg(null);
    void call({ action: 'list' })
      .then((res) => {
        if (!active) return;
        const activeStores = (res.connections || []).filter((c: WooConnection) => c.is_active);
        setConnections(activeStores);
        setSelectedId(activeStores[0]?.id || '');
      })
      .catch((err) => {
        if (!active) return;
        if ((err as { code?: string })?.code === 'plan_feature_disabled') {
          setFeatureDisabled(true);
        } else {
          setErrorMsg(toFaErrorMessage(err, 'بارگذاری فروشگاه‌های ووکامرس ناموفق بود.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [open, orgId, call]);

  if (!open) return null;

  const selectedConnection = connections.find((c) => c.id === selectedId) || null;
  const initialTab = moduleId === 'customers'
    ? 'customers'
    : moduleId === 'invoices'
      ? 'invoices'
      : 'pricing_config';

  if (selectedConnection && !loading && !featureDisabled && !errorMsg) {
    return (
      <>
        {connections.length > 1 && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[1100] bg-white dark:bg-[#1f1f1f] px-3 py-1.5 rounded-xl shadow border flex items-center gap-2" dir="rtl">
            <Typography.Text type="secondary">فروشگاه:</Typography.Text>
            <Select
              size="small"
              style={{ minWidth: 180 }}
              value={selectedId}
              options={connections.map((c) => ({ value: c.id, label: c.name }))}
              onChange={setSelectedId}
            />
          </div>
        )}
        <WooCommerceSyncModal
          connection={selectedConnection}
          initialTab={initialTab}
          onClose={onClose}
          call={call}
          onPolicySaved={(updated) => {
            setConnections((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
          }}
        />
      </>
    );
  }

  return (
    <Modal title="همگام‌سازی فروشگاه ووکامرس" open={open} onCancel={onClose} footer={null} width={540} destroyOnClose>
      <div dir="rtl" className="py-2">
        {loading && <div className="py-8 text-center"><Spin /></div>}
        {!loading && featureDisabled && (
          <Alert
            type="info"
            showIcon
            message="اتصال به وردپرس و ووکامرس در پلن این سازمان فعال نیست."
            description="این ویژگی از پلن رشد در دسترس است و مدیر سازمان می‌تواند آن را از بخش حساب بررسی کند."
          />
        )}
        {!loading && errorMsg && <Alert type="error" showIcon message={errorMsg} />}
        {!loading && !featureDisabled && !errorMsg && connections.length === 0 && (
          <Space direction="vertical" className="w-full" size="middle">
            <Alert
              type="info"
              showIcon
              message="فروشگاه ووکامرس فعالی ثبت نشده است"
              description="برای همگام‌سازی کالاها، لیست قیمت‌ها و سفارش‌ها، ابتدا فروشگاه خود را در تنظیمات اتصال اضافه و فعال کنید."
            />
            <div className="flex justify-end">
              <Button
                type="primary"
                onClick={() => {
                  onClose();
                  navigate('/settings?tab=connections');
                }}
              >
                رفتن به تنظیمات اتصالات
              </Button>
            </div>
          </Space>
        )}
      </div>
    </Modal>
  );
};

export default WooCommerceModuleListModal;
