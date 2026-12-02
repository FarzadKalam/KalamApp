import { Button, Tag, Typography, theme } from 'antd';
import { CalendarOutlined, EditOutlined, GiftOutlined, PercentageOutlined, PlusOutlined, TeamOutlined, WalletOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

type PlanCardProps = {
  name: string;
  kind: string;
  kindLabel: string;
  active: boolean;
  schedule: string;
  rewards: Array<{ title: string; detail?: string }>;
  onEdit?: () => void;
};

export function CustomerClubPlanCard({ name, kind, kindLabel, active, schedule, rewards, onEdit }: PlanCardProps) {
  const { token } = theme.useToken();
  const styles: Record<string, { color: string; background: string; icon: ReactNode }> = {
    referral: { color: token.colorInfoText, background: token.colorInfoBg, icon: <TeamOutlined /> },
    birthday: { color: token.colorErrorText, background: token.colorErrorBg, icon: <GiftOutlined /> },
    cashback: { color: token.colorSuccessText, background: token.colorSuccessBg, icon: <WalletOutlined /> },
    first_purchase: { color: token.colorWarningText, background: token.colorWarningBg, icon: <GiftOutlined /> },
    invoice_discount: { color: token.colorPrimaryText, background: token.colorPrimaryBg, icon: <PercentageOutlined /> },
  };
  const appearance = styles[kind] || styles.birthday;

  return (
    <article className="flex min-h-60 min-w-0 flex-col overflow-hidden rounded-2xl border" style={{ borderColor: token.colorBorderSecondary, background: token.colorBgContainer }}>
      <div className="p-4" style={{ color: appearance.color, background: appearance.background }}>
        <div className="flex items-start justify-between gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl text-lg" style={{ background: token.colorBgContainer }} aria-hidden>{appearance.icon}</span>
          {onEdit && <Button type="text" icon={<EditOutlined />} aria-label={`ویرایش ${name}`} onClick={onEdit} />}
        </div>
        <div className="mt-3 text-xs font-medium">{kindLabel}</div>
        <Typography.Title level={4} className="!mb-0 !mt-1 break-words">{name}</Typography.Title>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Typography.Text type="secondary" className="inline-flex min-w-0 items-start gap-2 text-xs"><CalendarOutlined className="mt-0.5" />{schedule}</Typography.Text>
          <Tag color={active ? 'success' : 'default'} className="!m-0">{active ? 'فعال' : 'غیرفعال'}</Tag>
        </div>
        {rewards.length > 0 && <ul aria-label="پاداش‌های طرح" className="mt-1 space-y-2 border-t pt-3" style={{ borderColor: token.colorBorderSecondary }}>
          {rewards.map((reward, index) => (
            <li key={index} className="flex min-w-0 items-start gap-2 text-sm">
              <GiftOutlined className="mt-1 shrink-0" style={{ color: appearance.color }} />
              <div className="min-w-0 break-words">
                <div>{reward.title}</div>
                {reward.detail && <Typography.Text type="secondary" className="text-xs">{reward.detail}</Typography.Text>}
              </div>
            </li>
          ))}
        </ul>}
      </div>
    </article>
  );
}

export function AddCustomerClubPlanCard({ onClick }: { onClick: () => void }) {
  const { token } = theme.useToken();
  return <button type="button" onClick={onClick}
    className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-5 hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 sm:col-start-2 xl:col-start-3 2xl:col-start-4"
    style={{ color: token.colorPrimaryText, background: token.colorPrimaryBg, borderColor: token.colorPrimaryBorder, outlineColor: token.colorPrimary }}>
    <span aria-hidden className="flex size-12 items-center justify-center rounded-full text-xl" style={{ background: token.colorBgContainer }}><PlusOutlined /></span>
    <span className="font-semibold">افزودن طرح جدید</span>
  </button>;
}
