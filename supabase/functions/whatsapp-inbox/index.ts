import { fetchOrganizationRequestContext } from '../_shared/organization-request-context.ts';
import { normalizeWhatsAppChatId } from '../_shared/whatsapp-target.ts';
import { asObject, asText, normalizeChat, normalizeWhatsAppMessage, verifyWebhook } from './message.ts';

const backend = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const provider = (Deno.env.get('WAHA_API_URL') || '').replace(/\/$/, '');
const providerKey = Deno.env.get('WAHA_API_KEY') || '';
const callback = Deno.env.get('WAHA_INBOX_WEBHOOK_URL') || '';
const webhookSecret = Deno.env.get('WAHA_INBOX_WEBHOOK_SECRET') || '';
const anon = Deno.env.get('SUPABASE_ANON_KEY') || '';
const sessionPattern = /^[A-Za-z0-9_-]{1,80}$/;
const uuidPattern = /^[a-f0-9-]{36}$/i;
const maxFileBytes = 12 * 1024 * 1024;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};
const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { ...cors, 'Cache-Control': 'no-store' },
});

class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

async function rest(path: string, token = service, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set('apikey', service);
  headers.set('Authorization', 'Bearer ' + token);
  headers.set('Content-Type', 'application/json');
  const response = await fetch(backend + '/rest/v1/' + path, {
    ...options, headers, signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new RequestError('دسترسی یا ذخیرهٔ اطلاعات واتساپ ممکن نبود.', response.status === 401 ? 401 : 502);
  const content = await response.text();
  return content ? JSON.parse(content) : null;
}
const rpc = (name: string, body: unknown, token = service, headers?: HeadersInit) =>
  rest('rpc/' + name, token, { method: 'POST', body: JSON.stringify(body), headers });

async function waha(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  return await fetch(provider + path, {
    method, headers: { 'X-Api-Key': providerKey, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(22_000),
  });
}
async function providerJson(path: string, body?: unknown, method?: string) {
  const response = await waha(path, body, method);
  if (!response.ok) throw new RequestError('واتساپ پاسخ معتبر نداد. وضعیت اتصال را بررسی کنید.', 502);
  return await response.json();
}

async function readLimited(request: Request | Response, limit: number) {
  if (Number(request.headers.get('content-length')) > limit) throw new RequestError('حجم داده بیش از حد مجاز است.', 413);
  const reader = request.body?.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > limit) {
          await reader.cancel();
          throw new RequestError('حجم داده بیش از حد مجاز است.', 413);
        }
        parts.push(value);
      }
    } finally { reader.releaseLock(); }
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function parse(bytes: Uint8Array) {
  try { return asObject(JSON.parse(new TextDecoder().decode(bytes))); }
  catch { throw new RequestError('درخواست واتساپ معتبر نیست.'); }
}

const scopedWebhookSecret = async (session: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(session));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
};

async function ingest(session: string, value: unknown, additions: Record<string, unknown> = {}) {
  const message = normalizeWhatsAppMessage(value);
  if (!message) return null;
  return await rpc('kalam_ingest_whatsapp_message', {
    p_session: session, p_chat: message.chat, p_provider_id: message.id,
    p_direction: message.direction, p_name: message.name, p_content: message.content,
    p_kind: message.kind, p_at: message.at, p_payload: {
      reply_to_message_id: message.replyTo || null,
      ...(message.mediaPath ? { whatsapp_media_path: message.mediaPath, mime_type: message.mime, file_name: message.filename } : {}),
      ...additions,
    },
  });
}

async function sessionConfig(session: string) {
  return {
    ignore: { status: true, groups: true, channels: true, broadcast: true },
    webhooks: [{
      url: callback, hmac: { key: await scopedWebhookSecret(session) },
      ...(anon ? { customHeaders: [{ name: 'Authorization', value: 'Bearer ' + anon }] } : {}),
      events: ['message.any'], retries: { policy: 'constant', delaySeconds: 4, attempts: 6 },
    }],
  };
}

