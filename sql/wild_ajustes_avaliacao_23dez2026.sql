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

