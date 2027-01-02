export type NativeActionTokenPayload = {
  v: 1;
  o: string;
  u: string;
  i: string;
  a: string;
  e: number;
};

export type ParsedNotificationAttachment = {
  name: string;
  url: string;
  thumbnailUrl?: string | null;
  mimeType?: string | null;
  fileType: 'image' | 'video' | 'voice' | 'audio' | 'file';
  moduleId?: string | null;
  recordId?: string | null;
  sharedContent?: {
    platform?: string;
    type?: string;
    permalink?: string;
    title?: string;
  } | null;
};

export type NotificationLinkTarget = {
  kind: 'record' | 'url';
  route: string;
  url: string;
  label: string;
  badge: string;
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (input: string): Uint8Array | null => {
  try {
    const clean = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (clean.length % 4)) % 4;
    const padded = clean + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
};

const constantTimeEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
};

const deriveHmacKey = async (secretSeed: string): Promise<CryptoKey> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`taze-native-action-v1:${secretSeed}`),
  );
  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
};

export async function signNativeActionToken(
  payload: Omit<NativeActionTokenPayload, 'v' | 'e'>,
  secretSeed: string,
  ttlSeconds = 72 * 3600,
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(ttlSeconds));
  const body: NativeActionTokenPayload = {
    v: 1,
    o: String(payload.o || '').trim(),
    u: String(payload.u || '').trim(),
    i: String(payload.i || '').trim(),
    a: String(payload.a || '').trim(),
    e: exp,
  };
  const encodedBody = toBase64Url(textEncoder.encode(JSON.stringify(body)));
  const key = await deriveHmacKey(secretSeed);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedBody));
  return `${encodedBody}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyNativeActionToken(
  token: string,
  secretSeed: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<NativeActionTokenPayload | null> {
  const raw = String(token || '').trim();
  const seed = String(secretSeed || '').trim();
  if (!raw || !seed) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const sigBytes = fromBase64Url(parts[1]);
  if (!sigBytes) return null;

  try {
    const key = await deriveHmacKey(seed);
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, textEncoder.encode(parts[0])),
    );
    if (!constantTimeEqual(sigBytes, expectedSig)) return null;

    const payloadBytes = fromBase64Url(parts[0]);
    if (!payloadBytes) return null;
    const parsed = JSON.parse(textDecoder.decode(payloadBytes));
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.v !== 1) return null;
    if (typeof parsed.o !== 'string' || !parsed.o.trim()) return null;
    if (typeof parsed.u !== 'string' || !parsed.u.trim()) return null;
    if (typeof parsed.i !== 'string' || !parsed.i.trim()) return null;
    if (typeof parsed.a !== 'string') return null;
    if (typeof parsed.e !== 'number' || !Number.isFinite(parsed.e) || parsed.e <= nowSec) return null;
    return parsed as NativeActionTokenPayload;
  } catch {
    return null;
  }
}

export function parseAlertsCapabilityVersion(appVersion?: string | null): number {
  const match = String(appVersion || '').trim().match(/\+alerts(\d+)$/);
  if (!match) return 0;
  const ver = Number.parseInt(match[1], 10);
  return Number.isFinite(ver) && ver > 0 ? ver : 0;
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|mkv|mov|avi|webm|3gp|m4v)$/i;
const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|oga|aac|m4a|flac|opus|weba)$/i;
const PDF_EXTENSIONS = /\.pdf$/i;

const isObject = (value: unknown): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const normalizeAttachmentFileType = (value: any): ParsedNotificationAttachment['fileType'] => {
  const rawType = String(value?.fileType || value?.file_type || value?.media_type || value?.kind || value?.message_type || value?.type || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  const mimeType = String(value?.mimeType || value?.mime_type || '').trim().toLowerCase();
  const nameCandidates = [
    String(value?.name || '').trim(),
    String(value?.file_name || '').trim(),
    String(value?.fileName || '').trim(),
    String(value?.url || value?.file_url || value?.image_url || value?.photo_url || value?.media_url || '')
      .trim()
      .split('?')[0]
      .split('#')[0]
      .split('/')
      .pop() || '',
  ].filter(Boolean).join(' ').toLowerCase();

  if (['voice', 'voicemessage', 'recordaudio', 'recordedaudio'].includes(rawType)) return 'voice';
  if (['audio', 'music', 'sound'].includes(rawType)) return 'audio';
  if (['image', 'photo', 'picture', 'cameraimage', 'galleryimage'].includes(rawType)) return 'image';
  if (['video', 'movie', 'cameravideo', 'galleryvideo', 'gif'].includes(rawType)) return 'video';

  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return rawType === 'voice' ? 'voice' : 'audio';

  if (IMAGE_EXTENSIONS.test(nameCandidates)) return 'image';
  if (VIDEO_EXTENSIONS.test(nameCandidates)) return 'video';
  if (AUDIO_EXTENSIONS.test(nameCandidates)) return rawType === 'voice' ? 'voice' : 'audio';
  return 'file';
};

const normalizeAttachmentEntry = (value: any): ParsedNotificationAttachment | null => {
  if (!isObject(value)) return null;
  const url = String(value.url || value.file_url || value.download_url || value.image_url || value.photo_url || value.media_url || '').trim();
  const shared = isObject(value.sharedContent) && typeof value.sharedContent.permalink === 'string'
    ? {
      platform: String(value.sharedContent.platform || '').trim() || undefined,
      type: String(value.sharedContent.type || '').trim() || undefined,
      permalink: String(value.sharedContent.permalink || '').trim() || undefined,
      title: String(value.sharedContent.title || '').trim() || undefined,
    }
    : null;
  if (!url && !shared?.permalink) return null;
  const fallbackName = String(url.split('?')[0].split('#')[0].split('/').pop() || 'فایل').trim() || 'فایل';
  const name = String(value.name || value.file_name || value.fileName || fallbackName).trim() || fallbackName;
  const mimeType = String(value.mimeType || value.mime_type || '').trim() || null;
  const thumbnailUrl = String(value.thumbnailUrl || value.thumbnail_url || '').trim() || null;
  const moduleId = String(value.moduleId || value.module_id || '').trim() || null;
  const recordId = String(value.recordId || value.record_id || '').trim() || null;
  return {
    name,
    url,
    thumbnailUrl,
    mimeType,
    fileType: normalizeAttachmentFileType(value),
    ...(moduleId ? { moduleId } : {}),
    ...(recordId ? { recordId } : {}),
    ...(shared ? { sharedContent: shared } : {}),
  };
};

const ATTACHMENT_JSON_PATTERN = /("attachments"|"file_url"|"download_url"|"url"|"mime_type"|"mimeType"|"fileType"|"fileName"|"file_name")/i;

const isLikelyAttachmentJson = (value: string): boolean => {
  const trimmed = value.trim();
  return (trimmed.startsWith('{') || trimmed.startsWith('[')) && ATTACHMENT_JSON_PATTERN.test(trimmed);
};

const parseRawNoteText = (rawValue: string): { text: string; attachments: ParsedNotificationAttachment[] } => {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return { text: '', attachments: [] };

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const attachments = parsed.map(normalizeAttachmentEntry).filter(Boolean) as ParsedNotificationAttachment[];
        if (attachments.length > 0) return { text: '', attachments };
      } else if (isObject(parsed)) {
        const text = String(parsed.text ?? parsed.content ?? '').trim();
        const attachments = Array.isArray(parsed.attachments)
          ? (parsed.attachments.map(normalizeAttachmentEntry).filter(Boolean) as ParsedNotificationAttachment[])
          : [];
        if (attachments.length > 0 || text) return { text, attachments };
        const single = normalizeAttachmentEntry(parsed);
        if (single) return { text: '', attachments: [single] };
      }
    } catch {
      if (isLikelyAttachmentJson(trimmed)) {
        let text = '';
        const textMatch = trimmed.match(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/);
        if (textMatch) {
          try { text = JSON.parse(`"${textMatch[1]}"`); } catch { text = textMatch[1]; }
        }
        const names: string[] = [];
        const urls: string[] = [];
        const nameRegex = /"(?:name|file_name|fileName)"\s*:\s*"((?:\\.|[^"\\])*)"/gi;
        const urlRegex = /"(?:url|file_url|download_url|path)"\s*:\s*"((?:\\.|[^"\\])*)"/gi;
        let match: RegExpExecArray | null;
        while ((match = nameRegex.exec(trimmed)) !== null) {
          try { names.push(JSON.parse(`"${match[1]}"`)); } catch { names.push(match[1]); }
        }
        while ((match = urlRegex.exec(trimmed)) !== null) {
          try { urls.push(JSON.parse(`"${match[1]}"`)); } catch { urls.push(match[1]); }
        }
        const recovered: ParsedNotificationAttachment[] = [];
        const count = Math.max(names.length, urls.length);
        for (let i = 0; i < count; i += 1) {
          const entry = normalizeAttachmentEntry({
            name: names[i] || undefined,
            url: urls[i] || '',
          });
          if (entry) recovered.push(entry);
        }
        if (recovered.length > 0) return { text: text.trim(), attachments: recovered };
        const fileType = /image|\.png|\.jpe?g|\.webp|\.gif|\.svg/i.test(trimmed)
          ? 'image'
          : /voice|audio|\.mp3|\.ogg|\.opus|\.wav|\.m4a/i.test(trimmed)
            ? 'voice'
            : /video|\.mp4|\.mkv|\.mov|\.webm/i.test(trimmed)
              ? 'video'
              : 'file';
        return {
          text: text.trim(),
          attachments: [{ name: 'فایل', url: '', fileType }],
        };
      }
    }
  }

  if (isLikelyAttachmentJson(trimmed)) {
    return { text: '', attachments: [{ name: 'فایل', url: '', fileType: 'file' }] };
  }

  return { text: trimmed, attachments: [] };
};

const dedupeAttachments = (items: ParsedNotificationAttachment[]): ParsedNotificationAttachment[] => {
  const seen = new Set<string>();
  const result: ParsedNotificationAttachment[] = [];
  for (const item of items) {
    const key = `${item.url || item.sharedContent?.permalink || ''}|${item.name}|${item.fileType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
};

