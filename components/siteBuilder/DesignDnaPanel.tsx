import { Button, Card, Divider, Segmented, Select, Space, Typography } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';
import {
  generateUniqueDesignDna,
  SITE_CARD_STYLE_OPTIONS,
  SITE_COLOR_MODE_OPTIONS,
  SITE_DENSITY_OPTIONS,
  SITE_HEADER_STYLE_OPTIONS,
  SITE_HERO_STYLE_OPTIONS,
  SITE_PALETTES,
  SITE_PATTERN_OPTIONS,
  SITE_RADIUS_OPTIONS,
  SITE_SURFACE_OPTIONS,
  SITE_TYPOGRAPHY_OPTIONS,
} from '../../utils/siteBuilderDesignDna';
import type { SitePaletteKey, SiteTemplateKey, SiteThemeConfig } from '../../utils/siteBuilderTypes';

type Props = {
  theme: SiteThemeConfig;
  templateKey: SiteTemplateKey;
  onChange: (next: SiteThemeConfig) => void;
  disabled?: boolean;
};

export default function DesignDnaPanel({ theme, templateKey, onChange, disabled = false }: Props) {
  const patch = (next: Partial<SiteThemeConfig>) => onChange({ ...theme, ...next });

  const handleGenerateUnique = () => {
    onChange(generateUniqueDesignDna(theme, templateKey, `${Date.now()}-${Math.random()}`));
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Card size="small">
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 10 }}>
          با ترکیب ۱۰ پالت رنگ، ۴ چیدمان هدر، ۵ ساختار هیرو، ۵ سبک کارت، ۴ هندسهٔ گوشه، ۵ بافت سطح و ۴ نوع تایپوگرافی، وب‌سایت هیچ دو مشتری شبیه هم نخواهد شد.
        </Typography.Paragraph>
        <Button
          block
          type="primary"
          icon={<ExperimentOutlined aria-hidden="true" />}
          disabled={disabled}
          onClick={handleGenerateUnique}
        >
          ساخت هویت یکتا (ترکیب هوشمند)
        </Button>
      </Card>

      <Card size="small" title="پالت رنگ و حالت نمایش">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Segmented
            block
            disabled={disabled}
            value={theme.colorMode}
            options={SITE_COLOR_MODE_OPTIONS}
            onChange={(val) => patch({ colorMode: val as SiteThemeConfig['colorMode'] })}
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            {(Object.keys(SITE_PALETTES) as SitePaletteKey[]).map((key) => {
              const p = SITE_PALETTES[key];
              const active = theme.paletteKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ paletteKey: key, primaryColor: undefined, accentColor: undefined })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: active ? '2px solid #be185d' : '1px solid rgba(128,128,128,0.28)',
                    background: 'transparent',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    textAlign: 'start',
                  }}
                >
                  <span style={{ display: 'inline-flex', gap: 2, flexShrink: 0 }}>
                    <span style={{ width: 12, height: 22, borderRadius: 4, background: p.primary }} />
                    <span style={{ width: 8, height: 22, borderRadius: 4, background: p.accent }} />
                  </span>
                  <span style={{ fontSize: 11, fontWeight: active ? 700 : 500, lineHeight: 1.3 }}>{p.label}</span>
                </button>
              );
            })}
          </div>
          <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span>رنگ اصلی دلخواه</span>
              <input
                type="color"
                disabled={disabled}
                value={theme.primaryColor || SITE_PALETTES[theme.paletteKey].primary}
                onChange={(e) => patch({ primaryColor: e.target.value })}
                style={{ width: 32, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span>رنگ مکمل</span>
              <input
                type="color"
                disabled={disabled}
                value={theme.accentColor || SITE_PALETTES[theme.paletteKey].accent}
                onChange={(e) => patch({ accentColor: e.target.value })}
                style={{ width: 32, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
              />
            </label>
          </Space>
        </Space>
      </Card>

      <Card size="small" title="معماری و بافت بصری">
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>سبک هدر</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.headerStyle} options={SITE_HEADER_STYLE_OPTIONS} onChange={(headerStyle) => patch({ headerStyle })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>چیدمان پیش‌فرض بخش آغازین (هیرو)</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.heroStyle} options={SITE_HERO_STYLE_OPTIONS} onChange={(heroStyle) => patch({ heroStyle })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>سبک کارت‌های محصول و معرفی</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.cardStyle} options={SITE_CARD_STYLE_OPTIONS} onChange={(cardStyle) => patch({ cardStyle })} />
          </div>
          <Divider style={{ margin: '4px 0' }} />
          <div>
            <Typography.Text style={{ fontSize: 12 }}>هندسهٔ گوشه‌ها</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.radiusPreset} options={SITE_RADIUS_OPTIONS} onChange={(radiusPreset) => patch({ radiusPreset })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>سبک کارت‌ها و سطوح</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.surfaceStyle} options={SITE_SURFACE_OPTIONS} onChange={(surfaceStyle) => patch({ surfaceStyle })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>فاصله‌گذاری و تراکم</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.density} options={SITE_DENSITY_OPTIONS} onChange={(density) => patch({ density })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>بافت پس‌زمینه</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.patternStyle} options={SITE_PATTERN_OPTIONS} onChange={(patternStyle) => patch({ patternStyle })} />
          </div>
          <div>
            <Typography.Text style={{ fontSize: 12 }}>شخصیت تایپوگرافی</Typography.Text>
            <Select disabled={disabled} style={{ width: '100%', marginTop: 4 }} value={theme.typographyStyle} options={SITE_TYPOGRAPHY_OPTIONS} onChange={(typographyStyle) => patch({ typographyStyle })} />
          </div>
        </Space>
      </Card>
    </Space>
  );
}
