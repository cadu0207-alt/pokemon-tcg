-- =====================================================================================================
-- Pokémon Escondidos: SHINY (23/12/2026, pedido do Eduardo)
-- Pacote "equilibrado": 1 em 250 aparições vem shiny, escolhido entre os shinies JÁ LIBERADOS
-- (wild_shiny_species). Começa só com o Charizard; os outros entram aos poucos, com um insert por espécie.
-- Shiny = só visual (arte shiny + brilho de foil) + 1 doce garantido na captura. Atributos iguais ao normal.
-- Rodar inteiro (idempotente). Ordem: este SQL antes do site.
-- Liberar outro shiny depois:  insert into public.wild_shiny_species (slug) values ('gyarados');
--   (ou com data marcada:      insert into public.wild_shiny_species (slug, released_at) values ('gengar', '2027-01-05 12:00-03');)
-- =====================================================================================================

-- 1) Catálogo de shinies liberados ---------------------------------------------------------------------
create table if not exists public.wild_shiny_species (
  slug        text primary key references public.wild_species(slug),
  released_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
alter table public.wild_shiny_species enable row level security;
drop policy if exists wild_shiny_species_read on public.wild_shiny_species;
create policy wild_shiny_species_read on public.wild_shiny_species for select using (true);
revoke all on public.wild_shiny_species from anon, authenticated;
grant select on public.wild_shiny_species to anon, authenticated;
insert into public.wild_shiny_species (slug) values ('charizard') on conflict (slug) do nothing;

create or replace function public.wp_shiny_odds() returns integer
language sql immutable set search_path to 'public' as $$ select 250 $$;

-- 2) Colunas -----------------------------------------------------------------------------------------
alter table public.wild_spawns           add column if not exists shiny boolean not null default false;
alter table public.wild_backpack         add column if not exists shiny boolean not null default false;
alter table public.wild_backpack_pending add column if not exists shiny boolean not null default false;
alter table public.wild_catches          add column if not exists shiny_count integer not null default 0;
alter table public.wild_catches          add column if not exists shiny_first_at timestamptz;

-- 3) Aparição: sorteio do shiny -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wild_spawn()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_daily_max constant int      := 200;  -- avaliação 23/12/2026: era 450
  c_min_gap   constant interval := interval '90 seconds';  -- avaliação 23/12/2026: era 20 s (o site espera 112–337 s)
  c_new_gap   constant interval := interval '20 seconds';  -- quem ainda não capturou nenhum: 1º Pokémon em 30–55 s
  c_event_gap constant interval := interval '30 seconds';  -- durante evento (o site espera 45–135 s)
  c_event_extra constant int    := 100;                     -- aparições a mais no dia, só enquanto há evento
  v_gap    interval;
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
  v_shiny  boolean := false;
  v_sh_slug text;
  v_sh_dex  smallint;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  v_day := public.wild_daily_touch(auth.uid());
  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;
  if v_day.spawns >= (c_daily_max + (case when v_ev.id is not null then c_event_extra else 0 end)) then
    return jsonb_build_object('ok', false, 'reason', 'teto_diario');
  end if;
  v_gap := case when v_ev.id is not null then c_event_gap
                when not exists (select 1 from public.wild_catches c where c.user_id = auth.uid()) then c_new_gap
                else c_min_gap end;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < v_gap then
    return jsonb_build_object('ok', false, 'reason', 'muito_cedo',
      'retry_in', greatest(1, ceil(extract(epoch from (v_gap - (now() - v_day.last_spawn_at)))))::int);
  end if;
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

  -- 23/12/2026 (shiny): 1 em wp_shiny_odds() aparições vem shiny, entre os shinies já liberados. A chance não
  -- depende de quantos estão liberados; se nenhum estiver, a aparição segue normal.
  if random() < 1.0 / public.wp_shiny_odds() then
    select s.slug, s.dex into v_sh_slug, v_sh_dex
      from public.wild_shiny_species x join public.wild_species s on s.slug = x.slug
     where x.released_at <= now()
     order by random() limit 1;
    if v_sh_slug is not null then
      v_slug := v_sh_slug; v_dex := v_sh_dex; v_shiny := true;
      if v_ev.kind is distinct from 'species' or v_ev.slug is distinct from v_slug then v_event := null; end if;
    end if;
  end if;

  delete from public.wild_spawns where created_at < now() - interval '1 day';
  insert into public.wild_spawns (user_id, slug, expires_at, shiny) values (auth.uid(), v_slug, now() + c_ttl, v_shiny) returning id into v_id;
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
                            'event_gift', v_gift, 'spare_ball', v_spare, 'shiny', v_shiny);
