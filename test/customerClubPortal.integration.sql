-- Run against an isolated PostgreSQL instance with the app schema and phases 627–629 applied.
\set ON_ERROR_STOP 1
begin;
set local request.jwt.claim.role = 'service_role';
create or replace function pg_temp.assert(ok boolean, msg text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%',msg; end if; end; $$;
do $$
declare
  org uuid:=gen_random_uuid();
  other_org uuid:=gen_random_uuid();
  client uuid:=gen_random_uuid();
  other_client uuid:=gen_random_uuid();
  other_org_client uuid:=gen_random_uuid();
  plan text:='portal_fixture';
  portal_host text:='portal-fixture.example.test';
  other_portal_host text:='other-fixture.example.test';
  rule uuid:=gen_random_uuid();
  invoice uuid:=gen_random_uuid();
  draft uuid:=gen_random_uuid();
  other_invoice uuid:=gen_random_uuid();
  challenge uuid:=gen_random_uuid();
  token text;
  rewards jsonb;
  event uuid;
  ticket uuid;
  result jsonb;
  checked uuid:=gen_random_uuid();
  web_form uuid:=gen_random_uuid();
  assignment uuid;
  discount_id uuid;
  small_credit_rejected boolean:=false;
begin
  set local session_replication_role='replica';
  insert into public.organizations(id,name,slug) values(org,'Portal Fixture','portal-fixture'),(other_org,'Other Fixture','other-fixture');
  insert into public.saas_plans(code,title,enabled_features) values(plan,'Fixture','{"customer_club":true,"customer_portal":true}');
  insert into public.saas_org_settings(org_id,slug,plan_code,status,resolved_host)
    values(org,'portal-fixture',plan,'active',portal_host),(other_org,'other-fixture',plan,'active',other_portal_host);
  insert into public.integration_settings(org_id,connection_type,provider,is_active,settings)
    values(org,'portal','customer_portal',true,'{"allow_ticketing":true}'),(other_org,'portal','customer_portal',true,'{"allow_ticketing":true}');
  insert into public.customers(id,org_id,full_name,mobile_1,portal_enabled,portal_status,rank)
    values(client,org,'Customer A','09120000001',true,'invited','normal'),
      (other_client,org,'Customer B','09120000002',true,'active','normal'),
      (other_org_client,other_org,'Customer C','09120000003',true,'active','normal');
  insert into public.customer_club_level_settings(org_id,settings,notifications)
    values(org,'{"enabled":true,"eligible_statuses":["final"],"levels":[{"key":"normal","label":"Base","min_purchase_count":0,"min_total_spend":0,"min_acquaintance_days":0},{"key":"gold","label":"Gold","min_purchase_count":1,"min_total_spend":20,"min_acquaintance_days":0,"inactivity_days":30}]}',
      '{"promotion":{"enabled":true,"actions":[{"type":"send_sms","id":"fixture","config":{"message":"{{issued_reward_names}}"}}]}}');
  insert into public.invoices(id,org_id,customer_id,name,total_invoice_amount,status,invoice_date)
    values(invoice,org,client,'Invoice 1',100,'final',current_date),(draft,org,client,'Draft',100,'created',current_date),
       (other_invoice,org,other_client,'Invoice 2',100,'final',current_date);
  set local session_replication_role='origin';
  insert into public.customer_loyalty_rules(id,org_id,name,rule_type,config,is_active)
    values(rule,org,'Promotion bonus','leveling','{"timing":{"mode":"personal","days":7},"usage_mode":"once","target_level":"gold",
     "rewards":[{"key":"credit","kind":"credit","title":"Credit","value":20},{"key":"gift","kind":"gift","title":"Gift","instructions":"Call the office."},{"key":"discount","kind":"discount","title":"Coupon","discount_type":"percent","value":10}]}',true);
  perform public._customer_club_evaluate_level(org,client,'purchase');
  perform pg_temp.assert((select rank='gold' from public.customers where id=client),'purchase promotion did not update rank');
  perform pg_temp.assert((select count(*)=3 from public.customer_club_awards where org_id=org and customer_id=client),'unexpected issued award count');
  select id into event from public.customer_club_events where org_id=org and customer_id=client and event_type='level_changed';
  perform pg_temp.assert((select count(*)=1 from public.customer_club_notification_queue where org_id=org and event_key='promotion'),'expected one promotion job');
  result := public.get_customer_club_message_context((select id from public.customer_club_notification_queue where org_id=org and event_key='promotion'));
  perform pg_temp.assert(jsonb_array_length(result->'issued_names')=3 and result->>'link_path'='/portal/rewards' and result->>'host'=portal_host,'message reward context mismatch');

  perform pg_temp.assert(public.customer_portal_api('portal-fixture','','brand','{}')->>'error'='unavailable','slug was accepted as a portal host');
  perform pg_temp.assert(public.customer_portal_api('app.tazesystem.ir','','brand','{}')->>'error'='unavailable','shared host accepted');
  result := public.customer_portal_api(portal_host,'','otpRequest',
    jsonb_build_object('phone','09120000001','id',challenge,'hash',repeat('b',64)),'127.0.0.1');
  perform pg_temp.assert(result->>'send'='true','eligible OTP request was not accepted');
  result := public.customer_portal_api(portal_host,'','otpVerify',jsonb_build_object('id',challenge,'hash',repeat('x',64)));
  perform pg_temp.assert(result->>'error'='invalid_code','wrong OTP was accepted');
  result := public.customer_portal_api(portal_host,'','otpVerify',jsonb_build_object('id',challenge,'hash',repeat('b',64)));
  token := result->>'session';
  perform pg_temp.assert(length(token)=64,'OTP could not open a portal session');
  result := public.customer_portal_api(portal_host,'','otpVerify',jsonb_build_object('id',challenge,'hash',repeat('b',64)));
  perform pg_temp.assert(result->>'error'='invalid_code','OTP reuse was accepted');
  result := public.customer_portal_api(portal_host,token,'home','{}');
  perform pg_temp.assert(result #>> '{level,label}'='Gold','portal home returned the wrong level');
  result := public.customer_portal_api(portal_host,token,'rewards',jsonb_build_object('id',event));
  perform pg_temp.assert(jsonb_array_length(result)=3,'portal event did not show all rewards');
  result := public.customer_portal_api(portal_host,token,'invoices','{}');
  perform pg_temp.assert(jsonb_array_length(result)=1,'draft or foreign invoice became visible');
  perform pg_temp.assert(public.customer_portal_api(portal_host,token,'invoice',jsonb_build_object('id',draft))->>'error'='not_found','draft invoice was visible directly');
  perform pg_temp.assert(public.customer_portal_api(portal_host,token,'invoice',jsonb_build_object('id',other_invoice))->>'error'='not_found','other customer invoice was visible directly');
  perform pg_temp.assert(public.customer_portal_api(other_portal_host,token,'home','{}')->>'error'='session_required','portal session crossed organizations');
  result := public.customer_portal_api(portal_host,token,'ticketCreate',jsonb_build_object('subject','Fixture ticket','body','First question','requestId',checked));
  ticket := (result->>'id')::uuid;
  perform pg_temp.assert(ticket is not null,'ticket was not created');
  result := public.customer_portal_api(portal_host,token,'ticketCreate',jsonb_build_object('subject','Fixture ticket','body','First question','requestId',checked));
  perform pg_temp.assert((result->>'id')::uuid=ticket,'retry opened a duplicate ticket');
  result := public.customer_portal_api(portal_host,token,'ticket',jsonb_build_object('id',ticket));
  perform pg_temp.assert(jsonb_array_length(result->'messages')=1,'ticket duplicated the first message');

  insert into public.web_forms(id,org_id,name,route_slug,target_module_id,form_type)
    values(web_form,org,'Fixture survey','fixture-survey','surveys','survey');
  insert into public.web_form_fields(org_id,web_form_id,field_key,label,target_field_key)
    values(org,web_form,'title','Title','title');
  assignment:=public.assign_customer_portal_survey_for_org(org,web_form,'invoices',invoice);
  perform pg_temp.assert(public.assign_customer_portal_survey_for_org(org,web_form,'invoices',invoice)=assignment,'survey re-assignment was duplicated');
  result:=public.customer_portal_api(portal_host,token,'survey',jsonb_build_object('id',assignment));
  perform pg_temp.assert(result->>'form_id'=web_form::text,'assigned survey was not loaded');
  result:=public.customer_portal_api(portal_host,token,'surveySubmit',jsonb_build_object('id',assignment,'values',jsonb_build_object('title','First answer')));
  perform pg_temp.assert(result->>'answered'='true','survey response could not be submitted');
  result:=public.customer_portal_api(portal_host,token,'surveySubmit',jsonb_build_object('id',assignment,'values',jsonb_build_object('title','Duplicate answer')));
  perform pg_temp.assert((select count(*)=1 from public.surveys where org_id=org and id=(select response_id from public.customer_portal_surveys where id=assignment) and related_record_id=invoice),'survey response duplicated or lost its target');

  begin
    update public.invoices set payments='[{"row_key":"test","payment_type":"credit","status":"received","amount":10}]' where id=invoice;
  exception when raise_exception then
    small_credit_rejected:=true;
  end;
  perform pg_temp.assert(small_credit_rejected,'one-use credit was partially redeemed');
  update public.invoices set payments='[{"row_key":"test","payment_type":"credit","status":"received","amount":20}]' where id=invoice;
  perform pg_temp.assert((select count(*)=1 from public.customer_club_award_credit_uses where org_id=org and invoice_id=invoice and amount=20),'credit redemption was not recorded');
  select discount_code_id into discount_id from public.customer_club_awards where org_id=org and customer_id=client and kind='discount';
  update public.invoices set loyalty_discount_code_id=discount_id,loyalty_discount_amount=5 where id=invoice;
  perform pg_temp.assert((select count(*)=1 from public.customer_discount_redemptions where org_id=org and discount_code_id=discount_id),'discount was not redeemed atomically');

  update public.customer_club_awards set expires_at=now()-interval '1 second' where org_id=org and customer_id=client;
  perform public.process_customer_club_award_expiries();
  rewards:=public.customer_portal_api(portal_host,token,'rewards','{}');
  perform pg_temp.assert(jsonb_array_length(rewards)=0,'expired or consumed awards appeared as usable');

  update public.customers set club_level_due_at=now()-interval '1 day' where id=client;
  perform public.process_customer_club_inactivity();
  perform pg_temp.assert((select rank='normal' from public.customers where id=client),'inactivity did not lower the level');
  perform public._customer_club_evaluate_level(org,client,'purchase');
  perform pg_temp.assert((select count(*)=3 from public.customer_club_awards where org_id=org and customer_id=client),'repeat promotion awarded twice');
  update public.customers set portal_status='suspended' where id=client;
  perform pg_temp.assert(public.customer_portal_api(portal_host,token,'home','{}')->>'error'='session_required','suspension did not revoke the session');
end; $$;
rollback;
