-- =====================================================================
-- Minigame item 18 (23/12/2026): MODO SOLO no servidor (Kanto: 8 cidades de ginásio + Liga)
--   * Progresso salvo na conta (wild_solo_progress). O navegador só escolhe; o servidor monta os lutadores, decide
--     cada rodada e paga o prêmio. Nada é gravado direto nas tabelas pelo site (RLS: cada um só LÊ o que é seu).
--   * Etapas e rivais na tabela wild_solo_stages (mesma lista de scripts/wild_solo_etapas.js). Pewter: 10 combates +
--     ginásio (igual ao protótipo); Cerulean a Viridian: 6 combates + ginásio; Liga: 4 da Elite + campeão.
--     Abre em ordem: a cidade seguinte abre com a insígnia da anterior; a Liga com as 8 insígnias.
--   * Combate: o mesmo motor da batalha entre treinadores (wp_tb_damage, wp_type_mult, energia, defesa, troca,
--     cura de 20% ao derrubar, limite de 60 rodadas), com a "esperteza" do rival de cada etapa (wp_solo_rival_choose).
--   * Time: até 3 da mochila e/ou o inicial (todos os atributos = 60 + 2 por insígnia). Os golpes de cada espaço
--     (fraco/médio/forte) podem usar qualquer tipo do próprio Pokémon; o servidor confere.
--   * Prêmio só na PRIMEIRA vitória de cada ginásio e do campeão, com registro próprio em wild_solo_rewards:
--     não paga duas vezes nem se o progresso for apagado. Valores na coluna reward (escolha do dono).
--   * Limite de 100 combates solo por dia (Brasília). Não conta nas missões nem no rank de batalha.
--   * Progresso antigo do aparelho: solo_import_local importa UMA vez o inicial e os combates da trilha de Pewter
--     (no máximo 10); o ginásio tem de ser vencido no servidor (e paga o prêmio aí). Nunca dá bola.
-- Pode rodar de novo: cria só o que falta, atualiza as funções e a lista de etapas; não apaga dados de ninguém.
-- Não altera nenhuma função existente.
-- =====================================================================

-- ── PARTE 1: tabelas ──────────────────────────────────────────────────
create table if not exists public.wild_solo_stages (
  city   smallint not null check (city between 1 and 9),          -- 1 a 8 = cidades de ginásio; 9 = Liga
  stage  smallint not null check (stage >= 1),
  kind   text not null check (kind in ('trail', 'gym', 'elite', 'champion')),
  name   text not null,
  foes   jsonb not null,                                           -- [{dex, level}] ou {ace: true, level} (rival do inicial)
  smart  numeric(4,2) not null default 0,
  reward jsonb not null default '{}'::jsonb,                       -- prêmio da 1ª vitória: {pokeball, greatball, ultraball}
  primary key (city, stage)
);
alter table public.wild_solo_stages enable row level security;
drop policy if exists wild_solo_stages_read on public.wild_solo_stages;
create policy wild_solo_stages_read on public.wild_solo_stages for select using (true);
revoke all on public.wild_solo_stages from anon, authenticated;
grant select on public.wild_solo_stages to anon, authenticated;

create table if not exists public.wild_solo_progress (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  starter       smallint check (starter in (1, 4, 7)),
  done          smallint[] not null default '{0,0,0,0,0,0,0,0,0}', -- done[c] = etapas vencidas na cidade c (em ordem)
  last_team     jsonb,                                              -- último time levado (para lembrar em outro aparelho)
  wins          int not null default 0,
  losses        int not null default 0,
  day           date,
  battles_today int not null default 0,
  imported_at   timestamptz,                                        -- quando o progresso do aparelho foi visto (1 vez)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.wild_solo_progress enable row level security;
drop policy if exists wild_solo_progress_own on public.wild_solo_progress;
create policy wild_solo_progress_own on public.wild_solo_progress for select using (user_id = auth.uid());
revoke all on public.wild_solo_progress from anon, authenticated;
grant select on public.wild_solo_progress to authenticated;

create table if not exists public.wild_solo_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  city       smallint not null,
  stage      smallint not null,
  status     text not null default 'fight' check (status in ('fight', 'done')),
  state      jsonb not null,
  winner     text,
  result     jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);
create index if not exists wild_solo_sessions_user_idx on public.wild_solo_sessions (user_id, created_at desc);
alter table public.wild_solo_sessions enable row level security;
drop policy if exists wild_solo_sessions_own on public.wild_solo_sessions;
create policy wild_solo_sessions_own on public.wild_solo_sessions for select using (user_id = auth.uid());
revoke all on public.wild_solo_sessions from anon, authenticated;
grant select on public.wild_solo_sessions to authenticated;

-- Registro dos prêmios pagos (1 linha por etapa e tipo de bola; a chave impede pagar duas vezes)
create table if not exists public.wild_solo_rewards (
  user_id    uuid not null references auth.users(id) on delete cascade,
  city       smallint not null,
  stage      smallint not null,
  tier       text not null check (tier in ('pokeball', 'greatball', 'ultraball')),
  qty        int not null check (qty between 1 and 20),
  granted_at timestamptz not null default now(),
  primary key (user_id, city, stage, tier)
);
alter table public.wild_solo_rewards enable row level security;
drop policy if exists wild_solo_rewards_own on public.wild_solo_rewards;
create policy wild_solo_rewards_own on public.wild_solo_rewards for select using (user_id = auth.uid());
revoke all on public.wild_solo_rewards from anon, authenticated;
grant select on public.wild_solo_rewards to authenticated;

