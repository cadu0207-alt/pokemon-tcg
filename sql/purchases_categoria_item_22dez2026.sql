-- 22/12/2026 · Compras de qualquer coisa do site: produto selado, carta avulsa, sleeve, moeda, deck, acessório ou outro.
-- item_ref guarda o item escolhido na busca ({k:'card',set,n,ver} ou {k:'sleeve'|'coin'|'deck',id}, mais img e sub).
-- Aplicado pelo MCP como purchases_categoria_item_22dez2026. RLS continua own_purchases (só a própria pessoa).
alter table public.purchases
  add column if not exists categoria text,
  add column if not exists item_ref jsonb,
  add column if not exists qty integer not null default 1;
alter table public.purchases add constraint purchases_categoria_ck check (categoria is null or categoria in ('selado','carta','sleeve','moeda','deck','acessorio','outro'));
alter table public.purchases add constraint purchases_item_ref_ck check (item_ref is null or (jsonb_typeof(item_ref) = 'object' and pg_column_size(item_ref) < 2000));
alter table public.purchases add constraint purchases_qty_ck check (qty between 1 and 10000);
alter table public.purchases add constraint purchases_text_len_ck check (char_length(product) between 1 and 200 and char_length(tipo) <= 80) not valid;
