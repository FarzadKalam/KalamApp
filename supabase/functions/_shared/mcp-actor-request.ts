import type { McpAuthContext } from './mcp-runtime.ts';

type Params = Record<string, string | number>;
export type McpActorRequest = (
  actor: Pick<McpAuthContext, 'orgId' | 'userId'>,
  route: 'rest' | 'function' | 'rpc',
  name: string,
  params: Params,
  body?: Record<string, unknown>,
  method?: 'POST' | 'PATCH' | 'HEAD',
) => Promise<any>;

const endpoints = new Set(['report-runtime', 'instagram-boxapi', 'whatsapp-inbox', 'bot-admin']);
const resources = new Set([
  'operational_account_turnovers','automation_execution_reports','sms_delivery_reports',
  'instagram_accounts', 'workflows', 'goals', 'chat_groups', 'org_roles', 'report_definitions',
  'instagram_conversations', 'instagram_messages', 'counterparty_bot_groups',
  'counterparty_bot_messages', 'counterparty_bot_direct_threads', 'counterparty_bot_direct_messages',
]);

const encode = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

export function createMcpActorRequest(baseUrl: string, apiKey: string, secret: string, request = fetch): McpActorRequest {
  return async (actor, route, name, params, body, method) => {
    if (!secret || !apiKey) throw new Error('مسیر دسترسی کاربری MCP روی سرور تنظیم نشده است.');
    if (!(route === 'rpc' ? ['activate_process_run_nodes','apply_ai_process_task_change'].includes(name) : (route === 'rest' ? resources : endpoints).has(name))) {
      throw new Error('مسیر درخواست MCP معتبر نیست.');
    }
    const encoder = new TextEncoder();
    const now = Math.floor(Date.now() / 1000);
    const unsigned = [
      { alg: 'HS256', typ: 'JWT' },
      { sub: actor.userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 60 },
    ].map(part => encode(encoder.encode(JSON.stringify(part)))).join('.');
    const signingKey = await crypto.subtle.importKey(
      'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    const signature = await crypto.subtle.sign('HMAC', signingKey, encoder.encode(unsigned));
    const prefix = route === 'rpc' ? 'rest/v1/rpc' : route === 'rest' ? 'rest/v1' : 'functions/v1';
    const url = new URL(`${baseUrl}/${prefix}/${name}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    if (route === 'rest' && method !== 'POST') url.searchParams.set('org_id', `eq.${actor.orgId}`);
    const response = await request(url, {
      method: method==='HEAD' ? 'HEAD' : body ? method || 'POST' : 'GET',
      headers: {
        apikey: apiKey, Authorization: `Bearer ${unsigned}.${encode(new Uint8Array(signature))}`,
        'x-client-info': `tazesystem-mcp; org=${actor.orgId}`, 'x-organization-id': actor.orgId,
        'Content-Type': 'application/json', Prefer: method==='HEAD' ? 'count=exact' : 'return=representation',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error', signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      if ([401, 403, 404].includes(response.status)) throw new Error('دسترسی به این عملیات یا رکورد تأیید نشد.');
      throw new Error(`عملیات در سرویس مربوط انجام نشد (HTTP ${response.status}).`);
    }
    if (method==='HEAD') {
      const value=response.headers.get('content-range')?.split('/')[1];
      if (!value || !/^\d+$/.test(value)) throw new Error('شمارش منبع گزارش انجام نشد.');
      return Number(value);
    }
    return response.json();
  };
}
