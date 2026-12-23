-- =====================================================================
-- Minigame item 19 (23/12/2026): evolução com doces
--   * Um Pokémon da mochila pode evoluir para a próxima forma da linha (só Kanto 151).
--     Eevee escolhe entre Vaporeon, Jolteon e Flareon. Quem não tem próxima forma em Kanto não evolui
--     (Onix, Scyther, Lapras, lendários, finais da linha etc.).
--   * Ao evoluir ele vira a nova espécie: slug, dex e raridade da nova forma (raridade da tabela wild_species).
--   * Stats: recalculados pela base da nova espécie com a MESMA sorte individual da captura
--     (a sorte é recuperada do valor atual, sem o treino) e o treino já feito é mantido por cima.
--     Nenhum atributo fica menor do que era (a tabela de bases é por raridade, e em alguns casos
--     — Kadabra → Alakazam, por exemplo — a conta pura daria um número menor).
--     Teto de 100 em cada atributo, como sempre.
--   * Custo em doces pela raridade da forma nova:
--       vira comum 2 · vira rara 3 · vira especial 5 · vira ultra-rara 10 (só Dragonair → Dragonite)
--   * A forma nova entra na Pokédex (wild_catches) como capturada. Isso NÃO conta como captura nas missões
--     e não dá XP de colecionador; as conquistas de Pokédex (10, 25, 50... e primeira rara/especial/ultra) valem.
--   * Tudo no servidor: wild_evolution_options (o que dá para virar e quanto custa) e wild_evolve (evolui).
--   * Fica registrado em wild_evolution_log (stats de antes e de depois) — nada se perde.
--   Funções existentes alteradas: wp_mission_on_catch_insert (âncora: ignora o registro feito pela evolução).
--   Idempotente: pode rodar de novo. Rodar o arquivo inteiro de uma vez.
--   Publicar junto com o wild_pokemon.js do mesmo commit.
-- =====================================================================
begin;

-- ── PARTE 1: linhas de evolução (Kanto 151) ──────────────────────────
create table if not exists public.wild_evolutions (
  from_slug text not null references public.wild_species(slug),
  to_slug   text not null references public.wild_species(slug),
  primary key (from_slug, to_slug)
);
alter table public.wild_evolutions enable row level security;
revoke all on public.wild_evolutions from anon, authenticated;

insert into public.wild_evolutions (from_slug, to_slug) values
  ('bulbasaur','ivysaur'), ('ivysaur','venusaur'),
  ('charmander','charmeleon'), ('charmeleon','charizard'),
  ('squirtle','wartortle'), ('wartortle','blastoise'),
  ('caterpie','metapod'), ('metapod','butterfree'),
  ('weedle','kakuna'), ('kakuna','beedrill'),
  ('pidgey','pidgeotto'), ('pidgeotto','pidgeot'),
  ('rattata','raticate'), ('spearow','fearow'), ('ekans','arbok'), ('pikachu','raichu'), ('sandshrew','sandslash'),
  ('nidoran-f','nidorina'), ('nidorina','nidoqueen'),
  ('nidoran-m','nidorino'), ('nidorino','nidoking'),
  ('clefairy','clefable'), ('vulpix','ninetales'), ('jigglypuff','wigglytuff'), ('zubat','golbat'),
  ('oddish','gloom'), ('gloom','vileplume'),
  ('paras','parasect'), ('venonat','venomoth'), ('diglett','dugtrio'), ('meowth','persian'),
  ('psyduck','golduck'), ('mankey','primeape'), ('growlithe','arcanine'),
  ('poliwag','poliwhirl'), ('poliwhirl','poliwrath'),
  ('abra','kadabra'), ('kadabra','alakazam'),
  ('machop','machoke'), ('machoke','machamp'),
  ('bellsprout','weepinbell'), ('weepinbell','victreebel'),
  ('tentacool','tentacruel'),
  ('geodude','graveler'), ('graveler','golem'),
  ('ponyta','rapidash'), ('slowpoke','slowbro'), ('magnemite','magneton'), ('doduo','dodrio'), ('seel','dewgong'),
  ('grimer','muk'), ('shellder','cloyster'),
  ('gastly','haunter'), ('haunter','gengar'),
  ('drowzee','hypno'), ('krabby','kingler'), ('voltorb','electrode'), ('exeggcute','exeggutor'), ('cubone','marowak'),
  ('koffing','weezing'), ('rhyhorn','rhydon'), ('horsea','seadra'), ('goldeen','seaking'), ('staryu','starmie'),
  ('magikarp','gyarados'),
  ('eevee','vaporeon'), ('eevee','jolteon'), ('eevee','flareon'),
  ('omanyte','omastar'), ('kabuto','kabutops'),
  ('dratini','dragonair'), ('dragonair','dragonite')
