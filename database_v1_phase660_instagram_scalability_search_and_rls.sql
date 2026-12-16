-- Scalable Instagram inbox search, unified conversation ACL fast-path,
-- and org-scoped composite trigram/comment indexes.
-- Note: CREATE INDEX CONCURRENTLY runs outside a transaction block.

do $$
begin
 if not exists (select 1 from pg_extension where extname = 'btree_gin') then
  create extension if not exists btree_gin with schema extensions;
 end if;
 if not exists (select 1 from pg_extension where extname = 'pg_trgm') then
  create extension if not exists pg_trgm with schema public;
 end if;
end $$;

set search_path = public, extensions;

create index concurrently if not exists idx_instagram_messages_org_text_trgm
 on public.instagram_messages using gin (org_id, content_text public.gin_trgm_ops);

create index concurrently if not exists idx_instagram_contacts_org_username_trgm
 on public.instagram_contacts using gin (org_id, username public.gin_trgm_ops);

create index concurrently if not exists idx_instagram_contacts_org_display_name_trgm
 on public.instagram_contacts using gin (org_id, display_name public.gin_trgm_ops);

create index concurrently if not exists idx_instagram_comments_org_media_commented
 on public.instagram_comments (org_id, media_id, commented_at desc, id desc);

create index concurrently if not exists idx_instagram_webhook_events_type_received
 on public.instagram_webhook_events (event_type, received_at);

create index concurrently if not exists idx_instagram_media_cache_expired_cleanup
 on public.instagram_media_cache (updated_at) where status = 'expired';

set search_path = public;

-- Unified fail-closed conversation access evaluation:
-- avoids repeated current_org_id() / profiles / org_roles / instagram_conversations
-- roundtrips per row and short-circuits immediately for standard 'all' scope without
-- custom page rules or view conditions.
create or replace function public.kalam_can_access_instagram_conversation(
 p_conversation_id uuid,
 p_org_id uuid default null
) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
 v_user_id uuid := auth.uid();
 v_current_org uuid := public.current_org_id();
 v_org_id uuid := coalesce(p_org_id, v_current_org);
 v_role_id uuid;
 v_permissions jsonb := '{}'::jsonb;
 v_permission jsonb := '{}'::jsonb;
 v_account_id uuid;
 v_assignee_user_id uuid;
 v_assignee_role_id uuid;
 v_policy_mode text;
 v_policy_rules jsonb;
 v_rule jsonb;
 v_scope text;
 v_scope_allowed boolean := false;
 v_conditions jsonb;
 v_conditions_any jsonb;
 v_conditions_any_match boolean := true;
 v_condition jsonb;
 v_condition_mode text := 'all';
 v_match_count integer := 0;
 v_condition_count integer := 0;
