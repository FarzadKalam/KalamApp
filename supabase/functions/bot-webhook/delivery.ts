type Provider = 'telegram' | 'bale' | 'rubika';

export function replyDestination(provider: Provider, chat: string, sender: string, kind?: string | null) {
  // Unknown chat kinds must never redirect a private staff reply into a group.
  if (kind === 'private' || (provider === 'rubika' && /^u0/i.test(chat))) return chat.trim();
  return sender.trim();
}

export async function checkedDelivery(provider: Provider, send: () => Promise<any>) {
  for (let attempt = 0; ; attempt++) {
    const ack = await send();
    if (provider !== 'rubika') {
      if (ack?.ok !== false && (ack?.ok === true || ack?.result?.message_id || ack?.message_id)) return ack;
      throw new Error('bot_delivery_unconfirmed');
    }
    const statuses = [ack?.status, ack?.data?.status]
      .map(value => String(value || '').trim().toUpperCase()).filter(Boolean);
    const failed = statuses.find(value => value !== 'OK');
    if (failed === 'SERVER_ERROR' && attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)));
      continue;
    }
    if (failed || ack?.ok === false || (!statuses.length && !ack?.data?.message_id && !ack?.message_id)) {
      throw new Error('bot_delivery_unconfirmed');
    }
    return ack;
  }
}
