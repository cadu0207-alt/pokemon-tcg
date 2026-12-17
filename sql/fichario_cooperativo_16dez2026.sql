-- 16/12/2026 — Fichários cooperativos (cartas e sleeves). Aplicado no Supabase pelo Claude.
-- O dono do fichário (coluna user_id) convida até 4 pessoas por um link que vale 7 dias.
-- Quem entra pode fazer tudo o que o dono faz (marcar, editar cartas/sleeves, renomear, cor), menos excluir.
-- Tudo passa por funções que conferem quem chama; as tabelas de membros e convites não são lidas direto.
-- Marcações e listas são gravadas por partes (delta), para duas pessoas mexendo ao mesmo tempo não apagarem
-- o que a outra fez.

create table if not exists public.coop_members (
  kind      text not null check (kind in ('cards', 'sleeves')),
  binder_id uuid not null,
  user_id   uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (kind, binder_id, user_id)
);
create index if not exists coop_members_user_idx on public.coop_members (user_id);

create table if not exists public.coop_invites (
  token      text primary key,
  kind       text not null check (kind in ('cards', 'sleeves')),
  binder_id  uuid not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked    boolean not null default false
);
create index if not exists coop_invites_binder_idx on public.coop_invites (kind, binder_id);
create index if not exists coop_invites_creator_idx on public.coop_invites (created_by, created_at desc);

alter table public.coop_members enable row level security;
alter table public.coop_invites enable row level security;
revoke all on public.coop_members, public.coop_invites from anon, authenticated;

