/** Provider chat.type is authoritative. A person's display name is also a
 * valid chat title and must never turn an explicit private chat into a group. */
export const normalizeBotChatKind = (type: string, chatId: string) => {
  const kind = String(type || '').trim().toLowerCase();
  if (['group','supergroup','channel'].includes(kind)) return kind;
  if (kind === 'user' || String(chatId || '').trim().toLowerCase().startsWith('u0')) return 'private';
  return kind;
};

export const isBotGroupChat = (type: string, chatId: string, title: string) => {
  const kind = normalizeBotChatKind(type, chatId);
  if (kind === 'private') return false;
  if (['group','supergroup','channel'].includes(kind)) return true;
  const id = String(chatId || '').trim().toLowerCase();
  return id.startsWith('g0') || id.startsWith('c0') || id.startsWith('ch') || Boolean(String(title || '').trim());
};
