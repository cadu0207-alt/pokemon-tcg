-- =====================================================================
-- Minigame item 20 (23/12/2026): temporadas mensais do rank de batalha + ranking da Início no fuso de Brasília
--   * A patente passa a ser da TEMPORADA (mês no fuso de Brasília). O XP de carreira (battle_xp) continua
--     só subindo, como antes — agora ele é o total de todas as temporadas.
--   * Na virada do mês, a temporada que acabou vai para o histórico (wild_battle_seasons) com a patente final
--     (é o selo da temporada) e o XP do mês recomeça.
--     Quem chegou longe não começa do zero: começa 2 patentes abaixo da final
--       Mestre → começa como Veterano (1.000) · Ás → começa como Treinador (250) · o resto começa do 0.
--   * Dezembro/2026 é a temporada de lançamento: vale o XP que cada um já tem (veio do histórico no item 17).
--   * A virada é feita na primeira batalha ou na primeira vez que o jogo abre o rank no mês novo (sem agendador).
--   * Ranking da Início: Hoje / Semana / Mês passam a virar à meia-noite de Brasília (antes, 21h, pelo UTC).
--     A semana começa na segunda-feira. O cache de 10 minutos também é descartado na virada.
--   Funções existentes alteradas (por âncora): wp_battle_rank_add, wild_ranking_compute, wild_ranking.
--   Funções novas: wp_brt_season, wp_brt_period_start, wp_battle_season_carry, wp_battle_season_roll,
--                  wild_battle_season_me.
--   Idempotente: pode rodar de novo. Rodar o arquivo inteiro de uma vez.
--   Publicar junto com o wild_pokemon.js do mesmo commit.
-- =====================================================================
begin;

-- ── PARTE 1: datas no fuso de Brasília ───────────────────────────────
create or replace function public.wp_brt_season(p_at timestamptz) returns text
language sql stable set search_path = public as $$
  select to_char(p_at at time zone 'America/Sao_Paulo', 'YYYY-MM');
$$;
revoke execute on function public.wp_brt_season(timestamptz) from public, anon, authenticated;

