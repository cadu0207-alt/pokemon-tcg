-- 23/12/2026 — Equilíbrio da captura (Pokémon Escondidos): raridade e pokébolas
-- Base: wild_spawn do pacote E2 (wild_e2_cadastro_bolas_27nov2026.sql) e wild_grant_passive_ball da
-- 2ª revisão de segurança (seguranca_revisao2_18dez2026: checagem + gravação num UPDATE condicional).
--
-- 1) RARIDADE (R1). O sorteio usava a meta diária da raridade (240/86/34/24) como peso de CADA espécie.
--    Como há 70 comuns e só 6 ultra-raras, a ultra-rara saía em 0,65% das aparições em vez dos 6,25% planejados.
--    Agora sorteia primeiro a raridade (240:86:34:24 = 62,5% / 22,4% / 8,9% / 6,25%) e depois uma espécie
--    dessa raridade, com chance igual. O mesmo conserto está em wpPickMon (wild_pokemon.js), para o visitante.
--
-- 2) POKÉBOLAS (R2). Teto de Poké Balls por uso do site: 5 → 10 por dia (wp_passive_ball_cap()).
--    A chance por aparição sobe de 6% para 40% no navegador (wild_pokemon.js); o servidor segue limitando
--    o teto e o intervalo mínimo de 60 s.
--    Rede de segurança: quando o Pokémon aparece e a pessoa não tem NENHUMA bola, a aparição já traz
--    1 Poké Ball (conta no mesmo teto de 10/dia). Assim ninguém vê o Pokémon sem ter com o que jogar
--    enquanto o teto do dia não acabou.
--
-- Rodar uma vez no SQL Editor do Supabase (projeto pokemon-tcg-dashboard). Pode rodar de novo sem problema.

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

-- ── 3) Conferência (rodar depois, opcional): distribuição de 100 mil sorteios ─
-- with r as (select random() * 384 as x from generate_series(1, 100000))
-- select case when x < 240 then 'comum' when x < 326 then 'rara' when x < 360 then 'especial' else 'ultra_rara' end as raridade,
--        round(100.0 * count(*) / 100000, 2) as pct
--   from r group by 1 order by 2 desc;
