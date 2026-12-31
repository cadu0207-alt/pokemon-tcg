-- 31/12/2026: fichários personalizados com muitas cartas marcadas não salvavam mais
-- ("Não foi possível salvar"). O limite de tamanho de filter_config (onde ficam as marcações
-- manual_owned) era 20 KB e um fichário com ~170 cartas marcadas já passava disso.
-- Limite novo: 400 KB, o mesmo de card_ids.
alter table public.custom_binders drop constraint custom_binders_textos_chk;
alter table public.custom_binders add constraint custom_binders_textos_chk check (
  ((cover_color is null) or (cover_color = '') or (cover_color ~* '^#[0-9a-f]{6}$'))
  and (char_length(coalesce(name, '')) <= 120)
  and (coalesce(name, '') !~ '[<>]')
  and (char_length(coalesce(emoji, '')) <= 16)
  and (pg_column_size(card_ids) <= 400000)
  and (pg_column_size(filter_config) <= 400000)
) not valid;
