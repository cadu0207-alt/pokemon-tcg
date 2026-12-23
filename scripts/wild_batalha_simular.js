// ================================================================
// MyDeck — Pokémon Escondidos: simulação da batalha por turnos (antes × depois do balanço de 23/12/2026)
// ================================================================
// Uso:  node scripts/wild_batalha_simular.js [lutas]        → tabelas antes/depois (padrão 10000 lutas por célula)
//       node scripts/wild_batalha_simular.js --sql          → JSON de wp_tb_rules() para colar no SQL
//
// "depois" usa o motor de wild_solo.js (RULES, AI, playRound), que repete o servidor: wp_tb_round, wp_tb_damage,
// wp_tb_ai, wp_tb_kill_move (sql/wild_batalha_balanco_23dez2026.sql). "antes" é a cópia, aqui embaixo, das funções
// como estavam no banco antes do balanço (battle_turn, wp_tb_damage e wp_tb_rival_choose com esperteza 0,5).
// Sorteio com semente fixa: rodar de novo dá os mesmos números.
//
// Lutas 1x1 entre Pokémon de um tipo só e os 5 atributos iguais ("60" = média 60). "+20" = você 80 contra 60.
// O rival joga com a IA do servidor (batalha entre treinadores). Estratégias do jogador:
//   fraco      só o golpe fraco
//   médio      o médio sempre que der, senão o fraco
//   guardar    o forte sempre que der, senão o fraco (guarda energia)
//   agressiva  o golpe mais forte que der na hora
//   defesa     defende quando o rival tem energia para o forte (e pode defender); senão agressiva
//   esperta    uma mistura razoável: derruba se der; com o rival podendo usar o forte, defende metade das vezes;
//              usa o forte quando o rival não pode se defender (ou 60% das vezes); senão médio ou fraco
//   aleatória  qualquer jogada possível
//   testa tudo a cada rodada experimenta cada jogada com 30 continuações e fica com a melhor (conhece a IA do
//              rival por dentro: é um teto do que um jogador muito bom consegue)
'use strict';
const L = require('../wild_solo.js');

