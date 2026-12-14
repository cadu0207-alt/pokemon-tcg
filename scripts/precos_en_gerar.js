// Gera prices_en.js: preços em dólar (TCGplayer, via https://tcgcsv.com) só para a versão em inglês das cartas.
// Uso: node scripts/precos_en_gerar.js [chaves...]   (sem chaves = todas, menos as de FORA)
// O TCGCSV pede no máximo uma coleta por dia e intervalo entre as chamadas: https://tcgcsv.com/docs
const fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..');
const get = async (u) => {
  await new Promise((r) => setTimeout(r, 150));
  const r = await fetch(u, { headers: { 'User-Agent': 'price-sync/1.0' } });
  if (!r.ok) throw new Error(r.status + ' ' + u);
  return (await r.json()).results;
};
const cartas = (f) => {
  const s = fs.readFileSync(path.join(RAIZ, f), 'utf8');
  return new Function(s + ';return ' + s.match(/(?:const|var|let)\s+(\w+)\s*=\s*\[/)[1])();
};
// versão do slot no site -> nome da variante no TCGplayer (em ordem de preferência)
const VARIANTE = { N: ['Normal', 'Holofoil'], F: ['Holofoil', 'Normal'], SP: ['Holofoil', 'Normal'], RH: ['Reverse Holofoil'] };

// 30 Anos e promos MEP repetem/reaproveitam números: precisam de ligação carta a carta antes de entrar.
const FORA = ['cel30', 'mep'];
// coleções que ainda não estão em tcgcsv_sets.json
const EXTRAS = [
  { key: 'zsv10pt5', file: 'cards/cards_zsv10pt5.js', groupId: 24325 },
  { key: 'rsv10pt5', file: 'cards/cards_rsv10pt5.js', groupId: 24326 },
];
// número impresso, sem zeros à esquerda e sem o total ("007/165" -> "7", "TG01/TG30" -> "TG01")
const chave = (v) => String(v).split('/')[0].trim().toUpperCase().replace(/^0+(?=\d)/, '');
const simples = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// trava: em carta de Pokémon, o nome da espécie tem que aparecer no produto do TCGplayer
const nomeBate = (c, produto) => {
  if (!c.dex) return true;
  const p = ' ' + simples(produto) + ' ';
  return simples(c.nameEn || c.name).split(' ').some((w) => w.length > 1 && w !== 'ex' && p.includes(' ' + w));
};

(async () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'tcgcsv_sets.json'), 'utf8')).sets.concat(EXTRAS);
  const pedidas = process.argv.slice(2);
  const alvo = pedidas.length ? cfg.filter((s) => pedidas.includes(s.key)) : cfg.filter((s) => !FORA.includes(s.key));
  const sets = {};
  for (const s of alvo) {
    const produtos = await get(`https://tcgcsv.com/tcgplayer/3/${s.groupId}/products`);
    const precos = await get(`https://tcgcsv.com/tcgplayer/3/${s.groupId}/prices`);
    const porProduto = {};
    precos.forEach((p) => { if (p.marketPrice > 0) (porProduto[p.productId] = porProduto[p.productId] || {})[p.subTypeName] = p.marketPrice; });
    const porNumero = {};
    produtos.forEach((p) => {
      const num = (p.extendedData || []).find((e) => e.name === 'Number');
      if (!num || /\(.*(Pattern|Poke Ball|Master Ball).*\)/i.test(p.name)) return;
      const n = chave(num.value);
      // entre dois produtos com o mesmo número, fica o sem parênteses (a carta comum, não a promocional)
      if (!porNumero[n] || (porNumero[n].par && !/\(/.test(p.name))) porNumero[n] = { id: p.productId, nome: p.name, par: /\(/.test(p.name) };
    });
    const saida = {};
    const recusadas = [];
    let com = 0;
    const lista = cartas(s.file);
    lista.forEach((c) => {
      const achado = porNumero[chave(c.n)];
      const v = achado && porProduto[achado.id];
      if (!v) return;
      if (!nomeBate(c, achado.nome)) { recusadas.push(c.n + ' ' + c.name + ' x ' + achado.nome); return; }
      const linha = {};
      Object.entries(VARIANTE).forEach(([ver, nomes]) => { const k = nomes.find((x) => v[x]); if (k) linha[ver] = v[k]; });
      if (Object.keys(linha).length) { saida[c.n] = linha; com++; }
    });
    sets[s.key] = saida;
    console.log(s.key, 'com preço:', com + '/' + lista.length, recusadas.length ? '| nome não bate (' + recusadas.length + '): ' + recusadas.slice(0, 5).join('; ') : '');
  }
  const hoje = new Date().toLocaleDateString('en-CA');
  fs.writeFileSync(path.join(RAIZ, 'prices_en.js'),
    '// Gerado por scripts/precos_en_gerar.js — preços em US$ (TCGplayer via tcgcsv.com) só para cartas em inglês.\n' +
    'const PRICES_EN = ' + JSON.stringify({ updated: hoje, sets }) + ';\n');
})().catch((e) => { console.error(e.message); process.exit(1); });
