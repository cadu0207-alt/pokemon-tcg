-- =====================================================================
-- Minigame, LOTE 1: BASE (28/12/2026, adaptado em 29/12/2026)
--   1. Primeira captura garantida (conta sem capturas: comum conhecido, 100% com qualquer bola)
--   2. Missão concluída é paga na hora, uma única vez (inclusive as que estavam concluídas e sem resgate)
--   4. Medição: totais por dia, só contagens, sem dado de pessoa nenhuma
--   6. Missões para todos: batalha só para quem tem time, modo solo conta, sai "Libere", entra "Visite as cartas"
--
-- ORDEM: rodar este arquivo ANTES de publicar o site do lote 1. A página antiga, já aberta, continua funcionando.
-- Rodar o arquivo inteiro de uma vez no SQL Editor. É uma transação só: se algo falhar, nada muda.
-- Pode rodar de novo sem problema. NÃO rodar depois do lote 2 (o próprio arquivo recusa).
-- Parte das versões em produção em 29/12/2026 (16h40) de wild_spawn, catch_wild_pokemon e wild_mission_claim, com as regras
-- de sql/wild_xp_doces_29dez2026.sql: mochila sem limite, atração por doce e doces por missão.
-- =====================================================================
begin;

-- ── 0. Ajustes internos do jogo (só o servidor lê e grava) ─────────────
create table if not exists public.wild_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.wild_settings enable row level security;  -- sem policy: o site não acessa
revoke all on public.wild_settings from anon, authenticated;

do $$
begin
  if coalesce((select value::int from public.wild_settings where key = 'lote'), 0) > 1 then
    raise exception 'O lote 2 (ou posterior) já foi aplicado. Não rode o lote 1 de novo: ele voltaria funções para a versão antiga.';
  end if;
end $$;

-- ── 1. Medição (item 4) ────────────────────────────────────────────────
create table if not exists public.wild_metrics (
  day    date    not null,
  metric text    not null check (metric in ('apareceu', 'tocou', 'arremessou', 'capturou', 'abriu', 'cartas')),
  guest  boolean not null default false,          -- false: com conta; true: visitante
  total  bigint  not null default 0,
  primary key (day, metric, guest)
);
alter table public.wild_metrics enable row level security;  -- sem policy: só o relatório do administrador lê
revoke all on public.wild_metrics from anon, authenticated;

create or replace function public.wp_metric(p_metric text, p_guest boolean)
returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  insert into wild_metrics (day, metric, guest, total)
  values ((now() at time zone 'America/Sao_Paulo')::date, p_metric, coalesce(p_guest, false), 1)
  on conflict (day, metric, guest) do update set total = wild_metrics.total + 1
   where wild_metrics.total < 200000;  -- trava contra repetição automática
exception when others then
  raise warning '[medição] não gravou: %', sqlerrm;  -- a medição nunca atrapalha o jogo
end; $function$;
revoke all on function public.wp_metric(text, boolean) from public, anon, authenticated;

-- O site chama para o que o servidor não vê. Com conta, aparecer/arremessar/capturar já são contados no servidor.
create or replace function public.wild_metric(p_metric text)
returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if p_metric in ('tocou', 'abriu', 'cartas')
     or (auth.uid() is null and p_metric in ('apareceu', 'arremessou', 'capturou')) then
    perform wp_metric(p_metric, auth.uid() is null);
  end if;
end; $function$;
revoke all on function public.wild_metric(text) from public;
grant execute on function public.wild_metric(text) to anon, authenticated;

create or replace function public.wild_metrics_report(p_days int default 14)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not wild_is_admin() then raise exception 'Só o administrador vê a medição.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'metric', m.metric, 'guest', m.guest, 'total', m.total)
                                    order by m.day desc, m.metric, m.guest), '[]'::jsonb)
            from wild_metrics m
           where m.day > (now() at time zone 'America/Sao_Paulo')::date - greatest(1, least(coalesce(p_days, 14), 90)));
end; $function$;
revoke all on function public.wild_metrics_report(int) from public, anon;
grant execute on function public.wild_metrics_report(int) to authenticated;

