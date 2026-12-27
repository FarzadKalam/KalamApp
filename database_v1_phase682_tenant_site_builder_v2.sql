begin;

-- 1) Register site builder offerings in saas_offering_keys() while preserving every existing key.
create or replace function public.saas_offering_keys() returns jsonb
language sql immutable
set search_path to 'public'
as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","mobile_android_app","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox","site_builder","site_store","site_booking"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

-- Enable site_builder on Starter+, and site_store / site_booking on Growth+ (only when key is absent).
update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb) || jsonb_build_object('site_builder', true)
where (lower(coalesce(code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_enterprise', 'public_demo_full') or coalesce(is_demo_default, false) = true)
  and not (coalesce(enabled_features, '{}'::jsonb) ? 'site_builder');

update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb) || jsonb_build_object('site_store', true)
where (lower(coalesce(code, '')) in ('cloud_growth', 'cloud_enterprise', 'public_demo_full') or coalesce(is_demo_default, false) = true)
  and not (coalesce(enabled_features, '{}'::jsonb) ? 'site_store');

update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb) || jsonb_build_object('site_booking', true)
where (lower(coalesce(code, '')) in ('cloud_growth', 'cloud_enterprise', 'public_demo_full') or coalesce(is_demo_default, false) = true)
  and not (coalesce(enabled_features, '{}'::jsonb) ? 'site_booking');

-- Idempotently append Persian display_features bullets for pricing cards.
update public.saas_plans p
set display_features = coalesce(
      case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end,
      '[]'::jsonb
    ) || jsonb_build_array(jsonb_build_object('text', 'سایت‌ساز ویترینی و کارت ویزیت دیجیتال', 'featured', false)),
    updated_at = now()
where lower(coalesce(p.code, '')) = 'cloud_starter'
  and not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end) elem
    where coalesce(case when jsonb_typeof(elem) = 'string' then elem #>> '{}' else elem ->> 'text' end, '') = 'سایت‌ساز ویترینی و کارت ویزیت دیجیتال'
  );

update public.saas_plans p
set display_features = coalesce(
      case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end,
      '[]'::jsonb
    ) || jsonb_build_array(jsonb_build_object('text', 'سایت‌ساز، فروشگاه و رزرو آنلاین', 'featured', false)),
    updated_at = now()
where lower(coalesce(p.code, '')) in ('cloud_growth', 'cloud_enterprise', 'public_demo_full')
  and not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end) elem
    where coalesce(case when jsonb_typeof(elem) = 'string' then elem #>> '{}' else elem ->> 'text' end, '') = 'سایت‌ساز، فروشگاه و رزرو آنلاین'
  );

-- 2) Role-aware permission helpers (prefer org_roles.permissions.__site_builder over hardcoded software_role).
create or replace function public.can_manage_tenant_site_pages(p_org_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(exists (
    select 1
    from public.user_organization_memberships m
    left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
      and m.is_active = true
      and p_org_id = public.current_org_id()
      and (
        m.is_owner = true
        or (
          case
            when m.role_id is not null and jsonb_typeof(r.permissions) = 'object' and (r.permissions ? '__site_builder')
              then coalesce((r.permissions -> '__site_builder' ->> 'edit')::boolean, false)
            else lower(coalesce(m.software_role, '')) in ('super_admin', 'admin', 'manager')
          end
        )
      )
  ), false);
$$;
revoke all on function public.can_manage_tenant_site_pages(uuid) from public, anon;
grant execute on function public.can_manage_tenant_site_pages(uuid) to authenticated;

create or replace function public.can_publish_tenant_site_pages(p_org_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(exists (
    select 1
    from public.user_organization_memberships m
    left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
      and m.is_active = true
      and p_org_id = public.current_org_id()
      and (
        m.is_owner = true
        or (
          case
            when m.role_id is not null and jsonb_typeof(r.permissions) = 'object' and (r.permissions ? '__site_builder')
              then coalesce(
                (r.permissions -> '__site_builder' -> 'fields' ->> 'publish')::boolean,
                (r.permissions -> '__site_builder' ->> 'edit')::boolean,
                false
              )
            else lower(coalesce(m.software_role, '')) in ('super_admin', 'admin', 'manager')
          end
        )
      )
  ), false);
$$;
revoke all on function public.can_publish_tenant_site_pages(uuid) from public, anon;
grant execute on function public.can_publish_tenant_site_pages(uuid) to authenticated;

-- 3) Tenant sites table (one record per organization).
create table if not exists public.tenant_sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique default public.current_org_id() references public.organizations(id) on delete cascade,
  site_slug text,
  template_key text not null default 'service_studio',
  site_title text not null default '',
  tagline text not null default '',
  is_published boolean not null default false,
  home_page_slug text not null default 'home',
  theme_config jsonb not null default '{}'::jsonb,
  header_config jsonb not null default '{}'::jsonb,
  footer_config jsonb not null default '{}'::jsonb,
  seo_defaults jsonb not null default '{}'::jsonb,
  store_config jsonb not null default '{}'::jsonb,
  published_snapshot jsonb,
  published_at timestamptz,
  published_by uuid,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_sites_template_key_check check (template_key in ('fashion', 'jewelry', 'real_estate', 'academy', 'beauty_salon', 'service_studio')),
  constraint tenant_sites_site_slug_check check (
    site_slug is null or (
      site_slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'
      and site_slug not in ('admin', 'api', 'app', 'panel', 'site', 'card', 'portal', 'auth', 'login', 'inquiry', 'payment', 'instagram', 'pricing', 'features', 'blog', 'tutorials')
    )
  ),
  constraint tenant_sites_home_page_slug_check check (home_page_slug ~ '^[a-z0-9][a-z0-9-]{0,119}$'),
  constraint tenant_sites_theme_config_size check (jsonb_typeof(theme_config) = 'object' and octet_length(theme_config::text) <= 65536),
  constraint tenant_sites_header_config_size check (jsonb_typeof(header_config) = 'object' and octet_length(header_config::text) <= 65536),
  constraint tenant_sites_footer_config_size check (jsonb_typeof(footer_config) = 'object' and octet_length(footer_config::text) <= 65536),
  constraint tenant_sites_seo_defaults_size check (jsonb_typeof(seo_defaults) = 'object' and octet_length(seo_defaults::text) <= 65536),
  constraint tenant_sites_store_config_size check (jsonb_typeof(store_config) = 'object' and octet_length(store_config::text) <= 65536),
  constraint tenant_sites_published_snapshot_size check (published_snapshot is null or (jsonb_typeof(published_snapshot) = 'object' and octet_length(published_snapshot::text) <= 262144))
);

create unique index if not exists tenant_sites_site_slug_lower_idx
  on public.tenant_sites (lower(site_slug))
  where site_slug is not null;

