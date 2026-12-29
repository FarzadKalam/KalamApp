import {useVoipConnectionPolicy} from '../hooks/useVoipConnectionPolicy';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Layout as AntLayout, Button, Dropdown, App, Input, Spin, Popconfirm, Tooltip } from 'antd';
import type { InputRef, MenuProps } from 'antd';
import { 
  AppstoreOutlined,
  DashboardOutlined,
  TeamOutlined,
  SettingOutlined,
  SearchOutlined,
  UserOutlined,
  LogoutOutlined,
  HomeOutlined,
  BankOutlined,
  BarChartOutlined,
  FileTextOutlined,
  CheckSquareOutlined,
  ExclamationCircleOutlined,
  ProjectOutlined,
  NodeIndexOutlined,
  DeleteOutlined,
  DollarOutlined,
  ToolOutlined,
  ReloadOutlined,
  ArrowLeftOutlined,
  CloudServerOutlined,
  MessageOutlined,
  ReadOutlined,
  GiftOutlined,
  InstagramOutlined,
  CalendarOutlined,
  RobotOutlined,
  PhoneOutlined,
  MenuFoldOutlined,
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import GlobalRetailBarcodeHost from './invoices/GlobalRetailBarcodeHost';
import { canFieldAction } from '../utils/fieldAccess';
import { supabase } from '../supabaseClient';
import { signOutLocalSession } from '../utils/authSession';
import { MODULES } from '../moduleRegistry';
import AppVersionUpdateBanner from './AppVersionUpdateBanner';
import { getTutorialContexts } from '../utils/tutorialContexts';
import { SUPPORT_READ_EVENT } from '../utils/supportTickets';
import {
  ACCOUNTING_PERMISSION_KEY,
  AI_AGENTS_PERMISSION_KEY,
  CUSTOMER_CLUB_PERMISSION_KEY,
  REPORTS_PERMISSION_KEY,
  SETTINGS_PERMISSION_KEY,
  SAAS_ADMIN_PERMISSION_KEY,
  SUPPORT_TICKETS_PERMISSION_KEY,
  resolveCommunicationsPermissions,
  resolveFilesAccessPermissions,
  resolveGoalsAccessPermissions,
  resolveSiteBuilderPermissions,
  resolvePreferredRoleModuleIds,
  type PermissionMap,
} from '../utils/permissions';
import { CUSTOMER_CLUB_FEATURE } from '../utils/customerClub';
import { CUSTOMER_PORTAL_FEATURE, CUSTOMER_PORTAL_TICKETS_PERMISSION } from '../utils/customerPortal';
import { DATA_MIGRATION_HUB_PLAN_FEATURE, hasCurrentOrgPlanFeature, RESERVATIONS_PLAN_FEATURE, VOIP_WEBPHONE_PLAN_FEATURE } from '../utils/saasPlanFeatures';
import { hasCurrentOrgPlanModule } from '../utils/saasPlanModules';
import { fetchSessionBootstrap } from '../utils/sessionCache';
import { RECYCLE_BIN_ROUTE } from '../utils/recycleBin';
import {
  buildGlobalSearchModules,
  isGlobalSearchQueryReady,
  mergeGlobalSearchGroups,
  searchGlobalRecords,
  splitGlobalSearchModulesByPriority,
  type GlobalSearchGroup,
} from '../utils/globalSearch';
import {
  clearCurrentOrgDemoData,
  getCurrentOrgDemoSeedStatus,
  getDemoDataAdminErrorMessage,
} from '../utils/demoDataAdmin';
import {
  getOrgSaasStatus,
  requestTrialRenewal,
  resolveTrialDaysLeft,
} from '../utils/orgSaasStatus';
import { resolveHrDashboardHref } from '../utils/hrFilters';
import ProfileAvatar from './common/ProfileAvatar';
import { PROFILE_AVATAR_UPDATED_EVENT, type ProfileAvatarUpdatedDetail } from '../utils/profileAvatarEvents';
import useUserAnnouncements from '../hooks/useUserAnnouncements';
import UserAnnouncementsBanner from './announcements/UserAnnouncementsBanner';
import UserAnnouncementsPopupHost from './announcements/UserAnnouncementsPopupHost';
import DrawerInteractionRecovery from './DrawerInteractionRecovery';
import AiAssistantLauncher from './communications/AiAssistantLauncher';
import AiSparkleIcon from './ai/AiSparkleIcon';
import ActionIcon from './common/ActionIcon';
import NotificationUnreadBadge from './notifications/NotificationUnreadBadge';
import MainSidebar from './layout/MainSidebar';
import { resolveSidebarLayout } from '../utils/sidebarLayout';
import './layout/WorkspaceChrome.css';
import HeaderSearchSurface from './layout/HeaderSearchSurface';
import OrganizationAccessModal from './OrganizationAccessModal';
import { resolveMobileKeyboardViewport } from '../utils/mobileKeyboardViewport';
import { ADVERTISING_CAMPAIGNS_MODULE_ID } from '../utils/advertisingCampaigns';
import { renderModuleIcon } from '../utils/moduleIcons';
import { CONTENT_CALENDAR_PLAN_FEATURE } from '../modules/contentCalendarsConfig';
import { SaasReadonlyContext } from './saas/SaasReadonlyContext';
import { BILLBOARD_STATUS_MANAGEMENT_PLAN_FEATURE } from '../utils/billboardStatusChanges';
import { isSelfHostedDeployment } from '../utils/runtimeConfig';
import { WorkspaceMenuContext, buildWorkspaceHubSections } from './layout/WorkspaceMenuContext';
import { recordMobileModuleVisit } from '../utils/mobileModuleUsage';
import { useVoipState } from '../utils/voipStore';
import { isNativeCapacitorApp } from '../utils/nativeBridge';

const { Header, Content } = AntLayout;
const NotificationsPopover = React.lazy(() => import('./NotificationsPopover'));
const EmailComposerHost = React.lazy(() => import('./email/EmailComposerHost'));
const GlobalTaskProcessModalHost = React.lazy(() => import('./tasks/GlobalTaskProcessModalHost'));
const GoalProgressSlider = React.lazy(() => import('./goals/GoalProgressSlider'));
const WebPhoneWidget = React.lazy(() => import('./voip/WebPhoneWidget'));
import WebPhoneHeaderButton from './voip/WebPhoneHeaderButton';

interface LayoutProps {
  children: React.ReactNode;
  isDarkMode: boolean;
  toggleTheme: () => void;
  brandShortName: string;
  brandLogoUrl?: string | null;
  preloadRoute?: (href: string) => Promise<unknown> | void;
}

const Layout: React.FC<LayoutProps> = ({ children, isDarkMode, toggleTheme, brandShortName, brandLogoUrl, preloadRoute }) => {
  const { message: messageApi, modal } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const initialIsMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  const [collapsed, setCollapsed] = useState(true);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [isMobile, setIsMobile] = useState(initialIsMobile);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);
  const voipState = useVoipState();
  const isNativeAppShell = useMemo(() => isNativeCapacitorApp(), []);
  const orgVoipPolicy=useVoipConnectionPolicy(currentUserProfile?.org_id,currentUserProfile?.voip_enabled===true,currentUserProfile?.id);
  const browserVoipEnabled=orgVoipPolicy.data?.enabled===true;
  const [resolvedOrgId, setResolvedOrgId] = useState<string | null | undefined>(undefined);
  const [saasAdminOrgVerified, setSaasAdminOrgVerified] = useState(false);
  const [breadcrumb, setBreadcrumb] = useState<{ moduleTitle?: string; moduleId?: string; recordName?: string } | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<GlobalSearchGroup[]>([]);
  const [searchTouched, setSearchTouched] = useState(false);
  const [refreshingPage, setRefreshingPage] = useState(false);
  const [isDemoOrg, setIsDemoOrg] = useState(false);
  const [hasDemoBatch, setHasDemoBatch] = useState(false);
  const [clearingDemoData, setClearingDemoData] = useState(false);
  const [orgTrialDaysLeft, setOrgTrialDaysLeft] = useState<number | null>(null);
  const [orgIsReadonly, setOrgIsReadonly] = useState(false);
  const [orgBillingReadonly, setOrgBillingReadonly] = useState(false);
  const [orgNextBillingInvoice, setOrgNextBillingInvoice] = useState<{ total_irt: number; due_at: string; status: string } | null>(null);
  const [renewalRequesting, setRenewalRequesting] = useState(false);
  const [rolePermissions, setRolePermissions] = useState<PermissionMap>({});
  const [rolePermissionsReady, setRolePermissionsReady] = useState(false);
  const [supportAdminAccess, setSupportAdminAccess] = useState(false);
  const [supportWorkflowAccess, setSupportWorkflowAccess] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  const [saasWorkflowAccess, setSaasWorkflowAccess] = useState(false);
  const [customerClubFeatureEnabled, setCustomerClubFeatureEnabled] = useState(true);
  const [customerPortalFeatureEnabled, setCustomerPortalFeatureEnabled] = useState(false);
  const [instagramInboxFeatureEnabled, setInstagramInboxFeatureEnabled] = useState(false);
  const [advertisingCampaignsModuleEnabled, setAdvertisingCampaignsModuleEnabled] = useState(false);
  const [billboardsModuleEnabled, setBillboardsModuleEnabled] = useState(false);
  const [contentCalendarFeatureEnabled, setContentCalendarFeatureEnabled] = useState(false);
  const [dataMigrationHubFeatureEnabled, setDataMigrationHubFeatureEnabled] = useState(false);
  const [reservationsFeatureEnabled, setReservationsFeatureEnabled] = useState(false);
  const [billboardStatusManagementFeatureEnabled, setBillboardStatusManagementFeatureEnabled] = useState(true);
  const [voipWebphoneFeatureEnabled, setVoipWebphoneFeatureEnabled] = useState(false);
  const [alertsDrawerMounted, setAlertsDrawerMounted] = useState(false);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [sessionBootstrapError, setSessionBootstrapError] = useState<any>(null);
  const [organizationModalOpen, setOrganizationModalOpen] = useState(false);
  const searchRef = useRef<InputRef>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchRequestRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const dismissGlobalSearch = useCallback(() => {
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    searchRequestRef.current += 1;
    setGlobalSearch('');
    setSearchResults([]);
    setSearchTouched(false);
    setSearchLoading(false);
  }, []);
  useEffect(() => { dismissGlobalSearch(); }, [currentUser?.id, resolvedOrgId, dismissGlobalSearch]);
  const wasMobileViewportRef = useRef(initialIsMobile);
  const normalMobileViewportHeightRef = useRef(0);
  const keyboardVisibleRef = useRef(false);
  const previousPathnameRef = useRef(location.pathname);
  const sidebarNavigationRef = useRef('');
  const latestNavigationStateRef = useRef({
    pathname: location.pathname,
    search: location.search || '',
    isMobile: initialIsMobile,
  });
  latestNavigationStateRef.current = {
    pathname: location.pathname,
    search: location.search || '',
    isMobile,
  };

  const applySessionBootstrapSnapshot = useCallback((snapshot: any, isMounted = true) => {
    if (!isMounted) return;
    const user = snapshot.user;
    setCurrentUser(user);
    setSessionBootstrapError(snapshot.bootstrapError || null);
    if (user?.id) {
      setCurrentUserProfile(snapshot.profile || null);
      setResolvedOrgId(snapshot.bootstrapError ? undefined : (snapshot.orgId || null));
      setRolePermissions((snapshot.permissions || {}) as PermissionMap);
    } else {
      setCurrentUserProfile(null);
      setResolvedOrgId(null);
      setRolePermissions({});
    }
  }, []);

  const retrySessionBootstrap = useCallback(async () => {
    setRolePermissionsReady(false);
    try {
      const snapshot = await fetchSessionBootstrap(supabase, { force: true });
      applySessionBootstrapSnapshot(snapshot);
    } finally {
      setRolePermissionsReady(true);
    }
  }, [applySessionBootstrapSnapshot]);

  useEffect(() => {
    if (!currentUser?.id) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchSessionBootstrap(supabase, { force: true }).then(snapshot => applySessionBootstrapSnapshot(snapshot));
    };
    window.addEventListener('focus', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(interval); };
  }, [currentUser?.id, applySessionBootstrapSnapshot]);

  // مجوز نمایش بخش «تازه سیستم» فقط با permission نقش تعیین نمی‌شود؛
  // سازمان جاری نیز باید یکی از سازمان‌های واقعی مدیر SaaS باشد.
  useEffect(() => {
    let active = true;
    setSaasAdminOrgVerified(false);
    setSupportAdminAccess(false);
    setSupportWorkflowAccess(false);
    setSaasWorkflowAccess(false);
    if (!currentUser?.id || !resolvedOrgId) return () => { active = false; };
    void supabase.rpc('current_user_is_saas_admin_org').then(({ data, error }) => {
      if (active) setSaasAdminOrgVerified(!error && data === true);
    });
    void supabase.rpc('support_is_operator', { p_permission: 'support_view' }).then(({ data, error }) => {
      if (active) setSupportAdminAccess(!error && data === true);
    });
    void supabase.rpc('support_is_operator', { p_permission: 'support_workflows' }).then(({ data, error }) => {
      if (active) setSupportWorkflowAccess(!error && data === true);
    });
    void supabase.rpc('saas_lifecycle_workflows_allowed').then(({ data, error }) => {
      if (active) setSaasWorkflowAccess(!error && data === true);
    });
    return () => { active = false; };
  }, [currentUser?.id, resolvedOrgId]);

  useEffect(() => {
    if (!currentUser?.id || !resolvedOrgId) { setSupportUnread(0); return; }
    let active = true;
    const refresh = () => { void supabase.rpc('support_unread_total').then(({ data, error }) => {
      if (active) setSupportUnread(error ? 0 : Math.max(0, Number(data || 0)));
    }); };
    refresh();
    window.addEventListener(SUPPORT_READ_EVENT, refresh);
    const timer = window.setInterval(refresh, 15000);
    const channel = supabase.channel(`org:${resolvedOrgId}:notifications`, { config: { private: true } } as any)
      .on('broadcast', { event: 'support_tickets_changed' }, refresh).subscribe();
    return () => { active = false; window.clearInterval(timer); window.removeEventListener(SUPPORT_READ_EVENT, refresh); void supabase.removeChannel(channel); };
  }, [currentUser?.id, resolvedOrgId]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setCustomerClubFeatureEnabled(true);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(CUSTOMER_CLUB_FEATURE, { defaultEnabled: true })
      .then((enabled) => {
        if (active) setCustomerClubFeatureEnabled(enabled);
      })
      .catch(() => {
        if (active) setCustomerClubFeatureEnabled(true);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setBillboardsModuleEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanModule('billboards', { defaultEnabled: false })
      .then((enabled) => { if (active) setBillboardsModuleEnabled(enabled); })
      .catch(() => { if (active) setBillboardsModuleEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setBillboardStatusManagementFeatureEnabled(true);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(BILLBOARD_STATUS_MANAGEMENT_PLAN_FEATURE, { defaultEnabled: true })
      .then((enabled) => { if (active) setBillboardStatusManagementFeatureEnabled(enabled); })
      .catch(() => { if (active) setBillboardStatusManagementFeatureEnabled(true); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setVoipWebphoneFeatureEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(VOIP_WEBPHONE_PLAN_FEATURE, { defaultEnabled: false })
      .then((enabled) => { if (active) setVoipWebphoneFeatureEnabled(enabled); })
      .catch(() => { if (active) setVoipWebphoneFeatureEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setContentCalendarFeatureEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(CONTENT_CALENDAR_PLAN_FEATURE, { defaultEnabled: false })
      .then((enabled) => { if (active) setContentCalendarFeatureEnabled(enabled); })
      .catch(() => { if (active) setContentCalendarFeatureEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setDataMigrationHubFeatureEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(DATA_MIGRATION_HUB_PLAN_FEATURE, { defaultEnabled: false })
      .then((enabled) => { if (active) setDataMigrationHubFeatureEnabled(enabled); })
      .catch(() => { if (active) setDataMigrationHubFeatureEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setInstagramInboxFeatureEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature('instagram_inbox', { defaultEnabled: false })
      .then((enabled) => { if (active) setInstagramInboxFeatureEnabled(enabled); })
      .catch(() => { if (active) setInstagramInboxFeatureEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    if (!rolePermissionsReady || !currentUser?.id) {
      setAdvertisingCampaignsModuleEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanModule(ADVERTISING_CAMPAIGNS_MODULE_ID, { defaultEnabled: false })
      .then((enabled) => { if (active) setAdvertisingCampaignsModuleEnabled(enabled); })
      .catch(() => { if (active) setAdvertisingCampaignsModuleEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissionsReady]);

  useEffect(() => {
    document.documentElement.classList.add('kalam-app-shell-lock');
    document.body.classList.add('kalam-app-shell-lock');

    return () => {
      document.documentElement.classList.remove('kalam-app-shell-lock');
      document.body.classList.remove('kalam-app-shell-lock');
    };
  }, []);
  useEffect(() => {
    const saasPermission = rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY];
    const isSaasAdmin = saasPermission?.view === true || saasPermission?.edit === true;
    if (isSaasAdmin) {
      setReservationsFeatureEnabled(true);
      return;
    }
    if (!rolePermissionsReady || !currentUser?.id) {
      setReservationsFeatureEnabled(false);
      return;
    }
    let active = true;
    void hasCurrentOrgPlanFeature(RESERVATIONS_PLAN_FEATURE, { defaultEnabled: false, force: true })
      .then((enabled) => { if (active) setReservationsFeatureEnabled(enabled); })
      .catch(() => { if (active) setReservationsFeatureEnabled(false); });
    return () => { active = false; };
  }, [currentUser?.id, rolePermissions, rolePermissionsReady]);

  const preloadRouteNow = useCallback((href: string) => {
    if (!href || !preloadRoute) return Promise.resolve();
    return Promise.resolve(preloadRoute(href)).catch(() => undefined);
  }, [preloadRoute]);

  const resolveSidebarHref = useCallback((href: string) => {
    if (href === '/hr') return resolveHrDashboardHref('/hr');
    return href;
  }, []);

  const scheduleRoutePreload = useCallback((href: string) => {
    const resolvedHref = resolveSidebarHref(href);
    if (!resolvedHref || !preloadRoute) return;
    const requestIdle = (window as any).requestIdleCallback as ((callback: () => void, options?: { timeout?: number }) => number) | undefined;
    if (requestIdle) {
      requestIdle(() => { void preloadRouteNow(resolvedHref); }, { timeout: 800 });
      return;
    }
    window.setTimeout(() => { void preloadRouteNow(resolvedHref); }, 80);
  }, [preloadRoute, preloadRouteNow, resolveSidebarHref]);

  const handleSidebarNavigate = useCallback((href: string) => {
    const resolvedHref = resolveSidebarHref(href);
    if (!resolvedHref) return;
    const latestNavigationState = latestNavigationStateRef.current;
    const targetPath = String(resolvedHref).split(/[?#]/)[0] || resolvedHref;
    if (targetPath === '/ai') {
      setCollapsed(true);
      navigate('/ai', { state: { forceNewThread: true, aiEntrySource: 'layout' } });
      window.setTimeout(() => { sidebarNavigationRef.current = ''; }, 350);
      return;
    }
    if (latestNavigationState.pathname === targetPath && latestNavigationState.search === (resolvedHref.includes('?') ? `?${resolvedHref.split('?')[1].split('#')[0]}` : '')) {
      if (latestNavigationState.isMobile) setCollapsed(true);
      return;
    }
    if (sidebarNavigationRef.current === resolvedHref) return;
    sidebarNavigationRef.current = resolvedHref;
    setCollapsed(true);
    navigate(resolvedHref);
    window.setTimeout(() => {
      if (sidebarNavigationRef.current === resolvedHref) {
        sidebarNavigationRef.current = '';
      }
    }, 350);
  }, [navigate, resolveSidebarHref]);

  const handleSidebarLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    disabled?: boolean
  ) => {
    if (disabled) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    const isModifiedClick =
      event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey;

    if (isModifiedClick) {
      event.stopPropagation();
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    handleSidebarNavigate(href);
  };

  const buildSidebarLabel = (label: React.ReactNode, href?: string, disabled?: boolean) => {
    if (!href) {
      return <span className="sidebar-menu-label">{label}</span>;
    }

    return (
      <a
        href={disabled ? undefined : href}
        aria-disabled={disabled || undefined}
        className={`sidebar-menu-link ${disabled ? 'is-disabled' : ''}`}
        onPointerEnter={(event) => {
          if (!disabled && event.pointerType !== 'touch') scheduleRoutePreload(href);
        }}
        onFocus={() => !disabled && scheduleRoutePreload(href)}
        onClick={(event) => handleSidebarLinkClick(event, href, disabled)}
        onAuxClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
      >
        <span className="sidebar-menu-link__text">{label}</span>
      </a>
    );
  };

  const buildSidebarIcon = (icon: React.ReactNode, href?: string, disabled?: boolean) => {
    if (!href || !icon) return icon;

    return (
      <a
        href={disabled ? undefined : href}
        aria-disabled={disabled || undefined}
        className={`sidebar-menu-icon-link ${disabled ? 'is-disabled' : ''}`}
        onPointerEnter={(event) => {
          if (!disabled && event.pointerType !== 'touch') scheduleRoutePreload(href);
        }}
        onFocus={() => !disabled && scheduleRoutePreload(href)}
        onClick={(event) => handleSidebarLinkClick(event, href, disabled)}
        onAuxClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
      >
        {icon}
      </a>
    );
  };

  const mapSidebarMenuItems = (items: NonNullable<MenuProps['items']>): MenuProps['items'] =>
    items.map((item) => {
      if (!item || typeof item !== 'object' || !('key' in item)) return item;

      const href = typeof item.key === 'string' && item.key.startsWith('/') ? resolveSidebarHref(item.key) : undefined;
      const label = 'label' in item ? item.label : null;
      const moduleId = href ? href.slice(1).split('/')[0] : '';
      const configuredModuleIcon = moduleId && MODULES[moduleId]
        ? renderModuleIcon(MODULES[moduleId], { className: 'text-[16px]' })
        : null;
      const nextItem: any = {
        ...item,
        label: buildSidebarLabel(label, href, Boolean((item as any).disabled)),
        icon: buildSidebarIcon((item as any).icon || configuredModuleIcon, href, Boolean((item as any).disabled)),
      };

      if ('children' in item && Array.isArray(item.children) && item.children.length > 0) {
        nextItem.popupClassName = 'app-main-sider-submenu-popup workspace-sidebar-submenu';
        nextItem.popupOffset = [-8, 4];
        nextItem.children = mapSidebarMenuItems(item.children);
      }

      return nextItem;
    });

  const findMenuPath = useCallback((
    items: NonNullable<MenuProps['items']>,
    targetKey: string,
    parents: string[] = []
  ): string[] => {
    for (const item of items) {
      if (!item || typeof item !== 'object' || !('key' in item)) continue;
      const itemKey = String(item.key);
      if (itemKey === targetKey) {
        return [...parents, itemKey];
      }
      if ('children' in item && Array.isArray(item.children) && item.children.length > 0) {
        const nested = findMenuPath(item.children, targetKey, [...parents, itemKey]);
        if (nested.length > 0) return nested;
      }
    }
    return [];
  }, []);

  useEffect(() => {
    let isMounted = true;
    const updateViewportVars = () => {
      const visualViewport = window.visualViewport;
      const layoutViewportHeight = window.innerHeight;
      const viewportHeight = visualViewport?.height || layoutViewportHeight;
      const viewportOffsetTop = visualViewport?.offsetTop || 0;
      const activeElement = document.activeElement as HTMLElement | null;
      const isTextInputFocused = Boolean(
        activeElement
        && (
          activeElement.tagName === 'INPUT'
          || activeElement.tagName === 'TEXTAREA'
          || activeElement.getAttribute('contenteditable') === 'true'
        )
      );
      const mobileViewport = window.innerWidth < 768;
      const visibleViewportBottom = Math.round(viewportHeight + viewportOffsetTop);
      const previousKeyboardVisible = keyboardVisibleRef.current;

      // Keep one full-height measurement while an input is focused. This also
      // handles Android WebViews that resize window.innerHeight with the OSK.
      if (
        !mobileViewport
        || normalMobileViewportHeightRef.current === 0
        || (!isTextInputFocused && !previousKeyboardVisible && visibleViewportBottom >= normalMobileViewportHeightRef.current - 40)
      ) {
        normalMobileViewportHeightRef.current = Math.max(0, visibleViewportBottom);
      }

      const viewportState = resolveMobileKeyboardViewport({
        isMobile: mobileViewport,
        normalViewportHeight: normalMobileViewportHeightRef.current || visibleViewportBottom,
        visualViewportHeight: viewportHeight,
        visualViewportOffsetTop: viewportOffsetTop,
        isTextInputFocused,
        wasKeyboardVisible: previousKeyboardVisible,
      });

      keyboardVisibleRef.current = viewportState.keyboardVisible;
      document.documentElement.style.setProperty('--app-viewport-height', `${viewportState.appViewportHeight}px`);
      document.documentElement.style.setProperty('--app-viewport-offset-top', `${viewportState.viewportOffsetTop}px`);
      document.documentElement.style.setProperty('--app-keyboard-inset', `${viewportState.keyboardInset}px`);
      document.documentElement.style.setProperty('--app-mobile-footer-height', viewportState.keyboardVisible ? '0px' : (isNativeAppShell ? '76px' : '64px'));
      setIsKeyboardVisible(viewportState.keyboardVisible);
    };

    const getUser = async () => {
      try {
        const snapshot = await fetchSessionBootstrap(supabase);
        applySessionBootstrapSnapshot(snapshot, isMounted);
      } finally {
        if (isMounted) setRolePermissionsReady(true);
      }
    };
    getUser();

    const handleResize = () => {
      const width = window.innerWidth;
      const mobile = width < 768;
      const wasMobile = wasMobileViewportRef.current;
      wasMobileViewportRef.current = mobile;
      updateViewportVars();

      setIsMobile(mobile);
      
      if (mobile && !wasMobile) {
        setCollapsed(true);
      }
    };

    const handleOrientationChange = () => {
      normalMobileViewportHeightRef.current = 0;
      keyboardVisibleRef.current = false;
      window.requestAnimationFrame(handleResize);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('scroll', handleResize);
    window.addEventListener('focusin', handleResize);
    window.addEventListener('focusout', handleResize);
    window.addEventListener('orientationchange', handleOrientationChange);
    return () => {
      isMounted = false;
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('scroll', handleResize);
      window.removeEventListener('focusin', handleResize);
      window.removeEventListener('focusout', handleResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, [applySessionBootstrapSnapshot]);

  useEffect(() => {
    const orgId = currentUserProfile?.org_id;
    if (!orgId) {
      setIsDemoOrg(false);
      setHasDemoBatch(false);
      setOrgTrialDaysLeft(null);
      setOrgIsReadonly(false);
      setOrgBillingReadonly(false);
      setOrgNextBillingInvoice(null);
      return;
    }
    let cancelled = false;

    (async () => {
      const saasRes = await getOrgSaasStatus().catch(() => null);
      if (cancelled) return;

      const nextIsDemoOrg = Boolean(saasRes?.is_demo);
      setIsDemoOrg(nextIsDemoOrg);
      setHasDemoBatch(false);
      if (saasRes) {
        setOrgIsReadonly(Boolean(saasRes.is_readonly));
        setOrgBillingReadonly(Boolean(saasRes.billing_readonly));
        setOrgNextBillingInvoice(saasRes.next_billing_invoice ? {
          total_irt: Number(saasRes.next_billing_invoice.total_irt || 0),
          due_at: saasRes.next_billing_invoice.due_at,
          status: saasRes.next_billing_invoice.status,
        } : null);
        setOrgTrialDaysLeft(resolveTrialDaysLeft(saasRes.trial_ends_at ?? null));
      } else {
        setOrgIsReadonly(false);
        setOrgBillingReadonly(false);
        setOrgNextBillingInvoice(null);
        setOrgTrialDaysLeft(null);
      }

      if (!nextIsDemoOrg) return;

      const seedRes = await getCurrentOrgDemoSeedStatus({ orgId: resolvedOrgId }).catch(() => null);
      if (cancelled) return;
      setHasDemoBatch(Boolean(seedRes?.has_seeded_batch));
    })();
    return () => { cancelled = true; };
  }, [currentUserProfile?.org_id, resolvedOrgId]);

  const isAccountStatusRoute = location.pathname === '/settings' && new URLSearchParams(location.search).get('tab') === 'account';

  const handleClearDemoData = useCallback(async () => {
    if (!isDemoOrg) {
      messageApi.warning('حذف داده‌های دمو فقط برای سازمان‌های دمو فعال است.');
      return;
    }
    setClearingDemoData(true);
    try {
      await clearCurrentOrgDemoData({ orgId: resolvedOrgId });
      setHasDemoBatch(false);
      messageApi.success('داده‌های دمو با موفقیت حذف شد.');
      window.location.reload();
    } catch (err) {
      messageApi.error(getDemoDataAdminErrorMessage(err, 'حذف داده‌های دمو ناموفق بود.'));
    } finally {
      setClearingDemoData(false);
    }
  }, [isDemoOrg, messageApi]);

  const handleRequestRenewal = useCallback(async () => {
    setRenewalRequesting(true);
    try {
      const res = await requestTrialRenewal();
      if (res.success) {
        messageApi.success(res.message);
      } else {
        messageApi.error(res.message);
      }
    } finally {
      setRenewalRequesting(false);
    }
  }, [messageApi]);

  const canViewModule = (moduleId: string) => rolePermissions?.[moduleId]?.view !== false;
  const canViewSettingsRoot = rolePermissions?.[SETTINGS_PERMISSION_KEY]?.view !== false;
  const canViewOrgKnowledge = canViewSettingsRoot && rolePermissions?.[SETTINGS_PERMISSION_KEY]?.fields?.ai_knowledge !== false;
  const saasAdminPermissions = rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY] || {};
  const saasAdminPermissionFields = saasAdminPermissions.fields || {};
  const canViewSaasAdmin = Boolean(
    saasAdminOrgVerified && (
      saasAdminPermissions.view
      || saasAdminPermissions.edit
      || saasAdminPermissionFields.edit_orgs
      || saasAdminPermissionFields.edit_requests
      || saasAdminPermissionFields.edit_user_announcements
      || saasAdminPermissionFields.demo_override
    )
  );
  const canViewSupportCustomer = !saasAdminOrgVerified && rolePermissions?.[SUPPORT_TICKETS_PERMISSION_KEY]?.view !== false;
  const canViewAccountingDashboard = rolePermissions?.[ACCOUNTING_PERMISSION_KEY]?.view !== false;
  const canViewCashBank =
    canViewAccountingDashboard &&
    canFieldAction(rolePermissions?.[ACCOUNTING_PERMISSION_KEY], 'cash_bank_page', 'view') &&
    canFieldAction(rolePermissions?.cash_bank_operations, 'amount', 'view');
  const canViewAccountingSettings =
    canViewAccountingDashboard &&
    rolePermissions?.[ACCOUNTING_PERMISSION_KEY]?.fields?.settings_links !== false;
  const canViewAccountingBatchPosting =
    canViewAccountingDashboard &&
    rolePermissions?.[ACCOUNTING_PERMISSION_KEY]?.fields?.batch_posting !== false &&
    rolePermissions?.journal_entries?.edit !== false;
  const canViewAccountingReports =
    canViewAccountingDashboard &&
    rolePermissions?.[ACCOUNTING_PERMISSION_KEY]?.fields?.reports_hub !== false &&
    rolePermissions?.journal_entries?.view !== false &&
    rolePermissions?.chart_of_accounts?.view !== false;
  const canViewAccountingFiscalClosing =
    canViewAccountingDashboard &&
    rolePermissions?.[ACCOUNTING_PERMISSION_KEY]?.fields?.fiscal_closing !== false &&
    rolePermissions?.journal_entries?.edit !== false &&
    rolePermissions?.fiscal_years?.view !== false;
  const canViewDataMigrationHub =
    dataMigrationHubFeatureEnabled &&
    ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices', 'chart_of_accounts']
      .some((mod) => rolePermissions?.[mod]?.edit !== false);
  const canViewReportsHub =
    rolePermissions?.[REPORTS_PERMISSION_KEY]?.view !== false &&
    rolePermissions?.[REPORTS_PERMISSION_KEY]?.fields?.hub_page !== false;
  const canViewGoalsHub = resolveGoalsAccessPermissions(rolePermissions).canViewHub;
  const canViewSiteBuilder = resolveSiteBuilderPermissions(rolePermissions).canView;
  useEffect(() => {
    let active = true;
    setCustomerPortalFeatureEnabled(false);
    if (currentUser?.id && resolvedOrgId && rolePermissions?.[CUSTOMER_PORTAL_TICKETS_PERMISSION]?.view === true) {
      void hasCurrentOrgPlanFeature(CUSTOMER_PORTAL_FEATURE).then((enabled) => {
        if (active) setCustomerPortalFeatureEnabled(enabled);
      }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [currentUser?.id, resolvedOrgId, rolePermissions]);
  const canViewCustomerPortalTickets = customerPortalFeatureEnabled && rolePermissions?.[CUSTOMER_PORTAL_TICKETS_PERMISSION]?.view === true;
  const canViewCustomerClub =
    customerClubFeatureEnabled &&
    rolePermissions?.[CUSTOMER_CLUB_PERMISSION_KEY]?.view !== false;
  const filesAccess = resolveFilesAccessPermissions(rolePermissions);
  const communicationsAccess = resolveCommunicationsPermissions(rolePermissions);
  const canViewAiAgentsWorkspace =
    communicationsAccess.canUseWorkspace &&
    rolePermissions?.[AI_AGENTS_PERMISSION_KEY]?.view !== false;
  const canViewInstagramInbox = instagramInboxFeatureEnabled && (
    rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY]?.view === true
    || rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY]?.edit === true
    || rolePermissions?.instagram_conversations?.view === true
  );
  const canViewAdvertisingCampaigns = advertisingCampaignsModuleEnabled && canViewModule(ADVERTISING_CAMPAIGNS_MODULE_ID);
  const canViewBillboards = billboardsModuleEnabled && canViewModule('billboards');
  const canViewContentCalendars = contentCalendarFeatureEnabled && canViewModule('content_calendars');
  const canViewContentCalendarIdeas = contentCalendarFeatureEnabled && canViewModule('content_calendar_ideas');
  const canViewReservations = reservationsFeatureEnabled && canViewModule('reservations');
  const canViewBillboardStatusChanges = billboardsModuleEnabled && billboardStatusManagementFeatureEnabled && canViewModule('billboard_status_changes');
  const {
    headerAnnouncements: userHeaderAnnouncements,
    popupAnnouncements: userPopupAnnouncements,
    dismissAnnouncement: dismissUserAnnouncement,
  } = useUserAnnouncements({
    surface: 'user_panel',
    path: `${location.pathname}${location.search || ''}`,
  });

  useEffect(() => {
    const handleAvatarUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ProfileAvatarUpdatedDetail>).detail;
      const profileId = String(detail?.profileId || '').trim();
      if (!profileId) return;
      setCurrentUserProfile((prev: any) => {
        if (String(prev?.id || '') !== profileId) return prev;
        return {
          ...(prev || {}),
          avatar_url: detail?.avatarUrl || null,
          full_name: detail?.fullName ?? prev?.full_name ?? null,
        };
      });
    };

    window.addEventListener(PROFILE_AVATAR_UPDATED_EVENT, handleAvatarUpdated as EventListener);
    return () => {
      window.removeEventListener(PROFILE_AVATAR_UPDATED_EVENT, handleAvatarUpdated as EventListener);
    };
  }, []);

  useEffect(() => {
    const profileId = String(currentUserProfile?.id || currentUser?.id || '').trim();
    if (!profileId) return;

    let isSubscribed = false;
    const channel = supabase
      .channel(`layout-profile-avatar-${profileId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${profileId}` },
        (payload) => {
          const nextProfile = payload.new as Record<string, any>;
          setCurrentUserProfile((prev: any) => ({ ...(prev || {}), ...(nextProfile || {}) }));
        },
      )
      .subscribe((status) => {
        isSubscribed = status === 'SUBSCRIBED';
      });

    return () => {
      if (isSubscribed) {
        void supabase.removeChannel(channel);
        return;
      }
      void channel.unsubscribe();
    };
  }, [currentUser?.id, currentUserProfile?.id]);

  // Keep the sidebar open by default only on the dashboard. Avoid toggling it
  // between non-dashboard pages, which creates a distracting open/close flash.
  useEffect(() => {
    if (isMobile) {
      setCollapsed(true);
      previousPathnameRef.current = location.pathname;
      return;
    }

    if (location.pathname === '/') {
      setCollapsed((prev) => (prev ? false : prev));
    } else if (previousPathnameRef.current !== location.pathname) {
      setCollapsed((prev) => (prev ? prev : true));
    }

    previousPathnameRef.current = location.pathname;
  }, [location.pathname, isMobile]);

  const handleLogout = () => {
    modal.confirm({
      title: 'خروج از حساب کاربری',
      icon: <ExclamationCircleOutlined />,
      content: 'آیا مطمئن هستید که می‌خواهید خارج شوید؟',
      okText: 'بله، خروج',
      cancelText: 'انصراف',
      okType: 'danger',
      onOk: async () => {
        try {
          await signOutLocalSession();
          navigate('/login');
          messageApi.success('با موفقیت خارج شدید');
        } catch (error) {
          messageApi.error('خطا در خروج از سیستم');
        }
      },
    });
  };

  const rawMenuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
    return [
      { key: '/', icon: <DashboardOutlined />, label: 'داشبورد' },
      {
        key: 'communications',
        icon: <MessageOutlined />,
        label: 'ارتباطات',
        children: [
          { key: '/messages', icon: <MessageOutlined />, label: 'پیام‌رسانی', disabled: !communicationsAccess.canUseWorkspace },
          { key: '/instagram', icon: <NotificationUnreadBadge kind="instagram"><InstagramOutlined /></NotificationUnreadBadge>, label: 'صندوق اینستاگرام', disabled: !canViewInstagramInbox },
          { key: '/ai', icon: <NotificationUnreadBadge kind="ai"><AiSparkleIcon className="h-4 w-4" /></NotificationUnreadBadge>, label: 'دستیار هوشمند سازمان', disabled: !communicationsAccess.canUseWorkspace },
          { key: '/ai/agents', icon: <RobotOutlined />, label: 'میز کار ایجنت‌ها', disabled: !canViewAiAgentsWorkspace },
          { key: '/secretariat_documents', label: 'نامه‌ها و مکاتبات', disabled: !canViewModule('secretariat_documents') },
          { key: `/${ADVERTISING_CAMPAIGNS_MODULE_ID}`, label: 'کمپین‌های تبلیغاتی', disabled: !canViewAdvertisingCampaigns },
        ],
      },
      {
        key: 'resources',
        icon: <AppstoreOutlined />,
        label: 'منابع',
        children: [
          { key: '/products', label: 'کالاها و خدمات' },
          { key: '/price_lists', label: 'لیست قیمت‌ها', disabled: !canViewModule('price_lists') },
          { key: '/product_bundles', label: 'پکیج‌ها', disabled: !canViewModule('product_bundles') },
          { key: '/customers', label: 'مشتریان' },
          { key: '/suppliers', label: 'تامین کنندگان' },
          { key: '/warehouses', label: 'انبارها' },
          { key: '/shelves', label: 'قفسه‌ها' },
          { key: '/assets', label: 'اموال', disabled: !canViewModule('assets') },
          { key: '/stock_transfers', label: 'تردد کالاها و حواله‌ها', disabled: !canViewModule('stock_transfers') },
          {
            key: 'billboards',
            label: 'تبلیغات محیطی',
            children: [
              { key: '/billboards', label: 'تابلوها', disabled: !canViewBillboards },
              { key: '/billboard_status_changes', label: 'تغییر وضعیت تبلیغات محیطی', disabled: !canViewBillboardStatusChanges },
            ],
          },
          { key: '/delivery_forms', label: 'فرم‌های تحویل', disabled: !canViewModule('delivery_forms') },
        ]
      },
      {
        key: 'projects',
        icon: <ProjectOutlined />,
        label: 'پروژه‌ها',
        children: [
          { key: '/projects', label: 'پروژه‌ها' },
          { key: '/content_calendars', label: 'تقویم‌های محتوایی', disabled: !canViewContentCalendars },
          { key: '/content_calendar_ideas', label: 'بانک ایده‌ها', disabled: !canViewContentCalendarIdeas },
        ]
      },
      {
        key: 'reservations',
        icon: <CalendarOutlined />,
        label: 'رزرواسیون',
        children: [
          { key: '/reservations', label: 'تقویم و رزروها', disabled: !canViewReservations },
          { key: '/reservation_resources', label: 'منابع قابل رزرو', disabled: !canViewReservations },
          { key: '/settings?tab=reservation_settings', label: 'تنظیمات رزرواسیون', disabled: !canViewReservations },
        ],
      },
      {
        key: 'sales_and_purchase',
        icon: <DollarOutlined />,
        label: 'خرید و فروش',
        children: [
          { key: '/marketing_leads', label: 'بازاریابی' },
          { key: '/personas', label: 'پرسونا', disabled: !canViewModule('personas') },
          { key: '/customer-club', label: 'باشگاه مشتریان', icon: <GiftOutlined />, disabled: !canViewCustomerClub },
          { key: '/customer-portal-tickets', label: 'تیکت‌های مشتریان', disabled: !canViewCustomerPortalTickets },
          { key: '/invoices', label: 'فاکتورهای فروش' },
          { key: '/purchase_invoices', label: 'فاکتورهای خرید' },
          { key: '/expense_documents', label: 'هزینه‌ها', disabled: !canViewModule('expense_documents') },
          { key: '/sales_return_invoices', label: 'فاکتورهای برگشت از فروش', disabled: !canViewModule('sales_return_invoices') },
          { key: '/purchase_return_invoices', label: 'فاکتورهای برگشت از خرید', disabled: !canViewModule('purchase_return_invoices') },
        ]
      },
      {
        key: 'accounting',
        icon: <BankOutlined />,
        label: 'حسابداری',
        children: [
          { key: '/accounting', label: 'داشبورد حسابداری', disabled: !canViewAccountingDashboard },
          { key: '/accounting/batch-posting', label: 'صدور سند گروهی', disabled: !canViewAccountingBatchPosting },
          { key: '/cash_bank_operations', label: 'نقد و بانک' },
          { key: '/payroll_slips', label: 'فیش‌های حقوقی', disabled: !canViewModule('payroll_slips') },
          { key: '/journal_entries', label: 'اسناد حسابداری', disabled: !canViewModule('journal_entries') },
          {
            key: '/accounting/account-review',
            label: 'مرور حساب ها',
            disabled: !canViewModule('journal_entries') || !canViewModule('chart_of_accounts'),
          },
          {
            key: '/operational_account_turnovers',
            label: 'گردش حساب عملیاتی',
            disabled: !canViewModule('operational_account_turnovers'),
          },
          { key: '/accounting/reports', label: 'گزارشات حسابداری', disabled: !canViewAccountingReports },
          { key: '/accounting/fiscal-closing', label: 'بستن سال مالی', disabled: !canViewAccountingFiscalClosing },
          { key: '/chart_of_accounts', label: 'جدول حساب ها', disabled: !canViewModule('chart_of_accounts') },
          { key: '/cheques', label: 'چک ها', disabled: !canViewModule('cheques') },
          { key: '/barters', label: 'تهاترها', disabled: !canViewModule('barters') },
          { key: '/accounting/settings', label: 'تنظیمات حسابداری', disabled: !canViewAccountingSettings },
        ]
      },
      {
        key: 'hr',
        icon: <TeamOutlined />,
        label: 'منابع انسانی',
        children: [
          { key: '/hr', label: 'داشبورد منابع انسانی' },
          { key: '/tasks', label: 'فعالیت ها' },
          { key: '/employees', label: 'کارکنان' },
          { key: '/job_descriptions', label: 'شرح شغل‌ها', disabled: !canViewModule('job_descriptions') },
          { key: '/mbti_assessments', label: 'تست‌های شخصیت‌شناسی', disabled: !canViewModule('mbti_assessments') },
          { key: '/employee_contracts', label: 'قراردادهای کارکنان', disabled: !canViewModule('employee_contracts') },
          { key: '/recruitment_applicants', label: 'متقاضیان استخدام', disabled: !canViewModule('recruitment_applicants') },
          { key: '/attendance_logs', label: 'تردد' },
          { key: '/work_schedules', label: 'برنامه حضور' },
          { key: '/employee_advances', label: 'مساعده‌ها', disabled: !canViewModule('employee_advances') },
          { key: '/leave_requests', label: 'مرخصی‌ها' },
          { key: '/overtime_requests', label: 'اضافه‌کاری‌ها' },
          { key: '/mission_requests', label: 'ماموریت‌ها' },
        ]
      },
      {
        key: 'reports',
        icon: <BarChartOutlined />,
        label: 'گزارشات',
        children: [
          { key: '/reports', label: 'گزارش‌ساز', disabled: !canViewReportsHub },
          { key: '/automation_execution_reports', label: 'گزارشات فرآیند و اتوماسیون', disabled: !canViewModule('automation_execution_reports') },
          { key: '/sms_delivery_reports', label: 'گزارشات ارسال پیامک', disabled: !canViewModule('sms_delivery_reports') },
          { key: '/email_delivery_reports', label: 'گزارش‌های ایمیل', disabled: !canViewModule('email_delivery_reports') },
          { key:'/contact-center',label:'مرکز تماس',disabled:!canViewModule('voip_call_reports') },
          { key: '/voip_call_reports', label: 'گزارش تماس‌های VoIP', disabled: !canViewModule('voip_call_reports') },
          { key: '/counterparty_bot_groups', label: 'گروه‌های بات', disabled: !canViewModule('counterparty_bot_groups') },
        ],
      },
      {
        key: 'processes',
        icon: <NodeIndexOutlined />,
        label: 'فرآیندها',
        children: [
          { key: '/process_templates', label: 'الگوهای فرآیند' },
          { key: '/process_runs', label: 'اجرای فرآیندها' },
        ],
      },
      {
        key: 'tools',
        icon: <ToolOutlined />,
        label: 'ابزارها',
        children: [
          { key: '/data-migration', label: 'مهاجرت و ورود اطلاعات', disabled: !canViewDataMigrationHub },
          { key: '/web_forms', label: 'وب فرم‌ها', disabled: !canViewModule('web_forms') },
          { key: '/surveys', label: 'نظرسنجی‌ها', disabled: !canViewModule('surveys') },
          { key: '/instructions', label: 'دستورالعمل‌ها', disabled: !canViewModule('instructions') },
          { key: '/site-builder', label: 'سایت‌ساز و کارت ویزیت', disabled: !canViewSiteBuilder },
          { key: '/goals', label: 'اهداف', disabled: !canViewGoalsHub },
          { key: '/org-knowledge', icon: <AiSparkleIcon className="h-4 w-4" />, label: 'دانش سازمان', disabled: !canViewOrgKnowledge },
          ...(isSelfHostedDeployment() ? [{ key: '/installation', icon: <CloudServerOutlined />, label: 'وضعیت نصب اختصاصی' }] : []),
          { key: '/production_orders', label: 'سفارشات تولید' },
          { key: '/gallery', label: 'مدیریت فایل‌ها' },
          { key: RECYCLE_BIN_ROUTE, icon: <DeleteOutlined />, label: 'سطل بازیافت' },
        ]
      },
      ...(canViewSaasAdmin ? [{
        key: 'taze_system',
        icon: <CloudServerOutlined />,
        label: 'تازه سیستم',
        children: [
          { key: '/taze-system', label: 'داشبورد SaaS' },
          { key: '/saas_users', label: 'همه کاربران' },
          { key: '/saas_orgs', label: 'سازمان‌ها' },
          ...(saasAdminPermissions.view && saasAdminPermissionFields.local_view === true ? [{ key: '/saas_local_installations', label: 'نصب‌های اختصاصی' }] : []),
          { key: '/saas_demo_requests', label: 'درخواست‌های دمو' },
          ...(saasWorkflowAccess ? [{ key: '/taze-system/workflows', label: 'گردش‌کار سازمان‌ها، کاربران و دموها' }] : []),
          { key: '/saas_user_announcements', label: 'اعلانات کاربران' },
          { key: '/taze-system/plans', label: 'پلن‌ها' },
          { key: '/taze-system/catalog', label: 'افزونه‌های فروشگاه' },
          { key: '/taze-system/api-docs', label: 'مستندات API' },
          { key: '/taze-system/ai-settings', label: 'تنظیمات هوش مصنوعی' },
          { key: '/taze-system/instagram-settings', label: 'اتصال مرکزی اینستاگرام' },
          { key: '/taze-system/seniority-rates', label: 'نرخ سنوات' },
          { key: '/taze-system/backups', label: 'بکاپ و بازیابی' },
          {
            key: 'cms_group',
            icon: <ReadOutlined />,
            label: 'مدیریت محتوا',
            children: [
              { key: '/taze-system/landing', label: 'صفحه اصلی سایت' },
              { key: '/cms_pages', label: 'صفحات سایت' },
              { key: '/cms_blog_posts', label: 'پست‌های بلاگ' },
              { key: '/cms_tutorial_posts', label: 'آموزش‌ها' },
              { key: '/cms_tutorial_series', label: 'دوره‌های آموزشی' },
              { key: '/cms_categories', label: 'دسته‌بندی‌ها' },
              { key: '/cms_tags', label: 'برچسب‌ها' },
            ],
          },
        ],
      }] : []),
      { key: '/settings', icon: <SettingOutlined />, label: 'تنظیمات' },
    ];
  }, [canViewAccountingBatchPosting, canViewAccountingDashboard, canViewAccountingFiscalClosing, canViewAccountingReports, canViewAccountingSettings, canViewAdvertisingCampaigns, canViewContentCalendarIdeas, canViewContentCalendars, canViewCustomerClub, canViewCustomerPortalTickets, canViewDataMigrationHub, canViewGoalsHub, canViewSiteBuilder, canViewInstagramInbox, canViewOrgKnowledge, canViewReportsHub, canViewSaasAdmin, canViewSupportCustomer, supportAdminAccess, supportWorkflowAccess, supportUnread, saasWorkflowAccess, communicationsAccess.canUseWorkspace, rolePermissions]);

  const visibleRawMenuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
    const canShowMenuKey = (key?: string) => {
      if (!key) return true;
      switch (key) {
        case '/':
          return true;
        case '/accounting':
          return canViewAccountingDashboard;
        case '/accounting/batch-posting':
          return canViewAccountingBatchPosting;
        case '/accounting/reports':
          return canViewAccountingReports;
        case '/accounting/fiscal-closing':
          return canViewAccountingFiscalClosing;
        case '/data-migration':
          return canViewDataMigrationHub;
        case '/cash_bank':
        case '/cash_bank_operations':
          return canViewCashBank;
        case '/accounting/settings':
          return canViewAccountingSettings;
        case '/reports':
          return canViewReportsHub;
        case '/customer-club':
          return canViewCustomerClub;
        case '/customer-portal-tickets':
          return canViewCustomerPortalTickets;
        case `/${ADVERTISING_CAMPAIGNS_MODULE_ID}`:
          return canViewAdvertisingCampaigns;
        case '/content_calendars':
          return canViewContentCalendars;
        case '/content_calendar_ideas':
          return canViewContentCalendarIdeas;
        case '/messages':
        case '/instagram':
        case '/ai':
          return key === '/instagram' ? canViewInstagramInbox : communicationsAccess.canUseWorkspace;
        case '/ai/agents':
          return canViewAiAgentsWorkspace;
        case '/gallery':
          return filesAccess.canViewGallery;
        case RECYCLE_BIN_ROUTE:
          return filesAccess.canViewRecycleBin;
        case '/settings':
          return canViewSettingsRoot;
        case '/org-knowledge':
          return canViewOrgKnowledge;
        case '/goals':
          return canViewGoalsHub;
        case '/site-builder':
          return canViewSiteBuilder;
        case '/taze-system':
        case '/taze-system/tickets':
          return key === '/taze-system/tickets' ? supportAdminAccess : canViewSaasAdmin;
        case '/taze-system/tickets/workflows':
          return supportAdminAccess && supportWorkflowAccess;
        case '/taze-system/workflows':
          return canViewSaasAdmin && saasWorkflowAccess;
        case '/saas_users':
        case '/saas_orgs':
        case '/saas_demo_requests':
        case '/saas_user_announcements':
        case '/taze-system/plans':
        case '/taze-system/catalog':
        case '/taze-system/api-docs':
        case '/taze-system/ai-settings':
        case '/taze-system/instagram-settings':
        case '/taze-system/seniority-rates':
        case '/taze-system/backups':
        case '/cms_blog_posts':
        case '/cms_tutorial_posts':
        case '/cms_tutorial_series':
        case '/cms_categories':
        case '/cms_tags':
          return canViewSaasAdmin;
        case '/saas_local_installations':
          return canViewSaasAdmin && rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY]?.view === true && rolePermissions?.[SAAS_ADMIN_PERMISSION_KEY]?.fields?.local_view === true;
        case '/installation':
          return isSelfHostedDeployment();
        case '/support/tickets':
          return canViewSupportCustomer;
        case '/accounting/account-review':
          return canViewModule('journal_entries') && canViewModule('chart_of_accounts');
        default: {
          if (!key.startsWith('/')) return true;
          const moduleId = key.slice(1).split('/')[0];
          return canViewModule(moduleId);
        }
      }
    };

    const filterItems = (items: NonNullable<MenuProps['items']>): NonNullable<MenuProps['items']> =>
      items.reduce<NonNullable<MenuProps['items']>>((acc, item) => {
        if (!item || typeof item !== 'object' || !('key' in item)) return acc;
        const nextItem: any = { ...item };
        if ('children' in item && Array.isArray(item.children)) {
          nextItem.children = filterItems(item.children);
          if (!nextItem.children.length) return acc;
          acc.push(nextItem);
          return acc;
        }
        if (canShowMenuKey(String(item.key || ''))) {
          acc.push(nextItem);
        }
        return acc;
      }, []);

    return filterItems(rawMenuItems);
  }, [
    rawMenuItems,
    canViewAccountingBatchPosting,
    canViewAccountingDashboard,
    canViewAccountingFiscalClosing,
    canViewAccountingReports,
    canViewAccountingSettings,
    canViewAdvertisingCampaigns,
    canViewCashBank,
    canViewCustomerClub,
    canViewCustomerPortalTickets,
    canViewDataMigrationHub,
    canViewGoalsHub,
    canViewSiteBuilder,
    canViewReportsHub,
    canViewSettingsRoot,
    canViewOrgKnowledge,
    canViewSaasAdmin,
    canViewSupportCustomer,
    supportAdminAccess,
    supportWorkflowAccess,
    filesAccess.canViewGallery,
    filesAccess.canViewRecycleBin,
    communicationsAccess.canUseWorkspace,
    rolePermissions,
  ]);

  const menuItems = useMemo<MenuProps['items']>(() => {
    return mapSidebarMenuItems(visibleRawMenuItems);
  }, [location.pathname, location.search, visibleRawMenuItems]);
  const selectedSidebarKey = useMemo(() => {
    if (location.pathname === '/ai' && new URLSearchParams(location.search).get('prototype') === 'omni') {
      return '/ai';
    }
    return location.pathname;
  }, [location.pathname, location.search]);

  const searchableGlobalSearchModules = useMemo(
    () => buildGlobalSearchModules(MODULES, rolePermissions),
    [rolePermissions]
  );
  const globalSearchCacheNamespace = useMemo(
    () => `${String(resolvedOrgId || '')}:${String(currentUser?.id || '')}:${JSON.stringify(rolePermissions)}`,
    [resolvedOrgId, currentUser?.id, rolePermissions]
  );
  const prioritizedGlobalSearchModules = useMemo(
    () => splitGlobalSearchModulesByPriority(searchableGlobalSearchModules),
    [searchableGlobalSearchModules]
  );

  const sidebarAncestorKeys = useMemo(
    () => findMenuPath(rawMenuItems, selectedSidebarKey).slice(0, -1),
    [findMenuPath, rawMenuItems, selectedSidebarKey],
  );

  const sidebarLayout = resolveSidebarLayout(location.pathname, isMobile, collapsed);
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--app-main-sider-width',
      `${sidebarLayout.reservedWidth}px`,
    );
  }, [sidebarLayout.reservedWidth]);

  useEffect(() => {
    const term = globalSearch.trim();
    if (!term || !rolePermissionsReady || !isGlobalSearchQueryReady(term)) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      searchRequestRef.current += 1;
      setSearchResults([]);
      setSearchLoading(false);
      setSearchTouched(false);
      return;
    }

    const requestId = searchRequestRef.current + 1;
    searchRequestRef.current = requestId;
    const controller = new AbortController();
    searchAbortRef.current?.abort();
    searchAbortRef.current = controller;
    const handle = setTimeout(async () => {
      try {
        setSearchLoading(true);
        const fastModules = prioritizedGlobalSearchModules.fastModules.length
          ? prioritizedGlobalSearchModules.fastModules
          : searchableGlobalSearchModules;
        const remainingModules = prioritizedGlobalSearchModules.fastModules.length
          ? prioritizedGlobalSearchModules.remainingModules
          : [];
        const fastResults = await searchGlobalRecords(supabase, MODULES, fastModules, {
          query: term,
          limitPerModule: 5,
          cacheNamespace: `${globalSearchCacheNamespace}:fast`,
          signal: controller.signal,
        });
        if (searchRequestRef.current !== requestId) return;
        setSearchResults(fastResults);
        setSearchTouched(true);

        if (!remainingModules.length || controller.signal.aborted) return;
        // نتایج سریع ابتدا نمایش داده می‌شوند. شروع هم‌زمان جست‌وجوی همهٔ ماژول‌های
        // باقی‌مانده، برای هر کلید فشرده‌شده دو query سنگین سمت سرور ایجاد می‌کرد.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 160));
        if (controller.signal.aborted) return;
        const remainingResults = await searchGlobalRecords(supabase, MODULES, remainingModules, {
          query: term,
          limitPerModule: 3,
          cacheNamespace: `${globalSearchCacheNamespace}:remaining`,
          signal: controller.signal,
        });
        if (searchRequestRef.current !== requestId) return;
        setSearchResults(mergeGlobalSearchGroups([...fastResults, ...remainingResults]));
      } catch (err) {
        if (String((err as any)?.name || '') === 'AbortError') return;
        console.warn('Global search failed', err);
        if (searchRequestRef.current === requestId) {
          setSearchResults([]);
          setSearchTouched(true);
        }
      } finally {
        if (searchRequestRef.current === requestId) setSearchLoading(false);
      }
    }, 240);

    return () => {
      clearTimeout(handle);
      controller.abort();
    };
  }, [globalSearch, globalSearchCacheNamespace, prioritizedGlobalSearchModules, rolePermissionsReady, searchableGlobalSearchModules]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!searchBoxRef.current) return;
      if (searchBoxRef.current.contains(event.target as Node)) return;
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      searchRequestRef.current += 1;
      setSearchResults([]);
      setSearchTouched(false);
      setSearchLoading(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail as { moduleTitle?: string; moduleId?: string; recordName?: string } | null;
      setBreadcrumb(detail || null);
    };
    window.addEventListener('erp:breadcrumb', handler as EventListener);
    return () => window.removeEventListener('erp:breadcrumb', handler as EventListener);
  }, []);

  const userMenu = {
    items: [
      {
        key: 'organizations', label: 'سازمان‌های من', icon: <BankOutlined />,
        onClick: () => setOrganizationModalOpen(true),
      },
      {
        key: 'profile',
        label: 'پروفایل کاربری',
        icon: <UserOutlined />,
        onClick: () => handleSidebarNavigate('/profile'),
      },
      ...(isMobile ? [
        { key: 'refresh', label: 'تازه‌کردن صفحه', icon: <ActionIcon name="refresh" />, onClick: () => handlePageRefresh() },
        { key: 'theme', label: isDarkMode ? 'حالت روشن' : 'حالت شب', icon: <ActionIcon name={isDarkMode ? 'sun' : 'moon'} />, onClick: toggleTheme },
      ] : []),
      { type: 'divider' as const },
      { 
        key: 'logout', 
        label: 'خروج', 
        icon: <LogoutOutlined />, 
        danger: true,
        onClick: handleLogout
      },
    ],
  };
  const resolvedAvatarSrc = currentUserProfile?.avatar_url || currentUser?.user_metadata?.avatar_url || undefined;

  type MobileNavItem = {
    key: string;
    icon: React.ReactNode;
    label: string;
    isCenter?: boolean;
    isMenu?: boolean;
  };

  const mobileFooterModuleIds = useMemo(() => {
    return resolvePreferredRoleModuleIds(rolePermissions, MODULES, 3);
  }, [rolePermissions]);

  useEffect(() => {
    if (!resolvedOrgId || !currentUser?.id) return;
    recordMobileModuleVisit(resolvedOrgId, currentUser.id, location.pathname);
  }, [currentUser?.id, location.pathname, resolvedOrgId]);

  const workspaceHubSections = useMemo(
    () => buildWorkspaceHubSections(visibleRawMenuItems),
    [visibleRawMenuItems],
  );

  const workspaceMenuContextValue = useMemo(
    () => ({
      sections: workspaceHubSections,
      orgId: resolvedOrgId || null,
      userId: currentUser?.id ? String(currentUser.id) : null,
      preferredRouteKeys: mobileFooterModuleIds.map((id) => `/${id}`),
      navigateToRoute: handleSidebarNavigate,
    }),
    [currentUser?.id, handleSidebarNavigate, mobileFooterModuleIds, resolvedOrgId, workspaceHubSections],
  );

  const canViewPhoneDock =
    canViewModule('voip_call_reports') &&
    rolePermissions?.__communications?.fields?.voip_calls !== false;

  const mobileNavItems: MobileNavItem[] = useMemo(() => {
    const labelMap: Record<string, string> = {
      products: 'کالاها',
      production_orders: 'تولید',
      invoices: 'فروش',
      purchase_invoices: 'خرید',
      secretariat_documents: 'نامه‌ها',
      delivery_forms: 'تحویل',
      expense_documents: 'هزینه',
      assets: 'اموال',
      employee_advances: 'مساعده',
      payroll_slips: 'حقوق',
      employee_contracts: 'قرارداد',
      job_descriptions: 'شرح شغل',
      recruitment_applicants: 'استخدام',
      product_bundles: 'پکیج',
      price_lists: 'قیمت',
      customers: 'مشتری',
      suppliers: 'تامین',
      projects: 'پروژه',
      tasks: 'فعالیت ها',
      employees: 'پرسنل',
      warehouses: 'انبار',
      stock_transfers: 'حواله',
      marketing_leads: 'لیدها',
      advertising_campaigns: 'کمپین‌ها',
      process_runs: 'فرآیند',
      process_templates: 'الگوها',
      attendance_logs: 'تردد',
      surveys: 'نظرسنجی',
    };
    const dynamicItems: MobileNavItem[] = mobileFooterModuleIds.map((moduleId) => ({
      key: `/${moduleId}`,
      icon: MODULES[moduleId]
        ? renderModuleIcon(MODULES[moduleId], { className: 'text-xl' })
        : <AppstoreOutlined />,
      label: labelMap[moduleId] || MODULES[moduleId]?.titles?.faSingular || MODULES[moduleId]?.titles?.fa || moduleId,
    }));

    if (!isNativeAppShell) {
      return [
        dynamicItems[0],
        dynamicItems[1],
        { key: '/', icon: <HomeOutlined />, label: 'خانه', isCenter: true },
        dynamicItems[2],
        { key: 'more', icon: <MenuFoldOutlined />, label: 'بیشتر', isMenu: true },
      ].filter(Boolean) as MobileNavItem[];
    }

    const fallbackItems: MobileNavItem[] = mobileFooterModuleIds.map((moduleId) => ({
      key: `/${moduleId}`,
      icon: MODULES[moduleId]
        ? renderModuleIcon(MODULES[moduleId], { className: 'text-[20px]' })
        : <AppstoreOutlined />,
      label: labelMap[moduleId] || MODULES[moduleId]?.titles?.faSingular || MODULES[moduleId]?.titles?.fa || moduleId,
    }));

    const slotMessages: MobileNavItem | undefined = communicationsAccess.canUseWorkspace
      ? {
          key: '/messages',
          icon: (
            <NotificationUnreadBadge kind="communication">
              <ActionIcon name="message" className="text-[20px]" />
            </NotificationUnreadBadge>
          ),
          label: 'پیام‌رسانی',
        }
      : fallbackItems[0];

    const slotPhone: MobileNavItem | undefined = canViewPhoneDock
      ? {
          key: '/contact-center',
          icon: (
            <span className="relative inline-flex items-center justify-center">
              <PhoneOutlined className="text-[19px]" />
              {voipState.status === 'registered' ? (
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#18191d]"
                  aria-label="تلفن متصل"
                />
              ) : null}
            </span>
          ),
          label: 'تلفن',
        }
      : fallbackItems[1];

    const slotAi: MobileNavItem | undefined = communicationsAccess.canUseWorkspace
      ? {
          key: '/ai',
          icon: <ActionIcon name="ai" className="text-[20px]" />,
          label: 'هوش مصنوعی',
        }
      : fallbackItems[2];

    return [
      slotMessages,
      slotPhone,
      { key: '/', icon: <HomeOutlined />, label: 'داشبورد', isCenter: true },
      slotAi,
      { key: '/apps', icon: <AppstoreOutlined className="text-[19px]" />, label: 'همه بخش‌ها' },
    ].filter(Boolean) as MobileNavItem[];
  }, [canViewPhoneDock, communicationsAccess.canUseWorkspace, isNativeAppShell, mobileFooterModuleIds, voipState.status]);

  const toggleSidebar = () => {
    setCollapsed((prev) => !prev);
  };

  const handlePageRefresh = () => {
    if (refreshingPage) return;
    setRefreshingPage(true);
    window.setTimeout(() => {
      window.location.reload();
    }, 120);
  };

  const activeModuleId = useMemo(() => {
    const firstSegment = location.pathname.split('/').filter(Boolean)[0] || '';
    return firstSegment && MODULES[firstSegment] ? firstSegment : null;
  }, [location.pathname]);
  const headerActionButtonClassName = 'app-header-action';

  const openGlobalSearchPage = useCallback(() => {
    const term = globalSearch.trim();
    if (!term) return;
    handleSidebarNavigate(`/search?q=${encodeURIComponent(term)}`);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setSearchResults([]);
    setSearchTouched(false);
    setSearchLoading(false);
  }, [globalSearch, handleSidebarNavigate]);

  const openSearchResult = useCallback((moduleId: string, recordId: string) => {
    if (!moduleId || !recordId) return;
    handleSidebarNavigate(`/${moduleId}/${recordId}`);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setGlobalSearch('');
    setSearchResults([]);
    setSearchTouched(false);
    setSearchLoading(false);
  }, [handleSidebarNavigate]);

  const getSearchModuleIcon = (moduleId: string) => {
    if (MODULES[moduleId]) return renderModuleIcon(MODULES[moduleId]);
    if (moduleId === 'customers' || moduleId === 'suppliers' || moduleId === 'employees') return <TeamOutlined />;
    if (moduleId === 'tasks' || moduleId === 'attendance_logs') return <CheckSquareOutlined />;
    if (moduleId === 'projects') return <ProjectOutlined />;
    if (moduleId === 'invoices' || moduleId === 'purchase_invoices' || moduleId === 'secretariat_documents') return <FileTextOutlined />;
    if (moduleId === 'cash_boxes' || moduleId === 'bank_accounts' || moduleId === 'journal_entries') return <BankOutlined />;
    return <AppstoreOutlined />;
  };

  if (rolePermissionsReady && currentUser?.id && sessionBootstrapError) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
          gap: 16,
          padding: 24,
          textAlign: 'center',
          direction: 'rtl',
        }}
      >
        <ReloadOutlined style={{ fontSize: 48, color: '#1677ff' }} spin={!rolePermissionsReady} />
        <div style={{ fontSize: 18, fontWeight: 600 }}>دسترسی به سازمان تأیید نشد</div>
        <div style={{ color: '#666', maxWidth: 380 }}>
          ممکن است اتصال برقرار نباشد یا عضویت شما در این سازمان غیرفعال شده باشد. دوباره تلاش کنید یا از صفحه ورود، سازمان مجاز دیگری انتخاب کنید.
        </div>
        <Button
          type="primary"
          icon={<ReloadOutlined />}
          loading={!rolePermissionsReady}
          onClick={retrySessionBootstrap}
        >
          تلاش مجدد
        </Button>
        <Button onClick={async () => { await signOutLocalSession(); window.location.href = isSelfHostedDeployment() ? '/login' : 'https://app.tazesystem.ir/login'; }}>ورود به سازمان دیگر</Button>
      </div>
    );
  }

  if (rolePermissionsReady && currentUser?.id && resolvedOrgId === null) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
          gap: 16,
          padding: 24,
          textAlign: 'center',
          direction: 'rtl',
        }}
      >
        <ExclamationCircleOutlined style={{ fontSize: 48, color: '#faad14' }} />
        <div style={{ fontSize: 18, fontWeight: 600 }}>حساب شما به سازمانی متصل نیست</div>
        <div style={{ color: '#666', maxWidth: 360 }}>
          فرآیند ثبت‌نام یا دریافت دمو برای این حساب کاربری ناقص مانده است.
          لطفاً با پشتیبانی تماس بگیرید.
        </div>
        <Button
          type="primary"
          icon={<LogoutOutlined />}
          onClick={async () => {
            await supabase.auth.signOut();
            window.location.replace('/login');
          }}
        >
          خروج از حساب
        </Button>
      </div>
    );
  }

  return (
    <AntLayout
      data-sidebar-mode={sidebarLayout.mode}
      className="workspace-chrome overflow-hidden bg-gray-100 dark:bg-dark-bg transition-colors duration-300"
      style={{
        height: 'var(--app-viewport-height, 100dvh)',
        ...(isKeyboardVisible ? { transform: 'translateY(var(--app-viewport-offset-top, 0px))' } : {}),
      }}
    >
      
      {rolePermissionsReady && currentUser?.id && resolvedOrgId && (
          <GlobalRetailBarcodeHost
            key={`${resolvedOrgId}:${currentUser.id}`}
            orgId={resolvedOrgId}
            canLookupProduct={(rolePermissions.products?.record_scope ?? 'all') === 'all'
              && canFieldAction(rolePermissions.products, 'retail_barcode', 'view')
              && canFieldAction(rolePermissions.products, 'name', 'view')}
            canCreate={canFieldAction(rolePermissions.products, 'retail_barcode', 'create')}
            canOpenRecord={moduleId => (rolePermissions[moduleId]?.record_scope ?? 'all') === 'all' && canViewModule(moduleId)}
          />
      )}
      <MainSidebar items={menuItems} railItems={visibleRawMenuItems} selectedKey={selectedSidebarKey}
        supportTicketPath={supportAdminAccess ? "/support/tickets" : canViewSupportCustomer ? "/support/tickets" : undefined}
        supportUnread={supportUnread}
        presentation={sidebarLayout.mode}
        ancestorKeys={sidebarAncestorKeys} collapsed={collapsed} onCollapsedChange={setCollapsed}
        isMobile={isMobile} isDarkMode={isDarkMode} onNavigate={handleSidebarNavigate}
        onPreload={scheduleRoutePreload} brandShortName={brandShortName} brandLogoUrl={brandLogoUrl}
        contexts={getTutorialContexts(location.pathname, Object.keys(MODULES))}
        orgId={resolvedOrgId || null} userId={currentUser?.id || null} />

      <AntLayout 
        className="app-workspace-content bg-gray-100 dark:bg-dark-bg overflow-hidden flex flex-col"
        style={{ 
          paddingRight: sidebarLayout.reservedWidth,
          minWidth: 0,
          width: '100%',
          height: 'var(--app-viewport-height, 100dvh)',
        }}
      >
        <UserAnnouncementsBanner
          items={userHeaderAnnouncements}
          onDismiss={dismissUserAnnouncement}
        />
        <Header 
          data-search-open={mobileSearchOpen}
          className="app-main-header sticky top-0 z-[1000] flex h-16 w-full items-center justify-between gap-2 border-b border-gray-200 px-2 sm:px-4 dark:border-dark-border transition-colors duration-300"
          style={{ 
            backgroundColor: isDarkMode ? 'rgba(23, 28, 48, 0.82)' : 'rgba(255, 255, 255, 0.82)',
          }}
        >
          <HeaderSearchSurface
            key={`${resolvedOrgId || ''}:${currentUser?.id || ''}`}
            isMobile={isMobile}
            resetKey={`${location.pathname}:${location.search}`}
            inputRef={searchRef}
            containerRef={searchBoxRef}
            onDismiss={dismissGlobalSearch}
            onOpenChange={setMobileSearchOpen}
          >
            <div className="app-header-search-field flex h-9 w-full min-w-0 max-w-[360px] items-center rounded-2xl border border-gray-200 bg-white/80 px-2.5 shadow-sm transition-all focus-within:border-leather-400 focus-within:bg-white focus-within:shadow-md sm:h-10 sm:px-3 dark:border-dark-border dark:bg-dark-surface/85 dark:focus-within:border-leather-400">
              <ActionIcon name="search" className="h-[18px] w-[18px] shrink-0 text-gray-400 dark:text-gray-500" />
              <Input
                ref={searchRef}
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onPressEnter={openGlobalSearchPage}
                aria-label="جستجو در همه بخش‌ها"
                placeholder="جستجو در همه جا..."
                className="mr-2 w-full border-none bg-transparent text-[11px] text-gray-700 outline-none placeholder-gray-400 sm:text-xs dark:text-gray-200"
                variant="borderless"
              />
            </div>

            {(searchLoading || searchTouched || searchResults.length > 0) && globalSearch.trim() && (
              <div
                className="app-header-search-results absolute top-12 right-0 z-[1200] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl ring-1 ring-black/5 dark:border-dark-border dark:bg-dark-surface dark:ring-white/10"
                style={{ width: 'min(420px, calc(100vw - 24px))', maxHeight: 'min(68vh, 440px)' }}
              >
                <div className="flex h-12 items-center justify-between gap-3 border-b border-gray-100 px-3 dark:border-white/10">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-500 dark:text-gray-400">جستجوی سراسری</div>
                    <div className="truncate text-sm font-semibold text-gray-700 dark:text-gray-200">{globalSearch.trim()}</div>
                  </div>
                  {searchLoading ? <Spin size="small" /> : null}
                </div>

                <div className="app-header-search-results-body overflow-y-auto p-2" style={{ maxHeight: '340px' }}>
                  {searchLoading && searchResults.length === 0 && (
                    <div className="space-y-2 p-2">
                      {[0, 1, 2].map((item) => (
                        <div key={item} className="h-10 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />
                      ))}
                    </div>
                  )}

                  {!searchLoading && searchTouched && searchResults.length === 0 && (
                    <div className="px-3 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                      نتیجه‌ای برای این جستجو پیدا نشد
                    </div>
                  )}

                  {searchResults.map((group) => (
                    <div key={group.moduleId} className="mb-2 last:mb-0">
                      <div className="mb-1 flex items-center justify-between px-2">
                        <div className="flex min-w-0 items-center gap-2 text-[13px] font-bold text-gray-600 dark:text-gray-300">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-leather-50 text-[11px] text-leather-600 dark:bg-leather-500/10 dark:text-leather-300">
                            {getSearchModuleIcon(group.moduleId)}
                          </span>
                          <span className="truncate">{group.moduleTitle}</span>
                        </div>
                        {group.hasMore ? (
                          <button
                            type="button"
                            className="min-h-8 text-xs font-semibold text-leather-600 hover:text-leather-500 dark:text-leather-300"
                            onClick={openGlobalSearchPage}
                          >
                            موارد بیشتر
                          </button>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        {group.items.map((item) => (
                          <button
                            type="button"
                            key={`${item.moduleId}:${item.recordId}`}
                            className="flex h-12 w-full items-center justify-between gap-3 rounded-xl px-3 text-right transition hover:bg-gray-50 focus:bg-gray-50 focus:outline-none dark:hover:bg-white/5 dark:focus:bg-white/5"
                            onClick={() => openSearchResult(item.moduleId, item.recordId)}
                            style={{ minHeight: 48, maxHeight: 48 }}
                          >
                            <span className="min-w-0 flex-1 overflow-hidden">
                              <span
                                className="block truncate font-bold text-gray-800 dark:text-gray-100"
                                style={{ fontSize: 14, lineHeight: '22px', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                              >
                                {item.title}
                              </span>
                              <span
                                className="mt-0.5 flex min-w-0 items-center gap-1 text-gray-500 dark:text-gray-400"
                                style={{ fontSize: 12, lineHeight: '18px', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden' }}
                              >
                                {item.subtitle ? (
                                  <span className="persian-number truncate" style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {item.subtitle}
                                  </span>
                                ) : null}
                                {item.subtitle && item.matchedFields.length ? <span>·</span> : null}
                                {item.matchedFields[0] ? (
                                  <span className="truncate text-leather-500 dark:text-leather-300" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {item.matchedFields[0].label}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <ArrowLeftOutlined className="shrink-0 text-[11px] text-gray-300" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-gray-100 bg-gray-50/80 p-1.5 dark:border-white/10 dark:bg-white/5">
                  <Button
                    type="text"
                    block
                    size="small"
                    icon={<SearchOutlined />}
                    onClick={openGlobalSearchPage}
                    className="!h-10 !rounded-xl !text-sm !font-bold !text-leather-600 dark:!text-leather-300"
                  >
                    مشاهده بیشتر
                  </Button>
                </div>
              </div>
            )}
          </HeaderSearchSurface>
          {!isMobile && activeModuleId ? (
            <div
              className="pointer-events-auto absolute left-1/2 top-1/2 hidden w-[280px] -translate-x-1/2 -translate-y-1/2 md:block lg:w-[380px] xl:w-[460px]"
              style={{ animation: 'goalHeaderSlideIn 260ms ease-out both' }}
            >
              <React.Suspense fallback={null}>
                <GoalProgressSlider
                  moduleId={activeModuleId}
                  placement="module_list"
                  className="w-full"
                />
              </React.Suspense>
            </div>
          ) : null}
          <div className="app-header-actions" aria-hidden={mobileSearchOpen || undefined}>
            <Button
              type="text"
              size={isMobile ? 'small' : 'middle'}
              shape="circle"
              icon={<ActionIcon name="refresh" className={refreshingPage ? 'app-action-icon-spinning' : undefined} />}
              onClick={handlePageRefresh}
              className={`${headerActionButtonClassName} app-header-refresh`}
              title="رفرش صفحه"
              aria-label="رفرش صفحه"
            />
            <Button
              type="text"
              size={isMobile ? 'small' : 'middle'}
              shape="circle"
              icon={<ActionIcon name={isDarkMode ? 'sun' : 'moon'} />}
              onClick={toggleTheme}
              className={`${headerActionButtonClassName} app-header-theme-toggle`}
              title={isDarkMode ? 'حالت روشن' : 'حالت شب'}
              aria-label={isDarkMode ? 'حالت روشن' : 'حالت شب'}
            />
            {isDemoOrg && hasDemoBatch && (
              <Popconfirm
                title="حذف داده‌های دمو"
                description="تمام رکوردهای نمونه‌ای که هنگام راه‌اندازی ایجاد شدند پاک می‌شوند. این عمل قابل بازگشت نیست."
                okText="بله، حذف شود"
                cancelText="انصراف"
                okButtonProps={{ danger: true, loading: clearingDemoData }}
                onConfirm={handleClearDemoData}
                placement="bottomLeft"
              >
                <Tooltip title="حذف داده‌های دمو" placement="bottom">
                  <Button
                    type="text"
                    size="small"
                    icon={<DeleteOutlined />}
                    loading={clearingDemoData}
                    className="text-orange-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 border border-orange-300 dark:border-orange-600 rounded-lg px-2"
                  >
                    {!isMobile && <span className="text-xs">حذف دمو</span>}
                  </Button>
                </Tooltip>
              </Popconfirm>
            )}
            <div className="mx-1 hidden h-6 w-[1px] bg-gray-300 dark:bg-gray-700 sm:block"></div>
            {!isNativeAppShell && communicationsAccess.canUseWorkspace ? (
              <Tooltip title="پیام‌رسانی" placement="bottom">
                <NotificationUnreadBadge kind="communication">
                  <Button
                    type="text"
                    size={isMobile ? 'small' : 'middle'}
                    shape="circle"
                    icon={<ActionIcon name="message" />}
                    onPointerEnter={(event) => {
                      if (event.pointerType !== 'touch') scheduleRoutePreload('/messages');
                    }}
                    onFocus={() => scheduleRoutePreload('/messages')}
                    onClick={() => handleSidebarNavigate('/messages')}
                    aria-label="پیام‌رسانی"
                    className={headerActionButtonClassName}
                  />
                </NotificationUnreadBadge>
              </Tooltip>
            ) : null}
            {!isNativeAppShell && communicationsAccess.canUseWorkspace ? (
              <AiAssistantLauncher
                buttonSize={isMobile ? 'small' : 'middle'}
                buttonClassName={headerActionButtonClassName}
                buttonIcon={<ActionIcon name="ai" />}
              />
            ) : null}
            {!isNativeAppShell && currentUserProfile?.voip_enabled && voipWebphoneFeatureEnabled && browserVoipEnabled ? (
              <WebPhoneHeaderButton
                visible
                isMobile={isMobile}
                className={headerActionButtonClassName}
              />
            ) : null}
            <Tooltip title="اعلان‌ها" placement="bottom">
              <NotificationUnreadBadge kind="alerts">
                <Button
                  type="text"
                  size={isMobile ? 'small' : 'middle'}
                  shape="circle"
                  icon={<ActionIcon name="bell" />}
                  onClick={() => {
                    setAlertsDrawerMounted(true);
                    setAlertsDrawerOpen(true);
                  }}
                  aria-label="اعلان‌ها"
                  className={headerActionButtonClassName}
                />
              </NotificationUnreadBadge>
            </Tooltip>
            {alertsDrawerMounted ? (
              <React.Suspense fallback={null}>
                <NotificationsPopover
                  isMobile={isMobile}
                  variant="alerts"
                  managedByRuntime
                  controlledOpen={alertsDrawerOpen}
                  renderTrigger={false}
                  onOpenChange={setAlertsDrawerOpen}
                  onAfterClose={() => setAlertsDrawerMounted(false)}
                />
              </React.Suspense>
            ) : null}
            <Dropdown menu={userMenu} placement="bottomLeft" trigger={['click']}>
                <Button type="text" className="app-header-profile !h-auto min-h-11 !px-2" aria-label="حساب کاربری و سازمان‌های من">
                   <span className="app-header-profile-label max-w-[120px] md:max-w-[200px] truncate text-sm" title={currentUserProfile?.org_name}>
                     {currentUserProfile?.org_name || 'سازمان من'}
                   </span>
                   <ProfileAvatar
                     size="small"
                     src={resolvedAvatarSrc}
                     icon={<UserOutlined />}
                     className="border border-leather-500 shadow-lg"
                     name={currentUserProfile?.full_name || currentUser?.user_metadata?.full_name || currentUser?.email}
                   />
                </Button>
            </Dropdown>
          </div>
        </Header>

        {currentUser?.id ? <AppVersionUpdateBanner key={currentUser.id} accountId={currentUser.id} /> : null}
        <OrganizationAccessModal open={organizationModalOpen} onClose={() => setOrganizationModalOpen(false)} currentOrgId={resolvedOrgId} />

        {/* ── Trial countdown banner ── */}
        {isDemoOrg && !orgIsReadonly && orgTrialDaysLeft !== null && orgTrialDaysLeft <= 7 && (
          <div className={`sticky top-16 z-[950] flex items-center justify-between gap-3 px-4 py-2 text-xs font-semibold ${orgTrialDaysLeft <= 2 ? 'bg-red-500 text-white' : 'bg-amber-400 text-amber-900'}`}>
            <span>
              {orgTrialDaysLeft === 0
                ? 'دوره آزمایشی شما امروز منقضی می‌شود.'
                : `${orgTrialDaysLeft} روز تا پایان دوره آزمایشی باقی مانده است.`}
            </span>
            <Button
              size="small"
              type="text"
              onClick={() => navigate('/settings?tab=account')}
              className={`font-bold border ${orgTrialDaysLeft <= 2 ? 'border-white text-white hover:bg-red-400' : 'border-amber-700 text-amber-900 hover:bg-amber-500'}`}
            >
              انتخاب پلن و خرید
            </Button>
          </div>
        )}

        {!isDemoOrg && orgBillingReadonly && !isAccountStatusRoute && (
          <div className="sticky top-16 z-[950] flex items-center justify-between gap-3 bg-red-500 px-4 py-2 text-xs font-semibold text-white">
            <span>اشتراک نیاز به تمدید دارد؛ تا زمان پرداخت، حساب در حالت فقط‌خواندنی است.</span>
            <Button size="small" type="text" onClick={() => navigate('/settings?tab=account')} className="border border-white text-white hover:bg-red-400">مشاهده و پرداخت</Button>
          </div>
        )}

        {!isDemoOrg && !orgBillingReadonly && orgNextBillingInvoice && !isAccountStatusRoute && (
          <div className="sticky top-16 z-[950] flex items-center justify-between gap-3 bg-amber-400 px-4 py-2 text-xs font-semibold text-amber-950">
            <span>صورت‌حساب تمدید {orgNextBillingInvoice.total_irt.toLocaleString('fa-IR')} تومان آماده است؛ سررسید: {orgNextBillingInvoice.due_at ? new Date(orgNextBillingInvoice.due_at).toLocaleDateString('fa-IR') : '—'}.</span>
            <Button size="small" type="text" onClick={() => navigate('/settings?tab=account')} className="border border-amber-800 text-amber-950 hover:bg-amber-300">مشاهده و پرداخت</Button>
          </div>
        )}

        {breadcrumb && breadcrumb.moduleTitle && (
          <div className="sticky top-16 z-[900] bg-white/90 dark:bg-dark-surface/90 backdrop-blur border-b border-gray-200 dark:border-dark-border px-2 md:px-4 py-2 mb-3">
            <div className="flex items-center gap-1 text-xs md:text-sm text-gray-500 whitespace-nowrap overflow-x-auto no-scrollbar">
              <button onPointerEnter={(event) => event.pointerType !== 'touch' && scheduleRoutePreload('/')} onClick={() => handleSidebarNavigate('/')} className="flex items-center gap-1 hover:text-leather-600">
                <HomeOutlined /> خانه
              </button>
              <span className="px-1 text-gray-300">/</span>
              {breadcrumb.moduleId ? (
                <button onPointerEnter={(event) => event.pointerType !== 'touch' && scheduleRoutePreload(`/${breadcrumb.moduleId}`)} onClick={() => handleSidebarNavigate(`/${breadcrumb.moduleId}`)} className="hover:text-leather-600">
                  {breadcrumb.moduleTitle}
                </button>
              ) : (
                <span>{breadcrumb.moduleTitle}</span>
              )}
              {breadcrumb.recordName && (
                <>
                  <span className="px-1 text-gray-700">/</span>
                  <span className="text-gray-700 dark:text-gray-200 truncate max-w-[160px] md:max-w-[320px]">{String(breadcrumb.recordName).trim()}</span>
                </>
              )}
            </div>
          </div>
        )}

        <Content
          className="layout-main-scroll relative flex-1 overflow-y-auto overflow-x-hidden"
          style={isMobile && !isKeyboardVisible ? { paddingBottom: 'calc(var(--app-mobile-footer-height, 64px) + 32px + env(safe-area-inset-bottom, 0px))' } : undefined}
        >
          <SaasReadonlyContext.Provider value={orgIsReadonly}>
            <WorkspaceMenuContext.Provider value={workspaceMenuContextValue}>
              {children}
            </WorkspaceMenuContext.Provider>
          </SaasReadonlyContext.Provider>
        </Content>

        {orgIsReadonly && !isAccountStatusRoute && (
          <div className="sticky bottom-0 z-[950] flex flex-wrap items-center justify-between gap-2 border-t border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950">
            <span>{isDemoOrg ? 'دوره آزمایشی پایان یافته است.' : 'اشتراک نیاز به تمدید دارد.'} اطلاعات سازمان برای مشاهده در دسترس است؛ برای ثبت تغییرات، اشتراک را فعال کنید.</span>
            <div className="flex gap-2">
              {isDemoOrg && <Button size="small" loading={renewalRequesting} onClick={handleRequestRenewal}>درخواست تمدید آزمایشی</Button>}
              <Button size="small" type="primary" onClick={() => navigate('/settings?tab=account')}>انتخاب پلن و پرداخت</Button>
            </div>
          </div>
        )}

        {!isKeyboardVisible && rolePermissionsReady && isNativeAppShell && (
          <nav
            aria-label="ناوبری پایین موبایل"
            className="workspace-mobile-dock md:hidden fixed bottom-2.5 left-3 right-3 h-16 rounded-[22px] grid grid-cols-5 items-center px-1 z-[1000] transition-colors"
            style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
             {mobileNavItems.map((item) => {
               const isActive = item.key === '/'
                 ? (location.pathname === '/' || location.pathname === '/dashboard')
                 : (location.pathname === item.key || location.pathname.startsWith(`${item.key}/`));
               if (item.isCenter) {
                 return (
                   <button type="button" aria-label={item.label} aria-current={isActive ? 'page' : undefined}
                     key={item.key}
                     onPointerDown={() => scheduleRoutePreload(item.key)}
                     onClick={() => { void handleSidebarNavigate(item.key); }}
                     className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${isActive ? 'text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]' : 'text-slate-500 dark:text-zinc-400'}`}
                   >
                     <span className={`workspace-native-mobile-home ${isActive ? 'is-active' : ''} w-[52px] h-[52px] -mt-6 rounded-[18px] flex items-center justify-center active:scale-95 transition-transform`}>
                       <HomeOutlined className="text-[22px]" />
                     </span>
                     <span className="text-[9.5px] font-extrabold leading-tight">{item.label}</span>
                   </button>
                 );
               }
               return (
                 <button type="button" aria-label={item.label} aria-current={isActive ? 'page' : undefined} aria-expanded={item.isMenu ? !collapsed : undefined} aria-haspopup={item.isMenu ? 'dialog' : undefined}
                   key={item.key}
                   onPointerDown={() => !item.isMenu && scheduleRoutePreload(item.key)}
                   onClick={() => { item.isMenu ? toggleSidebar() : void handleSidebarNavigate(item.key); }}
                   className={`flex flex-col items-center justify-center gap-1 h-full cursor-pointer transition-colors ${isActive ? 'text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))] font-extrabold' : 'text-slate-500 dark:text-zinc-400 font-semibold'}`}
                 >
                    <div className="flex items-center justify-center text-[19px] leading-none">{item.icon}</div>
                    <span className="text-[9.5px] leading-tight truncate max-w-[68px]">{item.label}</span>
                 </button>
               );
             })}
          </nav>
        )}

        {!isKeyboardVisible && rolePermissionsReady && !isNativeAppShell && (
          <div className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-white/95 dark:bg-dark-surface/95 backdrop-blur-xl border-t border-gray-200 dark:border-dark-border rounded-t-2xl flex items-center justify-around z-[1000] shadow-2xl transition-colors pb-[env(safe-area-inset-bottom)]">
             {mobileNavItems.map((item) => {
               const isActive = location.pathname === item.key;
               if (item.isCenter) {
                 return (
                   <button type="button" aria-label={item.label}
                     key={item.key}
                     onPointerDown={() => scheduleRoutePreload(item.key)}
                     onClick={() => { void handleSidebarNavigate(item.key); }}
                     className="workspace-mobile-home relative -top-5 bg-leather-500 w-14 h-14 rounded-2xl flex items-center justify-center shadow-xl border-4 border-gray-100 dark:border-dark-bg active:scale-90 transition-all"
                   >
                      <HomeOutlined className="text-white text-2xl" />
                   </button>
                 );
               }
               return (
                 <button type="button" aria-label={item.label} aria-expanded={item.isMenu ? !collapsed : undefined} aria-haspopup={item.isMenu ? 'dialog' : undefined}
                   key={item.key}
                   onPointerDown={() => !item.isMenu && scheduleRoutePreload(item.key)}
                   onClick={() => { item.isMenu ? toggleSidebar() : void handleSidebarNavigate(item.key); }}
                   className={`flex flex-col items-center gap-1 w-12 cursor-pointer ${isActive ? 'text-leather-500' : 'text-gray-400 dark:text-gray-500'}`}
                 >
                    <div className="text-xl">{item.icon}</div>
                    <span className="text-[8px] font-black uppercase">{item.label}</span>
                 </button>
               );
             })}
          </div>
        )}
        <React.Suspense fallback={null}>
          <GlobalTaskProcessModalHost />
          <EmailComposerHost />
          <WebPhoneWidget
            key={`${resolvedOrgId}:${currentUser?.id}`}
            backgroundScope={resolvedOrgId && currentUser?.id ? `${resolvedOrgId}:${currentUser.id}` : ''}
            voipEnabled={currentUserProfile?.voip_enabled === true && browserVoipEnabled}
            dialMode={browserVoipEnabled?'webphone_webrtc':'tel_link'}
            planFeatureEnabled={voipWebphoneFeatureEnabled}
          />
        </React.Suspense>
        <DrawerInteractionRecovery />
        <UserAnnouncementsPopupHost
          items={userPopupAnnouncements}
          onDismiss={dismissUserAnnouncement}
        />
      </AntLayout>
    </AntLayout>
  );
};

export default Layout;