begin
 if v_user_id is null
  or v_org_id is null
  or v_current_org is null
  or v_org_id is distinct from v_current_org
  or p_conversation_id is null then
  return false;
 end if;

 select p.role_id, coalesce(r.permissions, '{}'::jsonb)
   into v_role_id, v_permissions
 from public.profiles p
 left join public.org_roles r on r.id = p.role_id and r.org_id = p.org_id
 where p.id = v_user_id and p.org_id = v_org_id
 limit 1;
 if not found then
  return false;
 end if;

 select c.account_id, c.assignee_user_id, c.assignee_role_id
   into v_account_id, v_assignee_user_id, v_assignee_role_id
 from public.instagram_conversations c
 where c.id = p_conversation_id and c.org_id = v_org_id
 limit 1;
 if not found then
  return false;
 end if;

 if lower(coalesce(v_permissions -> '__saas_admin' ->> 'view', 'false')) = 'true'
  or lower(coalesce(v_permissions -> '__saas_admin' ->> 'edit', 'false')) = 'true' then
  return exists (
   select 1 from public.instagram_accounts a
   where a.id = v_account_id and a.org_id = v_org_id
  );
 end if;

 v_permission := coalesce(v_permissions -> 'instagram_conversations', '{}'::jsonb);
 if lower(coalesce(v_permission ->> 'view', 'false')) <> 'true' then
  return false;
 end if;

 if not exists (
  select 1 from public.instagram_accounts a
  where a.id = v_account_id and a.org_id = v_org_id
 ) then
  return false;
 end if;

 select ap.direct_mode, ap.rules
   into v_policy_mode, v_policy_rules
 from public.instagram_account_access_policies ap
 where ap.account_id = v_account_id and ap.org_id = v_org_id
 limit 1;

 if found and v_policy_mode = 'custom' then
  for v_rule in select value from jsonb_array_elements(coalesce(v_policy_rules, '[]'::jsonb)) loop
   if v_rule ->> 'scope' <> 'direct'
    or not (
     coalesce(v_rule -> 'user_ids', '[]'::jsonb) ? v_user_id::text
     or (v_role_id is not null and coalesce(v_rule -> 'role_ids', '[]'::jsonb) ? v_role_id::text)
    ) then
    continue;
   end if;
   if exists (
    select 1 from jsonb_array_elements(coalesce(v_rule -> 'conditions_all', '[]'::jsonb)) condition
    where public.instagram_page_rule_condition('direct', p_conversation_id, condition) is not true
   ) then
    continue;
   end if;
   if jsonb_typeof(v_rule -> 'conditions_any') = 'array'
    and jsonb_array_length(v_rule -> 'conditions_any') > 0
    and not exists (
     select 1 from jsonb_array_elements(v_rule -> 'conditions_any') condition
     where public.instagram_page_rule_condition('direct', p_conversation_id, condition)
    ) then
    continue;
   end if;
   return true;
  end loop;
  return false;
 end if;

 v_scope := lower(coalesce(nullif(v_permission ->> 'record_scope', ''), 'all'));
 v_conditions := coalesce(
  v_permission -> 'view_conditions' -> 'conditions_all',
  v_permission -> 'view_conditions' -> 'conditions',
  '[]'::jsonb
 );
 v_conditions_any := coalesce(v_permission -> 'view_conditions' -> 'conditions_any', '[]'::jsonb);

 if v_scope = 'all'
  and (jsonb_typeof(v_conditions) <> 'array' or jsonb_array_length(v_conditions) = 0)
  and (jsonb_typeof(v_conditions_any) <> 'array' or jsonb_array_length(v_conditions_any) = 0) then
  return true;
 end if;

 if exists (
  select 1 from public.instagram_conversation_access_grants grant_row
  where grant_row.conversation_id = p_conversation_id
    and grant_row.org_id = v_org_id
    and (
     (grant_row.grantee_type = 'user' and grant_row.grantee_id = v_user_id)
     or (v_role_id is not null and grant_row.grantee_type = 'role' and grant_row.grantee_id = v_role_id)
    )
 ) then
  v_scope_allowed := true;
 else
  if v_scope = 'all' then
   v_scope_allowed := true;
  elsif v_scope = 'own' then
   v_scope_allowed := v_assignee_user_id = v_user_id;
  elsif v_scope = 'team' then
   v_scope_allowed := v_role_id is not null and v_assignee_role_id = v_role_id;
  elsif v_scope = 'subtree' and v_role_id is not null then
   v_scope_allowed := v_assignee_role_id in (
    with recursive role_tree as (
     select id from public.org_roles where id = v_role_id and org_id = v_org_id
     union all
     select child.id from public.org_roles child
     join role_tree parent on child.parent_id = parent.id
     where child.org_id = v_org_id
    )
    select id from role_tree
   );
  end if;
 end if;

 if v_scope_allowed is not true then
  return false;
 end if;

 if jsonb_typeof(v_conditions_any) = 'array' and jsonb_array_length(v_conditions_any) > 0 then
  select coalesce(bool_or(public.kalam_matches_instagram_conversation_condition(p_conversation_id, value)), false)
    into v_conditions_any_match
  from jsonb_array_elements(v_conditions_any);
  if not v_conditions_any_match then
   return false;
  end if;
 end if;

 if jsonb_typeof(v_conditions) <> 'array' or jsonb_array_length(v_conditions) = 0 then
  return true;
 end if;

 v_condition_mode := lower(coalesce(v_permission -> 'view_conditions' ->> 'mode', 'all'));
 for v_condition in select value from jsonb_array_elements(v_conditions) loop
  v_condition_count := v_condition_count + 1;
  if public.kalam_matches_instagram_conversation_condition(p_conversation_id, v_condition) then
   v_match_count := v_match_count + 1;
  end if;
 end loop;

 return case
  when v_condition_mode = 'any' then v_match_count > 0
  else v_match_count = v_condition_count
 end;
