import { lazy, Suspense, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ApartmentOutlined, ArrowLeftOutlined, CompassOutlined, DiscordFilled, EnvironmentOutlined,
  FacebookFilled, GithubFilled, GlobalOutlined, IdcardOutlined, LinkOutlined, LinkedinFilled,
  PhoneOutlined, PinterestFilled, TikTokFilled, TwitchFilled, XOutlined, YoutubeFilled,
} from '@ant-design/icons';
import { Skeleton } from 'antd';
import { DEFAULT_BRANDING, getReadableBrandButtonTextColor, mergeBrandingConfig, type BrandingSettingsPayload } from '../../theme/brandTheme';
import { normalizePublicAssetUrl } from '../../utils/assetUrl';
import {
  CARD_WIDGETS, getCardDirectionsUrl, getCardNetwork, getCardPhoneHref, getCardSocialUrl, safeCardWebUrl,
  type CardBrand, type CardWidget, type SocialNetwork,
} from '../../utils/digitalBusinessCard';
import './digitalCard.css';

const LocationMap = lazy(() => import('../location/LocationPickerMap'));
const networkIcons: Partial<Record<SocialNetwork, typeof GlobalOutlined>> = {
  youtube: YoutubeFilled, linkedin: LinkedinFilled, x: XOutlined, facebook: FacebookFilled,
  tiktok: TikTokFilled, pinterest: PinterestFilled, github: GithubFilled, discord: DiscordFilled,
  twitch: TwitchFilled,
};

export function CardNetworkIcon({ network }: { network?: SocialNetwork }) {
  const { asset, color } = getCardNetwork(network);
  const Icon = (network && networkIcons[network]) || GlobalOutlined;
  return (
    <span className="digital-card-network-icon" style={{ color }} aria-hidden="true">
      {asset ? <img src={asset} width={22} height={22} alt="" /> : <Icon />}
    </span>
  );
}

function CardAction({ href, children, interactive, external = true }: {
  href: string | null; children: ReactNode; interactive: boolean; external?: boolean;
}) {
  const className = 'digital-card-action';
  return interactive && href ? (
    <a className={className} href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
      {children}
      <ArrowLeftOutlined aria-hidden="true" className="digital-card-action-arrow" />
    </a>
  ) : <div className={className}>{children}<ArrowLeftOutlined aria-hidden="true" className="digital-card-action-arrow" /></div>;
}

function CardLocation({ widget, interactive }: { widget: CardWidget; interactive: boolean }) {
  const [showMap, setShowMap] = useState(false);
  const point = widget.point;
  return (
    <div className="digital-card-location">
      <div className="digital-card-location-heading">
        <EnvironmentOutlined aria-hidden="true" />
        <strong>{widget.text || CARD_WIDGETS.location}</strong>
      </div>
      {point && interactive && (
        <>
          <button className="digital-card-map-toggle" type="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
            {showMap ? 'بستن نقشه' : 'دیدن روی نقشه'}
          </button>
          {showMap && <Suspense fallback={<Skeleton active paragraph={{ rows: 2 }} />}><LocationMap value={point} height={200} worldwide /></Suspense>}
        </>
      )}
      {point && !interactive && <span className="digital-card-map-toggle inline-flex items-center">دیدن روی نقشه</span>}
      <CardAction href={point ? getCardDirectionsUrl(point) : null} interactive={interactive}>
        <CompassOutlined aria-hidden="true" /> <span>باز کردن در مسیریابی</span>
      </CardAction>
    </div>
  );
}

export function DigitalCardWidgetView({ widget, interactive = false }: { widget: CardWidget; interactive?: boolean }) {
  const text = widget.text || CARD_WIDGETS[widget.type];
  switch (widget.type) {
    case 'title': return <h2 className="digital-card-widget-title" dir="auto">{text}</h2>;
    case 'subtitle': return <p className="digital-card-widget-subtitle" dir="auto">{text}</p>;
    case 'text': return <p className="digital-card-widget-text" dir="auto">{text}</p>;
    case 'address': return <div className="digital-card-address"><EnvironmentOutlined aria-hidden="true" /><span dir="auto">{text}</span></div>;
    case 'location': return <CardLocation widget={widget} interactive={interactive} />;
    case 'link': return <CardAction href={safeCardWebUrl(widget.value)} interactive={interactive}>
      <LinkOutlined aria-hidden="true" /><span dir="auto">{text}</span>
    </CardAction>;
    case 'phone': return <CardAction href={getCardPhoneHref(widget.value)} external={false} interactive={interactive}>
      <PhoneOutlined aria-hidden="true" />
      <span>{text}{widget.value && <bdi className="digital-card-phone" dir="ltr">{widget.value}</bdi>}</span>
    </CardAction>;
    case 'social': return <CardAction href={getCardSocialUrl(widget.network, widget.value)} interactive={interactive}>
      <CardNetworkIcon network={widget.network} /><span dir="auto">{widget.text || getCardNetwork(widget.network).label}</span>
    </CardAction>;
  }
}

export function DigitalCardSurface({ brand, children, publicPage = false }: {
  brand: CardBrand; children: ReactNode; publicPage?: boolean;
}) {
  const settings = { palette_key: brand.palette_key, ...brand.theme } as BrandingSettingsPayload;
  const { palette } = mergeBrandingConfig(DEFAULT_BRANDING, settings);
  const logo = normalizePublicAssetUrl(brand.logo_url);
  const style = {
    '--digital-card-primary': palette.primary,
    '--digital-card-on-primary': getReadableBrandButtonTextColor(palette.primary),
    '--digital-card-dark': palette.darkBg,
    '--digital-card-on-dark': getReadableBrandButtonTextColor(palette.darkBg),
  } as CSSProperties;
  const Heading = publicPage ? 'h1' : 'div';
  return (
    <div dir="rtl" className="digital-card-surface" style={style}>
      <header className="digital-card-identity">
        <div className="digital-card-logo">
          {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" /> : <ApartmentOutlined aria-hidden="true" />}
        </div>
        <Heading className="digital-card-brand-name" dir="auto">{brand.name || 'کارت ویزیت دیجیتال'}</Heading>
      </header>
      <div className="digital-card-content">{children}</div>
    </div>
  );
}

export function EmptyCardPreview() {
  return <p className="digital-card-empty"><IdcardOutlined aria-hidden="true" /> ویجت‌های کارت اینجا نمایش داده می‌شوند.</p>;
}
