-- 23/12/2026 — Itens 10 e 11: batalha entre treinadores por turnos, com escolhas, e equipe do rival à vista
-- Rodar DEPOIS de correcoes_minigame_23dez2026.sql (itens 1 a 8) e de batalha_tipos_item9_23dez2026.sql (item 9).
-- Numa transação; pode rodar de novo.
--
-- Como funciona:
--  • battle_start(): sorteia o rival (força parecida, como antes) e o formato (1x1 ou 3x3), conta a batalha no
--    limite do dia e devolve as DUAS equipes, com tipos e stats (item 11: você vê o rival antes de lutar).
--  • battle_set_order(sessão, ordem): no 3x3, você escolhe a ordem da sua equipe antes de começar.
--  • battle_turn(sessão, ação): a cada rodada você escolhe golpe fraco, médio ou forte (pagos com energia),
--    defender ou trocar de Pokémon. O rival não está online: a equipe dele é jogada pelo servidor.
--    O servidor guarda a luta e resolve cada turno; o navegador só mostra. Ninguém forja vitória.
--  • battle_forfeit(sessão): desistir conta como derrota. Começar outra batalha com uma aberta também.
-- Regras (motor do modo solo, wild_solo.js, com a força de tipo do item 9):
--  golpes 20 / 32 / 55 de poder, custam 0 / 1 / 3 de energia; energia começa em 1, +1 por rodada, +1 a mais
--  para quem defendeu, máximo 5. Defender corta o dano pela metade. Vida = 100 + HP × 0,8.
--  Dano = poder × (0,75 + Ataque/200) × (1 − (Defesa do alvo − 50)/300) × tipo (1,5 / 1 / 0,67) × variação ±15%
--  × crítico (×1,5, chance Crítico ÷ 250). Quem tem mais Agilidade tende a bater primeiro.
--  Trocar gasta a rodada: o rival ataca quem entrou. Quem derruba um rival recupera 20% da vida.
--  XP e ranking: iguais aos itens 1 a 8 (25 XP por vitória, até 10 por dia; derrota sem XP; só conta quem atacou).

begin;

-- nomes dos golpes de cada tipo (os mesmos do modo solo)
alter table public.wild_type_chart add column if not exists moves text[];
update public.wild_type_chart c set moves = v.m
  from (values
    ('n', array['Tapa','Investida','Fúria Total']), ('f', array['Faísca','Labareda','Incêndio']),
    ('w', array['Respingo','Jato','Maré Cheia']), ('e', array['Estalo','Descarga','Tempestade']),
    ('g', array['Folha Cortante','Chuva de Folhas','Floresta Viva']), ('i', array['Geada','Estaca de Gelo','Nevasca']),
    ('l', array['Soco Ligeiro','Golpe Duplo','Punho de Ferro']), ('p', array['Picada','Névoa Tóxica','Maré Venenosa']),
    ('t', array['Punhado de Areia','Tremor','Fenda']), ('v', array['Bicada','Rajada','Ciclone']),
    ('y', array['Pulso Mental','Onda Mental','Colapso Mental']), ('b', array['Mordiscada','Enxame','Praga']),
    ('r', array['Pedregulho','Deslizamento','Avalanche']), ('h', array['Arrepio','Sombra','Pesadelo']),
    ('d', array['Sopro','Garra Antiga','Fúria do Dragão'])
  ) as v(t, m)
 where c.atk = v.t;

create table if not exists public.wild_battle_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  opp_user_id  uuid not null,
  format       text not null,
  status       text not null default 'order' check (status in ('order','fight','done')),
  state        jsonb not null,
  winner       text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '15 minutes'
);
create index if not exists wild_battle_sessions_user_idx on public.wild_battle_sessions (user_id, created_at desc);
alter table public.wild_battle_sessions enable row level security;
revoke all on public.wild_battle_sessions from anon, authenticated;   -- só pelas funções abaixo