const formatSingleAttachmentLabel = (att: ParsedNotificationAttachment): string => {
  if (att.fileType === 'image') return '🖼 تصویر';
  if (att.fileType === 'voice') return '🎤 پیام صوتی';
  if (att.fileType === 'audio') return '🎵 فایل صوتی';
  if (att.fileType === 'video') return '🎬 ویدیو';
  const isPdf = (att.mimeType || '').toLowerCase().includes('pdf') || PDF_EXTENSIONS.test(att.name || '');
  if (isPdf) return '📄 سند PDF';
  const cleanName = String(att.name || '').trim();
  if (cleanName && cleanName !== 'file' && cleanName !== 'فایل' && cleanName.length <= 36) {
    return `📎 ${cleanName}`;
  }
  return '📎 فایل پیوست';
};

export const formatAttachmentsPreviewLabel = (attachments: ParsedNotificationAttachment[]): string => {
  if (attachments.length === 0) return '';
  if (attachments.length === 1) return formatSingleAttachmentLabel(attachments[0]);
  const images = attachments.filter((a) => a.fileType === 'image').length;
  if (images === attachments.length) return `🖼 ${images} تصویر`;
  return `${formatSingleAttachmentLabel(attachments[0])} (+${attachments.length - 1})`;
};

export function parseStructuredNotificationMessage(
  rawBody: string,
  noteContent?: string | null,
  itemPayload?: Record<string, any> | null,
  noteMetadata?: Record<string, any> | null,
): {
  cleanText: string;
  displayBody: string;
  attachments: ParsedNotificationAttachment[];
  primaryImage: { url: string; mimeType: string | null; name: string } | null;
  primaryAttachment: { fileType: ParsedNotificationAttachment['fileType']; mimeType: string | null; name: string } | null;
} {
  const fromNote = noteContent ? parseRawNoteText(noteContent) : { text: '', attachments: [] };
  const fromBody = parseRawNoteText(rawBody);
  const payload = isObject(itemPayload) ? itemPayload : {};
  const meta = isObject(noteMetadata) ? noteMetadata : {};

  const listCandidates = [
    ...(Array.isArray(payload.attachment_previews) ? payload.attachment_previews : []),
    ...(Array.isArray(payload.attachments) ? payload.attachments : []),
    ...(Array.isArray(meta.attachments) ? meta.attachments : []),
  ].map(normalizeAttachmentEntry).filter(Boolean) as ParsedNotificationAttachment[];

  const singleUrl = String(payload.file_url || payload.image_url || payload.photo_url || payload.media_url || '').trim();
  const singleEntry = singleUrl
    ? normalizeAttachmentEntry({
      url: singleUrl,
      file_name: payload.file_name || payload.fileName,
      mime_type: payload.mime_type || payload.mimeType,
      message_type: payload.message_type || payload.file_type || payload.fileType,
    })
    : null;

  const attachments = dedupeAttachments([
    ...fromNote.attachments,
    ...fromBody.attachments,
    ...listCandidates,
    ...(singleEntry ? [singleEntry] : []),
  ]);

  const candidateText = (fromNote.text || fromBody.text || '').replace(/\s+/g, ' ').trim();
  const cleanText = isLikelyAttachmentJson(candidateText) ? '' : candidateText;
  const attachmentLabel = formatAttachmentsPreviewLabel(attachments);

  let displayBody = '';
  if (cleanText && !/^لینک$/i.test(cleanText)) {
    displayBody = attachmentLabel ? `${cleanText} · ${attachmentLabel}` : cleanText;
  } else if (attachmentLabel) {
    displayBody = attachmentLabel;
  } else {
    displayBody = 'برای مشاهده جزئیات، پیام را باز کنید.';
  }
  displayBody = displayBody.slice(0, 240);

  const imageAtt = attachments.find((a) => a.fileType === 'image' && (a.thumbnailUrl || a.url));
  const primaryImage = imageAtt
    ? {
      url: String(imageAtt.thumbnailUrl || imageAtt.url || '').trim(),
      mimeType: imageAtt.mimeType || null,
      name: imageAtt.name,
    }
    : null;

  const firstAtt = attachments[0] || null;
  const primaryAttachment = firstAtt
    ? {
      fileType: firstAtt.fileType,
      mimeType: firstAtt.mimeType || null,
      name: firstAtt.name,
    }
    : null;

  return { cleanText, displayBody, attachments, primaryImage, primaryAttachment };
}

