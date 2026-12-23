-- 23/12/2026 — Pokémon Escondidos: correções dos itens 1 a 8 do plano de prioridades (um SQL só)
-- Rodar UMA vez no SQL Editor do Supabase (projeto pokemon-tcg-dashboard). Tudo roda numa transação:
-- se qualquer parte falhar, nada muda. Pode rodar de novo sem problema.
--
-- Bases: wild_spawn e catch_wild_pokemon do pacote E2 (wild_e2_cadastro_bolas_27nov2026.sql),
-- battle_random_opponent e wild_ranking_compute do pacote C (wild_servidor_pacote_c_17out2026.sql),
-- wild_grant_passive_ball da 2ª revisão de segurança (UPDATE condicional, sem corrida).
-- Antes de rodar, vale conferir se as funções publicadas no banco são iguais às desses arquivos.
--
-- ══ ITEM 1: CAPTURA — raridade e pokébolas ══════════════════════════════════════
-- R1. O sorteio usava a meta diária da raridade (240/86/34/24) como peso de CADA espécie. Como há 70 comuns e
--     só 6 ultra-raras, a ultra-rara saía em 0,65% das aparições em vez dos 6,25% planejados. Agora sorteia
--     primeiro a raridade (62,5% / 22,4% / 8,9% / 6,25%) e depois uma espécie dela. Mesmo conserto em wpPickMon.
-- R2. Teto de Poké Balls por uso do site: 5 → 10 por dia (wp_passive_ball_cap()). A chance por aparição sobe
--     de 6% para 40% no navegador. Quem está sem NENHUMA bola ganha 1 Poké Ball junto com a aparição (no teto).
-- R3. Chance de cada bola no seletor: só no navegador (wild_pokemon.js).

begin;

-- ── 0) Teto diário de Poké Balls por uso do site (um lugar só) ─────────────────
create or replace function public.wp_passive_ball_cap()
returns int
language sql immutable
as $$ select 10 $$;
revoke all on function public.wp_passive_ball_cap() from public, anon, authenticated;

-- ── 1) Ganho por uso do site: teto 10/dia, atômico (sem corrida) ──────────────
create or replace function public.wild_grant_passive_ball()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_min_gap constant interval := interval '60 seconds'; -- intervalo mínimo entre dois ganhos
  v_cap int := public.wp_passive_ball_cap();
  r public.wild_daily; b public.wild_balls;
  v_rows int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  perform public.wild_init_balls();
  r := public.wild_daily_touch(auth.uid());
  -- checagem e gravação no mesmo UPDATE: duas chamadas ao mesmo tempo não passam do teto
  update public.wild_daily
     set passive_balls = passive_balls + 1, last_passive_at = now(), updated_at = now()
   where user_id = auth.uid()
     and passive_balls < v_cap
     and (last_passive_at is null or now() - last_passive_at >= c_min_gap);
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('granted', false,
      'reason', case when r.passive_balls >= v_cap then 'teto_diario' else 'muito_cedo' end);
  end if;
  update public.wild_balls set pokeball = pokeball + 1, updated_at = now() where user_id = auth.uid() returning * into b;
  return jsonb_build_object('granted', true, 'tier', 'pokeball', 'balls', jsonb_build_object('pokeball', b.pokeball, 'greatball', b.greatball, 'ultraball', b.ultraball, 'masterball', b.masterball));
end;
$$;
revoke all on function public.wild_grant_passive_ball() from public, anon;
grant execute on function public.wild_grant_passive_ball() to authenticated;

