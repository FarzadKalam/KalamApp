export type RuntimeVariableScope =
  | 'record'
  | 'related'
  | 'process_target'
  | 'task'
  | 'system'
  | 'action_output'
  | 'print';

export type RuntimeVariableDescriptor = {
  key: string;
  labelFa: string;
  moduleId?: string | null;
  fieldKey?: string | null;
  scope: RuntimeVariableScope;
  path?: string[];
  aliases?: string[];
  contexts?: string[];
  neverExposeRawId?: boolean;
};

export const UUID_LIKE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const UUID_IN_TEXT_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

export const isUuidLike = (value: unknown): boolean =>
  UUID_LIKE_PATTERN.test(String(value ?? '').trim());

export const sanitizeOutboundDisplay = (
  value: unknown,
  fallback = '[رکورد مرتبط]'
): string => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (/^(?:https?:\/\/|\/(?:i|d)\/)/i.test(text)) return text;
  if (isUuidLike(text)) return fallback;
  return text.replace(UUID_IN_TEXT_PATTERN, fallback);
};

/** متن HTML فیلدهای بلند را برای کانال‌های متنی، با حفظ خط‌های جدید، قابل ارسال می‌کند. */
export const richTextMarkupToPlainText = (value: unknown): string => String(value ?? '')
  .replace(/\r\n?/g, '\n')
  .replace(/<\s*br\s*\/?\s*>/gi, '\n')
  .replace(/<\s*li\b[^>]*>/gi, '• ')
  .replace(/<\/\s*(?:p|div|h[1-6]|li|blockquote)\s*>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#(?:0*39|x0*27);/gi, "'")
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n');

export const extractTemplateTokens = (template: unknown): string[] => {
  const tokens = new Set<string>();
  for (const match of String(template ?? '').matchAll(/\{\{\s*([^}]+)\s*\}\}/g)) {
    const key = String(match[1] ?? '').trim();
    if (key) tokens.add(key);
  }
  return Array.from(tokens);
};

export const renderTemplateAsync = async (
  template: unknown,
  resolver: (key: string) => Promise<unknown>,
  formatter: (value: unknown, key: string) => Promise<string> | string,
  options: { bold?: boolean; unresolved?: 'blank' | 'keep' } = {}
): Promise<string> => {
  const raw = String(template ?? '');
  const tokenKeys = extractTemplateTokens(raw);
  if (tokenKeys.length === 0) return raw;

  const replacements = new Map<string, string>();
  await Promise.all(tokenKeys.map(async (key) => {
    const value = await resolver(key);
    if (value === null || value === undefined) {
      replacements.set(key, options.unresolved === 'keep' ? `{{${key}}}` : '');
      return;
    }
    const formatted = sanitizeOutboundDisplay(await formatter(value, key));
    replacements.set(key, formatted && options.bold ? `**${formatted}**` : formatted);
  }));

  return raw.replace(/\{\{\s*([^}]+)\s*\}\}/g, (token, rawKey: string) => {
    const key = String(rawKey ?? '').trim();
    return replacements.has(key) ? replacements.get(key)! : (options.unresolved === 'keep' ? token : '');
  });
};

export const renderTypedTemplateValue = (
  value: any,
  resolver: (key: string) => any,
  options: {
    coerceExact?: (value: any) => any;
    stringify?: (value: any) => string;
    unresolved?: 'blank' | 'keep';
  } = {}
): any => {
  if (Array.isArray(value)) {
    return value.map((item) => renderTypedTemplateValue(item, resolver, options));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      renderTypedTemplateValue(item, resolver, options),
    ]));
  }
  if (typeof value !== 'string') return value;
  const exact = value.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
  if (exact) {
    const resolved = resolver(String(exact[1] || '').trim());
    if (resolved === undefined || resolved === null) return options.unresolved === 'keep' ? value : null;
    return options.coerceExact ? options.coerceExact(resolved) : resolved;
  }
  return value.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (token, rawKey: string) => {
    const resolved = resolver(String(rawKey || '').trim());
    if (resolved === undefined || resolved === null) return options.unresolved === 'keep' ? token : '';
    const text = options.stringify ? options.stringify(resolved) : String(resolved);
    return sanitizeOutboundDisplay(text);
  });
};

