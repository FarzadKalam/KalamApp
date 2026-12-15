begin;

-- پیکربندی مشترک همگام‌سازی (نگاشت دسته/محصول به لیست قیمت‌ها و ماژول‌های صنفی اختیاری)
-- قابل مشاهده و ویرایش از هر دو سمت (پنل تازه‌سیستم و افزونه رسمی وردپرس).
alter table public.external_connections
  add column if not exists sync_config jsonb not null default '{}'::jsonb;

-- پشتیبانی از متغیرهای ووکامرس (variation_id)، لیست قیمت‌ها و پر کردن فیلدهای تکمیلی بومی
-- ردیف اقلام فاکتور (ابعاد، تعداد ابعاد، واحد اصلی/فرعی، زمان تحویل، بازه تاریخ، لیست قیمت و شرح).
create or replace function public.import_woocommerce_order(p_connection_id uuid, p_external_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_connection public.external_connections%rowtype;
  v_order public.external_order_inbox%rowtype;
  v_invoice_id uuid;
  v_customer_id uuid;
  v_product_id uuid;
  v_product_main_unit text;
  v_product_sub_unit text;
  v_product_delivery_time text;
  v_customer_external text;
  v_line jsonb;
  v_items jsonb := '[]'::jsonb;
  v_currency text;
  v_local_currency text;
  v_factor numeric := 1;
  v_name text;
  v_sku text;
  v_parent_external text;
  v_variation_external text;
  v_product_external text;
  v_line_description text;
  v_meta_length numeric;
  v_meta_width numeric;
  v_meta_dim_count numeric;
  v_meta_delivery_time text;
  v_meta_start_date text;
  v_meta_end_date text;
  v_meta_price_list_id uuid;
  v_meta_main_unit text;
  v_meta_sub_unit text;
  v_line_item jsonb;
  v_qty numeric;
  v_match_count integer;
  v_existing_paid numeric;
  v_existing_payments jsonb;
  v_subtotal numeric := 0;
  v_origin_code text;
begin
  select * into v_connection from public.external_connections
  where id = p_connection_id and provider = 'woocommerce' and is_active = true;
  if not found then raise exception 'Connection unavailable'; end if;
  select * into v_order from public.external_order_inbox
  where connection_id = p_connection_id and org_id = v_connection.org_id and external_id = p_external_id
  for update;
  if not found then raise exception 'Order unavailable'; end if;
  select local_id into v_invoice_id from public.external_record_links
  where connection_id = p_connection_id and module_key = 'invoices' and external_id = p_external_id;
  if v_invoice_id is null then
    select value->>'value' into v_origin_code
    from jsonb_array_elements(coalesce(v_order.payload->'meta_data', '[]'::jsonb))
    where value->>'key' = '_tazesystem_invoice_code' limit 1;
    if nullif(trim(coalesce(v_origin_code, '')), '') is not null then
      select id into v_invoice_id from public.invoices
      where org_id = v_connection.org_id and system_code = v_origin_code limit 1;
      if v_invoice_id is not null then
        insert into public.external_record_links(org_id, connection_id, module_key, local_id, external_id)
        values (v_connection.org_id, p_connection_id, 'invoices', v_invoice_id, p_external_id);
        update public.external_order_inbox set processing_status = 'processed' where id = v_order.id;
        return v_invoice_id;
      end if;
    end if;
  end if;
  if v_invoice_id is not null and coalesce(v_connection.sync_policy->>'invoices', 'manual') <> 'woocommerce' then
    return v_invoice_id;
  end if;

  select upper(coalesce(currency_code, 'IRT')) into v_local_currency
  from public.company_settings where org_id = v_connection.org_id limit 1;
  v_local_currency := coalesce(v_local_currency, 'IRT');
  v_currency := upper(coalesce(v_order.payload->>'currency', ''));
  if v_currency not in ('IRR', 'IRT') or v_local_currency not in ('IRR', 'IRT') then
    raise exception 'WooCommerce order currency cannot be mapped safely';
  end if;
  if v_currency = 'IRR' and v_local_currency = 'IRT' then v_factor := 0.1; end if;
  if v_currency = 'IRT' and v_local_currency = 'IRR' then v_factor := 10; end if;

  if nullif(trim(v_order.payload#>>'{billing,email}'), '') is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      v_connection.org_id::text || ':woo-customer:' || lower(v_order.payload#>>'{billing,email}'), 0));
  end if;
  v_customer_external := nullif(nullif(trim(coalesce(v_order.payload->>'customer_id', '')), ''), '0');
  if v_customer_external is not null then
    select local_id into v_customer_id from public.external_record_links
    where connection_id = p_connection_id and module_key = 'customers' and external_id = v_customer_external;
  end if;
  if v_customer_id is null and nullif(trim(v_order.payload#>>'{billing,email}'), '') is not null then
    select count(*), (array_agg(id))[1] into v_match_count, v_customer_id from public.customers
    where org_id = v_connection.org_id and lower(email) = lower(v_order.payload#>>'{billing,email}');
    if v_match_count > 1 then raise exception 'Ambiguous customer email'; end if;
  end if;
  if v_customer_id is null and v_invoice_id is not null then
    select customer_id into v_customer_id from public.invoices
    where id = v_invoice_id and org_id = v_connection.org_id;
  end if;
  if v_customer_id is null then
    v_name := trim(concat_ws(' ', nullif(v_order.payload#>>'{billing,first_name}', ''), nullif(v_order.payload#>>'{billing,last_name}', '')));
    insert into public.customers(org_id, full_name, first_name, last_name, email, mobile_1)
    values (v_connection.org_id, coalesce(nullif(v_name, ''), 'مشتری فروشگاه'),
      nullif(v_order.payload#>>'{billing,first_name}', ''), nullif(v_order.payload#>>'{billing,last_name}', ''),
      nullif(v_order.payload#>>'{billing,email}', ''), nullif(v_order.payload#>>'{billing,phone}', ''))
    returning id into v_customer_id;
  end if;
  if v_customer_external is not null then
    insert into public.external_record_links(org_id, connection_id, module_key, local_id, external_id)
    values (v_connection.org_id, p_connection_id, 'customers', v_customer_id, v_customer_external)
    on conflict do nothing;
  end if;

  for v_line in select value from jsonb_array_elements(coalesce(v_order.payload->'line_items', '[]'::jsonb)) loop
    v_product_id := null;
    v_product_main_unit := null;
    v_product_sub_unit := null;
    v_product_delivery_time := null;
    v_sku := nullif(trim(coalesce(v_line->>'sku', '')), '');
    v_parent_external := nullif(nullif(trim(coalesce(v_line->>'product_id', '')), ''), '0');
    v_variation_external := nullif(nullif(trim(coalesce(v_line->>'variation_id', '')), ''), '0');
    v_product_external := case
      when v_variation_external is not null and v_parent_external is not null then v_parent_external || ':' || v_variation_external
      else coalesce(v_variation_external, v_parent_external)
    end;

    if v_product_external is not null then
      perform pg_advisory_xact_lock(hashtextextended(
        v_connection.org_id::text || ':woo-product:' || v_product_external, 0));
    end if;

    if v_product_external is not null then
      select local_id into v_product_id from public.external_record_links
      where connection_id = p_connection_id and module_key = 'products'
        and external_id = v_product_external;
    end if;
    if v_product_id is null and v_variation_external is not null then
      select local_id into v_product_id from public.external_record_links
      where connection_id = p_connection_id and module_key = 'products'
        and external_id = v_variation_external;
    end if;
    if v_product_id is null and v_sku is not null then
      select count(*), (array_agg(id))[1] into v_match_count, v_product_id from public.products
      where org_id = v_connection.org_id and (lower(manual_code) = lower(v_sku) or lower(system_code) = lower(v_sku));
      if v_match_count > 1 then raise exception 'Ambiguous product SKU'; end if;
    end if;
    if v_product_id is null and v_variation_external is null and v_parent_external is not null then
      select local_id into v_product_id from public.external_record_links
      where connection_id = p_connection_id and module_key = 'products'
        and external_id = v_parent_external;
    end if;
    if v_product_id is null then
      insert into public.products(org_id, name, manual_code, product_type, sell_price)
      values (v_connection.org_id, coalesce(nullif(v_line->>'name', ''), 'کالای فروشگاه'),
        v_sku, 'goods', coalesce(nullif(v_line->>'price', '')::numeric, 0) * v_factor)
      returning id into v_product_id;
    end if;
    if v_product_external is not null then
      insert into public.external_record_links(org_id, connection_id, module_key, local_id, external_id)
      values (v_connection.org_id, p_connection_id, 'products', v_product_id, v_product_external)
      on conflict do nothing;
    end if;

    select main_unit, sub_unit, delivery_time
      into v_product_main_unit, v_product_sub_unit, v_product_delivery_time
    from public.products
    where id = v_product_id and org_id = v_connection.org_id;

    -- استخراج فیلدهای تکمیلی ساختاریافته (_tazesystem_*) برای سازگاری کامل با EditableTable فاکتور
    select
      max(case when meta.value->>'key' = '_tazesystem_length' and (meta.value->>'value') ~ '^[0-9]+(\.[0-9]+)?$' then (meta.value->>'value')::numeric end),
      max(case when meta.value->>'key' = '_tazesystem_width' and (meta.value->>'value') ~ '^[0-9]+(\.[0-9]+)?$' then (meta.value->>'value')::numeric end),
      max(case when meta.value->>'key' = '_tazesystem_dimension_count' and (meta.value->>'value') ~ '^[0-9]+(\.[0-9]+)?$' then (meta.value->>'value')::numeric end),
      max(case when meta.value->>'key' = '_tazesystem_delivery_time' then nullif(trim(meta.value->>'value'), '') end),
      max(case when meta.value->>'key' = '_tazesystem_start_date' and (meta.value->>'value') ~ '^\d{4}-\d{2}-\d{2}$' then trim(meta.value->>'value') end),
      max(case when meta.value->>'key' = '_tazesystem_end_date' and (meta.value->>'value') ~ '^\d{4}-\d{2}-\d{2}$' then trim(meta.value->>'value') end),
      max(case when meta.value->>'key' = '_tazesystem_price_list_id' and (meta.value->>'value') ~ '^[0-9a-fA-F-]{36}$' then (meta.value->>'value')::uuid end),
      max(case when meta.value->>'key' = '_tazesystem_main_unit' then nullif(trim(meta.value->>'value'), '') end),
      max(case when meta.value->>'key' = '_tazesystem_sub_unit' then nullif(trim(meta.value->>'value'), '') end)
    into
      v_meta_length, v_meta_width, v_meta_dim_count,
      v_meta_delivery_time, v_meta_start_date, v_meta_end_date,
      v_meta_price_list_id, v_meta_main_unit, v_meta_sub_unit
    from jsonb_array_elements(coalesce(v_line->'meta_data', '[]'::jsonb)) as meta(value);

    -- تأیید اینکه price_list_id متعلق به همین سازمان است (جلوگیری از نشت بین orgها)
    if v_meta_price_list_id is not null then
      perform 1 from public.price_lists
      where id = v_meta_price_list_id and org_id = v_connection.org_id;
      if not found then
        v_meta_price_list_id := null;
      end if;
    end if;

    select nullif(string_agg(
      trim(coalesce(nullif(meta.value->>'display_key', ''), meta.value->>'key')) || ': ' ||
      trim(regexp_replace(
        coalesce(nullif(meta.value->>'display_value', ''), meta.value->>'value', ''),
        '<[^>]+>', '', 'g'
      )),
      ' | '
      order by meta.ordinal
    ), '') into v_line_description
    from jsonb_array_elements(coalesce(v_line->'meta_data', '[]'::jsonb)) with ordinality as meta(value, ordinal)
    where left(trim(coalesce(meta.value->>'key', '')), 1) <> '_'
      and jsonb_typeof(coalesce(meta.value->'value', 'null'::jsonb)) in ('string', 'number', 'boolean')
      and nullif(trim(coalesce(nullif(meta.value->>'display_value', ''), meta.value->>'value', '')), '') is not null;

    v_qty := greatest(coalesce(nullif(v_line->>'quantity', '')::numeric, 1), 0);
    v_meta_main_unit := coalesce(v_meta_main_unit, v_product_main_unit);
    v_meta_sub_unit := coalesce(v_meta_sub_unit, v_product_sub_unit);
    v_meta_delivery_time := coalesce(v_meta_delivery_time, v_product_delivery_time);

    -- اگر ابعاد (طول و عرض) از سفارش آمده و واحد مساحتی است، مقدار کل فاکتور بر اساس مساحت × تعداد ابعاد تنظیم می‌شود
    if v_meta_length is not null and v_meta_length > 0
       and v_meta_width is not null and v_meta_width > 0
       and coalesce(v_meta_main_unit, '') in ('متر مربع', 'سانتیمتر مربع', 'میلیمتر مربع') then
      v_meta_dim_count := greatest(coalesce(v_meta_dim_count, v_qty, 1), 1);
      v_qty := round(v_meta_length * v_meta_width * v_meta_dim_count, 3);
    end if;

    v_subtotal := v_subtotal + coalesce(nullif(v_line->>'subtotal', '')::numeric, 0) * v_factor;
    v_line_item := jsonb_build_object(
      'product_id', v_product_id, 'quantity', v_qty,
      'unit_price', case when v_qty > 0 then round(coalesce(nullif(v_line->>'subtotal', '')::numeric, 0) * v_factor / v_qty, 2) else 0 end,
      'total_price', round(coalesce(nullif(v_line->>'total', '')::numeric, 0) * v_factor, 2),
      'vat', round(coalesce(nullif(v_line->>'total_tax', '')::numeric, 0) * v_factor, 2)
    );
    if v_meta_main_unit is not null then
      v_line_item := v_line_item || jsonb_build_object('main_unit', v_meta_main_unit);
    end if;
    if v_meta_length is not null and v_meta_length > 0 and v_meta_width is not null and v_meta_width > 0 then
      v_line_item := v_line_item || jsonb_build_object(
        'length', round(v_meta_length, 3),
        'width', round(v_meta_width, 3),
        'dimension_count', round(greatest(coalesce(v_meta_dim_count, 1), 1), 3),
        'dimension_count_to_sub_quantity', true,
        'sub_unit', 'عدد',
        'sub_quantity', round(greatest(coalesce(v_meta_dim_count, 1), 1), 3)
      );
    elsif v_meta_sub_unit is not null then
      v_line_item := v_line_item || jsonb_build_object('sub_unit', v_meta_sub_unit);
    end if;
    if v_meta_delivery_time is not null then
      v_line_item := v_line_item || jsonb_build_object('delivery_time', left(v_meta_delivery_time, 120));
    end if;
    if v_meta_start_date is not null then
      v_line_item := v_line_item || jsonb_build_object('start_date', v_meta_start_date);
    end if;
    if v_meta_end_date is not null then
      v_line_item := v_line_item || jsonb_build_object('end_date', v_meta_end_date);
    end if;
    if v_meta_price_list_id is not null then
      v_line_item := v_line_item || jsonb_build_object('price_list_id', v_meta_price_list_id);
    end if;
    if v_line_description is not null then
      v_line_item := v_line_item || jsonb_build_object('description', left(v_line_description, 1500));
    end if;
    v_items := v_items || jsonb_build_array(v_line_item);
  end loop;

  if v_invoice_id is null then
    insert into public.invoices(org_id, name, invoice_date, status, customer_id, sale_source,
      "invoiceItems", subtotal_before_tax, shipping_amount, invoice_discount_amount,
      total_invoice_amount, total_received_amount, remaining_balance)
    values (v_connection.org_id,
      'سفارش فروشگاه شماره ' || coalesce(nullif(v_order.payload->>'number', ''), p_external_id),
      coalesce(nullif(left(v_order.payload->>'date_created', 10), '')::date, current_date),
      'created', v_customer_id, 'woocommerce', v_items,
      round(v_subtotal, 2),
      round(coalesce(nullif(v_order.payload->>'shipping_total', '')::numeric, 0) * v_factor, 2),
      round(coalesce(nullif(v_order.payload->>'discount_total', '')::numeric, 0) * v_factor, 2),
      round(coalesce(nullif(v_order.payload->>'total', '')::numeric, 0) * v_factor, 2), 0,
      round(coalesce(nullif(v_order.payload->>'total', '')::numeric, 0) * v_factor, 2))
    returning id into v_invoice_id;
    insert into public.external_record_links(org_id, connection_id, module_key, local_id, external_id)
    values (v_connection.org_id, p_connection_id, 'invoices', v_invoice_id, p_external_id);
  else
    select total_received_amount, payments into v_existing_paid, v_existing_payments
    from public.invoices where id = v_invoice_id and org_id = v_connection.org_id for update;
    if not found or coalesce(v_existing_paid, 0) <> 0
      or jsonb_array_length(coalesce(v_existing_payments, '[]'::jsonb)) > 0 then
      raise exception 'Paid or missing invoice cannot be overwritten';
    end if;
    update public.invoices set
      name = 'سفارش فروشگاه شماره ' || coalesce(nullif(v_order.payload->>'number', ''), p_external_id),
      customer_id = v_customer_id, "invoiceItems" = v_items,
      subtotal_before_tax = round(v_subtotal, 2),
      shipping_amount = round(coalesce(nullif(v_order.payload->>'shipping_total', '')::numeric, 0) * v_factor, 2),
      invoice_discount_amount = round(coalesce(nullif(v_order.payload->>'discount_total', '')::numeric, 0) * v_factor, 2),
      total_invoice_amount = round(coalesce(nullif(v_order.payload->>'total', '')::numeric, 0) * v_factor, 2),
      remaining_balance = round(coalesce(nullif(v_order.payload->>'total', '')::numeric, 0) * v_factor, 2),
      updated_at = now()
    where id = v_invoice_id and org_id = v_connection.org_id;
    update public.external_record_links set synced_at = now(), external_updated_at = v_order.source_updated_at
    where connection_id = p_connection_id and module_key = 'invoices' and external_id = p_external_id;
  end if;
  update public.external_order_inbox set processing_status = 'processed'
  where id = v_order.id;
  return v_invoice_id;
end;
$$;

revoke all on function public.import_woocommerce_order(uuid, text) from public, anon, authenticated;
grant execute on function public.import_woocommerce_order(uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