-- ── 2) Aparição: raridade primeiro + bola de reserva (base: pacote E2) ────────
create or replace function public.wild_spawn()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_daily_max constant int      := 450;
  c_min_gap   constant interval := interval '20 seconds';
  c_ttl       constant interval := interval '60 seconds';
  v_day    public.wild_daily;
  v_ev     public.wild_events;
  v_slug   text;
  v_dex    smallint;
  v_id     uuid;
  v_event  bigint;
  v_rows   int;
  v_balls  public.wild_balls;
  v_gift   jsonb;
  v_rarity text;
  v_roll   double precision;
  v_spare  jsonb;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  v_day := public.wild_daily_touch(auth.uid());
  if v_day.spawns >= c_daily_max then return jsonb_build_object('ok', false, 'reason', 'teto_diario'); end if;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < c_min_gap then
    return jsonb_build_object('ok', false, 'reason', 'muito_cedo');
  end if;

  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;
  if v_ev.id is not null and random() < v_ev.boost_pct / 100.0 then
    if v_ev.kind = 'species' then
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.slug = v_ev.slug;
    else
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.rarity = v_ev.rarity order by random() limit 1;
    end if;
    if v_slug is not null then v_event := v_ev.id; end if;
  end if;

  -- 23/12/2026 (R1): primeiro a raridade, pela meta do dia (240 comuns : 86 raras : 34 especiais : 24 ultra-raras),
  -- depois uma espécie dessa raridade com chance igual. Antes o peso era por espécie e a ultra-rara saía 10x menos.
  if v_slug is null then
    v_roll := random() * 384;
    v_rarity := case when v_roll < 240 then 'comum'
                     when v_roll < 326 then 'rara'
                     when v_roll < 360 then 'especial'
                     else 'ultra_rara' end;
    select s.slug, s.dex into v_slug, v_dex
      from public.wild_species s where s.rarity = v_rarity
     order by random() limit 1;
  end if;
  if v_slug is null then -- reserva: raridade sem espécie cadastrada (não deveria acontecer)
    select s.slug, s.dex into v_slug, v_dex from public.wild_species s order by random() limit 1;
  end if;

  delete from public.wild_spawns where created_at < now() - interval '1 day';
  insert into public.wild_spawns (user_id, slug, expires_at) values (auth.uid(), v_slug, now() + c_ttl) returning id into v_id;
  update public.wild_daily set spawns = spawns + 1, last_spawn_at = now(), updated_at = now() where user_id = auth.uid();

  -- 27/11/2026: kit do evento, 2 Great Balls na primeira aparição de cada evento, uma vez por conta
  if v_ev.id is not null then
    insert into public.wild_ball_grants (user_id, kind, ref, tier, qty)
    values (auth.uid(), 'event', v_ev.id::text, 'greatball', 2)
    on conflict (user_id, kind, ref) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.wild_init_balls();
      update public.wild_balls set greatball = greatball + 2, updated_at = now()
       where user_id = auth.uid() returning * into v_balls;
      v_gift := jsonb_build_object('tier', 'greatball', 'qty', 2, 'balls',
        jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball));
    end if;
  end if;

  -- 23/12/2026 (R2): sem nenhuma bola, a aparição traz 1 Poké Ball (dentro do teto diário de uso do site)
  perform public.wild_init_balls();
  select * into v_balls from public.wild_balls where user_id = auth.uid();
  if coalesce(v_balls.pokeball, 0) + coalesce(v_balls.greatball, 0) + coalesce(v_balls.ultraball, 0) + coalesce(v_balls.masterball, 0) = 0 then
    update public.wild_daily
       set passive_balls = passive_balls + 1, last_passive_at = now(), updated_at = now()
     where user_id = auth.uid() and passive_balls < public.wp_passive_ball_cap();
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      update public.wild_balls set pokeball = pokeball + 1, updated_at = now()
       where user_id = auth.uid() returning * into v_balls;
      v_spare := jsonb_build_object('tier', 'pokeball', 'qty', 1, 'balls',
        jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball));
    end if;
  end if;

  return jsonb_build_object('ok', true, 'spawn_id', v_id, 'slug', v_slug, 'dex', v_dex, 'event_id', v_event,
                            'event_gift', v_gift, 'spare_ball', v_spare);
end;
$$;
revoke all on function public.wild_spawn() from public, anon;
grant execute on function public.wild_spawn() to authenticated;


