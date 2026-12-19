-- ════════════════════════════════════════════════════════════════════════════════════
-- MyDeck — Minigame "Pacotes do dia" (etapa 1) — 19/12/2026
-- ════════════════════════════════════════════════════════════════════════════════════
-- • 2 pacotes grátis por dia por conta logada. "Dia" = data em America/Sao_Paulo (zera à meia-noite).
-- • Coleções: meg (ME01 Megaevolução), me02 (Fogo Fantasmagórico), me04 (Caos Ascendente).
-- • Grátis, sem moeda, sem compra, sem prêmio. Jogo de fã, sem afiliação com The Pokémon Company nem Copag.
-- • O sorteio é feito AQUI no servidor (random()), nunca no navegador: o site só mostra o resultado.
-- • pack_card_pool: quais cartas podem sair e em qual "bucket" de raridade (gerado por
--   scripts/gen_pack_pool.js a partir de cards/cards_meg.js, cards_me02.js e cards_me04.js).
-- • pack_openings: cada pacote aberto (histórico). pack_collection: coleção virtual (soma das cartas).
-- • Escrita só pelas funções abaixo (security definer). Nenhum insert/update/delete direto pelo site.
--
-- Funções (todas só para usuário logado — anon leva "permission denied", não PGRST202):
--   pack_daily_status()          → {"daily_limit":2,"opened_today":n,"left":n,"next_reset":"<timestamptz>"}
--   pack_open(p_set text)        → {"ok":true,"pack_id":id,"set_id":"meg","left":n,"cards":[...10 cartas...]}
--                                  ou {"ok":false,"error":"limit"|"bad_set"|"auth", ...}
--   pack_collection_get(p_set)   → [{"n":"003","qty":2}, ...]  (só do próprio usuário)
--
-- Como aplicar: colar este arquivo inteiro no SQL Editor do Supabase e rodar. Pode rodar de novo sem
-- problema (create if not exists / create or replace / on conflict). Depois disso o pacotes.js sai
-- sozinho do "modo prévia" (ele só entra na prévia quando a função não existe no banco).
-- Quando uma carta mudar nos cards_*.js: node scripts/gen_pack_pool.js e rodar este arquivo de novo.
--
-- NÃO mexe em: collection (fichário de verdade), XP, conquistas, nenhuma outra tabela existente.
-- ════════════════════════════════════════════════════════════════════════════════════
--
-- ── LÓGICA DO SORTEIO (o modo prévia do pacotes.js espelha exatamente isto) ──────────
-- Bucket de cada carta (campo `rare`, comparado sem acento, sem ponto, minúsculo; primeira regra que
-- bater vence, NESTA ordem):
--   gold     /gold|hyper|dourad|mega attack/            ("Mega Hyper Rare", "Mega Attack Rare")
--   sar      /^ilustr(acao)? esp(ecial)? rara$/         ("Ilustr. Esp. Rara", "Ilustração Especial Rara")
--   ir       /^ilustr(acao)? rara$/                     ("Ilustr. Rara", "Ilustração Rara", "Ilustr Rara")
--   ur       /^rara ultra$|^ultra rara$/                ("Rara Ultra", "Ultra Rara")
--   dr       /^rara dupla$/                             ("Rara Dupla")
--   rare     /^rara( holo)?$/                           ("Rara", "Rara Holo" — só na me02)
--   uncommon /^incomum$/      common /^comum$/
--   (também aceita os nomes em inglês: common, uncommon, rare, double rare, ultra rare,
--    illustration rare, special illustration rare)
-- Quem entra no pool: base:true em qualquer bucket; base:false SÓ em ir/sar/ur/gold (as secretas dos
-- cards_*.js vêm todas com base:false). Raridade desconhecida = fora.
-- A coleção virtual (barra "x de N") = todas as cartas do pool da coleção (meg 188, me02 130, me04 122).
--
-- pack = {
--   "slots": [                                   // ordem do array "cards" devolvido (10 cartas)
--     {"slot":"common",   "qtd":4, "regra":"uniforme entre bucket common, SEM repetir dentro do pacote", "reverse":false},
--     {"slot":"uncommon", "qtd":3, "regra":"uniforme entre bucket uncommon, SEM repetir dentro do pacote", "reverse":false},
--     {"slot":"reverse",  "qtd":1, "regra":"uniforme entre common ∪ uncommon ∪ rare (pode repetir uma comum do pacote)", "reverse":true},
--     {"slot":"hit",      "qtd":1, "regra":"u = random(); u < gold → gold; u < gold+sar → sar; u < gold+sar+ir → ir;
--                                           senão igual ao slot reverse (aí reverse:true e bucket da carta)", "reverse":"só se caiu no reverse"},
--     {"slot":"rare",     "qtd":1, "regra":"u = random(); u < ur → ur; u < ur+dr → dr; senão rare", "reverse":false}
--   ],
--   "chances": {   // por slot, cumulativas como acima
--     "meg":  {"gold":1/1260, "sar":1/101, "ir":1/9, "ur":1/12, "dr":1/5},
--     "me02": {"gold":1/1260, "sar":1/80,  "ir":1/9, "ur":1/12, "dr":1/5},
--     "me04": {"gold":1/1100, "sar":1/90,  "ir":1/9, "ur":1/12, "dr":1/5}
--   },
--   "bucket_vazio": "cai para o próximo mais comum: gold→sar→ir→reverse; ur→dr→rare",
--   "carta": {"n":"003", "slot":"common|uncommon|reverse|hit|rare", "reverse":true|false, "bucket":"common|...|gold"},
--   "limite": "2 por dia (America/Sao_Paulo); trava por usuário (pg_advisory_xact_lock) contra clique duplo",
--   "coleção": "cada carta do pacote soma +1 em (user, set, n) — reverse e normal contam no mesmo n"
-- }
-- ════════════════════════════════════════════════════════════════════════════════════

-- ── 1) Pool de cartas (referência, só leitura para quem está logado) ─────────────────
create table if not exists public.pack_card_pool (
  set_id text not null,
  n      text not null,
  bucket text not null check (bucket in ('common','uncommon','rare','dr','ur','ir','sar','gold')),
  primary key (set_id, n)
);
create index if not exists pack_card_pool_set_bucket_idx on public.pack_card_pool (set_id, bucket);
alter table public.pack_card_pool enable row level security;
drop policy if exists pack_card_pool_read on public.pack_card_pool;
create policy pack_card_pool_read on public.pack_card_pool for select to authenticated using (true);
revoke all on public.pack_card_pool from anon, authenticated;
grant select on public.pack_card_pool to authenticated;

