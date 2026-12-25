import React, { useState } from 'react';
import { Button } from 'antd';
import {
  CheckCircleFilled,
  ClockCircleOutlined,
  DownOutlined,
  ExclamationCircleFilled,
  LoadingOutlined,
  PlayCircleOutlined,
  UpOutlined,
} from '@ant-design/icons';

export type AiTaskChecklistItem = {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'blocked';
  detail?: string;
};

type AiTaskChecklistCardProps = {
  items: AiTaskChecklistItem[];
  streaming?: boolean;
  failed?: boolean;
  onResume?: () => void;
};

const statusIcon = (status: AiTaskChecklistItem['status'], streaming?: boolean) => {
  if (status === 'done') return <CheckCircleFilled className="text-emerald-500 shrink-0" />;
  if (status === 'in_progress') {
    return streaming
      ? <LoadingOutlined className="text-sky-500 shrink-0" />
      : <ClockCircleOutlined className="text-sky-500 shrink-0" />;
  }
  if (status === 'blocked') return <ExclamationCircleFilled className="text-amber-500 shrink-0" />;
  return <ClockCircleOutlined className="text-slate-400 shrink-0" />;
};

const AiTaskChecklistCard: React.FC<AiTaskChecklistCardProps> = ({
  items,
  streaming = false,
  failed = false,
  onResume,
}) => {
  const [expanded, setExpanded] = useState(true);
  if (!Array.isArray(items) || items.length === 0) return null;
  const doneCount = items.filter((item) => item.status === 'done').length;
  const hasIncomplete = doneCount < items.length;

  return (
    <div
      dir="rtl"
      className="mb-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-xs text-slate-700 dark:border-slate-700/70 dark:bg-slate-900/50 dark:text-slate-200"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-right font-semibold"
        >
          <span>چک‌لیست اجرای کار</span>
          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10.5px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {doneCount.toLocaleString('fa-IR')} از {items.length.toLocaleString('fa-IR')} گام
          </span>
        </button>
        <div className="flex items-center gap-1.5">
          {failed && hasIncomplete && onResume && (
            <Button
              size="small"
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={onResume}
              className="!h-6 !px-2 !text-[11px]"
            >
              ادامه از آخرین گام
            </Button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label={expanded ? 'جمع‌کردن چک‌لیست' : 'بازکردن چک‌لیست'}
          >
            {expanded ? <UpOutlined className="text-[10px]" /> : <DownOutlined className="text-[10px]" />}
          </button>
        </div>
      </div>
      {expanded && (
        <ul className="mt-2 space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-700/60">
          {items.map((item, idx) => (
            <li key={item.id || idx} className="flex items-start gap-2 leading-5">
              <span className="mt-1">{statusIcon(item.status, streaming)}</span>
              <div className="min-w-0 flex-1">
                <span className={item.status === 'done' ? 'text-slate-400 line-through dark:text-slate-500' : ''}>
                  {item.title}
                </span>
                {item.detail && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.detail}</div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AiTaskChecklistCard;