export const dedupeRuntimeVariables = <T extends RuntimeVariableDescriptor>(items: T[]): T[] => {
  const seenKeys = new Set<string>();
  const seenSemantic = new Set<string>();
  return items.filter((item) => {
    const key = String(item?.key ?? '').trim();
    if (!key || seenKeys.has(key)) return false;
    const semanticKey = [
      item.scope,
      String(item.moduleId ?? ''),
      String(item.fieldKey ?? ''),
      ...(item.path ?? []),
    ].join('::');
    if (seenSemantic.has(semanticKey)) return false;
    seenKeys.add(key);
    seenSemantic.add(semanticKey);
    return true;
  });
};

const normalizeDigits = (value: unknown) => {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return String(value ?? '')
    .replace(/[۰-۹]/g, (digit) => String(persian.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(arabic.indexOf(digit)));
};

const comparableValue = (value: any): any => {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(comparableValue);
  if (typeof value === 'object') {
    const preferred = value.id ?? value.value ?? value.label ?? value.name ?? value.title ?? value.full_name ?? value.display;
    return preferred === undefined ? JSON.stringify(value) : comparableValue(preferred);
  }
  if (typeof value === 'boolean') return value;
  const text = normalizeDigits(value).replace(/,/g, '').trim();
  const numeric = Number(text);
  return text !== '' && !Number.isNaN(numeric) ? numeric : text;
};

const normalizeList = (value: any): string[] => {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim().startsWith('[')
      ? (() => { try { return JSON.parse(value); } catch { return [value]; } })()
      : [value];
  return raw
    .flatMap((item: any) => Array.isArray(item) ? item : [item])
    .flatMap((item: any) => item && typeof item === 'object'
      ? [item.id, item.value, item.label, item.name, item.title, item.full_name, item.display]
      : [item])
    .map((item: any) => String(comparableValue(item) ?? '').trim())
    .filter(Boolean);
};

export const WORKFLOW_RUNTIME_TIME_ZONE = 'Asia/Tehran';

const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

type CalendarDateParts = { year: number; month: number; day: number; weekday: number };

const getCalendarDateParts = (
  value: unknown,
  timeZone = WORKFLOW_RUNTIME_TIME_ZONE,
): CalendarDateParts | null => {
  const date = value instanceof Date ? value : parseDate(value);
  if (!date) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
    }).formatToParts(date);
    const read = (type: string) => parts.find((part) => part.type === type)?.value || '';
    const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const result = {
      year: Number(read('year')),
      month: Number(read('month')),
      day: Number(read('day')),
      weekday: weekdayMap[read('weekday')],
    };
    return Number.isFinite(result.year) && Number.isFinite(result.month) && Number.isFinite(result.day)
      && Number.isFinite(result.weekday)
      ? result
      : null;
  } catch {
    return null;
  }
};

const calendarDayNumber = (parts: CalendarDateParts | null) =>
  parts ? Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000 : null;

const getJalaliMonthNumber = (date: Date): number | null => {
  try {
    const raw = new Intl.DateTimeFormat('en-u-ca-persian', {
      timeZone: WORKFLOW_RUNTIME_TIME_ZONE,
      month: 'numeric',
    }).formatToParts(date).find((item) => item.type === 'month')?.value;
    const month = Number(raw);
    return Number.isFinite(month) ? month : null;
  } catch { return null; }
};

const compareTimeValue = (value: unknown): number | null => {
  const match = String(value ?? '').trim().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
};

const sameDate = (left: Date, right: Date) => {
  const leftParts = getCalendarDateParts(left);
  const rightParts = getCalendarDateParts(right);
  return !!leftParts && !!rightParts
    && leftParts.year === rightParts.year
    && leftParts.month === rightParts.month
    && leftParts.day === rightParts.day;
};

const daysFromNow = (value: unknown, now: Date): number | null => {
  const dateStart = calendarDayNumber(getCalendarDateParts(value));
  const nowStart = calendarDayNumber(getCalendarDateParts(now));
  return dateStart === null || nowStart === null ? null : nowStart - dateStart;
};

const hoursFromNow = (value: unknown, now: Date): number | null => {
  const date = parseDate(value);
  return date ? (now.getTime() - date.getTime()) / 3_600_000 : null;
};