-- Etapas (rodar de novo atualiza rivais, esperteza e prêmios para os valores deste arquivo)
insert into public.wild_solo_stages (city, stage, kind, name, foes, smart, reward) values
  (1, 1, 'trail', 'Combate 1', '[{"dex":16,"level":38}]'::jsonb, 0, '{}'::jsonb),
  (1, 2, 'trail', 'Combate 2', '[{"dex":19,"level":42}]'::jsonb, 0.05, '{}'::jsonb),
  (1, 3, 'trail', 'Combate 3', '[{"dex":10,"level":45}]'::jsonb, 0.1, '{}'::jsonb),
  (1, 4, 'trail', 'Combate 4', '[{"dex":21,"level":46}]'::jsonb, 0.15, '{}'::jsonb),
  (1, 5, 'trail', 'Combate 5', '[{"dex":13,"level":46},{"dex":41,"level":46}]'::jsonb, 0.2, '{}'::jsonb),
  (1, 6, 'trail', 'Combate 6', '[{"dex":32,"level":48},{"dex":29,"level":48}]'::jsonb, 0.25, '{}'::jsonb),
  (1, 7, 'trail', 'Combate 7', '[{"dex":27,"level":50},{"dex":56,"level":50}]'::jsonb, 0.3, '{}'::jsonb),
  (1, 8, 'trail', 'Combate 8', '[{"dex":74,"level":49},{"dex":17,"level":49},{"dex":46,"level":49}]'::jsonb, 0.35, '{}'::jsonb),
  (1, 9, 'trail', 'Combate 9', '[{"dex":35,"level":51},{"dex":74,"level":51},{"dex":41,"level":51}]'::jsonb, 0.4, '{}'::jsonb),
  (1, 10, 'trail', 'Combate 10', '[{"dex":27,"level":53},{"dex":50,"level":53},{"dex":74,"level":53}]'::jsonb, 0.45, '{}'::jsonb),
  (1, 11, 'gym', 'Ginásio de Pewter', '[{"dex":74,"level":54},{"dex":75,"level":56},{"dex":95,"level":59}]'::jsonb, 1, '{"pokeball":3,"greatball":1}'::jsonb),
  (2, 1, 'trail', 'Combate 1', '[{"dex":10,"level":55},{"dex":13,"level":55}]'::jsonb, 0.3, '{}'::jsonb),
  (2, 2, 'trail', 'Combate 2', '[{"dex":43,"level":56},{"dex":69,"level":56}]'::jsonb, 0.35, '{}'::jsonb),
  (2, 3, 'trail', 'Combate 3', '[{"dex":63,"level":57},{"dex":56,"level":57}]'::jsonb, 0.4, '{}'::jsonb),
  (2, 4, 'trail', 'Combate 4', '[{"dex":54,"level":58},{"dex":118,"level":58},{"dex":98,"level":58}]'::jsonb, 0.45, '{}'::jsonb),
  (2, 5, 'trail', 'Combate 5', '[{"dex":72,"level":59},{"dex":116,"level":59},{"dex":79,"level":59}]'::jsonb, 0.5, '{}'::jsonb),
  (2, 6, 'trail', 'Combate 6', '[{"dex":55,"level":60},{"dex":117,"level":60},{"dex":61,"level":60}]'::jsonb, 0.55, '{}'::jsonb),
  (2, 7, 'gym', 'Ginásio de Cerulean', '[{"dex":120,"level":60},{"dex":117,"level":62},{"dex":121,"level":64}]'::jsonb, 1, '{"pokeball":3,"greatball":1}'::jsonb),
  (3, 1, 'trail', 'Combate 1', '[{"dex":21,"level":60},{"dex":23,"level":60}]'::jsonb, 0.3, '{}'::jsonb),
  (3, 2, 'trail', 'Combate 2', '[{"dex":27,"level":61},{"dex":50,"level":61}]'::jsonb, 0.35, '{}'::jsonb),
  (3, 3, 'trail', 'Combate 3', '[{"dex":96,"level":62},{"dex":66,"level":62}]'::jsonb, 0.4, '{}'::jsonb),
  (3, 4, 'trail', 'Combate 4', '[{"dex":100,"level":63},{"dex":81,"level":63},{"dex":25,"level":63}]'::jsonb, 0.45, '{}'::jsonb),
  (3, 5, 'trail', 'Combate 5', '[{"dex":83,"level":64},{"dex":20,"level":64},{"dex":22,"level":64}]'::jsonb, 0.5, '{}'::jsonb),
  (3, 6, 'trail', 'Combate 6', '[{"dex":82,"level":65},{"dex":101,"level":65},{"dex":125,"level":65}]'::jsonb, 0.55, '{}'::jsonb),
  (3, 7, 'gym', 'Ginásio de Vermilion', '[{"dex":100,"level":64},{"dex":25,"level":66},{"dex":26,"level":68}]'::jsonb, 1, '{"pokeball":4,"greatball":1}'::jsonb),
  (4, 1, 'trail', 'Combate 1', '[{"dex":52,"level":63},{"dex":58,"level":63}]'::jsonb, 0.3, '{}'::jsonb),
  (4, 2, 'trail', 'Combate 2', '[{"dex":37,"level":64},{"dex":77,"level":64}]'::jsonb, 0.35, '{}'::jsonb),
  (4, 3, 'trail', 'Combate 3', '[{"dex":88,"level":65},{"dex":109,"level":65}]'::jsonb, 0.4, '{}'::jsonb),
  (4, 4, 'trail', 'Combate 4', '[{"dex":44,"level":66},{"dex":70,"level":66},{"dex":102,"level":66}]'::jsonb, 0.45, '{}'::jsonb),
  (4, 5, 'trail', 'Combate 5', '[{"dex":114,"level":67},{"dex":47,"level":67},{"dex":49,"level":67}]'::jsonb, 0.5, '{}'::jsonb),
  (4, 6, 'trail', 'Combate 6', '[{"dex":36,"level":68},{"dex":40,"level":68},{"dex":108,"level":68}]'::jsonb, 0.55, '{}'::jsonb),
  (4, 7, 'gym', 'Ginásio de Celadon', '[{"dex":71,"level":67},{"dex":114,"level":69},{"dex":45,"level":71}]'::jsonb, 1, '{"pokeball":4,"greatball":1}'::jsonb),
  (5, 1, 'trail', 'Combate 1', '[{"dex":48,"level":66},{"dex":46,"level":66}]'::jsonb, 0.3, '{}'::jsonb),
  (5, 2, 'trail', 'Combate 2', '[{"dex":33,"level":67},{"dex":30,"level":67}]'::jsonb, 0.35, '{}'::jsonb),
  (5, 3, 'trail', 'Combate 3', '[{"dex":84,"level":68},{"dex":111,"level":68}]'::jsonb, 0.4, '{}'::jsonb),
  (5, 4, 'trail', 'Combate 4', '[{"dex":102,"level":69},{"dex":115,"level":69},{"dex":128,"level":69}]'::jsonb, 0.45, '{}'::jsonb),
  (5, 5, 'trail', 'Combate 5', '[{"dex":24,"level":70},{"dex":42,"level":70},{"dex":89,"level":70}]'::jsonb, 0.5, '{}'::jsonb),
  (5, 6, 'trail', 'Combate 6', '[{"dex":123,"level":71},{"dex":127,"level":71},{"dex":49,"level":71}]'::jsonb, 0.55, '{}'::jsonb),
  (5, 7, 'gym', 'Ginásio de Fuchsia', '[{"dex":109,"level":70},{"dex":89,"level":72},{"dex":110,"level":74}]'::jsonb, 1, '{"greatball":2}'::jsonb),
  (6, 1, 'trail', 'Combate 1', '[{"dex":67,"level":69},{"dex":57,"level":69}]'::jsonb, 0.3, '{}'::jsonb),
  (6, 2, 'trail', 'Combate 2', '[{"dex":106,"level":70},{"dex":107,"level":70}]'::jsonb, 0.35, '{}'::jsonb),
  (6, 3, 'trail', 'Combate 3', '[{"dex":93,"level":71},{"dex":97,"level":71}]'::jsonb, 0.4, '{}'::jsonb),
  (6, 4, 'trail', 'Combate 4', '[{"dex":64,"level":72},{"dex":122,"level":72},{"dex":124,"level":72}]'::jsonb, 0.45, '{}'::jsonb),
  (6, 5, 'trail', 'Combate 5', '[{"dex":80,"level":73},{"dex":103,"level":73},{"dex":94,"level":73}]'::jsonb, 0.5, '{}'::jsonb),
  (6, 6, 'trail', 'Combate 6', '[{"dex":68,"level":74},{"dex":62,"level":74},{"dex":57,"level":74}]'::jsonb, 0.55, '{}'::jsonb),
  (6, 7, 'gym', 'Ginásio de Saffron', '[{"dex":64,"level":73},{"dex":122,"level":75},{"dex":65,"level":77}]'::jsonb, 1, '{"greatball":2}'::jsonb),
  (7, 1, 'trail', 'Combate 1', '[{"dex":86,"level":72},{"dex":90,"level":72}]'::jsonb, 0.3, '{}'::jsonb),
  (7, 2, 'trail', 'Combate 2', '[{"dex":73,"level":73},{"dex":99,"level":73}]'::jsonb, 0.35, '{}'::jsonb),
  (7, 3, 'trail', 'Combate 3', '[{"dex":126,"level":74},{"dex":78,"level":74}]'::jsonb, 0.4, '{}'::jsonb),
  (7, 4, 'trail', 'Combate 4', '[{"dex":38,"level":75},{"dex":5,"level":75},{"dex":136,"level":75}]'::jsonb, 0.45, '{}'::jsonb),
  (7, 5, 'trail', 'Combate 5', '[{"dex":137,"level":76},{"dex":138,"level":76},{"dex":140,"level":76}]'::jsonb, 0.5, '{}'::jsonb),
  (7, 6, 'trail', 'Combate 6', '[{"dex":139,"level":77},{"dex":141,"level":77},{"dex":142,"level":77}]'::jsonb, 0.55, '{}'::jsonb),
  (7, 7, 'gym', 'Ginásio de Cinnabar', '[{"dex":38,"level":76},{"dex":78,"level":78},{"dex":59,"level":80}]'::jsonb, 1, '{"greatball":2,"ultraball":1}'::jsonb),
  (8, 1, 'trail', 'Combate 1', '[{"dex":51,"level":75},{"dex":28,"level":75}]'::jsonb, 0.3, '{}'::jsonb),
  (8, 2, 'trail', 'Combate 2', '[{"dex":105,"level":76},{"dex":75,"level":76}]'::jsonb, 0.35, '{}'::jsonb),
  (8, 3, 'trail', 'Combate 3', '[{"dex":31,"level":77},{"dex":34,"level":77}]'::jsonb, 0.4, '{}'::jsonb),
  (8, 4, 'trail', 'Combate 4', '[{"dex":111,"level":78},{"dex":95,"level":78},{"dex":104,"level":78}]'::jsonb, 0.45, '{}'::jsonb),
  (8, 5, 'trail', 'Combate 5', '[{"dex":53,"level":79},{"dex":76,"level":79},{"dex":57,"level":79}]'::jsonb, 0.5, '{}'::jsonb),
  (8, 6, 'trail', 'Combate 6', '[{"dex":112,"level":80},{"dex":128,"level":80},{"dex":115,"level":80}]'::jsonb, 0.55, '{}'::jsonb),
  (8, 7, 'gym', 'Ginásio de Viridian', '[{"dex":51,"level":79},{"dex":34,"level":81},{"dex":112,"level":84}]'::jsonb, 1, '{"greatball":2,"ultraball":1}'::jsonb),
  (9, 1, 'elite', 'Elite 1: Gelo', '[{"dex":87,"level":82},{"dex":91,"level":83},{"dex":131,"level":85}]'::jsonb, 1.1, '{}'::jsonb),
  (9, 2, 'elite', 'Elite 2: Lutador', '[{"dex":95,"level":83},{"dex":107,"level":84},{"dex":68,"level":86}]'::jsonb, 1.1, '{}'::jsonb),
  (9, 3, 'elite', 'Elite 3: Fantasma', '[{"dex":42,"level":84},{"dex":24,"level":85},{"dex":94,"level":87}]'::jsonb, 1.1, '{}'::jsonb),
  (9, 4, 'elite', 'Elite 4: Dragão', '[{"dex":130,"level":86},{"dex":148,"level":87},{"dex":149,"level":90}]'::jsonb, 1.1, '{}'::jsonb),
  (9, 5, 'champion', 'Campeão de Kanto', '[{"dex":18,"level":84},{"dex":65,"level":85},{"dex":112,"level":86},{"ace":true,"level":88}]'::jsonb, 1.25, '{"greatball":2,"ultraball":1}'::jsonb)

