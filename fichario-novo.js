/* Fichário (beta) — interface nova do MyDeck.
- Usa o MESMO motor do site (app.js): login, leitura da coleção, toggleSlot(), saveSlot() e catálogos.
- Nenhuma marcação, qualidade, lote ou progresso é salvo no localStorage: tudo vai para o banco (Supabase).
- Modo demonstração (?demo): coleção fictícia só na tela, não grava nada. */
(function () {
  'use strict';

  // ── utilidades ─────────────────────────────────────────────
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };

  var cbDexCache = new WeakMap();
  function resetDexIconCache() {
    cbDexCache = new WeakMap();
  }

  function cbDominantDex(b) {
    if (!b || !Array.isArray(b.card_ids) || !b.card_ids.length) return null;
    if (cbDexCache.has(b)) return cbDexCache.get(b);

    var counts = {};
    var totalPokemonCards = 0;
    var missingCards = 0;

    b.card_ids.forEach(function (r) {
      if (!r || !r.set || r.n == null) return;
      var card = null;
      try {
        var list = (typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP[r.set]) ? (SET_CARDS_MAP[r.set]() || []) : [];
        card = list.filter(function (x) { return String(x.n) === String(r.n); })[0];
      } catch (e) { }
      if (!card) {
        missingCards++;
        return;
      }

      var d = dexOf(card);
      if (d != null && d > 0) {
        counts[d] = (counts[d] || 0) + 1;
        totalPokemonCards++;
      }
    });

    var bestDex = null;
    var bestCount = 0;
    Object.keys(counts).forEach(function (dKey) {
      if (counts[dKey] > bestCount) {
        bestCount = counts[dKey];
        bestDex = Number(dKey);
      }
    });

    // Maioria estrita (> 50% das cartas de Pokémon do fichário)
    var result = (totalPokemonCards > 0 && bestCount > totalPokemonCards / 2) ? bestDex : null;
    // Só salva em cache definitivo quando todas as cartas do fichário já foram carregadas
    if (missingCards === 0) {
      cbDexCache.set(b, result);
    }
    return result;
  }

  function renderDexSprite(d, size) {
    var s = Math.round((size || 20) * 1.3);
    return '<img class="ico pk-ico" width="' + s + '" height="' + s + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + esc(dexArt(d)) + '"' + (d > 151 ? ' onerror="__fnArtFb(this,' + d + ')"' : '') + '>';
  }

  function bIco(b, size, tipo) {
    var sz = size || 20;
    var cfg = (b && b.filter_config) || {};
    var customDex = Number(cfg.custom_dex);
    if (customDex > 0) return renderDexSprite(customDex, sz);

    var t = tipo || (typeof cbType === 'function' ? cbType(b) : ''), n;

    if (cfg.favorites === true) n = 'star';
    else if (t === 'artist') n = 'palette';
    else if (t === 'pokemon') n = 'pokeball';
    else if (t === 'masterdex') n = 'pokedex';
    else if (t === 'preset') n = 'crown';
    else {
      // Fallback: se não escolheu ícone manual, usa o Pokémon dominante (>50%)
      var domDex = cbDominantDex(b);
      if (domDex) return renderDexSprite(domDex, sz);
      n = 'book';
    }
    return MD_ICO(n, { size: sz });
  }

  function pkIco(b, size) {
    var cfg = (b && b.filter_config) || {};
    var d = Number(cfg.custom_dex) || Number(cfg.dex);
    if (!d) return MD_ICO('pokeball', { size: size });
    return renderDexSprite(d, size);
  }

  var I = function (n, sz, o) { return MD_ICO(n, Object.assign({ size: sz || 16 }, o || {})); };
  var isIcoHtml = function (x) { return /^<(img|svg)/.test(x); };
  function setIco(id, fallback) {
    var k = setKey(id); var ok = k === 'cel30' || (typeof LMT_CODES !== 'undefined' && LMT_CODES[k]);
    return ok ? '<img class="set-ico" src="site-imagens/colecoes/' + esc(k) + '.png" alt="" loading="lazy" decoding="async">' : esc(fallback || '🃏');
  }
  // Apenas preferências de interface (visualização, colunas, idioma, abas abertas).
  // Nenhuma marcação, progresso, qualidade ou lote de carta é salvo aqui.
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('fn_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('fn_' + k, JSON.stringify(v)); } catch (e) { } }
  };
  var CUR = 'R$';
  var money = function (v) {
    if (v == null || isNaN(v)) return '—';
    return CUR === '$' ? '$ ' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  var money0 = function (v) { return v >= 100 ? (CUR === '$' ? '$ ' + Math.round(v).toLocaleString('en-US') : 'R$ ' + Math.round(v).toLocaleString('pt-BR')) : money(v); };

  var DEMO = /[?&]demo\b/.test(location.search);
  var VERSION_NAME = { N: 'Normal', RH: 'Reverse Holo', RH2: 'Reverse Holo 2', F: 'Foil / Holo', SP: 'Especial' };
  var GROUP_NAME = { ME: 'Mega Evolução', SV: 'Escarlate & Violeta' };

  // ── qualidade / estado da carta (100% via banco / origins) ──
  var COND_PREFIX = 'cond:';
  var LOT_PREFIX = 'lot:';
  var CARD_CONDITIONS = [
    { code: 'M', label: 'Nova' },
    { code: 'NM', label: 'Praticamente Nova' },
    { code: 'SP', label: 'Usada Levemente' },
    { code: 'MP', label: 'Usada Moderadamente' },
    { code: 'HP', label: 'Muito Usada' },
    { code: 'D', label: 'Danificada' }
  ];

  function isValidCond(code) {
    return CARD_CONDITIONS.some(function (x) { return x.code === code; });
  }

  function isMetaOrigin(o) {
    var s = String(o || '');
    return s.indexOf(COND_PREFIX) === 0 || s.indexOf(LOT_PREFIX) === 0;
  }

  function parseOriginsMeta(origins) {
    var plain = [];
    var cond = '';
    var lots = [];
    (origins || []).forEach(function (o) {
      var s = String(o || '');
      if (!s) return;
      if (s.indexOf(COND_PREFIX) === 0) {
        var cd = s.slice(COND_PREFIX.length);
        if (isValidCond(cd)) cond = cd;
      } else if (s.indexOf(LOT_PREFIX) === 0) {
        try {
          var obj = JSON.parse(s.slice(LOT_PREFIX.length));
          if (obj && (Number(obj.q) || 0) > 0) {
            lots.push({
              qty: Math.max(1, Number(obj.q) || 1),
              cond: isValidCond(obj.c) ? obj.c : '',
              origins: Array.isArray(obj.o) ? obj.o.filter(function (x) { return x && !isMetaOrigin(x); }) : []
            });
          }
        } catch (e) { }
      } else {
        plain.push(s);
      }
    });
    return { plain: plain, cond: cond, lots: lots };
  }

  function buildOriginsMeta(plainOrigins, cond, lots) {
    var out = (plainOrigins || []).filter(function (o) { return o && !isMetaOrigin(o); });
    if (isValidCond(cond)) out.push(COND_PREFIX + cond);
    (lots || []).forEach(function (it) {
      var q = Number(it.qty) || 0;
      if (q <= 0) return;
      var payload = { q: q };
      if (isValidCond(it.cond)) payload.c = it.cond;
      var po = (it.origins || []).filter(function (x) { return x && !isMetaOrigin(x); });
      if (po.length) payload.o = po;
      out.push(LOT_PREFIX + JSON.stringify(payload));
    });
    return out;
  }

  function lotsOf(baseKey) {
    var e = entryOf(baseKey);
    if (!e || e.qty <= 0) return [];
    return parseOriginsMeta(e.origins).lots;
  }

  function saveLots(baseKey, list) {
    if (SHARE) return;
    var e = entryOf(baseKey);
    if (!e || e.qty <= 0) return;
    var meta = parseOriginsMeta(e.origins);
    var cleanLots = (list || []).filter(function (it) { return (Number(it.qty) || 0) > 0; });
    var nextOrigins = buildOriginsMeta(meta.plain, meta.cond, cleanLots);
    setEntryByKey(baseKey, e.qty, nextOrigins);
  }

  function totalQtyOf(baseKey) {
    var baseE = entryOf(baseKey);
    var baseQty = baseE.qty || 0;
    if (baseQty <= 0) return 0;
    var extraQty = lotsOf(baseKey).reduce(function (acc, l) { return acc + l.qty; }, 0);
    return baseQty + extraQty;
  }

  function condOf(key) {
    var e = entryOf(key);
    if (!e || e.qty <= 0) return '';
    return parseOriginsMeta(e.origins).cond;
  }

  function condLabel(code) {
    var hit = CARD_CONDITIONS.filter(function (x) { return x.code === code; })[0];
    return hit ? (hit.code + ' · ' + hit.label) : '';
  }

  function setCondSync(n, ver, code) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var e = entryOf(key);
    if (e.qty <= 0) return;

    var meta = parseOriginsMeta(e.origins);
    var nextCode = (!code || meta.cond === code) ? '' : code;
    var nextOrigins = buildOriginsMeta(meta.plain, nextCode, meta.lots);
    setEntry(n, ver, e.qty, nextOrigins);
  }

  function cardCondBadge(id, c, ver) {
    var sl = ver ? [{ ver: ver }] : slotsOf(id, c);
    var codes = [];

    for (var i = 0; i < sl.length; i++) {
      var k = keyOf(id, c, sl[i].ver);

      var cd = condOf(k);
      if (cd && codes.indexOf(cd) < 0) {
        codes.push(cd);
      }

      var lots = lotsOf(k);
      for (var j = 0; j < lots.length; j++) {
        var lcd = lots[j].cond;
        if (lcd && codes.indexOf(lcd) < 0) {
          codes.push(lcd);
        }
      }
    }

    if (!codes.length) return '';

    var rank = { M: 0, NM: 1, SP: 2, MP: 3, HP: 4, D: 5 };
    codes.sort(function (a, b) {
      return (rank[a] != null ? rank[a] : 99) - (rank[b] != null ? rank[b] : 99);
    });

    return '<div class="fn-conds">' + codes.map(function (code) {
      return '<span class="fn-cond c-' + esc(code) + '" title="' + esc(condLabel(code)) + '">' + esc(code) + '</span>';
    }).join('') + '</div>';
  }

  function condCountsHtml(scope) {
    var counts = {};
    CARD_CONDITIONS.forEach(function (q) { counts[q.code] = 0; });

    function addQty(code, qty) {
      var qNum = Number(qty) || 0;
      if (!code || qNum <= 0 || counts[code] == null) return;
      counts[code] += qNum;
    }

    function tallyByKey(key) {
      var e = entryOf(key);
      if (e && e.qty > 0) {
        addQty(condOf(key), e.qty);
        var lots = lotsOf(key);
        for (var i = 0; i < lots.length; i++) {
          addQty(lots[i].cond, lots[i].qty);
        }
      }
    }

    if (scope && scope.kind === 'dex') {
      var bid = scope.bid || 'shared';
      var isVar = !!scope.isVar;
      (scope.species || []).forEach(function (sp) {
        var sKey = dexSlotId(sp);
        var c = scope.bySlot && scope.bySlot[sKey];
        if (!c) return;
        slotsOf(scope.id, c).forEach(function (s) {
          var sid = c._set || sidOf(scope.id, c);
          var k = resolveDexKey(bid, sid, c.n, s.ver, isVar);
          if (k) tallyByKey(k);
        });
      });
    } else if (scope && scope.kind === 'pk') {
      (scope.pages || []).forEach(function (pg) {
        (pg || []).forEach(function (sl) {
          if (!sl || !sl.c || !sl.r) return;
          tallyByKey(keyOf('', sl.c, sl.r.ver));
        });
      });
    } else {
      var id = (scope && scope.id) || st.set;
      var cards = (scope && scope.cards) || cur.cards || [];
      cards.forEach(function (c) {
        slotsOf(id, c).forEach(function (s) {
          tallyByKey(keyOf(id, c, s.ver));
        });
      });
    }

    var parts = [];
    CARD_CONDITIONS.forEach(function (q) {
      var n = counts[q.code] || 0;
      if (n > 0) {
        parts.push('<span><b class="fn-cond c-' + esc(q.code) + '" style="padding:1px 5px;border-radius:4px">' + esc(q.code) + '</b> ' + n + '</span>');
      }
    });

    return parts.join('');
  }

  // ── estado ─────────────────────────────────────────────────
  var defCols = innerWidth < 480 ? 3 : innerWidth < 800 ? 4 : innerWidth < 1200 ? 6 : 7;
  var st = {
    set: (location.hash || '').replace('#', '') || 'home',
    q: '', status: 'all', sort: 'num',
    homeSort: LS.get('homeSort', 'created-desc'),
    view: LS.get('view', 'grid'),
    cols: LS.get('cols', defCols),
    lang: LS.get('lang', 'pt'),
    progMode: LS.get('progMode', 'slots'),
    progModes: LS.get('progModes', {}),
    dexModes: LS.get('dexModes', {}),
    pocket: (function () { var p = String(LS.get('pocket', '9')); return p === '20a' ? '20b' : p; })(),
    focus: false,
    tableFocus: LS.get('tableFocus', false),
    sideCollapsed: LS.get('sideCollapsed', false),
    artist: '',
    bpage: 0,
    collapsedSecs: {}
  };

  function secKey(lbl) {
    return String(lbl || '').replace(/^[^\wÀ-ú]+/, '').trim();
  }
  var POCKETS = [{ id: '4', cols: 2, per: 4, label: '2×2' }, { id: '9', cols: 3, per: 9, label: '3×3' }, { id: '12', cols: 4, per: 12, label: '4×3' },
    { id: '16', cols: 4, per: 16, label: '4×4' }, { id: '20b', cols: 5, per: 20, label: '5×4' }];
  function pocketCfg() { return POCKETS.filter(function (p) { return p.id === String(st.pocket); })[0] || POCKETS[1]; }
  var FAMILY = ['cel30', 'cel30jp', 'cel30cn'];
  var REGION = { pt: 'cel30', en: 'cel30', jp: 'cel30jp', cn: 'cel30cn' };
  function setKey(id) { return FAMILY.indexOf(id) >= 0 ? 'cel30' : id; }
  // versões em japonês/chinês são a mesma carta em outro idioma: não contam de novo nas listas por ilustrador
  function isLangCopy(id) { return FAMILY.indexOf(id) > 0; }
  var demoSet = new Set();
  var demoQty = new Map();
  (function seedDemo() {
    if (!DEMO) return;
    var seed = 7; var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    window.__fnSeed = rnd;
  })();

  function progScopeId(id) {
    var target = id || st.set;
    if (isDex(target)) {
      var db = dexBinder(target);
      return 'dex:' + String((db && db.id) || String(target).replace(/^dex:/, ''));
    }
    if (isCb(target)) {
      var b = cbBinder(target);
      return 'cb:' + String((b && b.id) || String(target).replace(/^cb:/, ''));
    }
    return 'set:' + setKey(target);
  }

  function getProgMode(id) {
    if (isDex(id || st.set)) return 'cards';
    var map = st.progModes || {};
    var k = progScopeId(id);
    return map[k] === 'cards' ? 'cards' : 'slots';
  }

  function setProgMode(id, mode) {
    if (isDex(id || st.set)) return;
    var m = mode === 'cards' ? 'cards' : 'slots';
    var next = Object.assign({}, st.progModes || {});
    next[progScopeId(id)] = m;
    st.progModes = next;
    LS.set('progModes', next);
  }

  // ── Modo da Pokédex: Espécies (standard) vs Com Variações (variants) ──
  function getDexMode(id) {
    var target = id || st.set;
    if (SHARE && SHARE.dex && SHARE.dexMode) return SHARE.dexMode;
    var map = st.dexModes || {};
    var k = progScopeId(target);
    return map[k] === 'variants' ? 'variants' : 'standard';
  }

  function setDexMode(id, mode) {
    var m = mode === 'variants' ? 'variants' : 'standard';
    var next = Object.assign({}, st.dexModes || {});
    next[progScopeId(id)] = m;
    st.dexModes = next;
    LS.set('dexModes', next);
  }

  function isDexVariants(id) {
    return getDexMode(id) === 'variants';
  }

  function tagDuplicateCards(cards, defaultSet) {
    var seen = {};
    return (cards || []).map(function (c) {
      var sid = c._set || c._setId || defaultSet || '';
      var baseKey = c._k ? String(c._k) : (sid + ':' + String(c.n));
      var count = (seen[baseKey] || 0) + 1;
      seen[baseKey] = count;
      if (count === 1 && !c._k) {
        return Object.assign({}, c, { _dupIdx: 0 });
      }
      var k = c._k ? (String(c._k) + (count > 1 ? '#' + count : '')) : (sid + ':' + String(c.n) + (count > 1 ? '#d' + count : ''));
      return Object.assign({}, c, {
        _set: sid || c._set,
        _k: k,
        _dupIdx: count - 1
      });
    });
  }

  // ── ponte com o motor ──────────────────────────────────────
  function engineReady() { return typeof getSetData === 'function' && typeof getSlots === 'function' && typeof SET_CATALOG !== 'undefined'; }
  function loggedIn() { try { return !!uid(); } catch (e) { return false; } }
  var SHARE = null;

  var manualOwnedMemory = {};
  var manualSaveQueues = {};
  var lastManualSaveTs = 0;

  function manualMapOf(b) {
    if (!b) return {};
    var bid = String(b.id);
    if (!SHARE && manualOwnedMemory[bid]) {
      return manualOwnedMemory[bid];
    }
    var cfg = b.filter_config || {};
    return (cfg.manual_owned && typeof cfg.manual_owned === 'object') ? cfg.manual_owned : {};
  }

  function manualEntryByKey(b, key) {
    var map = manualMapOf(b);
    var raw = map[key];
    if (!raw) return null;
    var q = Number(raw.qty);
    if (!isFinite(q) || q <= 0) q = 1;
    return { qty: q, origins: Array.isArray(raw.origins) ? raw.origins.slice() : [] };
  }

  function applyManualBinderLocal(b, nextMap) {
    var bid = String(b.id);
    manualOwnedMemory[bid] = Object.assign({}, nextMap);

    var latest = cbById(bid) || b;
    var cfg = Object.assign({}, (latest && latest.filter_config) || {}, { manual_owned: manualOwnedMemory[bid] });
    var nb = Object.assign({}, latest, { filter_config: cfg });

    if (!DEMO && typeof customBinders !== 'undefined' && Array.isArray(customBinders)) {
      var idx = customBinders.findIndex(function (x) { return String(x.id) === bid; });
      if (idx >= 0) customBinders[idx] = nb;
    }
    if (cur.binder && String(cur.binder.id) === bid) {
      cur.binder = nb;
    }
    return nb;
  }

  async function persistManualFilterConfig(target, nextCfg) {
    if (DEMO) {
      return await cbSave(Object.assign({}, target, { filter_config: nextCfg }));
    }
    if (typeof sbClient !== 'undefined' && sbClient && loggedIn()) {
      var res = await sbClient
        .from('custom_binders')
        .update({ filter_config: nextCfg })
        .eq('id', target.id)
        .eq('user_id', uid())
        .select('*')
        .single();
      if (!res.error && res.data) {
        return res.data;
      }
    }
    return await cbSave(Object.assign({}, target, { filter_config: nextCfg }));
  }

  function flushManualBinderQueue(bid) {
    var q = manualSaveQueues[bid];
    if (!q || q.inFlight) return;

    q.inFlight = true;
    q.dirty = false;

    var target = cbById(bid);
    if (!target) {
      q.inFlight = false;
      return;
    }

    var snapshotMap = Object.assign({}, manualMapOf(target));
    var nextCfg = Object.assign({}, target.filter_config || {}, { manual_owned: snapshotMap });

    persistManualFilterConfig(target, nextCfg).then(function (saved) {
      lastManualSaveTs = Date.now();
      if (saved) {
        var freshest = cbById(bid) || target;
        var freshestMap = Object.assign({}, manualMapOf(freshest));
        manualOwnedMemory[bid] = freshestMap;

        var merged = Object.assign({}, freshest, saved, {
          filter_config: Object.assign({}, freshest.filter_config || {}, (saved && saved.filter_config) || {}, { manual_owned: freshestMap })
        });
        if (!DEMO && typeof customBinders !== 'undefined' && Array.isArray(customBinders)) {
          var idx = customBinders.findIndex(function (x) { return String(x.id) === bid; });
          if (idx >= 0) customBinders[idx] = merged;
        }
        if (cur.binder && String(cur.binder.id) === bid) {
          cur.binder = merged;
        }
        q.lastConfirmedMap = Object.assign({}, snapshotMap);
      } else {
        if (!q.dirty && q.lastConfirmedMap) {
          applyManualBinderLocal(target, Object.assign({}, q.lastConfirmedMap));
          if (isCb(st.set) && cur.binder && String(cur.binder.id) === bid) {
            progCache = {};
            renderHero();
            renderBody();
            renderSide();
          }
        }
        toast('Não foi possível salvar. Tente de novo.');
      }
    }).finally(function () {
      q.inFlight = false;
      lastManualSaveTs = Date.now();
      if (q.dirty) {
        flushManualBinderQueue(bid);
      }
    });
  }

  function enqueueManualEntry(b, key, qty, origins) {
    if (!b || SHARE) return;
    var bid = String(b.id);
    var latest = cbById(bid) || b;

    if (!manualSaveQueues[bid]) {
      manualSaveQueues[bid] = {
        inFlight: false,
        dirty: false,
        lastConfirmedMap: Object.assign({}, manualMapOf(latest))
      };
    }

    var nextMap = Object.assign({}, manualMapOf(latest));
    if (qty <= 0) {
      delete nextMap[key];
    } else {
      nextMap[key] = { qty: Number(qty) || 1, origins: Array.isArray(origins) ? origins.slice() : [] };
    }

    applyManualBinderLocal(latest, nextMap);
    manualSaveQueues[bid].dirty = true;
    flushManualBinderQueue(bid);
  }

  function has(key) {
    if (String(key).indexOf('mcb:') === 0) {
      var parts = String(key).split(':');
      var b = cbById(parts[1]);
      return !!(b && manualEntryByKey(b, key));
    }
    if (DEMO) return demoSet.has(key);
    if (SHARE) return SHARE.keys.has(key);
    return typeof collected !== 'undefined' && collected.has(key);
  }

  async function saveManualMapBatch(b, nextMap) {
    if (!b || SHARE) return null;
    var bid = String(b.id);
    var latest = cbById(bid) || b;
    var prevMap = Object.assign({}, manualMapOf(latest));

    if (!manualSaveQueues[bid]) {
      manualSaveQueues[bid] = { inFlight: false, dirty: false, lastConfirmedMap: prevMap };
    }
    manualSaveQueues[bid].dirty = false;

    applyManualBinderLocal(latest, nextMap);
    var nextCfg = Object.assign({}, latest.filter_config || {}, { manual_owned: Object.assign({}, nextMap) });

    var saved = await persistManualFilterConfig(latest, nextCfg);
    lastManualSaveTs = Date.now();

    if (saved) {
      manualSaveQueues[bid].lastConfirmedMap = Object.assign({}, nextMap);
      var freshest = cbById(bid) || latest;
      var freshestMap = Object.assign({}, manualMapOf(freshest));
      var merged = Object.assign({}, freshest, saved, {
        filter_config: Object.assign({}, freshest.filter_config || {}, (saved && saved.filter_config) || {}, { manual_owned: freshestMap })
      });
      if (!DEMO && typeof customBinders !== 'undefined' && Array.isArray(customBinders)) {
        var idx = customBinders.findIndex(function (x) { return String(x.id) === bid; });
        if (idx >= 0) customBinders[idx] = merged;
      }
      if (cur.binder && String(cur.binder.id) === bid) {
        cur.binder = merged;
      }
      return merged;
    } else {
      applyManualBinderLocal(latest, prevMap);
      return null;
    }
  }

  function entryOf(key) {
    if (String(key).indexOf('mcb:') === 0) {
      var parts = String(key).split(':');
      var b = cbById(parts[1]);
      return (b && manualEntryByKey(b, key)) || { qty: 0, origins: [] };
    }
    if (SHARE) {
      if (SHARE.entries && SHARE.entries.has(key)) {
        var se = SHARE.entries.get(key);
        return { qty: se.qty || 1, origins: (se.origins || []).slice() };
      }
      return { qty: SHARE.keys.has(key) ? 1 : 0, origins: [] };
    }
    if (DEMO) return demoSet.has(key) ? (demoQty.get(key) || { qty: 1, origins: [] }) : { qty: 0, origins: [] };
    if (typeof collectedQty !== 'undefined' && collectedQty.has(key)) { var e = collectedQty.get(key); return { qty: e.qty || 1, origins: (e.origins || []).slice() }; }
    return { qty: has(key) ? 1 : 0, origins: [] };
  }
  function ck(c) { return c._k || c.n; }
  function sidOf(id, c) { return (c && (c._set || c._setId)) || id; }
  function findCard(k) {
    var exact = cur.cards.filter(function (x) { return String(ck(x)) === String(k); })[0];
    if (exact) return exact;
    return cur.cards.filter(function (x) { return String(x.n) === String(k); })[0];
  }
  function langSfx(sid) {
    if (sid === 'cel30jp' || sid === 'cel30cn') return '';
    var l = effLang(sid); return l === 'pt' ? '' : '-' + l;
  }

  // Chaves isoladas para Pokédex: separa o modo Espécies ('dex-{id}:') do modo Variações ('dexv-{id}:')
  function dexSlotKey(dexId, sid, n, ver, isVar) {
    var base = slotKey(sid + ':', n, ver);
    var prefix = isVar ? 'dexv-' : 'dex-';
    return prefix + String(dexId || 'shared') + ':' + base;
  }
  function resolveDexKey(dexId, sid, n, ver, isVar) {
    var base = slotKey(sid + ':', n, ver);
    if (isVar) {
      if (dexId && has('dexv-' + String(dexId) + ':' + base)) return 'dexv-' + String(dexId) + ':' + base;
      if (has('dexv-shared:' + base)) return 'dexv-shared:' + base;
      if (SHARE && SHARE.dexVarAnyKeys) {
        var hitV = SHARE.dexVarAnyKeys.get(base);
        if (hitV) return hitV;
      }
      return null;
    }
    if (dexId && has('dex-' + String(dexId) + ':' + base)) return 'dex-' + String(dexId) + ':' + base;
    if (has('dex-shared:' + base)) return 'dex-shared:' + base;
    if (SHARE && SHARE.dexAnyKeys) {
      var hit = SHARE.dexAnyKeys.get(base);
      if (hit) return hit;
    }
    return null;
  }
  function hasDexSlot(dexId, sid, n, ver, isVar) {
    return !!resolveDexKey(dexId, sid, n, ver, isVar);
  }
  function isManualStandaloneBinder(b) {
    if (!b || cbIsFav(b)) return false;
    var t = cbType(b);
    return !t || t === 'manual';
  }

  function activeManualBinder(id) {
    var targetId = id || st.set;
    if (!isCb(targetId)) return null;
    var b = (cur.binder && 'cb:' + String(cur.binder.id) === String(targetId))
      ? cur.binder
      : cbBinder(targetId);
    return isManualStandaloneBinder(b) ? b : null;
  }

  function manualSlotKey(sid, c, ver) {
    var nStr = String(c && c.n != null ? c.n : c);
    var langSuffix = (c && c._lang && c._lang !== 'pt') ? ('@' + c._lang) : '';
    var dupSuffix = (c && c._dupIdx > 0) ? ('#d' + c._dupIdx) : '';
    return slotKey(sid + ':', nStr + langSuffix + dupSuffix, ver);
  }

  function keyOf(id, c, ver) {
    var sid = sidOf(id, c);
    if (isDex(id)) {
      var bid = String(id || '').replace(/^dex:/, '') || (cur.binder && cur.binder.id) || 'shared';
      var isVar = isDexVariants(id);
      if (SHARE) {
        var resolved = resolveDexKey(bid, sid, String(c.n), ver, isVar);
        return resolved || dexSlotKey(bid, sid, String(c.n), ver, isVar);
      }
      return dexSlotKey(bid, sid, String(c.n), ver, isVar);
    }
    var mb = activeManualBinder(id);
    if (mb) {
      return 'mcb:' + String(mb.id) + ':' + manualSlotKey(sid, c, ver);
    }
    // Favoritos (cb:*) e Pokémon (pk:*) continuam usando a chave da coleção principal
    if (isCb(id) || isPk(id)) {
      var sfx = (c && c._lang) ? langSfxFor(sid, c._lang) : '';
      return slotKey(sid + sfx + ':', String(c.n), ver);
    }
    return slotKey(sid + (c._k ? '' : langSfx(sid)) + ':', String(c.n), ver);
  }

  function priceOf(id, c, sl) {
    var base = (sl && sl.price != null) ? sl.price : c.price;
    if (c._k || effLang(sidOf(id, c)) === 'pt') return base || 0;
    var i = i18n(c, id); if (i.symbol !== '$' || !c.price) return base || 0;
    return (i.price || 0) * ((base || c.price) / c.price);
  }

  function setData(id) {
    var prev = currentSet;
    try {
      currentSet = id;
      var d = getSetData();
      if (id !== 'me04' && d && d.cards === CARDS) return null;
      if (d && Array.isArray(d.cards)) {
        return Object.assign({}, d, { cards: tagDuplicateCards(d.cards, id) });
      }
      return d;
    } catch (e) { return null; } finally { currentSet = prev; }
  }
  function slotsOf(id, c) { try { return getSlots(c, sidOf(id, c)) || []; } catch (e) { return []; } }
  function stateOf(id, c) {
    var sl = slotsOf(id, c); if (!sl.length) return { st: 'miss', have: 0, tot: 0, sl: sl };
    var h = 0; sl.forEach(function (s) { if (has(keyOf(id, c, s.ver))) h++; });
    return { st: h === 0 ? 'miss' : h === sl.length ? 'have' : 'part', have: h, tot: sl.length, sl: sl };
  }
  function langsOf(id) { return (typeof FIC_LANG_SETS !== 'undefined' && FIC_LANG_SETS[id]) || null; }
  function effLang(id) {
    var l = langsOf(id); if (!l) return 'pt';
    if (id === 'cel30jp') return 'jp'; if (id === 'cel30cn') return 'cn';
    return l.indexOf(st.lang) >= 0 ? st.lang : 'pt';
  }
  var LANG_LABELS = { pt: 'Português', en: 'Inglês', jp: 'Japonês', cn: 'Chinês' };
  var LANG_SHORT = { pt: 'PT', en: 'EN', jp: 'JP', cn: 'CN' };

  function setAvailLangs(sid) {
    if (sid === 'cel30jp') return ['jp'];
    if (sid === 'cel30cn') return ['cn'];
    var l = langsOf(sid);
    return (Array.isArray(l) && l.length) ? l.slice() : ['pt'];
  }

  function normCardLang(sid, lang) {
    var avail = setAvailLangs(sid);
    return (lang && avail.indexOf(lang) >= 0) ? lang : avail[0];
  }

  function langSfxFor(sid, lang) {
    if (sid === 'cel30jp' || sid === 'cel30cn') return '';
    var l = normCardLang(sid, lang);
    return l === 'pt' ? '' : '-' + l;
  }

  function lgOf(id, c) {
    if (c && c._lang) return c._lang;
    return c && c._k ? 'pt' : effLang(sidOf(id, c));
  }
  function i18n(c, id) { try { return cardI18n(c, lgOf(id, c)); } catch (e) { return { name: c.name, price: c.price, symbol: 'R$' }; } }
  function priceFmt(c, id) {
    var i = i18n(c, id); if (i.price == null || isNaN(i.price)) return '—';
    return i.symbol === '$' ? '$ ' + Number(i.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : money0(i.price);
  }
  function imgSrc(d, id, c, big) {
    var u = imgRaw(d, id, c);
    if (big) return u;
    try { return typeof imgThumb === 'function' ? imgThumb(u) : u; } catch (e) { return u; }
  }
  function imgRaw(d, id, c) {
    try {
      var sid = sidOf(id, c);
      if (typeof getBinderImg === 'function') { var u = getBinderImg(c, sid, lgOf(id, c)); if (u) return u; }
      if (d && d.imgFn) { var u2 = d.imgFn(c.n); if (u2) return u2; }
    } catch (e) { }
    return c.img || '';
  }

  var dexMemo = new Map(), dexBySlug = null;
  function dexOf(c) {
    if (c.dex != null && c.dex !== '') { var n0 = parseInt(String(c.dex).split(',')[0], 10); if (!isNaN(n0)) return n0; }
    if (dexMemo.has(c)) return dexMemo.get(c);
    var v = null;
    try {
      if (typeof normalizeCardNameToSpeciesSlug === 'function' && typeof POKEDEX_NACIONAL !== 'undefined') {
        if (!dexBySlug) { dexBySlug = {}; POKEDEX_NACIONAL.forEach(function (x) { dexBySlug[x.slug] = x.dex; }); }
        var sl = normalizeCardNameToSpeciesSlug(c.nameEn || c.name); v = (sl && dexBySlug[sl]) || null;
      }
    } catch (e) { }
    dexMemo.set(c, v); return v;
  }

  // ── Variações Regionais e Formas Alternativas na Pokédex ──────────────
  // Mapeia formas regionais/alternativas associadas a cada #dex na ordem da Pokédex Nacional
  var DEX_EXTRA_FORMS = {
    19: [{ id: 'alola', label: 'Rattata de Alola', artId: 10091 }],
    20: [{ id: 'alola', label: 'Raticate de Alola', artId: 10092 }],
    26: [{ id: 'alola', label: 'Raichu de Alola', artId: 10100 }],
    27: [{ id: 'alola', label: 'Sandshrew de Alola', artId: 10101 }],
    28: [{ id: 'alola', label: 'Sandslash de Alola', artId: 10102 }],
    37: [{ id: 'alola', label: 'Vulpix de Alola', artId: 10103 }],
    38: [{ id: 'alola', label: 'Ninetales de Alola', artId: 10104 }],
    50: [{ id: 'alola', label: 'Diglett de Alola', artId: 10105 }],
    51: [{ id: 'alola', label: 'Dugtrio de Alola', artId: 10106 }],
    52: [
      { id: 'alola', label: 'Meowth de Alola', artId: 10107 },
      { id: 'galar', label: 'Meowth de Galar', artId: 10161 }
    ],
    53: [{ id: 'alola', label: 'Persian de Alola', artId: 10108 }],
    58: [{ id: 'hisui', label: 'Growlithe de Hisui', artId: 10229 }],
    59: [{ id: 'hisui', label: 'Arcanine de Hisui', artId: 10230 }],
    74: [{ id: 'alola', label: 'Geodude de Alola', artId: 10109 }],
    75: [{ id: 'alola', label: 'Graveler de Alola', artId: 10110 }],
    76: [{ id: 'alola', label: 'Golem de Alola', artId: 10111 }],
    77: [{ id: 'galar', label: 'Ponyta de Galar', artId: 10162 }],
    78: [{ id: 'galar', label: 'Rapidash de Galar', artId: 10163 }],
    79: [{ id: 'galar', label: 'Slowpoke de Galar', artId: 10164 }],
    80: [{ id: 'galar', label: 'Slowbro de Galar', artId: 10165 }],
    83: [{ id: 'galar', label: "Farfetch'd de Galar", artId: 10166 }],
    88: [{ id: 'alola', label: 'Grimer de Alola', artId: 10112 }],
    89: [{ id: 'alola', label: 'Muk de Alola', artId: 10113 }],
    100: [{ id: 'hisui', label: 'Voltorb de Hisui', artId: 10231 }],
    101: [{ id: 'hisui', label: 'Electrode de Hisui', artId: 10232 }],
    103: [{ id: 'alola', label: 'Exeggutor de Alola', artId: 10114 }],
    105: [{ id: 'alola', label: 'Marowak de Alola', artId: 10115 }],
    110: [{ id: 'galar', label: 'Weezing de Galar', artId: 10167 }],
    122: [{ id: 'galar', label: 'Mr. Mime de Galar', artId: 10168 }],
    128: [
      { id: 'paldea-combat', label: 'Tauros de Paldea (Combate)', artId: 10250 },
      { id: 'paldea-blaze', label: 'Tauros de Paldea (Ígneo)', artId: 10251 },
      { id: 'paldea-aqua', label: 'Tauros de Paldea (Aquático)', artId: 10252 }
    ],
    144: [{ id: 'galar', label: 'Articuno de Galar', artId: 10169 }],
    145: [{ id: 'galar', label: 'Zapdos de Galar', artId: 10170 }],
    146: [{ id: 'galar', label: 'Moltres de Galar', artId: 10171 }],
    157: [{ id: 'hisui', label: 'Typhlosion de Hisui', artId: 10233 }],
    194: [{ id: 'paldea', label: 'Wooper de Paldea', artId: 10253 }],
    199: [{ id: 'galar', label: 'Slowking de Galar', artId: 10172 }],
    211: [{ id: 'hisui', label: 'Qwilfish de Hisui', artId: 10234 }],
    215: [{ id: 'hisui', label: 'Sneasel de Hisui', artId: 10235 }],
    222: [{ id: 'galar', label: 'Corsola de Galar', artId: 10173 }],
    263: [{ id: 'galar', label: 'Zigzagoon de Galar', artId: 10174 }],
    264: [{ id: 'galar', label: 'Linoone de Galar', artId: 10175 }],
    386: [
      { id: 'attack', label: 'Deoxys (Forma Ataque)', artId: 10001 },
      { id: 'defense', label: 'Deoxys (Forma Defesa)', artId: 10002 },
      { id: 'speed', label: 'Deoxys (Forma Velocidade)', artId: 10003 }
    ],
    413: [
      { id: 'sandy', label: 'Wormadam (Manto Arenoso)', artId: 10004 },
      { id: 'trash', label: 'Wormadam (Manto Lixo)', artId: 10005 }
    ],
    479: [
      { id: 'heat', label: 'Rotom Calor', artId: 10008 },
      { id: 'wash', label: 'Rotom Lavagem', artId: 10009 },
      { id: 'frost', label: 'Rotom Geada', artId: 10010 },
      { id: 'fan', label: 'Rotom Ventilador', artId: 10011 },
      { id: 'mow', label: 'Rotom Corte', artId: 10012 }
    ],
    483: [{ id: 'origin', label: 'Dialga (Forma Origem)', artId: 10245 }],
    484: [{ id: 'origin', label: 'Palkia (Forma Origem)', artId: 10246 }],
    487: [{ id: 'origin', label: 'Giratina (Forma Origem)', artId: 10007 }],
    492: [{ id: 'sky', label: 'Shaymin (Forma Céu)', artId: 10006 }],
    503: [{ id: 'hisui', label: 'Samurott de Hisui', artId: 10236 }],
    549: [{ id: 'hisui', label: 'Lilligant de Hisui', artId: 10237 }],
    550: [{ id: 'white-striped', label: 'Basculin (Listra Branca)', artId: 10247 }],
    554: [{ id: 'galar', label: 'Darumaka de Galar', artId: 10176 }],
    555: [{ id: 'galar', label: 'Darmanitan de Galar', artId: 10177 }],
    562: [{ id: 'galar', label: 'Yamask de Galar', artId: 10179 }],
    570: [{ id: 'hisui', label: 'Zorua de Hisui', artId: 10238 }],
    571: [{ id: 'hisui', label: 'Zoroark de Hisui', artId: 10239 }],
    618: [{ id: 'galar', label: 'Stunfisk de Galar', artId: 10180 }],
    628: [{ id: 'hisui', label: 'Braviary de Hisui', artId: 10240 }],
    641: [{ id: 'therian', label: 'Tornadus (Forma Therian)', artId: 10019 }],
    642: [{ id: 'therian', label: 'Thundurus (Forma Therian)', artId: 10020 }],
    645: [{ id: 'therian', label: 'Landorus (Forma Therian)', artId: 10021 }],
    646: [
      { id: 'white', label: 'Kyurem Branco', artId: 10023 },
      { id: 'black', label: 'Kyurem Preto', artId: 10022 }
    ],
    658: [{ id: 'ash', label: 'Ash-Greninja', artId: 10117 }],
    705: [{ id: 'hisui', label: 'Sliggoo de Hisui', artId: 10241 }],
    706: [{ id: 'hisui', label: 'Goodra de Hisui', artId: 10242 }],
    713: [{ id: 'hisui', label: 'Avalugg de Hisui', artId: 10243 }],
    718: [
      { id: '10', label: 'Zygarde (10%)', artId: 10118 },
      { id: 'complete', label: 'Zygarde (Forma Completa)', artId: 10120 }
    ],
    720: [{ id: 'unbound', label: 'Hoopa Libertado', artId: 10086 }],
    724: [{ id: 'hisui', label: 'Decidueye de Hisui', artId: 10244 }],
    741: [
      { id: 'pom-pom', label: 'Oricorio (Estilo Pom-Pom)', artId: 10123 },
      { id: 'pau', label: "Oricorio (Estilo Pa'u)", artId: 10124 },
      { id: 'sensu', label: 'Oricorio (Estilo Sensu)', artId: 10125 }
    ],
    745: [
      { id: 'midnight', label: 'Lycanroc (Forma Meia-Noite)', artId: 10126 },
      { id: 'dusk', label: 'Lycanroc (Forma Crepúsculo)', artId: 10152 }
    ],
    746: [{ id: 'school', label: 'Wishiwashi (Forma Cardume)', artId: 10127 }],
    800: [
      { id: 'dusk', label: 'Necrozma (Juba Crepúsculo)', artId: 10155 },
      { id: 'dawn', label: 'Necrozma (Asas Alvorada)', artId: 10156 },
      { id: 'ultra', label: 'Ultra Necrozma', artId: 10157 }
    ],
    849: [{ id: 'low-key', label: 'Toxtricity (Forma Grave)', artId: 10184 }],
    892: [{ id: 'rapid-strike', label: 'Urshifu (Estilo Golpe Fluido)', artId: 10191 }],
    898: [
      { id: 'ice', label: 'Calyrex Cavaleiro Glacial', artId: 10193 },
      { id: 'shadow', label: 'Calyrex Cavaleiro Espectral', artId: 10194 }
    ],
    901: [{ id: 'bloodmoon', label: 'Ursaluna (Lua Sangrenta)', artId: 10272 }],
    905: [{ id: 'therian', label: 'Enamorus (Forma Therian)', artId: 10249 }],
    964: [{ id: 'hero', label: 'Palafin (Forma Herói)', artId: 10256 }],
    1017: [
      { id: 'wellspring', label: 'Ogerpon (Máscara Nascente)', artId: 10273 },
      { id: 'hearthflame', label: 'Ogerpon (Máscara Fornalha)', artId: 10274 },
      { id: 'cornerstone', label: 'Ogerpon (Máscara Alicerce)', artId: 10275 }
    ]
  };

  function detectCardVariantId(c) {
    if (!c) return null;
    var raw = normTxt((c.name || '') + ' ' + (c.nameEn || ''));
    var d = dexOf(c);

    // Formas regionais (Alola, Galar, Hisui, Paldea)
    if (/\b(alola|alolan)\b/.test(raw)) return 'alola';
    if (/\b(galar|galarian)\b/.test(raw)) return 'galar';
    if (/\b(hisui|hisuian)\b/.test(raw)) return 'hisui';
    if (/\b(paldea|paldean)\b/.test(raw)) {
      if (d === 128) {
        if (/\b(blaze|igneo|fogo)\b/.test(raw)) return 'paldea-blaze';
        if (/\b(aqua|aquatico|agua)\b/.test(raw)) return 'paldea-aqua';
        return 'paldea-combat';
      }
      return 'paldea';
    }

    // Formas específicas por espécie
    if (d === 386) {
      if (/\b(attack|ataque)\b/.test(raw)) return 'attack';
      if (/\b(defense|defesa)\b/.test(raw)) return 'defense';
      if (/\b(speed|velocidade)\b/.test(raw)) return 'speed';
    }
    if (d === 413) {
      if (/\b(sandy|arenoso)\b/.test(raw)) return 'sandy';
      if (/\b(trash|lixo)\b/.test(raw)) return 'trash';
    }
    if (d === 479) {
      if (/\b(heat|calor)\b/.test(raw)) return 'heat';
      if (/\b(wash|lavagem)\b/.test(raw)) return 'wash';
      if (/\b(frost|geada)\b/.test(raw)) return 'frost';
      if (/\b(fan|ventilador)\b/.test(raw)) return 'fan';
      if (/\b(mow|corte)\b/.test(raw)) return 'mow';
    }
    if (d === 483 || d === 484 || d === 487) {
      if (/\b(origin|origem)\b/.test(raw)) return 'origin';
    }
    if (d === 492) {
      if (/\b(sky|ceu)\b/.test(raw)) return 'sky';
    }
    if (d === 550) {
      if (/\b(white|branca)\b/.test(raw)) return 'white-striped';
    }
    if (d === 641 || d === 642 || d === 645 || d === 905) {
      if (/\btherian\b/.test(raw)) return 'therian';
    }
    if (d === 646) {
      if (/\b(white|branco)\b/.test(raw)) return 'white';
      if (/\b(black|preto)\b/.test(raw)) return 'black';
    }
    if (d === 658) {
      if (/\bash\b/.test(raw)) return 'ash';
    }
    if (d === 718) {
      if (/\b10%/.test(raw)) return '10';
      if (/\b(complete|completa)\b/.test(raw)) return 'complete';
    }
    if (d === 720) {
      if (/\b(unbound|libertado)\b/.test(raw)) return 'unbound';
    }
    if (d === 741) {
      if (/\bpom/.test(raw)) return 'pom-pom';
      if (/\bpa'?u\b/.test(raw)) return 'pau';
      if (/\bsensu\b/.test(raw)) return 'sensu';
    }
    if (d === 745) {
      if (/\b(midnight|meia-noite|meia noite)\b/.test(raw)) return 'midnight';
      if (/\b(dusk|crepusculo)\b/.test(raw)) return 'dusk';
    }
    if (d === 746) {
      if (/\b(school|cardume)\b/.test(raw)) return 'school';
    }
    if (d === 800) {
      if (/\bultra\b/.test(raw)) return 'ultra';
      if (/\b(dusk|crepusculo)\b/.test(raw)) return 'dusk';
      if (/\b(dawn|alvorada)\b/.test(raw)) return 'dawn';
    }
    if (d === 849) {
      if (/\b(low key|low-key|grave)\b/.test(raw)) return 'low-key';
    }
    if (d === 892) {
      if (/\b(rapid|fluido)\b/.test(raw)) return 'rapid-strike';
    }
    if (d === 898) {
      if (/\b(ice|glacial)\b/.test(raw)) return 'ice';
      if (/\b(shadow|espectral)\b/.test(raw)) return 'shadow';
    }
    if (d === 901) {
      if (/\b(bloodmoon|lua sangrenta)\b/.test(raw)) return 'bloodmoon';
    }
    if (d === 964) {
      if (/\b(hero|heroi)\b/.test(raw)) return 'hero';
    }
    if (d === 1017) {
      if (/\b(wellspring|nascente)\b/.test(raw)) return 'wellspring';
      if (/\b(hearthflame|fornalha)\b/.test(raw)) return 'hearthflame';
      if (/\b(cornerstone|alicerce)\b/.test(raw)) return 'cornerstone';
    }

    return null;
  }

  function dexSlotId(sp) {
    if (!sp) return '';
    return sp.variant ? (sp.dex + ':' + sp.variant) : String(sp.dex);
  }

  function buildDexEntries(rg, withVariants) {
    if (typeof POKEDEX_NACIONAL === 'undefined') return [];
    var out = [];
    POKEDEX_NACIONAL.forEach(function (sp) {
      if (sp.dex < rg.from || sp.dex > rg.to) return;
      out.push({
        dex: sp.dex,
        name: sp.name,
        slug: sp.slug,
        variant: null,
        artId: sp.dex
      });
      if (withVariants && DEX_EXTRA_FORMS[sp.dex]) {
        DEX_EXTRA_FORMS[sp.dex].forEach(function (vf) {
          out.push({
            dex: sp.dex,
            name: vf.label,
            slug: sp.slug + '-' + vf.id,
            variant: vf.id,
            artId: vf.artId || sp.dex
          });
        });
      }
    });
    return out;
  }

  function rareCls(r) {
    r = r || '';
    if (/Hiper|Hyper|Mega Attack/i.test(r)) return 'rr-hyper';
    if (/Especial|SAR|SIR/i.test(r)) return 'rr-sir';
    if (/Ilustr|\bIR\b/i.test(r)) return 'rr-ir';
    if (/Ultra|\bUR\b/i.test(r)) return 'rr-ur';
    if (/Dupla|Double|\bRR\b/i.test(r)) return 'rr-dr';
    return '';
  }
  function rareLabel(r) {
    r = r || '';
    if (/Hiper|Hyper|Mega Attack/i.test(r)) return r;
    if (/Ilustr.*Esp|Especial|\bSAR\b|\bSIR\b|Special Illustration/i.test(r)) return 'Ilustração Rara Especial';
    if (/Ilustr|Illustration|\bIR\b/i.test(r)) return 'Ilustração Rara';
    if (/Ultra|\bUR\b/i.test(r)) return 'Full Art';
    if (/Dupla|Double|\bRR\b/i.test(r)) return 'Dupla Rara';
    return r;
  }
  function rareRank(r) {
    r = r || '';
    if (/Hiper|Hyper|Attack/i.test(r)) return 9;
    if (/Especial|SAR|SIR/i.test(r)) return 8;
    if (/Ultra|\bUR\b/i.test(r)) return 7;
    if (/Ilustr|\bIR\b/i.test(r)) return 6;
    if (/Dupla|Double|RR/i.test(r)) return 5;
    if (/Holo|Rara/i.test(r)) return 4;
    if (/Incomum/i.test(r)) return 2;
    return 1;
  }

  // ── confirmação de exclusão de fichário ───────────────────
  function openDeleteConfirm(opts) {
    var title = opts.title || 'Excluir fichário';
    var name = opts.name || 'Sem nome';
    var kind = opts.kind || 'Fichário';
    var note = opts.note || 'As suas marcações de cartas na coleção não são apagadas, apenas este fichário.';
    var confirmAct = opts.confirmAct;
    var bidAttr = opts.bid ? ' data-bid="' + esc(opts.bid) + '"' : '';
    var html = '<div class="fn-form">' +
      '<div class="fn-warn"><b>' + esc(kind) + ':</b> ' + esc(name) + '<br><small>' + esc(note) + '</small></div>' +
      '<p class="fn-note">Tem certeza de que deseja excluir este fichário? Essa ação não pode ser desfeita.</p>' +
      '<button type="button" class="fn-btn is-alt" data-act="' + esc(confirmAct) + '"' + bidAttr + '>' + I('trash', 14) + ' Confirmar exclusão</button>' +
      '<button type="button" class="fn-btn" data-close>Cancelar</button>' +
      '</div>';
    openSheet(html, title);
  }

  // ── dados da tela atual ────────────────────────────────────
  var cur = { d: null, cards: [], view: [] };
  var REGION_META = { 1: ['🔴', '#E53935'], 2: ['🟡', '#FDD835'], 3: ['🟢', '#43A047'], 4: ['💎', '#5C6BC0'], 5: ['⚫', '#424242'], 6: ['🌸', '#EC407A'], 7: ['🌺', '#FF7043'], 8: ['⚔️', '#7E57C2'], 9: ['🍇', '#8E24AA'] };
  function isDex(id) { return /^dex:/.test(String(id)); }
  function isRegionalDexBinder(b) { return !!(b && b.filter_config && (b.filter_config.dexFrom != null || b.filter_config.dexTo != null)); }
  function binderCardCount(b) { return (b && Array.isArray(b.card_ids)) ? b.card_ids.length : 0; }
  var demoBinders = null, dexIdx = null, picker = null, dexLimit = 300;
  function normTxt(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function normalizeCardNumToken(raw) {
    var s = normTxt(raw).replace(/^#/, '').trim();
    if (!s) return '';
    // Ex.: "016" -> "16" | "tg01" -> "tg1" | "sv001" -> "sv1"
    return s.replace(/^([a-z]*?)0+(\d+[a-z]*)$/, '$1$2');
  }

  function parseCardNumberQuery(rawQuery) {
    var q = normTxt(rawQuery).trim();
    var targetNum = null;
    var targetTotal = null;

    // Detecta padrões completos ("16/128", "(016 / 128)") e parciais enquanto digita ("44/", "44 /")
    var slashMatch = q.match(/\(?\s*#?([a-z0-9]+)\s*\/\s*([a-z0-9]*)\s*\)?/i);
    if (slashMatch) {
      targetNum = normalizeCardNumToken(slashMatch[1]);
      targetTotal = slashMatch[2] ? normalizeCardNumToken(slashMatch[2]) : null;
      // Remove o trecho numérico da busca textual para sobrar só o nome (ex.: "slowpoke")
      q = (q.slice(0, slashMatch.index) + ' ' + q.slice(slashMatch.index + slashMatch[0].length)).trim();
    }

    var textWords = q
      .replace(/[()/]/g, ' ')
      .split(/\s+/)
      .map(function (w) { return w.replace(/^#/, ''); })
      .filter(Boolean);

    return {
      targetNum: targetNum,
      targetTotal: targetTotal,
      words: textWords
    };
  }

  function setTotalOf(sid) {
    var key = setKey(sid);
    var meta = (typeof SET_META !== 'undefined' && SET_META && SET_META[key]) || {};
    var tot = meta.total || meta.cardCount || meta.baseCount;
    if (tot != null && tot !== '') {
      var cleanTot = String(tot).split('/')[0];
      return normalizeCardNumToken(cleanTot);
    }
    try {
      if (typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP[sid]) {
        var arr = SET_CARDS_MAP[sid]() || [];
        if (arr.length) return normalizeCardNumToken(arr.length);
      }
    } catch (e) { }
    return '';
  }

  function padLigaNum(val, minDigits) {
    var s = String(val == null ? '' : val).replace(/^#/, '').trim();
    if (!s) return '';
    // Se já vier no formato "016/128", apenas envolve com parênteses
    if (s.indexOf('/') >= 0) return s;
    // Se for puramente numérico (ex.: "16" -> "016")
    if (/^\d+$/.test(s)) {
      var targetLen = Math.max(3, minDigits || 3);
      while (s.length < targetLen) s = '0' + s;
      return s;
    }
    return s;
  }

  function cardNumFmt(c, idOpt) {
    if (!c || c.n == null) return '';
    var raw = String(c.n).replace(/^#/, '').trim();
    if (!raw) return '';
    if (raw.indexOf('/') >= 0) return '(' + raw + ')';

    var sid = c._set || c._setId || idOpt || st.set;
    var tot = setTotalOf(sid);
    var totPad = tot ? padLigaNum(tot, 3) : '';
    var numPad = padLigaNum(raw, totPad ? totPad.length : 3);

    return totPad ? '(' + numPad + '/' + totPad + ')' : '(' + numPad + ')';
  }

  function matchCardSearch(parsed, hayText, cardNum, setTotalOpt) {
    var cardNumNorm = normalizeCardNumToken(cardNum);

    if (parsed.targetNum) {
      if (cardNumNorm !== parsed.targetNum) return false;
      // Só valida o denominador quando ele já foi digitado após a barra (ex.: /128)
      if (parsed.targetTotal && setTotalOpt && /^\d+$/.test(parsed.targetTotal) && /^\d+$/.test(setTotalOpt)) {
        if (Number(parsed.targetNum) <= Number(parsed.targetTotal) && Number(setTotalOpt) !== Number(parsed.targetTotal)) {
          if (Number(setTotalOpt) < Number(parsed.targetTotal)) return false;
        }
      }
    }

    if (!parsed.words.length) return true;

    var hay = normTxt(hayText);
    return parsed.words.every(function (w) {
      if (hay.indexOf(w) >= 0) return true;
      var wNum = normalizeCardNumToken(w);
      return !!(wNum && wNum === cardNumNorm);
    });
  }

  function setLabelOf(sid) { var s = SET_CATALOG.filter(function (x) { return x.id === sid; })[0]; return s ? (s.label || sid) : sid; }
  function dexIndex() {
    if (dexIdx) return dexIdx;
    var by = {};
    try {
      Object.keys(SET_CARDS_MAP).forEach(function (sid) {
        var cards = []; try { cards = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
        cards.forEach(function (c) { var d = dexOf(c); if (d == null) return; (by[d] = by[d] || []).push({ set: sid, c: c }); });
      });
    } catch (e) { }
    return (dexIdx = by);
  }
  function dexBinders() {
    if (SHARE) return SHARE.dex ? [SHARE.binder] : [];
    if (DEMO) {
      if (!demoBinders) {
        var by = dexIndex(), refs = [];
        for (var d = 1; d <= 120; d++) { if (d % 3 === 0 || !by[d]) continue; refs.push({ set: by[d][0].set, n: by[d][0].c.n, dex: d }); }
        if (!refs.length) return [];
        demoBinders = [{ id: 'demo', name: '🌐 Pokédex (demonstração)', emoji: '🌐', cover_color: '#118ab2', filter_config: { type: 'masterdex', dexFrom: 1, dexTo: 151 }, card_ids: refs }];
      }
      return demoBinders;
    }
    try {
      var list = (customBinders || []).filter(function (b) { return b && b.filter_config && b.filter_config.type === 'masterdex'; });
      list.sort(function (a, b) {
        var aNat = !isRegionalDexBinder(a), bNat = !isRegionalDexBinder(b);
        if (aNat && bNat) return binderCardCount(b) - binderCardCount(a);
        return 0;
      });
      return list;
    } catch (e) { return []; }
  }
  function dexBinder(id) { return dexBinders().filter(function (b) { return 'dex:' + b.id === String(id); })[0] || null; }
  var DEX_GEN_FALLBACK = [
    { gen: 1, label: 'Geração I (Kanto)', from: 1, to: 151 },
    { gen: 2, label: 'Geração II (Johto)', from: 152, to: 251 },
    { gen: 3, label: 'Geração III (Hoenn)', from: 252, to: 386 },
    { gen: 4, label: 'Geração IV (Sinnoh)', from: 387, to: 493 },
    { gen: 5, label: 'Geração V (Unova)', from: 494, to: 649 },
    { gen: 6, label: 'Geração VI (Kalos)', from: 650, to: 721 },
    { gen: 7, label: 'Geração VII (Alola)', from: 722, to: 809 },
    { gen: 8, label: 'Geração VIII (Galar & Hisui)', from: 810, to: 905 },
    { gen: 9, label: 'Geração IX (Paldea)', from: 906, to: 1025 }
  ];
  function dexGenRanges() {
    return (typeof POKEDEX_GEN_RANGES !== 'undefined' && Array.isArray(POKEDEX_GEN_RANGES) && POKEDEX_GEN_RANGES.length)
      ? POKEDEX_GEN_RANGES
      : DEX_GEN_FALLBACK;
  }
  function dexSections(vis) {
    var ranges = dexGenRanges();
    return ranges.map(function (g) {
      var items = vis.filter(function (x) { return x.sp.dex >= g.from && x.sp.dex <= g.to; });
      var title = 'Geração ' + g.gen + ' · ' + g.label + ' (#' + g.from + '–#' + g.to + ')';
      return { gen: g.gen, title: title, items: items };
    }).filter(function (s) { return s.items.length > 0; });
  }
  function dexRange(b) { var f = b.filter_config || {}; return { from: f.dexFrom || 1, to: f.dexTo || (typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL.length : 1025) }; }

  // Resolve as cartas da Pokédex separando o modo Espécies (standard) e o modo Com Variações (variants)
  function dexResolve(b, modeOpt) {
    var mode = modeOpt || getDexMode('dex:' + b.id);
    var isVar = mode === 'variants';
    var memo = {}, cards = [], bySlot = {}, miss = 0;
    (b.card_ids || []).forEach(function (r) {
      if (!r || !r.set || r.n == null) return;
      var rMode = r.mode || 'standard';
      if (isVar) {
        if (rMode !== 'variants') return;
      } else {
        if (rMode === 'variants') return;
      }
      if (!(r.set in memo)) { try { memo[r.set] = SET_CARDS_MAP[r.set]() || []; } catch (e) { memo[r.set] = []; } }
      var card = memo[r.set].filter(function (x) { return String(x.n) === String(r.n); })[0];
      if (!card) { miss++; return; }
      var vId = isVar ? (r.variant || null) : null;
      var sKey = vId ? (Number(r.dex) + ':' + vId) : String(Number(r.dex));
      var kSuffix = vId ? ('~v:' + vId) : '';
      var c = Object.assign({}, card, {
        _set: r.set,
        _k: r.set + '~' + card.n + kSuffix,
        _dex: Number(r.dex),
        _variant: vId
      });
      cards.push(c);
      bySlot[sKey] = c;
    });
    return { cards: cards, bySlot: bySlot, byDex: bySlot, pending: miss };
  }

  function loadDex() {
    var b = dexBinder(st.set);
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.bySlot = {}; cur.species = [];
    if (!b || typeof POKEDEX_NACIONAL === 'undefined') { cur.d = null; cur.cards = []; return; }
    var isVar = isDexVariants(st.set);
    var r = dexResolve(b, isVar ? 'variants' : 'standard'), rg = dexRange(b);
    cur.cards = r.cards; cur.byDex = r.bySlot; cur.bySlot = r.bySlot; cur.pending = r.pending;
    cur.species = buildDexEntries(rg, isVar);
    cur.d = { label: b.name, cards: r.cards, sections: [], dex: true };
    if (DEMO && !demoSet.size) cur.cards.forEach(function (c) { slotsOf(st.set, c).forEach(function (s) { if (window.__fnSeed() < 0.45) demoSet.add(keyOf(st.set, c, s.ver)); }); });
  }

  function dexOwned(c) {
    if (!c) return false;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var sid = c._set || sidOf(st.set, c);
    var isVar = isDexVariants(st.set);
    return slotsOf('', c).some(function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver, isVar) || has(keyOf(st.set, c, s.ver));
    });
  }

  function dexCalc(b) {
    var isVar = isDexVariants('dex:' + b.id);
    var rg = dexRange(b);
    var entries = buildDexEntries(rg, isVar);
    var totSp = entries.length;
    var r = dexResolve(b, isVar ? 'variants' : 'standard');
    var ownSp = 0, completeSp = 0, filled = 0, gotSlots = 0, totSlots = 0;
    var bid = b.id || 'shared';

    r.cards.forEach(function (c) {
      filled++;
      var sl = slotsOf('', c), any = false, all = sl.length > 0;
      sl.forEach(function (s) {
        totSlots++;
        if (hasDexSlot(bid, c._set, c.n, s.ver, isVar) || has(keyOf('dex:' + bid, c, s.ver))) {
          gotSlots++;
          any = true;
        } else {
          all = false;
        }
      });
      if (any) ownSp++;
      if (all) completeSp++;
    });

    var emptySp = Math.max(0, totSp - filled);
    var effectiveTotSlots = totSlots + emptySp;

    var pct = totSp > 0 ? Math.round((ownSp / totSp) * 100) : 0;
    if (ownSp > 0 && pct === 0) pct = 1;

    return {
      got: ownSp,
      complete: completeSp,
      tot: totSp,
      filled: filled,
      empty: emptySp,
      gotSlots: gotSlots,
      totSlots: effectiveTotSlots,
      pct: pct,
      pending: r.pending,
      isVar: isVar
    };
  }

  function dexProg(b) {
    var dMode = getDexMode('dex:' + b.id);
    var key = 'dex:' + b.id + ':' + dMode;
    if (progCache[key] !== undefined) return progCache[key];
    var c = dexCalc(b);
    var out = {
      got: c.got,
      complete: c.complete,
      tot: c.tot,
      filled: c.filled,
      gotSlots: c.gotSlots,
      totSlots: c.totSlots,
      pct: c.pct,
      isVar: c.isVar
    };
    if (c.pending) return out;
    return (progCache[key] = out);
  }
  function dexArt(d) { return d <= 151 ? 'assets/wild/' + d + '.webp' : 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork/' + d + '.png'; }
  window.__fnArtFb = function (img, d) {
    var s = img.dataset.fb || '0';
    if (s === '0') { img.dataset.fb = '1'; img.src = 'https://raw.githubusercontent.com/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork/' + d + '.png'; }
    else if (s === '1') { img.dataset.fb = '2'; img.src = 'https://raw.githubusercontent.com/PokeAPI/sprites@master/sprites/pokemon/' + d + '.png'; }
    else img.style.display = 'none';
  };
  function artImg(d) { return '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + esc(dexArt(d)) + '"' + (d > 151 ? ' onerror="__fnArtFb(this,' + d + ')"' : '') + '>'; }
  function dexCardCollected(c) {
    if (!c) return false;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var sid = c._set || sidOf(st.set, c);
    var isVar = isDexVariants(st.set);
    var sl = slotsOf('', c);
    if (!sl.length) return false;
    var check = function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver, isVar) || has(keyOf(st.set, c, s.ver));
    };
    return sl.some(check);
  }
  function dexVisible() {
    var parsed = parseCardNumberQuery(st.q), hasQuery = !!(parsed.targetNum || parsed.words.length), out = [];
    cur.species.forEach(function (sp) {
      var sKey = dexSlotId(sp);
      var c = cur.bySlot[sKey], col = dexCardCollected(c);
      if (hasQuery) {
        if (parsed.targetNum && !c) return;
        var hay = sp.name + ' ' + sp.dex + (sp.variant ? ' ' + sp.variant : '') + (c ? ' ' + c.name + ' ' + (c.nameEn || '') + ' ' + c.n + ' ' + c._set + ' ' + setLabelOf(c._set) : '');
        var setTot = c ? setTotalOf(c._set) : '';
        if (!matchCardSearch(parsed, hay, c ? c.n : '', setTot)) return;
      }
      if (st.status === 'miss' && col) return;
      if (st.status === 'have' && !col) return;
      out.push({ sp: sp, c: c });
    });
    return out;
  }
  function dexTile(x) {
    if (x.c) return cardHtml(x.c);
    var sp = x.sp;
    var pickAttrs = 'data-dexpick="' + sp.dex + '"' + (sp.variant ? ' data-dexvar="' + esc(sp.variant) + '"' : '');
    var artNum = sp.artId || sp.dex;
    var badgeLabel = '#' + sp.dex + (sp.variant ? ' · var' : '');
    return '<article class="fn-card is-miss fn-ph" data-dexph="' + esc(dexSlotId(sp)) + '"><button type="button" class="fn-img" ' + pickAttrs + ' aria-label="Escolher a carta de ' + esc(sp.name) + '">' + artImg(artNum) +
      '<span class="fn-dexn">' + esc(badgeLabel) + '</span></button><div class="fn-meta"><span class="fn-name">' + esc(sp.name) + '</span></div>' +
      '<div class="fn-sub"><span>sem carta escolhida</span></div><div class="fn-vers"><button type="button" class="fn-ver" ' + pickAttrs + '>+ Escolher carta</button></div></article>';
  }
  function renderDex() {
    if (!cur.binder) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para ver a sua Pokédex.') + '</div>';
    var vis = dexVisible(); if (!vis.length) return '<div class="fn-empty">Nenhuma espécie com esse filtro.</div>';
    if (st.view === 'binder') return renderBinder(vis);
    if (st.view === 'table') return renderTable(vis);

    if (!isRegionalDexBinder(cur.binder)) {
      var secs = dexSections(vis);
      var isVar = isDexVariants(st.set);
      return secs.map(function (s) {
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[s.title]);
        var got = 0, tot = s.items.length;
        s.items.forEach(function (x) { if (x.c && dexCardCollected(x.c)) got++; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(s.title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<span>' + got + '/' + tot + (isVar ? ' formas' : ' espécies') + '</span>' +
          '<i></i>' +
          '</div>';
        var gridHtml = isCollapsed
          ? ''
          : '<div class="fn-grid">' + s.items.map(dexTile).join('') + '</div>';
        return headHtml + gridHtml;
      }).join('');
    }

    var shown = vis.slice(0, dexLimit);
    return '<div class="fn-grid">' + shown.map(dexTile).join('') + '</div>' +
      (vis.length > shown.length ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="dexmore">Mostrar mais (' + (vis.length - shown.length) + ' ' + (isDexVariants(st.set) ? 'formas' : 'espécies') + ')</button></div>' : '');
  }
  function renderDexHero() {
    var b = cur.binder, t = cur.species.length, own = 0, empty = 0;
    var bid = (b && b.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var isVar = isDexVariants(st.set);

    cur.species.forEach(function (sp) {
      var c = cur.bySlot[dexSlotId(sp)];
      if (!c) { empty++; return; }
      var sl = slotsOf(st.set, c), any = false;
      sl.forEach(function (s) {
        if (hasDexSlot(bid, c._set || sidOf(st.set, c), c.n, s.ver, isVar) || has(keyOf(st.set, c, s.ver))) {
          any = true;
        }
      });
      if (any) own++;
    });

    var chosen = t - empty;
    var pct = t ? Math.round((own / t) * 100) : 0;
    if (own > 0 && pct === 0) pct = 1;

    var done = t > 0 && own >= t;
    var rem = t - own;
    var name = b ? b.name.replace(/^[^\wÀ-ú(]+/, '') : 'Pokédex';
    var unitSing = isVar ? 'forma' : 'espécie';
    var unitPlur = isVar ? 'formas' : 'espécies';

    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top">' +
        '<div>' +
          '<h1>' + esc(name) + '</h1>' +
          '<p class="fn-hero-sub">Pokédex' + (isVar ? ' com variações' : '') + ' · ' + t + ' ' + unitPlur + ' · progresso isolado deste modo</p>' +
        '</div>' +
        '<div class="fn-hero-right">' +
          '<div class="fn-pct">' + pct + '<small>%</small></div>' +
          (!SHARE ? (
            '<div class="fn-seg fn-seg-mini" role="group" aria-label="Modo da Pokédex">' +
              '<button type="button" data-dexmode="standard" class="' + (!isVar ? 'is-on' : '') + '" title="Apenas a espécie base (#1–1025)">Espécies</button>' +
              '<button type="button" data-dexmode="variants" class="' + (isVar ? 'is-on' : '') + '" title="Inclui formas regionais e variações na ordem da Pokédex">Variações</button>' +
            '</div>'
          ) : '') +
        '</div>' +
      '</div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
        (b ? (
          '<span class="is-active-metric"><b>' + own + '</b>/' + t + ' ' + unitPlur + '</span>' +
          '<span>Com carta escolhida <b>' + chosen + '</b></span>' +
          (empty ? '<span>Vagas sem carta <b>' + empty + '</b></span>' : '') +
          (done ? '<span><b style="color:var(--teal)">Pokédex completa</b></span>' : '<span><b>' + rem + '</b> ' + (rem === 1 ? unitSing + ' restante' : unitPlur + ' restantes') + '</span>')
        ) : '<span>' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para carregar a sua Pokédex.') + '</span>') +
        condCountsHtml({ kind: 'dex', id: st.set, bid: bid, species: cur.species, bySlot: cur.bySlot, isVar: isVar }) +
      '</div>' +
      (b && !SHARE ? '<div class="fn-hero-links"><a href="#" data-act="cbedit">' + I('pencil', 14) + ' Editar fichário</a></div>' : '');

    $('#fn-setbtn-emoji').innerHTML = b ? bIco(b, 22, 'masterdex') : MD_ICO('pokedex', { size: 22 });
    $('#fn-setbtn-code').textContent = 'Pokédex';
    $('#fn-setbtn-name').textContent = name;
  }

  function dexTreeHtml() {
    var bs = dexBinders();
    var isOpen = openBlocks().indexOf('__dex') >= 0 || isDex(st.set);
    var isNat = function (b) { return !isRegionalDexBinder(b); };
    var natBinders = bs.filter(isNat);
    var genRanges = typeof POKEDEX_GEN_RANGES !== 'undefined' ? POKEDEX_GEN_RANGES : [];

    var rows = [];

    if (natBinders.length) {
      natBinders.forEach(function (nb, idx) {
        var pNat = dexProg(nb);
        var nmNat = nb.name.replace(/^[^\wÀ-ú(]+/, '') || 'Master Set Nacional (#1–1025)';
        var subNat = 'Nacional · ' + pNat.tot + (pNat.isVar ? ' formas' : ' espécies') + (natBinders.length > 1 ? ' · ' + pNat.filled + ' cartas' : '');
        rows.push('<button type="button" class="fn-set has-custom-color is-manual-color' + ('dex:' + nb.id === st.set ? ' is-cur' : '') + '"' + binderColors(nb) +
          ' data-pick="dex:' + esc(nb.id) + '" data-find="' + esc(normTxt(nmNat + ' nacional 1025 pokedex master set ' + (idx + 1))) + '">' +
          '<span class="em">' + bIco(nb, 18, 'masterdex') + '</span>' +
          '<span class="tx"><b>' + esc(nmNat) + '</b><small>' + esc(subNat) + '</small>' +
          '<div class="mini"><i style="width:' + pNat.pct + '%"></i></div></span>' +
          '<span class="pc' + (pNat.pct ? '' : ' z') + '">' + pNat.pct + '%</span></button>');
      });
    } else {
      rows.push('<button type="button" class="fn-set" data-act="dexcreate" data-kind="nat" data-find="master set nacional 1025 pokedex">' +
        '<span class="em">' + MD_ICO('pokedex', { size: 18 }) + '</span><span class="tx"><b>Master Set Nacional (#1–1025)</b><small>Nacional · 1025 espécies</small></span><span class="pc z">0%</span></button>');
    }

    bs.filter(function (b) { return !isNat(b); }).forEach(function (b) {
      var rg = dexRange(b);
      var g = genRanges.filter(function (x) { return x.from === rg.from && x.to === rg.to; })[0];
      var p = dexProg(b);
      var nm = b.name.replace(/^[^\wÀ-ú(]+/, '') || (g ? 'Master Set ' + g.label : 'Pokédex regional');
      var sub = g ? (g.label + ' · ' + p.tot + (p.isVar ? ' formas' : ' espécies')) : ('#' + rg.from + '–#' + rg.to);
      rows.push('<button type="button" class="fn-set has-custom-color is-manual-color' + ('dex:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) +
        ' data-pick="dex:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' ' + sub + ' pokedex master set')) + '">' +
        '<span class="em">' + bIco(b, 18, 'masterdex') + '</span>' +
        '<span class="tx"><b>' + esc(nm) + '</b><small>' + esc(sub) + '</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span>' +
        '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>');
    });

    rows.push('<button type="button" class="fn-set" data-act="dexnew" data-find="nova pokedex regiao criar kanto johto hoenn sinnoh unova kalos alola galar paldea">' +
      '<span class="em">' + MD_ICO('plus', { size: 18 }) + '</span><span class="tx"><b>Nova Pokédex regional</b><small>Criar por região</small></span></button>');

    var countShown = natBinders.length + bs.filter(function (b) { return !isNat(b); }).length;

    return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="__dex">' +
      '<button type="button" class="fn-blk-h" data-blk="__dex" aria-expanded="' + isOpen + '">' +
      '<span class="ch">▸</span><span class="t">Pokédex</span>' +
      '<span class="n">' + countShown + '</span>' +
      '</button><div class="fn-blk-b">' + rows.join('') + '</div></section>';
  }

  function openDexNew() {
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para criar a sua Pokédex.'); return; }
    var have = dexBinders(), isNat = function (b) { return !isRegionalDexBinder(b); };
    var natList = have.filter(isNat);
    var opts = [{ k: 'nat', t: 'Master Set Nacional', s: '1025 vagas (#1–#1025)', done: natList.length > 0, existing: natList[0] || null }];
    (typeof POKEDEX_GEN_RANGES !== 'undefined' ? POKEDEX_GEN_RANGES : []).forEach(function (g) {
      var ex = have.filter(function (b) { return b.filter_config.dexFrom === g.from && b.filter_config.dexTo === g.to; })[0] || null;
      opts.push({ k: String(g.gen), t: g.label, s: (g.to - g.from + 1) + ' vagas (#' + g.from + '–#' + g.to + ')', done: !!ex, existing: ex });
    });
    openSheet('<p class="fn-note">Cada vaga começa com a arte do Pokémon. Você escolhe a carta que quer em cada uma.</p><div class="fn-acts">' + opts.map(function (o) {
      var delBtn = o.existing
        ? '<button type="button" class="fn-ver" data-act="dexaskdelete" data-bid="' + esc(o.existing.id) + '" title="Excluir esta Pokédex">' + I('trash', 14) + ' Excluir</button>'
        : '';
      return '<div class="fn-dp-item' + (o.done ? ' is-on' : '') + '">' +
        '<button type="button" style="all:unset;cursor:pointer;display:flex;align-items:center;gap:10px;flex:1" data-act="dexcreate" data-kind="' + o.k + '"' + (o.done ? ' disabled' : '') + '>' +
        '<span class="em" style="width:30px;text-align:center">' + MD_ICO('pokedex', { size: 20 }) + '</span>' +
        '<span class="tx"><b>' + esc(o.t) + '</b><small>' + (o.done ? 'Você já tem esta Pokédex' : esc(o.s)) + '</small></span>' +
        '</button>' + delBtn + '</div>';
    }).join('') + '</div>', 'Criar Pokédex');
  }
  async function dexCreate(kind) {
    var payload;
    if (kind === 'nat') payload = { name: '🌐 Master Set Nacional (1025)', emoji: '🌐', layout: 3, filter_config: { type: 'masterdex' }, card_ids: [], cover_color: '#118ab2' };
    else {
      var g = (typeof POKEDEX_GEN_RANGES !== 'undefined' ? POKEDEX_GEN_RANGES : []).filter(function (x) { return String(x.gen) === String(kind); })[0]; if (!g) return;
      var m = REGION_META[g.gen] || ['🗺️', '#118ab2'];
      payload = { name: m[0] + ' Master Set ' + g.label + ' (#' + g.from + '-' + g.to + ')', emoji: m[0], layout: 3, filter_config: { type: 'masterdex', dexFrom: g.from, dexTo: g.to }, card_ids: [], cover_color: m[1] };
    }
    if (DEMO) { toast('Criar não funciona no modo demonstração.'); return; }
    if (typeof saveCustomBinder !== 'function') { toast('Não foi possível criar agora. Recarregue a página.'); return; }
    var saved = await saveCustomBinder(payload);
    if (!saved) { toast('Não foi possível criar. Confira a conexão e tente de novo.'); return; }
    closeSheet(); progCache = {}; pickSet('dex:' + saved.id);
  }
  async function dexRemoveRecord(b) {
    if (DEMO) {
      demoBinders = (demoBinders || []).filter(function (x) { return String(x.id) !== String(b.id); });
      return true;
    }
    if (typeof sbClient !== 'undefined' && sbClient && loggedIn()) {
      var r = await sbClient.from('custom_binders').delete().eq('id', b.id).eq('user_id', uid());
      if (r.error) return false;
    }
    if (typeof customBinders !== 'undefined' && Array.isArray(customBinders)) {
      var i = customBinders.findIndex(function (x) { return String(x.id) === String(b.id); });
      if (i >= 0) customBinders.splice(i, 1);
    }
    try {
      if (typeof pinnedBinders !== 'undefined' && Array.isArray(pinnedBinders)) {
        var pi = pinnedBinders.indexOf(String(b.id));
        if (pi >= 0) { pinnedBinders.splice(pi, 1); if (typeof savePinnedBinders === 'function') savePinnedBinders(); }
      }
    } catch (e) { }
    return true;
  }
  function askDexDelete(bid) {
    var b = dexBinders().filter(function (x) { return String(x.id) === String(bid); })[0];
    if (!b || dexBusy) return;
    var isReg = isRegionalDexBinder(b);
    var nm = b.name.replace(/^[^\wÀ-ú(]+/, '') || (isReg ? 'Pokédex regional' : 'Master Set Nacional');
    openDeleteConfirm({
      title: isReg ? 'Excluir Pokédex regional' : 'Excluir Master Set Nacional',
      name: nm,
      kind: isReg ? 'Pokédex regional' : 'Pokédex nacional',
      note: 'As suas coleções normais e as cartas escolhidas nas vagas não serão apagadas.',
      confirmAct: 'dexdelete',
      bid: b.id
    });
  }
  async function dexDelete(bid) {
    var b = dexBinders().filter(function (x) { return String(x.id) === String(bid); })[0];
    if (!b || dexBusy) return;
    var isReg = isRegionalDexBinder(b);
    var nm = b.name.replace(/^[^\wÀ-ú(]+/, '') || (isReg ? 'Pokédex regional' : 'Master Set Nacional');
    dexBusy = true;
    try {
      var ok = await dexRemoveRecord(b);
      if (!ok) { toast('Não foi possível excluir. Tente de novo.'); return; }
      closeSheet();
      dropMultiProg();
      toast('“' + nm + '” excluída.');
      if (String(st.set) === 'dex:' + String(b.id)) {
        pickSet('home');
      } else {
        loadCur(); renderHero(); renderBody(); renderSide();
      }
    } finally { dexBusy = false; }
  }
  var natCleanBusy = false;
  async function cleanupAndEnsureNatDex() {
    if (DEMO || SHARE || !loggedIn() || natCleanBusy) return;
    if (typeof customBinders === 'undefined' || !Array.isArray(customBinders)) return;
    natCleanBusy = true;
    try {
      var nats = customBinders.filter(function (b) { return b && b.filter_config && b.filter_config.type === 'masterdex' && !isRegionalDexBinder(b); });
      var withCards = nats.filter(function (b) { return binderCardCount(b) > 0; });
      if (withCards.length > 0 && nats.length > withCards.length) {
        var extras = nats.filter(function (b) { return binderCardCount(b) === 0; });
        var removedAny = false;
        for (var i = 0; i < extras.length; i++) {
          var ok = await dexRemoveRecord(extras[i]);
          if (ok) removedAny = true;
        }
        if (removedAny) {
          dropMultiProg();
          if (String(st.set) === 'dex:' + String(extras[0].id)) st.set = 'dex:' + String(withCards[0].id);
          loadCur(); renderHero(); renderBody(); renderSide();
        }
      }
    } finally { natCleanBusy = false; }
  }

  function dexCands(d, variantId) {
    var allList = (dexIndex()[d] || []).slice();
    var isVar = isDexVariants(st.set);
    // No modo Variações, filtra as cartas correspondentes à forma (base vs forma regional/alternativa)
    var list = isVar
      ? allList.filter(function (x) {
          var cardVar = detectCardVariantId(x.c);
          return variantId ? (cardVar === variantId) : (cardVar == null);
        })
      : allList;
    // Se ainda não houver cartas específicas cadastradas para aquela variação, exibe todas da espécie como fallback
    if (!list.length) list = allList;

    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var rank = function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      var own = slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, isVar); });
      return own ? 0 : 1;
    };
    list.sort(function (a, b) {
      var ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      var pa = a.c.price || 1e9, pb = b.c.price || 1e9;
      return ra === 0 ? (b.c.price || 0) - (a.c.price || 0) : pa - pb;
    });
    return list;
  }
  function openDexPicker(d, variantId) {
    if (!cur.binder) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para escolher cartas.'); return; }
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var vId = variantId || null;
    var sp = cur.species.filter(function (x) { return x.dex === d && (x.variant || null) === vId; })[0] || { dex: d, name: '#' + d, variant: vId };
    picker = { dex: d, variant: vId, list: dexCands(d, vId), name: sp.name, sort: 'price-asc', own: false };
    openSheet('<p class="fn-dp-sub" id="fn-dp-count"></p>' +
      '<div class="fn-dp-bar"><input id="fn-dp-q" type="search" placeholder="Buscar: sv3 125, obf 125, ex…" autocomplete="off" enterkeyhint="search" aria-label="Buscar nesta espécie">' +
      '<select id="fn-dp-sort" aria-label="Ordenar"><option value="price-asc">Menor preço</option><option value="price-desc">Maior preço</option><option value="set">Coleção</option><option value="num">Número</option></select>' +
      '<label class="fn-dp-own"><input type="checkbox" id="fn-dp-own">Só as que tenho</label></div>' +
      '<div class="fn-dp" id="fn-dp"></div><div class="fn-dp-foot" id="fn-dp-foot"></div>', '#' + d + ' ' + sp.name, function (ov) { var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.add('fn-sheet-wide'); });
    renderDexPicker('');
  }
  function renderDexPicker(q) {
    var box = $('#fn-dp'); if (!box || !picker) return;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var isVar = isDexVariants(st.set);
    var parsed = parseCardNumberQuery(q);
    var sKey = picker.variant ? (picker.dex + ':' + picker.variant) : String(picker.dex);
    var cur0 = cur.bySlot[sKey];
    var order = {}; SET_CATALOG.forEach(function (x, i) { order[x.id] = i; });
    var rows = picker.list.map(function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      return {
        x: x,
        c: c,
        own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, isVar); }),
        hay: normTxt(x.c.name + ' ' + (x.c.nameEn || '') + ' ' + x.c.n + ' ' + x.set + ' ' + setLabelOf(x.set) + ' ' + (x.c.rare || '')),
        setTot: setTotalOf(x.set)
      };
    });
    var items = rows.filter(function (r) {
      return (!picker.own || r.own) && matchCardSearch(parsed, r.hay, r.x.c.n, r.setTot);
    });
    var pr = function (r) { var v = Number(r.x.c.price); return isFinite(v) && v > 0 ? v : null; };
    var num = function (r) { var v = parseInt(r.x.c.n, 10); return isFinite(v) ? v : 1e9; };
    var ord = function (r) { return order[r.x.set] == null ? 9999 : order[r.x.set]; };
    items.sort(function (a, b) {
      if (picker.sort === 'price-desc') return (pr(b) == null ? -1 : pr(b)) - (pr(a) == null ? -1 : pr(a));
      if (picker.sort === 'set') return ord(a) - ord(b) || num(a) - num(b);
      if (picker.sort === 'num') return num(a) - num(b) || ord(a) - ord(b);
      return (pr(a) == null ? 1e12 : pr(a)) - (pr(b) == null ? 1e12 : pr(b)) || ord(a) - ord(b);
    });
    var cnt = $('#fn-dp-count');
    if (cnt) cnt.textContent = (items.length === picker.list.length ? picker.list.length + ' carta(s) encontrada(s) em todas as coleções do site.' : items.length + ' de ' + picker.list.length + ' carta(s) com esse filtro.') + ' Toque na carta para escolher qual ocupa a vaga.';
    var html = '';
    if (!items.length) html += '<div class="fn-empty">' + (picker.list.length ? 'Nenhuma carta com essa busca. Tente só o código da coleção (ex: <b>sv3</b>) ou só o número.' : 'Ainda não há carta cadastrada dessa espécie.') + '</div>';
    var varAttr = picker.variant ? ' data-dexvar="' + esc(picker.variant) + '"' : '';
    html += items.slice(0, 120).map(function (r) {
      var x = r.x, c = r.c, on = cur0 && cur0._set === x.set && String(cur0.n) === String(x.c.n);
      var im = ''; try { var raw = imgRaw(null, '', c); im = typeof imgMedium === 'function' ? imgMedium(raw) : raw; } catch (e) { im = imgSrc(null, '', c); }
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="dexchoose" data-dex="' + picker.dex + '"' + varAttr + ' data-dset="' + esc(x.set) + '" data-dn="' + esc(x.c.n) + '" title="' + esc(i18n(c, '').name) + ' — ' + esc(x.set.toUpperCase()) + ' ' + esc(cardNumFmt(c)) + '">' +
        '<span class="im"><img loading="lazy" decoding="async" alt="' + esc(i18n(c, '').name) + '" src="' + esc(im) + '">' + (on || r.own ? '<span class="bdg">' + (on ? '<em class="cur">atual</em>' : '') + (r.own ? '<em class="own">tenho</em>' : '') + '</span>' : '') + '</span>' +
        '<span class="tx"><b>' + esc(i18n(c, '').name) + '</b><small>' + esc(setLabelOf(x.set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(c)) + '</small><small>' + esc(rareLabel(x.c.rare)) + '</small></span><span class="pr">' + esc(priceFmt(c, '')) + '</span></button>';
    }).join('');
    if (items.length > 120) html += '<div class="fn-empty">Mostrando 120 de ' + items.length + '. Refine a busca.</div>';
    box.innerHTML = html;
    var foot = $('#fn-dp-foot');
    if (foot) foot.innerHTML = cur0 ? '<button type="button" class="fn-dp-clear" data-act="dexclear" data-dex="' + picker.dex + '"' + varAttr + '>' + I('trash', 14) + ' deixar esta vaga vazia (volta para a imagem padrão)</button>' : '';
  }
  var dexBusy = false;
  async function dexAssign(d, set, n, variantId) {
    var b = cur.binder; if (!b || dexBusy) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var isVar = isDexVariants(st.set);
    var vId = isVar ? (variantId || null) : null;
    dexBusy = true;
    try {
      var ids = (b.card_ids || []).filter(function (r) {
        var rMode = r.mode || 'standard';
        if (isVar) {
          if (rMode !== 'variants') return true;
          return !(Number(r.dex) === Number(d) && (r.variant || null) === vId);
        } else {
          if (rMode === 'variants') return true;
          return Number(r.dex) !== Number(d);
        }
      });
      if (set) {
        var ref = { set: set, n: n, dex: d };
        if (isVar) {
          ref.mode = 'variants';
          if (vId) ref.variant = vId;
        }
        ids.push(ref);
      }
      var nb = Object.assign({}, b, { card_ids: ids });
      if (!DEMO) {
        var saved = await saveCustomBinder(nb);
        if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return; }
        var i = (customBinders || []).findIndex(function (x) { return x.id === b.id; }); if (i >= 0) customBinders[i] = nb;
      } else demoBinders[0] = nb;
      closeSheet(); picker = null; dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide();
      toast(set ? 'Carta da vaga atualizada.' : 'Vaga sem carta.');
    } finally { dexBusy = false; }
  }
  function dexListText() {
    var b = cur.binder, vis = dexVisible(), got = 0, isVar = isDexVariants(st.set);
    var rows = vis.map(function (x) {
      var own = dexOwned(x.c); if (own) got++;
      return (own ? '✅' : '❌') + ' *' + x.sp.dex + '* ' + x.sp.name + (x.c ? ' — ' + i18n(x.c, st.set).name + ' _(' + setLabelOf(x.c._set).split('—')[0].trim() + ' ' + cardNumFmt(x.c) + ')_' : '');
    });
    var unit = isVar ? 'Formas' : 'Espécies';
    return '🎩✨ *' + (b ? b.name : 'Pokédex') + (isVar ? ' (Com Variações)' : '') + '* ✨🎩\n' + filterLabel() + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 ' + unit + ': *' + got + '/' + vis.length + '*';
  }
  function dexShareRefs() {
    var isVar = isDexVariants(st.set);
    var bySlot = {};
    (cur.binder.card_ids || []).forEach(function (r) {
      var rMode = r.mode || 'standard';
      if (isVar && rMode !== 'variants') return;
      if (!isVar && rMode === 'variants') return;
      var sKey = (isVar && r.variant) ? (Number(r.dex) + ':' + r.variant) : String(Number(r.dex));
      bySlot[sKey] = r;
    });
    var rg = dexRange(cur.binder);
    var list = cur.species.map(function (sp) {
      var r = bySlot[dexSlotId(sp)];
      if (r) {
        var obj = { set: r.set, n: r.n, dex: sp.dex };
        if (isVar) {
          obj.mode = 'variants';
          if (sp.variant) obj.variant = sp.variant;
        }
        return obj;
      }
      var emptyObj = { dex: sp.dex, name: sp.name, empty: true };
      if (isVar && sp.variant) emptyObj.variant = sp.variant;
      return emptyObj;
    });
    list.push({ _dex_meta: true, dexFrom: rg.from, dexTo: rg.to, dexMode: isVar ? 'variants' : 'standard' });
    return list;
  }

  // ── Personalizados e Favoritos ──────────────────────────
  var demoCb = null, demoSeq = 0, cbBusy = false, cbAllIdx = null;
  function isCb(id) { return /^cb:/.test(String(id)); }
  function cbType(b) { return (b && b.filter_config && b.filter_config.type) || ''; }
  function cbIsFav(b) { return !!(b && b.filter_config && b.filter_config.favorites === true); }
  function plainName(s) { return String(s || '').replace(/^[^\wÀ-ú(]+/, '').trim(); }
  function binderColors(b) {
    if (!b) return '';
    var c1 = /^#[0-9a-f]{6}$/i.test(b.cover_color || '') ? b.cover_color : '';
    var rawC2 = (b.filter_config && b.filter_config.cover_color_2) || '';
    var c2 = /^#[0-9a-f]{6}$/i.test(rawC2) ? rawC2 : c1;
    var styles = [];
    if (c1) styles.push('--fn-c1:' + c1);
    if (c2) styles.push('--fn-c2:' + c2);
    return styles.length ? ' style="' + styles.join(';') + '"' : '';
  }
  function demoCbInit() {
    var refs = [];
    try {
      Object.keys(SET_CARDS_MAP).slice(0, 12).forEach(function (s) {
        if (refs.length > 14) return; var cs = []; try { cs = SET_CARDS_MAP[s]() || []; } catch (e) { }
        if (cs.length < 12) return; for (var k = 0; k < 4; k++) if (cs[k * 3 + 1]) refs.push({ set: s, n: String(cs[k * 3 + 1].n) });
      });
    } catch (e) { }
    demoCb = [{ id: 'demofav', name: 'Favoritos', emoji: '⭐', cover_color: '#f5b301', filter_config: { type: 'manual', favorites: true }, card_ids: refs },
      { id: 'demotroca', name: 'Para trocar', emoji: '🔁', cover_color: '#118ab2', filter_config: { type: 'manual' }, card_ids: refs.slice(0, 4) },
      { id: 'demopreset', name: '👑 Coroa Dourada', emoji: '👑', cover_color: '#ffd166', filter_config: { type: 'preset', key: 'mega_attack' }, card_ids: [] }];
  }
  function cbBinders() {
    if (SHARE) return SHARE.dex ? [] : (SHARE.binder ? [SHARE.binder] : []);
    if (DEMO) { if (!demoCb) demoCbInit(); return demoCb; }
    try { return (customBinders || []).filter(function (b) { var t = cbType(b); return b && (t === 'manual' || t === 'preset' || t === 'artist'); }); } catch (e) { return []; }
  }
  function cbOnlyBinders() { return cbBinders().filter(function (b) { return cbType(b) !== 'artist'; }); }
  function artBinders() { return cbBinders().filter(function (b) { return cbType(b) === 'artist'; }); }
  function cbSorted() { return cbOnlyBinders().slice().sort(function (a, b) { return (cbIsFav(b) ? 1 : 0) - (cbIsFav(a) ? 1 : 0); }); }
  function cbById(id) { return cbBinders().filter(function (b) { return String(b.id) === String(id); })[0] || null; }
  function cbBinder(setId) { return cbById(String(setId).replace(/^cb:/, '')); }
  function favBinder() { return cbOnlyBinders().filter(cbIsFav)[0] || null; }
  function hasRef(b, sid, n, lang) {
    var targetLang = normCardLang(sid, lang);
    return (b.card_ids || []).some(function (r) {
      return r.set === sid && String(r.n) === String(n) && normCardLang(sid, r.lang) === targetLang;
    });
  }
  async function cbSave(p) {
    if (DEMO) {
      var isP = p.filter_config && p.filter_config.type === 'pokemon', arr = isP ? (pkBinders(), demoPk) : demoCb;
      if (!p.id) { p = Object.assign({}, p, { id: 'demo' + (++demoSeq), created_at: new Date().toISOString() }); arr.unshift(p); }
      else { var i = arr.findIndex(function (x) { return x.id === p.id; }); if (i >= 0) arr[i] = p; }
      return p;
    }
    if (typeof saveCustomBinder !== 'function') return null;
    var res = await saveCustomBinder(p);
    if (res && !res.created_at) res.created_at = p.created_at || new Date().toISOString();
    return res;
  }
  function cbResolve(b) {
    var rawCards = [], miss = 0, cfg = b.filter_config || {};
    if (cfg.type === 'preset') {
      try { getBinderCards(b).forEach(function (c) { rawCards.push(Object.assign({}, c, { _set: c._setId, _k: c._setId + '~' + c.n })); }); } catch (e) { }
      return { cards: tagDuplicateCards(rawCards, ''), pending: 0 };
    }
    if (cfg.type === 'artist') {
      try { Object.keys(SET_CARDS_MAP).forEach(function (sid) { if (isLangCopy(sid)) return; var cs = []; try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return; } cs.forEach(function (c) { if (c.artist === cfg.artist) rawCards.push(Object.assign({}, c, { _set: sid, _setId: sid, _k: sid + '~' + c.n })); }); }); } catch (e) { }
      return { cards: tagDuplicateCards(rawCards, ''), pending: 0 };
    }
    var memo = {};
    (b.card_ids || []).forEach(function (r) {
      if (!(r.set in memo)) { var m = {}; try { (SET_CARDS_MAP[r.set]() || []).forEach(function (x) { m[String(x.n)] = x; }); } catch (e) { m = null; } memo[r.set] = m; }
      var card = memo[r.set] && memo[r.set][String(r.n)];
      if (!card) { miss++; return; }
      var cLang = normCardLang(r.set, r.lang);
      var kBase = r.set + (cLang !== 'pt' ? ':' + cLang : '') + '~' + card.n;
      rawCards.push(Object.assign({}, card, { _set: r.set, _setId: r.set, _lang: cLang, _k: kBase }));
    });
    return { cards: tagDuplicateCards(rawCards, ''), pending: miss };
  }
  function cbSections(cards) {
    var order = SET_CATALOG.map(function (s) { return s.id; }), seen = {};
    cards.forEach(function (c) { seen[c._set] = 1; });

    var sids = Object.keys(seen).sort(function (a, b) {
      var x = order.indexOf(a), y = order.indexOf(b);
      return (x < 0 ? 999 : x) - (y < 0 ? 999 : y);
    });

    var multiSet = sids.length > 1;
    var out = [];

    sids.forEach(function (sid) {
      var setLabel = setLabelOf(sid);
      var setCode = setLabel.split('—')[0].trim();
      var sd = setData(sid);
      var nativeSecs = (sd && Array.isArray(sd.sections)) ? sd.sections : [];

      if (nativeSecs.length > 0) {
        var matchedMap = new Set();

        nativeSecs.forEach(function (sec) {
          var subTitle = secKey(sec.lbl);
          var lbl = multiSet
            ? (setCode + ' · ' + (subTitle || setLabel))
            : (subTitle || setLabel);

          out.push({
            lbl: lbl,
            filter: function (c) {
              if (c._set !== sid) return false;
              try {
                var ok = !!sec.filter(c);
                if (ok) matchedMap.add(c);
                return ok;
              } catch (e) {
                return false;
              }
            }
          });
        });

        // Garante que nenhuma carta da coleção fique de fora caso não caia em nenhuma seção nativa
        out.push({
          lbl: multiSet ? (setCode + ' · Outras') : 'Outras',
          filter: function (c) {
            return c._set === sid && !matchedMap.has(c);
          }
        });
      } else {
        out.push({
          lbl: setLabel,
          filter: function (c) {
            return c._set === sid;
          }
        });
      }
    });

    return out;
  }
  function loadCb() {
    var b = cbBinder(st.set); CUR = 'R$';
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.bySlot = {}; cur.species = [];
    if (!b) { cur.d = null; cur.cards = []; return; }
    var r = cbResolve(b); cur.cards = r.cards; cur.pending = r.pending;
    cur.d = { label: b.name, cards: r.cards, sections: cbSections(r.cards), cb: true };
    if (DEMO && cur.cards.length) {
      if (isManualStandaloneBinder(b)) {
        var cfg = b.filter_config || {};
        if (!cfg.manual_owned) {
          var map = {};
          cur.cards.forEach(function (c) {
            slotsOf(st.set, c).forEach(function (s) {
              if (window.__fnSeed() < 0.4) {
                map[keyOf(st.set, c, s.ver)] = { qty: 1, origins: [] };
              }
            });
          });
          b.filter_config = Object.assign({}, cfg, { manual_owned: map });
        }
      } else if (!demoSet.size) {
        cur.cards.forEach(function (c) {
          slotsOf(st.set, c).forEach(function (s) {
            if (window.__fnSeed() < 0.4) demoSet.add(keyOf(st.set, c, s.ver));
          });
        });
      }
    }
  }
  function cbProg(b) {
    var mode = getProgMode('cb:' + b.id);
    var key = 'cb:' + b.id + ':' + mode; if (progCache[key] !== undefined) return progCache[key];
    var r = cbResolve(b), tot = 0, got = 0, cardsAny = 0;
    var scopeId = isManualStandaloneBinder(b) ? ('cb:' + b.id) : '';
    r.cards.forEach(function (c) {
      var any = false;
      slotsOf('', c).forEach(function (s) {
        tot++;
        if (has(keyOf(scopeId, c, s.ver))) { got++; any = true; }
      });
      if (any) cardsAny++;
    });
    var num = mode === 'cards' ? cardsAny : got;
    var den = mode === 'cards' ? r.cards.length : tot;
    var out = { got: got, tot: tot, cards: r.cards.length, cardsAny: cardsAny, pct: den ? Math.round(num / den * 100) : 0 };
    if (r.pending) return out;
    return (progCache[key] = out);
  }
  function dropMultiProg() {
    resetDexIconCache();
    Object.keys(progCache).forEach(function (k) { if (/^(dex|cb|pk):/.test(k)) delete progCache[k]; });
  }
  function cbKind(b) { return cbIsFav(b) ? 'Favoritas de todas as coleções' : cbType(b) === 'preset' ? 'Sugestão temática' : cbType(b) === 'artist' ? 'Fichário por artista' : 'Fichário personalizado'; }

  function cbTreeHtml() {
    var bs = cbSorted();
    var pks = pkBinders();
    var isOpen = openBlocks().indexOf('__cb') >= 0 || (isCb(st.set) && (!cur.binder || cbType(cur.binder) !== 'artist')) || isPk(st.set);
    var rows = bs.map(function (b) {
      var p = cbProg(b), nm = plainName(b.name) || 'Sem nome';
      var isManual = cbType(b) === 'manual';
      return '<button type="button" class="fn-set has-custom-color' + (isManual ? ' is-manual-color' : '') + ('cb:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) + ' data-pick="cb:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' ' + cbKind(b))) + '">' +
        '<span class="em">' + bIco(b, 18) + '</span>' +
        '<span class="tx"><b>' + esc(nm) + '</b><small>' + p.cards + ' carta' + (p.cards === 1 ? '' : 's') + (cbIsFav(b) ? ' · favoritas' : '') + '</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span>' +
        '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>';
    }).join('');
    rows += pks.map(function (b) {
      var p = pkProg(b), nm = plainName(b.name) || 'Sem nome';
      return '<button type="button" class="fn-set has-custom-color is-manual-color' + ('pk:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) + ' data-pick="pk:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' pokemon fichario')) + '">' +
        '<span class="em">' + pkIco(b, 18) + '</span>' +
        '<span class="tx"><b>' + esc(nm) + '</b><small>' + p.filled + ' carta' + (p.filled === 1 ? '' : 's') + ' · Pokémon</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span>' +
        '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>';
    }).join('');
    rows += '<button type="button" class="fn-set" data-act="cbnew" data-find="novo fichario personalizado criar"><span class="em">' + MD_ICO('plus', { size: 18 }) + '</span><span class="tx"><b>Novo fichário</b><small>Escolher cartas</small></span></button>';
    var totCount = bs.length + pks.length;
    return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="__cb">' +
      '<button type="button" class="fn-blk-h" data-blk="__cb" aria-expanded="' + isOpen + '">' +
      '<span class="ch">▸</span><span class="t">Personalizados</span>' +
      '<span class="n">' + totCount + '</span>' +
      '</button><div class="fn-blk-b">' + rows + '</div></section>';
  }

  function artTreeHtml() {
    var bs = artBinders();
    var isCurArt = isCb(st.set) && cur.binder && cbType(cur.binder) === 'artist';
    var isOpen = openBlocks().indexOf('__art') >= 0 || isCurArt;
    var rows = bs.map(function (b) {
      var p = cbProg(b), nm = plainName(b.name) || (b.filter_config && b.filter_config.artist) || 'Artista';
      return '<button type="button" class="fn-set has-custom-color is-manual-color' + ('cb:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) + ' data-pick="cb:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' artista ilustrador')) + '"><span class="em">' + bIco(b, 18, 'artist') + '</span><span class="tx"><b>' + esc(nm) + '</b><small>' + p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · ilustrador</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span><span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>';
    }).join('');
    rows += '<button type="button" class="fn-set" data-act="artists" data-find="adicionar artista ilustrador meus artistas"><span class="em">' + MD_ICO('plus', { size: 18 }) + '</span><span class="tx"><b>Adicionar artista</b><small>Escolher ilustrador</small></span></button>';
    return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="__art">' +
      '<button type="button" class="fn-blk-h" data-blk="__art" aria-expanded="' + isOpen + '">' +
      '<span class="ch">▸</span><span class="t">Artistas</span>' +
      '<span class="n">' + bs.length + '</span>' +
      '</button><div class="fn-blk-b">' + rows + '</div></section>';
  }

  function renderCbHero() {
    var b = cur.binder;
    if (!b) {
      $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1>Personalizados</h1><p class="fn-hero-sub">' + (loggedIn() || DEMO ? 'Carregando os seus fichários…' : 'Entre no MyDeck para ver os seus fichários.') + '</p></div></div>';
      $('#fn-setbtn-emoji').innerHTML = MD_ICO('book', { size: 22 }); $('#fn-setbtn-code').textContent = 'Fichário'; $('#fn-setbtn-name').textContent = 'Personalizados'; return;
    }
    var t = totals(), isCardMode = getProgMode(st.set) === 'cards';
    var pct = isCardMode ? (t.cards ? Math.round(t.cardsAny / t.cards * 100) : 0) : (t.slots ? Math.round(t.got / t.slots * 100) : 0);
    var nm = plainName(b.name) || 'Sem nome', nsets = (cur.d.sections || []).length, manual = cbType(b) === 'manual', isArtistBinder = cbType(b) === 'artist';
    $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1><span class="h-ico">' + bIco(b, 26) + '</span>' + esc(nm) + '</h1><p class="fn-hero-sub">' + esc(cbKind(b)) + ' · ' + t.cards + ' carta' + (t.cards === 1 ? '' : 's') + (nsets > 1 ? ' de ' + nsets + ' coleções' : '') + '</p></div>' +
      '<div class="fn-hero-right"><div class="fn-pct">' + pct + '<small>%</small></div>' +
      '<div class="fn-seg fn-seg-mini" role="group" aria-label="Base do progresso">' +
      '<button type="button" data-progmode="slots" class="' + (!isCardMode ? 'is-on' : '') + '">Slots</button>' +
      '<button type="button" data-progmode="cards" class="' + (isCardMode ? 'is-on' : '') + '">Cartas</button>' +
      '</div></div></div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' + (t.slots ? '<span' + (!isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.got + '</b>/' + t.slots + ' slots</span><span' + (isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.cardsAny + '</b>/' + t.cards + ' cartas</span>' + ((isCardMode ? t.cardsAny >= t.cards : t.got >= t.slots) ? '<span><b style="color:var(--teal)">Fichário completo</b></span>' : '<span><b>' + (isCardMode ? (t.cards - t.cardsAny) + '</b> cartas restantes' : (t.slots - t.got) + '</b> slots restantes') + '</span>')
        : '<span>' + (manual ? (cur.pending ? 'Carregando as cartas…' : 'Este fichário ainda não tem cartas. Use “Adicionar cartas” ou o botão “Guardar em fichário” de qualquer carta.') : 'Nenhuma carta nas suas coleções ativas para esta sugestão.') + '</span>') + condCountsHtml({ kind: 'set', id: st.set, cards: cur.cards }) + '</div>' +
      (!SHARE ? '<div class="fn-hero-links">' + (manual ? (t.cards > 0 ? '<a href="#" data-act="cbadd">' + I('pencil', 14) + ' Editar cartas</a>' : '<a href="#" data-act="cbadd">' + I('plus', 14) + ' Adicionar cartas</a>') : '') + '<a href="#" data-act="cbedit">' + I('settings', 14) + ' Editar fichário</a></div>' : '');
    $('#fn-setbtn-emoji').innerHTML = bIco(b, 22); $('#fn-setbtn-code').textContent = cbIsFav(b) ? 'Favoritos' : isArtistBinder ? 'Artista' : 'Personalizado'; $('#fn-setbtn-name').textContent = nm;
  }

  // ── Personalizados (tela inicial) ──
  function renderHomeHero() {
    $('#fn-hero').innerHTML = '';
    $('#fn-setbtn-emoji').innerHTML = MD_ICO('book', { size: 22 });
    $('#fn-setbtn-code').textContent = 'Fichário';
    $('#fn-setbtn-name').textContent = 'Meus fichários';
  }
  function homeTile(pick, em, title, sub, pct, b) {
    var cAttr = b ? binderColors(b) : '';
    var hasColor = !!(b && (/^#[0-9a-f]{6}$/i.test(b.cover_color || '') || /^#[0-9a-f]{6}$/i.test((b.filter_config && b.filter_config.cover_color_2) || '')));
    var cCls = hasColor ? ' has-custom-color is-manual-color' : '';
    return '<button type="button" class="fn-hcard' + cCls + '"' + cAttr + ' data-pick="' + esc(pick) + '"><span class="em' + (isIcoHtml(em) ? ' has-ico' : '') + '">' + (isIcoHtml(em) ? em : esc(em)) + '</span><span class="tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' +
      '<span class="pc' + (pct ? '' : ' z') + '">' + pct + '%</span><div class="mini"><i style="width:' + pct + '%"></i></div></button>';
  }
  function homeSubSection(key, title, itemsHtml, count, emptyHint) {
    var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[key]);
    var head =
      '<div class="fn-sec fn-home-subsec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(key) + '" aria-expanded="' + (!isCollapsed) + '">' +
        '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
        '<h3>' + esc(title) + '</h3>' +
        '<span>' + count + ' ' + (count === 1 ? 'fichário' : 'fichários') + '</span>' +
        '<i></i>' +
      '</div>';
    if (isCollapsed) return head;
    var content = itemsHtml || emptyHint || '';
    return content ? (head + '<div class="fn-home-grid">' + content + '</div>') : '';
  }

  function homeBinderCreatedTs(b) {
    if (!b) return 0;
    var raw = b.created_at || b.createdAt || (b.filter_config && b.filter_config.created_at);
    if (raw) {
      var ts = Date.parse(String(raw));
      if (!isNaN(ts)) return ts;
    }
    var numId = Number(b.id);
    return isFinite(numId) ? numId : 0;
  }

  function sortHomeBinders(list, mode, countFn, pctFn, keepFavFirst) {
    var sortMode = mode || st.homeSort || 'created-desc';
    return (list || []).slice().sort(function (a, b) {
      if (keepFavFirst) {
        var fa = cbIsFav(a) ? 1 : 0;
        var fb = cbIsFav(b) ? 1 : 0;
        if (fa !== fb) return fb - fa;
      }
      var na = plainName(a.name) || '';
      var nb = plainName(b.name) || '';
      if (sortMode === 'name-asc') {
        return na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      if (sortMode === 'name-desc') {
        return nb.localeCompare(na, 'pt', { sensitivity: 'base' });
      }
      if (sortMode === 'progress-desc') {
        var pa = pctFn ? pctFn(a) : 0, pb = pctFn ? pctFn(b) : 0;
        return (pb - pa) || (countFn(b) - countFn(a)) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      if (sortMode === 'progress-asc') {
        var pa2 = pctFn ? pctFn(a) : 0, pb2 = pctFn ? pctFn(b) : 0;
        return (pa2 - pb2) || (countFn(a) - countFn(b)) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      if (sortMode === 'cards-desc') {
        var ca = countFn(a), cb = countFn(b);
        return (cb - ca) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      if (sortMode === 'cards-asc') {
        var ca2 = countFn(a), cb2 = countFn(b);
        return (ca2 - cb2) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      var ta = homeBinderCreatedTs(a), tb = homeBinderCreatedTs(b);
      if (sortMode === 'created-asc') {
        return (ta - tb) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      }
      // Padrão: 'created-desc' (mais recentes primeiro)
      return (tb - ta) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
    });
  }

  function renderHome() {
    var out = '';
    if (!SHARE && !loggedIn() && !DEMO) return '<div class="fn-empty">Entre no MyDeck para ver e montar os seus fichários. <a href="./">Entrar</a></div>';

    // 1. Sub-aba Gerais (mistura fichários personalizados + fichários de Pokémon e ordena juntos)
    var geraisItems = [];
    cbOnlyBinders().forEach(function (b) {
      var p = cbProg(b);
      geraisItems.push({ kind: 'cb', b: b, p: p, count: p.cards, pct: p.pct });
    });
    pkBinders().forEach(function (b) {
      var p = pkProg(b);
      geraisItems.push({ kind: 'pk', b: b, p: p, count: p.filled, pct: p.pct });
    });

    var sortedGerais = geraisItems.slice().sort(function (ia, ib) {
      var a = ia.b, b = ib.b;
      var fa = (ia.kind === 'cb' && cbIsFav(a)) ? 1 : 0;
      var fb = (ib.kind === 'cb' && cbIsFav(b)) ? 1 : 0;
      if (fa !== fb) return fb - fa;

      var sortMode = st.homeSort || 'created-desc';
      var na = plainName(a.name) || '';
      var nb = plainName(b.name) || '';
      if (sortMode === 'name-asc') return na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      if (sortMode === 'name-desc') return nb.localeCompare(na, 'pt', { sensitivity: 'base' });
      if (sortMode === 'progress-desc') return (ib.pct - ia.pct) || (ib.count - ia.count) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      if (sortMode === 'progress-asc') return (ia.pct - ib.pct) || (ia.count - ib.count) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      if (sortMode === 'cards-desc') return (ib.count - ia.count) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      if (sortMode === 'cards-asc') return (ia.count - ib.count) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      var ta = homeBinderCreatedTs(a), tb = homeBinderCreatedTs(b);
      if (sortMode === 'created-asc') return (ta - tb) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
      return (tb - ta) || na.localeCompare(nb, 'pt', { sensitivity: 'base' });
    });

    var geraisTiles = '', geraisCount = sortedGerais.length, fav = favBinder();
    sortedGerais.forEach(function (it) {
      var b = it.b, p = it.p, nm = plainName(b.name) || 'Sem nome';
      if (it.kind === 'pk') {
        geraisTiles += homeTile('pk:' + b.id, pkIco(b, 24), nm, p.filled + ' carta' + (p.filled === 1 ? '' : 's') + ' · Pokémon', p.pct, b);
      } else {
        geraisTiles += homeTile('cb:' + b.id, bIco(b, 24), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · ' + cbKind(b), p.pct, b);
      }
    });
    if (!fav) {
      geraisTiles += '<div class="fn-hcard is-hint"><span class="em">' + I('star', 24) + '</span><span class="tx"><b>Favoritos</b><small>Abra uma carta e toque em “Favoritar”: o fichário Favoritos aparece aqui.</small></span></div>';
    }

    // 2. Sub-aba Pokédex
    var dexTiles = '', dexList = sortHomeBinders(
      dexBinders(),
      st.homeSort,
      function (b) { return dexProg(b).filled; },
      function (b) { return dexProg(b).pct; },
      false
    );
    dexList.forEach(function (b) {
      var p = dexProg(b), nm = b.name.replace(/^[^\wÀ-ú(]+/, '');
      var subDex = 'Pokédex' + (p.isVar ? ' (variações)' : '') + ' · ' + p.got + '/' + p.tot + (p.isVar ? ' formas' : ' espécies');
      dexTiles += homeTile('dex:' + b.id, bIco(b, 24, 'masterdex'), nm, subDex, p.pct, b);
    });

    // 3. Sub-aba Artistas
    var artTiles = '', artList = sortHomeBinders(
      artBinders(),
      st.homeSort,
      function (b) { return cbProg(b).cards; },
      function (b) { return cbProg(b).pct; },
      false
    );
    artList.forEach(function (b) {
      var p = cbProg(b), nm = plainName(b.name) || 'Artista';
      artTiles += homeTile('cb:' + b.id, bIco(b, 24, 'artist'), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · Artista', p.pct, b);
    });

    var sortOpts = [
      { v: 'created-desc', l: 'Mais recentes' },
      { v: 'created-asc', l: 'Mais antigos' },
      { v: 'progress-desc', l: 'Maior progresso' },
      { v: 'progress-asc', l: 'Menor progresso' },
      { v: 'name-asc', l: 'Nome (A–Z)' },
      { v: 'name-desc', l: 'Nome (Z–A)' },
      { v: 'cards-desc', l: 'Mais cartas' },
      { v: 'cards-asc', l: 'Menos cartas' }
    ];

    out += '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<h2 class="fn-home-h" style="margin:0">Personalizados</h2>' +
      '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)">Ordenar:' +
        '<select id="fn-home-sort" aria-label="Ordenar fichários" style="background:var(--card, #141726);color:var(--text, #fff);border:1px solid var(--line, rgba(255,255,255,.12));border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer">' +
          sortOpts.map(function (o) {
            return '<option value="' + o.v + '"' + (st.homeSort === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
          }).join('') +
        '</select>' +
      '</label>' +
    '</div>';

    out += homeSubSection('__home_gerais', 'Gerais', geraisTiles, geraisCount);
    out += homeSubSection('__home_dex', 'Pokédex', dexTiles, dexList.length,
      '<button type="button" class="fn-hcard is-hint" style="cursor:pointer" data-act="dexnew"><span class="em">' + MD_ICO('pokedex', { size: 24 }) + '</span><span class="tx"><b>Criar Pokédex</b><small>Monte seu fichário nacional ou por região.</small></span></button>');
    out += homeSubSection('__home_art', 'Artistas', artTiles, artList.length,
      '<button type="button" class="fn-hcard is-hint" style="cursor:pointer" data-act="artists"><span class="em">' + MD_ICO('palette', { size: 24 }) + '</span><span class="tx"><b>Adicionar artista</b><small>Acompanhe todas as cartas de um ilustrador.</small></span></button>');

    // Coleções em andamento (não são afetadas pelo filtro acima)
    var sets = SET_CATALOG.map(function (x) { return { s: x, p: progOf(x.id) }; }).filter(function (o) { return o.p && o.p.pct > 0; }).sort(function (a, b) { return b.p.pct - a.p.pct; }).slice(0, 9);
    var started = sets.length > 0;
    if (!started) sets = SET_CATALOG.filter(function (x) { return !x.upcoming; }).slice(0, 6).map(function (x) { return { s: x, p: progOf(x.id) || { got: 0, tot: 0, pct: 0 } }; });
    if (sets.length) {
      out += '<h2 class="fn-home-h">' + (started ? 'Coleções em andamento' : 'Coleções') + '</h2><div class="fn-home-grid">' + sets.map(function (o) {
        var nm = (o.s.label || '').split('—').slice(1).join('—').trim() || o.s.label, code = (o.s.label || '').split('—')[0].trim();
        return homeTile(o.s.id, setIco(o.s.id, o.s.emoji), nm, o.p.tot ? code + ' · ' + o.p.got + '/' + o.p.tot + ' slots' : code, o.p.pct);
      }).join('') + '</div>';
    }
    return out;
  }

  // ── favoritos ──
  var favKeyCache = { ref: null, set: null };
  function favKeys() {
    var b = favBinder(); if (!b) return new Set();
    var ids = b.card_ids || [];
    if (favKeyCache.ref !== ids) {
      favKeyCache = {
        ref: ids,
        set: new Set(ids.map(function (r) {
          return r.set + ':' + r.n + ':' + normCardLang(r.set, r.lang);
        }))
      };
    }
    return favKeyCache.set;
  }
  function isFav(c) {
    var sid = sidOf(st.set, c);
    return favKeys().has(sid + ':' + c.n + ':' + normCardLang(sid, c._lang));
  }
  function favPin(b) { try { var id = String(b.id); if (typeof pinnedBinders !== 'undefined' && pinnedBinders.indexOf(id) < 0) { pinnedBinders.push(id); savePinnedBinders(); } localStorage.setItem('fav_autopin', id); } catch (e) { } }
  async function favEnsure() {
    var b = favBinder(); if (b) return b;
    if (DEMO) return await cbSave({ name: 'Favoritos', emoji: '⭐', layout: 3, cover_color: '#f5b301', filter_config: { type: 'manual', favorites: true }, card_ids: [] });
    var r = await sbClient.from('custom_binders').select('*').eq('user_id', uid()).contains('filter_config', { favorites: true }).limit(1);
    if (r.data && r.data[0]) { customBinders.unshift(r.data[0]); favPin(r.data[0]); return r.data[0]; }
    var created = await cbSave({ name: 'Favoritos', emoji: '⭐', layout: 3, cover_color: '#f5b301', filter_config: { type: 'manual', favorites: true }, card_ids: [] });
    if (created) favPin(created);
    return created;
  }
  async function cbToggleRef(b, sid, n, lang) {
    var targetLang = normCardLang(sid, lang);
    var was = hasRef(b, sid, n, targetLang);
    var ids = (b.card_ids || []).filter(function (r) {
      return !(r.set === sid && String(r.n) === String(n) && normCardLang(sid, r.lang) === targetLang);
    });
    if (!was) {
      var ref = { set: sid, n: String(n) };
      if (targetLang !== 'pt') ref.lang = targetLang;
      ids.push(ref);
    }
    var saved = await cbSave(Object.assign({}, b, { card_ids: ids }));
    return saved ? (was ? 'removed' : 'added') : null;
  }
  function refreshAfterCb() { progCache = {}; loadCur(); renderHero(); renderControls(); renderBody(); renderSide(); }
  async function toggleFav(n) {
    var c = findCard(n); if (!c || cbBusy) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para favoritar suas cartas.'); return; }
    cbBusy = true;
    try {
      var b = await favEnsure(); if (!b) throw new Error('sem fichário');
      var res = await cbToggleRef(b, sidOf(st.set, c), c.n);
      if (!res) { toast('Não consegui salvar o favorito. Tente de novo.'); return; }
      toast(res === 'removed' ? 'Removida dos Favoritos.' : 'Adicionada aos Favoritos.');
      dropMultiProg();
      if (isCb(st.set) && cbIsFav(cur.binder) && res === 'removed') { closeSheet(); refreshAfterCb(); } else { patchOne(ck(c)); renderSide(); }
    } catch (e) { console.error('[favoritos]', e); toast('Não consegui salvar o favorito. Tente de novo.'); }
    finally { cbBusy = false; }
  }
  function openCbMember(n) {
    var c = findCard(n); if (!c) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para guardar cartas em fichários.'); return; }
    var sid = sidOf(st.set, c), list = cbSorted().filter(function (b) { return cbType(b) === 'manual'; });
    var rows = list.map(function (b) {
      var on = hasRef(b, sid, c.n);
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="cbtoggle" data-bid="' + esc(b.id) + '" data-n="' + esc(ck(c)) + '"><span class="em" style="width:30px;text-align:center">' + bIco(b, 22) + '</span><span class="tx"><b>' + esc(plainName(b.name) || 'Sem nome') + (on ? ' ✓' : '') + '</b><small>' + (b.card_ids || []).length + ' carta' + ((b.card_ids || []).length === 1 ? '' : 's') + (on ? ' · toque para tirar' : ' · toque para guardar') + '</small></span></button>';
    }).join('');
    rows += '<button type="button" class="fn-dp-item is-clear" data-act="cbnew" data-withn="' + esc(ck(c)) + '"><span class="tx"><b>' + I('plus', 14) + ' Novo fichário com esta carta</b><small>cria e já guarda</small></span></button>';
    openSheet('<p class="fn-note">' + esc(i18n(c, st.set).name) + ' · ' + esc(cardNumFmt(c, st.set)) + '</p><div class="fn-dp">' + rows + '</div>', 'Guardar em fichário');
  }
  async function cbToggleFromSheet(bid, n) {
    var b = cbById(bid), c = findCard(n); if (!b || !c || cbBusy) return; cbBusy = true;
    try {
      var res = await cbToggleRef(b, sidOf(st.set, c), c.n);
      if (!res) { toast('Não consegui salvar. Tente de novo.'); return; }
      dropMultiProg(); toast(res === 'removed' ? 'Tirada de “' + plainName(b.name) + '”.' : 'Guardada em “' + plainName(b.name) + '”.');
      if (isCb(st.set) && cur.binder && String(cur.binder.id) === String(b.id)) { closeSheet(); refreshAfterCb(); }
      else { renderSide(); patchOne(ck(c)); openCbMember(ck(c)); }
    } finally { cbBusy = false; }
  }

  // Helper para validar e formatar hexadecimal (#RRGGBB)
  function normHex(val) {
    var s = String(val || '').trim();
    if (!s) return '';
    if (s[0] !== '#') s = '#' + s;
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : '';
  }

  function cbColorRowHtml(c1, c2, isDefault) {
    return '<div class="fn-row fn-color-row">' +
      '<label>Cor da gaveta' +
        '<div class="fn-hex-wrap">' +
          '<input type="color" id="fn-cb-color" value="' + esc(c1) + '" aria-label="Seletor visual da gaveta">' +
          '<input type="text" id="fn-cb-color-hex" value="' + esc(c1) + '" maxlength="7" placeholder="#a855f7" spellcheck="false" autocomplete="off">' +
        '</div>' +
      '</label>' +
      '<button type="button" class="fn-btn is-alt fn-color-reset" data-act="cbcolorreset" data-reset="' + (isDefault ? '1' : '0') + '" title="Voltar para as cores padrão">' + I('undo', 14) + ' Padrão</button>' +
      '<label>Cor do nome' +
        '<div class="fn-hex-wrap">' +
          '<input type="color" id="fn-cb-color-2" value="' + esc(c2) + '" aria-label="Seletor visual do nome">' +
          '<input type="text" id="fn-cb-color-2-hex" value="' + esc(c2) + '" maxlength="7" placeholder="#06d6a0" spellcheck="false" autocomplete="off">' +
        '</div>' +
      '</label>' +
    '</div>';
  }

  function cbDexSpeciesName(d) {
    var dex = Number(d);
    if (!dex) return '';
    var list = (typeof POKEDEX_NACIONAL !== 'undefined' && Array.isArray(POKEDEX_NACIONAL)) ? POKEDEX_NACIONAL : [];
    var hit = list.filter(function (x) { return Number(x.dex) === dex; })[0];
    return hit ? hit.name : ('#' + dex);
  }

  function cbIconPickerHtml(selectedDex) {
    var d = Number(selectedDex) > 0 ? Number(selectedDex) : 0;
    var preview = d
      ? renderDexSprite(d, 26) + '<span><b>#' + d + ' ' + esc(cbDexSpeciesName(d)) + '</b><small>Ícone personalizado</small></span>'
      : MD_ICO('book', { size: 22 }) + '<span><b>Automático / Padrão</b><small>Usa o Pokémon majoritário (&gt;50%) ou ícone padrão</small></span>';

    return '<div class="fn-ico-field">' +
      '<span class="fn-ico-lbl">Ícone do fichário (opcional)</span>' +
      '<input type="hidden" id="fn-cb-dex" value="' + (d || '') + '">' +
      '<div class="fn-ico-preview" id="fn-cb-dex-prev">' + preview +
        (d ? '<button type="button" class="fn-ver" data-act="cbdexclear" style="flex:0 0 auto;padding:0 10px" title="Voltar para automático">Automático</button>' : '') +
      '</div>' +
      '<input type="search" id="fn-cb-dex-q" placeholder="Buscar Pokémon para o ícone (ex.: Cyndaquil, 155)…" autocomplete="off">' +
      '<div class="fn-ico-results" id="fn-cb-dex-list" hidden></div>' +
    '</div>';
  }

  function renderCbIconResults(q) {
    var box = $('#fn-cb-dex-list');
    if (!box) return;
    var raw = normTxt(q).replace(/^#/, '').trim();
    if (!raw) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    var list = (typeof POKEDEX_NACIONAL !== 'undefined' && Array.isArray(POKEDEX_NACIONAL)) ? POKEDEX_NACIONAL : [];
    var words = raw.split(/\s+/).filter(Boolean);
    var curDex = Number((($('#fn-cb-dex') || {}).value) || 0);
    var matches = list.filter(function (sp) {
      var hay = normTxt(sp.name + ' ' + sp.dex);
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    }).slice(0, 24);

    box.hidden = false;
    if (!matches.length) {
      box.innerHTML = '<div class="fn-empty" style="padding:12px">Nenhum Pokémon encontrado.</div>';
      return;
    }
    box.innerHTML = matches.map(function (sp) {
      var isOn = Number(sp.dex) === curDex;
      return '<button type="button" class="fn-ico-opt' + (isOn ? ' is-on' : '') + '" data-act="cbdexpick" data-dex="' + sp.dex + '">' +
        renderDexSprite(sp.dex, 24) +
        '<span>#' + sp.dex + ' ' + esc(sp.name) + '</span>' +
      '</button>';
    }).join('');
  }

  function setCbIconDex(dexVal) {
    var d = Number(dexVal) > 0 ? Number(dexVal) : 0;
    var hiddenInp = $('#fn-cb-dex');
    var prevBox = $('#fn-cb-dex-prev');
    var listBox = $('#fn-cb-dex-list');
    var searchInp = $('#fn-cb-dex-q');
    if (hiddenInp) hiddenInp.value = d ? String(d) : '';
    if (prevBox) {
      prevBox.innerHTML = d
        ? renderDexSprite(d, 26) + '<span><b>#' + d + ' ' + esc(cbDexSpeciesName(d)) + '</b><small>Ícone personalizado</small></span><button type="button" class="fn-ver" data-act="cbdexclear" style="flex:0 0 auto;padding:0 10px" title="Voltar para automático">Automático</button>'
        : MD_ICO('book', { size: 22 }) + '<span><b>Automático / Padrão</b><small>Usa o Pokémon majoritário (&gt;50%) ou ícone padrão</small></span>';
    }
    if (listBox) { listBox.hidden = true; listBox.innerHTML = ''; }
    if (searchInp) searchInp.value = '';
  }

  function openCbNew(withN) {
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para criar fichários.'); return; }
    openSheet(
      '<div class="fn-form">' +
        '<label>Nome<input type="text" id="fn-cb-name" maxlength="40" placeholder="Ex.: Meus Pikachus" autocomplete="off"></label>' +
        cbIconPickerHtml(0) +
        cbColorRowHtml('#a855f7', '#06d6a0', true) +
        '<button type="button" class="fn-btn" style="background:var(--teal, #06d6a0);border-color:var(--teal, #06d6a0);color:#0a0b10" data-act="cbcreate"' + (withN ? ' data-withn="' + esc(withN) + '"' : '') + '>Criar fichário</button>' +
      '</div>',
      'Novo fichário'
    );
  }
  async function cbCreate(withN) {
    var name = (($('#fn-cb-name') || {}).value || '').trim(); if (!name) { toast('Dê um nome ao fichário.'); return; }
    var isReset = (($('#fn-overlay [data-act="cbcolorreset"]') || {}).dataset || {}).reset === '1';
    var rawC1 = normHex(($('#fn-cb-color-hex') || {}).value) || (($('#fn-cb-color') || {}).value || '');
    var rawC2 = normHex(($('#fn-cb-color-2-hex') || {}).value) || (($('#fn-cb-color-2') || {}).value || '');
    var color1 = isReset ? '' : rawC1;
    var color2 = isReset ? '' : rawC2;
    var customDex = Number((($('#fn-cb-dex') || {}).value) || 0) || null;
    var payload = {
      name: name,
      emoji: '📚',
      layout: 3,
      filter_config: { type: 'manual', cover_color_2: color2, custom_dex: customDex },
      card_ids: [],
      cover_color: color1
    };
    if (withN) { var c = findCard(withN); if (c) payload.card_ids = [{ set: sidOf(st.set, c), n: String(c.n) }]; }
    if (cbBusy) return; cbBusy = true;
    try {
      var saved = await cbSave(payload); if (!saved) { toast('Não foi possível criar. Confira a conexão e tente de novo.'); return; }
      closeSheet(); dropMultiProg(); if (withN) { toast('Fichário criado com a carta.'); renderSide(); patchOne(withN); } else pickSet('cb:' + saved.id);
    } finally { cbBusy = false; }
  }
  async function cbPreset(key) {
    var p = (typeof BINDER_PRESETS !== 'undefined' ? BINDER_PRESETS : []).filter(function (x) { return x.key === key; })[0]; if (!p || cbBusy) return; cbBusy = true;
    try {
      var saved = await cbSave({ name: p.emoji + ' ' + p.name, emoji: p.emoji, layout: 3, filter_config: { type: 'preset', key: key }, card_ids: [], cover_color: p.color });
      if (!saved) { toast('Não foi possível criar. Confira a conexão e tente de novo.'); return; }
      closeSheet(); dropMultiProg(); pickSet('cb:' + saved.id);
    } finally { cbBusy = false; }
  }

  function openCbEdit() {
    var b = cur.binder; if (!b || !(isCb(st.set) || isPk(st.set) || isDex(st.set))) return;
    var hasCustomC1 = /^#[0-9a-f]{6}$/i.test(b.cover_color || '');
    var rawC2 = (b.filter_config && b.filter_config.cover_color_2) || '';
    var hasCustomC2 = /^#[0-9a-f]{6}$/i.test(rawC2);
    var c1 = hasCustomC1 ? b.cover_color : '#a855f7';
    var c2 = hasCustomC2 ? rawC2 : '#06d6a0';
    var isDefault = !hasCustomC1 && !hasCustomC2;
    var curCustomDex = (b.filter_config && Number(b.filter_config.custom_dex)) || 0;

    openSheet(
      '<div class="fn-form">' +
        '<label>Nome<input type="text" id="fn-cb-name" maxlength="40" value="' + esc(plainName(b.name)) + '" autocomplete="off"></label>' +
        cbIconPickerHtml(curCustomDex) +
        cbColorRowHtml(c1, c2, isDefault) +
        (cbIsFav(b) ? '<p class="fn-note">⭐ Favoritos junta as favoritas de todas as coleções. Você pode renomear à vontade.</p>' : '') +
        '<button type="button" class="fn-btn" data-act="cbsave">Salvar</button>' +
        '<button type="button" class="fn-btn is-alt" data-act="cbaskdelete">' + I('trash', 14) + ' Excluir fichário</button>' +
      '</div>',
      'Editar fichário'
    );
  }

  async function cbSaveEdit() {
    var b = cur.binder; if (!b || cbBusy) return;
    var name = (($('#fn-cb-name') || {}).value || '').trim(); if (!name) { toast('Dê um nome ao fichário.'); return; }
    var emMatch = String(b.name || '').match(/^[^\wÀ-ú(]+/);
    var prefix = emMatch ? emMatch[0].trim() + ' ' : '';

    var isReset = (($('#fn-overlay [data-act="cbcolorreset"]') || {}).dataset || {}).reset === '1';
    var rawC1 = normHex(($('#fn-cb-color-hex') || {}).value) || (($('#fn-cb-color') || {}).value || '');
    var rawC2 = normHex(($('#fn-cb-color-2-hex') || {}).value) || (($('#fn-cb-color-2') || {}).value || '');
    var nextColor1 = isReset ? '' : rawC1;
    var nextColor2 = isReset ? '' : rawC2;
    var nextCustomDex = Number((($('#fn-cb-dex') || {}).value) || 0) || null;
    var nextCfg = Object.assign({}, b.filter_config || {}, {
      cover_color_2: nextColor2,
      custom_dex: nextCustomDex
    });

    cbBusy = true;
    try {
      var saved = await cbSave(Object.assign({}, b, { name: prefix + name, cover_color: nextColor1, filter_config: nextCfg }));
      if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return; }
      closeSheet(); refreshAfterCb(); toast('Fichário atualizado.');
    } finally { cbBusy = false; }
  }

  function askCbDelete() {
    var b = cur.binder; if (!b || cbBusy) return;
    openDeleteConfirm({
      title: 'Excluir fichário',
      name: plainName(b.name) || 'Sem nome',
      kind: isDex(st.set) ? 'Pokédex' : (isPk(st.set) ? 'Fichário de Pokémon' : cbKind(b)),
      note: 'As suas marcações de cartas na coleção não serão apagadas, apenas este fichário.',
      confirmAct: 'cbdelete'
    });
  }
  async function cbDelete() {
    var b = cur.binder; if (!b || cbBusy) return;
    cbBusy = true;
    try {
      if (DEMO) {
        demoCb = (demoCb || []).filter(function (x) { return x.id !== b.id; });
        demoPk = (demoPk || []).filter(function (x) { return x.id !== b.id; });
      } else {
        var r = await sbClient.from('custom_binders').delete().eq('id', b.id).eq('user_id', uid());
        if (r.error) { toast('Não foi possível excluir. Tente de novo.'); return; }
        var i = customBinders.findIndex(function (x) { return x.id === b.id; }); if (i >= 0) customBinders.splice(i, 1);
        try { var pi = pinnedBinders.indexOf(String(b.id)); if (pi >= 0) { pinnedBinders.splice(pi, 1); savePinnedBinders(); } } catch (e) { }
      }
      closeSheet(); dropMultiProg(); toast('Fichário excluído.'); pickSet('home');
    } finally { cbBusy = false; }
  }

  // ── adicionar cartas (busca no catálogo inteiro) ──
  function cbAll() {
    if (cbAllIdx) return cbAllIdx; var out = [];
    try {
      Object.keys(SET_CARDS_MAP).forEach(function (sid) {
        var cs = []; try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
        var lbl = setLabelOf(sid);
        var setTot = setTotalOf(sid);
        cs.forEach(function (c) {
          out.push({
            set: sid,
            c: c,
            setTot: setTot,
            hay: normTxt(c.name + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameCn || '') + ' ' + c.n + ' ' + sid + ' ' + lbl + ' ' + (c.rare || ''))
          });
        });
      });
    } catch (e) { }
    return (cbAllIdx = out);
  }
  var cbPickBid = null, cbAddLimit = 60, cbAddLang = 'pt';
  function openCbAdd() {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para adicionar cartas.'); return; }
    var b = cur.binder; if (!b || cbType(b) !== 'manual') return;
    cbPickBid = String(b.id);
    cbAddLimit = 60;
    var hasCards = Array.isArray(b.card_ids) && b.card_ids.length > 0;
    var removeBatchBtn = hasCards
      ? '<button type="button" class="fn-btn is-alt" style="width:auto;margin:0;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--accent)" data-act="cbbatchrem" data-bid="' + esc(b.id) + '">' + I('trash', 14) + ' Remover cartas em lote</button>'
      : '';
    var langButtons = ['pt', 'en', 'jp', 'cn'].map(function (l) {
      return '<button type="button" class="' + (cbAddLang === l ? 'is-on' : '') + '" data-act="cbaddlang" data-lang="' + l + '">' + esc(LANG_SHORT[l]) + ' · ' + esc(LANG_LABELS[l]) + '</button>';
    }).join('');

    openSheet(
      '<div class="fn-form">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:8px;flex-wrap:wrap">' +
          '<label style="flex:1;min-width:180px;margin:0">Buscar carta<input id="fn-cp-q" type="search" placeholder="nome, número ou coleção…" autocomplete="off" style="margin-top:6px"></label>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="fn-btn is-alt" style="width:auto;margin:0;display:inline-flex;align-items:center;gap:6px;white-space:nowrap" data-act="cbbatch" data-bid="' + esc(b.id) + '">' + I('layers', 14) + ' Adicionar cartas em lote</button>' +
            removeBatchBtn +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<span style="font-size:12px;color:var(--muted)">Idioma da carta:</span>' +
          '<div class="fn-seg fn-seg-mini" role="group" aria-label="Idioma da carta" id="fn-cp-lang">' + langButtons + '</div>' +
        '</div>' +
      '</div><div class="fn-dp" id="fn-cp"></div>',
      (hasCards ? 'Editar cartas · ' : 'Adicionar a ') + plainName(b.name),
      function (ov) { var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.add('fn-sheet-wide'); }
    );
    renderCbAdd('');
  }
  
  function renderCbAdd(q) {
    var box = $('#fn-cp'), b = cbById(cbPickBid); if (!box || !b) return;
    var parsed = parseCardNumberQuery(q);
    var hasQuery = !!(parsed.targetNum || parsed.words.length);
    if (!hasQuery || (!parsed.targetNum && normTxt(q).trim().length < 2)) {
      box.innerHTML = '<div class="fn-empty">Digite pelo menos 2 letras ou o número da carta (ex.: “pikachu”, “charizard 125” ou “slowpoke (16/128)”).</div>';
      return;
    }
    var items = cbAll().filter(function (x) {
      if (isLangCopy(x.set)) return false;
      var avail = setAvailLangs(x.set);
      // Para celebracoes JP/CN, mapeia automaticamente para cel30jp / cel30cn
      var targetSid = x.set;
      if (x.set === 'cel30' && (cbAddLang === 'jp' || cbAddLang === 'cn')) {
        targetSid = REGION[cbAddLang];
        avail = setAvailLangs(targetSid);
      }
      if (avail.indexOf(cbAddLang) < 0) return false;
      return matchCardSearch(parsed, x.hay, x.c.n, x.setTot);
    });
    if (!items.length) {
      box.innerHTML = '<div class="fn-empty">Nenhuma carta disponível em <b>' + esc(LANG_LABELS[cbAddLang]) + '</b> com essa busca.</div>';
      return;
    }
    var shown = items.slice(0, cbAddLimit);
    var rem = items.length - shown.length;
    box.innerHTML = shown.map(function (x) {
      var targetSid = (x.set === 'cel30' && (cbAddLang === 'jp' || cbAddLang === 'cn')) ? REGION[cbAddLang] : x.set;
      var c = Object.assign({}, x.c, { _set: targetSid, _lang: cbAddLang, _k: targetSid + ':' + cbAddLang + '~' + x.c.n });
      var on = hasRef(b, targetSid, x.c.n, cbAddLang);
      var langTag = cbAddLang !== 'pt' ? ' · ' + LANG_SHORT[cbAddLang] : '';
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="cbpick" data-set="' + esc(targetSid) + '" data-cn="' + esc(x.c.n) + '" data-lang="' + esc(cbAddLang) + '">' +
        '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '">' +
        '<span class="tx"><b>' + esc(i18n(c, '').name) + (on ? ' ✓' : '') + '</b><small>' + esc(setLabelOf(targetSid).split('—')[0].trim()) + esc(langTag) + ' · ' + esc(cardNumFmt(c)) + ' · ' + esc(rareLabel(x.c.rare)) + '</small></span>' +
        '<span class="pr">' + esc(on ? 'tirar' : '+ guardar') + '</span></button>';
    }).join('') + (rem > 0 ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="cbaddmore">Mostrar mais (' + rem + ' ' + (rem === 1 ? 'carta' : 'cartas') + ')</button></div>' : '');
  }

  async function cbPick(sid, cn, lang) {
    var b = cbById(cbPickBid);
    if (!b || cbBusy) return;
    cbBusy = true;
    try {
      var res = await cbToggleRef(b, sid, cn, lang || cbAddLang);
      if (!res) { toast('Não foi possível salvar. Tente de novo.'); return; }
      dropMultiProg();
      toast(res === 'removed' ? 'Tirada do fichário.' : 'Guardada no fichário.');
      renderCbAdd((($('#fn-cp-q') || {}).value || ''));
      if (isCb(st.set) && cur.binder && String(cur.binder.id) === String(b.id)) {
        loadCur(); renderHero(); renderControls(); renderBody(); renderSide();
      } else {
        renderSide();
      }
    } finally {
      cbBusy = false;
    }
  }

  // Coleta cartas por coleção principal filtrando pelo idioma escolhido
  function batchCardsBySet(sid, lang) {
    if (!sid) return [];
    var targetSid = (sid === 'cel30' && (lang === 'jp' || lang === 'cn')) ? REGION[lang] : sid;
    var avail = setAvailLangs(targetSid);
    var targetLang = lang || 'pt';
    if (avail.indexOf(targetLang) < 0) return [];
    if (!SET_CARDS_MAP || !SET_CARDS_MAP[targetSid]) return [];

    var cs = [];
    try { cs = SET_CARDS_MAP[targetSid]() || []; } catch (e) { return []; }
    var out = [], seen = {};
    cs.forEach(function (c) {
      if (!c || c.n == null) return;
      var nStr = String(c.n);
      if (seen[nStr]) return;
      seen[nStr] = true;
      out.push({ set: targetSid, n: nStr, lang: targetLang, c: c });
    });
    return out;
  }

  // Coleta todas as cartas de um Pokémon pelo nome disponíveis no idioma escolhido
  function batchCardsByPokemonName(pokemonQuery, lang) {
    var qNorm = normTxt(pokemonQuery).trim();
    if (!qNorm) return [];
    var targetLang = lang || 'pt';
    var words = qNorm.split(/\s+/).filter(Boolean);
    var out = [], seen = {};
    try {
      Object.keys(SET_CARDS_MAP).forEach(function (sid) {
        if (isLangCopy(sid)) return;
        var targetSid = (sid === 'cel30' && (targetLang === 'jp' || targetLang === 'cn')) ? REGION[targetLang] : sid;
        var avail = setAvailLangs(targetSid);
        if (avail.indexOf(targetLang) < 0) return;

        var cs = [];
        try { cs = SET_CARDS_MAP[targetSid]() || []; } catch (e) { return; }
        cs.forEach(function (c) {
          if (!c || c.n == null) return;
          var hay = normTxt((c.name || '') + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameCn || ''));
          var matches = words.every(function (w) { return hay.indexOf(w) >= 0; });
          if (!matches) return;
          var key = targetSid + ':' + targetLang + ':' + String(c.n);
          if (seen[key]) return;
          seen[key] = true;
          out.push({ set: targetSid, n: String(c.n), lang: targetLang, c: c });
        });
      });
    } catch (e) { }
    return out;
  }

  // Salva em lote no fichário manual sem duplicar cartas já existentes no mesmo idioma
  async function cbBatchAddRefs(bid, candidateRefs) {
    var b = cbById(bid);
    if (!b || cbType(b) !== 'manual') return null;
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return null; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para adicionar cartas.'); return null; }
    if (cbBusy) return null;

    var existing = Array.isArray(b.card_ids) ? b.card_ids.slice() : [];
    var added = 0;

    candidateRefs.forEach(function (item) {
      var sid = item.set, nStr = String(item.n), itemLang = normCardLang(sid, item.lang);
      var alreadyInList = existing.some(function (r) {
        return r.set === sid && String(r.n) === nStr && normCardLang(sid, r.lang) === itemLang;
      });
      if (!alreadyInList && !hasRef(b, sid, nStr, itemLang)) {
        var ref = { set: sid, n: nStr };
        if (itemLang !== 'pt') ref.lang = itemLang;
        existing.push(ref);
        added++;
      }
    });

    if (!added) {
      toast('Todas essas cartas já estão neste fichário.');
      return { added: 0, binder: b };
    }

    cbBusy = true;
    try {
      var updatedBinder = Object.assign({}, b, { card_ids: existing });
      var saved = await cbSave(updatedBinder);
      if (!saved) {
        toast('Não foi possível salvar o lote. Tente de novo.');
        return null;
      }
      var finalBinder = Object.assign({}, updatedBinder, saved);
      if (!DEMO && Array.isArray(customBinders)) {
        var idx = customBinders.findIndex(function (x) { return String(x.id) === String(b.id); });
        if (idx >= 0) customBinders[idx] = finalBinder;
      }
      if (cur.binder && String(cur.binder.id) === String(b.id)) {
        cur.binder = finalBinder;
      }
      dropMultiProg();
      if (isCb(st.set) && cur.binder && String(cur.binder.id) === String(b.id)) {
        loadCur(); renderHero(); renderControls(); renderBody(); renderSide();
      } else {
        renderSide();
      }
      toast(added + ' carta' + (added === 1 ? '' : 's') + ' adicionada' + (added === 1 ? '' : 's') + ' a “' + plainName(b.name) + '”.');
      return { added: added, binder: finalBinder };
    } finally {
      cbBusy = false;
    }
  }

  var batchSelectedSetId = '';
  var batchSelectedLang = 'pt';

  function openCbBatchAdd(bid) {
    var targetBid = bid || cbPickBid || (cur.binder && cur.binder.id);
    var b = cbById(targetBid);
    if (!b || cbType(b) !== 'manual') return;
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para adicionar cartas.'); return; }

    cbPickBid = String(b.id);
    var allSets = (SET_CATALOG || []).filter(function (s) { return !isLangCopy(s.id); });

    var langButtons = ['pt', 'en', 'jp', 'cn'].map(function (l) {
      return '<button type="button" class="' + (batchSelectedLang === l ? 'is-on' : '') + '" data-batchlang="' + l + '">' + esc(LANG_SHORT[l]) + ' · ' + esc(LANG_LABELS[l]) + '</button>';
    }).join('');

    var html =
      '<div class="fn-form">' +
        '<div class="fn-seg" role="group" aria-label="Modo de lote" id="fn-batch-mode-seg">' +
          '<button type="button" class="is-on" data-batchmode="set">Coleção principal</button>' +
          '<button type="button" data-batchmode="pokemon">Nome de Pokémon</button>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<span style="font-size:12px;color:var(--muted)">Idioma das cartas:</span>' +
          '<div class="fn-seg fn-seg-mini" role="group" aria-label="Idioma das cartas" id="fn-batch-lang-seg">' + langButtons + '</div>' +
        '</div>' +
        '<div id="fn-batch-set-box">' +
          '<label>Pesquisar coleção' +
            '<input id="fn-batch-set-q" type="search" placeholder="Digite o nome ou sigla (ex.: SV10, Fogo, 30 Anos)…" autocomplete="off">' +
          '</label>' +
          '<div class="fn-batch-set-grid" id="fn-batch-set-list" role="listbox" aria-label="Coleções disponíveis"></div>' +
        '</div>' +
        '<div id="fn-batch-pk-box" hidden>' +
          '<label>Nome do Pokémon' +
            '<input id="fn-batch-pk-q" type="search" placeholder="Ex.: Pikachu, Charizard, Eevee…" autocomplete="off">' +
          '</label>' +
        '</div>' +
        '<div class="fn-warn" id="fn-batch-preview">Selecione uma coleção ou digite o nome de um Pokémon.</div>' +
        '<div class="fn-row">' +
          '<button type="button" class="fn-btn is-alt" data-act="cbadd">Voltar</button>' +
          '<button type="button" class="fn-btn" id="fn-batch-go" data-act="cbbatchrun">Adicionar cartas em lote</button>' +
        '</div>' +
      '</div>';

    openSheet(html, 'Adicionar em lote · ' + plainName(b.name), function (ov) {
      var sh = ov.querySelector('.fn-sheet');
      if (sh) sh.classList.add('fn-sheet-wide');
    });

    function setsForLang(lang) {
      return allSets.filter(function (s) {
        var targetSid = (s.id === 'cel30' && (lang === 'jp' || lang === 'cn')) ? REGION[lang] : s.id;
        return setAvailLangs(targetSid).indexOf(lang) >= 0;
      });
    }

    function renderBatchSetList(filterText) {
      var listEl = $('#fn-batch-set-list');
      if (!listEl) return;
      var availSets = setsForLang(batchSelectedLang);
      if (!availSets.some(function (s) { return s.id === batchSelectedSetId; })) {
        batchSelectedSetId = availSets[0] ? availSets[0].id : '';
      }

      var words = normTxt(filterText).split(/\s+/).filter(Boolean);
      var filtered = availSets.filter(function (s) {
        if (!words.length) return true;
        var hay = normTxt((s.label || '') + ' ' + s.id + ' ' + blockTitle(s.series || ''));
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });

      if (!filtered.length) {
        listEl.innerHTML = '<div class="fn-empty" style="grid-column:1/-1;padding:24px 10px">Nenhuma coleção disponível em <b>' + esc(LANG_LABELS[batchSelectedLang]) + '</b> para essa busca.</div>';
        return;
      }

      listEl.innerHTML = filtered.map(function (s) {
        var rawLabel = s.label || s.id;
        var parts = rawLabel.split('—');
        var code = parts[0].trim();
        var name = parts.length > 1 ? parts.slice(1).join('—').trim() : rawLabel;
        var isSel = s.id === batchSelectedSetId;
        var totalCards = batchCardsBySet(s.id, batchSelectedLang).length;

        return '<button type="button" class="fn-batch-set-card' + (isSel ? ' is-selected' : '') + '" data-batch-setid="' + esc(s.id) + '" role="option" aria-selected="' + isSel + '">' +
          '<span class="em has-ico">' + setIco(s.id, s.emoji) + '</span>' +
          '<span class="tx">' +
            '<b>' + esc(name) + '</b>' +
            '<small>' + esc(code) + ' · ' + esc(LANG_SHORT[batchSelectedLang]) + (totalCards ? ' · ' + totalCards + ' cartas' : '') + '</small>' +
          '</span>' +
          (isSel ? '<span class="fn-batch-chk" aria-hidden="true">✓</span>' : '') +
        '</button>';
      }).join('');
    }

    function currentBatchCandidates() {
      var activeBtn = $('#fn-batch-mode-seg button.is-on');
      var mode = (activeBtn && activeBtn.dataset.batchmode) || 'set';
      if (mode === 'pokemon') {
        var qVal = (($('#fn-batch-pk-q') || {}).value || '').trim();
        return batchCardsByPokemonName(qVal, batchSelectedLang);
      }
      return batchCardsBySet(batchSelectedSetId, batchSelectedLang);
    }

    function refreshBatchPreview() {
      var curBinder = cbById(cbPickBid);
      var prevEl = $('#fn-batch-preview');
      var goBtn = $('#fn-batch-go');
      if (!curBinder || !prevEl || !goBtn) return;

      var list = currentBatchCandidates();
      var newCount = list.filter(function (item) {
        return !hasRef(curBinder, item.set, item.n, item.lang);
      }).length;

      if (!list.length) {
        prevEl.innerHTML = 'Nenhuma carta encontrada em <b>' + esc(LANG_LABELS[batchSelectedLang]) + '</b> para essa seleção.';
        goBtn.disabled = true;
        return;
      }

      prevEl.innerHTML =
        'Encontradas <b>' + list.length + '</b> carta' + (list.length === 1 ? '' : 's') +
        ' em <b>' + esc(LANG_LABELS[batchSelectedLang]) + '</b> (<b>' + newCount + '</b> nova' + (newCount === 1 ? '' : 's') + ' para adicionar a <b>' + esc(plainName(curBinder.name)) + '</b>).';
      goBtn.disabled = newCount === 0;
    }

    $('#fn-batch-lang-seg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-batchlang]');
      if (!btn) return;
      batchSelectedLang = btn.dataset.batchlang;
      $$('#fn-batch-lang-seg button').forEach(function (bBtn) { bBtn.classList.toggle('is-on', bBtn === btn); });
      renderBatchSetList((($('#fn-batch-set-q') || {}).value || ''));
      refreshBatchPreview();
    });

    $('#fn-batch-mode-seg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-batchmode]');
      if (!btn) return;
      $$('#fn-batch-mode-seg button').forEach(function (bBtn) { bBtn.classList.toggle('is-on', bBtn === btn); });
      var isPkMode = btn.dataset.batchmode === 'pokemon';
      $('#fn-batch-set-box').hidden = isPkMode;
      $('#fn-batch-pk-box').hidden = !isPkMode;
      refreshBatchPreview();
    });

    $('#fn-batch-set-list').addEventListener('click', function (e) {
      var card = e.target.closest('[data-batch-setid]');
      if (!card) return;
      batchSelectedSetId = card.dataset.batchSetid;
      renderBatchSetList((($('#fn-batch-set-q') || {}).value || ''));
      refreshBatchPreview();
    });

    $('#fn-batch-set-q').addEventListener('input', function (e) {
      renderBatchSetList(e.target.value);
    });

    $('#fn-batch-pk-q').addEventListener('input', refreshBatchPreview);

    renderBatchSetList('');
    refreshBatchPreview();
  }

  async function runCbBatchAdd() {
    var b = cbById(cbPickBid);
    if (!b) return;
    var activeBtn = $('#fn-batch-mode-seg button.is-on');
    var mode = (activeBtn && activeBtn.dataset.batchmode) || 'set';
    var list = mode === 'pokemon'
      ? batchCardsByPokemonName((($('#fn-batch-pk-q') || {}).value || '').trim(), batchSelectedLang)
      : batchCardsBySet(batchSelectedSetId, batchSelectedLang);

    var goBtn = $('#fn-batch-go');
    if (goBtn) { goBtn.disabled = true; goBtn.textContent = 'Adicionando…'; }

    var res = await cbBatchAddRefs(b.id, list);
    if (res) {
      closeSheet();
      if ($('#fn-cp')) renderCbAdd((($('#fn-cp-q') || {}).value || ''));
    } else if (goBtn) {
      goBtn.disabled = false;
      goBtn.textContent = 'Adicionar cartas em lote';
    }
  }

  var batchRemSelectedSetId = '';

  function openCbBatchRemove(bid) {
    var targetBid = bid || cbPickBid || (cur.binder && cur.binder.id);
    var b = cbById(targetBid);
    if (!b || cbType(b) !== 'manual') return;
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para remover cartas.'); return; }

    cbPickBid = String(b.id);
    var resolved = cbResolve(b);
    var binderCards = resolved.cards || [];
    if (!binderCards.length) {
      toast('Este fichário não tem cartas para remover.');
      return;
    }

    var setCounts = {};
    binderCards.forEach(function (c) {
      var sid = c._set || sidOf('', c);
      var lang = normCardLang(sid, c._lang);
      var key = sid + ':' + lang;
      if (!setCounts[key]) setCounts[key] = { key: key, sid: sid, lang: lang, count: 0 };
      setCounts[key].count++;
    });

    var presentSets = Object.keys(setCounts).map(function (k) {
      var it = setCounts[k];
      return { id: it.key, sid: it.sid, lang: it.lang, label: setLabelOf(it.sid), count: it.count };
    });

    if (!batchRemSelectedSetId || !presentSets.some(function (s) { return s.id === batchRemSelectedSetId; })) {
      batchRemSelectedSetId = presentSets[0] ? presentSets[0].id : '';
    }

    var html =
      '<div class="fn-form">' +
        '<div class="fn-seg" role="group" aria-label="Modo de remoção em lote" id="fn-batchrem-mode-seg">' +
          '<button type="button" class="is-on" data-remmode="set">Por coleção</button>' +
          '<button type="button" data-remmode="pokemon">Nome de Pokémon</button>' +
          '<button type="button" data-remmode="all">Todas (' + binderCards.length + ')</button>' +
        '</div>' +
        '<div id="fn-batchrem-set-box">' +
          '<div class="fn-batch-set-grid" id="fn-batchrem-set-list" role="listbox" aria-label="Coleções no fichário"></div>' +
        '</div>' +
        '<div id="fn-batchrem-pk-box" hidden>' +
          '<label>Nome do Pokémon' +
            '<input id="fn-batchrem-pk-q" type="search" placeholder="Ex.: Pikachu, Charizard, Eevee…" autocomplete="off">' +
          '</label>' +
        '</div>' +
        '<div class="fn-warn" id="fn-batchrem-preview">Selecione o critério para remover cartas deste fichário.</div>' +
        '<div class="fn-row">' +
          '<button type="button" class="fn-btn is-alt" data-act="cbadd">Voltar</button>' +
          '<button type="button" class="fn-btn" id="fn-batchrem-go" data-act="cbbatchremrun">Remover cartas selecionadas</button>' +
        '</div>' +
      '</div>';

    openSheet(html, 'Remover em lote · ' + plainName(b.name), function (ov) {
      var sh = ov.querySelector('.fn-sheet');
      if (sh) sh.classList.add('fn-sheet-wide');
    });

    function renderBatchRemSetList() {
      var listEl = $('#fn-batchrem-set-list');
      if (!listEl) return;
      listEl.innerHTML = presentSets.map(function (s) {
        var parts = (s.label || s.sid).split('—');
        var code = parts[0].trim();
        var name = parts.length > 1 ? parts.slice(1).join('—').trim() : (s.label || s.sid);
        var isSel = s.id === batchRemSelectedSetId;
        var catItem = (SET_CATALOG || []).filter(function (x) { return x.id === s.sid; })[0] || {};
        var langTag = s.lang !== 'pt' ? ' · ' + LANG_SHORT[s.lang] : '';
        return '<button type="button" class="fn-batch-set-card' + (isSel ? ' is-selected' : '') + '" data-rem-setid="' + esc(s.id) + '" role="option" aria-selected="' + isSel + '">' +
          '<span class="em has-ico">' + setIco(s.sid, catItem.emoji) + '</span>' +
          '<span class="tx">' +
            '<b>' + esc(name) + '</b>' +
            '<small>' + esc(code) + esc(langTag) + ' · ' + s.count + ' carta' + (s.count === 1 ? '' : 's') + ' no fichário</small>' +
          '</span>' +
          (isSel ? '<span class="fn-batch-chk" aria-hidden="true">✓</span>' : '') +
        '</button>';
      }).join('');
    }

    function currentRemIndexes() {
      var activeBtn = $('#fn-batchrem-mode-seg button.is-on');
      var mode = (activeBtn && activeBtn.dataset.remmode) || 'set';
      var rawIds = Array.isArray(b.card_ids) ? b.card_ids : [];
      var idxs = [];

      if (mode === 'all') {
        for (var i = 0; i < rawIds.length; i++) idxs.push(i);
        return idxs;
      }

      if (mode === 'set') {
        for (var j = 0; j < rawIds.length; j++) {
          var rItem = rawIds[j];
          if (!rItem || !rItem.set) continue;
          var rKey = rItem.set + ':' + normCardLang(rItem.set, rItem.lang);
          if (rKey === batchRemSelectedSetId) idxs.push(j);
        }
        return idxs;
      }

      var qNorm = normTxt((($('#fn-batchrem-pk-q') || {}).value || '')).trim();
      if (!qNorm) return [];
      var words = qNorm.split(/\s+/).filter(Boolean);
      var memo = {};
      for (var k = 0; k < rawIds.length; k++) {
        var r = rawIds[k];
        if (!r || !r.set) continue;
        if (!(r.set in memo)) {
          var m = {};
          try { (SET_CARDS_MAP[r.set]() || []).forEach(function (x) { m[String(x.n)] = x; }); } catch (e) { }
          memo[r.set] = m;
        }
        var card = memo[r.set][String(r.n)];
        if (!card) continue;
        var hay = normTxt((card.name || '') + ' ' + (card.nameEn || ''));
        if (words.every(function (w) { return hay.indexOf(w) >= 0; })) {
          idxs.push(k);
        }
      }
      return idxs;
    }

    function refreshRemPreview() {
      var prevEl = $('#fn-batchrem-preview');
      var goBtn = $('#fn-batchrem-go');
      if (!prevEl || !goBtn) return;

      var matches = currentRemIndexes();
      if (!matches.length) {
        prevEl.innerHTML = 'Nenhuma carta correspondente encontrada neste fichário.';
        goBtn.disabled = true;
        return;
      }
      prevEl.innerHTML =
        'Serão removidas <b>' + matches.length + '</b> carta' + (matches.length === 1 ? '' : 's') +
        ' de <b>' + esc(plainName(b.name)) + '</b> (suas marcações na coleção principal não são afetadas).';
      goBtn.disabled = false;
    }

    $('#fn-batchrem-mode-seg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-remmode]');
      if (!btn) return;
      $$('#fn-batchrem-mode-seg button').forEach(function (bBtn) { bBtn.classList.toggle('is-on', bBtn === btn); });
      var m = btn.dataset.remmode;
      $('#fn-batchrem-set-box').hidden = m !== 'set';
      $('#fn-batchrem-pk-box').hidden = m !== 'pokemon';
      refreshRemPreview();
    });

    $('#fn-batchrem-set-list').addEventListener('click', function (e) {
      var card = e.target.closest('[data-rem-setid]');
      if (!card) return;
      batchRemSelectedSetId = card.dataset.remSetid;
      renderBatchRemSetList();
      refreshRemPreview();
    });

    $('#fn-batchrem-pk-q').addEventListener('input', refreshRemPreview);

    window.__fnBatchRemIndexes = currentRemIndexes;
    renderBatchRemSetList();
    refreshRemPreview();
  }

  var lastBatchRem = null;

  async function runCbBatchRemove() {
    var b = cbById(cbPickBid);
    if (!b || cbType(b) !== 'manual' || cbBusy) return;
    var idxs = typeof window.__fnBatchRemIndexes === 'function' ? window.__fnBatchRemIndexes() : [];
    if (!idxs.length) return;

    var removeSet = new Set(idxs);
    var rawIds = Array.isArray(b.card_ids) ? b.card_ids : [];
    var prevIdsSnapshot = rawIds.map(function (r) { return Object.assign({}, r); });
    var nextIds = rawIds.filter(function (_r, i) { return !removeSet.has(i); });

    // Guarda snapshot profundo das marcações manuais (mcb:) para permitir desfazer
    var prevOwnedRaw = manualMapOf(b);
    var prevOwned = {};
    Object.keys(prevOwnedRaw).forEach(function (k) {
      var entry = prevOwnedRaw[k];
      prevOwned[k] = entry
        ? { qty: Number(entry.qty) || 1, origins: Array.isArray(entry.origins) ? entry.origins.slice() : [] }
        : entry;
    });

    // Limpa marcações manuais (mcb:) das cartas removidas e reindexa duplicadas restantes
    var nextOwned = {};
    var oldDupSeen = {};
    var newDupSeen = {};

    rawIds.forEach(function (r, i) {
      if (!r || !r.set || r.n == null) return;
      var rLang = normCardLang(r.set, r.lang);
      var langPart = rLang !== 'pt' ? ('@' + rLang) : '';
      var pairKey = r.set + ':' + String(r.n) + langPart;
      var oldIdx = oldDupSeen[pairKey] || 0;
      oldDupSeen[pairKey] = oldIdx + 1;

      if (removeSet.has(i)) return;

      var newIdx = newDupSeen[pairKey] || 0;
      newDupSeen[pairKey] = newIdx + 1;

      var oldPrefix = 'mcb:' + String(b.id) + ':' + pairKey + (oldIdx > 0 ? '#d' + oldIdx : '') + ':';
      var newPrefix = 'mcb:' + String(b.id) + ':' + pairKey + (newIdx > 0 ? '#d' + newIdx : '') + ':';

      Object.keys(prevOwned).forEach(function (k) {
        if (k.indexOf(oldPrefix) === 0) {
          var verPart = k.slice(oldPrefix.length);
          nextOwned[newPrefix + verPart] = prevOwned[k];
        }
      });
    });

    var goBtn = $('#fn-batchrem-go');
    if (goBtn) { goBtn.disabled = true; goBtn.textContent = 'Removendo…'; }

    cbBusy = true;
    try {
      var nextCfg = Object.assign({}, b.filter_config || {}, { manual_owned: nextOwned });
      var saved = await cbSave(Object.assign({}, b, { card_ids: nextIds, filter_config: nextCfg }));
      if (!saved) {
        toast('Não foi possível remover o lote. Tente de novo.');
        if (goBtn) { goBtn.disabled = false; goBtn.textContent = 'Remover cartas selecionadas'; }
        return;
      }
      manualOwnedMemory[String(b.id)] = Object.assign({}, nextOwned);
      lastManualSaveTs = Date.now();
      var finalBinder = Object.assign({}, b, saved, { card_ids: nextIds, filter_config: nextCfg });
      if (!DEMO && Array.isArray(customBinders)) {
        var idx = customBinders.findIndex(function (x) { return String(x.id) === String(b.id); });
        if (idx >= 0) customBinders[idx] = finalBinder;
      }
      if (cur.binder && String(cur.binder.id) === String(b.id)) {
        cur.binder = finalBinder;
      }
      closeSheet();
      dropMultiProg();
      if (isCb(st.set) && cur.binder && String(cur.binder.id) === String(b.id)) {
        loadCur(); renderHero(); renderControls(); renderBody(); renderSide();
      } else {
        renderSide();
      }
      batchRemDone({
        bid: String(b.id),
        binderName: plainName(b.name),
        removedCount: idxs.length,
        prevIds: prevIdsSnapshot,
        prevOwned: prevOwned
      });
    } finally {
      cbBusy = false;
    }
  }

  function batchRemDone(snapshot) {
    lastBatchRem = snapshot;
    if (!snapshot || !snapshot.removedCount) return;
    var n = snapshot.removedCount;
    openSheet(
      '<div class="fn-form">' +
        '<p class="fn-note"><b>' + n + ' carta' + (n === 1 ? '' : 's') + ' removida' + (n === 1 ? '' : 's') + ' de “' + esc(snapshot.binderName) + '”.</b>' +
        '<br>Se foi sem querer, dá para desfazer agora e restaurar as cartas (junto com quantidades, qualidades e origens) neste fichário.</p>' +
        '<button type="button" class="fn-btn is-alt" data-act="cbbatchremundo">' + I('undo', 14) + ' Desfazer remoção em lote</button>' +
        '<button type="button" class="fn-btn" data-close>Fechar</button>' +
      '</div>',
      'Remoção concluída'
    );
  }

  async function runUndoBatchRemove() {
    var snap = lastBatchRem;
    if (!snap) { closeSheet(); return; }
    var b = cbById(snap.bid);
    if (!b || cbType(b) !== 'manual' || cbBusy) { closeSheet(); return; }

    var btn = $('#fn-overlay [data-act="cbbatchremundo"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Desfazendo…'; }

    cbBusy = true;
    try {
      var restoredOwned = Object.assign({}, snap.prevOwned);
      var nextCfg = Object.assign({}, b.filter_config || {}, { manual_owned: restoredOwned });
      var saved = await cbSave(Object.assign({}, b, { card_ids: snap.prevIds, filter_config: nextCfg }));
      if (!saved) {
        toast('Não foi possível desfazer. Tente de novo.');
        if (btn) { btn.disabled = false; btn.innerHTML = I('undo', 14) + ' Desfazer remoção em lote'; }
        return;
      }

      manualOwnedMemory[String(b.id)] = Object.assign({}, restoredOwned);
      lastManualSaveTs = Date.now();
      var finalBinder = Object.assign({}, b, saved, { card_ids: snap.prevIds, filter_config: nextCfg });
      if (!DEMO && Array.isArray(customBinders)) {
        var idx = customBinders.findIndex(function (x) { return String(x.id) === String(b.id); });
        if (idx >= 0) customBinders[idx] = finalBinder;
      }
      if (cur.binder && String(cur.binder.id) === String(b.id)) {
        cur.binder = finalBinder;
      }

      lastBatchRem = null;
      closeSheet();
      dropMultiProg();
      if (isCb(st.set) && cur.binder && String(cur.binder.id) === String(b.id)) {
        loadCur(); renderHero(); renderControls(); renderBody(); renderSide();
      } else {
        renderSide();
      }
      toast('Remoção desfeita (' + snap.removedCount + ' carta' + (snap.removedCount === 1 ? '' : 's') + ' restaurada' + (snap.removedCount === 1 ? '' : 's') + ').');
    } finally {
      cbBusy = false;
    }
  }

  // ── Meus artistas ──
  function artistStats() {
    var by = {};
    try {
      Object.keys(SET_CARDS_MAP).forEach(function (sid) {
        if (isLangCopy(sid)) return;
        var cs = []; try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
        cs.forEach(function (c) {
          if (!c.artist) return; var a = by[c.artist] = by[c.artist] || { owned: 0, total: 0 }; a.total++;
          var c2 = Object.assign({}, c, { _set: sid, _k: sid + '~' + c.n });
          if (slotsOf('', c2).some(function (x) { return has(keyOf('', c2, x.ver)); })) a.owned++;
        });
      });
    } catch (e) { }
    return Object.keys(by).map(function (k) { return { name: k, owned: by[k].owned, total: by[k].total }; })
      .sort(function (a, b) { return b.owned - a.owned || b.total - a.total || a.name.localeCompare(b.name, 'pt'); });
  }
  var artistList = null;
  function openArtists() {
    artistList = artistStats();
    var withAny = artistList.filter(function (a) { return a.owned > 0; }).length;
    openSheet('<p class="fn-note"><b>' + withAny + '</b> de <b>' + artistList.length + '</b> ilustradores com pelo menos 1 carta sua, somando todas as coleções do site. Cartas sem dado de ilustrador não entram na conta.</p>' +
      '<div class="fn-form"><label>Buscar ilustrador<input id="fn-ar-q" type="search" placeholder="nome…" autocomplete="off"></label></div><div class="fn-dp" id="fn-ar"></div>', 'Meus artistas');
    renderArtists('');
  }
  function renderArtists(q) {
    var box = $('#fn-ar'); if (!box || !artistList) return;
    var w = normTxt(q).split(/\s+/).filter(Boolean), have = artBinders();
    var items = artistList.filter(function (a) { var h = normTxt(a.name); return w.every(function (x) { return h.indexOf(x) >= 0; }); });
    if (!items.length) { box.innerHTML = '<div class="fn-empty">Nenhum ilustrador com essa busca.</div>'; return; }
    box.innerHTML = items.slice(0, 80).map(function (a) {
      var pc = a.total ? Math.round(a.owned / a.total * 100) : 0, ex = have.filter(function (b) { return b.filter_config && b.filter_config.artist === a.name; })[0];
      return '<div class="fn-dp-item"><span class="tx"><b>' + esc(a.name) + '</b><small>' + a.owned + ' de ' + a.total + ' cartas · ' + pc + '%</small></span>' +
        '<button type="button" class="fn-ver' + (ex ? ' is-on' : '') + '" data-act="artbinder" data-artist="' + esc(a.name) + '">' + (ex ? 'Abrir' : '+ Fichário') + '</button></div>';
    }).join('') + (items.length > 80 ? '<div class="fn-empty">Mostrando 80 de ' + items.length + '. Use a busca.</div>' : '');
  }
  async function artistBinder(name) {
    var ex = artBinders().filter(function (b) { return b.filter_config && b.filter_config.artist === name; })[0];
    if (ex) { closeSheet(); pickSet('cb:' + ex.id); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para criar fichários.'); return; }
    if (cbBusy) return; cbBusy = true;
    try {
      var saved = await cbSave({ name: '🎨 ' + name, emoji: '🎨', layout: 3, filter_config: { type: 'artist', artist: name }, card_ids: [], cover_color: '#a855f7' });
      if (!saved) { toast('Não foi possível criar. Confira a conexão e tente de novo.'); return; }
      closeSheet(); dropMultiProg(); pickSet('cb:' + saved.id);
    } finally { cbBusy = false; }
  }

  // ── Cartão de progresso (PNG para compartilhar) ──
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  async function progressCard() {
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      var t = totals(), isCardMode = getProgMode(st.set) === 'cards';
      var curGot = isCardMode ? t.cardsAny : t.got;
      var curTot = isCardMode ? t.cards : t.slots;
      var pct = curTot ? Math.round(curGot / curTot * 100) : 0;
      var sub = (isCb(st.set) || isDex(st.set)) ? (t.cards + ' cartas') : '';
      var label = isCb(st.set) || isDex(st.set) ? (cur.binder ? cur.binder.name : 'Meu fichário') : ((SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {}).label || st.set);
      var cw = 680, chh = 360, pad = 28, cv = document.createElement('canvas'); cv.width = cw; cv.height = chh;
      var ctx = cv.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, chh); g.addColorStop(0, '#141726'); g.addColorStop(1, '#0a0b10');
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, chh); ctx.textBaseline = 'top';
      ctx.fillStyle = '#ffd166'; ctx.font = "700 20px 'Bebas Neue', sans-serif"; ctx.fillText('MEU PROGRESSO — MYDECK TCG', pad, pad - 6);
      ctx.fillStyle = '#fff'; ctx.font = "700 30px 'Bebas Neue', sans-serif"; ctx.fillText(String(label).slice(0, 42), pad, pad + 34);
      var pc = pct >= 100 ? '#06d6a0' : '#ffd166'; ctx.fillStyle = pc; ctx.font = "700 96px 'Bebas Neue', sans-serif"; ctx.textAlign = 'right'; ctx.fillText(pct + '%', cw - pad, pad + 40); ctx.textAlign = 'left';
      var by = pad + 150, bw = cw - pad * 2, bh = 16;
      rrect(ctx, pad, by, bw, bh, 8); ctx.fillStyle = '#242840'; ctx.fill();
      rrect(ctx, pad, by, Math.max(bh, bw * pct / 100), bh, 8); ctx.fillStyle = pc; ctx.fill();
      ctx.fillStyle = '#c7cbe0'; ctx.font = "700 18px 'Space Mono', monospace"; ctx.fillText(curGot + '/' + curTot + (isCardMode ? ' cartas coletadas' : ' slots coletados'), pad, by + 34);
      if (sub) { ctx.fillStyle = '#118ab2'; ctx.font = "700 15px 'Space Mono', monospace"; ctx.fillText(sub.slice(0, 60), pad, by + 64); }
      ctx.fillStyle = '#565d74'; ctx.font = "14px 'Space Mono', monospace"; ctx.fillText('mydecktcg.com.br', pad, chh - pad - 14);
      var blob = await new Promise(function (r) { cv.toBlob(r, 'image/png'); }); if (!blob) throw new Error('png');
      var name = 'mydeck-progresso-' + String(st.set).replace(/[^\w-]/g, '_') + '.png';
      try { var f = new File([blob], name, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Meu progresso no MyDeck' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('Imagem salva. Mande no grupo!');
    } catch (e) { console.error(e); toast('Não foi possível gerar a imagem agora.'); }
  }

  async function dexAutoFill() {
    var b = cur.binder; if (!b || !isDex(st.set) || dexBusy) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var bid = (b && b.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var isVar = isDexVariants(st.set);
    var ids = (b.card_ids || []).slice(), added = 0, idx = dexIndex();
    cur.species.forEach(function (sp) {
      var sKey = dexSlotId(sp);
      if (cur.bySlot[sKey]) return;
      var allCands = idx[sp.dex] || [];
      var filteredCands = isVar
        ? allCands.filter(function (x) {
            var cardVar = detectCardVariantId(x.c);
            return sp.variant ? (cardVar === sp.variant) : (cardVar == null);
          })
        : allCands;
      if (!filteredCands.length) filteredCands = allCands;

      var cands = filteredCands.map(function (x) {
        var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
        return {
          set: x.set,
          c: c,
          own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, isVar); })
        };
      });
      if (!cands.length) return;
      var owned = cands.filter(function (x) { return x.own; });
      var pr = function (x) { return (typeof x.c.price === 'number' && x.c.price > 0) ? x.c.price : Infinity; };
      var pick = owned.length
        ? owned.reduce(function (m, x) { return pr(x) > pr(m) ? x : m; }, owned[0])
        : cands.reduce(function (m, x) { return pr(x) < pr(m) ? x : m; }, cands[0]);
      var ref = { set: pick.set, n: String(pick.c.n), dex: sp.dex };
      if (isVar) {
        ref.mode = 'variants';
        if (sp.variant) ref.variant = sp.variant;
      }
      ids.push(ref);
      added++;
    });
    if (!added) { toast('Nenhuma vaga vazia com carta disponível para preencher.'); return; }
    if (!confirm('Preencher ' + added + ' vaga' + (added > 1 ? 's' : '') + ' vazia' + (added > 1 ? 's' : '') + '? Em cada uma entra a carta mais valiosa que você já tem daquela ' + (isVar ? 'forma' : 'espécie') + ' ou, se não tiver nenhuma, a mais barata. As vagas que você já escolheu não mudam.')) return;
    dexBusy = true;
    try {
      var nb = Object.assign({}, b, { card_ids: ids });
      if (DEMO) {
        var di = (demoBinders || []).findIndex(function (x) { return String(x.id) === String(b.id); });
        if (di >= 0) demoBinders[di] = nb;
      } else {
        var saved = await saveCustomBinder(nb);
        if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return; }
        var ci = (customBinders || []).findIndex(function (x) { return String(x.id) === String(b.id); });
        if (ci >= 0) customBinders[ci] = nb;
      }
      closeSheet(); dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide(); toast(added + ' vaga' + (added > 1 ? 's preenchidas.' : ' preenchida.'));
    } finally { dexBusy = false; }
  }

  // ── Fichário de um Pokémon ──
  var demoPk = null, pkEdit = false, pkTarget = null, pkSpecies = false;
  function isPk(id) { return /^pk:/.test(String(id)); }
  function pkBinders() {
    if (SHARE) return [];
    if (DEMO) {
      if (!demoPk) {
        var idx = dexIndex(), list = (idx[6] || idx[25] || []).slice(0, 9), pg = Array(9).fill(null);
        list.forEach(function (x, i) { var sl = null; try { sl = getSlots(x.c, x.set)[0]; } catch (e) { } if (sl && i < 9) pg[i] = { set: x.set, n: String(x.c.n), ver: sl.ver }; });
        demoPk = [{ id: 'demopk', name: 'Charizard', emoji: '📍', layout: 3, cover_color: '#3b82f6', filter_config: { type: 'pokemon', dex: 6, name: 'Charizard' }, pages: [pg, Array(9).fill(null)], card_ids: [] }];
      }
      return demoPk;
    }
    try { return (customBinders || []).filter(function (b) { return b && cbType(b) === 'pokemon'; }); } catch (e) { return []; }
  }
  function pkBinder(setId) { var id = String(setId).replace(/^pk:/, ''); return pkBinders().filter(function (b) { return String(b.id) === id; })[0] || null; }
  function pkDims(b) { return binderDims(b.layout || 3); }
  function pkPages(b) { var n = pkDims(b); n = n.cols * n.rows; var pg = (b.pages && b.pages.length) ? b.pages : [[]]; return pg.map(function (p) { var a = (p || []).slice(); while (a.length < n) a.push(null); return a; }); }
  function pkResolve(b) {
    var memo = {}, pages = pkPages(b), cards = [], seen = {}, miss = 0, filled = 0, got = 0;
    var out = pages.map(function (pg) {
      return pg.map(function (r) {
        if (!r || !r.set) return null; filled++;
        if (!(r.set in memo)) { var m = {}; try { (SET_CARDS_MAP[r.set]() || []).forEach(function (x) { m[String(x.n)] = x; }); } catch (e) { m = null; } memo[r.set] = m; }
        var card = memo[r.set] && memo[r.set][String(r.n)]; if (!card) { miss++; return { r: r, c: null }; }
        var k = r.set + '~' + card.n, c = Object.assign({}, card, { _set: r.set, _setId: r.set, _k: k });
        if (!seen[k]) { seen[k] = c; cards.push(c); } else c = seen[k];
        if (has(keyOf('', c, r.ver))) got++;
        return { r: r, c: c };
      });
    });
    return { pages: out, cards: cards, pending: miss, filled: filled, got: got };
  }
  function loadPk() {
    var b = pkBinder(st.set); CUR = 'R$'; cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.bySlot = {}; cur.species = []; cur.pk = null;
    if (!b) { cur.d = null; cur.cards = []; return; }
    var r = pkResolve(b); cur.pk = r; cur.cards = r.cards; cur.pending = r.pending; cur.d = { label: b.name, cards: r.cards, sections: [], pk: true };
  }
  function pkProg(b) {
    var key = 'pk:' + b.id; if (progCache[key] !== undefined) return progCache[key];
    var r = pkResolve(b), out = { got: r.got, filled: r.filled, pct: r.filled ? Math.round(r.got / r.filled * 100) : 0 };
    if (r.pending) return out; return (progCache[key] = out);
  }
  function renderPkHero() {
    var b = cur.binder;
    if (!b) { $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1>Fichário de Pokémon</h1><p class="fn-hero-sub">' + (loggedIn() || DEMO ? 'Carregando…' : 'Entre no MyDeck para ver os seus fichários.') + '</p></div></div>'; $('#fn-setbtn-emoji').innerHTML = MD_ICO('pokeball', { size: 22 }); $('#fn-setbtn-code').textContent = 'Pokémon'; $('#fn-setbtn-name').textContent = 'Personalizados'; return; }
    var r = cur.pk, pages = pkPages(b), per = pages[0].length, total = pages.length * per, pct = r.filled ? Math.round(r.got / r.filled * 100) : 0, sp = (b.filter_config || {}).name;
    $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1><span class="h-ico">' + pkIco(b, 26) + '</span>' + esc(plainName(b.name) || 'Sem nome') + '</h1><p class="fn-hero-sub">Fichário de Pokémon' + (sp ? ' · ' + esc(sp) : '') + ' · ' + pages.length + ' página' + (pages.length === 1 ? '' : 's') + ' de ' + binderSizeLabel(b.layout || 3) + '</p></div><div class="fn-pct">' + pct + '<small>%</small></div></div>' +
      '<div class="fn-progress"><i style="width:' + pct + '%"></i></div><div class="fn-stats"><span><b>' + r.got + '</b>/' + r.filled + ' cartas colocadas que você tem</span><span>Vagas preenchidas <b>' + r.filled + '</b>/' + total + '</span>' + condCountsHtml({ kind: 'pk', pages: r.pages }) + '</div>' +
      (!SHARE ? '<div class="fn-hero-links"><a href="#" data-act="pkedit">' + (pkEdit ? I('check') + ' Terminar edição' : I('pencil') + ' Editar posições') + '</a><a href="#" data-act="cbedit">' + I('settings', 14) + ' Nome / excluir</a></div>' : '') +
      (pkEdit ? '<div class="fn-warn" style="margin-top:10px">Modo edição: toque numa vaga vazia para escolher a carta, ou numa carta para trocá-la ou tirá-la. Tudo é salvo na hora.</div>' : '');
    $('#fn-setbtn-emoji').innerHTML = pkIco(b, 22); $('#fn-setbtn-code').textContent = 'Pokémon'; $('#fn-setbtn-name').textContent = plainName(b.name) || 'Pokémon';
  }
  function renderPk() {
    var b = cur.binder; if (!b) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando o seu fichário…' : 'Entre no MyDeck para ver o seu fichário.') + '</div>';
    var d = pkDims(b), pages = cur.pk.pages, two = innerWidth >= 700, step = two ? 2 : 1, np = pages.length;
    if (st.bpage >= np) st.bpage = Math.max(0, np - 1); st.bpage = st.bpage - (st.bpage % step); var p0 = st.bpage;
    function page(i) {
      if (i >= np) return '<div></div>';
      var pg = pages[i];
      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + d.cols + '">' +
        pg.map(function (sl, j) {
          if (!sl) {
            return !SHARE
              ? '<button type="button" class="fn-pocket is-empty" data-act="pkslot" data-pkpage="' + i + '" data-pkslot="' + j + '" aria-label="Vaga ' + (j + 1) + ' vazia"><span class="fn-slotn">' + (j + 1) + '</span><span>+</span></button>'
              : '<div class="fn-pocket is-empty is-placeholder" aria-hidden="true"><span class="fn-slotn">' + (j + 1) + '</span></div>';
          }
          var c = sl.c;
          if (!c) return '<div class="fn-pocket is-miss"><span class="fn-slotn">' + esc(cardNumFmt({ n: sl.r.n }, sl.r.set)) + '</span></div>';
          var on = has(keyOf('', c, sl.r.ver)), kId = ck(c);
          var attrs = pkEdit
            ? 'data-act="pkslot" data-pkpage="' + i + '" data-pkslot="' + j + '"'
            : 'data-n="' + esc(kId) + '" data-ver="' + esc(sl.r.ver) + '" data-open="' + esc(kId) + '"';
          return '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" ' + attrs + ' aria-label="' + esc(i18n(c, '').name) + '">' +
            '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '">' +
            '<span class="fn-slotn">' + esc(cardNumFmt(c)) + '</span><span class="fn-slotv v-' + esc(sl.r.ver) + '">' + esc(sl.r.ver) + '</span>' +
            '<span class="fn-tick">✓</span>' + cardCondBadge('', c, sl.r.ver) + '</button>';
        }).join('') + '</div></div>';
    }
    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= np ? '–' + (p0 + 2) : '') + ' de ' + np : 'Página ' + (p0 + 1) + ' de ' + np;
    return '<div class="fn-binder-nav"><button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<span class="fn-binder-pg">' + lbl + '</span><button type="button" data-bnav="1"' + (p0 + step >= np ? ' disabled' : '') + '>Próxima ›</button>' +
      (pkEdit ? '<button type="button" class="fn-btn" data-act="pkaddpage">+ Página</button>' : '') +
      '</div><div class="fn-spread" style="--pr:' + d.rows + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }
  async function pkSavePages(pages, extra) {
    var b = cur.binder; if (!b || cbBusy) return false; cbBusy = true;
    try {
      var saved = await cbSave(Object.assign({}, b, { pages: pages }, extra || {}));
      if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return false; }
      return true;
    } finally { cbBusy = false; }
  }
  function pkRefresh() { dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide(); }
  async function pkAddPage() {
    var b = cur.binder; if (!b) return; var pages = pkPages(b), n = pages[0].length; pages.push(Array(n).fill(null));
    if (await pkSavePages(pages)) { st.bpage = pages.length - 1; pkRefresh(); }
  }
  function pkSlotTap(pg, j) {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para editar este fichário.'); return; }
    var b = cur.binder; if (!b) return; var sl = pkPages(b)[pg][j]; pkTarget = { page: pg, slot: j };
    if (!sl) { openPkPicker(); return; }
    var card = cur.pk.pages[pg][j] && cur.pk.pages[pg][j].c;
    openSheet('<p class="fn-note">' + esc(card ? i18n(card, '').name + ' · ' + cardNumFmt(card) + ' · ' + sl.ver : 'Vaga ' + (j + 1)) + '</p><div class="fn-acts">' +
      '<button type="button" class="fn-act" data-act="pkchange"><span class="em">' + I('repeat', 20) + '</span><span><b>Trocar a carta</b><small>Escolher outra carta ou versão para esta vaga</small></span></button>' +
      '<button type="button" class="fn-act" data-act="pkremove"><span class="em">' + I('x', 20) + '</span><span><b>Tirar da vaga</b><small>A vaga fica vazia (a sua marcação da carta não muda)</small></span></button>' +
      (card ? '<button type="button" class="fn-act" data-open="' + esc(ck(card)) + '"><span class="em">' + I('search', 20) + '</span><span><b>Ver / marcar a carta</b><small>Quantidade, origem e versões</small></span></button>' : '') + '</div>', 'Vaga ' + (j + 1) + ' · página ' + (pg + 1));
  }
  function openPkPicker() {
    var b = cur.binder; if (!b || !pkTarget) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var dex = (b.filter_config || {}).dex;
    if (dex == null || pkSpecies) { openPkSpecies(); return; }
    var sp = (typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL : []).filter(function (x) { return x.dex === dex; })[0];
    openSheet('<div class="fn-form"><p class="fn-note"><b>#' + dex + ' ' + esc((sp && sp.name) || (b.filter_config.name || '')) + '</b> · vaga ' + (pkTarget.slot + 1) + ' da página ' + (pkTarget.page + 1) + ' · <a href="#" data-act="pkspecies">outro Pokémon</a></p></div><div class="fn-dp" id="fn-pkp"></div>', 'Escolher a carta');
    renderPkPicker(dex);
  }
  function renderPkPicker(dex) {
    var box = $('#fn-pkp'); if (!box) return; var list = dexIndex()[dex] || [], rows = [];
    list.forEach(function (x) { var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }); slotsOf('', c).forEach(function (s) { rows.push({ c: c, ver: s.ver, own: has(keyOf('', c, s.ver)), p: priceOf('', c, s) }); }); });
    rows.sort(function (a, b) { return (b.own ? 1 : 0) - (a.own ? 1 : 0) || (a.p || 1e9) - (b.p || 1e9); });
    if (!rows.length) { box.innerHTML = '<div class="fn-empty">Ainda não há carta desse Pokémon no catálogo.</div>'; return; }
    box.innerHTML = rows.map(function (r) {
      return '<button type="button" class="fn-dp-item' + (r.own ? ' is-on' : '') + '" data-act="pkplace" data-set="' + esc(r.c._set) + '" data-cn="' + esc(r.c.n) + '" data-ver="' + esc(r.ver) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', r.c)) + '"><span class="tx"><b>' + esc(i18n(r.c, '').name) + (r.own ? ' ✓' : '') + '</b><small>' + esc(setLabelOf(r.c._set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(r.c)) + ' · ' + esc(VERSION_NAME[r.ver] || r.ver) + (r.own ? '' : ' · você ainda não tem') + '</small></span><span class="pr">' + esc(money(r.p)) + '</span></button>';
    }).join('');
  }
  function openPkSpecies() {
    pkSpecies = true;
    openSheet('<div class="fn-form"><label>Qual Pokémon?<input id="fn-pks-q" type="search" placeholder="nome ou número (ex.: Charizard, 6)" autocomplete="off"></label></div><div class="fn-dp" id="fn-pks"></div>', 'Escolher o Pokémon');
    renderPkSpecies('');
  }
  function renderPkSpecies(q) {
    var box = $('#fn-pks'); if (!box) return; var list = typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL : [], w = normTxt(q).replace(/^#/, '').split(/\s+/).filter(Boolean);
    var m = list.filter(function (sp) { var h = normTxt(sp.name + ' ' + sp.dex); return w.every(function (x) { return h.indexOf(x) >= 0; }); }).slice(0, 50);
    box.innerHTML = m.length ? m.map(function (sp) { return '<button type="button" class="fn-dp-item" data-act="pkspecpick" data-dex="' + sp.dex + '" data-name="' + esc(sp.name) + '"><span class="tx"><b>' + esc(sp.name) + '</b><small>#' + sp.dex + '</small></span></button>'; }).join('') : '<div class="fn-empty">Nenhum Pokémon encontrado.</div>';
  }
  async function pkPickSpecies(dex, name) {
    var b = cur.binder; if (!b) return; pkSpecies = false;
    if (Number((b.filter_config || {}).dex) !== Number(dex)) { var ok = await pkSavePages(pkPages(b), { filter_config: Object.assign({}, b.filter_config, { dex: dex, name: name }) }); if (!ok) return; loadCur(); renderHero(); renderSide(); }
    openPkPicker();
  }
  async function pkPlace(set, n, ver) {
    var b = cur.binder; if (!b || !pkTarget) return; var pages = pkPages(b); pages[pkTarget.page][pkTarget.slot] = { set: set, n: String(n), ver: ver };
    if (await pkSavePages(pages)) { closeSheet(); pkRefresh(); toast('Carta colocada.'); }
  }
  async function pkRemove() {
    var b = cur.binder; if (!b || !pkTarget) return; var pages = pkPages(b); pages[pkTarget.page][pkTarget.slot] = null;
    if (await pkSavePages(pages)) { closeSheet(); pkRefresh(); toast('Vaga esvaziada.'); }
  }
  function openPkNew() {
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para criar fichários.'); return; }
    var sizes = (window.BINDER_SIZES || [2, 3, 4, 5, 6]);
    openSheet('<div class="fn-form"><label>Nome do fichário<input type="text" id="fn-pk-name" maxlength="40" placeholder="Ex.: Charizard" autocomplete="off"></label>' +
      '<label>Tamanho da página<div class="fn-seg" id="fn-pk-size" role="group">' + sizes.map(function (n) { return '<button type="button" data-act="pksize" data-size="' + n + '" class="' + (n === 3 ? 'is-on' : '') + '">' + binderSizeLabel(n) + '</button>'; }).join('') + '</div></label>' +
      '<button type="button" class="fn-btn" data-act="pkcreate">Criar e escolher as cartas</button><p class="fn-note">Um fichário dedicado a um Pokémon, com cada carta na posição que você quiser, como no fichário de verdade.</p></div>', 'Fichário de Pokémon');
  }
  async function pkCreate() {
    var name = (($('#fn-pk-name') || {}).value || '').trim(); if (!name) { toast('Dê um nome ao fichário.'); return; }
    var sz = Number((($('#fn-pk-size .is-on') || {}).dataset || {}).size) || 3, d = binderDims(sz), n = d.cols * d.rows;
    if (cbBusy) return; cbBusy = true;
    try {
      var saved = await cbSave({ name: name, emoji: '📍', layout: sz, filter_config: { type: 'pokemon', dex: null, name: null }, card_ids: [], cover_color: '#3b82f6', pages: [Array(n).fill(null)] });
      if (!saved) { toast('Não foi possível criar. Confira a conexão e tente de novo.'); return; }
      closeSheet(); dropMultiProg(); pickSet('pk:' + saved.id); pkEdit = true; renderHero(); renderBody(); toast('Toque numa vaga vazia para escolher a carta.');
    } finally { cbBusy = false; }
  }

  function cbRefs() {
    return cur.cards.map(function (c) {
      var ref = { set: c._set, n: c.n };
      if (c._lang && c._lang !== 'pt') ref.lang = c._lang;
      return ref;
    });
  }

  function fixSetId() {
    if (!isCb(st.set) || cbBinder(st.set)) return; var id = st.set.slice(3);
    if (pkBinder('pk:' + id)) st.set = 'pk:' + id; else if (dexBinder('dex:' + id)) st.set = 'dex:' + id;
  }
  function isHome(id) { return String(id) === 'home'; }
  function loadCur() {
    fixSetId();
    if (isHome(st.set)) { cur.binder = null; cur.pending = 0; cur.pk = null; cur.byDex = {}; cur.bySlot = {}; cur.species = []; cur.cards = []; cur.d = { label: 'Personalizados', cards: [], sections: [], home: true }; CUR = 'R$'; return; }
    if (isDex(st.set)) { loadDex(); return; }
    if (isCb(st.set)) { loadCb(); return; }
    if (isPk(st.set)) { loadPk(); return; }
    cur.binder = null; cur.pending = 0; cur.pk = null;
    cur.d = setData(st.set);
    cur.cards = cur.d && cur.d.cards ? cur.d.cards : [];
    CUR = (effLang(st.set) === 'en' && cur.cards.some(function (c) { return c.priceUsd != null; })) ? '$' : 'R$';
    if (DEMO && !demoSet.size && cur.cards.length) {
      cur.cards.forEach(function (c) {
        var base = c.base ? 0.7 : 0.35;
        slotsOf(st.set, c).forEach(function (s) { if (window.__fnSeed() < base) demoSet.add(keyOf(st.set, c, s.ver)); });
      });
    }
  }
  var releaseStampMemo = {};
  function releaseStampOf(c) {
    var sid = setKey(sidOf(st.set, c));
    if (sid in releaseStampMemo) return releaseStampMemo[sid];
    var meta = (typeof SET_META !== 'undefined' && SET_META && SET_META[sid]) || {};
    var raw = String(meta.releaseDate || '').trim();
    var ts = 0;
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      ts = Date.parse(raw.slice(0, 10) + 'T00:00:00Z') || 0;
    } else if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) {
      var p = raw.slice(0, 10).split('/');
      ts = Date.parse(p[2] + '-' + p[1] + '-' + p[0] + 'T00:00:00Z') || 0;
    }
    return (releaseStampMemo[sid] = ts);
  }

  function applyFilters() {
    var parsed = parseCardNumberQuery(st.q);
    var list = cur.cards.filter(function (c) {
      if (st.artist && (c.artist || '') !== st.artist) return false;
      var i = i18n(c, st.set);
      var setTot = setTotalOf(sidOf(st.set, c));
      if (!matchCardSearch(parsed, (i.name || '') + ' ' + (c.name || '') + ' ' + (c.nameEn || '') + ' ' + (c.artist || '') + ' ' + (c.rare || '') + ' ' + (c.type || '') + ' ' + c.n + ' ' + (c._set || ''), c.n, setTot)) return false;
      var s = stateOf(st.set, c);
      if (st.status === 'have' && s.st === 'miss') return false;
      if (st.status === 'miss' && s.st === 'have') return false;
      if (st.status === 'fav' && !isFav(c)) return false;
      return true;
    });
    if (st.sort !== 'num') {
      list = list.slice().sort(function (a, b) {
        if (st.sort === 'price-desc') return (i18n(b, st.set).price || 0) - (i18n(a, st.set).price || 0);
        if (st.sort === 'price-asc') return (i18n(a, st.set).price || 1e9) - (i18n(b, st.set).price || 1e9);
        if (st.sort === 'rare') return rareRank(b.rare) - rareRank(a.rare) || (i18n(b, st.set).price || 0) - (i18n(a, st.set).price || 0);
        if (st.sort === 'name') return i18n(a, st.set).name.localeCompare(i18n(b, st.set).name, 'pt');
        if (st.sort === 'release-desc') return (releaseStampOf(b) - releaseStampOf(a)) || ((parseInt(a.n, 10) || 9999) - (parseInt(b.n, 10) || 9999));
        if (st.sort === 'release-asc') return (releaseStampOf(a) - releaseStampOf(b)) || ((parseInt(a.n, 10) || 9999) - (parseInt(b.n, 10) || 9999));
        return 0;
      });
    }
    cur.view = list;
  }

  // ── progresso (com cache para não recalcular 40 coleções a cada clique) ──
  var progCache = {};
  function progOf(id) {
    var mode = getProgMode(id);
    var key = setKey(id) + ':' + mode;
    if (progCache[key] !== undefined) return progCache[key];
    var d = setData(id);
    if (!d || !d.cards || !d.cards.length) return (progCache[key] = null);
    var tot = 0, got = 0, cardsAny = 0;
    d.cards.forEach(function (c) {
      var any = false;
      slotsOf(id, c).forEach(function (s) {
        tot++;
        if (has(keyOf(id, c, s.ver))) { got++; any = true; }
      });
      if (any) cardsAny++;
    });
    var num = mode === 'cards' ? cardsAny : got;
    var den = mode === 'cards' ? d.cards.length : tot;
    return (progCache[key] = { got: got, tot: tot, cards: d.cards.length, cardsAny: cardsAny, pct: den ? Math.round((num / den) * 100) : 0 });
  }
  function totals() {
    var slots = 0, got = 0, cardsAny = 0, val = 0, totVal = 0;
    cur.cards.forEach(function (c) {
      var s = stateOf(st.set, c);
      slots += s.tot; got += s.have;
      if (s.have > 0) cardsAny++;
      s.sl.forEach(function (sl) {
        var p = priceOf(st.set, c, sl);
        totVal += p;
        if (has(keyOf(st.set, c, sl.ver))) val += p;
      });
    });
    return { slots: slots, got: got, cards: cur.cards.length, cardsAny: cardsAny, val: val, totVal: totVal };
  }

  // ── grupos da gaveta ───────────────────────────────────────
  function blockTitle(k) {
    if (GROUP_NAME[k]) return GROUP_NAME[k];
    if (typeof SERIES_NAMES !== 'undefined' && SERIES_NAMES[k]) return SERIES_NAMES[k];
    if (typeof BLOCKS !== 'undefined' && BLOCKS[k] && BLOCKS[k].title) return BLOCKS[k].title;
    return k;
  }
  function catalogGroups() {
    var map = {}, order = [];
    SET_CATALOG.forEach(function (s) {
      if (isLangCopy(s.id)) return;
      var k = s.series || 'Outros';
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(s);
    });
    return order.map(function (k) { return { id: k, title: blockTitle(k), sets: map[k] }; });
  }

  // ── render: barra lateral (coleções) ───────────────────────
  function openBlocks() {
    var saved = LS.get('openBlocks', null);
    if (Array.isArray(saved)) return saved;
    var g = catalogGroups();
    return g.length ? [g[0].id] : [];
  }
  function renderSide() {
    var curKey = setKey(st.set);
    var curCat = SET_CATALOG.filter(function (s) { return s.id === curKey; })[0];
    var curBlk = curCat ? (curCat.series || 'Outros') : '';
    var opened = openBlocks();
    var html = '<div class="fn-home-slot"><button type="button" class="fn-home-btn' + (isHome(st.set) ? ' is-cur' : '') + '" data-pick="home"><span class="em">' + I('home', 18) + '</span><span>Personalizados</span></button></div>';
    html += dexTreeHtml() + cbTreeHtml() + artTreeHtml();
    html += catalogGroups().map(function (g) {
      var isOpen = opened.indexOf(g.id) >= 0 || g.id === curBlk;
      var rows = g.sets.map(function (s) {
        var p = progOf(s.id);
        var cls = 'fn-set' + (s.id === curKey ? ' is-cur' : '') + (!p ? ' is-soon' : '');
        var raw = s.label || s.id;
        var code = raw.split('—')[0].trim();
        var name = raw.split('—').slice(1).join('—').trim() || raw;
        var find = normTxt(raw + ' ' + s.id + ' ' + g.title);
        return '<button type="button" class="' + cls + '" data-pick="' + esc(s.id) + '" data-find="' + esc(find) + '">' +
          '<span class="em has-ico">' + setIco(s.id, s.emoji) + '</span>' +
          '<span class="tx"><b>' + esc(name) + '</b><small>' + (p ? esc(code) + ' · ' + p.got + '/' + p.tot + ' slots' : esc(code) + ' · em breve') + '</small>' +
          (p ? '<div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</span>' +
          (p ? '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span>' : '') +
          '</button>';
      }).join('');
      return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="' + esc(g.id) + '">' +
        '<button type="button" class="fn-blk-h" data-blk="' + esc(g.id) + '" aria-expanded="' + isOpen + '">' +
        '<span class="ch">▸</span><span class="t">' + esc(g.title) + '</span><span class="n">' + g.sets.length + '</span>' +
        '</button><div class="fn-blk-b">' + rows + '</div></section>';
    }).join('');
    $('#fn-tree').innerHTML = html;
    filterSide(($('#fn-side-q') || {}).value || '');
  }
  function filterSide(q) {
    var t = normTxt(q).trim();
    $$('#fn-tree .fn-blk').forEach(function (blk) {
      var any = false;
      $$('.fn-set', blk).forEach(function (btn) {
        var show = !t || (btn.dataset.find || '').indexOf(t) >= 0;
        btn.style.display = show ? '' : 'none';
        if (show) any = true;
      });
      blk.style.display = any ? '' : 'none';
      if (t && any) blk.classList.add('is-open');
    });
  }

  // ── render: cabeçalho da coleção + progresso ───────────────
  function renderHero() {
    if (isHome(st.set)) { renderHomeHero(); return; }
    if (isDex(st.set)) { renderDexHero(); return; }
    if (isCb(st.set)) { renderCbHero(); return; }
    if (isPk(st.set)) { renderPkHero(); return; }
    var d = cur.d;
    var cat = SET_CATALOG.filter(function (s) { return s.id === setKey(st.set); })[0] || {};
    var raw = (d && d.label) || cat.label || st.set;
    var code = raw.split('—')[0].trim();
    var title = raw.split('—').slice(1).join('—').trim() || raw;
    var t = totals();
    var isCardMode = getProgMode(st.set) === 'cards';
    var pct = isCardMode
      ? (t.cards ? Math.round((t.cardsAny / t.cards) * 100) : 0)
      : (t.slots ? Math.round((t.got / t.slots) * 100) : 0);
    var rem = isCardMode ? (t.cards - t.cardsAny) : (t.slots - t.got);
    var done = isCardMode ? (t.cards > 0 && rem <= 0) : (t.slots > 0 && rem <= 0);
    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top">' +
      '<div><h1><span class="h-ico">' + setIco(st.set, cat.emoji) + '</span>' + esc(title) + '</h1><p class="fn-hero-sub">' + esc(code) + (t.cards ? ' · ' + t.cards + ' cartas' : '') + '</p></div>' +
      '<div class="fn-hero-right">' +
        '<div class="fn-pct">' + pct + '<small>%</small></div>' +
        '<div class="fn-seg fn-seg-mini" role="group" aria-label="Base do progresso">' +
          '<button type="button" data-progmode="slots" class="' + (!isCardMode ? 'is-on' : '') + '">Slots</button>' +
          '<button type="button" data-progmode="cards" class="' + (isCardMode ? 'is-on' : '') + '">Cartas</button>' +
        '</div>' +
      '</div>' +
      '</div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
      (t.slots
        ? '<span' + (!isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.got + '</b>/' + t.slots + ' slots</span>' +
          '<span' + (isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.cardsAny + '</b>/' + t.cards + ' cartas</span>' +
          (done ? '<span><b style="color:var(--teal)">Coleção completa</b></span>' : '<span><b>' + rem + '</b> ' + (isCardMode ? (rem === 1 ? 'carta restante' : 'cartas restantes') : (rem === 1 ? 'slot restante' : 'slots restantes')) + '</span>')
        : '<span>Cartas desta coleção em breve</span>') +
      condCountsHtml({ kind: 'set', id: st.set, cards: cur.cards }) +
      '</div>';
    $('#fn-setbtn-emoji').innerHTML = setIco(st.set, cat.emoji);
    $('#fn-setbtn-code').textContent = code;
    $('#fn-setbtn-name').textContent = title;
  }

  // ── render: barra de controles (adapta à coleção) ──────────
  function renderControls() {
    if (isHome(st.set)) {
      var cbCount = cbOnlyBinders().length + pkBinders().length + dexBinders().length + artBinders().length;
      $('#fn-controls').innerHTML = '<div class="fn-home-bar"><span class="fn-count">' + cbCount + ' fichário' + (cbCount === 1 ? '' : 's') + '</span>' +
        (!SHARE ? '<div class="fn-home-acts"><button type="button" class="fn-btn" data-act="cbnew">' + I('plus', 14) + ' Novo fichário</button><button type="button" class="fn-btn is-alt" data-act="pknew">Fichário de Pokémon</button><button type="button" class="fn-btn is-alt" data-act="artists">' + I('palette', 14) + ' Artistas</button><button type="button" class="fn-btn is-alt" data-act="dexnew">' + MD_ICO('pokedex', { size: 15 }) + ' Nova Pokédex</button></div>' : '') + '</div>';
      return;
    }
    var dex = isDex(st.set), cb = isCb(st.set), pk = isPk(st.set), multi = dex || cb || pk;
    var langs = multi ? null : langsOf(st.set);
    var langBar = langs
      ? '<div class="fn-seg" role="group" aria-label="Idioma">' +
      langs.map(function (l) {
        return '<button type="button" data-lang="' + l + '" class="' + (effLang(st.set) === l ? 'is-on' : '') + '">' + l.toUpperCase() + '</button>';
      }).join('') + '</div>'
      : '';
    var colBar = st.view === 'grid'
      ? '<label class="fn-cols"><span>Colunas</span><input type="range" id="fn-cols" min="2" max="10" value="' + st.cols + '"><b id="fn-cols-v">' + st.cols + '</b></label>'
      : (st.view === 'binder'
        ? '<div class="fn-seg" role="group" aria-label="Bolsos por página">' + POCKETS.map(function (p) { return '<button type="button" data-pocket="' + p.id + '" class="' + (String(st.pocket) === p.id ? 'is-on' : '') + '">' + p.label + '</button>'; }).join('') + '</div>'
        : '');
    var artists = [];
    if (!dex) { var am = {}; cur.cards.forEach(function (c) { if (c.artist) am[c.artist] = (am[c.artist] || 0) + 1; }); artists = Object.keys(am).sort(function (a, b) { return a.localeCompare(b, 'pt'); }); }
    var artSel = artists.length > 1
      ? '<select id="fn-art" aria-label="Filtrar por ilustrador"><option value="">Todos os ilustradores (' + artists.length + ')</option>' +
      artists.map(function (a) { return '<option value="' + esc(a) + '"' + (st.artist === a ? ' selected' : '') + '>' + esc(a) + ' (' + am[a] + ')</option>'; }).join('') + '</select>' : '';
    var sortSel = (!dex && !pk)
      ? '<select id="fn-sort" aria-label="Ordenar">' +
      '<option value="num"' + (st.sort === 'num' ? ' selected' : '') + '>Ordem numérica</option>' +
      '<option value="price-desc"' + (st.sort === 'price-desc' ? ' selected' : '') + '>Maior preço</option>' +
      '<option value="price-asc"' + (st.sort === 'price-asc' ? ' selected' : '') + '>Menor preço</option>' +
      '<option value="rare"' + (st.sort === 'rare' ? ' selected' : '') + '>Raridade</option>' +
      '<option value="name"' + (st.sort === 'name' ? ' selected' : '') + '>Nome (A–Z)</option>' +
      (cb ? '<option value="release-desc"' + (st.sort === 'release-desc' ? ' selected' : '') + '>Lançamento (mais recente)</option>' +
            '<option value="release-asc"' + (st.sort === 'release-asc' ? ' selected' : '') + '>Lançamento (mais antigo)</option>' : '') + '</select>' : '';
    var tfBtn = st.view === 'table'
      ? '<button type="button" class="fn-tfocus' + (st.tableFocus ? ' is-on' : '') + '" data-act="tfocus">' + (st.tableFocus ? 'Mostrar tudo' : 'Só nome e slots') + '</button>'
      : '';
    var dexUnit = isDexVariants(st.set) ? 'formas' : 'espécies';
    var cnt = pk
      ? cur.pk.filled + ' vagas preenchidas'
      : dex
        ? dexVisible().length + ' de ' + cur.species.length + ' ' + dexUnit
        : (cur.view.length === cur.cards.length ? cur.cards.length + ' cartas' : cur.view.length + ' de ' + cur.cards.length + ' cartas');
    var actBtns = '';
    if (dex && !SHARE) actBtns += '<button type="button" class="fn-btn" data-act="dexfill">' + I('sparkles', 14) + ' Auto-preencher</button>';
    if (cb && cur.binder && cbType(cur.binder) === 'manual' && !SHARE) actBtns += '<button type="button" class="fn-btn" data-act="cbadd">' + I('plus', 14) + ' Adicionar cartas</button>';
    if (pk && !SHARE) actBtns += '<button type="button" class="fn-btn" data-act="pkedit">' + (pkEdit ? I('check', 14) + ' Concluir' : I('pencil', 14) + ' Editar posições') + '</button>';
    $('#fn-controls').innerHTML =
      '<div class="fn-row1">' +
      '<label class="fn-search"><span class="ico">' + I('search', 16) + '</span>' +
      '<input id="fn-q" type="search" value="' + esc(st.q) + '" placeholder="' + (dex ? 'Buscar Pokémon, número ou carta…' : 'Buscar por nome ou número…') + '" autocomplete="off">' +
      '<button type="button" class="clr" id="fn-q-clr" aria-label="Limpar"' + (st.q ? '' : ' hidden') + '>' + I('x', 14) + '</button></label>' +
      '<div class="fn-seg" role="group" aria-label="Filtro">' +
      [['all', 'Todas'], ['have', 'Tenho'], ['miss', 'Faltam']].concat(dex || pk ? [] : [['fav', '★']]).map(function (p) {
        return '<button type="button" data-st="' + p[0] + '" class="' + (st.status === p[0] ? 'is-on' : '') + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="fn-seg" role="group" aria-label="Visualização">' +
      (pk ? [] : [['grid', I('grid'), 'Grade'], ['binder', I('book'), 'Fichário'], ['table', I('list'), 'Lista']]).map(function (p) {
        return '<button type="button" data-view="' + p[0] + '" title="' + p[2] + '" aria-label="' + p[2] + '" class="' + (st.view === p[0] ? 'is-on' : '') + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '</div>' +
      '<div class="fn-row2">' +
      sortSel + artSel + langBar + colBar + tfBtn + actBtns +
      '<span class="fn-count">' + cnt + '</span>' +
      '</div>';
  }

  // ── render: grade / fichário / tabela ──────────────────────
  function cardHtml(c) {
    var dex = isDex(st.set);
    var s = stateOf(st.set, c);
    var i = i18n(c, st.set);
    var rr = rareCls(c.rare);
    var fav = !dex && isFav(c);
    var cls = 'fn-card is-' + s.st + (rr ? ' ' + rr : '') + (fav ? ' is-fav' : '');
    var kId = ck(c);
    var varTag = (dex && c._variant) ? ' · var' : '';
    var vers = s.sl.map(function (sl) {
      var k = keyOf(st.set, c, sl.ver);
      var on = has(k);
      var tq = on ? totalQtyOf(k) : 0;
      var qLabel = tq > 1 ? ' ×' + tq : '';
      return '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '">' + esc(sl.ver) + esc(qLabel) + '</button>';
    }).join('');
    var subLeft = dex ? esc(setLabelOf(c._set).split('—')[0].trim()) : esc(rareLabel(c.rare));
    var subRight = dex ? '' : '<span>' + esc(priceFmt(c, st.set)) + '</span>';
    return '<article class="' + cls + '" data-card="' + esc(kId) + '">' +
      '<button type="button" class="fn-img" data-open="' + esc(kId) + '" aria-label="Detalhes de ' + esc(i.name) + '">' +
      '<img loading="lazy" decoding="async" alt="' + esc(i.name) + '" src="' + esc(imgSrc(cur.d, st.set, c)) + '">' +
      (dex ? '<span class="fn-dexn">#' + c._dex + esc(varTag) + '</span>' : '') +
      '<span class="fn-tick">✓</span>' +
      cardCondBadge(st.set, c) +
      '</button>' +
      '<div class="fn-meta"><span class="fn-num">' + esc(cardNumFmt(c, st.set)) + '</span><span class="fn-name">' + esc(i.name) + '</span></div>' +
      '<div class="fn-sub"><span>' + subLeft + '</span>' + subRight + '</div>' +
      '<div class="fn-vers">' + vers + '</div>' +
      '</article>';
  }

  function renderGrid() {
    var secs = cur.d && cur.d.sections;
    if (secs && secs.length) {
      var used = new Set(), out = '';
      secs.forEach(function (sec) {
        var items = cur.view.filter(function (c) {
          if (used.has(c)) return false;
          var ok = false; try { ok = !!sec.filter(c); } catch (e) { }
          if (ok) used.add(c);
          return ok;
        });
        if (!items.length) return;
        var title = secKey(sec.lbl);
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[title]);
        var got = 0, tot = 0;
        items.forEach(function (c) { var s = stateOf(st.set, c); got += s.have; tot += s.tot; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(title) + '</h2>' +
          '<span>' + got + '/' + tot + '</span>' +
          '<i></i>' +
          '</div>';
        var gridHtml = isCollapsed
          ? ''
          : '<div class="fn-grid">' + items.map(cardHtml).join('') + '</div>';
        out += headHtml + gridHtml;
      });
      var rest = cur.view.filter(function (c) { return !used.has(c); });
      if (rest.length) {
        var restTitle = 'Outras';
        var restCollapsed = !!(st.collapsedSecs && st.collapsedSecs[restTitle]);
        out +=
          '<div class="fn-sec' + (restCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(restTitle) + '" aria-expanded="' + (!restCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (restCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + restTitle + '</h2>' +
          '<span>' + rest.length + '</span>' +
          '<i></i>' +
          '</div>' +
          (restCollapsed ? '' : '<div class="fn-grid">' + rest.map(cardHtml).join('') + '</div>');
      }
      return out;
    }
    return '<div class="fn-grid">' + cur.view.map(cardHtml).join('') + '</div>';
  }

  function binderSlots(dexVis) {
    var out = [];
    if (dexVis) { dexVis.forEach(function (x) { if (!x.c) out.push({ sp: x.sp }); else slotsOf(st.set, x.c).forEach(function (sl) { out.push({ c: x.c, sl: sl }); }); }); return out; }
    cur.view.forEach(function (c) { slotsOf(st.set, c).forEach(function (sl) { out.push({ c: c, sl: sl }); }); });
    return out;
  }

  function renderBinder(dexVis) {
    var pk = pocketCfg(), per = pk.per, two = innerWidth >= 700, step = two ? 2 : 1, slots = binderSlots(dexVis);
    var np = Math.max(1, Math.ceil(slots.length / per));
    if (st.bpage >= np) st.bpage = Math.max(0, np - 1);
    st.bpage = st.bpage - (st.bpage % step);
    var p0 = st.bpage;

    function page(i) {
      if (i >= np) return '<div></div>';
      var cells = '';
      for (var j = 0; j < per; j++) {
        var item = slots[i * per + j];
        if (!item) { cells += '<div class="fn-pocket is-empty"></div>'; continue; }
        if (!item.c) {
          var sp = item.sp;
          var pickAttrs = 'data-dexpick="' + sp.dex + '"' + (sp.variant ? ' data-dexvar="' + esc(sp.variant) + '"' : '');
          var artNum = sp.artId || sp.dex;
          var badgeLabel = '#' + sp.dex + (sp.variant ? ' · var' : '');
          cells += '<button type="button" class="fn-pocket is-miss fn-ph" ' + pickAttrs + ' aria-label="Escolher a carta de ' + esc(sp.name) + '">' + artImg(artNum) + '<span class="fn-slotn">' + esc(badgeLabel) + '</span></button>';
          continue;
        }
        var c = item.c, sl = item.sl, k = keyOf(st.set, c, sl.ver), on = has(k), kId = ck(c);
        var tq = on ? totalQtyOf(k) : 0;
        var slotNum = isDex(st.set) ? ('#' + c._dex + (c._variant ? ' · var' : '')) : cardNumFmt(c, st.set);
        cells += '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" aria-label="' + esc(i18n(c, st.set).name) + ' ' + esc(sl.ver) + '">' +
          '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, st.set, c)) + '">' +
          '<span class="fn-slotn">' + esc(slotNum) + '</span>' +
          '<span class="fn-slotv v-' + esc(sl.ver) + '">' + esc(sl.ver) + (tq > 1 ? ' ×' + tq : '') + '</span>' +
          '<span class="fn-tick">✓</span>' +
          cardCondBadge(st.set, c, sl.ver) +
          '</button>';
      }
      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + pk.cols + '">' + cells + '</div></div>';
    }

    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= np ? '–' + (p0 + 2) : '') + ' de ' + np : 'Página ' + (p0 + 1) + ' de ' + np;
    return '<div class="fn-binder-nav">' +
      '<button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<span class="fn-binder-pg">' + lbl + '</span>' +
      '<button type="button" data-bnav="1"' + (p0 + step >= np ? ' disabled' : '') + '>Próxima ›</button>' +
      '</div>' +
      '<div class="fn-spread" style="--pr:' + (per / pk.cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }

  function renderTable(dexVis) {
    var dex = isDex(st.set), rows = dexVis
      ? dexVis.slice(0, dexLimit).map(function (x) {
        if (!x.c) {
          var sp = x.sp;
          var pickAttrs = 'data-dexpick="' + sp.dex + '"' + (sp.variant ? ' data-dexvar="' + esc(sp.variant) + '"' : '');
          var badgeLabel = '#' + sp.dex + (sp.variant ? ' · var' : '');
          return '<tr class="is-miss"><td class="t-num">' + esc(badgeLabel) + '</td><td class="t-name">' + esc(sp.name) + '</td><td class="t-rare">sem carta escolhida</td><td>—</td><td class="t-vers"><button type="button" class="fn-ver" ' + pickAttrs + '>+ Escolher carta</button></td></tr>';
        }
        var c = x.c, s = stateOf(st.set, c), kId = ck(c);
        var vers = s.sl.map(function (sl) {
          var k = keyOf(st.set, c, sl.ver);
          var on = has(k);
          var tq = on ? totalQtyOf(k) : 0;
          return '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '">' + esc(sl.ver) + (tq > 1 ? ' ×' + tq : '') + '</button>';
        }).join('');
        var badgeLabel2 = '#' + c._dex + (c._variant ? ' · var' : '');
        return '<tr class="is-' + s.st + '" data-card="' + esc(kId) + '"><td class="t-num">' + esc(badgeLabel2) + '</td><td class="t-name"><a href="#" data-open="' + esc(kId) + '">' + esc(i18n(c, st.set).name) + '</a></td><td class="t-rare">' + esc(setLabelOf(c._set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(c, st.set)) + '</td><td>' + esc(priceFmt(c, st.set)) + '</td><td class="t-vers">' + vers + '</td></tr>';
      }).join('')
      : cur.view.map(function (c) {
        var s = stateOf(st.set, c);
        var i = i18n(c, st.set);
        var kId = ck(c);
        var vers = s.sl.map(function (sl) {
          var k = keyOf(st.set, c, sl.ver);
          var on = has(k);
          var tq = on ? totalQtyOf(k) : 0;
          return '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '">' + esc(sl.ver) + (tq > 1 ? ' ×' + tq : '') + '</button>';
        }).join('');
        return '<tr class="is-' + s.st + '" data-card="' + esc(kId) + '">' +
          '<td class="t-num">' + esc(cardNumFmt(c, st.set)) + '</td>' +
          '<td class="t-name"><a href="#" data-open="' + esc(kId) + '">' + esc(i.name) + '</a>' + cardCondBadge(st.set, c) + '</td>' +
          '<td class="t-rare">' + esc(rareLabel(c.rare)) + '</td>' +
          '<td>' + esc(priceFmt(c, st.set)) + '</td>' +
          '<td class="t-vers">' + vers + '</td></tr>';
      }).join('');
    var more = dexVis && dexVis.length > dexLimit ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="dexmore">Mostrar mais (' + (dexVis.length - dexLimit) + ' ' + (isDexVariants(st.set) ? 'formas' : 'espécies') + ')</button></div>' : '';
    return '<div class="fn-table-wrap"><table class="fn-table' + (st.tableFocus ? ' is-focus' : '') + '"><thead><tr><th>Nº</th><th>Carta</th><th class="t-rare">Raridade</th><th>Preço</th><th>Versões</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + more;
  }

  function renderBody() {
    var body = $('#fn-body');
    if (isHome(st.set)) { body.innerHTML = renderHome(); return; }
    if (isDex(st.set)) { body.innerHTML = renderDex(); return; }
    if (isPk(st.set)) { body.innerHTML = renderPk(); return; }
    if (!cur.cards.length) {
      if (isCb(st.set) && cur.binder) {
        var isM = cbType(cur.binder) === 'manual', isA = cbType(cur.binder) === 'artist';
        body.innerHTML = '<div class="fn-empty">' + (cur.pending ? 'Carregando as cartas…' : isM ? 'Ainda não há cartas neste fichário.<br><button type="button" class="fn-btn" data-act="cbadd">' + I('plus', 14) + ' Adicionar cartas</button>' : isA ? 'Ainda não há carta desse ilustrador no catálogo.' : 'Nenhuma carta nas suas coleções ativas para esta sugestão.') + '</div>';
        return;
      }
      body.innerHTML = '<div class="fn-empty">Esta coleção ainda não tem cartas cadastradas no catálogo.</div>';
      return;
    }
    if (!cur.view.length) {
      body.innerHTML = '<div class="fn-empty">Nenhuma carta encontrada com esse filtro.</div>';
      return;
    }
    body.innerHTML = st.view === 'table' ? renderTable() : (st.view === 'binder' ? renderBinder() : renderGrid());
  }

  // ── ações na coleção (marcar/desmarcar e ficha) ────────────
  function toast(msg) {
    var el = $('#fn-toast'); el.textContent = msg; el.classList.add('is-on');
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.remove('is-on'); }, 3000);
  }
  function setEntryByKey(key, qty, origins) {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (String(key).indexOf('mcb:') === 0) {
      var parts = String(key).split(':');
      var b = cbById(parts[1]);
      if (!b) return;
      enqueueManualEntry(b, key, qty, origins);
      return;
    }
    if (DEMO) {
      if (qty <= 0) { demoSet.delete(key); demoQty.delete(key); }
      else { demoSet.add(key); demoQty.set(key, { qty: qty, origins: origins || [] }); }
      return;
    }
    if (!loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); return; }
    if (qty <= 0) {
      if (collected.has(key)) toggleSlot(key);
    } else if (typeof saveSlot === 'function') {
      saveSlot(key, qty, origins || []);
    } else if (!collected.has(key)) {
      toggleSlot(key);
    }
  }
  function setEntry(n, ver, qty, origins) {
    var c = findCard(n); if (!c) return;
    setEntryByKey(keyOf(st.set, c, ver), qty, origins);
  }
  function toggle(n, ver) {
    var c = findCard(n); if (!c) return;
    var key = keyOf(st.set, c, ver);
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (String(key).indexOf('mcb:') === 0) {
      var onM = has(key);
      setEntryByKey(key, onM ? 0 : 1, []);
      patchOne(ck(c));
      return;
    }
    if (DEMO) {
      if (demoSet.has(key)) { demoSet.delete(key); demoQty.delete(key); }
      else { demoSet.add(key); demoQty.set(key, { qty: 1, origins: [] }); }
      patchOne(ck(c));
      return;
    }
    if (!loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); return; }
    if (isDex(st.set)) {
      var isVar = isDexVariants(st.set);
      var prefix = isVar ? 'dexv-' : 'dex-';
      var sharedKey = prefix + 'shared:' + slotKey((c._set || sidOf(st.set, c)) + ':', String(c.n), ver);
      if (!has(key) && has(sharedKey)) {
        toggleSlot(sharedKey);
        patchOne(ck(c));
        return;
      }
    }
    toggleSlot(key);
    patchOne(ck(c));
  }
  function patchOne(kId) {
    if (isDex(st.set) || isCb(st.set) || isPk(st.set)) dropMultiProg();
    if (isPk(st.set)) { cur.pk = pkResolve(cur.binder); renderHero(); renderBody(); renderSide(); return; }
    var dMode = isDex(st.set) ? (':' + getDexMode(st.set)) : '';
    delete progCache[setKey(st.set) + ':' + getProgMode(st.set) + dMode];
    renderHero();
    renderSide();
    var c = findCard(kId); if (!c) return;
    var cardEl = $('.fn-card[data-card="' + kId + '"]');
    if (cardEl) { cardEl.outerHTML = cardHtml(c); return; }
    var rowEl = $('.fn-table tr[data-card="' + kId + '"]');
    if (rowEl) { renderBody(); return; }
    $$('.fn-pocket[data-n="' + kId + '"]').forEach(function (b) {
      var ver = b.dataset.ver;
      var k = keyOf(st.set, c, ver);
      var on = has(k);
      var tq = on ? totalQtyOf(k) : 0;
      b.classList.toggle('is-have', on);
      b.classList.toggle('is-miss', !on);
      var vBadge = b.querySelector('.fn-slotv');
      if (vBadge) vBadge.textContent = ver + (tq > 1 ? ' ×' + tq : '');
      var oldCond = b.querySelector('.fn-conds');
      if (oldCond) oldCond.remove();
      var newCond = cardCondBadge(st.set, c, ver);
      if (newCond) b.insertAdjacentHTML('beforeend', newCond);
    });
  }

  // ── ficha da carta ─────────────────────────────────────────
  var ORIGINS = ['Booster', 'Troca', 'Compra avulsa', 'Promo', 'Lote'];
  function openSheet(html, title, after) {
    $('#fn-sheet-title').textContent = title || 'Detalhes';
    $('#fn-sheet-body').innerHTML = html;
    var ov = $('#fn-overlay');
    var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.remove('fn-sheet-wide');
    if (after) after(ov);
    ov.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    $('#fn-overlay').hidden = true;
    document.body.style.overflow = '';
  }
  function openCard(n) {
    var c = findCard(n); if (!c) return;
    var kId = ck(c);
    var dex = isDex(st.set), pk = isPk(st.set), i = i18n(c, st.set), s = stateOf(st.set, c), sid = sidOf(st.set, c);
    var isManualCb = !!activeManualBinder(st.set);
    var setMeta = SET_CATALOG.filter(function (x) { return x.id === sid; })[0];
    var fav = !dex && isFav(c);
    var vers = s.sl.map(function (sl) {
      var key = keyOf(st.set, c, sl.ver);
      var e = entryOf(key), on = e.qty > 0;
      var meta = parseOriginsMeta(e.origins);
      var curCond = meta.cond;
      var lots = meta.lots;
      var totalQty = on ? (e.qty + lots.reduce(function (acc, l) { return acc + l.qty; }, 0)) : 0;

      var condSelectHtml =
        '<label class="fn-cond-field">' +
          '<span class="fn-cond-lbl">Qualidade:</span>' +
          '<select class="fn-cond-sel" data-act="cond" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '">' +
            '<option value=""' + (!curCond ? ' selected' : '') + '>Sem qualidade</option>' +
            CARD_CONDITIONS.map(function (q) {
              return '<option value="' + esc(q.code) + '"' + (curCond === q.code ? ' selected' : '') + '>' + esc(q.code + ' — ' + q.label) + '</option>';
            }).join('') +
          '</select>' +
        '</label>';

      var chips = ORIGINS.map(function (o) {
        var a = meta.plain.indexOf(o) >= 0;
        return '<button type="button" class="fn-chip' + (a ? ' is-on' : '') + '" data-act="orig" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-orig="' + esc(o) + '">' + esc(o) + '</button>';
      }).join('');

      var lotsHtml = lots.map(function (l, idx) {
        var lChips = ORIGINS.map(function (o) {
          var a = (l.origins || []).indexOf(o) >= 0;
          return '<button type="button" class="fn-chip' + (a ? ' is-on' : '') + '" data-act="lotorig" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-lot="' + idx + '" data-orig="' + esc(o) + '">' + esc(o) + '</button>';
        }).join('');

        return '<div class="fn-lot">' +
          '<div class="fn-lot-top">' +
            '<span class="fn-lot-tag">Lote extra #' + (idx + 2) + '</span>' +
            '<div class="fn-qty">' +
              '<button type="button" data-act="lotqty" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-lot="' + idx + '" data-d="-1" aria-label="Diminuir lote">−</button>' +
              '<b>' + l.qty + '</b>' +
              '<button type="button" data-act="lotqty" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-lot="' + idx + '" data-d="1" aria-label="Aumentar lote">+</button>' +
            '</div>' +
            '<button type="button" class="fn-lot-del" data-act="lotdel" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-lot="' + idx + '" title="Remover lote" aria-label="Remover lote">' + I('trash', 13) + '</button>' +
          '</div>' +
          '<label class="fn-cond-field">' +
            '<span class="fn-cond-lbl">Qualidade:</span>' +
            '<select class="fn-cond-sel" data-act="lotcond" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-lot="' + idx + '">' +
              '<option value=""' + (!l.cond ? ' selected' : '') + '>Sem qualidade</option>' +
              CARD_CONDITIONS.map(function (q) {
                return '<option value="' + esc(q.code) + '"' + (l.cond === q.code ? ' selected' : '') + '>' + esc(q.code + ' — ' + q.label) + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<div class="fn-chips">' + lChips + '</div>' +
        '</div>';
      }).join('');

      var dexHint = (dex && !on)
        ? '<p class="fn-note" style="margin-top:8px">Contagem exclusiva da Pokédex: marcar aqui não altera suas coleções principais.</p>'
        : '';
      var manualHint = (isManualCb && !on)
        ? '<p class="fn-note" style="margin-top:8px">Contagem exclusiva deste fichário: marcar aqui não altera suas coleções principais.</p>'
        : '';

      return '<div class="fn-vrow' + (on ? ' is-on' : '') + '">' +
        '<div class="fn-vrow-top">' +
        '<div><b>' + esc(VERSION_NAME[sl.ver] || sl.ver) + '</b> <small style="color:var(--muted)">(' + esc(sl.ver) + ')' + (totalQty > 1 ? ' · total: ' + totalQty + ' cópias' : '') + '</small></div>' +
        '<span>' + esc(money(priceOf(st.set, c, sl))) + '</span>' +
        '<div class="fn-qty">' +
        '<button type="button" data-act="qty" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-d="-1" aria-label="Diminuir">−</button>' +
        '<b>' + e.qty + '</b>' +
        '<button type="button" data-act="qty" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '" data-d="1" aria-label="Aumentar">+</button>' +
        '</div></div>' +
        dexHint +
        manualHint +
        (on ? condSelectHtml + '<div class="fn-chips">' + chips + '</div>' + lotsHtml +
          '<button type="button" class="fn-lot-add" data-act="lotadd" data-n="' + esc(kId) + '" data-ver="' + esc(sl.ver) + '">' + I('plus', 13) + ' Adicionar lote com outra qualidade / origem</button>'
          : '') +
        '</div>';
    }).join('');
    var dext = dex ? ('<div class="fn-dex-tools"><button type="button" class="fn-btn" data-dexpick="' + c._dex + '"' + (c._variant ? ' data-dexvar="' + esc(c._variant) + '"' : '') + '>' + I('repeat', 14) + ' Trocar a carta desta vaga</button>' +
      '<button type="button" class="fn-btn is-alt" data-act="dexclear" data-dex="' + c._dex + '"' + (c._variant ? ' data-dexvar="' + esc(c._variant) + '"' : '') + '>' + I('trash', 14) + ' Deixar vaga vazia</button></div>') : '';
    var cbt = (!dex && !pk && !SHARE) ? '<div class="fn-dex-tools"><button type="button" class="fn-btn' + (fav ? '' : ' is-alt') + '" data-act="fav" data-n="' + esc(kId) + '">' + I(fav ? 'star-filled' : 'star', 14) + (fav ? ' Nos Favoritos' : ' Favoritar') + '</button>' +
      '<button type="button" class="fn-btn is-alt" data-act="cbmember" data-n="' + esc(kId) + '">' + I('folder', 14) + ' Guardar em fichário</button></div>' : '';
    var artLink = c.artist ? '<a href="#" data-artist="' + esc(c.artist) + '">' + esc(c.artist) + '</a>' : '—';
    var dexLabel = c._dex ? ('#' + c._dex + (c._variant ? ' (' + c._variant + ')' : '')) : '—';
    var rows = [
      (dex || pk || isCb(st.set)) && setMeta ? ['Coleção', esc(setMeta.label)] : null,
      c._lang && c._lang !== 'pt' ? ['Idioma', esc(LANG_LABELS[c._lang] || c._lang.toUpperCase())] : null,
      ['Número', esc(cardNumFmt(c, st.set))],
      ['Raridade', esc(rareLabel(c.rare) || '—')],
      ['Tipo', esc(c.type || '—')],
      ['Ilustrador', artLink],
      c._dex ? ['Pokédex', esc(dexLabel)] : null
    ].filter(Boolean);
    var html =
      '<div class="fn-detail">' +
      '<img src="' + esc(imgRaw(cur.d, st.set, c)) + '" alt="' + esc(i.name) + '">' +
      '<div>' +
      '<h3>' + esc(i.name) + '</h3>' +
      (c.nameEn && c.nameEn !== i.name ? '<div class="sub">' + esc(c.nameEn) + '</div>' : '') +
      '<dl class="fn-dl">' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>' +
      '</div>' +
      '</div>' +
      '<div class="fn-vlist">' + vers + '</div>' + dext + cbt;
    openSheet(html, i.name);
  }
  function stepQty(n, ver, d) {
    var c = findCard(n); if (!c) return;
    var key = keyOf(st.set, c, ver);
    var e = entryOf(key);
    var meta = parseOriginsMeta(e.origins);
    var q = Math.max(0, (e.qty || 0) + d);
    var nextOrigins = q <= 0 ? [] : buildOriginsMeta(meta.plain, meta.cond, meta.lots);
    setEntry(n, ver, q, nextOrigins);
    patchOne(ck(c));
    openCard(ck(c));
  }
  function toggleOrig(n, ver, orig) {
    var c = findCard(n); if (!c) return;
    var key = keyOf(st.set, c, ver);
    var e = entryOf(key); if (e.qty <= 0) return;
    var meta = parseOriginsMeta(e.origins);
    var o = meta.plain.slice(), ix = o.indexOf(orig);
    if (ix >= 0) o.splice(ix, 1); else o.push(orig);
    setEntry(n, ver, e.qty, buildOriginsMeta(o, meta.cond, meta.lots));
    openCard(ck(c));
  }
  function addLot(n, ver) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var e = entryOf(key); if (e.qty <= 0) return;
    var lots = lotsOf(key).slice();
    lots.push({ qty: 1, cond: '', origins: [] });
    saveLots(key, lots);
    patchOne(ck(c));
    openCard(ck(c));
  }
  function stepLotQty(n, ver, lotIdx, d) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var lots = lotsOf(key).slice();
    if (!lots[lotIdx]) return;
    var nq = (lots[lotIdx].qty || 1) + d;
    if (nq <= 0) lots.splice(lotIdx, 1);
    else lots[lotIdx].qty = nq;
    saveLots(key, lots);
    patchOne(ck(c));
    openCard(ck(c));
  }
  function delLot(n, ver, lotIdx) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var lots = lotsOf(key).slice();
    if (!lots[lotIdx]) return;
    lots.splice(lotIdx, 1);
    saveLots(key, lots);
    patchOne(ck(c));
    openCard(ck(c));
  }
  function setLotCond(n, ver, lotIdx, code) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var lots = lotsOf(key).slice();
    if (!lots[lotIdx]) return;
    lots[lotIdx].cond = isValidCond(code) ? code : '';
    saveLots(key, lots);
    patchOne(ck(c));
  }
  function toggleLotOrig(n, ver, lotIdx, orig) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    var lots = lotsOf(key).slice();
    if (!lots[lotIdx]) return;
    var o = (lots[lotIdx].origins || []).slice();
    var ix = o.indexOf(orig);
    if (ix >= 0) o.splice(ix, 1); else o.push(orig);
    lots[lotIdx].origins = o;
    saveLots(key, lots);
    openCard(ck(c));
  }

  // ── lista para WhatsApp ────────────────────────────────────
  function filterLabel() {
    var p = [];
    if (st.status === 'miss') p.push('Faltantes');
    else if (st.status === 'have') p.push('Coletadas');
    else if (st.status === 'fav') p.push('Favoritas');
    else p.push('Todas');
    if (st.artist) p.push('Ilustrador: ' + st.artist);
    if (st.q.trim()) p.push('Busca: "' + st.q.trim() + '"');
    return p.join(' · ');
  }
  function listText() {
    if (isDex(st.set)) return dexListText();
    if (isPk(st.set)) {
      var b = cur.binder, r = cur.pk, rows = [], got = 0, tot = 0;
      r.pages.forEach(function (pg, pi) { pg.forEach(function (sl, si) { if (!sl || !sl.c) return; tot++; var on = has(keyOf('', sl.c, sl.r.ver)); if (on) got++; rows.push((on ? '✅' : '❌') + ' P' + (pi + 1) + '·' + (si + 1) + ' *' + cardNumFmt(sl.c) + '* ' + i18n(sl.c, '').name + ' _(' + sl.r.ver + ')_'); }); });
      return '🎩✨ *' + (b ? plainName(b.name) : 'Fichário') + '* ✨🎩\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 Posições: *' + got + '/' + tot + '*';
    }
    var raw = (cur.d && cur.d.label) || st.set;
    var got = 0, tot = 0;
    var rows = cur.view.map(function (c) {
      var s = stateOf(st.set, c); tot += s.tot; got += s.have;
      var i = i18n(c, st.set);
      var icon = s.st === 'have' ? '✅' : s.st === 'part' ? '🟨' : '❌';
      var vers = s.sl.map(function (sl) { return (has(keyOf(st.set, c, sl.ver)) ? '✓' : '·') + sl.ver; }).join(' ');
      return icon + ' *' + cardNumFmt(c, st.set) + '* ' + i.name + ' _(' + vers + ')_';
    });
    return '🎩✨ *' + raw + '* ✨🎩\n' + filterLabel() + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' +
      rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 Slots: *' + got + '/' + tot + '*';
  }
  function openList() {
    if (isHome(st.set)) { toast('Abra uma coleção ou um fichário primeiro.'); return; }
    var txt = listText();
    var share = (loggedIn() || DEMO) && (cur.cards.length || isDex(st.set)) && !SHARE;
    var html =
      '<div class="fn-list-acts">' +
      '<button type="button" class="fn-btn" data-act="copy">' + I('copy') + ' Copiar</button>' +
      '<button type="button" class="fn-btn is-alt" data-act="wa">' + I('share') + ' WhatsApp</button>' +
      '<button type="button" class="fn-btn is-alt" data-act="card">' + I('image') + ' Cartão PNG</button>' +
      (share ? '<button type="button" class="fn-btn is-alt" data-act="share">' + I('link') + ' Link da coleção</button>' : '') +
      '</div>' +
      '<div id="fn-share-box"></div>' +
      '<textarea class="fn-list-box" id="fn-list-txt" readonly>' + esc(txt) + '</textarea>';
    openSheet(html, 'Lista & compartilhar');
  }
  async function makeShareLink() {
    var box = $('#fn-share-box');
    if (DEMO) {
      var u = location.origin + location.pathname + '?demo';
      box.innerHTML = '<div class="fn-share"><p class="fn-note">No modo demonstração o link abre esta coleção de exemplo.</p><input type="text" readonly value="' + esc(u) + '" onclick="this.select()"></div>';
      return;
    }
    if (typeof sbClient === 'undefined' || !loggedIn()) { toast('Entre no MyDeck para gerar um link.'); return; }
    box.innerHTML = '<p class="fn-note">Gerando link…</p>';
    try {
      var user = uid(), meta = {};
      try { meta = (await sbClient.auth.getUser()).data.user.user_metadata || {}; } catch (e) { }
      var ex = await sbClient.from('shared_collections').select('id').eq('user_id', user).limit(1);
      var sid = ex.data && ex.data[0] && ex.data[0].id;
      if (!sid) {
        var ins = await sbClient.from('shared_collections').insert({ user_id: user, display_name: meta.full_name || meta.name || 'Colecionador' }).select('id').single();
        if (ins.error) throw ins.error;
        sid = ins.data.id;
      }
      var cb = isCb(st.set) ? cbBinder(st.set) : null;
      var dex = isDex(st.set) ? dexBinder(st.set) : null;
      var pk = isPk(st.set) ? pkBinder(st.set) : null;
      var setId = pk ? 'custom_' + pk.id : cb ? 'custom_' + cb.id : dex ? 'custom_' + dex.id : st.set;
      var base = location.origin + location.pathname.replace(/[^/]*$/, '') + 'shared.html?id=' + encodeURIComponent(sid) + '&set=' + encodeURIComponent(setId);
      if (pk) {
        var refs = [];
        pkPages(pk).forEach(function (pg, pi) { pg.forEach(function (sl, si) { if (sl && sl.set) refs.push({ set: sl.set, n: sl.n, ver: sl.ver, page: pi, slot: si }); }); });
        refs.push({ _pk_meta: true, layout: pk.layout || 3, pagesCount: pkPages(pk).length, dex: (pk.filter_config || {}).dex || null, pkName: (pk.filter_config || {}).name || null });
        var upP = await sbClient.from('shared_binders').upsert({ id: pk.id, share_id: sid, user_id: user, name: pk.name, emoji: pk.emoji || '📍', cover_color: pk.cover_color || '#3b82f6', card_ids: refs }, { onConflict: 'id' });
        if (upP.error) throw upP.error;
      } else if (cb) {
        var isManual = isManualStandaloneBinder(cb);
        var refsToShare = cbRefs().map(function (r) {
          var copy = Object.assign({}, r);
          if (isManual) {
            var k = 'mcb:' + String(cb.id) + ':' + slotKey(r.set + ':', String(r.n), 'N');
            var map = manualMapOf(cb);
            var ownedVers = Object.keys(map).filter(function (mk) {
              return mk.indexOf('mcb:' + String(cb.id) + ':' + r.set + ':' + String(r.n) + ':') === 0;
            }).map(function (mk) {
              return mk.split(':').pop();
            });
            if (ownedVers.length) copy.owned = ownedVers;
          }
          return copy;
        });
        var upC = await sbClient.from('shared_binders').upsert({ id: cb.id, share_id: sid, user_id: user, name: cb.name, emoji: cb.emoji || '📚', cover_color: cb.cover_color || '#a855f7', card_ids: refsToShare }, { onConflict: 'id' });
        if (upC.error) throw upC.error;
      } else if (dex) {
        var up = await sbClient.from('shared_binders').upsert({ id: dex.id, share_id: sid, user_id: user, name: dex.name, emoji: dex.emoji || '🌐', cover_color: dex.cover_color || '#118ab2', card_ids: dexShareRefs() }, { onConflict: 'id' });
        if (up.error) throw up.error;
      }
      box.innerHTML = '<div class="fn-share"><p class="fn-note">Qualquer pessoa com este link vê o progresso atual' + (dex || cb || pk ? ' deste fichário.' : ' desta coleção.') + '</p>' +
        '<input type="text" id="fn-share-url" readonly value="' + esc(base) + '" onclick="this.select()">' +
        '<button type="button" class="fn-btn" data-act="copyurl">' + I('copy') + ' Copiar link</button></div>';
    } catch (e) { console.error(e); box.innerHTML = '<p class="fn-note">Não foi possível gerar o link agora. Confira a conexão e tente de novo.</p>'; }
  }

  // ── aplicar preferências de layout e navegar ───────────────
  function applyLayout() {
    var app = $('#fn-app');
    app.style.setProperty('--cols', st.cols);
    app.classList.toggle('is-focus', st.focus);
    app.classList.toggle('is-side-collapsed', !!st.sideCollapsed);
    document.body.classList.toggle('fn-is-focus', st.focus);
    var sideBtn = $('#fn-side-collapse');
    if (sideBtn) {
      sideBtn.setAttribute('aria-label', st.sideCollapsed ? 'Expandir coleções' : 'Recolher coleções');
      sideBtn.title = st.sideCollapsed ? 'Expandir coleções' : 'Recolher coleções';
      sideBtn.innerHTML = I(st.sideCollapsed ? 'chevron-right' : 'chevron-left', 14);
    }
    var fb = $('#fn-focus');
    fb.setAttribute('aria-pressed', st.focus);
    fb.innerHTML = I('eye') + '<span>' + (st.focus ? 'Mostrar topo' : 'Modo foco') + '</span>';
  }
  function pickSet(id) {
    if (REGION[st.lang] && FAMILY.indexOf(id) >= 0) id = REGION[st.lang];
    st.set = id; st.q = ''; st.status = 'all'; st.artist = ''; st.bpage = 0; dexLimit = 300; pkEdit = false;
    try { history.replaceState(null, '', '#' + id); } catch (e) { }
    closeSide();
    loadCur(); renderHero(); renderControls(); applyFilters(); renderBody(); renderSide();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function openSide() { $('#fn-side').classList.add('is-open'); $('#fn-scrim').classList.add('is-on'); document.body.style.overflow = 'hidden'; }
  function closeSide() { $('#fn-side').classList.remove('is-open'); $('#fn-scrim').classList.remove('is-on'); document.body.style.overflow = ''; }

  function toggleSideCollapse() {
    st.sideCollapsed = !st.sideCollapsed;
    LS.set('sideCollapsed', st.sideCollapsed);
    applyLayout();
  }

  // ── eventos ────────────────────────────────────────────────
  function bindEvents() {
    var top = $('#fn-top'), side = $('#fn-side'), scrim = $('#fn-scrim'), ov = $('#fn-overlay');
    if (top) top.addEventListener('click', function (e) {
      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      if (actEl.dataset.act === 'home') {
        e.preventDefault();
        pickSet('home');
      }
    });
    if (side) side.addEventListener('click', function (e) {
      var colBtn = e.target.closest('#fn-side-collapse');
      if (colBtn) { toggleSideCollapse(); return; }
      var blk = e.target.closest('[data-blk]');
      if (blk) {
        var sec = blk.closest('.fn-blk'), id = blk.dataset.blk;
        var open = sec.classList.toggle('is-open');
        blk.setAttribute('aria-expanded', open);
        var arr = openBlocks().filter(function (x) { return x !== id; });
        if (open) arr.push(id);
        LS.set('openBlocks', arr);
        return;
      }
      var act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'dexnew') { openDexNew(); return; }
      if (act && act.dataset.act === 'dexcreate') { dexCreate(act.dataset.kind); return; }
      if (act && act.dataset.act === 'cbnew') { openCbNew(); return; }
      if (act && act.dataset.act === 'pknew') { openPkNew(); return; }
      if (act && act.dataset.act === 'artists') { openArtists(); return; }
      var set = e.target.closest('[data-pick]');
      if (set && !set.classList.contains('is-soon')) pickSet(set.dataset.pick);
    });
    var sideQ = $('#fn-side-q');
    if (sideQ) sideQ.addEventListener('input', function (e) { filterSide(e.target.value); });

    var setBtn = $('#fn-setbtn'), sideX = $('#fn-side-x'), focusBtn = $('#fn-focus'), listBtn = $('#fn-list');
    if (setBtn) setBtn.addEventListener('click', openSide);
    if (sideX) sideX.addEventListener('click', closeSide);
    if (scrim) scrim.addEventListener('click', closeSide);
    if (focusBtn) focusBtn.addEventListener('click', function () { st.focus = !st.focus; applyLayout(); });
    if (listBtn) listBtn.addEventListener('click', openList);

    var heroEl = $('#fn-hero');
    if (heroEl) heroEl.addEventListener('click', function (e) {
      var pmBtn = e.target.closest('[data-progmode]');
      if (pmBtn) {
        var nextMode = pmBtn.dataset.progmode === 'cards' ? 'cards' : 'slots';
        if (getProgMode(st.set) !== nextMode) {
          setProgMode(st.set, nextMode);
          renderHero();
          renderSide();
        }
        return;
      }
      var dmBtn = e.target.closest('[data-dexmode]');
      if (dmBtn) {
        var nextDexMode = dmBtn.dataset.dexmode === 'variants' ? 'variants' : 'standard';
        if (getDexMode(st.set) !== nextDexMode) {
          setDexMode(st.set, nextDexMode);
          dexLimit = 300;
          st.bpage = 0;
          loadCur();
          renderHero();
          renderControls();
          renderBody();
          renderSide();
        }
        return;
      }
      var a = e.target.closest('[data-act]'); if (!a) return; e.preventDefault();
      if (a.dataset.act === 'cbedit') openCbEdit();
      if (a.dataset.act === 'cbadd') openCbAdd();
      if (a.dataset.act === 'pkedit') { pkEdit = !pkEdit; renderHero(); renderControls(); renderBody(); }
    });

    var ctrl = $('#fn-controls');
    if (ctrl) {
      ctrl.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.id === 'fn-q-clr') { st.q = ''; $('#fn-q').value = ''; b.hidden = true; st.bpage = 0; applyFilters(); renderControls(); renderBody(); return; }
        if (b.dataset.st) { st.status = b.dataset.st; st.bpage = 0; applyFilters(); renderControls(); renderBody(); return; }
        if (b.dataset.view) { st.view = b.dataset.view; LS.set('view', st.view); st.bpage = 0; renderControls(); renderBody(); return; }
        if (b.dataset.pocket) { st.pocket = b.dataset.pocket; LS.set('pocket', st.pocket); st.bpage = 0; renderControls(); renderBody(); return; }
        if (b.dataset.act === 'tfocus') { st.tableFocus = !st.tableFocus; LS.set('tableFocus', st.tableFocus); renderControls(); renderBody(); return; }
        if (b.dataset.act === 'dexfill') { dexAutoFill(); return; }
        if (b.dataset.act === 'cbadd') { openCbAdd(); return; }
        if (b.dataset.act === 'cbnew') { openCbNew(); return; }
        if (b.dataset.act === 'pknew') { openPkNew(); return; }
        if (b.dataset.act === 'dexnew') { openDexNew(); return; }
        if (b.dataset.act === 'artists') { openArtists(); return; }
        if (b.dataset.act === 'pkedit') { pkEdit = !pkEdit; renderHero(); renderControls(); renderBody(); return; }
        if (b.dataset.lang) {
          st.lang = b.dataset.lang; LS.set('lang', st.lang);
          if (FAMILY.indexOf(st.set) >= 0 && REGION[st.lang] && REGION[st.lang] !== st.set) { pickSet(REGION[st.lang]); return; }
          progCache = {}; loadCur(); renderHero(); renderControls(); applyFilters(); renderBody(); renderSide();
        }
      });
      ctrl.addEventListener('input', function (e) {
        if (e.target.id === 'fn-q') { st.q = e.target.value; $('#fn-q-clr').hidden = !st.q; st.bpage = 0; applyFilters(); renderBody(); $('.fn-count').textContent = isDex(st.set) ? dexVisible().length + ' de ' + cur.species.length + ' ' + (isDexVariants(st.set) ? 'formas' : 'espécies') : cur.view.length + ' de ' + cur.cards.length + ' cartas'; }
        if (e.target.id === 'fn-cols') { st.cols = Number(e.target.value); $('#fn-cols-v').textContent = st.cols; LS.set('cols', st.cols); applyLayout(); }
      });
      ctrl.addEventListener('change', function (e) {
        if (e.target.id === 'fn-sort') { st.sort = e.target.value; st.bpage = 0; applyFilters(); renderBody(); }
        if (e.target.id === 'fn-art') { st.artist = e.target.value; st.bpage = 0; applyFilters(); renderControls(); renderBody(); }
      });
    }

    var body = $('#fn-body');
    if (body) {
      body.addEventListener('click', function (e) {
        var secH = e.target.closest('[data-sec-toggle]');
        if (secH) {
          var sName = secH.dataset.secToggle;
          st.collapsedSecs = st.collapsedSecs || {};
          st.collapsedSecs[sName] = !st.collapsedSecs[sName];
          renderBody();
          return;
        }
        var bnav = e.target.closest('[data-bnav]');
        if (bnav) { var step = innerWidth >= 700 ? 2 : 1; st.bpage = Math.max(0, st.bpage + Number(bnav.dataset.bnav) * step); renderBody(); return; }
        var pk = e.target.closest('[data-pick]'); if (pk) { pickSet(pk.dataset.pick); return; }
        var act = e.target.closest('[data-act]');
        if (act && act.dataset.act === 'dexmore') { dexLimit += 300; renderBody(); return; }
        if (act && act.dataset.act === 'dexnew') { openDexNew(); return; }
        if (act && act.dataset.act === 'artists') { openArtists(); return; }
        if (act && act.dataset.act === 'pkaddpage') { pkAddPage(); return; }
        if (act && act.dataset.act === 'pkslot') { pkSlotTap(Number(act.dataset.pkpage), Number(act.dataset.pkslot)); return; }
        var dp = e.target.closest('[data-dexpick]'); if (dp) { openDexPicker(Number(dp.dataset.dexpick), dp.dataset.dexvar || null); return; }
        var ver = e.target.closest('[data-ver]'); if (ver) { toggle(ver.dataset.n, ver.dataset.ver); return; }
        var op = e.target.closest('[data-open]'); if (op) { e.preventDefault(); openCard(op.dataset.open); return; }
        var card = e.target.closest('.fn-card'); if (card && !e.target.closest('button,a')) openCard(card.dataset.card);
      });
      body.addEventListener('change', function (e) {
        if (e.target.id === 'fn-home-sort') {
          st.homeSort = e.target.value;
          LS.set('homeSort', st.homeSort);
          renderBody();
        }
      });
      body.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var secH = e.target.closest('[data-sec-toggle]');
        if (secH) {
          e.preventDefault();
          var sName = secH.dataset.secToggle;
          st.collapsedSecs = st.collapsedSecs || {};
          st.collapsedSecs[sName] = !st.collapsedSecs[sName];
          renderBody();
        }
      });
    }

    if (ov) {
      ov.addEventListener('click', function (e) {
        if (e.target.id === 'fn-overlay' || e.target.closest('[data-close]')) { closeSheet(); return; }
        var ar = e.target.closest('[data-artist]');
        if (ar) { e.preventDefault(); closeSheet(); st.artist = ar.dataset.artist; st.bpage = 0; applyFilters(); renderControls(); renderBody(); return; }
        var dp = e.target.closest('[data-dexpick]');
        if (dp) { openDexPicker(Number(dp.dataset.dexpick), dp.dataset.dexvar || null); return; }
        var op = e.target.closest('[data-open]');
        if (op) { openCard(op.dataset.open); return; }
        var a = e.target.closest('[data-act]'); if (!a) return;
        var act = a.dataset.act;
        if (act === 'dexcreate') dexCreate(a.dataset.kind);
        if (act === 'dexaskdelete') askDexDelete(a.dataset.bid);
        if (act === 'dexdelete') dexDelete(a.dataset.bid);
        if (act === 'dexchoose') dexAssign(Number(a.dataset.dex), a.dataset.dset, a.dataset.dn, a.dataset.dexvar || null);
        if (act === 'dexclear') dexAssign(Number(a.dataset.dex), null, null, a.dataset.dexvar || null);
        if (act === 'fav') toggleFav(a.dataset.n);
        if (act === 'cbmember') openCbMember(a.dataset.n);
        if (act === 'cbtoggle') cbToggleFromSheet(a.dataset.bid, a.dataset.n);
        if (act === 'cbnew') openCbNew(a.dataset.withn);
        if (act === 'cbcreate') cbCreate(a.dataset.withn);
        if (act === 'cbpreset') cbPreset(a.dataset.key);
        if (act === 'cbsave') cbSaveEdit();
        if (act === 'cbaskdelete') askCbDelete();
        if (act === 'cbdelete') cbDelete();
        if (act === 'cbdexpick') setCbIconDex(a.dataset.dex);
        if (act === 'cbdexclear') setCbIconDex(0);
        if (act === 'cbcolorreset') {
          var c1Input = $('#fn-cb-color');
          var c2Input = $('#fn-cb-color-2');
          var c1Hex = $('#fn-cb-color-hex');
          var c2Hex = $('#fn-cb-color-2-hex');
          if (c1Input) c1Input.value = '#a855f7';
          if (c2Input) c2Input.value = '#06d6a0';
          if (c1Hex) c1Hex.value = '#a855f7';
          if (c2Hex) c2Hex.value = '#06d6a0';
          a.dataset.reset = '1';
          toast('Cores redefinidas para o padrão.');
        }
        if (act === 'cbadd') openCbAdd();
        if (act === 'cbaddlang') {
          cbAddLang = a.dataset.lang || 'pt';
          cbAddLimit = 60;
          $$('#fn-cp-lang button').forEach(function (btn) {
            btn.classList.toggle('is-on', btn === a);
          });
          renderCbAdd((($('#fn-cp-q') || {}).value || ''));
        }
        if (act === 'cbaddmore') { cbAddLimit += 60; renderCbAdd((($('#fn-cp-q') || {}).value || '')); }
        if (act === 'cbbatch') openCbBatchAdd(a.dataset.bid);
        if (act === 'cbbatchrun') runCbBatchAdd();
        if (act === 'cbbatchrem') openCbBatchRemove(a.dataset.bid);
        if (act === 'cbbatchremrun') runCbBatchRemove();
        if (act === 'cbbatchremundo') runUndoBatchRemove();
        if (act === 'cbpick') cbPick(a.dataset.set, a.dataset.cn, a.dataset.lang);
        if (act === 'artbinder') artistBinder(a.dataset.artist);
        if (act === 'pksize') { $$('#fn-pk-size button').forEach(function (b) { b.classList.toggle('is-on', b === a); }); }
        if (act === 'pkcreate') pkCreate();
        if (act === 'pkchange') openPkPicker();
        if (act === 'pkremove') pkRemove();
        if (act === 'pkspecies') { e.preventDefault(); openPkSpecies(); }
        if (act === 'pkspecpick') pkPickSpecies(Number(a.dataset.dex), a.dataset.name);
        if (act === 'pkplace') pkPlace(a.dataset.set, a.dataset.cn, a.dataset.ver);
        if (act === 'qty') stepQty(a.dataset.n, a.dataset.ver, Number(a.dataset.d));
        if (act === 'orig') toggleOrig(a.dataset.n, a.dataset.ver, a.dataset.orig);
        if (act === 'lotadd') addLot(a.dataset.n, a.dataset.ver);
        if (act === 'lotqty') stepLotQty(a.dataset.n, a.dataset.ver, Number(a.dataset.lot), Number(a.dataset.d));
        if (act === 'lotdel') delLot(a.dataset.n, a.dataset.ver, Number(a.dataset.lot));
        if (act === 'lotorig') toggleLotOrig(a.dataset.n, a.dataset.ver, Number(a.dataset.lot), a.dataset.orig);
        if (act === 'card') progressCard();
        if (act === 'share') makeShareLink();
        if (act === 'copy' || act === 'copyurl') {
          var el = act === 'copyurl' ? $('#fn-share-url') : $('#fn-list-txt');
          if (navigator.clipboard && el) navigator.clipboard.writeText(el.value).then(function () { toast(act === 'copyurl' ? 'Link copiado!' : 'Lista copiada!'); });
        }
        if (act === 'wa') { var el = $('#fn-list-txt'); if (el) window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(el.value), '_blank', 'noopener'); }
      });
      ov.addEventListener('input', function (e) {
        if (e.target.id === 'fn-dp-q') renderDexPicker(e.target.value);
        if (e.target.id === 'fn-cp-q') { cbAddLimit = 60; renderCbAdd(e.target.value); }
        if (e.target.id === 'fn-ar-q') renderArtists(e.target.value);
        if (e.target.id === 'fn-pks-q') renderPkSpecies(e.target.value);
        if (e.target.id === 'fn-cb-dex-q') renderCbIconResults(e.target.value);

        // Sincroniza color picker <-> campo hexadecimal + marca como customizado
        if (e.target.id === 'fn-cb-color' || e.target.id === 'fn-cb-color-2') {
          var hexId = e.target.id + '-hex';
          var hexInp = $('#' + hexId);
          if (hexInp) hexInp.value = e.target.value;
          var rBtn = $('#fn-overlay [data-act="cbcolorreset"]');
          if (rBtn) rBtn.dataset.reset = '0';
        }
        if (e.target.id === 'fn-cb-color-hex' || e.target.id === 'fn-cb-color-2-hex') {
          var valid = normHex(e.target.value);
          var pickId = e.target.id.replace(/-hex$/, '');
          var pickInp = $('#' + pickId);
          if (valid && pickInp) pickInp.value = valid;
          var rBtn2 = $('#fn-overlay [data-act="cbcolorreset"]');
          if (rBtn2) rBtn2.dataset.reset = '0';
        }
      });
      ov.addEventListener('change', function (e) {
        if (e.target.id === 'fn-dp-sort' && picker) { picker.sort = e.target.value; renderDexPicker((($('#fn-dp-q') || {}).value || '')); }
        if (e.target.id === 'fn-dp-own' && picker) { picker.own = e.target.checked; renderDexPicker((($('#fn-dp-q') || {}).value || '')); }
        if (e.target.dataset && e.target.dataset.act === 'cond') {
          setCondSync(e.target.dataset.n, e.target.dataset.ver, e.target.value);
          patchOne(e.target.dataset.n);
        }
        if (e.target.dataset && e.target.dataset.act === 'lotcond') {
          setLotCond(e.target.dataset.n, e.target.dataset.ver, Number(e.target.dataset.lot), e.target.value);
        }
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSheet(); closeSide(); }
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { var q = $('#fn-q'); if (q) { e.preventDefault(); q.focus(); } }
    });
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (st.view === 'binder') renderBody(); }, 180); });
  }

  // ── coleções do servidor (lazy-loaded pelo motor) ──────────
  function watchCatalog() {
    var n = 0;
    var iv = setInterval(function () {
      if (typeof _allSetsLoaded !== 'undefined' && _allSetsLoaded) {
        clearInterval(iv);
        progCache = {}; dexIdx = null; cbAllIdx = null; artistList = null; resetDexIconCache();
        cleanupAndEnsureNatDex();
        loadCur(); renderSide(); renderHero(); renderControls(); applyFilters(); renderBody();
        return;
      }
      if (++n > 80) clearInterval(iv);
    }, 350);
  }

  // ── enlace com app.js (quando o login ou sincronização atualiza a coleção) ──
  function hookEngine() {
    var prevAuth = window.updateAuthUI;
    window.updateAuthUI = function () {
      if (typeof prevAuth === 'function') prevAuth.apply(this, arguments);
      if (SHARE) return;
      if (Date.now() - lastManualSaveTs < 4000) return;
      progCache = {};
      if (typeof _allSetsLoaded !== 'undefined' && _allSetsLoaded) cleanupAndEnsureNatDex();
      loadCur(); renderHero(); renderBody(); renderSide();
    };
  }

  // ── arranque ───────────────────────────────────────────────
  async function loadShare(tok) {
    try {
      var r = await sbClient.rpc('get_share_collection', { p_token: tok }); // o nome do parâmetro é o da função no banco
      var row = Array.isArray(r.data) ? r.data[0] : r.data;
      if (r.error || !row) { toast('Este link não existe ou foi removido.'); return false; }

      var keys = new Set();
      var entries = new Map();
      var dexAnyKeys = new Map();

      function registerSlot(slotKeyStr, qtyVal, originsVal) {
        if (!slotKeyStr) return;
        var k = String(slotKeyStr);
        var q = Number(qtyVal);
        if (!isFinite(q) || q <= 0) q = 1;
        var orig = Array.isArray(originsVal) ? originsVal.slice() : [];
        keys.add(k);
        entries.set(k, { qty: q, origins: orig });
        if (k.indexOf('dex-') === 0) {
          var colonIdx = k.indexOf(':');
          if (colonIdx > 0) {
            var basePart = k.slice(colonIdx + 1);
            if (!dexAnyKeys.has(basePart)) dexAnyKeys.set(basePart, k);
          }
        }
      }

      // 1. Lê slot_keys (array de strings ou objetos)
      (row.slot_keys || []).forEach(function (it) {
        if (typeof it === 'string') {
          registerSlot(it, 1, []);
        } else if (it && typeof it === 'object') {
          registerSlot(it.slot_key || it.key, it.quantity != null ? it.quantity : it.qty, it.origins);
        }
      });

      // 2. Se a RPC também retornar registros detalhados (slots / collection / items / slot_details), mescla quantidade e origins (qualidade e lotes)
      var richList = row.slots || row.collection || row.items || row.slot_details || [];
      if (Array.isArray(richList)) {
        richList.forEach(function (it) {
          if (!it || typeof it !== 'object') return;
          registerSlot(it.slot_key || it.key, it.quantity != null ? it.quantity : it.qty, it.origins);
        });
      }

      var raw = row.set_key || '';
      var ids = row.card_ids;
      var hasCards = Array.isArray(ids) && ids.length > 0;
      var isDexShare = hasCards && ids.some(function (x) { return x && (x.dex != null || x.dexKey != null || x.empty || x._dex_meta); });
      var metaItem = hasCards ? ids.filter(function (x) { return x && x._manual_meta; })[0] : null;
      var dexMetaItem = hasCards ? ids.filter(function (x) { return x && x._dex_meta; })[0] : null;

      var sharedManualOwned = {};
      if (metaItem && metaItem.owned && typeof metaItem.owned === 'object') {
        Object.keys(metaItem.owned).forEach(function (k) {
          var suffix = String(k).replace(/^mcb:[^:]+:/, '');
          sharedManualOwned['mcb:shared:' + suffix] = metaItem.owned[k];
        });
      }

      var dexFromVal = 1, dexToVal = 1025;
      var dexFormsVal = false;
      if (isDexShare) {
        if (dexMetaItem) {
          if (dexMetaItem.dexFrom != null && dexMetaItem.dexTo != null) {
            dexFromVal = Number(dexMetaItem.dexFrom);
            dexToVal = Number(dexMetaItem.dexTo);
          }
          if (dexMetaItem.includeForms != null) {
            dexFormsVal = !!dexMetaItem.includeForms;
          }
        } else {
          var dexNums = ids.map(function (x) {
            if (!x) return NaN;
            if (x.dex != null) return Number(x.dex);
            if (x.dexKey != null) return Number(String(x.dexKey).split('-')[0]);
            return NaN;
          }).filter(function (n) { return isFinite(n) && n > 0; });
          if (dexNums.length) {
            dexFromVal = Math.min.apply(null, dexNums);
            dexToVal = Math.max.apply(null, dexNums);
          }
        }
        if (!dexFormsVal && ids.some(function (x) { return x && x.dexKey && String(x.dexKey).indexOf('-') > 0; })) {
          dexFormsVal = true;
        }
      }

      var binder = hasCards ? {
        id: 'shared',
        name: row.binder_name || (isDexShare ? 'Pokédex compartilhada' : 'Fichário compartilhado'),
        emoji: isDexShare ? '🌐' : '📚',
        filter_config: isDexShare
          ? { type: 'masterdex', dexFrom: dexFromVal, dexTo: dexToVal, includeForms: dexFormsVal }
          : { type: 'manual', manual_owned: sharedManualOwned },
        card_ids: ids.filter(function (x) { return x && !x.empty && !x._manual_meta && !x._dex_meta && x.set; })
      } : null;

      SHARE = { keys: keys, entries: entries, dexAnyKeys: dexAnyKeys, dex: isDexShare, binder: binder };
      if (binder) {
        st.set = (isDexShare ? 'dex:' : 'cb:') + 'shared';
        st.view = 'grid';
        st.pocket = { 2: '4', 3: '9', 4: '16', 6: '20b', 7: '12' }[row.layout] || '9';
        if (!isDexShare && metaItem && metaItem.progMode === 'cards') {
          st.progModes = Object.assign({}, st.progModes || {}, { 'cb:shared': 'cards' });
        }
      } else {
        var m = raw.match(/^(.*?)(?:-(en|jp|cn))?$/);
        var base = (m && m[1]) || 'me04';
        var lang = (m && m[2]) || 'pt';
        st.set = SET_CATALOG.some(function (x) { return x.id === base; }) ? base : 'me04';
        st.lang = lang;
        st.view = row.view_mode === 'binder' ? 'binder' : 'grid';
        st.pocket = { 2: '4', 3: '9', 4: '16', 6: '20b', 7: '12' }[row.layout] || '9';
      }
      document.body.classList.add('fn-share');
      return true;
    } catch (e) { console.error(e); return false; }
  }

  // ── desligar os desenhos do site antigo ────────────────────
  // app.js e fichario_patch.js redesenham telas que não existem nesta página. Sem isto, marcar uma carta grava no banco,
  // mas o redesenho antigo quebra logo depois e aparece "Não foi possível salvar". NÃO remover.
  function neutralizeOldRenderers() {
    ['renderBinder', 'updateDashProgress', 'renderFicDashboard'].forEach(function (n) {
      if (typeof window[n] === 'function') window[n] = function () { };
    });
    ['renderAll', 'renderDash', 'renderGastos', 'renderCartas', 'renderTabs', 'renderEvolucao', 'renderPatrimonio', 'renderCustomBindersHome'].forEach(function (n) {
      if (typeof window[n] === 'function') window[n] = function () { onData(); };
    });
    if (typeof window.loadAll === 'function') {
      var orig = window.loadAll;
      window.loadAll = function () { var r = orig.apply(this, arguments); Promise.resolve(r).then(onData, onData); return r; };
    }
  }
  var dataT;
  function hasAnyManualQueueBusy() {
    return Object.keys(manualSaveQueues).some(function (bid) {
      return manualSaveQueues[bid] && (manualSaveQueues[bid].inFlight || manualSaveQueues[bid].dirty);
    });
  }

  function onData() {
    clearTimeout(dataT);
    dataT = setTimeout(function () {
      if (new URLSearchParams(location.search).get('s') && !SHARE) return;
      if (cbBusy || dexBusy || hasAnyManualQueueBusy() || Object.keys(busy).some(function (k) { return !!busy[k]; })) return;
      if (Date.now() - lastManualSaveTs < 1500) return;
      banner();
      if (engineReady()) { cleanupAndEnsureNatDex(); resetDexIconCache(); progCache = {}; loadCur(); renderHero(); renderBody(); renderSide(); }
    }, 60);
  }
 // FAB para criação de fichários ───────────────────────────────
  function ensureFab() {
    if (SHARE || $('#fn-fab-new')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'fn-fab-new';
    btn.className = 'fn-fab';
    btn.dataset.act = 'cbnew';
    btn.setAttribute('aria-label', 'Criar novo fichário personalizado');
    btn.title = 'Novo fichário personalizado';
    btn.innerHTML = I('plus', 22) + '<span>Novo fichário</span>';
    document.body.appendChild(btn);
  }

  // ── arranque ───────────────────────────────────────────────
  function boot() {
    if (!engineReady()) { setTimeout(boot, 50); return; }
    neutralizeOldRenderers();
    var tok = new URLSearchParams(location.search).get('s');
    if (tok) {
      bind();
      loadShare(tok).then(function (ok) { banner(); if (ok) renderAll(); else $('#fn-body').innerHTML = '<div class="fn-empty">Este link de compartilhamento não é válido ou foi apagado. <a href="./">Ir para o MyDeck</a></div>'; });
      return;
    }

    // 1. Sempre abre em "Meus fichários" (home) se não houver #hash na URL
    if (!location.hash) {
      st.set = 'home';
    }

    if (FAMILY.indexOf(st.set) >= 0) {
      try { var fl = localStorage.getItem('ficLang'); if (fl === 'en' || fl === 'pt') st.lang = fl; } catch (e) { }
    }
    if (!SET_CATALOG.some(function (s) { return s.id === setKey(st.set); }) && !isDex(st.set) && !isCb(st.set) && !isPk(st.set) && !isHome(st.set)) st.set = 'home';

    ensureFab();
    bind(); banner(); renderAll();

    // 2. Garante o carregamento dos fichários personalizados (via motor ou direto do Supabase)
    var bindersFetchedForUid = null;
    var bindersFetching = false;

    async function ensureCustomBindersLoaded(force) {
      if (DEMO || SHARE || !loggedIn() || bindersFetching) return;
      var currentUid = uid();
      if (!currentUid) return;

      var alreadyHas = typeof customBinders !== 'undefined' && Array.isArray(customBinders) && customBinders.length > 0;
      if (!force && alreadyHas) return;
      if (!force && bindersFetchedForUid === currentUid) return;

      bindersFetching = true;
      try {
        // Tenta primeiro a função nativa do app.js, se existir
        if (typeof loadCustomBinders === 'function') {
          await Promise.resolve(loadCustomBinders());
        }

        // Se ainda estiver vazio (ex.: app.js não carregou nesta página), busca direto no Supabase
        var stillEmpty = typeof customBinders === 'undefined' || !Array.isArray(customBinders) || customBinders.length === 0;
        if (stillEmpty && typeof sbClient !== 'undefined' && sbClient) {
          var res = await sbClient
            .from('custom_binders')
            .select('*')
            .eq('user_id', currentUid)
            .order('created_at', { ascending: false });

          if (!res.error && Array.isArray(res.data)) {
            if (typeof customBinders !== 'undefined' && Array.isArray(customBinders)) {
              customBinders.splice(0, customBinders.length);
              res.data.forEach(function (item) { customBinders.push(item); });
            } else {
              window.customBinders = res.data;
            }
          }
        }

        bindersFetchedForUid = currentUid;
        progCache = {};
        renderAll();
        if (typeof customBinders !== 'undefined' && customBinders.length > 0) {
          cleanupAndEnsureNatDex();
        }
      } catch (e) {
        console.error('[fichario] erro ao carregar fichários:', e);
      } finally {
        bindersFetching = false;
      }
    }

    // 3. Monitora login, coleção, fichários e catálogos (sem desistir cedo no reload)
    var tries = 0;
    var lastSig = '';

    function getSyncSignature() {
      var u = loggedIn() ? uid() : '';
      var colSize = (typeof collected !== 'undefined' && collected) ? collected.size : 0;
      var cbs = (typeof customBinders !== 'undefined' && Array.isArray(customBinders)) ? customBinders : [];
      var cbSig = cbs.map(function (b) {
        var len = Array.isArray(b.card_ids) ? b.card_ids.length : (Array.isArray(b.pages) ? b.pages.length : 0);
        var mLen = (b.filter_config && b.filter_config.manual_owned) ? Object.keys(b.filter_config.manual_owned).length : 0;
        var fFlag = (b.filter_config && b.filter_config.includeForms) ? '1' : '0';
        return b.id + ':' + (b.name || '') + ':' + len + ':' + mLen + ':' + fFlag;
      }).join('|');
      var mapKeys = 0;
      var loadedCards = 0;
      if (typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP) {
        var sids = Object.keys(SET_CARDS_MAP);
        mapKeys = sids.length;
        for (var i = 0; i < sids.length; i++) {
          try {
            var arr = SET_CARDS_MAP[sids[i]]();
            if (Array.isArray(arr)) loadedCards += arr.length;
          } catch (e) { }
        }
      }
      var hasPokedex = (typeof POKEDEX_NACIONAL !== 'undefined' && Array.isArray(POKEDEX_NACIONAL)) ? POKEDEX_NACIONAL.length : 0;
      return u + '#' + colSize + '#' + cbs.length + '#' + cbSig + '#' + mapKeys + '#' + loadedCards + '#' + hasPokedex;
    }

    function hasActiveBusy() {
      var manualInFlight = Object.keys(manualSaveQueues).some(function (bid) {
        return manualSaveQueues[bid] && (manualSaveQueues[bid].inFlight || manualSaveQueues[bid].dirty);
      });
      return !!(cbBusy || dexBusy || manualInFlight || Object.keys(busy).some(function (k) { return !!busy[k]; }));
    }

    function syncTick() {
      banner();
      if (hasActiveBusy()) return;
      if (loggedIn()) {
        ensureCustomBindersLoaded(false);
      }
      var sig = getSyncSignature();
      if (sig !== lastSig) {
        lastSig = sig;
        progCache = {};
        renderAll();
      }
    }

    // Dispara imediatamente e continua monitorando
    syncTick();
    var poll = setInterval(function () {
      tries++;
      syncTick();
      if (tries >= 80) clearInterval(poll); // ~20s para conexões lentas no reload
    }, 250);

    // Também escuta mudança de sessão do Supabase (essencial no reload da página)
    try {
      if (typeof sbClient !== 'undefined' && sbClient && sbClient.auth && typeof sbClient.auth.onAuthStateChange === 'function') {
        sbClient.auth.onAuthStateChange(function (_event, session) {
          if (session && session.user) {
            bindersFetchedForUid = null;
            syncTick();
          }
        });
      }
    } catch (e) { }
  }

  boot();
})();
