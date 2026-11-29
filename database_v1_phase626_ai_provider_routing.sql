begin;
set local lock_timeout = '3s';

create table if not exists public.saas_ai_provider_routing (
  singleton boolean primary key default true check (singleton),
  provider text not null,
  updated_at timestamptz not null default now()
);

insert into public.saas_ai_provider_routing (provider) values ('legacy')
on conflict (singleton) do nothing;

alter table public.saas_ai_provider_routing enable row level security;
revoke all on public.saas_ai_provider_routing from public, anon, authenticated;
grant select, update on public.saas_ai_provider_routing to service_role;

create table if not exists public.org_ai_provider_preferences (
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null,
  scope text not null,
  preferences jsonb not null check (jsonb_typeof(preferences) = 'object'),
  primary key (org_id, provider, scope)
);

-- Preferences are written and read through the authenticated, organization-scoped AI Edge API.
alter table public.org_ai_provider_preferences enable row level security;
revoke all on public.org_ai_provider_preferences from public, anon, authenticated;
grant select, insert, update on public.org_ai_provider_preferences to service_role;

notify pgrst, 'reload schema';
commit;
