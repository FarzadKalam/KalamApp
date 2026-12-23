import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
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
import { WORKFLOW_NODE_DND_MIME } from '../WorkflowNodePalette';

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
  onDropNewAction,
  onConnectNodes,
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

  const allowDrag = !readOnly && isDesktop && Boolean(onUpdateNodePosition);
  const allowConnect = !readOnly && Boolean(onConnectNodes);

  const { nodes, edges } = useMemo(() => {
    const graph = buildFlowGraph(flowDocument, selection, {
      allowDrag,
      allowConnect,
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
    allowDrag,
    allowConnect,
    onAddAction,
    onMoveAction,
    onDeleteAction,
    onDuplicateAction,
    onToggleDisableAction,
  ]);

  useEffect(() => {
    if (nodes.length !== lastNodeCountRef.current) {
      lastNodeCountRef.current = nodes.length;
      window.requestAnimationFrame(() => {
        reactFlow.fitView({ padding: 0.22, duration: 240, maxZoom: 1 });
      });
    }
  }, [nodes.length, reactFlow]);

  const handleConnect = useCallback((connection: Connection) => {
    if (!allowConnect || !onConnectNodes) return;
    const sourceNodeId = String(connection.source || '');
    const targetNodeId = String(connection.target || '');
    const targetActionId = parseActionNodeId(targetNodeId);
    if (!targetActionId) return;
    const sourceActionId =
      sourceNodeId === FLOW_TRIGGER_NODE_ID || sourceNodeId === FLOW_CONDITIONS_NODE_ID
        ? null
        : parseActionNodeId(sourceNodeId);
    onConnectNodes(sourceActionId, connection.sourceHandle || null, targetActionId);
  }, [allowConnect, onConnectNodes]);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    if (readOnly || !onDropNewAction) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, [onDropNewAction, readOnly]);

  const handleDrop = useCallback((event: React.DragEvent) => {
    if (readOnly || !onDropNewAction) return;
    event.preventDefault();
    const type = event.dataTransfer.getData(WORKFLOW_NODE_DND_MIME) || event.dataTransfer.getData('text/plain');
    if (!type) return;
    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    onDropNewAction(type, { x: Math.round(position.x - 155), y: Math.round(position.y - 40) });
  }, [onDropNewAction, reactFlow, readOnly]);

  return (
    <div className="kalam-workflow-canvas h-full w-full" onDragOver={handleDragOver} onDrop={handleDrop}>
      <style>{`
        .kalam-workflow-canvas .react-flow__edges {
          overflow: visible !important;
          z-index: 2 !important;
        }
        .kalam-workflow-canvas .react-flow__nodes {
          z-index: 3 !important;
        }
        .kalam-workflow-canvas .react-flow__edge-path {
          stroke-width: 2.5px;
          fill: none;
        }
        .kalam-workflow-canvas .react-flow__handle {
          pointer-events: all !important;
          transition: transform 140ms ease, box-shadow 140ms ease;
        }
        .kalam-workflow-canvas .react-flow__handle:hover {
          transform: scale(1.35);
          box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.25);
        }
      `}</style>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        nodesDraggable={allowDrag}
        nodesConnectable={allowConnect}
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
        onConnect={handleConnect}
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
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="rgba(99, 102, 241, 0.28)" />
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
    </div>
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
