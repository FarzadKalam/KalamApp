import { MarkerType } from '@xyflow/react';
import {
  getConditionsNodeSummaryFa,
  getWorkflowActionSummaryFa,
  getWorkflowActionTypeLabelFa,
} from '../../../utils/workflowActionSummary';
import {
  getActionCustomTitle,
  getActionErrorPolicy,
  getNestedBranchList,
  getWorkflowActionValidationIssues,
  isActionDisabled,
  type WorkflowBranchPath,
} from '../../../utils/workflowGraphModel';
import { AI_AGENT_CATALOG } from '../../../utils/aiAgentCatalog';
import type { WorkflowAction } from '../../../utils/workflowTypes';
import { FlowDocument, FlowSelection } from './flowTypes';

export const FLOW_NODE_WIDTH = 310;
export const FLOW_BRANCH_GAP_X = 76;
export const FLOW_GAP_Y = 186;

export const FLOW_TRIGGER_NODE_ID = 'trigger';
export const FLOW_CONDITIONS_NODE_ID = 'conditions';
export const FLOW_ADD_TAIL_NODE_ID = 'add-tail';
export const FLOW_ACTION_NODE_PREFIX = 'action:';
export const FLOW_BRANCH_TAIL_PREFIX = 'branch-tail:';

export type FlowGraphNode = {
  id: string;
  type:
    | 'workflowTrigger'
    | 'workflowConditions'
    | 'workflowAction'
    | 'workflowAiAgent'
    | 'workflowAddTail';
  position: { x: number; y: number };
  data: Record<string, any>;
  draggable: boolean;
  connectable: boolean;
  selectable: boolean;
};

export type FlowGraphEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  type: 'workflowEdge';
  markerEnd?: { type: MarkerType; color?: string; width?: number; height?: number };
  data: {
    insertIndex: number | null;
    branchPath?: WorkflowBranchPath | null;
    label?: string | null;
    accentColor?: string | null;
  };
};

export const buildActionNodeId = (actionId: string) =>
  `${FLOW_ACTION_NODE_PREFIX}${String(actionId || '')}`;

export const parseActionNodeId = (nodeId: string): string | null => {
  const normalized = String(nodeId || '');
  if (!normalized.startsWith(FLOW_ACTION_NODE_PREFIX)) return null;
  return normalized.slice(FLOW_ACTION_NODE_PREFIX.length) || null;
};

export const encodeBranchTailId = (branchPath: WorkflowBranchPath, insertIndex: number) => {
  const key = branchPath.branch === 'case'
    ? `${branchPath.ownerActionId}:case:${branchPath.caseId}`
    : `${branchPath.ownerActionId}:${branchPath.branch}`;
  return `${FLOW_BRANCH_TAIL_PREFIX}${key}:${insertIndex}`;
};

export const parseSourceHandleToBranchPath = (
  sourceActionId: string | null,
  sourceHandle: string | null,
): WorkflowBranchPath | null => {
  if (!sourceActionId || !sourceHandle) return null;
  if (sourceHandle === 'then' || sourceHandle === 'else' || sourceHandle === 'on_approve' || sourceHandle === 'on_reject' || sourceHandle === 'default') {
    return { ownerActionId: sourceActionId, branch: sourceHandle };
  }
  if (sourceHandle.startsWith('case:')) {
    const caseId = sourceHandle.slice(5).trim();
    if (caseId) return { ownerActionId: sourceActionId, branch: 'case', caseId };
  }
  return null;
};

type BranchSpec = {
  handleId: string;
  label: string;
  accentColor: string;
  path: WorkflowBranchPath;
  actions: WorkflowAction[];
};

