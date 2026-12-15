import React from 'react';
import { Tag } from 'antd';
import { ArrowLeftOutlined, CheckCircleFilled, ThunderboltOutlined } from '@ant-design/icons';
import type { AgentKey } from '../../utils/aiAgentCatalog';
import { AiAgentCameoFigure } from './AiAgentIcon';

export type AgentHeroTheme = {
  taglineFa: string;
  accentHex: string;
  gradientLight: string;
  gradientDark: string;
  borderLight: string;
  chipBgLight: string;
  capabilitiesFa: string[];
  quickPromptsFa: string[];
};

export const AGENT_HERO_THEMES: Record<AgentKey, AgentHeroTheme> = {
  lead_orchestrator: {
    taglineFa: 'تحلیلگر گزارش‌ساز و هماهنگ‌کننده کل',
    accentHex: '#6366f1',
    gradientLight: 'linear-gradient(135deg, #eef2ff 0%, #f5f3ff 52%, #e0e7ff 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(79,70,229,0.22) 0%, rgba(109,40,217,0.14) 55%, rgba(30,27,75,0.4) 100%)',
    borderLight: 'rgba(99, 102, 241, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.85)',
    capabilitiesFa: [
      'ساخت گزارش‌های فوری با جدول و نمودار تعاملی مستقیم داخل چت',
      'خواندن، ایجاد، ویرایش و کپی گزارش‌ها در گزارش‌ساز سازمان',
      'هماهنگی هم‌زمان ایجنت‌های فروش، خرید، پروژه و منابع انسانی',
      'تجزیه دستورات صوتی و متنی چندبخشی و پرسیدن ابهام‌های کلیدی',
    ],
    quickPromptsFa: [
      'نمودار فروش این ماه به تفکیک مشتری را نشون بده',
      'گزارش‌های فعال سازمان رو فهرست کن',
      'یک گزارش جدید از فعالیت‌های معوق بساز',
    ],
  },
  sales_leads: {
    taglineFa: 'متخصص کمپین، سرنخ و تبدیل فروش',
    accentHex: '#10b981',
    gradientLight: 'linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 55%, #d1fae5 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(16,185,129,0.22) 0%, rgba(5,150,105,0.14) 55%, rgba(6,78,59,0.38) 100%)',
    borderLight: 'rgba(16, 185, 129, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'ثبت و پیگیری سرنخ‌ها (لید)، مشتریان و تحلیل کمپین‌های تبلیغاتی',
      'صدور پیش‌فاکتور و فاکتور فروش از لیست قیمت و پکیج‌ها',
      'مدیریت جدول پرداخت، برگشت از فروش و تبدیل سفارش به پروژه',
      'پیشنهاد اقلام مکمل و یادآوری خودکار پیگیری سرنخ‌های راکد',
    ],
    quickPromptsFa: [
      'لیدهای جدید بی‌پاسخ امروز را لیست کن',
      'پیش‌فاکتور جدید برای مشتری بساز',
    ],
  },
  purchase_supply: {
    taglineFa: 'مدیر خرید، موجودی و تنظیم گروهی قیمت‌ها',
    accentHex: '#f59e0b',
    gradientLight: 'linear-gradient(135deg, #fffbeb 0%, #fefce8 55%, #fef3c7 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(245,158,11,0.22) 0%, rgba(217,119,6,0.14) 55%, rgba(120,53,15,0.38) 100%)',
    borderLight: 'rgba(245, 158, 11, 0.30)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'بروزرسانی تکی و گروهی قیمت و درصد سود در محصولات، لیست قیمت و پکیج',
      'پایش کسری موجودی کالاها و قفسه‌ها و پیشنهاد تأمین به‌موقع',
      'ثبت فاکتور خرید، برگشت از خرید و تطبیق پرداخت تأمین‌کنندگان',
      'تحلیل قیمت خرید و حاشیه سود قبل از تأیید نهایی تغییرات',
    ],
    quickPromptsFa: [
      'کالاهای با موجودی رو به اتمام را بررسی کن',
      'درصد سود محصولات یک دسته را بروزرسانی کن',
    ],
  },
  customer_response: {
    taglineFa: 'پشتیبان هوشمند و پیگیر سفارش مشتریان',
    accentHex: '#0ea5e9',
    gradientLight: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 55%, #bae6fd 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(14,165,233,0.22) 0%, rgba(2,132,199,0.14) 55%, rgba(12,74,110,0.4) 100%)',
    borderLight: 'rgba(14, 165, 233, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'پاسخ‌گویی دقیق به مشتری بر پایه وضعیت واقعی پروژه و فرآیندها',
      'همکاری در چت سایت فروشگاهی، واتساپ، بات و پیام‌های سازمانی',
      'ارجاع هوشمند موارد حساس و مالی به کارشناس مسئول در سازمان',
      'حفظ لحن و دستورالعمل‌های اختصاصی پاسخگویی هر سازمان',
    ],
    quickPromptsFa: [
      'وضعیت سفارش و پروژه اخیر مشتری را بررسی کن',
      'پیشنهاد پاسخ محترمانه برای پیام مشتری بنویس',
    ],
  },
  hr_manager: {
    taglineFa: 'همراه منابع انسانی، حقوق و کارمندان',
    accentHex: '#ec4899',
    gradientLight: 'linear-gradient(135deg, #fdf2f8 0%, #fce7f3 55%, #fbcfe8 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(236,72,153,0.22) 0%, rgba(219,39,119,0.14) 55%, rgba(131,24,67,0.38) 100%)',
    borderLight: 'rgba(236, 72, 153, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'استعلام و تحلیل فیش‌های حقوقی، قراردادها، مرخصی و اضافه‌کار',
      'مدیریت آنبوردینگ همکاران جدید و شرح شغل و وظایف سازمانی',
      'پایش تردد، شیفت‌های کاری و پیگیری درخواست‌های پرسنلی',
      'پاسخ‌گویی سریع و محرمانه به سوالات اداری و آیین‌نامه‌ای همکاران',
    ],
    quickPromptsFa: [
      'درخواست‌های مرخصی در انتظار بررسی را نشان بده',
      'فهرست همکاران فعال و نقش‌های سازمانی را چک کن',
    ],
  },
  reservation: {
    taglineFa: 'مدیر هوشمند نوبت‌دهی و ظرفیت منابع',
    accentHex: '#8b5cf6',
    gradientLight: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 55%, #ddd6fe 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(139,92,246,0.22) 0%, rgba(124,58,237,0.14) 55%, rgba(76,29,149,0.38) 100%)',
    borderLight: 'rgba(139, 92, 246, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'بررسی ظرفیت خالی منابع با لحاظ بافر آماده‌سازی و تعطیلات رسمی',
      'ثبت، جابه‌جایی و لغو نوبت‌ها بدون تداخل زمانی',
      'اتصال مستقیم رزرو به بیعانه و فاکتور فروش مشتری',
      'ارسال یادآوری خودکار پیش از زمان نوبت به مشتری و مسئول',
    ],
    quickPromptsFa: [
      'رزروهای امروز و فردا را نمایش بده',
      'ظرفیت خالی منابع رزرواسیون را بررسی کن',
    ],
  },
  project_process: {
    taglineFa: 'معمار فرآیندها، پروژه‌ها و گردش‌کارهای خودکار',
    accentHex: '#3b82f6',
    gradientLight: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 55%, #bfdbfe 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(59,130,246,0.22) 0%, rgba(37,99,235,0.14) 55%, rgba(30,58,138,0.4) 100%)',
    borderLight: 'rgba(59, 130, 246, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'مشاهده، ساخت، ویرایش و کپی گردش‌کارهای اتوماسیون سازمان (با کنترل دسترسی نقش‌ها)',
      'طراحی گام‌به‌گام الگوهای فرآیند با مراحل، فیلدها و وضعیت‌های اختصاصی',
      'ایجاد پروژه از روی الگو، زمان‌بندی فعالیت‌ها با تقویم جلالی و تعطیلات',
      'رصد فعالیت‌های متوقف‌شده یا نزدیک به سررسید و ارجاع به مسئول',
    ],
    quickPromptsFa: [
      'گردش‌کارهای فعال سازمان را فهرست کن',
      'یک گردش‌کار جدید برای یادآوری فعالیت بساز',
      'یک الگوی فرآیند کامل طراحی کن',
    ],
  },
  instagrammer: {
    taglineFa: 'استراتژیست محتوا، سئو محصول و اینستاگرام',
    accentHex: '#e1306c',
    gradientLight: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 55%, #fecdd3 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(225,48,108,0.22) 0%, rgba(190,18,60,0.14) 55%, rgba(136,19,55,0.38) 100%)',
    borderLight: 'rgba(225, 48, 108, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'تولید و بهینه‌سازی سئو، توضیحات و اسلاگ محصولات برای فروشگاه سایت',
      'طراحی تقویم محتوایی و زمان‌بندی پست، ریلز و استوری با کارت تأیید',
      'پاسخ‌گویی به کامنت‌ها و دایرکت‌های اینستاگرام و ارسال ویترین محصول',
      'پیشنهاد کپشن، هشتگ و ایده‌های محتوایی همسو با برند سازمان',
    ],
    quickPromptsFa: [
      'برای محصولات بدون توضیح محتوای سئو بنویس',
      'برنامه محتوای هفتگی در تقویم محتوایی بچین',
    ],
  },
  system_guide: {
    taglineFa: 'راهنمای کاربردی ماژول‌ها و تنظیمات سامانه',
    accentHex: '#64748b',
    gradientLight: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 55%, #e2e8f0 100%)',
    gradientDark: 'linear-gradient(135deg, rgba(100,116,139,0.24) 0%, rgba(71,85,105,0.16) 55%, rgba(15,23,42,0.45) 100%)',
    borderLight: 'rgba(100, 116, 139, 0.28)',
    chipBgLight: 'rgba(255, 255, 255, 0.86)',
    capabilitiesFa: [
      'آموزش گام‌به‌گام کار با ماژول‌ها، فرم‌ها و گزارش‌ساز و گردش‌کارها',
      'پاسخ به سوالات کاربران بر پایه مستندات واقعی سازمان و راهنمای سیستم',
      'عیب‌یابی مسیرهای کاربری و معرفی کوتاه‌ترین راه انجام هر کار در سامانه',
    ],
    quickPromptsFa: [
      'چطور یک گردش‌کار زمان‌دار تنظیم کنم؟',
      'راهنمای ساخت گزارش ترکیبی در گزارش‌ساز چیست؟',
    ],
  },
};

