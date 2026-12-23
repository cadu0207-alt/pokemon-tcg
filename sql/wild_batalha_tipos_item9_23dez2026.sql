-- 23/12/2026 — Item 9: tipos na batalha entre treinadores (mesma tabela do modo solo, wild_solo.js)
-- Rodar DEPOIS de correcoes_minigame_23dez2026.sql (itens 1 a 8). Numa transação; pode rodar de novo.
--
-- Cada Pokémon ataca com o melhor dos seus tipos contra o rival: o golpe vale 1,5× quando o rival é fraco a ele
-- e 0,67× quando o rival resiste (escolha do Eduardo, 23/12; o modo solo segue com 1,25× e 0,8×) (ex.: Fogo contra Planta, Inseto e Gelo bate mais forte; Água contra Fogo também).
-- O resto da fórmula fica igual: dano = (Ataque − metade da Defesa) × tipo, crítico ×1,5 com chance Crítico ÷ 250.
-- Tipos com uma letra, como em wild_solo.js: n Normal, f Fogo, w Água, e Elétrico, g Planta, i Gelo, l Lutador,
-- p Veneno, t Terra, v Voador, y Psíquico, b Inseto, r Pedra, h Fantasma, d Dragão.

begin;

alter table public.wild_species add column if not exists types text;
update public.wild_species s set types = v.t
  from (values (1,'gp'),(2,'gp'),(3,'gp'),(4,'f'),(5,'f'),(6,'fv'),(7,'w'),(8,'w'),(9,'w'),(10,'b'),(11,'b'),(12,'bv'),(13,'bp'),(14,'bp'),(15,'bp'),(16,'nv'),(17,'nv'),(18,'nv'),(19,'n'),(20,'n'),(21,'nv'),(22,'nv'),(23,'p'),(24,'p'),(25,'e'),(26,'e'),(27,'t'),(28,'t'),(29,'p'),(30,'p'),(31,'pt'),(32,'p'),(33,'p'),(34,'pt'),(35,'n'),(36,'n'),(37,'f'),(38,'f'),(39,'n'),(40,'n'),(41,'pv'),(42,'pv'),(43,'gp'),(44,'gp'),(45,'gp'),(46,'bg'),(47,'bg'),(48,'bp'),(49,'bp'),(50,'t'),(51,'t'),(52,'n'),(53,'n'),(54,'w'),(55,'w'),(56,'l'),(57,'l'),(58,'f'),(59,'f'),(60,'w'),(61,'w'),(62,'wl'),(63,'y'),(64,'y'),(65,'y'),(66,'l'),(67,'l'),(68,'l'),(69,'gp'),(70,'gp'),(71,'gp'),(72,'wp'),(73,'wp'),(74,'rt'),(75,'rt'),(76,'rt'),(77,'f'),(78,'f'),(79,'wy'),(80,'wy'),(81,'e'),(82,'e'),(83,'nv'),(84,'nv'),(85,'nv'),(86,'w'),(87,'wi'),(88,'p'),(89,'p'),(90,'w'),(91,'wi'),(92,'hp'),(93,'hp'),(94,'hp'),(95,'rt'),(96,'y'),(97,'y'),(98,'w'),(99,'w'),(100,'e'),(101,'e'),(102,'gy'),(103,'gy'),(104,'t'),(105,'t'),(106,'l'),(107,'l'),(108,'n'),(109,'p'),(110,'p'),(111,'tr'),(112,'tr'),(113,'n'),(114,'g'),(115,'n'),(116,'w'),(117,'w'),(118,'w'),(119,'w'),(120,'w'),(121,'wy'),(122,'y'),(123,'bv'),(124,'iy'),(125,'e'),(126,'f'),(127,'b'),(128,'n'),(129,'w'),(130,'wv'),(131,'wi'),(132,'n'),(133,'n'),(134,'w'),(135,'e'),(136,'f'),(137,'n'),(138,'rw'),(139,'rw'),(140,'rw'),(141,'rw'),(142,'rv'),(143,'n'),(144,'iv'),(145,'ev'),(146,'fv'),(147,'d'),(148,'d'),(149,'dv'),(150,'y'),(151,'y')) as v(dex, t)
 where s.dex = v.dex and s.types is distinct from v.t;

