import { useSyncExternalStore } from 'react';

// The notification shell must not eagerly load SIP or retain contact data.
let visible = false;
let target: HTMLElement | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const emit = () => listeners.forEach(fn => fn());
export function setCallOverlayVisible(value: boolean) {
  if (value === visible) return;
  visible = value;
  emit();
}
export function setCallOverlayTarget(value: HTMLElement | null) {
  if (value === target) return;
  target = value;
  emit();
}
export const useCallOverlayVisible = () => useSyncExternalStore(subscribe, () => visible, () => false);
export const useCallOverlayTarget = () => useSyncExternalStore(subscribe, () => target, () => null);
