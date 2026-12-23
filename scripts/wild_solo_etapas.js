// ================================================================
// MyDeck — Modo solo: tabela das etapas (cidades 1 a 8 e Liga) — 23/12/2026 (item 18)
// ================================================================
// Fonte única dos rivais do modo solo. O SQL (sql/wild_modo_solo_item18_23dez2026.sql) grava esta mesma tabela em
// public.wild_solo_stages; o servidor decide tudo a partir do banco. Este arquivo serve para calibrar no Node
// (scripts/wild_solo_calibrar.js) e para gerar o trecho de INSERT: node scripts/wild_solo_etapas.js --sql
// "ace" no campeão = o inicial que vence o inicial do jogador (Bulbasaur → Charizard, Charmander → Blastoise, Squirtle → Venusaur).
// reward = prêmio só na PRIMEIRA vitória da etapa (escolha do dono: ver relatório do item 18).
'use strict';
const T = (level, dexes) => dexes.map(d => (d === 'ace' ? { ace: true, level } : { dex: d, level }));
const G = list => list.map(([dex, level]) => (dex === 'ace' ? { ace: true, level } : { dex, level }));

const CITIES = [
  { city: 1, name: 'Pewter', gym: 'r', leader: 'Ginásio de Pewter', trail: [
    T(38, [16]), T(42, [19]), T(45, [10]), T(46, [21]), T(46, [13, 41]),
    T(48, [32, 29]), T(50, [27, 56]), T(49, [74, 17, 46]), T(51, [35, 74, 41]), T(53, [27, 50, 74])],
    boss: G([[74, 54], [75, 56], [95, 59]]), reward: { pokeball: 3, greatball: 1 } },
  { city: 2, name: 'Cerulean', gym: 'w', leader: 'Ginásio de Cerulean', trail: [
    T(55, [10, 13]), T(56, [43, 69]), T(57, [63, 56]), T(58, [54, 118, 98]), T(59, [72, 116, 79]), T(60, [55, 117, 61])],
    boss: G([[120, 60], [117, 62], [121, 64]]), reward: { pokeball: 3, greatball: 1 } },
  { city: 3, name: 'Vermilion', gym: 'e', leader: 'Ginásio de Vermilion', trail: [
    T(60, [21, 23]), T(61, [27, 50]), T(62, [96, 66]), T(63, [100, 81, 25]), T(64, [83, 20, 22]), T(65, [82, 101, 125])],
    boss: G([[100, 64], [25, 66], [26, 68]]), reward: { pokeball: 4, greatball: 1 } },
  { city: 4, name: 'Celadon', gym: 'g', leader: 'Ginásio de Celadon', trail: [
    T(63, [52, 58]), T(64, [37, 77]), T(65, [88, 109]), T(66, [44, 70, 102]), T(67, [114, 47, 49]), T(68, [36, 40, 108])],
    boss: G([[71, 67], [114, 69], [45, 71]]), reward: { pokeball: 4, greatball: 1 } },
  { city: 5, name: 'Fuchsia', gym: 'p', leader: 'Ginásio de Fuchsia', trail: [
    T(66, [48, 46]), T(67, [33, 30]), T(68, [84, 111]), T(69, [102, 115, 128]), T(70, [24, 42, 89]), T(71, [123, 127, 49])],
    boss: G([[109, 70], [89, 72], [110, 74]]), reward: { greatball: 2 } },
  { city: 6, name: 'Saffron', gym: 'y', leader: 'Ginásio de Saffron', trail: [
    T(69, [67, 57]), T(70, [106, 107]), T(71, [93, 97]), T(72, [64, 122, 124]), T(73, [80, 103, 94]), T(74, [68, 62, 57])],
    boss: G([[64, 73], [122, 75], [65, 77]]), reward: { greatball: 2 } },
  { city: 7, name: 'Cinnabar', gym: 'f', leader: 'Ginásio de Cinnabar', trail: [
    T(72, [86, 90]), T(73, [73, 99]), T(74, [126, 78]), T(75, [38, 5, 136]), T(76, [137, 138, 140]), T(77, [139, 141, 142])],
    boss: G([[38, 76], [78, 78], [59, 80]]), reward: { greatball: 2, ultraball: 1 } },
  { city: 8, name: 'Viridian', gym: 't', leader: 'Ginásio de Viridian', trail: [
    T(75, [51, 28]), T(76, [105, 75]), T(77, [31, 34]), T(78, [111, 95, 104]), T(79, [53, 76, 57]), T(80, [112, 128, 115])],
    boss: G([[51, 79], [34, 81], [112, 84]]), reward: { greatball: 2, ultraball: 1 } },
];
const LEAGUE = [
  { name: 'Elite 1: Gelo', foes: G([[87, 82], [91, 83], [131, 85]]) },
  { name: 'Elite 2: Lutador', foes: G([[95, 83], [107, 84], [68, 86]]) },
  { name: 'Elite 3: Fantasma', foes: G([[42, 84], [24, 85], [94, 87]]) },
  { name: 'Elite 4: Dragão', foes: G([[130, 86], [148, 87], [149, 90]]) },
  { name: 'Campeão de Kanto', foes: G([[18, 84], [65, 85], [112, 86], ['ace', 88]]), reward: { greatball: 2, ultraball: 1 } },
];

