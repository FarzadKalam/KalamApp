import { useState } from 'react';
import {
  CloseOutlined, EnvironmentOutlined, MailOutlined, MenuOutlined,
  MoonOutlined, PhoneOutlined, SafetyCertificateOutlined, SunOutlined,
} from '@ant-design/icons';
import { CardNetworkIcon } from '../businessCard/DigitalCardPreview';
import { normalizePublicAssetUrl } from '../../utils/assetUrl';
import {
  getCardNetwork, getCardPhoneHref, getCardSocialUrl, type CardBrand,
} from '../../utils/digitalBusinessCard';
import { buildTenantSitePath, isSafeSiteHref } from '../../utils/tenantSiteBuilder';
import type {
  SiteColorMode, SiteFooterConfig, SiteHeaderConfig, SiteHeaderStyle, SiteNavPageItem,
} from '../../utils/siteBuilderTypes';

export const resolveSiteHref = (rawHref: string | undefined, _orgSlug: string, previewMode?: boolean) => {
  const href = String(rawHref || '').trim();
  if (!href) return '#';
  if (!isSafeSiteHref(href, true)) return '#';
  if (href.startsWith('#') || href.startsWith('tel:') || href.startsWith('mailto:') || /^https:\/\//i.test(href)) {
    return href;
  }
  if (previewMode) return href;
  return href;
};

type HeaderProps = {
  brand: CardBrand;
  siteTitle: string;
  orgSlug: string;
  headerStyle: SiteHeaderStyle;
  header: SiteHeaderConfig;
  navPages: SiteNavPageItem[];
  currentPageSlug: string;
  previewMode?: boolean;
  onNavigatePage?: (slug: string) => void;
};

