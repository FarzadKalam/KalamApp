import { cloneElement, isValidElement, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ElementRef, type ReactElement } from 'react';
import { Button, Empty, Input, Pagination, Popover, Spin, type InputRef } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import AdaptivePickerSurface from '../AdaptivePickerSurface';
import { fetchPermissionAvailability, type PermissionAvailability } from '../../hooks/usePermissionAvailability';
import { MODULES } from '../../moduleRegistry';
import { supabase } from '../../supabaseClient';
import { renderModuleIcon } from '../../utils/moduleIcons';
import { fetchSessionBootstrap } from '../../utils/sessionCache';
import { DASHBOARD_PERMISSION_KEY, resolvePreferredRoleModuleIds, type PermissionMap } from '../../utils/permissions';
import { isModuleListCreateShortcut, MODULE_LIST_CREATE_SHORTCUT } from '../../utils/moduleListShortcut';
import {
  DASHBOARD_QUICK_ADD_PAGE_SIZE,
  getDashboardQuickAddShortcutIndex,
  rankDashboardCreateModules,
  searchDashboardCreateModules,
  type DashboardQuickAddModule,
} from '../../utils/dashboardQuickAdd';

const BillboardStatusChangeModal = lazy(() => import('../billboards/BillboardStatusChangeModal'));
const HISTORY_LIMIT = 200;
const HISTORY_DAYS = 90;
const QUICK_ADD_STALE_TIME_MS = 5 * 60_000;
const QUICK_ADD_GC_TIME_MS = 15 * 60_000;
const HISTORY_TIMEOUT_MS = 4_000;

type CreateBaseResult =
  | { allowed: false }
  | { allowed: true; permissions: PermissionMap; availability: PermissionAvailability };

const loadCreateBase = async (orgId: string, userId: string): Promise<CreateBaseResult> => {
  const [session, availability] = await Promise.all([
    fetchSessionBootstrap(supabase),
    fetchPermissionAvailability({ orgId }),
  ]);
  const permissions = session.permissions;
  if (session.orgId !== orgId || session.user?.id !== userId || !permissions
    || permissions[DASHBOARD_PERMISSION_KEY]?.view === false
    || permissions[DASHBOARD_PERMISSION_KEY]?.fields?.quick_add === false) {
    return { allowed: false };
  }
  return { allowed: true, permissions, availability };
};

const loadCreateHistory = async (orgId: string, userId: string, signal?: AbortSignal) => {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return [];
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timeoutId = window.setTimeout(() => controller.abort(), HISTORY_TIMEOUT_MS);
  try {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - HISTORY_DAYS);
    const historyQuery = supabase.from('changelogs').select('module_id,record_id')
      .eq('org_id', orgId).eq('user_id', userId).eq('action', 'create')
      .gte('created_at', cutoff.toISOString()).order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT);
    const queryWithAbort = typeof historyQuery.abortSignal === 'function'
      ? historyQuery.abortSignal(controller.signal)
      : historyQuery;
    const history = await queryWithAbort;
    return history.error ? [] : history.data || [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeoutId);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
};

type Props = { orgId: string; userId: string; isMobile: boolean };

