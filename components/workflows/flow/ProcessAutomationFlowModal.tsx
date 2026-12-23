import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Modal, Spin } from 'antd';
import { CloseOutlined, RobotOutlined } from '@ant-design/icons';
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
  reconnectActionAfterTarget,
  toggleActionDisabledDeep,
  updateActionDeep,
  type WorkflowBranchPath,
} from '../../../utils/workflowGraphModel';
import { parseSourceHandleToBranchPath } from './flowGraph';
import { getDefaultActionConfig } from '../WorkflowActionsBuilder';
import WorkflowNodePalette from '../WorkflowNodePalette';
import ProcessAutomationRuleInspector, {
  ProcessAutomationRuleInspectorContext,
} from './ProcessAutomationRuleInspector';
import WorkflowFlowSurface from './WorkflowFlowSurface';
import { processRuleToFlowDocument } from './flowAdapters';
import { FlowSelection } from './flowTypes';

const AssistantPanel = lazy(() => import('../../ai/AssistantPanel'));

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
  const [historyPast, setHistoryPast] = useState<WorkflowAction[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<WorkflowAction[][]>([]);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiPanelMounted, setAiPanelMounted] = useState(false);

  useEffect(() => {
    if (!open) {
      setSelection(null);
      setPaletteTarget(null);
      setHistoryPast([]);
      setHistoryFuture([]);
      setAiPanelOpen(false);
      setAiPanelMounted(false);
    }
  }, [open]);

  const toggleAiPanel = useCallback(() => {
    setAiPanelMounted(true);
    setAiPanelOpen((prev) => !prev);
  }, []);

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

  const applyActionsPatch = useCallback((next: WorkflowAction[], recordHistory = true) => {
    if (recordHistory) {
      setHistoryPast((past) => [...past.slice(-24), ruleActions]);
      setHistoryFuture([]);
    }
    onPatch({
      actions: next,
      note_text: extractRuleNoteTextFromActions(next),
    });
  }, [onPatch, ruleActions]);

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryPast((past) => past.slice(0, -1));
    setHistoryFuture((future) => [ruleActions, ...future.slice(0, 24)]);
    onPatch({ actions: prev, note_text: extractRuleNoteTextFromActions(prev) });
  }, [historyPast, onPatch, ruleActions]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const nextState = historyFuture[0];
    setHistoryFuture((future) => future.slice(1));
    setHistoryPast((past) => [...past.slice(-24), ruleActions]);
    onPatch({ actions: nextState, note_text: extractRuleNoteTextFromActions(nextState) });
  }, [historyFuture, onPatch, ruleActions]);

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

  const handleOpenPalette = useCallback(() => {
    if (disabled) return;
    setPaletteTarget({ insertIndex: ruleActions.length, branchPath: null });
  }, [disabled, ruleActions.length]);

  const handleDropNewAction = useCallback((type: string, position: { x: number; y: number }) => {
    if (disabled) return;
    const normalizedType = type as WorkflowActionType;
    const newAction: WorkflowAction = {
      id: createWorkflowId(),
      type: normalizedType,
      config: { ...getDefaultActionConfig(normalizedType), _ui_pos: position },
    };
    applyActionsPatch([...ruleActions, newAction]);
    setSelection({ kind: 'action', actionId: newAction.id });
  }, [applyActionsPatch, disabled, ruleActions]);

  const handleConnectNodes = useCallback((sourceActionId: string | null, sourceHandle: string | null, targetActionId: string) => {
    if (disabled) return;
    const branchPath = parseSourceHandleToBranchPath(sourceActionId, sourceHandle);
    applyActionsPatch(reconnectActionAfterTarget(ruleActions, sourceActionId, targetActionId, branchPath));
  }, [applyActionsPatch, disabled, ruleActions]);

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
      title={
        <div className="flex flex-wrap items-center justify-between gap-2 pe-8">
          <span>{`نمای دیاگرام اتوماسیون — ${ruleName}`}</span>
          <Button
            size="small"
            type={aiPanelOpen ? 'primary' : 'default'}
            icon={<RobotOutlined />}
            onClick={toggleAiPanel}
            className={aiPanelOpen ? 'bg-leather-600 hover:!bg-leather-500' : ''}
          >
            ایجنت هوش مصنوعی
          </Button>
        </div>
      }
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
      styles={{ body: { height: 'calc(100vh - 110px)', padding: 0, overflow: 'hidden' } }}
      zIndex={zIndex}
      destroyOnHidden
      footer={null}
    >
      <div className="relative flex h-full overflow-hidden">
        <div className="min-w-0 flex-1 h-full overflow-hidden">
          <WorkflowFlowSurface
            document={flowDocument}
            selection={selection}
            readOnly={disabled}
            onSelect={setSelection}
            onAddAction={handleAddAction}
            onOpenPalette={handleOpenPalette}
            onDropNewAction={handleDropNewAction}
            onConnectNodes={handleConnectNodes}
            onMoveAction={handleMoveAction}
            onDeleteAction={handleDeleteAction}
            onDuplicateAction={handleDuplicateAction}
            onToggleDisableAction={handleToggleDisable}
            onUpdateNodePosition={handleUpdateNodePosition}
            onResetLayout={handleResetLayout}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            inspectorTitle={inspectorTitle}
            renderInspector={renderInspector}
          />
        </div>
        {aiPanelMounted && (
          <div
            style={{ display: aiPanelOpen ? 'flex' : 'none' }}
            className="fixed inset-0 z-[16200] flex-col border-s border-gray-200 bg-white dark:border-gray-700 dark:bg-[#1a1a1a] md:static md:z-auto md:h-full md:w-[390px] md:shrink-0 lg:w-[420px]"
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-3 py-2 dark:border-gray-700">
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
                <RobotOutlined className="text-leather-600" />
                <span>دستیار متخصص فرآیند و اتوماسیون</span>
              </div>
              <Button
                type="text"
                size="small"
                icon={<CloseOutlined />}
                aria-label="بستن پنل هوش مصنوعی"
                onClick={() => setAiPanelOpen(false)}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Spin />
                  </div>
                }
              >
                <AssistantPanel
                  active={aiPanelOpen}
                  initialAgents={['project_process']}
                  showThreadListButton={false}
                />
              </Suspense>
            </div>
          </div>
        )}
      </div>
      <WorkflowNodePalette
        open={Boolean(paletteTarget)}
        mode="drawer"
        onClose={() => setPaletteTarget(null)}
        allowedTypes={allowedTypes}
        onSelect={handleSelectPaletteType}
        zIndex={zIndex + 80}
      />
    </Modal>
  );
};

export default ProcessAutomationFlowModal;