-- ── 2) Pacotes abertos (histórico; 1 linha por pacote) ───────────────────────────────
create table if not exists public.pack_openings (
  id        bigserial primary key,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  set_id    text not null,
  cards     jsonb not null,
  opened_at timestamptz not null default now(),
  day_sp    date not null
);
create index if not exists pack_openings_user_day_idx on public.pack_openings (user_id, day_sp);
alter table public.pack_openings enable row level security;
drop policy if exists pack_openings_own_select on public.pack_openings;
create policy pack_openings_own_select on public.pack_openings for select to authenticated
  using ((select auth.uid()) = user_id);
-- sem políticas de insert/update/delete: escrita só por pack_open()
revoke all on public.pack_openings from anon, authenticated;
grant select on public.pack_openings to authenticated;
revoke all on sequence public.pack_openings_id_seq from anon, authenticated;

-- ── 3) Coleção virtual do minigame (separada do fichário de verdade) ─────────────────
create table if not exists public.pack_collection (
  user_id  uuid not null references auth.users(id) on delete cascade,
  set_id   text not null,
  n        text not null,
  qty      int  not null default 0 check (qty >= 0),
  first_at timestamptz not null default now(),
  primary key (user_id, set_id, n)
);
alter table public.pack_collection enable row level security;
drop policy if exists pack_collection_own_select on public.pack_collection;
create policy pack_collection_own_select on public.pack_collection for select to authenticated
  using ((select auth.uid()) = user_id);
