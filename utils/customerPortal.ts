import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../supabaseClient';

export const CUSTOMER_PORTAL_FEATURE = 'customer_portal';
export const CUSTOMER_PORTAL_TICKETS_PERMISSION = '__customer_portal_tickets';

export type CustomerPortalCall = <T>(action: string, data?: Record<string, unknown>) => Promise<T>;

export class CustomerPortalError extends Error {
  constructor(readonly code: string) {
    super(({
      session_required: 'برای مشاهدهٔ پنل دوباره وارد شوید.',
      invalid_code: 'کد ورود معتبر نیست یا مهلت آن گذشته است.',
      unavailable: 'پنل مشتریان این سازمان در دسترس نیست.',
      not_found: 'این مورد در پنل در دسترس نیست.',
      invalid_data: 'اطلاعات واردشده را بررسی کنید.',
    } as Record<string, string>)[code] || 'انجام درخواست ممکن نشد. دوباره تلاش کنید.');
  }
}

export async function callCustomerPortal<T>(slug: string, session: string, action: string, data: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/customer-portal`, {
    method: 'POST',
    cache: 'no-store',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, session, action, data }),
  });
  const result = await response.json();
  if (!response.ok || result?.error) throw new CustomerPortalError(result?.error || 'request_failed');
  return result as T;
}

export function getCustomerPortalSession(slug: string) {
  return window.sessionStorage.getItem(`kalam:portal:${slug}`) || '';
}

export function saveCustomerPortalSession(slug: string, session: string) {
  const key = `kalam:portal:${slug}`;
  if (session) window.sessionStorage.setItem(key, session);
  else window.sessionStorage.removeItem(key);
}
