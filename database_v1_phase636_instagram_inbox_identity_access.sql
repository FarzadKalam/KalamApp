-- Extend the existing Instagram connection, messaging and permissions model.
begin;
alter table public.instagram_outbound_jobs drop constraint if exists instagram_outbound_jobs_status_check;
alter table public.instagram_outbound_jobs add constraint instagram_outbound_jobs_status_check check(status in ('queued','processing','succeeded','failed','canceled','waiting_follow'));
create index if not exists instagram_follow_waiting_account on public.instagram_outbound_jobs(org_id,account_id) where status='waiting_follow';


alter table public.instagram_contacts add column if not exists follow_check_message_id text;
alter table public.suppliers add column if not exists instagram_id text;
alter table public.employees add column if not exists instagram_id text;
alter table public.instagram_product_showcases add column if not exists account_ids uuid[];
update public.instagram_product_showcases set account_ids=case when account_id is null then '{}'::uuid[] else array[account_id] end where account_ids is null;
alter table public.instagram_product_showcases alter column account_ids set default '{}';
alter table public.instagram_product_showcases alter column account_ids set not null;
create index if not exists instagram_showcase_account_ids on public.instagram_product_showcases using gin(account_ids);
alter table public.instagram_interaction_events add column if not exists follow_status text;
alter table public.instagram_interaction_events add column if not exists instagram_contact_name text;
alter table public.instagram_interaction_events add column if not exists instagram_contact_username text;
alter table public.instagram_interaction_events add column if not exists instagram_contact_handle text;

