type Row = Record<string, any>;
const sourceKey = (row: Row) => [row.source_type, row.source_id].join(':');
const conversation = (row: Row) => String(row.conversation_key || row.payload?.conversation_key || '');
const channel = (row: Row) => row.section === 'notes' ? 'internal'
  : String(row.section || '').startsWith('bot') ? 'bot' : '';

export function cursorCovers(item: Row, cursor: Row) {
  if (!conversation(item) || conversation(item) !== cursor.conversation_key || channel(item) !== cursor.channel) return false;
  const difference = Date.parse(cursor.read_through_at) - Date.parse(item.created_at);
  return difference > 0 || (difference === 0 && String(item.source_id) <= String(cursor.read_through_id || ''));
}

// Ignore stale feed responses after a read in the current viewer's session.
export function createInboxReadState() {
  const seen = new Map<string, number>();
  const cursors = new Map<string, Row>();
  function put<T>(map: Map<string,T>, key: string, value: T) {
    map.delete(key);
    map.set(key, value);
    if (map.size > 1000) map.delete(map.keys().next().value!);
  }
  return {
    entry(row: Row) {
      const key = sourceKey(row);
      const time = Date.parse(row.read_at || row.dismissed_at);
      if (Number.isFinite(time)) put(seen, key, time);
      else seen.delete(key);
    },
    cursor(row: Row) {
      const key = row.channel + ':' + row.conversation_key;
      if (row.read_through_at) put(cursors, key, row);
      else cursors.delete(key);
    },
    has(row: Row) {
      const time = seen.get(sourceKey(row));
      const cursor = cursors.get(channel(row) + ':' + conversation(row));
      return (time !== undefined && time >= Date.parse(row.created_at)) || Boolean(cursor && cursorCovers(row, cursor));
    },
  };
}
