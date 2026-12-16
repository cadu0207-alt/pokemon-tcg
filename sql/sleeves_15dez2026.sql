-- 15/12/2026 — Página Sleeves. RODAR UMA VEZ no SQL Editor do Supabase.
-- Admin = mk_is_admin() (mesma conta do restante do site; vem de sql/mk_base_15out2026.sql).

create table if not exists public.sleeves (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 120),
  series       text not null check (char_length(series) between 1 and 80),
  region       text not null default 'Outras' check (region in ('Japão','Ocidente','Brasil','Outras')),
  category     text not null default 'Outra' check (category in ('Pokémon Center','Torneio ou evento','Produto','Promocional','Outra')),
  year         int  check (year between 1996 and 2100),
  image_url    text not null check (image_url ~* '^https://[^[:space:]]+$' and char_length(image_url) between 12 and 500),
  status       text not null default 'pending' check (status in ('pending','approved')),
  submitted_by uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists sleeves_status_idx on public.sleeves (status, series);

create table if not exists public.user_sleeves (
  user_id    uuid not null references auth.users(id) on delete cascade,
  sleeve_id  uuid not null references public.sleeves(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, sleeve_id)
);

create table if not exists public.sleeve_goals (
  user_id    uuid not null references auth.users(id) on delete cascade,
  series     text not null check (char_length(series) between 1 and 80),
  created_at timestamptz not null default now(),
  primary key (user_id, series)
);

alter table public.sleeves enable row level security;
alter table public.user_sleeves enable row level security;
alter table public.sleeve_goals enable row level security;

drop policy if exists sleeves_select on public.sleeves;
create policy sleeves_select on public.sleeves for select
  using (status = 'approved' or submitted_by = auth.uid() or public.mk_is_admin());

drop policy if exists sleeves_insert on public.sleeves;
create policy sleeves_insert on public.sleeves for insert to authenticated
  with check (public.mk_is_admin() or (submitted_by = auth.uid() and status = 'pending'));

drop policy if exists sleeves_update on public.sleeves;
create policy sleeves_update on public.sleeves for update to authenticated
  using (public.mk_is_admin()) with check (public.mk_is_admin());

drop policy if exists sleeves_delete on public.sleeves;
create policy sleeves_delete on public.sleeves for delete to authenticated
  using (public.mk_is_admin() or (submitted_by = auth.uid() and status = 'pending'));

drop policy if exists user_sleeves_own on public.user_sleeves;
create policy user_sleeves_own on public.user_sleeves
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists sleeve_goals_own on public.sleeve_goals;
create policy sleeve_goals_own on public.sleeve_goals
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- no máximo 20 sugestões esperando aprovação por pessoa
create or replace function public.sleeves_limit_pending() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and (select count(*) from public.sleeves where submitted_by = new.submitted_by and status = 'pending') >= 20 then
    raise exception 'Você já tem 20 sugestões esperando aprovação.';
  end if;
  return new;
end $$;
drop trigger if exists sleeves_limit_pending_t on public.sleeves;
create trigger sleeves_limit_pending_t before insert on public.sleeves
  for each row when (new.status = 'pending') execute function public.sleeves_limit_pending();

revoke all on public.sleeves, public.user_sleeves, public.sleeve_goals from anon;
grant select on public.sleeves to anon;
grant select, insert, update, delete on public.sleeves, public.user_sleeves, public.sleeve_goals to authenticated;

-- ── Envio de imagem (bucket de Storage) ─────────────────────────────────────
-- Leitura pública. Qualquer usuário logado envia só para a própria pasta (<uid>/...),
-- até 1 MB e só JPEG/PNG/WEBP. Apagar: o dono do arquivo ou o admin. Não há "update".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sleeves', 'sleeves', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "sleeves leitura publica" on storage.objects;
create policy "sleeves leitura publica" on storage.objects for select
  using (bucket_id = 'sleeves');

drop policy if exists "sleeves upload proprio" on storage.objects;
create policy "sleeves upload proprio" on storage.objects for insert to authenticated
  with check (bucket_id = 'sleeves' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "sleeves delete proprio ou admin" on storage.objects;
create policy "sleeves delete proprio ou admin" on storage.objects for delete to authenticated
  using (bucket_id = 'sleeves' and ((storage.foldername(name))[1] = auth.uid()::text or public.mk_is_admin()));
