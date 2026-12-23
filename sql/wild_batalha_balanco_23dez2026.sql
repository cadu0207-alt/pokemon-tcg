-- =====================================================================
-- Minigame (23/12/2026): BALANÇO DA BATALHA POR TURNOS (avaliação 23/12, seção 6 e item 2 da 9.1)
--   Objetivo: decisão real a cada rodada. Antes, usar sempre o golpe médio vencia 64% entre iguais e +35 de média
--   vencia ~100%. Simulação: scripts/wild_batalha_simular.js (motor igual a este SQL, em wild_solo.js).
--
--   Regras novas (todas em wp_tb_rules, um lugar só):
--     * golpes: poder 20 / 45 / 72, custo 0 / 2 / 3 (antes 20/32/55 e 0/1/3); energia começa em 2 (antes 1), +1 por
--       rodada, máximo 5;
--     * defender: leva 40% do dano (antes 50%) e ganha +1 de energia extra; NÃO pode defender duas rodadas seguidas
--       (marca "g" no lutador);
--     * variação de dano ±20% (antes ±15%);
--     * força pesa menos: vida = 150 + 0,4 × HP (antes 100 + 0,8 × HP); dano × (1 + (Ataque − 50)/330) (antes /200);
--       dano recebido × (1 − (Defesa − 50)/500) (antes /300); chance de bater primeiro = 50% + diferença de
--       Agilidade/200 (antes /100), entre 10% e 90%. Tipo continua ×1,5 / ×0,67 e crítico Crítico/250 ×1,5;
--     * rival (wp_tb_ai): derruba se der; senão sorteia por uma tabela de 12 estados (o outro pode usar o forte? o outro
--       pode se defender? quanta energia eu tenho?), treinada para ser difícil de explorar. A "esperteza" (modo solo:
--       coluna smart; treinadores: 1) mistura essa tabela com um rival "sem pensar";
--     * uma rodada só, para os dois modos: wp_tb_round. battle_turn e solo_turn passam a chamá-la (antes cada uma tinha
--       uma cópia da rodada);
--     * 1x1: depois de ver o rival, o jogador escolhe quem entra entre o Principal e os 3 da Equipe (status 'order',
--       battle_set_order com 1 posição). Navegador antigo que manda [0,1,2] entra com o Principal;
--     * modo solo: níveis dos rivais recalibrados para as regras novas (scripts/wild_solo_calibrar.js).
--
--   Funções RECRIADAS inteiras (mais claro que trocar pedaços): wp_tb_damage, wp_tb_fighter, wp_tb_rival_choose,
--   wp_tb_view, battle_turn, battle_set_order, wp_solo_foe, wp_solo_rival_choose, wp_solo_view, solo_turn.
--   Trocada por âncora (replace no texto de pg_get_functiondef, erro se a âncora faltar): battle_start.
--   Novas: wp_tb_rules, wp_tb_expected, wp_tb_kill_move, wp_tb_ai, wp_tb_round.
--   Dados: só UPDATE da coluna foes de wild_solo_stages (níveis). Nada é apagado. Pode rodar de novo.
--   Precisa do SQL do modo solo (item 18) aplicado antes.
-- =====================================================================

do $$
begin
  if to_regclass('public.wild_solo_sessions') is null or to_regclass('public.wild_solo_stages') is null then
    raise exception 'Aplique antes sql/wild_modo_solo_item18_23dez2026.sql (modo solo).';
  end if;
end $$;

-- ── PARTE 1: números e contas ─────────────────────────────────────────
-- Mesmo JSON que "node scripts/wild_batalha_simular.js --sql" imprime a partir de wild_solo.js (RULES e AI).
create or replace function public.wp_tb_rules()
returns jsonb language sql immutable set search_path = public as $$
  select '{"power":[20,45,72],"cost":[0,2,3],"max_energy":5,"start_energy":2,"regen":1,"guard":0.4,"guard_energy":1,"guard_twice":false,"spread":0.2,"crit_div":250,"crit_mult":1.5,"heal":0.2,"max_rounds":60,"hp_base":150,"hp_mult":0.4,"atk_div":330,"def_div":500,"spd_div":200,"ai_kill":[0.3,0.6],"ai_naive":[1,2,4,0],"ai_table":[[0,33,33,33],[12,16,36,36],[0,0,72,28],[25,25,25,26],[0,44,40,15],[25,0,33,42],[0,33,33,33],[12,16,36,36],[0,0,72,28],[0,33,33,33],[38,0,29,34],[0,44,56,0]]}'::jsonb;
$$;

