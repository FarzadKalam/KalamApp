-- Keep writes available while adding the two missing inbox lookup paths.
-- Run outside a transaction because these indexes are concurrent.
create index concurrently if not exists idx_instagram_conversations_org_activity
 on public.instagram_conversations(org_id,last_message_at desc nulls last,id);
create index concurrently if not exists idx_instagram_conversations_org_contact
 on public.instagram_conversations(org_id,contact_id,id);

-- Invoker rights and all existing RLS policies remain in force. In particular,
-- page first: contact hydration and unread counts run only for the requested page.
create or replace function public.instagram_search_conversations(
 p_query text default '',p_account uuid default null,p_tags text[] default '{}',
 p_offset integer default 0,p_limit integer default 50
) returns setof jsonb language plpgsql stable security invoker set search_path=public as $$
declare
 v_org uuid:=public.current_org_id();
 v_query text:=left(lower(btrim(coalesce(p_query,''))),150);
 v_pattern text;
 v_limit integer:=greatest(1,least(coalesce(p_limit,50),100));
 v_offset integer:=greatest(0,least(coalesce(p_offset,0),10000));
begin
 if v_org is null or auth.uid() is null then return;end if;
 if v_query='' then
  return query
  with page as materialized (
   select c.* from public.instagram_conversations c
   where c.org_id=v_org and (p_account is null or c.account_id=p_account)
    and (coalesce(cardinality(p_tags),0)=0 or coalesce(c.tags,'[]'::jsonb) ?| p_tags)
    and exists(select 1 from public.instagram_messages m where m.org_id=v_org and m.conversation_id=c.id)
    and exists(select 1 from public.instagram_contacts t where t.org_id=v_org and t.id=c.contact_id)
   order by c.last_message_at desc nulls last,c.id limit v_limit offset v_offset
  )
  select to_jsonb(c)||jsonb_build_object('contacts',(
    select jsonb_build_object('username',t.username,'display_name',t.display_name,'profile_photo_url',t.profile_photo_url)
    from public.instagram_contacts t where t.org_id=v_org and t.id=c.contact_id
   ),'search_rank',0)||public.instagram_unread_state(c.id)
  from page c order by c.last_message_at desc nulls last,c.id;
  return;
 end if;
 v_pattern:='%'||replace(replace(replace(v_query,'\','\\'),'%','\%'),'_','\_')||'%';
 return query
 with hits as (
  select c.id,1 rank from public.instagram_contacts t join public.instagram_conversations c on c.contact_id=t.id and c.org_id=t.org_id
   where t.org_id=v_org and t.username ilike v_pattern
  union all
  select c.id,2 from public.instagram_contacts t join public.instagram_conversations c on c.contact_id=t.id and c.org_id=t.org_id
   where t.org_id=v_org and t.display_name ilike v_pattern
  union all
  select l.conversation_id,3 from public.instagram_conversation_links l
   left join public.customers customer on l.target_module_id='customers' and customer.id=l.target_record_id and customer.org_id=l.org_id
   left join public.marketing_leads lead on l.target_module_id='marketing_leads' and lead.id=l.target_record_id and lead.org_id=l.org_id
   where l.org_id=v_org and concat_ws(' ',customer.full_name,customer.business_name,lead.name) ilike v_pattern
  union all
  select m.conversation_id,4 from public.instagram_messages m where m.org_id=v_org and m.content_text ilike v_pattern
 ), ranked as (select id,min(rank) search_rank from hits group by id),
 page as materialized (
  select c.*,h.search_rank from ranked h join public.instagram_conversations c on c.id=h.id
  where c.org_id=v_org and (p_account is null or c.account_id=p_account)
   and (coalesce(cardinality(p_tags),0)=0 or coalesce(c.tags,'[]'::jsonb) ?| p_tags)
   and exists(select 1 from public.instagram_messages m where m.org_id=v_org and m.conversation_id=c.id)
   and exists(select 1 from public.instagram_contacts t where t.org_id=v_org and t.id=c.contact_id)
  order by h.search_rank,c.last_message_at desc nulls last,c.id limit v_limit offset v_offset
 )
 select (to_jsonb(c)-'search_rank')||jsonb_build_object('contacts',(
   select jsonb_build_object('username',t.username,'display_name',t.display_name,'profile_photo_url',t.profile_photo_url)
   from public.instagram_contacts t where t.org_id=v_org and t.id=c.contact_id
  ),'search_rank',c.search_rank)||public.instagram_unread_state(c.id)
 from page c order by c.search_rank,c.last_message_at desc nulls last,c.id;
end;
$$;
revoke all on function public.instagram_search_conversations(text,uuid,text[],integer,integer) from public,anon;
grant execute on function public.instagram_search_conversations(text,uuid,text[],integer,integer) to authenticated,service_role;

create or replace function public.instagram_identity_links(p_conversation uuid)
returns table(id uuid,target_module_id text,target_record_id uuid)
language plpgsql stable security invoker set search_path=public as $$
declare v_org uuid:=public.current_org_id();v_contact uuid;v_username text;v_contacts uuid[];
begin
 if v_org is null or auth.uid() is null then return;end if;
 -- No links is the common case; avoid visiting every conversation/contact.
 if not exists(select 1 from public.instagram_conversation_links l where l.org_id=v_org) then return;end if;
 select c.contact_id into v_contact from public.instagram_conversations c where c.id=p_conversation and c.org_id=v_org;
 if not found then return;end if;
 select lower(nullif(btrim(t.username),'')) into v_username from public.instagram_contacts t where t.id=v_contact and t.org_id=v_org;
 if not found then return;end if;
 if v_username is not null then
  select array_agg(t.id) into v_contacts from public.instagram_contacts t where t.org_id=v_org and lower(t.username)=v_username;
 end if;
 return query
 with candidates as materialized (
  select c.id from public.instagram_conversations c
  where c.org_id=v_org and (c.id=p_conversation or c.contact_id=any(v_contacts))
 )
 select distinct on(l.target_module_id,l.target_record_id) l.id,l.target_module_id,l.target_record_id
 from candidates c join public.instagram_conversation_links l on l.conversation_id=c.id and l.org_id=v_org
 order by l.target_module_id,l.target_record_id,l.created_at,l.id;
end;
$$;
revoke all on function public.instagram_identity_links(uuid) from public,anon;
grant execute on function public.instagram_identity_links(uuid) to authenticated,service_role;
notify pgrst,'reload schema';
