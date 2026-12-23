import { WorkflowAction, WorkflowCondition } from '../../../utils/workflowTypes';
import type { WorkflowBranchPath } from '../../../utils/workflowGraphModel';

export type FlowSelection =
  | { kind: 'trigger' }
  | { kind: 'conditions' }
  | { kind: 'action'; actionId: string };

export type FlowHeaderContext = {
  title?: string;
  moduleId?: string | null;
  moduleLabel?: string | null;
  /** برای اتوماسیون‌های فرآیند: ماژول اصلی + ماژول‌های هدف */
  primaryModuleLabel?: string | null;
  targetModuleLabels?: string[];
  executionModeLabel?: string | null;
  isActive?: boolean;
};

export type FlowDocument = {
  triggerTitle: string;
  triggerSummary: string;
  executionModeLabel?: string;
  isActive: boolean;
  conditionsAll: WorkflowCondition[];
  conditionsAny: WorkflowCondition[];
  actions: WorkflowAction[];
  header?: FlowHeaderContext;
};

export type FlowCallbacks = {
  onSelect: (selection: FlowSelection | null) => void;
  onAddAction: (insertIndex: number, branchPath?: WorkflowBranchPath | null) => void;
  onOpenPalette?: () => void;
  onDropNewAction?: (type: string, position: { x: number; y: number }) => void;
  onConnectNodes?: (sourceActionId: string | null, sourceHandle: string | null, targetActionId: string) => void;
  onMoveAction: (actionId: string, direction: -1 | 1) => void;
  onDeleteAction: (actionId: string) => void;
  onDuplicateAction: (actionId: string) => void;
  onToggleDisableAction?: (actionId: string) => void;
  onUpdateNodePosition?: (actionId: string, position: { x: number; y: number }) => void;
  onResetLayout?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
};
