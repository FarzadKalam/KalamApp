import { usesSingleEmployeeField, isDuplicateHrEmployeeField } from '../../utils/hrEmployeeFields';
import React, { useMemo } from 'react';
import { Tag } from 'antd';
import {
  AppstoreOutlined,
  ClockCircleOutlined,
  EditOutlined,
  HistoryOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import DateObject from 'react-date-object';
import persian from 'react-date-object/calendars/persian';
import persian_fa from 'react-date-object/locales/persian_fa';
import gregorian from 'react-date-object/calendars/gregorian';
import gregorian_en from 'react-date-object/locales/gregorian_en';
import { FieldLocation, FieldType } from '../../types';
import RecordImageBox from '../RecordImageBox';
import TagInput from '../TagInput';
import { getAssigneeLabel } from '../../utils/assigneeLabel';
import { shouldHideManagedAssigneeField } from '../../utils/assigneeSupport';
import { buildResolvedAssigneeCombo } from '../../utils/assigneeValue';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import AgentActorBadge, { extractAiActorMeta } from '../ai/AgentActorBadge';

interface HeroSectionProps {
  data: any;
  recordTitle?: string;
  moduleId: string;
  moduleConfig: any;
  currentTags: any[];
  onTagsChange: () => void;
  renderSmartField: (
    field: any,
    isHeader?: boolean,
    options?: { statusOrientation?: 'horizontal' | 'vertical' | 'vertical-mobile' },
  ) => React.ReactNode;
  getOptionLabel: (field: any, value: any) => string;
  getUserName: (uid: string) => string;
  handleAssigneeChange: (value: string) => void;
  supportsRoleAssignee?: boolean;
  onImageUpdate: (file: File) => Promise<boolean> | boolean;
  onMainImageChange?: (url: string | null) => void;
  canViewField?: (fieldKey: string) => boolean;
  canEditField?: (fieldKey: string, value?: unknown) => boolean;
  canManageAssignee?: boolean;
  canEditModule?: boolean;
  checkVisibility?: (logic: any) => boolean;
  isFieldVisible?: (field: any) => boolean;
  canViewFilesManager?: boolean;
  canEditFilesManager?: boolean;
  canUploadFilesManager?: boolean;
  canDeleteFilesManager?: boolean;
  recordTitleFieldKey?: string | null;
  statusFieldKey?: string | null;
  renderRecordTitle?: () => React.ReactNode;
}

const HeroSection: React.FC<HeroSectionProps> = ({
  data,
  recordTitle,
  moduleId,
  moduleConfig,
  currentTags,
  onTagsChange,
  renderSmartField,
  getOptionLabel,
  getUserName,
  handleAssigneeChange,
  supportsRoleAssignee = true,
  onImageUpdate,
  onMainImageChange,
  canViewField,
  canEditField,
  canManageAssignee = true,
  canEditModule = true,
  checkVisibility,
  isFieldVisible,
  canViewFilesManager = true,
  canEditFilesManager = true,
  canUploadFilesManager,
  canDeleteFilesManager = true,
  recordTitleFieldKey,
  statusFieldKey,
  renderRecordTitle,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const visibleImageFields = useMemo(
    () => (moduleConfig?.fields || [])
      .filter((field: any) => field.type === FieldType.IMAGE)
      .filter((field: any) => (canViewField ? canViewField(field.key) !== false : true)),
    [canViewField, moduleConfig?.fields]
  );
  const imageField = useMemo(() => {
    if (visibleImageFields.length === 0) return null;
    if (moduleId === 'cash_bank_operations') {
      const preferredOrder = ['image_url', 'attachment_url'];
      for (const fieldKey of preferredOrder) {
        const matched = visibleImageFields.find((field: any) => String(field?.key || '').trim() === fieldKey);
        if (matched) return matched;
      }
    }
    return visibleImageFields[0];
  }, [moduleId, visibleImageFields]);
  const canShowImage = !!imageField;
  const heroImageUrl = useMemo(() => {
    if (!imageField) return null;
    const directValue = String(data?.[imageField.key] || '').trim();
    if (directValue) return directValue;
    if (moduleId === 'cash_bank_operations') {
      return String(data?.image_url || data?.attachment_url || '').trim() || null;
    }
    return null;
  }, [data, imageField, moduleId]);
  const assigneeLabel = getAssigneeLabel(moduleId);

  const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const shouldOpenGalleryFromQuery = queryParams.get('gallery') === '1';
  const highlightFileId = queryParams.get('fileId');
  const displayRecordTitle = useMemo(
    () => toPersianNumber(String(recordTitle || data.name || data.system_code || '-')),
    [data.name, data.system_code, recordTitle]
  );
  const displaySystemCode = useMemo(() => {
    const raw = data.system_code || data.custom_code;
    if (!raw) return null;
    return String(raw);
  }, [data.custom_code, data.system_code]);

  const handleCloseFilesManager = () => {
    if (!shouldOpenGalleryFromQuery && !highlightFileId) return;

    const nextParams = new URLSearchParams(location.search);
    nextParams.delete('gallery');
    nextParams.delete('fileId');
    const search = nextParams.toString();
    navigate(
      {
        pathname: location.pathname,
        search: search ? `?${search}` : '',
      },
      { replace: true },
    );
  };

  const renderDate = (dateVal: any) => {
    if (!dateVal) return '-';
    try {
      const jsDate = new Date(dateVal);
      if (Number.isNaN(jsDate.getTime())) return '-';
      const dateObj = new DateObject({
        date: jsDate,
        calendar: gregorian,
        locale: gregorian_en,
      }).convert(persian, persian_fa);
      return dateObj.format('YYYY/MM/DD - HH:mm');
    } catch {
      return '-';
    }
  };

  const resolveActorLabel = (rawName: any, userId: any) => {
    const normalizedRaw = String(rawName || '').trim();
    const placeholderValues = new Set(['سیستم/نامشخص', 'نامشخص', '-', 'system/unknown']);
    if (normalizedRaw && !placeholderValues.has(normalizedRaw.toLowerCase()) && !placeholderValues.has(normalizedRaw)) {
      return normalizedRaw;
    }
    return getUserName(String(userId || ''));
  };

  const visibleHeaderFields = useMemo(
    () => (moduleConfig?.fields || [])
      .filter((f: any) => (
        (f.key === statusFieldKey
          || f.location === FieldLocation.HEADER
          || (!f.blockId && f.location !== FieldLocation.BLOCK && f.location !== FieldLocation.SYSTEM_FOOTER))
        && !['name', 'full_name', recordTitleFieldKey, 'image_url', 'system_code', 'tags'].filter(Boolean).includes(f.key)
      ))
      .filter((f: any) => !shouldHideManagedAssigneeField(moduleId, f.key))
      .filter((f: { key: string }) => !isDuplicateHrEmployeeField(moduleId, f.key))
      .filter((f: any) => (canViewField ? canViewField(f.key) !== false : true))
      .filter((f: any) => (isFieldVisible ? isFieldVisible(f) : (!f.logic || (checkVisibility ? checkVisibility(f.logic) : true))))
      .sort((a: any, b: any) => (a.key === statusFieldKey ? -1 : b.key === statusFieldKey ? 1 : 0)),
    [canViewField, checkVisibility, isFieldVisible, moduleConfig?.fields, moduleId, recordTitleFieldKey, statusFieldKey]
  );
  const statusField = useMemo(
    () => (statusFieldKey ? visibleHeaderFields.find((f: any) => f.key === statusFieldKey) || null : null),
    [statusFieldKey, visibleHeaderFields]
  );
  const remainingHeaderFields = useMemo(
    () => (statusField ? visibleHeaderFields.filter((f: any) => f.key !== statusField.key) : visibleHeaderFields),
    [statusField, visibleHeaderFields]
  );
  const hasImageAndStatus = canShowImage && Boolean(statusField);
  const showAssigneeControl = canManageAssignee
    && !usesSingleEmployeeField(moduleId)
    && (canViewField ? canViewField('assignee_id') !== false : true);
  const showTagsControl = canViewField ? canViewField('tags') !== false : true;
  const hasModularMetaItems = Boolean(displaySystemCode) || showAssigneeControl || showTagsControl;
  const hasCategoryOrTypeTags = Boolean(data.category || data.product_type);

  return (
    <div className="bg-white dark:bg-[#1a1a1a] p-4 sm:p-6 rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 mb-6 relative overflow-hidden animate-fadeIn">
      <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-leather-500 to-leather-800 opacity-80"></div>

      <div
        className={
          hasImageAndStatus
            ? 'grid grid-cols-2 lg:grid-cols-[14rem_minmax(0,1fr)] gap-x-3 lg:gap-x-8 items-start'
            : canShowImage
              ? 'grid grid-cols-1 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-x-8 items-start'
              : 'grid grid-cols-1'
        }
      >
        {canShowImage && (
          <div
            className={
              hasImageAndStatus
                ? 'col-span-1 row-start-1 lg:col-start-1 lg:row-start-1 lg:row-span-4 min-w-0 w-full flex flex-col'
                : 'w-full max-w-[200px] mx-auto mb-4 lg:mb-0 lg:mx-0 lg:max-w-none lg:col-start-1 lg:row-start-1 lg:row-span-3 min-w-0 flex flex-col'
            }
          >
            <RecordImageBox
              moduleId={moduleId}
              recordId={String(data?.id || '')}
              imageUrl={heroImageUrl}
              canEdit={!!canEditModule && (!canEditField || canEditField(imageField.key))}
              canViewFilesManager={!!canViewFilesManager}
              canEditFilesManager={!!canEditFilesManager && !!canEditModule}
              canUploadFilesManager={canUploadFilesManager}
              canDeleteFilesManager={!!canDeleteFilesManager}
              onImageUpdate={canEditModule && (!canEditField || canEditField(imageField.key)) ? onImageUpdate : undefined}
              onMainImageChange={canEditModule && (!canEditField || canEditField(imageField.key)) ? (url) => {
                if (!canEditField || canEditField(imageField.key, url)) onMainImageChange?.(url);
              } : undefined}
              openFilesManagerByDefault={shouldOpenGalleryFromQuery}
              highlightFileId={highlightFileId}
              onFilesManagerClose={handleCloseFilesManager}
              filesButtonLabel="فایل ها"
              aspectRatio="3/4"
            />
          </div>
        )}

        <div
          className={
            hasImageAndStatus
              ? 'col-span-2 row-start-2 mt-4 lg:mt-2 lg:col-span-1 lg:col-start-2 lg:row-start-1 min-w-0'
              : canShowImage
                ? 'row-start-2 lg:col-start-2 lg:row-start-1 lg:mt-2 min-w-0'
                : 'row-start-1 lg:mt-2 min-w-0'
          }
        >
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-3 min-w-0">
            <div className="w-full lg:w-auto min-w-0">
              {renderRecordTitle ? (
                <div className="min-w-0 text-xl sm:text-2xl md:text-3xl font-black leading-snug text-gray-800 dark:text-white break-words">
                  {renderRecordTitle()}
                </div>
              ) : (
                <h1 className="text-xl sm:text-2xl md:text-3xl font-black leading-snug m-0 text-gray-800 dark:text-white break-words">
                  {displayRecordTitle}
                </h1>
              )}
            </div>

            {hasModularMetaItems && (
              <div
                data-testid="hero-mobile-meta-strip"
                className="flex flex-wrap items-center gap-2 pb-3 border-b border-gray-100 dark:border-gray-800 lg:contents"
              >
                {displaySystemCode && (
                  <Tag className="!m-0 inline-flex items-center h-9 lg:h-auto font-mono dir-ltr rounded-xl lg:rounded-md bg-gray-50 dark:bg-white/5 lg:bg-gray-100 lg:dark:bg-white/10 border border-gray-200/80 dark:border-gray-700/80 lg:border-none text-gray-600 dark:text-gray-300 lg:text-gray-500 px-3 lg:px-2 py-1 text-xs font-semibold shrink-0">
                    {displaySystemCode}
                  </Tag>
                )}

                {showAssigneeControl && (
                  <div className="inline-flex items-center justify-between sm:justify-start h-9 lg:h-auto bg-gray-50 dark:bg-white/5 border border-gray-200/80 dark:border-gray-700/80 lg:border-gray-100 lg:dark:border-gray-700 rounded-xl lg:rounded-full pl-2 lg:pl-1 pr-3 py-1 gap-1.5 lg:gap-2 shrink-0 max-w-full lg:order-last lg:ms-auto">
                    <span className="text-xs text-gray-400 shrink-0">{assigneeLabel}:</span>
                    <AdaptiveIdentityPicker
                      variant="borderless"
                      value={buildResolvedAssigneeCombo(data)}
                      onChange={(value) => handleAssigneeChange(typeof value === 'string' ? value : '')}
                      placeholder="جستجو یا انتخاب مسئول / نقش"
                      pickerTitle={`انتخاب ${assigneeLabel}`}
                      scopes={supportsRoleAssignee ? ['user', 'role'] : ['user']}
                      className="min-w-[110px] sm:min-w-[140px] font-bold text-gray-700 dark:text-gray-300"
                      disabled={!canEditModule}
                    />
                  </div>
                )}

                {showTagsControl && (
                  <div className="inline-flex items-center min-w-0 max-w-full lg:w-auto">
                    <TagInput
                      recordId={data.id}
                      moduleId={moduleId}
                      initialTags={currentTags}
                      onChange={onTagsChange}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {statusField && (
          <div
            data-testid="hero-status-panel"
            className={
              hasImageAndStatus
                ? 'col-span-1 row-start-1 relative self-stretch min-w-0 lg:static lg:self-auto lg:col-start-2 lg:row-start-2 lg:mt-6'
                : 'row-start-2 mt-3 lg:mt-6 min-w-0'
            }
          >
            <div
              className={
                hasImageAndStatus
                  ? 'absolute inset-0 flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-50/85 shadow-sm dark:border-gray-700/80 dark:bg-white/[0.04] lg:static lg:inset-auto lg:overflow-visible lg:rounded-none lg:border-0 lg:border-r lg:border-gray-100 lg:bg-transparent lg:px-4 lg:shadow-none dark:lg:border-gray-700 dark:lg:bg-transparent'
                  : 'flex max-h-[216px] flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-50/85 shadow-sm dark:border-gray-700/80 dark:bg-white/[0.04] lg:max-h-none lg:overflow-visible lg:rounded-none lg:border-0 lg:border-r lg:border-gray-100 lg:bg-transparent lg:px-4 lg:shadow-none dark:lg:border-gray-700 dark:lg:bg-transparent'
              }
            >
              <div className="shrink-0 flex items-center justify-between px-3 pt-2 pb-1 lg:px-0 lg:pt-0 lg:pb-0 lg:mb-1">
                <span className="truncate text-[11px] font-bold text-gray-500 dark:text-gray-400 lg:text-xs lg:font-normal lg:uppercase lg:tracking-wider">
                  {statusField.labels.fa}
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-1.5 lg:overflow-visible lg:p-0">
                {renderSmartField(statusField, true, { statusOrientation: 'vertical-mobile' })}
              </div>
            </div>
          </div>
        )}

        {remainingHeaderFields.length > 0 && (
          <div
            className={
              hasImageAndStatus
                ? 'col-span-2 row-start-3 mt-4 lg:col-span-1 lg:col-start-2 lg:row-start-3 lg:mt-6 min-w-0'
                : canShowImage
                  ? 'row-start-3 mt-4 lg:col-start-2 lg:row-start-2 lg:mt-6 min-w-0'
                  : 'row-start-3 mt-4 lg:mt-6 min-w-0'
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-6">
              {remainingHeaderFields.map((f: any) => (
                <div
                  key={f.key}
                  className={f.type === FieldType.SUPER_LONG_TEXT
                    ? 'min-w-0 flex flex-col gap-1 border-r last:border-0 border-gray-100 dark:border-gray-700 px-3 sm:px-4 sm:col-span-2 xl:col-span-4'
                    : 'min-w-0 flex flex-col gap-1 border-r last:border-0 border-gray-100 dark:border-gray-700 px-3 sm:px-4'}
                >
                  <span className="text-xs text-gray-400 uppercase tracking-wider">{f.labels.fa}</span>
                  {moduleId === 'leave_requests' && f.key === 'employee_id' && !data.employee_id && (
                    <span className="text-sm">
                      {(canViewField?.('requester_name') !== false && data.requester_name)
                        || (canViewField?.('employee_name') !== false && data.employee_name)
                        || 'کارمند مرتبط ثبت نشده است'}
                    </span>
                  )}
                  {renderSmartField(f, true)}
                </div>
              ))}
            </div>
          </div>
        )}

        <div
          className={
            hasImageAndStatus
              ? 'col-span-2 row-start-4 mt-6 flex flex-col gap-4 lg:col-span-1 lg:col-start-2 lg:row-start-4 min-w-0'
              : canShowImage
                ? 'row-start-4 mt-6 flex flex-col gap-4 lg:col-start-2 lg:row-start-3 min-w-0'
                : 'row-start-4 mt-6 flex flex-col gap-4 min-w-0'
          }
        >
          {hasCategoryOrTypeTags && (
            <div className="flex gap-2 overflow-x-auto pb-2 border-t border-gray-100 dark:border-gray-800 pt-4">
              {data.category && (
                <Tag
                  icon={<AppstoreOutlined />}
                  className="rounded-full px-3 py-1 bg-gray-50 dark:bg-white/5 border-none text-gray-600 dark:text-gray-300"
                >
                  {getOptionLabel(moduleConfig.fields.find((f: any) => f.key === 'category'), data.category)}
                </Tag>
              )}
              {data.product_type && (
                <Tag className="rounded-full px-3 py-1 bg-leather-50 text-leather-600 border-none">
                  {getOptionLabel(moduleConfig.fields.find((f: any) => f.key === 'product_type'), data.product_type)}
                </Tag>
              )}
            </div>
          )}

          <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-3 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs text-gray-500 dark:text-gray-400 border border-gray-100 dark:border-white/5">
            <div className="flex items-center gap-2">
              <div className="bg-white dark:bg-white/10 p-1.5 rounded-full">
                <SafetyCertificateOutlined className="text-green-600" />
              </div>
              <div className="flex flex-col">
                <span className="opacity-70">ایجاد کننده</span>
                {(() => {
                  const aiMeta = extractAiActorMeta(data, 'created');
                  if (aiMeta) {
                    return <AgentActorBadge agentKey={aiMeta.agentKey} requestedByName={aiMeta.requestedByName || resolveActorLabel(data?.created_by_name, data?.created_by)} size={20} />;
                  }
                  return <span className="font-bold text-gray-700 dark:text-gray-300">{resolveActorLabel(data?.created_by_name, data?.created_by)}</span>;
                })()}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="bg-white dark:bg-white/10 p-1.5 rounded-full">
                <ClockCircleOutlined className="text-blue-500" />
              </div>
              <div className="flex flex-col">
                <span className="opacity-70">زمان ایجاد</span>
                <span className="font-bold text-gray-700 dark:text-gray-300 dir-ltr">
                  {renderDate(data.created_at)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="bg-white dark:bg-white/10 p-1.5 rounded-full">
                <EditOutlined className="text-orange-500" />
              </div>
              <div className="flex flex-col">
                <span className="opacity-70">آخرین ویرایشگر</span>
                {(() => {
                  const aiMeta = extractAiActorMeta(data, 'updated');
                  if (aiMeta) {
                    return <AgentActorBadge agentKey={aiMeta.agentKey} requestedByName={aiMeta.requestedByName || resolveActorLabel(data?.updated_by_name, data?.updated_by)} size={20} />;
                  }
                  return <span className="font-bold text-gray-700 dark:text-gray-300">{resolveActorLabel(data?.updated_by_name, data?.updated_by)}</span>;
                })()}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="bg-white dark:bg-white/10 p-1.5 rounded-full">
                <HistoryOutlined className="text-purple-500" />
              </div>
              <div className="flex flex-col">
                <span className="opacity-70">زمان ویرایش</span>
                <span className="font-bold text-gray-700 dark:text-gray-300 dir-ltr">
                  {renderDate(data.updated_at)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
};

export default HeroSection;
