-- =====================================================================
-- Minigame item 14 (23/12/2026): Missões diárias e semanais pagas em bolas
--   * 3 missões por dia (virada à meia-noite de Brasília) e 2 por semana (virada na segunda 00:00 de Brasília).
--   * As mesmas para todo mundo: o sorteio é pela data (md5 da data + código), 1 missão por família.
--   * Progresso contado no servidor por gatilhos nas tabelas que as ações já gravam
--     (wild_catches, wild_battle_sessions, wild_backpack, wild_training_log) — catch_wild_pokemon não muda.
--   * Só conta o que o próprio jogador logado fez (auth.uid() = dono da linha); importação do visitante,
--     correções feitas no SQL Editor e exclusão de conta não contam.
--   * Recompensa (padrão, ajustável na tabela wild_mission_defs): diária 2 Poké Balls; semanal 1 Great Ball + 3 Poké Balls;
--     bônus de 1 Great Ball ao concluir as 3 diárias do dia (escolha do Eduardo: Great Ball, não Ultra Ball). Resgate por botão, uma vez, só no período da missão.
-- Rodar em 3 partes no SQL Editor (1: tabelas e missões; 2: funções; 3: gatilhos). Pode rodar de novo sem problema.
-- Publicar o SQL ANTES do wild_pokemon.js novo (o site novo chama wild_missions / wild_mission_claim).
-- =====================================================================

-- ── PARTE 1: tabelas e lista de missões ───────────────────────────────
create table if not exists public.wild_mission_defs (
  code             text primary key,
  period           text not null check (period in ('day', 'week')),
  family           text not null,               -- no mesmo dia/semana sai no máximo 1 missão de cada família
  kind             text not null check (kind in ('catch', 'catch_type', 'catch_rare', 'battle_win', 'battle_play', 'release', 'train')),
  param            text,                         -- catch_type: letra do tipo (w = Água...); catch_rare: raridade mínima
  target           int  not null check (target > 0),
  title            text not null,
  reward_pokeball  int  not null default 0 check (reward_pokeball  >= 0),
  reward_greatball int  not null default 0 check (reward_greatball >= 0),
  reward_ultraball int  not null default 0 check (reward_ultraball >= 0),
  active           boolean not null default true
);
alter table public.wild_mission_defs enable row level security;  -- sem policy: o site lê pela função wild_missions()

create table if not exists public.wild_mission_progress (
  user_id      uuid not null references auth.users(id) on delete cascade,
  period       text not null check (period in ('day', 'week')),
  period_start date not null,                    -- dia (Brasília) ou segunda-feira da semana
  code         text not null,                    -- código da missão, ou '__bonus' (bônus das 3 diárias)
  progress     int  not null default 0,
  target       int  not null,
  completed_at timestamptz,
  claimed_at   timestamptz,
  primary key (user_id, period_start, period, code)
);
alter table public.wild_mission_progress enable row level security;
drop policy if exists wild_mission_progress_select_own on public.wild_mission_progress;
create policy wild_mission_progress_select_own on public.wild_mission_progress for select using (auth.uid() = user_id);
revoke insert, update, delete on public.wild_mission_progress from anon, authenticated;
grant select on public.wild_mission_progress to authenticated;

