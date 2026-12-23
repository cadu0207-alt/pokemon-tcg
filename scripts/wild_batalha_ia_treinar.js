// ================================================================
// MyDeck — treino da tabela do rival da batalha (AI.table em wild_solo.js = ai_table em wp_tb_rules) — 23/12/2026
// ================================================================
// Uso: node scripts/wild_batalha_ia_treinar.js [rodadas=6]   (alguns minutos; imprime a tabela nova)
//
// Como funciona (busca simples, com semente fixa):
//   1. acha uma "melhor resposta" do jogador contra a tabela atual (tabela própria do jogador, subida de morro);
//   2. guarda essa resposta num grupo de adversários, junto com as estratégias fixas de wild_batalha_simular.js;
//   3. mexe na tabela do rival para baixar a pior % de vitória do grupo, com uma multa se médio, guardar, defesa ou
//      esperta ficarem abaixo de 42% (ninguém deve ser punido por jogar simples demais);
//   4. repete.
// Lutas 1x1, média 60 × 60, tipo neutro, com as regras de wild_solo.js. A tabela sai em pesos 0–100 por estado
// (fraco, médio, forte, defender). Estados nunca visitados (0 a 2: o outro não pode nem usar o forte nem se defender)
// foram copiados à mão dos estados 6 a 8 na versão gravada.
'use strict';
const L = require('../wild_solo.js');
const { NEW, STRATS, rngSeed } = require('./wild_batalha_simular.js');

const ROUNDS = Number(process.argv[2]) || 6;
const clone = W => W.map(r => r.slice());
function pickTab(W, me, you, rng) { // mesma regra do rival, com a tabela W (sem a mistura "sem pensar")
  const k = L.killMove(me, you); if (k >= 0) return { type: 'move', slot: k };
  const w = W[L.aiState(me, you)].map((x, i) => (i < 3 ? (me.energy >= L.RULES.cost[i] ? x : 0) : (L.canDefend(me) ? x : 0)));
  const tot = w.reduce((a, b) => a + b, 0);
  if (tot <= 0) return { type: 'move', slot: 0 };
  let x = rng() * tot;
  for (let i = 0; i < 4; i++) { x -= w[i]; if (x < 0 && w[i] > 0) return i < 3 ? { type: 'move', slot: i } : { type: 'defend' }; }
  return { type: 'move', slot: 0 };
}
const tabPlayer = W => (M, b, rng) => pickTab(W, L.active(b, 'p'), L.active(b, 'f'), rng);
function duel(table, strat, n, seed) {
  L.AI.table = table;
  const rng = rngSeed(seed); let w = 0;
  for (let i = 0; i < n; i++) {
    const b = NEW.battle([NEW.fighter(60, ['n'])], [NEW.fighter(60, ['n'])]);
    while (!b.winner) NEW.round(b, strat(NEW, b, rng), rng);
    if (b.winner === 'p') w++;
  }
  return w / n;
}
const rnd = rngSeed(4242);
function mutate(W) {
  const W2 = clone(W), s = Math.floor(rnd() * W.length), a = Math.floor(rnd() * 4);
  W2[s][a] = Math.max(0, W2[s][a] + (rnd() - 0.5) * 0.8);
  if (rnd() < 0.15) W2[s][a] = 0;
  return W2;
}
function bestResponse(table, iters) {
  let W = clone(table), best = duel(table, tabPlayer(W), 2000, 11);
  for (let i = 0; i < iters; i++) { const W2 = mutate(W); const v = duel(table, tabPlayer(W2), 2000, 11); if (v > best) { best = v; W = W2; } }
  return { W, v: duel(table, tabPlayer(W), 8000, 777) };
}
const KEY = ['médio', 'guardar', 'defesa', 'esperta'].map(k => STRATS[k]);
const FIXED = Object.entries(STRATS).filter(([k]) => k !== 'testa tudo').map(([, s]) => s);
function score(table, pool, n) {
  let m = 0; for (const s of pool) m = Math.max(m, duel(table, s, n, 5));
  let pen = 0; for (const s of KEY) pen += Math.max(0, 0.42 - duel(table, s, n, 6));
  return m + 2 * pen;
}
let table = Array.from({ length: 12 }, () => [1, 1, 1, 1]);
const pool = FIXED.slice();
for (let r = 0; r < ROUNDS; r++) {
  const br = bestResponse(table, 300);
  pool.push(tabPlayer(br.W));
  let cur = score(table, pool, 1500);
  for (let i = 0; i < 300; i++) { const T2 = mutate(table); const v = score(T2, pool, 1500); if (v < cur) { cur = v; table = T2; } }
  console.log(`rodada ${r + 1}: melhor resposta achada ${(100 * br.v).toFixed(1)}% → pior caso do grupo depois ${(100 * cur).toFixed(1)}%`);
}
const out = table.map(row => { const t = row.reduce((a, b) => a + b, 0) || 1; return row.map(x => Math.round(100 * x / t)); });
console.log('tabela (pesos fraco, médio, forte, defender por estado 0..11):');
console.log(JSON.stringify(out));
