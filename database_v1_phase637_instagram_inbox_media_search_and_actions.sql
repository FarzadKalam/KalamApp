-- Instagram inbox: durable, organization-owned media and shared messaging actions.
begin;

alter table public.instagram_messages add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.instagram_messages add column if not exists story_interaction_type text;
alter table public.instagram_messages add column if not exists reply_to_message_id uuid references public.instagram_messages(id) on delete set null;
alter table public.instagram_interaction_events add column if not exists story_interaction_type text;
alter table public.instagram_messages drop constraint if exists instagram_messages_story_interaction_type_check;
alter table public.instagram_messages add constraint instagram_messages_story_interaction_type_check
 check (story_interaction_type is null or story_interaction_type in ('story_share','story_reply','story_mention'));
alter table public.instagram_interaction_events drop constraint if exists instagram_interactions_story_interaction_type_check;
alter table public.instagram_interaction_events add constraint instagram_interactions_story_interaction_type_check
 check (story_interaction_type is null or story_interaction_type in ('story_share','story_reply','story_mention'));

create table if not exists public.instagram_media_cache (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 account_id uuid not null references public.instagram_accounts(id) on delete cascade,
 conversation_id uuid references public.instagram_conversations(id) on delete cascade,
 source_record_id uuid not null,
 source_kind text not null check (source_kind in ('account_avatar','contact_avatar','post_preview','post_media','message_attachment','message_thumbnail','interaction_preview')),
 source_key text not null,
 source_url text not null,
 storage_bucket text,
 storage_path text,
 cached_url text,
 asset_id uuid references public.file_assets(id) on delete set null,
 mime_type text,
 file_size_bytes bigint check (file_size_bytes is null or file_size_bytes between 0 and 104857600),
 checksum_sha256 text,
 status text not null default 'pending' check (status in ('pending','processing','ready','failed','expired')),
 attempts integer not null default 0 check (attempts >= 0),
 priority smallint not null default 20,
 retry_after timestamptz not null default now(),
 locked_at timestamptz,
 last_error_code text,
 cached_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (org_id,source_key)
);
create index if not exists instagram_media_cache_org_record on public.instagram_media_cache(org_id,source_record_id,source_kind);
create index if not exists instagram_media_cache_org_object on public.instagram_media_cache(org_id,storage_bucket,storage_path) where storage_path is not null;
create index if not exists instagram_media_cache_conversation on public.instagram_media_cache(org_id,conversation_id) where conversation_id is not null;
create index if not exists instagram_media_cache_due on public.instagram_media_cache(priority,retry_after,created_at) where status in ('pending','failed','processing');
create index if not exists instagram_media_cache_source on public.instagram_media_cache(org_id,md5(source_url)) where status='ready';
create index if not exists instagram_messages_org_reply on public.instagram_messages(org_id,reply_to_message_id) where reply_to_message_id is not null;

create or replace function public.instagram_can_read_media(p_org uuid,p_conversation uuid) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare permissions jsonb;
begin
 if p_org is null or p_org is distinct from public.current_org_id() or auth.uid() is null then return false; end if;
 if p_conversation is not null then return public.kalam_can_access_instagram_conversation(p_conversation,p_org); end if;
 select r.permissions into permissions from public.profiles p join public.org_roles r on r.id=p.role_id and r.org_id=p.org_id
 where p.id=auth.uid() and p.org_id=p_org;
 if not found then return false; end if;
 return coalesce((permissions->'__saas_admin'->>'view')::boolean,false)
  or coalesce((permissions->'__saas_admin'->>'edit')::boolean,false)
  or coalesce((permissions->'instagram_conversations'->>'view')::boolean,false)
  or coalesce((permissions->'instagram_comments'->>'view')::boolean,false);
end; $$;
revoke all on function public.instagram_can_read_media(uuid,uuid) from public,anon;
grant execute on function public.instagram_can_read_media(uuid,uuid) to authenticated,service_role;

alter table public.instagram_media_cache enable row level security;
drop policy if exists instagram_media_cache_org_select on public.instagram_media_cache;
create policy instagram_media_cache_org_select on public.instagram_media_cache for select to authenticated
 using (org_id=public.current_org_id() and public.instagram_can_read_media(org_id,conversation_id)
  and (source_kind<>'interaction_preview' or exists(select 1 from public.instagram_interaction_events e where e.id=source_record_id and e.org_id=public.current_org_id())));
