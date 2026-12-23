import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { Button, Tooltip } from 'antd';
import {
  ApiOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  ExclamationCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileTextOutlined,
  FilterOutlined,
  PlusOutlined,
  RobotOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { toPersianNumber } from '../../../utils/persianNumberFormatter';
import { getActionVisual } from './actionVisuals';
import { FLOW_NODE_WIDTH } from './flowGraph';

const makeHandleStyle = (color = '#6366f1', extra?: React.CSSProperties): React.CSSProperties => ({
  width: 12,
  height: 12,
  background: color,
  border: '2.5px solid #ffffff',
  boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
  cursor: 'crosshair',
  ...extra,
});

const cardClassName = (isSelected: boolean, disabled = false, extra = '') =>
  [
    'group relative rounded-2xl border bg-white/95 px-3.5 py-3 shadow-sm transition cursor-pointer',
    'dark:bg-[#1e1e1e]',
    disabled ? 'opacity-55 grayscale-[0.4]' : '',
    isSelected
      ? 'border-[rgba(var(--brand-500-rgb),0.95)] ring-2 ring-[rgba(var(--brand-400-rgb),0.45)] shadow-md'
      : 'border-gray-200/90 hover:border-[rgba(var(--brand-400-rgb),0.85)] dark:border-gray-700/80',
    extra,
  ]
    .filter(Boolean)
    .join(' ');

type FlowNodeProps = {
  data: Record<string, any>;
};

export const TriggerNode: React.FC<FlowNodeProps> = ({ data }) => (
  <div dir="rtl" className={cardClassName(!!data.isSelected)} style={{ width: FLOW_NODE_WIDTH }}>
    <div className="mb-2 flex items-center justify-between gap-2 border-b border-gray-100 pb-1.5 dark:border-gray-700/60">
      <span className="inline-flex items-center gap-1 rounded-full bg-[rgba(var(--brand-50-rgb),1)] px-2 py-0.5 text-[10px] font-bold text-[rgba(var(--brand-700-rgb),1)] dark:bg-white/10 dark:text-[rgba(var(--brand-200-rgb),1)]">
        <ThunderboltOutlined />
        <span>نقطهٔ شروع (Trigger)</span>
      </span>
      {data.executionModeLabel ? (
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-white/10 dark:text-gray-300">
          {String(data.executionModeLabel)}
        </span>
      ) : null}
    </div>
    <div className="flex items-center gap-2.5">
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg"
        style={{ background: 'rgba(var(--brand-50-rgb),1)', color: 'rgba(var(--brand-600-rgb),1)' }}
      >
        <ThunderboltOutlined />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <div className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">
            {String(data.title || 'بدون تریگر')}
          </div>
          {data.isActive === false ? (
            <span className="shrink-0 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-950/40 dark:text-rose-300">
              غیرفعال
            </span>
          ) : null}
        </div>
        {data.summary && data.summary !== data.title ? (
          <div className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{String(data.summary)}</div>
        ) : null}
      </div>
    </div>
    <Handle type="source" position={Position.Bottom} style={makeHandleStyle('#6366f1')} isConnectable={!data.readOnly} />
  </div>
);

export const ConditionsNode: React.FC<FlowNodeProps> = ({ data }) => (
  <div dir="rtl" className={cardClassName(!!data.isSelected)} style={{ width: FLOW_NODE_WIDTH }}>
    <Handle type="target" position={Position.Top} style={makeHandleStyle('#6366f1')} isConnectable={!data.readOnly} />
    <div className="flex items-center gap-2.5">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base"
        style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
      >
        <FilterOutlined />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">شرط‌های اولیه</div>
        <div className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">
          {String(data.summary || '')}
        </div>
        {Number(data.allCount) > 0 || Number(data.anyCount) > 0 ? (
          <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
            {`الزامی: ${toPersianNumber(Number(data.allCount) || 0)} · کافی: ${toPersianNumber(Number(data.anyCount) || 0)}`}
          </div>
        ) : null}
      </div>
    </div>
    <Handle type="source" position={Position.Bottom} style={makeHandleStyle('#6366f1')} isConnectable={!data.readOnly} />
  </div>
);

const renderToolbar = (data: Record<string, any>) => {
  const actionId = String(data.actionId || '');
  const index = Number(data.index) || 0;
  const total = Number(data.total) || 0;
  const disabled = Boolean(data.disabled);
  const stop = (event: React.MouseEvent) => event.stopPropagation();

  return (
    <div
      className="mt-2 flex items-center justify-between gap-1 border-t border-dashed border-gray-200 pt-1.5 dark:border-gray-700/70"
      onClick={stop}
    >
      <div className="flex items-center gap-1">
        {data.errorPolicyMode === 'retry' ? (
          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
            تلاش مجدد
          </span>
        ) : data.errorPolicyMode === 'continue' ? (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            ادامه در خطا
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-0.5">
        <Tooltip title={disabled ? 'فعال‌سازی مجدد این گام' : 'رد کردن موقت (Mute)'}>
          <Button
            type="text"
            size="small"
            icon={disabled ? <EyeOutlined /> : <EyeInvisibleOutlined />}
            onClick={() => data.onToggleDisableAction?.(actionId)}
          />
        </Tooltip>
        <Tooltip title="انتقال به بالا">
          <Button
            type="text"
            size="small"
            icon={<ArrowUpOutlined />}
            disabled={index === 0}
            onClick={() => data.onMoveAction?.(actionId, -1)}
          />
        </Tooltip>
        <Tooltip title="انتقال به پایین">
          <Button
            type="text"
            size="small"
            icon={<ArrowDownOutlined />}
            disabled={index >= total - 1}
            onClick={() => data.onMoveAction?.(actionId, 1)}
          />
        </Tooltip>
        <Tooltip title="تکثیر اقدام">
          <Button
            type="text"
            size="small"
            icon={<CopyOutlined />}
            onClick={() => data.onDuplicateAction?.(actionId)}
          />
        </Tooltip>
        <Tooltip title="حذف اقدام">
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => data.onDeleteAction?.(actionId)}
          />
        </Tooltip>
      </div>
    </div>
  );
};

const renderBottomHandles = (data: Record<string, any>, fallbackColor = '#6366f1') => {
  const handles: Array<{ id: string; label: string; color: string }> = Array.isArray(data.branchHandles) ? data.branchHandles : [];
  if (handles.length === 0) {
    return (
      <Handle
        type="source"
        position={Position.Bottom}
        style={makeHandleStyle(fallbackColor)}
        isConnectable={!data.readOnly}
      />
    );
  }
  return (
    <>
      {handles.map((h, idx) => {
        const pct = ((idx + 1) / (handles.length + 1)) * 100;
        return (
          <Handle
            key={h.id}
            id={h.id}
            type="source"
            position={Position.Bottom}
            isConnectable={!data.readOnly}
            title={h.label}
            style={makeHandleStyle(h.color, { left: `${pct}%` })}
          />
        );
      })}
    </>
  );
};

export const ActionNode: React.FC<FlowNodeProps> = ({ data }) => {
  const visual = getActionVisual(String(data.actionType || ''));
  const index = Number(data.index) || 0;
  const readOnly = !!data.readOnly;
  const disabled = !!data.disabled;
  const issues: string[] = Array.isArray(data.issues) ? data.issues : [];

  return (
    <div dir="rtl" className={cardClassName(!!data.isSelected, disabled)} style={{ width: FLOW_NODE_WIDTH }}>
      <Handle type="target" position={Position.Top} style={makeHandleStyle(visual.accentColor)} isConnectable={!readOnly} />
      {issues.length > 0 ? (
        <Tooltip title={issues.join(' · ')}>
          <ExclamationCircleFilled className="absolute -left-1.5 -top-1.5 rounded-full bg-white text-base text-rose-500 shadow dark:bg-[#1e1e1e]" />
        </Tooltip>
      ) : null}
      <div className="flex items-start gap-2.5">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base"
          style={{ background: `${visual.accentColor}1f`, color: visual.accentColor }}
        >
          {visual.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold" style={{ color: visual.accentColor }}>
              {visual.categoryLabel}
            </span>
            <span className="text-[10px] text-gray-400">· گام {toPersianNumber(index + 1)}</span>
            {disabled ? (
              <span className="rounded bg-gray-200 px-1 text-[9px] text-gray-600 dark:bg-white/10 dark:text-gray-300">
                خاموش
              </span>
            ) : null}
          </div>
          <div className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">
            {String(data.label || '')}
          </div>
          {data.typeLabel ? (
            <div className="truncate text-[10px] text-gray-400">{String(data.typeLabel)}</div>
          ) : null}
          {data.summary ? (
            <div className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{String(data.summary)}</div>
          ) : null}
        </div>
      </div>
      {!readOnly ? renderToolbar(data) : null}
      {renderBottomHandles(data, visual.accentColor)}
    </div>
  );
};

export const AiAgentNode: React.FC<FlowNodeProps> = ({ data }) => {
  const aiMeta = data.aiMeta || {};
  const readOnly = !!data.readOnly;
  const disabled = !!data.disabled;
  const issues: string[] = Array.isArray(data.issues) ? data.issues : [];

  return (
    <div
      dir="rtl"
      className={cardClassName(!!data.isSelected, disabled, '!border-violet-400/70 dark:!border-violet-600/60')}
      style={{ width: FLOW_NODE_WIDTH }}
    >
      <Handle type="target" position={Position.Top} style={makeHandleStyle('#7c3aed')} isConnectable={!readOnly} />
      {issues.length > 0 ? (
        <Tooltip title={issues.join(' · ')}>
          <ExclamationCircleFilled className="absolute -left-1.5 -top-1.5 rounded-full bg-white text-base text-rose-500 shadow dark:bg-[#1e1e1e]" />
        </Tooltip>
      ) : null}
      <div className="flex items-start gap-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-lg text-violet-600 dark:text-violet-300">
          <RobotOutlined />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-200">
              AI Agent
            </span>
            {disabled ? (
              <span className="rounded bg-gray-200 px-1 text-[9px] text-gray-600 dark:bg-white/10 dark:text-gray-300">
                خاموش
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 truncate text-sm font-bold text-gray-900 dark:text-gray-100">
            {String(aiMeta.agentTitle || data.label || 'ایجنت هوش مصنوعی')}
          </div>
          <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
            {String(data.summary || aiMeta.modelLabel || '')}
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-4 gap-1 border-t border-dashed border-violet-200/80 pt-2 dark:border-violet-800/50">
        <div className="flex flex-col items-center gap-0.5 rounded-lg bg-violet-50/70 px-1 py-1 text-[10px] text-violet-700 dark:bg-violet-950/40 dark:text-violet-200">
          <ApiOutlined />
          <span className="truncate">مدل</span>
        </div>
        <div className="flex flex-col items-center gap-0.5 rounded-lg bg-sky-50/70 px-1 py-1 text-[10px] text-sky-700 dark:bg-sky-950/40 dark:text-sky-200">
          <DatabaseOutlined />
          <span className="truncate">دانش ({toPersianNumber(aiMeta.contextCount || 0)})</span>
        </div>
        <div className="flex flex-col items-center gap-0.5 rounded-lg bg-emerald-50/70 px-1 py-1 text-[10px] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200">
          <ToolOutlined />
          <span className="truncate">ابزار ({toPersianNumber(aiMeta.toolsCount || 0)})</span>
        </div>
        <div className="flex flex-col items-center gap-0.5 rounded-lg bg-amber-50/70 px-1 py-1 text-[10px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <FileTextOutlined />
          <span className="truncate">
            {aiMeta.outputFieldsCount > 0 ? `ساختار (${toPersianNumber(aiMeta.outputFieldsCount)})` : 'خروجی'}
          </span>
        </div>
      </div>

      {!readOnly ? renderToolbar(data) : null}
      <Handle type="source" position={Position.Bottom} style={makeHandleStyle('#7c3aed')} isConnectable={!readOnly} />
    </div>
  );
};

export const AddTailNode: React.FC<FlowNodeProps> = ({ data }) => {
  const accent = data.accentColor ? String(data.accentColor) : '#6366f1';
  return (
    <div
      dir="rtl"
      className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed bg-white/85 px-4 py-2.5 text-xs font-bold transition hover:scale-[1.01] hover:shadow-sm dark:bg-white/5"
      style={{
        width: FLOW_NODE_WIDTH,
        borderColor: accent,
        color: accent,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={makeHandleStyle(accent, { width: 10, height: 10 })}
        isConnectable={false}
      />
      <PlusOutlined />
      <span>
        {data.branchLabel
          ? `افزودن نود در «${String(data.branchLabel)}»`
          : data.isEmpty
            ? 'افزودن اولین نود یا شرط'
            : 'افزودن نود یا شرط'}
      </span>
    </div>
  );
};
