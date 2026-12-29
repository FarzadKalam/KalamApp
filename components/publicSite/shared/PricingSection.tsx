import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  DownOutlined,
  MessageOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { supabase } from '../../../supabaseClient';
import { sitePath, DEMO_URL } from '../siteLinks';
import { SectionHeading } from '../primitives';
import { buildNonRepeatingPlanCardFeatures, getPlanCardDisplayFeatures } from '../../../utils/saasPlanDisplayFeatures';
import type { PublicPricingPlan } from '../../../utils/publicPlanComparisonMatrix';
import SeoHead from '../../cms/SeoHead';
import { getStaticPublicPageSeo } from '../../../shared/publicSiteSeo.mjs';

const LazyPlanComparisonMatrix = React.lazy(() => import('./PlanComparisonMatrix'));

const isMessagingPlan = (plan: Pick<PublicPricingPlan, 'code'>): boolean =>
  String(plan?.code || '').trim().toLowerCase().startsWith('cloud_messaging_');

const usePricingPlans = () => {
  const [plans, setPlans] = useState<PublicPricingPlan[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase.rpc('get_public_plans');
        if (Array.isArray(data) && data.length > 0) setPlans(data as PublicPricingPlan[]);
      } catch {
        /* fallback: بدون پلن */
      } finally {
        setLoaded(true);
      }
    })();
  }, []);
  return { plans, loaded };
};

const formatPriceFA = (n: number) => Math.round(n).toLocaleString('fa-IR', { maximumFractionDigits: 0 });

