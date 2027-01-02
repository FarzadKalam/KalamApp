import PlanFeatureBoundary from './components/saas/PlanFeatureBoundary';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { createRoot } from "react-dom/client";
import { focusManager } from "@tanstack/react-query";
import { Refine, Authenticated } from "@refinedev/core";
import { ErrorComponent } from "@refinedev/antd";
import { refineFeedbackProvider } from './utils/refineFeedbackProvider';
import { FEEDBACK_ANTD_CONFIG } from './utils/feedbackPolicy';
import { dataProvider } from "@refinedev/supabase";
import { createSchemaCompatibleDataProvider } from './utils/selectCompat';
import { authProvider } from "./authProvider";
import routerBindings, { UnsavedChangesNotifier, DocumentTitleHandler, CatchAllNavigate } from "@refinedev/react-router-v6";
import { BrowserRouter, Navigate, Route, Routes, Outlet, useParams, useLocation, useNavigate } from "react-router-dom";
import ConfigProvider from "antd/es/config-provider";
import AntdApp from "antd/es/app";
import antdTheme from "antd/es/theme";
import faIR from "antd/locale/fa_IR";
import { JalaliLocaleListener } from "antd-jalali";
import { supabase } from "./supabaseClient";
import { MODULES } from "./moduleRegistry";
import AppFeedbackHost from "./components/feedback/AppFeedbackHost";
import RecordFeedbackActionHost from "./components/feedback/RecordFeedbackActionHost";
import UploadProgressOverlay from "./components/UploadProgressOverlay";
import { NotificationRuntimeProvider } from "./components/notifications/NotificationRuntimeProvider";
import OrganizationAvatarPreloader from "./components/common/OrganizationAvatarPreloader";
import PwaInstallPrompt from "./components/PwaInstallPrompt";
import OfflineOverlay from "./components/OfflineOverlay";
import BrandLoadingScreen from './components/common/BrandLoadingScreen';
import "./App.css";
import {
  APP_DARK_COLORS,
  BRANDING_APPLIED_EVENT,
  BRANDING_UPDATED_EVENT,
  DEFAULT_BRANDING,
  getAccessibleDarkBrandTextColor,
  getAccessibleDarkMenuSelectedBg,
  getDarkBrandHoverColor,
  THEME_STORAGE_KEY,
  resolveSmartThemeMode,
  type BrandingConfig,
} from "./theme/brandTheme";
import {
  applyBrandingRuntime,
  clearRuntimeBrandingCache,
  persistRuntimeBranding,
  loadRuntimeBranding,
  getSafeInitialBranding,
} from "./utils/brandingRuntime";
import { clearCurrentUserRoleContextCache } from "./utils/permissions";
import { clearReferenceDataCache, primeReferenceData } from "./utils/referenceData";
import { clearSessionBootstrapCache, primeSessionBootstrap } from "./utils/sessionCache";
import {
  applyModuleSettingsStoreToRegistry,
  clearModuleSettingsCache,
  loadModuleSettingsStore,
  MODULE_SETTINGS_UPDATED_EVENT,
} from "./utils/moduleSettingsRuntime";
import { getSelectedOrganizationId } from "./utils/organizationContext";
import { resolveOverlayPopupContainer } from "./utils/popupContainer";
import { isMarketingHost, isSaasAdminPanelHost, isSaasAppHost } from "./utils/hostRouting";
import { activateSaasAdminPanelContext } from "./utils/saasAdminPanel";
import { signOutLocalSession } from "./utils/authSession";
import TenantHostSessionBoundary from './components/auth/TenantHostSessionBoundary';
import TenantSessionHandoffPage from './pages/TenantSessionHandoffPage';
import { readCachedLoadingBrandIdentity, type LoadingBrandIdentity } from './utils/loadingBrand';
import { PublicThemeBoundary } from './components/public/PublicThemeBoundary';
import { hasCurrentOrgPlanModule } from './utils/saasPlanModules';
import { ADVERTISING_CAMPAIGNS_MODULE_ID } from './utils/advertisingCampaigns';
import { isNativeCapacitorApp, registerNativeBackButton, syncNativeStatusBar } from './utils/nativeBridge';
import { listenForNativeRouteAndPhoneEvents } from './utils/nativeAlertActions';
import { appFeedback } from './utils/appFeedback';

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

// تمام ایمپورت‌ها و تنظیمات dayjs از index.tsx و initDayjs.ts مدیریت می‌شوند.

focusManager.setEventListener(() => {
  return () => undefined;
});
focusManager.setFocused(true);

const getModuleLabelFa = (moduleId?: string) => {
  const moduleConfig = moduleId ? MODULES?.[moduleId] : undefined;
  return (
    moduleConfig?.titles?.fa ||
    moduleConfig?.titles?.faSingular ||
    moduleConfig?.id ||
    moduleId ||
    ""
  );
};

