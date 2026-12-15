export type PricingRuleMode = 'default' | 'single_price_list' | 'customer_roles' | 'product_options';

export type SyncPricingRule = {
  mode: PricingRuleMode;
  price_list_id?: string | null;
  role_price_lists?: Record<string, string>;
  option_price_list_ids?: string[];
};

export type PrintMode = 'auto' | 'roll_meter' | 'tiered_offset';

export type PrintAddonPriceType = 'fixed' | 'per_sqm' | 'percent';

export type PrintAddonCondition = {
  type:
    | 'addon_selected'
    | 'addon_not_selected'
    | 'print_mode'
    | 'min_area'
    | 'max_area'
    | 'min_qty';
  group_id?: string;
  option_id?: string;
  print_mode?: PrintMode;
  value?: number;
};

export type PrintAddonOption = {
  id: string;
  label: string;
  price_type: PrintAddonPriceType;
  price: number;
  per_piece?: boolean;
  default_selected?: boolean;
  conditions?: PrintAddonCondition[];
};

export type PrintAddonGroup = {
  id: string;
  label: string;
  selection_type: 'single' | 'multiple';
  required?: boolean;
  sort_order?: number;
  applies_to_modes?: PrintMode[];
  conditions?: PrintAddonCondition[];
  options: PrintAddonOption[];
};

export type DeliveryTier = {
  id: string;
  label: string;
  delivery_time: string;
  price_type: 'fixed' | 'percent';
  price: number;
  is_default?: boolean;
  sort_order?: number;
};

export type WooMobileOtpConfig = {
  enabled: boolean;
  required_for_checkout: boolean;
  customer_portal_url: string;
};

export type WooAiWidgetAgentKey = 'customer_response' | 'sales_leads';

export type WooAiWidgetConfig = {
  enabled: boolean;
  agent_key: WooAiWidgetAgentKey;
  include_sales_policy: boolean;
  show_floating_dock: boolean;
  show_shop_composer: boolean;
  allow_order_creation: boolean;
  welcome_message: string;
  contact_phone: string;
};

export type ScopePolicyOverrides = {
  site_visible?: boolean | null;
  allow_zero_stock?: boolean | null;
  bnpl_enabled?: boolean | null;
  pay_after_approval?: boolean | null;
  preflight_enabled?: boolean | null;
  roll_widths_cm?: number[] | null;
  min_area_sqm?: number | null;
  print_enabled?: boolean | null;
  print_mode?: PrintMode | null;
  print_addon_groups?: PrintAddonGroup[] | null;
  delivery_tiers?: DeliveryTier[] | null;
};

export type DefaultScopePolicy = {
  site_visible: boolean;
  allow_zero_stock: boolean;
  bnpl_enabled: boolean;
  pay_after_approval: boolean;
  preflight_enabled: boolean;
  print_enabled: boolean;
  print_mode: PrintMode;
  delivery_tiers: DeliveryTier[];
};

export type PrintModuleConfig = {
  roll_widths_cm: number[];
  min_area_sqm: number;
  allow_rotate: boolean;
  allow_pay_after_approval: boolean;
  max_upload_mb: number;
  addon_groups: PrintAddonGroup[];
};

export type WooSyncConfig = {
  default_pricing: SyncPricingRule;
  default_policy: DefaultScopePolicy;
  category_rules: Record<string, SyncPricingRule>;
  subgroup_rules: Record<string, SyncPricingRule>;
  product_rules: Record<string, SyncPricingRule>;
  category_policies: Record<string, ScopePolicyOverrides>;
  subgroup_policies: Record<string, ScopePolicyOverrides>;
  product_policies: Record<string, ScopePolicyOverrides>;
  excluded_categories: string[];
  excluded_subgroups: string[];
  enabled_modules: {
    print: boolean;
  };
  print_defaults: PrintModuleConfig;
  mobile_otp: WooMobileOtpConfig;
  ai_widget: WooAiWidgetConfig;
};

export type EffectivePolicyKey =
  | 'site_visible'
  | 'allow_zero_stock'
  | 'bnpl_enabled'
  | 'pay_after_approval'
  | 'preflight_enabled'
  | 'roll_widths_cm'
  | 'min_area_sqm'
  | 'print_enabled'
  | 'print_mode'
  | 'print_addon_groups'
  | 'delivery_tiers';

