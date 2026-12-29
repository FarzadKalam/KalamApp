import { isPlanValueEnabled } from './planAccessEditing';
import {
  AI_AGENT_CATALOG,
  deriveLegacyEnabledAiAgentFeatureKeys,
  getAiAgentPlanFeatureKey,
  hasExplicitAiAgentPlanFlags,
} from './aiAgentCatalog';
import {
  SAAS_FEATURE_OPTIONS,
  SAAS_MODULE_FEATURE_INHERITANCE,
  SAAS_MODULE_GROUPS,
  SAAS_MODULE_PLAN_INHERITANCE,
} from './saasOfferingCatalog';

export type PublicPricingPlan = {
  id: string;
  code: string | null;
  title: string;
  short_description: string | null;
  price_monthly: number;
  price_yearly: number | null;
  included_users: number;
  minimum_users: number;
  extra_user_price: number;
  max_users: number | null;
  storage_gb: number | null;
  highlight_tag: string | null;
  custom_price_label: string | null;
  display_features: Array<string | { text: string; featured?: boolean | null }>;
  enabled_modules?: Record<string, unknown> | null;
  enabled_features?: Record<string, unknown> | null;
  included_quotas?: Record<string, unknown> | null;
  trial_days: number;
};

export type PlanComparisonCellValue =
  | { kind: 'included' }
  | { kind: 'excluded' }
  | { kind: 'text'; label: string; tone?: 'neutral' | 'accent' | 'limited' };

export type PlanComparisonRow = {
  id: string;
  label: string;
  description?: string;
  addonAvailable?: boolean;
  connectionBadge?: 'official' | 'unofficial';
  values: PlanComparisonCellValue[];
};

export type PlanComparisonCategory = {
  id: string;
  title: string;
  description?: string;
  rows: PlanComparisonRow[];
};

type RowSpec = {
  id: string;
  label: string;
  description?: string;
  modules?: string[];
  features?: string[];
  addonAvailable?: boolean;
  connectionBadge?: 'official' | 'unofficial';
  resolve?: (plan: PublicPricingPlan) => PlanComparisonCellValue;
};

const INTERNAL_EXCLUDED_FEATURES = new Set([
  'saas_account_billing',
  'extra_users_purchase',
  'support_tickets',
  'ai_knowledge_limited',
]);

// Industry-specific modules shown in the dedicated Industry Demos section instead of the general comparison matrix.
export const INDUSTRY_SPECIFIC_EXCLUDED_IDS = new Set([
  'billboards',
  'billboard_status_changes',
  'billboard_status_management',
]);

const ADDON_AVAILABLE_IDS = new Set([
  'site_builder',
  'site_store',
  'site_booking',
  'voip_webphone',
  'voip_call_reports',
  'wordpress_connection',
  'customer_club',
  'customer_portal',
  'content_calendars',
  'content_calendar_ideas',
  'instagram_inbox',
  'whatsapp_inbox',
  'telegram_bot',
  'bale_bot',
  'rubika_bot',
  'reservations',
  'reservation_resources',
  'online_catalog',
  'retail_sales_invoice',
  'online_invoice_payment',
  'own_payment_gateway',
  'advanced_reports',
  'map_view',
  'white_label',
  'custom_domain',
  'production_boms',
  'production_orders',
  'production_group_orders',
  'chart_of_accounts',
  'journal_entries',
  'accounting_event_rules',
  'cost_centers',
  'fiscal_years',
  'petty_funds',
  'barters',
  'cash_bank_operations',
  'operational_account_turnovers',
  'taxpayer_system',
  'data_migration_hub',
  'ai_document_analysis',
  'ai_web_search',
  'ai_voice_input',
  'ai_voice_output',
  'ai_image_generation',
  'ai_video_generation',
  'ai_deep_reasoning',
]);

const formatFaNumber = (value: number): string =>
  Math.round(value).toLocaleString('fa-IR', { maximumFractionDigits: 0 });