-- quem é o dono do fichário (interno)
create or replace function public.coop_owner_of(p_kind text, p_binder uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'cards'   then (select b.user_id from public.custom_binders b where b.id = p_binder and coalesce(b.filter_config->>'type', 'manual') = 'manual')
    when 'sleeves' then (select b.user_id from public.sleeve_binders b where b.id = p_binder) end
$$;
revoke execute on function public.coop_owner_of(text, uuid) from public, anon, authenticated;

-- a pessoa logada é membro (não dono) deste fichário?
create or replace function public.coop_is_member(p_kind text, p_binder uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coop_members m where m.kind = p_kind and m.binder_id = p_binder and m.user_id = (select auth.uid()))
$$;
revoke execute on function public.coop_is_member(text, uuid) from public, anon;
grant execute on function public.coop_is_member(text, uuid) to authenticated;

-- membros leem e editam o fichário (excluir continua só com o dono, pela política antiga)
drop policy if exists custom_binders_coop_select on public.custom_binders;
drop policy if exists custom_binders_coop_update on public.custom_binders;
create policy custom_binders_coop_select on public.custom_binders for select to authenticated using (public.coop_is_member('cards', id));
create policy custom_binders_coop_update on public.custom_binders for update to authenticated
  using (public.coop_is_member('cards', id)) with check (public.coop_is_member('cards', id));
drop policy if exists sleeve_binders_coop_select on public.sleeve_binders;
drop policy if exists sleeve_binders_coop_update on public.sleeve_binders;
create policy sleeve_binders_coop_select on public.sleeve_binders for select to authenticated using (public.coop_is_member('sleeves', id));
create policy sleeve_binders_coop_update on public.sleeve_binders for update to authenticated
  using (public.coop_is_member('sleeves', id)) with check (public.coop_is_member('sleeves', id));

-- guarda: ninguém troca o dono; membro não liga/desliga "Favoritos" nem muda o tipo do fichário de cartas
create or replace function public.coop_binder_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.gravacao_do_site() then return new; end if;
  if new.user_id is distinct from old.user_id then raise exception 'Não é possível trocar o dono do fichário.'; end if;
  if tg_table_name = 'custom_binders' and old.user_id is distinct from (select auth.uid()) then
    if (new.filter_config->'favorites') is distinct from (old.filter_config->'favorites')
       or (new.filter_config->>'type') is distinct from (old.filter_config->>'type') then
      raise exception 'Só o dono pode mudar isso.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists coop_binder_guard on public.custom_binders;
create trigger coop_binder_guard before update on public.custom_binders for each row execute function public.coop_binder_guard();
drop trigger if exists coop_binder_guard on public.sleeve_binders;
create trigger coop_binder_guard before update on public.sleeve_binders for each row execute function public.coop_binder_guard();
revoke execute on function public.coop_binder_guard() from public, anon, authenticated;

-- fichário excluído: some a cooperação junto
create or replace function public.coop_binder_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := case when tg_table_name = 'custom_binders' then 'cards' else 'sleeves' end;
begin
  delete from public.coop_members where kind = k and binder_id = old.id;
  delete from public.coop_invites where kind = k and binder_id = old.id;
  return old;
end $$;
drop trigger if exists coop_binder_deleted on public.custom_binders;
create trigger coop_binder_deleted after delete on public.custom_binders for each row execute function public.coop_binder_deleted();
drop trigger if exists coop_binder_deleted on public.sleeve_binders;
create trigger coop_binder_deleted after delete on public.sleeve_binders for each row execute function public.coop_binder_deleted();
revoke execute on function public.coop_binder_deleted() from public, anon, authenticated;

-- marcações do fichário de cartas por partes (agora vale para dono e membros; a permissão é a do RLS)
create or replace function public.cb_apply_owned(p_binder uuid, p_set jsonb default '{}'::jsonb, p_remove text[] default '{}'::text[])
returns setof public.custom_binders language sql set search_path = '' as $$
  update public.custom_binders set
    filter_config = jsonb_set(coalesce(filter_config, '{}'::jsonb), '{manual_owned}',
      (coalesce(filter_config->'manual_owned', '{}'::jsonb) - coalesce(p_remove, '{}'::text[])) || coalesce(p_set, '{}'::jsonb), true),
    updated_at = now()
  where id = p_binder
    and jsonb_typeof(coalesce(p_set, '{}'::jsonb)) = 'object'
  returning *;
$$;

-- lista e marcações do fichário de sleeves por partes
create or replace function public.sleeve_binder_apply(p_binder uuid, p_add uuid[] default '{}', p_remove uuid[] default '{}',
  p_owned_set jsonb default '{}'::jsonb, p_owned_remove text[] default '{}') returns setof public.sleeve_binders
language sql set search_path = '' as $$
  update public.sleeve_binders b set
    sleeve_ids = (
      select coalesce(array_agg(z.x order by z.o), '{}'::uuid[]) from (
        select t.x, t.o from unnest(b.sleeve_ids) with ordinality t(x, o) where not (t.x = any(coalesce(p_remove, '{}')))
        union all
        select a.x, 1000000 + min(a.o) from unnest(coalesce(p_add, '{}')) with ordinality a(x, o)
          where not (a.x = any(b.sleeve_ids)) and not (a.x = any(coalesce(p_remove, '{}'))) group by a.x
      ) z),
    owned = ((b.owned - coalesce(p_owned_remove, '{}'::text[])) - coalesce((select array_agg(r::text) from unnest(coalesce(p_remove, '{}')) r), '{}'::text[]))
            || coalesce(p_owned_set, '{}'::jsonb),
    updated_at = now()
  where b.id = p_binder and jsonb_typeof(coalesce(p_owned_set, '{}'::jsonb)) = 'object'
  returning b.*;
$$;
revoke execute on function public.sleeve_binder_apply(uuid, uuid[], uuid[], jsonb, text[]) from public, anon;
grant execute on function public.sleeve_binder_apply(uuid, uuid[], uuid[], jsonb, text[]) to authenticated;

-- nome que aparece para os outros (o mesmo do ranking)
create or replace function public.coop_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim((select p.display_name from public.profiles p where p.user_id = p_user)), ''), 'Treinador')
$$;
revoke execute on function public.coop_name(uuid) from public, anon, authenticated;

