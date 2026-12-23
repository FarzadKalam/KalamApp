import React, { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import { Grid } from 'antd';
import '@xyflow/react/dist/style.css';
import {
  FLOW_CONDITIONS_NODE_ID,
  FLOW_TRIGGER_NODE_ID,
  buildFlowGraph,
  parseActionNodeId,
} from './flowGraph';
import { ActionNode, AddTailNode, AiAgentNode, ConditionsNode, TriggerNode } from './flowNodes';
import { AddActionEdge } from './flowEdges';
import { FlowCallbacks, FlowDocument, FlowSelection } from './flowTypes';

const NODE_TYPES = {
  workflowTrigger: TriggerNode,
  workflowConditions: ConditionsNode,
  workflowAction: ActionNode,
  workflowAiAgent: AiAgentNode,
  workflowAddTail: AddTailNode,
} as const;

const EDGE_TYPES = {
  workflowEdge: AddActionEdge,
} as const;

type WorkflowFlowCanvasProps = FlowCallbacks & {
  document: FlowDocument;
  selection: FlowSelection | null;
  readOnly?: boolean;
};

const WorkflowFlowCanvasInner: React.FC<WorkflowFlowCanvasProps> = ({
  document: flowDocument,
  selection,
  readOnly,
  onSelect,
  onAddAction,
  onMoveAction,
  onDeleteAction,
  onDuplicateAction,
  onToggleDisableAction,
  onUpdateNodePosition,
}) => {
  const reactFlow = useReactFlow();
  const screens = Grid.useBreakpoint();
  const isDesktop = Boolean(screens.md);
  const lastNodeCountRef = useRef(0);

  const { nodes, edges } = useMemo(() => {
    const graph = buildFlowGraph(flowDocument, selection, {
      allowDrag: !readOnly && isDesktop && Boolean(onUpdateNodePosition),
    });
    return {
      nodes: graph.nodes.map((node) => ({
        ...node,
        data: {
          ...node.data,
          readOnly: !!readOnly,
          onMoveAction,
          onDeleteAction,
          onDuplicateAction,
          onToggleDisableAction,
        },
      })),
      edges: graph.edges.map((edge) => ({
        ...edge,
        data: {
          ...edge.data,
          readOnly: !!readOnly,
          onAddAction,
        },
      })),
    };
  }, [
    flowDocument,
    selection,
    readOnly,
    isDesktop,
    onAddAction,
    onMoveAction,
    onDeleteAction,
    onDuplicateAction,
    onToggleDisableAction,
    onUpdateNodePosition,
  ]);

  useEffect(() => {
    if (nodes.length !== lastNodeCountRef.current) {
      lastNodeCountRef.current = nodes.length;
      window.requestAnimationFrame(() => {
        reactFlow.fitView({ padding: 0.22, duration: 240, maxZoom: 1 });
      });
    }
  }, [nodes.length, reactFlow]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      nodesDraggable={!readOnly && isDesktop && Boolean(onUpdateNodePosition)}
      nodesConnectable={false}
      elementsSelectable={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      snapToGrid
      snapGrid={[16, 16]}
      panOnScroll
      zoomOnPinch
      minZoom={0.25}
      maxZoom={1.6}
      fitView
      fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_event, node) => {
        const actionId = parseActionNodeId(String(node?.id || ''));
        if (actionId && node?.position && onUpdateNodePosition) {
          onUpdateNodePosition(actionId, {
            x: Math.round(node.position.x),
            y: Math.round(node.position.y),
          });
        }
      }}
      onNodeClick={(_event, node) => {
        const nodeId = String(node?.id || '');
        if (nodeId === FLOW_TRIGGER_NODE_ID) {
          onSelect({ kind: 'trigger' });
          return;
        }
        if (nodeId === FLOW_CONDITIONS_NODE_ID) {
          onSelect({ kind: 'conditions' });
          return;
        }
        if (node?.type === 'workflowAddTail') {
          if (!readOnly) {
            const insertIndex = Number((node?.data as any)?.insertIndex) || 0;
            const branchPath = (node?.data as any)?.branchPath || null;
            onAddAction(insertIndex, branchPath);
          }
          return;
        }
        const actionId = parseActionNodeId(nodeId);
        if (actionId) {
          onSelect({ kind: 'action', actionId });
        }
      }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="rgba(var(--brand-300-rgb), 0.45)" />
      <Controls showInteractive={false} position="bottom-right" />
      {isDesktop ? (
        <MiniMap
          pannable
          zoomable
          position="bottom-left"
          nodeStrokeWidth={2}
          style={{ width: 140, height: 96, borderRadius: 12, opacity: 0.9 }}
        />
      ) : null}
    </ReactFlow>
  );
};

const WorkflowFlowCanvas: React.FC<WorkflowFlowCanvasProps> = (props) => (
  <div dir="ltr" className="h-full w-full">
    <ReactFlowProvider>
      <WorkflowFlowCanvasInner {...props} />
    </ReactFlowProvider>
  </div>
);

export default WorkflowFlowCanvas;