on conflict (city, stage) do update
  set kind = excluded.kind, name = excluded.name, foes = excluded.foes, smart = excluded.smart, reward = excluded.reward;

-- ── PARTE 2: funções internas (só o próprio servidor chama) ───────────

-- Atributos do inicial: 60 em tudo, +2 por insígnia (escolha do dono)
create or replace function public.wp_solo_starter_stat(p_badges int)
returns int language sql immutable set search_path = public as $$
  select 60 + 2 * greatest(0, least(8, coalesce(p_badges, 0)));
$$;

create or replace function public.wp_solo_city_size(p_city int)
returns int language sql stable set search_path = public as $$
  select coalesce(max(stage), 0)::int from public.wild_solo_stages where city = p_city;
$$;

create or replace function public.wp_solo_badges(p_done smallint[])
returns int language sql stable set search_path = public as $$
  select count(*)::int from generate_series(1, 8) c
   where public.wp_solo_city_size(c) > 0 and coalesce(p_done[c], 0) >= public.wp_solo_city_size(c);
$$;

-- A etapa pode ser jogada? (vencida antes = pode repetir; a próxima da cidade = pode tentar)
create or replace function public.wp_solo_unlocked(p_done smallint[], p_city int, p_stage int)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.wild_solo_stages s where s.city = p_city and s.stage = p_stage)
     and p_stage <= coalesce(p_done[p_city], 0) + 1
     and case when p_city = 1 then true
              when p_city = 9 then public.wp_solo_badges(p_done) >= 8
              else coalesce(p_done[p_city - 1], 0) >= public.wp_solo_city_size(p_city - 1) end;
