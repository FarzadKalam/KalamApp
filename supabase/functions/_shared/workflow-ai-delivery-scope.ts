type WorkflowConditionScope = { field?: unknown; operator?: unknown };
type WorkflowDeliveryAction = { type?: string; config?: Record<string, any> };

export const WORKFLOW_AI_DELIVERY_SCOPE_MESSAGE =
  'برای ارسال زمان‌دار پیامک، ایمیل یا پیام‌رسان به‌ازای هر رکورد، یک شرط محدودکننده روی رکوردها تعیین کنید.';

export function getScheduledRecordConditions<T extends WorkflowConditionScope>(conditions: T[] | null | undefined): T[] {
  return (Array.isArray(conditions) ? conditions : []).filter(condition =>
    String(condition?.field || '').trim() && !['changed', 'changed_from', 'changed_to'].includes(String(condition.operator)),
  );
}

export function needsScheduledAiDeliveryScope(
  actions: readonly WorkflowDeliveryAction[],
  conditions: WorkflowConditionScope[],
): boolean {
  const sendsExternally = actions.some(action =>
    action.type === 'run_ai_prompt'
    && Array.isArray(action.config?.delivery_channels)
    && action.config.delivery_channels.some((channel: string) =>
      ['sms', 'email', 'bot', 'instagram', 'whatsapp'].includes(String(channel).trim().toLowerCase())),
  );
  return sendsExternally && getScheduledRecordConditions(conditions).length === 0;
}