-- dano de um golpe (com variação e crítico)
create or replace function public.wp_tb_damage(p_att jsonb, p_tgt jsonb, p_slot int)
returns jsonb language plpgsql set search_path = public as $$
declare
  r       jsonb := public.wp_tb_rules();
  v_type  text := p_att->'slots'->>p_slot;
  v_mult  numeric := public.wp_type_mult(v_type, p_tgt->>'types');
  v_crit  boolean := random() < (p_att->>'crit')::numeric / (r->>'crit_div')::numeric;
  v_sp    numeric := (r->>'spread')::numeric;
  v_dmg   numeric;
begin
  v_dmg := (r->'power'->>p_slot)::numeric
           * (1 + ((p_att->>'atk')::numeric - 50) / (r->>'atk_div')::numeric)
           * (1 - ((p_tgt->>'def')::numeric - 50) / (r->>'def_div')::numeric)
           * v_mult * (1 - v_sp + random() * 2 * v_sp)
           * (case when v_crit then (r->>'crit_mult')::numeric else 1 end);
  return jsonb_build_object('type', v_type, 'mult', v_mult, 'crit', v_crit, 'dmg', greatest(1, round(v_dmg)),
    'name', (select c.moves[p_slot + 1] from public.wild_type_chart c where c.atk = v_type));
end; $$;

-- dano médio (sem variação; crítico pela média) — o rival usa para ver se derruba
create or replace function public.wp_tb_expected(p_att jsonb, p_tgt jsonb, p_slot int)
returns numeric language sql stable set search_path = public as $$
  select (r->'power'->>p_slot)::numeric
         * (1 + ((p_att->>'atk')::numeric - 50) / (r->>'atk_div')::numeric)
         * (1 - ((p_tgt->>'def')::numeric - 50) / (r->>'def_div')::numeric)
         * public.wp_type_mult(p_att->'slots'->>p_slot, p_tgt->>'types')
         * (1 + (p_att->>'crit')::numeric / (r->>'crit_div')::numeric * ((r->>'crit_mult')::numeric - 1))
  from (select public.wp_tb_rules() r) x;
$$;

-- golpe mais barato que derruba mesmo na variação mais baixa (e com o outro defendendo, se ele puder); null = nenhum
create or replace function public.wp_tb_kill_move(p_me jsonb, p_you jsonb)
returns int language plpgsql stable set search_path = public as $$
declare
  r jsonb := public.wp_tb_rules();
  v_def boolean := (r->>'guard_twice')::boolean or not coalesce((p_you->>'g')::boolean, false);
  k int;
begin
  for k in 0..2 loop
    if (p_me->>'energy')::int >= (r->'cost'->>k)::int
       and public.wp_tb_expected(p_me, p_you, k) * (1 - (r->>'spread')::numeric)
           * (case when v_def then (r->>'guard')::numeric else 1 end) >= (p_you->>'hp')::numeric then
      return k;
    end if;
  end loop;
  return null;
end; $$;

-- jogada do rival. p_smart: 0 = sem pensar ... 1 = tabela treinada (acima de 1 só aumenta a chance de ver que derruba)
create or replace function public.wp_tb_ai(p_me jsonb, p_you jsonb, p_smart numeric)
returns jsonb language plpgsql volatile set search_path = public as $$
declare
  r      jsonb := public.wp_tb_rules();
  s      numeric := coalesce(p_smart, 1);
  q      numeric := greatest(0, least(1, coalesce(p_smart, 1)));
  e      int := (p_me->>'energy')::int;
  ye     int := (p_you->>'energy')::int;
  c1     int := (r->'cost'->>1)::int;
  c2     int := (r->'cost'->>2)::int;
  twice  boolean := (r->>'guard_twice')::boolean;
  key    int;
  w      numeric[] := array[0, 0, 0, 0];
  rs     numeric; ns numeric; tot numeric; x numeric;
  i      int; k int;