const readPlanQuota = (plan: PublicPricingPlan, key: string): number => {
  const quotas = plan.included_quotas && typeof plan.included_quotas === 'object'
    ? plan.included_quotas
    : {};
  const numeric = Number(quotas[key] ?? 0);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

export const resolvePlanModuleEnabled = (
  plan: PublicPricingPlan,
  moduleId: string,
): boolean => {
  const modules = plan.enabled_modules && typeof plan.enabled_modules === 'object'
    ? plan.enabled_modules
    : {};
  if (Object.prototype.hasOwnProperty.call(modules, moduleId)) {
    return isPlanValueEnabled(modules[moduleId]);
  }
  const parentModule = SAAS_MODULE_PLAN_INHERITANCE[moduleId];
  if (parentModule && Object.prototype.hasOwnProperty.call(modules, parentModule)) {
    return isPlanValueEnabled(modules[parentModule]);
  }
  const parentFeature = SAAS_MODULE_FEATURE_INHERITANCE[moduleId];
  if (parentFeature) {
    return resolvePlanFeatureEnabled(plan, parentFeature);
  }
  return false;
};

export const resolvePlanFeatureEnabled = (
  plan: PublicPricingPlan,
  featureId: string,
): boolean => {
  const features = plan.enabled_features && typeof plan.enabled_features === 'object'
    ? plan.enabled_features
    : {};
  if (featureId.startsWith('ai_agent:')) {
    if (hasExplicitAiAgentPlanFlags(features)) {
      return isPlanValueEnabled(features[featureId]);
    }
    const derived = deriveLegacyEnabledAiAgentFeatureKeys(
      plan.enabled_modules || {},
      features,
    );
    return derived.includes(featureId);
  }
  return isPlanValueEnabled(features[featureId]);
};

const boolCell = (enabled: boolean): PlanComparisonCellValue =>
  enabled ? { kind: 'included' } : { kind: 'excluded' };

const resolveAiKnowledgeCell = (plan: PublicPricingPlan): PlanComparisonCellValue => {
  const features = plan.enabled_features && typeof plan.enabled_features === 'object'
    ? plan.enabled_features
    : {};
  const raw = features.ai_knowledge;
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'limited') {
    return { kind: 'text', label: 'محدود', tone: 'limited' };
  }
  if (isPlanValueEnabled(raw)) {
    return { kind: 'included' };
  }
  if (isPlanValueEnabled(features.ai_knowledge_limited)) {
    return { kind: 'text', label: 'محدود', tone: 'limited' };
  }
  return { kind: 'excluded' };
};

const quotaCountCell = (count: number, unit: string): PlanComparisonCellValue =>
  count > 0
    ? { kind: 'text', label: `${formatFaNumber(count)} ${unit}`, tone: 'accent' }
    : { kind: 'excluded' };

const resolveSpecForPlan = (plan: PublicPricingPlan, spec: RowSpec): PlanComparisonCellValue => {
  if (spec.resolve) return spec.resolve(plan);
  const modOk = (spec.modules ?? []).some((moduleId) => resolvePlanModuleEnabled(plan, moduleId));
  const featOk = (spec.features ?? []).some((featureId) => resolvePlanFeatureEnabled(plan, featureId));
  return boolCell(modOk || featOk);
};

