import React, { lazy, Suspense, useMemo, useState } from 'react';
import { App, Button, Input, Modal, Space, Spin, Tag } from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  LinkOutlined,
  RobotOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import {
  formatPendingApprovalSummary,
  getAgentTitleFa,
  resolvePendingApprovalAgentKey,
} from '../../utils/aiAgentCatalog';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { AiAgentAvatar } from './AiAgentIcon';

const AssistantPanel = lazy(() => import('./AssistantPanel'));

const getModuleTitle = (moduleId: string): string => (
  MODULES[moduleId]?.titles?.faSingular || MODULES[moduleId]?.titles?.fa || moduleId
);

const isAutonomousApprovalItem = (action: any): boolean => {
  if (!action || typeof action !== 'object') return false;
  const scope = String(action?.approval_scope || '').trim().toLowerCase();
  if (scope === 'autonomous_action') return true;
  if (scope === 'interactive_chat') return false;
  const sourceType = String(action?.source_type || action?.proposed_payload?.source_type || '').trim().toLowerCase();
  if (['background_agent', 'workflow_automation', 'agent_task'].includes(sourceType)) return true;
  const channel = String(action?.channel || '').trim().toLowerCase();
  const actionType = String(action?.action_type || '').trim().toLowerCase();
  return channel === 'background'
    || channel === 'workflow'
    || actionType === 'workflow_ai_prompt'
    || actionType.startsWith('autonomous_');
};

const SOURCE_BADGE_META: Record<string, { label: string; color: string }> = {
  background_agent: { label: 'پایش خودکار ایجنت', color: 'purple' },
  workflow_automation: { label: 'گردش‌کار هوشمند', color: 'geekblue' },
  agent_task: { label: 'کار زمان‌بندی‌شده ایجنت', color: 'cyan' },
};

const FIELD_LABEL_FA: Record<string, string> = {
  name: 'عنوان',
  title: 'عنوان',
  description: 'توضیحات',
  status: 'وضعیت',
  due_date: 'سررسید',
  priority: 'اولویت',
  assignee_id: 'مسئول',
  notes: 'یادداشت',
};

const formatPreviewFields = (payload: Record<string, any>): Array<{ label: string; value: string }> => {
  const source = (payload?.record_values && typeof payload.record_values === 'object')
    ? payload.record_values
    : (payload?.record_payload && typeof payload.record_payload === 'object')
      ? payload.record_payload
      : null;
  if (!source) return [];
  const rows: Array<{ label: string; value: string }> = [];
  for (const [key, rawVal] of Object.entries(source)) {
    if (rawVal == null || rawVal === '' || key === 'assignee_type' || key === 'assignee_id') continue;
    const text = typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal).trim();
    if (!text) continue;
    rows.push({
      label: FIELD_LABEL_FA[key] || key,
      value: text,
    });
  }
  return rows.slice(0, 8);
};