const monthKey = (parts: CalendarDateParts | null) =>
  parts ? parts.year * 12 + parts.month - 1 : null;

const dateRangeForWeek = (now: Date, offsetWeeks = 0) => {
  const parts = getCalendarDateParts(now);
  const currentDay = calendarDayNumber(parts);
  if (currentDay === null || !parts) return null;
  const start = currentDay - parts.weekday + (offsetWeeks * 7);
  return { start, end: start + 6 };
};

export const getCoreCalendarConditionBounds = (operator: string, value?: unknown, now = new Date()) => {
  const parts = getCalendarDateParts(now);
  const currentDay = calendarDayNumber(parts);
  if (!parts || currentDay === null) return null;
  let start: number | null;
  let last: number | null;
  switch (operator) {
    case 'is_today':
    case 'is_yesterday':
    case 'is_tomorrow':
      start = last = currentDay + (operator === 'is_yesterday' ? -1 : operator === 'is_tomorrow' ? 1 : 0);
      break;
    case 'is_this_week':
    case 'is_last_week': {
      const week = dateRangeForWeek(now, operator === 'is_last_week' ? -1 : 0);
      if (!week) return null;
      ({ start, end: last } = week);
      break;
    }
    case 'is_this_month':
    case 'is_last_month': {
      const month = parts.month - 1 - (operator === 'is_last_month' ? 1 : 0);
      start = Date.UTC(parts.year, month, 1) / 86_400_000;
      last = Date.UTC(parts.year, month + 1, 0) / 86_400_000;
      break;
    }
    case 'date_between': {
      const range = value && typeof value === 'object' ? value as { from?: unknown; to?: unknown } : {};
      start = calendarDayNumber(getCalendarDateParts(range.from));
      last = calendarDayNumber(getCalendarDateParts(range.to));
      break;
    }
    default:
      return null;
  }
  if (start === null || last === null) return null;
  const formatDay = (number: number) => new Date(number * 86_400_000).toISOString().slice(0, 10);
  const startDate = formatDay(start);
  const endDate = formatDay(last + 1);
  return {
    startDate, endDate,
    startInstant: new Date(`${startDate}T00:00:00+03:30`).toISOString(),
    endInstant: new Date(`${endDate}T00:00:00+03:30`).toISOString(),
  };
};

const compareCalendarDates = (left: unknown, right: unknown) => {
  const looksLikeDate = (value: unknown) => value instanceof Date
    || /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(String(value ?? '').trim());
  if (!looksLikeDate(left) || !looksLikeDate(right)) return null;
  const leftDay = calendarDayNumber(getCalendarDateParts(left));
  const rightDay = calendarDayNumber(getCalendarDateParts(right));
  return leftDay === null || rightDay === null ? null : leftDay - rightDay;
};

const normalizeChecklistTitle = (value: unknown) => String(value ?? '')
  .trim().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').toLocaleLowerCase('fa');

type WorkflowChecklistRow = { id: string; title: string; checked?: boolean; assignee_user_id?: string | null };

const readWorkflowChecklist = (value: unknown): WorkflowChecklistRow[] =>
  Array.isArray(value) ? value.filter((item): item is WorkflowChecklistRow => (
    item && typeof item.id === 'string' && typeof item.title === 'string' && item.title.trim().length > 0
  )) : [];

export const CHECKLIST_WORKFLOW_VARIABLES = {
  total: 'تعداد همهٔ ردیف‌ها',
  completed_count: 'تعداد ردیف‌های تکمیل‌شده',
  remaining_count: 'تعداد ردیف‌های باز',
  remaining: 'فهرست ردیف‌های باز',
} as const;

type ChecklistWorkflowVariable = keyof typeof CHECKLIST_WORKFLOW_VARIABLES;

export const parseChecklistWorkflowVariable = (key: string) => {
  const match = /^(.+)\.(total|completed_count|remaining_count|remaining)$/.exec(key);
  return match ? { field: match[1], property: match[2] as ChecklistWorkflowVariable } : null;
};

export const formatWorkflowChecklist = (value: unknown): string =>
  readWorkflowChecklist(value).map(item => `${item.checked === true ? '✓' : '○'} ${item.title}`).join('\n');