export type EffectiveProductPolicy = {
  site_visible: boolean;
  allow_zero_stock: boolean;
  bnpl_enabled: boolean;
  pay_after_approval: boolean;
  preflight_enabled: boolean;
  roll_widths_cm: number[];
  min_area_sqm: number;
  print_enabled: boolean;
  print_mode: PrintMode;
  print_addon_groups: PrintAddonGroup[];
  delivery_tiers: DeliveryTier[];
  sources: Record<EffectivePolicyKey, 'product' | 'subgroup' | 'category' | 'default'>;
};

export type PriceListRow = {
  id: string;
  name: string;
  status?: string;
  items?: Array<{
    product_id?: string;
    price?: number | string;
    is_default_sell_price?: boolean;
    unit_name?: string;
  }>;
};

export type ResolvedProductPriceOption = {
  id: string;
  label: string;
  price: number;
  is_default: boolean;
};

const trim = (value: unknown) => String(value ?? '').trim();
const isUuid = (value: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trim(value));

export const makeSubgroupCompositeKey = (category?: string | null, subgroup?: string | null): string => {
  const cat = trim(category);
  const sub = trim(subgroup);
  if (!sub) return '';
  return cat ? `${cat}::${sub}` : sub;
};
export const makeSubgroupKey = makeSubgroupCompositeKey;

export const DEFAULT_PRINT_CONFIG: PrintModuleConfig = {
  roll_widths_cm: [100, 120, 150, 220, 320],
  min_area_sqm: 1,
  allow_rotate: true,
  allow_pay_after_approval: true,
  max_upload_mb: 100,
  addon_groups: [],
};

const normalizeOptionalBool = (val: unknown): boolean | null => {
  if (val === true) return true;
  if (val === false) return false;
  return null;
};

const normalizeOptionalRolls = (val: unknown): number[] | null => {
  if (!Array.isArray(val)) return null;
  const parsed = [...new Set(val.map((v) => Math.round(Number(v))).filter((v) => Number.isFinite(v) && v >= 10 && v <= 1000))].sort((a, b) => a - b);
  return parsed.length ? parsed : null;
};

const normalizeOptionalMinArea = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0.1 && num <= 100 ? num : null;
};

const normalizeOptionalPrintMode = (val: unknown): PrintMode | null => {
  const clean = trim(val);
  if (clean === 'auto' || clean === 'roll_meter' || clean === 'tiered_offset') {
    return clean;
  }
  return null;
};

const sanitizeSlugId = (val: unknown, fallback: string): string => {
  const clean = trim(val).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return clean || fallback;
};

const normalizeConditions = (raw: unknown): PrintAddonCondition[] | undefined => {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const allowed = new Set(['addon_selected', 'addon_not_selected', 'print_mode', 'min_area', 'max_area', 'min_qty']);
  const out: PrintAddonCondition[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const type = trim(c.type);
    if (!allowed.has(type)) continue;
    const cond: PrintAddonCondition = { type: type as PrintAddonCondition['type'] };
    if (trim(c.group_id)) cond.group_id = trim(c.group_id).slice(0, 64);
    if (trim(c.option_id)) cond.option_id = trim(c.option_id).slice(0, 64);
    const pm = normalizeOptionalPrintMode(c.print_mode);
    if (pm) cond.print_mode = pm;
    if (c.value !== undefined && c.value !== null && Number.isFinite(Number(c.value))) {
      cond.value = Number(c.value);
    }
    out.push(cond);
  }
  return out.length ? out : undefined;
};