revoke all on public.instagram_media_cache from public,anon,authenticated;
grant select(id,org_id,account_id,conversation_id,source_record_id,source_kind,source_key,storage_bucket,storage_path,cached_url,
 asset_id,mime_type,file_size_bytes,status,last_error_code,cached_at,retry_after,updated_at) on public.instagram_media_cache to authenticated;
grant all on public.instagram_media_cache to service_role;

-- The sender's original media URLs remain server-only. Private message files
-- use the existing Storage API / S3 backend, with the same conversation ACL.
insert into storage.buckets(id,name,public,file_size_limit)
 values('instagram-media','instagram-media',false,104857600)
 on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit;
drop policy if exists instagram_cached_media_read on storage.objects;
create policy instagram_cached_media_read on storage.objects for select to authenticated using (
 bucket_id='instagram-media' and exists(
  select 1 from public.instagram_media_cache c where c.org_id=public.current_org_id()
   and c.storage_bucket=bucket_id and c.storage_path=name and c.cached_url is not null
   and public.instagram_can_read_media(c.org_id,c.conversation_id)
 )
);

create or replace function public.instagram_enqueue_media_cache(
 p_org uuid,p_account uuid,p_conversation uuid,p_source_record uuid,p_source_kind text,p_source_key text,p_source_url text
) returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid;
begin
 if p_org is null or p_source_record is null or nullif(btrim(p_source_key),'') is null or nullif(btrim(p_source_url),'') is null then
  raise exception 'اطلاعات رسانه کامل نیست.';
 end if;
 if not exists(select 1 from public.instagram_accounts where id=p_account and org_id=p_org) then
  raise exception 'پیج رسانه متعلق به سازمان نیست.';
 end if;
 if p_conversation is not null and not exists(select 1 from public.instagram_conversations where id=p_conversation and org_id=p_org and account_id=p_account) then
  raise exception 'گفتگوی رسانه متعلق به پیج نیست.';
 end if;
 if p_source_kind in ('message_attachment','message_thumbnail') and (p_conversation is null or not exists(
  select 1 from public.instagram_messages where id=p_source_record and org_id=p_org and conversation_id=p_conversation
 )) then raise exception 'پیام رسانه متعلق به گفتگو نیست.'; end if;
 if p_source_kind='account_avatar' and p_source_record is distinct from p_account then raise exception 'پیج رسانه معتبر نیست.'; end if;
 if p_source_kind='contact_avatar' and not exists(select 1 from public.instagram_contacts where id=p_source_record and org_id=p_org and account_id=p_account) then
  raise exception 'مخاطب رسانه متعلق به پیج نیست.';
 end if;
 if p_source_kind in ('post_preview','post_media') and not exists(select 1 from public.instagram_social_media where id=p_source_record and org_id=p_org and account_id=p_account) then
  raise exception 'پست رسانه متعلق به پیج نیست.';
 end if;
 if p_source_kind='interaction_preview' and not exists(select 1 from public.instagram_interaction_events where id=p_source_record and org_id=p_org and account_id=p_account and conversation_id is not distinct from p_conversation) then
  raise exception 'رویداد رسانه متعلق به گفتگو نیست.';
 end if;
 insert into public.instagram_media_cache(org_id,account_id,conversation_id,source_record_id,source_kind,source_key,source_url,priority)
 values(p_org,p_account,p_conversation,p_source_record,p_source_kind,p_source_key,p_source_url,
  case when p_source_kind in ('message_attachment','message_thumbnail','interaction_preview') then 0 when p_source_kind in ('account_avatar','contact_avatar') then 10 else 20 end)
 on conflict(org_id,source_key) do update set source_url=excluded.source_url,
 status=case when instagram_media_cache.source_kind in ('account_avatar','contact_avatar') and instagram_media_cache.source_url is distinct from excluded.source_url then 'pending'
  when instagram_media_cache.status='failed' and instagram_media_cache.attempts<5 then 'pending' else instagram_media_cache.status end,
 updated_at=now()
 where instagram_media_cache.source_record_id=excluded.source_record_id
  and instagram_media_cache.source_kind=excluded.source_kind
  and instagram_media_cache.account_id=excluded.account_id
  and instagram_media_cache.conversation_id is not distinct from excluded.conversation_id
 returning id into result;
 if result is null then raise exception 'شناسهٔ رسانه با رکورد مبدا سازگار نیست.'; end if;
 return result;