export const resolveChecklistWorkflowVariable = (value: unknown, property: ChecklistWorkflowVariable) => {
  if (!Array.isArray(value)) return undefined;
  const rows = readWorkflowChecklist(value);
  if (rows.length !== value.length) return undefined;
  const remaining = rows.filter(item => item.checked !== true);
  switch (property) {
    case 'total': return rows.length;
    case 'remaining': return remaining.map(item => item.title).join('، ');
    case 'completed_count': return rows.length - remaining.length;
    case 'remaining_count': return remaining.length;
  }
};

export const CORE_ASYNC_CONDITION_OPERATORS = new Set([
  'is_friday',
  'is_official_holiday',
  'occasion_eq',
  'occasion_contains',
  'occasion_neq',
  'occasion_not_contains',
  'days_before_occasion',
]);

export const evaluateCoreConditionOperator = ({
  operator,
  currentValue,
  previousValue,
  expectedValue,
  now = new Date(),
}: {
  operator: string;
  currentValue: any;
  previousValue?: any;
  expectedValue?: any;
  now?: Date;
}): boolean | undefined => {
  const op = String(operator || 'eq').trim();
  if (CORE_ASYNC_CONDITION_OPERATORS.has(op)) return undefined;
  if (op.startsWith('checklist_')) {
    const rows = readWorkflowChecklist(currentValue);
    const allComplete = rows.length > 0 && rows.every(row => row.checked === true);
    switch (op) {
      case 'checklist_all_completed': return allComplete;
      case 'checklist_has_open': return rows.some(row => row.checked !== true);
      case 'checklist_changed': {
        if (previousValue === undefined) return false;
        const snapshot = (items: WorkflowChecklistRow[]) => items.map(row => [
          row.id, row.title, row.checked === true, row.assignee_user_id ?? null,
        ]);
        return JSON.stringify(snapshot(rows)) !== JSON.stringify(snapshot(readWorkflowChecklist(previousValue)));
      }
      case 'checklist_row_completed':
      case 'checklist_row_became_completed': {
        const title = normalizeChecklistTitle(expectedValue);
        const completedIds = op === 'checklist_row_became_completed'
          ? new Set(readWorkflowChecklist(previousValue).filter(row => row.checked === true).map(row => row.id))
          : null;
        if (completedIds && previousValue === undefined) return false;
        return !!title && rows.some(row =>
          row.checked === true && normalizeChecklistTitle(row.title) === title && !completedIds?.has(row.id)
        );
      }
      case 'checklist_became_complete': {
        if (!allComplete || previousValue === undefined) return false;
        const previousRows = readWorkflowChecklist(previousValue);
        const previousOpenIds = new Set(previousRows.filter(row => row.checked !== true).map(row => row.id));
        return rows.some(row => previousOpenIds.has(row.id));
      }
    }
  }
  const current = comparableValue(currentValue);
  const previous = comparableValue(previousValue);
  const expected = comparableValue(expectedValue);
  const currentList = normalizeList(currentValue);
  const expectedList = normalizeList(expectedValue);
  const isEmpty = currentValue === null || currentValue === undefined || String(currentValue).trim() === '' || (Array.isArray(currentValue) && currentValue.length === 0);
  const date = parseDate(currentValue);
  const dayDiff = () => daysFromNow(currentValue, now);
  const hourDiff = () => hoursFromNow(currentValue, now);

  switch (op) {
    case 'eq':
      return Array.isArray(currentValue) || Array.isArray(expectedValue)
        ? JSON.stringify([...currentList].sort()) === JSON.stringify([...expectedList].sort())
        : String(current ?? '') === String(expected ?? '');
    case 'neq': return !evaluateCoreConditionOperator({ operator: 'eq', currentValue, expectedValue, now });
    case 'contains': {
      if (expectedList.length === 0) return false;
      const actual = currentList.length > 0 ? currentList : [String(current ?? '')].filter(Boolean);
      return actual.some((item) => expectedList.some((candidate) => item.toLocaleLowerCase('fa').includes(candidate.toLocaleLowerCase('fa'))));
    }
    case 'not_contains': return !evaluateCoreConditionOperator({ operator: 'contains', currentValue, expectedValue, now });
    case 'starts_with': return String(current ?? '').toLocaleLowerCase('fa').startsWith(String(expected ?? '').toLocaleLowerCase('fa'));
    case 'ends_with': return String(current ?? '').toLocaleLowerCase('fa').endsWith(String(expected ?? '').toLocaleLowerCase('fa'));
    // شروط ذخیره‌شدهٔ قدیمی برای تاریخ از همین عملگرهای عمومی استفاده می‌کردند.
    // برای حفظ رفتارشان، اگر هر دو مقدار تاریخ باشند مقایسه را بر مبنای روز تهران
    // انجام می‌دهیم؛ مقایسهٔ عددی برای همهٔ فیلدهای غیرتاریخی بدون تغییر باقی می‌ماند.
    case 'gt': {
      const comparison = compareCalendarDates(currentValue, expectedValue);
      return comparison === null ? Number(current) > Number(expected) : comparison > 0;
    }
    case 'gte': {
      const comparison = compareCalendarDates(currentValue, expectedValue);
      return comparison === null ? Number(current) >= Number(expected) : comparison >= 0;
    }
    case 'lt': {
      const comparison = compareCalendarDates(currentValue, expectedValue);
      return comparison === null ? Number(current) < Number(expected) : comparison < 0;
    }
    case 'lte': {
      const comparison = compareCalendarDates(currentValue, expectedValue);
      return comparison === null ? Number(current) <= Number(expected) : comparison <= 0;
    }
    // مقایسه‌های تاریخ بر اساس «روز تقویمی تهران» انجام می‌شوند؛
    // بنابراین ساعتِ ذخیره‌شده در تاریخ/تاریخ‌وساعت روی نتیجه اثر ندارد.
    case 'after_date': { const comparison = compareCalendarDates(currentValue, expectedValue); return comparison !== null && comparison > 0; }
    case 'before_date': { const comparison = compareCalendarDates(currentValue, expectedValue); return comparison !== null && comparison < 0; }
    case 'after_today': { const comparison = compareCalendarDates(currentValue, now); return comparison !== null && comparison > 0; }
    case 'before_today': { const comparison = compareCalendarDates(currentValue, now); return comparison !== null && comparison < 0; }
    case 'today_or_after': { const comparison = compareCalendarDates(currentValue, now); return comparison !== null && comparison >= 0; }
    case 'today_or_before': { const comparison = compareCalendarDates(currentValue, now); return comparison !== null && comparison <= 0; }
    case 'in': return currentList.length > 0 ? currentList.some((item) => expectedList.includes(item)) : expectedList.includes(String(current ?? ''));
    case 'not_in': return currentList.length > 0 ? !currentList.some((item) => expectedList.includes(item)) : !expectedList.includes(String(current ?? ''));
    case 'is_true': return currentValue === true || currentValue === 'true' || currentValue === 1;
    case 'is_false': return currentValue === false || currentValue === 'false' || currentValue === 0;
    case 'is_null': case 'is_empty': return isEmpty;
    case 'not_null': case 'not_empty': return !isEmpty;
    case 'multi_count_gt': return currentList.length > Number(expectedValue ?? 0);
    case 'multi_count_lt': return currentList.length < Number(expectedValue ?? 0);
    case 'changed': return JSON.stringify(current ?? null) !== JSON.stringify(previous ?? null);
    case 'changed_from': return JSON.stringify(previous ?? null) === JSON.stringify(expected ?? null) && JSON.stringify(current ?? null) !== JSON.stringify(previous ?? null);
    case 'changed_to': return JSON.stringify(current ?? null) === JSON.stringify(expected ?? null) && JSON.stringify(current ?? null) !== JSON.stringify(previous ?? null);
    case 'is_today': return !!date && sameDate(date, now);
    case 'is_yesterday': { const currentDay = calendarDayNumber(getCalendarDateParts(currentValue)); const nowDay = calendarDayNumber(getCalendarDateParts(now)); return currentDay !== null && nowDay !== null && currentDay === nowDay - 1; }
    case 'is_tomorrow': { const currentDay = calendarDayNumber(getCalendarDateParts(currentValue)); const nowDay = calendarDayNumber(getCalendarDateParts(now)); return currentDay !== null && nowDay !== null && currentDay === nowDay + 1; }
    case 'is_this_week': { const range = dateRangeForWeek(now); const currentDay = calendarDayNumber(getCalendarDateParts(currentValue)); return range !== null && currentDay !== null && currentDay >= range.start && currentDay <= range.end; }
    case 'is_last_week': { const range = dateRangeForWeek(now, -1); const currentDay = calendarDayNumber(getCalendarDateParts(currentValue)); return range !== null && currentDay !== null && currentDay >= range.start && currentDay <= range.end; }
    case 'is_this_month': { const currentMonth = monthKey(getCalendarDateParts(currentValue)); const nowMonth = monthKey(getCalendarDateParts(now)); return currentMonth !== null && currentMonth === nowMonth; }
    case 'is_last_month': { const currentMonth = monthKey(getCalendarDateParts(currentValue)); const nowMonth = monthKey(getCalendarDateParts(now)); return currentMonth !== null && nowMonth !== null && currentMonth === nowMonth - 1; }
    case 'jalali_month_in': { const month = date ? getJalaliMonthNumber(date) : null; return month !== null && normalizeList(expectedValue).includes(String(month)); }
    case 'jalali_month_not_in': return !evaluateCoreConditionOperator({ operator: 'jalali_month_in', currentValue, expectedValue, now });
    case 'date_between': {
      const range = expectedValue && typeof expectedValue === 'object' ? expectedValue as any : {};
      const currentDay = calendarDayNumber(getCalendarDateParts(currentValue));
      const fromDay = calendarDayNumber(getCalendarDateParts(range.from));
      const toDay = calendarDayNumber(getCalendarDateParts(range.to));
      return currentDay !== null && fromDay !== null && toDay !== null && currentDay >= fromDay && currentDay <= toDay;
    }
    case 'datetime_between': {
      const range = expectedValue && typeof expectedValue === 'object' ? expectedValue as any : {};
      const from = parseDate(range.from);
      const to = parseDate(range.to);
      return !!date && !!from && !!to && date >= from && date <= to;
    }
    case 'time_between': { const range = expectedValue && typeof expectedValue === 'object' ? expectedValue as any : {}; const currentTime = compareTimeValue(currentValue); const from = compareTimeValue(range.from); const to = compareTimeValue(range.to); return currentTime !== null && from !== null && to !== null && currentTime >= from && currentTime <= to; }
    case 'day_of_month_eq': return !!getCalendarDateParts(currentValue) && getCalendarDateParts(currentValue)!.day === Number(expectedValue ?? 0);
    case 'day_of_month_neq': return !!getCalendarDateParts(currentValue) && getCalendarDateParts(currentValue)!.day !== Number(expectedValue ?? 0);
    case 'day_of_week_eq': return !!getCalendarDateParts(currentValue) && getCalendarDateParts(currentValue)!.weekday === Number(expectedValue ?? 0);
    case 'day_of_week_neq': return !!getCalendarDateParts(currentValue) && getCalendarDateParts(currentValue)!.weekday !== Number(expectedValue ?? 0);
    case 'days_passed_eq': { const diff = dayDiff(); return diff !== null && Math.floor(diff) === Number(expectedValue ?? 0); }
    case 'days_passed_gt': { const diff = dayDiff(); return diff !== null && diff > Number(expectedValue ?? 0); }
    case 'days_passed_lt': { const diff = dayDiff(); return diff !== null && diff < Number(expectedValue ?? 0); }
    case 'days_remaining_eq': { const diff = dayDiff(); return diff !== null && diff < 0 && Math.floor(Math.abs(diff)) === Number(expectedValue ?? 0); }
    case 'days_remaining_gt': { const diff = dayDiff(); return diff !== null && diff < 0 && Math.abs(diff) > Number(expectedValue ?? 0); }
    case 'days_remaining_lt': { const diff = dayDiff(); return diff !== null && diff < 0 && Math.abs(diff) < Number(expectedValue ?? 0); }
    case 'hours_passed_gt': { const diff = hourDiff(); return diff !== null && diff > Number(expectedValue ?? 0); }
    case 'hours_passed_lt': { const diff = hourDiff(); return diff !== null && diff < Number(expectedValue ?? 0); }
    case 'hours_remaining_gt': { const diff = hourDiff(); return diff !== null && diff < 0 && Math.abs(diff) > Number(expectedValue ?? 0); }
    case 'hours_remaining_lt': { const diff = hourDiff(); return diff !== null && diff < 0 && Math.abs(diff) < Number(expectedValue ?? 0); }
    default: return false;
  }
};