-- Tipos (letras de wild_species.types): w Água, p Veneno, n Normal, v Voador, g Planta, y Psíquico, t Terra, f Fogo, b Inseto.
-- Alvos pensados pela chance de cada tipo aparecer (Veneno ~23%, Água ~21%, Normal ~14%, Voador ~13%, Planta/Psíquico ~10%,
-- Terra/Fogo/Inseto ~8%); Elétrico, Lutador, Pedra, Gelo, Fantasma e Dragão ficaram de fora por serem raros demais.
insert into public.wild_mission_defs (code, period, family, kind, param, target, title, reward_pokeball, reward_greatball, reward_ultraball) values
  -- diárias: 2 Poké Balls cada
  ('d_cap3',   'day', 'captura', 'catch',       null,       3, 'Capture 3 Pokémon',                     2, 0, 0),
  ('d_cap5',   'day', 'captura', 'catch',       null,       5, 'Capture 5 Pokémon',                     2, 0, 0),
  ('d_tipo_w', 'day', 'tipo',    'catch_type',  'w',        2, 'Capture 2 Pokémon do tipo Água',        2, 0, 0),
  ('d_tipo_p', 'day', 'tipo',    'catch_type',  'p',        2, 'Capture 2 Pokémon do tipo Veneno',      2, 0, 0),
  ('d_tipo_n', 'day', 'tipo',    'catch_type',  'n',        1, 'Capture 1 Pokémon do tipo Normal',      2, 0, 0),
  ('d_tipo_v', 'day', 'tipo',    'catch_type',  'v',        1, 'Capture 1 Pokémon do tipo Voador',      2, 0, 0),
  ('d_tipo_g', 'day', 'tipo',    'catch_type',  'g',        1, 'Capture 1 Pokémon do tipo Planta',      2, 0, 0),
  ('d_tipo_y', 'day', 'tipo',    'catch_type',  'y',        1, 'Capture 1 Pokémon do tipo Psíquico',    2, 0, 0),
  ('d_tipo_t', 'day', 'tipo',    'catch_type',  't',        1, 'Capture 1 Pokémon do tipo Terra',       2, 0, 0),
  ('d_tipo_f', 'day', 'tipo',    'catch_type',  'f',        1, 'Capture 1 Pokémon do tipo Fogo',        2, 0, 0),
  ('d_tipo_b', 'day', 'tipo',    'catch_type',  'b',        1, 'Capture 1 Pokémon do tipo Inseto',      2, 0, 0),
  ('d_raro1',  'day', 'raro',    'catch_rare',  'rara',     1, 'Capture 1 Pokémon raro ou melhor',      2, 0, 0),
  ('d_vit1',   'day', 'batalha', 'battle_win',  null,       1, 'Vença 1 batalha',                       2, 0, 0),
  ('d_vit2',   'day', 'batalha', 'battle_win',  null,       2, 'Vença 2 batalhas',                      2, 0, 0),
  ('d_jogo2',  'day', 'batalha', 'battle_play', null,       2, 'Jogue 2 batalhas até o fim',            2, 0, 0),
  ('d_lib1',   'day', 'liberar', 'release',     null,       1, 'Libere 1 Pokémon da mochila',           2, 0, 0),
  -- semanais: 1 Great Ball + 3 Poké Balls cada
  ('s_cap20',  'week', 'captura', 'catch',       null,      20, 'Capture 20 Pokémon',                    3, 1, 0),
  ('s_cap30',  'week', 'captura', 'catch',       null,      30, 'Capture 30 Pokémon',                    3, 1, 0),
  ('s_tipo_w', 'week', 'tipo',    'catch_type',  'w',        6, 'Capture 6 Pokémon do tipo Água',        3, 1, 0),
  ('s_tipo_p', 'week', 'tipo',    'catch_type',  'p',        6, 'Capture 6 Pokémon do tipo Veneno',      3, 1, 0),
  ('s_tipo_n', 'week', 'tipo',    'catch_type',  'n',        4, 'Capture 4 Pokémon do tipo Normal',      3, 1, 0),
  ('s_tipo_v', 'week', 'tipo',    'catch_type',  'v',        4, 'Capture 4 Pokémon do tipo Voador',      3, 1, 0),
  ('s_tipo_g', 'week', 'tipo',    'catch_type',  'g',        3, 'Capture 3 Pokémon do tipo Planta',      3, 1, 0),
  ('s_tipo_y', 'week', 'tipo',    'catch_type',  'y',        3, 'Capture 3 Pokémon do tipo Psíquico',    3, 1, 0),
  ('s_tipo_f', 'week', 'tipo',    'catch_type',  'f',        3, 'Capture 3 Pokémon do tipo Fogo',        3, 1, 0),
  ('s_raro5',  'week', 'raro',    'catch_rare',  'rara',     5, 'Capture 5 Pokémon raros ou melhores',   3, 1, 0),
  ('s_esp1',   'week', 'raro',    'catch_rare',  'especial', 1, 'Capture 1 Pokémon especial ou melhor',  3, 1, 0),
  ('s_vit5',   'week', 'batalha', 'battle_win',  null,       5, 'Vença 5 batalhas',                      3, 1, 0),
  ('s_jogo10', 'week', 'batalha', 'battle_play', null,      10, 'Jogue 10 batalhas até o fim',           3, 1, 0),
  ('s_treino1','week', 'treino',  'train',       null,       1, 'Treine um Pokémon com 1 doce',          3, 1, 0),
  ('s_lib5',   'week', 'liberar', 'release',     null,       5, 'Libere 5 Pokémon da mochila',           3, 1, 0)
on conflict (code) do update set
  period = excluded.period, family = excluded.family, kind = excluded.kind, param = excluded.param, target = excluded.target,
  title = excluded.title, reward_pokeball = excluded.reward_pokeball, reward_greatball = excluded.reward_greatball,
  reward_ultraball = excluded.reward_ultraball;