const getBranchSpecsForAction = (action: WorkflowAction): BranchSpec[] => {
  if (action.type === 'condition_branch') {
    return [
      {
        handleId: 'then',
        label: 'بله',
        accentColor: '#10b981',
        path: { ownerActionId: action.id, branch: 'then' },
        actions: getNestedBranchList(action, 'then'),
      },
      {
        handleId: 'else',
        label: 'خیر',
        accentColor: '#e11d48',
        path: { ownerActionId: action.id, branch: 'else' },
        actions: getNestedBranchList(action, 'else'),
      },
    ];
  }
  if (action.type === 'request_approval') {
    return [
      {
        handleId: 'on_approve',
        label: 'تایید شد',
        accentColor: '#10b981',
        path: { ownerActionId: action.id, branch: 'on_approve' },
        actions: getNestedBranchList(action, 'on_approve'),
      },
      {
        handleId: 'on_reject',
        label: 'رد شد',
        accentColor: '#e11d48',
        path: { ownerActionId: action.id, branch: 'on_reject' },
        actions: getNestedBranchList(action, 'on_reject'),
      },
    ];
  }
  if (action.type === 'switch_branch') {
    const cases = Array.isArray(action.config?.cases) ? action.config.cases : [];
    const palette = ['#2563eb', '#0891b2', '#7c3aed', '#d97706', '#059669'];
    const specs: BranchSpec[] = cases.map((c: any, idx: number) => {
      const cid = String(c?.id || idx);
      return {
        handleId: `case:${cid}`,
        label: String(c?.label || c?.value || `مسیر ${idx + 1}`),
        accentColor: palette[idx % palette.length],
        path: { ownerActionId: action.id, branch: 'case', caseId: cid },
        actions: Array.isArray(c?.actions) ? c.actions : [],
      };
    });
    specs.push({
      handleId: 'default',
      label: 'پیش‌فرض',
      accentColor: '#64748b',
      path: { ownerActionId: action.id, branch: 'default' },
      actions: getNestedBranchList(action, 'default'),
    });
    return specs;
  }
  return [];
};

const measureSequenceWidth = (actions: WorkflowAction[]): number => {
  let maxW = FLOW_NODE_WIDTH;
  for (const action of actions) {
    const branches = getBranchSpecsForAction(action);
    if (branches.length > 0) {
      const totalBranchesWidth = branches.reduce(
        (sum, b, idx) => sum + measureSequenceWidth(b.actions) + (idx > 0 ? FLOW_BRANCH_GAP_X : 0),
        0,
      );
      maxW = Math.max(maxW, totalBranchesWidth);
    }
  }
  return maxW;
};

const getAiAgentNodeMeta = (action: WorkflowAction) => {
  const cfg = (action.config || {}) as Record<string, any>;
  const agentKey = String(cfg.agent_key || '').trim();
  const agent = agentKey ? AI_AGENT_CATALOG.find((a) => a.key === agentKey) : null;
  const tools = Array.isArray(cfg.ai_tools) ? cfg.ai_tools : [];
  const contextFields = Array.isArray(cfg.ai_context_fields) ? cfg.ai_context_fields : [];
  const outputFields = Array.isArray(cfg.output_schema_fields) ? cfg.output_schema_fields : [];
  return {
    agentKey: agent?.key || null,
    agentTitle: getActionCustomTitle(action) || agent?.titleFa || 'ایجنت هوش مصنوعی',
    modelLabel: String(cfg.model_key || '').trim() || 'مدل پیش‌فرض سازمان',
    toolsCount: tools.length,
    contextCount: contextFields.length + (cfg.include_org_knowledge !== false ? 1 : 0),
    outputMode: String(cfg.output_mode || 'text'),
    outputFieldsCount: outputFields.length,
  };
};

const makeEdge = (
  id: string,
  source: string,
  target: string,
  options: {
    sourceHandle?: string | null;
    insertIndex: number | null;
    branchPath?: WorkflowBranchPath | null;
    label?: string | null;
    accentColor?: string | null;
  },
): FlowGraphEdge => {
  const color = options.accentColor || '#6366f1';
  return {
    id,
    source,
    target,
    sourceHandle: options.sourceHandle || null,
    type: 'workflowEdge',
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
    data: {
      insertIndex: options.insertIndex,
      branchPath: options.branchPath || null,
      label: options.label || null,
      accentColor: color,
    },
  };
};

