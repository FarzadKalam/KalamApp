import React from 'react';
import { Avatar, Tag } from 'antd';
import { AppstoreOutlined } from '@ant-design/icons';
import { FieldType, type ModuleDefinition } from '../../types';
import { getRecordTitle } from '../../utils/recordTitle';
import { getRecordDisplayLabel } from '../../utils/recordLabel';
import { getRecordCardSummaryFields, resolveCardStatusMeta } from '../../utils/recordCardHelpers';
import { formatRecordFieldValue } from '../../utils/recordDisplayFormatter';
import { getFieldLabelFa } from '../../utils/fieldLabel';
import ResilientImage from '../common/ResilientImage';

type QuickEditRecordSummaryProps = {
  record: Record<string, any> | null | undefined;
  moduleConfig?: ModuleDefinition | null;
  moduleId: string;
  /** The field being edited is left out of the summary. */
  editingFieldKey?: string | null;
  canViewField?: (fieldKey: string) => boolean;
  relationOptions?: Record<string, any[]>;
  limit?: number;
};

const EXCLUDED_SUMMARY_KEYS = [
  'assignee_id',
  'assignee_role_id',
  'assignee_type',
  'image_url',
  'system_code',
  'manual_code',
  'related_to_module',
];

const resolveOptionLabel = (field: any, value: any, relationOptions: Record<string, any[]>) => {
  if (![FieldType.RELATION, FieldType.USER].includes(field?.type)) return null;
  const match = (relationOptions?.[field.key] || []).find((option: any) => String(option?.value ?? '') === String(value ?? ''));
  return match?.label ? String(match.label) : null;
};

/**
 * سربرگ مودال ویرایش سریع: نام رکورد، کد و چند فیلد اصلی همان رکورد تا کاربر
 * بداند کدام رکورد را ویرایش می‌کند. شناسهٔ خام هرگز نمایش داده نمی‌شود.
 */
const QuickEditRecordSummary: React.FC<QuickEditRecordSummaryProps> = ({
  record,
  moduleConfig,
  moduleId,
  editingFieldKey,
  canViewField,
  relationOptions = {},
  limit = 4,
}) => {
  const summary = React.useMemo(() => {
    if (!record || !moduleConfig) return null;
    const title = getRecordTitle(record, moduleConfig, { fallback: '' })
      || getRecordDisplayLabel(record, moduleId, { fallback: '' })
      || 'بدون عنوان';
    const code = String(record.system_code || record.manual_code || '').trim();
    const statusMeta = resolveCardStatusMeta(record, moduleConfig);
    const statusAllowed = statusMeta?.field?.key
      && statusMeta.field.key !== editingFieldKey
      && (canViewField ? canViewField(statusMeta.field.key) !== false : true);
    const imageAllowed = canViewField ? canViewField('image_url') !== false : true;
    const imageUrl = imageAllowed && typeof record.image_url === 'string' ? record.image_url : '';
    const excluded = [
      ...EXCLUDED_SUMMARY_KEYS,
      statusMeta?.field?.key || '',
      editingFieldKey || '',
    ].filter(Boolean);
    const fields = getRecordCardSummaryFields(record, moduleConfig, excluded, limit + 2)
      .filter((field: any) => (canViewField ? canViewField(field.key) !== false : true))
      .filter((field: any) => ![FieldType.IMAGE, FieldType.LONG_TEXT, FieldType.SUPER_LONG_TEXT].includes(field?.type))
      .slice(0, limit)
      .map((field: any) => {
        const value = record[field.key];
        const label = resolveOptionLabel(field, value, relationOptions) || formatRecordFieldValue(record, field);
        return { key: field.key, label: getFieldLabelFa(field, { moduleId }), value: label };
      })
      .filter((item) => item.value && item.value !== '-');
    return { title, code, statusMeta: statusAllowed ? statusMeta : null, imageUrl, fields };
  }, [canViewField, editingFieldKey, limit, moduleConfig, moduleId, record, relationOptions]);

  if (!summary) return null;

  return (
    <div
      className="mb-4 rounded-xl border border-gray-100 bg-gray-50/80 p-3 dark:border-white/10 dark:bg-white/5"
      aria-label="رکورد در حال ویرایش"
    >
      <div className="flex min-w-0 items-center gap-3">
        {summary.imageUrl ? (
          <Avatar
            shape="square"
            size={40}
            src={<ResilientImage src={summary.imageUrl} preset="avatar" alt={summary.title} className="h-full w-full object-cover" />}
            icon={<AppstoreOutlined />}
            className="shrink-0 rounded-xl border border-gray-100 bg-white dark:border-gray-700 dark:bg-gray-800"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-extrabold text-gray-800 dark:text-white" title={summary.title}>
            {summary.title}
          </div>
          {(summary.code || summary.statusMeta) ? (
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
              {summary.code ? (
                <span className="rounded-full bg-white px-1.5 py-0 font-mono text-[10px] text-gray-500 dark:bg-white/10 dark:text-gray-300">
                  {summary.code}
                </span>
              ) : null}
              {summary.statusMeta ? (
                <Tag
                  color={summary.statusMeta.color || 'default'}
                  className="!m-0 !rounded-full !border-0 !px-2 !py-0.5 !text-[10px] !font-semibold"
                >
                  {summary.statusMeta.label}
                </Tag>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {summary.fields.length > 0 ? (
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {summary.fields.map((item) => (
            <div key={item.key} className="grid min-w-0 grid-cols-[82px_minmax(0,1fr)] items-start gap-2 text-xs">
              <span className="truncate text-[10px] font-semibold text-gray-400 dark:text-gray-500">{item.label}</span>
              <span className="min-w-0 truncate text-gray-700 dark:text-gray-200" title={item.value}>{item.value}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default React.memo(QuickEditRecordSummary);
