-- 22/12/2026 · Dashboard focado em valor
-- 1) binder_progress_save: o upsert direto na tabela era recusado (403); agora a gravação é por esta função
--    (security definer), que confere se o fichário é da pessoa ou cooperativo dela e limpa os campos.
-- 2) binder_progress ganhou val (valor das cartas marcadas), falta (valor das que faltam) e items
--    ({"set:numero:versão": [unidades, preço]}, só Pokédex e personalizados isolados), usados pelo Dashboard e
--    por scripts/snapshot_value.js para somar tudo sem contar a mesma carta duas vezes.
-- Aplicado pelo MCP como binder_progress_save_rpc_22dez2026 e binder_progress_valor_22dez2026.
alter table public.binder_progress
  add column if not exists val numeric(12,2) not null default 0,
  add column if not exists falta numeric(12,2) not null default 0,
  add column if not exists items jsonb;
-- (corpo completo da função: ver migração binder_progress_valor_22dez2026 no Supabase)