on conflict do nothing;

-- ── PARTE 2: registro das evoluções (valores de antes e depois) ──────
create table if not exists public.wild_evolution_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  backpack_id uuid not null,
  from_slug   text not null,
  to_slug     text not null,
  cost        int  not null,
  before      jsonb not null,
  after       jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists wild_evolution_log_user_idx on public.wild_evolution_log (user_id, created_at desc);
alter table public.wild_evolution_log enable row level security;
drop policy if exists wild_evolution_log_select_own on public.wild_evolution_log;
create policy wild_evolution_log_select_own on public.wild_evolution_log for select using (auth.uid() = user_id);
revoke all on public.wild_evolution_log from anon;
revoke insert, update, delete, truncate on public.wild_evolution_log from authenticated;
grant select on public.wild_evolution_log to authenticated;

-- ── PARTE 3: regras (custo e conta dos stats) ────────────────────────
-- Custo em doces pela raridade da forma nova
create or replace function public.wp_evolve_cost(p_to_rarity text) returns int
language sql immutable set search_path = public as $$
  select case p_to_rarity when 'comum' then 2 when 'rara' then 3 when 'especial' then 5 when 'ultra_rara' then 10 else 99 end;
$$;
revoke execute on function public.wp_evolve_cost(text) from public, anon, authenticated;

-- Um atributo depois da evolução.
--   sorte = o inverso do wp_species_stat aplicado ao valor sem treino; nova base = base da nova espécie com a mesma sorte;
--   nunca abaixo do que era; o treino volta por cima; teto 100.
create or replace function public.wp_evolve_stat(p_cur int, p_t int, p_old_score numeric, p_old_rarity text,
                                                  p_new_score numeric, p_new_rarity text) returns smallint
language plpgsql immutable set search_path = public as $$
declare
  v_t    int := greatest(coalesce(p_t, 0), 0);
  v_base int := greatest(1, coalesce(p_cur, 1) - v_t);
  v_roll numeric;
  v_new  int;
begin
  if coalesce(p_old_score, 0) > 0 then
    v_roll := ((v_base / wp_rarity_stat_mult(p_old_rarity) - wp_rarity_stat_bonus(p_old_rarity)) / p_old_score - 0.6) / 0.8;
  else
    v_roll := 0.5;
  end if;
  v_roll := greatest(0, least(1, v_roll));
  v_new := wp_species_stat(coalesce(p_new_score, p_old_score, 50), v_roll, wp_rarity_stat_bonus(p_new_rarity), wp_rarity_stat_mult(p_new_rarity));
  v_new := greatest(v_new, v_base);
  v_new := least(v_new, 100 - v_t);
  return (v_new + v_t)::smallint;
end; $$;
revoke execute on function public.wp_evolve_stat(int, int, numeric, text, numeric, text) from public, anon, authenticated;

-- Stats que o Pokémon teria evoluindo para p_to (usado na prévia e na evolução de verdade)
create or replace function public.wp_evolve_calc(p_b public.wild_backpack, p_to text) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'hp',   wp_evolve_stat(p_b.hp,   p_b.t_hp,   o.s_hp,   p_b.rarity, n.s_hp,   n.rarity),
    'atk',  wp_evolve_stat(p_b.atk,  p_b.t_atk,  o.s_atk,  p_b.rarity, n.s_atk,  n.rarity),
    'def',  wp_evolve_stat(p_b.def,  p_b.t_def,  o.s_def,  p_b.rarity, n.s_def,  n.rarity),
    'spd',  wp_evolve_stat(p_b.spd,  p_b.t_spd,  o.s_spd,  p_b.rarity, n.s_spd,  n.rarity),
    'crit', wp_evolve_stat(p_b.crit, p_b.t_crit, o.s_crit, p_b.rarity, n.s_crit, n.rarity))
  from wild_species n left join wild_species o on o.slug = p_b.pokemon_slug
  where n.slug = p_to;
