/** Instagram permits page replies only inside the 24-hour window that starts with
 * the contact's latest eligible message. Mirrors `assertDirectWindow` on the server. */
export const INSTAGRAM_DIRECT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type InstagramDirectWindowState =
  | { status: 'unknown' }
  | { status: 'open'; lastInboundAt: string; closesAt: string; remainingMs: number }
  | { status: 'closed'; lastInboundAt: string | null };

export function getInstagramDirectWindow(lastEligibleInboundAt: string | null | undefined, now = Date.now()): InstagramDirectWindowState {
  if (lastEligibleInboundAt === undefined) return { status: 'unknown' };
  const last = Date.parse(lastEligibleInboundAt || '');
  if (!Number.isFinite(last) || last > now + 60_000) return { status: 'closed', lastInboundAt: null };
  const remainingMs = last + INSTAGRAM_DIRECT_WINDOW_MS - now;
  if (remainingMs <= 0) return { status: 'closed', lastInboundAt: new Date(last).toISOString() };
  return { status: 'open', lastInboundAt: new Date(last).toISOString(), closesAt: new Date(last + INSTAGRAM_DIRECT_WINDOW_MS).toISOString(), remainingMs };
}

/** Direct-message link that opens the conversation inside the Instagram app. */
export function instagramDirectAppLink(username?: string | null) {
  const value = String(username || '').trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(value) ? `https://ig.me/m/${value}` : null;
}

/** Edge Function failures carry the Persian reason in the JSON body, not in `error.message`. */
export async function readInstagramFunctionError(error: any, data: any, fallback: string) {
  if (data?.message) return String(data.message);
  try {
    const payload = await error?.context?.clone?.().json?.() ?? await error?.context?.json?.();
    if (payload?.message) return String(payload.message);
  } catch { /* non-JSON or network failure */ }
  return fallback;
}
