import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Dropdown, Input, Modal, Select, Tag, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import ProcessTaskModalV2 from './ProcessTaskModalV2';
import TaskStatusIcon from '../tasks/TaskStatusIcon';
import IdentityAvatar from '../common/IdentityAvatar';
import {
  getTaskStatusIconKey,
  getTaskStatusLabel,
  getTaskStatusSwatchColor,
} from '../../utils/processTaskStatusOptions';
import {
  ApartmentOutlined,
  CheckOutlined,
  CloseOutlined,
  CompressOutlined,
  CopyOutlined,
  DeleteOutlined,
  HolderOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  DownOutlined,
  LeftOutlined,
  LinkOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SettingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { parseProcessLinkMap } from '../../utils/processTargets';
import ProcessTemplateVariablePicker, {
  appendProcessTemplateToken,
  type ProcessTemplateVariableOption,
} from './ProcessTemplateVariablePicker';

export type ProcessV2StageKind = 'draft' | 'activity';
export type ProcessV2StageStatus = 'draft' | 'waiting' | 'active' | 'done' | 'blocked' | 'canceled';
export type ProcessV2CardMode = 'template' | 'run';
export type ProcessV2Variant = 'full' | 'compact' | 'column';

export type ProcessV2Stage = {
  id: string;
  title: string;
  kind: ProcessV2StageKind;
  status: ProcessV2StageStatus;
  layoutSlot?: number;
  assigneeLabel?: string;
  assigneeAvatarUrl?: string;
  assigneeKind?: 'user' | 'role';
  assigneeId?: string;
  assigneeIconKey?: string;
  activityTypeLabel?: string;
  dueLabel?: string;
  actionCount?: number;
  metaLabel?: string;
  source?: any;
};

export type ProcessV2Lane = {
  id: string;
  title: string;
  collapsed?: boolean;
  stages: ProcessV2Stage[];
};

export type ProcessV2TemplateOption = {
  id: string;
  title: string;
  moduleId?: string | null;
  moduleIds?: string[];
};

export type ProcessV2TemplateCard = {
  mode: 'template';
  id: string;
  title: string;
  moduleLabel: string;
  activatorLabel: string;
  realtimeLabel?: string;
  lanes: ProcessV2Lane[];
  auditSource?: any;
};

export type ProcessV2RunCard = {
  mode: 'run';
  id: string;
  title: string;
  templateId: string;
  templateTitle: string;
  relatedRecordLabel: string;
  statusLabel: string;
  realtimeLabel?: string;
  lanes: ProcessV2Lane[];
  auditSource?: any;
};

export type ProcessV2CardData = ProcessV2TemplateCard | ProcessV2RunCard;

type ProcessCardsV2Props = {
  item: ProcessV2CardData;
  templates?: ProcessV2TemplateOption[];
  variant?: ProcessV2Variant;
  onChange?: (next: ProcessV2CardData) => void;
  onStageTransfer?: (payload: StageDragPayload, targetLaneId: string, targetSlot: number) => void;
  onDelete?: (id: string) => void;
  onDeleteLane?: (lane: ProcessV2Lane, process: ProcessV2CardData) => boolean | void | Promise<boolean | void>;
  onDeleteStage?: (stage: ProcessV2Stage, lane: ProcessV2Lane, process: ProcessV2CardData) => boolean | void | Promise<boolean | void>;
  onCopy?: (id: string) => void;
  onAddRun?: () => void;
  onOpenStageDetails?: (
    stage: ProcessV2Stage,
    laneTitle: string,
    process: ProcessV2CardData,
  ) => boolean | ProcessV2Stage | void | Promise<boolean | ProcessV2Stage | void>;
  onStageStatusChange?: (process: ProcessV2CardData, stageId: string, status: string, sourcePatch?: Record<string, any>) => void;
  onShowInfo?: (item: ProcessV2CardData) => void;
  onShowHistory?: (item: ProcessV2CardData) => void;
  onShowRecords?: (item: ProcessV2CardData) => void;
  onTemplateChange?: (item: ProcessV2RunCard, templateId: string, intent: 'replace' | 'add') => void | Promise<void>;
  onAutoAssignProcess?: (item: ProcessV2CardData) => void;
  onAutoAssignStage?: (stage: ProcessV2Stage, laneTitle: string, process: ProcessV2CardData, overrides?: Record<string, any>) => void | Promise<any>;
  onSaveDraftStage?: (stage: ProcessV2Stage, laneTitle: string, process: ProcessV2CardData, overrides?: Record<string, any>) => void | Promise<any>;
  onConfigureActivator?: (item: ProcessV2TemplateCard) => void;
  autoAssigning?: boolean;
  canAutoAssign?: boolean;
  highlightedStageIds?: string[];
  templateVariableOptions?: ProcessTemplateVariableOption[];
};

type StageSizeMode = 'fit' | 'expanded';
type ProcessComputedStatus = 'draft' | 'not_started' | 'in_progress' | 'completed' | 'canceled';
type ConnectorMode = 'idle' | 'add' | 'connect';
type ConnectorPlacement = 'top' | 'bottom' | 'left' | 'right';
type ConnectorPoint = { x: number; y: number };
type ConnectorPair = { id: string; from: string; to: string };
type StageDragPayload = { laneId: string; stageId: string; processId?: string };
type LaneDragPayload = { laneId: string };
type TouchStageDragState = {
  pointerId: number;
  laneId: string;
  stageId: string;
  stageTitle: string;
  pointerX: number;
  pointerY: number;
};
type DropSlotPreview = { laneId: string; slot: number } | null;
type DropLanePreview = { laneId: string; edge: 'before' | 'after' } | null;
type ActiveStageModal = { stage: ProcessV2Stage; laneTitle: string } | null;

const statusVisual: Record<ProcessV2StageStatus, {
  label: string;
  border: string;
  fill: string;
  text: string;
  darkBorder: string;
  darkFill: string;
  darkText: string;
  iconKey: string;
}> = {
  draft: {
    label: 'پیش نویس',
    border: '#94a3b8',
    fill: '#f1f5f9',
    text: '#475569',
    darkBorder: '#64748b',
    darkFill: 'rgba(100, 116, 139, 0.24)',
    darkText: '#e2e8f0',
    iconKey: 'file',
  },
  waiting: {
    label: 'انجام نشده',
    border: '#ef4444',
    fill: '#fee2e2',
    text: '#991b1b',
    darkBorder: '#f87171',
    darkFill: 'rgba(239, 68, 68, 0.26)',
    darkText: '#fecaca',
    iconKey: 'hourglass',
  },
  active: {
    label: 'فعال',
    border: '#2563eb',
    fill: '#dbeafe',
    text: '#1d4ed8',
    darkBorder: '#60a5fa',
    darkFill: 'rgba(37, 99, 235, 0.28)',
    darkText: '#bfdbfe',
    iconKey: 'play',
  },
  done: {
    label: 'انجام شده',
    border: '#16a34a',
    fill: '#dcfce7',
    text: '#15803d',
    darkBorder: '#4ade80',
    darkFill: 'rgba(22, 163, 74, 0.28)',
    darkText: '#bbf7d0',
    iconKey: 'approve',
  },
  blocked: {
    label: 'متوقف',
    border: '#dc2626',
    fill: '#ffe4e6',
    text: '#be123c',
    darkBorder: '#f87171',
    darkFill: 'rgba(220, 38, 38, 0.28)',
    darkText: '#fecdd3',
    iconKey: 'stop',
  },
  canceled: {
    label: 'لغو شده',
    border: '#64748b',
    fill: '#e2e8f0',
    text: '#334155',
    darkBorder: '#94a3b8',
    darkFill: 'rgba(100, 116, 139, 0.28)',
    darkText: '#cbd5e1',
    iconKey: 'cancel',
  },
};

const getProcessStageStatusVisual = (stage: ProcessV2Stage) => {
  const normalizedStatus = String(stage.status || '').trim();
  const source = stage.source && typeof stage.source === 'object' ? stage.source : {};
  if (stage.kind === 'activity') {
    const sourceStatus = String(source?.status || normalizedStatus || '').trim();
    const sourceLabel = getTaskStatusLabel(sourceStatus || normalizedStatus, source);
    const sourceColor = getTaskStatusSwatchColor(sourceStatus || normalizedStatus, source);
    if (sourceStatus && sourceLabel && sourceLabel !== sourceStatus) {
      return {
        label: sourceLabel,
        border: sourceColor,
        fill: sourceColor,
        text: '#ffffff',
        darkBorder: sourceColor,
        darkFill: sourceColor,
        darkText: '#ffffff',
        iconKey: getTaskStatusIconKey(sourceStatus, source),
      };
    }
  }
  const base = statusVisual[normalizedStatus as ProcessV2StageStatus];
  if (base) return base;

  const color = getTaskStatusSwatchColor(normalizedStatus, source);
  return {
    label: getTaskStatusLabel(normalizedStatus, source) || normalizedStatus || 'وضعیت',
    border: color,
    fill: color,
    text: '#ffffff',
    darkBorder: color,
    darkFill: color,
    darkText: '#ffffff',
    iconKey: getTaskStatusIconKey(normalizedStatus, source),
  };
};

const processStatusVisual = {
  draft: { label: 'پیش نویس', color: 'default' as const, className: '!border-slate-300 !bg-slate-100 !text-slate-600 dark:!border-slate-600 dark:!bg-white/10 dark:!text-slate-200' },
  not_started: { label: 'شروع نشده', color: 'error' as const, className: '!border-red-200 !bg-red-50 !text-red-700 dark:!border-red-700/50 dark:!bg-red-500/10 dark:!text-red-200' },
  in_progress: { label: 'در حال انجام', color: 'processing' as const, className: '!border-blue-200 !bg-blue-50 !text-blue-700 dark:!border-blue-700/50 dark:!bg-blue-500/10 dark:!text-blue-200' },
  completed: { label: 'تکمیل شده', color: 'success' as const, className: '!border-green-200 !bg-green-50 !text-green-700 dark:!border-green-700/50 dark:!bg-green-500/10 dark:!text-green-200' },
  canceled: { label: 'لغو شده', color: 'default' as const, className: '!border-slate-300 !bg-slate-100 !text-slate-600 dark:!border-slate-600 dark:!bg-white/10 dark:!text-slate-200' },
};

let localIdSeed = 0;
const nextLocalId = (prefix: string) => `${prefix}_${Date.now()}_${localIdSeed++}`;
const processCollapsePreference = new Map<string, boolean>();

const cloneStage = (stage: ProcessV2Stage): ProcessV2Stage => {
  const clonedId = nextLocalId('stage');
  const clonedNodeKey = nextLocalId('process_node');
  const clonedTitle = `${stage.title} کپی`;
  const source = stage.source && typeof stage.source === 'object' ? stage.source : {};
  const metadata = source.metadata && typeof source.metadata === 'object' && !Array.isArray(source.metadata)
    ? source.metadata
    : {};
  const clonedMetadata = {
    ...metadata,
    draft_stage_id: clonedId,
    draft_stage_key: clonedId,
    process_node_key: clonedNodeKey,
    copy_of_stage_id: stage.id || source.id || null,
    copy_of_template_stage_id: source.template_stage_id || metadata.template_stage_id || null,
    template_stage_id: null,
    process_run_stage_id: null,
    task_id: null,
    name: clonedTitle,
    stage_name: clonedTitle,
  };
  const clonedSource = {
    ...source,
    id: clonedId,
    name: clonedTitle,
    stage_name: clonedTitle,
    template_stage_id: null,
    process_run_stage_id: null,
    run_stage_id: null,
    task_id: null,
    process_task_id: null,
    source_stage: undefined,
    __process_v2_has_real_task: false,
    process_node_key: clonedNodeKey,
    metadata: clonedMetadata,
    is_draft: true,
    status: 'draft',
  };
  return {
    ...stage,
    id: clonedId,
    title: clonedTitle,
    kind: 'draft',
    status: 'draft',
    source: clonedSource,
  };
};

const getStageLayoutSlot = (stage: ProcessV2Stage, fallbackIndex: number) => (
  typeof stage.layoutSlot === 'number' && Number.isFinite(stage.layoutSlot)
    ? Math.max(0, Math.floor(stage.layoutSlot))
    : fallbackIndex
);

const cloneLane = (lane: ProcessV2Lane): ProcessV2Lane => ({
  ...lane,
  id: nextLocalId('lane'),
  title: `${lane.title} کپی`,
  stages: lane.stages.map((stage) => cloneStage(stage)),
});

const createNewStage = (layoutSlot?: number, laneId?: string | null): ProcessV2Stage => {
  const id = nextLocalId('stage');
  const nodeKey = nextLocalId('process_node');
  const laneKey = String(laneId || '').trim() || 'lane_1';
  const title = 'مرحله پیش نویس جدید';
  return {
    id,
    title,
    kind: 'draft',
    status: 'draft',
    layoutSlot,
    assigneeLabel: 'تعیین مسئول',
    activityTypeLabel: 'مرحله پیش نویس',
    actionCount: 0,
    source: {
      id,
      name: title,
      stage_name: title,
      status: 'draft',
      is_draft: true,
      process_node_key: nodeKey,
      process_lane_key: laneKey,
      metadata: {
        draft_stage_id: id,
        draft_stage_key: id,
        process_node_key: nodeKey,
        process_lane_key: laneKey,
      },
    },
  };
};

export const mapTaskStatusToStageStatus = (status: string): ProcessV2StageStatus => {
  const normalized = String(status || '').trim().toLowerCase();
  if (['done', 'completed', 'confirmed', 'final', 'settled'].includes(normalized)) return 'done';
  if (['in_progress', 'active', 'started', 'doing', 'review'].includes(normalized)) return 'active';
  if (['blocked', 'failed', 'rejected'].includes(normalized)) return 'blocked';
  if (['canceled', 'cancelled'].includes(normalized)) return 'canceled';
  if (['draft', 'template', 'not_assigned', 'unassigned'].includes(normalized)) return 'draft';
  return 'waiting';
};

const normalizeStageMatchId = (value: unknown) => String(value || '').trim();

const collectStageSourceIds = (source: any) => {
  if (!source || typeof source !== 'object') return [];
  const sourceStage = source.source_stage && typeof source.source_stage === 'object' ? source.source_stage : {};
  const metadata = source.metadata && typeof source.metadata === 'object' ? source.metadata : {};
  return [
    source.id,
    source.task_id,
    source.process_task_id,
    source.process_run_stage_id,
    source.run_stage_id,
    source.template_stage_id,
    source.process_node_key,
    metadata.id,
    metadata.task_id,
    metadata.process_task_id,
    metadata.process_run_stage_id,
    metadata.run_stage_id,
    metadata.template_stage_id,
    metadata.process_node_key,
    sourceStage.id,
    sourceStage.task_id,
    sourceStage.process_task_id,
    sourceStage.process_run_stage_id,
    sourceStage.run_stage_id,
    sourceStage.template_stage_id,
    sourceStage.process_node_key,
  ].map(normalizeStageMatchId).filter(Boolean);
};

export const getProcessV2StageMatchIds = (
  stage?: ProcessV2Stage | null,
  sourcePatch?: Record<string, any> | null,
) => {
  const ids = new Set<string>();
  if (stage?.id) ids.add(normalizeStageMatchId(stage.id));
  collectStageSourceIds(stage?.source).forEach((id) => ids.add(id));
  collectStageSourceIds(sourcePatch).forEach((id) => ids.add(id));
  return ids;
};

export const processV2StageMatches = (stage: ProcessV2Stage, ids: Set<string>) => {
  if (ids.size === 0) return false;
  return getProcessV2StageMatchIds(stage).size > 0
    && Array.from(getProcessV2StageMatchIds(stage)).some((id) => ids.has(id));
};

const getPatchedStageStatusValue = (status: string, nextStageStatus: ProcessV2StageStatus) => {
  const normalized = String(status || '').trim();
  if (!normalized) return nextStageStatus;
  if (nextStageStatus === 'waiting' && normalized.toLowerCase() !== 'waiting') {
    return normalized as ProcessV2StageStatus;
  }
  return nextStageStatus;
};

const getAssigneeInitial = (label?: string) => {
  const normalized = String(label || '').trim();
  return normalized ? normalized.slice(0, 1) : '؟';
};

const getExpandedStageWidth = (stage: ProcessV2Stage, readOnlySurface = false, compact = false) => {
  const normalizedTitle = String(stage.title || '').trim();
  const labelWidth = normalizedTitle.length * (readOnlySurface ? 7.2 : 8.5);
  const chromeWidth = readOnlySurface
    ? (compact ? 54 : 62)
    : 148;
  const minWidth = readOnlySurface
    ? (compact ? 92 : 112)
    : 220;
  const maxWidth = readOnlySurface
    ? (compact ? 260 : 300)
    : 380;
  const base = Math.ceil(labelWidth + chromeWidth);
  return Math.min(Math.max(base, minWidth), maxWidth);
};

const getFitStageWidth = (stageSlotCount: number, readOnlySurface = false) => {
  const safeSlotCount = Math.max(stageSlotCount, 1);
  const reservedWidth = readOnlySurface
    ? Math.max(0, (safeSlotCount - 1) * 3)
    : (safeSlotCount * 36 + 12);
  return `max(${readOnlySurface ? 18 : 42}px, calc((100% - ${reservedWidth}px) / ${safeSlotCount}))`;
};

const getStageActivityLabel = (stage: ProcessV2Stage, statusLabel: string) => (
  stage.assigneeLabel || stage.metaLabel || statusLabel
);

const parseDropSlotPreviewFromDataset = (target: EventTarget | null): DropSlotPreview => {
  if (typeof document === 'undefined') return null;
  const element = target instanceof Element ? target : null;
  const slotElement = element?.closest?.('[data-process-drop-lane][data-process-drop-slot]') as HTMLElement | null;
  if (!slotElement) return null;
  const laneId = String(slotElement.dataset.processDropLane || '').trim();
  const slotValue = Number(slotElement.dataset.processDropSlot);
  if (!laneId || !Number.isFinite(slotValue)) return null;
  return {
    laneId,
    slot: Math.max(0, Math.floor(slotValue)),
  };
};

const resolveTouchStageDropTarget = (clientX: number, clientY: number): DropSlotPreview => {
  if (typeof document === 'undefined') return null;
  const element = document.elementFromPoint(clientX, clientY);
  const directSlotTarget = parseDropSlotPreviewFromDataset(element);
  if (directSlotTarget) return directSlotTarget;

  const stageElement = element instanceof Element
    ? element.closest('[data-process-stage-lane][data-process-stage-slot]') as HTMLElement | null
    : null;
  if (!stageElement) return null;

  const laneId = String(stageElement.dataset.processStageLane || '').trim();
  const slotValue = Number(stageElement.dataset.processStageSlot);
  if (!laneId || !Number.isFinite(slotValue)) return null;

  const rect = stageElement.getBoundingClientRect();
  const targetSlot = clientX < rect.left + (rect.width / 2) ? slotValue : slotValue + 1;
  return {
    laneId,
    slot: Math.max(0, Math.floor(targetSlot)),
  };
};

const shiftStagesFromSlot = (stages: ProcessV2Stage[], targetSlot: number) => (
  stages.map((stage, index) => {
    const slot = getStageLayoutSlot(stage, index);
    return {
      ...stage,
      layoutSlot: slot >= targetSlot ? slot + 1 : slot,
    };
  })
);

const sortStagesByLayoutSlot = (stages: ProcessV2Stage[]) => (
  [...stages].sort((first, second) => {
    const firstSlot = getStageLayoutSlot(first, 0);
    const secondSlot = getStageLayoutSlot(second, 0);
    if (firstSlot !== secondSlot) return firstSlot - secondSlot;
    return first.id.localeCompare(second.id);
  })
);

const getLaneStageEntries = (lane: ProcessV2Lane, readOnlySurface: boolean) => {
  const sortedStages = sortStagesByLayoutSlot(lane.stages);
  if (readOnlySurface) {
    return sortedStages.map((stage, index) => ({ stage, slot: index }));
  }

  const usedSlots = new Set<number>();
  return sortedStages.map((stage, index) => {
    let slot = Math.max(0, getStageLayoutSlot(stage, index));
    while (usedSlots.has(slot)) slot += 1;
    usedSlots.add(slot);
    return { stage, slot };
  });
};

const getLaneSlotCount = (lane: ProcessV2Lane, readOnlySurface: boolean) => {
  const entries = getLaneStageEntries(lane, readOnlySurface);
  return Math.max(
    1,
    readOnlySurface ? lane.stages.length : 0,
    ...entries.map((entry) => entry.slot + 1),
  );
};

const getReadOnlyStageGridStyle = (
  stageEntries: Array<{ stage: ProcessV2Stage; slot: number }>,
  stageSlotCount: number,
  sizeMode: StageSizeMode,
  compact: boolean,
) => {
  const safeSlotCount = Math.max(stageSlotCount, 1);
  if (sizeMode === 'fit') {
    return {
      gridTemplateColumns: `repeat(${safeSlotCount}, minmax(0, 1fr))`,
    } as React.CSSProperties;
  }

  const expandedWidths = Array.from({ length: safeSlotCount }).map((_, slot) => {
    const entry = stageEntries.find((candidate) => candidate.slot === slot);
    return entry ? `${getExpandedStageWidth(entry.stage, true, compact)}px` : `${compact ? 92 : 112}px`;
  });
  return {
    gridTemplateColumns: expandedWidths.join(' '),
  } as React.CSSProperties;
};

const getProcessComputedStatus = (item: ProcessV2CardData): ProcessComputedStatus => {
  const stages = item.lanes.flatMap((lane) => lane.stages);
  if (item.mode === 'template' || stages.length === 0) return 'draft';
  const statuses = stages.map((stage) => stage.status);
  if (statuses.every((status) => status === 'canceled')) return 'canceled';
  if (statuses.every((status) => status === 'done')) return 'completed';
  if (statuses.some((status) => status === 'active' || status === 'done' || status === 'blocked')) return 'in_progress';
  return 'not_started';
};

const getLaneComputedStatus = (lane: ProcessV2Lane, cardMode: ProcessV2CardMode): ProcessComputedStatus => {
  if (cardMode === 'template' || lane.stages.length === 0) return 'draft';
  const statuses = lane.stages.map((stage) => stage.status);
  if (statuses.every((status) => status === 'canceled')) return 'canceled';
  if (statuses.every((status) => status === 'done')) return 'completed';
  if (statuses.some((status) => status === 'active' || status === 'done' || status === 'blocked')) return 'in_progress';
  return 'not_started';
};

const toFaDigits = (value: number) => String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)] || digit);

