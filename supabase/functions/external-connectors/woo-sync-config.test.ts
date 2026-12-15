import { describe, expect, it } from 'vitest';
import {
  convertPrintConfigForCurrency,
  isProductSiteVisible,
  makeSubgroupCompositeKey,
  normalizeWooSyncConfig,
  resolveEffectivePricingRule,
  resolveEffectiveProductPolicy,
  resolveProductPriceLists,
  type PriceListRow,
} from './woo-sync-config';

const plNormal = '11111111-1111-1111-1111-111111111111';
const plColleague = '22222222-2222-2222-2222-222222222222';
const plUrgent = '33333333-3333-3333-3333-333333333333';
const prodId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

const sampleLists: PriceListRow[] = [
  { id: plNormal, name: 'فروش آنلاین عادی', status: 'active', items: [{ product_id: prodId, price: 210000 }] },
  { id: plColleague, name: 'تعرفه همکار', status: 'active', items: [{ product_id: prodId, price: 165000 }] },
  { id: plUrgent, name: 'تحویل فوری', status: 'active', items: [{ product_id: prodId, price: 260000 }] },
];

describe('WooCommerce sync_config, subgroups, visibility & price list resolution', () => {
  it('normalizes print defaults, roll widths and exclusions safely', () => {
    const cfg = normalizeWooSyncConfig({
      enabled_modules: { print: true },
      excluded_categories: ['انتخاباتی', 'انتخاباتی', ''],
      excluded_subgroups: ['چاپ افست::انتخاباتی'],
      print_defaults: { roll_widths_cm: [320, 100, 120, 120, -5], min_area_sqm: 0.5 },
    });
    expect(cfg.enabled_modules.print).toBe(true);
    expect(cfg.excluded_categories).toEqual(['انتخاباتی']);
    expect(cfg.excluded_subgroups).toEqual(['چاپ افست::انتخاباتی']);
    expect(cfg.print_defaults.roll_widths_cm).toEqual([100, 120, 320]);
    expect(cfg.print_defaults.min_area_sqm).toBe(0.5);
  });

  it('hides products in excluded categories or excluded subgroups', () => {
    const cfg = normalizeWooSyncConfig({
      excluded_categories: ['انتخاباتی'],
      excluded_subgroups: [makeSubgroupCompositeKey('چاپ افست', 'ستاد انتخاباتی')],
    });
    expect(isProductSiteVisible(cfg, 'انتخاباتی', 'تراکت')).toBe(false);
    expect(isProductSiteVisible(cfg, 'چاپ افست', 'ستاد انتخاباتی')).toBe(false);
    expect(isProductSiteVisible(cfg, 'چاپ افست', 'کارت ویزیت')).toBe(true);
  });

  it('applies precedence: product rule > subgroup rule > category rule > global default', () => {
    const cfg = normalizeWooSyncConfig({
      default_pricing: { mode: 'default' },
      category_rules: {
        'چاپ افست': { mode: 'single_price_list', price_list_id: plNormal },
      },
      subgroup_rules: {
        'چاپ افست::کارت ویزیت': { mode: 'single_price_list', price_list_id: plUrgent },
      },
      product_rules: {
        [prodId]: { mode: 'product_options', option_price_list_ids: [plNormal, plUrgent] },
      },
    });
    expect(resolveEffectivePricingRule(cfg, prodId, 'چاپ افست', 'کارت ویزیت').mode).toBe('product_options');
    expect(resolveEffectivePricingRule(cfg, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'چاپ افست', 'کارت ویزیت').price_list_id).toBe(plUrgent);
    expect(resolveEffectivePricingRule(cfg, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'چاپ افست', 'تراکت').price_list_id).toBe(plNormal);
    expect(resolveEffectivePricingRule(cfg, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'سایر', 'متفرقه').mode).toBe('default');
  });

  it('resolves selectable price list options for a product', () => {
    const cfg = normalizeWooSyncConfig({
      product_rules: {
        [prodId]: { mode: 'product_options', option_price_list_ids: ['default', plNormal, plUrgent] },
      },
    });
    const res = resolveProductPriceLists(
      { id: prodId, sell_price: 180000, category: 'بنر' },
      sampleLists,
      cfg,
      1
    );
    expect(res.basePrice).toBe(180000);
    expect(res.options.map((o) => [o.label, o.price])).toEqual([
      ['قیمت پایه', 180000],
      ['فروش آنلاین عادی', 210000],
      ['تحویل فوری', 260000],
    ]);
  });

  it('resolves subgroup pricing when product has goods_subgroup', () => {
    const cfg = normalizeWooSyncConfig({
      subgroup_rules: {
        'چاپ افست::تراکت': {
          mode: 'customer_roles',
          role_price_lists: { customer: plNormal, wholesale_customer: plColleague },
        },
      },
    });
    const res = resolveProductPriceLists(
      { id: prodId, sell_price: 180000, category: 'چاپ افست', goods_subgroup: 'تراکت' },
      sampleLists,
      cfg,
      1
    );
    expect(res.basePrice).toBe(210000);
    expect(res.options.some((o) => o.id === plColleague && o.price === 165000)).toBe(true);
  });

  it('cascades 4-layer policies (product > subgroup > category > default) for BNPL, zero-stock, visibility and rolls', () => {
    const cfg = normalizeWooSyncConfig({
      enabled_modules: { print: true },
      default_policy: { site_visible: true, allow_zero_stock: true, bnpl_enabled: true, pay_after_approval: true, preflight_enabled: true },
      category_policies: {
        'چاپ افست': { bnpl_enabled: false, allow_zero_stock: false },
      },
      subgroup_policies: {
        'چاپ افست::تراکت': { allow_zero_stock: true, roll_widths_cm: [120, 150] },
      },
      product_policies: {
        [prodId]: { bnpl_enabled: true, site_visible: false },
      },
    });
    const eff = resolveEffectiveProductPolicy(cfg, prodId, 'چاپ افست', 'تراکت');
    expect(eff.site_visible).toBe(false);
    expect(eff.sources.site_visible).toBe('product');
    expect(eff.bnpl_enabled).toBe(true);
    expect(eff.sources.bnpl_enabled).toBe('product');
    expect(eff.allow_zero_stock).toBe(true);
    expect(eff.sources.allow_zero_stock).toBe('subgroup');
    expect(eff.roll_widths_cm).toEqual([120, 150]);
    expect(eff.sources.roll_widths_cm).toBe('subgroup');
    expect(eff.pay_after_approval).toBe(true);
    expect(eff.sources.pay_after_approval).toBe('default');
  });

  it('inherits print_enabled, print_mode, print_addon_groups (allowing explicit []), and delivery_tiers', () => {
    const cfg = normalizeWooSyncConfig({
      enabled_modules: { print: false },
      default_policy: {
        print_enabled: false,
        print_mode: 'auto',
        delivery_tiers: [
          { id: 'normal', label: 'عادی', delivery_time: '۳ روز کاری', price_type: 'fixed', price: 0, is_default: true },
          { id: 'urgent', label: 'فوری', delivery_time: '۲۴ ساعته', price_type: 'percent', price: 30 },
        ],
      },
      print_defaults: {
        addon_groups: [
          {
            id: 'finish',
            label: 'روکش و سلفون',
            selection_type: 'single',
            options: [{ id: 'matt', label: 'سلفون مات', price_type: 'fixed', price: 500000 }],
          },
        ],
      },
      category_policies: {
        'بنر': { print_enabled: true, print_mode: 'roll_meter' },
        'هدایا': { print_enabled: false, print_addon_groups: [], delivery_tiers: [] },
      },
      subgroup_policies: {
        'بنر::فلکس': {
          print_addon_groups: [
            {
              id: 'eyelet',
              label: 'پانچ و حلقه',
              selection_type: 'single',
              options: [{ id: 'ring', label: 'حلقه کامل', price_type: 'per_sqm', price: 150000 }],
            },
          ],
        },
      },
    });

    const flexPolicy = resolveEffectiveProductPolicy(cfg, prodId, 'بنر', 'فلکس');
    expect(flexPolicy.print_enabled).toBe(true);
    expect(flexPolicy.sources.print_enabled).toBe('category');
    expect(flexPolicy.print_mode).toBe('roll_meter');
    expect(flexPolicy.print_addon_groups[0]?.id).toBe('eyelet');
    expect(flexPolicy.sources.print_addon_groups).toBe('subgroup');
    expect(flexPolicy.delivery_tiers.length).toBe(2);

    const giftPolicy = resolveEffectiveProductPolicy(cfg, prodId, 'هدایا', '');
    expect(giftPolicy.print_enabled).toBe(false);
    expect(giftPolicy.print_addon_groups).toEqual([]);
    expect(giftPolicy.sources.print_addon_groups).toBe('category');
    expect(giftPolicy.delivery_tiers).toEqual([]);

    const converted = convertPrintConfigForCurrency(flexPolicy, 10);
    expect(converted.print_addon_groups[0]?.options[0]?.price).toBe(15000);
    expect(converted.delivery_tiers[1]?.price).toBe(30); // percent stays 30
  });

  it('normalizes mobile_otp and ai_widget config safely', () => {
    const cfg = normalizeWooSyncConfig({
      mobile_otp: {
        enabled: true,
        required_for_checkout: true,
        customer_portal_url: 'https://kalam.tazesystem.ir/portal',
      },
      ai_widget: {
        enabled: true,
        agent_key: 'sales_leads',
        include_sales_policy: true,
        show_floating_dock: true,
        show_shop_composer: true,
        allow_order_creation: true,
        welcome_message: 'سلام! چه کمکی از دستم برمیاد؟',
        contact_phone: '02188000000',
      },
    });
    expect(cfg.mobile_otp.enabled).toBe(true);
    expect(cfg.mobile_otp.required_for_checkout).toBe(true);
    expect(cfg.mobile_otp.customer_portal_url).toBe('https://kalam.tazesystem.ir/portal');
    expect(cfg.ai_widget.enabled).toBe(true);
    expect(cfg.ai_widget.agent_key).toBe('sales_leads');
    expect(cfg.ai_widget.contact_phone).toBe('02188000000');
  });
});
