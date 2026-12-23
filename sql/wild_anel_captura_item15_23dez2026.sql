-- =====================================================================
-- Minigame item 15 (23/12/2026): habilidade na captura — o anel que encolhe
--   * Depois de escolher a bola, um anel encolhe em volta do Pokémon; o jogador toca para lançar.
--     Anel no centro = "Ótimo!" (+10 pontos de chance), na faixa do meio = "Bom" (+5), fora = chance normal.
--   * O servidor não tem como conferir o tempo do toque: o resultado do navegador é só uma declaração.
--     Por isso o bônus é pequeno e com teto: nunca passa de 99% e não vale para a Master Ball.
--   * Parâmetro novo e opcional em catch_wild_pokemon: p_skill (0 normal, 1 Bom, 2 Ótimo; qualquer outro valor = 0).
--     O site antigo (em cache) não manda p_skill e continua funcionando com a chance normal.
--   * O valor declarado fica gravado na aparição (wild_spawns.skill) para dar para acompanhar quem só tira "Ótimo".
-- Pode rodar mais de uma vez. Rodar ANTES de publicar o site novo (o site novo manda p_skill).
-- Rodar em 3 partes no SQL Editor (1: coluna e função do bônus; 2: catch_wild_pokemon; 3: permissões e conferência).
-- =====================================================================

-- ── PARTE 1: coluna e função do bônus ─────────────────────────────────
alter table public.wild_spawns add column if not exists skill smallint;

-- bônus (em fração) do arremesso: Bom +0,05, Ótimo +0,10; teto de 0,99; Master Ball sem bônus
create or replace function public.wp_skill_chance(p_tier text, p_rarity text, p_skill smallint) returns numeric
language sql immutable set search_path = public as $$
  select case
    when p_tier = 'masterball' then public.wp_catch_rate(p_tier, p_rarity)
    else least(
      greatest(public.wp_catch_rate(p_tier, p_rarity), 0.99),   -- o que já é 0,99 ou mais não muda
      public.wp_catch_rate(p_tier, p_rarity) * case coalesce(p_skill, 0) when 2 then 1.25 when 1 then 1.12 else 1 end  -- escolha do Eduardo: proporcional
    )
  end::numeric;
$$;
revoke all on function public.wp_skill_chance(text, text, smallint) from public, anon;
grant execute on function public.wp_skill_chance(text, text, smallint) to authenticated;

-- ── PARTE 2: catch_wild_pokemon ganha p_skill (troca de assinatura numa transação só) ──
-- Acrescentar um parâmetro cria uma função nova (outra assinatura). Se as duas ficassem, a chamada do site com
-- argumentos nomeados ficaria ambígua. Então: cria a nova a partir do texto atual (com âncoras exatas) e apaga a
-- antiga no mesmo bloco — se qualquer âncora faltar, nada muda.
do $do$
declare src text;
begin
  if to_regprocedure('public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint)') is not null then
    if to_regprocedure('public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid)') is not null then
      drop function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid);
      raise notice 'já aplicado; a assinatura antiga que tinha voltado foi apagada';
    else
      raise notice 'já aplicado';
    end if;
    return;
  end if;

  src := pg_get_functiondef('public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid)'::regprocedure);
  if position('v_candy' in src) = 0 then raise exception 'rode antes o SQL do item 13 (doces)'; end if;

  if position('p_spawn_id uuid DEFAULT NULL::uuid)' in src) = 0 then raise exception 'âncora 1 (assinatura) não encontrada'; end if;
  src := replace(src, 'p_spawn_id uuid DEFAULT NULL::uuid)', 'p_spawn_id uuid DEFAULT NULL::uuid, p_skill smallint DEFAULT 0)');

  if position('v_chance  := wp_catch_rate(p_tier, v_sp.rarity);' in src) = 0 then raise exception 'âncora 2 (chance) não encontrada'; end if;
  src := replace(src, 'v_chance  := wp_catch_rate(p_tier, v_sp.rarity);',
    'v_chance  := wp_skill_chance(p_tier, v_sp.rarity, p_skill); -- item 15: anel (Bom x1,12, Ótimo x1,25, teto 99%, Master Ball fora)');

  if position('update wild_spawns set used_at = now() where id = v_spawn.id;' in src) = 0 then raise exception 'âncora 3 (spawn usado) não encontrada'; end if;
  src := replace(src, 'update wild_spawns set used_at = now() where id = v_spawn.id;',
    'update wild_spawns set used_at = now(), skill = case when p_skill in (1, 2) then p_skill else 0 end where id = v_spawn.id;');

  execute src;
  drop function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid);
end $do$;

-- ── PARTE 3: permissões e conferência ─────────────────────────────────
revoke all on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint) from public, anon;
grant execute on function public.catch_wild_pokemon(text,smallint,text,text,uuid,uuid,smallint) to authenticated;

-- deve mostrar UMA linha só, com p_skill no fim
select pg_get_function_identity_arguments(oid) as assinatura from pg_proc
 where proname = 'catch_wild_pokemon' and pronamespace = 'public'::regnamespace;

-- acompanhamento (opcional): quem declara "Ótimo" demais nas últimas 24 h (aparições ficam 1 dia)
-- select user_id, count(*) as arremessos, round(avg((skill = 2)::int) * 100) as pct_otimo
--   from wild_spawns where used_at is not null group by user_id having count(*) >= 20 order by pct_otimo desc;
