-- 01/01/2027: otimizações que não mudam nenhuma funcionalidade.
-- 1) Leilões saem do tempo real (Realtime). Era o que mais consumia tempo do banco; a tela do leilão
--    passou a atualizar por consulta leve a cada 8 s (leilao.js). As notificações continuam em tempo real.
alter publication supabase_realtime drop table public.auctions;

-- 2) Políticas de segurança (RLS): auth.uid() e mk_is_admin() passam a ser calculados uma vez por consulta,
--    e não uma vez por linha. Mesma regra, só mais rápida. (Tabelas do MyDeck; invest_* ficam como estão.)
do $do$
declare r record; q text; w text; sql text;
begin
  for r in
    select p.tablename, p.policyname, p.qual, p.with_check
    from pg_policies p
    where p.schemaname = 'public' and p.tablename !~ '^(invest_|ilhas_)'
      and (coalesce(p.qual,'') ~ '(?<!SELECT )(auth\.uid|mk_is_admin)\(\)' or coalesce(p.with_check,'') ~ '(?<!SELECT )(auth\.uid|mk_is_admin)\(\)')
  loop
    q := regexp_replace(r.qual, '(?<!SELECT )(auth\.uid|mk_is_admin)\(\)', '(SELECT \1())', 'g');
    w := regexp_replace(r.with_check, '(?<!SELECT )(auth\.uid|mk_is_admin)\(\)', '(SELECT \1())', 'g');
    sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
    if q is not null then sql := sql || ' using (' || q || ')'; end if;
    if w is not null then sql := sql || ' with check (' || w || ')'; end if;
    execute sql;
  end loop;
end $do$;

-- 3) Índices para as ligações entre tabelas (chaves estrangeiras) que não tinham índice
--    (deixa mais rápidas as exclusões e as buscas por essas colunas).
do $do$
declare r record; cols text; nm text;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname, c.conrelid, c.conkey
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and t.relname !~ '^(invest_|ilhas_)'
      and not exists (
        select 1 from pg_index i
        where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:cardinality(c.conkey)-1] = c.conkey)
  loop
    select string_agg(quote_ident(a.attname), ', ' order by k.ord) into cols
    from unnest(r.conkey) with ordinality k(attnum, ord)
    join pg_attribute a on a.attrelid = r.conrelid and a.attnum = k.attnum;
    nm := left('idx_' || r.conname, 63);
    execute format('create index if not exists %I on %s (%s)', nm, r.tbl, cols);
  end loop;
end $do$;
