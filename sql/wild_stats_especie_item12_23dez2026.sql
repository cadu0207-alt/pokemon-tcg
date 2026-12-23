-- ═══════════════════════════════════════════════════════════════════════════════
-- Minigame Pokémon Escondidos — item 12: stats pela espécie (23/12/2026)
-- ═══════════════════════════════════════════════════════════════════════════════
-- Antes: os 5 stats eram sorteados iguais para qualquer espécie (só a raridade mudava). Um Caterpie
-- podia sair tão forte quanto um Dragonair.
-- Agora: stat = (base da espécie × qualidade sorteada + pontos da raridade) × % da raridade, limitado a 1–100.
--   • Base da espécie: stats oficiais (PokeAPI) convertidos para os 5 do jogo:
--       HP = HP · Ataque = maior entre Ataque e Ataque Especial · Defesa = média das duas defesas
--       Agilidade = Velocidade · Crítico = média de Velocidade e do maior ataque
--     e normalizados dentro de cada raridade (média 50), para a média de cada raridade continuar a de hoje
--     (comum ~50, rara ~58, especial ~65, ultra ~80). Quem é mais forte que a média da sua raridade nasce
--     mais forte, e cada espécie tem o seu perfil (Pikachu rápido, Snorlax com muito HP).
--   • Qualidade sorteada: 0,6 a 1,4 (média 1,0), mesma soma de dois sorteios de antes.
--   • Bônus da raridade: o mesmo de hoje (+0/+5/+10/+18 pontos e +0/5/10/20%).
-- Os que já estão nas mochilas são recalculados guardando a "sorte" de cada stat: o sorteio original é
-- recuperado do valor atual e aplicado à base da espécie. Os valores antigos ficam guardados em
-- wild_backpack_stats_antes_item12 para dar para voltar atrás.
-- Espécime Perfeito (coluna gerada) se recalcula sozinho; quem já ganhou a conquista continua com ela.
begin;

-- ── 1) Base oficial das 151 espécies ──────────────────────────────────────────
alter table public.wild_species
  add column if not exists base_hp smallint, add column if not exists base_atk smallint,
  add column if not exists base_def smallint, add column if not exists base_spa smallint,
  add column if not exists base_spdef smallint, add column if not exists base_spe smallint,
  add column if not exists s_hp numeric(6,2), add column if not exists s_atk numeric(6,2),
  add column if not exists s_def numeric(6,2), add column if not exists s_spd numeric(6,2),
  add column if not exists s_crit numeric(6,2);

update public.wild_species ws set
  base_hp = v.hp, base_atk = v.atk, base_def = v.def, base_spa = v.spa, base_spdef = v.spdef, base_spe = v.spe
