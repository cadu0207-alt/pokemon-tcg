-- ════════════════════════════════════════════════════════════════════════════════════
-- PERFIL: COLEÇÕES VISÍVEIS — 17/12/2026
-- • perfil_listas(): coleções, fichários personalizados, decks, séries de sleeves e fichários
--   de sleeves de uma pessoa, com o que ela tem (o site calcula o progresso com os mesmos dados
--   de cartas do Dashboard/Fichários).
-- • profile_me / profile_public passam a devolver essas listas (no público, só as partes
--   liberadas: "colecao" = coleções + fichários, "sleeves" = séries + fichários de sleeves,
--   "decks" = decks).
-- • profile_open(): quem vê um perfil público abre qualquer coleção/fichário em modo só
--   leitura. Reaproveita os links de compartilhamento que já existem (binder_shares e
--   sleeve_shares), marcados com profile_ref; um por item, atualizado a cada abertura.
--   Quando a pessoa fecha o perfil, desliga uma parte ou gera link novo, esses links somem.
-- • profile_public_deck(): cartas de um deck para a página de Decks em modo só leitura.
-- ════════════════════════════════════════════════════════════════════════════════════

alter table public.binder_shares add column if not exists profile_ref text;
alter table public.sleeve_shares add column if not exists profile_ref text;
create unique index if not exists binder_shares_profile_ref_uq on public.binder_shares (user_id, profile_ref) where profile_ref is not null;
create unique index if not exists sleeve_shares_profile_ref_uq on public.sleeve_shares (user_id, profile_ref) where profile_ref is not null;

-- ── listas ──
create or replace function public.perfil_listas(u uuid, p_cards boolean, p_decks boolean, p_sleeves boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb;
begin
  if p_cards then
    r := r || jsonb_build_object(
      'colecoes', coalesce((
        select jsonb_object_agg(pre, keys) from (
          select split_part(slot_key, ':', 1) pre,
                 jsonb_agg(substr(slot_key, length(split_part(slot_key, ':', 1)) + 2)) keys
          from public.collection
          where user_id = u and coalesce(quantity, 1) > 0
            and slot_key ~ '^[a-z0-9]+(-[a-z]{2})?:'
          group by 1) x), '{}'::jsonb),
      'ficharios', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', b.id, 'nome', b.name, 'emoji', b.emoji, 'cor', b.cover_color,
          'cor2', b.filter_config->>'cover_color_2',
          'tipo', coalesce(b.filter_config->>'type', 'manual'),
          'fav', coalesce((b.filter_config->>'favorites')::boolean, false),
          'dex', case when coalesce(b.filter_config->>'custom_dex', b.filter_config->>'dex', '') ~ '^[0-9]{1,4}$'
                      then coalesce(b.filter_config->>'custom_dex', b.filter_config->>'dex')::int end,
          'cartas', coalesce((select jsonb_agg(jsonb_build_object('set', e->>'set', 'n', e->>'n'))
                              from jsonb_array_elements(case when jsonb_typeof(b.card_ids) = 'array' then b.card_ids else '[]'::jsonb end) e
                              where e ? 'set' and e ? 'n'), '[]'::jsonb),
          'tem', coalesce((select jsonb_agg(substr(k, length('mcb:' || b.id::text || ':') + 1))
                           from jsonb_each(case when jsonb_typeof(b.filter_config->'manual_owned') = 'object' then b.filter_config->'manual_owned' else '{}'::jsonb end) m(k, v)
                           where k like 'mcb:' || b.id::text || ':%'
                             and (jsonb_typeof(v) <> 'object' or coalesce((v->>'qty')::numeric, 1) > 0)), '[]'::jsonb),
          'dex_tem', (select count(*) from public.collection c where c.user_id = u and c.slot_key like 'dex-' || b.id::text || ':%')
        ) order by coalesce((b.filter_config->>'favorites')::boolean, false) desc, b.created_at)
        from public.custom_binders b where b.user_id = u), '[]'::jsonb));
  end if;
  if p_decks then
    r := r || jsonb_build_object('decks', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.name, 'formato', d.format,
             'total', (select coalesce(sum((x->>1)::int), 0) from jsonb_array_elements(case when jsonb_typeof(d.cards) = 'array' then d.cards else '[]'::jsonb end) x where jsonb_typeof(x) = 'array'))
             order by d.updated_at desc)
      from public.user_decks d where d.user_id = u), '[]'::jsonb));
  end if;
  if p_sleeves then
    r := r || jsonb_build_object(
      'series', coalesce((
        select jsonb_agg(jsonb_build_object('nome', s.series, 'total', s.total, 'tem', s.tem, 'cat', s.cat) order by (s.tem = s.total) desc, s.tem::numeric / greatest(s.total, 1) desc, s.series)
        from (
          select sl.series, count(*) total, mode() within group (order by sl.category) cat,
                 count(*) filter (where exists (select 1 from public.user_sleeves us where us.user_id = u and us.sleeve_id = sl.id and coalesce(us.qty, 1) > 0)) tem
          from public.sleeves sl where sl.status = 'approved' and sl.series is not null
          group by sl.series) s
        where s.tem > 0 or exists (select 1 from public.sleeve_goals g where g.user_id = u and g.series = s.series)), '[]'::jsonb),
      'ficharios_sleeves', coalesce((
        select jsonb_agg(jsonb_build_object('id', b.id, 'nome', b.name, 'cor', b.color, 'cor2', b.color2, 'fav', coalesce(b.is_favorites, false),
               'total', coalesce(array_length(b.sleeve_ids, 1), 0),
               'tem', (select count(*) from unnest(coalesce(b.sleeve_ids, '{}'::uuid[])) i
                       where jsonb_typeof(b.owned) = 'object' and b.owned ? i::text))
               order by coalesce(b.is_favorites, false) desc, b.created_at)
        from public.sleeve_binders b where b.user_id = u), '[]'::jsonb));
  end if;
  return r;
