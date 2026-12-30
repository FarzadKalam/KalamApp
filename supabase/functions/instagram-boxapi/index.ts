// @ts-nocheck
import {instagramHistory} from './history.ts';
import { createStorageSignedUrl } from '../_shared/storage-objects.ts';
import { createInstagramMediaCache } from './mediaCache.ts';
import { FOLLOW_CHECK_PREFIX, releaseInstagramFollowReplies } from './followGate.ts';
import { instagramMediaOperations } from '../_shared/instagram-media.ts';
import { extractMessageMedia } from './messageMedia.ts';
import { normalizeInstagramUsername, instagramFollowStatus } from '../_shared/instagram-identity.ts';
// اتصال رسمی Instagram از طریق adapterهای سرویس‌دهنده. کلیدهای هر اتصال فقط به صورت رمزنگاری‌شده
// ذخیره و فقط در همین Edge Function رمزگشایی می‌شوند.

import { getInstagramProvider, listInstagramProviders } from './providerRegistry.ts';
import { fetchOrganizationRequestContext } from '../_shared/organization-request-context.ts';
import { managedInstagram, hashToken, isAdmin, InstagramWalletError } from './managed.ts';
import { instagramOutbound, outboundOperations } from './outbound.ts';
import { assertDirectWindow, verifyBoxSignature } from './policy.ts';
import { handleInstagramBridge } from './bridge.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

