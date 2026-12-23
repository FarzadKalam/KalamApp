import React, { useCallback, useEffect } from 'react';
import { App } from 'antd';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import {
  decideRecordApproval,
  fetchMyPendingApprovals,
  subscribeRecordApprovalChanges,
} from '../../utils/recordApprovalRuntime';
import { setUiNotificationOverlayItems } from '../../utils/uiNotificationOverlayStore';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

const APPROVAL_OVERLAY_SOURCE = 'record-approvals';

const ApprovalNotificationRuntime: React.FC<{ orgId?: string | null; enabled?: boolean }> = ({
  orgId,
  enabled = true,
}) => {
  const { message } = App.useApp();
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    if (!enabled || !orgId) {
      setUiNotificationOverlayItems([], APPROVAL_OVERLAY_SOURCE);
      return;
    }
    const rows = await fetchMyPendingApprovals(30);
    setUiNotificationOverlayItems(
      rows.map((item) => {
        const modTitle = String(MODULES[item.moduleId || '']?.titles?.faSingular || MODULES[item.moduleId || '']?.titles?.fa || item.moduleId || 'رکورد');
        const targetPath = item.moduleId && item.recordId ? `/${item.moduleId}/${item.recordId}` : '/';
        return {
          id: `approval:${item.id}`,
          kind: 'approval' as const,
          channel: 'approvals' as const,
          kindLabel: 'تاییدیه',
          priority: 10,
          title: `منتظر تایید: ${modTitle}`,
          subtitle: item.decisionMode === 'all_approvers' ? 'اجماع همهٔ تاییدکنندگان' : 'اولین تایید یا رد',
          body: item.requestReason || 'برای بررسی و ثبت تایید یا رد روی این اعلان کلیک کنید.',
          createdAt: item.requestedAt || null,
          onOpen: () => {
            navigate(targetPath);
          },
          onApprove: item.id
            ? async () => {
              try {
                await decideRecordApproval({
                  approvalId: item.id!,
                  decision: 'approved',
                  runFollowUpActions: true,
                });
                message.success('تاییدیه با موفقیت ثبت شد.');
              } catch (err) {
                message.error(toFaErrorMessage(err as any, 'ثبت تاییدیه ناموفق بود.'));
              }
            }
            : undefined,
        };
      }),
      APPROVAL_OVERLAY_SOURCE,
    );
  }, [enabled, message, navigate, orgId]);

  useEffect(() => {
    if (!enabled || !orgId) {
      setUiNotificationOverlayItems([], APPROVAL_OVERLAY_SOURCE);
      return;
    }
    void refresh();
    const unsub = subscribeRecordApprovalChanges(() => {
      void refresh();
    });
    const channel = supabase
      .channel(`record-approvals-bell-${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'record_approvals', filter: `org_id=eq.${orgId}` },
        () => {
          void refresh();
        },
      )
      .subscribe();

    return () => {
      unsub();
      void supabase.removeChannel(channel);
      setUiNotificationOverlayItems([], APPROVAL_OVERLAY_SOURCE);
    };
  }, [enabled, orgId, refresh]);

  return null;
};

export default ApprovalNotificationRuntime;
