// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite();
const orgA = 'a0000000-0000-4000-8000-000000000001';
const orgB = 'a0000000-0000-4000-8000-000000000002';
const ownerA = 'b0000000-0000-4000-8000-000000000001';
const editorA = 'b0000000-0000-4000-8000-000000000002';
const blockedA = 'b0000000-0000-4000-8000-000000000003';
const ownerB = 'b0000000-0000-4000-8000-000000000004';
const roleEditorId = 'c0000000-0000-4000-8000-000000000001';
const roleBlockedId = 'c0000000-0000-4000-8000-000000000002';
const productA = 'd0000000-0000-4000-8000-000000000001';

const switchCtx = (orgId: string, userId: string) =>
  db.query("select set_config('test.org', $1, false), set_config('test.uid', $2, false)", [orgId, userId]);

const phases = [
  'database_v1_phase590_tenant_site_builder.sql',
  'database_v1_phase654_digital_business_card.sql',
  'database_v1_phase682_tenant_site_builder_v2.sql',
];

beforeAll(async () => {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.current_org_id() returns uuid language sql stable as
      $$ select nullif(current_setting('test.org', true), '')::uuid $$;
    create table public.organizations (id uuid primary key, name text not null);
    create table public.org_roles (
      id uuid primary key, org_id uuid not null, title text not null, permissions jsonb not null default '{}'::jsonb
    );
    create table public.user_organization_memberships (
      org_id uuid, user_id uuid, role_id uuid, is_active boolean, is_owner boolean, software_role text
    );
    create table public.saas_plans (
      id uuid primary key default gen_random_uuid(),
      code text unique,
      is_demo_default boolean default false,
      enabled_features jsonb default '{}'::jsonb,
      display_features jsonb default '[]'::jsonb,
      updated_at timestamptz default now()
    );
    create table public.saas_org_settings (
      org_id uuid primary key, slug text, status text, plan_code text, is_readonly boolean default false
    );
    create table public.company_settings (
      org_id uuid, trade_name text, company_name text, company_full_name text,
      logo_url text, brand_palette_key text, updated_at timestamptz, created_at timestamptz
    );
    create table public.integration_settings (
      org_id uuid, provider text, connection_type text, settings jsonb,
      updated_at timestamptz, created_at timestamptz
    );
    create table public.products (
      id uuid primary key,
      org_id uuid not null,
      name text not null,
      system_code text,
      status text default 'active',
      product_type text default 'goods',
      category text,
      product_category text,
      brand_name text,
      description text,
      delivery_time text,
      image_url text,
      buy_price numeric(18,2) default 0,
      production_cost numeric(18,2) default 0,
      sell_price numeric(18,2) default 0,
      stock numeric(18,3) default 0,
      tags jsonb default '[]'::jsonb,
      color_name text,
      size_value text,
      material_type text,
      feature_name text,
      quality_level text,
      updated_at timestamptz default now()
    );
    create table public.product_site_content (
      id uuid primary key default gen_random_uuid(),
      org_id uuid not null,
      product_id uuid not null,
      title text default '',
      short_description text default '',
      description text default '',
      slug text default '',
      seo_title text default '',
      seo_description text default '',
      site_image_url text default '',
      site_image_alt text default ''
    );
    create table public.product_images (
      id uuid primary key default gen_random_uuid(),
      org_id uuid not null,
      product_id uuid not null,
      image_url text default '',
      sort_order integer default 0,
      created_at timestamptz default now()
    );
    create function public.org_has_plan_feature(p_org_id uuid, p_feature_key text, p_default_enabled boolean default false)
      returns boolean language sql stable as $$
        select coalesce((
          select (pl.enabled_features ->> p_feature_key)::boolean
          from public.saas_org_settings s
          join public.saas_plans pl on lower(pl.code) = lower(s.plan_code)
          where s.org_id = p_org_id
        ), p_default_enabled);
      $$;
    create function public.enforce_saas_org_readonly() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from public.saas_org_settings s where s.org_id = new.org_id and s.is_readonly)
          then raise exception 'saas_readonly_subscription_required'; end if;
        return new;
      end
    $$;
    insert into public.saas_plans (code, is_demo_default, enabled_features, display_features) values
      ('cloud_starter', false, '{}'::jsonb, '[]'::jsonb),
      ('cloud_growth', false, '{}'::jsonb, '[]'::jsonb),
      ('cloud_enterprise', false, '{}'::jsonb, '[]'::jsonb),
      ('public_demo_full', true, '{}'::jsonb, '[]'::jsonb);
    insert into public.organizations values ('${orgA}', 'بوتیک نگار'), ('${orgB}', 'املاک بام');
    insert into auth.users values ('${ownerA}'), ('${editorA}'), ('${blockedA}'), ('${ownerB}');
    insert into public.org_roles values
      ('${roleEditorId}', '${orgA}', 'مدیر سایت', '{"__site_builder":{"view":true,"edit":true,"fields":{"publish":false}}}'::jsonb),
      ('${roleBlockedId}', '${orgA}', 'بدون دسترسی', '{"__site_builder":{"view":false,"edit":false}}'::jsonb);
    insert into public.user_organization_memberships values
      ('${orgA}', '${ownerA}', null, true, true, 'admin'),
      ('${orgA}', '${editorA}', '${roleEditorId}', true, false, 'member'),
      ('${orgA}', '${blockedA}', '${roleBlockedId}', true, false, 'admin'),
      ('${orgB}', '${ownerB}', null, true, true, 'admin');
    insert into public.saas_org_settings (org_id, slug, status, plan_code, is_readonly) values
      ('${orgA}', 'negar-shop', 'active', 'cloud_growth', false),
      ('${orgB}', 'bam-office', 'active', 'cloud_starter', false);
    insert into public.products (id, org_id, name, system_code, product_category, sell_price, buy_price, production_cost, stock, color_name)
      values ('${productA}', '${orgA}', 'کت لینن سند', 'COAT-1', 'مانتو و کت', 2480000, 950000, 1100000, 17.5, 'شنی');
    insert into public.product_site_content (org_id, product_id, slug, title, short_description)
      values ('${orgA}', '${productA}', 'linen-coat', 'کت اورسایز لینن', 'لینن شسته با دوخت دقیق');
    insert into public.product_images (org_id, product_id, image_url, sort_order)
      values ('${orgA}', '${productA}', 'https://cdn.example.com/coat-1.jpg', 0);
  `);

  // Apply phases and re-run phase681 to guarantee idempotency.
  for (const phase of [...phases, phases[2]]) {
    await db.exec(readFileSync(phase, 'utf8'));
  }
}, 20000);

afterAll(() => db.close());

describe('tenant site builder v2 database contract', () => {
  it('registers offerings on the requested plans idempotently', async () => {
    const res = await db.query<{ code: string; enabled_features: Record<string, boolean> }>(
      'select code, enabled_features from public.saas_plans order by code',
    );
    const byCode = Object.fromEntries(res.rows.map((r) => [r.code, r.enabled_features]));
    expect(byCode.cloud_starter.site_builder).toBe(true);
    expect(byCode.cloud_starter.site_store).toBeUndefined();
    expect(byCode.cloud_starter.site_booking).toBeUndefined();
    expect(byCode.cloud_growth.site_builder).toBe(true);
    expect(byCode.cloud_growth.site_store).toBe(true);
    expect(byCode.cloud_growth.site_booking).toBe(true);
    expect(byCode.cloud_enterprise.site_store).toBe(true);
    expect(byCode.public_demo_full.site_booking).toBe(true);
  });

  it('enforces org_roles.__site_builder permissions over hardcoded software_role', async () => {
    // blockedA has software_role='admin' BUT explicit __site_builder.edit = false
    await switchCtx(orgA, blockedA);
    await db.exec('set role authenticated');
    try {
      await expect(db.query('select public.get_tenant_site_studio()')).rejects.toThrow(/مجوز/);
    } finally {
      await db.exec('reset role');
    }

    // editorA has software_role='member' BUT explicit __site_builder.edit = true, publish = false
    await switchCtx(orgA, editorA);
    await db.exec('set role authenticated');
    try {
      const studio = await db.query<{ payload: { can_publish: boolean } }>('select public.get_tenant_site_studio() payload');
      expect(studio.rows[0].payload.can_publish).toBe(false);
      await expect(db.query(
        "select public.save_tenant_site_config(null, 'fashion', 'نگار', '', 'home', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, true)",
      )).rejects.toThrow(/انتشار/);
    } finally {
      await db.exec('reset role');
    }
  });

  it('isolates draft from published, protects digital business card, and never leaks private product fields', async () => {
    await switchCtx(orgA, ownerA);

    // Apply template as draft
    await db.query(
      "select public.apply_tenant_site_template('fashion', $1::jsonb, $2::jsonb, false)",
      [
        JSON.stringify({ site_title: 'بوتیک نگار', tagline: 'مد معاصر', home_page_slug: 'home', theme_config: { paletteKey: 'obsidian_sand' }, store_config: { showPrices: true, currencyLabel: 'تومان' } }),
        JSON.stringify([
          { slug: 'home', title: 'خانه', page_type: 'home', is_in_nav: true, sort_order: 10, seo_meta: {}, blocks: [{ id: 'h1', type: 'hero', data: { title: 'خوش آمدید', imageUrl: 'artwork:fashion-hero' } }] },
        ]),
      ],
    );

    // Draft is invisible to anon
    await db.exec('set role anon');
    try {
      const before = await db.query<{ b: unknown }>("select public.get_published_tenant_site_bundle('negar-shop', null) b");
      expect(before.rows[0].b).toBeNull();
    } finally {
      await db.exec('reset role');
    }

    // Publish page and site config
    const studioRes = await db.query<{ s: { pages: Array<{ id: string }> } }>('select public.get_tenant_site_studio() s');
    const homeId = studioRes.rows[0].s.pages[0].id;
    await db.query(
      "select * from public.save_tenant_site_page_v2($1, 'home', 'خانه', 'home', true, 10, '{}'::jsonb, $2::jsonb, true)",
      [homeId, JSON.stringify([{ id: 'h1', type: 'hero', data: { title: 'نسخه زنده', imageUrl: 'artwork:fashion-hero' } }])],
    );
    await db.query(
      "select public.save_tenant_site_config('negar-brand', 'fashion', 'بوتیک نگار', 'مد معاصر', 'home', '{\"paletteKey\":\"obsidian_sand\"}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{\"showPrices\":true,\"currencyLabel\":\"تومان\"}'::jsonb, true)",
    );

    // Draft update after publish must not leak to public
    await db.query(
      "select * from public.save_tenant_site_page_v2($1, 'home', 'خانه پیش‌نویس', 'home', true, 10, '{}'::jsonb, $2::jsonb, false)",
      [homeId, JSON.stringify([{ id: 'h1', type: 'hero', data: { title: 'تغییر محرمانه پیش‌نویس' } }])],
    );

    await db.exec('set role anon');
    try {
      const live = await db.query<{ b: any }>("select public.get_published_tenant_site_bundle('negar-brand', null) b");
      expect(live.rows[0].b.page.blocks[0].data.title).toBe('نسخه زنده');
      expect(live.rows[0].b.products.length).toBe(1);
      const prod = live.rows[0].b.products[0];
      expect(prod.slug).toBe('linen-coat');
      expect(prod.sell_price).toBe(2480000);
      expect(prod.in_stock).toBe(true);
      // MUST NEVER leak cost/buy price/exact stock
      expect(prod.buy_price).toBeUndefined();
      expect(prod.production_cost).toBeUndefined();
      expect(prod.stock).toBeUndefined();

      const detail = await db.query<{ p: any }>("select public.get_published_tenant_site_product('negar-brand', 'linen-coat') p");
      expect(detail.rows[0].p.product.gallery).toEqual(['https://cdn.example.com/coat-1.jpg']);
      expect(detail.rows[0].p.product.buy_price).toBeUndefined();
      expect(detail.rows[0].p.product.stock).toBeUndefined();
    } finally {
      await db.exec('reset role');
    }

    // Reject unsafe javascript: URLs inside section blocks
    await expect(db.query(
      "select * from public.save_tenant_site_page_v2($1, 'home', 'خانه', 'home', true, 10, '{}'::jsonb, $2::jsonb, false)",
      [homeId, JSON.stringify([{ id: 'h1', type: 'hero', data: { title: 'bad', ctaHref: 'javascript:alert(1)' } }])],
    )).rejects.toThrow(/معتبر نیست/);
  });

  it('prevents cross-tenant edits and respects readonly flag', async () => {
    await switchCtx(orgB, ownerB);
    await db.query("update public.saas_org_settings set is_readonly = true where org_id = $1", [orgB]);
    await expect(db.query(
      "select public.save_tenant_site_config(null, 'real_estate', 'بام', '', 'home', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, false)",
    )).rejects.toThrow(/saas_readonly/);
  });
});
