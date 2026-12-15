import React from 'react';
import { ClockCircleOutlined } from '@ant-design/icons';
import TaskStatusIcon from './TaskStatusIcon';
import { getTaskStatusIconKey, getTaskStatusSwatchColor } from '../../utils/processTaskStatusOptions';

export type TaskStatusActionStripOption = {
  value: string | number;
  label: React.ReactNode;
  color?: string;
  icon?: string;
  manual_assign_allowed?: boolean;
};

export type TaskStatusActionStripOrientation = 'horizontal' | 'vertical' | 'vertical-mobile';

type TaskStatusActionStripProps = {
  options: TaskStatusActionStripOption[];
  id?: string;
  currentValue?: string | null;
  task?: Record<string, any> | null;
  savingValue?: string | null;
  onChange?: (value: string) => void | Promise<void>;
  getColor?: (value: string, option: TaskStatusActionStripOption) => string;
  getIconKey?: (value: string, option: TaskStatusActionStripOption) => string;
  isDisabled?: (value: string, option: TaskStatusActionStripOption) => boolean;
  renderAfterOption?: (value: string, option: TaskStatusActionStripOption) => React.ReactNode;
  orientation?: TaskStatusActionStripOrientation;
  className?: string;
};

export const TASK_STATUS_TILE_CLASS_NAME = 'group flex w-[4.25rem] shrink-0 flex-col items-center gap-1 rounded-lg px-1.5 py-1 text-center transition enabled:hover:-translate-y-0.5 enabled:hover:bg-white enabled:hover:shadow-[0_10px_22px_rgba(15,23,42,0.10)] dark:enabled:hover:bg-white/10 dark:enabled:hover:shadow-[0_10px_22px_rgba(0,0,0,0.22)]';
export const TASK_STATUS_TILE_ICON_CLASS_NAME = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-[17px] shadow-sm transition group-hover:scale-110 group-hover:ring-2 group-hover:ring-offset-1 group-hover:ring-offset-white dark:group-hover:ring-offset-slate-950';

