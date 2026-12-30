
import { useEffect, useState } from 'react';
import { Button, Checkbox, Dropdown, Input, Modal, Tooltip } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined, HistoryOutlined, HolderOutlined, MoreOutlined, PlusOutlined, UserOutlined } from '@ant-design/icons';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { supabase } from '../../supabaseClient';
import { fetchAssigneeDirectory } from '../../utils/referenceData';
import { getSelectedOrganizationId } from '../../utils/organizationContext';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import ProfileAvatar from '../common/ProfileAvatar';
import ChecklistPresetPicker from './ChecklistPresetPicker';

type HistoryEntry = {
  at: string;
  by?: string;
  name?: string;
  changes: string[];
  old_title?: string;
  new_title?: string;
  old_assignee?: string;
  new_assignee?: string;
};

type Row = {
  id: string;
  title: string;
  checked?: boolean;
  assignee_user_id?: string | null;
  completed_by?: string | null;
  completed_by_name?: string | null;
  completed_at?: string | null;
  history?: HistoryEntry[];
};
type Props = {
  value: unknown;
  onChange?: (rows: Row[]) => void;
  disabled?: boolean;
  plan?: boolean;
  summary?: boolean;
};
type DirectoryUser = Awaited<ReturnType<typeof fetchAssigneeDirectory>>['users'][number];

export function readTaskChecklist(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((row): row is Row => Boolean(row && typeof row.id === 'string' && typeof row.title === 'string'))
    : [];
}

const timestamp = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'short', timeStyle: 'short',
});
const countFormat = new Intl.NumberFormat('fa-IR');
const limit = 100;
const historyLabels: Record<string, string> = {
  created: 'ردیف اضافه شد',
  title: 'عنوان تغییر کرد',
  assignee: 'مسئول تغییر کرد',
  position: 'جایگاه تغییر کرد',
  completed: 'ردیف تکمیل شد',
  reopened: 'ردیف دوباره باز شد',
};

type ChecklistRowProps = {
  row: Row;
  person?: DirectoryUser;
  editable: boolean;
  plan?: boolean;
  index: number;
  count: number;
  onPatch: (patch: Partial<Row>) => void;
  onAssign: () => void;
  onHistory: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
};

function ChecklistRow({ row, person, editable, plan, index, count, onPatch, onAssign, onHistory, onMove, onRemove }: ChecklistRowProps) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: row.id, disabled: !editable,
  });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(row.title);
  const time = row.checked && row.completed_at ? new Date(row.completed_at) : null;
  const personId = row.checked ? row.completed_by : row.assignee_user_id;
  const personName = person?.full_name || (row.checked && row.completed_by_name) || 'کاربر سازمان';
  const showMenu = editable || Boolean(row.history?.length);

  const saveTitle = () => {
    if (title.trim() && title.trim() !== row.title) onPatch({ title: title.trim() });
    setEditing(false);
  };

  return <div ref={setNodeRef}
    style={{ transform: CSS.Transform.toString(transform), transition }}
    className={`relative flex min-h-8 min-w-0 items-center gap-1.5 border-b border-gray-100 px-0.5 py-0.5 last:border-b-0 dark:border-white/10 ${isDragging ? 'z-10 rounded-md bg-white shadow-sm dark:bg-gray-800' : ''}`}>
    {editable && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
      className="inline-flex h-7 w-6 shrink-0 touch-none appearance-none cursor-grab items-center justify-center rounded border-0 bg-transparent p-0 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 dark:hover:bg-white/10 dark:hover:text-gray-200"
      aria-label={`جابجایی ${row.title}`}><HolderOutlined /></button>}
    {!plan && <Checkbox className="shrink-0" aria-label={row.title} checked={row.checked === true} disabled={!editable}
      onChange={event => onPatch({ checked: event.target.checked, completed_at: null, completed_by: null, completed_by_name: null })} />}
    {editing ? <Input size="small" className="min-w-0 flex-1" autoFocus aria-label="عنوان ردیف چک‌لیست" maxLength={300} value={title}
      onChange={event => setTitle(event.target.value)} onBlur={saveTitle}
      onPressEnter={event => { event.preventDefault(); saveTitle(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setEditing(false); } }} />
      : <span className={`min-w-0 flex-1 break-words text-xs leading-5 ${row.checked ? 'text-gray-500 line-through decoration-gray-400/70 dark:text-gray-400 dark:decoration-gray-500' : 'text-gray-800 dark:text-gray-100'}`}>{row.title}</span>}
    {(personId || (time && Number.isFinite(+time))) && <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      {time && Number.isFinite(+time) && <time className="whitespace-nowrap text-[10px] leading-4 text-gray-500 dark:text-gray-400" dateTime={time.toISOString()}>{timestamp.format(time)}</time>}
      {personId && <Tooltip title={personName}>
        <span className="inline-flex shrink-0 items-center gap-1">
          <span className="max-w-16 truncate text-[11px] text-gray-500 sm:max-w-28 dark:text-gray-400">{personName}</span>
          <ProfileAvatar size={22} src={person?.avatar_url} name={personName} aria-label={personName} />
        </span>
      </Tooltip>}
    </div>}
    {showMenu && <Dropdown trigger={['click']} placement="bottomLeft" menu={{
      items: [
        ...(editable ? [
          { key: 'edit', label: 'ویرایش عنوان', icon: <EditOutlined /> },
          { key: 'assignee', label: row.assignee_user_id ? 'تغییر مسئول' : 'تعیین مسئول', icon: <UserOutlined /> },
          { key: 'up', label: 'انتقال به بالا', icon: <ArrowUpOutlined />, disabled: index === 0 },
          { key: 'down', label: 'انتقال به پایین', icon: <ArrowDownOutlined />, disabled: index + 1 === count },
        ] : []),
        { key: 'history', label: 'تاریخچه تغییرات', icon: <HistoryOutlined /> },
        ...(editable ? [{ key: 'remove', label: 'حذف مورد', icon: <DeleteOutlined />, danger: true }] : []),
      ],
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation();
        if (key === 'edit') { setTitle(row.title); setEditing(true); }
        if (key === 'assignee') onAssign();
        if (key === 'history') onHistory();
        if (key === 'up') onMove(index - 1);
        if (key === 'down') onMove(index + 1);
        if (key === 'remove') onRemove();
      },
    }}>
      <Button size="small" type="text" className="!h-7 !w-7 !min-w-7 shrink-0 !text-gray-500" icon={<MoreOutlined />}
        onClick={event => event.stopPropagation()} aria-label={`گزینه‌های ${row.title}`} />
    </Dropdown>}
  </div>;
}

