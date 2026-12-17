import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Carousel, Empty, Switch } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { MODULES } from '../../moduleRegistry';
import { supabase } from '../../supabaseClient';
import { FieldType, type ModuleField } from '../../types';
import { getFieldLabelFa } from '../../utils/fieldLabel';
import SmartFieldRenderer from '../SmartFieldRenderer';
import { resolveAiRecordEditorField, type AiRecordFieldSpec } from '../../utils/aiRecordCreation';
import EditableTable from '../EditableTable';
import { getAiRecordFieldState } from '../../supabase/functions/_shared/ai-record-contract';
import { fetchRelationOptionsForField } from '../../utils/relationOptions';
import { fetchDynamicOptionsMap } from '../../utils/referenceData';
import {
  mergeOptionLists,
  mergeOptionMaps,
  readModuleOptionSnapshot,
  writeModuleOptionSnapshot,
} from '../../utils/moduleOptionSnapshot';
import { isUuidLikeValue } from '../../utils/optionHelpers';

export type AiRecordMutationDraft = {
  record_id?: string | null;
  record_title?: string | null;
  /** هر پیش‌نویس جدا انتخاب می‌شود؛ موارد منتخب یک‌جا تأیید می‌شوند. */
  selected?: boolean;
  original?: Record<string, any>;
  fields: Record<string, any>;
  tables?: Record<string, any[]>;
  editedTableKeys?: string[];
};

type Props = {
  actionType: 'create_record_from_prompt' | 'update_record_from_prompt';
  moduleId: string;
  schema: any;
  records: AiRecordMutationDraft[];
  onChange: (records: AiRecordMutationDraft[]) => void;
  disabled?: boolean;
};

