// Calibração do modo solo no Node:
//   node scripts/wild_solo_calibrar.js [lutas]            → tabela de % de vitória por etapa e média do time
//   node scripts/wild_solo_calibrar.js --ajustar [lutas]  → acha o deslocamento de nível de cada etapa (AJUSTE em
//                                                           scripts/wild_solo_etapas.js) para as regras atuais
// Time de 3 com média A em todos os atributos. "misto" = Água, Fogo e Planta (os tipos dos iniciais), sem escolher por
// rival; "melhor" = os 3 do tipo que mais leva vantagem sobre os rivais daquela etapa. Motor de wild_solo.js, o mesmo
// do servidor (wp_tb_round, wp_tb_damage, wp_tb_ai com a esperteza da etapa).
// Jogador "comum" (balanço de 23/12/2026): derruba se der; se o rival tem energia para o forte, defende metade das
// vezes; usa o forte quando o rival não pode se defender (ou 60% das vezes); senão o médio, senão o fraco. Não troca.
//
// ALVO: a curva do misto que o item 18 calibrou (regras antigas: 20/32/55, custo 0/1/3, ...), medida por etapa nas
// médias 55 a 90. Os alvos do item 18 eram: média 65–70 passa as cidades 1 a 4; cidades 5 a 8 pedem 75–80 ou o tipo
// certo; a Liga ~80+ e o tipo certo. --ajustar procura, etapa por etapa, o deslocamento de nível (−8 a +8) que deixa o
// misto mais perto dessa curva na faixa de referência (cidades 1–4: médias 65 e 70; 5–8: 75 e 80; Liga: 80 e 85).
'use strict';
const L = require('../wild_solo.js');
const ETAPAS = require('./wild_solo_etapas.js');
const args = process.argv.slice(2);
const FIT = args.includes('--ajustar');
const N = Number(args.find(a => /^\d+$/.test(a))) || (FIT ? 300 : 400);
const AVGS = [55, 60, 65, 70, 75, 80, 85, 90];
const ALVO = {
  '1.1': [100, 100, 100, 100, 100, 100, 100, 100], '1.2': [100, 100, 100, 100, 100, 100, 100, 100], '1.3': [100, 100, 100, 100, 100, 100, 100, 100],
  '1.4': [100, 100, 100, 100, 100, 100, 100, 100], '1.5': [100, 100, 100, 100, 100, 100, 100, 100], '1.6': [99, 100, 100, 100, 100, 100, 100, 100],
  '1.7': [100, 100, 100, 100, 100, 100, 100, 100], '1.8': [98, 100, 100, 100, 100, 100, 100, 100], '1.9': [28, 50, 68, 84, 94, 97, 100, 100],
  '1.10': [99, 100, 100, 100, 100, 100, 100, 100], '1.11': [96, 99, 99, 100, 100, 100, 100, 100], '2.1': [100, 100, 100, 100, 100, 100, 100, 100],
  '2.2': [99, 100, 100, 100, 100, 100, 100, 100], '2.3': [99, 99, 100, 100, 100, 100, 100, 100], '2.4': [97, 100, 100, 100, 100, 100, 100, 100],
  '2.5': [84, 95, 98, 100, 100, 100, 100, 100], '2.6': [93, 99, 99, 100, 100, 100, 100, 100], '2.7': [76, 89, 96, 99, 100, 100, 100, 100],
  '3.1': [81, 93, 97, 100, 100, 100, 100, 100], '3.2': [100, 100, 100, 100, 100, 100, 100, 100], '3.3': [96, 99, 100, 100, 100, 100, 100, 100],
  '3.4': [53, 76, 89, 98, 100, 100, 100, 100], '3.5': [8, 21, 44, 63, 83, 95, 99, 100], '3.6': [41, 67, 87, 96, 99, 100, 100, 100],
  '3.7': [35, 56, 81, 92, 98, 100, 100, 100], '4.1': [68, 87, 96, 99, 100, 100, 100, 100], '4.2': [100, 100, 100, 100, 100, 100, 100, 100],
  '4.3': [62, 81, 92, 97, 100, 100, 100, 100], '4.4': [56, 75, 87, 96, 98, 100, 100, 100], '4.5': [52, 73, 86, 94, 99, 100, 100, 100],
  '4.6': [16, 31, 56, 79, 91, 98, 99, 100], '4.7': [42, 61, 79, 93, 98, 100, 100, 100], '5.1': [99, 100, 100, 100, 100, 100, 100, 100],
  '5.2': [50, 74, 88, 95, 99, 100, 100, 100], '5.3': [99, 100, 100, 100, 100, 100, 100, 100], '5.4': [6, 18, 37, 59, 80, 93, 98, 99],
  '5.5': [1, 4, 13, 24, 52, 72, 89, 96], '5.6': [52, 76, 89, 96, 99, 100, 100, 100], '5.7': [0, 1, 5, 15, 35, 60, 80, 91],
  '6.1': [82, 94, 99, 100, 100, 100, 100, 100], '6.2': [77, 92, 98, 99, 100, 100, 100, 100], '6.3': [73, 90, 97, 99, 100, 100, 100, 100],
  '6.4': [4, 11, 29, 50, 75, 89, 97, 99], '6.5': [2, 7, 20, 44, 64, 82, 94, 98], '6.6': [1, 4, 11, 26, 49, 67, 86, 95],
  '6.7': [2, 7, 18, 40, 60, 84, 94, 99], '7.1': [99, 100, 100, 100, 100, 100, 100, 100], '7.2': [83, 95, 98, 100, 100, 100, 100, 100],
  '7.3': [98, 100, 100, 100, 100, 100, 100, 100], '7.4': [52, 74, 92, 98, 100, 100, 100, 100], '7.5': [15, 28, 48, 62, 81, 90, 97, 99],
  '7.6': [0, 1, 3, 10, 23, 41, 67, 82], '7.7': [34, 58, 77, 92, 97, 100, 100, 100], '8.1': [100, 100, 100, 100, 100, 100, 100, 100],
  '8.2': [91, 97, 99, 100, 100, 100, 100, 100], '8.3': [58, 77, 86, 94, 99, 100, 100, 100], '8.4': [43, 66, 84, 94, 98, 99, 100, 100],
  '8.5': [0, 1, 3, 10, 27, 44, 68, 84], '8.6': [5, 15, 34, 57, 79, 91, 98, 100], '8.7': [15, 36, 57, 76, 89, 96, 99, 100],
  '9.1': [1, 5, 12, 24, 41, 59, 77, 90], '9.2': [1, 5, 13, 29, 56, 76, 91, 98], '9.3': [0, 0, 0, 1, 4, 12, 28, 51],
  '9.4': [0, 0, 0, 0, 0, 0, 0, 1], '9.5': [0, 0, 2, 9, 22, 45, 68, 88],
};
const ALL = Object.keys(L.TYPES);
const foeTypes = st => st.foes.map(x => L.typesOf(x.ace ? 9 : x.dex));
function bestType(st) {
  const score = t => foeTypes(st).reduce((n, ts) => n + Math.log(L.multiplier(t, ts)), 0);
  return ALL.slice().sort((a, b) => score(b) - score(a))[0];
}
function botPick(b, rng) {
  const me = L.active(b, 'p'), foe = L.active(b, 'f'), R = L.RULES;
  const k = L.killMove(me, foe); if (k >= 0) return { type: 'move', slot: k };
  if (foe.energy >= R.cost[2] && L.canDefend(me) && rng() < 0.5) return { type: 'defend' };
  if (me.energy >= R.cost[2] && (!L.canDefend(foe) || rng() < 0.6)) return { type: 'move', slot: 2 };
  if (me.energy >= R.cost[1]) return { type: 'move', slot: 1 };
  return { type: 'move', slot: 0 };
}
function rngSeed(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function fight(stage, avg, types, rng, shift) {
  const team = types.map(type => {
    const f = L.makeFighter(1, L.flatStats(avg));
    f.types = [type]; f.slots = [type, type, type];
    return f;
  });
  const foes = stage.foes.map(x => L.makeFighter(x.ace ? 9 : x.dex, L.flatStats(Math.max(1, x.level + (shift || 0)))));
  const b = L.createBattle(team, foes, stage.smart);
  while (!b.winner) L.playRound(b, botPick(b, rng), rng);
  return b.winner === 'p';
}
const rate = (s, a, types, n, shift, seed) => { const rng = rngSeed(seed); let w = 0; for (let i = 0; i < n; i++) if (fight(s, a, types, rng, shift)) w++; return 100 * w / n; };
const MIX = ['w', 'f', 'g'];

if (FIT) {
  // Só a faixa de referência de cada parte do mapa conta (a curva nova é mais "deitada": mais fácil com time fraco e
  // mais difícil com time forte, porque a força pesa menos); deslocamento entre −8 e +8; fica 0 se o erro sem ajuste já é de até 3 pontos ou se não melhora 25%.
  // As etapas já vêm com o AJUSTE do arquivo; o resultado é o AJUSTE total.
  const band = city => (city <= 4 ? [65, 70] : city <= 8 ? [75, 80] : [80, 85]);
  const out = {};
  for (const s of ETAPAS.stages()) {
    const key = `${s.city}.${s.stage}`, target = ALVO[key];
    const idx = band(s.city).map(a => AVGS.indexOf(a));
    const loss = shift => idx.reduce((e, i) => e + (rate(s, AVGS[i], MIX, N, shift, 7 + i) - target[i]) ** 2, 0);
    const l0 = loss(0);
    let best = 0, bl = l0;
    for (let d = -8; d <= 8; d++) { if (!d) continue; const l = loss(d); if (l < bl) { bl = l; best = d; } }
    if (bl > 0.75 * l0 || Math.sqrt(l0 / idx.length) <= 3) { best = 0; bl = l0; }
    out[key] = (ETAPAS.AJUSTE[key] || 0) + best;
    process.stderr.write(`${key} ${best >= 0 ? '+' : ''}${best} (erro ${Math.sqrt(bl / idx.length).toFixed(1)} pontos; sem ajuste ${Math.sqrt(l0 / idx.length).toFixed(1)})\n`);
  }
  console.log(JSON.stringify(out));
} else {
  console.log('etapa'.padEnd(34) + AVGS.map(a => `m${a}`.padStart(9)).join(''));
  for (const s of ETAPAS.stages()) {
    if (s.kind === 'trail' && s.stage !== 1 && s.stage !== 6 && s.stage !== 10) continue;
    const best = bestType(s);
    const cells = AVGS.map((a, i) => `${Math.round(rate(s, a, MIX, N, 0, 11 + i))}/${Math.round(rate(s, a, [best, best, best], N, 0, 31 + i))}`.padStart(9));
    console.log(`${s.city}.${s.stage} ${s.name} [${best}]`.slice(0, 33).padEnd(34) + cells.join(''));
  }
  console.log('\ncélulas: % de vitória misto/melhor');
}
