import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { fetchSessionBootstrap } from '../utils/sessionCache';

export type PermissionAvailability = { modules: Record<string, boolean>; features: Record<string, boolean> };

export const fetchPermissionAvailability = async (): Promise<PermissionAvailability> => {
  const { data, error } = await supabase.rpc('current_org_permission_availability');
  if (error) throw error;
  if (!data?.modules || !data?.features) throw new Error('دسترسی ماژول‌های سازمان دریافت نشد.');
  return data as PermissionAvailability;
};

export const usePermissionAvailability = (orgId?: string | null) => {
  const [result, setResult] = useState<{ org: string; value: PermissionAvailability } | null>(null);
  const [failedOrg, setFailedOrg] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const session = await fetchSessionBootstrap(supabase);
      const org = session.orgId;
      if (!org || (orgId && orgId !== org)) return;
      const data = await fetchPermissionAvailability().catch(() => null);
      if (!active) return;
      if (!data) { setFailedOrg(org); return; }
      setFailedOrg(null);
      setResult({ org, value: data });
    };
    void load().catch(() => { if (active) setFailedOrg(orgId || 'current'); });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load().catch(() => { if (active) setFailedOrg(orgId || 'current'); });
    }, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orgId]);
  return {
    availability: result && (!orgId || result.org === orgId) ? result.value : null,
    error: failedOrg !== null && (!orgId || failedOrg === orgId),
  };
};
