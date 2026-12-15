-- Keep the user-selected daily budget, without an arbitrary 500-request cap.
-- PostgreSQL integer remains the storage/type ceiling; character and chapter
-- limits are unchanged. No existing settings or usage records are reset.
alter table public.app_settings drop constraint if exists app_settings_daily_request_limit_check;
alter table public.app_settings add constraint app_settings_daily_request_limit_check check (daily_request_limit >= 1);

create or replace function public.reserve_ai_budget(p_owner_id uuid, p_input_chars integer, p_request_limit integer, p_char_limit integer, p_chapter_limit integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare reserved boolean := false;
begin
  if p_input_chars < 1 or p_input_chars > least(greatest(p_chapter_limit, 1), 100000) then return false; end if;
  if p_request_limit < 1 or p_char_limit < p_input_chars or p_char_limit > 5000000 then return false; end if;
  insert into public.ai_daily_usage as usage (owner_id, usage_date, request_count, input_chars)
  values (p_owner_id, timezone('Asia/Ho_Chi_Minh', now())::date, 1, p_input_chars)
  on conflict (owner_id, usage_date) do update
    set request_count = usage.request_count + 1,
        input_chars = usage.input_chars + p_input_chars
    where usage.request_count < p_request_limit and usage.input_chars + p_input_chars <= p_char_limit
  returning true into reserved;
  return coalesce(reserved, false);
end;
$$;

revoke all on function public.reserve_ai_budget(uuid, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_budget(uuid, integer, integer, integer, integer) to service_role;
