import { expect, it, vi } from 'vitest';
import { pendingInboxItems, startInboxRecovery } from './nativeInboxRecovery';

it('filters read, dismissed, snoozed, removed and stale events before chronological replay', () => {
  const now = Date.now();
  const at = (offset: number) => new Date(now + offset).toISOString();
  const items = Array.from({ length: 8 }, (_, id) => ({
    id: String(id), source_type: 'note', source_id: String(id),
    created_at: at(id === 7 ? -3600000 : -1000 - id), action: id === 6 ? 'delete' : 'insert',
  }));
  const states = [
    { ...items[0], read_at: at(0) }, { ...items[1], dismissed_at: at(0) },
    { ...items[2], snoozed_until: at(3000) }, { ...items[3], read_at: at(-5000) },
    { ...items[4], source_type: 'task', read_at: at(0) },
  ];
  expect(pendingInboxItems(items, states, now).map(i => i.id)).toEqual(['5', '4', '3']);
});

it('scopes recovery per viewer and stops polling after connection or disposal', async () => {
  vi.useFakeTimers();
  const item = { id: 'event', source_type: 'note', source_id: 'source', created_at: new Date().toISOString() };
  const deliver = vi.fn().mockResolvedValue(undefined);
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [item] }),
    in: vi.fn().mockResolvedValue({ data: [] }),
  };
  const client = { from: vi.fn(() => query) };
  const runtime = startInboxRecovery(client as any, 'org', 'user', deliver);
  try {
    await vi.advanceTimersByTimeAsync(60000);
    expect(query.eq).toHaveBeenCalledWith('org_id', 'org');
    expect(query.eq).toHaveBeenCalledWith('user_id', 'user');
    expect(query.limit).toHaveBeenCalledTimes(2);
    expect(deliver).toHaveBeenCalledWith(item);
    runtime.connection(true);
    await vi.advanceTimersByTimeAsync(120000);
    expect(query.limit).toHaveBeenCalledTimes(3);
    runtime.stop();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(query.limit).toHaveBeenCalledTimes(3);
  } finally {
    runtime.stop();
    vi.useRealTimers();
    localStorage.removeItem('native-inbox-v1:org:user');
  }
});
