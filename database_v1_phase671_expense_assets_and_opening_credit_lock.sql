-- Phase 671: Upgrade expense -> assets sync trigger for expense_nature ('asset_purchase'),
-- single vs per_unit registration mode, asset_tag_code, image_url & per-unit overrides,
-- plus server-side lock preventing edits to customers.previous_system_balance_total
-- once any sales invoice has spent from opening_credit.

create or replace function public.sync_assets_from_finalized_expense()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_nature text;
  v_is_legacy_asset boolean;
  v_row_key text;
  v_title text;
  v_quantity numeric;
  v_mode text;
  v_units jsonb;
  v_unit_obj jsonb;
  v_unit integer;
  v_unit_count integer;
  v_tag_code text;
  v_image_url text;
  v_storage_location text;
  v_notes text;
begin
  if new.org_id is null or new.status not in ('approved', 'paid', 'posted') then
    return new;
  end if;

  for v_item in
    select value from jsonb_array_elements(coalesce(new.items, '[]'::jsonb))
  loop
    v_nature := coalesce(nullif(btrim(coalesce(v_item ->> 'expense_nature', '')), ''), 'regular');
    v_is_legacy_asset := coalesce((v_item ->> 'is_asset')::boolean, false);
    if v_nature <> 'asset_purchase' and not (v_nature = 'regular' and v_is_legacy_asset) then
      continue;
    end if;

    v_title := nullif(btrim(coalesce(v_item ->> 'description', '')), '');
    v_row_key := nullif(btrim(coalesce(v_item ->> 'row_key', '')), '');
    if v_title is null then
      v_title := coalesce(nullif(btrim(coalesce(new.name, '')), ''), 'مال خریداری‌شده');
    end if;
    if v_row_key is null then
      raise exception 'شناسه داخلی ردیف مال معتبر نیست؛ ردیف هزینه را دوباره ذخیره کنید.';
    end if;

    begin
      v_quantity := coalesce(nullif(btrim(coalesce(v_item ->> 'quantity', '')), '')::numeric, 1);
    exception when invalid_text_representation then
      v_quantity := 1;
    end;
    if v_quantity <= 0 then
      v_quantity := 1;
    end if;

    v_mode := case
      when v_quantity > 1 and coalesce(nullif(btrim(coalesce(v_item ->> 'asset_registration_mode', '')), ''), 'single') = 'per_unit'
        then 'per_unit'
      else 'single'
    end;

    if v_mode = 'per_unit' then
      v_unit_count := greatest(1, floor(v_quantity)::integer);
      v_units := case when jsonb_typeof(v_item -> 'asset_units') = 'array' then v_item -> 'asset_units' else '[]'::jsonb end;
      for v_unit in 1..v_unit_count loop
        select elem into v_unit_obj
        from jsonb_array_elements(v_units) with ordinality as t(elem, ord)
        where coalesce((elem ->> 'unit_index')::integer, ord::integer) = v_unit
        limit 1;

        v_tag_code := nullif(btrim(coalesce(
          v_unit_obj ->> 'asset_tag_code',
          case when nullif(btrim(coalesce(v_item ->> 'asset_tag_code', '')), '') is not null
            then btrim(v_item ->> 'asset_tag_code') || '-' || v_unit::text
            else ''
          end
        )), '');
        v_image_url := nullif(btrim(coalesce(v_unit_obj ->> 'image_url', v_item ->> 'image_url', '')), '');
        v_storage_location := nullif(btrim(coalesce(v_unit_obj ->> 'storage_location', v_item ->> 'storage_location', '')), '');
        v_notes := nullif(btrim(coalesce(v_unit_obj ->> 'notes', v_item ->> 'description', '')), '');

        insert into public.assets (
          org_id, name, asset_tag_code, image_url, storage_location, notes,
          status, source_expense_document_id, source_expense_row_key, source_expense_unit_index, metadata
        )
        values (
          new.org_id,
          coalesce(nullif(btrim(coalesce(v_unit_obj ->> 'name', '')), ''), v_title || ' (' || v_unit::text || ')'),
          v_tag_code,
          v_image_url,
          v_storage_location,
          v_notes,
          'available',
          new.id,
          v_row_key,
          v_unit,
          jsonb_build_object('source', 'expense_document', 'source_item_key', v_row_key, 'source_unit_index', v_unit, 'asset_registration_mode', 'per_unit')
        )
        on conflict (org_id, source_expense_document_id, source_expense_row_key, source_expense_unit_index)
        do update set
          asset_tag_code = coalesce(excluded.asset_tag_code, public.assets.asset_tag_code),
          image_url = coalesce(excluded.image_url, public.assets.image_url),
          storage_location = coalesce(excluded.storage_location, public.assets.storage_location),
          notes = coalesce(excluded.notes, public.assets.notes),
          metadata = coalesce(public.assets.metadata, '{}'::jsonb) || excluded.metadata;
      end loop;
    else
      v_tag_code := nullif(btrim(coalesce(v_item ->> 'asset_tag_code', '')), '');
      v_image_url := nullif(btrim(coalesce(v_item ->> 'image_url', '')), '');
      v_storage_location := nullif(btrim(coalesce(v_item ->> 'storage_location', '')), '');
      v_notes := nullif(btrim(coalesce(v_item ->> 'description', '')), '');

      insert into public.assets (
        org_id, name, asset_tag_code, image_url, storage_location, notes,
        status, source_expense_document_id, source_expense_row_key, source_expense_unit_index, metadata
      )
      values (
        new.org_id,
        v_title,
        v_tag_code,
        v_image_url,
        v_storage_location,
        v_notes,
        'available',
        new.id,
        v_row_key,
        1,
        jsonb_build_object('source', 'expense_document', 'source_item_key', v_row_key, 'source_unit_index', 1, 'asset_registration_mode', 'single', 'source_expense_quantity', v_quantity)
      )
      on conflict (org_id, source_expense_document_id, source_expense_row_key, source_expense_unit_index)
      do update set
        asset_tag_code = coalesce(excluded.asset_tag_code, public.assets.asset_tag_code),
        image_url = coalesce(excluded.image_url, public.assets.image_url),
        storage_location = coalesce(excluded.storage_location, public.assets.storage_location),
        notes = coalesce(excluded.notes, public.assets.notes),
        metadata = coalesce(public.assets.metadata, '{}'::jsonb) || excluded.metadata;
    end if;
  end loop;

  return new;