-- início do dia / semana (segunda) / mês em Brasília, como timestamptz; 'all' = -infinity
create or replace function public.wp_brt_period_start(p_period text) returns timestamptz
language sql stable set search_path = public as $$
  select case p_period
    when 'day'   then date_trunc('day',   now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    when 'week'  then date_trunc('week',  now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    when 'month' then date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    else '-infinity'::timestamptz end;
$$;
revoke execute on function public.wp_brt_period_start(text) from public, anon, authenticated;

-- ── PARTE 2: colunas da temporada e histórico ────────────────────────
alter table public.wild_battle_rank
  add column if not exists season        text,
  add column if not exists season_xp     int not null default 0,
  add column if not exists season_wins   int not null default 0,
  add column if not exists season_losses int not null default 0,
  add column if not exists season_carry  int not null default 0;  -- com quanto XP a temporada atual começou

create table if not exists public.wild_battle_seasons (
  user_id    uuid not null references auth.users(id) on delete cascade,
  season     text not null,                 -- 'AAAA-MM' (Brasília)
  xp         int  not null,                 -- XP final da temporada
  carry_xp   int  not null default 0,       -- com quanto ela começou
  wins       int  not null default 0,
  losses     int  not null default 0,
  level      int  not null,
  rank_name  text not null,                 -- patente final = selo da temporada
  closed_at  timestamptz not null default now(),
  primary key (user_id, season)
);
alter table public.wild_battle_seasons enable row level security;
drop policy if exists wild_battle_seasons_select_own on public.wild_battle_seasons;
create policy wild_battle_seasons_select_own on public.wild_battle_seasons for select using (auth.uid() = user_id);
revoke all on public.wild_battle_seasons from anon;
revoke insert, update, delete, truncate on public.wild_battle_seasons from authenticated;
grant select on public.wild_battle_seasons to authenticated;

-- Temporada de lançamento (só para quem ainda não tem temporada): o XP que já tem vale para dezembro.
update public.wild_battle_rank
   set season = public.wp_brt_season(now()), season_xp = battle_xp, season_wins = wins, season_losses = losses, season_carry = 0
 where season is null;

-- ── PARTE 3: virada da temporada ─────────────────────────────────────
-- Com quanto XP a temporada nova começa, pela patente final da anterior (2 patentes abaixo)
create or replace function public.wp_battle_season_carry(p_level int) returns int
language sql immutable set search_path = public as $$
  select case when p_level >= 5 then 1000 when p_level = 4 then 250 else 0 end;
$$;
revoke execute on function public.wp_battle_season_carry(int) from public, anon, authenticated;

-- Fecha a temporada antiga deste jogador (se o mês virou) e abre a do mês atual. Não faz nada se já está no mês.
create or replace function public.wp_battle_season_roll(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_row   public.wild_battle_rank;
  v_cur   text := public.wp_brt_season(now());
  v_info  jsonb;
  v_carry int;
begin
  select * into v_row from public.wild_battle_rank where user_id = p_user for update;
  if not found or v_row.season = v_cur then return; end if;
  v_info := public.wp_battle_rank_info(v_row.season_xp);
  if v_row.season is not null and v_row.season < v_cur and (v_row.season_xp > 0 or v_row.season_wins + v_row.season_losses > 0) then
    insert into public.wild_battle_seasons (user_id, season, xp, carry_xp, wins, losses, level, rank_name)
    values (p_user, v_row.season, v_row.season_xp, v_row.season_carry, v_row.season_wins, v_row.season_losses,
            (v_info->>'level')::int, v_info->>'name')
    on conflict (user_id, season) do nothing;
  end if;
  v_carry := case when v_row.season is null then v_row.season_xp
                  else least(public.wp_battle_season_carry((v_info->>'level')::int), v_row.season_xp) end;
  update public.wild_battle_rank
     set season = v_cur, season_xp = v_carry, season_carry = v_carry, season_wins = 0, season_losses = 0
   where user_id = p_user;
end; $$;
revoke execute on function public.wp_battle_season_roll(uuid) from public, anon, authenticated;

-- ── PARTE 4: wp_battle_rank_add passa a somar na temporada (patente = XP da temporada) ──
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wp_battle_rank_add(uuid,integer,boolean)'::regprocedure);
  if position('wp_battle_season_roll' in src) > 0 then raise notice 'wp_battle_rank_add: já aplicado'; return; end if;

  if position('select battle_xp into v_before from public.wild_battle_rank where user_id = p_user;' in src) = 0 then raise exception 'âncora 1 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, 'select battle_xp into v_before from public.wild_battle_rank where user_id = p_user;',
    'perform public.wp_battle_season_roll(p_user); -- item 20: vira a temporada se o mês mudou'
    || chr(10) || '  select season_xp into v_before from public.wild_battle_rank where user_id = p_user;');

  if position('insert into public.wild_battle_rank as r (user_id, battle_xp, wins, losses, updated_at)' in src) = 0 then raise exception 'âncora 2 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, 'insert into public.wild_battle_rank as r (user_id, battle_xp, wins, losses, updated_at)',
    'insert into public.wild_battle_rank as r (user_id, battle_xp, wins, losses, updated_at, season, season_xp, season_wins, season_losses)');

  if position('case when p_won then 0 else 1 end, now())' in src) = 0 then raise exception 'âncora 3 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, 'case when p_won then 0 else 1 end, now())',
    'case when p_won then 0 else 1 end, now(), public.wp_brt_season(now()), greatest(coalesce(p_xp, 0), 0), case when p_won then 1 else 0 end, case when p_won then 0 else 1 end)');

  if position('updated_at = now()' in src) = 0 then raise exception 'âncora 4 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, 'updated_at = now()',
    'season_xp     = r.season_xp + excluded.season_xp,'
    || chr(10) || '        season_wins   = r.season_wins + excluded.season_wins,'
    || chr(10) || '        season_losses = r.season_losses + excluded.season_losses,'
    || chr(10) || '        updated_at = now()');

  if position('v_info := public.wp_battle_rank_info(v_row.battle_xp);' in src) = 0 then raise exception 'âncora 5 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, 'v_info := public.wp_battle_rank_info(v_row.battle_xp);', 'v_info := public.wp_battle_rank_info(v_row.season_xp);');

  if position('''losses'', v_row.losses,' in src) = 0 then raise exception 'âncora 6 de wp_battle_rank_add não encontrada'; end if;
  src := replace(src, '''losses'', v_row.losses,',
    '''losses'', v_row.losses, ''career_xp'', v_row.battle_xp, ''season'', v_row.season,'
    || ' ''season_wins'', v_row.season_wins, ''season_losses'', v_row.season_losses,');
  execute src;
end $do$;
revoke execute on function public.wp_battle_rank_add(uuid, int, boolean) from public, anon, authenticated;

-- ── PARTE 5: o jogo lê a temporada atual e a anterior ────────────────
create or replace function public.wild_battle_season_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_row  public.wild_battle_rank;
  v_cur  text := public.wp_brt_season(now());
  v_end  timestamptz := (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo';
  v_prev jsonb;
  v_hist jsonb;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  perform public.wp_battle_season_roll(v_uid);
  select * into v_row from public.wild_battle_rank where user_id = v_uid;

  select jsonb_build_object('season', s.season, 'xp', s.xp, 'level', s.level, 'name', s.rank_name, 'wins', s.wins, 'losses', s.losses)
    into v_prev
  from public.wild_battle_seasons s where s.user_id = v_uid order by s.season desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('season', h.season, 'xp', h.xp, 'level', h.level, 'name', h.rank_name) order by h.season desc), '[]'::jsonb)
    into v_hist
  from (select * from public.wild_battle_seasons where user_id = v_uid order by season desc limit 12) h;

  return public.wp_battle_rank_info(coalesce(v_row.season_xp, 0)) || jsonb_build_object(
    'season', v_cur, 'ends_at', v_end,
    'carry', coalesce(v_row.season_carry, 0),
    'season_wins', coalesce(v_row.season_wins, 0), 'season_losses', coalesce(v_row.season_losses, 0),
    'career_xp', coalesce(v_row.battle_xp, 0), 'wins', coalesce(v_row.wins, 0), 'losses', coalesce(v_row.losses, 0),
    'previous', v_prev, 'history', v_hist);
end; $$;
revoke execute on function public.wild_battle_season_me() from public, anon;
grant execute on function public.wild_battle_season_me() to authenticated;

-- ── PARTE 6: ranking da Início no fuso de Brasília ───────────────────
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wild_ranking_compute(text)'::regprocedure);
  if position('wp_brt_period_start' in src) > 0 then raise notice 'wild_ranking_compute: já aplicado'; return; end if;
  if position('v_since := date_trunc(''day'', now());' in src) = 0
     or position('v_since := date_trunc(''week'', now());' in src) = 0
     or position('v_since := date_trunc(''month'', now());' in src) = 0 then
    raise exception 'âncoras de wild_ranking_compute não encontradas';
  end if;
  src := replace(src, 'v_since := date_trunc(''day'', now());',   'v_since := public.wp_brt_period_start(''day'');');
  src := replace(src, 'v_since := date_trunc(''week'', now());',  'v_since := public.wp_brt_period_start(''week'');');
  src := replace(src, 'v_since := date_trunc(''month'', now());', 'v_since := public.wp_brt_period_start(''month'');');
  execute src;
end $do$;
revoke execute on function public.wild_ranking_compute(text) from public, anon, authenticated;

-- o cache de 10 minutos não pode atravessar a meia-noite de Brasília (mostraria o dia anterior)
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wild_ranking(text)'::regprocedure);
  if position('wp_brt_period_start' in src) > 0 then raise notice 'wild_ranking: já aplicado'; return; end if;
  if position('if v_computed_at is null or v_computed_at < now() - interval ''10 minutes'' then' in src) = 0 then
    raise exception 'âncora de wild_ranking não encontrada';
  end if;
  src := replace(src, 'if v_computed_at is null or v_computed_at < now() - interval ''10 minutes'' then',
    'if v_computed_at is null or v_computed_at < now() - interval ''10 minutes'' or v_computed_at < public.wp_brt_period_start(p_period) then');
  execute src;
end $do$;
-- (mantém o acesso que a função já tinha: anon e authenticated leem o ranking da Início)

-- o cache calculado com o corte do UTC é refeito na próxima leitura (nada é apagado)
update public.wild_ranking_cache set computed_at = '2000-01-01'::timestamptz where period in ('day', 'week', 'month');  -- computed_at é not null em produção

commit;
