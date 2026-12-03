/** The existing Storage API writes to the configured S3 backend. Callers keep
 * the internal upload endpoint separate from the browser-facing object URL. */
export const buildPublicObjectUrl = (publicBaseUrl: string, bucket: string, objectPath: string) =>
  `${publicBaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath
    .split('/').map(encodeURIComponent).join('/')}`;

export const buildPrivateObjectUrl = (publicBaseUrl: string, bucket: string, objectPath: string) =>
  buildPublicObjectUrl(publicBaseUrl, bucket, objectPath).replace('/object/public/', '/object/authenticated/');

export const uploadBinaryToStorage = async ({
  supabaseUrl, serviceRoleKey, publicBaseUrl, bucket, objectPath, bytes, contentType,
  timeoutMs, attempts = 3, cacheControl, privateObject = false,
}: {
  supabaseUrl: string; serviceRoleKey: string; publicBaseUrl: string;
  bucket: string; objectPath: string; bytes: Uint8Array; contentType: string;
  timeoutMs?: number; attempts?: number; cacheControl?: string; privateObject?: boolean;
}) => {
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const url = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
  let lastError = 'Could not upload media file to storage';
  const totalAttempts = Math.max(1, Math.min(3, attempts));
  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': contentType || 'application/octet-stream', 'x-upsert': 'true',
          ...(cacheControl ? { 'cache-control': cacheControl } : {}),
        },
        body: bytes as unknown as BodyInit,
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      });
      const raw = await response.text();
      if (response.ok) return (privateObject ? buildPrivateObjectUrl : buildPublicObjectUrl)(publicBaseUrl, bucket, objectPath);
      lastError = raw || `Storage HTTP ${response.status}`;
      const retryable = [408, 425, 429].includes(response.status) || (response.status >= 500 && response.status <= 504);
      if (!retryable || attempt === totalAttempts - 1) break;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
      if (attempt === totalAttempts - 1) break;
    }
    await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
  }
  throw new Error(lastError);
};
