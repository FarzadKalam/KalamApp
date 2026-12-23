import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Input, Modal, Spin, Tag } from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import ProfileAvatar from '../common/ProfileAvatar';
import {
  APPROVAL_STATUS_META,
  canUserApproveRecord,
  canUserOverrideApproval,
  decideRecordApproval,
  fetchRecordApprovalHistory,
  fetchViewerApprovalContext,
  subscribeRecordApprovalChanges,
  type RecordApprovalState,
  type RecordApprovalViewerContext,
} from '../../utils/recordApprovalRuntime';
import { resolveApprovalTargetNames } from './RecordApprovalBadge';
import { formatCompactPersianDateTime, toPersianNumber } from '../../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

type RecordApprovalsSidebarPanelProps = {
  moduleId: string;
  recordId: string;
  allUsers?: any[];
  allRoles?: any[];
};

const RecordApprovalsSidebarPanel: React.FC<RecordApprovalsSidebarPanelProps> = ({
  moduleId,
  recordId,
  allUsers = [],
  allRoles = [],
}) => {
  const { message } = App.useApp();
  const [items, setItems] = useState<RecordApprovalState[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState<RecordApprovalViewerContext | null>(null);
  const [modalTarget, setModalTarget] = useState<{
    approval: RecordApprovalState;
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [history, viewerCtx] = await Promise.all([
        fetchRecordApprovalHistory(moduleId, recordId),
        fetchViewerApprovalContext(),
      ]);
      setItems(history);
      setViewer(viewerCtx);
    } catch (err) {
      message.error(toFaErrorMessage(err as any, 'بارگذاری تاریخچه تاییدیه‌ها ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [message, moduleId, recordId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => subscribeRecordApprovalChanges((event) => {
    if (!event.moduleId || (event.moduleId === moduleId && event.recordId === recordId)) {
      void load();
    }
  }), [load, moduleId, recordId]);

  const submitDecision = async () => {
    if (!modalTarget?.approval.id) return;
    if (
      modalTarget.decision === 'rejected'
      && modalTarget.approval.requireRejectNote
      && !note.trim()
    ) {
      message.warning('ثبت یادداشت برای رد تاییدیه الزامی است.');
      return;
    }
    setSubmitting(true);
    try {
      await decideRecordApproval({
        approvalId: modalTarget.approval.id,
        decision: modalTarget.decision,
        note: note.trim() || null,
        isOverride: modalTarget.isOverride,
        runFollowUpActions: true,
      });
      setModalTarget(null);
      setNote('');
      await load();
      message.success('تصمیم تاییدیه ثبت شد.');
    } catch (err) {
      message.error(toFaErrorMessage(err as any, 'ثبت تصمیم تاییدیه ناموفق بود.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spin />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Empty description="هنوز تاییدیه‌ای برای این رکورد ثبت نشده است." />
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-3 pb-4">
      {items.map((item) => {
        const status = item.status || 'pending';
        const meta = APPROVAL_STATUS_META[status];
        const approverNames = resolveApprovalTargetNames(item.approverTargets, allUsers, allRoles);
        const managerNames = resolveApprovalTargetNames(item.overrideManagerTargets, allUsers, allRoles);
        const requester = item.requestedBy ? userById.get(String(item.requestedBy)) : null;
        const requesterName = String(requester?.full_name || requester?.display_name || requester?.name || '').trim() || 'سیستم';
        const canApprove = canUserApproveRecord(item, viewer);
        const canOverride = canUserOverrideApproval(item, viewer);

        return (
          <div
            key={item.id || `${item.roundNumber}`}
            className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-[#1e1e1e]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Tag
                  className="!m-0 !inline-flex !items-center !gap-1 !rounded-full !text-[11px]"
                  style={{ background: meta.bg, color: meta.color, borderColor: meta.border }}
                >
                  {status === 'pending' ? <ClockCircleOutlined /> : null}
                  {status === 'approved' ? <CheckCircleOutlined /> : null}
                  {status === 'rejected' ? <CloseCircleOutlined /> : null}
                  {status === 'canceled' ? <StopOutlined /> : null}
                  <span>{meta.label}</span>
                </Tag>
                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                  دور {toPersianNumber(item.roundNumber)}
                </span>
              </div>
              {item.requestedAt ? (
                <span className="text-[11px] text-gray-400">
                  {formatCompactPersianDateTime(item.requestedAt)}
                </span>
              ) : null}
            </div>

            <div className="mt-2 space-y-1.5 text-xs text-gray-700 dark:text-gray-200">
              <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                <span>درخواست‌کننده:</span>
                <span className="font-medium text-gray-700 dark:text-gray-200">{requesterName}</span>
                <span>•</span>
                <span>{item.decisionMode === 'all_approvers' ? 'اجماع همه' : 'اولین تایید/رد'}</span>
              </div>
              {item.requestReason ? (
                <div className="rounded-lg bg-gray-50 px-2 py-1 text-[11px] dark:bg-white/5">
                  {item.requestReason}
                </div>
              ) : null}
              {approverNames.length > 0 ? (
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  تاییدکنندگان: <span className="text-gray-800 dark:text-gray-200">{approverNames.join('، ')}</span>
                </div>
              ) : null}
              {managerNames.length > 0 ? (
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  مدیران تاییدیه: <span className="text-gray-800 dark:text-gray-200">{managerNames.join('، ')}</span>
                </div>
              ) : null}
            </div>

            {item.decisions.length > 0 ? (
              <div className="mt-2.5 space-y-1.5 border-t border-gray-100 pt-2 dark:border-gray-700/70">
                {item.decisions.map((decision, idx) => {
                  const actor = decision.user_id ? userById.get(String(decision.user_id)) : null;
                  const actorName = String(actor?.full_name || actor?.display_name || actor?.name || '').trim() || 'کاربر سازمان';
                  const actorAvatar = actor?.avatar_url || actor?.image_url || null;
                  const dMeta = APPROVAL_STATUS_META[decision.decision] || APPROVAL_STATUS_META.pending;
                  return (
                    <div
                      key={`${decision.user_id}-${idx}`}
                      className="flex flex-col gap-1 rounded-lg bg-gray-50/80 px-2 py-1.5 text-[11px] dark:bg-white/5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <ProfileAvatar src={actorAvatar} name={actorName} size={18} />
                          <span className="font-semibold text-gray-800 dark:text-gray-100">{actorName}</span>
                          {decision.via_override ? (
                            <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                              مدیریتی
                            </span>
                          ) : null}
                        </span>
                        <span className="font-semibold" style={{ color: dMeta.color }}>
                          {dMeta.label}
                        </span>
                      </div>
                      {decision.note ? (
                        <div className="text-gray-600 dark:text-gray-300">{decision.note}</div>
                      ) : null}
                      {decision.decided_at ? (
                        <div className="text-[10px] text-gray-400">
                          {formatCompactPersianDateTime(decision.decided_at)}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {status === 'pending' && (canApprove || canOverride) ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-2 dark:border-gray-700/70">
                {canApprove ? (
                  <>
                    <Button
                      size="small"
                      type="primary"
                      className="!rounded-lg !border-emerald-600 !bg-emerald-600"
                      icon={<CheckCircleOutlined />}
                      onClick={() => { setNote(''); setModalTarget({ approval: item, decision: 'approved', isOverride: false }); }}
                    >
                      تایید
                    </Button>
                    <Button
                      size="small"
                      danger
                      className="!rounded-lg"
                      icon={<CloseCircleOutlined />}
                      onClick={() => { setNote(''); setModalTarget({ approval: item, decision: 'rejected', isOverride: false }); }}
                    >
                      رد
                    </Button>
                  </>
                ) : null}
                {canOverride ? (
                  <Button
                    size="small"
                    type="text"
                    className="!rounded-lg"
                    icon={<StopOutlined />}
                    onClick={() => { setNote(''); setModalTarget({ approval: item, decision: 'canceled', isOverride: true }); }}
                  >
                    لغو
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}

      <Modal
        open={Boolean(modalTarget)}
        title={
          modalTarget?.decision === 'approved'
            ? 'ثبت تایید'
            : modalTarget?.decision === 'rejected'
              ? 'ثبت رد تاییدیه'
              : 'لغو درخواست تایید'
        }
        onCancel={() => !submitting && setModalTarget(null)}
        onOk={() => void submitDecision()}
        confirmLoading={submitting}
        okText="ثبت"
        cancelText="انصراف"
        destroyOnHidden
        zIndex={2300}
      >
        <div className="pt-2" dir="rtl">
          <Input.TextArea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={modalTarget?.decision === 'rejected' ? 'علت رد تاییدیه...' : 'یادداشت (اختیاری)...'}
            maxLength={1000}
            showCount
          />
        </div>
      </Modal>
    </div>
  );
};

export default RecordApprovalsSidebarPanel;
