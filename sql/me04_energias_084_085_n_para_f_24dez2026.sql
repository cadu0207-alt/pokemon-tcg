-- 24/12/2026 (Alice, grupo do MyDeck: "Não tem a versão foil")
-- ME04 Caos Ascendente 084 (Energia Água Borbulhante) e 085 (Energia Metálica Magnética) são Rara:
-- impressas em holo (F) e reverse (RH), sem versão normal. Fontes: lista do set na Bulbapedia (Chaos Rising,
-- 084/085/086 = Rare) e Pokellector (Rare, com reverse). O catálogo tinha as duas como Comum (N + RH).
-- Mesmo método de migracao_rara_holo_n_para_f.sql: a marca :N vira :F (quantidade, qualidade e origem ficam).
-- Rodar ANTES de publicar o cards/cards_me04.js novo. Em 24/12 não existia nenhuma marca :F dessas duas cartas.
begin;

-- catálogo do servidor (XP, set completo, master set): N vira F e a raridade vira Rara
update card_catalog set ver = 'F' where set_code = 'me04' and n in ('084','085') and ver = 'N'
  and not exists (select 1 from card_catalog c2 where c2.set_code = 'me04' and c2.n = card_catalog.n and c2.ver = 'F');
update card_catalog set rare = 'Rara' where set_code = 'me04' and n in ('084','085');

-- XP antes da coleção: o gatilho trg_award_card_xp vê o evento já renomeado e não credita de novo
update xp_events x set card_key = replace(x.card_key, ':N', ':F')
where x.card_key in ('me04:084:N','me04:085:N')
  and not exists (select 1 from xp_events f where f.user_id = x.user_id and f.event_type = x.event_type and f.card_key = replace(x.card_key, ':N', ':F'));

-- se um dia existir :F junto com :N para a mesma pessoa, soma no F e apaga o N
update collection f set quantity = coalesce(f.quantity,1) + coalesce(n.quantity,1)
from collection n
where n.user_id = f.user_id
  and n.slot_key in ('me04:084:N','me04:085:N')
  and f.slot_key = replace(n.slot_key, ':N', ':F');
delete from collection n
using collection f
where n.user_id = f.user_id
  and n.slot_key in ('me04:084:N','me04:085:N')
  and f.slot_key = replace(n.slot_key, ':N', ':F');

update collection set slot_key = replace(slot_key, ':N', ':F')
where slot_key in ('me04:084:N','me04:085:N');

-- histórico de preço segue a carta
-- (chaves únicas: card_price_history (slot_key,date) e xp_events (user_id,event_type,card_key); só renomeia sem colisão)
update card_price_history h set slot_key = replace(h.slot_key, ':N', ':F')
where h.slot_key in ('me04:084:N','me04:085:N')
  and not exists (select 1 from card_price_history f where f.slot_key = replace(h.slot_key, ':N', ':F') and f.date = h.date);

commit;

-- Conferência: deve voltar 0 linhas com :N e as marcas em :F
-- select slot_key, count(*) from collection where slot_key ~ '^me04:08[45]:' group by 1 order by 1;
