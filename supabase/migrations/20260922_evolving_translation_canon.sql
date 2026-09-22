-- Keep enough transient canon for a long serial, while only promoting entities
-- that recur. Safe to run once on an existing production database.
create or replace function public.prune_translation_memory(p_book_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.translation_memory_terms
  where book_id = p_book_id and not locked and expires_at < now();

  delete from public.translation_memory_terms
  where (book_id, source_term) in (
    select book_id, source_term
    from public.translation_memory_terms
    where book_id = p_book_id and not locked
    order by
      case kind when 'term' then 1 else 0 end asc,
      last_used_at asc
    limit greatest((select count(*) from public.translation_memory_terms where book_id = p_book_id) - 600, 0)
  );
end;
$$;
revoke all on function public.prune_translation_memory(uuid) from public, anon, authenticated;
grant execute on function public.prune_translation_memory(uuid) to service_role;

create or replace function public.touch_translation_memory(p_book_id uuid, p_terms text[])
returns void language sql security definer set search_path = public as $$
  update public.translation_memory_terms
  set seen_count = seen_count + 1,
      locked = locked or (kind <> 'term' and seen_count + 1 >= 4),
      last_used_at = now(),
      expires_at = now() + interval '45 days'
  where book_id = p_book_id and source_term = any(p_terms);
$$;
revoke all on function public.touch_translation_memory(uuid, text[]) from public, anon, authenticated;
grant execute on function public.touch_translation_memory(uuid, text[]) to service_role;
