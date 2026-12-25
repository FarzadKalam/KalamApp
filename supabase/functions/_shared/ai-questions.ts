import { RECORD_CHOICE_GUIDANCE } from './ai-record-display.ts';

export type AiQuestion = {
  id: string;
  title: string;
  options: string[];
  fieldKey?: string;
  multiSelect?: boolean;
  defaultValue?: unknown;
  helperText?: string;
};

const visibleText = (value: unknown) => typeof value === 'string'
  ? value.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '').trim() : '';

export const normalizeAiQuestions = (input: unknown): AiQuestion[] => {
  if (!Array.isArray(input)) return [];
  const titles = new Set<string>();
  return input.flatMap((item) => {
    const title = visibleText(typeof item === 'string' ? item : item?.title || item?.question).slice(0, 500);
    if (!title || titles.has(title)) return [];
    titles.add(title);
    const options: string[] = Array.isArray(item?.options)
      ? item.options
          .map((option: any) => visibleText(typeof option === 'string' ? option : option?.label).slice(0, 160))
          .filter(Boolean)
      : [];
    const fieldKey = typeof item?.fieldKey === 'string' && /^[a-zA-Z_][a-zA-Z0-9_]{0,79}$/.test(item.fieldKey)
      ? item.fieldKey
      : undefined;
    const multiSelect = Boolean(item?.multiSelect ?? item?.multi_select ?? item?.isMultiSelect);
    const helperText = visibleText(item?.helperText || item?.helper_text || item?.hint).slice(0, 260) || undefined;
    const defaultValue = item?.defaultValue ?? item?.default_value;
    return [{
      id: `question_${titles.size}`,
      title,
      options: Array.from(new Set(options)).slice(0, 6),
      ...(fieldKey ? { fieldKey } : {}),
      ...(multiSelect ? { multiSelect: true } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      ...(helperText ? { helperText } : {}),
    }];
  }).slice(0, 6);
};

export const buildAiQuestionAnswer = (
  questions: AiQuestion[],
  answers: Record<string, string>,
  notes?: string,
) => {
  const main = questions
    .map((question) => {
      const answer = visibleText(answers[question.id]);
      if (!answer) return '';
      return `${question.title}\nپاسخ: ${answer}`;
    })
    .filter(Boolean)
    .join('\n\n');
  const extra = visibleText(notes);
  if (!extra) return main;
  return main ? `${main}\n\nتوضیحات تکمیلی:\n${extra}` : `توضیحات تکمیلی:\n${extra}`;
};

export const bindAiRecordQuestions = (input: unknown[], fields: Array<{ key: string; label?: string }>) => {
  const questionFields = new Set<string>();
  const words = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return normalizeAiQuestions(input.flatMap(item => {
    const raw = typeof item === 'string' ? { title: item } : item as { title?: string; question?: string; fieldKey?: string };
    if (!raw || typeof raw !== 'object') return [];
    const title = visibleText(raw.title || raw.question);
    if (!title) return [];
    const titleWords = ` ${words(title)} `;
    const quoted = fields.filter(field => field.label && title.includes(`«${field.label}»`));
    const matched = quoted.length ? quoted : fields.filter(field => field.label && titleWords.includes(` ${words(field.label)} `));
    const hasOptions = Array.isArray((raw as any)?.options) && (raw as any).options.length > 0;
    const explicitField = fields.find(field => field.key === raw.fieldKey);
    // Never auto-bind a choice question to a typed field just because its wording mentions a field label (e.g. "مبلغ").
    const field = explicitField || (!hasOptions && matched.length === 1 ? matched[0] : undefined);
    if (field && questionFields.has(field.key)) return [];
    if (field) questionFields.add(field.key);
    return [{ ...raw, fieldKey: field?.key }];
  }));
};

export const AI_QUESTIONS_PROMPT = [
  RECORD_CHOICE_GUIDANCE,
  'قواعد پرسش هوشمند و بدون تکرار:',
  '1) هر مقداری را که کاربر در متن، پیوست‌ها، ویس یا تاریخچه گفتگو گفته یا از زمینه/پیش‌فرض منطقی قابل استخراج است، مستقیم در پیش‌نویس یا کارت تأیید پر کن و هرگز دوباره نپرس؛ برای موارد شناخته‌شده از defaultValue استفاده کن و فقط دربارهٔ ابهام‌های واقعی و اثرگذار سؤال بپرس.',
  '2) برای ثبت دریافتی/پرداخت روی فاکتور فروش: اگر مبلغ دریافتی از ماندهٔ همان فاکتور بیشتر است، صریحاً به کاربر اطلاع بده که مازاد پرداخت را می‌توان به سایر فاکتورهای باز همان مشتری تخصیص داد و نظر او را با گزینهٔ شفاف بپرس.',
  '3) سه نوع سؤال مجاز است: (الف) فیلد تایپ‌دار سیستم با fieldKey، (ب) سؤال تک‌گزینه‌ای یا چندگزینه‌ای (multiSelect: true) با آرایه options (کاربر همیشه امکان پاسخ دلخواه هم دارد)، (پ) اگر اطلاعات اصلی مشخص یا قابل پیش‌پرکردن است، مستقیم کارت تأیید نهایی را با مقادیر پرشده پیشنهاد بده تا کاربر یک‌بار بررسی و تأیید کند و سؤال اضافی نپرس.',
  '4) برای نمایش پرسش تعاملی، فقط JSON با ساختار {"reply":"توضیح کوتاه فارسی","questions":[{"title":"پرسش","fieldKey":"اختیاری","options":["گزینه ۱","گزینه ۲"],"multiSelect":false,"defaultValue":null,"helperText":"اختیاری"}]} برگردان. گزینهٔ حدسی، شناسه یا UUID نساز. در پاسخ عادی JSON تولید نکن.',
].join('\n');

export const presentAiQuestionResponse = (content: string) => {
  try {
    const parsed = JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    if (parsed && typeof parsed.reply === 'string' && Array.isArray(parsed.questions)) {
      return { answer: visibleText(parsed.reply), questions: normalizeAiQuestions(parsed.questions) };
    }
    if (parsed?.proposed_action || parsed?.action_type) {
      return { answer: visibleText(parsed.reply || parsed.proposed_action?.summary_fa || parsed.summary_fa) || 'اقدام پیشنهادی آمادهٔ بررسی است؛ هنوز اجرا نشده است.', questions: [] as AiQuestion[] };
    }
  } catch { /* A normal prose reply or an action block after prose. */ }
  let actionSummary = '';
  const answer = content.replace(/```(?:json)?\s*([\s\S]*?)```/gi, (block, raw) => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed?.proposed_action && !parsed?.action_type) return block;
      actionSummary = visibleText(parsed.reply || parsed.proposed_action?.summary_fa || parsed.summary_fa);
      return '';
    } catch { return block; }
  }).trim();
  if (answer !== content.trim()) return { answer: answer || actionSummary || 'اقدام پیشنهادی آمادهٔ بررسی است؛ هنوز اجرا نشده است.', questions: [] as AiQuestion[] };
  return { answer: content, questions: [] as AiQuestion[] };
};