const json = (status: number, payload: Record<string, any>) => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' },
});
const text = (value: unknown) => String(value ?? '').trim();
const now = () => new Date().toISOString();
const parse = (raw: string) => { try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } };
// BoxAPI برای پاسخ اکشن‌های asynchronous، نام رویداد را به‌شکل action.list_posts می‌فرستد؛
// برای سازگاری با رویدادهای مستند messaging و comment، فقط پیشوند action را نرمال می‌کنیم.
const normalizedWebhookEventType = (value: unknown) => text(value).toLowerCase().replace(/^action[._:-]+/, '');
const webhookPayloadSummary = (payload: any) => {
  const data = payload?.data;
  const dataObject = data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  return {
    data_kind: Array.isArray(data) ? 'array' : dataObject ? 'object' : typeof data,
    data_keys: dataObject ? Object.keys(dataObject).slice(0, 12) : [],
    array_counts: {
      root: Array.isArray(data) ? data.length : 0,
      posts: Array.isArray(dataObject?.posts) ? dataObject.posts.length : 0,
      items: Array.isArray(dataObject?.items) ? dataObject.items.length : 0,
      nested_data: Array.isArray(dataObject?.data) ? dataObject.data.length : 0,
      messaging: Array.isArray(dataObject?.messaging) ? dataObject.messaging.length : 0,
    },
    has_account_reference: Boolean(text(payload?.account_id) || text(dataObject?.account_id) || text(dataObject?.account?.id) || text(dataObject?.instagram_user_id) || text(dataObject?.id)),
  };
};
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (value: string) => {
  const raw = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(raw + '='.repeat((4 - raw.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const encryptionKey = async () => {
  const secret = text(Deno.env.get('INSTAGRAM_SECRET_ENCRYPTION_KEY'));
  if (!secret) throw new Error('کلید رمزنگاری اتصال اینستاگرام در تنظیمات سرور ثبت نشده است.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
};
const encryptSecret = async (plain: string) => {
  if (!text(plain)) return '';
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(), new TextEncoder().encode(plain)));
  return `v1:${b64(iv)}:${b64(cipher)}`;
};
const decryptSecret = async (encrypted: string) => {
  const [version, iv, cipher] = text(encrypted).split(':');
  if (version !== 'v1' || !iv || !cipher) throw new Error('کلید اتصال ذخیره‌شده معتبر نیست.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await encryptionKey(), unb64(cipher));
  return new TextDecoder().decode(plain);
};

const serviceHeaders = (key: string, extra: Record<string, string> = {}) => ({
  apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...extra,
});
const rest = async (url: string, key: string, path: string, options: RequestInit = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, { ...options, headers: serviceHeaders(key, options.headers as Record<string, string>) });
  const raw = await response.text();
  const data = parse(raw);
  if (!response.ok) throw new Error(text(data?.message || data?.hint || raw) || `خطای ${response.status}`);
  return data;
};
const userRest = async (url: string, context: any, path: string, options: RequestInit = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: text(Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')),
      Authorization: `Bearer ${context.accessToken}`,
      'Content-Type': 'application/json',
      ...(context.contextHeaders || {}),
      ...(options.headers || {}),
    },
  });
  const raw = await response.text();
  const data = parse(raw);
  if (!response.ok) throw new Error(text(data?.message || data?.hint || raw) || `خطای ${response.status}`);
  return data;
};
const getAuthContext = async (req: Request, url: string, serviceKey: string) => {
  const token = text(req.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('ورود کاربر لازم است.');
  if (token === serviceKey) return { userId: '', orgId: '', permissions: { __saas_admin: { view: true, edit: true } }, accessToken: token, isService: true };
  const authResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: `Bearer ${token}` } });
  if (!authResponse.ok) throw new Error('نشست کاربر معتبر نیست.');
  const user = await authResponse.json();
  const current = await fetchOrganizationRequestContext(url,serviceKey,token,req);
  return { userId:text(user.id),orgId:text(current.org_id),permissions:current.permissions||{},accessToken:token,isService:false,
    contextHeaders:Object.fromEntries(['origin','x-client-info'].filter(name=>req.headers.has(name)).map(name=>[name,req.headers.get(name)])) };
};
const requireConnectionManagement = (context: any) => {
  const saasAdmin = context.permissions?.__saas_admin || {};
  if (saasAdmin.view === true || saasAdmin.edit === true) return;
  const settings = context.permissions?.__settings_tabs || {};
  if (
    settings.view === false
    || settings.edit === false
    || settings.fields?.connections === false
    || settings.fields?.connection_instagram === false
  ) {
    throw new Error('اجازه مدیریت اتصال اینستاگرام را ندارید.');
  }
};
const requireShowcaseManagement = (context: any) => {
  const saasAdmin = context.permissions?.__saas_admin || {};
  if (saasAdmin.view === true || saasAdmin.edit === true) return;
  const instagram = context.permissions?.instagram_conversations || {};
  if (instagram.view === true && instagram.fields?.manage_showcases === true) return;
  requireConnectionManagement(context);
};
const requireInstagramInboxView = (context: any) => {
  const saasAdmin = context.permissions?.__saas_admin || {};
  const instagram = context.permissions?.instagram_conversations || {};
  if (saasAdmin.view === true || saasAdmin.edit === true || instagram.view === true || instagram.edit === true || context.permissions?.instagram_comments?.view === true) return;
  requireConnectionManagement(context);
};
const requireInstagramInboxEdit = (context: any) => {
  const saasAdmin = context.permissions?.__saas_admin || {};
  const instagram = context.permissions?.instagram_conversations || {};
  if (saasAdmin.view === true || saasAdmin.edit === true || instagram.edit === true) return;
  requireConnectionManagement(context);
};
const rawProviderRequest = async (provider: any, operationKey: string, body?: Record<string, any>) => {
  const sourceOrg=provider?.org_id;
  const internalUrl=text(Deno.env.get('SUPABASE_URL')),serviceKey=text(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const externalUrl=text(Deno.env.get('INSTAGRAM_WEBHOOK_PUBLIC_BASE_URL')||Deno.env.get('PUBLIC_API_BASE_URL'));
  if(body&&sourceOrg&&externalUrl&&operationKey!=='upload_photo') {
    const refresh=async(value:any):Promise<any>=>{
      if(Array.isArray(value))return Promise.all(value.map(refresh));
      if(value&&typeof value==='object')return Object.fromEntries(await Promise.all(Object.entries(value).map(async([key,item])=>[key,await refresh(item)])));
      if(typeof value!=='string'||!/^https:\/\/[^\s]+$/.test(value)||!value.includes('/object/sign/instagram-media/'))return value;
      const parsed=new URL(value);
      if(parsed.origin!==new URL(externalUrl).origin)return value;
      const path=decodeURIComponent(parsed.pathname.split('/object/sign/instagram-media/')[1]||'');
      const cached=(await rest(internalUrl,serviceKey,'instagram_media_cache?org_id=eq.'+sourceOrg+'&storage_bucket=eq.instagram-media&storage_path=eq.'+encodeURIComponent(path)+'&status=eq.ready&select=id&limit=1'))?.[0];
      if(!cached)throw new Error('فایل خصوصی متعلق به سازمان نیست.');
      return createStorageSignedUrl({supabaseUrl:internalUrl,serviceRoleKey:serviceKey,publicBaseUrl:externalUrl,bucket:'instagram-media',path});
    };
    body=await refresh(body);
  }

  if (provider?.central_provider_id) {
    const central = (await rest(text(Deno.env.get('SUPABASE_URL')),text(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')),`instagram_providers?id=eq.${encodeURIComponent(provider.central_provider_id)}&is_central=eq.true&is_active=eq.true&select=*`))?.[0];
    if(!central)throw new Error('سرویس مرکزی فعال نیست.');
    provider=central;
  }
  const adapter = getInstagramProvider(text(provider?.provider_key));
  if (!adapter) throw new Error('سرویس‌دهندهٔ این اتصال در سامانه پشتیبانی نمی‌شود.');
  const operation = adapter.operations[operationKey];
  const apiKey = await decryptSecret(text(provider.api_key_encrypted));
  const baseUrl = text(provider?.settings?.base_url || adapter.defaultBaseUrl).replace(/\/+$/, '');
  if (adapter.apiBaseUrlRequired && !baseUrl) throw new Error(`آدرس پایهٔ API ${adapter.label} را در تنظیمات اتصال وارد کنید.`);
  const query=operation.method==='GET' && body ? '?' + new URLSearchParams(Object.entries(body).map(([key,value])=>[key,String(value)])) : '';
  let requestBody: string | FormData | undefined;
  if (operationKey==='upload_photo') {
    const form=new FormData();
    form.set('username',body.username);
    form.set('file',new Blob([body.bytes],{type:'image/jpeg'}),'studio.jpg');
    requestBody=form;
  } else if (body!==undefined && operation.method!=='GET') {
    requestBody=JSON.stringify(body);
  }
  const response = await fetch(`${baseUrl}${operation.path}${query}`, {
    method: operation.method,
    headers: { ...(requestBody instanceof FormData ? {} : {'Content-Type':'application/json'}), [adapter.apiKeyHeader]: apiKey },
    body: requestBody,
    signal:AbortSignal.timeout(25000),
  });
  const raw = await response.text();
  const data = parse(raw);
  if (!response.ok || data?.success === false) {
    if (/^\s*<!doctype html|<title>\s*page not found/i.test(raw)) throw new Error(`آدرس پایهٔ API ${adapter.label} معتبر نیست؛ سرویس به‌جای پاسخ API، صفحهٔ وب برگرداند.`);
    throw new Error(text(data?.message || raw) || `خطای ${adapter.label}: ${response.status}`);
  }
  return data;
};
const services = () => {
  const url=text(Deno.env.get('SUPABASE_URL')),key=text(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const read=(path:string,options?:RequestInit)=>rest(url,key,path,options);
  const rpc=(name:string,body:any)=>read(`rpc/${name}`,{method:'POST',body:JSON.stringify(body)});
  return {read,rpc,defer:typeof EdgeRuntime!=='undefined'?(work:Promise<unknown>)=>EdgeRuntime.waitUntil(work):undefined};
};
const providerRequest = async (provider:any,operation:string,body?:any,meta:any={}) => {
  if(outboundOperations.has(operation))return instagramOutbound({...services(),send:rawProviderRequest}).enqueue(provider,operation,body,meta.sourceApp||'tazesystem',meta.requestId||'',{userId:meta.userId||null,automated:meta.automated===true,followGate:meta.followGate,humanSupport:meta.humanSupport===true});
  return rawProviderRequest(provider,operation,body);
};
const publicBase = (req: Request) => {
  const configuredBase = text(Deno.env.get('INSTAGRAM_WEBHOOK_PUBLIC_BASE_URL') || Deno.env.get('PUBLIC_API_BASE_URL'));
  if (configuredBase) return configuredBase.replace(/\/+$/, '');
  // در محیط self-hosted، req.url معمولاً آدرس داخلی functions:9000 است.
  // gateway دامنهٔ واقعی را در headerهای استاندارد proxy نگه می‌دارد.
  const forwardedHost = text(req.headers.get('x-forwarded-host')).split(',')[0]?.trim();
  const requestHost = text(req.headers.get('host'));
  const publicHost = forwardedHost || requestHost;
  const isInternalHost = /^(functions|localhost|127\.0\.0\.1)(:\d+)?$/i.test(publicHost);
  if (publicHost && !isInternalHost) {
    const forwardedProtocol = text(req.headers.get('x-forwarded-proto')).split(',')[0]?.trim();
    const protocol = forwardedProtocol === 'http' || forwardedProtocol === 'https' ? forwardedProtocol : new URL(req.url).protocol.replace(/:$/, '');
    return `${protocol}://${publicHost}`.replace(/\/+$/, '');
  }
  return new URL(req.url).origin.replace(/\/+$/, '');
};
const providerSummary = (row: any, request: Request) => ({
  id: row.id,
  name: row.name,
  providerKey: row.provider_key,
  providerLabel: getInstagramProvider(text(row.provider_key))?.label || text(row.provider_key),
  isActive: row.is_active === true,
  hasApiKey: Boolean(text(row.api_key_encrypted)),
  webhookUrl: `${publicBase(request)}/functions/v1/instagram-boxapi?provider=${encodeURIComponent(row.id)}&secret=${encodeURIComponent(row.webhook_secret)}`,
  redirectUrl: text(row?.settings?.redirect_url || ''),
  domain: text(row?.settings?.domain || ''),
  apiBaseUrl: text(row?.settings?.base_url || '') === 'https://boxapi.ir' ? '' : text(row?.settings?.base_url || ''),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const listProviders = async (request: Request, url: string, serviceKey: string, context: any) => {
  const providers = await rest(url, serviceKey, `instagram_providers?org_id=eq.${encodeURIComponent(context.orgId)}&select=*&order=created_at.asc`);
  const accounts = await rest(url, serviceKey, `instagram_accounts?org_id=eq.${encodeURIComponent(context.orgId)}&select=*&order=username.asc`);
  // فقط ساختار امن payload، نه متن پیام یا مشخصات مخاطب، برای تشخیص سریع سلامت اتصال نمایش داده می‌شود.
  const eventRows = await rest(url, serviceKey, `instagram_webhook_events?org_id=eq.${encodeURIComponent(context.orgId)}&select=provider_id,event_type,processing_status,error_message,received_at,processed_at,payload&order=received_at.desc&limit=100`);
  const events = (Array.isArray(eventRows) ? eventRows : []).map(({ payload, ...event }: any) => ({ ...event, payload_summary: webhookPayloadSummary(payload) }));
  return json(200, {
    success: true,
    supportedProviders: listInstagramProviders(),
    providers: providers.map((row: any) => ({
      ...providerSummary(row, request),
      accounts: accounts.filter((account: any) => account.provider_id === row.id),
      lastWebhook: events.find((event: any) => event.provider_id === row.id) || null,
    })),
  });
};

const webhookDiagnostics = async (url: string, serviceKey: string, context: any, providerId: string) => {
  requireConnectionManagement(context);
  if (!providerId) throw new Error('اتصال سرویس‌دهنده را انتخاب کنید.');
  const provider = (await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(providerId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id`))?.[0];
  if (!provider) throw new Error('اتصال سرویس‌دهنده پیدا نشد.');
  // بدنهٔ وب‌هوک ممکن است اطلاعات مخاطب داشته باشد؛ فقط وضعیت‌های قابل‌نمایش به مدیر اتصال برگردانده می‌شوند.
  const events = await rest(url, serviceKey, `instagram_webhook_events?org_id=eq.${encodeURIComponent(context.orgId)}&provider_id=eq.${encodeURIComponent(providerId)}&select=event_type,processing_status,error_message,received_at,processed_at,payload&order=received_at.desc&limit=10`);
  return json(200, { success: true, events: (Array.isArray(events) ? events : []).map(({ payload, ...event }: any) => ({ ...event, payload_summary: webhookPayloadSummary(payload) })) });
};

const syncAccounts = async (provider: any, url: string, serviceKey: string, orgId: string, knownAccounts?: any[]) => {
  const result = knownAccounts ? {data:knownAccounts} : await providerRequest(provider, 'sync_accounts');
  let accounts = Array.isArray(result?.data) ? result.data : [];
  let owners=new Map();
  if(provider.central_provider_id || provider.is_central) {
    const scope=provider.is_central?`central_provider_id=eq.${provider.id}`:`org_id=eq.${encodeURIComponent(orgId)}&provider_id=eq.${provider.id}`;
    for(let offset=0;;offset+=200){
      const mapped=await rest(url,serviceKey,`instagram_accounts?${scope}&select=provider_account_id,provider_id,org_id&order=id&limit=200&offset=${offset}`);
      for(const row of mapped)owners.set(text(row.provider_account_id),row);
      if(mapped.length<200)break;
    }
    accounts=accounts.filter(a=>owners.has(text(a.id)));
  }
  for (const account of accounts) {
    const providerAccountId = text(account?.id);
    if (!providerAccountId) continue;
    await rest(url, serviceKey, 'instagram_accounts?on_conflict=provider_id,provider_account_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        org_id: owners.get(providerAccountId)?.org_id || orgId, provider_id: owners.get(providerAccountId)?.provider_id || provider.id, provider_account_id: providerAccountId,
        instagram_user_id: text(account?.instagram_user_id) || null, username: text(account?.username) || 'بدون نام کاربری',
        ...(text(account?.name) ? {display_name:text(account.name)} : {}), ...(text(account?.profile_photo) ? {profile_photo_url:text(account.profile_photo)} : {}),
        is_active: account?.is_active !== false, expires_at: account?.expires_at || null, last_synced_at: now(), updated_at: now(),
      }),
    });
  }
  return accounts.length;
};

const documentedPostFields = ['id', 'media_type', 'media_url', 'permalink', 'caption', 'timestamp'];
const syncPosts = async (provider: any, account: any, fields: string[] = []) => providerRequest(provider, 'list_posts', {
    account_id: account.provider_account_id,
    // فقط فیلدهای صریحاً نمونه‌گذاری‌شده در مستند رسمی BoxAPI به سرویس‌دهنده ارسال می‌شوند.
    fields: fields.filter((field) => documentedPostFields.includes(field)).length ? fields.filter((field) => documentedPostFields.includes(field)) : documentedPostFields,
    limit: 50,
});

const webhookAccountKeys = (envelope: any) => [...new Set([
  envelope?.account_id,
  envelope?.data?.account_id,
  envelope?.data?.account?.id,
  envelope?.data?.instagram_user_id,
  envelope?.data?.id,
].map(text).filter(Boolean))];
const resolveWebhookAccount = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  const accountKeys = webhookAccountKeys(envelope);
  if (!accountKeys.length) return null;
  // مستند رسمی account_id را شناسهٔ داخلی BoxAPI معرفی می‌کند؛ شناسهٔ رسمی اینستاگرام نیز
  // برای سازگاری با callbackهای عملیاتیِ سرویس‌دهنده پذیرفته می‌شود.
  const accounts = await rest(url, serviceKey, `instagram_accounts?provider_id=eq.${encodeURIComponent(provider.id)}&select=id,provider_id,provider_account_id,instagram_user_id,username`);
  return accounts.find((account: any) => accountKeys.includes(text(account.provider_account_id)) || accountKeys.includes(text(account.instagram_user_id))) || null;
};
const firstArray = (...candidates: any[]) => candidates.find((candidate) => Array.isArray(candidate)) || [];
const isCachedInstagramCover = (value: string) => value.includes('/storage/v1/object/public/images/instagram_media/');
const isLikelyVideoUrl = (value: string) => /\.(mp4|mov|m4v|webm)(?:$|[?#])/i.test(value);
const isInstagramPermalink = (value: string) => /^https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|stories)\//i.test(text(value));
const toTimestamp = (value: unknown) => {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric).toISOString();
  const parsed = Date.parse(text(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : now();
};
const toOptionalTimestamp = (value: unknown) => {
  const candidate = text(value);
  if (!candidate) return null;
  const numeric = Number(candidate);
  if (Number.isFinite(numeric) && numeric > 0) return new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric).toISOString();
  const parsed = Date.parse(candidate);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};
const messageProfile = (entry: any, message: any) => {
  const profiles = [entry?.sender, entry?.from, entry?.user, entry?.contact, entry?.profile, message?.sender, message?.from, message?.user, message?.contact, message?.profile];
  return {
    username: normalizeInstagramUsername(profiles.map((profile) => profile?.username || profile?.handle || profile?.user_name).find(Boolean)),
    displayName: text(profiles.map((profile) => profile?.name || profile?.full_name || profile?.display_name).find(Boolean)),
    profilePhotoUrl: text(profiles.map((profile) => profile?.profile_photo_url || profile?.profile_photo || profile?.avatar_url || profile?.picture).find(Boolean)),
  };
};
const shouldRequestContactProfile = (contact: any) => {
  if (text(contact?.username)) return false;
  const requestedAt = Date.parse(text(contact?.profile_lookup_requested_at));
  return !Number.isFinite(requestedAt) || Date.now() - requestedAt >= 6 * 60 * 60 * 1000;
};
const requestContactProfile = async (provider: any, account: any, contact: any, url: string, serviceKey: string) => {
  if (!provider || !account?.provider_account_id || !contact?.id || !text(contact?.instagram_scoped_id) || !shouldRequestContactProfile(contact)) return false;
  await rest(url, serviceKey, `instagram_contacts?id=eq.${encodeURIComponent(contact.id)}&org_id=eq.${encodeURIComponent(provider.org_id)}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ profile_lookup_requested_at: now(), updated_at: now() }),
  });
  await providerRequest(provider, 'show_profile', { account_id: account.provider_account_id, sender_id: contact.instagram_scoped_id });
  return true;
};
// بررسی می‌کند که آیا نیاز به درخواست وضعیت فالو داریم.
// اگر قبلاً در ۶ ساعت گذشته چک شده، دوباره درخواست نمی‌دهیم.
const shouldRequestFollowStatus = (contact: any) => {
  const checkedAt = Date.parse(text(contact?.follow_status_checked_at));
  return !Number.isFinite(checkedAt) || Date.now() - checkedAt >= 6 * 60 * 60 * 1000;
};

// ارسال درخواست آسنکرون follow_status به BoxAPI.
// نتیجه از طریق Webhook با event_type = action.follow_status دریافت می‌شود.
const requestFollowStatus = async (provider: any, account: any, contact: any, url: string, serviceKey: string, force=false) => {
  if (!provider || !account?.provider_account_id || !contact?.id || !text(contact?.instagram_scoped_id) || (!force && !shouldRequestFollowStatus(contact))) return false;
  // زمان درخواست را ثبت می‌کنیم تا از ارسال مجدد جلوگیری شود
  await rest(url, serviceKey, `instagram_contacts?id=eq.${encodeURIComponent(contact.id)}&org_id=eq.${encodeURIComponent(provider.org_id)}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ follow_status:'unknown', follow_status_checked_at: now(), updated_at: now() }),
  });
  await providerRequest(provider, 'follow_status', { account_id: account.provider_account_id, customer_id: contact.instagram_scoped_id });
  return true;
};

// پردازش Webhook آسنکرون follow_status از BoxAPI.
// ساختار payload مشابه action.show_profile است (بر اساس payload‌های واقعی لاگ‌شده):
// { event_type: "action.follow_status", account_id: "...", data: { result: { following: true/false }, request: { customer_id: "..." }, success: true } }
const processFollowStatusWebhook = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  if (text(envelope?.event_type) !== 'follow_status') return null;
  const account = await resolveWebhookAccount(provider, envelope, url, serviceKey);
  if (!account) return { persisted: 0, reason: 'شناسهٔ پیج callback وضعیت فالو با هیچ پیج متصل این سازمان تطبیق نداشت.' };
  const payload = envelope?.data || {};
  // نتیجه ممکن است در data.result یا data مستقیم باشد (مطابق pattern واقعی BoxAPI)
  const result = [payload?.result, payload?.data, payload].find((candidate: any) => candidate && typeof candidate === 'object') || {};
  // customer_id از request (مشابه show_profile) یا مستقیم
  const customerId = text(payload?.request?.customer_id || payload?.customer_id || result?.sender_id || result?.user_id || result?.id);
  if (!customerId) return { persisted: 0, reason: 'در callback وضعیت فالو، شناسهٔ مخاطب قابل استخراج نبود.' };
  // استخراج وضعیت فالو — BoxAPI ممکن است following: true/false یا status: "following"/"not_following" بفرستد
  const followStatus = instagramFollowStatus(result);
  // پیدا کردن contact بر اساس instagram_scoped_id
  const contacts = await rest(url, serviceKey, `instagram_contacts?org_id=eq.${encodeURIComponent(provider.org_id)}&account_id=eq.${encodeURIComponent(account.id)}&instagram_scoped_id=eq.${encodeURIComponent(customerId)}&select=id,follow_check_message_id&limit=1`);
  const contact = contacts?.[0];
  if (!contact?.id) return { persisted: 0, reason: 'مخاطب متناظر callback وضعیت فالو در سازمان پیدا نشد.' };
  // ذخیره وضعیت فالو روی contact
  await rest(url, serviceKey, `instagram_contacts?id=eq.${encodeURIComponent(contact.id)}&org_id=eq.${encodeURIComponent(provider.org_id)}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ follow_status: followStatus, follow_status_checked_at: now(), updated_at: now() }),
  });
  const conversation=(await rest(url,serviceKey,`instagram_conversations?org_id=eq.${provider.org_id}&contact_id=eq.${contact.id}&account_id=eq.${account.id}&select=id&limit=1`))?.[0];
  // ثبت رویداد در interaction events برای استفاده در شرط‌های workflow
  await rest(url, serviceKey, 'instagram_interaction_events', {
    method: 'POST',
    body: JSON.stringify({
      org_id: provider.org_id, provider_id: provider.id, account_id: account.id,
      account_username: account.username || null, conversation_id:conversation?.id || null, event_type: 'follow_status_checked',
      message_text: followStatus, follow_status: followStatus, tags: [], payload: { follow_status: followStatus, raw: payload },
      occurred_at: now(),
    }),
  });
  await releaseInstagramFollowReplies({read:services().read,provider,account,scopedId:customerId,following:followStatus==='following'});
  if(followStatus!=='following' && contact.follow_check_message_id) {
    const waiting=(await rest(url,serviceKey,`instagram_outbound_jobs?org_id=eq.${provider.org_id}&account_id=eq.${account.id}&status=eq.waiting_follow&payload->>recipient_id=eq.${encodeURIComponent(customerId)}&select=id,payload&order=created_at.desc&limit=1`))?.[0];
    const gate=waiting?.payload?.__follow_gate;
    if(gate && Date.parse(gate.expires_at)>Date.now())await providerRequest(provider,'send_message',{account_id:account.provider_account_id,recipient_id:customerId,
      message:followStatus==='not_following'?gate.prompt:'وضعیت فالو هنوز تأیید نشد؛ کمی بعد دوباره بررسی کنید.',
      buttons:[{type:'web_url',title:gate.page_title,url:`https://www.instagram.com/${encodeURIComponent(account.username)}/`},{type:'postback',title:gate.check_title,payload:FOLLOW_CHECK_PREFIX+waiting.id}]
    },{requestId:'follow-check:'+contact.follow_check_message_id,automated:true});
    await rest(url,serviceKey,`instagram_contacts?id=eq.${contact.id}&org_id=eq.${provider.org_id}`,{method:'PATCH',body:JSON.stringify({follow_check_message_id:null})});
  }

  return { persisted: 1, followStatus };
};
const resolveShowcaseItems = async (showcase: any, url: string, serviceKey: string, orgId: string) => {
  if (text(showcase?.source_kind) === 'manual') {
    const rows = await rest(url, serviceKey, `instagram_product_showcase_items?showcase_id=eq.${encodeURIComponent(showcase.id)}&org_id=eq.${encodeURIComponent(orgId)}&select=id,snapshot&order=sort_order.asc&limit=10`);
    return rows.map((item: any) => ({ id: item.id, ...(item.snapshot || {}) }));
  }
  if (text(showcase?.source_kind) === 'online_catalog' && text(showcase?.source_id)) {
    const catalog = (await rest(url, serviceKey, `online_catalogs?id=eq.${encodeURIComponent(showcase.source_id)}&org_id=eq.${encodeURIComponent(orgId)}&select=public_token`))?.[0];
    if (!catalog?.public_token) return [];
    const response = await rest(url, serviceKey, 'rpc/get_public_online_catalog', { method: 'POST', body: JSON.stringify({ p_token: catalog.public_token }) });
    return Array.isArray(response?.items) ? response.items.map((item: any, index: number) => ({ id: `catalog_${index}`, title: text(item?.title), image_url: text(item?.image_url) || null, description: text(item?.fields?.description) || null, price: item?.fields?.price ?? item?.fields?.sell_price ?? null, unit_name: text(item?.fields?.unit_name) || null })) : [];
  }
  if (text(showcase?.source_kind) === 'price_list' && text(showcase?.source_id)) {
    const priceList = (await rest(url, serviceKey, `price_lists?id=eq.${encodeURIComponent(showcase.source_id)}&org_id=eq.${encodeURIComponent(orgId)}&select=items`))?.[0];
    return (Array.isArray(priceList?.items) ? priceList.items : []).slice(0, 10).map((item: any, index: number) => ({ id: `price_${index}`, title: text(item?.product_name || item?.name) || 'محصول', price: item?.price ?? item?.sell_price ?? null, unit_name: text(item?.unit_name) || null }));
  }
  return [];
};

const processListPostsWebhook = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  const stories=text(envelope?.event_type)==='list_stories';
  if (!stories&&text(envelope?.event_type) !== 'list_posts') return;
  const account = await resolveWebhookAccount(provider, envelope, url, serviceKey);
  if (!account) return;
  const payload = envelope?.data || {};
  // پاسخ list_posts asynchronous در نسخه‌های مختلف سرویس ممکن است مستقیماً آرایه یا در data/result/response قرار گیرد.
  const posts = firstArray(payload, payload?.posts, payload?.stories, payload?.data, payload?.items, payload?.result, payload?.result?.posts, payload?.result?.stories, payload?.result?.data, payload?.response, payload?.response?.posts, payload?.response?.data, payload?.data?.posts, payload?.data?.data).slice(0,100);
  for (const post of posts) {
    const providerMediaId = text(post?.id || post?.media_id);
    if (!providerMediaId) continue;
    const sourceCover = text(post?.thumbnail_url) || text(post?.media_url);

    await rest(url, serviceKey, 'instagram_social_media?on_conflict=provider_id,provider_media_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, provider_media_id: providerMediaId, media_type: stories?'story':['story', 'reel'].includes(text(post?.media_type).toLowerCase()) ? text(post.media_type).toLowerCase() : 'post', caption: text(post?.caption) || null, media_url: text(post?.media_url) || null, thumbnail_url: text(post?.thumbnail_url) || (!isLikelyVideoUrl(sourceCover) && !['VIDEO','video'].includes(text(post?.media_type)) ? sourceCover : null), permalink: text(post?.permalink) || null, metrics: { like_count: Number(post?.like_count || post?.likes || 0), comments_count: Number(post?.comments_count || post?.comment_count || 0) }, provider_payload: post, published_at: post?.timestamp || post?.published_at || null, last_synced_at: now(), updated_at: now() }),
    });
  }
};

