/* 22/12/2026 · Dashboard: Pokédex e fichários personalizados, sleeves, moedas e decks.
 * - Pokédex/personalizados: progresso calculado pela página dos fichários e guardado em binder_progress (só do próprio usuário).
 * - Sleeves e moedas: resumo pela função dash_colecoes_extra().
 * - Decks: compara cada deck com a coleção (mesma regra da página de decks: impressões diferentes da mesma carta contam). */
(function () {
  'use strict';
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n0(v) { return Number(v || 0).toLocaleString('pt-BR'); }
  function money(v) { return 'R$' + (typeof fmtR === 'function' ? fmtR(v) : Number(v || 0).toFixed(2).replace('.', ',')); }
  function ico(n, s) { return typeof dsvg === 'function' ? dsvg(n, s || 20) : ''; }
  function bar(lbl, a, b, color) { return typeof dashBar === 'function' ? dashBar(lbl, a, b, color || 'var(--accent)') : ''; }
  function pct(a, b) { return b > 0 ? Math.round(a * 100 / b) : 0; }
  function logged() { try { return typeof uid === 'function' && !!uid(); } catch (e) { return false; } }
  function when(ts) { try { var d = new Date(ts); return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); } catch (e) { return ''; } }

  function money2(v) { return 'R$' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var busy = false, again = false, M = null; // M: números do resumo de valores (o custo dos decks chega depois)
  window.renderDashExtra = async function (force) {
    if (!logged() || typeof sbClient === 'undefined') { ['#dsh-bind', '#dsh-extra', '#dsh-money'].forEach(function (s) { var el = $(s); if (el) el.innerHTML = ''; }); return; }
    if (busy) { again = true; return; }
    busy = true; again = false;
    if (!$('#dsh-money')) { var de = $('#dash-empty'); if (de) { var d0 = document.createElement('div'); d0.id = 'dsh-money'; de.insertAdjacentElement('afterend', d0); } }
    try {
      var res = await Promise.all([
        sbClient.from('binder_progress').select('binder_id,kind,name,got,tot,pct,extra,val,falta,items,updated_at').order('val', { ascending: false }).limit(80),
        sbClient.rpc('dash_colecoes_extra'),
        sbClient.from('user_decks').select('id,name,format,cards,updated_at').order('updated_at', { ascending: false }).limit(12),
        sbClient.from('custom_binders').select('id').eq('user_id', uid()),
        sbClient.from('user_coins').select('qty,meta,coins(category,region,year,series)').eq('user_id', uid())
      ]);
      var mine = {}; ((res[3] && res[3].data) || []).forEach(function (b) { mine[b.id] = 1; });
      var binders = (res[0] && res[0].data) || [];
      renderBinders(binders);
      var ex = (res[1] && res[1].data) || {};
      M = moneyCalc(binders, mine, ex); M.decks = null;
      // 24/12/2026: moedas pelo valor que a pessoa deu (meta.v) ou pela estimativa da faixa (coin_prices.js), por unidade
      M.moedas = 0;
      if (typeof window.mdCoinRefPrice === 'function') ((res[4] && res[4].data) || []).forEach(function (r) { var own = r.meta && Number(r.meta.v) > 0 ? Number(r.meta.v) : 0; M.moedas += (Number(r.qty) || 1) * (own || window.mdCoinRefPrice(r.coins)); });
      M.total += M.moedas;
      renderMoney();
      var decks = (res[2] && res[2].data) || [];
      $('#dsh-extra').innerHTML = sleevesHtml('sleeves', ex.sleeves) + sleevesHtml('moedas', ex.moedas) + '<div id="dsh-decks-wrap">' + decksShell(decks) + '</div>';
      if (decks.length) renderDecks(decks); else { M.decks = { custo: 0, n: 0 }; renderMoney(); }
    } catch (e) { console.warn('[dash] extra', e); }
    finally { busy = false; if (again) { again = false; setTimeout(window.renderDashExtra, 50); } }
  };

  // ── Pokédex e personalizados ──
  function renderBinders(rows) {
    var el = $('#dsh-bind'); if (!el) return;
    rows = rows.filter(function (r) { return r.tot > 0; }); // fichário apagado some sozinho (a linha é apagada junto)
    if (!rows.length) {
      el.innerHTML = '<section class="dsh-sec"><div class="dsh-sec-h"><h2>Pokédex e fichários personalizados</h2><a class="dsh-link" href="fichario-novo.html">Abrir fichários</a></div><div class="dsh-none">Abra seus fichários de Pokédex e personalizados uma vez para o progresso deles aparecer aqui. <a href="fichario-novo.html">Abrir fichários</a></div></section>';
      return;
    }
    var label = { dex: 'Pokédex', cb: 'Fichário personalizado', pk: 'Fichário de Pokémon' };
    var unit = { dex: 'espécies', cb: 'cartas', pk: 'cartas colocadas' };
    rows.sort(function (a, b) { return (Number(b.val) || 0) - (Number(a.val) || 0) || b.pct - a.pct; });
    var main = rows.slice(0, 6), more = rows.slice(6);
    el.innerHTML = '<section class="dsh-sec"><div class="dsh-sec-h"><h2>Pokédex e fichários personalizados</h2><a class="dsh-link" href="fichario-novo.html">Abrir fichários</a></div><p class="dsh-sec-note">Valor e progresso atualizados quando você abre os fichários.</p><div class="dsh-sets">' +
      main.map(function (r) {
        var href = 'fichario-novo.html#' + (r.kind === 'dex' ? 'dex:' : r.kind === 'pk' ? 'pk:' : 'cb:') + encodeURIComponent(r.binder_id);
        return '<a class="dsh-set" href="' + href + '"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico(r.kind === 'dex' ? 'ball' : 'folder') + '</span>' +
          '<span class="dsh-set-tx"><b>' + esc(r.name) + '</b><small>' + label[r.kind] + ' · ' + n0(r.tot) + ' ' + unit[r.kind] + '</small></span><span class="dsh-set-pct">' + r.pct + '%</span></div>' +
          bar(r.kind === 'dex' ? 'Espécies com carta' : 'Cartas que você tem', r.got, r.tot) +
          '<div class="dsh-set-foot"><span class="dsh-ok">' + money2(r.val) + ' coletado</span><span>' + (Number(r.falta) > 0 ? 'faltam ' + money2(r.falta) : (r.kind === 'dex' && r.extra != null ? n0(r.extra) + ' com carta escolhida' : '')) + '</span></div></a>';
      }).join('') + '</div>' +
      (more.length ? '<details class="dsh-others"><summary><span>Outros fichários</span><small>' + more.length + '</small></summary><div class="dsh-others-list">' + more.map(function (r) {
        return '<a class="dsh-row" href="fichario-novo.html#' + (r.kind === 'dex' ? 'dex:' : r.kind === 'pk' ? 'pk:' : 'cb:') + encodeURIComponent(r.binder_id) + '"><span class="dsh-row-ico">' + ico(r.kind === 'dex' ? 'ball' : 'folder') + '</span><span class="dsh-row-tx"><b>' + esc(r.name) + '</b><small>' + label[r.kind] + '</small></span><span class="dsh-row-v">' + money2(r.val) + ' · ' + r.pct + '%</span></a>';
      }).join('') + '</div></details>' : '') + '</section>';
  }

  // ── Sleeves e moedas ──
  function sleevesHtml(kind, d) {
    var isC = kind === 'moedas', page = isC ? 'moedas.html' : 'sleeves.html', nome = isC ? 'Moedas' : 'Sleeves', un = isC ? ['moeda', 'moedas'] : ['sleeve', 'sleeves'];
    var h = '<section class="dsh-sec"><div class="dsh-sec-h"><h2>' + nome + '</h2><a class="dsh-link" href="' + page + '">Abrir ' + nome.toLowerCase() + '</a></div>';
    if (!d || !d.unicas) return h + '<div class="dsh-none">Você ainda não marcou ' + un[1] + '. <a href="' + page + '#todas">Ver o catálogo</a></div></section>';
    var top = '<a class="dsh-set" href="' + page + '#todas"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico(isC ? 'coins' : 'sleeve') + '</span><span class="dsh-set-tx"><b>Sua coleção de ' + nome.toLowerCase() + '</b><small>' + n0(d.catalogo) + ' no catálogo · ' + n0(d.series_completas) + ' série' + (d.series_completas == 1 ? '' : 's') + ' completa' + (d.series_completas == 1 ? '' : 's') + '</small></span><span class="dsh-set-pct">' + pct(d.unicas, d.catalogo) + '%</span></div>' +
      bar(nome + ' diferentes', d.unicas, d.catalogo) + '<div class="dsh-set-foot"><span class="dsh-ok">' + n0(d.unidades) + ' unidade' + (d.unidades == 1 ? '' : 's') + '</span><span>' + n0(d.unicas) + ' ' + (d.unicas == 1 ? un[0] : un[1]) + ' diferentes</span></div></a>';
    var series = (d.series || []).map(function (s) {
      return '<a class="dsh-set" href="' + page + '#s=' + encodeURIComponent(s.nome) + '"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico('layers') + '</span><span class="dsh-set-tx"><b>' + esc(s.nome) + '</b><small>Série · ' + n0(s.tot) + ' ' + un[1] + '</small></span><span class="dsh-set-pct">' + pct(s.tem, s.tot) + '%</span></div>' + bar('Você tem', s.tem, s.tot) + '</a>';
    }).join('');
    var bs = (d.ficharios || []).filter(function (b) { return b.tot > 0; }).map(function (b) {
      return '<a class="dsh-row" href="' + page + '#b=' + encodeURIComponent(b.id) + '"><span class="dsh-row-ico">' + ico('folder') + '</span><span class="dsh-row-tx"><b>' + esc(b.nome) + '</b><small>Fichário de ' + nome.toLowerCase() + '</small></span><span class="dsh-row-v">' + pct(b.tem, b.tot) + '% · ' + n0(b.tem) + '/' + n0(b.tot) + '</span></a>';
    }).join('');
    return h + '<div class="dsh-sets">' + top + series + '</div>' +
      (bs ? '<details class="dsh-others"><summary><span>Fichários de ' + nome.toLowerCase() + '</span><small>' + (d.ficharios || []).length + '</small></summary><div class="dsh-others-list">' + bs + '</div></details>' : '') + '</section>';
  }

  // ── Decks ──
  function decksShell(decks) {
    var h = '<section class="dsh-sec"><div class="dsh-sec-h"><h2>Decks</h2><a class="dsh-link" href="decks.html">Abrir decks</a></div>';
    if (!decks.length) return h + '<div class="dsh-none">Você ainda não montou nenhum deck. <a href="decks.html">Montar um deck</a></div></section>';
    return h + '<div class="dsh-sets" id="dsh-decks"><div class="dsh-none">Comparando seus decks com a sua coleção…</div></div></section>';
  }
  var catP = null;
  function loadDeckData() {
    if (window.MD_DECK_SETS) return Promise.resolve();
    if (catP) return catP;
    catP = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = 'decks_data.js'; s.onload = ok; s.onerror = function () { catP = null; no(new Error('decks_data')); }; document.head.appendChild(s); });
    return catP;
  }
  var SITE_SET = { meg: 'me1', me02: 'me2', me03: 'me3', me04: 'me4', me05: 'me5', me06: 'me6', cel30: 'me55' };
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function normN(n) { return String(n).replace(/^0+(?=.)/, '').toUpperCase(); }
  var CAT = null;
  function buildCat() {
    if (CAT) return CAT;
    var byId = {}, byKey = {};
    (window.MD_DECK_SETS || []).forEach(function (s) {
      s[4].forEach(function (r) {
        var kind = r[2] || '', group = kind.charAt(0) === 'P' ? 'P' : kind.charAt(0);
        var c = { id: s[0] + '-' + r[0], en: r[1], kind: kind, group: group, key: group === 'P' ? r[1] + '|' + (r[5] || '') : r[1] };
        byId[c.id] = c; (byKey[c.key] = byKey[c.key] || []).push(c);
      });
    });
    if (typeof SET_CARDS_MAP !== 'undefined') Object.keys(SET_CARDS_MAP).forEach(function (sid) {
      if (/(jp|cn)$/.test(sid)) return;
      var list; try { list = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
      list.forEach(function (sc) {
        var c = byId[(SITE_SET[sid] || sid) + '-' + normN(sc.n)]; if (!c || c.site) return;
        var a = norm(sc.nameEn || sc.name).replace(/[^a-z]/g, ''), b = norm(c.en).replace(/[^a-z]/g, '');
        if (c.group !== 'T' && c.group !== 'E' && a.indexOf(b) < 0 && b.indexOf(a) < 0) return;
        if ((c.group === 'T' || c.group === 'E') && sc.nameEn && a.indexOf(b) < 0) return;
        c.site = sc;
      });
    });
    return (CAT = { byId: byId, byKey: byKey });
  }
  function ownedByKey(cat) {
    var bySlot = {}, out = {};
    if (typeof collected === 'undefined') return out;
    collected.forEach(function (k) {
      var p = String(k).split(':'); if (p.length !== 3) return;
      var sid = p[0].split('-')[0], id = (SITE_SET[sid] || sid) + '-' + normN(p[1]);
      var q = (typeof collectedQty !== 'undefined' && collectedQty.get(k) && collectedQty.get(k).qty) || 1;
      bySlot[id] = (bySlot[id] || 0) + q;
    });
    Object.keys(bySlot).forEach(function (id) { var c = cat.byId[id]; if (c) out[c.key] = (out[c.key] || 0) + bySlot[id]; });
    return out;
  }
  function cheapest(cat, key) {
    var best = null;
    (cat.byKey[key] || []).forEach(function (c) { var p = c.site && Number(c.site.price); if (p > 0 && (best == null || p < best)) best = p; });
    return best;
  }
  async function renderDecks(decks) {
    var el = $('#dsh-decks'); if (!el) return;
    try { await loadDeckData(); } catch (e) { el.innerHTML = '<div class="dsh-none">Não consegui carregar os dados dos decks agora.</div>'; return; }
    var cat = buildCat(), own = ownedByKey(cat), allMiss = 0;
    el.innerHTML = decks.map(function (d) {
      var need = {}, total = 0;
      (Array.isArray(d.cards) ? d.cards : []).forEach(function (x) { var c = cat.byId[x && x[0]], q = Number(x && x[1]) || 0; if (!c || q <= 0) return; total += q; need[c.key] = (need[c.key] || 0) + q; });
      var have = 0, miss = 0, missPrice = 0;
      Object.keys(need).forEach(function (k) {
        var c0 = (cat.byKey[k] || [])[0], h = Math.min(need[k], own[k] || 0), m = need[k] - h, p = c0 && c0.kind === 'EB' ? 0 : cheapest(cat, k);
        have += h; miss += m; if (p != null) missPrice += p * m;
      });
      allMiss += missPrice;
      var fmt = d.format === 'expanded' ? 'Expanded' : 'Standard';
      return '<a class="dsh-set" href="decks.html?d=' + encodeURIComponent(d.id) + '"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico('decks') + '</span><span class="dsh-set-tx"><b>' + esc(d.name) + '</b><small>' + fmt + ' · ' + total + '/60 cartas' + (total !== 60 ? ' · incompleto' : '') + '</small></span><span class="dsh-set-pct">' + pct(have, total) + '%</span></div>' +
        bar('Cartas na sua coleção', have, total) +
        '<div class="dsh-set-foot">' + (miss ? '<span>Faltam ' + miss + ' carta' + (miss === 1 ? '' : 's') + '</span><span>' + (missPrice > 0 ? 'cerca de ' + money(missPrice) : '') + '</span>' : '<span class="dsh-ok">Você tem todas as cartas</span><span></span>') + '</div></a>';
    }).join('');
    if (M) { M.decks = { custo: allMiss, n: decks.length }; renderMoney(); }
  }

  // ── Resumo de valores (topo do Dashboard) ──
  // Cada carta conta uma vez: se ela está marcada na coleção e também na Pokédex ou num personalizado isolado,
  // vale o maior valor entre esses lugares. Fichários cooperativos de outra pessoa não entram (as cartas são dela).
  function moneyCalc(rows, mine, ex) {
    var coll = typeof mdCollectionValueMap === 'function' ? mdCollectionValueMap() : {};
    var collTot = 0; Object.keys(coll).forEach(function (k) { collTot += coll[k]; });
    var iso = {}, who = {};
    rows.forEach(function (r) {
      if (!r.items || !mine[r.binder_id]) return;
      Object.keys(r.items).forEach(function (k) {
        var a = r.items[k] || [], u = Number(a[0]) || 0, now = typeof mdKeyPrice === 'function' ? mdKeyPrice(k) : null;
        var v = u * (now != null ? now : (Number(a[1]) || 0));
        if (!(k in iso) || v > iso[k]) { iso[k] = v; who[k] = r.kind; }
      });
    });
    try { var hl = {}; Object.keys(iso).forEach(function (k) { var a = null; rows.forEach(function (r) { if (!a && r.items && r.items[k] && mine[r.binder_id]) a = r.items[k]; }); hl[k] = a ? Number(a[1]) || 0 : 0; });
      window._dashExtraHl = hl; if (typeof dashRenderHighlights === 'function') dashRenderHighlights(hl); } catch (e) { }
    var extraDex = 0, extraCb = 0;
    Object.keys(iso).forEach(function (k) { var d = iso[k] - (coll[k] || 0); if (d > 0) { if (who[k] === 'dex') extraDex += d; else extraCb += d; } });
    // valores de agora para o gráfico (mesma divisão do registro diário)
    try {
      var byKind = { dex: {}, cb: {} };
      rows.forEach(function (r) { if (!r.items || !mine[r.binder_id]) return; var m = byKind[r.kind === 'dex' ? 'dex' : 'cb'];
        Object.keys(r.items).forEach(function (k) { var a = r.items[k] || [], now = typeof mdKeyPrice === 'function' ? mdKeyPrice(k) : null, v = (Number(a[0]) || 0) * (now != null ? now : (Number(a[1]) || 0)); if (!(k in m) || v > m[k]) m[k] = v; }); });
      var sum = function (o) { var t = 0; Object.keys(o).forEach(function (k) { t += o[k]; }); return Math.round(t * 100) / 100; };
      var bt = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      window._dashLive = { date: bt, total: Math.round((collTot + extraDex + extraCb) * 100) / 100, col: Math.round(collTot * 100) / 100, dex: sum(byKind.dex), cb: sum(byKind.cb) };
      if (typeof renderPatrimonio === 'function') renderPatrimonio();
    } catch (e) { }
    var compras = typeof purchases !== 'undefined' && Array.isArray(purchases) ? purchases : [];
    var gasto = 0, gastoCartas = 0, mes = 0, ym = new Date().toISOString().slice(0, 7);
    compras.forEach(function (p) { var v = Number(p.price) || 0; gasto += v; if (!p.acessorio) gastoCartas += v; if (String(p.date || '').slice(0, 7) === ym) mes += v; });
    var outros = 0;
    ['sleeves', 'moedas'].forEach(function (k) { outros += Number(ex[k] && ex[k].unidades) || 0; });
    return { coll: collTot, dex: extraDex, cb: extraCb, total: collTot + extraDex + extraCb, gasto: gasto, gastoCartas: gastoCartas, mes: mes, nCompras: compras.length, outros: outros };
  }
  function renderMoney() {
    var el = $('#dsh-money'); if (!el || !M) return;
    var tot = M.total || 0, dk = M.decks;
    var parts = [['Coleções', M.coll, 'var(--n-accent)'], ['Só na Pokédex', M.dex, '#2f7de1'], ['Só nos personalizados', M.cb, '#d9861c'], ['Moedas', M.moedas || 0, '#7a5af8']].filter(function (p) { return p[1] > 0.004; });
    var stack = parts.length > 1 ? '<div class="dsh-m-stack" role="img" aria-label="De onde vem o valor">' + parts.map(function (p) { return '<i style="width:' + (p[1] / tot * 100).toFixed(2) + '%;background:' + p[2] + '"></i>'; }).join('') + '</div>' : '';
    var leg = parts.map(function (p) { return '<li><span class="dsh-m-dot" style="background:' + p[2] + '"></span><span>' + p[0] + '</span><b>' + money2(p[1]) + '</b></li>'; }).join('');
    var temCompras = M.nCompras > 0, saldo = tot - M.gasto, ratio = M.gasto > 0 ? Math.round(tot / M.gasto * 100) : null;
    var acess = M.gasto - M.gastoCartas;
    var gastoBox = '<div class="dsh-m-big dsh-m-gasto"><small>Total gasto</small><b>' + money2(M.gasto) + '</b>' +
      (temCompras ? '<span>' + M.nCompras + ' compra' + (M.nCompras === 1 ? '' : 's') + ' · neste mês ' + money2(M.mes) + (acess > 0.004 ? ' · ' + money2(acess) + ' em acessórios' : '') + '</span>'
        : '<span>Você ainda não registrou compras.</span>') +
      '<div class="dsh-m-acts"><button type="button" class="dsh-btn dsh-btn-pri" onclick="openModal(\'mp\')">+ Registrar compra</button>' + (temCompras ? '<button type="button" class="dsh-btn" data-dshg aria-expanded="' + gOpen + '">' + (gOpen ? 'Fechar gastos' : 'Ver gastos') + '</button>' : '') + '</div></div>';
    var valorBox = '<div class="dsh-m-big"><small>Sua coleção vale</small><b>' + money2(tot) + '</b><span>Estimativa pelas cartas marcadas, cada uma contada uma vez, pela qualidade.' + (M.moedas > 0.004 ? ' Moedas pelo seu valor ou pela estimativa do tipo.' : '') + '</span>' + stack + (leg ? '<ul class="dsh-m-leg">' + leg + '</ul>' : '') + '</div>';
    var saldoBox = '<div class="dsh-m-big"><small>Valor − gasto</small><b class="' + (ratio == null ? '' : saldo >= 0 ? 'dsh-ok' : 'dsh-bad') + '">' + (ratio == null ? '—' : (saldo >= 0 ? '+' : '−') + money2(Math.abs(saldo))) + '</b><span>' +
      (ratio == null ? 'Registre suas compras para saber se a coleção já vale mais do que você gastou.' : 'A coleção vale ' + ratio + '% do que você gastou.') + '</span></div>';
    var mini = '<a class="dsh-m-tile" href="decks.html"><small>Para completar seus decks</small><b>' + (dk == null ? '…' : dk.n ? money2(dk.custo) : '—') + '</b><span>' + (dk == null ? 'calculando' : dk.n ? 'cartas que faltam, pelo menor preço' : 'nenhum deck montado') + '</span></a>' +
      '<a class="dsh-m-tile" href="sleeves.html"><small>Sleeves e moedas</small><b>' + n0(M.outros) + ' un.</b><span>' + (M.moedas > 0.004 ? 'moedas valem ' + money2(M.moedas) + ' (seu valor ou estimativa); sleeves ainda sem preço' : 'moedas têm estimativa por tipo; sleeves ainda sem preço') + '</span></a>';
    el.innerHTML = '<section class="dsh-money" aria-label="Gastos e valor da coleção"><div class="dsh-m-hero">' + gastoBox + valorBox + saldoBox + '</div>' + (gOpen && temCompras ? gastosHtml() : '') + '<div class="dsh-m-tiles">' + mini + '</div></section>';
  }
  // ── Compras (a aba Gastos não tem mais menu; a lista fica aqui) ──
  var gOpen = false;
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-dshg]'); if (!b) return;
    gOpen = !gOpen; renderMoney();
    if (gOpen) { var g = $('#dsh-g'); if (g && g.scrollIntoView) g.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  });
  var SV_EDIT = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  var SV_DEL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
  function gastosHtml() {
    var list = (typeof purchases !== 'undefined' && Array.isArray(purchases) ? purchases : []).slice();
    var tot = 0, byT = {}, byM = {};
    var CL = window.MD_PURCHASE_CATS || {};
    function grupo(p) { var c = p.categoria || (p.acessorio ? 'acessorio' : 'selado'); return CL[c] ? CL[c].lbl : (p.tipo || 'Outro'); }
    list.forEach(function (p) { var v = Number(p.price) || 0, t = grupo(p), m = String(p.date || '').slice(0, 7); tot += v; byT[t] = (byT[t] || 0) + v; if (m) byM[m] = (byM[m] || 0) + v; });
    function bars(o, lbl) { var ks = Object.keys(o), mx = Math.max.apply(null, ks.map(function (k) { return o[k]; }).concat([1]));
      return ks.map(function (k) { return '<div class="dsh-g-bar"><span>' + esc(lbl(k)) + '</span><b>' + money2(o[k]) + '</b><i><span style="width:' + (o[k] / mx * 100).toFixed(1) + '%"></span></i></div>'; }).join(''); }
    var tipos = {}; Object.keys(byT).sort(function (a, b) { return byT[b] - byT[a]; }).forEach(function (k) { tipos[k] = byT[k]; });
    var meses = {}; Object.keys(byM).sort().slice(-6).forEach(function (k) { meses[k] = byM[k]; });
    var mesLbl = function (k) { return new Date(k + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }); };
    var rowsH = list.map(function (p) {
      var d = p.date ? new Date(p.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
      var id = esc(String(p.id));
      var r = p.item_ref && typeof p.item_ref === 'object' ? p.item_ref : null, im = r && String(r.img || '');
      im = im && (/^https:\/\//i.test(im) || /^[a-z0-9_\-\/.]+$/i.test(im)) ? im : '';
      var det = [p.categoria && p.categoria !== 'selado' ? grupo(p) : (p.tipo || grupo(p))];
      if (p.qty > 1) det.push(n0(p.qty) + ' un.'); if (p.boost > 0) det.push(n0(p.boost) + ' boosters'); if (r && r.sub) det.push(r.sub);
      return '<div class="dsh-g-row"><small>' + esc(d) + '</small><span class="dsh-g-tx">' + (im ? '<img class="dsh-g-img" alt="" loading="lazy" src="' + esc(im) + '">' : '') + '<span><b>' + esc(p.product || 'Compra') + '</b><small>' + esc(det.join(' · ')) + '</small></span></span>' +
        '<span class="dsh-g-p">' + money2(p.price) + '</span><span class="dsh-g-acts"><button type="button" aria-label="Editar compra" title="Editar" onclick="editPurchase(\'' + id + '\')">' + SV_EDIT + '</button><button type="button" aria-label="Remover compra" title="Remover" onclick="removePurchase(\'' + id + '\')">' + SV_DEL + '</button></span></div>';
    }).join('');
    return '<div class="dsh-g" id="dsh-g"><div class="dsh-g-h"><h3>Suas compras · ' + money2(tot) + '</h3><small class="dsh-m-sub">' + list.length + ' compra' + (list.length === 1 ? '' : 's') + '</small></div>' +
      '<div class="dsh-g-sum"><div class="dsh-g-box"><small>Por tipo</small>' + bars(tipos, function (k) { return k; }) + '</div><div class="dsh-g-box"><small>Por mês</small>' + bars(meses, mesLbl) + '</div></div>' +
      '<div class="dsh-g-list">' + rowsH + '</div></div>';
  }
})();
