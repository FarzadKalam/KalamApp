type EgressService = 'telegram' | 'instagram_media';
type ProxyOptions = { proxy: { url: string; basicAuth?: { username: string; password: string } }; poolMaxIdlePerHost: number; poolIdleTimeout: number };
type EgressConfig = { proxyUrl?: string; services?: string };
type EgressRuntime = { fetch: typeof fetch; createClient: (options: ProxyOptions) => unknown };

const META_MEDIA_HOSTS = ['cdninstagram.com', 'fbcdn.net', 'fbsbx.com', 'instagram.com'];
const serviceFor = (input: RequestInfo | URL): EgressService | null => {
  try {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    if (url.hostname === 'api.telegram.org') return 'telegram';
    if (META_MEDIA_HOSTS.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) return 'instagram_media';
  } catch { /* The original fetch retains its normal validation for unrelated URLs. */ }
  return null;
};

const proxyOptions = (value: string): ProxyOptions => {
  try {
    const url = new URL(value);
    // Production currently embeds Deno 2.1.4. HTTP CONNECT works there and
    // resolves the destination at the remote proxy, avoiding filtered local DNS.
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash) throw new Error();
    const basicAuth = url.username || url.password
      ? { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } : undefined;
    url.username = ''; url.password = '';
    return { proxy: { url: url.origin, ...(basicAuth ? { basicAuth } : {}) }, poolMaxIdlePerHost: 2, poolIdleTimeout: 30_000 };
  } catch { throw new Error('تنظیم مسیر خروجی ارتباطات معتبر نیست.'); }
};

/** Transport only. Tenant permissions, bot credentials and media queues remain at
 * their existing call sites. No global proxy or automatic send retry is installed. */
export function createSelectiveEgressFetch(config: EgressConfig, runtime: EgressRuntime): typeof fetch {
  const enabled = new Set((config.services ?? 'telegram,instagram_media').split(',').map(item => item.trim()).filter(Boolean));
  let client: unknown;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const service = serviceFor(input);
    if (!config.proxyUrl?.trim() || !service || !enabled.has(service)) return runtime.fetch(input, init);
    try {
      if (!client) client = runtime.createClient(proxyOptions(config.proxyUrl));
      if (!client) throw new Error();
      // The existing Instagram downloader follows bounded, validated redirects
      // with `manual`. Telegram API calls must not silently leave their origin.
      const redirect = init?.redirect ?? (input instanceof Request ? input.redirect : undefined);
      return await runtime.fetch(input, { ...init, client, redirect: redirect === 'manual' ? 'manual' : 'error' } as RequestInit);
    } catch (error) {
      const safe = new Error('مسیر ارتباطی خارجی در دسترس نیست؛ دوباره تلاش کنید.');
      if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) safe.name = error.name;
      throw safe;
    }
  }) as typeof fetch;
}

const runtimeEnvironment = () => (globalThis as any).Deno;
let selectedFetch: typeof fetch | undefined;
export const selectiveEgressFetch: typeof fetch = (input, init) => {
  if (!selectedFetch) {
    const deno = runtimeEnvironment();
    selectedFetch = createSelectiveEgressFetch({
      proxyUrl: deno?.env?.get('OUTBOUND_EGRESS_PROXY_URL') || '',
      services: deno?.env?.get('OUTBOUND_EGRESS_SERVICES'),
    }, { fetch: (target, options) => globalThis.fetch(target, options), createClient: options => deno.createHttpClient(options) });
  }
  return selectedFetch(input, init);
};

/** Keep the current gateway until the operator has verified and enabled the
 * direct official API. Existing organization settings and plan gates remain. */
export const telegramApiBaseUrl = (currentGateway: string) =>
  ['true', '1'].includes(String(runtimeEnvironment()?.env?.get('TELEGRAM_DIRECT_API_ENABLED') || '').trim().toLowerCase())
    ? 'https://api.telegram.org' : currentGateway;