end;
$$;
revoke all on function public.kalam_can_access_instagram_conversation(uuid, uuid) from public, anon;
grant execute on function public.kalam_can_access_instagram_conversation(uuid, uuid) to authenticated, service_role;

-- Avoid duplicate page-metadata / current_org_id evaluation per contact row:
-- conversation access already verifies page ownership and active direct access.
drop policy if exists instagram_contacts_org_select on public.instagram_contacts;
create policy instagram_contacts_org_select on public.instagram_contacts
 for select to authenticated
 using (
  org_id = public.current_org_id()
  and exists (
   select 1
   from public.instagram_conversations conversation_row
   where conversation_row.contact_id = instagram_contacts.id
     and conversation_row.org_id = instagram_contacts.org_id
     and public.kalam_can_access_instagram_conversation(conversation_row.id, conversation_row.org_id)
  )
 );

-- Fail-closed GIN-indexed text candidate resolver for contacts and messages only.
-- Every returned conversation ID is verified through kalam_can_access_instagram_conversation
-- before returning, preventing unauthorized row exposure or blind existence probing.
-- Linked CRM record search (customers/marketing_leads) stays in the invoker query below.
create or replace function public.instagram_search_conversation_candidates(
 p_query text default '',
 p_account uuid default null
) returns table(id uuid, search_rank integer)
language plpgsql stable security definer set search_path = public as $$
declare
 v_org uuid := public.current_org_id();
 v_query text := left(lower(btrim(coalesce(p_query, ''))), 150);
 v_pattern text;
begin
 if v_org is null or auth.uid() is null or v_query = '' then
  return;
 end if;
 v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
 return query
 with contact_hits as materialized (
  select t.id as contact_id,
         case when t.username ilike v_pattern then 1 else 2 end as rank
  from public.instagram_contacts t
  where t.org_id = v_org
    and (p_account is null or t.account_id = p_account)
    and (t.username ilike v_pattern or t.display_name ilike v_pattern)
 ),
 message_hits as materialized (
  select distinct m.conversation_id
  from public.instagram_messages m
  where m.org_id = v_org
    and m.content_text ilike v_pattern
 ),
 raw_hits as (
  select c.id, ch.rank
  from contact_hits ch
  join public.instagram_conversations c
    on c.org_id = v_org and c.contact_id = ch.contact_id
  where p_account is null or c.account_id = p_account
  union all
  select mh.conversation_id as id, 4 as rank
  from message_hits mh
  join public.instagram_conversations c
    on c.org_id = v_org and c.id = mh.conversation_id
  where p_account is null or c.account_id = p_account
 ),
 dedup as materialized (
  select rh.id, min(rh.rank) as search_rank
  from raw_hits rh
  group by rh.id
 )
 select d.id, d.search_rank
 from dedup d
 where public.kalam_can_access_instagram_conversation(d.id, v_org);
end;
$$;
revoke all on function public.instagram_search_conversation_candidates(text, uuid) from public, anon;
grant execute on function public.instagram_search_conversation_candidates(text, uuid) to authenticated, service_role;

