import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import {
  ProcessAutomationRule,
  extractRuleNoteTextFromActions,
} from '../../../utils/processAutomationTypes';
import { MODULES } from '../../../moduleRegistry';
import { getWorkflowActionTypeLabelFa } from '../../../utils/workflowActionSummary';
import {
  WorkflowAction,
  WorkflowActionType,
  actionTypeOptions,
  createWorkflowId,
} from '../../../utils/workflowTypes';
import {
  deleteActionDeep,
  findActionDeep,
  findActionLocationDeep,
  insertActionIntoBranch,
  mapActionsDeep,
  moveActionSiblingDeep,
  toggleActionDisabledDeep,
  updateActionDeep,
  type WorkflowBranchPath,
} from '../../../utils/workflowGraphModel';
import { getDefaultActionConfig } from '../WorkflowActionsBuilder';
import WorkflowNodePalette from '../WorkflowNodePalette';
import ProcessAutomationRuleInspector, {
  ProcessAutomationRuleInspectorContext,
} from './ProcessAutomationRuleInspector';
import WorkflowFlowSurface from './WorkflowFlowSurface';
import { processRuleToFlowDocument } from './flowAdapters';
import { FlowSelection } from './flowTypes';

type ProcessAutomationFlowModalProps = {
  open: boolean;
  onClose: () => void;
  rule: ProcessAutomationRule | null;
  onPatch: (patch: Partial<ProcessAutomationRule>) => void;
  context: ProcessAutomationRuleInspectorContext;
  disabled?: boolean;
  zIndex?: number;
};