create or replace function public.instagram_reserve_connection(p_org_id uuid,p_user_id uuid,p_central_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare capacity jsonb; result public.instagram_connection_sessions;
begin
 perform pg_advisory_xact_lock(hashtextextended('instagram-org:'||p_org_id::text,0));
 capacity:=public.instagram_connection_capacity(p_org_id);
 if not (capacity->>'enabled')::boolean or (capacity->>'readonly')::boolean then raise exception 'ابتدا دسترسی اینستاگرام سازمان را فعال یا تمدید کنید.'; end if;
 perform 1 from public.instagram_providers where id=p_central_id and is_central and is_active;
 if not found then raise exception 'سرویس مرکزی آماده نیست.'; end if;
 select * into result from public.instagram_connection_sessions where org_id=p_org_id and created_by=p_user_id
   and central_provider_id=p_central_id and status in ('reserved','ready') and expires_at>now() order by created_at limit 1;
 if found then return to_jsonb(result); end if;
 if not (capacity->>'unlimited')::boolean and (capacity->>'available')::integer<1 then raise exception 'ظرفیت اتصال تکمیل است؛ پیج اضافه تهیه کنید.'; end if;
 insert into public.instagram_connection_sessions(org_id,created_by,central_provider_id) values(p_org_id,p_user_id,p_central_id) returning * into result;
 return to_jsonb(result);
end; $$;
revoke all on function public.instagram_reserve_connection(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_reserve_connection(uuid,uuid,uuid) to service_role;

-- Reuse paid free capacity even when a separate purchase has an uncertain result.
-- The monetary-operation record is deliberately preserved.
create or replace function public.instagram_claim_paid_capacity(p_provider uuid,p_session uuid,p_limit integer,p_used integer) returns boolean
language plpgsql security definer set search_path=public as $$
declare s public.instagram_connection_sessions; mapped integer; pending integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('instagram-capacity:'||p_provider::text,0));
 perform 1 from public.instagram_providers where id=p_provider and is_central and is_active for update;
 if not found then return false; end if;
 select * into s from public.instagram_connection_sessions where id=p_session and central_provider_id=p_provider for update;
 if s.id is null or s.expires_at<=now() or s.status not in ('reserved','ready') then return false; end if;
 if s.status='ready' then return true; end if;
 select count(distinct provider_account_id) into mapped from public.instagram_accounts where central_provider_id=p_provider and is_active;
 select count(*) into pending from public.instagram_connection_sessions where central_provider_id=p_provider
   and id<>p_session and status='ready' and expires_at>now();
 if coalesce(p_limit,0)<greatest(coalesce(p_used,0),mapped)+pending+1 then return false; end if;
 update public.instagram_connection_sessions set status='ready' where id=p_session;
 return true;
end; $$;
revoke all on function public.instagram_claim_paid_capacity(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.instagram_claim_paid_capacity(uuid,uuid,integer,integer) to service_role;

create or replace function public.instagram_validate_showcase_accounts() returns trigger
language plpgsql set search_path=public as $$
begin
 if exists(select 1 from unnest(new.account_ids) a(id) where not exists(select 1 from public.instagram_accounts i where i.id=a.id and i.org_id=new.org_id)) then
   raise exception 'پیج انتخاب‌شده متعلق به این سازمان نیست.';
 end if;
 return new;
end; $$;
drop trigger if exists instagram_validate_showcase_accounts on public.instagram_product_showcases;
create trigger instagram_validate_showcase_accounts before insert or update of account_ids,org_id on public.instagram_product_showcases
for each row execute function public.instagram_validate_showcase_accounts();

-- Fill public contact identity from the verified profile, never from its private scoped ID.
create or replace function public.instagram_enrich_interaction_identity() returns trigger
language plpgsql security definer set search_path=public as $$
declare c public.instagram_contacts; a public.instagram_comments;
begin
 if new.conversation_id is not null then
  select contact.* into c from public.instagram_conversations conv join public.instagram_contacts contact on contact.id=conv.contact_id and contact.org_id=conv.org_id
   where conv.id=new.conversation_id and conv.org_id=new.org_id;
  new.instagram_contact_name:=c.display_name;
  new.instagram_contact_username:=c.username;
  new.follow_status:=case when c.follow_status_checked_at>now()-interval '6 hours' then c.follow_status else 'unknown' end;
 elsif new.comment_id is not null then
  select * into a from public.instagram_comments where id=new.comment_id and org_id=new.org_id;
  new.instagram_contact_name:=a.author_name;
  new.instagram_contact_username:=a.author_username;
 end if;
 new.instagram_contact_handle:=case when nullif(new.instagram_contact_username,'') is not null then '@'||ltrim(new.instagram_contact_username,'@') end;
 return new;
end; $$;
revoke all on function public.instagram_enrich_interaction_identity() from public,anon,authenticated;
drop trigger if exists instagram_enrich_interaction_identity on public.instagram_interaction_events;
create trigger instagram_enrich_interaction_identity before insert on public.instagram_interaction_events
for each row execute function public.instagram_enrich_interaction_identity();

-- Repair story metadata only; never insert another interaction or replay a reply.
create temporary table instagram_636_repair_triggers on commit drop as
 select c.oid::regclass as table_name,t.tgname,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and t.tgenabled<>'D' and not t.tgisinternal
 and ((c.relname in ('instagram_messages','instagram_interaction_events','customers','suppliers','employees') and t.tgname='workflow_event_queue_row')
 or (c.relname='instagram_messages' and t.tgname='instagram_message_bridge_projection'));
do $$ declare item record; begin
 for item in select * from instagram_636_repair_triggers loop
  execute format('alter table %s disable trigger %I',item.table_name,item.tgname);
 end loop;
end; $$;

update public.instagram_messages m set shared_media_type='story',
 shared_permalink='https://www.instagram.com/stories/'||a.username||'/'||(m.provider_payload#>>'{message,reply_to,story,id}')||'/',
 attachment_thumbnail_url=coalesce(m.attachment_thumbnail_url,m.provider_payload#>>'{message,reply_to,story,url}')
from public.instagram_conversations c join public.instagram_accounts a on a.id=c.account_id and a.org_id=c.org_id
where m.org_id=c.org_id and m.conversation_id=c.id and m.direction='inbound' and m.shared_media_type is null
 and (m.provider_payload#>>'{message,reply_to,story,id}') ~ '^[0-9]+$';
update public.instagram_interaction_events e set media_type='story',media_permalink=m.shared_permalink,
 media_thumbnail_url=m.attachment_thumbnail_url,media_expires_at=coalesce(e.media_expires_at,e.occurred_at+interval '24 hours')
from public.instagram_messages m where e.org_id=m.org_id and e.conversation_id=m.conversation_id
 and e.source_message_id=m.provider_message_id and e.event_type='direct_received' and e.media_type is null and m.shared_media_type='story';

-- Only replace known technical values or empty fields, preserving manual public usernames.
do $$ declare target text; begin
 foreach target in array array['customers','suppliers','employees'] loop
  execute format('update public.%I r set instagram_id=c.username from public.instagram_conversation_links l join public.instagram_conversations v on v.id=l.conversation_id and v.org_id=l.org_id join public.instagram_contacts c on c.id=v.contact_id and c.org_id=v.org_id where l.target_module_id=%L and r.id=l.target_record_id and r.org_id=l.org_id and nullif(c.username,'''') is not null and (nullif(r.instagram_id,'''') is null or r.instagram_id=c.instagram_scoped_id)',target,target);
  execute format('update public.%I r set instagram_id=null from public.instagram_conversation_links l join public.instagram_conversations v on v.id=l.conversation_id and v.org_id=l.org_id join public.instagram_contacts c on c.id=v.contact_id and c.org_id=v.org_id where l.target_module_id=%L and r.id=l.target_record_id and r.org_id=l.org_id and r.instagram_id=c.instagram_scoped_id and nullif(c.username,'''') is null',target,target);
 end loop;
end; $$;

do $$ declare item record; begin
 for item in select * from instagram_636_repair_triggers loop
  execute format('alter table %s enable %strigger %I',item.table_name,
   case when item.tgenabled='A' then 'always ' when item.tgenabled='R' then 'replica ' else '' end,item.tgname);
 end loop;
end; $$;

update public.org_roles set permissions=coalesce(permissions,'{}')||jsonb_build_object('instagram_comments',
 jsonb_build_object('view',coalesce(permissions->'instagram_conversations'->'view','false'::jsonb),
 'edit',coalesce(permissions->'instagram_conversations'->'edit','false'::jsonb),
 'record_scope','all','fields',coalesce(permissions->'instagram_conversations'->'fields','{}'::jsonb)))
where not (coalesce(permissions,'{}') ? 'instagram_comments');

create or replace function public.instagram_linked_assignee_matches(p_conversation uuid,p_field text) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare target record; data jsonb; uid uuid:=auth.uid(); rid uuid; org uuid:=public.current_org_id();
begin
 if uid is null or org is null or p_field not in ('linked_assignee_is_me','linked_assignee_is_my_role') then return false; end if;
 select role_id into rid from public.profiles where id=uid and org_id=org;
 if not found then return false; end if;
 for target in select l.target_module_id,l.target_record_id from public.instagram_conversation_links l
  join public.instagram_conversations c on c.id=l.conversation_id and c.org_id=l.org_id
  where l.conversation_id=p_conversation and l.org_id=org loop
   if target.target_module_id not in ('customers','suppliers','employees') then continue; end if;
   execute format('select to_jsonb(r) from public.%I r where id=$1 and org_id=$2',target.target_module_id)
     into data using target.target_record_id,org;
   if p_field='linked_assignee_is_me' and coalesce(data->>'assignee_type','user')<>'role'
    and coalesce(data->>'assignee_id',data->>'assignee_user_id','')=uid::text then return true; end if;
   if p_field='linked_assignee_is_my_role' and rid is not null
    and (data->>'assignee_role_id'=rid::text or (data->>'assignee_type'='role' and data->>'assignee_id'=rid::text)) then return true; end if;
 end loop;
 return false;
end; $$;
revoke all on function public.instagram_linked_assignee_matches(uuid,text) from public,anon;
grant execute on function public.instagram_linked_assignee_matches(uuid,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.kalam_matches_instagram_conversation_condition(p_conversation_id uuid, p_condition jsonb) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

declare

  v_conversation record;

  v_field text := lower(coalesce(p_condition ->> 'field', p_condition ->> 'field_key', ''));

  v_operator text := lower(coalesce(p_condition ->> 'operator', 'eq'));

  v_expected jsonb := coalesce(p_condition -> 'value', 'null'::jsonb);

  v_expected_text text := trim(both '"' from coalesce(p_condition -> 'value', '""'::jsonb)::text);

  v_actual text := '';

begin

  select * into v_conversation from public.instagram_conversations where id = p_conversation_id limit 1;

  if not found or v_conversation.org_id is distinct from public.current_org_id() then return false; end if;

  if v_field in ('linked_assignee_is_me','linked_assignee_is_my_role') then
    return public.record_scope_condition_matches(
      jsonb_build_object(v_field,public.instagram_linked_assignee_matches(p_conversation_id,v_field)),
      p_condition);
  end if;

  if v_field in ('tag', 'tags') then
    v_conversation.tags := coalesce(v_conversation.tags,'[]') || coalesce((
      select jsonb_agg(t.title) from public.tags t where t.org_id=v_conversation.org_id and coalesce(v_conversation.tags,'[]') ? t.id::text),'[]');


    if v_operator in ('contains', 'has', 'equals', 'eq', 'in') then

      return case when jsonb_typeof(v_expected) = 'array'

        then coalesce(v_conversation.tags, '[]'::jsonb) ?| array(select jsonb_array_elements_text(v_expected))

        else coalesce(v_conversation.tags, '[]'::jsonb) ? v_expected_text end;

    end if;

    if v_operator in ('not_contains', 'not_has', 'not_equals', 'neq', 'not_in') then

      return case when jsonb_typeof(v_expected) = 'array'

        then not (coalesce(v_conversation.tags, '[]'::jsonb) ?| array(select jsonb_array_elements_text(v_expected)))

        else not (coalesce(v_conversation.tags, '[]'::jsonb) ? v_expected_text) end;

    end if;

    return false;

  end if;

  v_actual := case v_field

    when 'account_id' then v_conversation.account_id::text

    when 'status' then coalesce(v_conversation.status, '')

    when 'priority' then coalesce(v_conversation.priority, '')

    when 'assignee_user_id' then coalesce(v_conversation.assignee_user_id::text, '')

    when 'assignee_role_id' then coalesce(v_conversation.assignee_role_id::text, '')

    else '' end;

  if v_operator in ('eq', 'equals') then return v_actual = v_expected_text; end if;

  if v_operator in ('neq', 'not_equals') then return v_actual <> v_expected_text; end if;

  if v_operator = 'contains' then return position(v_expected_text in v_actual) > 0; end if;

  if v_operator = 'not_contains' then return position(v_expected_text in v_actual) = 0; end if;

  if v_operator in ('in', 'one_of') and jsonb_typeof(v_expected) = 'array' then return v_actual = any(array(select jsonb_array_elements_text(v_expected))); end if;

  if v_operator in ('not_in', 'not_one_of') and jsonb_typeof(v_expected) = 'array' then return not (v_actual = any(array(select jsonb_array_elements_text(v_expected)))); end if;

  if v_operator = 'is_null' then return v_actual = ''; end if;

  if v_operator = 'not_null' then return v_actual <> ''; end if;

  return false;

end;

$$;
CREATE OR REPLACE FUNCTION public.kalam_can_access_instagram_conversation(p_conversation_id uuid, p_org_id uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

declare

  v_user_id uuid := auth.uid();

  v_org_id uuid := coalesce(p_org_id, public.current_org_id());

  v_role_id uuid;

  v_permissions jsonb := '{}'::jsonb;

  v_permission jsonb := '{}'::jsonb;

  v_scope text := 'all';

  v_conversation record;

  v_scope_allowed boolean := false;

  v_conditions jsonb := '[]'::jsonb;

  v_conditions_any jsonb := '[]'::jsonb;

  v_conditions_any_match boolean := true;

  v_condition jsonb;

  v_condition_mode text := 'all';

  v_condition_match boolean;

  v_match_count integer := 0;

  v_condition_count integer := 0;

  v_field text;

  v_operator text;

  v_expected jsonb;

  v_actual text;

begin

  if v_user_id is null or v_org_id is null or v_org_id is distinct from public.current_org_id() or p_conversation_id is null then return false; end if;

  select p.role_id, coalesce(r.permissions, '{}'::jsonb)

    into v_role_id, v_permissions

  from public.profiles p left join public.org_roles r on r.id = p.role_id and r.org_id = p.org_id

  where p.id = v_user_id and p.org_id = v_org_id limit 1;

  if not found then return false; end if;

  v_permission := coalesce(v_permissions -> 'instagram_conversations', '{}'::jsonb);

  select * into v_conversation from public.instagram_conversations

   where id = p_conversation_id and org_id = v_org_id limit 1;

  if not found then return false; end if;

  if lower(coalesce(v_permissions -> '__saas_admin' ->> 'view', 'false')) = 'true'

    or lower(coalesce(v_permissions -> '__saas_admin' ->> 'edit', 'false')) = 'true' then return true; end if;

  if lower(coalesce(v_permission ->> 'view', 'false')) <> 'true' then return false; end if;



  if exists (

    select 1 from public.instagram_conversation_access_grants grant_row

    where grant_row.conversation_id = p_conversation_id and grant_row.org_id = v_org_id

      and ((grant_row.grantee_type = 'user' and grant_row.grantee_id = v_user_id)

        or (grant_row.grantee_type = 'role' and grant_row.grantee_id = v_role_id))

  ) then

    v_scope_allowed := true;

  else

    v_scope := lower(coalesce(nullif(v_permission ->> 'record_scope', ''), 'all'));

    if v_scope = 'all' then v_scope_allowed := true; end if;

    if v_scope = 'own' then v_scope_allowed := v_conversation.assignee_user_id = v_user_id; end if;

    if v_scope = 'team' then v_scope_allowed := v_conversation.assignee_role_id = v_role_id; end if;

    if v_scope = 'subtree' then

      v_scope_allowed := v_conversation.assignee_role_id in (

      with recursive role_tree as (

        select id from public.org_roles where id = v_role_id and org_id = v_org_id

        union all

        select child.id from public.org_roles child join role_tree parent on child.parent_id = parent.id where child.org_id = v_org_id

      ) select id from role_tree

      );

    end if;

  end if;

  if v_scope_allowed is not true then return false; end if;



  -- شرط‌های نقش علاوه بر محدودهٔ رکورد اعمال می‌شوند و برچسب‌ها را نیز پشتیبانی می‌کنند.

  v_conditions := coalesce(v_permission -> 'view_conditions' -> 'conditions_all', v_permission -> 'view_conditions' -> 'conditions', '[]'::jsonb);

  v_conditions_any := coalesce(v_permission -> 'view_conditions' -> 'conditions_any', '[]'::jsonb);

  if jsonb_typeof(v_conditions_any) = 'array' and jsonb_array_length(v_conditions_any) > 0 then

    select coalesce(bool_or(public.kalam_matches_instagram_conversation_condition(p_conversation_id, value)), false)

      into v_conditions_any_match from jsonb_array_elements(v_conditions_any);

    if not v_conditions_any_match then return false; end if;

  end if;

  if jsonb_typeof(v_conditions) <> 'array' or jsonb_array_length(v_conditions) = 0 then return true; end if;

  v_condition_mode := lower(coalesce(v_permission -> 'view_conditions' ->> 'mode', 'all'));

  for v_condition in select value from jsonb_array_elements(v_conditions) loop

    v_condition_count := v_condition_count + 1;

    v_condition_match := public.kalam_matches_instagram_conversation_condition(p_conversation_id,v_condition);

    if v_condition_match then v_match_count := v_match_count + 1; end if;

  end loop;

  return case when v_condition_mode = 'any' then v_match_count > 0 else v_match_count = v_condition_count end;

end;

$$;

create or replace function public.kalam_can_view_instagram_org(p_org_id uuid) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare permissions jsonb;
begin
 if auth.uid() is null or p_org_id is distinct from public.current_org_id() then return false; end if;
 select r.permissions into permissions from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id where p.id=auth.uid() and p.org_id=p_org_id;
 if not found then return false; end if;
 return coalesce((permissions->'__saas_admin'->>'view')::boolean,false)
   or coalesce((permissions->'__saas_admin'->>'edit')::boolean,false)
   or coalesce((permissions->'instagram_conversations'->>'view')::boolean,false)
   or coalesce((permissions->'instagram_comments'->>'view')::boolean,false);
end; $$;

create or replace function public.kalam_can_access_instagram_comment(p_comment_id uuid,p_org_id uuid) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare permissions jsonb; role_id uuid; permission jsonb; row_data jsonb; condition jsonb; conditions jsonb; scope text; cid uuid;
begin
 if auth.uid() is null or p_org_id is null or p_org_id is distinct from public.current_org_id() then return false; end if;
 select r.permissions,p.role_id into permissions,role_id from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id where p.id=auth.uid() and p.org_id=p_org_id;
 if not found then return false; end if;
 select to_jsonb(c) into row_data from public.instagram_comments c where c.id=p_comment_id and c.org_id=p_org_id;
 if not found then return false; end if;
 if coalesce((permissions->'__saas_admin'->>'view')::boolean,false) or coalesce((permissions->'__saas_admin'->>'edit')::boolean,false) then return true; end if;
 permission:=coalesce(permissions->'instagram_comments','{}');
 if coalesce((permission->>'view')::boolean,false) is not true then return false; end if;
 -- Existing central assignee scope engine also handles role subtrees.
 if public.kalam_can_view_module_record_by_assignee('instagram_comments',p_org_id,null,
   nullif(row_data->>'assignee_user_id','')::uuid,nullif(row_data->>'assignee_role_id','')::uuid) is not true then return false; end if;
 select v.id into cid from public.instagram_contacts c join public.instagram_conversations v on v.contact_id=c.id and v.org_id=c.org_id
  where c.org_id=p_org_id and c.account_id=(row_data->>'account_id')::uuid and c.instagram_scoped_id=row_data->>'author_scoped_id' limit 1;
 row_data:=row_data||jsonb_build_object('tags',coalesce(row_data->'tags','[]')||coalesce((select jsonb_agg(t.title) from public.tags t where t.org_id=p_org_id and coalesce(row_data->'tags','[]') ? t.id::text),'[]'));
 row_data:=row_data||jsonb_build_object('linked_assignee_is_me',coalesce(public.instagram_linked_assignee_matches(cid,'linked_assignee_is_me'),false),
  'linked_assignee_is_my_role',coalesce(public.instagram_linked_assignee_matches(cid,'linked_assignee_is_my_role'),false));
 conditions:=coalesce(permission->'view_conditions'->'conditions_all',permission->'view_conditions'->'conditions','[]');
 for condition in select value from jsonb_array_elements(conditions) loop
   if condition->>'field'='tags' then
    if public.record_scope_condition_matches(jsonb_build_object('tags',row_data->'tags'),condition) is not true then return false; end if;
   elsif public.record_scope_condition_matches(row_data,condition) is not true then return false; end if;
 end loop;
 conditions:=coalesce(permission->'view_conditions'->'conditions_any','[]');
 if jsonb_array_length(conditions)>0 and not exists(select 1 from jsonb_array_elements(conditions) c where public.record_scope_condition_matches(row_data,c)) then return false; end if;
 return true;
end; $$;
revoke all on function public.kalam_can_access_instagram_comment(uuid,uuid) from public,anon;
grant execute on function public.kalam_can_access_instagram_comment(uuid,uuid) to authenticated,service_role;
drop policy if exists instagram_comments_org_select on public.instagram_comments;
create policy instagram_comments_org_select on public.instagram_comments for select to authenticated
using(org_id=public.current_org_id() and public.kalam_can_access_instagram_comment(id,org_id));

CREATE OR REPLACE FUNCTION public.record_scope_condition_matches(p_record jsonb, p_condition jsonb)
returns boolean language plpgsql stable security invoker
set search_path = public
as $$
declare
  v_field text := p_condition->>'field';
  v_operator text := p_condition->>'operator';
  v_expected jsonb := p_condition->'value';
  v_actual jsonb := p_record->v_field;
  v_left text := btrim(coalesce(v_actual#>>'{}', ''));
  v_right text := btrim(coalesce(v_expected#>>'{}', ''));
  v_left_numeric numeric;
  v_right_numeric numeric;
  v_actual_day date;
  v_expected_day date;
  v_today date := (now() at time zone 'Asia/Tehran')::date;
  v_found boolean;
  v_related_parts text[];
  v_related_id text;
  v_related_module text;
  v_related_value jsonb;
  v_org_id uuid;
begin
  if v_field is null or v_field = '' or jsonb_typeof(p_record) is distinct from 'object' then return false; end if;
  if v_field = 'reservation_id' and p_record ? 'invoiceItems' then
    v_org_id := nullif(p_record->>'org_id', '')::uuid;
    if v_org_id is null or not public.org_has_plan_module(v_org_id, 'reservations', false) then return false; end if;
  end if;
  if starts_with(v_field, '__workflow_related__') then
    v_related_parts := string_to_array(substr(v_field, length('__workflow_related__') + 1), '::');
    if cardinality(v_related_parts) <> 3 or not (
      (v_related_parts[1] = 'product_id' and v_related_parts[2] in ('products', 'billboards'))
      or (v_related_parts[1] = 'reservation_id' and v_related_parts[2] = 'reservations')
    ) then return false; end if;
    v_org_id := coalesce(nullif(p_record->>'__condition_org_id', ''), nullif(p_record->>'org_id', ''))::uuid;
    if v_org_id is null or (auth.role() = 'authenticated' and v_org_id is distinct from public.current_org_id()) then return false; end if;
    v_related_value := p_record->v_related_parts[1];
    v_related_module := coalesce(v_related_value->>'moduleId', v_related_value->>'module', v_related_value->>'targetModule',
      case when v_related_parts[1] = 'product_id' then p_record->>'commission_product_module' end);
    if coalesce(v_related_module, '') <> '' and v_related_module <> v_related_parts[2] then return false; end if;
    v_related_id := case when jsonb_typeof(v_related_value) = 'object'
      then coalesce(v_related_value->>'id', v_related_value->>'value', v_related_value->>'record_id')
      else v_related_value#>>'{}' end;
    if coalesce(v_related_id, '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
    if current_user = 'authenticated'
      and not public.current_user_can_module_field(v_related_parts[2], 'view', v_related_parts[3]) then return false; end if;
    if v_related_parts[2] = 'products' then
      select to_jsonb(p)->v_related_parts[3] into v_actual from public.products p where p.id = v_related_id::uuid and p.org_id = v_org_id;
    elsif v_related_parts[2] = 'billboards' and public.org_has_plan_module(v_org_id, 'billboards', false) then
      select to_jsonb(b)->v_related_parts[3] into v_actual from public.billboards b where b.id = v_related_id::uuid and b.org_id = v_org_id;
    elsif v_related_parts[2] = 'reservations' and public.org_has_plan_module(v_org_id, 'reservations', false) then
      select to_jsonb(r)->v_related_parts[3] into v_actual from public.reservations r where r.id = v_related_id::uuid and r.org_id = v_org_id;
    else
      return false;
    end if;
    if v_actual is null then return false; end if;
    v_left := btrim(coalesce(v_actual#>>'{}', ''));
  end if;
  if v_operator in ('table_any', 'table_all') then
    if jsonb_typeof(v_expected) is distinct from 'array' or jsonb_typeof(v_actual) is distinct from 'array' then
      return false;
    end if;
    if jsonb_array_length(v_expected) = 0 or exists (
      select 1 from jsonb_array_elements(v_expected) cond
      where cond->>'operator' in ('table_any', 'table_all')
    ) then return false; end if;
    with rows as (
      select row_item from jsonb_array_elements(v_actual) row_item
      where jsonb_typeof(row_item) = 'object' and coalesce(row_item->>'deleted_at', '') = ''
        and not (row_item @> '{"is_deleted":true}' or row_item @> '{"deleted":true}'
          or row_item @> '{"_deleted":true}' or row_item @> '{"__deleted":true}' or row_item @> '{"_destroy":true}')
    ), matching as (
      select not exists (
        select 1 from jsonb_array_elements(v_expected) cond
        where public.record_scope_condition_matches(
          row_item || jsonb_build_object('__condition_org_id', p_record->'org_id'), cond
        ) is not true
      ) as matched from rows
    )
    select case when v_operator = 'table_all' then bool_and(matched) else bool_or(matched) end into v_found from matching;
    return coalesce(v_found, false);
  end if;
  if v_operator in ('is_null', 'not_null') then
    return (v_left in ('', '[]')) = (v_operator = 'is_null');
  end if;
  if v_operator = 'is_true' then return v_left in ('true', '1'); end if;
  if v_operator = 'is_false' then return v_left in ('false', '0'); end if;
  -- Collection fields (tags and multi-selects) use exact membership, never substring matching.
  if jsonb_typeof(v_actual)='array' and v_operator in ('contains','not_contains','in','not_in') then
    if jsonb_typeof(v_expected)='array' then
      v_found:=exists(select 1 from jsonb_array_elements(v_actual) a where v_expected @> jsonb_build_array(a));
    else v_found:=v_actual @> jsonb_build_array(v_expected); end if;
    return coalesce(v_found,false)=(v_operator in ('contains','in'));
  end if;
  if v_operator in ('in', 'not_in') then
    if jsonb_typeof(v_expected) is distinct from 'array' then return false; end if;
    if jsonb_array_length(v_expected) = 0 then return false; end if;
    return exists (select 1 from jsonb_array_elements_text(v_expected) item where btrim(item) = v_left) = (v_operator = 'in');
  end if;
  if v_operator in ('after_date', 'before_date', 'date_between', 'is_today', 'is_yesterday', 'is_tomorrow') then
    if v_left !~ '^\d{4}-\d{2}-\d{2}' then return false; end if;
    v_actual_day := case when length(v_left) = 10 then v_left::date else (v_left::timestamptz at time zone 'Asia/Tehran')::date end;
    if v_operator = 'is_today' then return v_actual_day = v_today; end if;
    if v_operator = 'is_yesterday' then return v_actual_day = v_today - 1; end if;
    if v_operator = 'is_tomorrow' then return v_actual_day = v_today + 1; end if;
    if v_operator = 'date_between' then
      return coalesce(v_actual_day between left(v_expected->>'from', 10)::date and left(v_expected->>'to', 10)::date, false);
    end if;
    v_expected_day := case when length(v_right) = 10 then v_right::date else (v_right::timestamptz at time zone 'Asia/Tehran')::date end;
    return case when v_operator = 'after_date' then v_actual_day > v_expected_day else v_actual_day < v_expected_day end;
  end if;
  if v_expected is null or v_expected = 'null'::jsonb or v_right = '' then return false; end if;
  if v_operator in ('contains', 'not_contains') then return (strpos(lower(v_left), lower(v_right)) > 0) = (v_operator = 'contains'); end if;
  if v_operator = 'starts_with' then return left(lower(v_left), length(v_right)) = lower(v_right); end if;
  if v_operator = 'ends_with' then return right(lower(v_left), length(v_right)) = lower(v_right); end if;
  if v_operator in ('eq', 'neq') then
    if jsonb_typeof(v_actual) = 'number' and jsonb_typeof(v_expected) = 'number' then
      return (v_left::numeric = v_right::numeric) = (v_operator = 'eq');
    end if;
    return (v_left = v_right) = (v_operator = 'eq');
  end if;
  if v_operator in ('gt', 'gte', 'lt', 'lte') then
    if v_left !~ '^-?[0-9]+(\.[0-9]+)?$' or v_right !~ '^-?[0-9]+(\.[0-9]+)?$' then return false; end if;
    v_left_numeric := v_left::numeric;
    v_right_numeric := v_right::numeric;
    return case v_operator
      when 'gt' then v_left_numeric > v_right_numeric when 'gte' then v_left_numeric >= v_right_numeric
      when 'lt' then v_left_numeric < v_right_numeric else v_left_numeric <= v_right_numeric end;
  end if;
  return false;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  return false;
end;
$$;

-- Management uses the same grants table and identity pickers as other messaging surfaces.
create or replace function public.instagram_save_conversation_details(p_conversation uuid,p_tags jsonb default null,p_users uuid[] default null,p_roles uuid[] default null) returns void
language plpgsql security definer set search_path=public as $$
declare org uuid:=public.current_org_id(); permissions jsonb; is_admin boolean;
begin
 if auth.uid() is null or org is null or public.kalam_can_access_instagram_conversation(p_conversation,org) is not true then raise exception 'دسترسی به این گفتگو ندارید.'; end if;
 select r.permissions into permissions from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id where p.id=auth.uid() and p.org_id=org;
 is_admin:=coalesce((permissions->'__saas_admin'->>'edit')::boolean,false);
 if not is_admin and coalesce((permissions->'instagram_conversations'->>'edit')::boolean,false) is not true then raise exception 'اجازهٔ ویرایش گفتگو را ندارید.'; end if;
 perform 1 from public.instagram_conversations where id=p_conversation and org_id=org for update;
 if p_tags is not null then
  if not is_admin and permissions->'instagram_conversations'->'fields'->'tags'='false'::jsonb then raise exception 'اجازهٔ ویرایش برچسب را ندارید.'; end if;
  if jsonb_typeof(p_tags)<>'array' or jsonb_array_length(p_tags)>50 or exists(select 1 from jsonb_array_elements(p_tags) t where jsonb_typeof(t) not in ('string','object')) then raise exception 'برچسب‌ها معتبر نیستند.'; end if;
  if exists(select 1 from jsonb_array_elements(p_tags) t where jsonb_typeof(t)='object' and not exists(select 1 from public.tags tag where tag.org_id=org and tag.id::text=t->>'id')) then raise exception 'برچسب انتخاب‌شده متعلق به این سازمان نیست.'; end if;
  delete from public.record_tags where org_id=org and module_id='instagram_conversations' and record_id=p_conversation::text;
  insert into public.record_tags(org_id,module_id,record_id,tag_id,created_by)
    select distinct org,'instagram_conversations',p_conversation::text,tag.id,auth.uid()
    from jsonb_array_elements(p_tags) t join public.tags tag on tag.org_id=org and tag.id::text=t->>'id';
  update public.instagram_conversations set tags=(select coalesce(jsonb_agg(distinct case when jsonb_typeof(t)='object' then t->'id' else t end),'[]') from jsonb_array_elements(p_tags) t),updated_at=now() where id=p_conversation and org_id=org;
 end if;
 if p_users is not null or p_roles is not null then
  if not is_admin and coalesce((permissions->'instagram_conversations'->'fields'->>'manage_access')::boolean,false) is not true then raise exception 'اجازهٔ تعیین دسترسی ندارید.'; end if;
  if exists(select 1 from unnest(coalesce(p_users,'{}')) u(id) where not exists(select 1 from public.profiles p where p.id=u.id and p.org_id=org))
   or exists(select 1 from unnest(coalesce(p_roles,'{}')) r(id) where not exists(select 1 from public.org_roles role where role.id=r.id and role.org_id=org)) then raise exception 'کاربر یا نقش انتخاب‌شده متعلق به این سازمان نیست.'; end if;
  delete from public.instagram_conversation_access_grants where conversation_id=p_conversation and org_id=org;
  insert into public.instagram_conversation_access_grants(org_id,conversation_id,grantee_type,grantee_id,created_by)
   select org,p_conversation,'user',id,auth.uid() from (select distinct unnest(coalesce(p_users,'{}')) id) u
   union all select org,p_conversation,'role',id,auth.uid() from (select distinct unnest(coalesce(p_roles,'{}')) id) r;
 end if;
end; $$;
revoke all on function public.instagram_save_conversation_details(uuid,jsonb,uuid[],uuid[]) from public,anon;
grant execute on function public.instagram_save_conversation_details(uuid,jsonb,uuid[],uuid[]) to authenticated;
create index if not exists instagram_conversation_links_target_org on public.instagram_conversation_links(org_id,target_module_id,target_record_id);

create or replace function public.instagram_replace_conversation_links(p_org uuid,p_conversation uuid,p_actor uuid,p_targets jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare target jsonb; target_id uuid; present boolean;
begin
 if p_org is null or p_actor is null or jsonb_typeof(p_targets) is distinct from 'array' or jsonb_array_length(p_targets)>20 then raise exception 'اتصال‌های مخاطب معتبر نیستند.'; end if;
 perform 1 from public.instagram_conversations where id=p_conversation and org_id=p_org for update;
 if not found then raise exception 'گفتگو در سازمان پیدا نشد.'; end if;
 for target in select value from jsonb_array_elements(p_targets) loop
  if target->>'target_module_id' not in ('customers','suppliers','employees') then raise exception 'نوع مخاطب معتبر نیست.'; end if;
  target_id:=(target->>'target_record_id')::uuid;
  execute format('select exists(select 1 from public.%I where id=$1 and org_id=$2)',target->>'target_module_id') into present using target_id,p_org;
  if present is not true then raise exception 'مخاطب متعلق به این سازمان نیست.'; end if;
 end loop;
 delete from public.instagram_conversation_links where org_id=p_org and conversation_id=p_conversation;
 insert into public.instagram_conversation_links(org_id,conversation_id,target_module_id,target_record_id,created_by)
 select distinct p_org,p_conversation,value->>'target_module_id',(value->>'target_record_id')::uuid,p_actor from jsonb_array_elements(p_targets);
end; $$;
revoke all on function public.instagram_replace_conversation_links(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_replace_conversation_links(uuid,uuid,uuid,jsonb) to service_role;

drop policy if exists instagram_interaction_events_org_select on public.instagram_interaction_events;
create policy instagram_interaction_events_org_select on public.instagram_interaction_events for select to authenticated
using(org_id=public.current_org_id() and (
 (conversation_id is not null and public.kalam_can_access_instagram_conversation(conversation_id,org_id))
 or (comment_id is not null and public.kalam_can_access_instagram_comment(comment_id,org_id))
));
CREATE OR REPLACE FUNCTION public.instagram_project_outbound(p_job uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

declare j public.instagram_outbound_jobs; a public.instagram_accounts; comment_row public.instagram_comments; contact uuid; conversation uuid; mid text; origin text;

begin

 select * into j from public.instagram_outbound_jobs where id=p_job and status='succeeded' and projected_at is null for update;

 if j.id is null then return; end if;

 select * into a from public.instagram_accounts where id=j.account_id and org_id=j.org_id;

 if exists(select 1 from public.instagram_bridge_accounts g join public.instagram_bridge_clients b on b.id=g.client_id and b.org_id=g.org_id

 where g.org_id=j.org_id and g.account_id=a.id and b.is_active) then origin:=j.source_app; end if;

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

 select id into contact from public.instagram_contacts where org_id=j.org_id and account_id=a.id and instagram_scoped_id=coalesce(j.payload->>'recipient_id',(select author_scoped_id from public.instagram_comments where org_id=j.org_id and account_id=a.id and provider_comment_id=j.payload->>'comment_id'));

 if contact is null then return; end if;

 select id into conversation from public.instagram_conversations where org_id=j.org_id and account_id=a.id and contact_id=contact;

 if conversation is null then return; end if;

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

 update public.instagram_conversations set last_message_preview=coalesce(j.payload->>'message','پیام ارسال شد'),last_message_at=now(),last_outbound_at=now(),updated_at=now() where id=conversation;

 update public.instagram_outbound_jobs set projected_at=now() where id=j.id;

end; $$;
-- Keep the provisioning catalog in sync with the existing configurable SaaS catalog.
create or replace function public.saas_offering_keys()
returns jsonb language sql immutable set search_path=public as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

commit;
