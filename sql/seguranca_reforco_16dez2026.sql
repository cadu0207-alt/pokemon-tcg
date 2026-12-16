-- 16/12/2026 — Reforço de segurança (auditoria de 16/12/2026). RODAR UMA VEZ no SQL Editor do Supabase.
-- Princípios: o navegador nunca decide valores (total da rifa, preço de oferta, resposta do admin);
-- cada pessoa só lê/altera o que é dela; tarefas automáticas não ficam abertas a qualquer conta;
-- tudo idempotente (pode rodar de novo sem estragar nada).

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) Progresso de coleção: só a própria pessoa (ou um admin) pode consultar.
--    O site chama fn_xp_achievement_progress só com o próprio ID (xp_system.js).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_xp_achievement_progress(uuid)'::regprocedure);
  if position('seg16dez' in d) = 0 then
    d := regexp_replace(d, '\mbegin\M',
      'begin /* seg16dez */ if p_user_id is distinct from auth.uid() and not coalesce(public.mk_is_admin(), false) then raise exception ''Sem permissão para ver o progresso de outra pessoa.'' using errcode = ''42501''; end if;');
    execute d;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) Nomes dos leiloeiros: sem pedaço de e-mail quando não há nome de exibição.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare d text;
begin
  d := pg_get_functiondef('public.auction_leiloeiro_names()'::regprocedure);
  if position('split_part(aa.email' in d) > 0 then
    d := replace(d, 'split_part(aa.email,''@'',1)', '''Leiloeiro''');
    execute d;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) Tarefas automáticas do leilão e da loja: deixam de ser chamáveis por qualquer conta.
--    Uma função única, com trava e intervalo mínimo de 15 s, roda as quatro
--    (o site chama ao abrir o leilão) e o agendador do banco roda a cada minuto.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.app_maintenance_runs (
  name     text primary key,
  last_run timestamptz not null
);
alter table public.app_maintenance_runs enable row level security;
revoke all on public.app_maintenance_runs from public, anon, authenticated;

create or replace function public.leilao_manutencao() returns void
language plpgsql security definer set search_path = public as $$
begin
  -- uma execução por vez (chamadas simultâneas saem sem fazer nada)
  if not pg_try_advisory_xact_lock(hashtext('public.leilao_manutencao')) then return; end if;
  if exists (select 1 from public.app_maintenance_runs where name = 'leilao' and last_run > now() - interval '15 seconds') then return; end if;
  insert into public.app_maintenance_runs (name, last_run) values ('leilao', now())
    on conflict (name) do update set last_run = excluded.last_run;
  perform public.activate_scheduled_auctions();
  perform public.close_all_expired_rounds();
  perform public.flag_overdue_bidders();
  perform public.expire_store_reservations();
end $$;
revoke all on function public.leilao_manutencao() from public, anon;
grant execute on function public.leilao_manutencao() to authenticated, service_role;

revoke execute on function public.activate_scheduled_auctions() from public, anon, authenticated;
revoke execute on function public.close_all_expired_rounds() from public, anon, authenticated;
revoke execute on function public.flag_overdue_bidders() from public, anon, authenticated;
revoke execute on function public.expire_store_reservations() from public, anon, authenticated;
grant execute on function public.activate_scheduled_auctions(), public.close_all_expired_rounds(),
  public.flag_overdue_bidders(), public.expire_store_reservations() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'leilao-manutencao') then
    perform cron.unschedule('leilao-manutencao');
  end if;
  perform cron.schedule('leilao-manutencao', '* * * * *', 'select public.leilao_manutencao()');
end $$;

-- Funções de gatilho e de checagem que não precisam ser chamadas pelo site.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
revoke execute on function public.is_auction_super_admin(uuid) from public, anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- Valores que o navegador não pode decidir.
-- As travas valem só para gravações vindas direto do site (papéis anon/authenticated).
-- Funções internas do banco (security definer, que já conferem quem chama — ex.: resposta
-- do admin, pagamento manual de rifa) e o agendador passam normalmente.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.gravacao_do_site() returns boolean
language sql stable set search_path = '' as $$ select current_user in ('anon', 'authenticated') $$;

-- Rifa: o total é sempre quantidade × preço da rifa; quem não é admin só cria pagamento
-- pendente, não manual e sem revisão, numa rifa aberta e sem passar do número de bilhetes.
-- roda com as permissões de quem grava (security invoker): assim current_user diz se veio do site
create or replace function public.raffle_payments_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
declare r public.raffles%rowtype;
begin
  if not public.gravacao_do_site() then return new; end if;
  if auth.uid() is null then raise exception 'Faça login.' using errcode = '42501'; end if;
  select * into r from public.raffles where id = new.raffle_id;
  if not found or r.status <> 'aberta' then raise exception 'Esta rifa não está aberta.' using errcode = '42501'; end if;
  if new.quantity is null or new.quantity < 1 or new.quantity > r.ticket_count then raise exception 'Quantidade inválida.' using errcode = '22023'; end if;
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.total_amount := new.quantity * r.ticket_price;
    new.status := 'pendente';
    new.is_manual := false;
    new.reviewed_by := null; new.reviewed_at := null; new.reject_reason := null;
    new.created_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.raffle_payments_guard() from public, anon, authenticated;
