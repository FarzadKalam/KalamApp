// @vitest-environment node
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {beforeAll,afterAll,beforeEach,describe,expect,it} from 'vitest';
const org='71000000-0000-4000-8000-000000000001',foreign='71000000-0000-4000-8000-000000000002',conversation='72000000-0000-4000-8000-000000000001';
let db:PGlite;
const scalar=async(sql:string,args:any[]=[]) => (await db.query<any>(sql,args)).rows[0]?.result;
const remote=(id='real',overrides:any={})=>({provider_message_id:id,direction:'outbound',content_text:'یک پیام واقعی',message_type:'text',created_at:'2026-12-03T17:58:41Z',delivery_status:'sent',provider_payload:{history_item:{id}},...overrides});
const importRows=(rows:any[],organization=org)=>scalar('select instagram_import_history($1,$2,$3::jsonb) result',[organization,conversation,JSON.stringify(rows)]);
const local=async(id:string)=>scalar(`insert into instagram_messages(org_id,conversation_id,provider_message_id,direction,source_app,content_text,message_type,created_at,provider_payload)
 values($1,$2,$3,'outbound','tazesystem','یک پیام واقعی','text','2026-12-03T17:58:41.112Z','{"generic_template":null,"instagram_images":null}') returning id result`,[org,conversation,'outbound:'+id]);
