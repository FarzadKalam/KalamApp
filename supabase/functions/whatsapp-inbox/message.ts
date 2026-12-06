type ObjectRow = Record<string, unknown>;
export const asObject = (value: unknown): ObjectRow =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as ObjectRow : {};
export const asText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const normalizeChat = (value: unknown) => {
  const chat = asText(value).replace(/@s\.whatsapp\.net$/, '@c.us');
  return /^[0-9]{5,30}@(c\.us|lid)$/.test(chat) ? chat : '';
};

export function normalizeWhatsAppMessage(value: unknown, now = Date.now()) {
  const row = asObject(value);
  if (typeof row.fromMe !== 'boolean') return null;
  const chat = normalizeChat(row.fromMe ? row.to : row.from);
  const id = asText(row.id).slice(0, 255);
  if (!chat || !id) return null;
  const content = asText(row.body).slice(0, 65_536);
  const media = asObject(row.media);
  if (!content && row.hasMedia !== true) return null;
  const relative = asText(media.url);
  let mediaPath = '';
  try {
    const parsed = new URL(relative, 'http://waha.internal');
    if (parsed.pathname.startsWith('/api/files/') && !parsed.pathname.includes('..')) mediaPath = parsed.pathname;
  } catch { /* Leave unavailable media without a download reference. */ }
  const mime = asText(media.mimetype).slice(0, 120);
  const kind = row.hasMedia !== true ? 'text'
    : mime.startsWith('image/') ? 'image'
    : mime.startsWith('video/') ? 'video'
    : mime.startsWith('audio/') ? 'audio' : 'file';
  const timestamp = Number(row.timestamp) * 1000;
  return {
    chat, id, content, kind, direction: row.fromMe ? 'outbound' : 'inbound',
    name: row.fromMe ? '' : asText(asObject(row._data).pushName).slice(0, 160),
    at: new Date(Number.isFinite(timestamp) && timestamp > 0 && timestamp <= now + 60_000 ? timestamp : now).toISOString(),
    mediaPath, mime, filename: asText(media.filename).slice(0, 200),
    replyTo: asText(asObject(row.replyTo).id).slice(0, 255),
  };
}

export async function verifyWebhook(raw: Uint8Array, signature: string, secret: string) {
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['verify']);
  const bytes = Uint8Array.from(signature.match(/.{2}/g) ?? [], (entry) => Number.parseInt(entry, 16));
  return crypto.subtle.verify('HMAC', key, bytes, Uint8Array.from(raw));
}
