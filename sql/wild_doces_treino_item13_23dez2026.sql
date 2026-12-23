-- =====================================================================
-- Minigame item 13 (23/12/2026): Doces e treino — escolhas do Eduardo
--   * Doce único e escasso: ao liberar um Pokémon (ou capturar com a mochila cheia) há chance de ganhar 1 doce:
--     comum 10%, rara 25%, especial 50%, ultra 100%  ("Escasso": ~1 doce a cada 7 Pokémon soltos)
--   * 1 doce = 1 treino: +1 a +3 no atributo escolhido. Sem desfazer e sem devolver o doce.
--   * Teto por Pokémon: +15 no total e +5 por atributo; nenhum atributo passa de 100.
--   * Espécime Perfeito continua só pela sorte da captura (calculado sem o treino).
--   * Liberar um Pokémon treinado perde o que foi gasto nele.
-- Rodar em 3 partes no SQL Editor (1: tabelas/colunas; 2: funções; 3: catch_wild_pokemon).
-- =====================================================================

-- ── PARTE 1: tabelas e colunas ────────────────────────────────────────
create table if not exists public.wild_candies (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  candies    int not null default 0 check (candies >= 0),
  earned     int not null default 0,
  spent      int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.wild_candies enable row level security;
drop policy if exists wild_candies_select_own on public.wild_candies;
create policy wild_candies_select_own on public.wild_candies for select using (auth.uid() = user_id);
revoke insert, update, delete on public.wild_candies from anon, authenticated;
grant select on public.wild_candies to authenticated;

create table if not exists public.wild_training_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  backpack_id uuid not null,
  stat        text not null,
  gain        smallint not null,
  created_at  timestamptz not null default now()
);
alter table public.wild_training_log enable row level security;  -- sem policy: só as funções leem/escrevem
create index if not exists wild_training_log_user_idx on public.wild_training_log (user_id, created_at desc);

alter table public.wild_backpack
  add column if not exists t_hp   smallint not null default 0,
  add column if not exists t_atk  smallint not null default 0,
  add column if not exists t_def  smallint not null default 0,
  add column if not exists t_spd  smallint not null default 0,
  add column if not exists t_crit smallint not null default 0;

-- Espécime Perfeito pela sorte da captura: desconta o treino
alter table public.wild_backpack drop column if exists exceptional;
alter table public.wild_backpack add column exceptional boolean generated always as (
  ((hp - t_hp) + (atk - t_atk) + (def - t_def) + (spd - t_spd) + (crit - t_crit)) >= 400
  or ((hp - t_hp) >= 75 and (atk - t_atk) >= 75 and (def - t_def) >= 75 and (spd - t_spd) >= 75 and (crit - t_crit) >= 75)
) stored;

-- ── PARTE 2: funções ──────────────────────────────────────────────────
create or replace function public.wp_candy_chance(p_rarity text) returns numeric
language sql immutable as $$
  select case p_rarity when 'comum' then 0.10 when 'rara' then 0.25 when 'especial' then 0.50 when 'ultra_rara' then 1.0 else 0 end::numeric;
$$;

-- sorteia o doce de um Pokémon que saiu (liberado ou sem lugar na mochila); devolve 0 ou 1
create or replace function public.wp_candy_roll(p_user uuid, p_rarity text) returns int
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or random() >= public.wp_candy_chance(p_rarity) then return 0; end if;
  insert into wild_candies (user_id, candies, earned) values (p_user, 1, 1)
  on conflict (user_id) do update set candies = wild_candies.candies + 1, earned = wild_candies.earned + 1, updated_at = now();
  return 1;
end; $$;
revoke all on function public.wp_candy_roll(uuid, text) from public, anon, authenticated;

create or replace function public.wild_candy_balance() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select candies from wild_candies where user_id = auth.uid()), 0);
$$;
revoke execute on function public.wild_candy_balance() from public, anon;
grant execute on function public.wild_candy_balance() to authenticated;

