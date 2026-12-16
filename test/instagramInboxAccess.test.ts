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
  await db.exec(`alter table profiles add column full_name text;alter table customers add column full_name text;alter table customers add column business_name text;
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
  it('shares a CRM link by username across pages without merging scoped identities',async()=>{
    const secondPage=await scalar(`insert into instagram_accounts(org_id,provider_id,provider_account_id,username)values($1,$2,'page-two','second_page')returning id result`,[org,provider]);
    const secondContact=await scalar(`insert into instagram_contacts(org_id,account_id,instagram_scoped_id,username)values($1,$2,'different-scoped-id','PERSON')returning id result`,[org,secondPage]);
    const secondConversation=await scalar(`insert into instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id)values($1,$2,$3,$4,'other-thread')returning id result`,[org,provider,secondPage,secondContact]);
    expect(await scalar('select count(*)::integer result from instagram_identity_links($1)',[secondConversation])).toBe(1);
    const lead=await scalar(`insert into marketing_leads(org_id,name)values($1,'Customer lead')returning id result`,[org]);
    await db.query('select instagram_replace_conversation_links($1,$2,$3,$4)',[org,secondConversation,user,[{target_module_id:'customers',target_record_id:customer},{target_module_id:'marketing_leads',target_record_id:lead}]]);
    expect(await scalar('select count(*)::integer result from instagram_identity_links($1)',[conversation])).toBe(2);
    expect(await scalar('select count(distinct instagram_scoped_id)::integer result from instagram_contacts where id=any($1)',[[contact,secondContact]])).toBe(2);
  });
  it('ranks username before display name and text and returns no other organization',async()=>{
    await db.query(`update instagram_contacts set username='priority_lookup',display_name='Ordinary name' where id=$1`,[contact]);
    const otherContact=await scalar(`insert into instagram_contacts(org_id,account_id,instagram_scoped_id,username,display_name)values($1,$2,'third','another','priority_lookup name')returning id result`,[org,page]);
    const otherConversation=await scalar(`insert into instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id)values($1,$2,$3,$4,'third')returning id result`,[org,provider,page,otherContact]);
    const rows=(await db.query<any>('select instagram_search_conversations($1,null,$2,0,50) result',['priority_lookup',[]])).rows;
    expect(rows.map(row=>row.result.id).slice(0,2)).toEqual([conversation,otherConversation]);
    await db.exec(`select set_config('test.org','${foreign}',false)`);
    expect((await db.query('select instagram_search_conversations($1,null,$2,0,50)',['priority_lookup',[]])).rows).toHaveLength(0);
    await db.exec(`select set_config('test.org','${org}',false)`);
  });
  it('bounds media claims, rejects a foreign source, and keeps private media out of public storage',async()=>{
    const id=await scalar(`select instagram_enqueue_media_cache($1,$2,null,$2,'account_avatar',$3,'https://scontent.cdninstagram.com/avatar.jpg') result`,[org,page,'account_avatar:'+page+':main']);
    await expect(db.query(`select instagram_enqueue_media_cache($1,$2,null,$2,'account_avatar','foreign','https://scontent.cdninstagram.com/avatar.jpg')`,[foreign,page])).rejects.toThrow('سازمان');
    expect((await db.query('select * from instagram_claim_media_cache(1,$1)',[org])).rows).toHaveLength(1);
    expect((await db.query('select * from instagram_claim_media_cache(1,$1)',[org])).rows).toHaveLength(0);
    const digest='a'.repeat(64),path=`per_org/${org}/instagram/cache/${digest}.jpg`;
    expect(await scalar('select instagram_complete_media_cache($1,$2,$3,$4,$5,$6,$7,$8) result',[id,'images',path,'https://api.example.test/storage/v1/object/public/images/'+path,'image/jpeg',10,digest,'https://scontent.cdninstagram.com/avatar.jpg'])).toBe(true);
    expect(await scalar('select status result from instagram_media_cache where id=$1',[id])).toBe('ready');
    expect(await scalar('select count(*)::integer result from file_assets where org_id=$1',[org])).toBe(1);
    expect(await scalar(`select has_function_privilege('authenticated','public.instagram_complete_media_cache(uuid,text,text,text,text,bigint,text,text)','EXECUTE') result`)).toBe(false);
  });
  it('derives the page from a message conversation and records a native reply without another send',async()=>{
    const firstMessage=await scalar(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type,attachment_url)values($1,$2,'inbound','native-original','image','https://scontent.cdninstagram.com/message.jpg')returning id result`,[org,conversation]);
    expect(await scalar(`select account_id result from instagram_media_cache where source_record_id=$1`,[firstMessage])).toBe(page);
    const reply=await scalar(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type,provider_payload)values($1,$2,'inbound','native-reply','text','{"message":{"reply_to":{"mid":"native-original"}}}')returning reply_to_message_id result`,[org,conversation]);
    expect(reply).toBe(firstMessage);
    expect(await scalar('select count(*)::integer result from instagram_outbound_jobs')).toBe(0);
  });
  it('does not replay a message to Studio when adding a local like',async()=>{
    const messageId=await scalar(`select id result from instagram_messages where provider_message_id='native-original'`);
    const client=await scalar(`insert into instagram_bridge_clients(org_id,name,token_hash)values($1,'Studio','test-token-hash')returning id result`,[org]);
    await db.query(`insert into instagram_bridge_accounts(org_id,client_id,account_id)values($1,$2,$3)`,[org,client,page]);
    const before=await scalar(`select count(*)::integer result from instagram_webhook_events where event_type='bridge_message'`);
    expect(await scalar('select instagram_like_message($1,true) result',[messageId])).toMatchObject({liked:true,count:1});
    expect(await scalar(`select count(*)::integer result from instagram_webhook_events where event_type='bridge_message'`)).toBe(before);
    await db.query('update saas_org_settings set billing_readonly=true where org_id=$1',[org]);
    await expect(db.query('select instagram_like_message($1,false)',[messageId])).rejects.toThrow('خواندنی');
    await db.query('update saas_org_settings set billing_readonly=false where org_id=$1',[org]);
  });
});

describe.sequential('Shared Instagram unread and page access',()=>{
 const otherUser='72000000-0000-4000-8000-000000000003';
 const key=()=> 'instagram:'+conversation;
 const unread=()=>scalar('select instagram_unread_state($1) result',[conversation]);
 let lastMessage:string;
 beforeAll(async()=>{
  const uuid=schema.match(/CREATE FUNCTION public\.kalam_try_uuid\([\s\S]*?\n\$\$;/)?.[0];if(!uuid)throw new Error('UUID parser missing');await db.exec(uuid);
  const table=schema.match(/CREATE TABLE public\.communication_read_cursors \([\s\S]*?\n\);/)?.[0];if(!table)throw new Error('Read cursor schema');
  await db.exec(table);
  await db.exec(`alter table communication_read_cursors add primary key(org_id,user_id,channel,conversation_key);
   alter table communication_read_cursors enable row level security;
   create function mark_messaging_read_v2(p_channel text default null,p_conversation_key text default null,p_read_through_at timestamptz default null,p_read_through_id text default null,p_entries jsonb default '[]')returns boolean language sql as $$select true$$;
   create function get_notification_unread_summary_v2(p_variant text default null)returns table(section text,unread_count integer)language sql as $$select 'notes'::text,7$$;
   update org_roles set permissions='{"instagram_conversations":{"view":true,"edit":true,"record_scope":"all"},"instagram_comments":{"view":true},"__settings_tabs":{"view":true,"edit":true}}' where id='${role}';
   insert into profiles values('${otherUser}','${org}','${role}',null);
   select set_config('test.org','${org}',false),set_config('test.user','${user}',false);`);
  await db.exec(`create publication supabase_realtime;
   alter table instagram_conversations enable row level security;
   create policy isolated_legacy_conversation_select on instagram_conversations for select to authenticated using(org_id=current_org_id() and kalam_can_access_instagram_conversation(id,org_id));
   grant select on instagram_conversations,communication_read_cursors to authenticated;grant usage on schema auth to authenticated;`);
  for(const name of ['database_v1_phase640_instagram_shared_inbox_access.sql','database_v1_phase641_instagram_native_history.sql']){
   const sql=readFileSync(name,'utf8');await db.exec(sql);await db.exec(sql);
  }
 },60000);
 it('shares a seen boundary across authorized viewers and preserves existing central channels',async()=>{
  expect(await scalar("select count(*)::integer result from pg_publication_tables where pubname='supabase_realtime' and tablename in ('instagram_messages','instagram_conversations','communication_read_cursors')")).toBe(3);
  lastMessage=await scalar(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type)values($1,$2,'inbound','shared-last','text')returning id result`,[org,conversation]);
  expect((await unread()).unread_count).toBeGreaterThan(0);
  expect(await scalar('select mark_messaging_read_v2($1,$2,null,$3) result',['instagram',key(),lastMessage])).toBe(true);
  await db.exec(`select set_config('test.user','${otherUser}',false)`);
  expect(await unread()).toMatchObject({unread_count:0,manual_unread:false});
  expect(await scalar("select unread_count result from get_notification_unread_summary_v2(null)where section='notes'")).toBe(7);
  expect(await scalar("select count(*)::integer result from communication_read_cursors where channel='instagram'")).toBe(1);
 });
 it('supports manual unread without inventing messages and clears it after a shared read',async()=>{
  expect(await scalar('select mark_messaging_unread_v2($1,$2) result',['instagram',key()])).toBe(true);
  expect(await unread()).toMatchObject({unread_count:1,manual_unread:true});
  await db.exec(`select set_config('test.user','${user}',false)`);
  await db.query('select mark_messaging_read_v2($1,$2,null,$3)',['instagram',key(),lastMessage]);
  expect(await unread()).toMatchObject({unread_count:0,manual_unread:false});
 });
 it('does not count duplicate inserts and maintains unread counters after deletion',async()=>{
  const before=await scalar('select inbound_count::integer result from instagram_conversations where id=$1',[conversation]);
  await db.query(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type)values($1,$2,'inbound','shared-last','text')on conflict(conversation_id,provider_message_id)do nothing`,[org,conversation]);
  expect(await scalar('select inbound_count::integer result from instagram_conversations where id=$1',[conversation])).toBe(before);
  const extra=await scalar(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type)values($1,$2,'inbound','shared-extra','text')returning id result`,[org,conversation]);
  expect((await unread()).unread_count).toBe(1);
  await db.query('delete from instagram_messages where id=$1',[extra]);
  expect((await unread()).unread_count).toBe(0);
  await expect(db.query('update instagram_conversations set inbound_count=999 where id=$1',[conversation])).rejects.toThrow('مرکزی');
 });
 it('overrides inherited record conditions per page while retaining base module permission',async()=>{
  await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view_conditions}',$1)where id=$2`,[{conditions_all:[{field:'status',operator:'eq',value:'impossible'}]},role]);
  expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
  const rule={id:'rule',title:'Sales',scope:'direct',user_ids:[user],role_ids:[],conditions_all:[],conditions_any:[]};
  await db.query('select instagram_save_page_access($1,$2,$3,$4)',[page,'custom','inherit',[rule]]);
  expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(true);
  await db.exec(`select set_config('test.user','${otherUser}',false)`);
  expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
  await db.exec(`select set_config('test.user','${user}',false)`);
  await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view}','false')where id=$1`,[role]);
  expect(await scalar('select kalam_can_access_instagram_conversation($1,$2) result',[conversation,org])).toBe(false);
  await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view}','true')where id=$1`,[role]);
  await expect(db.query('select instagram_save_page_access($1,$2,$3,$4)',[page,'custom','inherit',[{...rule,user_ids:['72000000-0000-4000-8000-000000000099']}]] )).rejects.toThrow('سازمان');
  await db.query('select instagram_save_page_access($1,$2,$3,$4)',[page,'inherit','inherit',[]]);
  await db.query(`update org_roles set permissions=permissions #- '{instagram_conversations,view_conditions}' where id=$1`,[role]);
 });
 it('matches multiple page rules, central tag membership and the linked CRM assignee under RLS',async()=>{
  await db.query(`update customers set assignee_id=$1,assignee_type='user' where id=$2`,[user,customer]);
  const rule={id:'sales',title:'Sales',scope:'direct',user_ids:[],role_ids:[role],conditions_all:[{field:'tags',operator:'contains',value:['فروش']},{field:'linked_assignee_is_me',operator:'is_true'}],conditions_any:[]};
  await db.query('select instagram_save_page_access($1,$2,$3,$4)',[page,'custom','inherit',[{...rule,id:'other',conditions_all:[{field:'tags',operator:'contains',value:['فروشگاه']}]},rule]]);
  await db.exec('set role authenticated');
  expect(await scalar('select count(*)::integer result from instagram_conversations where id=$1',[conversation])).toBe(1);
  await db.exec(`reset role;select set_config('test.user','${otherUser}',false);set role authenticated`);
  expect(await scalar('select count(*)::integer result from instagram_conversations where id=$1',[conversation])).toBe(0);
  expect(await scalar("select count(*)::integer result from communication_read_cursors where channel='instagram'")).toBe(0);
  await db.exec(`reset role;select set_config('test.user','${user}',false)`);
  await db.query('select instagram_save_page_access($1,$2,$3,$4)',[page,'inherit','inherit',[]]);
 });
 it('fails closed for foreign organization context and a forged seen reference',async()=>{
  expect(await scalar('select mark_messaging_read_v2($1,$2,null,$3) result',['instagram',key(),'00000000-0000-4000-8000-000000000000'])).toBe(false);
  await db.exec(`select set_config('test.org','${foreign}',false)`);
  expect(await scalar('select instagram_shared_unread_total() result')).toBe(0);
  expect(await scalar('select mark_messaging_unread_v2($1,$2) result',['instagram',key()])).toBe(false);
  await db.exec(`select set_config('test.org','${org}',false)`);
  expect(await scalar(`select has_function_privilege('authenticated','public.instagram_write_shared_read(text,text,boolean)','EXECUTE') result`)).toBe(false);
 });
 it('imports native history once without replaying Studio or sending messages',async()=>{
  expect(await scalar('select instagram_claim_history($1,$2) result',[org,conversation])).toBe(true);
  expect(await scalar('select instagram_claim_history($1,$2) result',[org,conversation])).toBe(false);
  const history=[{provider_message_id:'native-import',direction:'outbound',message_type:'text',content_text:'Native',created_at:'2026-12-01T10:00:00Z',provider_payload:{},delivery_status:'sent'}];
  const before=await scalar(`select count(*)::integer result from instagram_webhook_events where event_type='bridge_message'`);
  expect(await scalar('select instagram_import_history($1,$2,$3) result',[org,conversation,history])).toBe(1);
  expect(await scalar('select instagram_import_history($1,$2,$3) result',[org,conversation,history])).toBe(0);
  expect(await scalar(`select source_app result from instagram_messages where provider_message_id='native-import'`)).toBe('instagram');
  expect(await scalar(`select count(*)::integer result from instagram_webhook_events where event_type='bridge_message'`)).toBe(before);
 });
});