const processCommentWebhook = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  const eventType = text(envelope?.event_type);
  if (!['comment', 'comments', 'comment_created'].includes(eventType)) return null;
  const account = await resolveWebhookAccount(provider, envelope, url, serviceKey);
  if (!account) return { persisted: 0, reason: 'شناسهٔ پیج callback کامنت با هیچ پیج متصل این سازمان تطبیق نداشت.' };
  const payload = envelope?.data || {};
  const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.comments) ? payload.comments : [payload];
  let persisted = 0;
  for (const row of rows) {
    const providerCommentId = text(row?.id || row?.comment_id);
    // در callback واقعی BoxAPI، شناسهٔ پست داخل data.media.id است.
    const providerMediaId = text(row?.media_id || row?.post_id || row?.media?.id);
    if (!providerCommentId || !providerMediaId) continue;
    const authorScopedId = text(row?.from?.id || row?.sender?.id || row?.author?.id);
    const contactRows = authorScopedId ? await rest(url, serviceKey, 'instagram_contacts?on_conflict=account_id,instagram_scoped_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ org_id: provider.org_id, account_id: account.id, instagram_scoped_id: authorScopedId, username: text(row?.from?.username || row?.author?.username) || null, display_name: text(row?.from?.name || row?.author?.name) || null, profile_photo_url: text(row?.from?.profile_photo || row?.from?.profile_photo_url || row?.author?.profile_photo) || null, updated_at: now() }),
    }) : [];
    const contact = contactRows?.[0];
    const conversationRows = contact?.id ? await rest(url, serviceKey, 'instagram_conversations?on_conflict=provider_id,account_id,provider_thread_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      // A comment may need a conversation identity for workflow/private reply,
      // but it must never masquerade as a DM or overwrite its latest preview.
      body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, contact_id: contact.id, provider_thread_id: authorScopedId, updated_at: now() }),
    }) : [];
    const conversation = conversationRows?.[0];
    let media = (await rest(url, serviceKey, `instagram_social_media?provider_id=eq.${encodeURIComponent(provider.id)}&provider_media_id=eq.${encodeURIComponent(providerMediaId)}&select=id,media_type,caption,permalink`))?.[0];
    if (!media) {
      const fallbackMediaRows = await rest(url, serviceKey, 'instagram_social_media?on_conflict=provider_id,provider_media_id', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, provider_media_id: providerMediaId, media_type: ['story', 'reel'].includes(text(row?.media_type || row?.media?.media_type).toLowerCase()) ? text(row?.media_type || row?.media?.media_type).toLowerCase() : 'post', caption: text(row?.caption || row?.media?.caption) || null, permalink: text(row?.permalink || row?.media?.permalink) || null, provider_payload: { source: 'comment_webhook', raw: row }, last_synced_at: now(), updated_at: now() }),
      });
      media = fallbackMediaRows?.[0];
    }
    if (!media?.id) continue;
    const commentRows = await rest(url, serviceKey, 'instagram_comments?on_conflict=provider_id,provider_comment_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, media_id: media.id, provider_comment_id: providerCommentId, author_scoped_id: authorScopedId || null, author_username: text(row?.from?.username || row?.username || row?.author?.username) || null, author_name: text(row?.from?.name || row?.name || row?.author?.name) || null, author_profile_photo_url: text(row?.from?.profile_photo || row?.from?.profile_photo_url || row?.profile_photo || row?.author?.profile_photo) || null, content_text: text(row?.text || row?.message || row?.content), like_count: Number(row?.like_count || 0), provider_payload: row, commented_at: row?.timestamp || row?.created_at || now(), updated_at: now() }),
    });
    const comment = commentRows?.[0];
    if (comment?.id) {
      persisted += 1;
      await rest(url, serviceKey, 'instagram_interaction_events', { method: 'POST', body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, account_username: account.username || null, conversation_id: conversation?.id || null, comment_id: comment.id, event_type: 'comment_received', message_text: text(row?.text || row?.message || row?.content) || null, media_type: media.media_type || null, media_caption: media.caption || null, media_permalink: media.permalink || null, tags: comment.tags || [], payload: row, occurred_at: row?.timestamp || row?.created_at || now() }) });
    }
  }
  return persisted ? { persisted } : { persisted: 0, reason: 'در callback کامنت، شناسهٔ کامنت یا رسانهٔ قابل ثبت پیدا نشد.' };
};

