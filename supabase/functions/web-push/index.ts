// @ts-nocheck
import { notificationActions, notificationThread, shouldAlert } from './messagePolicy.ts';
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
  },
});

const uniqueStrings = (value: unknown) => Array.from(new Set(
  (Array.isArray(value) ? value : []).map((item) => String(item || '').trim()).filter(Boolean),
));

const mapSectionToPolicyChannel = (
  section: string,
  chatGroupId?: string | null,
): string | null => {
  const s = String(section || '').trim().toLowerCase();
  if (s === 'sms' || s === 'sms_messages') return 'sms';
  if (s === 'voip' || s === 'voip_calls') return 'voip';
  if (s === 'instagram' || s === 'instagram_messages') return 'instagram';
  if (s === 'bot_group' || s === 'bot_group_messages' || s === 'bot_messages') return 'bot_group';
  if (s === 'bot_direct' || s === 'bot_direct_messages') return 'bot_direct';
  if (s === 'email' || s === 'email_messages') return 'email';
  if (s === 'notes' && String(chatGroupId || '').trim()) return 'internal_groups';
  return null;
};

const mapSectionToAndroidChannelId = (section?: string | null, category?: string | null): string => {
  const s = String(section || '').trim().toLowerCase();
  const c = String(category || '').trim().toLowerCase();
  if (s === 'voip' || s === 'voip_calls') return 'taze_calls';
  if (s === 'tasks' || s === 'responsibilities') return 'taze_tasks';
  if (s === 'notes' && c === 'agent') return 'taze_agents';
  if (
    s === 'notes' && c !== 'system'
    || s === 'sms' || s === 'sms_messages'
    || s === 'instagram' || s === 'instagram_messages'
    || s === 'bot_group' || s === 'bot_group_messages'
    || s === 'bot_direct' || s === 'bot_direct_messages'
    || s === 'bot_messages'
    || s === 'email' || s === 'email_messages'
  ) {
    return 'taze_messages';
  }
  return 'taze_system';
};

const isRoleAllowedForPush = (
  permissions: Record<string, any> | null | undefined,
  channelKey: string | null,
  directionRaw: string | null | undefined,
  mode: 'web' | 'app',
): boolean => {
  if (!channelKey) return true;
  const comm = permissions?.__communications;
  if (!comm || typeof comm !== 'object') return true;
  if (comm.view === false) return false;
  const policy = comm.channel_policies?.[channelKey];
  if (!policy || typeof policy !== 'object') return true;
  if (policy.enabled === false) return false;
  if (mode === 'app') {
    const appAllowed = policy.app_notify === undefined ? policy.notify !== false : policy.app_notify !== false;
    if (!appAllowed) return false;
  } else if (policy.notify === false) {
    return false;
  }
  const dir = String(directionRaw || 'inbound').trim().toLowerCase();
  if (dir === 'outbound' || dir === 'outgoing' || dir === 'sent') {
    if (policy.view_outbound === false) return false;
  } else {
    if (policy.view_inbound === false) return false;
  }
  return true;
};

// Pure Web Crypto RS256 OAuth2 token cache for Firebase HTTP v1 API.
type FirebaseServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

let cachedFcmToken: { token: string; expiresAt: number; projectId: string } | null = null;

const base64UrlEncodeBytes = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const base64UrlEncodeText = (text: string): string =>
  base64UrlEncodeBytes(new TextEncoder().encode(text));

const loadFirebaseServiceAccount = (): FirebaseServiceAccount | null => {
  const b64 = String(Deno.env.get('FIREBASE_SERVICE_ACCOUNT_B64') || '').trim();
  const raw = String(Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') || '').trim();
  try {
    const decoded = b64 ? atob(b64) : raw;
    if (!decoded) return null;
    const parsed = JSON.parse(decoded);
    if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
      return {
        project_id: String(parsed.project_id),
        client_email: String(parsed.client_email),
        private_key: String(parsed.private_key),
      };
    }
  } catch {
    return null;
  }
  return null;
};

