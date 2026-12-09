import type { SupabaseClient } from '@supabase/supabase-js';

export type CustomerClubLevel = {
  key: string;
  label: string;
  color: string;
  min_purchase_count: number;
  min_total_spend: number;
  min_acquaintance_days: number | null;
  min_cooperation_days?: number | null;
  inactivity_days: number | null;
  manual?: boolean;
  manual_assign_allowed?: boolean;
  icon?: string;
};

export type CustomerClubLevelSettings = {
  enabled: boolean;
  eligible_statuses: string[];
  levels: CustomerClubLevel[];
  revision?: string;
};

export const CUSTOMER_CLUB_LEVELS_PATH = '/customer-club?tab=leveling';

export type CustomerClubLevelOption = {
  value: string;
  label: string;
  color: string;
  icon?: string;
  manual_assign_allowed?: boolean;
};

export const customerClubLevelOptions = (settings: CustomerClubLevelSettings): CustomerClubLevelOption[] =>
  settings.levels.map(({ key, label, color, icon, manual_assign_allowed }) => ({
    value: key, label, color, icon, manual_assign_allowed: key === 'normal' || manual_assign_allowed === true,
  }));
export async function loadCustomerClubLevelSettings(supabase: SupabaseClient): Promise<CustomerClubLevelSettings | null> {
  const { data, error } = await supabase.rpc('get_customer_club_level_settings');
  if (error) throw error;
  return data as CustomerClubLevelSettings | null;
}