-- ══ ITENS 2, 3 e 4: BATALHA (base: pacote C, battle_random_opponent) ═════════════
-- 2) XP só na vitória e no máximo 10 vitórias pagas por dia (25 XP cada = 250 XP/dia). Derrota não dá XP.
--    Antes: 25 por vitória e 10 por derrota, até 60 batalhas → ~1.050 XP/dia só clicando.
-- 3) Quem foi sorteado como rival não ganha vitória nem derrota (nem em wild_loadout, nem no ranking).
--    wild_battle_log ganha attacker_id; o ranking conta só o lado de quem atacou. Batalhas antigas (sem
--    attacker_id) continuam contando dos dois lados, porque não dá para saber quem atacou.
-- 4) Veterano de Arena: wins passa a contar só vitórias atacando, a checagem é ">= 10" e quem já tem
--    10 vitórias registradas recebe a conquista agora.
alter table public.wild_battle_log add column if not exists attacker_id uuid;
create index if not exists wild_battle_log_attacker_time_idx on public.wild_battle_log (attacker_id, created_at desc);

create or replace function public.battle_random_opponent()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_daily_max  constant int := 60;
  c_paid_wins  constant int := 10;      -- 23/12/2026: vitórias com XP por dia
  c_win_xp     constant int := 25;
  c_pool       constant int := 5;       -- sorteia entre os 5 de poder mais próximo
  v_me       wild_loadout%rowtype;
  v_opp      wild_loadout%rowtype;
  v_day      wild_daily%rowtype;
  v_power    numeric;
  v_format   text;
  v_duels    jsonb := '[]'::jsonb;
  v_duel     jsonb;
  v_wins_a   int := 0;
  v_wins_b   int := 0;
  v_overall  text;
  v_a_mon    jsonb;
  v_b_mon    jsonb;
  v_me_wins  int;
  v_paid     int := 0;
  v_xp       int := 0;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo';
  i          int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;

  select * into v_me from wild_loadout where user_id = auth.uid();
  if not found or v_me.principal_id is null or array_length(v_me.team_ids, 1) <> 3 then
    raise exception 'Defina seu Pokémon Principal e sua Equipe de 3 na mochila antes de batalhar.';
  end if;

  v_day := wild_daily_touch(auth.uid());
  if v_day.battles >= c_daily_max then
    raise exception 'Você já fez % batalhas hoje — volte amanhã.', c_daily_max;
  end if;

  v_power := wp_loadout_power(v_me.principal_id, v_me.team_ids);

  select * into v_opp from wild_loadout
  where user_id = (
    select c.user_id from (
      select l.user_id, abs(wp_loadout_power(l.principal_id, l.team_ids) - v_power) as dist
      from wild_loadout l
      where l.user_id <> auth.uid() and l.principal_id is not null and array_length(l.team_ids, 1) = 3
      order by dist, random()
      limit c_pool
    ) c
    order by random()
    limit 1
  );

  if not found then
    raise exception 'Ninguém mais está pronto pra batalhar ainda — tente de novo daqui a pouco.';
  end if;

  update wild_daily set battles = battles + 1, updated_at = now() where user_id = auth.uid();

  v_format := case when random() < 0.5 then '1x1' else '3x3' end;

  if v_format = '1x1' then
    select jsonb_build_object('dex', dex, 'slug', pokemon_slug, 'hp', hp, 'atk', atk, 'def', def, 'spd', spd, 'crit', crit)
    into v_a_mon from wild_backpack where id = v_me.principal_id;
    select jsonb_build_object('dex', dex, 'slug', pokemon_slug, 'hp', hp, 'atk', atk, 'def', def, 'spd', spd, 'crit', crit)
    into v_b_mon from wild_backpack where id = v_opp.principal_id;

    if v_a_mon is null or v_b_mon is null then
      raise exception 'Seu Pokémon Principal não existe mais na mochila — escolha de novo.';
    end if;

    v_duel := wp_battle_duel(v_a_mon, v_b_mon);
    v_duels := jsonb_build_array(jsonb_build_object('a', v_a_mon, 'b', v_b_mon, 'result', v_duel));
    v_overall := v_duel->>'winner';
  else
    for i in 1..3 loop
      select jsonb_build_object('dex', dex, 'slug', pokemon_slug, 'hp', hp, 'atk', atk, 'def', def, 'spd', spd, 'crit', crit)
      into v_a_mon from wild_backpack where id = v_me.team_ids[i];
      select jsonb_build_object('dex', dex, 'slug', pokemon_slug, 'hp', hp, 'atk', atk, 'def', def, 'spd', spd, 'crit', crit)
      into v_b_mon from wild_backpack where id = v_opp.team_ids[i];

      if v_a_mon is null or v_b_mon is null then
        raise exception 'Algum Pokémon da sua Equipe não existe mais na mochila — revise sua equipe.';
      end if;

      v_duel := wp_battle_duel(v_a_mon, v_b_mon);
      if v_duel->>'winner' = 'a' then v_wins_a := v_wins_a + 1; else v_wins_b := v_wins_b + 1; end if;
      v_duels := v_duels || jsonb_build_object('a', v_a_mon, 'b', v_b_mon, 'result', v_duel);
    end loop;
    v_overall := case when v_wins_a > v_wins_b then 'a' else 'b' end;
  end if;

  -- vitórias atacando que já deram XP hoje (antes desta batalha)
  select count(*) into v_paid from wild_battle_log
   where attacker_id = auth.uid() and winner_id = auth.uid() and created_at >= v_day_start;

  if v_overall = 'a' then
    update wild_loadout set wins = wins + 1, updated_at = now() where user_id = auth.uid() returning wins into v_me_wins;
    insert into wild_battle_log (winner_id, loser_id, format, attacker_id) values (auth.uid(), v_opp.user_id, v_format, auth.uid());
    if v_paid < c_paid_wins then
      v_xp := c_win_xp;
      perform xp_award(auth.uid(), 'wild_battle', gen_random_uuid()::text, c_win_xp);
    end if;
    perform xp_unlock_achievement(auth.uid(), 'wild_battle_first_win');
    if v_me_wins >= 10 then perform xp_unlock_achievement(auth.uid(), 'wild_battle_win_10'); end if;
    v_paid := v_paid + 1;
  else
    update wild_loadout set losses = losses + 1, updated_at = now() where user_id = auth.uid();
    insert into wild_battle_log (winner_id, loser_id, format, attacker_id) values (v_opp.user_id, auth.uid(), v_format, auth.uid());
  end if;

  return jsonb_build_object(
    'format',  v_format,
    'overall', v_overall,
    'duels',   v_duels,
    'xp',      v_xp,
    'paid_wins_left', greatest(0, c_paid_wins - v_paid),
    'my_record', (select jsonb_build_object('wins', wins, 'losses', losses) from wild_loadout where user_id = auth.uid())
  );