const loadProfilePage = () => import("./pages/ProfilePage");
const loadSettingsPage = () => import("./pages/Settings/SettingsPage");
const loadModuleListRefine = () => import("./pages/ModuleList_Refine");
const loadModuleShow = () => import("./pages/ModuleShow");
const loadModuleCreate = () => import("./pages/ModuleCreate").then((module) => ({ default: module.ModuleCreate }));
const loadLogin = () => import("./pages/Login");
const loadDashboard = () => import("./pages/Dashboard");
const loadAiChatPage = () => import("./pages/AiChatPage");
const loadAiAgentsWorkspacePage = () => import("./pages/AiAgentsWorkspacePage");
const loadProcessCardsV2Lab = () => import("./pages/ProcessCardsV2Lab");
const loadAccountingPage = () => import("./pages/AccountingPage");
const loadAccountingAccountReviewPage = () => import("./pages/AccountingAccountReviewPage");
const loadAccountingReportsPage = () => import("./pages/AccountingReportsPage");
const loadAccountingReportViewerPage = () => import("./pages/AccountingReportViewerPage");
const loadAccountingSettingsPage = () => import("./pages/AccountingSettingsPage");
const loadAccountingBatchPostingPage = () => import("./pages/AccountingBatchPostingPage");
const loadAccountingFiscalClosingPage = () => import("./pages/AccountingFiscalClosingPage");
const loadDataMigrationHubPage = () => import("./pages/DataMigrationHubPage");
const loadCashBankPage = () => import("./pages/CashBankPage");
const loadChartOfAccountsTreePage = () => import("./pages/ChartOfAccountsTreePage");
const loadAccountingRecordPage = () => import("./pages/AccountingRecordPage");
const loadJournalEntryCreatePage = () => import("./pages/JournalEntryCreatePage");
const loadJournalEntryShowPage = () => import("./pages/JournalEntryShowPage");
const loadOperationalAccountCardPage = () => import("./pages/OperationalAccountCardPage");
const loadInquiryForm = () => import("./pages/InquiryForm");
const loadProductionGroupOrdersList = () => import("./pages/ProductionGroupOrdersList");
const loadProductionGroupOrderWizard = () => import("./pages/ProductionGroupOrderWizard");
const loadHRPage = () => import("./pages/HRPage");
const loadMbtiAssessmentReportPage = () => import("./pages/MbtiAssessmentReportPage");
const loadFilesGalleryPage = () => import("./pages/FilesGalleryPage");
const loadWebFormsHubPage = () => import("./pages/WebFormsHubPage");
const loadWebFormBuilderPage = () => import("./pages/WebFormBuilderPage");
const loadTenantSiteBuilderPage = () => import("./pages/TenantSiteBuilderPage");
const loadDigitalBusinessCardPage = () => import("./pages/DigitalBusinessCardPage");
const loadReportsHubPage = () => import("./pages/ReportsHubPage");
const loadGoalsHubPage = () => import("./pages/GoalsHubPage");
const loadReportBuilderPage = () => import("./pages/ReportBuilderPage");
const loadReportViewerPage = () => import("./pages/ReportViewerPage");
const loadCustomerClubPage = () => import("./pages/CustomerClubPage");
const CustomerPortalTicketsPage = lazy(() => import("./pages/CustomerPortalTicketsPage"));
const loadPublicSite = () => import("./pages/PublicSite");
const MarketingSiteHostApp = lazy(() => import('./marketingSiteApp'));
const loadSaasPortalPage = () => import("./pages/SaasPortalPage");
const loadWorkSchedulesPage = () => import("./pages/WorkSchedulesPage");
const loadAttendanceDailySchedulePage = () => import("./pages/AttendanceDailySchedulePage");
const loadRecycleBinPage = () => import("./pages/RecycleBinPage");
const loadShareTargetPage = () => import("./pages/ShareTargetPage");
const loadFileShortLinkRedirectPage = () => import("./pages/FileShortLinkRedirectPage");
const loadInvoicePublicPage = () => import("./pages/InvoicePublicPage");
const loadDeliveryPublicPage = () => import("./pages/DeliveryPublicPage");
const loadOnlineCatalogPublicPage = () => import("./pages/OnlineCatalogPublicPage");
const loadOnlineAccountCardPublicPage = () => import("./pages/OnlineAccountCardPublicPage");
const loadOnlineContentCalendarPublicPage = () => import("./pages/OnlineContentCalendarPublicPage");
const loadPaymentCallbackPage = () => import("./pages/PaymentCallbackPage");
const loadGlobalSearchPage = () => import("./pages/GlobalSearchPage");
const loadOrgKnowledgePage = () => import("./pages/OrgKnowledgePage");
const loadOrgKnowledgeBusinessModelCanvasPage = () => import("./pages/OrgKnowledgeBusinessModelCanvasPage");
const loadSaasAdminDashboard = () => import("./pages/SaasAdmin/SaasAdminDashboard");
const loadSaasAdminPlans = () => import("./pages/SaasAdmin/SaasAdminPlans");
const loadSaasAdminCatalogItems = () => import("./pages/SaasAdmin/SaasAdminCatalogItems");
const loadSaasAdminAiSettings = () => import("./pages/SaasAdmin/SaasAdminAiSettings");
const loadSaasAdminSeniorityRates = () => import("./pages/SaasAdmin/SaasAdminSeniorityRates");
const loadSaasAdminBackups = () => import("./pages/SaasAdmin/SaasAdminBackups");
const loadCmsPostEditor = () => import("./pages/SaasAdmin/CmsPostEditor");
const loadLandingPageEditor = () => import("./pages/SaasAdmin/LandingPageEditor");
const loadCmsPageEditor = () => import("./pages/SaasAdmin/CmsPageEditor");
const loadApiDocsPage = () => import("./pages/ApiDocsPage");
const loadMcpOAuthAuthorizePage = () => import("./pages/McpOAuthAuthorizePage");
const loadMessagesPage = () => {
  if (typeof window !== 'undefined' && window.location.pathname === '/messages'
    && !['instagram', 'email_messages'].includes(new URLSearchParams(window.location.search).get('tab') || '')) {
    void import('./components/notifications/messaging/MessagingSurfacePrototype').catch(() => undefined);
  }
  return import("./pages/MessagesPage");
};
const loadMobileModulesHubPage = () => import("./pages/MobileModulesHubPage");
const loadSupportTicketsPage = () => import("./pages/SupportTicketsPage");
const loadSupportWorkflowsPage = () => import("./pages/SupportTicketsPage").then((page) => ({ default: page.SupportWorkflowsPage }));
const loadSaasLifecycleWorkflowsPage = () => import("./pages/SupportTicketsPage").then((page) => ({ default: page.SaasLifecycleWorkflowsPage }));
const loadInstagramInboxPage = () => import("./pages/InstagramInboxPage");
const loadCampaignWizardPage = () => import("./pages/CampaignWizardPage");
const loadLayout = () => import("./components/Layout");

