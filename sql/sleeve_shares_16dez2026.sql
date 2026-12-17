-- 16/12/2026 — Link de compartilhamento de fichário/série de sleeves (somente leitura, sem login).
-- Aplicado no Supabase pelo Claude.
-- Quem compartilha grava a lista de sleeves (na ordem da tela). Quem abre o link vê essa lista e quais
-- dessas sleeves o dono tem AGORA — nada além disso (nem nome, nem e-mail, nem outras sleeves).
-- A leitura é só pela função sleeve_share_get(token): a tabela não pode ser listada por ninguém além do dono.

create table if not exists public.sleeve_shares (
  token      text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120 and title !~ '[<>]'),
  kind       text not null check (kind in ('series', 'binder', 'poke', 'all')),
  filter     text not null default 'all' check (filter in ('all', 'have', 'miss')),
  view_mode  text not null default 'grid' check (view_mode in ('grid', 'binder', 'table')),
  pocket     text not null default '9' check (pocket in ('4', '9', '12', '16')),
  color      text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  color2     text check (color2 is null or color2 ~ '^#[0-9a-fA-F]{6}$'),
  sleeve_ids uuid[] not null check (cardinality(sleeve_ids) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists sleeve_shares_user_idx on public.sleeve_shares (user_id, created_at desc);

alter table public.sleeve_shares enable row level security;
drop policy if exists sleeve_shares_own_select on public.sleeve_shares;
drop policy if exists sleeve_shares_own_insert on public.sleeve_shares;
drop policy if exists sleeve_shares_own_delete on public.sleeve_shares;
create policy sleeve_shares_own_select on public.sleeve_shares for select to authenticated using (user_id = (select auth.uid()));
create policy sleeve_shares_own_insert on public.sleeve_shares for insert to authenticated with check (user_id = (select auth.uid()));
create policy sleeve_shares_own_delete on public.sleeve_shares for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.sleeve_shares from anon;
revoke update on public.sleeve_shares from authenticated;
grant select, insert, delete on public.sleeve_shares to authenticated;

-- limite contra abuso: até 30 links por hora por pessoa; o token é sempre o do banco
create or replace function public.sleeve_shares_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.token := replace(gen_random_uuid()::text, '-', '');
  new.created_at := now();
  if (select count(*) from public.sleeve_shares s where s.user_id = new.user_id and s.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos links seguidos. Aguarde um pouco e tente de novo.';
  end if;
  return new;
end $$;
drop trigger if exists sleeve_shares_guard on public.sleeve_shares;
create trigger sleeve_shares_guard before insert on public.sleeve_shares for each row execute function public.sleeve_shares_guard();
revoke execute on function public.sleeve_shares_guard() from public, anon, authenticated;

-- leitura pública de UM link, pelo token
create or replace function public.sleeve_share_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.sleeve_shares;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into r from public.sleeve_shares where token = p_token;
  if not found then return null; end if;
  return jsonb_build_object(
    'title', r.title, 'kind', r.kind, 'filter', r.filter, 'view_mode', r.view_mode, 'pocket', r.pocket,
    'color', r.color, 'color2', r.color2, 'created_at', r.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'series', s.series, 'region', s.region, 'category', s.category,
               'year', s.year, 'image_url', s.image_url, 'pokemon', s.pokemon) order by u.ord)
      from unnest(r.sleeve_ids) with ordinality u(id, ord)
      join public.sleeves s on s.id = u.id and s.status = 'approved'), '[]'::jsonb),
    'owned', coalesce((
      select jsonb_object_agg(us.sleeve_id, greatest(1, coalesce(us.qty, 1)))
      from public.user_sleeves us where us.user_id = r.user_id and us.sleeve_id = any(r.sleeve_ids)), '{}'::jsonb)
  );
end $$;
revoke execute on function public.sleeve_share_get(text) from public;
grant execute on function public.sleeve_share_get(text) to anon, authenticated;