const TaskStatusActionStrip: React.FC<TaskStatusActionStripProps> = ({
  options,
  id,
  currentValue,
  task,
  savingValue = null,
  onChange,
  getColor,
  getIconKey,
  isDisabled,
  renderAfterOption,
  orientation = 'horizontal',
  className = '',
}) => {
  const isVerticalOnly = orientation === 'vertical';
  const isResponsiveVertical = orientation === 'vertical-mobile';
  const hasVerticalLayout = isVerticalOnly || isResponsiveVertical;

  const containerClassName = isVerticalOnly
    ? `flex w-full flex-col gap-1.5 ${className}`.trim()
    : isResponsiveVertical
      ? `flex w-full flex-col gap-1.5 lg:max-w-full lg:flex-row lg:items-start lg:gap-1.5 lg:overflow-x-auto ${className}`.trim()
      : `flex max-w-full items-start gap-1.5 overflow-x-auto ${className}`.trim();

  return (
    <div id={id} role="group" aria-label="وضعیت فعالیت" data-orientation={orientation} className={containerClassName}>
      {options.map((option) => {
        const value = String(option.value || '').trim();
        const active = value === String(currentValue || '').trim();
        const color = getColor?.(value, option) || (task ? getTaskStatusSwatchColor(value, task) : option.color) || '#64748b';
        const disabled = savingValue !== null || Boolean(isDisabled?.(value, option));

        const buttonClassName = isVerticalOnly
          ? [
              'group flex min-h-[42px] w-full shrink-0 items-center gap-2.5 rounded-xl border px-2 py-1.5 text-right transition',
              active
                ? 'border-gray-200/90 bg-white shadow-sm dark:border-white/15 dark:bg-white/10'
                : 'border-transparent bg-transparent enabled:hover:bg-white/80 dark:enabled:hover:bg-white/5',
            ].join(' ')
          : isResponsiveVertical
            ? [
                'group flex min-h-[42px] w-full shrink-0 items-center gap-2.5 rounded-xl border px-2 py-1.5 text-right transition',
                active
                  ? 'border-gray-200/90 bg-white shadow-sm dark:border-white/15 dark:bg-white/10 lg:border-transparent lg:bg-transparent lg:shadow-none dark:lg:border-transparent dark:lg:bg-transparent'
                  : 'border-transparent bg-transparent enabled:hover:bg-white/80 dark:enabled:hover:bg-white/5',
                'lg:min-h-0 lg:w-[4.25rem] lg:flex-col lg:items-center lg:gap-1 lg:rounded-lg lg:border-transparent lg:px-1.5 lg:py-1 lg:text-center lg:enabled:hover:-translate-y-0.5 lg:enabled:hover:bg-white lg:enabled:hover:shadow-[0_10px_22px_rgba(15,23,42,0.10)] dark:lg:enabled:hover:bg-white/10 dark:lg:enabled:hover:shadow-[0_10px_22px_rgba(0,0,0,0.22)]',
              ].join(' ')
            : TASK_STATUS_TILE_CLASS_NAME;

        const iconClassName = isVerticalOnly
          ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[15px] shadow-sm transition group-hover:scale-105'
          : isResponsiveVertical
            ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[15px] shadow-sm transition group-hover:scale-105 lg:h-9 lg:w-9 lg:text-[17px] lg:group-hover:scale-110 lg:group-hover:ring-2 lg:group-hover:ring-offset-1 lg:group-hover:ring-offset-white dark:lg:group-hover:ring-offset-slate-950'
            : TASK_STATUS_TILE_ICON_CLASS_NAME;

        const labelClassName = isVerticalOnly
          ? `min-w-0 flex-1 line-clamp-2 text-[11px] leading-4 ${active ? 'font-black text-gray-800 dark:text-white' : 'font-semibold text-gray-600 dark:text-gray-300'}`
          : isResponsiveVertical
            ? `min-w-0 flex-1 line-clamp-2 text-[11px] leading-4 lg:flex-none lg:min-h-[1.5rem] lg:text-[10px] lg:leading-3 ${active ? 'font-black text-gray-800 dark:text-white lg:text-gray-700 dark:lg:text-gray-100' : 'font-semibold text-gray-600 dark:text-gray-300 dark:lg:text-gray-400'}`
            : `line-clamp-2 min-h-[1.5rem] text-[10px] leading-3 ${active ? 'font-black text-gray-700 dark:text-gray-100' : 'font-semibold text-gray-600 dark:text-gray-400'}`;

        return (
          <React.Fragment key={value}>
            <button
              type="button"
              onClick={() => { if (!disabled) void onChange?.(value); }}
              disabled={disabled}
              className={buttonClassName}
              aria-label={`تغییر وضعیت به ${String(option.label || value)}`}
              aria-pressed={active}
              title={String(option.label || value)}
            >
              <span
                className={iconClassName}
                style={{
                  color: active ? '#fff' : color,
                  opacity: active ? 1 : 0.48,
                  backgroundColor: active ? color : `${color}0f`,
                  boxShadow: active ? `0 8px 18px ${color}33` : '0 2px 8px rgba(15, 23, 42, 0.05)',
                }}
              >
                {savingValue === value
                  ? <ClockCircleOutlined spin />
                  : <TaskStatusIcon iconKey={getIconKey?.(value, option) || option.icon || (task ? getTaskStatusIconKey(value, task) : undefined)} />}
              </span>
              <span className={labelClassName}>
                {option.label}
              </span>
              {hasVerticalLayout && active ? (
                <span
                  aria-hidden="true"
                  className={isResponsiveVertical ? 'h-2 w-2 shrink-0 rounded-full lg:hidden' : 'h-2 w-2 shrink-0 rounded-full'}
                  style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}88` }}
                />
              ) : null}
            </button>
            {renderAfterOption?.(value, option)}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export default TaskStatusActionStrip;
