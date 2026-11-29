import { useRef, useState } from 'react';
import { App, Button, Card, Form, Input, Space, Tag, Typography } from 'antd';
import { SUPPORT_STATUS } from '../../utils/supportTickets';
import { portalDate } from './CustomerPortalAwards';

export type PortalTicket = { id: string; code: string; subject: string; status: string; updatedAt?: string; customerName?: string };
export type PortalTicketMessage = { id: string; sender: 'customer' | 'operator'; body: string; createdAt: string };

export function PortalTicketStatus({ status }: { status: string }) {
  const label = SUPPORT_STATUS[status];
  return <Tag color={label?.color}>{label?.title || 'ثبت‌شده'}</Tag>;
}

export default function CustomerPortalTicketThread({ ticket, messages, onReply, onClose }: {
  ticket: PortalTicket;
  messages: PortalTicketMessage[];
  onReply?: (body: string, requestId: string) => Promise<void>;
  onClose?: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ body: string }>();
  const request = useRef<{ body: string; id: string }>();
  const [busy, setBusy] = useState(false);

  async function reply({ body }: { body: string }) {
    if (!onReply || busy) return;
    if (request.current?.body !== body) request.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    try {
      await onReply(body, request.current.id);
      request.current = undefined;
      form.resetFields();
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'ارسال پاسخ ناموفق بود.');
    } finally { setBusy(false); }
  }

  return (
    <Card title={ticket.subject} extra={<PortalTicketStatus status={ticket.status} />}>
      <Typography.Text type="secondary">کد پیگیری <bdi>{ticket.code}</bdi></Typography.Text>
      <div className="my-4 space-y-3">
        {messages.map((item) => (
          <Card key={item.id} size="small" className={item.sender === 'operator' ? 'ms-4' : 'me-4'}>
            <Space wrap><Typography.Text strong>{item.sender === 'operator' ? 'پشتیبانی' : 'مشتری'}</Typography.Text><Typography.Text type="secondary">{portalDate(item.createdAt)}</Typography.Text></Space>
            <Typography.Paragraph className="!mb-0 mt-2 whitespace-pre-wrap break-words">{item.body}</Typography.Paragraph>
          </Card>
        ))}
      </div>
      {ticket.status !== 'closed' && onReply && <Form form={form} layout="vertical" onFinish={reply}>
        <Form.Item name="body" label="پاسخ" rules={[{ required: true, whitespace: true, max: 8000 }]}>
          <Input.TextArea rows={3} maxLength={8000} />
        </Form.Item>
        <Button htmlType="submit" type="primary" loading={busy}>ارسال پاسخ</Button>
        {onClose && <Button className="ms-2" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await onClose(); } catch { message.error('بستن تیکت ناموفق بود.'); } finally { setBusy(false); }
        }}>بستن تیکت</Button>}
      </Form>}
    </Card>
  );
}
