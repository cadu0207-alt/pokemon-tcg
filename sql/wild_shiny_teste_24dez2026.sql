-- Pokémon Escondidos: teste de shiny por conta (24/12/2026, pedido do Eduardo para ver o Charizard shiny).
-- insert into public.wild_shiny_teste (user_id) values ('<uuid>');  -> a próxima aparição dessa conta vem shiny.
create table if not exists public.wild_shiny_teste (user_id uuid primary key, created_at timestamptz not null default now());
alter table public.wild_shiny_teste enable row level security;
revoke all on public.wild_shiny_teste from anon, authenticated;

CREATE OR REPLACE FUNCTION public.wild_spawn()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_daily_max constant int      := 200;  -- avaliação 23/12/2026: era 450
  c_min_gap   constant interval := interval '90 seconds';  -- avaliação 23/12/2026: era 20 s (o site espera 112–337 s)
  c_new_gap   constant interval := interval '20 seconds';  -- quem ainda não capturou nenhum: 1º Pokémon em 30–55 s
  c_event_gap constant interval := interval '30 seconds';  -- durante evento (o site espera 45–135 s)
  c_event_extra constant int    := 100;                     -- aparições a mais no dia, só enquanto há evento
  v_gap    interval;
  c_ttl       constant interval := interval '60 seconds';
  v_day    public.wild_daily;
  v_ev     public.wild_events;
  v_slug   text;
  v_dex    smallint;
  v_id     uuid;
  v_event  bigint;
  v_rows   int;
  v_balls  public.wild_balls;
  v_gift   jsonb;
  v_rarity text;
  v_roll   double precision;
  v_spare  jsonb;
  v_shiny  boolean := false;
  v_sh_slug text;
  v_sh_dex  smallint;
  v_force_shiny boolean := false;
