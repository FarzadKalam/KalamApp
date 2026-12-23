import React, { useMemo, useState } from 'react';
import { Empty, Input, Modal } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { WORKFLOW_PALETTE_CATEGORIES } from '../../utils/workflowGraphModel';
import { getWorkflowActionTypeLabelFa } from '../../utils/workflowActionSummary';
import { WorkflowActionType } from '../../utils/workflowTypes';
import { getActionVisual } from './flow/actionVisuals';

type WorkflowNodePaletteProps = {
  open: boolean;
  onClose: () => void;
  onSelect: (type: WorkflowActionType) => void;
  allowedTypes: Array<{ label: string; value: WorkflowActionType }>;
  title?: string;
  zIndex?: number;
};

const ACTION_DESCRIPTIONS: Partial<Record<WorkflowActionType, string>> = {
  condition_branch: 'انشعاب دوگانه «بله / خیر» در میانهٔ مسیر',
  switch_branch: 'تفکیک جریان به چند مسیر بر اساس یک فیلد',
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
  title = 'افزودن گام یا شرط جدید',
  zIndex = 16500,
}) => {
  const [search, setSearch] = useState('');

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
      <div dir="rtl" className="space-y-4 pt-1">
        <Input
          allowClear
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          prefix={<SearchOutlined className="text-gray-400" />}
          placeholder="جستجو در اقدام‌ها، شرط‌ها، تاییدیه یا هوش مصنوعی..."
          className="!rounded-xl"
        />

        {grouped.length === 0 ? (
          <Empty description="موردی مطابق جستجوی شما پیدا نشد." />
        ) : (
          <div className="max-h-[60vh] space-y-4 overflow-y-auto px-0.5 pb-1">
            {grouped.map((section) => (
              <div key={section.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ background: section.accentColor }}
                  />
                  <span className="text-xs font-bold text-gray-600 dark:text-gray-300">
                    {section.title}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {section.items.map((item) => {
                    const visual = getActionVisual(item.type);
                    return (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => {
                          setSearch('');
                          onSelect(item.type);
                          onClose();
                        }}
                        className="group flex items-start gap-2.5 rounded-xl border border-gray-200/80 bg-white p-2.5 text-right transition hover:border-[rgba(var(--brand-400-rgb),0.9)] hover:bg-[rgba(var(--brand-50-rgb),0.45)] hover:shadow-sm dark:border-gray-700/80 dark:bg-[#1e1e1e] dark:hover:border-[rgba(var(--brand-400-rgb),0.6)] dark:hover:bg-white/5"
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base transition-transform group-hover:scale-105"
                          style={{ background: `${visual.accentColor}1d`, color: visual.accentColor }}
                        >
                          {visual.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-gray-800 dark:text-gray-100">
                            {item.label}
                          </div>
                          {item.description ? (
                            <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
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
    </Modal>
  );
};

export default WorkflowNodePalette;