const parseObject = (value: any): Record<string, any> => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const collectProcessTargetConnectionStats = (
  item: ProcessV2CardData,
  templates: ProcessV2TemplateOption[],
) => {
  const targetModules = new Set<string>();
  const connectedModules = new Set<string>();
  if (item.mode === 'run') {
    const selectedTemplate = templates.find((template) => template.id === item.templateId);
    (selectedTemplate?.moduleIds || []).forEach((moduleId) => {
      const normalized = String(moduleId || '').trim();
      if (normalized) targetModules.add(normalized);
    });
    if (selectedTemplate?.moduleId) targetModules.add(String(selectedTemplate.moduleId).trim());
  }

  item.lanes.forEach((lane) => {
    lane.stages.forEach((stage) => {
      const source = stage.source && typeof stage.source === 'object' ? stage.source : {};
      const metadata = parseObject(source?.metadata);
      const recurrence = parseObject(source?.recurrence_info || metadata?.recurrence_info);
      [
        source?.process_target_module_ids,
        metadata?.process_target_module_ids,
      ].forEach((value) => {
        if (!Array.isArray(value)) return;
        value.forEach((moduleId) => {
          const normalized = String(moduleId || '').trim();
          if (normalized) targetModules.add(normalized);
        });
      });
      [
        source?.process_link_map,
        source?.process_links,
        metadata?.process_link_map,
        metadata?.process_links,
        recurrence?.process_link_map,
        recurrence?.process_links,
      ].forEach((value) => {
        Object.entries(parseProcessLinkMap(value)).forEach(([moduleId, recordId]) => {
          const normalizedModuleId = String(moduleId || '').trim();
          const normalizedRecordId = String(recordId || '').trim();
          if (!normalizedModuleId || !normalizedRecordId) return;
          connectedModules.add(normalizedModuleId);
          if (targetModules.size === 0) targetModules.add(normalizedModuleId);
        });
      });
    });
  });

  const targetList = Array.from(targetModules);
  const connectedCount = targetList.filter((moduleId) => connectedModules.has(moduleId)).length;
  return {
    connectedCount,
    totalCount: targetList.length,
    label: `${toFaDigits(connectedCount)} از ${toFaDigits(targetList.length)}`,
  };
};

const confirmProcessV2Delete = (title: string, onConfirm: () => void | Promise<void>) => {
  Modal.confirm({
    title,
    content: 'این عملیات قابل بازگشت نیست. ادامه می‌دهید؟',
    okText: 'حذف',
    cancelText: 'انصراف',
    okButtonProps: { danger: true },
    centered: true,
    zIndex: 32000,
    onOk: onConfirm,
  });
};

const IconButton = ({
  title,
  icon,
  active,
  danger,
  onClick,
  disabled,
}: {
  title: string;
  icon: React.ReactNode;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) => (
  <Tooltip title={title}>
    <Button
      type="text"
      size="small"
      shape="circle"
      danger={danger}
      disabled={disabled}
      icon={icon}
      aria-label={title}
      onClick={onClick}
      className={`!inline-flex !items-center !justify-center hover:!bg-slate-100 dark:hover:!bg-white/10 ${
        active
          ? '!border !border-[rgb(var(--brand-700-rgb))] !bg-[rgb(var(--brand-600-rgb))] !text-white !shadow-[0_8px_18px_rgba(var(--brand-700-rgb),0.28)] ring-2 ring-[rgba(var(--brand-200-rgb),0.75)] hover:!bg-[rgb(var(--brand-700-rgb))] dark:!border-[rgb(var(--brand-300-rgb))] dark:!bg-[rgb(var(--brand-500-rgb))] dark:!text-white dark:ring-[rgba(var(--brand-300-rgb),0.22)]'
          : '!text-slate-500 dark:!text-slate-300'
      }`}
    />
  </Tooltip>
);

const ActionOverflow = ({ items }: { items: MenuProps['items'] }) => (
  <Dropdown menu={{ items }} trigger={['click']} placement="bottomLeft">
    <Button
      type="text"
      size="small"
      shape="circle"
      icon={<MoreOutlined />}
      aria-label="گزینه های بیشتر"
      className="!inline-flex !items-center !justify-center !text-slate-500 dark:!text-slate-300"
    />
  </Dropdown>
);

const connectorEdgeStyle: Record<ConnectorPlacement, React.CSSProperties> = {
  top: {
    position: 'absolute',
    left: '50%',
    top: 0,
    transform: 'translate(-50%, -50%)',
  },
  bottom: {
    position: 'absolute',
    bottom: 0,
    left: '50%',
    transform: 'translate(-50%, 50%)',
  },
  left: {
    position: 'absolute',
    left: 0,
    top: '50%',
    transform: 'translate(-50%, -50%)',
  },
  right: {
    position: 'absolute',
    right: 0,
    top: '50%',
    transform: 'translate(50%, -50%)',
  },
};

const connectorCenterStyle: React.CSSProperties = {
  position: 'absolute',
  left: '50%',
  top: '50%',
  transform: 'translate(-50%, -50%)',
};

const ConnectorAnchor = memo(({
  connectorId,
  style,
}: {
  connectorId: string;
  style: React.CSSProperties;
}) => (
  <span
    aria-hidden="true"
    data-process-connector={connectorId}
    className="pointer-events-none absolute h-0 w-0"
    style={style}
  />
));

ConnectorAnchor.displayName = 'ConnectorAnchor';

const getConnectorSide = (connectorId: string) => connectorId.split(':').pop() || '';

const getConnectorPath = (from: ConnectorPoint, to: ConnectorPoint, pair: ConnectorPair) => {
  const isSameRow = Math.abs(from.y - to.y) < 8;
  const isSameColumn = Math.abs(from.x - to.x) < 8;
  if (isSameRow) return `M ${from.x} ${from.y} H ${to.x}`;
  if (isSameColumn) return `M ${from.x} ${from.y} V ${to.y}`;
  const targetSide = getConnectorSide(pair.to);
  if (targetSide === 'left' || targetSide === 'right') {
    const midX = from.x + (to.x - from.x) / 2;
    return `M ${from.x} ${from.y} H ${midX} V ${to.y} H ${to.x}`;
  }
  const midY = from.y + (to.y - from.y) / 2;
  return `M ${from.x} ${from.y} V ${midY} H ${to.x} V ${to.y}`;
};

const ConnectorLinesOverlay = memo(({
  pairs,
  positions,
  selectedPairId,
  onSelectPair,
}: {
  pairs: ConnectorPair[];
  positions: Record<string, ConnectorPoint>;
  selectedPairId?: string | null;
  onSelectPair: (pairId: string) => void;
}) => {
  const visiblePairs = pairs
    .map((pair) => ({ pair, from: positions[pair.from], to: positions[pair.to] }))
    .filter((entry): entry is { pair: ConnectorPair; from: ConnectorPoint; to: ConnectorPoint } => Boolean(entry.from && entry.to));

  if (!visiblePairs.length) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-[3] h-full w-full overflow-visible"
      aria-label="خط های اتصال فرآیند"
    >
      {visiblePairs.map(({ pair, from, to }) => (
        <path
          key={pair.id}
          d={getConnectorPath(from, to, pair)}
          className={`pointer-events-auto cursor-pointer transition ${selectedPairId === pair.id ? 'stroke-red-400 dark:stroke-red-300' : 'stroke-slate-300 dark:stroke-white/20'}`}
          fill="none"
          pointerEvents="stroke"
          strokeLinecap="square"
          strokeLinejoin="miter"
          strokeWidth={selectedPairId === pair.id ? 2.25 : 1.5}
          opacity={0.95}
          onClick={(event) => {
            event.stopPropagation();
            onSelectPair(pair.id);
          }}
        />
      ))}
    </svg>
  );
});

ConnectorLinesOverlay.displayName = 'ConnectorLinesOverlay';

const getConnectionControlPoint = (from: ConnectorPoint, to: ConnectorPoint) => {
  const isSameRow = Math.abs(from.y - to.y) < 8;
  const isSameColumn = Math.abs(from.x - to.x) < 8;
  if (isSameRow) return { x: from.x + (to.x - from.x) / 2, y: from.y };
  if (isSameColumn) return { x: from.x, y: from.y + (to.y - from.y) / 2 };
  return { x: to.x, y: from.y + (to.y - from.y) / 2 };
};

