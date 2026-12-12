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

interface HeroSectionProps {
  data: any;
  recordTitle?: string;
  moduleId: string;
  moduleConfig: any;
  currentTags: any[];
  onTagsChange: () => void;
  renderSmartField: (field: any, isHeader?: boolean) => React.ReactNode;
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

  return (
    <div className="bg-white dark:bg-[#1a1a1a] p-6 rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 mb-6 relative overflow-hidden animate-fadeIn">
      <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-leather-500 to-leather-800 opacity-80"></div>

      <div className="flex flex-col lg:flex-row gap-8 items-stretch">
        {canShowImage && (
          <div className="w-full max-w-[240px] lg:w-56 shrink-0 self-center lg:self-start flex flex-col">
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

        <div className="flex-1 w-full flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4 mb-4 mt-2">
              <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
                {renderRecordTitle ? (
                  <div className="min-w-0 text-2xl md:text-3xl font-black text-gray-800 dark:text-white">
                    {renderRecordTitle()}
                  </div>
                ) : (
                  <h1 className="text-2xl md:text-3xl font-black m-0 text-gray-800 dark:text-white">{displayRecordTitle}</h1>
                )}
                {displaySystemCode && (
                  <Tag className="font-mono dir-ltr bg-gray-100 dark:bg-white/10 border-none text-gray-500 px-2 py-1">
                    {displaySystemCode}
                  </Tag>
                )}
                {(canViewField ? canViewField('tags') !== false : true) && (
                  <div className="w-full lg:w-auto">
                    <TagInput
                      recordId={data.id}
                      moduleId={moduleId}
                      initialTags={currentTags}
                      onChange={onTagsChange}
                    />
                  </div>
                )}
              </div>

              {canManageAssignee && !usesSingleEmployeeField(moduleId) && (canViewField ? canViewField('assignee_id') !== false : true) && (
                <div className="flex items-center justify-between sm:justify-start bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-gray-700 rounded-lg sm:rounded-full pl-2 sm:pl-1 pr-3 py-1 gap-1 sm:gap-2 mb-4 shrink-0">
                  <span className="text-xs text-gray-400 shrink-0">{assigneeLabel}:</span>
                  <AdaptiveIdentityPicker
                    variant="borderless"
                    value={buildResolvedAssigneeCombo(data)}
                    onChange={(value) => handleAssigneeChange(typeof value === 'string' ? value : '')}
                    placeholder="جستجو یا انتخاب مسئول / نقش"
                    pickerTitle={`انتخاب ${assigneeLabel}`}
                    scopes={supportsRoleAssignee ? ['user', 'role'] : ['user']}
                    className="min-w-[140px] font-bold text-gray-700 dark:text-gray-300"
                    disabled={!canEditModule}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 mt-6">
              {moduleConfig.fields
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
                .sort((a: any, b: any) => (a.key === statusFieldKey ? -1 : b.key === statusFieldKey ? 1 : 0))
                .map((f: any) => (
                  <div
                    key={f.key}
                    className={f.type === FieldType.SUPER_LONG_TEXT || f.key === statusFieldKey
                      ? 'min-w-0 flex flex-col gap-1 border-r last:border-0 border-gray-100 dark:border-gray-700 px-4 sm:col-span-2 xl:col-span-4'
                      : 'min-w-0 flex flex-col gap-1 border-r last:border-0 border-gray-100 dark:border-gray-700 px-4'}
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

          <div className="mt-6 flex flex-col gap-4">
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

            <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-3 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs text-gray-500 dark:text-gray-400 border border-gray-100 dark:border-white/5">
              <div className="flex items-center gap-2">
                <div className="bg-white dark:bg-white/10 p-1.5 rounded-full">
                  <SafetyCertificateOutlined className="text-green-600" />
                </div>
                <div className="flex flex-col">
                  <span className="opacity-70">ایجاد کننده</span>
                  <span className="font-bold text-gray-700 dark:text-gray-300">{resolveActorLabel(data?.created_by_name, data?.created_by)}</span>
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
                  <span className="font-bold text-gray-700 dark:text-gray-300">{resolveActorLabel(data?.updated_by_name, data?.updated_by)}</span>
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

    </div>
  );
};

export default HeroSection;
