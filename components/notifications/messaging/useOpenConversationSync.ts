import { useEffect, useLayoutEffect, useRef } from 'react';
import { inboxMessageBus, matchesOpenInbox } from '../../../utils/communicationRealtimeBus';
import { nativeAlerts } from '../../../utils/nativeAlertActions';

type Options = {
  org?: string | null;
  viewer?: string | null;
  conversation: string;
  intervalMs?: number;
  refresh: () => Promise<unknown>;
};

// Realtime is primary. Push (native FCM or Web Push SW message) only invalidates
// the active timeline. Never render a push payload directly or refresh a different
// membership's conversation.
export function useOpenConversationSync({ org, viewer, conversation, intervalMs = 12000, refresh }: Options) {
  const latest = useRef(refresh);
  const lastActive = useRef('');
  useLayoutEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!org || !viewer || !conversation) return;
    let disposed = false;
    let timer: number | undefined;
    let again = false;
    const invalidate = () => {
      if (disposed || document.hidden || !navigator.onLine) return;
      if (timer !== undefined) { again = true; return; }
      void latest.current().catch(() => undefined);
      timer = window.setTimeout(() => {
        timer = undefined;
        if (again && !disposed) { again = false; invalidate(); }
      }, 250);
    };
    const unsubscribe = inboxMessageBus.subscribe(row => {
      if (row.org_id === org && matchesOpenInbox(row, conversation)) invalidate();
    });
    const onVisibilityChange = () => {
      if (!document.hidden) invalidate();
    };
    const onSwMessage = (event: MessageEvent) => {
      const data = event?.data;
      if (data && (data.type === 'PUSH_RECEIVED' || data.type === 'notification_received' || data.taze === '1')) {
        invalidate();
      }
    };
    const listener = nativeAlerts()?.addListener?.('messageReceived', (event: { org: string; viewer: string }) => {
      if (event?.org === org && event.viewer === viewer) invalidate();
    });
    window.addEventListener('focus', invalidate);
    window.addEventListener('online', invalidate);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    sw?.addEventListener?.('message', onSwMessage);
    // Recover missed socket changes while visible, including on older APKs or flaky mobile networks.
    const interval = window.setInterval(invalidate, Math.max(5000, intervalMs));
    // Avoid duplicating the initial timeline request. Only resume a suspended chat.
    const scope = [org, viewer, conversation].join(':');
    if (lastActive.current === scope) invalidate();
    lastActive.current = scope;
    return () => {
      disposed = true;
      unsubscribe();
      window.clearInterval(interval);
      window.clearTimeout(timer);
      window.removeEventListener('focus', invalidate);
      window.removeEventListener('online', invalidate);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sw?.removeEventListener?.('message', onSwMessage);
      void Promise.resolve(listener).then(handle => handle?.remove?.()).catch(() => undefined);
    };
  }, [org, viewer, conversation, intervalMs]);
}
