// @ts-nocheck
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
  if (s === 'bot_group' || s === 'bot_group_messages') return 'bot_group';
  if (s === 'bot_direct' || s === 'bot_direct_messages') return 'bot_direct';
  if (s === 'email' || s === 'email_messages') return 'email';
  if (s === 'notes' && String(chatGroupId || '').trim()) return 'internal_groups';
  return null;
};

const isRoleAllowedForPush = (
  permissions: Record<string, any> | null | undefined,
  channelKey: string | null,
  directionRaw?: string | null,
): boolean => {
  if (!channelKey) return true;
  const comm = permissions?.__communications;
  if (!comm || typeof comm !== 'object') return true;
  if (comm.view === false) return false;
  const policy = comm.channel_policies?.[channelKey];
  if (!policy || typeof policy !== 'object') return true;
  if (policy.enabled === false) return false;
  if (policy.notify === false) return false;
  const dir = String(directionRaw || 'inbound').trim().toLowerCase();
  if (dir === 'outbound' || dir === 'outgoing' || dir === 'sent') {
    if (policy.view_outbound === false) return false;
  } else {
    if (policy.view_inbound === false) return false;
  }
  return true;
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
  if (!vapidPublicKey || !vapidPrivateKey) return json({ error: 'web_push_not_configured' }, 503);

  const bearerToken = authorization.slice('Bearer '.length).trim();
  const isServiceRole = bearerToken === serviceRoleKey;
  const body = await request.json().catch(() => ({}));
  const service = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  // Authenticated self-test push: lets any user verify browser/PWA OS push directly.
  if (body?.action === 'test_self') {
    const { data: authData, error: authErr } = await service.auth.getUser(bearerToken);
    if (authErr || !authData?.user?.id) return json({ error: 'unauthorized' }, 401);
    const userId = String(authData.user.id);
    const requestedOrgId = String(body?.orgId || '').trim();

    let subQuery = service
      .from('web_push_subscriptions')
      .select('id, org_id, user_id, endpoint, p256dh, auth_key, failure_count')
      .eq('user_id', userId)
      .is('disabled_at', null)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    if (requestedOrgId) subQuery = subQuery.eq('org_id', requestedOrgId);

    const { data: subs, error: subsErr } = await subQuery;
    if (subsErr) return json({ error: 'subscription_query_failed' }, 500);
    const targets = subs || [];

    const payload = JSON.stringify({
      title: String(body?.title || 'اعلان تستی تازه سیستم').trim(),
      body: String(body?.message || 'اعلان‌های مرورگر و گوشی شما با موفقیت فعال و متصل شدند.').trim(),
      url: String(body?.url || '/messages').trim(),
      tag: 'tazesystem-test-self',
      forceShow: true,
      timestamp: Date.now(),
    });

    let sent = 0;
    let failed = 0;
    for (const subscription of targets) {
      try {
        await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
        }, payload, { TTL: 300, urgency: 'high' });
        sent += 1;
        await service.from('web_push_subscriptions').update({
          last_used_at: new Date().toISOString(),
          failure_count: 0,
          updated_at: new Date().toISOString(),
        }).eq('id', subscription.id);
      } catch (error) {
        failed += 1;
        const statusCode = Number(error?.statusCode || 0) || null;
        const expired = statusCode === 404 || statusCode === 410;
        await service.from('web_push_subscriptions').update({
          disabled_at: expired ? new Date().toISOString() : null,
          failure_count: Number(subscription.failure_count || 0) + 1,
          updated_at: new Date().toISOString(),
        }).eq('id', subscription.id);
      }
    }

    return json({ success: true, targeted: targets.length, sent, failed });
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

  const { data: subscriptions, error: subscriptionsError } = await service
    .from('web_push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth_key, failure_count')
    .eq('org_id', orgId)
    .is('disabled_at', null)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
  if (subscriptionsError) return json({ error: 'subscription_query_failed' }, 500);

  const subscribedUserIds = uniqueStrings((subscriptions || []).map((item) => item.user_id));
  const { data: memberships, error: membershipsError } = subscribedUserIds.length > 0
    ? await service.from('user_organization_memberships').select('user_id, role_id, org_id, is_active').eq('org_id', orgId).eq('is_active', true).in('user_id', subscribedUserIds)
    : { data: [], error: null };
  if (membershipsError) return json({ error: 'recipient_query_failed' }, 500);

  const matchedMemberships = (memberships || []).filter((membership) => (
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

  const allowedUsers = new Set(
    matchedMemberships
      .filter((membership) => {
        if (!policyChannel) return true;
        const perms = membership.role_id ? rolePermissionsById.get(String(membership.role_id)) : null;
        return isRoleAllowedForPush(perms, policyChannel, body?.direction);
      })
      .map((membership) => String(membership.user_id)),
  );
  const targets = (subscriptions || []).filter((subscription) => allowedUsers.has(String(subscription.user_id)));

  const payload = JSON.stringify({
    title: String(body?.title || 'پیام جدید در تازه سیستم').trim(),
    body: String(body?.message || '').trim(),
    url: String(body?.url || '/messages?tab=notes&conversation=system').trim(),
    tag: String(body?.tag || `system:${eventKey}`).trim(),
    section: String(body?.section || '').trim() || undefined,
    forceShow: body?.forceShow === true,
    eventKey,
    timestamp: Date.now(),
  });

  let sent = 0;
  let failed = 0;
  for (const subscription of targets) {
    const { error: claimError } = await service.from('web_push_delivery_attempts').insert({
      org_id: orgId,
      subscription_id: subscription.id,
      event_key: eventKey,
      status: 'pending',
    });
    if (claimError?.code === '23505') continue;
    if (claimError) { failed += 1; continue; }

    try {
      const response = await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
      }, payload, { TTL: 60 * 60 * 24, urgency: 'high' });
      sent += 1;
      await Promise.all([
        service.from('web_push_delivery_attempts').update({ status: 'sent', provider_status: Number(response?.statusCode || 201), updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
        service.from('web_push_subscriptions').update({ last_used_at: new Date().toISOString(), failure_count: 0, updated_at: new Date().toISOString() }).eq('id', subscription.id),
      ]);
    } catch (error) {
      failed += 1;
      const statusCode = Number(error?.statusCode || 0) || null;
      const expired = statusCode === 404 || statusCode === 410;
      await Promise.all([
        service.from('web_push_delivery_attempts').update({ status: expired ? 'expired' : 'failed', provider_status: statusCode, error_message: String(error?.message || 'push_failed').slice(0, 500), updated_at: new Date().toISOString() }).eq('org_id', orgId).eq('subscription_id', subscription.id).eq('event_key', eventKey),
        service.from('web_push_subscriptions').update({ disabled_at: expired ? new Date().toISOString() : null, failure_count: Number(subscription.failure_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', subscription.id),
      ]);
    }
  }

  return json({ success: true, targeted: targets.length, sent, failed });
});
