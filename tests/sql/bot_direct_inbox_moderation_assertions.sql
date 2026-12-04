set role authenticated;
set test.org_id = '10000000-0000-0000-0000-000000000001';
set test.user_id = '20000000-0000-0000-0000-000000000002';
do $$
begin
  if (select count(*) from public.counterparty_bot_direct_threads t where public.kalam_can_access_bot_direct_thread(t.id)) <> 4 then
    raise exception 'Inbox user must see all three unassigned platforms and their assigned thread only';
  end if;
  begin
    perform public.kalam_set_bot_direct_inbox_state('30000000-0000-0000-0000-000000000001', 'block');
    raise exception 'Block without explicit permission';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.counterparty_bot_direct_threads set inbox_blocked_at = now();
    raise exception 'Direct REST update bypassed moderation permissions';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set test.user_id = '20000000-0000-0000-0000-000000000003';
do $$
begin
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000001') then
    raise exception 'Bot access denied by role must hide the inbox';
  end if;
end;
$$;

set test.user_id = '20000000-0000-0000-0000-000000000001';
do $$
begin
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000004') then
    raise exception 'Moderation permission bypassed an assigned conversation';
  end if;
  perform public.kalam_set_bot_direct_inbox_state('30000000-0000-0000-0000-000000000001', 'block');
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000001')
    or (select count(*) from public.kalam_list_blocked_bot_direct_threads()) <> 1 then
    raise exception 'Blocked chat must appear only in the moderation list';
  end if;
  perform public.kalam_set_bot_direct_inbox_state('30000000-0000-0000-0000-000000000001', 'unblock');
  if not public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000001') then
    raise exception 'Unblocked chat did not reappear';
  end if;
  perform public.kalam_set_bot_direct_inbox_state('30000000-0000-0000-0000-000000000002', 'remove');
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000002') then
    raise exception 'Removed chat still in inbox';
  end if;
end;
$$;
reset role;

update public.counterparty_bot_direct_threads set last_inbound_at = now() + interval '1 second'
  where id = '30000000-0000-0000-0000-000000000002';
insert into public.counterparty_bot_direct_messages values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'inbound', 'deleted', now() + interval '1 second');
set role authenticated;
do $$
begin
  if public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000002') then
    raise exception 'Metadata or deletion reopened the removed conversation';
  end if;
end;
$$;
reset role;
insert into public.counterparty_bot_direct_messages values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'inbound', 'text', now() + interval '1 second');
set role authenticated;
do $$
begin
  if not public.kalam_can_access_bot_direct_thread('30000000-0000-0000-0000-000000000002') then
    raise exception 'New inbound message must restore the removed conversation';
  end if;
end;
$$;
reset role;