-- ── 2. Missões: regras novas valem a partir do PRÓXIMO dia e da PRÓXIMA semana ─────────────
-- (as missões de hoje e desta semana não mudam no meio, para ninguém perder o progresso que já fez)
alter table public.wild_mission_defs add column if not exists valid_from date;  -- vale a partir deste dia/segunda (null = sempre)
alter table public.wild_mission_defs add column if not exists valid_to   date;  -- deixa de valer neste dia/segunda (null = sem fim)
alter table public.wild_mission_defs drop constraint if exists wild_mission_defs_kind_check;
alter table public.wild_mission_defs add constraint wild_mission_defs_kind_check
  check (kind in ('catch', 'catch_type', 'catch_rare', 'battle_win', 'battle_play', 'release', 'train', 'view_cards'));

insert into public.wild_settings (key, value) values
  ('missoes_novas_dia',    (((now() at time zone 'America/Sao_Paulo')::date + 1))::text),
  ('missoes_novas_semana', ((date_trunc('week', (now() at time zone 'America/Sao_Paulo')::date)::date + 7))::text)
on conflict (key) do nothing;

update public.wild_mission_defs d
   set valid_to = (select s.value::date from public.wild_settings s
                    where s.key = case d.period when 'day' then 'missoes_novas_dia' else 'missoes_novas_semana' end)
 where d.kind = 'release' and d.valid_to is null;

insert into public.wild_mission_defs (code, period, family, kind, param, target, title, reward_pokeball, reward_greatball, reward_ultraball, valid_from)
values ('d_cartas1', 'day', 'cartas', 'view_cards', null, 1, 'Visite as cartas de um Pokémon que você capturou', 1, 0, 0, -- 1 bola: é um clique (ver scripts/wild_economia_simular.js)
        (select s.value::date from public.wild_settings s where s.key = 'missoes_novas_dia'))
on conflict (code) do nothing;

update public.wild_mission_defs set title = 'Jogue 2 batalhas até o fim (Arena ou modo solo)'  where code = 'd_jogo2';
update public.wild_mission_defs set title = 'Vença 1 batalha (Arena ou modo solo)'             where code = 'd_vit1';
update public.wild_mission_defs set title = 'Vença 2 batalhas (Arena ou modo solo)'            where code = 'd_vit2';
update public.wild_mission_defs set title = 'Jogue 10 batalhas até o fim (Arena ou modo solo)' where code = 's_jogo10';
update public.wild_mission_defs set title = 'Vença 5 batalhas (Arena ou modo solo)'            where code = 's_vit5';

-- Quem tinha time quando o dia (ou a semana) começou para ela. Fica guardado para a lista não mudar no meio do período.
create table if not exists public.wild_mission_opts (
  user_id      uuid not null references auth.users(id) on delete cascade,
  period       text not null check (period in ('day', 'week')),
  period_start date not null,
  battle       boolean not null,
  primary key (user_id, period, period_start)
);
alter table public.wild_mission_opts enable row level security;  -- sem policy
revoke all on public.wild_mission_opts from anon, authenticated;

create or replace function public.wp_mission_battle_ok(p_user uuid, p_period text, p_start date)
returns boolean language plpgsql security definer set search_path to 'public'
as $function$
declare v boolean; v_since date;
begin
  select s.value::date into v_since from wild_settings s
   where s.key = case p_period when 'day' then 'missoes_novas_dia' else 'missoes_novas_semana' end;
  if v_since is null or p_start < v_since then return true; end if;  -- período que começou com as regras antigas
  select o.battle into v from wild_mission_opts o where o.user_id = p_user and o.period = p_period and o.period_start = p_start;
  if found then return v; end if;
  insert into wild_mission_opts (user_id, period, period_start, battle)
  values (p_user, p_period, p_start,
          exists (select 1 from wild_loadout l where l.user_id = p_user and l.principal_id is not null and cardinality(l.team_ids) = 3))
  on conflict (user_id, period, period_start) do nothing;
  select o.battle into v from wild_mission_opts o where o.user_id = p_user and o.period = p_period and o.period_start = p_start;
  return coalesce(v, false);
end; $function$;
revoke all on function public.wp_mission_battle_ok(uuid, text, date) from public, anon, authenticated;

