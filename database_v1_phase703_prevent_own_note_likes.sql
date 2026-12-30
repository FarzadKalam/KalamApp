begin;
set local lock_timeout = '5s';

create or replace function public.kalam_toggle_note_like(
  p_note_id uuid,
  p_liked boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_note public.notes%rowtype;
  v_metadata jsonb;
  v_likes jsonb;
  v_next_liked boolean;
  v_display_name text;
begin
  if v_user_id is null or v_org_id is null or p_note_id is null then
    raise insufficient_privilege;
  end if;

  select *
  into v_note
  from public.notes n
  where n.id = p_note_id
    and n.org_id = v_org_id
  for update;

  if not found then
    raise insufficient_privilege;
  end if;

  if not public.kalam_can_access_note(
    v_note.id,
    v_note.author_id,
    v_note.org_id,
    v_note.mention_user_ids,
    v_note.mention_role_ids,
    v_note.reply_to,
    coalesce(v_note.metadata, '{}'::jsonb)
  ) or not public.kalam_system_note_recipient_guard_v1(
    v_note.id,
    v_note.org_id,
    v_note.source_type,
    v_note.metadata,
    v_note.mention_user_ids,
    v_note.mention_role_ids
  ) then
    raise insufficient_privilege;
  end if;

  v_metadata := case
    when jsonb_typeof(v_note.metadata) = 'object' then v_note.metadata
    else '{}'::jsonb
  end;
  v_likes := case
    when jsonb_typeof(v_metadata -> 'likes') = 'object' then v_metadata -> 'likes'
    else '{}'::jsonb
  end;

  v_next_liked := coalesce(p_liked, not (v_likes ? v_user_id::text));

  if v_next_liked and v_note.author_id = v_user_id then
    raise insufficient_privilege using message = 'امکان پسندیدن پیام خودتان وجود ندارد.';
  end if;

  if v_next_liked then
    select coalesce(
      nullif(btrim(p.full_name), ''),
      nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
      'کاربر سازمان'
    )
    into v_display_name
    from public.profiles p
    where p.id = v_user_id
    limit 1;

    v_likes := v_likes || jsonb_build_object(
      v_user_id::text,
      jsonb_build_object(
        'user_id', v_user_id::text,
        'user_name', coalesce(v_display_name, 'کاربر سازمان'),
        'liked_at', now()
      )
    );
  else
    v_likes := v_likes - v_user_id::text;
  end if;

  update public.notes
  set metadata = jsonb_set(v_metadata, '{likes}', v_likes, true)
  where id = v_note.id
    and org_id = v_org_id;

  return jsonb_build_object(
    'liked', v_next_liked,
    'likes', v_likes,
    'count', (select count(*) from jsonb_object_keys(v_likes))
  );
end;
$$;

revoke all on function public.kalam_toggle_note_like(uuid, boolean) from public, anon;
grant execute on function public.kalam_toggle_note_like(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
