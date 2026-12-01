import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../supabaseClient';
import { CUSTOMER_PORTAL_ENTRY } from './customerPortalRouting';
import { isSharedAppHost } from './hostRouting';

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

export function buildCustomerPortalUrl(value: unknown): string | null {
  const hostname = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z][a-z0-9-]*$/.test(hostname)
    || hostname.length > 253 || isSharedAppHost(hostname)) return null;
  return `https://${hostname}${CUSTOMER_PORTAL_ENTRY}`;
}

export async function callCustomerPortal<T>(session: string, action: string, data: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/customer-portal`, {
    method: 'POST',
    cache: 'no-store',
    referrerPolicy: 'origin',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, action, data }),
  });
  const result = await response.json();
  if (!response.ok || result?.error) throw new CustomerPortalError(result?.error || 'request_failed');
  return result as T;
}

const SESSION_KEY = 'kalam:customer-portal-session';

export function getCustomerPortalSession() {
  return window.sessionStorage.getItem(SESSION_KEY) || '';
}

export function saveCustomerPortalSession(session: string) {
  if (session) window.sessionStorage.setItem(SESSION_KEY, session);
  else window.sessionStorage.removeItem(SESSION_KEY);
}
