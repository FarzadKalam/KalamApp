alter table public.counterparty_bot_direct_threads
  add column channel_type text,
  add column display_name text,
  add column username text,
  add column last_inbound_at timestamptz,
  add column updated_at timestamptz,
  add column updated_by uuid;
create table public.saas_org_settings (org_id uuid, is_readonly boolean);
create table public.counterparty_bot_direct_messages (
  org_id uuid, direct_thread_id uuid, direction text, message_type text, created_at timestamptz
);
create function public.org_has_plan_feature(uuid, text, boolean) returns boolean language sql stable as $$
  select $2 in ('telegram_bot', 'rubika_bot', 'bale_bot')
$$;
grant insert, update, select, delete on public.counterparty_bot_direct_threads to authenticated;
insert into public.org_roles values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '{"__communications":{"fields":{"block_bot_direct":true,"remove_bot_direct":true}}}'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '{"__communications":{"fields":{"use_bot_channels":false}}}');
insert into public.user_organization_memberships values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, false, 'editor', '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true, false, 'editor', null),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', true, false, 'editor', '40000000-0000-0000-0000-000000000002');
insert into public.counterparty_bot_direct_threads (id,org_id,metadata,channel_type,last_inbound_at) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '{}', 'telegram', now() - interval '1 hour'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '{}', 'bale', now() - interval '1 hour'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '{}', 'rubika', now() - interval '1 hour'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '{"allowed_user_ids":["20000000-0000-0000-0000-000000000002"]}', 'telegram', now() - interval '1 hour'),
  ('30000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', '{}', 'telegram', now() - interval '1 hour');
