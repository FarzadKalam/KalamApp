// ---------------------------------------------------------------------------
// In-app pub/sub for realtime communication rows.
//
// Supabase realtime INSERT events already carry the full inserted row, but the
// subscription lives in NotificationRuntimeProvider (or the legacy
// useNotificationRealtimeSync hook) while the open-conversation state lives in
// NotificationsPopover. This bus hands the row over directly so the open chat
// can append the message instantly instead of waiting for a full RPC refetch.
// ---------------------------------------------------------------------------

type RealtimeRow = Record<string, any>;
type Listener = (row: RealtimeRow) => void;

const createTopic = () => {
  const listeners = new Set<Listener>();
  return {
    emit(row: RealtimeRow) {
      if (!row || typeof row !== 'object') return;
      listeners.forEach((listener) => {
        try {
          listener(row);
        } catch (error) {
          console.warn('communicationRealtimeBus listener failed', error);
        }
      });
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** Fired with the inserted `notes` row from any realtime subscription. */
export const noteInsertBus = createTopic();

// Inbox events can arrive before the source table or instead of it on a filtered publication.
export const inboxMessageBus = createTopic();
export function matchesOpenInbox(row: RealtimeRow, conversation: string) {
  if (!conversation || row.action === 'delete') return false;
  const payload = row.payload || {};
  const key = String(row.conversation_key || payload.conversation_key || '');
  if (row.source_type === 'note') return Boolean(key) && (conversation === 'live:internal:' + key || conversation === 'live:agent:' + key);
  if (row.source_type === 'counterparty_bot_message') return Boolean(payload.bot_group_id) && conversation === 'bot:' + payload.bot_group_id || (Boolean(key) && key === conversation);
  if (row.source_type === 'counterparty_bot_direct_message') return Boolean(payload.direct_thread_id) && conversation === 'live:bot_direct:' + payload.direct_thread_id;
  return false;
}

/** Fired with the inserted `counterparty_bot_messages` row from any realtime subscription. */
export const botMessageInsertBus = createTopic();

/** Fired with the inserted SMS log row from any realtime subscription. */
export const smsMessageInsertBus = createTopic();

/** Fired with the inserted VoIP call row from any realtime subscription. */
export const voipCallInsertBus = createTopic();

/** Completed AI messages, including asynchronous UPDATE completion, from the central subscription. */
export const aiMessageUpdateBus = createTopic();
