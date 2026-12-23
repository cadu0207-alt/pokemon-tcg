-- =====================================================================
-- Minigame — ajustes da avaliação de 23/12/2026 (seção 9.1, itens 4, 6, 8, 13 e 14)
--   Item 4  · cadência de aparição: wild_spawn passa a exigir 90 s entre aparições (era 20 s) e no máximo 200 por dia
--             (era 450). Exceções: quem ainda não capturou nenhum Pokémon segue com 20 s (o 1º Pokémon do novato
--             continua em 30–55 s) e, durante um evento de aparição, o intervalo é 30 s e o dia aceita +100.
--             Quando recusa por "muito cedo", a resposta diz em quantos segundos tentar (retry_in) — o site novo
--             guarda a aparição e tenta de novo nessa hora, em vez de perder.
--   Item 6  · anel: cada arremesso grava a habilidade declarada (0 normal, 1 Bom, 2 Ótimo) em wild_throw_log, que NÃO é
--             apagada (wild_spawns é limpa todo dia). Gravado por gatilho em wild_spawns — catch_wild_pokemon não muda.
--             O bônus do anel não muda.
--   Item 8  · missão "Jogue N batalhas até o fim" (battle_play): só conta fim natural — vitória, todos do seu time
--             caíram ou 60 rodadas (a mesma regra de v_natural em wp_tb_finish). Desistência não conta mais.
--   Item 13 · wp_mission_counts(): a coluna bonus_ultraball (que sempre foi a quantidade de GREAT Ball) vira
--             bonus_greatball; wild_missions e wild_mission_claim passam a ler o nome novo (mesma transação).
--   Item 14 · tira INSERT/UPDATE/DELETE/TRUNCATE de anon e authenticated em todas as tabelas wild_* (o site só grava por
--             RPC; leitura e RLS continuam iguais) e fixa search_path = public nas funções wp_* que não têm.
-- Funções alteradas: wild_spawn, wp_mission_on_battle_done, wp_mission_counts (recriada), wild_missions,
--   wild_mission_claim; novas: wp_throw_log_on_spawn_used (gatilho) e a tabela wild_throw_log.
-- Não apaga nenhum dado. Pode rodar mais de uma vez (cada parte confere se já foi aplicada).
-- Rodar ANTES de publicar o wild_pokemon.js novo (o site antigo continua funcionando com este SQL:
--   ele só deixa de ver as aparições recusadas por "muito cedo").
-- Rodar em 4 partes no SQL Editor (1: cadência; 2: anel; 3: missões; 4: permissões).
-- =====================================================================