create table if not exists public.wild_type_chart (atk text primary key, strong text not null, weak text not null);
alter table public.wild_type_chart enable row level security;
drop policy if exists wild_type_chart_read on public.wild_type_chart;
create policy wild_type_chart_read on public.wild_type_chart for select using (true);
revoke all on public.wild_type_chart from anon, authenticated;
grant select on public.wild_type_chart to anon, authenticated;
insert into public.wild_type_chart (atk, strong, weak) values ('n','','rh'),('f','gib','fwrd'),('w','ftr','wgd'),('e','wv','egdt'),('g','wtr','fgpvbd'),('i','gtvd','wif'),('l','nir','pvybh'),('p','g','ptrh'),('t','fepr','gbv'),('v','glb','er'),('y','lp','y'),('b','gy','flpvh'),('r','fivb','lt'),('h','hy','n'),('d','d','')
on conflict (atk) do update set strong = excluded.strong, weak = excluded.weak;

-- multiplicador de um tipo de golpe contra os tipos do alvo (igual a multiplier() do modo solo)
create or replace function public.wp_type_mult(p_move text, p_target text)
returns numeric
language sql stable
set search_path = public
as $$
  select case when sc > 0 then 1.5 when sc < 0 then 0.67 else 1.0 end
  from (
    select coalesce(sum((position(t in c.strong) > 0)::int - (position(t in c.weak) > 0)::int), 0) as sc
    from public.wild_type_chart c, regexp_split_to_table(coalesce(p_target, ''), '') t
    where c.atk = p_move and t <> ''
  ) x;
$$;

-- melhor tipo do atacante contra o alvo: devolve {type, mult}
create or replace function public.wp_best_type(p_attacker text, p_target text)
returns jsonb
language sql stable
set search_path = public
as $$
  select coalesce((
    select jsonb_build_object('type', m, 'mult', public.wp_type_mult(m, p_target))
      from regexp_split_to_table(coalesce(p_attacker, ''), '') m
     where m <> ''
     order by public.wp_type_mult(m, p_target) desc, position(m in p_attacker)
     limit 1), jsonb_build_object('type', null, 'mult', 1.0));
$$;
revoke all on function public.wp_type_mult(text, text) from public, anon, authenticated;
revoke all on function public.wp_best_type(text, text) from public, anon, authenticated;

