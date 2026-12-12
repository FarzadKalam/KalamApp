import { isDuplicateHrEmployeeField } from '../../utils/hrEmployeeFields';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Skeleton, Tabs } from 'antd';
import EditableTable from '../EditableTable';
import { FieldType } from '../../types';
import ProductStockMovementsPanel from '../products/ProductStockMovementsPanel';
import ShelfInventoryPanel from '../shelves/ShelfInventoryPanel';
import ShelfStockMovementsPanel from '../shelves/ShelfStockMovementsPanel';
import { shouldHideManagedAssigneeField } from '../../utils/assigneeSupport';
import { isTaskLegacySourceField } from '../../utils/taskMeta';
import { shouldRenderInGeneralModuleUi } from '../../utils/moduleFieldVisibility';
import { supabase } from '../../supabaseClient';
import { fetchPayrollSlipServerSummary } from '../../utils/payrollSlipSummary';
import { useProductSalesSummary, type ProductSalesSummary } from '../../hooks/useProductSalesSummary';
import { formatPersianNumberWithGrouping, formatPersianPrice } from '../../utils/persianNumberFormatter';

const ProductSiteContentPanel = React.lazy(() => import('../products/ProductSiteContentPanel'));
const productSalesFields = ['invoice_count', 'total_sold_quantity', 'total_sold_amount'] as const;

interface FieldGroupsTabsProps {
  fieldGroups: any[];
  moduleConfig: any;
  data: any;
  moduleId: string;
  recordId: string;
  relationOptions: Record<string, any[]>;
  dynamicOptions: Record<string, any[]>;
  renderSmartField: (field: any) => React.ReactNode;
  checkVisibility: (logic: any) => boolean;
  isFieldVisible?: (field: any) => boolean;
  canViewField?: (fieldKey: string) => boolean;
  canEditField?: (fieldKey: string, value?: unknown) => boolean;
  canEditModule?: boolean;
  onDataUpdate?: (patch: Record<string, any>) => void;
  stockMovementQuickAddSignal?: number;
  extraBlockContent?: Record<string, React.ReactNode>;
  statusFieldKey?: string | null;
}

