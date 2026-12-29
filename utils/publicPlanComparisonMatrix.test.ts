import { describe, expect, it } from 'vitest';
import {
  buildPublicPlanComparisonCategories,
  INDUSTRY_SPECIFIC_EXCLUDED_IDS,
  resolvePlanFeatureEnabled,
  resolvePlanModuleEnabled,
  type PublicPricingPlan,
} from './publicPlanComparisonMatrix';
import { SAAS_FEATURE_OPTIONS, SAAS_MODULE_GROUPS } from './saasOfferingCatalog';

const samplePlans: PublicPricingPlan[] = [
  {
    id: 'p-starter',
    code: 'cloud_starter',
    title: 'پایه',
    short_description: 'پایه',
    price_monthly: 780000,
    price_yearly: 7800000,
    included_users: 3,
    minimum_users: 3,
    extra_user_price: 0,
    max_users: null,
    storage_gb: 5,
    highlight_tag: null,
    custom_price_label: null,
    display_features: [],
    trial_days: 15,
    enabled_modules: {
      customers: true,
      invoices: true,
      content_calendars: false,
    },
    enabled_features: {
      ai_chat: true,
      ai_knowledge: 'limited',
      site_builder: false,
      site_store: false,
      site_booking: false,
      mobile_android_app: false,
    },
    included_quotas: {
      active_workflows: 50,
      scheduled_runs: 5,
    },
  },
  {
    id: 'p-growth',
    code: 'cloud_growth',
    title: 'رشد',
    short_description: 'رشد',
    price_monthly: 990000,
    price_yearly: 9900000,
    included_users: 3,
    minimum_users: 3,
    extra_user_price: 0,
    max_users: null,
    storage_gb: 20,
    highlight_tag: 'پیشنهادی',
    custom_price_label: null,
    display_features: [],
    trial_days: 15,
    enabled_modules: {
      customers: true,
      invoices: true,
      cash_bank_operations: true,
    },
    enabled_features: {
      ai_chat: true,
      ai_knowledge: true,
      instagram_inbox: true,
      site_builder: false,
      site_store: false,
      site_booking: false,
      mobile_android_app: true,
    },
    included_quotas: {
      active_workflows: 150,
      scheduled_runs: 10,
      instagram_accounts: 1,
    },
  },
  {
    id: 'p-enterprise',
    code: 'cloud_enterprise',
    title: 'سازمانی',
    short_description: 'سازمانی',
    price_monthly: 1490000,
    price_yearly: 14900000,
    included_users: 3,
    minimum_users: 3,
    extra_user_price: 0,
    max_users: null,
    storage_gb: 50,
    highlight_tag: null,
    custom_price_label: null,
    display_features: [],
    trial_days: 15,
    enabled_modules: {
      customers: true,
      invoices: true,
      cash_bank_operations: true,
      content_calendars: true,
    },
    enabled_features: {
      ai_chat: true,
      ai_knowledge: true,
      instagram_inbox: true,
      site_builder: true,
      site_store: true,
      site_booking: true,
      mobile_android_app: true,
      mcp_access: true,
      'ai_agent:customer_response': true,
    },
    included_quotas: {
      active_workflows: 500,
      scheduled_runs: 30,
      instagram_accounts: 1,
    },
  },
];