export default function TaskChecklistField({ value, onChange, disabled, plan, summary }: Props) {
  const rows = readTaskChecklist(value);
  const editable = !disabled && Boolean(onChange);
  const selectedOrg = getSelectedOrganizationId();
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [assigningId, setAssigningId] = useState<string>();
  const [historyId, setHistoryId] = useState<string>();
  const [directory, setDirectory] = useState<{ org: typeof selectedOrg; users: DirectoryUser[] }>();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const showDirectory = !summary && rows.some(row => row.assignee_user_id || row.completed_by || row.history?.length);
  useEffect(() => {
    if (!showDirectory) return;
    let active = true;
    void fetchAssigneeDirectory(supabase).then(result => {
      if (active && getSelectedOrganizationId() === selectedOrg) setDirectory({ org: selectedOrg, users: result.users });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedOrg, showDirectory]);
  const users = directory?.org === selectedOrg ? directory?.users || [] : [];
  const change = (id: string, patch: Partial<Row>) => onChange?.(rows.map(row => row.id === id ? { ...row, ...patch } : row));
  const move = (id: string, target: number) => {
    const index = rows.findIndex(row => row.id === id);
    if (index < 0 || target < 0 || target >= rows.length || index === target) return;
    onChange?.(arrayMove(rows, index, target));
  };
  const add = () => {
    if (!editable || !title.trim() || rows.length >= limit) return;
    onChange?.([...rows, { id: crypto.randomUUID(), title: title.trim(), checked: false }]);
    setTitle('');
    setAdding(false);
  };
  const completed = rows.filter(row => row.checked).length;
  const progress = <span className="whitespace-nowrap text-[11px] text-gray-500 dark:text-gray-400">{countFormat.format(completed)} از {countFormat.format(rows.length)} تکمیل</span>;
  if (summary) return rows.length ? progress : <span>—</span>;
  if (!editable && !rows.length) return <span>—</span>;

  const assignmentRow = rows.find(row => row.id === assigningId);
  const historyRow = rows.find(row => row.id === historyId);
  const displayName = (id?: string, fallback?: string) =>
    users.find(user => user.id === id)?.full_name || fallback || (id ? 'کاربر سازمان' : 'بدون مسئول');
  return <div className="min-w-0 space-y-1" dir="rtl">
    {((rows.length > 0 && !plan) || editable) && <div className="flex min-h-6 items-center justify-between gap-1">
      <span>{rows.length > 0 && !plan ? progress : null}</span>
      {editable && <ChecklistPresetPicker onApply={titles => {
        const additions = titles.filter(text => typeof text === 'string' && text.trim()).slice(0, limit - rows.length);
        onChange?.([...rows, ...additions.map(text => ({ id: crypto.randomUUID(), title: text.trim().slice(0, 300), checked: false }))]);
      }} />}
    </div>}
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: 'برای شروع جابه‌جایی فاصله را بزنید. با کلیدهای جهت حرکت کنید. برای تأیید فاصله و برای لغو گریز را بزنید.' },
        announcements: {
          onDragStart: () => 'جابجایی ردیف شروع شد.',
          onDragOver: () => undefined,
          onDragEnd: ({ over }) => over ? 'ترتیب ردیف تغییر کرد.' : 'ترتیب ردیف حفظ شد.',
          onDragCancel: () => 'جابجایی لغو شد.',
        },
      }}
      onDragEnd={({ active, over }) => {
      if (editable && over) move(String(active.id), rows.findIndex(row => row.id === over.id));
    }}>
      <SortableContext items={rows.map(row => row.id)} strategy={verticalListSortingStrategy}>
        {rows.map((row, index) => <ChecklistRow key={row.id} row={row} index={index} count={rows.length} editable={editable} plan={plan}
          person={users.find(user => user.id === (row.checked ? row.completed_by : row.assignee_user_id))}
          onPatch={patch => change(row.id, patch)}
          onAssign={() => setAssigningId(row.id)}
          onHistory={() => setHistoryId(row.id)}
          onMove={target => move(row.id, target)}
          onRemove={() => onChange?.(rows.filter(item => item.id !== row.id))} />)}
      </SortableContext>
    </DndContext>
    {editable && rows.length < limit && (adding ? <div className="flex items-center gap-1">
      <Input size="small" autoFocus aria-label="عنوان مورد جدید" placeholder="عنوان مورد جدید" maxLength={300} value={title}
        onChange={event => setTitle(event.target.value)}
        onPressEnter={event => { event.preventDefault(); add(); }}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setAdding(false); setTitle(''); } }} />
      <Button size="small" type="primary" onClick={add} disabled={!title.trim()}>افزودن</Button>
      <Button size="small" type="text" onClick={() => { setAdding(false); setTitle(''); }}>لغو</Button>
    </div> : <Button type="dashed" size="small" block aria-label="افزودن مورد جدید" icon={<PlusOutlined />}
      className="!mt-1 !h-7 !border-gray-200 !bg-gray-50 !text-xs !text-gray-600 dark:!border-white/10 dark:!bg-white/5 dark:!text-gray-300"
      onClick={() => setAdding(true)}>افزودن مورد جدید</Button>)}
    {historyRow && <Modal title="تاریخچه تغییرات ردیف" open zIndex={17100} width={460} footer={null} onCancel={() => setHistoryId(undefined)}>
      <p className="mb-2 break-words text-xs text-gray-500 dark:text-gray-400">{historyRow.title}</p>
      {historyRow.history?.length ? <ol className="max-h-[55vh] overflow-auto divide-y divide-gray-100 dark:divide-white/10">
        {historyRow.history.map((entry, index) => {
          const at = new Date(entry.at);
          const name = entry.by ? displayName(entry.by, entry.name) : 'گردش‌کار یا سیستم';
          const user = users.find(user => user.id === entry.by);
          return <li key={`${entry.at}:${index}`} className="py-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {entry.by && <ProfileAvatar name={name} size={22} src={user?.avatar_url} />}
              <span>{name}</span>
              {Number.isFinite(+at) && <time className="text-gray-500 dark:text-gray-400" dateTime={at.toISOString()}>{timestamp.format(at)}</time>}
            </div>
            <p className="mt-1 text-xs">{entry.changes.map(change => historyLabels[change]).filter(Boolean).join('، ')}</p>
            {entry.changes.includes('title') && <p className="break-words text-xs text-gray-500 dark:text-gray-400">{entry.old_title} ← {entry.new_title}</p>}
            {entry.changes.includes('assignee') && <p className="text-xs text-gray-500 dark:text-gray-400">{displayName(entry.old_assignee)} ← {displayName(entry.new_assignee)}</p>}
          </li>;
        })}
      </ol> : <p className="text-xs text-gray-500 dark:text-gray-400">تغییری برای این ردیف ثبت نشده است.</p>}
    </Modal>}
    {editable && assignmentRow && <Modal title="مسئول ردیف" open zIndex={17100} width={360} footer={null} onCancel={() => setAssigningId(undefined)}>
      <AdaptiveIdentityPicker className="w-full" scopes={['user']} valueMode="raw" overlayZIndexBase={17120}
        placeholder="انتخاب کاربر سازمان" value={assignmentRow.assignee_user_id}
        onChange={id => {
          change(assignmentRow.id, { assignee_user_id: typeof id === 'string' ? id : null });
          setAssigningId(undefined);
        }} />
    </Modal>}
  </div>;
}
