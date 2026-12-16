-- 16/12/2026 — Fichários personalizados de sleeves (página Sleeves). RODAR UMA VEZ no SQL Editor do Supabase.
-- Cada fichário guarda a lista de sleeves na ordem escolhida pelo dono. Só o dono vê e edita.
create table if not exists public.sleeve_binders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  color      text check (color is null or color ~* '^#[0-9a-f]{6}$'),
  sleeve_ids uuid[] not null default '{}' check (cardinality(sleeve_ids) <= 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sleeve_binders_user_idx on public.sleeve_binders (user_id);

alter table public.sleeve_binders enable row level security;
drop policy if exists sleeve_binders_own on public.sleeve_binders;
create policy sleeve_binders_own on public.sleeve_binders
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- no máximo 100 fichários de sleeves por pessoa
create or replace function public.sleeve_binders_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.sleeve_binders where user_id = new.user_id) >= 100 then
    raise exception 'Limite de 100 fichários de sleeves.';
  end if;
  return new;
end $$;
drop trigger if exists sleeve_binders_limit_t on public.sleeve_binders;
create trigger sleeve_binders_limit_t before insert on public.sleeve_binders
  for each row execute function public.sleeve_binders_limit();

revoke all on public.sleeve_binders from anon;
grant select, insert, update, delete on public.sleeve_binders to authenticated;
