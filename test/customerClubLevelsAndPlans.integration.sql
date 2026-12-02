-- Run against an isolated database with phase 634 applied.
\set ON_ERROR_STOP 1
begin;
set local request.jwt.claim.role='service_role';
create function pg_temp.assert(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%',label; end if; end;
$$;

do $$
declare
  org uuid:=gen_random_uuid();
  foreign_org uuid:=gen_random_uuid();
  client uuid:=gen_random_uuid();
  employee uuid:=gen_random_uuid();
  employee_role uuid:=gen_random_uuid();
  invoice uuid:=gen_random_uuid();
  draft_invoice uuid:=gen_random_uuid();
  plan_id uuid:=gen_random_uuid();
  discount_plan uuid:=gen_random_uuid();
  settings jsonb:='{"enabled":false,"eligible_statuses":["final"],"levels":[{"key":"normal","label":"Base"},{"key":"silver","label":"Silver"},{"key":"gold","label":"Gold"}]}';
  shared jsonb:='{"promotion":{"enabled":true,"actions":[{"id":"shared-up","type":"send_sms"}]}}';
  gold jsonb:='{"promotion":{"enabled":true,"actions":[{"id":"gold-up","type":"send_sms"}]}}';
  silver jsonb:='{"downgrade":{"enabled":true,"actions":[{"id":"silver-down","type":"send_sms"}]}}';
  criteria jsonb:='[{"field":"invoiceItems","operator":"table_all","value":[{"field":"quantity","operator":"gte","value":2}]},{"field":"invoiceItems","operator":"table_any","value":[{"field":"unit_price","operator":"gte","value":25}]},{"field":"payments","operator":"table_all","value":[{"field":"payment_type","operator":"eq","value":"cash"}]},{"field":"payments","operator":"table_any","value":[{"field":"amount","operator":"gte","value":10}]}]';
  items jsonb:='[{"quantity":2,"unit_price":40,"total_price":80},{"quantity":3,"unit_price":30,"total_price":90},{"quantity":1,"unit_price":100,"total_price":100},{"quantity":5,"unit_price":4,"total_price":20},{"quantity":3,"unit_price":100,"total_price":300,"deleted":true}]';
  payments jsonb:='[{"payment_type":"cash","amount":20},{"payment_type":"card","amount":50}]';
  sample jsonb;
  quote jsonb;
  stale_rejected boolean := false;
begin
  sample := jsonb_build_object('org_id',org,'invoiceItems',items,'payments',payments,'total_invoice_amount',290);
  perform pg_temp.assert(public._customer_club_matching_rows(sample,criteria,'invoiceItems')=array[1,2], 'Item groups must match the same non-deleted rows');
  perform pg_temp.assert(public._customer_club_invoice_conditions_match(sample,criteria), 'Mixed eligible and ineligible rows should pass');
  perform pg_temp.assert(not public._customer_club_invoice_conditions_match(sample||'{"payments":[{"payment_type":"cash","amount":3},{"payment_type":"card","amount":50}]}',criteria), 'Different payments must not satisfy a single payment gate');
  perform pg_temp.assert(not public._customer_club_invoice_conditions_match(sample||'{"invoiceItems":[{"quantity":1,"unit_price":100},{"quantity":5,"unit_price":4}]}',criteria), 'No common item must prevent a reward');
  perform pg_temp.assert(public._customer_club_invoice_reward_amount(sample,criteria,'percent',0,10,null)=17, 'Credit percentage must use only eligible items');
  perform pg_temp.assert(public._customer_club_invoice_reward_amount(sample,criteria,'amount',5,0,8)=8, 'Fixed credit per row must honor the invoice cap');
  perform pg_temp.assert(public._customer_club_invoice_reward_amount(sample,'[]','percent',0,10,null)=29, 'Unconditioned credit must continue to use invoice total');
  perform pg_temp.assert(not has_function_privilege('anon','public.save_customer_club_level_message_config(text,jsonb,jsonb)','execute'), 'Anonymous users must not edit level messages');
  perform pg_temp.assert(not has_function_privilege('anon','public.archive_customer_club_rule(uuid)','execute'), 'Anonymous users must not archive plans');

  set local session_replication_role='replica';
  insert into public.organizations(id,name,slug) values(org,'Level messages fixture','club-level-msg-fixture'),(foreign_org,'Foreign level fixture','foreign-level-msg-fixture');
  insert into public.saas_plans(code,title,enabled_features) values('club_level_msg_fixture','Fixture','{"customer_club":true}');
  insert into public.saas_org_settings(org_id,slug,plan_code,status) values
    (org,'club-level-msg-fixture','club_level_msg_fixture','active'),(foreign_org,'foreign-level-msg-fixture','club_level_msg_fixture','active');
  insert into auth.users(id) values(employee);
  insert into public.profiles(id,org_id) values(employee,org);
  insert into public.org_roles(id,org_id,title,permissions) values(employee_role,org,'Club manager','{"__customer_club":{"view":true,"edit":true}}');
  insert into public.user_organization_memberships(user_id,org_id,role_id) values(employee,org,employee_role);
  insert into public.customers(id,org_id,full_name) values(client,org,'Customer');
  insert into public.customer_club_level_settings(org_id,settings,notifications) values(org,settings,shared),(foreign_org,settings,shared);
  set local session_replication_role='origin';

  perform set_config('request.jwt.claim.sub',employee::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.save_customer_club_level_message_config('gold',gold,shared);
  perform public.save_customer_club_level_message_config('silver',silver,shared);
  begin
    perform public.save_customer_club_level_message_config('gold',silver,shared);
  exception when raise_exception then stale_rejected := true;
  end;
  perform pg_temp.assert(stale_rejected,'A stale update must not overwrite edits to this level');
  perform pg_temp.assert(public.get_customer_club_level_notifications() #> '{by_level,gold}'=gold,'Saved configuration disagreed with what the editor sees');
  perform set_config('request.jwt.claim.role','service_role',true);
  perform pg_temp.assert((select notifications=shared from public.customer_club_level_settings where org_id=foreign_org),'Foreign organization settings changed');

  insert into public.customer_club_events(org_id,customer_id,event_type,title,payload) values
    (org,client,'level_changed','Up to Gold','{"from":"normal","to":"gold","reason":"assignment"}'),
    (org,client,'level_changed','Down to Silver','{"from":"gold","to":"silver","reason":"inactivity"}'),
    (org,client,'level_changed','Up to Silver','{"from":"normal","to":"silver","reason":"assignment"}');
  perform pg_temp.assert((select array_agg(actions#>>'{0,id}' order by actions#>>'{0,id}')=array['gold-up','silver-down']
    from public.customer_club_notification_queue where org_id=org),'Notifications must use the destination level and honor its disabled events');

  insert into public.customer_loyalty_rules(id,org_id,name,rule_type,reward_type,reward_percent,config,is_active) values
    (plan_id,org,'Cashback with gift','cashback','percent',10,jsonb_build_object('timing','{"mode":"fixed"}'::jsonb,'usage_mode','continuous',
      'extra_gifts','[{"key":"one","title":"Fixture gift","instructions":"Collect in person"}]'::jsonb,'invoice_conditions',criteria),true),
    (discount_plan,org,'Current discount with gift','invoice_discount','percent',10,jsonb_build_object('timing','{"mode":"fixed"}'::jsonb,'usage_mode','continuous',
      'extra_gifts','[{"key":"plan","title":"Checkout gift","instructions":"Collect in person"}]'::jsonb,'invoice_conditions',criteria),true);
  quote := public._invoice_club_calculate(sample||jsonb_build_object('customer_id',client,'club_discount_selections',jsonb_build_array('plan:'||discount_plan)),false,false);
  perform pg_temp.assert((quote#>>'{applications,0,amount}')::numeric=17 and quote#>'{applications,0,rows}'='[1, 2]'::jsonb,'The discount checkout must apply only to eligible items');
  insert into public.invoices(id,org_id,customer_id,name,status,"invoiceItems",payments,total_invoice_amount,invoice_date)
    values(invoice,org,client,'Eligible purchase','final',items,payments,290,current_date);
  perform pg_temp.assert((select count(*)=2 from public.customer_club_awards where org_id=org and rule_id=plan_id and source_invoice_id=invoice
    and (kind='gift' or (kind='credit' and value=17))),'Final invoice did not issue the gift and scoped credit');
  insert into public.invoices(id,org_id,customer_id,name,status,"invoiceItems",payments,club_discount_selections,invoice_date)
    values(draft_invoice,org,client,'Checkout gift draft','created',items,payments,jsonb_build_array('plan:'||discount_plan),current_date);
  perform pg_temp.assert(not exists(select 1 from public.customer_club_awards where source_invoice_id=draft_invoice),'Draft must not issue a gift');
  update public.invoices set status='final' where id=draft_invoice;
  perform pg_temp.assert((select count(*)=1 from public.customer_club_awards where org_id=org and rule_id=discount_plan and source_invoice_id=draft_invoice and kind='gift'),'Applied plan gift was not issued at finalization');
  update public.invoices set status='canceled' where id=draft_invoice;
  perform pg_temp.assert((select revoked_at is not null from public.customer_club_awards where org_id=org and rule_id=discount_plan and source_invoice_id=draft_invoice),'Unfulfilled gift remained active when the invoice was canceled');

  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.archive_customer_club_rule(plan_id);
  perform public.archive_customer_club_rule(plan_id);
  perform set_config('request.jwt.claim.role','service_role',true);
  perform pg_temp.assert((select not is_active and config ? 'archived_at' from public.customer_loyalty_rules where id=plan_id),'Archiving did not stop new issuance');
  perform pg_temp.assert((select count(*)=2 from public.customer_club_awards where org_id=org and rule_id=plan_id and source_invoice_id=invoice),'Archiving discarded past customer awards');
end;
$$;
rollback;