-- um lutador a partir de um indivíduo da mochila
create or replace function public.wp_tb_fighter(p_id uuid)
returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', b.id, 'dex', b.dex, 'slug', b.pokemon_slug, 'name', coalesce(nullif(b.nickname, ''), s.name), 'species', s.name,
    'rarity', b.rarity, 'types', coalesce(s.types, 'n'),
    'slots', jsonb_build_array(left(coalesce(s.types, 'n'), 1),
                               coalesce(nullif(substr(coalesce(s.types, 'n'), 2, 1), ''), left(coalesce(s.types, 'n'), 1)),
                               left(coalesce(s.types, 'n'), 1)),
    'hpstat', b.hp, 'atk', b.atk, 'def', b.def, 'spd', b.spd, 'crit', b.crit,
    'max', round(100 + b.hp * 0.8), 'hp', round(100 + b.hp * 0.8), 'energy', 1)
  from public.wild_backpack b left join public.wild_species s on s.slug = b.pokemon_slug
  where b.id = p_id;
$$;

-- dano de um golpe (motor do modo solo; tipo com a força do item 9)
create or replace function public.wp_tb_damage(p_att jsonb, p_tgt jsonb, p_slot int)
returns jsonb
language plpgsql volatile
set search_path = public
as $$
declare
  c_power numeric[] := array[20, 32, 55];
  v_type  text := p_att->'slots'->>p_slot;
  v_mult  numeric := public.wp_type_mult(v_type, p_tgt->>'types');
  v_crit  boolean := random() < (p_att->>'crit')::numeric / 250.0;
  v_dmg   numeric;
begin
  v_dmg := c_power[p_slot + 1] * (0.75 + (p_att->>'atk')::numeric / 200) * (1 - ((p_tgt->>'def')::numeric - 50) / 300)
           * v_mult * (0.85 + random() * 0.30) * (case when v_crit then 1.5 else 1 end);
  return jsonb_build_object('type', v_type, 'mult', v_mult, 'crit', v_crit, 'dmg', greatest(1, round(v_dmg)),
    'name', (select c.moves[p_slot + 1] from public.wild_type_chart c where c.atk = v_type));
end;
$$;

-- jogada do rival (como rivalChoose do modo solo, com esperteza média)
create or replace function public.wp_tb_rival_choose(p_me jsonb, p_you jsonb)
returns jsonb
language plpgsql volatile
set search_path = public
as $$
declare
  c_smart constant numeric := 0.5;
  v_e  int := (p_me->>'energy')::int;
  v1 numeric; v0 numeric;
begin
  if (p_you->>'energy')::int >= 3 and random() < 0.1 + c_smart * 0.25 then return jsonb_build_object('type', 'defend'); end if;
  if v_e >= 3 and random() < 0.75 then return jsonb_build_object('type', 'move', 'slot', 2); end if;
  v0 := 20 * public.wp_type_mult(p_me->'slots'->>0, p_you->>'types');
  v1 := 32 * public.wp_type_mult(p_me->'slots'->>1, p_you->>'types');
  if v_e >= 1 and random() < 0.3 + c_smart * 0.2 and v1 > v0 then return jsonb_build_object('type', 'move', 'slot', 1); end if;
  return jsonb_build_object('type', 'move', 'slot', 0);
end;
$$;