end;
$$;

create or replace function public.guard_customer_opening_credit_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_spent boolean;
begin
  if new.previous_system_balance_total is distinct from old.previous_system_balance_total then
    select exists (
      select 1
      from public.invoices inv
      cross join lateral jsonb_array_elements(coalesce(inv.payments, '[]'::jsonb)) as pay
      where inv.org_id = old.org_id
        and inv.customer_id = old.id
        and lower(coalesce(inv.status, '')) not in ('canceled', 'cancelled')
        and lower(coalesce(pay ->> 'payment_type', '')) = 'opening_credit'
        and lower(coalesce(pay ->> 'status', '')) not in ('canceled', 'returned')
        and coalesce(nullif(btrim(coalesce(pay ->> 'amount', '')), '')::numeric, 0) <> 0
    ) into v_has_spent;

    if v_has_spent then
      raise exception 'مانده اول دوره این مشتری در فاکتور فروش مصرف شده است و دیگر قابل تغییر نیست.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_customer_opening_credit_immutable on public.customers;
create trigger trg_guard_customer_opening_credit_immutable
before update of previous_system_balance_total on public.customers
for each row
execute function public.guard_customer_opening_credit_immutable();

-- Customer welcome message checkbox + default workflow template for all organizations (existing & future).
alter table public.customers
  add column if not exists send_welcome_message boolean not null default false;

create or replace function public.ensure_default_customer_welcome_workflow(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_org_id is null then
    return;
  end if;

  if not exists (
    select 1
    from public.workflows w
    where w.org_id = p_org_id
      and w.module_id = 'customers'
      and w.name = 'ارسال پیام خوشامدگویی مشتری'
  ) then
    insert into public.workflows (
      org_id,
      module_id,
      name,
      description,
      trigger_type,
      conditions_all,
      conditions_any,
      actions,
      is_active,
      execution_mode
    ) values (
      p_org_id,
      'customers',
      'ارسال پیام خوشامدگویی مشتری',
      'هنگام فعال شدن گزینهٔ «ارسال پیام خوشامدگویی» روی پروندهٔ مشتری، پیام خوشامدگویی به موبایل اصلی ارسال می‌شود.',
      'on_upsert',
      '[{"id":"welcome_enabled","field":"send_welcome_message","operator":"is_true"}]'::jsonb,
      '[]'::jsonb,
      '[{"id":"welcome_sms_1","type":"send_sms","config":{"recipient_fields":["mobile_1"],"message":"{{first_name}} {{last_name}} عزیز، به خانوادهٔ ما خوش آمدید!"}}]'::jsonb,
      true,
      'first_match'
    );
  end if;
end;
$$;

do $$
declare
  v_org_id uuid;
begin
  for v_org_id in select id from public.organizations loop
    perform public.ensure_default_customer_welcome_workflow(v_org_id);
  end loop;
end;
$$;

create or replace function public.trg_fn_seed_default_customer_welcome_workflow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_default_customer_welcome_workflow(new.id);
  return new;
end;
$$;

drop trigger if exists trg_seed_default_customer_welcome_workflow on public.organizations;
create trigger trg_seed_default_customer_welcome_workflow
after insert on public.organizations
for each row
execute function public.trg_fn_seed_default_customer_welcome_workflow();