-- sem políticas de insert/update/delete: escrita só por pack_open()
revoke all on public.pack_collection from anon, authenticated;
grant select on public.pack_collection to authenticated;

-- ── 4) Chances por coleção (uso interno; null = coleção que não está no jogo) ─────────
-- Estimativa da comunidade, por pacote. Coleção nova: uma linha aqui + uma em COLECOES do gerador.
create or replace function public.pack_set_odds(p_set text)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case p_set
    when 'meg'  then jsonb_build_object('gold', 1.0/1260, 'sar', 1.0/101, 'ir', 1.0/9, 'ur', 1.0/12, 'dr', 1.0/5)
    when 'me02' then jsonb_build_object('gold', 1.0/1260, 'sar', 1.0/80,  'ir', 1.0/9, 'ur', 1.0/12, 'dr', 1.0/5)
    when 'me04' then jsonb_build_object('gold', 1.0/1100, 'sar', 1.0/90,  'ir', 1.0/9, 'ur', 1.0/12, 'dr', 1.0/5)
  end
$$;
revoke all on function public.pack_set_odds(text) from public, anon, authenticated;

-- ── 5) Sorteio de UMA carta com queda para o próximo bucket (uso interno) ────────────
-- p_chain: buckets em ordem de preferência; 'reverse' = common ∪ uncommon ∪ rare.
-- p_not: números que não podem sair (para não repetir comum/incomum no mesmo pacote).
-- Devolve {"n":..,"bucket":..,"reverse":bool} ou null se nenhum bucket da corrente tiver carta.
create or replace function public.pack_pick(p_set text, p_chain text[], p_not text[] default '{}')
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  b text;
  r record;
begin
  foreach b in array p_chain loop
    select p.n, p.bucket into r
      from public.pack_card_pool p
     where p.set_id = p_set
       and (case when b = 'reverse' then p.bucket in ('common','uncommon','rare') else p.bucket = b end)
       and p.n <> all (coalesce(p_not, '{}'))
     order by random()
     limit 1;
    if found then
      return jsonb_build_object('n', r.n, 'bucket', r.bucket, 'reverse', b = 'reverse');
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.pack_pick(text, text[], text[]) from public, anon, authenticated;

-- ── 6) Monta um pacote de 10 cartas sem gravar nada (uso interno; base para testes) ──
create or replace function public.pack_draw(p_set text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  o      jsonb := public.pack_set_odds(p_set);
  cards  jsonb := '[]'::jsonb;
  usados text[] := '{}';
  c      jsonb;
  u      float8;
  chain  text[];
  i      int;
begin
  if o is null then return null; end if;

  -- 4 comuns e 3 incomuns, sem repetir dentro do pacote
  for i in 1..4 loop
    c := public.pack_pick(p_set, array['common'], usados);
    if c is null then return null; end if;
    usados := usados || (c->>'n');
    cards := cards || jsonb_build_array(c || jsonb_build_object('slot', 'common'));
  end loop;
  for i in 1..3 loop
    c := public.pack_pick(p_set, array['uncommon'], usados);
    if c is null then return null; end if;
    usados := usados || (c->>'n');
    cards := cards || jsonb_build_array(c || jsonb_build_object('slot', 'uncommon'));
  end loop;

  -- reverse 1: qualquer comum/incomum/rara (pode repetir uma comum do pacote, é outra versão)
  c := public.pack_pick(p_set, array['reverse']);
  if c is null then return null; end if;
  cards := cards || jsonb_build_array(c || jsonb_build_object('slot', 'reverse'));

  -- reverse 2 = slot de "hit": dourada → SAR → IR → senão reverse comum (chances cumulativas)
  u := random();
  chain := case
    when u < (o->>'gold')::float8                                                 then array['gold','sar','ir','reverse']
    when u < (o->>'gold')::float8 + (o->>'sar')::float8                           then array['sar','ir','reverse']
    when u < (o->>'gold')::float8 + (o->>'sar')::float8 + (o->>'ir')::float8      then array['ir','reverse']
    else array['reverse']
  end;
  c := public.pack_pick(p_set, chain);
  if c is null then return null; end if;
  cards := cards || jsonb_build_array(c || jsonb_build_object('slot', 'hit'));

  -- rara: ultra rara → rara dupla → rara
  u := random();
  chain := case
    when u < (o->>'ur')::float8                         then array['ur','dr','rare']
    when u < (o->>'ur')::float8 + (o->>'dr')::float8    then array['dr','rare']
    else array['rare']
  end;
  c := public.pack_pick(p_set, chain);
  if c is null then return null; end if;
  cards := cards || jsonb_build_array(c || jsonb_build_object('slot', 'rare'));

  return cards;
end;
$$;
revoke all on function public.pack_draw(text) from public, anon, authenticated;

-- ── 7) Status do dia ─────────────────────────────────────────────────────────────────
create or replace function public.pack_daily_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  v_limit constant int := 2;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_used  int := 0;
begin
  if me is not null then
    select count(*) into v_used from public.pack_openings where user_id = me and day_sp = v_today;
  end if;
  return jsonb_build_object(
    'daily_limit',  v_limit,
    'opened_today', v_used,
    'left',         greatest(v_limit - v_used, 0),
    'next_reset',   ((v_today + 1)::timestamp at time zone 'America/Sao_Paulo')
  );
