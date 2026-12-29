// ================================================================
// MyDeck — Pokémon Escondidos + Pokébolas (wild_pokemon.js)
// ================================================================
// Minigame de captura (Kanto 151) com pokébolas, anel de habilidade,
// mochila com atributos individuais, doces/treino, missões diárias e
// semanais e batalha por turnos na Arena.
//
// Com conta, o SERVIDOR (Supabase, funções wild_*/wp_*/battle_* em
// sql/wild_*.sql) decide tudo: qual Pokémon aparece e quando
// (wild_spawn), captura, saldo de bolas, atributos, XP, doces, missões
// e cada rodada da batalha. O navegador só desenha e manda a escolha
// do jogador. As tabelas wild_* só aceitam leitura do próprio dono;
// toda escrita passa por RPC.
// Sem conta (visitante), a captura é local e só decorativa
// (localStorage); até 10 comuns vão para a conta ao criar uma.
//
// Arquivo AUTOCONTIDO: não edita app.js/style.css/index.html (além
// da 1 linha de <script> já existente). Prefixo wp* em tudo.
//
// ── Raridade (Kanto 151, classificação por estágio de evolução) ──
// comum (70): formas base/intermediárias de linhas evolutivas
// rara (54): evoluções finais "normais"
// especial (21): evoluções finais icônicas/fortes + únicos (Ditto,
//   Porygon, Eeveelutions, fósseis, Snorlax, Kangaskhan, Chansey...)
// ultra_rara (6): as 5 lendárias de Kanto (Articuno/Zapdos/Moltres/
//   Mewtwo/Mew) + Dragonite (pseudo-lendário)
// Rascunho ajustável — dex/nome vêm de POKEDEX_NACIONAL (pokedex_nacional.js),
// raridade foi atribuída manualmente, não pela PokeAPI.
//
// ── Pokébolas ──────────────────────────────────────────────────
// 4 tipos: pokeball < greatball < ultraball < masterball. Cada uma
// tem uma chance de captura por raridade (ver WP_CATCH_RATES). A
// bola é sempre consumida na tentativa (sucesso ou fuga), igual ao
// jogo oficial — isso dá peso real à escolha de qual bola usar.
//
// Ganho de bolas (sempre no servidor, com conta): uso do site (timer +
// troca de aba, até 10 Poké Balls/dia), 1 Great Ball no primeiro acesso
// do dia, conquistas, kit de evento e missões. Ver o "Como jogar".
//   (wpGrantBall saiu no pacote B de 17/10/2026: bola só muda no servidor — ver wild_servidor_pacote_b_17out2026.sql)
//
// ── Botões no badge (canto inferior esquerdo) ──────────────────
//   🎮     MINIMIZA o minigame inteiro: para de aparecer e de dar bola,
//          some qualquer Pokémon na tela e esconde o badge E o botão de
//          Batalhar. Sobra só uma abinha na borda esquerda da tela
//          (clicar nela traz tudo de volta). Estado salvo no aparelho.
//   🔊/🔇  liga/desliga o som
//
// ── Debug no console ─────────────────────────────────────────
//   wpForceSpawn()              → força um Pokémon aparecer agora (só modo teste ou administrador;
//                                 o servidor continua exigindo o intervalo entre aparições)
//   wpToggle()                  → liga/desliga o minigame (mesmo botão do badge)
//   wpStatus()                  → mostra progresso + inventário
// ================================================================