const MODULE_BADGE_FA: Record<string, string> = {
  customers: 'مشتری',
  invoices: 'فاکتور',
  tasks: 'فعالیت',
  products: 'کالا',
  suppliers: 'تأمین‌کننده',
  marketing_leads: 'سرنخ',
  projects: 'پروژه',
  production_orders: 'سفارش تولید',
  employees: 'کارمند',
  cheques: 'چک',
};

const MODULE_ID_RE = /^[a-z0-9_-]{2,64}$/i;
const RECORD_ID_RE = /^[a-z0-9_-]{4,80}$/i;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"{}|\\^`]+/i;

const trimTrailingUrlPunctuation = (rawUrl: string): string =>
  rawUrl.replace(/[.,،)\]!؟?;؛]+$/g, '');

const validateHttpUrl = (candidate: string): URL | null => {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
};

export function extractNotificationLinkTarget(input: {
  section?: string | null;
  moduleId?: string | null;
  recordId?: string | null;
  primaryUrl?: string | null;
  cleanText?: string | null;
  attachments?: ParsedNotificationAttachment[] | null;
  payload?: Record<string, any> | null;
}): NotificationLinkTarget | null {
  const payload = isObject(input.payload) ? input.payload : {};
  const firstAtt = Array.isArray(input.attachments) ? input.attachments[0] : null;
  const primaryUrl = String(input.primaryUrl || '').trim();

  // On a messenger the customer is often implicit. Prefer the actual URL in the message.
  if (['bot_messages','bot_direct_messages','bot_group_messages'].includes(input.section || '') && input.cleanText) {
    const explicit = extractNotificationLinkTarget({ cleanText: input.cleanText });
    if (explicit) return explicit;
  }

  // Priority 1: Related record
  const moduleId = String(input.moduleId || payload.module_id || firstAtt?.moduleId || '').trim();
  const recordId = String(input.recordId || payload.record_id || firstAtt?.recordId || '').trim();

  if (moduleId && recordId && MODULE_ID_RE.test(moduleId) && RECORD_ID_RE.test(recordId)) {
    const recordRoute = `/${moduleId}/${recordId}`;
    const normalizedPrimary = primaryUrl.split('?')[0].replace(/\/+$/, '');
    if (normalizedPrimary !== recordRoute) {
      return {
        kind: 'record',
        route: recordRoute,
        url: '',
        label: 'باز کردن رکورد',
        badge: MODULE_BADGE_FA[moduleId.toLowerCase()] || 'رکورد مرتبط',
      };
    }
  }

  // Priority 2: Shared content permalink (e.g. Instagram post/reel/story)
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  for (const att of attachments) {
    const permalink = String(att?.sharedContent?.permalink || '').trim();
    if (!permalink) continue;
    const parsed = validateHttpUrl(permalink);
    if (parsed && parsed.protocol === 'https:') {
      return {
        kind: 'url',
        route: '',
        url: parsed.toString().slice(0, 500),
        label: 'باز کردن لینک',
        badge: 'لینک اشتراکی',
      };
    }
  }

  // Priority 3: First HTTP(S) URL inside message text
  const textMatch = String(input.cleanText || '').match(URL_IN_TEXT_RE);
  if (textMatch) {
    const cleaned = trimTrailingUrlPunctuation(textMatch[0]);
    const parsed = validateHttpUrl(cleaned);
    if (parsed) {
      if (parsed.hostname.toLowerCase() === 'app.tazesystem.ir' && parsed.pathname.startsWith('/')) {
        const internalRoute = `${parsed.pathname}${parsed.search}`.slice(0, 500);
        return {
          kind: 'record',
          route: internalRoute,
          url: '',
          label: 'باز کردن لینک',
          badge: 'لینک داخلی',
        };
      }
      return {
        kind: 'url',
        route: '',
        url: parsed.toString().slice(0, 500),
        label: 'باز کردن لینک',
        badge: 'دارای لینک',
      };
    }
  }

  return null;
}

