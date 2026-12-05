const FILE_MANAGER_QUERY_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 512;

export type FileManagerCacheScope = {
  orgId?: string | null;
  userId?: string | null;
  roleId?: string | null;
};

type TimedCacheEntry<T> = {
  expiresAt: number;
  value: T;
};

const timedCache = new Map<string, TimedCacheEntry<unknown>>();
let invalidationRevision = 0;

const scopedKey = (key: string, scope: FileManagerCacheScope) => {
  if (!scope.orgId || !scope.userId) return null;
  // Keep the resource prefix first so existing targeted invalidation still works.
  return `${key}\u0000${JSON.stringify([scope.orgId, scope.userId, scope.roleId || ''])}`;
};

export const FILE_MANAGER_CACHE_PREFIXES = {
  accessibleRows: 'file-manager:accessible-rows:',
  moduleFolders: 'file-manager:module-folders',
  recordEntries: 'file-manager:record-entries:',
  recordFolders: 'file-manager:record-folders:',
  recordItems: 'file-manager:record-items:',
  recordTags: 'file-manager:record-tags:',
  scopedFolders: 'file-manager:scoped-folders:',
} as const;

export const getTimedFileManagerCache = <T,>(key: string, scope: FileManagerCacheScope): T | null => {
  const cacheKey = scopedKey(key, scope);
  if (!cacheKey) return null;
  const hit = timedCache.get(cacheKey);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    timedCache.delete(cacheKey);
    return null;
  }
  return hit.value as T;
};

export const setTimedFileManagerCache = <T,>(key: string, value: T, scope: FileManagerCacheScope, ttlMs = FILE_MANAGER_QUERY_TTL_MS) => {
  const cacheKey = scopedKey(key, scope);
  if (!cacheKey) return value;
  const now = Date.now();
  for (const [oldKey, entry] of timedCache) if (entry.expiresAt <= now) timedCache.delete(oldKey);
  if (!timedCache.has(cacheKey) && timedCache.size >= MAX_CACHE_ENTRIES) timedCache.delete(timedCache.keys().next().value!);
  timedCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
  return value;
};

export const getOrSetTimedFileManagerCache = async <T,>(key: string, loader: () => Promise<T>, scope: FileManagerCacheScope, ttlMs = FILE_MANAGER_QUERY_TTL_MS) => {
  const cached = getTimedFileManagerCache<T>(key, scope);
  if (cached !== null) return cached;
  const revision = invalidationRevision;
  const value = await loader();
  return revision === invalidationRevision ? setTimedFileManagerCache(key, value, scope, ttlMs) : value;
};

const invalidateByPrefixes = (prefixes: string[]) => {
  invalidationRevision += 1;
  if (prefixes.length === 0) {
    timedCache.clear();
    return;
  }
  const normalizedPrefixes = prefixes.filter(Boolean);
  for (const key of Array.from(timedCache.keys())) {
    if (normalizedPrefixes.some((prefix) => key.startsWith(prefix))) {
      timedCache.delete(key);
    }
  }
};

export const invalidateFileManagerQueryCache = (keys?: string[]) => {
  invalidateByPrefixes(keys || []);
};

export const invalidateFileManagerFolderCaches = (moduleId?: string | null, recordId?: string | null) => {
  const normalizedModuleId = String(moduleId || '').trim();
  const normalizedRecordId = String(recordId || '').trim();
  const prefixes: string[] = [
    FILE_MANAGER_CACHE_PREFIXES.moduleFolders,
  ];

  if (normalizedModuleId) {
    prefixes.push(
      `${FILE_MANAGER_CACHE_PREFIXES.recordFolders}${normalizedModuleId}`,
      `${FILE_MANAGER_CACHE_PREFIXES.recordItems}${normalizedModuleId}:`,
      `${FILE_MANAGER_CACHE_PREFIXES.recordEntries}${normalizedModuleId}:`,
      `${FILE_MANAGER_CACHE_PREFIXES.recordTags}${normalizedModuleId}:`,
      `${FILE_MANAGER_CACHE_PREFIXES.accessibleRows}${normalizedModuleId}:`,
    );
  }

  if (normalizedModuleId && normalizedRecordId) {
    prefixes.push(`${FILE_MANAGER_CACHE_PREFIXES.scopedFolders}${normalizedModuleId}:${normalizedRecordId}`);
  }

  invalidateByPrefixes(prefixes);
};