const pemToPkcs8Bytes = (pem: string): Uint8Array => {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const getFirebaseAccessToken = async (sa: FirebaseServiceAccount): Promise<string> => {
  if (
    cachedFcmToken
    && cachedFcmToken.projectId === sa.project_id
    && cachedFcmToken.expiresAt > Date.now() + 60_000
  ) {
    return cachedFcmToken.token;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncodeText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64UrlEncodeText(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Bytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  const jwt = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => '');
    throw new Error(`fcm_oauth_failed_${tokenResp.status}:${errText.slice(0, 180)}`);
  }
  const tokenJson = await tokenResp.json();
  const accessToken = String(tokenJson?.access_token || '').trim();
  const expiresInSec = Math.max(300, Number(tokenJson?.expires_in || 3600));
  if (!accessToken) throw new Error('fcm_oauth_empty_token');
  cachedFcmToken = {
    token: accessToken,
    expiresAt: Date.now() + expiresInSec * 1000,
    projectId: sa.project_id,
  };
  return accessToken;
};

const sendFcmV1Notification = async (
  sa: FirebaseServiceAccount,
  deviceToken: string,
  msg: { title: string; body: string; url: string; tag: string; channelId: string; section?: string; native?: Record<string,string> },
): Promise<{ status: number; ok: boolean; expired: boolean; error?: string }> => {
  const accessToken = await getFirebaseAccessToken(sa);
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        ...(msg.native ? {android:{priority:'HIGH',ttl:'86400s'}} : {
        notification: {
          title: msg.title,
          body: msg.body,
        },
        android: {
          priority: 'HIGH',

          notification: {
            channel_id: msg.channelId,
            tag: msg.tag,
            sound: 'default',
            default_vibrate_timings: true,
            color: '#F82377',
          },
        },
        }),
        data: {
          ...msg.native,
          route: msg.url,
          tag: msg.tag,
          section: String(msg.section || ''),
          title: msg.title,
          body: msg.body,
        },
      },
    }),
  });
  if (resp.ok) return { status: resp.status, ok: true, expired: false };
  const errBody = await resp.text().catch(() => '');
  const upper = errBody.toUpperCase();
  const expired = resp.status === 404 || upper.includes('UNREGISTERED') || upper.includes('REGISTRATION_TOKEN_NOT_REGISTERED');
  return {
    status: resp.status,
    ok: false,
    expired,
    error: errBody.slice(0, 400) || `fcm_http_${resp.status}`,
  };
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS_HEADERS });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = String(Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = String(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const authorization = String(request.headers.get('Authorization') || '').trim();
  if (!supabaseUrl || !serviceRoleKey || !authorization.startsWith('Bearer ')) {
    return json({ error: 'unauthorized' }, 401);
  }

  const vapidPublicKey = String(Deno.env.get('WEB_PUSH_VAPID_PUBLIC_KEY') || '').trim();
  const vapidPrivateKey = String(Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY') || '').trim();
  const vapidSubject = String(Deno.env.get('WEB_PUSH_VAPID_SUBJECT') || 'mailto:support@tazesystem.ir').trim();
  const hasWebPush = Boolean(vapidPublicKey && vapidPrivateKey);
  if (hasWebPush) {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  }

  const firebaseSa = loadFirebaseServiceAccount();
  if (!hasWebPush && !firebaseSa) {
    return json({ error: 'push_not_configured' }, 503);
  }

  const bearerToken = authorization.slice('Bearer '.length).trim();
  const isServiceRole = bearerToken === serviceRoleKey;
  const body = await request.json().catch(() => ({}));
  const service = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  // Authenticated self-test push: delivers to BOTH active Web Push subscriptions AND active FCM tokens.
  if (body?.action === 'test_self') {
    const { data: authData, error: authErr } = await service.auth.getUser(bearerToken);
    if (authErr || !authData?.user?.id) return json({ error: 'unauthorized' }, 401);
    const userId = String(authData.user.id);
    const requestedOrgId = String(body?.orgId || '').trim();
    const title = String(body?.title || 'اعلان تستی تازه سیستم').trim();
    const messageText = String(body?.message || 'اعلان‌های مرورگر و گوشی شما با موفقیت فعال و متصل شدند.').trim();
    const url = String(body?.url || '/messages').trim();

    let webSent = 0;
    let webFailed = 0;
    let webTargeted = 0;
    if (hasWebPush) {
      let subQuery = service
        .from('web_push_subscriptions')
        .select('id, org_id, user_id, endpoint, p256dh, auth_key, failure_count')
        .eq('user_id', userId)
        .is('disabled_at', null)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
      if (requestedOrgId) subQuery = subQuery.eq('org_id', requestedOrgId);
      const { data: subs } = await subQuery;
      const targets = subs || [];
      webTargeted = targets.length;
      const payload = JSON.stringify({
        title,
        body: messageText,
        url,
        tag: 'tazesystem-test-self',
        forceShow: true,
        timestamp: Date.now(),
      });
      for (const subscription of targets) {
        try {
          await webpush.sendNotification({
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
          }, payload, { TTL: 300, urgency: 'high' });
          webSent += 1;
          await service.from('web_push_subscriptions').update({
            last_used_at: new Date().toISOString(),
            failure_count: 0,
            updated_at: new Date().toISOString(),
          }).eq('id', subscription.id);
        } catch (error) {
          webFailed += 1;
          const statusCode = Number(error?.statusCode || 0) || null;
          const expired = statusCode === 404 || statusCode === 410;
          await service.from('web_push_subscriptions').update({
            disabled_at: expired ? new Date().toISOString() : null,
            failure_count: Number(subscription.failure_count || 0) + 1,
            updated_at: new Date().toISOString(),
          }).eq('id', subscription.id);
        }
      }
    }

    let nativeSent = 0;
    let nativeFailed = 0;
    let nativeTargeted = 0;
    if (firebaseSa) {
      let tokQuery = service
        .from('native_push_tokens')
        .select('id, org_id, user_id, token, failure_count')
        .eq('user_id', userId)
        .is('disabled_at', null);
      if (requestedOrgId) tokQuery = tokQuery.eq('org_id', requestedOrgId);
      const { data: toks } = await tokQuery;
      const targets = toks || [];
      nativeTargeted = targets.length;
      for (const tok of targets) {
        try {
          const res = await sendFcmV1Notification(firebaseSa, tok.token, {
            title,
            body: messageText,
            url,
            tag: 'tazesystem-test-self',
            channelId: 'taze_system',
            section: 'system',
          });
          if (res.ok) {
            nativeSent += 1;
            await service.from('native_push_tokens').update({
              last_used_at: new Date().toISOString(),
              failure_count: 0,
              updated_at: new Date().toISOString(),
            }).eq('id', tok.id);
          } else {
            nativeFailed += 1;
            await service.from('native_push_tokens').update({
              disabled_at: res.expired ? new Date().toISOString() : null,
              failure_count: Number(tok.failure_count || 0) + 1,
              updated_at: new Date().toISOString(),
            }).eq('id', tok.id);
          }
        } catch {
          nativeFailed += 1;
        }
      }
    }

    return json({
      success: true,
      targeted: webTargeted + nativeTargeted,
      sent: webSent + nativeSent,
      failed: webFailed + nativeFailed,
      web: { targeted: webTargeted, sent: webSent, failed: webFailed },
      native: { targeted: nativeTargeted, sent: nativeSent, failed: nativeFailed },
    });
  }

  // Service-role dispatch path (triggers & workflow runner)
  if (!isServiceRole) return json({ error: 'unauthorized' }, 401);

  const orgId = String(body?.orgId || '').trim();
  const eventKey = String(body?.eventKey || '').trim();
  const targetUserIds = uniqueStrings(body?.targetUserIds);
  const targetRoleIds = uniqueStrings(body?.targetRoleIds);
  const isOrgWide = body?.isOrgWide === true;
  if (!orgId || !eventKey || (!isOrgWide && targetUserIds.length === 0 && targetRoleIds.length === 0)) {
    return json({ error: 'invalid_payload' }, 400);
  }

  // Inbox audiences include authors to keep sent history accessible.
  let item: any = { section: body.section, direction: body.direction, source_id: eventKey };
  let sender = '', groupTitle = '';
  if (eventKey.startsWith('inbox:')) {
    const {data, error} = await service.from('notification_inbox_items')
      .select('id,section,category,source_id,source_type,conversation_key,payload')
      .eq('org_id',orgId).eq('id',eventKey.slice(6)).maybeSingle();
    if (error || !data) return json({error:'inbox_item_unavailable'}, 409);
    item = {...data, direction: body.direction};
    if (item.section === 'notes' && item.source_type === 'note') {
      const {data:note,error:noteError} = await service.from('notes').select('author_id,author_name')
        .eq('org_id',orgId).eq('id',item.source_id).maybeSingle();
      if (noteError || !note) return json({error:'note_unavailable'},409);
      item.author_id = note.author_id;
      sender = String(note.author_name || '').trim();
      if (item.payload?.chat_group_id) {
        const {data:group} = await service.from('chat_groups').select('name')
          .eq('org_id',orgId).eq('id',item.payload.chat_group_id).maybeSingle();
        groupTitle = group?.name || '';
      }
    }
    if (item.section === 'voip_calls' && ['ringing','answered','connected','active'].includes(item.category)) {
      return json({success:true,targeted:0});
    }
  }
  const [webSubsRes, nativeToksRes] = await Promise.all([
    hasWebPush
      ? service
        .from('web_push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth_key, failure_count')
        .eq('org_id', orgId)
        .is('disabled_at', null)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
      : Promise.resolve({ data: [], error: null }),
    firebaseSa
      ? service
        .from('native_push_tokens')
        .select('id, user_id, token, failure_count, platform, app_version')
        .eq('org_id', orgId)
        .is('disabled_at', null)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (webSubsRes.error && nativeToksRes.error) {
    return json({ error: 'subscription_query_failed' }, 500);
  }
  const webSubscriptions = webSubsRes.data || [];
  const nativeTokens = nativeToksRes.data || [];

  const allUserIds = uniqueStrings([
    ...webSubscriptions.map((item) => item.user_id),
    ...nativeTokens.map((item) => item.user_id),
  ]);
  const { data: memberships, error: membershipsError } = allUserIds.length > 0
    ? await service
      .from('user_organization_memberships')
      .select('user_id, role_id, org_id, is_active')
      .eq('org_id', orgId)
      .eq('is_active', true)
      .in('user_id', allUserIds)
    : { data: [], error: null };
  if (membershipsError) return json({ error: 'recipient_query_failed' }, 500);

  const matchedMemberships = (memberships || []).filter((membership) => shouldAlert(item, String(membership.user_id)) && (
    isOrgWide
    || targetUserIds.includes(String(membership.user_id))
    || targetRoleIds.includes(String(membership.role_id || ''))
  ));

  const policyChannel = mapSectionToPolicyChannel(body?.section, body?.chatGroupId);
  const rolePermissionsById = new Map<string, Record<string, any>>();
  if (policyChannel && matchedMemberships.length > 0) {
    const roleIds = uniqueStrings(matchedMemberships.map((m) => m.role_id));
    if (roleIds.length > 0) {
      const { data: roleRows } = await service
        .from('org_roles')
        .select('id, permissions')
        .eq('org_id', orgId)
        .in('id', roleIds);
      for (const row of roleRows || []) {
        rolePermissionsById.set(String(row.id), row.permissions || {});
      }
    }
  }

  const allowedWebUsers = new Set(
    matchedMemberships
      .filter((m) => !policyChannel || isRoleAllowedForPush(m.role_id ? rolePermissionsById.get(String(m.role_id)) : null, policyChannel, body?.direction, 'web'))
      .map((m) => String(m.user_id)),
  );
  const allowedAppUsers = new Set(
    matchedMemberships
      .filter((m) => !policyChannel || isRoleAllowedForPush(m.role_id ? rolePermissionsById.get(String(m.role_id)) : null, policyChannel, body?.direction, 'app'))
      .map((m) => String(m.user_id)),
  );

  const missed = item.section === 'voip_calls' && ['missed','no_answer','unanswered'].includes(item.category);
  const title = missed ? 'تماس ازدست‌رفته' : groupTitle || (item.category==='internal' && sender) || String(body?.title || 'پیام جدید در تازه سیستم').trim();
  const messageBody = String((missed ? body?.title : body?.message) || '').trim();
  const url = String(body?.url || '/messages?tab=notes&conversation=system').trim();
  const tag = String(body?.tag || `system:${eventKey}`).trim();
  const channelId = mapSectionToAndroidChannelId(body?.section, body?.category);

  let webSent = 0;
  let webFailed = 0;
  const webTargets = webSubscriptions.filter((sub) => allowedWebUsers.has(String(sub.user_id)));
  if (hasWebPush && webTargets.length > 0) {
    const payload = {
      title,
      body: messageBody,
      url,
      tag,
      section: String(body?.section || '').trim() || undefined,
      forceShow: body?.forceShow === true,
      eventKey,
      timestamp: Date.now(),
    };
    for (const subscription of webTargets) {
      const { error: claimError } = await service.from('web_push_delivery_attempts').insert({
        org_id: orgId,
        subscription_id: subscription.id,
        event_key: eventKey,
        status: 'pending',
      });
      if (claimError?.code === '23505') continue;
      if (claimError) { webFailed += 1; continue; }

      try {
        const response = await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
        }, JSON.stringify({...payload,tag:item.id ? notificationThread(item,orgId,subscription.user_id) : tag}), { TTL: 60 * 60 * 24, urgency: 'high' });
        webSent += 1;
        await Promise.all([
          service.from('web_push_delivery_attempts').update({ status: 'sent', provider_status: Number(response?.statusCode || 201), updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
          service.from('web_push_subscriptions').update({ last_used_at: new Date().toISOString(), failure_count: 0, updated_at: new Date().toISOString() }).eq('id', subscription.id),
        ]);
      } catch (error) {
        webFailed += 1;
        const statusCode = Number(error?.statusCode || 0) || null;
        const expired = statusCode === 404 || statusCode === 410;
        await Promise.all([
          service.from('web_push_delivery_attempts').update({ status: expired ? 'expired' : 'failed', provider_status: statusCode, error_message: String(error?.message || 'push_failed').slice(0, 500), updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
          service.from('web_push_subscriptions').update({ disabled_at: expired ? new Date().toISOString() : null, failure_count: Number(subscription.failure_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', subscription.id),
        ]);
      }
    }
  }

  let nativeSent = 0;
  let nativeFailed = 0;
  const nativeTargets = nativeTokens.filter((tok) => allowedAppUsers.has(String(tok.user_id)));
  if (firebaseSa && nativeTargets.length > 0) {
    for (const tok of nativeTargets) {
      const { error: claimError } = await service.from('native_push_delivery_attempts').insert({
        org_id: orgId,
        token_id: tok.id,
        event_key: eventKey,
        status: 'pending',
      });
      if (claimError?.code === '23505') continue;
      if (claimError) { nativeFailed += 1; continue; }

      try {
        const res = await sendFcmV1Notification(firebaseSa, tok.token, {
          title,
          body: messageBody,
          url,
          tag: item.id ? notificationThread(item,orgId,tok.user_id) : tag,
          channelId,
          section: body?.section,
          native: tok.platform==='android' && tok.app_version?.endsWith('+alerts1') ? {
            taze:'1', channel:missed?'taze_missed':channelId, org:orgId,viewer:tok.user_id,
            itemId:item.id || '', actions:item.id ? notificationActions(item) : '',
            group:item.payload?.chat_group_id || item.payload?.bot_group_id ? '1':'0',
            sender:sender || title,
            label:({rubika:'روبیکا',bale:'بله',telegram:'تلگرام',whatsapp:'واتساپ'} as Record<string,string>)[item.category]
              || ({notes:'پیام داخلی',sms:'پیامک',voip_calls:'تماس‌ها',instagram_messages:'اینستاگرام'} as Record<string,string>)[item.section] || 'تازه سیستم',
          } : undefined,
        });
        if (res.ok) {
          nativeSent += 1;
          await Promise.all([
            service.from('native_push_delivery_attempts').update({ status: 'sent', provider_status: res.status, updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
            service.from('native_push_tokens').update({ last_used_at: new Date().toISOString(), failure_count: 0, updated_at: new Date().toISOString() }).eq('id', tok.id),
          ]);
        } else {
          nativeFailed += 1;
          await Promise.all([
            service.from('native_push_delivery_attempts').update({ status: res.expired ? 'expired' : 'failed', provider_status: res.status, error_message: res.error, updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
            service.from('native_push_tokens').update({ disabled_at: res.expired ? new Date().toISOString() : null, failure_count: Number(tok.failure_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', tok.id),
          ]);
        }
      } catch (error) {
        nativeFailed += 1;
        await Promise.all([
          service.from('native_push_delivery_attempts').update({ status: 'failed', error_message: String(error?.message || 'fcm_failed').slice(0, 500), updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
          service.from('native_push_tokens').update({ failure_count: Number(tok.failure_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', tok.id),
        ]);
      }
    }
  }

  return json({
    success: true,
    targeted: webTargets.length + nativeTargets.length,
    sent: webSent + nativeSent,
    failed: webFailed + nativeFailed,
    web: { targeted: webTargets.length, sent: webSent, failed: webFailed },
    native: { targeted: nativeTargets.length, sent: nativeSent, failed: nativeFailed },
  });
});
