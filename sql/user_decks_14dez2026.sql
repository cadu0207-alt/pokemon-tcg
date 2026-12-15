-- 14/12/2026 — Página Decks. RODAR UMA VEZ no SQL Editor do Supabase.
create table if not exists public.user_decks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  format     text not null default 'standard' check (format in ('standard','expanded')),
  cards      jsonb not null default '[]'::jsonb check (jsonb_typeof(cards) = 'array' and pg_column_size(cards) < 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_decks enable row level security;
drop policy if exists "user_decks_own" on public.user_decks;
create policy "user_decks_own" on public.user_decks
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.user_decks from anon;
grant select, insert, update, delete on public.user_decks to authenticated;
create index if not exists user_decks_user_idx on public.user_decks (user_id);