-- Keeps SECURITY INVOKER and all RLS protections (including CRM link RLS).
create or replace function public.instagram_search_conversations(
 p_query text default '',
 p_account uuid default null,
 p_tags text[] default '{}',
 p_offset integer default 0,
 p_limit integer default 50
) returns setof jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
 v_org uuid := public.current_org_id();
 v_query text := left(lower(btrim(coalesce(p_query, ''))), 150);
 v_pattern text;
 v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
 v_offset integer := greatest(0, least(coalesce(p_offset, 0), 10000));
begin
 if v_org is null or auth.uid() is null then
  return;
 end if;
 if v_query = '' then
  return query
  with page as materialized (
   select c.*
   from public.instagram_conversations c
   where c.org_id = v_org
     and (p_account is null or c.account_id = p_account)
     and (coalesce(cardinality(p_tags), 0) = 0 or coalesce(c.tags, '[]'::jsonb) ?| p_tags)
     and exists (select 1 from public.instagram_messages m where m.org_id = v_org and m.conversation_id = c.id)
     and (select t.id from public.instagram_contacts t where t.org_id = v_org and t.id = c.contact_id) is not null
   order by c.last_message_at desc nulls last, c.id
   limit v_limit offset v_offset
  )
  select to_jsonb(c) || jsonb_build_object(
   'contacts', (
    select jsonb_build_object('username', t.username, 'display_name', t.display_name, 'profile_photo_url', t.profile_photo_url)
    from public.instagram_contacts t
    where t.org_id = v_org and t.id = c.contact_id
   ),
   'search_rank', 0
  ) || public.instagram_unread_state(c.id)
  from page c
  order by c.last_message_at desc nulls last, c.id;
  return;
 end if;

 v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
 return query
 with hits as (
  select sc.id, sc.search_rank as rank
  from public.instagram_search_conversation_candidates(v_query, p_account) sc
  union all
  select l.conversation_id as id, 3 as rank
  from public.instagram_conversation_links l
  left join public.customers customer
    on l.target_module_id = 'customers' and customer.id = l.target_record_id and customer.org_id = l.org_id
  left join public.marketing_leads lead
    on l.target_module_id = 'marketing_leads' and lead.id = l.target_record_id and lead.org_id = l.org_id
  where l.org_id = v_org
    and concat_ws(' ', customer.full_name, customer.business_name, lead.name) ilike v_pattern
 ),
 ranked as (
  select id, min(rank) as search_rank
  from hits
  group by id
 ),
 page as materialized (
  select c.*, h.search_rank
  from ranked h
  join public.instagram_conversations c on c.id = h.id
  where c.org_id = v_org
    and (p_account is null or c.account_id = p_account)
    and (coalesce(cardinality(p_tags), 0) = 0 or coalesce(c.tags, '[]'::jsonb) ?| p_tags)
    and exists (select 1 from public.instagram_messages m where m.org_id = v_org and m.conversation_id = c.id)
    and (select t.id from public.instagram_contacts t where t.org_id = v_org and t.id = c.contact_id) is not null
  order by h.search_rank, c.last_message_at desc nulls last, c.id
  limit v_limit offset v_offset
 )
 select (to_jsonb(c) - 'search_rank') || jsonb_build_object(
  'contacts', (
   select jsonb_build_object('username', t.username, 'display_name', t.display_name, 'profile_photo_url', t.profile_photo_url)
   from public.instagram_contacts t
   where t.org_id = v_org and t.id = c.contact_id
  ),
  'search_rank', c.search_rank
 ) || public.instagram_unread_state(c.id)
 from page c
 order by c.search_rank, c.last_message_at desc nulls last, c.id;
end;
$$;
revoke all on function public.instagram_search_conversations(text, uuid, text[], integer, integer) from public, anon;
grant execute on function public.instagram_search_conversations(text, uuid, text[], integer, integer) to authenticated, service_role;

