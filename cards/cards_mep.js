// MEP — Black Star Promos (TODAS as promocionais da série Mega Evolution, não só First Partner)
// IDIOMAS (11/12/2026): PT/EN via limitlesstcg (MEP) e JP carta a carta (campos nameJp/img = print JP da Limitless com o MESMO ilustrador;
// ferramenta scripts/idiomas_colecao_fetch_promo.js, aplicada com idiomas_colecao_patch.js --allow-missing --artist-add-only).
// 90 de 118 cartas têm print JP. Sem JP (mostram a arte EN no idioma japonês) — o print japonês achado tem OUTRO ilustrador/arte:
//   #1-3, #14-17, #30, #35, #64-67, #74-77, #81-85, #111-114 (ilustrador diferente), #92 (sem print JP), #93 (página Limitless não carrega), #140 (duplicata da MEG).
// Ilustrador preenchido a partir da Limitless intl em #111-117 (antes ficavam sem artist). #31 renomeada "Zekrom do N" (nome oficial tcgdex PT).
// Divergência não tratada: #35 Mega Emboar ex — aqui "5ban Graphics" (= tcgdex), Limitless intl diz "Keisuke Azuma". Sem chinês.
// MEP001–036: promos anteriores ao First Partner — staff/prerelease, Pokémon Center,
//   jumbo (produtos ex), stamped — confirmado via Bulbapedia (checklist oficial, jul/2026)
// Série 1: MEP037–045 (Kanto, Sinnoh, Alola) — lançamento 30/03/2026
// Série 2: MEP046–054 (Johto, Unova, Galar) — lançamento 19/06/2026 — CONFIRMADO via Serebii.net
// Série 3: MEP055–063 (Hoenn, Kalos, Paldea) — CONFIRMADO via Serebii.net (checklist), ainda sem
//   preço de mercado BR no momento da inclusão (09/jul/2026) — usar como estimativa até haver venda real
// MEP064–081: produtos de Equilíbrio Perfeito/Caos Ascendente
// Categoria: Promos exclusivos, não pertencem a nenhum set regular
// Preços: estimativas de mercado BR (jun/2026) — set completo S1 ~R$700 no MYP Cards
// NOTA sobre 001–036: preços são estimativas conservadoras por raridade/produto de origem —
// a maioria não circula no mercado BR (vieram de ETB/box/torneio, não de blister avulso).
// Ajustar quando houver referência de venda real. Fontes: bulbapedia.bulbagarden.net/wiki/MEP_Black_Star_Promos_(TCG)
//   e serebii.net/card/megapromos (checklist numerado oficial, consultado em 09/jul/2026)
//
// MEP082–110: CONFIRMADO e completo via Serebii.net (dados de carta + checklist, 09/jul/2026).
// Gap confirmado (arte ainda não revelada, não incluído): #89–91.
// #81 (Mega Greninja ex) e #86-88 (Slowpoke/Binacle/Zarude) foram adicionados
// em 29/07/2026 após conferência completa — não eram mais gaps.
// #94–106: NÃO CONFIRMADOS nas fontes públicas consultadas (Bulbapedia/Serebii/
// Pokellector/TCDB não trazem esses 13 números) — manter, mas reavaliar se
// aparecer fonte primária. #107-110 (dois "Pikachu ex") são duplicata OFICIAL,
// não erro — confirmado no checklist.
// Checklist oficial do Serebii vai de #1 até #110 — catálogo MEP 100% completo neste arquivo.
const CARDS_MEP = [
  // ── PROMOS MEP001–036 (produtos diversos, set/torneio da série Mega Evolution) ──
  {n:'001',artist:"Uninori",name:"Meganium",type:'Grama',color:'#4CAF50',rare:'Promo (Staff)',price:49.50,base:false,series:'Promos MEP 001–036'},
  {n:'002',artist:"Kazumasa Yasukuni",name:"Inteleon",type:'Aquático',color:'#2196F3',rare:'Promo (Staff)',price:10.00,base:false,series:'Promos MEP 001–036'},
  {n:'003',artist:"cochi8i",name:"Alakazam",type:'Psíquico',color:'#9C27B0',rare:'Promo (Staff)',price:43.18,base:false,series:'Promos MEP 001–036'},
  {n:'004',artist:"Ounishi",name:"Lunatone",nameJp:"ルナトーン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2a/M2a_86_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Staff)',price:31.26,base:false,series:'Promos MEP 001–036'},
  {n:'005',artist:"Shimaris Yukichi",name:"Drifloon",nameJp:"フワンテ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/SVP/SVP_234_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:0.35,base:false,series:'Promos MEP 001–036'},
  {n:'006',artist:"Shimaris Yukichi",name:"Drifblim",nameJp:"フワライド",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/SVP/SVP_235_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:0.45,base:false,series:'Promos MEP 001–036'},
  {n:'007',artist:"Jiro Sasumo",name:"Psyduck",nameJp:"コダック",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/SVP/SVP_262_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo',price:1.00,base:false,series:'Promos MEP 001–036'},
  {n:'008',artist:"Jiro Sasumo",name:"Golduck",nameJp:"ゴルダック",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/SVP/SVP_263_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo',price:0.75,base:false,series:'Promos MEP 001–036'},
  {n:'009',artist:"Aya Kusube",name:"Alakazam",nameJp:"フーディン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1S/M1S_71_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Pokémon Center)',price:135.00,base:false,series:'Promos MEP 001–036'},
  {n:'010',artist:"GOSSAN",name:"Riolu",nameJp:"リオル",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1L/M1L_68_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Pokémon Center)',price:85.41,base:false,series:'Promos MEP 001–036'},
  {n:'011',artist:"5ban Graphics",name:"Mega Latias ex",nameJp:"メガラティアスex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1S/M1S_49_R_JP_LG.png",type:'Dragão',color:'#7C4DFF',rare:'Promo (Jumbo)',price:3.99,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'012',artist:"5ban Graphics",name:"Mega Lucario ex",nameJp:"メガルカリオex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1L/M1L_29_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Jumbo)',price:7.90,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'013',artist:"5ban Graphics",name:"Mega Venusaur ex",nameJp:"メガフシギバナex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1L/M1L_3_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Promo (Jumbo)',price:5.50,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'014',artist:"Anesaki Dynamic",name:"Ceruledge",type:'Fogo',color:'#F44336',rare:'Promo (Staff)',price:14.00,base:false,series:'Promos MEP 001–036'},
  {n:'015',artist:"Shiburingaru",name:"Zacian",type:'Psíquico',color:'#9C27B0',rare:'Promo (Staff)',price:9.00,base:false,series:'Promos MEP 001–036'},
  {n:'016',artist:"Oswaldo KATO",name:"Flygon",type:'Lutador',color:'#795548',rare:'Promo (Staff)',price:9.00,base:false,series:'Promos MEP 001–036'},
  {n:'017',artist:"Krgc",name:"Toxtricity",type:'Escuridão',color:'#212121',rare:'Promo (Staff)',price:12.90,base:false,series:'Promos MEP 001–036'},
  {n:'018',artist:"Kariya",name:"Cottonee",nameJp:"モンメン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_37_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:0.29,base:false,series:'Promos MEP 001–036'},
  {n:'019',artist:"Yuka Tanaka",name:"Whimsicott",nameJp:"エルフーン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_38_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:0.25,base:false,series:'Promos MEP 001–036'},
  {n:'020',artist:"Souichirou Gunjima",name:"Sneasel",nameJp:"ニューラ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_48_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo',price:0.25,base:false,series:'Promos MEP 001–036'},
  {n:'021',artist:"matazo",name:"Weavile",nameJp:"マニューラ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_49_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo',price:0.25,base:false,series:'Promos MEP 001–036'},
  {n:'022',artist:"Teeziro",name:"Charcadet",nameJp:"カルボウ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_83_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (Pokémon Center)',price:18.89,base:false,series:'Promos MEP 001–036'},
  {n:'023',artist:"Saboteri",name:"Mega Charizard X ex",nameJp:"メガリザードンXex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2a/M2a_223_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (UPC)',price:105.40,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'024',artist:"Shinji Kanda",name:"Oricorio ex",nameJp:"オドリドリex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_111_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (UPC)',price:24.90,base:false,series:'Promos MEP 001–036'},
  {n:'025',artist:"5ban Graphics",name:"Mega Kangaskhan ex",nameJp:"メガガルーラex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_86_R_JP_LG.png",type:'Incolor',color:'#9E9E9E',rare:'Promo (Jumbo)',price:16.67,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'026',artist:"Keisin",name:"Meloetta",nameJp:"メロエッタ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MBD/MBD_22_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:33.16,base:false,series:'Promos MEP 001–036'},
  {n:'027',artist:"Arai Kiriko",name:"Haunter",nameJp:"ゴースト",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MBG/MBG_22_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo',price:99.90,base:false,series:'Promos MEP 001–036'},
  {n:'028',artist:"Yuu Nishida",name:"Celebratory Fanfare",nameJp:"おいわいファンファーレ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_33_R_JP_LG.png",type:'Treinador',color:'#607D8B',rare:'Promo (Stamped)',price:100.00,base:false,series:'Promos MEP 001–036'},
  {n:'029',artist:"takuyoa",name:"Mega Charizard X ex",nameJp:"メガリザードンXex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2/M2_13_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (Tin)',price:16.40,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'030',artist:"Ultimateinudog",name:"Mega Charizard Y ex",type:'Fogo',color:'#F44336',rare:'Promo (Tin)',price:38.25,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'031',artist:"Bun Toujo",name:"Zekrom do N",nameEn:"N's Zekrom",nameJp:"Nのゼクロム",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2a/M2a_210_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo (Pokémon Center)',price:52.16,base:false,series:'Promos MEP 001–036'},
  {n:'032',artist:"Saboteri",name:"Mega Gardevoir ex",nameJp:"メガサーナイトex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M2a/M2a_226_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Poster)',price:42.75,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'033',artist:"5ban Graphics",name:"Mega Lucario ex",nameJp:"メガルカリオex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M1L/M1L_29_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Poster)',price:80.00,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'034',artist:"5ban Graphics",name:"Mega Meganium ex",nameJp:"メガメガニウムex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MC/MC_18_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Promo (Jumbo)',price:3.89,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'035',artist:"5ban Graphics",name:"Mega Emboar ex",type:'Fogo',color:'#F44336',rare:'Promo (Jumbo)',price:4.00,base:false,important:true,series:'Promos MEP 001–036'},
  {n:'036',artist:"5ban Graphics",name:"Mega Feraligatr ex",nameJp:"メガオーダイルex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MC/MC_169_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo (Jumbo)',price:5.83,base:false,important:true,series:'Promos MEP 001–036'},
  // SÉRIE 1 — Kanto (MEP037–039)
  // Charmander > Bulbasaur > Squirtle em popularidade; referência USD: ~$44/$37/$34
  {n:'037',artist:"Saboteri",name:"Bulbasaur",nameJp:"フシギダネ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_101_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:79.90,base:true,important:true,series:'Série 1 — Kanto'},
  {n:'038',artist:"Saboteri",name:"Charmander",nameJp:"ヒトカゲ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_102_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:110.77,base:true,important:true,series:'Série 1 — Kanto'},
  {n:'039',artist:"Saboteri",name:"Squirtle",nameJp:"ゼニガメ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_103_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:85.49,base:true,important:true,series:'Série 1 — Kanto'},
  // SÉRIE 1 — Sinnoh (MEP040–042)
  // Piplup > Chimchar > Turtwig; Piplup tem maior fanbase
  {n:'040',artist:"Saboteri",name:"Turtwig",nameJp:"ナエトル",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_110_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:20.00,base:true,series:'Série 1 — Sinnoh'},
  {n:'041',artist:"Saboteri",name:"Chimchar",nameJp:"ヒコザル",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_111_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:23.90,base:true,series:'Série 1 — Sinnoh'},
  {n:'042',artist:"Saboteri",name:"Piplup",nameJp:"ポッチャマ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_112_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:28.50,base:true,important:true,series:'Série 1 — Sinnoh'},
  // SÉRIE 1 — Alola (MEP043–045)
  // Os três têm demanda similar; Rowlet levemente à frente
  {n:'043',artist:"Saboteri",name:"Rowlet",nameJp:"モクロー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_119_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:24.65,base:true,series:'Série 1 — Alola'},
  {n:'044',artist:"Saboteri",name:"Litten",nameJp:"ニャビー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_120_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:24.65,base:true,series:'Série 1 — Alola'},
  {n:'045',artist:"Saboteri",name:"Popplio",nameJp:"アシマリ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_121_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:23.80,base:true,series:'Série 1 — Alola'},
  // SÉRIE 2 — Johto (MEP046–048) — lançamento 19/06/2026, 1 semana no mercado
  // Johto = mais procurado da S2; Cyndaquil/Totodile lideram; preços ainda voláteis
  {n:'046',artist:"Saboteri",name:"Chikorita",nameJp:"チコリータ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_104_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:58.89,base:true,series:'Série 2 — Johto'},
  {n:'047',artist:"Saboteri",name:"Cyndaquil",nameJp:"ヒノアラシ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_105_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:50.00,base:true,important:true,series:'Série 2 — Johto'},
  {n:'048',artist:"Saboteri",name:"Totodile",nameJp:"ワニノコ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_106_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:55.80,base:true,series:'Série 2 — Johto'},
  // SÉRIE 2 — Unova (MEP049–051)
  // Snivy e Oshawott têm fanbases fortes; Gen 5 em alta; Tepig menor demanda
  {n:'049',artist:"Saboteri",name:"Snivy",nameJp:"ツタージャ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_113_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:28.49,base:true,series:'Série 2 — Unova'},
  {n:'050',artist:"Saboteri",name:"Tepig",nameJp:"ポカブ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_114_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:28.22,base:true,series:'Série 2 — Unova'},
  {n:'051',artist:"Saboteri",name:"Oshawott",nameJp:"ミジュマル",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_115_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:38.94,base:true,series:'Série 2 — Unova'},
  // SÉRIE 2 — Galar (MEP052–054)
  // Menos nostalgia; Sobble tem maior seguimento individual; os três são os mais baratos da S2
  {n:'052',artist:"Saboteri",name:"Grookey",nameJp:"サルノリ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_122_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:27.54,base:true,series:'Série 2 — Galar'},
  {n:'053',artist:"Saboteri",name:"Scorbunny",nameJp:"ヒバニー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_123_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:27.20,base:true,series:'Série 2 — Galar'},
  {n:'054',artist:"Saboteri",name:"Sobble",nameJp:"メッソン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_124_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:18.74,base:true,series:'Série 2 — Galar'},
  // SÉRIE 3 — Hoenn · Kalos · Paldea (MEP055–063) — confirmado via Serebii.net em 09/jul/2026,
  // preços ainda são estimativas (sem referência de venda BR no momento da inclusão)
  {n:'055',artist:"Saboteri",name:"Treecko",nameJp:"キモリ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_107_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:31.98,base:true,series:'Série 3 — Hoenn'},
  {n:'056',artist:"Saboteri",name:"Torchic",nameJp:"アチャモ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_108_R_JP_LG.png",type:'Incolor',color:'#9E9E9E',rare:'Ilustração Rara (IR)',price:28.63,base:true,series:'Série 3 — Hoenn'},
  {n:'057',artist:"Saboteri",name:"Mudkip",nameJp:"ミズゴロウ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_109_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:31.98,base:true,important:true,series:'Série 3 — Hoenn'},
  {n:'058',artist:"Saboteri",name:"Chespin",nameJp:"ハリマロン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_116_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:23.74,base:true,series:'Série 3 — Kalos'},
  {n:'059',artist:"Saboteri",name:"Fennekin",nameJp:"フォッコ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_117_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:23.74,base:true,important:true,series:'Série 3 — Kalos'},
  {n:'060',artist:"Saboteri",name:"Froakie",nameJp:"ケロマツ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_118_R_JP_LG.png",type:'Incolor',color:'#9E9E9E',rare:'Ilustração Rara (IR)',price:28.22,base:true,series:'Série 3 — Kalos'},
  {n:'061',artist:"Saboteri",name:"Sprigatito",nameJp:"ニャオハ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_125_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:25.00,base:true,important:true,series:'Série 3 — Paldea'},
  {n:'062',artist:"Saboteri",name:"Fuecoco",nameJp:"ホゲータ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_126_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Ilustração Rara (IR)',price:16.07,base:true,series:'Série 3 — Paldea'},
  {n:'063',artist:"Saboteri",name:"Quaxly",nameJp:"クワッス",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_127_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Ilustração Rara (IR)',price:14.90,base:true,series:'Série 3 — Paldea'},
  // ── PROMOS MEP064–081 (produtos de Equilíbrio Perfeito/ME03 e Caos Ascendente/ME04) ──
  // CORRIGIDO 13/07/2026: MEP072 (Mega Clefable ex) e MEP073 (Mega Gengar ex) JÁ estão
  // confirmados e revelados (checklist oficial serebii.net/card/megapromos) — comentário
  // antigo estava desatualizado. As duas cartas continuam nas linhas abaixo normalmente.
  // pkmncards.com ainda não tem o scan dessas duas (404 na imagem em 13/07) — o fallback
  // tcgdex também não cobre a série ME inteira (ver nota no topo do arquivo/app.js), então
  // até alguém escanear, essas duas cartas ficam sem imagem no fichário (placeholder).
  {n:'064',artist:"LINNE",name:"Serperior",type:'Grama',color:'#4CAF50',rare:'Promo (Staff)',price:9.29,base:false,series:'Promos MEP 064–081'},
  {n:'065',artist:"Hasuno",name:"Barbaracle",type:'Lutador',color:'#795548',rare:'Promo (Staff)',price:10.19,base:false,series:'Promos MEP 064–081'},
  {n:'066',artist:"Nisota Niso",name:"Tyrantrum",type:'Lutador',color:'#795548',rare:'Promo (Staff)',price:7.49,base:false,series:'Promos MEP 064–081'},
  {n:'067',artist:"Yukihiro Tada",name:"Doublade",type:'Metal',color:'#9E9E9E',rare:'Promo (Staff)',price:6.25,base:false,series:'Promos MEP 064–081'},
  {n:'068',artist:"Takeshi Nakamura",name:"Makuhita",nameJp:"マクノシタ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_4_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo',price:0.10,base:false,series:'Promos MEP 064–081'},
  {n:'069',artist:"Makura Tami",name:"Chikorita",nameJp:"チコリータ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_1_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Promo',price:0.75,base:false,series:'Promos MEP 064–081'},
  {n:'070',artist:"Shimaris Yukichi",name:"Tyrunt",nameJp:"チゴラス",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M3/M3_89_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Pokémon Center)',price:13.00,base:false,series:'Promos MEP 064–081'},
  {n:'071',artist:"takuyoa",name:"Mega Zygarde ex",nameJp:"メガジガルデex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M3/M3_46_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Jumbo)',price:7.70,base:false,important:true,series:'Promos MEP 064–081'},
  {n:'072',artist:"aky CG Works",name:"Mega Clefable ex",nameJp:"メガピクシーex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M3/M3_30_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Jumbo)',price:8.00,base:false,important:true,series:'Promos MEP 064–081'},
  {n:'073',artist:"Ultimateinudog",name:"Mega Gengar ex",nameJp:"メガゲンガーex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MG/MG_14_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo (Jumbo)',price:27.20,base:false,important:true,series:'Promos MEP 064–081'},
  {n:'074',artist:"Souichirou Gunjima",name:"Delphox",type:'Fogo',color:'#F44336',rare:'Promo (B&B)',price:10.20,base:false,series:'Promos MEP 064–081'},
  {n:'075',artist:"Taiga Kasai",name:"Ampharos",type:'Raio',color:'#FFC107',rare:'Promo (B&B)',price:11.90,base:false,series:'Promos MEP 064–081'},
  {n:'076',artist:"Apios",name:"Crobat",type:'Escuridão',color:'#212121',rare:'Promo (B&B)',price:9.99,base:false,series:'Promos MEP 064–081'},
  {n:'077',artist:"okayamatakatoshi",name:"Goodra",type:'Dragão',color:'#7C4DFF',rare:'Promo (B&B)',price:7.00,base:false,series:'Promos MEP 064–081'},
  {n:'078',artist:"Mina Nakai",name:"Toxel",nameJp:"エレズン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_47_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo',price:0.10,base:false,series:'Promos MEP 064–081'},
  {n:'079',artist:"Teeziro",name:"Charmeleon",nameJp:"リザード",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_45_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo',price:0.48,base:false,series:'Promos MEP 064–081'},
  {n:'080',artist:"satoma",name:"Fennekin",nameJp:"フォッコ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M4/M4_85_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo',price:14.85,base:false,series:'Promos MEP 064–081'},
  // CORRIGIDO 29/07/2026 (Eduardo tem a carta física): #81 estava faltando —
  // comentário do arquivo dizia "arte ainda não revelada", mas a carta já foi
  // lançada na Mega Greninja ex Premium Collection (~03/jul/2026). Confirmado
  // via PriceCharting/CardTrader/TCG Collector: holo "Double Rare", tipo Água.
  {n:'081',artist:"5ban Graphics",name:"Mega Greninja ex",type:'Aquático',color:'#2196F3',rare:'Promo (Jumbo)',price:13.95,base:false,important:true,series:'Promos MEP 064–081'},
  // ── PROMOS MEP082–110 (confirmado via Serebii.net, 09/jul/2026) ──
  // MEP089–091: existem no checklist oficial mas arte/nome ainda não revelados — não incluídos até confirmação.
  {n:'082',artist:"Taira Akitsu",name:"Miraidon",type:'Raio',color:'#FFC107',rare:'Promo (Jumbo)',price:5.99,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'083',artist:"Yuriko Akase",name:"Slowbro",type:'Psíquico',color:'#9C27B0',rare:'Promo (B&B)',price:11.24,base:false,series:'Promos MEP 082–110'},
  {n:'084',artist:"Dsuke",name:"Dhelmise",type:'Psíquico',color:'#9C27B0',rare:'Promo (B&B)',price:18.74,base:false,series:'Promos MEP 082–110'},
  {n:'085',artist:"Minahamu",name:"Bastiodon",type:'Metal',color:'#9E9E9E',rare:'Promo (Staff)',price:8.39,base:false,series:'Promos MEP 082–110'},
  // CORRIGIDO 29/07/2026 (conferência completa pedida pelo Eduardo): #86-88
  // estavam marcados como "gap sem arte revelada", mas as 3 já foram lançadas
  // (Pitch Black blisters/ETB, 17/07/2026). Confirmado via Bulbapedia/Serebii/
  // Pokellector. Só #89-91 continuam sem arte revelada de fato.
  {n:'086',artist:"miki kudo",name:"Slowpoke",nameJp:"ヤドン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_70_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Blister)',price:0.30,base:false,series:'Promos MEP 082–110'},
  {n:'087',artist:"Shimaris Yukichi",name:"Binacle",nameJp:"カメテテ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_73_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Blister)',price:0.32,base:false,series:'Promos MEP 082–110'},
  {n:'088',artist:"IKEDA Saki",name:"Zarude",nameJp:"ザルード",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M5/M5_90_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo (Pokémon Center)',price:7.00,base:false,series:'Promos MEP 082–110'},
  // 19/11/2026: #89-91 já têm arte (Limitless/TCGCSV) — preço BRL estimado = US$ × 5,50
  {n:'089',artist:"5ban Graphics",name:"Mega Zeraora ex",nameJp:"メガゼラオラex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_164_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo',price:10.51,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'090',artist:"5ban Graphics",name:"Mega Darkrai ex",nameJp:"メガダークライex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M5/M5_46_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo',price:13.99,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'091',artist:"5ban Graphics",name:"Mega Dragonite ex",nameJp:"メガカイリューex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MG/MG_22_R_JP_LG.png",type:'Dragão',color:'#7C4DFF',rare:'Promo',price:29.24,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'092',artist:"Naoki Saito",name:"Paradise Resort",type:'Treinador',color:'#607D8B',rare:'Promo (Estádio)',price:699.00,base:false,series:'Promos MEP 082–110'},
  {n:'093',artist:"DOM",name:"Pikachu",type:'Raio',color:'#FFC107',rare:'Promo',price:71.01,base:false,series:'Promos MEP 082–110'},
  {n:'094',artist:"yuu",name:"Alolan Exeggutor",nameJp:"アローラ ナッシー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_148_R_JP_LG.png",type:'Grama',color:'#4CAF50',rare:'Promo (B&B)',price:0.40,base:false,series:'Promos MEP 082–110'},
  {n:'095',artist:"Taiga Kasai",name:"Lucario",nameJp:"ルカリオ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_154_R_JP_LG.png",type:'Lutador',color:'#795548',rare:'Promo (Staff)',price:0.58,base:false,series:'Promos MEP 082–110'},
  {n:'096',artist:"Krgc",name:"Moltres",nameJp:"ファイヤー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_149_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (Jumbo)',price:1.74,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'097',artist:"Taira Akitsu",name:"Articuno",nameJp:"フリーザー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_150_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo (Jumbo)',price:1.74,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'098',artist:"SIE NANAHARA",name:"Zapdos",nameJp:"サンダー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_152_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo (Jumbo)',price:0.50,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'099',artist:"5ban Graphics",name:"Greninja ex",nameJp:"ゲッコウガex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_151_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo (Jumbo)',price:7.49,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'100',artist:"5ban Graphics",name:"Sylveon ex",nameJp:"ニンフィアex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_153_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Jumbo)',price:8.73,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'101',artist:"Taiga Kasai",name:"Nidorina",nameJp:"ニドリーナ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M6a/M6a_114_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:11.99,base:false,series:'Promos MEP 082–110'},
  {n:'102',artist:"satoma",name:"Victini",nameJp:"ビクティニ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_41_R_JP_LG.png",type:'Fogo',color:'#F44336',rare:'Promo (Pokémon Center)',price:81.00,base:false,series:'Promos MEP 082–110'},
  {n:'103',artist:"HACCAN",name:"Zeraora",nameJp:"ゼラオラ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_42_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo (Staff)',price:65.55,base:false,series:'Promos MEP 082–110'},
  {n:'104',artist:"Nisota Niso",name:"Mewtwo",nameJp:"ミュウツー",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_10_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (B&B)',price:37.30,base:false,series:'Promos MEP 082–110'},
  {n:'105',artist:"Cona Nitanda",name:"Mew",nameJp:"ミュウ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_11_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:88.50,base:false,series:'Promos MEP 082–110'},
  {n:'106',artist:"Ounishi",name:"Ditto",nameJp:"メタモン",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M6a/M6a_121_R_JP_LG.png",type:'Incolor',color:'#9E9E9E',rare:'Promo',price:36.00,base:false,series:'Promos MEP 082–110'},
  {n:'107',artist:"YOSHIROTTEN",name:"Pikachu ex",nameJp:"ピカチュウex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_131_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo (Jumbo)',price:360.84,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'108',artist:"REND",name:"Espeon ex",nameJp:"エーフィex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_43_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Jumbo)',price:358.15,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'109',artist:"YOSHIROTTEN",name:"Pikachu ex",nameJp:"ピカチュウex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_132_R_JP_LG.png",type:'Raio',color:'#FFC107',rare:'Promo (Jumbo)',price:368.28,base:false,important:true,series:'Promos MEP 082–110'},
  {n:'110',artist:"REND",name:"Umbreon ex",nameJp:"ブラッキーex",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MF/MF_44_R_JP_LG.png",type:'Escuridão',color:'#212121',rare:'Promo (Jumbo)',price:427.50,base:false,important:true,series:'Promos MEP 082–110'},
  // MEP111–120 — promos da era Reinado Delta (ME06), pedido do André 19/11/2026.
  // Lista e artistas conferidos na Limitless; preço BRL estimado = US$ (TCGCSV, Holofoil) × 5,50.
  // #118–119 ainda não existem na Limitless; #120 sem preço de mercado (estimativa).
  {n:'111',artist:"Anderson",name:"Masquerain",type:'Grama',color:'#4CAF50',rare:'Promo',price:16.90,base:false,series:'Promos MEP 111–120'},
  {n:'112',artist:"Kazumasa Yasukuni",name:"Magmortar",type:'Fogo',color:'#F44336',rare:'Promo',price:15.50,base:false,series:'Promos MEP 111–120'},
  {n:'113',artist:"CHORISO",name:"Enamorus",type:'Psíquico',color:'#9C27B0',rare:'Promo',price:14.90,base:false,series:'Promos MEP 111–120'},
  {n:'114',artist:"Kazuki Minami",name:"Kommo-o",type:'Dragão',color:'#7C4DFF',rare:'Promo',price:14.90,base:false,series:'Promos MEP 111–120'},
  {n:'115',artist:"Terada Tera",name:"Spritzee",nameJp:"シュシュプ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_98_R_JP_LG.png",type:'Psíquico',color:'#9C27B0',rare:'Promo (Blister)',price:0.40,base:false,series:'Promos MEP 111–120'},
  {n:'116',artist:"cochi8i",name:"Seel",nameJp:"パウワウ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_97_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo (Blister)',price:0.95,base:false,series:'Promos MEP 111–120'},
  {n:'117',artist:"Nurikabe",name:"Kyogre",nameJp:"カイオーガ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M6/M6_80_R_JP_LG.png",type:'Aquático',color:'#2196F3',rare:'Promo',price:57.90,base:false,series:'Promos MEP 111–120'},
  {n:'120',artist:"Yuu Nishida",name:"Celebratory Fanfare",nameJp:"おいわいファンファーレ",img:"https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MP/MP_33_R_JP_LG.png",type:'Treinador',color:'#607D8B',rare:'Promo (Estádio)',price:3.00,base:false,series:'Promos MEP 111–120'},
  // Snover (veio na Coleção Parceiros Iniciais junto com ME02/MEG boosters)
  {n:'140',name:'Snover',type:'Grama',color:'#4CAF50',rare:'Ilustração Rara (IR)',price:8.00,base:false,series:'MEG Secretas'},
];
