import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Empty, List, Space, Spin, Typography } from 'antd';
import { Link, useSearchParams } from 'react-router-dom';
import CustomerPortalTicketThread, { PortalTicketStatus, type PortalTicket, type PortalTicketMessage } from '../components/customerPortal/CustomerPortalTicketThread';
import { supabase } from '../supabaseClient';
import { getSelectedOrganizationId } from '../utils/organizationContext';
import { fetchCurrentUserRoleContext } from '../utils/permissions';
import { CUSTOMER_PORTAL_TICKETS_PERMISSION } from '../utils/customerPortal';
import { toFaErrorMessage } from '../utils/errorMessageFa';

async function requestTickets<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc('manage_customer_portal_tickets', { p_action: action, p_data: payload });
  if (error) throw new Error(toFaErrorMessage(error, 'انجام درخواست تیکت ناموفق بود.'));
  return data as T;
}

function TicketInbox() {
  const { message } = App.useApp();
  const [query] = useSearchParams();
  const id = query.get('ticket');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<PortalTicket[]>([]);
  const [ticket, setTicket] = useState<PortalTicket>();
  const [messages, setMessages] = useState<PortalTicketMessage[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((old) => old + 1);

  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    setTicket(undefined);
    void Promise.all([fetchCurrentUserRoleContext(supabase), id
      ? requestTickets<{ ticket: PortalTicket; messages: PortalTicketMessage[] }>('thread', { id })
      : requestTickets<PortalTicket[]>('list', { skip: page * 30 })]).then(([context, data]) => {
      if (!active) return;
      setCanEdit(context.permissions?.[CUSTOMER_PORTAL_TICKETS_PERMISSION]?.edit === true);
      if (Array.isArray(data)) setItems(data);
      else { setTicket(data.ticket); setMessages(data.messages); }
    }).catch((failure) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [id, page, revision]);

  return <main className="mx-auto max-w-4xl space-y-4 p-4">
    <div className="flex items-center justify-between"><Typography.Title level={3} className="!mb-0">تیکت‌های مشتریان</Typography.Title><Button onClick={refresh}>بروزرسانی</Button></div>
    {id && <Link to="/customer-portal-tickets">بازگشت به تیکت‌ها</Link>}
    {busy ? <Spin /> : error ? <Alert type="warning" showIcon message={error} /> : ticket ? <CustomerPortalTicketThread key={ticket.id}
      ticket={ticket} messages={messages} onReply={canEdit ? async (body, requestId) => {
        await requestTickets('reply', { id, body, requestId });
        message.success('پاسخ ثبت شد.');
        refresh();
      } : undefined} onClose={canEdit ? async () => { await requestTickets('close', { id }); refresh(); } : undefined} /> :
      <Card><List dataSource={items.slice(0, 30)} locale={{ emptyText: <Empty description="تیکتی دریافت نشده است." /> }}
        renderItem={(item) => <List.Item extra={<PortalTicketStatus status={item.status} />}>
          <List.Item.Meta title={<Link to={`/customer-portal-tickets?ticket=${item.id}`}>{item.subject}</Link>} description={`${item.customerName || 'مشتری گرامی'} · ${item.code}`} />
        </List.Item>} />
        <Space>{page > 0 && <Button onClick={() => setPage(page - 1)}>قبلی</Button>}{items.length > 30 && <Button onClick={() => setPage(page + 1)}>بعدی</Button>}</Space>
      </Card>}
  </main>;
}

export default function CustomerPortalTicketsPage() {
  const orgId = getSelectedOrganizationId();
  return <TicketInbox key={orgId || 'active'} />;
}
