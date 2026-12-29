// Simula a Agenda do dia (sql/wild_lote2_dia_a_dia_29dez2026.sql, wp_agenda_fill) com a MESMA conta do banco:
// cada dia entram as espécies há mais tempo sem aparecer, com um sorteio (md5) que desempata e embaralha os grupos.
// uso: node scripts/wild_agenda_simular.js [dias] [peso do sorteio]
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const src = fs.readFileSync(path.join(__dirname, '..', 'wild_pokemon.js'), 'utf8');
const SP = [...src.matchAll(/\{d:(\d+),s:"([^"]+)",n:"([^"]+)",r:"([^"]+)"\}/g)].map(m => ({ d: +m[1], s: m[2], r: m[4] }));
const PER = { comum: 10, rara: 7, especial: 3 };
const h = s => parseInt(crypto.createHash('md5').update(s).digest('hex').slice(0, 8), 16) / 4294967296; // = wp_hash01
function agenda(days, J, start = '2026-12-27') {
  const t0 = Date.parse(start + 'T00:00:00Z'), last = {}, out = [];
  for (let i = 0; i < days; i++) {
    const iso = new Date(t0 + i * 864e5).toISOString().slice(0, 10), day = { iso };
    for (const r in PER) {
      const list = SP.filter(x => x.r === r);
      day[r] = list.map(x => ({ s: x.s, p: (last[x.s] != null ? i - last[x.s] : i + h('inicio:' + x.s) * list.length / PER[r]) + J * h(iso + ':' + x.s) }))
        .sort((a, b) => b.p - a.p || (a.s < b.s ? -1 : 1)).slice(0, PER[r]).map(x => x.s);
      day[r].forEach(s => { last[s] = i; });
    }
    out.push(day);
  }
  return out;
}
module.exports = { agenda, SP, PER, h };
if (require.main === module) {
  const N = +process.argv[2] || 730, Js = process.argv[3] ? [+process.argv[3]] : [0.5, 4];
  for (const J of Js) {
    const A = agenda(N, J);
    console.log(`\nsorteio ${J} · ${N} dias`);
    for (const r in PER) {
      const seen = {}, gaps = [], wd = {}, first = [], pair = {};
      A.forEach((d, i) => d[r].forEach(s => { if (seen[s] != null) gaps.push(i - seen[s]); else first.push(i); seen[s] = i; (wd[s] = wd[s] || [0, 0, 0, 0, 0, 0, 0])[i % 7]++; }));
      gaps.sort((a, b) => a - b); const q = p => gaps[Math.floor(p * (gaps.length - 1))];
      const total = SP.filter(x => x.r === r).length, tail = Math.max(...SP.filter(x => x.r === r).map(x => N - 1 - seen[x.s]));
      const wmax = Math.max(...Object.values(wd).map(a => Math.max(...a) / a.reduce((x, y) => x + y))), wzero = Object.values(wd).filter(a => a.some(v => !v)).length;
      console.log(`  ${r.padEnd(9)} ${total} espécies: volta em média ${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1)} dias (mín ${q(0)}, 10% ${q(.1)}, 90% ${q(.9)}, máx ${q(1)}); todas já vistas no dia ${Math.max(...first) + 1}; maior espera no fim ${tail}; maior peso num só dia da semana ${(wmax * 100).toFixed(0)}%; nunca em algum dia da semana: ${wzero}`);
    }
  }
}
