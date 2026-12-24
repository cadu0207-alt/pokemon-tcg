// 24/12/2026 — Preço de referência das moedas por FAIXA (escolha do Eduardo: "Faixa por tipo de moeda").
// Não existe tabela de preços de moedas (TCGplayer, PriceCharting e Liga não listam). Cada faixa é um valor em
// reais tirado de anúncios (eBay, lojas) ou estimado, e vale para todas as moedas daquele tipo. Mudar só aqui.
// Usado em moedas.js (detalhe da moeda) e dash_extra.js (Dashboard: "Sua coleção vale" e o quadro de moedas).
(function () {
  var T = {
    produto:        { key: 'produto',        label: 'Moeda de produto (ETB, lata, coleção)', price: 15 },
    japao:          { key: 'japao',          label: 'Moeda de produto japonês',              price: 20 },
    capsula:        { key: 'capsula',        label: 'Máquina de cápsula',                    price: 20 },
    antiga:         { key: 'antiga',         label: 'Produto de 2003 a 2010',                price: 35 },
    vintage:        { key: 'vintage',        label: 'Produto até 2002',                      price: 80 },
    pc:             { key: 'pc',             label: 'Pokémon Center',                        price: 40 },
    promo:          { key: 'promo',          label: 'Promocional',                           price: 50 },
    torneio:        { key: 'torneio',        label: 'Torneio ou evento',                     price: 100 },
    mundial:        { key: 'mundial',        label: 'Campeonato Mundial',                    price: 135 },
    torneio_antigo: { key: 'torneio_antigo', label: 'Torneio ou evento até 2010',            price: 200 }
  };
  function tier(c) {
    if (!c) return null;
    var cat = c.category || '', reg = c.region || '', s = String(c.series || ''), y = Number(c.year) || 0;
    if (cat === 'Torneio ou evento') { if (/mundia/i.test(s)) return T.mundial; return y && y < 2011 ? T.torneio_antigo : T.torneio; }
    if (cat === 'Promocional') return T.promo;
    if (cat === 'Pokémon Center') return T.pc;
    if (/c[aá]psula/i.test(s)) return T.capsula;
    if (y && y < 2003) return T.vintage;
    if (y && y < 2011) return T.antiga;
    if (reg === 'Japão') return T.japao;
    return T.produto;
  }
  window.MD_COIN_TIERS = T;
  window.mdCoinTier = tier;
  window.mdCoinRefPrice = function (c) { var t = tier(c); return t ? t.price : 0; };
})();
