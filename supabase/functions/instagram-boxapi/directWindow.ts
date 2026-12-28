export const INSTAGRAM_DIRECT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const INSTAGRAM_SUPPORT_WINDOW_MS = 7 * INSTAGRAM_DIRECT_WINDOW_MS;

export type InstagramDirectWindowState =
  | { status: 'unknown' }
  | { status: 'open' | 'support'; lastInboundAt: string; closesAt: string; remainingMs: number }
  | { status: 'closed'; lastInboundAt: string | null };

export function getInstagramDirectWindow(lastEligibleInboundAt: string | null | undefined, now = Date.now()): InstagramDirectWindowState {
  if (lastEligibleInboundAt === undefined) return { status: 'unknown' };
  const last = Date.parse(lastEligibleInboundAt || '');
  if (!Number.isFinite(last) || last > now + 60_000) return { status: 'closed', lastInboundAt: null };
  const lastInboundAt = new Date(last).toISOString();
  if (now - last >= INSTAGRAM_SUPPORT_WINDOW_MS) return { status: 'closed', lastInboundAt };
  const supportOnly = now - last >= INSTAGRAM_DIRECT_WINDOW_MS;
  const closes = last + (supportOnly ? INSTAGRAM_SUPPORT_WINDOW_MS : INSTAGRAM_DIRECT_WINDOW_MS);
  return { status: supportOnly ? 'support' : 'open', lastInboundAt, closesAt: new Date(closes).toISOString(), remainingMs: closes - now };
}
