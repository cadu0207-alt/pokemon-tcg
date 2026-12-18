-- ════════════════════════════════════════════════════════════════════════════════════
-- REFORÇO DE SEGURANÇA — 18/12/2026
-- 1. Ilhas: nome do jogador aparecia sem escape no ranking do jogo (XSS) → o banco recusa
--    nome/personagem com caracteres de HTML; pontos e nível não podem mais ser inflados à
--    vontade pelo próprio jogador (teto de ganho por tempo); dono/temporada/slot travados.
-- 2. Dias ativos (agora público no perfil): a data da visita é sempre "hoje" no servidor —
--    antes dava para gravar datas passadas/futuras e inflar o número.
-- 3. Comentários e mensagens: limite de tamanho no banco.
-- 4. Links de compartilhamento de fichário: códigos novos com 128 bits (eram 40).
-- 5. Arquivos públicos (fotos de sleeves, notícias, leilão, produtos): ninguém mais lista o
--    conteúdo das pastas; as imagens continuam abrindo pelo link normalmente.
-- 6. Função pesada do ranking do minigame só roda por dentro (não pela API).
-- 7. Tabelas de segredos sem nenhuma permissão para anon/authenticated (defesa extra além do RLS).
-- ════════════════════════════════════════════════════════════════════════════════════

-- ── 1. Ilhas ──
create or replace function public.ilhas_jogadores_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$  -- invoker: gravacao_do_site() precisa ver o papel de quem grava
declare horas numeric; teto int;
begin
  new.nome := btrim(regexp_replace(coalesce(new.nome, ''), '\s+', ' ', 'g'));
  if new.nome = '' then new.nome := 'Ilhéu'; end if;
  if new.nome ~ '[<>"''&`\\]' then raise exception 'Nome com caracteres não permitidos.' using errcode = '22023'; end if;
  if public.perfil_texto_proibido(new.nome) then raise exception 'Nome não permitido.' using errcode = '22023'; end if;
  if coalesce(new.personagem, '') !~ '^[A-Za-z0-9 _-]{0,24}$' then raise exception 'Personagem inválido.' using errcode = '22023'; end if;
  if tg_op = 'UPDATE' and public.gravacao_do_site() then
    new.user_id := old.user_id; new.temporada_id := old.temporada_id; new.slot := old.slot; new.entrou_em := old.entrou_em;
    if new.nivel > old.nivel + 2 then raise exception 'Nível inválido.' using errcode = '22023'; end if;
    horas := greatest(extract(epoch from (now() - coalesce(old.updated_at, old.entrou_em, now()))) / 3600.0, 0);
    teto := old.pontos + 300 + ceil(4000 * least(horas, 1))::int; -- no máximo ~1 h de ganho por gravação; o jogo reenvia o total e o banco alcança aos poucos
    if new.pontos > teto then new.pontos := teto; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke all on function public.ilhas_jogadores_guard() from public, anon;
grant execute on function public.ilhas_jogadores_guard() to authenticated;
grant execute on function public.perfil_texto_proibido(text) to authenticated;
drop trigger if exists ilhas_jogadores_guard on public.ilhas_jogadores;
create trigger ilhas_jogadores_guard before insert or update on public.ilhas_jogadores
  for each row execute function public.ilhas_jogadores_guard();

-- ── 2. visitas sempre com a data de hoje (horário de Brasília) ──
create or replace function public.visitas_data_hoje()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.gravacao_do_site() then new.visit_date := (now() at time zone 'America/Sao_Paulo')::date; end if;
  return new;
end $$;
revoke all on function public.visitas_data_hoje() from public, anon, authenticated;
drop trigger if exists site_visits_data_hoje on public.site_visits;
create trigger site_visits_data_hoje before insert or update on public.site_visits for each row execute function public.visitas_data_hoje();
drop trigger if exists tab_visits_data_hoje on public.tab_visits;
create trigger tab_visits_data_hoje before insert or update on public.tab_visits for each row execute function public.visitas_data_hoje();

-- ── 3. tamanhos ──
alter table public.pokemon_news_comments drop constraint if exists pokemon_news_comments_body_tamanho;
alter table public.pokemon_news_comments add constraint pokemon_news_comments_body_tamanho check (char_length(btrim(body)) between 1 and 1000);
alter table public.feedback_messages drop constraint if exists feedback_messages_message_tamanho;
alter table public.feedback_messages add constraint feedback_messages_message_tamanho check (char_length(btrim(message)) between 1 and 2000);

-- ── 4. links de fichário com código longo ──
alter table public.binder_shares alter column token set default replace(gen_random_uuid()::text, '-', '');

-- ── 5. storage: sem listagem pública ──
drop policy if exists "sleeves leitura publica" on storage.objects;
create policy "sleeves leitura propria ou admin" on storage.objects for select to authenticated
  using (bucket_id = 'sleeves' and (((storage.foldername(name))[1] = (select auth.uid())::text) or public.mk_is_admin()));
drop policy if exists "news-images leitura publica" on storage.objects;
create policy "news-images leitura staff" on storage.objects for select to authenticated
  using (bucket_id = 'news-images' and public.is_staff_for('inicio'));
drop policy if exists "leilao-fotos leitura publica" on storage.objects;
create policy "leilao-fotos leitura admin" on storage.objects for select to authenticated
  using (bucket_id = 'leilao-fotos' and public.is_auction_admin());
drop policy if exists "mk-products leitura publica" on storage.objects;
create policy "mk-products leitura membro" on storage.objects for select to authenticated
  using (bucket_id = 'mk-products' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and public.mk_is_member(((storage.foldername(name))[1])::uuid));

-- ── 6. ranking do minigame ──
revoke execute on function public.wild_ranking_compute(text) from public, anon, authenticated;

-- ── 7. segredos ──
revoke all on table public.ml_tokens, public.mk_seller_secrets, public.app_private_config, public.mk_payment_events,
  public.email_unsub_tokens from anon, authenticated;
