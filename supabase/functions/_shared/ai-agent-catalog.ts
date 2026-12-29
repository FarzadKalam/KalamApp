export type AgentKey =
  | 'lead_orchestrator'
  | 'sales_leads'
  | 'purchase_supply'
  | 'customer_response'
  | 'hr_manager'
  | 'reservation'
  | 'project_process'
  | 'instagrammer'
  | 'system_guide';

export type AgentToneStyle = 'formal' | 'friendly_warm' | 'concise' | 'coaching' | 'custom';

export type AgentOnboardingQuestion = {
  key: string;
  questionFa: string;
  placeholderFa: string;
  policyField: string;
  helperFa?: string;
};

export type AiAgentDefinition = {
  key: AgentKey;
  titleFa: string;
  shortTitleFa: string;
  subtitleFa: string;
  descriptionFa: string;
  badgeColor: string;
  iconKey: string;
  primaryModules: string[];
  optionalModules: string[];
  defaultCapabilities: string[];
  defaultToneStyle: AgentToneStyle;
  supportsBackground: boolean;
  supportsStaffBot: boolean;
  requiredPlanFeatures?: string[];
  requiredAnyPlanFeatures?: string[];
  defaultBackgroundConfig: {
    enabled: boolean;
    interval_minutes: number;
    cooldown_minutes: number;
    daily_budget_irt: number;
    respect_work_schedule: boolean;
  };
  roleFocusFa: string;
  onboardingQuestions: AgentOnboardingQuestion[];
};

export const AGENT_CONVERSATION_PREFIX = 'agent:';
export const AI_AGENT_PLAN_FEATURE_PREFIX = 'ai_agent:';

export const getAiAgentPlanFeatureKey = (agentKey: AgentKey | string): string =>
  `${AI_AGENT_PLAN_FEATURE_PREFIX}${String(agentKey || '').trim().toLowerCase()}`;

export const RETURN_INVOICE_PARENT_MODULES: Record<string, string> = {
  sales_return_invoices: 'invoices',
  purchase_return_invoices: 'purchase_invoices',
};

export const AGENT_TONE_STYLES: Array<{
  value: AgentToneStyle;
  labelFa: string;
  descriptionFa: string;
  promptGuidanceFa: string;
}> = [
  {
    value: 'friendly_warm',
    labelFa: 'صمیمی و همراه',
    descriptionFa: 'لحن محترمانه، همدلانه، پیگیر و دلگرم‌کننده برای همکاران و مشتریان',
    promptGuidanceFa: 'لحن پاسخ محترمانه، گرم، همدلانه، همراه با تعامل سازنده و شفاف باشد؛ بدون خشک‌بودن یا پرگویی.',
  },
  {
    value: 'formal',
    labelFa: 'رسمی و اداری',
    descriptionFa: 'لحن دقیق، ساختاریافته و مناسب گزارش‌های مدیریتی و مکاتبات رسمی',
    promptGuidanceFa: 'لحن کاملاً رسمی، اداری، دقیق، بی‌حاشیه و مستند باشد.',
  },
  {
    value: 'concise',
    labelFa: 'کوتاه و اجرایی',
    descriptionFa: 'پاسخ‌های خیلی خلاصه، نکته‌محور و متمرکز بر اقدام بعدی',
    promptGuidanceFa: 'پاسخ بسیار کوتاه، بولت‌محور، مستقیم و فقط متمرکز بر داده‌ها و اقدام بعدی باشد.',
  },
  {
    value: 'coaching',
    labelFa: 'مربی‌گرانه و آموزشی',
    descriptionFa: 'توضیح قدم‌به‌قدم، راهنمایی و کمک به یادگیری همکار جدید یا تیم',
    promptGuidanceFa: 'لحن راهنما، حوصله‌مند و قدم‌به‌قدم باشد؛ نکات کلیدی دستورالعمل را روشن توضیح دهد.',
  },
  {
    value: 'custom',
    labelFa: 'سفارشی سازمان',
    descriptionFa: 'ترکیب لحن براساس دستورالعمل و سیاست اختصاصی ثبت‌شده همین ایجنت',
    promptGuidanceFa: 'لحن پاسخ را دقیقاً مطابق تنظیمات سیاست اختصاصی همین ایجنت در سازمان رعایت کن.',
  },
];

