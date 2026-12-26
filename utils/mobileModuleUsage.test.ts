import { describe, expect, it } from 'vitest';
import {
  normalizeTrackedRouteKey,
  rankFrequentMobileRoutes,
  readMobileModuleUsage,
  recordMobileModuleVisit,
} from './mobileModuleUsage';

const createMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
};

describe('mobileModuleUsage', () => {
  it('normalizes detail/edit routes back to their base module route', () => {
    expect(normalizeTrackedRouteKey('/invoices/123/edit?tab=items')).toBe('/invoices');
    expect(normalizeTrackedRouteKey('/customers/abc')).toBe('/customers');
    expect(normalizeTrackedRouteKey('/accounting/account-review')).toBe('/accounting/account-review');
    expect(normalizeTrackedRouteKey('/ai/agents')).toBe('/ai/agents');
  });

  it('tracks visits isolated per org and user and ranks most-used first', () => {
    const storage = createMemoryStorage();
    const now = 1_750_000_000_000;

    recordMobileModuleVisit('org-1', 'user-1', '/invoices/42', now - 10_000, storage);
    recordMobileModuleVisit('org-1', 'user-1', '/invoices', now - 5_000, storage);
    recordMobileModuleVisit('org-1', 'user-1', '/tasks/9', now - 1_000, storage);
    recordMobileModuleVisit('org-2', 'user-1', '/customers', now, storage);

    const org1Usage = readMobileModuleUsage('org-1', 'user-1', storage);
    const org2Usage = readMobileModuleUsage('org-2', 'user-1', storage);

    expect(org1Usage['/invoices']?.count).toBe(2);
    expect(org1Usage['/customers']).toBeUndefined();
    expect(org2Usage['/customers']?.count).toBe(1);

    const ranked = rankFrequentMobileRoutes(
      org1Usage,
      ['/customers', '/invoices', '/tasks', '/projects'],
      ['/customers', '/projects'],
      4,
      now,
    );
    expect(ranked).toEqual(['/invoices', '/tasks', '/customers', '/projects']);
  });

  it('ignores unpermitted routes even if previously stored', () => {
    const ranked = rankFrequentMobileRoutes(
      { '/secret_mod': { count: 99, lastVisitedAt: 1000 }, '/tasks': { count: 2, lastVisitedAt: 1000 } },
      ['/customers', '/tasks'],
      ['/customers'],
      4,
      1000,
    );
    expect(ranked).toEqual(['/tasks', '/customers']);
  });
});