-- Missões do período para UMA pessoa. Mesmo sorteio de wp_missions_active (que fica, sem uso), com validade e filtro de batalha.
create or replace function public.wp_missions_for(p_user uuid, p_now timestamptz default now())
returns table(period text, period_start date, ends_at timestamptz, slot integer, code text, kind text, param text, target integer,
              title text, reward_pokeball integer, reward_greatball integer, reward_ultraball integer)
language plpgsql security definer set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_day  date := (p_now at time zone 'America/Sao_Paulo')::date;
  v_week date := date_trunc('week', (p_now at time zone 'America/Sao_Paulo')::date)::date;
  v_bd   boolean := wp_mission_battle_ok(p_user, 'day', v_day);
  v_bw   boolean := wp_mission_battle_ok(p_user, 'week', v_week);
begin
  return query
  with p as (
    select 'day'::text as per, v_day as ps, c.daily as n, v_bd as bat from wp_mission_counts() c
    union all
    select 'week'::text, v_week, c.weekly, v_bw from wp_mission_counts() c
  ),
  ranked as (
    select d.*, p.ps, p.n,
           row_number() over (partition by d.period, d.family order by md5(p.ps::text || ':' || d.code)) as rn
      from wild_mission_defs d join p on p.per = d.period
     where d.active
       and (d.valid_from is null or p.ps >= d.valid_from)
       and (d.valid_to   is null or p.ps <  d.valid_to)
       and (d.family <> 'batalha' or p.bat)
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
end; $function$;
revoke all on function public.wp_missions_for(uuid, timestamptz) from public, anon, authenticated;

-- ── 3. Missão paga na hora (item 2) ────────────────────────────────────
-- O que foi pago nesta chamada, para o site avisar: [{code, title, reward}]
create or replace function public.wp_missions_paid_json()
returns jsonb language sql stable set search_path to 'public'
as $function$ select coalesce(nullif(current_setting('wild.missions_paid', true), '')::jsonb, '[]'::jsonb) $function$;
revoke all on function public.wp_missions_paid_json() from public, anon, authenticated;

-- Paga uma missão concluída. O UPDATE de claimed_at é a trava: só quem muda de vazio para preenchido paga.
create or replace function public.wp_mission_pay(p_user uuid, p_period text, p_start date, p_code text)
returns boolean language plpgsql security definer set search_path to 'public'
as $function$
declare v_pb int := 0; v_gb int := 0; v_ub int := 0; v_candy int := 0; v_title text; v_done int; v_need int;
begin
  update wild_mission_progress w set claimed_at = now()
   where w.user_id = p_user and w.period = p_period and w.period_start = p_start and w.code = p_code
     and w.completed_at is not null and w.claimed_at is null;
  if not found then return false; end if;

  if p_code = '__bonus' then
    select c.bonus_greatball into v_gb from wp_mission_counts() c;
    v_title := 'Bônus das missões do dia';
  else
    select d.reward_pokeball, d.reward_greatball, d.reward_ultraball, d.title into v_pb, v_gb, v_ub, v_title
      from wild_mission_defs d where d.code = p_code;
    -- 29/12/2026: doces por missão (diária 1, semanal 3), uma vez por missão e período. Só para períodos em que a regra já
    -- valia: o que ficou para trás antes dela recebe as bolas, como era na época.
    if p_start >= (case when p_period = 'week' then date '2026-12-28' else date '2026-12-29' end) then
      v_candy := case when p_period = 'week' then 3 else 1 end;
      insert into wild_candy_grants (user_id, source, ref, milestone, qty)
      values (p_user, 'missao', left(p_period || ':' || p_start::text || ':' || p_code, 80), 1, v_candy)
      on conflict do nothing;
      if not found then v_candy := 0; end if;
      perform wp_candy_add(p_user, v_candy);
    end if;
  end if;
  v_pb := coalesce(v_pb, 0); v_gb := coalesce(v_gb, 0); v_ub := coalesce(v_ub, 0);

  insert into wild_balls (user_id) values (p_user) on conflict (user_id) do nothing;
  update wild_balls set pokeball = pokeball + v_pb, greatball = greatball + v_gb, ultraball = ultraball + v_ub, updated_at = now()
   where user_id = p_user;
  perform set_config('wild.missions_paid', (wp_missions_paid_json() || jsonb_build_array(jsonb_build_object(
    'code', p_code, 'title', coalesce(v_title, 'Missão'),
    'reward', jsonb_build_object('pokeball', v_pb, 'greatball', v_gb, 'ultraball', v_ub, 'candies', v_candy))))::text, true);

  -- fez todas as do dia: o bônus também sai na hora
  if p_period = 'day' and p_code <> '__bonus' then
    select c.daily into v_need from wp_mission_counts() c;
    select count(*) into v_done from wild_mission_progress w
     where w.user_id = p_user and w.period = 'day' and w.period_start = p_start and w.code <> '__bonus' and w.completed_at is not null;
    if v_done >= v_need then
      insert into wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at)
      values (p_user, 'day', p_start, '__bonus', v_need, v_need, now())
      on conflict (user_id, period_start, period, code) do nothing;
      if found then perform wp_mission_pay(p_user, 'day', p_start, '__bonus'); end if;
    end if;
  end if;
  return true;
