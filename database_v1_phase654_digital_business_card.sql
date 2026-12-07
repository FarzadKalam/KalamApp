begin;

alter table public.site_pages add column if not exists business_card_token text;
create unique index if not exists site_pages_business_card_org_idx
  on public.site_pages(org_id) where business_card_token is not null;
create unique index if not exists site_pages_business_card_token_idx
  on public.site_pages(business_card_token) where business_card_token is not null;

create or replace function public.is_valid_digital_card_widgets(p_widgets jsonb, p_publishing boolean)
returns boolean language plpgsql immutable set search_path = public
as $$
declare
  widget jsonb;
  kind text;
  content text;
  target text;
  point jsonb;
begin
  if jsonb_typeof(p_widgets) is distinct from 'array' or pg_column_size(p_widgets) > 262144 then
    return false;
  end if;
  if p_publishing and jsonb_array_length(p_widgets) = 0 then return false; end if;
  for widget in select value from jsonb_array_elements(p_widgets) loop
    if jsonb_typeof(widget) <> 'object' then return false; end if;
    kind := widget->>'type';
    content := btrim(widget->>'text');
    target := widget->>'value';
    point := widget->'point';
    if jsonb_typeof(widget->'id') is distinct from 'string'
      or coalesce(widget->>'id', '') !~ '^[a-zA-Z0-9-]{1,64}$'
      or coalesce(kind, '') not in ('title', 'subtitle', 'text', 'social', 'link', 'phone', 'address', 'location')
      or jsonb_typeof(widget->'text') is distinct from 'string'
      or length(content) > 10000
      or (widget ? 'value' and (jsonb_typeof(widget->'value') <> 'string' or length(target) > 2048))
      or (widget - array['id', 'type', 'text', 'value', 'network', 'point']) <> '{}'::jsonb then
      return false;
    end if;
    if kind = 'social' and coalesce(widget->>'network', '') not in (
      'instagram', 'telegram', 'whatsapp', 'bale', 'eitaa', 'rubika', 'aparat', 'splus',
      'youtube', 'linkedin', 'x', 'facebook', 'tiktok', 'threads', 'pinterest', 'github', 'discord', 'twitch', 'other'
    ) then return false; end if;
    if point is not null and (kind <> 'location' or jsonb_typeof(point) <> 'object') then return false; end if;
    if point is not null and (
      jsonb_typeof(point->'lat') is distinct from 'number'
        or jsonb_typeof(point->'lng') is distinct from 'number'
        or (point - array['lat', 'lng']) <> '{}'::jsonb
    ) then return false; end if;
    if point is not null and ((point->>'lat')::numeric not between -90 and 90
      or (point->>'lng')::numeric not between -180 and 180) then return false; end if;
    if p_publishing then
      if (kind in ('title', 'subtitle', 'text', 'link', 'address')
        or (kind = 'social' and widget->>'network' = 'other')) and content = '' then return false; end if;
      if kind in ('link', 'social') and (
        coalesce(target, '') !~* '^https://[^/[:space:]?#@]+([/?#]|$)'
          or target ~ '[[:space:][:cntrl:]]' or strpos(target, chr(92)) > 0
      ) then return false; end if;
      if kind = 'phone' and coalesce(target, '') !~ '^\+?[0-9]{3,18}$' then return false; end if;
      if kind = 'location' and point is null then return false; end if;
    end if;
  end loop;
  return not exists (
    select 1 from jsonb_array_elements(p_widgets) e
    group by e->>'id' having count(*) > 1
  );
end;
$$;
revoke all on function public.is_valid_digital_card_widgets(jsonb, boolean) from public, anon, authenticated;

create or replace function public.digital_card_brand(p_org_id uuid)
returns jsonb language sql stable set search_path = public
as $$
  select jsonb_build_object(
    'name', coalesce(nullif(btrim(theme.settings->>'brand_name'), ''), nullif(btrim(c.trade_name), ''),
      nullif(btrim(c.company_full_name), ''), nullif(btrim(c.company_name), ''), o.name),
    'logo_url', c.logo_url, 'palette_key', c.brand_palette_key,
    'theme', jsonb_strip_nulls(jsonb_build_object(
      'palette_key', theme.settings->>'palette_key',
      'primary_color', theme.settings->>'primary_color',
      'secondary_color', theme.settings->>'secondary_color',
      'accent_pink_color', theme.settings->>'accent_pink_color',
      'dark_bg_color', theme.settings->>'dark_bg_color',
      'dark_surface_color', theme.settings->>'dark_surface_color',
      'dark_border_color', theme.settings->>'dark_border_color'
    ))
  )
  from public.organizations o
  left join lateral (
    select cs.trade_name, cs.company_full_name, cs.company_name, cs.logo_url, cs.brand_palette_key
    from public.company_settings cs where cs.org_id = o.id
    order by cs.updated_at desc nulls last, cs.created_at desc nulls last limit 1
  ) c on true
  left join lateral (
    select case when jsonb_typeof(i.settings->'branding') = 'object' then i.settings->'branding' else i.settings end as settings
    from public.integration_settings i
    where i.org_id = o.id and i.connection_type = 'ui_theme' and i.provider = 'branding'
    order by i.updated_at desc nulls last, i.created_at desc nulls last limit 1
  ) theme on true
  where o.id = p_org_id;
$$;
revoke all on function public.digital_card_brand(uuid) from public, anon, authenticated;