-- ── PARTE 1: cadência de aparição (item 4) ─────────────────────────────
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wild_spawn()'::regprocedure);
  if position('c_event_gap' in src) > 0 then raise notice 'wild_spawn: já aplicado'; return; end if;

  if position('c_daily_max constant int      := 450;' in src) = 0 then raise exception 'wild_spawn: âncora 1 (teto 450) não encontrada'; end if;
  src := replace(src, 'c_daily_max constant int      := 450;',
    'c_daily_max constant int      := 200;  -- avaliação 23/12/2026: era 450');

  if position('c_min_gap   constant interval := interval ''20 seconds'';' in src) = 0 then raise exception 'wild_spawn: âncora 2 (20 s) não encontrada'; end if;
  src := replace(src, 'c_min_gap   constant interval := interval ''20 seconds'';',
    'c_min_gap   constant interval := interval ''90 seconds'';  -- avaliação 23/12/2026: era 20 s (o site espera 112–337 s)
  c_new_gap   constant interval := interval ''20 seconds'';  -- quem ainda não capturou nenhum: 1º Pokémon em 30–55 s
  c_event_gap constant interval := interval ''30 seconds'';  -- durante evento (o site espera 45–135 s)
  c_event_extra constant int    := 100;                     -- aparições a mais no dia, só enquanto há evento
  v_gap    interval;');

  -- o evento passa a ser lido antes das travas (o intervalo e o teto dependem dele)
  if position('  if v_day.spawns >= c_daily_max then return jsonb_build_object(''ok'', false, ''reason'', ''teto_diario''); end if;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < c_min_gap then
    return jsonb_build_object(''ok'', false, ''reason'', ''muito_cedo'');
  end if;

  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;' in src) = 0 then raise exception 'wild_spawn: âncora 3 (travas + evento) não encontrada'; end if;
  src := replace(src, '  if v_day.spawns >= c_daily_max then return jsonb_build_object(''ok'', false, ''reason'', ''teto_diario''); end if;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < c_min_gap then
    return jsonb_build_object(''ok'', false, ''reason'', ''muito_cedo'');
  end if;

  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;',
'  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;
  if v_day.spawns >= (c_daily_max + (case when v_ev.id is not null then c_event_extra else 0 end)) then
    return jsonb_build_object(''ok'', false, ''reason'', ''teto_diario'');
  end if;
  v_gap := case when v_ev.id is not null then c_event_gap
                when not exists (select 1 from public.wild_catches c where c.user_id = auth.uid()) then c_new_gap
                else c_min_gap end;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < v_gap then
    return jsonb_build_object(''ok'', false, ''reason'', ''muito_cedo'',
      ''retry_in'', greatest(1, ceil(extract(epoch from (v_gap - (now() - v_day.last_spawn_at)))))::int);
  end if;');

  execute src;
  raise notice 'wild_spawn: aplicado';
end $do$;

-- ── PARTE 2: registro dos arremessos para auditar o anel (item 6) ───────
-- Uma linha por arremesso (acertando ou não). Não é apagada: ~1 linha por tentativa, teto de 500 por pessoa por dia.
create table if not exists public.wild_throw_log (
  id        bigserial primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  spawn_id  uuid not null unique,      -- a aparição (wild_spawns.id); unique = um registro por arremesso
  slug      text,
  rarity    text,
  skill     smallint not null,         -- 0 normal, 1 Bom, 2 Ótimo (o que o navegador declarou)
  thrown_at timestamptz not null default now()
);
create index if not exists wild_throw_log_user_time_idx on public.wild_throw_log (user_id, thrown_at);
alter table public.wild_throw_log enable row level security;  -- sem policy: só o SQL Editor / funções do servidor leem
revoke all on public.wild_throw_log from anon, authenticated;
revoke all on sequence public.wild_throw_log_id_seq from anon, authenticated;

create or replace function public.wp_throw_log_on_spawn_used() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.wild_throw_log (user_id, spawn_id, slug, rarity, skill, thrown_at)
  select new.user_id, new.id, new.slug, s.rarity, coalesce(new.skill, 0), coalesce(new.used_at, now())
    from (select 1) x left join public.wild_species s on s.slug = new.slug
  on conflict (spawn_id) do nothing;
  return null;
end; $$;
revoke all on function public.wp_throw_log_on_spawn_used() from public, anon, authenticated;

drop trigger if exists wp_throw_log_spawn_used on public.wild_spawns;
create trigger wp_throw_log_spawn_used
  after update of used_at on public.wild_spawns
  for each row when (old.used_at is null and new.used_at is not null and new.user_id is not null)
  execute function public.wp_throw_log_on_spawn_used();

-- Para conferir (SQL Editor): quem declara "Ótimo" demais em 50+ arremessos nos últimos 30 dias.
--   select user_id, count(*) arremessos, round(100.0 * count(*) filter (where skill = 2) / count(*), 1) pct_otimo,
--          round(100.0 * count(*) filter (where skill = 1) / count(*), 1) pct_bom
--     from public.wild_throw_log where thrown_at > now() - interval '30 days'
--    group by user_id having count(*) >= 50 order by pct_otimo desc;
-- (Janela de Ótimo ~260 ms em 1,4 s: quem joga de verdade fica perto de 20–40%; acima de 60% merece olhar.)

-- ── PARTE 3: missões (itens 8 e 13) ────────────────────────────────────
-- 3a. "Jogue N batalhas até o fim": só fim natural (mesma regra de v_natural em wp_tb_finish)
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wp_mission_on_battle_done()'::regprocedure);
  if position('v_natural' in src) > 0 then raise notice 'wp_mission_on_battle_done: já aplicado'; return; end if;
  if position('  if coalesce((new.state->>''rounds'')::int, 0) >= 1 then perform wp_mission_bump(new.user_id, ''battle_play'', 1); end if;' in src) = 0 then
    raise exception 'wp_mission_on_battle_done: âncora (rounds >= 1) não encontrada';
  end if;
  src := replace(src, '  if coalesce((new.state->>''rounds'')::int, 0) >= 1 then perform wp_mission_bump(new.user_id, ''battle_play'', 1); end if;',
'  -- avaliação 23/12/2026: desistir, fechar ou deixar o tempo acabar não conta como batalha até o fim
  if new.winner = ''p'' or coalesce((new.state->>''rounds'')::int, 0) >= 60
     or not exists (select 1 from jsonb_array_elements(coalesce(new.state->''team'', ''[]''::jsonb)) t where (t->>''hp'')::int > 0) then
    perform wp_mission_bump(new.user_id, ''battle_play'', 1); -- v_natural
  end if;');
  execute src;
  raise notice 'wp_mission_on_battle_done: aplicado';
end $do$;

-- 3b. bonus_ultraball -> bonus_greatball (o valor sempre foi Great Ball). Mudar o nome de uma coluna de retorno exige
-- apagar e recriar a função; quem a usa (wild_missions e wild_mission_claim) é trocado na mesma transação.
do $do$
declare src text; fn text;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'wp_mission_counts' and 'bonus_greatball' = any (p.proargnames)) then
    raise notice 'wp_mission_counts: já aplicado';
  else
    drop function public.wp_mission_counts();
    create function public.wp_mission_counts() returns table (daily int, weekly int, bonus_greatball int)
      language sql immutable set search_path = public as $f$ select 3, 2, 1 $f$;
    revoke all on function public.wp_mission_counts() from public, anon, authenticated;
    raise notice 'wp_mission_counts: recriada com bonus_greatball';
  end if;

  foreach fn in array array['public.wild_missions()', 'public.wild_mission_claim(text)'] loop
    src := pg_get_functiondef(fn::regprocedure);
    if position('bonus_ultraball' in src) = 0 then raise notice '%: já usa bonus_greatball', fn; continue; end if;
    if position('(select bonus_ultraball from wp_mission_counts())' in src) = 0 then raise exception '%: âncora bonus_ultraball não encontrada', fn; end if;
    src := replace(src, '(select bonus_ultraball from wp_mission_counts())', '(select bonus_greatball from wp_mission_counts())');
    if position('bonus_ultraball' in src) > 0 then raise exception '%: sobrou bonus_ultraball fora da âncora', fn; end if;
    execute src;
    raise notice '%: atualizada', fn;
  end loop;
end $do$;

-- ── PARTE 4: permissões e search_path (item 14) ────────────────────────
-- O site só lê as tabelas wild_* (select com RLS do dono) e grava por RPC (security definer). Escrita direta fica fechada
-- mesmo que alguém crie uma policy permissiva por engano. service_role e postgres não mudam.
do $do$
declare r record; n int := 0;
begin
  for r in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relname like 'wild\_%' loop
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', r.relname);
    n := n + 1;
  end loop;
  raise notice 'escrita direta revogada em % tabelas wild_*', n;

  n := 0;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname like 'wp\_%' and p.prokind = 'f'
              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%') loop
    execute format('alter function %s set search_path = public', r.f);
    n := n + 1;
  end loop;
  raise notice 'search_path fixado em % funções wp_*', n;
end $do$;

-- ── Conferência ────────────────────────────────────────────────────────
select 'wild_spawn com 90 s' as item, position('c_event_gap' in pg_get_functiondef('public.wild_spawn()'::regprocedure)) > 0 as ok
union all select 'gatilho do registro do anel', exists (select 1 from pg_trigger where tgname = 'wp_throw_log_spawn_used')
union all select 'missão até o fim sem desistência', position('v_natural' in pg_get_functiondef('public.wp_mission_on_battle_done()'::regprocedure)) > 0
union all select 'bonus_greatball', position('bonus_ultraball' in pg_get_functiondef('public.wild_mission_claim(text)'::regprocedure)
                                              || pg_get_functiondef('public.wild_missions()'::regprocedure)) = 0
union all select 'sem escrita direta em wild_*', not exists (select 1 from information_schema.role_table_grants
                   where table_schema = 'public' and table_name like 'wild\_%' and grantee in ('anon', 'authenticated')
                     and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))
union all select 'search_path em todas as wp_*', not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                   where s.nspname = 'public' and p.proname like 'wp\_%' and p.prokind = 'f'
                     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%'));

-- ── Código morto no banco (só listado; NÃO apagar sem o dono confirmar) ──
--   wp_battle_duel(jsonb, jsonb)          duelo automático antigo; nada chama
--   battle_random_opponent()              só lança erro ("atualize a página")
--   release_wild_pokemon(uuid)            v1; o site usa release_wild_pokemon_v2
--   wp_roll_stat(int), wp_roll_stat_pct(int, numeric)   rolagem antiga (antes do item 12)
--   wp_tb_finish: c_paid_wins / v_xp      sempre 0
--   catch_wild_pokemon: p_release_id (o site não manda; esse caminho não tira o Pokémon da equipe) e
--                       p_pokemon_slug / p_dex / p_rarity (ignorados; vale a aparição)
--   tabela wild_backpack_stats_antes_item12   backup dos atributos antes do item 12
