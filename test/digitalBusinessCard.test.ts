// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite();
const org = 'a0000000-0000-4000-8000-000000000001';
const otherOrg = 'a0000000-0000-4000-8000-000000000002';
const owner = 'b0000000-0000-4000-8000-000000000001';
const member = 'b0000000-0000-4000-8000-000000000002';
const phases = [
  'database_v1_phase590_tenant_site_builder.sql',
  'database_v1_phase654_digital_business_card.sql',
];

const switchOrg = (orgId: string, userId = owner) =>
  db.query("select set_config('test.org', $1, false), set_config('test.uid', $2, false)", [orgId, userId]);
const writeCard = (widgets: object[], expected: string | null, publish: boolean) =>
  db.query<{ card: { token: string; draft_id: string; published_id: string | null } }>(
    'select public.save_digital_card($1, $2, $3) card', [JSON.stringify(widgets), expected, publish],
  );
const readPublic = async (token: string) => {
  await db.exec('set role anon');
  try {
    const result = await db.query<{ card: { brand: { name: string; theme: object }; widgets: object[] } | null }>(
      'select public.get_published_digital_card($1) card', [token],
    );
    return result.rows[0].card;
  } finally {
    await db.exec('reset role');
  }
};

beforeAll(async () => {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.current_org_id() returns uuid language sql stable as
      $$ select nullif(current_setting('test.org', true), '')::uuid $$;
    create table public.organizations (id uuid primary key, name text not null);
    create table public.user_organization_memberships (
      org_id uuid, user_id uuid, is_active boolean, is_owner boolean, software_role text
    );
    create table public.saas_org_settings (org_id uuid primary key, slug text, status text, is_readonly boolean);
    create table public.company_settings (
      org_id uuid, trade_name text, company_name text, company_full_name text,
      logo_url text, brand_palette_key text, updated_at timestamptz, created_at timestamptz
    );
    create table public.integration_settings (
      org_id uuid, provider text, connection_type text, settings jsonb,
      updated_at timestamptz, created_at timestamptz
    );
    create function public.enforce_saas_org_readonly() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from public.saas_org_settings s where s.org_id = new.org_id and s.is_readonly)
          then raise exception 'saas_readonly_subscription_required'; end if;
        return new;
      end
    $$;
    insert into public.organizations values ('${org}', 'سازمان اول'), ('${otherOrg}', 'سازمان دوم');
    insert into auth.users values ('${owner}'), ('${member}');
    insert into public.user_organization_memberships values
      ('${org}', '${owner}', true, true, 'admin'),
      ('${otherOrg}', '${owner}', true, true, 'admin'),
      ('${org}', '${member}', true, false, 'member');
    insert into public.saas_org_settings values
      ('${org}', 'tenant-a', 'active', false), ('${otherOrg}', 'tenant-b', 'active', false);
    insert into public.integration_settings(org_id, provider, connection_type, settings)
      values ('${org}', 'branding', 'ui_theme', '{"branding":{"brand_name":"برند سازمان اول","primary_color":"#1655cc","internal_setting":"private"}}');
  `);
  for (const phase of [...phases, phases[1]]) await db.exec(readFileSync(phase, 'utf8'));
}, 15000);

afterAll(() => db.close());

describe('digital business card publication', () => {
  it('isolates the latest published snapshot, keeps the URL stable, and preserves legacy pages', async () => {
    await switchOrg(org);
    const original = [{ id: 't', type: 'title', text: 'معرفی اولیه' }];
    const legacy = await db.query<{ page_id: string }>(
      "select * from public.save_tenant_site_page_draft(null, 'about', 'معرفی', $1)",
      [JSON.stringify([{ type: 'paragraph', text: 'صفحهٔ قبلی' }])],
    );
    await db.query('select public.publish_tenant_site_page($1)', [legacy.rows[0].page_id]);
    const draft = (await writeCard(original, null, false)).rows[0].card;
    expect(draft.token).toMatch(/^[a-f0-9]{32}$/);
    expect(await readPublic(draft.token)).toBeNull();

    const live = (await writeCard(original, draft.draft_id, true)).rows[0].card;
    expect(live.published_id).toBe(draft.draft_id);
    expect(await readPublic(live.token)).toEqual({
      brand: { name: 'برند سازمان اول', logo_url: null, palette_key: null, theme: { primary_color: '#1655cc' } },
      widgets: original,
    });

    const changed = [
      { id: 'l', type: 'location', text: '', point: { lat: 35.7, lng: 51.4 } },
      { id: 's', type: 'social', text: '', network: 'bale', value: 'https://ble.ir/example' },
      { id: 'p', type: 'phone', text: '', value: '+982100000000' },
    ];
    const updated = (await writeCard(changed, live.draft_id, false)).rows[0].card;
    expect(updated.token).toBe(live.token);
    expect((await readPublic(live.token))?.widgets).toEqual(original);
    await expect(writeCard(original, live.draft_id, true)).rejects.toThrow(/هم‌زمان/);
    await db.query("update public.saas_org_settings set slug = 'tenant-renamed' where org_id = $1", [org]);
    await writeCard(changed, updated.draft_id, true);
    expect((await readPublic(live.token))?.widgets).toEqual(changed);
    await db.exec('set role anon');
    try {
      await expect(db.query('select public.get_digital_card_editor()')).rejects.toThrow(/permission denied/);
      const legacyPublic = await db.query("select title from public.get_published_site_page('tenant-renamed', 'about')");
      expect(legacyPublic.rows).toEqual([{ title: 'معرفی' }]);
    } finally {
      await db.exec('reset role');
    }
  });

  it('requires organization rights and validates public actions', async () => {
    await switchOrg(org, member);
    await db.exec('set role authenticated');
    try {
      await expect(db.query('select public.get_digital_card_editor()')).rejects.toThrow(/مجوز/);
      await expect(writeCard([], null, false)).rejects.toThrow(/مجوز/);
    } finally {
      await db.exec('reset role');
    }
    await switchOrg(otherOrg);
    await expect(writeCard([{ id: 'l', type: 'link', text: 'پیوند', value: 'javascript:alert(1)' }], null, true)).rejects.toThrow(/ویجت/);
    await expect(writeCard([{ id: 'm', type: 'location', text: '', point: { lat: 112, lng: 0 } }], null, true)).rejects.toThrow(/ویجت/);
    await db.query('update public.saas_org_settings set is_readonly = true where org_id = $1', [otherOrg]);
    await expect(writeCard([], null, false)).rejects.toThrow(/saas_readonly/);
    await db.query('update public.saas_org_settings set is_readonly = false where org_id = $1', [otherOrg]);
    const second = (await writeCard([{ id: 't', type: 'title', text: 'کارت دوم' }], null, true)).rows[0].card;
    expect((await readPublic(second.token))?.brand.name).toBe('سازمان دوم');
    await db.query("update public.saas_org_settings set status = 'suspended' where org_id = $1", [otherOrg]);
    expect(await readPublic(second.token)).toBeNull();
    expect(await readPublic('invalid')).toBeNull();
  });
});
