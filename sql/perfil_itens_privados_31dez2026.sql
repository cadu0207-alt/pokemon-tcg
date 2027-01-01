-- 31/12/2026: cada coleção, fichário (cartas e sleeves), deck e série de sleeves pode ficar pública ou privada no perfil.
-- Itens privados ficam em profile_settings.hidden ('set:<prefixo>', 'cb:<uuid>', 'deck:<uuid>', 'series:<nome>', 'sb:<uuid>').
-- O perfil público e os links abertos pelo perfil (profile_open / profile_public_deck) respeitam a lista no servidor.

alter table public.profile_settings add column if not exists hidden text[] not null default '{}';
alter table public.profile_settings drop constraint if exists profile_settings_hidden_ck;
alter table public.profile_settings add constraint profile_settings_hidden_ck check (cardinality(hidden) <= 3000);

-- tira da lista do perfil o que a pessoa marcou como privado
create or replace function public.perfil_listas_filtro(l jsonb, h text[])
returns jsonb language sql immutable set search_path to '' as $$
  select case when coalesce(cardinality(h), 0) = 0 then l else
    l
    || case when l ? 'colecoes' then jsonb_build_object('colecoes', (l->'colecoes') - coalesce((select array_agg(substr(x, 5)) from unnest(h) x where x like 'set:%'), '{}'::text[])) else '{}'::jsonb end
    || case when l ? 'ficharios' then jsonb_build_object('ficharios', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(l->'ficharios') with ordinality t(e, o) where not ('cb:' || (e->>'id')) = any(h)), '[]'::jsonb)) else '{}'::jsonb end
    || case when l ? 'decks' then jsonb_build_object('decks', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(l->'decks') with ordinality t(e, o) where not ('deck:' || (e->>'id')) = any(h)), '[]'::jsonb)) else '{}'::jsonb end
    || case when l ? 'series' then jsonb_build_object('series', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(l->'series') with ordinality t(e, o) where not ('series:' || (e->>'nome')) = any(h)), '[]'::jsonb)) else '{}'::jsonb end
    || case when l ? 'ficharios_sleeves' then jsonb_build_object('ficharios_sleeves', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(l->'ficharios_sleeves') with ordinality t(e, o) where not ('sb:' || (e->>'id')) = any(h)), '[]'::jsonb)) else '{}'::jsonb end
  end $$;
revoke all on function public.perfil_listas_filtro(jsonb, text[]) from public, anon, authenticated;

-- marcar/desmarcar um item como privado (uma gravação só, sem corrida)
create or replace function public.profile_set_hidden(p_ref text, p_hidden boolean)
returns text[] language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); v text[];
begin
  if me is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  if p_ref is null or char_length(p_ref) > 130
     or p_ref !~ '^(set:[a-z0-9]+(-[a-z]{2})?|(cb|deck|sb):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|series:[^<>]{1,120})$' then
    raise exception 'Item inválido.' using errcode = '22023';
  end if;
  if coalesce(p_hidden, false) then
    if p_ref like 'cb:%' and not exists (select 1 from public.custom_binders where id = substr(p_ref, 4)::uuid and user_id = me)
       or p_ref like 'deck:%' and not exists (select 1 from public.user_decks where id = substr(p_ref, 6)::uuid and user_id = me)
       or p_ref like 'sb:%' and not exists (select 1 from public.sleeve_binders where id = substr(p_ref, 4)::uuid and user_id = me) then
      raise exception 'Item não encontrado.' using errcode = '22023';
    end if;
  end if;
  insert into public.profile_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.profile_settings set
    hidden = case when coalesce(p_hidden, false)
                  then (select coalesce(array_agg(distinct x), '{}') from unnest(array_append(hidden, p_ref)) x)
                  else array_remove(hidden, p_ref) end,
    updated_at = now()
  where user_id = me
  returning hidden into v;
  return v;
end $$;
revoke all on function public.profile_set_hidden(text, boolean) from public, anon;
grant execute on function public.profile_set_hidden(text, boolean) to authenticated;

-- links abertos pelo perfil para itens que ficaram privados deixam de funcionar
create or replace function public.perfil_limpa_links(u uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare ps public.profile_settings;
begin
  select * into ps from public.profile_settings where user_id = u;
  if not found or not ps.is_public or not coalesce((ps.show->>'colecao')::boolean, false) then
    delete from public.binder_shares where user_id = u and profile_ref is not null;
  elsif cardinality(ps.hidden) > 0 then
    delete from public.binder_shares where user_id = u and profile_ref = any(ps.hidden);
  end if;
  if not found or not ps.is_public or not coalesce((ps.show->>'sleeves')::boolean, false) then
    delete from public.sleeve_shares where user_id = u and profile_ref is not null;
  elsif cardinality(ps.hidden) > 0 then
    delete from public.sleeve_shares where user_id = u and profile_ref = any(ps.hidden);
  end if;
end $$;

-- perfil público, perfil do dono e aberturas pelo perfil passam a respeitar a lista
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.profile_public(text)'::regprocedure);
  if position('r := r || jsonb_build_object(''listas'', public.perfil_listas(' in d) = 0 then raise exception 'anchor profile_public'; end if;
  d := replace(d, 'r := r || jsonb_build_object(''listas'', public.perfil_listas(', 'r := r || jsonb_build_object(''listas'', public.perfil_listas_filtro(public.perfil_listas(');
  if position('coalesce((sh->>''sleeves'')::boolean, false)));' in d) = 0 then raise exception 'anchor profile_public 2'; end if;
  d := replace(d, 'coalesce((sh->>''sleeves'')::boolean, false)));', 'coalesce((sh->>''sleeves'')::boolean, false)), coalesce(ps.hidden, ''{}'')));');
  execute d;

  d := pg_get_functiondef('public.profile_me()'::regprocedure);
  if position('''public_token'', ps.public_token,' in d) = 0 then raise exception 'anchor profile_me'; end if;
  d := replace(d, '''public_token'', ps.public_token,', '''public_token'', ps.public_token,
    ''hidden'',      to_jsonb(coalesce(ps.hidden, ''{}''::text[])),');
  execute d;

  d := pg_get_functiondef('public.profile_open(text,text,text)'::regprocedure);
  if position('  u := ps.user_id;' in d) = 0 then raise exception 'anchor profile_open'; end if;
  d := replace(d, '  u := ps.user_id;', '  u := ps.user_id;
  if (coalesce(p_kind, '''') || '':'' || coalesce(p_ref, '''')) = any(coalesce(ps.hidden, ''{}'')) then return null; end if;');
  execute d;

  d := pg_get_functiondef('public.profile_public_deck(text,uuid)'::regprocedure);
  if position('  if not found then return null; end if;
  select * into d from public.user_decks' in d) = 0 then raise exception 'anchor profile_public_deck'; end if;
  d := replace(d, '  if not found then return null; end if;
  select * into d from public.user_decks', '  if not found or (''deck:'' || p_deck::text) = any(coalesce(ps.hidden, ''{}'')) then return null; end if;
  select * into d from public.user_decks');
  execute d;
end $do$;