const buildCategorySpecs = (): Array<{
  id: string;
  title: string;
  description?: string;
  rows: RowSpec[];
}> => [
  {
    id: 'quotas',
    title: 'سهمیه‌ها و ظرفیت‌های پایه',
    description: 'حداقل کاربران، فضای ذخیره‌سازی و سقف اتصالات فعال در هر پلن',
    rows: [
      {
        id: 'quota:trial_days',
        label: 'دوره آزمایشی رایگان',
        resolve: (plan) => (plan.trial_days > 0
          ? { kind: 'text', label: `${formatFaNumber(plan.trial_days)} روز`, tone: 'accent' }
          : { kind: 'excluded' }),
      },
      {
        id: 'quota:minimum_users',
        label: 'حداقل تعداد کاربر',
        resolve: (plan) => ({
          kind: 'text',
          label: `${formatFaNumber(Math.max(3, Number(plan.minimum_users || 3)))} کاربر`,
          tone: 'accent',
        }),
      },
      {
        id: 'quota:storage_gb',
        label: 'فضای ذخیره‌سازی فایل‌ها',
        resolve: (plan) => (Number(plan.storage_gb || 0) > 0
          ? { kind: 'text', label: `${formatFaNumber(Number(plan.storage_gb || 0))} گیگابایت`, tone: 'accent' }
          : { kind: 'excluded' }),
      },
      {
        id: 'quota:instagram_accounts',
        label: 'حساب اینستاگرام فعال پایه',
        resolve: (plan) => {
          const explicit = readPlanQuota(plan, 'instagram_accounts');
          const effective = explicit > 0 ? explicit : (resolvePlanFeatureEnabled(plan, 'instagram_inbox') ? 1 : 0);
          return quotaCountCell(effective, 'پیج');
        },
      },
      {
        id: 'quota:bot_connections',
        label: 'ظرفیت اتصال بات پیام‌رسان',
        resolve: (plan) => quotaCountCell(readPlanQuota(plan, 'bot_connections'), 'اتصال'),
      },
      {
        id: 'quota:active_workflows',
        label: 'گردش‌کار فعال',
        resolve: (plan) => quotaCountCell(readPlanQuota(plan, 'active_workflows'), 'عدد'),
      },
      {
        id: 'quota:scheduled_runs',
        label: 'زمان‌بندی خودکار',
        resolve: (plan) => quotaCountCell(readPlanQuota(plan, 'scheduled_runs'), 'عدد'),
      },
      {
        id: 'quota:webhooks',
        label: 'وب‌هوک فعال',
        resolve: (plan) => quotaCountCell(readPlanQuota(plan, 'webhooks'), 'عدد'),
      },
    ],
  },
  {
    id: 'sales_crm',
    title: 'فروش، CRM و بازاریابی',
    rows: [
      { id: 'customers', label: 'مشتریان و پرونده مخاطبین', modules: ['customers'] },
      { id: 'marketing_leads', label: 'سرنخ‌ها و بازاریابی', modules: ['marketing_leads'] },
      { id: 'personas', label: 'پرسونای مشتری', modules: ['personas'] },
      { id: 'invoices', label: 'پیش‌فاکتور و فاکتور فروش', modules: ['invoices'] },
      { id: 'sales_return_invoices', label: 'فاکتور برگشت از فروش', modules: ['sales_return_invoices'] },
      { id: 'retail_sales_invoice', label: 'فاکتور فروشگاهی سریع (POS)', features: ['retail_sales_invoice'] },
      { id: 'price_lists', label: 'لیست قیمت‌ها', modules: ['price_lists'] },
      { id: 'online_catalog', label: 'کاتالوگ آنلاین محصولات', features: ['online_catalog'] },
      { id: 'online_invoice_payment', label: 'پرداخت آنلاین فاکتور', features: ['online_invoice_payment'] },
      { id: 'own_payment_gateway', label: 'درگاه پرداخت اختصاصی', features: ['own_payment_gateway'] },
      { id: 'wordpress_connection', label: 'اتصال به وردپرس و ووکامرس', features: ['wordpress_connection'], addonAvailable: true },
      { id: 'customer_club', label: 'باشگاه مشتریان و سطوح وفاداری', features: ['customer_club'] },
      { id: 'customer_portal', label: 'پنل مشتریان و تیکتینگ', features: ['customer_portal'] },
      { id: 'advanced_commission', label: 'محاسبه پورسانت پیشرفته', features: ['advanced_commission'] },
      { id: 'qr_scan', label: 'اسکن بارکد و QR', features: ['qr_scan'] },
    ],
  },
  {
    id: 'communications',
    title: 'ارتباطات، پیام‌رسان سازمانی و کمپین‌ها',
    rows: [
      { id: 'chat_groups', label: 'بستر چت داخلی و گروه‌های کاری', modules: ['chat_groups'], features: ['internal_chat'] },
      { id: 'organization_chart', label: 'چارت سازمانی', modules: ['organization_chart'], features: ['organization_chart'] },
      { id: 'internal_realtime_notifications', label: 'اعلان لحظه‌ای داخل سامانه', features: ['internal_realtime_notifications'] },
      { id: 'mobile_android_app', label: 'اپلیکیشن موبایل اندروید (اعلان آنی و تماس)', features: ['mobile_android_app'] },
      { id: 'rubika_bot', label: 'بات اختصاصی روبیکا', features: ['rubika_bot'], connectionBadge: 'official', addonAvailable: true },
      { id: 'bale_bot', label: 'بات اختصاصی بله', features: ['bale_bot'], connectionBadge: 'official', addonAvailable: true },
      { id: 'telegram_bot', label: 'بات اختصاصی تلگرام', features: ['telegram_bot'], connectionBadge: 'official', addonAvailable: true },
      {
        id: 'instagram_inbox',
        label: 'اتصال به اینستاگرام (صندوق پیام، دایرکت، کامنت و تعامل‌ها)',
        features: ['instagram_inbox'],
        modules: ['instagram_conversations', 'instagram_comments', 'instagram_interaction_events'],
        connectionBadge: 'official',
        addonAvailable: true,
      },
      { id: 'whatsapp_inbox', label: 'اتصال به واتساپ', features: ['whatsapp_inbox'], connectionBadge: 'unofficial', addonAvailable: true },
      { id: 'counterparty_bot_groups', label: 'گروه‌های بات مخاطبان', modules: ['counterparty_bot_groups'] },
      { id: 'organization_email', label: 'ایمیل سازمانی (ارسال، دریافت و گزارش)', features: ['organization_email'] },
      { id: 'email_delivery_reports', label: 'گزارش ارسال ایمیل', modules: ['email_delivery_reports'] },
      { id: 'managed_organization_email', label: 'صندوق ایمیل میزبانی‌شده اختصاصی', features: ['managed_organization_email'] },
      { id: 'voip_webphone', label: 'اتصال به تلفن اینترنتی تحت وب (VoIP / WebPhone)', features: ['voip_webphone'] },
      { id: 'voip_call_reports', label: 'گزارش تماس‌های تلفنی (VoIP)', modules: ['voip_call_reports'] },
      { id: 'advertising_campaigns', label: 'کمپین‌های تبلیغاتی چندکاناله', modules: ['advertising_campaigns'] },
      { id: 'advertising_campaign_tools', label: 'کانال‌ها و ابزارهای کمپین', modules: ['advertising_campaign_tools'] },
      { id: 'advertising_campaign_responses', label: 'پاسخ‌های کمپین', modules: ['advertising_campaign_responses'] },
      { id: 'campaign_sms', label: 'ارسال پیامک و کمپین پیامکی', features: ['campaign_sms'] },
      { id: 'sms_delivery_reports', label: 'گزارش تحویل پیامک', modules: ['sms_delivery_reports'] },
      { id: 'sms_credit_topup', label: 'کیف پول مصرف پیامک', features: ['sms_credit_topup'] },
      { id: 'campaign_email', label: 'کمپین ایمیلی', features: ['campaign_email'] },
      { id: 'campaign_bot_group', label: 'کمپین گروه بات', features: ['campaign_bot_group'] },
      { id: 'campaign_bot_private', label: 'کمپین پی‌وی بات', features: ['campaign_bot_private'] },
      { id: 'campaign_instagram_post', label: 'کمپین اینستاگرام', features: ['campaign_instagram_post'] },
      { id: 'campaign_voice_call', label: 'کمپین تماس صوتی', features: ['campaign_voice_call'] },
      { id: 'secretariat_documents', label: 'دبیرخانه، نامه‌ها و مکاتبات', modules: ['secretariat_documents'] },
      { id: 'web_forms', label: 'وب‌فرم‌ها و دریافت آنلاین اطلاعات', modules: ['web_forms'] },
      { id: 'surveys', label: 'نظرسنجی‌ها', modules: ['surveys'] },
      { id: 'instructions', label: 'آموزش‌ها و دستورالعمل‌های داخلی', modules: ['instructions'] },
    ],
  },
  {
    id: 'projects_processes',
    title: 'پروژه، فرآیند، محتوا و رزرواسیون',
    rows: [
      { id: 'projects', label: 'پروژه‌ها', modules: ['projects'] },
      { id: 'tasks', label: 'مدیریت فعالیت‌ها و تسک‌ها', modules: ['tasks'] },
      { id: 'process_templates', label: 'الگوهای فرآیند و طراحی مراحل', modules: ['process_templates'] },
      { id: 'process_runs', label: 'اجرای فرآیندها', modules: ['process_runs'] },
      { id: 'multi_lane_processes', label: 'فرآیندهای چندردیفه', features: ['multi_lane_processes'] },
      { id: 'automation_execution_reports', label: 'گزارش اجرای اتوماسیون‌ها', modules: ['automation_execution_reports'] },
      { id: 'goals', label: 'اهداف و پایش تحقق آن‌ها', modules: ['goals'], features: ['goals'] },
      { id: 'content_calendars', label: 'تقویم‌های محتوایی', modules: ['content_calendars'], features: ['content_calendar'] },
      { id: 'content_calendar_ideas', label: 'بانک ایده‌های محتوایی', modules: ['content_calendar_ideas'] },
      { id: 'reservations', label: 'رزرواسیون و نوبت‌دهی', modules: ['reservations'], features: ['reservations'] },
      { id: 'reservation_resources', label: 'منابع و ظرفیت رزرواسیون', modules: ['reservation_resources'] },
      { id: 'business_model_canvas', label: 'بوم کسب‌وکار', features: ['business_model_canvas'] },
    ],
  },
  {
    id: 'accounting',
    title: 'مالی، حسابداری و خزانه‌داری',
    rows: [
      { id: 'chart_of_accounts', label: 'جدول حساب‌ها (سرفصل‌ها)', modules: ['chart_of_accounts'] },
      { id: 'journal_entries', label: 'اسناد حسابداری، سود و زیان، ترازنامه و بستن سال مالی', modules: ['journal_entries'] },
      { id: 'accounting_event_rules', label: 'قوانین حسابداری خودکار و صدور گروهی', modules: ['accounting_event_rules'] },
      { id: 'cost_centers', label: 'مراکز هزینه', modules: ['cost_centers'] },
      { id: 'fiscal_years', label: 'مدیریت سال مالی', modules: ['fiscal_years'] },
      { id: 'cash_boxes', label: 'صندوق نقدی', modules: ['cash_boxes'] },
      { id: 'bank_accounts', label: 'حساب‌های بانکی', modules: ['bank_accounts'] },
      { id: 'petty_funds', label: 'تنخواه', modules: ['petty_funds'] },
      { id: 'cheques', label: 'چک‌های دریافتی و پرداختی', modules: ['cheques'] },
      { id: 'barters', label: 'تهاترها', modules: ['barters'] },
      { id: 'cash_bank_operations', label: 'عملیات نقد و بانک', modules: ['cash_bank_operations'] },
      { id: 'operational_account_turnovers', label: 'گردش حساب عملیاتی و کارت حساب مخاطبین', modules: ['operational_account_turnovers'] },
      { id: 'taxpayer_system', label: 'اتصال به سامانه مودیان مالیاتی', features: ['taxpayer_system'] },
      { id: 'calculation_formulas', label: 'فرمول‌های محاسباتی', modules: ['calculation_formulas'] },
    ],
  },
  {
    id: 'inventory_production',
    title: 'خرید، تأمین، انبار و تولید',
    rows: [
      { id: 'suppliers', label: 'تأمین‌کنندگان', modules: ['suppliers'] },
      { id: 'purchase_invoices', label: 'فاکتور خرید', modules: ['purchase_invoices'] },
      { id: 'purchase_return_invoices', label: 'فاکتور برگشت از خرید', modules: ['purchase_return_invoices'] },
      { id: 'expense_documents', label: 'ثبت اسناد هزینه', modules: ['expense_documents'] },
      { id: 'assets', label: 'مدیریت اموال و دارایی‌ها', modules: ['assets'] },
      { id: 'products', label: 'کالاها و خدمات', modules: ['products'] },
      { id: 'warehouses', label: 'انبارها', modules: ['warehouses'] },
      { id: 'shelves', label: 'قفسه‌ها و جانمایی انبار', modules: ['shelves'] },
      { id: 'stock_transfers', label: 'تردد و حواله انبار', modules: ['stock_transfers'] },
      { id: 'product_bundles', label: 'پکیج‌ها و بسته‌های محصول', modules: ['product_bundles'] },
      { id: 'delivery_forms', label: 'فرم‌های تحویل', modules: ['delivery_forms'] },
      { id: 'production_boms', label: 'فرمول تولید (BOM)', modules: ['production_boms'] },
      { id: 'production_orders', label: 'سفارشات تولید', modules: ['production_orders'] },
      { id: 'production_group_orders', label: 'سفارش تولید گروهی', modules: ['production_group_orders'] },
    ],
  },
  {
    id: 'hr',
    title: 'منابع انسانی و حقوق و دستمزد',
    rows: [
      { id: 'employees', label: 'پرونده کارکنان', modules: ['employees'] },
      { id: 'job_descriptions', label: 'شرح شغل‌ها', modules: ['job_descriptions'] },
      { id: 'attendance_logs', label: 'تردد و حضور و غیاب', modules: ['attendance_logs'] },
      { id: 'work_schedules', label: 'برنامه کاری و شیفت‌ها', modules: ['work_schedules'] },
      { id: 'leave_requests', label: 'مرخصی‌ها', modules: ['leave_requests'] },
      { id: 'overtime_requests', label: 'اضافه‌کاری', modules: ['overtime_requests'] },
      { id: 'mission_requests', label: 'مأموریت‌ها', modules: ['mission_requests'] },
      { id: 'employee_bonus_requests', label: 'درخواست پاداش', modules: ['employee_bonus_requests'] },
      { id: 'employee_penalty_requests', label: 'درخواست جریمه', modules: ['employee_penalty_requests'] },
      { id: 'employee_advances', label: 'مساعده کارکنان', modules: ['employee_advances'] },
      { id: 'payroll_slips', label: 'محاسبه و صدور فیش حقوقی', modules: ['payroll_slips'] },
      { id: 'performance_payroll_kpi', label: 'حقوق مبتنی بر عملکرد (KPI)', features: ['performance_payroll_kpi'] },
      { id: 'employee_contracts', label: 'قراردادهای پرسنلی', modules: ['employee_contracts'] },
      { id: 'recruitment_applicants', label: 'استخدام و متقاضیان', modules: ['recruitment_applicants'] },
      { id: 'mbti_assessments', label: 'ارزیابی شخصیت (MBTI)', modules: ['mbti_assessments'] },
      { id: 'mbti_ai_analysis', label: 'تحلیل هوشمند ارزیابی شخصیت', features: ['mbti_ai_analysis'] },
    ],
  },
  {
    id: 'ai',
    title: 'هوش مصنوعی و ایجنت‌های متخصص',
    description: 'دستیار هوشمند، تحلیل چندرسانه‌ای، اتصال MCP و ایجنت‌های تخصصی سازمان',
    rows: [
      { id: 'ai_chat', label: 'گفتگو با هوش مصنوعی (چت متنی)', features: ['ai_chat'] },
      { id: 'ai_knowledge', label: 'دانش سازمانی هوش مصنوعی', resolve: resolveAiKnowledgeCell },
      { id: 'ai_document_analysis', label: 'تحلیل اسناد و فایل‌ها با هوش مصنوعی', features: ['ai_document_analysis'] },
      { id: 'ai_web_search', label: 'جستجوی وب هوش مصنوعی', features: ['ai_web_search'] },
      { id: 'ai_voice_input', label: 'ورودی صوتی و تبدیل گفتار به متن', features: ['ai_voice_input'] },
      { id: 'ai_voice_output', label: 'خروجی صوتی و خوانش متن', features: ['ai_voice_output'] },
      { id: 'ai_image_generation', label: 'تولید تصویر با هوش مصنوعی', features: ['ai_image_generation'] },
      { id: 'ai_video_generation', label: 'تولید ویدئو با هوش مصنوعی', features: ['ai_video_generation'] },
      { id: 'ai_deep_reasoning', label: 'استدلال عمیق و تحلیل پیچیده', features: ['ai_deep_reasoning'] },
      { id: 'ai_legal_assistant', label: 'دستیار حقوقی هوش مصنوعی', features: ['ai_legal_assistant'] },
      { id: 'ai_voip_auto_reply', label: 'پاسخگویی خودکار VoIP با هوش مصنوعی', features: ['ai_voip_auto_reply'] },
      { id: 'ai_staff_bot', label: 'بات هوشمند همکار (تلگرام/بله/روبیکا)', features: ['ai_staff_bot'] },
      { id: 'ai_background_agents', label: 'ایجنت‌های خودکار پس‌زمینه (زمان‌بندی خودکار)', features: ['ai_background_agents'] },
      { id: 'mcp_access', label: 'اتصال به هوش مصنوعی خارجی (ChatGPT، Gemini و Claude · MCP)', features: ['mcp_access'] },
      { id: 'ai_credit_topup', label: 'کیف پول مصرف AI', features: ['ai_credit_topup'] },
      ...AI_AGENT_CATALOG.map((agent) => ({
        id: getAiAgentPlanFeatureKey(agent.key),
        label: agent.titleFa,
        description: agent.subtitleFa,
        features: [getAiAgentPlanFeatureKey(agent.key)],
      })),
    ],
  },
  {
    id: 'site_platform',
    title: 'سایت‌ساز، گزارش‌گیری، مهاجرت و سفارشی‌سازی',
    rows: [
      { id: 'site_builder', label: 'سایت‌ساز اختصاصی و کارت ویزیت دیجیتال', features: ['site_builder'] },
      { id: 'site_store', label: 'فروشگاه آنلاین در سایت‌ساز', features: ['site_store'] },
      { id: 'site_booking', label: 'رزرواسیون آنلاین در سایت‌ساز', features: ['site_booking'] },
      { id: 'advanced_reports', label: 'گزارش‌ساز و داشبورد پیشرفته', features: ['advanced_reports'] },
      { id: 'map_view', label: 'نمای نقشه و اطلاعات مکانی', features: ['map_view'] },
      { id: 'data_migration_hub', label: 'هاب مهاجرت از نرم‌افزارهای ایرانی (محک، سپیدار، هلو، باران و...)', features: ['data_migration_hub'] },
      { id: 'api_access', label: 'دسترسی API', features: ['api_access'] },
      { id: 'webhooks', label: 'وب‌هوک و ارسال خودکار رویدادها', features: ['webhooks'] },
      { id: 'custom_domain', label: 'دامنه اختصاصی', features: ['custom_domain'] },
      { id: 'white_label', label: 'حذف برند تازه سیستم (White Label)', features: ['white_label'] },
    ],
  },
];

