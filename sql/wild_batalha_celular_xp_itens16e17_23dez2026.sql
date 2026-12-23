-- =====================================================================
-- Minigame itens 16 e 17 (23/12/2026)
--   Item 16 (celular e visual da batalha) é só no wild_pokemon.js — nada aqui.
--   Item 17: XP de batalha separado do título de colecionador.
--     * A batalha para de dar XP de colecionador (user_progress / nível e título do topo do site).
--       O XP que cada um já ganhou em batalhas continua onde está — ninguém perde nada.
--     * Novo "Rank de batalha" próprio, na tabela wild_battle_rank:
--         vitória +25 XP de batalha; derrota lutada até o fim +5; desistir, fechar ou deixar o tempo acabar 0.
--         Iniciante 0 · Treinador 250 · Veterano 1.000 · Ás 2.500 · Mestre 6.000
--     * Quem já batalhou começa com o histórico: 25 × vitórias + 5 × derrotas
--       (vitórias/derrotas = o maior entre o retrospecto da mochila e o registro de batalhas).
--     * As conquistas de batalha (Primeira vitória, Veterano) continuam como estão.
--   Idempotente: pode rodar de novo sem duplicar nada. Rodar o arquivo inteiro de uma vez.
--   Publicar junto com o wild_pokemon.js do mesmo commit.
-- =====================================================================
begin;

-- ── PARTE 1: tabela do rank de batalha ───────────────────────────────
create table if not exists public.wild_battle_rank (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  battle_xp   int not null default 0 check (battle_xp >= 0),
  wins        int not null default 0,
  losses      int not null default 0,
  backfill_xp int not null default 0,   -- quanto veio do histórico no dia da mudança (só para conferência)
  updated_at  timestamptz not null default now()
);
alter table public.wild_battle_rank enable row level security;
drop policy if exists wild_battle_rank_select_own on public.wild_battle_rank;
create policy wild_battle_rank_select_own on public.wild_battle_rank for select using (auth.uid() = user_id);
revoke insert, update, delete, truncate on public.wild_battle_rank from anon, authenticated;
revoke all on public.wild_battle_rank from anon;
grant select on public.wild_battle_rank to authenticated;

-- ── PARTE 2: funções do rank ─────────────────────────────────────────
-- Faixas do rank (mesma lista do WP_BATTLE_RANKS no wild_pokemon.js)
create or replace function public.wp_battle_rank_info(p_xp int) returns jsonb
language sql immutable set search_path = public as $$
  with r(lvl, name, min_xp) as (values (1, 'Iniciante', 0), (2, 'Treinador', 250), (3, 'Veterano', 1000), (4, 'Ás', 2500), (5, 'Mestre', 6000)),
  cur as (select * from r where min_xp <= greatest(coalesce(p_xp, 0), 0) order by min_xp desc limit 1),
  nxt as (select r.* from r, cur where r.lvl = cur.lvl + 1)
  select jsonb_build_object('xp', greatest(coalesce(p_xp, 0), 0), 'level', cur.lvl, 'name', cur.name, 'floor', cur.min_xp,
           'next_name', (select name from nxt), 'next_at', (select min_xp from nxt))
  from cur;
$$;
revoke execute on function public.wp_battle_rank_info(int) from public, anon;
grant execute on function public.wp_battle_rank_info(int) to authenticated;

