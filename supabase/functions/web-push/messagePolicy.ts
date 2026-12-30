type Item = {
  section?: string; category?: string; source_type?: string; source_id?: string;
  conversation_key?: string | null; author_id?: string | null; direction?: string;
  payload?: Record<string, any> | null;
};

// History and read cursors are independent from alert delivery.
export function shouldAlert(item: Item, viewerId: string) {
  const p = item.payload || {};
  const section = String(item.section || '');
  const direction = String(p.direction || item.direction || '').toLowerCase();
  if (section === 'notes') {
    if (item.source_type === 'note_like') return p.liker_user_id !== viewerId;
    if ((item.author_id || p.author_id) === viewerId) return false;
    if (item.conversation_key === 'mine') return false;
  }
  if (/^(bot(_.*)?|sms(_messages)?|whatsapp|instagram(_messages)?|email(_messages)?|voip_calls|notes)$/.test(section)) {
    if (['outbound','outgoing','sent'].includes(direction) || p.is_echo === true || p.from_me === true) return false;
    if (section.startsWith('bot') && (p.is_own_bot === true || p.sender_is_self === true)) return false;
  }
  return true;
}

export function notificationThread(item: Item, org: string, viewer: string) {
  const p = item.payload || {};
  const key = p.chat_group_id || p.direct_thread_id || p.bot_group_id || item.conversation_key || p.conversation_key
    || (item.section === 'notes' && (item.author_id || p.author_id)) || p.sender_number || item.source_id;
  return [org,viewer,item.section,key].join(':');
}

export function supportsBackgroundReply(item: Item): boolean {
  const key = String(item.conversation_key || item.payload?.conversation_key || '');
  return item.section === 'notes' && item.source_type === 'note' && /^(direct|group):/.test(key);
}

export function notificationActions(
  item: Item,
  options?: { hasLink?: boolean; alertsVersion?: number },
) {
  const key = String(item.conversation_key || item.payload?.conversation_key || '');
  const hasLink = options?.hasLink === true && (options?.alertsVersion ?? 2) >= 2;

  if (item.section === 'notes' && item.source_type === 'note' && /^(direct|group):/.test(key)) {
    return hasLink ? 'reply,read,link' : 'reply,read,like';
  }
  if (['bot_messages','bot_group_messages','bot_direct_messages'].includes(item.section || '')) {
    return hasLink ? 'reply,read,link' : 'reply,read';
  }
  if (item.section === 'notes') {
    return hasLink ? 'read,link' : 'read';
  }
  return hasLink ? 'link' : '';
}