end;
$$;
revoke all on function public.pack_daily_status() from public, anon;
grant execute on function public.pack_daily_status() to authenticated;

-- ── 8) Abrir um pacote (sorteia, grava o pacote e soma na coleção — tudo numa transação) ──
create or replace function public.pack_open(p_set text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  v_limit constant int := 2;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_set   text := lower(btrim(coalesce(p_set, '')));
  v_used  int;
  v_cards jsonb;
  v_id    bigint;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;
  if public.pack_set_odds(v_set) is null then
    return jsonb_build_object('ok', false, 'error', 'bad_set');
  end if;

  -- trava por usuário até o fim da transação: dois cliques ao mesmo tempo não passam do limite
  perform pg_advisory_xact_lock(hashtext('pack_open'), hashtext(me::text));

  select count(*) into v_used from public.pack_openings where user_id = me and day_sp = v_today;
  if v_used >= v_limit then
    return jsonb_build_object('ok', false, 'error', 'limit', 'left', 0,
      'next_reset', ((v_today + 1)::timestamp at time zone 'America/Sao_Paulo'));
  end if;

  v_cards := public.pack_draw(v_set);
  if v_cards is null or jsonb_array_length(v_cards) <> 10 then
    -- pool vazio/incompleto para a coleção (SQL aplicado sem o bloco gerado?)
    return jsonb_build_object('ok', false, 'error', 'bad_set');
  end if;

  insert into public.pack_openings (user_id, set_id, cards, day_sp)
  values (me, v_set, v_cards, v_today)
  returning id into v_id;

  insert into public.pack_collection as pc (user_id, set_id, n, qty, first_at)
  select me, v_set, c->>'n', count(*)::int, now()
    from jsonb_array_elements(v_cards) c
   group by c->>'n'
  on conflict (user_id, set_id, n) do update set qty = pc.qty + excluded.qty;

  return jsonb_build_object(
    'ok',      true,
    'pack_id', v_id,
    'set_id',  v_set,
    'left',    v_limit - v_used - 1,
    'cards',   v_cards
  );
end;
$$;
revoke all on function public.pack_open(text) from public, anon;
grant execute on function public.pack_open(text) to authenticated;

-- ── 9) Coleção virtual do próprio usuário numa coleção ───────────────────────────────
create or replace function public.pack_collection_get(p_set text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', pc.n, 'qty', pc.qty) order by pc.n), '[]'::jsonb)
    from public.pack_collection pc
   where pc.user_id = auth.uid()
     and pc.set_id = lower(btrim(coalesce(p_set, '')))
     and pc.qty > 0
$$;
revoke all on function public.pack_collection_get(text) from public, anon;
grant execute on function public.pack_collection_get(text) to authenticated;

-- ── 10) Pool gerado (scripts/gen_pack_pool.js reescreve só o trecho entre os marcadores) ──
-- >>> INÍCIO DO POOL GERADO por scripts/gen_pack_pool.js — não editar à mão; para refazer: node scripts/gen_pack_pool.js
-- meg (cards/cards_meg.js): 188 de 188 cartas no pool — common 58, uncommon 51, rare 13, dr 10, ur 22, ir 22, sar 10, gold 2; fora: 0
insert into public.pack_card_pool (set_id, n, bucket) values
  ('meg','001','common'), ('meg','002','common'), ('meg','003','dr'), ('meg','004','common'), ('meg','005','uncommon'), ('meg','006','common'), ('meg','007','uncommon'), ('meg','008','common'),
  ('meg','009','common'), ('meg','010','rare'), ('meg','011','uncommon'), ('meg','012','uncommon'), ('meg','013','common'), ('meg','014','common'), ('meg','015','uncommon'), ('meg','016','common'),
  ('meg','017','uncommon'), ('meg','018','common'), ('meg','019','common'), ('meg','020','uncommon'), ('meg','021','common'), ('meg','022','dr'), ('meg','023','common'), ('meg','024','uncommon'),
  ('meg','025','uncommon'), ('meg','026','common'), ('meg','027','common'), ('meg','028','rare'), ('meg','029','common'), ('meg','030','uncommon'), ('meg','031','uncommon'), ('meg','032','common'),
  ('meg','033','common'), ('meg','034','rare'), ('meg','035','common'), ('meg','036','dr'), ('meg','037','common'), ('meg','038','rare'), ('meg','039','common'), ('meg','040','common'),
  ('meg','041','uncommon'), ('meg','042','common'), ('meg','043','uncommon'), ('meg','044','common'), ('meg','045','common'), ('meg','046','common'), ('meg','047','uncommon'), ('meg','048','rare'),
  ('meg','049','common'), ('meg','050','dr'), ('meg','051','common'), ('meg','052','common'), ('meg','053','common'), ('meg','054','common'), ('meg','055','uncommon'), ('meg','056','rare'),
  ('meg','057','common'), ('meg','058','common'), ('meg','059','common'), ('meg','060','dr'), ('meg','061','uncommon'), ('meg','062','common'), ('meg','063','uncommon'), ('meg','064','rare'),
  ('meg','065','common'), ('meg','066','uncommon'), ('meg','067','common'), ('meg','068','common'), ('meg','069','common'), ('meg','070','common'), ('meg','071','common'), ('meg','072','common'),
  ('meg','073','rare'), ('meg','074','rare'), ('meg','075','uncommon'), ('meg','076','common'), ('meg','077','dr'), ('meg','078','common'), ('meg','079','common'), ('meg','080','uncommon'),
  ('meg','081','uncommon'), ('meg','082','common'), ('meg','083','common'), ('meg','084','uncommon'), ('meg','085','uncommon'), ('meg','086','dr'), ('meg','087','uncommon'), ('meg','088','rare'),
  ('meg','089','common'), ('meg','090','uncommon'), ('meg','091','common'), ('meg','092','uncommon'), ('meg','093','rare'), ('meg','094','dr'), ('meg','095','rare'), ('meg','096','common'),
  ('meg','097','uncommon'), ('meg','098','rare'), ('meg','099','uncommon'), ('meg','100','dr'), ('meg','101','uncommon'), ('meg','102','common'), ('meg','103','uncommon'), ('meg','104','dr'),
  ('meg','105','uncommon'), ('meg','106','uncommon'), ('meg','107','common'), ('meg','108','uncommon'), ('meg','109','common'), ('meg','110','uncommon'), ('meg','111','common'), ('meg','112','uncommon'),
  ('meg','113','uncommon'), ('meg','114','uncommon'), ('meg','115','uncommon'), ('meg','116','uncommon'), ('meg','117','uncommon'), ('meg','118','uncommon'), ('meg','119','uncommon'), ('meg','120','uncommon'),
  ('meg','121','uncommon'), ('meg','122','uncommon'), ('meg','123','common'), ('meg','124','uncommon'), ('meg','125','common'), ('meg','126','uncommon'), ('meg','127','uncommon'), ('meg','128','uncommon'),
  ('meg','129','uncommon'), ('meg','130','common'), ('meg','131','common'), ('meg','132','uncommon'), ('meg','133','ir'), ('meg','134','ir'), ('meg','135','ir'), ('meg','136','ir'),
  ('meg','137','ir'), ('meg','138','ir'), ('meg','139','ir'), ('meg','140','ir'), ('meg','141','ir'), ('meg','142','ir'), ('meg','143','ir'), ('meg','144','ir'),
  ('meg','145','ir'), ('meg','146','ir'), ('meg','147','ir'), ('meg','148','ir'), ('meg','149','ir'), ('meg','150','ir'), ('meg','151','ir'), ('meg','152','ir'),
  ('meg','153','ir'), ('meg','154','ir'), ('meg','155','ur'), ('meg','156','ur'), ('meg','157','ur'), ('meg','158','ur'), ('meg','159','ur'), ('meg','160','ur'),
  ('meg','161','ur'), ('meg','162','ur'), ('meg','163','ur'), ('meg','164','ur'), ('meg','165','ur'), ('meg','166','ur'), ('meg','167','ur'), ('meg','168','ur'),
  ('meg','169','ur'), ('meg','170','ur'), ('meg','171','ur'), ('meg','172','ur'), ('meg','173','ur'), ('meg','174','ur'), ('meg','175','ur'), ('meg','176','ur'),
  ('meg','177','sar'), ('meg','178','sar'), ('meg','179','sar'), ('meg','180','sar'), ('meg','181','sar'), ('meg','182','sar'), ('meg','183','sar'), ('meg','184','sar'),
  ('meg','185','sar'), ('meg','186','sar'), ('meg','187','gold'), ('meg','188','gold')
