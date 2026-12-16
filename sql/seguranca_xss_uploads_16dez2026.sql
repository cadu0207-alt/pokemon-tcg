-- 16/12/2026 — Segurança: dados do mercado só com valores válidos, leiloeiros só pelo admin, limites de envio.
-- (Aplicado no Supabase pelo Claude; este arquivo é o registro.)

-- 1) Mercado: a versão da carta só pode ser uma das cinco que o site conhece, e nomes/cidade/UF
--    não aceitam caracteres de HTML. Assim, mesmo que alguma tela esqueça de escapar, um texto
--    com código malicioso nunca chega a ser gravado.
alter table public.buy_orders
  add constraint buy_orders_version_valida check (version in ('N','F','RH','RH2','SP')),
  add constraint buy_orders_card_name_sem_html check (card_name !~ '[<>]' and char_length(card_name) <= 120);

alter table public.card_offers
  add constraint card_offers_version_valida check (version in ('N','F','RH','RH2','SP')),
  add constraint card_offers_card_name_sem_html check (card_name !~ '[<>]' and char_length(card_name) <= 120),
  add constraint card_offers_uf_valida check (buyer_uf ~ '^[A-Z]{2}$'),
  add constraint card_offers_cidade_valida check (buyer_cidade !~ '[<>"`&]' and char_length(btrim(buyer_cidade)) between 2 and 80);

alter table public.card_listings
  add constraint card_listings_version_valida check (version in ('N','F','RH','RH2','SP')),
  add constraint card_listings_card_name_sem_html check (card_name !~ '[<>]' and char_length(card_name) <= 120);

-- 4) Leiloeiros: pelo site, só o administrador principal. Sem login só vale pelo painel/SQL do
--    Supabase (sessão que não passa pela API do site), nunca por uma chamada anônima.
create or replace function public.add_auction_admin(p_email text, p_display_name text default null::text)
 returns auction_admins
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid;
  v_row auction_admins%rowtype;
begin
  if auth.uid() is distinct from 'eb9da0ad-9877-4f17-ac5a-6f1da5eebc9b'::uuid
     and (auth.uid() is not null or session_user = 'authenticator') then
    raise exception 'Só o administrador principal pode cadastrar leiloeiros.';
  end if;
  select id into v_uid from auth.users where lower(email) = lower(p_email) limit 1;
  if v_uid is null then
    raise exception 'Nenhum usuário encontrado com esse e-mail. A pessoa precisa entrar no MyDeck (fazer login) pelo menos uma vez antes de ser autorizada.';
  end if;
  insert into auction_admins (user_id, email, display_name, added_by)
    values (v_uid, lower(p_email), nullif(trim(p_display_name),''), coalesce(auth.uid(), 'eb9da0ad-9877-4f17-ac5a-6f1da5eebc9b'))
    on conflict (user_id) do update set
      email = excluded.email,
      display_name = coalesce(excluded.display_name, auction_admins.display_name)
    returning * into v_row;
  return v_row;
end;
$function$;

create or replace function public.remove_auction_admin(p_email text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is distinct from 'eb9da0ad-9877-4f17-ac5a-6f1da5eebc9b'::uuid
     and (auth.uid() is not null or session_user = 'authenticator') then
    raise exception 'Só o administrador principal pode remover leiloeiros.';
  end if;
  delete from auction_admins where lower(email) = lower(p_email);
end;
$function$;

revoke execute on function public.add_auction_admin(text, text) from public, anon;
revoke execute on function public.remove_auction_admin(text) from public, anon;
grant execute on function public.add_auction_admin(text, text) to authenticated;
grant execute on function public.remove_auction_admin(text) to authenticated;

-- 5) Envios: só imagens (e PDF no comprovante de rifa), até 5 MB.
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp']
  where id = 'leilao-fotos';
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','application/pdf']
  where id = 'rifa-comprovantes';
