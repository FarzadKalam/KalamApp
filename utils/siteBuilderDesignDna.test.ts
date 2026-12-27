import { describe, expect, it } from 'vitest';
import {
  generateUniqueDesignDna,
  normalizeSiteTheme,
  resolveSiteCssVariables,
  SITE_PALETTES,
} from './siteBuilderDesignDna';
import { SITE_TEMPLATES } from './siteBuilderTemplates';
import { buildTenantProductPath, buildTenantSitePath, isSafeSiteHref, validateSiteBlocks } from './tenantSiteBuilder';

describe('site builder templates and anti-sameness Design DNA', () => {
  it('validates all 6 starter templates and every section block inside them', () => {
    expect(SITE_TEMPLATES.map((t) => t.key).sort()).toEqual([
      'academy',
      'beauty_salon',
      'fashion',
      'jewelry',
      'real_estate',
      'service_studio',
    ]);

    for (const tpl of SITE_TEMPLATES) {
      expect(tpl.pages.length).toBeGreaterThanOrEqual(3);
      expect(tpl.pages.some((p) => p.slug === 'home')).toBe(true);
      for (const page of tpl.pages) {
        expect(validateSiteBlocks(page.blocks), `${tpl.key}/${page.slug}`).toBeNull();
      }
    }
  });

  it('generates distinct valid Design DNA variations from the same baseline', () => {
    const base = normalizeSiteTheme(SITE_TEMPLATES[0].defaultTheme);
    const v1 = generateUniqueDesignDna(base, 'fashion', 'seed-alpha');
    const v2 = generateUniqueDesignDna(v1, 'fashion', 'seed-beta');

    expect(v1.paletteKey).not.toBe(base.paletteKey);
    expect(v1.heroStyle).not.toBe(base.heroStyle);
    expect(v1.headerStyle).not.toBe(base.headerStyle);
    expect(v2.paletteKey).not.toBe(v1.paletteKey);
    expect(Object.keys(SITE_PALETTES)).toContain(v1.paletteKey);
    expect(Object.keys(SITE_PALETTES)).toContain(v2.paletteKey);
  });

  it('resolves CSS variables for brand_sync, light, dark, and auto modes', () => {
    const brand = {
      name: 'برند تستی',
      logo_url: null,
      palette_key: null,
      theme: { primary_color: '#1655cc' },
    };

    const synced = resolveSiteCssVariables({ paletteKey: 'brand_sync', colorMode: 'light' }, brand);
    expect(synced['--sb-primary'].toLowerCase()).toBe('#1655cc');
    expect(synced['--sb-bg']).toBe(SITE_PALETTES.brand_sync.lightBg);

    const dark = resolveSiteCssVariables({ paletteKey: 'champagne_noir', colorMode: 'dark' }, brand);
    expect(dark['--sb-bg']).toBe(SITE_PALETTES.champagne_noir.darkBg);

    const autoOverridden = resolveSiteCssVariables(
      { paletteKey: 'emerald_stone', colorMode: 'auto' },
      brand,
      'dark',
    );
    expect(autoOverridden['--sb-bg']).toBe(SITE_PALETTES.emerald_stone.darkBg);
  });

  it('enforces safe URLs and builds tenant paths cleanly', () => {
    expect(isSafeSiteHref('https://example.com', true)).toBe(true);
    expect(isSafeSiteHref('tel:+982100000000', true)).toBe(true);
    expect(isSafeSiteHref('#contact', true)).toBe(true);
    expect(isSafeSiteHref('javascript:alert(1)', true)).toBe(false);
    expect(isSafeSiteHref('//evil.example/x', true)).toBe(false);
    expect(isSafeSiteHref('http://insecure.example', true)).toBe(false);

    expect(buildTenantSitePath('my-org')).toBe('/site/my-org');
    expect(buildTenantSitePath('my-org', 'home')).toBe('/site/my-org');
    expect(buildTenantSitePath('my-org', 'shop')).toBe('/site/my-org/shop');
    expect(buildTenantProductPath('my-org', 'linen-coat')).toBe('/site/my-org/p/linen-coat');
  });

  it('rejects unsafe image or link URLs inside v2 section blocks', () => {
    expect(validateSiteBlocks([
      { id: 'hero-1', type: 'hero', data: { title: 'x', imageUrl: 'javascript:alert(1)' } },
    ])).toContain('تصویر');

    expect(validateSiteBlocks([
      { id: 'hero-2', type: 'hero', data: { title: 'x', ctaHref: 'http://evil.example' } },
    ])).toContain('HTTPS');

    expect(validateSiteBlocks([
      { id: 'hero-3', type: 'hero', data: { title: 'x', imageUrl: 'artwork:fashion-hero', ctaHref: '#products' } },
    ])).toBeNull();
  });
});
