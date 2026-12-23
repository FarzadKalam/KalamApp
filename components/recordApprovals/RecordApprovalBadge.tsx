import React from 'react';
import { Tooltip } from 'antd';
import {
  CheckCircleFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  StopOutlined,
} from '@ant-design/icons';
import {
  APPROVAL_STATUS_META,
  type RecordApprovalState,
  type RecordApprovalTarget,
} from '../../utils/recordApprovalRuntime';

type RecordApprovalBadgeProps = {
  approvalState?: RecordApprovalState | null;
  allUsers?: any[];
  allRoles?: any[];
  showLabel?: boolean;
  className?: string;
};

export const resolveApprovalTargetNames = (
  targets: RecordApprovalTarget[],
  allUsers: any[] = [],
  allRoles: any[] = [],
): string[] => {
  const userById = new Map<string, any>();
  allUsers.forEach((u) => {
    const id = String(u?.id || '').trim();
    if (id) userById.set(id, u);
  });
  const roleById = new Map<string, any>();
  allRoles.forEach((r) => {
    const id = String(r?.id || '').trim();
    if (id) roleById.set(id, r);
  });

  return targets
    .map((target) => {
      if (target.type === 'user') {
        const user = userById.get(target.id);
        return String(user?.full_name || user?.display_name || user?.name || user?.email || '').trim() || 'کاربر سازمان';
      }
      const role = roleById.get(target.id);
      return String(role?.title || role?.name || role?.label || '').trim() || 'نقش سازمانی';
    })
    .filter(Boolean);
};

const RecordApprovalBadge: React.FC<RecordApprovalBadgeProps> = ({
  approvalState,
  allUsers = [],
  allRoles = [],
  showLabel = false,
  className = '',
}) => {
  const status = approvalState?.status;
  if (!status) return null;

  const meta = APPROVAL_STATUS_META[status];
  const targetNames = resolveApprovalTargetNames(approvalState?.approverTargets || [], allUsers, allRoles);
  const tooltip = status === 'pending' && targetNames.length > 0
    ? `منتظر تایید توسط: ${targetNames.join('، ')}`
    : approvalState?.decisionNote
      ? `${meta.label}: ${approvalState.decisionNote}`
      : meta.label;

  const icon = status === 'pending'
    ? <ClockCircleFilled style={{ color: meta.color }} />
    : status === 'approved'
      ? <CheckCircleFilled style={{ color: meta.color }} />
      : status === 'rejected'
        ? <CloseCircleFilled style={{ color: meta.color }} />
        : <StopOutlined style={{ color: meta.color }} />;

  return (
    <Tooltip title={tooltip}>
      <span
        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${className}`}
        style={showLabel ? { background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` } : undefined}
        aria-label={meta.label}
      >
        {icon}
        {showLabel ? <span>{meta.label}</span> : null}
      </span>
    </Tooltip>
  );
};

export default RecordApprovalBadge;
