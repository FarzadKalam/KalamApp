/** Polling and webhook delivery share the same tenant-scoped ingestion handler.
 * Do not advance the polling cursor until every update has been accepted. */
export async function ingestTelegramPollingBatch(options: {
  updates: unknown[]; supabaseUrl: string; secret: string; serviceRoleKey: string;
  fetch: typeof fetch;
}) {
  if (!options.updates.length) return;
  if (!options.secret) throw new Error('شناسهٔ دریافت پیام بات تنظیم نشده است.');
  const url = `${options.supabaseUrl.replace(/\/+$/, '')}/functions/v1/bot-webhook/telegram/${encodeURIComponent(options.secret)}`;
  for (const update of options.updates) {
    const response = await options.fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.serviceRoleKey}` },
      body: JSON.stringify(update), signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    if (!response.ok || result?.success !== true) throw new Error('ثبت پیام دریافتی تلگرام کامل نشد؛ دریافت دوباره تلاش می‌شود.');
  }
}
