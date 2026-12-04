/** Public prices contain no organization data. API keys never go to this endpoint. */
export const TARS_PRICES_URL = 'https://tars.chat/prices';
export const DEFAULT_TARS_TOPUP_FEE_PERCENT = 10;
type TarsPrice = { input: number; output: number; updatedAt: string };
let cached: { prices: Map<string, TarsPrice>; expiresAt: number } | undefined;
let pending: Promise<Map<string, TarsPrice>> | undefined;

export const parseTarsPrices = (payload: any): Map<string, TarsPrice> => {
  const prices = new Map<string, TarsPrice>();
  if (!Array.isArray(payload?.data)) return prices;
  for (const row of payload.data) {
    const input = Number(row?.input?.ours), output = Number(row?.output?.ours);
    if (!row?.id || row.input?.ours == null || row.output?.ours == null
      || String(row.input.ours).trim() === '' || String(row.output.ours).trim() === ''
      || !Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) continue;
    prices.set(String(row.id), { input, output, updatedAt: String(payload.updated_at || '') });
  }
  return prices;
};

export const fetchTarsPrices = async (): Promise<Map<string, TarsPrice>> => {
  if (cached && cached.expiresAt > Date.now()) return cached.prices;
  if (pending) return pending;
  pending = (async () => {
    const response = await fetch(TARS_PRICES_URL, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('دریافت قیمت روز تارس ناموفق بود؛ دوباره تلاش کنید.');
    const prices = parseTarsPrices(await response.json());
    if (!prices.size) throw new Error('فهرست قیمت تارس معتبر نیست.');
    cached = { prices, expiresAt: Date.now() + 60_000 };
    return prices;
  })();
  try { return await pending; } finally { pending = undefined; }
};

export const withTarsLivePricing = (row: any, prices: Map<string, TarsPrice>) => {
  const upstream = String(row?.id || '').replace(/^tars::/, '');
  const price = prices.get(upstream);
  if (!price) throw new Error('قیمت روز این مدل تارس مشخص نیست؛ مدل دیگری انتخاب کنید.');
  return {
    ...row, input_usd_per_1m: price.input, output_usd_per_1m: price.output,
    metadata: { ...row?.metadata, pricing_updated_at: price.updatedAt,
      provider_topup_fee_percent: row?.metadata?.provider_topup_fee_percent ?? DEFAULT_TARS_TOPUP_FEE_PERCENT },
  };
};

export const tarsPricingSnapshot = (config: any) => {
  const row = config?.modelCatalog;
  if (config?.provider !== 'tars' || row?.id !== config?.model || !row?.metadata?.pricing_updated_at) return undefined;
  return {
    id: row.id, provider: 'tars', input_usd_per_1m: row.input_usd_per_1m,
    output_usd_per_1m: row.output_usd_per_1m, margin_percent: row.margin_percent,
    exchange_rate_irt: row.exchange_rate_irt,
    metadata: { override_exchange_rate: true, pricing_updated_at: row.metadata.pricing_updated_at,
      provider_topup_fee_percent: row.metadata.provider_topup_fee_percent },
  };
};
