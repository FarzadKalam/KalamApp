import React, { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, Modal } from 'antd';
import { CloseOutlined, HolderOutlined, SearchOutlined } from '@ant-design/icons';
import { WORKFLOW_PALETTE_CATEGORIES } from '../../utils/workflowGraphModel';
import { getWorkflowActionTypeLabelFa } from '../../utils/workflowActionSummary';
import { WorkflowActionType } from '../../utils/workflowTypes';
import { getActionVisual } from './flow/actionVisuals';

export const WORKFLOW_NODE_DND_MIME = 'application/kalam-workflow-node';

type WorkflowNodePaletteProps = {
  open: boolean;
  onClose: () => void;
  onSelect: (type: WorkflowActionType) => void;
  allowedTypes: Array<{ label: string; value: WorkflowActionType }>;
  title?: string;
  zIndex?: number;
  /** 'drawer' for non-blocking Diagram sidebar (drag-drop enabled), 'inline' for Classic form panel, 'modal' legacy fallback */
  mode?: 'drawer' | 'inline' | 'modal';
  getContainer?: false | HTMLElement | (() => HTMLElement);
};

const ACTION_DESCRIPTIONS: Partial<Record<WorkflowActionType, string>> = {
  condition_branch: 'انشعاب دوگانه «بله / خیر» در میانهٔ مسیر',
  switch_branch: 'مسیریابی چندشاخه با شرط اختصاصی برای هر مسیر',
  request_approval: 'ارسال درخواست تایید با شاخهٔ تایید شد / رد شد',
  execute_workflow: 'فراخوانی یک گردش کار دیگر روی همین رکورد',
  send_message: 'ارسال یکپارچه پیامک، واتساپ، ایمیل، یادداشت یا بات',
  send_instagram_message: 'ارسال پیام دایرکت اینستاگرام',
  reply_instagram_comment: 'پاسخ خودکار به کامنت اینستاگرام',
  publish_story: 'انتشار خودکار استوری سازمانی',
  run_ai_prompt: 'ایجنت هوش مصنوعی با مدل، دانش، ابزارها و خروجی ساختاریافته',
  update_record: 'تغییر مقدار یکی از فیلدهای رکورد جاری',
  update_related_record: 'ویرایش فیلد در رکورد مرتبط',
  create_standalone_record: 'ساخت رکورد جدید مستقل در ماژول مقصد',
  create_related_record: 'ساخت رکورد جدید متصل به همین رکورد',
  lock_record: 'قفل کردن رکورد برای جلوگیری از تغییر',
  send_to_next_stages: 'انتقال داده به فعالیت‌های مرحله بعد',
  send_to_specific_stage: 'انتقال داده به یک فعالیت خاص فرآیند',
  activate_next_process_stage: 'فعال‌سازی خودکار مرحله بعدی فرآیند',
  activate_specific_process_stage: 'فعال‌سازی یک مرحله خاص از فرآیند',
  copy_process_template: 'کپی الگوی فرآیند روی رکورد',
  execute_process: 'اجرای خودکار یک الگوی فرآیند',
};

