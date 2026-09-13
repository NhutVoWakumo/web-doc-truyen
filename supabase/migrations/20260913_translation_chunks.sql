-- Durable, idempotent translation slices. A Worker interruption can replay
-- only the unfinished slice; committed Vietnamese prose is never sent to the
-- provider again.
create table if not exists public.translation_chunks (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  source_start integer not null check (source_start >= 0),
  source_end integer not null check (source_end > source_start),
  source_hash text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  claim_token uuid,
  translated_text text,
  translated_title text,
  draft_text text,
  next_run_at timestamptz not null default now(),
  locked_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (chapter_id, source_start, source_hash)
);

create index if not exists translation_chunks_chapter_idx
  on public.translation_chunks (chapter_id, source_start);
create index if not exists translation_chunks_recovery_idx
  on public.translation_chunks (status, locked_at)
  where status = 'running';

alter table public.translation_chunks enable row level security;
drop policy if exists "Users read their translation chunks" on public.translation_chunks;
create policy "Users read their translation chunks" on public.translation_chunks
for select using (
  exists (
    select 1
    from public.chapters as chapter
    join public.books as book on book.id = chapter.book_id
    where chapter.id = translation_chunks.chapter_id
      and book.owner_id = auth.uid()
  )
);
