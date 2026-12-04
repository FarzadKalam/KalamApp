/** Bounded receiver reuses the existing scheduled runner and bot-admin ingestion.
 * Runs only when the operator enables the official Telegram transport. */
export async function receiveTelegramTick(url: string, key: string, read: typeof fetch = fetch) {
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const base = url.replace(/\/+$/, '');
  const list = await read(`${base}/rest/v1/integration_settings?is_active=eq.true&connection_type=in.(telegram,telegram_bot)&select=id,org_id&order=updated_at.asc.nullsfirst,id&limit=5`, { headers, signal: AbortSignal.timeout(5000) });
  if (!list.ok) throw new Error('دریافت فهرست بات‌های فعال ناموفق بود.');
  const rows = await list.json();
  const results = await Promise.allSettled(rows.map(async (row: {id:string;org_id:string}) => {
    const response = await read(`${base}/functions/v1/bot-admin`, { method: 'POST', headers,
      body: JSON.stringify({ action: 'receive_telegram_updates', channel: 'telegram', connectionId: row.id }),
      signal: AbortSignal.timeout(40_000),
    });
    const result = await response.json();
    if (!response.ok || result?.success !== true) throw new Error('دریافت این بات کامل نشد.');
    return Number(result.received || 0);
  }));
  return { checked: rows.length, failed: results.filter(r=>r.status==='rejected').length,
    received: results.reduce((sum,r)=>sum+(r.status==='fulfilled'?r.value:0),0) };
}