export const PRICING_ADJUSTMENT_SKILL_META = {
  key: 'pricing_adjustment',
  labelFa: 'تنظیم قیمت',
  descriptionFa: 'افزایش یا کاهش درصدی/مبلغی و همگام‌سازی قیمت کالاها، لیست قیمت‌ها، پکیج‌ها و پیش‌فاکتورهای باز با اخذ تأیید',
} as const;

export const AI_AGENT_CATALOG: readonly AiAgentDefinition[] = [
  {
    key: 'lead_orchestrator',
    titleFa: 'دستیار من',
    shortTitleFa: 'دستیار من',
    subtitleFa: 'هماهنگ‌کننده ایجنت‌ها، گزارش‌ساز هوشمند و تصمیم‌های بین‌بخشی',
    descriptionFa: 'تسلط کامل بر گزارش‌ساز (تحلیل و نمودار فوری در چت، خواندن، ایجاد، ویرایش و کپی گزارش‌ها) و هماهنگی درخواست‌های چندمرحله‌ای، ویس‌ها و سناریوهای ترکیبی بین فروش، خرید، پروژه، منابع انسانی و رزرواسیون.',
    badgeColor: '#6366f1',
    iconKey: 'compass',
    primaryModules: ['tasks', 'projects'],
    optionalModules: ['customers', 'invoices', 'purchase_invoices', 'employees', 'reservations', 'process_runs', 'process_templates'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'friendly_warm',
    supportsBackground: false,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 120,
      cooldown_minutes: 360,
      daily_budget_irt: 50000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'گزارش‌ساز فوری و تحلیلی، تجزیه سناریوهای پیچیده، هماهنگی ایجنت‌های فعال، رفع ابهام و اطمینان از اجرای کامل.',
    onboardingQuestions: [],
  },
  {
    key: 'sales_leads',
    titleFa: 'ایجنت بازاریابی و فروش',
    shortTitleFa: 'بازاریابی و فروش',
    subtitleFa: 'کمپین‌ها، سرنخ‌ها، پیش‌فاکتور، فاکتور، تسویه و تبدیل فروش',
    descriptionFa: 'تسلط کامل بر کمپین‌های تبلیغاتی و بازاریابی، سرنخ‌ها (لید)، مشتری، لیست قیمت، پکیج‌ها، صدور پیش‌فاکتور/فاکتور، جدول پرداخت، برگشت از فروش و تبدیل به پروژه.',
    badgeColor: '#10b981',
    iconKey: 'shopping',
    primaryModules: ['advertising_campaigns', 'marketing_leads', 'customers', 'invoices'],
    optionalModules: ['billboards', 'billboard_status_changes', 'advertising_campaign_tools', 'advertising_campaign_responses', 'products', 'price_lists', 'product_bundles', 'cash_bank_operations', 'sales_return_invoices', 'projects', 'process_templates', 'process_runs', 'tasks'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'friendly_warm',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 60,
      cooldown_minutes: 240,
      daily_budget_irt: 40000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'مقایسه قیمت، پیشنهاد اقلام مکمل، صدور پیش‌فاکتور/فاکتور با جدول پرداخت، تسویه رسید، برگشت از فروش و پیگیری لید.',
    onboardingQuestions: [],
  },
  {
    key: 'purchase_supply',
    titleFa: 'ایجنت خرید و تأمین',
    shortTitleFa: 'خرید و تأمین',
    subtitleFa: 'خرید، تأمین، موجودی و مدیریت تغییر قیمت‌ها',
    descriptionFa: 'مسئول تغییر تکی و گروهی قیمت کالا، لیست قیمت، پکیج و پیش‌فاکتور با تأیید کاربر. مدیریت فاکتور خرید و برگشت از خرید، ثبت و تطبیق پرداخت‌های تأمین‌کننده، پایش کسری موجودی کالاها و قفسه‌ها و ربط دادن خرید به پروژه‌ها و فعالیت‌ها.',
    badgeColor: '#f59e0b',
    iconKey: 'truck',
    primaryModules: ['purchase_invoices', 'suppliers', 'products'],
    optionalModules: ['purchase_return_invoices', 'warehouses', 'cash_bank_operations', 'projects', 'tasks', 'price_lists', 'product_bundles', 'invoices'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'concise',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 120,
      cooldown_minutes: 360,
      daily_budget_irt: 30000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'مسئول تغییر قیمت و مقایسه بازار؛ راهبر درخواست‌های قیمت را به این حوزه ارجاع می‌دهد. تحلیل موجودی، پیشنهاد خرید از تأمین‌کنندگان مناسب، ثبت فاکتور خرید/برگشت و پیگیری تسویه تأمین.',
    onboardingQuestions: [],
  },
  {
    key: 'customer_response',
    titleFa: 'ایجنت پاسخگویی مشتری',
    shortTitleFa: 'پاسخگویی مشتری',
    subtitleFa: 'وضعیت پروژه‌ها، فرآیندها، وظایف کارکنان و پاسخگویی چندکاناله',
    descriptionFa: 'پاسخ به مشتری با تسلط کامل بر وضعیت پروژه‌ها، فرآیندهای در حال اجرا با جزئیات، فعالیت‌های پرسنل، کارکنان مسئول و نقش‌های سازمانی، همراه با پیگیری تاریخچه ارتباطات.',
    badgeColor: '#0ea5e9',
    iconKey: 'customer',
    primaryModules: ['customers', 'tasks', 'projects', 'process_runs', 'employees', 'org_roles'],
    optionalModules: ['invoices', 'reservations', 'process_templates', 'marketing_leads', 'process_run_stages'],
    defaultCapabilities: ['customer_reply_suggestion'],
    defaultToneStyle: 'friendly_warm',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 30,
      cooldown_minutes: 120,
      daily_budget_irt: 45000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'پاسخ دقیق به مشتری براساس وضعیت واقعی پروژه‌ها، مراحل فرآیند، فعالیت کارکنان و پاسخگویی در کانال‌های ارتباطی.',
    onboardingQuestions: [],
  },
  {
    key: 'hr_manager',
    titleFa: 'ایجنت منابع انسانی',
    shortTitleFa: 'منابع انسانی',
    subtitleFa: 'آنبوردینگ، شرح شغل‌ها، مرخصی، اضافه‌کار و همراهی کارکنان',
    descriptionFa: 'دستیار دوسویه: کمک به مدیر منابع انسانی در آنبوردینگ متقاضیان، پیگیری مرخصی/اضافه‌کار/مأموریت و پایش دستورالعمل‌ها؛ و کمک به هر کارمند برای آشنایی با شرح شغل، فرآیندها و یادآوری وظایف خودش.',
    badgeColor: '#ec4899',
    iconKey: 'hr',
    primaryModules: ['employees', 'tasks'],
    optionalModules: ['recruitment_applicants', 'leave_requests', 'overtime_requests', 'mission_requests', 'attendance_logs', 'work_schedules', 'job_descriptions', 'process_templates', 'process_runs'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'coaching',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 120,
      cooldown_minutes: 480,
      daily_budget_irt: 30000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'آنبوردینگ پرسنل جدید، یادآوری وظایف و مرخصی‌ها، پاسخگویی درباره شرح شغل و قوانین سازمان مطابق دسترسی فرد.',
    onboardingQuestions: [],
  },
  {
    key: 'reservation',
    titleFa: 'ایجنت رزرواسیون',
    shortTitleFa: 'رزرواسیون',
    subtitleFa: 'نوبت‌دهی، مدیریت منابع، بافر آماده‌سازی و جلوگیری از تداخل',
    descriptionFa: 'مدیریت کامل رزروها، منابع رزرواسیون، ساعت کاری و تعطیلات رسمی/سازمانی، بافرهای آماده‌سازی و نظافت، بیعانه و اتصال به فاکتور فروش یا یادآوری فعالیت.',
    badgeColor: '#8b5cf6',
    iconKey: 'calendar',
    primaryModules: ['reservations', 'reservation_resources'],
    optionalModules: ['customers', 'invoices', 'products', 'work_schedules', 'tasks'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'friendly_warm',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 60,
      cooldown_minutes: 240,
      daily_budget_irt: 25000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'بررسی ظرفیت خالی با احتساب زمان آماده‌سازی/پاکسازی و تعطیلات جلالی، ثبت و اصلاح رزرو و یادآوری پیش از نوبت.',
    onboardingQuestions: [],
  },
  {
    key: 'project_process',
    titleFa: 'ایجنت پروژه و فرآیند',
    shortTitleFa: 'پروژه و فرآیند',
    subtitleFa: 'طراحی الگوی فرآیند کامل، گردش‌کارهای هوشمند، پروژه و فعالیت‌ها',
    descriptionFa: 'تسلط کامل بر گردش‌کارهای اتوماسیون (مشاهده، ساخت، ویرایش و کپی با رعایت سطح دسترسی نقش‌ها)، طراحی الگوی فرآیند کامل با مرحله‌ها و فیلدهای اختصاصی، ساخت پروژه و مدیریت فعالیت‌ها با تقویم جلالی.',
    badgeColor: '#3b82f6',
    iconKey: 'workflow',
    primaryModules: ['projects', 'tasks'],
    optionalModules: ['process_templates', 'process_runs', 'customers', 'employees', 'invoices', 'content_calendars', 'workflows'],
    defaultCapabilities: ['record_creation', 'process_operation'],
    defaultToneStyle: 'concise',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 90,
      cooldown_minutes: 360,
      daily_budget_irt: 35000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'مدیریت کامل گردش‌کارها، تعریف الگوی فرآیند، اجرای مراحل V2، ساخت پروژه و مدیریت فعالیت‌ها با تقویم جلالی.',
    onboardingQuestions: [],
  },
  {
    key: 'instagrammer',
    titleFa: 'ایجنت محتوا',
    shortTitleFa: 'محتوا',
    subtitleFa: 'محتوا و سئوی محصولات سایت، تقویم محتوایی، بانک ایده‌ها، پست‌ها، استوری‌ها و پاسخ خودکار اینستاگرام',
    descriptionFa: 'تسلط کامل بر تولید و بهینه‌سازی تکی و گروهی توضیحات و سئوی محصولات فروشگاه سایت، تقویم محتوایی و بانک ایده‌ها، برنامه‌ریزی پست و ریلز و استوری، صندوق دایرکت و کامنت اینستاگرام و کارت ویترین دکمه‌دار.',
    badgeColor: '#e1306c',
    iconKey: 'instagram',
    primaryModules: ['content_calendars', 'content_calendar_ideas', 'instagram_conversations', 'products'],
    requiredAnyPlanFeatures: ['instagram_inbox', 'content_calendar', 'wordpress_connection'],
    optionalModules: ['campaigns', 'workflows', 'customers', 'products', 'price_lists', 'product_bundles', 'marketing_leads'],
    defaultCapabilities: ['record_creation', 'process_operation', 'customer_reply_suggestion'],
    defaultToneStyle: 'friendly_warm',
    supportsBackground: true,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 30,
      cooldown_minutes: 120,
      daily_budget_irt: 35000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'تولید و ویرایش تکی و گروهی محتوای محصولات سایت و سئو با تأیید پیش از انتشار، مدیریت بانک ایده‌ها، تقویم محتوایی و صندوق دایرکت و کامنت اینستاگرام.',
    onboardingQuestions: [],
  },
  {
    key: 'system_guide',
    titleFa: 'ایجنت راهنمای تازه‌سیستم',
    shortTitleFa: 'راهنمای سیستم',
    subtitleFa: 'آموزش کار با نرم‌افزار، ویدیوها، دانش و راهنمای سازمان',
    descriptionFa: 'آموزش قدم‌به‌قدم نحوه کار با بخش‌های مختلف تازه‌سیستم بر اساس آموزش‌های متنی و ویدیوهای ضبط‌شده، ساختار نرم‌افزار، دانش و دستورالعمل‌های سازمان و قابل شخصی‌سازی برای هر سازمان.',
    badgeColor: '#14b8a6',
    iconKey: 'guide',
    primaryModules: ['instructions', 'tasks'],
    optionalModules: ['job_descriptions', 'process_templates', 'products', 'invoices', 'projects', 'customers', 'reservations', 'instagram_conversations'],
    defaultCapabilities: ['dashboard_chat', 'record_chat'],
    defaultToneStyle: 'coaching',
    supportsBackground: false,
    supportsStaffBot: true,
    defaultBackgroundConfig: {
      enabled: false,
      interval_minutes: 180,
      cooldown_minutes: 720,
      daily_budget_irt: 20000,
      respect_work_schedule: true,
    },
    roleFocusFa: 'پاسخ به پرسش‌های آموزشی کاربران درباره نحوه کار با نرم‌افزار، ارجاع به ویدیوها و مستندات رسمی و تطبیق آموزش با فرآیند اختصاصی سازمان.',
    onboardingQuestions: [],
  },
] as const;

export const AI_AGENT_KEYS = AI_AGENT_CATALOG.map((agent) => agent.key) as AgentKey[];

export const getAgentDefinition = (agentKey?: string | null): AiAgentDefinition | null => {
  const normalized = String(agentKey || '').trim().toLowerCase() as AgentKey;
  return AI_AGENT_CATALOG.find((item) => item.key === normalized) || null;
};

export const getAgentTitleFa = (agentKey?: string | null): string =>
  getAgentDefinition(agentKey)?.titleFa || 'ایجنت هوشمند';

export const getAgentToneLabelFa = (toneStyle?: string | null): string => {
  const normalized = String(toneStyle || 'friendly_warm').trim() as AgentToneStyle;
  return AGENT_TONE_STYLES.find((item) => item.value === normalized)?.labelFa || 'صمیمی و همراه';
};

export const getAgentToneGuidanceFa = (toneStyle?: string | null, customToneNotes?: string | null): string => {
  const normalized = String(toneStyle || 'friendly_warm').trim() as AgentToneStyle;
  const preset = AGENT_TONE_STYLES.find((item) => item.value === normalized) || AGENT_TONE_STYLES[0];
  const extra = String(customToneNotes || '').trim();
  if (normalized === 'custom' && extra) {
    return `${preset.promptGuidanceFa}\nتنظیم لحن اختصاصی: ${extra}`;
  }
  return extra ? `${preset.promptGuidanceFa}\nتکمیل لحن اختصاصی: ${extra}` : preset.promptGuidanceFa;
};

export const normalizeSelectedAgents = (input: unknown): AgentKey[] => {
  if (!Array.isArray(input)) return [];
  const valid = new Set<string>(AI_AGENT_KEYS);
  return Array.from(
    new Set(
      input
        .map((item) => String(item || '').trim().toLowerCase())
        .filter((item): item is AgentKey => valid.has(item)),
    ),
  );
};