end;
$$;
revoke all on function public.battle_random_opponent() from public, anon;
grant execute on function public.battle_random_opponent() to authenticated;

-- Ranking: conta só o lado de quem atacou (batalhas antigas, sem attacker_id, seguem contando os dois lados)
create or replace function public.wild_ranking_compute(p_period text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_since  timestamptz;
  v_min    int;
  v_result jsonb;
begin
  if p_period = 'day' then v_since := date_trunc('day', now()); v_min := 3;
  elsif p_period = 'week' then v_since := date_trunc('week', now()); v_min := 10;
  elsif p_period = 'month' then v_since := date_trunc('month', now()); v_min := 15;
  elsif p_period = 'all' then v_since := '-infinity'::timestamptz; v_min := 30;
  else raise exception 'Período inválido: %', p_period;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'display_name', t.display_name, 'wins', t.wins, 'losses', t.losses, 'win_rate', t.win_rate, 'min_battles', v_min)
           order by t.win_rate desc, t.wins desc, t.display_name asc), '[]'::jsonb)
  into v_result
  from (
    select coalesce(l.display_name, 'Treinador Anônimo') as display_name, g.wins, g.losses,
           round(g.wins * 100.0 / (g.wins + g.losses), 1) as win_rate
    from (
      select x.uid, sum(x.w)::bigint as wins, sum(x.l)::bigint as losses
      from (
        select winner_id as uid, 1 as w, 0 as l from wild_battle_log
         where created_at >= v_since and (attacker_id is null or attacker_id = winner_id)
        union all
        select loser_id, 0, 1 from wild_battle_log
         where created_at >= v_since and (attacker_id is null or attacker_id = loser_id)
      ) x
      group by x.uid
    ) g
    join wild_loadout l on l.user_id = g.uid
    where g.wins + g.losses >= v_min
    order by win_rate desc, g.wins desc
    limit 20
  ) t;

  return v_result;
end;
$$;
delete from public.wild_ranking_cache;   -- recalcula na próxima leitura