drop trigger if exists enforce_tenant_sites_readonly on public.tenant_sites;
create trigger enforce_tenant_sites_readonly
  before insert or update on public.tenant_sites
  for each row execute function public.enforce_saas_org_readonly();

alter table public.tenant_sites enable row level security;
revoke all on public.tenant_sites from anon, authenticated;
grant select on public.tenant_sites to authenticated;

drop policy if exists tenant_sites_manager_read on public.tenant_sites;
create policy tenant_sites_manager_read on public.tenant_sites
  for select to authenticated
  using (public.can_manage_tenant_site_pages(org_id));

-- 4) Extend site_pages and site_page_versions without altering existing records or business cards.
alter table public.site_pages
  add column if not exists page_type text not null default 'custom',
  add column if not exists is_in_nav boolean not null default true,
  add column if not exists sort_order integer not null default 100,
  add column if not exists seo_meta jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'site_pages_page_type_check' and conrelid = 'public.site_pages'::regclass
  ) then
    alter table public.site_pages
      add constraint site_pages_page_type_check
      check (page_type in ('home', 'shop', 'about', 'contact', 'policy', 'booking', 'custom'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'site_pages_seo_meta_size' and conrelid = 'public.site_pages'::regclass
  ) then
    alter table public.site_pages
      add constraint site_pages_seo_meta_size
      check (jsonb_typeof(seo_meta) = 'object' and octet_length(seo_meta::text) <= 16384);
  end if;
end;
$$;

alter table public.site_page_versions
  add column if not exists seo_meta jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'site_page_versions_seo_meta_size' and conrelid = 'public.site_page_versions'::regclass
  ) then
    alter table public.site_page_versions
      add constraint site_page_versions_seo_meta_size
      check (jsonb_typeof(seo_meta) = 'object' and octet_length(seo_meta::text) <= 16384);
  end if;
end;
$$;

create index if not exists site_pages_org_nav_idx
  on public.site_pages (org_id, sort_order, slug)
  where business_card_token is null;

drop trigger if exists enforce_site_pages_readonly on public.site_pages;
create trigger enforce_site_pages_readonly
  before insert or update on public.site_pages
  for each row when (new.business_card_token is null)
  execute function public.enforce_saas_org_readonly();

-- 5) Safe URL, product slug, and section block validation helpers.
create or replace function public.is_safe_tenant_site_url(p_url text, p_allow_contact boolean default false)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  if v_url = '' then return true; end if;
  if length(v_url) > 2048 then return false; end if;
  if v_url ~ '[[:cntrl:]]' or position(chr(92) in v_url) > 0 then return false; end if;
  if v_url ~* '^https://[^[:space:]]+$' then return true; end if;
  if left(v_url, 1) = '/' and left(v_url, 2) <> '//' and v_url !~ '[[:space:]]' then return true; end if;
  if p_allow_contact then
    if v_url ~ '^#[a-zA-Z0-9_-]{1,80}$' then return true; end if;
    if v_url ~* '^tel:\+?[0-9]{3,18}$' then return true; end if;
    if v_url ~* '^mailto:[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then return true; end if;
  end if;
  return false;
end;
$$;
revoke all on function public.is_safe_tenant_site_url(text, boolean) from public, anon, authenticated;

create or replace function public.is_safe_tenant_site_image_url(p_url text)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  if v_url = '' then return true; end if;
  if v_url ~ '^artwork:[a-z0-9][a-z0-9-]{1,63}$' then return true; end if;
  return public.is_safe_tenant_site_url(v_url, false);
end;
$$;
revoke all on function public.is_safe_tenant_site_image_url(text) from public, anon, authenticated;

create or replace function public.is_valid_tenant_site_json_urls(p_value jsonb, p_depth integer default 0)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  v_key text;
  v_val jsonb;
  v_item jsonb;
