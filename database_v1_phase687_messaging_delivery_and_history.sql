-- Use active organization memberships throughout the existing scoped inbox APIs.
begin;
CREATE OR REPLACE FUNCTION public.get_internal_communication_conversations_v3(p_before_cursor timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 80) RETURNS TABLE(section text, conversation_key text, kind text, title text, subtitle text, avatar_url text, role_label text, note_count integer, unread_count integer, latest_message_at timestamp with time zone, last_message_preview text, user_id uuid, group_id uuid, bot_group_id uuid, channel_type text, status text, counterparty_label text, bot_chat_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  with me as (
    select profile.user_id, profile.org_id, profile.role_id
    from public.user_organization_memberships profile
    where profile.user_id = auth.uid() and profile.is_active
      and profile.org_id = public.current_org_id()
    limit 1
  ), candidate as materialized (
    select distinct on (note.id, resolved.conversation_key)
      note.id as note_id,
      note.author_id,
      note.created_at,
      nullif(trim(coalesce(inbox.body, note.content, '')), '') as preview,
      resolved.conversation_key,
      resolved.peer_id
    from me
    join public.notification_inbox_items inbox
      on inbox.org_id = me.org_id
     and inbox.section = 'notes'
     and inbox.source_type = 'note'
    join public.notes note
      on note.id::text = inbox.source_id
     and note.org_id = inbox.org_id
    cross join lateral public.kalam_internal_message_conversation_rows_v4(
      note.org_id,
      note.id,
      note.author_id,
      coalesce(note.mention_user_ids, '{}'::uuid[]),
      coalesce(note.mention_role_ids, '{}'::uuid[]),
      note.source_type,
      coalesce(note.metadata, '{}'::jsonb),
      note.reply_to,
      me.user_id,
      me.role_id,
      inbox.category
    ) resolved
    where public.kalam_can_access_internal_message_v2(
      inbox.is_org_wide,
      inbox.target_user_ids,
      inbox.target_role_ids,
      note.author_id,
      note.mention_user_ids,
      note.mention_role_ids,
      note.source_type,
      note.metadata,
      inbox.category,
      me.user_id,
      me.role_id
    )
    order by note.id, resolved.conversation_key, inbox.created_at desc, inbox.id desc
  ), visible as materialized (
    select candidate.*,
      (
        candidate.author_id = me.user_id
        or read_state.read_at is not null
        or read_state.dismissed_at is not null
        or (
          cursor_state.read_through_at is not null
          and (
            candidate.created_at < cursor_state.read_through_at
            or (
              candidate.created_at = cursor_state.read_through_at
              and candidate.note_id::text <= coalesce(cursor_state.read_through_id, candidate.note_id::text)
            )
          )
        )
      ) as is_read
    from candidate
    join me on true
    left join public.notification_read_states read_state
      on read_state.org_id = me.org_id
     and read_state.user_id = me.user_id
     and read_state.section = 'notes'
     and read_state.source_type = 'note'
     and read_state.source_id = candidate.note_id::text
    left join public.communication_read_cursors cursor_state
      on cursor_state.org_id = me.org_id
     and cursor_state.user_id = me.user_id
     and cursor_state.channel = 'internal'
     and cursor_state.conversation_key = candidate.conversation_key
    where nullif(trim(coalesce(candidate.conversation_key, '')), '') is not null
      and (
        candidate.conversation_key not like 'direct:%'
        or candidate.conversation_key like 'direct:' || me.user_id::text || ':%'
        or candidate.conversation_key like 'direct:%:' || me.user_id::text
      )
  ), summary as (
    select
      conversation_key,
      count(*)::integer as note_count,
      count(*) filter (where not is_read)::integer as unread_count,
      max(created_at) as latest_message_at
    from visible
    group by conversation_key
  ), latest as (
    select distinct on (conversation_key) conversation_key, preview
    from visible
    order by conversation_key, created_at desc, note_id desc
  ), enriched as (
    select
      summary.conversation_key,
      case
        when summary.conversation_key like 'agent:%' then 'agent'
        when summary.conversation_key = 'system' then 'system'
        when summary.conversation_key = 'mine' then 'mine'
        when summary.conversation_key like 'group:%' then 'group'
        else 'direct'
      end as kind,
      case
        when summary.conversation_key like 'agent:%'
          then split_part(summary.conversation_key, ':', 2)
        else null
      end as resolved_agent_key,
      summary.note_count,
      summary.unread_count,
      summary.latest_message_at,
      latest.preview,
      case
        when summary.conversation_key like 'direct:%' then
          case
            when public.kalam_try_uuid(split_part(summary.conversation_key, ':', 2)) = me.user_id
              then public.kalam_try_uuid(split_part(summary.conversation_key, ':', 3))
            else public.kalam_try_uuid(split_part(summary.conversation_key, ':', 2))
          end
        else null::uuid
      end as resolved_user_id,
      case
        when summary.conversation_key like 'group:%'
          then public.kalam_try_uuid(split_part(summary.conversation_key, ':', 2))
        else null::uuid
      end as resolved_group_id
    from summary
    join me on true
    left join latest on latest.conversation_key = summary.conversation_key
  )
  select
    'notes'::text,
    enriched.conversation_key,
    enriched.kind,
    case
      when enriched.kind = 'agent' then public.kalam_agent_label_fa_v1(enriched.resolved_agent_key)
      when enriched.kind = 'system' then 'پیام‌های سیستم'
      when enriched.kind = 'mine' then 'یادداشت‌های من'
      when enriched.kind = 'group' then coalesce(nullif(trim(chat_group.name), ''), 'گروه داخلی')
      else coalesce(nullif(trim(other_profile.full_name), ''), 'کاربر')
    end,
    case
      when enriched.kind = 'agent' then public.kalam_agent_subtitle_fa_v1(enriched.resolved_agent_key)
      when enriched.kind = 'system' then 'اعلان‌ها و پیام‌های سیستمی'
      when enriched.kind = 'mine' then 'یادداشت‌های شخصی'
      when enriched.kind = 'group' then 'گروه داخلی'
      else nullif(trim(other_role.title), '')
    end,
    case when enriched.kind = 'direct' then other_profile.avatar_url else null end,
    case when enriched.kind = 'direct' then other_role.title else null end,
    enriched.note_count,
    enriched.unread_count,
    enriched.latest_message_at,
    enriched.preview,
    case when enriched.kind = 'direct' then enriched.resolved_user_id else null::uuid end,
    case when enriched.kind = 'group' then enriched.resolved_group_id else null::uuid end,
    null::uuid,
    null::text,
    null::text,
    case when enriched.kind = 'agent' then enriched.resolved_agent_key else null::text end,
    null::text
  from enriched
  join me on true
  left join public.chat_groups chat_group
    on enriched.kind = 'group'
   and chat_group.id = enriched.resolved_group_id
   and chat_group.org_id = me.org_id
  left join public.user_organization_memberships peer_membership
    on peer_membership.org_id = me.org_id and peer_membership.user_id = enriched.resolved_user_id and peer_membership.is_active
  left join public.profiles other_profile
    on enriched.kind = 'direct'
   and other_profile.id = enriched.resolved_user_id
   and peer_membership.user_id = other_profile.id
  left join public.org_roles other_role
    on other_role.id = peer_membership.role_id
   and other_role.org_id = me.org_id
  where p_before_cursor is null or enriched.latest_message_at < p_before_cursor
  order by enriched.latest_message_at desc nulls last, 4 asc
  limit least(greatest(coalesce(p_limit, 80), 1), 100);
$$;
CREATE OR REPLACE FUNCTION public.get_internal_communication_timeline_v3(p_conversation_key text, p_limit integer DEFAULT 40, p_before_cursor text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_role_id uuid := null;
  v_key text := nullif(trim(coalesce(p_conversation_key, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 50);
  v_before_ts timestamptz := null;
  v_before_id text := null;
begin
  if v_user_id is null or v_org_id is null or v_key is null then
    return jsonb_build_object('items', '[]'::jsonb, 'unread_count', 0, 'first_unread_id', null, 'has_more_before', false, 'next_before_cursor', null, 'read_model', 'cursor');
  end if;

  select profile.role_id into v_role_id
  from public.user_organization_memberships profile
  where profile.user_id = v_user_id and profile.org_id = v_org_id and profile.is_active
  limit 1;

  if not found then
    return jsonb_build_object('items', '[]'::jsonb, 'unread_count', 0, 'first_unread_id', null, 'has_more_before', false, 'next_before_cursor', null, 'read_model', 'cursor');
  end if;

  if v_key like 'direct:%'
    and v_key not like 'direct:' || v_user_id::text || ':%'
    and v_key not like 'direct:%:' || v_user_id::text then
    return jsonb_build_object('items', '[]'::jsonb, 'unread_count', 0, 'first_unread_id', null, 'has_more_before', false, 'next_before_cursor', null, 'read_model', 'cursor');
  end if;

  if nullif(trim(coalesce(p_before_cursor, '')), '') is not null then
    v_before_ts := nullif(split_part(p_before_cursor, '|', 1), '')::timestamptz;
    v_before_id := nullif(split_part(p_before_cursor, '|', 2), '');
  end if;

  return (
    with eligible_inbox as materialized (
      select inbox.*
      from public.notification_inbox_items inbox
      join public.notes note
        on note.id::text = inbox.source_id
       and note.org_id = inbox.org_id
      where inbox.org_id = v_org_id
        and inbox.section = 'notes'
        and inbox.source_type = 'note'
        and public.kalam_can_access_internal_message_v2(
          inbox.is_org_wide,
          inbox.target_user_ids,
          inbox.target_role_ids,
          note.author_id,
          note.mention_user_ids,
          note.mention_role_ids,
          note.source_type,
          note.metadata,
          inbox.category,
          v_user_id,
          v_role_id
        )
    ), visible as materialized (
      select distinct on (note.id)
        note.id, note.module_id, note.record_id, note.content, note.author_id, note.author_name,
        note.mention_user_ids, note.mention_role_ids, note.created_at, note.reply_to, note.source_type,
        note.metadata, note.is_edited, note.edited_at,
        (
          note.author_id = v_user_id
          or read_state.read_at is not null
          or read_state.dismissed_at is not null
          or (
            cursor_state.read_through_at is not null and (
              note.created_at < cursor_state.read_through_at
              or (
                note.created_at = cursor_state.read_through_at
                and note.id::text <= coalesce(cursor_state.read_through_id, note.id::text)
              )
            )
          )
        ) as is_read
      from eligible_inbox inbox
      join public.notes note
        on note.id::text = inbox.source_id
       and note.org_id = inbox.org_id
      left join public.notification_read_states read_state
        on read_state.org_id = v_org_id
       and read_state.user_id = v_user_id
       and read_state.section = 'notes'
       and read_state.source_type = 'note'
       and read_state.source_id = inbox.source_id
      left join public.communication_read_cursors cursor_state
        on cursor_state.org_id = v_org_id
       and cursor_state.user_id = v_user_id
       and cursor_state.channel = 'internal'
       and cursor_state.conversation_key = v_key
      where public.kalam_internal_message_matches_conversation_v4(
        note.org_id,
        note.id,
        note.author_id,
        coalesce(note.mention_user_ids, '{}'::uuid[]),
        coalesce(note.mention_role_ids, '{}'::uuid[]),
        note.source_type,
        coalesce(note.metadata, '{}'::jsonb),
        note.reply_to,
        v_user_id,
        v_role_id,
        inbox.category,
        v_key
      )
      order by note.id, inbox.created_at desc, inbox.id desc
    ), unread as (
      select count(*) filter (where not is_read)::integer as unread_count
      from visible
    ), windowed as (
      select *
      from visible
      where v_before_ts is null
         or created_at < v_before_ts
         or (created_at = v_before_ts and id::text < coalesce(v_before_id, ''))
      order by created_at desc, id desc
      limit v_limit + 1
    ), page_desc as (
      select * from windowed order by created_at desc, id desc limit v_limit
    ), page as (
      select * from page_desc order by created_at asc, id asc
    ), earliest as (
      select created_at, id::text as id_text from page order by created_at asc, id asc limit 1
    )
    select jsonb_build_object(
      'items', coalesce((
        select jsonb_agg(
          to_jsonb(page) || jsonb_build_object(
            'metadata',
            coalesce(page.metadata, '{}'::jsonb) || jsonb_build_object(
              'read_receipts',
              public.kalam_message_read_receipts_v1(
                v_org_id,
                'internal',
                v_key,
                page.author_id,
                page.created_at,
                page.id
              )
            )
          )
          order by page.created_at asc, page.id asc
        )
        from page
      ), '[]'::jsonb),
      'unread_count', coalesce((select unread_count from unread), 0),
      'first_unread_id', (select id::text from page where not is_read order by created_at asc, id asc limit 1),
      'has_more_before', (select count(*) > v_limit from windowed),
      'next_before_cursor', (select public.kalam_cursor_value(created_at, id_text) from earliest),
      'read_model', 'cursor'
    )
  );
end;
$$;
CREATE OR REPLACE FUNCTION public.get_notification_overlay_feed_v3(p_before_cursor text DEFAULT NULL::text, p_limit integer DEFAULT 20) RETURNS TABLE(section text, source_type text, source_id text, title text, body text, created_at timestamp with time zone, module_id text, record_id text, conversation_key text, payload jsonb, feed_cursor text, has_more boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public
    AS $_$
  with me as (
    select
      auth.uid() as user_id,
      public.current_org_id() as org_id,
      p.role_id
    from public.user_organization_memberships p where p.user_id = auth.uid() and p.org_id = public.current_org_id() and p.is_active
    limit 1
  ),
  limits as (
    select
      least(greatest(coalesce(p_limit, 20), 1), 50) as effective_limit,
      least(greatest(least(greatest(coalesce(p_limit, 20), 1), 50) * 8, 80), 300) as candidate_limit
  ),
  cursor_value as (
    select
      nullif(split_part(coalesce(p_before_cursor, ''), '|', 1), '')::timestamptz as before_at,
      nullif(split_part(coalesce(p_before_cursor, ''), '|', 2), '') as before_key
  ),
  inbox_candidates as (
    select
      nii.section,
      nii.source_type,
      nii.source_id,
      nii.title,
      nii.body,
      nii.module_id,
      nii.record_id,
      nii.category,
      nii.action,
      nii.payload,
      nii.conversation_key,
      coalesce(nii.last_event_at, nii.created_at) as event_at
    from me
    cross join limits
    cross join cursor_value c
    join public.notification_inbox_items nii
      on nii.org_id = me.org_id
     and nii.section in ('notes', 'bot_messages', 'responsibilities')
     and (
       nii.is_org_wide = true
       or me.user_id = any(nii.target_user_ids)
       or (me.role_id is not null and me.role_id = any(nii.target_role_ids))
     )
    where c.before_at is null
       or coalesce(nii.last_event_at, nii.created_at) < c.before_at
       or (
         coalesce(nii.last_event_at, nii.created_at) = c.before_at
         and concat_ws(':', nii.section, nii.source_type, nii.source_id) < coalesce(c.before_key, '')
       )
    order by coalesce(nii.last_event_at, nii.created_at) desc, nii.section desc, nii.source_type desc, nii.source_id desc
    limit (select candidate_limit from limits)
  ),
  note_rows as (
    select
      'notes'::text as section,
      ic.source_type,
      ic.source_id,
      coalesce(nullif(trim(ic.title), ''), case when ic.category in ('system', 'assistant') then 'پیام سیستم' else 'پیام داخلی' end) as title,
      coalesce(nullif(trim(ic.body), ''), nullif(trim(n.content), ''), 'پیام جدید') as body,
      coalesce(ic.event_at, n.created_at) as created_at,
      nullif(trim(coalesce(ic.module_id, n.module_id)), '') as module_id,
      nullif(trim(coalesce(ic.record_id, n.record_id)), '') as record_id,
      conv.conversation_key,
      coalesce(ic.payload, '{}'::jsonb)
        || jsonb_build_object(
          'category', ic.category,
          'conversation_key', conv.conversation_key,
          'author_name', coalesce(nullif(trim(n.author_name), ''), nullif(trim(author_profile.full_name), '')),
          'author_avatar_url', nullif(trim(coalesce(author_profile.avatar_url, '')), ''),
          'conversation_title',
            case
              when conv.conversation_key = 'system' then 'پیام‌های سیستم'
              when conv.conversation_key like 'group:%' then coalesce(nullif(trim(chat_group.name), ''), 'گروه')
              else coalesce(nullif(trim(n.author_name), ''), nullif(trim(author_profile.full_name), ''), 'کاربر سیستم')
            end,
          'conversation_avatar_url',
            case
              when conv.conversation_key like 'direct:%' then nullif(trim(coalesce(author_profile.avatar_url, '')), '')
              else null
            end,
          'group_title', nullif(trim(coalesce(chat_group.name, '')), ''),
          'attachment_previews', public.kalam_extract_note_attachment_previews(n.content)
        ) as payload
    from me
    join inbox_candidates ic
      on ic.section = 'notes'
     and ic.source_type = 'note'
    join public.notes n
      on n.org_id = me.org_id
     and n.id = public.kalam_try_uuid(ic.source_id)
    left join public.profiles author_profile
      on author_profile.org_id = me.org_id
     and author_profile.id = n.author_id
    left join lateral (
      select coalesce(
        ic.conversation_key,
        nullif(trim(ic.payload->>'conversation_key'), ''),
        public.kalam_note_conversation_key(
          n.org_id,
          n.id,
          n.author_id,
          coalesce(n.mention_user_ids, '{}'::uuid[]),
          coalesce(n.source_type, n.metadata->>'source_type'),
          coalesce(n.metadata, '{}'::jsonb),
          n.reply_to
        )
      ) as conversation_key
    ) conv on true
    left join public.chat_groups chat_group
      on chat_group.org_id = me.org_id
     and chat_group.id = case
       when conv.conversation_key ~ '^group:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         then substring(conv.conversation_key from 7)::uuid
       else null::uuid
     end
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = ic.source_type
     and rs.source_id = ic.source_id
    left join public.communication_read_cursors crc
      on crc.org_id = me.org_id
     and crc.user_id = me.user_id
     and crc.channel = 'internal'
     and crc.conversation_key = conv.conversation_key
    where n.author_id is distinct from me.user_id
      and rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and (
        conv.conversation_key = 'system'
        or crc.read_through_at is null
        or n.created_at > crc.read_through_at
        or (
          n.created_at = crc.read_through_at
          and n.id::text > coalesce(crc.read_through_id, '')
        )
      )
  ),
  bot_rows as (
    select
      'bot_messages'::text as section,
      'counterparty_bot_message'::text as source_type,
      m.id::text as source_id,
      coalesce(nullif(trim(g.group_title), ''), 'پیام جدید بات') as title,
      coalesce(nullif(trim(m.content_text), ''), nullif(trim(m.file_name), ''), 'پیام جدید') as body,
      m.created_at,
      null::text as module_id,
      null::text as record_id,
      coalesce(ic.conversation_key, nullif(trim(ic.payload->>'conversation_key'), ''), 'bot:' || g.id::text) as conversation_key,
      coalesce(m.payload, '{}'::jsonb)
        || coalesce(ic.payload, '{}'::jsonb)
        || jsonb_build_object(
          'bot_group_id', g.id::text,
          'group_title', coalesce(nullif(trim(g.group_title), ''), nullif(trim(c.business_name), ''), nullif(trim(c.full_name), ''), nullif(trim(s.business_name), ''), nullif(trim(s.full_name), ''), 'گروه بات'),
          'conversation_title', coalesce(nullif(trim(g.group_title), ''), 'گروه بات'),
          'group_avatar_url', coalesce(nullif(trim(c.image_url), ''), nullif(trim(s.image_url), ''), nullif(trim(g.metadata->>'avatar_url'), '')),
          'counterparty_image_url', coalesce(nullif(trim(c.image_url), ''), nullif(trim(s.image_url), '')),
          'sender_display_name', coalesce(
            nullif(trim(m.payload->>'sender_display_name'), ''),
            nullif(trim(m.payload->>'sender_name'), ''),
            nullif(trim(m.payload->>'username'), ''),
            nullif(trim(m.payload->>'sender_id'), ''),
            nullif(trim(m.payload->>'user_id'), '')
          ),
          'sender_avatar_url', nullif(trim(coalesce(m.payload->>'sender_avatar_url', '')), ''),
          'attachment_previews',
            (
              case
                when jsonb_typeof(coalesce(m.payload, '{}'::jsonb) -> 'attachments') = 'array'
                  then coalesce(m.payload, '{}'::jsonb) -> 'attachments'
                else '[]'::jsonb
              end
            )
            || case
              when nullif(trim(coalesce(m.file_url, '')), '') is not null then
                jsonb_build_array(jsonb_build_object(
                  'name', coalesce(nullif(trim(m.file_name), ''), 'فایل'),
                  'url', nullif(trim(m.file_url), ''),
                  'mime_type', nullif(trim(coalesce(m.mime_type, '')), ''),
                  'file_type', nullif(trim(coalesce(m.message_type, '')), '')
                ))
              else '[]'::jsonb
            end
        ) as payload
    from me
    join inbox_candidates ic
      on ic.section = 'bot_messages'
     and ic.source_type = 'counterparty_bot_message'
    join public.counterparty_bot_messages m
      on m.org_id = me.org_id
     and m.id = public.kalam_try_uuid(ic.source_id)
     and m.direction = 'inbound'
    join public.counterparty_bot_groups g
      on g.org_id = me.org_id
     and g.id = m.bot_group_id
     and public.kalam_can_access_bot_group(g.id, g.org_id)
    left join public.customers c
      on c.org_id = me.org_id
     and c.id = g.customer_id
    left join public.suppliers s
      on s.org_id = me.org_id
     and s.id = g.supplier_id
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = 'counterparty_bot_message'
     and rs.source_id = m.id::text
    left join public.communication_read_cursors crc
      on crc.org_id = me.org_id
     and crc.user_id = me.user_id
     and crc.channel = 'bot'
     and crc.conversation_key = coalesce(ic.conversation_key, nullif(trim(ic.payload->>'conversation_key'), ''), 'bot:' || g.id::text)
    where rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and (
        crc.read_through_at is null
        or m.created_at > crc.read_through_at
        or (
          m.created_at = crc.read_through_at
          and m.id::text > coalesce(crc.read_through_id, '')
        )
      )
  ),
  responsibility_rows as (
    select
      'responsibilities'::text as section,
      ic.source_type,
      ic.source_id,
      coalesce(nullif(trim(ic.title), ''), 'مسئولیت جدید') as title,
      coalesce(nullif(trim(ic.body), ''), 'یک رکورد نیاز به رسیدگی دارد.') as body,
      ic.event_at as created_at,
      nullif(trim(ic.module_id), '') as module_id,
      nullif(trim(ic.record_id), '') as record_id,
      null::text as conversation_key,
      coalesce(ic.payload, '{}'::jsonb)
        || jsonb_build_object(
          'action', nullif(trim(coalesce(ic.action, ic.payload->>'action', '')), ''),
          'module_id', nullif(trim(coalesce(ic.module_id, ic.payload->>'module_id', '')), '')
        ) as payload
    from me
    join inbox_candidates ic
      on ic.section = 'responsibilities'
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = ic.source_type
     and rs.source_id = ic.source_id
    where public.kalam_notification_source_exists(
        me.org_id,
        ic.source_type,
        coalesce(nullif(trim(ic.source_id), ''), nullif(trim(ic.record_id), '')),
        ic.record_id
      )
      and rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
  ),
  task_candidates as (
    select
      t.id,
      t.name,
      t.status,
      t.priority,
      t.created_at
    from me
    cross join limits
    cross join cursor_value c
    join public.tasks t
      on t.org_id = me.org_id
     and lower(trim(coalesce(t.status, ''))) <> 'canceled'
     and (
       (t.assignee_type = 'user' and t.assignee_id = me.user_id)
       or (t.assignee_type = 'role' and me.role_id is not null and (t.assignee_role_id = me.role_id or t.assignee_id = me.role_id))
       or (nullif(trim(coalesce(t.assignee_type, '')), '') is null and (t.assignee_id = me.user_id or t.assignee_id = me.role_id))
     )
    where c.before_at is null
       or t.created_at < c.before_at
       or (
         t.created_at = c.before_at
         and concat_ws(':', 'tasks', 'task', t.id::text) < coalesce(c.before_key, '')
       )
    order by t.created_at desc, t.id desc
    limit (select candidate_limit from limits)
  ),
  task_rows as (
    select
      'tasks'::text as section,
      'task'::text as source_type,
      tc.id::text as source_id,
      coalesce(nullif(trim(tc.name), ''), 'فعالیت جدید') as title,
      'یک فعالیت به شما ارجاع شده است.'::text as body,
      tc.created_at,
      'tasks'::text as module_id,
      tc.id::text as record_id,
      null::text as conversation_key,
      jsonb_build_object('status', tc.status, 'priority', tc.priority) as payload
    from me
    join task_candidates tc on true
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = 'task'
     and rs.source_id = tc.id::text
    where rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and not exists (
        select 1
        from public.recycle_bin_records r
        where r.org_id = me.org_id
          and lower(trim(coalesce(r.source_table, ''))) = 'tasks'
          and trim(coalesce(r.source_record_id::text, '')) = tc.id::text
      )
  ),
  sms_candidates as (
    select
      m.id,
      m.sender,
      m.message_text,
      m.module_id,
      m.record_id,
      m.related_module_id,
      m.related_record_id,
      m.customer_id,
      m.assignee_type,
      m.assignee_id,
      m.assignee_role_id,
      coalesce(m.received_at, m.sent_at, m.created_at) as message_at
    from me
    cross join limits
    cross join cursor_value c
    join public.outbound_messages m
      on m.org_id = me.org_id
     and m.channel_type = 'sms'
     and m.direction = 'inbound'
    where c.before_at is null
       or coalesce(m.received_at, m.sent_at, m.created_at) < c.before_at
       or (
         coalesce(m.received_at, m.sent_at, m.created_at) = c.before_at
         and concat_ws(':', 'sms_messages', 'inbound_sms', m.id::text) < coalesce(c.before_key, '')
       )
    order by coalesce(m.received_at, m.sent_at, m.created_at) desc, m.id desc
    limit (select candidate_limit from limits)
  ),
  sms_rows as (
    select
      'sms_messages'::text as section,
      'inbound_sms'::text as source_type,
      sc.id::text as source_id,
      coalesce(nullif(trim(sc.sender), ''), 'پیامک ورودی') as title,
      coalesce(nullif(trim(sc.message_text), ''), 'پیامک جدید') as body,
      sc.message_at as created_at,
      nullif(trim(sc.module_id), '') as module_id,
      nullif(trim(sc.record_id), '') as record_id,
      null::text as conversation_key,
      jsonb_build_object(
        'sender', sc.sender,
        'related_module_id', sc.related_module_id,
        'related_record_id', sc.related_record_id,
        'customer_id', sc.customer_id
      ) as payload
    from me
    join sms_candidates sc on true
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = 'inbound_sms'
     and rs.source_id = sc.id::text
    where public.kalam_can_view_communication_record_v2(
        'sms',
        me.org_id,
        sc.assignee_type,
        sc.assignee_id,
        sc.assignee_role_id,
        sc.module_id,
        public.kalam_try_uuid(sc.record_id),
        sc.related_module_id,
        public.kalam_try_uuid(sc.related_record_id),
        sc.customer_id,
        null::text,
        null::text,
        null::text,
        null::text,
        null::text,
        null::text
      )
      and rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
  ),
  voip_candidates as (
    select
      c.id,
      c.title,
      c.source_number,
      c.extension,
      c.module_id,
      c.record_id,
      c.related_module_id,
      c.related_record_id,
      c.assignee_type,
      c.assignee_id,
      c.assignee_role_id,
      coalesce(c.started_at, c.created_at) as call_at
    from me
    cross join limits
    cross join cursor_value cur
    join public.voip_call_logs c
      on c.org_id = me.org_id
     and c.direction = 'incoming'
    where cur.before_at is null
       or coalesce(c.started_at, c.created_at) < cur.before_at
       or (
         coalesce(c.started_at, c.created_at) = cur.before_at
         and concat_ws(':', 'voip_calls', 'voip_call', c.id::text) < coalesce(cur.before_key, '')
       )
    order by coalesce(c.started_at, c.created_at) desc, c.id desc
    limit (select candidate_limit from limits)
  ),
  voip_rows as (
    select
      'voip_calls'::text as section,
      'voip_call'::text as source_type,
      vc.id::text as source_id,
      coalesce(nullif(trim(vc.title), ''), nullif(trim(vc.source_number), ''), 'تماس ورودی') as title,
      'تماس ورودی پاسخ‌داده‌نشده یا بررسی‌نشده'::text as body,
      vc.call_at as created_at,
      nullif(trim(vc.module_id), '') as module_id,
      nullif(trim(vc.record_id), '') as record_id,
      null::text as conversation_key,
      jsonb_build_object(
        'source_number', vc.source_number,
        'extension', vc.extension,
        'related_module_id', vc.related_module_id,
        'related_record_id', vc.related_record_id
      ) as payload
    from me
    join voip_candidates vc on true
    left join public.notification_read_states rs
      on rs.org_id = me.org_id
     and rs.user_id = me.user_id
     and rs.source_type = 'voip_call'
     and rs.source_id = vc.id::text
    where public.kalam_can_view_communication_record_v2(
        'voip',
        me.org_id,
        vc.assignee_type,
        vc.assignee_id,
        vc.assignee_role_id,
        vc.module_id,
        public.kalam_try_uuid(vc.record_id),
        vc.related_module_id,
        public.kalam_try_uuid(vc.related_record_id),
        null::uuid,
        null::text,
        null::text,
        null::text,
        null::text,
        null::text,
        null::text
      )
      and rs.read_at is null
      and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
  ),
  all_rows as (
    select * from note_rows
    union all select * from bot_rows
    union all select * from responsibility_rows
    union all select * from task_rows
    union all select * from sms_rows
    union all select * from voip_rows
  ),
  ranked_rows as (
    select
      all_rows.*,
      concat_ws(':', all_rows.section, all_rows.source_type, all_rows.source_id) as cursor_key,
      row_number() over (
        order by all_rows.created_at desc nulls last, concat_ws(':', all_rows.section, all_rows.source_type, all_rows.source_id) desc
      ) as rn,
      count(*) over () as total_count
    from all_rows
    where all_rows.created_at is not null
  )
  select
    ranked_rows.section,
    ranked_rows.source_type,
    ranked_rows.source_id,
    ranked_rows.title,
    ranked_rows.body,
    ranked_rows.created_at,
    ranked_rows.module_id,
    ranked_rows.record_id,
    ranked_rows.conversation_key,
    ranked_rows.payload,
    ranked_rows.created_at::text || '|' || ranked_rows.cursor_key as feed_cursor,
    ranked_rows.total_count > limits.effective_limit as has_more
  from ranked_rows
  cross join limits
  where ranked_rows.rn <= limits.effective_limit
  order by ranked_rows.created_at desc nulls last, ranked_rows.cursor_key desc;
$_$;
CREATE OR REPLACE FUNCTION public.get_notification_overlay_feed_v4(p_before_cursor text DEFAULT NULL::text, p_limit integer DEFAULT 20) RETURNS TABLE(section text, source_type text, source_id text, title text, body text, created_at timestamp with time zone, module_id text, record_id text, conversation_key text, payload jsonb, feed_cursor text, has_more boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  with me as (
    select auth.uid() as user_id, public.current_org_id() as org_id, p.role_id
    from public.user_organization_memberships p where p.user_id = auth.uid() and p.org_id = public.current_org_id() and p.is_active limit 1
  ), limits as (
    select least(greatest(coalesce(p_limit, 20), 1), 50) as effective_limit,
      least(greatest(least(greatest(coalesce(p_limit, 20), 1), 50) * 8, 80), 300) as candidate_limit
  ), cursor_value as (
    select nullif(split_part(coalesce(p_before_cursor, ''), '|', 1), '')::timestamptz as before_at,
      nullif(split_part(coalesce(p_before_cursor, ''), '|', 2), '') as before_key
  ), v3_rows as (
    select f.section, f.source_type, f.source_id, f.title, f.body, f.created_at, f.module_id, f.record_id, f.conversation_key, f.payload
    from me
    cross join lateral public.get_notification_overlay_feed_v3(p_before_cursor, (select candidate_limit from limits)) f
    where not (
      f.section = 'notes'
      and (
        coalesce(f.conversation_key, '') = 'system'
        or lower(trim(coalesce(f.payload->>'category', ''))) in ('system', 'assistant')
      )
    )
    or exists (
      select 1
      from public.notification_inbox_items inbox
      where inbox.org_id = me.org_id
        and inbox.section = 'notes'
        and inbox.source_type = 'note'
        and inbox.source_id = f.source_id
        and (
          me.user_id = any(coalesce(inbox.target_user_ids, '{}'::uuid[]))
          or (me.role_id is not null and me.role_id = any(coalesce(inbox.target_role_ids, '{}'::uuid[])))
        )
    )
  ), note_candidates as (
    select distinct on (coalesce(nii.last_event_at, n.created_at), n.id)
      n.id, n.module_id, n.record_id, n.content, n.author_id, n.author_name, n.mention_user_ids, n.mention_role_ids,
      n.source_type, n.metadata, n.reply_to, n.created_at, nii.title as inbox_title, nii.body as inbox_body,
      nii.payload as inbox_payload, coalesce(nii.last_event_at, n.created_at) as event_at,
      conv.conversation_key as resolved_conversation_key
    from me cross join limits cross join cursor_value cur
    join public.notes n on n.org_id = me.org_id
    left join public.notification_inbox_items nii on nii.org_id = me.org_id and nii.section = 'notes'
      and nii.source_type = 'note' and nii.source_id = n.id::text
    left join public.chat_groups cg on cg.org_id = me.org_id and cg.id = public.kalam_try_uuid(n.metadata->>'chat_group_id')
    left join lateral (
      select coalesce(nullif(trim(nii.conversation_key), ''), nullif(trim(nii.payload->>'conversation_key'), ''),
        public.kalam_note_conversation_key(n.org_id, n.id, n.author_id, coalesce(n.mention_user_ids, '{}'::uuid[]),
          coalesce(n.source_type, n.metadata->>'source_type'), coalesce(n.metadata, '{}'::jsonb), n.reply_to)) as conversation_key
    ) conv on true
    where (cur.before_at is null or coalesce(nii.last_event_at, n.created_at) < cur.before_at
      or (coalesce(nii.last_event_at, n.created_at) = cur.before_at
        and concat_ws(':', 'notes', 'note', n.id::text) < coalesce(cur.before_key, '')))
      and ((nii.id is not null and (nii.is_org_wide = true or me.user_id = any(coalesce(nii.target_user_ids, '{}'::uuid[]))
          or (me.role_id is not null and me.role_id = any(coalesce(nii.target_role_ids, '{}'::uuid[])))))
        or me.user_id = any(coalesce(n.mention_user_ids, '{}'::uuid[]))
        or (me.role_id is not null and me.role_id = any(coalesce(n.mention_role_ids, '{}'::uuid[])))
        or (cg.id is not null and (me.user_id = any(coalesce(cg.user_ids, '{}'::uuid[]))
          or (me.role_id is not null and me.role_id = any(coalesce(cg.role_ids, '{}'::uuid[]))))))
    order by coalesce(nii.last_event_at, n.created_at) desc, n.id desc
    limit (select candidate_limit from limits)
  ), extra_note_rows as (
    select 'notes'::text as section, 'note'::text as source_type, nc.id::text as source_id,
      coalesce(nullif(trim(nc.inbox_title), ''), case when nc.resolved_conversation_key = 'system' then 'پیام سیستم' else 'پیام داخلی' end) as title,
      coalesce(nullif(trim(nc.inbox_body), ''), nullif(trim(nc.content), ''), 'پیام جدید') as body,
      nc.event_at as created_at, nullif(trim(nc.module_id), '') as module_id, nullif(trim(nc.record_id), '') as record_id,
      nc.resolved_conversation_key as conversation_key,
      coalesce(nc.inbox_payload, '{}'::jsonb) || jsonb_build_object(
        'category', case when nc.resolved_conversation_key = 'system' and lower(trim(coalesce(nc.source_type, nc.metadata->>'source_type', ''))) = 'ai' then 'assistant'
          when nc.resolved_conversation_key = 'system' then 'system' when nc.resolved_conversation_key like 'group:%' then 'group' else 'internal' end,
        'conversation_key', nc.resolved_conversation_key, 'author_name', nullif(trim(coalesce(nc.author_name, '')), ''),
        'attachment_previews', public.kalam_extract_note_attachment_previews(nc.content)) as payload
    from me join note_candidates nc on true
    left join public.notification_read_states rs on rs.org_id = me.org_id and rs.user_id = me.user_id
      and rs.section = 'notes' and rs.source_type = 'note' and rs.source_id = nc.id::text
    left join public.communication_read_cursors crc on crc.org_id = me.org_id and crc.user_id = me.user_id
      and crc.channel = 'internal' and crc.conversation_key = nc.resolved_conversation_key
    where rs.read_at is null and rs.dismissed_at is null and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and (nc.resolved_conversation_key = 'system' or nc.author_id is distinct from me.user_id)
      and (crc.read_through_at is null or nc.created_at > crc.read_through_at
        or (nc.created_at = crc.read_through_at and nc.id::text > coalesce(crc.read_through_id, '')))
  ), bot_candidates as (
    select m.id, m.bot_group_id, m.content_text, m.file_url, m.file_name, m.mime_type, m.message_type,
      m.payload as message_payload, m.created_at, g.group_title, g.metadata as group_metadata,
      c.business_name as customer_business_name, c.full_name as customer_full_name, c.image_url as customer_image_url,
      s.business_name as supplier_business_name, s.full_name as supplier_full_name, s.image_url as supplier_image_url
    from me cross join limits cross join cursor_value cur
    join public.counterparty_bot_messages m on m.org_id = me.org_id and m.direction = 'inbound'
    join public.counterparty_bot_groups g on g.org_id = me.org_id and g.id = m.bot_group_id and public.kalam_can_access_bot_group(g.id, g.org_id)
    left join public.customers c on c.org_id = me.org_id and c.id = g.customer_id
    left join public.suppliers s on s.org_id = me.org_id and s.id = g.supplier_id
    left join public.notification_read_states rs on rs.org_id = me.org_id and rs.user_id = me.user_id
      and rs.section = 'bot_messages' and rs.source_type = 'counterparty_bot_message' and rs.source_id = m.id::text
    left join public.communication_read_cursors crc on crc.org_id = me.org_id and crc.user_id = me.user_id
      and crc.channel = 'bot' and crc.conversation_key = 'bot:' || g.id::text
    where rs.read_at is null and rs.dismissed_at is null and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and (crc.read_through_at is null or m.created_at > crc.read_through_at
        or (m.created_at = crc.read_through_at and m.id::text > coalesce(crc.read_through_id, '')))
      and (cur.before_at is null or m.created_at < cur.before_at
        or (m.created_at = cur.before_at and concat_ws(':', 'bot_messages', 'counterparty_bot_message', m.id::text) < coalesce(cur.before_key, '')))
    order by m.created_at desc, m.id desc limit (select candidate_limit from limits)
  ), extra_bot_rows as (
    select 'bot_messages'::text as section, 'counterparty_bot_message'::text as source_type, bc.id::text as source_id,
      coalesce(nullif(trim(bc.group_title), ''), 'پیام جدید بات') as title,
      coalesce(nullif(trim(bc.content_text), ''), nullif(trim(bc.file_name), ''), 'پیام جدید') as body, bc.created_at,
      null::text as module_id, null::text as record_id, 'bot:' || bc.bot_group_id::text as conversation_key,
      coalesce(bc.message_payload, '{}'::jsonb) || jsonb_build_object(
        'bot_group_id', bc.bot_group_id::text,
        'group_title', coalesce(nullif(trim(bc.group_title), ''), nullif(trim(bc.customer_business_name), ''), nullif(trim(bc.customer_full_name), ''), nullif(trim(bc.supplier_business_name), ''), nullif(trim(bc.supplier_full_name), ''), 'گروه بات'),
        'conversation_title', coalesce(nullif(trim(bc.group_title), ''), 'گروه بات'),
        'group_avatar_url', coalesce(nullif(trim(bc.customer_image_url), ''), nullif(trim(bc.supplier_image_url), ''), nullif(trim(bc.group_metadata->>'avatar_url'), '')),
        'counterparty_image_url', coalesce(nullif(trim(bc.customer_image_url), ''), nullif(trim(bc.supplier_image_url), '')),
        'sender_display_name', coalesce(nullif(trim(bc.message_payload->>'sender_display_name'), ''), nullif(trim(bc.message_payload->>'sender_name'), ''), nullif(trim(bc.message_payload->>'username'), ''), nullif(trim(bc.message_payload->>'sender_id'), ''), nullif(trim(bc.message_payload->>'user_id'), '')),
        'sender_avatar_url', nullif(trim(coalesce(bc.message_payload->>'sender_avatar_url', '')), ''),
        'attachment_previews', (case when jsonb_typeof(coalesce(bc.message_payload, '{}'::jsonb)->'attachments') = 'array' then coalesce(bc.message_payload, '{}'::jsonb)->'attachments' else '[]'::jsonb end)
          || case when nullif(trim(coalesce(bc.file_url, '')), '') is not null then jsonb_build_array(jsonb_build_object('name', coalesce(nullif(trim(bc.file_name), ''), 'فایل'), 'url', nullif(trim(bc.file_url), ''), 'mime_type', nullif(trim(coalesce(bc.mime_type, '')), ''), 'file_type', nullif(trim(coalesce(bc.message_type, '')), ''))) else '[]'::jsonb end) as payload
    from bot_candidates bc
  ), all_rows as (
    select * from v3_rows union all select * from extra_note_rows union all select * from extra_bot_rows
  ), deduped as (
    select distinct on (section, source_type, source_id) * from all_rows
    order by section, source_type, source_id, created_at desc nulls last
  ), ranked_rows as (
    select d.*, concat_ws(':', d.section, d.source_type, d.source_id) as cursor_key,
      row_number() over (order by d.created_at desc nulls last, concat_ws(':', d.section, d.source_type, d.source_id) desc) as rn,
      count(*) over () as total_count
    from deduped d where d.created_at is not null
  )
  select r.section, r.source_type, r.source_id, r.title, r.body, r.created_at, r.module_id, r.record_id,
    r.conversation_key, r.payload, r.created_at::text || '|' || r.cursor_key as feed_cursor,
    r.total_count > limits.effective_limit as has_more
  from ranked_rows r cross join limits where r.rn <= limits.effective_limit
  order by r.created_at desc nulls last, r.cursor_key desc;
$$;
CREATE OR REPLACE FUNCTION public.get_notification_overlay_feed_v5(p_before_cursor text DEFAULT NULL::text, p_limit integer DEFAULT 20) RETURNS TABLE(section text, source_type text, source_id text, title text, body text, created_at timestamp with time zone, module_id text, record_id text, conversation_key text, payload jsonb, feed_cursor text, has_more boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  with me as (
    select auth.uid() as user_id, public.current_org_id() as org_id, p.role_id
    from public.user_organization_memberships p where p.user_id = auth.uid() and p.org_id = public.current_org_id() and p.is_active
    limit 1
  ), limits as (
    select least(greatest(coalesce(p_limit, 20), 1), 50) as effective_limit,
      least(greatest(least(greatest(coalesce(p_limit, 20), 1), 50) * 8, 80), 300) as candidate_limit
  ), cursor_value as (
    select nullif(split_part(coalesce(p_before_cursor, ''), '|', 1), '')::timestamptz as before_at,
      nullif(split_part(coalesce(p_before_cursor, ''), '|', 2), '') as before_key
  ), central_rows as (
    select f.section, f.source_type, f.source_id, f.title, f.body, f.created_at, f.module_id, f.record_id,
      f.conversation_key, case when f.section='notes' then coalesce(f.payload,'{}'::jsonb)||jsonb_build_object('author_id',note.author_id) else f.payload end as payload, coalesce(f.has_more, false) as upstream_has_more
    from me
    cross join limits
    cross join lateral public.get_notification_overlay_feed_v4(p_before_cursor, limits.candidate_limit) f
    left join public.notification_inbox_items inbox
      on f.section = 'notes' and inbox.org_id = me.org_id and inbox.section = 'notes'
     and inbox.source_type = 'note' and inbox.source_id = f.source_id
    left join public.notes note on f.section = 'notes' and note.org_id = me.org_id and note.id::text = f.source_id
    where f.section <> 'notes'
      or (note.author_id is distinct from me.user_id and public.kalam_can_access_internal_message_v2(
        inbox.is_org_wide, inbox.target_user_ids, inbox.target_role_ids, note.author_id,
        note.mention_user_ids, note.mention_role_ids, note.source_type, note.metadata, inbox.category,
        me.user_id, me.role_id
      ))
  ), direct_candidates as (
    select m.id, m.direct_thread_id, m.content_text, m.file_url, m.file_name, m.mime_type, m.message_type,
      m.payload as message_payload, m.created_at, t.channel_type, t.chat_id, t.target_module_id,
      t.target_record_id, t.display_name, t.username, t.phone_number
    from me cross join limits cross join cursor_value cur
    join public.counterparty_bot_direct_threads t
      on t.org_id = me.org_id and public.kalam_can_access_bot_direct_thread(t.id, t.org_id)
    join public.counterparty_bot_direct_messages m
      on m.org_id = me.org_id and m.direct_thread_id = t.id and m.direction = 'inbound'
    left join public.notification_read_states rs
      on rs.org_id = me.org_id and rs.user_id = me.user_id
     and rs.source_type = 'counterparty_bot_direct_message' and rs.source_id = m.id::text
     and rs.section in ('bot_direct_messages', 'bot_messages')
    left join public.communication_read_cursors crc
      on crc.org_id = me.org_id and crc.user_id = me.user_id and crc.channel = 'bot'
     and crc.conversation_key = 'bot:direct:' || coalesce(t.channel_type, '') || ':' || coalesce(t.chat_id, '')
    where rs.read_at is null and rs.dismissed_at is null
      and (rs.snoozed_until is null or rs.snoozed_until <= now())
      and (crc.read_through_at is null or m.created_at > crc.read_through_at
        or (m.created_at = crc.read_through_at and m.id::text > coalesce(crc.read_through_id, '')))
      and (cur.before_at is null or m.created_at < cur.before_at
        or (m.created_at = cur.before_at and concat_ws(':', 'bot_direct_messages', 'counterparty_bot_direct_message', m.id::text) < coalesce(cur.before_key, '')))
    order by m.created_at desc, m.id desc
    limit ((select candidate_limit from limits) + 1)
  ), direct_rows as (
    select 'bot_direct_messages'::text as section, 'counterparty_bot_direct_message'::text as source_type,
      dc.id::text as source_id,
      coalesce(nullif(trim(dc.display_name), ''), nullif(trim(dc.message_payload->>'sender_display_name'), ''),
        case when nullif(trim(coalesce(dc.username, dc.message_payload->>'username')), '') is not null then '@' || trim(coalesce(dc.username, dc.message_payload->>'username')) end,
        nullif(trim(dc.chat_id), ''), 'پیام شخصی بات') as title,
      coalesce(nullif(trim(dc.content_text), ''), nullif(trim(dc.file_name), ''), 'پیام جدید') as body,
      dc.created_at, nullif(trim(dc.target_module_id), '') as module_id,
      nullif(trim(dc.target_record_id::text), '') as record_id,
      'bot:direct:' || coalesce(dc.channel_type, '') || ':' || coalesce(dc.chat_id, '') as conversation_key,
      coalesce(dc.message_payload, '{}'::jsonb) || jsonb_build_object(
        'direct_thread_id', dc.direct_thread_id::text, 'channel_type', nullif(trim(dc.channel_type), ''),
        'chat_id', nullif(trim(dc.chat_id), ''),
        'conversation_title', coalesce(nullif(trim(dc.display_name), ''), nullif(trim(dc.message_payload->>'sender_display_name'), ''), nullif(trim(dc.chat_id), ''), 'پیام شخصی بات'),
        'sender_display_name', coalesce(nullif(trim(dc.display_name), ''), nullif(trim(dc.message_payload->>'sender_display_name'), ''), nullif(trim(dc.chat_id), ''), 'پیام شخصی بات'),
        'username', nullif(trim(coalesce(dc.username, dc.message_payload->>'username')), ''),
        'phone_number', nullif(trim(coalesce(dc.phone_number, dc.message_payload->>'phone_number')), ''),
        'attachment_previews',
          (case when jsonb_typeof(coalesce(dc.message_payload, '{}'::jsonb)->'attachments') = 'array' then coalesce(dc.message_payload, '{}'::jsonb)->'attachments' else '[]'::jsonb end)
          || case when nullif(trim(coalesce(dc.file_url, '')), '') is not null then jsonb_build_array(jsonb_build_object(
            'name', coalesce(nullif(trim(dc.file_name), ''), 'فایل'), 'url', nullif(trim(dc.file_url), ''),
            'mime_type', nullif(trim(dc.mime_type), ''), 'file_type', nullif(trim(dc.message_type), '')
          )) else '[]'::jsonb end
      ) as payload,
      false as upstream_has_more
    from direct_candidates dc
  ), candidate_rows as (
    select * from central_rows union all select * from direct_rows
  ), deduped_rows as (
    select distinct on (section, source_type, source_id) *
    from candidate_rows
    order by section, source_type, source_id, created_at desc nulls last
  ), ranked_rows as (
    select dr.*, concat_ws(':', dr.section, dr.source_type, dr.source_id) as cursor_key,
      row_number() over (order by dr.created_at desc nulls last, concat_ws(':', dr.section, dr.source_type, dr.source_id) desc) as row_number,
      count(*) over () as candidate_count,
      bool_or(dr.upstream_has_more) over () as any_upstream_has_more
    from deduped_rows dr
    where dr.created_at is not null
  )
  select rr.section, rr.source_type, rr.source_id, rr.title, rr.body, rr.created_at, rr.module_id, rr.record_id,
    rr.conversation_key, rr.payload, rr.created_at::text || '|' || rr.cursor_key as feed_cursor,
    (rr.candidate_count > limits.effective_limit or rr.any_upstream_has_more) as has_more
  from ranked_rows rr cross join limits
  where rr.row_number <= limits.effective_limit
  order by rr.created_at desc nulls last, rr.cursor_key desc;
$$;
CREATE OR REPLACE FUNCTION public.instagram_project_outbound(p_job uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public
    AS $$

declare j public.instagram_outbound_jobs; a public.instagram_accounts; comment_row public.instagram_comments; contact uuid; conversation uuid; mid text; origin text; recipient text;

begin

 select * into j from public.instagram_outbound_jobs where id=p_job and status='succeeded' and projected_at is null for update;

 if j.id is null then return; end if;

 select * into a from public.instagram_accounts where id=j.account_id and org_id=j.org_id;

 if a.id is null or a.provider_id is distinct from j.provider_id then return; end if;
 origin:=j.source_app;

 mid:=coalesce(nullif(j.provider_result->'data'->>'message_id',''),nullif(j.provider_result->>'message_id',''),'outbound:'||j.id::text);

 if j.job_type='reply_comment' then

  select * into comment_row from public.instagram_comments where org_id=j.org_id and account_id=a.id and provider_comment_id=j.payload->>'comment_id';

  if comment_row.id is null then return; end if;

  insert into public.instagram_comments(org_id,provider_id,account_id,media_id,provider_comment_id,parent_comment_id,direction,source_app,sent_by,content_text,status,provider_payload,commented_at,replied_at)

  values(j.org_id,a.provider_id,a.id,comment_row.media_id,coalesce(j.provider_result->'data'->>'comment_id','outbound:'||j.id::text),comment_row.id,'outbound',origin,j.created_by,j.payload->>'message','resolved',j.provider_result||jsonb_build_object('automated',coalesce((j.payload->>'__automated')::boolean,false)),now(),now())

  on conflict(provider_id,provider_comment_id) do nothing;

  update public.instagram_comments set replied_at=now(),status='resolved' where id=comment_row.id;

  update public.instagram_outbound_jobs set projected_at=now() where id=j.id;

  return;

 end if;

 -- A successful private reply can be the first message with a contact.
 recipient:=coalesce(nullif(trim(j.payload->>'recipient_id'),''),
    (select nullif(trim(author_scoped_id),'') from public.instagram_comments
     where org_id=j.org_id and account_id=a.id and provider_comment_id=j.payload->>'comment_id' limit 1));
 if recipient is null then return; end if;
 insert into public.instagram_contacts(org_id,account_id,instagram_scoped_id)
 values(j.org_id,a.id,recipient) on conflict(account_id,instagram_scoped_id) do nothing;
 select id into contact from public.instagram_contacts where org_id=j.org_id and account_id=a.id and instagram_scoped_id=recipient;
 if contact is null then return; end if;
 select id into conversation from public.instagram_conversations
   where org_id=j.org_id and provider_id=a.provider_id and account_id=a.id and contact_id=contact
   order by (provider_thread_id=recipient) desc, last_message_at desc nulls last,id limit 1;
 if conversation is null then
   insert into public.instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id)
     values(j.org_id,a.provider_id,a.id,contact,recipient)
     on conflict(provider_id,account_id,provider_thread_id) do nothing;
   select id into conversation from public.instagram_conversations where org_id=j.org_id and provider_id=a.provider_id
     and account_id=a.id and contact_id=contact and provider_thread_id=recipient;
   if conversation is null then return; end if;
 end if;

 insert into public.instagram_messages(org_id,conversation_id,provider_message_id,direction,source_app,sent_by,message_type,content_text,buttons,delivery_status,provider_payload,attachment_url)

 values(j.org_id,conversation,mid,'outbound',origin,j.created_by,

 case when j.job_type in ('send_image','send_attachment') then case when j.job_type='send_image' then 'image' when j.payload->>'attachment_type' in ('audio','video') then j.payload->>'attachment_type' else 'file' end when j.job_type='send_generic_template' then 'button' else 'text' end,

 coalesce(j.payload->>'message',j.payload->'elements'->0->>'title','فایل'),coalesce(j.payload->'buttons','[]'),'sent',

 j.provider_result||jsonb_build_object('automated',coalesce((j.payload->>'__automated')::boolean,false),'instagram_images',case when j.job_type='send_image' then j.payload->'images' else null end,'generic_template',case when j.job_type='send_generic_template' then jsonb_build_object('elements',j.payload->'elements') else null end),

 coalesce(j.payload->>'url',j.payload->>'attachment_url',j.payload->>'image_url',j.payload->'images'->0->>'url'))

 on conflict(conversation_id,provider_message_id) do update set source_app=excluded.source_app,sent_by=excluded.sent_by,

 provider_payload=instagram_messages.provider_payload||excluded.provider_payload,buttons=excluded.buttons,

 message_type=excluded.message_type,content_text=excluded.content_text,

 attachment_url=coalesce(excluded.attachment_url,instagram_messages.attachment_url);

 update public.instagram_conversations set last_message_preview=coalesce(j.payload->>'message','پیام ارسال شد'),last_message_at=now(),last_outbound_at=now(),updated_at=now() where id=conversation and org_id=j.org_id;

 update public.instagram_outbound_jobs set projected_at=now() where id=j.id;

end; $$;
revoke all on function public.instagram_project_outbound(uuid) from public,anon,authenticated;
grant execute on function public.instagram_project_outbound(uuid) to service_role;
-- A call can start as ringing and only become missed on update.
drop trigger if exists trg_inbox_missed_call_push on public.notification_inbox_items;
create trigger trg_inbox_missed_call_push after update of category on public.notification_inbox_items
for each row when (new.section='voip_calls' and new.category='missed' and old.category is distinct from new.category
  and new.payload->>'direction' in ('incoming','inbound'))
execute function public.dispatch_notification_inbox_web_push_v1();
notify pgrst, 'reload schema';
commit;