export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const safeLimit = Math.max(1, Math.min(Math.floor(limit || 1), items.length || 1));
  let cursor = 0;
  const runners = Array.from({ length: safeLimit }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

const LAST_USED_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function shouldRefreshLastUsedAt(
  lastUsedAt: string | null | undefined,
  failureCount: number,
  nowMs = Date.now(),
): boolean {
  if (Number(failureCount || 0) > 0) return true;
  if (!lastUsedAt) return true;
  const ts = Date.parse(String(lastUsedAt));
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts > LAST_USED_REFRESH_INTERVAL_MS;
}

const platformNames: Record<string,string> = {
  rubika: 'روبیکا', bale: 'بله', telegram: 'تلگرام', whatsapp: 'واتساپ', instagram: 'اینستاگرام',
};
const normName = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, ' ').trim().toLowerCase();
export const firstDisplayName = (...values: unknown[]) => values.map(value => typeof value === 'string' ? value.trim() : '')
  .find(value => value && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    && !Object.prototype.hasOwnProperty.call(platformNames, value.toLowerCase())) || '';

export function inboxChannel(item: Record<string, any>) {
  const p = item.payload || {};
  const code = [p.channel_type, p.platform, item.category, item.title]
    .map(value => String(value || '').trim().toLowerCase())
    .find(value => Object.prototype.hasOwnProperty.call(platformNames, value)) || '';
  const platform = Object.prototype.hasOwnProperty.call(platformNames, code) ? platformNames[code] : item.section === 'instagram_messages' ? 'اینستاگرام' : '';
  const group = Boolean(p.chat_group_id || p.bot_group_id || p.is_group === true ||
    item.section === 'bot_group_messages' || String(item.conversation_key || '').startsWith('group:'));
  const label = platform ? (group ? 'گروه ' : 'پی وی ') + platform
    : ({ notes: 'پیام داخلی', sms: 'پیامک', voip_calls: 'تماس‌ها' } as Record<string,string>)[item.section] || 'تازه سیستم';
  return { group, platform, label, externalMessengerGroup: group && ['rubika','telegram','bale'].includes(code) };
}

