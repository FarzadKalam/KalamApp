import { App, Button, Card, Empty, Space, Tag, Typography } from 'antd';
import { CopyOutlined, GiftOutlined } from '@ant-design/icons';
import { safeJalaliFormat, toPersianNumber } from '../../utils/persianNumberFormatter';

export type PortalAward = {
  id: string;
  title: string;
  instructions: string;
  kind: 'credit' | 'discount' | 'gift';
  status: 'available' | 'used' | 'expired' | 'revoked';
  value?: number;
  remaining?: number;
  expiresAt?: string;
  discountType?: 'percent' | 'amount';
  code?: string;
};

const states = {
  available: { label: 'قابل استفاده', color: 'green' },
  used: { label: 'مصرف‌شده', color: 'default' },
  expired: { label: 'منقضی', color: 'orange' },
  revoked: { label: 'لغوشده', color: 'red' },
};

export function portalDate(value?: string) {
  return value ? toPersianNumber(safeJalaliFormat(value, 'YYYY/MM/DD')) : '';
}

export function portalAmount(value: number, currency?: string) {
  return `${new Intl.NumberFormat('fa-IR').format(value)}${currency ? ` ${currency}` : ''}`;
}

export default function CustomerPortalAwards({ awards, currency }: { awards: PortalAward[]; currency?: string }) {
  const { message } = App.useApp();
  if (!awards.length) return <Empty description="پاداشی در این بخش ندارید." />;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {awards.map((award) => (
        <Card key={award.id} size="small">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Space align="start"><GiftOutlined /><Typography.Text strong>{award.title}</Typography.Text></Space>
            <Tag color={states[award.status].color}>{states[award.status].label}</Tag>
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {award.value != null && <><dt>ارزش پاداش</dt><dd>{award.discountType === 'percent' ? `${toPersianNumber(award.value)}٪` : portalAmount(award.value, currency)}</dd></>}
            {award.remaining != null && award.status === 'available' && award.remaining !== award.value && <><dt>ماندهٔ قابل استفاده</dt><dd>{portalAmount(award.remaining, currency)}</dd></>}
            <dt>مهلت</dt><dd>{portalDate(award.expiresAt) || 'بدون تاریخ انقضا'}</dd>
          </dl>
          {award.instructions && <Typography.Paragraph className="whitespace-pre-line !mb-2">{award.instructions}</Typography.Paragraph>}
          {award.code && <Button icon={<CopyOutlined />} className="min-h-11" onClick={async () => {
            try { await navigator.clipboard.writeText(award.code!); message.success('کد تخفیف کپی شد.'); }
            catch { message.error('کپی کد ناموفق بود.'); }
          }}>کپی کد <bdi dir="ltr">{award.code}</bdi></Button>}
        </Card>
      ))}
    </div>
  );
}
