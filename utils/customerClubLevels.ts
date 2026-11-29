import type { SupabaseClient } from '@supabase/supabase-js';

export type CustomerClubLevel = {
  key: string;
  label: string;
  color: string;
  min_purchase_count: number;
  min_total_spend: number;
  min_acquaintance_days: number;
  inactivity_days: number | null;
  manual?: boolean;
};

export type CustomerClubLevelSettings = {
  enabled: boolean;
  eligible_statuses: string[];
  levels: CustomerClubLevel[];
  revision?: string;
};

export const CUSTOMER_CLUB_LEVELS_PATH = '/customer-club?tab=leveling';

export const customerClubLevelOptions = (settings: CustomerClubLevelSettings) =>
  settings.levels.map(({ key, label, color }) => ({ value: key, label, color }));
export async function loadCustomerClubLevelSettings(supabase: SupabaseClient): Promise<CustomerClubLevelSettings | null> {
  const { data, error } = await supabase.rpc('get_customer_club_level_settings');
  if (error) throw error;
  return data as CustomerClubLevelSettings | null;
}