begin
  if random() < least(1, (r->'ai_kill'->>0)::numeric + (r->'ai_kill'->>1)::numeric * s) then
    k := public.wp_tb_kill_move(p_me, p_you);
    if k is not null then return jsonb_build_object('type', 'move', 'slot', k); end if;
  end if;
  key := (case when ye >= c2 then 6 else 0 end)
       + (case when twice or not coalesce((p_you->>'g')::boolean, false) then 3 else 0 end)
       + (case when e >= c2 then 2 when e >= c1 then 1 else 0 end);
  select sum(v::numeric) into rs from jsonb_array_elements_text(r->'ai_table'->key) v;
  select sum(v::numeric) into ns from jsonb_array_elements_text(r->'ai_naive') v;
  for i in 0..3 loop
    w[i + 1] := (1 - q) * (r->'ai_naive'->>i)::numeric / ns + q * (r->'ai_table'->key->>i)::numeric / rs;
  end loop;
  for i in 0..2 loop if e < (r->'cost'->>i)::int then w[i + 1] := 0; end if; end loop;
  if not twice and coalesce((p_me->>'g')::boolean, false) then w[4] := 0; end if;
  tot := w[1] + w[2] + w[3] + w[4];
  if tot <= 0 then return jsonb_build_object('type', 'move', 'slot', 0); end if;
  x := random() * tot;
  for i in 1..4 loop
    x := x - w[i];
    if x < 0 and w[i] > 0 then
      return case when i = 4 then jsonb_build_object('type', 'defend') else jsonb_build_object('type', 'move', 'slot', i - 1) end;
    end if;
  end loop;
  for i in reverse 4..1 loop
    if w[i] > 0 then
      return case when i = 4 then jsonb_build_object('type', 'defend') else jsonb_build_object('type', 'move', 'slot', i - 1) end;
    end if;
  end loop;
  return jsonb_build_object('type', 'move', 'slot', 0);
end; $$;

-- nomes antigos continuam valendo (batalha entre treinadores = esperteza 1)
create or replace function public.wp_tb_rival_choose(p_me jsonb, p_you jsonb)
returns jsonb language sql volatile set search_path = public as $$ select public.wp_tb_ai(p_me, p_you, 1) $$;
create or replace function public.wp_solo_rival_choose(p_me jsonb, p_you jsonb, p_smart numeric)
returns jsonb language sql volatile set search_path = public as $$ select public.wp_tb_ai(p_me, p_you, p_smart) $$;

-- lutadores: vida e energia inicial pelas regras novas; g = se defendeu na rodada passada
create or replace function public.wp_tb_fighter(p_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'dex', b.dex, 'slug', b.pokemon_slug, 'name', coalesce(nullif(b.nickname, ''), s.name), 'species', s.name,
    'rarity', b.rarity, 'types', coalesce(s.types, 'n'),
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
$$;

create or replace function public.wp_solo_foe(p_dex int, p_level int)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', null, 'dex', s.dex, 'slug', s.slug, 'name', s.name, 'species', s.name, 'rarity', s.rarity,
    'types', coalesce(s.types, 'n'),
    'slots', jsonb_build_array(left(coalesce(s.types, 'n'), 1),
                               coalesce(nullif(substr(coalesce(s.types, 'n'), 2, 1), ''), left(coalesce(s.types, 'n'), 1)),
                               left(coalesce(s.types, 'n'), 1)),
    'level', p_level, 'hpstat', p_level, 'atk', p_level, 'def', p_level, 'spd', p_level, 'crit', p_level,
    'max', round((r->>'hp_base')::numeric + p_level * (r->>'hp_mult')::numeric),
    'hp', round((r->>'hp_base')::numeric + p_level * (r->>'hp_mult')::numeric),
    'energy', (r->>'start_energy')::int, 'g', false)
  from public.wild_species s cross join (select public.wp_tb_rules() r) x
  where s.dex = p_dex;
$$;

-- ── PARTE 2: uma rodada (os dois modos) ───────────────────────────────
-- Recebe o estado e a jogada do jogador; confere a jogada (erro se inválida), sorteia a do rival e devolve
-- {state, events, rival_pick, winner}. Não grava nada: quem chama grava e encerra.
create or replace function public.wp_tb_round(p_state jsonb, p_action jsonb)
returns jsonb language plpgsql volatile set search_path = public as $$
declare
  r        jsonb := public.wp_tb_rules();
  c_max_e  int := (r->>'max_energy')::int;
  c_regen  int := (r->>'regen')::int;
  c_guard  numeric := (r->>'guard')::numeric;
  c_guard_e int := (r->>'guard_energy')::int;
  c_twice  boolean := (r->>'guard_twice')::boolean;
  st       jsonb := p_state;
  pi_      int; fi int;
  you      jsonb; foe jsonb;
  pick_p   jsonb := p_action; pick_f jsonb;
  guard_p  boolean := false; guard_f boolean := false;
  ev       jsonb := '[]'::jsonb;
  ord      text[];
  side     text;
  hit      jsonb;
  dmg      int;
  lead     numeric;
  v_winner text;
  k        int;
  heal     int;
