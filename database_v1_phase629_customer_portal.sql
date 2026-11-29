begin;

-- Portal sessions and challenge material are accessible through the service endpoint only.
alter table public.customers add column if not exists portal_session_epoch uuid not null default gen_random_uuid();

create table if not exists public.customer_portal_challenges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  phone_hash text not null,
  ip_hash text not null,
  otp_hash text not null,
  session_epoch uuid,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  consumed_at timestamptz
);
create index if not exists idx_portal_challenge_phone on public.customer_portal_challenges(phone_hash,created_at desc);
create index if not exists idx_portal_challenge_ip on public.customer_portal_challenges(ip_hash,created_at desc);
create table if not exists public.customer_portal_sessions (
  token_hash text primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  session_epoch uuid not null,
  expires_at timestamptz not null
);
create index if not exists idx_customer_portal_sessions_org on public.customer_portal_sessions(org_id,customer_id,expires_at);

create table if not exists public.customer_portal_surveys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  web_form_id uuid not null references public.web_forms(id) on delete cascade,
  target_module text not null check(target_module in ('invoices','projects','tasks')),
  target_id uuid not null,
  target_title text not null,
  assigned_at timestamptz not null default now(),
  answered_at timestamptz,
  unique(org_id,customer_id,web_form_id,target_module,target_id)
);
create index if not exists idx_portal_surveys_customer on public.customer_portal_surveys(org_id,customer_id,assigned_at desc);
alter table public.customer_portal_surveys add column if not exists response_id uuid references public.surveys(id) on delete set null;

create table if not exists public.customer_portal_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  request_id uuid not null,
  code text not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  subject text not null check (length(trim(subject)) between 3 and 180),
  status text not null default 'waiting_operator' check (status in ('waiting_operator','in_review','answered','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(org_id,customer_id,request_id),
  unique(org_id,code)
);
create index if not exists idx_portal_tickets_customer on public.customer_portal_tickets(org_id,customer_id,updated_at desc);
create index if not exists idx_portal_tickets_org on public.customer_portal_tickets(org_id,updated_at desc);
create table if not exists public.customer_portal_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null references public.customer_portal_tickets(id) on delete cascade,
  request_id uuid not null,
  body text not null check (length(trim(body)) between 1 and 8000),
  sender text not null check (sender in ('customer','operator')),
  created_at timestamptz not null default now(),
  unique(org_id,ticket_id,request_id)
);
create index if not exists idx_portal_ticket_thread on public.customer_portal_ticket_messages(org_id,ticket_id,created_at desc);
alter table public.customer_portal_challenges enable row level security;
alter table public.customer_portal_sessions enable row level security;
alter table public.customer_portal_surveys enable row level security;
alter table public.customer_portal_tickets enable row level security;
alter table public.customer_portal_ticket_messages enable row level security;
revoke all on public.customer_portal_challenges,public.customer_portal_sessions,public.customer_portal_surveys,
  public.customer_portal_tickets,public.customer_portal_ticket_messages from public,anon,authenticated;

