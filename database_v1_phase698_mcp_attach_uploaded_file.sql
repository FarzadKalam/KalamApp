begin;

-- The MCP service validates module, field and record permissions before uploading.
create or replace function public.mcp_attach_uploaded_record_file(
  p_org uuid, p_actor uuid, p_module text, p_record uuid, p_name text,
  p_mime text, p_bytes integer, p_checksum text
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_path text;
  v_asset uuid;
  v_entry uuid;
  v_kind text;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_org is null or p_actor is null or p_record is null
    or coalesce(p_module, '') !~ '^[a-z][a-z0-9_]{0,63}$' or left(p_module, 5)='saas_'
    or coalesce(p_checksum, '') !~ '^[a-f0-9]{64}$'
    or coalesce(length(trim(p_name)), 0) not between 1 and 150
    or p_mime is null or p_mime not in ('image/png','image/jpeg','application/pdf','text/plain','text/csv')
    or coalesce(p_bytes, 0) not between 1 and 2097152
    or not coalesce(public.org_has_plan_feature(p_org, 'mcp_access', false), false)
    or not exists (
      select 1 from public.user_organization_memberships m
      join public.organizations o on o.id=m.org_id and o.is_active
      where m.org_id=p_org and m.user_id=p_actor and m.is_active
    )
  then raise exception 'ثبت فایل مجاز نیست.' using errcode='42501'; end if;

  v_path := concat_ws('/',p_org,'record_files',p_module,p_record,p_checksum);
  perform pg_advisory_xact_lock(hashtextextended('mcp-file:' || v_path,0));
  if not exists(select 1 from storage.objects where bucket_id='tenant-private' and name=v_path)
  then raise exception 'فایل بارگذاری‌شده پیدا نشد.' using errcode='42501'; end if;

  select id into v_asset from public.file_assets
  where org_id=p_org and storage_bucket='tenant-private' and storage_path=v_path
    and origin_module_id=p_module and origin_record_id=p_record;
  if not found then
    v_kind := case when p_mime like 'image/%' then 'image' when p_mime='application/pdf' then 'document' else 'file' end;
    insert into public.file_assets(org_id,storage_bucket,storage_path,display_name,canonical_name,mime_type,file_type,
      file_size_bytes,checksum_sha256,visibility,is_public,uploaded_by,origin_module_id,origin_record_id)
    values (p_org,'tenant-private',v_path,p_name,p_name,p_mime,v_kind,p_bytes,p_checksum,'org',false,p_actor,p_module,p_record)
    returning id into v_asset;
  end if;
  select id into v_entry from public.file_entries where org_id=p_org and asset_id=v_asset
    and module_id=p_module and record_id=p_record and entry_type='origin' and not is_deleted limit 1;
  if not found then
    insert into public.file_entries(org_id,asset_id,entry_type,entry_name,module_id,record_id,created_by)
    values(p_org,v_asset,'origin',p_name,p_module,p_record,p_actor) returning id into v_entry;
  end if;
  return jsonb_build_object('fileId',v_entry,'name',p_name,'bytes',p_bytes);
end;
$$;

revoke all on function public.mcp_attach_uploaded_record_file(uuid,uuid,text,uuid,text,text,integer,text) from public, anon, authenticated;
grant execute on function public.mcp_attach_uploaded_record_file(uuid,uuid,text,uuid,text,text,integer,text) to service_role;
notify pgrst, 'reload schema';

commit;
