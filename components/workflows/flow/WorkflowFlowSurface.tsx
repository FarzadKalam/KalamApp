import React, { useEffect, useMemo } from 'react';
import { Button, Drawer, Grid, Tag, Tooltip } from 'antd';
import {
  CheckOutlined,
  LayoutOutlined,
  PlusOutlined,
  RedoOutlined,
  UndoOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { countWorkflowValidationIssuesDeep } from '../../../utils/workflowGraphModel';
import { toPersianNumber } from '../../../utils/persianNumberFormatter';
import WorkflowFlowCanvas from './WorkflowFlowCanvas';
import { FlowCallbacks, FlowDocument, FlowSelection } from './flowTypes';

type WorkflowFlowSurfaceProps = FlowCallbacks & {
  document: FlowDocument;
  selection: FlowSelection | null;
  readOnly?: boolean;
  inspectorTitle: (selection: FlowSelection) => string;
  renderInspector: (selection: FlowSelection) => React.ReactNode;
  alwaysMountedInspector?: React.ReactNode;
};

const WorkflowFlowSurface: React.FC<WorkflowFlowSurfaceProps> = ({
  document: flowDocument,
  selection,
  readOnly,
  inspectorTitle,
  renderInspector,
  alwaysMountedInspector,
  onSelect,
  onAddAction,
  onOpenPalette,
  onDropNewAction,
  onConnectNodes,
  onMoveAction,
  onDeleteAction,
  onDuplicateAction,
  onToggleDisableAction,
  onUpdateNodePosition,
  onResetLayout,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}) => {
  const screens = Grid.useBreakpoint();
  const isDesktop = Boolean(screens.md);
  const isTriggerSelection = selection?.kind === 'trigger';
  const header = flowDocument.header;

  const issueCount = useMemo(
    () => countWorkflowValidationIssuesDeep(flowDocument.actions || []),
    [flowDocument.actions],
  );

  // Keyboard shortcuts for Undo / Redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      const tag = String(target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (onUndo && canUndo) {
          event.preventDefault();
          onUndo();
        }
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        if (onRedo && canRedo) {
          event.preventDefault();
          onRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canRedo, canUndo, onRedo, onUndo]);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[rgba(var(--brand-50-rgb),0.32)] dark:bg-[#141414]">
      {/* Header Context Bar */}
      <div
        dir="rtl"
        className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 bg-white/95 px-3 py-2 backdrop-blur-md dark:border-gray-800 dark:bg-[#1b1b1b]/95"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
              flowDocument.isActive ? 'bg-emerald-500' : 'bg-gray-400'
            }`}
          />
          <span className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">
            {header?.title || 'گردش کار'}
          </span>
          {header?.moduleLabel ? (
            <Tag color="blue" className="!m-0 !rounded-full !text-[11px]">
              ماژول: {header.moduleLabel}
            </Tag>
          ) : null}
          {header?.primaryModuleLabel ? (
            <Tag color="purple" className="!m-0 !rounded-full !text-[11px]">
              ماژول اصلی: {header.primaryModuleLabel}
            </Tag>
          ) : null}
          {header?.targetModuleLabels && header.targetModuleLabels.length > 0 ? (
            <Tag color="cyan" className="!m-0 !rounded-full !text-[11px]">
              ماژول‌های هدف: {header.targetModuleLabels.join('، ')}
            </Tag>
          ) : null}
          {flowDocument.executionModeLabel ? (
            <Tag className="!m-0 !rounded-full !text-[11px]">
              {flowDocument.executionModeLabel}
            </Tag>
          ) : null}
          {issueCount > 0 ? (
            <Tag icon={<WarningOutlined />} color="error" className="!m-0 !rounded-full !text-[11px]">
              {toPersianNumber(issueCount)} مورد نیازمند تکمیل
            </Tag>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {!readOnly && onOpenPalette ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<PlusOutlined />}
              onClick={onOpenPalette}
            >
              افزودن نود
            </Button>
          ) : null}
          {onUndo ? (
            <Tooltip title="بازگردانی (Ctrl+Z)">
              <Button size="small" icon={<UndoOutlined />} disabled={!canUndo} onClick={onUndo} />
            </Tooltip>
          ) : null}
          {onRedo ? (
            <Tooltip title="ازنو (Ctrl+Shift+Z)">
              <Button size="small" icon={<RedoOutlined />} disabled={!canRedo} onClick={onRedo} />
            </Tooltip>
          ) : null}
          {onResetLayout ? (
            <Tooltip title="مرتب‌سازی خودکار چیدمان">
              <Button size="small" icon={<LayoutOutlined />} onClick={onResetLayout}>
                مرتب‌سازی
              </Button>
            </Tooltip>
          ) : null}
        </div>
      </div>

      {/* Canvas */}
      <div className="relative min-h-0 flex-1">
        <WorkflowFlowCanvas
          document={flowDocument}
          selection={selection}
          readOnly={readOnly}
          onSelect={onSelect}
          onAddAction={onAddAction}
          onDropNewAction={onDropNewAction}
          onConnectNodes={onConnectNodes}
          onMoveAction={onMoveAction}
          onDeleteAction={onDeleteAction}
          onDuplicateAction={onDuplicateAction}
          onToggleDisableAction={onToggleDisableAction}
          onUpdateNodePosition={onUpdateNodePosition}
        />

        <Drawer
          open={!!selection}
          onClose={() => onSelect(null)}
          title={selection ? inspectorTitle(selection) : ''}
          placement={isDesktop ? 'left' : 'bottom'}
          width={isDesktop ? 560 : undefined}
          height={!isDesktop ? '78vh' : undefined}
          mask={!isDesktop}
          forceRender
          getContainer={false}
          destroyOnHidden={false}
          footer={
            <div className="flex items-center justify-between gap-2" dir="rtl">
              <span className="text-[11px] text-gray-500">
                تغییرات این نود موقتاً در پیش‌نویس اعمال می‌شوند؛ برای ذخیرهٔ نهایی، دکمهٔ پایین پنجره را بزنید.
              </span>
              <Button
                type="primary"
                size="small"
                icon={<CheckOutlined />}
                onClick={() => onSelect(null)}
              >
                تأیید و بستن پنل نود
              </Button>
            </div>
          }
          styles={{
            body: { paddingBottom: 24 },
            content: {
              boxShadow: isDesktop
                ? '8px 0 24px rgba(0,0,0,0.12)'
                : '0 -12px 32px rgba(0,0,0,0.2)',
              borderRadius: isDesktop ? 0 : '18px 18px 0 0',
            },
          }}
        >
          {alwaysMountedInspector ? (
            <div style={{ display: isTriggerSelection ? 'block' : 'none' }}>{alwaysMountedInspector}</div>
          ) : null}
          {selection && !(isTriggerSelection && alwaysMountedInspector)
            ? renderInspector(selection)
            : null}
        </Drawer>
      </div>
    </div>
  );
};

export default WorkflowFlowSurface;
