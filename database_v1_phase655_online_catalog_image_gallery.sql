begin;

create or replace function public.get_public_online_catalog_image_gallery(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  c public.online_catalogs%rowtype;
  ids uuid[];
  result jsonb := '[]'::jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return result; end if;
  select * into c from public.online_catalogs where public_token = p_token and is_active = true limit 1;
  if not found then return result; end if;
  select coalesce(array_agg(value::uuid), '{}'::uuid[]) into ids
  from jsonb_array_elements_text(c.source_record_ids)
  where value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

  select coalesce(jsonb_agg(jsonb_build_object(
    'module_id', rf.module_id, 'record_id', rf.record_id, 'file_url', rf.file_url,
    'file_name', rf.file_name, 'mime_type', rf.mime_type,
    'image_url', case when rf.module_id = 'products' then p.image_url when rf.module_id = 'billboards' then b.image_url else '' end
  ) order by rf.module_id, rf.record_id, rf.sort_order nulls last, rf.created_at), '[]'::jsonb)
  into result
  from public.record_files rf
  left join public.products p on p.org_id = rf.org_id and p.id = rf.record_id and rf.module_id = 'products'
  left join public.billboards b on b.org_id = rf.org_id and b.id = rf.record_id and rf.module_id = 'billboards'
  where rf.org_id = c.org_id and rf.file_type = 'image'
    and (
      (c.module_id = 'products' and rf.module_id = 'products' and rf.record_id = any(ids))
      or (c.module_id = 'billboards' and rf.module_id = 'billboards' and rf.record_id = any(ids))
      or (c.module_id = 'price_lists' and rf.module_id in ('products', 'billboards')
        and exists (
          select 1 from public.price_lists pl
          cross join lateral jsonb_array_elements(coalesce(pl.items, '[]'::jsonb)) item(value)
          where pl.org_id = c.org_id and pl.id = any(ids) and item.value->>'product_id' = rf.record_id::text
        ))
    );
  return result;
end;
$$;

revoke all on function public.get_public_online_catalog_image_gallery(text) from public, authenticated;
grant execute on function public.get_public_online_catalog_image_gallery(text) to anon;
notify pgrst, 'reload schema';
commit;
