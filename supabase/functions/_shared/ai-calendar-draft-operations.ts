import { CALENDAR_CONTENT_TYPES, normalizeCalendarSchedule } from './ai-content-calendar.ts';
import { buildCalendarPresetStages, type CalendarPreset } from './content-calendar-presets.ts';

const FIELD_DEFINITIONS = 'process_task_custom_fields';
const FIELD_VALUES = 'process_task_custom_field_values';
const object = (value: any): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

export const calendarDraftFields = (draft: Record<string, any>): Array<{ key: string; type: string; label: string }> => {
  const definitions = draft[FIELD_DEFINITIONS] ?? draft.metadata?.[FIELD_DEFINITIONS] ?? draft.recurrence_info?.[FIELD_DEFINITIONS];
  if (!Array.isArray(definitions)) return [];
  return definitions.filter((field) => typeof field?.key === 'string' &&
    /^[a-zA-Z0-9_]{1,80}$/.test(field.key) && ['text', 'long_text', 'number', 'checkbox', 'link', 'date'].includes(field.type))
    .map((field) => ({ key: field.key, type: field.type, label: String(field.labels?.fa || field.labelFa || field.key) }));
};

export const calendarDraftValues = (draft: Record<string, any>) => ({
  ...object(draft.metadata?.[FIELD_VALUES]),
  ...object(draft.recurrence_info?.[FIELD_VALUES]),
  ...object(draft[FIELD_VALUES]),
});

export const validateCalendarFieldValues = (draft: Record<string, any>, raw: any) => {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('مقادیر فیلدهای اختصاصی معتبر نیستند.');
  const fields = new Map(calendarDraftFields(draft).map((field) => [field.key, field]));
  return Object.fromEntries(Object.entries(raw).map(([key, input]) => {
    const field = fields.get(key);
    if (!field) throw new Error('یکی از فیلدهای اختصاصی در مرحلهٔ انتخابی وجود ندارد.');
    if (input === null) return [key, null];
    const value = typeof input === 'string' ? input.trim() : input;
    const valid = field.type === 'number' ? typeof value === 'number' && Number.isFinite(value)
      : field.type === 'checkbox' ? typeof value === 'boolean'
      : typeof value === 'string' && value.length <= (field.type === 'long_text' ? 4000 : 500)
        && (field.type !== 'link' || /^https?:\/\/[^\s]+$/i.test(value))
        && (field.type !== 'date' || /^\d{4}-\d{2}-\d{2}$/.test(value)
          && new Date(value).toJSON()?.slice(0, 10) === value);
    if (!valid) throw new Error(`مقدار فیلد «${field.label}» معتبر نیست.`);
    return [key, value];
  }));
};

export const buildAiCalendarPresetDrafts = (operation: any, calendarId: string, preset: CalendarPreset) => {
  const schedule = normalizeCalendarSchedule(operation);
  if (preset.contentType !== schedule.content_type || operation.template_id || operation.template_stage_id) {
    throw new Error('نوع محتوا و الگوی آماده با هم سازگار نیستند.');
  }
  if (operation.stage_values != null && (typeof operation.stage_values !== 'object' || Array.isArray(operation.stage_values))) {
    throw new Error('مقادیر مرحله‌های الگو معتبر نیستند.');
  }
  const customByStage = object(operation.stage_values);
  if (Object.keys(customByStage).some((key) => !preset.stages.some((stage) => stage.key === key))) {
    throw new Error('مرحلهٔ اختصاصی در الگوی انتخابی پیدا نشد.');
  }
  return buildCalendarPresetStages({
    preset, calendarId, groupId: operation.draft_id,
    startDate: `${schedule.start_date}+03:30`, dueDate: `${schedule.due_date}+03:30`, name: schedule.name,
  }).map((draft, index) => {
    const values = validateCalendarFieldValues(draft, customByStage[preset.stages[index].key]);
    return {
      ...draft,
      [FIELD_VALUES]: values,
      metadata: { ...draft.metadata, [FIELD_VALUES]: values },
    };
  });
};

export const buildAiCalendarDraftUpdate = (current: Record<string, any>, operation: any) => {
  const title = String(operation.name ?? current.stage_name ?? current.name ?? '').trim();
  const type = operation.content_type ?? current.content_type ?? current.metadata?.content_type;
  if (!title || title.length > 160) throw new Error('عنوان پیش‌نویس معتبر نیست.');
  if (operation.content_type !== undefined && !CALENDAR_CONTENT_TYPES.some(({ value }) => value === type)) {
    throw new Error('نوع محتوای پیش‌نویس معتبر نیست.');
  }
  const start = operation.start_date ?? current.start_date;
  const due = operation.due_date ?? current.due_date;
  const validTime = (value: unknown) => typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value) &&
    Number.isFinite(Date.parse(`${value}+03:30`)) &&
    new Date(`${value.slice(0, 10)}T00:00:00Z`).toJSON()?.slice(0, 10) === value.slice(0, 10);
  if ((operation.start_date !== undefined && !validTime(start)) || (operation.due_date !== undefined && !validTime(due))) {
    throw new Error('زمان پیش‌نویس را با تاریخ میلادی و ساعت تهران وارد کنید.');
  }
  const time = (value: string) => Date.parse(validTime(value) ? `${value}+03:30` : value);
  if ((operation.start_date !== undefined || operation.due_date !== undefined) && start && due && time(due) <= time(start)) {
    throw new Error('موعد پیش‌نویس باید بعد از شروع باشد.');
  }
  const values = { ...calendarDraftValues(current), ...validateCalendarFieldValues(current, operation.custom_values) };
  const timing = {
    ...(operation.start_date !== undefined ? { start_date: `${start}+03:30`, calendar_date: `${start.slice(0, 10)}T12:00:00` } : {}),
    ...(operation.due_date !== undefined ? { due_date: `${due}+03:30` } : {}),
  };
  return {
    ...current, ...timing, name: title, stage_name: title,
    ...(operation.content_type !== undefined ? { content_type: type } : {}),
    [FIELD_VALUES]: values,
    metadata: { ...object(current.metadata), ...timing, [FIELD_VALUES]: values },
    recurrence_info: { ...object(current.recurrence_info), [FIELD_VALUES]: values },
  };
};

export const calendarDraftFingerprint = async (value: any) => {
  const text = JSON.stringify(value, (_key, entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left.localeCompare(right))) : entry);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};
