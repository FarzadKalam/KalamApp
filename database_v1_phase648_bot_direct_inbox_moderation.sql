begin;
set local lock_timeout = '3s';

alter table public.counterparty_bot_direct_threads
  add column if not exists inbox_blocked_at timestamptz,
  add column if not exists inbox_removed_at timestamptz,
  add column if not exists inbox_last_received_at timestamptz;

create index if not exists idx_bot_direct_blocked_inbox
  on public.counterparty_bot_direct_threads (org_id, inbox_blocked_at desc, id)
  where inbox_blocked_at is not null;

create or replace function public.kalam_bot_direct_inbox_permissions()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce((
    select coalesce(r.permissions -> '__communications', '{}'::jsonb)
    from public.user_organization_memberships m
    left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
    where m.org_id = public.current_org_id() and m.user_id = auth.uid() and m.is_active
      and (m.role_id is null or r.id is not null)
      and r.permissions #> '{__communications,view}' is distinct from 'false'::jsonb
      and r.permissions #> '{__communications,fields,use_bot_channels}' is distinct from 'false'::jsonb
    limit 1
  ), 'null'::jsonb);
$$;

create or replace function public.kalam_bot_direct_inbox_acl(
  p_thread public.counterparty_bot_direct_threads, p_permissions jsonb
) returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_role uuid;
  v_users uuid[];
  v_roles uuid[];
begin
  if p_thread.id is null or v_user is null or p_thread.org_id is distinct from public.current_org_id()
    or coalesce(jsonb_typeof(p_permissions), '') <> 'object' then return false; end if;
  select m.role_id into v_role from public.user_organization_memberships m
    where m.org_id = p_thread.org_id and m.user_id = v_user and m.is_active limit 1;
  if not found then return false; end if;
  v_users := public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_user_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_profile_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'user_ids');
  v_roles := public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_role_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'role_ids');
  return coalesce(p_thread.created_by = v_user or p_thread.profile_id = v_user, false)
    or coalesce(v_user = any(v_users), false)
    or coalesce(v_role = any(v_roles), false)
    or (p_thread.created_by is null and p_thread.profile_id is null
      and cardinality(v_users) = 0 and cardinality(v_roles) = 0);
end;
$$;

create or replace function public.kalam_can_access_bot_direct_thread(p_thread_id uuid, p_org_id uuid default null)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select public.kalam_bot_direct_inbox_acl(t, public.kalam_bot_direct_inbox_permissions())
    from public.counterparty_bot_direct_threads t
    where t.id = p_thread_id and t.org_id = public.current_org_id()
      and (p_org_id is null or p_org_id = t.org_id)
      and t.inbox_blocked_at is null
      and (t.inbox_removed_at is null or t.inbox_last_received_at > t.inbox_removed_at)
  ), false);
$$;

