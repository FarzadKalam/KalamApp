-- Shared Instagram inbox state extends the existing communication read cursors.
begin;
create table if not exists public.instagram_account_access_policies (
 account_id uuid primary key references public.instagram_accounts(id) on delete cascade,
 org_id uuid not null references public.organizations(id) on delete cascade,
 direct_mode text not null default 'inherit' check(direct_mode in ('inherit','custom')),
 comments_mode text not null default 'inherit' check(comments_mode in ('inherit','custom')),
 rules jsonb not null default '[]' check(jsonb_typeof(rules)='array' and jsonb_array_length(rules)<=100),
 updated_by uuid references public.profiles(id),updated_at timestamptz not null default now()
);
create index if not exists instagram_account_access_org on public.instagram_account_access_policies(org_id,account_id);
alter table public.instagram_account_access_policies enable row level security;

create or replace function public.instagram_can_manage_page_access() returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id
 where p.id=auth.uid() and p.org_id=public.current_org_id() and (
  r.permissions#>>'{__saas_admin,edit}'='true' or
  (r.permissions#>>'{__settings_tabs,view}'='true' and r.permissions#>>'{__settings_tabs,edit}'='true'
   and coalesce(r.permissions#>>'{__settings_tabs,fields,connections}','true')<>'false')));
$$;
revoke all on function public.instagram_can_manage_page_access() from public,anon;
grant execute on function public.instagram_can_manage_page_access() to authenticated,service_role;
drop policy if exists instagram_account_access_org on public.instagram_account_access_policies;
create policy instagram_account_access_org on public.instagram_account_access_policies for select to authenticated
 using(org_id=public.current_org_id() and public.instagram_can_manage_page_access());
revoke all on public.instagram_account_access_policies from anon,authenticated;
grant select on public.instagram_account_access_policies to authenticated;
grant all on public.instagram_account_access_policies to service_role;

create or replace function public.instagram_save_page_access(p_account uuid,p_direct text,p_comments text,p_rules jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare org uuid:=public.current_org_id();rule jsonb; identity text;
begin
 if org is null or auth.uid() is null or not public.instagram_can_manage_page_access() then raise exception 'اجازهٔ مدیریت دسترسی پیج را ندارید.';end if;
 if not exists(select 1 from public.instagram_accounts where id=p_account and org_id=org) then raise exception 'پیج در این سازمان در دسترس نیست.';end if;
 if p_direct not in ('inherit','custom') or p_comments not in ('inherit','custom') or jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules)>100 or pg_column_size(p_rules)>131072 then raise exception 'تنظیمات دسترسی معتبر نیست.';end if;
 for rule in select value from jsonb_array_elements(p_rules) loop
  if coalesce(rule->>'scope','') not in ('direct','comments') or jsonb_typeof(rule->'user_ids') is distinct from 'array' or jsonb_typeof(rule->'role_ids') is distinct from 'array'
   or jsonb_typeof(rule->'conditions_all') is distinct from 'array' or jsonb_typeof(rule->'conditions_any') is distinct from 'array'
   or jsonb_array_length(rule->'conditions_all')+jsonb_array_length(rule->'conditions_any')>40
   or jsonb_array_length(rule->'user_ids')+jsonb_array_length(rule->'role_ids') not between 1 and 250 then raise exception 'برای هر قانون، افراد یا نقش‌های مجاز را انتخاب کنید.';end if;
  for identity in select jsonb_array_elements_text(rule->'user_ids') loop
   if not exists(select 1 from public.profiles where id=public.kalam_try_uuid(identity) and org_id=org) then raise exception 'فرد انتخاب‌شده متعلق به سازمان نیست.';end if;
  end loop;
  for identity in select jsonb_array_elements_text(rule->'role_ids') loop
   if not exists(select 1 from public.org_roles where id=public.kalam_try_uuid(identity) and org_id=org) then raise exception 'نقش انتخاب‌شده متعلق به سازمان نیست.';end if;
  end loop;
 end loop;
 insert into public.instagram_account_access_policies(account_id,org_id,direct_mode,comments_mode,rules,updated_by)
 values(p_account,org,p_direct,p_comments,p_rules,auth.uid()) on conflict(account_id) do update
 set direct_mode=excluded.direct_mode,comments_mode=excluded.comments_mode,rules=excluded.rules,updated_by=excluded.updated_by,updated_at=now()
 where instagram_account_access_policies.org_id=org;
end;$$;
revoke all on function public.instagram_save_page_access(uuid,text,text,jsonb) from public,anon;
grant execute on function public.instagram_save_page_access(uuid,text,text,jsonb) to authenticated;

-- Preserve the central scope engines for inherited page policies.
do $$begin
 if to_regprocedure('public.instagram_conversation_access_inherited(uuid,uuid)') is null then
  alter function public.kalam_can_access_instagram_conversation(uuid,uuid) rename to instagram_conversation_access_inherited;
 end if;
 if to_regprocedure('public.instagram_comment_access_inherited(uuid,uuid)') is null then
  alter function public.kalam_can_access_instagram_comment(uuid,uuid) rename to instagram_comment_access_inherited;
 end if;
end$$;
revoke all on function public.instagram_conversation_access_inherited(uuid,uuid) from public,anon,authenticated;
revoke all on function public.instagram_comment_access_inherited(uuid,uuid) from public,anon,authenticated;

create or replace function public.instagram_page_rule_condition(p_scope text,p_record uuid,p_condition jsonb) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare item jsonb;cid uuid;
begin
 if p_scope='direct' then return public.kalam_matches_instagram_conversation_condition(p_record,p_condition);end if;
 select to_jsonb(c) into item from public.instagram_comments c where c.id=p_record and c.org_id=public.current_org_id();
 if not found then return false;end if;
 item:=item||jsonb_build_object('tags',coalesce(item->'tags','[]')||coalesce((select jsonb_agg(t.title) from public.tags t where t.org_id=public.current_org_id() and coalesce(item->'tags','[]')?t.id::text),'[]'));
 select v.id into cid from public.instagram_contacts t join public.instagram_conversations v on v.contact_id=t.id and v.org_id=t.org_id
 where t.org_id=public.current_org_id() and t.account_id=(item->>'account_id')::uuid and t.instagram_scoped_id=item->>'author_scoped_id' limit 1;
 item:=item||jsonb_build_object('linked_assignee_is_me',coalesce(public.instagram_linked_assignee_matches(cid,'linked_assignee_is_me'),false),
 'linked_assignee_is_my_role',coalesce(public.instagram_linked_assignee_matches(cid,'linked_assignee_is_my_role'),false));
 return public.record_scope_condition_matches(item,p_condition);
end;$$;
revoke all on function public.instagram_page_rule_condition(text,uuid,jsonb) from public,anon,authenticated;

create or replace function public.instagram_custom_page_access(p_account uuid,p_org uuid,p_scope text,p_record uuid default null) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare role_id uuid;permissions jsonb;policy public.instagram_account_access_policies%rowtype;rule jsonb;module_id text;
begin
 if auth.uid() is null or p_org is null or p_org is distinct from public.current_org_id() then return false;end if;
 select p.role_id,r.permissions into role_id,permissions from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id where p.id=auth.uid() and p.org_id=p_org;
 if not found or not exists(select 1 from public.instagram_accounts where id=p_account and org_id=p_org) then return false;end if;
 if permissions#>>'{__saas_admin,view}'='true' or permissions#>>'{__saas_admin,edit}'='true' then return true;end if;
 module_id:=case when p_scope='direct' then 'instagram_conversations' when p_scope='comments' then 'instagram_comments' else null end;
 if module_id is null or coalesce(permissions->module_id->>'view','false')<>'true' then return false;end if;
 select * into policy from public.instagram_account_access_policies where account_id=p_account and org_id=p_org;
 if not found or (p_scope='direct' and policy.direct_mode='inherit') or (p_scope='comments' and policy.comments_mode='inherit') then return null;end if;
 for rule in select value from jsonb_array_elements(policy.rules) loop
  if rule->>'scope'<>p_scope or not(coalesce(rule->'user_ids','[]')?auth.uid()::text or coalesce(rule->'role_ids','[]')?role_id::text) then continue;end if;
  if p_record is null then return true;end if;
  if exists(select 1 from jsonb_array_elements(rule->'conditions_all') condition where public.instagram_page_rule_condition(p_scope,p_record,condition) is not true) then continue;end if;
  if jsonb_array_length(rule->'conditions_any')>0 and not exists(select 1 from jsonb_array_elements(rule->'conditions_any') condition where public.instagram_page_rule_condition(p_scope,p_record,condition)) then continue;end if;
  return true;
 end loop;
 return false;
end;$$;
revoke all on function public.instagram_custom_page_access(uuid,uuid,text,uuid) from public,anon,authenticated;

create or replace function public.kalam_can_access_instagram_conversation(p_conversation_id uuid,p_org_id uuid default null) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare org uuid:=coalesce(p_org_id,public.current_org_id());page uuid;custom boolean;
begin
 if org is null or org is distinct from public.current_org_id() or auth.uid() is null then return false;end if;
 select account_id into page from public.instagram_conversations where id=p_conversation_id and org_id=org;
 if not found then return false;end if;
 custom:=public.instagram_custom_page_access(page,org,'direct',p_conversation_id);
 return coalesce(custom,public.instagram_conversation_access_inherited(p_conversation_id,org));
end;$$;
create or replace function public.kalam_can_access_instagram_comment(p_comment_id uuid,p_org_id uuid) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare page uuid;custom boolean;
begin
 if p_org_id is null or p_org_id is distinct from public.current_org_id() or auth.uid() is null then return false;end if;
 select account_id into page from public.instagram_comments where id=p_comment_id and org_id=p_org_id;
 if not found then return false;end if;
 custom:=public.instagram_custom_page_access(page,p_org_id,'comments',p_comment_id);
 return coalesce(custom,public.instagram_comment_access_inherited(p_comment_id,p_org_id));
end;$$;
revoke all on function public.kalam_can_access_instagram_conversation(uuid,uuid),public.kalam_can_access_instagram_comment(uuid,uuid) from public,anon;
grant execute on function public.kalam_can_access_instagram_conversation(uuid,uuid),public.kalam_can_access_instagram_comment(uuid,uuid) to authenticated,service_role;

-- Counters avoid reading message history just to display unread totals.
alter table public.instagram_conversations add column if not exists inbound_sequence bigint not null default 0;
alter table public.instagram_conversations add column if not exists inbound_count bigint not null default 0;
alter table public.instagram_messages add column if not exists inbound_sequence bigint;
with numbered as (select id,row_number() over(partition by org_id,conversation_id order by created_at,id) seq from public.instagram_messages where direction='inbound')
update public.instagram_messages m set inbound_sequence=n.seq from numbered n where m.id=n.id and m.inbound_sequence is null;
update public.instagram_conversations c set inbound_sequence=s.seq,inbound_count=s.total
from(select org_id,conversation_id,max(inbound_sequence) seq,count(*) total from public.instagram_messages where direction='inbound' group by 1,2)s
where c.id=s.conversation_id and c.org_id=s.org_id and c.inbound_sequence<s.seq;
create index if not exists instagram_message_inbound_cursor on public.instagram_messages(org_id,conversation_id,inbound_sequence) where direction='inbound';
alter table public.communication_read_cursors add column if not exists is_shared boolean not null default false;
alter table public.communication_read_cursors add column if not exists read_through_sequence bigint not null default 0;
alter table public.communication_read_cursors add column if not exists read_through_count bigint not null default 0;
alter table public.communication_read_cursors add column if not exists manual_unread boolean not null default false;
alter table public.communication_read_cursors drop constraint if exists communication_read_cursors_channel_check;
alter table public.communication_read_cursors add constraint communication_read_cursors_channel_check check(channel in ('internal','bot','sms','voip','ai','instagram'));
create unique index if not exists communication_shared_read_cursor on public.communication_read_cursors(org_id,channel,conversation_key) where is_shared;
create index if not exists communication_instagram_read_org on public.communication_read_cursors(org_id,conversation_key) include(read_through_sequence,read_through_count,manual_unread) where channel='instagram' and is_shared;

create or replace function public.instagram_update_inbound_counter() returns trigger
language plpgsql security definer set search_path=public as $$
declare sequence_no bigint;
begin
 if tg_op='INSERT' and new.direction='inbound' then
  update public.instagram_conversations set inbound_sequence=inbound_sequence+1,inbound_count=inbound_count+1 where id=new.conversation_id and org_id=new.org_id returning inbound_sequence into sequence_no;
  update public.instagram_messages set inbound_sequence=sequence_no where id=new.id and org_id=new.org_id;
 elsif tg_op='DELETE' and old.direction='inbound' then
  update public.instagram_conversations set inbound_count=greatest(0,inbound_count-1) where id=old.conversation_id and org_id=old.org_id;
  update public.communication_read_cursors set read_through_count=greatest(0,read_through_count-1)
   where org_id=old.org_id and channel='instagram' and is_shared and conversation_key='instagram:'||old.conversation_id::text and read_through_sequence>=old.inbound_sequence;
 end if;
 return coalesce(new,old);
end;$$;
revoke all on function public.instagram_update_inbound_counter() from public,anon,authenticated;
drop trigger if exists instagram_inbound_counter on public.instagram_messages;
create trigger instagram_inbound_counter after insert or delete on public.instagram_messages for each row execute function public.instagram_update_inbound_counter();

create or replace function public.instagram_unread_state(p_conversation uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare total bigint;read_count bigint:=0;manual boolean:=false;
begin
 if not public.kalam_can_access_instagram_conversation(p_conversation,public.current_org_id()) then return jsonb_build_object('unread_count',0,'manual_unread',false);end if;
 select inbound_count into total from public.instagram_conversations where id=p_conversation and org_id=public.current_org_id();
 select read_through_count,manual_unread into read_count,manual from public.communication_read_cursors
  where org_id=public.current_org_id() and channel='instagram' and is_shared and conversation_key='instagram:'||p_conversation::text;
 return jsonb_build_object('unread_count',greatest(coalesce(total,0)-coalesce(read_count,0),case when manual then 1 else 0 end),'manual_unread',coalesce(manual,false));
end;$$;
revoke all on function public.instagram_unread_state(uuid) from public,anon;
grant execute on function public.instagram_unread_state(uuid) to authenticated;

create or replace function public.instagram_shared_unread_total() returns integer
language sql stable security definer set search_path=public as $$
 with candidates as materialized (
 select c.id,greatest(c.inbound_count-coalesce(r.read_through_count,0),case when r.manual_unread then 1 else 0 end) unread
 from public.instagram_conversations c left join public.communication_read_cursors r on r.org_id=c.org_id and r.channel='instagram' and r.is_shared and r.conversation_key='instagram:'||c.id::text
 where c.org_id=public.current_org_id() and auth.uid() is not null and(c.inbound_count>coalesce(r.read_through_count,0) or r.manual_unread)
 ) select least(coalesce(sum(unread),0),2147483647)::integer from candidates where public.kalam_can_access_instagram_conversation(id,public.current_org_id());
$$;
revoke all on function public.instagram_shared_unread_total() from public,anon;
grant execute on function public.instagram_shared_unread_total() to authenticated;

-- Shared cursor rows remain readable only through the conversation's ACL.
do $$declare item record;begin
 for item in select policyname from pg_policies where schemaname='public' and tablename='communication_read_cursors' loop
  execute format('drop policy %I on public.communication_read_cursors',item.policyname);
 end loop;
end$$;
create policy communication_read_cursors_org on public.communication_read_cursors to authenticated
 using(org_id=public.current_org_id() and channel<>'instagram' and user_id=auth.uid())
 with check(org_id=public.current_org_id() and channel<>'instagram' and user_id=auth.uid() and not is_shared);
create policy communication_instagram_shared_select on public.communication_read_cursors for select to authenticated
 using(org_id=public.current_org_id() and channel='instagram' and is_shared and public.kalam_can_access_instagram_conversation(public.kalam_try_uuid(replace(conversation_key,'instagram:','')),org_id));
revoke insert,update on public.communication_read_cursors from authenticated;
grant insert(org_id,user_id,channel,conversation_key,read_through_at,read_through_id,created_at,updated_at),
 update(read_through_at,read_through_id,updated_at) on public.communication_read_cursors to authenticated;

create or replace function public.instagram_write_shared_read(p_key text,p_message text,p_unread boolean) returns boolean
language plpgsql security definer set search_path=public as $$
declare org uuid:=public.current_org_id();cid uuid:=public.kalam_try_uuid(replace(p_key,'instagram:',''));message public.instagram_messages%rowtype;current_state public.communication_read_cursors%rowtype;seq bigint:=0;total bigint:=0;read_count bigint:=0;moment timestamptz:='epoch';
begin
 if org is null or auth.uid() is null or p_key<>'instagram:'||cid::text or not public.kalam_can_access_instagram_conversation(cid,org) then return false;end if;
 -- Lock the parent before the cursor, matching insert/delete projection order.
 select inbound_count into total from public.instagram_conversations where id=cid and org_id=org for update;
 select * into current_state from public.communication_read_cursors where org_id=org and channel='instagram' and is_shared and conversation_key=p_key;
 if p_unread then seq:=coalesce(current_state.read_through_sequence,0);read_count:=coalesce(current_state.read_through_count,0);moment:=coalesce(current_state.read_through_at,'epoch');
 else
  select * into message from public.instagram_messages where id=public.kalam_try_uuid(p_message) and conversation_id=cid and org_id=org;
  if not found then return false;end if;
  seq:=greatest(coalesce(message.inbound_sequence,0),coalesce(current_state.read_through_sequence,0));
  select total-count(*) into read_count from public.instagram_messages where org_id=org and conversation_id=cid and direction='inbound' and inbound_sequence>seq;
  moment:=message.created_at;
 end if;
 insert into public.communication_read_cursors(org_id,user_id,channel,conversation_key,read_through_at,read_through_id,is_shared,read_through_sequence,read_through_count,manual_unread)
 values(org,auth.uid(),'instagram',p_key,moment,case when p_unread then current_state.read_through_id else p_message end,true,seq,greatest(0,read_count),p_unread)
 on conflict(org_id,channel,conversation_key) where is_shared do update set user_id=excluded.user_id,read_through_at=excluded.read_through_at,read_through_id=excluded.read_through_id,
  read_through_sequence=excluded.read_through_sequence,read_through_count=excluded.read_through_count,manual_unread=excluded.manual_unread,updated_at=now();
 return true;
end;$$;
revoke all on function public.instagram_write_shared_read(text,text,boolean) from public,anon,authenticated;
do $$begin
 if to_regprocedure('public.mark_messaging_read_before_instagram(text,text,timestamp with time zone,text,jsonb)') is null then
  alter function public.mark_messaging_read_v2(text,text,timestamptz,text,jsonb) rename to mark_messaging_read_before_instagram;
 end if;
 if to_regprocedure('public.get_notification_unread_summary_before_instagram(text)') is null then
  alter function public.get_notification_unread_summary_v2(text) rename to get_notification_unread_summary_before_instagram;
 end if;
end$$;
revoke all on function public.mark_messaging_read_before_instagram(text,text,timestamptz,text,jsonb),public.get_notification_unread_summary_before_instagram(text) from public,anon,authenticated;
create or replace function public.mark_messaging_read_v2(p_channel text default null,p_conversation_key text default null,p_read_through_at timestamptz default null,p_read_through_id text default null,p_entries jsonb default '[]') returns boolean
language plpgsql security definer set search_path=public as $$begin
 if p_channel='instagram' then return public.instagram_write_shared_read(p_conversation_key,p_read_through_id,false);end if;
 return public.mark_messaging_read_before_instagram(p_channel,p_conversation_key,p_read_through_at,p_read_through_id,p_entries);
end;$$;
create or replace function public.mark_messaging_unread_v2(p_channel text,p_conversation_key text) returns boolean
language plpgsql security definer set search_path=public as $$begin
 if p_channel<>'instagram' then return false;end if;
 return public.instagram_write_shared_read(p_conversation_key,null,true);
end;$$;
create or replace function public.get_notification_unread_summary_v2(p_variant text default null) returns table(section text,unread_count integer)
language sql stable security definer set search_path=public as $$
 select * from public.get_notification_unread_summary_before_instagram(p_variant)
 union all select 'instagram_messages',public.instagram_shared_unread_total() where lower(coalesce(p_variant,''))<>'alerts';
$$;
revoke all on function public.mark_messaging_read_v2(text,text,timestamptz,text,jsonb),public.mark_messaging_unread_v2(text,text),public.get_notification_unread_summary_v2(text) from public,anon;
grant execute on function public.mark_messaging_read_v2(text,text,timestamptz,text,jsonb),public.mark_messaging_unread_v2(text,text),public.get_notification_unread_summary_v2(text) to authenticated;
-- Renamed functions retain their OIDs in policy dependencies; rebind the
-- expressions to the upgraded central ACL while preserving every org clause.
do $$declare item record;qual text;check_expr text;statement text;begin
 for item in select * from pg_policies where schemaname='public' and (
  coalesce(pg_policies.qual,'') like '%instagram_conversation_access_inherited(%' or coalesce(pg_policies.with_check,'') like '%instagram_conversation_access_inherited(%'
  or coalesce(pg_policies.qual,'') like '%instagram_comment_access_inherited(%' or coalesce(pg_policies.with_check,'') like '%instagram_comment_access_inherited(%') loop
  qual:=replace(replace(item.qual,'instagram_conversation_access_inherited(','kalam_can_access_instagram_conversation('),'instagram_comment_access_inherited(','kalam_can_access_instagram_comment(');
  check_expr:=replace(replace(item.with_check,'instagram_conversation_access_inherited(','kalam_can_access_instagram_conversation('),'instagram_comment_access_inherited(','kalam_can_access_instagram_comment(');
  statement:=format('alter policy %I on public.%I',item.policyname,item.tablename);
  if qual is not null then statement:=statement||' using ('||qual||')';end if;
  if check_expr is not null then statement:=statement||' with check ('||check_expr||')';end if;
  execute statement;
 end loop;
end$$;
create or replace function public.instagram_guard_derived_counters() returns trigger
language plpgsql set search_path=public as $$begin
 if auth.uid() is not null and coalesce(auth.role(),'')<>'service_role' and pg_trigger_depth()<2 then raise exception 'شمارندهٔ پیام فقط از مسیر مرکزی قابل تغییر است.';end if;
 return new;
end;$$;
revoke all on function public.instagram_guard_derived_counters() from public,anon,authenticated;
drop trigger if exists instagram_guard_derived_counter on public.instagram_messages;
create trigger instagram_guard_derived_counter before update of inbound_sequence on public.instagram_messages for each row execute function public.instagram_guard_derived_counters();
drop trigger if exists instagram_guard_derived_counter on public.instagram_conversations;
create trigger instagram_guard_derived_counter before update of inbound_sequence,inbound_count on public.instagram_conversations for each row execute function public.instagram_guard_derived_counters();
CREATE OR REPLACE FUNCTION public.instagram_search_conversations(p_query text DEFAULT ''::text, p_account uuid DEFAULT NULL::uuid, p_tags text[] DEFAULT '{}'::text[], p_offset integer DEFAULT 0, p_limit integer DEFAULT 50) RETURNS SETOF jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
 with input as (select left(lower(btrim(coalesce(p_query,''))),150) query),
 pattern as (select query,'%'||replace(replace(replace(query,'\','\\'),'%','\%'),'_','\_')||'%' like_query from input),
 hits as (
  select c.id,0 rank from public.instagram_conversations c cross join input i where i.query='' and c.org_id=public.current_org_id()
  union all
  select c.id,1 from public.instagram_contacts t join public.instagram_conversations c on c.contact_id=t.id and c.org_id=t.org_id cross join pattern p
   where t.org_id=public.current_org_id() and p.query<>'' and t.username ilike p.like_query
  union all
  select c.id,2 from public.instagram_contacts t join public.instagram_conversations c on c.contact_id=t.id and c.org_id=t.org_id cross join pattern p
   where t.org_id=public.current_org_id() and p.query<>'' and t.display_name ilike p.like_query
  union all
  select l.conversation_id,3 from public.instagram_conversation_links l
   left join public.customers customer on l.target_module_id='customers' and customer.id=l.target_record_id and customer.org_id=l.org_id
   left join public.marketing_leads lead on l.target_module_id='marketing_leads' and lead.id=l.target_record_id and lead.org_id=l.org_id cross join pattern p
   where l.org_id=public.current_org_id() and p.query<>'' and concat_ws(' ',customer.full_name,customer.business_name,lead.name) ilike p.like_query
  union all
  select m.conversation_id,4 from public.instagram_messages m cross join pattern p where m.org_id=public.current_org_id() and p.query<>'' and m.content_text ilike p.like_query
 ), ranked as (select id,min(rank) search_rank from hits group by id)
 select to_jsonb(c)||jsonb_build_object('contacts',jsonb_build_object('username',t.username,'display_name',t.display_name,'profile_photo_url',t.profile_photo_url),'search_rank',h.search_rank)||public.instagram_unread_state(c.id)
 from ranked h join public.instagram_conversations c on c.id=h.id
 join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id
 where c.org_id=public.current_org_id() and (p_account is null or c.account_id=p_account)
 and (coalesce(cardinality(p_tags),0)=0 or coalesce(c.tags,'[]'::jsonb) ?| p_tags)
 order by h.search_rank,c.last_message_at desc nulls last,c.id
 limit greatest(1,least(coalesce(p_limit,50),100)) offset greatest(0,least(coalesce(p_offset,0),10000));
$$;
create or replace function public.instagram_can_view_page_metadata(p_account uuid,p_org uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select p_org=public.current_org_id() and exists(select 1 from public.instagram_accounts where id=p_account and org_id=p_org)
 and (public.instagram_can_manage_page_access() or coalesce(public.instagram_custom_page_access(p_account,p_org,'direct',null),true)
  or coalesce(public.instagram_custom_page_access(p_account,p_org,'comments',null),true));
$$;
revoke all on function public.instagram_can_view_page_metadata(uuid,uuid) from public,anon;
grant execute on function public.instagram_can_view_page_metadata(uuid,uuid) to authenticated,service_role;
do $$declare item record;extra text;begin
 for item in select * from pg_policies where schemaname='public' and tablename in ('instagram_accounts','instagram_social_media','instagram_contacts','instagram_media_cache') and cmd in ('SELECT','ALL') loop
  if position('instagram_can_view_page_metadata' in coalesce(item.qual,''))>0 then continue;end if;
  extra:='public.instagram_can_view_page_metadata('||case when item.tablename='instagram_accounts' then 'id' else 'account_id' end||',org_id)';
  execute format('alter policy %I on public.%I using ((%s) and %s)',item.policyname,item.tablename,coalesce(item.qual,'false'),extra);
 end loop;
end$$;
do $$declare table_name text;begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach table_name in array array['instagram_conversations','instagram_messages','instagram_accounts','instagram_contacts','instagram_comments','instagram_social_media','communication_read_cursors'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=table_name) then
    execute format('alter publication supabase_realtime add table public.%I',table_name);
   end if;
  end loop;
 end if;
end$$;
notify pgrst,'reload schema';
commit;
