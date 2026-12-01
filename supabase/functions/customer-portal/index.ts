import { iranMobileLocal } from '../_shared/phone-number.ts';
import { sendOtpSms } from '../_shared/otp-sms-delivery.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
const hookSecret = Deno.env.get('KALAM_AUTH_SMS_HOOK_SECRET') || '';
const actions = new Set([
  'brand', 'otpRequest', 'otpVerify', 'logout', 'home', 'rewards', 'levels', 'invoices', 'invoice',
  'surveys', 'survey', 'surveySubmit', 'tickets', 'ticket', 'ticketCreate', 'ticketReply',
]);
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
const encoder = new TextEncoder();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}

async function hashCode(id: string, code: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(hookSecret || serviceKey),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`customer-portal:${id}:${code}`)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function newOtp() {
  const values = new Uint32Array(1);
  do { crypto.getRandomValues(values); } while (values[0] >= 4294000000);
  return String(values[0] % 1000000).padStart(6, '0');
}

function getPortalHostname(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== 'https:' || url.port) return null;
    return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z][a-z0-9-]*$/.test(url.hostname) && url.hostname.length <= 253
      ? url.hostname : null;
  } catch {
    return null;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!supabaseUrl || !serviceKey) return json({ error: 'unavailable' }, 503);
  try {
    const raw = await request.text();
    if (raw.length > 256_000) return json({ error: 'invalid_data' }, 413);
    const body = JSON.parse(raw);
    const hostname = getPortalHostname(request.headers.get('origin'));
    const action = String(body?.action || '');
    if (!actions.has(action) || !hostname) return json({ error: 'invalid_data' }, 400);
    let data = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {};
    let otp = '';
    let challengeId = '';
    let phone = '';
    if (action === 'otpRequest') {
      phone = iranMobileLocal(data.phone) || '';
      challengeId = crypto.randomUUID();
      if (!phone) return json({ error: 'invalid_data' });
      otp = newOtp();
      data = { id: challengeId, phone, hash: await hashCode(challengeId, otp) };
    } else if (action === 'otpVerify') {
      const id = String(data.id || '');
      const code = String(data.code || '');
      if (!/^[a-f0-9-]{36}$/.test(id) || !/^\d{6}$/.test(code)) return json({ error: 'invalid_code' });
      data = { id, hash: await hashCode(id, code) };
    }
    const session = typeof body.session === 'string' && /^[a-f0-9]{64}$/.test(body.session) ? body.session : '';
    const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || '';
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/customer_portal_api`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: hostname, p_session: session, p_action: action, p_data: data, p_ip: ip }),
    });
    if (!response.ok) {
      console.warn('customer-portal backend response', action, response.status);
      return json({ error: 'request_failed' });
    }
    const result = await response.json();
    if (action === 'otpRequest') {
      if (result?.send) {
        await sendOtpSms({ supabaseUrl, anonKey, hookSecret, phone, code: otp }).catch(() => {
          console.warn('customer-portal OTP delivery failed');
        });
      }
      return json({ challenge: challengeId });
    }
    return json(result);
  } catch {
    return json({ error: 'request_failed' });
  }
});