export function SiteHeader({
  brand,
  siteTitle,
  orgSlug,
  headerStyle,
  header,
  navPages,
  currentPageSlug,
  previewMode = false,
  onNavigatePage,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const logoUrl = header.showLogo ? normalizePublicAssetUrl(brand.logo_url) : '';
  const displayName = siteTitle || brand.name || 'وب‌سایت سازمان';

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, slug?: string, rawHref?: string) => {
    setMenuOpen(false);
    if (slug && onNavigatePage) {
      e.preventDefault();
      onNavigatePage(slug);
      return;
    }
    if (previewMode && rawHref && !rawHref.startsWith('#')) {
      e.preventDefault();
    }
  };

  return (
    <header
      className={`tsb-header${header.sticky ? ' is-sticky' : ''}`}
      data-header={headerStyle}
    >
      <div className="tsb-container tsb-header-inner">
        <a
          className="tsb-brand"
          href={previewMode ? '#home' : buildTenantSitePath(orgSlug, 'home')}
          onClick={(e) => handleLinkClick(e, 'home', '#home')}
        >
          {header.showLogo && (
            <span className="tsb-brand-mark" aria-hidden="true">
              {logoUrl ? <img src={logoUrl} alt="" /> : displayName.slice(0, 1)}
            </span>
          )}
          <span className="truncate">{displayName}</span>
        </a>

        <nav className="tsb-nav" aria-label="ناوبری اصلی">
          <button
            type="button"
            className="tsb-nav-toggle"
            aria-expanded={menuOpen}
            aria-controls="tsb-primary-nav-list"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <CloseOutlined aria-hidden="true" /> : <MenuOutlined aria-hidden="true" />}
            <span className="sr-only">منو</span>
          </button>

          <ul id="tsb-primary-nav-list" className={`tsb-nav-list${menuOpen ? ' is-open' : ''}`}>
            {navPages.map((page) => {
              const active = page.slug === currentPageSlug;
              const href = previewMode ? `#page-${page.slug}` : buildTenantSitePath(orgSlug, page.slug);
              return (
                <li key={page.slug}>
                  <a
                    className="tsb-nav-link"
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => handleLinkClick(e, page.slug, href)}
                  >
                    {page.title}
                  </a>
                </li>
              );
            })}
            {(header.extraLinks || []).map((link, idx) => (
              <li key={`${link.label}-${idx}`}>
                <a
                  className="tsb-nav-link"
                  href={resolveSiteHref(link.href, orgSlug, previewMode)}
                  target={/^https:\/\//i.test(link.href) ? '_blank' : undefined}
                  rel={/^https:\/\//i.test(link.href) ? 'noopener noreferrer' : undefined}
                  onClick={(e) => handleLinkClick(e, undefined, link.href)}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="tsb-header-actions">
          {header.ctaLabel && (
            <a
              className="tsb-btn tsb-btn-primary tsb-desktop-cta"
              href={resolveSiteHref(header.ctaHref, orgSlug, previewMode)}
              target={header.ctaHref && /^https:\/\//i.test(header.ctaHref) ? '_blank' : undefined}
              rel={header.ctaHref && /^https:\/\//i.test(header.ctaHref) ? 'noopener noreferrer' : undefined}
              onClick={(e) => handleLinkClick(e, undefined, header.ctaHref)}
            >
              {header.ctaLabel}
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

type FooterProps = {
  brand: CardBrand;
  siteTitle: string;
  orgSlug: string;
  footer: SiteFooterConfig;
  colorMode: SiteColorMode;
  visitorMode: 'light' | 'dark' | null;
  onToggleVisitorMode?: () => void;
  whiteLabel?: boolean;
  previewMode?: boolean;
  onNavigatePage?: (slug: string) => void;
};

export function SiteFooter({
  brand,
  siteTitle,
  orgSlug,
  footer,
  colorMode,
  visitorMode,
  onToggleVisitorMode,
  whiteLabel = false,
  previewMode = false,
  onNavigatePage,
}: FooterProps) {
  const displayName = siteTitle || brand.name || 'وب‌سایت سازمان';
  const showCredit = !(whiteLabel && footer.showBrandCredit === false);
  const phoneHref = getCardPhoneHref(footer.phone);

  return (
    <footer className="tsb-footer">
      <div className="tsb-container">
        <div className="tsb-footer-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <strong style={{ fontSize: '1.08rem' }}>{displayName}</strong>
            {footer.summary && (
              <p style={{ margin: 0, color: 'var(--sb-muted)', fontSize: '0.9rem', maxInlineSize: '30rem' }}>
                {footer.summary}
              </p>
            )}
            {footer.trustBadgeText && (
              <div className="tsb-eyebrow" style={{ alignSelf: 'flex-start' }}>
                <SafetyCertificateOutlined aria-hidden="true" />
                <span>{footer.trustBadgeText}</span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <strong style={{ fontSize: '0.95rem' }}>دسترسی سریع</strong>
            {(footer.links || []).map((link, idx) => (
              <a
                key={`${link.label}-${idx}`}
                href={resolveSiteHref(link.href, orgSlug, previewMode)}
                onClick={(e) => {
                  if (previewMode && !link.href.startsWith('#')) e.preventDefault();
                }}
                style={{ color: 'var(--sb-muted)', fontSize: '0.88rem' }}
              >
                {link.label}
              </a>
            ))}
            <a
              href={previewMode ? '#policy' : buildTenantSitePath(orgSlug, 'policy')}
              onClick={(e) => {
                if (onNavigatePage) {
                  e.preventDefault();
                  onNavigatePage('policy');
                }
              }}
              style={{ color: 'var(--sb-muted)', fontSize: '0.88rem' }}
            >
              قوانین و حریم خصوصی
            </a>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <strong style={{ fontSize: '0.95rem' }}>راه‌های ارتباطی</strong>
            {footer.phone && (
              <a href={phoneHref || '#'} style={{ color: 'var(--sb-muted)', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <PhoneOutlined aria-hidden="true" />
                <bdi dir="ltr">{footer.phone}</bdi>
              </a>
            )}
            {footer.email && (
              <a href={`mailto:${footer.email}`} style={{ color: 'var(--sb-muted)', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <MailOutlined aria-hidden="true" />
                <bdi dir="ltr">{footer.email}</bdi>
              </a>
            )}
            {footer.address && (
              <span style={{ color: 'var(--sb-muted)', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <EnvironmentOutlined aria-hidden="true" />
                <span>{footer.address}</span>
              </span>
            )}
            {(footer.socials || []).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBlockStart: '0.35rem' }}>
                {footer.socials.map((soc, idx) => {
                  const href = getCardSocialUrl(soc.network, soc.url);
                  const label = soc.label || getCardNetwork(soc.network).label;
                  if (!href) return null;
                  return (
                    <a
                      key={`${soc.network}-${idx}`}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={label}
                      className="tsb-pill"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      onClick={(e) => { if (previewMode) e.preventDefault(); }}
                    >
                      <CardNetworkIcon network={soc.network} />
                      <span>{label}</span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="tsb-footer-bottom">
          <span>{footer.copyrightText || `© ${displayName}`}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {colorMode === 'auto' && onToggleVisitorMode && (
              <button
                type="button"
                className="tsb-pill"
                onClick={onToggleVisitorMode}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                {visitorMode === 'dark' ? <SunOutlined aria-hidden="true" /> : <MoonOutlined aria-hidden="true" />}
                <span>{visitorMode === 'dark' ? 'نمای روشن' : visitorMode === 'light' ? 'هماهنگ با دستگاه' : 'نمای تیره'}</span>
              </button>
            )}
            {showCredit && (
              <a
                href="https://tazesystem.ir"
                target="_blank"
                rel="noopener noreferrer"
                style={{ opacity: 0.78 }}
              >
                ساخته‌شده با تازه سیستم
              </a>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