const ProfilePage = lazy(loadProfilePage);
const SettingsPage = lazy(loadSettingsPage);
const ModuleListRefine = lazy(loadModuleListRefine);
const ModuleShow = lazy(loadModuleShow);
const ModuleCreate = lazy(loadModuleCreate);
const Login = lazy(loadLogin);
const Dashboard = lazy(loadDashboard);
const AiChatPage = lazy(loadAiChatPage);
const AiAgentsWorkspacePage = lazy(loadAiAgentsWorkspacePage);
const ProcessCardsV2Lab = lazy(loadProcessCardsV2Lab);
const AccountingPage = lazy(loadAccountingPage);
const AccountingAccountReviewPage = lazy(loadAccountingAccountReviewPage);
const AccountingReportsPage = lazy(loadAccountingReportsPage);
const AccountingReportViewerPage = lazy(loadAccountingReportViewerPage);
const AccountingSettingsPage = lazy(loadAccountingSettingsPage);
const AccountingBatchPostingPage = lazy(loadAccountingBatchPostingPage);
const AccountingFiscalClosingPage = lazy(loadAccountingFiscalClosingPage);
const DataMigrationHubPage = lazy(loadDataMigrationHubPage);
const CashBankPage = lazy(loadCashBankPage);
const ChartOfAccountsTreePage = lazy(loadChartOfAccountsTreePage);
const AccountingRecordPage = lazy(loadAccountingRecordPage);
const JournalEntryCreatePage = lazy(loadJournalEntryCreatePage);
const JournalEntryShowPage = lazy(loadJournalEntryShowPage);
const OperationalAccountCardPage = lazy(loadOperationalAccountCardPage);
const InquiryForm = lazy(loadInquiryForm);
const ProductionGroupOrdersList = lazy(loadProductionGroupOrdersList);
const ProductionGroupOrderWizard = lazy(loadProductionGroupOrderWizard);
const HRPage = lazy(loadHRPage);
const MbtiAssessmentReportPage = lazy(loadMbtiAssessmentReportPage);
const FilesGalleryPage = lazy(loadFilesGalleryPage);
const WebFormsHubPage = lazy(loadWebFormsHubPage);
const WebFormBuilderPage = lazy(loadWebFormBuilderPage);
const TenantSiteBuilderPage = lazy(loadTenantSiteBuilderPage);
const DigitalBusinessCardPage = lazy(loadDigitalBusinessCardPage);
const ReportsHubPage = lazy(loadReportsHubPage);
const GoalsHubPage = lazy(loadGoalsHubPage);
const ReportBuilderPage = lazy(loadReportBuilderPage);
const ReportViewerPage = lazy(loadReportViewerPage);
const CustomerClubPage = lazy(loadCustomerClubPage);
const PublicSite = lazy(loadPublicSite);
const SaasPortalPage = lazy(loadSaasPortalPage);
const WorkSchedulesPage = lazy(loadWorkSchedulesPage);
const AttendanceDailySchedulePage = lazy(loadAttendanceDailySchedulePage);
const RecycleBinPage = lazy(loadRecycleBinPage);
const ShareTargetPage = lazy(loadShareTargetPage);
const FileShortLinkRedirectPage = lazy(loadFileShortLinkRedirectPage);
const InvoicePublicPage = lazy(loadInvoicePublicPage);
const DeliveryPublicPage = lazy(loadDeliveryPublicPage);
const OnlineCatalogPublicPage = lazy(loadOnlineCatalogPublicPage);
const OnlineAccountCardPublicPage = lazy(loadOnlineAccountCardPublicPage);
const OnlineContentCalendarPublicPage = lazy(loadOnlineContentCalendarPublicPage);
const PaymentCallbackPage = lazy(loadPaymentCallbackPage);
const GlobalSearchPage = lazy(loadGlobalSearchPage);
const OrgKnowledgePage = lazy(loadOrgKnowledgePage);
const OrgKnowledgeBusinessModelCanvasPage = lazy(loadOrgKnowledgeBusinessModelCanvasPage);
const SaasAdminDashboard = lazy(loadSaasAdminDashboard);
const LocalInstallationCreate = lazy(() => import('./pages/SaasAdmin/LocalInstallationCreate'));
const LocalInstallationShow = lazy(() => import('./pages/SaasAdmin/LocalInstallationShow'));
const LocalInstallationDashboard = lazy(() => import('./pages/LocalInstallationDashboard'));
const SaasAdminPlans = lazy(loadSaasAdminPlans);
const SaasAdminCatalogItems = lazy(loadSaasAdminCatalogItems);
const SaasAdminAiSettings = lazy(loadSaasAdminAiSettings);
const SaasAdminInstagramSettings = lazy(() => import('./pages/SaasAdmin/SaasAdminInstagramSettings'));
const SaasAdminSeniorityRates = lazy(loadSaasAdminSeniorityRates);
const SaasAdminBackups = lazy(loadSaasAdminBackups);
const CmsPostEditor = lazy(loadCmsPostEditor);
const LandingPageEditor = lazy(loadLandingPageEditor);
const CmsPageEditor = lazy(loadCmsPageEditor);
const ApiDocsPage = lazy(loadApiDocsPage);
const McpOAuthAuthorizePage = lazy(loadMcpOAuthAuthorizePage);
const MessagesPage = lazy(loadMessagesPage);
const MobileModulesHubPage = lazy(loadMobileModulesHubPage);
const ContactCenterPage=lazy(()=>import('./pages/ContactCenterPage'));
const SupportTicketsPage = lazy(loadSupportTicketsPage);
const SupportWorkflowsPage = lazy(loadSupportWorkflowsPage);
const SaasLifecycleWorkflowsPage = lazy(loadSaasLifecycleWorkflowsPage);
const NativeAppRuntimeOverlay = lazy(() => import('./components/saas/NativeAppRuntimeOverlay'));
const InstagramInboxPage = lazy(loadInstagramInboxPage);
const CampaignWizardPage = lazy(loadCampaignWizardPage);
const Layout = lazy(loadLayout);

const AdvertisingCampaignModuleGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void hasCurrentOrgPlanModule(ADVERTISING_CAMPAIGNS_MODULE_ID, { defaultEnabled: false })
      .then((nextEnabled) => { if (active) setEnabled(nextEnabled); })
      .catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);

  if (enabled === null) {
    return <div className="flex min-h-[35vh] items-center justify-center text-sm text-gray-500">در حال بررسی دسترسی کمپین‌های تبلیغاتی…</div>;
  }
  if (!enabled) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const preloadAuthenticatedRouteChunk = (targetPath?: string): Promise<unknown> => {
  const pathname = String(targetPath || "").split(/[?#]/)[0] || "/";
  const segments = pathname.split("/").filter(Boolean);
  const section = segments[0] || "";
  const detail = segments[1] || "";

  let preloader: (() => Promise<unknown>) | null = null;

  if (!section || section === "dashboard") preloader = loadDashboard;
  else if (section === "ai") preloader = detail === "agents" ? loadAiAgentsWorkspacePage : loadAiChatPage;
  else if (section === "process-v2-lab") preloader = loadProcessCardsV2Lab;
  else if (section === "profile") preloader = loadProfilePage;
  else if (section === "settings") preloader = loadSettingsPage;
  else if (section === "messages") preloader = loadMessagesPage;
  else if (section === "instagram") preloader = loadInstagramInboxPage;
  else if (section === ADVERTISING_CAMPAIGNS_MODULE_ID && detail) preloader = loadCampaignWizardPage;
  else if (section === "gallery") preloader = loadFilesGalleryPage;
  else if (section === "org-knowledge") preloader = loadOrgKnowledgePage;
  else if (section === "recycle-bin") preloader = loadRecycleBinPage;
  else if (section === "search") preloader = loadGlobalSearchPage;
  else if (section === "hr") preloader = loadHRPage;
  else if (section === "attendance" && detail === "daily") preloader = loadAttendanceDailySchedulePage;
  else if (section === "mbti_assessments" && detail && segments[2] === 'report') preloader = loadMbtiAssessmentReportPage;
  else if (section === "production_group_orders") {
    preloader = detail ? loadProductionGroupOrderWizard : loadProductionGroupOrdersList;
  } else if (section === "web_forms") {
    preloader = detail ? loadWebFormBuilderPage : loadWebFormsHubPage;
  } else if (section === "reports") {
    preloader = detail === "create" ? loadReportBuilderPage : detail ? loadReportViewerPage : loadReportsHubPage;
  } else if (section === "goals") {
    preloader = loadGoalsHubPage;
  } else if (section === "customer-club") {
    preloader = loadCustomerClubPage;
  } else if (section === "apps") {
    preloader = loadMobileModulesHubPage;
  } else if (section === "accounting") {
    if (detail === "reports") {
      preloader = segments[2] ? loadAccountingReportViewerPage : loadAccountingReportsPage;
    } else if (detail === "account-review") {
      preloader = loadAccountingAccountReviewPage;
    } else if (detail === "settings") {
      preloader = loadAccountingSettingsPage;
    } else if (detail === "batch-posting") {
      preloader = loadAccountingBatchPostingPage;
    } else if (detail === "fiscal-closing") {
      preloader = loadAccountingFiscalClosingPage;
    } else {
      preloader = loadAccountingPage;
    }
  } else if (section === "data-migration") {
    preloader = loadDataMigrationHubPage;
  } else if (section === "cash_bank_operations") {
    preloader = detail ? loadAccountingRecordPage : loadCashBankPage;
  } else if (section === "chart_of_accounts") {
    preloader = detail ? loadAccountingRecordPage : loadChartOfAccountsTreePage;
  } else if (section === "journal_entries") {
    preloader = detail === "create" ? loadJournalEntryCreatePage : detail ? loadJournalEntryShowPage : loadModuleListRefine;
  } else if (section === "work_schedules") {
    preloader = loadWorkSchedulesPage;
  } else if (section === "taze-system") {
    preloader = detail === "plans" ? loadSaasAdminPlans : detail === "catalog" ? loadSaasAdminCatalogItems : detail === "api-docs" ? loadApiDocsPage : detail === "ai-settings" ? loadSaasAdminAiSettings : detail === "seniority-rates" ? loadSaasAdminSeniorityRates : detail === "backups" ? loadSaasAdminBackups : loadSaasAdminDashboard;
  } else {
    preloader = detail === "create" ? loadModuleCreate : detail ? loadModuleShow : loadModuleListRefine;
  }

  return preloader().catch(() => undefined);
};

let nativePagesQueued = false;
const preloadAuthenticatedShell = (pathname?: string) => {
  void loadLayout().catch(() => undefined);
  preloadAuthenticatedRouteChunk(pathname);
  if (!nativePagesQueued && isNativeCapacitorApp() && !(navigator as any).connection?.saveData) {
    nativePagesQueued = true;
    [loadModuleListRefine, loadModuleShow, loadMessagesPage, () => import('./components/notifications/messaging/MessagingSurfacePrototype')]
      .forEach((load, index) => window.setTimeout(() => {
        if (!document.hidden) void load().catch(() => undefined);
      }, 1200 + index * 850));
  }
};

const getInitialDarkMode = () => {
  if (typeof window === "undefined") return false;
  const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (savedTheme === "dark") return true;
  if (savedTheme === "light") return false;
  return resolveSmartThemeMode() === "dark";
};

const getInitialBranding = (): BrandingConfig => {
  if (typeof window === "undefined") return DEFAULT_BRANDING;
  return getSafeInitialBranding();
};

const SilentRouteFallback = () => null;

const isSaasOnboardingPath = (pathname?: string, saasAppHost = false) => {
  if (!saasAppHost) return false;
  const normalized = String(pathname || "").trim();
  return normalized === "/" || normalized === "/demo";
};

const LazyRouteBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Suspense fallback={<SilentRouteFallback />}>{children}</Suspense>
);

const PublicLazyRouteBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <PublicThemeBoundary>
    <Suspense fallback={<BrandLoadingScreen branding={getInitialBranding()} message="در حال آماده‌سازی صفحه…" />}>{children}</Suspense>
  </PublicThemeBoundary>
);

