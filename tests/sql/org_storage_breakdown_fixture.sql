create schema auth;
create schema storage;

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end;
$$;

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.user_id', true), '')::uuid;
$$;

create function public.current_org_id() returns uuid language sql stable as $$
  select nullif(current_setting('test.org_id', true), '')::uuid;
$$;

create table storage.objects (
  bucket_id text not null,
  name text not null,
  metadata jsonb,
  primary key (bucket_id, name)
);

create table public.file_assets (
  org_id uuid,
  storage_bucket text not null,
  storage_path text not null,
  primary key (storage_bucket, storage_path)
);
