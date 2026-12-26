// اتصال‌های خارجی: اعتبارسنجی و دریافت امن سفارش‌های ووکامرس در صندوق ورودی.
import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
import { getSyncRowCounts } from './external-sync-history.ts';
import { createWooProductContentService, withWooProductLease } from './product-content.ts';
import {
  buildWooOrderLineItemRef,
  buildWooProductEndpoint,
  formatWooVariationName,
  isWooProductExternalId,
  parseWooExternalProductId,
} from './woo-variations.ts';
import {
  convertPrintConfigForCurrency,
  isProductVisibleOnSite,
  makeSubgroupKey,
  normalizePricingRule,
  normalizeScopePolicy,
  normalizeWooSyncConfig,
  resolveEffectiveProductPolicy,
  resolveProductPriceLists,
  type PriceListRow,
} from './woo-sync-config.ts';
import { iranMobileE164, iranMobileLocal } from '../_shared/phone-number.ts';
import { loadOrgPlanAccess } from '../_shared/org-plan-access.ts';
import { isAgentPlanAllowed, sharedRestSelect } from '../_shared/ai-grounding.ts';
import { getAgentDefinition, getAgentToneGuidanceFa } from '../_shared/ai-agent-catalog.ts';
import { buildCustomerResponsePolicyText } from '../_shared/customer-response-policy.ts';
import { readExternalCustomerReplyKnowledge } from '../_shared/ai-customer-resources.ts';
import {
  applyAiAgentProviderPreferences,
  applyOrgAiProviderPreferences,
  getAiRoutingCatalogFilter,
  loadAiRoutingDefaults,
  loadAiRoutingProvider,
  loadOrgAiProviderPreferences,
} from '../_shared/ai-provider-routing.ts';
import { isModelInAiRouting } from '../_shared/ai-provider-catalog.ts';
import {
  buildAvalaiPromptCacheKey,
  isModelReasoning,
  tryResolveModelSlot,
} from '../_shared/ai-gateway.ts';
import {
  requestRoutedBackgroundChat,
  resolveAiModelConnection,
} from '../_shared/ai-provider-runtime.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-wc-webhook-signature, x-wc-webhook-topic, x-tazesystem-signature, x-tazesystem-timestamp',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, data: Record<string, unknown>) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
});
const trim = (value: unknown) => String(value ?? '').trim();
const supabaseUrl = trim(Deno.env.get('SUPABASE_URL')).replace(/\/+$/, '');
const serviceKey = trim(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const productImageAllowedOrigins = () => [
  supabaseUrl,
  ...trim(Deno.env.get('PRODUCT_CONTENT_IMAGE_ALLOWED_ORIGINS')).split(',').map((origin) => origin.trim()),
].filter(Boolean);
const planFeatureDisabledMessage = 'اتصال به وردپرس در پلن این سازمان فعال نیست.';

const cipherKey = async () => {
  const secret = trim(Deno.env.get('INTEGRATION_SECRET_ENCRYPTION_KEY')) || trim(Deno.env.get('INSTAGRAM_SECRET_ENCRYPTION_KEY'));
  if (!secret) throw new Error('کلید رمزنگاری اتصال‌ها در سرور تنظیم نشده است.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
};
const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const decode = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const encrypt = async (value: string) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipherKey(), new TextEncoder().encode(value));
  return `v1:${encode(iv)}:${encode(new Uint8Array(encrypted))}`;
};
const decrypt = async (value: string) => {
  const [version, iv, ciphertext] = value.split(':');
  if (version !== 'v1' || !iv || !ciphertext) throw new Error('اطلاعات اتصال معتبر نیست.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, await cipherKey(), decode(ciphertext));
  return new TextDecoder().decode(plain);
};
const randomSecret = () => encode(crypto.getRandomValues(new Uint8Array(32)));

const validateStoreUrl = (input: unknown) => {
  const url = new URL(trim(input));
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      url.pathname !== '/' || url.search || url.hash ||
      hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') || hostname.endsWith('.internal') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':') || !hostname.includes('.')) {
    throw new Error('آدرس فروشگاه باید دامنهٔ عمومی HTTPS بدون مسیر یا درگاه اختصاصی باشد.');
  }
  return url.origin;
};
const requireUserOrg = async (req: Request, orgId: string, write: boolean): Promise<{ orgId: string; userId: string }> => {
  const bearer = trim(req.headers.get('Authorization')).replace(/^Bearer\s+/i, '');
  if (!bearer || bearer === serviceKey) throw new Error('نشست کاربر معتبر نیست.');
  const { data: auth, error: authError } = await client.auth.getUser(bearer);
  if (authError || !auth.user) throw new Error('نشست کاربر معتبر نیست.');
  const { data: membership, error: membershipError } = await client.from('user_organization_memberships')
    .select('role_id, software_role, is_owner')
    .eq('org_id', orgId).eq('user_id', auth.user.id).eq('is_active', true).maybeSingle();
  if (membershipError || !membership) throw new Error('دسترسی به سازمان وجود ندارد.');
  const { data: featureAllowed, error: featureError } = await client.rpc('org_has_plan_feature', {
    p_org_id: orgId, p_feature_key: 'wordpress_connection', p_default_enabled: false,
  });
  if (featureError) throw featureError;
  if (featureAllowed !== true) throw new Error(planFeatureDisabledMessage);
  if (write) {
    const { data: settings, error: settingsError } = await client.from('saas_org_settings')
      .select('is_readonly').eq('org_id', orgId).maybeSingle();
    if (settingsError) throw settingsError;
    if (settings?.is_readonly === true) throw new Error('حساب سازمان در حالت فقط‌خواندنی است.');
  }
  if (membership.is_owner === true) return { orgId, userId: auth.user.id };
  if (membership.role_id) {
    const { data: role, error: roleError } = await client.from('org_roles').select('permissions')
      .eq('id', membership.role_id).eq('org_id', orgId).maybeSingle();
    if (roleError || !role) throw new Error('نقش سازمانی معتبر نیست.');
    const settings = role.permissions?.__settings_tabs || {};
    if (
      settings.view === false
      || settings.fields?.connections === false
      || settings.fields?.connection_woocommerce === false
      || (write && settings.edit === false)
    ) {
      throw new Error('اجازهٔ مدیریت اتصال فروشگاه را ندارید.');
    }
    return { orgId, userId: auth.user.id };
  }
  const roleName = trim(membership.software_role).toLowerCase();
  if (!['super_admin', 'admin', 'manager'].includes(roleName)) throw new Error('اجازهٔ مدیریت اتصال‌ها را ندارید.');
  return { orgId, userId: auth.user.id };
};

const safeConnection = (row: any) => ({
  id: row.id, name: row.name, base_url: row.base_url, provider: row.provider,
  is_active: row.is_active, webhook_key: row.webhook_key,
  last_checked_at: row.last_checked_at, last_check_status: row.last_check_status,
  sync_policy: row.sync_policy || { products: 'manual', customers: 'manual', invoices: 'manual' },
  sync_config: normalizeWooSyncConfig(row.sync_config),
});

const loadOrgPriceLists = async (orgId: string): Promise<PriceListRow[]> => {
  const { data, error } = await client.from('price_lists')
    .select('id,name,status,items')
    .eq('org_id', orgId)
    .eq('status', 'active')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data || []) as PriceListRow[];
};

const getProductCategoryAndSubgroup = (p: any) => {
  const isService = trim(p?.product_type) === 'service';
  const category = trim(isService ? (p?.product_category || p?.category) : (p?.category || p?.product_category));
  const subgroup = trim(isService ? (p?.service_subgroup || p?.goods_subgroup) : (p?.goods_subgroup || p?.service_subgroup));
  return { category, subgroup, subgroupKey: makeSubgroupKey(category, subgroup) };
};

const loadOrgCategoryLabels = async (orgId: string): Promise<Map<string, string>> => {
  const { data, error } = await client.from('dynamic_options')
    .select('category,value,label')
    .eq('org_id', orgId)
    .in('category', [
      'product_goods_categories',
      'product_goods_subgroups',
      'product_service_categories',
      'product_service_subgroups',
    ]);
  const map = new Map<string, string>();
  if (!error && Array.isArray(data)) {
    for (const row of data) {
      const val = trim(row.value);
      const lbl = trim(row.label);
      if (val && lbl) map.set(val, lbl);
    }
  }
  return map;
};

