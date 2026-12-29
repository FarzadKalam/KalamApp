import React, { useMemo, useState } from 'react';
import { CheckOutlined, CloseOutlined, SearchOutlined } from '@ant-design/icons';
import { DEMO_URL } from '../siteLinks';
import {
  buildPublicPlanComparisonCategories,
  type PlanComparisonCellValue,
  type PublicPricingPlan,
} from '../../../utils/publicPlanComparisonMatrix';

const formatPriceFA = (n: number) =>
  Math.round(n).toLocaleString('fa-IR', { maximumFractionDigits: 0 });

const normalizeSearchText = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cellSignature = (value: PlanComparisonCellValue): string => {
  if (value.kind === 'included') return '1';
  if (value.kind === 'excluded') return '0';
  return `t:${value.label}`;
};

const renderCell = (value: PlanComparisonCellValue, highlighted: boolean) => {
  if (value.kind === 'included') {
    return (
      <span
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${
          highlighted ? 'bg-emerald-500/15 text-emerald-700' : 'bg-emerald-50 text-emerald-600'
        }`}
      >
        <CheckOutlined aria-hidden="true" className="text-xs" />
        <span className="sr-only">شامل این پلن است</span>
      </span>
    );
  }
  if (value.kind === 'excluded') {
    return (
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-400">
        <CloseOutlined aria-hidden="true" className="text-[11px]" />
        <span className="sr-only">شامل این پلن نیست</span>
      </span>
    );
  }
  const toneClass = value.tone === 'limited'
    ? 'border-amber-200 bg-amber-50 text-amber-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  return (
    <span className={`inline-flex items-center rounded-lg border px-2 py-1 text-xs font-bold whitespace-nowrap ${toneClass}`}>
      {value.label}
    </span>
  );
};

export const PlanComparisonMatrix: React.FC<{ plans: PublicPricingPlan[] }> = ({ plans }) => {
  const [query, setQuery] = useState('');
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');

  const categories = useMemo(
    () => buildPublicPlanComparisonCategories(plans),
    [plans],
  );

  const totalFeatureCount = useMemo(
    () => categories.reduce((sum, category) => sum + category.rows.length, 0),
    [categories],
  );

  const filteredCategories = useMemo(() => {
    const q = normalizeSearchText(query);
    return categories
      .filter((category) => activeCategoryId === 'all' || category.id === activeCategoryId)
      .map((category) => {
        const rows = category.rows.filter((row) => {
          if (onlyDifferences && row.values.length > 1) {
            const distinct = new Set(row.values.map(cellSignature));
            if (distinct.size <= 1) return false;
          }
          if (!q) return true;
          const haystack = normalizeSearchText(
            `${category.title} ${row.label} ${row.description || ''}`,
          );
          return haystack.includes(q);
        });
        return { ...category, rows };
      })
      .filter((category) => category.rows.length > 0);
  }, [activeCategoryId, categories, onlyDifferences, query]);

  const visibleRowCount = useMemo(
    () => filteredCategories.reduce((sum, category) => sum + category.rows.length, 0),
    [filteredCategories],
  );

  if (plans.length === 0) return null;

  return (
    <section id="plan-comparison-table" className="mt-16 min-w-0 max-w-full scroll-mt-28">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-black text-zinc-950 md:text-3xl">
              جدول مقایسه کامل امکانات و ماژول‌های همه پلن‌ها
            </h2>
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
              {totalFeatureCount.toLocaleString('fa-IR')} مورد قابل مقایسه
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-7 text-zinc-600">
            تمام ماژول‌ها، امکانات، سهمیه‌ها و ایجنت‌های هوش مصنوعی تازه‌سیستم را در کنار هم بین پلن‌ها بررسی کنید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckOutlined aria-hidden="true" className="text-[10px]" />
            </span>
            شامل این پلن
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-zinc-100 text-zinc-400">
              <CloseOutlined aria-hidden="true" className="text-[10px]" />
            </span>
            در این پلن نیست
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700">
            قابل افزودن: امکان تهیه جداگانه در تنظیمات حساب
          </span>
        </div>
      </div>

      <div className="mb-4 rounded-2xl border border-zinc-200 bg-zinc-50/80 p-3.5 md:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <SearchOutlined
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="جستجو در امکانات، ماژول‌ها و سهمیه‌ها..."
              aria-label="جستجو در جدول مقایسه پلن‌ها"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white pr-10 pl-4 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[rgb(var(--brand-500-rgb))] focus:outline-none"
            />
          </div>
          <button
            type="button"
            aria-pressed={onlyDifferences}
            onClick={() => setOnlyDifferences((prev) => !prev)}
            className={`inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition ${
              onlyDifferences
                ? 'border-zinc-950 bg-zinc-950 text-white'
                : 'border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400'
            }`}
          >
            فقط تفاوت‌های بین پلن‌ها
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="فیلتر دسته‌بندی امکانات">
          <button
            type="button"
            aria-pressed={activeCategoryId === 'all'}
            onClick={() => setActiveCategoryId('all')}
            className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
              activeCategoryId === 'all'
                ? 'border-zinc-950 bg-zinc-950 text-white'
                : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
            }`}
          >
            همه دسته‌ها ({totalFeatureCount.toLocaleString('fa-IR')})
          </button>
          {categories.map((category) => {
            const active = activeCategoryId === category.id;
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveCategoryId(category.id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'border-[rgb(var(--brand-600-rgb))] bg-[rgb(var(--brand-600-rgb))] text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                }`}
              >
                {category.title} ({category.rows.length.toLocaleString('fa-IR')})
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between text-xs text-zinc-500 md:hidden">
        <span>برای دیدن همه پلن‌ها جدول را به چپ و راست بکشید</span>
        <span className="font-bold text-zinc-700">{plans.length.toLocaleString('fa-IR')} پلن</span>
      </div>

      {visibleRowCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 px-6 py-10 text-center">
          <p className="text-sm font-bold text-zinc-700">موردی مطابق جستجو یا فیلتر انتخاب‌شده پیدا نشد.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOnlyDifferences(false);
              setActiveCategoryId('all');
            }}
            className="mt-3 rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-bold text-zinc-800 hover:border-zinc-950"
          >
            پاک‌کردن فیلترها
          </button>
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="plan-comparison-caption"
          className="pricing-matrix-wrapper shadow-sm"
        >
          <table className="pricing-matrix-table">
            <caption id="plan-comparison-caption" className="sr-only">
              مقایسه کامل امکانات، ماژول‌ها، سهمیه‌ها و ایجنت‌های هوش مصنوعی در همه پلن‌های تازه‌سیستم
            </caption>
            <thead>
              <tr>
                <th scope="col" className="pricing-matrix-feature-head text-right align-bottom">
                  <div className="text-sm font-black text-zinc-950">امکانات، ماژول‌ها و سهمیه‌ها</div>
                  <div className="mt-1 text-xs font-medium text-zinc-500">
                    نمایش {visibleRowCount.toLocaleString('fa-IR')} مورد
                  </div>
                </th>
                {plans.map((plan) => {
                  const messaging = String(plan.code || '').trim().toLowerCase().startsWith('cloud_messaging_');
                  const highlighted = !messaging && Boolean(plan.highlight_tag);
                  return (
                    <th
                      key={plan.id}
                      scope="col"
                      className={`pricing-matrix-plan-head text-center align-top ${
                        highlighted ? 'pricing-matrix-plan-head--highlight' : messaging ? 'pricing-matrix-plan-head--messaging' : ''
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1.5">
                        {messaging ? (
                          <span className="rounded-md border border-teal-200 bg-teal-100/90 px-2 py-0.5 text-[11px] font-black text-teal-900">
                            پیام‌رسان
                          </span>
                        ) : plan.highlight_tag ? (
                          <span
                            className="rounded-md px-2 py-0.5 text-[11px] font-black text-zinc-950"
                            style={{ background: 'rgb(var(--brand-300-rgb))' }}
                          >
                            {plan.highlight_tag}
                          </span>
                        ) : (
                          <span className="h-[22px]" aria-hidden="true" />
                        )}
                        <span className={`text-sm font-black ${highlighted ? 'text-white' : messaging ? 'text-teal-950' : 'text-zinc-950'}`}>
                          {plan.title}
                        </span>
                        <span className={`text-xs font-bold ${highlighted ? 'text-zinc-200' : 'text-zinc-600'}`}>
                          {plan.custom_price_label
                            ? plan.custom_price_label
                            : `${formatPriceFA(plan.price_monthly)} تومان / ماه`}
                        </span>
                        <a
                          href={DEMO_URL}
                          className={`mt-1 inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-[11px] font-black transition ${
                            highlighted
                              ? 'bg-white text-zinc-950 hover:bg-zinc-100'
                              : messaging
                                ? 'bg-teal-700 text-white hover:bg-teal-800'
                                : 'bg-zinc-950 text-white hover:bg-zinc-800'
                          }`}
                        >
                          شروع رایگان
                        </a>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filteredCategories.map((category) => (
                <React.Fragment key={category.id}>
                  <tr className="pricing-matrix-group-row">
                    <th scope="colgroup" colSpan={plans.length + 1} className="text-right">
                      <div className="pricing-matrix-group-inner flex flex-wrap items-baseline gap-2">
                        <span className="text-sm font-black text-zinc-950">{category.title}</span>
                        {category.description ? (
                          <span className="text-xs font-medium text-zinc-500">{category.description}</span>
                        ) : null}
                      </div>
                    </th>
                  </tr>
                  {category.rows.map((row) => (
                    <tr key={row.id} className="pricing-matrix-row">
                      <th scope="row" className="pricing-matrix-feature-cell text-right">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold leading-6 text-zinc-900">
                            {row.label}
                          </span>
                          {row.connectionBadge === 'official' ? (
                            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 whitespace-nowrap">
                              رسمی
                            </span>
                          ) : row.connectionBadge === 'unofficial' ? (
                            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 whitespace-nowrap">
                              غیررسمی
                            </span>
                          ) : null}
                          {row.addonAvailable ? (
                            <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 whitespace-nowrap">
                              قابل افزودن
                            </span>
                          ) : null}
                        </div>
                        {row.description ? (
                          <div className="mt-0.5 text-[11px] font-normal leading-5 text-zinc-500">
                            {row.description}
                          </div>
                        ) : null}
                      </th>
                      {row.values.map((value, idx) => {
                        const plan = plans[idx];
                        const messaging = String(plan?.code || '').trim().toLowerCase().startsWith('cloud_messaging_');
                        const highlighted = !messaging && Boolean(plan?.highlight_tag);
                        return (
                          <td
                            key={`${row.id}-${plan?.id || idx}`}
                            className={`pricing-matrix-value-cell text-center align-middle ${
                              highlighted ? 'pricing-matrix-value-cell--highlight' : ''
                            }`}
                          >
                            {renderCell(value, highlighted)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default PlanComparisonMatrix;
