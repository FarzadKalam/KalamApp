import React from 'react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Position } from '@xyflow/react';
import { PlusOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import type { WorkflowBranchPath } from '../../../utils/workflowGraphModel';

type AddActionEdgeProps = {
  id: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  markerEnd?: string;
  data?: {
    insertIndex?: number | null;
    branchPath?: WorkflowBranchPath | null;
    label?: string | null;
    accentColor?: string | null;
    onAddAction?: (insertIndex: number, branchPath?: WorkflowBranchPath | null) => void;
    readOnly?: boolean;
  };
};

export const AddActionEdge: React.FC<AddActionEdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  data,
}) => {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition: Position.Bottom,
    targetX,
    targetY,
    targetPosition: Position.Top,
    borderRadius: 16,
  });

  const insertIndex = data?.insertIndex;
  const showAddButton = insertIndex !== null && insertIndex !== undefined && !data?.readOnly;
  const stroke = data?.accentColor || '#6366f1';
  const label = data?.label ? String(data.label) : '';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: 2.5,
          fill: 'none',
          opacity: 0.95,
        }}
      />
      {label || showAddButton ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
              zIndex: 10,
            }}
            className="nodrag nopan flex items-center gap-1"
          >
            {label ? (
              <span
                className="rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-sm"
                style={{
                  background: '#ffffff',
                  borderColor: stroke,
                  color: stroke,
                }}
              >
                {label}
              </span>
            ) : null}
            {showAddButton ? (
              <Tooltip title="افزودن گام یا شرط در این نقطه">
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    data?.onAddAction?.(Number(insertIndex), data?.branchPath || null);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full border-2 bg-white text-xs shadow-sm transition hover:scale-110 dark:bg-[#1e1e1e]"
                  style={{ borderColor: stroke, color: stroke }}
                >
                  <PlusOutlined />
                </button>
              </Tooltip>
            ) : null}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
};