-- ── PARTE 2: funções ──────────────────────────────────────────────────
-- quantidade de missões e bônus num lugar só
create or replace function public.wp_mission_counts() returns table (daily int, weekly int, bonus_ultraball int)
language sql immutable as $$ select 3, 2, 1 $$;
revoke all on function public.wp_mission_counts() from public, anon, authenticated;

create or replace function public.wp_rarity_rank(p_rarity text) returns int
language sql immutable as $$
  select case p_rarity when 'comum' then 1 when 'rara' then 2 when 'especial' then 3 when 'ultra_rara' then 4 else 0 end;
$$;
revoke all on function public.wp_rarity_rank(text) from public, anon, authenticated;

-- missões valendo agora (iguais para todos): 1 por família, famílias e missões em ordem de md5(data + código)
create or replace function public.wp_missions_active(p_now timestamptz default now())
returns table (period text, period_start date, ends_at timestamptz, slot int, code text, kind text, param text, target int,
               title text, reward_pokeball int, reward_greatball int, reward_ultraball int)
language sql stable set search_path = public as $$
  with p as (
    select 'day'::text as per, (p_now at time zone 'America/Sao_Paulo')::date as ps, (select daily from wp_mission_counts()) as n
    union all
    select 'week'::text, date_trunc('week', (p_now at time zone 'America/Sao_Paulo')::date)::date, (select weekly from wp_mission_counts())
  ),
  ranked as (
    select d.*, p.ps, p.n,
           row_number() over (partition by d.period, d.family order by md5(p.ps::text || ':' || d.code)) as rn
      from wild_mission_defs d join p on p.per = d.period
     where d.active
  ),
  fam as (
    select r.*, row_number() over (partition by r.period order by md5(r.ps::text || ':familia:' || r.family)) as sl
      from ranked r where r.rn = 1
  )
  select f.period, f.ps,
         ((f.ps + case when f.period = 'day' then 1 else 7 end)::timestamp at time zone 'America/Sao_Paulo'),
         f.sl::int, f.code, f.kind, f.param, f.target, f.title, f.reward_pokeball, f.reward_greatball, f.reward_ultraball
    from fam f
   where f.sl <= f.n
   order by f.period, f.sl;
$$;
revoke all on function public.wp_missions_active(timestamptz) from public, anon, authenticated;

-- soma progresso nas missões ativas que combinam com o que aconteceu; nunca derruba a ação que chamou
create or replace function public.wp_mission_bump(p_user uuid, p_kind text, p_amount int, p_types text default null, p_rarity text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if p_user is null or coalesce(p_amount, 0) <= 0 then return; end if;
  for m in select * from wp_missions_active() a where a.kind = p_kind loop
    if m.kind = 'catch_type' and position(m.param in coalesce(p_types, '')) = 0 then continue; end if;
    if m.kind = 'catch_rare' and wp_rarity_rank(p_rarity) < wp_rarity_rank(m.param) then continue; end if;
    insert into wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at)
    values (p_user, m.period, m.period_start, m.code, least(m.target, p_amount), m.target,
            case when p_amount >= m.target then now() end)
    on conflict (user_id, period_start, period, code) do update set
      progress     = least(wild_mission_progress.target, wild_mission_progress.progress + p_amount),
      completed_at = coalesce(wild_mission_progress.completed_at,
                              case when wild_mission_progress.progress + p_amount >= wild_mission_progress.target then now() end);
  end loop;
exception when others then
  raise warning '[missões] progresso não gravado: %', sqlerrm;
end; $$;
revoke all on function public.wp_mission_bump(uuid, text, int, text, text) from public, anon, authenticated;

-- uma captura de verdade: conta em "capture N", "do tipo X" e "raro ou melhor"
create or replace function public.wp_mission_catch(p_user uuid, p_slug text, p_rarity text, p_amount int)
returns void
language plpgsql security definer set search_path = public as $$
declare v_types text; v_rarity text;
begin
  select s.types, s.rarity into v_types, v_rarity from wild_species s where s.slug = p_slug;
  v_rarity := coalesce(v_rarity, p_rarity);
  perform wp_mission_bump(p_user, 'catch', p_amount);
  perform wp_mission_bump(p_user, 'catch_type', p_amount, v_types, v_rarity);
  perform wp_mission_bump(p_user, 'catch_rare', p_amount, v_types, v_rarity);
end; $$;
revoke all on function public.wp_mission_catch(uuid, text, text, int) from public, anon, authenticated;