on conflict (set_id, n) do update set bucket = excluded.bucket;
delete from public.pack_card_pool p where p.set_id = 'meg' and p.n <> all (array['001','002','003','004','005','006','007','008','009','010','011','012','013','014','015','016','017','018','019','020','021','022','023','024','025','026','027','028','029','030','031','032','033','034','035','036','037','038','039','040','041','042','043','044','045','046','047','048','049','050','051','052','053','054','055','056','057','058','059','060','061','062','063','064','065','066','067','068','069','070','071','072','073','074','075','076','077','078','079','080','081','082','083','084','085','086','087','088','089','090','091','092','093','094','095','096','097','098','099','100','101','102','103','104','105','106','107','108','109','110','111','112','113','114','115','116','117','118','119','120','121','122','123','124','125','126','127','128','129','130','131','132','133','134','135','136','137','138','139','140','141','142','143','144','145','146','147','148','149','150','151','152','153','154','155','156','157','158','159','160','161','162','163','164','165','166','167','168','169','170','171','172','173','174','175','176','177','178','179','180','181','182','183','184','185','186','187','188']::text[]);

-- me02 (cards/cards_me02.js): 130 de 130 cartas no pool — common 43, uncommon 32, rare 9, dr 10, ur 17, ir 13, sar 5, gold 1; fora: 0
insert into public.pack_card_pool (set_id, n, bucket) values
  ('me02','001','common'), ('me02','002','common'), ('me02','003','rare'), ('me02','004','dr'), ('me02','005','common'), ('me02','006','common'), ('me02','007','uncommon'), ('me02','008','rare'),
  ('me02','009','common'), ('me02','010','uncommon'), ('me02','011','common'), ('me02','012','common'), ('me02','013','dr'), ('me02','014','uncommon'), ('me02','015','common'), ('me02','016','uncommon'),
  ('me02','017','rare'), ('me02','018','dr'), ('me02','019','common'), ('me02','020','uncommon'), ('me02','021','common'), ('me02','022','common'), ('me02','023','common'), ('me02','024','common'),
  ('me02','025','uncommon'), ('me02','026','rare'), ('me02','027','common'), ('me02','028','common'), ('me02','029','dr'), ('me02','030','common'), ('me02','031','common'), ('me02','032','common'),
  ('me02','033','common'), ('me02','034','rare'), ('me02','035','common'), ('me02','036','dr'), ('me02','037','common'), ('me02','038','uncommon'), ('me02','039','uncommon'), ('me02','040','uncommon'),
  ('me02','041','dr'), ('me02','042','common'), ('me02','043','common'), ('me02','044','uncommon'), ('me02','045','rare'), ('me02','046','common'), ('me02','047','uncommon'), ('me02','048','common'),
  ('me02','049','common'), ('me02','050','uncommon'), ('me02','051','common'), ('me02','052','common'), ('me02','053','rare'), ('me02','054','common'), ('me02','055','uncommon'), ('me02','056','dr'),
  ('me02','057','common'), ('me02','058','uncommon'), ('me02','059','common'), ('me02','060','common'), ('me02','061','dr'), ('me02','062','uncommon'), ('me02','063','uncommon'), ('me02','064','common'),
  ('me02','065','common'), ('me02','066','uncommon'), ('me02','067','common'), ('me02','068','rare'), ('me02','069','uncommon'), ('me02','070','dr'), ('me02','071','common'), ('me02','072','uncommon'),
  ('me02','073','common'), ('me02','074','common'), ('me02','075','uncommon'), ('me02','076','common'), ('me02','077','uncommon'), ('me02','078','common'), ('me02','079','rare'), ('me02','080','common'),
  ('me02','081','common'), ('me02','082','uncommon'), ('me02','083','common'), ('me02','084','dr'), ('me02','085','uncommon'), ('me02','086','uncommon'), ('me02','087','uncommon'), ('me02','088','uncommon'),
  ('me02','089','uncommon'), ('me02','090','uncommon'), ('me02','091','uncommon'), ('me02','092','uncommon'), ('me02','093','uncommon'), ('me02','094','uncommon'), ('me02','095','ir'), ('me02','096','ir'),
  ('me02','097','ir'), ('me02','098','ir'), ('me02','099','ir'), ('me02','100','ir'), ('me02','101','ir'), ('me02','102','ir'), ('me02','103','ir'), ('me02','104','ir'),
  ('me02','105','ir'), ('me02','106','ir'), ('me02','107','ir'), ('me02','108','ur'), ('me02','109','ur'), ('me02','110','ur'), ('me02','111','ur'), ('me02','112','ur'),
  ('me02','113','ur'), ('me02','114','ur'), ('me02','115','ur'), ('me02','116','ur'), ('me02','117','ur'), ('me02','118','ur'), ('me02','119','ur'), ('me02','120','ur'),
  ('me02','121','ur'), ('me02','122','ur'), ('me02','123','ur'), ('me02','124','ur'), ('me02','125','sar'), ('me02','126','sar'), ('me02','127','sar'), ('me02','128','sar'),
  ('me02','129','sar'), ('me02','130','gold')
