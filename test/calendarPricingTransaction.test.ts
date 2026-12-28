// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {it,expect} from 'vitest';
const migration=readFileSync('database_v1_phase688_calendar_activities_and_cost_pricing.sql','utf8');
const schema=readFileSync('database_v1_bootstrap_clean.sql','utf8');
it('commits all approved tasks once, rolls back invalid batches and rejects a stale price',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function public.current_org_id() returns uuid language sql as 'select null::uuid';
    create function public.generate_short_share_token(int) returns text language sql as 'select gen_random_uuid()::text';`);
    for(const table of ['content_calendars','process_templates','process_template_stages','tasks','process_runs','process_run_stages','projects','org_roles','user_organization_memberships','ai_action_logs','products','price_lists','changelogs']){
      const start='CREATE TABLE public.'+table+' (';
      await db.exec(start+schema.split(start)[1].split('\n);')[0]+'\n);');
    }
    await db.exec(migration);
    await db.exec(migration);
    await db.exec('grant usage on schema auth to service_role;grant all on all tables in schema public to service_role;set role service_role;');
    const [org,actor,cal,product,list,action]=Array.from({length:6},()=>crypto.randomUUID());
    await db.query('insert into user_organization_memberships(org_id,user_id,is_active) values($1,$2,true)',[org,actor]);
    await db.query("insert into content_calendars(id,org_id,name) values($1,$2,'test')",[cal,org]);
    const group={name:'test',project_name:'one',content_type:'story',start_date:'2026-12-29T09:30',due_date:'2026-12-29T10:30',stages:[{name:'text'},{name:'publish'}]};
    const run=(items:any[])=>db.query('select commit_calendar_activities_v1($1,$2,$3,$4,$5)',[org,actor,cal,'a'.repeat(64),JSON.stringify(items)]);
    await expect(run([group,{...group,stages:[{name:'bad',assignee:{type:'user',id:crypto.randomUUID()}}]}])).rejects.toThrow(/invalid user/);
    await run([group]);
    await expect(run([group])).rejects.toThrow(/duplicate/);
    expect((await db.query('select id from tasks where content_calendar_id=$1 and project_id is not null',[cal])).rows).toHaveLength(2);
    await db.query("insert into products(id,org_id,updated_at) values($1,$2,'2026-01-01')",[product,org]);
    await db.query("insert into price_lists(id,org_id,items,updated_at) values($1,$2,$3,'2026-01-01')",[list,org,JSON.stringify([{product_id:product,price:120}])]);
    const plan={list_id:list,product_id:product,list_version:'2026-01-01',product_version:'2026-01-01',index:0,buy_price:200,price:240,profit_percentage:20,sync:true,is_default_sell_price:true};
    await db.query("insert into ai_action_logs(id,org_id,action_type,status,proposed_payload) values($1,$2,'apply_price_adjustment','proposed',$3)",[action,org,JSON.stringify({cost_plan:plan})]);
    const price=()=>db.query('select commit_ai_cost_price_v1($1,$2,$3,$4)',[org,actor,action,JSON.stringify(plan)]);
    await db.exec("update products set updated_at='2026-02-01'");
    await expect(price()).rejects.toThrow(/stale product/);
    await db.exec("update products set updated_at='2026-01-01'");
    await price();
    await expect(price()).rejects.toThrow(/invalid approval/);
    expect((await db.query('select id from products where sell_price=240 and buy_price=200')).rows).toHaveLength(1);
  } finally {await db.close();}
},90000);