end;
$function$;

-- 4) Captura: shiny na mochila/vaga, contagem na Pokédex e 1 doce garantido -------------------------------
CREATE OR REPLACE FUNCTION public.catch_wild_pokemon(p_pokemon_slug text, p_dex smallint, p_rarity text, p_tier text, p_release_id uuid DEFAULT NULL::uuid, p_spawn_id uuid DEFAULT NULL::uuid, p_skill smallint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_candy          int := 0;
  v_rel_rarity     text;
  v_rolls          numeric[];  -- 23/12 (item 5 da avaliação): as 5 rolagens de sorte
  v_pending        wild_backpack_pending%rowtype;
  v_drop           int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  if p_tier not in ('pokeball','greatball','ultraball','masterball') then raise exception 'Bola inválida.'; end if;
  if p_spawn_id is null then raise exception 'Atualize a página (Ctrl+F5) pra continuar jogando.'; end if;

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
    v_rel_rarity := wp_backpack_remove(auth.uid(), p_release_id); -- 23/12: sai também do time if v_rel_rarity is not null then v_candy := v_candy + wp_candy_roll(auth.uid(), v_rel_rarity); end if;
  end if;

  select * into v_balls from wild_balls where user_id = auth.uid() for update;
  if not found then raise exception 'Você ainda não tem pokébolas.'; end if;

  if (p_tier='pokeball'   and v_balls.pokeball   < 1)
  or (p_tier='greatball'  and v_balls.greatball  < 1)
  or (p_tier='ultraball'  and v_balls.ultraball  < 1)
  or (p_tier='masterball' and v_balls.masterball < 1) then
    raise exception 'Você não tem mais dessa pokébola.';
  end if;

  update wild_spawns set used_at = now(), skill = case when p_skill in (1, 2) then p_skill else 0 end where id = v_spawn.id;
  update wild_balls set
    pokeball   = pokeball   - case when p_tier='pokeball'   then 1 else 0 end,
    greatball  = greatball  - case when p_tier='greatball'  then 1 else 0 end,
    ultraball  = ultraball  - case when p_tier='ultraball'  then 1 else 0 end,
    masterball = masterball - case when p_tier='masterball' then 1 else 0 end,
    updated_at = now()
  where user_id = auth.uid()
  returning * into v_balls;

  v_chance  := wp_skill_chance(p_tier, v_sp.rarity, p_skill); -- item 15: anel (Bom x1,12, Ótimo x1,25, teto 99%, Master Ball fora)
  v_success := random() < v_chance;

  if v_success then
    -- 23/12/2026 (shiny): a contagem de shiny vai na mesma escrita (os gatilhos de missão olham só o count)
    insert into wild_catches (user_id, pokemon_slug, dex, rarity, count, first_caught_at, last_caught_at, shiny_count, shiny_first_at)
    values (auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity, 1, now(), now(),
            case when v_spawn.shiny then 1 else 0 end, case when v_spawn.shiny then now() end)
    on conflict (user_id, pokemon_slug) do update
      set count = wild_catches.count + 1, last_caught_at = now(),
          shiny_count = wild_catches.shiny_count + excluded.shiny_count,
          shiny_first_at = coalesce(wild_catches.shiny_first_at, excluded.shiny_first_at)
    returning * into v_rec;

    -- 23/12/2026 (shiny): 1 doce garantido
    if v_spawn.shiny then
      insert into wild_candies (user_id, candies, earned) values (auth.uid(), 1, 1)
      on conflict (user_id) do update set candies = wild_candies.candies + 1, earned = wild_candies.earned + 1, updated_at = now();
      v_candy := v_candy + 1;
    end if;

    perform xp_award(auth.uid(), 'wild_catch', gen_random_uuid()::text, wp_xp_for_rarity(v_sp.rarity));

    if p_tier = 'masterball' then
      perform xp_unlock_achievement(auth.uid(), 'wild_masterball_catch');
    end if;

    select count(*) into v_distinct_count from wild_catches where user_id = auth.uid();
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

    v_rolls := array[round(((random() + random()) / 2)::numeric, 4), round(((random() + random()) / 2)::numeric, 4),
                      round(((random() + random()) / 2)::numeric, 4), round(((random() + random()) / 2)::numeric, 4),
                      round(((random() + random()) / 2)::numeric, 4)];
    select count(*) into v_backpack_count from wild_backpack where user_id = auth.uid();
    if v_backpack_count < v_backpack_cap then
      v_mult  := wp_rarity_stat_mult(v_sp.rarity);
      v_bonus := wp_rarity_stat_bonus(v_sp.rarity);
      insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, luck, luck_rolls, luck_estimated, shiny)
      values (
        auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        -- 23/12/2026 (item 12): base da espécie × qualidade sorteada, depois o bônus da raridade
        wp_species_stat(v_sp.s_hp,  v_rolls[1], v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, v_rolls[2], v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, v_rolls[3], v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, v_rolls[4], v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,v_rolls[5], v_bonus, v_mult),
        round((v_rolls[1] + v_rolls[2] + v_rolls[3] + v_rolls[4] + v_rolls[5]) / 5, 4), v_rolls, false, v_spawn.shiny
      )
      returning * into v_bp;
      v_backpack_count := v_backpack_count + 1;

      if v_bp.exceptional then
        perform xp_unlock_achievement(auth.uid(), 'wild_exceptional_catch');
      end if;
    else
      -- 23/12/2026 (avaliação 9.1 item 1): sem lugar, o indivíduo espera numa vaga pendente (10 min) e o jogador
      -- escolhe quem sai (wild_backpack_pending_resolve). Uma vaga anterior ainda aberta é encerrada como "abrir mão".
      -- O doce sai só na decisão: liberar outro = regra de liberar; abrir mão ou vencer = regra da mochila cheia.
      v_drop := wp_pending_drop(auth.uid(), false);
      if v_drop is not null then v_candy := v_candy + v_drop; end if;
      v_mult  := wp_rarity_stat_mult(v_sp.rarity);
      v_bonus := wp_rarity_stat_bonus(v_sp.rarity);
      insert into wild_backpack_pending (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, luck, luck_rolls, spawn_id, created_at, expires_at, shiny)
      values (auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        wp_species_stat(v_sp.s_hp,  v_rolls[1], v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, v_rolls[2], v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, v_rolls[3], v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, v_rolls[4], v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,v_rolls[5], v_bonus, v_mult),
        round((v_rolls[1] + v_rolls[2] + v_rolls[3] + v_rolls[4] + v_rolls[5]) / 5, 4), v_rolls, v_spawn.id,
        now(), now() + make_interval(mins => wp_pending_minutes()), v_spawn.shiny)
      returning * into v_pending;
    end if;
    v_backpack_full := v_backpack_count >= v_backpack_cap;
  end if;

  select * into v_prog from user_progress where user_id = auth.uid();
  select * into v_balls from wild_balls where user_id = auth.uid();

  return jsonb_build_object(
    'success',        v_success,
    'slug',           v_sp.slug,
    'shiny',          v_spawn.shiny,
    'shiny_count',    coalesce(v_rec.shiny_count, 0),
    'balls',          jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball),
    'count',          v_rec.count,
    'total_xp',       coalesce(v_prog.total_xp, 0),
    'level',          coalesce(v_prog.level, 1),
    'backpack_full',  v_backpack_full,
    'backpack_cap',   v_backpack_cap,
    'backpack_count', coalesce(v_backpack_count, 0),
    'backpack_skipped', v_backpack_skipped, 'backpack_pending', wp_pending_json(v_pending), 'candy_gained', v_candy, 'candies', wild_candy_balance(),
    'backpack_entry', case when v_bp.id is not null then jsonb_build_object(
                         'id', v_bp.id, 'hp', v_bp.hp, 'atk', v_bp.atk, 'def', v_bp.def,
                         'spd', v_bp.spd, 'crit', v_bp.crit, 'exceptional', v_bp.exceptional, 'shiny', v_bp.shiny
                       ) else null end
  );
