import type { PermissionAvailability } from '../hooks/usePermissionAvailability';
import { AI_AGENT_CATALOG, getAiAgentPlanFeatureKey } from './aiAgentCatalog';

const BOT_CHANNEL_FEATURES = ['telegram_bot', 'bale_bot', 'rubika_bot'];

// Resource/plan bindings stay separate from role grants. An enabled feature
// never grants a permission by itself.
const FEATURE_BINDINGS: Record<string, string[]> = {
  __goals: ['goals'], __reports: ['advanced_reports'],
  __customer_club: ['customer_club'],
  __customer_portal_tickets: ['customer_portal'],
  __site_builder: ['site_builder'],
  __communications: [
    'internal_chat',
    'internal_realtime_notifications',
    'organization_email',
    'telegram_bot',
    'bale_bot',
    'rubika_bot',
    'voip_webphone',
    'whatsapp_inbox',
    'instagram_inbox',
    'campaign_sms',
    'campaign_email',
  ],
  __ai_agents: [...AI_AGENT_CATALOG.map((agent) => getAiAgentPlanFeatureKey(agent.key)), 'ai_staff_bot'],
};

export const isPermissionSectionAvailable = (key: string, availability: PermissionAvailability | null) => {
  if (!availability) return false;
  if (key === '__accounting') return ['chart_of_accounts','journal_entries','cash_bank_operations','bank_accounts'].some((module) => availability.modules[module] === true);
  if (key === '__communications') {
    const hasModule = ['sms_delivery_reports', 'voip_call_reports', 'counterparty_bot_groups', 'instagram_conversations', 'email_delivery_reports']
      .some((module) => availability.modules[module] === true);
    if (hasModule) return true;
  }
  const features = FEATURE_BINDINGS[key];
  return !features || features.some((feature) => availability.features[feature] === true);
};

export const isPermissionFieldAvailable = (section: string, field: string, availability: PermissionAvailability | null) => {
  if (!availability) return false;
  const moduleBindings: Record<string, Record<string, string[]>> = {
    __dashboard_widgets: { my_tasks: ['tasks'], activity_calendar: ['tasks'], our_processes: ['process_runs'] },
    __accounting: {
      batch_posting: ['journal_entries'],
      fiscal_closing: ['journal_entries'],
      journal_entry_lines_view: ['journal_entries'],
      journal_entry_lines_edit: ['journal_entries'],
      journal_entry_lines_delete: ['journal_entries'],
    },
  };
  const modules = moduleBindings[section]?.[field];
  if (modules && !modules.some((module) => availability.modules[module] === true)) return false;
  if (field.startsWith('__goals_') && availability.features.goals !== true) return false;
  if (field === '__action_reservation_settings' && availability.features.reservations !== true) return false;
  if (field === '__action_retail_invoice_settings' && availability.features.retail_sales_invoice !== true) return false;
  const bindings: Record<string, Record<string, string[]>> = {
    __settings_tabs: {
      reservation_settings: ['reservations'], ai_knowledge: ['ai_knowledge'], account: ['saas_account_billing'],
      ai: ['ai_chat','ai_staff_bot', ...AI_AGENT_CATALOG.map((agent) => getAiAgentPlanFeatureKey(agent.key))],
      connection_sms: ['campaign_sms'],
      connection_email: ['organization_email'],
      connection_payment_gateway: ['own_payment_gateway', 'online_invoice_payment'],
      connection_voip: ['voip_webphone'],
      connection_taxpayer_system: ['taxpayer_system'],
      connection_telegram_bot: ['telegram_bot'],
      connection_bale_bot: ['bale_bot'],
      connection_rubika_bot: ['rubika_bot'],
      connection_instagram: ['instagram_inbox'],
      connection_whatsapp: ['whatsapp_inbox'],
      connection_portal: ['customer_portal'],
      connection_api: ['api_access', 'webhooks'],
      connection_woocommerce: ['wordpress_connection'],
    },
    __dashboard_widgets: { reports_slider: ['advanced_reports'], communications: ['internal_chat','organization_email','telegram_bot','bale_bot','rubika_bot'] },
    __communications: {
      use_bot_channels: BOT_CHANNEL_FEATURES, remove_bot_direct: BOT_CHANNEL_FEATURES, block_bot_direct: BOT_CHANNEL_FEATURES,
      use_sms: ['campaign_sms'], use_email: ['organization_email'], send_email: ['organization_email'], use_voip: ['voip_webphone'], manage_groups: ['internal_chat'], send_internal: ['internal_chat'],
    },
  };
  const features = bindings[section]?.[field];
  return !features || features.some((feature) => availability.features[feature] === true);
};
