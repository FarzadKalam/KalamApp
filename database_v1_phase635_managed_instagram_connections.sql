-- اتصال مرکزی؛ کلیدها فقط از Edge و service_role قابل خواندن هستند.
begin;
alter table public.instagram_providers add column if not exists is_central boolean not null default false;
alter table public.instagram_providers add column if not exists central_provider_id uuid references public.instagram_providers(id) on delete restrict;
alter table public.instagram_providers add column if not exists wallet_token_encrypted text not null default '';
alter table public.instagram_providers add column if not exists signature_secret_encrypted text not null default '';
alter table public.instagram_providers add column if not exists capacity_operation jsonb;
alter table public.instagram_providers add column if not exists health jsonb not null default '{}';
create unique index if not exists instagram_managed_provider_org on public.instagram_providers(org_id,central_provider_id) where central_provider_id is not null;
alter table public.instagram_accounts add column if not exists central_provider_id uuid references public.instagram_providers(id) on delete restrict;
create unique index if not exists instagram_central_account_owner on public.instagram_accounts(central_provider_id,provider_account_id) where central_provider_id is not null;
alter table public.instagram_messages add column if not exists source_app text;
alter table public.instagram_comments add column if not exists source_app text;

create table if not exists public.instagram_connection_sessions (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
 created_by uuid not null references public.profiles(id), central_provider_id uuid not null references public.instagram_providers(id),
 status text not null default 'reserved' check(status in ('reserved','ready','completed','failed')),
 expires_at timestamptz not null default now()+interval '15 minutes',
 account_id uuid references public.instagram_accounts(id), created_at timestamptz not null default now()
);
create index if not exists instagram_sessions_org_expiry on public.instagram_connection_sessions(org_id,expires_at) where status in ('reserved','ready');
create index if not exists instagram_sessions_central_expiry on public.instagram_connection_sessions(central_provider_id,expires_at);
alter table public.instagram_connection_sessions enable row level security;
-- No browser grants: even the OAuth nonce is returned through a checked Edge action only.
revoke all on public.instagram_connection_sessions from public,anon,authenticated;
grant all on public.instagram_connection_sessions to service_role;

create table if not exists public.instagram_bridge_clients (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
 name text not null, token_hash text not null unique, is_active boolean not null default true,
 created_at timestamptz not null default now()
);
create index if not exists instagram_bridge_clients_org on public.instagram_bridge_clients(org_id);
alter table public.instagram_bridge_clients enable row level security;
revoke all on public.instagram_bridge_clients from public,anon,authenticated;
grant all on public.instagram_bridge_clients to service_role;
create table if not exists public.instagram_bridge_accounts (
 org_id uuid not null references public.organizations(id), client_id uuid not null references public.instagram_bridge_clients(id) on delete cascade,
 account_id uuid not null references public.instagram_accounts(id) on delete cascade,
 primary key(client_id,account_id)
);
create index if not exists instagram_bridge_accounts_org on public.instagram_bridge_accounts(org_id,account_id);
alter table public.instagram_bridge_accounts enable row level security;
revoke all on public.instagram_bridge_accounts from public,anon,authenticated;
grant all on public.instagram_bridge_accounts to service_role;

-- Reuse the outbound queue for both apps and all provider operations.
alter table public.instagram_outbound_jobs drop constraint if exists instagram_outbound_jobs_job_type_check;
alter table public.instagram_outbound_jobs add constraint instagram_outbound_jobs_job_type_check
 check(job_type in ('send_message','send_generic_template','send_attachment','send_image','private_reply','reply_comment'));
alter table public.instagram_outbound_jobs add column if not exists source_app text not null default 'tazesystem';
alter table public.instagram_outbound_jobs add column if not exists provider_result jsonb;
alter table public.instagram_outbound_jobs add column if not exists request_started_at timestamptz;
alter table public.instagram_outbound_jobs add column if not exists projected_at timestamptz;
create index if not exists instagram_outbound_account_order on public.instagram_outbound_jobs(org_id,account_id,created_at);