const loadOrgCatalogMeta = async (connection: any) => {
  const [priceLists, labelMap] = await Promise.all([
    loadOrgPriceLists(connection.org_id),
    loadOrgCategoryLabels(connection.org_id),
  ]);

  // Paginate across ALL active products in the organization (no 200-item cap)
  const allProducts: any[] = [];
  let totalProducts = 0;
  const chunkSize = 1000;
  for (let offset = 0; offset < 10000; offset += chunkSize) {
    const res = await client.from('products')
      .select('id,name,system_code,manual_code,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,sell_price,status', { count: offset === 0 ? 'exact' : undefined })
      .eq('org_id', connection.org_id)
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .range(offset, offset + chunkSize - 1);
    if (res.error) throw res.error;
    if (offset === 0) totalProducts = res.count || 0;
    const rows = res.data || [];
    allProducts.push(...rows);
    if (rows.length < chunkSize) break;
  }

  const catMap = new Map<string, { key: string; label: string; count: number; subgroups: Map<string, { key: string; label: string; full_key: string; count: number }> }>();
  for (const p of allProducts) {
    const { category, subgroup, subgroupKey } = getProductCategoryAndSubgroup(p);
    if (!category) continue;
    let catNode = catMap.get(category);
    if (!catNode) {
      catNode = { key: category, label: labelMap.get(category) || category, count: 0, subgroups: new Map() };
      catMap.set(category, catNode);
    }
    catNode.count += 1;
    if (subgroup) {
      let subNode = catNode.subgroups.get(subgroupKey);
      if (!subNode) {
        subNode = { key: subgroup, label: labelMap.get(subgroup) || subgroup, full_key: subgroupKey, count: 0 };
        catNode.subgroups.set(subgroupKey, subNode);
      }
      subNode.count += 1;
    }
  }

  const categoryTree = [...catMap.values()]
    .sort((a, b) => a.label.localeCompare(b.label, 'fa'))
    .map((node) => ({
      key: node.key,
      label: node.label,
      count: node.count,
      subgroups: [...node.subgroups.values()].sort((a, b) => a.label.localeCompare(b.label, 'fa')),
    }));

  return {
    sync_config: normalizeWooSyncConfig(connection.sync_config),
    total_products: totalProducts || allProducts.length,
    price_lists: priceLists.map((pl) => ({
      id: pl.id,
      name: trim(pl.name),
      item_count: Array.isArray(pl.items) ? pl.items.length : 0,
    })),
    categories: categoryTree.map((c) => c.key),
    category_tree: categoryTree,
    products: allProducts.slice(0, 500).map((p: any) => {
      const { category, subgroup, subgroupKey } = getProductCategoryAndSubgroup(p);
      return {
        id: p.id,
        name: trim(p.name),
        sku: trim(p.manual_code || p.system_code),
        category,
        category_label: labelMap.get(category) || category,
        subgroup,
        subgroup_label: labelMap.get(subgroup) || subgroup,
        subgroup_key: subgroupKey,
        main_unit: trim(p.main_unit),
        sell_price: Number(p.sell_price || 0),
      };
    }),
  };
};
const safeHistoryError = (error: unknown) => {
  const message = error instanceof Error ? error.message : '';
  // Deliberately whitelist known generic failures; never persist third-party/server text.
  if (/واحد پول/.test(message)) return 'currency_mismatch';
  if (/ایمیل/.test(message)) return 'required_email';
  if (/دوباره بررسی|محتوا .*تغییر کرده/.test(message)) return 'comparison_stale';
  if (/مرجع تعیین‌شده/.test(message)) return 'policy_blocked';
  if (/نشانی تصویر/.test(message)) return 'invalid_image';
  if (/در حال اجرا|در حال انجام/.test(message)) return 'operation_busy';
  if (/پیدا نشد/.test(message)) return 'record_not_found';
  if (/اتصال/.test(message)) return 'connection_error';
  return 'sync_failed';
};
const wooImportIssueMessages: Array<[RegExp, string]> = [
  [/recorded payments|Paid or missing/, 'فاکتور دارای دریافت یا پرداخت ثبت‌شده است یا در دسترس نیست.'],
  [/before WooCommerce order completion|changed before completion/, 'اطلاعات فاکتور یا اقلام سفارش پیش از تکمیل تغییر کرده و نیاز به بررسی دارد.'],
  [/sales return module/, 'برگشت سفارش را از ماژول برگشت از فروش بررسی کنید.'],
  [/Ambiguous product SKU/, 'کد کالا به بیش از یک محصول اشاره می‌کند.'],
  [/currency/, 'واحد پول سفارش و فاکتور قابل تطبیق نیستند.'],
];
const historyFields = (module: string, direction: string) => {
  const fields: Record<string, string[]> = {
    products: ['name','manual_code','product_type','sell_price','description','image_url','status','stock'],
    customers: ['full_name','first_name','last_name','email','mobile_1','address','city'],
    invoices: ['status','customer_id','line_items','shipping_amount'],
  };
  // Names only: no value or remote payload is recorded.
  return fields[module] || [];
};
const beginHistory = async (event: Record<string, unknown>) => {
  try {
    const { data, error } = await client.from('external_sync_history').insert(event).select('id').single();
    if (error) throw error;
    return data?.id || null;
  } catch (error) { console.warn('external sync history start failed'); return null; }
};
const finishHistory = async (id: string | null, fields: Record<string, unknown>) => {
  if (!id) return false;
  try {
    const { error } = await client.from('external_sync_history').update({ ...fields, finished_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
    return true;
  } catch (error) { console.warn('external sync history finish failed'); return false; }
};

const getConnection = async (orgId: string, id: string) => {
  const { data, error } = await client.from('external_connections').select('*')
    .eq('id', id).eq('org_id', orgId).eq('provider', 'woocommerce').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('اتصال فروشگاه پیدا نشد.');
  return data;
};

const wooGet = async (connection: any, path: string) => {
  const credentials = JSON.parse(await decrypt(connection.credentials_encrypted));
  const basic = btoa(`${credentials.consumerKey}:${credentials.consumerSecret}`);
  const response = await fetch(`${connection.base_url}/wp-json/wc/v3/${path}`, {
    headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'کلیدهای ووکامرس معتبر نیستند یا اجازهٔ خواندن سفارش ندارند.'
    : `پاسخ فروشگاه با وضعیت ${response.status} دریافت شد.`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('پاسخ سفارش‌های فروشگاه معتبر نیست.');
  return data;
};

type SyncModule = 'products' | 'customers' | 'invoices';
const syncModules: Record<SyncModule, { woo: string; local: string; fields: string }> = {
  products: { woo: 'products', local: 'products', fields: 'id,name,system_code,manual_code,product_type,updated_at' },
  customers: { woo: 'customers', local: 'customers', fields: 'id,full_name,email,mobile_1,system_code,updated_at' },
  invoices: { woo: 'orders', local: 'invoices', fields: 'id,name,system_code,sale_source,updated_at' },
};
const parseModule = (value: unknown): SyncModule => {
  if (value === 'products' || value === 'customers' || value === 'invoices') return value;
  throw new Error('نوع اطلاعات برای همگام‌سازی معتبر نیست.');
};
const syncPolicy = (value: unknown) => {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result: Record<SyncModule, string> = { products: 'manual', customers: 'manual', invoices: 'manual' };
  for (const module of Object.keys(result) as SyncModule[]) {
    const policy = trim(source[module]);
    if (!['manual', 'taze', 'woocommerce'].includes(policy)) throw new Error('مرجع همگام‌سازی معتبر نیست.');
    result[module] = policy;
  }
  return result;
};
const wooRequest = async (connection: any, method: 'GET' | 'POST' | 'PUT', path: string, payload?: unknown) => {
  const credentials = JSON.parse(await decrypt(connection.credentials_encrypted));
  const response = await fetch(`${connection.base_url}/wp-json/wc/v3/${path}`, {
    method, headers: { Authorization: `Basic ${btoa(`${credentials.consumerKey}:${credentials.consumerSecret}`)}`,
      Accept: 'application/json', ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined, redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`فروشگاه درخواست همگام‌سازی را نپذیرفت (وضعیت ${response.status}).`);
  return response.json();
};
const productContentService = createWooProductContentService(client, wooRequest, productImageAllowedOrigins);
const previewRecords = async (connection: any, module: SyncModule, scope: 'site' | 'system', page: number) => {
  const config = syncModules[module];
  const limit = 25;
  if (scope === 'site') {
    const rawRemote = await wooGet(connection, `${config.woo}?per_page=${limit}&page=${page}&orderby=modified&order=desc`);
    let remote: any[] = rawRemote;
    if (module === 'products') {
      const expanded: any[] = [];
      for (const item of rawRemote) {
        if (trim(item.type) === 'variable') {
          const parentId = trim(item.id);
          let variations: any[] = [];
          try {
            variations = await wooGet(connection, `products/${parentId}/variations?per_page=100`);
          } catch {
            variations = [];
          }
          if (variations.length) {
            for (const variation of variations) {
              const varId = trim(variation.id);
              expanded.push({
                ...variation,
                id: `${parentId}:${varId}`,
                name: formatWooVariationName(item.name, variation),
                type: 'variation',
                sku: trim(variation.sku) || trim(item.sku),
                date_modified_gmt: trim(variation.date_modified_gmt || item.date_modified_gmt),
              });
            }
            continue;
          }
        }
        expanded.push(item);
      }
      remote = expanded;
    }
    const externalIds = remote.map((item: any) => trim(item.id));
    const { data: links, error: linksError } = await client.from('external_record_links')
      .select('local_id,external_id').eq('org_id', connection.org_id).eq('connection_id', connection.id)
      .eq('module_key', module).in('external_id', externalIds.length ? externalIds : ['-1']);
    if (linksError) throw linksError;
    const localIds = (links || []).map((item: any) => item.local_id);
    const { data: local, error: localError } = await client.from(config.local).select(config.fields)
      .eq('org_id', connection.org_id).in('id', localIds.length ? localIds : ['00000000-0000-0000-0000-000000000000']);
    if (localError) throw localError;
    const linkByExternal = new Map<string, string>((links || []).map((item: any) => [String(item.external_id), String(item.local_id)]));
    const localById = new Map<string, any>((local || []).map((item: any) => [String(item.id), item]));
    const codes = remote.map((item: any) => trim(module === 'products' ? item.sku : item.email))
      .filter(Boolean).slice(0, limit);
    let candidates: any[] = [];
    if (codes.length && module === 'products') {
      const [byManual, bySystem] = await Promise.all([
        client.from('products').select('id,name,manual_code,system_code').eq('org_id', connection.org_id).in('manual_code', codes),
        client.from('products').select('id,name,manual_code,system_code').eq('org_id', connection.org_id).in('system_code', codes),
      ]);
      if (byManual.error || bySystem.error) throw byManual.error || bySystem.error;
      candidates = [...(byManual.data || []), ...(bySystem.data || [])];
    } else if (codes.length && module === 'customers') {
      const result = await client.from('customers').select('id,full_name,email').eq('org_id', connection.org_id).in('email', codes);
      if (result.error) throw result.error;
      candidates = result.data || [];
    }
    return remote.map((item: any) => {
      const externalId = trim(item.id);
      const linkedId = linkByExternal.get(externalId);
      const linked = linkedId ? localById.get(linkedId) : null;
      const code = trim(module === 'products' ? item.sku : item.email).toLowerCase();
      const matching = candidates.filter((candidate) => module === 'products'
        ? [candidate.manual_code, candidate.system_code].some((value) => trim(value).toLowerCase() === code)
        : trim(candidate.email).toLowerCase() === code);
      const candidate = !linked && code && matching.length === 1 ? matching[0] : null;
      return { key: `site:${externalId}`, externalId, localId: linked?.id || null,
        candidateId: candidate?.id || null, candidateName: candidate ? trim(candidate.name || candidate.full_name) : null,
        siteName: trim(item.name || item.number || [item.first_name, item.last_name].filter(Boolean).join(' ')) || `شماره ${externalId}`,
        systemName: linked ? trim(linked.name || linked.full_name || linked.system_code) : null,
        siteCode: trim(item.sku || item.number || item.email || ''),
        status: linked ? 'linked' : candidate ? 'candidate' : 'site_only', remoteType: trim(item.type || ''),
        siteUpdatedAt: trim(item.date_modified_gmt || ''), systemUpdatedAt: linked?.updated_at || null,
      };
    });
  }
  const from = (page - 1) * limit;
  const { data: local, error: localError } = await client.from(config.local).select(config.fields)
    .eq('org_id', connection.org_id).order('updated_at', { ascending: false }).range(from, from + limit - 1);
  if (localError) throw localError;
  const localIds = (local || []).map((item: any) => item.id);
  const { data: links, error: linksError } = await client.from('external_record_links')
    .select('local_id,external_id').eq('org_id', connection.org_id).eq('connection_id', connection.id)
    .eq('module_key', module).in('local_id', localIds.length ? localIds : ['00000000-0000-0000-0000-000000000000']);
  if (linksError) throw linksError;
  const linkByLocal = new Map<string, string>((links || []).map((item: any) => [String(item.local_id), String(item.external_id)]));
  const allLinkedIds = [...new Set([...linkByLocal.values()].map((id) => trim(id)))];
  const linkedSimpleIds = allLinkedIds.filter((id) => /^\d+$/.test(id));
  const linkedVariationIds = module === 'products' ? allLinkedIds.filter((id) => /^\d+:\d+$/.test(id)) : [];
  const linkedRemote = linkedSimpleIds.length
    ? await wooGet(connection, `${config.woo}?include=${linkedSimpleIds.join(',')}&per_page=100`)
    : [];
  const remoteById = new Map<string, any>(linkedRemote.map((item: any) => [trim(item.id), item]));
  if (linkedVariationIds.length) {
    const variationResults = await Promise.all(linkedVariationIds.map(async (extId) => {
      try {
        const variation = await wooRequest(connection, 'GET', buildWooProductEndpoint(extId));
        return [extId, { ...variation, id: extId, type: 'variation', name: formatWooVariationName(variation.name || `محصول ${extId}`, variation) }] as const;
      } catch {
        return [extId, null] as const;
      }
    }));
    for (const [extId, remoteVar] of variationResults) {
      if (remoteVar) remoteById.set(extId, remoteVar);
    }
  }
  const unlinked = (local || []).filter((item: any) => !linkByLocal.has(item.id));
  const matchesByCode = new Map<string, any[]>();
  if (module === 'products') {
    const codes = [...new Set(unlinked.map((item: any) => trim(item.manual_code || item.system_code)).filter(Boolean))];
    if (codes.length) {
      const possible = await wooGet(connection, `products?sku=${encodeURIComponent(codes.join(','))}&per_page=100`);
      for (const item of possible) {
        const code = trim(item.sku).toLowerCase();
        matchesByCode.set(code, [...(matchesByCode.get(code) || []), item]);
      }
    }
  } else if (module === 'customers') {
    const emails: string[] = [...new Set<string>(unlinked.map((item: any) => trim(item.email)).filter(Boolean))];
    for (let offset = 0; offset < emails.length; offset += 5) {
      const group: string[] = emails.slice(offset, offset + 5);
      const batches: any[][] = await Promise.all(group.map((email: string) =>
        wooGet(connection, `customers?email=${encodeURIComponent(email)}&per_page=10`)));
      batches.forEach((matches, index) => matchesByCode.set(group[index].toLowerCase(), matches
        .filter((item: any) => trim(item.email).toLowerCase() === group[index].toLowerCase())));
    }
  }
  return (local || []).map((item: any) => {
    const linkedId = trim(linkByLocal.get(item.id));
    const code = trim(item.manual_code || item.system_code || item.email).toLowerCase();
    const candidates = !linkedId ? matchesByCode.get(code) || [] : [];
    const candidate = candidates.length === 1 ? candidates[0] : null;
    const remote = linkedId ? remoteById.get(linkedId) : candidate;
    return { key: `system:${item.id}`, localId: item.id,
      externalId: linkedId || (candidate ? trim(candidate.id) : null),
      candidateId: candidate ? item.id : null,
      systemName: trim(item.name || item.full_name || item.system_code) || 'بدون عنوان',
      siteName: remote ? trim(remote.name || remote.number || [remote.first_name, remote.last_name].filter(Boolean).join(' ')) : null,
      siteCode: trim(item.manual_code || item.system_code || item.email || ''),
      status: linkedId ? remote ? 'linked' : 'missing_site' : candidate ? 'candidate' : module === 'invoices' ? 'unverified' : 'system_only',
      remoteType: trim(remote?.type || ''), systemUpdatedAt: item.updated_at || null,
    };
  });
};

const moneyFactor = async (connection: any) => {
  const { data: company, error } = await client.from('company_settings').select('currency_code')
    .eq('org_id', connection.org_id).maybeSingle();
  if (error) throw error;
  const settings = await wooGet(connection, 'settings/general');
  const wooCurrency = trim(settings.find((entry: any) => entry.id === 'woocommerce_currency')?.value).toUpperCase();
  const localCurrency = trim(company?.currency_code || 'IRT').toUpperCase();
  if (!['IRR', 'IRT'].includes(wooCurrency) || !['IRR', 'IRT'].includes(localCurrency)) {
    throw new Error('واحد پول فروشگاه و سازمان باید ریال یا تومان باشد.');
  }
  return wooCurrency === localCurrency ? 1 : wooCurrency === 'IRR' ? 0.1 : 10;
};
const persistLink = async (connection: any, module: SyncModule, localId: string, externalId: string) => {
  const { error } = await client.from('external_record_links').insert({
    org_id: connection.org_id, connection_id: connection.id, module_key: module,
    local_id: localId, external_id: externalId, synced_at: new Date().toISOString(),
  });
  if (error) {
    if (error.code !== '23505') throw error;
    const { data: existing, error: lookupError } = await client.from('external_record_links')
      .select('local_id,external_id').eq('connection_id', connection.id).eq('org_id', connection.org_id)
      .eq('module_key', module).eq('external_id', externalId).maybeSingle();
    if (lookupError || existing?.local_id !== localId) throw new Error('این رکورد قبلاً به رکورد دیگری متصل شده است.');
    const { error: touchError } = await client.from('external_record_links').update({ synced_at: new Date().toISOString() })
      .eq('connection_id', connection.id).eq('org_id', connection.org_id)
      .eq('module_key', module).eq('local_id', localId).eq('external_id', externalId);
    if (touchError) throw touchError;
  }
};
const linkMatchingRecord = async (connection: any, module: SyncModule, localId: string, externalId: string) => {
  const validExternal = module === 'products' ? isWooProductExternalId(externalId) : /^\d+$/.test(externalId);
  if (module === 'invoices' || !/^[0-9a-f-]{36}$/i.test(localId) || !validExternal) {
    throw new Error('رکوردهای انتخاب‌شده معتبر نیستند.');
  }
  const remotePath = module === 'products' ? buildWooProductEndpoint(externalId) : `${syncModules[module].woo}/${externalId}`;
  const remote = await wooRequest(connection, 'GET', remotePath);
  const { data: local, error } = await client.from(syncModules[module].local).select('*')
    .eq('org_id', connection.org_id).eq('id', localId).maybeSingle();
  if (error || !local) throw new Error('رکورد تازه سیستم پیدا نشد.');
  const same = module === 'products'
    ? Boolean(trim(remote.sku)) && [local.manual_code, local.system_code].some((code) => trim(code).toLowerCase() === trim(remote.sku).toLowerCase())
    : Boolean(trim(remote.email)) && trim(remote.email).toLowerCase() === trim(local.email).toLowerCase();
  if (!same) throw new Error('کد کالا یا ایمیل مشتری در دو طرف یکسان نیست.');
  await persistLink(connection, module, localId, externalId);
};
const exportInvoice = async (connection: any, localId: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(localId)) throw new Error('فاکتور مشخص نیست.');
  const { data: invoice, error } = await client.from('invoices')
    .select('id,name,status,system_code,customer_id,invoiceItems,total_invoice_amount,total_received_amount,shipping_amount,invoice_discount_amount')
    .eq('org_id', connection.org_id).eq('id', localId).maybeSingle();
  if (error || !invoice) throw new Error('فاکتور در این سازمان پیدا نشد.');
  const { data: existing, error: existingError } = await client.from('external_record_links')
    .select('external_id').eq('org_id', connection.org_id).eq('connection_id', connection.id)
    .eq('module_key', 'invoices').eq('local_id', localId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) throw new Error('این فاکتور قبلاً به سفارش فروشگاه متصل شده است.');
  if (!trim(invoice.system_code)) throw new Error('برای ارسال امن فاکتور، کد سیستمی آن باید ثبت شده باشد.');
  const recentOrders = await wooGet(connection, 'orders?per_page=50&orderby=date&order=desc');
  const matchingOrder = recentOrders.find((order: any) => Array.isArray(order.meta_data)
    && order.meta_data.some((entry: any) => entry.key === '_tazesystem_invoice_code'
      && trim(entry.value) === trim(invoice.system_code)));
  if (matchingOrder) {
    await persistLink(connection, 'invoices', localId, trim(matchingOrder.id));
    return { localId, externalId: trim(matchingOrder.id), warning: null, operation: 'linked' };
  }
  if (['canceled', 'settled', 'completed'].includes(trim(invoice.status)) || Number(invoice.total_received_amount || 0) > 0) {
    throw new Error('فاکتور لغوشده یا دارای دریافت مالی برای ایجاد سفارش تازه مناسب نیست.');
  }
  if (Number(invoice.invoice_discount_amount || 0) !== 0) {
    throw new Error('برای ارسال این فاکتور، تخفیف کلی باید ابتدا در فروشگاه نگاشت شود.');
  }
  const items = Array.isArray(invoice.invoiceItems) ? invoice.invoiceItems : [];
  if (!items.length) throw new Error('فاکتور قلمی برای ارسال ندارد.');
  const factor = await moneyFactor(connection);
  const productIds = [...new Set(items.map((item: any) => trim(item.product_id)).filter(Boolean))];
  if (!productIds.length) throw new Error('ابتدا کالاهای فاکتور را به فروشگاه متصل کنید.');
  const { data: productLinks, error: linksError } = await client.from('external_record_links')
    .select('local_id,external_id').eq('org_id', connection.org_id).eq('connection_id', connection.id)
    .eq('module_key', 'products').in('local_id', productIds);
  if (linksError) throw linksError;
  const productMap = new Map((productLinks || []).map((item: any) => [item.local_id, item.external_id]));
  let expected = Number(invoice.shipping_amount || 0);
  const lineItems = items.map((item: any) => {
    const productExternal = trim(productMap.get(trim(item.product_id)));
    const quantity = Number(item.quantity);
    const total = Number(item.total_price || 0);
    const productRef = buildWooOrderLineItemRef(productExternal);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('تعداد اقلام باید عدد صحیح مثبت باشد.');
    if (!Number.isFinite(total) || total < 0 || Number(item.vat || 0) !== 0) {
      throw new Error('فاکتور دارای مالیات یا مبلغ نامعتبر است؛ ارسال آن نیاز به نگاشت مالیاتی دارد.');
    }
    expected += total;
    return { ...productRef, quantity,
      subtotal: String(Math.round(total / factor * 100) / 100), total: String(Math.round(total / factor * 100) / 100) };
  });
  if (Math.abs(expected - Number(invoice.total_invoice_amount || 0)) > 1) {
    throw new Error('جمع اقلام و هزینهٔ ارسال با مبلغ فاکتور برابر نیست.');
  }
  let customer: any = null;
  let customerExternal = '';
  if (invoice.customer_id) {
    const [customerResult, customerLinkResult] = await Promise.all([
      client.from('customers').select('full_name,first_name,last_name,email,mobile_1,address,city,postal_code')
        .eq('org_id', connection.org_id).eq('id', invoice.customer_id).maybeSingle(),
      client.from('external_record_links').select('external_id').eq('org_id', connection.org_id)
        .eq('connection_id', connection.id).eq('module_key', 'customers').eq('local_id', invoice.customer_id).maybeSingle(),
    ]);
    if (customerResult.error || customerLinkResult.error) throw customerResult.error || customerLinkResult.error;
    customer = customerResult.data;
    customerExternal = trim(customerLinkResult.data?.external_id);
  }
  const payload = { status: 'pending', set_paid: false,
    ...(customerExternal ? { customer_id: Number(customerExternal) } : {}),
    billing: { first_name: trim(customer?.first_name || customer?.full_name), last_name: trim(customer?.last_name),
      email: trim(customer?.email), phone: trim(customer?.mobile_1), address_1: trim(customer?.address),
      city: trim(customer?.city), postcode: trim(customer?.postal_code) },
    line_items: lineItems,
    ...(Number(invoice.shipping_amount || 0) > 0 ? { shipping_lines: [{ method_title: 'ارسال', method_id: 'flat_rate',
      total: String(Math.round(Number(invoice.shipping_amount) / factor * 100) / 100) }] } : {}),
    meta_data: [{ key: '_tazesystem_invoice_code', value: trim(invoice.system_code) }],
  };
  const remote = await wooRequest(connection, 'POST', 'orders', payload);
  const externalId = trim(remote.id);
  if (!/^\d+$/.test(externalId)) throw new Error('سفارش ساخته شد ولی شناسهٔ معتبری از فروشگاه دریافت نشد.');
  await persistLink(connection, 'invoices', localId, externalId);
  const remoteTotal = Number(remote.total || 0) * factor;
  return { externalId, localId, warning: Math.abs(remoteTotal - Number(invoice.total_invoice_amount || 0)) > 1
    ? 'مبلغ سفارش ساخته‌شده با فاکتور برابر نیست؛ آن را در فروشگاه بررسی کنید.' : null, operation: 'created' };
};
const syncRecord = async (connection: any, module: SyncModule, direction: 'from_site' | 'to_site', localId: string, externalId: string) => {
  if (module === 'invoices') {
    if (direction !== 'to_site') throw new Error('دریافت فاکتور از مسیر سفارش‌های فروشگاه انجام می‌شود.');
    return exportInvoice(connection, localId);
  }
  if (direction === 'from_site') {
    const validExternal = module === 'products' ? isWooProductExternalId(externalId) : /^\d+$/.test(externalId);
    if (!validExternal) throw new Error('شناسهٔ رکورد فروشگاه معتبر نیست.');
    const parsedProduct = module === 'products' ? parseWooExternalProductId(externalId) : null;
    const remotePath = module === 'products' ? buildWooProductEndpoint(externalId) : `${syncModules[module].woo}/${externalId}`;
    const remote = await wooRequest(connection, 'GET', remotePath);
    let parentProduct: any = null;
    if (parsedProduct?.isVariation) {
      parentProduct = await wooRequest(connection, 'GET', `products/${parsedProduct.parentId}`);
    }
    const { data: link, error: linkError } = await client.from('external_record_links').select('local_id')
      .eq('connection_id', connection.id).eq('org_id', connection.org_id)
      .eq('module_key', module).eq('external_id', externalId).maybeSingle();
    if (linkError) throw linkError;
    let targetId = trim(link?.local_id);
    if (targetId && connection.sync_policy?.[module] === 'taze') {
      throw new Error('مرجع این بخش تازه سیستم است؛ ابتدا مرجع اتصال را تغییر دهید.');
    }
    if (targetId) {
      const { data: target, error } = await client.from(syncModules[module].local).select('id')
        .eq('org_id', connection.org_id).eq('id', targetId).maybeSingle();
      if (error || !target) throw new Error('رکورد مقصد در این سازمان پیدا نشد.');
    } else if (module === 'products' && trim(remote.sku)) {
      const [manual, system] = await Promise.all([
        client.from('products').select('id').eq('org_id', connection.org_id).eq('manual_code', trim(remote.sku)).limit(1),
        client.from('products').select('id').eq('org_id', connection.org_id).eq('system_code', trim(remote.sku)).limit(1),
      ]);
      if (manual.error || system.error) throw manual.error || system.error;
      if (manual.data?.length || system.data?.length) throw new Error('کالایی با همین کد وجود دارد؛ ابتدا آن را به فروشگاه متصل کنید.');
    } else if (module === 'customers' && trim(remote.email)) {
      const { data, error } = await client.from('customers').select('id')
        .eq('org_id', connection.org_id).ilike('email', trim(remote.email)).limit(1);
      if (error) throw error;
      if (data?.length) throw new Error('مشتری با همین ایمیل وجود دارد؛ ابتدا آن را به فروشگاه متصل کنید.');
    }
    const operation = targetId ? 'updated' : 'created';
    if (module === 'products') {
      const isVariation = Boolean(parsedProduct?.isVariation);
      if (!isVariation && remote.type !== 'simple') throw new Error('برای کالای متغیر، هر متغیر آن را جداگانه همگام‌سازی کنید.');
      const factor = await moneyFactor(connection);
      const productName = isVariation
        ? formatWooVariationName(parentProduct?.name, remote)
        : trim(remote.name);
      const imageUrl = isVariation
        ? trim(remote.image?.src || parentProduct?.images?.[0]?.src) || null
        : trim(remote.images?.[0]?.src) || null;
      const values = { org_id: connection.org_id, name: productName,
        manual_code: trim(remote.sku) || null, product_type: remote.virtual === true ? 'service' : 'goods',
        sell_price: Number(remote.price || remote.regular_price || 0) * factor,
        description: trim(remote.description || remote.short_description || parentProduct?.description) || null,
        image_url: imageUrl,
        status: remote.status === 'publish' ? 'active' : 'inactive',
      };
      if (targetId) {
        const { error } = await client.from('products').update(values).eq('id', targetId).eq('org_id', connection.org_id);
        if (error) throw error;
      } else {
        const { data, error } = await client.from('products').insert(values).select('id').single();
        if (error) throw error;
        targetId = data.id;
      }
    } else {
      const fullName = [trim(remote.first_name), trim(remote.last_name)].filter(Boolean).join(' ') || trim(remote.billing?.company) || 'مشتری فروشگاه';
      const values = { org_id: connection.org_id, full_name: fullName,
        first_name: trim(remote.first_name) || null, last_name: trim(remote.last_name) || null,
        email: trim(remote.email) || null, mobile_1: trim(remote.billing?.phone) || null,
        address: trim(remote.billing?.address_1) || null, city: trim(remote.billing?.city) || null,
      };
      if (targetId) {
        const { error } = await client.from('customers').update(values).eq('id', targetId).eq('org_id', connection.org_id);
        if (error) throw error;
      } else {
        const { data, error } = await client.from('customers').insert(values).select('id').single();
        if (error) throw error;
        targetId = data.id;
      }
    }
    await persistLink(connection, module, targetId, externalId);
    return { localId: targetId, externalId, operation };
  }
  if (!/^[0-9a-f-]{36}$/i.test(localId)) throw new Error('رکورد تازه سیستم مشخص نیست.');
  const { data: local, error: localError } = await client.from(syncModules[module].local).select('*')
    .eq('org_id', connection.org_id).eq('id', localId).maybeSingle();
  if (localError || !local) throw new Error('رکورد تازه سیستم پیدا نشد.');
  const { data: link, error: linkError } = await client.from('external_record_links').select('id,external_id')
    .eq('connection_id', connection.id).eq('org_id', connection.org_id)
    .eq('module_key', module).eq('local_id', localId).maybeSingle();
  if (linkError) throw linkError;
  const targetExternal = trim(link?.external_id);
  if (targetExternal && connection.sync_policy?.[module] === 'woocommerce') {
    throw new Error('مرجع این بخش فروشگاه است؛ ابتدا مرجع اتصال را تغییر دهید.');
  }
  let payload: Record<string, unknown>;
  const targetParsed = module === 'products' && targetExternal ? parseWooExternalProductId(targetExternal) : null;
  if (module === 'products') {
    const [factor, priceLists, siteContentRes] = await Promise.all([
      moneyFactor(connection),
      loadOrgPriceLists(connection.org_id),
      client.from('product_site_content')
        .select('title,short_description,description,slug,site_image_url')
        .eq('org_id', connection.org_id)
        .eq('product_id', localId)
        .maybeSingle(),
    ]);
    const syncCfg = normalizeWooSyncConfig(connection.sync_config);
    const { category, subgroup } = getProductCategoryAndSubgroup(local);
    const effPolicy = resolveEffectiveProductPolicy(syncCfg, String(local.id), category, subgroup);
    const convertedPrint = convertPrintConfigForCurrency(effPolicy, factor);
    const resolvedPricing = resolveProductPriceLists(local, priceLists, syncCfg, factor);
    const cms = siteContentRes.data;
    const priceStr = resolvedPricing.basePrice > 0 ? String(resolvedPricing.basePrice) : '';
    const trackStock = local.product_type !== 'service' && !effPolicy.allow_zero_stock;
    const stockFields = trackStock
      ? { manage_stock: true, stock_quantity: Math.max(0, Math.floor(Number(local.stock || 0))) }
      : { manage_stock: false, stock_status: 'instock' };
    const tazeMeta = [
      { key: '_tazesystem_product_id', value: String(local.id) },
      { key: '_tazesystem_main_unit', value: trim(local.main_unit) },
      { key: '_tazesystem_sub_unit', value: trim(local.sub_unit) },
      { key: '_tazesystem_delivery_time', value: trim(local.delivery_time) },
      { key: '_tazesystem_category', value: category },
      { key: '_tazesystem_subgroup', value: subgroup },
      { key: '_tazesystem_pricing_rule', value: JSON.stringify(resolvedPricing.rule) },
      { key: '_tazesystem_price_options', value: JSON.stringify(resolvedPricing.options) },
      { key: '_tazesystem_bnpl_enabled', value: effPolicy.bnpl_enabled ? 'yes' : 'no' },
      { key: '_tazesystem_allow_zero_stock', value: effPolicy.allow_zero_stock ? 'yes' : 'no' },
      { key: '_tazesystem_pay_after_approval', value: effPolicy.pay_after_approval ? 'yes' : 'no' },
      { key: '_ts_print_enabled', value: effPolicy.print_enabled ? 'yes' : 'no' },
      { key: '_ts_print_mode', value: effPolicy.print_mode },
      { key: '_ts_print_enable_preflight', value: effPolicy.preflight_enabled ? 'yes' : 'no' },
      { key: '_ts_print_rolls_cm', value: effPolicy.roll_widths_cm.join(', ') },
      { key: '_ts_print_min_area', value: String(effPolicy.min_area_sqm) },
      { key: '_ts_print_addon_groups', value: JSON.stringify(convertedPrint.print_addon_groups) },
      { key: '_tazesystem_delivery_tiers', value: JSON.stringify(convertedPrint.delivery_tiers) },
    ];
    const effectiveStatus = local.status === 'active' && effPolicy.site_visible ? 'publish' : (targetParsed?.isVariation ? 'private' : 'draft');
    if (targetParsed?.isVariation) {
      payload = {
        sku: trim(local.manual_code || local.system_code),
        virtual: local.product_type === 'service',
        regular_price: priceStr,
        description: trim(local.description),
        status: effectiveStatus,
        meta_data: tazeMeta,
        ...stockFields,
        ...(trim(cms?.site_image_url || local.image_url) ? { image: { src: trim(cms?.site_image_url || local.image_url) } } : {}),
      };
    } else {
      const imageUrl = trim(cms?.site_image_url || local.image_url);
      payload = {
        name: trim(cms?.title || local.name),
        sku: trim(local.manual_code || local.system_code),
        type: 'simple',
        virtual: local.product_type === 'service',
        regular_price: priceStr,
        short_description: trim(cms?.short_description),
        description: trim(cms?.description || local.description),
        ...(trim(cms?.slug) ? { slug: trim(cms?.slug) } : {}),
        status: effectiveStatus,
        meta_data: tazeMeta,
        ...stockFields,
        ...(imageUrl ? { images: [{ src: imageUrl }] } : {}),
      };
    }
  } else {
    if (!trim(local.email)) throw new Error('برای ارسال مشتری به ووکامرس، ایمیل او لازم است.');
    payload = { email: trim(local.email), first_name: trim(local.first_name) || trim(local.full_name),
      last_name: trim(local.last_name), billing: { phone: trim(local.mobile_1),
        address_1: trim(local.address), city: trim(local.city) } };
  }
  const send = async () => {
    const endpoint = module === 'products' && targetExternal
      ? buildWooProductEndpoint(targetExternal)
      : `${syncModules[module].woo}${targetExternal ? `/${targetExternal}` : ''}`;
    const remote = await wooRequest(connection, targetExternal ? 'PUT' : 'POST', endpoint, payload);
    const nextExternal = targetParsed?.isVariation ? targetExternal : trim(remote.id);
    const validNext = module === 'products' ? isWooProductExternalId(nextExternal) : /^\d+$/.test(nextExternal);
    if (!validNext) throw new Error('پاسخ فروشگاه شناسهٔ معتبر ندارد.');
    await persistLink(connection, module, localId, nextExternal);
    return { localId, externalId: nextExternal, operation: targetExternal ? 'updated' : 'created' };
  };
  if (module === 'products' && link?.id && targetExternal) {
    return withWooProductLease(client, connection.org_id, link.id, async (_operation, baseline) => {
      const { data: draft, error } = await client.from('product_site_content').select('id')
        .eq('org_id', connection.org_id).eq('product_id', localId).maybeSingle();
      if (error) throw error;
      if (baseline || draft) {
        delete payload.name;
        delete payload.description;
        delete payload.images;
      }
      return send();
    });
  }
  return send();
};

const storeOrder = async (connection: any, order: any) => {
  const externalId = trim(order?.id);
  if (!/^\d+$/.test(externalId)) throw new Error('شناسهٔ سفارش ووکامرس معتبر نیست.');
  const modified = trim(order.date_modified_gmt || order.date_created_gmt);
  const sourceUpdatedAt = modified ? `${modified.replace(/Z$/, '')}Z` : null;
  const { error } = await client.rpc('store_external_order', {
    p_connection_id: connection.id,
    p_external_id: externalId,
    p_external_status: trim(order.status),
    p_source_updated_at: sourceUpdatedAt,
    p_payload: order,
  });
  if (error) throw error;
  const { data: importResult, error: importError } = await client.rpc('import_woocommerce_order_with_outcome', {
    p_connection_id: connection.id, p_external_id: externalId,
  });
  if (importError) {
    const inbox = client.from('external_order_inbox').update({ processing_status: 'error' })
      .eq('connection_id', connection.id).eq('org_id', connection.org_id).eq('external_id', externalId)
      .neq('processing_status', 'processed');
    await (sourceUpdatedAt ? inbox.eq('source_updated_at', sourceUpdatedAt) : inbox.is('source_updated_at', null));
    const detail = wooImportIssueMessages.find(([pattern]) => pattern.test(importError.message))?.[1]
      || 'جزئیات سفارش و اتصال کالاها را بررسی کنید.';
    throw new Error(`ارتباط سفارش ${externalId} با فاکتور کامل نشد. ${detail}`);
  }
  const result = Array.isArray(importResult) ? importResult[0] : importResult;
  return { outcome: trim(result?.outcome) || 'unknown', invoiceId: trim(result?.invoice_id) || null };
};

const verifyWooSignature = async (body: string, secret: string, received: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  let actual: Uint8Array;
  try { actual = decode(received); } catch { return false; }
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < actual.length; i += 1) difference |= actual[i] ^ expected[i];
  return difference === 0;
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  try {
    const url = new URL(req.url);
    const webhookKey = trim(url.searchParams.get('webhook'));
    if (webhookKey) {
      const length = Number(req.headers.get('content-length') || 0);
      if (length > 1024 * 1024) return reply(413, { error: 'payload_too_large' });
      const raw = await req.text();
      if (raw.length > 1024 * 1024) return reply(413, { error: 'payload_too_large' });
      const { data: connection, error } = await client.from('external_connections').select('*')
        .eq('webhook_key', webhookKey).eq('provider', 'woocommerce').eq('is_active', true).maybeSingle();
      if (error || !connection) return reply(404, { error: 'connection_not_found' });
      const { data: webhookAllowed } = await client.rpc('org_has_plan_feature', {
        p_org_id: connection.org_id, p_feature_key: 'wordpress_connection', p_default_enabled: false,
      });
      if (webhookAllowed !== true) return reply(403, { error: 'plan_feature_disabled' });
      const { data: webhookSettings } = await client.from('saas_org_settings').select('is_readonly')
        .eq('org_id', connection.org_id).maybeSingle();
      if (webhookSettings?.is_readonly === true) return reply(403, { error: 'org_readonly' });
      const signature = trim(req.headers.get('x-wc-webhook-signature'));
      const topic = trim(req.headers.get('x-wc-webhook-topic'));
      // WooCommerce sends an unsigned form-encoded ping (`webhook_id=<id>`) when saving a webhook.
      if (!signature && !topic && /^webhook_id=\d+$/.test(raw.trim())) {
        return reply(200, { ok: true, ping: true });
      }
      if (!await verifyWooSignature(raw, await decrypt(connection.webhook_secret_encrypted), signature)) {
        return reply(401, { error: 'invalid_signature' });
      }
      if (!['order.created', 'order.updated'].includes(topic)) return reply(200, { ok: true, ignored: true });
      await storeOrder(connection, JSON.parse(raw));
      return reply(200, { ok: true });
    }

    const pluginKey = trim(url.searchParams.get('plugin'));
    if (pluginKey) {
      const length = Number(req.headers.get('content-length') || 0);
      if (length > 1024 * 1024) return reply(413, { error: 'payload_too_large' });
      const raw = await req.text();
      if (raw.length > 1024 * 1024) return reply(413, { error: 'payload_too_large' });
      const timestamp = Number(trim(req.headers.get('x-tazesystem-timestamp')));
      if (!Number.isFinite(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) {
        return reply(401, { error: 'expired_timestamp' });
      }
      const { data: connection, error } = await client.from('external_connections').select('*')
        .eq('webhook_key', pluginKey).eq('provider', 'woocommerce').eq('is_active', true).maybeSingle();
      if (error || !connection) return reply(404, { error: 'connection_not_found' });
      const { data: pluginAllowed } = await client.rpc('org_has_plan_feature', {
        p_org_id: connection.org_id, p_feature_key: 'wordpress_connection', p_default_enabled: false,
      });
      if (pluginAllowed !== true) return reply(403, { error: 'plan_feature_disabled' });
      const signature = trim(req.headers.get('x-tazesystem-signature'));
      const secret = await decrypt(connection.webhook_secret_encrypted);
      if (!await verifyWooSignature(`${timestamp}.${raw}`, secret, signature)) {
        return reply(401, { error: 'invalid_signature' });
      }
      const pluginBody = raw ? JSON.parse(raw) : {};
      const pluginAction = trim(pluginBody?.action);
      if (pluginAction === 'plugin_bootstrap') {
        const meta = await loadOrgCatalogMeta(connection);
        const { data: company } = await client.from('company_settings')
          .select('currency_code').eq('org_id', connection.org_id).maybeSingle();
        return reply(200, {
          ok: true,
          connection: safeConnection(connection),
          currency_code: trim(company?.currency_code || 'IRT').toUpperCase(),
          ...meta,
        });
      }
      if (pluginAction === 'plugin_save_sync_config') {
        const { data: orgSettings } = await client.from('saas_org_settings').select('is_readonly')
          .eq('org_id', connection.org_id).maybeSingle();
        if (orgSettings?.is_readonly === true) return reply(403, { error: 'org_readonly' });
        const nextConfig = normalizeWooSyncConfig(pluginBody?.sync_config);
        const { data: updated, error: updateError } = await client.from('external_connections')
          .update({ sync_config: nextConfig, updated_at: new Date().toISOString() })
          .eq('id', connection.id).eq('org_id', connection.org_id).select('*').single();
        if (updateError) throw updateError;
        return reply(200, { ok: true, sync_config: normalizeWooSyncConfig(updated.sync_config) });
      }
      if (pluginAction === 'plugin_pull_products') {
        const page = Math.max(1, Math.min(500, Math.floor(Number(pluginBody?.page) || 1)));
        const limit = Math.max(1, Math.min(50, Math.floor(Number(pluginBody?.limit) || 25)));
        const from = (page - 1) * limit;
        const [companyRes, priceLists, labelMap, productsRes] = await Promise.all([
          client.from('company_settings').select('currency_code').eq('org_id', connection.org_id).maybeSingle(),
          loadOrgPriceLists(connection.org_id),
          loadOrgCategoryLabels(connection.org_id),
          client.from('products')
            .select('id,name,system_code,manual_code,status,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,sub_unit,sell_price,stock,image_url,description,delivery_time,updated_at', { count: 'exact' })
            .eq('org_id', connection.org_id)
            .eq('status', 'active')
            .order('updated_at', { ascending: false })
            .range(from, from + limit - 1),
        ]);
        if (productsRes.error) throw productsRes.error;
        const localCurrency = trim(companyRes.data?.currency_code || 'IRT').toUpperCase();
        const storeCurrency = trim(pluginBody?.store_currency || localCurrency).toUpperCase();
        const factor =
          storeCurrency === localCurrency
            ? 1
            : (['IRR', 'IRT'].includes(storeCurrency) && ['IRR', 'IRT'].includes(localCurrency)
                ? (storeCurrency === 'IRR' ? 0.1 : 10)
                : 1);
        const products = productsRes.data || [];
        const productIds = products.map((p: any) => p.id);
        const [cmsRes, linksRes] = await Promise.all([
          productIds.length
            ? client.from('product_site_content')
                .select('product_id,title,short_description,description,slug,seo_title,seo_description,focus_keyword,site_image_url,site_image_alt')
                .eq('org_id', connection.org_id).in('product_id', productIds)
            : Promise.resolve({ data: [], error: null }),
          productIds.length
            ? client.from('external_record_links')
                .select('local_id,external_id')
                .eq('org_id', connection.org_id).eq('connection_id', connection.id)
                .eq('module_key', 'products').in('local_id', productIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (cmsRes.error || linksRes.error) throw cmsRes.error || linksRes.error;
        const cmsById = new Map<string, any>((cmsRes.data || []).map((row: any) => [String(row.product_id), row]));
        const linkById = new Map<string, string>((linksRes.data || []).map((row: any) => [String(row.local_id), String(row.external_id)]));
        const syncCfg = normalizeWooSyncConfig(connection.sync_config);
        const enriched = products.map((product: any) => {
          const pricing = resolveProductPriceLists(product, priceLists, syncCfg, factor);
          const cms = cmsById.get(String(product.id)) || null;
          const { category, subgroup, subgroupKey } = getProductCategoryAndSubgroup(product);
          const rawPolicy = resolveEffectiveProductPolicy(syncCfg, String(product.id), category, subgroup);
          const convertedPrint = convertPrintConfigForCurrency(rawPolicy, factor);
          const effPolicy = {
            ...rawPolicy,
            print_addon_groups: convertedPrint.print_addon_groups,
            delivery_tiers: convertedPrint.delivery_tiers,
          };
          return {
            id: product.id,
            external_id: linkById.get(String(product.id)) || null,
            name: trim(cms?.title || product.name),
            sku: trim(product.manual_code || product.system_code),
            product_type: trim(product.product_type),
            category,
            category_label: labelMap.get(category) || category,
            subgroup,
            subgroup_label: labelMap.get(subgroup) || subgroup,
            subgroup_key: subgroupKey,
            site_visible: effPolicy.site_visible,
            effective_policy: effPolicy,
            main_unit: trim(product.main_unit),
            sub_unit: trim(product.sub_unit),
            delivery_time: trim(product.delivery_time),
            stock: Number(product.stock || 0),
            sell_price: Number(product.sell_price || 0),
            base_price: pricing.basePrice,
            pricing_rule: pricing.rule,
            price_options: pricing.options,
            image_url: trim(cms?.site_image_url || product.image_url),
            image_alt: trim(cms?.site_image_alt || product.name),
            short_description: trim(cms?.short_description),
            description: trim(cms?.description || product.description),
            slug: trim(cms?.slug),
            seo_title: trim(cms?.seo_title),
            seo_description: trim(cms?.seo_description),
            focus_keyword: trim(cms?.focus_keyword),
          };
        });
        return reply(200, { ok: true, page, limit, total: productsRes.count || 0, products: enriched });
      }
      if (pluginAction === 'plugin_link_products') {
        const { data: orgSettings } = await client.from('saas_org_settings').select('is_readonly')
          .eq('org_id', connection.org_id).maybeSingle();
        if (orgSettings?.is_readonly === true) return reply(403, { error: 'org_readonly' });
        const pairs = Array.isArray(pluginBody?.links) ? pluginBody.links.slice(0, 100) : [];
        let linked = 0;
        for (const pair of pairs) {
          const localId = trim(pair?.local_id);
          const externalId = trim(pair?.external_id);
          if (!/^[0-9a-f-]{36}$/i.test(localId) || !isWooProductExternalId(externalId)) continue;
          try {
            await persistLink(connection, 'products', localId, externalId);
            linked += 1;
          } catch {
            // Skip conflicting link without aborting batch
          }
        }
        return reply(200, { ok: true, linked });
      }
      if (pluginAction === 'plugin_submit_inquiry') {
        const { data: orgSettings } = await client.from('saas_org_settings').select('is_readonly')
          .eq('org_id', connection.org_id).maybeSingle();
        if (orgSettings?.is_readonly === true) return reply(403, { error: 'org_readonly' });
        const customerName = trim(pluginBody?.customer_name).slice(0, 120) || 'مشتری استعلام سایت';
        const customerPhone = trim(pluginBody?.customer_phone).slice(0, 40);
        const customerEmail = trim(pluginBody?.customer_email).slice(0, 120);
        const subject = trim(pluginBody?.subject).slice(0, 180) || 'استعلام قیمت از فروشگاه';
        const details = trim(pluginBody?.details).slice(0, 2000);
        let customerId: string | null = null;
        if (customerPhone) {
          const { data: byPhone } = await client.from('customers').select('id')
            .eq('org_id', connection.org_id).eq('mobile_1', customerPhone).limit(1).maybeSingle();
          customerId = byPhone?.id || null;
        }
        if (!customerId && customerEmail) {
          const { data: byEmail } = await client.from('customers').select('id')
            .eq('org_id', connection.org_id).ilike('email', customerEmail).limit(1).maybeSingle();
          customerId = byEmail?.id || null;
        }
        if (!customerId) {
          const { data: createdCustomer, error: custError } = await client.from('customers').insert({
            org_id: connection.org_id,
            full_name: customerName,
            mobile_1: customerPhone || null,
            email: customerEmail || null,
          }).select('id').single();
          if (custError) throw custError;
          customerId = createdCustomer.id;
        }
        const productId = trim(pluginBody?.tazesystem_product_id);
        const itemRow: Record<string, unknown> = {
          quantity: Math.max(1, Number(pluginBody?.quantity || 1)),
          unit_price: 0,
          total_price: 0,
          vat: 0,
          description: [subject, details].filter(Boolean).join(' | ').slice(0, 1500),
        };
        if (/^[0-9a-f-]{36}$/i.test(productId)) {
          itemRow.product_id = productId;
        }
        const { data: invoice, error: invError } = await client.from('invoices').insert({
          org_id: connection.org_id,
          name: `استعلام قیمت سایت: ${subject}`,
          invoice_date: new Date().toISOString().slice(0, 10),
          status: 'created',
          customer_id: customerId,
          sale_source: 'woocommerce',
          invoiceItems: [itemRow],
          subtotal_before_tax: 0,
          shipping_amount: 0,
          invoice_discount_amount: 0,
          total_invoice_amount: 0,
          total_received_amount: 0,
          remaining_balance: 0,
        }).select('id,system_code').single();
        if (invError) throw invError;
        return reply(200, { ok: true, invoice_id: invoice.id, reference_code: trim(invoice.system_code) || invoice.id });
      }
      if (pluginAction === 'plugin_send_otp') {
        const syncCfg = normalizeWooSyncConfig(connection.sync_config);
        if (!syncCfg.mobile_otp.enabled) {
          return reply(403, { error: 'otp_disabled', message: 'ورود با پیامک در تنظیمات فروشگاه فعال نشده است.' });
        }
        const phone = iranMobileLocal(pluginBody?.phone);
        if (!phone) {
          return reply(400, { error: 'invalid_phone', message: 'شماره موبایل واردشده معتبر نیست.' });
        }
        const rnd = new Uint32Array(1);
        crypto.getRandomValues(rnd);
        const code = String(10000 + (rnd[0] % 90000));
        const exp = Date.now() + 180_000;
        const challengeData = `${connection.org_id}:${phone}:${code}:${exp}`;
        const sigKey = await crypto.subtle.importKey(
          'raw',
          new TextEncoder().encode(serviceKey),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign'],
        );
        const sigBuf = await crypto.subtle.sign('HMAC', sigKey, new TextEncoder().encode(challengeData));
        const sigHex = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');
        const challengeToken = `${exp}.${sigHex}`;

        const smsRes = await fetch(`${supabaseUrl}/functions/v1/send-sms`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'x-kalam-internal': 'external-connectors',
          },
          body: JSON.stringify({
            action: 'send',
            org_id: connection.org_id,
            to: [phone],
            text: `کد تایید ورود به فروشگاه: ${code}\nاعتبار: ۳ دقیقه`,
          }),
        });
        const smsJson = await smsRes.json().catch(() => ({}));
        if (!smsRes.ok || smsJson?.error) {
          return reply(502, {
            error: 'sms_send_failed',
            message: trim(smsJson?.message || smsJson?.error) || 'ارسال پیامک کد تایید انجام نشد. تنظیمات پیامک سازمان را بررسی کنید.',
          });
        }
        return reply(200, { ok: true, challenge_token: challengeToken, expires_in: 180 });
      }
      if (pluginAction === 'plugin_verify_otp') {
        const syncCfg = normalizeWooSyncConfig(connection.sync_config);
        if (!syncCfg.mobile_otp.enabled) {
          return reply(403, { error: 'otp_disabled', message: 'ورود با پیامک در تنظیمات فروشگاه فعال نشده است.' });
        }
        const phone = iranMobileLocal(pluginBody?.phone);
        const e164 = iranMobileE164(pluginBody?.phone);
        const code = trim(pluginBody?.code).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
        const token = trim(pluginBody?.challenge_token);
        if (!phone || !/^\d{5,6}$/.test(code) || !token.includes('.')) {
          return reply(400, { error: 'invalid_otp', message: 'کد تایید یا شماره موبایل معتبر نیست.' });
        }
        const [expStr, givenSig] = token.split('.', 2);
        const exp = Number(expStr);
        if (!Number.isFinite(exp) || Date.now() > exp) {
          return reply(400, { error: 'otp_expired', message: 'مهلت کد تایید تمام شده است. لطفاً کد جدید درخواست کنید.' });
        }
        const challengeData = `${connection.org_id}:${phone}:${code}:${exp}`;
        const sigKey = await crypto.subtle.importKey(
          'raw',
          new TextEncoder().encode(serviceKey),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign'],
        );
        const sigBuf = await crypto.subtle.sign('HMAC', sigKey, new TextEncoder().encode(challengeData));
        const expectedSig = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');
        let diff = expectedSig.length ^ givenSig.length;
        for (let i = 0; i < Math.min(expectedSig.length, givenSig.length); i++) {
          diff |= expectedSig.charCodeAt(i) ^ givenSig.charCodeAt(i);
        }
        if (diff !== 0) {
          return reply(401, { error: 'wrong_otp', message: 'کد تایید واردشده صحیح نیست.' });
        }

        const phoneVariants = [...new Set([phone, e164, e164 ? e164.slice(1) : ''].filter(Boolean))];
        const orFilter = phoneVariants.map((p) => `mobile_1.eq.${p}`).join(',');
        const { data: foundCustomer } = await client.from('customers')
          .select('id,full_name,business_name,mobile_1,customer_group')
          .eq('org_id', connection.org_id)
          .or(orFilter)
          .limit(1)
          .maybeSingle();

        let customer = foundCustomer;
        if (!customer) {
          const { data: orgSettings } = await client.from('saas_org_settings').select('is_readonly')
            .eq('org_id', connection.org_id).maybeSingle();
          if (orgSettings?.is_readonly !== true) {
            const { data: created } = await client.from('customers').insert({
              org_id: connection.org_id,
              full_name: 'مشتری فروشگاه',
              mobile_1: phone,
              lead_source: 'woocommerce',
              status: 'active',
            }).select('id,full_name,business_name,mobile_1,customer_group').maybeSingle();
            if (created) customer = created;
          }
        }
        return reply(200, {
          ok: true,
          customer_id: customer?.id || null,
          full_name: trim(customer?.full_name || customer?.business_name) || '',
          mobile: phone,
          customer_group: trim(customer?.customer_group) || '',
          customer_portal_url: syncCfg.mobile_otp.customer_portal_url || '',
        });
      }
      if (pluginAction === 'plugin_ai_chat') {
        const syncCfg = normalizeWooSyncConfig(connection.sync_config);
        if (!syncCfg.ai_widget.enabled) {
          return reply(403, { error: 'ai_widget_disabled', message: 'گفتگو با دستیار هوشمند در تنظیمات فروشگاه فعال نشده است.' });
        }
        const userMessage = trim(pluginBody?.message).slice(0, 2000);
        if (!userMessage) {
          return reply(400, { error: 'empty_message', message: 'پیام خالی است.' });
        }
        const agentKey = syncCfg.ai_widget.agent_key || 'customer_response';
        const planContext = await loadOrgPlanAccess(supabaseUrl, serviceKey, connection.org_id);
        const agentDef = getAgentDefinition(agentKey);
        if (!agentDef || !isAgentPlanAllowed(planContext, agentDef)) {
          return reply(403, { error: 'agent_plan_disabled', message: 'ایجنت هوش مصنوعی در پلن فعلی سازمان فعال نیست.' });
        }

        const routing = await loadAiRoutingProvider(supabaseUrl, serviceKey);
        const [
          agentConfigs,
          settingsRows,
          catalogRows,
          preferences,
          defaults,
          agentPreferences,
          companyRes,
          priceLists,
          labelMap,
        ] = await Promise.all([
          sharedRestSelect(supabaseUrl, serviceKey, 'org_ai_agent_configs', {
            org_id: `eq.${connection.org_id}`,
            agent_key: 'in.(customer_response,sales_leads)',
            select: 'agent_key,is_enabled,tone_style,model_override,fast_model_override,policy_json',
            limit: '2',
          }),
          sharedRestSelect(supabaseUrl, serviceKey, 'org_ai_settings', {
            org_id: `eq.${connection.org_id}`,
            select: 'selected_models,feature_flags',
            limit: '1',
          }),
          sharedRestSelect(supabaseUrl, serviceKey, 'ai_model_catalog', {
            ...getAiRoutingCatalogFilter(routing),
            is_active: 'eq.true',
            select: 'id,provider,capability_tags,is_active,is_coming_soon,metadata',
            limit: '500',
          }),
          loadOrgAiProviderPreferences(supabaseUrl, serviceKey, connection.org_id, routing, 'settings'),
          routing === 'legacy' ? Promise.resolve(null) : loadAiRoutingDefaults(supabaseUrl, serviceKey, routing),
          loadOrgAiProviderPreferences(supabaseUrl, serviceKey, connection.org_id, routing, `agent:${agentKey}`),
          client.from('company_settings').select('currency_code,company_name').eq('org_id', connection.org_id).maybeSingle(),
          loadOrgPriceLists(connection.org_id),
          loadOrgCategoryLabels(connection.org_id),
        ]);

        const primaryConfig = agentConfigs.find((r: any) => r.agent_key === agentKey) || { agent_key: agentKey };
        if (primaryConfig?.is_enabled === false) {
          return reply(403, { error: 'agent_disabled', message: 'این ایجنت در تنظیمات سازمان غیرفعال است.' });
        }
        const customerConfig = agentConfigs.find((r: any) => r.agent_key === 'customer_response') || primaryConfig;
        const salesConfig = agentConfigs.find((r: any) => r.agent_key === 'sales_leads') || null;

        const settings = applyOrgAiProviderPreferences(settingsRows[0] || {}, preferences, routing);
        const allowedCatalog = (catalogRows || []).filter((model: any) =>
          model?.is_active !== false && model?.is_coming_soon !== true && model?.id && isModelInAiRouting(model.id, routing)
        );
        const mergedAgentConfig = applyAiAgentProviderPreferences(primaryConfig, agentPreferences, routing);
        const resolvedSlot = tryResolveModelSlot({
          slot: agentKey === 'customer_response' ? 'customer_reply_suggestion' : '__primary_model',
          catalogRows: allowedCatalog,
          orgAiSettings: settings,
          saasDefaultModels: defaults?.models,
          agentConfig: mergedAgentConfig,
        });
        if (!resolvedSlot?.catalogRow?.id) {
          return reply(503, { error: 'ai_model_unavailable', message: 'مدل هوش مصنوعی فعالی برای این سازمان تنظیم نشده است.' });
        }
        const model = String(resolvedSlot.catalogRow.id).trim();
        const providerConn = await resolveAiModelConnection(model, supabaseUrl, serviceKey);
        if (!providerConn?.apiKey) {
          return reply(503, { error: 'ai_key_unavailable', message: 'کلید اتصال سرویس هوش مصنوعی در دسترس نیست.' });
        }

        const localCurrency = trim(companyRes.data?.currency_code || 'IRT').toUpperCase();
        const storeCurrency = trim(pluginBody?.store_currency || 'IRT').toUpperCase();
        const factor = storeCurrency === localCurrency
          ? 1
          : (['IRR', 'IRT'].includes(storeCurrency) && ['IRR', 'IRT'].includes(localCurrency)
              ? (storeCurrency === 'IRR' ? 0.1 : 10)
              : 1);

        const pageCtx = pluginBody?.page_context && typeof pluginBody.page_context === 'object' ? pluginBody.page_context : {};
        const focusText = trim(pageCtx.product_name || pageCtx.category_name || userMessage).slice(0, 120);
        const { data: catalogProducts } = await client.from('products')
          .select('id,name,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,sell_price,stock,delivery_time')
          .eq('org_id', connection.org_id)
          .eq('status', 'active')
          .order('updated_at', { ascending: false })
          .limit(60);

        const prodIds = (catalogProducts || []).map((p: any) => p.id);
        const { data: extLinks } = prodIds.length
          ? await client.from('external_record_links').select('local_id,external_id')
              .eq('org_id', connection.org_id).eq('connection_id', connection.id)
              .eq('module_key', 'products').in('local_id', prodIds)
          : { data: [] };
        const extMap = new Map<string, string>((extLinks || []).map((l: any) => [String(l.local_id), String(l.external_id)]));

        const searchTokens = focusText.split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
        const visibleProducts = (catalogProducts || [])
          .filter((p: any) => {
            const { category, subgroup } = getProductCategoryAndSubgroup(p);
            return isProductVisibleOnSite(syncCfg, category, subgroup, p.id);
          })
          .sort((a: any, b: any) => {
            const aMatch = searchTokens.some((t) => String(a.name || '').includes(t)) ? 1 : 0;
            const bMatch = searchTokens.some((t) => String(b.name || '').includes(t)) ? 1 : 0;
            return bMatch - aMatch;
          })
          .slice(0, 28)
          .map((p: any) => {
            const { category, subgroup } = getProductCategoryAndSubgroup(p);
            const effPol = resolveEffectiveProductPolicy(syncCfg, p.id, category, subgroup);
            const conv = convertPrintConfigForCurrency(effPol, factor);
            const pricing = resolveProductPriceLists(p, priceLists, syncCfg, factor);
            return {
              product_id: p.id,
              external_id: extMap.get(String(p.id)) || null,
              name: trim(p.name),
              category: labelMap.get(category) || category,
              subgroup: labelMap.get(subgroup) || subgroup,
              unit: trim(p.main_unit) || 'عدد',
              price_toman: pricing.basePrice,
              print_enabled: effPol.print_enabled,
              roll_widths_cm: effPol.print_enabled ? effPol.roll_widths_cm : [],
              addons: conv.print_addon_groups.slice(0, 3).map((g) => ({
                label: g.label,
                options: g.options.map((o) => `${o.label} (${o.price}${o.price_type === 'percent' ? '%' : ''})`),
              })),
              delivery_tiers: conv.delivery_tiers.map((t) => `${t.label}: ${t.delivery_time}`),
            };
          });

        const policyDocIds = (customerConfig?.policy_json as any)?.customer_reply_document_ids;
        const knowledgeChunks = await readExternalCustomerReplyKnowledge(
          connection.org_id,
          (tbl, q) => sharedRestSelect(supabaseUrl, serviceKey, tbl, q),
          policyDocIds,
          userMessage,
        ).catch(() => []);

        const customerPolicyText = buildCustomerResponsePolicyText(customerConfig?.policy_json || {}, 'website');
        const salesPolicyJson = salesConfig?.policy_json && typeof salesConfig.policy_json === 'object' ? salesConfig.policy_json : {};
        const salesNotes = syncCfg.ai_widget.include_sales_policy
          ? [
              trim((salesPolicyJson as any).custom_instructions),
              trim((salesPolicyJson as any).pricing_priority) ? `اولویت قیمت‌گذاری فروش: ${trim((salesPolicyJson as any).pricing_priority)}` : '',
              trim((salesPolicyJson as any).discount_and_payment_policy) ? `سیاست تخفیف و پرداخت: ${trim((salesPolicyJson as any).discount_and_payment_policy)}` : '',
            ].filter(Boolean).join('\n')
          : '';
        const toneNote = getAgentToneGuidanceFa(
          primaryConfig?.tone_style || 'friendly_warm',
          trim((primaryConfig?.policy_json as any)?.custom_tone_notes),
        );

        const orderInstruction = syncCfg.ai_widget.allow_order_creation
          ? `\nاگر مشتری محصول مشخص (از لیست کاتالوگ زیر که external_id دارد) همراه با تعداد و در صورت نیاز ابعاد (عرض و طول به سانتی‌متر) را به‌طور قطعی تایید کرد و خواست سفارش ثبت شود، در انتهای پاسخ یک بلوک JSON دقیقاً با این ساختار بگذار:\n\`\`\`json:ts_order\n{"product_id":"UUID","external_id":"WC_ID","product_name":"نام","width_cm":100,"length_cm":200,"quantity":1,"delivery_tier_label":"عادی","estimated_price":0,"summary":"خلاصه کوتاه سفارش"}\n\`\`\`\nهرگز قیمت یا شناسهٔ جعلی نساز؛ اگر قیمت محصول 0 است بنویس نیاز به استعلام قیمت دارد و بلوک سفارش نفرست مگر کاربر درخواست پیش‌سفارش بدهد.`
          : '';

        const systemPrompt = [
          `شما دستیار هوشمند فروش و پاسخگویی فروشگاه آنلاین «${trim(companyRes.data?.company_name) || 'فروشگاه'}» هستید.`,
          toneNote,
          customerPolicyText ? `دستورالعمل‌های پاسخگویی سایت:\n${customerPolicyText}` : '',
          salesNotes ? `راهنمای فروش:\n${salesNotes}` : '',
          knowledgeChunks.length ? `مستندات مرتبط سازمان:\n${knowledgeChunks.map((k: any) => k.text).join('\n---\n')}` : '',
          `زمینه صفحه فعلی سایت: ${JSON.stringify(pageCtx)}`,
          `کاتالوگ محصولات قابل فروش (واحد پول فروشگاه: ${storeCurrency}):\n${JSON.stringify(visibleProducts)}`,
          orderInstruction,
        ].filter(Boolean).join('\n\n');

        const historyRaw = Array.isArray(pluginBody?.history) ? pluginBody.history.slice(-8) : [];
        const chatMessages: Array<{ role: string; content: string }> = [
          { role: 'system', content: systemPrompt },
          ...historyRaw
            .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && trim(m?.content))
            .map((m: any) => ({ role: m.role, content: trim(m.content).slice(0, 1200) })),
          { role: 'user', content: userMessage },
        ];

        const isReasoningModel = isModelReasoning(model, resolvedSlot.catalogRow);
        const reqBody: Record<string, any> = {
          model,
          messages: chatMessages,
          ...(isReasoningModel ? { max_completion_tokens: 1400 } : { temperature: 0.35, max_tokens: 900 }),
        };
        const cacheKey = providerConn.provider === 'avalai'
          ? await buildAvalaiPromptCacheKey({
              orgId: connection.org_id,
              workload: 'woo_website_chat',
              modelId: model,
              modelCatalog: resolvedSlot.catalogRow,
              stableSystemPrefix: systemPrompt.slice(0, 1200),
            })
          : undefined;

        const aiRes = await requestRoutedBackgroundChat(
          providerConn.provider,
          providerConn.baseUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${providerConn.apiKey}`,
            },
            signal: AbortSignal.timeout(45_000),
            redirect: providerConn.provider === 'avalai' ? 'follow' : 'error',
          },
          reqBody,
          resolvedSlot.catalogRow,
          cacheKey,
        );
        const aiRaw = await aiRes.text();
        let aiParsed: any = {};
        try { aiParsed = aiRaw ? JSON.parse(aiRaw) : {}; } catch { aiParsed = {}; }
        if (!aiRes.ok) {
          return reply(502, {
            error: 'ai_provider_failed',
            message: trim(aiParsed?.error?.message || aiParsed?.message) || 'پاسخگوی هوش مصنوعی موقتاً در دسترس نیست.',
          });
        }
        let replyText = trim(aiParsed?.choices?.[0]?.message?.content);
        let suggestedOrder: Record<string, unknown> | null = null;
        const orderMatch = replyText.match(/```json:ts_order\s*([\s\S]*?)```/i);
        if (orderMatch) {
          try {
            const parsedOrder = JSON.parse(orderMatch[1].trim());
            if (parsedOrder && typeof parsedOrder === 'object' && trim(parsedOrder.product_name)) {
              suggestedOrder = parsedOrder;
            }
          } catch {
            // Ignore malformed suggested order JSON
          }
          replyText = replyText.replace(/```json:ts_order\s*[\s\S]*?```/gi, '').trim();
        }
        return reply(200, { ok: true, reply: replyText, suggested_order: suggestedOrder });
      }
      return reply(400, { error: 'unknown_plugin_action' });
    }

    const body = await req.json();
    const action = trim(body?.action);
    const orgId = trim(body?.orgId);
    if (!/^[0-9a-f-]{36}$/i.test(orgId)) return reply(400, { error: 'invalid_org' });
    const authContext = await requireUserOrg(req, orgId, !['list', 'list_orders', 'preview_sync', 'list_sync_history', 'product_content_overview', 'get_catalog_sync_meta', 'get_product_woo_settings'].includes(action));

    if (action === 'product_content_overview' || action === 'sync_product_content') {
      const userClient = createClient(supabaseUrl, trim(Deno.env.get('SUPABASE_ANON_KEY')) || serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
      });
      const permission = action === 'product_content_overview' ? 'view' : 'edit';
      const [membership, fieldAccess] = await Promise.all([
        userClient.rpc('can_access_product_site_content', { p_org_id: orgId, p_action: permission }),
        userClient.rpc('current_user_can_module_field', {
          p_module: 'products', p_action: permission, p_field: 'product_site_content',
        }),
      ]);
      if (membership.error || fieldAccess.error || membership.data !== true || fieldAccess.data !== true) {
        return reply(403, { error: 'forbidden', message: 'اجازهٔ دسترسی به محتوای محصول وجود ندارد.' });
      }
    }

    if (action === 'product_content_overview') {
      const page = Math.max(1, Math.min(10000, Math.floor(Number(body.page) || 1)));
      const result = await productContentService.overview(orgId, trim(body.localId), trim(body.id), page);
      return reply(200, result);
    }

    if (action === 'get_product_woo_settings') {
      const localId = trim(body.localId || body.productId);
      if (!/^[0-9a-f-]{36}$/i.test(localId)) throw new Error('شناسهٔ محصول معتبر نیست.');
      const { data: stores, error: storesError } = await client.from('external_connections')
        .select('*').eq('org_id', orgId).eq('provider', 'woocommerce').eq('is_active', true)
        .order('created_at', { ascending: false });
      if (storesError) throw storesError;
      const activeStores = stores || [];
      if (!activeStores.length) {
        return reply(200, { stores: [], connectionId: null });
      }
      const requestedId = trim(body.id);
      const connection = activeStores.find((s: any) => s.id === requestedId) || activeStores[0];
      const [prodRes, priceLists, labelMap] = await Promise.all([
        client.from('products')
          .select('id,name,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,sell_price,stock')
          .eq('org_id', orgId).eq('id', localId).maybeSingle(),
        loadOrgPriceLists(orgId),
        loadOrgCategoryLabels(orgId),
      ]);
      if (prodRes.error || !prodRes.data) throw new Error('محصول پیدا نشد.');
      const product = prodRes.data;
      const syncCfg = normalizeWooSyncConfig(connection.sync_config);
      const { category, subgroup } = getProductCategoryAndSubgroup(product);
      const effectivePolicy = resolveEffectiveProductPolicy(syncCfg, localId, category, subgroup);
      const inheritedPolicy = resolveEffectiveProductPolicy(syncCfg, null, category, subgroup);
      const pricingResolved = resolveProductPriceLists(product, priceLists, syncCfg, 1);
      const productPriceLists = priceLists.map((pl) => {
        const items = Array.isArray(pl.items) ? pl.items : [];
        const match = items.find((i) => trim(i?.product_id) === localId);
        return {
          id: pl.id,
          name: trim(pl.name),
          has_price: Boolean(match),
          price: match ? Number(match.price || 0) : null,
        };
      });
      return reply(200, {
        stores: activeStores.map((s: any) => ({ id: s.id, name: s.name })),
        connectionId: connection.id,
        printModuleEnabled: syncCfg.enabled_modules.print,
        categoryLabel: labelMap.get(category) || category || 'بدون دسته‌بندی',
        subgroupLabel: labelMap.get(subgroup) || subgroup || '',
        pricingRule: syncCfg.product_rules[localId] || null,
        effectivePricingRule: pricingResolved.rule,
        policyOverride: syncCfg.product_policies[localId] || {},
        effectivePolicy,
        inheritedPolicy,
        priceLists: productPriceLists,
      });
    }

    if (action === 'save_product_woo_settings') {
      const localId = trim(body.localId || body.productId);
      if (!/^[0-9a-f-]{36}$/i.test(localId)) throw new Error('شناسهٔ محصول معتبر نیست.');
      const connection = await getConnection(orgId, trim(body.id));
      const currentCfg = normalizeWooSyncConfig(connection.sync_config);
      const nextProductRules = { ...currentCfg.product_rules };
      if (body.pricingRule && typeof body.pricingRule === 'object') {
        nextProductRules[localId] = normalizePricingRule(body.pricingRule);
      } else {
        delete nextProductRules[localId];
      }
      const nextProductPolicies = { ...currentCfg.product_policies };
      const normalizedOverride = normalizeScopePolicy(body.policyOverride);
      if (Object.keys(normalizedOverride).length) {
        nextProductPolicies[localId] = normalizedOverride;
      } else {
        delete nextProductPolicies[localId];
      }
      const nextCfg = normalizeWooSyncConfig({
        ...currentCfg,
        product_rules: nextProductRules,
        product_policies: nextProductPolicies,
      });
      const { data: updatedConn, error: saveError } = await client.from('external_connections')
        .update({ sync_config: nextCfg, updated_at: new Date().toISOString() })
        .eq('id', connection.id).eq('org_id', orgId).select('*').single();
      if (saveError) throw saveError;

      let syncResult: unknown = null;
      if (body.pushNow === true && updatedConn.is_active) {
        syncResult = await syncRecord(updatedConn, 'products', 'to_site', localId, '');
      }
      return reply(200, { ok: true, sync_config: normalizeWooSyncConfig(updatedConn.sync_config), syncResult });
    }

    if (action === 'list_sync_history') {
      const connectionId = trim(body.id || body.connectionId);
      if (!/^[0-9a-f-]{36}$/i.test(connectionId)) throw new Error('شناسه اتصال معتبر نیست.');
      await getConnection(orgId, connectionId);
      const page = Math.max(1, Math.min(10000, Math.floor(Number(body.page) || 1)));
      const limit = Math.max(1, Math.min(100, Math.floor(Number(body.limit) || 25)));
      let query = client.from('external_sync_history').select('id,connection_id,module_key,action,direction,source,started_at,finished_at,status,actor_user_id,rows_received,rows_created,rows_updated,rows_failed,changed_fields,error_code', { count: 'exact' })
        .eq('org_id', orgId).eq('connection_id', connectionId).order('started_at', { ascending: false })
        .range((page - 1) * limit, page * limit - 1);
      if (body.module) query = query.eq('module_key', parseModule(body.module));
      if (body.status && ['started','succeeded','partial','failed'].includes(body.status)) query = query.eq('status', body.status);
      const { data, error, count } = await query;
      if (error) throw error;
      return reply(200, { events: data || [], page, limit, total: count || 0 });
    }
    if (action === 'list') {
      const { data, error } = await client.from('external_connections')
        .select('*').eq('org_id', orgId).eq('provider', 'woocommerce').order('created_at', { ascending: false });
      if (error) throw error;
      return reply(200, { connections: (data || []).map(safeConnection) });
    }
    if (action === 'save') {
      const baseUrl = validateStoreUrl(body.baseUrl);
      const consumerKey = trim(body.consumerKey);
      const consumerSecret = trim(body.consumerSecret);
      const name = trim(body.name).slice(0, 120) || new URL(baseUrl).hostname;
      const existing = body.id ? await getConnection(orgId, trim(body.id)) : null;
      if (!existing && (!consumerKey || !consumerSecret)) throw new Error('کلید و رمز ووکامرس الزامی است.');
      if (existing && Boolean(consumerKey) !== Boolean(consumerSecret)) {
        throw new Error('برای تغییر دسترسی، کلید و رمز ووکامرس را با هم وارد کنید.');
      }
      const webhookSecret = existing ? null : randomSecret();
      const policy = existing?.sync_policy || { products: 'manual', customers: 'manual', invoices: 'manual' };
      const payload = {
        org_id: orgId, provider: 'woocommerce', name, base_url: baseUrl,
        credentials_encrypted: consumerKey && consumerSecret
          ? await encrypt(JSON.stringify({ consumerKey, consumerSecret }))
          : existing.credentials_encrypted,
        webhook_secret_encrypted: webhookSecret
          ? await encrypt(webhookSecret) : existing.webhook_secret_encrypted,
        is_active: body.isActive === true,
        sync_policy: policy,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = existing
        ? await client.from('external_connections').update(payload).eq('id', existing.id).eq('org_id', orgId).select('*').single()
        : await client.from('external_connections').insert(payload).select('*').single();
      if (error) throw error;
      const { error: optionError } = await client.from('dynamic_options').upsert({
        org_id: orgId, category: 'sales_source', value: 'woocommerce',
        label: 'فروشگاه وردپرسی', display_order: 100, is_active: true,
      }, { onConflict: 'org_id,category,value' });
      if (optionError) throw optionError;
      return reply(200, { connection: safeConnection(data), webhookSecret });
    }
    if (action === 'save_sync_policy') {
      const connection = await getConnection(orgId, trim(body.id));
      const policy = syncPolicy(body.policy);
      const { data, error } = await client.from('external_connections')
        .update({ sync_policy: policy, updated_at: new Date().toISOString() })
        .eq('id', connection.id).eq('org_id', orgId).select('*').single();
      if (error) throw error;
      return reply(200, { connection: safeConnection(data) });
    }
    if (action === 'get_catalog_sync_meta') {
      const connection = await getConnection(orgId, trim(body.id));
      return reply(200, await loadOrgCatalogMeta(connection));
    }
    if (action === 'save_sync_config') {
      const connection = await getConnection(orgId, trim(body.id));
      const nextConfig = normalizeWooSyncConfig(body.syncConfig ?? body.sync_config);
      const { data, error } = await client.from('external_connections')
        .update({ sync_config: nextConfig, updated_at: new Date().toISOString() })
        .eq('id', connection.id).eq('org_id', orgId).select('*').single();
      if (error) throw error;
      return reply(200, { connection: safeConnection(data), sync_config: normalizeWooSyncConfig(data.sync_config) });
    }
    if (action === 'preview_sync') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      const module = parseModule(body.module);
      const scope = body.scope === 'system' ? 'system' : 'site';
      const page = Math.max(1, Math.min(1000, Math.floor(Number(body.page) || 1)));
      return reply(200, { rows: await previewRecords(connection, module, scope, page), page, scope, module });
    }
    if (action === 'sync_record') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      const module = parseModule(body.module);
      const direction = body.direction === 'from_site' ? 'from_site' : body.direction === 'to_site' ? 'to_site' : null;
      if (!direction) throw new Error('جهت همگام‌سازی معتبر نیست.');
      const startedAt = new Date().toISOString();
      const requestedLocalId = trim(body.localId);
      const eventId = await beginHistory({ org_id: orgId, connection_id: connection.id, module_key: module,
        ...(module === 'products' && /^[0-9a-f-]{36}$/i.test(requestedLocalId) ? { local_record_id: requestedLocalId } : {}),
        action: 'sync_record', direction, source: 'manual', started_at: startedAt, status: 'started', actor_user_id: authContext.userId });
      try {
        const result = await syncRecord(connection, module, direction, trim(body.localId), trim(body.externalId));
        const counts = getSyncRowCounts(result?.operation);
        await finishHistory(eventId, { status: 'succeeded', rows_received: 1, rows_created: counts.rowsCreated,
          rows_updated: counts.rowsUpdated, rows_failed: 0,
          changed_fields: counts.changed ? historyFields(module, direction) : [],
          ...(module === 'products' && result?.localId ? { local_record_id: result.localId } : {}) });
        return reply(200, { result });
      } catch (error) {
        await finishHistory(eventId, { status: 'failed', rows_received: 0, rows_created: 0, rows_updated: 0, rows_failed: 1,
          changed_fields: [], error_code: safeHistoryError(error) });
        throw error;
      }
    }
    if (action === 'sync_product_content') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      const localId = trim(body.localId || body.local_id);
      const direction = body.direction === 'from_site' ? 'from_site' : body.direction === 'to_site' ? 'to_site' : null;
      const expected = { localHash: trim(body.localHash), remoteHash: trim(body.remoteHash) };
      if (!direction || !/^[0-9a-f-]{36}$/i.test(localId) ||
          ![expected.localHash, expected.remoteHash].every((hash) => /^[0-9a-f]{64}$/.test(hash))) {
        return reply(400, { error: 'comparison_required', message: 'ابتدا وضعیت و تفاوت‌های محصول را دوباره بررسی کنید.' });
      }
      const eventId = await beginHistory({ org_id: orgId, connection_id: connection.id, module_key: 'products',
        local_record_id: localId, action: 'sync_product_content', direction, source: 'manual', started_at: new Date().toISOString(),
        status: 'started', actor_user_id: authContext.userId });
      if (!eventId) throw new Error('ثبت سابقهٔ انتقال در دسترس نیست. دوباره تلاش کنید.');
      try {
        const result = await productContentService.sync(connection, localId, authContext.userId, direction, expected);
        const historySaved = await finishHistory(eventId, { status: result.status, rows_received: 1, rows_created: 0, rows_updated: 1,
          rows_failed: 0, changed_fields: result.changedFields });
        return reply(200, { success: true, result, historySaved });
      } catch (error) {
        await finishHistory(eventId, { status: 'failed', rows_received: 1, rows_created: 0, rows_updated: 0,
          rows_failed: 1, changed_fields: [], error_code: safeHistoryError(error) });
        throw error;
      }
    }
    if (action === 'link_matching_record') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      await linkMatchingRecord(connection, parseModule(body.module), trim(body.localId), trim(body.externalId));
      return reply(200, { ok: true });
    }
    if (action === 'unlink_record') {
      const connection = await getConnection(orgId, trim(body.id));
      const module = parseModule(body.module);
      if (module === 'invoices') throw new Error('اتصال فاکتور به سفارش برای جلوگیری از ثبت تکراری قابل حذف نیست.');
      let unlink = client.from('external_record_links').delete()
        .eq('org_id', orgId).eq('connection_id', connection.id).eq('module_key', module)
        .eq('local_id', trim(body.localId)).eq('external_id', trim(body.externalId));
      if (module === 'products') {
        unlink = unlink.or(`product_content_operation.is.null,product_content_operation_until.lt.${new Date().toISOString()}`);
      }
      const { data, error } = await unlink.select('id').maybeSingle();
      if (error) throw error;
      if (!data && module === 'products') throw new Error('نگاشت در دسترس نیست یا انتقال همین محصول در حال اجراست.');
      return reply(200, { ok: true });
    }
    if (action === 'rotate_webhook_secret') {
      const connection = await getConnection(orgId, trim(body.id));
      const webhookSecret = randomSecret();
      const { error } = await client.from('external_connections')
        .update({ webhook_secret_encrypted: await encrypt(webhookSecret), updated_at: new Date().toISOString() })
        .eq('id', connection.id).eq('org_id', orgId);
      if (error) throw error;
      return reply(200, { webhookSecret, connection: safeConnection(connection) });
    }
    if (action === 'test' || action === 'sync_orders') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      if (action === 'test') {
        await wooGet(connection, 'orders?per_page=1');
        await client.from('external_connections').update({
          last_checked_at: new Date().toISOString(), last_check_status: 'ok',
        }).eq('id', connection.id);
        return reply(200, { ok: true });
      }
      const page = Math.max(1, Math.min(1000, Math.floor(Number(body.page) || 1)));
      const eventId = await beginHistory({ org_id: orgId, connection_id: connection.id, module_key: 'invoices',
        action: 'sync_orders', direction: 'from_site', source: 'manual', started_at: new Date().toISOString(), status: 'started', actor_user_id: authContext.userId });
      let orders: any[];
      try { orders = await wooGet(connection, `orders?per_page=25&page=${page}&orderby=modified&order=desc`); }
      catch (error) {
        await finishHistory(eventId, { status: 'failed', rows_received: 0, rows_created: 0, rows_updated: 0, rows_failed: 0,
          changed_fields: [], error_code: safeHistoryError(error) });
        throw error;
      }
      let imported = 0;
      let created = 0;
      let updated = 0;
      let linked = 0;
      let skipped = 0;
      const failed: string[] = [];
      for (const order of orders) {
        try {
          const result = await storeOrder(connection, order);
          imported += 1;
          const counts = getSyncRowCounts(result.outcome);
          if (counts.outcome === 'created') created += counts.rowsCreated;
          else if (counts.outcome === 'updated') updated += counts.rowsUpdated;
          else if (counts.outcome === 'linked') linked += 1;
          else skipped += 1;
        }
        catch (error) { failed.push(`سفارش ${trim(order?.number || order?.id)}: ${error instanceof Error ? error.message : 'خطای نامشخص'}`); }
      }
      await finishHistory(eventId, { status: failed.length ? (imported ? 'partial' : 'failed') : 'succeeded',
        rows_received: orders.length, rows_created: created, rows_updated: updated, rows_failed: failed.length,
        changed_fields: created + updated ? historyFields('invoices', 'from_site') : [], error_code: failed.length ? 'order_import_failed' : null });
      return reply(200, { ok: failed.length === 0, received: orders.length, imported, created, updated, linked, skipped, failed, page });
    }
    if (action === 'sync_products_batch') {
      const connection = await getConnection(orgId, trim(body.id));
      if (!connection.is_active) throw new Error('ابتدا اتصال را فعال کنید.');
      if (connection.sync_policy?.products === 'woocommerce') {
        throw new Error('مرجع کالاها فروشگاه است؛ برای ارسال گروهی ابتدا مرجع کالاها را به تازه‌سیستم یا دستی تغییر دهید.');
      }
      const page = Math.max(1, Math.min(1000, Math.floor(Number(body.page) || 1)));
      const limit = Math.max(1, Math.min(15, Math.floor(Number(body.limit) || 10)));
      const from = (page - 1) * limit;

      const [factor, priceLists, labelMap, productsRes] = await Promise.all([
        moneyFactor(connection),
        loadOrgPriceLists(orgId),
        loadOrgCategoryLabels(orgId),
        client.from('products')
          .select('id,name,system_code,manual_code,status,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,sub_unit,sell_price,stock,image_url,description,delivery_time', { count: 'exact' })
          .eq('org_id', orgId)
          .eq('status', 'active')
          .order('updated_at', { ascending: false })
          .range(from, from + limit - 1),
      ]);
      if (productsRes.error) throw productsRes.error;
      const products = productsRes.data || [];
      const total = productsRes.count || 0;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const syncCfg = normalizeWooSyncConfig(connection.sync_config);

      const productIds = products.map((p: any) => p.id);
      const [cmsRes, linksRes] = await Promise.all([
        productIds.length
          ? client.from('product_site_content')
              .select('product_id,title,short_description,description,slug,site_image_url')
              .eq('org_id', orgId).in('product_id', productIds)
          : Promise.resolve({ data: [], error: null }),
        productIds.length
          ? client.from('external_record_links')
              .select('local_id,external_id')
              .eq('org_id', orgId).eq('connection_id', connection.id)
              .eq('module_key', 'products').in('local_id', productIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (cmsRes.error || linksRes.error) throw cmsRes.error || linksRes.error;
      const cmsById = new Map<string, any>((cmsRes.data || []).map((row: any) => [String(row.product_id), row]));
      const linkById = new Map<string, string>((linksRes.data || []).map((row: any) => [String(row.local_id), String(row.external_id)]));

      // Load existing WooCommerce categories once per batch to map parent Category -> child Subgroup cleanly
      const wooCatMap = new Map<string, number>();
      try {
        const existingCats = await wooGet(connection, 'products/categories?per_page=100');
        for (const cat of existingCats) {
          const key = `${Number(cat.parent || 0)}::${trim(cat.name).toLowerCase()}`;
          wooCatMap.set(key, Number(cat.id));
        }
      } catch {
        // Proceed without category map if WooCommerce categories endpoint is restricted
      }
      const ensureWooCat = async (name: string, parentId = 0): Promise<number | null> => {
        const clean = trim(name);
        if (!clean) return null;
        const mapKey = `${parentId}::${clean.toLowerCase()}`;
        if (wooCatMap.has(mapKey)) return wooCatMap.get(mapKey)!;
        try {
          const createdCat = await wooRequest(connection, 'POST', 'products/categories', {
            name: clean,
            ...(parentId > 0 ? { parent: parentId } : {}),
          });
          const catId = Number(createdCat?.id || 0);
          if (catId > 0) {
            wooCatMap.set(mapKey, catId);
            return catId;
          }
        } catch {
          // Ignore duplicate slug/term error without failing product sync
        }
        return null;
      };

      // Lookup unlinked products by SKU in a single WooCommerce call
      const unlinkedSkus = [...new Set(
        products
          .filter((p: any) => !linkById.has(String(p.id)))
          .map((p: any) => trim(p.manual_code || p.system_code))
          .filter(Boolean)
      )];
      const remoteIdBySku = new Map<string, string>();
      if (unlinkedSkus.length) {
        try {
          const matched = await wooGet(connection, `products?sku=${encodeURIComponent(unlinkedSkus.join(','))}&per_page=100`);
          for (const item of matched) {
            const sku = trim(item.sku).toLowerCase();
            if (sku && !remoteIdBySku.has(sku)) remoteIdBySku.set(sku, trim(item.id));
          }
        } catch {
          // Fallback to create if SKU lookup fails
        }
      }

      let created = 0;
      let updated = 0;
      let hidden = 0;
      let skipped = 0;
      const failed: string[] = [];

      for (const product of products) {
        const localId = String(product.id);
        const sku = trim(product.manual_code || product.system_code);
        const existingExtId = trim(linkById.get(localId) || (sku ? remoteIdBySku.get(sku.toLowerCase()) : ''));
        const { category, subgroup } = getProductCategoryAndSubgroup(product);
        const effPolicy = resolveEffectiveProductPolicy(syncCfg, localId, category, subgroup);
        const visible = effPolicy.site_visible;

        try {
          if (!visible) {
            if (existingExtId && isWooProductExternalId(existingExtId)) {
              await wooRequest(connection, 'PUT', buildWooProductEndpoint(existingExtId), { status: 'draft' });
              await persistLink(connection, 'products', localId, existingExtId);
              hidden += 1;
            } else {
              skipped += 1;
            }
            continue;
          }

          const categoryLabel = labelMap.get(category) || category;
          const subgroupLabel = labelMap.get(subgroup) || subgroup;
          const catIds: Array<{ id: number }> = [];
          let parentCatId = 0;
          if (categoryLabel) {
            const cid = await ensureWooCat(categoryLabel, 0);
            if (cid) {
              parentCatId = cid;
              catIds.push({ id: cid });
            }
          }
          if (subgroupLabel) {
            const sid = await ensureWooCat(subgroupLabel, parentCatId);
            if (sid) catIds.push({ id: sid });
          }

          const resolvedPricing = resolveProductPriceLists(product, priceLists, syncCfg, factor);
          const convertedPrint = convertPrintConfigForCurrency(effPolicy, factor);
          const cms = cmsById.get(localId) || null;
          const imageUrl = trim(cms?.site_image_url || product.image_url);
          const tazeMeta = [
            { key: '_tazesystem_product_id', value: localId },
            { key: '_tazesystem_main_unit', value: trim(product.main_unit) },
            { key: '_tazesystem_sub_unit', value: trim(product.sub_unit) },
            { key: '_tazesystem_delivery_time', value: trim(product.delivery_time) },
            { key: '_tazesystem_category', value: category },
            { key: '_tazesystem_subgroup', value: subgroup },
            { key: '_tazesystem_pricing_rule', value: JSON.stringify(resolvedPricing.rule) },
            { key: '_tazesystem_price_options', value: JSON.stringify(resolvedPricing.options) },
            { key: '_tazesystem_bnpl_enabled', value: effPolicy.bnpl_enabled ? 'yes' : 'no' },
            { key: '_tazesystem_allow_zero_stock', value: effPolicy.allow_zero_stock ? 'yes' : 'no' },
            { key: '_tazesystem_pay_after_approval', value: effPolicy.pay_after_approval ? 'yes' : 'no' },
            { key: '_ts_print_enabled', value: effPolicy.print_enabled ? 'yes' : 'no' },
            { key: '_ts_print_mode', value: effPolicy.print_mode },
            { key: '_ts_print_enable_preflight', value: effPolicy.preflight_enabled ? 'yes' : 'no' },
            { key: '_ts_print_rolls_cm', value: effPolicy.roll_widths_cm.join(', ') },
            { key: '_ts_print_min_area', value: String(effPolicy.min_area_sqm) },
            { key: '_ts_print_addon_groups', value: JSON.stringify(convertedPrint.print_addon_groups) },
            { key: '_tazesystem_delivery_tiers', value: JSON.stringify(convertedPrint.delivery_tiers) },
          ];

          const parsedExt = existingExtId ? parseWooExternalProductId(existingExtId) : null;
          const priceStr = resolvedPricing.basePrice > 0 ? String(resolvedPricing.basePrice) : '';
          const trackStock = product.product_type !== 'service' && !effPolicy.allow_zero_stock;
          const stockFields = trackStock
            ? { manage_stock: true, stock_quantity: Math.max(0, Math.floor(Number(product.stock || 0))) }
            : { manage_stock: false, stock_status: 'instock' };
          const payload: Record<string, unknown> = parsedExt?.isVariation
            ? {
                sku,
                virtual: product.product_type === 'service',
                regular_price: priceStr,
                status: 'publish',
                meta_data: tazeMeta,
                ...stockFields,
              }
            : {
                name: trim(cms?.title || product.name),
                sku,
                type: 'simple',
                virtual: product.product_type === 'service',
                regular_price: priceStr,
                ...(trim(cms?.short_description) ? { short_description: trim(cms?.short_description) } : {}),
                ...(trim(cms?.description || product.description) ? { description: trim(cms?.description || product.description) } : {}),
                ...(trim(cms?.slug) ? { slug: trim(cms?.slug) } : {}),
                ...(catIds.length ? { categories: catIds } : {}),
                status: 'publish',
                meta_data: tazeMeta,
                ...stockFields,
                ...(!existingExtId && imageUrl ? { images: [{ src: imageUrl }] } : {}),
              };

          const endpoint = existingExtId ? buildWooProductEndpoint(existingExtId) : 'products';
          const remote = await wooRequest(connection, existingExtId ? 'PUT' : 'POST', endpoint, payload);
          const nextExt = parsedExt?.isVariation ? existingExtId : trim(remote?.id);
          if (isWooProductExternalId(nextExt)) {
            await persistLink(connection, 'products', localId, nextExt);
          }
          if (existingExtId) updated += 1;
          else created += 1;
        } catch (err) {
          failed.push(`${trim(product.name)}: ${err instanceof Error ? err.message : 'خطای همگام‌سازی'}`);
        }
      }

      return reply(200, {
        ok: true,
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
        processed: products.length,
        created,
        updated,
        hidden,
        skipped,
        failed,
      });
    }
    if (action === 'list_orders') {
      const connection = await getConnection(orgId, trim(body.id));
      const { data, error } = await client.from('external_order_inbox')
        .select('external_id,external_status,source_updated_at,received_at,processing_status')
        .eq('org_id', orgId).eq('connection_id', connection.id)
        .order('received_at', { ascending: false }).limit(30);
      if (error) throw error;
      return reply(200, { orders: data || [] });
    }
    return reply(400, { error: 'unknown_action' });
  } catch (error) {
    console.error('external-connectors:', error instanceof Error ? error.message : 'unknown');
    const message = error instanceof Error ? error.message : 'درخواست ناموفق بود.';
    if (message === planFeatureDisabledMessage) return reply(403, { error: 'plan_feature_disabled', message });
    return reply(400, { error: 'request_failed', message });
  }
});
