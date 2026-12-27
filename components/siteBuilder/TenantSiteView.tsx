import { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ArrowRightOutlined, PhoneOutlined, ShoppingOutlined, MessageOutlined } from '@ant-design/icons';
import { normalizeSiteTheme, resolveSiteCssVariables } from '../../utils/siteBuilderDesignDna';
import { getCardPhoneHref, type CardBrand } from '../../utils/digitalBusinessCard';
import { buildTenantProductPath, buildTenantSitePath, buildTenantSiteUrl, formatSitePrice } from '../../utils/tenantSiteBuilder';
import { SiteFooter, SiteHeader } from './SiteHeaderFooter';
import SectionRenderer from './SectionRenderer';
import SiteMedia from './TemplateArtwork';
import type {
  PublicSiteProduct, PublicSiteSnapshot, SiteNavPageItem, SitePageSeoMeta, TenantSiteBlock,
} from '../../utils/siteBuilderTypes';
import './tenantSite.css';

type SiteShellProps = {
  brand: CardBrand;
  orgSlug: string;
  site: PublicSiteSnapshot;
  navPages: SiteNavPageItem[];
  currentPageSlug: string;
  pageTitle?: string;
  seoMeta?: SitePageSeoMeta;
  blocks?: TenantSiteBlock[];
  products?: PublicSiteProduct[];
  productDetail?: {
    product: PublicSiteProduct;
    related: PublicSiteProduct[];
  };
  whiteLabel?: boolean;
  previewMode?: boolean;
  selectedSectionId?: string | null;
  onSelectSection?: (id: string) => void;
  onNavigatePage?: (slug: string) => void;
  onSelectProduct?: (product: PublicSiteProduct) => void;
  includeSeoHead?: boolean;
};

