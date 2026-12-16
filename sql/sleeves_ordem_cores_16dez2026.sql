-- 16/12/2026 — Página Sleeves: ordem personalizada das séries (modo foco → Organizar) e segunda cor dos fichários.
-- RODAR UMA VEZ no SQL Editor do Supabase.

-- Cor do nome (a "cor da gaveta" continua em color), como nos fichários personalizados de cartas.
alter table public.sleeve_binders add column if not exists color2 text;
alter table public.sleeve_binders drop constraint if exists sleeve_binders_color2_chk;
alter table public.sleeve_binders add constraint sleeve_binders_color2_chk check (color2 is null or color2 ~* '^#[0-9a-f]{6}$');

-- Ordem personalizada de cada série, por pessoa (a dos fichários personalizados fica em sleeve_binders.sleeve_ids).
create table if not exists public.sleeve_orders (
  user_id    uuid not null references auth.users(id) on delete cascade,
  series     text not null check (char_length(series) between 1 and 80),
  sleeve_ids uuid[] not null default '{}' check (cardinality(sleeve_ids) <= 3000),
  updated_at timestamptz not null default now(),
  primary key (user_id, series)
);
alter table public.sleeve_orders enable row level security;
drop policy if exists sleeve_orders_own on public.sleeve_orders;
create policy sleeve_orders_own on public.sleeve_orders
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.sleeve_orders from anon;
grant select, insert, update, delete on public.sleeve_orders to authenticated;