const WorkflowNodePalette: React.FC<WorkflowNodePaletteProps> = ({
  open,
  onClose,
  onSelect,
  allowedTypes,
  title = 'افزودن نود یا شرط جدید',
  zIndex = 16500,
  mode = 'modal',
  getContainer,
}) => {
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open || mode !== 'drawer') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearch('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose, open]);

  const allowedMap = useMemo(
    () => new Map(allowedTypes.map((item) => [item.value, item.label])),
    [allowedTypes],
  );

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const used = new Set<WorkflowActionType>();
    const sections = WORKFLOW_PALETTE_CATEGORIES.map((category) => {
      const items = category.types
        .filter((type) => allowedMap.has(type))
        .map((type) => {
          used.add(type);
          const label = allowedMap.get(type) || getWorkflowActionTypeLabelFa(type);
          const description = ACTION_DESCRIPTIONS[type] || '';
          return { type, label, description };
        })
        .filter((item) => !q || `${item.label} ${item.description} ${category.title}`.toLowerCase().includes(q));
      return { ...category, items };
    }).filter((section) => section.items.length > 0);

    const extras = allowedTypes
      .filter((item) => !used.has(item.value))
      .map((item) => ({
        type: item.value,
        label: item.label,
        description: ACTION_DESCRIPTIONS[item.value] || '',
      }))
      .filter((item) => !q || `${item.label} ${item.description}`.toLowerCase().includes(q));

    if (extras.length > 0) {
      sections.push({
        id: 'other',
        title: 'سایر اقدام‌ها',
        accentColor: '#64748b',
        types: extras.map((e) => e.type),
        items: extras,
      });
    }
    return sections;
  }, [allowedMap, allowedTypes, search]);

  const isDraggable = mode === 'drawer';

  const bodyContent = (
    <div dir="rtl" className="space-y-3">
      {isDraggable ? (
        <div className="rounded-lg border border-dashed border-[rgba(var(--brand-300-rgb),0.8)] bg-[rgba(var(--brand-50-rgb),0.45)] px-2.5 py-1.5 text-[11px] text-gray-600 dark:bg-white/5 dark:text-gray-300">
          روی هر نود کلیک کنید یا آن را بکشید و روی بوم رها کنید.
        </div>
      ) : null}

      <Input
        allowClear
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        prefix={<SearchOutlined className="text-gray-400" />}
        placeholder="جستجو در نودها و شرط‌ها..."
        className="!rounded-xl"
      />

      {grouped.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="موردی مطابق جستجوی شما پیدا نشد." />
      ) : (
        <div className={`${mode === 'inline' ? 'max-h-[42vh]' : 'max-h-[calc(100vh-220px)]'} space-y-3.5 overflow-y-auto px-0.5 pb-1`}>
          {grouped.map((section) => (
            <div key={section.id} className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: section.accentColor }}
                />
                <span className="text-[11px] font-bold text-gray-600 dark:text-gray-300">
                  {section.title}
                </span>
              </div>
              <div className={`grid gap-1.5 ${mode === 'drawer' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {section.items.map((item) => {
                  const visual = getActionVisual(item.type);
                  return (
                    <button
                      key={item.type}
                      type="button"
                      draggable={isDraggable}
                      onDragStart={(event) => {
                        if (!isDraggable) return;
                        event.dataTransfer.setData(WORKFLOW_NODE_DND_MIME, item.type);
                        event.dataTransfer.setData('text/plain', item.type);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setSearch('');
                        onSelect(item.type);
                        if (mode !== 'drawer') onClose();
                      }}
                      className="group flex items-start gap-2 rounded-xl border border-gray-200/80 bg-white p-2 text-right transition hover:border-[rgba(var(--brand-400-rgb),0.9)] hover:bg-[rgba(var(--brand-50-rgb),0.45)] hover:shadow-sm dark:border-gray-700/80 dark:bg-[#1e1e1e] dark:hover:border-[rgba(var(--brand-400-rgb),0.6)] dark:hover:bg-white/5"
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm transition-transform group-hover:scale-105"
                        style={{ background: `${visual.accentColor}1d`, color: visual.accentColor }}
                      >
                        {visual.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-bold text-gray-800 dark:text-gray-100">
                            {item.label}
                          </span>
                          {isDraggable ? (
                            <HolderOutlined className="shrink-0 text-[11px] text-gray-300 group-hover:text-gray-500" />
                          ) : null}
                        </div>
                        {item.description ? (
                          <div className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-gray-500 dark:text-gray-400">
                            {item.description}
                          </div>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (mode === 'inline') {
    if (!open) return null;
    return (
      <div className="rounded-2xl border border-[rgba(var(--brand-300-rgb),0.8)] bg-gray-50/80 p-3 shadow-inner dark:border-gray-700 dark:bg-[#171717]">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-bold text-gray-700 dark:text-gray-200">{title}</span>
          <Button
            size="small"
            type="text"
            icon={<CloseOutlined />}
            onClick={() => { setSearch(''); onClose(); }}
            aria-label="بستن"
          />
        </div>
        {bodyContent}
      </div>
    );
  }

  if (mode === 'drawer') {
    if (!open) return null;
    // Lightweight floating aside avoids AntD Drawer portal/scroll-lock/focus-trap freezing inside Modal+ReactFlow.
    return (
      <aside
        role="dialog"
        aria-label={title}
        dir="rtl"
        style={{ zIndex }}
        className="fixed inset-y-0 right-0 flex w-[320px] max-w-[92vw] flex-col border-l border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-[#1a1a1a]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2.5 dark:border-gray-700">
          <span className="truncate text-sm font-bold text-gray-800 dark:text-gray-100">{title}</span>
          <Button
            type="text"
            size="small"
            icon={<CloseOutlined />}
            onClick={() => { setSearch(''); onClose(); }}
            aria-label="بستن"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {bodyContent}
        </div>
      </aside>
    );
  }

  return (
    <Modal
      open={open}
      onCancel={() => { setSearch(''); onClose(); }}
      footer={null}
      title={title}
      width={720}
      zIndex={zIndex}
      destroyOnHidden
    >
      {bodyContent}
    </Modal>
  );
};

export default WorkflowNodePalette;