function ProductDetailContent({
  product,
  related,
  site,
  orgSlug,
  previewMode,
  onNavigatePage,
  onSelectProduct,
}: {
  product: PublicSiteProduct;
  related: PublicSiteProduct[];
  site: PublicSiteSnapshot;
  orgSlug: string;
  previewMode?: boolean;
  onNavigatePage?: (slug: string) => void;
  onSelectProduct?: (product: PublicSiteProduct) => void;
}) {
  const images = useMemo(() => {
    const list = [product.image_url, ...(product.gallery || [])]
      .map((u) => String(u || '').trim())
      .filter(Boolean);
    return Array.from(new Set(list));
  }, [product.gallery, product.image_url]);

  const [activeIdx, setActiveIdx] = useState(0);
  const store = site.store_config;
  const phoneHref = getCardPhoneHref(store.contactPhone || site.footer_config?.phone);
  const waNum = String(store.whatsappNumber || '').replace(/\D+/g, '');
  const waText = encodeURIComponent(`سلام، دربارهٔ «${product.title}» سوال دارم.`);
  const specs = Object.entries(product.specs || {}).filter(([, val]) => Boolean(val));

  return (
    <div className="tsb-container" style={{ paddingBlock: '2rem 3rem' }}>
      <nav aria-label="مسیر صفحه" style={{ marginBlockEnd: '1.25rem', fontSize: '0.86rem', color: 'var(--sb-muted)' }}>
        <a
          href={previewMode ? '#home' : buildTenantSitePath(orgSlug, 'home')}
          onClick={(e) => { if (onNavigatePage) { e.preventDefault(); onNavigatePage('home'); } }}
        >
          <ArrowRightOutlined aria-hidden="true" /> بازگشت به صفحهٔ اصلی
        </a>
        {product.category && <span> / {product.category}</span>}
      </nav>

      <div className="tsb-product-detail-grid">
        <div>
          <div className="tsb-card" style={{ aspectRatio: '4 / 3', overflow: 'hidden' }}>
            <SiteMedia src={images[activeIdx] || product.image_url} alt={product.image_alt || product.title} loading="eager" />
          </div>
          {images.length > 1 && (
            <div className="tsb-thumbs">
              {images.map((url, idx) => (
                <button
                  key={url}
                  type="button"
                  className={`tsb-thumb${idx === activeIdx ? ' is-active' : ''}`}
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`تصویر ${idx + 1}`}
                >
                  <SiteMedia src={url} alt={product.title} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {product.category && <span className="tsb-eyebrow">{product.category}</span>}
            <span className="tsb-spec-chip">{product.in_stock ? 'موجود' : 'ناموجود'}</span>
          </div>
          <h1 className="tsb-h1" style={{ fontSize: 'clamp(1.5rem, 1.2rem + 1vw, 2.25rem)' }}>{product.title}</h1>
          {product.short_description && (
            <p style={{ margin: 0, color: 'var(--sb-muted)' }}>{product.short_description}</p>
          )}
          <div className="tsb-card-price" style={{ fontSize: '1.45rem' }}>
            {store.showPrices ? formatSitePrice(product.sell_price, store.currencyLabel) : 'استعلام قیمت'}
          </div>
          {product.delivery_time && (
            <div className="tsb-card-meta">زمان تحویل / انجام: {product.delivery_time}</div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', paddingBlock: '0.5rem' }}>
            {waNum && (
              <a
                href={`https://wa.me/${waNum}?text=${waText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="tsb-btn tsb-btn-primary"
                onClick={(e) => { if (previewMode) e.preventDefault(); }}
              >
                <MessageOutlined aria-hidden="true" /> {store.ctaLabel || 'سفارش از طریق واتس‌اپ'}
              </a>
            )}
            {phoneHref && (
              <a
                href={phoneHref}
                className={`tsb-btn ${waNum ? 'tsb-btn-secondary' : 'tsb-btn-primary'}`}
                onClick={(e) => { if (previewMode) e.preventDefault(); }}
              >
                <PhoneOutlined aria-hidden="true" /> تماس تلفنی
              </a>
            )}
            {!waNum && !phoneHref && (
              <span className="tsb-btn tsb-btn-secondary">
                <ShoppingOutlined aria-hidden="true" /> خرید آنلاین به‌زودی فعال می‌شود
              </span>
            )}
          </div>

          {specs.length > 0 && (
            <div className="tsb-card" style={{ padding: '1rem' }}>
              <strong style={{ display: 'block', marginBlockEnd: '0.65rem' }}>مشخصات</strong>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '0.45rem 1rem', fontSize: '0.9rem' }}>
                {specs.map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt style={{ color: 'var(--sb-muted)' }}>
                      {k === 'color' ? 'رنگ' : k === 'size' ? 'سایز' : k === 'material' ? 'جنس' : k === 'quality' ? 'کیفیت' : k}
                    </dt>
                    <dd style={{ margin: 0, fontWeight: 600 }}>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {product.description && (
            <div className="tsb-card" style={{ padding: '1.15rem', whiteSpace: 'pre-line', fontSize: '0.94rem' }}>
              <strong style={{ display: 'block', marginBlockEnd: '0.5rem' }}>توضیحات تکمیلی</strong>
              {product.description}
            </div>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <section style={{ marginBlockStart: '3rem' }}>
          <h2 className="tsb-h2" style={{ marginBlockEnd: '1.25rem' }}>موارد مرتبط</h2>
          <div className="tsb-grid tsb-grid-4">
            {related.map((item) => (
              <a
                key={item.id}
                href={previewMode ? `#product-${item.slug}` : buildTenantProductPath(orgSlug, item.slug)}
                className="tsb-card"
                onClick={(e) => {
                  if (onSelectProduct) { e.preventDefault(); onSelectProduct(item); }
                }}
              >
                <div className="tsb-product-media">
                  <SiteMedia src={item.image_url} alt={item.title} />
                </div>
                <div className="tsb-card-body">
                  <h3 className="tsb-h3">{item.title}</h3>
                  <span className="tsb-card-price">
                    {store.showPrices ? formatSitePrice(item.sell_price, store.currencyLabel) : 'استعلام قیمت'}
                  </span>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function TenantSiteView({
  brand,
  orgSlug,
  site,
  navPages,
  currentPageSlug,
  pageTitle,
  seoMeta,
  blocks = [],
  products = [],
  productDetail,
  whiteLabel = false,
  previewMode = false,
  selectedSectionId,
  onSelectSection,
  onNavigatePage,
  onSelectProduct,
  includeSeoHead = true,
}: SiteShellProps) {
  const [visitorMode, setVisitorMode] = useState<'light' | 'dark' | null>(null);
  const theme = useMemo(() => normalizeSiteTheme(site.theme_config), [site.theme_config]);
  const cssVars = useMemo(
    () => resolveSiteCssVariables(theme, brand, visitorMode),
    [theme, brand, visitorMode],
  );

  const toggleVisitorMode = () => {
    setVisitorMode((curr) => (curr === null ? 'dark' : curr === 'dark' ? 'light' : null));
  };

  const titleText = productDetail
    ? (productDetail.product.seo_title || `${productDetail.product.title} | ${site.site_title || brand.name}`)
    : (seoMeta?.title || [pageTitle, site.seo_defaults?.titleSuffix || site.site_title || brand.name].filter(Boolean).join(' | '));
  const descText = productDetail
    ? (productDetail.product.seo_description || productDetail.product.short_description || '')
    : (seoMeta?.description || site.seo_defaults?.description || site.tagline || '');
  const canonicalUrl = orgSlug
    ? (productDetail
      ? new URL(buildTenantProductPath(orgSlug, productDetail.product.slug), buildTenantSiteUrl(orgSlug)).href
      : buildTenantSiteUrl(orgSlug, currentPageSlug))
    : '';

  const faqItems = blocks
    .filter((b) => b.type === 'faq')
    .flatMap((b) => ((b as { data?: { items?: Array<{ question: string; answer: string }> } }).data?.items || []));

  const jsonLd = productDetail
    ? {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: productDetail.product.title,
      description: descText,
      image: productDetail.product.image_url || undefined,
      offers: productDetail.product.sell_price && site.store_config?.showPrices
        ? {
          '@type': 'Offer',
          price: productDetail.product.sell_price,
          priceCurrency: 'IRR',
          availability: productDetail.product.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        }
        : undefined,
    }
    : faqItems.length > 0
      ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faqItems.map((i) => ({
          '@type': 'Question',
          name: i.question,
          acceptedAnswer: { '@type': 'Answer', text: i.answer },
        })),
      }
      : {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: site.site_title || brand.name,
        url: canonicalUrl || undefined,
      };

  return (
    <div
      className="tsb-site-shell"
      dir="rtl"
      style={cssVars}
      data-color-mode={theme.colorMode}
      data-visitor-mode={visitorMode || undefined}
      data-surface={theme.surfaceStyle}
      data-radius={theme.radiusPreset}
      data-density={theme.density}
      data-pattern={theme.patternStyle}
      data-typography={theme.typographyStyle}
    >
      {includeSeoHead && (
        <Helmet>
          <title>{titleText}</title>
          {descText && <meta name="description" content={descText} />}
          {seoMeta?.noindex && <meta name="robots" content="noindex, nofollow" />}
          {canonicalUrl && <link rel="canonical" href={canonicalUrl} />}
          <meta property="og:title" content={titleText} />
          {descText && <meta property="og:description" content={descText} />}
          <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
        </Helmet>
      )}

      <SiteHeader
        brand={brand}
        siteTitle={site.site_title}
        orgSlug={orgSlug}
        headerStyle={theme.headerStyle}
        header={site.header_config || { showLogo: true, showSearch: false, sticky: true }}
        navPages={navPages}
        currentPageSlug={currentPageSlug}
        previewMode={previewMode}
        onNavigatePage={onNavigatePage}
      />

      <main>
        {productDetail ? (
          <ProductDetailContent
            product={productDetail.product}
            related={productDetail.related}
            site={site}
            orgSlug={orgSlug}
            previewMode={previewMode}
            onNavigatePage={onNavigatePage}
            onSelectProduct={onSelectProduct}
          />
        ) : (
          <SectionRenderer
            blocks={blocks}
            theme={theme}
            storeConfig={site.store_config}
            orgSlug={orgSlug}
            products={products}
            previewMode={previewMode}
            selectedSectionId={selectedSectionId}
            onSelectSection={onSelectSection}
            onSelectProduct={onSelectProduct}
          />
        )}
      </main>

      <SiteFooter
        brand={brand}
        siteTitle={site.site_title}
        orgSlug={orgSlug}
        footer={site.footer_config || { summary: '', showBrandCredit: true, links: [], socials: [] }}
        colorMode={theme.colorMode}
        visitorMode={visitorMode}
        onToggleVisitorMode={toggleVisitorMode}
        whiteLabel={whiteLabel}
        previewMode={previewMode}
        onNavigatePage={onNavigatePage}
      />
    </div>
  );
}
