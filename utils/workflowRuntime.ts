import { dialPhone } from '../supabase/functions/_shared/phone-number';
import { normalizeWhatsAppChatId } from '../supabase/functions/_shared/whatsapp-target';
import { MODULES } from '../moduleRegistry';
import { FieldType, ModuleField } from '../types';
import { supabase } from '../supabaseClient';
import { loadScopedIntegrationSettings } from './integrationSettings';
import { buildResolvedAssigneeCombo, parseAssigneeValue } from './assigneeValue';
import { buildClientFallbackSystemCode, supportsSystemCode } from './systemCode';
import { buildWebFormPublicPath } from './webForms';
import { sendBotMessageViaGateway, sendCounterpartyBotGroupMessage } from './botGateway';
import { getHolidaySummaryForDate } from './holidayCalendar';
import { formatTemplateValueByField, resolveTemplateOptionLabelMaps } from './messageTemplateRenderer';
import { normalizeNoteScope } from './noteScope';
import { parseProcessLinkedFieldKey, parseProcessLinkMap } from './processTargets';
import { resolveWorkflowProcessDraftFieldKey } from './workflowHelpers';
import {
  parseWorkflowNoteRecipientFieldKey,
  parseWorkflowRelatedFieldKey,
  parseWorkflowMultiRelationFieldKey,
  parseProcessNextStageFieldKey,
  WORKFLOW_ASSIGNEE_FIELD_KEY,
  WORKFLOW_RECORD_LINK_FIELD_KEY,
  WorkflowNoteRecipientStrategy,
  WorkflowAction,
  WorkflowCondition,
} from './workflowTypes';
import {
  getProcessTaskCustomFieldAssigneesFromRecurrence,
  getProcessTaskCustomFieldValuesFromRecurrence,
  getProcessTaskCustomFieldsFromRecurrence,
  mergeProcessTaskCustomFieldValues,
  PROCESS_TASK_CUSTOM_FIELDS_KEY,
  PROCESS_TASK_CUSTOM_FIELD_VALUES_KEY,
} from './processTaskCustomFields';
import { parseProcessTaskFieldAssigneeRecipientKey } from './processAutomationTypes';
import {
  parseIdentityTokensToApprovalTargets,
  requestRecordApproval,
  type RecordApprovalState,
  type RecordApprovalTarget,
} from './recordApprovalRuntime';
import { sendSmsViaGateway } from './smsGateway';
import { sendEmailViaGateway } from './emailGateway';
import { insertNotesWithFallback, sendNoteSmsNotifications } from './noteDispatch';
import { NoteAttachment, serializeNoteContent } from './noteContent';
import { fetchAssigneeDirectory, fetchRecordTagsMap } from './referenceData';
import { shortenAttachmentsForExternalShare } from './fileShortLinks';
import { getOrCreateShortRecordUrl } from './recordShortLinks';
import { resolveWorkflowMessageAttachments } from './workflowAttachments';
import {
  getWorkflowRecipientFieldBotChannel,
  getWorkflowRecipientConfig,
} from '../shared/workflowMessagingContract';
import { evaluateFormulaExpression } from './formulaRuntime';
import { getRecordTitle } from './recordTitle';
import { mapProcessTemplateStagesToDraft } from './processRunRuntime';
import { activateInitialProcessRunNodes, activateProcessRunNodes, activateProcessStageAction } from './processStageActivation';
import { loadProcessTemplateStages as loadProcessTemplateStagesShared } from './processTemplateStages';
import { parseSurveyTemplateFieldKey } from './surveyTemplates';
import { resolveSystemWorkflowStoryPublisher } from './workflowStoryPublisher';
import { buildAiRecordCreationSchema } from './aiRecordCreation';
import { lockRecord } from './recordLockRuntime';
import { shouldSkipRecordForAutomation } from './recycleBinGuards';
import { buildTaskSourceInitialValues } from './taskMeta';
import { getCanonicalModuleFields, isRecordAuditUserFieldKey } from './recordVariableCatalog';
import { filterActiveGroupMentionTargets, filterActiveMentionTargets, isActiveProfileRow } from './activeProfileRecipients';
import {
  evaluateConditionCollection as evaluateCentralConditionCollection,
  getConditionRecordField,
  getTableRowRelationId,
  isTableConditionOperator,
  parseChecklistWorkflowVariable,
  resolveChecklistWorkflowVariable,
  renderTemplateAsync as renderCentralTemplateAsync,
} from '../shared/recordRuntime';
import { evaluateWorkflowConditionWithResolver } from '../shared/workflowConditionRuntime';
import { hasCurrentOrgPlanModule } from './saasPlanModules';
import { fetchCurrentUserRoleContext } from './permissions';

type WorkflowEvent = 'create' | 'upsert';
type CounterpartyBotGroupRow = {
  id?: string | null;
  customer_id?: string | null;
  supplier_id?: string | null;
  channel_type?: 'rubika' | 'bale' | 'telegram' | string | null;
  bot_chat_id?: string | null;
};

type RunWorkflowArgs = {
  moduleId: string;
  event: WorkflowEvent;
  currentRecord: Record<string, any>;
  previousRecord?: Record<string, any> | null;
};

export type WorkflowEvaluationContext = {
  moduleId: string;
  relatedRecordCache: Map<string, Record<string, any> | null>;
  tagsCache: Map<string, string[]>;
  tableRelationFields?: Map<string, Promise<unknown>>;
};

export const createWorkflowEvaluationContext = (moduleId: string): WorkflowEvaluationContext => ({
  moduleId,
  relatedRecordCache: new Map(),
  tagsCache: new Map(),
});

export const prefetchWorkflowRecordTags = async ({
  moduleId,
  records,
  context,
}: {
  moduleId: string;
  records: Array<Record<string, any> | null | undefined>;
  context: WorkflowEvaluationContext;
}) => {
  const normalizedModuleId = String(moduleId || '').trim();
  if (!normalizedModuleId || !context) return;

  const recordIds = Array.from(
    new Set(
      (records || [])
        .map((record) => String(record?.id || '').trim())
        .filter(Boolean)
    )
  ).filter((recordId) => !context.tagsCache.has(`${normalizedModuleId}:${recordId}`));

  if (recordIds.length === 0) return;

  try {
    const map = await fetchRecordTagsMap(supabase, normalizedModuleId, recordIds);
    recordIds.forEach((recordId) => {
      const tags = Array.isArray(map?.[recordId]) ? map[recordId] : [];
      const tagIds = tags
        .map((item: any) => String(item?.id || item?.tag_id || '').trim())
        .filter(Boolean);
      context.tagsCache.set(`${normalizedModuleId}:${recordId}`, tagIds);
    });
  } catch {
    // noop
  }
};

const getModuleTable = (moduleId: string) => MODULES[moduleId]?.table || moduleId;

const toComparable = (value: any): any => {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => toComparable(item));
  if (typeof value === 'object') {
    const preferred = value?.id ?? value?.value ?? value?.label ?? value?.name ?? value?.title ?? value?.full_name ?? value?.display;
    if (preferred !== undefined && preferred !== null) return toComparable(preferred);
    return JSON.stringify(value);
  }
  if (typeof value === 'boolean') return value;
  const text = toEnglishDigits(String(value).replace(/,/g, '').trim());
  const num = Number(text);
  if (!Number.isNaN(num) && text !== '') return num;
  return text;
};

const asArray = (value: any): any[] => {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  if (typeof value === 'object') {
    const nested = value?.values ?? value?.items ?? value?.selected;
    if (Array.isArray(nested)) return nested;
    return [value];
  }
  if (typeof value === 'string' && value.includes(',')) {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [value];
};

const extractComparableListValues = (value: any): any[] => {
  if (Array.isArray(value)) return value.flatMap((item) => extractComparableListValues(item));
  if (value && typeof value === 'object') {
    const nested = value?.values ?? value?.items ?? value?.selected;
    if (Array.isArray(nested)) return nested.flatMap((item) => extractComparableListValues(item));
    return [
      value?.id,
      value?.value,
      value?.label,
      value?.name,
      value?.title,
      value?.full_name,
      value?.display,
    ].filter((item) => item !== undefined && item !== null && item !== '');
  }
  return [value];
};

const normalizeListValues = (value: any) =>
  asArray(value)
    .flatMap((item) => extractComparableListValues(item))
    .map((item) => String(toComparable(item) ?? '').trim())
    .filter(Boolean);

const normalizeSearchText = (value: any) =>
  String(toComparable(value) ?? '')
    .trim()
    .toLocaleLowerCase('fa-IR');

const isEmptyValue = (value: any) => {
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || value === '';
};

const toEnglishDigits = (input: string) =>
  input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

const normalizePhone = (value: unknown): string => dialPhone(value);

const isValidIranMobile = (phone: string) => /^09\d{9}$/.test(String(phone || ''));

const isInactiveProfileRecord = (moduleId: string, record: Record<string, any>) =>
  String(moduleId || '').trim() === 'profiles' && record?.is_active === false;

const parseDate = (value: any): Date | null => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
};

const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const normalizeOccasionText = (value: any) => normalizeSearchText(value);

const normalizeOccasionValues = (value: any) =>
  normalizeListValues(value)
    .map((item) => normalizeOccasionText(item))
    .filter(Boolean);

const occasionMatches = (title: string, expected: string) => {
  const normalizedTitle = normalizeOccasionText(title);
  const normalizedExpected = normalizeOccasionText(expected);
  return !!normalizedExpected && (
    normalizedTitle === normalizedExpected
    || normalizedTitle.includes(normalizedExpected)
    || normalizedExpected.includes(normalizedTitle)
  );
};

const dateHasAnyOccasion = async (value: any, expectedValue: any) => {
  const expected = normalizeOccasionValues(expectedValue);
  if (expected.length === 0) return false;
  const summary = await getHolidaySummaryForDate(value);
  const titles = (summary?.occasions || []).map((item) => item.title).filter(Boolean);
  return titles.some((title) => expected.some((item) => occasionMatches(title, item)));
};

const dateIsDaysBeforeOccasion = async (value: any, expectedValue: any) => {
  const dateOnly = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12)
    : parseDate(value);
  if (!date) return false;
  const config = expectedValue && typeof expectedValue === 'object' && !Array.isArray(expectedValue)
    ? expectedValue
    : {};
  const days = Number(config?.days ?? config?.count ?? 0);
  if (!Number.isFinite(days) || days < 0) return false;
  const occasion = config?.occasion ?? config?.event ?? config?.value;
  if (isEmptyValue(occasion)) return false;
  return dateHasAnyOccasion(addDays(date, days), occasion);
};

export const formatWorkflowTemplateValue = (value: unknown): string => {
  return formatTemplateValueByField({ value });
};

const getValueByPath = (record: Record<string, any> | null | undefined, path: string) => {
  if (!path) return null;
  const segments = String(path || '')
    .split('.')
    .map((part) => part.trim())
    .filter(Boolean);
  let current: any = record || {};
  for (const segment of segments) {
    current = current?.[segment];
    if (current === null || current === undefined) break;
  }
  return current;
};

const templateMayNeedIdentityDirectory = (template: string) => {
  const tokens = String(template || '').matchAll(/\{\{\s*([^}]+)\s*\}\}/g);
  for (const match of tokens) {
    const key = String(match[1] || '').trim();
    if (/assignee/i.test(key) || isRecordAuditUserFieldKey(key)) return true;
  }
  return false;
};

const ASSIGNEE_PROFILE_TEMPLATE_FIELDS: Record<string, string> = {
  assignee_full_name: 'full_name',
  assignee_name: 'full_name',
  assignee_mobile: 'mobile_1',
  assignee_mobile_1: 'mobile_1',
  assignee_job_title: 'job_title',
  assignee_voip_operator_code: 'voip_operator_code',
  assignee_voip_extension: 'voip_extension',
};

const parseAssigneeProfileTemplateField = (fieldKey: string) => {
  const normalized = String(fieldKey || '').trim();
  if (!normalized) return null;
  if (ASSIGNEE_PROFILE_TEMPLATE_FIELDS[normalized]) {
    return { type: 'user' as const, profileField: ASSIGNEE_PROFILE_TEMPLATE_FIELDS[normalized] };
  }
  const dotMatch = normalized.match(/^(?:assignee|__workflow_assignee)\.(full_name|mobile_1|mobile|job_title|voip_operator_code|voip_extension)$/i);
  if (dotMatch) {
    const rawField = String(dotMatch[1] || '').trim();
    return { type: 'user' as const, profileField: rawField === 'mobile' ? 'mobile_1' : rawField };
  }
  if (normalized === 'assignee_role_title' || normalized === 'assignee.role_title') {
    return { type: 'role' as const, profileField: 'title' };
  }
  return null;
};

const resolveAssigneeProfileTemplateValue = async (
  fieldKey: string,
  record: Record<string, any>
) => {
  const meta = parseAssigneeProfileTemplateField(fieldKey);
  if (!meta) return undefined;
  const combo = buildResolvedAssigneeCombo(record);
  const parsed = parseAssigneeValue(combo || record?.assignee_id || record?.assignee_role_id, record?.assignee_role_id ? 'role' : 'user');
  if (!parsed.assigneeId) return null;
  const directory = await fetchAssigneeDirectory(supabase).catch(() => null);
  if (!directory) return null;
  if (meta.type === 'role' || parsed.assigneeType === 'role') {
    const role = (directory.roles || []).find((item) => String(item?.id || '').trim() === parsed.assigneeId);
    return meta.type === 'role' ? String(role?.title || '').trim() || null : null;
  }
  const user = (directory.users || []).find((item) => String(item?.id || '').trim() === parsed.assigneeId);
  return user ? (user as any)?.[meta.profileField] ?? null : null;
};

const resolveWorkflowTemplateValue = async (
  fieldKey: string,
  record: Record<string, any>,
  moduleId: string | null | undefined,
  context: WorkflowEvaluationContext
) => {
  const checklistVariable = parseChecklistWorkflowVariable(fieldKey);
  if (checklistVariable) {
    const baseValue = await resolveConditionFieldValue(checklistVariable.field, record, String(moduleId || ''), context);
    const projectedValue = resolveChecklistWorkflowVariable(baseValue, checklistVariable.property);
    if (projectedValue !== undefined) return projectedValue;
  }
  const assigneeProfileValue = await resolveAssigneeProfileTemplateValue(fieldKey, record);
  if (assigneeProfileValue !== undefined) return assigneeProfileValue;
  if (Object.prototype.hasOwnProperty.call(record || {}, fieldKey)) {
    return record?.[fieldKey];
  }
  if (fieldKey.includes('.')) {
    return getValueByPath(record, fieldKey);
  }
  return resolveConditionFieldValue(fieldKey, record, String(moduleId || ''), context);
};

const renderWorkflowTemplate = async (
  template: string,
  record: Record<string, any>,
  moduleId?: string | null,
  options: { bold?: boolean } = {}
) => {
  const rawTemplate = String(template || '');
  if (!rawTemplate) return '';
  const context = createWorkflowEvaluationContext(String(moduleId || ''));
  const assigneeDirectory = templateMayNeedIdentityDirectory(rawTemplate)
    ? await fetchAssigneeDirectory(supabase).catch(() => null)
    : null;
  const optionLabelMaps = await resolveTemplateOptionLabelMaps(supabase, rawTemplate, moduleId, record);
  return renderCentralTemplateAsync(
    rawTemplate,
    (fieldKey) => resolveWorkflowTemplateValue(fieldKey, record, moduleId, context),
    (value, fieldKey) => formatTemplateValueByField({
      value,
      moduleId,
      fieldKey,
      sourceRecord: record,
      assigneeDirectory,
      optionLabelMaps,
    }),
    { bold: options.bold, unresolved: 'blank' },
  );
};

const ATTACHMENT_FILE_NAME_REGEX = /[^0-9a-zA-Z._\-\u0600-\u06FF]+/g;
const ATTACHMENT_NAME_EXT_REGEX = /\.([a-z0-9]{2,10})$/i;
const NUMERICISH_ATTACHMENT_BASENAME_REGEX = /^[\d\s._-]+$/;

const sanitizeAttachmentName = (value: string, fallback = 'file') => {
  const normalized = String(value || '').trim().replace(ATTACHMENT_FILE_NAME_REGEX, '_');
  return normalized || fallback;
};

const getWorkflowFieldLabel = (moduleId: string, fieldKey: string) => {
  const moduleConfig = MODULES[moduleId];
  const field = (moduleConfig?.fields || []).find((item: any) => String(item?.key || '').trim() === String(fieldKey || '').trim());
  return String(field?.labels?.fa || field?.labels?.en || field?.key || fieldKey || '').trim();
};

const isNumericishAttachmentBaseName = (value: string) => {
  const raw = String(value || '').trim();
  if (!raw) return false;
  return NUMERICISH_ATTACHMENT_BASENAME_REGEX.test(raw);
};

const buildWorkflowAttachmentFallbackName = ({
  moduleId,
  currentRecord,
  fieldKey,
  sourceName,
}: {
  moduleId: string;
  currentRecord: Record<string, any>;
  fieldKey: string;
  sourceName?: string | null;
}) => {
  const sourceRaw = String(sourceName || '').trim();
  const sourceExtMatch = sourceRaw.match(ATTACHMENT_NAME_EXT_REGEX);
  const sourceExt = String(sourceExtMatch?.[1] || '').trim().toLowerCase();
  const sourceBase = sourceExt ? sourceRaw.slice(0, -(sourceExt.length + 1)) : sourceRaw;
  const fieldLabel = sanitizeAttachmentName(getWorkflowFieldLabel(moduleId, fieldKey) || fieldKey || 'file');
  const recordTitle = sanitizeAttachmentName(
    getRecordTitle(currentRecord, MODULES[moduleId], { fallback: '' }) || ''
  );
  const preferredBase = [recordTitle, fieldLabel].filter(Boolean).join('_') || fieldLabel || recordTitle || 'file';

  if (!sourceRaw) {
    return sourceExt ? `${preferredBase}.${sourceExt}` : preferredBase;
  }

  if (!isNumericishAttachmentBaseName(sourceBase)) {
    return sanitizeAttachmentName(sourceRaw, preferredBase);
  }

  return sourceExt ? `${preferredBase}.${sourceExt}` : preferredBase;
};