-- Veterano de Arena para quem já tem 10 vitórias registradas
select public.xp_unlock_achievement(l.user_id, 'wild_battle_win_10')
  from public.wild_loadout l
 where l.wins >= 10
   and not exists (select 1 from public.user_achievements u where u.user_id = l.user_id and u.achievement_code = 'wild_battle_win_10');
update public.achievements set description = 'Vença 10 batalhas atacando outros treinadores.' where code = 'wild_battle_win_10';

-- ══ PEDIDO 23/12: STATS COM BÔNUS EM % PELA RARIDADE ═══════════════════════════════
-- Escolha do Eduardo (23/12): somar ao bônus de hoje. Continua o sorteio 1–100 com os pontos da raridade
-- (+0, +5, +10, +18) e, por cima, uma % pela raridade: comum +0%, rara +5%, especial +10%, ultra-rara +20%.
-- Teto 100. Médias: 50 / 58 / 65 / 78 (antes 50 / 55 / 60 / 68).
-- Vale só para capturas novas; quem já está na mochila fica como está.
-- Para mudar a escala, troque os números aqui e em WP_RARITY_STAT_PCT (wild_pokemon.js).
create or replace function public.wp_rarity_stat_mult(p_rarity text)
returns numeric
language sql immutable
as $$
  select case p_rarity when 'rara' then 1.05 when 'especial' then 1.10 when 'ultra_rara' then 1.20 else 1.00 end;
$$;
drop function if exists public.wp_roll_stat_pct(numeric);
create or replace function public.wp_roll_stat_pct(p_bonus int, p_mult numeric)
returns smallint
language sql volatile
as $$
  select greatest(1, least(100, round((((random() + random()) / 2) * 100 + p_bonus) * p_mult)))::smallint;
$$;
revoke all on function public.wp_rarity_stat_mult(text) from public, anon, authenticated;
revoke all on function public.wp_roll_stat_pct(int, numeric) from public, anon, authenticated;

-- ══ ITENS 5 e 6: CAPTURA (base: catch_wild_pokemon do pacote E2) ══════════════════
-- 5) Espécime Perfeito: média dos 5 stats >= 80 (soma >= 400) OU os 5 stats >= 75. Antes: os 5 >= 85,
--    cerca de 1 em 2.500 ultras. Agora, por captura: comum ~1 em 4.000, rara ~1 em 400, especial ~1 em 80,
--    ultra ~1 em 12. A coluna é recalculada para quem já está na mochila, e quem passa a ter um recebe a conquista.
-- 6) Mochila com limite real de 20 (ver catch_wild_pokemon abaixo). Quem já passou de 20 não perde nada.
--    Também: Guardião das Lendas com ">= 6" (antes "= 6").
alter table public.wild_backpack drop column if exists exceptional;
alter table public.wild_backpack add column exceptional boolean generated always as (
  (hp + atk + def + spd + crit) >= 400 or (hp >= 75 and atk >= 75 and def >= 75 and spd >= 75 and crit >= 75)
) stored;
update public.achievements
   set description = 'Capture um Pokémon com média dos 5 stats de 80 ou mais, ou com os 5 stats em 75 ou mais.'
 where code = 'wild_exceptional_catch';
select public.xp_unlock_achievement(x.user_id, 'wild_exceptional_catch')
  from (select distinct b.user_id from public.wild_backpack b where b.exceptional
          and not exists (select 1 from public.user_achievements u where u.user_id = b.user_id and u.achievement_code = 'wild_exceptional_catch')) x;

