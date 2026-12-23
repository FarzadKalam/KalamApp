import {
  PROCESS_AUTOMATION_TRIGGER_LABELS,
  ProcessAutomationRule,
  filterEditableAutomationConditions,
} from '../../../utils/processAutomationTypes';
import {
  WorkflowTriggerSummaryInput,
  getModuleSingularTitleFa,
  getWorkflowTriggerLabelFa,
  getWorkflowTriggerSummaryFa,
} from '../../../utils/workflowActionSummary';
import { WorkflowAction, WorkflowCondition } from '../../../utils/workflowTypes';
import { FlowDocument } from './flowTypes';

export type WorkflowFlowDocumentInput = WorkflowTriggerSummaryInput & {
  workflowName?: string | null;
  module_id?: string | null;
  is_active?: boolean | null;
  conditionsAll: WorkflowCondition[];
  conditionsAny: WorkflowCondition[];
  actions: WorkflowAction[];
};

const getExecutionModeLabelFa = (triggerType?: string | null, executionMode?: string | null) => {
  if (String(triggerType || '') === 'interval') return 'بازهٔ زمانی';
  return String(executionMode || 'first_match') === 'every_match'
    ? 'هر بار در تطابق'
    : 'یک‌بار (اولین تطابق)';
};

export const buildWorkflowFlowDocument = (input: WorkflowFlowDocumentInput): FlowDocument => {
  const moduleId = input?.module_id || null;
  const moduleLabel = moduleId ? getModuleSingularTitleFa(moduleId) : null;
  return {
    triggerTitle: getWorkflowTriggerLabelFa(input?.trigger_type, moduleId),
    triggerSummary: getWorkflowTriggerSummaryFa(input, moduleId),
    executionModeLabel: getExecutionModeLabelFa(input?.trigger_type, input?.execution_mode),
    isActive: input?.is_active !== false,
    conditionsAll: Array.isArray(input?.conditionsAll) ? input.conditionsAll : [],
    conditionsAny: Array.isArray(input?.conditionsAny) ? input.conditionsAny : [],
    actions: Array.isArray(input?.actions) ? input.actions : [],
    header: {
      title: String(input?.workflowName || '').trim() || 'گردش کار بدون نام',
      moduleId,
      moduleLabel,
      executionModeLabel: getExecutionModeLabelFa(input?.trigger_type, input?.execution_mode),
      isActive: input?.is_active !== false,
    },
  };
};

export const processRuleToFlowDocument = (
  rule: ProcessAutomationRule | null | undefined,
  meta?: {
    primaryModuleLabel?: string | null;
    targetModuleLabels?: string[];
  },
): FlowDocument => {
  const triggerType = String(rule?.trigger_type || 'on_upsert');
  const triggerTitle =
    (PROCESS_AUTOMATION_TRIGGER_LABELS as Record<string, string>)[triggerType] || 'اجرای نامشخص';
  const triggerSummary = triggerType === 'interval'
    ? getWorkflowTriggerSummaryFa({
        trigger_type: 'interval',
        interval_value: rule?.interval_value ?? null,
        interval_unit: rule?.interval_unit ?? null,
        interval_at: rule?.interval_at ?? null,
      })
    : triggerTitle;
  const executionModeLabel = getExecutionModeLabelFa(triggerType, rule?.execution_mode);

  return {
    triggerTitle,
    triggerSummary,
    executionModeLabel,
    isActive: rule?.is_active !== false,
    conditionsAll: filterEditableAutomationConditions(rule?.conditions_all),
    conditionsAny: filterEditableAutomationConditions(rule?.conditions_any),
    actions: Array.isArray(rule?.actions) ? (rule?.actions as WorkflowAction[]) : [],
    header: {
      title: String(rule?.name || '').trim() || 'اتوماسیون فرآیند',
      primaryModuleLabel: meta?.primaryModuleLabel || null,
      targetModuleLabels: meta?.targetModuleLabels || [],
      executionModeLabel,
      isActive: rule?.is_active !== false,
    },
  };
};