-- liberar com resposta completa (o site novo usa esta)
create or replace function public.release_wild_pokemon_v2(p_backpack_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rarity text;
  v_candy  int := 0;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  update wild_loadout set team_ids = array_remove(team_ids, p_backpack_id), updated_at = now()
   where user_id = auth.uid() and p_backpack_id = any(team_ids);
  delete from wild_backpack where id = p_backpack_id and user_id = auth.uid() returning rarity into v_rarity;
  if v_rarity is null then return jsonb_build_object('ok', false); end if;
  v_candy := wp_candy_roll(auth.uid(), v_rarity);
  return jsonb_build_object('ok', true, 'candy_gained', v_candy, 'candies', wild_candy_balance());
end; $$;
revoke execute on function public.release_wild_pokemon_v2(uuid) from public, anon;
grant execute on function public.release_wild_pokemon_v2(uuid) to authenticated;

-- a antiga (site em cache) continua funcionando e também sorteia o doce
create or replace function public.release_wild_pokemon(p_backpack_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  return coalesce((public.release_wild_pokemon_v2(p_backpack_id)->>'ok')::boolean, false);
end; $$;
revoke execute on function public.release_wild_pokemon(uuid) from public, anon;
grant execute on function public.release_wild_pokemon(uuid) to authenticated;

-- treino: gasta 1 doce, +1 a +3 no atributo (limitado pelos tetos), sem desfazer
create or replace function public.wild_train(p_backpack_id uuid, p_stat text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c_total_cap constant int := 15;
  c_stat_cap  constant int := 5;
  b       wild_backpack%rowtype;
  v_cur   int; v_t int; v_total int; v_room int; v_gain int;
  v_left  int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  if p_stat not in ('hp','atk','def','spd','crit') then raise exception 'Atributo inválido.'; end if;
  select * into b from wild_backpack where id = p_backpack_id and user_id = auth.uid() for update;
  if not found then raise exception 'Esse Pokémon não está na sua mochila.'; end if;

  v_cur := case p_stat when 'hp' then b.hp when 'atk' then b.atk when 'def' then b.def when 'spd' then b.spd else b.crit end;
  v_t   := case p_stat when 'hp' then b.t_hp when 'atk' then b.t_atk when 'def' then b.t_def when 'spd' then b.t_spd else b.t_crit end;
  v_total := b.t_hp + b.t_atk + b.t_def + b.t_spd + b.t_crit;
  v_room := least(c_stat_cap - v_t, c_total_cap - v_total, 100 - v_cur);
  if v_total >= c_total_cap then raise exception 'Este Pokémon já chegou ao limite de treino (+15).'; end if;
  if v_t >= c_stat_cap then raise exception 'Este atributo já chegou ao limite de treino (+5).'; end if;
  if v_cur >= 100 then raise exception 'Este atributo já está em 100.'; end if;

  update wild_candies set candies = candies - 1, spent = spent + 1, updated_at = now()
   where user_id = auth.uid() and candies >= 1 returning candies into v_left;
  if not found then raise exception 'Você não tem doces.'; end if;

  v_gain := least(1 + floor(random() * 3)::int, v_room);
  update wild_backpack set
    hp   = hp   + case when p_stat = 'hp'   then v_gain else 0 end, t_hp   = t_hp   + case when p_stat = 'hp'   then v_gain else 0 end,
    atk  = atk  + case when p_stat = 'atk'  then v_gain else 0 end, t_atk  = t_atk  + case when p_stat = 'atk'  then v_gain else 0 end,
    def  = def  + case when p_stat = 'def'  then v_gain else 0 end, t_def  = t_def  + case when p_stat = 'def'  then v_gain else 0 end,
    spd  = spd  + case when p_stat = 'spd'  then v_gain else 0 end, t_spd  = t_spd  + case when p_stat = 'spd'  then v_gain else 0 end,
    crit = crit + case when p_stat = 'crit' then v_gain else 0 end, t_crit = t_crit + case when p_stat = 'crit' then v_gain else 0 end
  where id = b.id returning * into b;
  insert into wild_training_log (user_id, backpack_id, stat, gain) values (auth.uid(), b.id, p_stat, v_gain);

  return jsonb_build_object('gain', v_gain, 'stat', p_stat, 'candies', v_left,
    'entry', jsonb_build_object('id', b.id, 'hp', b.hp, 'atk', b.atk, 'def', b.def, 'spd', b.spd, 'crit', b.crit,
      't_hp', b.t_hp, 't_atk', b.t_atk, 't_def', b.t_def, 't_spd', b.t_spd, 't_crit', b.t_crit, 'exceptional', b.exceptional));
end; $$;
revoke execute on function public.wild_train(uuid, text) from public, anon;
grant execute on function public.wild_train(uuid, text) to authenticated;

-- ── PARTE 3: catch_wild_pokemon — doce para a captura sem lugar e para o Pokémon trocado ──
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid)'::regprocedure);
  if position('v_candy' in src) > 0 then raise notice 'já aplicado'; return; end if;

  if position('v_mult           numeric;' in src) = 0 then raise exception 'âncora 1 não encontrada'; end if;
  src := replace(src, 'v_mult           numeric;', 'v_mult           numeric;' || chr(10) || '  v_candy          int := 0;' || chr(10) || '  v_rel_rarity     text;');

  if position('delete from wild_backpack where id = p_release_id and user_id = auth.uid();' in src) = 0 then raise exception 'âncora 2 não encontrada'; end if;
  src := replace(src, 'delete from wild_backpack where id = p_release_id and user_id = auth.uid();',
    'delete from wild_backpack where id = p_release_id and user_id = auth.uid() returning rarity into v_rel_rarity;'
    || ' if v_rel_rarity is not null then v_candy := v_candy + wp_candy_roll(auth.uid(), v_rel_rarity); end if;');

  if position('v_backpack_skipped := true;' in src) = 0 then raise exception 'âncora 3 não encontrada'; end if;
  src := replace(src, 'v_backpack_skipped := true;',
    'v_backpack_skipped := true; v_candy := v_candy + wp_candy_roll(auth.uid(), v_sp.rarity); -- item 13: sem lugar na mochila, chance de doce');

  if position('''backpack_skipped'', v_backpack_skipped,' in src) = 0 then raise exception 'âncora 4 não encontrada'; end if;
  src := replace(src, '''backpack_skipped'', v_backpack_skipped,',
    '''backpack_skipped'', v_backpack_skipped, ''candy_gained'', v_candy, ''candies'', wild_candy_balance(),');

  execute src;
end $do$;
grant execute on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid) to authenticated;
revoke execute on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid) from anon;
