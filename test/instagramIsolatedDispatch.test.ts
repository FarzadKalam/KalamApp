// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { assertDirectWindow } from '../supabase/functions/instagram-boxapi/policy';
import { getInstagramDirectWindow } from '../utils/instagramDirectWindow';

it('keeps the UI and dispatcher aligned at both Meta boundaries', () => {
  const now=Date.now();
  const before=(delta:number)=>new Date(now-delta).toISOString();
  const day=86400000;
  expect(getInstagramDirectWindow(before(day-1),now).status).toBe('open');
  expect(getInstagramDirectWindow(before(day),now).status).toBe('support');
  expect(()=>assertDirectWindow(before(day),now)).toThrow();
  expect(()=>assertDirectWindow(before(7*day-1),now,true)).not.toThrow();
  for(const time of [null,before(7*day),before(-120000)]) {
    expect(getInstagramDirectWindow(time,now).status).toBe('closed');
    expect(()=>assertDirectWindow(time,now,true)).toThrow();
  }
});

it('isolates a stuck delivery without replaying backlog or breaking active page ordering',async()=>{
  const db=new PGlite();
  try {
    const schema=readFileSync('database_v1_bootstrap_clean.sql','utf8');
    const table=schema.match(/CREATE TABLE public\.instagram_outbound_jobs \([\s\S]*?\n\);/)![0];
    await db.exec('create role anon; create role authenticated; create role service_role;'+table);
    await db.exec('alter table instagram_outbound_jobs drop column if exists isolated_dispatch;');
    const migration=readFileSync('database_v1_phase684_instagram_isolated_dispatch.sql','utf8');
    const id=async()=> (await db.query<{id:string}>('select gen_random_uuid() id')).rows[0].id;
    const org=await id(), page=await id();
    const add=async(account=page,tenant=org)=> (await db.query<{id:string}>(`insert into instagram_outbound_jobs
      (org_id,provider_id,account_id,job_type,idempotency_key,created_at)
      values ($1,gen_random_uuid(),$2,'send_message',gen_random_uuid()::text,clock_timestamp()) returning id`,[tenant,account])).rows[0].id;
    const claim=async(job:string)=>(await db.query<{ok:boolean}>('select public.instagram_claim_outbound($1) ok',[job])).rows[0].ok;
    const stuck=await add(),old=await add();
    const markStale=async(job:string)=>db.query("update instagram_outbound_jobs set status='processing',request_started_at=now()-interval '10 minutes' where id=$1",[job]);
    await markStale(stuck);
    await db.exec(migration);
    const one=await add(),two=await add();
    await db.exec(migration);
    expect(await claim(stuck)).toBe(false);
    expect(await claim(old)).toBe(false);
    expect(await claim(two)).toBe(false);
    expect(await claim(one)).toBe(true);
    expect(await claim(two)).toBe(false);
    expect(await claim(await add(await id(),await id()))).toBe(true);
    await markStale(one);
    expect(await claim(two)).toBe(true);
    expect(await claim(one)).toBe(false);
    expect(await claim(old)).toBe(false);
  } finally {await db.close();}
},60000);