const decodeAttachmentUrlName = (url: string) => {
  const cleanUrl = String(url || '').trim().split('?')[0].split('#')[0];
  const rawName = cleanUrl.split('/').pop() || '';
  if (!rawName) return '';
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
};

const looksLikeAttachmentUrl = (value: string) => {
  const raw = String(value || '').trim();
  if (!raw) return false;
  if (/^(https?:\/\/|data:|blob:|\/)/i.test(raw)) return true;
  if (/^record_files\//i.test(raw)) return true;
  if (/^[\w\-./]+\.(png|jpe?g|gif|webp|bmp|svg|pdf|zip|rar|7z|docx?|xlsx?|pptx?)$/i.test(raw)) return true;
  return false;
};

const inferAttachmentMimeType = (source: string) => {
  const raw = String(source || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith('data:image/')) {
    const match = raw.match(/^data:(image\/[^;,]+)/i);
    return match?.[1] || 'image/*';
  }
  const normalized = raw.split('?')[0].split('#')[0];
  if (normalized.endsWith('.png')) return 'image/png';
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  if (normalized.endsWith('.gif')) return 'image/gif';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.svg')) return 'image/svg+xml';
  if (normalized.endsWith('.pdf')) return 'application/pdf';
  return null;
};

const normalizeAttachmentObject = (
  value: any,
  fallbackName: string
): NoteAttachment[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeAttachmentObject(item, fallbackName));
  }

  if (typeof value === 'object') {
    const nestedAttachments = Array.isArray((value as any).attachments)
      ? (value as any).attachments.flatMap((item: any) => normalizeAttachmentObject(item, fallbackName))
      : [];
    if (nestedAttachments.length > 0) return nestedAttachments;

    const url = String((value as any).url || (value as any).file_url || (value as any).src || '').trim();
    if (!url || !looksLikeAttachmentUrl(url)) return [];
    const sourceName = String((value as any).name || (value as any).file_name || decodeAttachmentUrlName(url) || '').trim();
    const fallbackBaseName = String(fallbackName || '').trim() || 'file';
    const sourceExtMatch = sourceName.match(ATTACHMENT_NAME_EXT_REGEX);
    const sourceExt = String(sourceExtMatch?.[1] || '').trim().toLowerCase();
    const sourceBase = sourceExt ? sourceName.slice(0, -(sourceExt.length + 1)) : sourceName;
    const preferredName = sourceName && !isNumericishAttachmentBaseName(sourceBase)
      ? sourceName
      : (sourceExt && !fallbackBaseName.toLowerCase().endsWith(`.${sourceExt}`)
        ? `${fallbackBaseName}.${sourceExt}`
        : fallbackBaseName);
    const name = sanitizeAttachmentName(preferredName, fallbackBaseName);
    const mimeType = String((value as any).mimeType || (value as any).mime_type || '').trim()
      || inferAttachmentMimeType(url)
      || null;
    return [{ name, url, mimeType }];
  }

  const raw = String(value || '').trim();
  if (!raw) return [];
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      return normalizeAttachmentObject(parsed, fallbackName);
    } catch {
      // treat as plain string
    }
  }
  if (!looksLikeAttachmentUrl(raw)) return [];

  const sourceName = decodeAttachmentUrlName(raw);
  const fallbackBaseName = String(fallbackName || '').trim() || 'file';
  const sourceExtMatch = sourceName.match(ATTACHMENT_NAME_EXT_REGEX);
  const sourceExt = String(sourceExtMatch?.[1] || '').trim().toLowerCase();
  const sourceBase = sourceExt ? sourceName.slice(0, -(sourceExt.length + 1)) : sourceName;
  const preferredName = sourceName && !isNumericishAttachmentBaseName(sourceBase)
    ? sourceName
    : (sourceExt && !fallbackBaseName.toLowerCase().endsWith(`.${sourceExt}`)
      ? `${fallbackBaseName}.${sourceExt}`
      : fallbackBaseName);
  const name = sanitizeAttachmentName(preferredName, fallbackBaseName);
  return [{
    name,
    url: raw,
    mimeType: inferAttachmentMimeType(raw),
  }];
};

const fetchRecordTags = async (
  moduleId: string,
  recordId: string,
  context: WorkflowEvaluationContext
) => {
  const cacheKey = `${moduleId}:${recordId}`;
  if (context.tagsCache.has(cacheKey)) {
    return context.tagsCache.get(cacheKey) || [];
  }

  const { data, error } = await supabase
    .from('record_tags')
    .select('tag_id')
    .eq('module_id', moduleId)
    .eq('record_id', recordId);
  if (error) throw error;

  const tagIds = (data || [])
    .map((row: any) => String(row?.tag_id || '').trim())
    .filter(Boolean);

  context.tagsCache.set(cacheKey, tagIds);
  return tagIds;
};

const copyRecordFilesToTask = async ({
  sourceModuleId,
  sourceRecordId,
  targetTaskId,
  orgId,
  userId,
}: {
  sourceModuleId: string;
  sourceRecordId: string;
  targetTaskId: string;
  orgId?: string | null;
  userId?: string | null;
}) => {
  try {
    const { data, error } = await supabase
      .from('record_files')
      .select('file_url, file_type, file_name, mime_type, sort_order')
      .eq('module_id', sourceModuleId)
      .eq('record_id', sourceRecordId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;

    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) return;

    const payload = rows.map((row: any, index: number) => ({
      org_id: orgId || null,
      module_id: 'tasks',
      record_id: targetTaskId,
      file_url: row?.file_url,
      file_type: row?.file_type || 'file',
      file_name: row?.file_name || null,
      mime_type: row?.mime_type || null,
      sort_order: Number.isFinite(row?.sort_order) ? row.sort_order : index,
      created_by: userId || null,
    }));
    const { error: insertError } = await supabase.from('record_files').insert(payload);
    if (insertError) throw insertError;
  } catch (error) {
    console.warn('Could not copy related record files to task', error);
  }
};

const fetchRelatedRecord = async (
  targetModuleId: string,
  recordId: string,
  context: WorkflowEvaluationContext
) => {
  const cacheKey = `${targetModuleId}:${recordId}`;
  if (context.relatedRecordCache.has(cacheKey)) {
    return context.relatedRecordCache.get(cacheKey) || null;
  }

  const { data, error } = await supabase
    .from(getModuleTable(targetModuleId))
    .select('*')
    .eq('id', recordId)
    .maybeSingle();
  if (error) throw error;

  const normalized = (data || null) as Record<string, any> | null;
  context.relatedRecordCache.set(cacheKey, normalized);
  return normalized;
};

const getProcessLinkMapFromRecord = (record: Record<string, any> | null | undefined) => {
  if (!record) return {};
  const recurrenceInfo = record?.recurrence_info && typeof record.recurrence_info === 'object'
    ? record.recurrence_info
    : null;
  return parseProcessLinkMap(
    record?.process_links
    || record?.process_link_map
    || recurrenceInfo?.process_links
  );
};

const resolveWorkflowPublicBaseUrl = async () => {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  try {
    const { data, error } = await loadScopedIntegrationSettings(supabase as any, {
      connectionType: 'site',
      columns: 'settings',
      isActive: true,
    });
    if (error) throw error;
    const settings = data && typeof (data as any)?.settings === 'object'
      ? ((data as any).settings as Record<string, any>)
      : {};
    const configuredBaseUrl = String(settings.base_url || '').trim();
    if (configuredBaseUrl) {
      return configuredBaseUrl.replace(/\/+$/, '');
    }
  } catch {
    // noop
  }
  return '';
};