create or replace function public.kalam_set_bot_direct_inbox_state(p_thread_id uuid, p_action text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_org uuid := public.current_org_id();
  v_permissions jsonb := public.kalam_bot_direct_inbox_permissions();
  v_thread public.counterparty_bot_direct_threads;
begin
  if v_org is null or p_action is null or p_action not in ('block', 'unblock', 'remove')
    or v_permissions -> 'edit' = 'false'::jsonb
    or (p_action = 'remove' and v_permissions #> '{fields,remove_bot_direct}' is distinct from 'true'::jsonb)
    or (p_action in ('block', 'unblock') and v_permissions #> '{fields,block_bot_direct}' is distinct from 'true'::jsonb)
    or exists (select 1 from public.saas_org_settings s where s.org_id = v_org and s.is_readonly)
  then raise exception 'اجازهٔ مدیریت این گفت‌وگوی بات را ندارید.' using errcode = '42501'; end if;

  select * into v_thread from public.counterparty_bot_direct_threads t
    where t.id = p_thread_id and t.org_id = v_org for update;
  if not found or not public.kalam_bot_direct_inbox_acl(v_thread, v_permissions)
    or not public.org_has_plan_feature(v_org, v_thread.channel_type || '_bot', false)
  then raise exception 'اجازهٔ مدیریت این گفت‌وگوی بات را ندارید.' using errcode = '42501'; end if;

  update public.counterparty_bot_direct_threads
  set inbox_blocked_at = case p_action when 'block' then coalesce(inbox_blocked_at, now())
    when 'unblock' then null else inbox_blocked_at end,
    inbox_removed_at = case when p_action = 'remove' then now() else inbox_removed_at end,
    updated_at = now(), updated_by = auth.uid()
  where id = p_thread_id and org_id = v_org;
end;
$$;

create or replace function public.kalam_list_blocked_bot_direct_threads(p_offset integer default 0)
returns table (id uuid, channel_type text, display_name text, username text)
language sql stable security definer set search_path = public
as $$
  with access as (select public.kalam_bot_direct_inbox_permissions() as permission)
  select t.id, t.channel_type, t.display_name, t.username
  from public.counterparty_bot_direct_threads t cross join access a
  where t.org_id = public.current_org_id() and t.inbox_blocked_at is not null
    and a.permission #> '{fields,block_bot_direct}' = 'true'::jsonb
    and a.permission -> 'edit' is distinct from 'false'::jsonb
    and public.kalam_bot_direct_inbox_acl(t, a.permission)
  order by t.inbox_blocked_at desc, t.id
  limit 26 offset greatest(0, coalesce(p_offset, 0));
$$;

-- Existing identity and delivery updates may update the thread, but these two
-- columns belong to the moderation RPC. Inherit the invoker identity here.
create or replace function public.kalam_protect_bot_direct_inbox_state()
returns trigger language plpgsql set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.inbox_blocked_at is not null or new.inbox_removed_at is not null or new.inbox_last_received_at is not null then
        raise exception 'Use the bot inbox action' using errcode = '42501';
      end if;
    elsif new.inbox_blocked_at is distinct from old.inbox_blocked_at
       or new.inbox_removed_at is distinct from old.inbox_removed_at
       or new.inbox_last_received_at is distinct from old.inbox_last_received_at then
      raise exception 'Use the bot inbox action' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_bot_direct_inbox_state on public.counterparty_bot_direct_threads;
create trigger protect_bot_direct_inbox_state before insert or update on public.counterparty_bot_direct_threads
for each row execute function public.kalam_protect_bot_direct_inbox_state();

-- Reopen only when a new inbound message is actually inserted.
create or replace function public.kalam_note_bot_direct_message_receipt()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  update public.counterparty_bot_direct_threads t
  set inbox_last_received_at = new.created_at
  where t.id = new.direct_thread_id and t.org_id = new.org_id
    and t.inbox_removed_at is not null
    and new.created_at > t.inbox_removed_at
    and (t.inbox_last_received_at is null or new.created_at > t.inbox_last_received_at);
  return new;
end;
$$;
drop trigger if exists note_bot_direct_message_receipt on public.counterparty_bot_direct_messages;
create trigger note_bot_direct_message_receipt after insert on public.counterparty_bot_direct_messages
for each row when (new.direction = 'inbound' and new.message_type is distinct from 'deleted')
execute function public.kalam_note_bot_direct_message_receipt();

-- Removing a conversation preserves bindings and message history.
drop policy if exists p_counterparty_bot_direct_threads_tenant_delete on public.counterparty_bot_direct_threads;
revoke delete on public.counterparty_bot_direct_threads from authenticated;

revoke all on function public.kalam_bot_direct_inbox_permissions() from public, anon, authenticated;
revoke all on function public.kalam_bot_direct_inbox_acl(public.counterparty_bot_direct_threads, jsonb) from public, anon, authenticated;
revoke all on function public.kalam_protect_bot_direct_inbox_state() from public, anon, authenticated;
revoke all on function public.kalam_note_bot_direct_message_receipt() from public, anon, authenticated;
revoke all on function public.kalam_can_access_bot_direct_thread(uuid, uuid) from public, anon;
grant execute on function public.kalam_can_access_bot_direct_thread(uuid, uuid) to authenticated;
revoke all on function public.kalam_set_bot_direct_inbox_state(uuid, text) from public, anon;
revoke all on function public.kalam_list_blocked_bot_direct_threads(integer) from public, anon;
grant execute on function public.kalam_set_bot_direct_inbox_state(uuid, text),
  public.kalam_list_blocked_bot_direct_threads(integer) to authenticated;

notify pgrst, 'reload schema';
commit;
