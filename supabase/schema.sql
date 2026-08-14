create extension if not exists pgcrypto;

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  source_domain text not null,
  source_index_url text not null,
  last_read_external_id text not null,
  last_read_number integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chapters (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  external_id text not null,
  chapter_number integer,
  title text not null,
  source_url text not null,
  source_text text,
  translated_text text,
  translation_status text not null default 'queued' check (translation_status in ('queued', 'translating', 'ready', 'failed')),
  content_hash text,
  created_at timestamptz not null default now(),
  unique (book_id, external_id)
);

create table if not exists public.crawl_jobs (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  source text not null check (source in ('manual', 'schedule')),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  error_message text
);

create table if not exists public.app_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  ai_model text,
  updated_at timestamptz not null default now()
);

alter table public.books enable row level security;
alter table public.chapters enable row level security;
alter table public.crawl_jobs enable row level security;
alter table public.app_settings enable row level security;

create policy "Owners read their books" on public.books for select using (auth.uid() = owner_id);
create policy "Owners read their chapters" on public.chapters for select using (
  exists (select 1 from public.books where books.id = chapters.book_id and books.owner_id = auth.uid())
);
create policy "Owners read their jobs" on public.crawl_jobs for select using (
  exists (select 1 from public.books where books.id = crawl_jobs.book_id and books.owner_id = auth.uid())
);
create policy "Owners read their settings" on public.app_settings for select using (auth.uid() = owner_id);

-- Writes are performed by server routes using the service-role key after an allow-list check.
