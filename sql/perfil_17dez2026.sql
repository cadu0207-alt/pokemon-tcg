-- ════════════════════════════════════════════════════════════════════════════════════
-- PERFIL DO USUÁRIO — 17/12/2026
-- • Nome de exibição: continua podendo ser sorteado, e agora também pode ser escrito pela
--   pessoa. Quem valida é o BANCO (gatilho), não o site: tamanho, caracteres permitidos,
--   palavras proibidas (wild_banned_words), nomes reservados (MyDeck, admin…) e nome já em uso.
-- • profile_settings: avatar (um Pokémon que a pessoa capturou), bio curta, estado (UF) e o que
--   fica público. Só a própria pessoa lê/escreve (RLS) — e só via funções, que validam tudo.
-- • profile_me(): resumo de tudo do site para a própria pessoa.
-- • profile_public(token): versão pública, só com o que a pessoa liberou, por link secreto.
--   Nunca devolve e-mail, endereço, WhatsApp, valores em R$ nem user_id.
-- ════════════════════════════════════════════════════════════════════════════════════

-- ── normalização usada nos filtros (minúsculas, sem acento, sem leetspeak, só letras) ──
create or replace function public.perfil_norm(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(
           translate(lower(coalesce(p,'')),
             'áàâãäéèêëíìîïóòôõöúùûüçñ0134@5$7',
             'aaaaaeeeeiiiiooooouuuucnoieaasst'),
           '[^a-z]', '', 'g')
$$;

create or replace function public.perfil_texto_proibido(p text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wild_banned_words w
    where length(public.perfil_norm(w.word)) >= 3
      and position(public.perfil_norm(w.word) in public.perfil_norm(p)) > 0
  )
$$;
revoke all on function public.perfil_texto_proibido(text) from public, anon, authenticated;

-- ── gatilho do nome ──
create or replace function public.profiles_valida_nome()
returns trigger language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  -- nome igual ao anterior: nada a validar (nomes antigos continuam valendo)
  if tg_op = 'UPDATE' and new.display_name is not distinct from old.display_name then
    return new;
  end if;
  n := btrim(regexp_replace(coalesce(new.display_name,''), '\s+', ' ', 'g'));
  if char_length(n) < 3 or char_length(n) > 30 then
    raise exception 'O nome precisa ter de 3 a 30 caracteres.' using errcode = '22023';
  end if;
  if n !~ '^[A-Za-zÀ-ÖØ-öø-ÿ0-9 ._#-]+$' then
    raise exception 'Use só letras, números, espaço e . _ - #' using errcode = '22023';
  end if;
  if n !~ '[A-Za-zÀ-ÖØ-öø-ÿ]' then
    raise exception 'O nome precisa ter pelo menos uma letra.' using errcode = '22023';
  end if;
  if public.perfil_texto_proibido(n) then
    raise exception 'Esse nome não é permitido.' using errcode = '22023';
  end if;
  if public.perfil_norm(n) ~ '(mydeck|admin|moderador|suporte|staff|oficial|equipe|anthropic)' then
    raise exception 'Esse nome é reservado.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p
             where lower(p.display_name) = lower(n) and p.user_id <> new.user_id) then
    raise exception 'Esse nome já está em uso.' using errcode = '23505';
  end if;
  new.display_name := n;
  return new;
end $$;
drop trigger if exists profiles_valida_nome on public.profiles;
create trigger profiles_valida_nome before insert or update of display_name on public.profiles
  for each row execute function public.profiles_valida_nome();