// Keep explicit [] (meaning "disable inherited addons") distinct from null/undefined ("inherit").
export const normalizeOptionalAddonGroups = (raw: unknown): PrintAddonGroup[] | null => {
  if (!Array.isArray(raw)) return null;
  const groups: PrintAddonGroup[] = [];
  const seenGroupIds = new Set<string>();
  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const g = entry as Record<string, unknown>;
    const label = trim(g.label).slice(0, 120);
    if (!label) return;
    const id = sanitizeSlugId(g.id, `grp_${idx + 1}`);
    if (seenGroupIds.has(id)) return;
    seenGroupIds.add(id);
    const rawOptions = Array.isArray(g.options) ? g.options : [];
    const options: PrintAddonOption[] = [];
    const seenOptIds = new Set<string>();
    rawOptions.forEach((optEntry, oIdx) => {
      if (!optEntry || typeof optEntry !== 'object') return;
      const o = optEntry as Record<string, unknown>;
      const optLabel = trim(o.label).slice(0, 120);
      if (!optLabel) return;
      const optId = sanitizeSlugId(o.id, `opt_${oIdx + 1}`);
      if (seenOptIds.has(optId)) return;
      seenOptIds.add(optId);
      const pt = trim(o.price_type);
      const price_type: PrintAddonPriceType = pt === 'per_sqm' || pt === 'percent' ? pt : 'fixed';
      const price = Math.max(0, Number(o.price || 0));
      const conds = normalizeConditions(o.conditions);
      options.push({
        id: optId,
        label: optLabel,
        price_type,
        price: Number.isFinite(price) ? price : 0,
        ...(o.per_piece === true ? { per_piece: true } : {}),
        ...(o.default_selected === true ? { default_selected: true } : {}),
        ...(conds ? { conditions: conds } : {}),
      });
    });
    if (!options.length) return;
    const appliesRaw = Array.isArray(g.applies_to_modes)
      ? g.applies_to_modes.map(normalizeOptionalPrintMode).filter((m): m is PrintMode => m !== null)
      : [];
    const gConds = normalizeConditions(g.conditions);
    groups.push({
      id,
      label,
      selection_type: g.selection_type === 'multiple' ? 'multiple' : 'single',
      ...(g.required === true ? { required: true } : {}),
      ...(Number.isFinite(Number(g.sort_order)) ? { sort_order: Math.round(Number(g.sort_order)) } : {}),
      ...(appliesRaw.length ? { applies_to_modes: [...new Set(appliesRaw)] } : {}),
      ...(gConds ? { conditions: gConds } : {}),
      options,
    });
  });
  return groups;
};

// Keep explicit [] (meaning "no delivery tiers") distinct from null/undefined ("inherit").
export const normalizeOptionalDeliveryTiers = (raw: unknown): DeliveryTier[] | null => {
  if (!Array.isArray(raw)) return null;
  const tiers: DeliveryTier[] = [];
  const seen = new Set<string>();
  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const t = entry as Record<string, unknown>;
    const label = trim(t.label).slice(0, 120);
    if (!label) return;
    const id = sanitizeSlugId(t.id, `tier_${idx + 1}`);
    if (seen.has(id)) return;
    seen.add(id);
    const price = Math.max(0, Number(t.price || 0));
    tiers.push({
      id,
      label,
      delivery_time: trim(t.delivery_time).slice(0, 120),
      price_type: t.price_type === 'percent' ? 'percent' : 'fixed',
      price: Number.isFinite(price) ? price : 0,
      ...(t.is_default === true ? { is_default: true } : {}),
      ...(Number.isFinite(Number(t.sort_order)) ? { sort_order: Math.round(Number(t.sort_order)) } : {}),
    });
  });
  return tiers;
};

export const normalizeScopePolicy = (raw: unknown): ScopePolicyOverrides => {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: ScopePolicyOverrides = {};
  const sv = normalizeOptionalBool(src.site_visible);
  if (sv !== null) out.site_visible = sv;
  const az = normalizeOptionalBool(src.allow_zero_stock);
  if (az !== null) out.allow_zero_stock = az;
  const bnpl = normalizeOptionalBool(src.bnpl_enabled);
  if (bnpl !== null) out.bnpl_enabled = bnpl;
  const paa = normalizeOptionalBool(src.pay_after_approval);
  if (paa !== null) out.pay_after_approval = paa;
  const pf = normalizeOptionalBool(src.preflight_enabled);
  if (pf !== null) out.preflight_enabled = pf;
  const rolls = normalizeOptionalRolls(src.roll_widths_cm);
  if (rolls !== null) out.roll_widths_cm = rolls;
  const minArea = normalizeOptionalMinArea(src.min_area_sqm);
  if (minArea !== null) out.min_area_sqm = minArea;
  const pe = normalizeOptionalBool(src.print_enabled);
  if (pe !== null) out.print_enabled = pe;
  const pm = normalizeOptionalPrintMode(src.print_mode);
  if (pm !== null) out.print_mode = pm;
  const addons = normalizeOptionalAddonGroups(src.print_addon_groups);
  if (addons !== null) out.print_addon_groups = addons;
  const tiers = normalizeOptionalDeliveryTiers(src.delivery_tiers);
  if (tiers !== null) out.delivery_tiers = tiers;
  return out;
};

