import { describe, expect, it } from 'vitest';
import {
  clearAppRuntimeCache,
  getAppRuntimeCached,
  readAppRuntimeCache,
  updateAppRuntimeCacheByPrefix,
} from './appRuntimeCache';

describe('app runtime cache ordering', () => {
  it('does not let an older request overwrite a newer forced value', async () => {
    clearAppRuntimeCache('runtime-order:');
    let resolveOlder!: (value: string) => void;
    const older = getAppRuntimeCached({
      key: 'runtime-order:record',
      ttlMs: 30_000,
      loader: () => new Promise<string>((resolve) => { resolveOlder = resolve; }),
    });
    const newer = getAppRuntimeCached({
      key: 'runtime-order:record',
      ttlMs: 30_000,
      force: true,
      loader: async () => 'newer',
    });

    await expect(newer).resolves.toBe('newer');
    resolveOlder('older');
    await expect(older).resolves.toBe('older');
    expect(readAppRuntimeCache('runtime-order:record')).toBe('newer');
  });

  it('updates matching cached entries in place by prefix without invalidating unrelated keys', async () => {
    clearAppRuntimeCache('runtime-patch:');
    await getAppRuntimeCached({
      key: 'runtime-patch:projects:p1:org1',
      ttlMs: 30_000,
      loader: async () => ({ stages: [{ id: 's1', status: 'todo' }] }),
    });
    await getAppRuntimeCached({
      key: 'runtime-patch:projects:p2:org1',
      ttlMs: 30_000,
      loader: async () => ({ stages: [{ id: 's2', status: 'todo' }] }),
    });

    updateAppRuntimeCacheByPrefix<{ stages: Array<{ id: string; status: string }> }>(
      'runtime-patch:projects:p1',
      (current) => ({
        ...current,
        stages: current.stages.map((stage) => ({ ...stage, status: 'done' })),
      }),
    );

    expect(readAppRuntimeCache('runtime-patch:projects:p1:org1')).toEqual({
      stages: [{ id: 's1', status: 'done' }],
    });
    expect(readAppRuntimeCache('runtime-patch:projects:p2:org1')).toEqual({
      stages: [{ id: 's2', status: 'todo' }],
    });
  });
});
