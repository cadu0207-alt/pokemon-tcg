/* Página Decks — montador de decks (Standard e Expanded).
 * Catálogo de jogo em decks_data.js; coleção, preços e login vêm do mesmo motor do fichário (app.js). */
(function () {
  'use strict';

  // ── regras (conferidas em 14/12/2026; revisar a cada rotação ou lista de banidas) ──
  var STANDARD_MARKS = ['H', 'I', 'J'];
  var EXPANDED_BANNED = {
    bw3: '67', bw5: '110 62', xy1: '124', xy2: '23', xy4: '99 118', xy5: '133 158', xy6: '77 77a 106', xy7: '74 75 75a',
    xy9: '98 98a 98b 109', g1: '71', sm35: '45', smp: 'SM85', sm5: '114', sm6: '83', sm8: '90 91', sm10: '78 165 178',
    sm11: '206 206a 253', sm115: '58 60 68', sm12: '83 194 265', bw9: '101 115', swsh2: '22 165 207', swshp: 'SWSH022',
    swsh45sv: 'SV013', swsh7: '83 185 186', swsh10tg: 'TG02'
  };
  // coleção do MyDeck → coleção do catálogo de jogo (as demais usam o mesmo código)
  var SITE_SET = { meg: 'me1', me02: 'me2', me03: 'me3', me04: 'me4', me05: 'me5', me06: 'me6', cel30: 'me55' };
  var ENERGY_SYMBOL = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy' };
  var DRAFT = 'mydeck-deck-draft', TABLE = 'user_decks', PAGE = 60;

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function normN(n) { return String(n).replace(/^0+(?=.)/, '').toUpperCase(); }
  function money(v) { return 'R$ ' + v.toFixed(2).replace('.', ','); }

  // ── catálogo ──
  var CARDS = [], BY_ID = {}, BY_KEY = {}, SETS = [], stdNames = {};
  function buildCatalog() {
    (window.MD_DECK_SETS || []).forEach(function (s) {
      var set = { id: s[0], code: s[1], name: s[2], date: s[3] };
      SETS.push(set);
      var banned = (EXPANDED_BANNED[set.id] || '').split(' ');
      s[4].forEach(function (r) {
        var c = { id: set.id + '-' + r[0], set: set, n: r[0], en: r[1], kind: r[2], mark: r[3] || '', flags: r[4] || '', type: r[6] || '', img: r[7] || '', banned: banned.indexOf(r[0]) >= 0 };
        c.group = c.kind.charAt(0) === 'P' ? 'P' : c.kind.charAt(0);
        c.key = c.group === 'P' ? c.en + '|' + (r[5] || '') : c.en;
        CARDS.push(c); BY_ID[c.id] = c;
        (BY_KEY[c.key] = BY_KEY[c.key] || []).push(c);
        if (STANDARD_MARKS.indexOf(c.mark) >= 0) stdNames[c.en] = 1;
      });
    });
    CARDS.reverse(); // mais novas primeiro
  }
  // liga cada carta do catálogo à carta do MyDeck (nome em português, imagem, preço)
  function linkSite() {
    if (typeof SET_CARDS_MAP === 'undefined') return;
    Object.keys(SET_CARDS_MAP).forEach(function (sid) {
      if (/(jp|cn)$/.test(sid)) return;
      var list; try { list = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
      var ps = SITE_SET[sid] || sid;
      list.forEach(function (sc) {
        var c = BY_ID[ps + '-' + normN(sc.n)];
        if (!c || c.site) return;
        // só liga se o nome conferir: evita preço/imagem de carta errada quando a numeração difere
        var a = norm(sc.nameEn || sc.name).replace(/[^a-z]/g, ''), b = norm(c.en).replace(/[^a-z]/g, '');
        if (c.group !== 'T' && c.group !== 'E' && a.indexOf(b) < 0 && b.indexOf(a) < 0) return;
        if ((c.group === 'T' || c.group === 'E') && sc.nameEn && a.indexOf(b) < 0) return;
        c.site = sc; c.sid = sid;
      });
    });
    CARDS.forEach(function (c) { c.search = null; });
  }
  function nameOf(c) { return (c.site && c.site.name) || c.en; }
  function searchText(c) { return c.search || (c.search = norm(c.en + ' ' + nameOf(c) + ' ' + c.set.code + ' ' + c.n + ' ' + c.set.name)); }
  function imgOf(c, big) {
    if (c.site) {
      var u = '';
      try { u = (typeof getBinderImg === 'function' && getBinderImg(c.site, c.sid, 'pt')) || c.site.img || ''; } catch (e) { u = c.site.img || ''; }
      if (u) { try { return big || typeof imgThumb !== 'function' ? u : imgThumb(u); } catch (e) { return u; } }
    }
    if (c.img === 's') return 'https://images.scrydex.com/pokemon/' + c.id + (big ? '/large' : '/small');
    if (c.img) return c.img;
    return 'https://images.pokemontcg.io/' + c.set.id + '/' + c.n + (big ? '_hires' : '') + '.png';
  }

  // ── regras ──
  function legal(c, fmt) {
    if (fmt === 'expanded') return !c.banned;
    if (c.kind === 'EB' || STANDARD_MARKS.indexOf(c.mark) >= 0) return true;
    return (c.group === 'T' || c.group === 'E') && !!stdNames[c.en]; // reimpressão válida libera a versão antiga
  }
  function entries() { return deck.cards.map(function (x) { return { c: BY_ID[x[0]], q: x[1] }; }).filter(function (x) { return x.c; }); }
  function total() { return entries().reduce(function (a, x) { return a + x.q; }, 0); }
  function qtyOf(id) { var f = deck.cards.filter(function (x) { return x[0] === id; })[0]; return f ? f[1] : 0; }
  function sum(filter) { return entries().reduce(function (a, x) { return a + (filter(x.c) ? x.q : 0); }, 0); }
  function whyNot(c) {
    if (c.kind === 'EB') return '';
    if (sum(function (o) { return o.en === c.en; }) >= (c.flags.indexOf('p') >= 0 ? 1 : 4))
      return c.flags.indexOf('p') >= 0 ? 'Só 1 cópia de cada carta Prisma (◇).' : 'Limite de 4 cartas com o mesmo nome.';
    if (c.flags.indexOf('a') >= 0 && sum(function (o) { return o.flags.indexOf('a') >= 0; }) >= 1) return 'O deck só pode ter 1 carta ACE SPEC.';
    if (c.flags.indexOf('r') >= 0 && sum(function (o) { return o.flags.indexOf('r') >= 0; }) >= 1) return 'O deck só pode ter 1 Pokémon Radiante.';
    return '';
  }
  function problems() {
    var out = [], t = total(), names = {}, ace = 0, rad = 0, bad = [];
    entries().forEach(function (x) {
      if (x.c.kind !== 'EB') names[x.c.en] = (names[x.c.en] || 0) + x.q;
      if (x.c.flags.indexOf('a') >= 0) ace += x.q;
      if (x.c.flags.indexOf('r') >= 0) rad += x.q;
      if (!legal(x.c, deck.format)) bad.push(nameOf(x.c) + ' (' + x.c.set.code + ' ' + x.c.n + ')');
    });
    if (t !== 60) out.push(t < 60 ? 'Faltam ' + (60 - t) + ' cartas para chegar a 60.' : 'O deck tem ' + (t - 60) + ' carta(s) a mais.');
    if (t && !sum(function (c) { return c.kind === 'PB'; })) out.push('O deck precisa de pelo menos 1 Pokémon Básico.');
    Object.keys(names).forEach(function (n) { if (names[n] > 4) out.push('Mais de 4 cópias de ' + n + '.'); });
    if (ace > 1) out.push('Mais de 1 carta ACE SPEC.');
    if (rad > 1) out.push('Mais de 1 Pokémon Radiante.');
    if (bad.length) out.push('Fora do ' + (deck.format === 'standard' ? 'Standard' : 'Expanded') + ': ' + bad.join(', ') + '.');
    return out;
  }

  // ── coleção e preço ──
  function loggedIn() { try { return !!uid(); } catch (e) { return false; } }
  function ownedByKey() {
    var bySlot = {}, out = {};
    if (typeof collected === 'undefined') return out;
    collected.forEach(function (k) {
      var p = String(k).split(':'); if (p.length !== 3) return;
      var sid = p[0].split('-')[0], id = (SITE_SET[sid] || sid) + '-' + normN(p[1]);
      var q = (typeof collectedQty !== 'undefined' && collectedQty.get(k) && collectedQty.get(k).qty) || 1;
      bySlot[id] = (bySlot[id] || 0) + q;
    });
    Object.keys(bySlot).forEach(function (id) { var c = BY_ID[id]; if (c) out[c.key] = (out[c.key] || 0) + bySlot[id]; });
    return out;
  }
  function cheapest(key) {
    var best = null;
    (BY_KEY[key] || []).forEach(function (c) { var p = c.site && Number(c.site.price); if (p > 0 && (best == null || p < best)) best = p; });
    return best;
  }
  // necessidade por "mesma carta" (impressões diferentes somam)
  function needs() {
    var need = {}; entries().forEach(function (x) { need[x.c.key] = (need[x.c.key] || 0) + x.q; });
    var own = ownedByKey(), r = { price: 0, noPrice: 0, miss: 0, missPrice: 0, byKey: {} };
    Object.keys(need).forEach(function (k) {
      // energia básica não entra no preço: a única impressão com preço no MyDeck costuma ser a dourada (Hiper Rara)
      var c0 = (BY_KEY[k] || [])[0], p = c0 && c0.kind === 'EB' ? 0 : cheapest(k), m = Math.max(0, need[k] - (own[k] || 0));
      r.byKey[k] = m; r.miss += m;
      if (p == null) r.noPrice += need[k]; else { r.price += p * need[k]; r.missPrice += p * m; }
    });
    return r;
  }

  // ── estado ──
  function blank() { return { id: null, name: 'Novo deck', format: 'standard', cards: [] }; }
  // 17/12/2026: ?pv=<perfil público>&d=<deck> abre o deck de outra pessoa só para ver; ?d=<deck> abre um deck seu salvo
  var QS = (function () { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } })();
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // 19/12/2026: ?ds=<token> abre um deck compartilhado por link (só para ver, sempre na versão salva mais recente)
  var DS_TOK = /^[0-9a-f]{32}$/.test(QS.get('ds') || '') ? QS.get('ds') : null;
  var VIEW = DS_TOK ? { share: DS_TOK, dono: '' } : /^[A-Za-z0-9_-]{20,40}$/.test(QS.get('pv') || '') && UUID_RE.test(QS.get('d') || '') ? { tok: QS.get('pv'), id: QS.get('d'), dono: '' } : null;
  var OPEN_ID = !VIEW && UUID_RE.test(QS.get('d') || '') ? QS.get('d') : null;
  var deck = blank(), saved = [], dirty = false, limit = PAGE, filters = { q: '', kind: '', type: '', set: '', legal: true }, saving = false;
  function cleanDeck(d) {
    var cards = Array.isArray(d && d.cards) ? d.cards : [];
    return {
      id: (d && d.id) || null, name: String((d && d.name) || 'Novo deck').slice(0, 60), format: d && d.format === 'expanded' ? 'expanded' : 'standard',
      cards: cards.filter(function (x) { return Array.isArray(x) && BY_ID[x[0]] && x[1] > 0; }).map(function (x) { return [x[0], Math.min(60, Math.floor(x[1]))]; })
    };
  }
  function keepDraft() { if (VIEW) return; try { localStorage.setItem(DRAFT, JSON.stringify({ deck: deck, dirty: dirty })); } catch (e) { } }
  function loadDraft() { try { var d = JSON.parse(localStorage.getItem(DRAFT)); if (d && d.deck) { deck = cleanDeck(d.deck); dirty = !!d.dirty; } } catch (e) { } }
  function changed() { if (VIEW) { renderDeck(); return; } dirty = true; keepDraft(); renderDeck(); renderResults(); }
  function add(id, delta) {
    if (VIEW) return;
    var c = BY_ID[id]; if (!c) return;
    if (delta > 0) { var w = whyNot(c); if (w) { toast(w); return; } }
    var i = deck.cards.findIndex(function (x) { return x[0] === id; });
    if (i < 0) { if (delta > 0) deck.cards.push([id, delta]); }
    else { deck.cards[i][1] += delta; if (deck.cards[i][1] <= 0) deck.cards.splice(i, 1); }
    changed();
  }

  // ── telas ──
  var toastT;
  function toast(m) { var t = $('#dk-toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }
  function imgTag(c) { return '<img loading="lazy" decoding="async" alt="' + esc(nameOf(c)) + '" data-fallback="' + esc(nameOf(c)) + '" src="' + esc(imgOf(c)) + '">'; }
  function cardTile(c, inDeck, miss) {
    var q = qtyOf(c.id), price = c.site && Number(c.site.price) > 0 ? money(Number(c.site.price)) : '';
    return '<div class="dk-card' + (legal(c, deck.format) ? '' : ' is-illegal') + '">' +
      '<button type="button" class="dk-img" data-' + (inDeck ? 'zoom' : 'add') + '="' + esc(c.id) + '" aria-label="' + esc((inDeck ? 'Ampliar ' : 'Adicionar ') + nameOf(c) + ' ' + c.set.code + ' ' + c.n) + '">' + imgTag(c) + '</button>' +
      (q ? '<span class="dk-qty">' + q + '</span>' : '') + (miss ? '<span class="dk-miss">faltam ' + miss + '</span>' : '') +
      '<div class="dk-info"><span>' + esc(c.set.code + ' ' + c.n) + '</span><span>' + price + '</span></div>' +
      (VIEW ? '' : inDeck ? '<div class="dk-step"><button type="button" data-dec="' + esc(c.id) + '" aria-label="Tirar uma">−</button><button type="button" data-add="' + esc(c.id) + '" aria-label="Colocar mais uma">+</button></div>'
        : '<div class="dk-step"><button type="button" data-zoom="' + esc(c.id) + '">Ver</button>' + (q ? '<button type="button" data-dec="' + esc(c.id) + '" aria-label="Tirar uma">−</button>' : '') + '</div>') +
      '</div>';
  }
  function matches() {
    var words = norm(filters.q).split(/\s+/).filter(Boolean);
    return CARDS.filter(function (c) {
      if (filters.kind && (filters.kind.length === 1 ? c.group !== filters.kind : c.kind !== filters.kind)) return false;
      if (filters.type && c.type !== filters.type && !(c.kind === 'EB' && c.en.indexOf(filters.type) >= 0)) return false;
      if (filters.set && c.set.id !== filters.set) return false;
      if (filters.legal && !legal(c, deck.format)) return false;
      if (words.length) {
        var t = searchText(c);
        for (var i = 0; i < words.length; i++) if (/^\d+$/.test(words[i]) ? normN(c.n) !== normN(words[i]) : t.indexOf(words[i]) < 0) return false;
      }
      return true;
    });
  }
  function renderResults() {
    var list = matches();
    $('#dk-count').textContent = list.length.toLocaleString('pt-BR') + ' carta(s). Toque na imagem para adicionar.';
    $('#dk-results').innerHTML = list.slice(0, limit).map(function (c) { return cardTile(c, false); }).join('') || '<div class="dk-empty">Nenhuma carta encontrada.</div>';
    $('#dk-more').hidden = list.length <= limit;
  }
  function renderDeck() {
    var t = total(), n = needs(), probs = problems(), logged = loggedIn();
    var nameInput = $('#dk-name'), typing = nameInput && document.activeElement === nameInput;
    if (!typing && VIEW) {
      $('#dk-hero').innerHTML = '<div class="dk-view-tag">Deck de ' + esc(VIEW.dono || 'outro treinador') + ' · só para ver</div><h1 class="dk-name dk-name-ro">' + esc(deck.name) + '</h1>' +
        '<div class="dk-stats"><span class="dk-total' + (t === 60 ? ' is-ok' : t > 60 ? ' is-over' : '') + '">' + t + '/60</span><span class="fn-chip is-on">' + (deck.format === 'standard' ? 'Standard' : 'Expanded') + '</span>' +
        '<span class="dk-comp">Pokémon ' + sum(function (c) { return c.group === 'P'; }) + ' · Treinador ' + sum(function (c) { return c.group === 'T'; }) + ' · Energia ' + sum(function (c) { return c.group === 'E'; }) + '</span></div>' +
        (t ? '<div class="dk-money">Preço estimado: <b>' + money(n.price) + '</b>' + (n.noPrice ? ' (sem preço: ' + n.noPrice + ' carta(s))' : '') +
          (logged ? ' · ' + (n.miss ? 'Faltam <b>' + n.miss + '</b> carta(s) na <b>sua</b> coleção para montar este deck (' + money(n.missPrice) + ')' : 'Você tem todas as cartas deste deck') : '') + '</div>' : '') +
        '<div class="dk-row"><button type="button" class="fn-chip" data-act="copyview">Copiar para os meus decks</button></div>';
    } else if (!typing) {
      $('#dk-hero').innerHTML = '<input class="dk-name" id="dk-name" maxlength="60" aria-label="Nome do deck" value="' + esc(deck.name) + '">' +
        '<div class="dk-stats"><span class="dk-total' + (t === 60 ? ' is-ok' : t > 60 ? ' is-over' : '') + '">' + t + '/60</span>' +
        '<div class="fn-seg" role="group" aria-label="Formato"><button type="button" data-fmt="standard" class="' + (deck.format === 'standard' ? 'is-on' : '') + '">Standard</button><button type="button" data-fmt="expanded" class="' + (deck.format === 'expanded' ? 'is-on' : '') + '">Expanded</button></div>' +
        '<span class="dk-comp">Pokémon ' + sum(function (c) { return c.group === 'P'; }) + ' · Treinador ' + sum(function (c) { return c.group === 'T'; }) + ' · Energia ' + sum(function (c) { return c.group === 'E'; }) + '</span></div>' +
        (t ? '<div class="dk-money">Preço estimado: <b>' + money(n.price) + '</b>' + (n.noPrice ? ' (sem preço: ' + n.noPrice + ' carta(s))' : '') + ' · ' +
          (logged ? (n.miss ? 'Faltam <b>' + n.miss + '</b> carta(s) na sua coleção (' + money(n.missPrice) + ')' : 'Você tem todas as cartas') : '<a href="./">Entre</a> para ver o que falta na sua coleção') + '</div>' : '') +
        '<ul class="dk-msgs">' + (probs.length ? probs.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') : '<li class="is-ok">✓ Deck válido no ' + (deck.format === 'standard' ? 'Standard' : 'Expanded') + '.</li>') + '</ul>';
    }
    // 29/12/2026: deck salvo, válido e com todas as cartas na coleção dá 2 doces no Pokémon Escondidos (uma vez por deck)
    if (logged && !VIEW && deck.id && !dirty && t === 60 && !n.miss && !probs.length && window.mdCandyProgress) window.mdCandyProgress('deck', 'deck:' + deck.id, 60, 60);
    var missLeft = Object.assign({}, logged ? n.byKey : {});
    $('#dk-deck').innerHTML = [['P', 'Pokémon'], ['T', 'Treinador'], ['E', 'Energia']].map(function (g) {
      var list = entries().filter(function (x) { return x.c.group === g[0]; });
      if (!list.length) return '';
      list.sort(function (a, b) { return a.c.kind.localeCompare(b.c.kind) || a.c.en.localeCompare(b.c.en); });
      return '<div class="dk-group"><h3>' + g[1] + ' (' + list.reduce(function (s, x) { return s + x.q; }, 0) + ')</h3><div class="dk-grid">' +
        list.map(function (x) { var m = Math.min(x.q, missLeft[x.c.key] || 0); if (m) missLeft[x.c.key] -= m; return cardTile(x.c, true, m); }).join('') + '</div></div>';
    }).join('') || (VIEW ? '<div class="dk-empty">Este deck está vazio.</div>' : '<div class="dk-empty">Seu deck está vazio. Adicione cartas pela busca ou importe uma lista.</div>');
    $('#dk-tabn').textContent = '(' + t + ')';
  }
  function renderSaved() {
    var list = saved.map(function (d) {
      var n = (d.cards || []).reduce(function (a, x) { return a + (x[1] || 0); }, 0);
      return '<div class="dk-item' + (d.id === deck.id ? ' is-cur' : '') + '"><button type="button" data-open="' + esc(d.id) + '">' + esc(d.name) + '<small>' + n + ' cartas · ' + (d.format === 'expanded' ? 'Expanded' : 'Standard') + '</small></button>' +
        '<button type="button" data-del="' + esc(d.id) + '" aria-label="Excluir ' + esc(d.name) + '">×</button></div>';
    }).join('');
    $('#dk-side').innerHTML = '<button type="button" class="fn-chip dk-new" data-act="new">+ Novo deck</button><div id="dk-pr-side"></div><button type="button" class="dk-pr-tog dk-mine-h" data-mytog><span class="dk-side-h">Meus decks</span><span class="dk-pr-ar"></span></button><div class="dk-list">' +
      (list || '<p class="dk-comp">' + (loggedIn() ? 'Nenhum deck salvo ainda.' : '<a href="./">Entre no MyDeck</a> para salvar seus decks.') + '</p>') + '</div>';
    $('#dk-mine').innerHTML = '<button type="button" class="fn-chip" data-act="new">+ Novo deck</button>' + saved.map(function (d) {
      return '<button type="button" class="fn-chip' + (d.id === deck.id ? ' is-on' : '') + '" data-open="' + esc(d.id) + '">' + esc(d.name) + '</button>';
    }).join('') + (deck.id ? '<button type="button" class="fn-chip" data-del="' + esc(deck.id) + '">Excluir este</button>' : '') + '<span id="dk-pr-mine"></span>';
    if (window.MD_PR) window.MD_PR.side();
  }
  function renderAll() { renderSaved(); renderDeck(); renderResults(); }

  // ── janelas ──
  function sheet(title, html) {
    var ov = $('#dk-overlay');
    ov.innerHTML = '<div class="fn-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="fn-sheet-h"><h3>' + esc(title) + '</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + html + '</div></div>';
    ov.hidden = false;
  }
  function closeSheet() { $('#dk-overlay').hidden = true; }
  var zoomScope = '';
  function zoom(id) {
    var c = BY_ID[id]; if (!c) return;
    sheet(nameOf(c), '<img class="dk-big" alt="' + esc(nameOf(c)) + '" data-fallback="' + esc(nameOf(c)) + '" src="' + esc(imgOf(c, true)) + '"><div class="dk-comp">' + esc(c.en) + ' · ' + esc(c.set.name) + ' ' + esc(c.n) + (c.mark ? ' · marca ' + esc(c.mark) : '') + '</div>');
    // 24/12/2026: setas para passar para a carta anterior/próxima do deck
    var sh = $('#dk-overlay .fn-sheet'); if (!sh) return;
    sh.classList.add('dk-zsheet'); sh.dataset.zid = id;
    var seen = {}, l = [];
    var scope = document.getElementById(zoomScope) || document;
    Array.prototype.forEach.call(scope.querySelectorAll('[data-zoom]'), function (el) { if (el.closest('#dk-overlay')) return; var k = el.getAttribute('data-zoom'); if (k && !seen[k]) { seen[k] = 1; l.push(k); } });
    var i = l.indexOf(String(id)); if (i < 0 || l.length < 2) return;
    var arrow = function (d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (d < 0 ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6') + '"/></svg>'; };
    sh.insertAdjacentHTML('beforeend', '<div class="fn-detnav"><button type="button" class="fn-detnav-b is-prev" data-zoom="' + esc(l[i - 1] || '') + '"' + (i > 0 ? '' : ' disabled') + ' aria-label="Carta anterior">' + arrow(-1) + '</button>' +
      '<span class="fn-detnav-c">' + (i + 1) + ' de ' + l.length + '</span>' +
      '<button type="button" class="fn-detnav-b is-next" data-zoom="' + esc(l[i + 1] || '') + '"' + (i < l.length - 1 ? '' : ' disabled') + ' aria-label="Próxima carta">' + arrow(1) + '</button></div>');
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
    var ov = $('#dk-overlay'); if (!ov || ov.hidden || !$('.dk-zsheet', ov)) return;
    var b = $('#dk-overlay .fn-detnav-b.' + (e.key === 'ArrowLeft' ? 'is-prev' : 'is-next')); if (b && !b.disabled) { e.preventDefault(); b.click(); }
  });

  // ── lista no formato do Pokémon TCG Live ──
  function exportText() {
    var out = [];
    [['P', 'Pokémon'], ['T', 'Trainer'], ['E', 'Energy']].forEach(function (g) {
      var list = entries().filter(function (x) { return x.c.group === g[0]; });
      if (!list.length) return;
      out.push(g[1] + ': ' + list.reduce(function (s, x) { return s + x.q; }, 0));
      list.forEach(function (x) {
        var name = x.c.en, m = x.c.kind === 'EB' && /^Basic (\w+) Energy$/.exec(name);
        if (m) Object.keys(ENERGY_SYMBOL).forEach(function (k) { if (ENERGY_SYMBOL[k] === m[1]) name = 'Basic {' + k + '} Energy'; });
        out.push(x.q + ' ' + name + ' ' + x.c.set.code + ' ' + x.c.n);
      });
      out.push('');
    });
    out.push('Total Cards: ' + total());
    return out.join('\n');
  }
  function findByName(name) {
    var n = norm(name.replace(/\{(\w)\}/g, function (m, k) { return ENERGY_SYMBOL[k] || m; })).trim();
    if (/^(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/.test(n)) n = 'basic ' + n;
    var list = CARDS.filter(function (c) { return norm(c.en) === n || norm(nameOf(c)) === n; });
    // prefere a impressão válida no formato (CARDS já está da mais nova para a mais antiga)
    return list.filter(function (c) { return legal(c, deck.format); })[0] || list[0] || null;
  }
  function parseList(text) {
    var codes = {}, out = {}, order = [], missed = [];
    CARDS.forEach(function (c) { codes[c.set.code + ' ' + normN(c.n)] = c; });
    String(text).split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || /^(pok[eé]mon|trainer|treinador|energy|energia|total cards|#)/i.test(line) && !/^\d/.test(line)) return;
      var m = /^(\d+)\s*x?\s+(.+)$/i.exec(line);
      if (!m) { missed.push(line); return; }
      var q = Math.min(60, +m[1]), rest = m[2].replace(/\s+(PH|RH|\*)$/i, ''), c = null;
      var s = /^(.*?)\s+([A-Z0-9]{2,6}|PR-[A-Z]{2,4})\s+([A-Za-z]{0,4}\d+[a-z]?)$/.exec(rest);
      if (s) { c = codes[s[2].toUpperCase() + ' ' + normN(s[3])]; rest = s[1]; }
      // se o código não bater com o nome, vale o nome
      var named = findByName(rest);
      if (c && named && norm(c.en) !== norm(named.en)) c = named;
      c = c || named;
      if (!c || !q) { missed.push(line); return; }
      if (!out[c.id]) order.push(c.id);
      out[c.id] = Math.min(60, (out[c.id] || 0) + q);
    });
    return { cards: order.map(function (id) { return [id, out[id]]; }), missed: missed };
  }

  // ── mão inicial ──
  var pile = [], hand = [], prizes = [], showPrizes = false;
  function newHand() {
    pile = [];
    entries().forEach(function (x) { for (var i = 0; i < x.q; i++) pile.push(x.c); });
    for (var i = pile.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = pile[i]; pile[i] = pile[j]; pile[j] = t; }
    hand = pile.splice(0, 7); prizes = pile.splice(0, 6); showPrizes = false;
  }
  function mulliganOdds() {
    var n = total(), b = sum(function (c) { return c.kind === 'PB'; }), p = 1;
    for (var i = 0; i < 7; i++) p *= Math.max(0, n - b - i) / (n - i);
    return Math.round(p * 1000) / 10;
  }
  function drawHand() {
    var mull = !hand.some(function (c) { return c.kind === 'PB'; });
    function tiles(list) { return '<div class="dk-hand">' + list.map(function (c) { return '<div class="dk-card"><button type="button" class="dk-img" aria-label="' + esc(nameOf(c)) + '">' + imgTag(c) + '</button></div>'; }).join('') + '</div>'; }
    sheet('Mão inicial', (mull ? '<ul class="dk-msgs"><li>Sem Pokémon Básico: seria um mulligan.</li></ul>' : '') + tiles(hand) +
      '<div class="dk-comp">Chance de mulligan com este deck: ' + String(mulliganOdds()).replace('.', ',') + '% · ' + pile.length + ' cartas no baralho</div>' +
      '<div class="dk-row"><button type="button" class="fn-chip is-on" data-act="hand">Nova mão</button><button type="button" class="fn-chip" data-act="draw">Comprar 1</button>' +
      '<button type="button" class="fn-chip" data-act="prizes">' + (showPrizes ? 'Esconder prêmios' : 'Ver prêmios') + '</button></div>' +
      (showPrizes ? '<b>Prêmios</b>' + tiles(prizes) : ''));
  }

  // ── proxies ──
  function printProxies(onlyMissing, noEnergy) {
    var miss = Object.assign({}, needs().byKey), imgs = [];
    entries().forEach(function (x) {
      if (noEnergy && x.c.kind === 'EB') return;
      var q = x.q;
      if (onlyMissing) { q = Math.min(q, miss[x.c.key] || 0); miss[x.c.key] -= q; }
      for (var i = 0; i < q; i++) imgs.push(x.c);
    });
    if (!imgs.length) { toast('Nada para imprimir com essas opções.'); return; }
    var box = $('#dk-print');
    box.innerHTML = imgs.map(function (c) { return '<div><img alt="" data-fallback="' + esc(c.en + ' · ' + c.set.code + ' ' + c.n) + '" src="' + esc(imgOf(c, true)) + '"></div>'; }).join('');
    closeSheet(); toast('Preparando ' + imgs.length + ' carta(s) para impressão…');
    var all = $$('img', box).map(function (i) { return i.complete ? Promise.resolve() : new Promise(function (ok) { i.onload = i.onerror = ok; }); });
    Promise.race([Promise.all(all), new Promise(function (ok) { setTimeout(ok, 20000); })]).then(function () { window.print(); });
  }

  // ── salvar (tabela user_decks — ver sql/user_decks_14dez2026.sql) ──
  function dbError(e) {
    console.error('[decks]', e);
    if (/Limite de \d+ decks/.test((e && e.message) || '')) return e.message;
    return /user_decks|schema cache|does not exist/i.test((e && e.message) || '') ? 'O banco ainda não tem a tabela de decks (rode o SQL user_decks).' : 'Não foi possível salvar. Tente de novo.';
  }
  async function loadSaved() {
    if (!loggedIn()) { saved = []; renderSaved(); return; }
    var r = await sbClient.from(TABLE).select('id,name,format,cards,updated_at').eq('user_id', uid()).order('updated_at', { ascending: false });
    if (r.error) { console.error('[decks]', r.error); return; }
    saved = r.data || []; renderSaved();
  }
  async function save() {
    if (saving) return;
    if (!loggedIn()) { toast('Entre no MyDeck para salvar. O deck fica guardado neste aparelho enquanto isso.'); return; }
    saving = true;
    try {
      var row = { user_id: uid(), name: deck.name.trim() || 'Novo deck', format: deck.format, cards: deck.cards, updated_at: new Date().toISOString() };
      var r = deck.id ? await sbClient.from(TABLE).update(row).eq('id', deck.id).eq('user_id', uid()).select('id')
        : await sbClient.from(TABLE).insert(row).select('id');
      if (r.error || !r.data || !r.data[0]) { toast(dbError(r.error)); return; }
      deck.id = r.data[0].id; dirty = false; keepDraft(); toast('Deck salvo.'); await loadSaved();
    } catch (e) { toast(dbError(e)); }
    finally { saving = false; }
  }
  async function remove(id) {
    var d = saved.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!d || !confirm('Excluir o deck "' + d.name + '"?')) return;
    var r = await sbClient.from(TABLE).delete().eq('id', d.id).eq('user_id', uid());
    if (r.error) { toast('Não foi possível excluir.'); return; }
    if (deck.id === d.id) { deck = blank(); dirty = false; keepDraft(); }
    await loadSaved(); renderAll();
  }
  function replaceDeck(next, isDirty) {
    if (dirty && total() && !confirm('O deck atual tem mudanças não salvas. Descartar?')) return false;
    deck = next; dirty = !!isDirty; keepDraft(); renderAll(); return true;
  }

  // decks prontos (decks_prontos_ui.js) carregam uma lista no editor como deck novo, ainda não salvo
  window.MD_DECKS = {
    load: function (name, text) {
      var r = parseList(text); if (!r.cards.length) return null;
      if (!replaceDeck({ id: null, name: String(name).slice(0, 60), format: 'standard', cards: r.cards }, true)) return null;
      return r.missed;
    },
    toast: function (m) { toast(m); }, sheet: sheet, closeSheet: closeSheet
  };
  // ── eventos ──
  function act(a, el) {
    if (a === 'copyview' && VIEW) {
      var copy = { id: null, name: (deck.name + ' (cópia)').slice(0, 60), format: deck.format, cards: deck.cards.map(function (x) { return [x[0], x[1]]; }) };
      try { localStorage.setItem(DRAFT, JSON.stringify({ deck: copy, dirty: true })); } catch (e) { }
      location.href = 'decks.html'; return;
    }
    if (VIEW && /^(save|new|clear|import|doimport)$/.test(a)) return;
    if (a === 'save') save();
    else if (a === 'new') {
      if (replaceDeck(blank()) && el && el.id === 'dk-fab-new') {
        var tb = $('#dk-tabs button[data-tab="deck"]'); if (tb && tb.offsetParent) tb.click();
        var nm = $('#dk-name'); if (nm) { nm.scrollIntoView({ block: 'center' }); nm.focus(); nm.select(); }
      }
    }
    else if (a === 'clear') { if (deck.cards.length && confirm('Tirar todas as cartas deste deck?')) { deck.cards = []; changed(); } }
    else if (a === 'import') sheet('Importar lista', '<div class="dk-comp">Cole a lista no formato do Pokémon TCG Live ou da Limitless (ex.: <b>4 Arven SVI 166</b>). Ela substitui as cartas do deck atual.</div><textarea id="dk-text" aria-label="Lista de cartas"></textarea><div class="dk-row"><button type="button" class="fn-chip is-on" data-act="doimport">Importar</button></div>');
    else if (a === 'doimport') {
      var r = parseList($('#dk-text').value);
      if (!r.cards.length) { toast('Não reconheci nenhuma carta nessa lista.'); return; }
      deck.cards = r.cards; changed();
      if (r.missed.length) sheet('Linhas não reconhecidas', '<div class="dk-comp">O restante foi importado. Confira:</div><textarea readonly>' + esc(r.missed.join('\n')) + '</textarea>');
      else { closeSheet(); toast('Lista importada.'); }
    }
    else if (a === 'sharelink') shareLink(false);
    else if (a === 'unsharelink') shareLink(true);
    else if (a === 'copylink') {
      var li = $('#dk-link'); li.select();
      (navigator.clipboard ? navigator.clipboard.writeText(li.value) : Promise.reject()).then(function () { toast('Link copiado.'); }, function () { document.execCommand('copy'); toast('Link copiado.'); });
    }
    else if (a === 'export') {
      if (!total()) { toast('O deck está vazio.'); return; }
      sheet('Exportar lista', '<textarea id="dk-text" readonly aria-label="Lista do deck">' + esc(exportText()) + '</textarea><div class="dk-row"><button type="button" class="fn-chip is-on" data-act="copy">Copiar</button></div>');
    }
    else if (a === 'copy') {
      var t = $('#dk-text'); t.select();
      (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(function () { toast('Lista copiada.'); }, function () { document.execCommand('copy'); toast('Lista copiada.'); });
    }
    else if (a === 'hand') { if (total() < 13) { toast('Coloque pelo menos 13 cartas (7 da mão e 6 prêmios).'); return; } newHand(); drawHand(); }
    else if (a === 'draw') { if (!pile.length) { toast('O baralho acabou.'); return; } hand.push(pile.shift()); drawHand(); }
    else if (a === 'prizes') { showPrizes = !showPrizes; drawHand(); }
    else if (a === 'print') {
      if (!total()) { toast('O deck está vazio.'); return; }
      sheet('Imprimir proxies', '<div class="dk-comp">9 cartas por folha A4, em tamanho real (63 × 88 mm). Na janela de impressão, use escala 100%. Proxies são para treino: não valem em torneios oficiais.</div>' +
        '<label class="dk-check"><input type="checkbox" id="dk-pmiss"' + (loggedIn() ? '' : ' disabled') + '> Só as cartas que faltam na minha coleção</label>' +
        '<label class="dk-check"><input type="checkbox" id="dk-pen" checked> Sem energias básicas</label><div class="dk-row"><button type="button" class="fn-chip is-on" data-act="doprint">Imprimir</button></div>');
    }
    else if (a === 'doprint') printProxies($('#dk-pmiss').checked, $('#dk-pen').checked);
  }
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act],[data-add],[data-dec],[data-zoom],[data-open],[data-del],[data-close],[data-fmt],[data-tab]');
      if (!t) { if (e.target.id === 'dk-overlay') closeSheet(); return; }
      var d = t.dataset;
      if (d.close != null) closeSheet();
      else if (d.act) act(d.act, t);
      else if (d.add) add(d.add, 1);
      else if (d.dec) add(d.dec, -1);
      else if (d.zoom) { if (!t.closest('#dk-overlay')) { var sc = t.closest('#dk-deck, #dk-results'); zoomScope = sc ? sc.id : ''; } zoom(d.zoom); }
      else if (d.open) { var s = saved.filter(function (x) { return String(x.id) === d.open; })[0]; if (s) replaceDeck(cleanDeck(s)); }
      else if (d.del) remove(d.del);
      else if (d.fmt) { deck.format = d.fmt; limit = PAGE; changed(); }
      else if (d.tab) { $('#dk-cols').dataset.tab = d.tab; $$('#dk-tabs button').forEach(function (b) { b.classList.toggle('is-on', b === t); }); }
    });
    document.addEventListener('input', function (e) {
      if (e.target.id === 'dk-name') { deck.name = e.target.value; dirty = true; keepDraft(); }
    });
    var qT;
    $('#dk-q').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { filters.q = e.target.value; limit = PAGE; renderResults(); }, 200); });
    ['kind', 'type', 'set'].forEach(function (k) { $('#dk-' + k).addEventListener('change', function (e) { filters[k] = e.target.value; limit = PAGE; renderResults(); }); });
    $('#dk-legal').addEventListener('change', function (e) { filters.legal = e.target.checked; limit = PAGE; renderResults(); });
    $('#dk-more').addEventListener('click', function () { limit += PAGE; renderResults(); });
    $('#dk-theme').addEventListener('click', function () {
      var n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('mydeck-theme', n); } catch (e) { }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });
    // imagem que não carrega vira o nome da carta
    document.addEventListener('error', function (e) {
      var i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.fallback) return;
      var s = document.createElement('span'); s.className = 'dk-ph'; s.textContent = i.dataset.fallback; i.replaceWith(s);
    }, true);
    window.addEventListener('afterprint', function () { $('#dk-print').innerHTML = ''; });
  }

  // 19/12/2026: link para compartilhar o deck (quem abre só vê; o link mostra sempre a versão salva)
  async function shareLink(stop) {
    if (!loggedIn()) { toast('Entre no MyDeck para compartilhar seus decks.'); return; }
    if (!deck.id) { toast('Salve o deck antes de compartilhar.'); return; }
    if (stop) {
      if (!confirm('Desativar o link deste deck? Quem tiver o link não vai mais conseguir abrir.')) return;
      var d = await sbClient.from('deck_shares').delete().eq('deck_id', deck.id).select('token');
      if (d.error) { toast('Não foi possível desativar. Tente de novo.'); return; }
      closeSheet(); toast('Link desativado.'); return;
    }
    var r = await sbClient.from('deck_shares').select('token').eq('deck_id', deck.id).limit(1);
    var tok = r.data && r.data[0] && r.data[0].token;
    if (!tok) {
      var ins = await sbClient.from('deck_shares').insert({ deck_id: deck.id }).select('token').single();
      if (ins.error || !ins.data) { console.error('[decks] share', ins.error); toast('Não foi possível criar o link. Tente de novo.'); return; }
      tok = ins.data.token;
    }
    var url = location.origin + location.pathname + '?ds=' + encodeURIComponent(tok);
    sheet('Compartilhar deck', '<div class="dk-comp">Quem abrir o link vê a lista, as imagens e o preço estimado, sem poder mudar nada. O link mostra sempre a versão salva mais recente do deck.' + (dirty ? ' <b>Você tem mudanças não salvas:</b> salve para elas aparecerem no link.' : '') + '</div>' +
      '<input id="dk-link" class="dk-link" readonly aria-label="Link do deck" value="' + esc(url) + '">' +
      '<div class="dk-row"><button type="button" class="fn-chip is-on" data-act="copylink">Copiar link</button><button type="button" class="fn-chip" data-act="unsharelink">Desativar link</button></div>');
  }
  async function loadView() {
    for (var i = 0; i < 60 && (typeof sbClient === 'undefined' || !sbClient); i++) await new Promise(function (r) { setTimeout(r, 150); });
    var r = VIEW.share ? await sbClient.rpc('deck_share_get', { p_token: VIEW.share }) : await sbClient.rpc('profile_public_deck', { p_token: VIEW.tok, p_deck: VIEW.id });
    if (r.error || !r.data) { $('#dk-hero').innerHTML = '<h1 class="dk-name dk-name-ro">Deck não encontrado</h1><p class="dk-comp">' + (VIEW.share ? 'O link pode ter sido desativado ou o deck foi apagado.' : 'O perfil pode ter deixado de ser público ou o deck foi apagado.') + '</p>'; $('#dk-deck').innerHTML = ''; return; }
    VIEW.dono = r.data.dono || '';
    deck = cleanDeck({ id: null, name: r.data.nome, format: r.data.formato, cards: r.data.cartas });
    document.title = deck.name + ' — Decks — MyDeck';
    renderDeck();
  }
  function openWanted() {
    if (!OPEN_ID) return;
    var s = saved.filter(function (x) { return String(x.id) === OPEN_ID; })[0];
    OPEN_ID = null;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { }
    if (s && String(deck.id) !== String(s.id)) replaceDeck(cleanDeck(s));
  }

  // 18/12/2026: botão flutuante de criação rápida, igual ao dos fichários
  function ensureFab() {
    if (document.getElementById('dk-fab-new')) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'dk-fab-new'; btn.className = 'fn-fab'; btn.dataset.act = 'new';
    btn.setAttribute('aria-label', 'Criar novo deck'); btn.title = 'Novo deck';
    btn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg><span>Novo deck</span>';
    document.body.appendChild(btn);
  }
  function boot() {
    buildCatalog(); linkSite(); if (!VIEW) loadDraft(); bind();
    if (!VIEW) ensureFab();
    if (VIEW) { document.body.classList.add('dk-view'); $('#dk-cols').dataset.tab = 'deck'; var bk = $('.fn-back'); if (bk) { bk.href = VIEW.share ? './' : './#perfil/' + VIEW.tok; bk.title = VIEW.share ? 'Ir para o MyDeck' : 'Voltar ao perfil'; } }
    $('#dk-set').innerHTML = '<option value="">Todas</option>' + SETS.slice().reverse().map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.code + ' — ' + s.name) + '</option>'; }).join('');
    renderAll();
    if (VIEW) loadView();
    // coleções antigas do MyDeck chegam depois
    document.addEventListener('lazy-sets-loaded', function () { linkSite(); renderAll(); }, { once: true });
    if (typeof loadLazySets === 'function') loadLazySets();
    // login e coleção chegam de forma assíncrona: redesenha quando mudarem
    var sig = '';
    function sync() {
      var u = loggedIn() ? uid() : '', now = u + '#' + (typeof collected !== 'undefined' ? collected.size : 0);
      if (now === sig) return;
      var newUser = sig.split('#')[0] !== u; sig = now;
      $('#dk-user').textContent = u ? ((currentUser.email || '').split('@')[0]) : '';
      renderDeck(); if (newUser && !VIEW) loadSaved().then(openWanted);
    }
    sync(); setInterval(sync, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