begin
  if auth.uid() is null then raise exception 'Você precisa estar logado.'; end if;
  v_day := public.wild_daily_touch(auth.uid());
  select * into v_ev from public.wild_events w
   where w.cancelled_at is null and w.starts_at <= now() and w.ends_at > now()
   order by w.starts_at limit 1;
  if v_day.spawns >= (c_daily_max + (case when v_ev.id is not null then c_event_extra else 0 end)) then
    return jsonb_build_object('ok', false, 'reason', 'teto_diario');
  end if;
  v_gap := case when v_ev.id is not null then c_event_gap
                when not exists (select 1 from public.wild_catches c where c.user_id = auth.uid()) then c_new_gap
                else c_min_gap end;
  if v_day.last_spawn_at is not null and now() - v_day.last_spawn_at < v_gap then
    return jsonb_build_object('ok', false, 'reason', 'muito_cedo',
      'retry_in', greatest(1, ceil(extract(epoch from (v_gap - (now() - v_day.last_spawn_at)))))::int);
  end if;
  if v_ev.id is not null and random() < v_ev.boost_pct / 100.0 then
    if v_ev.kind = 'species' then
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.slug = v_ev.slug;
    else
      select s.slug, s.dex into v_slug, v_dex from public.wild_species s where s.rarity = v_ev.rarity order by random() limit 1;
    end if;
    if v_slug is not null then v_event := v_ev.id; end if;
  end if;

  -- 23/12/2026 (R1): primeiro a raridade, pela meta do dia (240 comuns : 86 raras : 34 especiais : 24 ultra-raras),
  -- depois uma espécie dessa raridade com chance igual. Antes o peso era por espécie e a ultra-rara saía 10x menos.
  if v_slug is null then
    v_roll := random() * 384;
    v_rarity := case when v_roll < 240 then 'comum'
                     when v_roll < 326 then 'rara'
                     when v_roll < 360 then 'especial'
                     else 'ultra_rara' end;
    select s.slug, s.dex into v_slug, v_dex
      from public.wild_species s where s.rarity = v_rarity
     order by random() limit 1;
  end if;
  if v_slug is null then -- reserva: raridade sem espécie cadastrada (não deveria acontecer)
    select s.slug, s.dex into v_slug, v_dex from public.wild_species s order by random() limit 1;
  end if;

  -- 23/12/2026 (shiny): 1 em wp_shiny_odds() aparições vem shiny, entre os shinies já liberados. A chance não
  -- depende de quantos estão liberados; se nenhum estiver, a aparição segue normal.
  -- 24/12/2026: teste do administrador. Uma linha em wild_shiny_teste faz a PRÓXIMA aparição daquela conta vir shiny
  -- (uma vez só: a linha é apagada aqui). Só o banco grava nessa tabela; o site não tem acesso.
  if exists (select 1 from public.wild_shiny_teste t where t.user_id = auth.uid()) then
    delete from public.wild_shiny_teste where user_id = auth.uid();
    v_force_shiny := true;
  end if;
  if v_force_shiny or random() < 1.0 / public.wp_shiny_odds() then
    select s.slug, s.dex into v_sh_slug, v_sh_dex
      from public.wild_shiny_species x join public.wild_species s on s.slug = x.slug
     where x.released_at <= now()
     order by random() limit 1;
    if v_sh_slug is not null then
      v_slug := v_sh_slug; v_dex := v_sh_dex; v_shiny := true;
      if v_ev.kind is distinct from 'species' or v_ev.slug is distinct from v_slug then v_event := null; end if;
    end if;
  end if;

  delete from public.wild_spawns where created_at < now() - interval '1 day';
  insert into public.wild_spawns (user_id, slug, expires_at, shiny) values (auth.uid(), v_slug, now() + c_ttl, v_shiny) returning id into v_id;
  update public.wild_daily set spawns = spawns + 1, last_spawn_at = now(), updated_at = now() where user_id = auth.uid();

  -- 27/11/2026: kit do evento, 2 Great Balls na primeira aparição de cada evento, uma vez por conta
  if v_ev.id is not null then
    insert into public.wild_ball_grants (user_id, kind, ref, tier, qty)
    values (auth.uid(), 'event', v_ev.id::text, 'greatball', 2)
    on conflict (user_id, kind, ref) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.wild_init_balls();
      update public.wild_balls set greatball = greatball + 2, updated_at = now()
       where user_id = auth.uid() returning * into v_balls;
      v_gift := jsonb_build_object('tier', 'greatball', 'qty', 2, 'balls',
        jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball));
    end if;
  end if;

  -- 23/12/2026 (R2): sem nenhuma bola, a aparição traz 1 Poké Ball (dentro do teto diário de uso do site)
  perform public.wild_init_balls();
  select * into v_balls from public.wild_balls where user_id = auth.uid();
  if coalesce(v_balls.pokeball, 0) + coalesce(v_balls.greatball, 0) + coalesce(v_balls.ultraball, 0) + coalesce(v_balls.masterball, 0) = 0 then
    update public.wild_daily
       set passive_balls = passive_balls + 1, last_passive_at = now(), updated_at = now()
     where user_id = auth.uid() and passive_balls < public.wp_passive_ball_cap();
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      update public.wild_balls set pokeball = pokeball + 1, updated_at = now()
       where user_id = auth.uid() returning * into v_balls;
      v_spare := jsonb_build_object('tier', 'pokeball', 'qty', 1, 'balls',
        jsonb_build_object('pokeball', v_balls.pokeball, 'greatball', v_balls.greatball, 'ultraball', v_balls.ultraball, 'masterball', v_balls.masterball));
    end if;
  end if;

  return jsonb_build_object('ok', true, 'spawn_id', v_id, 'slug', v_slug, 'dex', v_dex, 'event_id', v_event,
                            'event_gift', v_gift, 'spare_ball', v_spare, 'shiny', v_shiny);
end;
$function$;

notify pgrst, 'reload schema';
