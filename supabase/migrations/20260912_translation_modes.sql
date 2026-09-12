-- Reader translation modes: bounded N-chapter prefetch or safe sequential
-- continuous mode. Re-runnable from the Supabase SQL editor.
alter table public.app_settings add column if not exists translation_mode text not null default 'window';
alter table public.app_settings add column if not exists prefetch_chapters integer not null default 2;

do $$ begin
  alter table public.app_settings add constraint app_settings_translation_mode_check check (translation_mode in ('window', 'continuous'));
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table public.app_settings add constraint app_settings_prefetch_chapters_check check (prefetch_chapters between 1 and 5);
exception when duplicate_object then null;
end $$;
