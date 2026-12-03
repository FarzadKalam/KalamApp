// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const schema=readFileSync('database_v1_bootstrap_clean.sql','utf8');
const migration=readFileSync('database_v1_phase636_instagram_inbox_identity_access.sql','utf8');
const org='71000000-0000-4000-8000-000000000001',foreign='71000000-0000-4000-8000-000000000002';
const user='72000000-0000-4000-8000-000000000001',role='73000000-0000-4000-8000-000000000001';
let db:PGlite,provider:string,page:string,conversation:string,contact:string,customer:string;
const scalar=async(sql:string,args:any[]=[]) => (await db.query<any>(sql,args)).rows[0]?.result;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
    create function auth.role() returns text language sql as $$select 'authenticated'::text$$;
    create function current_org_id() returns uuid language sql as $$select nullif(current_setting('test.org',true),'')::uuid$$;
    create table organizations(id uuid primary key,name text);
    create table org_roles(id uuid primary key,org_id uuid,parent_id uuid,permissions jsonb);
    create table profiles(id uuid primary key,org_id uuid,role_id uuid);
    create table customers(id uuid primary key default gen_random_uuid(),org_id uuid,instagram_id text,assignee_id uuid,assignee_type text,assignee_role_id uuid);
    create table suppliers(like customers including all);create table employees(like customers including all);
    create table tags(id uuid primary key default gen_random_uuid(),org_id uuid,title text,color text);
    create table record_tags(id uuid default gen_random_uuid(),org_id uuid,module_id text,record_id text,tag_id uuid,created_by uuid);
    create table saas_org_settings(org_id uuid primary key,plan_code text,billing_readonly boolean default false);
    create table saas_plans(code text primary key,included_quotas jsonb default '{}',enabled_features jsonb default '{}');
    create table saas_org_entitlements(org_id uuid,item_kind text,entitlement_code text,quantity numeric,state text,expires_at timestamptz);
    create table saas_catalog_items(code text unique,title text,description text,item_kind text,entitlement_code text,quantity numeric,price_irt numeric,billing_cycle text,is_active boolean,is_public boolean,sort_order integer);
    create function org_is_saas_admin(uuid) returns boolean language sql as $$select false$$;
    create function org_has_plan_feature(uuid,text,boolean) returns boolean language sql as $$select true$$;
    insert into organizations values('${org}','O'),('${foreign}','F');
    insert into org_roles values('${role}','${org}',null,'{"instagram_conversations":{"view":true,"edit":true,"record_scope":"all","fields":{"manage_access":true}},"instagram_comments":{"view":false}}');
    insert into profiles values('${user}','${org}','${role}');
    insert into saas_plans values('cloud_growth','{"instagram_accounts":4}','{"instagram_inbox":true}');
    insert into saas_org_settings values('${org}','cloud_growth',false);
    select set_config('test.org','${org}',false),set_config('test.user','${user}',false);`);
  for(const table of ['instagram_providers','instagram_accounts','instagram_contacts','instagram_conversations','instagram_messages','instagram_comments','instagram_social_media','instagram_webhook_events','instagram_outbound_jobs','instagram_conversation_links','instagram_conversation_access_grants','instagram_interaction_events','instagram_product_showcases']) {
    const sql=schema.match(new RegExp(String.raw`CREATE TABLE public\.${table} \([\s\S]*?\n\);`))?.[0];
    if(!sql)throw new Error(table);
    await db.exec(sql.replace(/webhook_secret text DEFAULT .* NOT NULL,/,'webhook_secret text DEFAULT \'secret\' NOT NULL,'));
    await db.exec(`alter table ${table} add primary key(id)`);
  }
  await db.exec(`alter table instagram_providers add unique(org_id,name);alter table instagram_accounts add unique(provider_id,provider_account_id);
    alter table instagram_conversations add unique(provider_id,account_id,provider_thread_id);
    alter table instagram_messages add unique(conversation_id,provider_message_id);alter table instagram_comments add unique(provider_id,provider_comment_id);`);
  const identity=await db.query<{is_identity:string}>("select is_identity from information_schema.columns where table_name='instagram_webhook_events' and column_name='bridge_seq'");
  if(identity.rows[0]?.is_identity==='NO')await db.exec('alter table instagram_webhook_events alter column bridge_seq add generated always as identity');
  await db.exec(readFileSync('database_v1_phase635_managed_instagram_connections.sql','utf8'));
  const scope=schema.match(/CREATE FUNCTION public\.kalam_can_view_module_record_by_assignee\([\s\S]*?\n\$\$;/)?.[0];
  if(!scope)throw new Error('central scope function missing');await db.exec(scope);
  await db.exec(migration);await db.exec(migration);
  await db.exec(`alter table customers add column full_name text;alter table customers add column business_name text;
    create table marketing_leads(id uuid primary key default gen_random_uuid(),org_id uuid,name text);
    create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
    create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;`);
  const assets=schema.match(/CREATE TABLE public\.file_assets \([\s\S]*?\n\);/)?.[0];
  if(!assets)throw new Error('File assets definition missing');
  await db.exec(assets);
  await db.exec('alter table file_assets add primary key(id);alter table file_assets add unique(storage_bucket,storage_path)');
  const mediaMigration=readFileSync('database_v1_phase637_instagram_inbox_media_search_and_actions.sql','utf8')
    .replace(/^create index[^;]+public\.gin_trgm_ops\);/gm,'');
  try {await db.exec(mediaMigration);await db.exec(mediaMigration);}catch(error:any){console.error('Migration location',error.position,error.internalPosition,error.where,mediaMigration.slice(Number(error.position)-200,Number(error.position)+200));throw error;}
  provider=await scalar(`insert into instagram_providers(org_id,name,is_central,is_active) values($1,'Central',true,true)returning id result`,[org]);
  page=await scalar(`insert into instagram_accounts(org_id,provider_id,central_provider_id,provider_account_id,username) values($1,$2,$2,'remote','page')returning id result`,[org,provider]);
  contact=await scalar(`insert into instagram_contacts(org_id,account_id,instagram_scoped_id,username)values($1,$2,'scoped','person')returning id result`,[org,page]);
  conversation=await scalar(`insert into instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id)values($1,$2,$3,$4,'scoped')returning id result`,[org,provider,page,contact]);
  customer=await scalar(`insert into customers(org_id,assignee_id,assignee_type)values($1,$2,'user')returning id result`,[org,user]);
  await db.query(`insert into instagram_conversation_links(org_id,conversation_id,target_module_id,target_record_id)values($1,$2,'customers',$3)`,[org,conversation,customer]);
},60000);
afterAll(async()=>{await db?.close();});

describe.sequential('Instagram inbox access and resumable connections',()=>{
  it('reuses the same reservation and consumes paid capacity without touching an uncertain purchase',async()=>{
    const s=await scalar('select instagram_reserve_connection($1,$2,$3) result',[org,user,provider]);
    const repeat=await scalar('select instagram_reserve_connection($1,$2,$3) result',[org,user,provider]);
    expect(repeat.id).toBe(s.id);
    await db.query(`update instagram_providers set capacity_operation='{"status":"uncertain","target":5}' where id=$1`,[provider]);
    expect(await scalar('select instagram_claim_paid_capacity($1,$2,4,3) result',[provider,s.id])).toBe(true);
    expect(await scalar("select capacity_operation->>'status' result from instagram_providers where id=$1",[provider])).toBe('uncertain');
  });
  it('matches linked CRM assignees and denies null or foreign organization context',async()=>{
    const condition={field:'linked_assignee_is_me',operator:'is_true'};
    await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view_conditions}',$1) where id=$2`,[{conditions_all:[condition]},role]);
    expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(true);
    await db.query('update customers set assignee_id=null where id=$1',[customer]);
    expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
    await db.exec(`select set_config('test.org','',false)`);
    expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
    await db.exec(`select set_config('test.org','${foreign}',false)`);
    expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
    await db.exec(`select set_config('test.org','${org}',false)`);
  });
  it('persists central tags atomically and uses exact membership for advanced access',async()=>{
    await db.query(`update org_roles set permissions=permissions #- '{instagram_conversations,view_conditions}' where id=$1`,[role]);
    const tag=await scalar(`insert into tags(org_id,title)values($1,'فروش')returning id result`,[org]);
    await db.query('select instagram_save_conversation_details($1,$2,null,null)',[conversation,[{id:tag,title:'فروش',color:'blue'}]]);
    expect(await scalar(`select count(*)::integer result from record_tags where record_id=$1`,[conversation])).toBe(1);
    expect(await scalar('select kalam_matches_instagram_conversation_condition($1,$2) result',[conversation,{field:'tags',operator:'contains',value:['فروش']}])).toBe(true);
    expect(await scalar('select record_scope_condition_matches($1,$2) result',[{tags:['فروشگاه']},{field:'tags',operator:'contains',value:'فروش'}])).toBe(false);
  });
  it('does not grant comment visibility from direct permission',async()=>{
    const media=await scalar(`insert into instagram_social_media(org_id,provider_id,account_id,provider_media_id,media_type)values($1,$2,$3,'post','post')returning id result`,[org,provider,page]);
    const comment=await scalar(`insert into instagram_comments(org_id,provider_id,account_id,media_id,provider_comment_id,content_text)values($1,$2,$3,$4,'comment','text')returning id result`,[org,provider,page,media]);
    expect(await scalar('select kalam_can_access_instagram_comment($1,$2) result',[comment,org])).toBe(false);
  });
  it('rejects a multi-page card that includes a page from another organization',async()=>{
    const other=await scalar(`insert into instagram_accounts(org_id,provider_id,provider_account_id,username)values($1,$2,'foreign','foreign')returning id result`,[foreign,provider]);
    await expect(db.query(`insert into instagram_product_showcases(org_id,name,account_ids)values($1,'Card',$2)`,[org,[page,other]])).rejects.toThrow('سازمان');
  });
  it('keeps the existing contact link when replacement validation fails',async()=>{
    const other=await scalar('insert into customers(org_id)values($1)returning id result',[foreign]);
    await expect(db.query('select instagram_replace_conversation_links($1,$2,$3,$4)',[org,conversation,user,[{target_module_id:'customers',target_record_id:other}]])).rejects.toThrow('سازمان');
    expect(await scalar('select target_record_id result from instagram_conversation_links where conversation_id=$1',[conversation])).toBe(customer);
  });
});
