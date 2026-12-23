import React from 'react';
import { Button, Empty, Skeleton, Tooltip } from 'antd';
import { AppstoreOutlined, DownOutlined, UnorderedListOutlined, UpOutlined } from '@ant-design/icons';
import { MODULES } from '../../moduleRegistry';
import { FieldType } from '../../types';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import { fetchRecordLockMap, mergeRecordLockIntoRecord, type RecordLockState } from '../../utils/recordLockRuntime';
import { fetchRecordApprovalMap, mergeRecordApprovalIntoRecord, type RecordApprovalState } from '../../utils/recordApprovalRuntime';
import RenderCardItem from '../moduleList/RenderCardItem';
import ResponsibilityListRow from './ResponsibilityListRow';

type CreatedSortDirection = 'desc' | 'asc';

type ResponsibilityView = { key: string; label: string };

const getModuleCardFields = (moduleConfig: any) => {
  const fields = moduleConfig?.fields || [];
  return {
    imageField: fields.find((field: any) => field?.type === FieldType.IMAGE)?.key,
    tagsField: fields.find((field: any) => field?.type === FieldType.TAGS || field?.key === 'tags')?.key,
    statusField: fields.find((field: any) => field?.type === FieldType.STATUS || field?.key === 'status')?.key,
    categoryField: fields.find((field: any) => ['category', 'task_type'].includes(String(field?.key || '')))?.key,
  };
};

type ResponsibilitiesPanelProps = {
  mode: 'list' | 'grid';
  onModeChange: (mode: 'list' | 'grid') => void;
  filteredResponsibilities: any[];
  visibleCount: number;
  onShowMore: () => void;
  onShowLess: () => void;
  loadingResponsibilities: boolean;
  responsibilityViewKey: string;
  setResponsibilityViewKey: (key: string) => void;
  responsibilitySortDirection: CreatedSortDirection;
  setResponsibilitySortDirection: React.Dispatch<React.SetStateAction<CreatedSortDirection>>;
  responsibilityViews: ResponsibilityView[];
  directoryUsers: any[];
  directoryRoles: any[];
  openPreviewRecord: (moduleId: string, recordId: string, label?: string) => void;
  recordTitleMap: Record<string, string>;
  formatRecordLabel: (row: any, moduleId?: string | null) => string;
  roleNameMap: Record<string, string>;
  assigneeNameMap: Record<string, string>;
  createdByNameMap: Record<string, string>;
  handleClose: () => void;
  maxItems: number;
  canLockModuleRecord?: (moduleId: string) => boolean;
  canUnlockModuleRecord?: (moduleId: string) => boolean;
};