-- gerar link de convite (dono ou membro); vale 7 dias
create or replace function public.coop_create_invite(p_kind text, p_binder uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_tok text; v_exp timestamptz;
begin
  if v_uid is null then raise exception 'Faça login.'; end if;
  v_owner := public.coop_owner_of(p_kind, p_binder);
  if v_owner is null then raise exception 'Este fichário não pode ser cooperativo.'; end if;
  if v_owner <> v_uid and not public.coop_is_member(p_kind, p_binder) then raise exception 'Fichário não encontrado.'; end if;
  if (select count(*) from public.coop_invites i where i.created_by = v_uid and i.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Muitos links seguidos. Aguarde um pouco.';
  end if;
  v_tok := replace(gen_random_uuid()::text, '-', ''); v_exp := now() + interval '7 days';
  insert into public.coop_invites (token, kind, binder_id, created_by, expires_at) values (v_tok, p_kind, p_binder, v_uid, v_exp);
  return jsonb_build_object('token', v_tok, 'expires_at', v_exp);
end $$;

-- ver o convite antes de aceitar (só logado)
create or replace function public.coop_invite_info(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); i public.coop_invites; v_owner uuid; v_name text; v_n int;
begin
  if v_uid is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then return jsonb_build_object('ok', false, 'reason', 'invalido'); end if;
  select * into i from public.coop_invites where token = p_token;
  if not found or i.revoked then return jsonb_build_object('ok', false, 'reason', 'invalido'); end if;
  if i.expires_at < now() then return jsonb_build_object('ok', false, 'reason', 'expirado'); end if;
  v_owner := public.coop_owner_of(i.kind, i.binder_id);
  if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'invalido'); end if;
  v_name := case i.kind when 'cards' then (select b.name from public.custom_binders b where b.id = i.binder_id)
                        else (select b.name from public.sleeve_binders b where b.id = i.binder_id) end;
  v_n := 1 + (select count(*) from public.coop_members m where m.kind = i.kind and m.binder_id = i.binder_id);
  return jsonb_build_object('ok', true, 'kind', i.kind, 'binder_id', i.binder_id, 'name', v_name, 'owner_name', public.coop_name(v_owner),
    'people', v_n, 'max', 5, 'expires_at', i.expires_at,
    'already', v_owner = v_uid or exists (select 1 from public.coop_members m where m.kind = i.kind and m.binder_id = i.binder_id and m.user_id = v_uid));
end $$;

-- entrar pelo convite (até 5 pessoas contando o dono)
create or replace function public.coop_join(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); i public.coop_invites; v_owner uuid;
begin
  if v_uid is null then raise exception 'Faça login.'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then raise exception 'Convite inválido.'; end if;
  select * into i from public.coop_invites where token = p_token;
  if not found or i.revoked then raise exception 'Convite inválido ou cancelado.'; end if;
  if i.expires_at < now() then raise exception 'Este convite expirou. Peça um link novo.'; end if;
  perform pg_advisory_xact_lock(hashtext('coop:' || i.kind || ':' || i.binder_id::text));
  v_owner := public.coop_owner_of(i.kind, i.binder_id);
  if v_owner is null then raise exception 'Este fichário não existe mais.'; end if;
  if v_owner = v_uid or exists (select 1 from public.coop_members m where m.kind = i.kind and m.binder_id = i.binder_id and m.user_id = v_uid) then
    return jsonb_build_object('kind', i.kind, 'binder_id', i.binder_id, 'already', true);
  end if;
  if (select count(*) from public.coop_members m where m.kind = i.kind and m.binder_id = i.binder_id) >= 4 then
    raise exception 'Este fichário já tem 5 pessoas.';
  end if;
  insert into public.coop_members (kind, binder_id, user_id) values (i.kind, i.binder_id, v_uid);
  return jsonb_build_object('kind', i.kind, 'binder_id', i.binder_id, 'already', false);
end $$;

-- pessoas do fichário e o link ativo
create or replace function public.coop_info(p_kind text, p_binder uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; inv record;
begin
  if v_uid is null then raise exception 'Faça login.'; end if;
  v_owner := public.coop_owner_of(p_kind, p_binder);
  if v_owner is null or (v_owner <> v_uid and not public.coop_is_member(p_kind, p_binder)) then raise exception 'Fichário não encontrado.'; end if;
  select token, expires_at into inv from public.coop_invites i
    where i.kind = p_kind and i.binder_id = p_binder and not i.revoked and i.expires_at > now() order by i.created_at desc limit 1;
  return jsonb_build_object(
    'is_owner', v_owner = v_uid,
    'owner', jsonb_build_object('name', public.coop_name(v_owner), 'is_me', v_owner = v_uid),
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', public.coop_name(m.user_id), 'is_me', m.user_id = v_uid,
                 'user_id', case when v_owner = v_uid then m.user_id end, 'joined_at', m.joined_at) order by m.joined_at)
               from public.coop_members m where m.kind = p_kind and m.binder_id = p_binder), '[]'::jsonb),
    'invite', case when inv.token is null then null else jsonb_build_object('token', inv.token, 'expires_at', inv.expires_at) end,
    'max', 5);
