-- 18/12/2026: admins completos do site numa tabela (antes era um id fixo, só o dono).
-- site_admins (só o banco lê) + is_site_admin(uid). As funções e políticas que comparavam com o id do dono
-- passaram a usar is_site_admin() — menos as de investimentos pessoais (invest_*) e os avisos que vão só pro dono.
-- Admins: dono + mndss.alice@gmail.com. Para adicionar alguém: insert into public.site_admins(user_id) values ('<uuid>');
-- e incluir o mesmo id em ADMIN_UIDS (lojas.js), que só controla o que a tela mostra.
create table if not exists public.site_admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now(), note text);
alter table public.site_admins enable row level security;
revoke all on public.site_admins from anon, authenticated;
create or replace function public.is_site_admin(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (select 1 from public.site_admins where user_id = p_uid)
$$;
-- (troca do id fixo nas funções e políticas feita por um bloco DO com replace/regexp_replace — ver migração site_admins_18dez2026)
