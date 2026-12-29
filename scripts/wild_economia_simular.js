// Simula bolas, doces e aparições por espécie com as regras do servidor. uso: node scripts/wild_economia_simular.js
// Versões: hoje (antes de 28/12/2026), lote1, lote2, lote3. Pessoa que joga todos os dias por 10, 30 ou 60 min.
const { agenda, SP } = require('./wild_agenda_simular.js');
const fs = require('fs'), path = require('path');
const T = fs.readFileSync(path.join(__dirname, '..', 'wild_kanto.js'), 'utf8').match(/const T = '([a-z ]+)'/)[1].split(' ');
SP.forEach(s => { s.t = T[s.d - 1]; });
const by = Object.fromEntries(SP.map(s => [s.s, s])), POOL = r => SP.filter(s => s.r === r), U = POOL('ultra_rara').map(s => s.s);
const RATE = { p: { comum: .9, rara: .35, especial: .1, ultra_rara: .02 }, g: { comum: .97, rara: .7, especial: .35, ultra_rara: .1 }, u: { comum: .99, rara: .9, especial: .65, ultra_rara: .3 } };
const CANDY = { comum: .1, rara: .25, especial: .5, ultra_rara: 1 };
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; let x = seed; x ^= x >>> 15; x = Math.imul(x, 2246822519); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
const any = a => a[Math.floor(rnd() * a.length)];
const DAYS = 180, AG = agenda(DAYS + 8, 4), HAB = ['nve', 'gbp', 'wi', 'rtl', 'fyd'];
const ULTRA = { util: 4, fds: 40 }; // peso em 384 (lote 3): dia de semana e fim de semana; antes 24 todo dia
const PESO_ALVO = 3, PESO_SEMANA = 3; // lote 3: no dia dele, o alvo do Radar pesa 3; o Pokémon da semana que falta também
function jogador(ver, min) {
  const b = { p: 5, g: 2, u: 1 }, dex = {}, seen = {}, o = { ganhas: 0, gastas: 0, semBola: 0, ap: 0, ultra: 0, ultraCap: 0, doces: 0, usados: 0, marcos: {}, semanas: 0, semanasOk: 0, radar: [] };
  const add = (k, n) => { b[k] += n; o.ganhas += n; }; const L = { hoje: 0, lote1: 1, lote2: 2, lote3: 3 }[ver];
  let sem = { cap: 0, quiz: 0, trio: null, got: new Set(), pago: 0 }, doce = 0, bag = 0, alvo = null, miss = 0, alvoDia = 0;
  for (let d = 0; d < DAYS; d++) {
    const wd = d % 7 /* 0 = domingo 27/12 */, fds = wd === 0 || wd === 6;
    if (wd === 1 || d === 0) { sem = { cap: 0, quiz: 0, got: new Set(), pago: 0, trio: null }; if (L >= 3) { const dias = AG.slice(d, d + 7), c = [...new Set(dias.flatMap(x => x.comum))], r = [...new Set(dias.flatMap(x => x.rara))]; const a = any(c); let e; do { e = any(c); } while (e === a); sem.trio = [a, e, any(r)]; o.semanas++; } }
    let cap = 0, raro = 0, pass = 0, t = 60 + rnd() * 160, boost = 0, usos = 0; add('g', 1);
    if (L >= 2 && rnd() < .7) { if (rnd() < .5) add('g', 1); else add('p', 1); if (++sem.quiz === 5) add('u', 1); }
    if (L >= 1 && rnd() < .75) add('p', 1); // visitar as cartas: sai em 3 de cada 4 dias e vale 1
    const hab = any(HAB);
    if (L >= 3 && !alvo) { const f = SP.filter(s => !dex[s.s] && s.r !== 'ultra_rara'); if (f.length) { alvo = any(f).s; miss = 0; alvoDia = d; } }
    if (L >= 3 && doce >= 4 && min >= 30) { doce--; o.usados++; usos++; boost = 1800; }
    while (t < min * 60) {
      o.ap++; if (rnd() < .4 && pass < 10) { pass++; add('p', 1); }
      let r = rnd() * 384, ra; const uw = L >= 3 ? (fds ? ULTRA.fds : ULTRA.util) : 24, k = (384 - uw) / 360;
      ra = r < 240 * k ? 'comum' : r < 326 * k ? 'rara' : r < 360 * k ? 'especial' : 'ultra_rara'; let s;
      if (L < 2) s = any(POOL(ra)).s;
      else if (ra === 'ultra_rara') { const wk = Math.floor((d + 1) / 7), par = [U[wk * 2 % 6], U[(wk * 2 + 1) % 6]]; s = L >= 3 && fds && rnd() < .85 ? any(par) : any(U); }
      else { let pool = AG[d][ra].slice(); if (L >= 3) sem.trio.forEach(x => { if (by[x].r === ra && !pool.includes(x)) pool.push(x); }); const w = pool.map(x => ([...by[x].t].some(c => hab.includes(c)) ? 2 : 1) * (L >= 3 && x === alvo ? PESO_ALVO : 1) * (L >= 3 && sem.trio.includes(x) && !sem.got.has(x) ? PESO_SEMANA : 1)); let z = rnd() * w.reduce((a, c) => a + c, 0), i = 0; while ((z -= w[i]) >= 0) i++; s = pool[i]; }
      seen[s] = (seen[s] || 0) + 1; if (ra === 'ultra_rara') o.ultra++;
      if (b.p + b.g + b.u === 0) { if (pass < 10) { pass++; add('p', 1); } }
      const ord = ra === 'comum' ? ['p', 'g', 'u'] : ra === 'rara' ? ['g', 'p', 'u'] : ['u', 'g', 'p']; const q = ord.find(x => b[x] > 0);
      let bonus = 0; if (s === alvo) { miss++; bonus = .05 * Math.min(5, miss - 1); }
      if (rnd() < .9) { if (!q) o.semBola++; else { b[q]--; o.gastas++;
        if (rnd() < Math.min(.99, RATE[q][ra] * 1.12 + bonus)) { cap++; sem.cap++; if (ra !== 'comum') raro++; if (!dex[s]) { dex[s] = 0; } dex[s]++; if (ra === 'ultra_rara') o.ultraCap++;
          if (++bag > 20 && rnd() < CANDY[ra]) { doce++; o.doces++; }
          if (L >= 3 && sem.trio.includes(s)) { sem.got.add(s); if (sem.got.size === 3 && !sem.pago) { sem.pago = 1; doce += 3; o.doces += 3; o.semanasOk++; } }
          if (s === alvo) { o.radar.push(d - alvoDia); alvo = null; }
        } } }
      const iv = 225 * (.5 + rnd()); t += boost > 0 ? iv / 2 : iv; if (boost > 0) boost -= iv / 2;
    }
    const pr = L >= 1 ? 1 : .31; // hoje, 31% dos prêmios eram resgatados
    if (cap >= 4 && rnd() < pr) add('p', 2); if (raro >= 1 && rnd() < pr) add('p', 2); if (cap >= 4 && raro >= 1 && rnd() < pr) add('g', 1);
    if (wd === 0 && sem.cap >= 25 && rnd() < pr) { add('p', 3); add('g', 1); }
    if ([29, 59, 89, 179].includes(d)) o.marcos[d + 1] = Object.keys(dex).length;
    if (d === 6) { o.b7 = b.p + b.g + b.u; }
  }
  o.saldo = b.p + b.g + b.u; o.vistos = seen; return o;
}
const N = 60, avg = (a, f) => a.reduce((x, y) => x + f(y), 0) / a.length;
for (const min of [10, 30, 60]) {
  console.log(`\n${min} min por dia (média de ${N} pessoas, ${DAYS} dias)`);
  for (const v of ['hoje', 'lote1', 'lote2', 'lote3']) {
    const R = Array.from({ length: N }, () => jogador(v, min)), D = f => (avg(R, f) / DAYS).toFixed(1);
    const c = SP.filter(s => s.r === 'comum').map(s => avg(R, o => o.vistos[s.s] || 0)), mm = r => { const a = SP.filter(s => s.r === r).map(s => avg(R, o => o.vistos[s.s] || 0)); return `${Math.min(...a).toFixed(1)}–${Math.max(...a).toFixed(1)}`; };
    console.log(`  ${v.padEnd(6)} por dia: ${D(o => o.ap)} aparições, ${D(o => o.ganhas)} bolas ganhas, ${D(o => o.gastas)} gastas, sem bola ${(100 * avg(R, o => o.semBola / o.ap)).toFixed(1)}% | saldo final ${avg(R, o => o.saldo).toFixed(0)} | espécies em 30/60/90/180 dias: ${[30, 60, 90, 180].map(k => avg(R, o => o.marcos[k]).toFixed(0)).join('/')} | ultra-raros vistos ${avg(R, o => o.ultra).toFixed(1)}, capturados ${avg(R, o => o.ultraCap).toFixed(1)}`
      + ` | doces por semana ${(avg(R, o => o.doces) / DAYS * 7).toFixed(1)}${v === 'lote3' ? `, usados para acelerar ${(avg(R, o => o.usados) / DAYS * 7).toFixed(1)}; semana completa ${(100 * avg(R, o => o.semanasOk / o.semanas)).toFixed(0)}%; alvo do Radar em ${(R.flatMap(o => o.radar).reduce((a, b) => a + b, 0) / Math.max(1, R.flatMap(o => o.radar).length)).toFixed(0)} dias` : ''}`);
    console.log(`         vezes que cada espécie aparece em ${DAYS} dias (menor–maior): comum ${mm('comum')}, rara ${mm('rara')}, especial ${mm('especial')}, ultra ${mm('ultra_rara')}`);
  }
}