const ConnectionDeleteControls = memo(({
  pair,
  positions,
  onDelete,
}: {
  pair?: ConnectorPair;
  positions: Record<string, ConnectorPoint>;
  onDelete: () => void;
}) => {
  if (!pair) return null;
  const from = positions[pair.from];
  const to = positions[pair.to];
  if (!from || !to) return null;
  const middle = getConnectionControlPoint(from, to);
  const controls = [
    { key: 'middle', point: middle, title: 'حذف اتصال' },
    { key: 'from', point: from, title: 'حذف اتصال از نقطه اول' },
    { key: 'to', point: to, title: 'حذف اتصال از نقطه دوم' },
  ];

  return (
    <>
      {controls.map(({ key, point, title }) => (
        <Tooltip key={key} title={title}>
          <Button
            type="text"
            size="small"
            shape="circle"
            danger
            icon={<DeleteOutlined />}
            aria-label={title}
            onClick={(event) => {
              event.stopPropagation();
              confirmProcessV2Delete('حذف اتصال', onDelete);
            }}
            className="!absolute !z-[7] !inline-flex !h-5 !w-5 !min-w-5 !items-center !justify-center !bg-white !text-[10px] !shadow-sm dark:!bg-slate-950"
            style={{
              left: point.x,
              top: point.y,
              transform: 'translate(-50%, -50%)',
            }}
          />
        </Tooltip>
      ))}
    </>
  );
});

ConnectionDeleteControls.displayName = 'ConnectionDeleteControls';