end $$;

-- quais dos meus fichários são cooperativos (para a lista)
create or replace function public.coop_mine(p_kind text) returns table (binder_id uuid, people int, owner_name text, is_owner boolean)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select m.binder_id from public.coop_members m where m.kind = p_kind and m.user_id = (select auth.uid())
    union
    select m.binder_id from public.coop_members m where m.kind = p_kind and public.coop_owner_of(p_kind, m.binder_id) = (select auth.uid())
  )
  select x.binder_id, 1 + (select count(*) from public.coop_members m where m.kind = p_kind and m.binder_id = x.binder_id)::int,
         public.coop_name(public.coop_owner_of(p_kind, x.binder_id)), public.coop_owner_of(p_kind, x.binder_id) = (select auth.uid())
  from mine x where (select auth.uid()) is not null and public.coop_owner_of(p_kind, x.binder_id) is not null
$$;

create or replace function public.coop_leave(p_kind text, p_binder uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.coop_members where kind = p_kind and binder_id = p_binder and user_id = (select auth.uid());
$$;

create or replace function public.coop_remove_member(p_kind text, p_binder uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.coop_owner_of(p_kind, p_binder) is distinct from auth.uid() then raise exception 'Só o dono pode tirar pessoas.'; end if;
  delete from public.coop_members where kind = p_kind and binder_id = p_binder and user_id = p_user;
end $$;

create or replace function public.coop_revoke_invites(p_kind text, p_binder uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := public.coop_owner_of(p_kind, p_binder);
begin
  if auth.uid() is null or v_owner is null or (v_owner <> auth.uid() and not public.coop_is_member(p_kind, p_binder)) then raise exception 'Fichário não encontrado.'; end if;
  update public.coop_invites set revoked = true where kind = p_kind and binder_id = p_binder and not revoked;
end $$;

do $$ declare f text; begin
  foreach f in array array['coop_create_invite(text, uuid)', 'coop_invite_info(text)', 'coop_join(text)', 'coop_info(text, uuid)',
                           'coop_mine(text)', 'coop_leave(text, uuid)', 'coop_remove_member(text, uuid, uuid)', 'coop_revoke_invites(text, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- link compartilhado (somente leitura) de um fichário cooperativo: vale para qualquer pessoa do fichário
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
      into v_owned from public.sleeve_binders b
      where b.id = r.binder_id and (b.user_id = r.user_id or exists (select 1 from public.coop_members m where m.kind = 'sleeves' and m.binder_id = b.id and m.user_id = r.user_id));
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

-- muda só a ordem: o que estiver no fichário e não vier na lista (ex.: adicionado por outra pessoa agora) vai para o fim
create or replace function public.sleeve_binder_reorder(p_binder uuid, p_order uuid[]) returns setof public.sleeve_binders
language sql set search_path = '' as $$
  update public.sleeve_binders b set
    sleeve_ids = (
      select coalesce(array_agg(z.x order by z.o), '{}'::uuid[]) from (
        select p.x, min(p.o) as o from unnest(coalesce(p_order, '{}')) with ordinality p(x, o) where p.x = any(b.sleeve_ids) group by p.x
        union all
        select t.x, 1000000 + t.o from unnest(b.sleeve_ids) with ordinality t(x, o) where not (t.x = any(coalesce(p_order, '{}')))
      ) z),
    updated_at = now()
  where b.id = p_binder
  returning b.*;
$$;
revoke execute on function public.sleeve_binder_reorder(uuid, uuid[]) from public, anon;
grant execute on function public.sleeve_binder_reorder(uuid, uuid[]) to authenticated;
