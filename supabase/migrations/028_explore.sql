-- Explore phase (fit-to-standard) for PM. One project per customer/module; it can start
-- blank or be imported from Prepare-phase discovery workshops. Every captured entry is an
-- item the AI aligns with SAP standard (suggestion only); the consultant decides each one:
-- adopt / adapt / add / abstain. Open points and cross-area topics get their own tables.
-- Owner-only (row-level security); children also require the project to be the owner's.

create table if not exists public.explore_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Explore' check (length(trim(title)) > 0),
  client_name text,
  module text not null default 'pm',
  language text not null default 'en' check (language in ('en', 'de')),
  legacy_system text,
  source_workshop_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists explore_projects_owner_idx on public.explore_projects(owner_id, updated_at desc);

create table if not exists public.explore_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  object_id text not null,
  origin text not null default 'manual' check (origin in ('prepare', 'manual')),
  source_ref text,
  kind text not null default 'requirement',
  label text not null default '',
  today text,
  requirement text,
  sort integer not null default 0,
  ai jsonb not null default '{}'::jsonb,
  ai_at timestamptz,
  decision text check (decision in ('adopt', 'adapt', 'add', 'abstain')),
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists explore_items_project_idx on public.explore_items(project_id, object_id, sort);

create table if not exists public.explore_objects (
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  object_id text not null,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ai jsonb not null default '{}'::jsonb,
  ai_at timestamptz,
  note text,
  primary key (project_id, object_id)
);

create table if not exists public.explore_open_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  object_id text,
  item_id uuid references public.explore_items(id) on delete set null,
  cross_topic text,
  text text not null check (length(trim(text)) > 0),
  origin text not null default 'manual' check (origin in ('prepare', 'ai', 'manual')),
  source_ref text,
  owner_name text,
  due_date date,
  blocking boolean not null default false,
  status text not null default 'open' check (status in ('open', 'waiting', 'resolved')),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists explore_open_points_project_idx on public.explore_open_points(project_id, status);

create table if not exists public.explore_cross (
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  topic text not null,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ai jsonb not null default '{}'::jsonb,
  ai_at timestamptz,
  note text,
  primary key (project_id, topic)
);

alter table public.explore_projects enable row level security;
drop policy if exists explore_projects_owner on public.explore_projects;
create policy explore_projects_owner on public.explore_projects for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.explore_projects to authenticated;

do $$
declare t text;
begin
  foreach t in array array['explore_items', 'explore_objects', 'explore_open_points', 'explore_cross'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (owner_id = (select auth.uid()))
      with check (owner_id = (select auth.uid()) and exists (select 1 from public.explore_projects p where p.id = project_id and p.owner_id = (select auth.uid())))', t || '_owner', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- WRICEF: an "Add" entry becomes a change (requirement → FS → code check → tests) in the
-- Changes section, linked to the Explore project and the entries it covers.
alter table public.wani_changes add column if not exists explore_project_id uuid references public.explore_projects(id) on delete set null;
alter table public.wani_changes add column if not exists explore_item_ids uuid[] not null default '{}';
alter table public.wani_changes add column if not exists ricefw text;
create index if not exists wani_changes_explore_idx on public.wani_changes(explore_project_id) where explore_project_id is not null;

-- Entries SAP standard needs even when the legacy system has nothing for them
-- (e.g. work centres, activity types / cost centres), and the Fiori app / T-code check per object.
alter table public.explore_items drop constraint if exists explore_items_origin_check;
alter table public.explore_items add constraint explore_items_origin_check check (origin in ('prepare', 'manual', 'standard'));
alter table public.explore_objects add column if not exists apps jsonb not null default '{}'::jsonb;
