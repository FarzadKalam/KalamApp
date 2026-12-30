import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { phoneMode, usePhoneBackground } from './AndroidPhoneBackground';

const plugin = vi.hoisted(() => ({ phoneService: vi.fn(async (_input: Record<string, any>) => undefined) }));
vi.mock('../../utils/nativeAlertActions', () => ({ nativeAlerts: () => plugin }));
vi.mock('../../utils/nativeNotifications', () => ({ enableNativeNotifications: async () => 'granted' }));
vi.mock('../../utils/appFeedback', () => ({ appFeedback: { error: vi.fn(), warning: vi.fn() } }));

afterEach(() => { localStorage.clear(); vi.clearAllMocks(); });

it('never uses standby to request microphone or to keep a disconnected phone running', () => {
  expect(phoneMode(false, true, true, true)).toBe('off');
  expect(phoneMode(true, true, false, false)).toBe('off');
  expect(phoneMode(true, true, true, false)).toBe('standby');
  expect(phoneMode(true, false, true, false)).toBe('off');
  expect(phoneMode(true, false, true, true)).toBe('audio');
});

it('follows registration and call state, stops at logout and isolates the next account', () => {
  localStorage.setItem('taze:phone-standby:org:a', '1');
  const hook = renderHook(({ connected, call }) => usePhoneBackground('org:a', connected, call), {
    initialProps: { connected: true, call: false },
  });
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'standby' });
  hook.rerender({ connected: true, call: true });
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'audio' });
  hook.rerender({ connected: false, call: false });
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'off' });
  hook.rerender({ connected: true, call: false });
  act(() => hook.unmount());
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'off' });
  const other = renderHook(() => usePhoneBackground('org:b', true, false));
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'off' });
  other.unmount();
});

it('forwards CallStyle metadata and turns off standby when native notification stops it', () => {
  localStorage.setItem('taze:phone-standby:org:c', '1');
  const hook = renderHook(
    ({ connected, call, meta }) => usePhoneBackground('org:c', connected, call, meta),
    {
      initialProps: {
        connected: true,
        call: false,
        meta: { caller: '', startedAtMs: null as number | null, extension: '104' },
      },
    },
  );
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'standby', extension: '104' });

  hook.rerender({
    connected: true,
    call: true,
    meta: { caller: 'مشتری تست', startedAtMs: 1700000000000, extension: '104' },
  });
  expect(plugin.phoneService).toHaveBeenLastCalledWith({
    mode: 'audio',
    caller: 'مشتری تست',
    startedAtMs: 1700000000000,
  });

  hook.rerender({
    connected: true,
    call: false,
    meta: { caller: '', startedAtMs: null, extension: '104' },
  });
  act(() => {
    window.dispatchEvent(new CustomEvent('taze:native-stop-standby'));
  });
  expect(localStorage.getItem('taze:phone-standby:org:c')).toBe('0');
  expect(plugin.phoneService).toHaveBeenLastCalledWith({ mode: 'off' });
  hook.unmount();
});
