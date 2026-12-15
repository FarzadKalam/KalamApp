import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Col, Divider, Input, InputNumber, Progress, Row, Select, Space, Spin, Switch, Table, Tag, Typography } from 'antd';
import { CloudSyncOutlined, DeleteOutlined, PlusOutlined, SaveOutlined, StopOutlined } from '@ant-design/icons';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import type {
  PrintMode,
  PricingRuleMode as PricingMode,
  ScopePolicyOverrides,
  SyncPricingRule as PricingRule,
  WooSyncConfig as SyncConfig,
} from '../../supabase/functions/external-connectors/woo-sync-config';
import WooPrintAddonsEditor from './WooPrintAddonsEditor';

type SubgroupNode = { key: string; label: string; full_key: string; count: number };
type CategoryNode = { key: string; label: string; count: number; subgroups: SubgroupNode[] };

type CatalogMeta = {
  sync_config: SyncConfig;
  total_products?: number;
  price_lists: Array<{ id: string; name: string; item_count: number }>;
  categories: string[];
  category_tree?: CategoryNode[];
  products: Array<{ id: string; name: string; sku: string; category: string; category_label?: string; subgroup?: string; subgroup_label?: string; main_unit: string; sell_price: number }>;
};

const modeOptions: Array<{ value: PricingMode; label: string }> = [
  { value: 'default', label: 'قیمت پیش‌فرض محصول' },
  { value: 'single_price_list', label: 'یک لیست قیمت مشخص' },
  { value: 'customer_roles', label: 'تفکیک گروه مشتری (عادی / همکار)' },
  { value: 'product_options', label: 'چند تعرفه قابل انتخاب در صفحه محصول' },
];

const emptyRule = (): PricingRule => ({
  mode: 'default',
  price_list_id: null,
  role_price_lists: {},
  option_price_list_ids: [],
});

const defaultConfig = (): SyncConfig => ({
  default_pricing: emptyRule(),
  default_policy: {
    site_visible: true,
    allow_zero_stock: true,
    bnpl_enabled: true,
    pay_after_approval: true,
    preflight_enabled: true,
    print_enabled: false,
    print_mode: 'auto',
    delivery_tiers: [],
  },
  category_rules: {},
  subgroup_rules: {},
  product_rules: {},
  category_policies: {},
  subgroup_policies: {},
  product_policies: {},
  excluded_categories: [],
  excluded_subgroups: [],
  enabled_modules: { print: false },
  print_defaults: {
    roll_widths_cm: [100, 120, 150, 220, 320],
    min_area_sqm: 1,
    allow_rotate: true,
    allow_pay_after_approval: true,
    max_upload_mb: 100,
    addon_groups: [],
  },
  mobile_otp: {
    enabled: false,
    required_for_checkout: false,
    customer_portal_url: '',
  },
  ai_widget: {
    enabled: false,
    agent_key: 'customer_response',
    include_sales_policy: true,
    show_floating_dock: true,
    show_shop_composer: true,
    allow_order_creation: true,
    welcome_message: '',
    contact_phone: '',
  },
});

const mergeSyncConfig = (raw?: Partial<SyncConfig> | null): SyncConfig => {
  const base = defaultConfig();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    default_pricing: { ...base.default_pricing, ...(raw.default_pricing || {}) },
    default_policy: { ...base.default_policy, ...(raw.default_policy || {}) },
    enabled_modules: { ...base.enabled_modules, ...(raw.enabled_modules || {}) },
    print_defaults: { ...base.print_defaults, ...(raw.print_defaults || {}) },
    mobile_otp: { ...base.mobile_otp, ...(raw.mobile_otp || {}) },
    ai_widget: { ...base.ai_widget, ...(raw.ai_widget || {}) },
    category_policies: { ...(raw.category_policies || {}) },
    subgroup_policies: { ...(raw.subgroup_policies || {}) },
    product_policies: { ...(raw.product_policies || {}) },
  };
};

const triSelectVal = (v?: boolean | null) => (v === true ? 'true' : v === false ? 'false' : 'inherit');
const parseTriVal = (v: string): boolean | null => (v === 'true' ? true : v === 'false' ? false : null);

