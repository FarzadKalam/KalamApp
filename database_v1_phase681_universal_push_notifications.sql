-- TazeSystem - Phase 681
-- Universal Web Push dispatch from notification_inbox_items + retention cleanup cron.

begin;

create or replace function public.cleanup_web_push_delivery_attempts_v1(
  p_retention_days integer default 30,
  p_batch_limit integer default 5000
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
  v_disabled integer := 0;
begin
  if to_regclass('public.web_push_delivery_attempts') is not null then
    with doomed as (
      select id
      from public.web_push_delivery_attempts
      where created_at < now() - make_interval(days => greatest(1, coalesce(p_retention_days, 30)))
      order by created_at asc
      limit greatest(100, least(coalesce(p_batch_limit, 5000), 20000))
    )
    delete from public.web_push_delivery_attempts target
    using doomed
    where target.id = doomed.id;
    get diagnostics v_deleted = row_count;
  end if;

  if to_regclass('public.web_push_subscriptions') is not null then
    update public.web_push_subscriptions
    set disabled_at = now(), updated_at = now()
    where disabled_at is null
      and (
        failure_count >= 10
        or (expires_at is not null and expires_at <= now())
      );
    get diagnostics v_disabled = row_count;
  end if;

  return jsonb_build_object(
    'deleted_attempts', v_deleted,
    'disabled_subscriptions', v_disabled
  );
end;
$$;

revoke all on function public.cleanup_web_push_delivery_attempts_v1(integer, integer) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'cleanup_web_push_delivery_attempts_daily') then
      perform cron.schedule(
        'cleanup_web_push_delivery_attempts_daily',
        '15 3 * * *',
        $cron$select public.cleanup_web_push_delivery_attempts_v1(30, 5000);$cron$
      );
    end if;
  end if;
end;
$$;

create or replace function public.dispatch_notification_inbox_web_push_v1()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_supabase_url text;
  v_service_key text;
  v_section text := lower(trim(coalesce(new.section, '')));
  v_category text := lower(trim(coalesce(new.category, '')));
  v_conv_key text := nullif(trim(coalesce(new.conversation_key, new.payload->>'conversation_key', '')), '');
  v_bot_group_id text := nullif(trim(coalesce(new.payload->>'bot_group_id', '')), '');
  v_direct_thread_id text := nullif(trim(coalesce(new.payload->>'direct_thread_id', '')), '');
  v_url text := '/messages';
  v_tag text;
  v_body text;
begin
  if to_regclass('public.web_push_subscriptions') is null then
    return null;
  end if;

  -- Fast-path exit when organization has no active Web Push subscribers.
  if not exists (
    select 1
    from public.web_push_subscriptions sub
    where sub.org_id = new.org_id
      and sub.disabled_at is null
      and (sub.expires_at is null or sub.expires_at > now())
  ) then
    return null;
  end if;

  v_supabase_url := nullif(trim(coalesce(current_setting('app.supabase_url', true), '')), '');
  v_service_key := nullif(trim(coalesce(current_setting('app.service_role_key', true), '')), '');
  if v_supabase_url is null or v_service_key is null then
    return null;
  end if;

  -- Ignore internal likes noise for OS push tray.
  if new.source_type = 'note_like' then
    return null;
  end if;

  -- Compute clean deep-link route and grouping tag per conversation/section.
  if v_section = 'notes' then
    if v_category = 'agent' or (v_conv_key is not null and v_conv_key like 'agent:%') then
      v_url := '/ai?inbox=1';
      if v_conv_key is not null and v_conv_key like 'agent:%' then
        v_url := '/ai?inbox=1&agent=' || replace(v_conv_key, 'agent:', '');
      end if;
    elsif v_conv_key is not null then
      v_url := '/messages?tab=notes&conversation=' || v_conv_key;
    else
      v_url := '/messages?tab=notes';
    end if;
  elsif v_section in ('bot_group_messages', 'bot_direct_messages', 'bot_messages') then
    if v_direct_thread_id is not null then
      v_url := '/messages?tab=bot_direct_messages&botDirectThread=' || v_direct_thread_id;
    elsif v_bot_group_id is not null then
      v_url := '/messages?tab=bot_messages&botGroup=' || v_bot_group_id;
    else
      v_url := '/messages?tab=bot_messages';
    end if;
  elsif v_section in ('sms', 'sms_messages') then
    v_url := '/messages?tab=sms_messages';
  elsif v_section = 'instagram_messages' then
    v_url := '/instagram';
  elsif v_section = 'voip_calls' then
    v_url := '/contact-center';
  elsif v_section = 'tasks' and coalesce(new.record_id, new.source_id, '') <> '' then
    v_url := '/tasks/' || coalesce(new.record_id, new.source_id);
  elsif v_section = 'responsibilities' and nullif(trim(coalesce(new.module_id, '')), '') is not null and nullif(trim(coalesce(new.record_id, '')), '') is not null then
    v_url := '/' || trim(new.module_id) || '/' || trim(new.record_id);
  else
    v_url := '/messages?tab=notes&conversation=system';
  end if;

  v_tag := coalesce(
    nullif(v_section || ':' || coalesce(v_conv_key, v_bot_group_id, v_direct_thread_id, ''), v_section || ':'),
    v_section || ':' || coalesce(new.source_id, new.id::text)
  );
  v_body := left(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g'), 240);

  begin
    perform net.http_post(
      url := rtrim(v_supabase_url, '/') || '/functions/v1/web-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_service_key,
        'x-kalam-internal', 'notification-inbox-web-push'
      ),
      body := jsonb_build_object(
        'orgId', new.org_id,
        'eventKey', 'inbox:' || new.id::text,
        'section', v_section,
        'category', v_category,
        'direction', coalesce(nullif(lower(trim(coalesce(new.payload->>'direction', ''))), ''), 'inbound'),
        'chatGroupId', nullif(trim(coalesce(new.payload->>'chat_group_id', '')), ''),
        'targetUserIds', coalesce(new.target_user_ids, array[]::uuid[]),
        'targetRoleIds', coalesce(new.target_role_ids, array[]::uuid[]),
        'isOrgWide', coalesce(new.is_org_wide, false),
        'title', coalesce(nullif(trim(coalesce(new.title, '')), ''), 'اعلان جدید در تازه سیستم'),
        'message', v_body,
        'url', v_url,
        'tag', v_tag
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Push delivery must never roll back core notification inserts.
    raise warning 'dispatch_notification_inbox_web_push_v1 failed: %', sqlerrm;
  end;

  return null;
end;
$$;

revoke all on function public.dispatch_notification_inbox_web_push_v1() from public, anon, authenticated;

drop trigger if exists trg_notification_inbox_items_web_push on public.notification_inbox_items;
create trigger trg_notification_inbox_items_web_push
after insert on public.notification_inbox_items
for each row execute function public.dispatch_notification_inbox_web_push_v1();

notify pgrst, 'reload schema';

commit;