const NativeBackButtonBridge: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    return registerNativeBackButton((canGoBack) => {
      if (location.pathname !== '/' && location.pathname !== '/dashboard') {
        if (canGoBack) {
          navigate(-1);
        } else {
          navigate('/', { replace: true });
        }
        return true;
      }
      return false;
    });
  }, [location.pathname, navigate]);
  return null;
};

const NativeNotificationRouteBridge: React.FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    return listenForNativeRouteAndPhoneEvents(
      (event) => {
        const activeOrg = getSelectedOrganizationId();
        if (event.org && activeOrg && event.org !== activeOrg) {
          appFeedback.info('ابتدا به حساب و سازمان دریافت‌کنندهٔ اعلان بروید.');
          return;
        }
        void preloadAuthenticatedRouteChunk(event.route);
        navigate(event.route);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('taze:native-open-route', { detail: { route: event.route } }));
        }
      },
      (phoneAction) => {
        if (phoneAction === 'open_voip') {
          void import('./utils/voipStore')
            .then((phone) => phone.setVoipPanelOpen(true))
            .catch(() => undefined);
          return;
        }
        if (phoneAction === 'hangup') {
          void import('./utils/voipStore')
            .then((phone) => phone.rejectOrHangupWebPhoneCall())
            .catch(() => undefined);
          return;
        }
        if (phoneAction === 'stop_standby' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('taze:native-stop-standby'));
        }
      },
    );
  }, [navigate]);
  return null;
};

const AuthenticatedOutletBoundary: React.FC = () => {
  const location = useLocation();
  return (
    <Suspense
      key={location.pathname}
      fallback={
        <div className="flex min-h-[35vh] items-center justify-center text-sm text-gray-600 dark:text-gray-300" role="status">
          در حال آماده‌سازی صفحه…
        </div>
      }
    >
      <Outlet />
    </Suspense>
  );
};

// Keep the onboarding route outside the authenticated Refine tree. Signing in
// changes App branding/session state; an inline Refine child would remount the
// wizard while its provisioning request is still running.
const SaasOnboardingHostApp: React.FC = () => (
  <HelmetProvider>
    <Helmet>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
    <BrowserRouter>
      <NativeBackButtonBridge />
      <ConfigProvider direction="rtl" locale={faIR} theme={{ token: { fontFamily: "Peyda, Tahoma, Arial, sans-serif" } }}>
        <AntdApp message={{ top: 72, duration: 3.5, maxCount: 4 }} notification={{ placement: "topLeft", duration: 4.5, maxCount: 4 }}>
          <LazyRouteBoundary>
            <Routes>
              <Route path="/" element={<SaasPortalPage />} />
              <Route path="/demo" element={<SaasPortalPage />} />
            </Routes>
          </LazyRouteBoundary>
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
  </HelmetProvider>
);

