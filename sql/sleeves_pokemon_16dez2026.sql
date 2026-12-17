-- 16/12/2026 — Pokémon/personagens de cada sleeve (marcações do sleeves.juvian.dev), para buscar sleeves pelo Pokémon.
-- Aplicado no Supabase pelo Claude. Os dados vêm de data/sleeves_pokemon.json (tarefa .github/workflows/sleeves_pokemon.yml).
alter table public.sleeves add column if not exists pokemon text[] not null default '{}';
alter table public.sleeves add constraint sleeves_pokemon_valido
  check (cardinality(pokemon) <= 200 and array_to_string(pokemon, '|') !~ '[<>"`]' and char_length(array_to_string(pokemon, '|')) <= 4000);
