-- The existing chat_groups membership, management and plan policies apply unchanged.
alter table public.chat_groups
  add column if not exists avatar_icon varchar(48)
    check (avatar_icon ~ '^[a-z][a-z0-9-]{0,47}$'),
  add column if not exists avatar_color varchar(7)
    check (avatar_color ~ '^#[0-9a-f]{6}$');
