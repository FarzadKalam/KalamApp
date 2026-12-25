-- Phase 679: Scalable tag-filtered keyset listing RPC for report archive snapshots.
-- Uses SECURITY INVOKER so existing RLS policies on report_result_snapshots and record_tags
-- remain strictly enforced without any hardcoded 500-row client prefilter.

begin;

create or replace function public.list_report_snapshots_by_tag(
  p_report_id uuid,
  p_tag_id uuid,
  p_limit integer default 15,
  p_cursor_captured_at timestamptz default null,
  p_cursor_id uuid default null,
  p_search text default null,
  p_source text default null,
  p_created_by uuid default null,
  p_from_date timestamptz default null,
  p_to_date timestamptz default null
)
returns table (
  id uuid,
  org_id uuid,
  report_id uuid,
  name text,
  description text,
  source text,
  config_fingerprint text,
  row_count integer,
  payload_bytes integer,
  captured_at timestamptz,
  expires_at timestamptz,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    s.id,
    s.org_id,
    s.report_id,
    s.name,
    s.description,
    s.source,
    s.config_fingerprint,
    s.row_count,
    s.payload_bytes,
    s.captured_at,
    s.expires_at,
    s.created_by,
    s.updated_by,
    s.created_at,
    s.updated_at
  from public.report_result_snapshots s
  inner join public.record_tags rt
    on rt.org_id = s.org_id
   and rt.module_id = 'report_result_snapshots'
   and rt.record_id = s.id::text
   and rt.tag_id = p_tag_id
  where s.org_id = public.current_org_id()
    and s.report_id = p_report_id
    and (p_source is null or p_source not in ('manual', 'scheduled') or s.source = p_source)
    and (p_created_by is null or s.created_by = p_created_by)
    and (p_from_date is null or s.captured_at >= p_from_date)
    and (p_to_date is null or s.captured_at <= p_to_date)
    and (
      nullif(btrim(coalesce(p_search, '')), '') is null
      or s.name ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
      or coalesce(s.description, '') ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
    )
    and (
      p_cursor_captured_at is null
      or p_cursor_id is null
      or s.captured_at < p_cursor_captured_at
      or (s.captured_at = p_cursor_captured_at and s.id < p_cursor_id)
    )
  order by s.captured_at desc, s.id desc
  limit greatest(1, least(coalesce(p_limit, 15), 50)) + 1;
$$;

revoke all on function public.list_report_snapshots_by_tag(uuid, uuid, integer, timestamptz, uuid, text, text, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.list_report_snapshots_by_tag(uuid, uuid, integer, timestamptz, uuid, text, text, uuid, timestamptz, timestamptz) to authenticated, service_role;

create index if not exists idx_record_tags_org_module_tag_record
  on public.record_tags (org_id, module_id, tag_id, record_id);

commit;