-- Soma o resultado de uma batalha no rank (só chamada de dentro do wp_tb_finish)
create or replace function public.wp_battle_rank_add(p_user uuid, p_xp int, p_won boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_before int;
  v_row    public.wild_battle_rank;
  v_info   jsonb;
begin
  select battle_xp into v_before from public.wild_battle_rank where user_id = p_user;
  insert into public.wild_battle_rank as r (user_id, battle_xp, wins, losses, updated_at)
  values (p_user, greatest(coalesce(p_xp, 0), 0), case when p_won then 1 else 0 end, case when p_won then 0 else 1 end, now())
  on conflict (user_id) do update
    set battle_xp  = r.battle_xp + excluded.battle_xp,
        wins       = r.wins + excluded.wins,
        losses     = r.losses + excluded.losses,
        updated_at = now()
  returning * into v_row;
  v_info := public.wp_battle_rank_info(v_row.battle_xp);
  return v_info || jsonb_build_object('gained', greatest(coalesce(p_xp, 0), 0), 'wins', v_row.wins, 'losses', v_row.losses,
    'rank_up', (public.wp_battle_rank_info(coalesce(v_before, 0))->>'level')::int < (v_info->>'level')::int);
end; $$;
revoke execute on function public.wp_battle_rank_add(uuid, int, boolean) from public, anon, authenticated;

-- ── PARTE 3: histórico de quem já batalhou ───────────────────────────
-- Só cria a linha de quem ainda não tem (rodar de novo não soma outra vez).
-- Só contam as batalhas que a pessoa começou (é o que o retrospecto da mochila sempre contou).
insert into public.wild_battle_rank (user_id, battle_xp, wins, losses, backfill_xp, updated_at)
select h.user_id, 25 * h.w + 5 * h.l, h.w, h.l, 25 * h.w + 5 * h.l, now()
from (
  select u.user_id,
         greatest(coalesce(max(lo.wins), 0),   coalesce(max(lg.w), 0))::int as w,
         greatest(coalesce(max(lo.losses), 0), coalesce(max(lg.l), 0))::int as l
  from (select user_id from public.wild_loadout
        union select attacker_id from public.wild_battle_log where attacker_id is not null) u
  left join public.wild_loadout lo on lo.user_id = u.user_id
  left join (select attacker_id,
                    count(*) filter (where winner_id = attacker_id) as w,
                    count(*) filter (where loser_id  = attacker_id) as l
             from public.wild_battle_log where attacker_id is not null group by attacker_id) lg on lg.attacker_id = u.user_id
  where exists (select 1 from auth.users au where au.id = u.user_id)
  group by u.user_id
) h
where h.w + h.l > 0
on conflict (user_id) do nothing;

-- ── PARTE 4: wp_tb_finish — sem XP de colecionador, com XP de batalha ──
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.wp_tb_finish(uuid,text)'::regprocedure);
  if position('wp_battle_rank_add' in src) > 0 then raise notice 'wp_tb_finish: já aplicado'; return; end if;

  if position('v_me_wins int;' in src) = 0 then raise exception 'wp_tb_finish: âncora 1 não encontrada'; end if;
  src := replace(src, 'v_me_wins int;', 'v_me_wins int;' || chr(10) || '  v_natural boolean;' || chr(10) || '  v_rank    jsonb;');

  if position('      v_xp := c_win_xp;' || chr(10) || '      perform public.xp_award(v_s.user_id, ''wild_battle'', gen_random_uuid()::text, c_win_xp);' in src) = 0 then
    raise exception 'wp_tb_finish: âncora 2 não encontrada';
  end if;
  src := replace(src, '      v_xp := c_win_xp;' || chr(10) || '      perform public.xp_award(v_s.user_id, ''wild_battle'', gen_random_uuid()::text, c_win_xp);',
    '      v_xp := 0; -- item 17 (23/12/2026): batalha não dá mais XP de colecionador; vai para o rank de batalha');

  if position('  return jsonb_build_object(''winner'', p_winner, ''xp'', v_xp,' in src) = 0 then raise exception 'wp_tb_finish: âncora 3 não encontrada'; end if;
  src := replace(src, '  return jsonb_build_object(''winner'', p_winner, ''xp'', v_xp,',
       '  -- item 17: rank de batalha. Vitória +25; derrota lutada até o fim (todos caíram ou limite de rodadas) +5;' || chr(10)
    || '  -- desistir, fechar a janela, abrir outra batalha ou deixar o tempo acabar não dá XP de batalha.' || chr(10)
    || '  v_natural := p_winner = ''p'' or coalesce((v_s.state->>''rounds'')::int, 0) >= 60' || chr(10)
    || '    or not exists (select 1 from jsonb_array_elements(v_s.state->''team'') t where (t->>''hp'')::int > 0);' || chr(10)
    || '  v_rank := public.wp_battle_rank_add(v_s.user_id, case when p_winner = ''p'' then 25 when v_natural then 5 else 0 end, p_winner = ''p'');' || chr(10)
    || '  return jsonb_build_object(''winner'', p_winner, ''xp'', v_xp, ''battle'', v_rank,');

  execute src;
end $do$;
revoke all on function public.wp_tb_finish(uuid, text) from public, anon, authenticated;

commit;

-- Conferência (opcional):
-- select count(*) as pessoas, sum(backfill_xp) as xp_do_historico,
--        count(*) filter (where (wp_battle_rank_info(battle_xp)->>'level')::int = 5) as mestres
-- from public.wild_battle_rank;