describe.sequential('Inbox request cost regression with real access policies',()=>{
 const calls:any[][]=[['',null,[],0,51],['',null,[],50,51],['priority_lookup',null,[],0,51],['100%_',null,[],0,51]];
 let baseline:any[][],sibling:string,hidden:string;
 const search=async(args:any[]) => (await db.query<any>('select public.instagram_search_conversations($1,$2,$3,$4,$5) result',args)).rows.map(row=>row.result);
 beforeAll(async()=>{
  await db.exec(`reset role;
   update org_roles set permissions='{"instagram_conversations":{"view":true,"edit":true,"record_scope":"all"}}' where id='${role}';
   select set_config('test.org','${org}',false),set_config('test.user','${user}',false);
   grant select on instagram_contacts,instagram_messages,instagram_conversation_links,customers,marketing_leads to authenticated;`);
  for(const table of ['instagram_contacts','instagram_messages','instagram_conversation_links'])await db.exec(`alter table ${table} enable row level security`);
  for(const name of ['instagram_contacts_org_select','instagram_messages_access_select','instagram_links_access_select']){
   const policy=schema.match(new RegExp(`CREATE POLICY ${name} [\\s\\S]*?;`))?.[0];
   if(!policy)throw new Error(name);await db.exec(policy);
  }
  for(let i=0;i<65;i++){
   const cid=await scalar(`insert into instagram_contacts(org_id,account_id,instagram_scoped_id,username)values($1,$2,$3,$4)returning id result`,[org,page,'cost-'+i,i===0?'PRIORITY_LOOKUP':i===1?'100%_sale':'cost_'+i]);
   const id=await scalar(`insert into instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id,last_message_at,status)values($1,$2,$3,$4,$5,'2026-12-05T20:00:00Z',$6)returning id result`,[org,provider,page,cid,'cost-'+i,i===2?'closed':'open']);
   if(i===0)sibling=id;if(i===2)hidden=id;
  }
  await db.query(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type,content_text)
   select org_id,id,'inbound','cost-'||id,'text','Cost test' from instagram_conversations where org_id=$1`,[org]);
  const previous=readFileSync('database_v1_phase642_instagram_history_reconciliation.sql','utf8').match(/CREATE OR REPLACE FUNCTION public\.instagram_search_conversations\([\s\S]*?\n\$\$;/)?.[0];
  if(!previous)throw new Error('Canonical search missing');
  await db.exec(previous);
  await db.exec('set role authenticated');baseline=[];
  for(const args of calls)baseline.push(await search(args));
  await db.exec('reset role');
  for(const name of ['database_v1_phase650_instagram_inbox_request_cost.sql','database_v1_phase651_instagram_inbox_rls_query_plan.sql']){
   const migration=readFileSync(name,'utf8').replace(/\bconcurrently\b/gi,'');
   await db.exec(migration);await db.exec(migration);
  }
  await db.exec('set role authenticated');
 },60000);
 afterAll(async()=>{await db.exec('reset role');});
 it('preserves complete results, ranking, escaped search, unread state and stable pages',async()=>{
  for(let i=0;i<calls.length;i++)expect(await search(calls[i])).toEqual(baseline[i]);
  expect(baseline[0]).toHaveLength(51);
  expect(baseline[0].some(row=>baseline[1].some(next=>next.id===row.id))).toBe(true); // 51st row is the next-page sentinel.
  expect(baseline[3]).toHaveLength(1);
  const tags=await scalar('select tags result from instagram_conversations where id=$1',[conversation]);
  expect(tags.length).toBeGreaterThan(0);
  const tagged=await search(['',page,tags,0,50]);expect(tagged.map(row=>row.id)).toContain(conversation);
 });
 it('shares links only through an accessible matching username and deduplicates targets',async()=>{
  const links=await db.query<any>('select * from instagram_identity_links($1)',[sibling]);
  expect(links.rows.some(row=>row.target_record_id===customer)).toBe(true);
  expect(new Set(links.rows.map(row=>row.target_module_id+':'+row.target_record_id)).size).toBe(links.rows.length);
  expect((await db.query('select * from instagram_identity_links($1)',[hidden])).rows).toHaveLength(0);
 });
 it('keeps same-organization row restrictions effective in both RPCs',async()=>{
  await db.exec('reset role');
  await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view_conditions}',$1)where id=$2`,[{conditions_all:[{field:'status',operator:'eq',value:'closed'}]},role]);
  await db.exec('set role authenticated');
  expect((await search(['',null,[],0,100])).map(row=>row.id)).toEqual([hidden]);
  expect((await db.query('select * from instagram_identity_links($1)',[sibling])).rows).toHaveLength(0);
  await db.exec('reset role');await db.query(`update org_roles set permissions=permissions #- '{instagram_conversations,view_conditions}' where id=$1`,[role]);await db.exec('set role authenticated');
 });
 it('fails closed for missing organization, missing viewer and foreign organization',async()=>{
  for(const [organization,viewer] of [['',user],[org,''],[foreign,user]]){
   await db.query(`select set_config('test.org',$1,false),set_config('test.user',$2,false)`,[organization,viewer]);
   expect(await search(['',null,[],0,50])).toHaveLength(0);
   expect((await db.query('select * from instagram_identity_links($1)',[sibling])).rows).toHaveLength(0);
  }
  await db.query(`select set_config('test.org',$1,false),set_config('test.user',$2,false)`,[org,user]);
 });
 it('remains invoker-only and denies anonymous execution',async()=>{
  const functions=await db.query<any>(`select proname,prosecdef from pg_proc where proname in ('instagram_search_conversations','instagram_identity_links')`);
  expect(functions.rows.every(row=>row.prosecdef===false)).toBe(true);
  expect(await scalar(`select has_function_privilege('anon','public.instagram_identity_links(uuid)','EXECUTE') result`)).toBe(false);
 });
});

