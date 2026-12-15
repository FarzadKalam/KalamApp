import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Card, Col, Divider, Input, InputNumber, Row, Select, Space, Spin, Tag, Typography } from 'antd';
import { CloudUploadOutlined, SaveOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

type PricingMode = 'default' | 'single_price_list' | 'customer_roles' | 'product_options';
type PricingRule = {
  mode: PricingMode;
  price_list_id?: string | null;
  role_price_lists?: Record<string, string>;
  option_price_list_ids?: string[];
};

type PrintMode = 'auto' | 'roll_meter' | 'tiered_offset';

type ScopePolicy = {
  site_visible?: boolean | null;
  allow_zero_stock?: boolean | null;
  bnpl_enabled?: boolean | null;
  pay_after_approval?: boolean | null;
  preflight_enabled?: boolean | null;
  roll_widths_cm?: number[] | null;
  min_area_sqm?: number | null;
  print_enabled?: boolean | null;
  print_mode?: PrintMode | null;
};

type EffectivePolicy = {
  site_visible: boolean;
  allow_zero_stock: boolean;
  bnpl_enabled: boolean;
  pay_after_approval: boolean;
  preflight_enabled: boolean;
  roll_widths_cm: number[];
  min_area_sqm: number;
  print_enabled: boolean;
  print_mode: PrintMode;
  sources: Record<string, 'product' | 'subgroup' | 'category' | 'default'>;
};

type SettingsPayload = {
  stores: Array<{ id: string; name: string }>;
  connectionId: string | null;
  printModuleEnabled?: boolean;
  categoryLabel?: string;
  subgroupLabel?: string;
  pricingRule?: PricingRule | null;
  effectivePricingRule?: PricingRule;
  policyOverride?: ScopePolicy;
  effectivePolicy?: EffectivePolicy;
  inheritedPolicy?: EffectivePolicy;
  priceLists?: Array<{ id: string; name: string; has_price: boolean; price: number | null }>;
};

const sourceLabels: Record<string, string> = {
  product: 'اختصاصی محصول',
  subgroup: 'ارث‌بری از زیرگروه',
  category: 'ارث‌بری از دسته',
  default: 'پیش‌فرض فروشگاه',
};

const modeOptions: Array<{ value: string; label: string }> = [
  { value: '__inherit__', label: 'ارث‌بری از دسته / زیرگروه' },
  { value: 'default', label: 'قیمت پیش‌فرض محصول' },
  { value: 'single_price_list', label: 'یک لیست قیمت مشخص' },
  { value: 'customer_roles', label: 'تفکیک گروه مشتری (عادی / همکار)' },
  { value: 'product_options', label: 'چند تعرفه قابل انتخاب روی صفحه محصول' },
];

const triValue = (v?: boolean | null) => (v === true ? 'true' : v === false ? 'false' : 'inherit');
const fromTri = (v: string): boolean | null => (v === 'true' ? true : v === 'false' ? false : null);

async function callConnector(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('external-connectors', { body });
  if (error) {
    const payload = await error.context?.json?.().catch(() => null);
    throw new Error(payload?.message || 'ارتباط با سرویس اتصال ناموفق بود.');
  }
  if (data?.error) throw new Error(data.message || 'عملیات اتصال ناموفق بود.');
  return data;
}

type Props = {
  orgId: string;
  productId: string;
  canEdit: boolean;
};

const ProductWooSettingsCard: React.FC<Props> = ({ orgId, productId, canEdit }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [storeId, setStoreId] = useState<string>('');
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [pricingRule, setPricingRule] = useState<PricingRule | null>(null);
  const [policy, setPolicy] = useState<ScopePolicy>({});
  const [rollsInput, setRollsInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const load = useCallback(async (targetStoreId?: string) => {
    if (!orgId || !productId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = (await callConnector({
        action: 'get_product_woo_settings',
        orgId,
        localId: productId,
        id: targetStoreId ?? storeId,
      })) as SettingsPayload;
      setData(res);
      if (res.connectionId) setStoreId(res.connectionId);
      setPricingRule(res.pricingRule || null);
      const ov = res.policyOverride || {};
      setPolicy(ov);
      setRollsInput(Array.isArray(ov.roll_widths_cm) && ov.roll_widths_cm.length ? ov.roll_widths_cm.join(', ') : '');
    } catch (err) {
      setErrorMsg(toFaErrorMessage(err, 'بارگذاری تنظیمات فروشگاهی محصول ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [orgId, productId, storeId]);

  useEffect(() => { void load(); }, [orgId, productId]);

  const handleSave = async (pushNow: boolean) => {
    if (!data?.connectionId) return;
    if (pushNow) setPushing(true);
    else setSaving(true);
    try {
      const parsedRolls = rollsInput.trim()
        ? rollsInput.split(/[,،\s]+/).map((v) => Math.round(Number(v))).filter((v) => Number.isFinite(v) && v >= 10 && v <= 1000)
        : null;
      const nextPolicy: ScopePolicy = {
        ...policy,
        roll_widths_cm: parsedRolls && parsedRolls.length ? parsedRolls : null,
      };
      await callConnector({
        action: 'save_product_woo_settings',
        orgId,
        localId: productId,
        id: data.connectionId,
        pricingRule,
        policyOverride: nextPolicy,
        pushNow,
      });
      message.success(pushNow
        ? 'تنظیمات اختصاصی این محصول ذخیره شد و بلافاصله روی فروشگاه اعمال گردید.'
        : 'تنظیمات اختصاصی فروشگاهی این محصول ذخیره شد.');
      await load(data.connectionId);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'ذخیره تنظیمات فروشگاهی محصول ناموفق بود.'));
    } finally {
      setSaving(false);
      setPushing(false);
    }
  };

  if (loading) {
    return <Card size="small" className="mt-4" title="تنظیمات فروش و نمایش این محصول در فروشگاه ووکامرس"><div className="py-6 text-center"><Spin /></div></Card>;
  }

  if (errorMsg) {
    return <Card size="small" className="mt-4" title="تنظیمات فروش و نمایش این محصول در فروشگاه ووکامرس"><Alert type="warning" showIcon message={errorMsg} /></Card>;
  }

  if (!data?.stores?.length || !data.connectionId) {
    return null;
  }

  const inh = data.inheritedPolicy;
  const eff = data.effectivePolicy;
  const effectivePrintPreview = policy.print_enabled !== undefined && policy.print_enabled !== null
    ? policy.print_enabled
    : Boolean(eff?.print_enabled);
  const priceListOptions = [
    { value: 'default', label: 'قیمت پیش‌فرض محصول' },
    ...(data.priceLists || []).map((pl) => ({
      value: pl.id,
      label: pl.has_price && pl.price !== null
        ? `${pl.name} (${pl.price.toLocaleString('fa-IR')})`
        : `${pl.name} (بدون قیمت برای این کالا)`,
    })),
  ];

  const triOptions = (inheritedVal: boolean | undefined, onLabel = 'فعال', offLabel = 'غیرفعال') => [
    { value: 'inherit', label: `ارث‌بری (فعلاً: ${inheritedVal ? onLabel : offLabel})` },
    { value: 'true', label: onLabel },
    { value: 'false', label: offLabel },
  ];

  return (
    <Card
      size="small"
      className="mt-4"
      title={
        <Space wrap>
          <span>تنظیمات فروشگاهی اختصاصی این محصول (زیرلایه دسته و زیرگروه)</span>
          {data.categoryLabel && <Tag color="blue">{data.categoryLabel}{data.subgroupLabel ? ` / ${data.subgroupLabel}` : ''}</Tag>}
        </Space>
      }
      extra={
        data.stores.length > 1 ? (
          <Select
            size="small"
            style={{ minWidth: 160 }}
            value={storeId}
            options={data.stores.map((s) => ({ value: s.id, label: s.name }))}
            onChange={(val) => { setStoreId(val); void load(val); }}
          />
        ) : null
      }
    >
      <div dir="rtl" className="space-y-4">
        {eff && (
          <Space wrap size="small">
            <Typography.Text type="secondary">وضعیت نهایی اعمال‌شده:</Typography.Text>
            <Tag color={eff.site_visible ? 'green' : 'default'}>
              نمایش در سایت: {eff.site_visible ? 'فعال' : 'مخفی'} ({sourceLabels[eff.sources.site_visible]})
            </Tag>
            <Tag color={eff.allow_zero_stock ? 'cyan' : 'orange'}>
              موجودی صفر: {eff.allow_zero_stock ? 'قابل سفارش' : 'بر اساس انبار'} ({sourceLabels[eff.sources.allow_zero_stock]})
            </Tag>
            <Tag color={eff.bnpl_enabled ? 'purple' : 'default'}>
              پرداخت اقساطی: {eff.bnpl_enabled ? 'فعال' : 'غیرفعال'} ({sourceLabels[eff.sources.bnpl_enabled]})
            </Tag>
          </Space>
        )}

        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} md={6}>
            <Typography.Text className="block mb-1 text-xs font-semibold">نمایش در سایت</Typography.Text>
            <Select
              className="w-full"
              disabled={!canEdit}
              value={triValue(policy.site_visible)}
              options={triOptions(inh?.site_visible, 'نمایش داده شود', 'مخفی (پیش‌نویس)')}
              onChange={(v) => setPolicy((p) => ({ ...p, site_visible: fromTri(v) }))}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Typography.Text className="block mb-1 text-xs font-semibold">موجود بودن با موجودی صفر</Typography.Text>
            <Select
              className="w-full"
              disabled={!canEdit}
              value={triValue(policy.allow_zero_stock)}
              options={triOptions(inh?.allow_zero_stock, 'موجود (سفارشی)', 'بر اساس انبار')}
              onChange={(v) => setPolicy((p) => ({ ...p, allow_zero_stock: fromTri(v) }))}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Typography.Text className="block mb-1 text-xs font-semibold">پرداخت اقساطی (دیجی‌پی / اسنپ‌پی / ترب‌پی)</Typography.Text>
            <Select
              className="w-full"
              disabled={!canEdit}
              value={triValue(policy.bnpl_enabled)}
              options={triOptions(inh?.bnpl_enabled, 'فعال', 'غیرفعال')}
              onChange={(v) => setPolicy((p) => ({ ...p, bnpl_enabled: fromTri(v) }))}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Typography.Text className="block mb-1 text-xs font-semibold">ثبت و پرداخت پس از تأیید فایل</Typography.Text>
            <Select
              className="w-full"
              disabled={!canEdit}
              value={triValue(policy.pay_after_approval)}
              options={triOptions(inh?.pay_after_approval, 'فعال', 'غیرفعال')}
              onChange={(v) => setPolicy((p) => ({ ...p, pay_after_approval: fromTri(v) }))}
            />
          </Col>
        </Row>

        <Divider className="my-2" />

        <Row gutter={[12, 12]}>
          <Col xs={24} md={12}>
            <Typography.Text className="block mb-1 text-xs font-semibold">منبع قیمت / لیست قیمت این محصول</Typography.Text>
            <Space direction="vertical" className="w-full" size="small">
              <Select
                className="w-full"
                disabled={!canEdit}
                value={pricingRule ? pricingRule.mode : '__inherit__'}
                options={modeOptions}
                onChange={(val) => {
                  if (val === '__inherit__') setPricingRule(null);
                  else setPricingRule({ mode: val as PricingMode, price_list_id: null, role_price_lists: {}, option_price_list_ids: [] });
                }}
              />
              {pricingRule?.mode === 'single_price_list' && (
                <Select
                  className="w-full"
                  disabled={!canEdit}
                  placeholder="انتخاب لیست قیمت"
                  value={pricingRule.price_list_id || undefined}
                  options={priceListOptions.filter((o) => o.value !== 'default')}
                  onChange={(price_list_id) => setPricingRule({ ...pricingRule, price_list_id })}
                />
              )}
              {pricingRule?.mode === 'customer_roles' && (
                <Space wrap>
                  <Select
                    style={{ minWidth: 180 }}
                    disabled={!canEdit}
                    placeholder="مشتری عادی"
                    value={pricingRule.role_price_lists?.customer || 'default'}
                    options={priceListOptions}
                    onChange={(v) => setPricingRule({ ...pricingRule, role_price_lists: { ...(pricingRule.role_price_lists || {}), customer: v } })}
                  />
                  <Select
                    style={{ minWidth: 180 }}
                    disabled={!canEdit}
                    placeholder="همکار / نماینده"
                    value={pricingRule.role_price_lists?.wholesale_customer || 'default'}
                    options={priceListOptions}
                    onChange={(v) => setPricingRule({ ...pricingRule, role_price_lists: { ...(pricingRule.role_price_lists || {}), wholesale_customer: v } })}
                  />
                </Space>
              )}
              {pricingRule?.mode === 'product_options' && (
                <Select
                  mode="multiple"
                  className="w-full"
                  disabled={!canEdit}
                  placeholder="انتخاب تعرفه‌های قابل نمایش در صفحه این محصول"
                  value={pricingRule.option_price_list_ids || []}
                  options={priceListOptions}
                  onChange={(option_price_list_ids) => setPricingRule({ ...pricingRule, option_price_list_ids })}
                />
              )}
            </Space>
          </Col>

          <Col xs={24}>
            <Typography.Text className="block mb-1 text-xs font-semibold">
              پیکربندی تخصصی چاپ و تبلیغات این محصول (خالی = ارث‌بری)
              {effectivePrintPreview ? (
                <Tag color="geekblue" className="mr-2">چاپ فعال ({(policy.print_mode || eff?.print_mode) === 'roll_meter' ? 'متری/رول' : (policy.print_mode || eff?.print_mode) === 'tiered_offset' ? 'تیراژی/افست' : 'خودکار'})</Tag>
              ) : (
                <Tag className="mr-2">چاپ غیرفعال برای این محصول</Tag>
              )}
            </Typography.Text>
            <Row gutter={[8, 8]}>
              <Col xs={12} sm={6}>
                <Select
                  className="w-full"
                  disabled={!canEdit}
                  value={triValue(policy.print_enabled)}
                  options={triOptions(inh?.print_enabled, 'چاپ فعال', 'چاپ غیرفعال')}
                  onChange={(v) => setPolicy((p) => ({ ...p, print_enabled: fromTri(v) }))}
                />
              </Col>
              <Col xs={12} sm={6}>
                <Select
                  className="w-full"
                  disabled={!canEdit || !effectivePrintPreview}
                  value={policy.print_mode || 'inherit'}
                  options={[
                    { value: 'inherit', label: `ارث‌بری (${inh?.print_mode === 'roll_meter' ? 'متری' : inh?.print_mode === 'tiered_offset' ? 'تیراژی' : 'خودکار'})` },
                    { value: 'auto', label: 'تشخیص خودکار بر اساس واحد' },
                    { value: 'roll_meter', label: 'چاپ متری / رول (بنر، استیکر)' },
                    { value: 'tiered_offset', label: 'چاپ تیراژی / افست (فرم عمومی)' },
                  ]}
                  onChange={(v) => setPolicy((p) => ({ ...p, print_mode: v === 'inherit' ? null : (v as PrintMode) }))}
                />
              </Col>
              <Col xs={24} sm={5}>
                <Input
                  dir="ltr"
                  disabled={!canEdit || !effectivePrintPreview}
                  value={rollsInput}
                  onChange={(e) => setRollsInput(e.target.value)}
                  placeholder={`رول: ${(inh?.roll_widths_cm || []).join(', ')}`}
                />
              </Col>
              <Col xs={12} sm={3}>
                <InputNumber
                  className="w-full"
                  disabled={!canEdit || !effectivePrintPreview}
                  min={0.1}
                  max={100}
                  step={0.1}
                  value={policy.min_area_sqm ?? null}
                  placeholder={`${inh?.min_area_sqm ?? 1} م²`}
                  onChange={(v) => setPolicy((p) => ({ ...p, min_area_sqm: v === null ? null : Number(v) }))}
                />
              </Col>
              <Col xs={12} sm={4}>
                <Select
                  className="w-full"
                  disabled={!canEdit || !effectivePrintPreview}
                  value={triValue(policy.preflight_enabled)}
                  options={triOptions(inh?.preflight_enabled, 'Preflight فعال', 'بدون فایل')}
                  onChange={(v) => setPolicy((p) => ({ ...p, preflight_enabled: fromTri(v) }))}
                />
              </Col>
            </Row>
          </Col>
        </Row>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button icon={<SaveOutlined />} disabled={!canEdit || pushing} loading={saving} onClick={() => void handleSave(false)}>
            ذخیره تنظیمات محصول
          </Button>
          <Button type="primary" icon={<CloudUploadOutlined />} disabled={!canEdit || saving} loading={pushing} onClick={() => void handleSave(true)}>
            ذخیره و اعمال فوری روی فروشگاه
          </Button>
        </div>
      </div>
    </Card>
  );
};

export default ProductWooSettingsCard;