export const normalizePricingRule = (raw: unknown): SyncPricingRule => {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const modeRaw = trim(source.mode) as PricingRuleMode;
  const mode: PricingRuleMode = ['default', 'single_price_list', 'customer_roles', 'product_options'].includes(modeRaw)
    ? modeRaw
    : 'default';

  const priceListId = isUuid(source.price_list_id) ? trim(source.price_list_id) : null;

  const rolePriceLists: Record<string, string> = {};
  if (source.role_price_lists && typeof source.role_price_lists === 'object') {
    for (const [role, pl] of Object.entries(source.role_price_lists as Record<string, unknown>)) {
      const cleanRole = trim(role).slice(0, 64);
      const cleanPl = trim(pl);
      if (cleanRole && (cleanPl === 'default' || isUuid(cleanPl))) {
        rolePriceLists[cleanRole] = cleanPl;
      }
    }
  }

  const optionPriceListIds: string[] = [];
  if (Array.isArray(source.option_price_list_ids)) {
    for (const entry of source.option_price_list_ids) {
      const clean = trim(entry);
      if ((clean === 'default' || isUuid(clean)) && !optionPriceListIds.includes(clean)) {
        optionPriceListIds.push(clean);
      }
    }
  }

  return {
    mode,
    price_list_id: mode === 'single_price_list' ? priceListId : null,
    role_price_lists: mode === 'customer_roles' ? rolePriceLists : {},
    option_price_list_ids: mode === 'product_options' ? optionPriceListIds : [],
  };
};

const normalizeStringList = (raw: unknown, maxLen = 180): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = trim(item).slice(0, maxLen);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
};

const normalizePortalUrl = (raw: unknown): string => {
  const clean = trim(raw).slice(0, 300);
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  return '';
};

