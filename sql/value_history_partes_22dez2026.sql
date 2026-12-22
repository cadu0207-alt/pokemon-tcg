-- 22/12/2026 · Gráfico do Dashboard com escolha: tudo, coleções, Pokédex ou personalizados.
-- scripts/snapshot_value.js passa a gravar as três partes junto do total. Registros antigos ficam nulos
-- (o total deles era só das coleções). Aplicado pelo MCP como value_history_partes_22dez2026.
alter table public.value_history
  add column if not exists val_col numeric(12,2),
  add column if not exists val_dex numeric(12,2),
  add column if not exists val_cb numeric(12,2);
