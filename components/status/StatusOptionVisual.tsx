import React from 'react';
import TaskStatusIcon from '../tasks/TaskStatusIcon';
import { resolveStatusIconKey } from '../../utils/statusOptionPresentation';

type StatusOptionVisualProps = {
  label?: React.ReactNode;
  color?: string;
  icon?: string;
  compact?: boolean;
  value?: string | number;
};

export default function StatusOptionVisual({ label, value, color = 'default', icon, compact = false }: StatusOptionVisualProps) {
  const resolvedIcon = resolveStatusIconKey(value, label, icon);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full ${compact ? 'h-5 w-5 text-[11px]' : 'h-6 w-6 text-xs'}`}
        style={{ color: color === 'default' ? '#64748b' : color, backgroundColor: color === 'default' ? '#64748b18' : `${color}18` }}
        aria-hidden="true"
      >
        <TaskStatusIcon iconKey={resolvedIcon} />
      </span>
      <span
        className="truncate rounded-md px-1.5 py-0.5"
        style={{ color: color === 'default' ? '#475569' : color, backgroundColor: color === 'default' ? '#64748b12' : `${color}12` }}
      >{label}</span>
    </span>
  );
}