const AiRecordMutationApprovalCard: React.FC<Props> = ({
  actionType,
  moduleId,
  schema,
  records,
  onChange,
  disabled = false,
}) => {
  const carouselRef = useRef<any>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [showOtherFields, setShowOtherFields] = useState<Record<number, boolean>>({});
  const moduleConfig = MODULES[moduleId];
  const [tableRelationOptions, setTableRelationOptions] = useState<Record<string, any[]>>(
    () => readModuleOptionSnapshot(moduleId)?.relationOptions || {},
  );
  const [tableDynamicOptions, setTableDynamicOptions] = useState<Record<string, any[]>>(
    () => readModuleOptionSnapshot(moduleId)?.dynamicOptions || {},
  );
  const attemptedRelationKeysRef = useRef<Set<string>>(new Set());
  const tableSpecs = useMemo(() => (
    (Array.isArray(schema?.tables) ? schema.tables : [])
      .map((table: any) => ({
        ...table,
        key: String(table?.key || '').trim(),
        columns: Array.isArray(table?.columns) ? table.columns : [],
      }))
      .filter((table: any) => table.key && table.columns.length > 0)
  ), [schema]);

  useEffect(() => {
    const cached = readModuleOptionSnapshot(moduleId);
    setTableRelationOptions(cached?.relationOptions || {});
    setTableDynamicOptions(cached?.dynamicOptions || {});
    attemptedRelationKeysRef.current.clear();
  }, [moduleId]);

  useEffect(() => {
    if (!tableSpecs.length) return;
    let cancelled = false;
    const blocks = Array.isArray(moduleConfig?.blocks) ? moduleConfig.blocks : [];

    const loadTableOptions = async () => {
      const relationColumns: Array<{ blockId: string; tableKey: string; col: any }> = [];
      const dynamicCategories = new Set<string>();

      tableSpecs.forEach((table: any) => {
        const block = blocks.find((b: any) => String(b?.id || '') === table.key);
        const cols = Array.isArray(block?.tableColumns) ? block.tableColumns : table.columns;
        (cols || []).forEach((col: any) => {
          if (col?.dynamicOptionsCategory) {
            dynamicCategories.add(String(col.dynamicOptionsCategory).trim());
          }
          const relConfig = col?.type === FieldType.MULTI_RELATION ? col?.multiRelationConfig : col?.relationConfig;
          if ((col?.type === FieldType.RELATION || col?.type === FieldType.MULTI_RELATION) && relConfig) {
            relationColumns.push({ blockId: String(block?.id || table.key), tableKey: table.key, col });
          }
        });
      });

      const nextRelations: Record<string, any[]> = {};
      for (const { blockId, tableKey, col } of relationColumns) {
        const specificKey = `${blockId}_${col.key}`;
        const relationAwareCol = col?.type === FieldType.MULTI_RELATION
          ? { ...col, relationConfig: col?.multiRelationConfig || col?.relationConfig }
          : col;

        const exactIds = new Set<string>();
        records.forEach((record) => {
          const rows = Array.isArray(record?.tables?.[tableKey]) ? record.tables[tableKey] : [];
          rows.forEach((row: any) => {
            const rawVal = row?.[col.key];
            if (Array.isArray(rawVal)) {
              rawVal.forEach((item) => {
                const s = String(item ?? '').trim();
                if (isUuidLikeValue(s)) exactIds.add(s);
              });
            } else {
              const s = String(rawVal ?? '').trim();
              if (isUuidLikeValue(s)) exactIds.add(s);
            }
          });
        });

        const baseAttemptKey = `${specificKey}:__base__`;
        let fetchedBase: any[] = [];
        if (!attemptedRelationKeysRef.current.has(baseAttemptKey)) {
          attemptedRelationKeysRef.current.add(baseAttemptKey);
          fetchedBase = await fetchRelationOptionsForField(supabase, relationAwareCol, {}).catch(() => []);
        }

        const existingKnown = mergeOptionLists(
          tableRelationOptions[specificKey],
          tableRelationOptions[col.key],
          fetchedBase,
        );
        const missingIds = Array.from(exactIds).filter(
          (id) => !existingKnown.some((opt: any) => String(opt?.value ?? opt?.id ?? '').trim() === id)
            && !attemptedRelationKeysRef.current.has(`${specificKey}:${id}`),
        );

        let exactResolved: any[] = [];
        if (missingIds.length > 0) {
          missingIds.forEach((id) => attemptedRelationKeysRef.current.add(`${specificKey}:${id}`));
          const results = await Promise.all(
            missingIds.map((exactId) =>
              fetchRelationOptionsForField(supabase, relationAwareCol, { exactId, limit: 1 }).catch(() => [] as any[]),
            ),
          );
          exactResolved = mergeOptionLists(...results);
        }

        const mergedForCol = mergeOptionLists(fetchedBase, exactResolved);
        if (mergedForCol.length > 0) {
          nextRelations[specificKey] = mergeOptionLists(nextRelations[specificKey] || [], mergedForCol);
          nextRelations[col.key] = mergeOptionLists(nextRelations[col.key] || [], mergedForCol);
        }
      }

      let nextDynamic: Record<string, any[]> = {};
      if (dynamicCategories.size > 0 && typeof (supabase as any)?.from === 'function') {
        nextDynamic = await fetchDynamicOptionsMap(supabase, Array.from(dynamicCategories)).catch(() => ({}));
      }

      if (cancelled) return;
      if (Object.keys(nextRelations).length > 0) {
        setTableRelationOptions((prev) => {
          const merged = mergeOptionMaps(prev, nextRelations);
          writeModuleOptionSnapshot(moduleId, { relationOptions: merged });
          return merged;
        });
      }
      if (Object.keys(nextDynamic).length > 0) {
        setTableDynamicOptions((prev) => {
          const merged = mergeOptionMaps(prev, nextDynamic);
          writeModuleOptionSnapshot(moduleId, { dynamicOptions: merged });
          return merged;
        });
      }
    };

    void loadTableOptions();
    return () => { cancelled = true; };
  }, [moduleId, moduleConfig, tableSpecs, records]);

  const editableFields = useMemo<ModuleField[]>(() => (
    (Array.isArray(schema?.fields) ? schema.fields : []).filter((spec: AiRecordFieldSpec) => spec?.key)
      .map((spec: AiRecordFieldSpec) => resolveAiRecordEditorField(moduleId, spec))
  ), [moduleId, schema]);

  const updateField = (recordIndex: number, fieldKey: string, value: any) => {
    if (disabled) return;
    onChange(records.map((record, index) => index === recordIndex
      ? { ...record, fields: { ...(record.fields || {}), [fieldKey]: value } }
      : record));
  };

  const updateSelection = (recordIndex: number, selected: boolean) => {
    if (disabled) return;
    onChange(records.map((record, index) => index === recordIndex
      ? { ...record, selected }
      : record));
  };

  if (!records.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="پیش‌نویس قابل ویرایشی وجود ندارد." />;
  }

  return (
    <div className="mt-2 rounded-xl border border-[var(--ai-chat-line,#dfe2e5)] bg-[var(--ai-chat-surface,#fff)] p-2 dark:border-white/10 dark:bg-white/[0.045]">
      {schema?.intakeAttachments?.length ? <Alert className="mb-3" type="info" showIcon message="پیوست‌های همراه این ثبت"
        description={<div>این فایل‌ها پس از تأیید به رکوردهای منتخب متصل می‌شوند: {schema.intakeAttachments.map((file: any) => file.name).join('، ')}</div>} /> : null}
      {schema?.optionProposals?.some((proposal: any) => records.some((record) => record.selected !== false &&
        (Array.isArray(record.fields?.[proposal.fieldKey]) ? record.fields[proposal.fieldKey] : [record.fields?.[proposal.fieldKey]]).includes(proposal.value))) ? (
        <Alert className="mb-3" type="info" showIcon message="گزینه‌های تازه همراه ثبت اضافه می‌شوند"
          description={schema.optionProposals.filter((proposal: any) => records.some((record) => record.selected !== false &&
            (Array.isArray(record.fields?.[proposal.fieldKey]) ? record.fields[proposal.fieldKey] : [record.fields?.[proposal.fieldKey]]).includes(proposal.value)))
            .map((proposal: any) => `${proposal.fieldLabel}: ${proposal.label}`).join('، ')} />
      ) : null}
      {records.length > 1 ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <Button
            type="text"
            size="small"
            icon={<RightOutlined />}
            aria-label="رکورد قبلی"
            disabled={activeIndex === 0}
            onClick={() => carouselRef.current?.prev()}
          />
          <span className="font-semibold text-[var(--ai-chat-text,#292e31)] dark:text-[var(--ai-chat-text,#f4f4f5)]">
            رکورد {(activeIndex + 1).toLocaleString('fa-IR')} از {records.length.toLocaleString('fa-IR')}
          </span>
          <Button
            type="text"
            size="small"
            icon={<LeftOutlined />}
            aria-label="رکورد بعدی"
            disabled={activeIndex >= records.length - 1}
            onClick={() => carouselRef.current?.next()}
          />
        </div>
      ) : null}

      <Carousel ref={carouselRef} dots={records.length > 1} infinite={false} draggable afterChange={setActiveIndex} adaptiveHeight>
        {records.map((record, recordIndex) => {
          const proposedKeys = new Set(Object.keys(record.fields || {}));
          const allowedFields = editableFields.filter(field => getAiRecordFieldState(field, schema, record).visible);
          const primaryFields = allowedFields.filter((field) => proposedKeys.has(String(field.key)));
          const otherFields = allowedFields.filter((field) => !proposedKeys.has(String(field.key)));
          const visibleFields = showOtherFields[recordIndex]
            ? [...primaryFields, ...otherFields]
            : primaryFields;
          const recordTitle = actionType === 'update_record_from_prompt'
            ? String(record.record_title || '').trim() || `رکورد ${(recordIndex + 1).toLocaleString('fa-IR')}`
            : records.length > 1 ? `رکورد ${(recordIndex + 1).toLocaleString('fa-IR')}` : '';
          return (
            <div key={`${record.record_id || 'new'}-${recordIndex}`} className="px-1 pb-4">
              {recordTitle ? (
                <div className="mb-2 rounded-lg bg-[var(--ai-chat-canvas,#fafafa)] px-2 py-1.5 font-semibold text-[var(--ai-chat-text,#292e31)] dark:bg-black/20 dark:text-[var(--ai-chat-text,#f4f4f5)]">
                  {recordTitle}
                </div>
              ) : null}
              <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-[var(--ai-chat-line,#dfe2e5)] bg-[var(--ai-chat-canvas,#fafafa)] px-2 py-1.5 dark:border-white/10 dark:bg-black/15">
                <span className="font-semibold text-[var(--ai-chat-text,#292e31)] dark:text-[var(--ai-chat-text,#f4f4f5)]">
                  {actionType === 'update_record_from_prompt' ? 'این مورد ویرایش شود' : 'این مورد ثبت شود'}
                </span>
                <Switch
                  size="small"
                  disabled={disabled}
                  checked={record.selected !== false}
                  onChange={(checked) => updateSelection(recordIndex, checked)}
                  aria-label={actionType === 'update_record_from_prompt' ? 'انتخاب برای ویرایش' : 'انتخاب برای ثبت'}
                />
              </div>
              <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
                {visibleFields.map((field) => (
                  <div key={field.key} className="min-w-0 [&_.ant-form-item]:mb-2 [&_.ant-form-item-label]:pb-0.5">
                    <div className="mb-1 text-xs font-semibold text-slate-700 dark:text-slate-200">{getFieldLabelFa(field,{moduleId})}</div>
                    <SmartFieldRenderer
                      field={disabled ? { ...field, readonly: true } : field}
                      value={Object.prototype.hasOwnProperty.call(record.fields || {}, field.key) ? record.fields[field.key] : record.original?.[field.key]}
                      onChange={(value) => updateField(recordIndex, String(field.key), value)}
                      forceEditMode={!disabled}
                      compactMode
                      disableRequired
                      moduleId={moduleId}
                      allValues={{ ...(record.original || {}), ...(record.fields || {}) }}
                      recordId={actionType === 'update_record_from_prompt' ? record.record_id || undefined : undefined}
                      overlayZIndexBase={32000}
                    />
                  </div>
                ))}
              </div>
              {tableSpecs.length > 0 ? (
                <div className="mt-3 space-y-3 border-t border-[var(--ai-chat-line,#dfe2e5)] pt-3 dark:border-white/10">
                  {tableSpecs.map((table: any) => {
                    const block = (moduleConfig?.blocks || []).find((item: any) => String(item?.id || '') === table.key);
                    if (!block) return null;
                    const allowedColumns = new Set(table.columns.map((column: any) => String(column?.key || '').trim()).filter(Boolean));
                    return (
                      <section key={table.key} className="rounded-xl border border-[var(--ai-chat-line,#dfe2e5)] bg-white/60 p-2 dark:border-white/10 dark:bg-black/15">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="font-semibold text-[var(--ai-chat-text,#292e31)] dark:text-[var(--ai-chat-text,#f4f4f5)]">{table.label}</div>
                          <span className="text-[11px] text-[var(--ai-chat-muted,#596168)] dark:text-[var(--ai-chat-muted,#b7b7be)]">
                            {(Array.isArray(record.tables?.[table.key]) ? record.tables[table.key] : []).length.toLocaleString('fa-IR')} ردیف
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <EditableTable
                            block={block as any}
                            initialData={Array.isArray(record.tables?.[table.key]) ? record.tables[table.key] : []}
                            mode="local"
                            moduleId={moduleId}
                            parentValues={record.fields || {}}
                            relationOptions={tableRelationOptions}
                            dynamicOptions={tableDynamicOptions}
                            canEditModule={!disabled}
                            canViewField={(fieldKey: string) => allowedColumns.has(String(fieldKey || '').trim())}
                            onChange={(nextRows: any[]) => onChange(records.map((item, index) => index === recordIndex
                              ? { ...item, tables: { ...(item.tables || {}), [table.key]: nextRows },
                                editedTableKeys: Array.from(new Set([...(item.editedTableKeys || []), table.key])) }
                              : item))}
                          />
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : null}
              {otherFields.length > 0 ? (
                <div className="mt-1 flex items-center justify-between gap-3 border-t border-[var(--ai-chat-line,#dfe2e5)] pt-2 dark:border-white/10">
                  <span className="font-semibold text-[var(--ai-chat-text,#292e31)] dark:text-[var(--ai-chat-text,#f4f4f5)]">مشاهده دیگر فیلدها</span>
                  <Switch
                    size="small"
                    checked={showOtherFields[recordIndex] === true}
                    onChange={(checked) => setShowOtherFields((prev) => ({ ...prev, [recordIndex]: checked }))}
                    aria-label="مشاهده دیگر فیلدها"
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </Carousel>
    </div>
  );
};

export default AiRecordMutationApprovalCard;
