-- 01/01/2027: usado pela página de teste scanner-teste.html (escanear cartas pela câmera).
-- Acrescenta cartas a um fichário personalizado manual numa gravação só, sem repetir as que já estão
-- e sem perder o que outro aparelho acrescentou ao mesmo tempo. Roda com as permissões de quem chama (RLS).
create or replace function public.cb_add_cards(p_binder uuid, p_refs jsonb)
returns public.custom_binders language plpgsql security invoker set search_path to '' as $$
declare b public.custom_binders; novos jsonb := '[]'::jsonb; r jsonb; ref jsonb;
begin
  if (select auth.uid()) is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  if jsonb_typeof(p_refs) <> 'array' or jsonb_array_length(p_refs) = 0 or jsonb_array_length(p_refs) > 300 then
    raise exception 'Lista de cartas inválida.' using errcode = '22023';
  end if;
  select * into b from public.custom_binders where id = p_binder for update;
  if not found then raise exception 'Fichário não encontrado.' using errcode = '22023'; end if;
  if coalesce(b.filter_config->>'type', 'manual') <> 'manual' then raise exception 'Esse fichário não aceita cartas avulsas.' using errcode = '22023'; end if;
  for r in select value from jsonb_array_elements(p_refs) loop
    if jsonb_typeof(r) <> 'object'
       or coalesce(r->>'set', '') !~ '^[a-z0-9]{2,20}$'
       or coalesce(r->>'n', '') !~ '^[A-Za-z0-9][A-Za-z0-9 _./+-]{0,19}$'
       or (r ? 'lang' and coalesce(r->>'lang', '') !~ '^(en|jp|cn)$') then
      raise exception 'Cartas inválidas.' using errcode = '22023';
    end if;
    ref := jsonb_build_object('set', r->>'set', 'n', r->>'n') || case when r ? 'lang' then jsonb_build_object('lang', r->>'lang') else '{}'::jsonb end;
    if not exists (select 1 from jsonb_array_elements(coalesce(b.card_ids, '[]'::jsonb) || novos) x
                   where x->>'set' = ref->>'set' and x->>'n' = ref->>'n' and coalesce(x->>'lang', 'pt') = coalesce(ref->>'lang', 'pt')) then
      novos := novos || jsonb_build_array(ref);
    end if;
  end loop;
  if jsonb_array_length(novos) > 0 then
    update public.custom_binders set card_ids = coalesce(card_ids, '[]'::jsonb) || novos, updated_at = now()
     where id = p_binder returning * into b;
    if not found then raise exception 'Sem permissão para mexer nesse fichário.' using errcode = '42501'; end if;
  end if;
  return b;
end $$;
revoke all on function public.cb_add_cards(uuid, jsonb) from public, anon;
grant execute on function public.cb_add_cards(uuid, jsonb) to authenticated;
