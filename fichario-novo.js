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
      (scope.species || []).forEach(function (sp) {
        var c = scope.byDex && scope.byDex[sp.slotId];
        if (!c) return;
        slotsOf(scope.id, c).forEach(function (s) {
          var sid = c._set || sidOf(scope.id, c);
          var k = resolveDexKey(bid, sid, c.n, s.ver, c._slotId);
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
    var target = id || st.set;
    var map = st.progModes || {};
    var k = progScopeId(target);
    if (isDex(target)) {
      return map[k] === 'forms' ? 'forms' : 'species';
    }
    return map[k] === 'cards' ? 'cards' : 'slots';
  }

  function setProgMode(id, mode) {
    var target = id || st.set;
    var next = Object.assign({}, st.progModes || {});
    if (isDex(target)) {
      next[progScopeId(target)] = mode === 'forms' ? 'forms' : 'species';
    } else {
      next[progScopeId(target)] = mode === 'cards' ? 'cards' : 'slots';
    }
    st.progModes = next;
    LS.set('progModes', next);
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
  function dexSlotKey(dexId, sid, n, ver, slotIdOpt) {
    var base = slotKey(sid + ':', n, ver);
    var isForm = slotIdOpt && String(slotIdOpt).indexOf('-') >= 0;
    var prefix = isForm ? ('dexf-' + String(dexId || 'shared') + '-' + String(slotIdOpt)) : ('dex-' + String(dexId || 'shared'));
    return prefix + ':' + base;
  }
  function resolveDexKey(dexId, sid, n, ver, slotIdOpt) {
    var base = slotKey(sid + ':', n, ver);
    var isForm = slotIdOpt && String(slotIdOpt).indexOf('-') >= 0;
    if (isForm) {
      var fk = 'dexf-' + String(dexId || 'shared') + '-' + String(slotIdOpt) + ':' + base;
      if (has(fk)) return fk;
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
  function hasDexSlot(dexId, sid, n, ver, slotIdOpt) {
    return !!resolveDexKey(dexId, sid, n, ver, slotIdOpt);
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
      var slotId = (c && c._slotId) || '';
      if (SHARE) {
        var resolved = resolveDexKey(bid, sid, String(c.n), ver, slotId);
        return resolved || dexSlotKey(bid, sid, String(c.n), ver, slotId);
      }
      return dexSlotKey(bid, sid, String(c.n), ver, slotId);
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
  // Variações regionais / formas ordenadas por número da Dex
  // Podemos expandir essa lista ou puxar de uma variável global window.POKEDEX_FORMS 
  var DEX_FORMS_LIST = (typeof POKEDEX_FORMS !== 'undefined' && Array.isArray(POKEDEX_FORMS)) ? POKEDEX_FORMS : [
    { dex: 19, form: 'alola', label: 'Alola' },
    { dex: 20, form: 'alola', label: 'Alola' },
    { dex: 26, form: 'alola', label: 'Alola' },
    { dex: 27, form: 'alola', label: 'Alola' },
    { dex: 28, form: 'alola', label: 'Alola' },
    { dex: 37, form: 'alola', label: 'Alola' },
    { dex: 38, form: 'alola', label: 'Alola' },
    { dex: 50, form: 'alola', label: 'Alola' },
    { dex: 51, form: 'alola', label: 'Alola' },
    { dex: 52, form: 'alola', label: 'Alola' },
    { dex: 52, form: 'galar', label: 'Galar' },
    { dex: 53, form: 'alola', label: 'Alola' },
    { dex: 58, form: 'hisui', label: 'Hisui' },
    { dex: 59, form: 'hisui', label: 'Hisui' },
    { dex: 74, form: 'alola', label: 'Alola' },
    { dex: 75, form: 'alola', label: 'Alola' },
    { dex: 76, form: 'alola', label: 'Alola' },
    { dex: 77, form: 'galar', label: 'Galar' },
    { dex: 78, form: 'galar', label: 'Galar' },
    { dex: 79, form: 'galar', label: 'Galar' },
    { dex: 80, form: 'galar', label: 'Galar' },
    { dex: 83, form: 'galar', label: 'Galar' },
    { dex: 88, form: 'alola', label: 'Alola' },
    { dex: 89, form: 'alola', label: 'Alola' },
    { dex: 100, form: 'hisui', label: 'Hisui' },
    { dex: 101, form: 'hisui', label: 'Hisui' },
    { dex: 103, form: 'alola', label: 'Alola' },
    { dex: 105, form: 'alola', label: 'Alola' },
    { dex: 110, form: 'galar', label: 'Galar' },
    { dex: 122, form: 'galar', label: 'Galar' },
    { dex: 128, form: 'paldea-combat', label: 'Paldea (Combate)' },
    { dex: 128, form: 'paldea-blaze', label: 'Paldea (Labareda)' },
    { dex: 128, form: 'paldea-aqua', label: 'Paldea (Água)' },
    { dex: 144, form: 'galar', label: 'Galar' },
    { dex: 145, form: 'galar', label: 'Galar' },
    { dex: 146, form: 'galar', label: 'Galar' },
    { dex: 157, form: 'hisui', label: 'Hisui' },
    { dex: 194, form: 'paldea', label: 'Paldea' },
    { dex: 199, form: 'galar', label: 'Galar' },
    { dex: 211, form: 'hisui', label: 'Hisui' },
    { dex: 215, form: 'hisui', label: 'Hisui' },
    { dex: 222, form: 'galar', label: 'Galar' },
    { dex: 263, form: 'galar', label: 'Galar' },
    { dex: 264, form: 'galar', label: 'Galar' },
    { dex: 503, form: 'hisui', label: 'Hisui' },
    { dex: 549, form: 'hisui', label: 'Hisui' },
    { dex: 554, form: 'galar', label: 'Galar' },
    { dex: 555, form: 'galar', label: 'Galar' },
    { dex: 562, form: 'galar', label: 'Galar' },
    { dex: 570, form: 'hisui', label: 'Hisui' },
    { dex: 571, form: 'hisui', label: 'Hisui' },
    { dex: 618, form: 'galar', label: 'Galar' },
    { dex: 628, form: 'hisui', label: 'Hisui' },
    { dex: 705, form: 'hisui', label: 'Hisui' },
    { dex: 706, form: 'hisui', label: 'Hisui' },
    { dex: 713, form: 'hisui', label: 'Hisui' },
    { dex: 724, form: 'hisui', label: 'Hisui' }
  ];

  var dexFormsByNum = null;
  function getDexFormsMap() {
    if (dexFormsByNum) return dexFormsByNum;
    dexFormsByNum = {};
    DEX_FORMS_LIST.forEach(function (f) {
      (dexFormsByNum[f.dex] = dexFormsByNum[f.dex] || []).push(f);
    });
    return dexFormsByNum;
  }

  // Constrói a lista de vagas de uma Pokédex no modo 'species' ou 'forms'
  function buildDexEntries(rg, mode) {
    if (typeof POKEDEX_NACIONAL === 'undefined') return [];
    var fMap = mode === 'forms' ? getDexFormsMap() : {};
    var out = [];
    POKEDEX_NACIONAL.forEach(function (sp) {
      if (sp.dex < rg.from || sp.dex > rg.to) return;
      out.push({
        slotId: String(sp.dex),
        dex: sp.dex,
        form: '',
        name: sp.name,
        displayNum: '#' + sp.dex
      });
      if (mode === 'forms' && fMap[sp.dex]) {
        fMap[sp.dex].forEach(function (f) {
          out.push({
            slotId: sp.dex + '-' + f.form,
            dex: sp.dex,
            form: f.form,
            name: sp.name + ' (' + f.label + ')',
            displayNum: '#' + sp.dex + ' · ' + f.label
          });
        });
      }
    });
    return out;
  }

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
  function dexResolve(b, modeOpt) {
    var mode = modeOpt || getProgMode('dex:' + b.id);
    var memo = {}, cards = [], bySlot = {}, miss = 0;
    (b.card_ids || []).forEach(function (r) {
      // No modo 'forms', lê apenas registros com r.mode === 'forms'.
      // No modo 'species', lê os registros legados (sem r.mode) ou r.mode === 'species'.
      var recMode = r.mode || 'species';
      if (recMode !== mode) return;

      if (!(r.set in memo)) { try { memo[r.set] = SET_CARDS_MAP[r.set]() || []; } catch (e) { memo[r.set] = []; } }
      var card = memo[r.set].filter(function (x) { return String(x.n) === String(r.n); })[0];
      if (!card) { miss++; return; }

      var slotId = String(r.slotId || r.dex);
      var dexNum = parseInt(slotId, 10);
      var kPrefix = mode === 'forms' ? ('f~' + slotId + '~') : '';
      var c = Object.assign({}, card, {
        _set: r.set,
        _k: kPrefix + r.set + '~' + card.n,
        _dex: dexNum,
        _slotId: mode === 'forms' ? slotId : ''
      });
      cards.push(c);
      bySlot[slotId] = c;
    });
    return { cards: cards, byDex: bySlot, pending: miss };
  }
  function loadDex() {
    var b = dexBinder(st.set);
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.species = [];
    if (!b || typeof POKEDEX_NACIONAL === 'undefined') { cur.d = null; cur.cards = []; return; }
    var mode = getProgMode(st.set);
    var r = dexResolve(b, mode), rg = dexRange(b);
    cur.cards = r.cards; cur.byDex = r.byDex; cur.pending = r.pending;
    cur.species = buildDexEntries(rg, mode);
    cur.d = { label: b.name, cards: r.cards, sections: [], dex: true };
    if (DEMO && !demoSet.size) cur.cards.forEach(function (c) { slotsOf(st.set, c).forEach(function (s) { if (window.__fnSeed() < 0.45) demoSet.add(keyOf(st.set, c, s.ver)); }); });
  }
  function dexOwned(c) {
    if (!c) return false;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var sid = c._set || sidOf(st.set, c);
    return slotsOf('', c).some(function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver, c._slotId) || has(keyOf(st.set, c, s.ver));
    });
  }
  function dexCalc(b) {
    var mode = getProgMode('dex:' + b.id);
    var r = dexResolve(b, mode), rg = dexRange(b);
    var entries = buildDexEntries(rg, mode);
    var totSp = entries.length;
    var ownSp = 0, completeSp = 0, filled = 0, gotSlots = 0, totSlots = 0;
    var bid = b.id || 'shared';

    r.cards.forEach(function (c) {
      filled++;
      var sl = slotsOf('', c), any = false, all = sl.length > 0;
      sl.forEach(function (s) {
        totSlots++;
        if (hasDexSlot(bid, c._set, c.n, s.ver, c._slotId) || has(keyOf('dex:' + bid, c, s.ver))) {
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
    var pct = totSp > 0 ? Math.round((ownSp / totSp) * 100) : 0;
    if (ownSp > 0 && pct === 0) pct = 1;

    return {
      got: ownSp,
      complete: completeSp,
      tot: totSp,
      filled: filled,
      empty: emptySp,
      gotSlots: gotSlots,
      totSlots: totSlots + emptySp,
      pct: pct,
      pending: r.pending
    };
  }

  function dexProg(b) {
    var mode = getProgMode('dex:' + b.id);
    var key = 'dex:' + b.id + ':' + mode;
    if (progCache[key] !== undefined) return progCache[key];
    var c = dexCalc(b);
    var out = {
      got: c.got,
      complete: c.complete,
      tot: c.tot,
      filled: c.filled,
      gotSlots: c.gotSlots,
      totSlots: c.totSlots,
      pct: c.pct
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
    var sl = slotsOf('', c);
    if (!sl.length) return false;
    return sl.some(function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver, c._slotId) || has(keyOf(st.set, c, s.ver));
    });
  }
  function dexVisible() {
    var parsed = parseCardNumberQuery(st.q), hasQuery = !!(parsed.targetNum || parsed.words.length), out = [];
    cur.species.forEach(function (sp) {
      var c = cur.byDex[sp.slotId], col = dexCardCollected(c);
      if (hasQuery) {
        if (parsed.targetNum && !c) return;
        var hay = sp.name + ' ' + sp.dex + ' ' + (sp.form || '') + (c ? ' ' + c.name + ' ' + (c.nameEn || '') + ' ' + c.n + ' ' + c._set + ' ' + setLabelOf(c._set) : '');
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
    return '<article class="fn-card is-miss fn-ph" data-dexph="' + esc(sp.slotId) + '">' +
      '<button type="button" class="fn-img" data-dexpick="' + esc(sp.slotId) + '" aria-label="Escolher a carta de ' + esc(sp.name) + '">' + artImg(sp.dex) +
      '<span class="fn-dexn">' + esc(sp.displayNum || ('#' + sp.dex)) + '</span></button>' +
      '<div class="fn-meta"><span class="fn-name">' + esc(sp.name) + '</span></div>' +
      '<div class="fn-sub"><span>sem carta escolhida</span></div>' +
      '<div class="fn-vers"><button type="button" class="fn-ver" data-dexpick="' + esc(sp.slotId) + '">+ Escolher carta</button></div></article>';
  }
  function renderDex() {
    if (!cur.binder) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para ver a sua Pokédex.') + '</div>';
    var vis = dexVisible(); if (!vis.length) return '<div class="fn-empty">Nenhuma espécie/variação com esse filtro.</div>';
    if (st.view === 'binder') return renderBinder(vis);
    if (st.view === 'table') return renderTable(vis);

    if (!isRegionalDexBinder(cur.binder)) {
      var secs = dexSections(vis);
      var isFormsMode = getProgMode(st.set) === 'forms';
      return secs.map(function (s) {
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[s.title]);
        var got = 0, tot = s.items.length;
        s.items.forEach(function (x) { if (x.c && dexCardCollected(x.c)) got++; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(s.title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<span>' + got + '/' + tot + (isFormsMode ? ' variações' : ' espécies') + '</span>' +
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
      (vis.length > shown.length ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="dexmore">Mostrar mais (' + (vis.length - shown.length) + ' espécies)</button></div>' : '');
  }
  function renderDexHero() {
    var b = cur.binder, t = cur.species.length, own = 0, empty = 0;
    var bid = (b && b.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var isFormsMode = getProgMode(st.set) === 'forms';
    var unitPl = isFormsMode ? 'variações' : 'espécies';

    cur.species.forEach(function (sp) {
      var c = cur.byDex[sp.slotId];
      if (!c) { empty++; return; }
      var sl = slotsOf(st.set, c), any = false;
      sl.forEach(function (s) {
        if (hasDexSlot(bid, c._set || sidOf(st.set, c), c.n, s.ver, c._slotId) || has(keyOf(st.set, c, s.ver))) {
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

    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top">' +
        '<div>' +
          '<h1>' + esc(name) + '</h1>' +
          '<p class="fn-hero-sub">Pokédex · ' + t + ' ' + unitPl + ' · progresso isolado (' + (isFormsMode ? 'com variações' : 'espécies base') + ')</p>' +
        '</div>' +
        '<div class="fn-hero-right">' +
          '<div class="fn-pct">' + pct + '<small>%</small></div>' +
          '<div class="fn-seg fn-seg-mini" role="group" aria-label="Modo da Pokédex">' +
            '<button type="button" data-progmode="species" class="' + (!isFormsMode ? 'is-on' : '') + '" title="1 vaga por espécie da Pokédex">Espécies</button>' +
            '<button type="button" data-progmode="forms" class="' + (isFormsMode ? 'is-on' : '') + '" title="Inclui formas regionais e variações na ordem da Pokédex">Variações</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
        (b ? (
          '<span class="is-active-metric"><b>' + own + '</b>/' + t + ' ' + unitPl + '</span>' +
          '<span>Com carta escolhida <b>' + chosen + '</b></span>' +
          (empty ? '<span>Vagas sem carta <b>' + empty + '</b></span>' : '') +
          (done ? '<span><b style="color:var(--teal)">Pokédex completa</b></span>' : '<span><b>' + rem + '</b> ' + unitPl + ' restantes</span>')
        ) : '<span>' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para carregar a sua Pokédex.') + '</span>') +
        condCountsHtml({ kind: 'dex', id: st.set, bid: bid, species: cur.species, byDex: cur.byDex }) +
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
        var subNat = 'Nacional · ' + pNat.tot + (getProgMode('dex:' + nb.id) === 'forms' ? ' variações' : ' espécies') + (natBinders.length > 1 ? ' · ' + binderCardCount(nb) + ' cartas' : '');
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
      var m = (g && REGION_META[g.gen]) || ['🗺️'];
      var p = dexProg(b);
      var nm = b.name.replace(/^[^\wÀ-ú(]+/, '') || (g ? 'Master Set ' + g.label : 'Pokédex regional');
      var sub = g ? (g.label + ' · ' + p.tot + (getProgMode('dex:' + b.id) === 'forms' ? ' variações' : ' espécies')) : ('#' + rg.from + '–#' + rg.to);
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

  function dexCands(slotId) {
    var d = parseInt(slotId, 10);
    var list = (dexIndex()[d] || []).slice();
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var formHint = String(slotId).indexOf('-') >= 0 ? String(slotId).split('-')[1] : '';
    var rank = function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      var own = slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, slotId); });
      var nmNorm = normTxt((x.c.name || '') + ' ' + (x.c.nameEn || ''));
      var formMatch = formHint ? (nmNorm.indexOf(formHint) >= 0 ? 0 : 1) : 0;
      return (formMatch * 2) + (own ? 0 : 1);
    };
    list.sort(function (a, b) {
      var ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      var pa = a.c.price || 1e9, pb = b.c.price || 1e9;
      return (ra % 2 === 0) ? (b.c.price || 0) - (a.c.price || 0) : pa - pb;
    });
    return list;
  }
  function openDexPicker(slotIdRaw) {
    if (!cur.binder) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para escolher cartas.'); return; }
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var slotId = String(slotIdRaw);
    var d = parseInt(slotId, 10);
    var sp = cur.species.filter(function (x) { return String(x.slotId) === slotId; })[0] || { slotId: slotId, dex: d, name: '#' + slotId };
    picker = { slotId: slotId, dex: d, list: dexCands(slotId), name: sp.name, sort: 'price-asc', own: false };
    openSheet('<p class="fn-dp-sub" id="fn-dp-count"></p>' +
      '<div class="fn-dp-bar"><input id="fn-dp-q" type="search" placeholder="Buscar: sv3 125, obf 125, ex…" autocomplete="off" enterkeyhint="search" aria-label="Buscar nesta espécie">' +
      '<select id="fn-dp-sort" aria-label="Ordenar"><option value="price-asc">Menor preço</option><option value="price-desc">Maior preço</option><option value="set">Coleção</option><option value="num">Número</option></select>' +
      '<label class="fn-dp-own"><input type="checkbox" id="fn-dp-own">Só as que tenho</label></div>' +
      '<div class="fn-dp" id="fn-dp"></div><div class="fn-dp-foot" id="fn-dp-foot"></div>', (sp.displayNum || ('#' + d)) + ' ' + sp.name, function (ov) { var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.add('fn-sheet-wide'); });
    renderDexPicker('');
  }
  function renderDexPicker(q) {
    var box = $('#fn-dp'); if (!box || !picker) return;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var parsed = parseCardNumberQuery(q), cur0 = cur.byDex[picker.slotId];
    var order = {}; SET_CATALOG.forEach(function (x, i) { order[x.id] = i; });
    var rows = picker.list.map(function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      return {
        x: x,
        c: c,
        own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, picker.slotId); }),
        hay: normTxt(x.c.name + ' ' + (x.c.nameEn || '') + ' ' + x.c.n + ' ' + x.set + ' ' + setLabelOf(x.set) + ' ' + (x.c.rare || '')),
        setTot: setTotalOf(x.set)
      };
    });
    var items = rows.filter(function (r) {
      if (picker.own && !r.own) return false;
      return matchCardSearch(parsed, r.hay, r.x.c.n, r.setTot);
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
    if (cnt) cnt.textContent = (items.length === picker.list.length ? picker.list.length + ' carta(s) desta espécie em todas as coleções do site.' : items.length + ' de ' + picker.list.length + ' carta(s) com esse filtro.') + ' Toque na carta para escolher qual ocupa a vaga.';
    var html = '';
    if (!items.length) html += '<div class="fn-empty">' + (picker.list.length ? 'Nenhuma carta com essa busca. Tente só o código da coleção (ex: <b>sv3</b>) ou só o número.' : 'Ainda não há carta cadastrada dessa espécie.') + '</div>';
    html += items.slice(0, 120).map(function (r) {
      var x = r.x, c = r.c, on = cur0 && cur0._set === x.set && String(cur0.n) === String(x.c.n);
      var im = ''; try { var raw = imgRaw(null, '', c); im = typeof imgMedium === 'function' ? imgMedium(raw) : raw; } catch (e) { im = imgSrc(null, '', c); }
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="dexchoose" data-slotid="' + esc(picker.slotId) + '" data-dset="' + esc(x.set) + '" data-dn="' + esc(x.c.n) + '" title="' + esc(i18n(c, '').name) + ' — ' + esc(x.set.toUpperCase()) + ' ' + esc(cardNumFmt(c)) + '">' +
        '<span class="im"><img loading="lazy" decoding="async" alt="' + esc(i18n(c, '').name) + '" src="' + esc(im) + '">' + (on || r.own ? '<span class="bdg">' + (on ? '<em class="cur">atual</em>' : '') + (r.own ? '<em class="own">tenho</em>' : '') + '</span>' : '') + '</span>' +
        '<span class="tx"><b>' + esc(i18n(c, '').name) + '</b><small>' + esc(setLabelOf(x.set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(c)) + '</small><small>' + esc(rareLabel(x.c.rare)) + '</small></span><span class="pr">' + esc(priceFmt(c, '')) + '</span></button>';
    }).join('');
    if (items.length > 120) html += '<div class="fn-empty">Mostrando 120 de ' + items.length + '. Refine a busca.</div>';
    box.innerHTML = html;
    var foot = $('#fn-dp-foot');
    if (foot) foot.innerHTML = cur0 ? '<button type="button" class="fn-dp-clear" data-act="dexclear" data-slotid="' + esc(picker.slotId) + '">' + I('trash', 14) + ' deixar esta vaga vazia (volta para a imagem padrão)</button>' : '';
  }
  var dexBusy = false;
  async function dexAssign(slotIdRaw, set, n) {
    var b = cur.binder; if (!b || dexBusy) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var slotId = String(slotIdRaw);
    var mode = getProgMode(st.set);
    dexBusy = true;
    try {
      var ids = (b.card_ids || []).filter(function (r) {
        var rMode = r.mode || 'species';
        var rSlot = String(r.slotId || r.dex);
        return !(rMode === mode && rSlot === slotId);
      });
      if (set) {
        var rec = { set: set, n: n, dex: parseInt(slotId, 10) };
        if (mode === 'forms') {
          rec.mode = 'forms';
          rec.slotId = slotId;
        }
        ids.push(rec);
      }
      var nb = Object.assign({}, b, { card_ids: ids });
      if (!DEMO) {
        var saved = await saveCustomBinder(nb);
        if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return; }
        var i = (customBinders || []).findIndex(function (x) { return x.id === b.id; }); if (i >= 0) customBinders[i] = nb;
      } else {
        var di = (demoBinders || []).findIndex(function (x) { return String(x.id) === String(b.id); });
        if (di >= 0) demoBinders[di] = nb;
      }
      closeSheet(); picker = null; dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide();
      toast(set ? 'Carta da vaga atualizada.' : 'Vaga sem carta.');
    } finally { dexBusy = false; }
  }
  function dexListText() {
    var b = cur.binder, vis = dexVisible(), got = 0;
    var isFormsMode = getProgMode(st.set) === 'forms';
    var rows = vis.map(function (x) {
      var own = dexOwned(x.c); if (own) got++;
      return (own ? '✅' : '❌') + ' *' + x.sp.slotId + '* ' + x.sp.name + (x.c ? ' — ' + i18n(x.c, st.set).name + ' _(' + setLabelOf(x.c._set).split('—')[0].trim() + ' ' + cardNumFmt(x.c) + ')_' : '');
    });
    return '🎩✨ *' + (b ? b.name : 'Pokédex') + '* ✨🎩\n' + filterLabel() + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 ' + (isFormsMode ? 'Variações' : 'Espécies') + ': *' + got + '/' + vis.length + '*';
  }
  function dexShareRefs() {
    var mode = getProgMode(st.set);
    var bySlot = {};
    (cur.binder.card_ids || []).forEach(function (r) {
      var recMode = r.mode || 'species';
      if (recMode !== mode) return;
      bySlot[String(r.slotId || r.dex)] = r;
    });
    var rg = dexRange(cur.binder);
    var list = cur.species.map(function (sp) {
      var r = bySlot[sp.slotId];
      if (!r) return { dex: sp.dex, slotId: sp.slotId, form: sp.form || '', name: sp.name, empty: true };
      var out = { set: r.set, n: r.n, dex: sp.dex };
      if (mode === 'forms') {
        out.mode = 'forms';
        out.slotId = sp.slotId;
      }
      return out;
    });
    list.push({ _dex_meta: true, dexFrom: rg.from, dexTo: rg.to, progMode: mode });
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
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.species = [];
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
      var isFormsDex = getProgMode('dex:' + b.id) === 'forms';
      var subDex = isFormsDex
        ? ('Pokédex · ' + p.got + '/' + p.tot + ' variações')
        : ('Pokédex · ' + p.got + '/' + p.tot + ' espécies');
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
    var mode = getProgMode(st.set);
    var ids = (b.card_ids || []).slice(), added = 0, idx = dexIndex();
    cur.species.forEach(function (sp) {
      if (cur.byDex[sp.slotId]) return;
      var rawList = idx[sp.dex] || [];
      if (sp.form) {
        var filteredForm = rawList.filter(function (x) {
          var nm = normTxt((x.c.name || '') + ' ' + (x.c.nameEn || ''));
          return nm.indexOf(sp.form.split('-')[0]) >= 0;
        });
        if (filteredForm.length) rawList = filteredForm;
      }
      var cands = rawList.map(function (x) {
        var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
        return { set: x.set, c: c, own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, sp.slotId); }) };
      });
      if (!cands.length) return;
      var owned = cands.filter(function (x) { return x.own; }), pr = function (x) { return (typeof x.c.price === 'number' && x.c.price > 0) ? x.c.price : Infinity; };
      var pick = owned.length ? owned.reduce(function (m, x) { return pr(x) > pr(m) ? x : m; }, owned[0]) : cands.reduce(function (m, x) { return pr(x) < pr(m) ? x : m; }, cands[0]);
      var rec = { set: pick.set, n: String(pick.c.n), dex: sp.dex };
      if (mode === 'forms') { rec.mode = 'forms'; rec.slotId = sp.slotId; }
      ids.push(rec); added++;
    });
    if (!added) { toast('Nenhuma vaga vazia com carta disponível para preencher.'); return; }
    if (!confirm('Preencher ' + added + ' vaga' + (added > 1 ? 's' : '') + ' vazia' + (added > 1 ? 's' : '') + '? Em cada uma entra a carta mais valiosa que você já tem daquela espécie ou, se não tiver nenhuma, a mais barata. As vagas que você já escolheu não mudam.')) return;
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
    var b = pkBinder(st.set); CUR = 'R$'; cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.species = []; cur.pk = null;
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
    if (isHome(st.set)) { cur.binder = null; cur.pending = 0; cur.pk = null; cur.byDex = {}; cur.species = []; cur.cards = []; cur.d = { label: 'Personalizados', cards: [], sections: [], home: true }; CUR = 'R$'; return; }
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
    var ts = NaN;
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      ts = Date.parse(raw.slice(0, 10) + 'T12:00:00Z');
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
      var p = raw.split('/');
      ts = Date.parse(p[2] + '-' + p[1] + '-' + p[0] + 'T12:00:00Z');
    }
    var catIdx = (typeof SET_CATALOG !== 'undefined' ? SET_CATALOG : []).findIndex(function (x) { return x.id === sid; });
    var out = { ts: isNaN(ts) ? null : ts, idx: catIdx < 0 ? 9999 : catIdx };
    return (releaseStampMemo[sid] = out);
  }

  function computeView() {
    var parsed = parseCardNumberQuery(st.q), hasQuery = !!(parsed.targetNum || parsed.words.length), id = st.set, isCardMode = getProgMode(id) === 'cards';
    var arr = cur.cards.filter(function (c) {
      if (hasQuery) {
        var sid = sidOf(id, c);
        var hay = c.name + ' ' + c.n + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameCn || '') + ' ' + (c.type || '') + ' ' + rareLabel(c.rare) + ' ' + (c.rare || '');
        if (!matchCardSearch(parsed, hay, c.n, setTotalOf(sid))) return false;
      }
      if (st.artist && c.artist !== st.artist) return false;
      if (st.status !== 'all') {
        var s = stateOf(id, c);
        var isCol = isCardMode ? (s.have > 0) : (s.tot > 0 && s.st === 'have');
        if (st.status === 'miss' && isCol) return false;
        if (st.status === 'have' && !isCol) return false;
      }
      return true;
    });
    var by = {
      num: function (a, b) { return secIdx(a) - secIdx(b) || String(a.n).localeCompare(String(b.n), undefined, { numeric: true }) || ((a._dupIdx || 0) - (b._dupIdx || 0)); },
      name: function (a, b) { return String(a.name).localeCompare(String(b.name), 'pt') || ((a._dupIdx || 0) - (b._dupIdx || 0)); },
      rare: function (a, b) { return rareRank(b.rare) - rareRank(a.rare) || by.num(a, b); },
      price: function (a, b) { return (b.price || 0) - (a.price || 0) || ((a._dupIdx || 0) - (b._dupIdx || 0)); },
      dex: function (a, b) { var x = dexOf(a), y = dexOf(b); if (x == null && y == null) return by.num(a, b); if (x == null) return 1; if (y == null) return -1; return x - y || by.num(a, b); },
      'date-desc': function (a, b) {
        var da = releaseStampOf(a), db = releaseStampOf(b);
        if (da.ts != null && db.ts != null && da.ts !== db.ts) return db.ts - da.ts;
        if (da.ts != null && db.ts == null) return -1;
        if (da.ts == null && db.ts != null) return 1;
        if (da.idx !== db.idx) return da.idx - db.idx;
        return String(a.n).localeCompare(String(b.n), undefined, { numeric: true }) || ((a._dupIdx || 0) - (b._dupIdx || 0));
      },
      'date-asc': function (a, b) {
        var da = releaseStampOf(a), db = releaseStampOf(b);
        if (da.ts != null && db.ts != null && da.ts !== db.ts) return da.ts - db.ts;
        if (da.ts != null && db.ts == null) return -1;
        if (da.ts == null && db.ts != null) return 1;
        if (da.idx !== db.idx) return db.idx - da.idx;
        return String(a.n).localeCompare(String(b.n), undefined, { numeric: true }) || ((a._dupIdx || 0) - (b._dupIdx || 0));
      }
    };
    var secs = (cur.d && cur.d.sections) || [], idxCache = new Map();
    function secIdx(c) {
      if (!secs.length) return 0;
      if (idxCache.has(c)) return idxCache.get(c);
      var r = secs.length; for (var i = 0; i < secs.length; i++) { try { if (secs[i].filter(c)) { r = i; break; } } catch (e) { } }
      idxCache.set(c, r); return r;
    }
    arr.sort(by[st.sort] || by.num);
    cur.view = arr;
  }
  function totals() {
    var id = st.set, t = { slots: 0, got: 0, bT: 0, bG: 0, sT: 0, sG: 0, cards: 0, cardsHave: 0, cardsAny: 0, bCardsT: 0, bCardsAny: 0, sCardsT: 0, sCardsAny: 0 };
    cur.cards.forEach(function (c) {
      var s = stateOf(id, c), any = s.have > 0;
      t.cards++; if (s.st === 'have') t.cardsHave++; if (any) t.cardsAny++;
      if (c.base) { t.bCardsT++; if (any) t.bCardsAny++; } else { t.sCardsT++; if (any) t.sCardsAny++; }
      s.sl.forEach(function (x) {
        var k = has(keyOf(id, c, x.ver)); t.slots++; if (k) t.got++;
        if (c.base) { t.bT++; if (k) t.bG++; } else { t.sT++; if (k) t.sG++; }
      });
    });
    return t;
  }

  // ── renderização ───────────────────────────────────────────
  function verButtons(id, c) {
    var sl = slotsOf(id, c), nm0 = i18n(c, id).name, kId = ck(c);
    return '<div class="fn-vers">' + sl.map(function (s) {
      var key = keyOf(id, c, s.ver), totQ = totalQtyOf(key), on = totQ > 0;
      var nm = VERSION_NAME[s.ver] || s.ver;
      return '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-mark="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" aria-pressed="' + on + '" aria-label="' + esc(nm0 + ' — ' + nm + (on ? ' (coletada' + (totQ > 1 ? ', ' + totQ + ' cópias' : '') + ')' : ' (faltando)')) + '">' +
        (on ? '✓ ' : '') + s.ver + (totQ > 1 ? ' <span class="fn-x2">×' + totQ + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function cardHtml(c) {
    var id = st.set, s = stateOf(id, c), r = rareCls(c.rare), nm = i18n(c, id).name, kId = ck(c);
    var isCardMode = getProgMode(id) === 'cards';
    var cardSt = (isCardMode && s.have > 0) ? 'have' : s.st;
    return '<article class="fn-card is-' + cardSt + '" data-n="' + esc(kId) + '">' +
      '<button type="button" class="fn-img" data-open="' + esc(kId) + '" aria-label="Ver ' + esc(nm) + '">' +
      (c._dex ? '<span class="fn-dexn">' + esc(c._slotId && c._slotId.indexOf('-') >= 0 ? ('#' + c._slotId.replace('-', ' · ')) : ('#' + c._dex)) + '</span>' : '') +
      '<img loading="lazy" decoding="async" alt="' + esc(nm) + '" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
      (isFav(c) ? '<span class="fn-fav" title="Nos seus Favoritos" aria-hidden="true">' + I('star', 12, { fill: true }) + '</span>' : '') +
      '<span class="fn-tick" aria-hidden="true">' + (cardSt === 'part' ? '½' : '✓') + '</span>' +
      cardCondBadge(id, c) + '</button>' +
      '<div class="fn-meta"><span class="fn-name" title="' + esc(nm) + '">' + esc(nm) + '</span><span class="fn-price">' + esc(priceFmt(c, id)) + '</span></div>' +
      '<div class="fn-sub"><span>' + esc(cardNumFmt(c, id)) + '</span><span class="fn-rare ' + r + '">' + esc(rareLabel(c.rare)) + '</span></div>' +
      verButtons(id, c) + '</article>';
  }
  function sections() {
    var d = cur.d, secs = (d && d.sections) || [{ lbl: 'Todas', filter: function () { return true; } }];
    var set = new Set(cur.view);
    return secs.map(function (s) {
      var items = []; try { items = cur.view.filter(function (c) { return set.has(c) && s.filter(c); }); } catch (e) { }
      return { lbl: s.lbl, items: items };
    }).filter(function (s) { return s.items.length; });
  }
  function renderGrid() {
    var secs = sections(), grouped = st.sort === 'num' && secs.length > 1;
    var isCardMode = getProgMode(st.set) === 'cards';
    if (!cur.view.length) return emptyMsg();
    if (!grouped) return '<div class="fn-grid">' + cur.view.map(cardHtml).join('') + '</div>';
    return secs.map(function (s) {
      var title = secKey(s.lbl);
      var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[title]);
      var got = 0, tot = s.items.length;
      s.items.forEach(function (c) {
        var stC = stateOf(st.set, c);
        if (isCardMode ? stC.have > 0 : stC.st === 'have') got++;
      });
      var headHtml =
        '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(title) + '" aria-expanded="' + (!isCollapsed) + '">' +
        '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
        '<h2>' + esc(title) + '</h2>' +
        '<span>' + got + '/' + tot + ' cartas</span>' +
        '<i></i>' +
        '</div>';
      var gridHtml = isCollapsed
        ? ''
        : '<div class="fn-grid">' + s.items.map(cardHtml).join('') + '</div>';
      return headHtml + gridHtml;
    }).join('');
  }
  function verCondsHtml(id, c, ver) {
    var k = keyOf(id, c, ver);
    var e = entryOf(k);
    var lots = lotsOf(k);
    var rank = { M: 0, NM: 1, SP: 2, MP: 3, HP: 4, D: 5 };

    var entries = [];

    if (e.qty > 0) {
      entries.push({
        cond: condOf(k) || '',
        qty: e.qty
      });
    }

    for (var j = 0; j < lots.length; j++) {
      var lq = Number(lots[j].qty) || 0;
      if (lq > 0) {
        entries.push({
          cond: lots[j].cond || '',
          qty: lq
        });
      }
    }

    if (!entries.length) return '<span class="t-dash">—</span>';

    var grouped = {};
    var orderKeys = [];
    entries.forEach(function (it) {
      var grpKey = it.cond || '__NONE__';
      if (!grouped[grpKey]) {
        grouped[grpKey] = { cond: it.cond, qty: 0 };
        orderKeys.push(grpKey);
      }
      grouped[grpKey].qty += it.qty;
    });

    var rows = orderKeys.map(function (gk) { return grouped[gk]; });
    rows.sort(function (a, b) {
      if (!a.cond && !b.cond) return 0;
      if (!a.cond) return 1;
      if (!b.cond) return -1;
      return (rank[a.cond] != null ? rank[a.cond] : 99) - (rank[b.cond] != null ? rank[b.cond] : 99);
    });

    return '<div class="fn-qcond-stack">' + rows.map(function (r) {
      var badge = r.cond
        ? '<span class="fn-cond c-' + esc(r.cond) + '" title="' + esc(condLabel(r.cond)) + '">' + esc(r.cond) + '</span>'
        : '<span class="fn-cond c-none" title="Sem qualidade definida">—</span>';
      return '<div class="fn-qcond-row">' + badge + '<span class="fn-qcond-x">×' + r.qty + '</span></div>';
    }).join('') + '</div>';
  }

  function verPriceFmt(id, c, sl) {
    var val = priceOf(id, c, sl);
    if (val == null || isNaN(Number(val)) || Number(val) <= 0) return priceFmt(c, id);
    var i = i18n(c, id);
    if (i.symbol === '$') {
      return '$ ' + Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return money0(Number(val));
  }

  function collectVerCols(id, cards) {
    var seen = {}, list = [];
    (cards || []).forEach(function (c) {
      if (!c) return;
      slotsOf(id, c).forEach(function (s) {
        if (!seen[s.ver]) {
          seen[s.ver] = true;
          list.push(s.ver);
        }
      });
    });
    return list.length ? list : ['N'];
  }

  function renderVersionCells(id, c, kId, nm0, versList) {
    var sl = slotsOf(id, c);
    var byVer = {};
    sl.forEach(function (s) { byVer[s.ver] = s; });

    return versList.map(function (ver) {
      var slot = byVer[ver];
      if (!slot) {
        return (
          '<td class="t-ver t-ver-na">—</td>' +
          '<td class="t-vprice t-ver-na">—</td>' +
          '<td class="t-qcond t-ver-na">—</td>'
        );
      }
      var k = keyOf(id, c, ver);
      var totQ = totalQtyOf(k);
      var on = totQ > 0;
      var verName = VERSION_NAME[ver] || ver;
      var btnHtml =
        '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-mark="' + esc(kId) + '" data-ver="' + esc(ver) + '" aria-pressed="' + on + '" aria-label="' + esc(nm0 + ' — ' + verName + (on ? ' (coletada' + (totQ > 1 ? ', ' + totQ + ' cópias' : '') + ')' : ' (faltando)')) + '">' +
        (on ? '✓ ' : '') + esc(ver) + (totQ > 1 ? ' <span class="fn-x2">×' + totQ + '</span>' : '') +
        '</button>';

      return (
        '<td class="t-ver">' + btnHtml + '</td>' +
        '<td class="t-vprice">' + esc(verPriceFmt(id, c, slot)) + '</td>' +
        '<td class="t-qcond">' + verCondsHtml(id, c, ver) + '</td>'
      );
    }).join('');
  }

  function renderTableHeader(versList, isFocus, extraColsHtml) {
    var focusBtn = '<button type="button" class="fn-tfocus-btn' + (isFocus ? ' is-on' : '') + '" data-act="tfocus" title="' + (isFocus ? 'Mostrar todas as colunas' : 'Modo foco na tabela: exibe apenas Nº, Carta, Versões e Preços') + '">' +
      (isFocus ? I('eye', 13) + ' Sair foco' : I('eye-off', 13) + ' Foco') +
      '</button>';

    var verHeaders = versList.map(function (ver) {
      return (
        '<th class="t-ver" title="' + esc(VERSION_NAME[ver] || ver) + '">' + esc(ver) + '</th>' +
        '<th class="t-vprice">Preço (' + esc(ver) + ')</th>' +
        '<th class="t-qcond">Qtd · Qual. (' + esc(ver) + ')</th>'
      );
    }).join('');

    return (
      '<thead><tr>' +
        '<th>#</th>' +
        '<th>Carta</th>' +
        '<th class="t-col-rare">Raridade</th>' +
        '<th class="t-col-type">Tipo</th>' +
        (extraColsHtml || '') +
        verHeaders +
        '<th class="t-act">' + focusBtn + '</th>' +
      '</tr></thead>'
    );
  }

  function renderTable(dexList) {
    var id = st.set;
    var isFocus = !!st.tableFocus;
    var wrapCls = 'fn-table-wrap' + (isFocus ? ' is-table-focus' : '');
    var isCardMode = getProgMode(id) === 'cards';

    if (dexList) {
      if (!dexList.length) return emptyMsg();
      var dexCards = dexList.map(function (x) { return x.c; }).filter(Boolean);
      var dexVers = collectVerCols(id, dexCards);

      var dexRows = dexList.map(function (x) {
        var sp = x.sp, c = x.c;
        if (!c) {
          var emptyVerCells = dexVers.map(function () {
            return '<td class="t-ver t-ver-na">—</td><td class="t-vprice t-ver-na">—</td><td class="t-qcond t-ver-na">—</td>';
          }).join('');
          return '<tr class="is-miss" data-dexph="' + esc(sp.slotId) + '">' +
            '<td class="t-n">' + esc(sp.displayNum || ('#' + sp.dex)) + '</td>' +
            '<td class="t-card"><button type="button" data-dexpick="' + esc(sp.slotId) + '">' + artImg(sp.dex) + '<span><b>' + esc(sp.name) + '</b><small>sem carta escolhida</small></span></button></td>' +
            '<td class="t-col-rare">—</td>' +
            '<td class="t-col-type">—</td>' +
            '<td class="t-col-set">—</td>' +
            emptyVerCells +
            '<td class="t-act"><button type="button" class="fn-ver" data-dexpick="' + esc(sp.slotId) + '">Escolher</button></td></tr>';
        }

        var s = stateOf(id, c), r = rareCls(c.rare), kId = ck(c);
        var nm0 = i18n(c, id).name;
        var rowSt = (isCardMode && s.have > 0) ? 'have' : s.st;

        return '<tr class="is-' + rowSt + '" data-n="' + esc(kId) + '">' +
          '<td class="t-n">' + esc(sp.displayNum || ('#' + sp.dex)) + '</td>' +
          '<td class="t-card"><button type="button" data-open="' + esc(kId) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '"><span><b>' + esc(nm0) + '</b>' + (c.nameEn && c.nameEn !== nm0 ? '<small>' + esc(c.nameEn) + '</small>' : '') + '</span></button></td>' +
          '<td class="t-col-rare"><span class="fn-rare ' + r + '">' + esc(rareLabel(c.rare)) + '</span></td>' +
          '<td class="t-col-type">' + esc(c.type || '—') + '</td>' +
          '<td class="t-col-set">' + esc(setLabelOf(c._set).split('—')[0].trim()) + ' ' + esc(cardNumFmt(c)) + '</td>' +
          renderVersionCells(id, c, kId, nm0, dexVers) +
          '<td class="t-act"><button type="button" class="fn-ver" data-dexpick="' + esc(sp.slotId) + '">Trocar</button></td></tr>';
      }).join('');

      return '<div class="' + wrapCls + '"><table class="fn-table">' +
        renderTableHeader(dexVers, isFocus, '<th class="t-col-set">Carta escolhida</th>') +
        '<tbody>' + dexRows + '</tbody></table></div>';
    }

    if (!cur.view.length) return emptyMsg();
    var viewVers = collectVerCols(id, cur.view);

    var rows = cur.view.map(function (c) {
      var s = stateOf(id, c), r = rareCls(c.rare), kId = ck(c);
      var nm0 = i18n(c, id).name;
      var rowSt = (isCardMode && s.have > 0) ? 'have' : s.st;

      return '<tr class="is-' + rowSt + '" data-n="' + esc(kId) + '">' +
        '<td class="t-n">' + esc(cardNumFmt(c, id)) + '</td>' +
        '<td class="t-card"><button type="button" data-open="' + esc(kId) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '"><span><b>' + esc(nm0) + '</b>' + (c.nameEn && c.nameEn !== nm0 ? '<small>' + esc(c.nameEn) + '</small>' : '') + '</span></button></td>' +
        '<td class="t-col-rare"><span class="fn-rare ' + r + '">' + esc(rareLabel(c.rare)) + '</span></td>' +
        '<td class="t-col-type">' + esc(c.type || '—') + '</td>' +
        renderVersionCells(id, c, kId, nm0, viewVers) +
        '<td class="t-act"></td></tr>';
    }).join('');

    return '<div class="' + wrapCls + '"><table class="fn-table">' +
      renderTableHeader(viewVers, isFocus, '') +
      '<tbody>' + rows + '</tbody></table></div>';
  }
  function renderBinder(dexList) {
    var list = dexList || cur.view; if (!list.length) return emptyMsg();
    var pk = pocketCfg(), per = pk.per, two = innerWidth >= 700, step = two ? 2 : 1;
    var np = Math.max(1, Math.ceil(list.length / per));
    if (st.bpage >= np) st.bpage = np - 1;
    st.bpage = st.bpage - (st.bpage % step);
    var p0 = st.bpage, id = st.set;
    var isCardMode = getProgMode(id) === 'cards';
    function page(i) {
      if (i >= np) return '<div></div>';
      var cells = [];
      for (var j = 0; j < per; j++) {
        var it = list[i * per + j];
        if (!it) { cells.push('<div class="fn-pocket is-empty"></div>'); continue; }
        if (dexList && !it.c) {
          var sp = it.sp;
          cells.push('<button type="button" class="fn-pocket is-miss fn-ph" data-dexph="' + esc(sp.slotId) + '" data-dexpick="' + esc(sp.slotId) + '" aria-label="Escolher a carta de ' + esc(sp.name) + '">' +
            artImg(sp.dex) + '<span class="fn-slotn">' + esc(sp.displayNum || ('#' + sp.dex)) + '</span></button>');
          continue;
        }
        var c = dexList ? it.c : it, s = stateOf(id, c), kId = ck(c);
        var pocketSt = (isCardMode && s.have > 0) ? 'have' : s.st;
        cells.push('<button type="button" class="fn-pocket is-' + pocketSt + '" data-n="' + esc(kId) + '" data-open="' + esc(kId) + '" aria-label="' + esc(i18n(c, id).name) + '">' +
          '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
          '<span class="fn-slotn">' + esc(dexList ? (it.sp.displayNum || ('#' + it.sp.dex)) : cardNumFmt(c, id)) + '</span>' +
          '<span class="fn-tick">' + (pocketSt === 'part' ? '½' : '✓') + '</span>' +
          cardCondBadge(id, c) + '</button>');
      }
      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + pk.cols + '">' + cells.join('') + '</div></div>';
    }
    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= np ? '–' + (p0 + 2) : '') + ' de ' + np : 'Página ' + (p0 + 1) + ' de ' + np;
    return '<div class="fn-binder-nav">' +
      '<button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<span class="fn-binder-pg">' + lbl + '</span>' +
      '<button type="button" data-bnav="1"' + (p0 + step >= np ? ' disabled' : '') + '>Próxima ›</button>' +
      '<div class="fn-pockets" role="group" aria-label="Bolsos por página">' + POCKETS.map(function (p) {
        return '<button type="button" data-pocket="' + p.id + '" class="' + (String(st.pocket) === p.id ? 'is-on' : '') + '">' + p.label + '</button>';
      }).join('') + '</div></div>' +
      '<div class="fn-spread" style="--pr:' + Math.ceil(per / pk.cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }
  function emptyMsg() {
    var msg = cur.cards.length ? 'Nenhuma carta com esse filtro.' : (cur.pending ? 'Carregando cartas…' : 'Esta coleção ainda não tem cartas cadastradas no site.');
    return '<div class="fn-empty">' + msg + (cur.cards.length ? ' <button type="button" class="fn-chip" data-act="clear">Limpar filtros</button>' : '') + '</div>';
  }

  function renderHero() {
    if (isHome(st.set)) { renderHomeHero(); return; }
    if (isDex(st.set)) { renderDexHero(); return; }
    if (isCb(st.set)) { renderCbHero(); return; }
    if (isPk(st.set)) { renderPkHero(); return; }
    var d = cur.d, t = totals(), isCardMode = getProgMode(st.set) === 'cards';
    var pct = isCardMode ? (t.cards ? Math.round(t.cardsAny / t.cards * 100) : 0) : (t.slots ? Math.round(t.got / t.slots * 100) : 0);
    var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
    var full = (d && d.label) || cat.label || st.set;
    var parts = full.split('—');
    var code = parts[0].trim();
    var title = parts.length > 1 ? parts.slice(1).join('—').trim() : full;
    var hasSec = !isCardMode && t.sT > 0;
    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top"><div><h1>' + esc(title) + '</h1><p class="fn-hero-sub">' + esc(code) + ' · ' + t.cards + ' cartas · ' + t.slots + ' slots</p></div>' +
      '<div class="fn-hero-right"><div class="fn-pct">' + pct + '<small>%</small></div>' +
      '<div class="fn-seg fn-seg-mini" role="group" aria-label="Base do progresso">' +
      '<button type="button" data-progmode="slots" class="' + (!isCardMode ? 'is-on' : '') + '" title="Conta cada versão (Normal, Reverse, Foil…)">Slots</button>' +
      '<button type="button" data-progmode="cards" class="' + (isCardMode ? 'is-on' : '') + '" title="Conta a carta como completa se tiver pelo menos 1 versão">Cartas</button>' +
      '</div></div></div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
      '<span' + (!isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.got + '</b>/' + t.slots + ' slots</span>' +
      '<span' + (isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.cardsAny + '</b>/' + t.cards + ' cartas</span>' +
      (hasSec ? '<span>Base <b>' + t.bG + '</b>/' + t.bT + '</span><span>Secretas <b>' + t.sG + '</b>/' + t.sT + '</span>' : '') +
      ((isCardMode ? t.cardsAny >= t.cards : t.got >= t.slots) && t.slots ? '<span><b style="color:var(--teal)">Coleção completa</b></span>' : '<span><b>' + (isCardMode ? (t.cards - t.cardsAny) + '</b> cartas restantes' : (t.slots - t.got) + '</b> slots restantes') + '</span>') +
      condCountsHtml({ kind: 'set', id: st.set, cards: cur.cards }) +
      '</div>';
    $('#fn-setbtn-emoji').innerHTML = setIco(cat.id || setKey(st.set), cat.emoji);
    $('#fn-setbtn-code').textContent = code;
    $('#fn-setbtn-name').textContent = title;
  }

  function renderControls() {
    var home = isHome(st.set), dex = isDex(st.set), pk = isPk(st.set), bar = $('.fn-bar');
    if (bar) bar.hidden = home;
    if (home) return;
    $$('#fn-status button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.st === st.status); });
    $$('#fn-view button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.v === st.view); });
    $('#fn-status').hidden = pk;
    $('#fn-view').hidden = pk;
    $('#fn-q').closest('.fn-search').hidden = pk;
    $('#fn-sort').hidden = dex || pk;
    var hideCols = st.view !== 'grid' || pk;
    $('#fn-cols-w').hidden = hideCols;
    $('#fn-cols-v').textContent = st.cols;
    $('#fn-cols').value = st.cols;
    document.documentElement.style.setProperty('--fn-cols', st.cols);
    var l = langsOf(st.set), lw = $('#fn-lang-w');
    if (l && !dex && !isCb(st.set) && !pk) {
      lw.hidden = false;
      $('#fn-lang').innerHTML = l.map(function (k) { return '<button type="button" data-lg="' + k + '" class="' + (effLang(st.set) === k ? 'is-on' : '') + '">' + k.toUpperCase() + '</button>'; }).join('');
    } else lw.hidden = true;
    var arts = Array.from(new Set(cur.cards.map(function (c) { return c.artist; }).filter(Boolean))).sort();
    var aw = $('#fn-art-w');
    if (!dex && !pk && !(isCb(st.set) && cur.binder && cbType(cur.binder) === 'artist') && arts.length > 1) {
      aw.hidden = false;
      $('#fn-art').innerHTML = '<option value="">Ilustrador</option>' + arts.map(function (a) { return '<option value="' + esc(a) + '"' + (st.artist === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('');
    } else { aw.hidden = true; st.artist = ''; }
    $('#fn-qclear').hidden = !st.q;
    $('#fn-focus').classList.toggle('is-on', st.focus);
    $('#fn-focus').setAttribute('aria-pressed', st.focus);
    document.body.classList.toggle('fn-focus', st.focus);
    var mact = $('#fn-mact'); if (mact) mact.hidden = !!SHARE;
    var batchBtn = $('#fn-batch-btn');
    if (batchBtn) {
      var isManualCb = isCb(st.set) && cur.binder && cbType(cur.binder) === 'manual';
      batchBtn.hidden = !isManualCb;
    }
  }

  function renderBody() {
    if (isHome(st.set)) { $('#fn-body').innerHTML = renderHome(); return; }
    if (isDex(st.set)) { $('#fn-body').innerHTML = renderDex(); return; }
    if (isPk(st.set)) { $('#fn-body').innerHTML = renderPk(); return; }
    $('#fn-body').innerHTML = st.view === 'table' ? renderTable() : st.view === 'binder' ? renderBinder() : renderGrid();
  }

  // ── árvore de coleções (drawer e sidebar) ───────────────────
  var progCache = {};
  function progOf(id) {
    var mode = getProgMode(id);
    var k = setKey(id) + ':' + mode; if (progCache[k] !== undefined) return progCache[k];
    var d = setData(id); if (!d || !d.cards || !d.cards.length) return (progCache[k] = null);
    var tot = 0, got = 0, cardsTot = 0, cardsGot = 0;
    d.cards.forEach(function (c) {
      var any = false; cardsTot++;
      slotsOf(id, c).forEach(function (s) { tot++; if (has(keyOf(id, c, s.ver))) { got++; any = true; } });
      if (any) cardsGot++;
    });
    var num = mode === 'cards' ? cardsGot : got;
    var den = mode === 'cards' ? cardsTot : tot;
    return (progCache[k] = { got: got, tot: tot, cardsGot: cardsGot, cardsTot: cardsTot, pct: den ? Math.round(num / den * 100) : 0 });
  }
  function blockTitle(s) {
    if (GROUP_NAME[s]) return GROUP_NAME[s];
    var first = SET_CATALOG.filter(function (x) { return x.series === s; })[0];
    return first && first.group ? first.group : s;
  }
  function openBlocks() { return LS.get('openBlocks', ['ME', 'SV', '__cb']); }
  function setOpenBlocks(a) { LS.set('openBlocks', a); }
  function treeHtml() {
    var groups = [], by = {};
    SET_CATALOG.forEach(function (s) {
      if (isLangCopy(s.id)) return;
      if (!by[s.series]) { by[s.series] = []; groups.push(s.series); }
      by[s.series].push(s);
    });
    var open = openBlocks(), curSeries = (SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {}).series;
    var homeBtn = '<button type="button" class="fn-set fn-home-nav' + (isHome(st.set) ? ' is-cur' : '') + '" data-pick="home" data-find="meus ficharios inicio personalizados"><span class="em">' + MD_ICO('book', { size: 18 }) + '</span><span class="tx"><b>Meus fichários</b><small>Personalizados e em andamento</small></span></button>';
    return homeBtn + cbTreeHtml() + dexTreeHtml() + artTreeHtml() + groups.map(function (g) {
      var isOpen = open.indexOf(g) >= 0 || g === curSeries;
      var items = by[g].map(function (s) {
        var p = progOf(s.id), cur = setKey(st.set) === s.id;
        var parts = (s.label || '').split('—'), code = parts[0].trim(), nm = parts.slice(1).join('—').trim() || s.label;
        return '<button type="button" class="fn-set' + (cur ? ' is-cur' : '') + '" data-pick="' + s.id + '" data-find="' + esc(normTxt(s.label + ' ' + s.id)) + '">' +
          '<span class="em">' + setIco(s.id, s.emoji) + '</span>' +
          '<span class="tx"><b>' + esc(nm) + '</b><small>' + esc(code) + (p ? ' · ' + p.got + '/' + p.tot : (s.upcoming ? ' · em breve' : '')) + '</small>' +
          (p ? '<div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</span>' +
          '<span class="pc' + (!p || !p.pct ? ' z' : '') + '">' + (p ? p.pct + '%' : '—') + '</span></button>';
      }).join('');
      return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="' + esc(g) + '">' +
        '<button type="button" class="fn-blk-h" data-blk="' + esc(g) + '" aria-expanded="' + isOpen + '">' +
        '<span class="ch">▸</span><span class="t">' + esc(blockTitle(g)) + '</span><span class="n">' + by[g].length + '</span></button>' +
        '<div class="fn-blk-b">' + items + '</div></section>';
    }).join('');
  }
  function renderSide() {
    var html = treeHtml();
    $('#fn-side-tree').innerHTML = html;
    var dt = $('#fn-drawer-tree'); if (dt) dt.innerHTML = html;
    var side = $('#fn-side');
    if (side) side.classList.toggle('is-collapsed', !!st.sideCollapsed);
    document.body.classList.toggle('fn-side-collapsed', !!st.sideCollapsed);
    var tog = $('#fn-side-toggle');
    if (tog) {
      tog.setAttribute('aria-expanded', String(!st.sideCollapsed));
      tog.title = st.sideCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral';
      tog.innerHTML = st.sideCollapsed ? I('chevron-right', 16) : I('chevron-left', 16);
    }
  }
  function filterTree(q) {
    var w = normTxt(q).split(/\s+/).filter(Boolean);
    $$('.fn-tree').forEach(function (tree) {
      $$('.fn-blk', tree).forEach(function (blk) {
        var any = false;
        $$('.fn-set', blk).forEach(function (b) {
          var ok = !w.length || w.every(function (x) { return b.dataset.find.indexOf(x) >= 0; });
          b.hidden = !ok; if (ok) any = true;
        });
        blk.hidden = !any;
        if (w.length && any) blk.classList.add('is-open');
      });
    });
  }

  // ── ações (marcar, sheet, exportação, etc.) ─────────────────
  function persistOne(key, nowOn, qty, origins) {
    if (String(key).indexOf('mcb:') === 0) {
      var parts = String(key).split(':');
      var b = cbById(parts[1]);
      if (!b || SHARE) return;
      enqueueManualEntry(b, key, nowOn ? (qty || 1) : 0, nowOn ? (origins || []) : []);
      return;
    }
    if (DEMO) {
      if (nowOn) { demoSet.add(key); demoQty.set(key, { qty: qty || 1, origins: origins || [] }); }
      else { demoSet.delete(key); demoQty.delete(key); }
      return;
    }
    try {
      if (typeof saveSlot === 'function') saveSlot(key, nowOn ? (qty || 1) : 0, origins || []);
      else if (typeof toggleSlot === 'function') toggleSlot(key, null);
    } catch (e) { console.error(e); }
  }
  function afterMark(n) {
    var k = progScopeId(st.set); delete progCache[k + ':slots']; delete progCache[k + ':cards'];
    dropMultiProg();
    renderHero(); renderSide();
    if (st.status !== 'all') { computeView(); renderBody(); } else patchOne(n);
  }
  function patchOne(n) {
    var c = findCard(n); if (!c) return;
    if (st.view === 'table') { renderBody(); return; }
    var el = $('#fn-body [data-n="' + CSS.escape(String(ck(c))) + '"]');
    if (!el) return;
    if (st.view === 'binder') {
      var s = stateOf(st.set, c);
      var isCardMode = getProgMode(st.set) === 'cards';
      var pocketSt = (isCardMode && s.have > 0) ? 'have' : s.st;
      el.className = 'fn-pocket is-' + pocketSt;
      var tk = el.querySelector('.fn-tick'); if (tk) tk.textContent = pocketSt === 'part' ? '½' : '✓';
      var oldC = el.querySelector('.fn-conds'); if (oldC) oldC.remove();
      var badge = cardCondBadge(st.set, c); if (badge) el.insertAdjacentHTML('beforeend', badge);
      return;
    }
    var tmp = document.createElement('div'); tmp.innerHTML = cardHtml(c);
    el.replaceWith(tmp.firstElementChild);
  }
  function toggleMark(n, ver) {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); return; }
    var c = findCard(n); if (!c) return;
    var key = keyOf(st.set, c, ver), on = !has(key);
    persistOne(key, on, 1, []);
    afterMark(ck(c));
  }
  function setEntryByKey(key, qty, origins) {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); return; }
    qty = Math.max(0, Math.min(99, Number(qty) || 0));
    persistOne(key, qty > 0, qty, origins || []);
  }
  function setEntry(n, ver, qty, origins) {
    var c = findCard(n); if (!c) return;
    var key = keyOf(st.set, c, ver);
    setEntryByKey(key, qty, origins);
    afterMark(ck(c));
  }

  // ── bottom-sheet / modal ───────────────────────────────────
  var lastFocus = null;
  function openSheet(html, title, onReady) {
    lastFocus = document.activeElement;
    var ov = $('#fn-overlay');
    ov.innerHTML = '<div class="fn-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title || '') + '">' +
      '<div class="fn-sheet-h"><h2>' + esc(title || '') + '</h2><button type="button" class="fn-x" data-close aria-label="Fechar">✕</button></div>' +
      html + '</div>';
    ov.hidden = false;
    if (typeof onReady === 'function') onReady(ov);
    var x = ov.querySelector('[data-close]'); if (x) x.focus();
  }
  function closeSheet() {
    var ov = $('#fn-overlay'); if (ov.hidden) return;
    ov.hidden = true; ov.innerHTML = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function openCard(n) {
    var c = findCard(n); if (!c) return;
    var id = st.set, sl = slotsOf(id, c), i = i18n(c, id), kId = ck(c);
    var ro = !!SHARE;
    var vers = sl.map(function (s) {
      var key = keyOf(id, c, s.ver), e = entryOf(key), on = e.qty > 0;
      var curCond = condOf(key);
      var lots = lotsOf(key);
      var totQ = totalQtyOf(key);
      var meta = parseOriginsMeta(e.origins);
      var o1 = meta.plain[0] || '', o2 = meta.plain[1] || '';

      var condOpts = CARD_CONDITIONS.map(function (q) {
        return '<option value="' + q.code + '"' + (curCond === q.code ? ' selected' : '') + '>' + q.code + ' · ' + q.label + '</option>';
      }).join('');

      var baseRowHtml = ro
        ? (on ? '<div class="fn-lot-ro"><span class="fn-lot-q">×' + e.qty + '</span>' +
            (curCond ? '<span class="fn-cond c-' + esc(curCond) + '">' + esc(condLabel(curCond)) + '</span>' : '<span class="fn-muted">Sem qualidade</span>') +
            (o1 || o2 ? '<span class="fn-lot-orig">' + esc([o1, o2].filter(Boolean).join(' · ')) + '</span>' : '') +
            '</div>' : '<span class="fn-muted">Você ainda não tem</span>')
        : ('<div class="fn-lot-row" data-lot-base="1">' +
            '<div class="fn-qty">' +
              '<button type="button" data-q="-1" data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" aria-label="Diminuir">−</button>' +
              '<span>' + e.qty + '</span>' +
              '<button type="button" data-q="1" data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" aria-label="Aumentar">+</button>' +
            '</div>' +
            (on ? (
              '<select class="fn-cond-sel" data-cond="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" aria-label="Qualidade do lote principal">' +
                '<option value="">Qualidade…</option>' + condOpts +
              '</select>' +
              '<input type="text" class="fn-lot-orig-inp" data-orig="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-i="0" placeholder="Origem (ex.: booster)" value="' + esc(o1) + '">' +
              '<input type="text" class="fn-lot-orig-inp" data-orig="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-i="1" placeholder="2ª origem" value="' + esc(o2) + '">'
            ) : '<span class="fn-muted">Toque em + para adicionar</span>') +
          '</div>');

      var extraLotsHtml = lots.map(function (lot, idx) {
        var lo1 = (lot.origins && lot.origins[0]) || '';
        var lo2 = (lot.origins && lot.origins[1]) || '';
        if (ro) {
          return '<div class="fn-lot-ro">' +
            '<span class="fn-lot-q">×' + lot.qty + '</span>' +
            (lot.cond ? '<span class="fn-cond c-' + esc(lot.cond) + '">' + esc(condLabel(lot.cond)) + '</span>' : '<span class="fn-muted">Sem qualidade</span>') +
            (lo1 || lo2 ? '<span class="fn-lot-orig">' + esc([lo1, lo2].filter(Boolean).join(' · ')) + '</span>' : '') +
            '</div>';
        }
        var lCondOpts = CARD_CONDITIONS.map(function (q) {
          return '<option value="' + q.code + '"' + (lot.cond === q.code ? ' selected' : '') + '>' + q.code + ' · ' + q.label + '</option>';
        }).join('');
        return '<div class="fn-lot-row is-extra" data-lot-idx="' + idx + '">' +
          '<div class="fn-qty">' +
            '<button type="button" data-lotq="-1" data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" aria-label="Diminuir lote">−</button>' +
            '<span>' + lot.qty + '</span>' +
            '<button type="button" data-lotq="1" data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" aria-label="Aumentar lote">+</button>' +
          '</div>' +
          '<select class="fn-cond-sel" data-lotcond="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" aria-label="Qualidade deste lote">' +
            '<option value="">Qualidade…</option>' + lCondOpts +
          '</select>' +
          '<input type="text" class="fn-lot-orig-inp" data-lotorig="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" data-i="0" placeholder="Origem" value="' + esc(lo1) + '">' +
          '<input type="text" class="fn-lot-orig-inp" data-lotorig="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" data-i="1" placeholder="2ª origem" value="' + esc(lo2) + '">' +
          '<button type="button" class="fn-lot-del" data-lotdel="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" data-idx="' + idx + '" title="Remover este lote" aria-label="Remover lote">✕</button>' +
        '</div>';
      }).join('');

      var addLotBtnHtml = (!ro && on)
        ? '<button type="button" class="fn-lot-add" data-lotadd="' + esc(kId) + '" data-ver="' + esc(s.ver) + '">' + I('plus', 13) + ' Adicionar cópia com outra qualidade / origem</button>'
        : '';

      return '<div class="fn-vrow">' +
        '<div class="fn-vrow-top">' +
          '<div><b>' + esc(VERSION_NAME[s.ver] || s.ver) + ' <small style="color:var(--muted)">(' + s.ver + ')</small></b>' +
          (totQ > 1 ? '<span class="fn-tot-badge">Total: ' + totQ + '</span>' : '') + '</div>' +
          '<span>' + money(priceOf(id, c, s)) + '</span>' +
        '</div>' +
        '<div class="fn-lots">' + baseRowHtml + extraLotsHtml + addLotBtnHtml + '</div>' +
      '</div>';
    }).join('');
    var meta = [
      ['Número', cardNumFmt(c, id)],
      ['Raridade', rareLabel(c.rare) || '—'],
      ['Tipo', c.type || '—'],
      ['Ilustrador', c.artist || '—']
    ];
    if (c._set) meta.unshift(['Coleção', setLabelOf(c._set)]);
    var favOn = isFav(c);
    var dexFoot = isDex(id) ? '<div class="fn-row"><button type="button" class="fn-btn" data-dexpick="' + esc(c._slotId || c._dex) + '">Trocar carta desta vaga</button><button type="button" class="fn-btn is-alt" data-act="dexclear" data-slotid="' + esc(c._slotId || c._dex) + '">Deixar sem carta</button></div>' : '';
    var cbFoot = !ro ? '<div class="fn-row"><button type="button" class="fn-btn' + (favOn ? '' : ' is-alt') + '" data-act="fav" data-n="' + esc(kId) + '">' + I('star', 14, { fill: favOn }) + ' ' + (favOn ? 'Nos Favoritos' : 'Favoritar') + '</button><button type="button" class="fn-btn is-alt" data-act="cbmember" data-n="' + esc(kId) + '">' + I('folder-plus', 14) + ' Guardar em fichário</button></div>' : '';
    openSheet('<div class="fn-modal">' +
      '<img class="fn-big" alt="' + esc(i.name) + '" src="' + esc(imgSrc(cur.d, id, c, true)) + '">' +
      '<div>' +
      '<div class="fn-kv">' + meta.map(function (m) { return '<div><small>' + m[0] + '</small><b>' + esc(m[1]) + '</b></div>'; }).join('') + '</div>' +
      (c.nameEn && c.nameEn !== i.name ? '<p style="margin:8px 0 0;color:var(--muted);font-size:12px">Inglês: ' + esc(c.nameEn) + '</p>' : '') +
      '<h3 style="margin:14px 0 6px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.6px">Versões, quantidades e qualidades</h3>' +
      vers + dexFoot + cbFoot +
      '</div></div>', i.name);
  }

  function openSetPicker() {
    var html = '<div class="fn-tree">' +
      '<div class="fn-search" style="margin-bottom:10px">' + I('search', 14, { cls: 'ico' }) + '<input id="fn-tree-q" type="search" placeholder="Filtrar coleções…" autocomplete="off"></div>' +
      '<div id="fn-drawer-tree">' + treeHtml() + '</div></div>';
    openSheet(html, 'Coleções');
    var inp = $('#fn-tree-q'); if (inp) setTimeout(function () { inp.focus(); }, 30);
  }

  function openBatch() {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para editar em lote.'); return; }
    var d = cur.d, secs = (d && d.sections) || [];
    var scopeOpts = '<option value="view">Cartas visíveis agora (' + cur.view.length + ')</option>' +
      '<option value="all">Coleção inteira (' + cur.cards.length + ')</option>' +
      secs.map(function (s, i) { return '<option value="sec:' + i + '">Seção: ' + esc(s.lbl.replace(/^[^\wÀ-ú]+/, '')) + '</option>'; }).join('');
    openSheet('<div class="fn-form">' +
      '<label>Onde aplicar<select id="fn-b-scope">' + scopeOpts + '</select></label>' +
      '<label>Versão<select id="fn-b-ver"><option value="N">Só Normal (N)</option><option value="all">Todas as versões</option><option value="RH">Só Reverse Holo (RH)</option><option value="F">Só Foil / Holo (F)</option></select></label>' +
      '<div class="fn-row">' +
      '<button type="button" class="fn-btn" data-batch="1">Marcar todas</button>' +
      '<button type="button" class="fn-btn is-alt" data-batch="0">Desmarcar todas</button>' +
      '</div></div>', 'Marcar em lote');
  }

  function runBatch(on) {
    var sc = $('#fn-b-scope').value, ver = $('#fn-b-ver').value, id = st.set;
    var list = sc === 'all' ? cur.cards : sc === 'view' ? cur.view : (function () {
      var idx = Number(sc.split(':')[1]), s = cur.d.sections[idx];
      return s ? cur.cards.filter(s.filter) : [];
    })();
    var mb = activeManualBinder(id);
    if (mb) {
      var nextMap = Object.assign({}, manualMapOf(mb));
      var n = 0;
      list.forEach(function (c) {
        slotsOf(id, c).forEach(function (s) {
          if (ver !== 'all' && s.ver !== ver) return;
          var k = keyOf(id, c, s.ver);
          var had = !!nextMap[k];
          if (had !== !!on) {
            if (on) nextMap[k] = { qty: 1, origins: [] };
            else delete nextMap[k];
            n++;
          }
        });
      });
      if (!n) {
        closeSheet();
        toast(on ? 'Tudo já estava marcado.' : 'Nada estava marcado.');
        return;
      }
      saveManualMapBatch(mb, nextMap).then(function (saved) {
        if (!saved) {
          toast('Não foi possível salvar em lote. Tente de novo.');
          return;
        }
        closeSheet();
        var kScope = progScopeId(id);
        delete progCache[kScope + ':slots'];
        delete progCache[kScope + ':cards'];
        dropMultiProg();
        computeView();
        renderHero();
        renderBody();
        renderSide();
        toast(n + ' slot' + (n === 1 ? '' : 's') + (on ? ' marcado' : ' desmarcado') + (n === 1 ? '.' : 's.'));
      });
      return;
    }

    var n = 0;
    list.forEach(function (c) {
      slotsOf(id, c).forEach(function (s) {
        if (ver !== 'all' && s.ver !== ver) return;
        var k = keyOf(id, c, s.ver);
        if (has(k) !== !!on) { persistOne(k, !!on, 1, []); n++; }
      });
    });
    closeSheet();
    var kScope = progScopeId(id); delete progCache[kScope + ':slots']; delete progCache[kScope + ':cards'];
    dropMultiProg();
    computeView(); renderHero(); renderBody(); renderSide();
    toast(n ? n + ' slot' + (n > 1 ? 's' : '') + (on ? ' marcados.' : ' desmarcados.') : (on ? 'Tudo já estava marcado.' : 'Nada estava marcado.'));
  }

  function listText() {
    if (isDex(st.set)) return dexListText();
    var id = st.set, cat = SET_CATALOG.filter(function (x) { return x.id === setKey(id); })[0] || {};
    var title = (isCb(id) && cur.binder) ? cur.binder.name : ((cur.d && cur.d.label) || cat.label || id);
    var rows = [], got = 0, tot = 0;
    cur.view.forEach(function (c) {
      var sl = slotsOf(id, c);
      var parts = sl.map(function (s) { var ok = has(keyOf(id, c, s.ver)); tot++; if (ok) got++; return (ok ? '✅' : '❌') + ' ' + s.ver; });
      rows.push('*' + cardNumFmt(c, id) + '* ' + i18n(c, id).name + ' — ' + parts.join('  '));
    });
    return '🎩✨ *' + title + '* ✨🎩\n' +
      filterLabel() + '\n' +
      '📅 ' + new Date().toLocaleDateString('pt-BR') + '\n' +
      '━━━━━━━━━━━━━━━━━━\n' +
      rows.join('\n') + '\n' +
      '━━━━━━━━━━━━━━━━━━\n' +
      '📦 Slots: *' + got + '/' + tot + '*';
  }
  function filterLabel() {
    var f = [st.status === 'miss' ? 'Faltando' : st.status === 'have' ? 'Coletadas' : 'Todas'];
    if (st.artist) f.push(st.artist);
    if (st.q) f.push('“' + st.q + '”');
    return f.join(' · ');
  }
  function openExport() {
    var t = listText();
    var share = !DEMO && loggedIn();
    var hasCards = cur.cards.length > 0;
    var dex = isDex(st.set), cb = isCb(st.set), pk = isPk(st.set);
    var custom = dex || cb || pk;
    openSheet('<div class="fn-acts">' +
      (hasCards ? '<button type="button" class="fn-act" data-act="card"><span class="em">' + I('image', 20) + '</span><span><b>Imagem do progresso</b><small>Cartão pronto com sua barra e porcentagem para mandar no grupo</small></span></button>' : '') +
      '<button type="button" class="fn-act" data-act="wa"><span class="em">' + I('message-circle', 20) + '</span><span><b>Mandar no WhatsApp</b><small>Lista com ✅ / ❌ conforme o filtro ativo</small></span></button>' +
      '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('copy', 20) + '</span><span><b>Copiar lista</b><small>Para colar onde quiser</small></span></button>' +
      (!custom ? '<button type="button" class="fn-act" data-act="csv"><span class="em">' + I('file-spreadsheet', 20) + '</span><span><b>Baixar planilha (CSV)</b><small>Abre no Excel e no Google Planilhas</small></span></button>' : '') +
      (share ? '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Link só-leitura</b><small>' + (dex ? 'Mostra a sua Pokédex, mas ninguém pode alterar' : pk ? 'Link desta coleção' : cb ? 'Mostra este fichário, mas ninguém pode alterar' : 'Outra pessoa vê o que você tem, mas não pode alterar') + '</small></span></button>' : '') +
      (dex && !SHARE ? '<button type="button" class="fn-act" data-act="dexfill"><span class="em">' + I('sparkles', 20) + '</span><span><b>Preencher vagas vazias</b><small>Coloca em cada vaga sem carta a que você já tem (ou a mais barata)</small></span></button>' : '') +
      '</div><textarea class="fn-ta" readonly aria-label="Prévia da lista">' + esc(t) + '</textarea>', 'Exportar / compartilhar');
  }

  function downloadCsv() {
    var id = st.set, lines = ['Numero;Carta;Raridade;Versao;Tenho;Quantidade;Qualidade;Origem;Preco'];
    cur.view.forEach(function (c) {
      slotsOf(id, c).forEach(function (s) {
        var key = keyOf(id, c, s.ver), e = entryOf(key), on = e.qty > 0;
        var baseMeta = parseOriginsMeta(e.origins);
        lines.push([
          cardNumFmt(c, id),
          i18n(c, id).name,
          rareLabel(c.rare),
          s.ver,
          on ? 'Sim' : 'Nao',
          e.qty,
          baseMeta.cond || '',
          baseMeta.plain.join(' / '),
          priceOf(id, c, s)
        ].map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(';'));

        baseMeta.lots.forEach(function (lot) {
          lines.push([
            cardNumFmt(c, id),
            i18n(c, id).name,
            rareLabel(c.rare),
            s.ver,
            'Sim',
            lot.qty,
            lot.cond || '',
            (lot.origins || []).join(' / '),
            priceOf(id, c, s)
          ].map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(';'));
        });
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mydeck-' + id + '.csv'; a.click();
    toast('Planilha baixada.');
  }

  async function shareLink() {
    if (typeof sbClient === 'undefined' || !loggedIn()) { toast('Entre no MyDeck para gerar um link.'); return; }
    var dex = isDex(st.set), cb = isCb(st.set);
    var sid = dex ? 'masterdex' : cb ? 'custom' : setKey(st.set);
    var refs = dex ? dexShareRefs() : cb ? cbRefs() : null;
    if (cb && !refs.length) { toast('Este fichário ainda está vazio.'); return; }
    var title = (dex || cb) && cur.binder ? cur.binder.name : ((SET_CATALOG.filter(function (x) { return x.id === sid; })[0] || {}).label || sid);
    var tok = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    toast('Gerando link…');
    try {
      var r = await sbClient.from('shared_collections').insert({ token: tok, user_id: uid(), set_id: sid, set_title: title, card_ids: refs });
      if (r.error) throw r.error;
      var u = new URL(location.href); u.search = '?s=' + tok; u.hash = '';
      await navigator.clipboard.writeText(u.toString());
      toast('Link copiado! Válido enquanto você mantiver ativo.');
    } catch (e) { console.error(e); toast('Não foi possível gerar o link agora.'); }
  }

  var toastT = null;
  function toast(m) {
    var el = $('#fn-toast'); el.textContent = m; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, 2600);
  }

  // ── navegação ──────────────────────────────────────────────
  function pickSet(id) {
    st.set = id; st.bpage = 0; st.artist = ''; dexLimit = 300; pkEdit = false; pkSpecies = false;
    if (!SHARE) history.replaceState(null, '', '#' + id);
    loadCur(); computeView(); renderHero(); renderControls(); renderBody(); renderSide();
    closeSheet();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── eventos ────────────────────────────────────────────────
  var qT = null;
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'fn-q') {
      st.q = t.value; st.bpage = 0; $('#fn-qclear').hidden = !st.q;
      clearTimeout(qT); qT = setTimeout(function () { if (isDex(st.set)) renderBody(); else { computeView(); renderBody(); } }, 110);
    } else if (t.id === 'fn-tree-q') { filterTree(t.value); }
    else if (t.id === 'fn-dp-q') { renderDexPicker(t.value); }
    else if (t.id === 'fn-cp-q') { cbAddLimit = 60; renderCbAdd(t.value); }
    else if (t.id === 'fn-cb-dex-q') { renderCbIconResults(t.value); }
    else if (t.id === 'fn-ar-q') { renderArtists(t.value); }
    else if (t.id === 'fn-pks-q') { renderPkSpecies(t.value); }
    else if (t.id === 'fn-cb-color' || t.id === 'fn-cb-color-2') {
      var hexInp = $('#' + t.id + '-hex');
      if (hexInp) hexInp.value = t.value;
      var rst = $('#fn-overlay [data-act="cbcolorreset"]');
      if (rst) rst.dataset.reset = '0';
    }
    else if (t.id === 'fn-cb-color-hex' || t.id === 'fn-cb-color-2-hex') {
      var parsed = normHex(t.value);
      if (parsed) {
        var pickerInp = $('#' + t.id.replace('-hex', ''));
        if (pickerInp) pickerInp.value = parsed;
      }
      var rst2 = $('#fn-overlay [data-act="cbcolorreset"]');
      if (rst2) rst2.dataset.reset = '0';
    }
    else if (t.id === 'fn-cols') {
      st.cols = Number(t.value); LS.set('cols', st.cols);
      $('#fn-cols-v').textContent = st.cols;
      document.documentElement.style.setProperty('--fn-cols', st.cols);
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'fn-home-sort') {
      st.homeSort = t.value;
      LS.set('homeSort', st.homeSort);
      if (isHome(st.set)) renderBody();
    } else if (t.id === 'fn-sort') { st.sort = t.value; st.bpage = 0; computeView(); renderBody(); }
    else if (t.id === 'fn-dp-sort' && picker) { picker.sort = t.value; renderDexPicker((($('#fn-dp-q') || {}).value || '')); }
    else if (t.id === 'fn-dp-own' && picker) { picker.own = t.checked; renderDexPicker((($('#fn-dp-q') || {}).value || '')); }
    else if (t.id === 'fn-art') { st.artist = t.value; st.bpage = 0; computeView(); renderBody(); }
    else if (t.dataset.cond != null) {
      setCondSync(t.dataset.cond, t.dataset.ver, t.value);
      openCard(t.dataset.cond);
    }
    else if (t.dataset.lotcond != null) {
      var cLc = findCard(t.dataset.lotcond); if (!cLc) return;
      var keyLc = keyOf(st.set, cLc, t.dataset.ver);
      var idxLc = Number(t.dataset.idx);
      var listLc = lotsOf(keyLc).slice();
      if (listLc[idxLc]) {
        listLc[idxLc] = Object.assign({}, listLc[idxLc], { cond: t.value });
        saveLots(keyLc, listLc);
        afterMark(ck(cLc));
        openCard(ck(cLc));
      }
    }
    else if (t.dataset.orig != null) {
      var c = findCard(t.dataset.orig); if (!c) return;
      var key = keyOf(st.set, c, t.dataset.ver), e0 = entryOf(key);
      var meta = parseOriginsMeta(e0.origins);
      var plain = meta.plain.slice();
      plain[Number(t.dataset.i)] = t.value.trim();
      var cleanPlain = plain.filter(Boolean);
      setEntry(ck(c), t.dataset.ver, e0.qty, buildOriginsMeta(cleanPlain, meta.cond, meta.lots));
    }
    else if (t.dataset.lotorig != null) {
      var cLo = findCard(t.dataset.lotorig); if (!cLo) return;
      var keyLo = keyOf(st.set, cLo, t.dataset.ver);
      var idxLo = Number(t.dataset.idx);
      var listLo = lotsOf(keyLo).slice();
      if (listLo[idxLo]) {
        var origs = (listLo[idxLo].origins || []).slice();
        origs[Number(t.dataset.i)] = t.value.trim();
        listLo[idxLo] = Object.assign({}, listLo[idxLo], { origins: origs.filter(Boolean) });
        saveLots(keyLo, listLo);
      }
    }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button, [data-close], [data-act="cbedit"], [data-act="cbadd"], [data-act="pkedit"], [data-act="pkspecies"]');
    var secHeader = e.target.closest('[data-sec-toggle]');
    if (secHeader) {
      var sTitle = secHeader.dataset.secToggle;
      if (sTitle) {
        st.collapsedSecs[sTitle] = !st.collapsedSecs[sTitle];
        renderBody();
      }
      return;
    }
    if (!b) return;
    if (b.dataset.close != null) { closeSheet(); return; }
    if (b.dataset.mark != null) { toggleMark(b.dataset.mark, b.dataset.ver); return; }
    if (b.dataset.open != null) { openCard(b.dataset.open); return; }
    if (b.dataset.pick != null) { pickSet(b.dataset.pick); return; }
    if (b.dataset.st != null) { st.status = b.dataset.st; st.bpage = 0; renderControls(); if (isDex(st.set)) renderBody(); else { computeView(); renderBody(); } return; }
    if (b.dataset.v != null) { st.view = b.dataset.v; LS.set('view', st.view); renderControls(); renderBody(); return; }
    if (b.dataset.lg != null) { st.lang = b.dataset.lg; LS.set('lang', st.lang); loadCur(); computeView(); renderHero(); renderControls(); renderBody(); return; }
    if (b.dataset.progmode != null) {
      setProgMode(st.set, b.dataset.progmode);
      st.bpage = 0;
      if (isDex(st.set)) { loadCur(); }
      computeView();
      renderHero();
      renderBody();
      renderSide();
      return;
    }
    if (b.dataset.pocket != null) { st.pocket = b.dataset.pocket; LS.set('pocket', st.pocket); st.bpage = 0; renderBody(); return; }
    if (b.dataset.bnav != null) { var step = innerWidth >= 700 ? 2 : 1; st.bpage = Math.max(0, st.bpage + Number(b.dataset.bnav) * step); renderBody(); return; }
    if (b.dataset.dexpick != null) { openDexPicker(b.dataset.dexpick); return; }
    if (b.dataset.q != null) {
      var c = findCard(b.dataset.n); if (!c) return;
      var key = keyOf(st.set, c, b.dataset.ver), e0 = entryOf(key);
      var nextQty = Math.max(0, e0.qty + Number(b.dataset.q));
      if (nextQty === 0) {
        var remLots = lotsOf(key);
        if (remLots.length > 0) {
          var promoted = remLots[0];
          var restLots = remLots.slice(1);
          setEntry(ck(c), b.dataset.ver, promoted.qty, buildOriginsMeta(promoted.origins, promoted.cond, restLots));
        } else {
          setEntry(ck(c), b.dataset.ver, 0, []);
        }
      } else {
        setEntry(ck(c), b.dataset.ver, nextQty, e0.origins);
      }
      openCard(ck(c)); return;
    }
    if (b.dataset.lotadd != null) {
      var cLa = findCard(b.dataset.lotadd); if (!cLa) return;
      var keyLa = keyOf(st.set, cLa, b.dataset.ver);
      var listLa = lotsOf(keyLa).slice();
      listLa.push({ qty: 1, cond: '', origins: [] });
      saveLots(keyLa, listLa);
      afterMark(ck(cLa));
      openCard(ck(cLa));
      return;
    }
    if (b.dataset.lotq != null) {
      var cLq = findCard(b.dataset.n); if (!cLq) return;
      var keyLq = keyOf(st.set, cLq, b.dataset.ver);
      var idxLq = Number(b.dataset.idx);
      var listLq = lotsOf(keyLq).slice();
      if (listLq[idxLq]) {
        var nq = listLq[idxLq].qty + Number(b.dataset.lotq);
        if (nq <= 0) listLq.splice(idxLq, 1);
        else listLq[idxLq] = Object.assign({}, listLq[idxLq], { qty: Math.min(99, nq) });
        saveLots(keyLq, listLq);
        afterMark(ck(cLq));
        openCard(ck(cLq));
      }
      return;
    }
    if (b.dataset.lotdel != null) {
      var cLd = findCard(b.dataset.lotdel); if (!cLd) return;
      var keyLd = keyOf(st.set, cLd, b.dataset.ver);
      var idxLd = Number(b.dataset.idx);
      var listLd = lotsOf(keyLd).slice();
      if (listLd[idxLd]) {
        listLd.splice(idxLd, 1);
        saveLots(keyLd, listLd);
        afterMark(ck(cLd));
        openCard(ck(cLd));
      }
      return;
    }
    if (b.dataset.batch != null) { runBatch(b.dataset.batch === '1'); return; }
    if (b.dataset.blk != null) {
      var g = b.dataset.blk, o = openBlocks(), i = o.indexOf(g);
      if (i >= 0) o.splice(i, 1); else o.push(g);
      setOpenBlocks(o);
      $$('[data-blk-id="' + CSS.escape(g) + '"]').forEach(function (el) { el.classList.toggle('is-open'); el.querySelector('.fn-blk-h').setAttribute('aria-expanded', el.classList.contains('is-open')); });
      return;
    }
    if (b.id === 'fn-setbtn') { openSetPicker(); return; }
    if (b.id === 'fn-side-toggle') { st.sideCollapsed = !st.sideCollapsed; LS.set('sideCollapsed', st.sideCollapsed); renderSide(); return; }
    if (b.id === 'fn-qclear') { st.q = ''; $('#fn-q').value = ''; renderControls(); if (isDex(st.set)) renderBody(); else { computeView(); renderBody(); } $('#fn-q').focus(); return; }
    if (b.id === 'fn-focus') { st.focus = !st.focus; renderControls(); return; }
    if (b.id === 'fn-batch-btn') { openBatch(); return; }
    if (b.id === 'fn-export-btn') { openExport(); return; }
    if (b.dataset.act === 'tfocus') { st.tableFocus = !st.tableFocus; LS.set('tableFocus', st.tableFocus); renderBody(); return; }
    if (b.dataset.act === 'clear') { st.q = ''; st.status = 'all'; st.artist = ''; $('#fn-q').value = ''; renderControls(); if (isDex(st.set)) renderBody(); else { computeView(); renderBody(); } return; }
    if (b.dataset.act === 'wa') {
      var t = encodeURIComponent(listText());
      window.open('https://wa.me/?text=' + t, '_blank', 'noopener'); return;
    }
    if (b.dataset.act === 'copy') { navigator.clipboard.writeText(listText()).then(function () { toast('Lista copiada.'); }); return; }
    if (b.dataset.act === 'card') { progressCard(); return; }
    if (b.dataset.act === 'csv') { downloadCsv(); return; }
    if (b.dataset.act === 'share') { shareLink(); return; }
    if (b.dataset.act === 'dexnew') { openDexNew(); return; }
    if (b.dataset.act === 'dexcreate') { dexCreate(b.dataset.kind); return; }
    if (b.dataset.act === 'dexaskdelete') { askDexDelete(b.dataset.bid); return; }
    if (b.dataset.act === 'dexdelete') { dexDelete(b.dataset.bid); return; }
    if (b.dataset.act === 'dexchoose') { dexAssign(b.dataset.slotid, b.dataset.dset, b.dataset.dn); return; }
    if (b.dataset.act === 'dexclear') { dexAssign(b.dataset.slotid, null, null); return; }
    if (b.dataset.act === 'dexfill') { dexAutoFill(); return; }
    if (b.dataset.act === 'dexmore') { dexLimit += 300; renderBody(); return; }
    if (b.dataset.act === 'fav') { toggleFav(b.dataset.n); return; }
    if (b.dataset.act === 'cbmember') { openCbMember(b.dataset.n); return; }
    if (b.dataset.act === 'cbtoggle') { cbToggleFromSheet(b.dataset.bid, b.dataset.n); return; }
    if (b.dataset.act === 'cbnew') { openCbNew(b.dataset.withn); return; }
    if (b.dataset.act === 'cbcolorreset') {
      var p1 = $('#fn-cb-color'), h1 = $('#fn-cb-color-hex');
      var p2 = $('#fn-cb-color-2'), h2 = $('#fn-cb-color-2-hex');
      if (p1) p1.value = '#a855f7';
      if (h1) h1.value = '#a855f7';
      if (p2) p2.value = '#06d6a0';
      if (h2) h2.value = '#06d6a0';
      b.dataset.reset = '1';
      toast('Cores padrão selecionadas.');
      return;
    }
    if (b.dataset.act === 'cbdexpick') { setCbIconDex(b.dataset.dex); return; }
    if (b.dataset.act === 'cbdexclear') { setCbIconDex(0); return; }
    if (b.dataset.act === 'cbcreate') { cbCreate(b.dataset.withn); return; }
    if (b.dataset.act === 'cbpreset') { cbPreset(b.dataset.key); return; }
    if (b.dataset.act === 'cbedit') { e.preventDefault(); openCbEdit(); return; }
    if (b.dataset.act === 'cbsave') { cbSaveEdit(); return; }
    if (b.dataset.act === 'cbaskdelete') { askCbDelete(); return; }
    if (b.dataset.act === 'cbdelete') { cbDelete(); return; }
    if (b.dataset.act === 'cbadd') { e.preventDefault(); openCbAdd(); return; }
    if (b.dataset.act === 'cbaddlang') {
      cbAddLang = b.dataset.lang || 'pt';
      cbAddLimit = 60;
      $$('#fn-cp-lang button').forEach(function (btn) { btn.classList.toggle('is-on', btn === b); });
      renderCbAdd((($('#fn-cp-q') || {}).value || ''));
      return;
    }
    if (b.dataset.act === 'cbaddmore') { cbAddLimit += 60; renderCbAdd((($('#fn-cp-q') || {}).value || '')); return; }
    if (b.dataset.act === 'cbpick') { cbPick(b.dataset.set, b.dataset.cn, b.dataset.lang); return; }
    if (b.dataset.act === 'cbbatch') { openCbBatchAdd(b.dataset.bid); return; }
    if (b.dataset.act === 'cbbatchrun') { runCbBatchAdd(); return; }
    if (b.dataset.act === 'cbbatchrem') { openCbBatchRemove(b.dataset.bid); return; }
    if (b.dataset.act === 'cbbatchremrun') { runCbBatchRemove(); return; }
    if (b.dataset.act === 'cbbatchremundo') { runUndoBatchRemove(); return; }
    if (b.dataset.act === 'artists') { openArtists(); return; }
    if (b.dataset.act === 'artbinder') { artistBinder(b.dataset.artist); return; }
    if (b.dataset.act === 'pknew') { openPkNew(); return; }
    if (b.dataset.act === 'pksize') { $$('#fn-pk-size button').forEach(function (x) { x.classList.toggle('is-on', x === b); }); return; }
    if (b.dataset.act === 'pkcreate') { pkCreate(); return; }
    if (b.dataset.act === 'pkedit') { e.preventDefault(); pkEdit = !pkEdit; renderHero(); renderBody(); return; }
    if (b.dataset.act === 'pkslot') { pkSlotTap(Number(b.dataset.pkpage), Number(b.dataset.pkslot)); return; }
    if (b.dataset.act === 'pkaddpage') { pkAddPage(); return; }
    if (b.dataset.act === 'pkchange') { openPkPicker(); return; }
    if (b.dataset.act === 'pkremove') { pkRemove(); return; }
    if (b.dataset.act === 'pkplace') { pkPlace(b.dataset.set, b.dataset.cn, b.dataset.ver); return; }
    if (b.dataset.act === 'pkspecies') { e.preventDefault(); openPkSpecies(); return; }
    if (b.dataset.act === 'pkspecpick') { pkPickSpecies(Number(b.dataset.dex), b.dataset.name); return; }
  });
  $('#fn-overlay').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeSheet(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSheet();
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA' && $('#fn-overlay').hidden) {
      e.preventDefault(); $('#fn-q').focus();
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.dataset && e.target.dataset.secToggle) {
      e.preventDefault();
      var sTitle = e.target.dataset.secToggle;
      st.collapsedSecs[sTitle] = !st.collapsedSecs[sTitle];
      renderBody();
    }
  });
  var rszT = null;
  window.addEventListener('resize', function () {
    clearTimeout(rszT); rszT = setTimeout(function () { if (st.view === 'binder' || isPk(st.set)) renderBody(); }, 180);
  });

  // ── modo link compartilhado (?s=token) ─────────────────────
  async function loadShared(tok) {
    try {
      if (typeof sbClient === 'undefined' || !sbClient) return false;
      var r = await sbClient.rpc('get_shared_collection', { p_token: tok });
      var row = Array.isArray(r.data) ? r.data[0] : r.data;
      if (r.error || !row) return false;
      var keys = new Set(), entries = new Map(), dexAnyKeys = new Map();
      (row.cards || []).forEach(function (c) {
        if (!c || !c.key) return;
        keys.add(c.key);
        entries.set(c.key, { qty: c.qty || 1, origins: Array.isArray(c.origins) ? c.origins : [] });
        var m = String(c.key).match(/^dex-[^:]+:(.+)$/);
        if (m && !dexAnyKeys.has(m[1])) dexAnyKeys.set(m[1], c.key);
      });
      var isDexShare = row.set_id === 'masterdex', isCustom = row.set_id === 'custom', binder = null;
      if (isDexShare || isCustom) {
        var raw = Array.isArray(row.card_ids) ? row.card_ids : [];
        var meta = raw.filter(function (x) { return x && x._dex_meta; })[0];
        var refs = raw.filter(function (x) { return x && x.set && !x.empty && !x._dex_meta; });
        var fc = isDexShare ? { type: 'masterdex' } : { type: 'manual' };
        if (meta) { fc.dexFrom = meta.dexFrom; fc.dexTo = meta.dexTo; }
        binder = { id: 'shared', name: row.set_title || (isDexShare ? 'Pokédex' : 'Fichário'), filter_config: fc, card_ids: refs };
        if (meta && meta.progMode === 'forms') {
          setProgMode('dex:shared', 'forms');
        }
      }
      SHARE = { keys: keys, entries: entries, dexAnyKeys: dexAnyKeys, dex: isDexShare, custom: isCustom, binder: binder };
      st.set = isDexShare ? 'dex:shared' : isCustom ? 'cb:shared' : row.set_id;
      var b = $('#fn-share-banner');
      if (b) { b.hidden = false; b.innerHTML = 'Coleção compartilhada · <b>' + esc(row.set_title || row.set_id) + '</b> · somente leitura <a href="fichario.html">Abrir a minha</a>'; }
      var acc = $('#fn-acc'); if (acc) acc.hidden = true;
      return true;
    } catch (e) { console.error(e); return false; }
  }

  // ── arranque e sincronização com o app.js ──────────────────
  var booted = false;
  function refreshAll() {
    if (!booted) return;
    if (Date.now() - lastManualSaveTs < 1500) {
      return;
    }
    var hasDirtyManual = Object.keys(manualSaveQueues).some(function (bid) {
      return manualSaveQueues[bid] && (manualSaveQueues[bid].inFlight || manualSaveQueues[bid].dirty);
    });
    if (hasDirtyManual) {
      return;
    }
    progCache = {}; loadCur(); computeView(); renderHero(); renderControls(); renderBody(); renderSide();
    if (!SHARE && loggedIn()) {
      var acc = $('#fn-acc');
      if (acc) acc.innerHTML = '<a href="./" title="Voltar ao site clássico">Modo clássico</a>';
    }
  }
  function boot() {
    if (booted || !engineReady()) return;
    booted = true;
    var tok = new URLSearchParams(location.search).get('s');
    var ready = tok ? loadShared(tok) : Promise.resolve(false);
    ready.then(function (ok) {
      if (tok && !ok) toast('Link não encontrado ou expirado.');
      if (!SHARE && !SET_CATALOG.some(function (x) { return x.id === st.set; }) && !isDex(st.set) && !isCb(st.set) && !isPk(st.set) && !isHome(st.set)) st.set = 'home';
      loadCur(); computeView(); renderHero(); renderControls(); renderBody(); renderSide();
      cleanupAndEnsureNatDex();
      setInterval(refreshAll, 3000);
      window.addEventListener('focus', refreshAll);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshAll(); });
    });
  }

  // espera o app.js terminar de carregar os catálogos (deferred / async)
  var wait = setInterval(function () { if (engineReady()) { clearInterval(wait); boot(); } }, 60);
  setTimeout(function () { clearInterval(wait); if (!booted) { $('#fn-body').innerHTML = '<div class="fn-empty">Não foi possível carregar os catálogos. Recarregue a página.</div>'; } }, 15000);
})();
