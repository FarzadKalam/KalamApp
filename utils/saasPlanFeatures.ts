import { supabase } from '../supabaseClient';
import { getAppRuntimeCached } from './appRuntimeCache';
import { fetchSessionBootstrap } from './sessionCache';

export const MULTI_LANE_PROCESSES_FEATURE = 'multi_lane_processes';
export const CONTENT_CALENDAR_PLAN_FEATURE = 'content_calendar';
export const RETAIL_SALES_INVOICE_PLAN_FEATURE = 'retail_sales_invoice';
export const QR_SCAN_PLAN_FEATURE = 'qr_scan';
export const RESERVATIONS_PLAN_FEATURE = 'reservations';
export const WORDPRESS_CONNECTION_PLAN_FEATURE = 'wordpress_connection';
export const VOIP_WEBPHONE_PLAN_FEATURE = 'voip_webphone';
export const MOBILE_ANDROID_APP_PLAN_FEATURE = 'mobile_android_app';
export const MCP_ACCESS_PLAN_FEATURE = 'mcp_access';
export const SITE_BUILDER_PLAN_FEATURE = 'site_builder';
export const SITE_STORE_PLAN_FEATURE = 'site_store';
export const SITE_BOOKING_PLAN_FEATURE = 'site_booking';
export const DATA_MIGRATION_HUB_PLAN_FEATURE = 'data_migration_hub';

export const hasContentCalendarFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(CONTENT_CALENDAR_PLAN_FEATURE, {
    ...options,
    defaultEnabled: false,
  });

export const hasRetailSalesInvoiceFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(RETAIL_SALES_INVOICE_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasQrScanFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(QR_SCAN_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasReservationsFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(RESERVATIONS_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasVoipWebphoneFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(VOIP_WEBPHONE_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasMobileAndroidAppFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(MOBILE_ANDROID_APP_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasMcpAccessFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(MCP_ACCESS_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasSiteBuilderFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(SITE_BUILDER_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasSiteStoreFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(SITE_STORE_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasSiteBookingFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(SITE_BOOKING_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasDataMigrationHubFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(DATA_MIGRATION_HUB_PLAN_FEATURE, { ...options, defaultEnabled: false });

export const hasCurrentOrgPlanFeature = async (
  featureKey: string,
  options?: { force?: boolean; defaultEnabled?: boolean },
) => {
  const normalizedFeatureKey = String(featureKey || '').trim();
  if (!normalizedFeatureKey) return false;

  // تصمیم دربارهٔ ویژگی، در سطح سازمان گرفته می‌شود؛ نه نقش کاربرِ درخواست‌دهنده.
  // RPC علاوه بر تنظیمات پلن، سازمان داخلیِ دارای دسترسی SaaS Admin را هم تشخیص می‌دهد.
  const session = await fetchSessionBootstrap(supabase, { force: options?.force });
  const orgId = String(session.orgId || '').trim() || '__guest__';
  const defaultEnabled = options?.defaultEnabled === true;

  return getAppRuntimeCached({
    key: `org-plan-feature:${orgId}:${normalizedFeatureKey}:${defaultEnabled}`,
    ttlMs: 60_000,
    force: options?.force,
    loader: async () => {
      const { data, error } = await supabase.rpc('current_org_has_plan_feature', {
        p_feature_key: normalizedFeatureKey,
        p_default_enabled: defaultEnabled,
      });
      if (error) return false;
      return data === true;
    },
  });
};

export const hasMultiLaneProcessesFeature = (options?: { force?: boolean }) =>
  hasCurrentOrgPlanFeature(MULTI_LANE_PROCESSES_FEATURE, {
    ...options,
    defaultEnabled: true,
  });