begin
  pi_ := (st->>'p')::int; fi := (st->>'f')::int;
  you := st->'team'->pi_; foe := st->'foes'->fi;

  -- validação da jogada
  if jsonb_typeof(pick_p) is distinct from 'object' then raise exception 'Jogada inválida.'; end if;
  if pick_p->>'type' = 'move' then
    if coalesce(pick_p->>'slot', '') !~ '^[0-2]$' then raise exception 'Golpe inválido.'; end if;
    k := (pick_p->>'slot')::int;
    if (you->>'energy')::int < (r->'cost'->>k)::int then raise exception 'Energia insuficiente para esse golpe.'; end if;
  elsif pick_p->>'type' = 'switch' then
    if coalesce(pick_p->>'index', '') !~ '^[0-9]$' then raise exception 'Troca inválida.'; end if;
    k := (pick_p->>'index')::int;
    if k = pi_ or k >= jsonb_array_length(st->'team') or (st->'team'->k->>'hp')::int <= 0 then
      raise exception 'Troca inválida.';
    end if;
  elsif pick_p->>'type' = 'defend' then
    if not c_twice and coalesce((you->>'g')::boolean, false) then
      raise exception 'Você se defendeu na rodada passada: agora ataque ou troque.';
    end if;
  else
    raise exception 'Jogada inválida.';
  end if;

  pick_f := public.wp_tb_ai(foe, you, coalesce((st->>'smart')::numeric, 1));
  st := jsonb_set(st, '{rounds}', to_jsonb(coalesce((st->>'rounds')::int, 0) + 1));

  -- troca acontece antes de tudo: quem entra recebe o golpe do rival
  if pick_p->>'type' = 'switch' then
    st := jsonb_set(st, array['team', pi_::text, 'g'], 'false'::jsonb);
    pi_ := k; st := jsonb_set(st, '{p}', to_jsonb(pi_));
    you := jsonb_set(st->'team'->pi_, '{g}', 'false'::jsonb);
    ev := ev || jsonb_build_object('kind', 'switch', 'side', 'p', 'index', pi_);
  end if;
  if pick_p->>'type' = 'defend' then guard_p := true; ev := ev || jsonb_build_object('kind', 'defend', 'side', 'p'); end if;
  if pick_f->>'type' = 'defend' then guard_f := true; ev := ev || jsonb_build_object('kind', 'defend', 'side', 'f'); end if;

  lead := greatest(-0.4, least(0.4, ((you->>'spd')::numeric - (foe->>'spd')::numeric) / (r->>'spd_div')::numeric));
  ord := case when random() < 0.5 + lead then array['p','f'] else array['f','p'] end;

  foreach side in array ord loop
    if side = 'p' then
      if pick_p->>'type' <> 'move' or (you->>'hp')::int <= 0 or (foe->>'hp')::int <= 0 then continue; end if;
      k := (pick_p->>'slot')::int;
      you := jsonb_set(you, '{energy}', to_jsonb((you->>'energy')::int - (r->'cost'->>k)::int));
      hit := public.wp_tb_damage(you, foe, k);
      dmg := (hit->>'dmg')::int; if guard_f then dmg := greatest(1, round(dmg * c_guard)); end if;
      foe := jsonb_set(foe, '{hp}', to_jsonb(greatest(0, (foe->>'hp')::int - dmg)));
      ev := ev || (hit || jsonb_build_object('kind', 'move', 'side', 'p', 'slot', k, 'dmg', dmg, 'guarded', guard_f,
                                              'hp', (foe->>'hp')::int, 'fainted', (foe->>'hp')::int = 0));
    else
      if pick_f->>'type' <> 'move' or (foe->>'hp')::int <= 0 or (you->>'hp')::int <= 0 then continue; end if;
      k := (pick_f->>'slot')::int;
      foe := jsonb_set(foe, '{energy}', to_jsonb((foe->>'energy')::int - (r->'cost'->>k)::int));
      hit := public.wp_tb_damage(foe, you, k);
      dmg := (hit->>'dmg')::int; if guard_p then dmg := greatest(1, round(dmg * c_guard)); end if;
      you := jsonb_set(you, '{hp}', to_jsonb(greatest(0, (you->>'hp')::int - dmg)));
      ev := ev || (hit || jsonb_build_object('kind', 'move', 'side', 'f', 'slot', k, 'dmg', dmg, 'guarded', guard_p,
                                              'hp', (you->>'hp')::int, 'fainted', (you->>'hp')::int = 0));
    end if;
  end loop;

  -- energia: +1 por rodada, +1 para quem defendeu; g marca quem defendeu (não pode repetir na rodada seguinte)
  you := jsonb_set(you, '{energy}', to_jsonb(least(c_max_e, (you->>'energy')::int + c_regen + case when guard_p then c_guard_e else 0 end)));
  foe := jsonb_set(foe, '{energy}', to_jsonb(least(c_max_e, (foe->>'energy')::int + c_regen + case when guard_f then c_guard_e else 0 end)));
  you := jsonb_set(you, '{g}', to_jsonb(guard_p));
  foe := jsonb_set(foe, '{g}', to_jsonb(guard_f));

  -- quem derruba um rival recupera 20% da vida (se ainda houver rival para enfrentar)
  if (foe->>'hp')::int = 0 and (you->>'hp')::int > 0 and fi + 1 < jsonb_array_length(st->'foes') then
    heal := least((you->>'max')::int - (you->>'hp')::int, round((you->>'max')::int * (r->>'heal')::numeric));
    if heal > 0 then
      you := jsonb_set(you, '{hp}', to_jsonb((you->>'hp')::int + heal));
      ev := ev || jsonb_build_object('kind', 'heal', 'side', 'p', 'hp', (you->>'hp')::int, 'amount', heal);
    end if;
  end if;

  st := jsonb_set(st, array['team', pi_::text], you);
  st := jsonb_set(st, array['foes', fi::text], foe);

  -- quem caiu: entra o próximo vivo; sem ninguém, acabou
  if (foe->>'hp')::int = 0 then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'foes') with ordinality x(f, idx) where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'p';
    else
      st := jsonb_set(jsonb_set(st, '{f}', to_jsonb(k)), array['foes', k::text, 'g'], 'false'::jsonb);
      ev := ev || jsonb_build_object('kind', 'enter', 'side', 'f', 'index', k);
    end if;
  end if;
  if (you->>'hp')::int = 0 and v_winner is null then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'team') with ordinality x(f, idx) where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'f';
    else
      st := jsonb_set(jsonb_set(st, '{p}', to_jsonb(k)), array['team', k::text, 'g'], 'false'::jsonb);
      ev := ev || jsonb_build_object('kind', 'enter', 'side', 'p', 'index', k);
    end if;
  end if;

  -- salvaguarda: luta longa demais termina por vida restante (%)
  if v_winner is null and (st->>'rounds')::int >= (r->>'max_rounds')::int then
    v_winner := case when
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'team') t) >=
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'foes') t) then 'p' else 'f' end;
  end if;
  if v_winner is not null then ev := ev || jsonb_build_object('kind', 'end', 'winner', v_winner); end if;

  return jsonb_build_object('state', st, 'events', ev, 'rival_pick', pick_f, 'winner', v_winner);
