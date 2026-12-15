import { sharedRestSelect, canViewModuleWithPlan, normalizeId } from '../ai-grounding.ts';
import type { DomainSkillModule, SkillExecutionContext } from './types.ts';

export const leadOrchestratorSkill: DomainSkillModule = {
  agentKey: 'lead_orchestrator',
  titleFa: 'دستیار من',
  buildContractPrompt: (ctx: SkillExecutionContext) => {
    const activeOtherAgents = (ctx.selectedAgents || []).filter((key) => key !== 'lead_orchestrator');
    return [
      '## قرارداد دستیار نقش کاربر',
      '- مسئول تغییر قیمت کالا، لیست قیمت، پکیج و پیش‌فاکتور، ایجنت خرید و تأمین است. درخواست‌های تنظیم قیمت را به purchase_supply ارجاع بده و خودت دامنه، ترتیب کار و نتیجه را هماهنگ کن. نبود دسترسی یا فعال نبودن آن ایجنت را با ارجاع به فروش دور نزن. تغییر نهایی همچنان یک کارت تأیید معتبر می‌خواهد.',
      activeOtherAgents.length
        ? `ایجنت‌های تخصصی فعال در این درخواست: ${activeOtherAgents.join('، ')}. وظیفه تو هماهنگ‌کردن داده‌ها، ترتیب گام‌ها و جلوگیری از تداخل بین آن‌هاست.`
        : 'درخواست‌های چندمرحله‌ای یا ترکیبی را به گام‌های شفاف تقسیم کن و در صورت وجود چند گزینه، پیش از اقدام از کاربر تأیید دقیق بگیر.',
      '- در درخواست‌های ویس یا دستورات کوتاه، ابتدا موجودیت‌های واقعی سازمان (مشتری، تأمین‌کننده، همکار، محصول، پروژه، رزرو یا الگوی فرآیند) را با جستجو تطبیق بده و از کاربر نام حدسی نپذیر.',
      '- در هر مرحله اگر دو یا چند رکورد مشابه پیدا شد یا فیلد کلیدی مبهم بود (مثل نوع قیمت، حساب بانکی/صندوق تسویه یا الگوی فرآیند)، فقط گزینه‌های واقعی را به‌صورت انتخابی و کوتاه بپرس.',
      '- برای کارهای پرریسک یا تغییر وضعیت مالی/رکوردی، خلاصه پیش‌نویس را با جدول شفاف و دکمه تأیید ارائه بده.',
      '- تسلط کامل بر گزارش‌ساز: برای پرسش‌های تحلیلی فوری یا درخواست جدول/نمودار، بلافاصله با `run_report_preview` (با `moduleId`، `groupBy`، `metricType` و `defaultOutput`) گزارش لحظه‌ای بساز تا جدول و نمودار تعاملی همراه با دکمه «ذخیره در گزارش‌ساز» در چت نمایش داده شود.',
      '- وقتی کاربر گزارش ذخیره‌شدهٔ موجودی را می‌خواهد، با `list_reports` پیدایش کن و با `run_report_preview({ reportId })` اجرا و نمایش بده.',
      '- وقتی کاربر صریحاً ساخت، ویرایش یا کپی یک گزارش دائمی در گزارش‌ساز را می‌خواهد، ابتدا در صورت ویرایش/کپی تعریف قبلی را با `get_report_definition` بخوان و سپس با `prepare_report_definition` کارت تأیید ۵ خطی خوانا و غیرشلوغ آماده کن. هرگز در متن یا برچسب گزارش شناسه UUID نشان نده.',
    ].join('\n');
  },
  gatherDomainContext: async (ctx: SkillExecutionContext) => {
    const orgId = normalizeId(ctx.grounding.orgId);
    if (!orgId || ctx.grounding.freeChatMode) return null;

    const result: Record<string, any> = {
      active_agents: ctx.selectedAgents,
      org_roles_count: ctx.grounding.orgDirectory.roles.length,
      org_members_count: ctx.grounding.orgDirectory.members.length,
    };

    if (canViewModuleWithPlan(ctx.grounding.planContext, ctx.authContext?.permissions, 'tasks')) {
      const openTasks = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'tasks', {
        org_id: `eq.${orgId}`,
        status: 'not.in.(done,canceled,completed)',
        select: 'id,name,system_code,status,priority,due_date,assignee_id,related_to_module',
        order: 'due_date.asc.nullslast,updated_at.desc',
        limit: 8,
      });
      result.priority_open_tasks = openTasks;
    }

    return result;
  },
};
