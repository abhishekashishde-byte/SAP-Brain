-- Explore: transcripts of fit-to-standard workshops. Wani reads them and proposes
-- decisions, notes, new entries, open points, answers to open points and cross-area
-- agreements. Every proposal is accepted or rejected one by one by the consultant.
-- The original file is deleted right after it has been read; the text is kept until
-- delete_after (or until the consultant deletes it). Owner-only.

create table if not exists public.explore_transcripts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  file_path text,
  file_name text,
  meeting_title text,
  meeting_date date,
  consent_given_at timestamptz not null,
  consent_text text not null,
  delete_after date,
  status text not null default 'uploaded' check (status in ('uploaded', 'reading', 'analysing', 'analysed', 'failed')),
  transcript_text text,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists explore_transcripts_project_idx on public.explore_transcripts(project_id, created_at desc);
create index if not exists explore_transcripts_retention_idx on public.explore_transcripts(delete_after) where delete_after is not null;

create table if not exists public.explore_suggestions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.explore_projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  transcript_id uuid not null references public.explore_transcripts(id) on delete cascade,
  kind text not null check (kind in ('decision', 'note', 'new_entry', 'open_point', 'resolve_point', 'cross')),
  item_id uuid references public.explore_items(id) on delete cascade,
  point_id uuid references public.explore_open_points(id) on delete cascade,
  object_id text,
  payload jsonb not null default '{}'::jsonb,
  quote text,
  confidence text check (confidence in ('high', 'medium', 'low')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists explore_suggestions_project_idx on public.explore_suggestions(project_id, status);

do $$
declare t text;
begin
  foreach t in array array['explore_transcripts', 'explore_suggestions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (owner_id = (select auth.uid()))
      with check (owner_id = (select auth.uid()) and exists (select 1 from public.explore_projects p where p.id = project_id and p.owner_id = (select auth.uid())))', t || '_owner', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