end; $function$;
revoke all on function public.wp_mission_pay(uuid, text, date, text) from public, anon, authenticated;

create or replace function public.wp_mission_bump(p_user uuid, p_kind text, p_amount integer, p_types text default null, p_rarity text default null)
returns void language plpgsql security definer set search_path to 'public'
as $function$
declare m record; v_done timestamptz; v_paid timestamptz;
begin
  if p_user is null or coalesce(p_amount, 0) <= 0 then return; end if;
  for m in select * from wp_missions_for(p_user) a where a.kind = p_kind loop
    if m.kind = 'catch_type' and position(m.param in coalesce(p_types, '')) = 0 then continue; end if;
    if m.kind = 'catch_rare' and wp_rarity_rank(p_rarity) < wp_rarity_rank(m.param) then continue; end if;
    insert into wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at)
    values (p_user, m.period, m.period_start, m.code, least(m.target, p_amount), m.target,
            case when p_amount >= m.target then now() end)
    on conflict (user_id, period_start, period, code) do update set
      progress     = least(wild_mission_progress.target, wild_mission_progress.progress + p_amount),
      completed_at = coalesce(wild_mission_progress.completed_at,
                              case when wild_mission_progress.progress + p_amount >= wild_mission_progress.target then now() end)
    returning completed_at, claimed_at into v_done, v_paid;
    if v_done is not null and v_paid is null then
      perform wp_mission_pay(p_user, m.period, m.period_start, m.code); -- lote 1: paga na hora
    end if;
  end loop;
exception when others then
  -- desfaz progresso E pagamento juntos: nunca fica pago sem registro nem registrado sem pagar
  raise warning '[missões] progresso não gravado: %', sqlerrm;
end; $function$;
revoke all on function public.wp_mission_bump(uuid, text, integer, text, text) from public, anon, authenticated;

create or replace function public.wild_missions()
returns jsonb language plpgsql volatile security definer set search_path to 'public'
as $function$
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
           'reward', jsonb_build_object('pokeball', a.reward_pokeball, 'greatball', a.reward_greatball, 'ultraball', a.reward_ultraball,
                     'candies', case when a.period = 'week' then 3 else 1 end))
           order by a.period, a.slot), '[]'::jsonb),
         count(*) filter (where a.period = 'day'),
         count(*) filter (where a.period = 'day' and pr.completed_at is not null)
    into v_list, v_need, v_done
    from wp_missions_for(v_uid) a
    left join wild_mission_progress pr
      on pr.user_id = v_uid and pr.period = a.period and pr.period_start = a.period_start and pr.code = a.code;
  select exists (select 1 from wild_mission_progress w where w.user_id = v_uid and w.period = 'day' and w.period_start = v_day
                    and w.code = '__bonus' and w.claimed_at is not null)
    into v_bonus_claimed;
  return jsonb_build_object(
    'now', now(), 'day', v_day, 'week_start', v_week, 'auto_pay', true,
    'day_ends_at',  ((v_day + 1)::timestamp at time zone 'America/Sao_Paulo'),
    'week_ends_at', ((v_week + 7)::timestamp at time zone 'America/Sao_Paulo'),
    'daily',  (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_list) x where x->>'period' = 'day'),
    'weekly', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_list) x where x->>'period' = 'week'),
    'balls',  (select jsonb_build_object('pokeball', b.pokeball, 'greatball', b.greatball, 'ultraball', b.ultraball, 'masterball', b.masterball)
                 from wild_balls b where b.user_id = v_uid),
    'candies', wild_candy_balance(),
    'bonus',  jsonb_build_object('done', v_done, 'need', v_need, 'claimed', v_bonus_claimed,
                                 'reward', jsonb_build_object('pokeball', 0, 'greatball', (select c.bonus_greatball from wp_mission_counts() c), 'ultraball', 0)));
