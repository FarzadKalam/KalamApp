import { useEffect, useState } from 'react';
import { App, Button, Dropdown, Empty, Modal, Spin } from 'antd';
import { DeleteOutlined, MoreOutlined, StopOutlined } from '@ant-design/icons';
import { supabase } from '../../../supabaseClient';
import { BOT_CHANNEL_LABELS_FA, isBotChannel } from '../../../utils/botPlatform';
import { toFaErrorMessage } from '../../../utils/errorMessageFa';

type InboxAction = 'block' | 'unblock' | 'remove';

async function changeInboxState(threadId: string, action: InboxAction) {
  const { error } = await supabase.rpc('kalam_set_bot_direct_inbox_state', {
    p_thread_id: threadId, p_action: action,
  });
  if (error) throw error;
}

export function BotDirectInboxActions({ threadId, canBlock, canRemove, onChanged }: {
  threadId: string;
  canBlock: boolean;
  canRemove: boolean;
  onChanged: () => void;
}) {
  const { modal, message } = App.useApp();
  const items = [
    ...(canRemove ? [{ key: 'remove', label: 'حذف از صندوق', icon: <DeleteOutlined />, danger: true }] : []),
    ...(canBlock ? [{ key: 'block', label: 'مسدود کردن مخاطب بات', icon: <StopOutlined />, danger: true }] : []),
  ];
  if (!threadId || !items.length) return null;

  return (
    <Dropdown trigger={['click']} menu={{ items, onClick: ({ key }) => {
      const isBlock = key === 'block';
      modal.confirm({
        title: isBlock ? 'مخاطب بات مسدود شود؟' : 'گفتگو از صندوق حذف شود؟',
        content: isBlock
          ? 'پیام‌های تازهٔ این مخاطب در این کانال دریافت نمی‌شوند. از فهرست مسدودشده‌ها می‌توانید آن را برگردانید.'
          : 'گفتگو از صندوق سازمان برداشته می‌شود. با پیام تازه دوباره ظاهر می‌شود و سابقهٔ گفتگو حفظ می‌شود.',
        okText: isBlock ? 'مسدود کردن' : 'حذف از صندوق',
        cancelText: 'انصراف',
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            await changeInboxState(threadId, isBlock ? 'block' : 'remove');
            onChanged();
            message.success(isBlock ? 'مخاطب بات مسدود شد.' : 'گفتگو از صندوق حذف شد.');
          } catch (error) {
            message.error(toFaErrorMessage(error, 'تغییر وضعیت گفتگو ناموفق بود.'));
            throw error;
          }
        },
      });
    } }}>
      <Button type="text" shape="circle" aria-label="مدیریت گفت‌وگوی بات" icon={<MoreOutlined />} />
    </Dropdown>
  );
}

type BlockedThread = { id: string; channel_type: string; display_name?: string; username?: string };
const PAGE_SIZE = 25;

export function BlockedBotDirectInbox({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const { message } = App.useApp();
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<BlockedThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void supabase.rpc('kalam_list_blocked_bot_direct_threads', { p_offset: page * PAGE_SIZE })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setRows(Array.isArray(data) ? data : []);
        setFailed(Boolean(error));
        setLoading(false);
      });
    return () => controller.abort();
  }, [page, revision]);

  async function unblock(id: string) {
    setPending(id);
    try {
      await changeInboxState(id, 'unblock');
      if (page > 0 && rows.length === 1) setPage(value => value - 1);
      setRevision(value => value + 1);
      onChanged();
      message.success('مسدودی مخاطب برداشته شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'رفع مسدودی انجام نشد.'));
    } finally {
      setPending(null);
    }
  }

  return (
    <Modal open title="مخاطبان مسدودشدهٔ بات" footer={null} onCancel={onClose}>
      {loading ? <Spin aria-label="در حال دریافت فهرست" /> : failed
        ? <Button onClick={() => setRevision(value => value + 1)}>خطا در دریافت فهرست، تلاش دوباره</Button>
        : rows.length === 0 ? <Empty description="مخاطب مسدودشده‌ای در این صفحه نیست." />
        : <ul className="m-0 list-none space-y-2 p-0">{rows.slice(0, PAGE_SIZE).map(row => (
          <li key={row.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate">{row.username ? `@${row.username.replace(/^@+/, '')}` : row.display_name || 'مخاطب بات'}</div>
              <div className="text-xs text-slate-500">{isBotChannel(row.channel_type) ? BOT_CHANNEL_LABELS_FA[row.channel_type] : 'بات'}</div>
            </div>
            <Button loading={pending === row.id} disabled={pending !== null} onClick={() => void unblock(row.id)}>رفع مسدودی</Button>
          </li>
        ))}</ul>}
      <div className="mt-3 flex flex-wrap gap-2">
        {page > 0 && <Button disabled={loading || Boolean(pending)} onClick={() => setPage(value => value - 1)}>صفحهٔ قبل</Button>}
        {rows.length > PAGE_SIZE && <Button disabled={loading || Boolean(pending)} onClick={() => setPage(value => value + 1)}>صفحهٔ بعد</Button>}
      </div>
    </Modal>
  );
}