$$;

-- Rival do modo solo: atributos todos iguais ao nível
create or replace function public.wp_solo_foe(p_dex int, p_level int)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', null, 'dex', s.dex, 'slug', s.slug, 'name', s.name, 'species', s.name, 'rarity', s.rarity,
    'types', coalesce(s.types, 'n'),
    'slots', jsonb_build_array(left(coalesce(s.types, 'n'), 1),
                               coalesce(nullif(substr(coalesce(s.types, 'n'), 2, 1), ''), left(coalesce(s.types, 'n'), 1)),
                               left(coalesce(s.types, 'n'), 1)),
    'level', p_level, 'hpstat', p_level, 'atk', p_level, 'def', p_level, 'spd', p_level, 'crit', p_level,
    'max', round(100 + p_level * 0.8), 'hp', round(100 + p_level * 0.8), 'energy', 1)
  from public.wild_species s where s.dex = p_dex;
$$;

-- Mesmo raciocínio de wp_tb_rival_choose, com a esperteza da etapa (0 = ataca sem pensar; 1 = ginásio)
create or replace function public.wp_solo_rival_choose(p_me jsonb, p_you jsonb, p_smart numeric)
returns jsonb language plpgsql volatile set search_path = public as $$
declare
  v_s numeric := coalesce(p_smart, 0);
  v_e int := (p_me->>'energy')::int;
  v1 numeric; v0 numeric;
begin
  if (p_you->>'energy')::int >= 3 and random() < 0.1 + v_s * 0.25 then return jsonb_build_object('type', 'defend'); end if;
  if v_e >= 3 and random() < 0.75 then return jsonb_build_object('type', 'move', 'slot', 2); end if;
  v0 := 20 * public.wp_type_mult(p_me->'slots'->>0, p_you->>'types');
  v1 := 32 * public.wp_type_mult(p_me->'slots'->>1, p_you->>'types');
  if v_e >= 1 and random() < 0.3 + v_s * 0.2 and v1 > v0 then return jsonb_build_object('type', 'move', 'slot', 1); end if;
  return jsonb_build_object('type', 'move', 'slot', 0);
end; $$;

create or replace function public.wp_solo_view(p_s public.wild_solo_sessions)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('session_id', p_s.id, 'city', p_s.city, 'stage', p_s.stage, 'status', p_s.status,
    'winner', p_s.winner, 'p', p_s.state->'p', 'f', p_s.state->'f', 'rounds', p_s.state->'rounds',
    'team', p_s.state->'team', 'foes', p_s.state->'foes',
    'moves', (select jsonb_object_agg(c.atk, to_jsonb(c.moves)) from public.wild_type_chart c),
    'expires_at', p_s.expires_at, 'result', p_s.result);
$$;

