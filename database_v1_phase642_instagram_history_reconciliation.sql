begin;
create or replace function public.instagram_claim_story_media(p_org uuid,p_account uuid) returns boolean
language plpgsql security definer set search_path=public as $$begin
 update public.instagram_accounts set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{story_media_requested_at}',to_jsonb(now()))
 where org_id=p_org and id=p_account and is_active
 and (settings->>'story_media_requested_at' is null or (settings->>'story_media_requested_at')::timestamptz<now()-interval '5 minutes');
 return found;
end;$$;
revoke all on function public.instagram_claim_story_media(uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_story_media(uuid,uuid) to service_role;
create or replace function public.instagram_claim_message_details(p_org uuid,p_conversation uuid,p_mid text,p_explicit boolean default false) returns boolean
language plpgsql security definer set search_path=public as $$begin
 update public.instagram_messages set metadata=jsonb_set(metadata,'{history_detail_requested_at}',to_jsonb(now()))
 where org_id=p_org and conversation_id=p_conversation and provider_message_id=p_mid
 and (metadata->>'history_detail_requested_at' is null or (metadata->>'history_detail_requested_at')::timestamptz<now()-case when p_explicit then interval '1 minute' else interval '6 hours' end);
 return found;
end;$$;
revoke all on function public.instagram_claim_message_details(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.instagram_claim_message_details(uuid,uuid,text,boolean) to service_role;
-- A provider queue acknowledgement has no Instagram MID. Reconcile the later
-- history MID with its single unambiguous local send, retaining the local ID.
create or replace function public.instagram_import_history(p_org uuid,p_conversation uuid,p_messages jsonb) returns integer
language plpgsql security definer set search_path=public as $$
declare m public.instagram_messages; latest public.instagram_messages; local_id uuid; native_id uuid; candidates integer; native_candidates integer; inserted integer:=0; affected integer; old_mid text;
begin
 if p_org is null or jsonb_typeof(p_messages) is distinct from 'array' or jsonb_array_length(p_messages)>100 then raise exception 'تاریخچه معتبر نیست.';end if;
 perform 1 from public.instagram_conversations where org_id=p_org and id=p_conversation for update;
 if not found then raise exception 'گفتگو در سازمان پیدا نشد.';end if;
 for m in select * from jsonb_populate_recordset(null::public.instagram_messages,p_messages) loop
  if m.provider_message_id is null or m.created_at is null or m.direction not in ('inbound','outbound') then continue;end if;
  local_id:=null;native_id:=null;
  if m.direction='outbound' and nullif(btrim(m.content_text),'') is not null and m.message_type='text'
   and m.attachment_url is null and m.shared_permalink is null and m.provider_message_id not like 'outbound:%'
   and (select count(*) from jsonb_populate_recordset(null::public.instagram_messages,p_messages) x
    where x.direction='outbound' and x.content_text=m.content_text and x.message_type='text'
    and x.created_at between m.created_at-interval '3 seconds' and m.created_at+interval '3 seconds')=1 then
   select count(*),(array_agg(id))[1] into candidates,local_id from public.instagram_messages
    where org_id=p_org and conversation_id=p_conversation and direction='outbound' and source_app in ('tazesystem','studio')
    and provider_message_id like 'outbound:%' and message_type='text' and content_text=m.content_text
    and attachment_url is null and shared_permalink is null and coalesce(provider_payload->'generic_template','null'::jsonb)='null'::jsonb
    and coalesce(provider_payload->'instagram_images','null'::jsonb) in ('null'::jsonb,'[]'::jsonb)
    and created_at between m.created_at-interval '3 seconds' and m.created_at+interval '3 seconds';
   select count(*),(array_agg(id))[1] into native_candidates,native_id from public.instagram_messages
    where org_id=p_org and conversation_id=p_conversation and direction='outbound' and source_app='instagram'
    and content_text=m.content_text and message_type='text'
    and created_at between m.created_at-interval '3 seconds' and m.created_at+interval '3 seconds';
   if candidates=1 and native_candidates<=1 and (native_id is null or exists(select 1 from public.instagram_messages where id=native_id and provider_message_id=m.provider_message_id)) then
    select provider_message_id into old_mid from public.instagram_messages where id=local_id and org_id=p_org for update;
    if native_id is not null then
     update public.instagram_messages set reply_to_message_id=local_id where org_id=p_org and conversation_id=p_conversation and reply_to_message_id=native_id;
     delete from public.instagram_messages where id=native_id and org_id=p_org and conversation_id=p_conversation and metadata->>'historical'='true';
     -- Never merge a second live send with only textual evidence.
     if found is false then local_id:=null;end if;
    end if;
    if local_id is not null then
     update public.instagram_messages set provider_message_id=m.provider_message_id,
      metadata=metadata||jsonb_build_object('provider_alias',old_mid,'history_reconciled',true)
      where org_id=p_org and conversation_id=p_conversation and id=local_id;
     update public.instagram_outbound_jobs set provider_result=jsonb_set(coalesce(provider_result,'{}'::jsonb),'{data}',coalesce(provider_result->'data','{}'::jsonb)||jsonb_build_object('message_id',m.provider_message_id))
      where org_id=p_org and 'outbound:'||id::text=old_mid and status='succeeded';
     continue;
    end if;
   end if;
  end if;
  insert into public.instagram_messages(org_id,conversation_id,provider_message_id,direction,source_app,content_text,message_type,
   attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,story_interaction_type,metadata,provider_payload,delivery_status,created_at)
  values(p_org,p_conversation,m.provider_message_id,m.direction,case when m.direction='outbound' then 'instagram' else null end,m.content_text,m.message_type,
   m.attachment_url,m.attachment_thumbnail_url,m.shared_permalink,m.shared_media_type,m.story_interaction_type,
   coalesce(m.metadata,'{}'::jsonb)||'{"historical":true}',m.provider_payload,m.delivery_status,m.created_at)
  on conflict(conversation_id,provider_message_id) do update set
   content_text=coalesce(nullif(public.instagram_messages.content_text,''),excluded.content_text),
   attachment_url=coalesce(public.instagram_messages.attachment_url,excluded.attachment_url),
   attachment_thumbnail_url=coalesce(public.instagram_messages.attachment_thumbnail_url,excluded.attachment_thumbnail_url),
   shared_permalink=coalesce(public.instagram_messages.shared_permalink,excluded.shared_permalink),
   shared_media_type=coalesce(public.instagram_messages.shared_media_type,excluded.shared_media_type),
   story_interaction_type=coalesce(public.instagram_messages.story_interaction_type,excluded.story_interaction_type),
   message_type=case when public.instagram_messages.message_type='text' and excluded.message_type<>'text' then excluded.message_type else public.instagram_messages.message_type end,
   provider_payload=case when public.instagram_messages.metadata->>'historical'='true' then excluded.provider_payload else public.instagram_messages.provider_payload end
   where public.instagram_messages.org_id=p_org and public.instagram_messages.metadata->>'historical'='true';
  get diagnostics affected=row_count;inserted:=inserted+affected;
 end loop;
 select * into latest from public.instagram_messages where org_id=p_org and conversation_id=p_conversation order by created_at desc,id desc limit 1;
 update public.instagram_conversations set history_synced_at=now(),history_error=null,
  last_message_at=coalesce(latest.created_at,last_message_at),
  last_message_preview=case when latest.id is null then last_message_preview else coalesce(nullif(latest.content_text,''),case latest.message_type when 'image' then 'تصویر' when 'video' then 'ویدیو' when 'audio' then 'پیام صوتی' when 'share' then 'محتوای اینستاگرام' when 'file' then 'فایل' else 'پیام بدون متن قابل دریافت' end) end
  where id=p_conversation and org_id=p_org;
 return inserted;
end;$$;
revoke all on function public.instagram_import_history(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_import_history(uuid,uuid,jsonb) to service_role;

-- Preserve valid S3 copies; a renewed provider URL can retry an expired asset.
CREATE OR REPLACE FUNCTION public.instagram_enqueue_media_cache(p_org uuid, p_account uuid, p_conversation uuid, p_source_record uuid, p_source_kind text, p_source_key text, p_source_url text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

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

 attempts=case when instagram_media_cache.source_url is distinct from excluded.source_url then 0 else instagram_media_cache.attempts end,
 retry_after=case when instagram_media_cache.source_url is distinct from excluded.source_url then now() else instagram_media_cache.retry_after end,
 locked_at=case when instagram_media_cache.source_url is distinct from excluded.source_url then null else instagram_media_cache.locked_at end,
 last_error_code=case when instagram_media_cache.source_url is distinct from excluded.source_url then null else instagram_media_cache.last_error_code end,
 status=case when instagram_media_cache.source_url is distinct from excluded.source_url
 and (instagram_media_cache.source_kind in ('account_avatar','contact_avatar') or instagram_media_cache.status<>'ready') then 'pending'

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

-- A story remains a story for workflows; its video still enters the media cache.
CREATE OR REPLACE FUNCTION public.instagram_queue_record_media() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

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

  if kind='post_media' and coalesce(item->>'media_type','') not in ('VIDEO','video','reel')
 and coalesce(item#>>'{provider_payload,media_type}','') not in ('VIDEO','video') then

   if nullif(item->>'thumbnail_url','') is not null then continue; end if;

   kind:='post_preview';

  end if;

  perform public.instagram_enqueue_media_cache(new.org_id,account,conversation,new.id,kind,kind||':'||new.id::text||':main',source);

 end loop;

 return new;

end; $$;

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
 where c.org_id=public.current_org_id()
 and exists(select 1 from public.instagram_messages dm where dm.org_id=c.org_id and dm.conversation_id=c.id)
 and (p_account is null or c.account_id=p_account)
 and (coalesce(cardinality(p_tags),0)=0 or coalesce(c.tags,'[]'::jsonb) ?| p_tags)
 order by h.search_rank,c.last_message_at desc nulls last,c.id
 limit greatest(1,least(coalesce(p_limit,50),100)) offset greatest(0,least(coalesce(p_offset,0),10000));
$$;
notify pgrst,'reload schema';
commit;