function App() {
  const marketingHost = isMarketingHost();
  const saasAppHost = isSaasAppHost();
  const saasAdminPanelHost = isSaasAdminPanelHost();

  if (marketingHost) {
    return <LazyRouteBoundary><MarketingSiteHostApp /></LazyRouteBoundary>;
  }
  if (window.location.pathname === '/auth/handoff') {
    return <TenantSessionHandoffPage />;
  }
  if (isSaasOnboardingPath(window.location.pathname, saasAppHost)) {
    return <SaasOnboardingHostApp />;
  }

  const [isDarkMode, setIsDarkMode] = useState<boolean>(getInitialDarkMode);
  const [branding, setBranding] = useState<BrandingConfig>(getInitialBranding);
  const [loadingBrandIdentity, setLoadingBrandIdentity] = useState<LoadingBrandIdentity | null>(() => readCachedLoadingBrandIdentity());
  const [moduleSettingsVersion, setModuleSettingsVersion] = useState(0);
  const [moduleSettingsReady, setModuleSettingsReady] = useState(false);
  const authLifecycleRef = useRef<{ initialized: boolean; userId: string | null }>({
    initialized: false,
    userId: null,
  });
  const brandingRequestIdRef = useRef(0);
  const moduleSettingsRequestIdRef = useRef(0);
  const workspaceLoading = (
    <BrandLoadingScreen
      branding={branding}
      identity={loadingBrandIdentity}
      message="در حال آماده‌سازی فضای سازمان…"
    />
  );

  useEffect(() => {
    document.body.style.fontFamily = "var(--font-family-app)";
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDarkMode);
    void syncNativeStatusBar(isDarkMode);
  }, [isDarkMode]);

  const handleToggleTheme = useCallback(() => {
    setIsDarkMode((prev) => {
      const next = !prev;
      window.localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
      return next;
    });
  }, []);

  const loadBranding = useCallback(async (force = false) => {
    const requestId = ++brandingRequestIdRef.current;
    try {
      if (force) {
        clearRuntimeBrandingCache();
      }
      const runtimeBranding = await loadRuntimeBranding({ force });
      if (requestId !== brandingRequestIdRef.current) return;
      persistRuntimeBranding(runtimeBranding);
      setBranding(runtimeBranding.branding);
      setLoadingBrandIdentity(runtimeBranding.loadingIdentity);
    } catch (error) {
      if (requestId !== brandingRequestIdRef.current) return;
      console.warn("Could not load branding settings", error);
    }
  }, []);

  const loadModuleSettings = useCallback(async () => {
    const requestId = ++moduleSettingsRequestIdRef.current;
    const selectedOrgId = getSelectedOrganizationId();
    const isCurrent = () => requestId === moduleSettingsRequestIdRef.current
      && selectedOrgId === getSelectedOrganizationId();
    let store: Awaited<ReturnType<typeof loadModuleSettingsStore>> = null;
    try {
      store = await loadModuleSettingsStore(supabase);
    } catch (error) {
      if (isCurrent()) console.warn("Could not load module settings", error);
    }
    if (!isCurrent()) return;
    applyModuleSettingsStoreToRegistry(store);
    setModuleSettingsVersion((prev) => prev + 1);
    setModuleSettingsReady(true);
  }, []);

  const resetModuleSettings = useCallback(() => {
    moduleSettingsRequestIdRef.current += 1;
    clearModuleSettingsCache();
    applyModuleSettingsStoreToRegistry(null);
  }, []);

  useEffect(() => {
    const handleBrandingUpdated = () => {
      void loadBranding(true);
    };

    void loadBranding();
    window.addEventListener(BRANDING_UPDATED_EVENT, handleBrandingUpdated as EventListener);
    return () => {
      window.removeEventListener(BRANDING_UPDATED_EVENT, handleBrandingUpdated as EventListener);
    };
  }, [loadBranding]);

  // حتی اگر نشست کاربر از قبل فعال باشد، ورود مستقیم به panel باید سازمان
  // جاری را به سازمان مستقل تازه سیستم تغییر دهد؛ بدون وابستگی به خروج/ورود دوباره.
  useEffect(() => {
    if (!saasAdminPanelHost) return;
    let active = true;

    const resolvePanelContext = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session?.user?.id) return;
      const result = await activateSaasAdminPanelContext(supabase);
      if (!active || !result.activated) return;
      clearCurrentUserRoleContextCache();
      clearReferenceDataCache();
      await primeSessionBootstrap(supabase, { force: true });
      if (!active) return;
      void loadBranding(true);
      void loadModuleSettings();
    };

    void resolvePanelContext();
    return () => { active = false; };
  }, [loadBranding, loadModuleSettings, saasAdminPanelHost]);

  useEffect(() => {
    let isMounted = true;

    const bootstrapModuleSettings = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const onboardingPath = isSaasOnboardingPath(window.location.pathname, saasAppHost);
        if (data?.session?.user?.id) {
          if (onboardingPath) {
            void primeSessionBootstrap(supabase);
            if (isMounted) {
              setModuleSettingsReady(true);
            }
            return;
          }
          preloadAuthenticatedShell(window.location.pathname);
          await loadModuleSettings();
        } else {
          resetModuleSettings();
          if (isMounted) {
            setModuleSettingsVersion((prev) => prev + 1);
            setModuleSettingsReady(true);
          }
        }
      } catch {
        resetModuleSettings();
        if (isMounted) {
          setModuleSettingsVersion((prev) => prev + 1);
          setModuleSettingsReady(true);
        }
      }
    };

    void bootstrapModuleSettings();

    return () => {
      isMounted = false;
      moduleSettingsRequestIdRef.current += 1;
    };
  }, [loadModuleSettings, resetModuleSettings, saasAppHost]);

  useEffect(() => {
    const handleModuleSettingsUpdated = (event?: Event) => {
      const detail = (event as CustomEvent<{ skipReload?: boolean }> | undefined)?.detail;
      if (detail?.skipReload) {
        setModuleSettingsVersion((prev) => prev + 1);
        setModuleSettingsReady(true);
        return;
      }
      clearModuleSettingsCache();
      void loadModuleSettings();
    };

    window.addEventListener(MODULE_SETTINGS_UPDATED_EVENT, handleModuleSettingsUpdated as EventListener);
    return () => {
      window.removeEventListener(MODULE_SETTINGS_UPDATED_EVENT, handleModuleSettingsUpdated as EventListener);
    };
  }, [loadModuleSettings]);

  useEffect(() => {
    applyBrandingRuntime(branding);
    window.dispatchEvent(new CustomEvent(BRANDING_APPLIED_EVENT));
  }, [branding]);

  useEffect(() => {
    const publicPaths = saasAppHost ? ["/", "/login", "/inquiry", "/i", "/payment/callback"] : ["/inquiry", "/i", "/login", "/tazesystem", "/payment/callback"];

    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      const eventName = String(event);
      const pathname = window.location.pathname;
      const isPublic = publicPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
      const isPublicSaasOnboarding = isSaasOnboardingPath(pathname, saasAppHost);
      const nextUserId = session?.user?.id || null;
      const previousUserId = authLifecycleRef.current.userId;
      const userChanged = previousUserId !== nextUserId;
      authLifecycleRef.current.userId = nextUserId;

      if (eventName === "INITIAL_SESSION") {
        if (authLifecycleRef.current.initialized) return;
        authLifecycleRef.current.initialized = true;
        if (!nextUserId) {
          clearRuntimeBrandingCache();
          void loadBranding(true);
          resetModuleSettings();
          setModuleSettingsVersion((prev) => prev + 1);
          setModuleSettingsReady(true);
          return;
        }
        void primeSessionBootstrap(supabase);
        void loadBranding();
        if (!isPublicSaasOnboarding) {
          preloadAuthenticatedShell(pathname);
          void primeReferenceData(supabase);
          void loadModuleSettings();
        } else {
          setModuleSettingsReady(true);
        }
        return;
      }

      if (eventName === "SIGNED_IN") {
        authLifecycleRef.current.initialized = true;
        if (!userChanged && nextUserId) return;
        resetModuleSettings();
        if (!isPublic) setModuleSettingsReady(false);
        clearSessionBootstrapCache();
        clearCurrentUserRoleContextCache();
        clearReferenceDataCache();
        void primeSessionBootstrap(supabase);
        void loadBranding(true);
        if (!isPublicSaasOnboarding) {
          preloadAuthenticatedShell(pathname);
          void primeReferenceData(supabase, { force: true });
          void loadModuleSettings();
        } else {
          setModuleSettingsReady(true);
        }
        return;
      }

      if (eventName === "TOKEN_REFRESHED") {
        return;
      }

      if (eventName === "SIGNED_OUT" || eventName === "TOKEN_REFRESH_FAILED") {
        authLifecycleRef.current.userId = null;
        clearSessionBootstrapCache();
        clearCurrentUserRoleContextCache();
        clearReferenceDataCache();
        clearRuntimeBrandingCache();
        void loadBranding(true);
        resetModuleSettings();
        setModuleSettingsVersion((prev) => prev + 1);
        setModuleSettingsReady(true);
        if (eventName === "TOKEN_REFRESH_FAILED") {
          void signOutLocalSession();
        }
        if (!isPublic) {
          window.location.replace("/login");
        }
      }
    });

    return () => {
      subscription?.subscription?.unsubscribe();
    };
  }, [loadBranding, loadModuleSettings, resetModuleSettings, saasAppHost]);

  const resources = useMemo(
    () =>
      Object.values(MODULES).map((mod) => ({
        name: mod.id,
        list: `/${mod.id}`,
        show: `/${mod.id}/:id`,
        create: `/${mod.id}/create`,
        edit: `/${mod.id}/:id`,
        meta: {
          label: getModuleLabelFa(mod.id),
        },
      })),
    [moduleSettingsVersion]
  );

  const getStandalonePageTitle = (pathname?: string) => {
    if (!pathname) return null;
    if (pathname === "/") return "داشبورد";
    if (pathname === "/apps") return "همه بخش‌ها";
    if (pathname.startsWith("/login")) return "ورود";
    if (pathname.startsWith("/inquiry")) return "فرم استعلام";
    if (pathname === "/web_forms") return "وب فرم‌ها";
    if (pathname === "/web_forms/create") return "وب فرم جدید";
    if (/^\/web_forms\/[^/]+$/.test(pathname)) return "ویرایش وب فرم";
    if (/^\/web_forms\/[^/]+\/edit$/.test(pathname)) return "ویرایش وب فرم";
    if (pathname.startsWith("/process-v2-lab")) return "نمونه کارت های فرآیند";
    if (pathname.startsWith("/ai/agents")) return "میز کار ایجنت‌ها";
    if (pathname === "/ai") return "دستیار هوشمند سازمان";
    if (pathname.startsWith("/settings")) return "تنظیمات";
    if (pathname.startsWith("/customer-club")) return "باشگاه مشتریان";
    if (pathname.startsWith("/customer-portal-tickets")) return "تیکت‌های مشتریان";
    if (pathname.startsWith("/org-knowledge")) return "دانش سازمان";
    if (pathname.startsWith("/profile")) return "پروفایل";
    if (pathname.startsWith("/hr")) return "منابع انسانی";
    if (pathname.startsWith("/attendance/daily")) return "برنامه روزانه حضور";
    if (pathname.startsWith("/work_schedules")) return "برنامه حضور";
    if (pathname.startsWith("/share-target")) return "اشتراک‌گذاری";
    if (pathname.startsWith("/search")) return "جستجو";
    if (pathname.startsWith("/gallery")) return "مدیریت فایل‌ها";
    if (pathname.startsWith("/recycle-bin")) return "سطل بازیافت";
    if (pathname === "/reports") return "گزارشات";
    if (pathname === "/reports/create") return "گزارش جدید";
    if (/^\/reports\/[^/]+$/.test(pathname)) return "نمایش گزارش";
    if (/^\/reports\/[^/]+\/edit$/.test(pathname)) return "ویرایش گزارش";
    if (pathname.startsWith("/accounting/settings")) return "تنظیمات حسابداری";
    if (pathname.startsWith("/accounting/batch-posting")) return "صدور سند گروهی";
    if (pathname.startsWith("/accounting/fiscal-closing")) return "بستن سال مالی";
    if (pathname.startsWith("/data-migration")) return "مهاجرت و ورود اطلاعات";
    if (pathname === "/accounting/reports") return "گزارشات حسابداری";
    if (pathname.startsWith("/accounting/reports/")) return "گزارش حسابداری";
    if (pathname.startsWith("/accounting/account-review")) return "مرور حساب ها";
    if (pathname.startsWith("/cash_bank")) return "نقد و بانک";
    if (pathname === "/accounting" || pathname.startsWith("/accounting/")) return "حسابداری";
    if (pathname === "/chart_of_accounts") return "جدول حساب ها";
    if (pathname.startsWith("/journal_entries/create")) return "ایجاد سند حسابداری";
    if (/^\/journal_entries\/[^/]+$/.test(pathname)) return "سند حسابداری";
    if (/^\/journal_entries\/[^/]+\/edit$/.test(pathname)) return "سند حسابداری";
    return null;
  };

  const getActionLabel = (action?: string) => {
    if (action === "list") return "لیست";
    if (action === "create") return "ایجاد";
    if (action === "edit") return "ویرایش";
    if (action === "show") return "جزئیات";
    return "";
  };

  const titleHandler = ({
    resource,
    action,
    pathname,
  }: {
    resource?: any;
    action?: string;
    pathname?: string;
    autoGeneratedTitle: string;
  }) => {
    const standalone = getStandalonePageTitle(pathname);
    if (standalone) return `${standalone} | ${branding.appTitle}`;

    const resourceLabel =
      resource?.meta?.label || resource?.label || getModuleLabelFa(resource?.name) || resource?.name || "";

    if (resourceLabel) {
      if (action === "show" || action === "edit") {
        return `${resourceLabel} | ${branding.appTitle}`;
      }
      const actionLabel = getActionLabel(action);
      return actionLabel ? `${actionLabel} ${resourceLabel} | ${branding.appTitle}` : `${resourceLabel} | ${branding.appTitle}`;
    }

    return branding.appTitle;
  };

  const ModuleListRouteResolver: React.FC = () => {
    const { moduleId: routeModuleId } = useParams();
    if (routeModuleId === ADVERTISING_CAMPAIGNS_MODULE_ID) {
      return <AdvertisingCampaignModuleGate><ModuleListRefine key="module-list:advertising_campaigns" /></AdvertisingCampaignModuleGate>;
    }
    if (routeModuleId === "chart_of_accounts") {
      return <ChartOfAccountsTreePage />;
    }
    if (routeModuleId === "cash_bank_operations") {
      return <CashBankPage />;
    }
    return <ModuleListRefine key={`module-list:${routeModuleId || "unknown"}`} />;
  };

  const ModuleCreateRouteResolver: React.FC = () => {
    const { moduleId: routeModuleId } = useParams();
    if (routeModuleId === 'saas_local_installations') return <LocalInstallationCreate />;
    if (routeModuleId === 'cms_tutorial_posts') return <Navigate to="/taze-system/tutorials/new" replace />;
    if (routeModuleId === 'cms_blog_posts') return <Navigate to="/taze-system/blog/new" replace />;
    if (routeModuleId === ADVERTISING_CAMPAIGNS_MODULE_ID) {
      return <AdvertisingCampaignModuleGate><CampaignWizardPage /></AdvertisingCampaignModuleGate>;
    }
    if (routeModuleId && MODULES[routeModuleId]?.disableCreate) {
      return <ModuleListRefine key={`module-list:${routeModuleId}`} />;
    }
    if (routeModuleId === "work_schedules") {
      return <WorkSchedulesPage />;
    }
    if (routeModuleId === "journal_entries") {
      return <JournalEntryCreatePage />;
    }
    if (routeModuleId === "chart_of_accounts" || routeModuleId === "cheques") {
      return <AccountingRecordPage />;
    }
    return <ModuleCreate />;
  };

  const ModuleShowRouteResolver: React.FC = () => {
    const { moduleId: routeModuleId } = useParams();
    if (routeModuleId === 'saas_local_installations') return <LocalInstallationShow />;
    if (routeModuleId === ADVERTISING_CAMPAIGNS_MODULE_ID) {
      return <AdvertisingCampaignModuleGate><CampaignWizardPage /></AdvertisingCampaignModuleGate>;
    }
    if (routeModuleId && MODULES[routeModuleId]?.disableDetailView) {
      return <ModuleListRefine key={`module-list:${routeModuleId}`} />;
    }
    if (routeModuleId === "work_schedules") {
      return <WorkSchedulesPage />;
    }
    if (routeModuleId === "journal_entries") {
      return <JournalEntryShowPage />;
    }
    if (routeModuleId === "chart_of_accounts" || routeModuleId === "cheques") {
      return <AccountingRecordPage />;
    }
    return <ModuleShow />;
  };

  // Keep the Refine tree mounted when branding or module settings finish loading.
  const renderRefineAppContent = () => {

    return (
      <Refine
        dataProvider={createSchemaCompatibleDataProvider(dataProvider(supabase))}
        authProvider={authProvider}
        notificationProvider={refineFeedbackProvider}
        routerProvider={routerBindings}
        resources={resources}
        options={{
          syncWithLocation: true,
          warnWhenUnsavedChanges: true,
          disableTelemetry: true,
          reactQuery: {
            clientConfig: {
              defaultOptions: {
                queries: {
                  staleTime: 5 * 60_000,
                  gcTime: 5 * 60_000,
                  retry: 1,
                  refetchOnWindowFocus: false,
                },
              },
            },
          },
        }}
      >
        <Routes>
          <Route path="/tazesystem/developers" element={<LazyRouteBoundary><ApiDocsPage /></LazyRouteBoundary>} />
          <Route path="/tazesystem/*" element={<LazyRouteBoundary><PublicSite /></LazyRouteBoundary>} />
          {saasAppHost ? (
            <>
              <Route path="/" element={<LazyRouteBoundary><SaasPortalPage /></LazyRouteBoundary>} />
              <Route path="/demo" element={<LazyRouteBoundary><SaasPortalPage /></LazyRouteBoundary>} />
            </>
          ) : null}
          <Route path="/login" element={<Suspense fallback={workspaceLoading}><Login /></Suspense>} />
          <Route path="/mcp/authorize" element={<LazyRouteBoundary><McpOAuthAuthorizePage /></LazyRouteBoundary>} />
          <Route path="/inquiry/*" element={<PublicLazyRouteBoundary><InquiryForm /></PublicLazyRouteBoundary>} />
          <Route path="/i/:code" element={<PublicLazyRouteBoundary><InvoicePublicPage /></PublicLazyRouteBoundary>} />
          <Route path="/d/:code" element={<PublicLazyRouteBoundary><DeliveryPublicPage /></PublicLazyRouteBoundary>} />
          <Route path="/c/:token" element={<PublicLazyRouteBoundary><OnlineCatalogPublicPage /></PublicLazyRouteBoundary>} />
          <Route path="/account/:token" element={<PublicLazyRouteBoundary><OnlineAccountCardPublicPage /></PublicLazyRouteBoundary>} />
          <Route path="/calendar/:token" element={<PublicLazyRouteBoundary><OnlineContentCalendarPublicPage /></PublicLazyRouteBoundary>} />
          <Route path="/payment/callback" element={<PublicLazyRouteBoundary><PaymentCallbackPage /></PublicLazyRouteBoundary>} />
          <Route path="/f/:code" element={<LazyRouteBoundary><FileShortLinkRedirectPage /></LazyRouteBoundary>} />
          <Route path="/r/:code" element={<LazyRouteBoundary><FileShortLinkRedirectPage /></LazyRouteBoundary>} />

          <Route
            element={
              <Authenticated
                key="authenticated-inner"
                loading={workspaceLoading}
                fallback={<CatchAllNavigate to="/login" />}
              >
                <TenantHostSessionBoundary loading={workspaceLoading}>
                  <Suspense fallback={workspaceLoading}>
                    <NotificationRuntimeProvider>
                      <OrganizationAvatarPreloader />
                      <PwaInstallPrompt />
                      <Suspense fallback={null}><NativeAppRuntimeOverlay /></Suspense>
                      <Layout
                        isDarkMode={isDarkMode}
                        toggleTheme={handleToggleTheme}
                        brandShortName={branding.shortName}
                        brandLogoUrl={branding.logoUrl || branding.iconUrl}
                        preloadRoute={preloadAuthenticatedRouteChunk}
                      >
                        <AuthenticatedOutletBoundary />
                      </Layout>
                    </NotificationRuntimeProvider>
                  </Suspense>
                </TenantHostSessionBoundary>
              </Authenticated>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/ai" element={<AiChatPage />} />
            <Route path="/ai/agents" element={<AiAgentsWorkspacePage />} />
            <Route path="/process-v2-lab" element={<ProcessCardsV2Lab />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/profile/:id" element={<ProfilePage />} />
            <Route path="/production_group_orders" element={<ProductionGroupOrdersList />} />
            <Route path="/production_group_orders/create" element={<ProductionGroupOrderWizard />} />
            <Route path="/production_group_orders/:id" element={<ProductionGroupOrderWizard />} />
            <Route path="/hr" element={<HRPage />} />
            <Route path="/hr/:employeeId" element={<HRPage />} />
            <Route path="/attendance/daily/:scheduleId" element={<AttendanceDailySchedulePage />} />
            <Route path="/mbti_assessments/:id/report" element={<MbtiAssessmentReportPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/apps" element={<MobileModulesHubPage />} />
            <Route path="/contact-center" element={<LazyRouteBoundary><ContactCenterPage /></LazyRouteBoundary>} />
            <Route path="/support/tickets" element={<SupportTicketsPage />} />
            <Route path="/support/tickets/workflows" element={<SupportWorkflowsPage />} />
            <Route path="/installation" element={<LocalInstallationDashboard />} />
            <Route path="/support/tickets/:ticketId" element={<SupportTicketsPage />} />
            <Route path="/instagram" element={<InstagramInboxPage />} />
            <Route path="/gallery" element={<FilesGalleryPage />} />
            <Route path="/org-knowledge" element={<OrgKnowledgePage />} />
            <Route path="/org-knowledge/business-model-canvas" element={<PlanFeatureBoundary feature="business_model_canvas"><OrgKnowledgeBusinessModelCanvasPage /></PlanFeatureBoundary>} />
            <Route path="/recycle-bin" element={<RecycleBinPage />} />
            <Route path="/share-target" element={<ShareTargetPage />} />
            <Route path="/search" element={<GlobalSearchPage />} />
            <Route path="/site-builder" element={<DigitalBusinessCardPage />} />
            <Route path="/site-builder/pages" element={<TenantSiteBuilderPage />} />
            <Route path="/site-builder/:id" element={<TenantSiteBuilderPage />} />
            <Route path="/web_forms" element={<WebFormsHubPage />} />
            <Route path="/web_forms/create" element={<WebFormBuilderPage />} />
            <Route path="/web_forms/:id" element={<WebFormBuilderPage />} />
            <Route path="/web_forms/:id/edit" element={<WebFormBuilderPage />} />
            <Route path="/reports" element={<PlanFeatureBoundary feature="advanced_reports"><ReportsHubPage /></PlanFeatureBoundary>} />
            <Route path="/reports/create" element={<PlanFeatureBoundary feature="advanced_reports"><ReportBuilderPage /></PlanFeatureBoundary>} />
            <Route path="/reports/:reportId" element={<PlanFeatureBoundary feature="advanced_reports"><ReportViewerPage /></PlanFeatureBoundary>} />
            <Route path="/reports/:reportId/edit" element={<PlanFeatureBoundary feature="advanced_reports"><ReportBuilderPage /></PlanFeatureBoundary>} />
            <Route path="/goals" element={<PlanFeatureBoundary feature="goals"><GoalsHubPage /></PlanFeatureBoundary>} />
            <Route path="/customer-club" element={<CustomerClubPage />} />
            <Route path="/customer-portal-tickets" element={<CustomerPortalTicketsPage />} />
            <Route path="/accounting" element={<AccountingPage />} />
            <Route path="/accounting/reports" element={<AccountingReportsPage />} />
            <Route path="/accounting/reports/:reportKey" element={<AccountingReportViewerPage />} />
            <Route path="/cash_bank" element={<Navigate to="/cash_bank_operations" replace />} />
            <Route path="/accounting/account-review" element={<AccountingAccountReviewPage />} />
            <Route path="/accounting/batch-posting" element={<AccountingBatchPostingPage />} />
            <Route path="/accounting/fiscal-closing" element={<AccountingFiscalClosingPage />} />
            <Route path="/accounting/settings" element={<AccountingSettingsPage />} />
            <Route path="/data-migration" element={<PlanFeatureBoundary feature="data_migration_hub"><DataMigrationHubPage /></PlanFeatureBoundary>} />
            <Route path="/chart_of_accounts" element={<ChartOfAccountsTreePage />} />
            <Route path="/journal_entries/create" element={<JournalEntryCreatePage />} />
            <Route path="/journal_entries/:id" element={<JournalEntryShowPage />} />
            <Route path="/journal_entries/:id/edit" element={<JournalEntryShowPage />} />
            <Route path="/operational_account_turnovers/:id" element={<OperationalAccountCardPage />} />

            <Route path="/:moduleId">
              <Route index element={<ModuleListRouteResolver />} />
              <Route path="create" element={<ModuleCreateRouteResolver />} />
              <Route path=":id" element={<ModuleShowRouteResolver />} />
              <Route path=":id/edit" element={<ModuleShowRouteResolver />} />
            </Route>

            {/* SaaS Admin — فقط برای کاربران با permission __saas_admin */}
            <Route path="/taze-system" element={<SaasAdminDashboard />} />
            <Route path="/taze-system/tickets" element={<SupportTicketsPage admin />} />
            <Route path="/taze-system/tickets/workflows" element={<SupportWorkflowsPage />} />
            <Route path="/taze-system/workflows" element={<SaasLifecycleWorkflowsPage />} />
            <Route path="/taze-system/tickets/:ticketId" element={<SupportTicketsPage admin />} />
            <Route path="/taze-system/orgs" element={<Navigate to="/saas_orgs" replace />} />
            <Route path="/taze-system/requests" element={<Navigate to="/saas_demo_requests" replace />} />
            <Route path="/taze-system/announcements" element={<Navigate to="/saas_user_announcements" replace />} />
            <Route path="/taze-system/plans" element={<SaasAdminPlans />} />
            <Route path="/taze-system/catalog" element={<SaasAdminCatalogItems />} />
            <Route path="/taze-system/landing" element={<LandingPageEditor />} />
            <Route path="/taze-system/api-docs" element={<ApiDocsPage isAdmin />} />
            <Route path="/taze-system/ai-settings" element={<SaasAdminAiSettings />} />
            <Route path="/taze-system/instagram-settings" element={<SaasAdminInstagramSettings />} />
            <Route path="/taze-system/seniority-rates" element={<SaasAdminSeniorityRates />} />
            <Route path="/taze-system/backups" element={<SaasAdminBackups />} />
            {/* CMS — blog */}
            <Route path="/taze-system/blog/new" element={<CmsPostEditor />} />
            <Route path="/taze-system/blog/:id" element={<CmsPostEditor />} />
            {/* CMS — tutorials */}
            <Route path="/taze-system/tutorials/new" element={<CmsPostEditor />} />
            <Route path="/taze-system/tutorials/:id" element={<CmsPostEditor />} />
            {/* CMS — static pages */}
            <Route path="/taze-system/page/new" element={<CmsPageEditor />} />
            <Route path="/taze-system/page/:id" element={<CmsPageEditor />} />

            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<ErrorComponent />} />
          </Route>
        </Routes>

        <UnsavedChangesNotifier />
        <DocumentTitleHandler handler={titleHandler} />
      </Refine>
    );
  };

  if (!moduleSettingsReady) {
    return (
      <ConfigProvider direction="rtl" locale={faIR}>
        {workspaceLoading}
      </ConfigProvider>
    );
  }

  return (
    <HelmetProvider>
    <Helmet>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
    {/*
      Navigation is intentionally synchronous (no v7_startTransition).
      With startTransition, React Router defers committing the new route and
      keeps the previous page mounted until the destination is "ready". On the
      heavy standalone messages page this deferral effectively never resolves
      (the page's own renders starve the pending transition), so the URL changes
      but the messages page stays on screen. Synchronous navigation commits
      immediately and unmounts the old page.
    */}
    <BrowserRouter>
      <NativeBackButtonBridge />
      <NativeNotificationRouteBridge />
      <ConfigProvider
        direction="rtl"
        locale={faIR}
        getPopupContainer={resolveOverlayPopupContainer}
        theme={{
          algorithm: isDarkMode ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
          token: {
            colorPrimary: branding.palette.primary,
            colorLink: isDarkMode ? getAccessibleDarkBrandTextColor(branding.palette) : branding.palette.primary,
            ...(isDarkMode ? {
              colorPrimaryHover: getDarkBrandHoverColor(branding.palette.primary),
              colorLinkHover: getAccessibleDarkBrandTextColor(branding.palette, 0.2),
              colorLinkActive: getAccessibleDarkBrandTextColor(branding.palette),
              colorBgBase: APP_DARK_COLORS.background,
              colorBgLayout: APP_DARK_COLORS.background,
              colorBgContainer: APP_DARK_COLORS.surface,
              colorBgElevated: APP_DARK_COLORS.elevated,
              colorBorder: APP_DARK_COLORS.border,
              colorText: APP_DARK_COLORS.text,
              colorTextSecondary: APP_DARK_COLORS.textSecondary,
              colorErrorText: APP_DARK_COLORS.danger,
              colorInfoText: APP_DARK_COLORS.info,
            } : {}),
            fontFamily: "Peyda, Tahoma, Arial, sans-serif",
            zIndexPopupBase: 13000,
          },
          components: isDarkMode ? {
            Menu: {
              darkItemBg: APP_DARK_COLORS.surface,
              darkPopupBg: APP_DARK_COLORS.surface,
              darkSubMenuItemBg: APP_DARK_COLORS.elevated,
              darkItemColor: APP_DARK_COLORS.textSecondary,
              darkItemHoverColor: APP_DARK_COLORS.text,
              darkItemHoverBg: APP_DARK_COLORS.hover,
              darkItemSelectedBg: getAccessibleDarkMenuSelectedBg(branding.palette.primary),
              darkItemSelectedColor: '#FFFFFF',
              darkGroupTitleColor: APP_DARK_COLORS.textSecondary,
            },
          } : undefined,
        }}
      >
        <JalaliLocaleListener />
        <AntdApp
          message={FEEDBACK_ANTD_CONFIG.message}
          notification={FEEDBACK_ANTD_CONFIG.notification}
        >
          <AppFeedbackHost />
          <RecordFeedbackActionHost />
          <OfflineOverlay />
          {renderRefineAppContent()}
          <UploadProgressOverlay />
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
    </HelmetProvider>
  );
}

export const mountApp = (container: HTMLElement) => {
  createRoot(container).render(<App />);
};

export default App;