const NEGATIVE_ANY_OPERATORS = new Set(['neq', 'not_in', 'not_contains', 'occasion_neq', 'occasion_not_contains', 'is_false', 'is_null', 'is_empty']);

export const isTableConditionOperator = (operator: unknown): operator is 'table_any' | 'table_all' =>
  operator === 'table_any' || operator === 'table_all';

export const getConditionRecordField = (record: unknown, field: string): unknown => {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined;
  return Object.prototype.hasOwnProperty.call(record, field)
    ? (record as Record<string, unknown>)[field]
    : undefined;
};

export const getTableRowRelationId = (row: Record<string, unknown>, field: string, targetModule: string): string => {
  const value = getConditionRecordField(row, field);
  const reference = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const module = String(reference?.moduleId || reference?.module || reference?.targetModule
    || (field === 'product_id' ? row.commission_product_module : '') || '').trim();
  if (module && module !== targetModule) return '';
  const id = String(reference ? reference.id || reference.value || reference.record_id || '' : value || '').trim();
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : '';
};

export const isActiveConditionTableRow = (row: unknown): row is Record<string, unknown> => {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const { deleted_at, is_deleted, deleted, _deleted, __deleted, _destroy } = row as Record<string, unknown>;
  return !deleted_at && is_deleted !== true && deleted !== true && _deleted !== true && __deleted !== true && _destroy !== true;
};