on conflict (set_id, n) do update set bucket = excluded.bucket;
delete from public.pack_card_pool p where p.set_id = 'me02' and p.n <> all (array['001','002','003','004','005','006','007','008','009','010','011','012','013','014','015','016','017','018','019','020','021','022','023','024','025','026','027','028','029','030','031','032','033','034','035','036','037','038','039','040','041','042','043','044','045','046','047','048','049','050','051','052','053','054','055','056','057','058','059','060','061','062','063','064','065','066','067','068','069','070','071','072','073','074','075','076','077','078','079','080','081','082','083','084','085','086','087','088','089','090','091','092','093','094','095','096','097','098','099','100','101','102','103','104','105','106','107','108','109','110','111','112','113','114','115','116','117','118','119','120','121','122','123','124','125','126','127','128','129','130']::text[]);

-- me04 (cards/cards_me04.js): 122 de 122 cartas no pool — common 41, uncommon 25, rare 10, dr 10, ur 18, ir 10, sar 7, gold 1; fora: 0
insert into public.pack_card_pool (set_id, n, bucket) values
  ('me04','001','common'), ('me04','002','common'), ('me04','003','dr'), ('me04','004','common'), ('me04','005','common'), ('me04','006','common'), ('me04','007','rare'), ('me04','008','common'),
  ('me04','009','uncommon'), ('me04','010','rare'), ('me04','011','common'), ('me04','012','common'), ('me04','013','rare'), ('me04','014','common'), ('me04','015','dr'), ('me04','016','common'),
  ('me04','017','common'), ('me04','018','uncommon'), ('me04','019','rare'), ('me04','020','common'), ('me04','021','common'), ('me04','022','dr'), ('me04','023','common'), ('me04','024','uncommon'),
  ('me04','025','common'), ('me04','026','uncommon'), ('me04','027','common'), ('me04','028','common'), ('me04','029','rare'), ('me04','030','common'), ('me04','031','uncommon'), ('me04','032','uncommon'),
  ('me04','033','uncommon'), ('me04','034','uncommon'), ('me04','035','dr'), ('me04','036','common'), ('me04','037','uncommon'), ('me04','038','common'), ('me04','039','rare'), ('me04','040','common'),
  ('me04','041','dr'), ('me04','042','rare'), ('me04','043','uncommon'), ('me04','044','common'), ('me04','045','common'), ('me04','046','common'), ('me04','047','uncommon'), ('me04','048','dr'),
  ('me04','049','common'), ('me04','050','common'), ('me04','051','rare'), ('me04','052','common'), ('me04','053','common'), ('me04','054','uncommon'), ('me04','055','dr'), ('me04','056','common'),
  ('me04','057','uncommon'), ('me04','058','common'), ('me04','059','common'), ('me04','060','common'), ('me04','061','uncommon'), ('me04','062','common'), ('me04','063','uncommon'), ('me04','064','dr'),
  ('me04','065','dr'), ('me04','066','common'), ('me04','067','common'), ('me04','068','rare'), ('me04','069','uncommon'), ('me04','070','common'), ('me04','071','common'), ('me04','072','common'),
  ('me04','073','dr'), ('me04','074','uncommon'), ('me04','075','uncommon'), ('me04','076','uncommon'), ('me04','077','uncommon'), ('me04','078','uncommon'), ('me04','079','uncommon'), ('me04','080','uncommon'),
  ('me04','081','uncommon'), ('me04','082','uncommon'), ('me04','083','common'), ('me04','084','common'), ('me04','085','common'), ('me04','086','rare'), ('me04','087','ir'), ('me04','088','ir'),
  ('me04','089','ir'), ('me04','090','ir'), ('me04','091','ir'), ('me04','092','ir'), ('me04','093','ir'), ('me04','094','ir'), ('me04','095','ir'), ('me04','096','sar'),
  ('me04','097','ir'), ('me04','098','ur'), ('me04','099','ur'), ('me04','100','ur'), ('me04','101','ur'), ('me04','102','ur'), ('me04','103','ur'), ('me04','104','ur'),
  ('me04','105','ur'), ('me04','106','ur'), ('me04','107','ur'), ('me04','108','ur'), ('me04','109','ur'), ('me04','110','ur'), ('me04','111','ur'), ('me04','112','ur'),
  ('me04','113','ur'), ('me04','114','ur'), ('me04','115','ur'), ('me04','116','sar'), ('me04','117','sar'), ('me04','118','sar'), ('me04','119','sar'), ('me04','120','sar'),
  ('me04','121','sar'), ('me04','122','gold')
on conflict (set_id, n) do update set bucket = excluded.bucket;
delete from public.pack_card_pool p where p.set_id = 'me04' and p.n <> all (array['001','002','003','004','005','006','007','008','009','010','011','012','013','014','015','016','017','018','019','020','021','022','023','024','025','026','027','028','029','030','031','032','033','034','035','036','037','038','039','040','041','042','043','044','045','046','047','048','049','050','051','052','053','054','055','056','057','058','059','060','061','062','063','064','065','066','067','068','069','070','071','072','073','074','075','076','077','078','079','080','081','082','083','084','085','086','087','088','089','090','091','092','093','094','095','096','097','098','099','100','101','102','103','104','105','106','107','108','109','110','111','112','113','114','115','116','117','118','119','120','121','122']::text[]);

-- <<< FIM DO POOL GERADO