end;
$function$;

-- 5) Vaga da mochila cheia leva o shiny junto -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wp_pending_json(p wild_backpack_pending)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select case when p.user_id is null then null else jsonb_build_object(
    'pokemon_slug', p.pokemon_slug, 'dex', p.dex, 'rarity', p.rarity,
    'hp', p.hp, 'atk', p.atk, 'def', p.def, 'spd', p.spd, 'crit', p.crit,
    'exceptional', p.exceptional, 'shiny', coalesce(p.shiny, false), 'created_at', p.created_at, 'expires_at', p.expires_at,
    'seconds_left', greatest(0, floor(extract(epoch from p.expires_at - now())))::int) end
$function$;

CREATE OR REPLACE FUNCTION public.wild_backpack_pending_resolve(p_action text, p_release_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_cap     constant int := 20;
  v_p       wild_backpack_pending%rowtype;
  v_out     wild_backpack%rowtype;
  v_bp      wild_backpack%rowtype;
  v_rel     text;
  v_candy   int := 0;
  v_count   int;
  v_lo      wild_loadout%rowtype;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  if p_action not in ('swap', 'discard', 'keep') then raise exception 'Ação inválida.'; end if;

  select * into v_p from wild_backpack_pending where user_id = auth.uid() for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'none', 'message', 'Não há Pokémon esperando vaga.');
  end if;

  if v_p.expires_at < now() then
    v_candy := coalesce(wp_pending_drop(auth.uid(), false), 0);
    return jsonb_build_object('ok', false, 'reason', 'expired',
      'message', 'O tempo para escolher acabou: ' || coalesce((select name from wild_species where slug = v_p.pokemon_slug), v_p.pokemon_slug) || ' voltou pra natureza.',
      'candy_gained', v_candy, 'candies', wild_candy_balance());
  end if;

  if p_action = 'discard' then
    v_candy := coalesce(wp_pending_drop(auth.uid(), false), 0);
    return jsonb_build_object('ok', true, 'action', 'discard', 'candy_gained', v_candy, 'candies', wild_candy_balance());
  end if;

  if p_action = 'swap' then
    if p_release_id is null then raise exception 'Escolha quem vai sair da mochila.'; end if;
    select * into v_out from wild_backpack where id = p_release_id and user_id = auth.uid() for update;
    if not found then raise exception 'Esse Pokémon não está na sua mochila.'; end if;
    v_rel := wp_backpack_remove(auth.uid(), v_out.id);
    v_candy := wp_candy_roll(auth.uid(), v_rel);
  else
    select count(*) into v_count from wild_backpack where user_id = auth.uid();
    if v_count >= c_cap then raise exception 'Sua mochila está cheia: escolha quem sai.'; end if;
  end if;

  delete from wild_backpack_pending where user_id = auth.uid();
  insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, caught_at, luck, luck_rolls, luck_estimated, shiny)
  values (auth.uid(), v_p.pokemon_slug, v_p.dex, v_p.rarity, v_p.hp, v_p.atk, v_p.def, v_p.spd, v_p.crit,
          v_p.created_at, v_p.luck, v_p.luck_rolls, false, coalesce(v_p.shiny, false))
  returning * into v_bp;
  if v_bp.exceptional then perform xp_unlock_achievement(auth.uid(), 'wild_exceptional_catch'); end if;

  select count(*) into v_count from wild_backpack where user_id = auth.uid();
  select * into v_lo from wild_loadout where user_id = auth.uid();
  return jsonb_build_object('ok', true, 'action', p_action,
    'released_id', v_out.id, 'released_slug', v_out.pokemon_slug,
    'candy_gained', v_candy, 'candies', wild_candy_balance(),
    'backpack_count', v_count, 'backpack_cap', c_cap,
    'loadout', jsonb_build_object('principal_id', v_lo.principal_id, 'team_ids', coalesce(to_jsonb(v_lo.team_ids), '[]'::jsonb)),
    'entry', jsonb_build_object('id', v_bp.id, 'pokemon_slug', v_bp.pokemon_slug, 'dex', v_bp.dex, 'rarity', v_bp.rarity,
      'hp', v_bp.hp, 'atk', v_bp.atk, 'def', v_bp.def, 'spd', v_bp.spd, 'crit', v_bp.crit,
      't_hp', 0, 't_atk', 0, 't_def', 0, 't_spd', 0, 't_crit', 0,
      'exceptional', v_bp.exceptional, 'shiny', v_bp.shiny, 'nickname', null, 'caught_at', v_bp.caught_at));
