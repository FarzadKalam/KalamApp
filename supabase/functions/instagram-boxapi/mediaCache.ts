import { uploadBinaryToStorage } from '../_shared/storage-objects.ts';
import { selectiveEgressFetch } from '../_shared/selective-egress.ts';

export type InstagramCacheKind = 'account_avatar' | 'contact_avatar' | 'post_preview' | 'post_media' | 'message_attachment' | 'message_thumbnail' | 'interaction_preview';
export type InstagramCacheSource = {
  orgId: string; accountId: string; conversationId?: string | null;
  recordId: string; kind: InstagramCacheKind; url: string; slot?: string;
};
type CacheRow = {
  id: string; org_id: string; account_id: string; conversation_id: string | null;
  source_record_id: string; source_kind: InstagramCacheKind; source_url: string;
  attempts: number;
};
type MediaCacheServices = {
  read: (path: string, options?: RequestInit) => Promise<any>;
  rpc: (name: string, body: Record<string, unknown>) => Promise<any>;
  supabaseUrl: string; serviceRoleKey: string; publicBaseUrl: string;
  fetchMedia?: typeof fetch;
};

const IMAGE_LIMIT = 8 * 1024 * 1024;
const FILE_LIMIT = 25 * 1024 * 1024;
const COVER_LIMIT = 4 * 1024 * 1024;
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/ogg': 'ogv', 'video/x-msvideo': 'avi',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

export const isInstagramMediaSource = (value: string, extraHosts: string[] = []) => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
    const host = url.hostname.toLowerCase();
    return ['cdninstagram.com', 'fbcdn.net', 'fbsbx.com', 'instagram.com', 'sendbox.chat', 'boxapi.ir', ...extraHosts]
      .some(domain => host === domain || host.endsWith('.' + domain));
  } catch { return false; }
};

/** Validate every redirect and bound the stream before retaining any bytes. */
export async function downloadInstagramMedia(source: string, options: {
  limit: number; extraHosts?: string[]; fetchMedia?: typeof fetch; timeoutMs?: number;
}) {
  const read = options.fetchMedia || selectiveEgressFetch;
  let current = source;
  const signal = AbortSignal.timeout(options.timeoutMs || 15000);
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    if (!isInstagramMediaSource(current, options.extraHosts)) throw new Error('source_host_not_allowed');
    const response = await read(current, {
      redirect: 'manual', signal,
      headers: { Accept: 'image/*,video/*,audio/*,application/pdf', 'User-Agent': 'Mozilla/5.0' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('source_redirect_invalid');
      current = new URL(location, current).href;
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`source_http_${response.status}`); }
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!MIME_EXTENSIONS[mime]) { await response.body?.cancel(); throw new Error('source_type_not_supported'); }
    if (Number(response.headers.get('content-length') || 0) > options.limit) {
      await response.body?.cancel(); throw new Error('source_too_large');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('source_empty');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > options.limit) { await reader.cancel(); throw new Error('source_too_large'); }
      chunks.push(value);
    }
    if (!size) throw new Error('source_empty');
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { bytes, mime, extension: MIME_EXTENSIONS[mime] };
  }
  throw new Error('source_too_many_redirects');
}

