-- 14/12/2026 — já aplicada no banco (migração cb_apply_owned).
-- Fichário manual: grava só a diferença das marcações, para um aparelho não apagar o que o outro marcou.
create or replace function public.cb_apply_owned(p_binder uuid, p_set jsonb default '{}'::jsonb, p_remove text[] default '{}'::text[])
returns setof public.custom_binders
language sql
security invoker
set search_path = public
as $$
  update public.custom_binders
     set filter_config = jsonb_set(coalesce(filter_config, '{}'::jsonb), '{manual_owned}',
           (coalesce(filter_config->'manual_owned', '{}'::jsonb) - coalesce(p_remove, '{}'::text[])) || coalesce(p_set, '{}'::jsonb), true),
         updated_at = now()
   where id = p_binder and user_id = auth.uid()
   returning *;
$$;
revoke all on function public.cb_apply_owned(uuid, jsonb, text[]) from public, anon;
grant execute on function public.cb_apply_owned(uuid, jsonb, text[]) to authenticated;

-- 14/12/2026 — travas no texto que o painel admin exibe (migração trava_texto_painel_admin).
alter table public.tab_visits add constraint tab_visits_tab_id_chk check (tab_id ~ '^[A-Za-z0-9_-]{1,40}$');
alter table public.collection add constraint collection_slot_key_chk check (slot_key !~ '[<>"''`&]' and length(slot_key) <= 160);