export const normalizeWooSyncConfig = (raw: unknown): WooSyncConfig => {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const categoryRules: Record<string, SyncPricingRule> = {};
  if (source.category_rules && typeof source.category_rules === 'object') {
    for (const [cat, rule] of Object.entries(source.category_rules as Record<string, unknown>)) {
      const key = trim(cat).slice(0, 120);
      if (key) categoryRules[key] = normalizePricingRule(rule);
    }
  }
  const subgroupRules: Record<string, SyncPricingRule> = {};
  if (source.subgroup_rules && typeof source.subgroup_rules === 'object') {
    for (const [sub, rule] of Object.entries(source.subgroup_rules as Record<string, unknown>)) {
      const key = trim(sub).slice(0, 240);
      if (key) subgroupRules[key] = normalizePricingRule(rule);
    }
  }
  const productRules: Record<string, SyncPricingRule> = {};
  if (source.product_rules && typeof source.product_rules === 'object') {
    for (const [prodId, rule] of Object.entries(source.product_rules as Record<string, unknown>)) {
      if (isUuid(prodId)) productRules[trim(prodId)] = normalizePricingRule(rule);
    }
  }

  const categoryPolicies: Record<string, ScopePolicyOverrides> = {};
  if (source.category_policies && typeof source.category_policies === 'object') {
    for (const [cat, pol] of Object.entries(source.category_policies as Record<string, unknown>)) {
      const key = trim(cat).slice(0, 120);
      const norm = normalizeScopePolicy(pol);
      if (key && Object.keys(norm).length) categoryPolicies[key] = norm;
    }
  }
  const subgroupPolicies: Record<string, ScopePolicyOverrides> = {};
  if (source.subgroup_policies && typeof source.subgroup_policies === 'object') {
    for (const [sub, pol] of Object.entries(source.subgroup_policies as Record<string, unknown>)) {
      const key = trim(sub).slice(0, 240);
      const norm = normalizeScopePolicy(pol);
      if (key && Object.keys(norm).length) subgroupPolicies[key] = norm;
    }
  }
  const productPolicies: Record<string, ScopePolicyOverrides> = {};
  if (source.product_policies && typeof source.product_policies === 'object') {
    for (const [prodId, pol] of Object.entries(source.product_policies as Record<string, unknown>)) {
      const norm = normalizeScopePolicy(pol);
      if (isUuid(prodId) && Object.keys(norm).length) productPolicies[trim(prodId)] = norm;
    }
  }

  const modules = source.enabled_modules && typeof source.enabled_modules === 'object'
    ? (source.enabled_modules as Record<string, unknown>)
    : {};
  const printEnabled = modules.print === true;
  const printRaw = source.print_defaults && typeof source.print_defaults === 'object'
    ? (source.print_defaults as Record<string, unknown>)
    : {};

  const rolls = normalizeOptionalRolls(printRaw.roll_widths_cm) || DEFAULT_PRINT_CONFIG.roll_widths_cm;
  const minArea = normalizeOptionalMinArea(printRaw.min_area_sqm) ?? DEFAULT_PRINT_CONFIG.min_area_sqm;
  const maxUpload = Number(printRaw.max_upload_mb);
  const addonGroups = normalizeOptionalAddonGroups(printRaw.addon_groups) || [];

  const defPolRaw = source.default_policy && typeof source.default_policy === 'object'
    ? (source.default_policy as Record<string, unknown>)
    : {};

  const defaultPrintEnabled = typeof defPolRaw.print_enabled === 'boolean' ? defPolRaw.print_enabled : printEnabled;
  const defaultPolicy: DefaultScopePolicy = {
    site_visible: defPolRaw.site_visible !== false,
    allow_zero_stock: typeof defPolRaw.allow_zero_stock === 'boolean' ? defPolRaw.allow_zero_stock : defaultPrintEnabled,
    bnpl_enabled: defPolRaw.bnpl_enabled !== false,
    pay_after_approval: typeof defPolRaw.pay_after_approval === 'boolean'
      ? defPolRaw.pay_after_approval
      : printRaw.allow_pay_after_approval !== false,
    preflight_enabled: defPolRaw.preflight_enabled !== false,
    print_enabled: defaultPrintEnabled,
    print_mode: normalizeOptionalPrintMode(defPolRaw.print_mode) || 'auto',
    delivery_tiers: normalizeOptionalDeliveryTiers(defPolRaw.delivery_tiers) || [],
  };

  const otpRaw = source.mobile_otp && typeof source.mobile_otp === 'object'
    ? (source.mobile_otp as Record<string, unknown>)
    : {};
  const mobileOtp: WooMobileOtpConfig = {
    enabled: otpRaw.enabled === true,
    required_for_checkout: otpRaw.required_for_checkout === true,
    customer_portal_url: normalizePortalUrl(otpRaw.customer_portal_url),
  };

  const aiRaw = source.ai_widget && typeof source.ai_widget === 'object'
    ? (source.ai_widget as Record<string, unknown>)
    : {};
  const agentRaw = trim(aiRaw.agent_key);
  const aiWidget: WooAiWidgetConfig = {
    enabled: aiRaw.enabled === true,
    agent_key: agentRaw === 'sales_leads' ? 'sales_leads' : 'customer_response',
    include_sales_policy: aiRaw.include_sales_policy !== false,
    show_floating_dock: aiRaw.show_floating_dock !== false,
    show_shop_composer: aiRaw.show_shop_composer !== false,
    allow_order_creation: aiRaw.allow_order_creation !== false,
    welcome_message: trim(aiRaw.welcome_message).slice(0, 400),
    contact_phone: trim(aiRaw.contact_phone).slice(0, 32),
  };

  return {
    default_pricing: normalizePricingRule(source.default_pricing),
    default_policy: defaultPolicy,
    category_rules: categoryRules,
    subgroup_rules: subgroupRules,
    product_rules: productRules,
    category_policies: categoryPolicies,
    subgroup_policies: subgroupPolicies,
    product_policies: productPolicies,
    excluded_categories: normalizeStringList(source.excluded_categories, 120),
    excluded_subgroups: normalizeStringList(source.excluded_subgroups, 240),
    enabled_modules: {
      print: printEnabled || defaultPrintEnabled,
    },
    print_defaults: {
      roll_widths_cm: rolls,
      min_area_sqm: minArea,
      allow_rotate: printRaw.allow_rotate !== false,
      allow_pay_after_approval: defaultPolicy.pay_after_approval,
      max_upload_mb: Number.isFinite(maxUpload) && maxUpload >= 5 && maxUpload <= 500 ? Math.round(maxUpload) : DEFAULT_PRINT_CONFIG.max_upload_mb,
      addon_groups: addonGroups,
    },
    mobile_otp: mobileOtp,
    ai_widget: aiWidget,
  };
};

