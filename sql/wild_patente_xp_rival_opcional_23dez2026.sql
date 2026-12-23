-- =====================================================================
-- OPCIONAL (23/12/2026) — só aplicar se o Eduardo aprovar. Depende do item 20 (temporadas) já aplicado.
-- XP de batalha mais justo:
--   * Vitória: 15 a 40 XP pela força do rival (média dos stats dos Pokémon do rival ÷ média dos seus,
--     na hora em que a batalha começou). Rival igual = 25; rival 40% mais fraco = 15; 60% mais forte = 40.
--   * XP de vitória só nas 15 primeiras vitórias do dia (Brasília). Depois disso a vitória conta no
--     retrospecto e no ranking da Início, mas não dá XP de batalha.
--   * Desistir, fechar a janela ou deixar o tempo acabar: conta como derrota (já contava) e tira 10 XP
--     da temporada — sem cair de patente no mês (para no piso da patente atual). O XP de carreira não cai.
--   * Derrota lutada até o fim continua +5.
--   Funções existentes alteradas (por âncora): wp_tb_finish.
--   Funções novas: wp_battle_win_xp, wp_battle_rank_penalty.
--   Idempotente: pode rodar de novo.
-- =====================================================================
begin;

do $do$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wild_battle_rank' and column_name = 'season_xp') then
    raise exception 'Aplique antes o item 20 (wild_temporadas_item20_23dez2026.sql).';
  end if;
end $do$;

-- XP da vitória pela força do rival (state da sessão: team = meus, foes = rival)
create or replace function public.wp_battle_win_xp(p_state jsonb) returns int
language sql immutable set search_path = public as $$
  with s as (
    select
      (select avg(((f->>'hpstat')::numeric + (f->>'atk')::numeric + (f->>'def')::numeric + (f->>'spd')::numeric + (f->>'crit')::numeric) / 5)
         from jsonb_array_elements(coalesce(p_state->'team', '[]'::jsonb)) f) as me,
      (select avg(((f->>'hpstat')::numeric + (f->>'atk')::numeric + (f->>'def')::numeric + (f->>'spd')::numeric + (f->>'crit')::numeric) / 5)
         from jsonb_array_elements(coalesce(p_state->'foes', '[]'::jsonb)) f) as foe
  )
  select case when coalesce(me, 0) <= 0 or foe is null then 25
              else greatest(15, least(40, round(25 + (foe / me - 1) * 25)))::int end
  from s;
$$;
revoke execute on function public.wp_battle_win_xp(jsonb) from public, anon, authenticated;

-- Tira XP da temporada (nunca abaixo do piso da patente atual; carreira não muda) e devolve o mesmo formato do rank_add
create or replace function public.wp_battle_rank_penalty(p_user uuid, p_xp int, p_rank jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row  public.wild_battle_rank;
  v_old  int;
  v_info jsonb;
begin
  select * into v_row from public.wild_battle_rank where user_id = p_user for update;
  if not found then return p_rank; end if;
  v_old := v_row.season_xp;
  update public.wild_battle_rank
     set season_xp = greatest((public.wp_battle_rank_info(season_xp)->>'floor')::int, season_xp - greatest(p_xp, 0)), updated_at = now()
   where user_id = p_user returning * into v_row;
  v_info := public.wp_battle_rank_info(v_row.season_xp);
  return coalesce(p_rank, '{}'::jsonb) || v_info || jsonb_build_object('gained', v_row.season_xp - v_old, 'rank_up', false);
end; $$;
revoke execute on function public.wp_battle_rank_penalty(uuid, int, jsonb) from public, anon, authenticated;

do $do$
declare src text;
  c_old constant text := 'v_rank := public.wp_battle_rank_add(v_s.user_id, case when p_winner = ''p'' then 25 when v_natural then 5 else 0 end, p_winner = ''p'');';
begin
  src := pg_get_functiondef('public.wp_tb_finish(uuid,text)'::regprocedure);
  if position('wp_battle_win_xp' in src) > 0 then raise notice 'wp_tb_finish: já aplicado'; return; end if;
  if position(c_old in src) = 0 then raise exception 'âncora de wp_tb_finish não encontrada'; end if;
  src := replace(src, c_old,
    '-- opcional 23/12: vitória 15 a 40 pela força do rival, só nas 15 primeiras vitórias do dia; desistência -10 na temporada'
    || chr(10) || '  v_rank := public.wp_battle_rank_add(v_s.user_id, case when p_winner = ''p'' then (case when v_paid <= 15 then public.wp_battle_win_xp(v_s.state) else 0 end) when v_natural then 5 else 0 end, p_winner = ''p'');'
    || chr(10) || '  if p_winner <> ''p'' and not v_natural then v_rank := public.wp_battle_rank_penalty(v_s.user_id, 10, v_rank); end if;');
  execute src;
end $do$;
revoke execute on function public.wp_tb_finish(uuid, text) from public, anon, authenticated;

commit;