-- duelo com tipo (base: wild_battle_setup.sql)
create or replace function public.wp_battle_duel(p_a jsonb, p_b jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  a_hp   numeric := (p_a->>'hp')::numeric * 3;
  b_hp   numeric := (p_b->>'hp')::numeric * 3;
  a_atk  numeric := (p_a->>'atk')::numeric;
  b_atk  numeric := (p_b->>'atk')::numeric;
  a_def  numeric := (p_a->>'def')::numeric;
  b_def  numeric := (p_b->>'def')::numeric;
  a_spd  numeric := (p_a->>'spd')::numeric;
  b_spd  numeric := (p_b->>'spd')::numeric;
  a_crit numeric := (p_a->>'crit')::numeric;
  b_crit numeric := (p_b->>'crit')::numeric;
  a_best jsonb := public.wp_best_type(p_a->>'types', p_b->>'types');
  b_best jsonb := public.wp_best_type(p_b->>'types', p_a->>'types');
  a_mult numeric := coalesce((a_best->>'mult')::numeric, 1);
  b_mult numeric := coalesce((b_best->>'mult')::numeric, 1);
  first_is_a boolean;
  v_log  jsonb := '[]'::jsonb;
  dmg    numeric;
  is_crit boolean;
  v_round int := 0;
  winner text;
  side   text;
begin
  first_is_a := (a_spd > b_spd) or (a_spd = b_spd and random() < 0.5);

  loop
    v_round := v_round + 1;
    foreach side in array (case when first_is_a then array['a','b'] else array['b','a'] end) loop
      if side = 'a' then
        is_crit := random() < (a_crit / 250.0);
        dmg := greatest(1, round((a_atk - b_def * 0.5) * a_mult));
        if is_crit then dmg := round(dmg * 1.5); end if;
        b_hp := b_hp - dmg;
        v_log := v_log || jsonb_build_object('side', 'a', 'dmg', dmg, 'crit', is_crit, 'mult', a_mult, 'hp_b', greatest(b_hp, 0));
        if b_hp <= 0 then winner := 'a'; exit; end if;
      else
        is_crit := random() < (b_crit / 250.0);
        dmg := greatest(1, round((b_atk - a_def * 0.5) * b_mult));
        if is_crit then dmg := round(dmg * 1.5); end if;
        a_hp := a_hp - dmg;
        v_log := v_log || jsonb_build_object('side', 'b', 'dmg', dmg, 'crit', is_crit, 'mult', b_mult, 'hp_a', greatest(a_hp, 0));
        if a_hp <= 0 then winner := 'b'; exit; end if;
      end if;
    end loop;
    exit when winner is not null;

    if v_round >= 30 then -- salvaguarda
      winner := case when a_hp >= b_hp then 'a' else 'b' end;
      exit;
    end if;
  end loop;

  return jsonb_build_object('winner', winner, 'log', v_log, 'rounds', v_round,
                            'a_type', a_best->>'type', 'a_mult', a_mult, 'b_type', b_best->>'type', 'b_mult', b_mult);
end;
$$;
revoke execute on function public.wp_battle_duel(jsonb, jsonb) from public;

-- batalha: cada Pokémon leva os seus tipos para o duelo (base: itens 1 a 8)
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
    select jsonb_build_object('dex', bp.dex, 'slug', bp.pokemon_slug, 'hp', bp.hp, 'atk', bp.atk, 'def', bp.def, 'spd', bp.spd, 'crit', bp.crit, 'types', sp.types)
    into v_a_mon from wild_backpack bp left join wild_species sp on sp.slug = bp.pokemon_slug where bp.id = v_me.principal_id;
    select jsonb_build_object('dex', bp.dex, 'slug', bp.pokemon_slug, 'hp', bp.hp, 'atk', bp.atk, 'def', bp.def, 'spd', bp.spd, 'crit', bp.crit, 'types', sp.types)
    into v_b_mon from wild_backpack bp left join wild_species sp on sp.slug = bp.pokemon_slug where bp.id = v_opp.principal_id;

    if v_a_mon is null or v_b_mon is null then
      raise exception 'Seu Pokémon Principal não existe mais na mochila — escolha de novo.';
    end if;

    v_duel := wp_battle_duel(v_a_mon, v_b_mon);
    v_duels := jsonb_build_array(jsonb_build_object('a', v_a_mon, 'b', v_b_mon, 'result', v_duel));
    v_overall := v_duel->>'winner';
  else
    for i in 1..3 loop
      select jsonb_build_object('dex', bp.dex, 'slug', bp.pokemon_slug, 'hp', bp.hp, 'atk', bp.atk, 'def', bp.def, 'spd', bp.spd, 'crit', bp.crit, 'types', sp.types)
      into v_a_mon from wild_backpack bp left join wild_species sp on sp.slug = bp.pokemon_slug where bp.id = v_me.team_ids[i];
      select jsonb_build_object('dex', bp.dex, 'slug', bp.pokemon_slug, 'hp', bp.hp, 'atk', bp.atk, 'def', bp.def, 'spd', bp.spd, 'crit', bp.crit, 'types', sp.types)
      into v_b_mon from wild_backpack bp left join wild_species sp on sp.slug = bp.pokemon_slug where bp.id = v_opp.team_ids[i];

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

commit;
