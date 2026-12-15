import React from 'react';
import { Input, Switch, Tag } from 'antd';
import { CopyOutlined, EditOutlined, PlusCircleOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { PendingWorkflowOperation } from '../../supabase/functions/_shared/ai-workflow-tools';

type Props = {
  proposal: PendingWorkflowOperation;
  disabled?: boolean;
  onChange: (next: PendingWorkflowOperation) => void;
};

const OP_META: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  create: { label: 'ایجاد گردش‌کار جدید', color: 'green', icon: <PlusCircleOutlined /> },
  update: { label: 'ویرایش گردش‌کار', color: 'blue', icon: <EditOutlined /> },
  duplicate: { label: 'کپی و ساخت گردش‌کار', color: 'purple', icon: <CopyOutlined /> },
};

const AiWorkflowApprovalCard: React.FC<Props> = ({ proposal, disabled = false, onChange }) => {
  if (!proposal) return null;
  const meta = OP_META[proposal.operation] || OP_META.create;
  const summaryLines = Array.isArray(proposal.summaryLines) ? proposal.summaryLines : [];

  return (
    <div dir="rtl" className="mt-2 space-y-2.5 rounded-xl border border-sky-200/80 bg-sky-50/40 p-3 dark:border-sky-400/25 dark:bg-sky-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag color={meta.color} icon={meta.icon} className="m-0 text-[11px]">
            {meta.label}
          </Tag>
          {proposal.module_label ? (
            <Tag icon={<ThunderboltOutlined />} className="m-0 text-[11px]">
              {proposal.module_label}
            </Tag>
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-slate-600 dark:text-slate-300">وضعیت فعال:</span>
          <Switch
            size="small"
            checked={proposal.is_active !== false}
            disabled={disabled}
            onChange={(checked) => onChange({ ...proposal, is_active: checked })}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">نام گردش‌کار</div>
          <Input
            size="small"
            value={proposal.name}
            disabled={disabled}
            onChange={(e) => onChange({ ...proposal, name: e.target.value })}
            placeholder="نام گردش‌کار"
          />
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">توضیح کوتاه (اختیاری)</div>
          <Input
            size="small"
            value={proposal.description || ''}
            disabled={disabled}
            onChange={(e) => onChange({ ...proposal, description: e.target.value })}
            placeholder="کاربرد این گردش‌کار"
          />
        </div>
      </div>

      {summaryLines.length > 0 ? (
        <ul className="m-0 space-y-1 rounded-lg border border-slate-200/70 bg-white/85 px-3 py-2 text-[11.5px] leading-5 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
          {summaryLines.slice(1).map((line, idx) => (
            <li key={`wf-line-${idx}`} className="list-disc mr-3">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export default AiWorkflowApprovalCard;