from (values
  (1,45,49,49,65,65,45),
  (2,60,62,63,80,80,60),
  (3,80,82,83,100,100,80),
  (4,39,52,43,60,50,65),
  (5,58,64,58,80,65,80),
  (6,78,84,78,109,85,100),
  (7,44,48,65,50,64,43),
  (8,59,63,80,65,80,58),
  (9,79,83,100,85,105,78),
  (10,45,30,35,20,20,45),
  (11,50,20,55,25,25,30),
  (12,60,45,50,90,80,70),
  (13,40,35,30,20,20,50),
  (14,45,25,50,25,25,35),
  (15,65,90,40,45,80,75),
  (16,40,45,40,35,35,56),
  (17,63,60,55,50,50,71),
  (18,83,80,75,70,70,101),
  (19,30,56,35,25,35,72),
  (20,55,81,60,50,70,97),
  (21,40,60,30,31,31,70),
  (22,65,90,65,61,61,100),
  (23,35,60,44,40,54,55),
  (24,60,95,69,65,79,80),
  (25,35,55,40,50,50,90),
  (26,60,90,55,90,80,110),
  (27,50,75,85,20,30,40),
  (28,75,100,110,45,55,65),
  (29,55,47,52,40,40,41),
  (30,70,62,67,55,55,56),
  (31,90,92,87,75,85,76),
  (32,46,57,40,40,40,50),
  (33,61,72,57,55,55,65),
  (34,81,102,77,85,75,85),
  (35,70,45,48,60,65,35),
  (36,95,70,73,95,90,60),
  (37,38,41,40,50,65,65),
  (38,73,76,75,81,100,100),
  (39,115,45,20,45,25,20),
  (40,140,70,45,85,50,45),
  (41,40,45,35,30,40,55),
  (42,75,80,70,65,75,90),
  (43,45,50,55,75,65,30),
  (44,60,65,70,85,75,40),
  (45,75,80,85,110,90,50),
  (46,35,70,55,45,55,25),
  (47,60,95,80,60,80,30),
  (48,60,55,50,40,55,45),
  (49,70,65,60,90,75,90),
  (50,10,55,25,35,45,95),
  (51,35,100,50,50,70,120),
  (52,40,45,35,40,40,90),
  (53,65,70,60,65,65,115),
  (54,50,52,48,65,50,55),
  (55,80,82,78,95,80,85),
  (56,40,80,35,35,45,70),
  (57,65,105,60,60,70,95),
  (58,55,70,45,70,50,60),
  (59,90,110,80,100,80,95),
  (60,40,50,40,40,40,90),
  (61,65,65,65,50,50,90),
  (62,90,95,95,70,90,70),
  (63,25,20,15,105,55,90),
  (64,40,35,30,120,70,105),
  (65,55,50,45,135,95,120),
  (66,70,80,50,35,35,35),
  (67,80,100,70,50,60,45),
  (68,90,130,80,65,85,55),
  (69,50,75,35,70,30,40),
  (70,65,90,50,85,45,55),
  (71,80,105,65,100,70,70),
  (72,40,40,35,50,100,70),
  (73,80,70,65,80,120,100),
  (74,40,80,100,30,30,20),
  (75,55,95,115,45,45,35),
  (76,80,120,130,55,65,45),
  (77,50,85,55,65,65,90),
  (78,65,100,70,80,80,105),
  (79,90,65,65,40,40,15),
  (80,95,75,110,100,80,30),
  (81,25,35,70,95,55,45),
  (82,50,60,95,120,70,70),
  (83,52,90,55,58,62,60),
  (84,35,85,45,35,35,75),
  (85,60,110,70,60,60,110),
  (86,65,45,55,45,70,45),
  (87,90,70,80,70,95,70),
  (88,80,80,50,40,50,25),
  (89,105,105,75,65,100,50),
  (90,30,65,100,45,25,40),
  (91,50,95,180,85,45,70),
  (92,30,35,30,100,35,80),
  (93,45,50,45,115,55,95),
  (94,60,65,60,130,75,110),
  (95,35,45,160,30,45,70),
  (96,60,48,45,43,90,42),
  (97,85,73,70,73,115,67),
  (98,30,105,90,25,25,50),
  (99,55,130,115,50,50,75),
  (100,40,30,50,55,55,100),
  (101,60,50,70,80,80,150),
  (102,60,40,80,60,45,40),
  (103,95,95,85,125,75,55),
  (104,50,50,95,40,50,35),
  (105,60,80,110,50,80,45),
  (106,50,120,53,35,110,87),
  (107,50,105,79,35,110,76),
  (108,90,55,75,60,75,30),
  (109,40,65,95,60,45,35),
  (110,65,90,120,85,70,60),
  (111,80,85,95,30,30,25),
  (112,105,130,120,45,45,40),
  (113,250,5,5,35,105,50),
  (114,65,55,115,100,40,60),
  (115,105,95,80,40,80,90),
  (116,30,40,70,70,25,60),
  (117,55,65,95,95,45,85),
  (118,45,67,60,35,50,63),
  (119,80,92,65,65,80,68),
  (120,30,45,55,70,55,85),
  (121,60,75,85,100,85,115),
  (122,40,45,65,100,120,90),
  (123,70,110,80,55,80,105),
  (124,65,50,35,115,95,95),
  (125,65,83,57,95,85,105),
  (126,65,95,57,100,85,93),
  (127,65,125,100,55,70,85),
  (128,75,100,95,40,70,110),
  (129,20,10,55,15,20,80),
  (130,95,125,79,60,100,81),
  (131,130,85,80,85,95,60),
  (132,48,48,48,48,48,48),
  (133,55,55,50,45,65,55),
  (134,130,65,60,110,95,65),
  (135,65,65,60,110,95,130),
  (136,65,130,60,95,110,65),
  (137,65,60,70,85,75,40),
  (138,35,40,100,90,55,35),
  (139,70,60,125,115,70,55),
  (140,30,80,90,55,45,55),
  (141,60,115,105,65,70,80),
  (142,80,105,65,60,75,130),
  (143,160,110,65,65,110,30),
  (144,90,85,100,95,125,85),
  (145,90,90,85,125,90,100),
  (146,90,100,90,125,85,90),
  (147,41,64,45,50,50,50),
  (148,61,84,65,70,70,70),
  (149,91,134,95,100,100,80),
  (150,106,110,90,154,90,130),
  (151,100,100,100,100,100,100)
) as v(dex, hp, atk, def, spa, spdef, spe)
where ws.dex = v.dex;