-- Avoid calling per-conversation ACL hundreds of times in unread badge summary when the viewer
-- holds unrestricted 'all' scope and no page has a custom direct policy.
create or replace function public.instagram_shared_unread_total() returns integer
language plpgsql stable security definer set search_path = public as $$
declare
 v_org uuid := public.current_org_id();
 v_user uuid := auth.uid();
 v_permissions jsonb := '{}'::jsonb;
 v_perm jsonb := '{}'::jsonb;
 v_scope text;
 v_conditions jsonb;
 v_conditions_any jsonb;
 v_unrestricted boolean := false;
 v_total integer := 0;
begin
 if v_org is null or v_user is null then
  return 0;
 end if;

 select coalesce(r.permissions, '{}'::jsonb)
   into v_permissions
 from public.profiles p
 left join public.org_roles r on r.id = p.role_id and r.org_id = p.org_id
 where p.id = v_user and p.org_id = v_org
 limit 1;
 if not found then
  return 0;
 end if;

 if lower(coalesce(v_permissions -> '__saas_admin' ->> 'view', 'false')) = 'true'
  or lower(coalesce(v_permissions -> '__saas_admin' ->> 'edit', 'false')) = 'true' then
  v_unrestricted := true;
 else
  v_perm := coalesce(v_permissions -> 'instagram_conversations', '{}'::jsonb);
  if lower(coalesce(v_perm ->> 'view', 'false')) <> 'true' then
   return 0;
  end if;
  v_scope := lower(coalesce(nullif(v_perm ->> 'record_scope', ''), 'all'));
  v_conditions := coalesce(
   v_perm -> 'view_conditions' -> 'conditions_all',
   v_perm -> 'view_conditions' -> 'conditions',
   '[]'::jsonb
  );
  v_conditions_any := coalesce(v_perm -> 'view_conditions' -> 'conditions_any', '[]'::jsonb);
  if v_scope = 'all'
   and (jsonb_typeof(v_conditions) <> 'array' or jsonb_array_length(v_conditions) = 0)
   and (jsonb_typeof(v_conditions_any) <> 'array' or jsonb_array_length(v_conditions_any) = 0)
   and not exists (
    select 1 from public.instagram_account_access_policies ap
    where ap.org_id = v_org and ap.direct_mode = 'custom'
   ) then
   v_unrestricted := true;
  end if;
 end if;

 if v_unrestricted then
  select least(
   coalesce(sum(greatest(c.inbound_count - coalesce(r.read_through_count, 0), case when r.manual_unread then 1 else 0 end)), 0),
   2147483647
  )::integer
    into v_total
  from public.instagram_conversations c
  left join public.communication_read_cursors r
    on r.org_id = c.org_id
   and r.channel = 'instagram'
   and r.is_shared
   and r.conversation_key = 'instagram:' || c.id::text
  where c.org_id = v_org
    and (c.inbound_count > coalesce(r.read_through_count, 0) or r.manual_unread);
  return coalesce(v_total, 0);
 end if;

 with candidates as materialized (
  select c.id,
         greatest(c.inbound_count - coalesce(r.read_through_count, 0), case when r.manual_unread then 1 else 0 end) as unread
  from public.instagram_conversations c
  left join public.communication_read_cursors r
    on r.org_id = c.org_id
   and r.channel = 'instagram'
   and r.is_shared
   and r.conversation_key = 'instagram:' || c.id::text
  where c.org_id = v_org
    and (c.inbound_count > coalesce(r.read_through_count, 0) or r.manual_unread)
 )
 select least(coalesce(sum(unread), 0), 2147483647)::integer
   into v_total
 from candidates
 where public.kalam_can_access_instagram_conversation(id, v_org);

 return coalesce(v_total, 0);
end;
$$;
revoke all on function public.instagram_shared_unread_total() from public, anon;
grant execute on function public.instagram_shared_unread_total() to authenticated;

notify pgrst, 'reload schema';