end; $$;
revoke all on function public.instagram_enqueue_media_cache(uuid,uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.instagram_enqueue_media_cache(uuid,uuid,uuid,uuid,text,text,text) to service_role;

create or replace function public.instagram_claim_media_cache(p_limit integer default 4,p_org uuid default null)
returns setof public.instagram_media_cache language sql security definer set search_path=public as $$
 with candidates as (
  select id from public.instagram_media_cache where attempts<5 and retry_after<=now() and (p_org is null or org_id=p_org)
   and (status in ('pending','failed') or (status='processing' and locked_at<now()-interval '2 minutes'))
  order by priority,retry_after,created_at limit greatest(1,least(coalesce(p_limit,4),12)) for update skip locked
 )
 update public.instagram_media_cache c set status='processing',locked_at=now(),attempts=c.attempts+1,updated_at=now()
 from candidates where c.id=candidates.id returning c.*;
$$;
revoke all on function public.instagram_claim_media_cache(integer,uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_media_cache(integer,uuid) to service_role;

create or replace function public.instagram_enqueue_media_cache_batch(p_items jsonb) returns integer
language plpgsql security definer set search_path=public as $$
declare item jsonb; result integer:=0;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>100 then raise exception 'تعداد رسانه‌ها معتبر نیست.'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  perform public.instagram_enqueue_media_cache((item->>'org_id')::uuid,(item->>'account_id')::uuid,
   nullif(item->>'conversation_id','')::uuid,(item->>'source_record_id')::uuid,item->>'source_kind',item->>'source_key',item->>'source_url');
  result:=result+1;
 end loop;
 return result;
end; $$;
revoke all on function public.instagram_enqueue_media_cache_batch(jsonb) from public,anon,authenticated;
grant execute on function public.instagram_enqueue_media_cache_batch(jsonb) to service_role;

create or replace function public.instagram_find_cached_media(p_org uuid,p_source_url text,p_private boolean)
returns setof public.instagram_media_cache language sql stable security definer set search_path=public as $$
 select c.* from public.instagram_media_cache c where c.org_id=p_org and c.status='ready'
  and md5(c.source_url)=md5(p_source_url) and c.source_url=p_source_url
  and c.storage_bucket=case when p_private then 'instagram-media' else 'images' end
 order by c.cached_at desc limit 1;
$$;
revoke all on function public.instagram_find_cached_media(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.instagram_find_cached_media(uuid,text,boolean) to service_role;

create or replace function public.instagram_complete_media_cache(
 p_cache uuid,p_bucket text,p_path text,p_url text,p_mime text,p_bytes bigint,p_checksum text,p_source_url text
) returns boolean language plpgsql security definer set search_path=public as $$
declare cache public.instagram_media_cache%rowtype; asset uuid; private_object boolean;
begin
 select * into cache from public.instagram_media_cache where id=p_cache for update;
 if not found then raise exception 'رسانه پیدا نشد.'; end if;
 if cache.source_url is distinct from p_source_url then
  update public.instagram_media_cache set status='pending',locked_at=null,retry_after=now(),updated_at=now() where id=cache.id;
  return false;
 end if;
 private_object:=cache.source_kind in ('message_attachment','message_thumbnail','interaction_preview');
 if p_bucket is null or p_checksum is null or p_bytes is null or p_path is null or p_url is null or p_mime is null
  or p_bucket is distinct from (case when private_object then 'instagram-media' else 'images' end)
  or p_checksum !~ '^[0-9a-f]{64}$' or p_bytes<1 or p_bytes>26214400
  or p_path not like 'per_org/'||cache.org_id::text||'/instagram/cache/'||p_checksum||'.%'
  or p_url !~ '^https://[^/]+/storage/v1/object/'
  or right(p_url,length(p_path)) is distinct from p_path then
  raise exception 'مسیر یا اندازهٔ رسانه معتبر نیست.';
 end if;
 insert into public.file_assets(org_id,storage_bucket,storage_path,target_url,display_name,canonical_name,file_ext,mime_type,file_type,
  file_size_bytes,checksum_sha256,visibility,is_public,origin_module_id,origin_record_id,metadata)
 values(cache.org_id,p_bucket,p_path,p_url,'رسانهٔ اینستاگرام',p_checksum,split_part(p_path,'.',2),p_mime,
  case when p_mime like 'image/%' then 'image' when p_mime like 'video/%' then 'video' when p_mime like 'audio/%' then 'audio' else 'document' end,
  p_bytes,p_checksum,case when private_object then 'private' else 'org' end,not private_object,
  case when cache.conversation_id is not null then 'instagram_conversations' else 'instagram_accounts' end,
  coalesce(cache.conversation_id,cache.account_id),jsonb_build_object('source','instagram_cache'))
 on conflict(storage_bucket,storage_path) do update set file_size_bytes=excluded.file_size_bytes,mime_type=excluded.mime_type,updated_at=now()
  where file_assets.org_id=excluded.org_id
 returning id into asset;
 if asset is null then raise exception 'فایل متعلق به سازمان دیگری است.'; end if;
 update public.instagram_media_cache set status='ready',storage_bucket=p_bucket,storage_path=p_path,cached_url=p_url,
  mime_type=p_mime,file_size_bytes=p_bytes,checksum_sha256=p_checksum,asset_id=asset,cached_at=now(),locked_at=null,last_error_code=null,updated_at=now()
 where id=cache.id;
 -- Do not update message/interaction rows: a completed download is presentation
 -- metadata, not another incoming message or workflow/Studio delivery.
 return true;
end; $$;
revoke all on function public.instagram_complete_media_cache(uuid,text,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.instagram_complete_media_cache(uuid,text,text,text,text,bigint,text,text) to service_role;

alter table public.marketing_leads add column if not exists instagram_id text;
alter table public.instagram_conversation_links drop constraint if exists instagram_conversation_links_target_module_id_check;
alter table public.instagram_conversation_links add constraint instagram_conversation_links_target_module_id_check
 check(target_module_id in ('customers','marketing_leads','suppliers','employees'));
create index if not exists instagram_contacts_org_username on public.instagram_contacts(org_id,lower(username));
create index if not exists instagram_messages_org_text_search on public.instagram_messages using gin(content_text public.gin_trgm_ops);
create index if not exists instagram_contacts_username_search on public.instagram_contacts using gin(username public.gin_trgm_ops);
create index if not exists instagram_contacts_name_search on public.instagram_contacts using gin(display_name public.gin_trgm_ops);

-- The shared identity is a verified public username within one organization.
-- Scoped IDs from different professional accounts are never equated.
create or replace function public.instagram_identity_links(p_conversation uuid)
returns table(id uuid,target_module_id text,target_record_id uuid) language sql stable security invoker set search_path=public as $$
 with identity as (
  select c.contact_id,lower(nullif(btrim(t.username),'')) username from public.instagram_conversations c
   join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id
   where c.id=p_conversation and c.org_id=public.current_org_id()
 )
 select distinct on(l.target_module_id,l.target_record_id) l.id,l.target_module_id,l.target_record_id
 from public.instagram_conversation_links l join public.instagram_conversations c on c.id=l.conversation_id and c.org_id=l.org_id
 join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id cross join identity i
 where l.org_id=public.current_org_id() and (c.id=p_conversation or (i.username is not null and lower(t.username)=i.username))
 order by l.target_module_id,l.target_record_id,l.created_at;
$$;
revoke all on function public.instagram_identity_links(uuid) from public,anon;
grant execute on function public.instagram_identity_links(uuid) to authenticated,service_role;

create or replace function public.instagram_replace_conversation_links(p_org uuid,p_conversation uuid,p_actor uuid,p_targets jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare target jsonb; target_id uuid; present boolean; v_username text; source_contact uuid;
begin
 if p_org is null or p_actor is null or jsonb_typeof(p_targets) is distinct from 'array' or jsonb_array_length(p_targets)>20 then
  raise exception 'اتصال‌های مخاطب معتبر نیستند.'; end if;
 select c.contact_id,lower(nullif(btrim(t.username),'')) into source_contact,v_username from public.instagram_conversations c
 join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id where c.id=p_conversation and c.org_id=p_org for update of c;
 if not found then raise exception 'گفتگو در سازمان پیدا نشد.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('instagram-identity:'||p_org::text||':'||coalesce(v_username,source_contact::text),0));
 for target in select value from jsonb_array_elements(p_targets) loop
  if target->>'target_module_id' not in ('customers','marketing_leads','suppliers','employees') then raise exception 'نوع مخاطب معتبر نیست.'; end if;
  target_id:=(target->>'target_record_id')::uuid;
  execute format('select exists(select 1 from public.%I where id=$1 and org_id=$2)',target->>'target_module_id') into present using target_id,p_org;
  if present is not true then raise exception 'مخاطب متعلق به این سازمان نیست.'; end if;
 end loop;
 delete from public.instagram_conversation_links l using public.instagram_conversations c,public.instagram_contacts t
 where l.conversation_id=c.id and l.org_id=p_org and c.org_id=p_org and t.id=c.contact_id and t.org_id=p_org
 and (c.id=p_conversation or (v_username is not null and lower(t.username)=v_username));
 insert into public.instagram_conversation_links(org_id,conversation_id,target_module_id,target_record_id,created_by)
 select distinct p_org,c.id,choices.value->>'target_module_id',(choices.value->>'target_record_id')::uuid,p_actor
 from public.instagram_conversations c join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id
 cross join jsonb_array_elements(p_targets) choices where c.org_id=p_org
 and (c.id=p_conversation or (v_username is not null and lower(t.username)=v_username));
end; $$;
revoke all on function public.instagram_replace_conversation_links(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_replace_conversation_links(uuid,uuid,uuid,jsonb) to service_role;

create or replace function public.instagram_inherit_identity_links() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_username text;
begin
 select lower(nullif(btrim(c.username),'')) into v_username from public.instagram_contacts c where c.id=new.contact_id and c.org_id=new.org_id;
 if v_username is null then return new; end if;
 insert into public.instagram_conversation_links(org_id,conversation_id,target_module_id,target_record_id,created_by)
 select distinct new.org_id,new.id,l.target_module_id,l.target_record_id,l.created_by from public.instagram_conversation_links l
 join public.instagram_conversations c on c.id=l.conversation_id and c.org_id=l.org_id
 join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id
 where l.org_id=new.org_id and lower(t.username)=v_username and c.id<>new.id
 and not exists(select 1 from public.instagram_conversation_links own where own.org_id=new.org_id and own.conversation_id=new.id and own.target_module_id=l.target_module_id and own.target_record_id=l.target_record_id)
 on conflict do nothing;
 return new;
end; $$;
drop trigger if exists instagram_inherit_identity_links on public.instagram_conversations;
create trigger instagram_inherit_identity_links after insert on public.instagram_conversations for each row execute function public.instagram_inherit_identity_links();
revoke all on function public.instagram_inherit_identity_links() from public,anon,authenticated;

create or replace function public.instagram_inherit_profile_identity_links() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if nullif(btrim(new.username),'') is null or lower(new.username) is not distinct from lower(old.username) then return new; end if;
 insert into public.instagram_conversation_links(org_id,conversation_id,target_module_id,target_record_id,created_by)
 select distinct new.org_id,destination.id,l.target_module_id,l.target_record_id,l.created_by
 from public.instagram_conversations destination
 join public.instagram_contacts source on source.org_id=new.org_id and lower(source.username)=lower(new.username) and source.id<>new.id
 join public.instagram_conversations origin on origin.contact_id=source.id and origin.org_id=new.org_id
 join public.instagram_conversation_links l on l.conversation_id=origin.id and l.org_id=new.org_id
 where destination.org_id=new.org_id and destination.contact_id=new.id
 and not exists(select 1 from public.instagram_conversation_links existing where existing.org_id=new.org_id and existing.conversation_id=destination.id and existing.target_module_id=l.target_module_id and existing.target_record_id=l.target_record_id)
 on conflict do nothing;
 return new;
end; $$;
drop trigger if exists instagram_inherit_profile_identity_links on public.instagram_contacts;
create trigger instagram_inherit_profile_identity_links after update of username on public.instagram_contacts for each row execute function public.instagram_inherit_profile_identity_links();
revoke all on function public.instagram_inherit_profile_identity_links() from public,anon,authenticated;

create or replace function public.instagram_search_conversations(p_query text default '',p_account uuid default null,p_tags text[] default '{}',p_offset integer default 0,p_limit integer default 50)
returns setof jsonb language sql stable security invoker set search_path=public as $$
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
 select to_jsonb(c)||jsonb_build_object('contacts',jsonb_build_object('username',t.username,'display_name',t.display_name,'profile_photo_url',t.profile_photo_url),'search_rank',h.search_rank)
 from ranked h join public.instagram_conversations c on c.id=h.id
 join public.instagram_contacts t on t.id=c.contact_id and t.org_id=c.org_id
 where c.org_id=public.current_org_id() and (p_account is null or c.account_id=p_account)
 and (coalesce(cardinality(p_tags),0)=0 or coalesce(c.tags,'[]'::jsonb) ?| p_tags)
 order by h.search_rank,c.last_message_at desc nulls last,c.id
 limit greatest(1,least(coalesce(p_limit,50),100)) offset greatest(0,least(coalesce(p_offset,0),10000));
$$;
revoke all on function public.instagram_search_conversations(text,uuid,text[],integer,integer) from public,anon;
grant execute on function public.instagram_search_conversations(text,uuid,text[],integer,integer) to authenticated,service_role;

create or replace function public.instagram_like_message(p_message uuid,p_liked boolean) returns jsonb
language plpgsql security definer set search_path=public as $$
declare target public.instagram_messages%rowtype; org uuid:=public.current_org_id(); likes jsonb; name text; capacity jsonb; page uuid;
begin
 if org is null or auth.uid() is null then raise exception 'ورود به سازمان لازم است.'; end if;
 select * into target from public.instagram_messages where id=p_message and org_id=org for update;
 if not found or not public.kalam_can_access_instagram_conversation(target.conversation_id,org) then raise exception 'دسترسی به پیام ندارید.'; end if;
 select account_id into page from public.instagram_conversations where id=target.conversation_id and org_id=org;
 capacity:=public.instagram_connection_capacity(org);
 if coalesce((capacity->>'enabled')::boolean,false) is not true or coalesce((capacity->>'readonly')::boolean,true) then raise exception 'این گفتگو فقط خواندنی است.'; end if;
 if coalesce((capacity->>'unlimited')::boolean,false) is not true and not exists(
  select 1 from (select id,row_number() over(order by created_at,id) slot from public.instagram_accounts where org_id=org and is_active) a
  where a.id=page and a.slot<=coalesce((capacity->>'total')::integer,0)
 ) then raise exception 'اعتبار اتصال پایان یافته است.'; end if;
 select full_name into name from public.profiles where id=auth.uid() and org_id=org;
 likes:=coalesce(target.metadata->'likes','{}');
 if p_liked then likes:=likes||jsonb_build_object(auth.uid()::text,jsonb_build_object('user_name',coalesce(name,'کاربر سازمان'),'liked_at',now()));
 else likes:=likes-auth.uid()::text; end if;
 update public.instagram_messages set metadata=coalesce(metadata,'{}')||jsonb_build_object('likes',likes) where id=target.id and org_id=org;
 return jsonb_build_object('liked',p_liked,'count',(select count(*) from jsonb_object_keys(likes)));
end; $$;
revoke all on function public.instagram_like_message(uuid,boolean) from public,anon;
grant execute on function public.instagram_like_message(uuid,boolean) to authenticated;

create or replace function public.instagram_queue_record_media() returns trigger
language plpgsql security definer set search_path=public as $$
declare item jsonb:=to_jsonb(new); old_item jsonb:=case when tg_op='UPDATE' then to_jsonb(old) else '{}' end;
 source text; kind text; field text; account uuid; conversation uuid; suffix text;
begin
 account:=case when tg_table_name='instagram_accounts' then new.id else (item->>'account_id')::uuid end;
 if tg_table_name='instagram_messages' then
  select c.account_id into account from public.instagram_conversations c where c.id=new.conversation_id and c.org_id=new.org_id;
 end if;
 conversation:=case when tg_table_name='instagram_messages' then (item->>'conversation_id')::uuid
  when tg_table_name='instagram_interaction_events' then nullif(item->>'conversation_id','')::uuid else null end;
 for field,kind in select * from (values
  ('profile_photo_url',case when tg_table_name='instagram_accounts' then 'account_avatar' else 'contact_avatar' end),
  ('thumbnail_url','post_preview'),('media_url','post_media'),
  ('attachment_url','message_attachment'),('attachment_thumbnail_url','message_thumbnail'),('media_thumbnail_url','interaction_preview')
 ) fields(field,kind) loop
  source:=item->>field;
  if nullif(source,'') is null or (tg_op='UPDATE' and source is not distinct from old_item->>field) then continue; end if;
  if source !~ '^https://([a-zA-Z0-9-]+\.)*(cdninstagram\.com|fbcdn\.net|fbsbx\.com|sendbox\.chat|boxapi\.ir)/' then continue; end if;
  if kind in ('message_attachment','message_thumbnail') and conversation is null then continue; end if;
  if kind='post_media' and coalesce(item->>'media_type','') not in ('VIDEO','video','reel') then
   if nullif(item->>'thumbnail_url','') is not null then continue; end if;
   kind:='post_preview';
  end if;
  perform public.instagram_enqueue_media_cache(new.org_id,account,conversation,new.id,kind,kind||':'||new.id::text||':main',source);
 end loop;
 return new;
end; $$;
revoke all on function public.instagram_queue_record_media() from public,anon,authenticated;
drop trigger if exists instagram_queue_record_media on public.instagram_accounts;
create trigger instagram_queue_record_media after insert or update of profile_photo_url on public.instagram_accounts for each row execute function public.instagram_queue_record_media();
drop trigger if exists instagram_queue_record_media on public.instagram_contacts;
create trigger instagram_queue_record_media after insert or update of profile_photo_url on public.instagram_contacts for each row execute function public.instagram_queue_record_media();
drop trigger if exists instagram_queue_record_media on public.instagram_social_media;
create trigger instagram_queue_record_media after insert or update of media_url,thumbnail_url on public.instagram_social_media for each row execute function public.instagram_queue_record_media();
drop trigger if exists instagram_queue_record_media on public.instagram_messages;
create trigger instagram_queue_record_media after insert or update of attachment_url,attachment_thumbnail_url on public.instagram_messages for each row execute function public.instagram_queue_record_media();
drop trigger if exists instagram_queue_record_media on public.instagram_interaction_events;
create trigger instagram_queue_record_media after insert or update of media_thumbnail_url on public.instagram_interaction_events for each row execute function public.instagram_queue_record_media();


-- Transport projections keep native reply and forward references without
-- replaying any incoming message or adding a second send path.
create or replace function public.instagram_message_presentation_metadata() returns trigger
language plpgsql security definer set search_path=public as $$
declare mid text; job jsonb; account uuid;
begin
 mid:=coalesce(new.provider_payload->'reply_to'->>'mid',new.provider_payload->'message'->'reply_to'->>'mid');
 if mid is not null then
  select id into new.reply_to_message_id from public.instagram_messages where org_id=new.org_id and conversation_id=new.conversation_id and provider_message_id=mid limit 1;
 end if;
 if new.direction='outbound' then
  select c.account_id into account from public.instagram_conversations c where c.id=new.conversation_id and c.org_id=new.org_id;
  select j.payload into job from public.instagram_outbound_jobs j where j.org_id=new.org_id and j.account_id=account
   and (j.provider_result->'data'->>'message_id'=new.provider_message_id or 'outbound:'||j.id::text=new.provider_message_id) limit 1;
  if job?'__forwarded_from' then new.metadata:=coalesce(new.metadata,'{}')||jsonb_build_object('forwarded_from',job->'__forwarded_from'); end if;
  if mid is null and job->'reply_to'->>'mid' is not null then
   select id into new.reply_to_message_id from public.instagram_messages where org_id=new.org_id and conversation_id=new.conversation_id and provider_message_id=job->'reply_to'->>'mid' limit 1;
  end if;
 end if;
 return new;
end; $$;
drop trigger if exists instagram_message_presentation_metadata on public.instagram_messages;
create trigger instagram_message_presentation_metadata before insert on public.instagram_messages for each row execute function public.instagram_message_presentation_metadata();
revoke all on function public.instagram_message_presentation_metadata() from public,anon,authenticated;

-- A local like is not another Instagram message. Keep the existing projection
-- for real message edits, while excluding local presentation-only metadata.
drop trigger if exists instagram_message_bridge_projection on public.instagram_messages;
create trigger instagram_message_bridge_projection after insert or update of content_text,attachment_url,attachment_thumbnail_url,
 shared_permalink,shared_media_type,provider_payload,direction,source_app on public.instagram_messages
 for each row execute function public.instagram_bridge_projection();

notify pgrst,'reload schema';
commit;
