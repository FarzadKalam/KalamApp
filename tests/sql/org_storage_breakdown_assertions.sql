insert into storage.objects values
  ('images', 'record_files/customers/example/a.jpg', '{"size":10}'),
  ('images', 'record_files/customers/example/ai/a.jpg', '{"size":"20"}'),
  ('images', 'record_files/notes/unlinked/a.jpg', '{"size":30}'),
  ('images', 'per_org/11111111-1111-1111-1111-111111111111/telegram/inbound/a.jpg', '{"size":40}'),
  ('instagram-media', 'per_org/11111111-1111-1111-1111-111111111111/instagram/cache/a.jpg', '{"size":50}'),
  ('images', 'per_org/11111111-1111-1111-1111-111111111111/instagram/cache/published.jpg', '{"size":5}'),
  ('images', 'ai_generated/11111111-1111-1111-1111-111111111111/a.jpg', '{"size":"unknown"}'),
  ('images', 'ai_generated/22222222-2222-2222-2222-222222222222/b.jpg', '{"size":999}'),
  ('private-backups', '11111111-1111-1111-1111-111111111111/backup.zip', '{"size":999}');

insert into public.file_assets
select '11111111-1111-1111-1111-111111111111', bucket_id, name from storage.objects;

insert into public.file_assets values
  ('11111111-1111-1111-1111-111111111111', 'images', 'record_files/customers/missing.jpg');

set role authenticated;
set test.user_id = '33333333-3333-3333-3333-333333333333';
set test.org_id = '11111111-1111-1111-1111-111111111111';

do $$
declare report jsonb := public.get_current_saas_storage_breakdown();
begin
  if report->>'bytes' <> '155' or report->>'files' <> '7' or report->>'unknown_sizes' <> '1'
    or report #>> '{categories,records,bytes}' is distinct from '10'
    or report #>> '{categories,messaging,bytes}' is distinct from '70'
    or report #>> '{categories,instagram,bytes}' is distinct from '55'
    or report #>> '{categories,ai,bytes}' is distinct from '20' then
    raise exception 'Unexpected usage: %', report;
  end if;
end;
$$;

set test.org_id = '22222222-2222-2222-2222-222222222222';
do $$
begin
  if public.get_current_saas_storage_breakdown()->>'bytes' is distinct from '999' then
    raise exception 'Report included storage from another tenant';
  end if;
end;
$$;

reset test.org_id;
do $$
begin
  perform public.get_current_saas_storage_breakdown();
  raise exception 'Report allowed access without an organization';
exception when insufficient_privilege then
  null;
end;
$$;

reset role;
do $$
begin
  if has_function_privilege('anon', 'public.get_current_saas_storage_breakdown()', 'execute') then
    raise exception 'Anonymous role can read the report';
  end if;
end;
$$;