end $function$;

-- 6) Batalha: o rival vê o shiny (só visual) ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wp_tb_fighter(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'id', b.id, 'dex', b.dex, 'slug', b.pokemon_slug, 'name', coalesce(nullif(b.nickname, ''), s.name), 'species', s.name,
    'rarity', b.rarity, 'types', coalesce(s.types, 'n'), 'shiny', coalesce(b.shiny, false),
    'slots', jsonb_build_array(left(coalesce(s.types, 'n'), 1),
                               coalesce(nullif(substr(coalesce(s.types, 'n'), 2, 1), ''), left(coalesce(s.types, 'n'), 1)),
                               left(coalesce(s.types, 'n'), 1)),
    'hpstat', b.hp, 'atk', b.atk, 'def', b.def, 'spd', b.spd, 'crit', b.crit,
    'max', round((r->>'hp_base')::numeric + b.hp * (r->>'hp_mult')::numeric),
    'hp', round((r->>'hp_base')::numeric + b.hp * (r->>'hp_mult')::numeric),
    'energy', (r->>'start_energy')::int, 'g', false)
  from public.wild_backpack b left join public.wild_species s on s.slug = b.pokemon_slug
       cross join (select public.wp_tb_rules() r) x
  where b.id = p_id;
$function$;

notify pgrst, 'reload schema';