const renderAgentBackdropSvg = (agentKey: AgentKey, accent: string) => {
  switch (agentKey) {
    case 'lead_orchestrator':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <circle cx="46" cy="60" r="34" stroke={accent} strokeWidth="1.5" strokeDasharray="4 4" fill="none" />
          <circle cx="46" cy="60" r="20" stroke={accent} strokeWidth="1.5" fill="none" />
          <rect x="92" y="68" width="12" height="32" rx="3" fill={accent} fillOpacity="0.45" />
          <rect x="110" y="50" width="12" height="50" rx="3" fill={accent} fillOpacity="0.65" />
          <rect x="128" y="34" width="12" height="66" rx="3" fill={accent} />
        </svg>
      );
    case 'project_process':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <rect x="22" y="28" width="38" height="20" rx="6" stroke={accent} strokeWidth="2" fill="none" />
          <rect x="76" y="54" width="42" height="20" rx="6" stroke={accent} strokeWidth="2" fill="none" />
          <rect x="126" y="80" width="38" height="20" rx="6" fill={accent} fillOpacity="0.35" />
          <path d="M60 38 H70 V64 H76 M118 64 H145 V80" stroke={accent} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'sales_leads':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <path d="M20 92 L58 64 L92 74 L148 26" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="58" cy="64" r="4.5" fill={accent} />
          <circle cx="92" cy="74" r="4.5" fill={accent} />
          <circle cx="148" cy="26" r="5.5" fill={accent} />
        </svg>
      );
    case 'purchase_supply':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <polygon points="90,22 132,42 132,84 90,104 48,84 48,42" stroke={accent} strokeWidth="2" fill="none" />
          <path d="M48 42 L90 62 L132 42 M90 62 V104" stroke={accent} strokeWidth="1.8" fill="none" />
        </svg>
      );
    case 'customer_response':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <rect x="28" y="28" width="76" height="36" rx="12" stroke={accent} strokeWidth="2" fill="none" />
          <rect x="68" y="58" width="84" height="36" rx="12" fill={accent} fillOpacity="0.28" />
        </svg>
      );
    case 'hr_manager':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <circle cx="66" cy="48" r="14" stroke={accent} strokeWidth="2" fill="none" />
          <path d="M40 94 C40 76 92 76 92 94" stroke={accent} strokeWidth="2" fill="none" />
          <circle cx="114" cy="52" r="12" fill={accent} fillOpacity="0.3" />
          <path d="M92 94 C92 78 136 78 136 94" fill={accent} fillOpacity="0.25" />
        </svg>
      );
    case 'reservation':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <rect x="38" y="28" width="96" height="72" rx="12" stroke={accent} strokeWidth="2" fill="none" />
          <line x1="38" y1="48" x2="134" y2="48" stroke={accent} strokeWidth="2" />
          <circle cx="64" cy="70" r="5" fill={accent} />
          <circle cx="88" cy="70" r="5" fill={accent} fillOpacity="0.5" />
          <circle cx="112" cy="70" r="5" fill={accent} fillOpacity="0.5" />
        </svg>
      );
    case 'instagrammer':
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <rect x="44" y="24" width="76" height="76" rx="20" stroke={accent} strokeWidth="2" fill="none" />
          <circle cx="82" cy="62" r="18" stroke={accent} strokeWidth="2" fill="none" />
          <circle cx="105" cy="40" r="4.5" fill={accent} />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 180 120" className="pointer-events-none absolute bottom-0 left-0 h-28 w-44 opacity-20 dark:opacity-25" aria-hidden="true">
          <rect x="38" y="24" width="84" height="72" rx="10" stroke={accent} strokeWidth="2" fill="none" />
          <line x1="54" y1="46" x2="106" y2="46" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="54" y1="62" x2="96" y2="62" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="54" y1="78" x2="88" y2="78" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
  }
};