export const buildFlowGraph = (
  document: FlowDocument,
  selection: FlowSelection | null,
  options?: { allowDrag?: boolean; allowConnect?: boolean },
): { nodes: FlowGraphNode[]; edges: FlowGraphEdge[] } => {
  const actions = Array.isArray(document?.actions) ? document.actions : [];
  const conditionsAll = Array.isArray(document?.conditionsAll) ? document.conditionsAll : [];
  const conditionsAny = Array.isArray(document?.conditionsAny) ? document.conditionsAny : [];
  const allowDrag = Boolean(options?.allowDrag);
  const allowConnect = Boolean(options?.allowConnect);

  const nodes: FlowGraphNode[] = [];
  const edges: FlowGraphEdge[] = [];

  const rootX = 0;
  nodes.push({
    id: FLOW_TRIGGER_NODE_ID,
    type: 'workflowTrigger',
    position: { x: rootX, y: 0 },
    data: {
      title: String(document?.triggerTitle || ''),
      summary: String(document?.triggerSummary || ''),
      executionModeLabel: String(document?.executionModeLabel || ''),
      isActive: document?.isActive !== false,
      isSelected: selection?.kind === 'trigger',
    },
    draggable: false,
    connectable: allowConnect,
    selectable: false,
  });

  nodes.push({
    id: FLOW_CONDITIONS_NODE_ID,
    type: 'workflowConditions',
    position: { x: rootX, y: FLOW_GAP_Y },
    data: {
      allCount: conditionsAll.length,
      anyCount: conditionsAny.length,
      summary: getConditionsNodeSummaryFa(conditionsAll.length, conditionsAny.length),
      isSelected: selection?.kind === 'conditions',
    },
    draggable: false,
    connectable: allowConnect,
    selectable: false,
  });

  edges.push(
    makeEdge(`${FLOW_TRIGGER_NODE_ID}->${FLOW_CONDITIONS_NODE_ID}`, FLOW_TRIGGER_NODE_ID, FLOW_CONDITIONS_NODE_ID, {
      insertIndex: null,
      accentColor: '#6366f1',
    }),
  );

  const placeSequence = (
    list: WorkflowAction[],
    centerX: number,
    startY: number,
    parentNodeId: string,
    branchPath: WorkflowBranchPath | null,
    initialSourceHandle?: string | null,
    initialEdgeLabel?: string | null,
    initialEdgeColor?: string | null,
  ): { bottomY: number; lastNodeId: string } => {
    let currentY = startY;
    let prevId = parentNodeId;

    list.forEach((action, index) => {
      const actionId = String(action?.id || '');
      const nodeId = buildActionNodeId(actionId);
      const customPos = (action?.config as any)?._ui_pos;
      const defaultPos = { x: centerX, y: currentY };
      const position = (
        customPos
        && typeof customPos.x === 'number'
        && typeof customPos.y === 'number'
        && Number.isFinite(customPos.x)
        && Number.isFinite(customPos.y)
      ) ? customPos : defaultPos;

      const isAiAgent = action.type === 'run_ai_prompt';
      const branches = getBranchSpecsForAction(action);
      const issues = getWorkflowActionValidationIssues(action);
      const errorPolicy = getActionErrorPolicy(action);
      const disabled = isActionDisabled(action);
      const customTitle = getActionCustomTitle(action);
      const typeLabel = getWorkflowActionTypeLabelFa(action?.type as any);

      nodes.push({
        id: nodeId,
        type: isAiAgent ? 'workflowAiAgent' : 'workflowAction',
        position,
        data: {
          actionId,
          actionType: String(action?.type || ''),
          index,
          total: list.length,
          label: customTitle || typeLabel,
          typeLabel: customTitle ? typeLabel : '',
          summary: getWorkflowActionSummaryFa(action),
          isSelected: selection?.kind === 'action' && String(selection.actionId) === actionId,
          disabled,
          issues,
          errorPolicyMode: errorPolicy.mode,
          branchHandles: branches.map((b) => ({ id: b.handleId, label: b.label, color: b.accentColor })),
          branchPath,
          ...(isAiAgent ? { aiMeta: getAiAgentNodeMeta(action) } : {}),
        },
        draggable: allowDrag,
        connectable: allowConnect,
        selectable: false,
      });

      edges.push(
        makeEdge(`${prevId}->${nodeId}`, prevId, nodeId, {
          sourceHandle: index === 0 ? (initialSourceHandle || null) : null,
          insertIndex: index,
          branchPath,
          label: index === 0 ? (initialEdgeLabel || null) : null,
          accentColor: index === 0 ? (initialEdgeColor || '#6366f1') : '#6366f1',
        }),
      );

      prevId = nodeId;
      currentY += isAiAgent ? FLOW_GAP_Y + 46 : FLOW_GAP_Y;

      if (branches.length > 0) {
        const branchWidths = branches.map((b) => measureSequenceWidth(b.actions));
        const totalWidth = branchWidths.reduce((s, w, i) => s + w + (i > 0 ? FLOW_BRANCH_GAP_X : 0), 0);
        let cursorX = centerX - totalWidth / 2 + FLOW_NODE_WIDTH / 2;
        let maxBottomY = currentY;

        branches.forEach((branch, bIdx) => {
          const bWidth = branchWidths[bIdx];
          const bCenterX = cursorX + (bWidth - FLOW_NODE_WIDTH) / 2;
          const tailId = encodeBranchTailId(branch.path, branch.actions.length);

          if (branch.actions.length > 0) {
            const sub = placeSequence(
              branch.actions,
              bCenterX,
              currentY + 18,
              nodeId,
              branch.path,
              branch.handleId,
              branch.label,
              branch.accentColor,
            );
            nodes.push({
              id: tailId,
              type: 'workflowAddTail',
              position: { x: bCenterX, y: sub.bottomY },
              data: {
                insertIndex: branch.actions.length,
                branchPath: branch.path,
                isEmpty: false,
                branchLabel: branch.label,
                accentColor: branch.accentColor,
              },
              draggable: false,
              connectable: false,
              selectable: false,
            });
            edges.push(
              makeEdge(`${sub.lastNodeId}->${tailId}`, sub.lastNodeId, tailId, {
                insertIndex: null,
                accentColor: branch.accentColor,
              }),
            );
            maxBottomY = Math.max(maxBottomY, sub.bottomY + 110);
          } else {
            nodes.push({
              id: tailId,
              type: 'workflowAddTail',
              position: { x: bCenterX, y: currentY + 18 },
              data: {
                insertIndex: 0,
                branchPath: branch.path,
                isEmpty: true,
                branchLabel: branch.label,
                accentColor: branch.accentColor,
              },
              draggable: false,
              connectable: false,
              selectable: false,
            });
            edges.push(
              makeEdge(`${nodeId}->${tailId}`, nodeId, tailId, {
                sourceHandle: branch.handleId,
                insertIndex: null,
                label: branch.label,
                accentColor: branch.accentColor,
              }),
            );
            maxBottomY = Math.max(maxBottomY, currentY + 118);
          }

          cursorX += bWidth + FLOW_BRANCH_GAP_X;
        });

        currentY = maxBottomY;
      }
    });

    return { bottomY: currentY, lastNodeId: prevId };
  };

  const mainEnd = placeSequence(actions, rootX, FLOW_GAP_Y * 2, FLOW_CONDITIONS_NODE_ID, null);

  nodes.push({
    id: FLOW_ADD_TAIL_NODE_ID,
    type: 'workflowAddTail',
    position: { x: rootX, y: mainEnd.bottomY },
    data: {
      insertIndex: actions.length,
      branchPath: null,
      isEmpty: actions.length === 0,
    },
    draggable: false,
    connectable: false,
    selectable: false,
  });

  edges.push(
    makeEdge(`${mainEnd.lastNodeId}->${FLOW_ADD_TAIL_NODE_ID}`, mainEnd.lastNodeId, FLOW_ADD_TAIL_NODE_ID, {
      insertIndex: null,
      accentColor: '#6366f1',
    }),
  );

  return { nodes, edges };
};