export default function AiApprovalReviewModal({
  action,
  onClose,
  onResolved,
}: {
  action: any;
  onClose: () => void;
  onResolved?: () => void | Promise<void>;
}) {
  const { message } = App.useApp();
  const [submittingDecision, setSubmittingDecision] = useState<'approve' | 'reject' | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const threadId = action?.thread_id || action?.threadId;
  const autonomous = isAutonomousApprovalItem(action);
  const agentKey = useMemo(() => resolvePendingApprovalAgentKey(action), [action]);
  const formatted = useMemo(
    () => (action ? formatPendingApprovalSummary(action, getModuleTitle) : null),
    [action],
  );

  const payload = action?.proposed_payload && typeof action.proposed_payload === 'object'
    ? action.proposed_payload
    : {};
  const previewFields = useMemo(() => formatPreviewFields(payload), [payload]);
  const sourceType = String(action?.source_type || payload?.source_type || 'background_agent').trim();
  const sourceMeta = SOURCE_BADGE_META[sourceType] || SOURCE_BADGE_META.background_agent;
  const relatedModuleId = String(payload?.related_module_id || action?.module_id || '').trim();
  const relatedRecordId = String(payload?.related_record_id || action?.record_id || '').trim();
  const reasonFa = String(payload?.reason_fa || payload?.finding_message_fa || '').trim();
  const workflowAnswer = String(payload?.answer || '').trim();

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!action?.id || submittingDecision) return;
    setSubmittingDecision(decision);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: {
          action: 'resolve_waiting_approval',
          actionLogId: action.id,
          decision,
          ...(decision === 'reject' && rejectReason.trim() ? { reason: rejectReason.trim() } : {}),
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(String(data?.message || 'ثبت تصمیم ناموفق بود.'));
      }
      message.success(
        String(data?.message || (decision === 'approve' ? 'اقدام خودکار تأیید و اجرا شد.' : 'اقدام پیشنهادی رد شد.')),
      );
      setRejectReason('');
      await onResolved?.();
      onClose();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'ثبت تصمیم تأیید/رد ناموفق بود.'));
    } finally {
      setSubmittingDecision(null);
    }
  };

  if (autonomous) {
    return (
      <Modal
        open={Boolean(action)}
        title={
          <div className="flex items-center gap-2" dir="rtl">
            <AiAgentAvatar agentKey={agentKey} size={28} />
            <span className="font-bold">بررسی و تأیید اقدام خودکار ایجنت</span>
            <Tag color={sourceMeta.color} className="m-0 text-[11px]">
              <ThunderboltOutlined className="ml-1" />
              {sourceMeta.label}
            </Tag>
          </div>
        }
        onCancel={onClose}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2" dir="rtl">
            <div>
              {relatedModuleId && relatedRecordId ? (
                <Button
                  size="small"
                  icon={<LinkOutlined />}
                  onClick={() => {
                    window.open(`/${relatedModuleId}/${relatedRecordId}`, '_blank', 'noopener,noreferrer');
                  }}
                >
                  مشاهده رکورد مرتبط
                </Button>
              ) : null}
            </div>
            <Space>
              <Button onClick={onClose} disabled={Boolean(submittingDecision)}>
                انصراف
              </Button>
              <Button
                danger
                icon={<CloseOutlined />}
                loading={submittingDecision === 'reject'}
                disabled={Boolean(submittingDecision) && submittingDecision !== 'reject'}
                onClick={() => void handleDecision('reject')}
              >
                رد اقدام
              </Button>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                loading={submittingDecision === 'approve'}
                disabled={Boolean(submittingDecision) && submittingDecision !== 'approve'}
                onClick={() => void handleDecision('approve')}
              >
                تأیید و اجرا
              </Button>
            </Space>
          </div>
        }
        width="min(96vw, 680px)"
        destroyOnHidden
        zIndex={31000}
      >
        <div className="space-y-3 py-1" dir="rtl" data-testid="autonomous-approval-review">
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 dark:border-amber-500/20 dark:bg-amber-500/10">
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
              <RobotOutlined />
              <span className="font-bold">{getAgentTitleFa(agentKey)}</span>
              {formatted?.titleFa ? <Tag color="gold" className="m-0 text-[11px]">{formatted.titleFa}</Tag> : null}
            </div>
            <div className="mt-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatted?.summaryFa || 'اقدام پیشنهادی آمادهٔ اجرا'}
            </div>
            {reasonFa ? (
              <div className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">
                {reasonFa}
              </div>
            ) : null}
          </div>

          {previewFields.length > 0 ? (
            <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                پیش‌نمایش داده‌های اقدام
              </div>
              <div className="space-y-1.5 text-xs">
                {previewFields.map((row, index) => (
                  <div
                    key={`${row.label}-${index}`}
                    className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-white/[0.04]"
                  >
                    <span className="shrink-0 font-semibold text-slate-500 dark:text-slate-400">{row.label}:</span>
                    <span className="text-right text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{row.value}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {workflowAnswer && previewFields.length === 0 ? (
            <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                متن پیشنهادی هوش مصنوعی
              </div>
              <div className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs leading-6 text-slate-700 dark:text-slate-200">
                {workflowAnswer}
              </div>
            </div>
          ) : null}

          {formatted && formatted.detailLines.length > 0 && previewFields.length === 0 && !workflowAnswer ? (
            <ul className="m-0 space-y-1 rounded-xl border border-slate-200/80 bg-white p-3 pr-7 text-xs text-slate-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200">
              {formatted.detailLines.map((line, idx) => (
                <li key={`detail-${idx}`}>{line}</li>
              ))}
            </ul>
          ) : null}

          <div>
            <div className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">
              دلیل رد (اختیاری — در صورت رد اقدام ثبت می‌شود)
            </div>
            <Input.TextArea
              rows={2}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="در صورت رد کردن، می‌توانید توضیح کوتاه بنویسید..."
              disabled={Boolean(submittingDecision)}
            />
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={Boolean(action)}
      title="بررسی کارت و تأیید اقدام"
      onCancel={onClose}
      footer={null}
      width="min(96vw, 1000px)"
      destroyOnHidden
      zIndex={31000}
    >
      <div className="h-[min(78dvh,800px)] min-h-0">
        {threadId ? (
          <Suspense fallback={<Spin />}>
            <AssistantPanel key={threadId} active initialThreadId={threadId} />
          </Suspense>
        ) : (
          <div role="alert">
            گفتگوی متصل به این اقدام در دسترس نیست؛ امکان اجرای بدون بررسی کارت وجود ندارد.
          </div>
        )}
      </div>
    </Modal>
  );
}