end; $$;

-- números que a tela mostra (sem a tabela do rival)
create or replace function public.wp_tb_view(p_s public.wild_battle_sessions)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('session_id', p_s.id, 'format', p_s.format, 'status', p_s.status, 'winner', p_s.winner,
    'p', p_s.state->'p', 'f', p_s.state->'f', 'rounds', p_s.state->'rounds',
    'team', p_s.state->'team', 'foes', p_s.state->'foes',
    'moves', (select jsonb_object_agg(c.atk, to_jsonb(c.moves)) from public.wild_type_chart c),
    'rules', public.wp_tb_rules() - 'ai_kill' - 'ai_naive' - 'ai_table',
    'expires_at', p_s.expires_at);
$$;

create or replace function public.wp_solo_view(p_s public.wild_solo_sessions)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('session_id', p_s.id, 'city', p_s.city, 'stage', p_s.stage, 'status', p_s.status,
    'winner', p_s.winner, 'p', p_s.state->'p', 'f', p_s.state->'f', 'rounds', p_s.state->'rounds',
    'team', p_s.state->'team', 'foes', p_s.state->'foes',
    'moves', (select jsonb_object_agg(c.atk, to_jsonb(c.moves)) from public.wild_type_chart c),
    'rules', public.wp_tb_rules() - 'ai_kill' - 'ai_naive' - 'ai_table',
    'expires_at', p_s.expires_at, 'result', p_s.result);
$$;

