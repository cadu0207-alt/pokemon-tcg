/* 22/12/2026 · Formulário de compra: produto selado, carta avulsa, sleeve, moeda, deck, acessório ou outro.
 * Carta, sleeve, moeda e deck podem ser buscados no próprio site; a escolha vai em purchases.item_ref
 * ({k, set/n/ver ou id, img, sub}) e o nome é preenchido sozinho (dá para editar).
 * Tudo que entra na página passa por esc(); a busca no banco usa só o catálogo aprovado e os decks da própria pessoa. */
(function () {
  'use strict';
  var CAT = {
    selado: { lbl: 'Produto selado', busca: false, ph: 'Ex: Blister Triplo ME04' },
    carta: { lbl: 'Carta avulsa', busca: 'Buscar carta no MyDeck', ph: 'Ex: Mega Rayquaza ex' },
    sleeve: { lbl: 'Sleeve', busca: 'Buscar sleeve no MyDeck', ph: 'Ex: Sleeve Pikachu' },
    moeda: { lbl: 'Moeda', busca: 'Buscar moeda no MyDeck', ph: 'Ex: Moeda Charizard' },
    deck: { lbl: 'Deck', busca: 'Buscar entre os seus decks', ph: 'Ex: Deck de Batalha Dragapult' },
    acessorio: { lbl: 'Acessório', busca: false, ph: 'Ex: Playmat, deck box, fichário' },
    outro: { lbl: 'Outro', busca: false, ph: 'Ex: Ingresso de torneio' }
  };
  window.MD_PURCHASE_CATS = CAT;
  var ACESS = { sleeve: 1, moeda: 1, acessorio: 1 }; // não entram no "gasto em cartas" nem no R$/booster
  var st = { cat: 'selado', ref: null, seq: 0, t: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function plain(s) { return typeof dashPlain === 'function' ? dashPlain(s) : String(s || ''); }
  function safeImg(u) { u = String(u || ''); return /^https:\/\//i.test(u) || /^[a-z0-9_\-\/.]+$/i.test(u) ? u : ''; }
  function brl(v) { return 'R$' + (typeof fmtR === 'function' ? fmtR(v) : Number(v || 0).toFixed(2)); }

  function setCat(cat, keepRef) {
    if (!CAT[cat]) cat = 'outro';
    st.cat = cat; if (!keepRef) st.ref = null;
    document.querySelectorAll('#m-cat [data-cat]').forEach(function (b) { var on = b.dataset.cat === cat; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    var c = CAT[cat];
    $('m-busca-wrap').hidden = !c.busca; $('m-busca-l').textContent = c.busca || '';
    $('m-tipo-wrap').hidden = cat !== 'selado'; $('m-boost-wrap').hidden = cat !== 'selado';
    $('m-qtd-wrap').hidden = cat === 'selado' || cat === 'deck';
    $('m-prod').placeholder = c.ph;
    $('m-acess').checked = !!ACESS[cat];
    if (!keepRef) { $('m-busca').value = ''; $('m-res').innerHTML = ''; }
    showSel();
  }
  function showSel() {
    var r = st.ref, el = $('m-sel');
    if (!r) { el.hidden = true; el.innerHTML = ''; $('m-busca').hidden = false; $('m-ver-wrap').hidden = true; return; }
    var img = safeImg(r.img);
    el.innerHTML = (img ? '<img alt="" src="' + esc(img) + '" onerror="this.style.visibility=\'hidden\'">' : '<span class="mp-ph"></span>') + '<span class="mp-tx"><b>' + esc(r.name) + '</b><small>' + esc(r.sub || '') + '</small></span><button type="button" class="mp-x" data-mpclear aria-label="Trocar item">Trocar</button>';
    el.hidden = false; $('m-busca').hidden = true; $('m-res').innerHTML = '';
    var vw = $('m-ver-wrap'), vs = $('m-ver');
    if (r.k === 'card' && Array.isArray(r._vers) && r._vers.length > 1) {
      vs.innerHTML = r._vers.map(function (v) { return '<option value="' + esc(v.ver) + '"' + (v.ver === r.ver ? ' selected' : '') + '>' + esc(v.lbl) + '</option>'; }).join('');
      vw.hidden = false;
    } else vw.hidden = true;
  }

  // ── busca ──
  var cardIdx = null;
  function cards() {
    if (cardIdx) return cardIdx;
    var all = typeof getAllCatalogCards === 'function' ? getAllCatalogCards() : [];
    cardIdx = all.filter(function (c) { return !/(jp|cn)$/.test(c._setId); }).map(function (c) { return { c: c, t: norm(plain(c.name) + ' ' + (c.nameEn || '')), n: String(c.n).toLowerCase() }; });
    return cardIdx;
  }
  function versOf(c, sid) {
    var sl = []; try { sl = getSlots(c, sid) || []; } catch (e) { }
    return sl.map(function (s) { return { ver: s.ver, lbl: (typeof VER_LABEL !== 'undefined' && VER_LABEL[s.ver]) || (typeof VERSION_NAME !== 'undefined' && VERSION_NAME[s.ver]) || s.ver, price: s.price != null ? s.price : c.price }; });
  }
  function setName(sid) { try { return dashSetInfo(sid).name; } catch (e) { return sid; } }
  async function search(q) {
    var my = ++st.seq, res = $('m-res'), cat = st.cat, out = [];
    q = String(q || '').trim();
    if (q.length < 2) { res.innerHTML = q ? '<div class="mp-none">Digite pelo menos 2 letras.</div>' : ''; return; }
    if (cat === 'carta') {
      var nq = norm(q), words = nq.split(/\s+/).filter(Boolean), num = /^\d+[a-z]*$/i.test(q) ? q.toLowerCase().replace(/^0+/, '') : null;
      cards().forEach(function (x) {
        if (out.length >= 300) return;
        var ok = words.every(function (w) { return x.t.indexOf(w) >= 0; }) || (num && x.n.replace(/^0+/, '') === num);
        if (ok) out.push(x.c);
      });
      var st0 = function (c) { return norm(plain(c.name)).indexOf(nq) === 0 ? 0 : 1; };
      out.sort(function (a, b) { return st0(a) - st0(b) || (b.price || 0) - (a.price || 0); });
      out = out.slice(0, 20).map(function (c) {
        var sid = c._setId, img = ''; try { img = getBinderImg(c, sid); } catch (e) { }
        return { k: 'card', set: sid, n: String(c.n), name: plain(c.name), sub: setName(sid) + ' · ' + c.n + (c.price ? ' · ' + brl(c.price) : ''), img: img, _vers: versOf(c, sid) };
      });
    } else if (cat === 'sleeve' || cat === 'moeda') {
      var clean = q.replace(/[%_,()*\\]/g, ' ').trim(); if (!clean) return;
      res.innerHTML = '<div class="mp-none">Buscando…</div>';
      var r = await sbClient.from(cat === 'sleeve' ? 'sleeves' : 'coins').select('id,name,series,year,image_url').eq('status', 'approved').ilike('name', '%' + clean + '%').order('name').limit(20);
      if (my !== st.seq) return;
      out = ((r && r.data) || []).map(function (x) { return { k: cat === 'sleeve' ? 'sleeve' : 'coin', id: String(x.id), name: x.name, sub: [x.series, x.year].filter(Boolean).join(' · '), img: x.image_url || '' }; });
    } else if (cat === 'deck') {
      var cl = q.replace(/[%_,()*\\]/g, ' ').trim();
      var rd = await sbClient.from('user_decks').select('id,name,format').eq('user_id', uid()).ilike('name', '%' + cl + '%').order('updated_at', { ascending: false }).limit(20);
      if (my !== st.seq) return;
      out = ((rd && rd.data) || []).map(function (x) { return { k: 'deck', id: String(x.id), name: x.name, sub: 'Seu deck · ' + (x.format === 'expanded' ? 'Expanded' : 'Standard'), img: '' }; });
    }
    if (my !== st.seq) return;
    st.found = out;
    res.innerHTML = out.length ? out.map(function (x, i) {
      var img = safeImg(x.img);
      return '<button type="button" class="mp-opt" role="option" data-mpi="' + i + '">' + (img ? '<img alt="" loading="lazy" src="' + esc(img) + '" onerror="this.style.visibility=\'hidden\'">' : '<span class="mp-ph"></span>') + '<span class="mp-tx"><b>' + esc(x.name) + '</b><small>' + esc(x.sub) + '</small></span></button>';
    }).join('') : '<div class="mp-none">Nada encontrado. Você pode escrever o nome abaixo mesmo assim.</div>';
  }
  function pick(x) {
    st.ref = x;
    if (x.k === 'card') {
      var v = x._vers && x._vers[0]; x.ver = v ? v.ver : 'N';
      $('m-prod').value = x.name + (v && x._vers.length > 1 ? ' (' + v.lbl + ')' : '');
    } else $('m-prod').value = x.name;
    showSel();
  }

  // ── o que vai para o banco ──
  window.mdPurchaseFormData = function () {
    var r = st.ref, ref = null;
    if (r) {
      ref = { k: r.k, img: safeImg(r.img).slice(0, 400), sub: String(r.sub || '').slice(0, 120) };
      if (r.k === 'card') { ref.set = r.set; ref.n = r.n; ref.ver = r.ver; } else ref.id = r.id;
    }
    var q = parseInt($('m-qtd').value, 10);
    return { categoria: st.cat, item_ref: ref, qty: st.cat === 'selado' || st.cat === 'deck' ? 1 : (q > 0 ? Math.min(q, 10000) : 1), tipo: st.cat === 'selado' ? $('m-tipo').value : CAT[st.cat].lbl, acessorio: !!ACESS[st.cat], boost: st.cat === 'selado' ? (parseInt($('m-boost').value, 10) || 0) : 0 };
  };
  // nova compra / edição
  window.mdPurchaseFormReset = function () { $('m-qtd').value = 1; $('m-boost').value = 3; setCat('selado'); };
  window.mdPurchaseFormFill = function (p) {
    var cat = p.categoria || (p.acessorio ? 'acessorio' : 'selado');
    setCat(cat);
    $('m-qtd').value = p.qty || 1;
    var r = p.item_ref;
    if (r && typeof r === 'object') {
      var name = p.product;
      st.ref = { k: r.k, set: r.set, n: r.n, ver: r.ver, id: r.id, img: r.img, sub: r.sub, name: name };
      if (r.k === 'card' && typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP[r.set]) {
        try { var c = (SET_CARDS_MAP[r.set]() || []).filter(function (x) { return String(x.n) === String(r.n); })[0]; if (c) { st.ref._vers = versOf(c, r.set); st.ref.name = plain(c.name); } } catch (e) { }
      }
      showSel();
    }
  };

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null; if (!t) return;
    var b = t.closest('#m-cat [data-cat]'); if (b) { setCat(b.dataset.cat); setTimeout(function () { var i = $('m-busca'); if (i && !$('m-busca-wrap').hidden) i.focus(); }, 0); return; }
    var o = t.closest('[data-mpi]'); if (o && st.found) { pick(st.found[+o.dataset.mpi]); return; }
    if (t.closest('[data-mpclear]')) { st.ref = null; showSel(); $('m-busca').focus(); }
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'm-busca') { clearTimeout(st.t); var v = e.target.value; st.t = setTimeout(function () { search(v).catch(function () { $('m-res').innerHTML = '<div class="mp-none">Não consegui buscar agora.</div>'; }); }, 220); }
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'm-ver' && st.ref) {
      st.ref.ver = e.target.value;
      var v = (st.ref._vers || []).filter(function (x) { return x.ver === st.ref.ver; })[0];
      if (v && st.ref._vers.length > 1) $('m-prod').value = st.ref.name + ' (' + v.lbl + ')';
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.id === 'm-busca' && e.key === 'Enter') { e.preventDefault(); var f = document.querySelector('#m-res [data-mpi]'); if (f) f.click(); }
  });
})();