beforeAll(async()=>{
 db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');
 const schema=readFileSync('database_v1_bootstrap_clean.sql','utf8');
 for(const table of ['instagram_accounts','instagram_conversations','instagram_messages','instagram_outbound_jobs','instagram_contacts','instagram_media_cache','instagram_social_media','instagram_interaction_events']){
  const definition=schema.match(new RegExp('CREATE TABLE public\\.'+table+' \\([\\s\\S]*?\\n\\);'))?.[0];
  if(!definition)throw new Error('Missing canonical table '+table);await db.exec(definition);
 }
 await db.exec('alter table instagram_messages add unique(conversation_id,provider_message_id)');
 await db.exec('alter table instagram_media_cache add unique(org_id,source_key)');
 const migration=readFileSync('database_v1_phase642_instagram_history_reconciliation.sql','utf8').replace(/CREATE OR REPLACE FUNCTION public.instagram_search_conversations[\s\S]*?\n\$\$;/,'');
 await db.exec(migration);await db.exec(migration);
 await db.exec(`insert into instagram_conversations(id,org_id,provider_id,account_id,contact_id,provider_thread_id) values('${conversation}','${org}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'person')`);
 await db.exec(`create function current_org_id() returns uuid language sql as $$select '${org}'::uuid$$;
  create function instagram_unread_state(uuid) returns jsonb language sql as $$select '{"unread_count":0}'::jsonb$$;
  create table instagram_conversation_links(org_id uuid,conversation_id uuid,target_module_id text,target_record_id uuid);
  create table customers(id uuid,org_id uuid,full_name text,business_name text);
  create table marketing_leads(id uuid,org_id uuid,name text);
  insert into instagram_contacts(id,org_id,account_id,instagram_scoped_id,username) select contact_id,org_id,account_id,'person','contact' from instagram_conversations;
  insert into instagram_accounts(id,org_id,provider_id,provider_account_id,username) select account_id,org_id,provider_id,'remote','page' from instagram_conversations;`);
 const search=readFileSync('database_v1_phase642_instagram_history_reconciliation.sql','utf8').match(/CREATE OR REPLACE FUNCTION public.instagram_search_conversations[\s\S]*?\n\$\$;/)?.[0];
 if(!search)throw new Error('Missing search update');await db.exec(search);
});
afterAll(async()=>{await db.close();});
beforeEach(async()=>{await db.exec('delete from instagram_messages;delete from instagram_outbound_jobs;delete from instagram_media_cache;');});
describe('Instagram history identity and bounded detail requests',()=>{
 it('retries expired media when its signed source changes, while retaining a ready S3 copy',async()=>{
  const account=await scalar('select account_id result from instagram_conversations');
  const contact=await scalar('select contact_id result from instagram_conversations');
  const enqueue=(url:string)=>scalar("select instagram_enqueue_media_cache($1,$2,null,$3,'contact_avatar','avatar', $4) result",[org,account,contact,url]);
  await enqueue('https://cdninstagram.com/old');await db.exec("update instagram_media_cache set status='expired',attempts=5,retry_after=now()+interval '1 hour'");
  await enqueue('https://cdninstagram.com/fresh');expect((await db.query<any>('select status,attempts from instagram_media_cache')).rows[0]).toMatchObject({status:'pending',attempts:0});
  const post=await scalar("insert into instagram_social_media(org_id,provider_id,account_id,provider_media_id,media_type) select org_id,provider_id,account_id,'story','story' from instagram_conversations returning id result");
  const enqueuePost=(url:string)=>scalar("select instagram_enqueue_media_cache($1,$2,null,$3,'post_preview','post',$4) result",[org,account,post,url]);
  await enqueuePost('https://cdninstagram.com/story');await db.exec("update instagram_media_cache set status='ready',cached_url='https://files.example.test/cached.jpg' where source_kind='post_preview'");
  await enqueuePost('https://cdninstagram.com/story-renewed');
  expect((await db.query<any>("select status,cached_url from instagram_media_cache where source_kind='post_preview'")).rows[0]).toMatchObject({status:'ready',cached_url:'https://files.example.test/cached.jpg'});
 });
 it('keeps comment-only identities out of the direct inbox and lists them after an actual message arrives',async()=>{
  await db.exec("update instagram_conversations set last_message_preview='متن یک کامنت',last_message_at=now()");
  expect(await scalar('select count(*) result from instagram_search_conversations()')).toBe(0);
  await importRows([remote()]);expect(await scalar('select count(*) result from instagram_search_conversations()')).toBe(1);
  expect(await scalar('select last_message_preview result from instagram_conversations')).toBe('یک پیام واقعی');
 });
 it('reconciles a queue acknowledgement with one historical echo and preserves the local record and source',async()=>{
  const id=await local('job-one');await importRows([remote()]);
  expect(await scalar('select count(*) result from instagram_messages')).toBe(1);
  const row=(await db.query<any>('select id,provider_message_id,source_app,metadata from instagram_messages')).rows[0];
  expect(row).toMatchObject({id,provider_message_id:'real',source_app:'tazesystem',metadata:{provider_alias:'outbound:job-one'}});
  await importRows([remote()]);expect(await scalar('select count(*) result from instagram_messages')).toBe(1);
 });
 it('repairs an already-imported duplicate and retains reply references to the canonical send',async()=>{
  await importRows([remote()]);const duplicate=await scalar('select id result from instagram_messages');
  const id=await local('job-one');
  await db.query(`insert into instagram_messages(org_id,conversation_id,provider_message_id,direction,reply_to_message_id) values($1,$2,'reply','inbound',$3)`,[org,conversation,duplicate]);
  await importRows([remote()]);expect(await scalar('select count(*) result from instagram_messages')).toBe(2);
  expect(await scalar("select reply_to_message_id result from instagram_messages where provider_message_id='reply'")).toBe(id);
 });
 it('does not collapse repeated real sends or ambiguous local candidates',async()=>{
  await local('one');await local('two');await importRows([remote()]);
  expect(await scalar('select count(*) result from instagram_messages')).toBe(3);
  await db.exec('delete from instagram_messages');await local('single');
  await importRows([remote('real-one'),remote('real-two')]);
  expect(await scalar('select count(*) result from instagram_messages')).toBe(3);
 });
 it('rejects another organization and exposes neither import nor claim to ordinary users',async()=>{
  await expect(importRows([remote()],foreign)).rejects.toThrow();
  expect(await scalar("select has_function_privilege('authenticated','instagram_import_history(uuid,uuid,jsonb)','execute') result")).toBe(false);
  expect(await scalar("select has_function_privilege('anon','instagram_claim_message_details(uuid,uuid,text,boolean)','execute') result")).toBe(false);
 });
 it('claims optional details atomically, preserves other metadata and enforces both cooldowns',async()=>{
  await importRows([remote()]);await db.exec("update instagram_messages set metadata=metadata||'{\"likes\":{\"viewer\":true}}'");
  const claim=(organization=org,explicit=false)=>scalar('select instagram_claim_message_details($1,$2,$3,$4) result',[organization,conversation,'real',explicit]);
  expect(await claim(foreign)).toBe(false);expect(await claim()).toBe(true);expect(await claim()).toBe(false);expect(await claim(org,true)).toBe(false);
  await db.exec("update instagram_messages set metadata=jsonb_set(metadata,'{history_detail_requested_at}',to_jsonb(now()-interval '2 minutes'))");
  expect(await claim()).toBe(false);expect(await claim(org,true)).toBe(true);
  expect(await scalar("select metadata->'likes'->>'viewer' result from instagram_messages")).toBe('true');
 });
});