create or replace function public.instagram_connection_capacity(p_org_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare unlimited boolean; enabled boolean; total integer; used integer; reserved integer; included integer; extras integer; readonly boolean;
begin
 if p_org_id is null then raise exception 'سازمان مشخص نیست.'; end if;
 unlimited:=public.org_is_saas_admin(p_org_id);
 enabled:=unlimited or public.org_has_plan_feature(p_org_id,'instagram_inbox',false);
 select coalesce(s.billing_readonly,false),greatest(0,coalesce((p.included_quotas->>'instagram_accounts')::integer,0))
 into readonly,included from public.saas_org_settings s left join public.saas_plans p on lower(p.code)=lower(s.plan_code) where s.org_id=p_org_id;
 select coalesce(sum(quantity),0)::integer into extras from public.saas_org_entitlements
 where org_id=p_org_id and item_kind='quota' and entitlement_code='instagram_accounts' and state='enabled' and (expires_at is null or expires_at>now());
 -- One base page belongs to the enabled feature (plan OR bundle), never twice.
 total:=case when enabled then greatest(1,coalesce(included,0))+extras else 0 end;
 select count(*) into used from public.instagram_accounts where org_id=p_org_id and is_active;
 select count(*) into reserved from public.instagram_connection_sessions where org_id=p_org_id and status in ('reserved','ready') and expires_at>now();
 return jsonb_build_object('unlimited',unlimited,'enabled',enabled,'readonly',coalesce(readonly,false) and not unlimited,
 'total',case when unlimited then null else total end,'used',used,'reserved',reserved,
 'available',case when unlimited then null else greatest(0,total-used-reserved) end);
end; $$;
revoke all on function public.instagram_connection_capacity(uuid) from public,anon,authenticated;
grant execute on function public.instagram_connection_capacity(uuid) to service_role;
create or replace function public.get_current_instagram_capacity() returns jsonb
language sql stable security definer set search_path=public as $$ select public.instagram_connection_capacity(public.current_org_id()) $$;
revoke all on function public.get_current_instagram_capacity() from public,anon;
grant execute on function public.get_current_instagram_capacity() to authenticated,service_role;

create or replace function public.instagram_reserve_connection(p_org_id uuid,p_user_id uuid,p_central_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare capacity jsonb; result public.instagram_connection_sessions;
begin
 perform pg_advisory_xact_lock(hashtextextended('instagram-org:'||p_org_id::text,0));
 capacity:=public.instagram_connection_capacity(p_org_id);
 if not (capacity->>'enabled')::boolean or (capacity->>'readonly')::boolean then raise exception 'ابتدا دسترسی اینستاگرام سازمان را فعال یا تمدید کنید.'; end if;
 if not (capacity->>'unlimited')::boolean and (capacity->>'available')::integer<1 then raise exception 'ظرفیت اتصال تکمیل است؛ پیج اضافه تهیه کنید.'; end if;
 perform 1 from public.instagram_providers where id=p_central_id and is_central and is_active;
 if not found then raise exception 'سرویس مرکزی آماده نیست.'; end if;
 insert into public.instagram_connection_sessions(org_id,created_by,central_provider_id) values(p_org_id,p_user_id,p_central_id) returning * into result;
 return to_jsonb(result);
end; $$;
revoke all on function public.instagram_reserve_connection(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_reserve_connection(uuid,uuid,uuid) to service_role;

create or replace function public.instagram_finish_connection(p_session uuid,p_org_id uuid,p_user_id uuid,p_account jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare s public.instagram_connection_sessions; binding uuid; result uuid; capacity jsonb; binding_name text; ordinal integer:=1;
begin
 perform pg_advisory_xact_lock(hashtextextended('instagram-org:'||p_org_id::text,0));
 select * into s from public.instagram_connection_sessions where id=p_session and org_id=p_org_id and created_by=p_user_id for update;
 if s.id is null then raise exception 'درخواست اتصال معتبر نیست.'; end if;
 if s.status='completed' then return s.account_id; end if;
 if s.status<>'ready' or s.expires_at<=now() then raise exception 'درخواست اتصال منقضی شده است.'; end if;
 capacity:=public.instagram_connection_capacity(p_org_id);
 if not (capacity->>'enabled')::boolean or (capacity->>'readonly')::boolean then raise exception 'دسترسی اینستاگرام فعال نیست.'; end if;
 if not (capacity->>'unlimited')::boolean and (capacity->>'used')::integer >= (capacity->>'total')::integer then raise exception 'ظرفیت اتصال تکمیل است.'; end if;
 if nullif(p_account->>'id','') is null then raise exception 'اطلاعات پیج کامل نیست.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('instagram-page:'||s.central_provider_id::text||':'||(p_account->>'id'),0));
 select id into result from public.instagram_accounts where central_provider_id=s.central_provider_id and provider_account_id=p_account->>'id' and org_id<>p_org_id;
 if found then raise exception 'این پیج به سازمان دیگری متصل است.'; end if;
 binding_name:='اتصال مدیریت‌شدهٔ اینستاگرام';
 while exists(select 1 from public.instagram_providers where org_id=p_org_id and name=binding_name and central_provider_id is distinct from s.central_provider_id) loop
  ordinal:=ordinal+1; binding_name:='اتصال مدیریت‌شدهٔ اینستاگرام '||ordinal::text;
 end loop;
 insert into public.instagram_providers(org_id,central_provider_id,name,is_active)
 values(p_org_id,s.central_provider_id,binding_name,true)
 on conflict(org_id,central_provider_id) where central_provider_id is not null do update set is_active=true returning id into binding;
 insert into public.instagram_accounts(org_id,provider_id,central_provider_id,provider_account_id,instagram_user_id,username,profile_photo_url,is_active,last_synced_at)
 values(p_org_id,binding,s.central_provider_id,p_account->>'id',p_account->>'instagram_user_id',p_account->>'username',p_account->>'profile_photo',true,now())
 on conflict(central_provider_id,provider_account_id) where central_provider_id is not null do update
 set username=excluded.username,profile_photo_url=excluded.profile_photo_url,is_active=true,last_synced_at=now() returning id into result;
 update public.instagram_connection_sessions set status='completed',account_id=result where id=s.id;
 return result;
end; $$;
revoke all on function public.instagram_finish_connection(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_finish_connection(uuid,uuid,uuid,jsonb) to service_role;

-- A durable lease protects purchases across concurrent Edge instances. Uncertain purchases
-- remain recorded; expiry of a lease does NOT authorize a second monetary request.
create or replace function public.instagram_lock_capacity(p_provider uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 update public.instagram_providers set capacity_operation=jsonb_build_object('token',p_token,'status','checking','at',now())
 where id=p_provider and is_central and (capacity_operation is null or capacity_operation->>'status' in ('completed','failed')
 or (capacity_operation->>'status'='checking' and (capacity_operation->>'at')::timestamptz<now()-interval '2 minutes'));
 return found;
end; $$;
revoke all on function public.instagram_lock_capacity(uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_lock_capacity(uuid,uuid) to service_role;

create or replace function public.instagram_claim_outbound(p_job uuid) returns boolean
language plpgsql security definer set search_path=public as $$
declare job public.instagram_outbound_jobs;
begin
 select * into job from public.instagram_outbound_jobs where id=p_job;
 if job.id is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('instagram-send:'||job.account_id::text,0));
 if exists(select 1 from public.instagram_outbound_jobs where account_id=job.account_id and id<>job.id
 and (status='processing' or (status='queued' and (created_at,id)<(job.created_at,job.id)))) then return false; end if;
 update public.instagram_outbound_jobs set status='processing',attempts=attempts+1,updated_at=now()
 where id=p_job and status='queued' and available_at<=now();
 return found;
end; $$;
revoke all on function public.instagram_claim_outbound(uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_outbound(uuid) to service_role;

-- Public catalog remains the existing monthly sales path. Preserve configured prices.
update public.saas_plans set included_quotas=coalesce(included_quotas,'{}')||jsonb_build_object('instagram_accounts',greatest(1,coalesce((included_quotas->>'instagram_accounts')::integer,0))),
 enabled_features=coalesce(enabled_features,'{}')||'{"instagram_inbox":true}'::jsonb
 where code in ('cloud_growth','cloud_enterprise');
insert into public.saas_catalog_items(code,title,description,item_kind,entitlement_code,quantity,price_irt,billing_cycle,is_active,is_public,sort_order)
 select 'quota:instagram_accounts','پیج اینستاگرام اضافه','اتصال یک پیج بیشتر برای یک دورهٔ ماهانه','quota','instagram_accounts',1,price_irt,'monthly',true,true,101 from public.saas_catalog_items where code='bundle:instagram_business'
 on conflict(code) do nothing;
alter table public.instagram_conversations add column if not exists last_eligible_inbound_at timestamptz;
create or replace function public.instagram_message_occurred_at(p_payload jsonb,p_created timestamptz) returns timestamptz
language plpgsql stable set search_path=public as $$
declare occurred timestamptz; raw text;
begin
 raw:=p_payload->>'timestamp';
 if raw ~ '^[0-9]+([.][0-9]+)?$' then
  occurred:=to_timestamp(raw::numeric/case when raw::numeric>100000000000 then 1000 else 1 end);
 elsif nullif(raw,'') is not null then occurred:=raw::timestamptz;
 end if;
 return least(coalesce(occurred,p_created),p_created);
exception when others then return p_created;
end; $$;
revoke all on function public.instagram_message_occurred_at(jsonb,timestamptz) from public,anon,authenticated;
-- Only persisted incoming messages open the DM window. A comment/profile/echo cannot.
update public.instagram_conversations c set last_eligible_inbound_at=s.latest
from (select conversation_id,max(public.instagram_message_occurred_at(provider_payload,created_at)) latest from public.instagram_messages where direction='inbound' group by conversation_id) s
where c.id=s.conversation_id and c.last_eligible_inbound_at is null;
alter table public.instagram_webhook_events add column if not exists bridge_seq bigint generated always as identity;
alter table public.instagram_webhook_events add column if not exists account_id uuid references public.instagram_accounts(id);
create unique index if not exists instagram_bridge_sequence on public.instagram_webhook_events(bridge_seq);
create index if not exists instagram_bridge_feed_org_account on public.instagram_webhook_events(org_id,account_id,bridge_seq) where event_type in ('bridge_message','bridge_comment','bridge_metadata');

create or replace function public.instagram_bridge_projection() returns trigger
language plpgsql security definer set search_path=public as $$
declare a public.instagram_accounts; c public.instagram_conversations; source text; occurred timestamptz;
begin
 if tg_table_name='instagram_messages' then
  select * into c from public.instagram_conversations where id=new.conversation_id and org_id=new.org_id;
  select * into a from public.instagram_accounts where id=c.account_id and org_id=new.org_id;
  if new.direction='inbound' then
   occurred:=public.instagram_message_occurred_at(new.provider_payload,new.created_at);
   update public.instagram_conversations set last_eligible_inbound_at=greatest(last_eligible_inbound_at,occurred) where id=c.id;
  end if;
  source:='bridge_message';
 else
  select * into a from public.instagram_accounts where id=new.account_id and org_id=new.org_id;
  source:='bridge_comment';
 end if;
 if a.id is null then return new; end if;
 if not exists(select 1 from public.instagram_bridge_accounts g join public.instagram_bridge_clients b on b.id=g.client_id and b.org_id=g.org_id
 where g.org_id=new.org_id and g.account_id=a.id and b.is_active) then return new; end if;
 -- Serialize bridge emissions per org, so a committed cursor cannot skip a
 -- slower transaction that allocated an earlier sequence number.
 perform pg_advisory_xact_lock(hashtextextended('instagram-bridge:'||new.org_id::text,0));
 insert into public.instagram_webhook_events(org_id,provider_id,account_id,provider_event_id,event_type,payload,processing_status,processed_at)
 values(new.org_id,a.provider_id,a.id,'bridge:'||gen_random_uuid()::text,source,
 jsonb_build_object('record',to_jsonb(new),'remote_account_id',a.provider_account_id,'instagram_user_id',a.instagram_user_id,
 'contact_id',c.contact_id,'conversation_id',c.id,
 'contact',(select jsonb_build_object('id',instagram_scoped_id,'username',username,'name',display_name,'profile_photo',profile_photo_url) from public.instagram_contacts where id=c.contact_id and org_id=new.org_id),
 'media_id',case when tg_table_name='instagram_comments' then (select provider_media_id from public.instagram_social_media where id=(to_jsonb(new)->>'media_id')::uuid and org_id=new.org_id) else null end),'processed',now());
 return new;
end; $$;
revoke all on function public.instagram_bridge_projection() from public,anon,authenticated;
drop trigger if exists instagram_message_bridge_projection on public.instagram_messages;
create trigger instagram_message_bridge_projection after insert or update on public.instagram_messages for each row execute function public.instagram_bridge_projection();
drop trigger if exists instagram_comment_bridge_projection on public.instagram_comments;
create trigger instagram_comment_bridge_projection after insert or update on public.instagram_comments for each row execute function public.instagram_bridge_projection();

create or replace function public.instagram_emit_bridge_metadata(p_org_id uuid,p_provider uuid,p_account uuid,p_envelope jsonb) returns void
language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from public.instagram_bridge_accounts g join public.instagram_bridge_clients b on b.id=g.client_id and b.org_id=g.org_id
 where g.org_id=p_org_id and g.account_id=p_account and b.is_active) then return; end if;
 perform pg_advisory_xact_lock(hashtextextended('instagram-bridge:'||p_org_id::text,0));
 insert into public.instagram_webhook_events(org_id,provider_id,account_id,provider_event_id,event_type,payload,processing_status,processed_at)
 values(p_org_id,p_provider,p_account,'bridge:'||gen_random_uuid()::text,'bridge_metadata',jsonb_build_object('envelope',p_envelope),'processed',now());
end; $$;
revoke all on function public.instagram_emit_bridge_metadata(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.instagram_emit_bridge_metadata(uuid,uuid,uuid,jsonb) to service_role;

create or replace function public.instagram_project_outbound(p_job uuid) returns void
language plpgsql security definer set search_path=public as $$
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
 case when j.job_type in ('send_image','send_attachment') then case when j.job_type='send_image' then 'image' else 'file' end when j.job_type='send_generic_template' then 'button' else 'text' end,
 coalesce(j.payload->>'message',j.payload->'elements'->0->>'title','فایل'),coalesce(j.payload->'buttons','[]'),'sent',
 j.provider_result||jsonb_build_object('automated',coalesce((j.payload->>'__automated')::boolean,false),'generic_template',case when j.job_type='send_generic_template' then jsonb_build_object('elements',j.payload->'elements') else null end),
 coalesce(j.payload->>'url',j.payload->>'attachment_url',j.payload->>'image_url'))
 on conflict(conversation_id,provider_message_id) do update set source_app=excluded.source_app,sent_by=excluded.sent_by,
 provider_payload=instagram_messages.provider_payload||excluded.provider_payload,buttons=excluded.buttons,
 message_type=excluded.message_type,content_text=excluded.content_text,
 attachment_url=coalesce(excluded.attachment_url,instagram_messages.attachment_url);
 update public.instagram_conversations set last_message_preview=coalesce(j.payload->>'message','پیام ارسال شد'),last_message_at=now(),last_outbound_at=now(),updated_at=now() where id=conversation;
 update public.instagram_outbound_jobs set projected_at=now() where id=j.id;
end; $$;
revoke all on function public.instagram_project_outbound(uuid) from public,anon,authenticated;
grant execute on function public.instagram_project_outbound(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.saas_account_overview_payload(p_org_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  settings_row public.saas_org_settings%rowtype;
  plan_row public.saas_plans%rowtype;
  enabled_modules jsonb; enabled_features jsonb; quotas jsonb; plan_quotas jsonb := '{}'::jsonb;
  member_count integer; ai_wallet jsonb; billing_wallet jsonb; instagram_count integer;
  is_saas_admin_org boolean := false; history_rows jsonb; billable_users integer; monthly_total numeric;
begin
  select * into settings_row from public.saas_org_settings where org_id = p_org_id;
  if settings_row.org_id is null then return jsonb_build_object('is_saas_org', false); end if;
  is_saas_admin_org := public.org_is_saas_admin(p_org_id);
  select * into plan_row from public.saas_plans where lower(code) = lower(coalesce(settings_row.plan_code, '')) limit 1;
  plan_quotas := coalesce(plan_row.included_quotas, '{}'::jsonb);
  select coalesce(jsonb_object_agg(code, enabled), '{}'::jsonb) into enabled_modules from (
    select key as code, lower(value #>> '{}') in ('true','1','yes','on') as enabled from jsonb_each(coalesce(plan_row.enabled_modules, '{}'::jsonb))
    union all select entitlement_code, state = 'enabled' from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'module' and state <> 'expired' and (expires_at is null or expires_at > now())
  ) source;
  enabled_modules := enabled_modules || coalesce(settings_row.module_overrides, '{}'::jsonb);
  select coalesce(jsonb_object_agg(code, enabled), '{}'::jsonb) into enabled_features from (
    select key as code, lower(value #>> '{}') in ('true','1','yes','on') as enabled from jsonb_each(coalesce(plan_row.enabled_features, '{}'::jsonb))
    union all select entitlement_code, state = 'enabled' from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'feature' and state <> 'expired' and (expires_at is null or expires_at > now())
  ) source;
  enabled_features := enabled_features || coalesce(settings_row.feature_overrides, '{}'::jsonb);
  select coalesce(jsonb_object_agg(entitlement_code, total), '{}'::jsonb) into quotas from (
    select entitlement_code, sum(case when state = 'enabled' then quantity else 0 end) as total from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'quota' and state <> 'expired' and (expires_at is null or expires_at > now()) group by entitlement_code
  ) source;
  select count(*) into member_count from public.user_organization_memberships where org_id = p_org_id and is_active;
  billable_users := public.saas_billable_user_count(p_org_id);
  monthly_total := public.saas_plan_monthly_total(plan_row.code, p_org_id);
  select to_jsonb(wallet) into ai_wallet from public.org_ai_wallets wallet where wallet.org_id = p_org_id;
  select to_jsonb(wallet) into billing_wallet from public.org_billing_wallets wallet where wallet.org_id = p_org_id;
  select count(*) into instagram_count from public.instagram_accounts where org_id = p_org_id and is_active;
  select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb) into history_rows from (
    select jsonb_build_object('kind','order','title','خرید حساب','status',status,'amount_irt',total_irt,'created_at',created_at) row_data, created_at from public.saas_orders where org_id=p_org_id
    union all select jsonb_build_object('kind','demo','title','دریافت نسخه دمو','status','completed','amount_irt',0,'created_at',issued_at), issued_at from public.saas_demo_issuance where org_id=p_org_id
    union all select jsonb_build_object('kind','admin_adjustment','title',title,'status',status,'amount_irt',amount_irt,'created_at',created_at,'metadata',metadata), created_at from public.saas_account_admin_history where org_id=p_org_id
    union all select jsonb_build_object('kind','wallet','title',coalesce(description,'تغییر کیف پول'),'status','completed','amount_irt',amount_irt,'created_at',created_at), created_at from public.org_billing_wallet_transactions where org_id=p_org_id
  ) history;
  return jsonb_build_object(
    'is_saas_org', true,
    'organization', jsonb_build_object('name',(select name from public.organizations where id=p_org_id),'status',settings_row.status,'is_demo',settings_row.is_demo,'trial_ends_at',settings_row.trial_ends_at,'billing_readonly',settings_row.billing_readonly),
    'plan', jsonb_build_object('code',plan_row.code,'title',plan_row.title,'description',plan_row.description,'short_description',plan_row.short_description,'display_features',plan_row.display_features,'enabled_modules',plan_row.enabled_modules,'enabled_features',plan_row.enabled_features,'price_monthly',coalesce(plan_row.price_per_user_monthly,plan_row.price_monthly),'price_per_user_monthly',coalesce(plan_row.price_per_user_monthly,plan_row.price_monthly),'included_users',coalesce(plan_row.minimum_users,3),'minimum_users',coalesce(plan_row.minimum_users,3),'max_users',plan_row.max_users,'storage_gb',plan_row.storage_gb,'included_quotas',plan_row.included_quotas),
    'access', jsonb_build_object('modules',enabled_modules,'features',enabled_features,'full_access',is_saas_admin_org),
    'management', jsonb_build_object('plan_code',settings_row.plan_code,'module_overrides',settings_row.module_overrides,'feature_overrides',settings_row.feature_overrides,'quota_adjustments',quotas),
    'quotas', jsonb_build_object('users_used',member_count,'users_included',greatest(coalesce(plan_row.minimum_users,3),coalesce((select max(quantity)::integer from public.saas_recurring_subscriptions where org_id=p_org_id and item_kind='plan' and status in ('active','grace')),0)),'users_extra',coalesce((quotas->>'users')::numeric,0),'users_billable',billable_users,'monthly_total_irt',monthly_total,'storage_gb',case when is_saas_admin_org then null else coalesce(plan_row.storage_gb,0)+coalesce((quotas->>'storage_gb')::numeric,0) end,'scheduled_runs',coalesce((plan_quotas->>'scheduled_runs')::numeric,0)+coalesce((quotas->>'scheduled_runs')::numeric,0),'active_workflows',coalesce((plan_quotas->>'active_workflows')::numeric,0)+coalesce((quotas->>'active_workflows')::numeric,0),'sms_credit',coalesce((quotas->>'sms_credit')::numeric,0),'instagram_accounts_used',instagram_count,'instagram_accounts',(public.instagram_connection_capacity(p_org_id)->'total')),
    'ai_wallet',coalesce(ai_wallet,'{}'::jsonb),'billing_wallet',coalesce(billing_wallet,'{}'::jsonb),
    'subscription_invoices',case when is_saas_admin_org then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(invoice) order by invoice.due_at asc) from (select id,status,total_irt,due_at,grace_ends_at,paid_at,created_at from public.saas_subscription_invoices where org_id=p_org_id order by created_at desc limit 20) invoice),'[]'::jsonb) end,
    'history',history_rows
  );
end; $$;
create or replace function public.instagram_promote_provider(p_org_id uuid,p_provider uuid) returns void
language plpgsql security definer set search_path=public as $$
declare p public.instagram_providers;
begin
 select * into p from public.instagram_providers where id=p_provider and org_id=p_org_id and central_provider_id is null for update;
 if p.id is null or not public.org_is_saas_admin(p_org_id) then raise exception 'دسترسی تأیید نشد.'; end if;
 if p.wallet_token_encrypted='' or p.signature_secret_encrypted='' or nullif(p.settings->>'wallet_user_id','') is null then
  raise exception 'ابتدا اطلاعات خرید و امضای وب‌هوک را ثبت و سلامت اتصال را تأیید کنید.'; end if;
 update public.instagram_accounts set central_provider_id=p.id where provider_id=p.id and org_id=p_org_id;
 update public.instagram_providers set is_central=true where id=p.id;
end; $$;
revoke all on function public.instagram_promote_provider(uuid,uuid) from public,anon,authenticated;
grant execute on function public.instagram_promote_provider(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