-- user_id não pode ser trocado por update (a política de update não tinha WITH CHECK)
drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_update on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ── configurações do perfil ──
create table if not exists public.profile_settings (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  avatar_dex   smallint check (avatar_dex between 1 and 1025),
  bio          text check (bio is null or char_length(bio) <= 160),
  uf           text check (uf is null or uf in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  is_public    boolean not null default false,
  show         jsonb not null default '{}'::jsonb,
  public_token text unique check (public_token is null or public_token ~ '^[A-Za-z0-9_-]{20,40}$'),
  updated_at   timestamptz not null default now()
);
alter table public.profile_settings enable row level security;
drop policy if exists profile_settings_own_select on public.profile_settings;
create policy profile_settings_own_select on public.profile_settings for select to authenticated
  using ((select auth.uid()) = user_id);
-- sem políticas de insert/update/delete: escrita só pelas funções abaixo
revoke insert, update, delete on public.profile_settings from anon, authenticated;

-- ── salvar perfil (tudo validado aqui) ──
create or replace function public.profile_save(
  p_avatar_dex smallint, p_bio text, p_uf text, p_is_public boolean, p_show jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b text := nullif(btrim(regexp_replace(coalesce(p_bio,''), '[\r\n\t]+', ' ', 'g')), '');
  s jsonb := '{}'::jsonb;
  k text;
  tok text;
begin
  if me is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  if p_avatar_dex is not null and not exists (
       select 1 from public.wild_catches c where c.user_id = me and c.dex = p_avatar_dex) then
    raise exception 'Escolha um Pokémon que você já capturou.' using errcode = '22023';
  end if;
  if b is not null and char_length(b) > 160 then
    raise exception 'A bio pode ter até 160 caracteres.' using errcode = '22023';
  end if;
  if b is not null and public.perfil_texto_proibido(b) then
    raise exception 'A bio tem uma palavra não permitida.' using errcode = '22023';
  end if;
  if b is not null and b ~* '(https?://|www\.|\.com|\.br\b)' then
    raise exception 'Links não são permitidos na bio.' using errcode = '22023';
  end if;
  -- só chaves conhecidas, só true/false
  foreach k in array array['nivel','conquistas','colecao','sleeves','decks','minigame','membro','estado','bio'] loop
    if jsonb_typeof(p_show -> k) = 'boolean' then s := s || jsonb_build_object(k, (p_show ->> k)::boolean); end if;
  end loop;

  select public_token into tok from public.profile_settings where user_id = me;
  if coalesce(p_is_public,false) and tok is null then
    tok := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_');
  end if;

  insert into public.profile_settings as ps (user_id, avatar_dex, bio, uf, is_public, show, public_token, updated_at)
  values (me, p_avatar_dex, b, nullif(p_uf,''), coalesce(p_is_public,false), s, tok, now())
  on conflict (user_id) do update set
    avatar_dex = excluded.avatar_dex, bio = excluded.bio, uf = excluded.uf,
    is_public = excluded.is_public, show = excluded.show,
    public_token = coalesce(ps.public_token, excluded.public_token), updated_at = now();
  return jsonb_build_object('ok', true, 'public_token', tok);
end $$;

-- gera um link novo (o antigo deixa de funcionar)
create or replace function public.profile_new_link()
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tok text;
begin
  if me is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  tok := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_');
  insert into public.profile_settings (user_id, public_token) values (me, tok)
  on conflict (user_id) do update set public_token = tok, updated_at = now();
  return tok;
end $$;

-- ── estatísticas comuns (uso interno) ──
create or replace function public.perfil_stats(u uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'membro_desde', coalesce((select created_at from auth.users where id = u),
                             (select created_at from public.profiles where user_id = u)),
    'level',      coalesce((select level from public.user_progress where user_id = u), 1),
    'total_xp',   coalesce((select total_xp from public.user_progress where user_id = u), 0),
    'rank',       1 + (select count(*) from public.user_progress
                       where total_xp > coalesce((select total_xp from public.user_progress where user_id = u), 0)),
    'conq_feitas', (select count(*) from public.user_achievements where user_id = u),
    'conq_total',  (select count(*) from public.achievements),
    'sets_completos', (select count(*) from public.user_achievements ua join public.achievements a on a.code = ua.achievement_code
                       where ua.user_id = u and a.category in ('set_complete','master_set')),
    'conq_recentes', coalesce((select jsonb_agg(jsonb_build_object('t', a.title, 'i', a.icon, 'd', a.description, 'em', ua.unlocked_at) order by ua.unlocked_at desc)
                       from (select * from public.user_achievements where user_id = u order by unlocked_at desc limit 6) ua
                       join public.achievements a on a.code = ua.achievement_code), '[]'::jsonb),
    'cartas_unicas', (select count(*) from public.collection where user_id = u and coalesce(quantity,1) > 0),
    'cartas_total',  coalesce((select sum(greatest(coalesce(quantity,1),0)) from public.collection where user_id = u), 0),
    'colecoes',      (select count(distinct split_part(slot_key, ':', 1)) from public.collection where user_id = u and coalesce(quantity,1) > 0),
    'ficharios',     (select count(*) from public.custom_binders where user_id = u),
    'decks',         (select count(*) from public.user_decks where user_id = u),
    'sleeves_unicos', (select count(*) from public.user_sleeves where user_id = u and coalesce(qty,1) > 0),
    'sleeves_total',  coalesce((select sum(greatest(coalesce(qty,1),0)) from public.user_sleeves where user_id = u), 0),
    'ficharios_sleeves', (select count(*) from public.sleeve_binders where user_id = u),
    'pkm_especies',  (select count(*) from public.wild_catches where user_id = u),
    'pkm_capturas',  coalesce((select sum(count) from public.wild_catches where user_id = u), 0),
    'vitorias',      coalesce((select wins from public.wild_loadout where user_id = u), 0),
    'derrotas',      coalesce((select losses from public.wild_loadout where user_id = u), 0),
    'ilhas_pontos',  (select max(pontos) from public.ilhas_jogadores where user_id = u)
  )
$$;
revoke all on function public.perfil_stats(uuid) from public, anon, authenticated;

-- ── perfil da própria pessoa ──
create or replace function public.profile_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); ps public.profile_settings; r jsonb;
begin
  if me is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  select * into ps from public.profile_settings where user_id = me;
  r := public.perfil_stats(me) || jsonb_build_object(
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

-- ── perfil público (só o que a pessoa liberou) ──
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
  return r;
end $$;

revoke all on function public.profile_save(smallint,text,text,boolean,jsonb), public.profile_new_link(), public.profile_me() from public, anon;
grant execute on function public.profile_save(smallint,text,text,boolean,jsonb), public.profile_new_link(), public.profile_me() to authenticated;
revoke all on function public.profile_public(text) from public;
grant execute on function public.profile_public(text) to anon, authenticated;
revoke all on function public.perfil_norm(text) from public, anon, authenticated;
revoke all on function public.profiles_valida_nome() from public, anon, authenticated;
