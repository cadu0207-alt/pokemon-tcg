-- ============================================================================
-- Minigame "Pokémon Escondidos" — 23/12/2026 — avaliação 9.1, itens 1 e 5
--   1) Mochila cheia: o Pokémon capturado com 20/20 espera numa vaga pendente
--      no servidor (10 min, ou até a próxima captura com a mochila cheia) e o
--      jogador escolhe quem sai (ou abre mão do novo).
--   5) Espécime Perfeito pela sorte da rolagem (topo de ~5%, qualquer raridade),
--      não mais pelo valor final dos atributos.
--
-- Idempotente (pode rodar 2 vezes). Não apaga dados: os valores antigos de
-- "exceptional" ficam em wild_exceptional_backup_23dez2026 antes da troca.
-- Depende dos SQLs do lote de 23/12 (itens 12, 13 e 19 já aplicados).
-- ============================================================================

-- ── PARTE 1: sorte guardada no indivíduo ───────────────────────────────────
-- luck       = média das 5 rolagens (0 a 1). Cada rolagem é (random()+random())/2.
-- luck_rolls = as 5 rolagens na ordem hp, atk, def, spd, crit.
-- luck_estimated = true quando a sorte foi recuperada pela conta ao contrário
--   (indivíduos de antes deste SQL), false quando veio direto do sorteio.
alter table public.wild_backpack add column if not exists luck numeric(5,4);
alter table public.wild_backpack add column if not exists luck_rolls numeric(5,4)[];
alter table public.wild_backpack add column if not exists luck_estimated boolean not null default false;

-- Corte do Espécime Perfeito. A média de 5 rolagens triangulares é a média de 10 uniformes (Irwin–Hall, n=10):
-- P(média >= 0,65) = 5,05%. (O 0,85 do exemplo da avaliação daria 0,002%: 1 em 50 mil.)
-- O mesmo número está escrito na coluna gerada mais abaixo (coluna gerada não pode chamar esta função).
create or replace function public.wp_luck_perfect_min()
returns numeric language sql immutable set search_path = public as $$ select 0.65::numeric $$;

-- E[X | X >= a] para a rolagem triangular em [0,1]: usado quando o atributo bateu no teto 100 e a conta ao
-- contrário só dá um piso para a sorte (ela foi pelo menos "a").
create or replace function public.wp_luck_top_mean(p_a numeric)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_a >= 1 then 1::numeric
    when p_a >= 0.5 then p_a + (1 - p_a) / 3
    when p_a <= 0 then 0.5::numeric
    else (0.5 - 4 * p_a ^ 3 / 3) / (1 - 2 * p_a ^ 2)
  end
$$;

-- Sorte de um atributo pela conta ao contrário (a mesma de wp_evolve_stat): tira o treino, desfaz % e pontos da
-- raridade e a base da espécie. No teto (100 sem o treino) usa a média esperada acima do piso.
create or replace function public.wp_luck_recover(p_cur int, p_t int, p_score numeric, p_rarity text)
returns numeric language plpgsql immutable set search_path = public as $$
declare
  v_base int := greatest(1, coalesce(p_cur, 1) - greatest(coalesce(p_t, 0), 0));
  v_roll numeric;
begin
  if coalesce(p_score, 0) <= 0 then return 0.5; end if;
  v_roll := ((v_base / wp_rarity_stat_mult(p_rarity) - wp_rarity_stat_bonus(p_rarity)) / p_score - 0.6) / 0.8;
  v_roll := greatest(0, least(1, v_roll));
  if v_base >= 100 then v_roll := wp_luck_top_mean(v_roll); end if;
  return round(v_roll, 4);
end $$;

-- As 5 rolagens recuperadas de um indivíduo da mochila.
create or replace function public.wp_luck_rolls_of(p_slug text, p_rarity text,
  p_hp int, p_atk int, p_def int, p_spd int, p_crit int,
  p_thp int, p_tatk int, p_tdef int, p_tspd int, p_tcrit int)
returns numeric[] language sql stable set search_path = public as $$
  select array[
    wp_luck_recover(p_hp,   p_thp,   s.s_hp,   p_rarity),
    wp_luck_recover(p_atk,  p_tatk,  s.s_atk,  p_rarity),
    wp_luck_recover(p_def,  p_tdef,  s.s_def,  p_rarity),
    wp_luck_recover(p_spd,  p_tspd,  s.s_spd,  p_rarity),
    wp_luck_recover(p_crit, p_tcrit, s.s_crit, p_rarity)]::numeric[]
  from (select 1) one left join wild_species s on s.slug = p_slug