end; $function$;
revoke all on function public.wild_missions() from public, anon;
grant execute on function public.wild_missions() to authenticated;

-- O resgate manual continua existindo para a página antiga que ainda estiver aberta. Usa a mesma trava do pagamento automático.
create or replace function public.wild_mission_claim(p_code text)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_uid  uuid := auth.uid();
  m      record;
  pr     wild_mission_progress%rowtype;
  b      wild_balls%rowtype;
  v_day  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_need int; v_done int; v_reward jsonb;
begin
  if v_uid is null then raise exception 'Você precisa estar logado.'; end if;
  if p_code = '__bonus' then
    select count(*), count(pr2.completed_at) into v_need, v_done
      from wp_missions_for(v_uid) a
      left join wild_mission_progress pr2
        on pr2.user_id = v_uid and pr2.period = a.period and pr2.period_start = a.period_start and pr2.code = a.code
     where a.period = 'day';
    if v_need = 0 or v_done < v_need then raise exception 'Conclua as % missões do dia para ganhar o bônus.', v_need; end if;
    insert into wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at)
    values (v_uid, 'day', v_day, '__bonus', v_need, v_need, now())
    on conflict (user_id, period_start, period, code) do nothing;
    if not wp_mission_pay(v_uid, 'day', v_day, '__bonus') then raise exception 'Você já resgatou o bônus de hoje.'; end if;
  else
    select * into m from wp_missions_for(v_uid) a where a.code = p_code;
    if not found then raise exception 'Essa missão já acabou. Veja as missões de agora.'; end if;
    select * into pr from wild_mission_progress w
     where w.user_id = v_uid and w.period = m.period and w.period_start = m.period_start and w.code = m.code
     for update;
    if not found or pr.completed_at is null then raise exception 'Essa missão ainda não foi concluída.'; end if;
    if not wp_mission_pay(v_uid, m.period, m.period_start, m.code) then raise exception 'Você já resgatou essa missão.'; end if;
  end if;

  delete from wild_mission_progress w where w.user_id = v_uid and w.period_start < v_day - 35;
  delete from wild_mission_opts o where o.user_id = v_uid and o.period_start < v_day - 35;
  select * into b from wild_balls w where w.user_id = v_uid;
  select x->'reward' into v_reward from jsonb_array_elements(wp_missions_paid_json()) x where x->>'code' = p_code limit 1;
  return jsonb_build_object('ok', true, 'code', p_code, 'reward', v_reward, 'candies', wild_candy_balance(),
    'balls',    jsonb_build_object('pokeball', b.pokeball, 'greatball', b.greatball, 'ultraball', b.ultraball, 'masterball', b.masterball),
    'missions', wild_missions());
end; $function$;
revoke all on function public.wild_mission_claim(text) from public, anon;
grant execute on function public.wild_mission_claim(text) to authenticated;

-- "Visite as cartas de um Pokémon que você capturou": o prêmio é por visitar, nunca por marcar ou adicionar carta.
create or replace function public.wild_mission_visit(p_slug text)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  if not exists (select 1 from wild_catches c where c.user_id = auth.uid() and c.pokemon_slug = p_slug) then
    return jsonb_build_object('ok', false, 'reason', 'nao_capturado');
  end if;
  perform wp_mission_bump(auth.uid(), 'view_cards', 1);
  return jsonb_build_object('ok', true, 'missions_done', wp_missions_paid_json());
