begin;
alter table public.instagram_conversations add column if not exists provider_conversation_id text;
alter table public.instagram_conversations add column if not exists history_requested_at timestamptz;
alter table public.instagram_conversations add column if not exists history_synced_at timestamptz;
alter table public.instagram_conversations add column if not exists history_error text;
create index if not exists instagram_provider_conversation on public.instagram_conversations(org_id,account_id,provider_conversation_id) where provider_conversation_id is not null;

create or replace function public.instagram_claim_history(p_org uuid,p_conversation uuid) returns boolean
language plpgsql security definer set search_path=public as $$begin
 update public.instagram_conversations set history_requested_at=now(),history_error=null
 where org_id=p_org and id=p_conversation and (history_requested_at is null or history_requested_at<now()-interval '5 minutes');
 return found;
end;$$;
revoke all on function public.instagram_claim_history(uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_history(uuid,uuid) to service_role;

create or replace function public.instagram_import_history(p_org uuid,p_conversation uuid,p_messages jsonb) returns integer
language plpgsql security definer set search_path=public as $$
declare inserted integer;
begin
 if jsonb_typeof(p_messages) is distinct from 'array' or jsonb_array_length(p_messages)>100
  or not exists(select 1 from public.instagram_conversations where org_id=p_org and id=p_conversation) then raise exception 'تاریخچه معتبر نیست.';end if;
 insert into public.instagram_messages(org_id,conversation_id,provider_message_id,direction,source_app,content_text,message_type,
  attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,story_interaction_type,metadata,provider_payload,delivery_status,created_at)
 select p_org,p_conversation,m.provider_message_id,m.direction,case when m.direction='outbound' then 'instagram' else null end,m.content_text,m.message_type,
  m.attachment_url,m.attachment_thumbnail_url,m.shared_permalink,m.shared_media_type,m.story_interaction_type,'{"historical":true}',m.provider_payload,m.delivery_status,m.created_at
 from jsonb_populate_recordset(null::public.instagram_messages,p_messages) m
 where m.provider_message_id is not null and m.created_at is not null and m.direction in ('inbound','outbound')
 on conflict(conversation_id,provider_message_id) do nothing;
 get diagnostics inserted=row_count;
 update public.instagram_conversations set history_synced_at=now(),history_error=null where id=p_conversation and org_id=p_org;
 return inserted;
end;$$;
revoke all on function public.instagram_import_history(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_import_history(uuid,uuid,jsonb) to service_role;

-- Imported history is presentation data. It must never replay Studio or extend
-- the eligible reply window. Keep the existing projection for live messages.
-- Trigger functions cannot call each other. Gate the existing trigger instead.
drop trigger if exists instagram_message_bridge_projection on public.instagram_messages;
create trigger instagram_message_bridge_projection after insert or update of content_text,attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,provider_payload,direction,source_app
 on public.instagram_messages for each row when(coalesce(new.metadata->>'historical','false')<>'true') execute function public.instagram_bridge_projection();
notify pgrst,'reload schema';
commit;
