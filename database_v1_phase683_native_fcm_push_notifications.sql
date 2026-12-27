-- TazeSystem - Phase 683
-- Native Android/iOS FCM push token registry, delivery attempts, retention cleanup,
-- and unified Web Push + FCM dispatch wakeup from notification_inbox_items.

begin;

create table if not exists public.native_push_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'android' check (platform in ('android', 'ios')),
  token text not null,
  device_label text,
  app_version text,
  last_used_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0),
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_native_push_tokens_org_user_token unique (org_id, user_id, token)
);

create index if not exists idx_native_push_tokens_org_user_active
  on public.native_push_tokens (org_id, user_id, updated_at desc)
  where disabled_at is null;

create table if not exists public.native_push_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  token_id uuid not null references public.native_push_tokens(id) on delete cascade,
  event_key text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'expired')),
  provider_status integer,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_native_push_delivery_attempt unique (org_id, token_id, event_key)
);

create index if not exists idx_native_push_delivery_attempts_org_time
  on public.native_push_delivery_attempts (org_id, created_at desc);

alter table public.native_push_tokens enable row level security;
alter table public.native_push_delivery_attempts enable row level security;

revoke all on public.native_push_tokens from public, anon, authenticated;
revoke all on public.native_push_delivery_attempts from public, anon, authenticated;

