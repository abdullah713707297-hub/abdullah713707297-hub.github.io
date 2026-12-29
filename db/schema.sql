-- ذاكرتي | My Memory — schema v1
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text,
  lang text default 'ar',
  theme text default 'dark',
  pin_hash text,
  pin_salt text,
  auto_lock_min int default 5,
  storage_used bigint default 0,
  recovery_hash text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id uuid references public.folders(id) on delete cascade,
  name text not null,
  color text,
  icon text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);
create index if not exists folders_user_idx on public.folders(user_id, created_at);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id uuid references public.folders(id) on delete set null,
  kind text not null default 'note',
  title text,
  body text,
  url text,
  tags text[] default '{}',
  color text,
  favorite boolean default false,
  file_path text,
  file_name text,
  file_mime text,
  file_size bigint default 0,
  thumb_path text,
  secret_cipher text,
  secret_iv text,
  secret_hint text,
  meta jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz,
  search tsvector
);
create index if not exists items_search_idx on public.items using gin(search);
create index if not exists items_user_idx on public.items(user_id, created_at desc);
create index if not exists items_folder_idx on public.items(folder_id);

create table if not exists public.item_versions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version int not null default 1,
  title text, body text, file_path text, file_name text, file_mime text, file_size bigint,
  created_at timestamptz default now()
);
create index if not exists versions_item_idx on public.item_versions(item_id, version desc);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text,
  ua text,
  platform text,
  last_seen timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists public.activity (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action text not null,
  detail text,
  created_at timestamptz default now()
);
create index if not exists activity_user_idx on public.activity(user_id, created_at desc);

create table if not exists public.backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text default 'export',
  items_count int default 0,
  files_count int default 0,
  bytes bigint default 0,
  location text,
  created_at timestamptz default now()
);

-- updated_at trigger
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists t_items_touch on public.items;
create trigger t_items_touch before update on public.items for each row execute function public.touch_updated_at();
drop trigger if exists t_folders_touch on public.folders;
create trigger t_folders_touch before update on public.folders for each row execute function public.touch_updated_at();
drop trigger if exists t_profiles_touch on public.profiles;
create trigger t_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

create or replace function public.items_search_update() returns trigger language plpgsql as $$
begin
  new.search := to_tsvector('simple',
    coalesce(new.title,'') || ' ' || coalesce(new.body,'') || ' ' || coalesce(new.url,'') || ' ' ||
    coalesce(array_to_string(new.tags,' '),'') || ' ' || coalesce(new.file_name,'') || ' ' || coalesce(new.secret_hint,''));
  return new;
end $$;
drop trigger if exists t_items_search on public.items;
create trigger t_items_search before insert or update on public.items for each row execute function public.items_search_update();

-- profile auto-create
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(coalesce(new.email,''),'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- RLS
alter table public.profiles enable row level security;
alter table public.folders enable row level security;
alter table public.items enable row level security;
alter table public.item_versions enable row level security;
alter table public.devices enable row level security;
alter table public.activity enable row level security;
alter table public.backups enable row level security;

do $$
declare t text;
begin
  foreach t in array array['folders','items','item_versions','devices','activity','backups'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('drop policy if exists %I_ins on public.%I', t, t);
    execute format('drop policy if exists %I_upd on public.%I', t, t);
    execute format('drop policy if exists %I_del on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (user_id = auth.uid())', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_upd on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_del on public.%I for delete to authenticated using (user_id = auth.uid())', t, t);
  end loop;
end $$;

drop policy if exists profiles_sel on public.profiles;
drop policy if exists profiles_ins on public.profiles;
drop policy if exists profiles_upd on public.profiles;
create policy profiles_sel on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_ins on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_upd on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- storage bucket + policies
insert into storage.buckets (id, name, public, file_size_limit)
values ('vault','vault', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists vault_sel on storage.objects;
drop policy if exists vault_ins on storage.objects;
drop policy if exists vault_upd on storage.objects;
drop policy if exists vault_del on storage.objects;
create policy vault_sel on storage.objects for select to authenticated using (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text);
create policy vault_ins on storage.objects for insert to authenticated with check (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text);
create policy vault_upd on storage.objects for update to authenticated using (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text);
create policy vault_del on storage.objects for delete to authenticated using (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text);

-- grants (Data API)
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
select 'schema_v1_ok' as result;
