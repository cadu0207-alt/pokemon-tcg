-- 19/12/2026 · Moedas: qualidade, origem, cápsula e cópias extras (aplicada no Supabase)
alter table public.user_coins add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.user_coins add constraint user_coins_meta_ok check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 4096);
grant select, insert, update (meta) on public.user_coins to authenticated;
-- RLS existente (user_coins_own: user_id = auth.uid()) continua valendo: cada um só lê e grava as próprias linhas.
