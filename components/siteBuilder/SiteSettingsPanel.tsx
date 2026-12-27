import { Button, Card, Input, Select, Space, Switch, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons';
import { CARD_NETWORKS, type SocialNetwork } from '../../utils/digitalBusinessCard';
import type { SiteEntitlements, SiteSocialLink, TenantSiteConfig } from '../../utils/siteBuilderTypes';

type Props = {
  site: TenantSiteConfig;
  effectiveSlug: string;
  entitlements: SiteEntitlements;
  canPublish: boolean;
  onChange: (next: TenantSiteConfig) => void;
  onUnpublish: () => void;
  disabled?: boolean;
};

const networkOptions = Object.entries(CARD_NETWORKS).map(([value, def]) => ({
  value: value as SocialNetwork,
  label: def.label,
}));

export default function SiteSettingsPanel({
  site,
  effectiveSlug,
  entitlements,
  canPublish,
  onChange,
  onUnpublish,
  disabled = false,
}: Props) {
  const header = site.header_config;
  const footer = site.footer_config;
  const store = site.store_config;
  const seo = site.seo_defaults;
  const socials: SiteSocialLink[] = Array.isArray(footer.socials) ? footer.socials : [];

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Card size="small" title="هویت و نشانی سایت">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Input disabled={disabled} addonBefore="نام سایت" value={site.site_title} onChange={(e) => onChange({ ...site, site_title: e.target.value })} />
          <Input disabled={disabled} addonBefore="شعار کوتاه" value={site.tagline} onChange={(e) => onChange({ ...site, tagline: e.target.value })} />
          <div>
            <Input
              dir="ltr"
              disabled={disabled}
              addonBefore="/site/"
              placeholder={effectiveSlug || 'my-brand'}
              value={site.site_slug || ''}
              onChange={(e) => onChange({ ...site, site_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') || null })}
            />
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              اختیاری؛ فقط حروف کوچک انگلیسی، عدد و خط تیره. اگر خالی بماند از نامک سازمان استفاده می‌شود.
            </Typography.Text>
          </div>
        </Space>
      </Card>

      <Card size="small" title="هدر و دکمهٔ اقدام">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Space wrap>
            <Switch disabled={disabled} checked={header.showLogo} onChange={(showLogo) => onChange({ ...site, header_config: { ...header, showLogo } })} />
            <span>نمایش لوگو</span>
            <Switch disabled={disabled} checked={header.sticky} onChange={(sticky) => onChange({ ...site, header_config: { ...header, sticky } })} />
            <span>هدر چسبان</span>
          </Space>
          <Input disabled={disabled} addonBefore="متن دکمه" value={header.ctaLabel || ''} onChange={(e) => onChange({ ...site, header_config: { ...header, ctaLabel: e.target.value } })} />
          <Input dir="ltr" disabled={disabled} addonBefore="پیوند دکمه" value={header.ctaHref || ''} onChange={(e) => onChange({ ...site, header_config: { ...header, ctaHref: e.target.value } })} />
        </Space>
      </Card>

      <Card size="small" title="نمایش فروشگاه و تماس">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Space wrap>
            <Switch disabled={disabled} checked={store.showPrices} onChange={(showPrices) => onChange({ ...site, store_config: { ...store, showPrices } })} />
            <span>نمایش قیمت محصولات</span>
          </Space>
          <Input disabled={disabled} addonBefore="واحد پول" value={store.currencyLabel} onChange={(e) => onChange({ ...site, store_config: { ...store, currencyLabel: e.target.value } })} />
          <Select
            disabled={disabled}
            style={{ width: '100%' }}
            value={store.ctaMode}
            onChange={(ctaMode) => onChange({ ...site, store_config: { ...store, ctaMode } })}
            options={[
              { value: 'whatsapp', label: 'دکمهٔ سفارش از طریق واتس‌اپ' },
              { value: 'call', label: 'دکمهٔ تماس تلفنی مستقیم' },
              { value: 'inquiry', label: 'دکمهٔ استعلام و مشاوره' },
              { value: 'order_soon', label: 'نمایشی (سبد خرید در فاز بعدی)' },
            ]}
          />
          <Input disabled={disabled} addonBefore="متن دکمه" value={store.ctaLabel} onChange={(e) => onChange({ ...site, store_config: { ...store, ctaLabel: e.target.value } })} />
          <Input dir="ltr" disabled={disabled} addonBefore="تلفن تماس" value={store.contactPhone || ''} onChange={(e) => onChange({ ...site, store_config: { ...store, contactPhone: e.target.value } })} />
          <Input dir="ltr" disabled={disabled} addonBefore="شماره واتس‌اپ" placeholder="989120000000" value={store.whatsappNumber || ''} onChange={(e) => onChange({ ...site, store_config: { ...store, whatsappNumber: e.target.value } })} />
        </Space>
      </Card>

      <Card size="small" title="فوتر و شبکه‌های اجتماعی">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Input.TextArea disabled={disabled} rows={2} placeholder="معرفی کوتاه در فوتر" value={footer.summary} onChange={(e) => onChange({ ...site, footer_config: { ...footer, summary: e.target.value } })} />
          <Input dir="ltr" disabled={disabled} addonBefore="تلفن" value={footer.phone || ''} onChange={(e) => onChange({ ...site, footer_config: { ...footer, phone: e.target.value } })} />
          <Input dir="ltr" disabled={disabled} addonBefore="ایمیل" value={footer.email || ''} onChange={(e) => onChange({ ...site, footer_config: { ...footer, email: e.target.value } })} />
          <Input disabled={disabled} addonBefore="نشانی" value={footer.address || ''} onChange={(e) => onChange({ ...site, footer_config: { ...footer, address: e.target.value } })} />
          <Input disabled={disabled} addonBefore="متن اعتماد / نماد" value={footer.trustBadgeText || ''} onChange={(e) => onChange({ ...site, footer_config: { ...footer, trustBadgeText: e.target.value } })} />
          {entitlements.white_label && (
            <Space>
              <Switch disabled={disabled} checked={footer.showBrandCredit} onChange={(showBrandCredit) => onChange({ ...site, footer_config: { ...footer, showBrandCredit } })} />
              <span>نمایش عبارت «ساخته‌شده با تازه سیستم»</span>
            </Space>
          )}
          {socials.map((soc, idx) => (
            <Space.Compact key={idx} style={{ width: '100%' }}>
              <Select
                style={{ width: '38%' }}
                disabled={disabled}
                value={soc.network}
                options={networkOptions}
                onChange={(network) => onChange({ ...site, footer_config: { ...footer, socials: socials.map((s, i) => i === idx ? { ...s, network } : s) } })}
              />
              <Input
                dir="ltr"
                style={{ width: '52%' }}
                disabled={disabled}
                value={soc.url}
                onChange={(e) => onChange({ ...site, footer_config: { ...footer, socials: socials.map((s, i) => i === idx ? { ...s, url: e.target.value } : s) } })}
              />
              <Button danger icon={<DeleteOutlined />} onClick={() => onChange({ ...site, footer_config: { ...footer, socials: socials.filter((_, i) => i !== idx) } })} />
            </Space.Compact>
          ))}
          <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => onChange({ ...site, footer_config: { ...footer, socials: [...socials, { network: 'instagram', url: 'https://www.instagram.com/' }] } })}>
            افزودن شبکهٔ اجتماعی
          </Button>
        </Space>
      </Card>

      <Card size="small" title="پیش‌فرض‌های سئو (SEO)">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Input disabled={disabled} addonBefore="پسوند عنوان" value={seo.titleSuffix || ''} onChange={(e) => onChange({ ...site, seo_defaults: { ...seo, titleSuffix: e.target.value } })} />
          <Input.TextArea disabled={disabled} rows={3} placeholder="توضیح متای پیش‌فرض سایت" value={seo.description || ''} onChange={(e) => onChange({ ...site, seo_defaults: { ...seo, description: e.target.value } })} />
        </Space>
      </Card>

      {site.is_published && canPublish && (
        <Card size="small">
          <Button block danger icon={<StopOutlined aria-hidden="true" />} disabled={disabled} onClick={onUnpublish}>
            توقف انتشار عمومی سایت
          </Button>
        </Card>
      )}
    </Space>
  );
}
