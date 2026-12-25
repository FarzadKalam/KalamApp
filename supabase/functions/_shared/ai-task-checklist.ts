// Selective multi-step checklist for complex AI agent tasks (3+ steps) with DB checkpoint/resume.

export type AiChecklistStatus = 'pending' | 'in_progress' | 'done' | 'blocked';

export type AiChecklistItem = {
  id: string;
  title: string;
  status: AiChecklistStatus;
  detail?: string;
};

const VALID_STATUSES = new Set<AiChecklistStatus>(['pending', 'in_progress', 'done', 'blocked']);
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

const cleanText = (value: unknown, maxLen: number): string =>
  String(value || '').replace(UUID_RE, '').trim().slice(0, maxLen);

export const normalizeAiChecklist = (input: unknown): AiChecklistItem[] => {
  if (!Array.isArray(input)) return [];
  const out: AiChecklistItem[] = [];
  for (let i = 0; i < input.length && out.length < 8; i += 1) {
    const raw = input[i] as any;
    const title = cleanText(typeof raw === 'string' ? raw : raw?.title, 180);
    if (!title) continue;
    const rawStatus = String(raw?.status || 'pending').trim().toLowerCase() as AiChecklistStatus;
    const status: AiChecklistStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'pending';
    const detail = cleanText(raw?.detail, 260) || undefined;
    const id = cleanText(raw?.id, 40) || `step_${out.length + 1}`;
    out.push({ id, title, status, ...(detail ? { detail } : {}) });
  }
  return out;
};

export const hasIncompleteChecklistItems = (items: AiChecklistItem[] | null | undefined): boolean =>
  Array.isArray(items) && items.some((item) => item.status !== 'done');

export const AI_TASK_CHECKLIST_TOOL_DEF = {
  type: 'function',
  function: {
    name: 'update_task_checklist',
    description: 'ثبت و به‌روزرسانی چک‌لیست زنده برای کارهای پیچیدهٔ چندمرحله‌ای (۳ گام یا بیشتر، مثل طراحی الگوی فرآیند کامل، ساخت چند رکورد، تغییر قیمت گروهی یا ممیزی چندماژوله). برای سؤال‌های کوتاه ۱–۲ گامی، جستجوهای ساده یا گفتگوی عادی از این ابزار استفاده نکن. همیشه فهرست کامل گام‌ها را به ترتیب بفرست تا در صورت قطع ارتباط یا timeout بتوان از آخرین گام ناتمام ادامه داد.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          minItems: 2,
          maxItems: 8,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'عنوان کوتاه فارسی گام' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'blocked'] },
              detail: { type: 'string', description: 'توضیح کوتاه یا نتیجه (اختیاری)' },
            },
            required: ['title', 'status'],
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
  },
};

export const createTaskChecklistRuntime = (options: {
  onUpdate?: (items: AiChecklistItem[]) => void | Promise<void>;
  initialItems?: unknown;
} = {}) => {
  let items: AiChecklistItem[] = normalizeAiChecklist(options.initialItems);

  const execute = async (args: any) => {
    const normalized = normalizeAiChecklist(args?.items);
    if (!normalized.length) {
      throw new Error('حداقل یک گام معتبر برای چک‌لیست لازم است.');
    }
    items = normalized;
    await options.onUpdate?.(items);
    const doneCount = items.filter((item) => item.status === 'done').length;
    return {
      ok: true,
      count: items.length,
      doneCount,
      remaining: items.length - doneCount,
      items,
    };
  };

  return {
    tools: [AI_TASK_CHECKLIST_TOOL_DEF],
    getItems: () => items,
    execute,
  };
};

export const formatResumableChecklistPrompt = (input: unknown): string => {
  const items = normalizeAiChecklist(input);
  if (!hasIncompleteChecklistItems(items)) return '';
  const statusLabel: Record<AiChecklistStatus, string> = {
    done: 'انجام‌شده',
    in_progress: 'در حال انجام',
    pending: 'در انتظار',
    blocked: 'نیازمند رفع مانع',
  };
  const lines = items.map((item, idx) => (
    `${idx + 1}. [${statusLabel[item.status]}] ${item.title}${item.detail ? ` — ${item.detail}` : ''}`
  ));
  return [
    'چک‌لیست ناتمام ذخیره شده از نوبت قبلی (برای ادامه از آخرین گام):',
    ...lines,
    'گام‌های انجام‌شده را تکرار نکن؛ از اولین گام ناتمام ادامه بده و با update_task_checklist وضعیت را به‌روز نگه دار. پس از تکمیل همه گام‌ها، وضعیت همه را done قرار بده.',
  ].join('\n');
};
