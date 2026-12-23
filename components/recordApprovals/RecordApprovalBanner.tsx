import React, { useMemo, useState } from 'react';
import { App, Button, Input, Modal, Tag, Tooltip } from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  LockOutlined,
  StopOutlined,
  EditOutlined,
} from '@ant-design/icons';
import ProfileAvatar from '../common/ProfileAvatar';
import {
  APPROVAL_STATUS_META,
  canUserApproveRecord,
  canUserOverrideApproval,
  decideRecordApproval,
  type RecordApprovalState,
  type RecordApprovalTarget,
  type RecordApprovalViewerContext,
} from '../../utils/recordApprovalRuntime';
import { formatCompactPersianDateTime, toPersianNumber } from '../../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

type RecordApprovalBannerProps = {
  approvalState?: RecordApprovalState | null;
  viewer?: RecordApprovalViewerContext | null;
  allUsers?: any[];
  allRoles?: any[];
  sticky?: boolean;
  compact?: boolean;
  onUpdated?: (next: RecordApprovalState) => void;
};

const renderTargetChip = (
  target: RecordApprovalTarget,
  userById: Map<string, any>,
  roleById: Map<string, any>,
  approvedUserIds: Set<string>,
  approvedRoleIds: Set<string>,
) => {
  if (target.type === 'user') {
    const user = userById.get(target.id);
    const name = String(user?.full_name || user?.display_name || user?.name || user?.email || '').trim() || 'کاربر سازمان';
    const avatarUrl = user?.avatar_url || user?.image_url || null;
    const done = approvedUserIds.has(target.id);
    return (
      <span
        key={`user:${target.id}`}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs ${
          done
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            : 'border-amber-200/80 bg-white/80 text-gray-800 dark:border-amber-800/60 dark:bg-[#232323] dark:text-gray-100'
        }`}
      >
        <ProfileAvatar src={avatarUrl} name={name} size={18} />
        <span className="font-medium">{name}</span>
        {done ? <CheckCircleOutlined className="text-[11px] text-emerald-500" /> : null}
      </span>
    );
  }

  const role = roleById.get(target.id);
  const title = String(role?.title || role?.name || role?.label || '').trim() || 'نقش سازمانی';
  const done = approvedRoleIds.has(target.id);
  return (
    <span
      key={`role:${target.id}`}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
        done
          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'border-amber-200/80 bg-white/80 text-gray-800 dark:border-amber-800/60 dark:bg-[#232323] dark:text-gray-100'
      }`}
    >
      <span className="font-medium">نقش: {title}</span>
      {done ? <CheckCircleOutlined className="text-[11px] text-emerald-500" /> : null}
    </span>
  );
};

