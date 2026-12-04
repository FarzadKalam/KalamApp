begin;

-- The report returns aggregates only. Tenant identity is resolved by the
-- existing membership/host resolver; callers never supply an organization.
create or replace function public.get_current_saas_storage_breakdown()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_org uuid := public.current_org_id();
  v_result jsonb;
begin
  if v_org is null or auth.uid() is null then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  with prefixes(bucket, path, category) as (
    values
      ('images', v_org::text || '/', 'other'),
      ('images', 'per_org/' || v_org::text || '/', 'messaging'),
      ('images', 'ai_files/' || v_org::text || '/', 'ai'),
      ('images', 'ai_generated/' || v_org::text || '/', 'ai'),
      ('images', 'ai_job_inputs/' || v_org::text || '/', 'ai'),
      ('images', 'stories/' || v_org::text || '/', 'other'),
      ('instagram-media', 'per_org/' || v_org::text || '/instagram/', 'instagram'),
      ('email-attachments', v_org::text || '/', 'messaging')
  ), scoped_objects as (
    select o.bucket_id, o.name, o.metadata,
      case
        when p.category = 'messaging' and p.bucket = 'images'
          and split_part(o.name, '/', 3) = 'instagram' then 'instagram'
        else p.category
      end as category, 0 as priority
    from prefixes p
    join storage.objects o on o.bucket_id = p.bucket
      and o.name collate "C" >= p.path collate "C"
      and o.name collate "C" < (left(p.path, -1) || '0') collate "C"
    union all
    -- Legacy paths have no tenant prefix. Only use the existing asset
    -- association for the public images bucket; never probe private paths.
    select o.bucket_id, o.name, o.metadata,
      case
        when o.name ~ '^record_files/[^/]+/[^/]+/ai/' then 'ai'
        when o.name like 'record_files/notes/%' then 'messaging'
        when o.name like 'record_files/%' then 'records'
        else 'other'
      end,
      1
    from public.file_assets a
    join storage.objects o on o.bucket_id = a.storage_bucket and o.name = a.storage_path
    where a.org_id = v_org and a.storage_bucket = 'images'
      and o.name !~ '^([0-9a-fA-F-]{36}|per_org|ai_files|ai_generated|ai_job_inputs|stories)/'
  ), unique_objects as (
    select distinct on (bucket_id, name) category,
      case when metadata->>'size' ~ '^[0-9]{1,18}$'
        then (metadata->>'size')::bigint end as bytes
    from scoped_objects
    order by bucket_id, name, priority
  ), category_totals as (
    select category, count(*) as files, coalesce(sum(bytes), 0) as bytes,
      count(*) filter (where bytes is null) as unknown_sizes
    from unique_objects group by category
  )
  select jsonb_build_object(
    'bytes', coalesce(sum(bytes), 0),
    'files', coalesce(sum(files), 0),
    'unknown_sizes', coalesce(sum(unknown_sizes), 0),
    'categories', coalesce(jsonb_object_agg(category, jsonb_build_object(
      'bytes', bytes, 'files', files, 'unknown_sizes', unknown_sizes
    )), '{}'::jsonb)
  ) into v_result from category_totals;

  return v_result;
end;
$$;

revoke all on function public.get_current_saas_storage_breakdown() from public, anon;
grant execute on function public.get_current_saas_storage_breakdown() to authenticated;
notify pgrst, 'reload schema';
commit;