export const buildPublicPlanComparisonCategories = (
  plans: PublicPricingPlan[],
): PlanComparisonCategory[] => {
  const categories = buildCategorySpecs();
  const coveredModules = new Set<string>();
  const coveredFeatures = new Set<string>();

  for (const cat of categories) {
    for (const row of cat.rows) {
      coveredModules.add(row.id);
      coveredFeatures.add(row.id);
      row.modules?.forEach((m) => coveredModules.add(m));
      row.features?.forEach((f) => coveredFeatures.add(f));
    }
  }

  // Auto-append any future general modules or features added to the catalog.
  const extraRows: RowSpec[] = [];
  for (const group of SAAS_MODULE_GROUPS) {
    for (const mod of group.modules) {
      if (INDUSTRY_SPECIFIC_EXCLUDED_IDS.has(mod.id)) continue;
      if (!coveredModules.has(mod.id)) {
        coveredModules.add(mod.id);
        extraRows.push({
          id: `module:${mod.id}`,
          label: mod.label,
          description: mod.description,
          modules: [mod.id],
          addonAvailable: ADDON_AVAILABLE_IDS.has(mod.id),
        });
      }
    }
  }
  for (const feat of SAAS_FEATURE_OPTIONS) {
    if (INTERNAL_EXCLUDED_FEATURES.has(feat.id) || INDUSTRY_SPECIFIC_EXCLUDED_IDS.has(feat.id)) continue;
    if (!coveredFeatures.has(feat.id)) {
      coveredFeatures.add(feat.id);
      extraRows.push({
        id: `feature:${feat.id}`,
        label: feat.label,
        description: feat.description,
        features: [feat.id],
        addonAvailable: ADDON_AVAILABLE_IDS.has(feat.id),
      });
    }
  }

  const allCategories = extraRows.length > 0
    ? [...categories, { id: 'other', title: 'سایر امکانات', rows: extraRows }]
    : categories;

  return allCategories.map((cat) => ({
    id: cat.id,
    title: cat.title,
    description: cat.description,
    rows: cat.rows.map((spec) => ({
      id: spec.id,
      label: spec.label,
      description: spec.description,
      addonAvailable: spec.addonAvailable ?? ADDON_AVAILABLE_IDS.has(spec.id),
      connectionBadge: spec.connectionBadge,
      values: plans.map((plan) => resolveSpecForPlan(plan, spec)),
    })),
  }));
};