update public.saas_plans set enabled_features=jsonb_set(enabled_features,'{customer_portal}','true')
where is_active and (not enabled_features ? 'customer_club' or coalesce(enabled_features->>'customer_club','') in ('true','enabled','on','full','limited','yes','1')
  or enabled_features #> '{customer_club,enabled}'='true'::jsonb or enabled_features #> '{customer_club,available}'='true'::jsonb)
  and not enabled_features ? 'customer_portal';

create or replace function public._customer_portal_settings(p_org uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select i.settings || jsonb_build_object(
    'slug',lower(coalesce(nullif(trim(i.settings->>'portal_slug'),''),nullif(s.slug,''),nullif(o.slug,''))),
    'org_name',o.name,'host',s.resolved_host)
  from public.integration_settings i join public.organizations o on o.id=i.org_id and o.is_active
  left join public.saas_org_settings s on s.org_id=o.id
  where i.org_id=p_org and i.connection_type='portal' and i.is_active
    and public.org_has_plan_feature(p_org,'customer_portal',false);
$$;

create or replace function public._customer_portal_resolve(p_slug text)
returns uuid language sql stable security definer set search_path = public as $$
  select case when count(*)=1 then (array_agg(o.id))[1] end
  from public.organizations o join public.integration_settings i on i.org_id=o.id and i.connection_type='portal' and i.is_active
  left join public.saas_org_settings s on s.org_id=o.id
  where o.is_active and lower(coalesce(nullif(trim(i.settings->>'portal_slug'),''),nullif(s.slug,''),nullif(o.slug,'')))=lower(p_slug)
    and public.org_has_plan_feature(o.id,'customer_portal',false);
$$;

create or replace function public._customer_portal_session_invalidate()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.portal_enabled and new.portal_status='disabled' and (tg_op='INSERT' or not old.portal_enabled) then
    new.portal_status:='invited';
  end if;
  if tg_op='INSERT' then return new; end if;
  if public.normalize_iran_mobile_e164(new.mobile_1) is distinct from public.normalize_iran_mobile_e164(old.mobile_1)
    or new.portal_enabled is distinct from old.portal_enabled
    or new.portal_status is distinct from old.portal_status then new.portal_session_epoch := gen_random_uuid();
  else new.portal_session_epoch := old.portal_session_epoch; end if;
  return new;
end;
$$;
drop trigger if exists trg_portal_session_invalidate on public.customers;
create trigger trg_portal_session_invalidate before insert or update of mobile_1,portal_enabled,portal_status,portal_session_epoch on public.customers
  for each row execute function public._customer_portal_session_invalidate();

create or replace function public._customer_portal_allow(p_customer public.customers,p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_customer.portal_permissions_override #> array['modules',p_key],
    (select r.permissions #> array['modules',p_key] from public.portal_roles r where r.org_id=p_customer.org_id and r.id=p_customer.portal_role_id),
    'true'::jsonb)='true'::jsonb and (p_customer.portal_role_id is null or exists(
      select 1 from public.portal_roles r where r.org_id=p_customer.org_id and r.id=p_customer.portal_role_id));
$$;

create or replace function public._customer_portal_session(p_org uuid,p_token text)
returns public.customers language sql stable security definer set search_path = public as $$
  select c.* from public.customer_portal_sessions s join public.customers c on c.org_id=s.org_id and c.id=s.customer_id
  where s.org_id=p_org and p_token ~ '^[a-f0-9]{64}$'
    and s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and s.expires_at>now()
    and s.session_epoch=c.portal_session_epoch and c.portal_enabled and c.portal_status='active';
$$;

create or replace function public._customer_portal_target(p_org uuid,p_table text,p_id uuid)
returns table(customer_id uuid,title text) language sql stable security definer set search_path = public as $$
  select i.customer_id,coalesce(nullif(i.name,''),i.system_code,'فاکتور') from public.invoices i
    where p_table='invoices' and i.org_id=p_org and i.id=p_id
  union all
  select p.customer_id,coalesce(nullif(p.name,''),p.system_code,'پروژه') from public.projects p
    where p_table='projects' and p.org_id=p_org and p.id=p_id
  union all
  select coalesce(t.related_customer,p.customer_id,i.customer_id),coalesce(nullif(t.name,''),t.system_code,'فعالیت')
    from public.tasks t left join public.projects p on p.org_id=t.org_id and p.id=t.project_id
      left join public.invoices i on i.org_id=t.org_id and i.id=t.related_invoice
    where p_table='tasks' and t.org_id=p_org and t.id=p_id;
$$;

create or replace function public.assign_customer_portal_survey_for_org(p_org uuid,p_form uuid,p_table text,p_target uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare target record; assignment uuid;
begin
  if public._customer_portal_settings(p_org) is null then raise exception 'پنل مشتریان این سازمان فعال نیست.'; end if;
  select * into target from public._customer_portal_target(p_org,p_table,p_target);
  if target.customer_id is null or not exists(select 1 from public.customers where org_id=p_org and id=target.customer_id)
    or not exists(select 1 from public.web_forms w where w.org_id=p_org and w.id=p_form and w.is_active
      and w.target_module_id='surveys' and w.form_type='survey' and w.access_scope='public') then
    raise exception 'مشتری مرتبط یا فرم نظرسنجی قابل ارسال در دسترس نیست.';
  end if;
  insert into public.customer_portal_surveys(org_id,customer_id,web_form_id,target_module,target_id,target_title)
  values(p_org,target.customer_id,p_form,p_table,p_target,target.title)
  on conflict(org_id,customer_id,web_form_id,target_module,target_id) do update set target_title=excluded.target_title
  returning id into assignment;
  return assignment;
end;
$$;
create or replace function public.assign_customer_portal_survey(p_form uuid,p_table text,p_target uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare org uuid:=public.current_org_id(); permitted boolean;
begin
  if p_table not in ('invoices','projects','tasks') or org is null
    or not public.current_user_has_role_permission_entry(p_table,'edit')
    or not public.current_user_has_role_permission_entry('surveys','view') then raise exception 'اجازهٔ اختصاص نظرسنجی ندارید.'; end if;
  execute format('select public.kalam_can_view_module_record_by_assignee($1,org_id,assignee_type,assignee_id,assignee_role_id)
    from public.%I where org_id=$2 and id=$3',p_table) into permitted using p_table,org,p_target;
  if permitted is not true then raise exception 'اجازهٔ اختصاص نظرسنجی برای این رکورد را ندارید.'; end if;
  return public.assign_customer_portal_survey_for_org(org,p_form,p_table,p_target);
end;
$$;

create or replace function public._customer_portal_progress(p_org uuid,p_client public.customers)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare config jsonb := public._customer_club_levels(p_org); current_level record; upcoming jsonb; stats record; progress jsonb;
begin
  select value,ordinality into current_level from jsonb_array_elements(config->'levels') with ordinality
    where value->>'key'=coalesce(p_client.rank,'normal');
  if (config->>'enabled')::boolean then
    select value into upcoming from jsonb_array_elements(config->'levels') with ordinality
      where ordinality > coalesce(current_level.ordinality,1) and coalesce((value->>'manual')::boolean,false) is false
      order by ordinality limit 1;
  end if;
  if upcoming is not null then
    select * into stats from public._customer_club_level_stats(p_org,p_client.id,config->'eligible_statuses');
    progress := jsonb_build_object('name',upcoming->>'label',
      'purchases',greatest(0,(upcoming->>'min_purchase_count')::numeric-stats.purchases),
      'spend',greatest(0,(upcoming->>'min_total_spend')::numeric-stats.spend),
      'days',greatest(0,(upcoming->>'min_acquaintance_days')::numeric-stats.days),
      'requiresPurchase',p_client.club_level_requires_purchase);
  end if;
  return jsonb_strip_nulls(jsonb_build_object('label',coalesce(current_level.value->>'label','عادی'),'color',current_level.value->>'color',
    'dueAt',case when (config->>'enabled')::boolean then p_client.club_level_due_at end,
    'next',progress));
end;
$$;

create or replace function public._customer_portal_ticket_thread(p_org uuid,p_ticket uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t."createdAt"),'[]') from (
    select m.id,m.body,m.sender,m.created_at as "createdAt" from public.customer_portal_ticket_messages m
    where m.org_id=p_org and m.ticket_id=p_ticket order by m.created_at desc,m.id desc limit 100
  ) t;
$$;

create or replace function public._customer_portal_ticket_write(p_org uuid,p_ticket uuid,p_request uuid,p_body text,p_sender text)
returns void language plpgsql security definer set search_path=public as $$
begin
  insert into public.customer_portal_ticket_messages(org_id,ticket_id,request_id,body,sender)
  values(p_org,p_ticket,p_request,trim(p_body),p_sender) on conflict(org_id,ticket_id,request_id) do nothing;
  if found then
    update public.customer_portal_tickets set updated_at=now(),status=case when p_sender='customer' then 'waiting_operator' else 'answered' end
    where org_id=p_org and id=p_ticket;
    if p_sender='customer' then
      insert into public.notification_inbox_items(org_id,source_type,source_id,section,title,body,target_role_ids)
      select p_org,'customer_portal_ticket',p_ticket::text,'support','پیام تازه در تیکت مشتری',left(trim(p_body),160),
        array_agg(distinct r.id)
      from public.org_roles r join public.user_organization_memberships m on m.org_id=r.org_id and m.role_id=r.id and m.is_active
      where r.org_id=p_org and r.permissions #> '{__customer_portal_tickets,view}'='true'::jsonb
      having count(*)>0
      on conflict do nothing;
    end if;
  end if;
end;
$$;

create or replace function public.manage_customer_portal_tickets(p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public as $$
declare org uuid:=public.current_org_id(); ticket public.customer_portal_tickets%rowtype; result jsonb; skip integer:=greatest(0,coalesce((p_data->>'skip')::integer,0));
begin
  if org is null or public._customer_portal_settings(org) is null
    or not public.current_user_has_role_permission_entry('__customer_portal_tickets','view',null,false) then
    raise exception 'اجازهٔ مشاهدهٔ تیکت‌های مشتریان را ندارید.';
  end if;
  if p_action='list' then
    select coalesce(jsonb_agg(to_jsonb(t)),'[]') into result from (
      select x.id,x.code,x.subject,x.status,x.updated_at as "updatedAt",coalesce(nullif(c.full_name,''),c.business_name,c.system_code) as "customerName"
      from public.customer_portal_tickets x join public.customers c on c.org_id=x.org_id and c.id=x.customer_id
      where x.org_id=org order by x.updated_at desc,x.id offset skip limit 31
    ) t; return result;
  end if;
  select * into ticket from public.customer_portal_tickets where org_id=org and id=(p_data->>'id')::uuid for update;
  if not found then raise exception 'تیکت یافت نشد.'; end if;
  if p_action='thread' then return jsonb_build_object('ticket',jsonb_build_object('id',ticket.id,'code',ticket.code,
    'subject',ticket.subject,'status',ticket.status,'updatedAt',ticket.updated_at),
    'messages',public._customer_portal_ticket_thread(org,ticket.id)); end if;
  if not public.current_user_has_role_permission_entry('__customer_portal_tickets','edit',null,false) then
    raise exception 'اجازهٔ پاسخ به تیکت را ندارید.';
  end if;
  if p_action='reply' and ticket.status<>'closed' then
    perform public._customer_portal_ticket_write(org,ticket.id,(p_data->>'requestId')::uuid,p_data->>'body','operator');
  elsif p_action='close' then
    update public.customer_portal_tickets set status='closed',updated_at=now() where id=ticket.id and org_id=org;
  else raise exception 'این اقدام برای تیکت در دسترس نیست.';
  end if;
  return jsonb_build_object('ok',true);
end;
$$;



create or replace function public.customer_portal_api(p_slug text,p_session text,p_action text,p_data jsonb,p_ip text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  org uuid := public._customer_portal_resolve(p_slug);
  settings jsonb := public._customer_portal_settings(org);
  client public.customers%rowtype;
  challenge public.customer_portal_challenges%rowtype;
  ticket public.customer_portal_tickets%rowtype;
  assignment public.customer_portal_surveys%rowtype;
  form public.web_forms%rowtype;
  brand record;
  result jsonb;
  club boolean;
  requested_phone text := public.normalize_iran_mobile_e164(p_data->>'phone');
  request_phone_hash text;
  request_ip_hash text;
  requested_id uuid;
  request_key uuid;
  token text;
  counter integer;
  skip integer := least(10000,greatest(0,coalesce((p_data->>'skip')::integer,0)));
begin
  if org is null or settings is null then
    if p_action='otpRequest' then return jsonb_build_object('ok',true); end if;
    return jsonb_build_object('error','unavailable');
  end if;

  if p_data->>'id' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then requested_id := (p_data->>'id')::uuid; end if;
  if p_data->>'requestId' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then request_key := (p_data->>'requestId')::uuid; end if;
  if p_action='brand' then
    perform set_config('app.customer_portal_org',org::text,true);
    select * into brand from public.get_public_branding(null);
    return jsonb_strip_nulls(jsonb_build_object('title',coalesce(nullif(settings->>'portal_title',''),brand.company_settings->>'company_full_name',settings->>'org_name'),
      'palette',brand.company_settings->>'brand_palette_key','logo',brand.company_settings->>'logo_url',
      'currency',brand.company_settings->>'currency_label','primary',brand.branding_settings->>'primary_color'));
  end if;

  if p_action='otpRequest' then
    if requested_id is null or requested_phone is null or coalesce(p_data->>'hash','') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok',true); end if;
    request_phone_hash := encode(extensions.digest(requested_phone,'sha256'),'hex');
    request_ip_hash := encode(extensions.digest(left(coalesce(nullif(p_ip,''),'unknown'),80),'sha256'),'hex');
    perform pg_advisory_xact_lock(hashtextextended('portal-ip:' || request_ip_hash,0));
    perform pg_advisory_xact_lock(hashtextextended('portal-phone:' || request_phone_hash,0));
    if exists(select 1 from public.customer_portal_challenges c where c.phone_hash=request_phone_hash and c.created_at>now()-interval '90 seconds')
      or (select count(*) from public.customer_portal_challenges c where c.phone_hash=request_phone_hash and c.created_at>now()-interval '1 hour')>=5
      or (select count(*) from public.customer_portal_challenges c where c.ip_hash=request_ip_hash and c.created_at>now()-interval '1 hour')>=25 then
      return jsonb_build_object('ok',true);
    end if;
    select count(*),(array_agg(c.id))[1] into counter,requested_id
      from public.customers c where c.org_id=org and public.normalize_iran_mobile_e164(c.mobile_1)=requested_phone;
    if counter=1 then
      select * into client from public.customers where org_id=org and id=requested_id and portal_enabled and portal_status in ('invited','active');
    end if;
    insert into public.customer_portal_challenges(id,org_id,customer_id,phone_hash,ip_hash,otp_hash,session_epoch)
    values((p_data->>'id')::uuid,org,client.id,request_phone_hash,request_ip_hash,p_data->>'hash',client.portal_session_epoch);
    return jsonb_build_object('send',client.id is not null);
  end if;

  if p_action='otpVerify' then
    select * into challenge from public.customer_portal_challenges c
      where c.org_id=org and c.id=requested_id and c.created_at>now()-interval '5 minutes'
        and c.consumed_at is null and c.attempts<5 for update;
    if not found then return jsonb_build_object('error','invalid_code'); end if;
    update public.customer_portal_challenges set attempts=attempts+1 where id=challenge.id;
    if challenge.otp_hash is distinct from p_data->>'hash' or challenge.customer_id is null then
      return jsonb_build_object('error','invalid_code');
    end if;
    select * into client from public.customers where id=challenge.customer_id and org_id=org
      and portal_session_epoch=challenge.session_epoch and portal_enabled and portal_status in ('invited','active') for update;
    if not found or (select count(*) from public.customers c where c.org_id=org and
        public.normalize_iran_mobile_e164(c.mobile_1)=public.normalize_iran_mobile_e164(client.mobile_1))<>1 then
      return jsonb_build_object('error','invalid_code');
    end if;
    update public.customer_portal_challenges set consumed_at=now() where id=challenge.id;
    update public.customers set portal_status='active',portal_last_login_at=now() where id=client.id
      returning portal_session_epoch into client.portal_session_epoch;
    token := encode(extensions.gen_random_bytes(32),'hex');
    insert into public.customer_portal_sessions(token_hash,org_id,customer_id,session_epoch,expires_at)
      values(encode(extensions.digest(token,'sha256'),'hex'),org,client.id,client.portal_session_epoch,now()+interval '12 hours');
    return jsonb_build_object('session',token);
  end if;

  client := public._customer_portal_session(org,p_session);
  if client.id is null then return jsonb_build_object('error','session_required'); end if;
  if p_action='logout' then
    delete from public.customer_portal_sessions where org_id=org and customer_id=client.id and token_hash=encode(extensions.digest(p_session,'sha256'),'hex');
    return jsonb_build_object('ok',true);
  end if;
  club := public.org_has_plan_feature(org,'customer_club',true) and public._customer_portal_allow(client,'customer_club');

  if p_action='home' then
    return jsonb_strip_nulls(jsonb_build_object(
      'name',coalesce(nullif(client.full_name,''),nullif(client.business_name,''),'مشتری گرامی'),
      'club',club,'level',case when club then public._customer_portal_progress(org,client) end,
      'rewards',case when club then jsonb_path_query_array(public._customer_club_award_list(org,client.id,'available'),'$[0 to 2]') end,
      'invoices',public._customer_portal_allow(client,'invoices'),
      'surveys',public._customer_portal_allow(client,'surveys'),
      'tickets',settings->'allow_ticketing'='true'::jsonb and public._customer_portal_allow(client,'tickets')));
  elsif p_action='rewards' and club then
    if requested_id is not null and not exists(select 1 from public.customer_club_events e where e.org_id=org and e.customer_id=client.id and e.id=requested_id and e.event_type='level_changed') then
      return jsonb_build_object('error','not_found');
    end if;
    return public._customer_club_award_list(org,client.id,case when requested_id is not null then 'all' when p_data->>'scope'='history' then 'history' else 'available' end,requested_id,skip);
  elsif p_action='levels' and club then
    select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'date',e.created_at,
      'from',coalesce(e.payload->>'from_name',(select x->>'label' from jsonb_array_elements(public._customer_club_levels(org)->'levels') x where x->>'key'=e.payload->>'from'),'سطح پیشین'),
      'to',coalesce(e.payload->>'to_name',(select x->>'label' from jsonb_array_elements(public._customer_club_levels(org)->'levels') x where x->>'key'=e.payload->>'to'),'سطح جدید'),
      'rewards',(select count(*) from public.customer_club_awards a where a.org_id=org and a.level_event_id=e.id)) order by e.created_at desc,e.id),'[]') into result
    from (select * from public.customer_club_events x where x.org_id=org and x.customer_id=client.id and x.event_type='level_changed'
      order by x.created_at desc,x.id offset skip limit 31) e;
    return result;
  elsif p_action='invoices' and public._customer_portal_allow(client,'invoices') then
    select coalesce(jsonb_agg(to_jsonb(t)),'[]') into result from (
      select i.id,i.system_code as code,i.name as title,i.status,i.invoice_date as date,i.total_invoice_amount as amount,i.remaining_balance as remaining
      from public.invoices i where i.org_id=org and i.customer_id=client.id and coalesce(i.status,'created')<>'created' and i.public_token is not null
      order by i.invoice_date desc nulls last,i.id offset skip limit 31) t;
    return result;
  elsif p_action='invoice' and public._customer_portal_allow(client,'invoices') then
    select jsonb_build_object('code',i.public_token,'allowFiles',settings->'allow_file_download' is distinct from 'false'::jsonb)
      into result from public.invoices i where i.org_id=org and i.id=requested_id and i.customer_id=client.id
        and coalesce(i.status,'created')<>'created' and i.public_token is not null;
    return coalesce(result,jsonb_build_object('error','not_found'));
  elsif p_action='surveys' and public._customer_portal_allow(client,'surveys') then
    select coalesce(jsonb_agg(to_jsonb(t)),'[]') into result from (
      select a.id,a.target_title as "targetTitle",w.name as title,a.answered_at as "answeredAt"
      from public.customer_portal_surveys a join public.web_forms w on w.org_id=a.org_id and w.id=a.web_form_id and w.is_active and w.access_scope='public'
      join lateral public._customer_portal_target(org,a.target_module,a.target_id) linked on linked.customer_id=client.id
      where a.org_id=org and a.customer_id=client.id order by a.assigned_at desc,a.id offset skip limit 31) t;
    return result;
  elsif p_action in ('survey','surveySubmit') and public._customer_portal_allow(client,'surveys') then
    select a.* into assignment from public.customer_portal_surveys a
      join lateral public._customer_portal_target(org,a.target_module,a.target_id) linked on linked.customer_id=client.id
      where a.org_id=org and a.id=requested_id and a.customer_id=client.id for update of a;
    if not found then return jsonb_build_object('error','not_found'); end if;
    if assignment.answered_at is not null then return jsonb_build_object('answered',true); end if;
    select * into form from public.web_forms w where w.org_id=org and w.id=assignment.web_form_id and w.is_active and w.access_scope='public'
      and w.target_module_id='surveys' and w.form_type='survey';
    if not found then return jsonb_build_object('error','not_found'); end if;
    perform set_config('app.customer_portal_org',org::text,true);
    if p_action='survey' then
      select to_jsonb(w) into result from public.get_public_web_form(form.route_slug,null) w where w.org_id=org and w.form_id=form.id;
      return coalesce(result,jsonb_build_object('error','not_found'));
    end if;
    if jsonb_typeof(p_data->'values') is distinct from 'object' then return jsonb_build_object('error','invalid_data'); end if;
    token := encode(extensions.gen_random_bytes(24),'hex');
    insert into public.web_form_link_tokens(org_id,web_form_id,target_module_id,related_module_id,related_record_id,access_token,expires_at)
    values(org,form.id,'surveys',assignment.target_module,assignment.target_id,token,now()+interval '1 minute');
    result := public.submit_public_web_form(form.route_slug,p_data->'values',jsonb_build_object('source','customer_portal'),null,token);
    delete from public.web_form_link_tokens where org_id=org and access_token=token;
    if result->>'status'='failed' or result ? 'error' or nullif(result->>'target_record_id','') is null then
      raise exception 'ثبت پاسخ نظرسنجی ناموفق بود.';
    end if;
    update public.customer_portal_surveys set answered_at=now(),response_id=(result->>'target_record_id')::uuid
      where org_id=org and id=assignment.id;
    return jsonb_build_object('answered',true);
  elsif p_action in ('tickets','ticket','ticketCreate','ticketReply') and settings->'allow_ticketing'='true'::jsonb
      and public._customer_portal_allow(client,'tickets') then
    if p_action='tickets' then
      select coalesce(jsonb_agg(to_jsonb(t)),'[]') into result from (
        select x.id,x.code,x.subject,x.status,x.updated_at as "updatedAt" from public.customer_portal_tickets x
        where x.org_id=org and x.customer_id=client.id order by x.updated_at desc,x.id offset skip limit 31
      ) t;
      return result;
    elsif p_action='ticketCreate' then
      if request_key is null then return jsonb_build_object('error','invalid_data'); end if;
      insert into public.customer_portal_tickets(org_id,customer_id,subject,request_id)
      values(org,client.id,trim(p_data->>'subject'),request_key)
      on conflict(org_id,customer_id,request_id) do update set request_id=excluded.request_id returning * into ticket;
      perform public._customer_portal_ticket_write(org,ticket.id,request_key,p_data->>'body','customer');
      return jsonb_build_object('id',ticket.id);
    end if;
    select * into ticket from public.customer_portal_tickets where org_id=org and id=requested_id and customer_id=client.id for update;
    if not found then return jsonb_build_object('error','not_found'); end if;
    if p_action='ticket' then
      return jsonb_build_object('id',ticket.id,'code',ticket.code,'subject',ticket.subject,'status',ticket.status,
        'messages',public._customer_portal_ticket_thread(org,ticket.id));
    end if;
    if request_key is null or ticket.status='closed' then return jsonb_build_object('error','invalid_data'); end if;
    perform public._customer_portal_ticket_write(org,ticket.id,request_key,p_data->>'body','customer');
    return jsonb_build_object('ok',true);
  end if;
  return jsonb_build_object('error','not_found');
end;
$$;

create or replace function public.get_customer_club_message_context(p_queue uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare entry public.customer_club_notification_queue%rowtype;
  client public.customers%rowtype; settings jsonb; names jsonb; unused jsonb; next_expiry timestamptz; link_path text;
  event_id uuid; available_count integer;
begin
  select * into entry from public.customer_club_notification_queue where id=p_queue;
  if not found or entry.customer_id is null or not public.org_has_plan_feature(entry.org_id,'customer_club',true) then return '{}'; end if;
  select * into client from public.customers where org_id=entry.org_id and id=entry.customer_id;
  if not found then return '{}'; end if;
  event_id := nullif(entry.context->>'level_event_id','')::uuid;
  select coalesce(jsonb_agg(a.title order by a.issued_at,a.id),'[]') into names
    from public.customer_club_awards a where a.org_id=entry.org_id and a.customer_id=client.id
    and (a.level_event_id=event_id or (entry.context->'award_ids') ? a.id::text);
  if names='[]'::jsonb and entry.context->>'ledger_id' is not null then
    select jsonb_build_array(coalesce(r.name,l.description,'اعتبار باشگاه')) into names
    from public.customer_loyalty_ledger l left join public.customer_loyalty_rules r on r.org_id=l.org_id and r.id=l.rule_id
    where l.org_id=entry.org_id and l.customer_id=client.id and l.id=(entry.context->>'ledger_id')::uuid and l.entry_type='credit';
  end if;
  with available as (
    select a.title,a.expires_at,a.issued_at,a.id::text from public.customer_club_awards a
    left join public.customer_discount_codes c on c.org_id=a.org_id and c.id=a.discount_code_id
    where a.org_id=entry.org_id and a.customer_id=client.id and a.revoked_at is null and a.fulfilled_at is null
      and (a.expires_at is null or a.expires_at>now()) and (a.kind<>'discount' or (c.is_active and not exists (
        select 1 from public.customer_discount_redemptions d where d.org_id=a.org_id and d.discount_code_id=c.id
      ))) and (a.kind<>'credit' or (a.ledger_id is not null and a.value>coalesce((
        select sum(u.amount) from public.customer_club_award_credit_uses u where u.org_id=a.org_id and u.award_id=a.id
      ),0)))
    union all
    select legacy.title,legacy.expires_at,legacy.issued_at,legacy.id
    from public._customer_club_legacy_awards(entry.org_id,client.id) legacy where legacy.status='available'
  )
  select count(*),min(expires_at),coalesce(jsonb_agg(title order by expires_at asc nulls last,issued_at desc,id),'[]')
    into available_count,next_expiry,unused from available;
  settings := public._customer_portal_settings(entry.org_id);
  if client.portal_enabled and client.portal_status in ('invited','active') and public._customer_portal_allow(client,'customer_club')
    and settings->>'slug' ~ '^[a-z0-9][a-z0-9-]{0,99}$' and public._customer_portal_resolve(settings->>'slug')=entry.org_id then
    link_path:='/portal/' || (settings->>'slug') || '/rewards';
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'issued_names',names,'available_names',unused,'available_count',available_count,'next_expiry_at',next_expiry,
    'link_path',link_path,'host',settings->>'host','level_event_id',event_id,'recipient_mobile',client.mobile_1));
end;
$$;

create or replace function public.prune_customer_portal_auth()
returns void language sql security definer set search_path=public as $$
  delete from public.customer_portal_sessions where expires_at<now();
  delete from public.customer_portal_challenges where created_at<now()-interval '1 day';
$$;

revoke all on function public._customer_portal_settings(uuid),public._customer_portal_resolve(text),
  public._customer_portal_session_invalidate(),public._customer_portal_allow(public.customers,text),public._customer_portal_session(uuid,text),
  public._customer_portal_target(uuid,text,uuid),public._customer_portal_progress(uuid,public.customers),
  public._customer_portal_ticket_thread(uuid,uuid),public._customer_portal_ticket_write(uuid,uuid,uuid,text,text),
  public.manage_customer_portal_tickets(text,jsonb),public.assign_customer_portal_survey_for_org(uuid,uuid,text,uuid),
  public.assign_customer_portal_survey(uuid,text,uuid),public.customer_portal_api(text,text,text,jsonb,text),
  public.get_customer_club_message_context(uuid),public.prune_customer_portal_auth()
  from public,anon,authenticated;
grant execute on function public.assign_customer_portal_survey(uuid,text,uuid),public.manage_customer_portal_tickets(text,jsonb) to authenticated;
grant execute on function public.customer_portal_api(text,text,text,jsonb,text),public.get_customer_club_message_context(uuid),
  public.prune_customer_portal_auth(),public.assign_customer_portal_survey_for_org(uuid,uuid,text,uuid) to service_role;



create or replace function public.get_public_branding(p_hostname text DEFAULT NULL::text) RETURNS TABLE(org_id uuid, company_settings jsonb, branding_settings jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_hostname text := lower(trim(coalesce(p_hostname, '')));
  v_org_id uuid;
  v_tenant_context jsonb;
  v_internal_candidate_count integer := 0;
  v_is_shared_host boolean := v_hostname in (
    'tazesystem.ir',
    'www.tazesystem.ir',
    'app.tazesystem.ir',
    'kalam.tazesystem.ir',
    'kalamapp.ir',
    'www.kalamapp.ir'
  );
begin
  -- Only the portal service sets this context, after resolving its organization and verifying the session.
  if auth.role()='service_role' and p_hostname is null then
    v_org_id := nullif(current_setting('app.customer_portal_org',true),'')::uuid;
  end if;
  if v_hostname <> '' then
    if v_hostname in ('kalam.tazesystem.ir', 'kalamapp.ir', 'www.kalamapp.ir') then
      -- Resolve the internal organization without relying on an org ID or on
      -- admin permission alone, which the SaaS provider also has.
      select count(*), (array_agg(candidate.org_id))[1]
        into v_internal_candidate_count, v_org_id
      from (
        select distinct cs.org_id
        from public.company_settings cs
        join public.org_roles r
          on r.org_id = cs.org_id
        left join public.saas_org_settings s on s.org_id = cs.org_id
        where cs.org_id is not null
          and coalesce(s.is_billing_provider, false) = false
          and nullif(trim(coalesce(s.resolved_host, '')), '') is null
          and (
            lower(coalesce(r.permissions->'__saas_admin'->>'view', 'false')) = 'true'
            or lower(coalesce(r.permissions->'__saas_admin'->>'edit', 'false')) = 'true'
          )
      ) candidate;

      if v_internal_candidate_count <> 1 then
        return;
      end if;
    else
      v_tenant_context := public.resolve_saas_org_context(null, null, v_hostname);
      if v_tenant_context is not null and coalesce(v_tenant_context->>'org_id', '') <> '' then
        v_org_id := (v_tenant_context->>'org_id')::uuid;
      end if;
    end if;
  end if;

  if v_org_id is null and not v_is_shared_host then
    return;
  end if;

  return query
  with company_row as (
    -- Public branding and contact details only. Internal company identifiers,
    -- signatory images and operational settings must not reach anonymous users.
    select jsonb_build_object(
      'company_name', cs.company_name,
      'company_full_name', cs.company_full_name,
      'company_name_en', cs.company_name_en,
      'trade_name', cs.trade_name,
      'brand_palette_key', cs.brand_palette_key,
      'logo_url', cs.logo_url,
      'icon_url', cs.icon_url,
      'currency_code', cs.currency_code,
      'currency_label', cs.currency_label,
      'slogan', cs.slogan,
      'website', cs.website,
      'email', cs.email,
      'mobile', cs.mobile,
      'phone', cs.phone,
      'address', cs.address,
      'instagram_id', cs.instagram_id,
      'telegram_id', cs.telegram_id,
      'youtube_url', cs.youtube_url,
      'whatsapp_number', cs.whatsapp_number,
      'eitaa_id', cs.eitaa_id,
      'rubika_id', cs.rubika_id,
      'bale_id', cs.bale_id
    ) as payload
    from public.company_settings cs
    where (
      (v_org_id is null and cs.org_id is null)
      or cs.org_id = v_org_id
    )
    order by cs.updated_at desc nulls last, cs.created_at desc nulls last
    limit 1
  ),
  branding_row as (
    select coalesce(to_jsonb(i.settings), '{}'::jsonb) as payload
    from public.integration_settings i
    where i.connection_type = 'ui_theme'
      and coalesce(i.provider, '') = 'branding'
      and (
        (v_org_id is null and i.org_id is null)
        or i.org_id = v_org_id
      )
    order by i.updated_at desc nulls last, i.created_at desc nulls last
    limit 1
  )
  select
    v_org_id,
    coalesce(
      (select payload from company_row),
      (select jsonb_build_object('company_full_name', o.name) from public.organizations o where o.id = v_org_id),
      '{}'::jsonb
    ),
    coalesce((select payload from branding_row), '{}'::jsonb);
end;
$$;

create or replace function public.saas_offering_keys()
returns jsonb language sql immutable set search_path=public as $$
 select '{"features": ["ai_chat", "ai_knowledge", "ai_knowledge_limited", "ai_document_analysis", "ai_web_search", "ai_voice_input", "ai_voice_output", "ai_image_generation", "ai_video_generation", "ai_deep_reasoning", "ai_legal_assistant", "ai_voip_auto_reply", "ai_staff_bot", "ai_background_agents", "mcp_access", "taxpayer_system", "internal_realtime_notifications", "organization_email", "managed_organization_email", "webhooks", "mbti_ai_analysis", "support_tickets", "customer_club", "customer_portal", "api_access", "wordpress_connection", "advanced_reports", "map_view", "multi_lane_processes", "content_calendar", "billboard_status_management", "white_label", "custom_domain", "own_payment_gateway", "online_invoice_payment", "online_catalog", "retail_sales_invoice", "reservations", "qr_scan", "instagram_inbox", "campaign_sms", "campaign_email", "campaign_bot_group", "campaign_bot_private", "campaign_instagram_post", "campaign_voice_call", "voip_webphone", "saas_account_billing", "ai_credit_topup", "sms_credit_topup", "extra_users_purchase", "business_model_canvas", "telegram_bot", "bale_bot", "rubika_bot", "internal_chat", "organization_chart", "advanced_commission", "performance_payroll_kpi", "goals", "ai_agent:lead_orchestrator", "ai_agent:sales_leads", "ai_agent:purchase_supply", "ai_agent:customer_response", "ai_agent:hr_manager", "ai_agent:reservation", "ai_agent:project_process", "ai_agent:instagrammer", "ai_agent:system_guide"], "modules": ["customers", "marketing_leads", "invoices", "sales_return_invoices", "personas", "billboard_status_changes", "price_lists", "billboards", "purchase_return_invoices", "suppliers", "purchase_invoices", "expense_documents", "assets", "products", "warehouses", "shelves", "stock_transfers", "product_bundles", "production_boms", "production_orders", "production_group_orders", "projects", "tasks", "content_calendars", "process_templates", "process_runs", "goals", "reservations", "reservation_resources", "mbti_assessments", "employees", "job_descriptions", "employee_bonus_requests", "employee_penalty_requests", "attendance_logs", "work_schedules", "leave_requests", "overtime_requests", "mission_requests", "employee_advances", "payroll_slips", "employee_contracts", "recruitment_applicants", "chart_of_accounts", "journal_entries", "cash_boxes", "bank_accounts", "petty_funds", "cheques", "barters", "cash_bank_operations", "accounting_event_rules", "cost_centers", "fiscal_years", "secretariat_documents", "advertising_campaigns", "web_forms", "surveys", "calculation_formulas", "delivery_forms", "automation_execution_reports", "sms_delivery_reports", "voip_call_reports", "counterparty_bot_groups", "instructions", "email_delivery_reports", "instagram_conversations", "instagram_interaction_events", "advertising_campaign_tools", "advertising_campaign_responses", "chat_groups", "organization_chart"], "moduleParents": {"sales_return_invoices": "invoices", "purchase_return_invoices": "purchase_invoices", "personas": "marketing_leads", "billboard_status_changes": "billboards", "production_group_orders": "production_orders", "advertising_campaign_tools": "advertising_campaigns", "advertising_campaign_responses": "advertising_campaigns", "mbti_assessments": "employees"}, "moduleFeatures": {"reservations": "reservations", "reservation_resources": "reservations", "email_delivery_reports": "organization_email", "instagram_conversations": "instagram_inbox", "instagram_interaction_events": "instagram_inbox"}}'::jsonb;
$$;

commit;