-- ── 2) Base de cada um dos 5 stats do jogo, com média 50 dentro de cada raridade ──
with d as (
  select slug, rarity,
         base_hp::numeric                                  as d_hp,
         greatest(base_atk, base_spa)::numeric             as d_atk,
         (base_def + base_spdef) / 2.0                     as d_def,
         base_spe::numeric                                 as d_spd,
         (base_spe + greatest(base_atk, base_spa)) / 2.0   as d_crit
  from public.wild_species
), n as (
  select slug,
         50 * d_hp   / avg(d_hp)   over (partition by rarity) as s_hp,
         50 * d_atk  / avg(d_atk)  over (partition by rarity) as s_atk,
         50 * d_def  / avg(d_def)  over (partition by rarity) as s_def,
         50 * d_spd  / avg(d_spd)  over (partition by rarity) as s_spd,
         50 * d_crit / avg(d_crit) over (partition by rarity) as s_crit
  from d
)
update public.wild_species ws
   set s_hp = round(n.s_hp, 2), s_atk = round(n.s_atk, 2), s_def = round(n.s_def, 2),
       s_spd = round(n.s_spd, 2), s_crit = round(n.s_crit, 2)
  from n where ws.slug = n.slug;

do $chk$ begin
  if exists (select 1 from public.wild_species where s_hp is null or s_crit is null) then
    raise exception 'Faltou a base de alguma espécie.';
  end if;
end $chk$;

-- ── 3) Fórmula do stat (p_roll de 0 a 1: a "sorte" do sorteio) ────────────────
create or replace function public.wp_species_stat(p_score numeric, p_roll numeric, p_bonus int, p_mult numeric)
returns smallint
language sql immutable
as $$
  select greatest(1, least(100, round((p_score * (0.6 + 0.8 * greatest(0, least(1, p_roll))) + p_bonus) * p_mult)))::smallint;
$$;
revoke all on function public.wp_species_stat(numeric, numeric, int, numeric) from public, anon, authenticated;

-- ── 4) Captura passa a usar a espécie ─────────────────────────────────────────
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
        -- 23/12/2026 (item 12): base da espécie × qualidade sorteada, depois o bônus da raridade
        wp_species_stat(v_sp.s_hp,  ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,((random() + random()) / 2)::numeric, v_bonus, v_mult)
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

-- ── 5) Recalcular quem já está nas mochilas (guardando a sorte de cada stat) ───
-- Até 23/12 15:11 UTC o stat era sorteio + pontos; depois, (sorteio + pontos) × %.
create table if not exists public.wild_backpack_stats_antes_item12 (
  id uuid primary key, hp smallint, atk smallint, def smallint, spd smallint, crit smallint,
  saved_at timestamptz not null default now()
);
alter table public.wild_backpack_stats_antes_item12 enable row level security;
revoke all on table public.wild_backpack_stats_antes_item12 from anon, authenticated;
insert into public.wild_backpack_stats_antes_item12 (id, hp, atk, def, spd, crit)
select id, hp, atk, def, spd, crit from public.wild_backpack
on conflict (id) do nothing;

with r as (
  select b.id, s.s_hp, s.s_atk, s.s_def, s.s_spd, s.s_crit,
         wp_rarity_stat_bonus(b.rarity) as bon,
         case when b.caught_at >= timestamptz '2026-12-23 15:11:00+00' then wp_rarity_stat_mult(b.rarity) else 1 end as m_old,
         wp_rarity_stat_mult(b.rarity) as m_new,
         a.hp, a.atk, a.def, a.spd, a.crit
  from public.wild_backpack b
  join public.wild_backpack_stats_antes_item12 a on a.id = b.id
  join public.wild_species s on s.slug = b.pokemon_slug
)
update public.wild_backpack b set
  hp   = wp_species_stat(r.s_hp,   (r.hp   / r.m_old - r.bon) / 100.0, r.bon, r.m_new),
  atk  = wp_species_stat(r.s_atk,  (r.atk  / r.m_old - r.bon) / 100.0, r.bon, r.m_new),
  def  = wp_species_stat(r.s_def,  (r.def  / r.m_old - r.bon) / 100.0, r.bon, r.m_new),
  spd  = wp_species_stat(r.s_spd,  (r.spd  / r.m_old - r.bon) / 100.0, r.bon, r.m_new),
  crit = wp_species_stat(r.s_crit, (r.crit / r.m_old - r.bon) / 100.0, r.bon, r.m_new)
from r where r.id = b.id;

-- Quem passou a ter um Espécime Perfeito ganha a conquista (quem já tinha não perde).
select public.xp_unlock_achievement(x.user_id, 'wild_exceptional_catch')
  from (select distinct b.user_id from public.wild_backpack b
         where b.exceptional
          and not exists (select 1 from public.user_achievements u where u.user_id = b.user_id and u.achievement_code = 'wild_exceptional_catch')) x;

commit;