const RuleEditor: React.FC<{
  rule: PricingRule | null;
  allowInherit?: boolean;
  priceLists: CatalogMeta['price_lists'];
  onChange: (next: PricingRule | null) => void;
}> = ({ rule, allowInherit, priceLists, onChange }) => {
  const listOptions = [
    { value: 'default', label: 'قیمت پیش‌فرض محصول' },
    ...priceLists.map((pl) => ({ value: pl.id, label: `${pl.name} (${pl.item_count} قلم)` })),
  ];
  const onlyListOptions = priceLists.map((pl) => ({ value: pl.id, label: `${pl.name} (${pl.item_count} قلم)` }));
  const modeVal = rule ? rule.mode : '__inherit__';
  const selectOptions = allowInherit
    ? [{ value: '__inherit__', label: 'ارث‌بری از سطح بالاتر' }, ...modeOptions]
    : modeOptions;

  return (
    <Space direction="vertical" className="w-full" size="small">
      <Select
        size="small"
        style={{ width: '100%', maxWidth: 280 }}
        value={modeVal}
        options={selectOptions}
        onChange={(val) => {
          if (val === '__inherit__') onChange(null);
          else onChange({ ...emptyRule(), mode: val as PricingMode });
        }}
      />
      {rule?.mode === 'single_price_list' && (
        <Select
          size="small"
          style={{ width: '100%', maxWidth: 280 }}
          placeholder="انتخاب لیست قیمت"
          value={rule.price_list_id || undefined}
          options={onlyListOptions}
          onChange={(price_list_id) => onChange({ ...rule, price_list_id })}
        />
      )}
      {rule?.mode === 'customer_roles' && (
        <Space wrap size="small">
          <Select
            size="small"
            style={{ minWidth: 160 }}
            placeholder="عادی"
            value={rule.role_price_lists?.customer || 'default'}
            options={listOptions}
            onChange={(val) => onChange({ ...rule, role_price_lists: { ...(rule.role_price_lists || {}), customer: val } })}
          />
          <Select
            size="small"
            style={{ minWidth: 160 }}
            placeholder="همکار"
            value={rule.role_price_lists?.wholesale_customer || 'default'}
            options={listOptions}
            onChange={(val) => onChange({ ...rule, role_price_lists: { ...(rule.role_price_lists || {}), wholesale_customer: val } })}
          />
        </Space>
      )}
      {rule?.mode === 'product_options' && (
        <Select
          size="small"
          mode="multiple"
          style={{ width: '100%', maxWidth: 400 }}
          placeholder="انتخاب تعرفه‌های قابل نمایش در صفحه محصول"
          value={rule.option_price_list_ids || []}
          options={listOptions}
          onChange={(option_price_list_ids) => onChange({ ...rule, option_price_list_ids })}
        />
      )}
    </Space>
  );
};

type Props = {
  connectionId: string;
  call: (body: Record<string, unknown>) => Promise<any>;
};

type TreeRow = {
  rowKey: string;
  kind: 'category' | 'subgroup';
  key: string;
  parentKey?: string;
  label: string;
  count: number;
};

