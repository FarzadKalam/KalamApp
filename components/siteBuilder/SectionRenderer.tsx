import { lazy, Suspense, useMemo, useState } from 'react';
import {
  ArrowLeftOutlined, CheckCircleOutlined, ClockCircleOutlined, CompassOutlined,
  EnvironmentOutlined, GiftOutlined, HeartOutlined, KeyOutlined, PhoneOutlined,
  SafetyCertificateOutlined, SearchOutlined, StarFilled, SwapOutlined,
  ThunderboltOutlined, TrophyOutlined, TeamOutlined, LineChartOutlined,
} from '@ant-design/icons';
import { Modal, Skeleton } from 'antd';
import { CardNetworkIcon } from '../businessCard/DigitalCardPreview';
import SiteMedia from './TemplateArtwork';
import { resolveSiteHref } from './SiteHeaderFooter';
import {
  getCardDirectionsUrl, getCardNetwork, getCardPhoneHref, getCardSocialUrl,
} from '../../utils/digitalBusinessCard';
import { buildTenantProductPath, formatSitePrice } from '../../utils/tenantSiteBuilder';
import type {
  CategoriesSectionData, ContactMapSectionData, CtaBannerSectionData,
  FaqSectionData, FeaturesSectionData, GallerySectionData, HeroSectionData,
  ProductDemoItem, ProductGridSectionData, PublicSiteProduct, RichTextSectionData,
  ServicesMenuSectionData, ShowcaseCardsSectionData, SiteSectionBlock,
  SiteStoreConfig, SiteThemeConfig, StatsSectionData, TenantSiteBlock,
  TestimonialsSectionData,
} from '../../utils/siteBuilderTypes';
import { isSectionBlock } from '../../utils/tenantSiteBuilder';

const LocationMap = lazy(() => import('../location/LocationPickerMap'));

const FeatureIcon = ({ name }: { name?: string }) => {
  switch (name) {
    case 'shield': return <SafetyCertificateOutlined aria-hidden="true" />;
    case 'heart': return <HeartOutlined aria-hidden="true" />;
    case 'gift': return <GiftOutlined aria-hidden="true" />;
    case 'swap': return <SwapOutlined aria-hidden="true" />;
    case 'clock': return <ClockCircleOutlined aria-hidden="true" />;
    case 'bolt': return <ThunderboltOutlined aria-hidden="true" />;
    case 'award': return <TrophyOutlined aria-hidden="true" />;
    case 'users': return <TeamOutlined aria-hidden="true" />;
    case 'key': return <KeyOutlined aria-hidden="true" />;
    case 'chart': return <LineChartOutlined aria-hidden="true" />;
    default: return <CheckCircleOutlined aria-hidden="true" />;
  }
};

type SectionRendererProps = {
  blocks: TenantSiteBlock[];
  theme: SiteThemeConfig;
  storeConfig: SiteStoreConfig;
  orgSlug: string;
  products: PublicSiteProduct[];
  previewMode?: boolean;
  selectedSectionId?: string | null;
  onSelectSection?: (id: string) => void;
  onSelectProduct?: (product: PublicSiteProduct) => void;
};

type UnifiedCardItem = {
  key: string;
  title: string;
  category: string;
  priceText: string;
  badge?: string;
  imageUrl?: string;
  shortDescription?: string;
  specs: Array<{ label: string; value: string }>;
  product?: PublicSiteProduct;
  href?: string;
};

const demoToCard = (item: ProductDemoItem, idx: number, currencyLabel: string): UnifiedCardItem => ({
  key: `demo-${idx}-${item.title}`,
  title: item.title,
  category: item.category || 'سایر',
  priceText: item.priceText || (typeof item.price === 'number' ? formatSitePrice(item.price, currencyLabel) : 'استعلام قیمت'),
  badge: item.badge,
  imageUrl: item.imageUrl,
  shortDescription: item.shortDescription,
  specs: item.specs || [],
  href: item.href,
});