$$;
revoke execute on function public.wp_evolve_calc(public.wild_backpack, text) from public, anon, authenticated;

-- ── PARTE 4: missões — o registro na Pokédex feito pela evolução não conta como captura ──
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wp_mission_on_catch_insert()'::regprocedure);
  if position('wild.evolving' in src) > 0 then raise notice 'missões: já aplicado'; return; end if;
  if position('if (select count(*) from wp_new_rows) <> 1 then return null; end if;' in src) = 0 then
    raise exception 'âncora de wp_mission_on_catch_insert não encontrada';
  end if;
  src := replace(src, 'if (select count(*) from wp_new_rows) <> 1 then return null; end if;',
    'if current_setting(''wild.evolving'', true) = ''1'' then return null; end if; -- item 19: evolução não é captura'
    || chr(10) || '  if (select count(*) from wp_new_rows) <> 1 then return null; end if;');
  execute src;
end $do$;
revoke execute on function public.wp_mission_on_catch_insert() from public, anon, authenticated;

-- ── PARTE 5: o que este Pokémon pode virar ───────────────────────────
create or replace function public.wild_evolution_options(p_backpack_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b       wild_backpack%rowtype;
  v_cand  int;
  v_opts  jsonb;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into b from wild_backpack where id = p_backpack_id and user_id = auth.uid();
  if not found then raise exception 'Esse Pokémon não está na sua mochila.'; end if;
  v_cand := wild_candy_balance();
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', s.slug, 'dex', s.dex, 'name', s.name, 'rarity', s.rarity,
           'cost', wp_evolve_cost(s.rarity), 'can', v_cand >= wp_evolve_cost(s.rarity),
           'stats', wp_evolve_calc(b, s.slug)) order by s.dex), '[]'::jsonb)
    into v_opts
  from wild_evolutions e join wild_species s on s.slug = e.to_slug
  where e.from_slug = b.pokemon_slug;
  return jsonb_build_object('candies', v_cand, 'options', v_opts);
end; $$;
revoke execute on function public.wild_evolution_options(uuid) from public, anon;
grant execute on function public.wild_evolution_options(uuid) to authenticated;

