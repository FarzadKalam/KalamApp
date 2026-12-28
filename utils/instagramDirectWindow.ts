export { getInstagramDirectWindow, INSTAGRAM_DIRECT_WINDOW_MS, type InstagramDirectWindowState } from '../supabase/functions/instagram-boxapi/directWindow';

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