const FieldGroupsTabs: React.FC<FieldGroupsTabsProps> = ({
  fieldGroups,
  moduleConfig,
  data,
  moduleId,
  recordId,
  relationOptions,
  dynamicOptions,
  renderSmartField,
  checkVisibility,
  isFieldVisible,
  canViewField,
  canEditField,
  canEditModule = true,
  onDataUpdate,
  stockMovementQuickAddSignal = 0,
  extraBlockContent,
  statusFieldKey = null,
}) => {
  const handleStockUpdated = useCallback((stock: number) => {
    onDataUpdate?.({ stock });
  }, [onDataUpdate]);
  const handleTableSaveSuccess = useCallback((blockId: string, rows: any[]) => {
    onDataUpdate?.({ [blockId]: rows });
    if (moduleId !== 'payroll_slips' || !['lines', 'payments'].includes(blockId) || !recordId) return;
    void fetchPayrollSlipServerSummary(supabase, recordId)
      .then((summary) => onDataUpdate?.(summary))
      .catch((error) => console.warn('Payroll summary refresh failed:', error));
  }, [moduleId, onDataUpdate, recordId]);
  const processStageFieldKeys = new Set([
    'execution_process_draft',
    'marketing_process_draft',
    'template_stages_preview',
    'run_stages_preview',
  ]);
  const processTemplateFieldKeys = new Set(['process_template_id']);
  const hasProductSiteContent = moduleId === 'products' && Boolean(recordId && data?.org_id);
  const visibleFieldGroups = useMemo(() => (
    (fieldGroups || [])
      .filter((block: any) => (canViewField ? canViewField(String(block.id)) !== false : true))
      .filter((block: any) => {
        const hasVisibleField = (moduleConfig.fields || [])
          .filter((f: any) => String(f?.blockId || '') === String(block.id))
          .filter((f: any) => f.type !== FieldType.PROGRESS_STAGES)
          .filter((f: any) => !processStageFieldKeys.has(String(f?.key || '')))
          .filter((f: any) => !statusFieldKey || f.key !== statusFieldKey)
          .filter((f: any) => {
            if (!processTemplateFieldKeys.has(String(f?.key || ''))) return true;
            const hasProcessBarsInSameBlock = (moduleConfig?.fields || []).some((candidate: any) => (
              String(candidate?.blockId || '') === String(block.id)
              && (
                candidate?.type === FieldType.PROGRESS_STAGES
                || processStageFieldKeys.has(String(candidate?.key || ''))
              )
            ));
            return !hasProcessBarsInSameBlock;
          })
          .filter((f: any) => (canViewField ? canViewField(f.key) !== false : true))
          .filter((f: any) => shouldRenderInGeneralModuleUi(f))
          .filter((f: any) => !shouldHideManagedAssigneeField(moduleId, f.key))
          .filter((f: { key: string }) => !isDuplicateHrEmployeeField(moduleId, f.key))
          .filter((f: any) => !(moduleId === 'tasks' && isTaskLegacySourceField(f.key)))
          .some((f: any) => (isFieldVisible ? isFieldVisible(f) : (!f.logic || checkVisibility(f.logic))));

        const hasBlockTable =
          !!block.tableColumns
          || (moduleId === 'products' && block.id === 'product_inventory')
          || (moduleId === 'shelves' && block.id === 'shelf_inventory');
        const hasExtraBlockContent = Boolean(extraBlockContent?.[String(block.id)])
          || (block.id === 'product_site_content' && hasProductSiteContent);
        return hasVisibleField || hasBlockTable || hasExtraBlockContent;
      })
  ), [canViewField, checkVisibility, extraBlockContent, fieldGroups, moduleConfig?.fields, moduleId, processStageFieldKeys, processTemplateFieldKeys, hasProductSiteContent, statusFieldKey]);
  const firstVisibleBlockId = String(visibleFieldGroups[0]?.id || '');
  const [activeBlockId, setActiveBlockId] = useState<string>(firstVisibleBlockId);
  const salesSummary = useProductSalesSummary(String(data?.org_id || ''), recordId,
    moduleId === 'products' && activeBlockId === 'sales_info');

  useEffect(() => {
    if (!firstVisibleBlockId) return;
    const activeStillVisible = visibleFieldGroups.some((block: any) => String(block.id) === activeBlockId);
    if (!activeBlockId || !activeStillVisible) {
      setActiveBlockId(firstVisibleBlockId);
    }
  }, [activeBlockId, visibleFieldGroups]);

  useEffect(() => {
    if (!stockMovementQuickAddSignal || moduleId !== 'products') return;
    const inventoryBlockVisible = visibleFieldGroups.some((block: any) => String(block.id) === 'product_inventory');
    if (inventoryBlockVisible) {
      setActiveBlockId('product_inventory');
    }
  }, [moduleId, stockMovementQuickAddSignal, visibleFieldGroups]);

  if (visibleFieldGroups.length === 0) return null;

  const renderBlockContent = (block: any) => (
    <div className="p-6 md:p-4 sm:p-3">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-6 md:gap-4">
        {moduleConfig.fields
          .filter((f: any) => f.blockId === block.id)
          .filter((f: any) => f.type !== FieldType.PROGRESS_STAGES)
          .filter((f: any) => !processStageFieldKeys.has(String(f?.key || '')))
          .filter((f: any) => !statusFieldKey || f.key !== statusFieldKey)
          .filter((f: any) => {
            if (!processTemplateFieldKeys.has(String(f?.key || ''))) return true;
            const hasProcessBarsInSameBlock = (moduleConfig?.fields || []).some((candidate: any) => (
              String(candidate?.blockId || '') === String(block.id)
              && (
                candidate?.type === FieldType.PROGRESS_STAGES
                || processStageFieldKeys.has(String(candidate?.key || ''))
              )
            ));
            return !hasProcessBarsInSameBlock;
          })
          .filter((f: any) => (canViewField ? canViewField(f.key) !== false : true))
          .filter((f: any) => shouldRenderInGeneralModuleUi(f))
          .filter((f: any) => !shouldHideManagedAssigneeField(moduleId, f.key))
          .filter((f: { key: string }) => !isDuplicateHrEmployeeField(moduleId, f.key))
          .filter((f: any) => !(moduleId === 'tasks' && isTaskLegacySourceField(f.key)))
          .map((f: any) => (isFieldVisible ? isFieldVisible(f) : (!f.logic || checkVisibility(f.logic))) && (
            <div
              key={f.key}
              className={f.type === FieldType.SUPER_LONG_TEXT ? 'flex flex-col gap-1 md:col-span-2 lg:col-span-3' : 'flex flex-col gap-1'}
            >
              <span className="text-xs text-gray-400">{f.labels.fa}</span>
              {moduleId === 'products' && block.id === 'sales_info' && productSalesFields.includes(f.key)
                ? <span className="py-1 text-sm">
                    {salesSummary.data
                      ? f.key === 'total_sold_amount'
                        ? formatPersianPrice(salesSummary.data.total_sold_amount)
                        : formatPersianNumberWithGrouping(salesSummary.data[f.key as keyof ProductSalesSummary], 3)
                      : salesSummary.isFetching ? 'در حال دریافت…' : '—'}
                  </span>
                : renderSmartField(f)}
            </div>
          ))}
      </div>
      {block.tableColumns && (
        <div className="mt-6">
          {(moduleId === 'shelves' && block.id === 'shelf_inventory') ? (
            <ShelfInventoryPanel
              block={block}
              recordId={recordId}
              relationOptions={relationOptions}
              dynamicOptions={dynamicOptions}
            />
          ) : (
            <EditableTable
              block={block}
              initialData={data?.[block.id] || []}
              mode="db"
              moduleId={moduleId}
              recordId={recordId}
              parentValues={data}
              invoiceGlobalDiscountType={data?.global_discount_type ?? null}
              invoiceGlobalDiscountValue={data?.global_discount_value ?? null}
              relationOptions={relationOptions}
              dynamicOptions={dynamicOptions}
              canEditModule={canEditModule && (!canEditField || canEditField(String(block.id)))}
              canEditField={canEditField ? (key, value) => canEditField(`${block.id}.${key}`, value) && canEditField(key, value) : undefined}
              canViewField={(fieldKey) =>
                (canViewField ? canViewField(`${block.id}.${fieldKey}`) !== false : true) &&
                (canViewField ? canViewField(fieldKey) !== false : true)
              }
              onSaveSuccess={(rows) => handleTableSaveSuccess(String(block.id), rows)}
              readOnly={moduleId === 'products' && block.id === 'product_inventory'}
            />
          )}
        </div>
      )}
      {moduleId === 'products' && block.id === 'product_inventory' && (() => {
        const stockMovementsBlock = moduleConfig?.blocks?.find((b: any) => b.id === 'product_stock_movements');
        if (!stockMovementsBlock) return null;
        if (stockMovementsBlock.visibleIf && !checkVisibility(stockMovementsBlock.visibleIf)) return null;
        if (canViewField && canViewField('product_stock_movements') === false) return null;
        return (
          <div className="mt-6">
            <ProductStockMovementsPanel
              block={stockMovementsBlock}
              recordId={recordId}
              relationOptions={relationOptions}
              dynamicOptions={dynamicOptions}
              canEditModule={canEditModule}
              onProductStockUpdated={handleStockUpdated}
              openQuickAddSignal={stockMovementQuickAddSignal}
            />
          </div>
        );
      })()}
      {(moduleId === 'shelves' && block.id === 'shelf_inventory') && (() => {
        const stockMovementsBlock = moduleConfig?.blocks?.find((b: any) =>
          b.id === 'shelf_stock_movements'
        );
        if (!stockMovementsBlock) return null;
        if (stockMovementsBlock.visibleIf && !checkVisibility(stockMovementsBlock.visibleIf)) return null;
        if (canViewField && canViewField(String(stockMovementsBlock.id)) === false) return null;
        return (
          <div className="mt-6">
            <ShelfStockMovementsPanel
              block={stockMovementsBlock}
              recordId={recordId}
              relationOptions={relationOptions}
              dynamicOptions={dynamicOptions}
              canEditModule={canEditModule}
              openQuickAddSignal={stockMovementQuickAddSignal}
            />
          </div>
        );
      })()}
      {extraBlockContent?.[String(block.id)] ? (
        <div className="mt-6">
          {extraBlockContent[String(block.id)]}
        </div>
      ) : null}
    </div>
  );

  if (moduleId === 'shelves') {
    return (
      <div className="field-groups-tabs bg-white dark:bg-[#1a1a1a] p-1 md:p-1 sm:p-0 rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 mb-6">
        {visibleFieldGroups.map((block, index) => (
          <div key={block.id} className={index > 0 ? 'border-t border-gray-100 dark:border-gray-800' : ''}>
            {renderBlockContent(block)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="field-groups-tabs bg-white dark:bg-[#1a1a1a] p-1 md:p-1 sm:p-0 rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 mb-6">
      <Tabs
        activeKey={activeBlockId}
        onChange={setActiveBlockId}
        tabBarStyle={{ padding: '0 24px', marginBottom: 0 }}
        items={visibleFieldGroups.map(block => ({
          key: block.id,
          label: <span className="flex items-center gap-2 py-3">{block.titles.fa}</span>,
          children: block.id === 'product_site_content' && hasProductSiteContent ? (
            <React.Suspense fallback={<Skeleton active paragraph={{ rows: 4 }} />}>
              <ProductSiteContentPanel key={`${data.org_id}:${recordId}`} title={block.titles.fa} product={{ ...data, id: recordId }}
                canEdit={canEditModule && canEditField?.('product_site_content') !== false} />
            </React.Suspense>
          ) : renderBlockContent(block),
        }))}
      />
    </div>
  );
};

export default FieldGroupsTabs;
