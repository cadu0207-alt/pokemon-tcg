/* Página Sleeves — no mesmo modelo da página Fichários.
 * Barra lateral: Meus fichários (visão geral), Todas as sleeves, Personalizados e as séries (como as coleções),
 * agrupadas em Eras, Séries temáticas e Torneios e eventos, cada uma com o seu progresso.
 * Dentro de uma série ou fichário: Grade ou Fichário (páginas com bolsos), busca, filtros e marcação.
 * Tabelas: sleeves, user_sleeves, sleeve_goals (sql/sleeves_15dez2026.sql) e sleeve_binders (sql/sleeve_binders_16dez2026.sql). */
(function () {
  'use strict';
  var REGIONS = ['Japão', 'Ocidente', 'Brasil', 'Outras'];
  var CATS = ['Pokémon Center', 'Torneio ou evento', 'Produto', 'Promocional', 'Outra'];
  // eras na ordem do fichário (mais nova primeiro); o resto é agrupado pelos dados
  var ERAS = ['Mega Evolução', 'Escarlate e Violeta', 'Espada e Escudo', 'Sol e Lua', 'X e Y', 'Preto e Branco', 'HeartGold e SoulSilver', 'Platina', 'Diamante e Pérola', 'Ex', 'e-Card', 'Neo', 'Clássica'];
  var GROUPS = [
    { id: 'eras', title: 'Eras', ico: 'calendar' },
    { id: 'tema', title: 'Séries temáticas', ico: 'sparkles' },
    { id: 'torneio', title: 'Torneios e eventos', ico: 'trophy' }
  ];
  var POCKETS = [{ id: '4', cols: 2, per: 4, label: '2×2' }, { id: '9', cols: 3, per: 9, label: '3×3' }, { id: '12', cols: 4, per: 12, label: '4×3' }, { id: '16', cols: 4, per: 16, label: '4×4' }];
  var COLORS = ['#e63946', '#ff6b35', '#c8960a', '#06a37f', '#0e7898', '#3b82f6', '#a855f7', '#db2777', '#6b6456'];
  var STEP = 120;

  // ── utilidades ──
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function loggedIn() { try { return typeof uid === 'function' && !!uid(); } catch (e) { return false; } }
  function I(name, size) { return typeof MD_ICO === 'function' ? MD_ICO(name, { size: size || 18 }) : ''; }
  function plural(n, s, p) { return n + ' ' + (n === 1 ? s : (p || s + 's')); }
  function byName(a, b) { return a.localeCompare(b, 'pt-BR'); }
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('sl-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('sl-' + k, JSON.stringify(v)); } catch (e) { } }
  };
  var toastT;
  function toast(m) { var t = $('#sl-toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }

  // ── estado ──
  var all = [], owned = {}, goals = {}, binders = [], admin = false, loaded = false, mineLoaded = false, user = '';
  var st = {
    view: 'home', q: '', status: 'all', region: '', cat: '', year: '', sort: 'new', bpage: 0, limit: STEP,
    mode: LS.get('mode', 'grid'), cols: LS.get('cols', innerWidth < 700 ? 3 : 6), pocket: LS.get('pocket', '9'),
    quick: LS.get('quick', false), open: LS.get('open', ['__b', 'eras']), sideCollapsed: LS.get('sideCollapsed', false), homeSort: LS.get('homeSort', 'new')
  };

  // ── dados ──
  async function loadCatalog() {
    var rows = [], from = 0, step = 1000;
    for (;;) {
      var r = await sbClient.from('sleeves').select('id,name,series,region,category,year,image_url,status,submitted_by,created_at').order('created_at', { ascending: false }).range(from, from + step - 1);
      if (r.error) {
        console.error('[sleeves]', r.error);
        showBanner(/sleeves|schema cache|does not exist/i.test(r.error.message || '') ? 'O banco ainda não tem as tabelas de sleeves (rode o SQL sleeves_15dez2026).' : 'Não foi possível carregar o catálogo de sleeves. Recarregue a página.');
        return;
      }
      rows = rows.concat(r.data || []);
      if (!r.data || r.data.length < step) break;
      from += step;
    }
    all = rows; loaded = true; buildIndex();
  }
  async function loadMine() {
    owned = {}; goals = {}; binders = []; admin = false;
    if (!loggedIn()) { mineLoaded = true; return; }
    var res = await Promise.all([
      sbClient.from('user_sleeves').select('sleeve_id,qty').eq('user_id', uid()),
      sbClient.from('sleeve_goals').select('series').eq('user_id', uid()),
      sbClient.from('sleeve_binders').select('*').eq('user_id', uid()).order('created_at', { ascending: true }),
      sbClient.rpc('mk_is_admin')
    ]);
    (res[0].data || []).forEach(function (x) { owned[x.sleeve_id] = Math.max(1, x.qty || 1); });
    (res[1].data || []).forEach(function (x) { goals[x.series] = 1; });
    if (res[2].error) console.error('[sleeves] fichários', res[2].error);
    binders = res[2].data || [];
    admin = res[3].data === true;
    mineLoaded = true;
  }

  // índice: sleeves aprovadas, por id e por série
  var byId = {}, approvedList = [], seriesMap = {};
  function buildIndex() {
    byId = {}; seriesMap = {};
    all.forEach(function (s) { byId[s.id] = s; });
    approvedList = all.filter(function (s) { return s.status === 'approved'; });
    approvedList.forEach(function (s) {
      var m = seriesMap[s.series] || (seriesMap[s.series] = { name: s.series, list: [], regions: {}, cats: {}, y0: null, y1: null });
      m.list.push(s); m.regions[s.region] = (m.regions[s.region] || 0) + 1; m.cats[s.category] = (m.cats[s.category] || 0) + 1;
      if (s.year) { m.y0 = m.y0 == null ? s.year : Math.min(m.y0, s.year); m.y1 = m.y1 == null ? s.year : Math.max(m.y1, s.year); }
    });
    Object.keys(seriesMap).forEach(function (k) {
      var m = seriesMap[k];
      var topCat = Object.keys(m.cats).sort(function (a, b) { return m.cats[b] - m.cats[a]; })[0];
      m.group = ERAS.indexOf(k) >= 0 ? 'eras' : topCat === 'Torneio ou evento' ? 'torneio' : 'tema';
    });
  }
  function prog(list) {
    var have = 0, units = 0; list.forEach(function (s) { if (owned[s.id]) { have++; units += owned[s.id]; } });
    return { have: have, units: units, total: list.length, pct: list.length ? Math.round(have * 100 / list.length) : 0 };
  }
  function qtyBadge(id) { return owned[id] > 1 ? '<span class="sl-qty">×' + owned[id] + '</span>' : ''; }
  function yearsTxt(m) { return m.y0 == null ? '' : m.y0 === m.y1 ? String(m.y0) : m.y0 + '–' + m.y1; }
  function seriesOf(group) {
    return Object.keys(seriesMap).filter(function (k) { return seriesMap[k].group === group; }).sort(function (a, b) {
      if (group === 'eras') return ERAS.indexOf(a) - ERAS.indexOf(b);
      return byName(a, b);
    });
  }
  function binderOf(id) { return binders.filter(function (b) { return b.id === id; })[0] || null; }
  function binderList(b) { return (b.sleeve_ids || []).map(function (id) { return byId[id]; }).filter(function (s) { return s && s.status === 'approved'; }); }
  function bColors(b) { return b && /^#[0-9a-f]{6}$/i.test(b.color || '') ? ' style="--fn-c1:' + b.color + ';--fn-c2:' + b.color + '"' : ''; }
  function bCls(b) { return b && b.color ? ' has-custom-color is-manual-color' : ''; }

  // ── o que está aberto ──
  function isHome() { return st.view === 'home'; }
  function viewKind() { return st.view === 'home' ? 'home' : st.view === 'all' ? 'all' : st.view.slice(0, 2) === 's:' ? 'series' : 'binder'; }
  function curSeries() { return viewKind() === 'series' ? seriesMap[st.view.slice(2)] || null : null; }
  function curBinder() { return viewKind() === 'binder' ? binderOf(st.view.slice(2)) : null; }
  function baseList() {
    var k = viewKind();
    if (k === 'all') return approvedList;
    if (k === 'series') { var m = curSeries(); return m ? m.list : []; }
    if (k === 'binder') { var b = curBinder(); return b ? binderList(b) : []; }
    return [];
  }
  function viewList() {
    var words = norm(st.q).split(/\s+/).filter(Boolean);
    var list = baseList().filter(function (s) {
      if (st.status === 'have' && !owned[s.id]) return false;
      if (st.status === 'miss' && owned[s.id]) return false;
      if (st.region && s.region !== st.region) return false;
      if (st.cat && s.category !== st.cat) return false;
      if (st.year && String(s.year) !== st.year) return false;
      if (words.length) { var t = norm(s.name + ' ' + s.series); for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false; }
      return true;
    });
    if (st.sort === 'binder') return list;
    return list.slice().sort(st.sort === 'name' ? function (a, b) { return byName(a.name, b.name); }
      : function (a, b) { var d = (b.year || 0) - (a.year || 0); return (st.sort === 'old' ? -d : d) || byName(a.name, b.name); });
  }

  // ── navegação ──
  function go(view, keepHash) {
    st.view = view; st.q = ''; st.status = 'all'; st.region = ''; st.cat = ''; st.year = ''; st.bpage = 0; st.limit = STEP;
    st.sort = viewKind() === 'binder' ? 'binder' : 'new';
    $('#sl-q').value = '';
    var m = curSeries(); if (m && st.open.indexOf(m.group) < 0) { st.open.push(m.group); LS.set('open', st.open); }
    if (viewKind() === 'binder' && st.open.indexOf('__b') < 0) { st.open.push('__b'); LS.set('open', st.open); }
    if (!keepHash) { try { history.replaceState(null, '', view === 'home' ? location.pathname + location.search : '#' + (view === 'all' ? 'todas' : view.slice(0, 1) + '=' + encodeURIComponent(view.slice(2)))); } catch (e) { } }
    closeSheet(); renderAll(); window.scrollTo({ top: 0 });
  }
  function fromHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (h === 'todas') return 'all';
    if (/^s=/.test(h)) return 's:' + h.slice(2);
    if (/^b=/.test(h)) return 'b:' + h.slice(2);
    return 'home';
  }

  // ── barra lateral ──
  function row(pick, ico, title, sub, p, extraCls, attrs, find) {
    return '<button type="button" class="fn-set' + (extraCls || '') + (pick === st.view ? ' is-cur' : '') + '"' + (attrs || '') + ' data-go="' + esc(pick) + '" data-find="' + esc(norm(find || title)) + '">' +
      '<span class="em">' + ico + '</span><span class="tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small>' +
      (p ? '<div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</span>' +
      (p ? '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span>' : '') + '</button>';
  }
  function block(id, title, rows, count, bp) {
    var open = st.open.indexOf(id) >= 0;
    return '<section class="fn-blk' + (open ? ' is-open' : '') + '" data-blk-id="' + esc(id) + '"><button type="button" class="fn-blk-h" data-blk="' + esc(id) + '" aria-expanded="' + open + '"><span class="ch">▸</span><span class="t">' + esc(title) + '</span>' +
      '<span class="n">' + (bp != null && loggedIn() ? '<b>' + bp + '%</b> · ' : '') + count + '</span></button><div class="fn-blk-b">' + rows + '</div></section>';
  }
  function treeHtml() {
    var html = row('home', I('home'), 'Meus fichários', 'Visão geral', null, ' fn-home-row', '', 'meus fichários visão geral início');
    var pa = prog(approvedList);
    html += row('all', I('box'), 'Todas as sleeves', approvedList.length + ' no catálogo', loggedIn() ? pa : null, ' fn-home-row', '', 'todas as sleeves catálogo completo');
    var brows = binders.slice().sort(function (a, b) { return byName(a.name, b.name); }).map(function (b) {
      var p = prog(binderList(b));
      return row('b:' + b.id, I('book'), b.name, plural(p.total, 'sleeve'), p, bCls(b), bColors(b), b.name + ' fichario personalizado');
    }).join('') + '<button type="button" class="fn-set" data-act="bnew" data-find="novo fichário personalizado criar"><span class="em">' + I('plus') + '</span><span class="tx"><b>Novo fichário</b><small>Escolher sleeves</small></span></button>';
    html += block('__b', 'Personalizados', brows, binders.length);
    GROUPS.forEach(function (g) {
      var names = seriesOf(g.id); if (!names.length) return;
      var got = 0, tot = 0;
      var rows = names.map(function (n) {
        var m = seriesMap[n], p = prog(m.list); got += p.have; tot += p.total;
        return row('s:' + n, I(g.ico), n, plural(p.total, 'sleeve') + (yearsTxt(m) ? ' · ' + yearsTxt(m) : '') + (goals[n] ? ' · seguindo' : ''), loggedIn() ? p : null, '', '', n + ' ' + g.title);
      }).join('');
      html += block(g.id, g.title, rows, names.length, tot ? Math.round(got * 100 / tot) : 0);
    });
    if (!loaded) html += '<div class="fn-tree-empty">Carregando…</div>';
    return html;
  }
  function sideHtml() { return '<input class="fn-tsearch" type="search" placeholder="Buscar série ou fichário…" autocomplete="off" aria-label="Buscar série ou fichário"><div class="fn-tree">' + treeHtml() + '</div>'; }
  function renderSide() {
    applySideCollapsed();
    var side = $('#sl-side');
    if (!$('.fn-tsearch', side)) side.innerHTML = sideHtml(); else $('.fn-tree', side).innerHTML = treeHtml();
    applyTreeFilter(side);
    var drawer = $('.fn-drawer'); if (drawer) { $('.fn-tree', drawer).innerHTML = treeHtml(); applyTreeFilter(drawer); }
  }
  function applyTreeFilter(root) {
    var inp = $('.fn-tsearch', root); if (!inp) return; var q = norm(inp.value.trim());
    $$('.fn-blk', root).forEach(function (b) {
      var any = false;
      $$('.fn-set', b).forEach(function (r) { var ok = !q || (r.dataset.find || '').indexOf(q) >= 0; r.hidden = !ok; if (ok) any = true; });
      b.hidden = !!q && !any; if (q && any) b.classList.add('is-open');
    });
  }
  function toggleBlock(k) {
    var i = st.open.indexOf(k); if (i >= 0) st.open.splice(i, 1); else st.open.push(k);
    LS.set('open', st.open);
    $$('.fn-blk[data-blk-id="' + CSS.escape(k) + '"]').forEach(function (b) { b.classList.toggle('is-open', i < 0); $('.fn-blk-h', b).setAttribute('aria-expanded', String(i < 0)); });
  }
  function applySideCollapsed() {
    var c = !!st.sideCollapsed, btn = $('#sl-side-toggle');
    document.body.classList.toggle('fn-side-collapsed', c);
    btn.setAttribute('aria-expanded', String(!c));
    btn.title = c ? 'Mostrar séries e fichários' : 'Recolher barra lateral';
    btn.innerHTML = (c ? '▸' : '◂') + '<span>' + (c ? 'Séries' : 'Recolher') + '</span>';
  }
  function openDrawer() {
    var ov = $('#sl-overlay'); ov.hidden = false; ov.classList.add('is-drawer');
    ov.innerHTML = '<div class="fn-drawer" role="dialog" aria-modal="true" aria-label="Séries e fichários"><div class="fn-sheet-h"><h3>Sleeves</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + sideHtml() + '</div></div>';
    document.body.style.overflow = 'hidden';
  }

  // ── topo e destaque ──
  function setTopBtn(ico, code, name) { $('#sl-setbtn-ico').innerHTML = ico; $('#sl-setbtn-code').textContent = code; $('#sl-setbtn-name').textContent = name; }
  function heroStats(p, unit) {
    return '<div class="fn-progress" role="progressbar" aria-valuenow="' + p.pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + p.pct + '%"></i></div>' +
      '<div class="fn-stats"><span class="is-active-metric"><b>' + p.have + '</b>/' + p.total + ' ' + unit + '</span>' +
      (!p.total ? '' : p.have >= p.total ? '<span><b style="color:var(--teal)">Completa!</b></span>' : '<span><b>' + (p.total - p.have) + '</b> faltando</span>') +
      (p.units > p.have ? '<span><b>' + p.units + '</b> unidades no total</span>' : '') + '</div>';
  }
  function renderHero() {
    var k = viewKind(), h = '';
    if (k === 'home') {
      // igual aos Fichários: a tela inicial não tem cartão de destaque
      setTopBtn(I('home', 22), 'Sleeves', 'Meus fichários');
    } else if (k === 'all') {
      var p = prog(approvedList);
      h = '<div class="fn-hero-top"><div><h1>Todas as sleeves</h1><p class="fn-hero-sub">Catálogo completo · ' + approvedList.length + ' sleeves · ' + Object.keys(seriesMap).length + ' séries</p></div>' +
        (loggedIn() ? '<div class="fn-hero-right"><div class="fn-pct">' + p.pct + '<small>%</small></div></div>' : '') + '</div>' + (loggedIn() ? heroStats(p, 'sleeves') : '') +
        '<div class="fn-hero-links"><a href="#" data-act="suggest">' + I('plus', 14) + ' Sugerir sleeve</a></div>';
      setTopBtn(I('box', 22), 'Sleeves', 'Todas as sleeves');
    } else if (k === 'series') {
      var m = curSeries();
      if (!m) { h = '<div class="fn-hero-top"><div><h1>Série não encontrada</h1><p class="fn-hero-sub">' + (loaded ? 'Escolha outra série na lista.' : 'Carregando…') + '</p></div></div>'; }
      else {
        var ps = prog(m.list), g = GROUPS.filter(function (x) { return x.id === m.group; })[0];
        var regs = REGIONS.concat(Object.keys(m.regions)).filter(function (r, i, a) { return m.regions[r] && a.indexOf(r) === i; });
        h = '<div class="fn-hero-top"><div><h1>' + esc(m.name) + '</h1><p class="fn-hero-sub">' + esc(g.title) + (yearsTxt(m) ? ' · ' + yearsTxt(m) : '') + ' · ' + plural(m.list.length, 'sleeve') + ' · ' + esc(regs.join(', ')) + '</p></div>' +
          (loggedIn() ? '<div class="fn-hero-right"><div class="fn-pct">' + ps.pct + '<small>%</small></div></div>' : '') + '</div>' + (loggedIn() ? heroStats(ps, 'sleeves') : '') +
          '<div class="fn-hero-links"><a href="#" data-act="follow" aria-pressed="' + !!goals[m.name] + '">' + I('star', 14) + ' ' + (goals[m.name] ? 'Seguindo esta série' : 'Seguir série') + '</a><a href="#" data-act="suggest">' + I('plus', 14) + ' Sugerir sleeve</a></div>';
      }
      setTopBtn(I(g ? g.ico : 'layers', 22), g ? g.title : 'Série', m ? m.name : '—');
    } else {
      var b = curBinder();
      if (!b) { h = '<div class="fn-hero-top"><div><h1>Fichário</h1><p class="fn-hero-sub">' + (mineLoaded ? 'Este fichário não existe mais ou é de outra conta.' : 'Carregando os seus fichários…') + '</p></div></div>'; setTopBtn(I('book', 22), 'Fichário', '—'); }
      else {
        var pb = prog(binderList(b));
        h = '<div class="fn-hero-top"><div><h1><span class="h-ico"' + (b.color ? ' style="color:' + b.color + '"' : '') + '>' + I('book', 26) + '</span>' + esc(b.name) + '</h1><p class="fn-hero-sub">Fichário personalizado · ' + plural(pb.total, 'sleeve') + '</p></div>' +
          '<div class="fn-hero-right"><div class="fn-pct">' + pb.pct + '<small>%</small></div></div></div>' +
          (pb.total ? heroStats(pb, 'sleeves') : '<div class="fn-stats"><span>Este fichário ainda não tem sleeves. Use “Adicionar sleeves” ou o botão “Guardar em fichário” de qualquer sleeve.</span></div>') +
          '<div class="fn-hero-links"><a href="#" data-act="badd">' + I(pb.total ? 'pencil' : 'plus', 14) + ' ' + (pb.total ? 'Editar sleeves' : 'Adicionar sleeves') + '</a><a href="#" data-act="bedit">' + I('settings', 14) + ' Editar fichário</a></div>';
        setTopBtn(I('book', 22), 'Personalizado', b.name);
      }
    }
    $('#sl-hero').innerHTML = h;
  }

  // ── barra de filtros ──
  function opts(sel, vals, label, cur) {
    $(sel).innerHTML = '<option value="">' + label + '</option>' + vals.map(function (v) { return '<option value="' + esc(v) + '"' + (String(v) === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
  }
  function renderControls() {
    var k = viewKind(), bar = $('#sl-bar');
    bar.hidden = k === 'home';
    if (bar.hidden) return;
    var base = baseList(), uniq = function (key) { var m = {}; base.forEach(function (s) { if (s[key] != null && s[key] !== '') m[s[key]] = 1; }); return Object.keys(m); };
    var regs = REGIONS.filter(function (r) { return uniq('region').indexOf(r) >= 0; }), cats = CATS.filter(function (c) { return uniq('category').indexOf(c) >= 0; }), years = uniq('year').sort(function (a, b) { return b - a; });
    opts('#sl-region', regs, 'Todas', st.region); $('#sl-region-w').hidden = regs.length < 2;
    opts('#sl-cat', cats, 'Todas', st.cat); $('#sl-cat-w').hidden = cats.length < 2;
    opts('#sl-year', years, 'Todos', st.year); $('#sl-year-w').hidden = years.length < 2;
    var so = [['new', 'Mais novas'], ['old', 'Mais antigas'], ['name', 'Nome']];
    if (k === 'binder') so.unshift(['binder', 'Ordem do fichário']);
    $('#sl-sort').innerHTML = so.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === st.sort ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    $$('[data-status]', bar).forEach(function (b) { b.classList.toggle('is-on', b.dataset.status === st.status); });
    $$('#sl-mode button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.mode === st.mode); });
    $('#sl-cols-grp').hidden = st.mode !== 'grid';
    $('#sl-cols-val').textContent = st.cols;
    var q = $('#sl-quick'); q.classList.toggle('is-on', !!st.quick); q.setAttribute('aria-pressed', String(!!st.quick));
  }

  // ── corpo ──
  function img(s) { return '<img loading="lazy" decoding="async" draggable="false" referrerpolicy="no-referrer" alt="" data-fb="' + esc(s.name) + '" src="' + esc(s.image_url) + '">'; }
  function cardHtml(s) {
    var on = !!owned[s.id];
    return '<div class="fn-card sl-card is-' + (on ? 'have' : 'miss') + '"><button type="button" class="fn-img" data-open="' + esc(s.id) + '" aria-label="' + esc(s.name) + (on ? ' (coletada)' : ' (faltando)') + '">' + img(s) + '<span class="fn-tick">✓</span>' + qtyBadge(s.id) + '</button>' +
      '<div class="sl-cap"><b title="' + esc(s.name) + '">' + esc(s.name) + '</b><small>' + (viewKind() === 'series' ? '' : esc(s.series) + ' · ') + (s.year || '') + (s.year ? ' · ' : '') + esc(s.region) + '</small></div>' +
      '<button type="button" class="sl-own" data-own="' + esc(s.id) + '" aria-pressed="' + on + '">' + (on ? '✓ Tenho' + (owned[s.id] > 1 ? ' ×' + owned[s.id] : '') : 'Marcar') + '</button></div>';
  }
  function emptyMsg() {
    if (!loaded) return '<div class="fn-empty">Carregando…</div>';
    var k = viewKind();
    if (k === 'binder' && curBinder() && !binderList(curBinder()).length) return '<div class="fn-empty">Este fichário ainda está vazio.<br><br><button type="button" class="fn-chip is-on" data-act="badd">+ Adicionar sleeves</button></div>';
    return '<div class="fn-empty">Nenhuma sleeve com esses filtros.</div>';
  }
  function renderGrid(list) {
    if (!list.length) return emptyMsg();
    var more = list.length > st.limit;
    return '<div class="sl-count">' + plural(list.length, 'sleeve') + '</div><div class="fn-grid sl-grid" style="--cols:' + st.cols + '">' + list.slice(0, st.limit).map(cardHtml).join('') + '</div>' +
      (more ? '<div class="fn-more"><button class="fn-chip" type="button" data-act="more">Mostrar mais (' + (list.length - st.limit) + ')</button></div>' : '');
  }
  function pocketCfg() { return POCKETS.filter(function (p) { return p.id === String(st.pocket); })[0] || POCKETS[1]; }
  function renderBinderView(list) {
    var P = pocketCfg(), per = P.per, isB = viewKind() === 'binder' && !!curBinder();
    if (!list.length && !isB) return emptyMsg();
    var pages = Math.max(1, Math.ceil((list.length + (isB ? 1 : 0)) / per)), two = innerWidth >= 700, step = two ? 2 : 1;
    if (st.bpage >= pages) st.bpage = Math.max(0, pages - 1);
    st.bpage -= st.bpage % step;
    var p0 = st.bpage;
    function page(i) {
      if (i >= pages) return '<div></div>';
      var chunk = list.slice(i * per, i * per + per), cells = [];
      for (var j = 0; j < per; j++) {
        var s = chunk[j];
        if (s) {
          var on = !!owned[s.id];
          cells.push('<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" data-open="' + esc(s.id) + '" aria-label="' + esc(s.name) + (on ? ' (coletada)' : ' (faltando)') + '">' + img(s) +
            '<span class="fn-slotn">' + (i * per + j + 1) + '</span><span class="fn-tick">✓</span>' + qtyBadge(s.id) + '</button>');
        } else if (isB) {
          cells.push('<button type="button" class="fn-pocket is-empty" data-act="badd" aria-label="Adicionar sleeve"><span class="fn-slotn">' + (i * per + j + 1) + '</span><span aria-hidden="true">+</span></button>');
        } else cells.push('<div class="fn-pocket is-empty is-placeholder" aria-hidden="true"><span class="fn-slotn">' + (i * per + j + 1) + '</span></div>');
      }
      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + P.cols + '">' + cells.join('') + '</div></div>';
    }
    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= pages ? '–' + (p0 + 2) : '') + ' de ' + pages : 'Página ' + (p0 + 1) + ' de ' + pages;
    return '<div class="fn-binder-nav"><button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button><span class="fn-binder-pg">' + lbl + '</span>' +
      '<button type="button" data-bnav="1"' + (p0 + step >= pages ? ' disabled' : '') + '>Próxima ›</button>' +
      '<div class="fn-seg fn-seg-soft" role="group" aria-label="Bolsos por página">' + POCKETS.map(function (p) { return '<button type="button" data-pocket="' + p.id + '" class="' + (p.id === P.id ? 'is-on' : '') + '">' + p.label + '</button>'; }).join('') + '</div></div>' +
      '<div class="fn-spread" style="--pr:' + Math.ceil(per / P.cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }

  // tela inicial
  function homeTile(go, ico, title, sub, p, b, act) {
    return '<button type="button" class="fn-hcard' + bCls(b) + '"' + bColors(b) + (act ? ' data-act="' + act + '"' : ' data-go="' + esc(go) + '"') + '><span class="em">' + ico + '</span><span class="tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' +
      (p ? '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span><div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</button>';
  }
  function seriesTile(n) {
    var m = seriesMap[n], p = prog(m.list), g = GROUPS.filter(function (x) { return x.id === m.group; })[0];
    return homeTile('s:' + n, I(g.ico, 24), n, p.have + '/' + p.total + ' sleeves' + (yearsTxt(m) ? ' · ' + yearsTxt(m) : ''), p);
  }
  function renderHome() {
    if (!loaded) return '<div class="fn-empty">Carregando o catálogo…</div>';
    var out = '';
    if (!loggedIn()) {
      out += '<div class="fn-empty">Entre no MyDeck para marcar as suas sleeves, seguir séries e montar fichários. <a href="./">Entrar</a></div>';
    } else {
      var bs = binders.map(function (b) { return { b: b, p: prog(binderList(b)) }; });
      bs.sort(st.homeSort === 'name' ? function (x, y) { return byName(x.b.name, y.b.name); }
        : st.homeSort === 'progress' ? function (x, y) { return (y.p.pct - x.p.pct) || byName(x.b.name, y.b.name); }
          : function (x, y) { return String(y.b.created_at).localeCompare(String(x.b.created_at)); });
      out += '<div class="sl-home-head"><h2 class="fn-home-h">Personalizados</h2><label class="sl-home-sort">Ordenar:<select id="sl-home-sort" aria-label="Ordenar fichários">' +
        [['new', 'Mais recentes'], ['progress', 'Maior progresso'], ['name', 'Nome (A–Z)']].map(function (o) { return '<option value="' + o[0] + '"' + (st.homeSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>';
      out += '<div class="fn-home-grid">' + bs.map(function (x) { return homeTile('b:' + x.b.id, I('book', 24), x.b.name, plural(x.p.total, 'sleeve') + ' · Fichário personalizado', x.p, x.b); }).join('') +
        '<button type="button" class="fn-hcard is-hint sl-hint" data-act="bnew"><span class="em">' + I('plus', 24) + '</span><span class="tx"><b>Novo fichário</b><small>Junte sleeves de qualquer série, do jeito que quiser.</small></span></button></div>';
      var gl = Object.keys(goals).filter(function (n) { return seriesMap[n]; }).sort(byName);
      if (gl.length) out += '<h2 class="fn-home-h">Séries que sigo</h2><div class="fn-home-grid">' + gl.map(seriesTile).join('') + '</div>';
    }
    var started = Object.keys(seriesMap).filter(function (n) { return !goals[n] && prog(seriesMap[n].list).have > 0; })
      .sort(function (a, b) { return prog(seriesMap[b].list).pct - prog(seriesMap[a].list).pct; }).slice(0, 9);
    if (started.length) out += '<h2 class="fn-home-h">Séries em andamento</h2><div class="fn-home-grid">' + started.map(seriesTile).join('') + '</div>';
    out += pendingHtml();
    return out;
  }
  function pendingHtml() {
    var list = all.filter(function (s) { return s.status === 'pending' && (admin || (loggedIn() && s.submitted_by === uid())); });
    if (!list.length) return '';
    return '<section class="sl-pending"><h3>' + (admin ? 'Sugestões para aprovar (' : 'Suas sugestões esperando aprovação (') + list.length + ')</h3><div class="fn-grid sl-grid" style="--cols:' + Math.min(st.cols, 6) + '">' +
      list.map(function (s) {
        return '<div class="fn-card sl-card"><button type="button" class="fn-img" data-zoom="' + esc(s.id) + '" aria-label="Ampliar ' + esc(s.name) + '">' + img(s) + '</button>' +
          '<div class="sl-cap"><b>' + esc(s.name) + '</b><small>' + esc(s.series) + (s.year ? ' · ' + s.year : '') + ' · ' + esc(s.region) + ' · ' + esc(s.category) + '</small></div>' +
          '<div class="sl-row">' + (admin ? '<button type="button" class="fn-chip is-on" data-approve="' + esc(s.id) + '">Aprovar</button>' : '') + '<button type="button" class="fn-chip" data-reject="' + esc(s.id) + '">' + (admin ? 'Recusar' : 'Cancelar') + '</button></div></div>';
      }).join('') + '</div></section>';
  }
  function renderBody() {
    var body = $('#sl-body');
    if (isHome()) { body.innerHTML = renderHome(); return; }
    var list = viewList();
    body.innerHTML = st.mode === 'binder' ? renderBinderView(list) : renderGrid(list);
  }
  function renderAll() { renderHero(); renderControls(); renderBody(); renderSide(); }

  // ── janelas ──
  function sheet(title, html, cls) {
    var ov = $('#sl-overlay'); ov.classList.remove('is-drawer');
    ov.innerHTML = '<div class="fn-sheet' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="fn-sheet-h"><h3>' + esc(title) + '</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + html + '</div></div>';
    ov.hidden = false; document.body.style.overflow = 'hidden';
  }
  function closeSheet() { var ov = $('#sl-overlay'); ov.hidden = true; ov.innerHTML = ''; ov.classList.remove('is-drawer'); document.body.style.overflow = ''; detailId = null; }

  // detalhe da sleeve
  var detailId = null;
  function openDetail(id) {
    var s = byId[id]; if (!s) return;
    detailId = id;
    var on = !!owned[id], qty = owned[id] || 0, cb = curBinder(), inCur = !!(cb && (cb.sleeve_ids || []).indexOf(id) >= 0);
    var others = binders.filter(function (b) { return b !== cb || !inCur; });
    sheet(s.name, '<div class="sl-detail"><button type="button" class="sl-zoombtn" data-bigimg="' + esc(id) + '" aria-label="Ampliar imagem" title="Ampliar">' +
      '<img class="sl-big" referrerpolicy="no-referrer" alt="' + esc(s.name) + '" src="' + esc(s.image_url) + '"><span class="sl-zoomhint">' + (I('maximize', 14) || '⤢') + '</span></button>' +
      '<div class="sl-dinfo"><div class="sl-note"><a href="#" data-go="s:' + esc(s.series) + '">' + esc(s.series) + '</a>' + (s.year ? ' · ' + s.year : '') + ' · ' + esc(s.region) + ' · ' + esc(s.category) + '</div>' +
      (on ? '<div class="sl-ownrow"><button type="button" class="sl-own sl-own-big" data-own="' + esc(id) + '" aria-pressed="true" title="Toque para desmarcar">✓ Eu tenho</button>' +
        '<div class="fn-step sl-qtystep" role="group" aria-label="Quantidade"><button type="button" data-qty="-1" aria-label="Diminuir quantidade">–</button><span aria-live="polite">' + qty + '</span><button type="button" data-qty="1" aria-label="Aumentar quantidade">+</button></div></div>' +
        '<div class="sl-note">' + (qty === 1 ? '1 unidade' : qty + ' unidades') + ' na sua coleção.</div>'
        : '<button type="button" class="sl-own sl-own-big" data-own="' + esc(id) + '" aria-pressed="false">Marcar como minha</button>') +
      (inCur ? '<button type="button" class="fn-chip sl-danger sl-rmcur" data-bput="' + esc(cb.id) + '">' + (I('trash', 14) || '') + ' Remover deste fichário</button>' : '') +
      (loggedIn() ? '<div class="sl-dsec"><b>' + (inCur ? 'Guardar também em' : 'Guardar em fichário') + '</b><div class="sl-row">' + others.map(function (b) {
        var inThis = (b.sleeve_ids || []).indexOf(id) >= 0;
        return '<button type="button" class="fn-chip' + (inThis ? ' is-on' : '') + '" data-bput="' + esc(b.id) + '" aria-pressed="' + inThis + '">' + (inThis ? '✓ ' : '+ ') + esc(b.name) + '</button>';
      }).join('') + '<button type="button" class="fn-chip" data-act="bnew" data-with="' + esc(id) + '">+ Novo fichário</button></div></div>' : '') +
      '</div></div>', 'sl-dsheet');
  }
  function bigImage(id) {
    var s = byId[id]; if (!s) return;
    var z = document.createElement('div'); z.id = 'sl-zoom'; z.tabIndex = -1; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', 'Imagem ampliada de ' + s.name);
    z.innerHTML = '<img referrerpolicy="no-referrer" alt="' + esc(s.name) + '" src="' + esc(s.image_url) + '"><button type="button" class="fn-x" aria-label="Fechar">×</button>';
    z.addEventListener('click', function () { z.remove(); });
    document.body.appendChild(z); z.focus();
  }
  function zoom(id) {
    var s = byId[id]; if (!s) return;
    sheet(s.name, '<img class="sl-big" referrerpolicy="no-referrer" alt="' + esc(s.name) + '" src="' + esc(s.image_url) + '"><div class="sl-note">' + esc(s.series) + (s.year ? ' · ' + s.year : '') + ' · ' + esc(s.region) + ' · ' + esc(s.category) + '</div>');
  }

  // fichários personalizados
  function colorPicker(cur) {
    return '<div class="sl-colors" role="radiogroup" aria-label="Cor do fichário"><button type="button" class="sl-color sl-color-none' + (!cur ? ' is-on' : '') + '" data-color="" aria-label="Sem cor" aria-checked="' + !cur + '" role="radio">×</button>' +
      COLORS.map(function (c) { return '<button type="button" class="sl-color' + (cur === c ? ' is-on' : '') + '" data-color="' + c + '" style="background:' + c + '" aria-label="Cor ' + c + '" aria-checked="' + (cur === c) + '" role="radio"></button>'; }).join('') + '</div>';
  }
  function openBinderForm(b, withId) {
    if (!loggedIn()) { toast('Entre no MyDeck para montar fichários.'); return; }
    var color = b ? b.color || '' : '';
    sheet(b ? 'Editar fichário' : 'Novo fichário', '<form class="sl-form" id="sl-bform" autocomplete="off">' +
      '<label>Nome<input name="name" required maxlength="60" value="' + esc(b ? b.name : '') + '" placeholder="Ex.: Minhas Eevee, Pokémon Center 2024…"></label>' +
      '<label>Cor</label>' + colorPicker(color) +
      '<div class="sl-row"><button type="submit" class="fn-chip is-on">' + (b ? 'Salvar' : 'Criar fichário') + '</button>' + (b ? '<button type="button" class="fn-chip sl-danger" data-act="bdel">Apagar fichário</button>' : '') + '</div></form>');
    var form = $('#sl-bform');
    form.addEventListener('click', function (e) {
      var c = e.target.closest('[data-color]'); if (!c) return;
      color = c.dataset.color; $$('.sl-color', form).forEach(function (x) { var on = x === c; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', String(on)); });
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var name = form.name.value.trim(); if (!name) return;
      var btn = $('button[type=submit]', form); btn.disabled = true;
      var r = b ? await sbClient.from('sleeve_binders').update({ name: name, color: color || null, updated_at: new Date().toISOString() }).eq('id', b.id).select('*')
        : await sbClient.from('sleeve_binders').insert({ user_id: uid(), name: name, color: color || null, sleeve_ids: withId ? [withId] : [] }).select('*');
      btn.disabled = false;
      if (r.error || !r.data || !r.data[0]) { console.error('[sleeves]', r.error); toast(/Limite/.test((r.error && r.error.message) || '') ? 'Você chegou ao limite de 100 fichários.' : 'Não foi possível salvar o fichário.'); return; }
      if (b) { Object.assign(b, r.data[0]); toast('Fichário salvo.'); closeSheet(); renderAll(); }
      else { binders.push(r.data[0]); toast(withId ? 'Fichário criado com esta sleeve.' : 'Fichário criado. Agora escolha as sleeves.'); go('b:' + r.data[0].id); if (!withId) openPicker(); }
    });
    setTimeout(function () { form.name.focus(); }, 50);
  }
  async function deleteBinder(b) {
    if (!confirm('Apagar o fichário “' + b.name + '”? As sleeves continuam marcadas na sua coleção.')) return;
    var r = await sbClient.from('sleeve_binders').delete().eq('id', b.id).select('id');
    if (r.error || !r.data || !r.data.length) { toast('Não foi possível apagar.'); return; }
    binders = binders.filter(function (x) { return x !== b; }); toast('Fichário apagado.'); go('home');
  }
  async function saveIds(b, ids, msg) {
    var old = b.sleeve_ids; b.sleeve_ids = ids; renderAll();
    var r = await sbClient.from('sleeve_binders').update({ sleeve_ids: ids, updated_at: new Date().toISOString() }).eq('id', b.id).select('id');
    if (r.error || !r.data || !r.data.length) { console.error('[sleeves]', r.error); b.sleeve_ids = old; renderAll(); toast('Não foi possível salvar o fichário.'); return false; }
    if (msg) toast(msg); return true;
  }
  async function toggleInBinder(bid, id) {
    var b = binderOf(bid); if (!b) return;
    var ids = (b.sleeve_ids || []).slice(), i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    var ok = await saveIds(b, ids, i >= 0 ? 'Removida de “' + b.name + '”.' : 'Guardada em “' + b.name + '”.');
    if (ok && detailId === id) openDetail(id);
  }
  // escolher sleeves para o fichário aberto
  var pick = null;
  function openPicker() {
    var b = curBinder(); if (!b) return;
    pick = { b: b, sel: (b.sleeve_ids || []).slice(), q: '', series: '', onlyMine: false, limit: STEP };
    sheet((b.sleeve_ids && b.sleeve_ids.length ? 'Editar sleeves de “' : 'Adicionar sleeves a “') + b.name + '”', '<div class="sl-pick-bar"><input class="fn-tsearch" id="sl-pq" type="search" placeholder="Buscar sleeve…" autocomplete="off" aria-label="Buscar sleeve">' +
      '<select id="sl-ps" aria-label="Série"><option value="">Todas as séries</option>' + Object.keys(seriesMap).sort(byName).map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select>' +
      '<label class="sl-check"><input type="checkbox" id="sl-pm"> Só as que eu tenho</label></div><div id="sl-plist"></div>' +
      '<div class="sl-pick-foot"><span id="sl-pcount"></span><button type="button" class="fn-chip is-on" data-act="psave">Salvar</button></div>', 'sl-psheet');
    var qT;
    $('#sl-pq').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { pick.q = e.target.value; pick.limit = STEP; renderPicker(); }, 180); });
    $('#sl-ps').addEventListener('change', function (e) { pick.series = e.target.value; pick.limit = STEP; renderPicker(); });
    $('#sl-pm').addEventListener('change', function (e) { pick.onlyMine = e.target.checked; pick.limit = STEP; renderPicker(); });
    renderPicker();
  }
  function renderPicker() {
    var words = norm(pick.q).split(/\s+/).filter(Boolean);
    var list = approvedList.filter(function (s) {
      if (pick.series && s.series !== pick.series) return false;
      if (pick.onlyMine && !owned[s.id]) return false;
      if (words.length) { var t = norm(s.name + ' ' + s.series); for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false; }
      return true;
    }).sort(function (a, b) { return ((b.year || 0) - (a.year || 0)) || byName(a.name, b.name); });
    $('#sl-plist').innerHTML = (list.length ? '<div class="sl-pgrid">' + list.slice(0, pick.limit).map(function (s) {
      var on = pick.sel.indexOf(s.id) >= 0;
      return '<button type="button" class="sl-pitem' + (on ? ' is-on' : '') + '" data-psel="' + esc(s.id) + '" aria-pressed="' + on + '" title="' + esc(s.name) + '">' + img(s) + '<span class="fn-tick">✓</span><small>' + esc(s.name) + '</small></button>';
    }).join('') + '</div>' : '<div class="fn-empty">Nenhuma sleeve encontrada.</div>') +
      (list.length > pick.limit ? '<div class="fn-more"><button type="button" class="fn-chip" data-act="pmore">Mostrar mais (' + (list.length - pick.limit) + ')</button></div>' : '');
    $('#sl-pcount').textContent = plural(pick.sel.length, 'sleeve selecionada', 'sleeves selecionadas');
  }

  // sugerir sleeve
  function suggest() {
    if (!loggedIn()) { toast('Entre no MyDeck para sugerir sleeves.'); return; }
    var m = curSeries();
    sheet('Sugerir sleeve', '<form class="sl-form" id="sl-form" autocomplete="off">' +
      '<label>Nome<input name="name" required minlength="2" maxlength="120"></label>' +
      '<label>Série<input name="series" required maxlength="80" list="sl-series-dl" value="' + esc(m ? m.name : '') + '"></label><datalist id="sl-series-dl">' + Object.keys(seriesMap).sort(byName).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<label>Região<select name="region">' + REGIONS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Categoria<select name="category">' + CATS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Ano (opcional)<input name="year" type="number" min="1996" max="2100" inputmode="numeric"></label>' +
      '<label>Foto da sleeve (do seu aparelho)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label>ou endereço da imagem (https://…)<input name="image_url" type="url" pattern="https://.+" maxlength="500"></label>' +
      '<img class="sl-prev" id="sl-prev" alt="" hidden referrerpolicy="no-referrer">' +
      '<div class="sl-note">Use só imagens que você tem direito de usar (suas próprias fotos, por exemplo). A foto é reduzida antes do envio. A sugestão só aparece para todos depois que um administrador aprovar.</div>' +
      '<div class="sl-row"><button type="submit" class="fn-chip is-on" id="sl-send">Enviar sugestão</button></div></form>');
    var inp = $('#sl-form [name=image_url]'), fi = $('#sl-form [name=file]'), pv = $('#sl-prev'), prevUrl = '';
    inp.addEventListener('change', function () { pv.hidden = !/^https:\/\//i.test(inp.value); pv.src = pv.hidden ? '' : inp.value; });
    fi.addEventListener('change', function () {
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      var file = fi.files[0]; prevUrl = file ? URL.createObjectURL(file) : '';
      pv.hidden = !file; pv.src = prevUrl;
    });
    $('#sl-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(e.target), btn = $('#sl-send'), file = fi.files[0], path = '';
      var typed = String(d.get('image_url')).trim();
      if (!file && !/^https:\/\/\S{4,}$/i.test(typed)) { toast('Envie uma foto ou informe o endereço da imagem.'); return; }
      btn.disabled = true;
      var imageUrl = typed;
      if (file) {
        btn.textContent = 'Enviando…';
        try {
          var blob = await shrink(file);
          path = uid() + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + (blob.type === 'image/webp' ? '.webp' : '.jpg');
          var up = await sbClient.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
          if (up.error) throw up.error;
          imageUrl = sbClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        } catch (err) {
          console.error('[sleeves]', err); btn.disabled = false; btn.textContent = 'Enviar sugestão';
          toast(/bucket|not found|policy|row-level/i.test((err && err.message) || '') ? 'O banco ainda não está pronto para envio de fotos (rode o SQL sleeves).' : 'Não foi possível enviar a foto. Use JPEG, PNG ou WEBP.');
          return;
        }
      }
      var row = { name: String(d.get('name')).trim(), series: String(d.get('series')).trim(), region: d.get('region'), category: d.get('category'),
        year: d.get('year') ? +d.get('year') : null, image_url: imageUrl, submitted_by: uid(), status: admin ? 'approved' : 'pending' };
      var r = await sbClient.from('sleeves').insert(row).select('*');
      btn.disabled = false; btn.textContent = 'Enviar sugestão';
      if (r.error || !r.data || !r.data[0]) {
        if (path) removeFile(imageUrl); toast(/20 sugest/.test((r.error && r.error.message) || '') ? 'Você já tem 20 sugestões esperando aprovação.' : 'Não foi possível enviar. Confira os campos.'); console.error('[sleeves]', r.error); return;
      }
      all.unshift(r.data[0]); buildIndex(); closeSheet(); toast(admin ? 'Sleeve adicionada ao catálogo.' : 'Sugestão enviada. Obrigado! Ela aparece depois da aprovação.'); renderAll();
    });
  }

  // imagens enviadas
  var BUCKET = 'sleeves', MAXSIDE = 900;
  function shrink(file) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var k = Math.min(1, MAXSIDE / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (w) {
          if (w && w.type === 'image/webp') return ok(w);
          c.toBlob(function (j) { j ? ok(j) : no(new Error('imagem inválida')); }, 'image/jpeg', 0.88);
        }, 'image/webp', 0.85);
      };
      im.onerror = function () { URL.revokeObjectURL(url); no(new Error('imagem inválida')); };
      im.src = url;
    });
  }
  function removeFile(url) {
    var m = /\/storage\/v1\/object\/public\/sleeves\/(.+)$/.exec(String(url || ''));
    if (m) sbClient.storage.from(BUCKET).remove([decodeURIComponent(m[1])]).then(function () { }, function () { });
  }

  // ── ações ──
  async function toggleOwn(id) {
    if (!loggedIn()) { toast('Entre no MyDeck para marcar as suas sleeves.'); return; }
    var had = !!owned[id];
    if (had) delete owned[id]; else owned[id] = 1;
    renderAll(); if (detailId === id) openDetail(id);
    var r = had ? await sbClient.from('user_sleeves').delete().eq('user_id', uid()).eq('sleeve_id', id)
      : await sbClient.from('user_sleeves').insert({ user_id: uid(), sleeve_id: id, qty: 1 });
    if (r.error) { if (had) owned[id] = 1; else delete owned[id]; renderAll(); if (detailId === id) openDetail(id); toast('Não foi possível salvar. Tente de novo.'); }
  }
  var qtyT = {};
  function setQty(id, n) {
    if (!id || !owned[id]) return;
    if (n < 1) { toggleOwn(id); return; }
    n = Math.min(999, n); owned[id] = n;
    renderAll(); openDetail(id);
    clearTimeout(qtyT[id]); // espera os toques seguidos antes de gravar
    qtyT[id] = setTimeout(async function () {
      var r = await sbClient.from('user_sleeves').update({ qty: owned[id] }).eq('user_id', uid()).eq('sleeve_id', id).select('sleeve_id');
      if (r.error || !r.data || !r.data.length) { console.error('[sleeves]', r.error); toast('Não foi possível salvar a quantidade.'); }
    }, 500);
  }
  async function setGoal(name, on) {
    if (!loggedIn()) { toast('Entre no MyDeck para seguir séries.'); return; }
    if (on) goals[name] = 1; else delete goals[name];
    renderAll();
    var r = on ? await sbClient.from('sleeve_goals').insert({ user_id: uid(), series: name })
      : await sbClient.from('sleeve_goals').delete().eq('user_id', uid()).eq('series', name);
    if (r.error) { if (on) delete goals[name]; else goals[name] = 1; renderAll(); toast('Não foi possível salvar.'); }
    else toast(on ? 'Você está seguindo “' + name + '”.' : 'Você deixou de seguir “' + name + '”.');
  }
  async function moderate(id, ok) {
    var s = byId[id]; if (!s) return;
    if (!ok && !confirm('Remover “' + s.name + '”?')) return;
    var r = ok ? await sbClient.from('sleeves').update({ status: 'approved' }).eq('id', id).select('id')
      : await sbClient.from('sleeves').delete().eq('id', id).select('id');
    if (r.error || !r.data || !r.data.length) { toast('Não foi possível concluir.'); return; }
    if (ok) s.status = 'approved'; else { all = all.filter(function (x) { return x.id !== id; }); removeFile(s.image_url); }
    buildIndex(); closeSheet(); renderAll();
  }
  function showBanner(html) { var b = $('#sl-banner'); b.innerHTML = html; b.hidden = !html; }

  // ── eventos ──
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-go],[data-act],[data-open],[data-own],[data-zoom],[data-close],[data-blk],[data-status],[data-mode],[data-pocket],[data-bnav],[data-bput],[data-psel],[data-approve],[data-reject],[data-qty],[data-bigimg]');
      if (!t) { if (e.target.id === 'sl-overlay') closeSheet(); return; }
      var d = t.dataset;
      if (t.tagName === 'A') e.preventDefault();
      if (d.close != null) closeSheet();
      else if (d.go) go(d.go);
      else if (d.blk) toggleBlock(d.blk);
      else if (d.open) { if (st.quick) toggleOwn(d.open); else openDetail(d.open); }
      else if (d.own) toggleOwn(d.own);
      else if (d.zoom) zoom(d.zoom);
      else if (d.status) { st.status = d.status; st.limit = STEP; st.bpage = 0; renderControls(); renderBody(); }
      else if (d.mode) { st.mode = d.mode; LS.set('mode', st.mode); renderControls(); renderBody(); }
      else if (d.pocket) { st.pocket = d.pocket; LS.set('pocket', st.pocket); st.bpage = 0; renderBody(); }
      else if (d.bnav) { st.bpage = Math.max(0, st.bpage + (+d.bnav) * (innerWidth >= 700 ? 2 : 1)); renderBody(); }
      else if (d.bput) toggleInBinder(d.bput, detailId);
      else if (d.qty) setQty(detailId, (owned[detailId] || 0) + (+d.qty));
      else if (d.bigimg) bigImage(d.bigimg);
      else if (d.psel) { var i = pick.sel.indexOf(d.psel); if (i >= 0) pick.sel.splice(i, 1); else pick.sel.push(d.psel); t.classList.toggle('is-on', i < 0); t.setAttribute('aria-pressed', String(i < 0)); $('#sl-pcount').textContent = plural(pick.sel.length, 'sleeve selecionada', 'sleeves selecionadas'); }
      else if (d.approve) moderate(d.approve, true);
      else if (d.reject) moderate(d.reject, false);
      else if (d.act) act(d.act, t);
    });
    function act(a, t) {
      if (a === 'suggest') suggest();
      else if (a === 'follow') { var m = curSeries(); if (m) setGoal(m.name, !goals[m.name]); }
      else if (a === 'more') { st.limit += STEP; renderBody(); }
      else if (a === 'drawer') openDrawer();
      else if (a === 'sidetoggle') { st.sideCollapsed = !st.sideCollapsed; LS.set('sideCollapsed', st.sideCollapsed); applySideCollapsed(); }
      else if (a === 'bnew') openBinderForm(null, t.dataset.with || null);
      else if (a === 'bedit') { var b = curBinder(); if (b) openBinderForm(b); }
      else if (a === 'bdel') { var b2 = curBinder(); if (b2) deleteBinder(b2); }
      else if (a === 'badd') { if (!curBinder()) return; openPicker(); }
      else if (a === 'pmore') { pick.limit += STEP; renderPicker(); }
      else if (a === 'psave') {
        var b3 = pick.b, before = b3.sleeve_ids || [];
        // mantém a ordem antiga e acrescenta as novas no fim
        var ids = before.filter(function (id) { return pick.sel.indexOf(id) >= 0; }).concat(pick.sel.filter(function (id) { return before.indexOf(id) < 0; }));
        closeSheet(); saveIds(b3, ids, 'Fichário salvo · ' + plural(ids.length, 'sleeve') + '.');
      }
    }
    document.addEventListener('input', function (e) {
      if (e.target.classList.contains('fn-tsearch') && e.target.id !== 'sl-pq') applyTreeFilter(e.target.closest('.fn-side, .fn-drawer'));
    });
    document.addEventListener('change', function (e) {
      if (e.target.id === 'sl-home-sort') { st.homeSort = e.target.value; LS.set('homeSort', st.homeSort); renderBody(); }
    });
    var qT; $('#sl-q').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { st.q = e.target.value; st.limit = STEP; st.bpage = 0; renderBody(); }, 200); });
    [['region', '#sl-region'], ['cat', '#sl-cat'], ['year', '#sl-year'], ['sort', '#sl-sort']].forEach(function (p) {
      $(p[1]).addEventListener('change', function (e) { st[p[0]] = e.target.value; st.limit = STEP; st.bpage = 0; renderBody(); });
    });
    $('#sl-cols-minus').addEventListener('click', function () { st.cols = Math.max(2, st.cols - 1); LS.set('cols', st.cols); renderControls(); renderBody(); });
    $('#sl-cols-plus').addEventListener('click', function () { st.cols = Math.min(10, st.cols + 1); LS.set('cols', st.cols); renderControls(); renderBody(); });
    $('#sl-quick').addEventListener('click', function () { st.quick = !st.quick; LS.set('quick', st.quick); renderControls(); toast(st.quick ? 'Marcação rápida ligada: toque na sleeve para marcar ou desmarcar.' : 'Marcação rápida desligada.'); });
    $('#sl-theme').addEventListener('click', function () {
      var n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('mydeck-theme', n); } catch (e) { }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { var z = $('#sl-zoom'); if (z) { z.remove(); return; } closeSheet(); }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && st.mode === 'binder' && !isHome() && $('#sl-overlay').hidden && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        var b = $('[data-bnav="' + (e.key === 'ArrowLeft' ? '-1' : '1') + '"]'); if (b && !b.disabled) b.click();
      }
    });
    document.addEventListener('error', function (e) {
      var i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.fb) return;
      var s = document.createElement('span'); s.className = 'sl-ph'; s.textContent = i.dataset.fb; i.replaceWith(s);
    }, true);
    addEventListener('hashchange', function () { var v = fromHash(); if (v !== st.view) go(v, true); });
    var rT; addEventListener('resize', function () { clearTimeout(rT); rT = setTimeout(function () { if (st.mode === 'binder' && !isHome()) renderBody(); }, 200); });
  }

  function boot() {
    if (typeof sbClient === 'undefined' || !sbClient) return; // app.js já mostra a tela de erro de conexão
    bind();
    st.view = fromHash(); if (viewKind() === 'binder') st.sort = 'binder';
    renderAll();
    loadCatalog().then(function () { return loadMine(); }).then(renderAll);
    // o login chega de forma assíncrona
    setInterval(function () {
      var u = loggedIn() ? uid() : '';
      if (u === user) return; user = u;
      $('#sl-user').textContent = u && typeof currentUser !== 'undefined' && currentUser ? (currentUser.email || '').split('@')[0] : '';
      if (loaded) loadMine().then(renderAll);
    }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