describe.sequential('Scalable search, unified ACL fast-path, and retention cleanup (phase 660 & 661)',()=>{
 const search=async(args:any[]) => (await db.query<any>('select public.instagram_search_conversations($1,$2,$3,$4,$5) result',args)).rows.map(row=>row.result);
 beforeAll(async()=>{
  await db.exec('reset role');
  const phase660=readFileSync('database_v1_phase660_instagram_scalability_search_and_rls.sql','utf8')
   .replace(/do \$\$[\s\S]*?create extension[\s\S]*?end \$\$;/gi,'')
   .replace(/^set search_path = .*$/gm,'')
   .replace(/\bconcurrently\b/gi,'')
   .replace(/^create index[^;]+gin_trgm_ops\);/gm,'');
  await db.exec(phase660);await db.exec(phase660);
  const phase661=readFileSync('database_v1_phase661_instagram_retention_and_cleanup.sql','utf8');
  await db.exec(phase661);await db.exec(phase661);
  await db.exec('set role authenticated');
 },60000);
 afterAll(async()=>{await db.exec('reset role');});
 it('keeps search ranking, message text matching, tag filter, and unread total fast and accurate',async()=>{
  await db.exec('reset role');
  await db.query(`insert into instagram_messages(org_id,conversation_id,direction,provider_message_id,message_type,content_text)
   values($1,$2,'inbound','persian-ad-msg','text','سلام درباره تبلیغات سوال داشتم')`,[org,conversation]);
  await db.exec('set role authenticated');
  const textHits=await search(['تبلیغات',null,[],0,50]);
  expect(textHits.map(row=>row.id)).toContain(conversation);
  expect(textHits[0].search_rank).toBe(4);
  const priorityHits=await search(['priority_lookup',null,[],0,50]);
  const thirdConv=await scalar(`select id result from instagram_conversations where org_id=$1 and provider_thread_id='third'`,[org]);
  expect(priorityHits.filter(row=>row.search_rank===1).map(row=>row.id)).toContain(conversation);
  expect(priorityHits.find(row=>row.id===thirdConv)?.search_rank).toBe(2);
  expect(priorityHits.findIndex(row=>row.id===conversation)).toBeLessThan(priorityHits.findIndex(row=>row.id===thirdConv));
  expect(await search(['100%_',null,[],0,50])).toHaveLength(1);
  expect(await scalar('select instagram_shared_unread_total() result')).toBeGreaterThanOrEqual(1);
 });
 it('prevents oracle leaks from direct candidate helper and enforces role view_conditions & foreign isolation',async()=>{
  expect((await db.query(`select * from public.instagram_search_conversation_candidates('تبلیغات',null)`)).rows.map(r=>r.id)).toContain(conversation);
  await db.exec('reset role');
  await db.query(`update org_roles set permissions=jsonb_set(permissions,'{instagram_conversations,view_conditions}',$1)where id=$2`,[{conditions_all:[{field:'status',operator:'eq',value:'closed'}]},role]);
  await db.exec('set role authenticated');
  expect((await db.query(`select * from public.instagram_search_conversation_candidates('تبلیغات',null)`)).rows).toHaveLength(0);
  expect(await search(['تبلیغات',null,[],0,50])).toHaveLength(0);
  await db.query(`select set_config('test.org',$1,false)`,[foreign]);
  expect((await db.query(`select * from public.instagram_search_conversation_candidates('تبلیغات',null)`)).rows).toHaveLength(0);
  expect(await search(['تبلیغات',null,[],0,50])).toHaveLength(0);
  await db.exec('reset role');
  await db.query(`update org_roles set permissions=permissions #- '{instagram_conversations,view_conditions}' where id=$1`,[role]);
  await db.query(`select set_config('test.org',$1,false)`,[org]);
  await db.exec('set role authenticated');
 });
 it('keeps instagram_search_conversations invoker-only and cleans stale logs/cache safely',async()=>{
  const functions=await db.query<any>(`select proname,prosecdef from pg_proc where proname in ('instagram_search_conversations','instagram_identity_links')`);
  expect(functions.rows.every(row=>row.prosecdef===false)).toBe(true);
  expect(await scalar(`select has_function_privilege('anon','public.instagram_search_conversation_candidates(text,uuid)','EXECUTE') result`)).toBe(false);
  await db.exec('reset role');
  await db.query(`insert into instagram_webhook_events(org_id,provider_id,provider_event_id,event_type,received_at)values
   ($1,$2,'old-raw','message',now()-interval '20 days'),
   ($1,$2,'old-bridge','bridge_message',now()-interval '20 days')`,[org,provider]);
  await db.query(`insert into instagram_media_cache(org_id,account_id,source_record_id,source_kind,source_key,source_url,status,updated_at)values
   ($1,$2,$2,'contact_avatar','stale-expired','https://cdninstagram.com/stale.jpg','expired',now()-interval '20 days')`,[org,page]);
  const cleanup=await scalar('select public.instagram_cleanup_stale_state(14,14,30,100) result');
  expect(cleanup.deleted_webhooks).toBe(1);
  expect(cleanup.deleted_expired_cache).toBe(1);
  expect(await scalar(`select count(*)::integer result from instagram_webhook_events where provider_event_id='old-bridge'`)).toBe(1);
  await db.exec('set role authenticated');
 });
});