export const PricingSection: React.FC<{
  detailed?: boolean;
  eyebrow?: string;
  title?: string;
  text?: string;
}> = ({
  detailed = false,
  eyebrow = 'تعرفه‌ها',
  title = 'پلنی انتخاب کنید که با تیم شما رشد کند',
  text = 'تعرفه بر اساس تعداد کاربران فعال محاسبه می‌شود؛ پس از دورهٔ آزمایشی، حداقل ۳ کاربر لازم است.',
}) => {
  const { plans, loaded } = usePricingPlans();
  const [expandedPlanIds, setExpandedPlanIds] = useState<Set<string>>(() => new Set());
  const cardFeatureMap = useMemo(() => buildNonRepeatingPlanCardFeatures(plans), [plans]);
  const corePlans = useMemo(() => plans.filter((plan) => !isMessagingPlan(plan)), [plans]);
  const messagingPlans = useMemo(() => plans.filter((plan) => isMessagingPlan(plan)), [plans]);

  const togglePlanFeatures = (planId: string) => {
    setExpandedPlanIds((prev) => {
      const next = new Set(prev);
      if (next.has(planId)) next.delete(planId);
      else next.add(planId);
      return next;
    });
  };

  const renderPlanCard = (plan: PublicPricingPlan, planIndex: number) => {
    const messaging = isMessagingPlan(plan);
    const isMessagingPro = String(plan.code || '').trim().toLowerCase() === 'cloud_messaging_pro';
    const highlighted = !messaging && !!plan.highlight_tag;
    const normalizedFeatures = getPlanCardDisplayFeatures(plan, cardFeatureMap, planIndex);
    const primaryFeatures = normalizedFeatures.filter((item) => item.featured);
    const extraFeatures = normalizedFeatures.filter((item) => !item.featured);
    const expanded = expandedPlanIds.has(plan.id);
    const features = expanded ? normalizedFeatures : primaryFeatures;

    const cardClass = messaging
      ? isMessagingPro
        ? 'flex h-full flex-col rounded-2xl border-2 border-teal-500/80 bg-gradient-to-b from-teal-50/95 via-white to-white p-6 text-zinc-950 shadow-md transition hover:border-teal-600'
        : 'flex h-full flex-col rounded-2xl border border-teal-200 bg-gradient-to-b from-teal-50/60 via-white to-white p-6 text-zinc-950 transition hover:border-teal-400'
      : highlighted
        ? 'flex h-full flex-col rounded-2xl border border-zinc-950 bg-zinc-950 p-6 text-white shadow-xl transition lg:scale-[1.02]'
        : 'flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-950 transition hover:border-zinc-400';

    const checkIconStyle = messaging
      ? { color: '#0d9488' }
      : { color: highlighted ? 'rgb(var(--brand-300-rgb))' : 'rgb(var(--brand-600-rgb))' };

    return (
      <div key={plan.id} className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {messaging && (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
                <MessageOutlined aria-hidden="true" className="text-sm" />
              </span>
            )}
            <h3 className="text-xl font-black">{plan.title}</h3>
          </div>
          {messaging ? (
            <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black ${
              isMessagingPro
                ? 'bg-teal-600 text-white'
                : 'border border-teal-200 bg-teal-100/80 text-teal-900'
            }`}>
              <MessageOutlined aria-hidden="true" className="text-[11px]" />
              {plan.highlight_tag || (isMessagingPro ? 'پیام‌رسان پیشرفته' : 'پکیج پیام‌رسان')}
            </span>
          ) : plan.highlight_tag ? (
            <span className="rounded-lg px-3 py-1 text-xs font-black text-zinc-950" style={{ background: 'rgb(var(--brand-300-rgb))' }}>
              {plan.highlight_tag}
            </span>
          ) : null}
        </div>
        <p className={`mt-3 text-sm leading-7 ${highlighted ? 'text-zinc-200' : 'text-zinc-600'}`}>{plan.short_description}</p>

        <div className="mt-6">
          {plan.custom_price_label ? (
            <span className="text-2xl font-black">{plan.custom_price_label}</span>
          ) : (
            <>
              <span className="text-4xl font-black">{formatPriceFA(plan.price_monthly)}</span>
              <span className={`mr-2 text-sm ${highlighted ? 'text-zinc-300' : 'text-zinc-500'}`}>تومان به ازای هر کاربر در ماه</span>
            </>
          )}
        </div>

        <div className={`mt-2 text-xs ${highlighted ? 'text-zinc-300' : 'text-zinc-500'}`}>*حداقل {Math.max(3, Number(plan.minimum_users || 3)).toLocaleString('fa-IR')} کاربر</div>
        {plan.storage_gb && (
          <div className={`mt-1 text-xs ${highlighted ? 'text-zinc-300' : 'text-zinc-500'}`}>{plan.storage_gb}GB فضای ذخیره‌سازی</div>
        )}
        {plan.trial_days > 0 && (
          <div
            className="mt-1 text-xs font-bold"
            style={messaging ? { color: '#0f766e' } : { color: highlighted ? 'rgb(var(--brand-300-rgb))' : 'rgb(var(--brand-600-rgb))' }}
          >
            {plan.trial_days} روز آزمایشی رایگان
          </div>
        )}

        {features.length > 0 && (
          <ul className="mt-6 flex-1 space-y-3">
            {features.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2 text-sm leading-6">
                <CheckCircleOutlined className="mt-1 shrink-0" style={checkIconStyle} />
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        )}

        {extraFeatures.length > 0 && (
          <button
            type="button"
            onClick={() => togglePlanFeatures(plan.id)}
            className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-black transition ${
              messaging
                ? 'border-teal-200 bg-white/80 text-teal-900 hover:border-teal-600 hover:bg-teal-50'
                : highlighted
                  ? 'border-white/20 text-white hover:bg-white/10'
                  : 'border-zinc-200 text-zinc-800 hover:border-zinc-950 hover:bg-zinc-50'
            }`}
            aria-expanded={expanded}
          >
            {expanded ? 'مشاهده کمتر' : `مشاهده ${extraFeatures.length.toLocaleString('fa-IR')} ویژگی دیگر`}
            {expanded ? <UpOutlined /> : <DownOutlined />}
          </button>
        )}

        <a
          href={DEMO_URL}
          className={`mt-7 inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-black transition ${
            messaging
              ? isMessagingPro
                ? 'bg-teal-600 text-white hover:bg-teal-700'
                : 'bg-teal-900 text-white hover:bg-teal-800'
              : highlighted
                ? 'bg-white text-zinc-950 hover:bg-zinc-100'
                : 'bg-zinc-950 text-white hover:bg-zinc-800'
          }`}
        >
          شروع رایگان
        </a>
      </div>
    );
  };

  return (
    <section className="overflow-x-clip bg-white px-4 py-16 sm:px-5 sm:py-20">
      {detailed && <SeoHead {...getStaticPublicPageSeo('/pricing')} />}
      <div className="mx-auto min-w-0 max-w-7xl">
        <SectionHeading eyebrow={eyebrow} title={title} text={text} headingLevel={detailed ? 'h1' : 'h2'} />

        {detailed && loaded && plans.length > 0 && (
          <div className="mb-8 text-center">
            <a
              href="#plan-comparison-table"
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-sm font-black text-zinc-900 transition hover:border-zinc-950 hover:bg-white"
            >
              رفتن به جدول مقایسه کامل امکانات
              <DownOutlined className="text-xs" />
            </a>
          </div>
        )}

        {!loaded ? (
          <div className="grid gap-5 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-96 animate-pulse rounded-2xl border border-zinc-200 bg-zinc-100" />
            ))}
          </div>
        ) : (
          plans.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-zinc-300 bg-zinc-50 px-6 py-12 text-center">
              <h3 className="text-xl font-black text-zinc-900">تعرفه‌ها به‌زودی اعلام می‌شوند</h3>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-zinc-600">
                برای دریافت قیمت متناسب با اندازه و نیاز سازمانتان، درخواست دمو ثبت کنید.
              </p>
              <a href={DEMO_URL} className="mt-6 inline-flex rounded-xl bg-zinc-950 px-5 py-3 text-sm font-black text-white hover:bg-zinc-800">
                درخواست دمو و مشاوره
              </a>
            </div>
          ) : (
            <div className="space-y-8">
              {corePlans.length > 0 && (
                <div className={`grid gap-5 ${corePlans.length === 1 ? 'grid-cols-1' : corePlans.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
                  {corePlans.map((plan, index) => renderPlanCard(plan, index))}
                </div>
              )}

              {messagingPlans.length > 0 && (
                <div className="rounded-3xl border border-teal-200/90 bg-gradient-to-b from-teal-50/50 to-white p-4 sm:p-5 md:p-6">
                  <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
                        <MessageOutlined aria-hidden="true" />
                      </span>
                      <div>
                        <h3 className="text-lg font-black text-teal-950">پکیج‌های اختصاصی پیام‌رسان سازمانی</h3>
                        <p className="text-xs leading-6 text-teal-800/80">
                          ویژه تیم‌هایی که تمرکزشان روی ارتباطات یکپارچه، پاسخگویی مشتریان و شبکه‌های اجتماعی است.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className={`grid gap-5 ${messagingPlans.length === 1 ? 'grid-cols-1' : messagingPlans.length === 2 ? 'md:grid-cols-2' : 'lg:grid-cols-3'}`}>
                    {messagingPlans.map((plan, index) => renderPlanCard(plan, corePlans.length + index))}
                  </div>
                </div>
              )}
            </div>
          )
        )}

        {detailed && loaded && plans.length > 0 && (
          <Suspense
            fallback={
              <div className="mt-16 h-96 animate-pulse rounded-2xl border border-zinc-200 bg-zinc-100" />
            }
          >
            <LazyPlanComparisonMatrix plans={plans} />
          </Suspense>
        )}

        {detailed && (
          <div className="mt-12 rounded-3xl border border-zinc-200 bg-gradient-to-b from-zinc-50 to-white p-6 md:p-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <span className="inline-flex items-center rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-black text-zinc-700">
                  دموهای اختصاصی اصناف
                </span>
                <h2 className="mt-3 text-2xl font-black text-zinc-950">
                  دموهای آماده متناسب با نوع کسب‌وکار شما
                </h2>
                <p className="mt-2 max-w-3xl text-sm leading-7 text-zinc-600">
                  برخی ماژول‌ها و گردش‌کارهای تخصصی (مانند مدیریت تابلوهای تبلیغات محیطی، خطوط تولید یا نوبت‌دهی) به‌صورت اختصاصی برای اصناف مرتبط پیکربندی شده‌اند.
                </p>
              </div>
              <a
                href={DEMO_URL}
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-zinc-950 px-5 py-3 text-sm font-black text-white transition hover:bg-zinc-800"
              >
                درخواست دموی اختصاصی صنف شما
              </a>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  title: 'تبلیغات محیطی و کانون‌های آگهی',
                  text: 'مدیریت تابلوها و سازه‌ها، وضعیت اکران و رزرو، نقشه جانمایی، قراردادها و صورت‌حساب مشتریان.',
                },
                {
                  title: 'شرکت‌های تولیدی و کارگاهی',
                  text: 'فرمول تولید (BOM)، سفارش تولید تکی و گروهی، مدیریت انبار و قفسه‌ها و بهای تمام‌شده.',
                },
                {
                  title: 'کلینیک‌ها، سالن‌ها و مراکز خدماتی',
                  text: 'رزرواسیون و نوبت‌دهی آنلاین، مدیریت منابع و ظرفیت، یادآوری پیامکی و باشگاه مشتریان.',
                },
                {
                  title: 'فروشگاه‌ها، پخش و فروش آنلاین',
                  text: 'کاتالوگ آنلاین، فاکتور فروشگاهی سریع، اتصال به وردپرس و ووکامرس، انبارداری و سامانه مودیان.',
                },
              ].map((item) => (
                <div key={item.title} className="rounded-2xl border border-zinc-200 bg-white p-4">
                  <h3 className="text-sm font-black text-zinc-950">{item.title}</h3>
                  <p className="mt-2 text-xs leading-6 text-zinc-600">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-10 rounded-2xl border border-zinc-200 bg-zinc-50 p-6 lg:flex lg:items-center lg:justify-between">
          <div>
            <h3 className="text-xl font-black text-zinc-950">نسخه لوکال کامل</h3>
            <p className="mt-2 max-w-3xl text-sm leading-7 text-zinc-600">
              نصب روی سرور سازمان شما، همه ماژول‌ها، کنترل کامل داده، قرارداد اختصاصی و پشتیبانی سالانه. قیمت پیشنهادی از ۲۹۰ میلیون تومان شروع می‌شود.
            </p>
          </div>
          <a href={DEMO_URL} className="mt-5 inline-flex rounded-xl border border-zinc-950 px-5 py-3 text-sm font-black text-zinc-950 hover:bg-zinc-950 hover:text-white lg:mt-0">
            مشاوره نسخه لوکال
          </a>
        </div>
        <p className="mt-5 text-center text-sm leading-7 text-zinc-500">
          هزینه پیامک، خط VoIP، مصرف AI مازاد، فضای اضافه، مهاجرت داده و توسعه اختصاصی جداگانه محاسبه می‌شود.
        </p>
        {!detailed && (
          <div className="mt-6 text-center">
            <Link to={sitePath('/pricing')} className="inline-flex items-center gap-2 text-sm font-black text-zinc-950">
              مقایسه کامل پلن‌ها <ArrowLeftOutlined />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
};

export default PricingSection;