-- Fecha a luta e, na vitória, avança o progresso e paga o prêmio da primeira vez
create or replace function public.wp_solo_finish(p_session uuid, p_winner text)
returns jsonb language plpgsql volatile set search_path = public as $$
declare
  v_s     public.wild_solo_sessions;
  v_pr    public.wild_solo_progress;
  v_st    public.wild_solo_stages;
  v_first boolean := false;
  v_badge boolean := false;
  v_champ boolean := false;
  v_got   jsonb := '{}'::jsonb;
  v_tier  text; v_qty int;
  v_b     public.wild_balls;
  v_res   jsonb;
begin
  update public.wild_solo_sessions set status = 'done', winner = p_winner, updated_at = now()
   where id = p_session and status <> 'done' returning * into v_s;
  if not found then return null; end if;
  select * into v_pr from public.wild_solo_progress where user_id = v_s.user_id for update;
  select * into v_st from public.wild_solo_stages where city = v_s.city and stage = v_s.stage;

  if p_winner = 'p' then
    v_first := v_s.stage = coalesce(v_pr.done[v_s.city], 0) + 1;
    if v_first then v_pr.done[v_s.city] := v_s.stage; end if;
    update public.wild_solo_progress set wins = wins + 1, done = v_pr.done, updated_at = now() where user_id = v_s.user_id;
    if v_first then
      v_badge := v_st.kind = 'gym';
      v_champ := v_st.kind = 'champion';
      -- prêmio: uma vez por etapa e por tipo de bola, para sempre (chave de wild_solo_rewards)
      for v_tier, v_qty in select key, (value #>> '{}')::int from jsonb_each(coalesce(v_st.reward, '{}'::jsonb))
                          where key in ('pokeball', 'greatball', 'ultraball') loop
        continue when coalesce(v_qty, 0) <= 0;
        insert into public.wild_solo_rewards (user_id, city, stage, tier, qty)
        values (v_s.user_id, v_s.city, v_s.stage, v_tier, least(v_qty, 20))
        on conflict do nothing;
        if found then v_got := v_got || jsonb_build_object(v_tier, least(v_qty, 20)); end if;
      end loop;
      if v_got <> '{}'::jsonb then
        insert into public.wild_balls (user_id) values (v_s.user_id) on conflict (user_id) do nothing;
        update public.wild_balls set pokeball = pokeball + coalesce((v_got->>'pokeball')::int, 0),
               greatball = greatball + coalesce((v_got->>'greatball')::int, 0),
               ultraball = ultraball + coalesce((v_got->>'ultraball')::int, 0), updated_at = now()
         where user_id = v_s.user_id;
      end if;
    end if;
  else
    update public.wild_solo_progress set losses = losses + 1, updated_at = now() where user_id = v_s.user_id;
  end if;

  select * into v_b from public.wild_balls where user_id = v_s.user_id;
  v_res := jsonb_build_object('winner', p_winner, 'first', v_first, 'reward', v_got,
    'badge', case when v_badge then v_s.city end, 'champion', v_champ,
    'badges', public.wp_solo_badges(v_pr.done), 'done', to_jsonb(v_pr.done),
    'balls', case when v_b.user_id is null then null else jsonb_build_object('pokeball', v_b.pokeball, 'greatball', v_b.greatball,
                  'ultraball', v_b.ultraball, 'masterball', v_b.masterball) end);
  update public.wild_solo_sessions set result = v_res where id = v_s.id;
  return v_res;
end; $$;

revoke all on function public.wp_solo_starter_stat(int)                from public, anon, authenticated;
revoke all on function public.wp_solo_city_size(int)                   from public, anon, authenticated;
revoke all on function public.wp_solo_badges(smallint[])               from public, anon, authenticated;
revoke all on function public.wp_solo_unlocked(smallint[], int, int)   from public, anon, authenticated;
revoke all on function public.wp_solo_foe(int, int)                    from public, anon, authenticated;
revoke all on function public.wp_solo_rival_choose(jsonb, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.wp_solo_view(public.wild_solo_sessions)  from public, anon, authenticated;
revoke all on function public.wp_solo_finish(uuid, text)               from public, anon, authenticated;

-- ── PARTE 3: funções que o site chama ─────────────────────────────────

-- Tudo o que a tela precisa: progresso, etapas (com rivais e prêmio) e a luta em andamento, se houver
create or replace function public.solo_state()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_daily_max constant int := 100;
  v_uid uuid := auth.uid();
  v_pr  public.wild_solo_progress;
  v_s   public.wild_solo_sessions;
  v_done smallint[];
  v_badges int;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  -- luta largada e vencida no tempo conta como derrota
  if exists (select 1 from public.wild_solo_sessions where user_id = v_uid and status = 'fight' and expires_at < now()) then
    perform 1 from public.wild_solo_progress where user_id = v_uid for update;
  end if;
  for v_s in select * from public.wild_solo_sessions where user_id = v_uid and status = 'fight' and expires_at < now() loop
    perform public.wp_solo_finish(v_s.id, 'f');
  end loop;
  select * into v_pr from public.wild_solo_progress where user_id = v_uid;
  v_done := coalesce(v_pr.done, '{0,0,0,0,0,0,0,0,0}');
  v_badges := public.wp_solo_badges(v_done);
  select * into v_s from public.wild_solo_sessions where user_id = v_uid and status = 'fight' order by created_at desc limit 1;
  return jsonb_build_object(
    'progress', case when v_pr.user_id is null then null else jsonb_build_object(
        'starter', v_pr.starter, 'done', to_jsonb(v_done), 'wins', v_pr.wins, 'losses', v_pr.losses,
        'last_team', v_pr.last_team, 'imported', v_pr.imported_at is not null,
        'battles_today', case when v_pr.day = v_today then v_pr.battles_today else 0 end) end,
    'badges', v_badges,
    'champion', coalesce(v_done[9], 0) >= public.wp_solo_city_size(9),
    'starter_stat', public.wp_solo_starter_stat(v_badges),
    'daily_max', c_daily_max,
    'stages', (select jsonb_agg(jsonb_build_object('city', s.city, 'stage', s.stage, 'kind', s.kind, 'name', s.name,
                 'smart', s.smart, 'reward', s.reward,
                 'foes', (select jsonb_agg(jsonb_build_object(
                            'dex', case when (f->>'ace')::boolean then case coalesce(v_pr.starter, 0) when 1 then 6 when 4 then 9 when 7 then 3 end
                                        else (f->>'dex')::int end,
                            'ace', coalesce((f->>'ace')::boolean, false), 'level', (f->>'level')::int) order by o)
                          from jsonb_array_elements(s.foes) with ordinality x(f, o)),
                 'won', s.stage <= coalesce(v_done[s.city], 0),
                 'open', public.wp_solo_unlocked(v_done, s.city, s.stage)) order by s.city, s.stage)
               from public.wild_solo_stages s),
    'session', case when v_s.id is null then null else public.wp_solo_view(v_s) end);
end; $$;

-- Escolha do inicial (uma vez)
create or replace function public.solo_choose_starter(p_dex int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  if p_dex is null or p_dex not in (1, 4, 7) then raise exception 'Inicial inválido.'; end if;
  insert into public.wild_solo_progress (user_id, starter) values (v_uid, p_dex)
  on conflict (user_id) do update set starter = excluded.starter, updated_at = now()
   where public.wild_solo_progress.starter is null;
  if not found then raise exception 'Você já escolheu seu inicial.'; end if;
  return public.solo_state();
end; $$;

-- Progresso antigo deste aparelho (protótipo, salvo no navegador): importa uma vez o inicial e a trilha de Pewter
-- (no máximo os 10 combates; nunca o ginásio nem prêmio). Se a conta já tem progresso no servidor, ele vale.
create or replace function public.solo_import_local(p_starter int, p_done int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_pr  public.wild_solo_progress;
  v_n   int;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_pr from public.wild_solo_progress where user_id = v_uid for update;
  if found and v_pr.imported_at is not null then return public.solo_state(); end if;
  if not found then
    insert into public.wild_solo_progress (user_id) values (v_uid) returning * into v_pr;
  end if;
  if v_pr.starter is null and (select coalesce(sum(x), 0) from unnest(v_pr.done) x) = 0 and p_starter in (1, 4, 7) then
    v_n := greatest(0, least(coalesce(p_done, 0), public.wp_solo_city_size(1) - 1));
    v_pr.done[1] := v_n;
    update public.wild_solo_progress set starter = p_starter, done = v_pr.done, imported_at = now(), updated_at = now()
     where user_id = v_uid;
  else
    update public.wild_solo_progress set imported_at = now(), updated_at = now() where user_id = v_uid;
  end if;
  return public.solo_state();
end; $$;

-- Começa uma luta. p_team: [{"id": "starter" | uuid da mochila, "slots": ["w","w","w"]}] (1 a 3, na ordem de entrada)
create or replace function public.solo_start(p_city int, p_stage int, p_team jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_daily_max constant int := 100;
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_pr    public.wild_solo_progress;
  v_st    public.wild_solo_stages;
  v_old   record;
  v_s     public.wild_solo_sessions;
  v_m     jsonb;
  v_f     jsonb;
  v_id    text;
  v_ids   text[] := '{}';
  v_team  jsonb := '[]'::jsonb;
  v_keep  jsonb := '[]'::jsonb;
  v_foes  jsonb := '[]'::jsonb;
  v_slots jsonb;
  v_stat  int;
  v_dex   int;
  v_types text;
  i       int;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_pr from public.wild_solo_progress where user_id = v_uid for update;
  if not found or v_pr.starter is null then raise exception 'Escolha seu inicial antes de lutar.'; end if;

  -- luta aberta antes: conta como derrota (não há prêmio a perder, mas evita várias abertas)
  for v_old in select id from public.wild_solo_sessions where user_id = v_uid and status = 'fight' loop
    perform public.wp_solo_finish(v_old.id, 'f');
  end loop;
  select * into v_pr from public.wild_solo_progress where user_id = v_uid;

  if v_pr.day is distinct from v_today then v_pr.day := v_today; v_pr.battles_today := 0; end if;
  if v_pr.battles_today >= c_daily_max then raise exception 'Você já fez % combates solo hoje — volte amanhã.', c_daily_max; end if;

  select * into v_st from public.wild_solo_stages where city = p_city and stage = p_stage;
  if not found then raise exception 'Etapa inválida.'; end if;
  if not public.wp_solo_unlocked(v_pr.done, p_city, p_stage) then raise exception 'Essa etapa ainda está fechada.'; end if;

  if p_team is null or jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) not between 1 and 3 then
    raise exception 'Leve de 1 a 3 Pokémon.';
  end if;
  v_stat := public.wp_solo_starter_stat(public.wp_solo_badges(v_pr.done));
  for v_m in select value from jsonb_array_elements(p_team) loop
    v_id := case when jsonb_typeof(v_m) = 'object' then v_m->>'id' else v_m #>> '{}' end;
    if v_id is null or v_id = any(v_ids) then raise exception 'Time inválido.'; end if;
    v_ids := v_ids || v_id;
    if v_id = 'starter' then
      v_f := public.wp_solo_foe(v_pr.starter, v_stat) || jsonb_build_object('id', 'starter', 'level', null);
    elsif v_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and exists (select 1 from public.wild_backpack b where b.id = v_id::uuid and b.user_id = v_uid) then
      v_f := public.wp_tb_fighter(v_id::uuid);
    else
      raise exception 'Esse Pokémon não está na sua mochila.';
    end if;
    if v_f is null then raise exception 'Esse Pokémon não está na sua mochila.'; end if;
    -- golpes: cada espaço pode usar qualquer tipo do próprio Pokémon
    v_types := v_f->>'types';
    v_slots := v_m->'slots';
    if jsonb_typeof(v_slots) = 'array' and jsonb_array_length(v_slots) = 3
       and (select bool_and(jsonb_typeof(x) = 'string' and length(x #>> '{}') = 1 and position((x #>> '{}') in v_types) > 0)
              from jsonb_array_elements(v_slots) x) then
      v_f := jsonb_set(v_f, '{slots}', v_slots);
    end if;
    v_team := v_team || jsonb_build_array(v_f);
    v_keep := v_keep || jsonb_build_array(jsonb_build_object('id', v_id, 'slots', v_f->'slots'));
  end loop;

  for i in 0 .. jsonb_array_length(v_st.foes) - 1 loop
    v_m := v_st.foes->i;
    v_dex := case when (v_m->>'ace')::boolean then case v_pr.starter when 1 then 6 when 4 then 9 else 3 end else (v_m->>'dex')::int end;
    v_f := public.wp_solo_foe(v_dex, (v_m->>'level')::int);
    if v_f is null then raise exception 'Etapa com rival inválido.'; end if;
    v_foes := v_foes || jsonb_build_array(v_f);
  end loop;

  update public.wild_solo_progress set day = v_pr.day, battles_today = v_pr.battles_today + 1, last_team = v_keep, updated_at = now()
   where user_id = v_uid;
  -- faxina: lutas terminadas há mais de 3 dias não servem para nada
  delete from public.wild_solo_sessions where user_id = v_uid and status = 'done' and created_at < now() - interval '3 days';

  insert into public.wild_solo_sessions (user_id, city, stage, status, state)
  values (v_uid, p_city, p_stage, 'fight',
          jsonb_build_object('p', 0, 'f', 0, 'rounds', 0, 'smart', v_st.smart, 'team', v_team, 'foes', v_foes))
  returning * into v_s;
  return public.wp_solo_view(v_s) || jsonb_build_object('name', v_st.name, 'kind', v_st.kind);
end; $$;

-- Uma rodada: mesma conta de battle_turn (golpe, defesa ou troca), rival com a esperteza da etapa
create or replace function public.solo_turn(p_session uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_cost   int[] := array[0, 1, 3];
  c_max_e  constant int := 5;
  c_rounds constant int := 60;
  v_s      public.wild_solo_sessions;
  st       jsonb;
  pi_      int; fi int;
  you      jsonb; foe jsonb;
  pick_p   jsonb; pick_f jsonb;
  guard_p  boolean := false; guard_f boolean := false;
  ev       jsonb := '[]'::jsonb;
  ord      text[];
  side     text;
  hit      jsonb;
  dmg      int;
  lead     numeric;
  v_winner text;
  v_fin    jsonb;
  k        int;
  heal     int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  perform 1 from public.wild_solo_progress where user_id = auth.uid() for update;  -- mesma ordem de travas que solo_start (progresso, depois luta)
  select * into v_s from public.wild_solo_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or v_s.status <> 'fight' then raise exception 'Essa luta não está em andamento.'; end if;
  if v_s.expires_at < now() then
    v_fin := public.wp_solo_finish(v_s.id, 'f');
    return public.wp_solo_view((select s from public.wild_solo_sessions s where s.id = p_session))
           || jsonb_build_object('events', jsonb_build_array(jsonb_build_object('kind', 'timeout')), 'result', v_fin);
  end if;

  st := v_s.state; pi_ := (st->>'p')::int; fi := (st->>'f')::int;
  you := st->'team'->pi_; foe := st->'foes'->fi;
  pick_p := p_action;

  if jsonb_typeof(pick_p) is distinct from 'object' then raise exception 'Jogada inválida.'; end if;
  if pick_p->>'type' = 'move' then
    if coalesce(pick_p->>'slot', '') !~ '^[0-2]$' then raise exception 'Golpe inválido.'; end if;
    k := (pick_p->>'slot')::int;
    if (you->>'energy')::int < c_cost[k + 1] then raise exception 'Energia insuficiente para esse golpe.'; end if;
  elsif pick_p->>'type' = 'switch' then
    if coalesce(pick_p->>'index', '') !~ '^[0-9]$' then raise exception 'Troca inválida.'; end if;
    k := (pick_p->>'index')::int;
    if k = pi_ or k >= jsonb_array_length(st->'team') or (st->'team'->k->>'hp')::int <= 0 then
      raise exception 'Troca inválida.';
    end if;
  elsif pick_p->>'type' is distinct from 'defend' then
    raise exception 'Jogada inválida.';
  end if;

  pick_f := public.wp_solo_rival_choose(foe, you, (st->>'smart')::numeric);
  st := jsonb_set(st, '{rounds}', to_jsonb((st->>'rounds')::int + 1));

  if pick_p->>'type' = 'switch' then
    pi_ := k; st := jsonb_set(st, '{p}', to_jsonb(pi_)); you := st->'team'->pi_;
    ev := ev || jsonb_build_object('kind', 'switch', 'side', 'p', 'index', pi_);
  end if;
  if pick_p->>'type' = 'defend' then guard_p := true; ev := ev || jsonb_build_object('kind', 'defend', 'side', 'p'); end if;
  if pick_f->>'type' = 'defend' then guard_f := true; ev := ev || jsonb_build_object('kind', 'defend', 'side', 'f'); end if;

  lead := greatest(-0.4, least(0.4, ((you->>'spd')::numeric - (foe->>'spd')::numeric) / 100));
  ord := case when random() < 0.5 + lead then array['p','f'] else array['f','p'] end;

  foreach side in array ord loop
    if side = 'p' then
      if pick_p->>'type' <> 'move' or (you->>'hp')::int <= 0 or (foe->>'hp')::int <= 0 then continue; end if;
      k := (pick_p->>'slot')::int;
      you := jsonb_set(you, '{energy}', to_jsonb((you->>'energy')::int - c_cost[k + 1]));
      hit := public.wp_tb_damage(you, foe, k);
      dmg := (hit->>'dmg')::int; if guard_f then dmg := greatest(1, round(dmg * 0.5)); end if;
      foe := jsonb_set(foe, '{hp}', to_jsonb(greatest(0, (foe->>'hp')::int - dmg)));
      ev := ev || (hit || jsonb_build_object('kind', 'move', 'side', 'p', 'slot', k, 'dmg', dmg, 'guarded', guard_f,
                                              'hp', (foe->>'hp')::int, 'fainted', (foe->>'hp')::int = 0));
    else
      if pick_f->>'type' <> 'move' or (foe->>'hp')::int <= 0 or (you->>'hp')::int <= 0 then continue; end if;
      k := (pick_f->>'slot')::int;
      foe := jsonb_set(foe, '{energy}', to_jsonb((foe->>'energy')::int - c_cost[k + 1]));
      hit := public.wp_tb_damage(foe, you, k);
      dmg := (hit->>'dmg')::int; if guard_p then dmg := greatest(1, round(dmg * 0.5)); end if;
      you := jsonb_set(you, '{hp}', to_jsonb(greatest(0, (you->>'hp')::int - dmg)));
      ev := ev || (hit || jsonb_build_object('kind', 'move', 'side', 'f', 'slot', k, 'dmg', dmg, 'guarded', guard_p,
                                              'hp', (you->>'hp')::int, 'fainted', (you->>'hp')::int = 0));
    end if;
  end loop;

  you := jsonb_set(you, '{energy}', to_jsonb(least(c_max_e, (you->>'energy')::int + 1 + case when guard_p then 1 else 0 end)));
  foe := jsonb_set(foe, '{energy}', to_jsonb(least(c_max_e, (foe->>'energy')::int + 1 + case when guard_f then 1 else 0 end)));

  if (foe->>'hp')::int = 0 and (you->>'hp')::int > 0 and fi + 1 < jsonb_array_length(st->'foes') then
    heal := least((you->>'max')::int - (you->>'hp')::int, round((you->>'max')::int * 0.2));
    if heal > 0 then
      you := jsonb_set(you, '{hp}', to_jsonb((you->>'hp')::int + heal));
      ev := ev || jsonb_build_object('kind', 'heal', 'side', 'p', 'hp', (you->>'hp')::int, 'amount', heal);
    end if;
  end if;

  st := jsonb_set(st, array['team', pi_::text], you);
  st := jsonb_set(st, array['foes', fi::text], foe);

  if (foe->>'hp')::int = 0 then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'foes') with ordinality x(f, idx) where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'p';
    else st := jsonb_set(st, '{f}', to_jsonb(k)); ev := ev || jsonb_build_object('kind', 'enter', 'side', 'f', 'index', k); end if;
  end if;
  if (you->>'hp')::int = 0 and v_winner is null then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'team') with ordinality x(f, idx) where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'f';
    else st := jsonb_set(st, '{p}', to_jsonb(k)); ev := ev || jsonb_build_object('kind', 'enter', 'side', 'p', 'index', k); end if;
  end if;

  if v_winner is null and (st->>'rounds')::int >= c_rounds then
    v_winner := case when
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'team') t) >=
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'foes') t) then 'p' else 'f' end;
  end if;

  update public.wild_solo_sessions set state = st, updated_at = now() where id = v_s.id returning * into v_s;
  if v_winner is not null then
    ev := ev || jsonb_build_object('kind', 'end', 'winner', v_winner);
    v_fin := public.wp_solo_finish(v_s.id, v_winner);
    select * into v_s from public.wild_solo_sessions where id = p_session;
  end if;
  return public.wp_solo_view(v_s) || jsonb_build_object('events', ev, 'rival_pick', pick_f, 'result', v_fin);
end; $$;

create or replace function public.solo_forfeit(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_s public.wild_solo_sessions;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  perform 1 from public.wild_solo_progress where user_id = auth.uid() for update;  -- mesma ordem de travas que solo_start (progresso, depois luta)
  select * into v_s from public.wild_solo_sessions where id = p_session and user_id = auth.uid() and status = 'fight' for update;
  if not found then raise exception 'Essa luta já terminou.'; end if;
  return jsonb_build_object('result', public.wp_solo_finish(v_s.id, 'f'));
end; $$;

revoke execute on function public.solo_state()                        from public, anon;
revoke execute on function public.solo_choose_starter(int)            from public, anon;
revoke execute on function public.solo_import_local(int, int)         from public, anon;
revoke execute on function public.solo_start(int, int, jsonb)         from public, anon;
revoke execute on function public.solo_turn(uuid, jsonb)              from public, anon;
revoke execute on function public.solo_forfeit(uuid)                  from public, anon;
grant  execute on function public.solo_state()                        to authenticated;
grant  execute on function public.solo_choose_starter(int)            to authenticated;
grant  execute on function public.solo_import_local(int, int)         to authenticated;
grant  execute on function public.solo_start(int, int, jsonb)         to authenticated;
grant  execute on function public.solo_turn(uuid, jsonb)              to authenticated;
grant  execute on function public.solo_forfeit(uuid)                  to authenticated;
