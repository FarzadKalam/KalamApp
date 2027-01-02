import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { inboxMessageBus } from '../../../utils/communicationRealtimeBus';
import { useOpenConversationSync } from './useOpenConversationSync';

it('updates an open conversation immediately, coalesces bursts and detaches after navigation', () => {
  vi.useFakeTimers();
  const refresh = vi.fn(async () => undefined);
  const { unmount } = renderHook(() => useOpenConversationSync({
    org: 'org', viewer: 'user', conversation: 'bot:g', refresh,
  }));
  const row = { org_id: 'org', source_type: 'counterparty_bot_message', payload: { bot_group_id:'g' } };
  try {
    act(() => {
      inboxMessageBus.emit({...row,org_id:'other'});
      inboxMessageBus.emit({...row,payload:{bot_group_id:'other'}});
    });
    expect(refresh).not.toHaveBeenCalled();
    act(() => inboxMessageBus.emit(row));
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => {
      inboxMessageBus.emit(row);
      inboxMessageBus.emit(row);
      vi.advanceTimersByTime(250);
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    unmount();
    act(() => inboxMessageBus.emit(row));
    expect(refresh).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