end $$;
revoke all on function public.perfil_listas(uuid, boolean, boolean, boolean) from public, anon, authenticated;

-- ── limpeza dos links criados pelo perfil ──
create or replace function public.perfil_limpa_links(u uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare ps public.profile_settings;
begin
  select * into ps from public.profile_settings where user_id = u;
  if not found or not ps.is_public or not coalesce((ps.show->>'colecao')::boolean, false) then
    delete from public.binder_shares where user_id = u and profile_ref is not null;
  end if;
  if not found or not ps.is_public or not coalesce((ps.show->>'sleeves')::boolean, false) then
    delete from public.sleeve_shares where user_id = u and profile_ref is not null;
  end if;
end $$;
revoke all on function public.perfil_limpa_links(uuid) from public, anon, authenticated;

create or replace function public.profile_settings_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.perfil_limpa_links(new.user_id);
  if tg_op = 'UPDATE' and new.public_token is distinct from old.public_token then
    delete from public.binder_shares where user_id = new.user_id and profile_ref is not null;
    delete from public.sleeve_shares where user_id = new.user_id and profile_ref is not null;
  end if;
  return null;
end $$;
revoke all on function public.profile_settings_after() from public, anon, authenticated;
drop trigger if exists profile_settings_after on public.profile_settings;
create trigger profile_settings_after after insert or update on public.profile_settings
  for each row execute function public.profile_settings_after();

-- ── profile_me com as listas ──
create or replace function public.profile_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); ps public.profile_settings; r jsonb;
begin
  if me is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  select * into ps from public.profile_settings where user_id = me;
  r := public.perfil_stats(me) || jsonb_build_object(
    'listas',      public.perfil_listas(me, true, true, true),
    'nome',        (select display_name from public.profiles where user_id = me),
    'avatar_dex',  ps.avatar_dex,
    'bio',         ps.bio,
    'uf',          ps.uf,
    'is_public',   coalesce(ps.is_public, false),
    'show',        coalesce(ps.show, '{}'::jsonb),
    'public_token', ps.public_token,
    'valor_colecao', (select total_value from public.value_history where user_id = me order by date desc limit 1),
    'dias_ativos',  (select count(*) from public.site_visits where user_id = me),
    'comentarios',  (select count(*) from public.pokemon_news_comments where user_id = me),
    'capturados',   coalesce((select jsonb_agg(jsonb_build_object('dex', c.dex, 'slug', c.pokemon_slug, 'nome', coalesce(s.name, c.pokemon_slug)) order by c.dex)
                     from public.wild_catches c left join public.wild_species s on s.slug = c.pokemon_slug
                     where c.user_id = me), '[]'::jsonb)
  );
  return r;