begin
  if p_value is null then return true; end if;
  if p_depth > 6 then return false; end if;
  if jsonb_typeof(p_value) = 'object' then
    for v_key, v_val in select key, value from jsonb_each(p_value) loop
      if jsonb_typeof(v_val) = 'string' then
        if v_key in ('href', 'ctaHref', 'secondaryCtaHref', 'buttonHref', 'link', 'url') then
          if not public.is_safe_tenant_site_url(v_val #>> '{}', true) then return false; end if;
        elsif v_key in ('imageUrl', 'secondaryImageUrl', 'backgroundImageUrl', 'coverUrl', 'avatarUrl', 'logoUrl', 'ogImageUrl') then
          if not public.is_safe_tenant_site_image_url(v_val #>> '{}') then return false; end if;
        end if;
      elsif jsonb_typeof(v_val) in ('object', 'array') then
        if not public.is_valid_tenant_site_json_urls(v_val, p_depth + 1) then return false; end if;
      end if;
    end loop;
  elsif jsonb_typeof(p_value) = 'array' then
    if jsonb_array_length(p_value) > 100 then return false; end if;
    for v_item in select value from jsonb_array_elements(p_value) loop
      if jsonb_typeof(v_item) in ('object', 'array') then
        if not public.is_valid_tenant_site_json_urls(v_item, p_depth + 1) then return false; end if;
      end if;
    end loop;
  end if;
  return true;
end;
$$;
revoke all on function public.is_valid_tenant_site_json_urls(jsonb, integer) from public, anon, authenticated;

create or replace function public.is_valid_tenant_site_blocks(p_blocks jsonb)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  v_block jsonb;
  v_type text;
  v_href text;
  v_level integer;
  v_id text;
begin
  if p_blocks is null
    or jsonb_typeof(p_blocks) is distinct from 'array'
    or jsonb_array_length(p_blocks) > 100
    or octet_length(p_blocks::text) > 524288 then
    return false;
  end if;
  for v_block in select value from jsonb_array_elements(p_blocks) loop
    if jsonb_typeof(v_block) <> 'object' then return false; end if;
    v_type := coalesce(v_block ->> 'type', '');
    if v_type in ('heading', 'paragraph', 'button') then
      if jsonb_typeof(v_block -> 'text') is distinct from 'string'
        or length(coalesce(v_block ->> 'text', '')) > 10000 then
        return false;
      end if;
      if v_type = 'heading' and v_block ? 'level' then
        begin v_level := (v_block ->> 'level')::integer; exception when others then return false; end;
        if v_level < 1 or v_level > 4 then return false; end if;
      end if;
      if v_type = 'button' then
        v_href := coalesce(v_block ->> 'href', '');
        if length(v_href) > 2048 or v_href ~ '[[:cntrl:]]' or position(chr(92) in v_href) > 0
          or not (v_href ~* '^https://[^[:space:]]+$' or (left(v_href, 1) = '/' and left(v_href, 2) <> '//')) then
          return false;
        end if;
      end if;
    elsif v_type in ('hero', 'product_grid', 'categories', 'services_menu', 'showcase_cards', 'features', 'gallery', 'stats', 'testimonials', 'faq', 'cta_banner', 'contact_map', 'rich_text') then
      v_id := btrim(coalesce(v_block ->> 'id', ''));
      if jsonb_typeof(v_block -> 'id') is distinct from 'string'
        or length(v_id) not between 1 and 64
        or jsonb_typeof(v_block -> 'data') is distinct from 'object' then
        return false;
      end if;
      if not public.is_valid_tenant_site_json_urls(v_block -> 'data', 0) then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.is_valid_tenant_site_blocks(jsonb) from public, anon, authenticated;

create or replace function public.tenant_site_product_slug(p_id uuid, p_system_code text, p_psc_slug text)
returns text
language sql immutable
set search_path = public
as $$
  select lower(
    coalesce(
      nullif(btrim(coalesce(p_psc_slug, '')), ''),
      nullif(trim(both '-' from regexp_replace(coalesce(p_system_code, ''), '[^a-zA-Z0-9-]+', '-', 'g')), ''),
      left(replace(coalesce(p_id::text, ''), '-', ''), 12)
    )
  );
$$;
revoke all on function public.tenant_site_product_slug(uuid, text, text) from public, anon, authenticated;

-- Internal helper: fetch safe public products list (never exposes buy_price, production_cost, or exact stock).
create or replace function public.tenant_site_public_products(
  p_org_id uuid,
  p_show_prices boolean default true,
  p_limit integer default 60
)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(item order by item_sort desc, item_name asc), '[]'::jsonb)
  from (
    select
      pr.updated_at as item_sort,
      coalesce(nullif(btrim(psc.title), ''), pr.name) as item_name,
      jsonb_build_object(
        'id', pr.id,
        'slug', public.tenant_site_product_slug(pr.id, pr.system_code, psc.slug),
        'title', coalesce(nullif(btrim(psc.title), ''), pr.name),
        'short_description', coalesce(nullif(btrim(psc.short_description), ''), left(coalesce(pr.description, ''), 220)),
        'category', coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), ''), ''),
        'brand_name', coalesce(nullif(btrim(pr.brand_name), ''), ''),
        'product_type', coalesce(nullif(btrim(pr.product_type), ''), 'goods'),
        'delivery_time', coalesce(nullif(btrim(pr.delivery_time), ''), ''),
        'sell_price', case when coalesce(p_show_prices, true) then pr.sell_price else null end,
        'in_stock', (coalesce(pr.product_type, 'goods') = 'service' or coalesce(pr.stock, 0) > 0),
        'image_url', coalesce(nullif(btrim(psc.site_image_url), ''), nullif(btrim(pr.image_url), ''), first_img.image_url, ''),
        'image_alt', coalesce(nullif(btrim(psc.site_image_alt), ''), nullif(btrim(psc.title), ''), pr.name),
        'tags', case when jsonb_typeof(pr.tags) = 'array' then pr.tags else '[]'::jsonb end,
        'specs', jsonb_strip_nulls(jsonb_build_object(
          'color', nullif(btrim(pr.color_name), ''),
          'size', nullif(btrim(pr.size_value), ''),
          'material', nullif(btrim(pr.material_type), ''),
          'feature', nullif(btrim(pr.feature_name), '')
        ))
      ) as item
    from public.products pr
    left join public.product_site_content psc
      on psc.org_id = pr.org_id and psc.product_id = pr.id
    left join lateral (
      select pi.image_url
      from public.product_images pi
      where pi.org_id = pr.org_id and pi.product_id = pr.id and btrim(coalesce(pi.image_url, '')) <> ''
      order by pi.sort_order asc, pi.created_at asc
      limit 1
    ) first_img on true
    where pr.org_id = p_org_id
      and lower(coalesce(pr.status, 'active')) = 'active'
    order by pr.updated_at desc nulls last, pr.name asc
    limit greatest(1, least(coalesce(p_limit, 60), 100))
  ) rows;
$$;
revoke all on function public.tenant_site_public_products(uuid, boolean, integer) from public, anon, authenticated;

-- 6) Studio RPC (authenticated, role-authorized).
create or replace function public.get_tenant_site_studio()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_org_slug text;
  v_site public.tenant_sites%rowtype;
  v_site_exists boolean := false;
  v_pages jsonb;
  v_categories jsonb;
  v_show_prices boolean := true;
begin
  if auth.uid() is null or v_org_id is null or not public.can_manage_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز مدیریت سایت‌ساز را ندارید.', errcode = '42501';
  end if;

  select s.slug into v_org_slug from public.saas_org_settings s where s.org_id = v_org_id;
  select * into v_site from public.tenant_sites ts where ts.org_id = v_org_id;
  v_site_exists := found;

  if v_site_exists and (v_site.store_config ? 'showPrices') then
    v_show_prices := coalesce((v_site.store_config ->> 'showPrices')::boolean, true);
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'slug', p.slug,
      'title', p.title,
      'page_type', p.page_type,
      'is_in_nav', p.is_in_nav,
      'sort_order', p.sort_order,
      'seo_meta', coalesce(dv.seo_meta, p.seo_meta, '{}'::jsonb),
      'draft_version_id', p.draft_version_id,
      'published_version_id', p.published_version_id,
      'published_at', p.published_at,
      'version_number', coalesce(dv.version_number, 0),
      'version_count', coalesce(vc.cnt, 0),
      'blocks', coalesce(dv.blocks, '[]'::jsonb),
      'updated_at', p.updated_at
    ) order by p.sort_order asc, p.created_at asc
  ), '[]'::jsonb)
  into v_pages
  from public.site_pages p
  left join public.site_page_versions dv
    on dv.id = p.draft_version_id and dv.page_id = p.id and dv.org_id = p.org_id
  left join lateral (
    select count(*)::integer as cnt
    from public.site_page_versions vv
    where vv.page_id = p.id and vv.org_id = p.org_id
  ) vc on true
  where p.org_id = v_org_id
    and p.business_card_token is null;

  select coalesce(jsonb_agg(cat order by cat), '[]'::jsonb)
  into v_categories
  from (
    select distinct coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), '')) as cat
    from public.products pr
    where pr.org_id = v_org_id
      and lower(coalesce(pr.status, 'active')) = 'active'
      and coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), '')) is not null
    order by cat
    limit 40
  ) cats;

  return jsonb_build_object(
    'org_slug', coalesce(v_org_slug, ''),
    'effective_slug', coalesce(nullif(btrim(v_site.site_slug), ''), v_org_slug, ''),
    'brand', public.digital_card_brand(v_org_id),
    'entitlements', jsonb_build_object(
      'site_builder', public.org_has_plan_feature(v_org_id, 'site_builder', false),
      'site_store', public.org_has_plan_feature(v_org_id, 'site_store', false),
      'site_booking', public.org_has_plan_feature(v_org_id, 'site_booking', false),
      'custom_domain', public.org_has_plan_feature(v_org_id, 'custom_domain', false),
      'white_label', public.org_has_plan_feature(v_org_id, 'white_label', false)
    ),
    'can_publish', public.can_publish_tenant_site_pages(v_org_id),
    'site', case when v_site_exists then jsonb_build_object(
      'id', v_site.id,
      'site_slug', v_site.site_slug,
      'template_key', v_site.template_key,
      'site_title', v_site.site_title,
      'tagline', v_site.tagline,
      'is_published', v_site.is_published,
      'home_page_slug', v_site.home_page_slug,
      'theme_config', v_site.theme_config,
      'header_config', v_site.header_config,
      'footer_config', v_site.footer_config,
      'seo_defaults', v_site.seo_defaults,
      'store_config', v_site.store_config,
      'published_at', v_site.published_at,
      'has_published_snapshot', (v_site.published_snapshot is not null),
      'updated_at', v_site.updated_at
    ) else null end,
    'pages', v_pages,
    'product_categories', v_categories,
    'products_preview', public.tenant_site_public_products(v_org_id, v_show_prices, 30)
  );