-- encerra a batalha: retrospecto, registro, XP e conquistas (regras dos itens 2 a 4)
create or replace function public.wp_tb_finish(p_session uuid, p_winner text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_paid_wins constant int := 10;
  c_win_xp    constant int := 25;
  v_s       public.wild_battle_sessions;
  v_paid    int;
  v_xp      int := 0;
  v_me_wins int;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo';
begin
  update public.wild_battle_sessions set status = 'done', winner = p_winner, updated_at = now()
   where id = p_session and status <> 'done' returning * into v_s;
  if not found then return null; end if;

  select count(*) into v_paid from public.wild_battle_log
   where attacker_id = v_s.user_id and winner_id = v_s.user_id and created_at >= v_day_start;

  if p_winner = 'p' then
    update public.wild_loadout set wins = wins + 1, updated_at = now() where user_id = v_s.user_id returning wins into v_me_wins;
    insert into public.wild_battle_log (winner_id, loser_id, format, attacker_id) values (v_s.user_id, v_s.opp_user_id, v_s.format, v_s.user_id);
    if v_paid < c_paid_wins then
      v_xp := c_win_xp;
      perform public.xp_award(v_s.user_id, 'wild_battle', gen_random_uuid()::text, c_win_xp);
    end if;
    perform public.xp_unlock_achievement(v_s.user_id, 'wild_battle_first_win');
    if v_me_wins >= 10 then perform public.xp_unlock_achievement(v_s.user_id, 'wild_battle_win_10'); end if;
    v_paid := v_paid + 1;
  else
    update public.wild_loadout set losses = losses + 1, updated_at = now() where user_id = v_s.user_id;
    insert into public.wild_battle_log (winner_id, loser_id, format, attacker_id) values (v_s.opp_user_id, v_s.user_id, v_s.format, v_s.user_id);
  end if;

  return jsonb_build_object('winner', p_winner, 'xp', v_xp, 'paid_wins_left', greatest(0, c_paid_wins - v_paid),
    'my_record', (select jsonb_build_object('wins', wins, 'losses', losses) from public.wild_loadout where user_id = v_s.user_id));
end;
$$;
revoke all on function public.wp_tb_finish(uuid, text) from public, anon, authenticated;

-- o que o navegador vê da luta (sem nada escondido além do que o rival vai jogar)
create or replace function public.wp_tb_view(p_s public.wild_battle_sessions)
returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object('session_id', p_s.id, 'format', p_s.format, 'status', p_s.status, 'winner', p_s.winner,
    'p', p_s.state->'p', 'f', p_s.state->'f', 'rounds', p_s.state->'rounds',
    'team', p_s.state->'team', 'foes', p_s.state->'foes',
    'moves', (select jsonb_object_agg(c.atk, to_jsonb(c.moves)) from public.wild_type_chart c),
    'expires_at', p_s.expires_at);
$$;
revoke all on function public.wp_tb_view(public.wild_battle_sessions) from public, anon, authenticated;

-- ── battle_start ───────────────────────────────────────────────────────────
create or replace function public.battle_start()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_daily_max constant int := 60;
  c_pool      constant int := 5;
  v_me     wild_loadout%rowtype;
  v_opp    wild_loadout%rowtype;
  v_day    wild_daily%rowtype;
  v_power  numeric;
  v_format text;
  v_team   jsonb := '[]'::jsonb;
  v_foes   jsonb := '[]'::jsonb;
  v_f      jsonb;
  v_old    record;
  v_s      public.wild_battle_sessions;
  i        int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;

  -- batalha aberta antes: conta como derrota (não dá pra fugir de uma luta perdida abrindo outra)
  for v_old in select id from public.wild_battle_sessions where user_id = auth.uid() and status <> 'done' loop
    perform public.wp_tb_finish(v_old.id, 'f');
  end loop;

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

  v_format := case when random() < 0.5 then '1x1' else '3x3' end;
  if v_format = '1x1' then
    v_f := wp_tb_fighter(v_me.principal_id);
    if v_f is null then raise exception 'Seu Pokémon Principal não existe mais na mochila — escolha de novo.'; end if;
    v_team := jsonb_build_array(v_f);
    v_f := wp_tb_fighter(v_opp.principal_id);
    if v_f is null then raise exception 'O rival sorteado mudou a equipe — tente de novo.'; end if;
    v_foes := jsonb_build_array(v_f);
  else
    for i in 1..3 loop
      v_f := wp_tb_fighter(v_me.team_ids[i]);
      if v_f is null then raise exception 'Algum Pokémon da sua Equipe não existe mais na mochila — revise sua equipe.'; end if;
      v_team := v_team || jsonb_build_array(v_f);
      v_f := wp_tb_fighter(v_opp.team_ids[i]);
      if v_f is null then raise exception 'O rival sorteado mudou a equipe — tente de novo.'; end if;
      v_foes := v_foes || jsonb_build_array(v_f);
    end loop;
  end if;

  update wild_daily set battles = battles + 1, updated_at = now() where user_id = auth.uid();

  insert into public.wild_battle_sessions (user_id, opp_user_id, format, status, state)
  values (auth.uid(), v_opp.user_id, v_format, case when v_format = '3x3' then 'order' else 'fight' end,
          jsonb_build_object('p', 0, 'f', 0, 'rounds', 0, 'team', v_team, 'foes', v_foes))
  returning * into v_s;

  return wp_tb_view(v_s) || jsonb_build_object('rival_name', coalesce(v_opp.display_name, 'Treinador Anônimo'));
end;
$$;
revoke all on function public.battle_start() from public, anon;
grant execute on function public.battle_start() to authenticated;

-- ── battle_set_order (3x3): ordem da sua equipe, ex.: {2,0,1} ───────────────────
create or replace function public.battle_set_order(p_session uuid, p_order int[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s    public.wild_battle_sessions;
  v_team jsonb := '[]'::jsonb;
  i      int;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_s from public.wild_battle_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or v_s.status <> 'order' then raise exception 'Essa batalha já começou ou terminou.'; end if;
  if v_s.expires_at < now() then perform public.wp_tb_finish(v_s.id, 'f'); raise exception 'O tempo da batalha acabou.'; end if;
  if p_order is null or array_length(p_order, 1) <> 3
     or (select count(distinct x) from unnest(p_order) x where x between 0 and 2) <> 3 then
    raise exception 'Ordem inválida.';
  end if;
  for i in 1..3 loop v_team := v_team || jsonb_build_array(v_s.state->'team'->p_order[i]); end loop;
  update public.wild_battle_sessions set status = 'fight', state = jsonb_set(state, '{team}', v_team), updated_at = now()
   where id = v_s.id returning * into v_s;
  return wp_tb_view(v_s);
end;
$$;
revoke all on function public.battle_set_order(uuid, int[]) from public, anon;
grant execute on function public.battle_set_order(uuid, int[]) to authenticated;

-- ── battle_turn: {"type":"move","slot":0..2} | {"type":"defend"} | {"type":"switch","index":n} ─────
create or replace function public.battle_turn(p_session uuid, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_cost   int[] := array[0, 1, 3];
  c_max_e  constant int := 5;
  c_rounds constant int := 60;
  v_s      public.wild_battle_sessions;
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
  select * into v_s from public.wild_battle_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or v_s.status <> 'fight' then raise exception 'Essa batalha não está em andamento.'; end if;
  if v_s.expires_at < now() then
    v_fin := public.wp_tb_finish(v_s.id, 'f');
    return jsonb_build_object('events', jsonb_build_array(jsonb_build_object('kind', 'timeout')), 'result', v_fin)
           || public.wp_tb_view((select s from public.wild_battle_sessions s where s.id = p_session));
  end if;

  st := v_s.state; pi_ := (st->>'p')::int; fi := (st->>'f')::int;
  you := st->'team'->pi_; foe := st->'foes'->fi;
  pick_p := p_action;

  -- validação da jogada
  if pick_p->>'type' = 'move' then
    k := (pick_p->>'slot')::int;
    if k is null or k not between 0 and 2 then raise exception 'Golpe inválido.'; end if;
    if (you->>'energy')::int < c_cost[k + 1] then raise exception 'Energia insuficiente para esse golpe.'; end if;
  elsif pick_p->>'type' = 'switch' then
    k := (pick_p->>'index')::int;
    if k is null or k = pi_ or k < 0 or k >= jsonb_array_length(st->'team') or (st->'team'->k->>'hp')::int <= 0 then
      raise exception 'Troca inválida.';
    end if;
  elsif pick_p->>'type' is distinct from 'defend' then
    raise exception 'Jogada inválida.';
  end if;

  pick_f := public.wp_tb_rival_choose(foe, you);
  st := jsonb_set(st, '{rounds}', to_jsonb((st->>'rounds')::int + 1));

  -- troca acontece antes de tudo: quem entra recebe o golpe do rival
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

  -- energia: +1 por rodada, +1 para quem defendeu
  you := jsonb_set(you, '{energy}', to_jsonb(least(c_max_e, (you->>'energy')::int + 1 + case when guard_p then 1 else 0 end)));
  foe := jsonb_set(foe, '{energy}', to_jsonb(least(c_max_e, (foe->>'energy')::int + 1 + case when guard_f then 1 else 0 end)));

  -- quem derruba um rival recupera 20% da vida (se ainda houver rival para enfrentar)
  if (foe->>'hp')::int = 0 and (you->>'hp')::int > 0 and fi + 1 < jsonb_array_length(st->'foes') then
    heal := least((you->>'max')::int - (you->>'hp')::int, round((you->>'max')::int * 0.2));
    if heal > 0 then
      you := jsonb_set(you, '{hp}', to_jsonb((you->>'hp')::int + heal));
      ev := ev || jsonb_build_object('kind', 'heal', 'side', 'p', 'hp', (you->>'hp')::int, 'amount', heal);
    end if;
  end if;

  st := jsonb_set(st, array['team', pi_::text], you);
  st := jsonb_set(st, array['foes', fi::text], foe);

  -- quem caiu: entra o próximo vivo; sem ninguém, acabou
  if (foe->>'hp')::int = 0 then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'foes') with ordinality x(f, idx)
     where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'p';
    else st := jsonb_set(st, '{f}', to_jsonb(k)); ev := ev || jsonb_build_object('kind', 'enter', 'side', 'f', 'index', k); end if;
  end if;
  if (you->>'hp')::int = 0 and v_winner is null then
    select min(x.idx - 1) into k from jsonb_array_elements(st->'team') with ordinality x(f, idx)
     where (x.f->>'hp')::int > 0;
    if k is null then v_winner := 'f';
    else st := jsonb_set(st, '{p}', to_jsonb(k)); ev := ev || jsonb_build_object('kind', 'enter', 'side', 'p', 'index', k); end if;
  end if;

  -- salvaguarda: luta longa demais termina por vida restante (%)
  if v_winner is null and (st->>'rounds')::int >= c_rounds then
    v_winner := case when
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'team') t) >=
      (select sum((t->>'hp')::numeric / (t->>'max')::numeric) from jsonb_array_elements(st->'foes') t) then 'p' else 'f' end;
  end if;

  update public.wild_battle_sessions set state = st, updated_at = now() where id = v_s.id returning * into v_s;
  if v_winner is not null then
    ev := ev || jsonb_build_object('kind', 'end', 'winner', v_winner);
    v_fin := public.wp_tb_finish(v_s.id, v_winner);
    select * into v_s from public.wild_battle_sessions where id = p_session;
  end if;

  return public.wp_tb_view(v_s) || jsonb_build_object('events', ev, 'rival_pick', pick_f, 'result', v_fin);
end;
$$;
revoke all on function public.battle_turn(uuid, jsonb) from public, anon;
grant execute on function public.battle_turn(uuid, jsonb) to authenticated;

-- ── battle_forfeit: desistir é derrota ───────────────────────────────────────
create or replace function public.battle_forfeit(p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_s public.wild_battle_sessions;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  select * into v_s from public.wild_battle_sessions where id = p_session and user_id = auth.uid() and status <> 'done';
  if not found then raise exception 'Essa batalha já terminou.'; end if;
  return jsonb_build_object('result', public.wp_tb_finish(v_s.id, 'f'));
end;
$$;
revoke all on function public.battle_forfeit(uuid) from public, anon;
grant execute on function public.battle_forfeit(uuid) to authenticated;

-- A batalha automática antiga (battle_random_opponent) para de funcionar: quem estiver com a página velha
-- aberta vê o aviso para atualizar, e o XP só sai pela batalha por turnos.
create or replace function public.battle_random_opponent()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'A batalha mudou: agora é por turnos. Atualize a página (Ctrl+F5) para jogar.';
end;
$$;

delete from public.wild_battle_sessions where created_at < now() - interval '7 days';

commit;