end $$;

-- ── profile_public com as listas liberadas ──
create or replace function public.profile_public(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ps public.profile_settings; st jsonb; sh jsonb; r jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select * into ps from public.profile_settings where public_token = p_token and is_public;
  if not found then return null; end if;
  st := public.perfil_stats(ps.user_id); sh := ps.show;
  r := jsonb_build_object(
    'nome', (select display_name from public.profiles where user_id = ps.user_id),
    'avatar_dex', ps.avatar_dex);
  if (sh->>'bio')::boolean        then r := r || jsonb_build_object('bio', ps.bio); end if;
  if (sh->>'estado')::boolean     then r := r || jsonb_build_object('uf', ps.uf); end if;
  if (sh->>'membro')::boolean     then r := r || jsonb_build_object('membro_desde', st->'membro_desde'); end if;
  if (sh->>'nivel')::boolean      then r := r || jsonb_build_object('level', st->'level', 'total_xp', st->'total_xp', 'rank', st->'rank'); end if;
  if (sh->>'conquistas')::boolean then r := r || jsonb_build_object('conq_feitas', st->'conq_feitas', 'conq_total', st->'conq_total', 'conq_recentes', st->'conq_recentes', 'sets_completos', st->'sets_completos'); end if;
  if (sh->>'colecao')::boolean    then r := r || jsonb_build_object('cartas_unicas', st->'cartas_unicas', 'cartas_total', st->'cartas_total', 'colecoes', st->'colecoes', 'ficharios', st->'ficharios'); end if;
  if (sh->>'sleeves')::boolean    then r := r || jsonb_build_object('sleeves_unicos', st->'sleeves_unicos', 'sleeves_total', st->'sleeves_total', 'ficharios_sleeves', st->'ficharios_sleeves'); end if;
  if (sh->>'decks')::boolean      then r := r || jsonb_build_object('decks', st->'decks'); end if;
  if (sh->>'minigame')::boolean   then r := r || jsonb_build_object('pkm_especies', st->'pkm_especies', 'pkm_capturas', st->'pkm_capturas', 'vitorias', st->'vitorias', 'derrotas', st->'derrotas', 'ilhas_pontos', st->'ilhas_pontos'); end if;
  r := r || jsonb_build_object('listas', public.perfil_listas(ps.user_id,
          coalesce((sh->>'colecao')::boolean, false), coalesce((sh->>'decks')::boolean, false), coalesce((sh->>'sleeves')::boolean, false)));
  return r;
end $$;

-- ── abrir um item de um perfil público ──
create or replace function public.profile_open(p_token text, p_kind text, p_ref text)
returns text language plpgsql security definer set search_path = '' as $$
declare ps public.profile_settings; u uuid; tok text; b record; ids uuid[];
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select * into ps from public.profile_settings where public_token = p_token and is_public;
  if not found then return null; end if;
  u := ps.user_id;

  if p_kind = 'set' then
    if not coalesce((ps.show->>'colecao')::boolean, false) or p_ref !~ '^[a-z0-9]+(-[a-z]{2})?$' then return null; end if;
    if not exists (select 1 from public.collection where user_id = u and slot_key like p_ref || ':%') then return null; end if;
    insert into public.binder_shares as s (user_id, set_key, view_mode, layout, profile_ref)
    values (u, p_ref, 'grid', 3, 'set:' || p_ref)
    on conflict (user_id, profile_ref) where profile_ref is not null do update set set_key = excluded.set_key
    returning s.token into tok;
    return 'fichario-novo.html?s=' || tok;

  elsif p_kind = 'cb' then
    if not coalesce((ps.show->>'colecao')::boolean, false) or p_ref !~ '^[0-9a-f-]{36}$' then return null; end if;
    select * into b from public.custom_binders where id = p_ref::uuid and user_id = u;
    if not found or coalesce(b.filter_config->>'type', 'manual') not in ('manual', 'preset', 'artist') then return null; end if;
    insert into public.binder_shares as s (user_id, view_mode, layout, card_ids, binder_name, profile_ref)
    values (u, 'grid', 3,
      coalesce((select jsonb_agg(e) from jsonb_array_elements(case when jsonb_typeof(b.card_ids) = 'array' then b.card_ids else '[]'::jsonb end) e where e ? 'set' and e ? 'n'), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('_manual_meta', true, 'bid', b.id::text, 'progMode', 'slots',
             'owned', case when jsonb_typeof(b.filter_config->'manual_owned') = 'object' then b.filter_config->'manual_owned' else '{}'::jsonb end)),
      b.name, 'cb:' || b.id::text)
    on conflict (user_id, profile_ref) where profile_ref is not null do update set card_ids = excluded.card_ids, binder_name = excluded.binder_name
    returning s.token into tok;
    return 'fichario-novo.html?s=' || tok;

  elsif p_kind = 'series' then
    if not coalesce((ps.show->>'sleeves')::boolean, false) or p_ref is null or char_length(p_ref) > 120 then return null; end if;
    select array_agg(id order by year nulls last, name, id) into ids from (select id, year, name from public.sleeves where status = 'approved' and series = p_ref limit 3000) x;
    if ids is null then return null; end if;
    insert into public.sleeve_shares as s (user_id, title, kind, filter, view_mode, pocket, sleeve_ids, profile_ref)
    values (u, left(regexp_replace(p_ref, '[<>]', '', 'g'), 120), 'series', 'all', 'grid', '9', ids, 'series:' || p_ref)
    on conflict (user_id, profile_ref) where profile_ref is not null do update set sleeve_ids = excluded.sleeve_ids, title = excluded.title
    returning s.token into tok;
    return 'sleeves.html?s=' || tok;

  elsif p_kind = 'sb' then
    if not coalesce((ps.show->>'sleeves')::boolean, false) or p_ref !~ '^[0-9a-f-]{36}$' then return null; end if;
    select * into b from public.sleeve_binders where id = p_ref::uuid and user_id = u;
    if not found then return null; end if;
    insert into public.sleeve_shares as s (user_id, title, kind, filter, view_mode, pocket, color, color2, binder_id, sleeve_ids, profile_ref)
    values (u, left(regexp_replace(coalesce(b.name, 'Sleeves'), '[<>]', '', 'g'), 120), 'binder', 'all', 'grid', '9', b.color, b.color2, b.id,
            coalesce(b.sleeve_ids[1:3000], '{}'::uuid[]), 'sb:' || b.id::text)
    on conflict (user_id, profile_ref) where profile_ref is not null do update
      set sleeve_ids = excluded.sleeve_ids, title = excluded.title, color = excluded.color, color2 = excluded.color2
    returning s.token into tok;
    return 'sleeves.html?s=' || tok;

  elsif p_kind = 'deck' then
    if not coalesce((ps.show->>'decks')::boolean, false) or p_ref !~ '^[0-9a-f-]{36}$' then return null; end if;
    if not exists (select 1 from public.user_decks where id = p_ref::uuid and user_id = u) then return null; end if;
    return 'decks.html?pv=' || p_token || '&d=' || p_ref;
  end if;
  return null;
end $$;

-- ── deck de um perfil público (página de Decks, só leitura) ──
create or replace function public.profile_public_deck(p_token text, p_deck uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ps public.profile_settings; d public.user_decks;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select * into ps from public.profile_settings where public_token = p_token and is_public and coalesce((show->>'decks')::boolean, false);
  if not found then return null; end if;
  select * into d from public.user_decks where id = p_deck and user_id = ps.user_id;
  if not found then return null; end if;
  return jsonb_build_object('nome', d.name, 'formato', d.format, 'cartas', d.cards,
    'dono', (select display_name from public.profiles where user_id = ps.user_id));
end $$;

revoke all on function public.profile_open(text, text, text), public.profile_public_deck(text, uuid) from public;
grant execute on function public.profile_open(text, text, text), public.profile_public_deck(text, uuid) to anon, authenticated;

-- 18/12/2026: "dias ativos" virou opção do perfil público (chave 'dias' em show).
-- Aplicado no banco trocando, por replace(pg_get_functiondef(...)), a lista de chaves de
-- profile_save (+ 'dias') e acrescentando em profile_public, antes das listas:
--   if (sh->>'dias')::boolean then r := r || jsonb_build_object('dias_ativos', <site_visits do dono>,
--     'comentarios', <pokemon_news_comments do dono>); end if;