end;
$$;
revoke all on function public.get_tenant_site_studio() from public, anon;
grant execute on function public.get_tenant_site_studio() to authenticated;

-- 7) Save site config & optionally publish snapshot.
create or replace function public.save_tenant_site_config(
  p_site_slug text,
  p_template_key text,
  p_site_title text,
  p_tagline text,
  p_home_page_slug text,
  p_theme_config jsonb,
  p_header_config jsonb,
  p_footer_config jsonb,
  p_seo_defaults jsonb,
  p_store_config jsonb,
  p_publish boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_actor uuid := auth.uid();
  v_clean_slug text := nullif(lower(btrim(coalesce(p_site_slug, ''))), '');
  v_home_slug text := coalesce(nullif(lower(btrim(coalesce(p_home_page_slug, ''))), ''), 'home');
  v_template_key text := coalesce(nullif(btrim(coalesce(p_template_key, '')), ''), 'service_studio');
  v_theme jsonb := coalesce(p_theme_config, '{}'::jsonb);
  v_header jsonb := coalesce(p_header_config, '{}'::jsonb);
  v_footer jsonb := coalesce(p_footer_config, '{}'::jsonb);
  v_seo jsonb := coalesce(p_seo_defaults, '{}'::jsonb);
  v_store jsonb := coalesce(p_store_config, '{}'::jsonb);
  v_title text := left(btrim(coalesce(p_site_title, '')), 140);
  v_tagline text := left(btrim(coalesce(p_tagline, '')), 260);
  v_snapshot jsonb;
begin
  if v_actor is null or v_org_id is null or not public.can_manage_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز مدیریت سایت‌ساز را ندارید.', errcode = '42501';
  end if;
  if not public.org_has_plan_feature(v_org_id, 'site_builder', false) then
    raise exception using message = 'قابلیت سایت‌ساز در پلن فعلی سازمان فعال نیست.', errcode = '42501';
  end if;
  if coalesce(p_publish, false) and not public.can_publish_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز انتشار عمومی سایت را ندارید.', errcode = '42501';
  end if;
  if v_template_key not in ('fashion', 'jewelry', 'real_estate', 'academy', 'beauty_salon', 'service_studio') then
    raise exception 'قالب انتخاب‌شده معتبر نیست.';
  end if;
  if v_home_slug !~ '^[a-z0-9][a-z0-9-]{0,119}$' then
    raise exception 'نامک صفحهٔ اصلی معتبر نیست.';
  end if;
  if v_clean_slug is not null and (
    v_clean_slug !~ '^[a-z0-9][a-z0-9-]{2,60}$'
    or v_clean_slug in ('admin', 'api', 'app', 'panel', 'site', 'card', 'portal', 'auth', 'login', 'inquiry', 'payment', 'instagram', 'pricing', 'features', 'blog', 'tutorials')
  ) then
    raise exception 'نشانی اختصاصی سایت معتبر نیست یا رزرو شده است.';
  end if;
  if jsonb_typeof(v_theme) <> 'object' or jsonb_typeof(v_header) <> 'object' or jsonb_typeof(v_footer) <> 'object'
    or jsonb_typeof(v_seo) <> 'object' or jsonb_typeof(v_store) <> 'object' then
    raise exception 'ساختار تنظیمات سایت نامعتبر است.';
  end if;
  if not public.is_valid_tenant_site_json_urls(v_header, 0)
    or not public.is_valid_tenant_site_json_urls(v_footer, 0)
    or not public.is_valid_tenant_site_json_urls(v_seo, 0) then
    raise exception 'یکی از پیوندها یا نشانی تصاویر تنظیمات سایت ناامن یا نامعتبر است.';
  end if;

  if coalesce(p_publish, false) then
    v_snapshot := jsonb_build_object(
      'template_key', v_template_key,
      'site_title', v_title,
      'tagline', v_tagline,
      'home_page_slug', v_home_slug,
      'theme_config', v_theme,
      'header_config', v_header,
      'footer_config', v_footer,
      'seo_defaults', v_seo,
      'store_config', v_store
    );
  end if;

  begin
    insert into public.tenant_sites (
      org_id, site_slug, template_key, site_title, tagline, home_page_slug,
      theme_config, header_config, footer_config, seo_defaults, store_config,
      is_published, published_snapshot, published_at, published_by,
      created_by, updated_by, updated_at
    )
    values (
      v_org_id, v_clean_slug, v_template_key, v_title, v_tagline, v_home_slug,
      v_theme, v_header, v_footer, v_seo, v_store,
      coalesce(p_publish, false), v_snapshot,
      case when coalesce(p_publish, false) then now() else null end,
      case when coalesce(p_publish, false) then v_actor else null end,
      v_actor, v_actor, now()
    )
    on conflict (org_id) do update set
      site_slug = excluded.site_slug,
      template_key = excluded.template_key,
      site_title = excluded.site_title,
      tagline = excluded.tagline,
      home_page_slug = excluded.home_page_slug,
      theme_config = excluded.theme_config,
      header_config = excluded.header_config,
      footer_config = excluded.footer_config,
      seo_defaults = excluded.seo_defaults,
      store_config = excluded.store_config,
      is_published = case when coalesce(p_publish, false) then true else tenant_sites.is_published end,
      published_snapshot = case when coalesce(p_publish, false) then excluded.published_snapshot else tenant_sites.published_snapshot end,
      published_at = case when coalesce(p_publish, false) then now() else tenant_sites.published_at end,
      published_by = case when coalesce(p_publish, false) then v_actor else tenant_sites.published_by end,
      updated_by = v_actor,
      updated_at = now();
  exception when unique_violation then
    raise exception 'این نشانی اختصاصی سایت قبلاً توسط سازمان دیگری انتخاب شده است.';
  end;

  return public.get_tenant_site_studio();
end;
$$;
revoke all on function public.save_tenant_site_config(text, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_tenant_site_config(text, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb, boolean) to authenticated;

-- 8) Apply starter template (draft-only; preserves published live snapshot).
create or replace function public.apply_tenant_site_template(
  p_template_key text,
  p_site_config jsonb,
  p_pages jsonb,
  p_replace_existing boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_actor uuid := auth.uid();
  v_cfg jsonb := coalesce(p_site_config, '{}'::jsonb);
  v_pages jsonb := coalesce(p_pages, '[]'::jsonb);
  v_page_item jsonb;
  v_slug text;
  v_title text;
  v_page_type text;
  v_is_in_nav boolean;
  v_sort_order integer;
  v_seo_meta jsonb;
  v_blocks jsonb;
  v_page_id uuid;
  v_version_id uuid;
  v_version_number integer;
  v_kept_slugs text[] := '{}'::text[];
  v_home_slug text;
  v_theme jsonb;
  v_header jsonb;
  v_footer jsonb;
  v_seo jsonb;
  v_store jsonb;
begin
  if v_actor is null or v_org_id is null or not public.can_manage_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز مدیریت سایت‌ساز را ندارید.', errcode = '42501';
  end if;
  if not public.org_has_plan_feature(v_org_id, 'site_builder', false) then
    raise exception using message = 'قابلیت سایت‌ساز در پلن فعلی سازمان فعال نیست.', errcode = '42501';
  end if;
  if coalesce(p_template_key, '') not in ('fashion', 'jewelry', 'real_estate', 'academy', 'beauty_salon', 'service_studio') then
    raise exception 'قالب انتخاب‌شده معتبر نیست.';
  end if;
  if jsonb_typeof(v_cfg) <> 'object' or jsonb_typeof(v_pages) <> 'array' or jsonb_array_length(v_pages) > 15 then
    raise exception 'ساختار صفحات قالب نامعتبر است.';
  end if;

  v_home_slug := coalesce(nullif(lower(btrim(coalesce(v_cfg ->> 'home_page_slug', ''))), ''), 'home');
  v_theme := case when jsonb_typeof(v_cfg -> 'theme_config') = 'object' then v_cfg -> 'theme_config' else '{}'::jsonb end;
  v_header := case when jsonb_typeof(v_cfg -> 'header_config') = 'object' then v_cfg -> 'header_config' else '{}'::jsonb end;
  v_footer := case when jsonb_typeof(v_cfg -> 'footer_config') = 'object' then v_cfg -> 'footer_config' else '{}'::jsonb end;
  v_seo := case when jsonb_typeof(v_cfg -> 'seo_defaults') = 'object' then v_cfg -> 'seo_defaults' else '{}'::jsonb end;
  v_store := case when jsonb_typeof(v_cfg -> 'store_config') = 'object' then v_cfg -> 'store_config' else '{}'::jsonb end;

  if v_home_slug !~ '^[a-z0-9][a-z0-9-]{0,119}$'
    or not public.is_valid_tenant_site_json_urls(v_header, 0)
    or not public.is_valid_tenant_site_json_urls(v_footer, 0)
    or not public.is_valid_tenant_site_json_urls(v_seo, 0) then
    raise exception 'تنظیمات قالب نامعتبر یا ناامن است.';
  end if;

  insert into public.tenant_sites (
    org_id, template_key, site_title, tagline, home_page_slug,
    theme_config, header_config, footer_config, seo_defaults, store_config,
    is_published, created_by, updated_by, updated_at
  )
  values (
    v_org_id,
    p_template_key,
    left(btrim(coalesce(v_cfg ->> 'site_title', '')), 140),
    left(btrim(coalesce(v_cfg ->> 'tagline', '')), 260),
    v_home_slug,
    v_theme, v_header, v_footer, v_seo, v_store,
    false, v_actor, v_actor, now()
  )
  on conflict (org_id) do update set
    template_key = excluded.template_key,
    site_title = case when coalesce(v_cfg ->> 'site_title', '') <> '' then excluded.site_title else tenant_sites.site_title end,
    tagline = case when coalesce(v_cfg ->> 'tagline', '') <> '' then excluded.tagline else tenant_sites.tagline end,
    home_page_slug = excluded.home_page_slug,
    theme_config = excluded.theme_config,
    header_config = excluded.header_config,
    footer_config = excluded.footer_config,
    seo_defaults = excluded.seo_defaults,
    store_config = excluded.store_config,
    updated_by = v_actor,
    updated_at = now();

  for v_page_item in select value from jsonb_array_elements(v_pages) loop
    if jsonb_typeof(v_page_item) <> 'object' then
      raise exception 'ساختار یکی از صفحات قالب نامعتبر است.';
    end if;
    v_slug := lower(btrim(coalesce(v_page_item ->> 'slug', '')));
    v_title := left(btrim(coalesce(v_page_item ->> 'title', '')), 180);
    v_page_type := coalesce(nullif(btrim(coalesce(v_page_item ->> 'page_type', '')), ''), 'custom');
    v_is_in_nav := coalesce((v_page_item ->> 'is_in_nav')::boolean, true);
    v_sort_order := coalesce((v_page_item ->> 'sort_order')::integer, 100);
    v_seo_meta := case when jsonb_typeof(v_page_item -> 'seo_meta') = 'object' then v_page_item -> 'seo_meta' else '{}'::jsonb end;
    v_blocks := case when jsonb_typeof(v_page_item -> 'blocks') = 'array' then v_page_item -> 'blocks' else '[]'::jsonb end;

    if v_slug !~ '^[a-z0-9][a-z0-9-]{0,119}$'
      or length(v_title) < 1
      or v_page_type not in ('home', 'shop', 'about', 'contact', 'policy', 'booking', 'custom')
      or not public.is_valid_tenant_site_json_urls(v_seo_meta, 0)
      or not public.is_valid_tenant_site_blocks(v_blocks) then
      raise exception 'محتوای صفحهٔ «%» معتبر نیست.', coalesce(nullif(v_title, ''), v_slug);
    end if;

    v_kept_slugs := array_append(v_kept_slugs, v_slug);

    select p.id into v_page_id
    from public.site_pages p
    where p.org_id = v_org_id and p.slug = v_slug and p.business_card_token is null
    for update;

    if v_page_id is null then
      insert into public.site_pages (
        org_id, slug, title, page_type, is_in_nav, sort_order, seo_meta, created_by, updated_by
      )
      values (
        v_org_id, v_slug, v_title, v_page_type, v_is_in_nav, v_sort_order, v_seo_meta, v_actor, v_actor
      )
      returning id into v_page_id;
    else
      update public.site_pages
      set title = v_title,
          page_type = v_page_type,
          is_in_nav = v_is_in_nav,
          sort_order = v_sort_order,
          seo_meta = v_seo_meta,
          updated_by = v_actor,
          updated_at = now()
      where id = v_page_id and org_id = v_org_id;
    end if;

    select coalesce(max(v.version_number), 0) + 1 into v_version_number
    from public.site_page_versions v
    where v.page_id = v_page_id and v.org_id = v_org_id;

    insert into public.site_page_versions (
      page_id, org_id, version_number, title, slug, seo_meta, blocks, created_by
    )
    values (
      v_page_id, v_org_id, v_version_number, v_title, v_slug, v_seo_meta, v_blocks, v_actor
    )
    returning id into v_version_id;

    update public.site_pages
    set draft_version_id = v_version_id, updated_by = v_actor, updated_at = now()
    where id = v_page_id and org_id = v_org_id;
  end loop;

  if coalesce(p_replace_existing, false) and array_length(v_kept_slugs, 1) > 0 then
    delete from public.site_pages
    where org_id = v_org_id
      and business_card_token is null
      and published_version_id is null
      and slug <> all(v_kept_slugs);
  end if;

  return public.get_tenant_site_studio();
end;
$$;
revoke all on function public.apply_tenant_site_template(text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.apply_tenant_site_template(text, jsonb, jsonb, boolean) to authenticated;

-- 9) Save (and optionally publish) a single site page (never touches digital business card rows).
create or replace function public.save_tenant_site_page_v2(
  p_page_id uuid,
  p_slug text,
  p_title text,
  p_page_type text,
  p_is_in_nav boolean,
  p_sort_order integer,
  p_seo_meta jsonb,
  p_blocks jsonb,
  p_publish boolean default false
)
returns table (
  page_id uuid,
  draft_version_id uuid,
  published_version_id uuid,
  version_number integer,
  slug text,
  title text
)
language plpgsql security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_title text := left(btrim(coalesce(p_title, '')), 180);
  v_page_type text := coalesce(nullif(btrim(coalesce(p_page_type, '')), ''), 'custom');
  v_seo_meta jsonb := coalesce(p_seo_meta, '{}'::jsonb);
  v_page_id uuid;
  v_published_id uuid;
  v_version_id uuid;
  v_version_number integer;
  v_now timestamptz := now();
begin
  if v_actor is null or v_org_id is null or not public.can_manage_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز مدیریت سایت‌ساز را ندارید.', errcode = '42501';
  end if;
  if not public.org_has_plan_feature(v_org_id, 'site_builder', false) then
    raise exception using message = 'قابلیت سایت‌ساز در پلن فعلی سازمان فعال نیست.', errcode = '42501';
  end if;
  if coalesce(p_publish, false) and not public.can_publish_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز انتشار عمومی صفحه را ندارید.', errcode = '42501';
  end if;
  if length(v_title) not between 1 and 180
    or v_slug !~ '^[a-z0-9][a-z0-9-]{0,119}$'
    or v_page_type not in ('home', 'shop', 'about', 'contact', 'policy', 'booking', 'custom')
    or jsonb_typeof(v_seo_meta) <> 'object'
    or octet_length(v_seo_meta::text) > 16384
    or not public.is_valid_tenant_site_json_urls(v_seo_meta, 0)
    or not public.is_valid_tenant_site_blocks(p_blocks) then
    raise exception 'اطلاعات یا محتوای یکی از بخش‌های صفحه معتبر نیست.';
  end if;

  if p_page_id is null then
    begin
      insert into public.site_pages (
        org_id, slug, title, page_type, is_in_nav, sort_order, seo_meta, created_by, updated_by
      )
      values (
        v_org_id, v_slug, v_title, v_page_type, coalesce(p_is_in_nav, true), coalesce(p_sort_order, 100), v_seo_meta, v_actor, v_actor
      )
      returning id into v_page_id;
    exception when unique_violation then
      raise exception 'صفحه‌ای با این نامک قبلاً ایجاد شده است.';
    end;
  else
    select p.id, p.published_version_id into v_page_id, v_published_id
    from public.site_pages p
    where p.id = p_page_id and p.org_id = v_org_id and p.business_card_token is null
    for update;
    if v_page_id is null then
      raise exception 'صفحه مورد نظر پیدا نشد.';
    end if;
    begin
      update public.site_pages
      set slug = v_slug,
          title = v_title,
          page_type = v_page_type,
          is_in_nav = coalesce(p_is_in_nav, true),
          sort_order = coalesce(p_sort_order, 100),
          seo_meta = v_seo_meta,
          updated_by = v_actor,
          updated_at = v_now
      where id = v_page_id and org_id = v_org_id;
    exception when unique_violation then
      raise exception 'صفحه دیگری با این نامک وجود دارد.';
    end;
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_version_number
  from public.site_page_versions v
  where v.page_id = v_page_id and v.org_id = v_org_id;

  insert into public.site_page_versions (
    page_id, org_id, version_number, title, slug, seo_meta, blocks, created_by
  )
  values (
    v_page_id, v_org_id, v_version_number, v_title, v_slug, v_seo_meta, p_blocks, v_actor
  )
  returning id into v_version_id;

  if coalesce(p_publish, false) then
    v_published_id := v_version_id;
  end if;

  update public.site_pages
  set draft_version_id = v_version_id,
      published_version_id = case when coalesce(p_publish, false) then v_version_id else site_pages.published_version_id end,
      published_at = case when coalesce(p_publish, false) then v_now else site_pages.published_at end,
      published_by = case when coalesce(p_publish, false) then v_actor else site_pages.published_by end,
      updated_by = v_actor,
      updated_at = v_now
  where id = v_page_id and org_id = v_org_id;

  return query select v_page_id, v_version_id, v_published_id, v_version_number, v_slug, v_title;
end;
$$;
revoke all on function public.save_tenant_site_page_v2(uuid, text, text, text, boolean, integer, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_tenant_site_page_v2(uuid, text, text, text, boolean, integer, jsonb, jsonb, boolean) to authenticated;

-- 10) Delete non-home, non-card site page & unpublish site.
create or replace function public.delete_tenant_site_page(p_page_id uuid)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_slug text;
  v_home_slug text;
begin
  if auth.uid() is null or v_org_id is null or not public.can_manage_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز مدیریت سایت‌ساز را ندارید.', errcode = '42501';
  end if;
  if not public.org_has_plan_feature(v_org_id, 'site_builder', false) then
    raise exception using message = 'قابلیت سایت‌ساز در پلن فعلی سازمان فعال نیست.', errcode = '42501';
  end if;
  if exists (select 1 from public.saas_org_settings s where s.org_id = v_org_id and coalesce(s.is_readonly, false)) then
    raise exception 'saas_readonly_subscription_required';
  end if;

  select p.slug into v_slug
  from public.site_pages p
  where p.id = p_page_id and p.org_id = v_org_id and p.business_card_token is null;
  if v_slug is null then
    raise exception 'صفحه مورد نظر پیدا نشد.';
  end if;

  select ts.home_page_slug into v_home_slug
  from public.tenant_sites ts
  where ts.org_id = v_org_id;
  if v_home_slug is not null and v_slug = v_home_slug then
    raise exception 'صفحهٔ اصلی سایت قابل حذف نیست.';
  end if;

  delete from public.site_pages where id = p_page_id and org_id = v_org_id and business_card_token is null;
  return true;
end;
$$;
revoke all on function public.delete_tenant_site_page(uuid) from public, anon;
grant execute on function public.delete_tenant_site_page(uuid) to authenticated;

create or replace function public.unpublish_tenant_site()
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
begin
  if auth.uid() is null or v_org_id is null or not public.can_publish_tenant_site_pages(v_org_id) then
    raise exception using message = 'مجوز تغییر وضعیت انتشار سایت را ندارید.', errcode = '42501';
  end if;
  if not public.org_has_plan_feature(v_org_id, 'site_builder', false) then
    raise exception using message = 'قابلیت سایت‌ساز در پلن فعلی سازمان فعال نیست.', errcode = '42501';
  end if;

  update public.tenant_sites
  set is_published = false, updated_by = auth.uid(), updated_at = now()
  where org_id = v_org_id;
  return found;
end;
$$;
revoke all on function public.unpublish_tenant_site() from public, anon;
grant execute on function public.unpublish_tenant_site() to authenticated;

-- 11) Anonymous public site bundle & product detail RPCs (strictly published snapshots + safe product fields).
create or replace function public.get_published_tenant_site_bundle(p_org_slug text, p_page_slug text default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_needle text := lower(btrim(coalesce(p_org_slug, '')));
  v_org_id uuid;
  v_effective_slug text;
  v_snapshot jsonb;
  v_target_slug text;
  v_page jsonb;
  v_nav_pages jsonb;
  v_show_prices boolean := true;
begin
  if v_needle = '' then return null; end if;

  select ts.org_id,
         coalesce(nullif(btrim(ts.site_slug), ''), s.slug),
         ts.published_snapshot
    into v_org_id, v_effective_slug, v_snapshot
  from public.tenant_sites ts
  left join public.saas_org_settings s on s.org_id = ts.org_id
  where (lower(coalesce(nullif(btrim(ts.site_slug), ''), s.slug)) = v_needle or lower(s.slug) = v_needle)
    and ts.is_published = true
    and ts.published_snapshot is not null
    and coalesce(s.status, 'active') not in ('suspended', 'disabled', 'closed')
    and public.org_has_plan_feature(ts.org_id, 'site_builder', false)
  order by case when lower(nullif(btrim(ts.site_slug), '')) = v_needle then 0 else 1 end
  limit 1;

  if v_org_id is null then return null; end if;
  v_target_slug := coalesce(
    nullif(lower(btrim(coalesce(p_page_slug, ''))), ''),
    nullif(lower(btrim(coalesce(v_snapshot ->> 'home_page_slug', ''))), ''),
    'home'
  );

  if jsonb_typeof(v_snapshot -> 'store_config') = 'object' and (v_snapshot -> 'store_config' ? 'showPrices') then
    v_show_prices := coalesce((v_snapshot -> 'store_config' ->> 'showPrices')::boolean, true);
  end if;

  select jsonb_build_object(
    'slug', v.slug,
    'title', v.title,
    'page_type', p.page_type,
    'seo_meta', coalesce(v.seo_meta, '{}'::jsonb),
    'blocks', v.blocks,
    'published_at', p.published_at
  )
  into v_page
  from public.site_pages p
  join public.site_page_versions v
    on v.id = p.published_version_id and v.page_id = p.id and v.org_id = p.org_id
  where p.org_id = v_org_id
    and p.business_card_token is null
    and p.published_version_id is not null
    and p.published_at is not null
    and v.slug = v_target_slug
    and public.is_valid_tenant_site_blocks(v.blocks)
  limit 1;

  if v_page is null then return null; end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'slug', v.slug,
      'title', v.title,
      'page_type', p.page_type,
      'sort_order', p.sort_order
    ) order by p.sort_order asc, p.created_at asc
  ), '[]'::jsonb)
  into v_nav_pages
  from public.site_pages p
  join public.site_page_versions v
    on v.id = p.published_version_id and v.page_id = p.id and v.org_id = p.org_id
  where p.org_id = v_org_id
    and p.business_card_token is null
    and p.published_version_id is not null
    and p.published_at is not null
    and p.is_in_nav = true;

  return jsonb_build_object(
    'org_slug', v_effective_slug,
    'brand', public.digital_card_brand(v_org_id),
    'site', v_snapshot,
    'entitlements', jsonb_build_object(
      'site_store', public.org_has_plan_feature(v_org_id, 'site_store', false),
      'site_booking', public.org_has_plan_feature(v_org_id, 'site_booking', false),
      'white_label', public.org_has_plan_feature(v_org_id, 'white_label', false)
    ),
    'page', v_page,
    'nav_pages', v_nav_pages,
    'products', public.tenant_site_public_products(v_org_id, v_show_prices, 60)
  );