$$;

revoke execute on function public.wp_luck_perfect_min() from public, anon, authenticated;
revoke execute on function public.wp_luck_top_mean(numeric) from public, anon, authenticated;
revoke execute on function public.wp_luck_recover(int, int, numeric, text) from public, anon, authenticated;
revoke execute on function public.wp_luck_rolls_of(text, text, int, int, int, int, int, int, int, int, int, int) from public, anon, authenticated;

-- Rede de segurança: qualquer linha que entrar na mochila sem a sorte (outra função, versão antiga do código)
-- recebe a sorte recuperada, para o selo nunca ficar indefinido.
create or replace function public.wp_backpack_luck_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.luck is null then
    new.luck_rolls := wp_luck_rolls_of(new.pokemon_slug, new.rarity, new.hp, new.atk, new.def, new.spd, new.crit,
                                       new.t_hp, new.t_atk, new.t_def, new.t_spd, new.t_crit);
    new.luck := round((select avg(x) from unnest(new.luck_rolls) x), 4);
    new.luck_estimated := true;
  end if;
  return new;
end $$;
revoke execute on function public.wp_backpack_luck_fill() from public, anon, authenticated;
drop trigger if exists wp_backpack_luck_fill on public.wild_backpack;
create trigger wp_backpack_luck_fill before insert on public.wild_backpack
  for each row execute function public.wp_backpack_luck_fill();

-- ── PARTE 2: backup do selo antigo, sorte dos atuais e selo novo ──────────────
create table if not exists public.wild_exceptional_backup_23dez2026 (
  backpack_id     uuid primary key,
  user_id         uuid,
  pokemon_slug    text,
  rarity          text,
  exceptional_old boolean,
  hp smallint, atk smallint, def smallint, spd smallint, crit smallint,
  t_hp smallint, t_atk smallint, t_def smallint, t_spd smallint, t_crit smallint,
  saved_at        timestamptz not null default now()
);
alter table public.wild_exceptional_backup_23dez2026 enable row level security;  -- sem policy: só o dono do banco lê
revoke all on public.wild_exceptional_backup_23dez2026 from anon, authenticated;

do $do$
declare v_expr text;
begin
  select pg_get_expr(d.adbin, d.adrelid) into v_expr
    from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = 'public.wild_backpack'::regclass and a.attname = 'exceptional' and not a.attisdropped;

  if v_expr is not null and position('luck' in v_expr) > 0 then
    raise notice 'Espécime Perfeito já é pela sorte; nada a trocar';
  else
    -- 1) guarda o selo antigo (e os atributos de hoje) de todo mundo
    insert into wild_exceptional_backup_23dez2026 (backpack_id, user_id, pokemon_slug, rarity, exceptional_old,
           hp, atk, def, spd, crit, t_hp, t_atk, t_def, t_spd, t_crit)
    select id, user_id, pokemon_slug, rarity, exceptional, hp, atk, def, spd, crit, t_hp, t_atk, t_def, t_spd, t_crit
      from wild_backpack
    on conflict (backpack_id) do nothing;

    -- 2) troca a coluna gerada (o PG 16 não tem ALTER COLUMN ... SET EXPRESSION; nada depende dela além do default)
    alter table public.wild_backpack drop column if exists exceptional;
    alter table public.wild_backpack add column exceptional boolean
      generated always as (coalesce(luck, 0) >= 0.65) stored;
  end if;
end $do$;

-- 3) sorte dos que já estão na mochila (conta ao contrário). Só quem ainda não tem.
update public.wild_backpack b set
  luck_rolls = r.rolls,
  luck = round((select avg(x) from unnest(r.rolls) x), 4),
  luck_estimated = true
from (
  select id, wp_luck_rolls_of(pokemon_slug, rarity, hp, atk, def, spd, crit, t_hp, t_atk, t_def, t_spd, t_crit) rolls
    from public.wild_backpack where luck is null
) r
where b.id = r.id;

