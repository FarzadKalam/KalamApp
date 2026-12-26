export type MobileModuleUsageEntry = {
  count: number;
  lastVisitedAt: number;
};

export type MobileModuleUsageMap = Record<string, MobileModuleUsageEntry>;

const STORAGE_PREFIX = 'tazesystem-mobile-usage-v1';
const MAX_TRACKED_KEYS = 80;
const IGNORED_TRACK_KEYS = new Set(['/', '/dashboard', '/apps', '/login', '/share-target', '/search']);

const buildStorageKey = (orgId?: string | null, userId?: string | null) => {
  const safeOrg = String(orgId || '').trim();
  const safeUser = String(userId || '').trim();
  if (!safeOrg || !safeUser) return '';
  return `${STORAGE_PREFIX}:${safeOrg}:${safeUser}`;
};

export const normalizeTrackedRouteKey = (pathname?: string | null): string => {
  const raw = String(pathname || '').trim();
  if (!raw || !raw.startsWith('/')) return '';
  const withoutQuery = raw.split('?')[0].split('#')[0];
  const segments = withoutQuery.split('/').filter(Boolean);
  if (!segments.length) return '/';
  if (segments[0] === 'taze-system' && segments[1]) {
    return `/${segments[0]}/${segments[1]}`;
  }
  if (segments[0] === 'accounting' && segments[1]) {
    return `/${segments[0]}/${segments[1]}`;
  }
  if (segments[0] === 'ai' && segments[1] === 'agents') {
    return '/ai/agents';
  }
  return `/${segments[0]}`;
};

export const readMobileModuleUsage = (
  orgId?: string | null,
  userId?: string | null,
  storage?: Pick<Storage, 'getItem'> | null,
): MobileModuleUsageMap => {
  const key = buildStorageKey(orgId, userId);
  if (!key) return {};
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return {};
  try {
    const raw = target.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const normalized: MobileModuleUsageMap = {};
    for (const [routeKey, entry] of Object.entries(parsed as Record<string, any>)) {
      const count = Number(entry?.count);
      const lastVisitedAt = Number(entry?.lastVisitedAt);
      if (routeKey.startsWith('/') && Number.isFinite(count) && count > 0) {
        normalized[routeKey] = {
          count: Math.floor(count),
          lastVisitedAt: Number.isFinite(lastVisitedAt) ? lastVisitedAt : 0,
        };
      }
    }
    return normalized;
  } catch {
    return {};
  }
};

export const recordMobileModuleVisit = (
  orgId?: string | null,
  userId?: string | null,
  pathname?: string | null,
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): MobileModuleUsageMap => {
  const storageKey = buildStorageKey(orgId, userId);
  const routeKey = normalizeTrackedRouteKey(pathname);
  if (!storageKey || !routeKey || IGNORED_TRACK_KEYS.has(routeKey)) {
    return readMobileModuleUsage(orgId, userId, storage);
  }
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return {};

  const current = readMobileModuleUsage(orgId, userId, target);
  const prev = current[routeKey];
  current[routeKey] = {
    count: (prev?.count || 0) + 1,
    lastVisitedAt: nowMs,
  };

  const entries = Object.entries(current);
  if (entries.length > MAX_TRACKED_KEYS) {
    entries.sort((a, b) => (b[1].count - a[1].count) || (b[1].lastVisitedAt - a[1].lastVisitedAt));
    const trimmed = Object.fromEntries(entries.slice(0, MAX_TRACKED_KEYS));
    try {
      target.setItem(storageKey, JSON.stringify(trimmed));
    } catch {
      // ignore quota errors
    }
    return trimmed;
  }

  try {
    target.setItem(storageKey, JSON.stringify(current));
  } catch {
    // ignore quota errors
  }
  return current;
};

const computeUsageScore = (entry: MobileModuleUsageEntry, nowMs: number) => {
  const ageDays = Math.max(0, (nowMs - (entry.lastVisitedAt || 0)) / 86_400_000);
  const recencyBoost = 1 / (1 + ageDays / 14);
  return entry.count * (0.65 + 0.35 * recencyBoost);
};

export const rankFrequentMobileRoutes = (
  usage: MobileModuleUsageMap,
  availableKeys: string[],
  fallbackKeys: string[] = [],
  limit = 8,
  nowMs: number = Date.now(),
): string[] => {
  const availableSet = new Set(availableKeys.filter((k) => k && !IGNORED_TRACK_KEYS.has(k)));
  const rankedUsed = Object.entries(usage)
    .filter(([key]) => availableSet.has(key))
    .sort((a, b) => {
      const scoreDiff = computeUsageScore(b[1], nowMs) - computeUsageScore(a[1], nowMs);
      if (Math.abs(scoreDiff) > 0.0001) return scoreDiff;
      return b[1].lastVisitedAt - a[1].lastVisitedAt;
    })
    .map(([key]) => key);

  const result: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (key: string) => {
    if (!availableSet.has(key) || seen.has(key) || result.length >= limit) return;
    seen.add(key);
    result.push(key);
  };

  rankedUsed.forEach(pushUnique);
  fallbackKeys.forEach(pushUnique);
  availableKeys.forEach(pushUnique);

  return result;
};