drop trigger if exists raffle_payments_guard_t on public.raffle_payments;
create trigger raffle_payments_guard_t before insert on public.raffle_payments
  for each row execute function public.raffle_payments_guard();

-- Ofertas de cartas: nasce pendente; depois só muda o status, e só do jeito certo
-- (comprador cancela; vendedor aceita ou recusa). Preço, cartas e pessoas não mudam.
-- roda com as permissões de quem grava (security invoker): assim current_user diz se veio do site
create or replace function public.card_offers_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.gravacao_do_site() then return new; end if;
  if me is null then raise exception 'Faça login.' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    if new.buyer_id = new.seller_id then raise exception 'Não dá para fazer oferta na própria carta.' using errcode = '42501'; end if;
    new.status := 'pendente'; new.created_at := now(); new.updated_at := now();
    return new;
  end if;
  if (new.id, new.buyer_id, new.seller_id, new.slot_key, new.set_id, new.card_n, new.version, new.card_name, new.offer_price,
      new.buyer_cidade, new.buyer_uf, new.store_id, new.message, new.created_at)
     is distinct from
     (old.id, old.buyer_id, old.seller_id, old.slot_key, old.set_id, old.card_n, old.version, old.card_name, old.offer_price,
      old.buyer_cidade, old.buyer_uf, old.store_id, old.message, old.created_at) then
    raise exception 'Só o status da oferta pode mudar.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'pendente' then raise exception 'Esta oferta já foi respondida.' using errcode = '42501'; end if;
    if not ((me = old.buyer_id and new.status = 'cancelada') or (me = old.seller_id and new.status in ('aceita', 'recusada'))) then
      raise exception 'Você não pode mudar esta oferta para esse status.' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.card_offers_guard() from public, anon, authenticated;
drop trigger if exists card_offers_guard_t on public.card_offers;
create trigger card_offers_guard_t before insert or update on public.card_offers
  for each row execute function public.card_offers_guard();

-- Opiniões (feedback antigo): quem enviou só pode marcar a resposta como lida (ack).
-- roda com as permissões de quem grava (security invoker): assim current_user diz se veio do site
create or replace function public.feedback_messages_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if not public.gravacao_do_site() then return new; end if;
  if (new.id, new.user_id, new.message, new.created_at, new.reply, new.replied_at)
     is distinct from (old.id, old.user_id, old.message, old.created_at, old.reply, old.replied_at) then
    raise exception 'Só dá para marcar a resposta como lida.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.feedback_messages_guard() from public, anon, authenticated;
drop trigger if exists feedback_messages_guard_t on public.feedback_messages;
create trigger feedback_messages_guard_t before update on public.feedback_messages
  for each row execute function public.feedback_messages_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) Prints das opiniões: espaço privado. Cada pessoa vê só os próprios prints
--    (pasta com o ID dela) e a equipe vê todos, por links temporários.
-- ─────────────────────────────────────────────────────────────────────────────
update storage.buckets set public = false where id = 'feedback-prints';
drop policy if exists "feedback-prints leitura propria ou admin" on storage.objects;
create policy "feedback-prints leitura propria ou admin" on storage.objects for select to authenticated
  using (bucket_id = 'feedback-prints' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.mk_is_admin()));
-- as opiniões guardam o caminho do arquivo, não um endereço público
update public.tester_items
   set images = (select array_agg(regexp_replace(u, '^.*/storage/v1/object/public/feedback-prints/', '') order by o)
                   from unnest(images) with ordinality as x(u, o))
 where images is not null and exists (select 1 from unnest(images) u where u like '%/object/public/feedback-prints/%');

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) Cópias antigas de coleções (17 e 18/11/2026): fora do schema público, sem acesso
--    pela API. Ficam guardadas só como garantia; apagar quando não forem mais necessárias:
--    drop schema arquivo_privado cascade;
-- ─────────────────────────────────────────────────────────────────────────────
create schema if not exists arquivo_privado;
revoke all on schema arquivo_privado from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['collection_bkp_20261117', 'collection_bkp_20261118', 'custom_binders_bkp_20261118'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I set schema arquivo_privado', t);
    end if;
    if to_regclass('arquivo_privado.' || t) is not null then
      execute format('revoke all on arquivo_privado.%I from public, anon, authenticated', t);
    end if;
  end loop;
end $$;

commit;