-- ── PARTE 6: evoluir ─────────────────────────────────────────────────
create or replace function public.wild_evolve(p_backpack_id uuid, p_to_slug text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b         wild_backpack%rowtype;
  v_to      wild_species%rowtype;
  v_n       int;
  v_slug    text;
  v_cost    int;
  v_have    int;
  v_left    int;
  v_new     jsonb;
  v_before  jsonb;
  v_new_dex boolean := false;
  v_dist    int;
  v_ultra   int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into b from wild_backpack where id = p_backpack_id and user_id = auth.uid() for update;
  if not found then raise exception 'Esse Pokémon não está na sua mochila.'; end if;

  select count(*), min(to_slug) into v_n, v_slug from wild_evolutions where from_slug = b.pokemon_slug;
  if v_n = 0 then raise exception 'Este Pokémon não evolui.'; end if;
  if p_to_slug is null then
    if v_n > 1 then raise exception 'Escolha em qual Pokémon ele vai evoluir.'; end if;
  else
    if not exists (select 1 from wild_evolutions where from_slug = b.pokemon_slug and to_slug = p_to_slug) then
      raise exception 'Essa evolução não existe para este Pokémon.';
    end if;
    v_slug := p_to_slug;
  end if;
  select * into v_to from wild_species where slug = v_slug;
  v_cost := wp_evolve_cost(v_to.rarity);

  update wild_candies set candies = candies - v_cost, spent = spent + v_cost, updated_at = now()
   where user_id = auth.uid() and candies >= v_cost returning candies into v_left;
  if not found then
    v_have := wild_candy_balance();
    raise exception 'Faltam doces: a evolução custa % e você tem %.', v_cost, v_have;
  end if;

  v_before := jsonb_build_object('slug', b.pokemon_slug, 'dex', b.dex, 'rarity', b.rarity,
    'hp', b.hp, 'atk', b.atk, 'def', b.def, 'spd', b.spd, 'crit', b.crit,
    't_hp', b.t_hp, 't_atk', b.t_atk, 't_def', b.t_def, 't_spd', b.t_spd, 't_crit', b.t_crit, 'exceptional', b.exceptional);
  v_new := wp_evolve_calc(b, v_to.slug);

  update wild_backpack set
    pokemon_slug = v_to.slug, dex = v_to.dex, rarity = v_to.rarity,
    hp = (v_new->>'hp')::smallint, atk = (v_new->>'atk')::smallint, def = (v_new->>'def')::smallint,
    spd = (v_new->>'spd')::smallint, crit = (v_new->>'crit')::smallint
  where id = b.id returning * into b;

  insert into wild_evolution_log (user_id, backpack_id, from_slug, to_slug, cost, before, after)
  values (auth.uid(), b.id, v_before->>'slug', v_to.slug, v_cost, v_before,
          v_new || jsonb_build_object('slug', v_to.slug, 'dex', v_to.dex, 'rarity', v_to.rarity, 'exceptional', b.exceptional));

  -- Pokédex: a forma nova conta como capturada (sem contar como captura nas missões)
  perform set_config('wild.evolving', '1', true);
  insert into wild_catches (user_id, pokemon_slug, dex, rarity, count, first_caught_at, last_caught_at)
  values (auth.uid(), v_to.slug, v_to.dex, v_to.rarity, 1, now(), now())
  on conflict (user_id, pokemon_slug) do nothing;
  v_new_dex := found;
  perform set_config('wild.evolving', '', true);

  if v_new_dex then
    select count(*) into v_dist from wild_catches where user_id = auth.uid();
    if v_dist >= 10  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_10');  end if;
    if v_dist >= 25  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_25');  end if;
    if v_dist >= 50  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_50');  end if;
    if v_dist >= 75  then perform xp_unlock_achievement(auth.uid(), 'wild_catch_75');  end if;
    if v_dist >= 100 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_100'); end if;
    if v_dist >= 125 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_125'); end if;
    if v_dist >= 151 then perform xp_unlock_achievement(auth.uid(), 'wild_catch_150'); end if;
    if v_to.rarity = 'rara' then perform xp_unlock_achievement(auth.uid(), 'wild_first_rara');
    elsif v_to.rarity = 'especial' then perform xp_unlock_achievement(auth.uid(), 'wild_first_especial');
    elsif v_to.rarity = 'ultra_rara' then
      perform xp_unlock_achievement(auth.uid(), 'wild_first_ultra');
      select count(*) into v_ultra from wild_catches where user_id = auth.uid() and rarity = 'ultra_rara';
      if v_ultra >= 6 then perform xp_unlock_achievement(auth.uid(), 'wild_all_ultra'); end if;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'from', v_before->>'slug', 'to', v_to.slug, 'to_name', v_to.name,
    'cost', v_cost, 'candies', v_left, 'new_in_dex', v_new_dex,
    'entry', jsonb_build_object('id', b.id, 'pokemon_slug', b.pokemon_slug, 'dex', b.dex, 'rarity', b.rarity,
      'hp', b.hp, 'atk', b.atk, 'def', b.def, 'spd', b.spd, 'crit', b.crit,
      't_hp', b.t_hp, 't_atk', b.t_atk, 't_def', b.t_def, 't_spd', b.t_spd, 't_crit', b.t_crit, 'exceptional', b.exceptional));
end; $$;
revoke execute on function public.wild_evolve(uuid, text) from public, anon;
grant execute on function public.wild_evolve(uuid, text) to authenticated;

commit;