// Balanço da batalha (23/12/2026): deslocamento de nível de cada etapa ("cidade.etapa") para as regras novas, achado
// por node scripts/wild_solo_calibrar.js --ajustar (mesma curva de dificuldade do item 18). Somado a todos os rivais.
const AJUSTE = {
  '1.9': -8, '2.5': -6, '3.4': -2, '3.5': -1, '3.6': -5, '3.7': -4, '4.5': -3, '4.6': 2,
  '4.7': 3, '5.4': -8, '5.5': -6, '5.7': -5, '6.4': -6, '6.5': -5, '6.6': -5, '7.5': 2,
  '7.6': 4, '8.5': 6, '9.1': 6, '9.2': -1, '9.3': 6, '9.5': 4,
};

// Esperteza do rival (0 = ataca sem pensar; 1 = ginásio; acima de 1 = Liga).
// Pewter mantém o protótipo (combate i: i/20). Demais trilhas: 0,3 a 0,55. Ginásios 1; Liga 1,1; campeão 1,25.
function stages() {
  const out = [];
  const shift = (city, stage, foes) => foes.map(f => Object.assign({}, f, { level: Math.max(1, f.level + (AJUSTE[`${city}.${stage}`] || 0)) }));
  for (const c of CITIES) {
    c.trail.forEach((foes, i) => out.push({ city: c.city, stage: i + 1, kind: 'trail', name: `Combate ${i + 1}`, foes: shift(c.city, i + 1, foes),
      smart: Math.round((c.city === 1 ? i / 20 : 0.3 + i * 0.05) * 100) / 100, reward: {} }));
    out.push({ city: c.city, stage: c.trail.length + 1, kind: 'gym', name: c.leader, foes: shift(c.city, c.trail.length + 1, c.boss), smart: 1, reward: c.reward || {} });
  }
  LEAGUE.forEach((l, i) => out.push({ city: 9, stage: i + 1, kind: i === LEAGUE.length - 1 ? 'champion' : 'elite', name: l.name,
    foes: shift(9, i + 1, l.foes), smart: i === LEAGUE.length - 1 ? 1.25 : 1.1, reward: l.reward || {} }));
  return out;
}

module.exports = { CITIES, LEAGUE, AJUSTE, stages };

if (require.main === module && process.argv.includes('--sql-update')) {
  // só a coluna foes (níveis), para o SQL do balanço: não mexe em nome, esperteza nem prêmio
  const q = s => `'${String(s).replace(/'/g, "''")}'`;
  console.log(stages().map(s => `update public.wild_solo_stages set foes = ${q(JSON.stringify(s.foes))}::jsonb where city = ${s.city} and stage = ${s.stage};`).join('\n'));
}
if (require.main === module && process.argv.includes('--sql')) {
  const q = s => `'${String(s).replace(/'/g, "''")}'`;
  const rows = stages().map(s => `  (${s.city}, ${s.stage}, ${q(s.kind)}, ${q(s.name)}, ${q(JSON.stringify(s.foes))}::jsonb, ${s.smart}, ${q(JSON.stringify(s.reward))}::jsonb)`);
  console.log(rows.join(',\n'));
}
