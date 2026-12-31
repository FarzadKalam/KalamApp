// @ts-nocheck
import { notificationActions, notificationThread, shouldAlert, supportsBackgroundReply } from './messagePolicy.ts';
import {
  extractNotificationLinkTarget,
  parseAlertsCapabilityVersion,
  parseStructuredNotificationMessage,
  runWithConcurrency,
  shouldRefreshLastUsedAt,
  signNativeActionToken,
  verifyNativeActionToken,
} from './nativePayload.ts';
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

const resolvePreviewImageUrl = async (
  service: any,
  supabaseUrl: string,
  rawUrl: string,
): Promise<string> => {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return '';
  const publicApiBase = (
    String(Deno.env.get('SUPABASE_PUBLIC_URL') || '').trim()
    || String(Deno.env.get('API_EXTERNAL_URL') || '').trim()
    || (supabaseUrl.startsWith('https://') ? supabaseUrl : 'https://api.tazesystem.ir')
  ).replace(/\/+$/, '');
  const absolute = candidate.startsWith('/') ? `${publicApiBase}${candidate}` : candidate;
  let parsed: URL;
  try {
    parsed = new URL(absolute);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';

  const internalOrigin = (() => {
    try { return new URL(supabaseUrl).origin; } catch { return ''; }
  })();
  const publicOrigin = (() => {
    try { return new URL(publicApiBase).origin; } catch { return ''; }
  })();
  const storageMatch = parsed.pathname.match(/^\/storage\/v1\/object\/(?:(authenticated|public|sign)\/)?([^/]+)\/(.+)$/);
  const matchesStorageOrigin = (internalOrigin && parsed.origin === internalOrigin)
    || (publicOrigin && parsed.origin === publicOrigin)
    || parsed.hostname.toLowerCase() === 'api.tazesystem.ir';

  if (storageMatch && matchesStorageOrigin) {
    const mode = storageMatch[1] || '';
    const bucket = decodeURIComponent(storageMatch[2]);
    const objectPath = decodeURIComponent(storageMatch[3]);
    if (mode !== 'public' && mode !== 'sign') {
      try {
        const { data, error } = await service.storage.from(bucket).createSignedUrl(objectPath, 300);
        if (!error && data?.signedUrl) {
          const signedParsed = new URL(data.signedUrl, publicApiBase);
          const rewritten = `${publicApiBase}${signedParsed.pathname}${signedParsed.search}`;
          const finalParsed = new URL(rewritten);
          if (finalParsed.protocol === 'https:' && finalParsed.toString().length <= 700) {
            return finalParsed.toString();
          }
        }
      } catch {
        // Return empty when private signing fails so we never leak internal URLs.
      }
      return '';
    }
  }

  const finalStr = parsed.toString();
  if (parsed.protocol !== 'https:' || finalStr.length > 700) return '';
  return finalStr;
};

const isBotSectionName = (section: unknown): boolean => {
  const s = String(section || '').trim().toLowerCase();
  return s === 'bot_messages' || s === 'bot_group_messages' || s === 'bot_direct_messages' || s === 'bot_group' || s === 'bot_direct';
};

const markItemReadInDb = async (
  service: any,
  orgId: string,
  userId: string,
  item: any,
): Promise<void> => {
  const nowIso = new Date().toISOString();
  const stateSection = item.section === 'sms_messages' ? 'sms' : String(item.section || '').trim();
  if (!stateSection || !item.source_type || !item.source_id) return;

  await service.from('notification_read_states').upsert({
    org_id: orgId,
    user_id: userId,
    section: stateSection,
    source_type: item.source_type,
    source_id: item.source_id,
    read_at: nowIso,
    snoozed_until: null,
    updated_at: nowIso,
  }, { onConflict: 'org_id,user_id,source_type,source_id' });

  const conversationKey = String(item.conversation_key || item.payload?.conversation_key || '').trim();
  const category = String(item.category || item.payload?.category || '').trim().toLowerCase();
  const shouldAdvanceCursor = Boolean(
    conversationKey && item.created_at && (
      (item.section === 'notes' && category !== 'system' && category !== 'assistant' && conversationKey !== 'system')
      || isBotSectionName(item.section)
    ),
  );
  if (!shouldAdvanceCursor) return;

  const channel = isBotSectionName(item.section) ? 'bot' : 'internal';
  const { data: existing } = await service
    .from('communication_read_cursors')
    .select('read_through_at, read_through_id')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .eq('channel', channel)
    .eq('conversation_key', conversationKey)
    .maybeSingle();

  const incomingTs = Date.parse(String(item.created_at));
  const existingTs = existing?.read_through_at ? Date.parse(String(existing.read_through_at)) : Number.NaN;
  const incomingId = String(item.source_id || '');
  const existingId = String(existing?.read_through_id || '');
  const shouldUpdate = !existing
    || !Number.isFinite(existingTs)
    || (Number.isFinite(incomingTs) && incomingTs > existingTs)
    || (Number.isFinite(incomingTs) && incomingTs === existingTs && incomingId > existingId);

  if (shouldUpdate) {
    await service.from('communication_read_cursors').upsert({
      org_id: orgId,
      user_id: userId,
      channel,
      conversation_key: conversationKey,
      read_through_at: item.created_at,
      read_through_id: incomingId || null,
      updated_at: nowIso,
    }, { onConflict: 'org_id,user_id,channel,conversation_key' });
  }
};

const sendFcmV1Notification = async (
  sa: FirebaseServiceAccount,
  deviceToken: string,
  msg: { title: string; body: string; url: string; tag: string; channelId: string; section?: string; native?: Record<string, string | undefined> },
): Promise<{ status: number; ok: boolean; expired: boolean; error?: string }> => {
  const accessToken = await getFirebaseAccessToken(sa);
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  const dataPayload: Record<string, string> = {};
  if (msg.native) {
    for (const [k, v] of Object.entries(msg.native)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        dataPayload[k] = String(v);
      }
    }
  }
  dataPayload.route = msg.url;
  dataPayload.tag = msg.tag;
  if (msg.section) dataPayload.section = String(msg.section);
  dataPayload.title = msg.title;
  dataPayload.body = msg.body;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        ...(msg.native ? { android: { priority: 'HIGH', ttl: '86400s' } } : {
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
        data: dataPayload,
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

  // Silent Android background notification action (read / like / internal reply)
  if (body?.action === 'native_action') {
    const actionSecretSeed = String(Deno.env.get('NOTIFICATION_ACTION_SECRET') || '').trim() || serviceRoleKey;
    const actionToken = String(body?.actionToken || '').trim();
    const kind = String(body?.kind || '').trim().toLowerCase();
    const tokenPayload = await verifyNativeActionToken(actionToken, actionSecretSeed);
    if (!tokenPayload) {
      return json({ success: false, error: 'invalid_or_expired_token' }, 401);
    }

    const allowedActions = tokenPayload.a.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (!['read', 'like', 'reply'].includes(kind) || !allowedActions.includes(kind)) {
      return json({ success: false, error: 'action_not_allowed' }, 403);
    }

    const orgId = tokenPayload.o;
    const userId = tokenPayload.u;
    const itemId = tokenPayload.i;

    const { data: membership, error: memberError } = await service
      .from('user_organization_memberships')
      .select('role_id, is_active')
      .eq('org_id', orgId)
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle();
    if (memberError || !membership) {
      return json({ success: false, error: 'membership_inactive' }, 403);
    }
    const roleId = String(membership.role_id || '').trim() || null;

    const { data: inboxItem, error: itemError } = await service
      .from('notification_inbox_items')
      .select('id, org_id, section, category, source_id, source_type, conversation_key, module_id, record_id, created_at, payload, target_user_ids, target_role_ids, is_org_wide')
      .eq('org_id', orgId)
      .eq('id', itemId)
      .maybeSingle();
    if (itemError || !inboxItem) {
      return json({ success: false, error: 'item_not_found' }, 404);
    }

    const targetUsers = uniqueStrings(inboxItem.target_user_ids);
    const targetRoles = uniqueStrings(inboxItem.target_role_ids);
    const isTargeted = inboxItem.is_org_wide === true
      || targetUsers.includes(userId)
      || Boolean(roleId && targetRoles.includes(roleId));
    if (!isTargeted) {
      return json({ success: false, error: 'not_targeted' }, 403);
    }

    const item: any = { ...inboxItem };
    let noteRow: any = null;
    if (item.section === 'notes' && item.source_type === 'note') {
      const { data: loadedNote, error: noteErr } = await service
        .from('notes')
        .select('id, author_id, module_id, record_id, metadata')
        .eq('org_id', orgId)
        .eq('id', item.source_id)
        .maybeSingle();
      if (noteErr || !loadedNote) {
        return json({ success: false, error: 'note_not_found' }, 404);
      }
      noteRow = loadedNote;
      item.author_id = loadedNote.author_id;
    }

    if (!shouldAlert(item, userId)) {
      return json({ success: false, error: 'alert_not_allowed' }, 403);
    }

    const loadDisplayName = async (): Promise<string> => {
      const { data: profile } = await service
        .from('profiles')
        .select('full_name, first_name, last_name')
        .eq('id', userId)
        .maybeSingle();
      const fullName = String(profile?.full_name || '').trim();
      if (fullName) return fullName;
      const combined = `${String(profile?.first_name || '').trim()} ${String(profile?.last_name || '').trim()}`.trim();
      return combined || 'کاربر سازمان';
    };

    if (kind === 'read') {
      await markItemReadInDb(service, orgId, userId, item);
      return json({ success: true, kind: 'read' });
    }

    if (kind === 'like') {
      if (String(loadedNote?.author_id) === userId) return json({ success:false, error:'own_message' },403);
      if (item.section !== 'notes' || item.source_type !== 'note' || !noteRow) {
        return json({ success: false, error: 'like_unsupported' }, 400);
      }
      const displayName = await loadDisplayName();
      const nowIso = new Date().toISOString();
      const meta = noteRow.metadata && typeof noteRow.metadata === 'object' && !Array.isArray(noteRow.metadata)
        ? noteRow.metadata
        : {};
      const likes = meta.likes && typeof meta.likes === 'object' && !Array.isArray(meta.likes)
        ? { ...meta.likes }
        : {};
      likes[userId] = { user_id: userId, user_name: displayName, liked_at: nowIso };
      const { error: updateErr } = await service
        .from('notes')
        .update({ metadata: { ...meta, likes } })
        .eq('org_id', orgId)
        .eq('id', noteRow.id);
      if (updateErr) {
        return json({ success: false, error: 'like_update_failed' }, 500);
      }
      return json({ success: true, kind: 'like', liked: true });
    }

    // kind === 'reply'
    const replyText = String(body?.text || '').trim();
    if (!replyText || replyText.length > 4000) {
      return json({ success: false, error: 'invalid_reply_text' }, 400);
    }
    if (!supportsBackgroundReply(item) || !noteRow) {
      return json({ success: false, fallbackToApp: true, reason: 'reply_requires_app' });
    }

    const conversationKey = String(item.conversation_key || item.payload?.conversation_key || '').trim();
    let mentionUserIds: string[] = [];
    let mentionRoleIds: string[] = [];
    let replyMetadata: Record<string, any> = {};

    if (conversationKey.startsWith('direct:')) {
      const participants = conversationKey
        .slice('direct:'.length)
        .split(':')
        .map((p) => p.trim())
        .filter(Boolean);
      if (participants.length !== 2 || !participants.includes(userId)) {
        return json({ success: false, error: 'invalid_direct_conversation' }, 403);
      }
      const recipientId = participants.find((p) => p !== userId);
      if (!recipientId) {
        return json({ success: false, error: 'invalid_direct_recipient' }, 400);
      }
      mentionUserIds = [recipientId];
    } else if (conversationKey.startsWith('group:')) {
      const groupId = conversationKey.slice('group:'.length).trim();
      const { data: group, error: groupErr } = await service
        .from('chat_groups')
        .select('id, user_ids, role_ids, created_by')
        .eq('org_id', orgId)
        .eq('id', groupId)
        .maybeSingle();
      if (groupErr || !group?.id) {
        return json({ success: false, error: 'group_not_found' }, 404);
      }
      const groupUserIds = uniqueStrings(group.user_ids);
      const groupRoleIds = uniqueStrings(group.role_ids);
      const isGroupMember = String(group.created_by || '') === userId
        || groupUserIds.includes(userId)
        || Boolean(roleId && groupRoleIds.includes(roleId));
      if (!isGroupMember) {
        return json({ success: false, error: 'not_group_member' }, 403);
      }
      mentionUserIds = groupUserIds.filter((id) => id !== userId);
      mentionRoleIds = groupRoleIds;
      replyMetadata = { chat_group_id: groupId };
    } else {
      return json({ success: false, fallbackToApp: true, reason: 'reply_requires_app' });
    }

    const displayName = await loadDisplayName();
    const { error: insertErr } = await service.from('notes').insert({
      org_id: orgId,
      module_id: noteRow.module_id || item.module_id || null,
      record_id: noteRow.record_id || item.record_id || null,
      content: replyText,
      reply_to: item.source_id,
      mention_user_ids: mentionUserIds,
      mention_role_ids: mentionRoleIds,
      author_id: userId,
      author_name: displayName,
      metadata: replyMetadata,
    });
    if (insertErr) {
      return json({ success: false, error: 'reply_insert_failed' }, 500);
    }
    await markItemReadInDb(service, orgId, userId, item);
    return json({ success: true, kind: 'reply' });
  }

  // Service-role dispatch path (triggers & workflow runner)
  if (!isServiceRole) return json({ error: 'unauthorized' }, 401);

  const actionSecretSeed = String(Deno.env.get('NOTIFICATION_ACTION_SECRET') || '').trim() || serviceRoleKey;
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
  let loadedNote: any = null;
  if (eventKey.startsWith('inbox:')) {
    const {data, error} = await service.from('notification_inbox_items')
      .select('id,section,category,source_id,source_type,conversation_key,module_id,record_id,created_at,payload')
      .eq('org_id',orgId).eq('id',eventKey.slice(6)).maybeSingle();
    if (error || !data) return json({error:'inbox_item_unavailable'}, 409);
    item = {...data, direction: body.direction};
    if (item.section === 'notes' && item.source_type === 'note') {
      const {data:note,error:noteError} = await service.from('notes')
        .select('author_id,author_name,content,module_id,record_id,metadata')
        .eq('org_id',orgId).eq('id',item.source_id).maybeSingle();
      if (noteError || !note) return json({error:'note_unavailable'},409);
      loadedNote = note;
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

  const narrowUserFilter = !isOrgWide && targetRoleIds.length === 0 && targetUserIds.length > 0;
  let webQuery = hasWebPush
    ? service
      .from('web_push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth_key, failure_count, last_used_at')
      .eq('org_id', orgId)
      .is('disabled_at', null)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    : null;
  let nativeQuery = firebaseSa
    ? service
      .from('native_push_tokens')
      .select('id, user_id, token, failure_count, platform, app_version, last_used_at')
      .eq('org_id', orgId)
      .is('disabled_at', null)
    : null;
  if (narrowUserFilter) {
    if (webQuery) webQuery = webQuery.in('user_id', targetUserIds);
    if (nativeQuery) nativeQuery = nativeQuery.in('user_id', targetUserIds);
  }

  const [webSubsRes, nativeToksRes] = await Promise.all([
    webQuery ? webQuery : Promise.resolve({ data: [], error: null }),
    nativeQuery ? nativeQuery : Promise.resolve({ data: [], error: null }),
  ]);

  if (webSubsRes.error && nativeToksRes.error) {
    return json({ error: 'subscription_query_failed' }, 500);
  }
  const webSubscriptions = webSubsRes.data || [];
  const nativeTokens = nativeToksRes.data || [];

  const allUserIds = uniqueStrings([
    ...webSubscriptions.map((entry) => entry.user_id),
    ...nativeTokens.map((entry) => entry.user_id),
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
  const followup = missed && item.source_id
    ? (await service.rpc('missed_call_followup', {p_org_id:orgId, p_ids:[item.source_id]})).data?.[0] : null;
  const callbackNumber = String(followup?.phone || '').replace(/[\s()-]/g, '');
  const followupContactName = String(followup?.contact_name || '').trim();
  const followupPhone = String(followup?.phone || '').trim();
  const callerDisplay = [followupContactName, followupPhone].filter(Boolean).join(' · ')
    || String(body?.title || '').trim()
    || 'شماره ناشناس';
  const title = followup?.called_back
    ? 'تماس ازدست‌رفته (پیگیری‌شده)'
    : missed
      ? (followupContactName ? `تماس ازدست‌رفته · ${followupContactName}` : 'تماس ازدست‌رفته')
      : groupTitle || (item.category==='internal' && sender) || String(body?.title || 'پیام جدید در تازه سیستم').trim();
  const rawMessageBody = missed
    ? followup?.called_back
      ? (followup?.answered_back
        ? `تماس ازدست‌رفته از ${callerDisplay} — پس از آن از خط شرکت تماس برقرار و پاسخ داده شد.`
        : `تماس ازدست‌رفته از ${callerDisplay} — پس از آن از خط شرکت با این شماره تماس گرفته شد.`)
      : [callerDisplay, String(body?.title || '').trim()].filter((v, i, a) => v && !a.slice(0, i).some(prev => prev.includes(v))).join(' · ')
    : String(body?.message || '').trim();
  const parsedMessage = missed
    ? {
      cleanText: rawMessageBody,
      displayBody: rawMessageBody.slice(0, 240) || 'تماس ازدست‌رفته',
      attachments: [],
      primaryImage: null,
      primaryAttachment: null,
    }
    : parseStructuredNotificationMessage(
      rawMessageBody,
      loadedNote?.content,
      item.payload,
      loadedNote?.metadata,
    );
  const messageBody = parsedMessage.displayBody;
  const url = String(body?.url || '/messages?tab=notes&conversation=system').trim();
  const tag = String(body?.tag || `system:${eventKey}`).trim();
  const channelId = mapSectionToAndroidChannelId(body?.section, body?.category);
  const linkTarget = extractNotificationLinkTarget({
    section: item.section,
    moduleId: item.module_id || loadedNote?.module_id || null,
    recordId: item.record_id || loadedNote?.record_id || null,
    primaryUrl: url,
    cleanText: parsedMessage.cleanText,
    attachments: parsedMessage.attachments,
    payload: item.payload,
  });

  let signedPreviewImageUrl = '';
  const hasAlertsV2Target = firebaseSa && nativeTokens.some(
    (tok) => allowedAppUsers.has(String(tok.user_id))
      && tok.platform === 'android'
      && parseAlertsCapabilityVersion(tok.app_version) >= 2,
  );
  if (hasAlertsV2Target && parsedMessage.primaryImage?.url) {
    signedPreviewImageUrl = await resolvePreviewImageUrl(service, supabaseUrl, parsedMessage.primaryImage.url);
  }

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
    await runWithConcurrency(webTargets, 16, async (subscription) => {
      const { error: claimError } = await service.from('web_push_delivery_attempts').insert({
        org_id: orgId,
        subscription_id: subscription.id,
        event_key: eventKey,
        status: 'pending',
      });
      if (claimError?.code === '23505') return;
      if (claimError) { webFailed += 1; return; }

      try {
        const response = await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
        }, JSON.stringify({ ...payload, tag: item.id ? notificationThread(item, orgId, subscription.user_id) : tag }), { TTL: 60 * 60 * 24, urgency: 'high' });
        webSent += 1;
        const nowIso = new Date().toISOString();
        const updates: Promise<any>[] = [
          service.from('web_push_delivery_attempts').update({ status: 'sent', provider_status: Number(response?.statusCode || 201), updated_at: nowIso }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
        ];
        if (shouldRefreshLastUsedAt(subscription.last_used_at, Number(subscription.failure_count || 0))) {
          updates.push(
            service.from('web_push_subscriptions').update({ last_used_at: nowIso, failure_count: 0, updated_at: nowIso }).eq('id', subscription.id),
          );
        }
        await Promise.all(updates);
      } catch (error) {
        webFailed += 1;
        const statusCode = Number(error?.statusCode || 0) || null;
        const expired = statusCode === 404 || statusCode === 410;
        const nowIso = new Date().toISOString();
        await Promise.all([
          service.from('web_push_delivery_attempts').update({ status: expired ? 'expired' : 'failed', provider_status: statusCode, error_message: String(error?.message || 'push_failed').slice(0, 500), updated_at: nowIso }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
          service.from('web_push_subscriptions').update({ disabled_at: expired ? nowIso : null, failure_count: Number(subscription.failure_count || 0) + 1, updated_at: nowIso }).eq('id', subscription.id),
        ]);
      }
    });
  }

  let nativeSent = 0;
  let nativeFailed = 0;
  const nativeTargets = nativeTokens.filter((tok) => allowedAppUsers.has(String(tok.user_id)));
  if (firebaseSa && nativeTargets.length > 0) {
    const payload = item.payload || {};
    const botChannel = String(payload.channel_type || item.category || '');
    const platform = ({ rubika: 'روبیکا', bale: 'بله', telegram: 'تلگرام', whatsapp: 'واتساپ', instagram: 'اینستاگرام' } as Record<string, string>)[botChannel]
      || (item.section === 'instagram_messages' ? 'اینستاگرام' : '');
    const group = Boolean(payload.chat_group_id || payload.bot_group_id || payload.is_group === true);
    const channelLabel = platform ? `${group ? 'گروه' : 'پی وی'} ${platform}`
      : ({ notes: 'پیام داخلی', sms: 'پیامک', voip_calls: 'تماس‌ها' } as Record<string, string>)[item.section] || 'تازه سیستم';
    const isGroup = group ? '1' : '0';
    const firstText = (...values: unknown[]) => values.map(value => typeof value === 'string' ? value.trim() : '')
      .find(value => value && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) || '';
    const normName = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, ' ').trim().toLowerCase();
    const threadId = String(payload.direct_thread_id || '');
    const groupId = String(payload.bot_group_id || '');
    const externalMessengerGroup = group && ['rubika', 'telegram', 'bale'].includes(botChannel);
    const [threadResult, groupResult, authorResult, organization, companySettings] = await Promise.all([
      threadId ? service.from('counterparty_bot_direct_threads')
        .select('display_name,customer_id,supplier_id,employee_id,metadata')
        .eq('org_id', orgId).eq('id', threadId).maybeSingle() : { data: null },
      groupId ? service.from('counterparty_bot_groups')
        .select('group_title,customer_id,supplier_id,employee_id,metadata')
        .eq('org_id', orgId).eq('id', groupId).maybeSingle() : { data: null },
      loadedNote?.author_id ? service.from('profiles').select('avatar_url')
        .eq('org_id', orgId).eq('id', loadedNote.author_id).maybeSingle() : { data: null },
      externalMessengerGroup ? service.from('organizations').select('name').eq('id',orgId).eq('is_active',true).maybeSingle() : { data:null },
      externalMessengerGroup ? service.from('company_settings').select('trade_name,company_full_name,company_name').eq('org_id',orgId).limit(1).maybeSingle() : { data:null },
    ]);
    const orgDisplayName = externalMessengerGroup
      ? firstText(
        companySettings.data?.trade_name,
        companySettings.data?.company_full_name,
        companySettings.data?.company_name,
        organization.data?.name,
      )
      : '';
    const thread = threadResult.data;
    const botGroup = groupResult.data;
    const linked = botGroup || thread;
    const target = linked?.customer_id ? { table: 'customers', id: linked.customer_id }
      : linked?.supplier_id ? { table: 'suppliers', id: linked.supplier_id }
      : linked?.employee_id ? { table: 'employees', id: linked.employee_id } : null;
    const { data: contact } = target
      ? await service.from(target.table).select('full_name,image_url')
        .eq('org_id', orgId).eq('id', target.id).maybeSingle()
      : { data: null };
    const nativeTitle = missed ? title : firstText(groupTitle, botGroup?.group_title,
      group ? payload.group_title : contact?.full_name, thread?.display_name, contact?.full_name,
      payload.conversation_title, payload.contact_name, payload.sender_display_name, title) || channelLabel;
    const avatar = [payload.conversation_avatar_url, payload.group_avatar_url, linked?.metadata?.avatar_url, contact?.image_url,
      authorResult.data?.avatar_url, payload.author_avatar_url, payload.sender_avatar_url, payload.avatar_url]
      .find(value => typeof value === 'string' && /^https:\/\//i.test(value) && value.length <= 900);
    const nativeSender = (externalMessengerGroup || (group && platform))
      ? [payload.sender_display_name,payload.sender_name,sender].map(v=>firstText(v)).find(v=>v && normName(v)!==normName(nativeTitle)) || platform
      : platform && !group ? nativeTitle
      : firstText(sender, payload.sender_display_name, payload.sender_name, nativeTitle);
    const canBgReply = supportsBackgroundReply(item) ? '1' : '0';

    await runWithConcurrency(nativeTargets, 16, async (tok) => {
      const { error: claimError } = await service.from('native_push_delivery_attempts').insert({
        org_id: orgId,
        token_id: tok.id,
        event_key: eventKey,
        status: 'pending',
      });
      if (claimError?.code === '23505') return;
      if (claimError) { nativeFailed += 1; return; }

      try {
        const alertsVer = tok.platform === 'android' ? parseAlertsCapabilityVersion(tok.app_version) : 0;
        let nativeData: Record<string, string | undefined> | undefined;
        if (alertsVer >= 1) {
          const actionsStr = item.id
            ? notificationActions(item, { hasLink: Boolean(linkTarget), alertsVersion: alertsVer })
            : '';
          let actionToken = '';
          if (
            alertsVer >= 2
            && item.id
            && (actionsStr.includes('read') || actionsStr.includes('like') || actionsStr.includes('reply'))
          ) {
            actionToken = await signNativeActionToken(
              { o: orgId, u: String(tok.user_id), i: String(item.id), a: actionsStr },
              actionSecretSeed,
            );
          }
          nativeData = {
            taze: '1',
            channel: missed ? 'taze_missed' : channelId,
            org: orgId,
            viewer: String(tok.user_id),
            itemId: String(item.id || ''),
            actions: actionsStr,
            group: isGroup,
            sender: nativeSender,
            label: externalMessengerGroup ? [channelLabel, orgDisplayName].filter(Boolean).join(' - ') : channelLabel,
            ...(missed && /^\+?\d{3,16}$/.test(callbackNumber) ? { callbackNumber, callbackId:String(item.source_id) } : {}),
            ...(avatar ? { avatarUrl: avatar } : {}),
          };
          if (alertsVer >= 2) {
            if (actionToken) nativeData.actionToken = actionToken;
            nativeData.bgReply = canBgReply;
            if (linkTarget) {
              nativeData.linkKind = linkTarget.kind;
              if (linkTarget.route) nativeData.linkRoute = linkTarget.route;
              if (linkTarget.url) nativeData.linkUrl = linkTarget.url;
              if (linkTarget.label) nativeData.linkLabel = linkTarget.label;
              if (linkTarget.badge) nativeData.linkBadge = linkTarget.badge;
            }
            if (parsedMessage.primaryAttachment) {
              nativeData.mediaType = parsedMessage.primaryAttachment.fileType;
              if (parsedMessage.primaryAttachment.mimeType) nativeData.mediaMime = parsedMessage.primaryAttachment.mimeType;
              if (parsedMessage.primaryAttachment.name) nativeData.mediaName = parsedMessage.primaryAttachment.name.slice(0, 80);
            }
            if (signedPreviewImageUrl) {
              nativeData.mediaType = 'image';
              nativeData.mediaUrl = signedPreviewImageUrl;
            }
          }
        }

        const res = await sendFcmV1Notification(firebaseSa, tok.token, {
          title: nativeTitle,
          body: messageBody,
          url,
          tag: item.id ? notificationThread(item, orgId, tok.user_id) : tag,
          channelId,
          section: body?.section,
          native: nativeData,
        });
        const nowIso = new Date().toISOString();
        if (res.ok) {
          nativeSent += 1;
          const updates: Promise<any>[] = [
            service.from('native_push_delivery_attempts').update({ status: 'sent', provider_status: res.status, updated_at: nowIso }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
          ];
          if (shouldRefreshLastUsedAt(tok.last_used_at, Number(tok.failure_count || 0))) {
            updates.push(
              service.from('native_push_tokens').update({ last_used_at: nowIso, failure_count: 0, updated_at: nowIso }).eq('id', tok.id),
            );
          }
          await Promise.all(updates);
        } else {
          nativeFailed += 1;
          await Promise.all([
            service.from('native_push_delivery_attempts').update({ status: res.expired ? 'expired' : 'failed', provider_status: res.status, error_message: res.error, updated_at: nowIso }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
            service.from('native_push_tokens').update({ disabled_at: res.expired ? nowIso : null, failure_count: Number(tok.failure_count || 0) + 1, updated_at: nowIso }).eq('id', tok.id),
          ]);
        }
      } catch (error) {
        nativeFailed += 1;
        const nowIso = new Date().toISOString();
        await Promise.all([
          service.from('native_push_delivery_attempts').update({ status: 'failed', error_message: String(error?.message || 'fcm_failed').slice(0, 500), updated_at: nowIso }).eq('org_id', orgId).eq('token_id', tok.id).eq('event_key', eventKey),
          service.from('native_push_tokens').update({ failure_count: Number(tok.failure_count || 0) + 1, updated_at: nowIso }).eq('id', tok.id),
        ]);
      }
    });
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
