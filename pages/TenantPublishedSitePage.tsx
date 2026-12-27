import React, { useEffect, useState } from 'react';
import { Alert, Button, Spin, Typography } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { supabasePublic } from '../supabaseClient';
import TenantSiteView from '../components/siteBuilder/TenantSiteView';
import { buildTenantSitePath, renderSiteBlocks, validateSiteBlocks } from '../utils/tenantSiteBuilder';
import type { PublicProductBundle, PublicSiteBundle } from '../utils/siteBuilderTypes';

type LegacyPayload = {
  title: string;
  slug: string;
  blocks: unknown;
  published_at?: string;
};

type Props = {
  mode?: 'page' | 'product';
};

const TenantPublishedSitePage: React.FC<Props> = ({ mode = 'page' }) => {
  const { orgSlug = '', pageSlug = '', productSlug = '' } = useParams<{
    orgSlug: string;
    pageSlug?: string;
    productSlug?: string;
  }>();
  const navigate = useNavigate();

  const [siteBundle, setSiteBundle] = useState<PublicSiteBundle | null>(null);
  const [productBundle, setProductBundle] = useState<PublicProductBundle | null>(null);
  const [legacyPayload, setLegacyPayload] = useState<LegacyPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSiteBundle(null);
    setProductBundle(null);
    setLegacyPayload(null);

    void (async () => {
      try {
        if (mode === 'product') {
          const { data, error } = await supabasePublic.rpc('get_published_tenant_site_product', {
            p_org_slug: orgSlug,
            p_product_slug: productSlug,
          });
          if (!active) return;
          if (!error && data && data.product && data.site) {
            setProductBundle(data as PublicProductBundle);
          }
          return;
        }

        const { data, error } = await supabasePublic.rpc('get_published_tenant_site_bundle', {
          p_org_slug: orgSlug,
          p_page_slug: pageSlug || null,
        });
        if (!active) return;
        if (!error && data && data.page && data.site && validateSiteBlocks(data.page.blocks) === null) {
          setSiteBundle(data as PublicSiteBundle);
          return;
        }

        // Fallback to legacy Phase 590 page RPC so existing published pages stay live untouched.
        if (pageSlug) {
          const legacyRes = await supabasePublic.rpc('get_published_site_page', {
            p_org_slug: orgSlug,
            p_page_slug: pageSlug,
          });
          if (!active) return;
          const candidate = !legacyRes.error && legacyRes.data?.[0] ? legacyRes.data[0] : null;
          if (candidate && validateSiteBlocks(candidate.blocks) === null) {
            setLegacyPayload(candidate as LegacyPayload);
          }
        }
      } catch {
        // Leave state empty to show clean not-found message.
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [mode, orgSlug, pageSlug, productSlug]);

  if (loading) {
    return (
      <main dir="rtl" style={{ minHeight: '70dvh', display: 'grid', placeItems: 'center' }}>
        <Spin size="large" aria-label="در حال بارگذاری سایت" />
      </main>
    );
  }

  if (productBundle) {
    return (
      <TenantSiteView
        brand={productBundle.brand}
        orgSlug={productBundle.org_slug}
        site={productBundle.site}
        navPages={productBundle.nav_pages || []}
        currentPageSlug="shop"
        whiteLabel={productBundle.entitlements?.white_label === true}
        productDetail={{
          product: productBundle.product,
          related: productBundle.related_products || [],
        }}
        onNavigatePage={(slug) => navigate(buildTenantSitePath(productBundle.org_slug, slug))}
        onSelectProduct={(prod) => navigate(`/site/${encodeURIComponent(productBundle.org_slug)}/p/${encodeURIComponent(prod.slug)}`)}
      />
    );
  }

  if (siteBundle) {
    return (
      <TenantSiteView
        brand={siteBundle.brand}
        orgSlug={siteBundle.org_slug}
        site={siteBundle.site}
        navPages={siteBundle.nav_pages || []}
        currentPageSlug={siteBundle.page.slug}
        pageTitle={siteBundle.page.title}
        seoMeta={siteBundle.page.seo_meta}
        blocks={siteBundle.page.blocks}
        products={siteBundle.products || []}
        whiteLabel={siteBundle.entitlements?.white_label === true}
        onNavigatePage={(slug) => navigate(buildTenantSitePath(siteBundle.org_slug, slug))}
        onSelectProduct={(prod) => navigate(`/site/${encodeURIComponent(siteBundle.org_slug)}/p/${encodeURIComponent(prod.slug)}`)}
      />
    );
  }

  if (legacyPayload) {
    return (
      <main dir="rtl" style={{ maxWidth: 900, margin: '40px auto', padding: 24 }}>
        <Typography.Title>{legacyPayload.title}</Typography.Title>
        {renderSiteBlocks(legacyPayload.blocks)}
      </main>
    );
  }

  return (
    <main dir="rtl" style={{ maxWidth: 640, margin: '64px auto', padding: 24 }}>
      <Alert
        type="info"
        showIcon
        message="این صفحه پیدا نشد یا هنوز منتشر نشده است."
        action={pageSlug ? (
          <Button onClick={() => navigate(buildTenantSitePath(orgSlug))}>بازگشت به صفحهٔ اصلی</Button>
        ) : undefined}
      />
    </main>
  );
};

export default TenantPublishedSitePage;
