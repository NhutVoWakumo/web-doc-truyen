alter table public.crawl_jobs
  add column if not exists chapters_added integer not null default 0 check (chapters_added >= 0);

create or replace function public.save_crawl_chapters(p_job_id uuid, p_book_id uuid, p_chapters jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare inserted_count integer;
begin
  insert into public.chapters (book_id, external_id, chapter_number, title, source_url, source_text, content_hash, translation_status)
  select
    p_book_id,
    item->>'external_id',
    nullif(item->>'chapter_number', '')::integer,
    item->>'title',
    item->>'source_url',
    item->>'source_text',
    item->>'content_hash',
    'idle'
  from jsonb_array_elements(coalesce(p_chapters, '[]'::jsonb)) as entries(item)
  on conflict (book_id, external_id) do nothing;
  get diagnostics inserted_count = row_count;

  update public.crawl_jobs
  set chapters_added = chapters_added + inserted_count
  where id = p_job_id and book_id = p_book_id;
  if not found then raise exception 'Crawl job not found for book'; end if;
  return inserted_count;
end;
$$;

revoke all on function public.save_crawl_chapters(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_crawl_chapters(uuid, uuid, jsonb) to service_role;