const buildWorkflowWebFormUrl = async (slug?: string | null, accessToken?: string | null) => {
  const path = buildWebFormPublicPath(slug, accessToken);
  const baseUrl = await resolveWorkflowPublicBaseUrl();
  if (!baseUrl) return path;
  if (/^https?:\/\//i.test(path)) return path;
  return `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
};

const buildWorkflowRecordUrl = async (targetModuleId: string, recordId: unknown) => {
  const normalizedModuleId = String(targetModuleId || '').trim();
  const normalizedRecordId = String(recordId || '').trim();
  if (!normalizedModuleId || !normalizedRecordId) return '';
  return getOrCreateShortRecordUrl(normalizedModuleId, normalizedRecordId);
};

const resolveConditionFieldValue = async (
  fieldKey: string,
  record: Record<string, any> | null | undefined,
  moduleId: string,
  context: WorkflowEvaluationContext
): Promise<any> => {
  if (!record) return null;

  const resolveRelatedFieldValue = async (
    sourceRecord: Record<string, any> | null | undefined,
    relatedFieldMeta: NonNullable<ReturnType<typeof parseWorkflowRelatedFieldKey>>
  ) => {
    if (!sourceRecord) return relatedFieldMeta.targetFieldKey === 'tags' ? [] : null;
    const relationId = String(sourceRecord?.[relatedFieldMeta.relationFieldKey] || '').trim();
    if (!relationId) {
      return relatedFieldMeta.targetFieldKey === 'tags' ? [] : null;
    }

    if (relatedFieldMeta.targetModuleId === 'reservations') {
      const role = await fetchCurrentUserRoleContext(supabase);
      const permission = role.permissions?.reservations;
      if (!role.orgId || (sourceRecord.org_id && sourceRecord.org_id !== role.orgId)
        || permission?.view === false || permission?.fields?.[relatedFieldMeta.targetFieldKey] === false
        || permission?.field_actions?.[relatedFieldMeta.targetFieldKey]?.view === false
        || !await hasCurrentOrgPlanModule('reservations', { defaultEnabled: false })) return undefined;
    }
    const relatedRecord = await fetchRelatedRecord(
      relatedFieldMeta.targetModuleId,
      relationId,
      context
    );
    if (!relatedRecord) {
      return relatedFieldMeta.targetFieldKey === 'tags' ? [] : null;
    }

    if (relatedFieldMeta.targetFieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) {
      return buildResolvedAssigneeCombo(relatedRecord);
    }

    if (relatedFieldMeta.targetFieldKey === WORKFLOW_RECORD_LINK_FIELD_KEY) {
      return buildWorkflowRecordUrl(relatedFieldMeta.targetModuleId, relatedRecord.id);
    }

    if (relatedFieldMeta.targetFieldKey === 'tags') {
      const relatedRecordId = String(relatedRecord?.id || '').trim();
      if (!relatedRecordId) return [];
      return fetchRecordTags(relatedFieldMeta.targetModuleId, relatedRecordId, context);
    }

    return relatedRecord?.[relatedFieldMeta.targetFieldKey];
  };

  if (fieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) {
    return buildResolvedAssigneeCombo(record);
  }

  if (fieldKey === WORKFLOW_RECORD_LINK_FIELD_KEY) {
    return buildWorkflowRecordUrl(moduleId, record.id);
  }

  if (fieldKey === `__task__${WORKFLOW_RECORD_LINK_FIELD_KEY}`) {
    return buildWorkflowRecordUrl('tasks', record.__task__id || record.task_id || (moduleId === 'tasks' ? record.id : ''));
  }

  if (fieldKey === 'tags') {
    const recordId = String(record?.id || '').trim();
    if (!recordId) return [];
    return fetchRecordTags(moduleId, recordId, context);
  }

  const processLinkedMeta = parseProcessLinkedFieldKey(fieldKey);
  if (processLinkedMeta) {
    const processLinks = getProcessLinkMapFromRecord(record);
    const linkedRecordId = String(processLinks?.[processLinkedMeta.moduleId] || '').trim();
    if (!linkedRecordId) {
      return processLinkedMeta.targetFieldKey === 'tags' ? [] : null;
    }

    const linkedRecord = await fetchRelatedRecord(
      processLinkedMeta.moduleId,
      linkedRecordId,
      context
    );
    if (!linkedRecord) {
      return processLinkedMeta.targetFieldKey === 'tags' ? [] : null;
    }

    if (processLinkedMeta.targetFieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) {
      return buildResolvedAssigneeCombo(linkedRecord);
    }

    if (processLinkedMeta.targetFieldKey === WORKFLOW_RECORD_LINK_FIELD_KEY) {
      return buildWorkflowRecordUrl(processLinkedMeta.moduleId, linkedRecordId);
    }

    if (processLinkedMeta.targetFieldKey === 'tags') {
      return fetchRecordTags(processLinkedMeta.moduleId, linkedRecordId, context);
    }

    const linkedRelatedFieldMeta = parseWorkflowRelatedFieldKey(processLinkedMeta.targetFieldKey);
    if (linkedRelatedFieldMeta) {
      return resolveRelatedFieldValue(linkedRecord, linkedRelatedFieldMeta);
    }

    return linkedRecord?.[processLinkedMeta.targetFieldKey];
  }

  const multiRelationMeta = parseWorkflowMultiRelationFieldKey(fieldKey);
  if (multiRelationMeta) {
    const rawIds = record?.[multiRelationMeta.fieldKey];
    const ids = Array.from(new Set(normalizeMultiRelationIds(rawIds)));
    if (ids.length === 0) return [];
    const values: string[] = [];
    for (const id of ids) {
      const relatedRecord = await fetchRelatedRecord(multiRelationMeta.targetModuleId, id, context);
      const fieldValue = relatedRecord?.[multiRelationMeta.targetPhoneFieldKey];
      if (fieldValue === null || fieldValue === undefined || fieldValue === '') continue;
      values.push(...asArray(fieldValue).map((item) => String(item || '').trim()).filter(Boolean));
    }
    return normalizeMultiRelationCommunicationValues(
      multiRelationMeta.targetModuleId,
      multiRelationMeta.targetPhoneFieldKey,
      values,
    );
  }

  const relatedFieldMeta = parseWorkflowRelatedFieldKey(fieldKey);
  if (relatedFieldMeta) {
    return resolveRelatedFieldValue(record, relatedFieldMeta);
  }

  const surveyTemplateFieldKey = parseSurveyTemplateFieldKey(fieldKey);
  if (surveyTemplateFieldKey) {
    const templateValues = record?.template_field_values && typeof record.template_field_values === 'object'
      ? record.template_field_values
      : {};
    return templateValues?.[surveyTemplateFieldKey];
  }

  return record?.[fieldKey];
};

const evaluateAsyncConditionOperator = async ({ operator, currentValue, expectedValue }: {
  operator: string; currentValue: any; expectedValue: any;
}): Promise<boolean> => {
  switch (operator) {
    case 'is_friday': {
      const summary = await getHolidaySummaryForDate(currentValue);
      return !!summary?.isFriday;
    }
    case 'is_official_holiday': {
      const summary = await getHolidaySummaryForDate(currentValue);
      return !!summary?.isOfficialHoliday;
    }
    case 'occasion_eq':
    case 'occasion_contains':
      return dateHasAnyOccasion(currentValue, expectedValue);
    case 'occasion_neq':
    case 'occasion_not_contains':
      return !(await dateHasAnyOccasion(currentValue, expectedValue));
    case 'days_before_occasion':
      return dateIsDaysBeforeOccasion(currentValue, expectedValue);
    default:
      return false;
  }
};

export const evaluateWorkflowCondition = async ({
  condition,
  currentRecord,
  previousRecord = null,
  moduleId,
  context,
}: {
  condition: WorkflowCondition;
  currentRecord: Record<string, any>;
  previousRecord?: Record<string, any> | null | undefined;
  moduleId: string;
  context?: WorkflowEvaluationContext;
}) => {
  const resolvedContext = context || createWorkflowEvaluationContext(moduleId);

  return evaluateCondition(
    condition,
    currentRecord,
    previousRecord,
    moduleId,
    resolvedContext
  );
};

export const evaluateWorkflowConditionCollection = async ({
  conditionsAll = [],
  conditionsAny = [],
  evaluate,
}: {
  conditionsAll?: WorkflowCondition[] | null;
  conditionsAny?: WorkflowCondition[] | null;
  evaluate: (condition: WorkflowCondition) => Promise<boolean>;
}) => {
  return evaluateCentralConditionCollection({
    conditionsAll: Array.isArray(conditionsAll) ? conditionsAll : [],
    conditionsAny: Array.isArray(conditionsAny) ? conditionsAny : [],
    evaluate,
  });
};

const evaluateCondition = async (
  condition: WorkflowCondition,
  currentRecord: Record<string, any>,
  previousRecord: Record<string, any> | null | undefined,
  moduleId: string,
  context: WorkflowEvaluationContext
) => {
  const fieldKey = String(condition?.field || '').trim();
  if (!fieldKey) return false;

  const isTable = isTableConditionOperator(condition.operator);
  return evaluateWorkflowConditionWithResolver({
    condition,
    resolveValues: async () => {
      const [currentValue, previousValue] = await Promise.all([
        isTable && Object.prototype.hasOwnProperty.call(currentRecord, fieldKey)
          ? getConditionRecordField(currentRecord, fieldKey)
          : resolveConditionFieldValue(fieldKey, currentRecord, moduleId, context),
        !isTable && previousRecord ? resolveConditionFieldValue(fieldKey, previousRecord, moduleId, context) : undefined,
      ]);
      return { currentValue, previousValue };
    },
    evaluateAsyncOperator: evaluateAsyncConditionOperator,
    resolveTableRowValue: async (field, row) => {
      const relation = parseWorkflowRelatedFieldKey(field);
      if (!relation) return getConditionRecordField(row, field);
      const { targetModuleId, relationFieldKey, targetFieldKey } = relation;
      const id = getTableRowRelationId(row, relationFieldKey, targetModuleId);
      if (!id || !MODULES[targetModuleId]?.fields.some(({ key }) => key === targetFieldKey)) return undefined;
      const session = await fetchCurrentUserRoleContext(supabase);
      if (!session.orgId || (currentRecord.org_id && session.orgId !== currentRecord.org_id)) return undefined;
      const permission = session.permissions?.[targetModuleId];
      if (permission?.view === false || permission?.fields?.[targetFieldKey] === false
        || permission?.field_actions?.[targetFieldKey]?.view === false) return undefined;
      if (!await hasCurrentOrgPlanModule(targetModuleId, { defaultEnabled: !['billboards', 'reservations'].includes(targetModuleId) })) return undefined;
      const fieldCache = context.tableRelationFields ??= new Map();
      const cacheKey = JSON.stringify([session.orgId, targetModuleId, id, targetFieldKey]);
      let pending = fieldCache.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          const { data, error } = await supabase.from(getModuleTable(targetModuleId))
            .select(targetFieldKey)
            .eq('org_id', session.orgId)
            .eq('id', id)
            .maybeSingle();
          if (error) throw error;
          return getConditionRecordField(data, targetFieldKey);
        })();
        fieldCache.set(cacheKey, pending);
      }
      return pending;
    },
  });
};

export const evaluateWorkflowConditions = async ({
  conditionsAll = [],
  conditionsAny = [],
  currentRecord,
  previousRecord = null,
  moduleId,
  context,
}: {
  conditionsAll?: WorkflowCondition[] | null;
  conditionsAny?: WorkflowCondition[] | null;
  currentRecord: Record<string, any>;
  previousRecord?: Record<string, any> | null | undefined;
  moduleId: string;
  context?: WorkflowEvaluationContext;
}) => {
  const resolvedContext = context || createWorkflowEvaluationContext(moduleId);

  return evaluateWorkflowConditionCollection({
    conditionsAll,
    conditionsAny,
    evaluate: async (condition) => evaluateCondition(
      condition,
      currentRecord,
      previousRecord,
      moduleId,
      resolvedContext
    ),
  });
};

export const resolveWorkflowFieldValue = async ({
  fieldKey,
  currentRecord,
  moduleId,
  context,
}: {
  fieldKey: string;
  currentRecord: Record<string, any> | null | undefined;
  moduleId: string;
  context?: WorkflowEvaluationContext;
}) => {
  const resolvedContext = context || createWorkflowEvaluationContext(moduleId);
  return resolveConditionFieldValue(fieldKey, currentRecord, moduleId, resolvedContext);
};

type WorkflowSmsSendArgs = {
  to: string[];
  text: string;
  moduleId?: string;
  recordId?: string;
  customerId?: string;
  title?: string;
  metadata?: Record<string, any>;
  senderNumber?: string;
};

const sendSms = async ({
  to,
  text,
  moduleId,
  recordId,
  customerId,
  title,
  metadata,
  senderNumber,
}: WorkflowSmsSendArgs) => {
  await sendSmsViaGateway({
    to,
    text,
    moduleId,
    recordId,
    customerId,
    title,
    metadata,
    senderNumber,
  });
};

type CommunicationChannel = 'sms' | 'whatsapp' | 'email' | 'telegram' | 'bale' | 'rubika';
type WorkflowBotChannel = 'rubika' | 'telegram' | 'bale';
const WORKFLOW_BOT_CHANNEL_PRIORITY: WorkflowBotChannel[] = ['rubika', 'telegram', 'bale'];

const getProfileCommunicationSelect = (channel: CommunicationChannel) => {
  if (channel === 'sms' || channel === 'whatsapp') return 'id, is_active, mobile_1';
  if (channel === 'email') return 'id, is_active, email';
  if (channel === 'telegram') return 'id, is_active, telegram_chat_id';
  if (channel === 'bale') return 'id, is_active, bale_chat_id';
  return 'id, is_active, rubika_chat_id';
};

const isMissingColumnError = (error: any, columnName: string) => {
  const code = String(error?.code || '').toUpperCase();
  if (code === 'PGRST200' || code === 'PGRST204' || code === '42703') return true;
  const text = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  const normalizedColumn = String(columnName || '').toLowerCase();
  return (
    text.includes(`column "${normalizedColumn}"`)
    || text.includes(`${normalizedColumn} does not exist`)
    || (text.includes('schema cache') && text.includes(normalizedColumn))
  );
};

const queryProfilesWithCommunicationFallback = async (
  filterField: 'id' | 'role_id',
  filterValues: string[],
  channel: CommunicationChannel,
) => {
  const values = (filterValues || []).map((value) => String(value || '').trim()).filter(Boolean);
  if (!values.length) return [] as Array<Record<string, any>>;
  const primarySelect = getProfileCommunicationSelect(channel);
  const primaryResult = await supabase
    .from('profiles')
    .select(primarySelect)
    .in(filterField, values);
  if (!primaryResult.error) {
    return ((primaryResult.data || []) as Array<Record<string, any>>).filter(isActiveProfileRow);
  }

  const fallbackColumn = channel === 'rubika'
    ? 'rubika_chat_id'
    : channel === 'bale'
      ? 'bale_chat_id'
      : channel === 'telegram'
        ? 'telegram_chat_id'
        : '';
  if (!fallbackColumn || !isMissingColumnError(primaryResult.error, fallbackColumn)) {
    throw primaryResult.error;
  }

  const fallbackResult = await supabase
    .from('profiles')
    .select('id')
    .in(filterField, values);
  if (fallbackResult.error) throw fallbackResult.error;
  return (fallbackResult.data || []) as Array<Record<string, any>>;
};

const parseCommunicationRecipientToken = (value: any) => {
  const raw = String(value || '').trim();
  const match = raw.match(/^(user|role|chat_group)[:_](.+)$/i);
  if (!match) return null;
  const kind = String(match[1] || '').toLowerCase();
  const id = String(match[2] || '').trim();
  if (!id || (kind !== 'user' && kind !== 'role' && kind !== 'chat_group')) return null;
  return { kind: kind as 'user' | 'role' | 'chat_group', id };
};

const normalizeMultiRelationIds = (value: any): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeMultiRelationIds(item));
  }
  if (value && typeof value === 'object') {
    return [
      String((value as any)?.id || '').trim(),
      String((value as any)?.value || '').trim(),
      String((value as any)?.record_id || '').trim(),
    ].filter(Boolean);
  }
  const raw = String(value || '').trim();
  if (!raw) return [];
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      return normalizeMultiRelationIds(JSON.parse(raw));
    } catch {
      return [raw];
    }
  }
  return [raw];
};

const normalizeMultiRelationCommunicationValues = (
  targetModuleId: string,
  targetFieldKey: string,
  values: any[],
) => {
  const normalizedTargetModuleId = String(targetModuleId || '').trim();
  const normalizedTargetFieldKey = String(targetFieldKey || '').trim();
  if (
    normalizedTargetFieldKey === 'related_profile_id'
    || (normalizedTargetModuleId === 'profiles' && normalizedTargetFieldKey === 'id')
  ) {
    return values
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .map((value) => `user_${value}`);
  }
  if (
    (normalizedTargetModuleId === 'org_roles' || normalizedTargetModuleId === 'roles')
    && normalizedTargetFieldKey === 'id'
  ) {
    return values
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .map((value) => `role_${value}`);
  }
  return values;
};

const getDirectWorkflowField = (moduleId: string, fieldKey: string) =>
  getCanonicalModuleFields(moduleId)
    .find((field) => String(field?.key || '').trim() === String(fieldKey || '').trim()) || null;

const getNoteRecipientStrategyFromField = (field?: ModuleField | null): WorkflowNoteRecipientStrategy | null => {
  if (!field) return null;
  const key = String(field?.key || '').trim();
  const relationTargetModule = String(field?.relationConfig?.targetModule || '').trim();
  if (field.type === FieldType.USER || key === 'related_profile_id' || relationTargetModule === 'profiles') {
    return 'user';
  }
  if (relationTargetModule === 'org_roles' || relationTargetModule === 'roles') {
    return 'role';
  }
  return null;
};

const inferLegacyNoteRecipientStrategy = (moduleId: string, fieldKey: string): WorkflowNoteRecipientStrategy | null => {
  const normalizedFieldKey = String(fieldKey || '').trim();
  if (!normalizedFieldKey) return null;

  const directField = getDirectWorkflowField(moduleId, normalizedFieldKey);
  if (directField) return getNoteRecipientStrategyFromField(directField);

  const processLinkedMeta = parseProcessLinkedFieldKey(normalizedFieldKey);
  if (processLinkedMeta) {
    const targetField = getDirectWorkflowField(processLinkedMeta.moduleId, processLinkedMeta.targetFieldKey);
    if (targetField) return getNoteRecipientStrategyFromField(targetField);
    if (processLinkedMeta.moduleId === 'profiles' && processLinkedMeta.targetFieldKey === 'id') return 'user';
    if ((processLinkedMeta.moduleId === 'org_roles' || processLinkedMeta.moduleId === 'roles') && processLinkedMeta.targetFieldKey === 'id') return 'role';
  }

  const workflowRelatedMeta = parseWorkflowRelatedFieldKey(normalizedFieldKey);
  if (workflowRelatedMeta) {
    const targetField = getDirectWorkflowField(workflowRelatedMeta.targetModuleId, workflowRelatedMeta.targetFieldKey);
    if (targetField) return getNoteRecipientStrategyFromField(targetField);
    if (workflowRelatedMeta.targetModuleId === 'profiles' && workflowRelatedMeta.targetFieldKey === 'id') return 'user';
    if ((workflowRelatedMeta.targetModuleId === 'org_roles' || workflowRelatedMeta.targetModuleId === 'roles') && workflowRelatedMeta.targetFieldKey === 'id') return 'role';
  }

  return null;
};

const normalizeNoteRecipientValuesByStrategy = (
  values: any,
  strategy: WorkflowNoteRecipientStrategy
) => asArray(values)
  .map((entry) => {
    const token = parseCommunicationRecipientToken(entry);
    if (token?.kind === 'user') return `user_${token.id}`;
    if (token?.kind === 'role') return `role_${token.id}`;
    if (token?.kind === 'chat_group') return `chat_group:${token.id}`;
    const normalized = String(entry || '').trim();
    if (!normalized) return '';
    return `${strategy}_${normalized}`;
  })
  .filter(Boolean);

const collectRecipientTargets = (
  values: any[],
  {
    directValues,
    userIds,
    roleIds,
    groupIds,
  }: {
    directValues: string[];
    userIds: Set<string>;
    roleIds: Set<string>;
    groupIds?: Set<string>;
  }
) => {
  asArray(values).forEach((entry) => {
    const token = parseCommunicationRecipientToken(entry);
    if (token?.kind === 'user') {
      userIds.add(token.id);
      return;
    }
    if (token?.kind === 'role') {
      roleIds.add(token.id);
      return;
    }
    if (token?.kind === 'chat_group' && groupIds) {
      groupIds.add(token.id);
      return;
    }
    const normalized = String(entry || '').trim();
    if (normalized) directValues.push(normalized);
  });
};

const expandChatGroupsToMentionTargets = async (
  groupIds: string[],
  userIds: Set<string>,
  roleIds: Set<string>
) => {
  const ids = Array.from(new Set((groupIds || []).map((id) => String(id || '').trim()).filter(Boolean)));
  if (ids.length === 0) return;

  const { data, error } = await supabase
    .from('chat_groups')
    .select('id, user_ids, role_ids')
    .in('id', ids);
  if (error) throw error;

  (data || []).forEach((group: any) => {
    (Array.isArray(group?.user_ids) ? group.user_ids : []).forEach((id: any) => {
      const normalized = String(id || '').trim();
      if (normalized) userIds.add(normalized);
    });
    (Array.isArray(group?.role_ids) ? group.role_ids : []).forEach((id: any) => {
      const normalized = String(id || '').trim();
      if (normalized) roleIds.add(normalized);
    });
  });
};

const resolveChatGroupMentionTargets = async (groupIds: string[]) => {
  const ids = Array.from(new Set((groupIds || []).map((id) => String(id || '').trim()).filter(Boolean)));
  if (ids.length === 0) {
    return [] as Array<{ groupId: string; userIds: string[]; roleIds: string[] }>;
  }

  const { data, error } = await supabase
    .from('chat_groups')
    .select('id, user_ids, role_ids')
    .in('id', ids);
  if (error) throw error;

  return (data || [])
    .map((group: any) => {
      const groupId = String(group?.id || '').trim();
      if (!groupId) return null;
      const userIds = Array.from(new Set(
        (Array.isArray(group?.user_ids) ? group.user_ids : [])
          .map((id: any) => String(id || '').trim())
          .filter(Boolean)
      ));
      const roleIds = Array.from(new Set(
        (Array.isArray(group?.role_ids) ? group.role_ids : [])
          .map((id: any) => String(id || '').trim())
          .filter(Boolean)
      ));
      return { groupId, userIds, roleIds };
    })
    .filter((item): item is { groupId: string; userIds: string[]; roleIds: string[] } => Boolean(item));
};

const UUID_LIKE_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const resolveCounterpartyBotGroupChatIds = async (
  channel: 'rubika' | 'bale' | 'telegram',
  customerIds: string[],
  supplierIds: string[]
) => {
  const normalizedCustomerIds = Array.from(new Set(customerIds.map((value) => String(value || '').trim()).filter((value) => UUID_LIKE_REGEX.test(value))));
  const normalizedSupplierIds = Array.from(new Set(supplierIds.map((value) => String(value || '').trim()).filter((value) => UUID_LIKE_REGEX.test(value))));
  const chatIds: string[] = [];

  if (normalizedCustomerIds.length > 0) {
    const { data, error } = await supabase
      .from('counterparty_bot_groups')
      .select('bot_chat_id')
      .eq('channel_type', channel)
      .eq('status', 'active')
      .in('customer_id', normalizedCustomerIds);
    if (error) throw error;
    chatIds.push(...((data || []) as Array<Record<string, any>>).map((row) => String(row?.bot_chat_id || '').trim()).filter(Boolean));
  }

  if (normalizedSupplierIds.length > 0) {
    const { data, error } = await supabase
      .from('counterparty_bot_groups')
      .select('bot_chat_id')
      .eq('channel_type', channel)
      .eq('status', 'active')
      .in('supplier_id', normalizedSupplierIds);
    if (error) throw error;
    chatIds.push(...((data || []) as Array<Record<string, any>>).map((row) => String(row?.bot_chat_id || '').trim()).filter(Boolean));
  }

  return Array.from(new Set(chatIds));
};

const resolveCounterpartyBotGroupsByChatIds = async (
  channel: 'rubika' | 'bale' | 'telegram',
  chatIds: string[]
) => {
  const normalizedChatIds = Array.from(new Set(
    chatIds.map((value) => String(value || '').trim()).filter(Boolean)
  ));
  if (normalizedChatIds.length === 0) return [] as CounterpartyBotGroupRow[];

  const { data, error } = await supabase
    .from('counterparty_bot_groups')
    .select('id,customer_id,supplier_id,channel_type,bot_chat_id,status')
    .eq('channel_type', channel)
    .eq('status', 'active')
    .in('bot_chat_id', normalizedChatIds);
  if (error) throw error;
  return (data || []) as CounterpartyBotGroupRow[];
};

const COUNTERPARTY_RELATED_RECIPIENT_FIELDS = new Set([
  'customer_id',
  'related_customer',
  'supplier_id',
  'related_supplier',
]);
const COUNTERPARTY_RECIPIENT_CONTEXT_PREFIX = '__workflow_counterparty__';

type CounterpartyRecipientTarget = {
  counterpartyType: 'customers' | 'suppliers';
  id: string;
};

const isCounterpartyRelatedRecipientField = (fieldKey: string) => {
  const raw = String(fieldKey || '').trim();
  if (raw.startsWith(COUNTERPARTY_RECIPIENT_CONTEXT_PREFIX)) return true;
  if (COUNTERPARTY_RELATED_RECIPIENT_FIELDS.has(raw)) return true;
  const processLinked = parseProcessLinkedFieldKey(raw);
  if (
    processLinked
    && ['customers', 'suppliers'].includes(String(processLinked.moduleId || '').trim())
  ) {
    return true;
  }
  const workflowRelated = parseWorkflowRelatedFieldKey(raw);
  if (workflowRelated && ['customers', 'suppliers'].includes(String(workflowRelated.targetModuleId || '').trim())) {
    return true;
  }
  const multiRelation = parseWorkflowMultiRelationFieldKey(raw);
  return !!(multiRelation && ['customers', 'suppliers'].includes(String(multiRelation.targetModuleId || '').trim()));
};

const resolveConfiguredCounterpartyRecipients = async ({
  currentRecord,
  moduleId,
  recipientFields,
}: {
  currentRecord: Record<string, any>;
  moduleId: string;
  recipientFields: string[];
}): Promise<CounterpartyRecipientTarget[]> => {
  const targets = new Map<string, CounterpartyRecipientTarget>();
  const add = (counterpartyType: 'customers' | 'suppliers', value: unknown) => {
    normalizeMultiRelationIds(value).forEach((id) => {
      const normalizedId = String(id || '').trim();
      if (!UUID_LIKE_REGEX.test(normalizedId)) return;
      targets.set(`${counterpartyType}:${normalizedId}`, { counterpartyType, id: normalizedId });
    });
  };
  const context = getProcessLinkMapFromRecord(currentRecord);

  for (const configuredFieldKey of recipientFields) {
    const wrapped = parseWorkflowNoteRecipientFieldKey(String(configuredFieldKey || '').trim());
    const raw = String(wrapped?.fieldKey || configuredFieldKey || '').trim();
    if (!raw) continue;
    if (raw === `${COUNTERPARTY_RECIPIENT_CONTEXT_PREFIX}customers` && moduleId === 'customers') {
      add('customers', currentRecord?.id);
      continue;
    }
    if (raw === `${COUNTERPARTY_RECIPIENT_CONTEXT_PREFIX}suppliers` && moduleId === 'suppliers') {
      add('suppliers', currentRecord?.id);
      continue;
    }
    if (raw === 'customer_id' || raw === 'related_customer') {
      add('customers', currentRecord?.[raw]);
      continue;
    }
    if (raw === 'supplier_id' || raw === 'related_supplier') {
      add('suppliers', currentRecord?.[raw]);
      continue;
    }

    const processLinked = parseProcessLinkedFieldKey(raw);
    if (processLinked && (processLinked.moduleId === 'customers' || processLinked.moduleId === 'suppliers')) {
      add(processLinked.moduleId, context?.[processLinked.moduleId]);
      continue;
    }

    const related = parseWorkflowRelatedFieldKey(raw);
    if (related && (related.targetModuleId === 'customers' || related.targetModuleId === 'suppliers')) {
      add(related.targetModuleId, currentRecord?.[related.relationFieldKey]);
      continue;
    }

    const multiRelation = parseWorkflowMultiRelationFieldKey(raw);
    if (multiRelation && (multiRelation.targetModuleId === 'customers' || multiRelation.targetModuleId === 'suppliers')) {
      add(multiRelation.targetModuleId, currentRecord?.[multiRelation.fieldKey]);
    }
  }

  return Array.from(targets.values());
};

const resolveCommunicationValuesFromFields = async ({
  currentRecord,
  moduleId,
  recipientFields,
  recipientAssignees = [],
  channel,
}: {
  currentRecord: Record<string, any>;
  moduleId: string;
  recipientFields: any[];
  recipientAssignees?: any[];
  channel: CommunicationChannel;
}) => {
  const directValues: string[] = [];
  const userIds = new Set<string>();
  const roleIds = new Set<string>();
  const groupIds = new Set<string>();
  const context: WorkflowEvaluationContext = {
    moduleId,
    relatedRecordCache: new Map(),
    tagsCache: new Map(),
  };

  collectRecipientTargets(recipientAssignees, { directValues, userIds, roleIds, groupIds });

  for (const fieldKey of asArray(recipientFields)) {
    const rawKey = String(fieldKey || '').trim();
    const taskFieldAssigneeMeta = parseProcessTaskFieldAssigneeRecipientKey(rawKey);
    if (taskFieldAssigneeMeta) {
      const preResolved = currentRecord?.[rawKey];
      if (preResolved) {
        collectRecipientTargets(preResolved, { directValues, userIds, roleIds, groupIds });
        continue;
      }
      const recurrence = currentRecord?.recurrence_info && typeof currentRecord.recurrence_info === 'object'
        ? currentRecord.recurrence_info
        : {};
      const fieldAssignees = getProcessTaskCustomFieldAssigneesFromRecurrence(recurrence);
      const customFields = getProcessTaskCustomFieldsFromRecurrence(recurrence);
      const fieldDef = customFields.find((f: any) => String(f?.key || '').trim() === taskFieldAssigneeMeta.fieldKey) as any;
      const token = fieldAssignees[taskFieldAssigneeMeta.fieldKey]
        || fieldDef?.default_assignee_combo
        || fieldDef?.defaultAssigneeCombo
        || fieldDef?.metadata?.default_assignee_combo
        || '';
      if (token) {
        collectRecipientTargets(token, { directValues, userIds, roleIds, groupIds });
      }
      continue;
    }
    const wrappedMeta = parseWorkflowNoteRecipientFieldKey(rawKey);
    const resolvedFieldKey = wrappedMeta?.fieldKey || rawKey;
    const rawValue = await resolveConditionFieldValue(
      resolvedFieldKey,
      currentRecord,
      moduleId,
      context
    );
    const strategy = wrappedMeta?.strategy || inferLegacyNoteRecipientStrategy(moduleId, resolvedFieldKey);
    const normalizedValue = strategy ? normalizeNoteRecipientValuesByStrategy(rawValue, strategy) : rawValue;
    collectRecipientTargets(normalizedValue, { directValues, userIds, roleIds, groupIds });
  }

  await expandChatGroupsToMentionTargets(Array.from(groupIds), userIds, roleIds);

  const profileRows: Array<Record<string, any>> = [];
  if (userIds.size > 0) {
    profileRows.push(...await queryProfilesWithCommunicationFallback('id', Array.from(userIds), channel));
  }
  if (roleIds.size > 0) {
    profileRows.push(...await queryProfilesWithCommunicationFallback('role_id', Array.from(roleIds), channel));
  }

  const resolvedValues = (() => {
    if (channel === 'sms') {
      return [
        ...directValues.map((value) => normalizePhone(value)).filter(Boolean),
        ...profileRows.map((row) => normalizePhone(row?.mobile_1)).filter(Boolean),
      ];
    }
    if (channel === 'whatsapp') {
      return [
        ...directValues.map((value) => normalizeWhatsAppChatId(value)).filter(Boolean),
        ...profileRows.map((row) => normalizeWhatsAppChatId(row?.mobile_1)).filter(Boolean),
      ];
    }
    if (channel === 'email') {
      return [
        ...directValues.map((value) => String(value || '').trim()).filter(Boolean),
        ...profileRows.map((row) => String(row?.email || '').trim()).filter(Boolean),
      ];
    }
    if (channel === 'rubika') {
      return [
        ...directValues.map((value) => String(value || '').trim()).filter(Boolean),
        ...profileRows.map((row) => String(row?.rubika_chat_id || '').trim()).filter(Boolean),
      ];
    }
    if (channel === 'telegram') {
      return [
        ...directValues.map((value) => String(value || '').trim()).filter(Boolean),
        ...profileRows.map((row) => String(row?.telegram_chat_id || '').trim()).filter(Boolean),
      ];
    }
    return [
      ...directValues.map((value) => String(value || '').trim()).filter(Boolean),
      ...profileRows.map((row) => String(row?.bale_chat_id || '').trim()).filter(Boolean),
    ];
  })();
  const uniqueValues = Array.from(new Set(resolvedValues));
  if (channel === 'sms' || channel === 'whatsapp' || channel === 'email') return uniqueValues;

  const candidateIds = uniqueValues.filter((value) => UUID_LIKE_REGEX.test(value));
  const groupChatIds = await resolveCounterpartyBotGroupChatIds(channel, candidateIds, candidateIds);
  const displaySafeValues = uniqueValues.filter((value) => !UUID_LIKE_REGEX.test(value));
  return Array.from(new Set([...displaySafeValues, ...groupChatIds]));
};

const resolveCounterpartyWhatsAppChats = async (
  targets: CounterpartyRecipientTarget[],
): Promise<string[]> => {
  const chats: string[] = [];
  for (const counterpartyType of ['customers', 'suppliers'] as const) {
    const ids = Array.from(new Set(targets.filter((item) => item.counterpartyType === counterpartyType).map((item) => item.id)));
    if (ids.length === 0) continue;
    const fk = counterpartyType === 'customers' ? 'customer_id' : 'supplier_id';
    const { data: threadRows } = await supabase
      .from('counterparty_bot_direct_threads')
      .select(`${fk}, chat_id, inbox_blocked_at`)
      .eq('channel_type', 'whatsapp')
      .is('inbox_blocked_at', null)
      .in(fk, ids);
    const boundIds = new Set<string>();
    (threadRows || []).forEach((row: any) => {
      const chatId = normalizeWhatsAppChatId(row?.chat_id);
      const recordId = String(row?.[fk] || '').trim();
      if (chatId) {
        chats.push(chatId);
        if (recordId) boundIds.add(recordId);
      }
    });
    const unboundIds = ids.filter((id) => !boundIds.has(id));
    if (unboundIds.length > 0) {
      const { data: recordRows } = await supabase
        .from(counterpartyType)
        .select('id, mobile_1, mobile_2, phone')
        .in('id', unboundIds);
      (recordRows || []).forEach((row: any) => {
        const chatId = [row?.mobile_1, row?.mobile_2, row?.phone].map(normalizeWhatsAppChatId).find(Boolean);
        if (chatId) chats.push(chatId);
      });
    }
  }
  return Array.from(new Set(chats));
};

const resolveWhatsAppRecipientChats = async ({
  currentRecord,
  moduleId,
  config,
}: {
  currentRecord: Record<string, any>;
  moduleId: string;
  config: Record<string, any>;
}): Promise<string[]> => {
  const recipientConfig = getWorkflowRecipientConfig(config);
  const directFieldKeys = recipientConfig.recipientFields.filter((fieldKey) => !isCounterpartyRelatedRecipientField(fieldKey));
  const [directChats, counterpartyTargets] = await Promise.all([
    resolveCommunicationValuesFromFields({
      currentRecord,
      moduleId,
      recipientFields: directFieldKeys,
      recipientAssignees: recipientConfig.recipientAssignees,
      channel: 'whatsapp',
    }),
    resolveConfiguredCounterpartyRecipients({
      currentRecord,
      moduleId,
      recipientFields: recipientConfig.recipientFields,
    }),
  ]);
  const counterpartyChats = await resolveCounterpartyWhatsAppChats(counterpartyTargets);
  const manualChats = asArray(config.manual_numbers).map(normalizeWhatsAppChatId).filter(Boolean);
  const hasConfiguredRecipients =
    recipientConfig.recipientFields.length > 0
    || recipientConfig.recipientAssignees.length > 0
    || manualChats.length > 0;
  let fallbackChats: string[] = [];
  if (!hasConfiguredRecipients && !isInactiveProfileRecord(moduleId, currentRecord)) {
    if ((moduleId === 'customers' || moduleId === 'suppliers') && UUID_LIKE_REGEX.test(String(currentRecord?.id || '').trim())) {
      fallbackChats = await resolveCounterpartyWhatsAppChats([{ counterpartyType: moduleId, id: String(currentRecord.id).trim() }]);
    } else if (currentRecord?.channel_type === 'whatsapp' && currentRecord?.chat_id) {
      const direct = normalizeWhatsAppChatId(currentRecord.chat_id);
      if (direct) fallbackChats = [direct];
    } else {
      const fallback = [currentRecord?.whatsapp_number, currentRecord?.mobile_1, currentRecord?.mobile_2, currentRecord?.mobile, currentRecord?.phone]
        .map(normalizeWhatsAppChatId)
        .find(Boolean);
      if (fallback) fallbackChats = [fallback];
    }
  }
  return Array.from(new Set([...directChats, ...counterpartyChats, ...manualChats, ...fallbackChats]));
};

const resolveUnifiedAssigneeBotTargets = async (recipientAssignees: any[]) => {
  const directValues: string[] = [];
  const userIds = new Set<string>();
  const roleIds = new Set<string>();
  const groupIds = new Set<string>();
  collectRecipientTargets(recipientAssignees, { directValues, userIds, roleIds, groupIds });
  await expandChatGroupsToMentionTargets(Array.from(groupIds), userIds, roleIds);

  const rows: Array<Record<string, any>> = [];
  if (userIds.size > 0) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,is_active,rubika_chat_id,telegram_chat_id,bale_chat_id')
      .in('id', Array.from(userIds));
    if (error) throw error;
    rows.push(...(data || []));
  }
  if (roleIds.size > 0) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,is_active,rubika_chat_id,telegram_chat_id,bale_chat_id')
      .in('role_id', Array.from(roleIds));
    if (error) throw error;
    rows.push(...(data || []));
  }

  const uniqueProfiles = Array.from(new Map(
    rows.filter(isActiveProfileRow).map((row) => [String(row?.id || ''), row]),
  ).values());
  const directTargets = Array.from(new Set(directValues))
    .filter((chatId) => chatId && !UUID_LIKE_REGEX.test(chatId))
    .map((chatId) => ({ channel: 'rubika' as const, chatId }));
  const profileTargets = uniqueProfiles.flatMap((row) => {
    const channel = WORKFLOW_BOT_CHANNEL_PRIORITY.find((candidate) => String(row?.[`${candidate}_chat_id`] || '').trim());
    if (!channel) return [];
    return [{ channel, chatId: String(row[`${channel}_chat_id`]).trim() }];
  });
  return Array.from(new Map(
    [...directTargets, ...profileTargets].map((target) => [`${target.channel}:${target.chatId}`, target]),
  ).values());
};

export const resolveNoteRecipientsFromFields = async ({
  currentRecord,
  moduleId,
  recipientFields,
  recipientAssignees = [],
}: {
  currentRecord: Record<string, any>;
  moduleId: string;
  recipientFields: any[];
  recipientAssignees?: any[];
}) => {
  const userIds = new Set<string>();
  const roleIds = new Set<string>();
  const groupIds = new Set<string>();
  const context: WorkflowEvaluationContext = {
    moduleId,
    relatedRecordCache: new Map(),
    tagsCache: new Map(),
  };

  collectRecipientTargets(recipientAssignees, { directValues: [], userIds, roleIds, groupIds });

  for (const fieldKey of asArray(recipientFields)) {
    const rawKey = String(fieldKey || '').trim();
    const taskFieldAssigneeMeta = parseProcessTaskFieldAssigneeRecipientKey(rawKey);
    if (taskFieldAssigneeMeta) {
      const preResolved = currentRecord?.[rawKey];
      if (preResolved) {
        collectRecipientTargets(preResolved, { directValues: [], userIds, roleIds, groupIds });
        continue;
      }
      const recurrence = currentRecord?.recurrence_info && typeof currentRecord.recurrence_info === 'object'
        ? currentRecord.recurrence_info
        : {};
      const fieldAssignees = getProcessTaskCustomFieldAssigneesFromRecurrence(recurrence);
      const customFields = getProcessTaskCustomFieldsFromRecurrence(recurrence);
      const fieldDef = customFields.find((f: any) => String(f?.key || '').trim() === taskFieldAssigneeMeta.fieldKey) as any;
      const token = fieldAssignees[taskFieldAssigneeMeta.fieldKey]
        || fieldDef?.default_assignee_combo
        || fieldDef?.defaultAssigneeCombo
        || fieldDef?.metadata?.default_assignee_combo
        || '';
      if (token) {
        collectRecipientTargets(token, { directValues: [], userIds, roleIds, groupIds });
      }
      continue;
    }
    const wrappedMeta = parseWorkflowNoteRecipientFieldKey(rawKey);
    const resolvedFieldKey = wrappedMeta?.fieldKey || rawKey;
    const rawValue = await resolveConditionFieldValue(
      resolvedFieldKey,
      currentRecord,
      moduleId,
      context
    );
    const strategy = wrappedMeta?.strategy || inferLegacyNoteRecipientStrategy(moduleId, resolvedFieldKey);
    const normalizedValue = strategy ? normalizeNoteRecipientValuesByStrategy(rawValue, strategy) : rawValue;
    collectRecipientTargets(normalizedValue, { directValues: [], userIds, roleIds, groupIds });
  }

  const directUserIds = Array.from(userIds);
  const directRoleIds = Array.from(roleIds);
  const groupTargets = await resolveChatGroupMentionTargets(Array.from(groupIds));
  groupTargets.forEach((group) => {
    group.userIds.forEach((id) => userIds.add(id));
    group.roleIds.forEach((id) => roleIds.add(id));
  });
  const activeDirectTargets = await filterActiveMentionTargets(supabase, {
    userIds: directUserIds,
    roleIds: directRoleIds,
  });
  const activeSmsTargets = await filterActiveMentionTargets(supabase, {
    userIds: Array.from(userIds),
    roleIds: Array.from(roleIds),
  });
  const activeGroupTargets = await filterActiveGroupMentionTargets(supabase, groupTargets);

  return {
    mentionUserIds: activeDirectTargets.userIds,
    mentionRoleIds: activeDirectTargets.roleIds,
    groupTargets: activeGroupTargets,
    smsMentionUserIds: activeSmsTargets.userIds,
    smsMentionRoleIds: activeSmsTargets.roleIds,
  };
};

export const resolveNoteAttachmentsFromFields = async ({
  currentRecord,
  moduleId,
  attachmentFields,
}: {
  currentRecord: Record<string, any>;
  moduleId: string;
  attachmentFields: any[];
}) => {
  const context: WorkflowEvaluationContext = {
    moduleId,
    relatedRecordCache: new Map(),
    tagsCache: new Map(),
  };
  const attachments: NoteAttachment[] = [];

  for (const fieldKey of asArray(attachmentFields)) {
    const normalizedFieldKey = String(fieldKey || '').trim();
    if (!normalizedFieldKey) continue;
    const rawValue = await resolveConditionFieldValue(
      normalizedFieldKey,
      currentRecord,
      moduleId,
      context
    );
    const fallbackName = buildWorkflowAttachmentFallbackName({
      moduleId,
      currentRecord,
      fieldKey: normalizedFieldKey,
    });
    attachments.push(...normalizeAttachmentObject(rawValue, fallbackName));
  }

  const deduped = new Map<string, NoteAttachment>();
  attachments.forEach((item, index) => {
    const url = String(item?.url || '').trim();
    if (!url) return;
    const name = sanitizeAttachmentName(String(item?.name || '').trim() || `file_${index + 1}`);
    deduped.set(url, {
      name,
      url,
      mimeType: String(item?.mimeType || '').trim() || null,
    });
  });

  return Array.from(deduped.values());
};

const buildAttachmentNameText = (attachments: Array<{ name?: string; url?: string }>) => {
  const lines = (attachments || [])
    .map((item, index) => {
      const name = String(item?.name || `فایل ${index + 1}`).trim() || `فایل ${index + 1}`;
      const url = String(item?.url || '').trim();
      if (!url) return name;
      return `${name}: ${url}`;
    })
    .filter(Boolean);
  if (lines.length === 0) return '';
  return `پیوست‌ها:\n${lines.join('\n')}`;
};

const resolveConfiguredActionValue = async (
  moduleId: string,
  config: Record<string, any>,
  currentRecord: Record<string, any>
) => {
  const valueMode = String(config?.value_mode || 'static');
  if (valueMode === 'from_source' || valueMode === 'from_related') {
    const sourceField = String(config?.source_field || '').trim();
    if (!sourceField) return null;
    const context: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    return resolveConditionFieldValue(sourceField, currentRecord, moduleId, context);
  }
  if (valueMode === 'formula') {
    const expressionConfig = config?.formula_expression_config;
    if (!expressionConfig || typeof expressionConfig !== 'object') return null;
    return evaluateFormulaExpression(expressionConfig, currentRecord || {}).value;
  }
  return config?.value ?? null;
};

const parseWorkflowObject = (value: any): Record<string, any> => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const resolveCurrentTaskIdForNextStageAction = (
  moduleId: string,
  currentRecord: Record<string, any>
) => String(
  currentRecord?.task_id
  || currentRecord?.__task__id
  || (moduleId === 'tasks' ? currentRecord?.id : '')
  || ''
).trim();

const getProcessTransferScope = (
  moduleId: string,
  currentRecord: Record<string, any>
) => {
  const processRunId = String(currentRecord?.process_run_id || '').trim();
  const processGroupId = String(currentRecord?.process_group_id || '').trim();
  const sourceModuleId = String(currentRecord?.source_module_id || (moduleId !== 'tasks' ? moduleId : '') || '').trim();
  const sourceRecordId = String(currentRecord?.source_record_id || (moduleId !== 'tasks' ? currentRecord?.id : '') || '').trim();
  return { processRunId, processGroupId, sourceModuleId, sourceRecordId };
};

const fetchProcessTransferTasks = async (
  moduleId: string,
  currentRecord: Record<string, any>
) => {
  const taskId = resolveCurrentTaskIdForNextStageAction(moduleId, currentRecord);
  const scope = getProcessTransferScope(moduleId, currentRecord);
  const select = 'id, name, status, task_type, assignee_id, assignee_role_id, assignee_type, sort_order, process_group_id, process_run_id, process_run_stage_id, recurrence_info, source_module_id, source_record_id, source_template_id';
  const fetchRows = async (applyScope: (query: any) => any) => {
    let query = supabase
      .from('tasks')
      .select(select);
    query = applyScope(query);
    const { data, error } = await query.order('sort_order', { ascending: true });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  };

  if (scope.processRunId) {
    const rows = await fetchRows((query) => query.eq('process_run_id', scope.processRunId));
    if (rows.some((row) => String(row?.id || '').trim() === taskId)) return rows;
  }

  if (scope.processGroupId) {
    const rows = await fetchRows((query) => query.eq('process_group_id', scope.processGroupId));
    if (rows.some((row) => String(row?.id || '').trim() === taskId)) return rows;
  }

  if (scope.sourceModuleId && scope.sourceRecordId) {
    const rows = await fetchRows((query) => {
      let scoped = query
        .eq('source_module_id', scope.sourceModuleId)
        .eq('source_record_id', scope.sourceRecordId);
      const templateId = String(currentRecord?.source_template_id || '').trim();
      if (templateId) scoped = scoped.eq('source_template_id', templateId);
      return scoped;
    });
    if (rows.some((row) => String(row?.id || '').trim() === taskId)) return rows;
  }

  if (!taskId) return [];
  return fetchRows((query) => query.eq('id', taskId));
};

const resolveNextStageTargetTask = async (
  moduleId: string,
  currentRecord: Record<string, any>,
  offset: 1 | 2
) => {
  const taskId = resolveCurrentTaskIdForNextStageAction(moduleId, currentRecord);
  if (!taskId) return null;

  const rows = await fetchProcessTransferTasks(moduleId, currentRecord);
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => Number(a?.sort_order || 0) - Number(b?.sort_order || 0));
  const currentIndex = sorted.findIndex((row) => String(row?.id || '').trim() === taskId);
  if (currentIndex < 0) return null;
  return sorted[currentIndex + offset] || null;
};

const resolvePreviousStageTargetTask = async (
  moduleId: string,
  currentRecord: Record<string, any>
) => {
  const taskId = resolveCurrentTaskIdForNextStageAction(moduleId, currentRecord);
  if (!taskId) return null;

  const rows = await fetchProcessTransferTasks(moduleId, currentRecord);
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => Number(a?.sort_order || 0) - Number(b?.sort_order || 0));
  const currentIndex = sorted.findIndex((row) => String(row?.id || '').trim() === taskId);
  if (currentIndex <= 0) return null;
  return sorted[currentIndex - 1] || null;
};

const resolveSpecificStageTargetTask = async (
  moduleId: string,
  currentRecord: Record<string, any>,
  targetNodeKey: string,
) => {
  const normalizedNodeKey = String(targetNodeKey || '').trim();
  if (!normalizedNodeKey) return null;
  const rows = await fetchProcessTransferTasks(moduleId, currentRecord);
  return rows.find((row) => {
    const recurrence = parseWorkflowObject(row?.recurrence_info);
    return String(recurrence?.process_node_key || '').trim() === normalizedNodeKey;
  }) || null;
};

const buildAssigneePatch = (value: any) => {
  const raw = Array.isArray(value) ? String(value[0] || '').trim() : String(value || '').trim();
  const match = raw.match(/^(user|role)[:_](.+)$/i);
  if (!match) {
    return {
      assignee_id: raw || null,
      assignee_role_id: null,
      assignee_type: raw ? 'user' : null,
    };
  }
  const id = String(match[2] || '').trim() || null;
  if (String(match[1] || '').toLowerCase() === 'role') {
    return {
      assignee_id: null,
      assignee_role_id: id,
      assignee_type: id ? 'role' : null,
    };
  }
  return {
    assignee_id: id,
    assignee_role_id: null,
    assignee_type: id ? 'user' : null,
  };
};

const isWorkflowAssigneePatchField = (fieldKey: string) => {
  const normalized = String(fieldKey || '').trim();
  return normalized === WORKFLOW_ASSIGNEE_FIELD_KEY || normalized === 'assignee_id';
};

const applyWorkflowPayloadValue = (
  payload: Record<string, any>,
  fieldKey: string,
  value: any
) => {
  const normalizedFieldKey = String(fieldKey || '').trim();
  if (!normalizedFieldKey) return;
  if (isWorkflowAssigneePatchField(normalizedFieldKey)) {
    Object.assign(payload, buildAssigneePatch(value));
    return;
  }
  payload[normalizedFieldKey] = value;
};

const updateNextStageTaskField = async (
  targetTask: Record<string, any>,
  fieldKey: string,
  nextValue: any
) => {
  const normalizedFieldKey = String(fieldKey || '').trim();
  const targetTaskId = String(targetTask?.id || '').trim();
  if (!normalizedFieldKey || !targetTaskId) return;

  const recurrence = parseWorkflowObject(targetTask?.recurrence_info);
  const customFields = getProcessTaskCustomFieldsFromRecurrence(recurrence);
  const isCustomField = customFields.some((field) => String(field?.key || '').trim() === normalizedFieldKey);

  if (isCustomField) {
    const currentValues = mergeProcessTaskCustomFieldValues(
      customFields,
      getProcessTaskCustomFieldValuesFromRecurrence(recurrence)
    );
    const nextRecurrence = {
      ...recurrence,
      [PROCESS_TASK_CUSTOM_FIELDS_KEY]: customFields,
      [PROCESS_TASK_CUSTOM_FIELD_VALUES_KEY]: {
        ...currentValues,
        [normalizedFieldKey]: nextValue,
      },
    };
    const { error } = await supabase
      .from('tasks')
      .update({ recurrence_info: nextRecurrence, updated_at: new Date().toISOString() })
      .eq('id', targetTaskId);
    if (error) throw error;
    targetTask.recurrence_info = nextRecurrence;
    return;
  }

  const patch = normalizedFieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY
    ? buildAssigneePatch(nextValue)
    : { [normalizedFieldKey]: nextValue };
  const { error } = await supabase
    .from('tasks')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', targetTaskId);
  if (error) throw error;
  Object.assign(targetTask, patch);
};

const getCurrentAuthUser = async () => {
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
};

const resolveWorkflowOrgId = async (currentRecord: Record<string, any>) => {
  const fromRecord = String(currentRecord?.org_id || '').trim();
  if (fromRecord) return fromRecord;

  const user = await getCurrentAuthUser();
  if (!user?.id) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .maybeSingle();
  return String(profile?.org_id || '').trim() || null;
};

const resolveWorkflowStoryPublisher = async (
  orgId: string
) => {
  const normalizedOrgId = String(orgId || '').trim();
  if (!normalizedOrgId) {
    throw new Error('org_id برای انتشار استوری مشخص نیست');
  }

  const { data: companyRows, error: companyError } = await supabase
    .from('company_settings')
    .select('logo_url')
    .eq('org_id', normalizedOrgId)
    .limit(1);
  if (companyError) throw companyError;

  return resolveSystemWorkflowStoryPublisher((companyRows || [])[0]?.logo_url || null);
};

const loadProcessTemplateStages = async (templateId: string) => {
  return loadProcessTemplateStagesShared(supabase, templateId);
};

const loadProcessTemplateName = async (templateId: string) => {
  const { data, error } = await supabase
    .from('process_templates')
    .select('name')
    .eq('id', templateId)
    .maybeSingle();
  if (error) return null;
  return String((data as any)?.name || '').trim() || null;
};

const mapTemplateStagesToDraft = (templateId: string, stages: any[], templateName?: string | null) =>
  mapProcessTemplateStagesToDraft(templateId, stages, { templateName });

export const executeWorkflowAction = async (
  action: WorkflowAction,
  moduleId: string,
  currentRecord: Record<string, any>,
  runtimeOptions?: { visitedWorkflowIds?: Set<string> },
) => {
  if (await shouldSkipRecordForAutomation({ moduleId, record: currentRecord })) return;

  const config = action?.config || {};
  if (config.disabled === true) return;

  const errorPolicy = config.error_policy && typeof config.error_policy === 'object' ? config.error_policy : {};
  const policyMode = errorPolicy.mode === 'continue' || errorPolicy.mode === 'retry' ? errorPolicy.mode : 'stop';
  const maxRetries = policyMode === 'retry' ? Math.max(1, Math.min(3, Number(errorPolicy.retries) || 2)) : 0;

  if (action.type === 'condition_branch') {
    const condAll = Array.isArray(config.conditions_all) ? config.conditions_all : [];
    const condAny = Array.isArray(config.conditions_any) ? config.conditions_any : [];
    const matched = await evaluateWorkflowConditions({
      moduleId,
      currentRecord,
      conditionsAll: condAll,
      conditionsAny: condAny,
    });
    const branchActions = matched
      ? (Array.isArray(config.then_actions) ? config.then_actions : [])
      : (Array.isArray(config.else_actions) ? config.else_actions : []);
    for (const childAction of branchActions) {
      await executeWorkflowAction(childAction, moduleId, currentRecord, runtimeOptions);
    }
    return;
  }

  if (action.type === 'switch_branch') {
    const fieldKey = String(config.field || '').trim();
    const cases = Array.isArray(config.cases) ? config.cases : [];
    const context: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    const actualVal = fieldKey
      ? await resolveConditionFieldValue(fieldKey, currentRecord, moduleId, context)
      : undefined;
    const actualStr = String(actualVal ?? '').trim().toLowerCase();
    let matchedCase: any = null;
    for (const caseItem of cases) {
      const hasRouteConditions =
        (Array.isArray(caseItem?.conditions_all) && caseItem.conditions_all.length > 0)
        || (Array.isArray(caseItem?.conditions_any) && caseItem.conditions_any.length > 0);
      if (hasRouteConditions) {
        const passed = await evaluateWorkflowConditions({
          moduleId,
          currentRecord,
          conditionsAll: Array.isArray(caseItem.conditions_all) ? caseItem.conditions_all : [],
          conditionsAny: Array.isArray(caseItem.conditions_any) ? caseItem.conditions_any : [],
        });
        if (passed) { matchedCase = caseItem; break; }
        continue;
      }
      const op = String(caseItem?.operator || 'eq');
      const expectedStr = String(caseItem?.value ?? '').trim().toLowerCase();
      if (op === 'eq' && actualStr === expectedStr) { matchedCase = caseItem; break; }
      if (op === 'neq' && actualStr !== expectedStr) { matchedCase = caseItem; break; }
      if (op === 'contains' && actualStr.includes(expectedStr)) { matchedCase = caseItem; break; }
    }
    const targetActions = matchedCase
      ? (Array.isArray(matchedCase.actions) ? matchedCase.actions : [])
      : (Array.isArray(config.default_actions) ? config.default_actions : []);
    for (const childAction of targetActions) {
      await executeWorkflowAction(childAction, moduleId, currentRecord, runtimeOptions);
    }
    return;
  }

  if (action.type === 'execute_workflow') {
    const targetWorkflowId = String(config.target_workflow_id || '').trim();
    if (!targetWorkflowId) return;
    const visited = new Set(runtimeOptions?.visitedWorkflowIds || []);
    if (visited.has(targetWorkflowId) || visited.size >= 5) {
      console.warn('[workflow] cycle guard prevented recursive execute_workflow:', targetWorkflowId);
      return;
    }
    visited.add(targetWorkflowId);
    const { data: targetWf } = await supabase
      .from('workflows')
      .select('id, module_id, conditions_all, conditions_any, actions, is_active')
      .eq('id', targetWorkflowId)
      .maybeSingle();
    if (!targetWf || !Array.isArray(targetWf.actions)) return;
    if (config.ignore_conditions === false) {
      const passed = await evaluateWorkflowConditions({
        moduleId: String(targetWf.module_id || moduleId),
        currentRecord,
        conditionsAll: Array.isArray(targetWf.conditions_all) ? targetWf.conditions_all : [],
        conditionsAny: Array.isArray(targetWf.conditions_any) ? targetWf.conditions_any : [],
      });
      if (!passed) return;
    }
    for (const childAction of targetWf.actions) {
      await executeWorkflowAction(childAction as WorkflowAction, String(targetWf.module_id || moduleId), currentRecord, { visitedWorkflowIds: visited });
    }
    return;
  }

  void maxRetries;
  void policyMode;

  if (
    action.type === 'activate_next_process_stage'
    || action.type === 'activate_specific_process_stage'
  ) {
    await activateProcessStageAction({
      actionType: action.type,
      config,
      record: currentRecord,
      moduleId,
    });
    return;
  }

  // اکشن چندکانالهٔ جدید فقط یک هماهنگ‌کننده است؛ هر کانال با همان مسیر اجرای
  // آزموده‌شدهٔ قبلی اجرا می‌شود تا قرارداد اکشن‌های موجود تغییر نکند.
  if (action.type === 'send_message') {
    const messageChannels = Array.from(new Set(
      asArray(config.message_channels)
        .map((item) => String(item || '').trim())
        .filter((item) => ['note', 'sms', 'bot_group', 'bot_private', 'instagram', 'whatsapp', 'email'].includes(item)),
    ));
    if (messageChannels.length === 0) return;

    let actionRecord = currentRecord;
    if (config.include_web_form_link === true) {
      const webFormId = String(config.web_form_id || '').trim();
      if (!webFormId) throw new Error('برای درج لینک وب‌فرم/نظرسنجی، ابتدا وب‌فرم را انتخاب کنید.');
      const { data: webFormRow, error: webFormError } = await supabase
        .from('web_forms')
        .select('id, route_slug, target_module_id, is_active')
        .eq('id', webFormId)
        .maybeSingle();
      if (webFormError) throw webFormError;
      if (!webFormRow?.id || webFormRow.is_active !== true) throw new Error('وب‌فرم/نظرسنجی انتخاب‌شده فعال نیست.');
      const relatedModuleId = String(config.web_form_related_module_id || moduleId).trim() || moduleId;
      const processLinks = getProcessLinkMapFromRecord(currentRecord);
      const relatedRecordId = relatedModuleId === moduleId
        ? String(currentRecord?.id || '').trim()
        : String(processLinks?.[relatedModuleId] || '').trim();
      if (!relatedRecordId) throw new Error('رکورد مرتبط برای ساخت لینک وب‌فرم پیدا نشد.');
      const { data: tokenResult, error: tokenError } = await supabase.rpc('create_web_form_link_token', {
        p_web_form_id: webFormId,
        p_target_module_id: String(webFormRow.target_module_id || '').trim() || null,
        p_related_module_id: relatedModuleId,
        p_related_record_id: relatedRecordId,
      });
      if (tokenError) throw tokenError;
      const accessToken = String((tokenResult as any)?.token || '').trim();
      if (!accessToken) throw new Error('لینک امن وب‌فرم ساخته نشد.');
      actionRecord = {
        ...currentRecord,
        web_form_link: await buildWorkflowWebFormUrl(String(webFormRow.route_slug || '').trim(), accessToken),
      };
    }

    const sharedRecipients = {
      recipient_fields: Array.isArray(config.recipient_fields) ? config.recipient_fields : [],
      recipient_assignees: Array.isArray(config.recipient_assignees) ? config.recipient_assignees : [],
    };
    for (const channel of messageChannels) {
      const nestedAction = channel === 'note'
        ? { ...action, type: 'send_note' as const, config: { ...config, ...sharedRecipients, note_text: String(config.message_note || '') } }
        : channel === 'sms'
          ? { ...action, type: 'send_sms' as const, config: { ...config, ...sharedRecipients, message: String(config.message_sms || ''), title: String(config.message_title || ''), manual_numbers: Array.isArray(config.manual_numbers) ? config.manual_numbers : [] } }
          : channel === 'bot_group'
            ? { ...action, type: 'send_bot_message' as const, config: { ...config, ...sharedRecipients, message: String(config.message_bot_group || ''), title: String(config.message_title || ''), bot_recipient_mode: 'group' } }
            : channel === 'bot_private'
              ? { ...action, type: 'send_bot_message' as const, config: { ...config, ...sharedRecipients, message: String(config.message_bot_private || ''), title: String(config.message_title || ''), bot_recipient_mode: 'private' } }
              : channel === 'instagram'
                ? { ...action, type: 'send_instagram_message' as const, config: { ...config, message: String(config.message_instagram || ''), recipient_source: String(config.instagram_recipient_source || 'current_record') } }
                : channel === 'whatsapp'
                  ? { ...action, type: 'send_whatsapp_message' as const, config: { ...config, ...sharedRecipients, message: String(config.message_whatsapp || ''), title: String(config.message_title || ''), manual_numbers: Array.isArray(config.manual_numbers) ? config.manual_numbers : [] } }
                  : { ...action, type: 'send_email' as const, config: { ...config, ...sharedRecipients, subject: String(config.message_title || ''), body: String(config.message_email || '') } };
      await executeWorkflowAction(nestedAction, moduleId, actionRecord);
    }
    return;
  }

  if (action.type === 'run_ai_prompt') {
    const prompt = (await renderWorkflowTemplate(String(config.prompt_template || config.prompt || ''), currentRecord, moduleId)).trim();
    if (!prompt) return;
    const orgId = await resolveWorkflowOrgId(currentRecord);
    const outputMode = String(config.output_mode || 'text').trim();
    const targetModuleId = outputMode === 'update_record'
      ? moduleId
      : String(config.target_module_id || '').trim();
    const allowedFieldKeys = asArray(config.allowed_field_keys).map((item) => String(item || '').trim()).filter(Boolean);
    if (outputMode === 'update_record' && allowedFieldKeys.length === 0) {
      throw new Error('برای ویرایش رکورد با هوش مصنوعی، حداقل یک فیلد مجاز انتخاب کنید.');
    }
    const configuredRecordSchema = config.record_creation_schema
      && String(config.record_creation_schema?.moduleId || '').trim() === targetModuleId
      ? config.record_creation_schema
      : null;
    const recordCreationSchema = (outputMode === 'create_record' || outputMode === 'update_record') && targetModuleId
      ? (configuredRecordSchema || buildAiRecordCreationSchema(targetModuleId, allowedFieldKeys))
      : null;
    const { data, error } = await supabase.functions.invoke('ai-assistant', {
      body: {
        action: outputMode === 'create_record'
          ? 'create_record_from_prompt'
          : outputMode === 'update_record'
            ? 'update_record_from_prompt'
          : outputMode === 'process_operation'
            ? 'process_operation_from_prompt'
            : 'workflow_ai_prompt',
        capability: 'workflow_ai_prompt',
        outputMode,
        autoExecute: true,
        forceNewThread: true,
        message: prompt,
        recordCreation: recordCreationSchema,
        relationFieldKey: config.relation_field_key || null,
        context: {
          mode: 'workflow',
          moduleId,
          recordId: currentRecord?.id ? String(currentRecord.id) : null,
          workflowActionId: (action as any)?.id || null,
        },
      },
    });
    if (error) throw error;
    if ((data as any)?.error) throw new Error(String((data as any).error));
    const answer = String((data as any)?.answer || (data as any)?.message?.content || (data as any)?.content || '').trim();
    if (!orgId || !answer) return;
    await supabase.from('ai_action_logs').insert([{
      org_id: orgId,
      thread_id: (data as any)?.thread?.id || (data as any)?.threadId || null,
      module_id: moduleId,
      record_id: currentRecord?.id ? String(currentRecord.id) : null,
      action_type: 'workflow_ai_prompt',
      status: 'executed',
      proposed_payload: {
        prompt,
        answer,
        workflow_action_id: (action as any)?.id || null,
        require_human_approval: false,
        output_mode: outputMode,
        target_module_id: targetModuleId || null,
      },
      result_payload: {
        source: 'workflow_runtime',
        model: (data as any)?.model || null,
        created_records: Array.isArray((data as any)?.createdRecords) ? (data as any).createdRecords : [],
        updated_records: Array.isArray((data as any)?.updatedRecords) ? (data as any).updatedRecords : [],
      },
      executed_at: new Date().toISOString(),
    }]);

    const actionRecord = {
      ...currentRecord,
      ai_answer: answer,
      ai_created_record_title: Array.isArray((data as any)?.createdRecords) && (data as any).createdRecords[0]?.title
        ? String((data as any).createdRecords[0].title)
        : '',
      ai_updated_record_title: Array.isArray((data as any)?.updatedRecords) && (data as any).updatedRecords[0]?.title
        ? String((data as any).updatedRecords[0].title)
        : '',
    };
    const channelConfigs = config.channel_configs && typeof config.channel_configs === 'object'
      ? config.channel_configs
      : {};
    const deliveryChannels = Array.from(new Set(
      asArray(config.delivery_channels)
        .map((item) => String(item || '').trim().toLowerCase())
        .filter((item) => ['sms', 'email', 'bot', 'note', 'instagram', 'whatsapp'].includes(item))
    ));
    for (const channel of deliveryChannels) {
      if (channel === 'sms') {
        await executeWorkflowAction({
          ...action,
          type: 'send_sms',
          config: { message: '{{ai_answer}}', ...(channelConfigs.sms || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'email') {
        await executeWorkflowAction({
          ...action,
          type: 'send_email',
          config: { subject: 'پیام هوش مصنوعی', body: '{{ai_answer}}', ...(channelConfigs.email || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'bot') {
        await executeWorkflowAction({
          ...action,
          type: 'send_bot_message',
          config: {
            ...(channelConfigs.bot || {}),
            message: '{{ai_answer}}',
            sender_kind: 'ai',
            sender_type: 'ai',
            sender_display_name: 'هوش مصنوعی',
            message_source: 'ai',
            ai_generated: true,
          },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'note') {
        await executeWorkflowAction({
          ...action,
          type: 'send_note',
          config: { note_text: '{{ai_answer}}', ...(channelConfigs.note || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'instagram') {
        await executeWorkflowAction({
          ...action,
          type: 'send_instagram_message',
          config: {
            ...(channelConfigs.instagram || {}),
            recipient_source: 'current_record',
            message: String((channelConfigs.instagram || {}).message || '{{ai_answer}}'),
          },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'whatsapp') {
        await executeWorkflowAction({
          ...action,
          type: 'send_whatsapp_message',
          config: {
            ...(channelConfigs.whatsapp || {}),
            message: String((channelConfigs.whatsapp || {}).message || '{{ai_answer}}'),
            sender_kind: 'ai',
            sender_type: 'ai',
            sender_display_name: 'هوش مصنوعی',
            message_source: 'ai',
            ai_generated: true,
          },
        }, moduleId, actionRecord);
      }
    }
    return;
  }

  if (action.type === 'send_web_form_link') {
    const webFormId = String(config.web_form_id || '').trim();
    if (!webFormId) return;

    const { data: webFormRow, error: webFormError } = await supabase
      .from('web_forms')
      .select('id, route_slug, access_scope, target_module_id, form_type, is_active')
      .eq('id', webFormId)
      .maybeSingle();
    if (webFormError) throw webFormError;
    if (!webFormRow || webFormRow.is_active !== true) return;

    const relatedModuleId = String(config.related_module_id || moduleId || '').trim() || moduleId;
    const processLinks = getProcessLinkMapFromRecord(currentRecord);
    const relatedRecordId = relatedModuleId === moduleId
      ? String(currentRecord?.id || '').trim()
      : String(processLinks?.[relatedModuleId] || '').trim();

    if (config.assign_to_customer_portal === true) {
      const { error } = await supabase.rpc('assign_customer_portal_survey', {
        p_form: webFormId, p_table: relatedModuleId, p_target: relatedRecordId,
      });
      if (error) throw error;
      return;
    }

    const { data: tokenResult, error: tokenError } = await supabase.rpc('create_web_form_link_token', {
      p_web_form_id: webFormId,
      p_target_module_id: String(webFormRow.target_module_id || '').trim() || null,
      p_related_module_id: relatedModuleId || null,
      p_related_record_id: relatedRecordId || null,
    });
    if (tokenError) throw tokenError;

    const accessToken = String((tokenResult as any)?.token || '').trim();
    if (!accessToken) return;

    const webFormLink = await buildWorkflowWebFormUrl(String(webFormRow.route_slug || '').trim(), accessToken);
    const channelConfigs = config.channel_configs && typeof config.channel_configs === 'object'
      ? config.channel_configs
      : {};
    const deliveryChannels = Array.from(
      new Set(
        asArray(config.delivery_channels)
          .map((item) => String(item || '').trim().toLowerCase())
          .filter((item) => ['sms', 'email', 'bot', 'note'].includes(item))
      )
    );
    const actionRecord = { ...currentRecord, web_form_link: webFormLink };

    for (const channel of deliveryChannels) {
      if (channel === 'sms') {
        await executeWorkflowAction({
          ...action,
          type: 'send_sms',
          config: { ...(channelConfigs.sms || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'email') {
        await executeWorkflowAction({
          ...action,
          type: 'send_email',
          config: { ...(channelConfigs.email || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'bot') {
        await executeWorkflowAction({
          ...action,
          type: 'send_bot_message',
          config: { ...(channelConfigs.bot || {}) },
        }, moduleId, actionRecord);
        continue;
      }
      if (channel === 'note') {
        await executeWorkflowAction({
          ...action,
          type: 'send_note',
          config: { ...(channelConfigs.note || {}) },
        }, moduleId, actionRecord);
      }
    }
    return;
  }

  if (action.type === 'send_sms') {
    const messageText = (await renderWorkflowTemplate(String(config.message || ''), currentRecord, moduleId)).trim();
    if (!messageText) return;
    const recipientsFromFields = await resolveCommunicationValuesFromFields({
      currentRecord,
      moduleId,
      recipientFields: asArray(config.recipient_fields),
      recipientAssignees: asArray(config.recipient_assignees),
      channel: 'sms',
    });
    const recipientsManual = asArray(config.manual_numbers)
      .map((phone) => normalizePhone(phone))
      .filter(Boolean);
    const fallbackRecipients =
      recipientsFromFields.length > 0 || recipientsManual.length > 0
        ? []
        : isInactiveProfileRecord(moduleId, currentRecord)
          ? []
          : [currentRecord?.mobile_1, currentRecord?.mobile_2, currentRecord?.phone]
            .map((phone) => normalizePhone(phone))
            .filter(Boolean);
    const recipients = Array.from(
      new Set([...recipientsFromFields, ...recipientsManual, ...fallbackRecipients])
    ).filter(isValidIranMobile);
    if (recipients.length === 0) return;
    await sendSms({
      to: recipients,
      text: messageText,
      moduleId,
      recordId: currentRecord?.id ? String(currentRecord.id) : undefined,
      customerId: moduleId === 'customers' && currentRecord?.id ? String(currentRecord.id) : undefined,
      title: String(config.title || '').trim() || 'ارسال پیامک خودکار',
      senderNumber: String(config.sender_number || '').trim() || undefined,
      metadata: {
        source_type: 'workflow',
        workflow_action_type: 'send_sms',
        workflow_action_id: (action as any)?.id || null,
      },
    });
    return;
  }

  if (action.type === 'send_whatsapp_message') {
    const messageText = (await renderWorkflowTemplate(String(config.message || ''), currentRecord, moduleId)).trim();
    const attachments = await resolveWorkflowMessageAttachments({
      moduleId,
      recordId: currentRecord?.id ? String(currentRecord.id) : null,
      config,
      resolveLegacyFields: (attachmentFields) => resolveNoteAttachmentsFromFields({
        currentRecord,
        moduleId,
        attachmentFields,
      }),
    });
    if (!messageText && attachments.length === 0) return;
    const chats = await resolveWhatsAppRecipientChats({ currentRecord, moduleId, config });
    if (chats.length === 0) return;
    const { data, error } = await supabase.functions.invoke('whatsapp-inbox', {
      body: {
        action: 'send_automated',
        chats,
        text: messageText,
        attachments: attachments.slice(0, 5),
        metadata: {
          source_type: 'workflow',
          workflow_action_type: action.type,
          workflow_action_id: (action as any)?.id || null,
          sender_kind: String(config.sender_kind || '').trim() || 'system',
          sender_type: String(config.sender_type || '').trim() || 'system',
          sender_display_name: String(config.sender_display_name || '').trim() || 'پیام‌های سیستم',
          message_source: String(config.message_source || '').trim() || 'workflow',
          ai_generated: config.ai_generated === true || String(config.sender_kind || '').trim().toLowerCase() === 'ai',
        },
      },
    });
    if (error || data?.error || !data?.accepted) {
      throw new Error(String(data?.error || error?.message || 'ارسال پیام واتساپ ناموفق بود.'));
    }
    return;
  }

  if (action.type === 'send_instagram_message') {
    const message = (await renderWorkflowTemplate(String(config.message || ''), currentRecord, moduleId)).trim();
    const delivery={attachments:config.instagram_attachments || [],requireFollow:config.instagram_require_follow===true,
      followPrompt:await renderWorkflowTemplate(String(config.instagram_follow_prompt || ''),currentRecord,moduleId),
      followPageTitle:config.instagram_follow_page_title,followCheckTitle:config.instagram_follow_check_title};
    const sourceCommentId=moduleId==='instagram_interaction_events'?String(currentRecord.comment_id||''):'';
    const currentConversationId = moduleId === 'instagram_interaction_events'
      ? String(currentRecord?.conversation_id || '').trim()
      : '';
    if (currentConversationId || sourceCommentId) {
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'send_message', conversationId: currentConversationId || undefined,commentId:sourceCommentId || undefined,...delivery,message, showcaseId: String(config.showcase_id || '').trim() || undefined, automated: true } });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'ارسال پیام اینستاگرام ناموفق بود.');
      return;
    }
    const targetValue = config.recipient_source === 'related_record'
      ? currentRecord?.[String(config.related_record_field || '')]
      : currentRecord?.id;
    const targetModuleId = config.recipient_source === 'related_record'
      ? String(config.related_record_module_id || '').trim()
      : moduleId;
    const targetIds = asArray(targetValue)
      .flatMap((value: any) => typeof value === 'object' ? [value?.id, value?.value] : [value])
      .map((value: any) => String(value || '').trim())
      .filter(Boolean);
    if (!targetModuleId || targetIds.length === 0) throw new Error('رکورد مرتبط برای ارسال پیام اینستاگرام پیدا نشد.');
    const { data: linkRows, error: linkError } = await supabase
      .from('instagram_conversation_links')
      .select('conversation_id')
      .eq('target_module_id', targetModuleId)
      .in('target_record_id', targetIds);
    if (linkError) throw linkError;
    const conversationIds = Array.from(new Set((linkRows || []).map((row: any) => String(row?.conversation_id || '').trim()).filter(Boolean)));
    if (conversationIds.length === 0) throw new Error('برای رکورد انتخاب‌شده گفتگوی اینستاگرام متصل پیدا نشد.');
    await Promise.all(conversationIds.map(async (conversationId) => {
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'send_message', conversationId,...delivery,message, showcaseId: String(config.showcase_id || '').trim() || undefined, automated: true } });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'ارسال پیام اینستاگرام ناموفق بود.');
    }));
    return;
  }

  if (action.type === 'reply_instagram_comment') {
    const commentId = moduleId === 'instagram_interaction_events'
      ? String(currentRecord?.comment_id || '').trim()
      : String(config.comment_id || '').trim();
    const message = (await renderWorkflowTemplate(String(config.message || ''), currentRecord, moduleId)).trim();
    if (!commentId) throw new Error('این اقدام فقط برای رویدادِ کامنت قابل اجرا است.');
    if (!message) throw new Error('متن پاسخ به کامنت خالی است.');
    const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'reply_comment', commentId, message, automated: true } });
    if (error || data?.success === false) throw new Error(data?.message || error?.message || 'ارسال پاسخ کامنت ناموفق بود.');
    return;
  }

  if (action.type === 'send_note' || action.type === 'send_note_sms') {
    const recipientConfig = getWorkflowRecipientConfig(config);
    const noteText = (await renderWorkflowTemplate(String(config.note_text || ''), currentRecord, moduleId, { bold: true })).trim();
    const attachments = await resolveWorkflowMessageAttachments({
      moduleId,
      recordId: currentRecord?.id ? String(currentRecord.id) : null,
      config,
      resolveLegacyFields: (attachmentFields) => resolveNoteAttachmentsFromFields({
        currentRecord,
        moduleId,
        attachmentFields,
      }),
    });
    if (!noteText && attachments.length === 0) return;
    const recordId = currentRecord?.id;
    const scope = normalizeNoteScope(moduleId, recordId ? String(recordId) : null);
    if (!scope.hasLinkedRecord) return;
    const recipients = await resolveNoteRecipientsFromFields({
      currentRecord,
      moduleId,
      recipientFields: recipientConfig.recipientFields,
      recipientAssignees: recipientConfig.recipientAssignees,
    });
    const baseMetadata = {
      source_type: 'system',
      notification_surface: 'system_feed',
      requires_action: false,
      workflow_action_type: action.type,
      workflow_action_id: (action as any)?.id || null,
    };
    const [orgId, user] = await Promise.all([
      resolveWorkflowOrgId(currentRecord),
      getCurrentAuthUser(),
    ]);
    const noteIdentity: Record<string, any> = {};
    if (orgId) noteIdentity.org_id = orgId;
    if (user?.id) noteIdentity.author_id = user.id;
    const noteRows: Record<string, any>[] = [];
    const hasDirectRecipients = recipients.mentionUserIds.length > 0 || recipients.mentionRoleIds.length > 0;
    if (!hasDirectRecipients && recipients.groupTargets.length === 0) {
      console.info('Skipped workflow system note without explicit recipients.', {
        workflowActionId: (action as any)?.id || null,
        moduleId: scope.module_id,
        recordId: scope.record_id,
      });
      return;
    }
    if (hasDirectRecipients || recipients.groupTargets.length === 0) {
      noteRows.push({
        ...noteIdentity,
        module_id: scope.module_id,
        record_id: scope.record_id,
        content: serializeNoteContent(noteText, attachments),
        mention_user_ids: recipients.mentionUserIds,
        mention_role_ids: recipients.mentionRoleIds,
        source_type: 'system',
        metadata: baseMetadata,
      });
    }
    recipients.groupTargets.forEach((group) => {
      noteRows.push({
        ...noteIdentity,
        module_id: scope.module_id,
        record_id: scope.record_id,
        content: serializeNoteContent(noteText, attachments),
        mention_user_ids: group.userIds,
        mention_role_ids: group.roleIds,
        source_type: 'system',
        metadata: {
          ...baseMetadata,
          chat_group_id: group.groupId,
        },
      });
    });
    await insertNotesWithFallback(noteRows);
    if (action.type === 'send_note_sms') {
      await sendNoteSmsNotifications({
        authorName: 'سیستم',
        noteText,
        mentionUserIds: recipients.smsMentionUserIds,
        mentionRoleIds: recipients.smsMentionRoleIds,
        moduleId: scope.module_id,
        recordId: scope.record_id,
        title: 'ارسال یادداشت خودکار',
      });
    }
    return;
  }

  if (
    action.type === 'send_bot_message'
    || action.type === 'send_telegram_bot'
    || action.type === 'send_bale_bot'
    || action.type === 'send_rubika_bot'
  ) {
    // پیام یکپارچه بات: پلتفرم از تنظیمات پیش‌فرض counterparty_bot_config خوانده می‌شود
    const rawMessageText = (await renderWorkflowTemplate(String(config.message || ''), currentRecord, moduleId)).trim();
    const attachments = await resolveWorkflowMessageAttachments({
      moduleId,
      recordId: currentRecord?.id ? String(currentRecord.id) : null,
      config,
      resolveLegacyFields: (attachmentFields) => resolveNoteAttachmentsFromFields({
        currentRecord,
        moduleId,
        attachmentFields,
      }),
    });
    if (!rawMessageText && attachments.length === 0) return;
    const externalAttachments = attachments.length > 0
      ? await shortenAttachmentsForExternalShare(attachments, {
          moduleId,
          recordId: currentRecord?.id ? String(currentRecord.id) : null,
          metadata: { source_type: 'workflow', workflow_action_type: 'send_bot_message', workflow_action_id: (action as any)?.id || null },
        })
      : [];
    const titleText = (await renderWorkflowTemplate(String(config.title || ''), currentRecord, moduleId)).trim();
    const botSenderPayload = {
      attachments,
      workflow_action_type: 'send_bot_message',
      workflow_action_id: (action as any)?.id || null,
      source_type: 'workflow',
      sender_kind: String(config.sender_kind || '').trim() || 'system',
      sender_type: String(config.sender_type || '').trim() || 'system',
      sender_display_name: String(config.sender_display_name || '').trim() || 'پیام‌های سیستم',
      message_source: String(config.message_source || '').trim() || 'workflow',
      ai_generated: config.ai_generated === true || String(config.sender_kind || '').trim().toLowerCase() === 'ai',
    };
    const recipientConfig = getWorkflowRecipientConfig(config);
    const configuredRecipientFields = recipientConfig.recipientFields;
    const configuredRecipientAssignees = recipientConfig.recipientAssignees;

    // تعیین پلتفرم برای هر counterparty از counterparty_bot_config
    const resolveChannelForCounterparty = async (
      counterpartyId: string,
      counterpartyType: 'customers' | 'suppliers',
    ): Promise<'rubika' | 'telegram' | 'bale' | null> => {
      const configQuery = supabase
        .from('counterparty_bot_config')
        .select('default_channel, fallback_to_active')
        .eq(counterpartyType === 'customers' ? 'customer_id' : 'supplier_id', counterpartyId)
        .maybeSingle();
      const { data: prefRow, error: configError } = await configQuery;
      if (configError) throw configError;
      const defaultChannel = String(prefRow?.default_channel || '').trim() as WorkflowBotChannel;
      if (!['rubika', 'telegram', 'bale'].includes(defaultChannel)) return null;
      // اگر fallback فعال است، بررسی کن پلتفرم اصلی فعال است یا نه
      const groupQuery = supabase
        .from('counterparty_bot_groups')
        .select('channel_type, status, bot_chat_id')
        .eq(counterpartyType === 'customers' ? 'customer_id' : 'supplier_id', counterpartyId)
        .limit(100);
      const { data: groupRows, error: groupError } = await groupQuery;
      if (groupError) throw groupError;
      const activeForDefault = (groupRows || []).find((r: any) => r.channel_type === defaultChannel && String(r.status || '') === 'active' && String(r.bot_chat_id || '').trim());
      if (activeForDefault) return defaultChannel;
      if (!prefRow?.fallback_to_active) return null;
      const firstActive = (groupRows || []).find((r: any) => String(r.status || '') === 'active' && String(r.bot_chat_id || '').trim());
      return firstActive ? (String(firstActive.channel_type) as 'rubika' | 'telegram' | 'bale') : null;
    };

    // گیرنده ضمنی نداریم: فقط مسئول یا مشتری/تامین‌کننده‌ای که در اکشن انتخاب
    // شده اجرا می‌شود؛ بنابراین پیام یک نقش هرگز به طرف حساب رکورد نشت نمی‌کند.
    const targetMap = new Map<string, { channel: WorkflowBotChannel; chatId: string }>();
    const addTarget = (channel: WorkflowBotChannel, chatId: unknown) => {
      const normalizedChatId = String(chatId || '').trim();
      if (normalizedChatId && !UUID_LIKE_REGEX.test(normalizedChatId)) {
        targetMap.set(`${channel}:${normalizedChatId}`, { channel, chatId: normalizedChatId });
      }
    };

    const directFieldKeys = configuredRecipientFields.filter((fieldKey) => !isCounterpartyRelatedRecipientField(fieldKey));
    const identityRecipientEntries: any[] = [...configuredRecipientAssignees];
    const fieldContext: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    for (const storedFieldKey of directFieldKeys) {
      const wrappedMeta = parseWorkflowNoteRecipientFieldKey(String(storedFieldKey || '').trim());
      const resolvedFieldKey = wrappedMeta?.fieldKey || String(storedFieldKey || '').trim();
      const explicitChannel = getWorkflowRecipientFieldBotChannel(storedFieldKey);
      if (explicitChannel) {
        const values = await resolveCommunicationValuesFromFields({
          currentRecord,
          moduleId,
          recipientFields: [resolvedFieldKey],
          recipientAssignees: [],
          channel: explicitChannel,
        });
        values.forEach((chatId) => addTarget(explicitChannel, chatId));
        continue;
      }
      const rawValue = await resolveConditionFieldValue(resolvedFieldKey, currentRecord, moduleId, fieldContext);
      const strategy = wrappedMeta?.strategy || inferLegacyNoteRecipientStrategy(moduleId, resolvedFieldKey);
      const normalizedValue = strategy ? normalizeNoteRecipientValuesByStrategy(rawValue, strategy) : rawValue;
      identityRecipientEntries.push(...asArray(normalizedValue));
    }

    const assigneeTargets = await resolveUnifiedAssigneeBotTargets(identityRecipientEntries);
    assigneeTargets.forEach((target) => addTarget(target.channel, target.chatId));

    const counterpartyTargets = await resolveConfiguredCounterpartyRecipients({
      currentRecord,
      moduleId,
      recipientFields: configuredRecipientFields,
    });
    for (const target of counterpartyTargets) {
      const channel = await resolveChannelForCounterparty(target.id, target.counterpartyType);
      if (!channel) continue;
      const chatIds = await resolveCounterpartyBotGroupChatIds(
        channel,
        target.counterpartyType === 'customers' ? [target.id] : [],
        target.counterpartyType === 'suppliers' ? [target.id] : [],
      );
      chatIds.forEach((chatId) => addTarget(channel, chatId));
    }

    for (const channel of WORKFLOW_BOT_CHANNEL_PRIORITY) {
      const channelTargets = Array.from(targetMap.values()).filter((target) => target.channel === channel);
      if (channelTargets.length === 0) continue;
      const fallbackText = externalAttachments.length > 0
        ? [rawMessageText, buildAttachmentNameText(externalAttachments)].filter(Boolean).join('\n')
        : undefined;
      const messageText = rawMessageText || (attachments.length > 0 ? 'پیوست ارسال شد' : '');
      const recipients = channelTargets.map((target) => target.chatId);
      const groupRows = await resolveCounterpartyBotGroupsByChatIds(channel, recipients);
      const groupChatIds = new Set(groupRows.map((group: any) => String(group?.bot_chat_id || '').trim()).filter(Boolean));
      const recipientMode = String(config.bot_recipient_mode || '').trim();
      const handledChatIds = new Set<string>();
      if (recipientMode !== 'private') for (const group of groupRows) {
        const groupChatId = String(group?.bot_chat_id || '').trim();
        if (!groupChatId || handledChatIds.has(groupChatId)) continue;
        handledChatIds.add(groupChatId);
        await sendCounterpartyBotGroupMessage({ group, text: messageText, fallbackText, attachments, payload: botSenderPayload, extraPayload: botSenderPayload, messageType: attachments.length > 0 ? 'file' : 'text' });
      }
      const privateRecipients = recipientMode === 'group'
        ? []
        : recipients.filter((recipient) => !handledChatIds.has(recipient) && !groupChatIds.has(recipient));
      for (const chatId of privateRecipients) {
        await sendBotMessageViaGateway({ channel, chatId, text: messageText, attachments, fallbackText, extraPayload: botSenderPayload, title: titleText || undefined, moduleId, recordId: currentRecord?.id ? String(currentRecord.id) : undefined });
      }
    }
    return;
  }

  if (action.type === 'send_email') {
    const subject = (await renderWorkflowTemplate(String(config.subject || ''), currentRecord, moduleId)).trim();
    const body = (await renderWorkflowTemplate(String(config.body || ''), currentRecord, moduleId)).trim();
    if (!subject && !body) return;
    const manuals = asArray(config.manual_emails).map((v) => String(v || '').trim()).filter(Boolean);
    const fromFields = isInactiveProfileRecord(moduleId, currentRecord)
      ? []
      : asArray(config.recipient_fields).flatMap((fieldKey) => {
        const val = currentRecord?.[String(fieldKey || '').trim()];
        return Array.isArray(val) ? val.map(String) : [String(val || '')];
      }).filter(Boolean);
    const to = Array.from(new Set([...manuals, ...fromFields])).filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
    if (to.length === 0) return;
    await sendEmailViaGateway({ to, subject, body, moduleId, recordId: currentRecord?.id ? String(currentRecord.id) : undefined });
    return;
  }

  if (action.type === 'send_to_next_stages') {
    const fieldMeta = parseProcessNextStageFieldKey(String(config.field || '').trim());
    if (!fieldMeta) return;
    const targetTask = await resolveNextStageTargetTask(moduleId, currentRecord, fieldMeta.offset);
    if (!targetTask) return;
    const nextValue = await resolveConfiguredActionValue(moduleId, config, currentRecord);
    await updateNextStageTaskField(targetTask, fieldMeta.fieldKey, nextValue);
    return;
  }

  if (action.type === 'send_to_specific_stage') {
    const fieldMeta = parseProcessNextStageFieldKey(String(config.field || '').trim());
    const fieldKey = fieldMeta?.fieldKey || String(config.field || '').trim();
    const targetTask = await resolveSpecificStageTargetTask(
      moduleId,
      currentRecord,
      String(config.stage_node_key || '').trim(),
    );
    if (!fieldKey || !targetTask) return;
    const nextValue = await resolveConfiguredActionValue(moduleId, config, currentRecord);
    await updateNextStageTaskField(targetTask, fieldKey, nextValue);
    return;
  }

  if (action.type === 'lock_record') {
    const targetScope = String(config.target_scope || 'current_record').trim();
    let targetModuleId = moduleId;
    let targetRecordId = String(currentRecord?.id || '').trim();

    if (targetScope === 'related_record') {
      const relationFieldKey = String(config.relation_field_key || '').trim();
      const processLinkedMeta = parseProcessLinkedFieldKey(relationFieldKey);
      if (processLinkedMeta) {
        const processLinks = getProcessLinkMapFromRecord(currentRecord);
        targetModuleId = processLinkedMeta.moduleId;
        targetRecordId = String(processLinks?.[processLinkedMeta.moduleId] || currentRecord?.[relationFieldKey] || '').trim();
      } else {
        const relationField = (MODULES[moduleId]?.fields || []).find((field: any) => String(field?.key || '').trim() === relationFieldKey) as any;
        const relationModuleId = String(relationField?.relationConfig?.targetModule || '').trim();
        const relationRecordId = String(currentRecord?.[relationFieldKey] || '').trim();
        targetModuleId = relationModuleId;
        targetRecordId = relationRecordId;
      }
    } else if (targetScope === 'process_current_task') {
      targetModuleId = 'tasks';
      targetRecordId = resolveCurrentTaskIdForNextStageAction(moduleId, currentRecord);
    } else if (targetScope === 'process_previous_task') {
      const targetTask = await resolvePreviousStageTargetTask(moduleId, currentRecord);
      targetModuleId = 'tasks';
      targetRecordId = String(targetTask?.id || '').trim();
    } else if (targetScope === 'process_specific_task') {
      const targetTask = await resolveSpecificStageTargetTask(
        moduleId,
        currentRecord,
        String(config.stage_node_key || '').trim(),
      );
      targetModuleId = 'tasks';
      targetRecordId = String(targetTask?.id || '').trim();
    }

    if (!targetModuleId || !targetRecordId) return;
    const renderedReason = (await renderWorkflowTemplate(String(config.reason || ''), currentRecord, moduleId)).trim();
    await lockRecord({
      moduleId: targetModuleId,
      recordId: targetRecordId,
      reason: renderedReason || null,
      sourceType: String(config.source_type || '').trim() === 'process_automation' ? 'process_automation' : 'workflow',
      sourceId: String(action.id || '').trim() || null,
    });
    return;
  }

  if (action.type === 'request_approval') {
    const targetScope = String(config.target_scope || 'current_record').trim();
    let targetModuleId = moduleId;
    let targetRecordId = String(currentRecord?.id || '').trim();

    if (targetScope === 'related_record') {
      const relationFieldKey = String(config.relation_field_key || '').trim();
      const processLinkedMeta = parseProcessLinkedFieldKey(relationFieldKey);
      if (processLinkedMeta) {
        const processLinks = getProcessLinkMapFromRecord(currentRecord);
        targetModuleId = processLinkedMeta.moduleId;
        targetRecordId = String(processLinks?.[processLinkedMeta.moduleId] || currentRecord?.[relationFieldKey] || '').trim();
      } else {
        const relationField = (MODULES[moduleId]?.fields || []).find((field: any) => String(field?.key || '').trim() === relationFieldKey) as any;
        targetModuleId = String(relationField?.relationConfig?.targetModule || config.relation_module_id || '').trim();
        targetRecordId = String(currentRecord?.[relationFieldKey] || '').trim();
      }
    } else if (targetScope === 'process_current_task') {
      targetModuleId = 'tasks';
      targetRecordId = resolveCurrentTaskIdForNextStageAction(moduleId, currentRecord);
    } else if (targetScope === 'process_previous_task') {
      const targetTask = await resolvePreviousStageTargetTask(moduleId, currentRecord);
      targetModuleId = 'tasks';
      targetRecordId = String(targetTask?.id || '').trim();
    } else if (targetScope === 'process_specific_task') {
      const targetTask = await resolveSpecificStageTargetTask(
        moduleId,
        currentRecord,
        String(config.stage_node_key || '').trim(),
      );
      targetModuleId = 'tasks';
      targetRecordId = String(targetTask?.id || '').trim();
    }

    if (!targetModuleId || !targetRecordId) return;

    const evalContext: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    const resolveApprovalTargetsFromConfig = async (staticList: any, fieldKeys: any): Promise<RecordApprovalTarget[]> => {
      const directTokens: string[] = [];
      const collected: RecordApprovalTarget[] = parseIdentityTokensToApprovalTargets(staticList);
      for (const fieldKey of asArray(fieldKeys)) {
        const rawKey = String(fieldKey || '').trim();
        if (!rawKey) continue;
        const rawValue = await resolveConditionFieldValue(rawKey, currentRecord, moduleId, evalContext);
        if (Array.isArray(rawValue)) {
          rawValue.forEach((v) => directTokens.push(String(v || '')));
        } else if (rawValue) {
          directTokens.push(String(rawValue));
        }
      }
      const userIds = new Set<string>();
      const roleIds = new Set<string>();
      const groupIds = new Set<string>();
      collectRecipientTargets(directTokens, { directValues: [], userIds, roleIds, groupIds });
      if (groupIds.size > 0) {
        await expandChatGroupsToMentionTargets(Array.from(groupIds), userIds, roleIds);
      }
      const merged = new Map<string, RecordApprovalTarget>();
      collected.forEach((item) => merged.set(`${item.type}:${item.id}`, item));
      userIds.forEach((id) => merged.set(`user:${id}`, { type: 'user', id }));
      roleIds.forEach((id) => merged.set(`role:${id}`, { type: 'role', id }));
      return Array.from(merged.values());
    };

    const approverTargets = await resolveApprovalTargetsFromConfig(config.approver_assignees, config.approver_fields);
    if (approverTargets.length === 0) return;

    const overrideManagerTargets = await resolveApprovalTargetsFromConfig(
      config.override_manager_assignees,
      config.override_manager_fields,
    );
    const renderedReason = (await renderWorkflowTemplate(String(config.reason || ''), currentRecord, moduleId)).trim();
    const allowEditWhilePending = Boolean(config.allow_edit_while_pending);
    const editMode = allowEditWhilePending
      ? (String(config.edit_mode || 'role_based') === 'specific_fields' ? 'specific_fields' : 'role_based')
      : 'disabled';

    await requestRecordApproval({
      moduleId: targetModuleId,
      recordId: targetRecordId,
      approverTargets,
      overrideManagerTargets: overrideManagerTargets.length > 0 ? overrideManagerTargets : approverTargets,
      decisionMode: config.decision_mode === 'all_approvers' ? 'all_approvers' : 'first_response',
      editMode,
      editableFields: editMode === 'specific_fields' && Array.isArray(config.editable_fields)
        ? config.editable_fields.map((f: any) => String(f || '').trim()).filter(Boolean)
        : [],
      requestReason: renderedReason || null,
      sourceType: String(config.source_type || '').trim() === 'process_automation' ? 'process_automation' : 'workflow',
      sourceId: String(action.id || '').trim() || null,
      onApproveActions: Array.isArray(config.on_approve_actions) ? config.on_approve_actions : [],
      onRejectActions: Array.isArray(config.on_reject_actions) ? config.on_reject_actions : [],
      requireRejectNote: config.require_reject_note !== false,
    });
    return;
  }

  if (action.type === 'update_record') {
    const fieldKey = String(config.field || '').trim();
    if (!fieldKey || !currentRecord?.id) return;
    const nextValue = await resolveConfiguredActionValue(moduleId, config, currentRecord);
    const processLinkedMeta = parseProcessLinkedFieldKey(fieldKey);
    const patchFieldKey = processLinkedMeta?.targetFieldKey || fieldKey;
    const processLinks = getProcessLinkMapFromRecord(currentRecord);
    const targetModuleId = processLinkedMeta?.moduleId || moduleId;
    const targetRecordId = processLinkedMeta
      ? String(processLinks?.[processLinkedMeta.moduleId] || '').trim()
      : String(currentRecord.id || '').trim();
    if (!targetRecordId) return;

    const user = await getCurrentAuthUser();
    const patch = { updated_at: new Date().toISOString() } as Record<string, any>;
    applyWorkflowPayloadValue(patch, patchFieldKey, nextValue);
    if (user?.id) patch.updated_by = user.id;
    const { error } = await supabase
      .from(getModuleTable(targetModuleId))
      .update(patch)
      .eq('id', targetRecordId);
    if (error) throw error;
    currentRecord[fieldKey] = nextValue;
    Object.assign(currentRecord, patch);
    return;
  }

  if (action.type === 'update_related_record') {
    const configuredModuleId = String(config.target_module_id || '').trim();
    const moduleFieldKey = String(config.target_module_id_field || 'source_module_id').trim();
    const targetModuleId = configuredModuleId || String(currentRecord?.[moduleFieldKey] || '').trim();
    const recordIdFieldKey = String(config.target_record_id_field || 'source_record_id').trim();
    const targetRecordId = String(currentRecord?.[recordIdFieldKey] || '').trim();
    const targetFieldKey = String(config.field || '').trim();
    if (!targetModuleId || !MODULES[targetModuleId] || !targetRecordId || !targetFieldKey) return;
    const targetField = (MODULES[targetModuleId]?.fields || []).find((field) => field.key === targetFieldKey);
    if (!targetField || targetField.readonly === true || targetField.nature === 'system') return;

    const nextValue = await resolveConfiguredActionValue(moduleId, config, currentRecord);
    const user = await getCurrentAuthUser();
    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (!orgId) throw new Error('سازمان رکورد مرتبط برای ویرایش مشخص نیست.');
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    applyWorkflowPayloadValue(patch, targetFieldKey, nextValue);
    if (user?.id) patch.updated_by = user.id;
    const { error } = await supabase
      .from(getModuleTable(targetModuleId))
      .update(patch)
      .eq('id', targetRecordId)
      .eq('org_id', orgId);
    if (error) throw error;
    return;
  }

  if (action.type === 'create_related_record') {
    const targetModuleId = String(config.target_module_id || '').trim();
    const sourceModuleId = String(config.source_module_id || '').trim() || moduleId;
    const processLinks = getProcessLinkMapFromRecord(currentRecord);
    const sourceRecordId = sourceModuleId === moduleId
      ? String(currentRecord?.id || '').trim()
      : String(processLinks?.[sourceModuleId] || '').trim();
    const relationFieldKey = String(
      config.relation_field_key
      || (targetModuleId === 'tasks' ? 'source_record_id' : '')
    ).trim();
    const mappings = Array.isArray(config.field_mappings) ? config.field_mappings : [];
    const mappingContext: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    const relationFieldMapping = targetModuleId !== 'tasks'
      ? mappings.find((mapping: any) => String(mapping?.field || '').trim() === relationFieldKey)
      : null;
    const mappedRelationRecordId = relationFieldMapping
      ? String(
        relationFieldMapping?.mode === 'from_source' || relationFieldMapping?.mode === 'from_related'
          ? await resolveConditionFieldValue(String(relationFieldMapping?.source_field || '').trim(), currentRecord, moduleId, mappingContext)
          : relationFieldMapping?.mode === 'formula'
            ? relationFieldMapping?.formula_expression_config && typeof relationFieldMapping.formula_expression_config === 'object'
              ? evaluateFormulaExpression(relationFieldMapping.formula_expression_config, currentRecord || {}).value
              : null
            : relationFieldMapping?.value ?? ''
      ).trim()
      : '';
    const relationRecordId = mappedRelationRecordId || sourceRecordId;
    if (!targetModuleId || !relationFieldKey || !relationRecordId || (targetModuleId === 'tasks' && !sourceRecordId)) return;

    const user = await getCurrentAuthUser();
    const payload: Record<string, any> = {
      [relationFieldKey]: relationRecordId,
    };
    if (targetModuleId === 'tasks') {
      Object.assign(payload, buildTaskSourceInitialValues(sourceModuleId, sourceRecordId));
    }

    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (orgId) payload.org_id = orgId;
    if (user?.id) {
      payload.created_by = user.id;
      payload.updated_by = user.id;
    }

    for (const mapping of mappings) {
      const targetField = String(mapping?.field || '').trim();
      if (!targetField || targetField === relationFieldKey) continue;
      if (mapping?.mode === 'from_source' || mapping?.mode === 'from_related') {
        const sourceField = String(mapping?.source_field || '').trim();
        applyWorkflowPayloadValue(payload, targetField, sourceField
          ? await resolveConditionFieldValue(sourceField, currentRecord, moduleId, mappingContext)
          : null);
        continue;
      }
      if (mapping?.mode === 'formula') {
        applyWorkflowPayloadValue(payload, targetField, mapping?.formula_expression_config && typeof mapping.formula_expression_config === 'object'
          ? evaluateFormulaExpression(mapping.formula_expression_config, currentRecord || {}).value
          : null);
        continue;
      }
      applyWorkflowPayloadValue(payload, targetField, mapping?.value ?? null);
    }

    if (supportsSystemCode(targetModuleId) && !payload.system_code) {
      payload.system_code = await buildClientFallbackSystemCode(supabase, targetModuleId, getModuleTable(targetModuleId), { orgId: orgId ?? undefined });
    }

    const { data: insertedRecord, error } = await supabase
      .from(getModuleTable(targetModuleId))
      .insert(payload)
      .select('id')
      .maybeSingle();
    if (error) throw error;

    if (targetModuleId === 'tasks' && insertedRecord?.id) {
      await copyRecordFilesToTask({
        sourceModuleId,
        sourceRecordId,
        targetTaskId: String(insertedRecord.id),
        orgId,
        userId: user?.id || null,
      });
    }
    return;
  }

  if (action.type === 'create_standalone_record') {
    const targetModuleId = String(config.target_module_id || '').trim();
    if (!targetModuleId) return;

    const user = await getCurrentAuthUser();
    const payload: Record<string, any> = {};

    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (orgId) payload.org_id = orgId;
    if (user?.id) {
      payload.created_by = user.id;
      payload.updated_by = user.id;
    }

    const mappings = Array.isArray(config.field_mappings) ? config.field_mappings : [];
    const mappingContext: WorkflowEvaluationContext = {
      moduleId,
      relatedRecordCache: new Map(),
      tagsCache: new Map(),
    };
    for (const mapping of mappings) {
      const targetField = String(mapping?.field || '').trim();
      if (!targetField) continue;
      if (mapping?.mode === 'from_source' || mapping?.mode === 'from_related') {
        const sourceField = String(mapping?.source_field || '').trim();
        applyWorkflowPayloadValue(payload, targetField, sourceField
          ? await resolveConditionFieldValue(sourceField, currentRecord, moduleId, mappingContext)
          : null);
        continue;
      }
      if (mapping?.mode === 'formula') {
        applyWorkflowPayloadValue(payload, targetField, mapping?.formula_expression_config && typeof mapping.formula_expression_config === 'object'
          ? evaluateFormulaExpression(mapping.formula_expression_config, currentRecord || {}).value
          : null);
        continue;
      }
      applyWorkflowPayloadValue(payload, targetField, mapping?.value ?? null);
    }

    if (supportsSystemCode(targetModuleId) && !payload.system_code) {
      payload.system_code = await buildClientFallbackSystemCode(supabase, targetModuleId, getModuleTable(targetModuleId), { orgId: orgId ?? undefined });
    }

    const { error } = await supabase.from(getModuleTable(targetModuleId)).insert(payload);
    if (error) throw error;
    return;
  }

  if (action.type === 'copy_process_template') {
    const templateId = String(config.template_id || '').trim();
    if (!templateId || !currentRecord?.id) return;

    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (!orgId) {
      throw new Error('org_id برای کپی الگوی فرآیند مشخص نیست');
    }

    const { data: processRunId, error: runError } = await supabase.rpc('create_process_run_from_template', {
      p_org_id: orgId,
      p_template_id: templateId,
      p_module_id: moduleId,
      p_record_id: currentRecord.id,
      p_process_name: null,
      p_copied_mode: 'auto',
    });
    if (!runError) {
      Object.assign(currentRecord, {
        process_template_id: templateId,
        process_run_id: String(processRunId || '').trim() || undefined,
      });
      return;
    }

    const draftFieldKey = resolveWorkflowProcessDraftFieldKey(moduleId);
    if (!draftFieldKey) throw runError;

    const [stages, templateName] = await Promise.all([
      loadProcessTemplateStages(templateId),
      loadProcessTemplateName(templateId),
    ]);
    const user = await getCurrentAuthUser();
    const patch = {
      process_template_id: templateId,
      [draftFieldKey]: mapTemplateStagesToDraft(templateId, stages, templateName),
    } as Record<string, any>;
    if (user?.id) patch.updated_by = user.id;

    const { error } = await supabase
      .from(getModuleTable(moduleId))
      .update(patch)
      .eq('id', currentRecord.id);
    if (error) throw error;

    Object.assign(currentRecord, patch);
    return;
  }

  if (action.type === 'publish_story') {
    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (!orgId) {
      throw new Error('org_id برای انتشار استوری مشخص نیست');
    }

    const content = (await renderWorkflowTemplate(
      String(config.content || config.text_template || ''),
      currentRecord,
      moduleId
    )).trim();
    if (!content) return;

    const publisher = await resolveWorkflowStoryPublisher(orgId);

    const expiresHoursRaw = config.expires_hours;
    const expiresHours = expiresHoursRaw === null || expiresHoursRaw === undefined || expiresHoursRaw === ''
      ? null
      : Number(expiresHoursRaw);
    const expiresAt = Number.isFinite(expiresHours as number) && Number(expiresHours) > 0
      ? new Date(Date.now() + Number(expiresHours) * 60 * 60 * 1000).toISOString()
      : null;

    const slide = {
      id: crypto.randomUUID(),
      type: 'gradient',
      gradient_key: String(config.gradient_key || 'brand_indigo').trim() || 'brand_indigo',
      text_layers: [{
        id: crypto.randomUUID(),
        content,
        x: 50,
        y: 50,
        font_size: 18,
        color: '#FFFFFF',
        align: 'center',
        bold: false,
      }],
      duration_ms: 5000,
    };

    const { error } = await supabase.rpc('create_workflow_org_story', {
      p_org_id: orgId,
      p_creator_id: publisher.creatorId,
      p_creator_name: publisher.creatorName,
      p_creator_avatar: publisher.creatorAvatar,
      p_slides: [slide],
      p_is_org_wide: config.is_org_wide !== false,
      p_viewer_user_ids: asArray(config.viewer_user_ids).map((id) => String(id || '').trim()).filter(Boolean),
      p_viewer_role_ids: asArray(config.viewer_role_ids).map((id) => String(id || '').trim()).filter(Boolean),
      p_mention_user_ids: asArray(config.mention_user_ids).map((id) => String(id || '').trim()).filter(Boolean),
      p_mention_role_ids: [],
      p_expires_at: expiresAt,
      p_is_saas_wide: false,
      p_is_saas_admins_only: false,
    });
    if (error) throw error;
    return;
  }

  if (action.type === 'execute_process') {
    const templateId = String(config.template_id || '').trim();
    if (!templateId || !currentRecord?.id) return;

    const orgId = await resolveWorkflowOrgId(currentRecord);
    if (!orgId) {
      throw new Error('org_id for process execution is missing');
    }

    const { data: processRunId, error } = await supabase.rpc('create_process_run_from_template', {
      p_org_id: orgId,
      p_template_id: templateId,
      p_module_id: moduleId,
      p_record_id: currentRecord.id,
      p_process_name: null,
      p_copied_mode: 'auto',
    });
    if (error) throw error;
    const normalizedProcessRunId = String(processRunId || '').trim();
    if (normalizedProcessRunId) {
      const selectedNodeKeys = Array.from(new Set(
        (Array.isArray(config?.selected_stage_node_keys) ? config.selected_stage_node_keys : [])
          .map((value: any) => String(value || '').trim())
          .filter(Boolean),
      ));
      if (String(config?.process_execution_mode || '').trim() === 'selected_stages') {
        if (selectedNodeKeys.length > 0) {
          await activateProcessRunNodes({ processRunId: normalizedProcessRunId, nodeKeys: selectedNodeKeys });
        }
      } else {
        await activateInitialProcessRunNodes({ processRunId: normalizedProcessRunId });
      }
    }
  }
};

export const executeApprovalFollowUpWorkflowActions = async ({
  moduleId,
  recordId,
  actions,
  approval,
}: {
  moduleId: string;
  recordId: string;
  actions: WorkflowAction[];
  approval: RecordApprovalState;
}) => {
  if (!moduleId || !recordId || !Array.isArray(actions) || actions.length === 0) return;
  const tableName = MODULES[moduleId]?.table || moduleId;
  const { data: latestRecord } = await supabase
    .from(tableName as any)
    .select('*')
    .eq('id', recordId)
    .maybeSingle();

  const contextRecord: Record<string, any> = {
    ...(latestRecord && typeof latestRecord === 'object' ? latestRecord : { id: recordId }),
    approval_status: approval.status || '',
    approval_note: approval.decisionNote || '',
    approval_round: approval.roundNumber,
  };

  for (const subAction of actions) {
    if (!subAction || !subAction.type) continue;
    try {
      await executeWorkflowAction(subAction, moduleId, contextRecord);
    } catch (err) {
      console.warn('Approval follow-up action failed:', subAction.type, err);
    }
  }
};

export const runWorkflowsForEvent = async ({
  moduleId,
  event,
  currentRecord,
  previousRecord = null,
}: RunWorkflowArgs) => {
  // Workflow execution is intentionally server-side. The database trigger
  // records the persisted mutation in workflow_event_queue; this compatibility
  // entry point remains async so existing save paths never block the UI.
  void moduleId;
  void event;
  void currentRecord;
  void previousRecord;
};