type AiAgentHeroCardProps = {
  agentKey: AgentKey;
  titleFa: string;
  subtitleFa: string;
  descriptionFa: string;
  badgeColor: string;
  isWorking?: boolean;
  orgEnabled?: boolean;
  planAllowed?: boolean;
  canChat?: boolean;
  onQuickPrompt?: (prompt: string) => void;
};

const AiAgentHeroCard: React.FC<AiAgentHeroCardProps> = ({
  agentKey,
  titleFa,
  subtitleFa,
  descriptionFa,
  badgeColor,
  isWorking = false,
  orgEnabled = true,
  planAllowed = true,
  canChat = false,
  onQuickPrompt,
}) => {
  const theme = AGENT_HERO_THEMES[agentKey] || AGENT_HERO_THEMES.system_guide;
  const accent = badgeColor || theme.accentHex;
  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  return (
    <div
      dir="rtl"
      data-testid={`agent-hero-card-${agentKey}`}
      className="relative overflow-hidden rounded-2xl border p-4 shadow-sm transition-colors"
      style={{
        background: isDark ? theme.gradientDark : theme.gradientLight,
        borderColor: isDark ? `${accent}44` : theme.borderLight,
      }}
    >
      {renderAgentBackdropSvg(agentKey, accent)}

      <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div
          className="flex shrink-0 items-center justify-center rounded-2xl p-1.5 shadow-sm ring-1 ring-black/5 dark:ring-white/10"
          style={{ backgroundColor: isDark ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.88)' }}
        >
          <AiAgentCameoFigure
            agentKey={agentKey}
            color={accent}
            size={68}
            activeVisual={orgEnabled && planAllowed}
            isWorking={isWorking}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-base font-black text-slate-900 dark:text-white">{titleFa}</span>
            <Tag
              className="m-0 border-0 text-[10.5px] font-bold"
              style={{
                backgroundColor: `${accent}20`,
                color: isDark ? '#e2e8f0' : accent,
              }}
            >
              {theme.taglineFa}
            </Tag>
            {isWorking ? (
              <Tag color="processing" className="m-0 text-[10px]">در حال کار</Tag>
            ) : !planAllowed ? (
              <Tag color="red" className="m-0 text-[10px]">محدودیت پلن</Tag>
            ) : !orgEnabled ? (
              <Tag className="m-0 text-[10px]">خاموش</Tag>
            ) : (
              <Tag color="green" className="m-0 text-[10px]">آماده</Tag>
            )}
          </div>
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{subtitleFa}</div>
          <p className="m-0 text-[11.5px] leading-5 text-slate-600 dark:text-slate-300">{descriptionFa}</p>
        </div>
      </div>

      <div className="relative z-10 mt-3.5 space-y-2 border-t border-black/5 pt-3 dark:border-white/10">
        <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-800 dark:text-slate-100">
          <ThunderboltOutlined style={{ color: accent }} />
          <span>توانایی‌های تخصصی و حوزهٔ تسلط</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {theme.capabilitiesFa.map((cap, idx) => (
            <div
              key={`${agentKey}-cap-${idx}`}
              className="flex items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] leading-5 text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:bg-white/[0.06] dark:text-slate-200"
              style={!isDark ? { backgroundColor: theme.chipBgLight } : undefined}
            >
              <CheckCircleFilled className="mt-1 shrink-0 text-[11px]" style={{ color: accent }} />
              <span>{cap}</span>
            </div>
          ))}
        </div>

        {canChat && onQuickPrompt && theme.quickPromptsFa.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">نمونه درخواست:</span>
            {theme.quickPromptsFa.map((prompt, idx) => (
              <button
                key={`${agentKey}-prompt-${idx}`}
                type="button"
                onClick={() => onQuickPrompt(prompt)}
                className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 dark:hover:border-indigo-400 dark:hover:text-white"
              >
                <span>{prompt}</span>
                <ArrowLeftOutlined className="text-[9px]" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default AiAgentHeroCard;
