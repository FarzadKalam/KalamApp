begin;

-- Physical column names only. The Edge Function supplies its registry tables,
-- then intersects these names with the current plan, role and field schema.
create or replace function public.mcp_record_columns(p_tables text[])
returns jsonb
language sql stable security invoker
set search_path = public
as $$
  select coalesce(jsonb_object_agg(t.relname, jsonb_build_object(
    'columns',t.columns,'readOnly',t.relkind in ('v','m')
  )), '{}'::jsonb)
  from (
    select c.relname, c.relkind, jsonb_agg(a.attname order by a.attnum) as columns
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
    where n.nspname='public' and c.relkind in ('r','p','v','m')
      and c.relname=any(p_tables) and cardinality(p_tables) between 1 and 256
    group by c.oid,c.relname,c.relkind
    having bool_or(a.attname='org_id') and bool_or(a.attname='id')
  ) t;
$$;
revoke all on function public.mcp_record_columns(text[]) from public,anon,authenticated;
grant execute on function public.mcp_record_columns(text[]) to service_role;
notify pgrst,'reload schema';
commit;