type TableRowCondition = { field: string; operator: string; value?: unknown };

export const evaluateTableCondition = async (
  operator: 'table_any' | 'table_all',
  value: unknown,
  rows: unknown,
  evaluate: (condition: TableRowCondition, row: Record<string, unknown>) => Promise<boolean>,
): Promise<boolean> => {
  if (!Array.isArray(value) || value.length === 0 || !Array.isArray(rows)) return false;
  const conditions: TableRowCondition[] = [];
  for (const condition of value) {
    if (!condition || typeof condition.field !== 'string' || !condition.field.trim()
      || typeof condition.operator !== 'string' || !condition.operator.trim()
      || isTableConditionOperator(condition.operator) || /^changed(?:_|$)/.test(condition.operator)) return false;
    conditions.push(condition);
  }

  let hasRows = false;
  for (const row of rows) {
    if (!isActiveConditionTableRow(row)) continue;
    hasRows = true;
    let matched = true;
    for (const condition of conditions) {
      if (await evaluate(condition, row)) continue;
      matched = false;
      break;
    }
    if (operator === 'table_any' && matched) return true;
    if (operator === 'table_all' && !matched) return false;
  }
  return operator === 'table_all' && hasRows;
};

export const evaluateConditionCollection = async <T extends { field?: unknown; operator?: unknown }>({
  conditionsAll = [],
  conditionsAny = [],
  evaluate,
}: {
  conditionsAll?: T[] | null;
  conditionsAny?: T[] | null;
  evaluate: (condition: T) => Promise<boolean>;
}): Promise<boolean> => {
  for (const condition of conditionsAll || []) {
    if (!await evaluate(condition)) return false;
  }
  const any = conditionsAny || [];
  if (any.length === 0) return true;
  const groups: T[][] = [];
  const byField = new Map<string, T[]>();
  for (const condition of any) {
    const field = String(condition?.field ?? '').trim();
    if (!field) groups.push([condition]);
    else byField.set(field, [...(byField.get(field) || []), condition]);
  }
  byField.forEach((conditions) => {
    if (conditions.length > 1 && conditions.every((item) => NEGATIVE_ANY_OPERATORS.has(String(item?.operator ?? '').trim()))) {
      groups.push(conditions);
    } else {
      conditions.forEach((item) => groups.push([item]));
    }
  });
  for (const group of groups) {
    let passed = true;
    for (const condition of group) {
      if (!await evaluate(condition)) { passed = false; break; }
    }
    if (passed) return true;
  }
  return false;
};