const WooCommercePricingConfigTab: React.FC<Props> = ({ connectionId, call }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [meta, setMeta] = useState<CatalogMeta | null>(null);
  const [config, setConfig] = useState<SyncConfig>(defaultConfig);
  const [newProductId, setNewProductId] = useState<string>('');
  const [rollsText, setRollsText] = useState('100, 120, 150, 220, 320');
  const [syncingAll, setSyncingAll] = useState(false);
  const stopSyncRef = useRef(false);
  const [syncProgress, setSyncProgress] = useState<{
    visible: boolean;
    percent: number;
    status: 'active' | 'success' | 'exception' | 'normal';
    text: string;
    created: number;
    updated: number;
    hidden: number;
    skipped: number;
    failed: number;
  }>({
    visible: false, percent: 0, status: 'normal', text: '',
    created: 0, updated: 0, hidden: 0, skipped: 0, failed: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = (await call({ action: 'get_catalog_sync_meta', id: connectionId })) as CatalogMeta;
      setMeta(data);
      const nextCfg = mergeSyncConfig(data.sync_config);
      setConfig(nextCfg);
      setRollsText((nextCfg.print_defaults?.roll_widths_cm || [100, 120, 150, 220, 320]).join(', '));
    } catch (error) {
      message.error(toFaErrorMessage(error, 'بارگذاری تنظیمات قیمت‌گذاری ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [call, connectionId, message]);

  useEffect(() => { void load(); }, [load]);

  const save = async (silent = false): Promise<boolean> => {
    setSaving(true);
    try {
      const parsedRolls = rollsText
        .split(/[,،\s]+/)
        .map((v) => Math.round(Number(v)))
        .filter((v) => Number.isFinite(v) && v >= 10 && v <= 1000);
      const nextConfig: SyncConfig = {
        ...config,
        print_defaults: {
          ...config.print_defaults,
          roll_widths_cm: parsedRolls.length ? parsedRolls : [100, 120, 150, 220, 320],
        },
      };
      const result = await call({ action: 'save_sync_config', id: connectionId, syncConfig: nextConfig });
      if (result.sync_config) {
        const merged = mergeSyncConfig(result.sync_config);
        setConfig(merged);
        setRollsText((merged.print_defaults?.roll_widths_cm || []).join(', '));
      }
      if (!silent) {
        message.success('تنظیمات دسته‌بندی، زیرگروه، نمایش در سایت و قیمت‌گذاری ذخیره شد و با افزونه وردپرس همگام است.');
      }
      return true;
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ تنظیمات ناموفق بود.'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runFullSiteSync = async () => {
    const saved = await save(true);
    if (!saved) return;
    stopSyncRef.current = false;
    setSyncingAll(true);
    let page = 1;
    let totals = { created: 0, updated: 0, hidden: 0, skipped: 0, failed: 0 };
    setSyncProgress({
      visible: true, percent: 2, status: 'active',
      text: 'در حال شروع همگام‌سازی کامل با فروشگاه...', ...totals,
    });
    try {
      while (!stopSyncRef.current) {
        const res = await call({ action: 'sync_products_batch', id: connectionId, page, limit: 10 });
        totals = {
          created: totals.created + Number(res.created || 0),
          updated: totals.updated + Number(res.updated || 0),
          hidden: totals.hidden + Number(res.hidden || 0),
          skipped: totals.skipped + Number(res.skipped || 0),
          failed: totals.failed + (Array.isArray(res.failed) ? res.failed.length : 0),
        };
        const totalPages = Math.max(1, Number(res.totalPages || 1));
        const pct = Math.min(100, Math.round((page / totalPages) * 100));
        setSyncProgress({
          visible: true,
          percent: pct,
          status: res.hasMore ? 'active' : totals.failed > 0 ? 'exception' : 'success',
          text: res.hasMore
            ? `در حال همگام‌سازی دسته ${page} از ${totalPages} (کل محصولات: ${res.total || 0})...`
            : `همگام‌سازی کامل با موفقیت انجام شد (${res.total || 0} محصول بررسی شد).`,
          ...totals,
        });
        if (!res.hasMore) break;
        page += 1;
      }
      if (stopSyncRef.current) {
        setSyncProgress((prev) => ({ ...prev, status: 'normal', text: 'همگام‌سازی توسط کاربر متوقف شد.' }));
        message.info('همگام‌سازی توسط شما متوقف شد.');
      } else if (totals.failed > 0) {
        message.warning(`همگام‌سازی انجام شد؛ ${totals.failed} محصول خطا داشت.`);
      } else {
        message.success('همگام‌سازی کامل دسته‌ها، زیرگروه‌ها، لیست قیمت‌ها و وضعیت نمایش روی فروشگاه تکمیل شد.');
      }
    } catch (error) {
      setSyncProgress((prev) => ({ ...prev, status: 'exception', text: toFaErrorMessage(error, 'همگام‌سازی ناموفق بود.') }));
      message.error(toFaErrorMessage(error, 'همگام‌سازی گروهی با فروشگاه ناموفق بود.'));
    } finally {
      setSyncingAll(false);
    }
  };

  if (loading) return <div className="py-10 text-center"><Spin /></div>;

  const priceLists = meta?.price_lists || [];
  const productById = new Map((meta?.products || []).map((p) => [p.id, p]));
  const treeRows: TreeRow[] = [];
  for (const cat of meta?.category_tree || []) {
    treeRows.push({ rowKey: `cat:${cat.key}`, kind: 'category', key: cat.key, label: cat.label, count: cat.count });
    for (const sub of cat.subgroups || []) {
      treeRows.push({ rowKey: `sub:${sub.full_key}`, kind: 'subgroup', key: sub.full_key, parentKey: cat.key, label: sub.label, count: sub.count });
    }
  }

  const toggleVisibility = (row: TreeRow, visible: boolean) => {
    if (row.kind === 'category') {
      setConfig((c) => {
        const set = new Set(c.excluded_categories || []);
        if (visible) set.delete(row.key);
        else set.add(row.key);
        return { ...c, excluded_categories: [...set] };
      });
    } else {
      setConfig((c) => {
        const set = new Set(c.excluded_subgroups || []);
        if (visible) set.delete(row.key);
        else set.add(row.key);
        return { ...c, excluded_subgroups: [...set] };
      });
    }
  };

  const updateScopePolicy = <K extends keyof ScopePolicyOverrides>(
    row: TreeRow,
    field: K,
    val: ScopePolicyOverrides[K] | null
  ) => {
    setConfig((c) => {
      const targetKey = row.kind === 'category' ? 'category_policies' : 'subgroup_policies';
      const nextMap = { ...(c[targetKey] || {}) };
      const current = { ...(nextMap[row.key] || {}) };
      if (val === null || val === undefined) delete current[field];
      else current[field] = val;
      if (Object.keys(current).length) nextMap[row.key] = current;
      else delete nextMap[row.key];
      return { ...c, [targetKey]: nextMap };
    });
  };

  return (
    <div className="space-y-4" dir="rtl">
      <Alert
        type="info"
        showIcon
        message={`تنظیمات مشترک تازه‌سیستم و افزونه رسمی وردپرس (${(meta?.total_products ?? meta?.products.length ?? 0).toLocaleString('fa-IR')} محصول فعال)`}
        description="تنظیمات هر سطح از سطح بالاتر ارث‌بری می‌کند (پیش‌فرض فروشگاه ← دسته ← زیرگروه ← تک‌محصول در صفحه خود کالا). نمایش، موجودی صفر و پرداخت اقساطی در تمام سطوح قابل کنترل است."
      />

      <Card size="small" title="۱. تنظیمات پیش‌فرض کل فروشگاه">
        <Space direction="vertical" className="w-full" size="middle">
          <RuleEditor
            rule={config.default_pricing}
            priceLists={priceLists}
            onChange={(next) => setConfig((c) => ({ ...c, default_pricing: next || emptyRule() }))}
          />
          <Space wrap size="large">
            <Space>
              <Switch
                size="small"
                checked={config.default_policy?.allow_zero_stock ?? true}
                onChange={(checked) => setConfig((c) => ({
                  ...c, default_policy: { ...c.default_policy, allow_zero_stock: checked },
                }))}
              />
              <Typography.Text>موجود بودن کالا با موجودی صفر (مناسب کارهای چاپی/سفارشی)</Typography.Text>
            </Space>
            <Space>
              <Switch
                size="small"
                checked={config.default_policy?.bnpl_enabled ?? true}
                onChange={(checked) => setConfig((c) => ({
                  ...c, default_policy: { ...c.default_policy, bnpl_enabled: checked },
                }))}
              />
              <Typography.Text>پرداخت اقساطی پیش‌فرض (دیجی‌پی، اسنپ‌پی، ترب‌پی، سلام‌پی)</Typography.Text>
            </Space>
          </Space>
        </Space>
      </Card>

      <Card size="small" title="۲. مدیریت نمایش، موجودی صفر، اقساطی و لیست قیمت دسته‌بندی‌ها و زیرگروه‌ها">
        <Table<TreeRow>
          size="small"
          pagination={{ pageSize: 15, showSizeChanger: false }}
          rowKey="rowKey"
          scroll={{ x: 860 }}
          locale={{ emptyText: 'دسته‌بندی فعالی یافت نشد.' }}
          dataSource={treeRows}
          columns={[
            {
              title: 'دسته / زیرگروه',
              width: 220,
              render: (_, row) => row.kind === 'category'
                ? <Space><Tag color="blue">{row.label}</Tag><Typography.Text type="secondary">({row.count})</Typography.Text></Space>
                : <Space className="pr-5"><Typography.Text type="secondary">↳</Typography.Text><Tag>{row.label}</Tag><Typography.Text type="secondary">({row.count})</Typography.Text></Space>,
            },
            {
              title: 'نمایش',
              width: 90,
              render: (_, row) => {
                const parentHidden = row.parentKey ? (config.excluded_categories || []).includes(row.parentKey) : false;
                const isExcluded = row.kind === 'category'
                  ? (config.excluded_categories || []).includes(row.key)
                  : parentHidden || (config.excluded_subgroups || []).includes(row.key);
                return (
                  <Switch
                    size="small"
                    checked={!isExcluded}
                    disabled={row.kind === 'subgroup' && parentHidden}
                    checkedChildren="فعال"
                    unCheckedChildren="مخفی"
                    onChange={(checked) => toggleVisibility(row, checked)}
                  />
                );
              },
            },
            {
              title: 'موجودی صفر',
              width: 125,
              render: (_, row) => {
                const pol = row.kind === 'category'
                  ? config.category_policies?.[row.key]
                  : config.subgroup_policies?.[row.key];
                return (
                  <Select
                    size="small"
                    style={{ width: 115 }}
                    value={triSelectVal(pol?.allow_zero_stock)}
                    options={[
                      { value: 'inherit', label: 'ارث‌بری' },
                      { value: 'true', label: 'موجود' },
                      { value: 'false', label: 'طبق انبار' },
                    ]}
                    onChange={(v) => updateScopePolicy(row, 'allow_zero_stock', parseTriVal(v))}
                  />
                );
              },
            },
            {
              title: 'اقساطی (BNPL)',
              width: 115,
              render: (_, row) => {
                const pol = row.kind === 'category'
                  ? config.category_policies?.[row.key]
                  : config.subgroup_policies?.[row.key];
                return (
                  <Select
                    size="small"
                    style={{ width: 105 }}
                    value={triSelectVal(pol?.bnpl_enabled)}
                    options={[
                      { value: 'inherit', label: 'ارث‌بری' },
                      { value: 'true', label: 'فعال' },
                      { value: 'false', label: 'غیرفعال' },
                    ]}
                    onChange={(v) => updateScopePolicy(row, 'bnpl_enabled', parseTriVal(v))}
                  />
                );
              },
            },
            {
              title: 'چاپ',
              width: 115,
              render: (_, row) => {
                const pol = row.kind === 'category'
                  ? config.category_policies?.[row.key]
                  : config.subgroup_policies?.[row.key];
                return (
                  <Select
                    size="small"
                    style={{ width: 105 }}
                    value={triSelectVal(pol?.print_enabled)}
                    options={[
                      { value: 'inherit', label: 'ارث‌بری' },
                      { value: 'true', label: 'چاپ فعال' },
                      { value: 'false', label: 'چاپ خاموش' },
                    ]}
                    onChange={(v) => updateScopePolicy(row, 'print_enabled', parseTriVal(v))}
                  />
                );
              },
            },
            {
              title: 'نوع چاپ',
              width: 125,
              render: (_, row) => {
                const pol = row.kind === 'category'
                  ? config.category_policies?.[row.key]
                  : config.subgroup_policies?.[row.key];
                return (
                  <Select
                    size="small"
                    style={{ width: 115 }}
                    value={pol?.print_mode || 'inherit'}
                    options={[
                      { value: 'inherit', label: 'ارث‌بری' },
                      { value: 'auto', label: 'خودکار' },
                      { value: 'roll_meter', label: 'متری/رول' },
                      { value: 'tiered_offset', label: 'تیراژی/افست' },
                    ]}
                    onChange={(v) => updateScopePolicy(row, 'print_mode', v === 'inherit' ? null : (v as PrintMode))}
                  />
                );
              },
            },
            {
              title: 'منبع قیمت / لیست قیمت',
              render: (_, row) => {
                const currentRule = row.kind === 'category'
                  ? (config.category_rules[row.key] || null)
                  : (config.subgroup_rules[row.key] || null);
                return (
                  <RuleEditor
                    rule={currentRule}
                    allowInherit
                    priceLists={priceLists}
                    onChange={(next) => {
                      if (row.kind === 'category') {
                        setConfig((c) => {
                          const map = { ...c.category_rules };
                          if (next) map[row.key] = next;
                          else delete map[row.key];
                          return { ...c, category_rules: map };
                        });
                      } else {
                        setConfig((c) => {
                          const map = { ...c.subgroup_rules };
                          if (next) map[row.key] = next;
                          else delete map[row.key];
                          return { ...c, subgroup_rules: map };
                        });
                      }
                    }}
                  />
                );
              },
            },
          ]}
        />
      </Card>

      <Card size="small" title="۳. قانون قیمت اختصاصی برای تک‌محصول">
        <Space wrap className="mb-3">
          <Select
            style={{ minWidth: 280 }}
            showSearch
            optionFilterProp="label"
            placeholder="جستجو و انتخاب محصول"
            value={newProductId || undefined}
            options={(meta?.products || [])
              .filter((p) => !config.product_rules[p.id])
              .map((p) => ({ value: p.id, label: `${p.name}${p.sku ? ` (${p.sku})` : ''}` }))}
            onChange={setNewProductId}
          />
          <Button
            icon={<PlusOutlined />}
            disabled={!newProductId}
            onClick={() => {
              if (!newProductId) return;
              setConfig((c) => ({ ...c, product_rules: { ...c.product_rules, [newProductId]: emptyRule() } }));
              setNewProductId('');
            }}
          >
            افزودن قانون محصول
          </Button>
        </Space>
        <Table
          size="small"
          pagination={false}
          rowKey="productId"
          locale={{ emptyText: 'قانون اختصاصی برای محصولی تعریف نشده است.' }}
          dataSource={Object.entries(config.product_rules).map(([productId, rule]) => ({ productId, rule }))}
          columns={[
            {
              title: 'محصول',
              width: 200,
              render: (_, row) => {
                const prod = productById.get(row.productId);
                return prod ? `${prod.name}${prod.main_unit ? ` (${prod.main_unit})` : ''}` : 'محصول انتخاب‌شده';
              },
            },
            {
              title: 'تنظیم منبع قیمت',
              render: (_, row) => (
                <RuleEditor
                  rule={row.rule}
                  priceLists={priceLists}
                  onChange={(next) => setConfig((c) => ({ ...c, product_rules: { ...c.product_rules, [row.productId]: next || emptyRule() } }))}
                />
              ),
            },
            {
              title: 'حذف',
              width: 70,
              render: (_, row) => (
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setConfig((c) => {
                    const next = { ...c.product_rules };
                    delete next[row.productId];
                    return { ...c, product_rules: next };
                  })}
                />
              ),
            },
          ]}
        />
      </Card>

      <Card size="small" title="۴. ماژول تخصصی چاپ و تبلیغات (سبک چاپیروس)">
        <Space direction="vertical" className="w-full" size="middle">
          <Space wrap>
            <Switch
              checked={config.default_policy?.print_enabled ?? config.enabled_modules.print}
              onChange={(checked) => setConfig((c) => ({
                ...c,
                enabled_modules: { ...c.enabled_modules, print: checked },
                default_policy: { ...c.default_policy, print_enabled: checked },
              }))}
            />
            <Typography.Text strong>فعال پیش‌فرض برای کل فروشگاه</Typography.Text>
            <Typography.Text type="secondary">(اگر می‌خواهید فقط در دسته‌ها یا محصولات چاپی فعال باشد، این گزینه را خاموش بگذارید و در جدول بالا «چاپ فعال» را انتخاب کنید)</Typography.Text>
          </Space>

          <Divider className="my-2" />
          <Space wrap size="middle">
            <div>
              <Typography.Text className="block mb-1">حالت پیش‌فرض فرم چاپ:</Typography.Text>
              <Select
                style={{ width: 200 }}
                value={config.default_policy?.print_mode || 'auto'}
                options={[
                  { value: 'auto', label: 'تشخیص خودکار بر اساس واحد' },
                  { value: 'roll_meter', label: 'متری / رول (بنر، استیکر)' },
                  { value: 'tiered_offset', label: 'تیراژی / افست (فرم عمومی)' },
                ]}
                onChange={(val) => setConfig((c) => ({
                  ...c, default_policy: { ...c.default_policy, print_mode: val as PrintMode },
                }))}
              />
            </div>
            <div>
              <Typography.Text className="block mb-1">عرض رول‌های موجود (سانتی‌متر، با ویرگول):</Typography.Text>
              <Input
                dir="ltr"
                style={{ width: 220 }}
                value={rollsText}
                onChange={(e) => setRollsText(e.target.value)}
                placeholder="100, 120, 150, 220, 320"
              />
            </div>
            <div>
              <Typography.Text className="block mb-1">حداقل متراژ (مترمربع):</Typography.Text>
              <InputNumber
                min={0.1}
                max={50}
                step={0.1}
                value={config.print_defaults.min_area_sqm}
                onChange={(val) => setConfig((c) => ({
                  ...c, print_defaults: { ...c.print_defaults, min_area_sqm: Number(val) || 1 },
                }))}
              />
            </div>
            <div>
              <Typography.Text className="block mb-1">سقف آپلود فایل (مگابایت):</Typography.Text>
              <InputNumber
                min={5}
                max={500}
                value={config.print_defaults.max_upload_mb}
                onChange={(val) => setConfig((c) => ({
                  ...c, print_defaults: { ...c.print_defaults, max_upload_mb: Number(val) || 100 },
                }))}
              />
            </div>
          </Space>
          <Space wrap size="large">
            <Space>
              <Switch
                checked={config.print_defaults.allow_rotate}
                onChange={(checked) => setConfig((c) => ({
                  ...c, print_defaults: { ...c.print_defaults, allow_rotate: checked },
                }))}
              />
              <Typography.Text>بهینه‌سازی خودکار چرخش ۹۰ درجه برای کمترین پرت رول</Typography.Text>
            </Space>
            <Space>
              <Switch
                checked={config.print_defaults.allow_pay_after_approval}
                onChange={(checked) => setConfig((c) => ({
                  ...c,
                  print_defaults: { ...c.print_defaults, allow_pay_after_approval: checked },
                  default_policy: { ...c.default_policy, pay_after_approval: checked },
                }))}
              />
              <Typography.Text>فعال‌سازی «ثبت سفارش و پرداخت پس از تأیید فایل»</Typography.Text>
            </Space>
          </Space>

          <WooPrintAddonsEditor
            addonGroups={config.print_defaults.addon_groups || []}
            deliveryTiers={config.default_policy.delivery_tiers || []}
            onChangeAddons={(addon_groups) => setConfig((c) => ({
              ...c, print_defaults: { ...c.print_defaults, addon_groups },
            }))}
            onChangeTiers={(delivery_tiers) => setConfig((c) => ({
              ...c, default_policy: { ...c.default_policy, delivery_tiers },
            }))}
          />
        </Space>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="۵. ورود با موبایل (OTP) و اتصال به پنل مشتری" className="h-full">
            <Space direction="vertical" className="w-full" size="middle">
              <Space>
                <Switch
                  checked={config.mobile_otp?.enabled ?? false}
                  onChange={(checked) => setConfig((c) => ({
                    ...c, mobile_otp: { ...c.mobile_otp, enabled: checked },
                  }))}
                />
                <Typography.Text strong>فعال‌سازی ورود و ثبت‌نام با شماره موبایل (از سامانه پیامکی سازمان)</Typography.Text>
              </Space>
              <Typography.Text type="secondary" className="text-xs block">
                کد تأیید از سامانه پیامکی و شارژ پیامک همین سازمان ارسال می‌شود و مشتری با شماره موبایل به پروندهٔ مشتری خودش در تازه‌سیستم وصل می‌گردد.
              </Typography.Text>
              <Space>
                <Switch
                  disabled={!config.mobile_otp?.enabled}
                  checked={config.mobile_otp?.required_for_checkout ?? false}
                  onChange={(checked) => setConfig((c) => ({
                    ...c, mobile_otp: { ...c.mobile_otp, required_for_checkout: checked },
                  }))}
                />
                <Typography.Text>تأیید شماره موبایل هنگام ثبت نهایی سفارش در تسویه‌حساب الزامی باشد</Typography.Text>
              </Space>
              <div>
                <Typography.Text className="block mb-1 text-xs font-semibold">آدرس پنل جامع مشتری در تازه‌سیستم (اختیاری):</Typography.Text>
                <Input
                  dir="ltr"
                  value={config.mobile_otp?.customer_portal_url || ''}
                  placeholder="https://kalam.tazesystem.ir/portal"
                  onChange={(e) => setConfig((c) => ({
                    ...c, mobile_otp: { ...c.mobile_otp, customer_portal_url: e.target.value },
                  }))}
                />
              </div>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="۶. دستیار هوشمند فروش و پاسخگویی روی سایت (AI Widget)" className="h-full">
            <Space direction="vertical" className="w-full" size="middle">
              <Space>
                <Switch
                  checked={config.ai_widget?.enabled ?? false}
                  onChange={(checked) => setConfig((c) => ({
                    ...c, ai_widget: { ...c.ai_widget, enabled: checked },
                  }))}
                />
                <Typography.Text strong>نمایش دستیار هوشمند تازه‌سیستم در سایت</Typography.Text>
              </Space>
              <Row gutter={[8, 8]}>
                <Col xs={24} sm={12}>
                  <Typography.Text className="block mb-1 text-xs font-semibold">ایجنت پاسخگو:</Typography.Text>
                  <Select
                    className="w-full"
                    disabled={!config.ai_widget?.enabled}
                    value={config.ai_widget?.agent_key || 'customer_response'}
                    options={[
                      { value: 'customer_response', label: 'ایجنت پاسخگویی مشتری (پیشنهادی)' },
                      { value: 'sales_leads', label: 'ایجنت فروش و سرنخ' },
                    ]}
                    onChange={(v) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, agent_key: v as 'customer_response' | 'sales_leads' },
                    }))}
                  />
                </Col>
                <Col xs={24} sm={12}>
                  <Typography.Text className="block mb-1 text-xs font-semibold">شماره تماس سریع (دکمه تماس کنار چت):</Typography.Text>
                  <Input
                    dir="ltr"
                    disabled={!config.ai_widget?.enabled}
                    value={config.ai_widget?.contact_phone || ''}
                    placeholder="02188000000"
                    onChange={(e) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, contact_phone: e.target.value },
                    }))}
                  />
                </Col>
              </Row>
              <Space wrap size="middle">
                <Space>
                  <Switch
                    size="small"
                    disabled={!config.ai_widget?.enabled}
                    checked={config.ai_widget?.show_floating_dock ?? true}
                    onChange={(checked) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, show_floating_dock: checked },
                    }))}
                  />
                  <Typography.Text className="text-xs">داک شناور تماس + گفتگو</Typography.Text>
                </Space>
                <Space>
                  <Switch
                    size="small"
                    disabled={!config.ai_widget?.enabled}
                    checked={config.ai_widget?.show_shop_composer ?? true}
                    onChange={(checked) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, show_shop_composer: checked },
                    }))}
                  />
                  <Typography.Text className="text-xs">کامپوزر بالای فروشگاه و دسته‌ها</Typography.Text>
                </Space>
                <Space>
                  <Switch
                    size="small"
                    disabled={!config.ai_widget?.enabled}
                    checked={config.ai_widget?.allow_order_creation ?? true}
                    onChange={(checked) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, allow_order_creation: checked },
                    }))}
                  />
                  <Typography.Text className="text-xs">ثبت سفارش واقعی از چت</Typography.Text>
                </Space>
                <Space>
                  <Switch
                    size="small"
                    disabled={!config.ai_widget?.enabled}
                    checked={config.ai_widget?.include_sales_policy ?? true}
                    onChange={(checked) => setConfig((c) => ({
                      ...c, ai_widget: { ...c.ai_widget, include_sales_policy: checked },
                    }))}
                  />
                  <Typography.Text className="text-xs">ترکیب راهنمای ایجنت فروش</Typography.Text>
                </Space>
              </Space>
              <Input
                disabled={!config.ai_widget?.enabled}
                value={config.ai_widget?.welcome_message || ''}
                placeholder="پیام خوش‌آمدگویی دستیار هوشمند (اختیاری)..."
                onChange={(e) => setConfig((c) => ({
                  ...c, ai_widget: { ...c.ai_widget, welcome_message: e.target.value },
                }))}
              />
            </Space>
          </Card>
        </Col>
      </Row>

      {syncProgress.visible && (
        <Card size="small" className="border-blue-200">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Typography.Text strong>{syncProgress.text}</Typography.Text>
              {syncingAll && (
                <Button size="small" danger icon={<StopOutlined />} onClick={() => { stopSyncRef.current = true; }}>
                  توقف
                </Button>
              )}
            </div>
            <Progress percent={syncProgress.percent} status={syncProgress.status} />
            <Space wrap size="middle" className="text-xs">
              <Tag color="green">ایجادشده: {syncProgress.created}</Tag>
              <Tag color="blue">به‌روزشده: {syncProgress.updated}</Tag>
              <Tag color="orange">مخفی‌شده در سایت: {syncProgress.hidden}</Tag>
              <Tag>ردشده (غیرفعال): {syncProgress.skipped}</Tag>
              {syncProgress.failed > 0 && <Tag color="red">خطا: {syncProgress.failed}</Tag>}
            </Space>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button icon={<SaveOutlined />} loading={saving} disabled={syncingAll} onClick={() => void save(false)}>
          ذخیرهٔ تنظیمات مشترک
        </Button>
        <Button type="primary" icon={<CloudSyncOutlined />} loading={syncingAll} disabled={saving} onClick={() => void runFullSiteSync()}>
          ذخیره و همگام‌سازی کامل با فروشگاه
        </Button>
      </div>
    </div>
  );
};

export default WooCommercePricingConfigTab;