const processProfileWebhook = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  if (!['show_profile','get_profile'].includes(text(envelope?.event_type))) return null;
  const account = await resolveWebhookAccount(provider, envelope, url, serviceKey);
  if (!account) return { persisted: 0, reason: 'شناسهٔ پیج callback پروفایل با هیچ پیج متصل این سازمان تطبیق نداشت.' };
  const payload = envelope?.data || {};
  const profile = [payload?.profile, payload?.result, payload?.data, payload].find((candidate) => candidate && typeof candidate === 'object') || {};
  if (text(envelope.event_type) === 'get_profile') {
    const photo = text(profile.profile_picture_url || profile.profile_pic || profile.profile_photo_url || profile.profile_photo);
    await rest(url, serviceKey, `instagram_accounts?id=eq.${account.id}&org_id=eq.${provider.org_id}`, {method:'PATCH',body:JSON.stringify({
      ...(photo ? {profile_photo_url:photo} : {}),
      ...(text(profile.name) ? {display_name:text(profile.name)} : {}), updated_at:now(),
    })});
    return {persisted:1};
  }
  const senderId = text(payload?.request?.customer_id || payload?.request?.sender_id || profile?.sender_id || profile?.instagram_scoped_id || profile?.user_id || profile?.id || payload?.sender_id || payload?.user_id);
  const username = normalizeInstagramUsername(profile?.username || profile?.user_name);
  if (!senderId || !username) return { persisted: 0, reason: 'در callback پروفایل، شناسه یا نام کاربری قابل ثبت نبود.' };
  const contacts = await rest(url, serviceKey, `instagram_contacts?org_id=eq.${encodeURIComponent(provider.org_id)}&account_id=eq.${encodeURIComponent(account.id)}&instagram_scoped_id=eq.${encodeURIComponent(senderId)}&select=id&limit=1`);
  const contact = contacts?.[0];
  if (!contact?.id) return { persisted: 0, reason: 'مخاطب متناظر callback پروفایل در سازمان پیدا نشد.' };
  await rest(url, serviceKey, `instagram_contacts?id=eq.${encodeURIComponent(contact.id)}&org_id=eq.${encodeURIComponent(provider.org_id)}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ username, display_name: text(profile?.name || profile?.display_name) || null, profile_photo_url: text(profile?.profile_pic || profile?.profile_photo || profile?.profile_photo_url) || null, profile_lookup_requested_at: now(), ...(instagramFollowStatus(profile)!=='unknown'?{follow_status:instagramFollowStatus(profile),follow_status_checked_at:now()}:{}), updated_at: now() }),
  });
  if(instagramFollowStatus(profile)==='following')await releaseInstagramFollowReplies({read:services().read,provider,account,scopedId:senderId,following:true});
  return { persisted: 1 };
};

const processMessagingWebhook = async (provider: any, envelope: any, url: string, serviceKey: string) => {
  if (!['messaging','messaging_postbacks'].includes(text(envelope?.event_type))) return null;
  const account = await resolveWebhookAccount(provider, envelope, url, serviceKey);
  if (!account) return { persisted: 0, reason: 'شناسهٔ پیج callback با هیچ پیج متصل این سازمان تطبیق نداشت.' };
  const data = envelope?.data || {};
  const entries = firstArray(data?.messaging, data?.data?.messaging, data?.result?.messaging, data?.result?.data?.messaging);
  // نمونهٔ رسمی data.messaging[] را نشان می‌دهد، اما callback واقعی BoxAPI خود data را به‌عنوان پیام می‌فرستد.
  const messageEntries = entries.length ? entries : (data?.sender || data?.recipient || data?.message ? [data] : []);
  if (!messageEntries.length) return { persisted: 0, reason: 'در callback پیام، دادهٔ پیام قابل ثبت پیدا نشد.' };
  let persisted = 0;
  for (const entry of messageEntries) {
    const senderId = text(entry?.sender?.id);
    const recipientId = text(entry?.recipient?.id);
    const isInbound = Boolean(senderId && senderId !== text(account.instagram_user_id) && senderId !== text(account.provider_account_id) && entry?.message?.is_echo !== true);
    const contactScopedId = isInbound ? senderId : recipientId;
    if (!contactScopedId) continue;
    const profile = messageProfile(entry, entry?.message || {});
    const contactRows = await rest(url, serviceKey, 'instagram_contacts?on_conflict=account_id,instagram_scoped_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        org_id: provider.org_id, account_id: account.id, instagram_scoped_id: contactScopedId,
        ...(profile.username ? { username: profile.username } : {}),
        ...(profile.displayName ? { display_name: profile.displayName } : {}),
        ...(profile.profilePhotoUrl ? { profile_photo_url: profile.profilePhotoUrl } : {}),
        updated_at: now(),
      }),
    });
    const contact = contactRows?.[0];
    if (!contact?.id) continue;
    const conversationRows = await rest(url, serviceKey, 'instagram_conversations?on_conflict=provider_id,account_id,provider_thread_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ org_id: provider.org_id, provider_id: provider.id, account_id: account.id, contact_id: contact.id, provider_thread_id: contactScopedId, last_message_at: toTimestamp(entry?.timestamp), ...(isInbound ? {last_inbound_at:toTimestamp(entry?.timestamp)} : {}), updated_at: now() }),
    });
    const conversation = conversationRows?.[0];
    if (!conversation?.id) continue;
    const message = entry?.message || {};
    const postback = entry?.postback || {};
    const internalFollowCheck=isInbound && text(postback.payload || message?.quick_reply?.payload).startsWith(FOLLOW_CHECK_PREFIX);

    const providerMessageId = text(message?.mid || entry?.id);
    if(internalFollowCheck)await rest(url,serviceKey,`instagram_contacts?id=eq.${contact.id}&org_id=eq.${provider.org_id}`,{method:'PATCH',body:JSON.stringify({follow_check_message_id:providerMessageId || text(envelope.event_id)})});

    const media = extractMessageMedia(entry, message, account.username);
    const content = text(message?.text || postback?.title || postback?.payload || media.title || media.caption);
    const lastMessagePreview = content || (media.sharedMediaType === 'story' ? 'اشتراک‌گذاری استوری' : media.sharedMediaType === 'reel' ? 'اشتراک‌گذاری ریل' : media.sharedMediaType === 'post' ? 'اشتراک‌گذاری پست' : media.messageType === 'image' ? 'تصویر' : media.messageType === 'video' ? 'ویدیو' : media.messageType === 'audio' ? 'پیام صوتی' : media.messageType === 'file' ? 'فایل' : 'پیام جدید');
    await rest(url, serviceKey, 'instagram_messages?on_conflict=conversation_id,provider_message_id', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({
        org_id: provider.org_id, conversation_id: conversation.id, provider_message_id: providerMessageId || `webhook:${crypto.randomUUID()}`,
        direction: isInbound ? 'inbound' : 'outbound', source_app:isInbound?null:'instagram', message_type: media.messageType, content_text: content || null,
        attachment_url: media.attachmentUrl || null, attachment_thumbnail_url: media.attachmentThumbnailUrl || null,
        shared_permalink: media.sharedPermalink || null, shared_media_type: media.sharedMediaType || null, story_interaction_type:media.storyInteractionType,
        delivery_status: isInbound ? 'received' : 'sent', provider_payload: entry,
      }),
    });
    await rest(url, serviceKey, `instagram_conversations?id=eq.${encodeURIComponent(conversation.id)}&org_id=eq.${encodeURIComponent(provider.org_id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_message_preview: lastMessagePreview, last_message_at: toTimestamp(entry?.timestamp), ...(isInbound ? { last_inbound_at: toTimestamp(entry?.timestamp) } : {}), updated_at: now() }),
    });
    persisted += 1;
    if (isInbound && !internalFollowCheck) await rest(url, serviceKey, 'instagram_interaction_events?on_conflict=org_id,event_type,source_message_id', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({
        org_id: provider.org_id, provider_id: provider.id, account_id: account.id, account_username: account.username || null,
        conversation_id: conversation.id, event_type: 'direct_received', source_message_id: providerMessageId || null,
        message_text: content || null, media_type: media.sharedMediaType || null, story_interaction_type:media.storyInteractionType, media_caption: media.caption || media.title || null,
        media_permalink: media.sharedPermalink || null, media_thumbnail_url: media.attachmentThumbnailUrl || null,
        media_expires_at: media.sharedMediaType === 'story' ? (media.expiresAt || new Date(Date.parse(toTimestamp(entry?.timestamp)) + 24 * 60 * 60 * 1000).toISOString()) : null,
        tags: conversation.tags || [], payload: entry, occurred_at: toTimestamp(entry?.timestamp),
      }),
    });
    if (isInbound) {
      const enrichment = Promise.allSettled([
        requestContactProfile(provider, account, contact, url, serviceKey),
        requestFollowStatus(provider, account, contact, url, serviceKey, internalFollowCheck),
        ...(media.storyInteractionType==='story_reply'?[instagramHistory({...services(),send:rawProviderRequest}).requestStories(provider,account)]:[]),
      ]).then(() => undefined);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(enrichment); else await enrichment;
    }
    if(isInbound)await releaseInstagramFollowReplies({read:services().read,provider,account,scopedId:contactScopedId,
      following:contact.follow_status==='following' && Date.parse(contact.follow_status_checked_at||'')>Date.now()-5*60000});
    if(internalFollowCheck)continue;
    const postbackPayload = text(postback?.payload);
    if (postbackPayload) {
      let decoded: any = {};
      try { decoded = JSON.parse(postbackPayload); } catch { decoded = { key: postbackPayload }; }
      await rest(url, serviceKey, 'instagram_interaction_events?on_conflict=org_id,event_type,source_message_id', {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          org_id: provider.org_id,
          provider_id: provider.id,
          account_id: account.id,
          account_username: account.username || null,
          conversation_id: conversation.id,
          showcase_id: text(decoded?.showcase_id) || null,
          showcase_item_id: text(decoded?.showcase_item_id) || null,
          event_type: 'showcase_button_clicked',
          source_message_id: providerMessageId || null,
          button_key: text(decoded?.button_key || decoded?.key || postbackPayload),
          message_text: content || null,
          tags: conversation.tags || [],
          payload: { postback: postbackPayload, entry, decoded },
          occurred_at: toTimestamp(entry?.timestamp),
        }),
      });
    }
  }
  return persisted ? { persisted } : { persisted: 0, reason: 'در callback پیام، فرستنده یا گیرندهٔ قابل ثبت پیدا نشد.' };
};