create or replace function public.get_digital_card_editor()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  org uuid := public.current_org_id();
begin
  if not public.can_manage_tenant_site_pages(org) then
    raise exception using message = 'مجوز مدیریت کارت ویزیت را ندارید.', errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'brand', public.digital_card_brand(org),
    'has_legacy_pages', exists(
      select 1 from public.site_pages legacy where legacy.org_id = org and legacy.business_card_token is null
    ),
    'token', p.business_card_token,
    'draft_id', p.draft_version_id,
    'published_id', p.published_version_id,
    'widgets', coalesce(v.blocks, '[]'::jsonb)
  )
  from (select org as id) scope
  left join public.site_pages p on p.org_id = scope.id and p.business_card_token is not null
  left join public.site_page_versions v on v.id = p.draft_version_id and v.org_id = p.org_id and v.page_id = p.id);
end;
$$;
revoke all on function public.get_digital_card_editor() from public, anon;
grant execute on function public.get_digital_card_editor() to authenticated;

create or replace function public.save_digital_card(p_widgets jsonb, p_expected_draft uuid, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  actor uuid := auth.uid();
  page public.site_pages%rowtype;
  token text;
  title text;
  version_id uuid;
  version_number integer;
  prior_widgets jsonb;
begin
  if not public.can_manage_tenant_site_pages(org) then
    raise exception using message = 'مجوز مدیریت کارت ویزیت را ندارید.', errcode = '42501';
  end if;
  if p_publish is null or not public.is_valid_digital_card_widgets(p_widgets, p_publish) then
    raise exception 'ویجت‌های کارت ویزیت را بررسی کنید. اندازهٔ محتوای کارت حداکثر ۲۵۶ کیلوبایت است.';
  end if;

  token := replace(gen_random_uuid()::text, '-', '');
  title := left(coalesce(nullif(btrim(public.digital_card_brand(org)->>'name'), ''), 'کارت ویزیت دیجیتال'), 180);
  insert into public.site_pages(org_id, slug, title, business_card_token, created_by, updated_by)
  values (org, 'card-' || token, title, token, actor, actor)
  on conflict (org_id) where business_card_token is not null do nothing;
  select * into strict page from public.site_pages p
    where p.org_id = org and p.business_card_token is not null for update;

  select v.blocks, v.version_number into prior_widgets, version_number
  from public.site_page_versions v where v.id = page.draft_version_id and v.page_id = page.id and v.org_id = org;
  if page.draft_version_id is distinct from p_expected_draft and prior_widgets is distinct from p_widgets then
    raise exception 'کارت هم‌زمان در جای دیگری ویرایش شده است. برای دیدن نسخهٔ تازه، صفحه را دوباره باز کنید.';
  end if;
  version_id := page.draft_version_id;
  if prior_widgets is distinct from p_widgets then
    insert into public.site_page_versions (page_id, org_id, version_number, title, slug, blocks, created_by)
    values (page.id, org, coalesce(version_number, 0) + 1, title, page.slug, p_widgets, actor)
    returning id into version_id;
  end if;
  update public.site_pages p set
    draft_version_id = version_id, updated_at = now(), updated_by = actor,
    published_version_id = case when p_publish then version_id else page.published_version_id end,
    published_at = case when p_publish then now() else page.published_at end,
    published_by = case when p_publish then actor else page.published_by end
  where p.id = page.id and p.org_id = org;
  return public.get_digital_card_editor();
end;
$$;
revoke all on function public.save_digital_card(jsonb, uuid, boolean) from public, anon;
grant execute on function public.save_digital_card(jsonb, uuid, boolean) to authenticated;

-- Keep the legacy page editor from replacing the document behind an issued card URL.
create or replace function public.check_digital_card_version()
returns trigger language plpgsql set search_path = public
as $$
begin
  if exists (select 1 from public.site_pages p where p.id = new.page_id and p.org_id = new.org_id and p.business_card_token is not null)
    and not public.is_valid_digital_card_widgets(new.blocks, false) then
    raise exception 'محتوای کارت ویزیت دیجیتال باید از ویرایشگر کارت مدیریت شود.';
  end if;
  return new;
end;
$$;
revoke all on function public.check_digital_card_version() from public, anon, authenticated;
drop trigger if exists check_digital_card_version on public.site_page_versions;
create trigger check_digital_card_version before insert or update of blocks on public.site_page_versions
  for each row execute function public.check_digital_card_version();

drop trigger if exists enforce_digital_card_readonly on public.site_pages;
create trigger enforce_digital_card_readonly before insert or update on public.site_pages
  for each row when (new.business_card_token is not null)
  execute function public.enforce_saas_org_readonly();

create or replace function public.get_published_digital_card(p_token text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('brand', public.digital_card_brand(p.org_id), 'widgets', v.blocks)
  from public.site_pages p
  join public.site_page_versions v on v.id = p.published_version_id and v.page_id = p.id and v.org_id = p.org_id
  left join public.saas_org_settings s on s.org_id = p.org_id
  where p_token ~ '^[a-f0-9]{32}$' and p.business_card_token = p_token
    and p.published_at is not null and coalesce(s.status, 'active') not in ('suspended', 'disabled', 'closed')
    and public.is_valid_digital_card_widgets(v.blocks, true);
$$;
revoke all on function public.get_published_digital_card(text) from public;
grant execute on function public.get_published_digital_card(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
