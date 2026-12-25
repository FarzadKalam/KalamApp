const normalizeRequest = (text: string) => text
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/[\u200c\u200d]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const task = '(?:فعالیت|وظیفه|تسک|کار سازمانی)';
const create = '(?:بساز|ایجاد کن|ثبت کن|تعریف کن|اضافه کن|درج کن|برنامه ریزی کن)';
const update = '(?:ویرایش کن|اصلاح کن|تغییر بده|به روز کن|تکمیل کن|لغو کن)';
const taskCreation = new RegExp(`(?:^|[.!؟،؛]\\s*|(?:لطفاً|لطفا|و) )(?:(?:یک|یه|چند) )?${task}(?: (?:جدید|سازمانی))?(?: (?:را|رو))? (?:برای [^.!؟،؛]{1,70} )?${create}(?=$|[\\s.!؟،؛])`);
const explicitRecordAction = /(?:رکورد|در سامانه|در سیستم|در کلام اپ|ثبت نهایی)[^.!؟،؛]{0,60}(?:ثبت کن|ذخیره کن|ایجاد کن|ویرایش کن|به روز کن|تغییر بده)|(?:ثبت|ذخیره|ویرایش) (?:رکورد|در سامانه|در سیستم)/;
const explicitDocumentExport = /(?:\b(?:pdf|docx|doc|xlsx|xls|csv|pptx)\b|فایل\s*(?:ورد|اکسل|پی[‌ ]?دی[‌ ]?اف|پاورپوینت|خروجی)|خروجی\s*(?:اکسل|ورد|پی[‌ ]?دی[‌ ]?اف|فایل|چاپی)|word|excel|powerpoint)/i;
const reportIntent = /(?:گزارش\s*ساز|گزارش(?=\s|$|[.،؟!])|نمودار|آمار(?=\s|$|[.،؟!])|چقدر\s+(?:فروش|درآمد|بدهی|طلب|مانده|هزینه)|طلبکاریم|بدهکاریم|مانده\s*دار|به\s+تفکیک)/i;
const workflowIntent = /(?:گردش\s*کار|اتوماسیون(?:\s+(?:سازمان|ماژول))?|قانون\s*اتوماسیون|(?:هر\s*وقت|وقتی)\s+(?:رکورد|فاکتور|لید|مشتری|فعالیت|پروژه|محصول)[^.!؟،؛]{0,80}(?:خودکار|پیامک|یادداشت|ایمیل|واتساپ|قفل|تغییر\s*بده))/i;
const processTemplateIntent = /(?:الگو(?:ی|های)?\s*فرآ?یند|مراحل\s*الگو|فیلد(?:های)?\s*اختصاصی\s*الگو|process_template)/i;
const personalScheduleDigest = /(?:هر\s*(?:روز|هفته|ماه|ساعت)[^.!؟،؛]{0,50}(?:به\s*من|برایم|برای\s*من|گزارش\s*بده|اطلاع\s*بده|یادآوری\s*کن))/i;

export const resolveAiConversationRouting = (input: {
  prompt: string;
  currentModule?: string | null;
  decision: Record<string, any>;
  recordCreationAllowed: boolean;
}) => {
  const { currentModule, decision, recordCreationAllowed } = input;
  const prompt = normalizeRequest(input.prompt);
  let capabilities = Array.isArray(decision.capabilities) ? [...decision.capabilities] : [];
  let steps = Array.isArray(decision.steps) ? [...decision.steps] : [];
  let targetModuleId = decision.target_module_id ?? null;
  let mutationMode = decision.mutation_mode ?? null;
  const taskCreate = taskCreation.test(prompt);
  const taskUpdate = currentModule === 'tasks'
    && new RegExp(`(?:^|[.!؟،؛]\\s*)(?:(?:این|همین) )?${task} (?:را|رو) ${update}(?=$|[\\s.!؟،؛])`).test(prompt);
  const textRevision = /بازنویس|بازنویسی|ویرایش متن|اصلاح متن/.test(prompt);

  if (textRevision && !explicitRecordAction.test(prompt) && !taskCreate && !taskUpdate && capabilities.includes('record_creation')) {
    return {
      ...decision,
      capabilities: capabilities.filter(capability => capability !== 'record_creation'),
      target_module_id: null,
      mutation_mode: null,
      steps: steps.filter((step: any) => step?.operator !== 'record_creation'),
    };
  }

  const wantsReportInChat = reportIntent.test(prompt) && !explicitDocumentExport.test(prompt);
  if (wantsReportInChat && !taskCreate && !taskUpdate && !explicitRecordAction.test(prompt)) {
    const filteredCaps = capabilities.filter((c) => c !== 'document_generation' && c !== 'record_creation');
    if (filteredCaps.length !== capabilities.length) {
      return {
        ...decision,
        capabilities: filteredCaps,
        target_module_id: null,
        mutation_mode: null,
        steps: steps.filter((s: any) => s?.operator !== 'document_generation' && s?.operator !== 'record_creation'),
      };
    }
  }

  const wantsOrgWorkflow = workflowIntent.test(prompt) && !personalScheduleDigest.test(prompt);
  if (wantsOrgWorkflow && !taskCreate && !taskUpdate) {
    const filteredCaps = capabilities.filter((c) => c !== 'record_creation' && c !== 'process_operation');
    if (filteredCaps.length !== capabilities.length || targetModuleId === 'workflows') {
      return {
        ...decision,
        capabilities: filteredCaps,
        target_module_id: null,
        mutation_mode: null,
        steps: steps.filter((s: any) => s?.operator !== 'record_creation' && s?.operator !== 'process_operation'),
      };
    }
  }

  const wantsProcessTemplateEdit = (processTemplateIntent.test(prompt) || targetModuleId === 'process_templates')
    && currentModule !== 'content_calendars';
  if (wantsProcessTemplateEdit && !taskCreate && !taskUpdate) {
    const filteredCaps = capabilities.filter((c) => c !== 'record_creation' && c !== 'process_operation');
    if (filteredCaps.length !== capabilities.length || targetModuleId === 'process_templates') {
      return {
        ...decision,
        capabilities: filteredCaps,
        target_module_id: null,
        mutation_mode: null,
        steps: steps.filter((s: any) => s?.operator !== 'record_creation' && s?.operator !== 'process_operation'),
      };
    }
  }

  if (recordCreationAllowed && !capabilities.length && (taskCreate || taskUpdate)) {
    return {
      ...decision,
      capabilities: ['record_creation'],
      target_module_id: 'tasks',
      mutation_mode: taskUpdate ? 'update' : 'create',
    };
  }
  return decision;
};