const handleWebhook = async (req: Request, url: string, serviceKey: string) => {
  const requestUrl=new URL(req.url), providerId=text(requestUrl.searchParams.get('provider'));
  const root=(await rest(url,serviceKey,`instagram_providers?id=eq.${encodeURIComponent(providerId)}&select=*`))?.[0];
  if(!root || !root.is_active || text(requestUrl.searchParams.get('secret'))!==text(root.webhook_secret))return json(404,{success:false});
  if(req.method==='GET')return json(200,{success:true});
  const raw=await req.text();
  if(root.is_central || root.signature_secret_encrypted) {
    if(!root.signature_secret_encrypted || !await verifyBoxSignature(raw,req.headers,await decryptSecret(root.signature_secret_encrypted)))return json(401,{success:false});
  }
  let parsed;try{parsed=JSON.parse(raw);}catch{return json(400,{success:false});}
  const envelopes=(Array.isArray(parsed)?parsed:[parsed]).map(item=>item?.body||item);
  for(const envelope of envelopes) {
    let provider=root;
    if(root.is_central) {
      let account;
      for(const accountKey of webhookAccountKeys(envelope)) {
        account=(await rest(url,serviceKey,`instagram_accounts?central_provider_id=eq.${root.id}&provider_account_id=eq.${encodeURIComponent(accountKey)}&select=provider_id,org_id&limit=1`))?.[0]
          || (await rest(url,serviceKey,`instagram_accounts?central_provider_id=eq.${root.id}&instagram_user_id=eq.${encodeURIComponent(accountKey)}&select=provider_id,org_id&limit=1`))?.[0];
        if(account)break;
      }
      // Unknown pages remain in central diagnostics and never acquire a guessed tenant.
      if(account)provider=(await rest(url,serviceKey,`instagram_providers?id=eq.${account.provider_id}&org_id=eq.${account.org_id}&select=*`))?.[0];
      else provider={...root,unmapped:true};
    }
    if(!provider)continue;
    const eventId=text(envelope?.event_id||envelope?.id);
    if(!eventId)return json(400,{success:false});
    const eventType=normalizedWebhookEventType(envelope?.event_type||envelope?.field||'unknown');
    const eventPath=`instagram_webhook_events?org_id=eq.${provider.org_id}&provider_id=eq.${provider.id}&provider_event_id=eq.${encodeURIComponent(eventId)}`;
    const previous=(await rest(url,serviceKey,`${eventPath}&select=processing_status`))?.[0];
    if(['processed','ignored'].includes(previous?.processing_status))continue;
    await rest(url,serviceKey,'instagram_webhook_events?on_conflict=provider_id,provider_event_id',{
      method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({org_id:provider.org_id,provider_id:provider.id,provider_event_id:eventId,event_type:eventType,payload:envelope})});
    try {
      if(!provider.unmapped) {
        const normalized={...envelope,event_type:eventType};
        await processMessagingWebhook(provider,normalized,url,serviceKey);
        if(['conversation_conversations','conversation_messages','conversation_message'].includes(eventType)) {
          const account=await resolveWebhookAccount(provider,normalized,url,serviceKey);
          if(account)await instagramHistory({...services(),send:rawProviderRequest}).callback(provider,account,normalized);
        }
        await processProfileWebhook(provider,normalized,url,serviceKey);
        await processListPostsWebhook(provider,normalized,url,serviceKey);
        await processCommentWebhook(provider,normalized,url,serviceKey);
        await processFollowStatusWebhook(provider,normalized,url,serviceKey);
        if(!['messaging','comments','comment','comment_created','conversation_messages','conversation_conversations','conversation_message'].includes(eventType)) {
          const account=await resolveWebhookAccount(provider,normalized,url,serviceKey);
          if(account)await rest(url,serviceKey,'rpc/instagram_emit_bridge_metadata',{method:'POST',body:JSON.stringify({p_org_id:provider.org_id,p_provider:provider.id,p_account:account.id,p_envelope:normalized})});
        }
      }
      await rest(url,serviceKey,eventPath,{method:'PATCH',body:JSON.stringify({processing_status:provider.unmapped?'ignored':'processed',processed_at:now(),error_message:provider.unmapped?'پیج هنوز به سازمانی تخصیص داده نشده است.':null})});
    } catch {
      await rest(url,serviceKey,eventPath,{method:'PATCH',body:JSON.stringify({processing_status:'failed',error_message:'پردازش رویداد ناموفق بود؛ نیازمند تلاش مجدد است.'})});
      return json(503,{success:false});
    }
  }
  const delivery=instagramOutbound({...services(),send:rawProviderRequest}).drain().catch(()=>0);
  if(typeof EdgeRuntime!=='undefined')EdgeRuntime.waitUntil(delivery);else await delivery;
  return json(200,{success:true});
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const url = text(Deno.env.get('SUPABASE_URL'));
  const serviceKey = text(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!url || !serviceKey) return json(500, { success: false, message: 'تنظیمات سرور کامل نیست.' });
  try {
    if (['GET', 'POST'].includes(req.method) && new URL(req.url).searchParams.has('provider')) return await handleWebhook(req, url, serviceKey);
    const body = parse(await req.text());
    const managed=managedInstagram({...services(),encrypt:encryptSecret,decrypt:decryptSecret,providerRequest,publicBase,json,
      syncKnownAccounts:(provider:any,accounts:any[])=>syncAccounts(provider,url,serviceKey,provider.org_id,accounts)});
    if(text(body.action).startsWith('bridge_'))return await handleInstagramBridge(req,body,{...services(),providerRequest,json});
    if(body.action==='callback_destination')return await managed.handle(req,body,{});
    const context = await getAuthContext(req, url, serviceKey);
    if (context.isService) {
      const workflowOrgId = text(body?.orgId);
      if (!workflowOrgId && body.action!='maintenance') throw new Error('سازمان اجرای سروری مشخص نیست.');
      context.orgId = workflowOrgId;
    }
    const action = text(body?.action || 'list');
    if(action==='maintenance') {
      if(!context.isService)throw new Error('این عملیات فقط برای پردازشگر سرور مجاز است.');
      const count=await instagramOutbound({...services(),send:rawProviderRequest}).drain();
      const cache=createInstagramMediaCache({...services(),supabaseUrl:url,serviceRoleKey:serviceKey,publicBaseUrl:publicBase(req)});
      const mediaWork=cache.drain().catch(()=>0);
      if(typeof EdgeRuntime!=='undefined')EdgeRuntime.waitUntil(mediaWork);else await mediaWork;
      const due=await rest(url,serviceKey,`instagram_providers?is_central=eq.true&is_active=eq.true&or=(health->>checked_at.is.null,health->>checked_at.lt.${encodeURIComponent(new Date(Date.now()-3600000).toISOString())})&select=*&limit=10`);
      for(const provider of due){try{await managed.check(provider);}catch(error){await rest(url,serviceKey,`instagram_providers?id=eq.${provider.id}`,{method:'PATCH',body:JSON.stringify({health:{...provider.health,checked_at:now(),error:error instanceof InstagramWalletError?error.message:'بررسی سلامت سرویس ناموفق بود.'}})});}}
      return json(200,{success:true,processed:count});
    }
    if(['connection_status','begin_connection','finish_connection'].includes(action))requireConnectionManagement(context);
    const managedResult=await managed.handle(req,body,context);
    if(managedResult)return managedResult;
    if (action === 'list') { requireConnectionManagement(context); return isAdmin(context) ? await listProviders(req, url, serviceKey, context) : await managed.handle(req,{action:'connection_status'},context); }
    if(action==='sync_conversation_history') {
      requireInstagramInboxView(context);
      const id=text(body.conversationId);
      const path='instagram_conversations?org_id=eq.'+context.orgId+'&id=eq.'+encodeURIComponent(id)+'&select=id,org_id,provider_id,account_id,provider_thread_id,provider_conversation_id';
      const conversation=(await (context.isService?rest(url,serviceKey,path):userRest(url,context,path)))?.[0];
      if(!conversation)throw new Error('دسترسی به این گفتگو ندارید.');
      const claimed=await services().rpc('instagram_claim_history',{p_org:context.orgId,p_conversation:id});
      if(!claimed)return json(200,{success:true,queued:false});
      const account=(await rest(url,serviceKey,'instagram_accounts?id=eq.'+conversation.account_id+'&org_id=eq.'+context.orgId+'&select=id,provider_account_id,instagram_user_id,is_active,username'))?.[0];
      const provider=(await rest(url,serviceKey,'instagram_providers?id=eq.'+conversation.provider_id+'&org_id=eq.'+context.orgId+'&select=*'))?.[0];
      if(!account?.is_active||!provider?.is_active)return json(200,{success:true,queued:false});
      await instagramHistory({...services(),send:rawProviderRequest}).request(provider,account,conversation);
      const recentStory=(await rest(url,serviceKey,'instagram_messages?org_id=eq.'+context.orgId+'&conversation_id=eq.'+id+'&story_interaction_type=eq.story_reply&created_at=gt.'+encodeURIComponent(new Date(Date.now()-24*3600_000).toISOString())+'&select=id&limit=1'))?.[0];
      if(recentStory){const work=instagramHistory({...services(),send:rawProviderRequest}).requestStories(provider,account).catch(()=>false);if(typeof EdgeRuntime!=='undefined')EdgeRuntime.waitUntil(work);else await work;}
      return json(200,{success:true,queued:true});
    }
    if (action === 'save_provider') {
      if(!isAdmin(context,true))throw new Error('تنظیم سرویس‌دهنده فقط برای مدیر مرکزی مجاز است.');
      requireConnectionManagement(context);
      const providerId = text(body?.providerId);
      const name = text(body?.name);
      const apiKey = text(body?.apiKey);
      if (!name) throw new Error('نام اتصال را وارد کنید.');
      const existing = providerId ? (await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(providerId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=*`))?.[0] : null;
      if (providerId && !existing) throw new Error('اتصال موردنظر پیدا نشد.');
      const providerKey = text(body?.providerKey || existing?.provider_key);
      const adapter = getInstagramProvider(providerKey);
      if (!adapter) throw new Error('سرویس‌دهندهٔ انتخاب‌شده پشتیبانی نمی‌شود.');
      const requestedBaseUrl = text(body?.baseUrl);
      const existingBaseUrl = text(existing?.settings?.base_url) === 'https://boxapi.ir' ? '' : text(existing?.settings?.base_url);
      const baseUrl = requestedBaseUrl || existingBaseUrl || adapter.defaultBaseUrl;
      if (body?.isActive === true && adapter.apiBaseUrlRequired && !baseUrl) throw new Error(`آدرس پایهٔ API ${adapter.label} را وارد کنید.`);
      const settings = { ...(existing?.settings || {}), base_url: baseUrl, domain: text(body?.domain || existing?.settings?.domain), redirect_url: text(body?.redirectUrl || existing?.settings?.redirect_url) };
      const payload = { org_id: context.orgId, provider_key: adapter.key, name, settings, is_active: body?.isActive === true && Boolean(text(existing?.api_key_encrypted) || apiKey), updated_at: now(), ...(existing ? {} : { created_by: context.userId }), ...(apiKey ? { api_key_encrypted: await encryptSecret(apiKey) } : {}) };
      const saved = await rest(url, serviceKey, providerId ? `instagram_providers?id=eq.${encodeURIComponent(providerId)}&org_id=eq.${encodeURIComponent(context.orgId)}` : 'instagram_providers', { method: providerId ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      return json(200, { success: true, provider: providerSummary((Array.isArray(saved) ? saved[0] : saved) || { ...existing, ...payload, id: providerId }, req) });
    }
    const providerId = text(body?.providerId);
    if (action === 'webhook_diagnostics') return await webhookDiagnostics(url, serviceKey, context, providerId);
    if (action === 'list_showcases') {
      const instagramPermission = context.permissions?.instagram_conversations || {};
      const saasAdmin = context.permissions?.__saas_admin || {};
      if (!(saasAdmin.view === true || saasAdmin.edit === true || instagramPermission.view === true)) throw new Error('اجازه مشاهده ویترین‌های اینستاگرام را ندارید.');
      const showcases = await rest(url, serviceKey, `instagram_product_showcases?org_id=eq.${encodeURIComponent(context.orgId)}&select=*&order=updated_at.desc`);
      const items = await rest(url, serviceKey, `instagram_product_showcase_items?org_id=eq.${encodeURIComponent(context.orgId)}&select=*&order=sort_order.asc,created_at.asc`);
      return json(200, { success: true, showcases: showcases.map((showcase: any) => ({ ...showcase, items: items.filter((item: any) => item.showcase_id === showcase.id) })) });
    }
    if (action === 'save_showcase') {
      requireShowcaseManagement(context);
      const showcaseId = text(body?.showcaseId);
      const name = text(body?.name);
      const sourceKind = ['manual', 'price_list', 'online_catalog'].includes(text(body?.sourceKind)) ? text(body?.sourceKind) : 'manual';
      const sourceId = text(body?.sourceId) || null;
      const accountIds=[...new Set((Array.isArray(body.accountIds)?body.accountIds:body.accountId?[body.accountId]:[]).map(text).filter(Boolean))];
      if (!name) throw new Error('نام ویترین را وارد کنید.');
      for(const id of accountIds) {
        const account=(await rest(url,serviceKey,`instagram_accounts?id=eq.${encodeURIComponent(id)}&org_id=eq.${context.orgId}&select=id`))?.[0];
        if(!account)throw new Error('پیج انتخاب‌شده معتبر نیست.');
      }
      if (sourceId && sourceKind === 'online_catalog') {
        const catalog = (await rest(url, serviceKey, `online_catalogs?id=eq.${encodeURIComponent(sourceId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id`))?.[0];
        if (!catalog) throw new Error('کاتالوگ آنلاین انتخاب‌شده معتبر نیست.');
      }
      if (sourceId && sourceKind === 'price_list') {
        const priceList = (await rest(url, serviceKey, `price_lists?id=eq.${encodeURIComponent(sourceId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id`))?.[0];
        if (!priceList) throw new Error('لیست قیمت انتخاب‌شده معتبر نیست.');
      }
      const buttonTemplates = Array.isArray(body?.buttonTemplates) ? body.buttonTemplates
        .map((button: any, index: number) => ({ key: text(button?.key) || `button_${index + 1}`, title: text(button?.title).slice(0, 80), action_type: text(button?.action_type || 'open_url'), payload: button?.payload && typeof button.payload === 'object' ? button.payload : {} }))
        .filter((button: any) => button.title && ['open_url', 'send_message', 'trigger_workflow', 'field_value', 'request_human'].includes(button.action_type)).slice(0, 3) : [];
      const imageUrl = text(body?.imageUrl);
      if (imageUrl && !/^https:\/\//i.test(imageUrl)) throw new Error('نشانی تصویر باید با https شروع شود.');
      const payload = { org_id: context.orgId, account_id: accountIds[0] || null, account_ids: accountIds, name, description: text(body?.description) || null, source_kind: sourceKind, source_id: sourceId, presentation: { layout: 'carousel', max_items: Math.min(10, Math.max(1, Number(body?.maxItems || 10))), image_url: imageUrl || null }, button_templates: buttonTemplates, is_active: body?.isActive !== false, updated_at: now(), ...(showcaseId ? {} : { created_by: context.userId }) };
      const saved = await rest(url, serviceKey, showcaseId ? `instagram_product_showcases?id=eq.${encodeURIComponent(showcaseId)}&org_id=eq.${encodeURIComponent(context.orgId)}` : 'instagram_product_showcases', { method: showcaseId ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      const showcase = Array.isArray(saved) ? saved[0] : saved;
      if (!showcase?.id) throw new Error('ذخیره ویترین انجام نشد.');
      if (Array.isArray(body?.items)) {
        await rest(url, serviceKey, `instagram_product_showcase_items?showcase_id=eq.${encodeURIComponent(showcase.id)}&org_id=eq.${encodeURIComponent(context.orgId)}`, { method: 'DELETE' });
        const items = body.items.map((item: any, index: number) => ({ org_id: context.orgId, showcase_id: showcase.id, source_module_id: text(item?.source_module_id), source_record_id: text(item?.source_record_id), sort_order: index, title_override: text(item?.title_override) || null, image_override_url: text(item?.image_override_url) || null, field_bindings: item?.field_bindings && typeof item.field_bindings === 'object' ? item.field_bindings : {}, snapshot: item?.snapshot && typeof item.snapshot === 'object' ? item.snapshot : {} }))
          .filter((item: any) => ['products', 'billboards', 'product_bundles'].includes(item.source_module_id) && item.source_record_id);
        if (items.length) await rest(url, serviceKey, 'instagram_product_showcase_items', { method: 'POST', body: JSON.stringify(items) });
      }
      return json(200, { success: true, showcase });
    }
    if (action === 'delete_showcase') {
      requireShowcaseManagement(context);
      const showcaseId = text(body?.showcaseId);
      await rest(url, serviceKey, `instagram_product_showcases?id=eq.${encodeURIComponent(showcaseId)}&org_id=eq.${encodeURIComponent(context.orgId)}`, { method: 'DELETE' });
      return json(200, { success: true });
    }
    if (action === 'save_account_config') {
      requireConnectionManagement(context);
      const accountId = text(body?.accountId);
      const account = (await rest(url, serviceKey, `instagram_accounts?id=eq.${encodeURIComponent(accountId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,settings,updated_at`))?.[0];
      if (!account) throw new Error('پیج اینستاگرام پیدا نشد.');
      if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== account.updated_at) return json(409,{success:false});
      const catalogId = text(body?.catalogId);
      if (catalogId) {
        const catalog = (await rest(url, serviceKey, `online_catalogs?id=eq.${encodeURIComponent(catalogId)}&org_id=eq.${encodeURIComponent(context.orgId)}&is_active=eq.true&select=id`))?.[0];
        if (!catalog) throw new Error('ویترین محصول انتخاب‌شده معتبر نیست.');
      }
      const buttons = Array.isArray(body?.buttons) ? body.buttons
        .map((button: any) => ({ title: text(button?.title).slice(0, 80), url: text(button?.url).slice(0, 2048) }))
        .filter((button: any) => button.title && button.url).slice(0, 3) : [];
      const saved = await rest(url, serviceKey, `instagram_accounts?id=eq.${encodeURIComponent(accountId)}&org_id=eq.${encodeURIComponent(context.orgId)}&updated_at=eq.${encodeURIComponent(account.updated_at)}&select=id`, {
        method: 'PATCH', body: JSON.stringify({ settings: { ...(account.settings || {}), catalog_id: catalogId || null, default_buttons: buttons }, updated_at: now() }),
      });
      if (!saved?.length) return json(409,{success:false});
      return json(200, { success: true });
    }
    if (action === 'send_message') {
      let conversationId = text(body?.conversationId);
      const sourceCommentId=text(body?.commentId);
      let sourceComment=null;
      if(sourceCommentId) {
        const permission=context.permissions?.instagram_comments || {}, admin=context.permissions?.__saas_admin || {};
        if(!context.isService && admin.edit!==true && admin.view!==true && (permission.view!==true || permission.fields?.reply!==true))throw new Error('اجازهٔ پاسخ خصوصی به کامنت ندارید.');

        const path=`instagram_comments?id=eq.${encodeURIComponent(sourceCommentId)}&org_id=eq.${context.orgId}&select=id,provider_id,account_id,provider_comment_id,author_scoped_id,author_username,author_name`;
        sourceComment=(context.isService?await rest(url,serviceKey,path):await userRest(url,context,path))?.[0];
        if(!sourceComment?.author_scoped_id)throw new Error('شناسهٔ مخاطب این کامنت برای پاسخ خصوصی دریافت نشده است.');
        const c=(await rest(url,serviceKey,'instagram_contacts?on_conflict=account_id,instagram_scoped_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify({
          org_id:context.orgId,account_id:sourceComment.account_id,instagram_scoped_id:sourceComment.author_scoped_id,
          ...(normalizeInstagramUsername(sourceComment.author_username)?{username:normalizeInstagramUsername(sourceComment.author_username)}:{}),
          ...(sourceComment.author_name?{display_name:sourceComment.author_name}:{})
        })}))?.[0];
        const v=(await rest(url,serviceKey,'instagram_conversations?on_conflict=provider_id,account_id,provider_thread_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify({
          org_id:context.orgId,provider_id:sourceComment.provider_id,account_id:sourceComment.account_id,contact_id:c.id,provider_thread_id:sourceComment.author_scoped_id
        })}))?.[0];conversationId=v?.id;
      }
      const replyPermission = context.permissions?.[sourceComment ? 'instagram_comments' : 'instagram_conversations'] || {};
      const saasAdmin = context.permissions?.__saas_admin || {};
      const isSaasAdmin = saasAdmin.view === true || saasAdmin.edit === true;
      if (!isSaasAdmin && (replyPermission.view !== true || replyPermission.fields?.reply !== true)) throw new Error('اجازه پاسخ‌گویی به گفتگوهای اینستاگرام را ندارید.');
      const conversations = context.isService || sourceComment
        ? await rest(url, serviceKey, `instagram_conversations?id=eq.${encodeURIComponent(conversationId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,provider_id,account_id,contact_id,last_eligible_inbound_at`)
        : await userRest(url, context, `instagram_conversations?id=eq.${encodeURIComponent(conversationId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,provider_id,account_id,contact_id,last_eligible_inbound_at`);
      const conversation = conversations?.[0];
      if (!conversation) throw new Error('گفتگو پیدا نشد.');
      // Reject before queueing so an expired Instagram window never becomes a failed job or a vague error.
      const humanSupport = body.humanSupportReply === true && !context.isService && Boolean(context.userId)
        && !sourceComment && !body.automated && !body.requireFollow && !body.showcaseId
        && !body.forwardedFrom && !body.buttons?.length;
      if (!sourceComment) assertDirectWindow(conversation.last_eligible_inbound_at,Date.now(),humanSupport);
      const providers = await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(conversation.provider_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=*`);
      const accountRows = await rest(url, serviceKey, `instagram_accounts?id=eq.${encodeURIComponent(conversation.account_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=provider_account_id,capabilities,username`);
      const contactRows = await rest(url, serviceKey, `instagram_contacts?id=eq.${encodeURIComponent(conversation.contact_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=instagram_scoped_id,follow_status,follow_status_checked_at`);
      let message = text(body?.message);
      const introduction=message;
      const showcaseId = text(body?.showcaseId);
      let showcaseButtons: any[] = [];
      if (showcaseId) {
        const showcase = (await rest(url, serviceKey, `instagram_product_showcases?id=eq.${encodeURIComponent(showcaseId)}&org_id=eq.${encodeURIComponent(context.orgId)}&is_active=eq.true&select=id,name,description,presentation,button_templates,source_kind,source_id,account_id,account_ids`))?.[0];
        if (!showcase || (showcase.account_ids?.length ? !showcase.account_ids.includes(conversation.account_id) : showcase.account_id && showcase.account_id !== conversation.account_id)) throw new Error('این پیام دکمه‌دار برای پیج انتخاب‌شده فعال نیست.');
        const showcaseItems = await resolveShowcaseItems(showcase, url, serviceKey, context.orgId);
        const itemLines = showcaseItems.map((item: any) => {
          const snapshot = item?.snapshot || item || {};
          const price = snapshot?.price === null || snapshot?.price === undefined || snapshot?.price === '' ? '' : ` — ${Number(snapshot.price).toLocaleString('fa-IR')} ریال${text(snapshot.unit_name) ? ` / ${text(snapshot.unit_name)}` : ''}`;
          return `• ${text(snapshot.title) || 'محصول'}${price}`;
        });
        message = [message, text(showcase.description) || `ویترین محصولات: ${text(showcase.name)}`, ...itemLines].filter(Boolean).join('\n');
        showcaseButtons = (Array.isArray(showcase.button_templates) ? showcase.button_templates : []).map((button: any, index: number) => ({
          title: text(button?.title),
          action_type: text(button?.action_type || 'postback'),
          url: text(button?.payload?.url),
          payload: { version: 1, showcase_id: showcase.id, button_key: text(button?.key || `button_${index + 1}`), action_type: text(button?.action_type || 'postback'), data: button?.payload || {} },
        }));
      }
      if(!context.isService)for(const attachment of (Array.isArray(body.attachments)?body.attachments:[])){
        const raw=text(attachment.url);
        if(!raw.includes('/object/sign/instagram-media/'))continue;
        const parsed=new URL(raw);
        if(parsed.origin!==new URL(publicBase(req)).origin)throw new Error('نشانی فایل خصوصی معتبر نیست.');
        const path=decodeURIComponent(parsed.pathname.split('/object/sign/instagram-media/')[1]||'');
        const visible=(await userRest(url,context,'instagram_media_cache?org_id=eq.'+context.orgId+'&storage_bucket=eq.instagram-media&storage_path=eq.'+encodeURIComponent(path)+'&status=eq.ready&select=id&limit=1'))?.[0];
        if(!visible)throw new Error('اجازهٔ استفاده از فایل این گفتگو را ندارید.');
      }
      const mediaOperations=instagramMediaOperations(Array.isArray(body.attachments)?body.attachments:[]);
      if (!message && !showcaseId && !mediaOperations.length) throw new Error('متن پیام، ویترین یا پیوست را انتخاب کنید.');
      const providerForMessage = providers?.[0], accountForMessage = accountRows?.[0], contactForMessage = contactRows?.[0];
      if (!providerForMessage || !accountForMessage?.provider_account_id || !contactForMessage?.instagram_scoped_id) throw new Error('اطلاعات پیج یا مخاطب برای ارسال کامل نیست.');
      const configuredButtons = showcaseId ? showcaseButtons : (Array.isArray(body?.buttons) ? body.buttons : []);
      const buttons = Array.isArray(configuredButtons) ? configuredButtons.map((button: any, index: number) => {
        const title = text(button?.title).slice(0, 80);
        const actionType = text(button?.type || button?.action_type || (button?.url ? 'web_url' : 'postback'));
        if (actionType === 'web_url' || actionType === 'open_url') return { type: 'web_url', title, url: text(button?.url) };
        const rawPayload = button?.payload && typeof button.payload === 'object'
          ? JSON.stringify(button.payload)
          : text(button?.payload || button?.key || `button_${index + 1}`);
        return { type: 'postback', title, payload: rawPayload };
      }).filter((button: any) => button.title && ((button.type === 'web_url' && button.url) || (button.type === 'postback' && button.payload))).slice(0, 3) : [];
      const showcasePresentation = showcaseId
        ? (await rest(url, serviceKey, `instagram_product_showcases?id=eq.${encodeURIComponent(showcaseId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,name,description,presentation,source_kind,source_id`))?.[0]
        : null;
      const genericItems = showcasePresentation
        ? await resolveShowcaseItems(showcasePresentation, url, serviceKey, context.orgId)
        : [];
      const showcaseImageUrl = text(showcasePresentation?.presentation?.image_url);
      const hasGenericImage = Boolean(showcaseImageUrl || genericItems.some((item: any) => text(item?.image_url)));
      const genericElements = hasGenericImage && showcasePresentation ? (genericItems.length ? genericItems : [{ title: showcasePresentation.name, description: showcasePresentation.description, image_url: showcaseImageUrl }])
        .slice(0, 10)
        .map((item: any) => {
          const snapshot = item?.snapshot || item || {};
          const title = text(snapshot.title) || text(showcasePresentation.name) || 'پیام اینستاگرام';
          const subtitle = text(snapshot.description) || text(showcasePresentation.description) || undefined;
          const imageUrl = text(snapshot.image_url) || showcaseImageUrl || undefined;
          return { title, ...(subtitle ? { subtitle } : {}), ...(imageUrl ? { image_url: imageUrl } : {}), ...(buttons.length ? { buttons } : {}) };
        }) : [];
      const requireFollow=body.requireFollow===true;
      const following=contactForMessage.follow_status==='following' && Date.parse(contactForMessage.follow_status_checked_at||'')>Date.now()-5*60000;
      const gate=(requireFollow&&!following)||Boolean(sourceComment) ? {
        required:requireFollow,expires_at:new Date(Date.now()+(sourceComment?7:1)*86400000).toISOString(),
        prompt:text(body.followPrompt)||(requireFollow?'برای دریافت پاسخ، پیج را دنبال کنید و سپس دکمهٔ بررسی را بزنید.':'برای دریافت پاسخ روی دکمهٔ ادامه بزنید.'),
        page_title:text(body.followPageTitle)||'مشاهدهٔ پیج',check_title:text(body.followCheckTitle)||(requireFollow?'فالو کردم؛ بررسی کن':'ادامه و دریافت پاسخ'),
      }:null;
      let replyTo=null;
      if(text(body.replyToMessageId)) {
        const path='instagram_messages?id=eq.'+encodeURIComponent(text(body.replyToMessageId))+'&org_id=eq.'+context.orgId+'&conversation_id=eq.'+conversation.id+'&select=id,provider_message_id';
        replyTo=(context.isService?await rest(url,serviceKey,path):await userRest(url,context,path))?.[0];
        if(!replyTo?.provider_message_id)throw new Error('پیام مرجع پاسخ در این گفتگو پیدا نشد.');
      }
      const base={account_id:accountForMessage.provider_account_id,recipient_id:contactForMessage.instagram_scoped_id,...(replyTo?{reply_to:{mid:replyTo.provider_message_id}}:{})};
      const operations=[
        ...(genericElements.length?[...(introduction?[{operation:'send_message',body:{message:introduction}}]:[]),{operation:'send_generic_template',body:{elements:genericElements}}]:message?[{operation:'send_message',body:{message,...(buttons.length?{buttons}:{})}}]:[]),
        ...mediaOperations,
      ];
      const requestKey=text(body.idempotencyKey)||crypto.randomUUID();
      const results=[];
      for(const [index,part] of operations.entries())results.push(await providerRequest(providerForMessage,part.operation,{...base,...part.body,...(body.forwardedFrom?{__forwarded_from:{source_type:text(body.forwardedFrom.source_type),source_id:text(body.forwardedFrom.source_id)}}:{})},
        {requestId:requestKey+':part:'+index,userId:context.userId,automated:body.automated===true,followGate:gate,humanSupport}));
      if(gate && results[0]?.jobId) {
        const buttons=[
          ...(requireFollow?[{type:'web_url',title:gate.page_title,url:`https://www.instagram.com/${encodeURIComponent(accountForMessage.username)}/`}]:[]),
          {type:'postback',title:gate.check_title,payload:FOLLOW_CHECK_PREFIX+results[0].jobId},
        ];
        await providerRequest(providerForMessage,sourceComment?'private_reply':'send_message',{
          account_id:base.account_id,...(sourceComment?{comment_id:sourceComment.provider_comment_id}:{recipient_id:base.recipient_id}),
          message:gate.prompt,buttons,
        },{requestId:requestKey+':follow-prompt',userId:context.userId,automated:body.automated===true});
      }
      if(gate?.required && !sourceComment) {
        const contact=(await rest(url,serviceKey,`instagram_contacts?id=eq.${conversation.contact_id}&org_id=eq.${context.orgId}&select=*`))?.[0];
        try {await requestFollowStatus(providerForMessage,{...accountForMessage,id:conversation.account_id},contact,url,serviceKey,true);}catch{/* the explicit check button can retry */}
      }
      return json(200,{success:true,queued:results.some(result=>result?.queued),duplicate:results.length>0&&results.every(result=>result?.duplicate),waitingForFollow:Boolean(gate)});
    }

    if (action === 'save_conversation_links') {
      requireInstagramInboxEdit(context);
      const conversationId = text(body?.conversationId);
      if (!conversationId) throw new Error('گفتگوی اینستاگرام انتخاب نشده است.');
      const conversation = (await rest(url, serviceKey, `instagram_conversations?id=eq.${encodeURIComponent(conversationId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,contact_id`))?.[0];
      if (!conversation) throw new Error('گفتگوی انتخاب‌شده در سازمان شما پیدا نشد.');
      if(!context.isService && !(await userRest(url,context,`instagram_conversations?id=eq.${encodeURIComponent(conversationId)}&select=id`))?.length)throw new Error('دسترسی به این گفتگو ندارید.');
      const targets = Array.isArray(body?.targets) ? body.targets : [];
      const uniqueTargets = Array.from(new Map(targets.map((item: any) => {
        const moduleId = text(item?.target_module_id);
        const recordId = text(item?.target_record_id);
        if (!['customers', 'marketing_leads', 'suppliers', 'employees'].includes(moduleId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordId)) throw new Error('رکورد مقصد اتصال معتبر نیست.');
        return [`${moduleId}:${recordId}`, { target_module_id: moduleId, target_record_id: recordId }];
      })).values());
      for (const target of uniqueTargets) {
        const path=`${target.target_module_id}?id=eq.${encodeURIComponent(target.target_record_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id`;
        const targetRecord=(context.isService?await rest(url,serviceKey,path):await userRest(url,context,path))?.[0];
        if (!targetRecord) throw new Error('یکی از رکوردهای انتخاب‌شده در سازمان شما پیدا نشد.');
      }
      const contact=(await rest(url,serviceKey,`instagram_contacts?id=eq.${conversation.contact_id}&org_id=eq.${context.orgId}&select=username,instagram_scoped_id`))?.[0];
      const username=normalizeInstagramUsername(contact?.username);
      if(username) for(const target of uniqueTargets) {
        // Use the user's existing module/row permissions for CRM field updates.
        const targetPath=`${target.target_module_id}?id=eq.${encodeURIComponent(target.target_record_id)}&org_id=eq.${context.orgId}`;
        const record=(await userRest(url,context,targetPath+'&select=instagram_id'))?.[0];
        if(record && (!text(record.instagram_id) || text(record.instagram_id)===text(contact.instagram_scoped_id)))
          await userRest(url,context,targetPath,{method:'PATCH',body:JSON.stringify({instagram_id:username})});
      }
      await services().rpc('instagram_replace_conversation_links',{p_org:context.orgId,p_conversation:conversationId,p_actor:context.userId,p_targets:Array.from(uniqueTargets)});
      return json(200, { success: true });
    }
    if (action === 'reply_comment') {
      const commentId = text(body?.commentId);
      const replyPermission = context.permissions?.instagram_comments || {};
      const saasAdmin = context.permissions?.__saas_admin || {};
      const isSaasAdmin = saasAdmin.view === true || saasAdmin.edit === true;
      if (!isSaasAdmin && (replyPermission.view !== true || replyPermission.fields?.reply !== true)) throw new Error('اجازه پاسخ‌گویی به کامنت‌های اینستاگرام را ندارید.');
      const comment = (await userRest(url, context, `instagram_comments?id=eq.${encodeURIComponent(commentId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=id,provider_id,account_id,provider_comment_id,media_id`))?.[0];
      const reply = text(body?.message);
      if (!comment || !reply) throw new Error('کامنت یا متن پاسخ معتبر نیست.');
      const provider = (await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(comment.provider_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=*`))?.[0];
      const account = (await rest(url, serviceKey, `instagram_accounts?id=eq.${encodeURIComponent(comment.account_id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=provider_account_id,username`))?.[0];
      if (!provider || !account?.provider_account_id) throw new Error('اطلاعات پیج برای پاسخ به کامنت کامل نیست.');
      const result=await providerRequest(provider,'reply_comment',{account_id:account.provider_account_id,comment_id:comment.provider_comment_id,message:reply},{requestId:text(body.idempotencyKey),userId:context.userId,automated:body.automated===true});
      return json(200, { success: true, queued: result?.queued === true });
    }
    if(action==='refresh_message_media') {
      requireInstagramInboxView(context);
      const path='instagram_messages?org_id=eq.'+context.orgId+'&id=eq.'+encodeURIComponent(text(body.messageId))+'&select=id,provider_message_id,conversation_id,story_interaction_type,conversation:conversation_id(org_id,account_id,provider_id)';
      const row=(await (context.isService?rest(url,serviceKey,path):userRest(url,context,path)))?.[0];
      if(!row||row.conversation?.org_id!==context.orgId)throw new Error('دسترسی به این پیام ندارید.');
      const account=(await rest(url,serviceKey,'instagram_accounts?id=eq.'+row.conversation.account_id+'&org_id=eq.'+context.orgId+'&select=id,provider_account_id,instagram_user_id,username,is_active'))?.[0];
      const provider=(await rest(url,serviceKey,'instagram_providers?id=eq.'+row.conversation.provider_id+'&org_id=eq.'+context.orgId+'&select=*'))?.[0];
      if(!account?.is_active||!provider?.is_active)throw new Error('اتصال این پیج فعال نیست.');
      const queued=row.provider_message_id&&!/^(outbound|webhook):/.test(row.provider_message_id)?await instagramHistory({...services(),send:rawProviderRequest}).requestDetail(provider,account,row.provider_message_id,row.conversation_id):false;
      if(row.story_interaction_type==='story_reply')await instagramHistory({...services(),send:rawProviderRequest}).requestStories(provider,account);
      return json(200,{success:true,queued});
    }
    if(action==='cache_visible_media') {
      requireInstagramInboxView(context);
      const ids=(Array.isArray(body.recordIds)?body.recordIds:[]).map(text).filter(value=>/^[0-9a-f-]{36}$/i.test(value)).slice(0,100);
      const cache=createInstagramMediaCache({...services(),supabaseUrl:url,serviceRoleKey:serviceKey,publicBaseUrl:publicBase(req)});
      const sources=[];
      if(ids.length)for(const [table,fields] of [
        ['instagram_accounts',[['profile_photo_url','account_avatar']]],
        ['instagram_contacts',[['profile_photo_url','contact_avatar']]],
        ['instagram_social_media',[['thumbnail_url','post_preview'],['media_url','post_media']]],
        ['instagram_messages',[['attachment_url','message_attachment'],['attachment_thumbnail_url','message_thumbnail']]],
        ['instagram_interaction_events',[['media_thumbnail_url','interaction_preview']]],
      ]) {
        const columns=Array.from(new Set(['id',...(table==='instagram_accounts'?[]:table==='instagram_messages'?['conversation:conversation_id(account_id)']:['account_id']),...(['instagram_messages','instagram_interaction_events'].includes(table)?['conversation_id']:[]),...(table==='instagram_messages'?['provider_payload']:[]),...fields.map(([field])=>field)]));
        const path=table+'?org_id=eq.'+context.orgId+'&id=in.('+ids.join(',')+')&select='+columns.join(',');
        const rows=context.isService?await rest(url,serviceKey,path):await userRest(url,context,path);
        for(const row of rows)if(table==='instagram_messages')row.account_id=row.conversation?.account_id;
        for(const row of rows)for(const [field,kind] of fields)if(row[field])sources.push({orgId:context.orgId,accountId:row.account_id||row.id,conversationId:row.conversation_id||null,recordId:row.id,kind,url:row[field]});
        if(table==='instagram_messages')for(const row of rows){
          const payload=row.provider_payload||{};
          const album=Array.isArray(payload.instagram_images)?payload.instagram_images.map(item=>({url:item.url})):
            (Array.isArray(payload.message?.attachments||payload.attachments)?(payload.message?.attachments||payload.attachments).map(item=>({url:extractMessageMedia({},{attachments:[item]}).attachmentUrl})):[]);
          album.slice(0,10).forEach((entry,index)=>{if(entry.url)sources.push({orgId:context.orgId,accountId:row.account_id,conversationId:row.conversation_id,recordId:row.id,kind:'message_attachment',slot:index?String(index):'main',url:entry.url});});
        }
      }
      let missingSources=sources;
      if(ids.length&&sources.length) {
        const existingRows=await rest(url,serviceKey,`instagram_media_cache?org_id=eq.${encodeURIComponent(context.orgId)}&source_record_id=in.(${ids.join(',')})&select=source_key,source_url,status`);
        const settledByKey=new Map((existingRows||[]).map((row:any)=>[String(row.source_key||''),row]));
        missingSources=sources.filter((item:any)=>{
          const row:any=settledByKey.get(`${item.kind}:${item.recordId}:${item.slot||'main'}`);
          return !(row&&['ready','expired'].includes(String(row.status||''))&&String(row.source_url||'')===String(item.url||''));
        });
      }
      const queued=missingSources.length?await cache.enqueue(missingSources):0;
      const work=cache.drain(context.orgId,queued>0?4:1).catch(()=>0);
      if(typeof EdgeRuntime!=='undefined')EdgeRuntime.waitUntil(work);else await work;
      return json(200,{success:true,queuedCount:queued});
    }
    if (action === 'sync_contact_profiles') {
      requireInstagramInboxView(context);
      const contacts = await rest(url, serviceKey, `instagram_contacts?org_id=eq.${encodeURIComponent(context.orgId)}&username=is.null&select=id,account_id,instagram_scoped_id,profile_lookup_requested_at&order=updated_at.desc&limit=50`);
      if (!contacts.length) return json(200, { success: true, queuedCount: 0 });
      const accountIds = Array.from(new Set(contacts.map((contact: any) => text(contact.account_id)).filter(Boolean)));
      const accounts = accountIds.length ? await rest(url, serviceKey, `instagram_accounts?org_id=eq.${encodeURIComponent(context.orgId)}&is_active=eq.true&id=in.(${accountIds.map(encodeURIComponent).join(',')})&select=id,provider_id,provider_account_id`) : [];
      const providerIds = Array.from(new Set(accounts.map((account: any) => text(account.provider_id)).filter(Boolean)));
      const providers = providerIds.length ? await rest(url, serviceKey, `instagram_providers?org_id=eq.${encodeURIComponent(context.orgId)}&is_active=eq.true&id=in.(${providerIds.map(encodeURIComponent).join(',')})&select=*`) : [];
      const accountById = new Map(accounts.map((account: any) => [account.id, account]));
      const providerById = new Map(providers.map((provider: any) => [provider.id, provider]));
      let queuedCount = 0;
      for (let index = 0; index < contacts.length; index += 10) {
        const result = await Promise.all(contacts.slice(index, index + 10).map(async (contact: any) => {
          try { return await requestContactProfile(providerById.get(text(accountById.get(contact.account_id)?.provider_id)), accountById.get(contact.account_id), contact, url, serviceKey); }
          catch (error) { console.warn('instagram bulk contact profile lookup skipped', error); return false; }
        }));
        queuedCount += result.filter(Boolean).length;
      }
      return json(200, { success: true, queuedCount });
    }
    if (action === 'sync_account_profiles') {
      requireInstagramInboxView(context);
      const accounts = await rest(url,serviceKey,`instagram_accounts?org_id=eq.${context.orgId}&is_active=eq.true&profile_photo_url=is.null&select=id,provider_id,provider_account_id,settings&limit=20`);
      let queuedCount=0;
      for (const account of accounts) {
        const at=Date.parse(text(account.settings?.profile_lookup_requested_at));
        if(Number.isFinite(at) && Date.now()-at<6*60*60*1000)continue;
        const provider=(await rest(url,serviceKey,`instagram_providers?id=eq.${account.provider_id}&org_id=eq.${context.orgId}&is_active=eq.true&select=*`))?.[0];
        if(!provider)continue;
        await providerRequest(provider,'get_profile',{account_id:account.provider_account_id});
        await rest(url,serviceKey,`instagram_accounts?id=eq.${account.id}&org_id=eq.${context.orgId}`,{method:'PATCH',body:JSON.stringify({settings:{...account.settings,profile_lookup_requested_at:now()}})});
        queuedCount++;
      }
      return json(200,{success:true,queuedCount});
    }
    const provider = (await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(providerId)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=*`))?.[0];
    if (!provider) throw new Error('اتصال سرویس‌دهندهٔ اینستاگرام پیدا نشد.');
    if (action === 'delete_provider') {
      if(!isAdmin(context,true))throw new Error('تنظیم سرویس‌دهنده فقط برای مدیر مرکزی مجاز است.');
      if(provider.is_central || provider.central_provider_id)throw new Error('سرویس مرکزی را غیرفعال کنید؛ سابقه حذف نمی‌شود.');
      requireConnectionManagement(context);
      await rest(url, serviceKey, `instagram_providers?id=eq.${encodeURIComponent(providerId)}&org_id=eq.${encodeURIComponent(context.orgId)}`, { method: 'DELETE' });
      return json(200, { success: true });
    }
    if (action === 'sync_accounts') { requireConnectionManagement(context); return json(200, { success: true, syncedCount: await syncAccounts(provider, url, serviceKey, context.orgId) }); }
    if (action === 'sync_posts') {
      requireInstagramInboxView(context);
      const accountId = text(body?.accountId);
      const account = (await rest(url, serviceKey, `instagram_accounts?id=eq.${encodeURIComponent(accountId)}&provider_id=eq.${encodeURIComponent(provider.id)}&org_id=eq.${encodeURIComponent(context.orgId)}&select=provider_account_id`))?.[0];
      if (!account?.provider_account_id) throw new Error('پیج انتخاب‌شده برای این اتصال پیدا نشد.');
      if (body?.automatic === true) {
        const latestMedia = (await rest(url, serviceKey, `instagram_social_media?org_id=eq.${encodeURIComponent(context.orgId)}&account_id=eq.${encodeURIComponent(accountId)}&select=last_synced_at&order=last_synced_at.desc&limit=1`))?.[0];
        const syncedAt = Date.parse(text(latestMedia?.last_synced_at));
        if (Number.isFinite(syncedAt) && Date.now() - syncedAt < 5 * 60 * 1000) return json(200, { success: true, queued: false, skipped: true });
      }
      const result = await syncPosts(provider, account, Array.isArray(body?.fields) ? body.fields.map(text).filter(Boolean) : []);
      return json(200, { success: true, queued: true, result });
    }
    if (action === 'get_connect_url') {
      requireConnectionManagement(context);
      if(provider.is_central || provider.central_provider_id)throw new Error('اتصال پیج را از مسیر رزرو ظرفیت آغاز کنید.');
      const result = await providerRequest(provider, 'get_connect_url');
      return json(200, { success: true, connectUrl: text(result?.data?.instagram_oauth_url), provider: providerSummary(provider, req) });
    }
    throw new Error('عملیات درخواستی پشتیبانی نمی‌شود.');
  } catch (error) {
    return json(400, { success: false, message: error instanceof Error ? error.message : 'خطای نامشخص' });
  }
});