export function inboxPresentation(item: Record<string, any>, names: {
  title?: string; sender?: string; groupTitle?: string; contact?: string; thread?: string;
  organization?: string; missed?: boolean;
} = {}) {
  const p = item.payload || {};
  const {group, platform, label, externalMessengerGroup} = inboxChannel(item);
  const title = (names.missed ? firstDisplayName(names.title) : firstDisplayName(
    names.groupTitle, p.chat_group_name, group ? p.group_title : names.contact,
    names.thread, names.contact, p.conversation_title, p.contact_name,
    group ? null : p.sender_display_name, names.title, item.title,
  )) || label;
  const sender = group && platform
    ? [p.sender_display_name,p.sender_name,names.sender].map(v=>firstDisplayName(v))
      .find(v=>v && normName(v)!==normName(title)) || platform
    : platform ? title : firstDisplayName(names.sender, p.sender_display_name, p.sender_name, p.author_name, title);
  return { title, sender, group: group ? '1' : '0',
    label: externalMessengerGroup ? [label, names.organization].filter(Boolean).join(' - ') : label };
}

// The inbox carries a shortened preview. Only project presentation fields from the authorized message.
export function botPreviewPayload(payload: Record<string, any>, source: Record<string, any>) {
  return {
    ...payload,
    sender_display_name: firstDisplayName(payload.sender_display_name, source.payload?.sender_display_name,
      source.payload?.sender_name, source.payload?.username),
    file_url: source.file_url || payload.file_url,
    file_name: source.file_name || payload.file_name,
    mime_type: source.mime_type || payload.mime_type,
  };
}