(function () {
  'use strict';
  // 23/12/2026 (celular): o jogo agora também carrega nas páginas separadas (wild_paginas.js). Se o arquivo entrar
  // duas vezes na mesma página, não monta um segundo botão nem um segundo relógio de aparição.
  if (window.__wpBooted) return;
  window.__wpBooted = true;

  const WP_TEST_MODE = false; // modo real — cadência de verdade (~3.75min de intervalo médio, ver WP_DAILY_TARGETS)
  const WP_STORAGE_CATCHES = 'wp_wild_catches_v2';
  const WP_STORAGE_BALLS = 'wp_wild_balls_v2';
  const WP_STORAGE_SOUND = 'wp_sound_on_v1';
  const WP_STORAGE_ENABLED = 'wp_enabled_v1';
  const WP_STORAGE_DAILY_BALLS = 'wp_daily_balls_v1'; // { date, count } — teto de Poké Ball ganha só por ficar com o site aberto
  const WP_STORAGE_DAILY_BONUS = 'wp_daily_bonus_v1'; // 'YYYY-MM-DD' do último dia em que já deu a Great Ball de primeiro acesso
  const WP_DAILY_BALL_CAP = 10; // 23/12/2026: 5 → 10 (R2). Máximo de Poké Ball/dia só pelo ganho passivo (uso do site) — não limita ganhos manuais/por ação real
  // 27/11/2026: tempo pra capturar. O relógio PARA enquanto a pessoa escolhe a bola (antes corria junto: o Pokémon
  // sumia com o seletor aberto e o clique na bola não fazia nada). O teto desde a aparição existe porque o servidor
  // só aceita o arremesso por 60 s (c_ttl em wild_spawn).
  const WP_LIFETIME_MS = 13000;     // quanto tempo o Pokémon fica visível se ninguém mexer
  // 23/12/2026 (celular): no celular (tela estreita ou toque) fica 20 s. O teto do servidor (60 s) segue valendo:
  // WP_MAX_VISIBLE_MS limita a soma com as pausas.
  const WP_LIFETIME_MOBILE_MS = 20000;
  function wpLifetimeMs() {
    try { if (window.matchMedia('(max-width: 900px), (hover: none) and (pointer: coarse)').matches) return WP_LIFETIME_MOBILE_MS; } catch (e) {}
    return WP_LIFETIME_MS;
  }
  const WP_SHINY_EXTRA_MS = 10000;  // 23/12/2026 (shiny): o shiny fica 10 s a mais (o teto de 50 s e o do servidor seguem)
  const WP_PICK_MS = 20000;         // tempo com o seletor de bola (ou uma janela do jogo) aberto
  const WP_MAX_VISIBLE_MS = 50000;  // teto desde a aparição, somando as pausas
  const WP_MIN_RESUME_MS = 3000;    // ao fechar o seletor, volta com pelo menos isto
  // Quem ainda não capturou nenhum vê o primeiro Pokémon logo (a cadência normal podia passar de 5 min).
  const WP_STORAGE_INTRO = 'wp_intro_v1'; // cartão de apresentação já mostrado neste aparelho
  // 28/12/2026 (lote 1): a primeira captura é garantida (o servidor decide: wild_spawn devolve first=true). O Pokémon fica
  // 45 s na tela e qualquer bola captura. O servidor aceita esse arremesso por 120 s.
  const WP_FIRST_LIFETIME_MS = 45000;
  const WP_FIRST_MAX_VISIBLE_MS = 100000;
  const WP_FIRST_AIM_SAFE_MS = 112000;
  const WP_FIRST_SLUGS = ['pikachu', 'bulbasaur', 'charmander', 'squirtle', 'eevee', 'jigglypuff', 'meowth', 'psyduck']; // mesma lista do servidor
  const WP_NEWCOMER_DELAY_MIN_MS = 30000;
  const WP_NEWCOMER_DELAY_MAX_MS = 55000;

  // ── Dados: Kanto 151 (dex, slug PokeAPI, nome, raridade) ──────
  const WP_KANTO151 = [
    {d:1,s:"bulbasaur",n:"Bulbasaur",r:"comum"},
    {d:2,s:"ivysaur",n:"Ivysaur",r:"comum"},
    {d:3,s:"venusaur",n:"Venusaur",r:"especial"},
    {d:4,s:"charmander",n:"Charmander",r:"comum"},
    {d:5,s:"charmeleon",n:"Charmeleon",r:"comum"},
    {d:6,s:"charizard",n:"Charizard",r:"especial"},
    {d:7,s:"squirtle",n:"Squirtle",r:"comum"},
    {d:8,s:"wartortle",n:"Wartortle",r:"comum"},
    {d:9,s:"blastoise",n:"Blastoise",r:"especial"},
    {d:10,s:"caterpie",n:"Caterpie",r:"comum"},
    {d:11,s:"metapod",n:"Metapod",r:"comum"},
    {d:12,s:"butterfree",n:"Butterfree",r:"rara"},
    {d:13,s:"weedle",n:"Weedle",r:"comum"},
    {d:14,s:"kakuna",n:"Kakuna",r:"comum"},
    {d:15,s:"beedrill",n:"Beedrill",r:"rara"},
    {d:16,s:"pidgey",n:"Pidgey",r:"comum"},
    {d:17,s:"pidgeotto",n:"Pidgeotto",r:"comum"},
    {d:18,s:"pidgeot",n:"Pidgeot",r:"rara"},
    {d:19,s:"rattata",n:"Rattata",r:"comum"},
    {d:20,s:"raticate",n:"Raticate",r:"rara"},
    {d:21,s:"spearow",n:"Spearow",r:"comum"},
    {d:22,s:"fearow",n:"Fearow",r:"rara"},
    {d:23,s:"ekans",n:"Ekans",r:"comum"},
    {d:24,s:"arbok",n:"Arbok",r:"rara"},
    {d:25,s:"pikachu",n:"Pikachu",r:"comum"},
    {d:26,s:"raichu",n:"Raichu",r:"rara"},
    {d:27,s:"sandshrew",n:"Sandshrew",r:"comum"},
    {d:28,s:"sandslash",n:"Sandslash",r:"rara"},
    {d:29,s:"nidoran-f",n:"Nidoran♀",r:"comum"},
    {d:30,s:"nidorina",n:"Nidorina",r:"comum"},
    {d:31,s:"nidoqueen",n:"Nidoqueen",r:"rara"},
    {d:32,s:"nidoran-m",n:"Nidoran♂",r:"comum"},
    {d:33,s:"nidorino",n:"Nidorino",r:"comum"},
    {d:34,s:"nidoking",n:"Nidoking",r:"rara"},
    {d:35,s:"clefairy",n:"Clefairy",r:"comum"},
    {d:36,s:"clefable",n:"Clefable",r:"rara"},
    {d:37,s:"vulpix",n:"Vulpix",r:"comum"},
    {d:38,s:"ninetales",n:"Ninetales",r:"rara"},
    {d:39,s:"jigglypuff",n:"Jigglypuff",r:"comum"},
    {d:40,s:"wigglytuff",n:"Wigglytuff",r:"rara"},
    {d:41,s:"zubat",n:"Zubat",r:"comum"},
    {d:42,s:"golbat",n:"Golbat",r:"rara"},
    {d:43,s:"oddish",n:"Oddish",r:"comum"},
    {d:44,s:"gloom",n:"Gloom",r:"comum"},
    {d:45,s:"vileplume",n:"Vileplume",r:"rara"},
    {d:46,s:"paras",n:"Paras",r:"comum"},
    {d:47,s:"parasect",n:"Parasect",r:"rara"},
    {d:48,s:"venonat",n:"Venonat",r:"comum"},
    {d:49,s:"venomoth",n:"Venomoth",r:"rara"},
    {d:50,s:"diglett",n:"Diglett",r:"comum"},
    {d:51,s:"dugtrio",n:"Dugtrio",r:"rara"},
    {d:52,s:"meowth",n:"Meowth",r:"comum"},
    {d:53,s:"persian",n:"Persian",r:"rara"},
    {d:54,s:"psyduck",n:"Psyduck",r:"comum"},
    {d:55,s:"golduck",n:"Golduck",r:"rara"},
    {d:56,s:"mankey",n:"Mankey",r:"comum"},
    {d:57,s:"primeape",n:"Primeape",r:"rara"},
    {d:58,s:"growlithe",n:"Growlithe",r:"comum"},
    {d:59,s:"arcanine",n:"Arcanine",r:"rara"},
    {d:60,s:"poliwag",n:"Poliwag",r:"comum"},
    {d:61,s:"poliwhirl",n:"Poliwhirl",r:"comum"},
    {d:62,s:"poliwrath",n:"Poliwrath",r:"rara"},
    {d:63,s:"abra",n:"Abra",r:"comum"},
    {d:64,s:"kadabra",n:"Kadabra",r:"comum"},
    {d:65,s:"alakazam",n:"Alakazam",r:"especial"},
    {d:66,s:"machop",n:"Machop",r:"comum"},
    {d:67,s:"machoke",n:"Machoke",r:"comum"},
    {d:68,s:"machamp",n:"Machamp",r:"especial"},
    {d:69,s:"bellsprout",n:"Bellsprout",r:"comum"},
    {d:70,s:"weepinbell",n:"Weepinbell",r:"comum"},
    {d:71,s:"victreebel",n:"Victreebel",r:"rara"},
    {d:72,s:"tentacool",n:"Tentacool",r:"comum"},
    {d:73,s:"tentacruel",n:"Tentacruel",r:"rara"},
    {d:74,s:"geodude",n:"Geodude",r:"comum"},
    {d:75,s:"graveler",n:"Graveler",r:"comum"},
    {d:76,s:"golem",n:"Golem",r:"especial"},
    {d:77,s:"ponyta",n:"Ponyta",r:"comum"},
    {d:78,s:"rapidash",n:"Rapidash",r:"rara"},
    {d:79,s:"slowpoke",n:"Slowpoke",r:"comum"},
    {d:80,s:"slowbro",n:"Slowbro",r:"rara"},
    {d:81,s:"magnemite",n:"Magnemite",r:"comum"},
    {d:82,s:"magneton",n:"Magneton",r:"rara"},
    {d:83,s:"farfetchd",n:"Farfetch'd",r:"rara"},
    {d:84,s:"doduo",n:"Doduo",r:"comum"},
    {d:85,s:"dodrio",n:"Dodrio",r:"rara"},
    {d:86,s:"seel",n:"Seel",r:"comum"},
    {d:87,s:"dewgong",n:"Dewgong",r:"rara"},
    {d:88,s:"grimer",n:"Grimer",r:"comum"},
    {d:89,s:"muk",n:"Muk",r:"rara"},
    {d:90,s:"shellder",n:"Shellder",r:"comum"},
    {d:91,s:"cloyster",n:"Cloyster",r:"rara"},
    {d:92,s:"gastly",n:"Gastly",r:"comum"},
    {d:93,s:"haunter",n:"Haunter",r:"comum"},
    {d:94,s:"gengar",n:"Gengar",r:"especial"},
    {d:95,s:"onix",n:"Onix",r:"rara"},
    {d:96,s:"drowzee",n:"Drowzee",r:"comum"},
    {d:97,s:"hypno",n:"Hypno",r:"rara"},
    {d:98,s:"krabby",n:"Krabby",r:"comum"},
    {d:99,s:"kingler",n:"Kingler",r:"rara"},
    {d:100,s:"voltorb",n:"Voltorb",r:"comum"},
    {d:101,s:"electrode",n:"Electrode",r:"rara"},
    {d:102,s:"exeggcute",n:"Exeggcute",r:"comum"},
    {d:103,s:"exeggutor",n:"Exeggutor",r:"rara"},
    {d:104,s:"cubone",n:"Cubone",r:"comum"},
    {d:105,s:"marowak",n:"Marowak",r:"rara"},
    {d:106,s:"hitmonlee",n:"Hitmonlee",r:"rara"},
    {d:107,s:"hitmonchan",n:"Hitmonchan",r:"rara"},
    {d:108,s:"lickitung",n:"Lickitung",r:"rara"},
    {d:109,s:"koffing",n:"Koffing",r:"comum"},
    {d:110,s:"weezing",n:"Weezing",r:"rara"},
    {d:111,s:"rhyhorn",n:"Rhyhorn",r:"comum"},
    {d:112,s:"rhydon",n:"Rhydon",r:"rara"},
    {d:113,s:"chansey",n:"Chansey",r:"especial"},
    {d:114,s:"tangela",n:"Tangela",r:"rara"},
    {d:115,s:"kangaskhan",n:"Kangaskhan",r:"especial"},
    {d:116,s:"horsea",n:"Horsea",r:"comum"},
    {d:117,s:"seadra",n:"Seadra",r:"rara"},
    {d:118,s:"goldeen",n:"Goldeen",r:"comum"},
    {d:119,s:"seaking",n:"Seaking",r:"rara"},
    {d:120,s:"staryu",n:"Staryu",r:"comum"},
    {d:121,s:"starmie",n:"Starmie",r:"rara"},
    {d:122,s:"mr-mime",n:"Mr. Mime",r:"rara"},
    {d:123,s:"scyther",n:"Scyther",r:"especial"},
    {d:124,s:"jynx",n:"Jynx",r:"rara"},
    {d:125,s:"electabuzz",n:"Electabuzz",r:"rara"},
    {d:126,s:"magmar",n:"Magmar",r:"rara"},
    {d:127,s:"pinsir",n:"Pinsir",r:"especial"},
    {d:128,s:"tauros",n:"Tauros",r:"especial"},
    {d:129,s:"magikarp",n:"Magikarp",r:"comum"},
    {d:130,s:"gyarados",n:"Gyarados",r:"especial"},
    {d:131,s:"lapras",n:"Lapras",r:"especial"},
    {d:132,s:"ditto",n:"Ditto",r:"especial"},
    {d:133,s:"eevee",n:"Eevee",r:"comum"},
    {d:134,s:"vaporeon",n:"Vaporeon",r:"especial"},
    {d:135,s:"jolteon",n:"Jolteon",r:"especial"},
    {d:136,s:"flareon",n:"Flareon",r:"especial"},
    {d:137,s:"porygon",n:"Porygon",r:"especial"},
    {d:138,s:"omanyte",n:"Omanyte",r:"comum"},
    {d:139,s:"omastar",n:"Omastar",r:"rara"},
    {d:140,s:"kabuto",n:"Kabuto",r:"comum"},
    {d:141,s:"kabutops",n:"Kabutops",r:"rara"},
    {d:142,s:"aerodactyl",n:"Aerodactyl",r:"especial"},
    {d:143,s:"snorlax",n:"Snorlax",r:"especial"},
    {d:144,s:"articuno",n:"Articuno",r:"ultra_rara"},
    {d:145,s:"zapdos",n:"Zapdos",r:"ultra_rara"},
    {d:146,s:"moltres",n:"Moltres",r:"ultra_rara"},
    {d:147,s:"dratini",n:"Dratini",r:"comum"},
    {d:148,s:"dragonair",n:"Dragonair",r:"comum"},
    {d:149,s:"dragonite",n:"Dragonite",r:"ultra_rara"},
    {d:150,s:"mewtwo",n:"Mewtwo",r:"ultra_rara"},
    {d:151,s:"mew",n:"Mew",r:"ultra_rara"}
  ];


  // 18/12/2026: ícones do jogo em SVG (sem emojis), na cor do texto — acompanham o tema do site.
  const WP_ICO = {
    bag: '<path d="M6 8h12l-1 12H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v9H5v-9"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
    alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    wind: '<path d="M17.7 7.7A2.5 2.5 0 1 1 19.5 12H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    gem: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M12 21 8 9l4-6 4 6z"/>',
    swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5 18 3h3v3l-3.5 3.5"/><path d="m5 14 4 4M7 17l-3 3M3 19l2 2"/>',
    soundOn: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    soundOff: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
    power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    paw: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.05Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    evolve: '<path d="M12 21V9"/><path d="m7 13 5-5 5 5"/><path d="m7 7 5-5 5 5"/>',
    sparkle: '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 3v4"/><path d="M17 5h4"/><path d="M5 17v3"/><path d="M3.5 18.5h3"/>', // 23/12/2026: shiny
    candy: '<path d="M8.5 8.5a5 5 0 1 0 7 7 5 5 0 1 0-7-7"/><path d="M8.5 8.5 7 4 4 7l4.5 1.5M15.5 15.5 17 20l3-3-4.5-1.5"/>'
  };
  function wpIco(name, size) {
    const z = size || 16;
    return `<svg class="wp-ico" viewBox="0 0 24 24" width="${z}" height="${z}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${WP_ICO[name] || WP_ICO.check}</svg>`;
  }

  // 23/12/2026: bônus em % que a raridade dá em cada stat na captura (espelha wp_rarity_stat_mult no SQL)
  const WP_RARITY_STAT_PCT = { comum: 0, rara: 5, especial: 10, ultra_rara: 20 }; // por cima dos pontos (+0/+5/+10/+18)
  const WP_RARITY_META = {
    comum:      { label: 'Comum',      color: 'var(--wp-r-comum)', glow: 'none' },
    rara:       { label: 'Rara',       color: 'var(--wp-r-rara)', glow: '0 0 14px #06d6a066' },
    especial:   { label: 'Especial',   color: 'var(--wp-r-especial)', glow: '0 0 18px #4cc9f088' },
    ultra_rara: { label: 'Ultra-rara', color: 'var(--wp-r-ultra)', glow: '0 0 24px #ffd166aa' },
  };

  // ── Pokébolas: tiers + chance de captura por raridade ─────────
  const WP_BALL_META = {
    pokeball:   { label: 'Poké Ball',   wobbles: 1, img: 'poke-ball' },
    greatball:  { label: 'Great Ball',  wobbles: 2, img: 'great-ball' },
    ultraball:  { label: 'Ultra Ball',  wobbles: 3, img: 'ultra-ball' },
    masterball: { label: 'Master Ball', wobbles: 1, img: 'master-ball' }, // sempre captura, sem drama
  };
  const WP_BALL_ORDER = ['pokeball', 'greatball', 'ultraball', 'masterball'];

  // [tier][raridade] = chance de sucesso (0-1)
  const WP_CATCH_RATES = {
    pokeball:   { comum: .90, rara: .35, especial: .10, ultra_rara: .02 },
    greatball:  { comum: .97, rara: .70, especial: .35, ultra_rara: .10 },
    ultraball:  { comum: .99, rara: .90, especial: .65, ultra_rara: .30 },
    masterball: { comum: 1,   rara: 1,   especial: 1,   ultra_rara: 1   },
  };

  // ── Anel da captura (item 15, 23/12/2026) ─────────────────────
  // Depois de escolher a bola, um anel encolhe em volta do Pokémon e o jogador toca para lançar.
  // Anel no centro = Ótimo (chance x1,25), na faixa do meio = Bom (x1,12), fora = chance normal.
  // O servidor aplica o bônus (wp_skill_chance em wild_anel_captura_item15_23dez2026.sql — se mudar aqui, mudar lá):
  // teto de 99% e nada para a Master Ball. Como o servidor não confere o tempo do toque, o bônus é pequeno de propósito.
  const WP_SKILL_META = {
    0: { label: '',       bonus: 0    },
    1: { label: 'Bom',    bonus: 0.12 }, // chance x1,12 (proporcional, escolha do Eduardo)
    2: { label: 'Ótimo!', bonus: 0.25 }, // chance x1,25
  };
  const WP_SKILL_CAP = 0.99;
  const WP_RING_CYCLE_MS = 1400;   // uma volta do anel (de grande a pequeno), em loop
  const WP_RING_MIN = 0.2;         // o anel encolhe até 20% do tamanho e recomeça
  const WP_RING_GREAT = 0.35;      // até 35% do tamanho = Ótimo (~260 ms por volta)
  const WP_RING_GOOD = 0.6;        // até 60% = Bom (~440 ms por volta); maior que isso = normal
  const WP_AIM_MS = 8000;          // tempo com o anel na tela; sem toque, o Pokémon vai embora e a bola não é gasta
  const WP_AIM_SAFE_MS = 55000;    // o anel nunca passa disto desde a aparição (o servidor aceita até 60 s)
  // com "reduzir movimento" ligado no aparelho: sem anel, lança com esta habilidade. Avaliação 23/12/2026: era 0 (sem
  // bônus nenhum, 12 a 25% a menos de chance para quem precisa do ajuste); agora Bom fixo.
  const WP_RING_REDUCED_SKILL = 1;
  function wpSkillChance(tier, rarity, skill) {
    const base = (WP_CATCH_RATES[tier] || {})[rarity] || 0;
    if (tier === 'masterball') return base;
    const bonus = (WP_SKILL_META[skill] || WP_SKILL_META[0]).bonus;
    return Math.min(Math.max(base, WP_SKILL_CAP), base * (1 + bonus));
  }
  function wpRingSkillFor(size) { return size <= WP_RING_GREAT ? 2 : size <= WP_RING_GOOD ? 1 : 0; }
  function wpReducedMotion() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

  // ── Mochila: stats individuais (01/09/2026) ─────────────────────
  // Cada captura bem-sucedida também vira 1 indivíduo em wild_backpack,
  // com 5 stats rolados no servidor (catch_wild_pokemon, ver
  // wild_backpack_setup.sql) — o client aqui só busca/exibe, nunca rola
  // nem edita stat nenhum.
  const WP_STAT_ORDER = ['hp', 'atk', 'def', 'spd', 'crit'];
  const WP_STAT_LABELS = { hp: 'HP', atk: 'Ataque', def: 'Defesa', spd: 'Agilidade', crit: 'Crítico' };
  const WP_BACKPACK_CAP_DEFAULT = 1000000; // 29/12/2026: mochila sem limite (era 20) // só o valor inicial de exibição antes da 1ª resposta da RPC/consulta

  // Média dos 5 stats (04/09/2026, pedido do Eduardo) — soma os 5 e divide
  // por 5, um número só (0-100, mesma escala de cada stat individual) pra
  // dar uma ideia rápida de "quão bom" o indivíduo é no geral, sem precisar
  // ler as 5 barras uma por uma. Aparece no toast de captura (compacto) e
  // na janela de stats da mochila (maior/destacado).
  function wpStatAvg(entry) {
    const sum = WP_STAT_ORDER.reduce((acc, k) => acc + (entry[k] || 0), 0);
    return Math.round(sum / WP_STAT_ORDER.length);
  }

  // Pokébolas: PNG de pixel art 30×30 em assets/wild/ball-*.png. 29/12/2026 (pedido da Alice): voltam as pokébolas
  // originais no lugar das esferas SVG do item 21. .wp-ball-icon usa image-rendering: pixelated (nítida em 13–28 px).
  // 17/10/2026: sprites servidos pelo próprio site (assets/wild/, gerados por scripts/build_wild_sprites.py): WebP de
  // 160 px (~7 KB) em vez do artwork de 475 px (~118 KB) do raw.githubusercontent.com — que alguns provedores bloqueiam.
  // Se o arquivo local falhar, o listener de erro abaixo cai no PokeAPI (raw -> jsDelivr -> pokemondb) como antes.
  function wpBallSpriteUrl(tier) {
    return `assets/wild/ball-${tier}.png`;
  }
  function wpBallIconHtml(tier, size) {
    size = size || 26;
    const meta = WP_BALL_META[tier];
    return `<img class="wp-ball-icon" src="${wpBallSpriteUrl(tier)}" alt="${meta.label}" style="width:${size}px;height:${size}px">`;
  }

  function wpSpriteUrl(dex, shiny) {
    return shiny ? `assets/wild/shiny/${dex}.webp` : `assets/wild/${dex}.webp`;
  }
  // 23/12/2026 (shiny): imagem do Pokémon; o shiny vem dentro de um <span class="wp-foil"> com o brilho holográfico
  // recortado no formato do desenho (máscara com a própria imagem). attrs = o resto da tag <img> (alt, class, loading).
  function wpMonImg(dex, shiny, attrs) {
    const src = wpSpriteUrl(dex, shiny);
    const img = `<img src="${src}" ${attrs || 'alt=""'}>`;
    if (!shiny) return img;
    let abs = src;
    try { abs = new URL(src, location.href).href; } catch (e) {}
    return `<span class="wp-foil" style="--wp-foil-src:url('${abs}')">${img}<span class="wp-foil-glint" aria-hidden="true"></span></span>`;
  }

  // 15/10/2026: raw.githubusercontent.com é bloqueado em alguns provedores/
  // antivírus/DNS — o Pokémon "aparecia" invisível (só a div, sem imagem) e o
  // jogador nunca via nada (report do Alex). Toda <img> do PokeAPI que falhar
  // (Pokémon, mochila, batalha) é recarregada pelo espelho
  // jsDelivr do MESMO repositório; se também falhar, o artwork do Pokémon
  // vem do CDN da PokeAPI em outro formato. Listener único em captura —
  // cobre imagens criadas depois sem mexer em cada innerHTML.
  const WP_RAW_PREFIX = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/';
  const WP_JSD_PREFIX = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/';
  document.addEventListener('error', function (ev) {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG') return;
    const src = img.currentSrc || img.src || '';
    const localShiny = src.match(/assets\/wild\/shiny\/(\d+)\.webp$/);
    if (localShiny) { img.src = WP_RAW_PREFIX + 'sprites/pokemon/other/official-artwork/shiny/' + localShiny[1] + '.png'; return; }
    const local = src.match(/assets\/wild\/(\d+)\.webp$/);
    if (local) { img.src = WP_RAW_PREFIX + 'sprites/pokemon/other/official-artwork/' + local[1] + '.png'; return; }
    if (src.startsWith(WP_RAW_PREFIX)) {
      img.src = WP_JSD_PREFIX + src.slice(WP_RAW_PREFIX.length);
    } else if (src.startsWith(WP_JSD_PREFIX) && !img.dataset.wpFb2) {
      const m = src.match(/official-artwork\/(shiny\/)?(\d+)\.png$/);
      if (m) { img.dataset.wpFb2 = '1'; img.src = `https://img.pokemondb.net/sprites/home/${m[1] ? 'shiny' : 'normal'}/${(WP_KANTO151.find(x => x.d === +m[2]) || {}).s || m[2]}.png`; }
    } else if (src.startsWith('https://img.pokemondb.net/sprites/home/') && !img.dataset.wpSil) {
      // 23/12/2026: as 3 reservas falharam: silhueta no lugar da imagem quebrada
      img.dataset.wpSil = '1'; img.classList.add('wp-sprite-fallback'); img.src = WP_SILHOUETTE_SRC;
    }
  }, true);
  const WP_SILHOUETTE_SRC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#8a8f98" fill-opacity=".55" d="M32 6c-9 0-15 7-15 15 0 4 1 7 3 10-6 3-10 9-10 16 0 6 5 11 11 11h22c6 0 11-5 11-11 0-7-4-13-10-16 2-3 3-6 3-10 0-8-6-15-15-15zM14 12l5 9-7-3zm36 0l2 6-7 3z"/><text x="32" y="47" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#fff" fill-opacity=".85">?</text></svg>');
  // 23/12/2026: aviso de projeto de fã (reduz o risco de marca; ver termos-de-uso.html)
  const WP_FAN_NOTE = 'Minigame feito por fã. Pokémon e os nomes e imagens dos personagens pertencem à Nintendo, Game Freak e The Pokémon Company. O MyDeck não tem ligação com elas.';

  // ── Persistência local (teste — sem Supabase ainda) ────────────
  function wpLoadJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch (e) { return fallback; }
  }
  function wpSaveJSON(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
  }

  // Dia local do usuário (não UTC) — é o que ele percebe como "hoje".
  function wpTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // ── Teto diário de Poké Ball por "ficar parado" (uso passivo do site) ──
  // Só conta o ganho automático (wpMaybeGrantBallFromUsage) — bolas dadas
  // na mão (console) ou por ações reais no futuro (leilão, etc.) não
  // passam por aqui e não são limitadas por isso.
  // localStorage continua sendo o cache rápido (funciona pra visitante
  // sem login também); pra quem está logado, isso é sincronizado com a
  // tabela wild_daily no Supabase (ver wpDbSaveDaily/wpSyncFromCloud
  // logo abaixo) pra não dar pra "resetar o teto" trocando de aparelho.
  function wpDailyBallsCount() {
    const s = wpLoadJSON(WP_STORAGE_DAILY_BALLS, { date: null, count: 0 });
    return s.date === wpTodayStr() ? s.count : 0;
  }
  function wpDailyBallsIncrement() {
    const today = wpTodayStr();
    wpSaveJSON(WP_STORAGE_DAILY_BALLS, { date: today, count: wpDailyBallsCount() + 1 });
  }

  // ── Bônus de primeiro acesso do dia: 1 Great Ball ───────────────
  function wpCheckDailyLoginBonus() {
    if (!wpEnabled) return; // minigame minimizado — não mostra aviso nem dá bola
    // Logado: quem decide é o servidor (1 Great Ball por dia por CONTA, vale em qualquer aparelho).
    if (wpHasClient() && wpUid()) { wpServerGrant('wild_claim_daily_bonus', 'primeiro acesso do dia'); return; }
    // Visitante: continua só no aparelho (não persiste nada de verdade)
    const today = wpTodayStr();
    if (wpLoadJSON(WP_STORAGE_DAILY_BONUS, null) === today) return;
    wpSaveJSON(WP_STORAGE_DAILY_BONUS, today);
    wpGrantLocalBall('greatball', 1, 'primeiro acesso do dia');
  }

  let wpCatches = wpLoadJSON(WP_STORAGE_CATCHES, {}); // { [slug]: { count, firstCaughtAt } }
  // saldo inicial de bolas pra já dar pra testar sem precisar chamar wpGrantBall na mão
  let wpBalls = wpLoadJSON(WP_STORAGE_BALLS, { pokeball: 5, greatball: 2, ultraball: 1, masterball: 0 });
  let wpSoundOn = wpLoadJSON(WP_STORAGE_SOUND, false);
  let wpEnabled = wpLoadJSON(WP_STORAGE_ENABLED, true);

  // Mochila — sem cache em localStorage (só existe pra quem está logado;
  // sempre vem fresca do Supabase, é a fonte da verdade). wpBackpackCap
  // é só o que a última resposta da RPC informou (ou o default acima
  // antes da 1ª captura/consulta).
  let wpCandies = 0; // 23/12/2026 (item 13): saldo de doces (servidor manda)
  // 24/12/2026: espécies com shiny liberado (wild_shiny_species, leitura pública). Começa com o Charizard.
  let wpShinyReleased = wpLoadJSON('wp_shiny_released_v1', ['charizard']);
  async function wpFetchShinyReleased() {
    if (!wpHasClient()) return;
    try {
      const { data, error } = await sbClient.from('wild_shiny_species').select('slug,released_at');
      if (error || !Array.isArray(data)) return;
      const now = Date.now();
      wpShinyReleased = data.filter(r => Date.parse(r.released_at) <= now).map(r => r.slug);
      wpSaveJSON('wp_shiny_released_v1', wpShinyReleased);
    } catch (e) {}
  }
  let wpBackpack = []; // [{ id, pokemon_slug, dex, rarity, hp, atk, def, spd, crit, exceptional, nickname, caught_at }]
  let wpBackpackCap = WP_BACKPACK_CAP_DEFAULT;
  let wpBackpackLoaded = false;

  // ── Batalhas (01/09/2026): Principal + Equipe de 3, sorteadas contra
  // outro jogador qualquer que também já tenha os dois definidos. Igual
  // à mochila, sem cache local — sempre busca fresco do Supabase.
  let wpLoadout = { principal_id: null, team_ids: [] };
  let wpLoadoutLoaded = false;
  // 23/12/2026 (item 17): rank de batalha — mesmas faixas do wp_battle_rank_info (SQL)
  const WP_BATTLE_RANKS = [{ n: 'Iniciante', min: 0 }, { n: 'Treinador', min: 250 }, { n: 'Veterano', min: 1000 }, { n: 'Ás', min: 2500 }, { n: 'Mestre', min: 6000 }];
  let wpBattleRank = null; // { battle_xp, wins, losses } — null enquanto não carregou (ou a tabela ainda não existe)
  let wpBattleBusy = false;

  // ── Sync com Supabase (conta do usuário) ────────────────────────
  // Mesmo padrão de segurança do xp_system.js: sbClient/currentUser são
  // const/let no topo de app.js, então window.sbClient NÃO funciona —
  // tem que checar o identificador direto (ver feedback_coding).
  function wpHasClient() { return typeof sbClient !== 'undefined' && !!sbClient; }
  function wpUid() { return (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null; }

  // localStorage continua sendo o cache local pra UI responder na hora
  // (offline-first). Se logado, cada mudança também é espelhada no
  // Supabase em background (fire-and-forget, não trava a UI). Sem RPC
  // por enquanto — ver comentário no topo do wild_pokemon_setup.sql.
  function wpSaveCatches() {
    wpSaveJSON(WP_STORAGE_CATCHES, wpCatches);
  }
  function wpSaveBalls() {
    wpSaveJSON(WP_STORAGE_BALLS, wpBalls);
  }

  // Usada só pela reconciliação local↔nuvem em wpSyncFromCloud() (linha
  // ~397) pra não perder progresso de quem já jogava antes da migração
  // pra RPC — não é mais chamada na hora de capturar (isso agora é
  // catch_wild_pokemon(), ver wpThrowBall/wpResolveCatch acima e
  // xp_events_migration_23ago2026.sql). Escrever aqui NÃO concede XP —
  // a concessão de XP só acontece dentro da RPC, então nem editar
  // wild_catches manualmente pelo console dá pra farmar XP.
  // 17/10/2026 (pacote B): o navegador NÃO grava mais em wild_balls / wild_catches / wild_daily (o banco recusa
  // INSERT/UPDATE direto). Tudo que muda saldo ou captura passa por função no servidor: catch_wild_pokemon,
  // wild_init_balls, wild_claim_daily_bonus e wild_grant_passive_ball. Aqui só lemos e mostramos.
  // Ganho de bola decidido pelo servidor (bônus diário / ganho passivo). Se a função ainda não existir no banco
  // (cliente novo antes da migração) ou o servidor recusar, simplesmente não ganha nada — sem erro na tela.
  async function wpServerGrant(rpcName, reason) {
    if (!wpHasClient() || !wpUid()) return false;
    try {
      const { data, error } = await sbClient.rpc(rpcName);
      if (error) { console.warn('[wp] ' + rpcName + ':', error.message); return false; }
      if (data && data.balls) { wpBalls = data.balls; wpSaveBalls(); wpUpdateBadge(); }
      if (data && data.granted && data.tier) {
        wpToastRaw(wpBallIconHtml(data.tier, 22), `+1 ${WP_BALL_META[data.tier].label}${reason ? ' — ' + reason : ''}`, true);
        return true;
      }
    } catch (e) { console.warn('[wp] ' + rpcName + ' — falha de conexão:', e); }
    return false;
  }

  // (wpDbSaveBalls removida no pacote B — saldo de bolas só muda no servidor)

  // Teto de Poké Ball/dia + bônus de login, por CONTA (não mais só por
  // dispositivo) — evita logar em dois aparelhos e ganhar o bônus/teto
  // em dobro. Lê o que já está no localStorage (fonte imediata) e sobe
  // pra tabela wild_daily.
  // (wpDbSaveDaily removida no pacote B — teto diário e bônus de login agora vivem em wild_daily, no servidor)

  // ── Medição (28/12/2026, lote 1) ─────────────────────────────────
  // Só soma +1 no total do dia (wild_metrics): nenhum dado da pessoa vai junto. Falhou ou o banco ainda não tem: ignora.
  let wpMetricOff = false;
  function wpMetric(name) {
    if (wpMetricOff || !wpHasClient()) return;
    try {
      sbClient.rpc('wild_metric', { p_metric: name }).then(r => { if (r && r.error) wpMetricOff = true; }, () => {});
    } catch (e) { /* medição nunca atrapalha */ }
  }

  // ── Dia a dia (28/12/2026, lote 2): Agenda, Fichário de Kanto e Quem é ficam em wild_kanto.js ──
  // Carregado depois da página. Se o banco ainda não tiver o lote 2, as abas novas não aparecem e o resto segue igual.
  let wpDailyOn = !!wpLoadJSON('wp_agenda_v1', null); // a Agenda existe no servidor (última resposta conhecida)
  let wpKantoWait = [];
  function wpLoadKanto() {
    if (window.wpKanto) return Promise.resolve(true);
    return new Promise(ok => {
      wpKantoWait.push(ok);
      if (wpKantoWait.length > 1) return;
      const e = document.createElement('script');
      e.src = 'wild_kanto.js';
      e.onerror = () => { e.remove(); wpKantoWait.splice(0).forEach(f => f(false)); };
      document.body.appendChild(e);
    });
  }
  async function wpKantoBoot() {
    if (!(await wpLoadKanto())) return;
    wpDailyOn = await window.wpKanto.available();
    // novidade do dia: um desafio novo, uma vez por dia, só para quem já joga
    if (wpDailyOn && wpUid() && !wpIsNewcomer() && wpLoadJSON('wp_day_seen_v1', null) !== window.wpKanto.brDay()) wpSetNews('dia');
  }
  // Área do site, para o habitat (o servidor confere: área desconhecida não muda nada)
  function wpArea() {
    const p = location.pathname;
    return /fichario/.test(p) ? 'fichario' : /sleeves/.test(p) ? 'sleeves' : /moedas/.test(p) ? 'moedas' : /decks/.test(p) ? 'decks' : 'inicio';
  }
  let wpAreaOk = true; // o wild_spawn deste banco aceita p_area
  async function wpRpcSpawn() {
    if (wpAreaOk) {
      const res = await sbClient.rpc('wild_spawn', { p_area: wpArea() });
      if (!res.error || res.error.code !== 'PGRST202') return res;
      wpAreaOk = false; // banco sem o lote 2
    }
    return sbClient.rpc('wild_spawn');
  }
  window.wpCore = {
    species: WP_KANTO151, catches: () => wpCatches, lures: () => Object.keys(wpLures).filter(wpLureOf), // 29/12/2026: espécies atraídas com doce
    shiny: () => wpShinyReleased, spriteUrl: wpSpriteUrl, ico: wpIco, esc: s => esc(s),
    uid: wpUid, hasClient: wpHasClient, rpc: async (n, a) => await sbClient.rpc(n, a), area: wpArea,
    toast: (i, m, ok) => wpToastRaw(i, m, ok), cardsLink: (m, txt) => wpCardsLinkHtml(m, txt), rewardText: g => wpMissionRewardText(g),
    setBalls: b => { wpBalls = b; wpSaveBalls(); wpUpdateBadge(); }, touch: () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } },
    ready: () => wpKantoWait.splice(0).forEach(f => f(true)),
  };

  // ── Novidade no botão dos jogos (28/12/2026, lote 1) ─────────────
  // A bolinha só acende com algo novo (missão paga, Pokémon esperando vaga) e apaga ao abrir o jogo. Fica no aparelho
  // para continuar acesa ao trocar de página.
  const WP_STORAGE_NEWS = 'wp_news_v1';
  let wpNews = wpLoadJSON(WP_STORAGE_NEWS, null);
  function wpSetNews(key) {
    if (document.querySelector('.wp-modal-backdrop .wp-tabs')) return; // já está com o jogo aberto
    wpNews = key || null;
    wpSaveJSON(WP_STORAGE_NEWS, wpNews);
    wpSyncLauncher();
  }
  function wpTotalCaptures() { return Object.values(wpCatches).reduce((n, c) => n + (c.count || 1), 0); }
  function wpSyncLauncher() {
    if (!wpLauncherEl) return;
    const dot = wpLauncherEl.querySelector('.wp-dot'), name = wpLauncherEl.querySelector('.wp-launcher-name');
    if (dot) dot.hidden = !(wpNews && wpEnabled);
    if (name) name.hidden = !(wpEnabled && wpTotalCaptures() < 3);
    wpLauncherEl.setAttribute('aria-label', 'Abrir o jogo Pokémon Escondidos' + (wpNews && wpEnabled ? ' (há novidade)' : ''));
  }

  // ── Capturas do visitante (E2, 27/11/2026) ──────────────────────
  // Quem jogou sem login e depois cria a conta leva até 10 Pokémon comuns. Quem decide é o servidor
  // (wild_import_guest: conta nova, sem capturas, uma única vez). A lista é separada ANTES de a nuvem sobrescrever o
  // aparelho, só quando ele nunca sincronizou conta nenhuma, e fica guardada até o servidor responder.
  const WP_STORAGE_SYNCED_FOR = 'wp_balls_synced_for'; // última conta sincronizada neste aparelho
  const WP_STORAGE_GUEST = 'wp_guest_import_v1';       // { uid, slugs, total } esperando resposta do servidor
  const WP_STORAGE_GUEST_TIP = 'wp_guest_tip_v1';      // convite pra criar conta já mostrado
  function wpDeviceNeverSynced() { return wpLoadJSON(WP_STORAGE_SYNCED_FOR, null) === null; }
  function wpKeepGuestCatches(uid) {
    if (!wpDeviceNeverSynced() || wpLoadJSON(WP_STORAGE_GUEST, null)) return;
    const slugs = Object.keys(wpCatches)
      .filter(s => (WP_KANTO151.find(m => m.s === s) || {}).r === 'comum')
      .sort((a, b) => (wpCatches[a].firstCaughtAt || 0) - (wpCatches[b].firstCaughtAt || 0));
    if (slugs.length) wpSaveJSON(WP_STORAGE_GUEST, { uid, slugs, total: Object.keys(wpCatches).length });
  }
  async function wpImportGuest() {
    const pending = wpLoadJSON(WP_STORAGE_GUEST, null);
    if (!pending || pending.uid !== wpUid()) return;
    try {
      const { data, error } = await sbClient.rpc('wild_import_guest', { p_slugs: pending.slugs });
      if (error || !data) { console.warn('[wp] não importei as capturas do visitante (tento de novo depois):', error && error.message); return; }
      localStorage.removeItem(WP_STORAGE_GUEST); // respondeu (aceitou ou recusou): não pergunta mais
      if (data.ok && data.imported > 0) {
        const fora = pending.total > data.imported ? ' Só vão os comuns, até 10.' : '';
        wpToastRaw('bag', `${data.imported} Pokémon que você pegou sem conta ${data.imported === 1 ? 'foi' : 'foram'} pra sua conta.${fora}`, true);
      }
    } catch (e) { console.warn('[wp] importação do visitante — falha de conexão:', e); }
  }

  // Puxa a coleção/inventário da nuvem quando o usuário está logado.
  // IMPORTANTE: não sobrescreve o localStorage às cegas — quem já
  // jogava antes dessa migração tem captura só local, então isso faz
  // um MERGE (maior contagem, menor first_caught_at) e sobe de volta
  // pro Supabase o que estava só local, em vez de simplesmente
  // substituir pelo que a nuvem tinha (que, na primeira sincronia, é
  // vazio, e apagaria o progresso local se sobrescrevesse). Sem
  // login, continua 100% localStorage (modo visitante).
  async function wpSyncFromCloud() {
    wpFetchShinyReleased();
    if (!wpHasClient() || !wpUid()) return; // visitante — só localStorage mesmo
    try {
      wpKeepGuestCatches(wpUid());
      await wpImportGuest(); // antes de ler a nuvem, pra o que for importado já vir na leitura
      const [catchesRes, ballsRes] = await Promise.all([
        sbClient.from('wild_catches').select('pokemon_slug,count,first_caught_at,shiny_count').eq('user_id', wpUid()),
        sbClient.from('wild_balls').select('pokeball,greatball,ultraball,masterball').eq('user_id', wpUid()).maybeSingle(),
      ]);

      // 17/10/2026 (pacote B): o que está no banco manda — nada de "maior valor entre aparelho e nuvem" (isso deixava
      // editar o localStorage e subir o resultado) e nada de enviar capturas do aparelho.
      if (!catchesRes.error && catchesRes.data) {
        const cloudCatches = {};
        catchesRes.data.forEach(row => {
          cloudCatches[row.pokemon_slug] = { count: row.count, firstCaughtAt: new Date(row.first_caught_at).getTime(), shiny: row.shiny_count || 0 };
        });
        wpCatches = cloudCatches;
        wpSaveJSON(WP_STORAGE_CATCHES, wpCatches);
      }

      if (!ballsRes.error) {
        const prevBalls = { ...wpBalls };
        const wasSynced = wpLoadJSON(WP_STORAGE_SYNCED_FOR, null) === wpUid();
        if (ballsRes.data) {
          wpBalls = {
            pokeball: ballsRes.data.pokeball || 0, greatball: ballsRes.data.greatball || 0,
            ultraball: ballsRes.data.ultraball || 0, masterball: ballsRes.data.masterball || 0,
          };
        } else {
          // primeira vez dessa conta: o servidor cria o saldo inicial (5/2/1/0)
          const { data, error } = await sbClient.rpc('wild_init_balls');
          if (!error && data) wpBalls = data;
        }
        wpSaveBalls();
        // 17/10/2026 (pacote C): conquistas concedem bolas no servidor — se o saldo subiu desde a última vez que este
        // aparelho viu a conta, avisa. (Só compara quando este aparelho já tinha sincronizado essa conta antes.)
        if (wasSynced) {
          const gains = WP_BALL_ORDER.map(t => [t, (wpBalls[t] || 0) - (prevBalls[t] || 0)]).filter(x => x[1] > 0);
          if (gains.length) wpToastRaw('gift', `Bolas novas na sua conta: ${gains.map(([t, n]) => `+${n} ${WP_BALL_META[t].label}`).join(', ')}`, true);
        }
        wpSaveJSON(WP_STORAGE_SYNCED_FOR, wpUid());
      }

      wpUpdateBadge();
    } catch (e) {
      console.warn('[wp] falha ao sincronizar com Supabase:', e);
    }
  }

  // ── Mochila: busca/libera/renomeia (sempre via Supabase — sem
  // fallback local, porque sem login não faz sentido ter mochila) ────
  async function wpFetchBackpack() {
    if (!wpHasClient() || !wpUid()) { wpBackpack = []; wpBackpackLoaded = true; return; }
    const { data, error } = await sbClient
      .from('wild_backpack')
      .select('id,pokemon_slug,dex,rarity,hp,atk,def,spd,crit,t_hp,t_atk,t_def,t_spd,t_crit,exceptional,shiny,nickname,caught_at,xp')
      .eq('user_id', wpUid())
      .order('caught_at', { ascending: false });
    if (error) { console.warn('[wp] falha ao buscar mochila:', error.message); return; }
    wpBackpack = data || [];
    wpBackpackLoaded = true;
    wpUpdateBadge();
    wpFetchCandies();
    wpFetchLures();
    if (!wpPendingChecked) wpFetchPending(true); // 23/12/2026: reabre a escolha se um Pokémon ainda espera vaga
  }

  // 29/12/2026: atração por espécie (doce dado a um Pokémon), lida da tabela wild_lures (cada um só vê as suas)
  let wpLures = {};
  function wpLureOf(slug) { const l = wpLures[slug]; return (l && new Date(l.expires_at).getTime() > Date.now()) ? l : null; }
  function wpSpeciesName(slug) { const m = WP_KANTO151.find(x => x.s === slug); return m ? m.n : slug; }
  async function wpFetchLures() {
    if (!wpHasClient() || !wpUid()) { wpLures = {}; return; }
    try {
      const { data, error } = await sbClient.from('wild_lures').select('slug,candies,expires_at').eq('user_id', wpUid()).gt('expires_at', new Date().toISOString());
      if (!error && Array.isArray(data)) { wpLures = {}; data.forEach(l => { wpLures[l.slug] = l; }); }
    } catch (e) { /* sem a tabela ainda: só não mostra a atração */ }
  }
  // 23/12/2026 (item 13): doces
  async function wpFetchCandies() {
    if (!wpHasClient() || !wpUid()) { wpCandies = 0; return 0; }
    const { data, error } = await sbClient.rpc('wild_candy_balance');
    if (!error && typeof data === 'number') wpCandies = data;
    return wpCandies;
  }
  function wpTrainedTotal(e) { return (e.t_hp || 0) + (e.t_atk || 0) + (e.t_def || 0) + (e.t_spd || 0) + (e.t_crit || 0); }
  function wpCandyGainedToast(n) {
    if (n > 0) setTimeout(() => wpToastRaw('candy', `Você ganhou 1 doce! Agora tem ${wpCandies}. Use na mochila para dar XP, treinar ou atrair um Pokémon.`, true), 2600);
  }

  async function wpReleaseBackpack(id) {
    if (!wpHasClient() || !wpUid()) return false;
    // 23/12/2026 (item 13): a v2 também diz se saiu doce
    const { data, error } = await sbClient.rpc('release_wild_pokemon_v2', { p_backpack_id: id });
    if (error) { console.warn('[wp] falha ao liberar:', error.message); return false; }
    if (!data || !data.ok) return false;
    wpBackpack = wpBackpack.filter(b => b.id !== id);
    wpForgetFromLoadout(id); // 23/12/2026: o servidor também tira do Principal e da Equipe
    if (typeof data.candies === 'number') wpCandies = data.candies;
    wpUpdateBadge();
    wpMissionsAfterAction();
    return data;
  }
  function wpForgetFromLoadout(id) {
    if (!id || typeof wpLoadout === 'undefined' || !wpLoadout) return;
    if (wpLoadout.principal_id === id) wpLoadout.principal_id = null;
    wpLoadout.team_ids = (wpLoadout.team_ids || []).filter(x => x !== id);
    if (typeof wpUpdateArenaButton === 'function') wpUpdateArenaButton();
  }

  // ── Mochila cheia: vaga pendente (avaliação 9.1 item 1, 23/12/2026) ───────────────────────────────
  // Com 20/20, o Pokémon capturado espera 10 min numa vaga no servidor (wild_backpack_pending) com os atributos já
  // sorteados lá. Aqui o jogador só escolhe: liberar alguém para ele entrar, abrir mão dele ou decidir depois.
  // Quem decide e grava é wild_backpack_pending_resolve; o navegador manda só a ação e o id de quem sai.
  let wpPending = null;           // { pokemon_slug, dex, rarity, hp..crit, exceptional, expires_at, seconds_left }
  let wpPendingChecked = false;   // já perguntou ao servidor nesta sessão
  function wpPendingAlive() {
    if (!wpPending) return false;
    if (wpPending._until && Date.now() > wpPending._until) { wpPending = null; return false; }
    return true;
  }
  function wpSetPending(p) {
    wpPending = p || null;
    if (wpPending) wpPending._until = Date.now() + Math.max(0, (wpPending.seconds_left || 0)) * 1000;
  }
  function wpPendingName(p) {
    const mon = WP_KANTO151.find(m => m.s === p.pokemon_slug);
    return mon ? mon.n : p.pokemon_slug;
  }
  async function wpFetchPending(openIfAny) {
    if (!wpHasClient() || !wpUid()) return null;
    wpPendingChecked = true;
    try {
      const { data, error } = await sbClient.rpc('wild_backpack_pending_get');
      if (error) { if (error.code !== 'PGRST202') console.warn('[wp] vaga pendente:', error.message); return null; }
      if (typeof data.candies === 'number') wpCandies = data.candies;
      if (data.expired) wpToastRaw('bag', `O tempo para escolher quem saía da mochila acabou: o Pokémon que esperava voltou pra natureza.${data.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, false);
      wpSetPending(data.pending);
      if (wpPending && !openIfAny) wpSetNews('vaga');
      if (wpPending && openIfAny) wpOpenPendingChooser();
      return wpPending;
    } catch (e) { console.warn('[wp] vaga pendente — falha de conexão:', e); return null; }
  }
  // "Abrir mão" automático quando o novo fica abaixo da média mínima pessoal (a mesma regra de quem cabe na mochila)
  async function wpPendingAutoDiscard(name, avg) {
    const r = await wpResolvePending('discard');
    if (r && r.ok) wpToastRaw('sliders', `${esc(name)} (média ${avg}) ficou abaixo do seu mínimo de ${wpMinAvg()} — voltou pra natureza. Conta na Pokédex e deu XP.${r.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, true);
  }
  async function wpResolvePending(action, releaseId) {
    try {
      const args = { p_action: action };
      if (releaseId) args.p_release_id = releaseId;
      const { data, error } = await sbClient.rpc('wild_backpack_pending_resolve', args);
      if (error) { wpToastRaw('alert', esc(error.message), false); return null; }
      if (typeof data.candies === 'number') wpCandies = data.candies;
      if (!data.ok) {
        wpPending = null;
        if (data.reason === 'expired') wpToastRaw('bag', `${esc(data.message)}${data.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, false);
        else wpToastRaw('alert', esc(data.message || 'Não há Pokémon esperando vaga.'), false);
        wpUpdateBadge();
        return data;
      }
      wpPending = null;
      if (data.released_id) wpBackpack = wpBackpack.filter(b => b.id !== data.released_id);
      if (data.loadout) { wpLoadout.principal_id = data.loadout.principal_id; wpLoadout.team_ids = data.loadout.team_ids || []; wpUpdateArenaButton(); }
      if (data.entry) { wpBackpack.unshift(data.entry); wpBackpackLoaded = true; }
      if (typeof data.backpack_cap === 'number') wpBackpackCap = data.backpack_cap;
      wpUpdateBadge();
      wpMissionsAfterAction();
      return data;
    } catch (e) {
      console.warn('[wp] vaga pendente — falha de conexão:', e);
      wpToastRaw('alert', 'Sem conexão agora. O Pokémon continua esperando a vaga por alguns minutos.', false);
      return null;
    }
  }
  function wpMiniStats(e) {
    return WP_STAT_ORDER.map(k => `${WP_STAT_LABELS[k].slice(0, 3)} ${e[k]}`).join(' · ');
  }
  let wpPendingOpening = false;
  async function wpOpenPendingChooser() {
    if (!wpPendingAlive() || wpPendingOpening || document.querySelector('.wp-pend-modal')) return;
    wpPendingOpening = true;
    try {
      if (!wpBackpackLoaded) { wpPendingChecked = true; await wpFetchBackpack(); }
      if (!wpLoadoutLoaded) await wpFetchLoadout();
    } finally { wpPendingOpening = false; }
    if (!wpPendingAlive() || document.querySelector('.wp-pend-modal')) return;
    const p = wpPending;
    const name = wpPendingName(p);
    const meta = WP_RARITY_META[p.rarity] || { label: p.rarity, color: 'inherit' };
    const backdrop = document.createElement('div');
    backdrop.className = 'wp-modal-backdrop';
    const close = () => { clearInterval(timer); wpCloseModal(backdrop); };
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    const list = [...wpBackpack].sort((a, b) => wpStatAvg(a) - wpStatAvg(b));
    const hasRoom = wpBackpack.length < wpBackpackCap;
    backdrop.innerHTML = `<div class="wp-modal wp-pend-modal">
      <button class="wp-close" aria-label="Decidir depois">${wpIco('x', 18)}</button>
      <h3>Mochila cheia</h3>
      <div class="wp-sub">${hasRoom ? 'Agora há uma vaga: guarde o novo ou escolha quem sai.' : `Escolha quem sai para ${esc(name)} entrar, ou abra mão dele.`} <span class="wp-pend-left" aria-live="off"></span></div>
      <div class="wp-pend-new ${p.exceptional ? 'wp-bp-exceptional' : ''}">
        ${wpMonImg(p.dex, p.shiny, 'alt="" decoding="async"')}
        <div>
          <div class="wp-pend-name">${p.exceptional ? wpIco('gem', 14) + ' ' : ''}${esc(name)} <span style="color:${meta.color}">${meta.label}</span></div>
          <div class="wp-pend-stats">${wpMiniStats(p)} · média <b>${wpStatAvg(p)}</b>${p.exceptional ? ' · Espécime Perfeito' : ''}</div>
        </div>
      </div>
      ${hasRoom ? '' : `<div class="wp-pend-label">Quem sai? (mais fracos primeiro)</div>
      <div class="wp-pend-list" role="radiogroup" aria-label="Quem sai da mochila">${list.map(e => {
        const m = WP_RARITY_META[e.rarity] || { label: e.rarity, color: 'inherit' };
        const inTeam = wpLoadout.principal_id === e.id || (wpLoadout.team_ids || []).includes(e.id);
        const tr = wpTrainedTotal(e);
        return `<button type="button" class="wp-pend-item ${e.exceptional ? 'wp-bp-exceptional' : ''}" role="radio" aria-checked="false" data-id="${e.id}">
          ${wpMonImg(e.dex, e.shiny, 'alt="" loading="lazy" decoding="async"')}
          <span class="wp-pend-iname">${e.exceptional ? wpIco('gem', 11) + ' ' : ''}${esc(wpBackpackDisplayName(e))}</span>
          <span class="wp-pend-imeta"><span style="color:${m.color}">${m.label}</span> · média ${wpStatAvg(e)}${tr ? ` · treino +${tr}` : ''}${inTeam ? ` · ${wpIco('shield', 10)} no time` : ''}</span>
        </button>`;
      }).join('')}</div>`}
      <div class="wp-bp-actions wp-pend-actions">
        ${hasRoom ? `<button type="button" class="wp-bp-btn" data-act="keep">Guardar ${esc(name)}</button>` : `<button type="button" class="wp-bp-btn" data-act="swap" disabled>Escolha quem sai</button>`}
        <button type="button" class="wp-bp-btn wp-bp-btn-danger" data-act="discard">Abrir mão de ${esc(name)}</button>
        <button type="button" class="wp-bp-btn wp-bp-btn-back" data-act="later">Depois</button>
      </div>
      <div class="wp-sub wp-pend-note">Quem sai volta pra natureza (o treino dele se perde) e pode render 1 doce, como ao liberar. Se abrir mão do novo, a chance de doce é a da raridade dele. ${esc(name)} já está na sua Pokédex.</div>
    </div>`;
    document.body.appendChild(backdrop);
    wpMakeDialog(backdrop, close);
    wpSyncClock();

    const leftEl = backdrop.querySelector('.wp-pend-left');
    const tick = () => {
      const ms = (p._until || 0) - Date.now();
      if (ms <= 0) { leftEl.textContent = 'O tempo acabou.'; clearInterval(timer); return; }
      const s = Math.ceil(ms / 1000);
      leftEl.textContent = `Tempo para escolher: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`;
    };
    const timer = setInterval(tick, 1000); tick();

    let chosen = null, busy = false;
    const swapBtn = backdrop.querySelector('[data-act="swap"]');
    backdrop.querySelectorAll('.wp-pend-item').forEach(btn => btn.addEventListener('click', () => {
      backdrop.querySelectorAll('.wp-pend-item').forEach(b => { b.classList.toggle('wp-pend-on', b === btn); b.setAttribute('aria-checked', b === btn ? 'true' : 'false'); });
      chosen = wpEntryById(btn.dataset.id);
      if (swapBtn && chosen) {
        swapBtn.disabled = false;
        const tr = wpTrainedTotal(chosen);
        const inTeam = wpLoadout.principal_id === chosen.id || (wpLoadout.team_ids || []).includes(chosen.id);
        swapBtn.textContent = `Liberar ${wpBackpackDisplayName(chosen)} e guardar ${name}${inTeam ? ' (sai do time)' : ''}${tr ? ` · treino +${tr} se perde` : ''}`;
      }
    }));
    const finish = (r, action) => {
      busy = false;
      if (!r) { backdrop.querySelectorAll('.wp-pend-actions button').forEach(b => { b.disabled = false; }); if (swapBtn && !chosen) swapBtn.disabled = true; return; }
      close();
      if (r.ok && action === 'swap') wpToastRaw('bag', `${esc(wpBackpackDisplayName(chosen))} voltou pra natureza e ${esc(name)} entrou na mochila.${r.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, true);
      else if (r.ok && action === 'keep') wpToastRaw('bag', `${esc(name)} entrou na mochila.`, true);
      else if (r.ok) wpToastRaw('wind', `${esc(name)} voltou pra natureza (continua na sua Pokédex).${r.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, true);
      if (r.ok && r.entry && r.entry.exceptional) setTimeout(() => wpToastRaw('gem', `Espécime PERFEITO na mochila: ${esc(name)}!`, true), 1400);
      const panel = document.querySelector('.wp-panel-mochila');
      if (panel && panel.offsetParent !== null) wpRenderMochilaGrid(panel);
    };
    backdrop.querySelector('[data-act="later"]').addEventListener('click', close);
    backdrop.querySelector('.wp-close').addEventListener('click', close);
    backdrop.querySelectorAll('[data-act="swap"],[data-act="keep"],[data-act="discard"]').forEach(btn => btn.addEventListener('click', async () => {
      const action = btn.dataset.act;
      if (busy || (action === 'swap' && !chosen)) return;
      if (action === 'discard' && !btn.classList.contains('wp-bp-confirm')) {
        btn.classList.add('wp-bp-confirm'); btn.textContent = `Confirmar? ${name} vai embora`; return;
      }
      busy = true;
      backdrop.querySelectorAll('.wp-pend-actions button').forEach(b => { b.disabled = true; });
      finish(await wpResolvePending(action, action === 'swap' ? chosen.id : null), action);
    }));
  }

  async function wpRenameBackpack(id, nickname) {
    if (!wpHasClient() || !wpUid()) return false;
    const { data, error } = await sbClient.rpc('rename_wild_pokemon', { p_backpack_id: id, p_nickname: nickname });
    if (error) { console.warn('[wp] falha ao renomear:', error.message); return false; }
    const rec = wpBackpack.find(b => b.id === id);
    if (rec) rec.nickname = (nickname || '').trim() || null;
    return !!data;
  }

  // ── Missões diárias e semanais (item 14, 23/12/2026) ────────────
  // O servidor conta o progresso sozinho (gatilhos nas capturas, batalhas, liberações e treinos — ver
  // sql/wild_missoes_item14_23dez2026.sql). Aqui só lemos (wild_missions) e resgatamos (wild_mission_claim).
  let wpMissions = null;          // última resposta de wild_missions()
  let wpMissionsTimer = null;
  async function wpFetchMissions() {
    if (!wpHasClient() || !wpUid()) { wpMissions = null; return null; }
    try {
      const { data, error } = await sbClient.rpc('wild_missions');
      if (error) { console.warn('[wp] missões:', error.message); return null; }
      wpMissions = data || null;
      wpMissionsNotice(wpMissions);
    } catch (e) { console.warn('[wp] missões — falha de conexão:', e); return null; }
    return wpMissions;
  }
  // 28/12/2026 (lote 1): o servidor paga a missão na hora em que ela é concluída (auto_pay). Aqui só se avisa, uma vez, o
  // que foi pago desde a última vez que este aparelho olhou, mesmo que a pessoa tenha trocado de página antes do aviso.
  const WP_STORAGE_MS_SEEN = 'wp_ms_seen_v1'; // { uid, keys }
  function wpMissionsNotice(m, silent) {
    if (!m) return;
    if (typeof m.candies === 'number' && !wpThrowing) wpCandies = m.candies;
    if (m.balls && !wpThrowing) { wpBalls = m.balls; wpSaveBalls(); wpUpdateBadge(); }
    const paid = wpMissionList(m).filter(x => x.claimed).map(x => ({ key: `${x.period}:${x.period === 'day' ? m.day : m.week_start}:${x.code}`, title: x.title, reward: x.reward }));
    if (m.bonus && m.bonus.claimed) paid.push({ key: `day:${m.day}:__bonus`, title: 'Bônus das missões do dia', reward: m.bonus.reward });
    const seen = wpLoadJSON(WP_STORAGE_MS_SEEN, null);
    wpSaveJSON(WP_STORAGE_MS_SEEN, { uid: wpUid(), keys: paid.map(p => p.key) });
    if (silent || !m.auto_pay || !seen || seen.uid !== wpUid()) return; // primeira leitura neste aparelho: só guarda
    const fresh = paid.filter(p => !(seen.keys || []).includes(p.key));
    if (!fresh.length) return;
    const sum = {};
    fresh.forEach(p => WP_BALL_ORDER.concat('candies').forEach(t => { sum[t] = (sum[t] || 0) + ((p.reward && p.reward[t]) || 0); }));
    const what = fresh.length === 1 ? `Missão concluída: ${esc(fresh[0].title)}.` : `${fresh.length} missões concluídas.`;
    wpToastRaw('target', `${what} Você ganhou ${wpMissionRewardText(sum)}.`, true);
    wpSetNews('missao');
  }
  // Prêmio de missão que veio junto com a captura: tem aviso próprio, então não entra no aviso de "Bolas novas"
  function wpMissionBalls(list, tier) { return (list || []).reduce((n, x) => n + ((x.reward && x.reward[tier]) || 0), 0); }
  function wpMissionList(m) { return m ? [...(m.daily || []), ...(m.weekly || [])] : []; }
  // Depois de capturar, batalhar, liberar ou treinar: relê as missões e avisa as que acabaram de ser concluídas.
  function wpMissionsAfterAction() {
    if (!wpHasClient() || !wpUid()) return;
    clearTimeout(wpMissionsTimer);
    wpMissionsTimer = setTimeout(async () => {
      const before = new Set(wpMissionList(wpMissions).filter(x => x.completed).map(x => x.code));
      const hadBefore = !!wpMissions;
      const now = await wpFetchMissions();
      if (!now) return;
      if (hadBefore) {
        wpMissionList(now).filter(x => x.completed && !x.claimed && !before.has(x.code)).forEach((x, i) =>
          setTimeout(() => wpToastRaw('target', `Missão concluída: ${esc(x.title)}. Receba o prêmio na aba Missões.`, true), 3600 + i * 3600));
      }
      document.querySelectorAll('.wp-modal-backdrop .wp-panel-missoes').forEach(p => { if (p.style.display !== 'none') wpRenderMissions(p, true); });
    }, 1500);
  }
  function wpMissionRewardText(r) {
    const parts = WP_BALL_ORDER.filter(t => r && r[t] > 0).map(t => `+${r[t]} ${WP_BALL_META[t].label}${r[t] > 1 ? 's' : ''}`);
    if (r && r.candies > 0) parts.push(`+${r.candies} ${r.candies === 1 ? 'doce' : 'doces'}`); // 29/12/2026: missão também dá doce
    return parts.length > 2 ? parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1] : parts.join(' e ');
  }
  function wpMissionResetText(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (!(ms > 0)) return 'renova agora';
    const h = Math.floor(ms / 3600000), min = Math.floor((ms % 3600000) / 60000);
    if (h >= 36) return `renova em ${Math.round(ms / 86400000)} dias`;
    if (h >= 1) return `renova em ${h} h ${String(min).padStart(2, '0')} min`;
    return `renova em ${Math.max(1, min)} min`;
  }
  function wpMissionRowHtml(x) {
    const pct = Math.round(100 * Math.min(x.progress, x.target) / x.target);
    // botão de receber só sobra para missão concluída antes de o servidor passar a pagar sozinho
    const btn = x.claimed ? `<span class="wp-ms-paid">${wpIco('check', 14)} Recebido</span>`
      : x.completed ? `<button type="button" class="wp-bp-btn wp-ms-btn wp-ms-ready" data-code="${esc(x.code)}">Receber</button>`
      : x.kind === 'view_cards' ? '<button type="button" class="wp-bp-btn wp-ms-btn" data-go-dex>Escolher</button>' : '';
    return `<div class="wp-ms-row ${x.claimed ? 'wp-ms-claimed' : ''}">
      <div class="wp-ms-main">
        <div class="wp-ms-title">${esc(x.title)}</div>
        <div class="wp-ms-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${x.target}" aria-valuenow="${Math.min(x.progress, x.target)}"><span style="width:${pct}%"></span></div>
        <div class="wp-ms-meta">${Math.min(x.progress, x.target)}/${x.target} · ${wpMissionRewardText(x.reward)}</div>
      </div>
      ${btn}
    </div>`;
  }
  async function wpRenderMissions(container, quiet) {
    if (!wpHasClient() || !wpUid()) {
      container.innerHTML = `<div class="wp-bp-empty">As missões precisam de uma conta: faça login para ganhar bolas com missões diárias e semanais.</div>`;
      return;
    }
    if (!quiet || !wpMissions) {
      if (!wpMissions) container.innerHTML = `<div class="wp-bp-empty">Carregando…</div>`;
      await wpFetchMissions();
    }
    const m = wpMissions;
    if (!m) { container.innerHTML = `<div class="wp-bp-empty">Não deu pra carregar as missões agora. Tente de novo daqui a pouco.</div>`; return; }
    const b = m.bonus || {};
    const bonusBtn = b.claimed ? `<span class="wp-ms-paid">${wpIco('check', 14)} Recebido</span>`
      : b.need && b.done >= b.need ? '<button type="button" class="wp-bp-btn wp-ms-btn wp-ms-ready" data-code="__bonus">Receber</button>' : '';
    container.innerHTML = `
      <div class="wp-ms-head"><h4>${wpIco('target', 16)} Diárias</h4><span class="wp-ms-reset">${wpMissionResetText(m.day_ends_at)}</span></div>
      ${(m.daily || []).map(wpMissionRowHtml).join('')}
      <div class="wp-ms-row wp-ms-bonus ${b.claimed ? 'wp-ms-claimed' : ''}">
        <div class="wp-ms-main">
          <div class="wp-ms-title">${wpIco('gift', 14)} Bônus: conclua as ${b.need || 3} diárias</div>
          <div class="wp-ms-meta">${b.done || 0}/${b.need || 3} · ${wpMissionRewardText(b.reward)}</div>
        </div>
        ${bonusBtn}
      </div>
      <div class="wp-ms-head"><h4>${wpIco('star', 16)} Semanais</h4><span class="wp-ms-reset">${wpMissionResetText(m.week_ends_at)}</span></div>
      ${(m.weekly || []).map(wpMissionRowHtml).join('')}
      <div class="wp-sub" style="margin-top:10px">${m.auto_pay ? 'O progresso conta sozinho e o prêmio cai na sua conta na hora em que a missão termina.' : 'O progresso conta sozinho. Receba o prêmio antes de a missão renovar.'} As diárias renovam à meia-noite de Brasília; as semanais, na segunda-feira.</div>`;
    container.querySelectorAll('[data-go-dex]').forEach(btn => btn.addEventListener('click', () => {
      const t = container.closest('.wp-modal').querySelector('.wp-tab[data-tab="dex"]'); if (t) t.click();
      if (!wpIsNewcomer()) wpToastRaw('paw', 'Toque em um Pokémon que você capturou e depois em "Ver cartas".', true);
    }));
    container.querySelectorAll('.wp-ms-btn[data-code]').forEach(btn => btn.addEventListener('click', () => wpClaimMission(btn.dataset.code, btn, container)));
  }
  async function wpClaimMission(code, btn, container) {
    if (!wpHasClient() || !wpUid() || btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Recebendo…';
    try {
      const { data, error } = await sbClient.rpc('wild_mission_claim', { p_code: code });
      if (error || !data || !data.ok) {
        wpToastRaw('alert', (error && error.message) ? esc(error.message) : 'Não deu para receber agora. Tente de novo.', false);
        await wpFetchMissions();
      } else {
        if (data.balls) { wpBalls = data.balls; wpSaveBalls(); wpUpdateBadge(); }
        if (typeof data.candies === 'number') wpCandies = data.candies;
        if (data.missions) { wpMissions = data.missions; wpMissionsNotice(wpMissions, true); }
        wpToastRaw('gift', `Prêmio da missão: ${wpMissionRewardText(data.reward)}`, true);
        document.querySelectorAll('.wp-modal-backdrop .wp-stat-balls b').forEach(el => { el.textContent = WP_BALL_ORDER.reduce((n, t) => n + (wpBalls[t] || 0), 0); });
      }
    } catch (e) {
      wpToastRaw('alert', 'Não deu para receber agora. Tente de novo.', false);
    }
    wpRenderMissions(container, true);
  }

  function wpBackpackDisplayName(entry) {
    if (entry.nickname) return entry.nickname;
    const mon = WP_KANTO151.find(m => m.s === entry.pokemon_slug);
    return mon ? mon.n : entry.pokemon_slug;
  }

  // ── Média mínima pessoal pra ficar na mochila (17/10/2026, pedido do Eduardo) ─────────────
  // Preferência SÓ da própria pessoa (não é regra da Arena): com o mínimo ligado (ex.: 60), Pokémon cuja média de
  // stats fica ABAIXO dele voltam pra natureza na hora da captura (a captura continua valendo na Pokédex e dando
  // XP; a bola é gasta) — só entram na mochila os de média igual ou acima. Os que já estavam na mochila abaixo do
  // mínimo aparecem apagados, com um botão pra liberar todos de uma vez, e não podem ir pro Principal/Equipe.
  // Fica na conta (user_metadata.wp_min_avg, sincroniza entre aparelhos) com cópia no localStorage; null =
  // desligado. Não depende do servidor: o banco grava a captura normalmente e o release_wild_pokemon a apaga.
  const WP_STORAGE_MIN_AVG = 'wp_min_avg_v1';
  const WP_MIN_AVG_DEFAULT = 60;
  function wpMinAvg() {
    const meta = (typeof currentUser !== 'undefined' && currentUser && currentUser.user_metadata) ? currentUser.user_metadata.wp_min_avg : undefined;
    const raw = meta !== undefined ? meta : wpLoadJSON(WP_STORAGE_MIN_AVG, null);
    const n = Number(raw);
    return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : null;
  }
  function wpSetMinAvg(n) {
    wpSaveJSON(WP_STORAGE_MIN_AVG, n);
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.user_metadata) currentUser.user_metadata.wp_min_avg = n;
    if (wpHasClient() && wpUid() && sbClient.auth && sbClient.auth.updateUser) {
      sbClient.auth.updateUser({ data: { wp_min_avg: n } }).then(({ error }) => {
        if (error) console.warn('[wp] não salvei o limite do time na conta (fica só neste aparelho):', error.message);
      });
    }
  }
  function wpBelowMin(entry) {
    const min = wpMinAvg();
    if (entry && entry.shiny) return false; // 24/12/2026: shiny nunca é solto pela média mínima
    return min !== null && wpStatAvg(entry) < min;
  }
  function wpEntryById(id) { return wpBackpack.find(b => b.id === id) || null; }
  function wpTeamBelowMin() {
    const ids = [wpLoadout.principal_id, ...(wpLoadout.team_ids || [])].filter(Boolean);
    return ids.map(wpEntryById).filter(e => e && wpBelowMin(e));
  }

  // ── Loadout: Principal + Equipe ─────────────────────────────────
  async function wpFetchLoadout() {
    if (!wpHasClient() || !wpUid()) { wpLoadout = { principal_id: null, team_ids: [] }; wpLoadoutLoaded = true; return; }
    const { data, error } = await sbClient
      .from('wild_loadout')
      .select('principal_id,team_ids,wins,losses')
      .eq('user_id', wpUid())
      .maybeSingle();
    if (error) { console.warn('[wp] falha ao buscar loadout:', error.message); return; }
    wpLoadout = data || { principal_id: null, team_ids: [] };
    wpLoadoutLoaded = true;
    wpUpdateArenaButton();
    wpFetchBattleRank(); // item 17: rank de batalha (sem esperar)
  }

  function wpLoadoutReady() {
    return !!wpLoadout.principal_id && (wpLoadout.team_ids || []).length === 3;
  }

  async function wpSetLoadout(principalId, teamIds) {
    if (!wpHasClient() || !wpUid()) return false;
    const { data, error } = await sbClient.rpc('set_wild_loadout', { p_principal_id: principalId, p_team_ids: teamIds });
    if (error) { wpToastRaw('alert', esc(error.message), false); return false; }
    wpLoadout.principal_id = data.principal_id;
    wpLoadout.team_ids = data.team_ids || [];
    wpUpdateArenaButton();
    return true;
  }

  function wpBlockedByMin(entryId) {
    const e = wpEntryById(entryId);
    if (e && wpBelowMin(e)) {
      wpToastRaw('sliders', `${esc(wpBackpackDisplayName(e))} tem média ${wpStatAvg(e)} — abaixo do seu mínimo de ${wpMinAvg()}, não entra no time.`, false);
      return true;
    }
    return false;
  }

  async function wpTogglePrincipal(entryId) {
    if (wpLoadout.principal_id !== entryId && wpBlockedByMin(entryId)) return false;
    const next = wpLoadout.principal_id === entryId ? null : entryId;
    const ok = await wpSetLoadout(next, wpLoadout.team_ids);
    if (ok) wpToastRaw('star', next ? 'Definido como Principal.' : 'Não é mais o Principal.', true);
    return ok;
  }

  async function wpToggleTeamMember(entryId) {
    const cur = wpLoadout.team_ids || [];
    if (cur.includes(entryId)) {
      return wpSetLoadout(wpLoadout.principal_id, cur.filter(id => id !== entryId));
    }
    if (cur.length >= 3) {
      wpToastRaw('shield', 'Sua equipe já tem 3 — tire alguém antes de adicionar outro.', false);
      return false;
    }
    if (wpBlockedByMin(entryId)) return false;
    const ok = await wpSetLoadout(wpLoadout.principal_id, [...cur, entryId]);
    if (ok) wpToastRaw('shield', 'Adicionado à Equipe.', true);
    return ok;
  }

  // ── Som (Web Audio API — sem depender de arquivo externo) ─────
  let wpAudioCtx = null;
  function wpAudio() {
    if (!wpSoundOn) return null;
    if (!wpAudioCtx) {
      try { wpAudioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { return null; }
    }
    return wpAudioCtx;
  }
  function wpBeep(freq, startOffset, dur, type, gainPeak) {
    const ctx = wpAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const t0 = ctx.currentTime + startOffset;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(gainPeak ?? 0.12, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  function wpSoundSpawn() { wpBeep(880, 0, 0.15, 'triangle', 0.08); }
  function wpSoundWobble() { wpBeep(220, 0, 0.12, 'square', 0.07); }
  function wpSoundCatch() { wpBeep(523, 0, 0.12); wpBeep(659, 0.12, 0.12); wpBeep(784, 0.24, 0.28); }
  function wpSoundFlee() { wpBeep(300, 0, 0.1, 'sawtooth', 0.08); wpBeep(180, 0.1, 0.25, 'sawtooth', 0.08); }
  function wpSoundBall() { wpBeep(660, 0, 0.08, 'triangle', 0.06); wpBeep(990, 0.08, 0.14, 'triangle', 0.06); }
  function wpSoundHit(crit) { wpBeep(crit ? 200 : 140, 0, crit ? 0.18 : 0.1, 'square', crit ? 0.12 : 0.08); }
  function wpSoundVictory() { wpBeep(523, 0, 0.12); wpBeep(659, 0.12, 0.12); wpBeep(784, 0.24, 0.12); wpBeep(1047, 0.36, 0.3); }
  function wpSoundDefeat() { wpBeep(400, 0, 0.2, 'sawtooth', 0.08); wpBeep(280, 0.2, 0.2, 'sawtooth', 0.08); wpBeep(180, 0.4, 0.4, 'sawtooth', 0.08); }

  // ── CSS ──────────────────────────────────────────────────────
  const wpStyle = document.createElement('style');
  wpStyle.textContent = `
    /* 18/12/2026: cores do jogo seguem as do site (tema claro e escuro). */
    :root {
      --wp-bg: var(--surface, #f1ecdf); --wp-s1: var(--surface2, #ebe5d6); --wp-s2: var(--surface3, #e3dccb);
      --wp-tx: var(--text, #24211c); --wp-tx2: var(--text2, #4a453c); --wp-mu: var(--muted, #655f53);
      --wp-bd: var(--border, #dcd3c1); --wp-bd2: var(--border2, #c9bea8);
      --wp-acc: var(--accent, #e63946); --wp-gold: var(--gold, #c8960a); --wp-ok: var(--teal, #06a37f); --wp-blue: var(--blue, #0e7898);
      --wp-r-comum: var(--muted, #655f53); --wp-r-rara: var(--teal, #06a37f); --wp-r-especial: var(--blue, #0e7898); --wp-r-ultra: var(--gold, #c8960a);
      --wp-shadow: 0 1px 2px rgba(40,34,24,.06), 0 8px 24px rgba(40,34,24,.14);
      --wp-backdrop: rgba(36,33,28,.45);
    }
    [data-theme="dark"] { --wp-shadow: 0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.45); --wp-backdrop: rgba(0,0,0,.7); }

    .wp-spawn {
      position: fixed;
      z-index: 9998;
      width: 84px; height: 84px;
      cursor: pointer;
      filter: drop-shadow(0 4px 14px rgba(0,0,0,.55));
      transition: transform .35s cubic-bezier(.34,1.56,.64,1);
      touch-action: manipulation;
    }
    .wp-spawn img { position: relative; z-index: 2; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
    .wp-aura { position: absolute; inset: -20px; border-radius: 50%; pointer-events: none; z-index: 0; filter: blur(7px); }
    .wp-aura-rara { background: radial-gradient(circle, color-mix(in srgb, var(--wp-ok) 47%, transparent) 0%, transparent 68%); animation: wpAuraPulse 2.4s ease-in-out infinite; }
    .wp-aura-especial { background: radial-gradient(circle, color-mix(in srgb, var(--wp-blue) 60%, transparent) 0%, transparent 68%); animation: wpAuraPulse 1.9s ease-in-out infinite; }
    .wp-aura-ultra_rara { background: radial-gradient(circle, color-mix(in srgb, var(--wp-gold) 80%, transparent) 0%, transparent 68%); animation: wpAuraPulse 1.1s ease-in-out infinite; }
    @keyframes wpAuraPulse {
      0%, 100% { transform: scale(.82); opacity: .45; }
      50%      { transform: scale(1.18); opacity: .9; }
    }
    .wp-ring { position: absolute; inset: -11px; border-radius: 50%; pointer-events: none; z-index: 1; border: 2px solid transparent; }
    .wp-ring-especial { border-top-color: var(--wp-blue); border-right-color: color-mix(in srgb, var(--wp-blue) 33%, transparent); animation: wpRingSpin 3s linear infinite; }
    .wp-ring-ultra_rara { border-top-color: var(--wp-gold); border-right-color: color-mix(in srgb, var(--wp-gold) 53%, transparent); border-bottom-color: color-mix(in srgb, var(--wp-gold) 20%, transparent); animation: wpRingSpin 1.5s linear infinite; }
    @keyframes wpRingSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .wp-sparkles { position: absolute; inset: -14px; pointer-events: none; z-index: 1; }
    .wp-sparkles span {
      position: absolute; width: 4px; height: 4px; border-radius: 50%;
      background: #fff8d6; box-shadow: 0 0 7px 2px color-mix(in srgb, var(--wp-gold) 80%, transparent);
      animation: wpTwinkle 1.3s ease-in-out infinite;
    }
    @keyframes wpTwinkle {
      0%, 100% { opacity: 0; transform: scale(.3); }
      50%      { opacity: 1; transform: scale(1); }
    }
    /* 23/12/2026 (shiny): brilho de foil holográfico recortado no desenho (máscara = a própria imagem) */
    .wp-foil { position: relative; display: inline-block; line-height: 0; vertical-align: middle; flex: none; isolation: isolate; }
    .wp-foil > img { display: block; }
    .wp-foil::after, .wp-foil > .wp-foil-glint {
      content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 3;
      -webkit-mask: var(--wp-foil-src) center / contain no-repeat; mask: var(--wp-foil-src) center / contain no-repeat;
    }
    .wp-foil::after {
      background: linear-gradient(125deg, #ff3cac 0%, #ffd23c 18%, #3cffa0 34%, #3cc8ff 50%, #b43cff 66%, #ff3cac 82%, #ffd23c 100%);
      background-size: 300% 300%; mix-blend-mode: color-dodge; opacity: .42;
      animation: wpFoilShift 5s linear infinite;
    }
    .wp-foil > .wp-foil-glint {
      background: linear-gradient(105deg, transparent 38%, rgba(255,255,255,.95) 48%, rgba(255,255,255,.2) 54%, transparent 62%);
      background-size: 260% 100%; background-repeat: no-repeat; mix-blend-mode: overlay;
      animation: wpFoilGlint 2.6s ease-in-out infinite;
    }
    @keyframes wpFoilShift { 0% { background-position: 0% 50%; } 100% { background-position: 300% 50%; } }
    @keyframes wpFoilGlint { 0%, 15% { background-position: 140% 0; } 75%, 100% { background-position: -40% 0; } }
    .wp-spawn .wp-foil { position: relative; z-index: 2; display: block; width: 100%; height: 100%; }
    .wp-spawn .wp-foil > img { width: 100%; height: 100%; }
    .wp-tb-spot .wp-foil { display: block; width: 72px; margin: 0 auto; }
    .wp-tb-spot .wp-foil > img { margin: 0; }
    .wp-aura-shiny { background: conic-gradient(from 0deg, #ff3cac55, #ffd23c55, #3cffa055, #3cc8ff55, #b43cff55, #ff3cac55); animation: wpAuraPulse 1.6s ease-in-out infinite, wpRingSpin 6s linear infinite; }
    .wp-ring-shiny { border-top-color: #e8f4ff; border-right-color: #ff9be0; border-bottom-color: #9be8ff; animation: wpRingSpin 1.2s linear infinite; }
    .wp-sparkles-shiny span { background: #fff; box-shadow: 0 0 8px 3px rgba(190, 230, 255, .9); width: 5px; height: 5px; }
    .wp-spawn-shiny { filter: drop-shadow(0 0 10px rgba(200, 235, 255, .85)) drop-shadow(0 4px 14px rgba(0,0,0,.5)); }
    .wp-shiny-tag { position: absolute; top: 2px; left: 4px; z-index: 4; display: inline-flex; align-items: center; gap: 1px; font-size: 10px; font-weight: 700; color: #c08bff; }
    .wp-dex-no { position: absolute; top: 3px; left: 5px; font-size: 10px; font-weight: 700; color: #b483ff; }
    .wp-shiny-tag-bp { left: auto; right: 4px; }
    .wp-bp-exceptional .wp-shiny-tag-bp { right: 20px; }
    .wp-modal .wp-cell { position: relative; }
    .wp-dex-shiny { position: relative; border-color: color-mix(in srgb, #b43cff 45%, transparent) !important; }
    .wp-shiny-banner { background: linear-gradient(100deg, color-mix(in srgb, #ff3cac 14%, transparent), color-mix(in srgb, #3cc8ff 14%, transparent)); }
    @media (prefers-reduced-motion: reduce) { .wp-foil::after, .wp-foil > .wp-foil-glint, .wp-aura-shiny, .wp-ring-shiny { animation: none; } }
    .wp-spawn.wp-bl { left: -78px; bottom: 18px; } /* 17/10/2026: acima do contador (14px) e do botão Batalhar (64px) */
    /* 15/10/2026: --wpx por canto. As animações peek/shy/fled usam
       translateX(var(--wpx,86px)) e sobrescrevem o transform do .wp-in — sem
       isso, o canto direito andava +86px PARA FORA da tela e o Pokémon
       nunca aparecia (1 em cada 3 spawns invisível pra todo mundo). */
    .wp-spawn.wp-br { right: -78px; bottom: 84px; --wpx: -86px; } /* 17/12/2026: acima do botão dos jogos (canto inferior direito) */
    .wp-spawn.wp-tl { left: -78px; top: 90px; }
    /* 07/10/2026: mesmo problema que já tinha sido corrigido na .wp-badge e
       na .wp-arena-btn (29/08) — o Pokémon nascia atrás/colado na .mnav
       (barra inferior fixa do menu mobile, ~54px + safe-area) e ficava
       praticamente impossível de ver/clicar no celular. Essa correção nunca
       tinha chegado nos cantos de spawn (ver feedback_coding/report de
       "pokémon não aparece"). Mesmo delta (+52px) aplicado ao badge.
       wp-tl fica no topo, não precisa de ajuste. */
    @media (max-width: 900px) {
      .wp-spawn.wp-br { bottom: calc(136px + env(safe-area-inset-bottom, 0px)); }
      .wp-spawn.wp-bl { bottom: calc(70px + env(safe-area-inset-bottom, 0px)); } /* 17/12/2026: canto esquerdo livre (os jogos foram para o botão da direita) */
    }
    .wp-spawn.wp-in.wp-bl { transform: translateX(86px); }
    .wp-spawn.wp-in.wp-br { transform: translateX(-86px); }
    .wp-spawn.wp-in.wp-tl { transform: translateX(86px); }
    .wp-spawn.wp-peek { animation: wpPeek 1.6s ease-in-out infinite; }
    @keyframes wpPeek {
      0%, 100% { transform: translateX(var(--wpx,86px)) translateY(0) rotate(0deg); }
      50%      { transform: translateX(var(--wpx,86px)) translateY(-10px) rotate(-5deg); }
    }
    .wp-spawn.wp-shy { animation: wpShy .5s ease-out forwards; }
    @keyframes wpShy {
      0%   { transform: translateX(var(--wpx,86px)); }
      100% { transform: translateX(calc(var(--wpx,86px) * .35)); }
    }
    .wp-spawn.wp-caught { animation: wpCaught .5s ease-out forwards; }
    @keyframes wpCaught {
      0%   { transform: scale(1); opacity: 1; }
      60%  { transform: scale(1.3); opacity: .8; }
      100% { transform: scale(0); opacity: 0; }
    }
    .wp-spawn.wp-fled { animation: wpFled .55s ease-in forwards; }
    @keyframes wpFled {
      0%   { transform: translateX(var(--wpx,86px)) scale(1); opacity: 1; }
      100% { transform: translateX(calc(var(--wpx,86px) * 3)) scale(.4); opacity: 0; }
    }
    .wp-glow { position: absolute; inset: -6px; border-radius: 50%; pointer-events: none; }
    .wp-ballpicker {
      position: fixed; z-index: 9999;
      background: var(--wp-s1);
      border: 1px solid var(--wp-bd); border-radius: 14px;
      padding: 10px; display: flex; gap: 8px;
      box-shadow: var(--wp-shadow);
    }
    .wp-ballpicker-note { flex-wrap: wrap; max-width: min(92vw, 360px); }
    .wp-ball-note { flex: 1 1 100%; display: flex; gap: 6px; align-items: center; font-size: 12px; line-height: 1.3; color: var(--wp-gold); padding: 2px 2px 4px; }
    .wp-pend-new { display: flex; gap: 12px; align-items: center; text-align: left; padding: 10px 12px; border: 1px solid var(--wp-bd); border-radius: 12px; margin-bottom: 12px; }
    .wp-pend-new img { width: 72px; height: 72px; object-fit: contain; }
    .wp-pend-name { font-weight: 700; font-size: 15px; }
    .wp-pend-stats { font-size: 12px; color: var(--wp-mu); margin-top: 2px; }
    .wp-pend-label { font-size: 12px; font-weight: 700; text-align: left; margin-bottom: 6px; }
    .wp-pend-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px; max-height: 42vh; overflow-y: auto; }
    .wp-pend-item { display: grid; grid-template-columns: 36px 1fr; grid-template-rows: auto auto; column-gap: 6px; align-items: center; text-align: left; min-height: 44px; padding: 6px 8px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--wp-tx) 10%, transparent); background: var(--wp-s1); color: var(--wp-tx); font: inherit; cursor: pointer; }
    .wp-pend-item img { grid-row: 1 / 3; width: 36px; height: 36px; object-fit: contain; }
    .wp-pend-iname { font-size: 12.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wp-pend-imeta { font-size: 10.5px; color: var(--wp-mu); }
    .wp-pend-item.wp-pend-on { border-color: var(--wp-acc); box-shadow: 0 0 0 2px color-mix(in srgb, var(--wp-acc) 35%, transparent); }
    .wp-pend-actions { flex-wrap: wrap; }
    .wp-pend-actions .wp-bp-btn { min-height: 44px; flex: 1 1 160px; }
    .wp-pend-actions .wp-bp-btn[disabled] { opacity: .55; cursor: default; }
    .wp-pend-actions .wp-bp-btn-back { flex: 0 0 auto; }
    .wp-pend-note { font-size: 11.5px; margin-top: 10px; }
    .wp-pend-banner { align-items: center; flex-wrap: wrap; }
    .wp-pend-banner .wp-bp-btn { flex: 0 0 auto; padding: 6px 12px; }
    .wp-ball-btn {
      display: flex; flex-direction: column; align-items: center; gap: 2px;
      background: var(--wp-bg); border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); border-radius: 10px;
      padding: 8px 10px; cursor: pointer; color: var(--wp-tx);
      font-family: 'DM Sans', sans-serif; font-size: 11px;
      transition: border-color .15s, transform .15s;
    }
    .wp-ball-btn:hover:not(.wp-ball-disabled) { border-color: color-mix(in srgb, var(--wp-gold) 67%, transparent); transform: translateY(-2px); }
    .wp-ball-btn .wp-ball-qty { font-family: 'DM Sans', system-ui, sans-serif; color: var(--wp-mu); }
    .wp-fan-note { margin: 14px 0 0; font-size: 11px; line-height: 1.4; color: var(--wp-mu); }
    .wp-battle-type { margin: 2px 0 0; font-size: 11px; }
    /* 23/12/2026: batalha por turnos */
    .wp-tb-modal { max-width: 520px; }
    .wp-tb-modal .wp-bp-btn:disabled { opacity: .4; cursor: not-allowed; }
    .wp-tb-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
    .wp-tb-card { display: flex; gap: 8px; align-items: center; flex: 1 1 140px; min-width: 140px; padding: 8px; border: 1px solid var(--wp-bd); border-radius: 10px; background: var(--wp-s1); }
    .wp-tb-card.sel { border-color: var(--wp-gold); box-shadow: 0 0 0 1px var(--wp-gold); }
    .wp-tb-card img { width: 44px; height: 44px; object-fit: contain; flex: none; }
    .wp-tb-card-txt { display: flex; flex-direction: column; gap: 1px; font-size: 12px; min-width: 0; }
    .wp-tb-card-txt small { color: var(--wp-mu); font-size: 11px; }
    .wp-tb-pickable { position: relative; flex: 1 1 140px; cursor: pointer; display: flex; }
    .wp-tb-pos { position: absolute; top: -6px; left: -6px; z-index: 1; background: var(--wp-gold); color: #fff; border-radius: 10px; padding: 0 6px; font-size: 12px; font-weight: 700; }
    .wp-tb-type { display: inline-block; margin: 2px 4px 0 0; padding: 0 6px; border-radius: 8px; font-size: 11px; background: var(--wp-s2); color: var(--wp-tx); }
    .wp-tb-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    /* 23/12/2026 (item 16): cenário simples só com CSS — céu, chão e uma plataforma clara sob cada Pokémon.
       As cores vêm do tema (--wp-*), então funciona no claro e no escuro. O horizonte fica a 64px do topo,
       na altura dos pés dos Pokémon; nome, vida e energia ficam sobre o "chão". */
    .wp-tb-arena {
      display: flex; gap: 10px; margin: 8px 0; padding: 12px 8px 10px; border-radius: 14px;
      border: 1px solid var(--wp-bd); overflow: hidden;
      background: linear-gradient(180deg,
        color-mix(in srgb, var(--wp-blue) 22%, var(--wp-bg)) 0,
        color-mix(in srgb, var(--wp-blue) 8%, var(--wp-bg)) 64px,
        color-mix(in srgb, var(--wp-ok) 20%, var(--wp-bg)) 64px,
        color-mix(in srgb, var(--wp-ok) 9%, var(--wp-bg)) 100%);
    }
    .wp-tb-fighter { flex: 1; text-align: center; min-width: 0; }
    .wp-tb-spot { position: relative; display: block; width: 100%; height: 80px; }
    .wp-tb-spot::before {
      content: ''; position: absolute; left: 50%; bottom: 0; width: 104px; max-width: 92%; height: 22px; transform: translateX(-50%);
      border-radius: 50%; background: color-mix(in srgb, var(--wp-bg) 68%, #fff 32%);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--wp-tx) 10%, transparent), 0 3px 6px color-mix(in srgb, var(--wp-tx) 12%, transparent);
    }
    .wp-tb-spot img { position: relative; display: block; margin: 0 auto; width: 72px; height: 72px; object-fit: contain; }
    /* A arte oficial olha para a esquerda. Você fica à esquerda, espelhado, olhando para o rival à direita.
       O espelho fica só na <img>: qualquer animação futura deve ir no .wp-tb-spot, para não apagar o scaleX. */
    .wp-tb-spot img.wp-tb-mine { transform: scaleX(-1); }
    .wp-tb-fighter .wp-n { font-size: 13px; line-height: 1.25; margin-top: 4px; overflow-wrap: anywhere; }
    .wp-tb-hp { font-size: 12px; color: var(--wp-mu); margin-top: 2px; }
    .wp-tb-energy { display: flex; justify-content: center; gap: 3px; margin-top: 4px; }
    .wp-tb-energy i { width: 10px; height: 10px; border-radius: 50%; border: 1px solid var(--wp-gold); }
    .wp-tb-energy i.on { background: var(--wp-gold); }
    .wp-tb-bench { display: flex; gap: 4px; justify-content: center; }
    .wp-tb-bench[data-side="f"] { justify-content: flex-end; padding-right: 8px; }  /* reservas do rival em cima, do lado dele */
    .wp-tb-bench[data-side="p"] { justify-content: flex-start; padding-left: 8px; }  /* as suas embaixo, do seu lado */
    .wp-tb-bench img { width: 26px; height: 26px; object-fit: contain; opacity: .8; }
    .wp-tb-bench img.out { opacity: .25; filter: grayscale(1); }
    .wp-tb-bench img.cur { opacity: 1; outline: 2px solid var(--wp-gold); border-radius: 50%; }
    .wp-tb-log { min-height: 40px; font-size: 13px; line-height: 1.4; margin: 6px 0; padding: 8px; border-radius: 8px; background: var(--wp-s1); }
    .wp-tb-moves { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .wp-tb-moves .wp-bp-btn { display: flex; flex-direction: column; align-items: flex-start; min-height: 44px; text-align: left; }
    .wp-tb-moves .wp-bp-btn small { font-size: 12px; color: var(--wp-mu); font-weight: 400; }
    .wp-tb-switch { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .wp-tb-switch .wp-bp-btn { min-height: 44px; min-width: 44px; }
    /* 23/12/2026 (item 16): todo botão da batalha com área de toque de 44 px e texto de 12 px ou mais */
    .wp-tb-modal .wp-tb-actions .wp-bp-btn, .wp-tb-end .wp-bp-btn { min-height: 44px; min-width: 44px; font-size: 13px; }
    .wp-tb-end { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    .wp-tb-end .wp-bp-btn { flex: 1 1 140px; }
    @media (max-width: 900px) {
      .wp-tb-modal .wp-close { width: 44px; height: 44px; top: 10px; right: 10px; }
      .wp-tb-modal .wp-bp-btn { min-height: 44px; font-size: 13px; }
      .wp-tb-modal .wp-tb-pickable { min-height: 44px; }
      .wp-tb-type, .wp-tb-card-txt small, .wp-battle-type { font-size: 12px; }
      .wp-tb-hp, .wp-battle-format, .wp-battle-record { font-size: 12.5px; }
    }
    /* 23/12/2026 (item 17): rank de batalha (separado do nível de colecionador) */
    .wp-stat-rank b { font-size: 18px; }
    .wp-rank-box { margin: 10px auto 0; max-width: 340px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--wp-bd); background: var(--wp-s1); font-size: 13px; color: var(--wp-tx2); }
    .wp-rank-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .wp-rank-head b { color: var(--wp-tx); font-size: 15px; }
    .wp-rank-gain { color: var(--wp-ok); font-weight: 700; }
    .wp-rank-up { margin: 0 0 6px; color: var(--wp-gold); font-weight: 700; font-size: 15px; }
    .wp-rank-track { height: 8px; border-radius: 4px; background: var(--wp-s2); overflow: hidden; margin: 6px 0 4px; }
    .wp-rank-fill { height: 100%; background: var(--wp-gold); }
    .wp-rank-note { font-size: 12px; color: var(--wp-mu); line-height: 1.35; }
    .wp-battle-type.wp-type-up { color: var(--wp-ok); font-weight: 700; }
    .wp-battle-type.wp-type-down { color: var(--wp-acc); }
    /* 23/12/2026 (R3): nome e chance de captura no seletor */
    .wp-ball-btn { min-width: 64px; }
    .wp-ball-btn .wp-ball-name { font-size: 10px; line-height: 1.1; white-space: nowrap; color: var(--wp-tx); }
    .wp-ball-btn .wp-ball-pct { font-size: 14px; font-weight: 700; line-height: 1.1; color: var(--wp-gold); }
    @media (max-width: 420px) { .wp-ballpicker { gap: 5px; padding: 8px; } .wp-ball-btn { min-width: 56px; padding: 6px 6px; } .wp-ball-btn .wp-ball-name { font-size: 9px; } }
    .wp-ball-disabled { opacity: .3; cursor: not-allowed; }
    .wp-ball-icon { object-fit: contain; image-rendering: pixelated; filter: drop-shadow(0 1px 3px rgba(0,0,0,.5)); }
    .wp-badge .wp-ball-icon { vertical-align: -3px; }
    .wp-thrown-ball {
      position: fixed; z-index: 9999; pointer-events: none;
      transition: left .4s cubic-bezier(.3,.6,.4,1), top .4s cubic-bezier(.3,.6,.4,1);
    }
    .wp-thrown-ball.wp-wobble { animation: wpWobble .35s ease-in-out; }
    @media (prefers-reduced-motion: reduce) {
      .wp-thrown-ball { transition: none; } .wp-thrown-ball.wp-wobble { animation: none; }
    }
    /* 28/12/2026 (lote 1): nome ao lado do botão até a 3ª captura */
    .wp-launcher-name { position: absolute; right: calc(100% + 8px); top: 50%; transform: translateY(-50%); white-space: nowrap; pointer-events: none;
      font: 600 12.5px 'DM Sans', system-ui, sans-serif; color: var(--wp-tx); background: var(--wp-bg); border: 1px solid var(--wp-bd); border-radius: 999px; padding: 6px 12px; box-shadow: var(--wp-shadow); }
    .wp-launcher .wp-dot[hidden], .wp-launcher-name[hidden] { display: none; }
    .wp-first { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 0 0 14px; padding: 14px; border: 1px solid var(--wp-bd); border-radius: 14px; background: var(--wp-s1); }
    .wp-first .wp-act { min-height: 44px; }
    .wp-first .wp-sub { margin: 0; }
    button.wp-cell { font: inherit; color: inherit; cursor: pointer; }
    button.wp-cell:hover, button.wp-cell:focus-visible { border-color: var(--wp-acc); outline: none; }
    .wp-sp-card { max-width: 420px; margin: 0 auto; }
    .wp-sp-card > img, .wp-sp-card > .wp-foil > img { width: 132px; height: 132px; object-fit: contain; }
    .wp-sp-name { font: 700 22px 'Fraunces', Georgia, serif; margin: 6px 0 2px; }
    .wp-sp-name:focus { outline: none; }
    .wp-cards-link { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; color: var(--wp-acc); font-weight: 700; font-size: 14px; }
    .wp-ms-paid { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 700; color: var(--wp-ok); }
    .wp-mt { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
    .wp-mt th, .wp-mt td { padding: 5px 4px; border-bottom: 1px solid var(--wp-bd); text-align: right; background: none; color: inherit; text-transform: none; letter-spacing: 0; }
    .wp-mt th:first-child, .wp-mt td:first-child { text-align: left; }
    /* 23/12/2026 (item 15): anel da captura */
    .wp-aim-catch { position: fixed; inset: 0; z-index: 9999; background: transparent; cursor: crosshair; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
    .wp-aim {
      position: fixed; z-index: 10000; width: 172px; box-sizing: border-box;
      background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 14px;
      padding: 10px 10px 8px; box-shadow: var(--wp-shadow); color: var(--wp-tx);
      font-family: 'DM Sans', sans-serif; cursor: crosshair; touch-action: manipulation; user-select: none; -webkit-user-select: none;
      -webkit-tap-highlight-color: transparent; outline: none;
    }
    .wp-aim:focus-visible { box-shadow: var(--wp-shadow), 0 0 0 2px var(--wp-gold); }
    .wp-aim-stage { position: relative; width: 132px; height: 132px; margin: 0 auto; }
    .wp-aim-stage > * { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none; }
    .wp-aim-z1 { width: 60%; height: 60%; background: color-mix(in srgb, var(--wp-gold) 16%, transparent); border: 1px dashed color-mix(in srgb, var(--wp-gold) 60%, transparent); }
    .wp-aim-z2 { width: 35%; height: 35%; background: color-mix(in srgb, var(--wp-ok) 28%, transparent); border: 1px solid color-mix(in srgb, var(--wp-ok) 75%, transparent); }
    .wp-aim-stage img { width: 64px; height: 64px; object-fit: contain; border-radius: 0; z-index: 2; }
    .wp-aim-ring { left: 0; top: 0; width: 100%; height: 100%; box-sizing: border-box; border: 3px solid var(--wp-tx); transform: scale(1); transform-origin: 50% 50%; z-index: 3; will-change: transform; }
    .wp-aim-ring[data-zone="1"] { border-color: var(--wp-gold); }
    .wp-aim-ring[data-zone="2"] { border-color: var(--wp-ok); }
    .wp-aim-hint { display: flex; align-items: center; justify-content: center; gap: 4px; margin-top: 6px; font-size: 12px; color: var(--wp-mu); text-align: center; }
    .wp-aim-x {
      position: absolute; top: 0; right: 0; width: 44px; height: 44px; z-index: 4;
      display: flex; align-items: center; justify-content: center;
      background: transparent; border: 0; border-radius: 12px; color: var(--wp-mu); cursor: pointer;
    }
    .wp-aim-x:focus-visible { outline: 2px solid var(--wp-gold); outline-offset: -4px; }
    .wp-skill-pop {
      position: fixed; z-index: 10001; width: 100px; text-align: center; pointer-events: none;
      font-family: 'DM Sans', sans-serif; font-size: 16px; font-weight: 800; text-shadow: 0 1px 3px rgba(0,0,0,.5);
      animation: wpSkillPop 1.1s ease-out forwards;
    }
    .wp-skill-pop.wp-skill-1 { color: var(--wp-gold); }
    .wp-skill-pop.wp-skill-2 { color: var(--wp-ok); font-size: 18px; }
    @keyframes wpSkillPop { 0% { transform: translateY(6px) scale(.8); opacity: 0; } 20% { transform: translateY(0) scale(1.08); opacity: 1; } 100% { transform: translateY(-18px) scale(1); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .wp-skill-pop { animation: none; } }
    @keyframes wpWobble {
      0%, 100% { transform: rotate(0deg); }
      25% { transform: rotate(-18deg); }
      75% { transform: rotate(18deg); }
    }
    .wp-toast {
      position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%) translateY(20px);
      background: var(--wp-s1);
      border: 1px solid color-mix(in srgb, var(--wp-gold) 33%, transparent);
      color: var(--wp-tx);
      padding: 12px 20px;
      border-radius: 12px;
      font-family: 'DM Sans', sans-serif;
      font-size: 14px;
      z-index: 10000;
      display: flex; align-items: center; gap: 10px;
      box-shadow: var(--wp-shadow);
      opacity: 0;
      transition: opacity .35s ease, transform .35s ease;
      max-width: 88vw;
    }
    .wp-toast.wp-show { opacity: 1; transform: translateX(-50%) translateY(0); }
    /* 18/12/2026: aviso no rodapé (não cobre os botões da Início); no celular fica acima da barra de baixo */
    @media (max-width: 900px) { .wp-toast { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 96px); } }
    body:has(#auth-overlay[style*="block"]) :is(.wp-intro, .wp-spawn, .wp-ballpicker, .wp-aim, .wp-aim-catch, .wp-launcher, .wp-toast, .wp-thrown-ball) { display: none !important; }
    .wp-toast-cards { display: block; margin-top: 2px; font-size: 13px; color: var(--wp-tx2); } .wp-toast-cards .wp-cards-link { min-height: 32px; font-size: 13px; }
    .wp-toast img { width: 34px; height: 34px; object-fit: contain; }
    .wp-toast b { font-family: 'Fraunces', Georgia, serif; letter-spacing: .5px; }
    .wp-toast.wp-fail { border-color: color-mix(in srgb, var(--wp-acc) 40%, transparent); }
    .wp-toast.wp-fail b { color: var(--wp-acc); }
    .wp-toast-avg {
      display: inline-block; margin-left: 6px; padding: 1px 8px; border-radius: 999px;
      background: color-mix(in srgb, var(--wp-gold) 13%, transparent); border: 1px solid color-mix(in srgb, var(--wp-gold) 40%, transparent); color: var(--wp-gold);
      font-family: 'DM Sans', system-ui, sans-serif; font-size: 11px; font-weight: 700; white-space: nowrap;
    }
    /* 17/12/2026 (pedido do Eduardo): os jogos ficam num balão fixo no canto inferior direito, com o
       símbolo de videogame; ele abre um menu com o contador, o Batalhar e o ligar/desligar. */
    .wp-launcher {
      position: fixed; right: 18px; bottom: 18px; z-index: 9998;
      width: 52px; height: 52px; border-radius: 50%; padding: 0;
      display: grid; place-items: center; cursor: pointer;
      background: var(--wp-s1); color: var(--wp-tx); border: 1px solid var(--wp-bd);
      box-shadow: var(--wp-shadow); transition: border-color .15s, transform .15s, opacity .15s;
    }
    .wp-launcher:hover, .wp-launcher.wp-open { border-color: var(--wp-gold); transform: translateY(-2px); }
    .wp-launcher.wp-off { opacity: .6; }
    .wp-launcher svg { width: 26px; height: 26px; }
    .wp-launcher .wp-dot { position: absolute; top: 4px; right: 4px; width: 10px; height: 10px; border-radius: 50%; background: var(--wp-acc); border: 2px solid var(--wp-s1); }
    .wp-panel {
      position: fixed; right: 18px; bottom: 80px; z-index: 9998;
      display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
    }
    .wp-panel[hidden] { display: none !important; }
    .wp-panel .wp-badge, .wp-panel .wp-arena-btn, .wp-panel .wp-edge-tab { position: static !important; }
    @media (max-width: 900px) {
      .wp-launcher { bottom: calc(70px + env(safe-area-inset-bottom, 0px)); }
      .wp-panel { bottom: calc(132px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 36px); }
    }
    body:has(#msheetBackdrop.show) .wp-launcher, body:has(#msheetBackdrop.show) .wp-panel,
    body:has(.ov.open) .wp-launcher, body:has(.ov.open) .wp-panel { display: none !important; }
    .wp-badge {
      position: fixed; left: 14px; bottom: 14px; z-index: 9997;
      background: var(--wp-s1); border: 1px solid var(--wp-bd);
      color: var(--wp-tx); font-family: 'DM Sans', system-ui, sans-serif; font-size: 12.5px;
      padding: 8px 12px; border-radius: 999px;
      display: flex; align-items: center; gap: 10px;
      cursor: pointer; box-shadow: var(--wp-shadow);
    }
    .wp-badge:hover { border-color: color-mix(in srgb, var(--wp-gold) 67%, transparent); }
    .wp-badge .wp-sound-btn, .wp-badge .wp-power-btn { cursor: pointer; opacity: .7; }
    .wp-badge .wp-sound-btn:hover, .wp-badge .wp-power-btn:hover { opacity: 1; }
    /* Minimizado (02/10/2026, pedido do Eduardo): badge e botão de Batalhar
       somem; sobra só a abinha .wp-edge-tab colada na borda esquerda, pra
       não ficar na frente de nada. */
    .wp-min { display: none !important; }
    /* Com o menu do celular ou uma janela aberta, o minigame sai da frente. */
    body:has(#msheetBackdrop.show) .wp-badge, body:has(#msheetBackdrop.show) .wp-edge-tab,
    body:has(.ov.open) .wp-badge, body:has(.ov.open) .wp-edge-tab { display: none !important; }
    .wp-edge-tab {
      position: fixed; left: 0; bottom: 14px; z-index: 9997;
      width: 22px; height: 34px; border-radius: 0 10px 10px 0;
      display: flex; align-items: center; justify-content: center;
      background: var(--wp-s1); border: 1px solid var(--wp-bd); border-left: none;
      font-size: 13px; line-height: 1; cursor: pointer; opacity: .55;
      box-shadow: 2px 2px 8px rgba(0,0,0,.3); transition: opacity .15s, width .15s;
    }
    .wp-edge-tab:hover { opacity: 1; width: 28px; }
    .wp-panel .wp-edge-tab {
      width: auto; height: auto; opacity: 1; border-left: 1px solid var(--wp-bd); border-radius: 999px;
      padding: 8px 14px; color: var(--wp-tx); font-family: 'DM Sans', system-ui, sans-serif; font-size: 12.5px; gap: 6px;
      box-shadow: var(--wp-shadow);
    }
    .wp-panel .wp-edge-tab:hover { width: auto; border-color: color-mix(in srgb, var(--wp-gold) 67%, transparent); }
    /* 29/08/2026: sobe acima da .mnav (barra inferior fixa do menu mobile
       novo) — senão a bolinha ficava atrás/colada nela no celular. */
    @media (max-width: 900px) {
      .wp-badge { bottom: calc(66px + env(safe-area-inset-bottom, 0px)); }
      .wp-edge-tab { bottom: calc(66px + env(safe-area-inset-bottom, 0px)); }
    }
    .wp-modal-backdrop {
      position: fixed; inset: 0; background: var(--wp-backdrop); z-index: 10001;
      display: flex; align-items: center; justify-content: center; padding: 24px;
    }
    .wp-modal {
      background: var(--wp-bg); border: 1px solid var(--wp-bd); border-radius: 16px;
      max-width: 640px; width: 100%; max-height: 84vh; overflow-y: auto;
      padding: 22px; font-family: 'DM Sans', sans-serif; color: var(--wp-tx);
    }
    .wp-modal h3 { font-family: 'Fraunces', Georgia, serif; letter-spacing: .5px; font-size: 24px; margin: 0 0 4px; color: var(--wp-gold); }
    .wp-modal h3:focus { outline: none; } /* o título recebe o foco ao abrir só para o leitor de tela começar por ele */
    .wp-modal .wp-sub { color: var(--wp-mu); font-size: 13px; margin-bottom: 14px; }
    .wp-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    /* Cartão de apresentação e aba "Como jogar" (27/11/2026) — o cartão fica no meio da tela pra não cobrir os cantos
       onde o Pokémon aparece */
    .wp-intro { position: fixed; left: 50%; top: 32%; transform: translateX(-50%); z-index: 10000; width: min(330px, 86vw); background: var(--wp-s1); border: 1px solid color-mix(in srgb, var(--wp-gold) 53%, transparent); border-radius: 14px; padding: 14px 16px; color: var(--wp-tx); font-family: 'DM Sans', sans-serif; font-size: 14px; line-height: 1.45; box-shadow: var(--wp-shadow); }
    .wp-intro b { display: block; margin-bottom: 4px; color: var(--wp-gold); }
    .wp-intro-actions { display: flex; gap: 8px; margin-top: 12px; }
    .wp-help h4 { margin: 14px 0 6px; color: var(--wp-gold); font-size: 14px; }
    .wp-help ul { margin: 0; padding-left: 18px; color: var(--wp-tx2); font-size: 13px; line-height: 1.55; }
    .wp-help table { width: 100%; border-collapse: collapse; color: var(--wp-tx); font-size: 12px; }
    .wp-help th, .wp-help td { padding: 5px 4px; border-bottom: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); background: none; color: inherit; text-align: center; font-weight: 600; text-transform: none; letter-spacing: 0; }
    .wp-help tbody th { text-align: left; white-space: nowrap; }
    .wp-help .wp-ball-icon { vertical-align: -4px; }
    .wp-tab { background: var(--wp-s1); border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); border-radius: 8px; padding: 6px 14px; cursor: pointer; font-size: 13px; color: var(--wp-mu); }
    .wp-tab.wp-tab-active { color: var(--wp-gold); border-color: color-mix(in srgb, var(--wp-gold) 33%, transparent); }
    .wp-inv-row { display: flex; align-items: center; gap: 12px; background: var(--wp-s1); border-radius: 10px; padding: 10px 14px; margin-bottom: 8px; }
    .wp-inv-row .wp-inv-label { flex: 1; font-size: 14px; }
    .wp-inv-row .wp-inv-qty { font-family: 'DM Sans', system-ui, sans-serif; font-size: 16px; color: var(--wp-gold); }
    .wp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 10px; }
    .wp-cell { background: var(--wp-s1); border-radius: 10px; padding: 8px; text-align: center; border: 1px solid color-mix(in srgb, var(--wp-tx) 5%, transparent); }
    .wp-cell img { width: 48px; height: 48px; object-fit: contain; opacity: .25; filter: grayscale(1); }
    .wp-cell.wp-got img { opacity: 1; filter: none; }
    .wp-cell .wp-n { font-size: 10px; margin-top: 4px; color: var(--wp-mu); }
    .wp-cell.wp-got .wp-n { color: var(--wp-ok); }
    .wp-cell .wp-r { font-size: 8.5px; text-transform: uppercase; letter-spacing: .5px; }
    .wp-close { float: right; background: none; border: none; color: var(--wp-mu); font-size: 20px; cursor: pointer; }

    /* ── Mochila ──────────────────────────────────────────────── */
    .wp-bp-cell { cursor: pointer; position: relative; transition: transform .15s, border-color .15s; }
    .wp-bp-cell:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--wp-gold) 33%, transparent); }
    .wp-bp-cell img { opacity: 1; filter: none; }
    .wp-bp-cell .wp-bp-nick { font-size: 10px; margin-top: 4px; color: var(--wp-tx); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .wp-bp-cell.wp-bp-exceptional { border-color: color-mix(in srgb, var(--wp-gold) 67%, transparent); box-shadow: 0 0 14px color-mix(in srgb, var(--wp-gold) 33%, transparent); }
    .wp-bp-exceptional-tag { position: absolute; top: 2px; right: 4px; font-size: 12px; }
    .wp-bp-empty { color: var(--wp-mu); font-size: 13px; text-align: center; padding: 20px 10px; }
    .wp-statbar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
    .wp-statbar-label { width: 68px; font-size: 12px; color: var(--wp-mu); flex-shrink: 0; }
    .wp-statbar-track { flex: 1; height: 8px; background: var(--wp-s2); border-radius: 4px; overflow: hidden; }
    .wp-statbar-fill { height: 100%; border-radius: 4px; background: linear-gradient(90deg, var(--wp-ok), var(--wp-blue)); }
    .wp-statbar-val { width: 28px; text-align: right; font-family: 'DM Sans', system-ui, sans-serif; font-size: 12px; color: var(--wp-tx); }
    .wp-bp-avg-card {
      display: flex; align-items: center; justify-content: space-between;
      background: linear-gradient(135deg, color-mix(in srgb, var(--wp-gold) 13%, transparent), color-mix(in srgb, var(--wp-blue) 13%, transparent));
      border: 1px solid color-mix(in srgb, var(--wp-gold) 33%, transparent); border-radius: 10px;
      padding: 10px 16px; margin-bottom: 14px;
    }
    .wp-bp-avg-label { font-family: 'DM Sans', sans-serif; font-size: 13px; color: var(--wp-tx); font-weight: 700; }
    .wp-bp-avg-val { font-family: 'Fraunces', Georgia, serif; font-size: 30px; letter-spacing: 1px; color: var(--wp-gold); }
    .wp-bp-detail-head { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; }
    .wp-bp-detail-head img { width: 72px; height: 72px; object-fit: contain; }
    .wp-bp-nick-input {
      background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 8px; color: var(--wp-tx);
      font-family: 'DM Sans', sans-serif; font-size: 14px; padding: 6px 10px; width: 100%; margin-top: 4px;
    }
    .wp-bp-nick-input:focus { outline: none; border-color: color-mix(in srgb, var(--wp-gold) 53%, transparent); }
    .wp-bp-actions { display: flex; gap: 8px; margin-top: 16px; }
    .wp-bp-btn {
      flex: 1; text-align: center; padding: 10px; border-radius: 10px; cursor: pointer;
      font-family: 'DM Sans', sans-serif; font-size: 13px; border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); background: var(--wp-s1); color: var(--wp-tx);
    }
    .wp-bp-btn:hover { border-color: color-mix(in srgb, var(--wp-tx) 20%, transparent); }
    .wp-bp-btn-danger { color: var(--wp-acc); }
    .wp-bp-btn-danger.wp-bp-confirm { background: color-mix(in srgb, var(--wp-acc) 13%, transparent); border-color: color-mix(in srgb, var(--wp-acc) 40%, transparent); }
    .wp-bp-btn-back { flex: 0 0 auto; padding: 10px 14px; }
    .wp-bp-full-banner {
      background: color-mix(in srgb, var(--wp-gold) 9%, transparent); border: 1px solid color-mix(in srgb, var(--wp-gold) 33%, transparent); border-radius: 10px; padding: 10px 14px;
      font-size: 13px; margin-bottom: 12px; color: var(--wp-gold);
    }
    .wp-bp-tag-row { display: flex; gap: 6px; margin-top: 8px; }
    .wp-cap-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; padding: 8px 10px; border: 1px dashed color-mix(in srgb, var(--wp-tx) 12%, transparent); border-radius: 10px; font-size: 12px; color: var(--wp-mu); }
    .wp-cap-lbl { font-weight: 700; color: var(--wp-tx); }
    .wp-cap-input { width: 64px; padding: 5px 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--wp-tx) 13%, transparent); background: var(--wp-s1); color: var(--wp-tx); font: inherit; }
    .wp-cap-bar .wp-bp-btn { padding: 6px 12px; }
    .wp-cap-note { flex: 1 1 180px; font-size: 11px; }
    /* Eventos de aparição (pacote D, 17/10/2026) */
    .wp-ev-banner { display: flex; align-items: center; gap: 12px; padding: 12px 14px; margin: 0 0 14px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--wp-gold) 33%, transparent); background: linear-gradient(135deg, color-mix(in srgb, var(--wp-gold) 13%, transparent), color-mix(in srgb, var(--wp-acc) 13%, transparent)); color: var(--wp-tx); font-size: 13px; line-height: 1.4; }
    .wp-ev-banner b { font-size: 14px; }
    .wp-ev-banner img { width: 48px; height: 48px; flex: none; } /* 23/12/2026: sem pixelated (é arte pintada, ficava serrilhada) */
    .wp-ev-ic { font-size: 26px; flex: none; }
    .wp-ev-sub { color: var(--wp-tx2); font-size: 12px; margin-top: 2px; }
    .wp-ev-live { border-color: var(--wp-gold); box-shadow: 0 0 0 1px color-mix(in srgb, var(--wp-gold) 20%, transparent), 0 0 18px color-mix(in srgb, var(--wp-gold) 20%, transparent); }
    .wp-ev-live .wp-ev-dot { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--wp-acc); animation: wp-ev-pulse 1.2s ease-in-out infinite; }
    .wp-ev-count { font-variant-numeric: tabular-nums; font-weight: 700; color: var(--wp-gold); }
    @keyframes wp-ev-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { .wp-ev-live .wp-ev-dot { animation: none; } }
    /* 27/11/2026: no tema claro o banner da Início saía com texto branco em fundo claro. A janela do jogo é sempre
       escura, então a troca de cores vale só no espaço da Início. */
    [data-theme="light"] #inicio-wild-event-slot .wp-ev-banner { background: linear-gradient(135deg, #fff3c4, #ffe3d8); border-color: #b7791f; color: #24211c; }
    [data-theme="light"] #inicio-wild-event-slot .wp-ev-sub { color: #3d4257; }
    [data-theme="light"] #inicio-wild-event-slot .wp-ev-count { color: #8a3b00; }
    .wp-ev-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 12px; }
    .wp-ev-form label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--wp-mu); }
    .wp-ev-form select, .wp-ev-form input { padding: 7px 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--wp-tx) 13%, transparent); background: var(--wp-s1); color: var(--wp-tx); font: inherit; font-size: 13px; }
    .wp-ev-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
    .wp-ev-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); border-radius: 10px; margin-bottom: 6px; font-size: 12px; color: var(--wp-tx2); }
    .wp-ev-row > span:first-child { flex: 1; }
    .wp-bp-cell.wp-bp-over { opacity: .5; filter: grayscale(.5); }
    .wp-bp-tag-btn {
      flex: 1; text-align: center; padding: 8px; border-radius: 10px; cursor: pointer; font-size: 12px;
      border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); background: var(--wp-s1); color: var(--wp-mu);
    }
    .wp-bp-tag-btn.wp-bp-tag-active { border-color: color-mix(in srgb, var(--wp-gold) 67%, transparent); color: var(--wp-gold); background: color-mix(in srgb, var(--wp-gold) 8%, transparent); }
    .wp-xpbar { display: grid; gap: 4px; margin: 2px 0 10px; }
    .wp-xpbar-track { display: block; height: 10px; border-radius: 99px; background: color-mix(in srgb, var(--wp-tx) 12%, transparent); overflow: hidden; }
    .wp-xpbar-fill { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, #f6c445, #e9a514); transition: width .4s ease; }
    .wp-xpbar.is-ready .wp-xpbar-fill { background: linear-gradient(90deg, #34c77b, #1fa463); }
    .wp-xpbar.is-final .wp-xpbar-fill { background: color-mix(in srgb, var(--wp-tx) 30%, transparent); }
    .wp-xpbar-lbl { font-size: 12px; font-weight: 700; color: var(--wp-tx); opacity: .85; }
    .wp-train-box { margin: 10px 0 6px; padding: 10px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--wp-tx) 10%, transparent); background: var(--wp-s1); }
    .wp-train-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; color: var(--wp-tx); margin-bottom: 8px; }
    .wp-train-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .wp-train-btn { padding: 6px 10px; font-size: 12px; }
    .wp-train-btn[disabled] { opacity: .45; cursor: not-allowed; }
    .wp-trained { color: var(--wp-ok); font-weight: 600; }
    .wp-candy-bar { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; }
    /* 23/12/2026 (item 19): evolução com doces */
    .wp-evo-box:empty { display: none; }
    .wp-evo-opt { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 0; border-top: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); }
    .wp-evo-opt:first-of-type { border-top: 0; }
    .wp-evo-opt img { width: 44px; height: 44px; object-fit: contain; }
    .wp-evo-info { flex: 1; min-width: 120px; font-size: 12px; color: var(--wp-tx2); line-height: 1.35; }
    .wp-evo-info b { color: var(--wp-tx); font-size: 13px; }
    .wp-evo-up { color: var(--wp-ok); font-weight: 600; }
    .wp-evo-btn { padding: 6px 10px; font-size: 12px; }
    .wp-evo-btn[disabled] { opacity: .45; cursor: not-allowed; }
    button.wp-bp-btn { font-family: inherit; }
    .wp-bp-cell-tags { position: absolute; top: 2px; left: 4px; font-size: 11px; display: flex; gap: 2px; }
    /* Missões (item 14, 23/12/2026) */
    .wp-ms-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 12px 0 6px; }
    .wp-ms-head h4 { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--wp-tx); }
    .wp-ms-reset { font-size: 11px; color: var(--wp-mu); font-variant-numeric: tabular-nums; }
    .wp-ms-row { display: flex; align-items: center; gap: 12px; background: var(--wp-s1); border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
    .wp-ms-main { flex: 1; min-width: 0; }
    .wp-ms-title { font-size: 13px; font-weight: 600; color: var(--wp-tx); display: flex; align-items: center; gap: 6px; }
    .wp-ms-meta { font-size: 11px; color: var(--wp-mu); margin-top: 4px; }
    .wp-ms-bar { height: 6px; border-radius: 99px; background: color-mix(in srgb, var(--wp-tx) 10%, transparent); overflow: hidden; margin-top: 6px; }
    .wp-ms-bar span { display: block; height: 100%; background: var(--wp-ok); border-radius: 99px; transition: width .3s; }
    .wp-ms-btn { flex: 0 0 auto; padding: 8px 14px; }
    .wp-ms-btn[disabled] { opacity: .45; cursor: not-allowed; }
    .wp-ms-btn.wp-ms-ready { border-color: var(--wp-gold); color: var(--wp-gold); }
    .wp-ms-claimed { opacity: .65; }
    .wp-ms-bonus { border-style: dashed; }

    /* ── Arena (batalhas) ─────────────────────────────────────── */
    .wp-arena-btn {
      position: fixed; left: 14px; bottom: 64px; z-index: 9997;
      background: linear-gradient(135deg, color-mix(in srgb, var(--wp-acc) 12%, var(--wp-s1)), var(--wp-s1)); border: 1px solid color-mix(in srgb, var(--wp-acc) 40%, transparent);
      color: var(--wp-tx); font-family: 'DM Sans', system-ui, sans-serif; font-size: 12.5px;
      padding: 8px 14px; border-radius: 999px; cursor: pointer;
      box-shadow: var(--wp-shadow); transition: border-color .15s, transform .15s;
    }
    .wp-arena-btn:hover { border-color: var(--wp-acc); transform: translateY(-2px); }
    .wp-arena-btn.wp-arena-disabled { opacity: .55; }
    @media (max-width: 900px) {
      .wp-arena-btn { bottom: calc(116px + env(safe-area-inset-bottom, 0px)); }
    }
    .wp-battle-modal { max-width: 460px; }
    .wp-battle-format { text-align: center; color: var(--wp-mu); font-size: 12px; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 1px; }
    .wp-battle-duel { margin-bottom: 22px; }
    .wp-battle-vs { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .wp-battle-side { flex: 1; text-align: center; }
    .wp-battle-side img { width: 56px; height: 56px; object-fit: contain; transition: transform .15s, filter .15s; }
    .wp-battle-side.wp-battle-hit img { transform: scale(.85); filter: brightness(1.6); }
    .wp-battle-vs-label { font-family: 'Fraunces', Georgia, serif; color: var(--wp-mu); font-size: 18px; }
    .wp-battle-hpbar-track { height: 10px; background: var(--wp-s2); border-radius: 5px; overflow: hidden; margin-top: 6px; }
    .wp-battle-hpbar-fill { height: 100%; background: linear-gradient(90deg, var(--wp-ok), var(--wp-blue)); transition: width .35s ease; }
    .wp-battle-hpbar-fill.wp-battle-low { background: linear-gradient(90deg, var(--wp-acc), var(--wp-gold)); }
    .wp-battle-dmg { font-family: 'DM Sans', system-ui, sans-serif; font-size: 12px; color: var(--wp-acc); height: 16px; margin-top: 2px; }
    .wp-battle-dmg.wp-battle-crit { color: var(--wp-gold); font-weight: 700; }
    .wp-battle-duel-result { text-align: center; font-size: 12px; color: var(--wp-mu); margin-top: 4px; }
    .wp-battle-banner { text-align: center; padding: 16px; border-radius: 12px; margin-top: 6px; font-family: 'Fraunces', Georgia, serif; font-size: 22px; letter-spacing: .5px; }
    .wp-battle-banner.wp-win { background: color-mix(in srgb, var(--wp-ok) 13%, transparent); border: 1px solid color-mix(in srgb, var(--wp-ok) 40%, transparent); color: var(--wp-ok); }
    .wp-battle-banner.wp-lose { background: color-mix(in srgb, var(--wp-acc) 13%, transparent); border: 1px solid color-mix(in srgb, var(--wp-acc) 40%, transparent); color: var(--wp-acc); }
    .wp-battle-record { text-align: center; font-size: 12px; color: var(--wp-mu); margin-top: 6px; }
  
    /* ── Janela do jogo no estilo do site (18/12/2026) ── */
    .wp-ico { flex: none; vertical-align: -3px; }
    .wp-panel, .wp-panel:not([hidden]) { display: none !important; }
    .wp-launcher { background: var(--wp-bg); color: var(--wp-tx); border: 1px solid var(--wp-bd); box-shadow: var(--wp-shadow); }
    .wp-launcher:hover { border-color: var(--wp-acc); color: var(--wp-acc); }
    .wp-launcher .wp-dot { border-color: var(--wp-bg); }
    .wp-modal { position: relative; background: var(--wp-bg); border: 1px solid var(--wp-bd); box-shadow: var(--wp-shadow); padding: 24px; scrollbar-color: var(--wp-bd2) transparent; }
    .wp-modal h3 { color: var(--wp-tx); font-weight: 700; font-size: 26px; letter-spacing: 0; line-height: 1.15; margin: 0 44px 6px 0; }
    .wp-modal .wp-sub { color: var(--wp-mu); font-size: 13.5px; line-height: 1.45; }
    .wp-close { position: absolute; top: 14px; right: 14px; float: none; width: 36px; height: 36px; border-radius: 999px; display: grid; place-items: center; color: var(--wp-mu); border: 1px solid var(--wp-bd); background: var(--wp-s1); }
    .wp-close:hover { color: var(--wp-acc); border-color: var(--wp-acc); }
    .wp-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin: 0 0 12px; }
    .wp-stat { background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
    .wp-stat b { font: 700 22px 'Fraunces', Georgia, serif; color: var(--wp-tx); font-variant-numeric: tabular-nums; }
    .wp-stat b small { font-size: 13px; color: var(--wp-mu); font-weight: 600; }
    .wp-stat span { font-size: 12px; color: var(--wp-mu); }
    .wp-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; }
    .wp-act { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--wp-bd); background: var(--wp-s1); color: var(--wp-tx2); font: 600 13px 'DM Sans', system-ui, sans-serif; cursor: pointer; }
    .wp-act:hover { border-color: var(--wp-acc); color: var(--wp-acc); }
    .wp-act[hidden] { display: none; }
    .wp-act.wp-act-main { background: var(--wp-acc); border-color: var(--wp-acc); color: #fff; font-weight: 700; }
    .wp-act.wp-act-main:hover { filter: brightness(1.07); color: #fff; }
    .wp-act.wp-act-main.wp-act-off { background: transparent; color: var(--wp-acc); }
    .wp-act.wp-act-on { color: var(--wp-ok); border-color: color-mix(in srgb, var(--wp-ok) 45%, var(--wp-bd)); }
    .ws-open { display: flex !important; align-items: center; justify-content: center; gap: 8px; background: var(--wp-s1) !important; border: 1px solid var(--wp-bd) !important; color: var(--wp-tx) !important; }
    .ws-open:hover { border-color: var(--wp-acc) !important; }
    .wp-tabs { gap: 2px; padding: 4px; background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 999px; width: fit-content; max-width: 100%; }
    .wp-tab { border: 0; background: transparent; border-radius: 999px; padding: 7px 10px; color: var(--wp-tx2); font-weight: 600; }
    .wp-tab:hover { color: var(--wp-tx); }
    .wp-tab.wp-tab-active { background: var(--wp-acc); color: #fff; }
    .wp-tab[hidden] { display: none; }
    .wp-cell { background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 12px; }
    .wp-cell .wp-n { color: var(--wp-mu); font-weight: 600; }
    .wp-cell.wp-got { background: var(--wp-bg); }
    .wp-cell.wp-got .wp-n { color: var(--wp-tx); font-weight: 700; }
    [data-theme="dark"] .wp-cell img { opacity: .3; }
    .wp-cell img { opacity: .35; filter: grayscale(1) contrast(.6); }
    .wp-cell .wp-r { font-weight: 700; }
    .wp-inv-row { background: var(--wp-s1); border: 1px solid var(--wp-bd); }
    .wp-inv-row .wp-inv-qty { color: var(--wp-tx); font-weight: 700; }
    .wp-help h4 { color: var(--wp-tx); font: 700 16px 'Fraunces', Georgia, serif; }
    .wp-help ul { color: var(--wp-tx2); }
    .wp-help th, .wp-help td { border-bottom-color: var(--wp-bd); }
    .wp-bp-full-banner { color: var(--wp-tx); background: color-mix(in srgb, var(--wp-gold) 12%, var(--wp-bg)); border-color: color-mix(in srgb, var(--wp-gold) 45%, var(--wp-bd)); display: flex; gap: 8px; align-items: flex-start; }
    .wp-bp-avg-card { background: var(--wp-s1); border-color: var(--wp-bd); }
    .wp-bp-avg-label { color: var(--wp-tx); }
    .wp-bp-avg-val { color: var(--wp-tx); font-weight: 700; letter-spacing: 0; }
    .wp-bp-btn, .wp-bp-tag-btn { border-radius: 999px; border-color: var(--wp-bd); display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-weight: 600; }
    .wp-bp-btn:hover { border-color: var(--wp-acc); }
    .wp-bp-tag-btn.wp-bp-tag-active { color: var(--wp-acc); border-color: var(--wp-acc); background: color-mix(in srgb, var(--wp-acc) 10%, transparent); }
    .wp-bp-cell-tags { color: var(--wp-acc); gap: 3px; }
    .wp-bp-exceptional-tag { color: var(--wp-gold); }
    .wp-bp-cell.wp-bp-exceptional { border-color: var(--wp-gold); box-shadow: 0 0 0 1px color-mix(in srgb, var(--wp-gold) 40%, transparent); }
    .wp-statbar-fill { background: var(--wp-ok); }
    .wp-battle-hpbar-fill { background: var(--wp-ok); }
    .wp-battle-hpbar-fill.wp-battle-low { background: var(--wp-acc); }
    .wp-battle-banner { font-weight: 700; letter-spacing: 0; }
    .wp-toast { background: var(--wp-bg); border-color: var(--wp-bd); color: var(--wp-tx); }
    .wp-toast-ic { display: grid; place-items: center; color: var(--wp-ok); }
    .wp-toast.wp-fail .wp-toast-ic { color: var(--wp-acc); }
    .wp-toast b { font-weight: 700; letter-spacing: 0; }
    .wp-intro { background: var(--wp-bg); border-color: var(--wp-bd); color: var(--wp-tx); box-shadow: var(--wp-shadow); }
    .wp-intro b { color: var(--wp-tx); font-family: 'Fraunces', Georgia, serif; font-size: 16px; }
    .wp-ballpicker { background: var(--wp-bg); border-color: var(--wp-bd); }
    .wp-ball-btn { background: var(--wp-s1); border-color: var(--wp-bd); color: var(--wp-tx); }
    .wp-ball-btn:hover:not(.wp-ball-disabled) { border-color: var(--wp-acc); }
    .wp-ev-banner { color: var(--wp-tx); background: color-mix(in srgb, var(--wp-gold) 12%, var(--wp-bg)); border-color: color-mix(in srgb, var(--wp-gold) 45%, var(--wp-bd)); }
    .wp-ev-ic { color: var(--wp-gold); display: grid; place-items: center; }
    .wp-ev-sub { color: var(--wp-tx2); }
    .wp-ev-count { color: var(--wp-tx); }
    .wp-ev-row .wp-ico { color: var(--wp-gold); }
    /* 18/12/2026: Pokémon capturados/na mochila com mais contraste; o resto continua apagado. */
    .wp-cell.wp-got img, .wp-bp-cell img { opacity: 1 !important; filter: drop-shadow(0 2px 3px rgba(0,0,0,.18)) !important; }
    .wp-cell.wp-got, .wp-bp-cell { background: var(--wp-bg); border-color: var(--wp-bd2); box-shadow: var(--wp-shadow); }
    .wp-cell.wp-got .wp-n, .wp-bp-cell .wp-bp-nick { color: var(--wp-tx); font-weight: 700; font-size: 11px; }
    .wp-bp-cell.wp-bp-over { opacity: .6; filter: none; box-shadow: none; background: var(--wp-s1); border-color: var(--wp-bd); }
    .wp-bp-cell.wp-bp-over img { filter: grayscale(.7) !important; }
    .wp-bp-cell.wp-bp-over .wp-bp-nick { color: var(--wp-mu); font-weight: 600; }
    /* Tudo centralizado nas abas do jogo */
    .wp-modal { text-align: center; }
    .wp-modal h3 { margin: 0 44px 6px; }
    .wp-stats, .wp-stat { text-align: center; align-items: center; }
    .wp-actions { justify-content: center; }
    .wp-tabs { margin-left: auto; margin-right: auto; justify-content: center; }
    .wp-cap-bar { justify-content: center; text-align: center; }
    .wp-cap-note { flex-basis: 100%; }
    .wp-bp-full-banner, .wp-ev-banner { justify-content: center; text-align: center; }
    .wp-ev-banner { text-align: left; }
    .wp-bp-empty { text-align: center; }
    .wp-inv-row { max-width: 420px; margin-left: auto; margin-right: auto; }
    .wp-inv-row .wp-inv-label { text-align: left; }
    .wp-help { max-width: 520px; margin: 0 auto; }
    /* 29/12/2026: janela principal maior no computador, com tudo (texto, ícones, cartões) na mesma proporção.
       zoom aumenta a janela inteira por igual; a largura e a altura máximas já descontam o zoom. */
    @media (min-width: 1000px) {
      .wp-modal.wp-main-modal { zoom: 1.18; max-width: 820px; max-height: calc(90vh / 1.18); padding: 24px 28px; }
      .wp-main-modal .wp-help { max-width: 720px; }
      .wp-main-modal .wp-grid > .wp-cell { flex-basis: calc((100% - 60px) / 7); }
      .wp-main-modal .wp-bp-detail-head, .wp-main-modal .wp-train-box, .wp-main-modal .wp-bp-avg-card, .wp-main-modal .wp-statbar-row { max-width: 640px; margin-left: auto; margin-right: auto; }
    }
    @media (min-width: 1500px) and (min-height: 850px) {
      .wp-modal.wp-main-modal { zoom: 1.3; max-height: calc(90vh / 1.3); }
    }
    .wp-help h4 { text-align: center; }
    .wp-help ul { text-align: left; }
    .wp-bp-detail-head { flex-direction: column; text-align: center; }
    .wp-bp-detail-head > div { width: 100%; max-width: 320px; }
    .wp-bp-nick-input { text-align: center; }
    .wp-bp-avg-card { max-width: 320px; margin-left: auto; margin-right: auto; }
    .wp-statbar-row { max-width: 420px; margin-left: auto; margin-right: auto; text-align: left; }
    .wp-bp-tag-row, .wp-bp-actions { justify-content: center; max-width: 420px; margin-left: auto; margin-right: auto; }
    .wp-ev-form, .wp-ev-actions { justify-content: center; text-align: left; }
    .wp-battle-modal { text-align: center; }
    .wp-cap-bar .wp-bp-btn { flex: 0 0 auto; }
    .wp-modal .wp-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
    .wp-modal .wp-grid > .wp-cell { flex: 0 0 calc((100% - 50px) / 6); min-width: 84px; box-sizing: border-box; }
    @media (max-width: 640px) { .wp-modal .wp-grid > .wp-cell { flex-basis: calc((100% - 20px) / 3); } }
    @media (max-width: 520px) {
      .wp-modal-backdrop { padding: 12px; }
      .wp-modal { padding: 18px 14px; max-height: 88vh; }
      .wp-modal h3 { font-size: 22px; }
      .wp-tabs { width: 100%; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; justify-content: flex-start; } /* 28/12/2026: centralizada, a 1ª aba ficava cortada */
      .wp-tab { flex: 1 0 auto; text-align: center; padding: 7px 8px; font-size: 12.5px; white-space: nowrap; }
      .wp-stats { grid-template-columns: repeat(auto-fit, minmax(80px, 1fr)); gap: 6px; }
      .wp-stat { padding: 8px 10px; }
      .wp-stat b { font-size: 19px; }
      .wp-stat-rank b { font-size: 16px; }
      .wp-act { flex: 1 1 auto; justify-content: center; }
      /* 28/12/2026 (lote 2): topo compacto, para o conteúdo da aba aparecer sem rolar */
      .wp-modal > .wp-intro-sub { display: none; }
      .wp-modal > .wp-stats { grid-template-columns: repeat(auto-fit, minmax(0, 1fr)); grid-auto-flow: column; }
      .wp-modal > .wp-stats .wp-stat { padding: 6px 4px; min-width: 0; }
      .wp-modal > .wp-stats .wp-stat b { font-size: 16px; } .wp-modal > .wp-stats .wp-stat-rank b { font-size: 13px; line-height: 1.5; }
      .wp-modal > .wp-stats .wp-stat span { font-size: 10.5px; line-height: 1.25; }
      .wp-modal > .wp-actions { flex-wrap: nowrap; margin-bottom: 8px; }
      .wp-act-sound, .wp-act-power { flex: 0 0 48px; padding: 0; }
      .wp-act-sound span, .wp-act-power span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .wp-modal > .ws-open { margin-bottom: 8px; padding: 8px 12px; }
      .wp-tabs { margin-bottom: 10px; }
    }
`;
  document.head.appendChild(wpStyle);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (!el || !el.matches || !el.matches('[data-wp-kb]') || el.getAttribute('aria-disabled') === 'true') return;
    e.preventDefault();
    el.click();
  });

  // ── Spawn engine ─────────────────────────────────────────────
  let wpActiveEl = null;
  let wpActiveMon = null;
  let wpActiveTimeoutId = null;
  let wpSpawnedAt = 0;       // quando o Pokémon atual apareceu (base do teto)
  let wpDeadline = 0;        // quando o relógio atual vence
  let wpTimeLeftMs = null;   // quanto faltava quando o relógio parou (null = correndo normal)
  let wpPicker = null;       // { box, onDoc } do seletor de bola aberto
  let wpAim = null;          // anel da captura aberto (item 15): { catcher, card, raf, timer, onKey, ... }
  const WP_CORNERS = ['wp-bl', 'wp-br', 'wp-tl'];

  // ── Cadência por dia (pedido do Eduardo, 18/08) ────────────────
  // "normais" (comum) 240x/dia, "raros" 120x/dia, "super raro" 24x/dia.
  // O bucket "raros" do pedido cobre as raridades rara+especial do
  // catálogo (que continuam distintas pra chance de captura/bola) —
  // dividido entre elas na proporção de quantas espécies cada uma tem
  // (54 rara : 21 especial) pra não desbalancear a distribuição.
  const WP_DAILY_TARGETS = { comum: 240, rara: 86, especial: 34, ultra_rara: 24 }; // soma = 384/dia
  const WP_DAILY_TOTAL = Object.values(WP_DAILY_TARGETS).reduce((a, b) => a + b, 0);
  const WP_DAY_MS = 24 * 60 * 60 * 1000;
  const WP_TEST_DAY_COMPRESS_MS = 20 * 60 * 1000; // no modo teste, "1 dia" cabe em 20min pra validar rápido

  // 23/12/2026 (R1): sorteia primeiro a RARIDADE pela meta do dia e depois uma espécie dela, com chance igual.
  // Antes a meta virava peso de cada espécie: com 70 comuns e 6 ultra-raras, a ultra-rara saía em 0,65% das
  // aparições em vez de 6,25%. Mesmo conserto no servidor (wild_spawn, wild_correcoes_itens_1a8_23dez2026.sql).
  function wpPickMon() {
    let roll = Math.random() * WP_DAILY_TOTAL;
    let rarity = 'comum';
    for (const [r, w] of Object.entries(WP_DAILY_TARGETS)) {
      if (roll < w) { rarity = r; break; }
      roll -= w;
    }
    const today = window.wpKanto && rarity !== 'ultra_rara' ? window.wpKanto.pickGuest(rarity) : null; // lote 2: os 20 do dia
    if (today) return today;
    const pool = WP_KANTO151.filter(m => m.r === rarity);
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : WP_KANTO151[0];
  }

  // 23/12/2026 (shiny): aura própria, prateada e furta-cor, com faíscas — não entrega a raridade, só que é shiny
  function wpShinyAuraHtml() {
    const sparkles = Array.from({ length: 9 }, () => {
      const top = Math.round(Math.random() * 88), left = Math.round(Math.random() * 88), delay = (Math.random() * 1.4).toFixed(2);
      return `<span style="top:${top}%;left:${left}%;animation-delay:${delay}s"></span>`;
    }).join('');
    return `<div class="wp-aura wp-aura-shiny"></div><div class="wp-ring wp-ring-shiny"></div><div class="wp-sparkles wp-sparkles-shiny">${sparkles}</div>`;
  }

  // Aura visual por raridade — comum não tem nada (fica "normal" mesmo),
  // rara tem brilho verde suave, especial ganha um anel giratório azul,
  // ultra-rara ganha anel dourado mais rápido + partículas brilhando.
  // Dá uma pista visual da raridade sem revelar o nome (continua "???").
  function wpAuraHtml(r) {
    if (r === 'comum') return '';
    let html = `<div class="wp-aura wp-aura-${r}"></div>`;
    if (r === 'especial' || r === 'ultra_rara') html += `<div class="wp-ring wp-ring-${r}"></div>`;
    if (r === 'ultra_rara') {
      const sparkles = Array.from({ length: 6 }, () => {
        const top = Math.round(Math.random() * 84);
        const left = Math.round(Math.random() * 84);
        const delay = (Math.random() * 1.2).toFixed(2);
        return `<span style="top:${top}%;left:${left}%;animation-delay:${delay}s"></span>`;
      }).join('');
      html += `<div class="wp-sparkles">${sparkles}</div>`;
    }
    return html;
  }

  // 17/10/2026 (pacote C): pra quem está logado, o Pokémon que aparece é sorteado PELO SERVIDOR (wild_spawn) e vem
  // com um id de uso único — a captura só é aceita pra esse id (ver catch_wild_pokemon). O servidor também limita a
  // cadência (avaliação 23/12/2026: mín. 90 s entre aparições, 200/dia; 30 s e +100 durante evento; 20 s para quem
  // ainda não capturou nenhum). "Muito cedo" guarda a aparição para depois (wpDeferSpawn); outro "não" ou falha: nada.
  // Visitante (sem login) continua com o sorteio local, que é só decoração (não grava nada).
  let wpActiveSpawnId = null;
  let wpSpawnPending = false;
  // Aparição guardada porque o servidor disse "muito cedo" (só uma de cada vez). Se na hora ainda houver um Pokémon na
  // tela, espera mais 15 s (até 4 vezes) em vez de perder.
  let wpDeferredTimer = null;
  let wpDeferredTries = 0;
  function wpDeferSpawn(sec) {
    if (wpDeferredTimer) return;
    wpDeferredTries = 0;
    const fire = () => {
      wpDeferredTimer = null;
      if (wpActiveEl || wpSpawnPending) {
        if (++wpDeferredTries <= 4) wpDeferredTimer = setTimeout(fire, 15000);
        return;
      }
      wpSpawn(1);
    };
    wpDeferredTimer = setTimeout(fire, Math.min(Math.max(1, Number(sec) || 1), 120) * 1000 + 500);
  }
  // 18/12/2026: com a tela de login/criação de conta aberta, o jogo não aparece (nem Pokémon, nem apresentação)
  function wpAuthOpen() { const ov = document.getElementById('auth-overlay'); return !!(ov && ov.style.display && ov.style.display !== 'none'); }
  // 23/12/2026 (celular): janela própria das páginas separadas (folha, zoom) aberta. Mesmo seletor de wild_paginas.js.
  function wpPageOverlayOpen() { return !!document.querySelector('.fn-overlay:not([hidden]), #fn-zoom, #sl-zoom, .dk-pr-zoom'); }
  // 28/12/2026 (lote 1): com folha ou zoom aberto a aparição não se perde. Fica guardada (uma só) e sai pouco depois de a
  // janela fechar; o servidor só é chamado nessa hora. Se a janela abre com um Pokémon na tela, o relógio dele para.
  let wpHeldSpawn = false;
  let wpOverlayTimer = null;
  function wpWatchOverlay() {
    if (wpOverlayTimer) return;
    wpOverlayTimer = setInterval(() => {
      const open = wpPageOverlayOpen();
      if (wpActiveEl) wpSyncClock();
      if (open) return;
      if (wpHeldSpawn) { wpHeldSpawn = false; setTimeout(() => wpSpawn(1), 1200); }
      if (!wpActiveEl) { clearInterval(wpOverlayTimer); wpOverlayTimer = null; }
    }, 500);
  }
  // Devolve o que aconteceu ('ok', 'cedo', 'guardado'...): só o botão "Chamar meu primeiro Pokémon" usa.
  async function wpSpawn(chance) {
    if (!wpEnabled) return 'desligado'; // minigame desligado pelo usuário
    if (wpAuthOpen()) return 'login'; // tela de login aberta
    if (wpActiveEl || wpSpawnPending) return 'na_tela'; // só 1 por vez na tela
    if (wpPageOverlayOpen()) { // folha/zoom aberto no Fichário, Sleeves, Moedas ou Decks
      if (Math.random() > chance) return 'nada';
      wpHeldSpawn = true; wpWatchOverlay();
      return 'guardado';
    }
    // 15/10/2026: aba em segundo plano (PC com o site aberto em outra aba)
    // — antes o Pokémon nascia e sumia em 8s sem ninguém ver. Guarda o
    // spawn pra quando a pessoa voltar pra aba.
    if (document.hidden) { wpPendingSpawn = true; return; }
    if (document.querySelector('.ws-backdrop')) return 'solo'; // modo solo aberto por cima: ninguém veria a aparição
    if (Math.random() > chance) return 'nada';

    let mon, spawnId = null;
    if (wpHasClient() && wpUid()) {
      wpSpawnPending = true;
      try {
        const { data, error } = await wpRpcSpawn();
        // avaliação 23/12/2026: o servidor exige 90 s entre aparições. Se uma troca de aba pedir antes disso, a aparição
        // não se perde: fica guardada e sai quando o servidor deixar (retry_in). Teto do dia ou erro: não aparece.
        if (!error && data && !data.ok && data.reason === 'muito_cedo' && data.retry_in) { wpDeferSpawn(data.retry_in); return 'cedo:' + data.retry_in; }
        if (error || !data || !data.ok) return 'erro';
        if (data.event_gift) wpReceiveEventGift(data.event_gift); // vale mesmo se o Pokémon não chegar a ser mostrado
        if (data.spare_ball) wpReceiveSpareBall(data.spare_ball); // 23/12/2026 (R2): estava sem nenhuma bola
        mon = WP_KANTO151.find(m => m.s === data.slug);
        if (mon && data.shiny) mon = { ...mon, shiny: true }; // 23/12/2026: cópia, para não marcar a espécie inteira
        if (mon && data.first) mon = { ...mon, first: true }; // lote 1: primeira captura garantida
        spawnId = data.spawn_id;
      } catch (e) { return 'erro'; }
      finally { wpSpawnPending = false; }
      if (!mon || !wpEnabled || wpActiveEl || document.hidden) return 'erro'; // a tela mudou enquanto esperava: o spawn vence sozinho
    } else {
      mon = wpPickMon();
      // lote 1: visitante que nunca capturou também tem a primeira garantida (só neste aparelho)
      const firstSlug = WP_FIRST_SLUGS[Math.floor(Math.random() * WP_FIRST_SLUGS.length)];
      if (wpIsNewcomer()) mon = { ...WP_KANTO151.find(m => m.s === firstSlug), first: true };
      wpMetric('apareceu');
      // 23/12/2026 (R2): visitante sem nenhuma bola ganha 1 Poké Ball junto com a aparição (mesmo teto diário)
      const total = WP_BALL_ORDER.reduce((s, t) => s + (wpBalls[t] || 0), 0);
      if (total === 0 && (mon.first || wpDailyBallsCount() < WP_DAILY_BALL_CAP)) {
        wpGrantLocalBall('pokeball', 1, 'para não ficar sem bola');
        wpDailyBallsIncrement();
      }
    }
    wpActiveSpawnId = spawnId;
    const corner = mon.first ? 'wp-bl' : WP_CORNERS[Math.floor(Math.random() * WP_CORNERS.length)]; // o primeiro fica longe do botão do jogo

    const el = document.createElement('div');
    el.className = `wp-spawn ${corner}${mon.shiny ? ' wp-spawn-shiny' : ''}`;
    el.innerHTML = `${mon.shiny ? wpShinyAuraHtml() : wpAuraHtml(mon.r)}${wpMonImg(mon.d, mon.shiny, 'alt="" decoding="async"')}`;
    el.title = '???';
    // 17/10/2026: acessível por teclado (Enter/Espaço) e sem entregar o nome no alt ("???" é parte do jogo)
    el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.setAttribute('data-wp-kb', '1');
    el.setAttribute('aria-label', mon.shiny ? 'Um Pokémon selvagem brilhante (shiny) apareceu. Pressione Enter para tentar capturar.' : 'Um Pokémon selvagem apareceu. Pressione Enter para tentar capturar.');
    document.body.appendChild(el);
    wpActiveEl = el;
    wpActiveMon = mon;

    requestAnimationFrame(() => { el.classList.add('wp-in', 'wp-peek'); });
    wpSoundSpawn();

    // foge sozinho se o mouse chegar perto sem clicar (só pra rara+)
    if (mon.r !== 'comum') {
      el.addEventListener('mouseenter', () => {
        if (el !== wpActiveEl) return;
        el.classList.remove('wp-peek');
        el.classList.add('wp-shy');
      }, { once: true });
    }

    wpSpawnedAt = Date.now();
    wpTimeLeftMs = null;
    wpArmDespawn(el, mon.first ? WP_FIRST_LIFETIME_MS : wpLifetimeMs() + (mon.shiny ? WP_SHINY_EXTRA_MS : 0));
    wpSyncClock(); // se uma janela do jogo está aberta por cima, o relógio já nasce parado
    if (mon.shiny) wpToastRaw('sparkle', 'Um Pokémon <b>shiny</b> apareceu! Ele brilha e fica um pouco mais na tela.', true);
    wpMaybeShowIntro();

    el.addEventListener('click', (ev) => {
      wpOpenBallPicker(ev, mon, el);
    });
    wpWatchOverlay();
    return 'ok';
  }

  // Botão "Chamar meu primeiro Pokémon" (lote 1): chama na hora, sem esperar o relógio
  async function wpCallFirst(backdrop) {
    if (!wpEnabled) wpSetEnabled(true);
    if (backdrop) wpCloseModal(backdrop);
    const r = String(await wpSpawn(1) || '');
    if (r === 'ok') return;
    if (r === 'na_tela') wpToastRaw('paw', wpActiveEl ? 'Já tem um Pokémon na tela. Toque nele!' : 'Ele já está chegando.', true);
    else if (r.startsWith('cedo:')) wpToastRaw('paw', `Quase! Ele chega em ${r.slice(5)} segundos.`, true);
    else if (r === 'guardado') wpToastRaw('paw', 'Ele aparece assim que você fechar a janela aberta.', true);
    else wpToastRaw('alert', 'Não deu para chamar agora. Tente de novo daqui a pouco.', false);
  }

  // ── Relógio da aparição ─────────────────────────────────────
  function wpArmDespawn(el, ms) {
    clearTimeout(wpActiveTimeoutId);
    const wait = Math.max(0, Math.min(ms, wpSpawnedAt + (wpActiveMon && wpActiveMon.first ? WP_FIRST_MAX_VISIBLE_MS : WP_MAX_VISIBLE_MS) - Date.now()));
    wpDeadline = Date.now() + wait;
    wpActiveTimeoutId = setTimeout(() => wpDespawn(el), wait);
  }

  // Chamar sempre que o seletor de bola ou uma janela do jogo abrir ou fechar: com algum aberto, o relógio normal
  // para e vale o tempo de escolha; com tudo fechado, volta o que faltava.
  function wpSyncClock() {
    const el = wpActiveEl;
    if (!el) return;
    if (wpAim) return; // item 15: com o anel na tela o relógio normal fica parado (o anel tem o próprio prazo)
    const overlay = wpPageOverlayOpen();
    const busy = !!(wpPicker || overlay || document.querySelector('.wp-modal-backdrop'));
    if (busy && wpTimeLeftMs === null) {
      wpTimeLeftMs = wpDeadline - Date.now();
      wpArmDespawn(el, overlay ? WP_FIRST_MAX_VISIBLE_MS : WP_PICK_MS); // janela da página por cima: espera até o teto
    } else if (!busy && wpTimeLeftMs !== null) {
      const left = wpTimeLeftMs;
      wpTimeLeftMs = null;
      wpArmDespawn(el, Math.max(WP_MIN_RESUME_MS, left));
    }
  }

  function wpDespawn(el) {
    if (!el || el !== wpActiveEl) return;
    const choosing = !!(wpPicker || wpAim);
    if (wpPageOverlayOpen()) { wpHeldSpawn = true; wpWatchOverlay(); } // venceu escondido atrás de uma janela: guarda outro
    clearTimeout(wpActiveTimeoutId);
    el.classList.remove('wp-in', 'wp-peek', 'wp-shy');
    setTimeout(() => { el.remove(); }, 400);
    wpActiveEl = null;
    wpActiveMon = null;
    wpCloseAim();
    wpClosePicker();
    // só avisa quem estava escolhendo a bola — quem ignorou o Pokémon não é incomodado
    if (choosing) wpToastRaw('wind', 'O Pokémon foi embora antes da bola. Sua bola não foi gasta.', false);
  }

  // 24/12/2026 (André, print do celular): o seletor e o cartão do anel abrem ACIMA do Pokémon. No canto de cima
  // (wp-tl, top 90px) não cabia: o cartão do anel (~230px) ficava com o anel fora da tela e só a dica aparecia.
  // Depois de pôr na tela, se passar do topo vai para baixo do Pokémon; se passar das bordas, encosta a 8px.
  function wpFitBox(box, rect) {
    let r = box.getBoundingClientRect();
    if (r.top < 8) {
      box.style.bottom = '';
      box.style.top = `${Math.max(8, Math.min(window.innerHeight - r.height - 8, rect.bottom + 10))}px`;
      r = box.getBoundingClientRect();
    }
    if (r.right > window.innerWidth - 8) { box.style.left = ''; box.style.right = '8px'; r = box.getBoundingClientRect(); }
    if (r.left < 8) { box.style.right = ''; box.style.left = '8px'; }
  }

  // ── Seletor de pokébola ─────────────────────────────────────
  function wpClosePicker() {
    if (!wpPicker) return;
    document.removeEventListener('click', wpPicker.onDoc);
    wpPicker.box.remove();
    wpPicker = null;
    wpSyncClock();
  }

  function wpOpenBallPicker(ev, mon, el) {
    if (el !== wpActiveEl) return; // já foi embora ou a bola já está no ar
    wpCloseIntro();
    if (wpPicker) return; // já está aberto

    const totalBalls = WP_BALL_ORDER.reduce((s, t) => s + (wpBalls[t] || 0), 0);
    if (totalBalls === 0) {
      wpToastRaw('bag', 'Sem pokébolas por hoje! Você ganha 1 Great Ball no primeiro acesso do dia e até 10 Poké Balls usando o site.', false);
      return;
    }

    if (!mon._tocou) { mon._tocou = true; wpMetric('tocou'); }
    const rect = el.getBoundingClientRect();
    const picker = document.createElement('div');
    picker.className = 'wp-ballpicker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', `Escolha a bola · Pokémon ${WP_RARITY_META[mon.r] ? WP_RARITY_META[mon.r].label.toLowerCase() : ''}`);
    const isLeft = rect.left < window.innerWidth / 2;
    picker.style.bottom = `${window.innerHeight - rect.top + 10}px`;
    if (isLeft) picker.style.left = `${Math.max(8, rect.left)}px`;
    else picker.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;

    // 23/12/2026 (avaliação 9.1 item 1): com 20/20, avisa antes do arremesso numa rara ou melhor
    const fullNote = (wpHasClient() && wpUid() && wpBackpackLoaded && wpBackpack.length >= wpBackpackCap && mon.r !== 'comum')
      ? `<div class="wp-ball-note" role="note">${wpIco('bag', 14)} Sua mochila está cheia. Se capturar, escolha quem sai.</div>` : '';
    if (fullNote) picker.classList.add('wp-ballpicker-note');
    picker.innerHTML = fullNote + WP_BALL_ORDER.map(tier => {
      const qty = wpBalls[tier] || 0;
      const disabled = qty <= 0;
      // 23/12/2026 (R3): nome e chance contra a raridade deste Pokémon (a aura já mostra a raridade)
      const pct = mon.first ? 100 : Math.round(((WP_CATCH_RATES[tier] || {})[mon.r] || 0) * 100);
      return `<div class="wp-ball-btn ${disabled ? 'wp-ball-disabled' : ''}" data-tier="${tier}" role="button" tabindex="${disabled ? '-1' : '0'}" data-wp-kb="1" aria-disabled="${disabled}" aria-label="${WP_BALL_META[tier].label}: ${pct}% de chance, você tem ${qty}">
        ${wpBallIconHtml(tier, 24)}
        <span class="wp-ball-name">${WP_BALL_META[tier].label}</span>
        <span class="wp-ball-pct">${pct}%</span>
        <span class="wp-ball-qty">x${qty}</span>
      </div>`;
    }).join('');
    document.body.appendChild(picker);
    wpFitBox(picker, rect);

    // clique fora fecha o seletor (e o relógio volta); clicar de novo no próprio Pokémon não fecha
    const onDoc = (e) => { if (!picker.contains(e.target) && !el.contains(e.target)) wpClosePicker(); };
    wpPicker = { box: picker, onDoc };
    wpSyncClock();
    setTimeout(() => { if (wpPicker && wpPicker.box === picker) document.addEventListener('click', onDoc); }, 0);

    picker.querySelectorAll('.wp-ball-btn:not(.wp-ball-disabled)').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        wpStartAim(btn.dataset.tier, mon, el);
      });
    });
  }

  // ── Anel da captura (item 15) ───────────────────────────────
  // O cartão do anel abre no lugar do seletor, com uma cópia do Pokémon no meio. Tocar em qualquer lugar da tela
  // (ou Espaço/Enter) lança; o X (ou Esc) desiste sem gastar a bola. O tempo do toque é medido pelo relógio
  // (performance.now), não pela animação, então um quadro atrasado não muda o resultado.
  function wpStartAim(tier, mon, el) {
    if (el !== wpActiveEl || mon !== wpActiveMon || wpAim) return;
    if (tier === 'masterball' || wpReducedMotion()) {
      wpClosePicker();
      wpThrowBall(tier, mon, el, tier === 'masterball' ? 0 : WP_RING_REDUCED_SKILL);
      return;
    }
    const pos = wpPicker ? { bottom: wpPicker.box.style.bottom, top: wpPicker.box.style.top, left: wpPicker.box.style.left, right: wpPicker.box.style.right } : null;

    const catcher = document.createElement('div');
    catcher.className = 'wp-aim-catch';
    const card = document.createElement('div');
    card.className = 'wp-aim';
    card.setAttribute('role', 'dialog');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Mira da ${WP_BALL_META[tier].label}. O anel encolhe: pressione Espaço ou Enter para lançar. No centro, Ótimo (chance 25% maior); na faixa do meio, Bom (12% maior). Esc desiste sem gastar a bola.`);
    card.innerHTML = `
      <button type="button" class="wp-aim-x" aria-label="Desistir sem gastar a bola">${wpIco('x', 16)}</button>
      <div class="wp-aim-stage" aria-hidden="true">
        <span class="wp-aim-z1"></span><span class="wp-aim-z2"></span>
        ${wpMonImg(mon.d, mon.shiny, 'alt="" decoding="async"')}
        <span class="wp-aim-ring"></span>
      </div>
      <div class="wp-aim-hint">${wpBallIconHtml(tier, 16)} ${mon.first ? 'Toque para lançar!' : 'Toque com o anel no centro'}</div>`;
    const elRect = el.getBoundingClientRect();
    if (pos) {
      if (pos.top) card.style.top = pos.top; else card.style.bottom = pos.bottom;
      if (pos.left) card.style.left = pos.left; else card.style.right = pos.right;
    } else {
      card.style.bottom = `${window.innerHeight - elRect.top + 10}px`;
      card.style.left = `${Math.max(8, elRect.left)}px`;
    }
    document.body.appendChild(catcher);
    document.body.appendChild(card);
    wpFitBox(card, elRect); // o cartão é mais alto que o seletor: confere de novo

    const ring = card.querySelector('.wp-aim-ring');
    const t0 = performance.now();
    const sizeAt = (now) => 1 - (((now - t0) % WP_RING_CYCLE_MS) / WP_RING_CYCLE_MS) * (1 - WP_RING_MIN);
    const draw = () => {
      if (!wpAim || wpAim.card !== card) return;
      const size = sizeAt(performance.now());
      ring.style.transform = `scale(${size.toFixed(3)})`;
      ring.dataset.zone = String(wpRingSkillFor(size));
      wpAim.raf = requestAnimationFrame(draw);
    };

    const release = (e) => {
      if (!wpAim || wpAim.card !== card || wpAim.done) return;
      if (e && e.target && e.target.closest && e.target.closest('.wp-aim-x')) return;
      if (e && typeof e.button === 'number' && e.type === 'pointerdown' && e.button !== 0) return; // só o botão principal
      if (e && e.preventDefault) e.preventDefault();
      const now = performance.now();
      if (now - t0 < 200) return; // o mesmo toque/tecla que escolheu a bola não conta
      const skill = wpRingSkillFor(sizeAt(now));
      wpAim.done = true;
      wpCloseAim();
      if (!mon.first) wpSkillPop(el, skill); // na captura garantida o bônus não muda nada
      wpThrowBall(tier, mon, el, skill);
    };
    const cancel = () => {
      if (!wpAim || wpAim.card !== card || wpAim.done) return;
      wpCloseAim();
      wpSyncClock(); // volta o relógio normal do Pokémon (com o que faltava)
    };
    const onKey = (e) => {
      if (!wpAim || wpAim.card !== card) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.wp-aim-x')) return; // Enter no X = desistir
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) release(e);
    };
    catcher.addEventListener('pointerdown', release);
    card.addEventListener('pointerdown', release);
    card.querySelector('.wp-aim-x').addEventListener('click', (e) => { e.stopPropagation(); cancel(); });
    document.addEventListener('keydown', onKey, true);

    // o anel tem prazo próprio: sem toque, o Pokémon vai embora e a bola não é gasta (nunca passa do prazo do servidor)
    clearTimeout(wpActiveTimeoutId);
    const aimMs = Math.max(3000, Math.min(WP_AIM_MS, wpSpawnedAt + (mon.first ? WP_FIRST_AIM_SAFE_MS : WP_AIM_SAFE_MS) - Date.now()));
    const timer = setTimeout(() => { if (wpAim && wpAim.card === card && !wpAim.done) wpDespawn(el); }, aimMs);

    wpAim = { catcher, card, raf: 0, timer, onKey, done: false };
    wpClosePicker(); // com wpAim já marcado, o relógio segue parado
    el.classList.remove('wp-peek', 'wp-shy');
    wpAim.raf = requestAnimationFrame(draw);
    try { card.focus({ preventScroll: true }); } catch (e) { /* foco é só para o teclado */ }
  }

  function wpCloseAim() {
    if (!wpAim) return;
    const a = wpAim;
    wpAim = null;
    cancelAnimationFrame(a.raf);
    clearTimeout(a.timer);
    document.removeEventListener('keydown', a.onKey, true);
    a.card.remove();
    // a camada que pega o toque fica mais um instante: o "click" que vem depois do toque não cai no site embaixo
    a.catcher.style.pointerEvents = 'auto';
    a.catcher.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
    setTimeout(() => a.catcher.remove(), 400);
  }

  function wpSkillPop(el, skill) {
    const meta = WP_SKILL_META[skill];
    if (!meta || !meta.label) return;
    const rect = el.getBoundingClientRect();
    const pop = document.createElement('div');
    pop.className = `wp-skill-pop wp-skill-${skill}`;
    pop.setAttribute('role', 'status'); pop.setAttribute('aria-live', 'polite');
    pop.textContent = `${meta.label} +${Math.round(meta.bonus * 100)}%`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 120, rect.left + rect.width / 2 - 50))}px`;
    pop.style.top = `${Math.max(8, rect.top - 28)}px`;
    document.body.appendChild(pop);
    setTimeout(() => pop.remove(), 1100);
  }

  // ── Arremesso + suspense (treme e resolve) ──────────────────
  // MIGRAÇÃO 23/08/2026: quem decide se capturou não é mais o
  // Math.random() daqui do client — é o servidor (RPC
  // catch_wild_pokemon, ver xp_events_migration_23ago2026.sql). Isso
  // fecha o mesmo buraco que o comentário do topo deste arquivo (e do
  // wild_pokemon_setup.sql) já avisava: sem isso, dava pra abrir o
  // console e forçar sucesso/XP à vontade. O client só toca a
  // animação de suspense (bola tremendo) — o resultado que ela revela
  // no fim já veio pronto do banco. A RPC também é quem debita a
  // pokébola agora (não mais escrita direta em wild_balls daqui).
  let wpThrowing = false; // bola no ar: o saldo que chega de outra consulta não pisa no desconto da tela
  function wpThrowBall(tier, mon, el, skill) {
    if (el !== wpActiveEl || mon !== wpActiveMon) return; // já sumiu/mudou
    skill = (tier !== 'masterball' && (skill === 1 || skill === 2)) ? skill : 0; // item 15: 0 normal, 1 Bom, 2 Ótimo
    clearTimeout(wpActiveTimeoutId);
    const spawnId = wpActiveSpawnId; wpActiveSpawnId = null;
    wpActiveEl = null; // trava novo spawn enquanto resolve

    // Feedback visual otimista (bola sumindo do inventário) — o saldo
    // real e definitivo vem no retorno da RPC, mais abaixo.
    wpThrowing = true;
    wpBalls[tier] = Math.max(0, (wpBalls[tier] || 0) - 1);
    wpUpdateBadge();
    wpSoundBall();

    const rect = el.getBoundingClientRect();
    const ballEl = document.createElement('div');
    ballEl.className = 'wp-thrown-ball';
    // 28/12/2026 (lote 1): a bola vem girando do lado de dentro da tela até o Pokémon ("reduzir movimento": já nasce nele)
    ballEl.innerHTML = wpBallIconHtml(tier, 28);
    const toX = rect.left + rect.width / 2 - 16, toY = rect.top + rect.height / 2 - 8;
    const still = wpReducedMotion();
    ballEl.style.left = `${still ? toX : toX + (toX < window.innerWidth / 2 ? 150 : -150)}px`;
    ballEl.style.top = `${still ? toY : Math.min(window.innerHeight - 40, toY + 60)}px`;
    document.body.appendChild(ballEl);
    void ballEl.offsetWidth; // fixa o ponto de partida antes de mover
    ballEl.style.left = `${toX}px`;
    ballEl.style.top = `${toY}px`;

    // Dispara a RPC já de cara (em paralelo com a animação de
    // suspense) — na maioria das vezes a resposta já está pronta
    // quando os tremores acabam. Sem login (visitante) ou sem client,
    // cai num sorteio local só decorativo — não persiste nada, não dá XP.
    let resultPromise;
    if (wpHasClient() && wpUid()) {
      const args = { p_pokemon_slug: mon.s, p_dex: mon.d, p_rarity: mon.r, p_tier: tier, p_spawn_id: spawnId };
      if (skill) args.p_skill = skill; // item 15: só manda quando há bônus
      resultPromise = sbClient.rpc('catch_wild_pokemon', args).then(res => {
        // banco ainda sem o item 15 (função sem p_skill): lança de novo sem o bônus em vez de perder o arremesso
        if (skill && res.error && (res.error.code === 'PGRST202' || /p_skill/.test(res.error.message || ''))) {
          console.warn('[wp] catch_wild_pokemon sem p_skill no servidor; lançando sem o bônus do anel');
          return sbClient.rpc('catch_wild_pokemon', { p_pokemon_slug: mon.s, p_dex: mon.d, p_rarity: mon.r, p_tier: tier, p_spawn_id: spawnId });
        }
        return res;
      }).then(({ data, error }) => {
        if (error) { console.warn('[wp] catch_wild_pokemon falhou:', error.message); return { error: error.message, code: error.code }; }
        return data; // { success, balls, count, total_xp, level }
      }).catch(e => {
        console.warn('[wp] catch_wild_pokemon — falha de conexão:', e);
        return { error: 'conexão' };
      });
    } else {
      const chance = mon.first ? 1 : wpSkillChance(tier, mon.r, skill);
      const success = Math.random() < chance;
      wpMetric('arremessou'); if (success) wpMetric('capturou');
      resultPromise = Promise.resolve({ success, balls: null });
    }

    const wobbles = tier === 'masterball' ? 1 : WP_BALL_META[tier].wobbles;

    el.classList.remove('wp-peek', 'wp-shy');

    let i = 0;
    const wobbleStep = () => {
      i++;
      ballEl.classList.remove('wp-wobble');
      void ballEl.offsetWidth; // reflow pra reiniciar a animação
      ballEl.classList.add('wp-wobble');
      wpSoundWobble();
      if (i < wobbles) {
        setTimeout(wobbleStep, 420);
      } else {
        setTimeout(async () => {
          const result = await resultPromise;
          wpResolveCatch(result, mon, el, ballEl, tier);
        }, 420);
      }
    };
    setTimeout(wobbleStep, 500);
  }

  // Avaliação 23/12/2026 (item 11): depois de um erro na captura, o saldo e a coleção vêm do banco (o que está lá manda).
  // quiet = o servidor já disse o motivo; só corrige a tela. Sem quiet, conta se a bola foi gasta e se o Pokémon ficou.
  async function wpRecheckAfterCatchError(mon, tier, prevBall, prevCount, quiet) {
    if (!wpHasClient() || !wpUid()) return false;
    let ok = false;
    try {
      const [catchesRes, ballsRes] = await Promise.all([
        sbClient.from('wild_catches').select('pokemon_slug,count,first_caught_at,shiny_count').eq('user_id', wpUid()),
        sbClient.from('wild_balls').select('pokeball,greatball,ultraball,masterball').eq('user_id', wpUid()).maybeSingle(),
      ]);
      if (!catchesRes.error && catchesRes.data && !ballsRes.error && ballsRes.data) {
        const cloud = {};
        catchesRes.data.forEach(row => { cloud[row.pokemon_slug] = { count: row.count, firstCaughtAt: new Date(row.first_caught_at).getTime() }; });
        wpCatches = cloud;
        wpSaveCatches();
        wpBalls = {
          pokeball: ballsRes.data.pokeball || 0, greatball: ballsRes.data.greatball || 0,
          ultraball: ballsRes.data.ultraball || 0, masterball: ballsRes.data.masterball || 0,
        };
        wpSaveBalls();
        wpUpdateBadge();
        ok = true;
      }
    } catch (e) { console.warn('[wp] conferência depois do erro na captura falhou:', e); }
    if (quiet) return ok;
    if (!ok) {
      // sem conexão nem para conferir: a tela volta a mostrar a bola, e o saldo real chega no próximo carregamento
      wpBalls[tier] = prevBall;
      wpUpdateBadge();
      wpToastRaw('alert', 'Ainda sem conexão. Seu saldo e sua coleção serão conferidos quando a página carregar de novo.', false);
      return false;
    }
    const caught = ((wpCatches[mon.s] && wpCatches[mon.s].count) || 0) > prevCount;
    const spent = (wpBalls[tier] || 0) < prevBall;
    if (caught) {
      wpFetchBackpack();
      wpMissionsAfterAction();
      if (typeof xpFetchAll === 'function') xpFetchAll().then(() => { if (typeof xpRenderBadge === 'function' && typeof currentUser !== 'undefined') xpRenderBadge(currentUser); });
      wpToastRaw('check', `A captura tinha dado certo: ${esc(mon.n)} está na sua coleção.`, true);
    } else if (spent) {
      wpToastRaw('wind', `O arremesso chegou ao servidor: a ${WP_BALL_META[tier].label} foi gasta e ${esc(mon.n)} fugiu.`, false);
    } else {
      wpToastRaw('check', 'O arremesso não chegou ao servidor. Sua bola não foi gasta.', true);
    }
    return true;
  }

  function wpResolveCatch(result, mon, el, ballEl, tier) {
    ballEl.remove();
    wpThrowing = false;

    if (result.error) {
      // 27/11/2026: o Pokémon sai da tela. Antes ficava parado, sem responder: este arremesso já era a vez dele.
      el.classList.add('wp-fled');
      setTimeout(() => el.remove(), 550);
      const prevBall = (wpBalls[tier] || 0) + 1; // antes do desconto otimista
      const prevCount = (wpCatches[mon.s] && wpCatches[mon.s].count) || 0;
      if (result.code === 'P0001') {
        // O servidor recusou com um motivo (limite, intervalo, aparição vencida): nada foi gravado e a bola não foi gasta.
        wpBalls[tier] = prevBall;
        wpUpdateBadge();
        wpToastRaw('alert', `${esc(result.error)} (sua bola não foi gasta)`, false);
        wpRecheckAfterCatchError(mon, tier, prevBall, prevCount, true); // confere em silêncio
      } else {
        // Avaliação 23/12/2026: sem resposta (rede caiu) a captura pode ter sido gravada antes de a resposta se perder.
        // Em vez de devolver a bola na tela às cegas, relê o saldo e a coleção no servidor e conta o que aconteceu.
        wpToastRaw('alert', 'Não deu pra confirmar a captura agora. Conferindo com o servidor…', false);
        wpRecheckAfterCatchError(mon, tier, prevBall, prevCount, false);
      }
      if (!wpActiveEl) wpActiveMon = null; // outro pode ter aparecido enquanto a resposta não vinha
      return;
    }

    // Saldo real de bolas, direto do servidor (substitui o otimista).
    if (result.balls) {
      // 27/11/2026: se o saldo veio maior, foi uma conquista desta captura que pagou bola — avisa (depois do toast dela)
      const gains = WP_BALL_ORDER.map(t => [t, (result.balls[t] || 0) - (wpBalls[t] || 0) - wpMissionBalls(result.missions_done, t)]).filter(x => x[1] > 0);
      wpBalls = result.balls;
      wpSaveBalls();
      if (gains.length) setTimeout(() => wpToastRaw('gift', `Bolas novas: ${gains.map(([t, n]) => `+${n} ${WP_BALL_META[t].label}`).join(', ')}`, true), 2400);
    }
    wpUpdateBadge();

    if (result.success) {
      wpCatches[mon.s] = wpCatches[mon.s] || { count: 0 };
      wpCatches[mon.s].count = result.count || (wpCatches[mon.s].count + 1);
      wpCatches[mon.s].firstCaughtAt = wpCatches[mon.s].firstCaughtAt || Date.now();
      if (result.shiny) wpCatches[mon.s].shiny = result.shiny_count || ((wpCatches[mon.s].shiny || 0) + 1);
      wpSaveCatches();

      // Convite pra criar conta, uma vez, no 1º comum que o visitante guarda neste aparelho
      if (!(wpHasClient() && wpUid()) && mon.r === 'comum' && wpDeviceNeverSynced() && !wpLoadJSON(WP_STORAGE_GUEST_TIP, false)) {
        wpSaveJSON(WP_STORAGE_GUEST_TIP, true);
        setTimeout(() => wpToastRaw('save', 'Crie sua conta neste aparelho pra guardar: até 10 Pokémon comuns vão junto.', true), 3900);
      }

      // Mochila — o indivíduo já rolado/persistido volta pronto no
      // mesmo retorno da RPC (ver wild_backpack_setup.sql); só
      // atualiza o cache local, sem rolar nem inserir nada daqui.
      if (result.backpack_entry) {
        wpBackpack.unshift({
          id: result.backpack_entry.id, pokemon_slug: mon.s, dex: mon.d, rarity: mon.r,
          hp: result.backpack_entry.hp, atk: result.backpack_entry.atk, def: result.backpack_entry.def,
          spd: result.backpack_entry.spd, crit: result.backpack_entry.crit,
          exceptional: result.backpack_entry.exceptional, shiny: !!(result.backpack_entry.shiny || result.shiny), nickname: null, caught_at: new Date().toISOString(),
        });
        wpBackpackLoaded = true;
      }
      if (typeof result.backpack_cap === 'number') wpBackpackCap = result.backpack_cap;
      if (typeof result.candies === 'number') wpCandies = result.candies;
      if (!result.shiny) wpCandyGainedToast(result.candy_gained || 0); // o do shiny vai no aviso da captura
      wpMissionsAfterAction();
      wpUpdateBadge();

      // 17/10/2026: média mínima pessoal — o indivíduo que ficou ABAIXO do mínimo não fica na mochila: é liberado já.
      // (O servidor já o gravou; o release_wild_pokemon logo abaixo o apaga. Se a liberação falhar, ele fica na
      // mochila marcado como abaixo do mínimo e dá pra liberar pelo botão da barra.)
      const wpBelowNow = (result.backpack_entry && wpMinAvg() !== null && wpBackpack[0] && wpBelowMin(wpBackpack[0])) ? wpBackpack[0] : null;
      if (wpBelowNow) wpReleaseBackpack(wpBelowNow.id).then(r => { if (r) wpCandyGainedToast(r.candy_gained || 0); });

      el.classList.add('wp-caught');
      setTimeout(() => el.remove(), 500);
      wpSoundCatch();
      if (wpBelowNow) {
        wpToastRaw('sliders', `${mon.n} (média ${wpStatAvg(wpBelowNow)}) ficou abaixo do seu mínimo de ${wpMinAvg()} — voltou pra natureza. Conta na Pokédex e deu XP.`, true);
      } else if (result.shiny) {
        wpToastRaw('sparkle', `SHINY! Você pegou ${mon.n} brilhante${result.backpack_entry && result.backpack_entry.exceptional ? ', e é Espécime Perfeito' : ''}! +1 doce (agora tem ${wpCandies}).`, true);
      } else if (result.backpack_entry && result.backpack_entry.exceptional) {
        wpToastRaw('gem', `Espécime PERFEITO! ${mon.n} nasceu com sorte rara (5% melhores) — abra a mochila pra ver.`, true);
      } else {
        wpToastCatch(mon, true, null, result.backpack_entry);
      }
      // 23/12/2026 (item 6): limite real de 20. Com a mochila cheia, a captura vai para a Pokédex e dá XP,
      // mas o indivíduo não fica guardado (backpack_skipped).
      // 23/12/2026 (avaliação 9.1 item 1): mochila cheia — o novo espera numa vaga do servidor e o jogador escolhe quem sai
      if (result.backpack_pending) {
        wpSetPending(result.backpack_pending);
        const pAvg = wpStatAvg(result.backpack_pending);
        if (wpMinAvg() !== null && pAvg < wpMinAvg() && !result.backpack_pending.shiny) wpPendingAutoDiscard(mon.n, pAvg);
        else setTimeout(() => wpOpenPendingChooser(), 1300);
      } else if (result.backpack_skipped) {
        setTimeout(() => wpToastRaw('bag', `Mochila cheia (${result.backpack_count}/${result.backpack_cap}): ${mon.n} entrou na Pokédex, mas não coube na mochila. Libere algum para guardar os próximos.`, false), 1600);
      } else if (result.backpack_full && !wpBelowNow) {
        setTimeout(() => wpToastRaw('bag', `Mochila cheia (${result.backpack_count}/${result.backpack_cap}). Libere algum para guardar as próximas capturas.`, false), 1600);
      }

      // Reflete XP/nível/conquistas novas no painel do Dashboard e no
      // badge do header, do mesmo jeito que toggleSlot() já faz hoje
      // pro Fichário — xp_system.js carrega antes deste arquivo
      // (ver index.html), então essas funções já existem em window.
      if (typeof xpFetchAll === 'function') {
        xpFetchAll().then(() => {
          if (typeof xpRenderBadge === 'function' && typeof currentUser !== 'undefined') xpRenderBadge(currentUser);
          if (document.getElementById('dash')?.classList.contains('active') && typeof xpRenderDashPanel === 'function') xpRenderDashPanel();
        });
      }
    } else {
      el.classList.add('wp-fled');
      setTimeout(() => el.remove(), 550);
      wpSoundFlee();
      wpToastCatch(mon, false, tier);
    }
    // 27/11/2026: zerar sempre deixava surdo à bola um Pokémon que nascesse durante o arremesso anterior
    if (!wpActiveEl) wpActiveMon = null;
  }

  // ── Toasts ───────────────────────────────────────────────────
  function wpToastRaw(emoji, text, success) {
    const el = document.createElement('div');
    el.className = `wp-toast ${success === false ? 'wp-fail' : ''}`;
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    // avaliação 23/12/2026: aceita também o HTML de um ícone pronto (wpBallIconHtml), não só o nome do ícone
    const icon = (typeof emoji === 'string' && emoji.trim().charAt(0) === '<') ? emoji
      : wpIco(WP_ICO[emoji] ? emoji : (success === false ? 'alert' : 'check'), 22);
    el.innerHTML = `<span class="wp-toast-ic">${icon}</span><span>${text}</span>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('wp-show'));
    setTimeout(() => { el.classList.remove('wp-show'); setTimeout(() => el.remove(), 350); }, 3400);
  }

  function wpToastCatch(mon, success, tier, entry) {
    const meta = WP_RARITY_META[mon.r];
    const el = document.createElement('div');
    el.className = `wp-toast ${success ? '' : 'wp-fail'}`;
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    if (success) {
      const isNew = wpCatches[mon.s].count === 1;
      // Média dos 5 stats no próprio toast (04/09/2026, pedido do Eduardo) —
      // só aparece quando o backpack_entry veio junto (sempre vem numa
      // captura normal; guard aqui é só defensivo).
      const avgHtml = entry ? ` <span class="wp-toast-avg">Média ${wpStatAvg(entry)}</span>` : '';
      el.innerHTML = `${wpMonImg(mon.d, mon.shiny)}<span>${isNew ? 'Você pegou!!!' : 'De novo!'} <b style="color:${meta.color}">${mon.n}</b> · ${meta.label}${avgHtml}<span class="wp-toast-cards">${window.wpKanto ? window.wpKanto.cardsLine(mon) : wpCardsLinkHtml(mon)}</span></span>`;
      el.classList.add('wp-toast-link');
    } else {
      el.innerHTML = `${wpMonImg(mon.d, mon.shiny)}<span><b>${mon.n}</b>${mon.shiny ? ' shiny' : ''} fugiu com a ${WP_BALL_META[tier].label}! Foi por pouco.</span>`;
    }
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('wp-show'));
    // com link, fica um pouco mais para dar tempo de tocar; o mouse em cima segura
    const end = () => { if (el.matches(':hover, :focus-within')) { setTimeout(end, 1500); return; } el.classList.remove('wp-show'); setTimeout(() => el.remove(), 350); };
    setTimeout(end, success ? 6500 : 3600);
  }

  // Kit do evento (E2): o servidor dá na primeira aparição de cada evento, uma vez por conta.
  function wpReceiveEventGift(gift) {
    if (!gift || !WP_BALL_META[gift.tier]) return;
    if (gift.balls) { wpBalls = gift.balls; wpSaveBalls(); wpUpdateBadge(); }
    wpToastRaw(wpBallIconHtml(gift.tier, 22), `Kit do evento: +${gift.qty} ${WP_BALL_META[gift.tier].label}`, true);
  }

  // 23/12/2026 (R2): o servidor deu 1 Poké Ball porque a pessoa estava sem nenhuma bola na hora da aparição
  function wpReceiveSpareBall(gift) {
    if (!gift || !WP_BALL_META[gift.tier]) return;
    if (gift.balls) { wpBalls = gift.balls; wpSaveBalls(); wpUpdateBadge(); }
    wpToastRaw('gift', `+${gift.qty} ${WP_BALL_META[gift.tier].label} para não ficar sem bola`, true);
  }

  // ── Ganho de pokébolas (uso do site) ────────────────────────
  // 17/10/2026 (pacote B): antes era window.wpGrantBall — qualquer um digitava no console e o saldo ia pro banco.
  // Agora só existe a versão LOCAL (visitante, sem login): muda a tela e o localStorage, nunca o servidor.
  function wpGrantLocalBall(tier, qty, reason) {
    qty = qty || 1;
    if (!WP_BALL_META[tier]) return;
    wpBalls[tier] = (wpBalls[tier] || 0) + qty;
    wpSaveBalls();
    wpUpdateBadge();
    wpToastRaw(wpBallIconHtml(tier, 22), `+${qty} ${WP_BALL_META[tier].label}${reason ? ' — ' + reason : ''}`, true);
  }

  function wpMaybeGrantBallFromUsage(baseChance) {
    if (!wpEnabled) return; // minigame desligado — não ganha bola nem spawna
    if (Math.random() >= baseChance) return;
    if (wpHasClient() && wpUid()) { wpServerGrant('wild_grant_passive_ball', 'por usar o site'); return; } // teto de 10/dia no servidor (wp_passive_ball_cap)
    if (wpDailyBallsCount() >= WP_DAILY_BALL_CAP) return; // visitante: teto só no aparelho
    wpGrantLocalBall('pokeball', 1, 'por usar o site');
    wpDailyBallsIncrement();
  }

  // ── Liga/desliga o minigame inteiro ─────────────────────────
  function wpSetEnabled(on) {
    wpEnabled = on;
    wpSaveJSON(WP_STORAGE_ENABLED, wpEnabled);
    if (!wpEnabled && wpActiveEl) {
      clearTimeout(wpActiveTimeoutId);
      wpActiveEl.remove();
      wpActiveEl = null;
      wpActiveMon = null;
      wpCloseAim();
      wpClosePicker();
    }
    if (!wpEnabled) wpCloseIntro();
    wpUpdateBadge();
  }
  window.wpToggle = () => { wpSetEnabled(!wpEnabled); return wpEnabled ? 'minigame ligado' : 'minigame desligado'; };

  // ── Badge + modal (inventário + pokédex) ────────────────────
  let wpBadgeEl = null;

  function wpUpdateBadge() {
    if (!wpBadgeEl) return;
    const totalCaught = Object.keys(wpCatches).length;
    const totalBalls = WP_BALL_ORDER.reduce((s, t) => s + (wpBalls[t] || 0), 0);
    wpApplyMinimized();
    wpSyncLauncher();
    const bagPart = wpBackpackLoaded ? ` · Mochila ${wpBackpack.length}${wpBackpackCap < 1000 ? '/' + wpBackpackCap : ''}` : '';
    // Não existe emoji de pokébola de verdade no Unicode — reaproveita o
    // mesmo ícone (imagem) já usado no seletor de bola/inventário, só que
    // pequeno, em vez de usar um emoji genérico (bola de basebol) no lugar.
    // 27/11/2026: quem ainda não capturou nada vê o nome do jogo no lugar dos números (eram só ícones, sem explicação)
    const progressPart = totalCaught
      ? `${totalCaught}/${WP_KANTO151.length}${bagPart}`
      : 'Pokémon escondidos';
    wpBadgeEl.querySelector('.wp-badge-text').innerHTML = wpEnabled
      ? `${wpBallIconHtml('pokeball', 13)} ${totalBalls} · ${progressPart}`
      : `Minigame desligado`;
    const powerBtn = wpBadgeEl.querySelector('.wp-power-btn');
    if (powerBtn) { powerBtn.innerHTML = wpIco('power', 15); powerBtn.title = 'Minimizar minigame e batalha'; }
    wpSyncModalActions();
  }

  // Minimizado = minigame desligado: esconde badge + botão de Batalhar e
  // mostra só a abinha da esquerda (wpEdgeTabEl).
  let wpEdgeTabEl = null;
  function wpApplyMinimized() {
    const min = !wpEnabled;
    if (wpBadgeEl) wpBadgeEl.classList.toggle('wp-min', min);
    if (wpArenaEl) wpArenaEl.classList.toggle('wp-min', min);
    if (wpEdgeTabEl) wpEdgeTabEl.classList.toggle('wp-min', !min);
    if (wpLauncherEl) { wpLauncherEl.classList.toggle('wp-off', min); wpLauncherEl.title = min ? 'Jogos do MyDeck (minigame desligado)' : 'Jogos do MyDeck'; }
  }

  let wpPanelEl = null, wpLauncherEl = null;
  function wpSetPanel(open) {
    if (!wpPanelEl) return;
    wpPanelEl.hidden = !open;
    wpLauncherEl.classList.toggle('wp-open', open);
  }
  function wpEnsurePanel() {
    if (wpPanelEl) return wpPanelEl;
    wpLauncherEl = document.createElement('button');
    wpLauncherEl.type = 'button';
    wpLauncherEl.className = 'wp-launcher';
    wpLauncherEl.title = 'Jogos do MyDeck';
    wpLauncherEl.setAttribute('aria-label', 'Abrir a Pokédex do minigame');
    wpLauncherEl.setAttribute('aria-haspopup', 'dialog');
    wpLauncherEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 7h9a5 5 0 0 1 4.9 6l-.8 3.6a2.3 2.3 0 0 1-3.9 1.1L14.3 15.5h-4.6l-2.4 2.2a2.3 2.3 0 0 1-3.9-1.1L2.6 13A5 5 0 0 1 7.5 7z"/><path d="M8 10v3M6.5 11.5h3"/><circle cx="15.5" cy="10.5" r=".6" fill="currentColor"/><circle cx="17.5" cy="12.5" r=".6" fill="currentColor"/></svg><span class="wp-launcher-name" hidden>Pokémon Escondidos</span><span class="wp-dot" hidden></span>';
    wpPanelEl = document.createElement('div');
    wpPanelEl.className = 'wp-panel';
    wpPanelEl.hidden = true;
    wpPanelEl.setAttribute('role', 'group');
    wpPanelEl.setAttribute('aria-label', 'Jogos do MyDeck');
    // 18/12/2026: o botão abre a Pokédex direto (som, ligar/desligar e Batalhar ficam no topo da janela)
    wpLauncherEl.addEventListener('click', (e) => { e.stopPropagation(); if (document.querySelector('.wp-modal-backdrop')) return; wpOpenDex('dex'); });
    // abrir a Pokédex ou uma batalha fecha o menu; som e ligar/desligar deixam aberto
    wpPanelEl.addEventListener('click', (e) => {
      if (e.target.closest('.wp-badge-text, .wp-arena-btn')) setTimeout(() => wpSetPanel(false), 0);
    });
    document.addEventListener('click', (e) => {
      if (!wpPanelEl.hidden && !wpPanelEl.contains(e.target) && !wpLauncherEl.contains(e.target)) wpSetPanel(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wpPanelEl.hidden) wpSetPanel(false); });
    document.body.appendChild(wpPanelEl);
    document.body.appendChild(wpLauncherEl);
    return wpPanelEl;
  }

  function wpBuildBadge() {
    if (wpBadgeEl) return;
    wpEnsurePanel();
    wpBadgeEl = document.createElement('div');
    wpBadgeEl.className = 'wp-badge';
    wpBadgeEl.innerHTML = `<span class="wp-badge-text" role="button" tabindex="0" data-wp-kb="1" aria-label="Abrir Pokédex, mochila e inventário"></span><span class="wp-sound-btn" role="button" tabindex="0" data-wp-kb="1" aria-label="Ligar ou desligar o som do minigame" title="Som">${wpIco(wpSoundOn ? 'soundOn' : 'soundOff', 15)}</span><span class="wp-power-btn" role="button" tabindex="0" data-wp-kb="1" aria-label="Minimizar o minigame e a batalha" title="Minimizar minigame e batalha">${wpIco('power', 15)}</span>`;
    wpBadgeEl.querySelector('.wp-badge-text').addEventListener('click', () => wpOpenDex(wpIsNewcomer() ? 'help' : 'dex')); // 17/10/2026: antes passava o MouseEvent como "tab" e o modal abria vazio
    wpBadgeEl.querySelector('.wp-sound-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      wpSoundOn = !wpSoundOn;
      wpSaveJSON(WP_STORAGE_SOUND, wpSoundOn);
      e.currentTarget.innerHTML = wpIco(wpSoundOn ? 'soundOn' : 'soundOff', 15);
      wpSyncModalActions();
      if (wpSoundOn) wpSoundCatch();
    });
    wpBadgeEl.querySelector('.wp-power-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      wpSetEnabled(!wpEnabled);
    });
    wpPanelEl.appendChild(wpBadgeEl);
    wpEdgeTabEl = document.createElement('div');
    wpEdgeTabEl.className = 'wp-edge-tab wp-min';
    wpEdgeTabEl.title = 'Mostrar minigame e batalha';
    wpEdgeTabEl.setAttribute('role', 'button'); wpEdgeTabEl.setAttribute('tabindex', '0'); wpEdgeTabEl.setAttribute('data-wp-kb', '1'); wpEdgeTabEl.setAttribute('aria-label', 'Ligar o minigame e a batalha');
    wpEdgeTabEl.textContent = 'Ligar o minigame';
    wpEdgeTabEl.addEventListener('click', () => wpSetEnabled(true));
    wpPanelEl.appendChild(wpEdgeTabEl);
    wpUpdateBadge();
  }

  // ── Apresentação e "Como jogar" (27/11/2026) ────────────────
  function wpIsNewcomer() { return Object.keys(wpCatches).length === 0; }

  let wpIntroEl = null;
  let wpIntroTimer = null;
  function wpCloseIntro() {
    clearTimeout(wpIntroTimer);
    if (wpIntroEl) { wpIntroEl.remove(); wpIntroEl = null; }
  }
  // Cartão curto, uma única vez por aparelho, na primeira aparição de quem nunca capturou. Não bloqueia a tela.
  function wpMaybeShowIntro() {
    if (!wpIsNewcomer() || wpLoadJSON(WP_STORAGE_INTRO, false)) return;
    if (document.querySelector('.wp-modal-backdrop') || wpAuthOpen()) return; // fica pra próxima aparição
    wpSaveJSON(WP_STORAGE_INTRO, true);
    wpIntroEl = document.createElement('div');
    wpIntroEl.className = 'wp-intro';
    wpIntroEl.setAttribute('role', 'status');
    wpIntroEl.innerHTML = `<b>Pokémon Escondidos</b>
      ${wpActiveMon && wpActiveMon.first ? 'Um Pokémon apareceu no canto da tela! Toque nele e escolha qualquer bola: o primeiro é garantido.' : 'Eles espiam pelos cantos da tela. Clique (ou toque) no Pokémon e escolha uma bola pra capturar.'}
      <div class="wp-intro-actions">
        <button type="button" class="wp-bp-btn" data-act="help">Como jogar</button>
        <button type="button" class="wp-bp-btn" data-act="ok">Entendi</button>
      </div>`;
    // stopPropagation: mexer no cartão não conta como "clique fora" do seletor
    wpIntroEl.addEventListener('click', (e) => e.stopPropagation());
    wpIntroEl.querySelector('[data-act="ok"]').addEventListener('click', wpCloseIntro);
    wpIntroEl.querySelector('[data-act="help"]').addEventListener('click', () => { wpCloseIntro(); wpOpenDex('help'); });
    document.body.appendChild(wpIntroEl);
    wpIntroTimer = setTimeout(wpCloseIntro, 20000);
  }

  function wpHelpHtml() {
    const secs = (ms) => Math.round(ms / 1000);
    const rarities = Object.keys(WP_RARITY_META);
    const rows = WP_BALL_ORDER.map(tier => `<tr><th scope="row">${wpBallIconHtml(tier, 18)} ${WP_BALL_META[tier].label}</th>${rarities.map(r => `<td>${Math.round(WP_CATCH_RATES[tier][r] * 100)}%</td>`).join('')}</tr>`).join('');
    const guest = !(wpHasClient() && wpUid());
    return `<div class="wp-help">
      ${guest ? `<div class="wp-bp-full-banner">Sem conta, as capturas ficam só neste aparelho.${wpDeviceNeverSynced() ? ' Ao criar sua conta aqui, até 10 Pokémon comuns vão junto.' : ''} Mochila, batalha e missões precisam de login.</div>` : ''}
      <h4>Capturar</h4>
      <ul>
        <li>Com o site aberto, um Pokémon de Kanto espia de um canto de vez em quando. Se você estiver com uma carta ou janela aberta, ele espera você fechar.</li>
        <li>O primeiro é garantido: fica ${secs(WP_FIRST_LIFETIME_MS)} segundos na tela e qualquer bola captura.</li>
        <li>Você tem ${secs(wpLifetimeMs())} segundos pra clicar nele e mais ${secs(WP_PICK_MS)} pra escolher a bola.</li>
        <li>Depois da bola, um anel encolhe em volta do Pokémon: toque (ou aperte Espaço) com ele no centro para um Ótimo! (chance 25% maior) ou na faixa do meio para um Bom (12% maior). Não vale para a Master Ball. Com "reduzir movimento" ligado no aparelho, não há anel e todo arremesso sai como Bom.</li>
        <li>A bola é gasta acertando ou não.</li>
      </ul>
      ${wpDailyOn ? `<h4>Agenda, áreas e desafio</h4>
      <ul>
        <li>Todo dia a Agenda traz 20 Pokémon, iguais para todos: 10 comuns, 7 raros e 3 especiais. Eles voltam em cerca de uma semana. Os ultra-raros podem surgir em qualquer dia, e o Pokémon que você atraiu com doce também aparece, mesmo fora dos 20.</li>
        <li>Cada área do site atrai alguns tipos: entre os do dia, eles têm o dobro de chance ali. De noite (18h às 6h), Fantasma também.</li>
        <li>Quem é esse Pokémon?: um desafio por dia, com 3 tentativas. De primeira, 1 Great Ball; na 2ª ou na 3ª, 1 Poké Ball; com 5 acertos na semana, 1 Ultra Ball.</li>
      </ul>` : ''}
      <h4>Chance de captura</h4>
      <table>
        <thead><tr><td></td>${rarities.map(r => `<th scope="col" style="color:${WP_RARITY_META[r].color}">${WP_RARITY_META[r].label}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <h4>Como ganhar bolas</h4>
      <ul>
        <li>1 Great Ball no primeiro acesso do dia.</li>
        <li>Até 10 Poké Balls por dia, de vez em quando, enquanto você usa o site. Se um Pokémon aparecer e você estiver sem nenhuma bola, ele já vem com 1 Poké Ball (conta nas 10).</li>
        <li>Com conta: missões na aba Missões. 3 diárias (1 ou 2 Poké Balls e 1 doce cada, e 1 Great Ball ao fazer as 3) e 2 semanais (1 Great Ball, 3 Poké Balls e 3 doces cada). O prêmio cai na conta na hora. Missão de batalha só aparece para quem tem time, e as vitórias do modo solo também contam.</li>
        <li>Com conta: modo solo no mapa de Kanto. A primeira vitória em cada ginásio e contra o campeão dá bolas (veja abaixo).</li>
        <li>Com conta: Pokédex com 10, 25, 50, 75, 100, 125 e 151 espécies, a primeira ultra-rara, todas as ultra-raras, a primeira vitória e 10 vitórias na Arena dão bolas.</li>
        <li>Com conta: em cada evento, 2 Great Balls na sua primeira aparição.</li>
        <li>Conquistas da coleção também dão bolas: primeira carta, 100, 500, 1.000 e 2.500 cartas, primeiro fichário personalizado, set completo (Ultra Ball) e master set (Master Ball).</li>
      </ul>
      <h4>Mochila</h4>
      <ul>
        <li>Cada captura vira um Pokémon seu, com 5 atributos. A espécie define a base (Pikachu é rápido, Snorlax tem muito HP, Caterpie é fraco) e a sorte decide se ele nasce de 40% abaixo a 40% acima dessa base.</li>
        <li>A mochila não tem limite: todo Pokémon capturado fica guardado. Se quiser, defina uma média mínima, e quem nascer abaixo dela volta pra natureza na hora (a captura conta na Pokédex).</li>
        <li>A raridade dá bônus em cada atributo: rara +5 pontos e +5%, especial +10 e +10%, ultra-rara +18 e +20% (até 100).</li>
        <li>Espécime Perfeito: nasceu com a sorte entre as 5% melhores nos 5 atributos, em qualquer raridade. É a sorte da captura: treino e evolução não tiram nem dão o selo.</li>
        <li>Shiny: 1 em cada 250 aparições vem shiny, com cor rara e brilho de foil, e fica 10 s a mais na tela. Por enquanto só o Charizard tem shiny; outros vão entrar aos poucos. A captura usa a chance normal, dá 1 doce e o selo de shiny. No Fichário, o shiny aparece junto da espécie (o Charizard shiny é o nº 6S). A média mínima nunca solta um shiny.</li>
      </ul>
      <h4>Doces</h4>
      <ul>
        <li>Progresso nas coleções: cada 10% de um fichário, da coleção de sleeves ou da de moedas dá 1 doce, e completar dá 3 (só coleções com 20 itens ou mais). Um deck salvo, válido e com todas as cartas na sua coleção dá 2. Cada marco paga uma vez só, até 20 doces por dia; o que passar disso entra nos dias seguintes.</li>
        <li>Missões: 1 doce por missão diária e 3 por semanal, além das bolas.</li>
        <li>Também dão doce: capturar um shiny (1) e liberar um Pokémon (chance de 10% no comum, 25% no raro, 50% no especial e 100% no ultra-raro).</li>
        <li>Dar doce: na mochila (ou no seu inicial, na tela do time do modo solo), cada doce dá 50 XP e deixa aquela espécie mais fácil de aparecer para você por 24 horas: +3% por doce no comum, +2% no raro, +1% no especial e +0,5% no ultra-raro, até 10 doces por espécie e 40% no total.</li>
        <li>Treinar: na mochila, cada doce dá de +1 a +3 no atributo que você escolher. Cada Pokémon aceita até +15 no total e até +5 por atributo. Quem libera um Pokémon treinado perde o treino dele.</li>
        <li>O doce usado não volta.</li>
      </ul>
      <h4>XP e evolução</h4>
      <ul>
        <li>Cada luta no mapa de Kanto dá XP a cada Pokémon do seu time: vitória 30, derrota lutada até o fim 10. Desistir ou deixar o tempo acabar não dá XP. Cada doce dado também dá 50 XP.</li>
        <li>Com XP suficiente, o Pokémon evolui para a próxima forma: 300 XP no primeiro estágio e 900 XP no segundo (o XP é acumulado). Eevee escolhe entre Vaporeon, Jolteon e Flareon. Evoluir não gasta doce e não tem volta.</li>
        <li>Na mochila, a barra de XP mostra quanto falta. Ao evoluir, ele guarda a sorte da captura, o treino e o XP, nenhum atributo diminui e a forma nova entra na Pokédex. Quem não tem próxima forma em Kanto (Onix, Lapras, lendários, formas finais) não evolui.</li>
        <li>O seu inicial do modo solo também ganha XP e evolui (por exemplo, Charmander vira Charmeleon com 300 XP e Charizard com 900), ganhando +5 em todos os atributos a cada evolução.</li>
      </ul>
      <h4>Modo solo: mapa de Kanto</h4>
      <ul>
        <li>Escolha um inicial (Bulbasaur, Charmander ou Squirtle). Ele começa com 60 em cada atributo e ganha +2 em tudo a cada insígnia, além do bônus de evolução.</li>
        <li>O mapa tem 8 cidades de ginásio, em ordem: Pewter, Cerulean, Vermilion, Celadon, Fuchsia, Saffron, Cinnabar e Viridian. Cada cidade tem combates na trilha (10 em Pewter, 6 nas outras) e o ginásio, que dá a insígnia e abre a próxima cidade. Com as 8 insígnias, abre a Liga: 4 da Elite e o campeão.</li>
        <li>Leve até 3 Pokémon: o inicial e/ou os da mochila. Você escolhe o golpe de cada espaço entre os tipos do próprio Pokémon.</li>
        <li>Prêmio na primeira vitória de cada ginásio: Pewter e Cerulean 3 Poké Balls e 1 Great Ball; Vermilion e Celadon 4 Poké Balls e 1 Great Ball; Fuchsia e Saffron 2 Great Balls; Cinnabar, Viridian e o campeão 2 Great Balls e 1 Ultra Ball.</li>
        <li>Até 100 combates solo por dia. Contam nas missões de batalha, mas não no rank da Arena.</li>
      </ul>
      <h4>Arena (batalha entre treinadores)</h4>
      <ul>
        <li>Pra batalhar, escolha na mochila 1 Principal e uma Equipe de 3.</li>
        <li>O site sorteia duelo 1x1 ou 3x3 e um rival de força parecida. Você vê a equipe do rival antes: no 1x1, escolhe quem entra (o Principal ou um da Equipe); no 3x3, a ordem da sua equipe.</li>
        <li>A luta é por turnos (a mesma do modo solo). Cada Pokémon começa com 2 de energia (até 5) e ganha 1 por rodada. A cada rodada escolha: golpe fraco (poder 20, não gasta energia), médio (poder 45, gasta 2) ou forte (poder 72, gasta 3); defender (leva só 40% do dano e ganha 1 de energia extra, mas não dá para defender duas rodadas seguidas); ou trocar de Pokémon (gasta a rodada). Quem derruba um rival recupera 20% da vida. A luta acaba em até 60 rodadas.</li>
        <li>Dica: o rival vê a sua energia e você vê a dele. Com 3 de energia, o forte ameaça — e quem se defende na hora certa leva pouco. Quem acabou de se defender não pode se defender de novo: é a hora do forte.</li>
        <li>Golpe do tipo a que o rival é fraco vale 50% a mais; contra quem resiste, 33% a menos.</li>
        <li>Mais Agilidade tende a atacar primeiro. Ataque aumenta o dano, Defesa diminui o que você leva, e a vida é 150 + 0,4 × HP. Crítico dá chance de bater 50% mais forte (Crítico 100 = 40% de chance). Atributo maior ajuda, mas não decide sozinho: a escolha de cada rodada pesa.</li>
        <li>Até 60 batalhas por dia. A Arena tem um rank próprio, separado do seu nível de colecionador e do XP dos Pokémon: vitória dá de 15 a 40 XP de batalha, conforme a força do rival (rival do seu nível dá 25), nas 15 primeiras vitórias do dia; derrota lutada até o fim dá 5. Desistir, fechar a janela ou deixar o tempo acabar conta como derrota e tira 10 XP da temporada, sem cair de patente.</li>
        <li>Patentes: Iniciante, Treinador (250 XP), Veterano (1.000), Ás (2.500) e Mestre (6.000).</li>
        <li>Temporadas: a patente vale para o mês (horário de Brasília). Na virada, a patente final fica no seu histórico e o XP do mês recomeça; quem terminou como Mestre começa o mês seguinte como Veterano, e quem terminou como Ás começa como Treinador. O XP de carreira continua somando.</li>
      </ul>
      <h4>Ranking e eventos</h4>
      <ul>
        <li>O ranking é por % de vitórias, com mínimo de 3 batalhas no dia, 10 na semana, 15 no mês e 30 no total.</li>
        <li>Só contam as batalhas que você começa. Quando outra pessoa enfrenta o seu time, não muda o seu retrospecto.</li>
        <li>Nos eventos, com hora marcada e banner na Início, certos Pokémon aparecem bem mais.</li>
      </ul>
      <h4>Não quer jogar agora?</h4>
      <ul><li>O botão de videogame no canto inferior direito abre esta janela. Aqui no topo, “Minigame ligado” esconde os Pokémon que aparecem pelo site, e tocar de novo traz eles de volta.</li></ul>
      <p class="wp-fan-note">${WP_FAN_NOTE}</p>
    </div>`;
  }

  // Avaliação 23/12/2026 (item 15): as janelas do jogo viram diálogos de verdade — role="dialog", aria-modal, nome pelo
  // título, foco no título ao abrir, Tab preso dentro da janela, Esc fecha (onEsc decide: na batalha pede a mesma
  // confirmação do X) e, ao fechar, o foco volta para onde estava.
  let wpDialogSeq = 0;
  const WP_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function wpMakeDialog(backdrop, onEsc) {
    const modal = backdrop.querySelector('.wp-modal');
    if (!modal) return;
    const title = modal.querySelector('h3');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    if (title) {
      if (!title.id) title.id = 'wp-dlg-title-' + (++wpDialogSeq);
      modal.setAttribute('aria-labelledby', title.id);
      title.setAttribute('tabindex', '-1');
    }
    backdrop._wpOpener = document.activeElement;
    backdrop._wpKey = (e) => {
      if (!backdrop.isConnected) { document.removeEventListener('keydown', backdrop._wpKey, true); return; }
      if (wpAim) return; // o anel da captura tem o próprio Esc
      const all = document.querySelectorAll('.wp-modal-backdrop');
      if (all[all.length - 1] !== backdrop) return; // só a janela de cima responde
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEsc(); return; }
      if (e.key !== 'Tab') return;
      const items = [...modal.querySelectorAll(WP_FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) { e.preventDefault(); (title || modal).focus(); return; }
      const first = items[0], last = items[items.length - 1], cur = document.activeElement;
      if (!modal.contains(cur)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && (cur === first || cur === title)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', backdrop._wpKey, true);
    requestAnimationFrame(() => { if (backdrop.isConnected) (title || modal).focus({ preventScroll: true }); });
  }

  // Fecha uma janela do jogo e devolve o relógio da aparição que estiver na tela.
  function wpCloseModal(backdrop) {
    if (backdrop._wpKey) document.removeEventListener('keydown', backdrop._wpKey, true);
    const opener = backdrop._wpOpener;
    const hadFocus = backdrop.contains(document.activeElement);
    backdrop.remove();
    wpSyncClock();
    if (hadFocus && opener && opener.isConnected && typeof opener.focus === 'function') {
      try { opener.focus({ preventScroll: true }); } catch (e) { /* sem foco para devolver */ }
    }
  }


  // Botões do topo da janela (18/12/2026): Batalhar, som e ligar/desligar — antes ficavam no menu do botão de videogame.
  function wpSyncModalActions() {
    document.querySelectorAll('.wp-modal-backdrop .wp-actions').forEach(box => {
      const b = box.querySelector('.wp-act-battle'), so = box.querySelector('.wp-act-sound'), pw = box.querySelector('.wp-act-power');
      if (b) {
        const logged = wpHasClient() && wpUid();
        b.hidden = !logged;
        const label = wpArenaEl ? wpArenaEl.textContent : 'Batalhar';
        b.innerHTML = wpIco('swords', 16) + '<span>' + esc(label) + '</span>';
        b.classList.toggle('wp-act-off', !!(wpArenaEl && wpArenaEl.classList.contains('wp-arena-disabled')));
        b.classList.add('wp-act-main');
      }
      if (so) { so.innerHTML = wpIco(wpSoundOn ? 'soundOn' : 'soundOff', 16) + `<span>Som ${wpSoundOn ? 'ligado' : 'desligado'}</span>`; so.setAttribute('aria-pressed', wpSoundOn ? 'true' : 'false'); }
      if (pw) { pw.innerHTML = wpIco('power', 16) + `<span>Minigame ${wpEnabled ? 'ligado' : 'desligado'}</span>`; pw.setAttribute('aria-pressed', wpEnabled ? 'true' : 'false'); pw.classList.toggle('wp-act-on', wpEnabled); }
    });
  }
  function wpWireModalActions(backdrop) {
    const box = backdrop.querySelector('.wp-actions'); if (!box) return;
    box.querySelector('.wp-act-battle').addEventListener('click', () => {
      if (wpLoadoutLoaded && !wpLoadoutReady()) { const t = backdrop.querySelector('.wp-tab[data-tab="mochila"]'); if (t) t.click(); wpToastRaw('shield', 'Escolha 1 Principal e uma Equipe de 3 na mochila pra batalhar.', false); return; }
      wpCloseModal(backdrop); wpStartBattle();
    });
    box.querySelector('.wp-act-sound').addEventListener('click', () => {
      wpSoundOn = !wpSoundOn; wpSaveJSON(WP_STORAGE_SOUND, wpSoundOn);
      const sb = wpBadgeEl && wpBadgeEl.querySelector('.wp-sound-btn'); if (sb) sb.innerHTML = wpIco(wpSoundOn ? 'soundOn' : 'soundOff', 15);
      if (wpSoundOn) wpSoundCatch();
      wpSyncModalActions();
    });
    box.querySelector('.wp-act-power').addEventListener('click', () => wpSetEnabled(!wpEnabled));
    wpSyncModalActions();
  }

  // ── Da captura para as cartas (28/12/2026) ───────────────────────
  // Link comum para o Fichário, com a busca já preenchida (as cartas que a pessoa tem vêm primeiro). Visitar conta para a
  // missão do dia; marcar ou adicionar carta nunca dá prêmio.
  function wpCardsHref(mon) { return `fichario-novo.html?cartas=${encodeURIComponent(mon.n.replace(/[♀♂]/g, '').trim())}`; }
  function wpCardsLinkHtml(mon, text) { return `<a class="wp-cards-link" data-cards="${mon.s}" href="${wpCardsHref(mon)}">${text || `Ver cartas de ${esc(mon.n)}`}</a>`; }
  document.addEventListener('click', async (e) => {
    const a = e.target.closest && e.target.closest('a[data-cards]');
    if (!a) return;
    const mon = WP_KANTO151.find(m => m.s === a.dataset.cards);
    wpMetric('cartas');
    const visit = (mon && wpCatches[mon.s] && wpHasClient() && wpUid())
      ? Promise.resolve(sbClient.rpc('wild_mission_visit', { p_slug: mon.s })).catch(() => null) : Promise.resolve();
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) { visit.then(() => wpMissionsAfterAction()); return; } // nova aba: o navegador cuida
    e.preventDefault();
    await Promise.race([visit, new Promise(ok => setTimeout(ok, 900))]); // deixa a visita ser contada antes de sair da página
    const u = new URL(a.href);
    if (typeof window.fnBuscarCartas === 'function') {
      document.querySelectorAll('.wp-modal-backdrop').forEach(wpCloseModal);
      wpMissionsAfterAction();
      window.fnBuscarCartas(u.searchParams.get('abrir'), u.searchParams.get('busca') || u.searchParams.get('cartas'));
      return;
    }
    location.href = u.href;
  });
  function wpRenderSpecies(panel, mon) {
    const c = wpCatches[mon.s], meta = WP_RARITY_META[mon.r];
    const box = document.createElement('div');
    box.className = 'wp-sp-card';
    const sh = c ? (c.shiny || 0) : 0, hasShiny = wpShinyReleased.includes(mon.s);
    box.innerHTML = `${wpMonImg(mon.d, false, `alt="" decoding="async" ${c ? '' : 'style="filter:grayscale(1);opacity:.45"'}`)}${sh ? wpMonImg(mon.d, true, 'alt="" decoding="async"') : ''}
      <div class="wp-sp-name" tabindex="-1">${esc(mon.n)}</div>
      <div class="wp-sub"><span style="color:${meta.color}">${meta.label}</span> · nº ${mon.d} · ${c ? `${c.count || 1} ${(c.count || 1) === 1 ? 'captura' : 'capturas'}${c.firstCaughtAt ? `<br>Primeira vez em ${new Date(c.firstCaughtAt).toLocaleDateString('pt-BR')}` : ''}` : 'falta capturar'}${hasShiny ? `<br>nº ${mon.d}S, shiny: ${sh ? `${sh} ${sh === 1 ? 'captura' : 'capturas'}` : 'ainda não apareceu para você'}` : ''}</div>
      <div class="wp-sp-info"></div>
      <div class="wp-sp-cards">${c ? wpCardsLinkHtml(mon) : ''}</div>
      <div class="wp-bp-actions"><button type="button" class="wp-bp-btn wp-bp-btn-back" data-act="back">${wpIco('back', 14)} Voltar</button></div>`;
    const kids = [...panel.children];
    kids.forEach(k => { k.dataset.wpHide = k.style.display || ''; k.style.display = 'none'; });
    panel.appendChild(box);
    if (window.wpKanto) window.wpKanto.speciesExtra(box, mon);
    const modal = panel.closest('.wp-modal'), top = modal ? modal.scrollTop : 0;
    box.querySelector('.wp-sp-name').focus({ preventScroll: true });
    if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
    box.querySelector('[data-act="back"]').addEventListener('click', () => {
      box.remove();
      kids.forEach(k => { k.style.display = k.dataset.wpHide; delete k.dataset.wpHide; });
      if (modal) modal.scrollTop = top;
      const cell = panel.querySelector(`[data-sp="${mon.s}"]`); if (cell) cell.focus({ preventScroll: true });
    });
  }

  function wpOpenDex(tab) {
    tab = tab || 'dex';
    wpCloseIntro();
    wpNews = null; wpSaveJSON(WP_STORAGE_NEWS, null); wpSyncLauncher(); // abriu: a bolinha apaga
    wpMetric('abriu');
    if (window.wpKanto) wpSaveJSON('wp_day_seen_v1', window.wpKanto.brDay());
    const backdrop = document.createElement('div');
    backdrop.className = 'wp-modal-backdrop';
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) wpCloseModal(backdrop); });

    const totalCaught = Object.keys(wpCatches).length;

    const invHtml = WP_BALL_ORDER.map(tier => {
      const meta = WP_BALL_META[tier];
      return `<div class="wp-inv-row">
        ${wpBallIconHtml(tier, 28)}
        <span class="wp-inv-label">${meta.label}</span>
        <span class="wp-inv-qty">${wpBalls[tier] || 0}</span>
      </div>`;
    }).join('');


    backdrop.innerHTML = `<div class="wp-modal wp-main-modal">
      <button class="wp-close" aria-label="Fechar">${wpIco('x', 18)}</button>
      <h3>Pokémon Escondidos</h3>
      <div class="wp-sub wp-intro-sub">Flagre os Pokémon que aparecem espiando pelo site e complete o seu Fichário de Kanto.</div>
      <div class="wp-stats">
        <div class="wp-stat"><b>${totalCaught}<small>/${WP_KANTO151.length}</small></b><span>capturados</span></div>
        <div class="wp-stat wp-stat-balls"><b>${WP_BALL_ORDER.reduce((n, t) => n + (wpBalls[t] || 0), 0)}</b><span>pokébolas</span></div>
        ${wpBackpackLoaded ? `<div class="wp-stat"><b>${wpBackpack.length}${wpBackpackCap < 1000 ? `<small>/${wpBackpackCap}</small>` : ''}</b><span>na mochila</span></div>` : ''}
        ${wpHasClient() && wpUid() ? '<div class="wp-stat wp-stat-rank" style="display:none"></div>' : ''}
      </div>
      ${wpIsNewcomer() ? `<div class="wp-first"><button type="button" class="wp-act wp-act-main wp-first-btn">${wpIco('paw', 17)} Chamar meu primeiro Pokémon</button><div class="wp-sub">Ele aparece no canto da tela. Toque nele e escolha uma bola.</div></div>` : ''}
      <div class="wp-actions">
        <button type="button" class="wp-act wp-act-battle"></button>
        <button type="button" class="wp-act wp-act-sound"></button>
        <button type="button" class="wp-act wp-act-power"></button>
      </div>
      ${window.wsSolo && window.wsSolo.enabled() ? `<button type="button" class="ws-open">${wpIco('map', 18)} Modo solo: Kanto (teste)</button>` : ''}
      <div class="wp-ev-modal-banner" style="margin-top:10px">${wpEventBannerHtml()}</div>
      <div class="wp-tabs">
        <div class="wp-tab" data-tab="dex" role="button" tabindex="0" data-wp-kb="1">Fichário</div>
        <div class="wp-tab" data-tab="agenda" role="button" tabindex="0" data-wp-kb="1" ${wpDailyOn ? '' : 'hidden'}>Agenda</div>
        <div class="wp-tab" data-tab="quem" role="button" tabindex="0" data-wp-kb="1" ${wpDailyOn ? '' : 'hidden'}>Quem é?</div>
        <div class="wp-tab" data-tab="mochila" role="button" tabindex="0" data-wp-kb="1">Mochila</div>
        <div class="wp-tab" data-tab="inv" role="button" tabindex="0" data-wp-kb="1">Inventário</div>
        <div class="wp-tab" data-tab="missoes" role="button" tabindex="0" data-wp-kb="1">Missões</div>
        <div class="wp-tab" data-tab="help" role="button" tabindex="0" data-wp-kb="1">Como jogar</div>
        ${wpEventIsAdmin() ? '<div class="wp-tab" data-tab="ev" role="button" tabindex="0" data-wp-kb="1">Eventos</div>' : ''}
      </div>
      <div class="wp-panel-ev" style="display:${tab === 'ev' ? 'block' : 'none'}"></div>
      <div class="wp-panel-dex" style="display:${tab === 'dex' ? 'block' : 'none'}"><div class="wp-bp-empty">Abrindo o fichário…</div></div>
      <div class="wp-panel-agenda" style="display:${tab === 'agenda' ? 'block' : 'none'}"></div>
      <div class="wp-panel-quem" style="display:${tab === 'quem' ? 'block' : 'none'}"></div>
      <div class="wp-panel-mochila" style="display:${tab === 'mochila' ? 'block' : 'none'}"></div>
      <div class="wp-panel-inv" style="display:${tab === 'inv' ? 'block' : 'none'}">${invHtml}<div class="wp-sub" style="margin-top:12px">Poké Ball: use o site (até 10 por dia) · Great Ball: primeiro acesso do dia · Great, Ultra e Master Ball também vêm de conquistas (coleção, master set e minigame).</div></div>
      <div class="wp-panel-missoes" style="display:${tab === 'missoes' ? 'block' : 'none'}"></div>
      <div class="wp-panel-help" style="display:${tab === 'help' ? 'block' : 'none'}">${wpHelpHtml()}</div>
    </div>`;

    document.body.appendChild(backdrop);
    wpSyncClock();
    wpSyncRankTiles();
    const mochilaPanel = backdrop.querySelector('.wp-panel-mochila');

    backdrop.querySelector('.wp-close').addEventListener('click', () => wpCloseModal(backdrop));
    wpMakeDialog(backdrop, () => wpCloseModal(backdrop));
    wpWireModalActions(backdrop);
    const firstBtn = backdrop.querySelector('.wp-first-btn');
    if (firstBtn) firstBtn.addEventListener('click', () => wpCallFirst(backdrop));
    ['.wp-panel-dex', '.wp-panel-agenda'].forEach(sel => backdrop.querySelector(sel).addEventListener('click', (e) => {
      const cell = e.target.closest('[data-sp]');
      if (cell) wpRenderSpecies(backdrop.querySelector(sel), WP_KANTO151.find(m => m.s === cell.dataset.sp));
    }));
    const showDaily = async (name) => {
      const ok = await wpLoadKanto();
      if (!backdrop.isConnected) return;
      const box = backdrop.querySelector('.wp-panel-' + name);
      if (!ok) { box.innerHTML = '<div class="wp-bp-empty">Não deu para carregar agora. Confira a conexão e abra de novo.</div>'; return; }
      if (name === 'dex') window.wpKanto.renderBinder(box); else if (name === 'agenda') window.wpKanto.renderAgenda(box); else window.wpKanto.renderQuiz(box);
    };
    wpLoadKanto().then(ok => ok && window.wpKanto.available()).then(on => { // primeira vez neste aparelho: as abas entram quando o servidor responde
      wpDailyOn = !!on; if (backdrop.isConnected) backdrop.querySelectorAll('.wp-tab[data-tab="agenda"], .wp-tab[data-tab="quem"]').forEach(x => { x.hidden = !on; });
    });
    const soloBtn = backdrop.querySelector('.ws-open');
    if (soloBtn) soloBtn.addEventListener('click', () => { wpCloseModal(backdrop); window.wsSolo.open(); });
    backdrop.querySelectorAll('.wp-tab').forEach(t => {
      t.classList.toggle('wp-tab-active', t.dataset.tab === tab);
      t.addEventListener('click', () => {
        backdrop.querySelectorAll('.wp-tab').forEach(x => x.classList.remove('wp-tab-active'));
        t.classList.add('wp-tab-active');
        backdrop.querySelector('.wp-panel-dex').style.display = t.dataset.tab === 'dex' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-agenda').style.display = t.dataset.tab === 'agenda' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-quem').style.display = t.dataset.tab === 'quem' ? 'block' : 'none';
        if (['dex', 'agenda', 'quem'].includes(t.dataset.tab)) showDaily(t.dataset.tab);
        backdrop.querySelector('.wp-panel-mochila').style.display = t.dataset.tab === 'mochila' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-inv').style.display = t.dataset.tab === 'inv' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-help').style.display = t.dataset.tab === 'help' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-ev').style.display = t.dataset.tab === 'ev' ? 'block' : 'none';
        backdrop.querySelector('.wp-panel-missoes').style.display = t.dataset.tab === 'missoes' ? 'block' : 'none';
        if (t.dataset.tab === 'mochila') wpRenderMochilaGrid(mochilaPanel);
        if (t.dataset.tab === 'missoes') wpRenderMissions(backdrop.querySelector('.wp-panel-missoes'));
        if (t.dataset.tab === 'ev') wpRenderEventAdmin(backdrop.querySelector('.wp-panel-ev'));
      });
    });

    if (['dex', 'agenda', 'quem'].includes(tab)) showDaily(tab);
    if (tab === 'mochila') wpRenderMochilaGrid(mochilaPanel);
    if (tab === 'missoes') wpRenderMissions(backdrop.querySelector('.wp-panel-missoes'));
    if (tab === 'ev') wpRenderEventAdmin(backdrop.querySelector('.wp-panel-ev'));
    wpEventTickUI();
  }

  // ── Mochila: grid de indivíduos + detalhe de stats ──────────────
  async function wpRenderMochilaGrid(container) {
    if (!wpHasClient() || !wpUid()) {
      container.innerHTML = `<div class="wp-bp-empty">Faça login pra ter uma mochila — ela vive na sua conta, não no aparelho.</div>`;
      return;
    }
    container.innerHTML = `<div class="wp-bp-empty">Carregando…</div>`;
    if (!wpBackpackLoaded) await wpFetchBackpack();

    if (wpBackpack.length === 0) {
      container.innerHTML = `<div class="wp-bp-empty">Sua mochila está vazia — capture algum Pokémon pra guardar o primeiro aqui.</div>`;
      return;
    }

    if (!wpPendingChecked) await wpFetchPending(false);
    const pendBanner = wpPendingAlive()
      ? `<div class="wp-bp-full-banner wp-pend-banner">${wpIco('bag', 14)} <span>${esc(wpPendingName(wpPending))} está esperando uma vaga na mochila.</span> <button type="button" class="wp-bp-btn" id="wp-pend-open">Escolher quem sai</button></div>`
      : '';
    const fullBanner = wpBackpack.length >= wpBackpackCap
      ? `<div class="wp-bp-full-banner">Mochila cheia (${wpBackpack.length}/${wpBackpackCap}). Na próxima captura você escolhe quem sai para o novo entrar (ou abre mão dele).</div>`
      : '';

    if (!wpLoadoutLoaded) await wpFetchLoadout();
    await wpFetchCandies();

    const capNow = wpMinAvg();
    const bad = wpTeamBelowMin();
    const capBar = `<div class="wp-cap-bar">
      <span class="wp-cap-lbl">${wpIco('sliders', 14)} Média mínima pra ficar na mochila</span>
      <input type="number" id="wp-cap-input" class="wp-cap-input" min="1" max="100" value="${capNow !== null ? capNow : WP_MIN_AVG_DEFAULT}" aria-label="Média mínima de stats para o Pokémon ficar na mochila">
      <button type="button" id="wp-cap-btn" class="wp-bp-btn">${capNow !== null ? 'Desligar' : 'Ligar'}</button>
      <span class="wp-cap-note">${capNow !== null ? `Pokémon com média abaixo de ${capNow} voltam pra natureza ao capturar (a captura vale na Pokédex e dá XP) e não entram no time. Vale só pra você.` : 'Desligado — qualquer Pokémon fica na mochila e pode ir pro time.'}</span>
      ${capNow !== null && wpBackpack.some(e => wpBelowMin(e)) ? `<button type="button" id="wp-cap-purge" class="wp-bp-btn wp-bp-btn-danger">Liberar os ${wpBackpack.filter(e => wpBelowMin(e)).length} abaixo do mínimo</button>` : ''}
    </div>
    ${bad.length ? `<div class="wp-bp-full-banner">${bad.length === 1 ? '1 Pokémon do seu time está' : bad.length + ' Pokémon do seu time estão'} abaixo do mínimo (${bad.map(e => `${esc(wpBackpackDisplayName(e))} ${wpStatAvg(e)}`).join(', ')}). Troque quando quiser — a batalha continua liberada.</div>` : ''}`;

    // 23/12/2026 (item 13): saldo de doces no topo da mochila
    const candyBar = `<div class="wp-sub wp-candy-bar">${wpIco('candy', 14)} Doces: <b>${wpCandies}</b> · abra um Pokémon para dar XP, treinar ou evoluir</div>`;
    container.innerHTML = pendBanner + fullBanner + candyBar + capBar + `<div class="wp-grid">${wpBackpack.map(entry => {
      const meta = WP_RARITY_META[entry.rarity];
      const isPrincipal = wpLoadout.principal_id === entry.id;
      const isTeam = (wpLoadout.team_ids || []).includes(entry.id);
      const tags = (isPrincipal ? wpIco('star', 12) : '') + (isTeam ? wpIco('shield', 12) : '');
      const over = wpBelowMin(entry);
      return `<div class="wp-cell wp-bp-cell ${entry.exceptional ? 'wp-bp-exceptional' : ''} ${over ? 'wp-bp-over' : ''}" data-id="${entry.id}" ${over ? `title="Média ${wpStatAvg(entry)} — abaixo do seu mínimo de ${capNow}"` : ''}>
        ${entry.exceptional ? `<span class="wp-bp-exceptional-tag" title="Espécime Perfeito">${wpIco('gem', 12)}</span>` : ''}
        ${entry.shiny ? `<span class="wp-shiny-tag wp-shiny-tag-bp" title="Shiny">${wpIco('sparkle', 11)}</span>` : ''}
        ${tags ? `<span class="wp-bp-cell-tags">${tags}</span>` : ''}
        ${wpMonImg(entry.dex, entry.shiny, 'alt="" loading="lazy" decoding="async"')}
        <div class="wp-bp-nick">${esc(wpBackpackDisplayName(entry))}</div>
        <div class="wp-r" style="color:${meta.color}">${meta.label}${over ? ` · ${wpIco('down', 10)} ${wpStatAvg(entry)}` : ''}</div>
      </div>`;
    }).join('')}</div>`;

    const capInput = container.querySelector('#wp-cap-input');
    const applyCap = (n) => { wpSetMinAvg(n); wpRenderMochilaGrid(container); };
    const pendBtn = container.querySelector('#wp-pend-open');
    if (pendBtn) pendBtn.addEventListener('click', () => wpOpenPendingChooser());
    container.querySelector('#wp-cap-btn').addEventListener('click', () => {
      if (wpMinAvg() !== null) { applyCap(null); return; }
      const v = Math.round(Number(capInput.value));
      applyCap(Number.isFinite(v) && v >= 1 && v <= 100 ? v : WP_MIN_AVG_DEFAULT);
    });
    const purgeBtn = container.querySelector('#wp-cap-purge');
    if (purgeBtn) purgeBtn.addEventListener('click', async () => {
      const inTeam = new Set([wpLoadout.principal_id, ...(wpLoadout.team_ids || [])].filter(Boolean));
      const victims = wpBackpack.filter(e => wpBelowMin(e) && !inTeam.has(e.id));
      const kept = wpBackpack.filter(e => wpBelowMin(e) && inTeam.has(e.id)).length;
      if (!victims.length) { wpToastRaw('sliders', 'Os que estão abaixo do mínimo estão no seu time — tire-os do time primeiro.', false); return; }
      const lista = victims.slice(0, 12).map(e => `${wpBackpackDisplayName(e)} (${wpStatAvg(e)})`).join(', ') + (victims.length > 12 ? '…' : '');
      if (!confirm(`Liberar ${victims.length} Pokémon abaixo de ${capNow} de média pra sempre?\n\n${lista}\n\nNão dá pra desfazer.` + (kept ? `\n(${kept} abaixo do mínimo estão no time e ficam de fora.)` : ''))) return;
      purgeBtn.disabled = true; purgeBtn.textContent = 'Liberando…';
      let ok = 0;
      for (const e of victims) { if (await wpReleaseBackpack(e.id)) ok++; }
      wpToastRaw('bag', `${ok} Pokémon voltaram pra natureza.`, true);
      wpRenderMochilaGrid(container);
    });
    capInput.addEventListener('change', () => {
      if (wpMinAvg() === null) return; // desligado: o número só vale quando ligar
      const v = Math.round(Number(capInput.value));
      if (Number.isFinite(v) && v >= 1 && v <= 100) applyCap(v);
    });

    container.querySelectorAll('.wp-bp-cell').forEach(cell => {
      cell.addEventListener('click', () => {
        const entry = wpBackpack.find(b => b.id === cell.dataset.id);
        if (entry) wpRenderBackpackDetail(container, entry);
      });
    });
  }

  // ── Evolução com doces (23/12/2026, item 19) ───────────────────
  // O servidor diz para onde dá para evoluir, quanto custa e como ficam os stats (wild_evolution_options);
  // quem decide e cobra é o wild_evolve. Aqui só mostra e pede confirmação.
  async function wpLoadEvolveBox(container, entry) {
    const box = container.querySelector('[data-evo-box]');
    if (!box || !wpHasClient() || !wpUid()) return;
    const { data, error } = await sbClient.rpc('wild_evolution_options', { p_backpack_id: entry.id });
    if (!box.isConnected) return;
    if (error || !data) { box.innerHTML = ''; return; } // servidor ainda sem o item 19: não mostra nada
    if (typeof data.candies === 'number') wpCandies = data.candies;
    const opts = data.options || [];
    entry.xp = Number(data.xp != null ? data.xp : entry.xp) || 0;
    entry._xpNeed = opts.length ? Number(data.need) || null : null;
    entry._xpFinal = !opts.length;
    wpPaintXpBar(container, entry);
    if (!opts.length) {
      box.innerHTML = `<div class="wp-sub" style="margin:0">${wpIco('evolve', 14)} Este Pokémon não tem evolução em Kanto.</div>`;
      return;
    }
    const avgNow = wpStatAvg(entry);
    const xpNow = Number(data.xp != null ? data.xp : entry.xp) || 0, need = Number(data.need) || 0;
    entry.xp = xpNow;
    const ready = opts.some(o => o.can);
    box.innerHTML = `<div class="wp-train-head">${wpIco('evolve', 15)} <b>Evoluir</b> <span class="wp-sub" style="margin:0">XP ${xpNow}/${need}</span></div>
      ${opts.map(o => {
        const meta = WP_RARITY_META[o.rarity] || WP_RARITY_META.comum;
        const after = Object.assign({}, entry, o.stats || {});
        const avgNew = wpStatAvg(after);
        return `<div class="wp-evo-opt">
          <img src="${wpSpriteUrl(o.dex)}" alt="" loading="lazy" decoding="async">
          <div class="wp-evo-info"><b>${esc(o.name)}</b> · <span style="color:${meta.color}">${meta.label}</span><br>
            Média ${avgNow} → <span class="${avgNew > avgNow ? 'wp-evo-up' : ''}">${avgNew}</span> · precisa de ${o.need} XP</div>
          <button type="button" class="wp-bp-btn wp-evo-btn" data-to="${esc(o.slug)}" ${o.can ? '' : 'disabled'}>Evoluir</button>
        </div>`;
      }).join('')}
      <div class="wp-sub wp-train-note" style="margin:4px 0 0">${ready ? 'Ele vira a nova espécie, guarda a sorte da captura, o treino e o XP, e nenhum atributo diminui. A forma nova entra na Pokédex. Não tem volta.' : `Faltam ${Math.max(0, need - xpNow)} XP. Ganhe XP lutando no mapa de Kanto ou dando doces a ele.`}</div>`;
    box.querySelectorAll('.wp-evo-btn').forEach(btn => btn.addEventListener('click', async () => {
      const to = btn.dataset.to;
      const opt = opts.find(o => o.slug === to) || {};
      if (!btn.classList.contains('wp-bp-confirm')) {
        box.querySelectorAll('.wp-evo-btn.wp-bp-confirm').forEach(b => { b.classList.remove('wp-bp-confirm'); b.textContent = 'Evoluir'; });
        btn.classList.add('wp-bp-confirm');
        btn.textContent = 'Evoluir agora? Não tem volta';
        return;
      }
      box.querySelectorAll('.wp-evo-btn').forEach(b => { b.disabled = true; });
      btn.textContent = 'Evoluindo…';
      const oldName = wpBackpackDisplayName(entry);
      const { data: r, error: e } = await sbClient.rpc('wild_evolve', { p_backpack_id: entry.id, p_to_slug: to });
      if (e || !r || !r.ok) {
        wpToastRaw('alert', (e && e.message) || 'Não deu pra evoluir agora, tenta de novo.', false);
        await wpFetchCandies();
      } else {
        wpCandies = r.candies;
        Object.assign(entry, r.entry);
        entry._xpNeed = r.entry && r.entry.xp_need ? Number(r.entry.xp_need) : null; entry._xpFinal = !entry._xpNeed;
        const rec = wpBackpack.find(b => b.id === entry.id);
        if (rec && rec !== entry) Object.assign(rec, r.entry);
        if (r.new_in_dex && !wpCatches[r.to]) { wpCatches[r.to] = { count: 1, firstCaughtAt: Date.now() }; wpSaveCatches(); }
        wpUpdateBadge();
        wpToastRaw('star', `${esc(oldName)} evoluiu para ${esc(r.to_name || opt.name || to)}!${r.new_in_dex ? ' Novo na Pokédex.' : ''}`, true);
      }
      wpRenderBackpackDetail(container, entry);
    }));
  }

  // 29/12/2026: barra de XP. A meta vem do servidor (wild_evolution_options): 300 no 1º estágio, 900 no 2º.
  function wpXpBarHtml(entry) {
    const xp = Number(entry.xp) || 0, need = entry._xpNeed, final = entry._xpFinal;
    const pct = need ? Math.min(100, Math.round(xp * 100 / need)) : final ? 100 : 0;
    const label = need ? (xp >= need ? `XP ${xp}/${need} · pronto para evoluir!` : `XP ${xp}/${need} · faltam ${need - xp} para evoluir`)
      : final ? `XP ${xp} · não evolui em Kanto` : `XP ${xp}`;
    return `<div class="wp-xpbar${need && xp >= need ? ' is-ready' : ''}${final ? ' is-final' : ''}" data-xpbar role="progressbar" aria-valuemin="0" aria-valuemax="${need || 100}" aria-valuenow="${need ? Math.min(xp, need) : pct}" aria-label="XP do Pokémon">
      <span class="wp-xpbar-track"><span class="wp-xpbar-fill" style="width:${pct}%"></span></span>
      <span class="wp-xpbar-lbl">${label}</span></div>`;
  }
  function wpPaintXpBar(container, entry) {
    const el = container.querySelector('[data-xpbar]');
    if (el) el.outerHTML = wpXpBarHtml(entry);
  }
  function wpRenderBackpackDetail(container, entry) {
    const meta = WP_RARITY_META[entry.rarity];
    const statsHtml = WP_STAT_ORDER.map(k => `<div class="wp-statbar-row">
      <span class="wp-statbar-label">${WP_STAT_LABELS[k]}</span>
      <span class="wp-statbar-track"><span class="wp-statbar-fill" style="width:${entry[k]}%"></span></span>
      <span class="wp-statbar-val">${entry[k]}${entry['t_' + k] ? `<small class="wp-trained"> (+${entry['t_' + k]})</small>` : ''}</span>
    </div>`).join('');
    // 23/12/2026 (item 13): treino com doces
    const trained = wpTrainedTotal(entry);
    const trainBtns = WP_STAT_ORDER.map(k => {
      const t = entry['t_' + k] || 0;
      const off = wpCandies < 1 || trained >= 15 || t >= 5 || entry[k] >= 100;
      return `<button type="button" class="wp-bp-btn wp-train-btn" data-stat="${k}" ${off ? 'disabled' : ''}>${WP_STAT_LABELS[k]}${t ? ` +${t}/5` : ''}</button>`;
    }).join('');
    const trainHtml = `<div class="wp-train-box">
      <div class="wp-train-head">${wpIco('candy', 15)} <b>Treinar</b> <span class="wp-sub" style="margin:0">Doces: ${wpCandies} · Treino deste Pokémon: +${trained}/15</span></div>
      <div class="wp-train-row">${trainBtns}</div>
      <div class="wp-sub wp-train-note" style="margin:4px 0 0">${trained >= 15 ? 'Este Pokémon chegou ao limite de treino.' : wpCandies < 1 ? 'Sem doces. Você ganha doces com o progresso nos fichários, sleeves, moedas e decks, e com as missões.' : 'Cada doce dá de +1 a +3 no atributo escolhido. O doce usado não volta.'}</div>
    </div>`;
    // 29/12/2026: XP do Pokémon e doces (cada doce = 50 XP e atrai a espécie por 24 h)
    const lure = wpLureOf(entry.pokemon_slug);
    const feedHtml = `<div class="wp-train-box wp-xp-box">
      <div class="wp-train-head">${wpIco('candy', 15)} <b>XP e doces</b> <span class="wp-sub" style="margin:0">Doces: ${wpCandies}</span></div>
      ${wpXpBarHtml(entry)}
      <div class="wp-train-row">
        <button type="button" class="wp-bp-btn wp-feed-btn" data-qty="1" ${wpCandies < 1 ? 'disabled' : ''}>Dar 1 doce (+50 XP)</button>
        <button type="button" class="wp-bp-btn wp-feed-btn" data-qty="5" ${wpCandies < 5 ? 'disabled' : ''}>Dar 5 (+250 XP)</button>
      </div>
      <div class="wp-sub wp-train-note" style="margin:4px 0 0">${lure ? `Atraindo ${esc(wpSpeciesName(entry.pokemon_slug))}: mais chance de aparecer até ${new Date(lure.expires_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (${lure.candies}/10 doces).` : 'Cada doce dá 50 XP e deixa esta espécie mais fácil de aparecer para você por 24 horas.'}</div>
    </div>`;
    const caughtDate = new Date(entry.caught_at).toLocaleDateString('pt-BR');
    // Média geral (04/09/2026, pedido do Eduardo) — mesmo número do toast
    // de captura, mas maior/destacado aqui: um card próprio acima das 5
    // barras, não só mais uma linha igual às outras.
    const avg = wpStatAvg(entry);

    container.innerHTML = `
      <div class="wp-bp-detail-head">
        ${wpMonImg(entry.dex, entry.shiny)}
        <div style="flex:1">
          <input class="wp-bp-nick-input" maxlength="24" value="${esc(wpBackpackDisplayName(entry))}" placeholder="Apelido">
          <div class="wp-sub" style="margin:4px 0 0"><span style="color:${meta.color}">${meta.label}</span> · capturado em ${caughtDate}</div>
        </div>
      </div>
      ${entry.shiny ? `<div class="wp-bp-full-banner wp-shiny-banner">${wpIco('sparkle', 14)} Shiny — cor rara e brilho. Os atributos são os mesmos de um ${esc((WP_KANTO151.find(m => m.d === entry.dex) || {}).n || 'Pokémon')} normal.</div>` : ''}
      ${entry.exceptional ? `<div class="wp-bp-full-banner">${wpIco('gem', 14)} Espécime Perfeito — nasceu com a sorte entre as 5% melhores da espécie.</div>` : ''}
      <div class="wp-sub" style="margin:6px 0 0">Os atributos seguem a base da espécie${WP_RARITY_STAT_PCT[entry.rarity] ? `, com bônus de +${{ rara: 5, especial: 10, ultra_rara: 18 }[entry.rarity] || 0} pontos e +${WP_RARITY_STAT_PCT[entry.rarity]}% por ser ${meta.label.toLowerCase()}` : ''}.</div>
      <div class="wp-bp-avg-card">
        <span class="wp-bp-avg-label">Média Geral</span>
        <span class="wp-bp-avg-val">${avg}</span>
      </div>
      ${statsHtml}
      ${feedHtml}
      ${trainHtml}
      <div class="wp-train-box wp-evo-box" data-evo-box></div>
      ${wpBelowMin(entry) ? `<div class="wp-bp-full-banner">Média ${avg} — abaixo do seu mínimo de ${wpMinAvg()}. ${(wpLoadout.principal_id === entry.id || (wpLoadout.team_ids || []).includes(entry.id)) ? 'Ele ainda está no time; tire e libere quando quiser.' : 'Não dá pra colocar no time.'}</div>` : ''}
      <div class="wp-bp-tag-row">
        <div class="wp-bp-tag-btn ${wpLoadout.principal_id === entry.id ? 'wp-bp-tag-active' : ''}" data-act="principal">${wpIco('star', 14)} Principal (1x1)</div>
        <div class="wp-bp-tag-btn ${(wpLoadout.team_ids || []).includes(entry.id) ? 'wp-bp-tag-active' : ''}" data-act="team">${wpIco('shield', 14)} Equipe (3x3)</div>
      </div>
      <div class="wp-bp-actions">
        <div class="wp-bp-btn wp-bp-btn-back" data-act="back">${wpIco('back', 14)} Voltar</div>
        <div class="wp-bp-btn wp-bp-btn-danger" data-act="release">Liberar</div>
      </div>
    `;

    container.querySelector('[data-act="principal"]').addEventListener('click', async () => {
      await wpTogglePrincipal(entry.id);
      wpRenderBackpackDetail(container, entry);
    });
    container.querySelector('[data-act="team"]').addEventListener('click', async () => {
      await wpToggleTeamMember(entry.id);
      wpRenderBackpackDetail(container, entry);
    });

    const nickInput = container.querySelector('.wp-bp-nick-input');
    nickInput.addEventListener('blur', async () => {
      const val = nickInput.value.trim();
      if (val === wpBackpackDisplayName(entry)) return;
      await wpRenameBackpack(entry.id, val);
    });
    nickInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nickInput.blur(); });

    container.querySelector('[data-act="back"]').addEventListener('click', () => wpRenderMochilaGrid(container));

    container.querySelectorAll('.wp-train-btn').forEach(btn => btn.addEventListener('click', async () => {
      const k = btn.dataset.stat;
      if (!btn.classList.contains('wp-bp-confirm')) {
        container.querySelectorAll('.wp-train-btn.wp-bp-confirm').forEach(b => { b.classList.remove('wp-bp-confirm'); b.textContent = WP_STAT_LABELS[b.dataset.stat] + ((entry['t_' + b.dataset.stat] || 0) ? ` +${entry['t_' + b.dataset.stat]}/5` : ''); });
        btn.classList.add('wp-bp-confirm');
        btn.textContent = `Usar 1 doce em ${WP_STAT_LABELS[k]}?`;
        return;
      }
      container.querySelectorAll('.wp-train-btn').forEach(b => { b.disabled = true; });
      btn.textContent = 'Treinando…';
      const { data, error } = await sbClient.rpc('wild_train', { p_backpack_id: entry.id, p_stat: k });
      if (error || !data) {
        wpToastRaw('alert', (error && error.message) ? esc(error.message) : 'Não deu pra treinar agora, tenta de novo.', false);
        await wpFetchCandies();
      } else {
        wpCandies = data.candies;
        Object.assign(entry, data.entry);
        const rec = wpBackpack.find(b => b.id === entry.id);
        if (rec && rec !== entry) Object.assign(rec, data.entry);
        wpToastRaw('candy', `+${data.gain} em ${WP_STAT_LABELS[k]}! ${esc(wpBackpackDisplayName(entry))} agora tem ${entry[k]}.`, true);
        wpMissionsAfterAction();
      }
      wpRenderBackpackDetail(container, entry);
    }));

    container.querySelectorAll('.wp-feed-btn').forEach(btn => btn.addEventListener('click', async () => {
      const qty = Number(btn.dataset.qty) || 1;
      if (!btn.classList.contains('wp-bp-confirm')) {
        container.querySelectorAll('.wp-feed-btn.wp-bp-confirm').forEach(b => { b.classList.remove('wp-bp-confirm'); b.textContent = b.dataset.qty === '1' ? 'Dar 1 doce (+50 XP)' : 'Dar 5 (+250 XP)'; });
        btn.classList.add('wp-bp-confirm');
        btn.textContent = `Usar ${qty} ${qty === 1 ? 'doce' : 'doces'}?`;
        return;
      }
      container.querySelectorAll('.wp-feed-btn').forEach(b => { b.disabled = true; });
      btn.textContent = 'Dando…';
      const { data, error } = await sbClient.rpc('wild_candy_feed', { p_backpack_id: entry.id, p_qty: qty });
      if (error || !data || !data.ok) {
        wpToastRaw('alert', (error && error.message) ? esc(error.message) : 'Não deu pra dar o doce agora, tenta de novo.', false);
        await wpFetchCandies();
      } else {
        wpCandies = data.candies; entry.xp = data.xp; if (data.need) entry._xpNeed = Number(data.need);
        const rec = wpBackpack.find(b => b.id === entry.id); if (rec && rec !== entry) rec.xp = data.xp;
        if (data.lure) wpLures[data.lure.slug] = data.lure;
        const ready = data.need && data.xp >= data.need;
        wpToastRaw('candy', `+${data.gained} XP para ${esc(wpBackpackDisplayName(entry))}${data.need ? ` (${data.xp}/${data.need})` : ''}. A espécie vai aparecer mais por 24 h.${ready ? ' Já pode evoluir!' : ''}`, true);
      }
      wpRenderBackpackDetail(container, entry);
    }));

    wpLoadEvolveBox(container, entry); // item 19

    const releaseBtn = container.querySelector('[data-act="release"]');
    releaseBtn.addEventListener('click', () => {
      if (!releaseBtn.classList.contains('wp-bp-confirm')) {
        releaseBtn.classList.add('wp-bp-confirm');
        releaseBtn.textContent = trained ? `Confirmar? O treino (+${trained}) se perde` : 'Confirmar? Não dá pra desfazer';
        return;
      }
      releaseBtn.textContent = 'Liberando…';
      wpReleaseBackpack(entry.id).then((ok) => {
        if (ok) {
          wpToastRaw('bag', `${esc(wpBackpackDisplayName(entry))} voltou pra natureza.${ok.candy_gained ? ` Você ganhou 1 doce (agora tem ${wpCandies}).` : ''}`, true);
          wpRenderMochilaGrid(container);
        } else {
          wpToastRaw('alert', 'Não deu pra liberar agora, tenta de novo.', false);
        }
      });
    });
  }

  // ── Arena: botão + batalha ──────────────────────────────────────
  let wpArenaEl = null;

  function wpBuildArenaButton() {
    if (wpArenaEl) return;
    wpArenaEl = document.createElement('div');
    wpArenaEl.className = 'wp-arena-btn';
    wpArenaEl.setAttribute('role', 'button'); wpArenaEl.setAttribute('tabindex', '0'); wpArenaEl.setAttribute('data-wp-kb', '1');
    wpArenaEl.textContent = 'Batalhar';
    wpArenaEl.addEventListener('click', wpStartBattle);
    wpEnsurePanel().prepend(wpArenaEl);
    wpUpdateArenaButton();
    wpApplyMinimized();
  }

  function wpUpdateArenaButton() {
    if (!wpArenaEl) return;
    setTimeout(wpSyncModalActions, 0);
    if (!wpHasClient() || !wpUid()) {
      // 17/10/2026: visitante não batalha — o balão "Faça login pra batalhar" ficava fixo por cima do conteúdo
      // (celular) e da sidebar (desktop). Some até haver login; o convite pra criar conta é a faixa de
      // boas-vindas da Início.
      wpArenaEl.textContent = 'Faça login pra batalhar';
      wpArenaEl.classList.add('wp-arena-disabled');
      wpArenaEl.style.display = 'none';
      return;
    }
    wpArenaEl.style.display = '';
    if (!wpLoadoutLoaded) {
      wpArenaEl.textContent = 'Batalhar';
      wpArenaEl.classList.remove('wp-arena-disabled');
      return;
    }
    if (!wpLoadoutReady()) {
      wpArenaEl.textContent = 'Defina sua Equipe';
      wpArenaEl.classList.add('wp-arena-disabled');
    } else {
      const record = (wpLoadout.wins != null) ? ` (${wpLoadout.wins}V-${wpLoadout.losses}D)` : '';
      wpArenaEl.textContent = `Batalhar${record}`;
      wpArenaEl.classList.remove('wp-arena-disabled');
    }
  }

  async function wpStartBattle() {
    if (wpBattleBusy) return;
    if (!wpHasClient() || !wpUid()) { wpToastRaw('swords', 'Faça login pra batalhar.', false); return; }
    if (!wpLoadoutLoaded) await wpFetchLoadout();
    if (!wpLoadoutReady()) {
      wpToastRaw('shield', 'Defina seu Pokémon Principal e sua Equipe de 3 na mochila primeiro.', false);
      wpOpenDex('mochila');
      return;
    }
    wpBattleBusy = true;
    const original = wpArenaEl.textContent;
    wpArenaEl.textContent = 'Buscando rival…';
    wpArenaEl.classList.add('wp-arena-disabled');

    // 23/12/2026 (itens 10 e 11): batalha por turnos. O servidor sorteia o rival, mostra as duas equipes e
    // resolve cada rodada (battle_start / battle_set_order / battle_turn); aqui só desenhamos e mandamos a jogada.
    const { data, error } = await sbClient.rpc('battle_start');

    wpBattleBusy = false;
    if (error) {
      wpToastRaw('alert', esc(error.message), false);
      wpUpdateArenaButton();
      return;
    }
    wpUpdateArenaButton();
    wpTbOpen(data);
  }

  // nomes dos tipos (mesma tabela do modo solo). 23/12/2026: voltou aqui depois que a limpeza do duelo antigo levou junto
  const WP_TYPE_NAMES = { n: 'Normal', f: 'Fogo', w: 'Água', e: 'Elétrico', g: 'Planta', i: 'Gelo', l: 'Lutador', p: 'Veneno',
    t: 'Terra', v: 'Voador', y: 'Psíquico', b: 'Inseto', r: 'Pedra', h: 'Fantasma', d: 'Dragão' };

  // ── Batalha por turnos (23/12/2026, itens 10 e 11) ──────────────────────────────────────
  // balanço 23/12/2026: os números vêm do servidor (view.rules, de wp_tb_rules); estes só valem se ele não mandar
  let WP_TB_POWER = [20, 45, 72];
  let WP_TB_COST = [0, 2, 3];
  let WP_TB_GUARD = { pct: 60, energy: 1, twice: false };
  const WP_TB_LABEL = ['Fraco', 'Médio', 'Forte'];
  function wpTbRules(view) {
    const r = view && view.rules;
    if (!r) return;
    if (Array.isArray(r.power) && r.power.length === 3) WP_TB_POWER = r.power.map(Number);
    if (Array.isArray(r.cost) && r.cost.length === 3) WP_TB_COST = r.cost.map(Number);
    if (r.guard != null) WP_TB_GUARD = { pct: Math.round(100 - Number(r.guard) * 100), energy: Number(r.guard_energy) || 0, twice: !!r.guard_twice };
  }
  function wpTbTypesHtml(types) {
    return String(types || '').split('').filter(t => WP_TYPE_NAMES[t]).map(t => `<span class="wp-tb-type">${WP_TYPE_NAMES[t]}</span>`).join('');
  }
  function wpTbAvg(f) { return Math.round((f.hpstat + f.atk + f.def + f.spd + f.crit) / 5); }
  function wpTbCard(f, extra) {
    const meta = WP_RARITY_META[f.rarity] || WP_RARITY_META.comum;
    return `<div class="wp-tb-card ${extra || ''}">
      ${wpMonImg(f.dex, f.shiny)}
      <div class="wp-tb-card-txt"><b>${esc(f.name || f.species)}</b><span style="color:${meta.color}">${meta.label}</span>
        <div>${wpTbTypesHtml(f.types)}</div><small>Média ${wpTbAvg(f)} · Vida ${f.max}</small></div>
    </div>`;
  }
  function wpTbFighterHtml(f, side) {
    const pct = Math.max(0, Math.round(f.hp / f.max * 100));
    const pips = Array.from({ length: 5 }, (_, i) => `<i class="${i < f.energy ? 'on' : ''}"></i>`).join('');
    return `<div class="wp-tb-fighter" data-side="${side}">
      <div class="wp-tb-spot">${wpMonImg(f.dex, f.shiny, `alt="" class="${side === 'p' ? 'wp-tb-mine' : ''}"`)}</div>
      <div class="wp-n">${side === 'p' ? 'Você' : 'Rival'} — ${esc(f.name || f.species)}</div>
      <div>${wpTbTypesHtml(f.types)}</div>
      <div class="wp-battle-hpbar-track"><div class="wp-battle-hpbar-fill ${pct < 30 ? 'wp-battle-low' : ''}" style="width:${pct}%"></div></div>
      <div class="wp-tb-hp">${f.hp}/${f.max}</div>
      <div class="wp-tb-energy" aria-label="Energia ${f.energy} de 5">${pips}</div>
      ${f.g && !WP_TB_GUARD.twice ? `<div class="wp-sub wp-tb-guarded">defendeu: não pode defender agora</div>` : ''}
    </div>`;
  }
  function wpTbBench(list, cur, side) {
    if (list.length < 2) return '';
    return `<div class="wp-tb-bench" data-side="${side}">${list.map((f, i) => `<img src="${wpSpriteUrl(f.dex, f.shiny)}" alt="" title="${esc(f.name || f.species)}${f.shiny ? ' (shiny)' : ''}" class="${f.hp <= 0 ? 'out' : ''} ${i === cur ? 'cur' : ''}">`).join('')}</div>`;
  }

  function wpTbOpen(view) {
    const backdrop = document.createElement('div');
    backdrop.className = 'wp-modal-backdrop';
    backdrop.innerHTML = `<div class="wp-modal wp-battle-modal wp-tb-modal">
      <button class="wp-close" aria-label="Fechar">${wpIco('x', 18)}</button>
      <h3>Arena</h3>
      <div class="wp-battle-format">${view.format === '1x1' ? 'Duelo 1x1' : 'Batalha em Equipe 3x3'} contra ${esc(view.rival_name || 'Treinador')}</div>
      <div class="wp-tb-body"></div>
    </div>`;
    document.body.appendChild(backdrop);
    wpSyncClock();
    const ctx = { backdrop, view, busy: false, closeArmed: false, order: [] };
    backdrop.querySelector('.wp-close').addEventListener('click', () => wpTbClose(ctx));
    wpMakeDialog(backdrop, () => wpTbClose(ctx)); // Esc = X: no meio da luta, pede confirmação antes de desistir
    wpTbRender(ctx);
  }

  async function wpTbClose(ctx) {
    if (ctx.view.status === 'done') { wpCloseModal(ctx.backdrop); return; }
    if (!ctx.closeArmed) {
      ctx.closeArmed = true;
      const n = ctx.backdrop.querySelector('.wp-tb-note');
      if (n) n.textContent = 'Fechar agora conta como derrota. Toque no X (ou aperte Esc) de novo para desistir.';
      return;
    }
    try { await sbClient.rpc('battle_forfeit', { p_session: ctx.view.session_id }); } catch (e) {}
    wpCloseModal(ctx.backdrop);
    wpFetchLoadout().then(wpUpdateArenaButton).catch(() => {});
  }

  function wpTbRender(ctx) {
    const v = ctx.view, body = ctx.backdrop.querySelector('.wp-tb-body');
    wpTbRules(v);
    if (v.status === 'order' && v.format === '1x1') {
      // balanço 23/12/2026: no 1x1 escolhe quem entra contra o rival (Principal ou um da Equipe)
      body.innerHTML = `
        <div class="wp-sub">Seu rival:</div>
        <div class="wp-tb-row">${v.foes.map(f => wpTbCard(f)).join('')}</div>
        <div class="wp-sub" style="margin-top:12px">Escolha quem entra (toque no Pokémon):</div>
        <div class="wp-tb-row wp-tb-pick">${v.team.map((f, i) => `<div role="button" tabindex="0" data-wp-kb="1" data-i="${i}" class="wp-tb-pickable" aria-label="${esc(f.name || f.species)}${i === 0 ? ', Principal' : ''}">${i === 0 ? '<span class="wp-tb-pos">Principal</span>' : ''}${wpTbCard(f)}</div>`).join('')}</div>
        <div class="wp-sub wp-tb-note">Leia os tipos: quem tem vantagem bate 50% mais forte.</div>`;
      body.querySelectorAll('.wp-tb-pickable').forEach(el => el.addEventListener('click', async () => {
        if (ctx.busy) return; ctx.busy = true;
        const { data, error } = await sbClient.rpc('battle_set_order', { p_session: v.session_id, p_order: [+el.dataset.i] });
        ctx.busy = false;
        if (error) { wpToastRaw('alert', esc(error.message), false); return; }
        ctx.view = Object.assign(data, { rival_name: v.rival_name });
        wpTbRender(ctx);
      }));
      return;
    }
    if (v.status === 'order') {
      body.innerHTML = `
        <div class="wp-sub">Equipe do rival, na ordem em que entra:</div>
        <div class="wp-tb-row">${v.foes.map(f => wpTbCard(f)).join('')}</div>
        <div class="wp-sub" style="margin-top:12px">Sua equipe: toque nos Pokémon na ordem em que você quer que entrem.</div>
        <div class="wp-tb-row wp-tb-pick">${v.team.map((f, i) => {
          const pos = ctx.order.indexOf(i);
          return `<div role="button" tabindex="0" data-wp-kb="1" data-i="${i}" class="wp-tb-pickable" aria-label="${esc(f.name || f.species)}${pos >= 0 ? ', ' + (pos + 1) + 'º' : ''}">${pos >= 0 ? `<span class="wp-tb-pos">${pos + 1}º</span>` : ''}${wpTbCard(f, pos >= 0 ? 'sel' : '')}</div>`;
        }).join('')}</div>
        <div class="wp-tb-actions">
          <button class="wp-bp-btn wp-tb-go" ${ctx.order.length === 3 ? '' : 'disabled'}>Começar</button>
          <button class="wp-bp-btn wp-tb-keep">Manter a ordem</button>
        </div>
        <div class="wp-sub wp-tb-note">Leia os tipos: quem tem vantagem bate 50% mais forte.</div>`;
      body.querySelectorAll('.wp-tb-pickable').forEach(el => el.addEventListener('click', () => {
        const i = +el.dataset.i, at = ctx.order.indexOf(i);
        if (at >= 0) ctx.order.splice(at, 1); else ctx.order.push(i);
        wpTbRender(ctx);
      }));
      const send = async (order) => {
        if (ctx.busy) return; ctx.busy = true;
        const { data, error } = await sbClient.rpc('battle_set_order', { p_session: v.session_id, p_order: order });
        ctx.busy = false;
        if (error) { wpToastRaw('alert', esc(error.message), false); return; }
        ctx.view = Object.assign(data, { rival_name: v.rival_name });
        wpTbRender(ctx);
      };
      body.querySelector('.wp-tb-go').addEventListener('click', () => { if (ctx.order.length === 3) send(ctx.order); });
      body.querySelector('.wp-tb-keep').addEventListener('click', () => send([0, 1, 2]));
      return;
    }

    const you = v.team[v.p], foe = v.foes[v.f];
    const done = v.status === 'done';
    const moves = (v.moves && you) ? you.slots.map((t, k) => ({ t, k, name: (v.moves[t] || [])[k] || WP_TB_LABEL[k] })) : [];
    const alive = v.team.map((f, i) => ({ f, i })).filter(x => x.f.hp > 0 && x.i !== v.p);
    body.innerHTML = `
      ${wpTbBench(v.foes, v.f, 'f')}
      <div class="wp-tb-arena">${wpTbFighterHtml(you, 'p')}${wpTbFighterHtml(foe, 'f')}</div>
      ${wpTbBench(v.team, v.p, 'p')}
      <div class="wp-tb-log" aria-live="polite">${ctx.lastLog || (v.rounds ? '' : 'Sua vez: escolha um golpe.')}</div>
      ${done ? '' : `<div class="wp-tb-moves">${moves.map(m => `<button class="wp-bp-btn wp-tb-move" data-k="${m.k}" ${you.energy < WP_TB_COST[m.k] ? 'disabled' : ''}>
          <b>${esc(m.name)}</b><small>${WP_TYPE_NAMES[m.t] || ''} · poder ${WP_TB_POWER[m.k]} · energia ${WP_TB_COST[m.k]}</small></button>`).join('')}
        <button class="wp-bp-btn wp-tb-defend" ${you.g && !WP_TB_GUARD.twice ? 'disabled title="Você se defendeu na rodada passada"' : ''}><b>Defender</b><small>${you.g && !WP_TB_GUARD.twice ? 'só na próxima rodada' : `segura ${WP_TB_GUARD.pct}% do dano · +${WP_TB_GUARD.energy} de energia`}</small></button>
        ${alive.length ? `<div class="wp-tb-switch"><span class="wp-sub">Trocar por:</span>${alive.map(x => `<button class="wp-bp-btn wp-tb-sw" data-i="${x.i}">${esc(x.f.name || x.f.species)}</button>`).join('')}</div>` : ''}
      </div>`}
      <div class="wp-sub wp-tb-note">${done ? '' : 'Não dá para defender duas rodadas seguidas. Trocar gasta a rodada. Fechar no meio conta como derrota.'}</div>
      <div class="wp-battle-final" style="display:${done ? 'block' : 'none'}"></div>`;
    if (done) { wpTbShowFinal(ctx); return; }
    body.querySelectorAll('.wp-tb-move').forEach(b => b.addEventListener('click', () => wpTbPlay(ctx, { type: 'move', slot: +b.dataset.k })));
    body.querySelector('.wp-tb-defend').addEventListener('click', () => wpTbPlay(ctx, { type: 'defend' }));
    body.querySelectorAll('.wp-tb-sw').forEach(b => b.addEventListener('click', () => wpTbPlay(ctx, { type: 'switch', index: +b.dataset.i })));
  }

  async function wpTbPlay(ctx, action) {
    if (ctx.busy) return; ctx.busy = true; ctx.closeArmed = false;
    ctx.backdrop.querySelectorAll('.wp-tb-moves button').forEach(b => { b.disabled = true; });
    const before = ctx.view;
    const { data, error } = await sbClient.rpc('battle_turn', { p_session: before.session_id, p_action: action });
    if (error) { ctx.busy = false; wpToastRaw('alert', esc(error.message), false); wpTbRender(ctx); return; }
    // conta a rodada em frases, uma de cada vez, e depois desenha o estado novo
    const nameOf = (side, i) => { const list = side === 'p' ? data.team : data.foes; const f = list[i]; return f ? esc(f.name || f.species) : ''; };
    let pIdx = before.p, fIdx = before.f;
    const lines = [];
    for (const e of (data.events || [])) {
      if (e.kind === 'switch') { pIdx = e.index; lines.push(`Você chamou ${nameOf('p', pIdx)}.`); }
      else if (e.kind === 'defend') lines.push(e.side === 'p' ? 'Você se defendeu.' : 'O rival se defendeu.');
      else if (e.kind === 'move') {
        const who = e.side === 'p' ? nameOf('p', pIdx) : 'Rival ' + nameOf('f', fIdx);
        const extra = [e.crit ? 'Crítico!' : '', e.mult > 1 ? 'Vantagem de tipo!' : e.mult < 1 ? 'Pouco efeito.' : '', e.guarded ? `A defesa segurou ${WP_TB_GUARD.pct}%.` : ''].filter(Boolean).join(' ');
        lines.push(`${who} usou ${esc(e.name || '')}: -${e.dmg}. ${extra}${e.fainted ? ' Caiu!' : ''}`);
        if (typeof wpSoundHit === 'function') wpSoundHit(!!e.crit);
      }
      else if (e.kind === 'heal') lines.push(`Você recuperou ${e.amount} de vida.`);
      else if (e.kind === 'enter') { if (e.side === 'p') pIdx = e.index; else fIdx = e.index; lines.push(e.side === 'p' ? `Entra ${nameOf('p', e.index)}.` : `O rival chama ${nameOf('f', e.index)}.`); }
      else if (e.kind === 'timeout') lines.push('O tempo da batalha acabou.');
    }
    ctx.view = Object.assign(data, { rival_name: before.rival_name });
    ctx.lastLog = lines.join('<br>');
    ctx.busy = false;
    wpTbRender(ctx);
  }

  function wpTbShowFinal(ctx) {
    const v = ctx.view, res = v.result || {};
    const won = v.winner === 'p';
    const el = ctx.backdrop.querySelector('.wp-battle-final');
    el.innerHTML = `
      <div class="wp-battle-banner ${won ? 'wp-win' : 'wp-lose'}">${won ? 'VITÓRIA!' : 'DERROTA'}</div>
      ${res.my_record ? `<div class="wp-battle-record">Seu retrospecto: ${res.my_record.wins}V - ${res.my_record.losses}D</div>` : ''}
      ${res.battle ? wpBattleRankHtml(res.battle, won) : wpBattleXpLine(res, won)}
      <div class="wp-tb-end">
        <button type="button" class="wp-bp-btn wp-tb-again">${wpIco('swords', 16)} Nova batalha</button>
        <button type="button" class="wp-bp-btn wp-tb-done">Fechar</button>
      </div>`;
    el.querySelector('.wp-tb-done').addEventListener('click', () => wpCloseModal(ctx.backdrop));
    el.querySelector('.wp-tb-again').addEventListener('click', () => { wpCloseModal(ctx.backdrop); wpStartBattle(); });
    if (res.my_record) { wpLoadout.wins = res.my_record.wins; wpLoadout.losses = res.my_record.losses; wpUpdateArenaButton(); }
    if (res.battle) {
      const changed = res.battle.season && wpBattleRank && wpBattleRank.season && res.battle.season !== wpBattleRank.season;
      wpBattleRank = Object.assign({}, wpBattleRank || {}, { battle_xp: res.battle.xp, wins: res.battle.wins, losses: res.battle.losses },
        res.battle.season ? { season: res.battle.season, career_xp: res.battle.career_xp } : {});
      wpSyncRankTiles();
      if (changed) wpFetchBattleRank(); // item 20: o mês virou durante a batalha — busca a temporada anterior de novo
    }
    if (won) wpSoundVictory(); else wpSoundDefeat();
    wpMissionsAfterAction();
    if (typeof xpFetchAll === 'function') {
      xpFetchAll().then(() => { if (typeof xpRenderBadge === 'function' && typeof currentUser !== 'undefined') xpRenderBadge(currentUser); });
    }
  }

  // (avaliação 23/12/2026: saiu o duelo automático antigo — wpOpenBattleModal, wpBattleTypeTag, wpPlayDuelsSequentially e
  //  wpShowBattleFinal, sem chamada desde a batalha por turnos dos itens 10 e 11)

  // ── Rank de batalha (23/12/2026, item 17) ────────────────────────
  // Separado do nível/título de colecionador do topo do site. Mesmas faixas do wp_battle_rank_info (SQL).
  function wpBattleRankInfo(xp) {
    xp = Math.max(0, Number(xp) || 0);
    let i = 0;
    while (i + 1 < WP_BATTLE_RANKS.length && xp >= WP_BATTLE_RANKS[i + 1].min) i++;
    const cur = WP_BATTLE_RANKS[i], nxt = WP_BATTLE_RANKS[i + 1] || null;
    return { xp, level: i + 1, name: cur.n, floor: cur.min, next_name: nxt ? nxt.n : null, next_at: nxt ? nxt.min : null };
  }
  function wpNum(n) { return Number(n || 0).toLocaleString('pt-BR'); }
  // 23/12/2026 (item 20): temporadas mensais (fuso de Brasília). 'AAAA-MM' -> 'dez/2026'
  const WP_MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function wpSeasonLabel(season) {
    const m = /^(\d{4})-(\d{2})$/.exec(season || '');
    return m ? `${WP_MONTHS_SHORT[Number(m[2]) - 1]}/${m[1]}` : '';
  }
  function wpSeasonEndText(endsAt) {
    if (!endsAt) return '';
    const last = new Date(new Date(endsAt).getTime() - 1);
    return last.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
  }
  async function wpFetchBattleRank() {
    if (!wpHasClient() || !wpUid()) { wpBattleRank = null; return; }
    // item 20: o servidor vira a temporada se o mês mudou e devolve a atual e a anterior
    const season = await sbClient.rpc('wild_battle_season_me');
    if (!season.error && season.data) {
      const d = season.data;
      wpBattleRank = { battle_xp: d.xp, wins: d.wins, losses: d.losses, season: d.season, ends_at: d.ends_at,
        career_xp: d.career_xp, previous: d.previous || null, history: d.history || [] };
      wpSyncRankTiles();
      return;
    }
    const { data, error } = await sbClient.from('wild_battle_rank').select('battle_xp,wins,losses').eq('user_id', wpUid()).maybeSingle();
    if (error) { wpBattleRank = null; return; } // servidor ainda sem o item 17: só não mostra o rank
    wpBattleRank = data || { battle_xp: 0, wins: 0, losses: 0 };
    wpSyncRankTiles();
  }
  // preenche o quadrinho "rank de batalha" da janela do jogo, se estiver aberta
  function wpSyncRankTiles() {
    document.querySelectorAll('.wp-stat-rank').forEach(el => {
      if (!wpBattleRank) { el.style.display = 'none'; return; }
      const info = wpBattleRankInfo(wpBattleRank.battle_xp);
      el.style.display = '';
      const r = wpBattleRank, prev = r.previous;
      const seasonTxt = r.season ? `temporada ${wpSeasonLabel(r.season)}` : 'rank de batalha';
      el.title = (info.next_name ? `Faltam ${wpNum(info.next_at - info.xp)} XP de batalha para ${info.next_name}` : 'Rank máximo da Arena')
        + (r.season ? `. A temporada termina em ${wpSeasonEndText(r.ends_at)} (horário de Brasília); a patente final fica no seu histórico.` : '')
        + (typeof r.career_xp === 'number' ? ` XP de carreira: ${wpNum(r.career_xp)}.` : '')
        + ((r.history || []).length ? ` Temporadas: ${r.history.map(h => `${wpSeasonLabel(h.season)} ${h.name}`).join(', ')}.` : '');
      el.innerHTML = `<b>${esc(info.name)}</b><span>${seasonTxt} · ${wpNum(info.xp)} XP</span>`
        + (prev ? `<span>${wpIco('star', 11)} ${wpSeasonLabel(prev.season)}: ${esc(prev.name)}</span>` : '');
    });
  }
  function wpBattleRankHtml(b, won) {
    const info = wpBattleRankInfo(b.xp);
    const gained = Number(b.gained) || 0;
    // opcional 23/12: desistência tira XP da temporada (gained < 0); vitória sem XP depois das 15 do dia
    const gainTxt = gained > 0 ? `<span class="wp-rank-gain">+${gained} XP de batalha</span>`
      : gained < 0 ? `<span>${gained} XP de batalha (desistência ou tempo esgotado)</span>`
      : `<span>${won ? 'Sem XP de batalha nesta vitória (só as 15 primeiras do dia dão XP).' : 'Desistência ou tempo esgotado não dá XP de batalha.'}</span>`;
    const span = info.next_at ? info.next_at - info.floor : 1;
    const pct = info.next_at ? Math.max(0, Math.min(100, Math.round((info.xp - info.floor) / span * 100))) : 100;
    return `<div class="wp-rank-box">
      ${b.rank_up ? `<div class="wp-rank-up">${wpIco('star', 16)} Subiu para ${esc(info.name)}!</div>` : ''}
      <div class="wp-rank-head"><span>Rank de batalha: <b>${esc(info.name)}</b></span>${gainTxt}</div>
      <div class="wp-rank-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progresso do rank de batalha"><div class="wp-rank-fill" style="width:${pct}%"></div></div>
      <div class="wp-rank-note">${info.next_name ? `${wpNum(info.xp)} XP · faltam ${wpNum(info.next_at - info.xp)} para ${esc(info.next_name)}` : `${wpNum(info.xp)} XP · rank máximo`}.
        ${b.season ? `Temporada ${wpSeasonLabel(b.season)}${wpBattleRank && wpBattleRank.ends_at && wpBattleRank.season === b.season ? `, termina em ${wpSeasonEndText(wpBattleRank.ends_at)}` : ''}. ` : ''}O XP de batalha vale só para a Arena: não muda seu nível de colecionador.</div>
    </div>`;
  }

  // 23/12/2026 (item 2): XP só na vitória, até 10 vitórias com XP por dia (servidor devolve xp e paid_wins_left)
  // (item 17: só aparece se o servidor ainda não tiver o rank de batalha)
  function wpBattleXpLine(result, won) {
    if (typeof result.xp !== 'number') return '';
    const left = typeof result.paid_wins_left === 'number' ? result.paid_wins_left : null;
    let txt;
    if (won && result.xp > 0) txt = `+${result.xp} XP` + (left !== null ? ` · ${left === 0 ? 'última vitória com XP hoje' : `mais ${left} ${left === 1 ? 'vitória' : 'vitórias'} com XP hoje`}` : '');
    else if (won) txt = 'Você já ganhou o XP das 10 vitórias de hoje. A vitória conta no ranking.';
    else txt = 'Derrota não dá XP.' + (left !== null && left > 0 ? ` Ainda dá para ganhar XP em ${left} ${left === 1 ? 'vitória' : 'vitórias'} hoje.` : '');
    return `<div class="wp-battle-record">${txt}</div>`;
  }

  // ── Eventos de aparição (pacote D, 17/10/2026) ──────────────────────────────────────────
  // O admin agenda uma janela (ex.: hoje 15h–16h) em que raros / ultra-raros / uma espécie aparecem bem mais. Quem
  // decide o que aparece é o servidor (wild_spawn); aqui o cliente só (1) mostra o banner com contagem regressiva,
  // (2) encurta o intervalo entre aparições durante o evento (~90 s → ~16 Pokémon do evento por hora com 40%) e
  // (3) oferece ao administrador a aba "Eventos" pra agendar/cancelar. wild_event_status é público (visitante vê o banner).
  const WP_EVENT_INTERVAL_MS = 90 * 1000;
  const WP_EVENT_TZ = 'America/Sao_Paulo';
  let wpEvent = { active: null, next: null, skew: 0 }; // skew = relógio do servidor − relógio do aparelho (ms)
  let wpEventSeenId = null;
  let wpEventRefreshTimer = null;

  function wpEventNow() { return Date.now() + wpEvent.skew; }
  function wpEventCurrent() {
    const n = wpEventNow();
    for (const ev of [wpEvent.active, wpEvent.next]) {
      if (ev && n >= Date.parse(ev.starts_at) && n < Date.parse(ev.ends_at)) return ev;
    }
    return null;
  }
  function wpEventUpcoming() {
    const ev = wpEvent.next;
    return ev && wpEventNow() < Date.parse(ev.starts_at) ? ev : null;
  }
  function wpEventHm(iso) {
    const p = new Intl.DateTimeFormat('pt-BR', { timeZone: WP_EVENT_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const g = (t) => (p.find(x => x.type === t) || {}).value || '00';
    return `${g('hour')}h${g('minute') === '00' ? '' : g('minute')}`;
  }
  function wpEventDay(iso) {
    const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: WP_EVENT_TZ }).format(new Date(ms));
    const d = day(Date.parse(iso)), today = day(wpEventNow()), tomorrow = day(wpEventNow() + 86400000);
    if (d === today) return 'Hoje';
    if (d === tomorrow) return 'Amanhã';
    return new Intl.DateTimeFormat('pt-BR', { timeZone: WP_EVENT_TZ, day: '2-digit', month: '2-digit' }).format(new Date(iso));
  }
  function wpEventEmoji(ev) { return wpIco(ev.kind === 'species' ? 'target' : (ev.rarity === 'ultra_rara' ? 'star' : 'bolt'), 24); }
  function wpEventDesc(ev) {
    if (ev.kind === 'species') return `${esc(ev.name || ev.slug)} aparece bem mais`;
    return ev.rarity === 'ultra_rara' ? 'Pokémon ultra-raros aparecem bem mais' : 'Pokémon raros aparecem bem mais';
  }
  function wpEventFmtCount(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(r).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }
  function wpEventBannerHtml() {
    const cur = wpEventCurrent(), up = cur ? null : wpEventUpcoming();
    const ev = cur || up;
    if (!ev) return '';
    const sprite = ev.kind === 'species' && ev.dex ? `<img src="${wpSpriteUrl(ev.dex)}" alt="">` : `<span class="wp-ev-ic" aria-hidden="true">${wpEventEmoji(ev)}</span>`;
    const hint = (wpHasClient() && wpUid()) ? '' : ' · entre na sua conta pra participar';
    if (cur) {
      return `<div class="wp-ev-banner wp-ev-live" role="status">${sprite}<div><b><span class="wp-ev-dot" aria-hidden="true"></span>AO VIVO · ${esc(ev.title)}</b><div class="wp-ev-sub">${wpEventDesc(ev)} · até ${wpEventHm(ev.ends_at)} · faltam <span class="wp-ev-count" data-t="${Date.parse(ev.ends_at)}">…</span>${hint}</div></div></div>`;
    }
    return `<div class="wp-ev-banner" role="status">${sprite}<div><b>${esc(ev.title)}</b><div class="wp-ev-sub">${wpEventDay(ev.starts_at)}, das ${wpEventHm(ev.starts_at)} às ${wpEventHm(ev.ends_at)} · ${wpEventDesc(ev)} · começa em <span class="wp-ev-count" data-t="${Date.parse(ev.starts_at)}">…</span></div></div></div>`;
  }
  function wpEventRenderBanners() {
    const html = wpEventBannerHtml();
    const slot = document.getElementById('inicio-wild-event-slot');
    if (slot) slot.innerHTML = html;
    document.querySelectorAll('.wp-ev-modal-banner').forEach(n => { n.innerHTML = html; });
    wpEventTickUI();
  }
  function wpEventTickUI() {
    document.querySelectorAll('.wp-ev-count').forEach(n => {
      const left = Number(n.dataset.t) - wpEventNow();
      n.textContent = wpEventFmtCount(left);
      if (left <= 0 && !n.dataset.fired) { n.dataset.fired = '1'; setTimeout(wpEventRefresh, 1200); } // virou a hora: pergunta ao servidor
    });
  }

  async function wpEventRefresh() {
    if (!wpHasClient()) return;
    try {
      const { data, error } = await sbClient.rpc('wild_event_status');
      if (error || !data) return;
      wpEvent = { active: data.active || null, next: data.next || null, skew: Date.parse(data.now) - Date.now() };
      const cur = wpEventCurrent();
      if (cur && cur.id !== wpEventSeenId) {
        wpEventSeenId = cur.id;
        // quem já estava com o site aberto quando começou ganha o aviso + um Pokémon logo; quem abriu no meio só vê o banner
        if (wpEventNow() - Date.parse(cur.starts_at) < 3 * 60 * 1000) {
          wpToastRaw(wpEventEmoji(cur), `${esc(cur.title)} começou!`, true);
          wpRescheduleBase(6000 + Math.random() * 6000);
        } else {
          wpRescheduleBase(WP_EVENT_INTERVAL_MS * (0.3 + Math.random() * 0.4));
        }
      }
      // acorda no instante em que o próximo evento começa (o poll de 60 s sozinho atrasaria o aviso em até 1 min)
      clearTimeout(wpEventRefreshTimer);
      const up = wpEventUpcoming();
      if (up) wpEventRefreshTimer = setTimeout(wpEventRefresh, Math.min(Date.parse(up.starts_at) - wpEventNow() + 1500, 2147000000));
      wpEventRenderBanners();
    } catch (e) { /* sem rede: segue sem banner */ }
  }

  // ── aba "Eventos" (só administrador) ──
  function wpEventIsAdmin() { return typeof isAdminEditor === 'function' && isAdminEditor(); }
  function wpEventNextHourLocal() {
    const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  }
  async function wpRenderEventAdmin(container) {
    if (!wpEventIsAdmin()) { container.innerHTML = ''; return; }
    const speciesOpts = [...WP_KANTO151].sort((a, b) => a.d - b.d).map(m => `<option value="${m.s}">#${m.d} ${esc(m.n)}</option>`).join('');
    container.innerHTML = `
      <div class="wp-sub" style="margin-bottom:10px">Agende uma aparição extraordinária. O banner aparece pra todos; o aviso no sino (e o push no começo) vai pra quem capturou nos últimos 90 dias e não desligou esses avisos.</div>
      <div class="wp-ev-form">
        <label>O que vai aparecer<select id="wp-ev-kind"><option value="rarity:ultra_rara">Pokémon ultra-raro</option><option value="rarity:rara">Pokémon raro</option><option value="species">Pokémon específico</option></select></label>
        <label id="wp-ev-sp-wrap" style="display:none">Pokémon<select id="wp-ev-sp">${speciesOpts}</select></label>
        <label>Início<input type="datetime-local" id="wp-ev-start" value="${wpEventNextHourLocal()}"></label>
        <label>Duração<select id="wp-ev-dur"><option value="30">30 minutos</option><option value="60" selected>1 hora</option><option value="120">2 horas</option><option value="180">3 horas</option></select></label>
        <label>Intensidade<select id="wp-ev-boost"><option value="25">Leve (~10 por hora)</option><option value="40" selected>Normal (~16 por hora)</option><option value="60">Forte (~24 por hora)</option></select></label>
      </div>
      <div class="wp-ev-actions">
        <button type="button" class="wp-bp-btn" id="wp-ev-go">Agendar</button>
        <button type="button" class="wp-bp-btn" id="wp-ev-now">Começar agora</button>
      </div>
      <div id="wp-ev-list" class="wp-sub">Carregando…</div>
      <div class="wp-ms-head"><h4>Medição dos últimos 14 dias</h4></div>
      <div id="wp-metrics" class="wp-sub">Carregando…</div>`;
    wpRenderMetrics(container.querySelector('#wp-metrics'));
    const kindSel = container.querySelector('#wp-ev-kind');
    kindSel.addEventListener('change', () => { container.querySelector('#wp-ev-sp-wrap').style.display = kindSel.value === 'species' ? '' : 'none'; });

    const create = async (startNow) => {
      const [kind, rarity] = kindSel.value.split(':');
      const startVal = container.querySelector('#wp-ev-start').value;
      const startIso = startNow ? new Date().toISOString() : (startVal ? new Date(startVal).toISOString() : null);
      if (!startIso) { wpToastRaw('alert', 'Escolha o horário de início.', false); return; }
      const btns = container.querySelectorAll('.wp-ev-actions button'); btns.forEach(b => { b.disabled = true; });
      const { error } = await sbClient.rpc('wild_event_create', {
        p_kind: kind, p_rarity: rarity || null, p_slug: kind === 'species' ? container.querySelector('#wp-ev-sp').value : null,
        p_starts_at: startIso, p_minutes: Number(container.querySelector('#wp-ev-dur').value), p_boost: Number(container.querySelector('#wp-ev-boost').value),
      });
      btns.forEach(b => { b.disabled = false; });
      if (error) { wpToastRaw('alert', esc(error.message), false); return; }
      wpToastRaw('check', startNow ? 'Evento começou!' : 'Evento agendado — o aviso já foi pro sino de quem joga.', true);
      await wpEventRefresh();
      loadList();
    };
    container.querySelector('#wp-ev-go').addEventListener('click', () => create(false));
    container.querySelector('#wp-ev-now').addEventListener('click', () => create(true));

    const loadList = async () => {
      const box = container.querySelector('#wp-ev-list');
      const { data, error } = await sbClient.rpc('wild_event_list_admin');
      if (error) { box.textContent = 'Não foi possível carregar a lista.'; return; }
      if (!data || !data.length) { box.textContent = 'Nenhum evento agendado.'; return; }
      box.innerHTML = data.map(ev => {
        const live = Date.parse(ev.starts_at) <= wpEventNow() && wpEventNow() < Date.parse(ev.ends_at);
        const past = Date.parse(ev.ends_at) <= wpEventNow();
        return `<div class="wp-ev-row"><span>${wpEventEmoji(ev)} <b>${esc(ev.title)}</b><br>${wpEventDay(ev.starts_at)}, ${wpEventHm(ev.starts_at)}–${wpEventHm(ev.ends_at)} · ${ev.boost_pct}% · ${live ? 'ao vivo' : (past ? 'encerrado' : 'agendado')}</span>${past ? '' : `<button type="button" class="wp-bp-btn wp-bp-btn-danger" data-cancel="${ev.id}">Cancelar</button>`}</div>`;
      }).join('');
      box.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Cancelar este evento? O aviso ainda não lido some do sino de quem recebeu.')) return;
        const { error: e2 } = await sbClient.rpc('wild_event_cancel', { p_id: Number(b.dataset.cancel) });
        if (e2) { wpToastRaw('alert', esc(e2.message), false); return; }
        await wpEventRefresh();
        loadList();
      }));
    };
    loadList();
  }

  // Totais por dia (lote 1): com conta + visitantes. Só contagens.
  async function wpRenderMetrics(box) {
    const { data, error } = await sbClient.rpc('wild_metrics_report', { p_days: 14 });
    if (!box.isConnected) return;
    if (error) { box.textContent = 'A medição ainda não está ligada no banco.'; return; }
    if (!data || !data.length) { box.textContent = 'Ainda não há números.'; return; }
    const cols = [['apareceu', 'Apareceu'], ['tocou', 'Tocou'], ['arremessou', 'Lançou'], ['capturou', 'Capturou'], ['abriu', 'Abriu'], ['cartas', 'Cartas']];
    const days = {};
    data.forEach(r => { const d = days[r.day] = days[r.day] || {}; const c = d[r.metric] = d[r.metric] || [0, 0]; c[r.guest ? 1 : 0] += Number(r.total); });
    box.innerHTML = `Com conta + visitantes.<table class="wp-mt"><thead><tr><th>Dia</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${Object.keys(days).sort().reverse().map(d => `<tr><td>${d.slice(8)}/${d.slice(5, 7)}</td>${cols.map(c => { const v = days[d][c[0]] || [0, 0]; return `<td>${wpNum(v[0])} + ${wpNum(v[1])}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  }

  // ── Timer base ───────────────────────────────────────────────
  // Intervalo médio derivado direto da cadência diária (384 aparições/dia
  // no total, distribuídas por raridade em wpPickMon). No modo teste, o
  // "dia" é comprimido pra 20min só pra dar pra validar rápido — a
  // PROPORÇÃO entre raridades é a mesma dos dois modos, só a velocidade
  // muda. chance=1 porque a raridade sorteada já embute a probabilidade;
  // o intervalo entre tentativas é que faz a cadência de verdade.
  const WP_AVG_INTERVAL_MS = (WP_TEST_MODE ? WP_TEST_DAY_COMPRESS_MS : WP_DAY_MS) / WP_DAILY_TOTAL;

  let wpPendingSpawn = false;
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && wpPendingSpawn) {
      wpPendingSpawn = false;
      setTimeout(() => wpSpawn(1), 1500);
    }
  });

  let wpBaseTimer = null;
  let wpNextAt = 0; // hora marcada da próxima aparição
  function wpScheduleBase(firstDelayMs) {
    clearTimeout(wpBaseTimer);
    const jitter = 0.5 + Math.random(); // 0.5x–1.5x pra não ficar num ritmo mecânico
    // 17/10/2026 (pacote D): durante um evento de aparição o intervalo cai pra ~90 s
    const intervalMs = firstDelayMs != null ? firstDelayMs : (wpEventCurrent() ? WP_EVENT_INTERVAL_MS : WP_AVG_INTERVAL_MS) * jitter;
    wpNextAt = Date.now() + intervalMs;
    try { localStorage.setItem(WP_STORAGE_NEXT_SPAWN, String(wpNextAt)); } catch (e) {}
    wpBaseTimer = setTimeout(() => {
      wpSpawn(1);
      if (!wpEventCurrent()) wpMaybeGrantBallFromUsage(WP_TEST_MODE ? 0.03 : 0.40); // 23/12/2026 (R2): 6% → 40%. No evento o intervalo é curto: sem chance extra de bola
      wpScheduleBase();
    }, intervalMs);
  }
  function wpRescheduleBase(delayMs) {
    if (wpIsNewcomer() && wpNextAt > Date.now() && Date.now() + delayMs > wpNextAt) return; // o primeiro nunca é adiado
    wpScheduleBase(delayMs);
  }

  // 23/12/2026 (celular): Fichário, Sleeves, Moedas e Decks são páginas separadas, e cada troca recarrega o jogo.
  // Sem isto o relógio da próxima aparição recomeçava do zero a cada página e quem navegava entre elas quase nunca
  // via um Pokémon. Guarda a hora marcada no aparelho e, ao abrir outra página, continua de onde parou. Se a hora
  // passou há pouco (a pessoa estava trocando de página), aparece logo depois que a conta carrega; se passou há
  // muito (site fechado), segue a cadência normal. O servidor continua limitando o ritmo (wild_spawn).
  const WP_STORAGE_NEXT_SPAWN = 'wp_next_spawn_v1';
  function wpResumeDelayMs() {
    let at = NaN;
    try { at = Number(localStorage.getItem(WP_STORAGE_NEXT_SPAWN)); } catch (e) {}
    if (!isFinite(at) || at <= 0) return null;
    const left = at - Date.now();
    if (left > 0) return left <= WP_AVG_INTERVAL_MS * 1.6 ? left : null; // mais longe que o normal: valor estranho, sorteia de novo
    if (-left <= 10 * 60 * 1000) return 8000 + Math.random() * 7000; // dá tempo do login carregar antes da aparição
    return null;
  }

  // ── Hook em window.go (troca de aba) — mesmo padrão de xp_system.js ──
  // Chance extra (bônus por interação), independente da cadência base acima.
  (function hookWildPokemon() {
    function tryHook() {
      if (typeof window.go !== 'function') {
        setTimeout(tryHook, 50);
        return;
      }
      const originalGo = window.go;
      window.go = function (id, el) {
        originalGo(id, el);
        wpSpawn(WP_TEST_MODE ? 0.5 : 0.15);
        wpMaybeGrantBallFromUsage(WP_TEST_MODE ? 0.15 : 0.05);
      };
    }
    tryHook();
  })();

  // ── Boot ─────────────────────────────────────────────────────
  function wpInit() {
    wpBuildBadge();
    wpBuildArenaButton();
    wpScheduleBase(wpResumeDelayMs());
    // 17/10/2026 (pacote D): banner/cadência dos eventos de aparição — consulta no boot, a cada 60 s e ao voltar pra aba
    setTimeout(wpEventRefresh, 1200);
    setTimeout(wpKantoBoot, 2500);
    setInterval(() => { if (!document.hidden) wpEventRefresh(); }, 60000);
    setInterval(wpEventTickUI, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wpEventRefresh(); });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wpInit);
  } else {
    wpInit();
  }

  // Cobre o caso do evento de auth já ter disparado antes deste script
  // terminar de instalar os hooks (mesma janela de segurança do xp_system.js).
  // Importante: espera o wpSyncFromCloud() TERMINAR antes de checar o
  // bônus de login — senão, em usuário logado em dois aparelhos, o
  // segundo aparelho poderia rodar wpCheckDailyLoginBonus() antes de
  // saber que o outro já reclamou hoje e dar a Great Ball em dobro.
  let wpBootedUid; // conta que já passou por esta sequência nesta página (null = visitante; undefined = ainda não rodou)
  async function wpDailyBootSequence() {
    const bootUid = wpUid();
    if (bootUid && bootUid === wpBootedUid) return;
    wpBootedUid = bootUid;
    await wpSyncFromCloud();
    // 27/11/2026: quem nunca capturou vê o primeiro Pokémon entre 30 e 55 s (depois segue a cadência normal)
    // 28/12/2026 (lote 1): só marca se ainda não havia hora próxima. Antes remarcava a cada página, e quem trocava de página
    // antes de 30 a 55 s nunca via o primeiro.
    if (wpIsNewcomer() && !(wpNextAt > Date.now() && wpNextAt - Date.now() <= WP_NEWCOMER_DELAY_MAX_MS)) wpScheduleBase(WP_NEWCOMER_DELAY_MIN_MS + Math.random() * (WP_NEWCOMER_DELAY_MAX_MS - WP_NEWCOMER_DELAY_MIN_MS));
    wpCheckDailyLoginBonus();
    wpFetchBackpack(); // não bloqueia o boot — só pra badge/mochila já vir preenchida
    wpFetchLoadout();  // idem, pro botão de Batalhar já vir com o rótulo certo
    wpFetchMissions(); // item 14: base pra avisar quando uma missão for concluída
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(wpDailyBootSequence, 900);
    });
  } else {
    setTimeout(wpDailyBootSequence, 900);
  }

  // 27/11/2026: entrar na conta SEM recarregar a página (e-mail e senha) também sincroniza. Sem isto as capturas do
  // visitante só subiriam na próxima carga, e uma captura já logada antes disso faria a conta perder a importação.
  if (wpHasClient() && sbClient.auth && sbClient.auth.onAuthStateChange) {
    sbClient.auth.onAuthStateChange((_event, session) => {
      if (!session) { wpBootedUid = null; return; }
      // fora do retorno do supabase-js (chamar o banco aqui dentro pode travar) e depois do boot normal (900 ms)
      setTimeout(() => { if (wpUid() && wpUid() !== wpBootedUid) wpDailyBootSequence(); }, 1200);
    });
  }

  // O que o modo solo (wild_solo.js) precisa do minigame. Só leitura.
  window.wpSoloApi = {
    species: () => WP_KANTO151,
    spriteUrl: wpSpriteUrl,
    uid: () => wpUid(),
    backpack: async () => {
      if (!wpHasClient() || !wpUid()) return [];
      if (!wpBackpackLoaded) await wpFetchBackpack();
      return wpBackpack;
    },
    // 29/12/2026: saldo de doces (o inicial do modo solo também recebe doces)
    candies: () => wpCandies,
    setCandies: n => { if (typeof n === 'number') wpCandies = n; },
    // 29/12/2026: XP que a luta deu (o servidor já gravou); só atualiza a mochila em memória
    setXp: list => {
      (list || []).forEach(x => { const rec = wpBackpack.find(b => b.id === x.id); if (rec) rec.xp = x.xp; });
    },
    // 23/12/2026 (item 18): o modo solo paga bolas no servidor; aqui só mostra o saldo que o servidor devolveu
    setBalls: b => {
      if (!b) return;
      wpBalls = { pokeball: b.pokeball || 0, greatball: b.greatball || 0, ultraball: b.ultraball || 0, masterball: b.masterball || 0 };
      wpSaveBalls();
      wpUpdateBadge();
      wpMissionsAfterAction(); // lote 1: vitória no modo solo conta para as missões de batalha
    },
  };

  // ── Debug (console) ─────────────────────────────────────────
  // avaliação 23/12/2026: forçar aparição só no modo teste ou para o administrador (o servidor limita do mesmo jeito)
  window.wpForceSpawn = () => {
    if (!(WP_TEST_MODE || wpEventIsAdmin())) return 'Disponível só no modo teste.';
    wpSpawn(1);
    return 'ok';
  };
  // (window.wpReset removido no pacote B — mexia em saldo local e no banco; wpGrantBall também saiu)
  window.wpStatus = () => {
    const balls = WP_BALL_ORDER.map(t => `${WP_BALL_META[t].label} ${wpBalls[t] || 0}`).join(', ');
    return `${Object.keys(wpCatches).length}/${WP_KANTO151.length} capturados · bolas: ${balls} · Poké Ball hoje: ${wpDailyBallsCount()}/${WP_DAILY_BALL_CAP}`;
  };
})();