end;
$$;
revoke all on function public.get_published_tenant_site_bundle(text, text) from public;
grant execute on function public.get_published_tenant_site_bundle(text, text) to anon, authenticated;

create or replace function public.get_published_tenant_site_product(p_org_slug text, p_product_slug text)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_needle text := lower(btrim(coalesce(p_org_slug, '')));
  v_prod_slug text := lower(btrim(coalesce(p_product_slug, '')));
  v_org_id uuid;
  v_effective_slug text;
  v_snapshot jsonb;
  v_show_prices boolean := true;
  v_product jsonb;
  v_category text;
  v_product_id uuid;
  v_nav_pages jsonb;
  v_related jsonb;
begin
  if v_needle = '' or v_prod_slug = '' then return null; end if;

  select ts.org_id,
         coalesce(nullif(btrim(ts.site_slug), ''), s.slug),
         ts.published_snapshot
    into v_org_id, v_effective_slug, v_snapshot
  from public.tenant_sites ts
  left join public.saas_org_settings s on s.org_id = ts.org_id
  where (lower(coalesce(nullif(btrim(ts.site_slug), ''), s.slug)) = v_needle or lower(s.slug) = v_needle)
    and ts.is_published = true
    and ts.published_snapshot is not null
    and coalesce(s.status, 'active') not in ('suspended', 'disabled', 'closed')
    and public.org_has_plan_feature(ts.org_id, 'site_builder', false)
  order by case when lower(nullif(btrim(ts.site_slug), '')) = v_needle then 0 else 1 end
  limit 1;

  if v_org_id is null then return null; end if;

  if jsonb_typeof(v_snapshot -> 'store_config') = 'object' and (v_snapshot -> 'store_config' ? 'showPrices') then
    v_show_prices := coalesce((v_snapshot -> 'store_config' ->> 'showPrices')::boolean, true);
  end if;

  select
    pr.id,
    coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), ''), ''),
    jsonb_build_object(
      'id', pr.id,
      'slug', public.tenant_site_product_slug(pr.id, pr.system_code, psc.slug),
      'title', coalesce(nullif(btrim(psc.title), ''), pr.name),
      'short_description', coalesce(nullif(btrim(psc.short_description), ''), left(coalesce(pr.description, ''), 220)),
      'description', coalesce(nullif(btrim(psc.description), ''), coalesce(pr.description, '')),
      'seo_title', coalesce(nullif(btrim(psc.seo_title), ''), nullif(btrim(psc.title), ''), pr.name),
      'seo_description', coalesce(nullif(btrim(psc.seo_description), ''), nullif(btrim(psc.short_description), ''), left(coalesce(pr.description, ''), 160)),
      'category', coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), ''), ''),
      'brand_name', coalesce(nullif(btrim(pr.brand_name), ''), ''),
      'product_type', coalesce(nullif(btrim(pr.product_type), ''), 'goods'),
      'delivery_time', coalesce(nullif(btrim(pr.delivery_time), ''), ''),
      'sell_price', case when v_show_prices then pr.sell_price else null end,
      'in_stock', (coalesce(pr.product_type, 'goods') = 'service' or coalesce(pr.stock, 0) > 0),
      'image_url', coalesce(nullif(btrim(psc.site_image_url), ''), nullif(btrim(pr.image_url), ''), gallery.first_url, ''),
      'image_alt', coalesce(nullif(btrim(psc.site_image_alt), ''), nullif(btrim(psc.title), ''), pr.name),
      'gallery', coalesce(gallery.urls, '[]'::jsonb),
      'tags', case when jsonb_typeof(pr.tags) = 'array' then pr.tags else '[]'::jsonb end,
      'specs', jsonb_strip_nulls(jsonb_build_object(
        'color', nullif(btrim(pr.color_name), ''),
        'size', nullif(btrim(pr.size_value), ''),
        'material', nullif(btrim(pr.material_type), ''),
        'feature', nullif(btrim(pr.feature_name), ''),
        'quality', nullif(btrim(pr.quality_level), '')
      ))
    )
  into v_product_id, v_category, v_product
  from public.products pr
  left join public.product_site_content psc
    on psc.org_id = pr.org_id and psc.product_id = pr.id
  left join lateral (
    select
      jsonb_agg(pi.image_url order by pi.sort_order asc, pi.created_at asc) as urls,
      (array_agg(pi.image_url order by pi.sort_order asc, pi.created_at asc))[1] as first_url
    from public.product_images pi
    where pi.org_id = pr.org_id and pi.product_id = pr.id and btrim(coalesce(pi.image_url, '')) <> ''
  ) gallery on true
  where pr.org_id = v_org_id
    and lower(coalesce(pr.status, 'active')) = 'active'
    and public.tenant_site_product_slug(pr.id, pr.system_code, psc.slug) = v_prod_slug
  limit 1;

  if v_product is null then return null; end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'slug', v.slug,
      'title', v.title,
      'page_type', p.page_type,
      'sort_order', p.sort_order
    ) order by p.sort_order asc, p.created_at asc
  ), '[]'::jsonb)
  into v_nav_pages
  from public.site_pages p
  join public.site_page_versions v
    on v.id = p.published_version_id and v.page_id = p.id and v.org_id = p.org_id
  where p.org_id = v_org_id
    and p.business_card_token is null
    and p.published_version_id is not null
    and p.published_at is not null
    and p.is_in_nav = true;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
  into v_related
  from (
    select jsonb_build_object(
      'id', pr.id,
      'slug', public.tenant_site_product_slug(pr.id, pr.system_code, psc.slug),
      'title', coalesce(nullif(btrim(psc.title), ''), pr.name),
      'short_description', coalesce(nullif(btrim(psc.short_description), ''), left(coalesce(pr.description, ''), 160)),
      'category', coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), ''), ''),
      'product_type', coalesce(nullif(btrim(pr.product_type), ''), 'goods'),
      'sell_price', case when v_show_prices then pr.sell_price else null end,
      'in_stock', (coalesce(pr.product_type, 'goods') = 'service' or coalesce(pr.stock, 0) > 0),
      'image_url', coalesce(nullif(btrim(psc.site_image_url), ''), nullif(btrim(pr.image_url), ''), fi.image_url, ''),
      'image_alt', coalesce(nullif(btrim(psc.site_image_alt), ''), nullif(btrim(psc.title), ''), pr.name)
    ) as item
    from public.products pr
    left join public.product_site_content psc on psc.org_id = pr.org_id and psc.product_id = pr.id
    left join lateral (
      select pi.image_url from public.product_images pi
      where pi.org_id = pr.org_id and pi.product_id = pr.id and btrim(coalesce(pi.image_url, '')) <> ''
      order by pi.sort_order asc, pi.created_at asc limit 1
    ) fi on true
    where pr.org_id = v_org_id
      and pr.id <> v_product_id
      and lower(coalesce(pr.status, 'active')) = 'active'
      and (
        v_category = ''
        or coalesce(nullif(btrim(pr.product_category), ''), nullif(btrim(pr.category), ''), '') = v_category
      )
    order by pr.updated_at desc nulls last
    limit 4
  ) rel;

  return jsonb_build_object(
    'org_slug', v_effective_slug,
    'brand', public.digital_card_brand(v_org_id),
    'site', v_snapshot,
    'entitlements', jsonb_build_object(
      'site_store', public.org_has_plan_feature(v_org_id, 'site_store', false),
      'site_booking', public.org_has_plan_feature(v_org_id, 'site_booking', false),
      'white_label', public.org_has_plan_feature(v_org_id, 'white_label', false)
    ),
    'nav_pages', v_nav_pages,
    'product', v_product,
    'related_products', v_related
  );
end;
$$;
revoke all on function public.get_published_tenant_site_product(text, text) from public;
grant execute on function public.get_published_tenant_site_product(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
