import AppFeedbackHost from "./components/feedback/AppFeedbackHost";
import { FEEDBACK_ANTD_CONFIG } from './utils/feedbackPolicy';
import { Suspense, lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import ConfigProvider from "antd/es/config-provider";
import AntdApp from "antd/es/app";
import faIR from "antd/locale/fa_IR";
import { JalaliLocaleListener } from "antd-jalali";
import { trackPageView } from "./utils/analytics";
import BrandLoadingScreen from './components/common/BrandLoadingScreen';
import { isMarketingHost } from './utils/hostRouting';
import { CUSTOMER_PORTAL_ROOT, isCustomerPortalPath } from './utils/customerPortalRouting';

const loadInquiryForm = () => import("./pages/InquiryForm");
const loadInvoicePublicPage = () => import("./pages/InvoicePublicPage");
const loadDeliveryPublicPage = () => import("./pages/DeliveryPublicPage");
const loadPaymentCallbackPage = () => import("./pages/PaymentCallbackPage");
const loadTenantPublishedSitePage = () => import("./pages/TenantPublishedSitePage");
const loadPublishedDigitalBusinessCardPage = () => import("./pages/PublishedDigitalBusinessCardPage");
const CustomerPortalPage = lazy(() => import("./pages/CustomerPortalPage"));

const InquiryForm = lazy(loadInquiryForm);
const InvoicePublicPage = lazy(loadInvoicePublicPage);
const DeliveryPublicPage = lazy(loadDeliveryPublicPage);
const PaymentCallbackPage = lazy(loadPaymentCallbackPage);
const InstagramCallbackPage = lazy(() => import('./pages/InstagramCallbackPage'));
const TenantPublishedSitePage = lazy(loadTenantPublishedSitePage);
const PublishedDigitalBusinessCardPage = lazy(loadPublishedDigitalBusinessCardPage);

const PublicRouteFallback = () => <BrandLoadingScreen message="در حال آماده‌سازی صفحه…" />;

const LazyRouteBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Suspense fallback={<PublicRouteFallback />}>{children}</Suspense>
);

const RouteTracker: React.FC = () => {
  const location = useLocation();
  const isTenantSiteRoute = location.pathname.startsWith('/site/') && isMarketingHost();
  const isCustomerPortalRoute = isCustomerPortalPath(location.pathname);

  useEffect(() => {
    if (!isCustomerPortalRoute && location.pathname !== '/instagram/callback') trackPageView(location.pathname + location.search);
  }, [isCustomerPortalRoute, location.pathname, location.search]);

  return isTenantSiteRoute ? null : (
    <Helmet>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
  );
};

const PublicRouteApp: React.FC = () => {
  useEffect(() => {
    document.body.style.fontFamily = "var(--font-family-app)";
  }, []);

  return (
    <HelmetProvider>
      <BrowserRouter>
        <RouteTracker />
        <ConfigProvider
          direction="rtl"
          locale={faIR}
          theme={{ token: { fontFamily: "Peyda, Tahoma, Arial, sans-serif" } }}
        >
          <JalaliLocaleListener />
          <AntdApp
            message={FEEDBACK_ANTD_CONFIG.message}
            notification={FEEDBACK_ANTD_CONFIG.notification}
          >
          <AppFeedbackHost />
            <LazyRouteBoundary>
              <Routes>
                <Route path="/inquiry/*" element={<InquiryForm />} />
                <Route path="/i/:code" element={<InvoicePublicPage />} />
                <Route path="/d/:code" element={<DeliveryPublicPage />} />
                <Route path="/payment/callback" element={<PaymentCallbackPage />} />
                <Route path="/instagram/callback" element={<InstagramCallbackPage />} />
                <Route path="/site/:orgSlug" element={<TenantPublishedSitePage />} />
                <Route path="/site/:orgSlug/p/:productSlug" element={<TenantPublishedSitePage mode="product" />} />
                <Route path="/site/:orgSlug/:pageSlug" element={<TenantPublishedSitePage />} />
                <Route path="/card/:token" element={<PublishedDigitalBusinessCardPage />} />
                <Route path={`${CUSTOMER_PORTAL_ROOT}/*`} element={<CustomerPortalPage />} />
              </Routes>
            </LazyRouteBoundary>
          </AntdApp>
        </ConfigProvider>
      </BrowserRouter>
    </HelmetProvider>
  );
};

export const mountPublicRouteApp = (container: HTMLElement) => {
  createRoot(container).render(<PublicRouteApp />);
};
