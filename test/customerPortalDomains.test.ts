// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const primary = '70000000-0000-4000-8000-000000000001';
const secondary = '70000000-0000-4000-8000-000000000002';
const primaryHost = 'portal-one.example.test';
const secondaryHost = 'portal-two.example.test';
const migration = readFileSync('database_v1_phase633_customer_portal_domains_and_mobile_uniqueness.sql', 'utf8');
const canonical = readFileSync('database_v1_phase577_canonical_phone_identity.sql', 'utf8')
  .split('-- Global identity lookup')[0].replace('begin;', '');
const schema = readFileSync('database_v1_bootstrap_clean.sql', 'utf8');
const digits = schema.match(/CREATE FUNCTION public\.kalam_normalize_phone_digits\([\s\S]*?\$\$;/)?.[0];

let db: PGlite;
beforeAll(async () => {
  if (!digits) throw new Error('Missing canonical digit function');
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.organizations(id uuid primary key,name text,is_active boolean default true);
    create table public.customers(id integer generated always as identity primary key,org_id uuid,mobile_1 text,mobile_2 text,notes text);
    create table public.integration_settings(org_id uuid,connection_type text,is_active boolean,settings jsonb);
    create table public.saas_org_settings(org_id uuid,resolved_host text);
    create table public.customer_club_notification_queue(id uuid);
    create function public.org_has_plan_feature(uuid,text,boolean) returns boolean language sql as $$select true$$;
    insert into public.organizations values ('${primary}','One',true),('${secondary}','Two',true);
    insert into public.integration_settings values ('${primary}','portal',true,'{"portal_slug":"retired"}'), ('${secondary}','portal',true,'{}');
    insert into public.saas_org_settings values ('${primary}','${primaryHost}'),('${secondary}','${secondaryHost}');
    insert into public.customers(org_id,mobile_1,mobile_2) values
      ('${primary}','۰۹۱۲۰۰۰۰۰۰۱',null), ('${primary}',null,'+989120000001');
  `);
  await db.exec(canonical);
  await db.exec(digits);
  await db.exec(migration);
  await db.exec(migration);
}, 60_000);
afterAll(async () => { await db?.close(); });

const add = (org: string, mobile1: string | null, mobile2: string | null = null) =>
  db.query('insert into public.customers(org_id,mobile_1,mobile_2) values ($1,$2,$3)', [org,mobile1,mobile2]);
const resolveHost = async (host: string) => (await db.query<{ org: string | null }>(
  'select public._customer_portal_resolve($1) as org', [host],
)).rows[0].org;

describe.sequential('customer mobiles and portal domains', () => {
  it('preserves two legacy records, permits ordinary edits and reserves the number in this organization only', async () => {
    await db.exec("update public.customers set notes='edited' where id=2");
    const count = await db.query('select customer_count from public.customer_mobile_claims where org_id=$1', [primary]);
    expect(count.rows).toEqual([{ customer_count: 2 }]);
    await expect(add(primary,'0098 912-000-0001')).rejects.toMatchObject({ constraint: 'customer_mobile_unique_per_org' });
    await expect(add(secondary,'0098 912-000-0001')).resolves.toBeDefined();
  });

  it('protects both fields, rejects an edit that would collide, and releases an unassigned number', async () => {
    await expect(add(primary,'09125555555','+989125555555')).rejects.toMatchObject({ constraint: 'customer_mobile_slots_differ' });
    await add(primary,'09120000009');
    await expect(db.query("update public.customers set mobile_1='+989120000009' where id=2"))
      .rejects.toMatchObject({ constraint: 'customer_mobile_unique_per_org' });
    await expect(db.query("update public.customers set mobile_1='00447700900123' where id=2")).resolves.toBeDefined();
    await expect(add(primary,null,'+44 7700 900123')).rejects.toMatchObject({ constraint: 'customer_mobile_unique_per_org' });
    await db.exec('delete from public.customers where id=1');
    await expect(add(primary,'09120000001')).rejects.toMatchObject({ constraint: 'customer_mobile_unique_per_org' });
    await db.exec('update public.customers set mobile_2=null where id=2');
    await expect(add(primary,'09120000001')).resolves.toBeDefined();
  });

  it('assigns the portal only to an unambiguous registered domain', async () => {
    expect(await resolveHost(primaryHost.toUpperCase())).toBe(primary);
    expect(await resolveHost(secondaryHost)).toBe(secondary);
    expect(await resolveHost('portal-one')).toBeNull();
    await db.query('update public.saas_org_settings set resolved_host=$1 where org_id=$2',['app.tazesystem.ir',secondary]);
    expect(await resolveHost('app.tazesystem.ir')).toBeNull();
    await db.query('update public.saas_org_settings set resolved_host=$1 where org_id=$2',[primaryHost,secondary]);
    await db.query('update public.integration_settings set is_active=false where org_id=$1',[secondary]);
    expect(await resolveHost(primaryHost)).toBeNull();
  });

  it('keeps the duplicate directory private to the database trigger', async () => {
    await db.exec('set role authenticated');
    try {
      await expect(db.query('select * from public.customer_mobile_claims')).rejects.toThrow(/permission denied/i);
    } finally { await db.exec('reset role'); }
  });
});
