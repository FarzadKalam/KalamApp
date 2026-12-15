import React from 'react';
import { Input, Switch, Tag } from 'antd';
import { CopyOutlined, EditOutlined, ExportOutlined, PlusCircleOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import type { PendingReportOperation } from '../../supabase/functions/_shared/ai-report-tools';

type Props = {
  proposal: PendingReportOperation;
  disabled?: boolean;
  onChange: (next: PendingReportOperation) => void;
};

const OP_META: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  create: { label: 'ایجاد گزارش جدید', color: 'green', icon: <PlusCircleOutlined /> },
  update: { label: 'ویرایش گزارش', color: 'blue', icon: <EditOutlined /> },
  duplicate: { label: 'کپی و ساخت گزارش', color: 'purple', icon: <CopyOutlined /> },
};

const AiReportDefinitionApprovalCard: React.FC<Props> = ({ proposal, disabled = false, onChange }) => {
  if (!proposal) return null;
  const meta = OP_META[proposal.operation] || OP_META.create;
  const summaryLines = Array.isArray(proposal.summaryLines) ? proposal.summaryLines : [];

  return (
    <div dir="rtl" className="mt-2 space-y-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-400/25 dark:bg-indigo-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag color={meta.color} icon={meta.icon} className="m-0 text-[11px]">
            {meta.label}
          </Tag>
          {proposal.module_label ? (
            <Tag className="m-0 text-[11px]">{proposal.module_label}</Tag>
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
          <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">عنوان گزارش</div>
          <Input
            size="small"
            value={proposal.name}
            disabled={disabled}
            onChange={(e) => onChange({ ...proposal, name: e.target.value })}
            placeholder="عنوان گزارش در گزارش‌ساز"
          />
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">توضیح کوتاه (اختیاری)</div>
          <Input
            size="small"
            value={proposal.description || ''}
            disabled={disabled}
            onChange={(e) => onChange({ ...proposal, description: e.target.value })}
            placeholder="توضیح مختصر درباره کاربرد گزارش"
          />
        </div>
      </div>

      {summaryLines.length > 0 ? (
        <ul className="m-0 space-y-1 rounded-lg border border-slate-200/70 bg-white/85 px-3 py-2 text-[11.5px] leading-5 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
          {summaryLines.slice(1).map((line, idx) => (
            <li key={`report-line-${idx}`} className="list-disc mr-3">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      {proposal.operation === 'update' && proposal.reportId ? (
        <div className="flex justify-end">
          <Link to={`/reports/${proposal.reportId}/edit`} className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline dark:text-indigo-300">
            <ExportOutlined />
            ویرایش پیشرفته در گزارش‌ساز
          </Link>
        </div>
      ) : null}
    </div>
  );
};

export default AiReportDefinitionApprovalCard;