-- missões de agora com o progresso de quem está logado (a aba "Missões" usa esta)
create or replace function public.wild_missions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_list  jsonb;
  v_need  int; v_done int; v_bonus_claimed boolean;
  v_day   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_week  date := date_trunc('week', (now() at time zone 'America/Sao_Paulo')::date)::date;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', a.period, 'code', a.code, 'title', a.title, 'kind', a.kind, 'param', a.param,
           'target', coalesce(pr.target, a.target),
           'progress', least(coalesce(pr.progress, 0), coalesce(pr.target, a.target)),
           'completed', pr.completed_at is not null, 'claimed', pr.claimed_at is not null,
           'reward', jsonb_build_object('pokeball', a.reward_pokeball, 'greatball', a.reward_greatball, 'ultraball', a.reward_ultraball))
           order by a.period, a.slot), '[]'::jsonb),
         count(*) filter (where a.period = 'day'),
         count(*) filter (where a.period = 'day' and pr.completed_at is not null)
    into v_list, v_need, v_done
    from wp_missions_active() a
    left join wild_mission_progress pr
      on pr.user_id = v_uid and pr.period = a.period and pr.period_start = a.period_start and pr.code = a.code;
  select exists (select 1 from wild_mission_progress where user_id = v_uid and period = 'day' and period_start = v_day and code = '__bonus')
    into v_bonus_claimed;
  return jsonb_build_object(
    'now', now(), 'day', v_day, 'week_start', v_week,
    'day_ends_at',  ((v_day + 1)::timestamp at time zone 'America/Sao_Paulo'),
    'week_ends_at', ((v_week + 7)::timestamp at time zone 'America/Sao_Paulo'),
    'daily',  (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_list) x where x->>'period' = 'day'),
    'weekly', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_list) x where x->>'period' = 'week'),
    'bonus',  jsonb_build_object('done', v_done, 'need', v_need, 'claimed', v_bonus_claimed,
                                 'reward', jsonb_build_object('pokeball', 0, 'greatball', (select bonus_ultraball from wp_mission_counts()), 'ultraball', 0)));
end; $$;
revoke execute on function public.wild_missions() from public, anon;
grant execute on function public.wild_missions() to authenticated;

-- resgate: só missão concluída, do período atual, uma vez. p_code = '__bonus' resgata o bônus das 3 diárias.
create or replace function public.wild_mission_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  m      record;
  pr     wild_mission_progress%rowtype;
  b      wild_balls%rowtype;
  v_pb   int := 0; v_gb int := 0; v_ub int := 0;
  v_day  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_need int; v_done int;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;

  if p_code = '__bonus' then
    select count(*), count(pr2.completed_at) into v_need, v_done
      from wp_missions_active() a
      left join wild_mission_progress pr2
        on pr2.user_id = v_uid and pr2.period = a.period and pr2.period_start = a.period_start and pr2.code = a.code
     where a.period = 'day';
    if v_need = 0 or v_done < v_need then raise exception 'Conclua as % missões do dia para ganhar o bônus.', v_need; end if;
    insert into wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at, claimed_at)
    values (v_uid, 'day', v_day, '__bonus', v_need, v_need, now(), now())
    on conflict do nothing;
    if not found then raise exception 'Você já resgatou o bônus de hoje.'; end if;
    v_gb := (select bonus_ultraball from wp_mission_counts()); -- coluna mantém o nome; o bônus é 1 Great Ball
  else
    select * into m from wp_missions_active() a where a.code = p_code;
    if not found then raise exception 'Essa missão já acabou. Veja as missões de agora.'; end if;
    select * into pr from wild_mission_progress
     where user_id = v_uid and period = m.period and period_start = m.period_start and code = m.code
     for update;
    if not found or pr.completed_at is null then raise exception 'Essa missão ainda não foi concluída.'; end if;
    if pr.claimed_at is not null then raise exception 'Você já resgatou essa missão.'; end if;
    update wild_mission_progress set claimed_at = now()
     where user_id = pr.user_id and period = pr.period and period_start = pr.period_start and code = pr.code;
    v_pb := m.reward_pokeball; v_gb := m.reward_greatball; v_ub := m.reward_ultraball;
  end if;

  insert into wild_balls (user_id) values (v_uid) on conflict (user_id) do nothing;  -- defaults da tabela: 5/2/1/0
  update wild_balls set pokeball = pokeball + v_pb, greatball = greatball + v_gb, ultraball = ultraball + v_ub, updated_at = now()
   where user_id = v_uid returning * into b;

  -- faxina: progresso com mais de 5 semanas não serve pra nada
  delete from wild_mission_progress where user_id = v_uid and period_start < v_day - 35;

  return jsonb_build_object('ok', true, 'code', p_code,
    'reward',   jsonb_build_object('pokeball', v_pb, 'greatball', v_gb, 'ultraball', v_ub),
    'balls',    jsonb_build_object('pokeball', b.pokeball, 'greatball', b.greatball, 'ultraball', b.ultraball, 'masterball', b.masterball),
    'missions', wild_missions());