const ResponsibilitiesPanel: React.FC<ResponsibilitiesPanelProps> = ({
  mode,
  onModeChange,
  filteredResponsibilities,
  visibleCount,
  onShowMore,
  onShowLess,
  loadingResponsibilities,
  responsibilityViewKey,
  setResponsibilityViewKey,
  responsibilitySortDirection,
  setResponsibilitySortDirection,
  responsibilityViews,
  directoryUsers,
  directoryRoles,
  openPreviewRecord,
  recordTitleMap,
  formatRecordLabel,
  handleClose,
  maxItems,
  canLockModuleRecord,
  canUnlockModuleRecord,
}) => {
  const [recordLockMapByKey, setRecordLockMapByKey] = React.useState<Map<string, RecordLockState>>(() => new Map());
  const [recordApprovalMapByKey, setRecordApprovalMapByKey] = React.useState<Map<string, RecordApprovalState>>(() => new Map());
  const responsibilityIdsSignature = React.useMemo(
    () => filteredResponsibilities
      .map((item: any) => `${String(item?.module_id || '').trim()}:${String(item?.id || '').trim()}`)
      .filter((key) => !key.endsWith(':') && !key.startsWith(':'))
      .join('|'),
    [filteredResponsibilities]
  );
  React.useEffect(() => {
    const entriesByModule = new Map<string, string[]>();
    responsibilityIdsSignature.split('|').forEach((entry) => {
      const [moduleId, recordId] = String(entry || '').split(':').map((part) => part.trim());
      if (!moduleId || !recordId) return;
      const current = entriesByModule.get(moduleId) || [];
      current.push(recordId);
      entriesByModule.set(moduleId, current);
    });
    if (entriesByModule.size === 0) {
      setRecordLockMapByKey(new Map());
      setRecordApprovalMapByKey(new Map());
      return;
    }
    let cancelled = false;
    Promise.all(
      Array.from(entriesByModule.entries()).map(async ([moduleId, recordIds]) => {
        const [lockMap, approvalMap] = await Promise.all([
          fetchRecordLockMap(moduleId, recordIds),
          fetchRecordApprovalMap(moduleId, recordIds),
        ]);
        return { moduleId, lockMap, approvalMap };
      })
    )
      .then((results) => {
        if (cancelled) return;
        const nextLocks = new Map<string, RecordLockState>();
        const nextApprovals = new Map<string, RecordApprovalState>();
        results.forEach(({ moduleId, lockMap, approvalMap }) => {
          lockMap.forEach((lockState, recordId) => {
            nextLocks.set(`${moduleId}:${recordId}`, lockState);
          });
          approvalMap.forEach((approvalState, recordId) => {
            nextApprovals.set(`${moduleId}:${recordId}`, approvalState);
          });
        });
        setRecordLockMapByKey(nextLocks);
        setRecordApprovalMapByKey(nextApprovals);
      })
      .catch(() => {
        if (!cancelled) {
          setRecordLockMapByKey(new Map());
          setRecordApprovalMapByKey(new Map());
        }
      });
    return () => {
      cancelled = true;
    };
  }, [responsibilityIdsSignature]);

  const lockedResponsibilities = React.useMemo(
    () => filteredResponsibilities.map((item: any) => {
      const key = `${String(item?.module_id || '').trim()}:${String(item?.id || '').trim()}`;
      const lockState = recordLockMapByKey.get(key);
      const approvalState = recordApprovalMapByKey.get(key);
      const withLock = lockState ? mergeRecordLockIntoRecord(item, lockState) : item;
      return approvalState ? mergeRecordApprovalIntoRecord(withLock, approvalState) : withLock;
    }),
    [filteredResponsibilities, recordApprovalMapByKey, recordLockMapByKey]
  );

  const data = lockedResponsibilities.slice(0, visibleCount);
  const remainingCount = Math.max(0, lockedResponsibilities.length - data.length);
  const canShowLess = visibleCount > maxItems;

  const renderCreatedAtSortControls = () => (
    <div className="flex items-center gap-0.5 rounded-lg border border-gray-200 bg-gray-50 px-1 py-0.5 dark:border-gray-700 dark:bg-white/5">
      <Button
        type="text"
        size="small"
        icon={<DownOutlined />}
        className={responsibilitySortDirection === 'desc' ? '!text-[rgb(var(--brand-700-rgb))]' : '!text-gray-400'}
        onClick={() => setResponsibilitySortDirection('desc')}
      />
      <Button
        type="text"
        size="small"
        icon={<UpOutlined />}
        className={responsibilitySortDirection === 'asc' ? '!text-[rgb(var(--brand-700-rgb))]' : '!text-gray-400'}
        onClick={() => setResponsibilitySortDirection('asc')}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <div className="grid h-10 grid-cols-[auto,minmax(0,1fr),auto] items-center gap-2 overflow-hidden rounded-xl border border-gray-200/80 bg-white/88 p-1 shadow-sm dark:border-white/10 dark:bg-[rgba(var(--app-dark-surface-rgb),0.88)]">
        {renderCreatedAtSortControls()}
        <div className="flex items-center gap-1 overflow-x-auto flex-1 no-scrollbar px-1">
          {responsibilityViews.map((view) => (
            <div
              key={view.key}
              onClick={() => {
                setResponsibilityViewKey(view.key);
              }}
              className={`group px-3 py-1 rounded-lg text-xs cursor-pointer whitespace-nowrap transition-all flex items-center gap-2 select-none border ${
                responsibilityViewKey === view.key
                  ? 'bg-leather-600 text-white border-leather-600 shadow-sm font-bold'
                  : 'bg-transparent border-transparent hover:bg-gray-100/80 dark:hover:bg-white/10 text-gray-600 dark:text-gray-300'
              }`}
            >
              {view.label}
            </div>
          ))}
        </div>
        <div className="flex shrink-0 items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-white/5" role="group" aria-label="حالت نمایش مسئولیت‌ها">
          <Tooltip title="نمایش شبکه‌ای">
            <Button
              type="text"
              size="small"
              icon={<AppstoreOutlined />}
              className={mode === 'grid' ? '!bg-white !text-[rgb(var(--brand-700-rgb))] !shadow-sm dark:!bg-white/15' : '!text-gray-400'}
              aria-label="نمایش شبکه‌ای"
              aria-pressed={mode === 'grid'}
              onClick={() => onModeChange('grid')}
            />
          </Tooltip>
          <Tooltip title="نمایش فهرستی">
            <Button
              type="text"
              size="small"
              icon={<UnorderedListOutlined />}
              className={mode === 'list' ? '!bg-white !text-[rgb(var(--brand-700-rgb))] !shadow-sm dark:!bg-white/15' : '!text-gray-400'}
              aria-label="نمایش فهرستی"
              aria-pressed={mode === 'list'}
              onClick={() => onModeChange('list')}
            />
          </Tooltip>
        </div>
      </div>

      {loadingResponsibilities ? (
        <div className="space-y-2">
          <Skeleton active paragraph={{ rows: 3 }} />
          <Skeleton active paragraph={{ rows: 3 }} />
        </div>
      ) : data.length === 0 ? (
        <Empty description="مسئولیتی یافت نشد" />
      ) : mode === 'grid' ? (
        <div className="flex-1 overflow-y-auto min-h-0">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {data.map((item: any) => {
              const moduleConfig = MODULES[item.module_id];
              if (!moduleConfig) return null;
              const { imageField, tagsField, statusField, categoryField } = getModuleCardFields(moduleConfig);
              return (
                <RenderCardItem
                  key={`${item.module_id}:${item.id}`}
                  item={{
                    ...item,
                    name: recordTitleMap[`${item.module_id}:${item.id}`] || item.name,
                  }}
                  moduleId={item.module_id}
                  moduleConfig={moduleConfig}
                  imageField={imageField}
                  tagsField={tagsField}
                  statusField={statusField}
                  categoryField={categoryField}
                  allUsers={directoryUsers}
                  allRoles={directoryRoles}
                  selectedRowKeys={[]}
                  setSelectedRowKeys={() => undefined}
                  navigate={(path) => {
                    const [, moduleId, recordId] = String(path || '').split('/');
                    if (!moduleId || !recordId) return;
                    openPreviewRecord(
                      moduleId,
                      recordId,
                      recordTitleMap[`${moduleId}:${recordId}`] || formatRecordLabel({ ...item, id: recordId, module_id: moduleId }, moduleId)
                    );
                  }}
                  canViewField={() => true}
                  hideSelection
                  moduleBadgeLabel={moduleConfig.titles?.fa || item.module_title || item.module_id}
                  canLockRecord={canLockModuleRecord?.(item.module_id) || false}
                  canUnlockRecord={canUnlockModuleRecord?.(item.module_id) || false}
                />
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto min-h-0">
          <div className="grid grid-cols-1 gap-2.5">
            {data.map((item: any) => {
              const moduleConfig = MODULES[item.module_id];
              if (!moduleConfig) return null;
              const { imageField, tagsField, statusField, categoryField } = getModuleCardFields(moduleConfig);
              const moduleBadgeLabel = moduleConfig.titles?.fa || item.module_title || item.module_id;
              return (
                <ResponsibilityListRow
                  key={`${item.module_id}:${item.id}`}
                  item={{
                    ...item,
                    name: recordTitleMap[`${item.module_id}:${item.id}`] || item.name,
                  }}
                  moduleId={item.module_id}
                  moduleConfig={moduleConfig}
                  imageField={imageField}
                  tagsField={tagsField}
                  statusField={statusField}
                  categoryField={categoryField}
                  allUsers={directoryUsers}
                  allRoles={directoryRoles}
                  moduleBadgeLabel={moduleBadgeLabel}
                  onOpen={(moduleId, recordId, label) => {
                    if (!moduleId || !recordId) return;
                    openPreviewRecord(
                      moduleId,
                      recordId,
                      label || recordTitleMap[`${moduleId}:${recordId}`] || formatRecordLabel({ ...item, id: recordId, module_id: moduleId }, moduleId)
                    );
                    handleClose();
                  }}
                  canLockRecord={canLockModuleRecord?.(item.module_id) || false}
                  canUnlockRecord={canUnlockModuleRecord?.(item.module_id) || false}
                />
              );
            })}
          </div>
        </div>
      )}

      {lockedResponsibilities.length > maxItems ? (
        <div className="flex items-center justify-between gap-2">
          {canShowLess ? (
            <Button type="link" onClick={onShowLess}>
              نمایش کمتر
            </Button>
          ) : <span />}
          {remainingCount > 0 ? (
            <Button type="link" onClick={onShowMore}>
              مشاهده موارد بیشتر ({toPersianNumber(String(remainingCount))})
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default React.memo(ResponsibilitiesPanel);
