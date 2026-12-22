// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const org = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const uid = '20000000-0000-4000-8000-000000000001';
const role = '30000000-0000-4000-8000-000000000001';
const migration = readFileSync('database_v1_phase652_whatsapp_shared_inbox.sql', 'utf8');
const bootstrap = readFileSync('database_v1_bootstrap_clean.sql', 'utf8');
const db = new PGlite();

beforeAll(async () => {
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create function auth.uid() returns uuid language sql stable as $$ select '${uid}'::uuid $$;
    create function public.current_org_id() returns uuid language sql stable as $$ select nullif(current_setting('test.org',true),'')::uuid $$;
    create function public.org_has_plan_feature(uuid,text,boolean) returns boolean language sql stable as $$ select $1 = '${org}'::uuid $$;
    create function public.current_org_has_plan_feature(text,boolean) returns boolean language sql stable as $$ select public.org_has_plan_feature(public.current_org_id(),$1,$2) $$;
    create function public.kalam_jsonb_uuid_array(jsonb) returns uuid[] language sql as $$ select array(select jsonb_array_elements_text(coalesce($1,'[]'::jsonb))::uuid) $$;
    create function public.kalam_try_uuid(text) returns uuid language sql as $$ select $1::uuid $$;
    create function public.kalam_can_view_related_communication_target(text,uuid,uuid) returns boolean language sql as $$ select true $$;
    create table public.organizations(id uuid primary key);
    create table public.saas_plans(code text primary key, enabled_features jsonb);
    create table public.org_roles(id uuid primary key, org_id uuid, permissions jsonb);
    create table public.user_organization_memberships(user_id uuid, org_id uuid, role_id uuid, is_active boolean, is_owner boolean, software_role text);
  `);
  for (const table of ['counterparty_bot_direct_threads', 'counterparty_bot_direct_messages', 'bot_chat_identity_bindings', 'saas_catalog_items']) {
    const statement = bootstrap.match(new RegExp(`CREATE TABLE public\\.${table} \\([\\s\\S]*?^\\);$`, 'm'))?.[0];
    if (!statement) throw new Error(`Missing bootstrap table: ${table}`);
    await db.exec(statement);
  }
  await db.exec(`
    create unique index on counterparty_bot_direct_threads(org_id,channel_type,chat_id);
    create unique index on bot_chat_identity_bindings(org_id,channel_type,chat_id);
    create unique index on saas_catalog_items(code);
    alter table counterparty_bot_direct_threads
      add column if not exists inbox_blocked_at timestamptz,
      add column if not exists inbox_removed_at timestamptz,
      add column if not exists inbox_last_received_at timestamptz;
    create function public.kalam_can_access_bot_direct_thread(uuid,uuid) returns boolean language sql as $$ select exists(
      select 1 from counterparty_bot_direct_threads where id=$1 and org_id=$2 and org_id=public.current_org_id()
    ) $$;
    insert into organizations values ('${org}'), ('${other}');
    insert into org_roles values ('${role}','${org}','{}');
    insert into user_organization_memberships values ('${uid}','${org}','${role}',true,true,'admin');
    insert into saas_plans values ('cloud_starter','{}'),('cloud_growth','{}'),('cloud_enterprise','{}');
  `);
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(`insert into whatsapp_inbox_connections(org_id,session_name) values ('${org}','one'),('${other}','two')`);
}, 90_000);
afterAll(async () => { await db.close(); }, 30_000);

describe('WhatsApp inbox migration', () => {
  it('keeps webhook events idempotent and accepts only an entitled provisioned session', async () => {
    const action = "select kalam_ingest_whatsapp_message($1,'1234567890@lid','provider-1','inbound','Sample','Test','text',now(),'{}')";
    await db.query(action, ['one']);
    await db.query(action, ['one']);
    await db.query(action, ['two']);
    await db.query(action, ['unknown']);
    expect((await db.query('select org_id,channel_type,direction from counterparty_bot_direct_messages')).rows).toEqual([
      { org_id: org, channel_type: 'whatsapp', direction: 'inbound' },
    ]);
  });

  it('seeds growth and above plus one editable monthly offer', async () => {
    expect((await db.query("select code from saas_plans where enabled_features->>'whatsapp_inbox' = 'true' order by code")).rows).toEqual([
      { code: 'cloud_enterprise' }, { code: 'cloud_growth' },
    ]);
    expect((await db.query("select price_irt::int as price,billing_cycle from saas_catalog_items where entitlement_code = 'whatsapp_inbox'")).rows).toEqual([
      { price: 390000, billing_cycle: 'monthly' },
    ]);
  });
});
