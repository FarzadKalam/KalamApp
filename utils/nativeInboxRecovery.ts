import { cursorCovers } from './inboxReadState';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, any>;
const MAX_GAP = 30 * 60_000;

export function pendingInboxItems(items: Row[], states: Row[], now: number, cursors: Row[] = []) {
  return items.filter(item => {
    if (!item.id || item.action === 'delete' || item.source_type === 'note_like') return false;
    if (cursors.some(cursor => cursorCovers(item, cursor))) return false;
    const state = states.find(s => s.source_type === item.source_type && s.source_id === item.source_id);
    const created = Date.parse(item.created_at);
    return Number.isFinite(created) && created >= now - MAX_GAP
      && !(Date.parse(state?.read_at) >= created || Date.parse(state?.dismissed_at) >= created
        || Date.parse(state?.snoozed_until) > now);
  }).reverse();
}

export function startInboxRecovery(
  client: SupabaseClient, org: string, user: string, deliver: (item: Row) => Promise<void>,
) {
  const key = 'native-inbox-v1:' + org + ':' + user;
  let cursor = Date.now();
  try {
    const previous = Number(localStorage.getItem(key));
    if (previous > 0 && previous < cursor) cursor = previous;
    else localStorage.setItem(key, String(cursor));
  } catch { /* Use an in-memory cursor when storage is unavailable. */ }
  let stopped = false;
  let running = false;
  let connected = false;
  let retry = false;
  async function recover() {
    if (stopped || navigator.onLine === false) return;
    if (running) { retry = true; return; }
    const now = Date.now();
    running = true;
    try {
      const since = new Date(Math.max(cursor - 5000, now - MAX_GAP)).toISOString();
      const items = await client.from('notification_inbox_items').select('*')
        .eq('org_id', org).gte('last_event_at', since).gte('created_at', since)
        .order('last_event_at', { ascending: false }).limit(25);
      if (stopped || items.error || !items.data) return;
      if (items.data.length) {
        const states = await client.from('notification_read_states')
          .select('source_type,source_id,read_at,dismissed_at,snoozed_until')
          .eq('org_id', org).eq('user_id', user).in('source_id', items.data.map(row => row.source_id));
        if (stopped || states.error || !states.data) return;
        const keys = [...new Set(items.data.map(item => item.conversation_key || item.payload?.conversation_key).filter(Boolean))];
        const cursors = keys.length ? await client.from('communication_read_cursors')
          .select('channel,conversation_key,read_through_at,read_through_id')
          .eq('org_id',org).eq('user_id',user).in('conversation_key',keys) : { data: [], error: null };
        if (stopped || cursors.error || !cursors.data) return;
        for (const item of pendingInboxItems(items.data, states.data, now, cursors.data)) {
          if (stopped) return;
          await deliver(item);
        }
      }
      if (stopped) return;
      cursor = now;
      localStorage.setItem(key, String(cursor));
    } finally {
      running = false;
      if (retry && !stopped) { retry = false; refresh(); }
    }
  }
  const refresh = () => { void recover().catch(() => undefined); };
  const visible = () => { if (document.visibilityState === 'visible') refresh(); };
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', visible);
  // A socket may be disconnected even when Android still reports network access.
  const poll = window.setInterval(() => { if (!connected) refresh(); }, 60_000);
  refresh();
  return {
    connection(active: boolean) {
      connected = active;
      if (active) refresh();
    },
    stop() {
      stopped = true;
      window.clearInterval(poll);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    },
  };
}