function rngSeed(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const flat = L.flatStats;

// ── motor "depois": wild_solo.js ─────────────────────────────────
const NEW = {
  name: 'depois',
  R: L.RULES,
  fighter(stat, types) { const f = L.makeFighter(1, flat(stat)); f.types = types; f.slots = [types[0], types[1] || types[0], types[0]]; return f; },
  battle: (team, foes) => L.createBattle(team, foes, 1),
  round: (b, a, rng) => L.playRound(b, a, rng),
  legal: (b, a) => L.legal(b, a),
  canDefend: f => L.canDefend(f),
  kill: (me, you) => L.killMove(me, you),
  // continuação do "testa tudo": o jogador passa a jogar como a IA (mesma tabela)
  follow: (b, rng) => L.aiChoose(L.active(b, 'p'), L.active(b, 'f'), 1, rng),
};

// ── motor "antes": cópia das funções do banco antes do balanço ─────
const OLD_R = { power: [20, 32, 55], cost: [0, 1, 3], maxEnergy: 5, startEnergy: 1, defend: 0.5, spread: 0.15, critDiv: 250, critMult: 1.5, heal: 0.2, maxRounds: 60 };
const act = (b, s) => (s === 'p' ? b.team[b.p] : b.foes[b.f]);
function oldDamage(att, tgt, k, rng) {
  const crit = rng() < att.stats.crit / OLD_R.critDiv;
  return Math.max(1, Math.round(OLD_R.power[k] * (0.75 + att.stats.atk / 200) * (1 - (tgt.stats.def - 50) / 300) *
    L.multiplier(att.slots[k], tgt.types) * (0.85 + rng() * 0.30) * (crit ? 1.5 : 1)));
}
function oldRival(me, you, rng) { // wp_tb_rival_choose (c_smart 0,5)
  if (you.energy >= 3 && rng() < 0.1 + 0.5 * 0.25) return { type: 'defend' };
  if (me.energy >= 3 && rng() < 0.75) return { type: 'move', slot: 2 };
  const v0 = 20 * L.multiplier(me.slots[0], you.types), v1 = 32 * L.multiplier(me.slots[1], you.types);
  if (me.energy >= 1 && rng() < 0.3 + 0.5 * 0.2 && v1 > v0) return { type: 'move', slot: 1 };
  return { type: 'move', slot: 0 };
}
const OLD = {
  name: 'antes',
  R: OLD_R,
  fighter(stat, types) { const hp = Math.round(100 + stat * 0.8); return { types, slots: [types[0], types[1] || types[0], types[0]], stats: flat(stat), maxHp: hp, hp, energy: 1 }; },
  battle: (team, foes) => ({ team, foes, p: 0, f: 0, rounds: 0, winner: null }),
  legal: (b, a) => a.type === 'defend' || (a.type === 'move' && act(b, 'p').energy >= OLD_R.cost[a.slot]),
  canDefend: () => true,
  kill: (me, you) => { // "derruba se der" do jogador esperto, nas contas antigas
    for (const k of [0, 1, 2]) if (me.energy >= OLD_R.cost[k] && OLD_R.power[k] * (0.75 + me.stats.atk / 200) * (1 - (you.stats.def - 50) / 300) * L.multiplier(me.slots[k], you.types) * 0.85 * 0.5 >= you.hp) return k;
    return -1;
  },
  follow: (b) => (act(b, 'p').energy >= 1 ? { type: 'move', slot: 1 } : { type: 'move', slot: 0 }), // o médio era o melhor
  round(b, pick, rng) {
    const pf = oldRival(act(b, 'f'), act(b, 'p'), rng);
    b.rounds++;
    const you = act(b, 'p'), foe = act(b, 'f');
    const guard = { p: pick.type === 'defend', f: pf.type === 'defend' };
    const lead = Math.max(-0.4, Math.min(0.4, (you.stats.spd - foe.stats.spd) / 100));
    const F = { p: you, f: foe }, P = { p: pick, f: pf };
    for (const side of (rng() < 0.5 + lead ? ['p', 'f'] : ['f', 'p'])) {
      const o = side === 'p' ? 'f' : 'p', a = P[side];
      if (a.type !== 'move' || F[side].hp <= 0 || F[o].hp <= 0) continue;
      F[side].energy -= OLD_R.cost[a.slot];
      let d = oldDamage(F[side], F[o], a.slot, rng);
      if (guard[o]) d = Math.max(1, Math.round(d * 0.5));
      F[o].hp = Math.max(0, F[o].hp - d);
    }
    for (const s of ['p', 'f']) F[s].energy = Math.min(5, F[s].energy + 1 + (guard[s] ? 1 : 0));
    if (foe.hp === 0) b.winner = 'p'; else if (you.hp === 0) b.winner = 'f';
    if (!b.winner && b.rounds >= 60) b.winner = you.hp / you.maxHp >= foe.hp / foe.maxHp ? 'p' : 'f';
  },
};

// ── estratégias do jogador ───────────────────────────────────────
const MOVE = k => ({ type: 'move', slot: k });
const DEF = { type: 'defend' };
const STRATS = {
  'fraco': () => MOVE(0),
  'médio': (M, b) => (M.legal(b, MOVE(1)) ? MOVE(1) : MOVE(0)),
  'guardar': (M, b) => (M.legal(b, MOVE(2)) ? MOVE(2) : MOVE(0)),
  'agressiva': (M, b) => [MOVE(2), MOVE(1), MOVE(0)].find(a => M.legal(b, a)),
  'defesa': (M, b) => (act(b, 'f').energy >= M.R.cost[2] && M.legal(b, DEF) ? DEF : STRATS.agressiva(M, b)),
  'esperta': (M, b, rng) => {
    const me = act(b, 'p'), f = act(b, 'f');
    const k = M.kill(me, f); if (k >= 0) return MOVE(k);
    if (f.energy >= M.R.cost[2] && M.legal(b, DEF) && rng() < 0.5) return DEF;
    if (M.legal(b, MOVE(2)) && (!M.canDefend(f) || rng() < 0.6)) return MOVE(2);
    return M.legal(b, MOVE(1)) ? MOVE(1) : MOVE(0);
  },
  'aleatória': (M, b, rng) => { const all = [MOVE(0), MOVE(1), MOVE(2), DEF].filter(a => M.legal(b, a)); return all[Math.floor(rng() * all.length)]; },
  'testa tudo': (M, b, rng) => {
    const clone = x => Object.assign({}, x, { team: x.team.map(f => Object.assign({}, f)), foes: x.foes.map(f => Object.assign({}, f)) });
    const follow = (c) => { const me = act(c, 'p'), f = act(c, 'f'); const k = M.kill(me, f); return k >= 0 ? MOVE(k) : M.follow(c, rng); };
    let best = MOVE(0), bv = -1;
    for (const a of [MOVE(0), MOVE(1), MOVE(2), DEF].filter(x => M.legal(b, x))) {
      let w = 0;
      for (let i = 0; i < 30; i++) { const c = clone(b); M.round(c, a, rng); while (!c.winner) M.round(c, follow(c), rng); if (c.winner === 'p') w++; }
      if (w > bv) { bv = w; best = a; }
    }
    return best;
  },
};

const SCEN = [
  ['iguais', 60, 60, ['n'], ['n']],
  ['+20', 80, 60, ['n'], ['n']],
  ['−20', 60, 80, ['n'], ['n']],
  ['+35', 85, 50, ['n'], ['n']],
  ['−35', 50, 85, ['n'], ['n']],
  ['tipo a favor', 60, 60, ['w'], ['f']],
  ['tipo a favor, −20', 60, 80, ['w'], ['f']],
];

function winRate(M, strat, scen, n, seed) {
  const rng = rngSeed(seed);
  let w = 0, rounds = 0;
  for (let i = 0; i < n; i++) {
    const b = M.battle([M.fighter(scen[1], scen[3])], [M.fighter(scen[2], scen[4])]);
    while (!b.winner) M.round(b, strat(M, b, rng), rng);
    if (b.winner === 'p') w++;
    rounds += b.rounds;
  }
  return { win: w / n, rounds: rounds / n };
}

function table(M, n) {
  console.log(`\n### ${M.name} — % de vitória do jogador (1x1, rival com a IA do servidor)\n`);
  console.log(`| Estratégia | ${SCEN.map(s => s[0]).join(' | ')} | rodadas (iguais) |`);
  console.log(`|---|${SCEN.map(() => '---:').join('|')}|---:|`);
  Object.entries(STRATS).forEach(([name, st], i) => {
    const nn = name === 'testa tudo' ? Math.max(200, Math.round(n / 10)) : n;
    const cells = SCEN.map((sc, j) => winRate(M, st, sc, nn, 1000 + i * 31 + j));
    console.log(`| ${name} | ${cells.map(c => (100 * c.win).toFixed(1)).join(' | ')} | ${cells[0].rounds.toFixed(1)} |`);
  });
}

if (require.main === module) {
  if (process.argv.includes('--sql')) {
    const R = L.RULES, A = L.AI;
    console.log(JSON.stringify({
      power: R.power, cost: R.cost, max_energy: R.maxEnergy, start_energy: R.startEnergy, regen: R.regen,
      guard: R.defend, guard_energy: R.defendEnergy, guard_twice: R.defendTwice, spread: R.spread,
      crit_div: R.critDiv, crit_mult: R.critMult, heal: R.heal, max_rounds: R.maxRounds,
      hp_base: R.hpBase, hp_mult: R.hpMult, atk_div: R.atkDiv, def_div: R.defDiv, spd_div: R.spdDiv,
      ai_kill: A.kill, ai_naive: A.naive, ai_table: A.table,
    }));
  } else {
    const n = Number(process.argv[2]) || 10000;
    console.log(`Simulação da batalha 1x1 — ${n} lutas por célula ("testa tudo": ${Math.max(200, Math.round(n / 10))})`);
    table(OLD, n);
    table(NEW, n);
  }
}

module.exports = { rngSeed, NEW, OLD, STRATS, SCEN, winRate };
