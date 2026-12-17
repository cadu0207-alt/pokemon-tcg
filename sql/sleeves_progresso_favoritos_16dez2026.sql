-- 16/12/2026 — Sleeves: progresso separado em cada fichário personalizado + fichário fixo de Favoritos.
-- Aplicado no Supabase pelo Claude.
-- Igual aos Fichários de cartas: o "tenho" de cada fichário personalizado é só dele (coluna owned);
-- as séries, os Pokémon e "Todas as sleeves" continuam usando a coleção principal (user_sleeves).

alter table public.sleeve_binders add column if not exists owned jsonb not null default '{}'::jsonb;
alter table public.sleeve_binders add column if not exists is_favorites boolean not null default false;
alter table public.sleeve_binders drop constraint if exists sleeve_binders_owned_valido;
alter table public.sleeve_binders add constraint sleeve_binders_owned_valido
  check (jsonb_typeof(owned) = 'object' and pg_column_size(owned) <= 200000);
create unique index if not exists sleeve_binders_um_favoritos on public.sleeve_binders (user_id) where is_favorites;

-- os fichários que já existiam começam com as marcações atuais da coleção (nada muda de repente na tela)
update public.sleeve_binders b set owned = coalesce((
  select jsonb_object_agg(us.sleeve_id::text, greatest(1, coalesce(us.qty, 1)))
  from public.user_sleeves us where us.user_id = b.user_id and us.sleeve_id = any(b.sleeve_ids)), '{}'::jsonb)
where b.owned = '{}'::jsonb and cardinality(b.sleeve_ids) > 0;

-- Favoritos: pelo site não dá para excluir, renomear nem transformar outro fichário em Favoritos
create or replace function public.sleeve_binders_favoritos_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.gravacao_do_site() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.is_favorites then raise exception 'O fichário de Favoritos não pode ser excluído.'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.is_favorites then new.name := 'Favoritos'; end if;
    return new;
  end if;
  if new.is_favorites is distinct from old.is_favorites then raise exception 'Não é possível mudar isso.'; end if;
  if old.is_favorites and new.name is distinct from old.name then raise exception 'O fichário de Favoritos não pode ser renomeado.'; end if;
  return new;
end $$;
drop trigger if exists sleeve_binders_favoritos_guard on public.sleeve_binders;
create trigger sleeve_binders_favoritos_guard before insert or update or delete on public.sleeve_binders
  for each row execute function public.sleeve_binders_favoritos_guard();
revoke execute on function public.sleeve_binders_favoritos_guard() from public, anon, authenticated;

-- link compartilhado de fichário personalizado: mostra as marcações do próprio fichário
alter table public.sleeve_shares add column if not exists binder_id uuid references public.sleeve_binders(id) on delete set null;

create or replace function public.sleeve_share_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.sleeve_shares; v_owned jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into r from public.sleeve_shares where token = p_token;
  if not found then return null; end if;
  if r.binder_id is not null then
    select coalesce((select jsonb_object_agg(k, case when jsonb_typeof(v) = 'number' then greatest(1, least(999, round((v::text)::numeric)::int)) else 1 end)
                     from jsonb_each(b.owned) e(k, v) where k = any(r.sleeve_ids::text[])), '{}'::jsonb)
      into v_owned from public.sleeve_binders b where b.id = r.binder_id and b.user_id = r.user_id;
  end if;
  if v_owned is null then
    select coalesce(jsonb_object_agg(us.sleeve_id, greatest(1, coalesce(us.qty, 1))), '{}'::jsonb) into v_owned
      from public.user_sleeves us where us.user_id = r.user_id and us.sleeve_id = any(r.sleeve_ids);
  end if;
  return jsonb_build_object(
    'title', r.title, 'kind', r.kind, 'filter', r.filter, 'view_mode', r.view_mode, 'pocket', r.pocket,
    'color', r.color, 'color2', r.color2, 'created_at', r.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'series', s.series, 'region', s.region, 'category', s.category,
               'year', s.year, 'image_url', s.image_url, 'pokemon', s.pokemon) order by u.ord)
      from unnest(r.sleeve_ids) with ordinality u(id, ord)
      join public.sleeves s on s.id = u.id and s.status = 'approved'), '[]'::jsonb),
    'owned', v_owned);
end $$;
revoke execute on function public.sleeve_share_get(text) from public;
grant execute on function public.sleeve_share_get(text) to anon, authenticated;