function base64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function allowAttachmentUrl(value: unknown) {
  try {
    const url = new URL(asText(value));
    const allowedOrigins = (Deno.env.get('WAHA_ATTACHMENT_ORIGINS') || '').split(',').map(origin => origin.trim());
    return url.protocol === 'https:' && !url.username && !url.password && allowedOrigins.includes(url.origin)
      && url.pathname.startsWith('/storage/v1/object/') ? url : null;
  } catch { return null; }
}

async function deliverToChat(
  session: string,
  chat: string,
  message: string,
  replyTo: string,
  attachments: Record<string, unknown>[],
  additions: Record<string, unknown>,
) {
  const base = { session, chatId: chat, ...(replyTo ? { reply_to: replyTo } : {}) };
  const deliveries = attachments.length ? attachments : [null];
  const rows = [];
  for (const [index, attachment] of deliveries.entries()) {
    const caption = index === 0 ? message : '';
    const mime = asText(attachment?.mimeType) || 'application/octet-stream';
    const name = asText(attachment?.name).slice(0, 200) || 'پیوست';
    let result;
    if (attachment) {
      const fileResponse = await fetch(allowAttachmentUrl(attachment.url)!, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      if (!fileResponse.ok) throw new RequestError('پیوست برای ارسال در دسترس نیست.');
      const bytes = await readLimited(fileResponse, maxFileBytes);
      const action = mime.startsWith('image/') ? 'sendImage' : mime.startsWith('video/') ? 'sendVideo'
        : mime.startsWith('audio/ogg') ? 'sendVoice' : 'sendFile';
      result = await providerJson('/api/' + action, { ...base, caption, file: { mimetype: mime, filename: name, data: base64(bytes) } });
    } else {
      result = await providerJson('/api/sendText', { ...base, text: caption, linkPreview: false });
    }
    const finalId = asText(result?.id) || asText(result?.id?._serialized);
    if (!finalId) throw new RequestError('واتساپ رسید ارسال را برنگرداند.', 502);
    const saved = await ingest(session, {
      id: finalId, fromMe: true, to: chat, body: caption, hasMedia: Boolean(attachment),
      media: attachment ? { mimetype: mime } : undefined, replyTo: { id: replyTo },
    }, { ...additions, ...(attachment ? { attachments: [{ url: attachment.url, name, mimeType: mime }] } : {}) });
    if (saved) rows.push(saved);
  }
  return rows;
}

function buildAutomatedAdditions(rawMetadata: unknown, userId: string): Record<string, unknown> {
  const meta = asObject(rawMetadata);
  const pickText = (key: string, maxLen = 120) => asText(meta[key]).slice(0, maxLen);
  return {
    source_type: pickText('source_type') || 'workflow',
    ...(pickText('workflow_action_type') ? { workflow_action_type: pickText('workflow_action_type') } : {}),
    ...(pickText('workflow_action_id') ? { workflow_action_id: pickText('workflow_action_id') } : {}),
    sender_kind: pickText('sender_kind') || 'system',
    sender_type: pickText('sender_type') || 'system',
    sender_display_name: pickText('sender_display_name') || 'پیام‌های سیستم',
    message_source: pickText('message_source') || 'workflow',
    ...(meta.ai_generated === true ? { ai_generated: true } : {}),
    ...(userId ? { created_by_user: userId } : {}),
  };
}

async function send(session: string, thread: Record<string, unknown>, body: Record<string, unknown>, userId: string) {
  const chat = normalizeChat(thread.chat_id);
  if (!chat || thread.inbox_blocked_at) throw new RequestError('گفتگو برای ارسال پیام در دسترس نیست.', 403);
  const message = asText(body.text).slice(0, 65_536);
  const replyTo = asText(body.replyTo).slice(0, 255);
  const attachments = (Array.isArray(body.attachments) ? body.attachments : []).map(asObject);
  if (attachments.length > 5 || (!message && !attachments.length)) throw new RequestError('متن یا حداکثر پنج پیوست برای ارسال انتخاب کنید.');
  for (const attachment of attachments) {
    if (!allowAttachmentUrl(attachment.url)) throw new RequestError('نشانی پیوست مورد تأیید نیست.');
  }
  const rows = await deliverToChat(session, chat, message, replyTo, attachments, { created_by_user: userId });
  return json({ rows, accepted: true });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return json({ error: 'روش درخواست معتبر نیست.' }, 405);
  if (!backend || !service || !provider || !providerKey || !callback || !webhookSecret) {
    return json({ error: 'زیرساخت اتصال واتساپ هنوز آماده نیست.' }, 503);
  }
  try {
    const raw = await readLimited(request, 512 * 1024);
    const body = parse(raw);
    const signature = request.headers.get('X-Webhook-Hmac');
    if (signature) {
      const session = asText(body.session);
      if (!sessionPattern.test(session) || !await verifyWebhook(raw, signature, await scopedWebhookSecret(session))) {
        return json({ error: 'امضای پیام معتبر نیست.' }, 401);
      }
      if (body.event === 'message.any') await ingest(session, body.payload);
      return json({ ok: true });
    }
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const action = asText(body.action);
    const isInternalWorkflow = Boolean(service) && token === service
      && request.headers.get('x-kalam-internal') === 'workflow-interval-runner';
    const contextHeaders = Object.fromEntries(['origin', 'x-client-info'].filter(key => request.headers.has(key))
      .map(key => [key, request.headers.get(key)!]));
    let orgId = '';
    let context: Record<string, any> | null = null;
    let contextPermissions: Record<string, unknown> = {};
    if (isInternalWorkflow) {
      if (action !== 'send_automated') return json({ error: 'عملیات داخلی مجاز نیست.' }, 403);
      orgId = asText(body.orgId);
      if (!uuidPattern.test(orgId)) return json({ error: 'سازمان معتبر نیست.' }, 403);
      const plan = await rpc('org_has_plan_feature', { p_org_id: orgId, p_feature_key: 'whatsapp_inbox', p_default_enabled: false });
      if (plan !== true) return json({ error: 'بستهٔ واتساپ برای این سازمان فعال نیست.' }, 403);
    } else {
      if (!token || token === service) return json({ error: 'ورود کاربر لازم است.' }, 401);
      context = await fetchOrganizationRequestContext(backend, service, token, request).catch(() => null);
      orgId = asText(context?.org_id);
      if (!uuidPattern.test(orgId)) return json({ error: 'دسترسی سازمان معتبر نیست.' }, 403);
      contextPermissions = asObject(context?.permissions);
      const plan = await rpc('current_org_has_plan_feature', { p_feature_key: 'whatsapp_inbox', p_default_enabled: false }, token, contextHeaders);
      if (plan !== true) return json({ error: 'بستهٔ واتساپ برای این سازمان فعال نیست.' }, 403);
    }
    const connections = 'whatsapp_inbox_connections?org_id=eq.' + orgId;
    const [connection] = await rest(connections + '&select=session_name,enabled&limit=1');
    if (action === 'send_automated') {
      let userId = '';
      if (!isInternalWorkflow) {
        const permissions = asObject(contextPermissions.__communications);
        if (permissions.edit === false || asObject(permissions.fields).send_whatsapp === false) {
          return json({ error: 'مجوز ارسال واتساپ ندارید.' }, 403);
        }
        const userResponse = await fetch(backend + '/auth/v1/user', {
          headers: { apikey: service, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000),
        });
        userId = userResponse.ok ? asText((await userResponse.json()).id) : '';
        if (!uuidPattern.test(userId)) return json({ error: 'نشست کاربر معتبر نیست.' }, 401);
      }
      if (!connection?.enabled) return json({ error: 'اتصال واتساپ این سازمان فعال نیست.' }, 400);
      const rawTargets = [
        ...(Array.isArray(body.chats) ? body.chats : []),
        ...(Array.isArray(body.phones) ? body.phones : []),
      ];
      const chats = Array.from(new Set(rawTargets.map((item) => normalizeWhatsAppChatId(item)).filter(Boolean))).slice(0, 50);
      if (!chats.length) return json({ error: 'گیرندهٔ معتبر واتساپ پیدا نشد.' }, 400);
      const message = asText(body.text).slice(0, 65_536);
      const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
        .map(asObject)
        .filter((item) => Boolean(allowAttachmentUrl(item.url)))
        .slice(0, 5);
      if (!message && !attachments.length) return json({ error: 'متن یا پیوست معتبر برای ارسال انتخاب نشده است.' }, 400);
      const additions = buildAutomatedAdditions(body.metadata, userId);
      const rows = [];
      const failures: Array<{ chat: string; error: string }> = [];
      let sentCount = 0;
      for (const chat of chats) {
        const [existingThread] = await rest(
          `counterparty_bot_direct_threads?org_id=eq.${orgId}&channel_type=eq.whatsapp&chat_id=eq.${encodeURIComponent(chat)}&select=id,inbox_blocked_at&limit=1`,
        );
        if (existingThread?.inbox_blocked_at) {
          failures.push({ chat, error: 'این گفتگو در صندوق مسدود شده است.' });
          continue;
        }
        try {
          const delivered = await deliverToChat(connection.session_name, chat, message, '', attachments, additions);
          rows.push(...delivered);
          sentCount += 1;
        } catch (err) {
          failures.push({ chat, error: err instanceof RequestError ? err.message : 'ارسال واتساپ ناموفق بود.' });
        }
      }
      if (sentCount === 0) {
        return json({ accepted: false, sentCount: 0, rows: [], failures, error: failures[0]?.error || 'ارسال پیام واتساپ ناموفق بود.' }, 502);
      }
      return json({ accepted: true, sentCount, rows, failures });
    }
    if (['status', 'connect', 'qr', 'disconnect'].includes(action)) {
      if (await rpc('kalam_can_manage_whatsapp_connection', {}, token, contextHeaders) !== true) {
        return json({ error: 'مجوز مدیریت اتصال واتساپ ندارید.' }, 403);
      }
      if (!connection && action !== 'connect') return json({ status: 'NOT_CREATED' });
      const session = asText(connection?.session_name) || 'org-' + orgId;
      if (!sessionPattern.test(session)) throw new RequestError('شناسهٔ اتصال معتبر نیست.', 409);
      const path = '/api/sessions/' + session;
      if (action === 'disconnect') {
        await rest(connections, service, { method: 'PATCH', body: JSON.stringify({ enabled: false }) });
        const stopped = await waha(path + '/logout', {});
        if (!stopped.ok && stopped.status !== 404) throw new RequestError('ارتباط در تازه سیستم قطع شد. خروج از دستگاه در واتساپ را بررسی کنید.', 502);
        return json({ status: 'STOPPED' });
      }
      if (action === 'qr') {
        if (!connection?.enabled) return json({ status: 'STOPPED' });
        const response = await waha('/api/' + session + '/auth/qr?format=image');
        if (!response.ok) return json({ status: 'PENDING' });
        const bytes = await readLimited(response, 512 * 1024);
        return json({ qr: 'data:image/png;base64,' + base64(bytes) });
      }
      const current = await waha(path);
      if (!current.ok && current.status !== 404) throw new RequestError('وضعیت اتصال واتساپ در دسترس نیست.', 502);
      const remote = current.ok ? await current.json() : null;
      if (action === 'status') return json({ status: connection?.enabled ? remote?.status || 'NOT_CREATED' : 'STOPPED' });
      await rest('whatsapp_inbox_connections?on_conflict=org_id', service, {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ org_id: orgId, session_name: session, enabled: true }),
      });
      if (!remote) await providerJson('/api/sessions', { name: session, start: true, config: await sessionConfig(session) });
      else if (remote.status === 'FAILED' || remote.status === 'STOPPED') {
        await providerJson(path + (remote.status === 'FAILED' ? '/restart' : '/start'), {});
      }
      return json({ status: remote?.status === 'WORKING' ? 'WORKING' : 'STARTING' });
    }
    const threadId = asText(body.threadId);
    if (!connection?.enabled || !uuidPattern.test(threadId)) return json({ error: 'گفتگوی واتساپ یا اتصال فعال پیدا نشد.' }, 404);
    const thread = (await rest('counterparty_bot_direct_threads?org_id=eq.' + orgId
      + '&id=eq.' + threadId + '&channel_type=eq.whatsapp&select=id,chat_id,inbox_blocked_at&limit=1', token, { headers: contextHeaders }))[0];
    if (!thread) return json({ error: 'گفتگو در دسترس نیست.' }, 403);
    const permissions = asObject(asObject(context?.permissions).__communications);
    if (['send', 'edit', 'delete', 'react'].includes(action)) {
      if (permissions.edit === false || asObject(permissions.fields).send_whatsapp === false) return json({ error: 'مجوز ارسال واتساپ ندارید.' }, 403);
      const userResponse = await fetch(backend + '/auth/v1/user', {
        headers: { apikey: service, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000),
      });
      const userId = userResponse.ok ? asText((await userResponse.json()).id) : '';
      if (!uuidPattern.test(userId)) return json({ error: 'نشست کاربر معتبر نیست.' }, 401);
      if (action === 'send') return await send(connection.session_name, thread, body, userId);
      const messageId = asText(body.messageId);
      if (!uuidPattern.test(messageId)) throw new RequestError('پیام معتبر نیست.');
      const filter = 'counterparty_bot_direct_messages?org_id=eq.' + orgId + '&direct_thread_id=eq.' + threadId + '&id=eq.' + messageId + '&channel_type=eq.whatsapp';
      const [row] = await rest(filter + '&select=provider_message_id,created_by,direction,message_type,payload', token, { headers: contextHeaders });
      if (!row?.provider_message_id || row.message_type === 'deleted') throw new RequestError('پیام در دسترس نیست.', 404);
      if (action !== 'react' && (row.created_by !== userId || row.direction !== 'outbound')) {
        throw new RequestError('مجوز تغییر این پیام را ندارید.', 403);
      }
      const path = '/api/' + connection.session_name + '/chats/' + encodeURIComponent(asText(thread.chat_id))
        + '/messages/' + encodeURIComponent(row.provider_message_id);
      const payload = asObject(row.payload);
      let changes: Record<string, unknown>;
      if (action === 'react') {
        const liked = body.liked === true;
        const response = await waha('/api/reaction', { session: connection.session_name, messageId: row.provider_message_id, reaction: liked ? '👍' : '' }, 'PUT');
        if (!response.ok) throw new RequestError('ثبت واکنش در واتساپ ناموفق بود.', 502);
        changes = { payload: { ...payload, whatsapp_liked: liked } };
      } else if (action === 'edit') {
        const text = asText(body.text).slice(0, 65_536);
        if (!text || row.message_type !== 'text') throw new RequestError('این پیام قابل ویرایش نیست.');
        const response = await waha(path, { text, linkPreview: false }, 'PUT');
        if (!response.ok) throw new RequestError('ویرایش پیام در واتساپ ناموفق بود.', 502);
        changes = { content_text: text, payload: { ...payload, is_edited: true, edited_at: new Date().toISOString() } };
      } else {
        const response = await waha(path, undefined, 'DELETE');
        if (!response.ok) throw new RequestError('حذف پیام در واتساپ ناموفق بود.', 502);
        changes = { message_type: 'deleted', content_text: null, file_name: null, file_url: null, mime_type: null, payload: { is_deleted: true } };
      }
      await rest(filter, service, { method: 'PATCH', body: JSON.stringify(changes) });
      return json({ ok: true });
    }
    if (action === 'media' && uuidPattern.test(asText(body.messageId))) {
      const row = (await rest('counterparty_bot_direct_messages?org_id=eq.' + orgId + '&direct_thread_id=eq.' + threadId
        + '&id=eq.' + asText(body.messageId) + '&select=payload&limit=1', token, { headers: contextHeaders }))[0];
      const mediaPath = asText(asObject(row?.payload).whatsapp_media_path);
      if (!mediaPath.startsWith('/api/files/') || mediaPath.includes('..')) return json({ error: 'فایل در دسترس نیست.' }, 404);
      const source = await waha(mediaPath);
      if (!source.ok) return json({ error: 'رسانه در واتساپ در دسترس نیست.' }, 404);
      const bytes = await readLimited(source, maxFileBytes);
      return new Response(bytes, { headers: {
        ...cors, 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment',
      } });
    }
    return json({ error: 'عملیات واتساپ شناخته نشد.' }, 400);
  } catch (error) {
    return json({ error: error instanceof RequestError ? error.message : 'عملیات واتساپ کامل نشد.' },
      error instanceof RequestError ? error.status : 500);
  }
});