end; $function$;
revoke all on function public.wild_mission_visit(text) from public, anon;
grant execute on function public.wild_mission_visit(text) to authenticated;

-- Batalhas do modo solo contam nas mesmas missões da Arena (mesma regra: desistir não conta como jogada até o fim).
create or replace function public.wp_mission_on_solo_done()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if new.user_id is distinct from auth.uid() then return null; end if;
  if new.winner = 'p'
     or not exists (select 1 from jsonb_array_elements(coalesce(new.state->'team', '[]'::jsonb)) t where (t->>'hp')::numeric > 0) then
    perform wp_mission_bump(new.user_id, 'battle_play', 1);
  end if;
  if new.winner = 'p' then perform wp_mission_bump(new.user_id, 'battle_win', 1); end if;
  return null;
end; $function$;
revoke all on function public.wp_mission_on_solo_done() from public, anon, authenticated;
drop trigger if exists wp_missions_solo_done on public.wild_solo_sessions;
create trigger wp_missions_solo_done after update of status on public.wild_solo_sessions
  for each row when (old.status is distinct from 'done' and new.status = 'done')
  execute function public.wp_mission_on_solo_done();

-- ── 4. Primeira captura garantida (item 1) ─────────────────────────────
alter table public.wild_spawns add column if not exists first boolean not null default false;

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
  v_force_shiny boolean := false;
  v_lure_p numeric := 0;
  v_first  boolean;                                         -- lote 1: conta sem nenhuma captura
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  v_day := public.wild_daily_touch(auth.uid());
  v_first := not exists (select 1 from public.wild_catches c where c.user_id = auth.uid());
  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;
  if v_day.spawns >= (c_daily_max + (case when v_ev.id is not null then c_event_extra else 0 end)) then
    return jsonb_build_object('ok', false, 'reason', 'teto_diario');
  end if;
  v_gap := case when v_ev.id is not null then c_event_gap
                when v_first then c_new_gap
                else c_min_gap end;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < v_gap then
    return jsonb_build_object('ok', false, 'reason', 'muito_cedo',
      'retry_in', greatest(1, ceil(extract(epoch from (v_gap - (now() - v_day.last_spawn_at)))))::int);
  end if;
  -- lote 1 (28/12/2026): a primeira captura é garantida. Um comum bem conhecido, 120 s de validade e chance de 100%.
  if v_first then
    select s.slug, s.dex into v_slug, v_dex from public.wild_species s
     where s.slug in ('pikachu', 'bulbasaur', 'charmander', 'squirtle', 'eevee', 'jigglypuff', 'meowth', 'psyduck')
     order by random() limit 1;
  end if;
  if v_slug is null and v_ev.id is not null and random() < v_ev.boost_pct / 100.0 then
    if v_ev.kind = 'species' then
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.slug = v_ev.slug;
    else
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.rarity = v_ev.rarity order by random() limit 1;
    end if;
    if v_slug is not null then v_event := v_ev.id; end if;
  end if;

  -- 29/12/2026: atração. Cada doce dado a um Pokémon deixa a espécie dele mais provável por 24 h:
  -- por doce, comum 3%, rara 2%, especial 1%, ultra-rara 0,5% (até 10 doces por espécie; 40% no total).
  if v_slug is null then
    select coalesce(sum(l.candies * public.wp_lure_pct(s.rarity)), 0) into v_lure_p
      from public.wild_lures l join public.wild_species s on s.slug = l.slug
     where l.user_id = auth.uid() and l.expires_at > now();
    if v_lure_p > 0 and random() < least(0.40, v_lure_p) then
      select s.slug, s.dex into v_slug, v_dex
        from public.wild_lures l join public.wild_species s on s.slug = l.slug
       where l.user_id = auth.uid() and l.expires_at > now() and public.wp_lure_pct(s.rarity) > 0
       order by -ln(1 - random()) / (l.candies * public.wp_lure_pct(s.rarity)) limit 1;
    end if;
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
  -- 24/12/2026: teste do administrador. Uma linha em wild_shiny_teste faz a PRÓXIMA aparição daquela conta vir shiny
  -- (uma vez só: a linha é apagada aqui). Só o banco grava nessa tabela; o site não tem acesso.
  if exists (select 1 from public.wild_shiny_teste t where t.user_id = auth.uid()) then
    delete from public.wild_shiny_teste where user_id = auth.uid();
    v_force_shiny := true;
  end if;
  if not v_first and (v_force_shiny or random() < 1.0 / public.wp_shiny_odds()) then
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
  insert into public.wild_spawns (user_id, slug, expires_at, shiny, first)
  values (auth.uid(), v_slug, now() + (case when v_first then interval '120 seconds' else c_ttl end), v_shiny, v_first) returning id into v_id;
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
     where user_id = auth.uid() and (passive_balls < public.wp_passive_ball_cap() or v_first);
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      update public.wild_balls set pokeball = pokeball + 1, updated_at = now()
       where user_id = auth.uid() returning * into v_balls;
      v_spare := jsonb_build_object('tier', 'pokeball', 'qty', 1, 'balls',
        jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball));
    end if;
  end if;

  perform public.wp_metric('apareceu', false);
  return jsonb_build_object('ok', true, 'first', v_first, 'spawn_id', v_id, 'slug', v_slug, 'dex', v_dex, 'event_id', v_event,
                            'event_gift', v_gift, 'spare_ball', v_spare, 'shiny', v_shiny);
