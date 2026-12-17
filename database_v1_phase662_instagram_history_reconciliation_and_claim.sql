-- Phase 662: Reduce Instagram history claim cooldown (5m -> 30s) so opening a conversation
-- reliably fetches recent messages sent from Instagram, and widen outbound reconciliation window (3s -> 15s).

CREATE OR REPLACE FUNCTION public.instagram_claim_history(p_org uuid, p_conversation uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$begin
 update public.instagram_conversations set history_requested_at=now(),history_error=null
 where org_id=p_org and id=p_conversation and (history_requested_at is null or history_requested_at<now()-interval '30 seconds');
 return found;
end;$function$;

CREATE OR REPLACE FUNCTION public.instagram_import_history(p_org uuid, p_conversation uuid, p_messages jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and x.created_at between m.created_at-interval '15 seconds' and m.created_at+interval '15 seconds')=1 then
   select count(*),(array_agg(id))[1] into candidates,local_id from public.instagram_messages
    where org_id=p_org and conversation_id=p_conversation and direction='outbound' and source_app in ('tazesystem','studio')
    and provider_message_id like 'outbound:%' and message_type='text' and content_text=m.content_text
    and attachment_url is null and shared_permalink is null and coalesce(provider_payload->'generic_template','null'::jsonb)='null'::jsonb
    and coalesce(provider_payload->'instagram_images','null'::jsonb) in ('null'::jsonb,'[]'::jsonb)
    and created_at between m.created_at-interval '15 seconds' and m.created_at+interval '15 seconds';
   select count(*),(array_agg(id))[1] into native_candidates,native_id from public.instagram_messages
    where org_id=p_org and conversation_id=p_conversation and direction='outbound' and source_app='instagram'
    and content_text=m.content_text and message_type='text'
    and created_at between m.created_at-interval '15 seconds' and m.created_at+interval '15 seconds';
   if candidates=1 and native_candidates<=1 and (native_id is null or exists(select 1 from public.instagram_messages where id=native_id and provider_message_id=m.provider_message_id)) then
    select provider_message_id into old_mid from public.instagram_messages where id=local_id and org_id=p_org for update;
    if native_id is not null then
     update public.instagram_messages set reply_to_message_id=local_id where org_id=p_org and conversation_id=p_conversation and reply_to_message_id=native_id;
     delete from public.instagram_messages where id=native_id and org_id=p_org and conversation_id=p_conversation and metadata->>'historical'='true';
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
end;$function$;
