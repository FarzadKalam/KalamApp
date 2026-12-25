import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { fetchSessionBootstrap, getCachedSessionBootstrap } from '../utils/sessionCache';

export type PermissionAvailability = { modules: Record<string, boolean>; features: Record<string, boolean> };

const PERMISSION_AVAILABILITY_TTL_MS = 2 * 60_000;

let cachedAvailability: { key: string; value: PermissionAvailability; expiresAt: number } | null = null;
let inFlightAvailability: { key: string; promise: Promise<PermissionAvailability> } | null = null;

const resolveAvailabilityCacheKey = (orgId?: string | null): string => {
  const snapshot = getCachedSessionBootstrap();
  const resolvedOrgId = String(orgId || snapshot?.orgId || '').trim();
  const resolvedUserId = String(snapshot?.user?.id || '').trim();
  if (!resolvedOrgId || !resolvedUserId) return '';
  return `${resolvedOrgId}:${resolvedUserId}`;
};

export const clearPermissionAvailabilityCache = () => {
  cachedAvailability = null;
  inFlightAvailability = null;
};

export const fetchPermissionAvailability = async (
  options?: { force?: boolean; orgId?: string | null },
): Promise<PermissionAvailability> => {
  const cacheKey = resolveAvailabilityCacheKey(options?.orgId);
  const now = Date.now();
  if (!options?.force && cacheKey && cachedAvailability && cachedAvailability.key === cacheKey && cachedAvailability.expiresAt > now) {
    return cachedAvailability.value;
  }
  if (!options?.force && cacheKey && inFlightAvailability && inFlightAvailability.key === cacheKey) {
    return inFlightAvailability.promise;
  }

  const request = (async () => {
    const { data, error } = await supabase.rpc('current_org_permission_availability');
    if (error) throw error;
    if (!data?.modules || !data?.features) throw new Error('دسترسی ماژول‌های سازمان دریافت نشد.');
    const value = data as PermissionAvailability;
    if (cacheKey) {
      cachedAvailability = {
        key: cacheKey,
        value,
        expiresAt: Date.now() + PERMISSION_AVAILABILITY_TTL_MS,
      };
    }
    return value;
  })();

  if (cacheKey) {
    inFlightAvailability = { key: cacheKey, promise: request };
  }
  try {
    return await request;
  } finally {
    if (cacheKey && inFlightAvailability?.promise === request) {
      inFlightAvailability = null;
    }
  }
};

export const usePermissionAvailability = (orgId?: string | null) => {
  const [result, setResult] = useState<{ org: string; value: PermissionAvailability } | null>(null);
  const [failedOrg, setFailedOrg] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = async (force = false) => {
      const session = await fetchSessionBootstrap(supabase);
      const org = session.orgId;
      if (!org || (orgId && orgId !== org)) return;
      const data = await fetchPermissionAvailability({ force, orgId: org }).catch(() => null);
      if (!active) return;
      if (!data) { setFailedOrg(org); return; }
      setFailedOrg(null);
      setResult({ org, value: data });
    };
    void load(false).catch(() => { if (active) setFailedOrg(orgId || 'current'); });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true).catch(() => { if (active) setFailedOrg(orgId || 'current'); });
    }, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orgId]);
  return {
    availability: result && (!orgId || result.org === orgId) ? result.value : null,
    error: failedOrg !== null && (!orgId || failedOrg === orgId),
  };
};