create or replace function public.catch_wild_pokemon(p_pokemon_slug text, p_dex smallint, p_rarity text, p_tier text, p_release_id uuid default null, p_spawn_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_min_gap      constant interval := interval '2 seconds';
  c_daily_max    constant int      := 500;
  v_balls          wild_balls%rowtype;
  v_sp             wild_species%rowtype;
  v_spawn          wild_spawns%rowtype;
  v_day            wild_daily%rowtype;
  v_chance         numeric;
  v_success        boolean;
  v_rec            wild_catches%rowtype;
  v_prog           user_progress%rowtype;
  v_distinct_count int;
  v_ultra_count    int;
  v_backpack_cap   constant int := 20;
  v_backpack_count int;
  v_bp             wild_backpack%rowtype;
  v_backpack_full  boolean := false;
  v_bonus          int;
  v_backpack_skipped boolean := false;
  v_mult           numeric;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  if p_tier not in ('pokeball','greatball','ultraball','masterball') then raise exception 'Bola inválida.'; end if;
  if p_spawn_id is null then raise exception 'Atualize a página (Ctrl+F5) pra continuar jogando.'; end if;

  -- o Pokémon vem do spawn (sorteado pelo servidor): slug/dex/raridade do navegador são ignorados
  select * into v_spawn from wild_spawns where id = p_spawn_id and user_id = auth.uid() for update;
  if not found or v_spawn.used_at is not null or v_spawn.expires_at < now() then
    raise exception 'Esse Pokémon já foi embora.';
  end if;
  select * into v_sp from wild_species where slug = v_spawn.slug;

  v_day := wild_daily_touch(auth.uid());
  if v_day.catch_attempts >= c_daily_max then raise exception 'Limite diário de tentativas de captura atingido — volte amanhã.'; end if;
  if v_day.last_catch_at is not null and now() - v_day.last_catch_at < c_min_gap then raise exception 'Calma! Espere um instante antes de tentar de novo.'; end if;
  update wild_daily set catch_attempts = catch_attempts + 1, last_catch_at = now(), updated_at = now() where user_id = auth.uid();

  if p_release_id is not null then
    delete from wild_backpack where id = p_release_id and user_id = auth.uid();
  end if;

  select * into v_balls from wild_balls where user_id = auth.uid() for update;
  if not found then raise exception 'Você ainda não tem pokébolas.'; end if;

  if (p_tier='pokeball'   and v_balls.pokeball   < 1)
  or (p_tier='greatball'  and v_balls.greatball  < 1)
  or (p_tier='ultraball'  and v_balls.ultraball  < 1)
  or (p_tier='masterball' and v_balls.masterball < 1) then
    raise exception 'Você não tem mais dessa pokébola.';
  end if;

  update wild_spawns set used_at = now() where id = v_spawn.id;   -- um arremesso por aparição (acertando ou não)
  update wild_balls set
    pokeball   = pokeball   - case when p_tier='pokeball'   then 1 else 0 end,
    greatball  = greatball  - case when p_tier='greatball'  then 1 else 0 end,
    ultraball  = ultraball  - case when p_tier='ultraball'  then 1 else 0 end,
    masterball = masterball - case when p_tier='masterball' then 1 else 0 end,
    updated_at = now()
  where user_id = auth.uid()
  returning * into v_balls;

  v_chance  := wp_catch_rate(p_tier, v_sp.rarity);
  v_success := random() < v_chance;

  if v_success then
    insert into wild_catches (user_id, pokemon_slug, dex, rarity, count, first_caught_at, last_caught_at)
    values (auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity, 1, now(), now())
    on conflict (user_id, pokemon_slug) do update
      set count = wild_catches.count + 1, last_caught_at = now()
    returning * into v_rec;

    perform xp_award(auth.uid(), 'wild_catch', gen_random_uuid()::text, wp_xp_for_rarity(v_sp.rarity));

    if p_tier = 'masterball' then
      perform xp_unlock_achievement(auth.uid(), 'wild_masterball_catch');
    end if;

    select count(*) into v_distinct_count from wild_catches where user_id = auth.uid();
    -- 27/11/2026: ">=" e não "=" (capturas trazidas do visitante pulam a contagem exata, e marcos novos precisam
    -- alcançar quem já passou deles). xp_unlock_achievement não faz nada se a conquista já foi liberada.
    if v_distinct_count >= 1   then perform xp_unlock_achievement(auth.uid(), 'wild_first_catch'); end if;
    if v_distinct_count >= 10  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_10');    end if;
    if v_distinct_count >= 25  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_25');    end if;
    if v_distinct_count >= 50  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_50');    end if;
    if v_distinct_count >= 75  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_75');    end if;
    if v_distinct_count >= 100 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_100');   end if;
    if v_distinct_count >= 125 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_125');   end if;
    if v_distinct_count >= 151 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_150');   end if;

    if v_sp.rarity = 'rara' and not exists (
      select 1 from wild_catches where user_id=auth.uid() and rarity='rara' and pokemon_slug<>v_sp.slug
    ) then
      perform xp_unlock_achievement(auth.uid(), 'wild_first_rara');
    elsif v_sp.rarity = 'especial' and not exists (
      select 1 from wild_catches where user_id=auth.uid() and rarity='especial' and pokemon_slug<>v_sp.slug
    ) then
      perform xp_unlock_achievement(auth.uid(), 'wild_first_especial');
    elsif v_sp.rarity = 'ultra_rara' then
      if not exists (
        select 1 from wild_catches where user_id=auth.uid() and rarity='ultra_rara' and pokemon_slug<>v_sp.slug
      ) then
        perform xp_unlock_achievement(auth.uid(), 'wild_first_ultra');
      end if;
      select count(*) into v_ultra_count from wild_catches where user_id=auth.uid() and rarity='ultra_rara';
      if v_ultra_count >= 6 then perform xp_unlock_achievement(auth.uid(), 'wild_all_ultra'); end if;
    end if;

    -- 23/12/2026 (item 6): limite real de 20. Com a mochila cheia, a captura conta na Pokédex e dá XP,
    -- mas o indivíduo não é guardado (antes era gravado sempre e a mochila crescia sem fim).
    select count(*) into v_backpack_count from wild_backpack where user_id = auth.uid();
    if v_backpack_count < v_backpack_cap then
      -- 23/12/2026 (bônus por raridade): pontos da raridade (como antes) e, por cima, a % da raridade
      v_mult  := wp_rarity_stat_mult(v_sp.rarity);
      v_bonus := wp_rarity_stat_bonus(v_sp.rarity);
      insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit)
      values (
        auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        wp_roll_stat_pct(v_bonus, v_mult), wp_roll_stat_pct(v_bonus, v_mult), wp_roll_stat_pct(v_bonus, v_mult),
        wp_roll_stat_pct(v_bonus, v_mult), wp_roll_stat_pct(v_bonus, v_mult)
      )
      returning * into v_bp;
      v_backpack_count := v_backpack_count + 1;

      if v_bp.exceptional then
        perform xp_unlock_achievement(auth.uid(), 'wild_exceptional_catch');
      end if;
    else
      v_backpack_skipped := true;
    end if;
    v_backpack_full := v_backpack_count >= v_backpack_cap;
  end if;

  select * into v_prog from user_progress where user_id = auth.uid();
  -- saldo atualizado (uma conquista dessa captura pode ter concedido bolas pelo gatilho de recompensas)
  select * into v_balls from wild_balls where user_id = auth.uid();

  return jsonb_build_object(
    'success',        v_success,
    'slug',           v_sp.slug,
    'balls',          jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball),
    'count',          v_rec.count,
    'total_xp',       coalesce(v_prog.total_xp, 0),
    'level',          coalesce(v_prog.level, 1),
    'backpack_full',  v_backpack_full,
    'backpack_cap',   v_backpack_cap,
    'backpack_count', coalesce(v_backpack_count, 0),
    'backpack_skipped', v_backpack_skipped,
    'backpack_entry', case when v_bp.id is not null then jsonb_build_object(
                         'id', v_bp.id, 'hp', v_bp.hp, 'atk', v_bp.atk, 'def', v_bp.def,
                         'spd', v_bp.spd, 'crit', v_bp.crit, 'exceptional', v_bp.exceptional
                       ) else null end
  );
end;
$$;
revoke all on function public.catch_wild_pokemon(text, smallint, text, text, uuid, uuid) from public, anon;
grant execute on function public.catch_wild_pokemon(text, smallint, text, text, uuid, uuid) to authenticated;

commit;

-- ── Conferência (rodar depois, opcional): distribuição de 100 mil sorteios ─
-- with r as (select random() * 384 as x from generate_series(1, 100000))
-- select case when x < 240 then 'comum' when x < 326 then 'rara' when x < 360 then 'especial' else 'ultra_rara' end as raridade,
--        round(100.0 * count(*) / 100000, 2) as pct
--   from r group by 1 order by 2 desc;
