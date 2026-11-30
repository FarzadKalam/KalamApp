-- Run on an isolated PostgreSQL database after phase 630.
\set ON_ERROR_STOP 1
begin;
set local request.jwt.claim.role='service_role';
create function pg_temp.assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%',label; end if; end
$$;

do $$
declare
  org uuid:=gen_random_uuid();
  foreign_org uuid:=gen_random_uuid();
  customer uuid:=gen_random_uuid();
  foreign_customer uuid:=gen_random_uuid();
  operator uuid:=gen_random_uuid();
  role_id uuid:=gen_random_uuid();
  product uuid:=gen_random_uuid();
  invoice uuid:=gen_random_uuid();
  code_id uuid:=gen_random_uuid();
  plan_id uuid:=gen_random_uuid();
  promotion uuid:=gen_random_uuid();
  promotion_code uuid;
  reward_config jsonb;
  snapshot jsonb;
  review jsonb;
  items jsonb;
  payment jsonb:='[{"status":"received","payment_type":"cash","amount":20}]';
  token text;
  failed boolean;
begin
  set local session_replication_role='replica';
  insert into public.organizations(id,name,slug) values(org,'Club','club-checkout-fixture'),(foreign_org,'Foreign','foreign-checkout-fixture');
  insert into public.saas_plans(code,title,enabled_features) values('invoice_club_fixture','Fixture','{"customer_club":true,"taxpayer_system":true}');
  insert into public.saas_org_settings(org_id,slug,plan_code,status)
    values(org,'club-checkout-fixture','invoice_club_fixture','active'),(foreign_org,'foreign-checkout-fixture','invoice_club_fixture','active');
  insert into auth.users(id) values(operator);
  insert into public.profiles(id,org_id) values(operator,org);
  insert into public.org_roles(id,org_id,title) values(role_id,org,'Operator');
  insert into public.user_organization_memberships(user_id,org_id,role_id) values(operator,org,role_id);
  insert into public.customers(id,org_id,full_name) values(customer,org,'Customer'),(foreign_customer,foreign_org,'Foreign customer');
  insert into public.products(id,org_id,name,product_type,category,stock)
    values(product,org,'Fixture item','goods','fixture-group',5);
  insert into public.customer_club_level_settings(org_id,settings)
    values(org,'{"levels":[{"key":"normal","label":"Normal"},{"key":"gold","label":"Gold","min_purchase_count":1}]}');
  set local session_replication_role='origin';

  insert into public.customer_discount_codes(id,org_id,code,title,discount_type,discount_value,max_discount_amount,max_uses,invoice_conditions)
  values(code_id,org,'TESTROW','Row coupon','percent',50,20,1,
    '[{"field":"invoiceItems","operator":"table_any","value":[
       {"field":"__workflow_related__product_id::products::category","operator":"eq","value":"fixture-group"},
       {"field":"__workflow_related__product_id::products::stock","operator":"gte","value":3},
       {"field":"quantity","operator":"gte","value":2},
       {"field":"discount","operator":"lte","value":10}
     ]},{"field":"payments","operator":"table_any","value":[{"field":"payment_type","operator":"eq","value":"cash"}]}]');
  insert into public.customer_loyalty_rules(id,org_id,name,rule_type,reward_type,reward_percent,config)
    values(plan_id,org,'Current purchase','invoice_discount','percent',10,
      '{"timing":{"mode":"personal","days":7},"usage_mode":"once","per_customer_max_uses":1,
        "notifications":{"condition_met":{"enabled":true,"actions":[{"type":"send_sms","config":{"message":"{{plan_expires_at}}"}}]}}}');
  reward_config := '{"timing":{"mode":"fixed"},"target_level":"gold","usage_mode":"once","rewards":[
    {"key":"promotion-code","title":"Promotion coupon","kind":"discount","discount_type":"amount","value":20,
      "invoice_conditions":[{"field":"invoiceItems","operator":"table_any","value":[{"field":"quantity","operator":"gte","value":2}]}]
    }]}';
  insert into public.customer_loyalty_rules(id,org_id,name,rule_type,config)
    values(promotion,org,'Promotion','leveling',reward_config);
  perform public._customer_club_issue_plan(r,customer,'fixture',null,null,null,0,current_date)
    from public.customer_loyalty_rules r where id=promotion;
  select discount_code_id into strict promotion_code from public.customer_club_awards where org_id=org and rule_id=promotion;
  perform pg_temp.assert((select jsonb_array_length(invoice_conditions)=1 from public.customer_discount_codes where id=promotion_code),
    'Issued code did not inherit its invoice conditions.');
  items := jsonb_build_array(
    jsonb_build_object('product_id',product,'commission_product_module','products','quantity',2,'unit_price',50,'discount',10,'vat',10,'total_price',99,'order_index',2),
    jsonb_build_object('quantity',1,'unit_price',100,'vat',5,'total_price',105,'order_index',1));
  snapshot := public._invoice_club_calculate(jsonb_build_object('org_id',org,'customer_id',customer,
    'invoiceItems',items,'payments','[]'::jsonb,'club_discount_selections',jsonb_build_array('text:TESTROW')),false,false);
  perform pg_temp.assert(jsonb_array_length(snapshot->'issues')=1,'A payment condition was ignored.');
  insert into public.invoices(id,org_id,customer_id,name,status,"invoiceItems",payments,global_discount_type,global_discount_value,club_discount_selections)
    values(invoice,org,customer,'Club sale','created',items,payment,'amount',10,jsonb_build_array('text:TESTROW','plan:'||plan_id,'code:'||code_id));
  select club_discount_snapshot,public_token into snapshot,token from public.invoices where id=invoice;
  perform pg_temp.assert(jsonb_array_length(snapshot->'applications')=2,'Two identifiers redeemed the same code twice.');
  perform pg_temp.assert((snapshot#>>'{rows,0,club}')::numeric=20 and (snapshot#>>'{rows,1,club}')::numeric=0,'Wrong eligible rows or cap.');
  perform pg_temp.assert((snapshot->>'clubGlobal')::numeric=17.2 and (snapshot->>'total')::numeric=154.8,'Wrong ordinary ordering or total.');
  perform pg_temp.assert((select count(*)=1 from public.customer_discount_redemptions where org_id=org and invoice_id=invoice),'Coupon was not recorded once.');
  perform pg_temp.assert((select count(*)=1 from public.customer_club_invoice_plan_uses where org_id=org and invoice_id=invoice),'Plan use was not recorded.');
  perform pg_temp.assert((select count(*)=1 from public.customer_club_notification_queue
    where org_id=org and customer_id=customer and event_key='condition_met' and context->>'invoice_id'=invoice::text
      and context->>'plan_expires_at' is not null and context->>'plan_duration_days'='7'),
    'The discount message is missing its personal expiration.');
  perform pg_temp.assert((public.get_public_invoice_club_discount(token)#>>'{rows,1,club}')::numeric=20,'Online row order diverged from the invoice.');
  perform pg_temp.assert(public.get_public_invoice_club_discount('TOKENNOTTHERE') is null,'Unknown token exposed online amounts.');
  perform pg_temp.assert(has_function_privilege('anon','public.invoice_club_checkout(uuid,uuid,jsonb)','execute') is false,'Anonymous checkout executable.');

  failed := false;
  begin
    insert into public.invoices(org_id,customer_id,name,"invoiceItems",payments,club_discount_selections)
      values(org,customer,'Repeated code',items,payment,jsonb_build_array('code:'||code_id));
  exception when raise_exception then failed:=true;
  end;
  perform pg_temp.assert(failed,'One-use coupon was redeemed again.');
  update public.products set stock=0 where id=product;
  update public.invoices set payments='[{"status":"received","payment_type":"cash","amount":25}]' where id=invoice;
  perform pg_temp.assert((select total_invoice_amount=154.8 from public.invoices where id=invoice),
    'The historical stock condition was re-applied while updating payment.');

  perform set_config('request.jwt.claim.sub',operator::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform pg_temp.assert(public.invoice_club_checkout(foreign_customer,null,null)='{"options":[],"awards":[]}'::jsonb,'Foreign customer options leaked.');
  reward_config := jsonb_set(reward_config,'{rewards,0,value}','25');
  perform pg_temp.assert(public.save_customer_club_level_discounts(promotion,jsonb_build_object('config',reward_config))=1,
    'Propagation preview did not count the unused code.');
  perform public.save_customer_club_level_discounts(promotion,jsonb_build_object('config',reward_config),false);
  perform pg_temp.assert((select discount_value=20 from public.customer_discount_codes where id=promotion_code),
    'Saving a template for future codes changed the existing code.');
  perform public.save_customer_club_level_discounts(promotion,jsonb_build_object('config',reward_config),true);
  perform pg_temp.assert((select discount_value=25 and metadata ? 'award_id' from public.customer_discount_codes where id=promotion_code),
    'The approved change did not preserve the issued code identity.');
  perform pg_temp.assert((select value=25 from public.customer_club_awards where discount_code_id=promotion_code),
    'Customer award view disagreed with the updated code.');
  review := public.invoice_taxpayer_financials(invoice);
  perform pg_temp.assert((review->>'oldTotal')::numeric=154.8 and (review->>'newTotal')::numeric=154.17,'Wrong official discount allocation or VAT.');
  perform public.invoice_taxpayer_financials(invoice,review->>'revision');
  select taxpayer_financial_snapshot into snapshot from public.invoices where id=invoice;
  perform pg_temp.assert((snapshot#>>'{rows,0,discount}')::numeric+(snapshot#>>'{rows,1,discount}')::numeric=56,
    'Official row discounts do not contain all ordinary and club discounts.');
  perform pg_temp.assert((select total_invoice_amount=(snapshot->>'total')::numeric from public.invoices where id=invoice),
    'Stored fiscal total disagrees with official rows.');
  perform set_config('request.jwt.claim.role','service_role',true);
  perform set_config('request.jwt.claim.sub','',true);
  insert into public.taxpayer_invoice_submissions(org_id,invoice_id,fiscal_id,status,invoice_subject,request_payload)
  select org,invoice,'FIXTURE','sending','1',jsonb_build_object('_kalam_debug',jsonb_build_object('invoice_revision',i.updated_at))
  from public.invoices i where i.id=invoice;
  failed := false;
  begin
    update public.invoices set global_discount_value=11 where id=invoice;
  exception when raise_exception then failed:=true;
  end;
  perform pg_temp.assert(failed,'Official invoice could be repriced after submission began.');
end
$$;
rollback;