const ConnectionDot = memo(({
  connectorId,
  title,
  className,
  style,
  mode,
  selected,
  connected,
  onClick,
}: {
  connectorId: string;
  title: string;
  className?: string;
  style?: React.CSSProperties;
  mode: Exclude<ConnectorMode, 'idle'>;
  selected?: boolean;
  connected?: boolean;
  onClick?: () => void;
}) => (
  <Tooltip title={title}>
    <button
      type="button"
      aria-label={title}
      data-process-connector={connectorId}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
      style={style}
      className={`relative z-[5] inline-flex shrink-0 items-center justify-center rounded-full border transition ${
        mode === 'add'
          ? 'h-4 w-4 border-[rgb(var(--brand-500-rgb))] bg-[rgb(var(--brand-600-rgb))] text-[8px] text-white shadow-sm hover:bg-[rgb(var(--brand-700-rgb))]'
          : `h-3 w-3 ${
              selected || connected
                ? 'border-[rgb(var(--brand-600-rgb))] bg-[rgb(var(--brand-600-rgb))] shadow-sm'
                : 'border-slate-300 bg-white hover:border-[rgb(var(--brand-500-rgb))] dark:border-slate-600 dark:bg-slate-900'
            }`
      } ${className || ''}`}
    >
      {mode === 'add' ? (
        <PlusOutlined />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${selected || connected ? 'bg-white' : 'bg-slate-300 dark:bg-slate-600'}`} />
      )}
    </button>
  </Tooltip>
));

ConnectionDot.displayName = 'ConnectionDot';

const InlineTitle = memo(({
  value,
  className,
  onSave,
}: {
  value: string;
  className?: string;
  onSave: (next: string) => void;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  const commit = useCallback(() => {
    const next = draft.trim() || value;
    setDraft(next);
    setEditing(false);
    if (next !== value) onSave(next);
  }, [draft, onSave, value]);

  const cancel = useCallback(() => {
    setDraft(value);
    setEditing(false);
  }, [value]);

  if (editing) {
    return (
      <span
        className={`inline-flex min-w-0 items-center gap-1 ${className || ''}`}
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Input
          autoFocus
          size="small"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
              return;
            }
            if (event.key === 'Escape') cancel();
          }}
          className="!h-8 !min-w-0 !rounded-lg !text-right !font-bold"
        />
        <Button
          size="small"
          type="text"
          shape="circle"
          icon={<CheckOutlined />}
          aria-label="ذخیره"
          onMouseDown={(event) => event.preventDefault()}
          onClick={commit}
          className="!text-emerald-600"
        />
        <Button
          size="small"
          type="text"
          shape="circle"
          icon={<CloseOutlined />}
          aria-label="لغو"
          onMouseDown={(event) => event.preventDefault()}
          onClick={cancel}
          className="!text-slate-400"
        />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        setEditing(true);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setEditing(true);
        }
      }}
      className={`min-w-0 truncate rounded-lg px-2 py-1 text-right font-bold text-slate-800 transition hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/10 ${className || ''}`}
      title={value}
    >
      {value}
    </button>
  );
});

InlineTitle.displayName = 'InlineTitle';

const ProcessStagePill = memo(({
  stage,
  laneId,
  slot,
  isFirstStage,
  compact,
  readOnlySurface,
  sizeMode,
  stageSlotCount,
  onCopy,
  onDelete,
  onInsertBefore,
  onInsertAbove,
  onInsertBelow,
  onAutoAssignStage,
  highlighted,
  connectorMode,
  selectedConnectorId,
  connectedConnectorIds,
  onConnectorClick,
  onDragStart,
  onDragEnd,
  onTouchDragStart,
  onTouchDragMove,
  onTouchDragEnd,
  onOpenDetails,
}: {
  stage: ProcessV2Stage;
  laneId: string;
  slot: number;
  isFirstStage: boolean;
  compact: boolean;
  readOnlySurface: boolean;
  sizeMode: StageSizeMode;
  stageSlotCount: number;
  onCopy: () => void;
  onDelete: () => void;
  onInsertBefore: () => void;
  onInsertAbove: () => void;
  onInsertBelow: () => void;
  onAutoAssignStage?: () => void;
  highlighted?: boolean;
  connectorMode: ConnectorMode;
  selectedConnectorId?: string | null;
  connectedConnectorIds: Set<string>;
  onConnectorClick: (connectorId: string, insertStage: () => void) => void;
  onDragStart: (event: React.DragEvent<HTMLElement>, payload: StageDragPayload) => void;
  onDragEnd: () => void;
  onTouchDragStart: (event: React.PointerEvent<HTMLButtonElement>, payload: StageDragPayload, title: string) => void;
  onTouchDragMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onTouchDragEnd: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onOpenDetails: () => void;
}) => {
  const visual = getProcessStageStatusVisual(stage);
  const activityLabel = getStageActivityLabel(stage, visual.label);
  const showConnectorControls = !readOnlySurface && connectorMode !== 'idle';
  const actionItems: MenuProps['items'] = [
    ...(stage.kind === 'draft' && onAutoAssignStage ? [{ key: 'auto-assign', label: 'ارجاع خودکار همین مرحله', icon: <PlayCircleOutlined />, onClick: onAutoAssignStage }] : []),
    { key: 'copy', label: 'کپی مرحله', icon: <CopyOutlined />, onClick: onCopy },
    { key: 'delete', label: 'حذف مرحله', icon: <DeleteOutlined />, danger: true, onClick: onDelete },
  ];
  const expandedWidth = getExpandedStageWidth(stage, readOnlySurface, compact);
  const stageHeight = readOnlySurface ? (compact ? 40 : 44) : compact ? 50 : 58;
  const fitClass = sizeMode === 'fit'
    ? `min-w-0 flex-1 basis-0 shrink ${showConnectorControls ? 'overflow-visible' : 'overflow-hidden'}`
    : 'shrink-0';
  const topConnectorId = `${stage.id}:top`;
  const bottomConnectorId = `${stage.id}:bottom`;
  const rightConnectorId = `${stage.id}:right`;

  return (
    <div
      className={`group relative box-border cursor-pointer rounded-xl border border-[var(--process-stage-border)] bg-[var(--process-stage-fill)] text-[var(--process-stage-text)] shadow-[var(--process-stage-shadow)] transition hover:brightness-[1.02] hover:shadow-[var(--process-stage-shadow-hover)] dark:border-[var(--process-stage-border-dark)] dark:bg-[var(--process-stage-fill-dark)] dark:text-[var(--process-stage-text-dark)] ${highlighted ? 'ring-[3px] ring-offset-2 ring-[rgba(var(--brand-500-rgb),0.9)] ring-offset-white outline outline-2 outline-offset-[-5px] outline-[rgba(var(--brand-500-rgb),0.38)] shadow-[0_0_0_1px_rgba(var(--brand-500-rgb),0.28),var(--process-stage-shadow-hover)] dark:ring-[rgba(var(--brand-300-rgb),0.95)] dark:ring-offset-slate-950 dark:outline-[rgba(var(--brand-300-rgb),0.45)]' : ''} ${fitClass}`}
      data-process-stage-highlighted={highlighted ? 'true' : undefined}
      aria-current={highlighted ? 'step' : undefined}
      role="button"
      tabIndex={0}
      data-process-stage-card
      data-process-stage-lane={laneId}
      data-process-stage-slot={slot}
      onClick={onOpenDetails}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpenDetails();
        }
      }}
      style={{
        width: sizeMode === 'expanded'
          ? (readOnlySurface ? '100%' : `max(${expandedWidth}px, ${getFitStageWidth(stageSlotCount, readOnlySurface)})`)
          : undefined,
        flex: sizeMode === 'fit' ? '1 1 0' : undefined,
        flexBasis: sizeMode === 'fit' ? 0 : undefined,
        maxWidth: sizeMode === 'fit' ? 'none' : undefined,
        minWidth: sizeMode === 'fit' ? 0 : undefined,
        boxSizing: 'border-box',
        height: stageHeight,
        minHeight: stageHeight,
        borderStyle: stage.status === 'draft' ? 'dashed' : 'solid',
        '--process-stage-border': visual.border,
        '--process-stage-fill': visual.fill,
        '--process-stage-fill-dark': visual.darkFill,
        '--process-stage-text': visual.text,
        '--process-stage-text-dark': visual.darkText,
        '--process-stage-border-dark': visual.darkBorder,
        '--process-stage-shadow': `0 10px 22px rgba(15, 23, 42, 0.11), inset 0 2px 5px rgba(255, 255, 255, 0.30), inset 0 -8px 18px rgba(15, 23, 42, 0.08), 0 0 0 1px ${visual.border}18`,
        '--process-stage-shadow-hover': `0 14px 28px rgba(15, 23, 42, 0.15), inset 0 2px 6px rgba(255, 255, 255, 0.36), inset 0 -8px 18px rgba(15, 23, 42, 0.10), 0 0 0 1px ${visual.border}30`,
      } as React.CSSProperties}
    >
      {showConnectorControls ? (
        <>
          {isFirstStage ? (
            <ConnectionDot
              title={connectorMode === 'add' ? 'افزودن مرحله قبل از شروع این ردیف' : 'انتخاب نقطه شروع این ردیف برای اتصال'}
              connectorId={rightConnectorId}
              mode={connectorMode}
              selected={selectedConnectorId === rightConnectorId}
              connected={connectedConnectorIds.has(rightConnectorId)}
              onClick={() => onConnectorClick(rightConnectorId, onInsertBefore)}
              style={connectorEdgeStyle.right}
            />
          ) : null}
          <ConnectionDot
            title={connectorMode === 'add' ? 'افزودن مرحله از بالای این مرحله' : 'انتخاب نقطه بالای مرحله برای اتصال'}
            connectorId={topConnectorId}
            mode={connectorMode}
            selected={selectedConnectorId === topConnectorId}
            connected={connectedConnectorIds.has(topConnectorId)}
            onClick={() => onConnectorClick(topConnectorId, onInsertAbove)}
            style={connectorEdgeStyle.top}
          />
          <ConnectionDot
            title={connectorMode === 'add' ? 'افزودن مرحله از پایین این مرحله' : 'انتخاب نقطه پایین مرحله برای اتصال'}
            connectorId={bottomConnectorId}
            mode={connectorMode}
            selected={selectedConnectorId === bottomConnectorId}
            connected={connectedConnectorIds.has(bottomConnectorId)}
            onClick={() => onConnectorClick(bottomConnectorId, onInsertBelow)}
            style={connectorEdgeStyle.bottom}
          />
        </>
      ) : (
        <>
          {isFirstStage ? <ConnectorAnchor connectorId={rightConnectorId} style={connectorEdgeStyle.right} /> : null}
          <ConnectorAnchor connectorId={topConnectorId} style={connectorEdgeStyle.top} />
          <ConnectorAnchor connectorId={bottomConnectorId} style={connectorEdgeStyle.bottom} />
        </>
      )}
      <div
        className="relative flex h-full min-h-[inherit] min-w-0 items-center gap-1.5 overflow-hidden rounded-xl px-2.5 py-1"
      >
        <IdentityAvatar
          size={compact ? 20 : 24}
          className="shrink-0 !border !border-white/80 !bg-white/75 !text-[10px] !font-black dark:!border-white/20 dark:!bg-slate-950/30"
          option={{
            kind: stage.assigneeKind || 'user',
            id: stage.assigneeId || stage.id,
            label: stage.assigneeLabel || getAssigneeInitial(stage.assigneeLabel),
            avatarUrl: stage.assigneeAvatarUrl,
            iconKey: stage.assigneeIconKey as any,
          }}
        />
        <div className="min-w-0 flex-1 overflow-hidden">
          <div className={`${sizeMode === 'expanded' ? 'whitespace-nowrap' : 'truncate'} flex min-w-0 items-center gap-1 text-[11px] font-black leading-5`}>
            <span className="inline-flex shrink-0 items-center justify-center text-[11px] opacity-90" aria-label={visual.label}>
              <TaskStatusIcon iconKey={visual.iconKey} />
            </span>
            <span className={sizeMode === 'expanded' ? 'whitespace-nowrap' : 'truncate'}>
              {stage.title}
            </span>
          </div>
          {!readOnlySurface ? (
            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[9.5px] font-semibold leading-4 opacity-80">
              <span className="truncate">{activityLabel}</span>
              <span className="shrink-0 opacity-50">•</span>
              <span className="truncate">{stage.dueLabel || 'بدون موعد'}</span>
              <span className="shrink-0 opacity-50">•</span>
              <span className="shrink-0">{visual.label}</span>
            </div>
          ) : null}
        </div>
        {!readOnlySurface ? (
          <>
            <div
              className="absolute left-3 top-1/2 z-10 hidden -translate-y-1/2 items-center gap-0.5 rounded-full bg-white/90 px-1 shadow-sm opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 dark:bg-slate-900/90 sm:flex"
              onClick={(event) => event.stopPropagation()}
            >
              <Tooltip title="جابجایی با کشیدن">
                <button
                  type="button"
                  draggable
                  aria-label="جابجایی مرحله"
                  onDragStart={(event) => onDragStart(event, { laneId, stageId: stage.id })}
                  onDragEnd={onDragEnd}
                  onClick={(event) => event.stopPropagation()}
                  className="inline-flex h-6 w-6 cursor-grab items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 active:cursor-grabbing dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <HolderOutlined />
                </button>
              </Tooltip>
              <IconButton title="کپی مرحله" icon={<CopyOutlined />} onClick={onCopy} />
              {stage.kind === 'draft' && onAutoAssignStage ? (
                <IconButton title="ارجاع خودکار همین مرحله" icon={<PlayCircleOutlined />} onClick={onAutoAssignStage} />
              ) : null}
              <IconButton title="حذف مرحله" icon={<DeleteOutlined />} danger onClick={onDelete} />
            </div>
            <span className="shrink-0 sm:hidden" onClick={(event) => event.stopPropagation()}>
              <span className="flex items-center gap-1">
                <Tooltip title="جابجایی با کشیدن">
                  <button
                    type="button"
                    aria-label="جابجایی مرحله با لمس"
                    onPointerDown={(event) => onTouchDragStart(event, { laneId, stageId: stage.id }, stage.title)}
                    onPointerMove={onTouchDragMove}
                    onPointerUp={onTouchDragEnd}
                    onPointerCancel={onTouchDragEnd}
                    onClick={(event) => event.stopPropagation()}
                    className="inline-flex h-7 w-7 touch-none items-center justify-center rounded-full text-slate-600 transition active:bg-slate-100 dark:text-slate-200 dark:active:bg-white/10"
                    style={{ touchAction: 'none' }}
                  >
                    <HolderOutlined />
                  </button>
                </Tooltip>
                <ActionOverflow items={actionItems} />
              </span>
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
});

ProcessStagePill.displayName = 'ProcessStagePill';

const InterStageDot = memo(({
  title,
  connectorId,
  onClick,
  compact,
  readOnlySurface = false,
  connectorMode,
  selectedConnectorId,
  connectedConnectorIds,
  onConnectorClick,
  isDropTarget,
  dropTargetSlot,
  onDragEnterSlot,
  onDropOnSlot,
}: {
  title: string;
  connectorId: string;
  onClick: () => void;
  compact: boolean;
  readOnlySurface?: boolean;
  connectorMode: ConnectorMode;
  selectedConnectorId?: string | null;
  connectedConnectorIds: Set<string>;
  onConnectorClick: (connectorId: string, insertStage: () => void) => void;
  isDropTarget?: boolean;
  dropTargetSlot?: number;
  onDragEnterSlot?: (slot: number) => void;
  onDropOnSlot?: (event: React.DragEvent<HTMLElement>, targetSlot: number) => void;
}) => (
  <div
    className={`relative z-[4] flex ${readOnlySurface || compact ? 'w-[3px] overflow-visible' : 'w-1.5 overflow-visible'} shrink-0 items-center justify-center rounded-lg transition ${isDropTarget ? 'bg-[rgba(var(--brand-100-rgb),0.58)] dark:bg-[rgba(var(--brand-500-rgb),0.18)]' : ''}`}
    data-process-drop-lane={typeof dropTargetSlot === 'number' ? connectorId.split(':')[0] : undefined}
    data-process-drop-slot={typeof dropTargetSlot === 'number' ? dropTargetSlot : undefined}
    onDragEnter={() => {
      if (typeof dropTargetSlot === 'number') onDragEnterSlot?.(dropTargetSlot);
    }}
    onDragOver={(event) => {
      if (typeof dropTargetSlot !== 'number') return;
      event.preventDefault();
      onDragEnterSlot?.(dropTargetSlot);
    }}
    onDrop={(event) => {
      if (typeof dropTargetSlot === 'number') onDropOnSlot?.(event, dropTargetSlot);
    }}
    style={{ height: compact ? 40 : 58 }}
  >
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-slate-300/80 dark:bg-white/20"
    />
    {isDropTarget ? (
      <span className="pointer-events-none absolute top-1/2 h-9 w-1 -translate-y-1/2 rounded-full bg-[rgb(var(--brand-600-rgb))] shadow-sm dark:bg-[rgb(var(--brand-300-rgb))]" />
    ) : null}
    {!readOnlySurface && connectorMode !== 'idle' ? (
      <ConnectionDot
        connectorId={connectorId}
        title={title}
        mode={connectorMode}
        selected={selectedConnectorId === connectorId}
        connected={connectedConnectorIds.has(connectorId)}
        onClick={() => onConnectorClick(connectorId, onClick)}
      />
    ) : readOnlySurface ? null : (
      <ConnectorAnchor connectorId={connectorId} style={connectorCenterStyle} />
    )}
  </div>
));

InterStageDot.displayName = 'InterStageDot';

const EdgeDropMarker = memo(({
  side,
  compact,
  tight = false,
  laneId,
  slot,
  isDropTarget,
  onDragEnterSlot,
  onDropOnSlot,
}: {
  side: 'start' | 'end';
  compact: boolean;
  tight?: boolean;
  laneId: string;
  slot: number;
  isDropTarget: boolean;
  onDragEnterSlot: (slot: number) => void;
  onDropOnSlot: (event: React.DragEvent<HTMLElement>, targetSlot: number) => void;
}) => (
  <div
    className={`relative z-[4] flex ${tight ? 'w-0 overflow-visible' : 'w-4'} shrink-0 items-center justify-center rounded-lg transition ${isDropTarget ? 'bg-[rgba(var(--brand-100-rgb),0.58)] dark:bg-[rgba(var(--brand-500-rgb),0.18)]' : ''}`}
    style={{ height: compact ? 40 : 58 }}
    aria-label={side === 'start' ? 'محل قرارگیری در ابتدای ردیف' : 'محل قرارگیری در انتهای ردیف'}
    data-process-drop-lane={laneId}
    data-process-drop-slot={slot}
    onDragEnter={() => onDragEnterSlot(slot)}
    onDragOver={(event) => {
      event.preventDefault();
      onDragEnterSlot(slot);
    }}
    onDrop={(event) => onDropOnSlot(event, slot)}
  >
    <span className={`pointer-events-none h-9 w-1 rounded-full transition ${isDropTarget ? 'bg-[rgb(var(--brand-600-rgb))] shadow-sm dark:bg-[rgb(var(--brand-300-rgb))]' : 'bg-transparent'}`} />
  </div>
));

EdgeDropMarker.displayName = 'EdgeDropMarker';

const StageSlotSpacer = memo(({
  compact,
  readOnlySurface = false,
  sizeMode,
  laneId,
  slot,
  isDropTarget,
  onDragEnterSlot,
  onDropOnSlot,
  onDeleteSlot,
  onInsertSlot,
}: {
  compact: boolean;
  readOnlySurface?: boolean;
  sizeMode: StageSizeMode;
  laneId?: string;
  slot: number;
  isDropTarget: boolean;
  onDragEnterSlot: (slot: number) => void;
  onDropOnSlot: (event: React.DragEvent<HTMLElement>, targetSlot: number) => void;
  onDeleteSlot?: (slot: number) => void;
  onInsertSlot?: (slot: number) => void;
}) => {
  const stageHeight = compact ? 40 : 58;
  const fitClass = sizeMode === 'fit'
    ? 'min-w-0 flex-1 basis-0 shrink overflow-hidden'
    : 'shrink-0';

  return (
    <div
      className={`group/empty-slot relative box-border flex items-center justify-center rounded-xl border border-dashed transition ${
        isDropTarget
          ? 'border-[rgb(var(--brand-500-rgb))] bg-[rgba(var(--brand-100-rgb),0.46)] ring-2 ring-[rgba(var(--brand-500-rgb),0.18)] dark:border-[rgb(var(--brand-300-rgb))] dark:bg-[rgba(var(--brand-500-rgb),0.16)]'
          : 'border-transparent hover:border-slate-300 hover:bg-slate-100/55 dark:hover:border-white/20 dark:hover:bg-white/5'
      } ${fitClass}`}
      data-process-drop-lane={laneId}
      data-process-drop-slot={slot}
      onDragEnter={() => onDragEnterSlot(slot)}
      onDragOver={(event) => {
        event.preventDefault();
        onDragEnterSlot(slot);
      }}
      onDrop={(event) => onDropOnSlot(event, slot)}
      onClick={() => {
        if (!readOnlySurface) onInsertSlot?.(slot);
      }}
      style={{
        width: sizeMode === 'expanded' ? 220 : undefined,
        flex: sizeMode === 'fit' ? '1 1 0' : undefined,
        flexBasis: sizeMode === 'fit' ? 0 : undefined,
        maxWidth: sizeMode === 'fit' ? 'none' : undefined,
        minWidth: sizeMode === 'fit' ? 0 : undefined,
        boxSizing: 'border-box',
        height: stageHeight,
      }}
      aria-label={readOnlySurface ? 'جایگاه خالی ستون فرآیند' : 'محل افزودن یا جابجایی مرحله'}
    >
      <span className="pointer-events-none inline-flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-300 bg-white/80 text-[12px] font-bold text-slate-400 opacity-0 transition group-hover/empty-slot:opacity-100 dark:border-white/20 dark:bg-slate-900/70 dark:text-slate-300">
        +
      </span>
      {!readOnlySurface && onDeleteSlot ? (
        <Tooltip title="حذف جایگاه خالی">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              confirmProcessV2Delete('حذف جایگاه خالی', () => onDeleteSlot(slot));
            }}
            className="absolute left-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] text-red-500 opacity-0 shadow-sm transition hover:bg-red-50 group-hover/empty-slot:opacity-100 dark:bg-slate-900 dark:hover:bg-red-500/10"
            aria-label="حذف جایگاه خالی"
          >
            <DeleteOutlined />
          </button>
        </Tooltip>
      ) : null}
    </div>
  );
});

StageSlotSpacer.displayName = 'StageSlotSpacer';

const LaneDropMarker = memo(({
  laneId,
  edge,
  active,
  visible,
  onDragEnter,
  onDrop,
}: {
  laneId: string;
  edge: 'before' | 'after';
  active: boolean;
  visible: boolean;
  onDragEnter: (laneId: string, edge: 'before' | 'after') => void;
  onDrop: (event: React.DragEvent<HTMLElement>, laneId: string, edge: 'before' | 'after') => void;
}) => {
  const canAcceptLane = (event: React.DragEvent<HTMLElement>) => (
    Array.from(event.dataTransfer.types).includes('application/x-process-lane')
  );

  return (
    <div
      className={`relative h-3 transition ${active || visible ? 'opacity-100' : 'opacity-0 hover:opacity-100'}`}
      onDragEnter={(event) => {
        if (!canAcceptLane(event)) return;
        event.preventDefault();
        onDragEnter(laneId, edge);
      }}
      onDragOver={(event) => {
        if (!canAcceptLane(event)) return;
        event.preventDefault();
        onDragEnter(laneId, edge);
      }}
      onDrop={(event) => {
        if (!canAcceptLane(event)) return;
        onDrop(event, laneId, edge);
      }}
      aria-label={edge === 'before' ? 'محل قرارگیری ردیف در بالا' : 'محل قرارگیری ردیف در پایین'}
    >
      <span
        className={`pointer-events-none absolute inset-x-3 top-1/2 h-1 -translate-y-1/2 rounded-full transition ${
          active
            ? 'bg-[rgb(var(--brand-600-rgb))] shadow-sm dark:bg-[rgb(var(--brand-300-rgb))]'
            : 'bg-slate-200/70 dark:bg-white/10'
        }`}
      />
    </div>
  );
});

LaneDropMarker.displayName = 'LaneDropMarker';

const ProcessLaneRow = memo(({
  lane,
  cardMode,
  compact,
  readOnlySurface,
  sizeMode,
  stageSlotCount,
  dropSlotPreview,
  onUpdateTitle,
  onToggleCollapse,
  onDelete,
  onCopy,
  variableOptions,
  onInsertVariable,
  onInsertStageBefore,
  onInsertStageAfter,
  onInsertStageAtSlot,
  onInsertStageAbove,
  onInsertStageBelow,
  onAutoAssignStage,
  highlightedStageIds,
  connectorMode,
  selectedConnectorId,
  connectedConnectorIds,
  onConnectorClick,
  onStageDragStart,
  onStageDragEnd,
  onDragEnterSlot,
  onDropStageOnSlot,
  onDeleteEmptySlot,
  onLaneDragStart,
  onLaneDragEnd,
  onStageTouchDragStart,
  onStageTouchDragMove,
  onStageTouchDragEnd,
  onOpenStageDetails,
  onCopyStage,
  onDeleteStage,
}: {
  lane: ProcessV2Lane;
  cardMode: ProcessV2CardMode;
  compact: boolean;
  readOnlySurface: boolean;
  sizeMode: StageSizeMode;
  stageSlotCount: number;
  dropSlotPreview: DropSlotPreview;
  onUpdateTitle: (title: string) => void;
  onToggleCollapse: () => void;
  onDelete: () => void;
  onCopy?: () => void;
  variableOptions?: ProcessTemplateVariableOption[];
  onInsertVariable?: (token: string) => void;
  onInsertStageBefore: (stageId: string) => void;
  onInsertStageAfter: (stageId: string | null) => void;
  onInsertStageAtSlot: (slot: number) => void;
  onInsertStageAbove: (stageId: string) => void;
  onInsertStageBelow: (stageId: string) => void;
  onAutoAssignStage?: (stage: ProcessV2Stage, laneTitle: string) => void;
  highlightedStageIds: Set<string>;
  connectorMode: ConnectorMode;
  selectedConnectorId?: string | null;
  connectedConnectorIds: Set<string>;
  onConnectorClick: (connectorId: string, insertStage: () => void) => void;
  onStageDragStart: (event: React.DragEvent<HTMLElement>, payload: StageDragPayload) => void;
  onStageDragEnd: () => void;
  onDragEnterSlot: (laneId: string, slot: number) => void;
  onDropStageOnSlot: (event: React.DragEvent<HTMLElement>, targetSlot: number) => void;
  onDeleteEmptySlot: (laneId: string, slot: number) => void;
  onLaneDragStart: (event: React.DragEvent<HTMLElement>, payload: LaneDragPayload) => void;
  onLaneDragEnd: () => void;
  onStageTouchDragStart: (event: React.PointerEvent<HTMLButtonElement>, payload: StageDragPayload, title: string) => void;
  onStageTouchDragMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onStageTouchDragEnd: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onOpenStageDetails: (stage: ProcessV2Stage, laneTitle: string) => void;
  onCopyStage: (stageId: string) => void;
  onDeleteStage: (stageId: string) => void;
}) => {
  const laneStatusView = processStatusVisual[getLaneComputedStatus(lane, cardMode)];
  const stageEntries = useMemo(
    () => getLaneStageEntries(lane, readOnlySurface),
    [lane, readOnlySurface],
  );
  const stageEntriesBySlot = useMemo(
    () => new Map(stageEntries.map((entry) => [entry.slot, entry])),
    [stageEntries],
  );
  const readOnlyGridStyle = useMemo(
    () => getReadOnlyStageGridStyle(stageEntries, stageSlotCount, sizeMode, compact),
    [compact, sizeMode, stageEntries, stageSlotCount],
  );
  const firstStageId = stageEntries[0]?.stage.id;
  const lastStageEntry = stageEntries[stageEntries.length - 1] || null;
  if (readOnlySurface) {
    return (
      <div
        className={`relative box-border grid min-w-0 items-center ${sizeMode === 'expanded' ? 'w-max min-w-full gap-1' : 'w-full gap-[3px] overflow-hidden'}`}
        style={readOnlyGridStyle}
      >
        {Array.from({ length: stageSlotCount }).map((_, slot) => {
          const entry = stageEntriesBySlot.get(slot);
          return entry ? (
            <ProcessStagePill
              key={`${lane.id}_readonly_stage_${entry.stage.id}`}
              stage={entry.stage}
              laneId={lane.id}
              slot={entry.slot}
              isFirstStage={entry.stage.id === firstStageId}
              compact={compact}
              readOnlySurface={readOnlySurface}
              sizeMode={sizeMode}
              stageSlotCount={stageSlotCount}
              onCopy={() => onCopyStage(entry.stage.id)}
              onDelete={() => onDeleteStage(entry.stage.id)}
              onInsertBefore={() => onInsertStageBefore(entry.stage.id)}
              onInsertAbove={() => onInsertStageAbove(entry.stage.id)}
              onInsertBelow={() => onInsertStageBelow(entry.stage.id)}
              onAutoAssignStage={undefined}
              highlighted={highlightedStageIds.has(entry.stage.id)}
              connectorMode="idle"
              selectedConnectorId={selectedConnectorId}
              connectedConnectorIds={connectedConnectorIds}
              onConnectorClick={onConnectorClick}
              onDragStart={onStageDragStart}
              onDragEnd={onStageDragEnd}
              onTouchDragStart={() => undefined}
              onTouchDragMove={() => undefined}
              onTouchDragEnd={() => undefined}
              onOpenDetails={() => onOpenStageDetails(entry.stage, lane.title)}
            />
          ) : (
            <StageSlotSpacer
              key={`${lane.id}_readonly_slot_${slot}`}
              compact
              readOnlySurface
              sizeMode={sizeMode}
              laneId={lane.id}
              slot={slot}
              isDropTarget={false}
              onDragEnterSlot={() => undefined}
              onDropOnSlot={() => undefined}
              onInsertSlot={() => undefined}
            />
          );
        })}
      </div>
    );
  }
  return (
    <section
      className={`box-border w-full min-w-0 max-w-full overflow-visible rounded-xl transition ${
        readOnlySurface
          ? 'overflow-hidden border border-transparent bg-transparent p-0.5 shadow-none'
          : 'border border-slate-200 bg-white/90 p-1.5 shadow-sm dark:border-white/10 dark:bg-white/[0.04]'
      }`}
    >
      {!readOnlySurface ? (
        <div
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1 pb-1 transition hover:bg-slate-50/80 dark:hover:bg-white/[0.035]"
          role="button"
          tabIndex={0}
          onClick={(event) => {
            event.stopPropagation();
            onToggleCollapse();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onToggleCollapse();
            }
          }}
        >
          <Tooltip title="جابجایی ردیف">
            <button
              type="button"
              draggable
              aria-label="جابجایی ردیف"
              onDragStart={(event) => onLaneDragStart(event, { laneId: lane.id })}
              onDragEnd={onLaneDragEnd}
              onClick={(event) => event.stopPropagation()}
              className="inline-flex h-7 w-7 shrink-0 cursor-grab items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 active:cursor-grabbing dark:text-slate-300 dark:hover:bg-white/10"
            >
              <HolderOutlined />
            </button>
          </Tooltip>
          <span className="min-w-0 flex-1">
            <InlineTitle value={lane.title} onSave={onUpdateTitle} className="max-w-[260px] text-[12px]" />
          </span>
          {cardMode === 'template' && onInsertVariable ? (
            <ProcessTemplateVariablePicker
              options={variableOptions || []}
              targetLabel="نام ردیف"
              onInsert={onInsertVariable}
            />
          ) : null}
          <Tag className={`!m-0 !rounded-full !border !px-2 !py-0 !text-[10px] !font-black ${laneStatusView.className}`}>
            {laneStatusView.label}
          </Tag>
          <div className="flex shrink-0 items-center gap-1" style={{ marginInlineStart: 'auto' }} onClick={(event) => event.stopPropagation()}>
            {cardMode === 'run' && onCopy ? <IconButton title="کپی ردیف" icon={<CopyOutlined />} onClick={onCopy} /> : null}
            <IconButton title="حذف ردیف" icon={<DeleteOutlined />} danger onClick={() => confirmProcessV2Delete('حذف ردیف', onDelete)} />
            <IconButton title={lane.collapsed ? 'باز کردن ردیف' : 'بستن ردیف'} icon={lane.collapsed ? <LeftOutlined /> : <DownOutlined />} onClick={onToggleCollapse} />
          </div>
        </div>
      ) : null}

      {!lane.collapsed ? (
        <div className={`max-w-full ${readOnlySurface ? 'overflow-hidden px-0 py-0' : 'overflow-visible px-1 py-1'}`}>
          <div className={`relative box-border flex items-center ${sizeMode === 'fit' ? 'gap-[3px]' : 'gap-0'} rounded-xl bg-slate-50/80 ${sizeMode === 'expanded' ? 'min-w-max' : 'min-w-0 w-full overflow-hidden'} ${readOnlySurface ? 'px-1 py-1' : `px-2 ${compact ? 'py-2' : 'py-3'}`} dark:bg-white/[0.025]`}>
            {!readOnlySurface ? (
              <EdgeDropMarker
                side="start"
                compact={compact}
                tight
                laneId={lane.id}
                slot={0}
                isDropTarget={dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === 0}
                onDragEnterSlot={(targetSlot) => onDragEnterSlot(lane.id, targetSlot)}
                onDropOnSlot={onDropStageOnSlot}
              />
            ) : null}
            {Array.from({ length: stageSlotCount }).map((_, slot) => {
              const entry = stageEntriesBySlot.get(slot);
              const nextEntry = stageEntries.find((candidate) => candidate.slot > slot);
              return (
                <React.Fragment key={`${lane.id}_slot_${slot}`}>
                  {entry ? (
                    <ProcessStagePill
                      stage={entry.stage}
                      laneId={lane.id}
                      slot={entry.slot}
                      isFirstStage={entry.stage.id === firstStageId}
                      compact={compact}
                      readOnlySurface={readOnlySurface}
                      sizeMode={sizeMode}
                      stageSlotCount={stageSlotCount}
                      onCopy={() => onCopyStage(entry.stage.id)}
                      onDelete={() => onDeleteStage(entry.stage.id)}
                      onInsertBefore={() => onInsertStageBefore(entry.stage.id)}
                      onInsertAbove={() => onInsertStageAbove(entry.stage.id)}
                      onInsertBelow={() => onInsertStageBelow(entry.stage.id)}
                      onAutoAssignStage={cardMode === 'run' && onAutoAssignStage ? () => onAutoAssignStage(entry.stage, lane.title) : undefined}
                      highlighted={highlightedStageIds.has(entry.stage.id)}
                      connectorMode={connectorMode}
                      selectedConnectorId={selectedConnectorId}
                      connectedConnectorIds={connectedConnectorIds}
                      onConnectorClick={onConnectorClick}
                      onDragStart={onStageDragStart}
                      onDragEnd={onStageDragEnd}
                      onTouchDragStart={onStageTouchDragStart}
                      onTouchDragMove={onStageTouchDragMove}
                      onTouchDragEnd={onStageTouchDragEnd}
                      onOpenDetails={() => onOpenStageDetails(entry.stage, lane.title)}
                    />
                  ) : (
                    <StageSlotSpacer
                      compact={readOnlySurface ? true : compact}
                      readOnlySurface={readOnlySurface}
                      sizeMode={sizeMode}
                      laneId={lane.id}
                      slot={slot}
                      isDropTarget={!readOnlySurface && dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === slot}
                      onDragEnterSlot={(targetSlot) => {
                        if (!readOnlySurface) onDragEnterSlot(lane.id, targetSlot);
                      }}
                      onDropOnSlot={readOnlySurface ? () => undefined : onDropStageOnSlot}
                      onDeleteSlot={readOnlySurface ? undefined : (targetSlot) => onDeleteEmptySlot(lane.id, targetSlot)}
                      onInsertSlot={readOnlySurface ? undefined : (targetSlot) => onInsertStageAtSlot(targetSlot)}
                    />
                  )}
                  {slot < stageSlotCount - 1 ? (
                    entry ? (
                      <InterStageDot
                        title={nextEntry && nextEntry.slot === slot + 1 ? 'افزودن یا اتصال بین دو مرحله' : 'افزودن یا اتصال در انتهای این جایگاه'}
                        connectorId={`${lane.id}:${entry.stage.id}:after`}
                        onClick={() => onInsertStageAfter(entry.stage.id)}
                        compact={readOnlySurface ? true : compact}
                        isDropTarget={dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === slot + 1}
                        dropTargetSlot={slot + 1}
                        onDragEnterSlot={(targetSlot) => onDragEnterSlot(lane.id, targetSlot)}
                        onDropOnSlot={onDropStageOnSlot}
                        connectorMode={readOnlySurface ? 'idle' : connectorMode}
                        selectedConnectorId={selectedConnectorId}
                        connectedConnectorIds={connectedConnectorIds}
                        onConnectorClick={onConnectorClick}
                      />
                    ) : readOnlySurface ? (
                      <div
                        className="hidden w-0 shrink-0"
                        style={{ height: 40 }}
                        aria-hidden="true"
                      />
                    ) : (
                      <InterStageDot
                        title="محل قرارگیری بین جایگاه ها"
                        connectorId={`${lane.id}:empty-slot-${slot}:after`}
                        onClick={() => onInsertStageAfter(null)}
                        compact={compact}
                        readOnlySurface={readOnlySurface}
                        isDropTarget={dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === slot + 1}
                        dropTargetSlot={slot + 1}
                        onDragEnterSlot={(targetSlot) => onDragEnterSlot(lane.id, targetSlot)}
                        onDropOnSlot={onDropStageOnSlot}
                        connectorMode={connectorMode}
                        selectedConnectorId={selectedConnectorId}
                        connectedConnectorIds={connectedConnectorIds}
                        onConnectorClick={onConnectorClick}
                      />
                    )
                  ) : null}
                </React.Fragment>
              );
            })}
            {!readOnlySurface && lastStageEntry && lastStageEntry.slot >= stageSlotCount - 1 ? (
              <InterStageDot
                title="افزودن مرحله بعد از آخرین مرحله"
                connectorId={`${lane.id}:${lastStageEntry.stage.id}:end`}
                onClick={() => onInsertStageAfter(lastStageEntry.stage.id)}
                compact={readOnlySurface ? true : compact}
                readOnlySurface={readOnlySurface}
                isDropTarget={dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === lastStageEntry.slot + 1}
                dropTargetSlot={lastStageEntry.slot + 1}
                onDragEnterSlot={(targetSlot) => onDragEnterSlot(lane.id, targetSlot)}
                onDropOnSlot={onDropStageOnSlot}
                connectorMode={connectorMode}
                selectedConnectorId={selectedConnectorId}
                connectedConnectorIds={connectedConnectorIds}
                onConnectorClick={onConnectorClick}
              />
            ) : null}
            {!readOnlySurface ? (
              <EdgeDropMarker
                side="end"
                compact={readOnlySurface ? true : compact}
                tight
                laneId={lane.id}
                slot={stageSlotCount}
                isDropTarget={dropSlotPreview?.laneId === lane.id && dropSlotPreview.slot === stageSlotCount}
                onDragEnterSlot={(targetSlot) => onDragEnterSlot(lane.id, targetSlot)}
                onDropOnSlot={onDropStageOnSlot}
              />
            ) : null}
            {!readOnlySurface && lane.stages.length === 0 ? (
              <InterStageDot
                title="افزودن اولین مرحله در این ردیف"
                connectorId={`${lane.id}:empty:first`}
                onClick={() => onInsertStageAfter(null)}
                compact={compact}
                connectorMode={connectorMode}
                selectedConnectorId={selectedConnectorId}
                connectedConnectorIds={connectedConnectorIds}
                onConnectorClick={onConnectorClick}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
});

ProcessLaneRow.displayName = 'ProcessLaneRow';

const SharedProcessActivator = memo(({
  mode,
  onInsertFirstStage,
  readOnlySurface,
  singleLane,
  connectorMode,
  selectedConnectorId,
  connectedConnectorIds,
  onConnectorClick,
  onActivate,
  onConfigure,
  disabled,
  loading,
}: {
  mode: ProcessV2CardMode;
  onInsertFirstStage: () => void;
  readOnlySurface: boolean;
  singleLane: boolean;
  connectorMode: ConnectorMode;
  selectedConnectorId?: string | null;
  connectedConnectorIds: Set<string>;
  onConnectorClick: (connectorId: string, insertStage: () => void) => void;
  onActivate?: () => void;
  onConfigure?: () => void;
  disabled?: boolean;
  loading?: boolean;
}) => {
  const [enabled, setEnabled] = useState(mode === 'template');
  useEffect(() => {
    setEnabled(mode === 'template');
  }, [mode]);

  const activatorColor = 'rgb(var(--brand-600-rgb))';
  const hasConfigureButton = mode === 'template' && Boolean(onConfigure) && !readOnlySurface;
  const title = mode === 'template'
    ? (enabled ? 'تنظیم فعال کننده فعال است' : 'تنظیم فعال کننده غیرفعال است')
    : (enabled ? 'ارجاع خودکار فعال است' : 'ارجاع خودکار فرآیند');

  return (
    <div
      className={`relative flex shrink-0 justify-center ${singleLane ? 'self-center' : 'self-stretch items-center'} ${readOnlySurface ? 'w-10 px-0.5' : 'w-14 px-1.5'}`}
    >
      <div className={`relative shrink-0 ${readOnlySurface ? 'h-8 w-8' : (hasConfigureButton ? 'h-16 w-9' : 'h-9 w-9')}`}>
        {!readOnlySurface && connectorMode !== 'idle' ? (
          <>
            <ConnectionDot
              title={connectorMode === 'add' ? 'افزودن مرحله از بالای فعال کننده' : 'انتخاب نقطه بالای فعال کننده برای اتصال'}
              connectorId="activator:top"
              mode={connectorMode}
              selected={selectedConnectorId === 'activator:top'}
              connected={connectedConnectorIds.has('activator:top')}
              style={connectorEdgeStyle.top}
              onClick={() => onConnectorClick('activator:top', onInsertFirstStage)}
            />
            <ConnectionDot
              title={connectorMode === 'add' ? 'افزودن مرحله از سمت چپ فعال کننده' : 'انتخاب نقطه سمت چپ فعال کننده برای اتصال'}
              connectorId="activator:left"
              mode={connectorMode}
              selected={selectedConnectorId === 'activator:left'}
              connected={connectedConnectorIds.has('activator:left')}
              style={connectorEdgeStyle.left}
              onClick={() => onConnectorClick('activator:left', onInsertFirstStage)}
            />
            <ConnectionDot
              title={connectorMode === 'add' ? 'افزودن مرحله از پایین فعال کننده' : 'انتخاب نقطه پایین فعال کننده برای اتصال'}
              connectorId="activator:bottom"
              mode={connectorMode}
              selected={selectedConnectorId === 'activator:bottom'}
              connected={connectedConnectorIds.has('activator:bottom')}
              style={connectorEdgeStyle.bottom}
              onClick={() => onConnectorClick('activator:bottom', onInsertFirstStage)}
            />
          </>
        ) : (
          <>
            <ConnectorAnchor connectorId="activator:top" style={connectorEdgeStyle.top} />
            <ConnectorAnchor connectorId="activator:left" style={connectorEdgeStyle.left} />
            <ConnectorAnchor connectorId="activator:bottom" style={connectorEdgeStyle.bottom} />
          </>
        )}
        <Tooltip title={title}>
          <Button
            shape="circle"
            size="small"
            icon={mode === 'template' ? <ThunderboltOutlined /> : <PlayCircleOutlined />}
            loading={loading}
            disabled={disabled}
            aria-label={mode === 'template' ? 'تنظیم فعال کننده' : 'ارجاع خودکار فرآیند'}
            onClick={readOnlySurface ? undefined : () => {
              if (disabled) return;
              if (mode === 'run') {
                onActivate?.();
                return;
              }
              setEnabled((current) => !current);
            }}
            className={`!absolute !right-0 !top-0 !z-[4] !inline-flex !shrink-0 !items-center !justify-center [&_.ant-btn-icon]:!inline-flex [&_.ant-btn-icon]:!items-center [&_.ant-btn-icon]:!justify-center ${readOnlySurface ? '!h-8 !w-8' : '!h-9 !w-9'}`}
            style={enabled
              ? { borderColor: activatorColor, background: activatorColor, color: '#fff' }
              : { borderColor: 'rgba(var(--brand-600-rgb),0.38)', background: 'rgba(var(--brand-50-rgb),0.7)', color: activatorColor }}
          />
        </Tooltip>
        {hasConfigureButton ? (
          <Tooltip title="تنظیم اجرای خودکار فعال‌کننده">
            <Button
              shape="circle"
              size="small"
              icon={<SettingOutlined />}
              aria-label="تنظیم اجرای خودکار فعال‌کننده"
              onClick={(event) => {
                event.stopPropagation();
                onConfigure?.();
              }}
              className="!absolute !bottom-0 !left-1/2 !z-[5] !inline-flex !h-6 !w-6 !-translate-x-1/2 !items-center !justify-center !border-slate-200 !bg-white !text-[11px] !text-slate-500 shadow-sm hover:!border-[rgba(var(--brand-400-rgb),0.9)] hover:!text-[rgb(var(--brand-600-rgb))] dark:!border-white/10 dark:!bg-slate-900 dark:!text-slate-300"
            />
          </Tooltip>
        ) : null}
      </div>
    </div>
  );
});

SharedProcessActivator.displayName = 'SharedProcessActivator';

const ProcessCardsV2: React.FC<ProcessCardsV2Props> = ({
  item,
  templates = [],
  variant = 'full',
  onChange,
  onStageTransfer,
  onDelete,
  onDeleteLane,
  onDeleteStage,
  onCopy,
  onAddRun,
  onOpenStageDetails,
  onStageStatusChange,
  onShowInfo,
  onShowHistory,
  onShowRecords,
  onTemplateChange,
  onAutoAssignProcess,
  onAutoAssignStage,
  onSaveDraftStage,
  onConfigureActivator,
  autoAssigning = false,
  canAutoAssign,
  highlightedStageIds = [],
  templateVariableOptions = [],
}) => {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [stageSizeMode, setStageSizeMode] = useState<StageSizeMode>('fit');
  const [connectorMode, setConnectorMode] = useState<ConnectorMode>('idle');
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [connectedConnectorIds, setConnectedConnectorIds] = useState<Set<string>>(() => new Set());
  const [connectionPairs, setConnectionPairs] = useState<ConnectorPair[]>([]);
  const [selectedConnectionPairId, setSelectedConnectionPairId] = useState<string | null>(null);
  const [connectorPositions, setConnectorPositions] = useState<Record<string, ConnectorPoint>>({});
  const [dropSlotPreview, setDropSlotPreview] = useState<DropSlotPreview>(null);
  const [dropLanePreview, setDropLanePreview] = useState<DropLanePreview>(null);
  const [draggingLaneId, setDraggingLaneId] = useState<string | null>(null);
  const [touchStageDrag, setTouchStageDrag] = useState<TouchStageDragState | null>(null);
  const [activeStageModal, setActiveStageModal] = useState<ActiveStageModal>(null);
  const dropSlotPreviewRef = useRef<DropSlotPreview>(null);
  const touchStageDragRef = useRef<TouchStageDragState | null>(null);
  const processPreferenceKey = `${item.mode}:${item.id}`;
  const [processCollapsed, setProcessCollapsed] = useState(() => processCollapsePreference.get(processPreferenceKey) ?? false);
  const userTouchedProcessCollapseRef = useRef(false);
  const compact = variant === 'compact';
  const column = variant === 'column';
  const readOnlySurface = compact || column;
  const hasDraftStages = item.lanes.some((lane) => lane.stages.some((stage) => stage.kind === 'draft'));
  const highlightedStageIdSet = useMemo(() => new Set(highlightedStageIds.map((id) => String(id || '').trim()).filter(Boolean)), [highlightedStageIds]);
  const autoAssignEnabled = canAutoAssign ?? hasDraftStages;
  const shouldShowActivator = !readOnlySurface && (item.mode === 'template' || item.mode === 'run');
  const computedStatus = getProcessComputedStatus(item);
  const previousComputedStatusRef = useRef<ProcessComputedStatus | null>(null);
  const computedStatusView = processStatusVisual[computedStatus];
  const stageSlotCount = useMemo(
    () => Math.max(
      1,
      ...item.lanes.map((lane) => getLaneSlotCount(lane, readOnlySurface)),
    ),
    [item.lanes, readOnlySurface],
  );
  const templateOptions = useMemo(
    () => templates.map((template) => ({ value: template.id, label: template.title })),
    [templates],
  );
  const relatedConnectionStats = useMemo(
    () => collectProcessTargetConnectionStats(item, templates),
    [item, templates],
  );
  const defaultActivatorPair = useMemo<ConnectorPair | null>(() => {
    if (!shouldShowActivator) return null;
    const firstLaneWithStage = item.lanes.find((lane) => lane.stages.length > 0);
    if (!firstLaneWithStage) return null;
    const firstStage = sortStagesByLayoutSlot(firstLaneWithStage.stages)[0];
    if (!firstStage) return null;
    return {
      id: 'default-activator-start',
      from: 'activator:left',
      to: `${firstStage.id}:right`,
    };
  }, [item.lanes, shouldShowActivator]);
  const visibleConnectionPairs = useMemo(
    () => defaultActivatorPair ? [defaultActivatorPair, ...connectionPairs] : connectionPairs,
    [connectionPairs, defaultActivatorPair],
  );
  const visibleConnectedConnectorIds = useMemo(() => {
    const next = new Set(connectedConnectorIds);
    if (defaultActivatorPair) {
      next.add(defaultActivatorPair.from);
      next.add(defaultActivatorPair.to);
    }
    return next;
  }, [connectedConnectorIds, defaultActivatorPair]);

  const updateItem = useCallback((updater: (current: ProcessV2CardData) => ProcessV2CardData) => {
    onChange?.(updater(item));
  }, [item, onChange]);

  const updateLane = useCallback((laneId: string, updater: (lane: ProcessV2Lane) => ProcessV2Lane) => {
    updateItem((current) => ({
      ...current,
      lanes: current.lanes.map((lane) => (lane.id === laneId ? updater(lane) : lane)),
    } as ProcessV2CardData));
  }, [updateItem]);

  const deleteLane = useCallback(async (lane: ProcessV2Lane) => {
    if (onDeleteLane) {
      const shouldContinue = await onDeleteLane(lane, item);
      if (shouldContinue === false) return;
    }
    updateItem((current) => ({
      ...current,
      lanes: current.lanes.filter((candidate) => candidate.id !== lane.id),
    } as ProcessV2CardData));
  }, [item, onDeleteLane, updateItem]);

  const deleteStage = useCallback(async (lane: ProcessV2Lane, stageId: string) => {
    const stage = lane.stages.find((candidate) => candidate.id === stageId);
    if (!stage) return;
    if (onDeleteStage) {
      const shouldContinue = await onDeleteStage(stage, lane, item);
      if (shouldContinue === false) return;
    }
    updateLane(lane.id, (currentLane) => ({
      ...currentLane,
      stages: currentLane.stages.filter((candidate) => candidate.id !== stageId),
    }));
  }, [item, onDeleteStage, updateLane]);

  const patchStageStatus = useCallback((stageId: string, status: string, sourcePatch?: Record<string, any>) => {
    const nextStageStatus = mapTaskStatusToStageStatus(status);
    const nextStatusValue = getPatchedStageStatusValue(status, nextStageStatus);
    const matchIds = getProcessV2StageMatchIds(activeStageModal?.stage || null, sourcePatch);
    const directStageId = String(stageId || '').trim();
    if (directStageId) matchIds.add(directStageId);
    const hasAssigneePatch = Boolean(
      sourcePatch
      && (
        Object.prototype.hasOwnProperty.call(sourcePatch, 'assignee_label')
        || Object.prototype.hasOwnProperty.call(sourcePatch, 'assignee_id')
        || Object.prototype.hasOwnProperty.call(sourcePatch, 'assignee_user_id')
        || Object.prototype.hasOwnProperty.call(sourcePatch, 'assignee_role_id')
      )
    );
    const patchStage = (stage: ProcessV2Stage): ProcessV2Stage => ({
      ...stage,
      title: String(sourcePatch?.name || sourcePatch?.stage_name || '').trim() || stage.title,
      assigneeLabel: String(sourcePatch?.assignee_label || '').trim() || stage.assigneeLabel,
      assigneeAvatarUrl: String(sourcePatch?.assignee_avatar_url || '').trim() || (hasAssigneePatch ? undefined : stage.assigneeAvatarUrl),
      activityTypeLabel: String(sourcePatch?.task_type || '').trim() || stage.activityTypeLabel,
      dueLabel: String(sourcePatch?.dueLabel || sourcePatch?.due_label || '').trim() || stage.dueLabel,
      status: nextStatusValue,
      kind: nextStageStatus === 'draft' ? 'draft' : 'activity',
      source: {
        ...((stage.source && typeof stage.source === 'object') ? stage.source : {}),
        ...(sourcePatch || {}),
        status,
      },
    });
    updateItem((current) => ({
      ...current,
      lanes: current.lanes.map((lane) => ({
        ...lane,
        stages: lane.stages.map((stage) => (
          processV2StageMatches(stage, matchIds) ? patchStage(stage) : stage
        )),
      })),
    } as ProcessV2CardData));
    setActiveStageModal((current) => (
      current && processV2StageMatches(current.stage, matchIds)
        ? { ...current, stage: patchStage(current.stage) }
        : current
    ));
    onStageStatusChange?.(item, directStageId || Array.from(matchIds)[0] || stageId, status, sourcePatch);
  }, [activeStageModal?.stage, item, onStageStatusChange, updateItem]);

  const toggleStageSizeMode = useCallback(() => {
    setStageSizeMode((current) => current === 'fit' ? 'expanded' : 'fit');
  }, []);

  const toggleAllLanesCollapsed = useCallback(() => {
    userTouchedProcessCollapseRef.current = true;
    setProcessCollapsed((current) => {
      const next = !current;
      processCollapsePreference.set(processPreferenceKey, next);
      return next;
    });
  }, [processPreferenceKey]);

  useEffect(() => {
    const previousStatus = previousComputedStatusRef.current;
    previousComputedStatusRef.current = computedStatus;
    if (processCollapsePreference.has(processPreferenceKey)) return;
    if (userTouchedProcessCollapseRef.current) return;
    if (computedStatus !== 'completed' || previousStatus === 'completed') return;
    processCollapsePreference.set(processPreferenceKey, true);
    setProcessCollapsed(true);
  }, [computedStatus, processPreferenceKey]);

  const toggleConnectorMode = useCallback((mode: Exclude<ConnectorMode, 'idle'>) => {
    setConnectorMode((current) => {
      const next = current === mode ? 'idle' : mode;
      if (next !== 'connect') setSelectedConnectorId(null);
      return next;
    });
  }, []);

  const measureConnectors = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const bodyRect = body.getBoundingClientRect();
    const nextPositions: Record<string, ConnectorPoint> = {};
    body.querySelectorAll<HTMLElement>('[data-process-connector]').forEach((element) => {
      const connectorId = element.dataset.processConnector;
      if (!connectorId) return;
      const rect = element.getBoundingClientRect();
      nextPositions[connectorId] = {
        x: rect.left - bodyRect.left + rect.width / 2,
        y: rect.top - bodyRect.top + rect.height / 2,
      };
    });
    setConnectorPositions(nextPositions);
  }, []);

  const handleConnectorClick = useCallback((connectorId: string, insertStage: () => void) => {
    if (connectorMode === 'add') {
      insertStage();
      return;
    }

    if (connectorMode !== 'connect') return;
    setSelectedConnectorId((current) => {
      if (!current) return connectorId;
      if (current === connectorId) return null;
      setConnectionPairs((pairs) => [
        ...pairs,
        {
          id: `${current}__${connectorId}__${Date.now()}`,
          from: current,
          to: connectorId,
        },
      ]);
      setConnectedConnectorIds((connected) => {
        const next = new Set(connected);
        next.add(current);
        next.add(connectorId);
        return next;
      });
      return null;
    });
  }, [connectorMode]);

  const deleteConnectionPair = useCallback((pairId: string) => {
    setConnectionPairs((pairs) => {
      const remainingPairs = pairs.filter((pair) => pair.id !== pairId);
      const remainingConnectorIds = new Set<string>();
      remainingPairs.forEach((pair) => {
        remainingConnectorIds.add(pair.from);
        remainingConnectorIds.add(pair.to);
      });
      setConnectedConnectorIds(remainingConnectorIds);
      return remainingPairs;
    });
    setSelectedConnectionPairId(null);
  }, []);

  const handleStageDragStart = useCallback((event: React.DragEvent<HTMLElement>, payload: StageDragPayload) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-process-stage', JSON.stringify({ ...payload, processId: item.id }));
    // تصویر پیش‌نمایش باید خود کارتِ مرحله باشد تا مقصد و جایگاه drop برای کاربر
    // در طول کشیدن روشن بماند، نه فقط یک آیکن کوچکِ دستگیره.
    const stageCard = event.currentTarget.closest<HTMLElement>('[data-process-stage-card]');
    if (!stageCard || typeof document === 'undefined') return;
    const dragPreview = stageCard.cloneNode(true) as HTMLElement;
    dragPreview.style.position = 'fixed';
    dragPreview.style.top = '-10000px';
    dragPreview.style.left = '-10000px';
    dragPreview.style.width = `${Math.max(140, stageCard.getBoundingClientRect().width)}px`;
    dragPreview.style.opacity = '0.88';
    dragPreview.style.pointerEvents = 'none';
    document.body.appendChild(dragPreview);
    event.dataTransfer.setDragImage(dragPreview, 24, 18);
    window.setTimeout(() => dragPreview.remove(), 0);
  }, []);

  const handleStageDragEnd = useCallback(() => {
    setDropSlotPreview(null);
    dropSlotPreviewRef.current = null;
  }, []);

  const handleLaneDragStart = useCallback((event: React.DragEvent<HTMLElement>, payload: LaneDragPayload) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-process-lane', JSON.stringify(payload));
    setDraggingLaneId(payload.laneId);
  }, []);

  const handleLaneDragEnd = useCallback(() => {
    setDropLanePreview(null);
    setDraggingLaneId(null);
  }, []);

  const handleDragEnterLane = useCallback((laneId: string, edge: 'before' | 'after') => {
    setDropLanePreview({ laneId, edge });
  }, []);

  const handleDragEnterSlot = useCallback((laneId: string, slot: number) => {
    const nextPreview = { laneId, slot };
    dropSlotPreviewRef.current = nextPreview;
    setDropSlotPreview(nextPreview);
  }, []);

  const moveStageToSlot = useCallback((sourceLaneId: string, stageId: string, targetLaneId: string, targetSlot: number) => {
    updateItem((current) => {
      const lanes = current.lanes.map((lane) => ({ ...lane, stages: [...lane.stages] }));
      const sourceLaneIndex = lanes.findIndex((lane) => lane.id === sourceLaneId);
      const targetLaneIndex = lanes.findIndex((lane) => lane.id === targetLaneId);
      if (sourceLaneIndex < 0 || targetLaneIndex < 0) return current;

      const sourceStageIndex = lanes[sourceLaneIndex].stages.findIndex((stage) => stage.id === stageId);
      if (sourceStageIndex < 0) return current;
      const [stage] = lanes[sourceLaneIndex].stages.splice(sourceStageIndex, 1);
      const requestedTargetSlot = Math.max(0, Math.floor(targetSlot));
      // drop slot پیش از برداشتن مرحله محاسبه می‌شود. در جابه‌جایی داخل همان
      // ردیف، برداشتن مرحلهٔ قبلی یک خانه از مقصد کم می‌کند.
      const normalizedTargetSlot = sourceLaneId === targetLaneId && sourceStageIndex < requestedTargetSlot
        ? Math.max(0, requestedTargetSlot - 1)
        : requestedTargetSlot;
      stage.layoutSlot = normalizedTargetSlot;

      lanes[targetLaneIndex].stages = sortStagesByLayoutSlot([
        ...shiftStagesFromSlot(lanes[targetLaneIndex].stages, normalizedTargetSlot),
        stage,
      ]);
      return { ...current, lanes } as ProcessV2CardData;
    });
  }, [updateItem]);

  const handleStageDropOnSlot = useCallback((event: React.DragEvent<HTMLElement>, targetLaneId: string, targetSlot: number) => {
    event.preventDefault();
    event.stopPropagation();
    setDropSlotPreview(null);
    dropSlotPreviewRef.current = null;
    const rawPayload = event.dataTransfer.getData('application/x-process-stage');
    if (!rawPayload) return;
    try {
      const payload = JSON.parse(rawPayload) as StageDragPayload;
      if (!payload?.laneId || !payload?.stageId) return;
      if (payload.processId && payload.processId !== item.id) {
        onStageTransfer?.(payload, targetLaneId, targetSlot);
        return;
      }
      moveStageToSlot(payload.laneId, payload.stageId, targetLaneId, targetSlot);
    } catch {
      return;
    }
  }, [item.id, moveStageToSlot, onStageTransfer]);

  const handleDeleteEmptySlot = useCallback((laneId: string, slot: number) => {
    updateItem((current) => ({
      ...current,
      lanes: current.lanes.map((lane) => {
        if (lane.id !== laneId) return lane;
        const hasStageInSlot = lane.stages.some((stage, index) => getStageLayoutSlot(stage, index) === slot);
        if (hasStageInSlot) return lane;
        return {
          ...lane,
          stages: lane.stages.map((stage, index) => {
            const currentSlot = getStageLayoutSlot(stage, index);
            return {
              ...stage,
              layoutSlot: currentSlot > slot ? currentSlot - 1 : currentSlot,
            };
          }),
        };
      }),
    } as ProcessV2CardData));
  }, [updateItem]);

  const moveLaneToEdge = useCallback((sourceLaneId: string, targetLaneId: string, edge: 'before' | 'after') => {
    if (sourceLaneId === targetLaneId) return;
    updateItem((current) => {
      const lanes = [...current.lanes];
      const sourceIndex = lanes.findIndex((lane) => lane.id === sourceLaneId);
      const targetIndex = lanes.findIndex((lane) => lane.id === targetLaneId);
      if (sourceIndex < 0 || targetIndex < 0) return current;
      const [lane] = lanes.splice(sourceIndex, 1);
      const targetIndexAfterRemoval = lanes.findIndex((candidate) => candidate.id === targetLaneId);
      if (targetIndexAfterRemoval < 0) return current;
      const insertIndex = edge === 'before' ? targetIndexAfterRemoval : targetIndexAfterRemoval + 1;
      lanes.splice(insertIndex, 0, lane);
      return { ...current, lanes } as ProcessV2CardData;
    });
  }, [updateItem]);

  const handleLaneDrop = useCallback((event: React.DragEvent<HTMLElement>, targetLaneId: string, edge: 'before' | 'after') => {
    event.preventDefault();
    event.stopPropagation();
    setDropLanePreview(null);
    setDraggingLaneId(null);
    const rawPayload = event.dataTransfer.getData('application/x-process-lane');
    if (!rawPayload) return;
    try {
      const payload = JSON.parse(rawPayload) as LaneDragPayload;
      if (!payload?.laneId) return;
      moveLaneToEdge(payload.laneId, targetLaneId, edge);
    } catch {
      return;
    }
  }, [moveLaneToEdge]);

  const handleStageTouchDragStart = useCallback((event: React.PointerEvent<HTMLButtonElement>, payload: StageDragPayload, title: string) => {
    if (event.pointerType !== 'touch') return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dropSlotPreviewRef.current = null;
    setDropSlotPreview(null);
    const nextDragState = {
      pointerId: event.pointerId,
      laneId: payload.laneId,
      stageId: payload.stageId,
      stageTitle: title,
      pointerX: event.clientX,
      pointerY: event.clientY,
    };
    touchStageDragRef.current = nextDragState;
    setTouchStageDrag(nextDragState);
  }, []);

  const handleStageTouchDragMove = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'touch') return;
    setTouchStageDrag((current) => {
      if (!current || current.pointerId !== event.pointerId) return current;
      const nextPreview = resolveTouchStageDropTarget(event.clientX, event.clientY);
      dropSlotPreviewRef.current = nextPreview;
      setDropSlotPreview(nextPreview);
      event.preventDefault();
      const nextDragState = {
        ...current,
        pointerX: event.clientX,
        pointerY: event.clientY,
      };
      touchStageDragRef.current = nextDragState;
      return nextDragState;
    });
  }, []);

  const handleStageTouchDragEnd = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'touch') return;
    const dragState = touchStageDragRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    touchStageDragRef.current = null;
    setTouchStageDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.preventDefault();
    const nextPreview = resolveTouchStageDropTarget(event.clientX, event.clientY) || dropSlotPreviewRef.current;
    setDropSlotPreview(null);
    dropSlotPreviewRef.current = null;
    if (!nextPreview) return;
    moveStageToSlot(dragState.laneId, dragState.stageId, nextPreview.laneId, nextPreview.slot);
  }, [moveStageToSlot]);

  useLayoutEffect(() => {
    measureConnectors();
  }, [connectorMode, connectionPairs, item, measureConnectors, stageSizeMode, variant]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    const scrollParent = body.parentElement;

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => measureConnectors())
      : null;
    observer?.observe(body);
    scrollParent?.addEventListener('scroll', measureConnectors, { passive: true });
    body.querySelectorAll<HTMLElement>('*').forEach((element) => {
      if (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight) {
        element.addEventListener('scroll', measureConnectors, { passive: true });
      }
    });
    window.addEventListener('resize', measureConnectors);

    return () => {
      observer?.disconnect();
      scrollParent?.removeEventListener('scroll', measureConnectors);
      body.querySelectorAll<HTMLElement>('*').forEach((element) => {
        element.removeEventListener('scroll', measureConnectors);
      });
      window.removeEventListener('resize', measureConnectors);
    };
  }, [measureConnectors, connectorMode, item.lanes.length]);

  const addLane = useCallback(() => {
    updateItem((current) => ({
      ...current,
      lanes: [
        ...current.lanes,
        {
          id: nextLocalId('lane'),
          title: 'ردیف جدید',
          stages: [],
        },
      ],
    } as ProcessV2CardData));
  }, [updateItem]);

  const selectedConnectionPair = useMemo(
    () => connectionPairs.find((pair) => pair.id === selectedConnectionPairId),
    [connectionPairs, selectedConnectionPairId],
  );

  const insertStageBefore = useCallback((laneId: string, stageId: string) => {
    updateLane(laneId, (lane) => {
      const index = lane.stages.findIndex((stage) => stage.id === stageId);
      const targetSlot = index >= 0 ? getStageLayoutSlot(lane.stages[index], index) : 0;
      const stages = shiftStagesFromSlot(lane.stages, targetSlot);
      return { ...lane, stages: sortStagesByLayoutSlot([...stages, createNewStage(targetSlot, lane.id)]) };
    });
  }, [updateLane]);

  const insertStageAtSlot = useCallback((laneId: string, targetSlot: number) => {
    updateLane(laneId, (lane) => {
      const normalizedTargetSlot = Math.max(0, Math.floor(targetSlot));
      const stages = shiftStagesFromSlot(lane.stages, normalizedTargetSlot);
      return { ...lane, stages: sortStagesByLayoutSlot([...stages, createNewStage(normalizedTargetSlot, lane.id)]) };
    });
  }, [updateLane]);

  const insertStageAfter = useCallback((laneId: string, stageId: string | null) => {
    updateLane(laneId, (lane) => {
      if (!stageId) {
        const targetSlot = 0;
        const stages = shiftStagesFromSlot(lane.stages, targetSlot);
        return { ...lane, stages: sortStagesByLayoutSlot([createNewStage(targetSlot, lane.id), ...stages]) };
      }
      const index = lane.stages.findIndex((stage) => stage.id === stageId);
      if (index < 0) {
        const targetSlot = lane.stages.length;
        return { ...lane, stages: sortStagesByLayoutSlot([...lane.stages, createNewStage(targetSlot, lane.id)]) };
      }
      const targetSlot = getStageLayoutSlot(lane.stages[index], index) + 1;
      const stages = shiftStagesFromSlot(lane.stages, targetSlot);
      return { ...lane, stages: sortStagesByLayoutSlot([...stages, createNewStage(targetSlot, lane.id)]) };
    });
  }, [updateLane]);

  const insertConnectedStageInLane = useCallback((laneId: string, sourceStageId: string, direction: 'above' | 'below') => {
    const sourceLaneIndex = item.lanes.findIndex((lane) => lane.id === laneId);
    if (sourceLaneIndex < 0) return;
    const sourceStageIndex = item.lanes[sourceLaneIndex].stages.findIndex((stage) => stage.id === sourceStageId);
    if (sourceStageIndex < 0) return;

    const sourceSlot = getStageLayoutSlot(item.lanes[sourceLaneIndex].stages[sourceStageIndex], sourceStageIndex);
    const nextStage = createNewStage(sourceSlot, laneId);
    const sourceConnectorId = `${sourceStageId}:${direction === 'above' ? 'top' : 'bottom'}`;
    const targetConnectorId = `${nextStage.id}:${direction === 'above' ? 'bottom' : 'top'}`;

    updateItem((current) => {
      const lanes = current.lanes.map((lane) => ({ ...lane, stages: [...lane.stages] }));
      const currentSourceLaneIndex = lanes.findIndex((lane) => lane.id === laneId);
      if (currentSourceLaneIndex < 0) return current;
      const currentSourceStageIndex = lanes[currentSourceLaneIndex].stages.findIndex((stage) => stage.id === sourceStageId);
      if (currentSourceStageIndex < 0) return current;

      const requestedTargetIndex = currentSourceLaneIndex + (direction === 'above' ? -1 : 1);
      let targetLaneIndex = requestedTargetIndex;
      if (!lanes[requestedTargetIndex]) {
        const newLane: ProcessV2Lane = {
          id: nextLocalId('lane'),
          title: direction === 'above' ? 'ردیف بالایی جدید' : 'ردیف پایینی جدید',
          stages: [],
        };
        targetLaneIndex = direction === 'above' ? currentSourceLaneIndex : currentSourceLaneIndex + 1;
        lanes.splice(targetLaneIndex, 0, newLane);
      }

      const targetLane = lanes[targetLaneIndex];
      const nextStageForTargetLane = {
        ...nextStage,
        source: {
          ...((nextStage.source && typeof nextStage.source === 'object') ? nextStage.source : {}),
          process_lane_key: targetLane.id,
          metadata: {
            ...(((nextStage.source && typeof nextStage.source === 'object' && nextStage.source.metadata && typeof nextStage.source.metadata === 'object') ? nextStage.source.metadata : {}) as Record<string, any>),
            process_lane_key: targetLane.id,
          },
        },
      };
      targetLane.stages = sortStagesByLayoutSlot([
        ...shiftStagesFromSlot(targetLane.stages, sourceSlot),
        nextStageForTargetLane,
      ]);
      return { ...current, lanes } as ProcessV2CardData;
    });

    setConnectionPairs((pairs) => [
      ...pairs,
      {
        id: `${sourceConnectorId}__${targetConnectorId}__${Date.now()}`,
        from: sourceConnectorId,
        to: targetConnectorId,
      },
    ]);
    setConnectedConnectorIds((connected) => {
      const next = new Set(connected);
      next.add(sourceConnectorId);
      next.add(targetConnectorId);
      return next;
    });
  }, [item.lanes, updateItem]);

  const insertStageFromActivator = useCallback(() => {
    const firstLane = item.lanes[0];
    if (!firstLane) return;
    insertStageAfter(firstLane.id, null);
  }, [insertStageAfter, item.lanes]);

  const editorTools = (
    <div className="flex items-center gap-1">
      <IconButton
        title={connectorMode === 'add' ? 'بستن ابزار افزودن' : 'افزودن مرحله یا ردیف'}
        icon={<PlusOutlined />}
        active={connectorMode === 'add'}
        onClick={() => toggleConnectorMode('add')}
      />
      <IconButton
        title={connectorMode === 'connect' ? 'بستن ابزار اتصال' : 'اتصال نقطه های فرآیند'}
        icon={<ApartmentOutlined />}
        active={connectorMode === 'connect'}
        onClick={() => toggleConnectorMode('connect')}
      />
    </div>
  );

  const addTools = !readOnlySurface && connectorMode === 'add' ? (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white/70 px-2 py-2 dark:border-white/10 dark:bg-white/[0.03]">
      <Button
        type="text"
        size="small"
        icon={<PlusOutlined />}
        onClick={addLane}
        className="!rounded-full !border !border-dashed !border-slate-300 !px-4 !text-slate-600 dark:!border-white/20 dark:!text-slate-200"
      >
        افزودن ردیف جدید
      </Button>
      {onAddRun ? (
        <Button
          type="text"
          size="small"
          icon={<PlusOutlined />}
          onClick={onAddRun}
          className="!rounded-full !border !border-dashed !border-slate-300 !px-4 !text-slate-600 dark:!border-white/20 dark:!text-slate-200"
        >
          افزودن فرآیند جدید
        </Button>
      ) : null}
    </div>
  ) : null;

  const handleTemplateSelectionChange = useCallback((templateId: string) => {
    if (item.mode !== 'run') return;
    if (!templateId || templateId === item.templateId) return;
    const isEmptyDraftProcess = !item.templateId && item.lanes.every((lane) => lane.stages.length === 0);
    if (isEmptyDraftProcess) {
      onTemplateChange?.(item, templateId, 'replace');
      return;
    }
    Modal.confirm({
      title: 'تغییر الگوی فرآیند',
      content: 'شما در حال تغییر الگوی فرآیند برای یک فرآیند ایجاد شده هستید. چه اقدامی انجام شود؟',
      okText: 'جایگزین فرآیند موجود شود',
      cancelText: 'به عنوان فرآیند جدید اضافه شود',
      centered: true,
      onOk: () => {
        onTemplateChange?.(item, templateId, 'replace');
      },
      onCancel: () => {
        onTemplateChange?.(item, templateId, 'add');
      },
    });
  }, [item, onTemplateChange]);

  return (
    <article
      className={`relative w-full max-w-full rounded-2xl border border-slate-200 bg-slate-50/70 shadow-sm dark:border-white/10 dark:bg-slate-950/30 ${connectorMode !== 'idle' && !readOnlySurface ? 'overflow-visible' : 'overflow-hidden'} ${readOnlySurface ? 'p-1.5 sm:p-2' : 'p-2.5 sm:p-3'}`}
      dir="rtl"
    >
      {readOnlySurface ? (
        <div
          className="mb-1 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1 py-0.5 transition hover:bg-slate-100/70 dark:hover:bg-white/[0.04]"
          role="button"
          tabIndex={0}
          onClick={toggleAllLanesCollapsed}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggleAllLanesCollapsed();
            }
          }}
        >
          <div className="min-w-0 flex-1 truncate text-[11px] font-black leading-4 text-slate-600 dark:text-slate-200">
            {item.title}
          </div>
          <Tag className={`!m-0 !shrink-0 !rounded-full !border !px-1.5 !py-0 !text-[9px] !font-black ${computedStatusView.className}`}>
            {computedStatusView.label}
          </Tag>
          <div className="flex shrink-0 items-center gap-0.5" onClick={(event) => event.stopPropagation()}>
            <IconButton title={processCollapsed ? 'باز کردن فرآیند' : 'جمع کردن فرآیند'} icon={processCollapsed ? <LeftOutlined /> : <DownOutlined />} onClick={toggleAllLanesCollapsed} />
            <IconButton title={stageSizeMode === 'fit' ? 'نمای بزرگ مراحل' : 'فیت کردن مراحل'} icon={<CompressOutlined />} onClick={toggleStageSizeMode} />
          </div>
        </div>
      ) : null}

      {!readOnlySurface ? (
        item.mode === 'run' ? (
        <div
          className="mb-3 cursor-pointer rounded-xl border border-slate-200 bg-white p-2 shadow-sm transition hover:bg-slate-50/80 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.055]"
          role="button"
          tabIndex={0}
          onClick={toggleAllLanesCollapsed}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggleAllLanesCollapsed();
            }
          }}
        >
          <div className="grid min-w-0 grid-cols-1 items-center gap-2 sm:flex sm:flex-wrap">
            <div className="flex min-w-0 items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
              <span className="shrink-0 text-[11px] font-bold text-slate-500 dark:text-slate-300">
                الگوی فرآیند اجرا
              </span>
              <Select
                size="small"
                value={item.templateId}
                placeholder="انتخاب الگو"
                options={templateOptions}
                onChange={handleTemplateSelectionChange}
                className="min-w-0 sm:min-w-[180px]"
                aria-label="انتخاب الگوی فرآیند"
              />
            </div>
            <span className="min-w-0 flex-1">
              <InlineTitle
                value={item.title}
                onSave={(title) => updateItem((current) => current.mode === 'run' ? { ...current, title } : current)}
                className="min-w-0 text-[13px]"
              />
            </span>
            <Tag className={`!m-0 !rounded-full !border !px-2.5 !py-0.5 !text-[11px] !font-black ${computedStatusView.className}`}>
              {computedStatusView.label}
            </Tag>
            <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto justify-self-end" style={{ marginInlineStart: 'auto' }} onClick={(event) => event.stopPropagation()}>
              <Tooltip title="رکوردهای مرتبط با این فرآیند">
                <Button
                  type="text"
                  size="small"
                  icon={<LinkOutlined />}
                  onClick={() => onShowRecords?.(item)}
                  className="!inline-flex !h-7 !shrink-0 !items-center !justify-center !gap-1.5 !rounded-full !px-2 !text-[11px] !font-black !text-slate-600 hover:!bg-slate-100 dark:!text-slate-200 dark:hover:!bg-white/10"
                >
                  {relatedConnectionStats.totalCount > 0 ? relatedConnectionStats.label : toFaDigits(relatedConnectionStats.connectedCount)}
                </Button>
              </Tooltip>
              {editorTools}
              <IconButton title="حذف فرآیند" icon={<DeleteOutlined />} danger onClick={() => confirmProcessV2Delete('حذف فرآیند', () => onDelete?.(item.id))} />
              <IconButton title="کپی فرآیند" icon={<CopyOutlined />} onClick={() => onCopy?.(item.id)} />
              <IconButton title="اطلاعات اجرای فرآیند" icon={<InfoCircleOutlined />} onClick={() => onShowInfo?.(item)} />
              <IconButton title="تاریخچه تغییرات فرآیند" icon={<HistoryOutlined />} onClick={() => onShowHistory?.(item)} />
              <IconButton title={processCollapsed ? 'باز کردن فرآیند' : 'جمع کردن فرآیند'} icon={processCollapsed ? <LeftOutlined /> : <DownOutlined />} onClick={toggleAllLanesCollapsed} />
              <IconButton title={stageSizeMode === 'fit' ? 'نمای بزرگ مراحل' : 'فیت کردن مراحل'} icon={<CompressOutlined />} onClick={toggleStageSizeMode} />
            </div>
          </div>
        </div>
      ) : (
        <div
          className="mb-3 flex min-w-0 cursor-pointer flex-wrap items-center gap-2 rounded-xl px-1 py-1 transition hover:bg-slate-100/60 dark:hover:bg-white/[0.035]"
          role="button"
          tabIndex={0}
          onClick={toggleAllLanesCollapsed}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggleAllLanesCollapsed();
            }
          }}
        >
          <span className="min-w-0 flex-1">
            <InlineTitle
              value={item.title}
              onSave={(title) => updateItem((current) => current.mode === 'template' ? { ...current, title } : current)}
              className="min-w-0 text-[14px]"
            />
          </span>
          <ProcessTemplateVariablePicker
            options={templateVariableOptions}
            targetLabel="نام فرآیند"
            onInsert={(token) => updateItem((current) => current.mode === 'template'
              ? { ...current, title: appendProcessTemplateToken(current.title, token) }
              : current)}
          />
          <Tag className={`!m-0 !rounded-full !border !px-2.5 !py-0.5 !text-[11px] !font-black ${computedStatusView.className}`}>
            {computedStatusView.label}
          </Tag>
          <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto" style={{ marginInlineStart: 'auto' }} onClick={(event) => event.stopPropagation()}>
            {editorTools}
            <IconButton title="حذف الگو" icon={<DeleteOutlined />} danger onClick={() => confirmProcessV2Delete('حذف الگو', () => onDelete?.(item.id))} />
            <IconButton title="اطلاعات الگوی فرآیند" icon={<InfoCircleOutlined />} onClick={() => onShowInfo?.(item)} />
            <IconButton title="تاریخچه تغییرات الگوی فرآیند" icon={<HistoryOutlined />} onClick={() => onShowHistory?.(item)} />
            <IconButton title={processCollapsed ? 'باز کردن الگو' : 'جمع کردن الگو'} icon={processCollapsed ? <LeftOutlined /> : <DownOutlined />} onClick={toggleAllLanesCollapsed} />
            <IconButton title={stageSizeMode === 'fit' ? 'نمای بزرگ مراحل' : 'فیت کردن مراحل'} icon={<CompressOutlined />} onClick={toggleStageSizeMode} />
          </div>
        </div>
        )
      ) : null}

      {!processCollapsed ? (
        <>
          <div className={`max-w-full rounded-xl border border-slate-200/80 bg-white/70 dark:border-white/10 dark:bg-white/[0.025] ${stageSizeMode === 'expanded' ? 'overflow-x-auto' : (connectorMode !== 'idle' && !readOnlySurface ? 'overflow-visible' : 'overflow-x-hidden')}`}>
            <div ref={bodyRef} className={`relative box-border flex items-stretch gap-0 ${readOnlySurface ? 'p-1' : 'p-2'} ${stageSizeMode === 'expanded' ? 'w-max min-w-full' : `w-full min-w-0 ${connectorMode !== 'idle' && !readOnlySurface ? 'overflow-visible' : 'overflow-hidden'}`}`}>
              <ConnectorLinesOverlay
                pairs={visibleConnectionPairs}
                positions={connectorPositions}
                selectedPairId={selectedConnectionPairId}
                onSelectPair={readOnlySurface ? () => undefined : setSelectedConnectionPairId}
              />
              {!readOnlySurface ? (
                <ConnectionDeleteControls
                  pair={selectedConnectionPair}
                  positions={connectorPositions}
                  onDelete={() => {
                    if (selectedConnectionPairId) deleteConnectionPair(selectedConnectionPairId);
                  }}
                />
              ) : null}
              {shouldShowActivator ? (
                <SharedProcessActivator
                  mode={item.mode}
                  onInsertFirstStage={insertStageFromActivator}
                  readOnlySurface={readOnlySurface}
                  singleLane={item.lanes.length === 1}
                  connectorMode={readOnlySurface ? 'idle' : connectorMode}
                  selectedConnectorId={selectedConnectorId}
                  connectedConnectorIds={visibleConnectedConnectorIds}
                  onConnectorClick={handleConnectorClick}
                  onActivate={() => onAutoAssignProcess?.(item)}
                  onConfigure={item.mode === 'template' && onConfigureActivator ? () => onConfigureActivator(item) : undefined}
                  disabled={item.mode === 'run' && !autoAssignEnabled}
                  loading={item.mode === 'run' && autoAssigning}
                />
              ) : null}
              <div className={`relative grid flex-1 basis-0 grid-cols-[minmax(0,1fr)] ${readOnlySurface ? 'gap-0' : 'gap-0.5'} ${stageSizeMode === 'expanded' ? 'min-w-max' : `min-w-0 ${connectorMode !== 'idle' && !readOnlySurface ? 'overflow-visible' : 'overflow-hidden'}`}`}>
                {item.lanes.map((lane, laneIndex) => (
              <React.Fragment key={lane.id}>
                {!readOnlySurface ? (
                  <LaneDropMarker
                    laneId={lane.id}
                    edge="before"
                    active={dropLanePreview?.laneId === lane.id && dropLanePreview.edge === 'before'}
                    visible={Boolean(draggingLaneId && draggingLaneId !== lane.id)}
                    onDragEnter={handleDragEnterLane}
                    onDrop={handleLaneDrop}
                  />
                ) : null}
                <ProcessLaneRow
                  lane={lane}
                  cardMode={item.mode}
                  compact={compact}
                  readOnlySurface={readOnlySurface}
                  sizeMode={stageSizeMode}
                  stageSlotCount={stageSlotCount}
                  dropSlotPreview={dropSlotPreview}
                  onUpdateTitle={(title) => updateLane(lane.id, (currentLane) => ({ ...currentLane, title }))}
                  onToggleCollapse={() => updateLane(lane.id, (currentLane) => ({ ...currentLane, collapsed: !currentLane.collapsed }))}
                  onDelete={() => deleteLane(lane)}
                  onCopy={item.mode === 'run' ? () => updateItem((current) => ({ ...current, lanes: [...current.lanes, cloneLane(lane)] } as ProcessV2CardData)) : undefined}
                  variableOptions={templateVariableOptions}
                  onInsertVariable={item.mode === 'template'
                    ? (token) => updateLane(lane.id, (currentLane) => ({
                        ...currentLane,
                        title: appendProcessTemplateToken(currentLane.title, token),
                      }))
                    : undefined}
                  onInsertStageBefore={(stageId) => insertStageBefore(lane.id, stageId)}
                  onInsertStageAfter={(stageId) => insertStageAfter(lane.id, stageId)}
                  onInsertStageAtSlot={(slot) => insertStageAtSlot(lane.id, slot)}
                  onInsertStageAbove={(stageId) => insertConnectedStageInLane(lane.id, stageId, 'above')}
                  onInsertStageBelow={(stageId) => insertConnectedStageInLane(lane.id, stageId, 'below')}
                  onAutoAssignStage={item.mode === 'run' && onAutoAssignStage ? (stage, laneTitle) => onAutoAssignStage(stage, laneTitle, item) : undefined}
                  connectorMode={connectorMode}
                  selectedConnectorId={selectedConnectorId}
                  connectedConnectorIds={visibleConnectedConnectorIds}
                  highlightedStageIds={highlightedStageIdSet}
                  onConnectorClick={handleConnectorClick}
                  onStageDragStart={handleStageDragStart}
                  onStageDragEnd={handleStageDragEnd}
                  onDragEnterSlot={handleDragEnterSlot}
                  onDropStageOnSlot={(event, targetSlot) => handleStageDropOnSlot(event, lane.id, targetSlot)}
                  onDeleteEmptySlot={handleDeleteEmptySlot}
                onLaneDragStart={handleLaneDragStart}
                onLaneDragEnd={handleLaneDragEnd}
                onStageTouchDragStart={handleStageTouchDragStart}
                onStageTouchDragMove={handleStageTouchDragMove}
                onStageTouchDragEnd={handleStageTouchDragEnd}
                onOpenStageDetails={(stage, laneTitle) => {
                  const stagePromise = Promise.resolve(onOpenStageDetails?.(stage, laneTitle, item));
                  if (item.mode !== 'template') {
                    setActiveStageModal({ stage, laneTitle });
                  }
                  void stagePromise
                    .then((result) => {
                      if (result === true) {
                        setActiveStageModal((current) => current?.stage?.id === stage.id ? null : current);
                        return;
                      }
                      if (result && typeof result === 'object' && 'id' in result) {
                        const resolvedStage = result as ProcessV2Stage;
                        setActiveStageModal((current) => (
                          current && current.stage.id === stage.id
                            ? { ...current, stage: resolvedStage }
                            : current
                        ));
                      }
                    })
                    .catch(() => {
                      // خطای تکمیل context نباید کاربر را از بازکردن فعالیت محروم کند.
                      if (item.mode !== 'template') {
                        setActiveStageModal((current) => current || { stage, laneTitle });
                      }
                    });
                }}
                onCopyStage={(stageId) => updateLane(lane.id, (currentLane) => {
                    const stage = currentLane.stages.find((candidate) => candidate.id === stageId);
                    return stage ? { ...currentLane, stages: [...currentLane.stages, cloneStage(stage)] } : currentLane;
                  })}
                  onDeleteStage={(stageId) => deleteStage(lane, stageId)}
                />
                {!readOnlySurface && laneIndex === item.lanes.length - 1 ? (
                  <LaneDropMarker
                    laneId={lane.id}
                    edge="after"
                    active={dropLanePreview?.laneId === lane.id && dropLanePreview.edge === 'after'}
                    visible={!readOnlySurface && Boolean(draggingLaneId && draggingLaneId !== lane.id)}
                    onDragEnter={handleDragEnterLane}
                    onDrop={handleLaneDrop}
                  />
                ) : null}
              </React.Fragment>
                ))}
              </div>
            </div>
          </div>
          {addTools}
        </>
      ) : null}
      <ProcessTaskModalV2
        open={item.mode !== 'template' && Boolean(activeStageModal)}
        process={item}
        stage={activeStageModal?.stage || null}
        laneTitle={activeStageModal?.laneTitle || null}
        templates={templates}
        onClose={() => setActiveStageModal(null)}
        onStageStatusChange={patchStageStatus}
        onCreateDraftActivity={
          activeStageModal?.stage?.kind === 'draft' && onAutoAssignStage
            ? (overrides) => onAutoAssignStage(activeStageModal.stage, activeStageModal.laneTitle, item, overrides)
            : undefined
        }
        onSaveDraftActivity={
          activeStageModal?.stage?.kind === 'draft' && onSaveDraftStage
            ? (overrides) => onSaveDraftStage(activeStageModal.stage, activeStageModal.laneTitle, item, overrides)
          : undefined
        }
      />
      {touchStageDrag ? (
        <div
          className="pointer-events-none fixed left-0 top-0 z-[32010]"
          style={{
            transform: `translate(${touchStageDrag.pointerX + 12}px, ${touchStageDrag.pointerY - 18}px)`,
          }}
        >
          <div className="max-w-[220px] rounded-full border border-[rgba(var(--brand-500-rgb),0.32)] bg-white/95 px-3 py-1 text-[11px] font-bold text-slate-700 shadow-lg backdrop-blur dark:border-[rgba(var(--brand-300-rgb),0.26)] dark:bg-slate-950/90 dark:text-slate-100">
            جابجایی: {touchStageDrag.stageTitle}
          </div>
        </div>
      ) : null}
    </article>
  );
};

export default memo(ProcessCardsV2);
