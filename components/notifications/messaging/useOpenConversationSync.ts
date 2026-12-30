import { useEffect, useLayoutEffect, useRef } from 'react';
import { nativeAlerts } from '../../../utils/nativeAlertActions';

type Options = {
  org?: string | null;
  viewer?: string | null;
  conversation: string;
  refresh: () => Promise<unknown>;
};

// Realtime is primary. Push only invalidates the active timeline. Never render a
// push payload directly or refresh a different membership's conversation.
export function useOpenConversationSync({ org, viewer, conversation, refresh }: Options) {
  const latest = useRef(refresh);
  const lastActive = useRef('');
  useLayoutEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!org || !viewer || !conversation) return;
    let disposed = false;
    let timer: number;
    const invalidate = () => {
      if (disposed || document.hidden || !navigator.onLine) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!disposed && !document.hidden) void latest.current().catch(() => undefined);
      }, 120);
    };
    const listener = nativeAlerts()?.addListener?.('messageReceived', (event: { org: string; viewer: string }) => {
      if (event?.org === org && event.viewer === viewer) invalidate();
    });
    window.addEventListener('focus', invalidate);
    window.addEventListener('online', invalidate);
    // Recover missed socket changes while visible, including on older APKs.
    const interval = window.setInterval(invalidate, 30000);
    // Avoid duplicating the initial timeline request. Only resume a suspended chat.
    const scope = [org, viewer, conversation].join(':');
    if (lastActive.current === scope) invalidate();
    lastActive.current = scope;
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.clearTimeout(timer);
      window.removeEventListener('focus', invalidate);
      window.removeEventListener('online', invalidate);
      void Promise.resolve(listener).then(handle => handle?.remove?.()).catch(() => undefined);
    };
  }, [org, viewer, conversation]);
}