-- ── PARTE 3: vaga pendente da mochila cheia ───────────────────────────────
create table if not exists public.wild_backpack_pending (
  user_id      uuid primary key,
  pokemon_slug text not null,
  dex          smallint,
  rarity       text not null,
  hp smallint, atk smallint, def smallint, spd smallint, crit smallint,
  luck         numeric(5,4),
  luck_rolls   numeric(5,4)[],
  exceptional  boolean generated always as (coalesce(luck, 0) >= 0.65) stored,
  spawn_id     uuid,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null
);
alter table public.wild_backpack_pending enable row level security;
drop policy if exists wild_backpack_pending_select_own on public.wild_backpack_pending;
create policy wild_backpack_pending_select_own on public.wild_backpack_pending for select using (auth.uid() = user_id);
revoke insert, update, delete, truncate on public.wild_backpack_pending from anon, authenticated;
revoke all on public.wild_backpack_pending from anon;
grant select on public.wild_backpack_pending to authenticated;

create or replace function public.wp_pending_minutes() returns int language sql immutable set search_path = public as $$ select 10 $$;
revoke execute on function public.wp_pending_minutes() from public, anon, authenticated;

-- Tira um Pokémon da mochila do jeito certo: sai do Principal e da Equipe antes de ser apagado.
-- Devolve a raridade (null se não era desse dono). Só para as funções do servidor.
create or replace function public.wp_backpack_remove(p_user uuid, p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_rarity text;
begin
  if p_user is null or p_id is null then return null; end if;
  update wild_loadout set
      principal_id = case when principal_id = p_id then null else principal_id end,
      team_ids     = array_remove(team_ids, p_id),
      updated_at   = now()
   where user_id = p_user and (principal_id = p_id or p_id = any(team_ids));
  delete from wild_backpack where id = p_id and user_id = p_user returning rarity into v_rarity;
  return v_rarity;
end $$;
revoke execute on function public.wp_backpack_remove(uuid, uuid) from public, anon, authenticated;

-- Encerra a vaga pendente sem guardar o novo ("abrir mão"): mesma regra de doce da mochila cheia de antes
-- (chance pela raridade do novo). p_only_expired = true só encerra se já venceu. Devolve o doce ganho (0/1)
-- ou null se não havia o que encerrar.
create or replace function public.wp_pending_drop(p_user uuid, p_only_expired boolean)
returns int language plpgsql security definer set search_path = public as $$
declare v_rarity text;
begin
  delete from wild_backpack_pending
   where user_id = p_user and (not p_only_expired or expires_at < now())
  returning rarity into v_rarity;
  if v_rarity is null then return null; end if;
  return wp_candy_roll(p_user, v_rarity);
end $$;
revoke execute on function public.wp_pending_drop(uuid, boolean) from public, anon, authenticated;

create or replace function public.wp_pending_json(p wild_backpack_pending)
returns jsonb language sql stable set search_path = public as $$
  select case when p.user_id is null then null else jsonb_build_object(
    'pokemon_slug', p.pokemon_slug, 'dex', p.dex, 'rarity', p.rarity,
    'hp', p.hp, 'atk', p.atk, 'def', p.def, 'spd', p.spd, 'crit', p.crit,
    'exceptional', p.exceptional, 'created_at', p.created_at, 'expires_at', p.expires_at,
    'seconds_left', greatest(0, floor(extract(epoch from p.expires_at - now())))::int) end
$$;
revoke execute on function public.wp_pending_json(public.wild_backpack_pending) from public, anon, authenticated;

-- Lê a vaga pendente (o site chama ao carregar, para reabrir a escolha). Vaga vencida é encerrada aqui.
create or replace function public.wild_backpack_pending_get()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_p     wild_backpack_pending%rowtype;
  v_candy int;
  v_count int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  v_candy := wp_pending_drop(auth.uid(), true);
  select * into v_p from wild_backpack_pending where user_id = auth.uid();
  select count(*) into v_count from wild_backpack where user_id = auth.uid();
  return jsonb_build_object('pending', case when found then wp_pending_json(v_p) else null end,
    'expired', v_candy is not null, 'candy_gained', coalesce(v_candy, 0), 'candies', wild_candy_balance(),
    'backpack_count', v_count, 'backpack_cap', 20);
end $$;
revoke execute on function public.wild_backpack_pending_get() from public, anon;
grant execute on function public.wild_backpack_pending_get() to authenticated;

-- Decide a vaga pendente.
--   p_action = 'swap'    : libera p_release_id (sai do time) e guarda o novo no lugar. Doce: regra de liberar
--                          (chance pela raridade de quem saiu). O novo não rende doce.
--   p_action = 'discard' : abre mão do novo. Doce: regra da mochila cheia (chance pela raridade do novo).
--   p_action = 'keep'    : guarda o novo sem liberar ninguém (só se a mochila tiver vaga, ex.: liberou alguém antes).
-- Cada vaga rende no máximo uma rolagem de doce, porque a linha pendente é apagada na mesma transação.
create or replace function public.wild_backpack_pending_resolve(p_action text, p_release_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
    -- venceu: conta como abrir mão (o doce sai igual), e a troca pedida não acontece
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
  else -- keep
    select count(*) into v_count from wild_backpack where user_id = auth.uid();
    if v_count >= c_cap then raise exception 'Sua mochila está cheia: escolha quem sai.'; end if;
  end if;

  delete from wild_backpack_pending where user_id = auth.uid();
  insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, caught_at, luck, luck_rolls, luck_estimated)
  values (auth.uid(), v_p.pokemon_slug, v_p.dex, v_p.rarity, v_p.hp, v_p.atk, v_p.def, v_p.spd, v_p.crit,
          v_p.created_at, v_p.luck, v_p.luck_rolls, false)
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
      'exceptional', v_bp.exceptional, 'nickname', null, 'caught_at', v_bp.caught_at));