export default function DashboardQuickAdd({ orgId, userId, isMobile }: Props) {
  const navigate = useNavigate();
  const triggerRef = useRef<ElementRef<typeof Button>>(null);
  const searchRef = useRef<InputRef>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [billboardOpen, setBillboardOpen] = useState(false);
  const baseCatalog = useQuery({
    queryKey: ['dashboard-create-modules-base', orgId, userId],
    queryFn: () => loadCreateBase(orgId, userId),
    enabled: Boolean(orgId && userId),
    staleTime: QUICK_ADD_STALE_TIME_MS,
    cacheTime: QUICK_ADD_GC_TIME_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const usageHistory = useQuery({
    queryKey: ['dashboard-create-modules-history', orgId, userId],
    queryFn: ({ signal }) => loadCreateHistory(orgId, userId, signal),
    enabled: Boolean(orgId && userId),
    staleTime: QUICK_ADD_STALE_TIME_MS,
    cacheTime: QUICK_ADD_GC_TIME_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const modules = useMemo(() => {
    if (!baseCatalog.data?.allowed) return [];
    return rankDashboardCreateModules({
      modules: MODULES,
      permissions: baseCatalog.data.permissions,
      availability: baseCatalog.data.availability,
      activity: usageHistory.data || [],
      preferredModuleIds: resolvePreferredRoleModuleIds(baseCatalog.data.permissions, MODULES),
    });
  }, [baseCatalog.data, usageHistory.data]);
  const isInitialLoading = baseCatalog.isLoading && !baseCatalog.data;
  const hasInitialError = baseCatalog.isError && !baseCatalog.data;
  const filtered = useMemo(() => searchDashboardCreateModules(modules, query), [modules, query]);
  const effectivePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / DASHBOARD_QUICK_ADD_PAGE_SIZE)));
  const first = (effectivePage - 1) * DASHBOARD_QUICK_ADD_PAGE_SIZE;
  const visible = filtered.slice(first, first + DASHBOARD_QUICK_ADD_PAGE_SIZE);
  const showShortcuts = !isMobile && !query.trim() && effectivePage === 1 && !isInitialLoading && !hasInitialError && Boolean(baseCatalog.data);

  const show = useCallback(() => {
    setQuery('');
    setPage(1);
    setOpen(true);
  }, []);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const selectModule = useCallback((module: DashboardQuickAddModule) => {
    close(false);
    if (module.moduleId === 'billboard_status_changes') setBillboardOpen(true);
    else navigate(`/${module.moduleId}/create`);
  }, [close, navigate]);

  const focusSearch = useCallback((visible: boolean) => {
    if (visible) searchRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => focusSearch(true));
    return () => window.cancelAnimationFrame(frame);
  }, [focusSearch, isMobile, open]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!open && !billboardOpen && isModuleListCreateShortcut(event)) {
        event.preventDefault();
        show();
        return;
      }
      if (isMobile || !open || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      const module = showShortcuts ? filtered[getDashboardQuickAddShortcutIndex(event)] : undefined;
      if (module) {
        event.preventDefault();
        selectModule(module);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [billboardOpen, close, filtered, isMobile, open, selectModule, show, showShortcuts]);

  const button = (
    <Button
      ref={triggerRef}
      type="primary"
      icon={<PlusOutlined aria-hidden="true" />}
      className="dashboard-quick-add-trigger"
      aria-label="افزودن سریع"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? 'dashboard-quick-add-content' : undefined}
      aria-keyshortcuts={MODULE_LIST_CREATE_SHORTCUT}
      title={!isMobile ? MODULE_LIST_CREATE_SHORTCUT : undefined}
      onClick={isMobile ? show : undefined}
    >
      افزودن سریع
    </Button>
  );

  const body = open ? (
    <div id="dashboard-quick-add-content" className="dashboard-quick-add-content" dir="rtl">
      {!isMobile && (
        <div className="dashboard-quick-add-heading">
          <h2>افزودن سریع</h2>
          <kbd dir="ltr">{MODULE_LIST_CREATE_SHORTCUT}</kbd>
        </div>
      )}
      <Input
        ref={searchRef}
        type="search"
        aria-label="جستجوی ماژول برای ایجاد رکورد"
        placeholder="جستجوی ماژول‌ها"
        prefix={<SearchOutlined aria-hidden="true" />}
        allowClear
        autoFocus
        value={query}
        onChange={(event) => { setQuery(event.target.value); setPage(1); }}
        onPressEnter={() => {
          if (!isInitialLoading && !hasInitialError && visible[0]) selectModule(visible[0]);
        }}
      />
      {isInitialLoading ? (
        <div className="dashboard-quick-add-state" role="status"><Spin size="small" /> در حال دریافت ماژول‌ها</div>
      ) : hasInitialError ? (
        <div className="dashboard-quick-add-state" role="status">
          دریافت ماژول‌های مجاز انجام نشد.
          <Button size="small" onClick={() => void baseCatalog.refetch()}>تلاش دوباره</Button>
        </div>
      ) : visible.length ? (
        <>
          <ul className="dashboard-quick-add-list" aria-label={query.trim() ? 'نتیجهٔ جستجو' : 'ماژول‌های قابل ایجاد'}>
            {visible.map((module, index) => (
              <li key={module.moduleId}>
                <button
                  type="button"
                  className="dashboard-quick-add-item"
                  aria-keyshortcuts={showShortcuts ? `Alt+${index + 1}` : undefined}
                  onClick={() => selectModule(module)}
                >
                  <span className="dashboard-quick-add-icon" aria-hidden="true">{renderModuleIcon(MODULES[module.moduleId])}</span>
                  <span className="dashboard-quick-add-label">{module.createLabel}</span>
                  {showShortcuts && <kbd dir="ltr" aria-hidden="true">Alt+{index + 1}</kbd>}
                </button>
              </li>
            ))}
          </ul>
          {filtered.length > DASHBOARD_QUICK_ADD_PAGE_SIZE && (
            <nav aria-label="صفحه‌بندی ماژول‌ها">
              <Pagination
                className="dashboard-quick-add-pagination"
                size="small"
                current={effectivePage}
                onChange={setPage}
                total={filtered.length}
                pageSize={DASHBOARD_QUICK_ADD_PAGE_SIZE}
                showSizeChanger={false}
                showTitle={false}
                responsive
                itemRender={(number, type, element) => {
                  if (!isValidElement(element)) return element;
                  const pageNumber = number.toLocaleString('fa-IR');
                  const label = type === 'page' ? `صفحهٔ ${pageNumber}`
                    : { prev: 'صفحهٔ قبل', next: 'صفحهٔ بعد', 'jump-prev': 'چند صفحه قبل', 'jump-next': 'چند صفحه بعد' }[type];
                  const item = element as ReactElement<{ 'aria-label'?: string }>;
                  return type === 'page'
                    ? cloneElement(item, { 'aria-label': label }, pageNumber)
                    : cloneElement(item, { 'aria-label': label });
                }}
              />
            </nav>
          )}
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={query.trim() ? 'ماژولی پیدا نشد.' : 'ماژولی برای ایجاد رکورد در دسترس نیست.'} />}
    </div>
  ) : null;

  return (
    <>
      {isMobile ? (
        <>
          {button}
          <AdaptivePickerSurface open={open} title="افزودن سریع" closeLabel="بستن" onClose={() => close()}>
            {body}
          </AdaptivePickerSurface>
        </>
      ) : (
        <Popover
          trigger="click"
          placement="bottomRight"
          open={open}
          afterOpenChange={focusSearch}
          onOpenChange={(next) => { if (next) show(); else close(false); }}
          content={<div role="dialog" aria-label="افزودن سریع">{body}</div>}
          styles={{ body: { padding: 0 } }}
        >
          {button}
        </Popover>
      )}
      {billboardOpen && (
        <Suspense fallback={null}>
          <BillboardStatusChangeModal open onClose={() => setBillboardOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
