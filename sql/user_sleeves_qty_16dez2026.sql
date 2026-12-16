-- 16/12/2026 — Quantidade de cada sleeve na coleção (página Sleeves). RODAR UMA VEZ no SQL Editor do Supabase.
-- Quem já tinha marcado uma sleeve fica com quantidade 1.
alter table public.user_sleeves add column if not exists qty int not null default 1;
alter table public.user_sleeves drop constraint if exists user_sleeves_qty_chk;
alter table public.user_sleeves add constraint user_sleeves_qty_chk check (qty between 1 and 999);