const RecordApprovalBanner: React.FC<RecordApprovalBannerProps> = ({
  approvalState,
  viewer,
  allUsers = [],
  allRoles = [],
  sticky = true,
  compact = false,
  onUpdated,
}) => {
  const { message } = App.useApp();
  const [modalAction, setModalAction] = useState<{
    decision: 'approved' | 'rejected' | 'canceled';
    isOverride: boolean;
  } | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userById = useMemo(() => {
    const map = new Map<string, any>();
    allUsers.forEach((u) => {
      const id = String(u?.id || '').trim();
      if (id) map.set(id, u);
    });
    return map;
  }, [allUsers]);

  const roleById = useMemo(() => {
    const map = new Map<string, any>();
    allRoles.forEach((r) => {
      const id = String(r?.id || '').trim();
      if (id) map.set(id, r);
    });
    return map;
  }, [allRoles]);

  if (!approvalState || !approvalState.status || !approvalState.id) return null;

  const { status } = approvalState;
  const meta = APPROVAL_STATUS_META[status];
  const canApprove = canUserApproveRecord(approvalState, viewer);
  const canOverride = canUserOverrideApproval(approvalState, viewer);
  const approvedUserIds = new Set(
    (approvalState.decisions || [])
      .filter((d) => d.decision === 'approved' && d.user_id)
      .map((d) => String(d.user_id)),
  );
  const approvedRoleIds = new Set(
    (approvalState.decisions || [])
      .filter((d) => d.decision === 'approved' && d.role_id)
      .map((d) => String(d.role_id)),
  );

  const decidedUser = approvalState.decidedBy ? userById.get(String(approvalState.decidedBy)) : null;
  const decidedName = String(decidedUser?.full_name || decidedUser?.display_name || decidedUser?.name || '').trim() || 'کاربر سازمان';
  const decidedAvatar = decidedUser?.avatar_url || decidedUser?.image_url || null;

  const openModal = (decision: 'approved' | 'rejected' | 'canceled', isOverride = false) => {
    setNote('');
    setModalAction({ decision, isOverride });
  };

  const handleConfirmDecision = async () => {
    if (!modalAction || !approvalState.id) return;
    if (
      modalAction.decision === 'rejected'
      && approvalState.requireRejectNote
      && !note.trim()
    ) {
      message.warning('لطفاً یادداشت دلیل رد تاییدیه را بنویسید.');
      return;
    }

    setSubmitting(true);
    try {
      const next = await decideRecordApproval({
        approvalId: approvalState.id,
        decision: modalAction.decision,
        note: note.trim() || null,
        isOverride: modalAction.isOverride,
        runFollowUpActions: true,
      });
      onUpdated?.(next);
      setModalAction(null);
      setNote('');
      if (next.status === 'pending') {
        message.success('رای تایید شما ثبت شد و منتظر سایر تاییدکنندگان است.');
      } else if (next.status === 'approved') {
        message.success('رکورد تایید شد.');
      } else if (next.status === 'rejected') {
        message.success('رکورد رد شد.');
      } else {
        message.success('درخواست تایید لغو شد.');
      }
    } catch (err) {
      message.error(toFaErrorMessage(err as any, 'ثبت تصمیم تاییدیه ناموفق بود.'));
    } finally {
      setSubmitting(false);
    }
  };

  const stickyClasses = sticky ? 'sticky top-0 z-30' : '';
  const editHint = approvalState.editMode === 'disabled'
    ? 'ویرایش قفل شده'
    : approvalState.editMode === 'role_based'
      ? 'ویرایش مطابق دسترسی کاربر'
      : `فقط ${toPersianNumber(approvalState.editableFields.length)} فیلد قابل ویرایش`;

  return (
    <>
      <div
        dir="rtl"
        className={`${stickyClasses} mb-3 rounded-2xl border px-3.5 ${compact ? 'py-2' : 'py-2.5'} backdrop-blur-md transition-colors`}
        style={{
          background: status === 'pending'
            ? 'rgba(245, 158, 11, 0.10)'
            : status === 'approved'
              ? 'rgba(16, 185, 129, 0.08)'
              : status === 'rejected'
                ? 'rgba(244, 63, 94, 0.09)'
                : 'rgba(100, 116, 139, 0.09)',
          borderColor: meta.border,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: meta.color }}>
              {status === 'pending' ? <ClockCircleOutlined /> : null}
              {status === 'approved' ? <CheckCircleOutlined /> : null}
              {status === 'rejected' ? <CloseCircleOutlined /> : null}
              {status === 'canceled' ? <StopOutlined /> : null}
              <span>
                {status === 'pending' ? 'این رکورد منتظر تایید است' : null}
                {status === 'approved' ? 'این رکورد تایید شده است' : null}
                {status === 'rejected' ? 'این رکورد رد شده است' : null}
                {status === 'canceled' ? 'درخواست تایید لغو شد' : null}
              </span>
            </span>

            {status === 'pending' ? (
              <>
                <span className="text-xs text-gray-600 dark:text-gray-300">توسط:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(approvalState.approverTargets || []).map((target) =>
                    renderTargetChip(target, userById, roleById, approvedUserIds, approvedRoleIds),
                  )}
                </div>
                {approvalState.decisionMode === 'all_approvers' ? (
                  <Tag className="!m-0 !rounded-full !text-[11px]" color="gold">
                    اجماع همه ({toPersianNumber(approvedUserIds.size)} رای ثبت‌شده)
                  </Tag>
                ) : null}
                <Tag
                  className="!m-0 !inline-flex !items-center !gap-1 !rounded-full !text-[11px]"
                  color={approvalState.editMode === 'disabled' ? 'default' : 'blue'}
                >
                  {approvalState.editMode === 'disabled' ? <LockOutlined /> : <EditOutlined />}
                  <span>{editHint}</span>
                </Tag>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-700 dark:text-gray-200">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2 py-0.5 dark:bg-[#232323]">
                  <ProfileAvatar src={decidedAvatar} name={decidedName} size={18} />
                  <span className="font-semibold">{decidedName}</span>
                </span>
                {approvalState.decidedAt ? (
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">
                    {formatCompactPersianDateTime(approvalState.decidedAt)}
                  </span>
                ) : null}
                {approvalState.decisionNote ? (
                  <span className="max-w-[36rem] truncate rounded-lg bg-white/60 px-2 py-0.5 text-[11px] text-gray-700 dark:bg-black/25 dark:text-gray-200">
                    یادداشت: {approvalState.decisionNote}
                  </span>
                ) : null}
              </div>
            )}

            {status === 'pending' && approvalState.requestReason ? (
              <span className="w-full text-[11px] text-gray-600 dark:text-gray-300">
                علت درخواست: {approvalState.requestReason}
              </span>
            ) : null}
          </div>

          {status === 'pending' && (canApprove || canOverride) ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {canApprove ? (
                <>
                  <Button
                    type="primary"
                    size="small"
                    icon={<CheckCircleOutlined />}
                    className="!rounded-lg !border-emerald-600 !bg-emerald-600 hover:!bg-emerald-500"
                    onClick={() => openModal('approved', false)}
                  >
                    تایید
                  </Button>
                  <Button
                    danger
                    size="small"
                    icon={<CloseCircleOutlined />}
                    className="!rounded-lg"
                    onClick={() => openModal('rejected', false)}
                  >
                    رد
                  </Button>
                </>
              ) : canOverride ? (
                <Tooltip title="تایید اضطراری توسط مدیر تاییدیه/سازمان">
                  <Button
                    size="small"
                    icon={<CheckCircleOutlined />}
                    className="!rounded-lg !border-emerald-500 !text-emerald-600"
                    onClick={() => openModal('approved', true)}
                  >
                    تایید اضطراری
                  </Button>
                </Tooltip>
              ) : null}
              {canOverride ? (
                <Button
                  size="small"
                  type="text"
                  icon={<StopOutlined />}
                  className="!rounded-lg !text-gray-600 dark:!text-gray-300"
                  onClick={() => openModal('canceled', true)}
                >
                  لغو
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <Modal
        open={Boolean(modalAction)}
        title={
          modalAction?.decision === 'approved'
            ? (modalAction.isOverride ? 'تایید اضطراری رکورد' : 'تایید رکورد')
            : modalAction?.decision === 'rejected'
              ? 'رد تاییدیه رکورد'
              : 'لغو درخواست تایید'
        }
        onCancel={() => !submitting && setModalAction(null)}
        onOk={() => void handleConfirmDecision()}
        confirmLoading={submitting}
        okText={
          modalAction?.decision === 'approved'
            ? 'ثبت تایید'
            : modalAction?.decision === 'rejected'
              ? 'ثبت رد'
              : 'لغو درخواست'
        }
        cancelText="انصراف"
        okButtonProps={{
          danger: modalAction?.decision === 'rejected',
          className: modalAction?.decision === 'approved' ? '!bg-emerald-600 !border-emerald-600' : undefined,
        }}
        destroyOnHidden
        zIndex={2200}
      >
        <div className="space-y-3 pt-2" dir="rtl">
          <div className="text-xs text-gray-600 dark:text-gray-300">
            {modalAction?.decision === 'rejected' && approvalState.requireRejectNote
              ? 'ثبت یادداشت دلیل رد الزامی است و در تاریخچهٔ تاییدیه‌های رکورد ثبت می‌شود.'
              : 'در صورت نیاز یادداشت خود را برای ثبت در تاریخچه وارد کنید.'}
          </div>
          <Input.TextArea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={modalAction?.decision === 'rejected' ? 'علت رد تاییدیه...' : 'یادداشت (اختیاری)...'}
            maxLength={1000}
            showCount
          />
        </div>
      </Modal>
    </>
  );
};

export default RecordApprovalBanner;
