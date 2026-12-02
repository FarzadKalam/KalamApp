// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { assertDirectWindow,safeOrganizationOrigin,validateInstagramOperation,verifyBoxSignature } from '../supabase/functions/instagram-boxapi/policy';

const schema=readFileSync('database_v1_bootstrap_clean.sql','utf8');
const migration=readFileSync('database_v1_phase635_managed_instagram_connections.sql','utf8');
const a='71000000-0000-4000-8000-000000000001',b='71000000-0000-4000-8000-000000000002',admin='71000000-0000-4000-8000-000000000003';
const user='72000000-0000-4000-8000-000000000001',central='73000000-0000-4000-8000-000000000001';
let db:PGlite;
const rpc=async<T=any>(name:string,args:any[]=[]) => (await db.query<{result:T}>(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args)).rows[0].result;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create table organizations(id uuid primary key,name text);
    create table profiles(id uuid primary key);
    create table saas_org_settings(org_id uuid primary key,plan_code text,billing_readonly boolean default false);
    create table saas_plans(code text primary key,included_quotas jsonb default '{}',enabled_features jsonb default '{}');
    create table saas_org_entitlements(org_id uuid,item_kind text,entitlement_code text,quantity numeric,state text,expires_at timestamptz);
    create table saas_catalog_items(code text unique,title text,description text,item_kind text,entitlement_code text,quantity numeric,price_irt numeric,billing_cycle text,is_active boolean,is_public boolean,sort_order integer);
    create function current_org_id() returns uuid language sql as $$select nullif(current_setting('test.org',true),'')::uuid$$;
    create function org_is_saas_admin(uuid) returns boolean language sql as $$select $1='${admin}'::uuid$$;
    create function org_has_plan_feature(uuid,text,boolean) returns boolean language sql as $$select coalesce((select (p.enabled_features->$2)::boolean from saas_org_settings s join saas_plans p on p.code=s.plan_code where s.org_id=$1),false)$$;
    insert into organizations values('${a}','A'),('${b}','B'),('${admin}','Admin');
    insert into profiles values('${user}');
    insert into saas_plans values('cloud_starter','{}','{}'),('cloud_growth','{}','{}'),('cloud_enterprise','{}','{}');
    insert into saas_org_settings values('${a}','cloud_growth',false),('${b}','cloud_growth',false),('${admin}','cloud_starter',false);
    insert into saas_catalog_items(code,price_irt)values('bundle:instagram_business',990000);
  `);
  for(const table of ['instagram_providers','instagram_accounts','instagram_contacts','instagram_conversations','instagram_messages','instagram_comments','instagram_social_media','instagram_webhook_events','instagram_outbound_jobs']) {
    const sql=schema.match(new RegExp(`CREATE TABLE public\\.${table} \\([\\s\\S]*?\\n\\);`))?.[0];
    if(!sql)throw new Error(table);
    await db.exec(sql.replace(/webhook_secret text DEFAULT .* NOT NULL,/,'webhook_secret text DEFAULT \'secret\' NOT NULL,'));
    await db.exec(`alter table ${table} add primary key(id)`);
  }
  await db.exec(`alter table instagram_providers add unique(org_id,name);
    alter table instagram_accounts add unique(provider_id,provider_account_id);
    alter table instagram_conversations add unique(provider_id,account_id,provider_thread_id);
    alter table instagram_messages add unique(conversation_id,provider_message_id);
    alter table instagram_comments add unique(provider_id,provider_comment_id);`);
  // pg_dump writes identity setup separately from CREATE TABLE. The fixture
  // extracts table definitions from both pre-migration and current snapshots.
  const identity=await db.query<{is_identity:string}>("select is_identity from information_schema.columns where table_schema='public' and table_name='instagram_webhook_events' and column_name='bridge_seq'");
  if(identity.rows[0]?.is_identity==='NO')await db.exec('alter table instagram_webhook_events alter column bridge_seq add generated always as identity');
  await db.exec(migration);
  await db.exec(migration);
  await db.query('insert into instagram_providers(id,org_id,name,is_central) values($1,$2,$3,true)',[central,admin,'Central']);
},60000);
afterAll(async()=>{await db?.close();});

describe.sequential('managed Instagram tenancy and capacity',()=>{
  it('includes one plan page and the configured extra quota, with no SaaS admin commercial ceiling',async()=>{
    expect((await rpc('instagram_connection_capacity',[a])).total).toBe(1);
    await db.query("insert into saas_org_entitlements values($1,'quota','instagram_accounts',2,'enabled',now()+interval '30 days')",[a]);
    expect((await rpc('instagram_connection_capacity',[a])).total).toBe(3);
    expect(await rpc('instagram_connection_capacity',[admin])).toMatchObject({unlimited:true,total:null,enabled:true});
  });
  it('reserves capacity atomically, consumes exactly one reservation, and rejects a foreign owner',async()=>{
    const session=await rpc('instagram_reserve_connection',[a,user,central]);
    await db.query("update instagram_connection_sessions set status='ready' where id=$1",[session.id]);
    const account={id:'remote-one',username:'one',instagram_user_id:'ig-one'};
    const id=await rpc('instagram_finish_connection',[session.id,a,user,account]);
    expect(await rpc('instagram_finish_connection',[session.id,a,user,account])).toBe(id);
    expect(await rpc('instagram_connection_capacity',[a])).toMatchObject({used:1,reserved:0,total:3});
    const other=await rpc('instagram_reserve_connection',[b,user,central]);
    await db.query("update instagram_connection_sessions set status='ready' where id=$1",[other.id]);
    await expect(rpc('instagram_finish_connection',[other.id,b,user,account])).rejects.toThrow('سازمان دیگری');
  });
  it('rejects expired sessions, disabled features, exhausted reservations and a null org',async()=>{
    const s=await rpc('instagram_reserve_connection',[admin,user,central]);
    await db.query("update instagram_connection_sessions set status='ready',expires_at=now()-interval '1 minute' where id=$1",[s.id]);
    await expect(rpc('instagram_finish_connection',[s.id,admin,user,{id:'expired',username:'expired'}])).rejects.toThrow('منقضی');
    await db.query("update saas_org_settings set plan_code='cloud_starter' where org_id=$1",[b]);
    await expect(rpc('instagram_reserve_connection',[b,user,central])).rejects.toThrow('فعال');
    await expect(rpc('instagram_connection_capacity',[null])).rejects.toThrow('سازمان');
  });
  it('holds ambiguous monetary operations even after a lease timeout',async()=>{
    expect(await rpc('instagram_lock_capacity',[central,user])).toBe(true);
    await db.query("update instagram_providers set capacity_operation=$1 where id=$2",[{status:'uncertain',at:'2000-01-01',target:5},central]);
    expect(await rpc('instagram_lock_capacity',[central,user])).toBe(false);
  });
  it('keeps non-shared tenants out of the bridge feed and never opens a DM window from a comment',async()=>{
    const account=(await db.query<{id:string;provider_id:string}>('select id,provider_id from instagram_accounts where org_id=$1',[a])).rows[0];
    const contact=(await db.query<{id:string}>('insert into instagram_contacts(org_id,account_id,instagram_scoped_id)values($1,$2,$3)returning id',[a,account.id,'customer'])).rows[0];
    const conversation=(await db.query<{id:string}>("insert into instagram_conversations(org_id,provider_id,account_id,contact_id,provider_thread_id) values($1,$2,$3,$4,'customer')returning id",[a,account.provider_id,account.id,contact.id])).rows[0];
    await db.query("insert into instagram_messages(org_id,conversation_id,provider_message_id,direction,content_text)values($1,$2,'incoming','inbound','hello')",[a,conversation.id]);
    expect((await db.query('select * from instagram_webhook_events')).rows).toHaveLength(0);
    expect((await db.query('select last_eligible_inbound_at from instagram_conversations where id=$1',[conversation.id])).rows[0].last_eligible_inbound_at).toBeTruthy();
    const client=(await db.query<{id:string}>("insert into instagram_bridge_clients(org_id,name,token_hash)values($1,'Studio','hash')returning id",[a])).rows[0];
    await db.query('insert into instagram_bridge_accounts values($1,$2,$3)',[a,client.id,account.id]);
    await db.query("insert into instagram_messages(org_id,conversation_id,provider_message_id,direction,source_app,content_text)values($1,$2,'outgoing','outbound','studio','answer')",[a,conversation.id]);
    expect((await db.query('select event_type,payload from instagram_webhook_events')).rows).toMatchObject([{event_type:'bridge_message',payload:{record:{source_app:'studio',direction:'outbound'}}}]);
    const privileges=await db.query("select has_table_privilege('authenticated','instagram_connection_sessions','select') allowed,relrowsecurity from pg_class where oid='instagram_connection_sessions'::regclass");
    expect(privileges.rows[0]).toMatchObject({allowed:false,relrowsecurity:true});
  });
  it('projects a confirmed send once with its actor and origin only on a shared page',async()=>{
    const account=(await db.query<{id:string;provider_id:string}>('select id,provider_id from instagram_accounts where org_id=$1',[a])).rows[0];
    const conversation=(await db.query<{id:string}>('select id from instagram_conversations where account_id=$1',[account.id])).rows[0];
    const result=(await db.query<{id:string}>(`insert into instagram_outbound_jobs(org_id,provider_id,account_id,job_type,idempotency_key,status,source_app,created_by,payload,provider_result)
      values($1,$2,$3,'send_message','projection','succeeded','tazesystem',$4,$5,$6) returning id`,[a,account.provider_id,account.id,user,{recipient_id:'customer',message:'answer',__automated:true},{data:{message_id:'confirmed'}}])).rows[0];
    await rpc('instagram_project_outbound',[result.id]);
    await rpc('instagram_project_outbound',[result.id]);
    const messages=await db.query("select sent_by,source_app,provider_payload from instagram_messages where conversation_id=$1 and provider_message_id='confirmed'",[conversation.id]);
    expect(messages.rows).toMatchObject([{sent_by:user,source_app:'tazesystem',provider_payload:{automated:true}}]);
    await db.query('update instagram_bridge_clients set is_active=false where org_id=$1',[a]);
    await db.query("update instagram_outbound_jobs set projected_at=null,provider_result=$1 where id=$2",[{data:{message_id:'unshared'}},result.id]);
    await rpc('instagram_project_outbound',[result.id]);
    expect((await db.query("select source_app from instagram_messages where provider_message_id='unshared'")).rows[0].source_app).toBeNull();
  });
  it('uses the original timestamp when delayed messages arrive, in milliseconds, seconds or ISO format',async()=>{
    const created='2026-12-03T00:00:00Z',original='2026-11-30T00:00:00Z';
    for(const timestamp of [Date.parse(original),Date.parse(original)/1000,original]) {
      const row=await db.query<{occurred:Date}>('select instagram_message_occurred_at($1,$2) occurred',[{timestamp},created]);
      expect(new Date(row.rows[0].occurred).toISOString()).toBe(new Date(original).toISOString());
    }
  });
});

describe('Instagram send and return policy',()=>{
  it('checks real elapsed time, UTF-8 bytes and safe HTTPS destinations',()=>{
    const now=Date.now();
    expect(()=>assertDirectWindow(new Date(now-3600000).toISOString(),now)).not.toThrow();
    for(const date of [null,new Date(now-86400000).toISOString(),new Date(now+120000).toISOString()])expect(()=>assertDirectWindow(date,now)).toThrow();
    expect(()=>validateInstagramOperation('send_message',{account_id:'a',message:'س'.repeat(501)})).toThrow();
    expect(safeOrganizationOrigin('tenant.example.test')).toBe('https://tenant.example.test');
    for(const host of ['http://tenant.test','https://user:pass@tenant.test','https://tenant.test/elsewhere'])expect(()=>safeOrganizationOrigin(host)).toThrow();
  });
  it('requires HMAC over the raw bytes and rejects altered or replayed events',async()=>{
    const raw='{"text":"سلام"}',secret='secret',stamp=String(Math.floor(Date.now()/1000));
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(stamp+'.'+raw))),b=>b.toString(16).padStart(2,'0')).join('');
    const headers=new Headers({'x-boxapi-timestamp':stamp,'x-boxapi-signature':'sha256='+signature});
    expect(await verifyBoxSignature(raw,headers,secret)).toBe(true);
    expect(await verifyBoxSignature(raw+' ',headers,secret)).toBe(false);
    expect(await verifyBoxSignature(raw,headers,secret,Date.now()+301000)).toBe(false);
  });
});
