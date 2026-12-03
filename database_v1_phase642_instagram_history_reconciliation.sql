begin;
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
