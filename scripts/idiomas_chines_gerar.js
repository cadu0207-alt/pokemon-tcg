// Gera a lista de uma coleção em chinês simplificado, mostrada dentro da coleção PT correspondente.
// Fonte: https://github.com/duanxr/PTCG-CHS-Datasets (lida em memória, ~28 MB).
// Uso: node scripts/idiomas_chines_gerar.js CSV10.5C zsv10pt5
//   → cards/cards_zsv10pt5_cn.js (CARDS_ZSV10PT5CN)
// Regras: a coleção chinesa INTEIRA, uma carta por número (sem as variantes de reverse), sem preço.
// `name` é o nome em português (tirado da coleção PT); o nome chinês fica em `nameZh`.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const [code, ptId] = process.argv.slice(2);
if (!code || !ptId) { console.error('uso: node scripts/idiomas_chines_gerar.js <código CN> <id PT>'); process.exit(1); }

// Treinadores e energias que o casamento por ilustrador não resolve: preencher aqui (nome chinês → português).
const MANUAL = { '能量硬币': 'Moeda Energética', '宝可装置3.0': 'Pokégear 3.0', '棱镜能量': 'Energia de Prisma', '能量回收': 'Recuperação de Energia', '道具拆除器': 'Sucateador de Ferramentas', '点火能量': 'Energia de Ignição' };

const RARE = { C: 'Comum', U: 'Incomum', R: 'Rara', RR: 'Rara Dupla', AR: 'Rara Ilustrada', SR: 'Ultra Rara', SAR: 'Rara Ilustrada Especial', BWR: 'Rara Preto e Branco' };

function loadPT(file) {
  const src = fs.readFileSync(path.join(ROOT, 'cards', file), 'utf8');
  const name = (src.match(/const (CARDS_\w+)\s*=/) || [])[1];
  return name ? new Function(src + ';return ' + name)() : [];
}
const pt = loadPT(`cards_${ptId}.js`);
const others = fs.readdirSync(path.join(ROOT, 'cards'))
  .filter((f) => /^cards_(sv|zsv|rsv|me|meg)\w*\.js$/.test(f) && !/_cn|_jp/.test(f) && f !== `cards_${ptId}.js`)
  .flatMap((f) => { try { return loadPT(f); } catch (e) { return []; } });

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isEx = (s) => /ex$/i.test(String(s || '').trim());
const species = (cards, dex) => {
  // o nome mais curto para aquele número da Pokédex é o da espécie, sem "ex" nem dono
  const names = cards.filter((c) => c.dex === dex).map((c) => c.name.replace(/[ -]ex$/i, '')).sort((a, b) => a.length - b.length);
  return names[0];
};

(async () => {
  const data = await (await fetch('https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/ptcg_chs_infos.json')).json();
  const col = data.collections.find((c) => c.commodityCode === code);
  if (!col) throw new Error('coleção não encontrada: ' + code);

  const byNum = new Map();
  for (const k of col.cards) {
    const n = String(k.details.collectionNumber).split('/')[0];
    const cur = byNum.get(n);
    if (!cur || (k.details.special_shiny_type || 0) < (cur.details.special_shiny_type || 0)) byNum.set(n, k);
  }
  const list = [...byNum.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  const printed = parseInt(String(list[0][1].details.collectionNumber).split('/')[1], 10);

  // cartas "ex" vêm sem número da Pokédex na fonte: usa o da mesma espécie sem o "ex"
  const dexByName = new Map([['君主蛇', '0497']]); // espécies sem nenhuma carta numerada na fonte
  for (const x of data.collections) for (const k of x.cards) if (k.details.pokedexCode) dexByName.set(k.name, k.details.pokedexCode);

  const typeVotes = {}; const review = []; const missing = []; const out = [];
  const trainerNames = new Map();
  for (const [n, k] of list) {
    const d = k.details;
    const artist = (d.illustratorName || [])[0] || '';
    const kind = String(d.cardType);
    const card = { n, artist };
    let name = null;
    if (kind === '1') {
      const dex = parseInt(d.pokedexCode || dexByName.get(k.name.replace(/ex$/i, '')), 10);
      card.dex = dex;
      const same = pt.filter((c) => c.dex === dex && norm(c.artist) === norm(artist) && isEx(c.name) === isEx(k.name));
      if (same.length) {
        name = same[0].name;
        (typeVotes[d.attribute] = typeVotes[d.attribute] || []).push(same[0].type + '|' + same[0].color);
      } else {
        const base = species(pt, dex) || species(others, dex);
        if (base) { name = base + (isEx(k.name) ? ' ex' : ''); review.push(`${n} ${k.name} → ${name} (por número da Pokédex)`); }
      }
    } else {
      const same = pt.filter((c) => !c.dex && norm(c.artist) === norm(artist) && norm(artist));
      const names = [...new Set(same.map((c) => c.name))];
      name = trainerNames.get(k.name) || MANUAL[k.name] || (names.length === 1 ? names[0] : null);
      if (name) { trainerNames.set(k.name, name); review.push(`${n} ${k.name} → ${name} (treinador/energia)`); }
    }
    if (!name) missing.push(`${n} ${k.name} [${artist}] dex=${d.pokedexCode || '-'}`);
    Object.assign(card, {
      name: name || k.name, nameZh: k.name, _kind: kind, _attr: d.attribute,
      rare: RARE[d.rarityText] || d.rarityText,
      base: parseInt(n, 10) <= printed,
      // direto do GitHub: o jsDelivr recusa (403) parte dos arquivos deste repositório, que passa do limite de 50 MB
      img: 'https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/' + k.image,
    });
    out.push(card);
  }

  const typeOf = {};
  for (const [a, v] of Object.entries(typeVotes)) {
    const c = {}; v.forEach((x) => { c[x] = (c[x] || 0) + 1; });
    typeOf[a] = Object.entries(c).sort((x, y) => y[1] - x[1])[0][0];
  }
  for (const c of out) {
    const [type, color] = c._kind === '1' ? (typeOf[c._attr] || 'Incolor|#9E9E9E').split('|') : c._kind === '2' ? ['Treinador', '#8D6E63'] : ['Energia', '#78909C'];
    c.type = type; c.color = color; delete c._kind; delete c._attr;
  }

  const varName = 'CARDS_' + ptId.toUpperCase() + 'CN';
  const line = (c) => '  ' + JSON.stringify({ n: c.n, artist: c.artist, dex: c.dex, name: c.name, nameZh: c.nameZh, type: c.type, color: c.color, rare: c.rare, price: 0, base: c.base, img: c.img });
  const header = `// ${col.name} (${code}) — chinês simplificado, mostrado dentro da coleção ${ptId}. ${out.length} cartas, uma por número.\n` +
    `// Gerado por scripts/idiomas_chines_gerar.js a partir de duanxr/PTCG-CHS-Datasets (lançamento ${col.salesDate}). Sem preço.\n`;
  fs.writeFileSync(path.join(ROOT, 'cards', `cards_${ptId}_cn.js`), `${header}const ${varName} = [\n${out.map(line).join(',\n')}\n];\n`);
  console.log(`${col.name}: ${out.length} cartas, base ${printed}, sem nome PT: ${missing.length}`);
  console.log('tipos:', JSON.stringify(typeOf));
  console.log('--- conferir ---\n' + review.join('\n'));
  console.log('--- sem nome PT ---\n' + missing.join('\n'));
})();
