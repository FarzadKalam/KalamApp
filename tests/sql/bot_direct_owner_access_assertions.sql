insert into public.user_organization_memberships values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, false, 'admin', null),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true, false, 'manager', null);
insert into public.counterparty_bot_direct_threads values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', null, null, '{}'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', null, null,
    '{"allowed_user_ids":["20000000-0000-0000-0000-000000000002"]}'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', null, null, '{}');

set role authenticated;
set test.org_id = '10000000-0000-0000-0000-000000000001';
set test.user_id = '20000000-0000-0000-0000-000000000001';
do $$
begin
  if not public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000001')
    or public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000002')
    or public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002') then
    raise exception 'Integration admin must see only unassigned chats in the active organization';
  end if;
end;
$$;

set test.user_id = '20000000-0000-0000-0000-000000000002';
do $$
begin
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000001')
    or not public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000002') then
    raise exception 'A manager must retain only assigned access';
  end if;
end;
$$;
reset role;
