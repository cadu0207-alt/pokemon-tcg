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

  var busy = false, again = false;
  window.renderDashExtra = async function (force) {
    if (!logged() || typeof sbClient === 'undefined') { ['#dsh-bind', '#dsh-extra'].forEach(function (s) { var el = $(s); if (el) el.innerHTML = ''; }); return; }
    if (busy) { again = true; return; }
    busy = true; again = false;
    try {
      var res = await Promise.all([
        sbClient.from('binder_progress').select('binder_id,kind,name,got,tot,pct,extra,updated_at').order('pct', { ascending: false }).limit(60),
        sbClient.rpc('dash_colecoes_extra'),
        sbClient.from('user_decks').select('id,name,format,cards,updated_at').order('updated_at', { ascending: false }).limit(12)
      ]);
      renderBinders((res[0] && res[0].data) || []);
      var ex = (res[1] && res[1].data) || {};
      var decks = (res[2] && res[2].data) || [];
      $('#dsh-extra').innerHTML = sleevesHtml('sleeves', ex.sleeves) + sleevesHtml('moedas', ex.moedas) + '<div id="dsh-decks-wrap">' + decksShell(decks) + '</div>';
      if (decks.length) renderDecks(decks);
    } catch (e) { console.warn('[dash] extra', e); }
    finally { busy = false; if (again) { again = false; setTimeout(window.renderDashExtra, 50); } }
  };

  // ── Pokédex e personalizados ──
  function renderBinders(rows) {
    var el = $('#dsh-bind'); if (!el) return;
    rows = rows.filter(function (r) { return r.tot > 0; }); // fichário apagado some sozinho (a linha é apagada junto)
    if (!rows.length) {
      el.innerHTML = '<div class="dsh-sub-h"><h3>Pokédex e fichários personalizados</h3></div><div class="dsh-none">Abra seus fichários de Pokédex e personalizados uma vez para o progresso deles aparecer aqui. <a href="fichario-novo.html">Abrir fichários</a></div>';
      return;
    }
    var label = { dex: 'Pokédex', cb: 'Fichário personalizado', pk: 'Fichário de Pokémon' };
    var unit = { dex: 'espécies', cb: 'cartas', pk: 'cartas colocadas' };
    var main = rows.slice(0, 6), more = rows.slice(6);
    el.innerHTML = '<div class="dsh-sub-h"><h3>Pokédex e fichários personalizados</h3><small>atualizado quando você abre os fichários</small></div><div class="dsh-sets">' +
      main.map(function (r) {
        var href = 'fichario-novo.html#' + (r.kind === 'dex' ? 'dex:' : r.kind === 'pk' ? 'pk:' : 'cb:') + encodeURIComponent(r.binder_id);
        return '<a class="dsh-set" href="' + href + '"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico(r.kind === 'dex' ? 'ball' : 'folder') + '</span>' +
          '<span class="dsh-set-tx"><b>' + esc(r.name) + '</b><small>' + label[r.kind] + ' · ' + n0(r.tot) + ' ' + unit[r.kind] + '</small></span><span class="dsh-set-pct">' + r.pct + '%</span></div>' +
          bar(r.kind === 'dex' ? 'Espécies com carta' : 'Cartas que você tem', r.got, r.tot) +
          '<div class="dsh-set-foot"><span>' + (r.kind === 'dex' && r.extra != null ? n0(r.extra) + ' com carta escolhida' : '') + '</span><span>' + when(r.updated_at) + '</span></div></a>';
      }).join('') + '</div>' +
      (more.length ? '<details class="dsh-others"><summary><span>Outros fichários</span><small>' + more.length + '</small></summary><div class="dsh-others-list">' + more.map(function (r) {
        return '<a class="dsh-row" href="fichario-novo.html#' + (r.kind === 'dex' ? 'dex:' : r.kind === 'pk' ? 'pk:' : 'cb:') + encodeURIComponent(r.binder_id) + '"><span class="dsh-row-ico">' + ico(r.kind === 'dex' ? 'ball' : 'folder') + '</span><span class="dsh-row-tx"><b>' + esc(r.name) + '</b><small>' + label[r.kind] + '</small></span><span class="dsh-row-v">' + r.pct + '% · ' + n0(r.got) + '/' + n0(r.tot) + '</span></a>';
      }).join('') + '</div></details>' : '');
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
    var cat = buildCat(), own = ownedByKey(cat);
    el.innerHTML = decks.map(function (d) {
      var need = {}, total = 0;
      (Array.isArray(d.cards) ? d.cards : []).forEach(function (x) { var c = cat.byId[x && x[0]], q = Number(x && x[1]) || 0; if (!c || q <= 0) return; total += q; need[c.key] = (need[c.key] || 0) + q; });
      var have = 0, miss = 0, missPrice = 0;
      Object.keys(need).forEach(function (k) {
        var c0 = (cat.byKey[k] || [])[0], h = Math.min(need[k], own[k] || 0), m = need[k] - h, p = c0 && c0.kind === 'EB' ? 0 : cheapest(cat, k);
        have += h; miss += m; if (p != null) missPrice += p * m;
      });
      var fmt = d.format === 'expanded' ? 'Expanded' : 'Standard';
      return '<a class="dsh-set" href="decks.html?d=' + encodeURIComponent(d.id) + '"><div class="dsh-set-top"><span class="dsh-set-ico">' + ico('decks') + '</span><span class="dsh-set-tx"><b>' + esc(d.name) + '</b><small>' + fmt + ' · ' + total + '/60 cartas' + (total !== 60 ? ' · incompleto' : '') + '</small></span><span class="dsh-set-pct">' + pct(have, total) + '%</span></div>' +
        bar('Cartas na sua coleção', have, total) +
        '<div class="dsh-set-foot">' + (miss ? '<span>Faltam ' + miss + ' carta' + (miss === 1 ? '' : 's') + '</span><span>' + (missPrice > 0 ? 'cerca de ' + money(missPrice) : '') + '</span>' : '<span class="dsh-ok">Você tem todas as cartas</span><span></span>') + '</div></a>';
    }).join('');
  }
})();