describe('publicPlanComparisonMatrix', () => {
  it('covers every catalog module and public feature with no duplicate row IDs', () => {
    const categories = buildPublicPlanComparisonCategories(samplePlans);
    const allRows = categories.flatMap((cat) => cat.rows);
    const rowIds = allRows.map((row) => row.id);
    expect(new Set(rowIds).size).toBe(rowIds.length);

    const internalExcluded = new Set([
      'saas_account_billing',
      'extra_users_purchase',
      'support_tickets',
      'ai_knowledge_limited',
    ]);
    const coveredById = new Set(rowIds);

    const consolidatedModules = new Map([
      ['instagram_conversations', 'instagram_inbox'],
      ['instagram_comments', 'instagram_inbox'],
      ['instagram_interaction_events', 'instagram_inbox'],
    ]);

    for (const group of SAAS_MODULE_GROUPS) {
      for (const mod of group.modules) {
        if (INDUSTRY_SPECIFIC_EXCLUDED_IDS.has(mod.id)) {
          expect(coveredById.has(mod.id)).toBe(false);
          continue;
        }
        const alias = consolidatedModules.get(mod.id);
        expect(
          coveredById.has(mod.id)
            || coveredById.has(`module:${mod.id}`)
            || (alias ? coveredById.has(alias) : false),
          `Missing module in comparison matrix: ${mod.id}`,
        ).toBe(true);
      }
    }

    const aliasedFeatures = new Map([
      ['internal_chat', 'chat_groups'],
      ['content_calendar', 'content_calendars'],
    ]);
    for (const feat of SAAS_FEATURE_OPTIONS) {
      if (internalExcluded.has(feat.id) || INDUSTRY_SPECIFIC_EXCLUDED_IDS.has(feat.id)) continue;
      const alias = aliasedFeatures.get(feat.id);
      expect(
        coveredById.has(feat.id)
          || coveredById.has(`feature:${feat.id}`)
          || (alias ? coveredById.has(alias) : false),
        `Missing feature in comparison matrix: ${feat.id}`,
      ).toBe(true);
    }

    // Channel badges, consolidated Instagram, and add-ons
    expect(allRows.find((r) => r.id === 'rubika_bot')?.connectionBadge).toBe('official');
    expect(allRows.find((r) => r.id === 'bale_bot')?.connectionBadge).toBe('official');
    expect(allRows.find((r) => r.id === 'telegram_bot')?.connectionBadge).toBe('official');
    expect(allRows.find((r) => r.id === 'telegram_bot')?.addonAvailable).toBe(true);
    expect(allRows.find((r) => r.id === 'instagram_inbox')?.connectionBadge).toBe('official');
    expect(allRows.find((r) => r.id === 'instagram_inbox')?.addonAvailable).toBe(true);
    expect(allRows.find((r) => r.id === 'instagram_conversations')).toBeUndefined();
    expect(allRows.find((r) => r.id === 'whatsapp_inbox')?.connectionBadge).toBe('unofficial');
    expect(allRows.find((r) => r.id === 'whatsapp_inbox')?.addonAvailable).toBe(true);
    expect(allRows.find((r) => r.id === 'wordpress_connection')?.addonAvailable).toBe(true);
    expect(allRows.find((r) => r.id === 'voip_webphone')?.label).toContain('اتصال به');
  });

  it('places site_builder only in Enterprise (marked add-on) and mobile_android_app in Growth+', () => {
    const categories = buildPublicPlanComparisonCategories(samplePlans);
    const allRows = categories.flatMap((cat) => cat.rows);

    const siteBuilderRow = allRows.find((row) => row.id === 'site_builder');
    expect(siteBuilderRow?.addonAvailable).toBe(true);
    expect(siteBuilderRow?.values).toEqual([
      { kind: 'excluded' },
      { kind: 'excluded' },
      { kind: 'included' },
    ]);

    const androidRow = allRows.find((row) => row.id === 'mobile_android_app');
    expect(androidRow?.values).toEqual([
      { kind: 'excluded' },
      { kind: 'included' },
      { kind: 'included' },
    ]);
  });

  it('resolves submodule inheritance, AI knowledge limited state, and quotas accurately', () => {
    expect(resolvePlanModuleEnabled(samplePlans[0], 'sales_return_invoices')).toBe(true);
    expect(resolvePlanModuleEnabled(samplePlans[1], 'operational_account_turnovers')).toBe(true);
    expect(resolvePlanModuleEnabled(samplePlans[1], 'instagram_conversations')).toBe(true);
    expect(resolvePlanModuleEnabled(samplePlans[2], 'content_calendar_ideas')).toBe(true);
    expect(resolvePlanFeatureEnabled(samplePlans[2], 'ai_agent:customer_response')).toBe(true);
    expect(resolvePlanFeatureEnabled(samplePlans[2], 'ai_agent:hr_manager')).toBe(false);

    const categories = buildPublicPlanComparisonCategories(samplePlans);
    const allRows = categories.flatMap((cat) => cat.rows);

    const aiKnowledge = allRows.find((row) => row.id === 'ai_knowledge');
    expect(aiKnowledge?.values).toEqual([
      { kind: 'text', label: 'محدود', tone: 'limited' },
      { kind: 'included' },
      { kind: 'included' },
    ]);

    const workflows = allRows.find((row) => row.id === 'quota:active_workflows');
    expect(workflows?.values).toEqual([
      { kind: 'text', label: '۵۰ عدد', tone: 'accent' },
      { kind: 'text', label: '۱۵۰ عدد', tone: 'accent' },
      { kind: 'text', label: '۵۰۰ عدد', tone: 'accent' },
    ]);

    const igAccounts = allRows.find((row) => row.id === 'quota:instagram_accounts');
    expect(igAccounts?.values).toEqual([
      { kind: 'excluded' },
      { kind: 'text', label: '۱ پیج', tone: 'accent' },
      { kind: 'text', label: '۱ پیج', tone: 'accent' },
    ]);
  });
});