end $$;
revoke execute on function public.wild_backpack_pending_resolve(text, uuid) from public, anon;
grant execute on function public.wild_backpack_pending_resolve(text, uuid) to authenticated;

-- ── PARTE 4: catch_wild_pokemon — sorte guardada, vaga pendente e p_release_id que tira do time ──
do $do$
declare src text; a text; b text;
begin
  src := pg_get_functiondef('public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint)'::regprocedure);
  if position('wild_backpack_pending' in src) > 0 then raise notice 'catch_wild_pokemon já aplicado'; return; end if;

  -- declarações
  a := 'v_rel_rarity     text;';
  if position(a in src) = 0 then raise exception 'âncora catch 1 (declare) não encontrada'; end if;
  src := replace(src, a, a || chr(10) ||
    '  v_rolls          numeric[];  -- 23/12 (item 5 da avaliação): as 5 rolagens de sorte' || chr(10) ||
    '  v_pending        wild_backpack_pending%rowtype;' || chr(10) ||
    '  v_drop           int;');

  -- p_release_id: tira do Principal/Equipe antes de apagar
  a := 'delete from wild_backpack where id = p_release_id and user_id = auth.uid() returning rarity into v_rel_rarity;';
  if position(a in src) = 0 then raise exception 'âncora catch 2 (p_release_id) não encontrada'; end if;
  src := replace(src, a, 'v_rel_rarity := wp_backpack_remove(auth.uid(), p_release_id); -- 23/12: sai também do time');

  -- rolagens guardadas
  a := 'insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit)
      values (
        auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        -- 23/12/2026 (item 12): base da espécie × qualidade sorteada, depois o bônus da raridade
        wp_species_stat(v_sp.s_hp,  ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, ((random() + random()) / 2)::numeric, v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,((random() + random()) / 2)::numeric, v_bonus, v_mult)
      )
      returning * into v_bp;';
  -- a linha de comentário do item 12 existe em alguns bancos e não em outros: aceita as duas formas
  if position(a in src) = 0 then
    a := replace(a, '        -- 23/12/2026 (item 12): base da espécie × qualidade sorteada, depois o bônus da raridade' || chr(10), '');
  end if;
  if position(a in src) = 0 then raise exception 'âncora catch 3 (insert na mochila) não encontrada'; end if;
  b := 'insert into wild_backpack (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, luck, luck_rolls, luck_estimated)
      values (
        auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        -- 23/12/2026 (item 12): base da espécie × qualidade sorteada, depois o bônus da raridade
        wp_species_stat(v_sp.s_hp,  v_rolls[1], v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, v_rolls[2], v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, v_rolls[3], v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, v_rolls[4], v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,v_rolls[5], v_bonus, v_mult),
        round((v_rolls[1] + v_rolls[2] + v_rolls[3] + v_rolls[4] + v_rolls[5]) / 5, 4), v_rolls, false
      )
      returning * into v_bp;';
  src := replace(src, a, b);

  -- as rolagens saem antes de saber se cabe na mochila (o pendente usa as mesmas)
  a := 'select count(*) into v_backpack_count from wild_backpack where user_id = auth.uid();
    if v_backpack_count < v_backpack_cap then';
  if position(a in src) = 0 then raise exception 'âncora catch 4 (contagem da mochila) não encontrada'; end if;
  src := replace(src, a,
    'v_rolls := array[round(((random() + random()) / 2)::numeric, 4), round(((random() + random()) / 2)::numeric, 4),
                      round(((random() + random()) / 2)::numeric, 4), round(((random() + random()) / 2)::numeric, 4),
                      round(((random() + random()) / 2)::numeric, 4)];
    ' || a);

  -- mochila cheia: vaga pendente em vez de perder o indivíduo (o doce fica para a decisão)
  a := 'v_backpack_skipped := true; v_candy := v_candy + wp_candy_roll(auth.uid(), v_sp.rarity); -- item 13: sem lugar na mochila, chance de doce';
  if position(a in src) = 0 then raise exception 'âncora catch 5 (mochila cheia) não encontrada'; end if;
  src := replace(src, a,
    '-- 23/12/2026 (avaliação 9.1 item 1): sem lugar, o indivíduo espera numa vaga pendente (10 min) e o jogador
      -- escolhe quem sai (wild_backpack_pending_resolve). Uma vaga anterior ainda aberta é encerrada como "abrir mão".
      -- O doce sai só na decisão: liberar outro = regra de liberar; abrir mão ou vencer = regra da mochila cheia.
      v_drop := wp_pending_drop(auth.uid(), false);
      if v_drop is not null then v_candy := v_candy + v_drop; end if;
      v_mult  := wp_rarity_stat_mult(v_sp.rarity);
      v_bonus := wp_rarity_stat_bonus(v_sp.rarity);
      insert into wild_backpack_pending (user_id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, luck, luck_rolls, spawn_id, created_at, expires_at)
      values (auth.uid(), v_sp.slug, v_sp.dex, v_sp.rarity,
        wp_species_stat(v_sp.s_hp,  v_rolls[1], v_bonus, v_mult),
        wp_species_stat(v_sp.s_atk, v_rolls[2], v_bonus, v_mult),
        wp_species_stat(v_sp.s_def, v_rolls[3], v_bonus, v_mult),
        wp_species_stat(v_sp.s_spd, v_rolls[4], v_bonus, v_mult),
        wp_species_stat(v_sp.s_crit,v_rolls[5], v_bonus, v_mult),
        round((v_rolls[1] + v_rolls[2] + v_rolls[3] + v_rolls[4] + v_rolls[5]) / 5, 4), v_rolls, v_spawn.id,
        now(), now() + make_interval(mins => wp_pending_minutes()))
      returning * into v_pending;');

  -- resposta: a vaga pendente
  a := '''backpack_skipped'', v_backpack_skipped,';
  if position(a in src) = 0 then raise exception 'âncora catch 6 (resposta) não encontrada'; end if;
  src := replace(src, a, a || ' ''backpack_pending'', wp_pending_json(v_pending),');

  execute src;
end $do$;
grant execute on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint) to authenticated;
revoke execute on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint) from public, anon;

-- ── PARTE 5: release_wild_pokemon_v2 — quem sai deixa de ser o Principal também ──
do $do$
declare src text; a text;
begin
  src := pg_get_functiondef('public.release_wild_pokemon_v2(uuid)'::regprocedure);
  if position('wp_backpack_remove' in src) > 0 then raise notice 'release_wild_pokemon_v2 já aplicado'; return; end if;
  a := 'update wild_loadout set team_ids = array_remove(team_ids, p_backpack_id), updated_at = now()
   where user_id = auth.uid() and p_backpack_id = any(team_ids);
  delete from wild_backpack where id = p_backpack_id and user_id = auth.uid() returning rarity into v_rarity;';
  if position(a in src) = 0 then raise exception 'âncora de release_wild_pokemon_v2 não encontrada'; end if;
  src := replace(src, a, 'v_rarity := wp_backpack_remove(auth.uid(), p_backpack_id); -- 23/12: sai do Principal e da Equipe');
  execute src;
end $do$;
revoke execute on function public.release_wild_pokemon_v2(uuid) from public, anon;
grant execute on function public.release_wild_pokemon_v2(uuid) to authenticated;

-- wild_evolve não precisa mudar: a evolução não mexe em luck, então o selo (coluna gerada pela sorte) continua o
-- mesmo depois de evoluir — é uma marca do indivíduo, não dos números.

-- ── Conferência (só leitura) ────────────────────────────────────────────────
-- select rarity, count(*), sum(exceptional::int) perfeitos, round(avg(luck),3) sorte_media
--   from wild_backpack group by 1 order by 1;
-- select b.rarity, sum(b.exceptional_old::int) antes, sum(w.exceptional::int) depois
--   from wild_exceptional_backup_23dez2026 b join wild_backpack w on w.id = b.backpack_id group by 1;
