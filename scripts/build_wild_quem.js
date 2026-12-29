// Pistas do "Quem é esse Pokémon?" tiradas das cartas do catálogo do site. Uso: node scripts/build_wild_quem.js saida.json
// Pistas, da mais aberta para a mais direta: 1) tipo nas cartas  2) quantas cartas e uma coleção  3) primeira letra e tamanho do nome
const fs = require('fs'), vm = require('vm'), path = require('path'), R = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(R, f), 'utf8');
const c = { console }; c.window = c; vm.createContext(c);
const run = s => vm.runInContext(s.replace(/^const /mg, 'var '), c);
run(rd('pokedex_nacional.js'));
fs.readdirSync(path.join(R, 'cards')).filter(f => !/_(jp|cn)\.js$/.test(f)).forEach(f => run(rd('cards/' + f)));
fs.readdirSync(R).filter(f => /^legacy_\w+\.js$/.test(f)).forEach(f => run(rd(f)));
const app = rd('app.js'), label = {};
for (const m of app.slice(app.indexOf('const SET_CATALOG=['), app.indexOf('const SET_CATALOG=[') + 9000).matchAll(/\{id:'(\w+)',label:'([^']+)'/g)) label[m[1]] = m[2];
const SP = [...rd('wild_pokemon.js').matchAll(/\{d:(\d+),s:"([^"]+)",n:"([^"]+)",r:"([^"]+)"\}/g)].map(m => ({ d: +m[1], s: m[2], n: m[3] }));
const sets = [];
Object.keys(c).filter(k => /^CARDS_\w+$/.test(k) && Array.isArray(c[k])).forEach(k => { const id = k.slice(6).toLowerCase(); if (label[id]) sets.push([id, label[id], c[k]]); });
(c.LEGACY_SETS || []).forEach(s => sets.push([s.id, s.label, s.data]));
const TP = { Grama: 'Planta', Planta: 'Planta', Fogo: 'Fogo', Agua: 'Água', 'Água': 'Água', 'Aquático': 'Água', Raio: 'Elétrico', Eletrico: 'Elétrico', 'Elétrico': 'Elétrico', Psiquico: 'Psíquico', 'Psíquico': 'Psíquico', Luta: 'Lutador', Lutador: 'Lutador', Trevas: 'Escuridão', 'Escuridão': 'Escuridão', Sombrio: 'Escuridão', Metal: 'Metal', Dragao: 'Dragão', 'Dragão': 'Dragão', Incolor: 'Incolor' };
const by = {}, tipos = {};
sets.forEach(([id, lb, cards]) => cards.forEach(x => {
  const sp = c.speciesFromCardName(String(x.name || '').replace(/\s*\([^)]*\)/g, '').replace(/-(GX|EX|VMAX|VSTAR|V)\b/g, '').trim());
  if (!sp || sp.dex > 151) return;
  const b = by[sp.dex] = by[sp.dex] || { n: 0, sets: {}, t: {} }; b.n++; b.sets[lb] = (b.sets[lb] || 0) + 1;
  if (x.type) { tipos[x.type] = (tipos[x.type] || 0) + 1; if (TP[x.type]) b.t[TP[x.type]] = (b.t[TP[x.type]] || 0) + 1; }
}));
const h = s => parseInt(require('crypto').createHash('md5').update(s).digest('hex').slice(0, 6), 16);
const out = SP.map(m => {
  const b = by[m.d], nome = m.n.replace(/[♀♂]/g, '').trim(), letras = nome.replace(/[^A-Za-zÀ-ú]/g, '').length;
  const t = b && Object.entries(b.t).sort((x, y) => y[1] - x[1])[0];
  const st = b ? Object.keys(b.sets) : [], clean = l => l.split('—').pop().trim();
  return { s: m.s, tem: !!b, c1: t ? `Nas cartas, ele costuma ser do tipo ${t[0]}.` : null,
    c2: b ? `O catálogo tem ${b.n} ${b.n === 1 ? 'carta' : 'cartas'} dele, em ${st.length} ${st.length === 1 ? 'coleção' : 'coleções'}. Uma delas é ${clean(st[h(m.s) % st.length])}.` : null,
    c3: `O nome na carta começa com ${nome[0]} e tem ${letras} letras.` };
});
console.log('coleções', sets.length, 'tipos', tipos);
console.log('sem carta:', out.filter(x => !x.tem).map(x => x.s).join(' ') || '-', '| sem tipo:', out.filter(x => !x.c1).map(x => x.s).join(' ') || '-');
console.log(out[24], out[122], out[131]);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out));