end; $$;
revoke execute on function public.wild_mission_claim(text) from public, anon;
grant execute on function public.wild_mission_claim(text) to authenticated;

-- ── PARTE 3: gatilhos (contam o progresso sem mexer nas funções do jogo) ──
-- Capturas: catch_wild_pokemon grava 1 linha em wild_catches por captura (insert na 1ª vez, update count+1 depois;
-- com a mochila cheia também). A importação do visitante grava várias linhas de uma vez e não conta.
create or replace function public.wp_mission_on_catch_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if (select count(*) from wp_new_rows) <> 1 then return null; end if;
  for r in select * from wp_new_rows n where n.user_id = auth.uid() loop
    perform wp_mission_catch(r.user_id, r.pokemon_slug, r.rarity, greatest(1, coalesce(r.count, 1)));
  end loop;
  return null;
end; $$;

create or replace function public.wp_mission_on_catch_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if (select count(*) from wp_new_rows) <> 1 then return null; end if;
  for r in select n.user_id, n.pokemon_slug, n.rarity, coalesce(n.count, 0) - coalesce(o.count, 0) as delta
             from wp_new_rows n join wp_old_rows o on o.user_id = n.user_id and o.pokemon_slug = n.pokemon_slug
            where n.user_id = auth.uid() loop
    if r.delta > 0 then perform wp_mission_catch(r.user_id, r.pokemon_slug, r.rarity, r.delta); end if;
  end loop;
  return null;
end; $$;

drop trigger if exists wp_missions_catch_ins on public.wild_catches;
create trigger wp_missions_catch_ins after insert on public.wild_catches
  referencing new table as wp_new_rows for each statement execute function public.wp_mission_on_catch_insert();
drop trigger if exists wp_missions_catch_upd on public.wild_catches;
create trigger wp_missions_catch_upd after update on public.wild_catches
  referencing old table as wp_old_rows new table as wp_new_rows for each statement execute function public.wp_mission_on_catch_update();

-- Batalhas: quando a sessão termina (wp_tb_finish). Vitória = winner 'p'. "Jogar até o fim" = pelo menos 1 rodada
-- (abrir e desistir na hora não conta).
create or replace function public.wp_mission_on_battle_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from auth.uid() then return null; end if;
  if coalesce((new.state->>'rounds')::int, 0) >= 1 then perform wp_mission_bump(new.user_id, 'battle_play', 1); end if;
  if new.winner = 'p' then perform wp_mission_bump(new.user_id, 'battle_win', 1); end if;
  return null;
end; $$;
drop trigger if exists wp_missions_battle_done on public.wild_battle_sessions;
create trigger wp_missions_battle_done after update of status on public.wild_battle_sessions
  for each row when (old.status is distinct from 'done' and new.status = 'done')
  execute function public.wp_mission_on_battle_done();

-- Liberar: release_wild_pokemon(_v2) e a troca na captura apagam da mochila. Exclusão de conta (cascata) não conta.
create or replace function public.wp_mission_on_release() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or old.user_id is distinct from auth.uid() then return null; end if;
  perform wp_mission_bump(old.user_id, 'release', 1);
  return null;
end; $$;
drop trigger if exists wp_missions_release on public.wild_backpack;
create trigger wp_missions_release after delete on public.wild_backpack
  for each row execute function public.wp_mission_on_release();

-- Treino (item 13): cada doce usado grava 1 linha em wild_training_log
create or replace function public.wp_mission_on_train() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from auth.uid() then return null; end if;
  perform wp_mission_bump(new.user_id, 'train', 1);
  return null;
end; $$;
drop trigger if exists wp_missions_train on public.wild_training_log;
create trigger wp_missions_train after insert on public.wild_training_log
  for each row execute function public.wp_mission_on_train();

revoke all on function public.wp_mission_on_catch_insert() from public, anon, authenticated;
revoke all on function public.wp_mission_on_catch_update() from public, anon, authenticated;
revoke all on function public.wp_mission_on_battle_done()  from public, anon, authenticated;
revoke all on function public.wp_mission_on_release()      from public, anon, authenticated;
revoke all on function public.wp_mission_on_train()        from public, anon, authenticated;
