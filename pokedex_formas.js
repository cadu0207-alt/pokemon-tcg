// pokedex_formas.js — Pokédex de Formas (ordem Pokédex Nacional)

const POKEDEX_FORM_CATEGORIES = [
  { key: 'regional', label: 'Formas Regionais (Alola, Galar, Hisui, Paldea)' },
  { key: 'mega',     label: 'Megaevoluções & Primal' },
  { key: 'gmax',     label: 'Gigantamax' },
  { key: 'alt',      label: 'Formas Alternativas & Especiais' }
];

// Cada entrada tem:
// - id: identificador único da forma (chave do slot no fichário)
// - dex: número na Pokédex Nacional (define a ordenação)
// - name: nome exibido na vaga
// - category: 'regional' | 'mega' | 'gmax' | 'alt'
// - regionTag: rótulo curto opcional ('Alola', 'Galar', 'Hisui', 'Paldea', etc.)
// - artId: ID ou slug para sprite/artwork (fallback automático para arte oficial do dex base)
// - matchers: regexes testadas contra (card.name + ' ' + card.nameEn) para sugerir cartas automaticamente
const POKEDEX_FORMAS = [
  // ── Exemplos de Formas Regionais (ordem dex) ──────────────────
  { id: 'rattata-alola',     dex: 19,  name: 'Rattata de Alola',     category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+rattata\b/i, /\brattata\s+de\s+alola\b/i] },
  { id: 'raticate-alola',    dex: 20,  name: 'Raticate de Alola',    category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+raticate\b/i, /\braticate\s+de\s+alola\b/i] },
  { id: 'raichu-alola',      dex: 26,  name: 'Raichu de Alola',      category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+raichu\b/i, /\braichu\s+de\s+alola\b/i] },
  { id: 'sandshrew-alola',   dex: 27,  name: 'Sandshrew de Alola',   category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+sandshrew\b/i, /\bsandshrew\s+de\s+alola\b/i] },
  { id: 'sandslash-alola',   dex: 28,  name: 'Sandslash de Alola',   category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+sandslash\b/i, /\bsandslash\s+de\s+alola\b/i] },
  { id: 'vulpix-alola',      dex: 37,  name: 'Vulpix de Alola',      category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+vulpix\b/i, /\bvulpix\s+de\s+alola\b/i] },
  { id: 'ninetales-alola',   dex: 38,  name: 'Ninetales de Alola',   category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+ninetales\b/i, /\bninetales\s+de\s+alola\b/i] },
  { id: 'meowth-alola',      dex: 52,  name: 'Meowth de Alola',      category: 'regional', regionTag: 'Alola',  matchers: [/\balolan\s+meowth\b/i, /\bmeowth\s+de\s+alola\b/i] },
  { id: 'meowth-galar',      dex: 52,  name: 'Meowth de Galar',      category: 'regional', regionTag: 'Galar',  matchers: [/\bgalarian\s+meowth\b/i, /\bmeowth\s+de\s+galar\b/i] },
  { id: 'growlithe-hisui',   dex: 58,  name: 'Growlithe de Hisui',   category: 'regional', regionTag: 'Hisui',  matchers: [/\bhisuian\s+growlithe\b/i, /\bgrowlithe\s+de\s+hisui\b/i] },
  { id: 'arcanine-hisui',    dex: 59,  name: 'Arcanine de Hisui',    category: 'regional', regionTag: 'Hisui',  matchers: [/\bhisuian\s+arcanine\b/i, /\barcanine\s+de\s+hisui\b/i] },
  { id: 'ponyta-galar',      dex: 77,  name: 'Ponyta de Galar',      category: 'regional', regionTag: 'Galar',  matchers: [/\bgalarian\s+ponyta\b/i, /\bponyta\s+de\s+galar\b/i] },
  { id: 'rapidash-galar',    dex: 78,  name: 'Rapidash de Galar',    category: 'regional', regionTag: 'Galar',  matchers: [/\bgalarian\s+rapidash\b/i, /\brapidash\s+de\s+galar\b/i] },
  { id: 'tauros-paldea-combat', dex: 128, name: 'Tauros de Paldea (Combate)', category: 'regional', regionTag: 'Paldea', matchers: [/\bpaldean\s+tauros\b/i, /\btauros\s+de\s+paldea\b/i] },
  { id: 'wooper-paldea',     dex: 194, name: 'Wooper de Paldea',     category: 'regional', regionTag: 'Paldea', matchers: [/\bpaldean\s+wooper\b/i, /\bwooper\s+de\s+paldea\b/i] },
  { id: 'zorua-hisui',       dex: 570, name: 'Zorua de Hisui',       category: 'regional', regionTag: 'Hisui',  matchers: [/\bhisuian\s+zorua\b/i, /\bzorua\s+de\s+hisui\b/i] },
  { id: 'zoroark-hisui',     dex: 571, name: 'Zoroark de Hisui',     category: 'regional', regionTag: 'Hisui',  matchers: [/\bhisuian\s+zoroark\b/i, /\bzoroark\s+de\s+hisui\b/i] },

  // ── Exemplos de Megaevoluções (ordem dex) ─────────────────────
  { id: 'venusaur-mega',     dex: 3,   name: 'Mega Venusaur',        category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+venusaur\b/i] },
  { id: 'charizard-mega-x',  dex: 6,   name: 'Mega Charizard X',     category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+charizard\b.*\bx\b/i] },
  { id: 'charizard-mega-y',  dex: 6,   name: 'Mega Charizard Y',     category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+charizard\b.*\by\b/i] },
  { id: 'blastoise-mega',    dex: 9,   name: 'Mega Blastoise',       category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+blastoise\b/i] },
  { id: 'gengar-mega',       dex: 94,  name: 'Mega Gengar',          category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+gengar\b/i] },
  { id: 'lucario-mega',      dex: 448, name: 'Mega Lucario',         category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+lucario\b/i] },
  { id: 'gardevoir-mega',    dex: 282, name: 'Mega Gardevoir',       category: 'mega',     regionTag: 'Mega',   matchers: [/\b(mega|m)\s+gardevoir\b/i] },

  // ── Exemplos de Gigantamax (ordem dex) ────────────────────────
  { id: 'charizard-gmax',    dex: 6,   name: 'Charizard Gigantamax', category: 'gmax',     regionTag: 'G-Max',  matchers: [/\bcharizard\s+vmax\b/i, /\bgigantamax\s+charizard\b/i] },
  { id: 'pikachu-gmax',      dex: 25,  name: 'Pikachu Gigantamax',   category: 'gmax',     regionTag: 'G-Max',  matchers: [/\bpikachu\s+vmax\b/i, /\bgigantamax\s+pikachu\b/i] },
  { id: 'gengar-gmax',       dex: 94,  name: 'Gengar Gigantamax',    category: 'gmax',     regionTag: 'G-Max',  matchers: [/\bgengar\s+vmax\b/i, /\bgigantamax\s+gengar\b/i] },

  // ── Exemplos de Formas Alternativas (ordem dex) ───────────────
  { id: 'castform-sunny',    dex: 351, name: 'Castform (Forma Sol)',   category: 'alt',    regionTag: 'Forma',  matchers: [/\bcastform\b.*\b(sunny|sol)\b/i] },
  { id: 'castform-rainy',    dex: 351, name: 'Castform (Forma Chuva)', category: 'alt',    regionTag: 'Forma',  matchers: [/\bcastform\b.*\b(rainy|chuva)\b/i] },
  { id: 'castform-snowy',    dex: 351, name: 'Castform (Forma Neve)',  category: 'alt',    regionTag: 'Forma',  matchers: [/\bcastform\b.*\b(snowy|neve)\b/i] },
  { id: 'deoxys-attack',     dex: 386, name: 'Deoxys (Forma Ataque)',  category: 'alt',    regionTag: 'Forma',  matchers: [/\bdeoxys\b.*\b(attack|ataque)\b/i] },
  { id: 'deoxys-defense',    dex: 386, name: 'Deoxys (Forma Defesa)',  category: 'alt',    regionTag: 'Forma',  matchers: [/\bdeoxys\b.*\b(defense|defesa)\b/i] },
  { id: 'deoxys-speed',      dex: 386, name: 'Deoxys (Forma Velocidade)', category: 'alt', regionTag: 'Forma',  matchers: [/\bdeoxys\b.*\b(speed|velocidade)\b/i] },
  { id: 'rotom-heat',        dex: 479, name: 'Rotom Calor (Heat)',     category: 'alt',    regionTag: 'Forma',  matchers: [/\bheat\s+rotom\b/i, /\brotom\s+calor\b/i] },
  { id: 'rotom-wash',        dex: 479, name: 'Rotom Lavagem (Wash)',   category: 'alt',    regionTag: 'Forma',  matchers: [/\bwash\s+rotom\b/i, /\brotom\s+lavagem\b/i] },
  { id: 'rotom-frost',       dex: 479, name: 'Rotom Geladeira (Frost)',category: 'alt',    regionTag: 'Forma',  matchers: [/\bfrost\s+rotom\b/i, /\brotom\s+geladeira\b/i] },
  { id: 'rotom-fan',         dex: 479, name: 'Rotom Ventilador (Fan)', category: 'alt',    regionTag: 'Forma',  matchers: [/\bfan\s+rotom\b/i, /\brotom\s+ventilador\b/i] },
  { id: 'rotom-mow',         dex: 479, name: 'Rotom Cortador (Mow)',   category: 'alt',    regionTag: 'Forma',  matchers: [/\bmow\s+rotom\b/i, /\brotom\s+cortador\b/i] },
  { id: 'giratina-origin',   dex: 487, name: 'Giratina (Forma Origem)',category: 'alt',    regionTag: 'Forma',  matchers: [/\bgiratina\b.*\b(origin|origem)\b/i] },
  { id: 'shaymin-sky',       dex: 492, name: 'Shaymin (Forma Céu)',    category: 'alt',    regionTag: 'Forma',  matchers: [/\bshaymin\b.*\b(sky|c[eé]u)\b/i] },
  { id: 'lycanroc-midnight', dex: 745, name: 'Lycanroc (Meia-Noite)',  category: 'alt',    regionTag: 'Forma',  matchers: [/\blycanroc\b.*\b(midnight|meia-noite)\b/i] },
  { id: 'lycanroc-dusk',     dex: 745, name: 'Lycanroc (Crepúsculo)',  category: 'alt',    regionTag: 'Forma',  matchers: [/\blycanroc\b.*\b(dusk|crep[uú]sculo)\b/i] },
  { id: 'oricorio-pompom',   dex: 741, name: 'Oricorio (Estilo Animado)', category: 'alt', regionTag: 'Forma',  matchers: [/\boricorio\b.*\b(pom-pom|animado)\b/i] },
  { id: 'oricorio-pau',      dex: 741, name: 'Oricorio (Estilo Pa\'u)',   category: 'alt', regionTag: 'Forma',  matchers: [/\boricorio\b.*\bpa'?u\b/i] },
  { id: 'oricorio-sensu',    dex: 741, name: 'Oricorio (Estilo Sensu)',  category: 'alt', regionTag: 'Forma',  matchers: [/\boricorio\b.*\bsensu\b/i] },
  { id: 'ursaluna-bloodmoon',dex: 901, name: 'Ursaluna Lua Sangrenta', category: 'alt',    regionTag: 'Forma',  matchers: [/\bbloodmoon\s+ursaluna\b/i, /\bursaluna\s+lua\s+sangrenta\b/i] },
  { id: 'ogerpon-wellspring',dex: 1017,name: 'Ogerpon Máscara Nascente',category: 'alt',    regionTag: 'Forma',  matchers: [/\bwellspring\s+mask\s+ogerpon\b/i, /\bogerpon\b.*\bnascente\b/i] },
  { id: 'ogerpon-hearthflame',dex:1017,name: 'Ogerpon Máscara Fornalha',category: 'alt',    regionTag: 'Forma',  matchers: [/\bhearthflame\s+mask\s+ogerpon\b/i, /\bogerpon\b.*\bfornalha\b/i] },
  { id: 'ogerpon-cornerstone',dex:1017,name: 'Ogerpon Máscara Alicerce',category: 'alt',    regionTag: 'Forma',  matchers: [/\bcornerstone\s+mask\s+ogerpon\b/i, /\bogerpon\b.*\balicerce\b/i] }
];

// Ordena sempre por número da Pokédex Nacional e mantém a ordem de declaração dentro do mesmo dex
const POKEDEX_FORMAS_SORTED = POKEDEX_FORMAS
  .map(function (f, idx) { return Object.assign({}, f, { _order: idx }); })
  .sort(function (a, b) { return (a.dex - b.dex) || (a._order - b._order); });