const liveToCard = (p: PublicSiteProduct, storeConfig: SiteStoreConfig): UnifiedCardItem => ({
  key: `live-${p.id}`,
  title: p.title,
  category: p.category || 'عمومی',
  priceText: storeConfig.showPrices ? formatSitePrice(p.sell_price, storeConfig.currencyLabel) : 'استعلام قیمت',
  badge: p.in_stock ? undefined : 'ناموجود',
  imageUrl: p.image_url,
  shortDescription: p.short_description,
  specs: Object.entries(p.specs || {})
    .filter(([, v]) => Boolean(v))
    .slice(0, 3)
    .map(([k, v]) => ({
      label: k === 'color' ? 'رنگ' : k === 'size' ? 'سایز' : k === 'material' ? 'جنس' : k,
      value: v,
    })),
  product: p,
});

function ProductGridBlock({
  data,
  theme,
  storeConfig,
  orgSlug,
  products,
  globalQuery,
  previewMode,
  onSelectProduct,
}: {
  data: ProductGridSectionData;
  theme: SiteThemeConfig;
  storeConfig: SiteStoreConfig;
  orgSlug: string;
  products: PublicSiteProduct[];
  globalQuery: string;
  previewMode?: boolean;
  onSelectProduct?: (product: PublicSiteProduct) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('همه');

  const items = useMemo<UnifiedCardItem[]>(() => {
    const limit = Math.max(1, Math.min(48, Number(data.limit) || 12));
    const filteredLive = products
      .filter((p) => !data.categoryFilter || p.category === data.categoryFilter)
      .map((p) => liveToCard(p, storeConfig));
    const demos = (data.items || []).map((item, idx) => demoToCard(item, idx, storeConfig.currencyLabel));

    let sourceItems: UnifiedCardItem[] = [];
    if (data.source === 'live') sourceItems = filteredLive;
    else if (data.source === 'demo') sourceItems = demos;
    else sourceItems = filteredLive.length > 0 ? filteredLive : demos;

    return sourceItems.slice(0, limit);
  }, [data.categoryFilter, data.items, data.limit, data.source, products, storeConfig]);

  const categories = useMemo(
    () => ['همه', ...Array.from(new Set(items.map((i) => i.category).filter(Boolean)))],
    [items],
  );

  const effectiveQuery = (query || globalQuery).trim().toLowerCase();
  const visible = items.filter((item) => {
    if (activeCategory !== 'همه' && item.category !== activeCategory) return false;
    if (!effectiveQuery) return true;
    return `${item.title} ${item.category} ${item.shortDescription || ''}`.toLowerCase().includes(effectiveQuery);
  });

  const cols = data.columns || 3;
  const cardStyle = data.cardStyle || theme.cardStyle;

  return (
    <div id="products" className="tsb-container">
      <div className="tsb-section-head">
        <h2 className="tsb-h2">{data.title}</h2>
        {data.subtitle && <p>{data.subtitle}</p>}
      </div>

      {(data.showCategoryTabs || data.showSearch) && items.length > 0 && (
        <div className="tsb-filter-bar" onClick={(e) => e.stopPropagation()}>
          {data.showCategoryTabs && categories.length > 2 ? (
            <div className="tsb-pills" role="tablist" aria-label="فیلتر دسته‌بندی">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === cat}
                  className={`tsb-pill${activeCategory === cat ? ' is-active' : ''}`}
                  onClick={() => setActiveCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          ) : <div />}

          {data.showSearch && (
            <input
              type="search"
              className="tsb-search-input"
              placeholder="جست‌وجو در این بخش…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="جست‌وجوی محصول"
            />
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="tsb-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--sb-muted)' }}>
          محصولی با این فیلتر پیدا نشد.
        </div>
      ) : (
        <div className={`tsb-grid tsb-grid-${cols}`}>
          {visible.map((item) => {
            const href = item.product
              ? (previewMode ? `#product-${item.product.slug}` : buildTenantProductPath(orgSlug, item.product.slug))
              : resolveSiteHref(item.href || '#contact', orgSlug, previewMode);
            return (
              <article key={item.key} className="tsb-card" data-card-style={cardStyle}>
                <div className="tsb-product-media">
                  <SiteMedia src={item.imageUrl} alt={item.title} />
                  {item.badge && <span className="tsb-card-badge">{item.badge}</span>}
                </div>
                <div className="tsb-card-body">
                  {item.category && <span className="tsb-card-meta">{item.category}</span>}
                  <h3 className="tsb-h3">{item.title}</h3>
                  {item.shortDescription && (
                    <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--sb-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {item.shortDescription}
                    </p>
                  )}
                  {item.specs.length > 0 && (
                    <div className="tsb-spec-chips">
                      {item.specs.map((spec, sIdx) => (
                        <span key={sIdx} className="tsb-spec-chip">{spec.label}: {spec.value}</span>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockStart: 'auto', paddingBlockStart: '0.5rem', flexWrap: 'wrap' }}>
                    <span className="tsb-card-price">{item.priceText}</span>
                    <a
                      href={href}
                      className="tsb-btn tsb-btn-secondary"
                      style={{ minBlockSize: 36, padding: '0.3rem 0.85rem', fontSize: '0.82rem' }}
                      onClick={(e) => {
                        if (item.product && onSelectProduct) {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectProduct(item.product);
                        } else if (previewMode && !href.startsWith('#')) {
                          e.preventDefault();
                        }
                      }}
                    >
                      <span>{data.ctaLabel || storeConfig.ctaLabel || 'جزئیات'}</span>
                      <ArrowLeftOutlined aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HeroBlock({
  data,
  theme,
  orgSlug,
  previewMode,
  onSearch,
}: {
  data: HeroSectionData;
  theme: SiteThemeConfig;
  orgSlug: string;
  previewMode?: boolean;
  onSearch: (q: string) => void;
}) {
  const [searchInput, setSearchInput] = useState('');
  const variant = data.variant || theme.heroStyle;

  const copyContent = (
    <div className="tsb-hero-copy">
      {data.eyebrow && <span className="tsb-eyebrow">{data.eyebrow}</span>}
      <h1 className="tsb-h1">{data.title}</h1>
      {data.subtitle && <p className="tsb-hero-subtitle">{data.subtitle}</p>}

      {variant === 'search_spotlight' && (
        <form
          className="tsb-search-spotlight"
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(searchInput);
            const target = document.getElementById('products') || document.getElementById('listings');
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); onSearch(e.target.value); }}
            placeholder={data.searchPlaceholder || 'جست‌وجو…'}
            aria-label="جست‌وجو در سایت"
          />
          <button type="submit" className="tsb-btn tsb-btn-primary">
            <SearchOutlined aria-hidden="true" />
            <span>جست‌وجو</span>
          </button>
        </form>
      )}

      <div className="tsb-hero-actions">
        {data.ctaLabel && (
          <a
            href={resolveSiteHref(data.ctaHref || '#products', orgSlug, previewMode)}
            className="tsb-btn tsb-btn-primary"
            onClick={(e) => { if (previewMode && data.ctaHref && !data.ctaHref.startsWith('#')) e.preventDefault(); }}
          >
            <span>{data.ctaLabel}</span>
            <ArrowLeftOutlined aria-hidden="true" />
          </a>
        )}
        {data.secondaryCtaLabel && (
          <a
            href={resolveSiteHref(data.secondaryCtaHref || '#contact', orgSlug, previewMode)}
            className="tsb-btn tsb-btn-secondary"
            onClick={(e) => { if (previewMode && data.secondaryCtaHref && !data.secondaryCtaHref.startsWith('#')) e.preventDefault(); }}
          >
            {data.secondaryCtaLabel}
          </a>
        )}
      </div>

      {(data.highlights || []).length > 0 && (
        <div className="tsb-hero-highlights">
          {data.highlights!.map((h, i) => (
            <div key={i} className="tsb-hero-highlight">
              <strong>{h.value}</strong>
              <span>{h.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (variant === 'fullscreen_immersive') {
    return (
      <div className="tsb-container">
        <div className="tsb-hero-immersive">
          <div className="tsb-hero-immersive-bg">
            <SiteMedia src={data.imageUrl} alt={data.title} loading="eager" />
          </div>
          {copyContent}
        </div>
      </div>
    );
  }

  if (variant === 'centered_luxury') {
    return (
      <div className="tsb-container tsb-hero-centered">
        {copyContent}
        <div className="tsb-hero-media is-arch" style={{ inlineSize: '100%' }}>
          <SiteMedia src={data.imageUrl} alt={data.title} loading="eager" />
        </div>
      </div>
    );
  }

  if (variant === 'bento_showcase') {
    return (
      <div className="tsb-container tsb-hero-bento">
        <div className="tsb-hero-bento-main">{copyContent}</div>
        <div className="tsb-hero-bento-side">
          <div className="tsb-hero-media" style={{ aspectRatio: '4 / 3' }}>
            <SiteMedia src={data.imageUrl} alt={data.title} loading="eager" />
          </div>
          <div className="tsb-hero-media" style={{ aspectRatio: '16 / 9' }}>
            <SiteMedia src={data.secondaryImageUrl || data.imageUrl} alt={data.title} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tsb-container tsb-hero-split">
      {copyContent}
      <div className={`tsb-hero-media${variant === 'split_editorial' ? ' is-portrait' : ''}`}>
        <SiteMedia src={data.imageUrl} alt={data.title} loading="eager" />
      </div>
    </div>
  );
}

function ContactMapBlock({ data, previewMode }: { data: ContactMapSectionData; previewMode?: boolean }) {
  const phoneHref = getCardPhoneHref(data.phone);
  return (
    <div id="contact" className="tsb-container">
      <div className="tsb-section-head">
        <h2 className="tsb-h2">{data.title}</h2>
        {data.subtitle && <p>{data.subtitle}</p>}
      </div>
      <div className="tsb-contact-grid">
        <div className="tsb-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {data.phone && (
            <a href={phoneHref || '#'} style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontWeight: 700 }} onClick={(e) => { if (previewMode) e.preventDefault(); }}>
              <PhoneOutlined style={{ color: 'var(--sb-primary)' }} aria-hidden="true" />
              <bdi dir="ltr">{data.phone}</bdi>
            </a>
          )}
          {data.address && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', color: 'var(--sb-muted)' }}>
              <EnvironmentOutlined style={{ color: 'var(--sb-primary)', marginBlockStart: '0.25rem' }} aria-hidden="true" />
              <span>{data.address}</span>
            </div>
          )}
          {data.hours && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', color: 'var(--sb-muted)' }}>
              <ClockCircleOutlined style={{ color: 'var(--sb-primary)' }} aria-hidden="true" />
              <span>{data.hours}</span>
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBlockStart: '0.5rem' }}>
            {phoneHref && (
              <a href={phoneHref} className="tsb-btn tsb-btn-primary" onClick={(e) => { if (previewMode) e.preventDefault(); }}>
                <PhoneOutlined aria-hidden="true" /> تماس تلفنی
              </a>
            )}
            {data.whatsapp && (
              <a
                href={`https://wa.me/${data.whatsapp.replace(/\D+/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="tsb-btn tsb-btn-secondary"
                onClick={(e) => { if (previewMode) e.preventDefault(); }}
              >
                پیام در واتس‌اپ
              </a>
            )}
            {data.point && (
              <a
                href={getCardDirectionsUrl(data.point)}
                target="_blank"
                rel="noopener noreferrer"
                className="tsb-btn tsb-btn-secondary"
                onClick={(e) => { if (previewMode) e.preventDefault(); }}
              >
                <CompassOutlined aria-hidden="true" /> مسیریابی
              </a>
            )}
          </div>
          {(data.socials || []).length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', paddingBlockStart: '0.5rem' }}>
              {data.socials!.map((soc, idx) => {
                const href = getCardSocialUrl(soc.network, soc.url);
                if (!href) return null;
                return (
                  <a key={idx} href={href} target="_blank" rel="noopener noreferrer" className="tsb-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }} onClick={(e) => { if (previewMode) e.preventDefault(); }}>
                    <CardNetworkIcon network={soc.network} />
                    <span>{soc.label || getCardNetwork(soc.network).label}</span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
        <div className="tsb-card" style={{ minBlockSize: 280, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
          {data.point ? (
            <Suspense fallback={<Skeleton active paragraph={{ rows: 5 }} />}>
              <LocationMap value={data.point} height={300} worldwide />
            </Suspense>
          ) : (
            <div style={{ blockSize: '100%', display: 'grid', placeItems: 'center', color: 'var(--sb-muted)', padding: '2rem' }}>
              موقعیت روی نقشه ثبت نشده است.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SectionRenderer({
  blocks,
  theme,
  storeConfig,
  orgSlug,
  products,
  previewMode = false,
  selectedSectionId,
  onSelectSection,
  onSelectProduct,
}: SectionRendererProps) {
  const [globalQuery, setGlobalQuery] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ imageUrl: string; caption?: string } | null>(null);

  const renderSection = (block: SiteSectionBlock) => {
    switch (block.type) {
      case 'hero':
        return <HeroBlock data={block.data as HeroSectionData} theme={theme} orgSlug={orgSlug} previewMode={previewMode} onSearch={setGlobalQuery} />;

      case 'product_grid':
        return (
          <ProductGridBlock
            data={block.data as ProductGridSectionData}
            theme={theme}
            storeConfig={storeConfig}
            orgSlug={orgSlug}
            products={products}
            globalQuery={globalQuery}
            previewMode={previewMode}
            onSelectProduct={onSelectProduct}
          />
        );

      case 'categories': {
        const data = block.data as CategoriesSectionData;
        return (
          <div className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="tsb-grid tsb-grid-4">
              {(data.items || []).map((cat, idx) => (
                <a
                  key={idx}
                  href={resolveSiteHref(cat.href || '#products', orgSlug, previewMode)}
                  className="tsb-card"
                  onClick={(e) => { if (previewMode && cat.href && !cat.href.startsWith('#')) e.preventDefault(); }}
                >
                  <div className="tsb-product-media" style={{ aspectRatio: '4 / 3' }}>
                    <SiteMedia src={cat.imageUrl} alt={cat.title} />
                    {cat.countLabel && <span className="tsb-card-badge">{cat.countLabel}</span>}
                  </div>
                  <div className="tsb-card-body">
                    <h3 className="tsb-h3">{cat.title}</h3>
                    {cat.subtitle && <span className="tsb-card-meta">{cat.subtitle}</span>}
                  </div>
                </a>
              ))}
            </div>
          </div>
        );
      }

      case 'services_menu': {
        const data = block.data as ServicesMenuSectionData;
        return (
          <div id="services" className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="tsb-menu-list">
              {(data.items || []).map((item, idx) => (
                <article key={idx} className="tsb-card tsb-menu-row">
                  <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {item.category && <span className="tsb-spec-chip">{item.category}</span>}
                      {item.badge && <span className="tsb-eyebrow">{item.badge}</span>}
                    </div>
                    <h3 className="tsb-h3">{item.title}</h3>
                    {item.description && <p style={{ margin: 0, color: 'var(--sb-muted)', fontSize: '0.9rem' }}>{item.description}</p>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                    <div style={{ textAlign: 'end' }}>
                      {item.priceText && <div className="tsb-card-price">{item.priceText}</div>}
                      {item.duration && <div className="tsb-card-meta"><ClockCircleOutlined aria-hidden="true" /> {item.duration}</div>}
                    </div>
                    {data.ctaLabel && (
                      <a
                        href={resolveSiteHref(data.ctaHref || '#contact', orgSlug, previewMode)}
                        className="tsb-btn tsb-btn-secondary"
                        onClick={(e) => { if (previewMode && data.ctaHref && !data.ctaHref.startsWith('#')) e.preventDefault(); }}
                      >
                        {data.ctaLabel}
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        );
      }

      case 'showcase_cards': {
        const data = block.data as ShowcaseCardsSectionData;
        const cols = data.columns || 3;
        return (
          <div id="listings" className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className={`tsb-grid tsb-grid-${cols}`}>
              {(data.items || []).map((item, idx) => (
                <article key={idx} className="tsb-card" data-card-style={data.cardStyle || theme.cardStyle}>
                  <div className="tsb-product-media">
                    <SiteMedia src={item.imageUrl} alt={item.title} />
                    {item.badge && <span className="tsb-card-badge">{item.badge}</span>}
                  </div>
                  <div className="tsb-card-body">
                    {item.subtitle && <span className="tsb-card-meta">{item.subtitle}</span>}
                    <h3 className="tsb-h3">{item.title}</h3>
                    {item.meta && <span className="tsb-card-meta">{item.meta}</span>}
                    {(item.specs || []).length > 0 && (
                      <div className="tsb-spec-chips">
                        {item.specs!.map((sp, i) => <span key={i} className="tsb-spec-chip">{sp}</span>)}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingBlockStart: '0.6rem', flexWrap: 'wrap' }}>
                      {item.priceText && <span className="tsb-card-price">{item.priceText}</span>}
                      {item.ctaLabel && (
                        <a
                          href={resolveSiteHref(item.href || '#contact', orgSlug, previewMode)}
                          className="tsb-btn tsb-btn-secondary"
                          style={{ minBlockSize: 36, padding: '0.3rem 0.85rem', fontSize: '0.82rem' }}
                          onClick={(e) => { if (previewMode && item.href && !item.href.startsWith('#')) e.preventDefault(); }}
                        >
                          {item.ctaLabel}
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        );
      }

      case 'features': {
        const data = block.data as FeaturesSectionData;
        return (
          <div className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className={`tsb-grid tsb-grid-${data.columns || 3}`}>
              {(data.items || []).map((feat, idx) => (
                <div key={idx} className="tsb-card" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ display: 'inline-grid', placeItems: 'center', inlineSize: 44, blockSize: 44, borderRadius: 'var(--sb-radius-sm)', background: 'color-mix(in srgb, var(--sb-primary) 12%, transparent)', color: 'var(--sb-primary)', fontSize: '1.2rem' }}>
                    <FeatureIcon name={feat.icon} />
                  </span>
                  <h3 className="tsb-h3">{feat.title}</h3>
                  <p style={{ margin: 0, color: 'var(--sb-muted)', fontSize: '0.9rem' }}>{feat.description}</p>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'gallery': {
        const data = block.data as GallerySectionData;
        return (
          <div id="gallery" className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="tsb-grid tsb-grid-3">
              {(data.images || []).map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="tsb-gallery-item"
                  onClick={(e) => {
                    if (previewMode) return;
                    e.stopPropagation();
                    setLightboxImage(img);
                  }}
                >
                  <div className="tsb-gallery-media">
                    <SiteMedia src={img.imageUrl} alt={img.alt || img.caption || `تصویر ${idx + 1}`} />
                  </div>
                  {img.caption && (
                    <div style={{ padding: '0.6rem 0.8rem', fontSize: '0.84rem', color: 'var(--sb-muted)' }}>
                      {img.caption}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        );
      }

      case 'stats': {
        const data = block.data as StatsSectionData;
        return (
          <div className="tsb-container">
            {data.title && <div className="tsb-section-head"><h2 className="tsb-h2">{data.title}</h2></div>}
            <div className="tsb-stats-band">
              {(data.items || []).map((s, idx) => (
                <div key={idx} className="tsb-card tsb-stat-card">
                  <div className="tsb-stat-value">{s.value}</div>
                  <div style={{ fontWeight: 700, marginBlockStart: '0.35rem' }}>{s.label}</div>
                  {s.note && <div className="tsb-card-meta">{s.note}</div>}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'testimonials': {
        const data = block.data as TestimonialsSectionData;
        return (
          <div className="tsb-container">
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="tsb-grid tsb-grid-3">
              {(data.items || []).map((t, idx) => (
                <blockquote key={idx} className="tsb-card" style={{ margin: 0, padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {typeof t.rating === 'number' && (
                    <div style={{ color: '#d97706', display: 'flex', gap: '0.2rem' }} aria-label={`امتیاز ${t.rating} از ۵`}>
                      {Array.from({ length: Math.max(1, Math.min(5, t.rating)) }).map((_, i) => <StarFilled key={i} aria-hidden="true" />)}
                    </div>
                  )}
                  <p style={{ margin: 0, fontSize: '0.94rem' }}>«{t.quote}»</p>
                  <footer style={{ marginBlockStart: 'auto' }}>
                    <strong>{t.name}</strong>
                    {t.role && <span className="tsb-card-meta" style={{ display: 'block' }}>{t.role}</span>}
                  </footer>
                </blockquote>
              ))}
            </div>
          </div>
        );
      }

      case 'faq': {
        const data = block.data as FaqSectionData;
        return (
          <section id="faq" className="tsb-container" aria-label={data.title}>
            <div className="tsb-section-head">
              <h2 className="tsb-h2">{data.title}</h2>
              {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="tsb-faq-list" onClick={(e) => e.stopPropagation()}>
              {(data.items || []).map((item, idx) => (
                <details key={idx} className="tsb-faq-item">
                  <summary>{item.question}</summary>
                  <div className="tsb-faq-answer">{item.answer}</div>
                </details>
              ))}
            </div>
          </section>
        );
      }

      case 'cta_banner': {
        const data = block.data as CtaBannerSectionData;
        return (
          <div className="tsb-container">
            <div className="tsb-cta-band">
              <div>
                {data.eyebrow && <div style={{ fontSize: '0.8rem', opacity: 0.85, marginBlockEnd: '0.35rem' }}>{data.eyebrow}</div>}
                <h2 className="tsb-h2">{data.title}</h2>
                {data.subtitle && <p>{data.subtitle}</p>}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                <a
                  href={resolveSiteHref(data.ctaHref || '#contact', orgSlug, previewMode)}
                  className="tsb-btn"
                  style={{ background: '#fff', color: '#111827' }}
                  onClick={(e) => { if (previewMode && data.ctaHref && !data.ctaHref.startsWith('#')) e.preventDefault(); }}
                >
                  {data.ctaLabel}
                </a>
                {data.secondaryCtaLabel && (
                  <a
                    href={resolveSiteHref(data.secondaryCtaHref || '#products', orgSlug, previewMode)}
                    className="tsb-btn"
                    style={{ background: 'transparent', borderColor: 'rgba(255,255,255,0.55)', color: '#fff' }}
                    onClick={(e) => { if (previewMode && data.secondaryCtaHref && !data.secondaryCtaHref.startsWith('#')) e.preventDefault(); }}
                  >
                    {data.secondaryCtaLabel}
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      }

      case 'contact_map':
        return <ContactMapBlock data={block.data as ContactMapSectionData} previewMode={previewMode} />;

      case 'rich_text': {
        const data = block.data as RichTextSectionData;
        return (
          <div id="about" className="tsb-container" style={{ maxInlineSize: '52rem' }}>
            {data.title && <h2 className="tsb-h2" style={{ marginBlockEnd: '1rem' }}>{data.title}</h2>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', fontSize: '0.98rem', color: 'var(--sb-ink)' }}>
              {(data.paragraphs || []).map((p, idx) => <p key={idx} style={{ margin: 0 }}>{p}</p>)}
            </div>
            {data.note && (
              <div className="tsb-card" style={{ marginBlockStart: '1.25rem', padding: '0.9rem 1.1rem', color: 'var(--sb-muted)', fontSize: '0.86rem' }}>
                {data.note}
              </div>
            )}
          </div>
        );
      }
    }
  };

  return (
    <>
      {blocks.map((block, index) => {
        if (!isSectionBlock(block)) {
          return (
            <section key={index} className="tsb-section" style={{ paddingBlock: '1rem' }}>
              <div className="tsb-container">
                {block.type === 'heading' ? (
                  <h2 className="tsb-h2">{block.text}</h2>
                ) : block.type === 'button' ? (
                  <a className="tsb-btn tsb-btn-primary" href={resolveSiteHref(block.href, orgSlug, previewMode)}>{block.text}</a>
                ) : (
                  <p style={{ margin: 0 }}>{block.text}</p>
                )}
              </div>
            </section>
          );
        }

        const isSelected = Boolean(onSelectSection && selectedSectionId === block.id);
        return (
          <section
            key={block.id || index}
            className={`tsb-section${onSelectSection ? ' tsb-section-selectable' : ''}${isSelected ? ' is-selected' : ''}`}
            onClick={onSelectSection ? () => onSelectSection(block.id) : undefined}
          >
            {renderSection(block)}
          </section>
        );
      })}

      <Modal
        open={Boolean(lightboxImage)}
        footer={null}
        onCancel={() => setLightboxImage(null)}
        title={lightboxImage?.caption || 'نمایش تصویر'}
        width={760}
        centered
      >
        {lightboxImage && (
          <div style={{ aspectRatio: '4 / 3', overflow: 'hidden', borderRadius: 12 }}>
            <SiteMedia src={lightboxImage.imageUrl} alt={lightboxImage.caption || 'تصویر'} />
          </div>
        )}
      </Modal>
    </>
  );
}