revoke all on function public.wp_tb_rules()                           from public, anon, authenticated;
revoke all on function public.wp_tb_damage(jsonb, jsonb, int)         from public, anon, authenticated;
revoke all on function public.wp_tb_expected(jsonb, jsonb, int)       from public, anon, authenticated;
revoke all on function public.wp_tb_kill_move(jsonb, jsonb)           from public, anon, authenticated;
revoke all on function public.wp_tb_ai(jsonb, jsonb, numeric)         from public, anon, authenticated;
revoke all on function public.wp_tb_rival_choose(jsonb, jsonb)        from public, anon, authenticated;
revoke all on function public.wp_solo_rival_choose(jsonb, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.wp_tb_fighter(uuid)                     from public, anon, authenticated;
revoke all on function public.wp_solo_foe(int, int)                   from public, anon, authenticated;
revoke all on function public.wp_tb_round(jsonb, jsonb)               from public, anon, authenticated;
revoke all on function public.wp_tb_view(public.wild_battle_sessions) from public, anon, authenticated;
revoke all on function public.wp_solo_view(public.wild_solo_sessions) from public, anon, authenticated;

-- ── PARTE 3: funções que o site chama ─────────────────────────────────
create or replace function public.battle_turn(p_session uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_s      public.wild_battle_sessions;
  v_r      jsonb;
  v_fin    jsonb;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_s from public.wild_battle_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or v_s.status <> 'fight' then raise exception 'Essa batalha não está em andamento.'; end if;
  if v_s.expires_at < now() then
    v_fin := public.wp_tb_finish(v_s.id, 'f');
    return jsonb_build_object('events', jsonb_build_array(jsonb_build_object('kind', 'timeout')), 'result', v_fin)
           || public.wp_tb_view((select s from public.wild_battle_sessions s where s.id = p_session));
  end if;

  v_r := public.wp_tb_round(v_s.state, p_action);
  update public.wild_battle_sessions set state = v_r->'state', updated_at = now() where id = v_s.id returning * into v_s;
  if v_r->>'winner' is not null then
    v_fin := public.wp_tb_finish(v_s.id, v_r->>'winner');
    select * into v_s from public.wild_battle_sessions where id = p_session;
  end if;
  return public.wp_tb_view(v_s) || jsonb_build_object('events', v_r->'events', 'rival_pick', v_r->'rival_pick', 'result', v_fin);
end; $$;
revoke all on function public.battle_turn(uuid, jsonb) from public, anon;
grant execute on function public.battle_turn(uuid, jsonb) to authenticated;

create or replace function public.solo_turn(p_session uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_s      public.wild_solo_sessions;
  v_r      jsonb;
  v_fin    jsonb;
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

  v_r := public.wp_tb_round(v_s.state, p_action);
  update public.wild_solo_sessions set state = v_r->'state', updated_at = now() where id = v_s.id returning * into v_s;
  if v_r->>'winner' is not null then
    v_fin := public.wp_solo_finish(v_s.id, v_r->>'winner');
    select * into v_s from public.wild_solo_sessions where id = p_session;
  end if;
  return public.wp_solo_view(v_s) || jsonb_build_object('events', v_r->'events', 'rival_pick', v_r->'rival_pick', 'result', v_fin);
end; $$;
revoke all on function public.solo_turn(uuid, jsonb) from public, anon;
grant execute on function public.solo_turn(uuid, jsonb) to authenticated;

-- 3x3: ordem dos 3 (como antes). 1x1: a 1ª posição é quem entra (Principal ou um da Equipe); o resto é ignorado,
-- então o navegador antigo, que manda [0,1,2] no "Manter a ordem", entra com o Principal.
create or replace function public.battle_set_order(p_session uuid, p_order int[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_s    public.wild_battle_sessions;
  v_team jsonb := '[]'::jsonb;
  v_n    int;
  i      int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_s from public.wild_battle_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or v_s.status <> 'order' then raise exception 'Essa batalha já começou ou terminou.'; end if;
  if v_s.expires_at < now() then perform public.wp_tb_finish(v_s.id, 'f'); raise exception 'O tempo da batalha acabou.'; end if;
  v_n := jsonb_array_length(v_s.state->'team');
  if v_s.format = '1x1' then
    if p_order is null or coalesce(array_length(p_order, 1), 0) not between 1 and v_n
       or p_order[1] is null or p_order[1] not between 0 and v_n - 1 then
      raise exception 'Escolha inválida.';
    end if;
    v_team := jsonb_build_array(v_s.state->'team'->p_order[1]);
  else
    if p_order is null or array_length(p_order, 1) <> 3
       or (select count(distinct x) from unnest(p_order) x where x between 0 and 2) <> 3 then
      raise exception 'Ordem inválida.';
    end if;
    for i in 1..3 loop v_team := v_team || jsonb_build_array(v_s.state->'team'->p_order[i]); end loop;
  end if;
  update public.wild_battle_sessions set status = 'fight', state = jsonb_set(state, '{team}', v_team), updated_at = now()
   where id = v_s.id returning * into v_s;
  return public.wp_tb_view(v_s);
end; $$;
revoke all on function public.battle_set_order(uuid, int[]) from public, anon;
grant execute on function public.battle_set_order(uuid, int[]) to authenticated;

-- battle_start: no 1x1 leva também a Equipe para a escolha (por âncora; o resto da função fica como está)
do $do$
declare
  d  text := pg_get_functiondef('public.battle_start()'::regprocedure);
  a1 text := $a$    v_team := jsonb_build_array(v_f);
    v_f := wp_tb_fighter(v_opp.principal_id);$a$;
  n1 text := $a$    v_team := jsonb_build_array(v_f);
    -- balanço 23/12/2026: no 1x1, depois de ver o rival, o jogador escolhe quem entra (Principal ou um da Equipe)
    for i in 1..coalesce(array_length(v_me.team_ids, 1), 0) loop
      continue when v_me.team_ids[i] is null or v_me.team_ids[i] = v_me.principal_id;
      v_f := wp_tb_fighter(v_me.team_ids[i]);
      if v_f is not null then v_team := v_team || jsonb_build_array(v_f); end if;
    end loop;
    v_f := wp_tb_fighter(v_opp.principal_id);$a$;
  a2 text := $a$case when v_format = '3x3' then 'order' else 'fight' end$a$;
  n2 text := $a$case when jsonb_array_length(v_team) > 1 then 'order' else 'fight' end$a$;
begin
  if position('balanço 23/12/2026: no 1x1' in d) > 0 then
    raise notice 'battle_start: escolha no 1x1 já aplicada';
    return;
  end if;
  if position(a1 in d) = 0 then raise exception 'battle_start mudou: âncora do 1x1 não encontrada (nada foi alterado).'; end if;
  if position(a2 in d) = 0 then raise exception 'battle_start mudou: âncora do status não encontrada (nada foi alterado).'; end if;
  execute replace(replace(d, a1, n1), a2, n2);
end $do$;

-- ── PARTE 4: modo solo — níveis dos rivais para as regras novas ────────
-- Gerado por: node scripts/wild_solo_etapas.js --sql-update (AJUSTE achado por node scripts/wild_solo_calibrar.js
-- --ajustar). Só a coluna foes; nome, esperteza e prêmio ficam como estão. Valores absolutos: rodar de novo não soma.
update public.wild_solo_stages set foes = '[{"dex":16,"level":38}]'::jsonb where city = 1 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":19,"level":42}]'::jsonb where city = 1 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":10,"level":45}]'::jsonb where city = 1 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":21,"level":46}]'::jsonb where city = 1 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":13,"level":46},{"dex":41,"level":46}]'::jsonb where city = 1 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":32,"level":48},{"dex":29,"level":48}]'::jsonb where city = 1 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":27,"level":50},{"dex":56,"level":50}]'::jsonb where city = 1 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":74,"level":49},{"dex":17,"level":49},{"dex":46,"level":49}]'::jsonb where city = 1 and stage = 8;
update public.wild_solo_stages set foes = '[{"dex":35,"level":43},{"dex":74,"level":43},{"dex":41,"level":43}]'::jsonb where city = 1 and stage = 9;
update public.wild_solo_stages set foes = '[{"dex":27,"level":53},{"dex":50,"level":53},{"dex":74,"level":53}]'::jsonb where city = 1 and stage = 10;
update public.wild_solo_stages set foes = '[{"dex":74,"level":54},{"dex":75,"level":56},{"dex":95,"level":59}]'::jsonb where city = 1 and stage = 11;
update public.wild_solo_stages set foes = '[{"dex":10,"level":55},{"dex":13,"level":55}]'::jsonb where city = 2 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":43,"level":56},{"dex":69,"level":56}]'::jsonb where city = 2 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":63,"level":57},{"dex":56,"level":57}]'::jsonb where city = 2 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":54,"level":58},{"dex":118,"level":58},{"dex":98,"level":58}]'::jsonb where city = 2 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":72,"level":53},{"dex":116,"level":53},{"dex":79,"level":53}]'::jsonb where city = 2 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":55,"level":60},{"dex":117,"level":60},{"dex":61,"level":60}]'::jsonb where city = 2 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":120,"level":60},{"dex":117,"level":62},{"dex":121,"level":64}]'::jsonb where city = 2 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":21,"level":60},{"dex":23,"level":60}]'::jsonb where city = 3 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":27,"level":61},{"dex":50,"level":61}]'::jsonb where city = 3 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":96,"level":62},{"dex":66,"level":62}]'::jsonb where city = 3 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":100,"level":61},{"dex":81,"level":61},{"dex":25,"level":61}]'::jsonb where city = 3 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":83,"level":63},{"dex":20,"level":63},{"dex":22,"level":63}]'::jsonb where city = 3 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":82,"level":60},{"dex":101,"level":60},{"dex":125,"level":60}]'::jsonb where city = 3 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":100,"level":60},{"dex":25,"level":62},{"dex":26,"level":64}]'::jsonb where city = 3 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":52,"level":63},{"dex":58,"level":63}]'::jsonb where city = 4 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":37,"level":64},{"dex":77,"level":64}]'::jsonb where city = 4 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":88,"level":65},{"dex":109,"level":65}]'::jsonb where city = 4 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":44,"level":66},{"dex":70,"level":66},{"dex":102,"level":66}]'::jsonb where city = 4 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":114,"level":64},{"dex":47,"level":64},{"dex":49,"level":64}]'::jsonb where city = 4 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":36,"level":70},{"dex":40,"level":70},{"dex":108,"level":70}]'::jsonb where city = 4 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":71,"level":70},{"dex":114,"level":72},{"dex":45,"level":74}]'::jsonb where city = 4 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":48,"level":66},{"dex":46,"level":66}]'::jsonb where city = 5 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":33,"level":67},{"dex":30,"level":67}]'::jsonb where city = 5 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":84,"level":68},{"dex":111,"level":68}]'::jsonb where city = 5 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":102,"level":61},{"dex":115,"level":61},{"dex":128,"level":61}]'::jsonb where city = 5 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":24,"level":64},{"dex":42,"level":64},{"dex":89,"level":64}]'::jsonb where city = 5 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":123,"level":71},{"dex":127,"level":71},{"dex":49,"level":71}]'::jsonb where city = 5 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":109,"level":65},{"dex":89,"level":67},{"dex":110,"level":69}]'::jsonb where city = 5 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":67,"level":69},{"dex":57,"level":69}]'::jsonb where city = 6 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":106,"level":70},{"dex":107,"level":70}]'::jsonb where city = 6 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":93,"level":71},{"dex":97,"level":71}]'::jsonb where city = 6 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":64,"level":66},{"dex":122,"level":66},{"dex":124,"level":66}]'::jsonb where city = 6 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":80,"level":68},{"dex":103,"level":68},{"dex":94,"level":68}]'::jsonb where city = 6 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":68,"level":69},{"dex":62,"level":69},{"dex":57,"level":69}]'::jsonb where city = 6 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":64,"level":73},{"dex":122,"level":75},{"dex":65,"level":77}]'::jsonb where city = 6 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":86,"level":72},{"dex":90,"level":72}]'::jsonb where city = 7 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":73,"level":73},{"dex":99,"level":73}]'::jsonb where city = 7 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":126,"level":74},{"dex":78,"level":74}]'::jsonb where city = 7 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":38,"level":75},{"dex":5,"level":75},{"dex":136,"level":75}]'::jsonb where city = 7 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":137,"level":78},{"dex":138,"level":78},{"dex":140,"level":78}]'::jsonb where city = 7 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":139,"level":81},{"dex":141,"level":81},{"dex":142,"level":81}]'::jsonb where city = 7 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":38,"level":76},{"dex":78,"level":78},{"dex":59,"level":80}]'::jsonb where city = 7 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":51,"level":75},{"dex":28,"level":75}]'::jsonb where city = 8 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":105,"level":76},{"dex":75,"level":76}]'::jsonb where city = 8 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":31,"level":77},{"dex":34,"level":77}]'::jsonb where city = 8 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":111,"level":78},{"dex":95,"level":78},{"dex":104,"level":78}]'::jsonb where city = 8 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":53,"level":85},{"dex":76,"level":85},{"dex":57,"level":85}]'::jsonb where city = 8 and stage = 5;
update public.wild_solo_stages set foes = '[{"dex":112,"level":80},{"dex":128,"level":80},{"dex":115,"level":80}]'::jsonb where city = 8 and stage = 6;
update public.wild_solo_stages set foes = '[{"dex":51,"level":79},{"dex":34,"level":81},{"dex":112,"level":84}]'::jsonb where city = 8 and stage = 7;
update public.wild_solo_stages set foes = '[{"dex":87,"level":88},{"dex":91,"level":89},{"dex":131,"level":91}]'::jsonb where city = 9 and stage = 1;
update public.wild_solo_stages set foes = '[{"dex":95,"level":82},{"dex":107,"level":83},{"dex":68,"level":85}]'::jsonb where city = 9 and stage = 2;
update public.wild_solo_stages set foes = '[{"dex":42,"level":90},{"dex":24,"level":91},{"dex":94,"level":93}]'::jsonb where city = 9 and stage = 3;
update public.wild_solo_stages set foes = '[{"dex":130,"level":86},{"dex":148,"level":87},{"dex":149,"level":90}]'::jsonb where city = 9 and stage = 4;
update public.wild_solo_stages set foes = '[{"dex":18,"level":88},{"dex":65,"level":89},{"dex":112,"level":90},{"ace":true,"level":92}]'::jsonb where city = 9 and stage = 5;
