create role anon;
create role authenticated;
create role service_role;
create table public.instagram_media_cache (
 id uuid primary key default gen_random_uuid(),org_id uuid not null,
 status text not null default 'pending',attempts integer not null default 0,
 retry_after timestamptz not null default now(),locked_at timestamptz,
 priority integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
-- Isolated CI fixture, not a production tenant table.
insert into public.instagram_media_cache(org_id)
select md5(case when n<=4 then 'org-a' else 'org-b' end)::uuid from generate_series(1,8)n;