export function createInstagramMediaCache(services: MediaCacheServices) {
  const { read, rpc } = services;
  const extraHosts = [new URL(services.publicBaseUrl).hostname];
  const enqueue = async (items: InstagramCacheSource[]) => {
    const deduped = new Map<string, InstagramCacheSource & { sourceKey: string }>();
    for (const item of items) {
      if (!item.url || !isInstagramMediaSource(item.url, extraHosts)) continue;
      const sourceKey = `${item.kind}:${item.recordId}:${item.slot || 'main'}`;
      if (!deduped.has(sourceKey)) deduped.set(sourceKey, { ...item, sourceKey });
    }
    const valid = Array.from(deduped.values());
    for (let index = 0; index < valid.length; index += 100) {
      await rpc('instagram_enqueue_media_cache_batch', { p_items: valid.slice(index, index + 100).map(item => ({
        org_id: item.orgId, account_id: item.accountId, conversation_id: item.conversationId || null,
        source_record_id: item.recordId, source_kind: item.kind,
        source_key: item.sourceKey, source_url: item.url,
      })) });
    }
    return valid.length;
  };
  const process = async (job: CacheRow) => {
    try {
      const privateObject = job.source_kind.startsWith('message_') || job.source_kind === 'interaction_preview';
      const previous = (await rpc('instagram_find_cached_media', { p_org: job.org_id, p_source_url: job.source_url, p_private: privateObject }))?.[0];
      if (previous?.cached_url) {
        await rpc('instagram_complete_media_cache', {
          p_cache: job.id, p_bucket: previous.storage_bucket, p_path: previous.storage_path, p_url: previous.cached_url,
          p_mime: previous.mime_type, p_bytes: previous.file_size_bytes, p_checksum: previous.checksum_sha256, p_source_url: job.source_url,
        });
        return true;
      }
      const cover = ['account_avatar', 'contact_avatar', 'post_preview'].includes(job.source_kind);
      const media = await downloadInstagramMedia(job.source_url, {
        limit: cover ? COVER_LIMIT : FILE_LIMIT,
        extraHosts, fetchMedia: services.fetchMedia,
      });
      if (cover && !media.mime.startsWith('image/')) throw new Error('source_not_an_image');
      if (media.mime.startsWith('image/') && media.bytes.byteLength > IMAGE_LIMIT) throw new Error('source_too_large');
      const checksum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', media.bytes)))
        .map(byte => byte.toString(16).padStart(2, '0')).join('');
      const bucket = privateObject ? 'instagram-media' : 'images';
      const objectPath = `per_org/${job.org_id}/instagram/cache/${checksum}.${media.extension}`;
      const cachedUrl = await uploadBinaryToStorage({
        supabaseUrl: services.supabaseUrl, serviceRoleKey: services.serviceRoleKey, publicBaseUrl: services.publicBaseUrl,
        bucket, objectPath, bytes: media.bytes, contentType: media.mime,
        timeoutMs: 20000, attempts: 1, cacheControl: '31536000', privateObject,
      });
      await rpc('instagram_complete_media_cache', {
        p_cache: job.id, p_bucket: bucket, p_path: objectPath, p_url: cachedUrl,
        p_mime: media.mime, p_bytes: media.bytes.byteLength, p_checksum: checksum, p_source_url: job.source_url,
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const code = /^(source_[a-z0-9_]+)$/.test(message) ? message : 'media_download_or_storage_failed';
      const terminal = job.attempts>=5 || ['source_host_not_allowed', 'source_type_not_supported', 'source_too_large', 'source_http_404', 'source_http_410'].includes(code);
      await read(`instagram_media_cache?id=eq.${job.id}&org_id=eq.${job.org_id}`, {
        method: 'PATCH', body: JSON.stringify({ status: terminal ? 'expired' : 'failed', locked_at: null,
          last_error_code: code, retry_after: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** Math.max(0, job.attempts - 1))).toISOString(), updated_at: new Date().toISOString() }),
      });
      return false;
    }
  };
  const drain = async (orgId: string | null = null, maxBatches = 1) => {
    const rounds = Math.max(1, Math.min(10, Math.floor(maxBatches || 1)));
    let completed = 0;
    for (let round = 0; round < rounds; round += 1) {
      const jobs: CacheRow[] = await rpc('instagram_claim_media_cache', { p_limit: 2, p_org: orgId });
      if (!jobs || !jobs.length) break;
      const result = await Promise.allSettled(jobs.map(process));
      completed += result.filter(item => item.status === 'fulfilled' && item.value).length;
      if (jobs.length < 2) break;
    }
    return completed;
  };
  return { enqueue, drain };
}
