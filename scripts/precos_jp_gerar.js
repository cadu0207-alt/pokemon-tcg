// Gera prices_jp.js: preços em dólar (TCGplayer, catálogo japonês, via https://tcgcsv.com) só para a versão japonesa das cartas.
// Uso: node scripts/precos_jp_gerar.js [--relatorio]
// A ligação é pela imagem japonesa que o site mostra (código do set e número no endereço da Limitless).
// O TCGCSV pede no máximo uma coleta por dia: as respostas do dia ficam guardadas na pasta temporária.
const fs = require('fs'), path = require('path'), os = require('os');
const RAIZ = path.join(__dirname, '..');
const HOJE = new Date().toLocaleDateString('en-CA');
const CACHE = path.join(os.tmpdir(), 'tcgcsv-' + HOJE);
const get = async (u) => {
  const arq = path.join(CACHE, u.replace(/^https:\/\/tcgcsv\.com\//, '').replace(/\W+/g, '_') + '.json');
  if (fs.existsSync(arq)) return JSON.parse(fs.readFileSync(arq, 'utf8'));
  await new Promise((r) => setTimeout(r, 150));
  const r = await fetch(u, { headers: { 'User-Agent': 'price-sync/1.0' } });
  if (!r.ok) throw new Error(r.status + ' ' + u);
  const dados = (await r.json()).results;
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(arq, JSON.stringify(dados));
  return dados;
};
const cartas = (f) => {
  const s = fs.readFileSync(path.join(RAIZ, f), 'utf8');
  return new Function(s + ';return ' + s.match(/(?:const|var|let)\s+(\w+)\s*=\s*\[/)[1])();
};
const VARIANTE = { N: ['Normal', 'Holofoil'], F: ['Holofoil', 'Normal'], SP: ['Holofoil', 'Normal'], RH: ['Reverse Holofoil'] };
// 30 Anos tem lista japonesa própria e as promos MEP precisam de ligação carta a carta.
const KEYS = ['meg', 'me02', 'me03', 'me04', 'me05', 'me2pt5', 'me06', 'sv1', 'sv2', 'sv3', 'sv3pt5', 'sv4', 'sv4pt5',
  'sv5', 'sv6', 'sv6pt5', 'sv7', 'sv8', 'sv8pt5', 'sv9', 'sv10', 'pgo', 'zsv10pt5', 'rsv10pt5'];
// código usado pela Limitless -> sigla no TCGplayer
const APELIDO = { SVP: 'SV-P', MP: 'M-P' };
const chave = (v) => String(v).split('/')[0].trim().toUpperCase().replace(/^0+(?=\d)/, '');
const simples = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const nomeBate = (c, produto) => {
  if (!c.dex) return true;
  const p = ' ' + simples(produto) + ' ';
  return simples(c.nameEn || c.name).split(' ').some((w) => w.length > 1 && w !== 'ex' && p.includes(' ' + w));
};

// trava contra arte trocada: o preço só entra quando a raridade do produto japonês equivale à da nossa carta.
// Muitas cartas especiais ainda mostram a imagem da versão comum japonesa; nelas fica sem preço.
const SIMPLES = ['Common', 'Uncommon', 'None', '?'];
const ILUSTRADA = ['Art Rare'];
const ESPECIAL = ['Special Art Rare'];
const MEGA = ['Mega Ultra Rare', 'Mega Attack Rare'];
const EQUIVALE = {
  'Comum': SIMPLES, 'Incomum': SIMPLES, 'Rara': SIMPLES.concat('Rare'), 'Rara Holo': SIMPLES.concat('Rare', 'Holo Rare'),
  'Rara Dupla': ['Double Rare', 'Holo Rare'], 'Rara Holo V': ['Double Rare'], 'Rara Holo VMAX': ['Triple Rare'],
  'Rara Holo VSTAR': ['Triple Rare'], 'Rara Radiante': ['Kagayaku'], 'Rara Ultra': ['Super Rare'], 'Ultra Rara': ['Super Rare'],
  'ACE SPEC': ['ACE Rare'], 'Hiper Rara': ['Ultra Rare', 'Hyper Rare'], 'Rara Rainbow': ['Hyper Rare'], 'Rara Secreta': ['Ultra Rare'],
  'Hiper Rara Mega': MEGA, 'Mega Attack Rare': MEGA, 'Mega Hiper Raro': MEGA, 'Mega Hyper Rare': MEGA,
  'Ilustr. Rara': ILUSTRADA, 'Ilustração Rara': ILUSTRADA, 'Rara Ilustrada': ILUSTRADA,
  'Ilustr. Esp. Rara': ESPECIAL, 'Ilustração Rara Especial': ESPECIAL, 'Rara Ilustrada Especial': ESPECIAL,
  'Rara Brilhante': ['Shiny Rare'], 'Ultra Rara Brilhante': ['Shiny Super Rare'], 'Rara Preto e Branco': ['Black White Rare'],
};

(async () => {
  const relatorio = process.argv.includes('--relatorio');
  const grupos = await get('https://tcgcsv.com/tcgplayer/85/groups');
  const lidos = {};
  const produtosDe = async (codigo) => {
    if (lidos[codigo]) return lidos[codigo];
    const sigla = (APELIDO[codigo] || codigo).toUpperCase();
    const porNumero = {};
    for (const g of grupos.filter((x) => String(x.abbreviation || '').toUpperCase() === sigla)) {
      const produtos = await get(`https://tcgcsv.com/tcgplayer/85/${g.groupId}/products`);
      const precos = await get(`https://tcgcsv.com/tcgplayer/85/${g.groupId}/prices`);
      const porProduto = {};
      precos.forEach((p) => { if (p.marketPrice > 0) (porProduto[p.productId] = porProduto[p.productId] || {})[p.subTypeName] = p.marketPrice; });
      produtos.forEach((p) => {
        const dado = (nome) => ((p.extendedData || []).find((e) => e.name === nome) || {}).value;
        const num = dado('Number');
        if (!num || /\(.*(Pattern|Poke Ball|Master Ball|Mirror).*\)/i.test(p.name)) return;
        const n = chave(num);
        if (!porNumero[n] || (/\(/.test(porNumero[n].nome) && !/\(/.test(p.name))) porNumero[n] = { nome: p.name, precos: porProduto[p.productId], raridade: dado('Rarity') || '?' };
      });
    }
    return (lidos[codigo] = porNumero);
  };

  const sets = {}, pares = {};
  let total = 0, precificadas = 0, barradas = 0;
  for (const key of KEYS) {
    const lista = cartas('cards/cards_' + key + '.js');
    const saida = {};
    let com = 0, raridade = 0;
    const recusadas = [];
    for (const c of lista) {
      const m = String(c.img || '').match(/tpc\/([^/]+)\/[^/]*?_(\d+)_[A-Z]*_?JP/i);
      if (!m) continue;
      const achado = (await produtosDe(m[1].toUpperCase()))[chave(m[2])];
      if (!achado || !achado.precos) continue;
      if (!nomeBate(c, achado.nome)) { recusadas.push(c.n + ' ' + c.name + ' x ' + achado.nome); continue; }
      const par = (c.base === false ? 'secreta ' : 'base    ') + c.rare + ' => ' + achado.raridade;
      (pares[par] = pares[par] || []).push(key + ' ' + c.n);
      if (!(EQUIVALE[c.rare] || []).includes(achado.raridade)) { raridade++; continue; }
      const linha = {};
      Object.entries(VARIANTE).forEach(([ver, nomes]) => { const k = nomes.find((x) => achado.precos[x]); if (k) linha[ver] = achado.precos[k]; });
      if (Object.keys(linha).length) { saida[c.n] = linha; com++; }
    }
    sets[key] = saida;
    total += lista.length; precificadas += com; barradas += raridade;
    console.log(key, 'com preço:', com + '/' + lista.length, raridade ? '| raridade não bate: ' + raridade : '', recusadas.length ? '| nome não bate (' + recusadas.length + ')' : '');
  }
  console.log('TOTAL', precificadas + '/' + total, '| barradas pela raridade:', barradas);
  if (relatorio) {
    Object.entries(pares).sort().forEach(([p, l]) => console.log(String(l.length).padStart(5), p, '|', l.slice(0, 3).join(', ')));
    return;
  }
  fs.writeFileSync(path.join(RAIZ, 'prices_jp.js'),
    '// Gerado por scripts/precos_jp_gerar.js — preços em US$ (TCGplayer, catálogo japonês, via tcgcsv.com) só para cartas em japonês.\n' +
    'const PRICES_JP = ' + JSON.stringify({ updated: HOJE, sets }) + ';\n');
})().catch((e) => { console.error(e.message); process.exit(1); });