create or replace function public.register_native_push_token_v1(
  p_token text,
  p_platform text default 'android',
  p_app_version text default null,
  p_device_label text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_token text := nullif(trim(coalesce(p_token, '')), '');
  v_platform text := lower(trim(coalesce(p_platform, 'android')));
begin
  if v_user_id is null or v_org_id is null or v_token is null or length(v_token) < 20 then
    return false;
  end if;

  if v_platform not in ('android', 'ios') then
    v_platform := 'android';
  end if;

  if not exists (
    select 1
    from public.user_organization_memberships membership
    where membership.user_id = v_user_id
      and membership.org_id = v_org_id
      and membership.is_active
  ) then
    return false;
  end if;

  insert into public.native_push_tokens (
    org_id, user_id, platform, token, app_version, device_label, disabled_at, failure_count, last_used_at
  ) values (
    v_org_id,
    v_user_id,
    v_platform,
    v_token,
    nullif(left(trim(coalesce(p_app_version, '')), 32), ''),
    nullif(left(trim(coalesce(p_device_label, '')), 120), ''),
    null,
    0,
    now()
  )
  on conflict (org_id, user_id, token) do update set
    platform = excluded.platform,
    app_version = coalesce(excluded.app_version, public.native_push_tokens.app_version),
    device_label = coalesce(excluded.device_label, public.native_push_tokens.device_label),
    disabled_at = null,
    failure_count = 0,
    last_used_at = now(),
    updated_at = now();

  return true;
end;
$$;

create or replace function public.unregister_native_push_token_v1(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_token text := nullif(trim(coalesce(p_token, '')), '');
begin
  if v_user_id is null or v_org_id is null or v_token is null then
    return false;
  end if;

  update public.native_push_tokens
  set disabled_at = now(), updated_at = now()
  where org_id = v_org_id
    and user_id = v_user_id
    and token = v_token;

  return found;
end;
$$;

create or replace function public.has_current_native_push_token_v1(p_token text default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.current_org_id() is not null
    and exists (
      select 1
      from public.native_push_tokens t
      where t.org_id = public.current_org_id()
        and t.user_id = auth.uid()
        and t.disabled_at is null
        and (
          nullif(trim(coalesce(p_token, '')), '') is null
          or t.token = trim(p_token)
        )
    );
$$;

grant execute on function public.register_native_push_token_v1(text, text, text, text) to authenticated;
grant execute on function public.unregister_native_push_token_v1(text) to authenticated;
grant execute on function public.has_current_native_push_token_v1(text) to authenticated;
revoke all on function public.register_native_push_token_v1(text, text, text, text) from public, anon;
revoke all on function public.unregister_native_push_token_v1(text) from public, anon;
revoke all on function public.has_current_native_push_token_v1(text) from public, anon;

-- Extend daily retention cleanup to cover both Web Push and Native FCM attempts/tokens.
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
  v_deleted_web integer := 0;
  v_disabled_web integer := 0;
  v_deleted_native integer := 0;
  v_disabled_native integer := 0;
  v_days integer := greatest(1, coalesce(p_retention_days, 30));
  v_limit integer := greatest(100, least(coalesce(p_batch_limit, 5000), 20000));
begin
  if to_regclass('public.web_push_delivery_attempts') is not null then
    with doomed as (
      select id from public.web_push_delivery_attempts
      where created_at < now() - make_interval(days => v_days)
      order by created_at asc
      limit v_limit
    )
    delete from public.web_push_delivery_attempts target
    using doomed where target.id = doomed.id;
    get diagnostics v_deleted_web = row_count;
  end if;

  if to_regclass('public.web_push_subscriptions') is not null then
    update public.web_push_subscriptions
    set disabled_at = now(), updated_at = now()
    where disabled_at is null
      and (failure_count >= 10 or (expires_at is not null and expires_at <= now()));
    get diagnostics v_disabled_web = row_count;
  end if;

  if to_regclass('public.native_push_delivery_attempts') is not null then
    with doomed as (
      select id from public.native_push_delivery_attempts
      where created_at < now() - make_interval(days => v_days)
      order by created_at asc
      limit v_limit
    )
    delete from public.native_push_delivery_attempts target
    using doomed where target.id = doomed.id;
    get diagnostics v_deleted_native = row_count;
  end if;

  if to_regclass('public.native_push_tokens') is not null then
    update public.native_push_tokens
    set disabled_at = now(), updated_at = now()
    where disabled_at is null and failure_count >= 10;
    get diagnostics v_disabled_native = row_count;
  end if;

  return jsonb_build_object(
    'deleted_web_attempts', v_deleted_web,
    'disabled_web_subscriptions', v_disabled_web,
    'deleted_native_attempts', v_deleted_native,
    'disabled_native_tokens', v_disabled_native
  );
end;
$$;

revoke all on function public.cleanup_web_push_delivery_attempts_v1(integer, integer) from public, anon, authenticated;

-- Update inbox push trigger fast-path to wake web-push if EITHER web OR native FCM subscribers exist.
create or replace function public.dispatch_notification_inbox_web_push_v1()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_supabase_url text;
  v_service_key text;
  v_has_web boolean := false;
  v_has_native boolean := false;
  v_section text := lower(trim(coalesce(new.section, '')));
  v_category text := lower(trim(coalesce(new.category, '')));
  v_conv_key text := nullif(trim(coalesce(new.conversation_key, new.payload->>'conversation_key', '')), '');
  v_bot_group_id text := nullif(trim(coalesce(new.payload->>'bot_group_id', '')), '');
  v_direct_thread_id text := nullif(trim(coalesce(new.payload->>'direct_thread_id', '')), '');
  v_url text := '/messages';
  v_tag text;
  v_body text;
begin
  if to_regclass('public.web_push_subscriptions') is not null then
    select exists (
      select 1 from public.web_push_subscriptions sub
      where sub.org_id = new.org_id
        and sub.disabled_at is null
        and (sub.expires_at is null or sub.expires_at > now())
    ) into v_has_web;
  end if;

  if to_regclass('public.native_push_tokens') is not null then
    select exists (
      select 1 from public.native_push_tokens tok
      where tok.org_id = new.org_id
        and tok.disabled_at is null
    ) into v_has_native;
  end if;

  if not v_has_web and not v_has_native then
    return null;
  end if;

  v_supabase_url := nullif(trim(coalesce(current_setting('app.supabase_url', true), '')), '');
  v_service_key := nullif(trim(coalesce(current_setting('app.service_role_key', true), '')), '');
  if v_supabase_url is null or v_service_key is null then
    return null;
  end if;

  if new.source_type = 'note_like' then
    return null;
  end if;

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
    raise warning 'dispatch_notification_inbox_web_push_v1 failed: %', sqlerrm;
  end;

  return null;
end;
$$;

revoke all on function public.dispatch_notification_inbox_web_push_v1() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
