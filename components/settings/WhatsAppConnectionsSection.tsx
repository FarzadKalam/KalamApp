import React, { useEffect, useState } from 'react';
import { Button, Modal, Space, Tag } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../supabaseClient';
import { fetchCurrentUserRoleContext } from '../../utils/permissions';
import { hasCurrentOrgPlanFeature } from '../../utils/saasPlanFeatures';
import { appFeedback } from '../../utils/appFeedback';
import { getSelectedOrganizationId } from '../../utils/organizationContext';

async function invoke(action: string) {
  const { data, error } = await supabase.functions.invoke('whatsapp-inbox', { body: { action } });
  if (error || data?.error) throw new Error(data?.error || 'ارتباط با سرویس واتساپ برقرار نشد.');
  return data as { status?: string; qr?: string };
}

export default function WhatsAppConnectionsSection() {
  const [pairing, setPairing] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const queryClient = useQueryClient();
  const access = useQuery({
    queryKey: ['whatsapp-inbox', 'settings-access', getSelectedOrganizationId()],
    queryFn: async () => {
      const [context, plan] = await Promise.all([fetchCurrentUserRoleContext(supabase), hasCurrentOrgPlanFeature('whatsapp_inbox', { defaultEnabled: false })]);
      if (!plan || !context?.orgId) return null;
      const permission = await supabase.rpc('kalam_can_manage_whatsapp_connection');
      return permission.data === true ? context.orgId : null;
    },
  });
  const queryKey = ['whatsapp-inbox', 'connection', access.data];
  const connection = useQuery({ queryKey, queryFn: () => invoke('status'), enabled: Boolean(access.data), refetchInterval: pairing ? 3000 : false });
  const state = connection.data?.status;
  const qr = useQuery({
    queryKey: ['whatsapp-inbox', 'qr', access.data],
    queryFn: () => invoke('qr'),
    enabled: Boolean(access.data && pairing && state === 'SCAN_QR_CODE'),
    refetchInterval: 6000,
    cacheTime: 0,
  });
  useEffect(() => { if (state === 'WORKING') setPairing(false); }, [state]);
  const change = useMutation({
    mutationFn: invoke,
    onSuccess: async (_, action) => {
      setPairing(action === 'connect');
      setConfirmDisconnect(false);
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (error: Error) => appFeedback.error(error.message),
  });
  if (access.isLoading) return <p>در حال بررسی دسترسی واتساپ…</p>;
  if (access.isError) return <p>بررسی دسترسی واتساپ ناموفق بود.</p>;
  if (!access.data) return <p>اتصال واتساپ به بستهٔ فعال و مجوز مدیریت اتصالات نیاز دارد.</p>;
  return (
    <div className="space-y-3">
      <p>یک شمارهٔ واتساپ به صندوق همین سازمان وصل کنید. این اتصال آزمایشی است و ممکن است به اسکن دوباره نیاز داشته باشد.</p>
      <Space wrap>
        <Tag color={state === 'WORKING' ? 'green' : 'default'}>{state === 'WORKING' ? 'متصل' : 'اتصال غیرفعال'}</Tag>
        {state === 'WORKING'
          ? <Button danger onClick={() => setConfirmDisconnect(true)}>قطع اتصال</Button>
          : <Button type="primary" loading={change.isLoading || connection.isLoading} onClick={() => change.mutate('connect')}>اتصال شماره</Button>}
        {connection.isError ? <Button onClick={() => void connection.refetch()}>تلاش دوباره</Button> : null}
      </Space>
      <Modal open={pairing} title="پیوند واتساپ" footer={null} destroyOnClose onCancel={() => setPairing(false)}>
        <p>در واتساپ گوشی «دستگاه‌های متصل» و سپس «پیوند دستگاه» را باز کنید و کد را اسکن کنید.</p>
        {state === 'SCAN_QR_CODE' && qr.data?.qr
          ? <img src={qr.data.qr} alt="کد پیوند دستگاه واتساپ" width={240} height={240} className="mx-auto" />
          : <p role="status">{state === 'FAILED' || state === 'PASSKEY_REQUIRED' ? 'پیوند کامل نشد. از شمارهٔ آزمایشی دیگری استفاده کنید یا دوباره تلاش کنید.' : 'در حال دریافت کد اتصال…'}</p>}
        {state === 'FAILED' ? <Button onClick={() => change.mutate('connect')}>دریافت کد تازه</Button> : null}
      </Modal>
      <Modal open={confirmDisconnect} title="قطع اتصال واتساپ" okText="قطع اتصال" cancelText="انصراف"
        confirmLoading={change.isLoading} onOk={() => change.mutate('disconnect')} onCancel={() => setConfirmDisconnect(false)}>
        <p>ارسال و دریافت تازه متوقف می‌شود. تاریخچهٔ صندوق همچنان در دسترس کاربران مجاز است.</p>
      </Modal>
    </div>
  );
}
