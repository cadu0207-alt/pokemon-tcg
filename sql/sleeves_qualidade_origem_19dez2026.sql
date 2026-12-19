-- 19/12/2026 · Sleeves: qualidade, origem, pacote incompleto e cópias extras (aplicada no Supabase)
alter table public.user_sleeves add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.user_sleeves add constraint user_sleeves_meta_ok check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 4096);
grant select, insert, update (meta) on public.user_sleeves to authenticated;
-- RLS existente (user_sleeves_own: user_id = auth.uid()) continua valendo.
