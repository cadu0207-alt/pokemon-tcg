// Calibração do modo solo no Node: node scripts/wild_solo_calibrar.js
// Simula um jogador "comum" (golpe forte com 3 de energia, médio se tiver vantagem, senão o fraco) contra cada etapa,
// com time de 3 de média A em todos os atributos. "misto" = Água, Fogo e Planta (os tipos dos iniciais), sem escolher
// por rival; "melhor" = os 3 do tipo que mais leva vantagem sobre os rivais daquela etapa. Mesmas contas do servidor (wp_tb_damage, wp_type_mult 1,5/0,67, cura de 20%).
'use strict';
const L = require('../wild_solo.js');
const { stages } = require('./wild_solo_etapas.js');
const N = Number(process.argv[2]) || 400;
const ALL = Object.keys(L.TYPES);
const foeTypes = st => st.foes.map(x => L.typesOf(x.ace ? 9 : x.dex));
function bestType(st) {
  const score = t => foeTypes(st).reduce((n, ts) => n + Math.log(L.multiplier(t, ts)), 0);
  return ALL.slice().sort((a, b) => score(b) - score(a))[0];
}
function botPick(b) {
  const me = L.active(b, 'p'), foe = L.active(b, 'f');
  if (me.energy >= 3) return { type: 'move', slot: 2 };
  if (me.energy >= 1 && L.multiplier(me.slots[1], foe.types) > L.multiplier(me.slots[0], foe.types)) return { type: 'move', slot: 1 };
  return { type: 'move', slot: 0 };
}
function fight(stage, avg, types) {
  const team = types.map(type => {
    const f = L.makeFighter(1, L.flatStats(avg));
    f.types = [type]; f.slots = [type, type, type];
    return f;
  });
  const foes = stage.foes.map(x => L.makeFighter(x.ace ? 9 : x.dex, L.flatStats(x.level)));
  const b = L.createBattle(team, foes, stage.smart);
  let guard = 0;
  while (!b.winner && guard++ < 60) L.playRound(b, botPick(b));
  if (!b.winner) b.winner = 'f';
  return b.winner === 'p';
}
const avgs = [55, 60, 65, 70, 75, 80, 85, 90];
console.log('etapa'.padEnd(34) + avgs.map(a => `m${a}`.padStart(9)).join(''));
for (const s of stages()) {
  if (s.kind === 'trail' && s.stage !== 1 && s.stage !== 6 && s.stage !== 10) continue;
  const best = bestType(s);
  const cells = avgs.map(a => {
    let w1 = 0, w2 = 0;
    for (let i = 0; i < N; i++) { if (fight(s, a, [best, best, best])) w1++; if (fight(s, a, ['w', 'f', 'g'])) w2++; }
    return `${Math.round(100 * w2 / N)}/${Math.round(100 * w1 / N)}`.padStart(9);
  });
  console.log(`${s.city}.${s.stage} ${s.name} [${best}]`.slice(0, 33).padEnd(34) + cells.join(''));
}
console.log('\ncélulas: % de vitória misto/melhor');