export const resolveEffectiveProductPolicy = (
  config: WooSyncConfig,
  productId?: string | null,
  category?: string | null,
  subgroup?: string | null
): EffectiveProductPolicy => {
  const pid = trim(productId);
  const cat = trim(category);
  const sub = trim(subgroup);
  const subComposite = makeSubgroupCompositeKey(cat, sub);

  const prodPol: ScopePolicyOverrides = pid ? (config.product_policies[pid] || {}) : {};
  const subPol: ScopePolicyOverrides = sub
    ? (config.subgroup_policies[subComposite] || config.subgroup_policies[sub] || {})
    : {};
  const catPol: ScopePolicyOverrides = cat ? (config.category_policies[cat] || {}) : {};

  // Backward-compatible merge with excluded_categories / excluded_subgroups
  const catSiteVisible = catPol.site_visible !== undefined
    ? catPol.site_visible
    : (cat && config.excluded_categories.includes(cat) ? false : null);
  const subSiteVisible = subPol.site_visible !== undefined
    ? subPol.site_visible
    : (sub && (config.excluded_subgroups.includes(subComposite) || config.excluded_subgroups.includes(sub)) ? false : null);

  const pick = <T,>(
    pVal: T | null | undefined,
    sVal: T | null | undefined,
    cVal: T | null | undefined,
    dVal: T
  ): { value: T; source: 'product' | 'subgroup' | 'category' | 'default' } => {
    if (pVal !== null && pVal !== undefined) return { value: pVal, source: 'product' };
    if (sVal !== null && sVal !== undefined) return { value: sVal, source: 'subgroup' };
    if (cVal !== null && cVal !== undefined) return { value: cVal, source: 'category' };
    return { value: dVal, source: 'default' };
  };

  const sv = pick(prodPol.site_visible, subSiteVisible, catSiteVisible, config.default_policy.site_visible);
  const az = pick(prodPol.allow_zero_stock, subPol.allow_zero_stock, catPol.allow_zero_stock, config.default_policy.allow_zero_stock);
  const bnpl = pick(prodPol.bnpl_enabled, subPol.bnpl_enabled, catPol.bnpl_enabled, config.default_policy.bnpl_enabled);
  const paa = pick(prodPol.pay_after_approval, subPol.pay_after_approval, catPol.pay_after_approval, config.default_policy.pay_after_approval);
  const pf = pick(prodPol.preflight_enabled, subPol.preflight_enabled, catPol.preflight_enabled, config.default_policy.preflight_enabled);
  const rolls = pick(prodPol.roll_widths_cm, subPol.roll_widths_cm, catPol.roll_widths_cm, config.print_defaults.roll_widths_cm);
  const minArea = pick(prodPol.min_area_sqm, subPol.min_area_sqm, catPol.min_area_sqm, config.print_defaults.min_area_sqm);
  const printEn = pick(prodPol.print_enabled, subPol.print_enabled, catPol.print_enabled, config.default_policy.print_enabled);
  const printMd = pick(prodPol.print_mode, subPol.print_mode, catPol.print_mode, config.default_policy.print_mode);
  const addons = pick(prodPol.print_addon_groups, subPol.print_addon_groups, catPol.print_addon_groups, config.print_defaults.addon_groups);
  const tiers = pick(prodPol.delivery_tiers, subPol.delivery_tiers, catPol.delivery_tiers, config.default_policy.delivery_tiers);

  return {
    site_visible: sv.value,
    allow_zero_stock: az.value,
    bnpl_enabled: bnpl.value,
    pay_after_approval: paa.value,
    preflight_enabled: pf.value,
    roll_widths_cm: rolls.value,
    min_area_sqm: minArea.value,
    print_enabled: printEn.value,
    print_mode: printMd.value,
    print_addon_groups: addons.value,
    delivery_tiers: tiers.value,
    sources: {
      site_visible: sv.source,
      allow_zero_stock: az.source,
      bnpl_enabled: bnpl.source,
      pay_after_approval: paa.source,
      preflight_enabled: pf.source,
      roll_widths_cm: rolls.source,
      min_area_sqm: minArea.source,
      print_enabled: printEn.source,
      print_mode: printMd.source,
      print_addon_groups: addons.source,
      delivery_tiers: tiers.source,
    },
  };
};