end;
$function$;

revoke all on function public.wild_spawn() from public, anon;
grant execute on function public.wild_spawn() to authenticated;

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
  v_backpack_cap   constant int := 1000000; -- 29/12/2026: mochila sem limite (era 20)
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
  if v_spawn.first then v_chance := 1; end if; -- lote 1: primeira captura garantida, com qualquer bola
  v_success := random() < v_chance;
  perform wp_metric('arremessou', false);
  if v_success then perform wp_metric('capturou', false); end if;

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
    'missions_done',  wp_missions_paid_json(), -- lote 1: missões concluídas e já pagas nesta captura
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

revoke all on function public.catch_wild_pokemon(text, smallint, text, text, uuid, uuid, smallint) from public, anon;
grant execute on function public.catch_wild_pokemon(text, smallint, text, text, uuid, uuid, smallint) to authenticated;

-- ── 5. Na troca: paga o que estava concluído e sem resgate, inclusive de dias anteriores ────
-- (em 29/12/2026, 16h40, eram 23 diárias e 5 semanais). Rodar de novo não paga duas vezes: a trava é claimed_at.
do $$
declare r record; n int := 0;
begin
  for r in select w.user_id, w.period, w.period_start, w.code from public.wild_mission_progress w
            where w.completed_at is not null and w.claimed_at is null
            order by w.period_start, w.code loop
    if public.wp_mission_pay(r.user_id, r.period, r.period_start, r.code) then n := n + 1; end if;
  end loop;
  -- quem resgatou as 3 do dia e esqueceu o bônus
  for r in select w.user_id, w.period_start from public.wild_mission_progress w
            where w.period = 'day' and w.code <> '__bonus' and w.completed_at is not null
              and not exists (select 1 from public.wild_mission_progress x where x.user_id = w.user_id and x.period = 'day'
                                 and x.period_start = w.period_start and x.code = '__bonus')
            group by w.user_id, w.period_start having count(*) >= (select c.daily from public.wp_mission_counts() c) loop
    insert into public.wild_mission_progress (user_id, period, period_start, code, progress, target, completed_at)
    values (r.user_id, 'day', r.period_start, '__bonus', 3, 3, now()) on conflict (user_id, period_start, period, code) do nothing;
    if public.wp_mission_pay(r.user_id, 'day', r.period_start, '__bonus') then n := n + 1; end if;
  end loop;
  raise notice 'Missões pagas na troca: %', n;
end $$;

insert into public.wild_settings (key, value) values ('lote', '1')
on conflict (key) do update set value = excluded.value, updated_at = now();

commit;

-- Conferência (só leitura), depois de rodar:
--   select key, value from wild_settings;
--   select count(*) from wild_mission_progress where completed_at is not null and claimed_at is null;  -- deve dar 0
--   select * from wild_metrics order by day desc, metric;
