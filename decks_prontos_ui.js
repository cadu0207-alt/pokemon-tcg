/* Decks prontos na página Decks.
 * Dados em decks_prontos.js (scripts/build_decks_prontos.js, fonte Limitless TCG).
 * Barra esquerda: recortes logo abaixo de "+ Novo deck". Clicar mostra a galeria no lugar do editor;
 * clicar num deck abre a lista, e "Montar no editor" carrega a lista como deck novo. */
(function () {
  'use strict';
  var QS; try { QS = new URLSearchParams(location.search); } catch (e) { return; }
  var MKEY = 'mydeck-prontos-aberto';

  var D = null, cur = null, menuOpen = false, MIN = 30, VIEWS = [];
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(v) { return 'R$ ' + v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.'); }

  function build() {
    var F = D.fisicos.decks, O = D.online.decks, top100 = O.slice(0, 100);
    var solid = top100.filter(function (d) { return d.uso >= MIN; });
    var by = function (k, dir) { return function (a, b) { return dir * (a[k] - b[k]); }; };
    VIEWS = [
      { g: 'Torneios físicos', id: 'fis', t: '20 mais usados', f: 1, list: F.slice(0, 20), sub: 'Participação nos grandes torneios presenciais (Regionais, Internacionais, Mundial). A lista é um exemplo real do arquétipo.' },
      { g: 'Torneios online', id: 'uso', t: '50 mais usados', list: O.slice(0, 50), sub: 'Os arquétipos mais jogados nos torneios online.' },
      { id: 'win', t: 'Mais vencem', list: solid.slice().sort(by('winrate', -1)).slice(0, 50), sub: 'Maior taxa de vitória entre os 100 mais usados (mínimo de ' + MIN + ' jogadores).' },
      { id: 'bar', t: 'Mais baratos', list: top100.filter(function (d) { return d.cost > 0; }).sort(by('cost', 1)).slice(0, 50), sub: 'Os 50 mais baratos de montar entre os 100 mais usados (menor preço de cada carta no MyDeck, sem energia básica).' },
      { id: 'cb', t: 'Custo-benefício', list: solid.filter(function (d) { return d.winrate >= 47 && d.cost > 0; }).sort(by('cost', 1)).slice(0, 50), sub: 'Decks competitivos (47%+ de vitória) do mais barato para o mais caro.' },
      { id: 'tit', t: 'Mais títulos', list: O.filter(function (d) { return d.titulos; }).sort(function (a, b) { return b.titulos - a.titulos || b.top8 - a.top8; }).slice(0, 50), sub: 'Os que mais ganharam torneios (1º lugar); top 8 desempata.' },
      { id: 'alta', t: 'Em alta', list: solid.filter(function (d) { return d.tendencia != null; }).sort(by('tendencia', -1)).slice(0, 15), sub: 'Os que mais cresceram em uso na segunda metade do período.' },
      { id: 'r100', t: 'Até R$ 100', list: top100.filter(function (d) { return d.cost > 0 && d.cost <= 100; }).sort(by('winrate', -1)), sub: 'Todos os decks do meta que saem por até R$ 100, por taxa de vitória.' }
    ];
  }
  function view() { return VIEWS.filter(function (v) { return v.id === cur; })[0]; }

  try { menuOpen = localStorage.getItem(MKEY) === '1'; } catch (e) { }
  function side() {
    var el = $('#dk-pr-side'), mine = $('#dk-pr-mine');
    if (mine) mine.innerHTML = '<button type="button" class="fn-chip' + (cur ? ' is-on' : '') + '" data-pr="' + (cur ? '' : 'fis') + '">Decks prontos</button>';
    if (!el) return;
    if (!D) { el.innerHTML = '<h3 class="dk-side-h">Decks prontos</h3><p class="dk-comp">Carregando…</p>'; return; }
    var openM = cur || menuOpen;
    var h = '<button type="button" class="dk-pr-tog" data-prtog aria-expanded="' + openM + '"><span class="dk-side-h">Decks prontos</span><span class="dk-pr-ar">' + (openM ? '▾' : '▸') + '</span></button><div class="dk-pr-menu"' + (openM ? '' : ' hidden') + '>', g = '';
    VIEWS.forEach(function (v) {
      if (v.g && v.g !== g) { g = v.g; h += '<span class="dk-pr-g">' + esc(g) + '</span>'; }
      h += '<button type="button" data-pr="' + v.id + '" class="' + (v.id === cur ? 'is-on' : '') + '">' + esc(v.t) + '<small>' + v.list.length + '</small></button>';
    });
    el.innerHTML = h + '</div>';
  }
  function st(l, v) { return '<div class="dk-pr-st"><span>' + l + '</span><b>' + v + '</b></div>'; }
  function card(d, i, v, max) {
    var s = v.f
      ? st('Uso', d.share.toFixed(1) + '%') + st('Pontos', d.points) + st('Custo', d.cost ? money(d.cost) : '—')
      : st('Uso', d.share.toFixed(1) + '%') + st('Vitória', d.winrate.toFixed(1) + '%') + st('Custo', d.cost ? money(d.cost) : '—') +
        st('Jogadores', d.uso) + st('Top 8 / títulos', d.top8 + ' / ' + d.titulos) +
        st('Tendência', d.tendencia == null ? '—' : '<span class="' + (d.tendencia >= 0 ? 'up' : 'down') + '">' + (d.tendencia >= 0 ? '▲ ' : '▼ ') + Math.abs(d.tendencia) + '%</span>');
    return '<button type="button" class="dk-pr-card" data-prd="' + i + '"><span class="dk-pr-hd"><span class="dk-pr-rank">' + (i + 1) + '</span><span class="dk-pr-ic">' +
      d.icons.map(function (u) { return '<img src="' + esc(u) + '" alt="" loading="lazy">'; }).join('') + '</span><b>' + esc(d.name) + '</b></span>' +
      '<span class="dk-pr-bar"><i style="width:' + Math.min(100, d.share / max * 100) + '%"></i></span><span class="dk-pr-stats">' + s + '</span></button>';
  }
  function render() {
    document.body.classList.toggle('dk-pr-on', !!cur);
    side();
    var box = $('#dk-pr');
    if (!cur) { box.innerHTML = ''; return; }
    var v = view(), max = Math.max.apply(null, v.list.map(function (d) { return d.share; }).concat(1));
    var per = v.f ? 'Meta atual dos torneios presenciais.' : 'Últimos ' + D.online.dias + ' dias · ' + D.online.torneios + ' torneios Standard (16+ jogadores) · ' + D.online.jogadores.toLocaleString('pt-BR') + ' jogadores.';
    box.innerHTML = '<div class="dk-pr-top"><div><h1 class="dk-name dk-name-ro">' + esc((v.g || 'Torneios online') + ' · ' + v.t) + '</h1><p class="dk-comp">' + esc(v.sub) + ' ' + esc(per) + '</p></div>' +
      '<button type="button" class="fn-chip" data-pr="">‹ Voltar ao editor</button></div>' +
      '<div class="dk-pr-grid">' + (v.list.map(function (d, i) { return card(d, i, v, max); }).join('') || '<p class="dk-comp">Nenhum deck neste recorte.</p>') + '</div>' +
      '<p class="dk-comp dk-pr-note">Dados: Limitless TCG (limitlesstcg.com e play.limitlesstcg.com), atualizados em ' + new Date(D.geradoEm).toLocaleDateString('pt-BR') + '. Empate conta como ⅓ de vitória.</p>';
  }
  function img(c) { var n = /^\d+$/.test(c[3]) ? String(parseInt(c[3], 10)).padStart(3, '0') : c[3]; return 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/' + c[2] + '/' + c[2] + '_' + n + '_R_EN_SM.png'; }
  function text(d) {
    var out = [];
    [['P', 'Pokémon'], ['T', 'Trainer'], ['E', 'Energy']].forEach(function (g) {
      var l = d.list.filter(function (c) { return c[4] === g[0]; }); if (!l.length) return;
      out.push(g[1] + ': ' + l.reduce(function (s, c) { return s + c[0]; }, 0));
      l.forEach(function (c) { out.push(c[0] + ' ' + c[1] + ' ' + c[2] + ' ' + c[3]); }); out.push('');
    });
    return out.join('\n');
  }
  function nk(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+ex\b/g, '').replace(/\s+/g, ' ').trim(); }
  // explicação escrita (decks_prontos_guias.js): o nome mais longo que bate com o começo do nome do deck
  function guiaDe(name) {
    var n = nk(name), best = null, len = 0;
    (window.MD_DECK_GUIAS || []).forEach(function (g) { g.k.forEach(function (k) { k = nk(k); if ((n === k || n.indexOf(k + ' ') === 0) && k.length > len) { best = g; len = k.length; } }); });
    return best;
  }
  function guia(d) {
    var g = guiaDe(d.name); if (!g) return '';
    return '<div class="dk-pr-guia"><h4 class="dk-pr-h4">Como o deck funciona' + (g.rev ? '' : ' <span class="dk-pr-test">não revisado</span>') + '</h4><p>' + esc(g.como) + '</p>' +
      '<div class="dk-pr-pf"><p><b class="up">Ponto forte:</b> ' + esc(g.forca) + '</p><p><b class="down">Ponto fraco:</b> ' + esc(g.fraqueza) + '</p></div></div>';
  }
  // ficha gerada da própria lista
  function ficha(d) {
    var n = function (g) { return d.list.filter(function (c) { return c[4] === g; }).reduce(function (s, c) { return s + c[0]; }, 0); };
    var P = d.list.filter(function (c) { return c[4] === 'P'; });
    var top = P.slice().sort(function (a, b) { return b[0] - a[0]; }).filter(function (c, i, a) { return c[0] >= 3 || /^Mega /.test(c[1]) || i < 2; }).map(function (c) { return c[0] + '× ' + c[1]; });
    var ex = P.filter(function (c) { return /\bex$/.test(c[1]); }).length;
    var en = {}; d.list.filter(function (c) { return c[4] === 'E'; }).forEach(function (c) { en[c[1].replace(/^Basic /, '').replace(/ Energy$/, '')] = (en[c[1].replace(/^Basic /, '').replace(/ Energy$/, '')] || 0) + c[0]; });
    var key = d.list.filter(function (c) { return c[4] === 'T' && c[0] >= 4; }).map(function (c) { return c[1]; });
    var perfil = d.list.some(function (c) { return c[1] === 'Rare Candy'; }) ? 'usa evolução de Estágio 2 (Rare Candy)' : (P.length && ex >= P.length * 0.6 ? 'baseado em Pokémon ex' : '');
    var li = function (l, v) { return v ? '<li><b>' + l + ':</b> ' + esc(v) + '</li>' : ''; };
    return '<div class="dk-pr-ficha"><h4 class="dk-pr-h4">Ficha da lista</h4><ul>' +
      li('Estrutura', n('P') + ' Pokémon · ' + n('T') + ' Treinadores · ' + n('E') + ' Energias' + (perfil ? ' · ' + perfil : '')) +
      li('Pokémon principais', top.join(', ')) +
      li('Pokémon ex', ex ? ex + ' tipo(s) de Pokémon ex (cada nocaute neles vale 2 prêmios ou mais)' : 'nenhum: cada nocaute entrega só 1 prêmio') +
      li('Energias', Object.keys(en).map(function (k) { return en[k] + ' ' + k; }).join(', ')) +
      li('Cartas-chave (4 cópias)', key.join(', ')) + '</ul></div>';
  }
  var open = null;
  function show(d) {
    open = d;
    var h = '<div class="dk-comp">' + esc(d.origem || '') + (d.cost ? ' · custo estimado <b>' + money(d.cost) + '</b>' : '') + (d.semPreco ? ' · ' + d.semPreco + ' carta(s) sem preço no MyDeck' : '') + '</div>';
    h += guia(d) + ficha(d);
    [['P', 'Pokémon'], ['T', 'Treinador'], ['E', 'Energia']].forEach(function (g) {
      var l = d.list.filter(function (c) { return c[4] === g[0]; }); if (!l.length) return;
      h += '<h4 class="dk-pr-h4">' + g[1] + ' (' + l.reduce(function (s, c) { return s + c[0]; }, 0) + ')</h4><div class="dk-pr-cards">' + l.map(function (c) {
        return '<div class="dk-pr-c" data-przoom="' + esc(img(c).replace('_SM.png', '_LG.png')) + '" data-prname="' + esc(c[0] + '× ' + c[1] + ' · ' + c[2] + ' ' + c[3]) + '"><img loading="lazy" src="' + esc(img(c)) + '" alt="' + esc(c[1]) + '" data-fallback="' + esc(c[1]) + '"><b>' + c[0] + '</b><small>' + esc(c[1]) + '</small></div>';
      }).join('') + '</div>';
    });
    h += '<div class="dk-row"><button type="button" class="fn-chip is-on" data-prload>Montar no editor</button><button type="button" class="fn-chip" data-prcopy>Copiar lista</button>' +
      (d.listUrl ? '<a class="fn-chip" target="_blank" rel="noopener" href="' + esc(d.listUrl) + '">Ver na Limitless ↗</a>' : '') + '</div>';
    window.MD_DECKS.sheet(d.name, h);
    var sh = document.querySelector('#dk-overlay .fn-sheet'); if (sh) sh.classList.add('dk-pr-sheet');
  }

  document.addEventListener('click', function (e) {
    var z = e.target.closest('[data-przoom]');
    if (z) { var zv = document.createElement('div'); zv.className = 'dk-pr-zoom'; zv.innerHTML = '<img src="' + esc(z.dataset.przoom) + '" alt=""><span>' + esc(z.dataset.prname) + '</span><small>Toque para voltar</small>'; document.body.appendChild(zv); return; }
    var zz = e.target.closest('.dk-pr-zoom'); if (zz) { zz.remove(); return; }
    if (e.target.closest('[data-mytog]')) { var sd = document.getElementById('dk-side'); sd.classList.toggle('dk-my-closed'); try { localStorage.setItem('mydeck-meus-fechado', sd.classList.contains('dk-my-closed') ? '1' : '0'); } catch (x) { } return; }
    if (e.target.closest('[data-prtog]')) { menuOpen = !(cur || menuOpen); if (!menuOpen && cur) { cur = null; render(); } else side(); try { localStorage.setItem(MKEY, menuOpen ? '1' : '0'); } catch (x) { } return; }
    var t = e.target.closest('[data-pr],[data-prd],[data-prload],[data-prcopy],[data-open],[data-act="new"]');
    if (!t) return;
    var ds = t.dataset;
    if (ds.pr != null) { if (!D) return; cur = ds.pr || null; render(); scrollTo(0, 0); }
    else if (ds.prd != null) { var d = view().list[+ds.prd]; if (d && d.list) show(d); }
    else if (ds.prload != null && open) {
      var missed = window.MD_DECKS.load(open.name, text(open));
      if (missed == null) return;
      window.MD_DECKS.closeSheet(); cur = null; render(); scrollTo(0, 0);
      window.MD_DECKS.toast(missed.length ? 'Deck montado; ' + missed.length + ' linha(s) não reconhecida(s).' : 'Deck montado no editor. Salve para guardar.');
    }
    else if (ds.prcopy != null && open) navigator.clipboard.writeText(text(open)).then(function () { window.MD_DECKS.toast('Lista copiada.'); });
    else if (cur) { cur = null; render(); } // abrir/criar deck volta ao editor
  });

  function start() {
    try { if (localStorage.getItem('mydeck-meus-fechado') === '1') document.getElementById('dk-side').classList.add('dk-my-closed'); } catch (x) { }
    var main = $('.fn-main'), box = document.createElement('section');
    box.id = 'dk-pr'; box.className = 'dk-pr'; main.insertBefore(box, main.firstChild);
    side();
    var gs = document.createElement('script'); gs.src = 'decks_prontos_guias.js'; document.head.appendChild(gs);
    var s = document.createElement('script'); s.src = 'decks_prontos.js';
    s.onload = function () { D = window.MD_DECKS_PRONTOS; build(); render(); };
    document.head.appendChild(s);
  }
  document.addEventListener('keydown', function (e) { var z = document.querySelector('.dk-pr-zoom'); if (e.key === 'Escape' && z) { z.remove(); e.stopImmediatePropagation(); } }, true);
  window.MD_PR = { side: side };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
