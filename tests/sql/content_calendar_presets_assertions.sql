begin;
set local role authenticated;
set local fixture.user_id = '30000000-0000-0000-0000-000000000001';
set local fixture.org_id = '20000000-0000-0000-0000-000000000001';
set local fixture.calendar_enabled = 'yes';
set local fixture.calendar_edit = 'yes';

do $$
declare
  calendar constant uuid := '10000000-0000-0000-0000-000000000001';
  other_calendar constant uuid := '10000000-0000-0000-0000-000000000002';
  draft jsonb := jsonb_build_object('id', 'example', 'status', 'draft', 'content_calendar_id', calendar, 'stage_name', 'Original');
  edited jsonb := draft || '{"stage_name":"Edited"}'::jsonb;
  drafts jsonb;
begin
  insert into public.content_calendar_presets(preset_key, customization) values ('story', '{"title":"Org A"}');
  begin
    insert into public.content_calendar_presets(org_id, preset_key, customization)
    values ('20000000-0000-0000-0000-000000000002', 'story', '{}');
    raise exception 'Cross-org update was accepted';
  exception when insufficient_privilege then null;
  end;

  perform public.apply_ai_content_calendar_draft_change(calendar, null, jsonb_build_array(draft));
  perform public.apply_ai_content_calendar_draft_change(calendar, null, jsonb_build_array(draft));
  select execution_process_draft into drafts from public.content_calendars where id = calendar;
  if drafts <> jsonb_build_array(draft) then raise exception 'Draft append must be idempotent'; end if;
  perform public.apply_ai_content_calendar_draft_change(calendar, draft, jsonb_build_array(edited));
  begin
    perform public.apply_ai_content_calendar_draft_change(calendar, draft, '[]');
    raise exception 'Stale draft was deleted';
  exception when raise_exception then
    if sqlerrm = 'Stale draft was deleted' then raise; end if;
  end;
  perform public.apply_ai_content_calendar_draft_change(calendar, edited, '[]');
  select execution_process_draft into drafts from public.content_calendars where id = calendar;
  if drafts <> '[]' then raise exception 'Edited draft was not deleted'; end if;

  begin
    perform public.apply_ai_content_calendar_draft_change(other_calendar, null, jsonb_build_array(draft));
    raise exception 'Cross-org draft change was accepted';
  exception when raise_exception then
    if sqlerrm = 'Cross-org draft change was accepted' then raise; end if;
  end;

  perform set_config('fixture.calendar_enabled', 'no', true);
  if exists(select 1 from public.content_calendar_presets) then raise exception 'Disabled plan can read presets'; end if;
  begin
    perform public.apply_ai_content_calendar_draft_change(calendar, null, jsonb_build_array(draft));
    raise exception 'Disabled plan can write drafts';
  exception when insufficient_privilege then null;
  end;
  perform set_config('fixture.calendar_enabled', 'yes', true);
  perform set_config('fixture.org_id', '', true);
  if exists(select 1 from public.content_calendar_presets) then raise exception 'Missing org can read presets'; end if;
end;
$$;
rollback;
