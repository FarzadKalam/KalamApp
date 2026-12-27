import { Button, Card, Space, Tag, Typography } from 'antd';
import { CheckOutlined, BgColorsOutlined, LayoutOutlined } from '@ant-design/icons';
import { SITE_TEMPLATES } from '../../utils/siteBuilderTemplates';
import type { SiteTemplateDefinition, SiteTemplateKey } from '../../utils/siteBuilderTypes';

type Props = {
  activeTemplateKey: SiteTemplateKey;
  busy?: boolean;
  onApplyFull: (template: SiteTemplateDefinition) => void;
  onApplyLookOnly: (template: SiteTemplateDefinition) => void;
};

export default function TemplateGalleryPanel({
  activeTemplateKey,
  busy = false,
  onApplyFull,
  onApplyLookOnly,
}: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        اعمال قالب فقط روی پیش‌نویس انجام می‌شود و تا زمانی که دکمهٔ «انتشار سایت» را نزنید، نسخهٔ زندهٔ قبلی دست‌نخورده می‌ماند.
      </Typography.Text>

      {SITE_TEMPLATES.map((tpl) => {
        const isCurrent = tpl.key === activeTemplateKey;
        return (
          <Card
            key={tpl.key}
            size="small"
            className={isCurrent ? 'border-pink-500' : ''}
            style={{ overflow: 'hidden' }}
          >
            {/* Visual mini mockup reflecting each template's real color palette & silhouette */}
            <div
              style={{
                borderRadius: 10,
                padding: 10,
                background: tpl.previewColors[2],
                border: '1px solid rgba(128,128,128,0.2)',
                marginBottom: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ width: 34, height: 6, borderRadius: 99, background: tpl.previewColors[0] }} />
                <div style={{ display: 'flex', gap: 4 }}>
                  <span style={{ width: 14, height: 4, borderRadius: 99, background: 'rgba(0,0,0,0.22)' }} />
                  <span style={{ width: 14, height: 4, borderRadius: 99, background: 'rgba(0,0,0,0.22)' }} />
                  <span style={{ width: 14, height: 4, borderRadius: 99, background: 'rgba(0,0,0,0.22)' }} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: tpl.defaultTheme.heroStyle === 'centered_luxury' ? '1fr' : '1.2fr 0.8fr', gap: 8, alignItems: 'center' }}>
                <div>
                  <div style={{ width: '78%', height: 8, borderRadius: 4, background: tpl.previewColors[0], marginBottom: 5 }} />
                  <div style={{ width: '56%', height: 5, borderRadius: 4, background: 'rgba(0,0,0,0.22)', marginBottom: 8 }} />
                  <span style={{ display: 'inline-block', width: 40, height: 12, borderRadius: tpl.defaultTheme.radiusPreset === 'sharp' ? 1 : 99, background: tpl.previewColors[1] }} />
                </div>
                <div style={{ height: 42, borderRadius: tpl.defaultTheme.heroStyle === 'centered_luxury' ? '22px 22px 4px 4px' : tpl.defaultTheme.radiusPreset === 'sharp' ? 2 : 8, background: `linear-gradient(135deg, ${tpl.previewColors[0]}, ${tpl.previewColors[1]})`, opacity: 0.88 }} />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
              <Typography.Text strong>{tpl.name} — {tpl.industry}</Typography.Text>
              {isCurrent && <Tag color="green" icon={<CheckOutlined />}>فعال</Tag>}
            </div>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>
              {tpl.description}
            </Typography.Paragraph>
            <Space size={[4, 4]} wrap style={{ marginBottom: 10 }}>
              {tpl.signatureBadges.map((badge) => (
                <Tag key={badge} style={{ fontSize: 11, marginInlineEnd: 0 }}>{badge}</Tag>
              ))}
            </Space>
            <Space direction="vertical" style={{ width: '100%' }} size={6}>
              <Button
                block
                type="primary"
                size="small"
                icon={<LayoutOutlined aria-hidden="true" />}
                disabled={busy}
                onClick={() => onApplyFull(tpl)}
              >
                شروع با قالب و محتوای دمو
              </Button>
              <Button
                block
                size="small"
                icon={<BgColorsOutlined aria-hidden="true" />}
                disabled={busy}
                onClick={() => onApplyLookOnly(tpl)}
              >
                فقط اعمال ظاهر این قالب
              </Button>
            </Space>
          </Card>
        );
      })}
    </div>
  );
}
