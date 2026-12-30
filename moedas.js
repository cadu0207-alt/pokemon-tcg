/* Página Moedas — no mesmo modelo (visual e funções) da página Fichários.
 * Barra lateral: Meus fichários (visão geral), Todas as moedas, Personalizados e as séries (como as coleções),
 * agrupadas em Eras, Séries temáticas e Torneios e eventos, cada uma com o seu progresso.
 * Dentro de uma série ou fichário: Grade, Fichário (páginas com bolsos), Tabela e Dashboard; modo Foco;
 * Ferramentas (marcar/desmarcar em lote, copiar lista); Organizar nos fichários personalizados.
 * Botão do topo e voltar do aparelho: um passo por vez (janela → foco → série/fichário → Meus fichários → MyDeck).
 * Tabelas: moedas, user_coins (com qty), coin_goals, coin_binders — ver sql/moedas_15dez2026.sql,
 * sql/coin_binders_16dez2026.sql e sql/user_coins_qty_16dez2026.sql. */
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
  var HOME_SORTS = [['new', 'Mais recentes'], ['old', 'Mais antigos'], ['progress', 'Maior progresso'], ['progress-asc', 'Menor progresso'], ['name', 'Nome (A–Z)'], ['name-desc', 'Nome (Z–A)'], ['size', 'Mais moedas'], ['size-asc', 'Menos moedas']];
  var STEP = 120;

  // ── utilidades ──
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function loggedIn() { try { return typeof uid === 'function' && !!uid(); } catch (e) { return false; } }
  function I(name, size) { return typeof MD_ICO === 'function' ? MD_ICO(name, { size: size || 18 }) : ''; }
  function plural(n, s, p) { return n + ' ' + (n === 1 ? s : (p || s + 's')); }
  function byName(a, b) { return a.localeCompare(b, 'pt-BR'); }
  // link compartilhado (?s=<token>): página só para ver, sem login, com a lista e as marcações do dono
  var SHARE_TOK = (function () { try { var t = new URLSearchParams(location.search).get('s'); return /^[0-9a-f]{32}$/.test(t || '') ? t : null; } catch (e) { return null; } })();
  var SHARE = null;
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('mo-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { if (SHARE_TOK) return; try { localStorage.setItem('mo-' + k, JSON.stringify(v)); } catch (e) { } }
  };
  var toastT;
  function toast(m) { var t = $('#sl-toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }

  // ── estado ──
  var all = [], owned = {}, mineOwned = {}, mineMeta = {}, shareMeta = {}, shareOwned = {}, goals = {}, binders = [], orders = {}, admin = false, loaded = false, mineLoaded = false, user = '';
  var mode0 = LS.get('mode', 'grid');
  var st = {
    view: 'home', q: '', status: 'all', cond: '', region: '', cat: '', year: '', sort: 'new', bpage: 0, limit: STEP,
    mode: ['grid', 'binder', 'table', 'dash'].indexOf(mode0) >= 0 ? mode0 : 'grid', cols: LS.get('cols', innerWidth < 700 ? 3 : 6), pocket: LS.get('pocket', '9'),
    quick: LS.get('quick', false), focus: LS.get('focus', false), open: LS.get('open', ['__b', 'eras']), sideCollapsed: LS.get('sideCollapsed', false),
    homeSort: LS.get('homeSort', 'new'), collapsed: LS.get('collapsed', {}), organize: false, picked: null
  };

  // ── dados ──
  async function loadCatalog() {
    var rows = [], from = 0, step = 1000;
    for (;;) {
      var r = await sbClient.from('coins').select('id,name,series,region,category,year,image_url,status,submitted_by,created_at,pokemon,tags').order('created_at', { ascending: false }).range(from, from + step - 1);
      if (r.error) {
        console.error('[moedas]', r.error);
        showBanner(/moedas|schema cache|does not exist/i.test(r.error.message || '') ? 'O banco ainda não tem as tabelas de moedas (rode o SQL moedas_15dez2026).' : 'Não foi possível carregar o catálogo de moedas. Recarregue a página.');
        return;
      }
      rows = rows.concat(r.data || []);
      if (!r.data || r.data.length < step) break;
      from += step;
    }
    all = rows; loaded = true; buildIndex();
  }
  async function loadMine() {
    owned = mineOwned = {}; mineMeta = {}; goals = {}; binders = []; orders = {}; admin = false; FAV_PH = null;
    if (!loggedIn()) { mineLoaded = true; return; }
    var res = await Promise.all([
      sbClient.from('user_coins').select('coin_id,qty,meta').eq('user_id', uid()),
      sbClient.from('coin_goals').select('series').eq('user_id', uid()),
      sbClient.from('coin_binders').select('*').order('created_at', { ascending: true }),
      sbClient.rpc('mk_is_admin'),
      sbClient.from('coin_orders').select('series,coin_ids').eq('user_id', uid())
    ]);
    (res[4].data || []).forEach(function (x) { if (x.coin_ids && x.coin_ids.length) orders[x.series] = x.coin_ids; });
    (res[0].data || []).forEach(function (x) { mineOwned[x.coin_id] = Math.max(1, x.qty || 1); var mt = cleanMeta(x.meta); if (mt) mineMeta[x.coin_id] = mt; });
    (res[1].data || []).forEach(function (x) { goals[x.series] = 1; });
    if (res[2].error) console.error('[moedas] fichários', res[2].error);
    binders = res[2].data || []; binders.forEach(bOwned);
    await loadCoop();
    admin = res[3].data === true;
    mineLoaded = true;
  }

  // índice: moedas aprovadas, por id e por série
  var byId = {}, approvedList = [], seriesMap = {}, pokeMap = {};
  function pokesOf(s) { return Array.isArray(s.pokemon) ? s.pokemon : []; }
  function tagsOf(s) { return Array.isArray(s.tags) ? s.tags : []; }
  function buildIndex() {
    byId = {}; seriesMap = {}; pokeMap = {};
    all.forEach(function (s) { byId[s.id] = s; });
    approvedList = all.filter(function (s) { return s.status === 'approved'; });
    approvedList.forEach(function (s) {
      var m = seriesMap[s.series] || (seriesMap[s.series] = { name: s.series, list: [], regions: {}, cats: {}, y0: null, y1: null });
      pokesOf(s).forEach(function (pn) { var k = norm(pn); if (!k) return; var e = pokeMap[k] || (pokeMap[k] = { name: pn, key: k, list: [] }); e.list.push(s); });
      m.list.push(s); m.regions[s.region] = (m.regions[s.region] || 0) + 1; m.cats[s.category] = (m.cats[s.category] || 0) + 1;
      if (s.year) { m.y0 = m.y0 == null ? s.year : Math.min(m.y0, s.year); m.y1 = m.y1 == null ? s.year : Math.max(m.y1, s.year); }
    });
    Object.keys(seriesMap).forEach(function (k) {
      var m = seriesMap[k];
      var topCat = Object.keys(m.cats).sort(function (a, b) { return m.cats[b] - m.cats[a]; })[0];
      m.group = ERAS.indexOf(k) >= 0 ? 'eras' : topCat === 'Torneio ou evento' ? 'torneio' : 'tema';
    });
  }
  // marcações de cada fichário personalizado ficam nele (como nos Fichários); séries, Pokémon e "Todas" usam a coleção
  function bOwned(b) { if (!b) return {}; if (!b.owned || typeof b.owned !== 'object' || Array.isArray(b.owned)) b.owned = {}; return b.owned; }
  function ctxMap() {
    if (SHARE_TOK) return shareOwned;
    if (viewKind() === 'binder') { var b = curBinder(); return b ? bOwned(b) : {}; }
    return mineOwned;
  }
  function prog(list, map) {
    map = map || owned;
    var have = 0, units = 0; list.forEach(function (s) { if (map[s.id]) { have++; units += map[s.id]; } });
    return { have: have, units: units, total: list.length, pct: list.length ? Math.round(have * 100 / list.length) : 0 };
  }
  function qtyBadge(id) { return owned[id] > 1 ? '<span class="sl-qty">×' + owned[id] + '</span>' : ''; }
  // ── qualidade e origem das moedas (19/12/2026) ──
  // user_coins.meta = { c: qualidade, o: origem, cap: com cápsula, lots: [{ q, c, o, cap }] }; qty continua sendo o total
  var COIN_COND = [
    { code: 'LAC', label: 'Lacrada', tip: 'Ainda no plástico ou blister do produto' },
    { code: 'M', label: 'Perfeita', tip: 'Sem nenhuma marca' },
    { code: 'NM', label: 'Quase perfeita', tip: 'Marcas mínimas, só vistas de perto' },
    { code: 'MAR', label: 'Marcada', tip: 'Riscos ou marcas visíveis' },
    { code: 'DAN', label: 'Danificada', tip: 'Amassada, descascada ou oxidada' }
  ];
  var COIN_ORIG = ['Veio no produto', 'Troca', 'Presente', 'Avulsa (loja)', 'Evento ou torneio'];
  function condOk(c) { return COIN_COND.some(function (q) { return q.code === c; }) ? c : ''; }
  function condLbl(c) { var q = COIN_COND.filter(function (x) { return x.code === c; })[0]; return q ? q.label : ''; }
  function cleanOrig(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function cleanMeta(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    var out = { c: condOk(m.c), o: cleanOrig(m.o), cap: !!m.cap, lots: [] };
    var v = Math.round((Number(m.v) || 0) * 100) / 100; if (v > 0 && v <= 999999) out.v = v; // 24/12/2026: valor que a pessoa deu à moeda (por unidade)
    (Array.isArray(m.lots) ? m.lots : []).slice(0, 20).forEach(function (l) {
      var q = Math.max(0, Math.min(999, parseInt(l && l.q, 10) || 0)); if (!q) return;
      out.lots.push({ q: q, c: condOk(l.c), o: cleanOrig(l.o), cap: !!l.cap });
    });
    return out.c || out.o || out.cap || out.lots.length || out.v ? out : null;
  }
  function metaOf(id) { return mineMeta[id] || (mineMeta[id] = { c: '', o: '', cap: false, lots: [] }); }
  function lotsSum(m) { return (m && m.lots || []).reduce(function (a, l) { return a + l.q; }, 0); }
  function condsOf(id) { // qualidades marcadas nesta moeda, para as etiquetas da grade
    var m = (SHARE_TOK ? shareMeta : mineMeta)[id]; if (!m || !owned[id] || (!SHARE_TOK && !mineOwned[id])) return [];
    var out = []; [m.c].concat(m.lots.map(function (l) { return l.c; })).forEach(function (c) { if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  // 22/12/2026: contagem por qualidade no cabeçalho; tocar numa etiqueta filtra a lista
  function condUnits(id) {
    var out = {}, m = (SHARE_TOK ? shareMeta : mineMeta)[id]; if (!m || !condsOf(id).length) return out;
    var tot = (SHARE_TOK ? shareOwned : mineOwned)[id] || 0, base = Math.max(1, tot - lotsSum(m));
    if (m.c) out[m.c] = (out[m.c] || 0) + base;
    m.lots.forEach(function (l) { if (l.c) out[l.c] = (out[l.c] || 0) + l.q; });
    return out;
  }
  function condChips() {
    var tot = {};
    baseList().forEach(function (s) { var u = condUnits(s.id); Object.keys(u).forEach(function (c) { tot[c] = (tot[c] || 0) + u[c]; }); });
    return COIN_COND.filter(function (q) { return tot[q.code] || st.cond === q.code; }).map(function (q) {
      var on = st.cond === q.code;
      return '<button type="button" class="fn-cstat' + (on ? ' is-on' : '') + '" data-condf="' + q.code + '" aria-pressed="' + on + '" title="' + esc(on ? 'Mostrar todos' : 'Mostrar só ' + q.code + ' · ' + q.label) + '"><b class="fn-cond sl-c-' + q.code + '">' + q.code + '</b> ' + (tot[q.code] || 0) + (on ? ' <i aria-hidden="true">×</i>' : '') + '</button>';
    }).join('');
  }
  function condBadges(id) {
    var cs = condsOf(id); if (!cs.length) return '';
    return '<span class="fn-conds sl-conds">' + cs.slice(0, 3).map(function (c) { return '<span class="fn-cond sl-c-' + c + '" title="' + esc(condLbl(c)) + '">' + c + '</span>'; }).join('') + '</span>';
  }
  var metaT = {};
  function saveCoin(id) { // grava quantidade e qualidade juntas, esperando os toques seguidos
    clearTimeout(metaT[id]);
    metaT[id] = setTimeout(async function () {
      if (!mineOwned[id]) return;
      var m = cleanMeta(mineMeta[id]) || {};
      var r = await sbClient.from('user_coins').update({ qty: mineOwned[id], meta: m }).eq('user_id', uid()).eq('coin_id', id).select('coin_id');
      if (r.error || !r.data || !r.data.length) { console.error('[moedas]', r.error); toast('Não foi possível salvar. Tente de novo.'); }
    }, 450);
  }
  function editMeta(id, fn) {
    if (SHARE_TOK || !mineOwned[id]) return;
    var m = metaOf(id), before = lotsSum(m); fn(m);
    m.lots = m.lots.filter(function (l) { return l.q > 0; });
    mineOwned[id] = Math.max(1, Math.min(999, mineOwned[id] + lotsSum(m) - before)); // cópias extras somam ao total
    renderAll(); openDetail(id); saveCoin(id);
  }
  function condBox(m, at) {
    var cur = m.c;
    return '<div class="fn-cond-box"><div class="fn-cond-t">Qualidade</div><div class="fn-cond-list">' +
      COIN_COND.map(function (q) { return '<button type="button" class="fn-cond-btn' + (cur === q.code ? ' is-on' : '') + '" data-ccond="' + q.code + '"' + at + ' title="' + esc(q.label + ' · ' + q.tip) + '">' + q.code + '</button>'; }).join('') +
      '</div><small class="fn-cond-hint">' + (cur ? esc(condLbl(cur) + ' · ' + COIN_COND.filter(function (q) { return q.code === cur; })[0].tip) : 'Sem qualidade marcada') + '</small>' +
      '<div class="fn-grade' + (m.cap ? ' is-on' : '') + '"><label class="fn-grade-tg"><input type="checkbox" data-ccap="1"' + at + (m.cap ? ' checked' : '') + '><span>Guardada em cápsula ou protetor</span></label></div></div>';
  }
  function origBox(m, at) {
    var opts = [''].concat(COIN_ORIG); if (m.o && opts.indexOf(m.o) < 0) opts.push(m.o);
    return '<div class="fn-orig" style="margin-top:8px"><div class="origem-control">' +
      '<input type="text" class="origem-field sl-ofield" maxlength="60" autocomplete="off" role="combobox" aria-expanded="false" aria-label="Origem desta moeda" placeholder="Origem (escolha ou digite)" value="' + esc(m.o) + '" data-orig="' + esc(m.o) + '"' + at + '>' +
      '<span class="origem-chevron" aria-hidden="true">⌄</span><ul class="origem-menu" role="listbox" hidden>' +
      opts.map(function (o) { return '<li class="origem-opcao' + (o === m.o ? ' is-selected' : '') + '" role="option" data-cval="' + esc(o) + '">' + esc(o || 'Sem origem') + '</li>'; }).join('') +
      '</ul></div></div>';
  }
  function copyBlocks(id) {
    var m = metaOf(id), total = mineOwned[id] || 0, base = Math.max(1, total - lotsSum(m));
    var html = '<div class="fn-vb-sub sl-copy"><div class="fn-vb-h"><span class="fn-vb-n"><b>#1</b>' + (m.lots.length ? 'Cópia #1' + (base > 1 ? ' · ' + base + ' unidades' : '') : (total > 1 ? 'Todas as ' + total + ' unidades' : 'Sua moeda')) + '</span></div>' +
      condBox(m, ' data-clot="-1"') + origBox(m, ' data-clot="-1"') + '</div>';
    m.lots.forEach(function (l, i) {
      var at = ' data-clot="' + i + '"';
      html += '<div class="fn-vb-sub sl-copy"><div class="fn-vb-h"><span class="fn-vb-n"><b>#' + (i + 2) + '</b>Cópia #' + (i + 2) + '</span>' +
        '<span class="fn-q"><button type="button" data-clq="-1"' + at + ' aria-label="Menos uma unidade">−</button><output>' + l.q + '</output><button type="button" data-clq="1"' + at + ' aria-label="Mais uma unidade">+</button>' +
        '<button type="button" data-cldel="1"' + at + ' aria-label="Remover esta cópia">×</button></span></div>' + condBox(l, at) + origBox(l, at) + '</div>';
    });
    return html + '<button type="button" class="fn-btn is-alt fn-vb-addlot" data-caddlot="1" title="Mais uma unidade desta moeda com outra qualidade ou origem">+ Cópia com outra qualidade</button>';
  }
  function yearsTxt(m) { return m.y0 == null ? '' : m.y0 === m.y1 ? String(m.y0) : m.y0 + '–' + m.y1; }
  function groupOf(id) { return GROUPS.filter(function (g) { return g.id === id; })[0]; }
  function seriesOf(group) {
    return Object.keys(seriesMap).filter(function (k) { return seriesMap[k].group === group; }).sort(function (a, b) {
      if (group === 'eras') return ERAS.indexOf(a) - ERAS.indexOf(b);
      return byName(a, b);
    });
  }
  var FAV_PH = null, FAV_COLOR = '#f5b301';
  function favBinder() { return binders.filter(function (b) { return b.is_favorites && b.user_id === uid(); })[0] || null; }
  function isFavB(b) { return !!(b && b.is_favorites && (b._ph || b.user_id === uid())); }
  function favOrPh() { return favBinder() || FAV_PH || (FAV_PH = { id: '__fav', _ph: true, is_favorites: true, name: 'Favoritos', color: FAV_COLOR, color2: null, coin_ids: [], owned: {}, created_at: '' }); }
  function binderOf(id) { if (id === '__fav') return favOrPh(); return binders.filter(function (b) { return b.id === id; })[0] || null; }
  function bKey(b) { return isFavB(b) ? 'b:__fav' : 'b:' + b.id; }
  function bIco(b, size) { return I(isFavB(b) ? 'star' : 'book', size); }
  // fichários na ordem da lista: Favoritos primeiro, depois os outros por nome
  function bList() { return [favOrPh()].concat(binders.filter(function (b) { return !isFavB(b); }).sort(function (a, b) { return byName(a.name, b.name); })); }
  async function ensureFav() {
    var f = favBinder(); if (f) return f;
    var r = await sbClient.from('coin_binders').insert({ user_id: uid(), name: 'Favoritos', is_favorites: true, color: FAV_COLOR, coin_ids: [], owned: {} }).select('*');
    if (r.error || !r.data || !r.data[0]) {
      var again = await sbClient.from('coin_binders').select('*').eq('user_id', uid()).eq('is_favorites', true).limit(1); // criado em outro aparelho
      if (again.data && again.data[0]) { bOwned(again.data[0]); binders.push(again.data[0]); FAV_PH = null; return again.data[0]; }
      console.error('[moedas] favoritos', r.error); toast('Não foi possível criar os Favoritos.'); return null;
    }
    bOwned(r.data[0]); binders.push(r.data[0]); FAV_PH = null; return r.data[0];
  }
  async function toggleFav(id) {
    if (!loggedIn() || !id) return;
    var f = await ensureFav(); if (!f) return;
    var ids = (f.coin_ids || []).slice(), i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    var ok = await saveIds(f, ids, i >= 0 ? 'Tirada dos Favoritos.' : 'Adicionada aos Favoritos.');
    if (ok && detailId === id && $('#sl-overlay .fn-sheet-detail')) openDetail(id);
  }
  function binderList(b) { return (b.coin_ids || []).map(function (id) { return byId[id]; }).filter(function (s) { return s && s.status === 'approved'; }); }
  function hex(v) { return /^#[0-9a-f]{6}$/i.test(v || '') ? v : ''; }
  function bC(b) { var c1 = b ? hex(b.color) : '', c2 = b ? hex(b.color2) || c1 : ''; return { c1: c1, c2: c2 }; }
  function bColors(b) { var c = bC(b), st2 = []; if (c.c1) st2.push('--fn-c1:' + c.c1); if (c.c2) st2.push('--fn-c2:' + c.c2); return st2.length ? ' style="' + st2.join(';') + '"' : ''; }
  function bCls(b) { var c = bC(b); return c.c1 || c.c2 ? ' has-custom-color is-manual-color' : ''; }

  // ── o que está aberto ──
  function isHome() { return st.view === 'home'; }
  function viewKind() { var p = st.view.slice(0, 2); return st.view === 'home' ? 'home' : st.view === 'all' ? 'all' : st.view === 'share' ? 'share' : p === 's:' ? 'series' : p === 'p:' ? 'poke' : 'binder'; }
  function curPoke() { return viewKind() === 'poke' ? pokeMap[norm(st.view.slice(2))] || null : null; }
  function curSeries() { return viewKind() === 'series' ? seriesMap[st.view.slice(2)] || null : null; }
  function curBinder() { return viewKind() === 'binder' ? binderOf(st.view.slice(2)) : null; }
  function baseList() {
    var k = viewKind();
    if (k === 'all') return approvedList;
    if (k === 'share') return SHARE ? SHARE.list : [];
    if (k === 'series') { var m = curSeries(); return m ? m.list : []; }
    if (k === 'poke') { var pk = curPoke(); return pk ? pk.list : []; }
    if (k === 'binder') { var b = curBinder(); return b ? binderList(b) : []; }
    return [];
  }
  // ordem personalizada: no fichário personalizado é a ordem das moedas dele; na série, a que a pessoa salvou (as que não estão nela vão para o fim)
  function byYear(a, b) { return ((b.year || 0) - (a.year || 0)) || byName(a.name, b.name); }
  function customSort(list) {
    if (viewKind() === 'binder' || viewKind() === 'share') return list;
    var m = curSeries(), o = m && orders[m.name]; if (!o) return list.slice().sort(byYear);
    var rank = {}; o.forEach(function (id, i) { rank[id] = i; });
    return list.slice().sort(function (a, b) { var ra = a.id in rank ? rank[a.id] : 1e9, rb = b.id in rank ? rank[b.id] : 1e9; return ra - rb || byYear(a, b); });
  }
  function hasCustom() { var k = viewKind(), m = curSeries(); return k === 'binder' || k === 'share' || !!(m && orders[m.name]); }
  function filtered() { return !!(st.q || st.status !== 'all' || st.cond || st.region || st.cat || st.year || st.orig); }
  // 23/12/2026: origem (de onde veio) — só da própria coleção; no link compartilhado a origem não aparece
  function origsOf(id) {
    if (SHARE_TOK || !mineOwned[id]) return [];
    var m = mineMeta[id]; if (!m) return [];
    var out = []; [m.o].concat((m.lots || []).map(function (l) { return l.o; })).forEach(function (o) { o = String(o || '').trim(); if (o && out.indexOf(o) < 0) out.push(o); });
    return out;
  }
  function hasOrig(id, o) {
    if (SHARE_TOK || !mineOwned[id]) return false;
    var l = origsOf(id); if (o === '__none') return !l.length;
    o = o.toLowerCase(); return l.some(function (x) { return x.toLowerCase() === o; });
  }
  function viewList() {
    var words = norm(st.q).split(/\s+/).filter(Boolean);
    var list = baseList().filter(function (s) {
      if (st.status === 'have' && !owned[s.id]) return false;
      if (st.status === 'miss' && owned[s.id]) return false;
      if (st.cond && condsOf(s.id).indexOf(st.cond) < 0) return false;
      if (st.orig && !hasOrig(s.id, st.orig)) return false;
      if (st.region && s.region !== st.region) return false;
      if (st.cat && s.category !== st.cat) return false;
      if (st.year && String(s.year) !== st.year) return false;
      if (words.length) { var t = norm(s.name + ' ' + s.series + ' ' + pokesOf(s).join(' ') + ' ' + tagsOf(s).join(' ') + ' ' + origsOf(s.id).join(' ')); for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false; }
      return true;
    });
    if (st.sort === 'custom') return customSort(list);
    return list.slice().sort(st.sort === 'name' ? function (a, b) { return byName(a.name, b.name); }
      : function (a, b) { var d = (b.year || 0) - (a.year || 0); return (st.sort === 'old' ? -d : d) || byName(a.name, b.name); });
  }

  // ── navegação ──
  function hashOf(view) { return view === 'home' ? '' : '#' + (view === 'all' ? 'todas' : view.slice(0, 1) + '=' + encodeURIComponent(view.slice(2))); }
  function go(view) {
    st.view = view; st.q = ''; st.status = 'all'; st.cond = ''; st.orig = ''; st.region = ''; st.cat = ''; st.year = ''; st.bpage = 0; st.limit = STEP;
    st.organize = false; st.picked = null; endOrderDrag();
    st.sort = hasCustom() ? 'custom' : 'new';
    $('#sl-q').value = '';
    var m = curSeries(); if (m && st.open.indexOf(m.group) < 0) { st.open.push(m.group); LS.set('open', st.open); }
    if (viewKind() === 'binder' && st.open.indexOf('__b') < 0) { st.open.push('__b'); LS.set('open', st.open); }
    try { history.replaceState(history.state, '', location.pathname + location.search + hashOf(view)); } catch (e) { }
    closeSheet(); renderAll(); window.scrollTo({ top: 0 });
  }
  function fromHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (h === 'todas') return 'all';
    if (/^s=/.test(h)) return 's:' + h.slice(2);
    if (/^b=/.test(h)) return 'b:' + h.slice(2);
    if (/^p=/.test(h)) return 'p:' + h.slice(2);
    return 'home';
  }

  // ── botão voltar (o do topo e o do aparelho): um passo por vez, igual aos Fichários ──
  // imagem ampliada ou janela aberta → fecha; modo foco → sai; organizar → conclui; série ou fichário → Meus fichários; Meus fichários → MyDeck.
  function emFoco() { return document.body.classList.contains('fn-focus'); }
  function temOndeVoltar() { return !!$('#sl-zoom') || !$('#sl-overlay').hidden || emFoco() || st.organize || (!isHome() && !SHARE_TOK); }
  function voltarUm() {
    var z = $('#sl-zoom');
    if (z) { z.remove(); return true; }
    if (!$('#sl-overlay').hidden) { closeSheet(); return true; }
    if (st.organize) { setOrganize(false); return true; }
    if (emFoco()) { setFocus(false); return true; }
    if (!isHome() && !SHARE_TOK) { go('home'); return true; }
    return false;
  }
  function rotuloVoltar() {
    var a = $('.fn-back'), txt = emFoco() ? 'Voltar' : !isHome() && !SHARE_TOK ? 'Moedas' : 'MyDeck';
    var span = $('span', a); if (span.textContent !== txt) span.textContent = txt;
    var dica = txt === 'MyDeck' ? 'Voltar ao MyDeck' : txt === 'Moedas' ? 'Voltar aos meus fichários de moedas' : 'Sair do modo foco';
    a.title = dica; a.setAttribute('aria-label', dica);
  }
  // O voltar do aparelho só chega à página se houver uma entrada a mais no histórico.
  function armarVoltar() {
    rotuloVoltar();
    if (!temOndeVoltar() || (history.state && history.state.slVoltar)) return;
    try { history.replaceState({ slBase: 1 }, '', location.href); history.pushState({ slVoltar: 1 }, '', location.href); } catch (e) { }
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
    var pa = prog(approvedList, mineOwned);
    // 29/12/2026: doces do Pokémon Escondidos por marcos de progresso (o servidor decide e paga uma vez)
    var candy = function (ref, p) { if (loaded && loggedIn() && !SHARE_TOK && p && window.mdCandyProgress) window.mdCandyProgress('moedas', ref, p.have, p.total); };
    var candyRef = function (n) { return String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_'); };
    candy('all', pa);
    html += row('all', I('box'), 'Todas as moedas', approvedList.length + ' no catálogo', loggedIn() ? pa : null, ' fn-home-row', '', 'todas as moedas catálogo completo');
    function brow(b) {
      var p = prog(binderList(b), bOwned(b));
      if (!isCoopOther(b)) candy('b:' + b.id, p);
      return row(bKey(b), bIco(b), b.name, plural(p.total, 'moeda') + (isFavB(b) ? ' · fixo' : '') + coopTag(b), p, bCls(b), bColors(b), b.name + (isFavB(b) ? ' favoritos estrela' : '') + ' fichario personalizado');
    }
    var allB = loggedIn() ? bList() : [], mineB = allB.filter(function (b) { return !isCoopOther(b); }), coopB = allB.filter(isCoopOther);
    var brows = (coopB.length ? '<div class="fn-tree-sub">Meus</div>' : '') + mineB.map(brow).join('') +
      '<button type="button" class="fn-set" data-act="bnew" data-find="novo fichário personalizado criar"><span class="em">' + I('plus') + '</span><span class="tx"><b>Novo fichário</b><small>Escolher moedas</small></span></button>' +
      (coopB.length ? '<div class="fn-tree-sub">Cooperando</div>' + coopB.map(brow).join('') : '');
    html += block('__b', 'Personalizados', brows, loggedIn() ? bList().length : 0);
    GROUPS.forEach(function (g) {
      var names = seriesOf(g.id); if (!names.length) return;
      var got = 0, tot = 0;
      var rows = names.map(function (n) {
        var m = seriesMap[n], p = prog(m.list, mineOwned); got += p.have; tot += p.total;
        candy('s:' + candyRef(n), p);
        return row('s:' + n, I(g.ico), n, plural(p.total, 'moeda') + (yearsTxt(m) ? ' · ' + yearsTxt(m) : '') + (goals[n] ? ' · seguindo' : ''), loggedIn() ? p : null, '', '', n + ' ' + g.title);
      }).join('');
      html += block(g.id, g.title, rows, names.length, tot ? Math.round(got * 100 / tot) : 0);
    });
    if (!loaded) html += '<div class="fn-tree-empty">Carregando…</div>';
    return html;
  }
  function sideHtml() { return '<input class="fn-tsearch" type="search" placeholder="Buscar série, fichário ou Pokémon…" autocomplete="off" aria-label="Buscar série, fichário ou Pokémon"><div class="fn-tree">' + treeHtml() + '</div>'; }
  function renderSide() {
    if (SHARE_TOK) return;
    applySideCollapsed();
    var side = $('#sl-side');
    if (!$('.fn-tsearch', side)) side.innerHTML = sideHtml(); else $('.fn-tree', side).innerHTML = treeHtml();
    applyTreeFilter(side);
    var drawer = $('.fn-drawer'); if (drawer) { $('.fn-tree', drawer).innerHTML = treeHtml(); applyTreeFilter(drawer); }
    var cur = $('.fn-set.is-cur', side);
    if (cur && innerWidth >= 1000) { var r = cur.getBoundingClientRect(), sr = side.getBoundingClientRect(); if (r.top < sr.top + 40 || r.bottom > sr.bottom - 40) side.scrollTop += (r.top - sr.top) - sr.height / 3; }
  }
  function applyTreeFilter(root) {
    var inp = $('.fn-tsearch', root); if (!inp) return; var q = norm(inp.value.trim());
    pokeResults(root, q);
    $$('.fn-blk', root).forEach(function (b) {
      var any = false;
      $$('.fn-set', b).forEach(function (r) { var ok = !q || (r.dataset.find || '').indexOf(q) >= 0; r.hidden = !ok; if (ok) any = true; });
      b.hidden = !!q && !any; if (q && any) b.classList.add('is-open');
    });
  }
  // Pokémon que batem com a busca da barra lateral (como em juvian/pokemon/…)
  function pokeResults(root, q) {
    var tree = $('.fn-tree', root); if (!tree) return;
    var box = $('.sl-pokeres', tree); if (box) box.remove();
    if (q.length < 2) return;
    var hits = Object.keys(pokeMap).filter(function (k) { return k.indexOf(q) >= 0; }).sort(function (a, b) {
      var pa = a.indexOf(q) === 0 ? 0 : 1, pb = b.indexOf(q) === 0 ? 0 : 1;
      return pa - pb || pokeMap[b].list.length - pokeMap[a].list.length || byName(a, b);
    }).slice(0, 8);
    if (!hits.length) return;
    var rows = hits.map(function (k) { var e = pokeMap[k]; return row('p:' + e.name, I('pokeball'), e.name, plural(e.list.length, 'moeda'), loggedIn() ? prog(e.list, mineOwned) : null, '', '', k); }).join('');
    var sec = document.createElement('section'); sec.className = 'fn-blk is-open sl-pokeres';
    sec.innerHTML = '<div class="fn-blk-h" role="presentation"><span class="ch"></span><span class="t">Pokémon</span><span class="n">' + hits.length + '</span></div><div class="fn-blk-b">' + rows + '</div>';
    tree.insertBefore(sec, tree.firstChild);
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
    btn.setAttribute('aria-label', c ? 'Expandir barra lateral' : 'Recolher barra lateral');
    btn.title = c ? 'Mostrar séries e fichários' : 'Recolher barra lateral';
    btn.innerHTML = (c ? '▸' : '◂') + '<span>' + (c ? 'Séries' : 'Recolher') + '</span>';
  }
  function openDrawer() {
    var ov = $('#sl-overlay'); ov.hidden = false; ov.classList.add('is-drawer');
    ov.innerHTML = '<div class="fn-drawer" role="dialog" aria-modal="true" aria-label="Séries e fichários"><div class="fn-sheet-h"><h3>Moedas</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + sideHtml() + '</div></div>';
    document.body.style.overflow = 'hidden';
    var cur = $('.fn-drawer .fn-set.is-cur'), body = $('.fn-drawer .fn-sheet-b'); if (cur && body) body.scrollTop = Math.max(0, cur.offsetTop - body.clientHeight / 3);
  }

  // ── topo e destaque ──
  function setTopBtn(ico, code, name) { $('#sl-setbtn-ico').innerHTML = ico; $('#sl-setbtn-code').textContent = code; $('#sl-setbtn-name').textContent = name; }
  function heroCore(title, sub, p, extra, links) {
    var show = (loggedIn() || !!SHARE) && p;
    return '<div class="fn-hero-top"><div><h1>' + title + '</h1><p class="fn-hero-sub">' + sub + '</p></div>' +
      (show ? '<div class="fn-hero-right"><div class="fn-pct">' + p.pct + '<small>%</small></div></div>' : '') + '</div>' +
      (show ? '<div class="fn-progress" role="progressbar" aria-valuenow="' + p.pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + p.pct + '%"></i></div>' +
        '<div class="fn-stats">' + (p.total ? '<span class="is-active-metric"><b>' + p.have + '</b>/' + p.total + ' moedas</span>' +
          (p.have >= p.total ? '<span><b style="color:var(--teal)">' + (viewKind() === 'binder' || viewKind() === 'share' ? 'Fichário completo' : 'Série completa') + '</b></span>' : '<span><b>' + (p.total - p.have) + '</b> ' + (p.total - p.have === 1 ? 'moeda restante' : 'moedas restantes') + '</span>') +
          (p.units > p.have ? '<span><b>' + p.units + '</b> unidades no total</span>' : '') + condChips() : extra || '') + '</div>' : '') +
      (links ? '<div class="fn-hero-links">' + links + '</div>' : '');
  }
  function renderHero() {
    var k = viewKind(), h = '', hero = $('#sl-hero');
    hero.classList.remove('has-custom-color', 'is-manual-color'); hero.style.removeProperty('--fn-c1'); hero.style.removeProperty('--fn-c2');
    if (k === 'home') {
      // igual aos Fichários: a tela inicial não tem cartão de destaque
      setTopBtn(I('home', 22), 'Moedas', 'Meus fichários');
    } else if (k === 'all') {
      h = heroCore('Todas as moedas', 'Catálogo completo · ' + approvedList.length + ' moedas · ' + Object.keys(seriesMap).length + ' séries', prog(approvedList), '',
        '<a href="#" data-act="suggest">' + I('plus', 14) + ' Sugerir moeda</a>');
      setTopBtn(I('box', 22), 'Moedas', 'Todas as moedas');
    } else if (k === 'share') {
      if (!SHARE) h = '<div class="fn-hero-top"><div><h1>' + (loaded ? 'Link não encontrado' : 'Carregando…') + '</h1><p class="fn-hero-sub">' + (loaded ? 'Este link de compartilhamento não existe ou foi apagado. <a href="moedas.html">Abrir Moedas</a>' : '') + '</p></div></div>';
      else {
        h = heroCore('<span class="h-ico">' + I('book', 26) + '</span>' + esc(SHARE.title), 'Compartilhado do MyDeck · ' + plural(SHARE.list.length, 'moeda'), prog(SHARE.list), '', '');
        if (SHARE.color || SHARE.color2) { hero.classList.add('has-custom-color', 'is-manual-color'); if (SHARE.color) hero.style.setProperty('--fn-c1', SHARE.color); hero.style.setProperty('--fn-c2', SHARE.color2 || SHARE.color); }
      }
      setTopBtn(I('book', 22), 'Moedas · compartilhado', SHARE ? SHARE.title : '—');
    } else if (k === 'poke') {
      var pk = curPoke();
      if (!pk) h = '<div class="fn-hero-top"><div><h1>' + esc(st.view.slice(2)) + '</h1><p class="fn-hero-sub">' + (loaded ? 'Nenhuma moeda com esse Pokémon no catálogo.' : 'Carregando…') + '</p></div></div>';
      else {
        var pys = pk.list.map(function (x) { return x.year; }).filter(Boolean), py0 = Math.min.apply(null, pys), py1 = Math.max.apply(null, pys);
        h = heroCore('<span class="h-ico">' + I('pokeball', 26) + '</span>' + esc(pk.name), 'Moedas com ' + esc(pk.name) + ' · ' + plural(pk.list.length, 'moeda') + (pys.length ? ' · ' + (py0 === py1 ? py0 : py0 + '–' + py1) : ''), prog(pk.list), '',
          '<a href="#" data-act="suggest">' + I('plus', 14) + ' Sugerir moeda</a>');
      }
      setTopBtn(I('pokeball', 22), 'Pokémon', pk ? pk.name : st.view.slice(2));
    } else if (k === 'series') {
      var m = curSeries(), g = m ? groupOf(m.group) : null;
      if (!m) h = '<div class="fn-hero-top"><div><h1>Série não encontrada</h1><p class="fn-hero-sub">' + (loaded ? 'Escolha outra série na lista.' : 'Carregando…') + '</p></div></div>';
      else {
        var regs = REGIONS.concat(Object.keys(m.regions)).filter(function (r, i, a) { return m.regions[r] && a.indexOf(r) === i; });
        h = heroCore(esc(m.name), esc(g.title) + (yearsTxt(m) ? ' · ' + yearsTxt(m) : '') + ' · ' + plural(m.list.length, 'moeda') + ' · ' + esc(regs.join(', ')), prog(m.list), '',
          '<a href="#" data-act="follow" aria-pressed="' + !!goals[m.name] + '">' + I('star', 14) + ' ' + (goals[m.name] ? 'Seguindo esta série' : 'Seguir série') + '</a><a href="#" data-act="suggest">' + I('plus', 14) + ' Sugerir moeda</a>');
      }
      setTopBtn(I(g ? g.ico : 'layers', 22), g ? g.title : 'Série', m ? m.name : '—');
    } else {
      var b = curBinder();
      if (!b) { h = '<div class="fn-hero-top"><div><h1>Fichário</h1><p class="fn-hero-sub">' + (mineLoaded ? 'Este fichário não existe mais ou é de outra conta.' : 'Carregando os seus fichários…') + '</p></div></div>'; setTopBtn(I('book', 22), 'Fichário', '—'); }
      else {
        var pb = prog(binderList(b));
        var fav = isFavB(b);
        var co = coopOf(b);
        h = heroCore('<span class="h-ico">' + bIco(b, 26) + '</span>' + esc(b.name), (co ? (co.is_owner ? 'Cooperativo · ' + plural(co.people, 'pessoa') : 'Cooperativo com ' + esc(co.owner_name) + ' · ' + plural(co.people, 'pessoa')) + ' · ' : fav ? 'Favoritos · progresso próprio · ' : 'Fichário personalizado · progresso próprio · ') + plural(pb.total, 'moeda'), pb,
          fav ? '<span>Ainda não há favoritos. Toque em “Favoritar” nos detalhes de qualquer moeda, ou use “Adicionar moedas”.</span>' : '<span>Este fichário ainda não tem moedas. Use “Adicionar moedas” ou o botão “Guardar em fichário” de qualquer moeda.</span>',
          '<a href="#" data-act="badd">' + I(pb.total ? 'pencil' : 'plus', 14) + ' ' + (pb.total ? 'Editar moedas' : 'Adicionar moedas') + '</a><a href="#" data-act="bedit">' + I('settings', 14) + (fav ? ' Cor do fichário' : ' Editar fichário') + '</a>' + (b._ph ? '' : '<a href="#" data-act="coop">' + I('share', 14) + (co ? ' Pessoas (' + co.people + ')' : ' Cooperar') + '</a>'));
        var hc = bC(b);
        if (hc.c1 || hc.c2) { hero.classList.add('has-custom-color', 'is-manual-color'); if (hc.c1) hero.style.setProperty('--fn-c1', hc.c1); if (hc.c2) hero.style.setProperty('--fn-c2', hc.c2); }
        setTopBtn(bIco(b, 22), coopOf(b) ? 'Cooperativo' : isFavB(b) ? 'Favoritos' : 'Personalizado', b.name);
      }
    }
    hero.innerHTML = h;
  }

  // ── barra de filtros ──
  function opts(sel, vals, label, cur) {
    $(sel).innerHTML = '<option value="">' + label + '</option>' + vals.map(function (v) { return '<option value="' + esc(v) + '"' + (String(v) === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
  }
  function fillOrig(base) {
    var w = $('#sl-orig-w'), sel = $('#sl-orig'); if (!w || !sel) return;
    var cnt = {}, names = {}, none = 0;
    if (!SHARE_TOK) base.forEach(function (s) {
      if (!mineOwned[s.id]) return;
      var l = origsOf(s.id); if (!l.length) { none++; return; }
      var seen = {}; l.forEach(function (o) { var k = o.toLowerCase(); if (seen[k]) return; seen[k] = 1; cnt[k] = (cnt[k] || 0) + 1; if (!names[k]) names[k] = o; });
    });
    var keys = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || names[a].localeCompare(names[b], 'pt'); });
    w.hidden = !keys.length;
    if (!keys.length) { st.orig = ''; return; }
    if (st.orig && st.orig !== '__none' && !cnt[st.orig.toLowerCase()]) st.orig = '';
    if (st.orig === '__none' && !none) st.orig = '';
    sel.innerHTML = '<option value="">Todas</option>' + keys.map(function (k) { return '<option value="' + esc(names[k]) + '">' + esc(names[k]) + ' (' + cnt[k] + ')</option>'; }).join('') + (none ? '<option value="__none">Sem origem anotada (' + none + ')</option>' : '');
    sel.value = st.orig ? (st.orig === '__none' ? '__none' : names[st.orig.toLowerCase()]) : '';
    w.classList.toggle('is-on', !!st.orig);
  }
  function renderControls() {
    var k = viewKind(), bar = $('#sl-bar');
    bar.hidden = k === 'home';
    applyFocus();
    if (bar.hidden) return;
    var base = baseList(), uniq = function (key) { var m = {}; base.forEach(function (s) { if (s[key] != null && s[key] !== '') m[s[key]] = 1; }); return Object.keys(m); };
    var regs = REGIONS.filter(function (r) { return uniq('region').indexOf(r) >= 0; }), cats = CATS.filter(function (c) { return uniq('category').indexOf(c) >= 0; }), years = uniq('year').sort(function (a, b) { return b - a; });
    opts('#sl-region', regs, 'Todas', st.region); $('#sl-region-w').hidden = regs.length < 2;
    opts('#sl-cat', cats, 'Todas', st.cat); $('#sl-cat-w').hidden = cats.length < 2;
    opts('#sl-year', years, 'Todos', st.year); $('#sl-year-w').hidden = years.length < 2;
    fillOrig(base);
    var so = [['new', 'Ano (mais novas)'], ['old', 'Ano (mais antigas)'], ['name', 'Nome']];
    if (hasCustom() || st.organize) so.unshift(['custom', 'Personalizada']);
    $('#sl-sort').innerHTML = so.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === st.sort ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    $$('[data-status]', bar).forEach(function (b) { b.classList.toggle('is-on', b.dataset.status === st.status); });
    $$('#sl-mode button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.mode === st.mode); });
    $('#sl-cols-grp').hidden = st.mode !== 'grid';
    $('#sl-cols-val').textContent = st.cols;
    var q = $('#sl-quick'); q.hidden = st.mode === 'dash' || !!SHARE_TOK; q.classList.toggle('is-on', !!st.quick); q.setAttribute('aria-pressed', String(!!st.quick));
  }

  // modo foco (só no modo Fichário, em telas a partir de 700 px), como nos Fichários
  function applyFocus() {
    var can = !isHome() && st.mode === 'binder' && innerWidth >= 700, on = can && st.focus;
    document.body.classList.toggle('fn-focus', on);
    if (!on && can && st.organize) { st.organize = false; st.picked = null; endOrderDrag(); }
    var b = $('#sl-focus');
    b.hidden = !can; b.classList.toggle('is-on', on);
    b.innerHTML = on ? I('x', 14) + ' Sair do foco' : I('maximize', 14) + ' Foco';
    rotuloVoltar();
  }
  function setFocus(on) {
    st.focus = on; LS.set('focus', on); applyFocus(); renderBody(); window.scrollTo({ top: 0 });
    if (on) toast('Modo foco: pressione Esc ou “Voltar” para sair.');
  }

  // ── corpo ──
  function img(s, extra) { return '<img loading="lazy" decoding="async" draggable="false" referrerpolicy="no-referrer" alt="' + esc(extra || '') + '" data-fb="' + esc(s.name) + '" src="' + esc(s.image_url) + '">'; }
  function ownBtn(s) {
    var on = !!owned[s.id];
    if (SHARE_TOK) return '<div class="fn-vers"><span class="fn-ver sl-ver-ro' + (on ? ' is-on' : '') + '">' + (on ? '✓ Tem' + (owned[s.id] > 1 ? ' <span class="fn-x2">×' + owned[s.id] + '</span>' : '') : 'Falta') + '</span></div>';
    if (on && viewKind() !== 'binder') return '<div class="fn-vers"><span class="fn-vgrp"><button type="button" class="fn-ver is-on" data-own="' + esc(s.id) + '" aria-pressed="true" aria-label="' + esc(s.name + ' (coletada' + (owned[s.id] > 1 ? ', ' + owned[s.id] + ' unidades' : '') + ')') + '">Tenho' + (owned[s.id] > 1 ? ' <span class="fn-x2">×' + owned[s.id] + '</span>' : '') + '</button>' +
      '<button type="button" class="fn-ver-add" data-addone="' + esc(s.id) + '" title="Mais uma unidade" aria-label="' + esc('Mais uma unidade de ' + s.name) + '">+</button></span></div>';
    return '<div class="fn-vers"><button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-own="' + esc(s.id) + '" aria-pressed="' + on + '" aria-label="' + esc(s.name + (on ? ' (coletada' + (owned[s.id] > 1 ? ', ' + owned[s.id] + ' unidades' : '') + ')' : ' (faltando)')) + '">' +
      (on ? '✓ Tenho' + (owned[s.id] > 1 ? ' <span class="fn-x2">×' + owned[s.id] + '</span>' : '') : 'Marcar') + '</button></div>';
  }
  function cardHtml(s) {
    var on = !!owned[s.id];
    return '<article class="fn-card sl-card is-' + (on ? 'have' : 'miss') + '"><button type="button" class="fn-img" data-open="' + esc(s.id) + '" aria-label="Ver ' + esc(s.name) + '">' + img(s, s.name) +
      '<span class="fn-tick" aria-hidden="true">✓</span>' + condBadges(s.id) + qtyBadge(s.id) + '</button>' +
      '<div class="fn-meta"><span class="fn-name" title="' + esc(s.name) + '">' + esc(s.name) + '</span><span class="sl-year">' + (s.year || '') + '</span></div>' +
      '<div class="fn-sub"><span>' + esc(viewKind() === 'series' ? s.region : s.series) + '</span><span>' + esc(s.category) + '</span></div>' + ownBtn(s) + '</article>';
  }
  function emptyMsg() {
    if (!loaded) return '<div class="fn-empty">Carregando…</div>';
    if (viewKind() === 'binder' && curBinder() && !binderList(curBinder()).length) return '<div class="fn-empty">Nenhuma moeda guardada ainda. Toque em “Adicionar moedas” acima, ou abra qualquer moeda e use “Guardar em fichário”.</div>';
    return '<div class="fn-empty">Nenhuma moeda com esse filtro.</div>';
  }
  function moreBtn(n) { return n > st.limit ? '<div class="fn-more"><button class="fn-chip" type="button" data-act="more">Mostrar mais (' + (n - st.limit) + ')</button></div>' : ''; }
  function secHead(key, title, got, tot) {
    var c = !!st.collapsed[key];
    return '<div class="fn-sec' + (c ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec="' + esc(key) + '" aria-expanded="' + !c + '"><span class="fn-sec-ch" aria-hidden="true">' + (c ? '▸' : '▾') + '</span><h2>' + esc(title) + '</h2><span>' + got + '/' + tot + ' moedas</span><i></i></div>';
  }
  function renderGrid(list) {
    if (!list.length) return emptyMsg();
    var shown = list.slice(0, st.limit);
    var grouped = (st.sort === 'new' || st.sort === 'old') && list.some(function (s) { return s.year !== list[0].year; });
    if (!grouped) return '<div class="fn-grid sl-grid">' + shown.map(cardHtml).join('') + '</div>' + moreBtn(list.length);
    var order = [], by = {};
    list.forEach(function (s) { var y = s.year ? String(s.year) : 'Sem ano'; if (!by[y]) { by[y] = { all: [], shown: [] }; order.push(y); } by[y].all.push(s); });
    shown.forEach(function (s) { by[s.year ? String(s.year) : 'Sem ano'].shown.push(s); });
    return order.filter(function (y) { return by[y].shown.length; }).map(function (y) {
      var key = 'y:' + y, g = by[y], p = prog(g.all);
      return secHead(key, y, p.have, p.total) + (st.collapsed[key] ? '' : '<div class="fn-grid sl-grid">' + g.shown.map(cardHtml).join('') + '</div>');
    }).join('') + moreBtn(list.length);
  }
  function renderTable(list) {
    if (!list.length) return emptyMsg();
    return '<div class="fn-tablewrap"><table class="fn-table sl-table"><thead><tr><th class="t-thumb">Imagem</th><th>Moeda</th>' + (viewKind() === 'series' ? '' : '<th>Série</th>') +
      '<th>Região</th><th>Categoria</th><th>Ano</th><th>Quantidade</th><th>Coleção</th></tr></thead><tbody>' +
      list.slice(0, st.limit).map(function (s) {
        var on = !!owned[s.id];
        return '<tr class="' + (on ? '' : 't-miss') + '"><td class="t-thumb"><button type="button" class="sl-tthumb" data-open="' + esc(s.id) + '" aria-label="Ver ' + esc(s.name) + '">' + img(s) + '</button></td>' +
          '<td class="sl-tname"><button type="button" class="t-name-btn" data-open="' + esc(s.id) + '">' + esc(s.name) + '</button></td>' + (viewKind() === 'series' ? '' : '<td>' + esc(s.series) + '</td>') +
          '<td>' + esc(s.region) + '</td><td>' + esc(s.category) + '</td><td>' + (s.year || '—') + '</td><td>' + (on ? '×' + owned[s.id] : '—') + '</td>' +
          '<td><button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-own="' + esc(s.id) + '" aria-pressed="' + on + '">' + (on ? '✓ Tenho' : 'Marcar') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>' + moreBtn(list.length);
  }
  function renderDash(list) {
    if (!list.length) return emptyMsg();
    var p = prog(list), kpi = function (cls, t, v, sub) { return '<div class="fn-kpi ' + cls + '"><small>' + t + '</small><b>' + esc(v) + '</b><span>' + esc(sub) + '</span></div>'; };
    var missing = list.filter(function (s) { return !owned[s.id]; }), newestMiss = missing.slice().sort(function (a, b) { return (b.year || 0) - (a.year || 0); });
    var completed = Object.keys(seriesMap).filter(function (n) { var q = prog(seriesMap[n].list, mineOwned); return q.total && q.have >= q.total; }).length;
    var html = '<div class="fn-dash"><div class="fn-kpis">' +
      kpi('k-teal', 'Moedas que você tem', p.have + ' de ' + p.total, p.pct + '% ' + (viewKind() === 'binder' ? 'do fichário' : viewKind() === 'series' ? 'da série' : 'do catálogo')) +
      kpi('k-red', 'Faltam', String(p.total - p.have), p.total - p.have ? 'moeda' + (p.total - p.have === 1 ? '' : 's') + ' para completar' : 'nada: completa!') +
      kpi('k-gold', 'Unidades na coleção', String(p.units), p.units > p.have ? (p.units - p.have) + ' repetida' + (p.units - p.have === 1 ? '' : 's') : 'nenhuma repetida') +
      (viewKind() === 'all' ? kpi('k-blue', 'Séries completas', completed + ' de ' + Object.keys(seriesMap).length, 'séries com todas as moedas') :
        newestMiss[0] ? kpi('k-blue', 'Mais nova que falta', newestMiss[0].name, (newestMiss[0].year || '') + ' · ' + newestMiss[0].region) : '') + '</div>';
    function bars(title, key, orderList) {
      var g = {}; list.forEach(function (s) { var v = s[key] == null ? '—' : String(s[key]); g[v] = g[v] || { got: 0, tot: 0 }; g[v].tot++; if (owned[s.id]) g[v].got++; });
      var keys = Object.keys(g); if (keys.length < 2) return '';
      keys.sort(orderList ? function (a, b) { return orderList(a, b, g); } : function (a, b) { return g[b].tot - g[a].tot || byName(a, b); });
      return '<h3>' + title + '</h3><div>' + keys.map(function (k) {
        var pc = g[k].tot ? Math.round(g[k].got / g[k].tot * 100) : 0;
        return '<div class="fn-rrow"><span>' + esc(k) + '</span><div class="bar"><i style="width:' + pc + '%"></i></div><span class="num">' + g[k].got + '/' + g[k].tot + '</span></div>';
      }).join('') + '</div>';
    }
    html += bars('Por região', 'region') + bars('Por categoria', 'category') + (viewKind() === 'series' ? '' : bars('Por série', 'series')) + bars('Por ano', 'year', function (a, b) { return b.localeCompare(a); });
    var top = newestMiss.slice(0, 8);
    if (top.length) html += '<h3>Mais novas que faltam</h3><div class="fn-toplist">' + top.map(function (s) {
      return '<button type="button" class="fn-topitem" data-open="' + esc(s.id) + '">' + img(s) + '<span class="tx"><b>' + esc(s.name) + '</b><small>' + esc(s.series) + ' · ' + (s.year || '') + ' · ' + esc(s.region) + '</small></span></button>';
    }).join('') + '</div>';
    return html + '</div>';
  }
  function pocketCfg() { return POCKETS.filter(function (p) { return p.id === String(st.pocket); })[0] || POCKETS[1]; }
  function canOrganize() { var k = viewKind(); return loggedIn() && (k === 'series' || (k === 'binder' && !!curBinder())) && baseList().length > 1; }
  function renderBinderView(list) {
    var P = pocketCfg(), per = P.per, isB = viewKind() === 'binder' && !!curBinder(), org = st.organize && canOrganize();
    if (!list.length && !isB) return emptyMsg();
    var pages = Math.max(1, Math.ceil((list.length + (isB && !org ? 1 : 0)) / per)), two = innerWidth >= 700, step = two ? 2 : 1;
    if (st.bpage >= pages) st.bpage = Math.max(0, pages - 1);
    st.bpage -= st.bpage % step;
    var p0 = st.bpage;
    function page(i) {
      if (i >= pages) return '<div></div>';
      var chunk = list.slice(i * per, i * per + per), cells = [];
      for (var j = 0; j < per; j++) {
        var s = chunk[j], n = i * per + j + 1;
        if (s) {
          var on = !!owned[s.id], act = org ? ' data-ok="' + esc(s.id) + '" aria-pressed="' + (st.picked === s.id) + '"' : ' data-open="' + esc(s.id) + '"';
          cells.push('<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + (org && st.picked === s.id ? ' is-picked' : '') + '"' + act + ' aria-label="' + esc(s.name) + (on ? ' (coletada)' : ' (faltando)') + '">' + img(s) +
            '<span class="fn-slotn">' + n + '</span><span class="fn-tick">✓</span>' + qtyBadge(s.id) + '</button>');
        } else if (org) {
          cells.push('<button type="button" class="fn-pocket is-empty" data-oend="1" aria-label="Mover para o fim"><span class="fn-slotn">' + n + '</span></button>');
        } else if (isB) {
          cells.push('<button type="button" class="fn-pocket is-empty" data-act="badd" aria-label="Adicionar moeda"><span class="fn-slotn">' + n + '</span><span aria-hidden="true">+</span></button>');
        } else cells.push('<div class="fn-pocket is-empty is-placeholder" aria-hidden="true"><span class="fn-slotn">' + n + '</span></div>');
      }
      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + P.cols + '">' + cells.join('') + '</div></div>';
    }
    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= pages ? '–' + (p0 + 2) : '') + ' de ' + pages : 'Página ' + (p0 + 1) + ' de ' + pages;
    var orderBtns = canOrganize() ? '<button type="button" class="fn-org' + (org ? ' is-on' : '') + '" data-act="organize" aria-pressed="' + org + '">' + (org ? '✓ Concluir' : '⇄ Organizar') + '</button>' +
      (org && viewKind() === 'series' && curSeries() && orders[curSeries().name] ? '<button type="button" class="fn-org is-reset" data-act="oreset">Restaurar ordem</button>' : '') : '';
    return '<div class="fn-binder-nav"><button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button><span class="fn-binder-pg">' + lbl + '</span>' +
      '<button type="button" data-bnav="1"' + (p0 + step >= pages ? ' disabled' : '') + '>Próxima ›</button>' + orderBtns +
      '<div class="fn-seg fn-seg-soft" role="group" aria-label="Bolsos por página">' + POCKETS.map(function (p) { return '<button type="button" data-pocket="' + p.id + '" class="' + (p.id === P.id ? 'is-on' : '') + '">' + p.label + '</button>'; }).join('') + '</div></div>' +
      (org ? '<p class="fn-note sl-orgnote">Arraste uma moeda até outra para trocar de lugar, ou toque nas duas. Num bolso vazio, ela vai para o fim. Cada mudança é salva na hora.</p>' : '') +
      '<div class="fn-spread' + (org ? ' is-organizing' : '') + '" style="--pr:' + Math.ceil(per / P.cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }

  // tela inicial
  function homeTile(go, ico, title, sub, p, b) {
    return '<button type="button" class="fn-hcard' + bCls(b) + '"' + bColors(b) + ' data-go="' + esc(go) + '"><span class="em">' + ico + '</span><span class="tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' +
      (p ? '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span><div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</button>';
  }
  function seriesTile(n) {
    var m = seriesMap[n], p = prog(m.list, mineOwned), g = groupOf(m.group);
    return homeTile('s:' + n, I(g.ico, 24), n, p.have + '/' + p.total + ' moedas' + (yearsTxt(m) ? ' · ' + yearsTxt(m) : ''), p);
  }
  function homeSub(key, title, items, count, unit) {
    var c = !!st.collapsed[key];
    return '<div class="fn-sec fn-home-subsec' + (c ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec="' + esc(key) + '" aria-expanded="' + !c + '"><span class="fn-sec-ch" aria-hidden="true">' + (c ? '▸' : '▾') + '</span>' +
      '<h3>' + esc(title) + '</h3><span>' + plural(count, unit) + '</span><i></i></div>' + (c ? '' : '<div class="fn-home-grid">' + items + '</div>');
  }
  function sortItems(list, nameOf, pOf, tsOf) {
    var m = st.homeSort;
    return list.slice().sort(function (a, b) {
      var na = nameOf(a), nb = nameOf(b), pa = pOf(a), pb = pOf(b);
      if (m === 'name') return byName(na, nb);
      if (m === 'name-desc') return byName(nb, na);
      if (m === 'progress') return (pb.pct - pa.pct) || byName(na, nb);
      if (m === 'progress-asc') return (pa.pct - pb.pct) || byName(na, nb);
      if (m === 'size') return (pb.total - pa.total) || byName(na, nb);
      if (m === 'size-asc') return (pa.total - pb.total) || byName(na, nb);
      var d = String(tsOf(b)).localeCompare(String(tsOf(a)));
      return (m === 'old' ? -d : d) || byName(na, nb);
    });
  }
  function renderHome() {
    if (!loaded) return '<div class="fn-empty">Carregando o catálogo…</div>';
    if (!loggedIn()) return '<div class="fn-empty">Entre no MyDeck para ver e montar os seus fichários de moedas. <a href="./">Entrar</a></div>';
    var out = '<div class="sl-home-head"><h2 class="fn-home-h">Personalizados</h2><label class="sl-home-sort">Ordenar:<select id="sl-home-sort" aria-label="Ordenar fichários">' +
      HOME_SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (st.homeSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>';
    // "Meus": os que eu criei. "Cooperando": os de outras pessoas em que eu coopero.
    var sorted = sortItems(binders.filter(function (b) { return !isFavB(b); }), function (b) { return b.name; }, function (b) { return prog(binderList(b), bOwned(b)); }, function (b) { return b.created_at || ''; });
    var bs = [favOrPh()].concat(sorted.filter(function (b) { return !isCoopOther(b); })), cs = sorted.filter(isCoopOther);
    var tile = function (b) { var p = prog(binderList(b), bOwned(b)); return homeTile(bKey(b), bIco(b, 24), b.name, plural(p.total, 'moeda') + (isFavB(b) ? ' · Favoritos' : ' · Fichário personalizado') + coopTag(b), p, b); };
    out += homeSub('__home_b', 'Meus', bs.map(tile).join('') +
      '<button type="button" class="fn-hcard is-hint sl-hint" data-act="bnew"><span class="em">' + I('plus', 24) + '</span><span class="tx"><b>Novo fichário</b><small>Junte moedas de qualquer série, do jeito que quiser.</small></span></button>', bs.length, 'fichário');
    if (cs.length) out += homeSub('__home_coop', 'Cooperando', cs.map(tile).join(''), cs.length, 'fichário');
    var gl = sortItems(Object.keys(goals).filter(function (n) { return seriesMap[n]; }), function (n) { return n; }, function (n) { return prog(seriesMap[n].list, mineOwned); }, function () { return ''; });
    out += homeSub('__home_g', 'Séries que sigo', gl.map(seriesTile).join('') ||
      '<div class="fn-hcard is-hint"><span class="em">' + I('star', 24) + '</span><span class="tx"><b>Seguir uma série</b><small>Abra uma série e toque em “Seguir série”: ela aparece aqui.</small></span></div>', gl.length, 'série');
    // Séries em andamento (só as que já têm alguma moeda marcada)
    var started = Object.keys(seriesMap).filter(function (n) { return !goals[n] && prog(seriesMap[n].list, mineOwned).have > 0; })
      .sort(function (a, b) { return prog(seriesMap[b].list, mineOwned).pct - prog(seriesMap[a].list, mineOwned).pct; }).slice(0, 9);
    if (started.length) out += '<h2 class="fn-home-h">Séries em andamento</h2><div class="fn-home-grid">' + started.map(seriesTile).join('') + '</div>';
    return out + pendingHtml();
  }
  function pendingHtml() {
    var list = all.filter(function (s) { return s.status === 'pending' && (admin || (loggedIn() && s.submitted_by === uid())); });
    if (!list.length) return '';
    return '<section class="sl-pending"><h3>' + (admin ? 'Sugestões para aprovar (' : 'Suas sugestões esperando aprovação (') + list.length + ')</h3><div class="fn-grid sl-grid">' +
      list.map(function (s) {
        return '<article class="fn-card sl-card"><button type="button" class="fn-img" data-zoom="' + esc(s.id) + '" aria-label="Ampliar ' + esc(s.name) + '">' + img(s) + '</button>' +
          '<div class="fn-meta"><span class="fn-name" title="' + esc(s.name) + '">' + esc(s.name) + '</span><span class="sl-year">' + (s.year || '') + '</span></div>' +
          '<div class="fn-sub"><span>' + esc(s.series) + '</span><span>' + esc(s.region) + '</span></div>' +
          '<div class="fn-vers">' + (admin ? '<button type="button" class="fn-ver is-on" data-approve="' + esc(s.id) + '">Aprovar</button>' : '') + '<button type="button" class="fn-ver" data-reject="' + esc(s.id) + '">' + (admin ? 'Recusar' : 'Cancelar') + '</button></div></article>';
      }).join('') + '</div></section>';
  }
  function renderBody() {
    owned = ctxMap();
    var body = $('#sl-body');
    document.documentElement.style.setProperty('--cols', st.cols);
    if (isHome()) { body.innerHTML = renderHome(); return; }
    var list = st.organize ? customSort(baseList()) : viewList();
    body.innerHTML = st.mode === 'binder' ? renderBinderView(list) : st.mode === 'table' ? renderTable(list) : st.mode === 'dash' ? renderDash(list) : renderGrid(list);
  }
  function renderAll() { owned = ctxMap(); banner(); renderHero(); renderControls(); renderBody(); renderSide(); rotuloVoltar(); }
  function banner() {
    if (SHARE_TOK) { showBanner(SHARE ? 'Fichário compartilhado no MyDeck — somente para ver. <a href="moedas.html">Abrir os meus Moedas</a>' : ''); return; }
    if (!loaded && !mineLoaded) return;
    showBanner(loggedIn() ? '' : COOP_TOK ? 'Você recebeu um convite para um fichário cooperativo. <a href="./">Entre no MyDeck</a> e abra o link de novo para aceitar.' : 'Você ainda não entrou. <a href="./">Entre no MyDeck</a> e volte aqui para ver e marcar as suas moedas.');
    var u = $('#sl-user'); try { var cu = currentUser; u.textContent = cu ? ((cu.user_metadata && (cu.user_metadata.name || cu.user_metadata.full_name)) || (cu.email || '').split('@')[0]) : ''; } catch (e) { }
  }
  function showBanner(html) { var b = $('#sl-banner'); b.innerHTML = html; b.hidden = !html; }

  // ── janelas ──
  function sheet(title, html, cls) {
    var z = $('#sl-zoom'); if (z) z.remove();
    var ov = $('#sl-overlay'); ov.classList.remove('is-drawer');
    ov.innerHTML = '<div class="fn-sheet' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="fn-sheet-h"><h3>' + esc(title) + '</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + html + '</div></div>';
    ov.hidden = false; document.body.style.overflow = 'hidden';
  }
  function closeSheet() { var ov = $('#sl-overlay'); ov.hidden = true; ov.innerHTML = ''; ov.classList.remove('is-drawer'); document.body.style.overflow = ''; detailId = null; }

  // detalhe da moeda (mesmo formato do detalhe da carta nos Fichários)
  var detailId = null;
  // 24/12/2026: setas no detalhe para ir à anterior/próxima (mesma ordem e filtros da tela)
  function detNavList() {
    var out = [], seen = {};
    try { (st.organize ? [] : viewList()).forEach(function (s) { var k = String(s.id); if (!seen[k]) { seen[k] = 1; out.push(k); } }); } catch (e) { }
    if (!out.length) $$('#sl-body [data-open]').forEach(function (el) { var k = String(el.dataset.open); if (k && !seen[k]) { seen[k] = 1; out.push(k); } });
    return out;
  }
  function placeDetNav(id) {
    var sh = $('#sl-overlay .fn-sheet-detail'); if (!sh) return;
    var old = $('.fn-detnav', sh); if (old) old.remove();
    var l = detNavList(), i = l.indexOf(String(id)); if (i < 0 || l.length < 2) return;
    var arrow = function (d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (d < 0 ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6') + '"/></svg>'; };
    sh.insertAdjacentHTML('beforeend', '<div class="fn-detnav"><button type="button" class="fn-detnav-b is-prev" data-detnav="' + esc(l[i - 1] || '') + '"' + (i > 0 ? '' : ' disabled') + ' aria-label="Anterior">' + arrow(-1) + '</button>' +
      '<span class="fn-detnav-c">' + (i + 1) + ' de ' + l.length + '</span>' +
      '<button type="button" class="fn-detnav-b is-next" data-detnav="' + esc(l[i + 1] || '') + '"' + (i < l.length - 1 ? '' : ' disabled') + ' aria-label="Próxima">' + arrow(1) + '</button></div>');
  }
  function detGo(dir) { var b = $('#sl-overlay .fn-detnav-b.' + (dir < 0 ? 'is-prev' : 'is-next')); if (b && !b.disabled) b.click(); }
  document.addEventListener('click', function (e) {
    var nb = e.target.closest && e.target.closest('[data-detnav]'); if (!nb) return;
    e.preventDefault(); e.stopPropagation();
    if (!nb.disabled && nb.dataset.detnav) { var sb = $('#sl-overlay .fn-sheet-b'); if (sb) sb.scrollTop = 0; openDetail(nb.dataset.detnav); }
  }, true);
  document.addEventListener('keydown', function (e) {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || $('#sl-zoom')) return;
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
    var ov = $('#sl-overlay'); if (!ov || ov.hidden || !$('.fn-sheet-detail', ov) || !detailId) return;
    e.preventDefault(); e.stopImmediatePropagation(); detGo(e.key === 'ArrowLeft' ? -1 : 1);
  }, true);
  var swX = null, swY = null;
  document.addEventListener('touchstart', function (e) { var ov = $('#sl-overlay'); if (!ov || ov.hidden || !detailId || !e.target.closest('.fn-detail-top')) { swX = null; return; } swX = e.touches[0].clientX; swY = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', function (e) { if (swX == null) return; var t = e.changedTouches[0], dx = t.clientX - swX, dy = t.clientY - swY; swX = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) detGo(dx < 0 ? 1 : -1); }, { passive: true });
  // 24/12/2026: preço da moeda. Estimativa pela faixa do tipo (coin_prices.js), igual para todas do tipo; quem tem a
  // moeda pode trocar pelo próprio valor (meta.v, por unidade), que passa a valer no lugar da estimativa no Dashboard.
  function brl(v) { return 'R$' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function coinPriceLine(s) {
    var t = typeof window.mdCoinTier === 'function' ? window.mdCoinTier(s) : null; if (!t) return '';
    var m = !SHARE_TOK && mineOwned[s.id] ? mineMeta[s.id] : null, mine = m && m.v > 0;
    return '<br>' + (mine ? 'Seu valor: <b>' + brl(m.v) + '</b> <small class="sl-ref">(estimativa ' + brl(t.price) + ')</small>'
      : 'Estimativa: <b>' + brl(t.price) + '</b> <small class="sl-ref" title="Valor aproximado, igual para todas as moedas deste tipo, tirado de anúncios">(' + esc(t.label) + ')</small>');
  }
  function coinValueBox(id) {
    if (SHARE_TOK || !mineOwned[id] || !loggedIn()) return '';
    var s = byId[id], t = typeof window.mdCoinTier === 'function' ? window.mdCoinTier(s) : null; if (!t) return '';
    var m = mineMeta[id], v = m && m.v > 0 ? m.v : '';
    return '<div class="fn-vb-sub sl-valbox"><div class="fn-cond-t">Valor da sua moeda</div>' +
      '<small class="fn-cond-hint">A estimativa é ' + brl(t.price) + ' (' + esc(t.label) + '). Se você sabe quanto a sua vale, troque aqui: esse valor entra no Dashboard no lugar da estimativa.</small>' +
      '<div class="fn-row" style="margin-top:6px;gap:6px;align-items:center"><label style="display:flex;align-items:center;gap:4px">R$ <input type="number" inputmode="decimal" min="0" step="0.01" class="origem-field" style="width:110px" data-cval="' + esc(id) + '" value="' + esc(v) + '" placeholder="' + t.price + '" aria-label="Valor da sua moeda em reais, por unidade"></label>' +
      '<button type="button" class="fn-btn is-alt" data-cvalsave="' + esc(id) + '">Salvar valor</button>' +
      (v ? '<button type="button" class="fn-chip" data-cvalclear="' + esc(id) + '">Usar a estimativa</button>' : '') + '</div></div>';
  }
  function setCoinValue(id, v) {
    if (SHARE_TOK || !mineOwned[id]) return;
    var m = metaOf(id); v = Math.round((Number(String(v).replace(',', '.')) || 0) * 100) / 100;
    if (v > 0 && v <= 999999) m.v = v; else delete m.v;
    openDetail(id); saveCoin(id); toast(m.v ? 'Valor salvo: ' + brl(m.v) + ' por unidade.' : 'Voltou a usar a estimativa.');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-cvalsave],[data-cvalclear]'); if (!b) return;
    e.preventDefault();
    if (b.hasAttribute('data-cvalclear')) { setCoinValue(b.getAttribute('data-cvalclear'), 0); return; }
    var id = b.getAttribute('data-cvalsave'), inp = document.querySelector('[data-cval="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    setCoinValue(id, inp ? inp.value : 0);
  });
  document.addEventListener('keydown', function (e) {
    var inp = e.target && e.target.closest && e.target.closest('[data-cval]'); if (!inp || e.key !== 'Enter') return;
    e.preventDefault(); setCoinValue(inp.getAttribute('data-cval'), inp.value);
  });
  function openDetail(id) {
    var s = byId[id]; if (!s) return;
    if (SHARE_TOK) { openShareDetail(id); return; }
    detailId = id;
    owned = ctxMap();
    var on = !!owned[id], qty = owned[id] || 0, cb = curBinder(), inCur = !!(cb && (cb.coin_ids || []).indexOf(id) >= 0), inB = viewKind() === 'binder' && inCur;
    var fv = favBinder(), isFv = !!(fv && (fv.coin_ids || []).indexOf(id) >= 0);
    var html = '<div class="fn-detail">' +
      '<div class="fn-detail-top"><button type="button" class="fn-detail-img sl-detail-img" data-bigimg="' + esc(id) + '" aria-label="Ampliar a moeda">' + img(s, s.name) + '</button>' +
      '<div class="fn-detail-info"><h4>' + esc(s.name) + '</h4><p>' + esc(s.category) + ' · ' + esc(s.region) + (s.year ? ' · ' + s.year : '') + '<br>Série: <a href="#" data-go="s:' + esc(s.series) + '"><b>' + esc(s.series) + '</b></a>' +
      coinPriceLine(s) +
      (pokesOf(s).length ? '<br>Pokémon: ' + pokesOf(s).map(function (pn) { return '<a href="#" class="sl-pk" data-go="p:' + esc(pn) + '">' + esc(pn) + '</a>'; }).join(' ') : '') +
      (tagsOf(s).length ? '<br>' + tagsOf(s).map(function (t) { return '<span class="sl-tag">#' + esc(t) + '</span>'; }).join('') : '') +
      (inCur ? '<br>Fichário: <b>' + esc(cb.name) + '</b>' : '') + '</p></div></div>' +
      '<div class="fn-vblocks"><div class="fn-vb' + (on ? ' is-on' : '') + '"><div class="fn-vb-h"><span class="fn-vb-n"><b>' + (on ? '✓' : '—') + '</b>' + (inB ? (on ? 'Marcada neste fichário' : 'Não marcada neste fichário') : (on ? 'Na sua coleção' : 'Você ainda não tem')) + '</span>' +
      '<span class="fn-q"><button type="button" data-qty="-1" aria-label="Menos uma unidade"' + (on ? '' : ' disabled') + '>−</button><output aria-live="polite">' + qty + '</output><button type="button" data-qty="1" aria-label="Mais uma unidade">+</button></span></div>' +
      (mineOwned[id] && !SHARE_TOK && (on || viewKind() !== 'binder') ? copyBlocks(id) + coinValueBox(id) : '') + '</div></div>';
    if (loggedIn()) {
      html += '<div class="fn-dexact">' +
        '<button type="button" class="fn-btn is-alt sl-favbtn' + (isFv ? ' is-on' : '') + '" data-act="fav" aria-pressed="' + isFv + '">' + I('star', 14) + ' ' + (isFv ? 'Nos Favoritos' : 'Favoritar') + '</button>' +
        '<button type="button" class="fn-btn is-alt" data-act="followdetail" data-series="' + esc(s.series) + '">' + I('star', 14) + ' ' + (goals[s.series] ? 'Seguindo a série' : 'Seguir a série') + '</button>' +
        (inCur && !cb._ph ? '<button type="button" class="fn-btn is-alt sl-rm" data-bput="' + esc(cb.id) + '">' + I('trash', 14) + ' Remover de “' + esc(cb.name) + '”</button>' : '') +
        '<button type="button" class="fn-btn is-alt" data-act="member">' + I('folder', 14) + ' ' + 'Guardar em fichário…' + '</button></div>';
    }
    var ov = $('#sl-overlay');
    if (!ov.hidden && $('.fn-sheet-detail', ov)) { $('.fn-sheet-b', ov).innerHTML = html; $('.fn-sheet-h h3', ov).textContent = s.name; detailId = id; placeDetNav(id); return; }
    sheet(s.name, html, 'fn-sheet-detail sl-dsheet'); detailId = id; placeDetNav(id);
  }
  // 19/12/2026: detalhe só para ver, no link compartilhado (sem a origem, que é pessoal)
  function openShareDetail(id) {
    var s = byId[id]; if (!s) return;
    detailId = id;
    var qty = shareOwned[id] || 0, on = qty > 0, m = shareMeta[id], lines = [];
    if (on) {
      var ls = m ? m.lots.reduce(function (a, l) { return a + l.q; }, 0) : 0;
      lines.push({ c: m ? m.c : '', cap: m ? m.cap : false, q: Math.max(1, qty - ls) });
      if (m) m.lots.forEach(function (l) { lines.push(l); });
    }
    var rows = on ? '<ul class="fn-ro-list">' + lines.map(function (l) {
      var tag = l.c ? '<span class="fn-cond sl-c-' + esc(l.c) + '">' + esc(l.c) + '</span>' : '<span class="fn-cond c-none">—</span>';
      return '<li>' + tag + '<span class="fn-ro-txt">' + esc(l.c ? condLbl(l.c) : 'Sem qualidade marcada') + (l.cap ? '<small>Em cápsula ou protetor</small>' : '') + '</span><b class="fn-ro-q">×' + l.q + '</b></li>';
    }).join('') + '</ul>' : '<p class="fn-ro-miss">Ainda não está na coleção.</p>';
    var html = '<div class="fn-detail">' +
      '<div class="fn-detail-top"><button type="button" class="fn-detail-img sl-detail-img" data-bigimg="' + esc(id) + '" aria-label="Ampliar a imagem">' + img(s, s.name) + '</button>' +
      '<div class="fn-detail-info"><h4>' + esc(s.name) + '</h4><p>' + esc(s.category || '') + (s.region ? ' · ' + esc(s.region) : '') + (s.year ? ' · ' + s.year : '') +
      (s.series ? '<br>Série: <b>' + esc(s.series) + '</b>' : '') +
      (pokesOf(s).length ? '<br>Pokémon: ' + pokesOf(s).map(function (pn) { return '<span class="sl-pk">' + esc(pn) + '</span>'; }).join(' ') : '') + '</p></div></div>' +
      '<div class="fn-vblocks fn-ro"><div class="fn-vb fn-ro-vb' + (on ? ' is-on' : '') + '"><div class="fn-vb-h"><span class="fn-vb-n">' + (on ? 'Na coleção' : 'Na coleção') + '</span>' +
      '<span class="fn-ro-pill' + (on ? ' is-on' : '') + '">' + (on ? '✓ ' + qty + (qty > 1 ? ' unidades' : ' unidade') : 'Falta') + '</span></div>' + rows + '</div></div></div>';
    sheet(s.name, html, 'fn-sheet-detail sl-dsheet'); detailId = id; placeDetNav(id);
  }
  function openMember(id) {
    var s = byId[id]; if (!s) return;
    detailId = id;
    sheet('Guardar em fichário', '<p class="fn-note">' + esc(s.name) + '</p><div class="fn-acts">' + binders.filter(function (b) { return !isFavB(b); }).map(function (b) {
      var inThis = (b.coin_ids || []).indexOf(id) >= 0;
      return '<button type="button" class="fn-act' + bCls(b) + '"' + bColors(b) + ' data-bput="' + esc(b.id) + '" aria-pressed="' + inThis + '"><span class="em">' + (inThis ? I('check', 20) : I('book', 20)) + '</span><span><b>' + esc(b.name) + '</b><small>' + (inThis ? 'Já está aqui — toque para tirar' : plural(binderList(b).length, 'moeda')) + '</small></span></button>';
    }).join('') + '<button type="button" class="fn-act" data-act="bnew" data-with="' + esc(id) + '"><span class="em">' + I('plus', 20) + '</span><span><b>Novo fichário</b><small>Cria um fichário já com esta moeda</small></span></button>' +
      '<button type="button" class="fn-act" data-open="' + esc(id) + '"><span class="em">‹</span><span><b>Voltar à moeda</b></span></button></div>');
    detailId = id;
  }
  function bigImage(id) {
    var s = byId[id]; if (!s) return;
    var z = document.createElement('div'); z.id = 'sl-zoom'; z.tabIndex = -1; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', 'Imagem ampliada de ' + s.name);
    z.innerHTML = '<img referrerpolicy="no-referrer" alt="' + esc(s.name) + '" src="' + esc(s.image_url) + '"><button type="button" class="fn-x" aria-label="Fechar">×</button>';
    z.addEventListener('click', function () { z.remove(); rotuloVoltar(); });
    document.body.appendChild(z); z.focus(); armarVoltar();
  }
  function zoom(id) { bigImage(id); }

  // ferramentas (engrenagem), como nos Fichários
  function openTools() {
    var list = viewList(), miss = list.filter(function (s) { return !owned[s.id]; }).length, have = list.length - miss, k = viewKind(), m = curSeries(), b = curBinder();
    var act = function (a, ico, t, sub, dis) { return '<button type="button" class="fn-act" data-act="' + a + '"' + (dis ? ' disabled' : '') + '><span class="em">' + I(ico, 20) + '</span><span><b>' + t + '</b><small>' + sub + '</small></span></button>'; };
    if (SHARE_TOK) {
      sheet('Ferramentas', '<div class="fn-acts">' + act('shareimg', 'image', 'Gerar imagem', 'Cria uma imagem única com as moedas (coletadas, faltantes ou todas) para baixar ou enviar', !list.length && !baseList().length) +
        act('copy', 'clipboard', 'Copiar lista (texto)', plural(list.length, 'moeda') + ' como estão na tela, com ✅ e ❌', !list.length) + '</div>');
      return;
    }
    var shareWhat = k === 'binder' ? 'fichário' : k === 'series' ? 'série' : 'coleção';
    sheet('Ferramentas', '<div class="fn-acts">' +
      act('share', 'link', 'Compartilhar ' + shareWhat, 'Gera um link (e QR code) só para ver, sem precisar de login', !loggedIn() || !baseList().length) +
      act('shareimg', 'image', 'Gerar imagem ' + (k === 'binder' ? 'do fichário' : k === 'series' ? 'da série' : 'da coleção'), 'Cria uma imagem única com as moedas (coletadas, faltantes ou todas) para baixar ou enviar', !baseList().length) +
      act('bulkon', 'check', 'Marcar várias de uma vez', 'Marca como suas as ' + plural(miss, 'moeda visível', 'moedas visíveis') + ' que faltam' + (filtered() ? ' (com os filtros atuais)' : ''), !miss || !loggedIn()) +
      act('bulkoff', 'x', 'Desmarcar várias de uma vez', 'Desmarca as ' + plural(have, 'moeda visível', 'moedas visíveis') + ' que você tem' + (filtered() ? ' (com os filtros atuais)' : ''), !have || !loggedIn()) +
      act('copy', 'clipboard', 'Copiar lista (texto)', plural(list.length, 'moeda') + ' como estão na tela, com ✅ e ❌, pronto para colar', !list.length) +
      (canOrganize() ? act('organize', 'repeat', 'Organizar', 'Abre o modo foco para mudar a ordem das moedas nos bolsos (fica salva como “Personalizada”)') : '') +
      (k === 'series' && m ? act('follow', 'star', goals[m.name] ? 'Deixar de seguir a série' : 'Seguir a série', goals[m.name] ? 'Tira a série de “Séries que sigo”' : 'A série aparece em “Séries que sigo”, na tela inicial', !loggedIn()) : '') +
      (k === 'binder' && b ? act('badd', 'plus', binderList(b).length ? 'Editar moedas' : 'Adicionar moedas', 'Escolher as moedas deste fichário em qualquer série') +
        act('btadd', 'layers', 'Adicionar moedas em lote', 'Adiciona todas as moedas de uma série ou com um Pokémon (todas, só as que você tem ou só as que faltam)', !loggedIn()) +
        act('btrem', 'trash', 'Remover moedas em lote', 'Remove por série, por Pokémon ou todas do fichário (dá para desfazer)', !loggedIn() || !binderList(b).length) +
        (!b._ph ? act('coop', 'share', coopOf(b) ? 'Fichário cooperativo' : 'Cooperar com outra pessoa', coopOf(b) ? 'Ver as pessoas, gerar o link de convite ou sair' : 'Gera um link para até 4 pessoas marcarem e editarem este fichário com você') : '') +
        (isFavB(b) ? act('bedit', 'settings', 'Cor do fichário', 'Os Favoritos são fixos: dá para mudar só a cor') : act('bedit', 'settings', 'Nome / cor / excluir', 'Renomear, mudar a cor ou excluir este fichário')) : '') +
      act('suggest', 'plus', 'Sugerir moeda', 'Envia uma moeda que falta no catálogo (aparece depois da aprovação)', !loggedIn()) +
      '</div>');
  }
  async function bulk(on) {
    if (!loggedIn() || SHARE_TOK) return;
    var ids = viewList().filter(function (s) { return on ? !owned[s.id] : owned[s.id]; }).map(function (s) { return s.id; });
    if (!ids.length) return;
    if (!confirm((on ? 'Marcar ' : 'Desmarcar ') + plural(ids.length, 'moeda') + (viewKind() === 'binder' ? ' neste fichário' : '') + '?' + (on ? '' : ' As quantidades dessas moedas também são apagadas.'))) return;
    closeSheet();
    if (viewKind() === 'binder') {
      var bb = curBinder(); if (!bb || bb._ph) return; var mm = bOwned(bb);
      ids.forEach(function (id) { if (on) mm[id] = 1; else delete mm[id]; markOwned(bb, id, on ? 1 : 0); });
      renderAll(); toast((on ? 'Marcadas neste fichário: ' : 'Desmarcadas neste fichário: ') + plural(ids.length, 'moeda') + '.'); return;
    }
    ids.forEach(function (id) { if (on) owned[id] = 1; else delete owned[id]; });
    renderAll();
    var ok = true;
    for (var i = 0; i < ids.length && ok; i += 200) {
      var part = ids.slice(i, i + 200);
      var r = on ? await sbClient.from('user_coins').insert(part.map(function (id) { return { user_id: uid(), coin_id: id, qty: 1 }; }))
        : await sbClient.from('user_coins').delete().eq('user_id', uid()).in('coin_id', part);
      if (r.error) { console.error('[moedas]', r.error); ok = false; }
    }
    if (!ok) { await loadMine(); renderAll(); toast('Não foi possível salvar tudo. Recarreguei a sua coleção.'); return; }
    toast((on ? 'Marcadas: ' : 'Desmarcadas: ') + plural(ids.length, 'moeda') + '.');
  }
  function copyList() {
    var list = viewList(), title = viewKind() === 'series' ? curSeries().name : viewKind() === 'binder' ? curBinder().name : viewKind() === 'poke' && curPoke() ? 'Moedas com ' + curPoke().name : viewKind() === 'share' && SHARE ? SHARE.title : 'Todas as moedas';
    var txt = title + ' — ' + prog(list).have + '/' + list.length + '\n' + list.map(function (s) { return (owned[s.id] ? '✅ ' : '❌ ') + s.name + (s.year ? ' (' + s.year + ')' : '') + (owned[s.id] > 1 ? ' ×' + owned[s.id] : ''); }).join('\n');
    var done = function () { closeSheet(); toast('Lista copiada.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt); done(); });
    else { fallbackCopy(txt); done(); }
  }
  function fallbackCopy(t) { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) { } a.remove(); }

  // ── compartilhar (link + QR code) e gerar imagem — como nos Fichários ──
  function viewTitle() {
    var k = viewKind();
    return k === 'series' && curSeries() ? curSeries().name : k === 'binder' && curBinder() ? curBinder().name : k === 'poke' && curPoke() ? 'Moedas com ' + curPoke().name : k === 'share' && SHARE ? SHARE.title : 'Todas as moedas';
  }
  // a lista inteira da tela (sem busca nem filtros), na ordem escolhida
  function sortedBase() {
    var keep = { q: st.q, status: st.status, cond: st.cond, orig: st.orig, region: st.region, cat: st.cat, year: st.year };
    st.q = ''; st.status = 'all'; st.cond = ''; st.orig = ''; st.region = ''; st.cat = ''; st.year = '';
    try { return viewList(); } finally { st.q = keep.q; st.status = keep.status; st.cond = keep.cond; st.orig = keep.orig; st.region = keep.region; st.cat = keep.cat; st.year = keep.year; }
  }
  function listWithStatus(status) { var keep = st.status; st.status = status; try { return viewList(); } finally { st.status = keep; } }
  function statusSel(id, cur) {
    return '<select id="' + id + '"><option value="miss"' + (cur === 'miss' ? ' selected' : '') + '>Só faltantes</option><option value="have"' + (cur === 'have' ? ' selected' : '') + '>Só coletadas</option>' +
      '<option value="all"' + (cur === 'all' ? ' selected' : '') + '>Todas (coletadas e faltantes)</option></select>';
  }

  // 22/12/2026: filtros ativos podem ir junto no link (parâmetros f_* na URL, aplicados por quem abre).
  // "Só faltantes/coletadas" já tem a própria escolha ("Abrir mostrando") e a ordem já vai na lista do link.
  function activeFilters() {
    var out = [];
    if (st.cond) out.push({ k: 'f_qc', v: st.cond, t: 'Qualidade ' + st.cond + ' · ' + condLbl(st.cond) });
    if (st.q) out.push({ k: 'f_q', v: st.q.slice(0, 60), t: 'Busca “' + st.q.slice(0, 30) + '”' });
    if (st.region) out.push({ k: 'f_rg', v: st.region, t: 'Região ' + st.region });
    if (st.cat) out.push({ k: 'f_ct', v: st.cat, t: 'Categoria ' + st.cat });
    if (st.year) out.push({ k: 'f_yr', v: st.year, t: 'Ano ' + st.year });
    return out;
  }
  function filtersBoxHtml() {
    var af = activeFilters(); if (!af.length) return '';
    return '<label class="fn-chk fn-share-f"><input type="checkbox" id="fn-share-f" checked> Levar os filtros ativos no link<small>' + af.map(function (f) { return esc(f.t); }).join(' · ') + '</small></label>';
  }
  function withFilters(url) {
    var box = $('#fn-share-f'); if (!box || !box.checked) return url;
    var u = new URL(url); activeFilters().forEach(function (f) { u.searchParams.set(f.k, f.v); }); return u.href;
  }
  function applyLinkFilters() {
    try {
      var q = new URLSearchParams(location.search), v;
      if ((v = q.get('f_qc')) && condOk(v)) st.cond = v;
      if ((v = q.get('f_q'))) { st.q = v.slice(0, 60); var qi = $('#sl-q'); if (qi) qi.value = st.q; }
      if ((v = q.get('f_rg'))) st.region = v.slice(0, 40);
      if ((v = q.get('f_ct'))) st.cat = v.slice(0, 40);
      if ((v = q.get('f_yr')) && /^\d{4}$/.test(v)) st.year = v;
    } catch (e) { }
  }
  var shareUrl = '';
  function openShare() {
    if (SHARE_TOK) return;
    if (!loggedIn()) { toast('Entre no MyDeck para gerar um link de compartilhamento.'); return; }
    var list = sortedBase(); if (!list.length) { toast('Não há moedas para compartilhar aqui.'); return; }
    shareUrl = '';
    var k = viewKind(), what = k === 'binder' ? 'fichário' : k === 'series' ? 'série' : 'coleção';
    sheet('Compartilhar ' + what, '<div class="fn-form"><p class="fn-note"><b>' + esc(viewTitle()) + '</b> · ' + plural(list.length, 'moeda') +
      '<br>Quem abrir o link vê estas moedas e quais você tem, somente leitura e sem precisar de login. As marcações acompanham a sua coleção.</p>' +
      '<label>Abrir mostrando' + statusSel('sl-share-filter', st.status) + '</label>' + filtersBoxHtml() +
      '<label>Como mostrar<select id="sl-share-mode"><option value="grid">Grade</option><option value="binder">Fichário (bolsos)</option><option value="table">Tabela</option></select></label>' +
      '<button type="button" class="fn-btn" id="fn-share-go" data-act="sharerun">' + I('link', 14) + ' Gerar link e QR code</button>' +
      '<div id="fn-share-out" hidden><input id="fn-share-url" type="text" readonly aria-label="Link"><canvas id="fn-share-qr" width="220" height="220"></canvas>' +
      '<button type="button" class="fn-btn" data-act="sharecopy">' + I('clipboard', 14) + ' Copiar link</button><button type="button" class="fn-btn is-alt" data-act="sharewa">' + I('message', 14) + ' Enviar pelo WhatsApp</button></div></div>');
    $('#sl-share-mode').value = st.mode === 'dash' ? 'grid' : st.mode;
  }
  async function runShare() {
    var go = $('#fn-share-go'); if (!go || go.disabled) return;
    go.disabled = true; go.textContent = 'Gerando…';
    try {
      var k = viewKind(), c = bC(curBinder());
      var payload = {
        title: viewTitle().replace(/[<>]/g, '').trim().slice(0, 120) || 'Moedas',
        kind: k === 'binder' ? 'binder' : k === 'series' ? 'series' : k === 'poke' ? 'poke' : 'all',
        filter: $('#sl-share-filter').value, view_mode: $('#sl-share-mode').value, pocket: String(st.pocket),
        color: c.c1 || null, color2: c.c2 || null,
        binder_id: k === 'binder' && curBinder() && !curBinder()._ph ? curBinder().id : null,
        coin_ids: sortedBase().slice(0, 3000).map(function (s) { return s.id; })
      };
      var r = await sbClient.from('coin_shares').insert(payload).select('token').single();
      if (r.error || !r.data) throw r.error || new Error('sem token');
      shareUrl = withFilters(new URL('moedas.html?s=' + encodeURIComponent(r.data.token), location.href).href);
      $('#fn-share-url').value = shareUrl; $('#fn-share-out').hidden = false; go.hidden = true;
      var qr = $('#fn-share-qr');
      if (qr && window.QRCode) QRCode.toCanvas(qr, shareUrl, { width: 220, margin: 1, color: { dark: '#24211c', light: '#ffffff' } }, function () { });
      else if (qr) qr.hidden = true;
    } catch (e) {
      console.error('[moedas] link', e);
      go.disabled = false; go.innerHTML = I('link', 14) + ' Gerar link e QR code';
      toast(e && /Muitos links/.test(e.message || '') ? e.message : 'Não foi possível gerar o link. Tente de novo.');
    }
  }
  function copyShare() {
    var inp = $('#fn-share-url'); if (!inp || !inp.value) return;
    var done = function () { toast('Link copiado!'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { fallbackCopy(inp.value); done(); });
    else { fallbackCopy(inp.value); done(); }
  }
  function waShare() {
    if (!shareUrl) return;
    window.open('https://wa.me/?text=' + encodeURIComponent('Minhas moedas — ' + viewTitle() + ' no MyDeck: ' + shareUrl), '_blank', 'noopener');
  }

  // imagem única com as moedas (grade automática), para baixar, copiar ou enviar
  function imgCols(n) {
    if (n <= 1) return 1; if (n <= 4) return 2;
    return Math.max(3, Math.min(n > 300 ? 24 : 12, Math.round(Math.sqrt(n * 1.4))));
  }
  function openShareImg() {
    var title = viewTitle();
    sheet('Gerar imagem', '<div class="fn-form"><p class="fn-note">Gera uma imagem única em alta qualidade com as moedas de <b>' + esc(title) + '</b>, em grade automática. A busca e os filtros da tela também valem.</p>' +
      '<label>Quais moedas incluir' + statusSel('sl-simg-filter', st.status) + '</label>' +
      '<label class="sl-check"><input type="checkbox" id="sl-simg-qty" checked><span>Mostrar quantidade (ex.: ×2)</span></label>' +
      '<label class="sl-check"><input type="checkbox" id="sl-simg-names" checked><span>Mostrar o nome de cada moeda</span></label>' +
      '<div class="fn-warn" id="sl-simg-info"></div>' +
      '<div class="sl-simg-btns"><button type="button" class="fn-btn" data-act="shareimgrun">' + I('image', 14) + ' Baixar PNG</button>' +
      '<button type="button" class="fn-btn is-alt" data-act="shareimgcopy">' + I('clipboard', 14) + ' Copiar imagem</button>' +
      (navigator.canShare ? '<button type="button" class="fn-btn is-alt" data-act="shareimgsend">' + I('share', 14) + ' Enviar…</button>' : '') + '</div></div>');
    var upd = function () {
      var l = listWithStatus($('#sl-simg-filter').value);
      $('#sl-simg-info').textContent = l.length ? plural(l.length, 'moeda') + ' · ' + plural(imgCols(l.length), 'coluna') : 'Nenhuma moeda com essa opção.';
      $$('#sl-overlay [data-act^="shareimg"]').forEach(function (b) { b.disabled = !l.length; });
    };
    $('#sl-simg-filter').addEventListener('change', upd); upd();
  }
  function loadImg(src) {
    return new Promise(function (res) {
      var im = new Image(), t = setTimeout(function () { res(null); }, 20000);
      im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = function () { clearTimeout(t); res(im); }; im.onerror = function () { clearTimeout(t); res(null); };
      im.src = src;
    });
  }
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function fitText(ctx, t, max) { if (ctx.measureText(t).width <= max) return t; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }
  async function buildMoedasImage(list, status, showQty, showNames, onProg) {
    var n = list.length, cols = imgCols(n), rows = Math.ceil(n / cols);
    var css = getComputedStyle(document.documentElement), dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var C = dark ? { bg: '#1c1c1c', card: '#2b2b2b', text: '#f2efe8', sub: '#a3a3a3', line: '#3a3a3a' } : { bg: '#f7f3e9', card: '#ffffff', text: '#24211c', sub: '#6b665c', line: '#e2d9c6' };
    C.accent = (css.getPropertyValue('--accent') || '').trim() || '#d4a017';
    var FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    var cw = 240, ih = 336, nh = showNames ? 40 : 0, ch = ih + nh, gap = 16, pad = 40, headH = 168, footH = 60;
    var W = pad * 2 + cols * cw + (cols - 1) * gap, H = headH + rows * ch + (rows - 1) * gap + footH + pad;
    var sc = Math.min(1, 16000 / W, 16000 / H, Math.sqrt(120e6 / (W * H)));
    // imagens: 8 por vez
    var imgs = new Array(n), next = 0, done = 0;
    async function worker() { while (next < n) { var i = next++; imgs[i] = await loadImg(list[i].image_url); done++; if (onProg) onProg(done); } }
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker(), worker(), worker()]);
    var cv = document.createElement('canvas'); cv.width = Math.round(W * sc); cv.height = Math.round(H * sc);
    var ctx = cv.getContext('2d'); ctx.scale(sc, sc);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    // cabeçalho: título, resumo e barra de progresso (da tela, com os filtros)
    var p = prog(listWithStatus('all'));
    ctx.fillStyle = C.text; ctx.font = '700 40px ' + FONT; ctx.textBaseline = 'alphabetic';
    ctx.fillText(fitText(ctx, viewTitle(), W - pad * 2), pad, pad + 38);
    var sub = (status === 'miss' ? plural(n, 'moeda faltando', 'moedas faltando') : status === 'have' ? plural(n, 'moeda coletada', 'moedas coletadas') : plural(n, 'moeda')) +
      ' · ' + p.have + ' de ' + p.total + ' coletadas (' + p.pct + '%) · ' + new Date().toLocaleDateString('pt-BR');
    ctx.fillStyle = C.sub; ctx.font = '500 20px ' + FONT; ctx.fillText(fitText(ctx, sub, W - pad * 2), pad, pad + 72);
    var bw = W - pad * 2; ctx.fillStyle = C.line; rrect(ctx, pad, pad + 88, bw, 10, 5); ctx.fill();
    if (p.pct) { ctx.fillStyle = C.accent; rrect(ctx, pad, pad + 88, Math.max(10, bw * p.pct / 100), 10, 5); ctx.fill(); }
    var canFilter = 'filter' in ctx;
    for (var i = 0; i < n; i++) {
      var s = list[i], x = pad + (i % cols) * (cw + gap), y = headH + Math.floor(i / cols) * (ch + gap), have = !!owned[s.id], dim = status === 'all' && !have;
      ctx.fillStyle = C.card; rrect(ctx, x, y, cw, ch, 12); ctx.fill();
      var bx = x + 8, by = y + 8, bwi = cw - 16, bh = ih - 16, im = imgs[i];
      ctx.save(); rrect(ctx, bx, by, bwi, bh, 8); ctx.clip();
      if (im && im.naturalWidth) {
        var r = Math.min(bwi / im.naturalWidth, bh / im.naturalHeight), dw = im.naturalWidth * r, dh = im.naturalHeight * r;
        if (dim) { ctx.globalAlpha = 0.42; if (canFilter) ctx.filter = 'grayscale(1)'; }
        ctx.drawImage(im, bx + (bwi - dw) / 2, by + (bh - dh) / 2, dw, dh);
        ctx.globalAlpha = 1; if (canFilter) ctx.filter = 'none';
      } else {
        ctx.fillStyle = C.line; ctx.fillRect(bx, by, bwi, bh);
        ctx.fillStyle = C.sub; ctx.font = '600 16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(fitText(ctx, s.name, bwi - 20), bx + bwi / 2, by + bh / 2); ctx.textAlign = 'left';
      }
      ctx.restore();
      if (status === 'all' && have) { ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(x + 26, y + 26, 15, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 18px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('✓', x + 26, y + 32); ctx.textAlign = 'left'; }
      if (showQty && owned[s.id] > 1) {
        var q = '×' + owned[s.id]; ctx.font = '800 18px ' + FONT; var qw = ctx.measureText(q).width + 18;
        ctx.fillStyle = 'rgba(0,0,0,.72)'; rrect(ctx, x + cw - qw - 12, y + 12, qw, 28, 14); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(q, x + cw - qw - 3, y + 32);
      }
      if (showNames) { ctx.fillStyle = dim ? C.sub : C.text; ctx.font = '600 16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(fitText(ctx, s.name, cw - 20), x + cw / 2, y + ih + 22); ctx.textAlign = 'left'; }
    }
    // rodapé
    var fy = H - pad - footH / 2 + 22;
    ctx.fillStyle = C.accent; ctx.font = '800 22px ' + FONT; ctx.fillText('MyDeck · Moedas', pad, fy);
    ctx.fillStyle = C.sub; ctx.font = '500 20px ' + FONT; ctx.textAlign = 'right'; ctx.fillText('mydecktcg.com.br', W - pad, fy); ctx.textAlign = 'left';
    return await new Promise(function (res, rej) { try { cv.toBlob(function (b) { if (b) res(b); else rej(new Error('png')); }, 'image/png'); } catch (e) { rej(e); } });
  }
  function downloadBlob(blob, name) {
    var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
  }
  var simgBusy = false;
  async function runShareImg(how) {
    var sel = $('#sl-simg-filter'); if (simgBusy || !sel) return;
    var status = sel.value, list = listWithStatus(status); if (!list.length) return;
    var info = $('#sl-simg-info'), btns = $$('#sl-overlay [data-act^="shareimg"]');
    var name = ('MyDeck Moedas - ' + viewTitle()).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.png';
    simgBusy = true; btns.forEach(function (b) { b.disabled = true; });
    info.textContent = 'Carregando as imagens… 0 de ' + list.length;
    if (window.mdLogImage) window.mdLogImage('moedas');
    var make = buildMoedasImage(list, status, $('#sl-simg-qty').checked, $('#sl-simg-names').checked, function (k) { if (k < list.length) info.textContent = 'Carregando as imagens… ' + k + ' de ' + list.length; else info.textContent = 'Montando a imagem…'; });
    try {
      if (how === 'copy') {
        if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) throw new Error('sem-clipboard');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': make })]); // pedido feito ainda no toque, a imagem chega depois
        toast('Imagem copiada.');
      } else {
        var blob = await make;
        if (how === 'share') {
          var f = new File([blob], name, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: viewTitle() });
          else { downloadBlob(blob, name); toast('Imagem baixada.'); }
        } else { downloadBlob(blob, name); toast('Imagem baixada.'); }
      }
      info.textContent = plural(list.length, 'moeda') + ' na imagem.';
    } catch (e) {
      make.catch(function () { });
      if (e && e.name === 'AbortError') info.textContent = '';
      else { console.error('[moedas] imagem', e); info.textContent = how === 'copy' ? 'Este navegador não deixou copiar a imagem. Use “Baixar PNG”.' : 'Não foi possível gerar a imagem. Tente de novo.'; }
    } finally { simgBusy = false; btns.forEach(function (b) { b.disabled = false; }); }
  }

  // ── adicionar / remover moedas em lote no fichário personalizado (como nos Fichários) ──
  var batch = null;
  function batchStatusSel(add) {
    return '<label>Quais moedas<select id="sl-bt-st"><option value="all">Todas</option>' +
      (add ? '<option value="have">Só as que tenho na coleção</option><option value="miss">Só as que faltam na coleção</option>'
        : '<option value="have">Só as marcadas neste fichário</option><option value="miss">Só as não marcadas neste fichário</option>') + '</select></label>';
  }
  function batchMap() { return batch.kind === 'add' ? mineOwned : bOwned(batch.b); }
  function byStatus(list, stv, map) { map = map || owned; return stv === 'have' ? list.filter(function (s) { return map[s.id]; }) : stv === 'miss' ? list.filter(function (s) { return !map[s.id]; }) : list; }
  // a lista que o lote edita: a do fichário salvo ou, dentro de "Editar moedas", a seleção ainda não salva
  function batchIds() { return batch.fromPick && pick ? pick.sel : (batch.b.coin_ids || []); }
  function batchList() { return batchIds().map(function (id) { return byId[id]; }).filter(function (s) { return s && s.status === 'approved'; }); }
  // Pokémon pela busca: se o nome bate exatamente, só ele; senão, todos que contêm o texto
  function pokeMatch(q) {
    var k = norm(q.trim()); if (k.length < 2) return [];
    if (pokeMap[k]) return [pokeMap[k]];
    return Object.keys(pokeMap).filter(function (x) { return x.indexOf(k) >= 0; }).map(function (x) { return pokeMap[x]; });
  }
  function seriesCard(name, sub, sel) {
    return '<button type="button" class="fn-batch-set-card' + (sel ? ' is-selected' : '') + '" data-btser="' + esc(name) + '" role="option" aria-selected="' + sel + '">' +
      '<span class="em has-ico">' + I('layers') + '</span><span class="tx"><b>' + esc(name) + '</b><small>' + esc(sub) + '</small></span>' + (sel ? '<span class="fn-batch-chk" aria-hidden="true">✓</span>' : '') + '</button>';
  }
  function openBatch(kind, fromPick) {
    var b = fromPick && pick ? pick.b : curBinder(); if (!b || SHARE_TOK) return;
    if (!loggedIn()) { toast('Entre no MyDeck para editar o fichário.'); return; }
    batch = { kind: kind, b: b, mode: 'series', series: '', q: '', fromPick: !!(fromPick && pick) };
    var inB = batchList();
    if (kind === 'rem' && !inB.length) { toast(batch.fromPick ? 'A seleção ainda não tem moedas.' : 'Este fichário ainda não tem moedas.'); batch = null; return; }
    var add = kind === 'add';
    sheet((add ? 'Adicionar em lote · ' : 'Remover em lote · ') + b.name, '<div class="fn-form">' +
      '<div class="fn-seg" role="group" aria-label="Critério" id="sl-bt-mode"><button type="button" class="is-on" data-btmode="series">' + (add ? 'Série' : 'Por série') + '</button>' +
      '<button type="button" data-btmode="poke">Nome de Pokémon</button>' + (add ? '' : '<button type="button" data-btmode="all">Todas (' + inB.length + ')</button>') + '</div>' +
      '<div id="sl-bt-ser"><label>Pesquisar série<input id="sl-bt-sq" type="search" placeholder="Ex.: Escarlate e Violeta, Pokémon Center…" autocomplete="off"></label>' +
      '<div class="fn-batch-set-grid" id="sl-bt-list" role="listbox" aria-label="Séries"></div></div>' +
      '<div id="sl-bt-pk" hidden><label>Nome do Pokémon<input id="sl-bt-pq" type="search" placeholder="Ex.: Pikachu, Darkrai, Eevee…" autocomplete="off"></label></div>' +
      batchStatusSel(add) +
      (add ? '<label class="sl-check"><input type="checkbox" id="sl-bt-mark"><span>Já marcar neste fichário as que estão na sua coleção</span></label>' : '') +
      '<div class="fn-warn" id="sl-bt-prev"></div>' +
      '<div class="fn-row"><button type="button" class="fn-btn is-alt" data-act="' + (batch.fromPick ? 'bpback' : 'tools') + '">Voltar</button><button type="button" class="fn-btn" id="sl-bt-go" data-act="btrun" disabled>' + (add ? 'Adicionar' : 'Remover') + '</button></div></div>', 'fn-sheet-wide');
    $('#sl-bt-sq').addEventListener('input', function (e) { batch.sq = e.target.value; renderBatchList(); });
    $('#sl-bt-pq').addEventListener('input', function (e) { batch.q = e.target.value; batchPreview(); });
    $('#sl-bt-st').addEventListener('change', batchPreview);
    renderBatchList(); batchPreview();
  }
  function batchSeriesNames() {
    var inIds = {}; batchIds().forEach(function (id) { inIds[id] = 1; });
    var names = batch.kind === 'add' ? Object.keys(seriesMap) : Object.keys(batchList().reduce(function (m, s) { m[s.series] = 1; return m; }, {}));
    var words = norm(batch.sq || '').split(/\s+/).filter(Boolean);
    return names.filter(function (n) { var t = norm(n); return words.every(function (w) { return t.indexOf(w) >= 0; }); }).sort(byName).map(function (n) {
      var list = seriesMap[n] ? seriesMap[n].list : [], inside = list.filter(function (s) { return inIds[s.id]; }).length;
      return { name: n, total: list.length, inside: inside };
    });
  }
  function renderBatchList() {
    var el = $('#sl-bt-list'); if (!el) return;
    var rows = batchSeriesNames();
    if (batch.series && !rows.some(function (r) { return r.name === batch.series; })) batch.series = '';
    el.innerHTML = rows.length ? rows.map(function (r) {
      var onde = batch.fromPick ? ' na seleção' : ' no fichário';
      var sub = batch.kind === 'add' ? plural(r.total, 'moeda') + (r.inside ? ' · ' + r.inside + ' já' + onde : '') : plural(r.inside, 'moeda') + onde;
      return seriesCard(r.name, sub, r.name === batch.series);
    }).join('') : '<div class="fn-empty" style="grid-column:1/-1;padding:20px 10px">Nenhuma série com essa busca.</div>';
    batchPreview();
  }
  // as moedas que o lote vai adicionar ou remover agora
  function batchTargets() {
    var inIds = {}; batchIds().forEach(function (id) { inIds[id] = 1; });
    var src = [];
    if (batch.mode === 'all') src = batchList();
    else if (batch.mode === 'series') src = batch.series && seriesMap[batch.series] ? seriesMap[batch.series].list : [];
    else { var seen = {}; pokeMatch(batch.q || '').forEach(function (e) { e.list.forEach(function (s) { if (!seen[s.id]) { seen[s.id] = 1; src.push(s); } }); }); }
    src = byStatus(src, ($('#sl-bt-st') || {}).value || 'all', batchMap());
    var hit = batch.kind === 'add' ? src.filter(function (s) { return !inIds[s.id]; }) : src.filter(function (s) { return inIds[s.id]; });
    return { src: src, hit: hit.slice().sort(byYear) };
  }
  function batchPreview() {
    var prev = $('#sl-bt-prev'), go = $('#sl-bt-go'); if (!prev || !go) return;
    var add = batch.kind === 'add', t = batchTargets(), msg = '';
    if (batch.mode === 'series' && !batch.series) msg = 'Escolha uma série.';
    else if (batch.mode === 'poke' && norm(batch.q || '').trim().length < 2) msg = 'Digite o nome de um Pokémon (pelo menos 2 letras).';
    else if (batch.mode === 'poke' && !pokeMatch(batch.q).length) msg = 'Nenhum Pokémon com esse nome nas moedas' + (add ? '' : ' deste fichário') + '.';
    else {
      var pk = batch.mode === 'poke' ? pokeMatch(batch.q) : [];
      var names = pk.length ? ' · ' + pk.slice(0, 6).map(function (e) { return e.name; }).join(', ') + (pk.length > 6 ? ' e mais ' + (pk.length - 6) : '') : '';
      msg = !t.src.length ? 'Nenhuma moeda com essa opção.' : add
        ? plural(t.hit.length, 'moeda nova', 'moedas novas') + ' para adicionar' + (t.src.length > t.hit.length ? ' (' + (t.src.length - t.hit.length) + ' já estão ' + (batch.fromPick ? 'na seleção' : 'no fichário') + ')' : '') + names
        : plural(t.hit.length, 'moeda') + ' para tirar ' + (batch.fromPick ? 'da seleção' : 'do fichário') + names + (batch.fromPick ? '.' : '. Dá para desfazer.');
    }
    prev.textContent = msg;
    go.disabled = !t.hit.length;
    go.textContent = (add ? 'Adicionar ' : 'Remover ') + (t.hit.length ? plural(t.hit.length, 'moeda') : 'moedas');
  }
  async function runBatch() {
    if (!batch) return;
    var b = batch.b, t = batchTargets(); if (!t.hit.length) return;
    var before = batchIds().slice(), add = batch.kind === 'add', rm = {}, mark = add && !!($('#sl-bt-mark') || {}).checked;
    t.hit.forEach(function (s) { rm[s.id] = 1; });
    var ids = add ? before.concat(t.hit.map(function (s) { return s.id; })) : before.filter(function (id) { return !rm[id]; });
    if (ids.length > 3000) { toast('Um fichário pode ter até 3.000 moedas.'); return; }
    if (batch.fromPick) { // dentro de "Editar moedas": muda só a seleção; grava ao tocar em Salvar
      pick.sel = ids;
      if (mark) t.hit.forEach(function (s) { if (mineOwned[s.id]) pick.mark[s.id] = 1; });
      batch = null; openPicker(true);
      toast((add ? 'Na seleção: +' : 'Tiradas da seleção: ') + plural(t.hit.length, 'moeda') + '. Toque em Salvar para guardar.');
      return;
    }
    var beforeOwned = Object.assign({}, bOwned(b)), nextOwned = Object.assign({}, beforeOwned);
    if (mark) t.hit.forEach(function (s) { if (mineOwned[s.id]) nextOwned[s.id] = mineOwned[s.id]; });
    closeSheet();
    var ok = await saveIds(b, ids, null, nextOwned);
    if (ok) undoToast((add ? 'Adicionadas: ' : 'Removidas: ') + plural(t.hit.length, 'moeda') + '.', function () { saveIds(favBinderIfPh(b), before, 'Desfeito.', beforeOwned); });
  }
  function favBinderIfPh(b) { return b && b._ph ? (favBinder() || b) : b; }
  function undoToast(msg, fn) {
    var tt = $('#sl-toast'); clearTimeout(toastT);
    tt.innerHTML = esc(msg) + ' <button type="button" class="sl-undo">Desfazer</button>'; tt.hidden = false;
    $('.sl-undo', tt).addEventListener('click', function () { tt.hidden = true; fn(); }, { once: true });
    toastT = setTimeout(function () { tt.hidden = true; }, 9000);
  }

  // ── fichário cooperativo: até 5 pessoas marcam e editam o mesmo fichário ──
  var coop = {}, coopUrl = '', coopCur = null;
  async function loadCoop() {
    coop = {};
    return; // moedas ainda sem fichário cooperativo
    var r = await sbClient.rpc('coop_mine', { p_kind: 'coins' });
    (r.data || []).forEach(function (x) { coop[x.binder_id] = x; });
    // um fichário de outra pessoa que aparece na lista é cooperativo, mesmo antes da resposta acima
    binders.forEach(function (b) { if (b.user_id !== uid() && !coop[b.id]) coop[b.id] = { binder_id: b.id, people: 2, owner_name: 'outra pessoa', is_owner: false }; });
  }
  // 18/12/2026: fichário de outra pessoa em que eu coopero → sub-aba "Cooperando"
  function isCoopOther(b) { return !!(b && !b._ph && b.user_id && uid() && b.user_id !== uid()); }
  function coopOf(b) { return b && !b._ph ? coop[b.id] || null : null; }
  function coopTag(b) { var c = coopOf(b); return c ? ' · cooperativo (' + c.people + ')' : ''; }
  function coopLinkOf(tok) { return new URL('moedas.html?coop=' + encodeURIComponent(tok), location.href).href; }
  async function openCoop() {
    var b = curBinder(); if (!b || SHARE_TOK) return;
    if (!loggedIn()) { toast('Entre no MyDeck para cooperar.'); return; }
    if (b._ph) { b = await ensureFav(); if (!b) return; }
    coopCur = b; coopUrl = '';
    sheet('Fichário cooperativo', '<div class="fn-form"><p class="fn-note">Carregando…</p></div>');
    var r = await sbClient.rpc('coop_info', { p_kind: 'coins', p_binder: b.id });
    if (r.error || !r.data) { console.error('[moedas] coop', r.error); sheet('Fichário cooperativo', '<div class="fn-form"><p class="fn-note">Não foi possível carregar. Tente de novo.</p></div>'); return; }
    renderCoop(r.data);
  }
  function renderCoop(d) {
    var b = coopCur, people = 1 + (d.members || []).length, inv = d.invite;
    // 30/12/2026: quem tem perfil público ganha o botão "Ver perfil" (abre o perfil em outra aba)
    var perfilBtn = function (tok, me) {
      return (tok && !me && /^[A-Za-z0-9_-]{20,40}$/.test(tok)) ? '<a class="fn-chip sl-coop-perfil" href="./#perfil/' + encodeURIComponent(tok) + '" target="_blank" rel="noopener">' + (typeof I === 'function' ? I('user', 14) : '') + 'Ver perfil</a>' : '';
    };
    var who = function (name, tag, me, kick) {
      return '<div class="sl-coop-p"><span class="sl-coop-av">' + esc((name || '?').charAt(0).toUpperCase()) + '</span><span class="sl-coop-n"><b>' + esc(name) + (me ? ' (você)' : '') + '</b><small>' + tag + '</small></span>' + (kick || '') + '</div>';
    };
    var list = who(d.owner.name, 'Dono', d.owner.is_me, perfilBtn(d.owner.perfil, d.owner.is_me)) + (d.members || []).map(function (m) {
      return who(m.name, 'Participa desde ' + new Date(m.joined_at).toLocaleDateString('pt-BR'), m.is_me,
        perfilBtn(m.perfil, m.is_me) + (d.is_owner && m.user_id ? '<button type="button" class="fn-chip sl-coop-kick" data-act="coopkick" data-u="' + esc(m.user_id) + '" data-n="' + esc(m.name) + '">Tirar</button>' : ''));
    }).join('');
    var full = people >= (d.max || 5);
    if (inv) coopUrl = coopLinkOf(inv.token);
    sheet('Fichário cooperativo · ' + b.name, '<div class="fn-form">' +
      '<p class="fn-note">Todas as pessoas veem e mudam o mesmo fichário: marcar, desmarcar, adicionar ou tirar moedas, nome e cor. Só o dono exclui o fichário. As marcações da coleção principal de cada pessoa continuam separadas.</p>' +
      '<div class="sl-coop-list"><span class="fn-lbl">Pessoas · ' + people + ' de ' + (d.max || 5) + '</span>' + list + '</div>' +
      (full ? '<div class="fn-warn">O fichário já tem o máximo de pessoas.</div>'
        : inv ? '<label>Link de convite (vale até ' + new Date(inv.expires_at).toLocaleDateString('pt-BR') + ')<input id="sl-coop-url" type="text" readonly value="' + esc(coopUrl) + '"></label>' +
            '<canvas id="sl-coop-qr" width="200" height="200"></canvas>' +
            '<div class="sl-simg-btns"><button type="button" class="fn-btn" data-act="coopcopy">' + I('clipboard', 14) + ' Copiar link</button><button type="button" class="fn-btn is-alt" data-act="coopwa">' + I('message', 14) + ' Enviar pelo WhatsApp</button></div>' +
            '<div class="sl-simg-btns"><button type="button" class="fn-chip" data-act="coopnew">Gerar outro link</button><button type="button" class="fn-chip" data-act="coopoff">Cancelar links</button></div>'
          : '<button type="button" class="fn-btn" data-act="coopnew">' + I('link', 14) + ' Gerar link de convite</button><p class="fn-note">O link vale 7 dias e serve para até ' + ((d.max || 5) - people) + ' pessoa' + ((d.max || 5) - people === 1 ? '' : 's') + '. Quem abrir precisa entrar com a conta do MyDeck.</p>') +
      (!d.is_owner ? '<button type="button" class="fn-btn is-alt sl-danger" data-act="coopleave">Sair deste fichário</button>' : '') +
      '</div>');
    var qr = $('#sl-coop-qr'); if (qr && window.QRCode) QRCode.toCanvas(qr, coopUrl, { width: 200, margin: 1, color: { dark: '#24211c', light: '#ffffff' } }, function () { }); else if (qr) qr.hidden = true;
  }
  async function coopNewLink() {
    var b = coopCur; if (!b) return;
    var r = await sbClient.rpc('coop_create_invite', { p_kind: 'coins', p_binder: b.id });
    if (r.error) { toast(/Muitos/.test(r.error.message || '') ? 'Muitos links seguidos. Aguarde um pouco.' : 'Não foi possível gerar o link.'); return; }
    var i = await sbClient.rpc('coop_info', { p_kind: 'coins', p_binder: b.id }); if (i.data) renderCoop(i.data);
  }
  function coopCopy() {
    if (!coopUrl) return; var done = function () { toast('Link copiado!'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(coopUrl).then(done, function () { fallbackCopy(coopUrl); done(); }); else { fallbackCopy(coopUrl); done(); }
  }
  function coopWa() { if (coopUrl) window.open('https://wa.me/?text=' + encodeURIComponent('Vamos completar juntos o fichário de moedas “' + (coopCur ? coopCur.name : '') + '” no MyDeck? Entre por aqui: ' + coopUrl), '_blank', 'noopener'); }
  async function coopRevoke() {
    var b = coopCur; if (!b || !confirm('Cancelar os links de convite? Quem já entrou continua no fichário.')) return;
    var r = await sbClient.rpc('coop_revoke_invites', { p_kind: 'coins', p_binder: b.id });
    if (r.error) { toast('Não foi possível cancelar.'); return; }
    toast('Links cancelados.'); var i = await sbClient.rpc('coop_info', { p_kind: 'coins', p_binder: b.id }); if (i.data) renderCoop(i.data);
  }
  async function coopKick(u, name) {
    var b = coopCur; if (!b || !u || !confirm('Tirar ' + (name || 'esta pessoa') + ' do fichário?')) return;
    var r = await sbClient.rpc('coop_remove_member', { p_kind: 'coins', p_binder: b.id, p_user: u });
    if (r.error) { toast('Não foi possível tirar.'); return; }
    toast('Pessoa removida.'); await loadCoop(); renderAll(); var i = await sbClient.rpc('coop_info', { p_kind: 'coins', p_binder: b.id }); if (i.data) renderCoop(i.data);
  }
  async function coopLeave() {
    var b = coopCur; if (!b || !confirm('Sair do fichário “' + b.name + '”? Ele some da sua lista; as outras pessoas continuam com ele.')) return;
    var r = await sbClient.rpc('coop_leave', { p_kind: 'coins', p_binder: b.id });
    if (r.error) { toast('Não foi possível sair.'); return; }
    closeSheet(); await loadMine(); toast('Você saiu do fichário.'); go('home');
  }
  // moedas.html?moeda=<id> (vem da busca do topo do MyDeck): abre a série e o detalhe da moeda
  function openMoedaParam() {
    var id = null;
    try { id = new URLSearchParams(location.search).get('moeda'); } catch (e) { }
    if (!id || !/^[0-9a-f-]{36}$/i.test(id) || SHARE_TOK) return;
    try { var u = new URL(location.href); u.searchParams.delete('moeda'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { }
    var s = byId[id]; if (!s || s.status !== 'approved') { toast('Essa moeda não está no catálogo.'); return; }
    go('s:' + s.series); openDetail(id);
  }
  // convite: moedas.html?coop=<token>
  var COOP_TOK = (function () { try { var t = new URLSearchParams(location.search).get('coop'); return /^[0-9a-f]{32}$/.test(t || '') ? t : null; } catch (e) { return null; } })();
  var coopInvite = null;
  function clearCoopParam() { try { var u = new URL(location.href); u.searchParams.delete('coop'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { } }
  async function handleCoopInvite() {
    if (!COOP_TOK || SHARE_TOK) return;
    if (!loggedIn()) { showBanner('Você recebeu um convite para um fichário cooperativo. <a href="./">Entre no MyDeck</a> e abra o link de novo para aceitar.'); return; }
    var tok = COOP_TOK; COOP_TOK = null;
    var r = await sbClient.rpc('coop_invite_info', { p_token: tok }), d = r.data;
    if (r.error || !d || !d.ok) { clearCoopParam(); sheet('Convite', '<div class="fn-form"><p class="fn-note">' + (d && d.reason === 'expirado' ? 'Este convite expirou. Peça um link novo para quem convidou você.' : 'Este convite não vale mais.') + '</p></div>'); return; }
    if (d.kind === 'cards') { location.replace('fichario-novo.html?coop=' + encodeURIComponent(tok)); return; }
    clearCoopParam();
    if (d.already) { go('b:' + d.binder_id); toast('Você já participa deste fichário.'); return; }
    coopInvite = tok;
    sheet('Convite para cooperar', '<div class="fn-form"><p class="fn-note"><b>' + esc(d.owner_name) + '</b> convidou você para o fichário de moedas <b>“' + esc(d.name) + '”</b>.</p>' +
      '<p class="fn-note">Vocês vão marcar e editar o mesmo fichário: o que um marcar aparece para o outro. Hoje ele tem ' + plural(d.people, 'pessoa') + ' (máximo ' + d.max + '). A sua coleção principal continua só sua.</p>' +
      (d.people >= d.max ? '<div class="fn-warn">O fichário já está cheio.</div>' : '<button type="button" class="fn-btn" data-act="coopjoin">Entrar no fichário</button>') + '</div>');
  }
  async function coopJoin() {
    var tok = coopInvite; if (!tok) return; coopInvite = null;
    var r = await sbClient.rpc('coop_join', { p_token: tok });
    if (r.error || !r.data) { toast((r.error && r.error.message) || 'Não foi possível entrar.'); return; }
    closeSheet(); await loadMine(); go('b:' + r.data.binder_id); toast('Pronto! Agora vocês completam este fichário juntos.');
  }
  // atualização automática do fichário cooperativo aberto (o que a outra pessoa fez aparece sozinho)
  var coopPollT = null, coopPolling = false;
  async function coopPoll() {
    if (coopPolling || document.hidden || SHARE_TOK) return;
    var b = viewKind() === 'binder' ? curBinder() : null; if (!b || !coopOf(b)) return;
    if (ownedPend[b.id] || ownedBusy[b.id] || orderT['b:' + b.id] || st.organize) return; // espera as gravações daqui
    coopPolling = true;
    try {
      var r = await sbClient.from('coin_binders').select('*').eq('id', b.id).limit(1);
      if (r.data && !r.data[0]) { await loadMine(); toast('Você não participa mais deste fichário.'); go('home'); return; }
      var row = r.data && r.data[0];
      if (row && row.updated_at !== b.updated_at && !ownedPend[b.id] && !ownedBusy[b.id]) {
        applyRow(b, row); renderAll();
        if (detailId && $('#sl-overlay .fn-sheet-detail')) openDetail(detailId);
      }
    } finally { coopPolling = false; }
  }
  function startCoopPoll() {
    if (coopPollT || SHARE_TOK) return;
    coopPollT = setInterval(coopPoll, 5000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) coopPoll(); });
  }

  // organizar a ordem (modo foco): troca duas moedas de bolso; soltar num bolso vazio leva para o fim
  var orderT = {}, orderDrag = null;
  function setOrganize(on) {
    st.organize = !!on && canOrganize(); st.picked = null; endOrderDrag();
    if (st.organize) {
      if (st.mode !== 'binder') { st.mode = 'binder'; LS.set('mode', 'binder'); }
      if (innerWidth >= 700 && !st.focus) { st.focus = true; LS.set('focus', true); }
      // organizar sempre com tudo, sem filtros
      st.q = ''; st.status = 'all'; st.orig = ''; st.region = ''; st.cat = ''; st.year = ''; $('#sl-q').value = ''; st.sort = 'custom';
      toast('Arraste uma moeda até outra para trocar de lugar, ou toque nas duas.');
    }
    closeSheet(); renderControls(); renderBody(); armarVoltar();
  }
  function moveSlot(from, to) {
    var keys = customSort(baseList()).map(function (s) { return s.id; }), a = keys.indexOf(from);
    if (a < 0 || from === to) { st.picked = null; renderBody(); return; }
    if (to == null) { keys.splice(a, 1); keys.push(from); }
    else { var b = keys.indexOf(to); if (b < 0) return; keys[a] = to; keys[b] = from; }
    st.picked = null; st.sort = 'custom';
    if (viewKind() === 'binder') {
      var bd = curBinder(), extra = (bd.coin_ids || []).filter(function (id) { return keys.indexOf(id) < 0; }); // moedas fora do catálogo aprovado ficam no fim
      bd.coin_ids = keys.concat(extra); queueOrder('b:' + bd.id);
    } else { var m = curSeries(); orders[m.name] = keys; queueOrder('s:' + m.name); }
    renderControls(); renderBody(); renderSide();
  }
  function tapSlot(id) {
    if (st.picked == null) { if (id != null) { st.picked = id; renderBody(); } return; }
    var from = st.picked; st.picked = null;
    if (from === id) renderBody(); else moveSlot(from, id);
  }
  // grava a ordem um pouco depois do último movimento
  function queueOrder(key) {
    clearTimeout(orderT[key]);
    orderT[key] = setTimeout(async function () {
      var r;
      if (key.slice(0, 2) === 'b:') {
        var b = binderOf(key.slice(2)); if (!b) return;
        r = await sbClient.rpc('coin_binder_reorder', { p_binder: b.id, p_order: b.coin_ids });
        if (!r.error) applyRow(b, r.data);
      } else {
        var name = key.slice(2), ids = orders[name];
        r = ids ? await sbClient.from('coin_orders').upsert({ user_id: uid(), series: name, coin_ids: ids, updated_at: new Date().toISOString() }, { onConflict: 'user_id,series' }).select('series')
          : await sbClient.from('coin_orders').delete().eq('user_id', uid()).eq('series', name).select('series');
      }
      if (r.error) { console.error('[moedas] ordem', r.error); toast('Não foi possível salvar a ordem. Tente de novo.'); }
    }, 600);
  }
  function resetOrder() {
    var m = curSeries(); if (!m || !orders[m.name] || !confirm('Apagar a ordem personalizada desta série?')) return;
    delete orders[m.name]; st.picked = null; st.sort = 'new'; queueOrder('s:' + m.name);
    renderControls(); renderBody(); toast('Ordem restaurada.');
  }
  function endOrderDrag() {
    if (!orderDrag) return;
    clearTimeout(orderDrag.flipT);
    if (orderDrag.ghost) orderDrag.ghost.remove();
    orderDrag = null;
  }
  function orderTarget(e) {
    var el = document.elementFromPoint(e.clientX, e.clientY);
    return el && el.closest ? el.closest('[data-ok],[data-oend],[data-bnav]') : null;
  }
  function bindOrder() {
    document.addEventListener('pointerdown', function (e) {
      if (!st.organize || e.button > 0 || !e.target.closest) return;
      var el = e.target.closest('[data-ok],[data-oend]'); if (!el) return;
      if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      endOrderDrag();
      orderDrag = { id: e.pointerId, key: el.dataset.ok != null ? el.dataset.ok : null, x: e.clientX, y: e.clientY, img: el.querySelector('img'), ghost: null, over: null };
    });
    document.addEventListener('pointermove', function (e) {
      var d = orderDrag;
      if (!d || e.pointerId !== d.id || d.key == null || !d.img) return;
      if (!d.ghost) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 8) return;
        d.ghost = document.createElement('img'); d.ghost.className = 'fn-ghost'; d.ghost.alt = '';
        d.ghost.src = d.img.src; d.ghost.style.width = d.img.offsetWidth + 'px';
        document.body.appendChild(d.ghost);
      }
      e.preventDefault();
      d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
      var t = orderTarget(e), nav = t && t.dataset.bnav != null && !t.disabled ? t.dataset.bnav : null;
      if (nav !== d.over) { // segurar sobre Anterior/Próxima vira a página
        clearTimeout(d.flipT); d.over = nav;
        if (nav != null) d.flipT = setTimeout(function flip() {
          var b = $('#sl-body [data-bnav="' + nav + '"]');
          if (orderDrag !== d || !b || b.disabled) return;
          b.click(); d.flipT = setTimeout(flip, 900);
        }, 600);
      }
    });
    document.addEventListener('pointerup', function (e) {
      var d = orderDrag;
      if (!d || e.pointerId !== d.id) return;
      var dragged = !!d.ghost, t = orderTarget(e);
      endOrderDrag();
      if (!st.organize || !t || (t.dataset.ok == null && t.dataset.oend == null)) return;
      var to = t.dataset.ok != null ? t.dataset.ok : null;
      if (dragged) { st.picked = null; moveSlot(d.key, to); } else tapSlot(to);
    });
    document.addEventListener('pointercancel', endOrderDrag);
  }

  // fichários personalizados
  // cores do fichário: cor da gaveta e cor do nome (que também pinta a porcentagem e a barra de progresso), como nos Fichários
  var DEF_C1 = '#a855f7', DEF_C2 = '#06d6a0';
  function normHex(val) {
    var v = String(val || '').trim(); if (!v) return '';
    if (v[0] !== '#') v = '#' + v;
    if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '';
  }
  function colorRowHtml(c1, c2, isDefault) {
    return '<div class="fn-row fn-color-row">' +
      '<label>Cor da gaveta<div class="fn-hex-wrap"><input type="color" id="sl-c1" value="' + esc(c1) + '" aria-label="Seletor visual da gaveta">' +
      '<input type="text" id="sl-c1-hex" value="' + esc(c1) + '" maxlength="7" placeholder="' + DEF_C1 + '" spellcheck="false" autocomplete="off" aria-label="Cor da gaveta em hexadecimal"></div></label>' +
      '<button type="button" class="fn-btn is-alt fn-color-reset" id="sl-creset" data-reset="' + (isDefault ? '1' : '0') + '" title="Voltar para as cores padrão">' + I('undo', 14) + ' Padrão</button>' +
      '<label>Cor do nome<div class="fn-hex-wrap"><input type="color" id="sl-c2" value="' + esc(c2) + '" aria-label="Seletor visual do nome">' +
      '<input type="text" id="sl-c2-hex" value="' + esc(c2) + '" maxlength="7" placeholder="' + DEF_C2 + '" spellcheck="false" autocomplete="off" aria-label="Cor do nome em hexadecimal"></div></label></div>' +
      '<div class="sl-cprev" id="sl-cprev"></div>';
  }
  function openBinderForm(b, withId) {
    if (!loggedIn()) { toast('Entre no MyDeck para montar fichários.'); return; }
    if (isFavB(b)) withId = null;
    var c = bC(b), isDefault = !(c.c1 || c.c2);
    sheet(b ? 'Editar fichário' : 'Novo fichário', '<form class="fn-form" id="sl-bform" autocomplete="off">' +
      '<label>Nome<input type="text" name="name" required maxlength="60" value="' + esc(b ? b.name : '') + '" placeholder="Ex.: Minhas Eevee, Pokémon Center 2024…"' + (b && b.is_favorites ? ' readonly title="O nome dos Favoritos é fixo"' : '') + '></label>' +
      colorRowHtml(c.c1 || DEF_C1, c.c2 || DEF_C2, isDefault) +
      '<button type="submit" class="fn-btn sl-create">' + (b ? 'Salvar alterações' : 'Criar fichário') + '</button>' +
      (b && !isFavB(b) && b.user_id === uid() ? '<button type="button" class="fn-btn is-alt sl-danger" data-act="bdel">' + I('trash', 14) + ' Excluir fichário</button>' : '') + '</form>');
    var form = $('#sl-bform'), rst = $('#sl-creset');
    function cur() { return { c1: normHex($('#sl-c1-hex').value) || $('#sl-c1').value, c2: normHex($('#sl-c2-hex').value) || $('#sl-c2').value }; }
    // prévia de como a gaveta fica na lista
    function preview() {
      var def = rst.dataset.reset === '1', v = cur(), fake = { color: def ? '' : v.c1, color2: def ? '' : v.c2 };
      var nm = form.name.value.trim() || 'Nome do fichário', p = b ? prog(binderList(b), bOwned(b)) : { pct: 40 };
      $('#sl-cprev').innerHTML = '<span class="fn-lbl">Prévia</span><div class="fn-set' + bCls(fake) + '"' + bColors(fake) + '><span class="em">' + I('book') + '</span><span class="tx"><b>' + esc(nm) + '</b><small>' + (b ? plural(binderList(b).length, 'moeda') : 'Fichário personalizado') + '</small><div class="mini"><i style="width:' + p.pct + '%"></i></div></span><span class="pc">' + p.pct + '%</span></div>';
    }
    form.addEventListener('input', function (e) {
      var id = e.target.id;
      if (/^sl-c[12](-hex)?$/.test(id)) {
        rst.dataset.reset = '0';
        if (id === 'sl-c1') $('#sl-c1-hex').value = e.target.value;
        else if (id === 'sl-c2') $('#sl-c2-hex').value = e.target.value;
        else { var ok = normHex(e.target.value); if (ok) $(id === 'sl-c1-hex' ? '#sl-c1' : '#sl-c2').value = ok; }
      }
      preview();
    });
    form.addEventListener('change', function (e) {
      if (e.target.id === 'sl-c1-hex' || e.target.id === 'sl-c2-hex') { // hexadecimal inválido volta para a cor do seletor
        var ok = normHex(e.target.value); e.target.value = ok || $(e.target.id === 'sl-c1-hex' ? '#sl-c1' : '#sl-c2').value; preview();
      }
    });
    rst.addEventListener('click', function () {
      $('#sl-c1').value = $('#sl-c1-hex').value = DEF_C1; $('#sl-c2').value = $('#sl-c2-hex').value = DEF_C2;
      rst.dataset.reset = '1'; preview(); toast('Cores redefinidas para o padrão.');
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var name = form.name.value.trim(); if (!name) return;
      var def = rst.dataset.reset === '1', v = cur(), c1 = def ? null : v.c1, c2 = def ? null : v.c2;
      var btn = $('button[type=submit]', form); btn.disabled = true;
      if (b && b._ph) { var fb = await ensureFav(); if (!fb) { btn.disabled = false; return; } b = fb; }
      var r = b ? await sbClient.from('coin_binders').update({ name: name, color: c1, color2: c2, updated_at: new Date().toISOString() }).eq('id', b.id).select('*')
        : await sbClient.from('coin_binders').insert({ user_id: uid(), name: name, color: c1, color2: c2, coin_ids: withId ? [withId] : [] }).select('*');
      btn.disabled = false;
      if (r.error || !r.data || !r.data[0]) { console.error('[moedas]', r.error); toast(/Limite/.test((r.error && r.error.message) || '') ? 'Você chegou ao limite de 100 fichários.' : 'Não foi possível salvar o fichário.'); return; }
      if (b) { Object.assign(b, r.data[0]); toast('Fichário salvo.'); closeSheet(); renderAll(); }
      else { binders.push(r.data[0]); toast(withId ? 'Fichário criado com esta moeda.' : 'Fichário criado. Agora escolha as moedas.'); go('b:' + r.data[0].id); if (!withId) openPicker(); }
    });
    preview();
    setTimeout(function () { form.name.focus(); }, 50);
  }
  async function deleteBinder(b) {
    if (isFavB(b) || b.user_id !== uid()) return;
    if (!confirm('Excluir o fichário “' + b.name + '”? As marcações deste fichário somem junto' + (coopOf(b) ? ', e ele some também para as outras pessoas do fichário' : '') + '; a sua coleção principal não muda.')) return;
    var r = await sbClient.from('coin_binders').delete().eq('id', b.id).select('id');
    if (r.error || !r.data || !r.data.length) { toast('Não foi possível excluir.'); return; }
    binders = binders.filter(function (x) { return x !== b; }); toast('Fichário excluído.'); go('home');
  }
  // grava a lista e as marcações do fichário (as marcações de moedas que saíram do fichário são apagadas)
  // Grava por partes (o que entrou, o que saiu, o que foi marcado): num fichário cooperativo duas pessoas
  // mexendo ao mesmo tempo não apagam o que a outra fez. A resposta do banco traz o fichário como ficou.
  function applyRow(b, data) {
    var row = Array.isArray(data) ? data[0] : data; if (!row || !b) return false;
    var pend = ownedPend[b.id], m = Object.assign({}, row.owned || {});
    if (pend) { Object.keys(pend.rem).forEach(function (k) { delete m[k]; }); Object.keys(pend.set).forEach(function (k) { m[k] = pend.set[k]; }); }
    b.name = row.name; b.color = row.color; b.color2 = row.color2; b.coin_ids = row.coin_ids || []; b.owned = m; b.updated_at = row.updated_at;
    return true;
  }
  async function saveIds(b, ids, msg, ownedNext) {
    if (b && b._ph) { var fb = await ensureFav(); if (!fb) return false; b = fb; }
    var before = (b.coin_ids || []).slice(), oldOwned = Object.assign({}, bOwned(b)), inNew = {}, inOld = {};
    ids.forEach(function (id) { inNew[id] = 1; }); before.forEach(function (id) { inOld[id] = 1; });
    var add = ids.filter(function (id) { return !inOld[id]; }), rem = before.filter(function (id) { return !inNew[id]; });
    var src = ownedNext || oldOwned, next = {}; Object.keys(src).forEach(function (k) { if (inNew[k]) next[k] = src[k]; });
    var oset = {}, orem = [];
    Object.keys(next).forEach(function (k) { if (oldOwned[k] !== next[k]) oset[k] = next[k]; });
    Object.keys(oldOwned).forEach(function (k) { if (inNew[k] && !(k in next)) orem.push(k); });
    var reorder = !add.length && !rem.length && before.join(',') !== ids.join(',');
    b.coin_ids = ids; b.owned = next; renderAll();
    var r = await sbClient.rpc('coin_binder_apply', { p_binder: b.id, p_add: add, p_remove: rem, p_owned_set: oset, p_owned_remove: orem });
    if (!r.error && reorder) r = await sbClient.rpc('coin_binder_reorder', { p_binder: b.id, p_order: ids });
    if (r.error || !applyRow(b, r.data)) { console.error('[moedas]', r.error); b.coin_ids = before; b.owned = oldOwned; renderAll(); toast('Não foi possível salvar o fichário.'); return false; }
    renderAll(); if (msg) toast(msg); return true;
  }
  // marcações: guarda o que mudou e grava junto, um pouco depois do último toque
  var ownedT = {}, ownedPend = {}, ownedBusy = {};
  function markOwned(b, id, qty) {
    var p = ownedPend[b.id] || (ownedPend[b.id] = { set: {}, rem: {} });
    if (qty > 0) { p.set[id] = qty; delete p.rem[id]; } else { p.rem[id] = 1; delete p.set[id]; }
    saveOwned(b);
  }
  function saveOwned(b) {
    if (!b || b._ph) return;
    clearTimeout(ownedT[b.id]);
    ownedT[b.id] = setTimeout(async function () {
      if (ownedBusy[b.id]) { saveOwned(b); return; }
      var p = ownedPend[b.id]; if (!p) return; delete ownedPend[b.id]; ownedBusy[b.id] = true;
      var r = await sbClient.rpc('coin_binder_apply', { p_binder: b.id, p_owned_set: p.set, p_owned_remove: Object.keys(p.rem) });
      ownedBusy[b.id] = false;
      if (r.error || !applyRow(b, r.data)) { console.error('[moedas]', r.error); toast('Não foi possível salvar as marcações do fichário.'); await loadMine(); }
      renderAll(); if (detailId && $('#sl-overlay .fn-sheet-detail')) openDetail(detailId);
    }, 450);
  }
  async function toggleInBinder(bid, id) {
    var b = binderOf(bid); if (!b || !id) return;
    var ids = (b.coin_ids || []).slice(), i = ids.indexOf(id), member = !$('#sl-overlay .fn-sheet-detail');
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    var ok = await saveIds(b, ids, i >= 0 ? 'Removida de “' + b.name + '”.' : 'Guardada em “' + b.name + '”.');
    if (!ok) return;
    if (member) openMember(id); else openDetail(id);
  }
  // escolher moedas para o fichário aberto
  var pick = null;
  function openPicker(keep) {
    var b = curBinder(); if (!b) return;
    if (!(keep && pick && pick.b === b)) pick = { b: b, sel: (b.coin_ids || []).slice(), q: '', series: '', onlyMine: false, limit: STEP, mark: {} };
    sheet((b.coin_ids && b.coin_ids.length ? 'Editar moedas de “' : 'Adicionar moedas a “') + b.name + '”', '<div class="sl-pick-bar"><input class="fn-tsearch" id="sl-pq" type="search" placeholder="Buscar moeda…" autocomplete="off" aria-label="Buscar moeda">' +
      '<select id="sl-ps" aria-label="Série"><option value="">Todas as séries</option>' + Object.keys(seriesMap).sort(byName).map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select>' +
      '<label class="sl-check"><input type="checkbox" id="sl-pm"> Só as que eu tenho</label>' +
      '<span class="sl-pick-batch"><button type="button" class="fn-chip" data-act="pbtadd">' + I('layers', 14) + ' Adicionar em lote</button><button type="button" class="fn-chip" data-act="pbtrem">' + I('trash', 14) + ' Remover em lote</button></span></div><div id="sl-plist"></div>' +
      '<div class="sl-pick-foot"><span id="sl-pcount"></span><button type="button" class="fn-btn" data-act="psave">Salvar</button></div>', 'sl-psheet');
    var qT;
    $('#sl-pq').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { pick.q = e.target.value; pick.limit = STEP; renderPicker(); }, 180); });
    $('#sl-ps').addEventListener('change', function (e) { pick.series = e.target.value; pick.limit = STEP; renderPicker(); });
    $('#sl-pm').addEventListener('change', function (e) { pick.onlyMine = e.target.checked; pick.limit = STEP; renderPicker(); });
    $('#sl-pq').value = pick.q || ''; $('#sl-ps').value = pick.series || ''; $('#sl-pm').checked = !!pick.onlyMine;
    renderPicker();
  }
  function renderPicker() {
    var words = norm(pick.q).split(/\s+/).filter(Boolean);
    var list = approvedList.filter(function (s) {
      if (pick.series && s.series !== pick.series) return false;
      if (pick.onlyMine && !mineOwned[s.id]) return false;
      if (words.length) { var t = norm(s.name + ' ' + s.series + ' ' + pokesOf(s).join(' ') + ' ' + tagsOf(s).join(' ')); for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false; }
      return true;
    }).sort(function (a, b) { return ((b.year || 0) - (a.year || 0)) || byName(a.name, b.name); });
    $('#sl-plist').innerHTML = (list.length ? '<div class="sl-pgrid">' + list.slice(0, pick.limit).map(function (s) {
      var on = pick.sel.indexOf(s.id) >= 0;
      return '<button type="button" class="sl-pitem' + (on ? ' is-on' : '') + '" data-psel="' + esc(s.id) + '" aria-pressed="' + on + '" title="' + esc(s.name) + '">' + img(s) + '<span class="fn-tick">✓</span><small>' + esc(s.name) + '</small></button>';
    }).join('') + '</div>' : '<div class="fn-empty">Nenhuma moeda encontrada.</div>') +
      (list.length > pick.limit ? '<div class="fn-more"><button type="button" class="fn-chip" data-act="pmore">Mostrar mais (' + (list.length - pick.limit) + ')</button></div>' : '');
    $('#sl-pcount').textContent = plural(pick.sel.length, 'moeda selecionada', 'moedas selecionadas');
  }

  // sugerir moeda
  function suggest() {
    if (!loggedIn()) { toast('Entre no MyDeck para sugerir moedas.'); return; }
    var m = curSeries();
    sheet('Sugerir moeda', '<form class="sl-form" id="sl-form" autocomplete="off">' +
      '<label>Nome<input name="name" required minlength="2" maxlength="120"></label>' +
      '<label>Série<input name="series" required maxlength="80" list="sl-series-dl" value="' + esc(m ? m.name : '') + '"></label><datalist id="sl-series-dl">' + Object.keys(seriesMap).sort(byName).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<label>Região<select name="region">' + REGIONS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Categoria<select name="category">' + CATS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Ano (opcional)<input name="year" type="number" min="1996" max="2100" inputmode="numeric"></label>' +
      '<label>Foto da moeda (do seu aparelho)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label>ou endereço da imagem (https://…)<input name="image_url" type="url" pattern="https://.+" maxlength="500"></label>' +
      '<img class="sl-prev" id="sl-prev" alt="" hidden referrerpolicy="no-referrer">' +
      '<p class="fn-note">Use só imagens que você tem direito de usar (suas próprias fotos, por exemplo). A foto é reduzida antes do envio. A sugestão só aparece para todos depois que um administrador aprovar.</p>' +
      '<button type="submit" class="fn-btn" id="sl-send">Enviar sugestão</button></form>');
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
          console.error('[moedas]', err); btn.disabled = false; btn.textContent = 'Enviar sugestão';
          toast(/bucket|not found|policy|row-level/i.test((err && err.message) || '') ? 'O banco ainda não está pronto para envio de fotos (rode o SQL moedas).' : 'Não foi possível enviar a foto. Use JPEG, PNG ou WEBP.');
          return;
        }
      }
      var row = { name: String(d.get('name')).trim(), series: String(d.get('series')).trim(), region: d.get('region'), category: d.get('category'),
        year: d.get('year') ? +d.get('year') : null, image_url: imageUrl, submitted_by: uid(), status: admin ? 'approved' : 'pending' };
      var r = await sbClient.from('coins').insert(row).select('*');
      btn.disabled = false; btn.textContent = 'Enviar sugestão';
      if (r.error || !r.data || !r.data[0]) {
        if (path) removeFile(imageUrl); toast(/20 sugest/.test((r.error && r.error.message) || '') ? 'Você já tem 20 sugestões esperando aprovação.' : 'Não foi possível enviar. Confira os campos.'); console.error('[moedas]', r.error); return;
      }
      all.unshift(r.data[0]); buildIndex(); closeSheet(); toast(admin ? 'Moeda adicionada ao catálogo.' : 'Sugestão enviada. Obrigado! Ela aparece depois da aprovação.'); renderAll();
    });
  }

  // imagens enviadas
  var BUCKET = 'moedas', MAXSIDE = 900;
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
    var m = /\/storage\/v1\/object\/public\/moedas\/(.+)$/.exec(String(url || ''));
    if (m) sbClient.storage.from(BUCKET).remove([decodeURIComponent(m[1])]).then(function () { }, function () { });
  }

  // ── ações ──
  function detailOpen(id) { return detailId === id && !!$('#sl-overlay .fn-sheet-detail'); }
  async function toggleOwn(id) {
    if (SHARE_TOK) return;
    if (!loggedIn()) { toast('Entre no MyDeck para marcar as suas moedas.'); return; }
    if (viewKind() === 'binder') {
      var b = curBinder(); if (!b || b._ph) return;
      var m = bOwned(b), open = detailOpen(id), had = !!m[id]; if (had) delete m[id]; else m[id] = 1;
      renderAll(); if (open) openDetail(id); markOwned(b, id, had ? 0 : 1); return;
    }
    var had = owned[id] || 0, wasOpen = detailOpen(id);
    if (had) { delete owned[id]; delete mineMeta[id]; } else owned[id] = 1;
    renderAll(); if (wasOpen) openDetail(id);
    var r = had ? await sbClient.from('user_coins').delete().eq('user_id', uid()).eq('coin_id', id)
      : await sbClient.from('user_coins').insert({ user_id: uid(), coin_id: id, qty: 1 });
    if (r.error) { if (had) owned[id] = had; else delete owned[id]; renderAll(); if (detailOpen(id)) openDetail(id); toast('Não foi possível salvar. Tente de novo.'); }
  }
  var qtyT = {};
  // "+" da grade: soma uma unidade sem abrir o detalhe
  function setQtyQuiet(id, n) {
    if (!id || SHARE_TOK || viewKind() === 'binder' || !mineOwned[id]) return;
    mineOwned[id] = Math.min(999, n); renderAll(); if (detailOpen(id)) openDetail(id); saveCoin(id);
  }
  function commitOrig(inp) {
    var v = cleanOrig(inp.value); if (v === inp.dataset.orig) { inp.value = v; return; }
    inp.dataset.orig = v; var lc = +inp.dataset.clot;
    editMeta(detailId, function (m) { var o = lc < 0 ? m : m.lots[lc]; if (o) o.o = v; });
  }
  function closeOrigMenus() { $$('.sl-ofield').forEach(function (f) { f.setAttribute('aria-expanded', 'false'); var mn = f.parentNode.querySelector('.origem-menu'); if (mn) mn.hidden = true; }); }
  function filterOrig(inp, open) {
    var mn = inp.parentNode.querySelector('.origem-menu'); if (!mn) return;
    if (open) { closeOrigMenus(); mn.hidden = false; inp.setAttribute('aria-expanded', 'true'); }
    var q = inp.value.trim().toLowerCase(), typed = q && q !== (inp.dataset.orig || '').toLowerCase(), any = false;
    $$('.origem-opcao', mn).forEach(function (li) { li.hidden = typed ? (!li.dataset.cval || li.textContent.toLowerCase().indexOf(q) < 0) : false; if (!li.hidden) any = true; });
    mn.classList.toggle('is-empty', !any);
  }
  function bindOrig() {
    document.addEventListener('focusin', function (e) { if (e.target.matches && e.target.matches('.sl-ofield')) filterOrig(e.target, true); });
    document.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('.sl-ofield')) filterOrig(e.target, e.target.parentNode.querySelector('.origem-menu').hidden); });
    document.addEventListener('keydown', function (e) {
      if (!e.target.matches || !e.target.matches('.sl-ofield')) return;
      if (e.key === 'Enter') { e.preventDefault(); closeOrigMenus(); commitOrig(e.target); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); e.target.value = e.target.dataset.orig || ''; closeOrigMenus(); e.target.blur(); }
    }, true);
    document.addEventListener('focusout', function (e) {
      if (!e.target.matches || !e.target.matches('.sl-ofield')) return;
      var inp = e.target; setTimeout(function () { if (document.activeElement === inp) return; closeOrigMenus(); if (inp.isConnected) commitOrig(inp); }, 0);
    });
    document.addEventListener('mousedown', function (e) { if (e.target.closest && e.target.closest('.sl-ofield + .origem-chevron + .origem-menu')) e.preventDefault(); });
    document.addEventListener('change', function (e) {
      if (!e.target.matches || !e.target.matches('[data-ccap]')) return;
      var lc = +e.target.dataset.clot, on = e.target.checked;
      editMeta(detailId, function (m) { var o = lc < 0 ? m : m.lots[lc]; if (o) o.cap = on; });
    });
  }
  function setQty(id, n) {
    if (!id || SHARE_TOK) return;
    if (viewKind() === 'binder') {
      var b = curBinder(); if (!b || b._ph) return; var m = bOwned(b);
      if (n < 1) delete m[id]; else m[id] = Math.min(999, n);
      renderAll(); openDetail(id); markOwned(b, id, n < 1 ? 0 : m[id]); return;
    }
    if (!owned[id]) { if (n > 0) toggleOwn(id); return; }
    var lsum = lotsSum(mineMeta[id]);
    if (n < 1 || (lsum && n <= lsum)) { if (lsum) { toast('Tire primeiro as cópias extras (×) ou mude a quantidade delas.'); return; } toggleOwn(id); return; }
    n = Math.min(999, n); owned[id] = n;
    renderAll(); openDetail(id);
    clearTimeout(qtyT[id]); // espera os toques seguidos antes de gravar
    qtyT[id] = setTimeout(async function () {
      var r = await sbClient.from('user_coins').update({ qty: mineOwned[id], meta: cleanMeta(mineMeta[id]) || {} }).eq('user_id', uid()).eq('coin_id', id).select('coin_id');
      if (r.error || !r.data || !r.data.length) { console.error('[moedas]', r.error); toast('Não foi possível salvar a quantidade.'); }
    }, 500);
  }
  async function setGoal(name, on) {
    if (!loggedIn()) { toast('Entre no MyDeck para seguir séries.'); return; }
    if (on) goals[name] = 1; else delete goals[name];
    renderAll();
    var r = on ? await sbClient.from('coin_goals').insert({ user_id: uid(), series: name })
      : await sbClient.from('coin_goals').delete().eq('user_id', uid()).eq('series', name);
    if (r.error) { if (on) delete goals[name]; else goals[name] = 1; renderAll(); toast('Não foi possível salvar.'); }
    else toast(on ? 'Você está seguindo “' + name + '”.' : 'Você deixou de seguir “' + name + '”.');
  }
  async function moderate(id, ok) {
    var s = byId[id]; if (!s) return;
    if (!ok && !confirm('Remover “' + s.name + '”?')) return;
    var r = ok ? await sbClient.from('coins').update({ status: 'approved' }).eq('id', id).select('id')
      : await sbClient.from('coins').delete().eq('id', id).select('id');
    if (r.error || !r.data || !r.data.length) { toast('Não foi possível concluir.'); return; }
    if (ok) s.status = 'approved'; else { all = all.filter(function (x) { return x.id !== id; }); removeFile(s.image_url); }
    buildIndex(); closeSheet(); renderAll();
  }

  // ── eventos ──
  function bind() {
    bindOrig();
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-condf]'); if (!b) return;
      st.cond = st.cond === b.dataset.condf ? '' : b.dataset.condf; st.bpage = 0; st.limit = STEP; renderAll();
    });
    document.addEventListener('click', function (e) {
      // "‹ MyDeck" do topo: um passo por vez; só na tela inicial segue para o MyDeck
      var back = e.target.closest('.fn-back');
      if (back) { if (voltarUm()) e.preventDefault(); return; }
      var t = e.target.closest('[data-go],[data-act],[data-open],[data-own],[data-zoom],[data-close],[data-blk],[data-sec],[data-status],[data-mode],[data-pocket],[data-bnav],[data-bput],[data-psel],[data-approve],[data-reject],[data-qty],[data-bigimg],[data-btser],[data-btmode],[data-ok],[data-oend],[data-addone],[data-ccond],[data-clq],[data-cldel],[data-caddlot],[data-cval]');
      if (!t) { if (e.target.id === 'sl-overlay') closeSheet(); return; }
      var d = t.dataset;
      if (t.tagName === 'A') e.preventDefault();
      if (d.close != null) closeSheet();
      else if (d.go) go(d.go);
      else if (d.blk) toggleBlock(d.blk);
      else if (d.sec) { st.collapsed[d.sec] = !st.collapsed[d.sec]; LS.set('collapsed', st.collapsed); renderBody(); }
      else if (d.ok != null || d.oend != null) { if (st.organize && e.detail === 0) tapSlot(d.ok != null ? d.ok : null); }
      else if (d.open) { if (st.quick && !t.closest('.fn-sheet')) toggleOwn(d.open); else openDetail(d.open); }
      else if (d.own) toggleOwn(d.own);
      else if (d.zoom) zoom(d.zoom);
      else if (d.status) { st.status = d.status; st.limit = STEP; st.bpage = 0; renderControls(); renderBody(); }
      else if (d.mode) { st.mode = d.mode; LS.set('mode', st.mode); if (d.mode !== 'binder' && st.organize) st.organize = false; renderControls(); renderBody(); }
      else if (d.pocket) { st.pocket = d.pocket; LS.set('pocket', st.pocket); st.bpage = 0; renderBody(); }
      else if (d.bnav) { st.bpage = Math.max(0, st.bpage + (+d.bnav) * (innerWidth >= 700 ? 2 : 1)); renderBody(); }
      else if (d.bput) toggleInBinder(d.bput, detailId);
      else if (d.qty) setQty(detailId, (owned[detailId] || 0) + (+d.qty));
      else if (d.addone) { if (owned[d.addone]) setQtyQuiet(d.addone, owned[d.addone] + 1); }
      else if (d.ccond) { var lc = +d.clot; editMeta(detailId, function (m) { var o = lc < 0 ? m : m.lots[lc]; if (o) o.c = o.c === d.ccond ? '' : d.ccond; }); }
      else if (d.clq) { var lq = +d.clot; editMeta(detailId, function (m) { var o = m.lots[lq]; if (o) o.q = Math.min(999, o.q + (+d.clq)); }); }
      else if (d.cldel) { var ld = +d.clot; editMeta(detailId, function (m) { if (m.lots[ld]) m.lots[ld].q = 0; }); }
      else if (d.caddlot) editMeta(detailId, function (m) { if (m.lots.length < 20) m.lots.push({ q: 1, c: '', o: '', cap: false }); });
      else if (d.cval != null) { var inpO = t.closest('.origem-control').querySelector('.sl-ofield'); if (inpO) { inpO.value = d.cval; inpO.dataset.orig = '\u0000'; commitOrig(inpO); } }
      else if (d.bigimg) bigImage(d.bigimg);
      else if (d.btser != null && batch) { batch.series = batch.series === d.btser ? '' : d.btser; renderBatchList(); }
      else if (d.btmode && batch) {
        batch.mode = d.btmode; $$('#sl-bt-mode button').forEach(function (x) { x.classList.toggle('is-on', x === t); });
        $('#sl-bt-ser').hidden = batch.mode !== 'series'; $('#sl-bt-pk').hidden = batch.mode !== 'poke';
        if (batch.mode === 'poke') $('#sl-bt-pq').focus(); batchPreview();
      }
      else if (d.psel) { var i = pick.sel.indexOf(d.psel); if (i >= 0) pick.sel.splice(i, 1); else pick.sel.push(d.psel); t.classList.toggle('is-on', i < 0); t.setAttribute('aria-pressed', String(i < 0)); $('#sl-pcount').textContent = plural(pick.sel.length, 'moeda selecionada', 'moedas selecionadas'); }
      else if (d.approve) moderate(d.approve, true);
      else if (d.reject) moderate(d.reject, false);
      else if (d.act) act(d.act, t);
    });
    function act(a, t) {
      if (a === 'suggest') suggest();
      else if (a === 'follow') { var m = curSeries(); closeSheet(); if (m) setGoal(m.name, !goals[m.name]); }
      else if (a === 'followdetail') { var sid = detailId, ser = t.dataset.series; setGoal(ser, !goals[ser]).then(function () { if (sid) openDetail(sid); }); }
      else if (a === 'member') openMember(detailId);
      else if (a === 'more') { st.limit += STEP; renderBody(); }
      else if (a === 'drawer') { if (!SHARE_TOK) openDrawer(); }
      else if (a === 'tools') openTools();
      else if (a === 'bulkon') bulk(true);
      else if (a === 'bulkoff') bulk(false);
      else if (a === 'copy') copyList();
      else if (a === 'fav') toggleFav(detailId);
      else if (a === 'coop') openCoop();
      else if (a === 'coopnew') coopNewLink();
      else if (a === 'coopcopy') coopCopy();
      else if (a === 'coopwa') coopWa();
      else if (a === 'coopoff') coopRevoke();
      else if (a === 'coopleave') coopLeave();
      else if (a === 'coopjoin') coopJoin();
      else if (a === 'coopkick') coopKick(t.dataset.u, t.dataset.n);
      else if (a === 'btadd') openBatch('add');
      else if (a === 'btrem') openBatch('rem');
      else if (a === 'btrun') runBatch();
      else if (a === 'pbtadd') openBatch('add', true);
      else if (a === 'pbtrem') openBatch('rem', true);
      else if (a === 'bpback') { batch = null; openPicker(true); }
      else if (a === 'share') openShare();
      else if (a === 'sharerun') runShare();
      else if (a === 'sharecopy') copyShare();
      else if (a === 'sharewa') waShare();
      else if (a === 'shareimg') openShareImg();
      else if (a === 'shareimgrun') runShareImg('download');
      else if (a === 'shareimgcopy') runShareImg('copy');
      else if (a === 'shareimgsend') runShareImg('share');
      else if (a === 'organize') setOrganize(!st.organize);
      else if (a === 'oreset') resetOrder();
      else if (a === 'sidetoggle') { st.sideCollapsed = !st.sideCollapsed; LS.set('sideCollapsed', st.sideCollapsed); applySideCollapsed(); }
      else if (a === 'bnew') openBinderForm(null, t.dataset.with || null);
      else if (a === 'bedit') { var b = curBinder(); if (b) openBinderForm(b); }
      else if (a === 'bdel') { var b2 = curBinder(); if (b2) deleteBinder(b2); }
      else if (a === 'badd') { if (!curBinder()) return; openPicker(); }
      else if (a === 'pmore') { pick.limit += STEP; renderPicker(); }
      else if (a === 'psave') {
        var b3 = pick.b, before = b3.coin_ids || [];
        // mantém a ordem antiga e acrescenta as novas no fim
        var ids = before.filter(function (id) { return pick.sel.indexOf(id) >= 0; }).concat(pick.sel.filter(function (id) { return before.indexOf(id) < 0; }));
        var ow = Object.assign({}, bOwned(b3)); Object.keys(pick.mark || {}).forEach(function (id) { if (mineOwned[id] && !ow[id]) ow[id] = mineOwned[id]; });
        closeSheet(); saveIds(b3, ids, 'Fichário salvo · ' + plural(ids.length, 'moeda') + '.', ow);
      }
    }
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-sec]')) { e.preventDefault(); e.target.click(); }
    });
    document.addEventListener('input', function (e) {
      if (e.target.classList.contains('fn-tsearch') && e.target.id !== 'sl-pq') applyTreeFilter(e.target.closest('.fn-side, .fn-drawer'));
    });
    document.addEventListener('change', function (e) {
      if (e.target.id === 'sl-home-sort') { st.homeSort = e.target.value; LS.set('homeSort', st.homeSort); renderBody(); }
    });
    var qT; $('#sl-q').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { st.q = e.target.value; st.limit = STEP; st.bpage = 0; renderBody(); }, 200); });
    [['orig', '#sl-orig'], ['region', '#sl-region'], ['cat', '#sl-cat'], ['year', '#sl-year'], ['sort', '#sl-sort']].forEach(function (p) {
      $(p[1]).addEventListener('change', function (e) { st[p[0]] = e.target.value; st.limit = STEP; st.bpage = 0; renderBody(); });
    });
    $('#sl-cols-minus').addEventListener('click', function () { st.cols = Math.max(2, st.cols - 1); LS.set('cols', st.cols); renderControls(); renderBody(); });
    $('#sl-cols-plus').addEventListener('click', function () { st.cols = Math.min(10, st.cols + 1); LS.set('cols', st.cols); renderControls(); renderBody(); });
    $('#sl-quick').addEventListener('click', function () { st.quick = !st.quick; LS.set('quick', st.quick); renderControls(); toast(st.quick ? 'Marcação rápida ligada: toque na moeda para marcar ou desmarcar.' : 'Marcação rápida desligada.'); });
    $('#sl-focus').addEventListener('click', function () { setFocus(!st.focus); });
    $('#sl-theme').addEventListener('click', function () {
      var n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('mydeck-theme', n); } catch (e) { }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { var z = $('#sl-zoom'); if (z) { z.remove(); rotuloVoltar(); return; } if (!$('#sl-overlay').hidden) { closeSheet(); return; } if (st.organize) { setOrganize(false); return; } if (emFoco()) setFocus(false); }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && st.mode === 'binder' && !isHome() && $('#sl-overlay').hidden && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        var b = $('[data-bnav="' + (e.key === 'ArrowLeft' ? '-1' : '1') + '"]'); if (b && !b.disabled) b.click();
      }
    });
    document.addEventListener('error', function (e) {
      var i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.fb) return;
      var s = document.createElement('span'); s.className = 'sl-ph'; s.textContent = i.dataset.fb; i.replaceWith(s);
    }, true);
    // voltar do aparelho: um passo por vez
    window.addEventListener('popstate', function (e) {
      if (!(e.state && e.state.slBase)) return;
      if (voltarUm()) { armarVoltar(); try { history.replaceState(history.state, '', location.pathname + location.search + hashOf(st.view)); } catch (err) { } }
      else history.back();
    });
    ['click', 'keyup'].forEach(function (ev) { document.addEventListener(ev, function () { setTimeout(armarVoltar, 0); }, true); });
    var rT; addEventListener('resize', function () { clearTimeout(rT); rT = setTimeout(function () { applyFocus(); if (st.mode === 'binder' && !isHome()) renderBody(); }, 200); });
  }

  async function bootShare() {
    document.body.classList.add('fn-share', 'sl-shared');
    st.view = 'share'; st.q = ''; st.status = 'all'; st.cond = ''; st.orig = ''; st.quick = false; st.focus = false; st.organize = false;
    renderAll();
    var r = await sbClient.rpc('coin_share_get', { p_token: SHARE_TOK });
    loaded = true; mineLoaded = true;
    var d = r && !r.error ? r.data : null;
    if (d && Array.isArray(d.items)) {
      all = d.items.map(function (x) { x.status = 'approved'; return x; }); buildIndex();
      owned = shareOwned = {}; Object.keys(d.owned || {}).forEach(function (k) { shareOwned[k] = Math.max(1, +d.owned[k] || 1); });
      shareMeta = {}; Object.keys(d.meta || {}).forEach(function (k) { var mt = cleanMeta(d.meta[k]); if (mt) shareMeta[k] = mt; });
      SHARE = { title: d.title, kind: d.kind, color: hex(d.color), color2: hex(d.color2), list: all.slice() };
      st.status = ['all', 'have', 'miss'].indexOf(d.filter) >= 0 ? d.filter : 'all';
      st.mode = ['grid', 'binder', 'table'].indexOf(d.view_mode) >= 0 ? d.view_mode : 'grid';
      if (POCKETS.some(function (p) { return p.id === String(d.pocket); })) st.pocket = String(d.pocket);
      st.sort = 'custom';
      applyLinkFilters();
      try { document.title = d.title + ' · Moedas · MyDeck'; } catch (e) { }
    } else if (r && r.error) console.error('[moedas] link', r.error);
    renderAll();
  }

  // 18/12/2026: botão flutuante de criação rápida, igual ao dos fichários
  function ensureFab() {
    if (document.getElementById('sl-fab-new')) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'sl-fab-new'; btn.className = 'fn-fab'; btn.dataset.act = 'bnew';
    btn.setAttribute('aria-label', 'Criar novo fichário de moedas'); btn.title = 'Novo fichário de moedas';
    btn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg><span>Novo fichário de moedas</span>';
    document.body.appendChild(btn);
  }
  function boot() {
    if (typeof sbClient === 'undefined' || !sbClient) return; // app.js já mostra a tela de erro de conexão
    bind(); bindOrder();
    if (SHARE_TOK) { bootShare(); return; }
    st.view = fromHash(); if (viewKind() === 'binder') st.sort = 'custom';
    renderAll();
    ensureFab();
    loadCatalog().then(function () { return loadMine(); }).then(function () { if (hasCustom() && st.sort === 'new') st.sort = 'custom'; renderAll(); armarVoltar(); handleCoopInvite(); startCoopPoll(); openMoedaParam(); });
    // o login chega de forma assíncrona
    setInterval(function () {
      var u = loggedIn() ? uid() : '';
      if (u === user) return; user = u;
      if (loaded) loadMine().then(function () { renderAll(); handleCoopInvite(); }); else banner();
    }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