export const convertPrintConfigForCurrency = (
  policy: EffectiveProductPolicy,
  factor = 1
): { print_addon_groups: PrintAddonGroup[]; delivery_tiers: DeliveryTier[] } => {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const roundMoney = (val: number) => Math.round((val / safeFactor) * 100) / 100;

  const convertedAddons: PrintAddonGroup[] = (policy.print_addon_groups || []).map((group) => ({
    ...group,
    options: (group.options || []).map((opt) => ({
      ...opt,
      price: opt.price_type === 'percent' ? opt.price : roundMoney(opt.price),
    })),
  }));

  const convertedTiers: DeliveryTier[] = (policy.delivery_tiers || []).map((tier) => ({
    ...tier,
    price: tier.price_type === 'percent' ? tier.price : roundMoney(tier.price),
  }));

  return {
    print_addon_groups: convertedAddons,
    delivery_tiers: convertedTiers,
  };
};

export const isProductSiteVisible = (
  config: WooSyncConfig,
  category?: string | null,
  subgroup?: string | null,
  productId?: string | null
): boolean => resolveEffectiveProductPolicy(config, productId, category, subgroup).site_visible;
export const isProductVisibleOnSite = isProductSiteVisible;

export const resolveEffectivePricingRule = (
  config: WooSyncConfig,
  productId: string,
  category?: string | null,
  subgroup?: string | null
): SyncPricingRule => {
  if (productId && config.product_rules[productId]) {
    return config.product_rules[productId];
  }
  const cat = trim(category);
  const sub = trim(subgroup);
  if (sub) {
    const composite = makeSubgroupCompositeKey(cat, sub);
    if (composite && config.subgroup_rules[composite]) {
      return config.subgroup_rules[composite];
    }
    if (config.subgroup_rules[sub]) {
      return config.subgroup_rules[sub];
    }
  }
  if (cat && config.category_rules[cat]) {
    return config.category_rules[cat];
  }
  return config.default_pricing;
};

export const resolveProductPriceLists = (
  product: {
    id: string;
    sell_price?: number | string | null;
    category?: string | null;
    product_category?: string | null;
    goods_subgroup?: string | null;
    service_subgroup?: string | null;
  },
  priceLists: PriceListRow[],
  config: WooSyncConfig,
  factor = 1
): {
  rule: SyncPricingRule;
  basePrice: number;
  options: ResolvedProductPriceOption[];
} => {
  const defaultSell = Math.max(0, Number(product.sell_price || 0)) / (factor || 1);
  const roundMoney = (val: number) => Math.round(val * 100) / 100;
  const cat = trim(product.product_category || product.category);
  const sub = trim(product.service_subgroup || product.goods_subgroup);
  const rule = resolveEffectivePricingRule(config, product.id, cat, sub);

  const available = new Map<string, ResolvedProductPriceOption>();
  available.set('default', {
    id: 'default',
    label: 'قیمت پایه',
    price: roundMoney(defaultSell),
    is_default: true,
  });

  for (const list of priceLists) {
    if (list.status && list.status !== 'active') continue;
    const items = Array.isArray(list.items) ? list.items : [];
    const match = items.find((item) => trim(item?.product_id) === product.id);
    if (!match) continue;
    const price = Math.max(0, Number(match.price || 0)) / (factor || 1);
    available.set(list.id, {
      id: list.id,
      label: trim(list.name) || 'لیست قیمت',
      price: roundMoney(price),
      is_default: false,
    });
  }

  let basePrice = roundMoney(defaultSell);
  const options: ResolvedProductPriceOption[] = [];

  if (rule.mode === 'single_price_list' && rule.price_list_id && available.has(rule.price_list_id)) {
    const picked = available.get(rule.price_list_id)!;
    basePrice = picked.price;
    options.push(picked);
  } else if (rule.mode === 'product_options') {
    const ids = rule.option_price_list_ids?.length ? rule.option_price_list_ids : [...available.keys()];
    for (const id of ids) {
      const opt = available.get(id);
      if (opt) options.push(opt);
    }
    if (options.length) {
      basePrice = options[0].price;
    } else {
      options.push(available.get('default')!);
    }
  } else if (rule.mode === 'customer_roles') {
    const roleMap = rule.role_price_lists || {};
    const defaultRoleId = roleMap.customer || roleMap.default || 'default';
    if (available.has(defaultRoleId)) {
      basePrice = available.get(defaultRoleId)!.price;
    }
    for (const opt of available.values()) {
      options.push(opt);
    }
  } else {
    options.push(available.get('default')!);
  }

  return { rule, basePrice, options };
};
