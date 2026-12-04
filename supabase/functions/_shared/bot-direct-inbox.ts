/** Called only by the existing authenticated bot transport routes. */
export async function isBotDirectInboxBlocked(
  supabaseUrl: string,
  serviceRoleKey: string,
  orgId: string,
  channel: string,
  chatId: string,
  fetcher = fetch,
): Promise<boolean> {
  if (!orgId || !chatId) return false;
  const url = new URL(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/counterparty_bot_direct_threads`);
  url.search = new URLSearchParams({
    org_id: `eq.${orgId}`,
    channel_type: `eq.${channel}`,
    chat_id: `eq.${chatId}`,
    inbox_blocked_at: 'not.is.null',
    select: 'id',
    limit: '1',
  }).toString();
  const response = await fetcher(url, {
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('بررسی وضعیت مسدودسازی بات ناموفق بود.');
  const rows = await response.json();
  return Array.isArray(rows) && rows.length > 0;
}
