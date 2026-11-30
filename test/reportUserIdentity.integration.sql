-- Run against an isolated database with phase 631 applied.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.assert(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%',label; end if; end
$$;
do $$
declare
  caller uuid:=gen_random_uuid();
  client uuid:=gen_random_uuid();
  foreign_client uuid:=gen_random_uuid();
  org uuid:=gen_random_uuid();
  foreign_org uuid:=gen_random_uuid();
  result record;
begin
  set local session_replication_role='replica';
  insert into public.organizations(id,name,slug) values(org,'Report fixture','report-identity-local'),(foreign_org,'Other','report-identity-other');
  insert into auth.users(id) values(caller),(client),(foreign_client);
  insert into public.profiles(id,org_id,full_name) values(caller,org,'کارشناس آزمون'),(client,foreign_org,'نام مشترک'),(foreign_client,foreign_org,'کاربر سازمان دیگر');
  insert into public.user_organization_memberships(org_id,user_id,is_active) values
    (org,caller,true),(org,client,false),(foreign_org,client,true),(foreign_org,foreign_client,false);
  set local session_replication_role='origin';

  perform set_config('request.jwt.claim.sub',caller::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  select * into strict result from public.get_report_user_identities(array[client],p_org_id=>foreign_org);
  perform pg_temp.assert(result.lifecycle_state='inactive' and result.display_name='نام مشترک','Inactive report user lost its name or scoped status.');
  perform pg_temp.assert(not exists(select from public.get_report_user_identities(array[foreign_client],p_org_id=>foreign_org)),
    'A user from another organization was exposed.');

  perform set_config('request.jwt.claim.role','service_role',true);
  perform set_config('request.jwt.claim.sub','',true);
  delete from public.user_organization_memberships where org_id=org and user_id=client;
  select * into strict result from public.get_report_user_identities(array[client],p_org_id=>org);
  perform pg_temp.assert(result.lifecycle_state='deleted' and result.display_name='نام مشترک','Deleted membership lost its historical name.');
  select * into strict result from public.get_report_user_identities(array[client],p_org_id=>foreign_org);
  perform pg_temp.assert(result.lifecycle_state='active','Removing one membership changed another organization.');

  delete from auth.users where id=foreign_client;
  select * into strict result from public.get_report_user_identities(p_query=>'کاربر سازمان',p_org_id=>foreign_org);
  perform pg_temp.assert(result.id=foreign_client and result.lifecycle_state='deleted' and result.display_name='کاربر سازمان دیگر',
    'Account cascade lost its organization history.');
  perform pg_temp.assert(not has_function_privilege('anon','public.get_report_user_identities(uuid[],text,integer,integer,uuid)','execute'),
    'Anonymous identity access was granted.');
end
$$;
rollback;