const ProcessAutomationFlowModal: React.FC<ProcessAutomationFlowModalProps> = ({
  open,
  onClose,
  rule,
  onPatch,
  context,
  disabled = false,
  zIndex = 16100,
}) => {
  const [selection, setSelection] = useState<FlowSelection | null>(null);
  const [paletteTarget, setPaletteTarget] = useState<{
    insertIndex: number;
    branchPath: WorkflowBranchPath | null;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setSelection(null);
      setPaletteTarget(null);
    }
  }, [open]);

  const primaryModuleId = String(context?.actionsBuilder?.currentModuleId || '').trim();
  const primaryModuleLabel = primaryModuleId
    ? String((MODULES as any)[primaryModuleId]?.titles?.fa || primaryModuleId)
    : null;
  const targetModuleLabels = useMemo(() => (
    (context?.actionsBuilder?.processTargetModuleIds || [])
      .map((id) => String((MODULES as any)[id]?.titles?.fa || id))
      .filter(Boolean)
  ), [context?.actionsBuilder?.processTargetModuleIds]);

  const flowDocument = useMemo(
    () => processRuleToFlowDocument(rule, { primaryModuleLabel, targetModuleLabels }),
    [primaryModuleLabel, rule, targetModuleLabels],
  );
  const ruleActions: WorkflowAction[] = useMemo(
    () => (Array.isArray(rule?.actions) ? (rule?.actions as WorkflowAction[]) : []),
    [rule]
  );

  const applyActionsPatch = useCallback((next: WorkflowAction[]) => {
    onPatch({
      actions: next,
      note_text: extractRuleNoteTextFromActions(next),
    });
  }, [onPatch]);

  const allowedTypes = useMemo(() => (
    actionTypeOptions.filter((option) => (
      ![
        'send_note',
        'send_sms',
        'send_whatsapp_message',
        'send_email',
        'send_bot_message',
        'send_web_form_link',
        'reply_instagram_comment',
        'execute_workflow',
      ].includes(option.value)
    ))
  ), []);

  const handleAddAction = useCallback((insertIndex: number, branchPath?: WorkflowBranchPath | null) => {
    if (disabled) return;
    setPaletteTarget({ insertIndex, branchPath: branchPath || null });
  }, [disabled]);

  const handleSelectPaletteType = useCallback((type: WorkflowActionType) => {
    if (!paletteTarget || disabled) return;
    const newAction: WorkflowAction = {
      id: createWorkflowId(),
      type,
      config: getDefaultActionConfig(type),
    };
    applyActionsPatch(insertActionIntoBranch(ruleActions, paletteTarget.branchPath, paletteTarget.insertIndex, newAction));
    setPaletteTarget(null);
    setSelection({ kind: 'action', actionId: newAction.id });
  }, [applyActionsPatch, disabled, paletteTarget, ruleActions]);

  const handleMoveAction = useCallback((actionId: string, direction: -1 | 1) => {
    applyActionsPatch(moveActionSiblingDeep(ruleActions, actionId, direction));
  }, [ruleActions, applyActionsPatch]);

  const handleDeleteAction = useCallback((actionId: string) => {
    applyActionsPatch(deleteActionDeep(ruleActions, actionId));
    setSelection((prev) => (
      prev?.kind === 'action' && String(prev.actionId) === String(actionId) ? null : prev
    ));
  }, [ruleActions, applyActionsPatch]);

  const handleDuplicateAction = useCallback((actionId: string) => {
    const loc = findActionLocationDeep(ruleActions, actionId);
    if (!loc) return;
    const cloned: WorkflowAction = {
      id: createWorkflowId(),
      type: loc.action.type,
      config: JSON.parse(JSON.stringify(loc.action.config || {})),
    };
    applyActionsPatch(insertActionIntoBranch(ruleActions, loc.branchPath, loc.index + 1, cloned));
    setSelection({ kind: 'action', actionId: cloned.id });
  }, [ruleActions, applyActionsPatch]);

  const handleToggleDisable = useCallback((actionId: string) => {
    applyActionsPatch(toggleActionDisabledDeep(ruleActions, actionId));
  }, [ruleActions, applyActionsPatch]);

  const handleUpdateNodePosition = useCallback((actionId: string, position: { x: number; y: number }) => {
    applyActionsPatch(updateActionDeep(ruleActions, actionId, (item) => ({
      ...item,
      config: { ...(item.config || {}), _ui_pos: position },
    })));
  }, [ruleActions, applyActionsPatch]);

  const handleResetLayout = useCallback(() => {
    applyActionsPatch(mapActionsDeep(ruleActions, (item) => {
      if (!item.config || !('_ui_pos' in item.config)) return item;
      const { _ui_pos: _removed, ...rest } = item.config;
      return { ...item, config: rest };
    }));
  }, [ruleActions, applyActionsPatch]);

  const inspectorTitle = useCallback((currentSelection: FlowSelection): string => {
    if (currentSelection.kind === 'trigger') return 'مشخصات و شرایط اجرا';
    if (currentSelection.kind === 'conditions') return 'شرط‌ها';
    const action = findActionDeep(ruleActions, String(currentSelection.actionId));
    return action ? getWorkflowActionTypeLabelFa(action.type) : 'تنظیمات اقدام';
  }, [ruleActions]);

  const renderInspector = useCallback((currentSelection: FlowSelection): React.ReactNode => {
    if (!rule) return null;
    return (
      <ProcessAutomationRuleInspector
        rule={rule}
        selection={currentSelection}
        onPatch={onPatch}
        context={context}
        disabled={disabled}
      />
    );
  }, [rule, onPatch, context, disabled]);

  const ruleName = String(rule?.name || '').trim() || 'اتوماسیون بدون نام';

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`نمای دیاگرام اتوماسیون — ${ruleName}`}
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
      styles={{ body: { height: 'calc(100vh - 110px)', padding: 0, overflow: 'hidden' } }}
      zIndex={zIndex}
      destroyOnHidden
      footer={null}
    >
      <WorkflowFlowSurface
        document={flowDocument}
        selection={selection}
        readOnly={disabled}
        onSelect={setSelection}
        onAddAction={handleAddAction}
        onMoveAction={handleMoveAction}
        onDeleteAction={handleDeleteAction}
        onDuplicateAction={handleDuplicateAction}
        onToggleDisableAction={handleToggleDisable}
        onUpdateNodePosition={handleUpdateNodePosition}
        onResetLayout={handleResetLayout}
        inspectorTitle={inspectorTitle}
        renderInspector={renderInspector}
      />
      <WorkflowNodePalette
        open={Boolean(paletteTarget)}
        onClose={() => setPaletteTarget(null)}
        allowedTypes={allowedTypes}
        onSelect={handleSelectPaletteType}
        zIndex={zIndex + 80}
      />
    </Modal>
  );
};

export default ProcessAutomationFlowModal;
