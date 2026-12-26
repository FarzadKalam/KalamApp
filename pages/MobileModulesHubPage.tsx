import React, { useMemo, useState } from 'react';
import { Empty, Input } from 'antd';
import { AppstoreOutlined, SearchOutlined, StarOutlined } from '@ant-design/icons';
import { useWorkspaceMenuContext, type WorkspaceHubItem } from '../components/layout/WorkspaceMenuContext';
import { rankFrequentMobileRoutes, readMobileModuleUsage } from '../utils/mobileModuleUsage';

const MobileModulesHubPage: React.FC = () => {
  const { sections, orgId, userId, preferredRouteKeys, navigateToRoute } = useWorkspaceMenuContext();
  const [searchQuery, setSearchQuery] = useState('');

  const allItems = useMemo(() => {
    const map = new Map<string, WorkspaceHubItem>();
    sections.forEach((section) => {
      section.items.forEach((item) => {
        if (!map.has(item.key)) map.set(item.key, item);
      });
    });
    return map;
  }, [sections]);

  const frequentItems = useMemo<WorkspaceHubItem[]>(() => {
    const availableKeys = Array.from(allItems.keys());
    const usage = readMobileModuleUsage(orgId, userId);
    const rankedKeys = rankFrequentMobileRoutes(usage, availableKeys, preferredRouteKeys, 8);
    return rankedKeys
      .map((key) => allItems.get(key))
      .filter((item): item is WorkspaceHubItem => Boolean(item));
  }, [allItems, orgId, preferredRouteKeys, userId]);

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('fa');

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return sections;
    return sections
      .map((section) => {
        const sectionMatches = section.label.toLocaleLowerCase('fa').includes(normalizedQuery);
        const items = sectionMatches
          ? section.items
          : section.items.filter(
              (item) =>
                item.label.toLocaleLowerCase('fa').includes(normalizedQuery) ||
                item.key.toLocaleLowerCase('en').includes(normalizedQuery),
            );
        return { ...section, items };
      })
      .filter((section) => section.items.length > 0);
  }, [normalizedQuery, sections]);

  const handleOpenItem = (item: WorkspaceHubItem) => {
    navigateToRoute(item.key);
  };

  return (
    <div dir="rtl" className="mx-auto w-full max-w-4xl space-y-4 px-3 pb-6 pt-3 md:px-6 md:pt-5">
      <div className="workspace-glass-card rounded-3xl p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[rgba(var(--brand-500-rgb),0.14)] text-lg text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
              <AppstoreOutlined />
            </span>
            <div>
              <h1 className="m-0 text-base font-extrabold text-slate-900 dark:text-zinc-100">همه بخش‌ها و ماژول‌ها</h1>
              <p className="m-0 mt-0.5 text-xs text-slate-500 dark:text-zinc-400">دسترسی سریع به ماژول‌های مجاز سازمان شما</p>
            </div>
          </div>
        </div>

        <Input
          allowClear
          size="large"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          prefix={<SearchOutlined className="text-slate-400" />}
          placeholder="جست‌وجو بین بخش‌ها و ماژول‌ها..."
          className="!rounded-2xl"
        />
      </div>

      {!normalizedQuery && frequentItems.length > 0 ? (
        <section className="workspace-glass-card rounded-3xl p-4" aria-label="پراستفاده‌ترین‌های شما">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="m-0 flex items-center gap-2 text-sm font-extrabold text-[rgb(var(--brand-700-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
              <StarOutlined />
              <span>پراستفاده‌ترین‌های شما</span>
            </h2>
            <span className="text-[11px] text-slate-400 dark:text-zinc-400">مرتب‌سازی خودکار</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {frequentItems.map((item) => (
              <button
                key={`frequent:${item.key}`}
                type="button"
                onClick={() => handleOpenItem(item)}
                className="workspace-glass-tile flex flex-col items-center gap-2 rounded-2xl p-3 text-center transition-transform active:scale-95"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgba(var(--brand-500-rgb),0.12)] text-xl text-[rgb(var(--brand-600-rgb))] dark:bg-[rgba(var(--brand-400-rgb),0.16)] dark:text-[rgb(var(--brand-300-rgb))]">
                  {item.icon}
                </span>
                <span className="line-clamp-2 text-[11.5px] font-bold leading-snug text-slate-800 dark:text-zinc-100">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {filteredSections.length === 0 ? (
        <div className="workspace-glass-card rounded-3xl p-8">
          <Empty description="ماژولی با این عنوان پیدا نشد" />
        </div>
      ) : (
        filteredSections.map((section) => (
          <section key={section.key} className="workspace-glass-card rounded-3xl p-4" aria-label={section.label}>
            <div className="mb-3 flex items-center gap-2">
              {section.icon ? (
                <span className="text-base text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
                  {section.icon}
                </span>
              ) : null}
              <h2 className="m-0 text-sm font-extrabold text-slate-800 dark:text-zinc-100">{section.label}</h2>
              <span className="mr-auto text-[11px] font-semibold text-slate-400 dark:text-zinc-500">
                {section.items.length.toLocaleString('fa-IR')} مورد
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {section.items.map((item) => (
                <button
                  key={`${section.key}:${item.key}`}
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className="workspace-glass-tile flex flex-col items-center gap-2 rounded-2xl p-3 text-center transition-transform active:scale-95"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100/90 text-lg text-[rgb(var(--brand-600-rgb))] dark:bg-white/[0.06] dark:text-[rgb(var(--brand-300-rgb))]">
                    {item.icon}
                  </span>
                  <span className="line-clamp-2 text-[11.5px] font-bold leading-snug text-slate-800 dark:text-zinc-100">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
};

export default MobileModulesHubPage;
