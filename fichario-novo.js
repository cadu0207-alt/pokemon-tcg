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
        var c = scope.byDex && scope.byDex[sp.dex];
        if (!c) return;
        slotsOf(scope.id, c).forEach(function (s) {
          var sid = c._set || sidOf(scope.id, c);
          var k = resolveDexKey(bid, sid, c.n, s.ver);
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
    if (isCb(target)) {
      var b = cbBinder(target);
      return 'cb:' + String((b && b.id) || String(target).replace(/^cb:/, ''));
    }
    return 'set:' + setKey(target);
  }

  function getProgMode(id) {
    var map = st.progModes || {};
    var k = progScopeId(id);
    return map[k] === 'cards' ? 'cards' : 'slots';
  }

  function setProgMode(id, mode) {
    var m = mode === 'cards' ? 'cards' : 'slots';
    var next = Object.assign({}, st.progModes || {});
    next[progScopeId(id)] = m;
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
  function dexSlotKey(dexId, sid, n, ver) {
    var base = slotKey(sid + ':', n, ver);
    return 'dex-' + String(dexId || 'shared') + ':' + base;
  }
  function resolveDexKey(dexId, sid, n, ver) {
    var base = slotKey(sid + ':', n, ver);
    if (dexId && has('dex-' + String(dexId) + ':' + base)) return 'dex-' + String(dexId) + ':' + base;
    if (has('dex-shared:' + base)) return 'dex-shared:' + base;
    if (SHARE && SHARE.dexAnyKeys) {
      var hit = SHARE.dexAnyKeys.get(base);
      if (hit) return hit;
    }
    return null;
  }
  function hasDexSlot(dexId, sid, n, ver) {
    return !!resolveDexKey(dexId, sid, n, ver);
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
  var dupSuffix = (c && c._dupIdx > 0) ? ('#d' + c._dupIdx) : '';
  return slotKey(sid + ':', nStr + dupSuffix, ver);
}

function keyOf(id, c, ver) {
  var sid = sidOf(id, c);
  if (isDex(id)) {
    var bid = String(id || '').replace(/^dex:/, '') || (cur.binder && cur.binder.id) || 'shared';
    // Em modo compartilhado (leitura), resolve onde a marcação está salva
    if (SHARE) {
      var resolved = resolveDexKey(bid, sid, String(c.n), ver);
      return resolved || dexSlotKey(bid, sid, String(c.n), ver);
    }
    // Em edição/uso normal, grava sempre na chave isolada desta Pokédex
    return dexSlotKey(bid, sid, String(c.n), ver);
  }
  var mb = activeManualBinder(id);
  if (mb) {
    return 'mcb:' + String(mb.id) + ':' + manualSlotKey(sid, c, ver);
  }
  // Favoritos (cb:*) e Pokémon (pk:*) continuam usando a chave da coleção principal
  if (isCb(id) || isPk(id)) {
    return slotKey(sid + ':', String(c.n), ver);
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
  function lgOf(id, c) { return c && c._k ? 'pt' : effLang(sidOf(id, c)); }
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
  function dexRange(b) { var f = b.filter_config || {}; return { from: f.dexFrom || 1, to: f.dexTo || (typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL.length : 1025) }; }  function dexResolve(b) {
    var memo = {}, cards = [], byDex = {}, miss = 0;
    (b.card_ids || []).forEach(function (r) {
      if (!(r.set in memo)) { try { memo[r.set] = SET_CARDS_MAP[r.set]() || []; } catch (e) { memo[r.set] = []; } }
      var card = memo[r.set].filter(function (x) { return String(x.n) === String(r.n); })[0];
      if (!card) { miss++; return; }
      var c = Object.assign({}, card, { _set: r.set, _k: r.set + '~' + card.n, _dex: Number(r.dex) });
      cards.push(c); byDex[c._dex] = c;
    });
    return { cards: cards, byDex: byDex, pending: miss };
  }
  function loadDex() {
    var b = dexBinder(st.set);
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.species = [];
    if (!b || typeof POKEDEX_NACIONAL === 'undefined') { cur.d = null; cur.cards = []; return; }
    var r = dexResolve(b), rg = dexRange(b);
    cur.cards = r.cards; cur.byDex = r.byDex; cur.pending = r.pending;
    cur.species = POKEDEX_NACIONAL.filter(function (sp) { return sp.dex >= rg.from && sp.dex <= rg.to; });
    cur.d = { label: b.name, cards: r.cards, sections: [], dex: true };
    if (DEMO && !demoSet.size) cur.cards.forEach(function (c) { slotsOf(st.set, c).forEach(function (s) { if (window.__fnSeed() < 0.45) demoSet.add(keyOf(st.set, c, s.ver)); }); });
  }
  function dexOwned(c) {
    if (!c) return false;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var sid = c._set || sidOf(st.set, c);
    return slotsOf('', c).some(function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver) || has(keyOf(st.set, c, s.ver));
    });
  }
  function dexCalc(b) {
    var r = dexResolve(b), rg = dexRange(b), totSp = rg.to - rg.from + 1, ownSp = 0, filled = 0, gotSlots = 0, totSlots = 0;
    r.cards.forEach(function (c) {
      filled++;
      var sl = slotsOf('', c), any = false;
      var bid = b.id || 'shared';
sl.forEach(function (s) {
  totSlots++;
  if (hasDexSlot(bid, c._set, c.n, s.ver) || has(keyOf('dex:' + bid, c, s.ver))) { gotSlots++; any = true; }
});
      if (any) ownSp++;
    });
    var pct = 0;
    if (totSp > 0) {
      var spFrac = ownSp / totSp;
      var slotFrac = filled > 0 ? (ownSp / filled) * (filled / totSp) : 0;
      pct = Math.round(Math.max(spFrac * 100, slotFrac * 100));
      if (ownSp > 0 && pct === 0) pct = 1;
    }
    return { got: ownSp, tot: totSp, filled: filled, gotSlots: gotSlots, totSlots: totSlots, pct: pct, pending: r.pending };
  }
  function dexProg(b) {
    var key = 'dex:' + b.id; if (progCache[key] !== undefined) return progCache[key];
    var c = dexCalc(b);
    var out = { got: c.got, tot: c.tot, filled: c.filled, gotSlots: c.gotSlots, totSlots: c.totSlots, pct: c.pct };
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
    var check = function (s) {
      return hasDexSlot(bid, sid, c.n, s.ver) || has(keyOf(st.set, c, s.ver));
    };
    return getProgMode(st.set) === 'cards' ? sl.some(check) : sl.every(check);
  }
  function dexVisible() {
    var words = normTxt(st.q).split(/\s+/).filter(Boolean), out = [];
    cur.species.forEach(function (sp) {
      var c = cur.byDex[sp.dex], col = dexCardCollected(c);
      if (words.length) {
        var hay = normTxt(sp.name + ' ' + sp.dex + (c ? ' ' + c.name + ' ' + c.n + ' ' + c._set + ' ' + setLabelOf(c._set) : ''));
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return;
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
    return '<article class="fn-card is-miss fn-ph" data-dexph="' + sp.dex + '"><button type="button" class="fn-img" data-dexpick="' + sp.dex + '" aria-label="Escolher a carta de ' + esc(sp.name) + '">' + artImg(sp.dex) +
      '<span class="fn-dexn">#' + sp.dex + '</span></button><div class="fn-meta"><span class="fn-name">' + esc(sp.name) + '</span></div>' +
      '<div class="fn-sub"><span>sem carta escolhida</span></div><div class="fn-vers"><button type="button" class="fn-ver" data-dexpick="' + sp.dex + '">+ Escolher carta</button></div></article>';
  }
  function renderDex() {
    if (!cur.binder) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para ver a sua Pokédex.') + '</div>';
    var vis = dexVisible(); if (!vis.length) return '<div class="fn-empty">Nenhuma espécie com esse filtro.</div>';
    if (st.view === 'binder') return renderBinder(vis);
    if (st.view === 'table') return renderTable(vis);

    if (!isRegionalDexBinder(cur.binder)) {
      var secs = dexSections(vis);
      return secs.map(function (s) {
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[s.title]);
        var got = 0, tot = s.items.length;
        s.items.forEach(function (x) { if (x.c && dexOwned(x.c)) got++; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(s.title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<span>' + got + '/' + tot + ' espécies</span>' +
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
    var b = cur.binder, t = cur.species.length, own = 0, empty = 0, gotSlots = 0, totSlots = 0;
    var bid = (b && b.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    cur.species.forEach(function (sp) {
      var c = cur.byDex[sp.dex]; if (!c) { empty++; return; }
      var sl = slotsOf(st.set, c), any = false;
      sl.forEach(function (s) {
        totSlots++;
        if (hasDexSlot(bid, c._set || sidOf(st.set, c), c.n, s.ver) || has(keyOf(st.set, c, s.ver))) {
          gotSlots++;
          any = true;
        }
      });
      if (any) own++;
    });
    var chosen = t - empty;
    var pct = t ? Math.round(Math.max((own / t) * 100, chosen > 0 ? (own / chosen) * (chosen / t) * 100 : 0)) : 0;
    if (own > 0 && pct === 0) pct = 1;
    var name = b ? b.name.replace(/^[^\wÀ-ú(]+/, '') : 'Pokédex';
    $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1>' + esc(name) + '</h1><p class="fn-hero-sub">Pokédex · ' + t + ' espécies · progresso isolado desta Pokédex</p></div><div class="fn-pct">' + pct + '<small>%</small></div></div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' + (b ? '<span><b>' + own + '</b>/' + t + ' espécies</span><span>Com carta escolhida <b>' + chosen + '</b></span>' + (empty ? '<span>Vagas sem carta <b>' + empty + '</b></span>' : '') : '<span>' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para carregar a sua Pokédex.') + '</span>') + condCountsHtml({ kind: 'dex', id: st.set, bid: bid, species: cur.species, byDex: cur.byDex }) + '</div>' +
      (b && !SHARE ? '<div class="fn-hero-links"><a href="#" data-act="cbedit">' + I('pencil', 14) + ' Editar fichário</a></div>' : '');
    $('#fn-setbtn-emoji').innerHTML = b ? bIco(b, 22, 'masterdex') : MD_ICO('pokedex', { size: 22 }); $('#fn-setbtn-code').textContent = 'Pokédex'; $('#fn-setbtn-name').textContent = name;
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
        var subNat = 'Nacional · 1025 espécies' + (natBinders.length > 1 ? ' · ' + binderCardCount(nb) + ' cartas' : '');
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
      var sub = g ? (g.label + ' · ' + (g.to - g.from + 1) + ' espécies') : ('#' + rg.from + '–#' + rg.to);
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

  function dexCands(d) {
    var list = (dexIndex()[d] || []).slice();
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var rank = function (x) { var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }), own = slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver); }); return own ? 0 : 1; };
    list.sort(function (a, b) { var ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb; var pa = a.c.price || 1e9, pb = b.c.price || 1e9; return ra === 0 ? (b.c.price || 0) - (a.c.price || 0) : pa - pb; });
    return list;
  }
  function openDexPicker(d) {
    if (!cur.binder) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para escolher cartas.'); return; }
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var sp = cur.species.filter(function (x) { return x.dex === d; })[0] || { dex: d, name: '#' + d };
    picker = { dex: d, list: dexCands(d), name: sp.name, sort: 'price-asc', own: false };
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
    var words = normTxt(q).split(/\s+/).filter(Boolean), cur0 = cur.byDex[picker.dex];
    var order = {}; SET_CATALOG.forEach(function (x, i) { order[x.id] = i; });
    var rows = picker.list.map(function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      return { x: x, c: c, own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver); }), hay: normTxt(x.c.name + ' ' + x.c.n + ' ' + x.set + ' ' + setLabelOf(x.set) + ' ' + (x.c.rare || '')) };
    });
    var items = rows.filter(function (r) { return (!picker.own || r.own) && words.every(function (w) { return r.hay.indexOf(w) >= 0; }); });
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
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="dexchoose" data-dex="' + picker.dex + '" data-dset="' + esc(x.set) + '" data-dn="' + esc(x.c.n) + '" title="' + esc(i18n(c, '').name) + ' — ' + esc(x.set.toUpperCase()) + ' #' + esc(x.c.n) + '">' +
        '<span class="im"><img loading="lazy" decoding="async" alt="' + esc(i18n(c, '').name) + '" src="' + esc(im) + '">' + (on || r.own ? '<span class="bdg">' + (on ? '<em class="cur">atual</em>' : '') + (r.own ? '<em class="own">tenho</em>' : '') + '</span>' : '') + '</span>' +
        '<span class="tx"><b>' + esc(i18n(c, '').name) + '</b><small>' + esc(setLabelOf(x.set).split('—')[0].trim()) + ' · #' + esc(x.c.n) + '</small><small>' + esc(rareLabel(x.c.rare)) + '</small></span><span class="pr">' + esc(priceFmt(c, '')) + '</span></button>';
    }).join('');
    if (items.length > 120) html += '<div class="fn-empty">Mostrando 120 de ' + items.length + '. Refine a busca.</div>';
    box.innerHTML = html;
    var foot = $('#fn-dp-foot');
    if (foot) foot.innerHTML = cur0 ? '<button type="button" class="fn-dp-clear" data-act="dexclear" data-dex="' + picker.dex + '">' + I('trash', 14) + ' deixar esta vaga vazia (volta para a imagem padrão)</button>' : '';
  }
  var dexBusy = false;
  async function dexAssign(d, set, n) {
    var b = cur.binder; if (!b || dexBusy) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    dexBusy = true;
    try {
      var ids = (b.card_ids || []).filter(function (r) { return Number(r.dex) !== Number(d); });
      if (set) ids.push({ set: set, n: n, dex: d });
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
    var b = cur.binder, vis = dexVisible(), got = 0;
    var rows = vis.map(function (x) {
      var own = dexOwned(x.c); if (own) got++;
      return (own ? '✅' : '❌') + ' *' + x.sp.dex + '* ' + x.sp.name + (x.c ? ' — ' + i18n(x.c, st.set).name + ' _(' + setLabelOf(x.c._set).split('—')[0].trim() + ' #' + x.c.n + ')_' : '');
    });
    return '🎩✨ *' + (b ? b.name : 'Pokédex') + '* ✨🎩\n' + filterLabel() + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 Espécies: *' + got + '/' + vis.length + '*';
  }
  function dexShareRefs() {
    var byDex = {};
    (cur.binder.card_ids || []).forEach(function (r) { byDex[Number(r.dex)] = r; });
    return cur.species.map(function (sp) { var r = byDex[sp.dex]; return r ? { set: r.set, n: r.n, dex: sp.dex } : { dex: sp.dex, name: sp.name, empty: true }; });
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
  function hasRef(b, sid, n) { return (b.card_ids || []).some(function (r) { return r.set === sid && String(r.n) === String(n); }); }
  async function cbSave(p) {
    if (DEMO) {
      var isP = p.filter_config && p.filter_config.type === 'pokemon', arr = isP ? (pkBinders(), demoPk) : demoCb;
      if (!p.id) { p = Object.assign({}, p, { id: 'demo' + (++demoSeq) }); arr.unshift(p); }
      else { var i = arr.findIndex(function (x) { return x.id === p.id; }); if (i >= 0) arr[i] = p; }
      return p;
    }
    if (typeof saveCustomBinder !== 'function') return null;
    return await saveCustomBinder(p);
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
      rawCards.push(Object.assign({}, card, { _set: r.set, _setId: r.set, _k: r.set + '~' + card.n }));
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
  }  function cbKind(b) { return cbIsFav(b) ? 'Favoritas de todas as coleções' : cbType(b) === 'preset' ? 'Sugestão temática' : cbType(b) === 'artist' ? 'Fichário por artista' : 'Fichário personalizado'; }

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
(!SHARE ? '<div class="fn-hero-links">' + (manual ? (t.cards > 0 ? '<a href="#" data-act="cbadd">' + I('pencil', 14) + ' Editar cartas</a>' : '<a href="#" data-act="cbadd">' + I('plus', 14) + ' Adicionar cartas</a>') : '') + '<a href="#" data-act="cbedit">' + I('settings', 14) + ' Editar fichário</a></div>' : '');    $('#fn-setbtn-emoji').innerHTML = bIco(b, 22); $('#fn-setbtn-code').textContent = cbIsFav(b) ? 'Favoritos' : isArtistBinder ? 'Artista' : 'Personalizado'; $('#fn-setbtn-name').textContent = nm;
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

  function renderHome() {
    var out = '';
    if (!SHARE && !loggedIn() && !DEMO) return '<div class="fn-empty">Entre no MyDeck para ver e montar os seus fichários. <a href="./">Entrar</a></div>';

    var geraisTiles = '', geraisCount = 0, fav = favBinder();
    cbSorted().forEach(function (b) {
      var p = cbProg(b), nm = plainName(b.name) || 'Sem nome';
      geraisTiles += homeTile('cb:' + b.id, bIco(b, 24), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · ' + cbKind(b), p.pct, b);
      geraisCount++;
    });
    pkBinders().forEach(function (b) {
      var p = pkProg(b), nm = plainName(b.name) || 'Sem nome';
      geraisTiles += homeTile('pk:' + b.id, pkIco(b, 24), nm, p.filled + ' carta' + (p.filled === 1 ? '' : 's') + ' · Pokémon', p.pct, b);
      geraisCount++;
    });
    if (!fav) {
      geraisTiles += '<div class="fn-hcard is-hint"><span class="em">' + I('star', 24) + '</span><span class="tx"><b>Favoritos</b><small>Abra uma carta e toque em “Favoritar”: o fichário Favoritos aparece aqui.</small></span></div>';
    }

    var dexTiles = '', dexList = dexBinders();
    dexList.forEach(function (b) {
      var p = dexProg(b), nm = b.name.replace(/^[^\wÀ-ú(]+/, '');
      dexTiles += homeTile('dex:' + b.id, bIco(b, 24, 'masterdex'), nm, 'Pokédex · ' + p.got + '/' + p.tot, p.pct, b);
    });

    var artTiles = '', artList = artBinders();
    artList.forEach(function (b) {
      var p = cbProg(b), nm = plainName(b.name) || 'Artista';
      artTiles += homeTile('cb:' + b.id, bIco(b, 24, 'artist'), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · Artista', p.pct, b);
    });

    out += '<h2 class="fn-home-h">Personalizados</h2>';
    out += homeSubSection('__home_gerais', 'Gerais', geraisTiles, geraisCount);
    out += homeSubSection('__home_dex', 'Pokédex', dexTiles, dexList.length,
      '<button type="button" class="fn-hcard is-hint" style="cursor:pointer" data-act="dexnew"><span class="em">' + MD_ICO('pokedex', { size: 24 }) + '</span><span class="tx"><b>Criar Pokédex</b><small>Monte seu fichário nacional ou por região.</small></span></button>');
    out += homeSubSection('__home_art', 'Artistas', artTiles, artList.length,
      '<button type="button" class="fn-hcard is-hint" style="cursor:pointer" data-act="artists"><span class="em">' + MD_ICO('palette', { size: 24 }) + '</span><span class="tx"><b>Adicionar artista</b><small>Acompanhe todas as cartas de um ilustrador.</small></span></button>');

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
    if (favKeyCache.ref !== ids) favKeyCache = { ref: ids, set: new Set(ids.map(function (r) { return r.set + ':' + r.n; })) };
    return favKeyCache.set;
  }
  function isFav(c) { return favKeys().has(sidOf(st.set, c) + ':' + c.n); }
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
  async function cbToggleRef(b, sid, n) {
    var was = hasRef(b, sid, n);
    var ids = (b.card_ids || []).filter(function (r) { return !(r.set === sid && String(r.n) === String(n)); });
    if (!was) ids.push({ set: sid, n: String(n) });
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
    openSheet('<p class="fn-note">' + esc(i18n(c, st.set).name) + ' · #' + esc(c.n) + '</p><div class="fn-dp">' + rows + '</div>', 'Guardar em fichário');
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

 // ── criar / editar / excluir ──
  function cbColorRowHtml(c1, c2, isDefault) {
    return '<div class="fn-row fn-color-row">' +
      '<label>Cor da gaveta<input type="color" id="fn-cb-color" value="' + esc(c1) + '"></label>' +
      '<button type="button" class="fn-btn is-alt fn-color-reset" data-act="cbcolorreset" data-reset="' + (isDefault ? '1' : '0') + '" title="Voltar para as cores padrão">' + I('undo', 14) + ' Padrão</button>' +
      '<label>Cor do nome<input type="color" id="fn-cb-color-2" value="' + esc(c2) + '"></label>' +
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
    var color1 = isReset ? '' : (($('#fn-cb-color') || {}).value || '');
    var color2 = isReset ? '' : (($('#fn-cb-color-2') || {}).value || '');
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
    var nextColor1 = isReset ? '' : (($('#fn-cb-color') || {}).value || '');
    var nextColor2 = isReset ? '' : (($('#fn-cb-color-2') || {}).value || '');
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
        var lbl = setLabelOf(sid); cs.forEach(function (c) { out.push({ set: sid, c: c, hay: normTxt(c.name + ' ' + (c.nameEn || '') + ' ' + c.n + ' ' + sid + ' ' + lbl + ' ' + (c.rare || '')) }); });
      });
    } catch (e) { }
    return (cbAllIdx = out);
  }
  var cbPickBid = null, cbAddLimit = 60;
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
    openSheet(
      '<div class="fn-form">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:8px;flex-wrap:wrap">' +
          '<label style="flex:1;min-width:180px;margin:0">Buscar carta<input id="fn-cp-q" type="search" placeholder="nome, número ou coleção…" autocomplete="off" style="margin-top:6px"></label>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="fn-btn is-alt" style="width:auto;margin:0;display:inline-flex;align-items:center;gap:6px;white-space:nowrap" data-act="cbbatch" data-bid="' + esc(b.id) + '">' + I('layers', 14) + ' Adicionar cartas em lote</button>' +
            removeBatchBtn +
          '</div>' +
        '</div>' +
      '</div><div class="fn-dp" id="fn-cp"></div>',
      (hasCards ? 'Editar cartas · ' : 'Adicionar a ') + plainName(b.name),
      function (ov) { var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.add('fn-sheet-wide'); }
    );
    renderCbAdd('');
  }
  function renderCbAdd(q) {
    var box = $('#fn-cp'), b = cbById(cbPickBid); if (!box || !b) return;
    var words = normTxt(q).split(/\s+/).filter(Boolean);
    if (!words.length || normTxt(q).length < 2) { box.innerHTML = '<div class="fn-empty">Digite pelo menos 2 letras (ex.: “pikachu”, “charizard 125” ou “caos”).</div>'; return; }
    var items = cbAll().filter(function (x) { return words.every(function (w) { return x.hay.indexOf(w) >= 0; }); });
    if (!items.length) { box.innerHTML = '<div class="fn-empty">Nenhuma carta com essa busca.</div>'; return; }
    var shown = items.slice(0, cbAddLimit);
    var rem = items.length - shown.length;
    box.innerHTML = shown.map(function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }), on = hasRef(b, x.set, x.c.n);
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="cbpick" data-set="' + esc(x.set) + '" data-cn="' + esc(x.c.n) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '"><span class="tx"><b>' + esc(i18n(c, '').name) + (on ? ' ✓' : '') + '</b><small>' + esc(setLabelOf(x.set).split('—')[0].trim()) + ' · #' + esc(x.c.n) + ' · ' + esc(rareLabel(x.c.rare)) + '</small></span><span class="pr">' + esc(on ? 'tirar' : '+ guardar') + '</span></button>';
    }).join('') + (rem > 0 ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="cbaddmore">Mostrar mais (' + rem + ' ' + (rem === 1 ? 'carta' : 'cartas') + ')</button></div>' : '');
  }

  async function cbPick(sid, cn) {
    var b = cbById(cbPickBid);
    if (!b || cbBusy) return;
    cbBusy = true;
    try {
      var res = await cbToggleRef(b, sid, cn);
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

  // Coleta cartas por coleção principal (respeitando idioma da coleção quando aplicável)
function batchCardsBySet(sid) {
  if (!sid || !SET_CARDS_MAP || !SET_CARDS_MAP[sid]) return [];
  var cs = [];
  try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return []; }
  var out = [], seen = {};
  cs.forEach(function (c) {
    if (!c || c.n == null) return;
    var nStr = String(c.n);
    if (seen[nStr]) return;
    seen[nStr] = true;
    out.push({ set: sid, n: nStr, c: c });
  });
  return out;
}

// Coleta todas as cartas de um Pokémon pelo nome (normalizado, sem acentos)
function batchCardsByPokemonName(pokemonQuery) {
  var qNorm = normTxt(pokemonQuery).trim();
  if (!qNorm) return [];
  var words = qNorm.split(/\s+/).filter(Boolean);
  var out = [], seen = {};
  try {
    Object.keys(SET_CARDS_MAP).forEach(function (sid) {
      if (isLangCopy(sid)) return; // evita duplicar cópias JP/CN na busca geral por nome
      var cs = [];
      try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
      cs.forEach(function (c) {
        if (!c || c.n == null) return;
        var hay = normTxt((c.name || '') + ' ' + (c.nameEn || ''));
        var matches = words.every(function (w) { return hay.indexOf(w) >= 0; });
        if (!matches) return;
        var key = sid + ':' + String(c.n);
        if (seen[key]) return;
        seen[key] = true;
        out.push({ set: sid, n: String(c.n), c: c });
      });
    });
  } catch (e) { }
  return out;
}

// Salva em lote no fichário manual sem duplicar cartas já existentes
async function cbBatchAddRefs(bid, candidateRefs) {
  var b = cbById(bid);
  if (!b || cbType(b) !== 'manual') return null;
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return null; }
  if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para adicionar cartas.'); return null; }
  if (cbBusy) return null;

  var existing = Array.isArray(b.card_ids) ? b.card_ids.slice() : [];
  var added = 0;

  candidateRefs.forEach(function (item) {
    var sid = item.set, nStr = String(item.n);
    var alreadyInList = existing.some(function (r) { return r.set === sid && String(r.n) === nStr; });
    if (!alreadyInList && !hasRef(b, sid, nStr)) {
      existing.push({ set: sid, n: nStr });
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

// Guarda a coleção selecionada na janela de lote
var batchSelectedSetId = '';

// Adicionar cartas em lote por coleção ou pokémon
function openCbBatchAdd(bid) {
  var targetBid = bid || cbPickBid || (cur.binder && cur.binder.id);
  var b = cbById(targetBid);
  if (!b || cbType(b) !== 'manual') return;
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
  if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para adicionar cartas.'); return; }

  cbPickBid = String(b.id);
  var allSets = (SET_CATALOG || []).filter(function (s) { return !isLangCopy(s.id); });
  if (!batchSelectedSetId || !allSets.some(function (s) { return s.id === batchSelectedSetId; })) {
    batchSelectedSetId = allSets[0] ? allSets[0].id : '';
  }

  var html =
    '<div class="fn-form">' +
      '<div class="fn-seg" role="group" aria-label="Modo de lote" id="fn-batch-mode-seg">' +
        '<button type="button" class="is-on" data-batchmode="set">Coleção principal</button>' +
        '<button type="button" data-batchmode="pokemon">Nome de Pokémon</button>' +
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

  function renderBatchSetList(filterText) {
    var listEl = $('#fn-batch-set-list');
    if (!listEl) return;
    var words = normTxt(filterText).split(/\s+/).filter(Boolean);

    var filtered = allSets.filter(function (s) {
      if (!words.length) return true;
      var hay = normTxt((s.label || '') + ' ' + s.id + ' ' + blockTitle(s.series || ''));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div class="fn-empty" style="grid-column:1/-1;padding:24px 10px">Nenhuma coleção encontrada para essa busca.</div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (s) {
      var rawLabel = s.label || s.id;
      var parts = rawLabel.split('—');
      var code = parts[0].trim();
      var name = parts.length > 1 ? parts.slice(1).join('—').trim() : rawLabel;
      var isSel = s.id === batchSelectedSetId;
      var totalCards = batchCardsBySet(s.id).length;

      return '<button type="button" class="fn-batch-set-card' + (isSel ? ' is-selected' : '') + '" data-batch-setid="' + esc(s.id) + '" role="option" aria-selected="' + isSel + '">' +
        '<span class="em has-ico">' + setIco(s.id, s.emoji) + '</span>' +
        '<span class="tx">' +
          '<b>' + esc(name) + '</b>' +
          '<small>' + esc(code) + (totalCards ? ' · ' + totalCards + ' cartas' : '') + '</small>' +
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
      return batchCardsByPokemonName(qVal);
    }
    return batchCardsBySet(batchSelectedSetId);
  }

  function refreshBatchPreview() {
    var curBinder = cbById(cbPickBid);
    var prevEl = $('#fn-batch-preview');
    var goBtn = $('#fn-batch-go');
    if (!curBinder || !prevEl || !goBtn) return;

    var list = currentBatchCandidates();
    var newCount = list.filter(function (item) {
      return !hasRef(curBinder, item.set, item.n);
    }).length;

    if (!list.length) {
      prevEl.innerHTML = 'Nenhuma carta encontrada para essa seleção.';
      goBtn.disabled = true;
      return;
    }

    prevEl.innerHTML =
      'Encontradas <b>' + list.length + '</b> carta' + (list.length === 1 ? '' : 's') +
      ' (<b>' + newCount + '</b> nova' + (newCount === 1 ? '' : 's') + ' para adicionar a <b>' + esc(plainName(curBinder.name)) + '</b>).';
    goBtn.disabled = newCount === 0;
  }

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
    ? batchCardsByPokemonName((($('#fn-batch-pk-q') || {}).value || '').trim())
    : batchCardsBySet(batchSelectedSetId);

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
    setCounts[sid] = (setCounts[sid] || 0) + 1;
  });

  var presentSets = Object.keys(setCounts).map(function (sid) {
    return { id: sid, label: setLabelOf(sid), count: setCounts[sid] };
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
      var parts = (s.label || s.id).split('—');
      var code = parts[0].trim();
      var name = parts.length > 1 ? parts.slice(1).join('—').trim() : (s.label || s.id);
      var isSel = s.id === batchRemSelectedSetId;
      var catItem = (SET_CATALOG || []).filter(function (x) { return x.id === s.id; })[0] || {};
      return '<button type="button" class="fn-batch-set-card' + (isSel ? ' is-selected' : '') + '" data-rem-setid="' + esc(s.id) + '" role="option" aria-selected="' + isSel + '">' +
        '<span class="em has-ico">' + setIco(s.id, catItem.emoji) + '</span>' +
        '<span class="tx">' +
          '<b>' + esc(name) + '</b>' +
          '<small>' + esc(code) + ' · ' + s.count + ' carta' + (s.count === 1 ? '' : 's') + ' no fichário</small>' +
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
        if (rawIds[j] && rawIds[j].set === batchRemSelectedSetId) idxs.push(j);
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

async function runCbBatchRemove() {
  var b = cbById(cbPickBid);
  if (!b || cbType(b) !== 'manual' || cbBusy) return;
  var idxs = typeof window.__fnBatchRemIndexes === 'function' ? window.__fnBatchRemIndexes() : [];
  if (!idxs.length) return;

  var removeSet = new Set(idxs);
  var rawIds = Array.isArray(b.card_ids) ? b.card_ids : [];
  var nextIds = rawIds.filter(function (_r, i) { return !removeSet.has(i); });

  // Limpa marcações manuais (mcb:) das cartas removidas e reindexa duplicadas restantes
  var prevOwned = Object.assign({}, manualMapOf(b));
  var nextOwned = {};
  var oldDupSeen = {};
  var newDupSeen = {};

  rawIds.forEach(function (r, i) {
    if (!r || !r.set || r.n == null) return;
    var pairKey = r.set + ':' + String(r.n);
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
    toast(idxs.length + ' carta' + (idxs.length === 1 ? '' : 's') + ' removida' + (idxs.length === 1 ? '' : 's') + ' de “' + plainName(b.name) + '”.');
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
    var ids = (b.card_ids || []).slice(), added = 0, idx = dexIndex();
    cur.species.forEach(function (sp) {
      if (cur.byDex[sp.dex]) return;
      var cands = (idx[sp.dex] || []).map(function (x) { var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }); return { set: x.set, c: c, own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver); }) }; });
      if (!cands.length) return;
      var owned = cands.filter(function (x) { return x.own; }), pr = function (x) { return (typeof x.c.price === 'number' && x.c.price > 0) ? x.c.price : Infinity; };
      var pick = owned.length ? owned.reduce(function (m, x) { return pr(x) > pr(m) ? x : m; }, owned[0]) : cands.reduce(function (m, x) { return pr(x) < pr(m) ? x : m; }, cands[0]);
      ids.push({ set: pick.set, n: String(pick.c.n), dex: sp.dex }); added++;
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
          if (!c) return '<div class="fn-pocket is-miss"><span class="fn-slotn">#' + esc(sl.r.n) + '</span></div>';
          var on = has(keyOf('', c, sl.r.ver)), kId = ck(c);
          var attrs = pkEdit
            ? 'data-act="pkslot" data-pkpage="' + i + '" data-pkslot="' + j + '"'
            : 'data-n="' + esc(kId) + '" data-ver="' + esc(sl.r.ver) + '" data-open="' + esc(kId) + '"';
          return '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" ' + attrs + ' aria-label="' + esc(i18n(c, '').name) + '">' +
            '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '">' +
            '<span class="fn-slotn">#' + esc(c.n) + '</span><span class="fn-slotv v-' + esc(sl.r.ver) + '">' + esc(sl.r.ver) + '</span>' +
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
    openSheet('<p class="fn-note">' + esc(card ? i18n(card, '').name + ' · #' + card.n + ' · ' + sl.ver : 'Vaga ' + (j + 1)) + '</p><div class="fn-acts">' +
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
      return '<button type="button" class="fn-dp-item' + (r.own ? ' is-on' : '') + '" data-act="pkplace" data-set="' + esc(r.c._set) + '" data-cn="' + esc(r.c.n) + '" data-ver="' + esc(r.ver) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', r.c)) + '"><span class="tx"><b>' + esc(i18n(r.c, '').name) + (r.own ? ' ✓' : '') + '</b><small>' + esc(setLabelOf(r.c._set).split('—')[0].trim()) + ' · #' + esc(r.c.n) + ' · ' + esc(VERSION_NAME[r.ver] || r.ver) + (r.own ? '' : ' · você ainda não tem') + '</small></span><span class="pr">' + esc(money(r.p)) + '</span></button>';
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

  function cbRefs() { return cur.cards.map(function (c) { return { set: c._set, n: c.n }; }); }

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
    var q = st.q.trim().toLowerCase(), id = st.set, isCardMode = getProgMode(id) === 'cards';
    var arr = cur.cards.filter(function (c) {
      if (q && (c.name + ' ' + c.n + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameCn || '') + ' ' + (c.type || '') + ' ' + rareLabel(c.rare) + ' ' + (c.rare || '')).toLowerCase().indexOf(q) < 0) return false;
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
      (c._dex ? '<span class="fn-dexn">#' + c._dex + '</span>' : '') +
      '<img loading="lazy" decoding="async" alt="' + esc(nm) + '" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
      (isFav(c) ? '<span class="fn-fav" title="Nos seus Favoritos" aria-hidden="true">' + I('star', 12, { fill: true }) + '</span>' : '') +
      '<span class="fn-tick" aria-hidden="true">' + (cardSt === 'part' ? '½' : '✓') + '</span>' +
      cardCondBadge(id, c) + '</button>' +
      '<div class="fn-meta"><span class="fn-name" title="' + esc(nm) + '">' + esc(nm) + '</span><span class="fn-price">' + esc(priceFmt(c, id)) + '</span></div>' +
      '<div class="fn-sub"><span>#' + esc(c.n) + '</span><span class="fn-rare ' + r + '">' + esc(rareLabel(c.rare)) + '</span></div>' +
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
          '<td class="t-ver-empty t-grp-start t-col-cond"><span class="t-dash">—</span></td>' +
          '<td class="t-ver-empty t-col-qty"><span class="t-dash">—</span></td>' +
          '<td class="t-ver-empty t-col-price"><span class="t-dash">—</span></td>'
        );
      }

      var key = keyOf(id, c, ver);
      var totQ = totalQtyOf(key);
      var on = totQ > 0;
      var vName = VERSION_NAME[ver] || ver;
      var qtyNum = on ? totQ : 0;

      var condCell = '<td class="t-grp-start t-col-cond">' + verCondsHtml(id, c, ver) + '</td>';

      var qtyCell =
        '<td class="t-col-qty">' +
        '<div class="t-qty-box">' +
        '<span class="t-qty-num' + (on ? ' is-have' : ' is-zero') + '">' + qtyNum + '</span>' +
        '<button type="button" class="fn-ver t-ver-btn' + (on ? ' is-on' : '') + '"' +
        ' data-mark="' + esc(kId) + '"' +
        ' data-ver="' + esc(ver) + '"' +
        ' aria-pressed="' + on + '"' +
        ' title="' + esc(on ? 'Coletada (' + qtyNum + ' cópia' + (qtyNum === 1 ? '' : 's') + ')' : 'Marcar ' + vName) + '"' +
        ' aria-label="' + esc(nm0 + ' — ' + vName + (on ? ' (coletada, ' + qtyNum + ' cópias)' : ' (faltando)')) + '">' +
        (on ? '✓ ' + esc(ver) : '+ ' + esc(ver)) +
        '</button>' +
        '</div>' +
        '</td>';

      var priceCell = '<td class="t-price t-col-price">' + esc(verPriceFmt(id, c, slot)) + '</td>';

      return condCell + qtyCell + priceCell;
    }).join('');
  }

  function renderTable(dexVis) {
    var id = st.set;

    if (dexVis) {
      if (!dexVis.length) return '<div class="fn-empty">Nenhuma espécie com esse filtro.</div>';
      var shownDex = dexVis.slice(0, dexLimit);
      var dexCards = shownDex.map(function (x) { return x.c; }).filter(Boolean);
      var dVers = collectVerCols(id, dexCards);

      var dHead1 = '<tr>' +
        '<th rowspan="2" class="t-col-img">Imagem</th>' +
        '<th rowspan="2" class="t-col-num">Dex</th>' +
        '<th rowspan="2" class="t-col-name">Espécie / Carta</th>' +
        '<th rowspan="2" class="t-col-rare">Raridade</th>' +
        dVers.map(function (v) {
          var vLbl = VERSION_NAME[v] ? (v + ' · ' + VERSION_NAME[v]) : v;
          return '<th colspan="3" class="t-grp-th t-grp-start">' + esc(vLbl) + '</th>';
        }).join('') +
        '</tr>';

      var dHead2 = '<tr class="t-subhead">' +
        dVers.map(function () {
          return '<th class="t-grp-start t-col-cond">Qualidade</th>' +
            '<th class="t-col-qty">Quantidade</th>' +
            '<th class="t-col-price">Preço</th>';
        }).join('') +
        '</tr>';

      return '<div class="fn-tablewrap"><table class="fn-table fn-table-lg fn-table-matrix"><thead>' + dHead1 + dHead2 + '</thead><tbody>' +
        shownDex.map(function (x) {
          var sp = x.sp, c = x.c;
          if (!c) {
            return '<tr class="t-miss fn-ph" data-dexph="' + sp.dex + '">' +
              '<td class="t-thumb t-col-img">' + artImg(sp.dex) + '</td>' +
              '<td class="t-col-num">#' + sp.dex + '</td>' +
              '<td class="t-col-name"><button type="button" class="t-name-btn" data-dexpick="' + sp.dex + '">' + esc(sp.name) + '</button><br><small style="color:var(--muted)">sem carta escolhida</small></td>' +
              '<td class="t-col-rare">—</td>' +
              '<td colspan="' + (dVers.length * 3) + '" class="t-grp-start"><button type="button" class="fn-ver" data-dexpick="' + sp.dex + '">+ Escolher carta</button></td></tr>';
          }
          var own = dexOwned(c), kId = ck(c), nm0 = i18n(c, id).name;
          return '<tr data-n="' + esc(kId) + '" class="' + (!own ? 't-miss' : '') + '">' +
            '<td class="t-thumb t-col-img"><img loading="lazy" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '"></td>' +
            '<td class="t-col-num">#' + sp.dex + '</td>' +
            '<td class="t-col-name"><button type="button" class="t-name-btn" data-open="' + esc(kId) + '">' + esc(sp.name) + '</button><br><small style="color:var(--muted)">' + esc(nm0) + ' · #' + esc(c.n) + '</small></td>' +
            '<td class="t-col-rare ' + rareCls(c.rare) + '">' + esc(rareLabel(c.rare)) + '</td>' +
            renderVersionCells(id, c, kId, nm0, dVers) +
            '</tr>';
        }).join('') + '</tbody></table></div>' +
        (dexVis.length > shownDex.length ? '<div class="fn-more"><button type="button" class="fn-btn" data-act="dexmore">Mostrar mais (' + (dexVis.length - shownDex.length) + ' espécies)</button></div>' : '');
    }

    if (!cur.view.length) return emptyMsg();

    var vers = collectVerCols(id, cur.view);
    var head1 = '<tr>' +
      '<th rowspan="2" class="t-col-img">Imagem</th>' +
      '<th rowspan="2" class="t-col-num">Número</th>' +
      '<th rowspan="2" class="t-col-name">Nome</th>' +
      '<th rowspan="2" class="t-col-rare">Raridade</th>' +
      vers.map(function (v) {
        var vLbl = VERSION_NAME[v] ? (v + ' · ' + VERSION_NAME[v]) : v;
        return '<th colspan="3" class="t-grp-th t-grp-start">' + esc(vLbl) + '</th>';
      }).join('') +
      '</tr>';

    var head2 = '<tr class="t-subhead">' +
      vers.map(function () {
        return '<th class="t-grp-start t-col-cond">Qualidade</th>' +
          '<th class="t-col-qty">Quantidade</th>' +
          '<th class="t-col-price">Preço</th>';
      }).join('') +
      '</tr>';

    return '<div class="fn-tablewrap"><table class="fn-table fn-table-lg fn-table-matrix"><thead>' + head1 + head2 + '</thead><tbody>' +
      cur.view.map(function (c) {
        var s = stateOf(id, c), kId = ck(c), nm0 = i18n(c, id).name;
        return '<tr data-n="' + esc(kId) + '" class="' + (s.st === 'miss' ? 't-miss' : '') + '">' +
          '<td class="t-thumb t-col-img"><img loading="lazy" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '"></td>' +
          '<td class="t-col-num">#' + esc(c.n) + '</td>' +
          '<td class="t-col-name"><button type="button" class="t-name-btn" data-open="' + esc(kId) + '">' + esc(nm0) + '</button></td>' +
          '<td class="t-col-rare ' + rareCls(c.rare) + '">' + esc(rareLabel(c.rare)) + '</td>' +
          renderVersionCells(id, c, kId, nm0, vers) +
          '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function renderBinder(dexVis) {
    var id = st.set, P = pocketCfg(), per = P.per, cols = P.cols, items = [];
    if (dexVis) {
      items = dexVis.map(function (x) { return { sp: x.sp, c: x.c, ver: null }; });
    } else {
      if (!cur.view.length) return emptyMsg();
      cur.view.forEach(function (c) { slotsOf(id, c).forEach(function (s) { items.push({ c: c, ver: s.ver }); }); });
      if (!items.length) return emptyMsg();
    }

    var pages = Math.max(1, Math.ceil(items.length / per));
    var two = innerWidth >= 700, step = two ? 2 : 1;
    if (st.bpage >= pages) st.bpage = Math.max(0, pages - 1);
    st.bpage = st.bpage - (st.bpage % step);
    var p0 = st.bpage;

    function emptyPocket(idx, pageIdx) {
      var canAddManual = !SHARE && isCb(id) && cur.binder && cbType(cur.binder) === 'manual';
      var canAddPk = !SHARE && isPk(id) && cur.binder;

      if (canAddManual) {
        return '<button type="button" class="fn-pocket is-empty" data-act="cbadd" aria-label="Adicionar carta">' +
          '<span class="fn-slotn">' + (idx + 1) + '</span>' +
          '<span aria-hidden="true">+</span>' +
          '</button>';
      }

      if (canAddPk) {
        return '<button type="button" class="fn-pocket is-empty" data-act="pkslot" data-pkpage="' + pageIdx + '" data-pkslot="' + idx + '" aria-label="Escolher carta para a vaga ' + (idx + 1) + '">' +
          '<span class="fn-slotn">' + (idx + 1) + '</span>' +
          '<span aria-hidden="true">+</span>' +
          '</button>';
      }

      return '<div class="fn-pocket is-empty is-placeholder" aria-hidden="true">' +
        '<span class="fn-slotn">' + (idx + 1) + '</span>' +
        '</div>';
    }
    function page(i) {
      if (i >= pages) return '<div></div>';
      var chunk = items.slice(i * per, i * per + per);
      while (chunk.length < per) chunk.push(null);

      return '<div class="fn-page"><div class="fn-page-lbl">Página ' + (i + 1) + '</div><div class="fn-pocket-grid" style="--pc:' + cols + '">' +
        chunk.map(function (it, idx) {
          if (!it) return emptyPocket(idx, i);
          if (dexVis && !it.c) {
            return '<button type="button" class="fn-pocket is-miss fn-ph" data-dexpick="' + it.sp.dex + '" aria-label="Escolher a carta de ' + esc(it.sp.name) + '">' +
              artImg(it.sp.dex) + '<span class="fn-slotn">#' + it.sp.dex + '</span></button>';
          }
          if (dexVis) {
            var cd = it.c;
            return '<button type="button" class="fn-pocket is-' + (dexOwned(cd) ? 'have' : 'miss') + '" data-n="' + esc(ck(cd)) + '" data-open="' + esc(ck(cd)) + '" aria-label="' + esc(i18n(cd, id).name) + '">' +
              '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, cd)) + '">' +
              '<span class="fn-slotn">#' + it.sp.dex + '</span><span class="fn-tick">✓</span>' + cardCondBadge(id, cd) + '</button>';
          }
          var c = it.c, on = has(keyOf(id, c, it.ver)), kId = ck(c);
          return '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" data-n="' + esc(kId) + '" data-ver="' + esc(it.ver) + '" data-open="' + esc(kId) + '" aria-label="' + esc(i18n(c, id).name + ' — ' + (VERSION_NAME[it.ver] || it.ver) + (on ? ' (coletada)' : ' (faltando)')) + '">' +
            '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
            '<span class="fn-slotn">#' + esc(c.n) + '</span><span class="fn-slotv v-' + esc(it.ver) + '">' + esc(it.ver) + '</span>' +
            '<span class="fn-tick">✓</span>' + cardCondBadge(id, c, it.ver) + '</button>';
        }).join('') + '</div></div>';
    }

    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= pages ? '–' + (p0 + 2) : '') + ' de ' + pages : 'Página ' + (p0 + 1) + ' de ' + pages;
    return '<div class="fn-binder-nav"><button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<span class="fn-binder-pg">' + lbl + '</span><button type="button" data-bnav="1"' + (p0 + step >= pages ? ' disabled' : '') + '>Próxima ›</button>' +
      '<div class="fn-seg fn-seg-soft" id="fn-pocket" role="group" aria-label="Bolsos por página">' +
      POCKETS.map(function (p) { return '<button type="button" data-pocket="' + p.id + '" class="' + (p.id === P.id ? 'is-on' : '') + '">' + p.label + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="fn-spread" style="--pr:' + Math.ceil(per / cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }
  function renderDashView() {
    var id = st.set, own = 0, miss = 0, ownN = 0, missN = 0, bestO = null, bestM = null, ver = {}, rar = {}, missing = [];
    if (!cur.cards.length) return emptyMsg();
    cur.cards.forEach(function (c) {
      var rl = rareLabel(c.rare); rar[rl] = rar[rl] || { got: 0, tot: 0, rank: rareRank(c.rare) };
      slotsOf(id, c).forEach(function (sl) {
        var p = priceOf(id, c, sl), k = has(keyOf(id, c, sl.ver)); rar[rl].tot++;
        if (k) { own += p; ownN++; rar[rl].got++; ver[sl.ver] = (ver[sl.ver] || 0) + 1; if (!bestO || p > bestO.p) bestO = { c: c, v: sl.ver, p: p }; }
        else { miss += p; missN++; missing.push({ c: c, v: sl.ver, p: p }); if (!bestM || p > bestM.p) bestM = { c: c, v: sl.ver, p: p }; }
      });
    });
    var tot = own + miss, pv = tot ? Math.round(own / tot * 100) : 0;
    var kpi = function (cls, t, v, sub) { return '<div class="fn-kpi ' + cls + '"><small>' + t + '</small><b>' + esc(v) + '</b><span>' + esc(sub) + '</span></div>'; };
    var line = function (x) { return i18n(x.c, id).name + ' #' + x.c.n + ' · ' + x.v; };
    var html = '<div class="fn-dash"><div class="fn-kpis">' +
      kpi('k-teal', 'Valor da coleção', money(own), ownN + ' slot' + (ownN === 1 ? '' : 's') + ' que você tem') +
      kpi('k-gold', 'Valor total do set', money(tot), pv + '% do valor já é seu') +
      (bestO ? kpi('k-blue', 'Sua carta mais valiosa', money(bestO.p), line(bestO)) : '') +
      (bestM ? kpi('k-red', 'Maior valor entre faltantes', money(bestM.p), line(bestM)) : '') + '</div>';
    var rows = Object.keys(rar).map(function (k) { return { k: k, r: rar[k] }; }).sort(function (a, b) { return b.r.rank - a.r.rank; });
    html += '<h3>Por raridade</h3><div>' + rows.map(function (x) {
      var pc = x.r.tot ? Math.round(x.r.got / x.r.tot * 100) : 0;
      return '<div class="fn-rrow"><span>' + esc(x.k) + '</span><div class="bar"><i style="width:' + pc + '%"></i></div><span class="num">' + x.r.got + '/' + x.r.tot + '</span></div>';
    }).join('') + '</div>';
    var top = missing.sort(function (a, b) { return b.p - a.p; }).slice(0, 8);
    if (top.length) html += '<h3>Destaques que faltam</h3><div class="fn-toplist">' + top.map(function (x) {
      return '<button type="button" class="fn-topitem" data-open="' + esc(ck(x.c)) + '"><img loading="lazy" alt="" src="' + esc(imgSrc(cur.d, id, x.c)) + '"><span class="tx"><b>' + esc(i18n(x.c, id).name) + '</b><small>#' + esc(x.c.n) + ' · ' + esc(rareLabel(x.c.rare)) + ' · ' + esc(x.v) + '</small></span><span class="pr">' + esc(money(x.p)) + '</span></button>';
    }).join('') + '</div>';
    var vk = Object.keys(ver);
    if (vk.length) html += '<h3>Versões que você tem</h3><div class="fn-stats">' + vk.map(function (v) { return '<span>' + esc(VERSION_NAME[v] || v) + ': <b>' + ver[v] + '</b></span>'; }).join('') + '</div>';
    return html + '</div>';
  }
  function emptyMsg() {
    if (isCb(st.set) && cur.binder && !cur.cards.length) return '<div class="fn-empty">' + (cur.pending ? 'Carregando as cartas…' : cbType(cur.binder) === 'manual' ? 'Nenhuma carta guardada ainda. Toque em “Adicionar cartas” acima, ou abra qualquer carta e escolha “Guardar em fichário”.' : 'Nenhuma carta entra neste fichário por enquanto.') + '</div>';
    if (!cur.d || !cur.cards.length) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando as cartas desta coleção…' : 'Esta coleção carrega depois do login.') + '</div>';
    return '<div class="fn-empty">Nenhuma carta com esse filtro.</div>';
  }
  function langNote() {
    if (st.set === 'cel30jp' || st.set === 'cel30cn') return '';
    var l = effLang(st.set); if (SHARE && l !== 'pt') return ' · coleção em ' + ({ en: 'inglês', jp: 'japonês', cn: 'chinês' }[l] || l); return l === 'pt' ? '' : ' · coleção em ' + ({ en: 'inglês', jp: 'japonês', cn: 'chinês' }[l] || l) + ' (marcações separadas do português)';
  }
  function applyHeroColors() {
    var hero = $('#fn-hero');
    if (!hero) return;
    var b = cur.binder;
    if (b && (isCb(st.set) || isPk(st.set) || isDex(st.set))) {
      var c1 = /^#[0-9a-f]{6}$/i.test(b.cover_color || '') ? b.cover_color : '';
      var rawC2 = (b.filter_config && b.filter_config.cover_color_2) || '';
      var c2 = /^#[0-9a-f]{6}$/i.test(rawC2) ? rawC2 : c1;
      var hasColor = !!(c1 || c2);
      hero.classList.toggle('has-custom-color', hasColor);
      hero.classList.toggle('is-manual-color', hasColor);
      if (c1) hero.style.setProperty('--fn-c1', c1); else hero.style.removeProperty('--fn-c1');
      if (c2) hero.style.setProperty('--fn-c2', c2); else hero.style.removeProperty('--fn-c2');
    } else {
      hero.classList.remove('has-custom-color', 'is-manual-color');
      hero.style.removeProperty('--fn-c1');
      hero.style.removeProperty('--fn-c2');
    }
  }
  function renderHero() {
    renderHeroCore();
    applyHeroColors();
    if (SHARE) { var l = $('#fn-hero .fn-hero-links'); if (!l) { l = document.createElement('div'); l.className = 'fn-hero-links'; $('#fn-hero').appendChild(l); } l.innerHTML = '<a href="./">Montar a minha coleção no MyDeck</a>'; }
  }
  function renderHeroCore() {
    if (isHome(st.set)) { renderHomeHero(); return; }
    if (isDex(st.set)) { renderDexHero(); return; }
    if (isCb(st.set)) { renderCbHero(); return; }
    if (isPk(st.set)) { renderPkHero(); return; }
    var d = cur.d, meta = (typeof SET_META !== 'undefined' && SET_META[setKey(st.set)]) || {}, cat = SET_CATALOG.filter(function (s) { return s.id === setKey(st.set); })[0] || {};
    var t = totals();
    var isCardMode = getProgMode(st.set) === 'cards';
    var pct = isCardMode ? (t.cards ? Math.round(t.cardsAny / t.cards * 100) : 0) : (t.slots ? Math.round(t.got / t.slots * 100) : 0);
    var rem = isCardMode ? (t.cards - t.cardsAny) : (t.slots - t.got);
    var done = isCardMode ? (t.cards > 0 && t.cardsAny >= t.cards) : (t.slots > 0 && t.got >= t.slots);
    var label = (cat.label || (d && d.label) || st.set);
    var nameOnly = label.indexOf('—') >= 0 ? label.split('—')[1].trim() : label;
    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top"><div><h1>' + esc(nameOnly) + '</h1><p class="fn-hero-sub">' + esc(label.split('—')[0].trim()) + (meta.releaseDate ? ' · lançada em ' + esc(meta.releaseDate) : '') + ' · ' + t.cards + ' cartas' + langNote() + '</p></div>' +
      '<div class="fn-hero-right"><div class="fn-pct">' + pct + '<small>%</small></div>' +
      '<div class="fn-seg fn-seg-mini" role="group" aria-label="Base do progresso">' +
      '<button type="button" data-progmode="slots" class="' + (!isCardMode ? 'is-on' : '') + '" title="Contar cada versão (F e RH)">Slots</button>' +
      '<button type="button" data-progmode="cards" class="' + (isCardMode ? 'is-on' : '') + '" title="Contar 1 por carta, independente da versão">Cartas</button>' +
      '</div></div></div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
      '<span' + (!isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.got + '</b>/' + t.slots + ' slots</span>' +
      '<span' + (isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.cardsAny + '</b>/' + t.cards + ' cartas</span>' +
      (t.sT ? '<span>Base <b>' + t.bG + '</b>/' + t.bT + '</span><span>Secretas <b>' + t.sG + '</b>/' + t.sT + '</span>' : '') +
      (!t.slots ? '<span>' + (loggedIn() || DEMO ? 'Carregando as cartas…' : 'Entre no MyDeck para carregar esta coleção.') + '</span>' : done ? '<span><b style="color:var(--teal)">Coleção completa</b></span>' : '<span><b>' + rem + '</b> ' + (isCardMode ? 'cartas restantes' : 'slots restantes') + '</span>') +
      condCountsHtml({ kind: 'set', id: st.set, cards: cur.cards }) + '</div>';
    // botão do topo (celular): mostra a coleção aberta
    $('#fn-setbtn-emoji').innerHTML = setIco(st.set, cat.emoji);
    $('#fn-setbtn-code').textContent = label.split('—')[0].trim();
    $('#fn-setbtn-name').textContent = nameOnly;
  }
  function renderBody() {
    computeView();
    var html = isHome(st.set) ? renderHome() : isPk(st.set) ? renderPk() : isDex(st.set) && (st.view === 'grid' || st.view === 'binder' || st.view === 'table') ? renderDex() :
      st.view === 'table' ? renderTable() : st.view === 'binder' ? renderBinder() : st.view === 'dash' ? renderDashView() : renderGrid();
    $('#fn-body').innerHTML = html;
  }
  function renderControls() {
    document.body.classList.toggle('fn-pk', isPk(st.set)); document.body.classList.toggle('fn-home', isHome(st.set));
    $$('.fn-chip[data-status]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.status === st.status); });
    var L = langsOf(st.set), lg = $('#fn-lang'); lg.hidden = !L || !!SHARE; $('#fn-lang-grp').hidden = lg.hidden;
    if (L) $$('button', lg).forEach(function (b) { b.hidden = L.indexOf(b.dataset.lang) < 0; b.classList.toggle('is-on', b.dataset.lang === effLang(st.set)); });
    $$('#fn-view button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.view === st.view); });
    var sw = $('#fn-sort-wrap'), sortSel = $('#fn-sort');
    var isManualCb = isCb(st.set) && cur.binder && cbType(cur.binder) === 'manual';
    $$('option[value^="date-"]', sortSel).forEach(function (opt) {
      opt.hidden = !isManualCb;
      opt.disabled = !isManualCb;
    });
    if (!isManualCb && String(st.sort).indexOf('date-') === 0) st.sort = 'num';
    if (sw) sw.hidden = isDex(st.set);
    sortSel.value = st.sort;
    sortSel.disabled = isDex(st.set);
    var arts = []; cur.cards.forEach(function (c) { if (c.artist && arts.indexOf(c.artist) < 0) arts.push(c.artist); });
    arts.sort(function (a, b) { return a.localeCompare(b, 'pt'); });
    var aw = $('#fn-artist-wrap'), as = $('#fn-artist'); aw.hidden = !arts.length;
    if (arts.length) { as.innerHTML = '<option value="">Todos</option>' + arts.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + '</option>'; }).join(''); as.value = arts.indexOf(st.artist) >= 0 ? st.artist : ''; if (as.value !== st.artist) st.artist = as.value; }
    else st.artist = '';
    applyFocus();
    $('#fn-cols-val').textContent = st.cols;
    $('#fn-cols-grp').style.display = st.view === 'grid' ? '' : 'none';
    document.documentElement.style.setProperty('--cols', st.cols);
  }
  function applyFocus() {
    var canBinder = st.view === 'binder' && innerWidth >= 700;
    var canTable = st.view === 'table' && innerWidth >= 700;
    var onBinder = canBinder && st.focus;
    var onTable = canTable && st.tableFocus;

    document.body.classList.toggle('fn-focus', onBinder);
    document.body.classList.toggle('fn-table-focus', onTable);

    var b = $('#fn-focus');
    if (!b) return;

    if (canBinder) {
      b.hidden = false;
      b.classList.toggle('is-on', onBinder);
      b.innerHTML = onBinder ? I('x') + ' Sair do foco' : I('maximize') + ' Foco';
    } else if (canTable) {
      b.hidden = false;
      b.classList.toggle('is-on', onTable);
      b.innerHTML = onTable ? I('x') + ' Sair do foco' : I('maximize') + ' Foco';
    } else {
      b.hidden = true;
      b.classList.remove('is-on');
    }
  }

  function exitFocus() {
    var hadBinder = document.body.classList.contains('fn-focus');
    var hadTable = document.body.classList.contains('fn-table-focus');
    if (hadBinder) {
      st.focus = false;
      LS.set('focus', false);
    }
    if (hadTable) {
      st.tableFocus = false;
      LS.set('tableFocus', false);
    }
    applyFocus();
  }
  function renderAll() { resetDexIconCache(); loadCur(); renderHero(); renderControls(); renderBody(); renderSide(); }

  function patchOne(n) {
    var c = findCard(n); if (!c) return;
    var kId = ck(c);
    if (st.status !== 'all') { renderBody(); renderHero(); delete progCache[st.set]; dropMultiProg(); renderSide(); return; }
    $$('[data-n="' + CSS.escape(String(kId)) + '"]', $('#fn-body')).forEach(function (el) {
      var tmp = document.createElement('div');
      if (el.matches('article.fn-card')) { tmp.innerHTML = cardHtml(c); el.replaceWith(tmp.firstChild); }
      else if (el.matches('tr')) {
        var holder = document.createElement('table');
        holder.innerHTML = isDex(st.set) ? renderTable(dexVisible()) : renderTable();
        var nr = $('tr[data-n="' + CSS.escape(String(kId)) + '"]', holder);
        if (nr) el.replaceWith(nr);
      } else {
        var ver = el.dataset.ver;
        el.className = 'fn-pocket is-' + ((ver ? has(keyOf(st.set, c, ver)) : dexOwned(c)) ? 'have' : 'miss');
        var oldBdg = el.querySelector('.fn-conds');
        if (oldBdg) oldBdg.remove();
        var bdgHtml = ver ? cardCondBadge(st.set, c, ver) : cardCondBadge(st.set, c);
        if (bdgHtml) el.insertAdjacentHTML('beforeend', bdgHtml);
      }
    });
    if (st.view === 'grid') {
      var cardEl = $('.fn-card[data-n="' + CSS.escape(String(kId)) + '"]', $('#fn-body'));
      var gridEl = cardEl && cardEl.closest('.fn-grid');
      var secEl = gridEl && gridEl.previousElementSibling;
      if (secEl && secEl.classList.contains('fn-sec')) {
        var totSec = $$('.fn-card', gridEl).length;
        var spanSec = $('span:not(.fn-sec-ch)', secEl);
        if (spanSec) {
          if (isDex(st.set) && !isRegionalDexBinder(cur.binder)) {
            var gotDexSec = $$('.fn-card.is-have, .fn-card.is-part', gridEl).length;
            spanSec.textContent = gotDexSec + '/' + totSec + ' espécies';
          } else {
            var gotCardSec = $$('.fn-card.is-have', gridEl).length;
            spanSec.textContent = gotCardSec + '/' + totSec + ' cartas';
          }
        }
      }
    }
    renderHero(); delete progCache[st.set]; dropMultiProg(); renderSide();
    var ov = $('#fn-overlay'); if (!ov.hidden && ov.dataset.detail === String(kId)) openDetail(kId, true);
  }

  // ── marcar ─────────────────────────────────────────────────
  var busy = {};
function mark(n, ver) {
  var c = findCard(n); if (!c) return;
  var kId = ck(c);
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); openDetail(kId); return; }
  var key = keyOf(st.set, c, ver), totQ = totalQtyOf(key);
  if (totQ > 1) { toast('Você tem ' + totQ + ' cópias. Ajuste a quantidade no detalhe da carta.'); openDetail(kId); return; }

  var mb = activeManualBinder(st.set);
  if (mb) {
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); return; }
    var nextQty = has(key) ? 0 : 1;
    enqueueManualEntry(mb, key, nextQty, []);
    patchOne(kId);
    return;
  }

  if (DEMO) {
    if (demoSet.has(key)) { demoSet.delete(key); demoQty.delete(key); }
    else { demoSet.add(key); demoQty.set(key, { qty: 1, origins: [] }); }
    patchOne(kId);
    return;
  }
  if (!loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); return; }
  if (busy[key]) return; busy[key] = true;
  var p; try { p = toggleSlot(key); } catch (e) { busy[key] = false; toast('Não foi possível marcar. Tente de novo.'); return; }
  patchOne(kId);
  Promise.resolve(p).then(function () { patchOne(kId); }, function () { toast('Não foi possível salvar. Tente de novo.'); patchOne(kId); }).then(function () { busy[key] = false; });
}

function setEntryByKey(key, qty, origins, kIdOpt) {
  if (SHARE) return;
  if (String(key).indexOf('mcb:') === 0) {
    var parts = String(key).split(':');
    var mb = cbById(parts[1]);
    if (!mb) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); return; }
    enqueueManualEntry(mb, key, qty, origins || []);
    if (kIdOpt) patchOne(kIdOpt);
    return;
  }
  if (DEMO) {
    if (qty <= 0) { demoSet.delete(key); demoQty.delete(key); }
    else { demoSet.add(key); demoQty.set(key, { qty: qty, origins: origins || [] }); }
    if (kIdOpt) patchOne(kIdOpt);
    return;
  }
  if (!loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); return; }
  if (typeof saveSlot !== 'function') { toast('Não foi possível salvar agora. Recarregue a página.'); return; }
  if (busy[key]) return; busy[key] = true;
  Promise.resolve(saveSlot(key, qty, origins || [])).then(function () {
    if (kIdOpt) patchOne(kIdOpt);
  }, function () {
    toast('Não foi possível salvar. Tente de novo.');
  }).then(function () { busy[key] = false; });
}

  function setLang(l) {
    progCache = {}; LS.set('lang', l);
    var fam = FAMILY.indexOf(st.set) >= 0;
    try { localStorage.setItem('ficLang', fam && (l === 'jp' || l === 'cn') ? 'pt' : l); } catch (e) { }
    if (fam) {
      st.lang = (l === 'pt' || l === 'en') ? l : 'pt';
      var target = REGION[l] || 'cel30';
      if (target !== st.set) { st.set = target; try { history.replaceState(null, '', '#' + target); } catch (e) { } }
    } else st.lang = l;
    renderAll();
  }

  function setEntry(n, ver, qty, origins) {
    var c = findCard(n); if (!c || SHARE) return;
    var kId = ck(c), key = keyOf(st.set, c, ver);
    setEntryByKey(key, qty, origins, kId);
  }

  function verRO(id, c) {
    return '<div class="fn-vblocks">' + slotsOf(id, c).map(function (s) {
      var key = keyOf(id, c, s.ver);
      var e = entryOf(key);
      var lots = lotsOf(key);
      var totQ = totalQtyOf(key);
      var on = totQ > 0;

      var lines = [];
      if (e.qty > 0) {
        var cd0 = condOf(key);
        lines.push({ cond: cd0, qty: e.qty });
      }
      lots.forEach(function (l) {
        if ((Number(l.qty) || 0) > 0) lines.push({ cond: l.cond || '', qty: Number(l.qty) });
      });

      var detailsHtml = lines.length ? '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">' + lines.map(function (it) {
        var bdg = it.cond
          ? '<span class="fn-cond c-' + esc(it.cond) + '" title="' + esc(condLabel(it.cond)) + '">' + esc(it.cond) + '</span>'
          : '<span class="fn-cond c-none">Sem qualidade</span>';
        return '<span style="display:inline-flex;align-items:center;gap:4px">' + bdg + '<small>×' + it.qty + '</small></span>';
      }).join('') + '</div>' : '';

      return '<div class="fn-vb' + (on ? ' is-on' : '') + '"><div class="fn-vb-h"><span class="fn-vb-n"><b>' + esc(s.ver) + '</b>' + esc(VERSION_NAME[s.ver] || s.ver) + '</span><span class="fn-q"><output>' + (on ? ('✓ ' + (totQ > 1 ? totQ + ' cópias' : 'Tem')) : 'Falta') + '</output></span></div>' + detailsHtml + '</div>';
    }).join('') + '</div>';
  }
  function renderCondBar(curCond, extraAttrs) {
    return '<div class="fn-cond-box"><div class="fn-cond-list">' +
      CARD_CONDITIONS.map(function (q) {
        var isOn = curCond === q.code;
        return '<button type="button" class="fn-cond-btn' + (isOn ? ' is-on' : '') + '" data-act="setcond"' + extraAttrs + ' data-cond="' + esc(q.code) + '" title="' + esc(q.label) + '">' + esc(q.code) + '</button>';
      }).join('') +
      '</div></div>';
  }
  function renderOriginBar(origins, extraAttrs) {
    var curOrig = '';
    for (var i = 0; i < (origins || []).length; i++) {
      if (!isMetaOrigin(origins[i])) {
        curOrig = String(origins[i]);
        break;
      }
    }

    var seen = {};
    var options = [{ value: '', label: '— origem (sem origem) —' }];

    function addOpt(val, lbl) {
      if (val == null || val === '' || seen[val]) return;
      seen[val] = true;
      options.push({ value: String(val), label: String(lbl || val) });
    }

    try {
      (purchases || []).forEach(function (p) {
        var d = '';
        try {
          d = new Date(p.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        } catch (e) { }
        addOpt(p.product, (d ? d + ' — ' : '') + String(p.product).substring(0, 40));
      });
    } catch (e) { }

    addOpt('Troca', 'Troca');
    addOpt('Presente', 'Presente');
    addOpt('Avulso', 'Avulso (loja)');
    if (curOrig) addOpt(curOrig, curOrig);

    var activeOpt = options.filter(function (o) { return o.value === curOrig; })[0] || options[0];

    var menuHtml = options.map(function (o) {
      var isSel = o.value === activeOpt.value;
      return '<li class="origem-opcao' + (isSel ? ' is-selected' : '') + '" role="option" aria-selected="' + isSel + '" data-value="' + esc(o.value) + '"' + (extraAttrs || '') + '>' + esc(o.label) + '</li>';
    }).join('');

    return '<div class="fn-orig" style="margin-top:8px">' +
      '<div class="origem-control" data-origem-select>' +
      '<button type="button" class="origem-trigger" aria-haspopup="listbox" aria-expanded="false"' + (extraAttrs || '') + '>' +
      '<span class="origem-valor">' + esc(activeOpt.label) + '</span>' +
      '<span class="origem-chevron" aria-hidden="true">⌄</span>' +
      '</button>' +
      '<ul class="origem-menu" role="listbox" hidden>' + menuHtml + '</ul>' +
      '</div>' +
      '</div>';
  }

  function verBlocks(id, c) {
    var kId = ck(c);
    var addCopyStyle = 'padding:4px 8px;font-size:11px;line-height:1.2;width:auto;display:inline-flex;align-items:center;gap:4px;margin-top:8px';
    return '<div class="fn-vblocks">' + slotsOf(id, c).map(function (s) {
      var key = keyOf(id, c, s.ver), e = entryOf(key), lots = lotsOf(key);
      var on = e.qty > 0 || lots.length > 0;
      var at = ' data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '"';
      var curCond = condOf(key);
      var condBar = on ? renderCondBar(curCond, at) : '';
      var origBar = on ? renderOriginBar(e.origins, at) : '';

      function qtyInputHtml(kind, val, extraAttrs, ariaLbl) {
 var safeVal = Math.max(0, parseInt(val, 10) || 0);
 return '<input type="number" class="fn-qty-input" inputmode="numeric" min="0" step="1" value="' + safeVal + '" data-qty-input="' + esc(kind) + '"' + extraAttrs + ' aria-label="' + esc(ariaLbl || 'Quantidade de cópias') + '">';
 }

 var extraHtml = lots.map(function (lot, idx) {
 var lotAt = at + ' data-lot="' + idx + '"';
 return '<div class="fn-vb-sub" style="margin-top:10px;padding-top:10px;border-top:1px dashed rgba(255,255,255,.14)">' +
 '<div class="fn-vb-h"><span class="fn-vb-n"><b>' + esc(s.ver) + '</b> (outra condição #' + (idx + 2) + ')</span>' +
 '<span class="fn-q">' +
 '<button type="button" data-lotqty="-1"' + lotAt + ' aria-label="Menos uma cópia">−</button>' +
 qtyInputHtml('lot', lot.qty, lotAt, 'Quantidade da condição #' + (idx + 2) + ' de ' + s.ver) +
 '<button type="button" data-lotqty="1"' + lotAt + ' aria-label="Mais uma cópia">+</button>' +
 '<button type="button" data-dellot="1"' + lotAt + ' aria-label="Remover esta condição">×</button>' +
 '</span></div>' +
 renderCondBar(lot.cond, lotAt) +
 renderOriginBar(lot.origins, lotAt) +
 '</div>';
 }).join('');

 var addLotBtn = on
 ? '<button type="button" class="fn-btn is-alt" data-act="addlot"' + at + ' style="' + addCopyStyle + '">+1 cópia</button>'
 : '';

 return '<div class="fn-vb' + (on ? ' is-on' : '') + '"><div class="fn-vb-h"><span class="fn-vb-n"><b>' + esc(s.ver) + '</b>' + esc(VERSION_NAME[s.ver] || s.ver) + '</span>' +
 '<span class="fn-q"><button type="button" data-qty="-1"' + at + ' aria-label="Menos uma cópia">−</button>' +
 qtyInputHtml('base', e.qty, at, 'Quantidade de ' + (VERSION_NAME[s.ver] || s.ver)) +
 '<button type="button" data-qty="1"' + at + ' aria-label="Mais uma cópia">+</button></span></div>' +
 condBar +
 origBar +
 extraHtml +
 addLotBtn +
 '</div>';
    }).join('') + '</div>';
  }

// Adiciona a opção de editar a quantidade de cartas
  // Enter, change e focusout chegam juntos (e de novo quando a tela é redesenhada):
  // cada digitação é aplicada uma única vez, e sair do campo sem digitar não grava nada.
  function commitQtyInput(el) {
    if (!el.dataset.typed) return;
    delete el.dataset.typed;
    applyTypedQty(el.dataset, el.value);
  }

  function applyTypedQty(dataset, rawValue) {
 if (!dataset) return;
 var c = findCard(dataset.n);
 if (!c) return;

 var parsed = parseInt(String(rawValue == null ? '' : rawValue).replace(/[^\d-]/g, ''), 10);
 var q = isNaN(parsed) ? 0 : Math.max(0, parsed);

 if (dataset.qtyInput === 'lot') {
 var kLot = keyOf(st.set, c, dataset.ver);
 var list = lotsOf(kLot);
 var idx = Number(dataset.lot);
 if (!list[idx]) return;
 if (q <= 0) {
 list.splice(idx, 1);
 } else {
 list[idx].qty = q;
 }
 saveLots(kLot, list);
 patchOne(ck(c));
 return;
 }

 var kQty = keyOf(st.set, c, dataset.ver);
 var ee = entryOf(kQty);
 var metaQ = parseOriginsMeta(ee.origins);

 if (q === 0 && metaQ.lots.length > 0) {
 var promoted = metaQ.lots.shift();
 var nextOrig = buildOriginsMeta(promoted.origins, promoted.cond, metaQ.lots);
 setEntry(dataset.n, dataset.ver, promoted.qty, nextOrig);
 } else {
 var nextOrigQ = q > 0 ? buildOriginsMeta(metaQ.plain, metaQ.cond, metaQ.lots) : [];
 setEntry(dataset.n, dataset.ver, q, nextOrigQ);
 }
 }

  function filterLabel() { return st.status === 'have' ? '✅ Só coletadas' : st.status === 'miss' ? '🔍 Só faltantes' : '📚 Todas'; }
  function listText() {
    var id = st.set, cat = SET_CATALOG.filter(function (x) { return x.id === setKey(id); })[0] || {}, label = isCb(id) && cur.binder ? cur.binder.name : (cat.label || id), multi = isCb(id);
    var icons = (typeof TYPE_ICON !== 'undefined' && TYPE_ICON) || {}, vs = (typeof VER_SHORT !== 'undefined' && VER_SHORT) || { N: 'N', F: 'F', RH: 'RH', RH2: 'RH2', SP: '★' };
    var slotsTotal = 0, slotsCol = 0, complete = 0;
    var rows = cur.view.map(function (c) {
      var sl = slotsOf(id, c), dp = effLang(id) !== 'pt' ? priceOf(id, c, null) : ((typeof lprice === 'function') ? lprice(sidOf(id, c), c.n, c.price) : c.price);
      var parts = sl.map(function (x) {
        var k = keyOf(id, c, x.ver), on = has(k); slotsTotal++;
        if (on) { slotsCol++; var q = totalQtyOf(k); return vs[x.ver] + '✅' + (st.status === 'have' && q > 1 ? '×' + q : ''); }
        return vs[x.ver] + '❌';
      }).join(' ');
      var s = stateOf(id, c); if (s.st === 'have') complete++;
      return (s.st === 'have' ? '✅' : s.st === 'part' ? '🟡' : '❌') + ' ' + (icons[c.type || ''] || '🃏') + ' *' + c.n + '* ' + i18n(c, id).name + (c.rare ? ' _(' + rareLabel(c.rare) + ')_' : '') + (multi ? ' _(' + setLabelOf(c._set).split('—')[0].trim() + ')_' : '') + ' [' + parts + ']' + (dp ? ' — 💰 ' + money(dp) : '');
    });
    var pct = slotsTotal ? Math.round(slotsCol / slotsTotal * 100) : 0;
    var head = '🎩✨ *' + label + '* ✨🎩\n' + filterLabel() + (st.q ? ' · busca: "' + st.q + '"' : '') + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━';
    return head + '\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 Cartas completas: *' + complete + '/' + rows.length + '*\n🎯 Versões (master set): *' + slotsCol + '/' + slotsTotal + '* (' + pct + '%)';
  }
  function openActions() {
 var n = cur.view.length;
var bulkCondBtn = '<button type="button" class="fn-act" data-act="bulkcond"><span class="em">' + I('tag', 20) + '</span><span><b>Qualidade em lote</b><small>Define M, NM, SP, MP, HP ou D nas cópias visíveis que você já tem (dá para desfazer)</small></span></button>';

 if (isDex(st.set)) {
 var nv = dexVisible().length;
 openSheet('<div class="fn-acts">' +
 '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar Pokédex</b><small>Link e QR code só para ver; as vagas que faltam aparecem com a arte do Pokémon</small></span></button>' +
 '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + nv + ' espécie' + (nv === 1 ? '' : 's') + ' como estão na tela, com ✅ e ❌, pronto para colar no WhatsApp</small></span></button>' +
 '<button type="button" class="fn-act" data-act="dexfill"><span class="em">' + I('sparkles', 20) + '</span><span><b>Preencher vagas vazias</b><small>Escolhe uma carta para cada vaga sem carta (a mais valiosa que você tem, ou a mais barata). Não mexe nas que você já escolheu</small></span></button>' +
 bulkCondBtn +
 extraTools() + '</div>', 'Ferramentas');
 return;
 }
 if (isPk(st.set)) {
 openSheet('<div class="fn-acts"><button type="button" class="fn-act" data-act="pkedit"><span class="em">' + I('pencil', 20) + '</span><span><b>Editar posições</b><small>Escolher, trocar e tirar cartas das vagas, e adicionar páginas</small></span></button>' +
 '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar fichário</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
 '<button type="button" class="fn-act" data-act="cbedit"><span class="em">' + I('settings', 20) + '</span><span><b>Nome / excluir</b><small>Renomear ou excluir este fichário</small></span></button>' + extraTools() + '</div>', 'Ferramentas');
 return;
 }
 if (isCb(st.set)) {
    var batchAddToolBtn = (cur.binder && cbType(cur.binder) === 'manual')
      ? '<button type="button" class="fn-act" data-act="cbbatch" data-bid="' + esc(cur.binder.id) + '"><span class="em">' + I('plus', 20) + '</span><span><b>Adicionar cartas em lote</b><small>Adiciona todas as cartas de uma coleção principal ou por nome de Pokémon</small></span></button>'
      : '';
    openSheet('<div class="fn-acts">' +
      batchAddToolBtn +
      '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar fichário</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
      '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + n + ' carta' + (n === 1 ? '' : 's') + ' como estão na tela, pronto para colar no WhatsApp</small></span></button>' +
      '<button type="button" class="fn-act" data-act="bulk"><span class="em">' + I('check', 20) + '</span><span><b>Marcar várias de uma vez</b><small>Marca como coletadas as cartas visíveis deste fichário</small></span></button>' +
      bulkCondBtn +
      '<button type="button" class="fn-act" data-act="cbedit"><span class="em">' + I('pencil', 20) + '</span><span><b>Editar fichário</b><small>Nome, cor ou excluir</small></span></button>' + extraTools() + '</div>', 'Ferramentas');
    return;
  }
 openSheet('<div class="fn-acts">' +
 '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar coleção</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
 '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + n + ' carta' + (n === 1 ? '' : 's') + ' como estão na tela, pronto para colar no WhatsApp</small></span></button>' +
 '<button type="button" class="fn-act" data-act="bulk"><span class="em">' + I('check', 20) + '</span><span><b>Marcar várias de uma vez</b><small>Base set, secretas, tudo ou uma raridade: marca como coletadas as cartas visíveis (dá para desfazer)</small></span></button>' +
 bulkCondBtn +
 extraTools() +
 '</div>', 'Ferramentas');
 }
 function extraTools() {
 return '';
 }
  var shareUrl = '';
  function doShare() {
    if (DEMO) { toast('Compartilhar não funciona no modo demonstração.'); return; }
    if (!loggedIn()) { toast('Entre no MyDeck para gerar um link de compartilhamento.'); return; }
    shareUrl = '';
    var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
    var dx = isDex(st.set) || isCb(st.set) || isPk(st.set);
    if (dx && (!cur.binder || cur.pending > 0)) { toast(cur.binder ? 'Ainda carregando todas as coleções. Tente de novo em instantes.' : 'Seu fichário ainda não carregou.'); return; }
    if ((isCb(st.set) || isPk(st.set)) && !cur.cards.length) { toast('Este fichário ainda não tem cartas. Adicione cartas antes de compartilhar.'); return; }
    var ln = (!dx && langSfx(st.set)) ? '<br>Este link mostra a coleção em <b>' + ({ en: 'inglês', jp: 'japonês', cn: 'chinês' }[effLang(st.set)] || '') + '</b>, com as marcações desse idioma.' : '';
    openSheet('<div class="fn-form"><p class="fn-note"><b>' + esc(dx ? cur.binder.name : (cat.label || st.set)) + '</b><br>Quem abrir o link vê sua coleção marcada, somente leitura. Mostra o que você tem agora.' + ln + '</p>' +
      (dx ? '' : '<label>Como mostrar<select id="fn-share-mode"><option value="grid">Grade</option><option value="binder"' + (st.view === 'binder' ? ' selected' : '') + '>Fichário (páginas)</option></select></label>') +
      '<button type="button" class="fn-btn" id="fn-share-go" data-act="sharerun">' + I('link', 14) + ' Gerar link e QR code</button>' +
      '<div id="fn-share-out" hidden><input id="fn-share-url" type="text" readonly aria-label="Link"><canvas id="fn-share-qr" width="220" height="220"></canvas>' +
      '<button type="button" class="fn-btn" data-act="sharecopy">' + I('clipboard', 14) + ' Copiar link</button><button type="button" class="fn-btn is-alt" data-act="sharewa">' + I('message', 14) + ' Enviar pelo WhatsApp</button></div></div>', 'Compartilhar coleção');
  }
  async function runShare() {
    var go = $('#fn-share-go'); if (!go) return; go.disabled = true; go.textContent = 'Gerando…';
    var mode = ($('#fn-share-mode') || {}).value === 'binder' ? 'binder' : 'grid';
    var layout = { '4': 2, '9': 3, '12': 7, '16': 4, '20b': 6 }[String(st.pocket)] || 3;
    try {
var shareCards = cbRefs();
      if (isCb(st.set) && isManualStandaloneBinder(cur.binder)) {
        var mOwned = manualMapOf(cur.binder);
        if (Object.keys(mOwned).length) {
          shareCards = shareCards.concat([{ _manual_meta: true, bid: String(cur.binder.id), owned: mOwned }]);
        }
      }
      var payload = isDex(st.set)
        ? { user_id: uid(), view_mode: 'grid', layout: layout, card_ids: dexShareRefs(), binder_name: cur.binder.name }
        : (isCb(st.set) || isPk(st.set)) ? { user_id: uid(), view_mode: 'grid', layout: layout, card_ids: shareCards, binder_name: cur.binder.name }
          : { user_id: uid(), set_key: setKey(st.set) + langSfx(st.set), view_mode: mode, layout: layout };
      var r = await sbClient.from('binder_shares').insert(payload).select('token').single();
      if (r.error || !r.data) throw new Error('x');
      shareUrl = new URL('?s=' + r.data.token, location.href).href;
      $('#fn-share-url').value = shareUrl; $('#fn-share-out').hidden = false; go.hidden = true;
      var qr = $('#fn-share-qr'); if (qr && window.QRCode) QRCode.toCanvas(qr, shareUrl, { width: 220, margin: 1, color: { dark: '#1c1f2e', light: '#ffffff' } }, function () { });
      else if (qr) qr.hidden = true;
    } catch (e) { go.disabled = false; go.innerHTML = I('link') + ' Gerar link e QR code'; toast('Não foi possível gerar o link. Tente de novo.'); }
  }
  function copyShare() {
    var inp = $('#fn-share-url'); if (!inp || !inp.value) return;
    var done = function () { toast('Link copiado!'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { inp.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Selecione o link e copie.'); } });
    else { inp.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Selecione o link e copie.'); } }
  }
  function waShare() {
    if (!shareUrl) return; var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
    window.open('https://wa.me/?text=' + encodeURIComponent('Minha coleção ' + ((isDex(st.set) || isCb(st.set) || isPk(st.set)) && cur.binder ? cur.binder.name : (cat.label || '')) + ' no MyDeck: ' + shareUrl), '_blank', 'noopener');
  }
  function doCopy() {
    var t = isDex(st.set) ? dexListText() : listText();
    openSheet('<div class="fn-form"><label>Lista pronta<textarea id="fn-copytxt" readonly>' + esc(t) + '</textarea></label><button type="button" class="fn-btn" data-act="copyrun">' + I('clipboard', 14) + ' Copiar</button></div>', 'Copiar lista');
    var ta = $('#fn-copytxt'); if (ta) { ta.focus(); ta.select(); }
  }
  function runCopy() {
    var ta = $('#fn-copytxt'); if (!ta) return; var t = ta.value;
    var done = function () { toast('Lista copiada! Cole no WhatsApp.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Selecione o texto e copie.'); } });
    else { ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Selecione o texto e copie.'); } }
  }
  function doPrint() {
    if (DEMO) { toast('Imprimir não funciona no modo demonstração.'); return; }
    if (typeof printBinder !== 'function') { toast('Impressão indisponível agora. Recarregue a página.'); return; }
    var code = { '4': 2, '9': 3, '12': 7, '16': 4, '20b': 6 }[String(st.pocket)] || 3;
    try { ficBinderSize = code; if (typeof loadCollection === 'function') loadCollection(); } catch (e) { }
    var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
    closeSheet();
    var useCardModeFilter = getProgMode(st.set) === 'cards' && st.status !== 'all';
    var only = useCardModeFilter ? undefined : (st.status === 'miss' ? 'missing' : st.status === 'have' ? 'collected' : undefined);
    var listForPrint = useCardModeFilter ? cur.cards : cur.view;
    try {
      if (isCb(st.set)) Promise.resolve(printBinder(listForPrint.map(function (c) { return Object.assign({}, c, { _setId: c._set }); }), function (c) { return c._setId; }, cur.binder.name, only));
      else Promise.resolve(printBinder(listForPrint.slice(), function () { return st.set; }, (cat.label || st.set) + (langSfx(st.set) ? ' (' + effLang(st.set).toUpperCase() + ')' : ''), only, { keySetOf: function () { return st.set + langSfx(st.set); }, lang: effLang(st.set) }));
    } catch (e) { toast('Não foi possível gerar o PDF.'); }
  }
  function bulkMatch(v) {
    return function (c) {
      if (v === 'g:all') return true;
      if (v === 'g:base') return c.base !== false;
      if (v === 'g:sec') return c.base === false;
      return c.rare === v.slice(2);
    };
  }
  function doBulk() {
    var rs = {}; cur.view.forEach(function (c) { if (c.rare) rs[c.rare] = (rs[c.rare] || 0) + 1; });
    var keys = Object.keys(rs).sort(function (a, b) { return rareRank(b) - rareRank(a); });
    if (!cur.view.length) { toast('Nenhuma carta visível para marcar.'); return; }
    var nBase = cur.view.filter(bulkMatch('g:base')).length, nSec = cur.view.filter(bulkMatch('g:sec')).length;
    var pl = function (n) { return ' (' + n + ' carta' + (n > 1 ? 's' : '') + ')'; };
    var opts = '';
    if (nBase && nSec) opts += '<option value="g:base">Base set inteiro' + pl(nBase) + '</option><option value="g:sec">Secretas' + pl(nSec) + '</option>';
    opts += '<option value="g:all">Tudo que está na tela' + pl(cur.view.length) + '</option>';
    if (keys.length) opts += '<option disabled>— ou por raridade —</option>' + keys.map(function (k) { return '<option value="r:' + esc(k) + '">' + esc(rareLabel(k)) + pl(rs[k]) + '</option>'; }).join('');
    var body = '<div class="fn-form"><label>O que marcar<select id="fn-bulk-r">' + opts + '</select></label>' +
      '<div class="fn-warn" id="fn-bulk-info"></div><button type="button" class="fn-btn" id="fn-bulk-go" data-act="bulkrun">Marcar como coletadas</button><button type="button" class="fn-btn is-alt" data-close>Cancelar</button></div>';
    openSheet(body, 'Marcar várias de uma vez');
    var upd = function () {
      var r = $('#fn-bulk-r').value, n = 0, cards = 0;
      cur.view.filter(bulkMatch(r)).forEach(function (c) { var t = 0; slotsOf(st.set, c).forEach(function (x) { if (!has(keyOf(st.set, c, x.ver))) t++; }); if (t) cards++; n += t; });
      $('#fn-bulk-info').innerHTML = n ? 'Vai marcar <b>' + n + (n > 1 ? ' versões' : ' versão') + '</b> em <b>' + cards + ' carta' + (cards > 1 ? 's' : '') + '</b> como coletadas (1 cópia cada). Só as cartas que estão visíveis agora, respeitando busca e filtros.' : 'Todas as cartas visíveis dessa opção já estão marcadas.';
      $('#fn-bulk-go').disabled = !n;
    };
    $('#fn-bulk-r').addEventListener('change', upd); upd();
  }
  async function runBulk() {
    var sel = $('#fn-bulk-r'); if (!sel) return; var rare = sel.value, id = st.set, keys = [];
    cur.view.filter(bulkMatch(rare)).forEach(function (c) { slotsOf(id, c).forEach(function (x) { var k = keyOf(id, c, x.ver); if (!has(k)) keys.push(k); }); });
    if (!keys.length) { toast('Já estão todas marcadas.'); closeSheet(); return; }
    var go = $('#fn-bulk-go'); if (go) { go.disabled = true; go.textContent = 'Marcando…'; }
    if (DEMO) { keys.forEach(function (k) { demoSet.add(k); }); closeSheet(); renderAll(); bulkDone(keys, keys.length, false); return; }
    if (!loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); closeSheet(); return; }
    var mb = activeManualBinder(id);
  if (mb) {
    var mapBulk = Object.assign({}, manualMapOf(mb));
    keys.forEach(function (k) { mapBulk[k] = { qty: 1, origins: [] }; });
    var okBulk = await saveManualMapBatch(mb, mapBulk);
    closeSheet(); progCache = {}; renderAll();
    bulkDone(okBulk ? keys : [], keys.length, !okBulk);
    return;
  }

  var done = 0, failed = false, okKeys = [];
  for (var i = 0; i < keys.length; i += 50) {
    var chunk = keys.slice(i, i + 50);
    chunk.forEach(function (k) { collected.add(k); collectedQty.set(k, { qty: 1, origins: [] }); });
    var res; try { res = await sbClient.from('collection').upsert(chunk.map(function (k) { return { slot_key: k, user_id: uid(), quantity: 1, origins: [] }; }), { onConflict: 'user_id,slot_key' }); } catch (e) { res = { error: e }; }
    if (res && res.error) { chunk.forEach(function (k) { collected.delete(k); collectedQty.delete(k); }); failed = true; console.error(res.error); break; }
    done += chunk.length; okKeys = okKeys.concat(chunk); if (go) go.textContent = 'Marcando… ' + done + '/' + keys.length;
  }
    closeSheet(); progCache = {}; renderAll();
    bulkDone(okKeys, keys.length, failed);
  }
  var lastBulk = null;
  function bulkDone(okKeys, total, failed) {
    lastBulk = okKeys.slice();
    if (!okKeys.length) { toast('Não foi possível marcar. Tente de novo.'); return; }
    openSheet('<div class="fn-form"><p class="fn-note"><b>' + okKeys.length + (okKeys.length === 1 ? ' versão marcada' : ' versões marcadas') + ' como coletadas.</b>' + (failed ? '<br>Houve um erro e só marquei ' + okKeys.length + ' de ' + total + '. Você pode tentar de novo.' : '') +
      '<br>Se foi sem querer, dá para desfazer agora: só tira o que esta marcação adicionou.</p>' +
      '<button type="button" class="fn-btn is-alt" data-act="bulkundo">' + I('undo', 14) + ' Desfazer esta marcação</button><button type="button" class="fn-btn" data-close>Fechar</button></div>', 'Marcação concluída');
  }
  async function runUndoBulk() {
    var keys = lastBulk || []; if (!keys.length) { closeSheet(); return; }
    var btn = $('#fn-overlay [data-act="bulkundo"]'); if (btn) { btn.disabled = true; btn.textContent = 'Desfazendo…'; }

    if (String(keys[0]).indexOf('mcb:') === 0) {
      var bid = String(keys[0]).split(':')[1];
      var mb = cbById(bid);
      if (mb) {
        var mapUndo = Object.assign({}, manualMapOf(mb));
        keys.forEach(function (k) { delete mapUndo[k]; });
        var savedUndo = await saveManualMapBatch(mb, mapUndo);
        if (savedUndo) {
          lastBulk = null;
          closeSheet(); progCache = {}; renderAll();
          toast('Marcação desfeita (' + keys.length + (keys.length === 1 ? ' versão' : ' versões') + ').');
        } else {
          closeSheet();
          toast('Não foi possível desfazer. Tente de novo.');
        }
      } else {
        closeSheet();
      }
      return;
    }

    if (DEMO) { keys.forEach(function (k) { demoSet.delete(k); demoQty.delete(k); }); lastBulk = null; closeSheet(); progCache = {}; renderAll(); toast('Marcação desfeita.'); return; }
    if (!loggedIn()) { closeSheet(); return; }
    var removed = [], failed = false;
    for (var i = 0; i < keys.length; i += 50) {
      var chunk = keys.slice(i, i + 50), res;
      try { res = await sbClient.from('collection').delete().eq('user_id', uid()).in('slot_key', chunk); } catch (e) { res = { error: e }; }
      if (res && res.error) { failed = true; console.error(res.error); break; }
      chunk.forEach(function (k) { collected.delete(k); collectedQty.delete(k); }); removed = removed.concat(chunk);
    }
    lastBulk = failed ? keys.filter(function (k) { return removed.indexOf(k) < 0; }) : null;
    closeSheet(); progCache = {}; renderAll();
    toast(failed ? 'Desfiz ' + removed.length + ' de ' + keys.length + '. Houve um erro.' : 'Marcação desfeita (' + removed.length + (removed.length === 1 ? ' versão' : ' versões') + ').');
  }

  var lastBulkCond = null;

function bulkCondTargets() {
  var id = st.set, targets = [], seen = {};
  function pushTarget(key, kId) {
    if (!key || seen[key]) return;
    var e = entryOf(key);
    var lots = lotsOf(key);
    var hasBase = e && e.qty > 0;
    var activeLots = lots.filter(function (l) { return (Number(l.qty) || 0) > 0; });
    if (!hasBase && !activeLots.length) return;
    seen[key] = true;
    var totalCopies = (hasBase ? e.qty : 0) + activeLots.reduce(function (acc, l) { return acc + (Number(l.qty) || 0); }, 0);
    targets.push({ key: key, kId: kId || '', copies: totalCopies });
  }

  if (isDex(id)) {
    var bid = (cur.binder && cur.binder.id) || String(id).replace(/^dex:/, '') || 'shared';
    dexVisible().forEach(function (x) {
      var c = x.c;
      if (!c) return;
      var sid = c._set || sidOf(id, c);
      slotsOf(id, c).forEach(function (s) {
        var rk = resolveDexKey(bid, sid, c.n, s.ver) || keyOf(id, c, s.ver);
        pushTarget(rk, ck(c));
      });
    });
  } else {
    (cur.view || []).forEach(function (c) {
      slotsOf(id, c).forEach(function (s) {
        pushTarget(keyOf(id, c, s.ver), ck(c));
      });
    });
  }
  return targets;
}

function buildCondOriginsForTarget(key, code) {
  var e = entryOf(key);
  var meta = parseOriginsMeta(e.origins);
  var nextCond = e.qty > 0 ? code : meta.cond;
  var nextLots = meta.lots.map(function (l) {
    if ((Number(l.qty) || 0) <= 0) return l;
    return Object.assign({}, l, { cond: code });
  });
  return buildOriginsMeta(meta.plain, nextCond, nextLots);
}

function doBulkCond() {
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
  var targets = bulkCondTargets();
  if (!targets.length) { toast('Nenhuma carta/cópia coletada visível para atualizar qualidade.'); return; }
  var totCopies = targets.reduce(function (acc, t) { return acc + t.copies; }, 0);
  var opts = CARD_CONDITIONS.map(function (q) {
    return '<option value="' + esc(q.code) + '">' + esc(q.code + ' · ' + q.label) + '</option>';
  }).join('');
  var body = '<div class="fn-form"><label>Nova qualidade<select id="fn-bulkcond-r">' + opts + '</select></label>' +
    '<div class="fn-warn">Vai aplicar em <b>' + targets.length + '</b> slot' + (targets.length === 1 ? '' : 's') +
    ' (<b>' + totCopies + '</b> cópia' + (totCopies === 1 ? '' : 's') + ' no total) visíveis agora, mantendo quantidades e origens.</div>' +
    '<button type="button" class="fn-btn" id="fn-bulkcond-go" data-act="bulkcondrun">Aplicar qualidade</button>' +
    '<button type="button" class="fn-btn is-alt" data-close>Cancelar</button></div>';
  openSheet(body, 'Qualidade em lote');
}

async function runBulkCond() {
  var sel = $('#fn-bulkcond-r'); if (!sel) return;
  var code = sel.value;
  if (!isValidCond(code)) { toast('Escolha uma qualidade válida.'); return; }
  var targets = bulkCondTargets();
  if (!targets.length) { closeSheet(); return; }

  var go = $('#fn-bulkcond-go'); if (go) { go.disabled = true; go.textContent = 'Salvando…'; }

  var snapshots = targets.map(function (t) {
    var e = entryOf(t.key);
    return {
      key: t.key,
      kId: t.kId,
      qty: Math.max(1, e.qty || 0),
      origins: (e.origins || []).slice(),
      nextOrigins: buildCondOriginsForTarget(t.key, code)
    };
  });

  if (DEMO) {
    snapshots.forEach(function (s) {
      demoSet.add(s.key);
      demoQty.set(s.key, { qty: s.qty, origins: s.nextOrigins });
    });
    closeSheet(); progCache = {}; renderAll();
    bulkCondDone(snapshots, snapshots.length, false);
    return;
  }

  var mb = activeManualBinder(st.set);
  if (mb) {
    if (!loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); closeSheet(); return; }
    var mapCond = Object.assign({}, manualMapOf(mb));
    snapshots.forEach(function (it) {
      mapCond[it.key] = { qty: it.qty, origins: it.nextOrigins };
    });
    var okCond = await saveManualMapBatch(mb, mapCond);
    closeSheet(); progCache = {}; renderAll();
    bulkCondDone(okCond ? snapshots.map(function (it) {
      return { key: it.key, kId: it.kId, qty: it.qty, origins: it.origins };
    }) : [], snapshots.length, !okCond);
    return;
  }

  if (!loggedIn()) { toast('Entre no MyDeck para salvar suas cartas.'); closeSheet(); return; }
  if (typeof saveSlot !== 'function') { toast('Não foi possível salvar agora. Recarregue a página.'); closeSheet(); return; }

  var done = 0, failed = false, okItems = [];
  for (var i = 0; i < snapshots.length; i += 50) {
    var chunk = snapshots.slice(i, i + 50);
    var prevChunk = chunk.map(function (it) {
      return collectedQty.has(it.key) ? Object.assign({}, collectedQty.get(it.key), { origins: (collectedQty.get(it.key).origins || []).slice() }) : null;
    });

    chunk.forEach(function (it) {
      collected.add(it.key);
      collectedQty.set(it.key, { qty: it.qty, origins: it.nextOrigins });
    });

    var res;
    try {
      res = await sbClient.from('collection').upsert(chunk.map(function (it) {
        return { slot_key: it.key, user_id: uid(), quantity: it.qty, origins: it.nextOrigins };
      }), { onConflict: 'user_id,slot_key' });
    } catch (e) { res = { error: e }; }

    if (res && res.error) {
      chunk.forEach(function (it, idx) {
        if (prevChunk[idx]) collectedQty.set(it.key, prevChunk[idx]);
        else collectedQty.delete(it.key);
      });
      failed = true;
      console.error(res.error);
      break;
    }

    done += chunk.length;
    okItems = okItems.concat(chunk.map(function (it) {
      return { key: it.key, kId: it.kId, qty: it.qty, origins: it.origins };
    }));
    if (go) go.textContent = 'Salvando… ' + done + '/' + snapshots.length;
  }

  closeSheet(); progCache = {}; renderAll();
  bulkCondDone(okItems, snapshots.length, failed);
}

function bulkCondDone(okItems, total, failed) {
  lastBulkCond = okItems.slice();
  if (!okItems.length) { toast('Não foi possível atualizar a qualidade. Tente de novo.'); return; }
  openSheet('<div class="fn-form"><p class="fn-note"><b>' + okItems.length + (okItems.length === 1 ? ' slot atualizado.' : ' slots atualizados.') + '</b>' +
    (failed ? '<br>Houve um erro e só atualizei ' + okItems.length + ' de ' + total + '.' : '') +
    '<br>Se quiser, dá para desfazer esta alteração agora.</p>' +
    '<button type="button" class="fn-btn is-alt" data-act="bulkcondundo">' + I('undo', 14) + ' Desfazer qualidade em lote</button>' +
    '<button type="button" class="fn-btn" data-close>Fechar</button></div>', 'Qualidade atualizada');
}

async function runUndoBulkCond() {
  var items = lastBulkCond || []; if (!items.length) { closeSheet(); return; }
  var btn = $('#fn-overlay [data-act="bulkcondundo"]'); if (btn) { btn.disabled = true; btn.textContent = 'Desfazendo…'; }

  if (String(items[0].key).indexOf('mcb:') === 0) {
    var bid = String(items[0].key).split(':')[1];
    var mb = cbById(bid);
    if (mb) {
      var mapUndo = Object.assign({}, manualMapOf(mb));
      items.forEach(function (it) {
        mapUndo[it.key] = { qty: it.qty, origins: it.origins };
      });
      var savedUndo = await saveManualMapBatch(mb, mapUndo);
      if (savedUndo) {
        lastBulkCond = null;
        closeSheet(); progCache = {}; renderAll();
        toast('Qualidade em lote desfeita (' + items.length + (items.length === 1 ? ' slot' : ' slots') + ').');
      } else {
        closeSheet();
        toast('Não foi possível desfazer. Tente de novo.');
      }
    } else {
      closeSheet();
    }
    return;
  }

  if (DEMO) {
    items.forEach(function (it) {
      demoSet.add(it.key);
      demoQty.set(it.key, { qty: it.qty, origins: it.origins });
    });
    lastBulkCond = null; closeSheet(); progCache = {}; renderAll();
    toast('Qualidade em lote desfeita.');
    return;
  }

  if (!loggedIn()) { closeSheet(); return; }

  var restored = [], failed = false;
  for (var i = 0; i < items.length; i += 50) {
    var chunk = items.slice(i, i + 50), res;
    try {
      res = await sbClient.from('collection').upsert(chunk.map(function (it) {
        return { slot_key: it.key, user_id: uid(), quantity: it.qty, origins: it.origins };
      }), { onConflict: 'user_id,slot_key' });
    } catch (e) { res = { error: e }; }

    if (res && res.error) { failed = true; console.error(res.error); break; }
    chunk.forEach(function (it) {
      collected.add(it.key);
      collectedQty.set(it.key, { qty: it.qty, origins: it.origins });
    });
    restored = restored.concat(chunk);
  }

  lastBulkCond = failed ? items.filter(function (it) { return !restored.some(function (r) { return r.key === it.key; }); }) : null;
  closeSheet(); progCache = {}; renderAll();
  toast(failed ? 'Restaurei ' + restored.length + ' de ' + items.length + '. Houve um erro.' : 'Qualidade em lote desfeita (' + restored.length + (restored.length === 1 ? ' slot' : ' slots') + ').');
}

  // ── folhas ─────────────────────────────────────────────────
  function openSheet(inner, title, extra) {
    var ov = $('#fn-overlay'); ov.hidden = false; ov.dataset.detail = ''; ov.classList.remove('is-drawer');
    ov.innerHTML = '<div class="fn-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="fn-sheet-h"><h3>' + esc(title) + '</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + inner + '</div></div>';
    document.body.style.overflow = 'hidden';
    if (extra) extra(ov);
  }
  function closeSheet() { closeZoom(); var ov = $('#fn-overlay'); ov.hidden = true; ov.innerHTML = ''; ov.dataset.detail = ''; ov.classList.remove('is-drawer'); document.body.style.overflow = ''; }
  // carta em foco: toque na imagem do detalhe para ver grande. A tela de trás fica travada:
  // rolar ou beliscar aproxima, arrastar move, tocar na carta alterna 100% / 250%, tocar fora (ou Esc) volta.
  var zoomOff = null;
  function openZoom(img) {
    if (!img) return;
    closeZoom();
    var MAX = 5, TOQUE = 2.5;
    var z = document.createElement('div');
    z.id = 'fn-zoom'; z.tabIndex = -1;
    z.setAttribute('role', 'dialog'); z.setAttribute('aria-modal', 'true'); z.setAttribute('aria-label', 'Carta ampliada');
    z.innerHTML = '<img draggable="false" alt="">' +
      '<button type="button" class="fn-zoom-x" data-z="close" aria-label="Fechar a carta ampliada">×</button>' +
      '<div class="fn-zoom-bar"><button type="button" data-z="out" aria-label="Afastar">−</button><output aria-live="polite">100%</output><button type="button" data-z="in" aria-label="Aproximar">+</button></div>';
    var big = z.querySelector('img'), out = z.querySelector('output');
    big.alt = img.alt; big.src = img.currentSrc || img.src;
    // coleções antigas: a imagem do detalhe é pequena; troca pela versão grande quando ela chegar
    if (/images\.pokemontcg\.io\/.+\.png$/.test(big.src) && !/_hires\.png$/.test(big.src)) {
      var hi = new Image(); hi.onload = function () { big.src = hi.src; }; hi.src = big.src.replace(/\.png$/, '_hires.png');
    }
    var s = 1, x = 0, y = 0, dedos = new Map(), arrastou = false;
    // não deixa a carta sair da tela: menor que a tela fica no lugar; maior, anda só até a borda
    function limite(v, tam, centro, tela) { return tam <= tela ? 0 : Math.max(tela - centro - tam / 2, Math.min(tam / 2 - centro, v)); }
    function centro() { return { x: big.offsetLeft + big.offsetWidth / 2, y: big.offsetTop + big.offsetHeight / 2 }; }
    function aplica(suave) {
      var c = centro();
      x = limite(x, big.offsetWidth * s, c.x, z.clientWidth); y = limite(y, big.offsetHeight * s, c.y, z.clientHeight);
      z.classList.toggle('is-smooth', !!suave); z.classList.toggle('is-in', s > 1.001);
      big.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
      out.textContent = Math.round(s * 100) + '%';
    }
    function ponto(px, py) { var r = z.getBoundingClientRect(), c = centro(); return { x: px - r.left - c.x, y: py - r.top - c.y }; }
    // aproxima mantendo parado o ponto p (onde está o mouse ou os dedos)
    function aproxima(novo, p, suave) {
      novo = Math.max(1, Math.min(MAX, novo)); p = p || { x: 0, y: 0 };
      x = p.x - (p.x - x) * novo / s; y = p.y - (p.y - y) * novo / s; s = novo; aplica(suave);
    }
    function inteira() { s = 1; x = y = 0; aplica(true); }
    function par() { var v = Array.from(dedos.values()); return { d: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y), x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 }; }

    z.addEventListener('wheel', function (e) {
      e.preventDefault();
      var dy = Math.max(-200, Math.min(200, e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY));
      aproxima(s * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), ponto(e.clientX, e.clientY));
    }, { passive: false });
    z.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button') || e.button > 0) return;
      arrastou = dedos.size > 0;
      dedos.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
      try { z.setPointerCapture(e.pointerId); } catch (err) { }
    });
    z.addEventListener('pointermove', function (e) {
      var p = dedos.get(e.pointerId); if (!p) return;
      if (dedos.size > 1) { // beliscar
        var a = par(); p.x = e.clientX; p.y = e.clientY; var b = par();
        arrastou = true; x += b.x - a.x; y += b.y - a.y;
        aproxima(a.d ? s * b.d / a.d : s, ponto(b.x, b.y));
        return;
      }
      if (!arrastou && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 6) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      arrastou = true; p.x = e.clientX; p.y = e.clientY;
      if (s > 1) { x += dx; y += dy; z.classList.add('is-drag'); aplica(); }
    });
    function solta(e) { dedos.delete(e.pointerId); if (!dedos.size) z.classList.remove('is-drag'); }
    z.addEventListener('pointerup', solta);
    z.addEventListener('pointercancel', solta);
    z.addEventListener('click', function (e) {
      e.stopPropagation();
      var bt = e.target.closest('[data-z]');
      if (bt) { if (bt.dataset.z === 'close') closeZoom(true); else aproxima(bt.dataset.z === 'in' ? s * 1.5 : s / 1.5, null, true); return; }
      if (arrastou) { arrastou = false; return; }
      var r = big.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeZoom(true);
      else if (s > 1.001) inteira();
      else aproxima(TOQUE, ponto(e.clientX, e.clientY), true);
    });
    z.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === '+' || k === '=') aproxima(s * 1.5, null, true);
      else if (k === '-') aproxima(s / 1.5, null, true);
      else if (k === '0') inteira();
      else if (k.indexOf('Arrow') === 0) { x += k === 'ArrowLeft' ? 60 : k === 'ArrowRight' ? -60 : 0; y += k === 'ArrowUp' ? 60 : k === 'ArrowDown' ? -60 : 0; aplica(true); }
      else return;
      e.preventDefault();
    });
    var redimensionou = function () { aplica(); };
    window.addEventListener('resize', redimensionou);
    zoomOff = function () { window.removeEventListener('resize', redimensionou); };
    document.body.appendChild(z);
    z.focus({ preventScroll: true });
  }
  function closeZoom(voltaFoco) {
    var z = $('#fn-zoom'); if (!z) return;
    if (zoomOff) { zoomOff(); zoomOff = null; }
    z.remove();
    if (voltaFoco) { var b = $('#fn-overlay [data-act="zoomcard"]'); if (b) b.focus({ preventScroll: true }); }
  }
  function openDetail(n, keep) {
    var c = findCard(n); if (!c) return;
    var id = st.set, kId = ck(c), info = i18n(c, id), r = rareCls(c.rare), title = info.name + ' · #' + c.n;
    var sub = [rareLabel(c.rare), c.type, c.artist ? 'ilustração: ' + c.artist : ''].filter(Boolean).join(' · ');

    var isManualBinder = isCb(id) && cur.binder && cbType(cur.binder) === 'manual';
    var isDexBinder = isDex(id) && cur.binder && c._dex != null;
    var canRemoveFromBinder = isManualBinder || isDexBinder;

    var favBtnHtml = '<button type="button" class="fn-btn is-alt" data-act="favtoggle" data-n="' + esc(kId) + '">' +
      (isFav(c) ? I('star', 14, { fill: true }) + ' Favorita — toque para tirar' : I('star') + ' Favoritar') +
    '</button>';

    var secondaryBtnHtml = canRemoveFromBinder
      ? '<button type="button" class="fn-btn is-alt" data-act="binderremove" data-n="' + esc(kId) + '"' +
          (isDexBinder ? ' data-dex="' + esc(c._dex) + '"' : '') + '>' +
          I('trash', 14) + ' Tirar deste fichário' +
        '</button>'
      : '<button type="button" class="fn-btn is-alt" data-act="cbmember" data-n="' + esc(kId) + '">' +
          I('folder', 14) + ' Guardar em fichário…' +
        '</button>';

    var detailActionsHtml = (!SHARE && (loggedIn() || DEMO))
      ? '<div class="fn-dexact">' + favBtnHtml + secondaryBtnHtml + '</div>'
      : '';

    var html = '<div class="fn-detail">' +
      '<div class="fn-detail-top">' +
        '<button type="button" class="fn-detail-img" data-act="zoomcard" aria-label="Ampliar a carta"><img alt="' + esc(info.name) + '" src="' + esc(imgSrc(cur.d, id, c, true)) + '"></button>' +
        '<div class="fn-detail-info">' +
          '<h4>' + esc(info.name) + '</h4>' +
          '<p>' + (sub ? '<span class="' + r + '">' + esc(sub) + '</span><br>' : '') +
            'Preço de referência: <b>' + esc(priceFmt(c, id)) + '</b>' +
            (isCb(id) ? '<br>Coleção: <b>' + esc(setLabelOf(c._set)) + '</b>' : '') +
          '</p>' +
        '</div>' +
      '</div>' +
      (SHARE ? verRO(id, c) : verBlocks(id, c)) +
      detailActionsHtml +
      (!SHARE && isDex(id) && c._dex ? '<div class="fn-dexact"><p class="fn-note">Vaga #' + c._dex + ' da Pokédex · ' + esc(setLabelOf(c._set).split('—')[0].trim()) + '</p><button type="button" class="fn-btn is-alt" data-dexpick="' + c._dex + '">' + I('repeat', 14) + ' Trocar a carta desta vaga</button></div>' : '') +
    '</div>';

    if (keep) {
      var b = $('#fn-overlay .fn-sheet-b');
      if (b) {
        b.innerHTML = html;
        var h3 = $('#fn-overlay .fn-sheet-h h3'); if (h3) h3.textContent = title;
        var shKeep = $('#fn-overlay .fn-sheet'); if (shKeep) shKeep.classList.add('fn-sheet-detail');
        return;
      }
    }
    openSheet(html, title, function (ov) {
      ov.dataset.detail = String(kId);
      var sh = ov.querySelector('.fn-sheet');
      if (sh) sh.classList.add('fn-sheet-detail');
    });
    $('#fn-overlay').dataset.detail = String(kId);
  }

  // ── navegação por blocos (eras) e expansões ──────────────
  var progCache = {};
  function progOf(id) {
    var mode = getProgMode(id);
    var cacheKey = id + ':' + mode;
    if (progCache[cacheKey] !== undefined) return progCache[cacheKey];
    var d = setData(id); if (!d || !d.cards || !d.cards.length) return null;
    var tot = 0, got = 0;
    if (mode === 'cards') {
      d.cards.forEach(function (c) {
        tot++;
        if (slotsOf(id, c).some(function (x) { return has(keyOf(id, c, x.ver)); })) got++;
      });
    } else {
      d.cards.forEach(function (c) { slotsOf(id, c).forEach(function (x) { tot++; if (has(keyOf(id, c, x.ver))) got++; }); });
    }
    return (progCache[cacheKey] = tot ? { got: got, tot: tot, pct: Math.round(got / tot * 100) } : null);
  }
  function seriesOrder() {
    var meta = (typeof SERIES_META !== 'undefined' && SERIES_META) || {}, keys = Object.keys(meta);
    SET_CATALOG.forEach(function (s) { var k = s.series || 'Outros'; if (keys.indexOf(k) < 0) keys.push(k); });
    return keys;
  }
  function blockTitle(k) {
    var meta = (typeof SERIES_META !== 'undefined' && SERIES_META && SERIES_META[k]) || null;
    return plainName(meta ? (meta.sub || meta.t) : (GROUP_NAME[k] || k));
  }
function openBlocks() {
  var v = LS.get('open', null);
  if (v) return v;
  if (isHome(st.set)) return ['__cb', '__dex'];
  return [(SET_CATALOG.filter(function (s) { return s.id === st.set; })[0] || {}).series];
}
  function treeHtml() {
    var open = openBlocks(), by = {};
    SET_CATALOG.forEach(function (s) { (by[s.series || 'Outros'] = by[s.series || 'Outros'] || []).push(s); });
    var html = seriesOrder().filter(function (k) { return by[k] && by[k].length; }).map(function (k) {
      var sets = by[k], got = 0, tot = 0;
      var rows = sets.map(function (s) {
        var p = progOf(s.id); if (p) { got += p.got; tot += p.tot; }
        var nm = (s.label || '').split('—').slice(1).join('—').trim() || s.label, code = (s.label || '').split('—')[0].trim();
        return '<button type="button" class="fn-set' + (s.id === setKey(st.set) ? ' is-cur' : '') + '" data-pick="' + esc(s.id) + '" data-find="' + esc((nm + ' ' + code).toLowerCase()) + '">' +
          '<span class="em has-ico">' + setIco(s.id, s.emoji) + '</span><span class="tx"><b>' + esc(nm) + '</b><small>' + esc(code) + (s.upcoming ? ' · em breve' : '') + '</small>' +
          (p ? '<div class="mini"><i style="width:' + p.pct + '%"></i></div>' : '') + '</span>' +
          '<span class="pc' + (p && p.pct ? '' : ' z') + '">' + (p ? p.pct + '%' : '—') + '</span></button>';
      }).join('');
      var isOpen = open.indexOf(k) >= 0, bp = tot ? Math.round(got / tot * 100) : null;
      return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="' + esc(k) + '">' +
        '<button type="button" class="fn-blk-h" data-blk="' + esc(k) + '" aria-expanded="' + isOpen + '"><span class="ch">▸</span><span class="t">' + esc(blockTitle(k)) + '</span>' +
        '<span class="n">' + (bp != null ? '<b>' + bp + '%</b> · ' : '') + sets.length + '</span></button><div class="fn-blk-b">' + rows + '</div></section>';
    }).join('');
    var homeRow = '<button type="button" class="fn-set fn-home-row' + (isHome(st.set) ? ' is-cur' : '') + '" data-pick="home" data-find="meus fichários personalizados início home"><span class="em">' + MD_ICO('home', { size: 18 }) + '</span><span class="tx"><b>Meus fichários</b><small>Visão geral</small></span></button>';
    return homeRow + cbTreeHtml() + dexTreeHtml() + artTreeHtml() + (html || '<div class="fn-tree-empty">Nenhuma coleção encontrada.</div>');
  }
  function ensureSideToggle() {
    if (SHARE || $('#fn-side-toggle')) return;
    var top = $('.fn-top');
    if (!top) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'fn-side-toggle';
    btn.className = 'fn-side-toggle';
    btn.dataset.act = 'sidetoggle';
    var back = $('.fn-back', top);
    if (back && back.nextSibling) top.insertBefore(btn, back.nextSibling);
    else top.prepend(btn);
  }

  function applySideCollapsed() {
    ensureSideToggle();
    var collapsed = !!st.sideCollapsed;
    document.body.classList.toggle('fn-side-collapsed', collapsed);
    var btn = $('#fn-side-toggle');
    if (btn) {
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.setAttribute('aria-label', collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral');
      btn.title = collapsed ? 'Mostrar coleções e fichários' : 'Recolher barra lateral';
      btn.innerHTML = (collapsed ? I('panel-left-open', 16) || '▸' : I('panel-left-close', 16) || '◂') +
        '<span>' + (collapsed ? 'Coleções' : 'Recolher') + '</span>';
    }
  }

  function toggleSideCollapsed() {
    st.sideCollapsed = !st.sideCollapsed;
    LS.set('sideCollapsed', st.sideCollapsed);
    applySideCollapsed();
  }

  function sideHtml() { return '<input class="fn-tsearch" type="search" placeholder="Buscar coleção…" autocomplete="off" aria-label="Buscar coleção"><div class="fn-tree">' + treeHtml() + '</div>'; }
  function renderSide() {
    applySideCollapsed();
    var side = $('#fn-side'); if (!side) return;
    if (!$('.fn-tsearch', side)) side.innerHTML = sideHtml(); else $('.fn-tree', side).innerHTML = treeHtml();
    applyTreeFilter(side);
    var cur = $('.fn-set.is-cur', side);
    if (cur && innerWidth >= 1000) { var r = cur.getBoundingClientRect(), sr = side.getBoundingClientRect(); if (r.top < sr.top + 40 || r.bottom > sr.bottom - 40) side.scrollTop += (r.top - sr.top) - sr.height / 3; }
  }
  function applyTreeFilter(root) {
    if (!root) return; var inp = $('.fn-tsearch', root); if (!inp) return; var q = inp.value.trim().toLowerCase();
    $$('.fn-blk', root).forEach(function (b) {
      var any = false;
      $$('.fn-set', b).forEach(function (r) { var ok = !q || r.dataset.find.indexOf(q) >= 0; r.hidden = !ok; if (ok) any = true; });
      b.hidden = !!q && !any; if (q && any) b.classList.add('is-open');
    });
  }
  function toggleBlock(k) {
    var open = openBlocks().slice(), i = open.indexOf(k); if (i >= 0) open.splice(i, 1); else open.push(k);
    LS.set('open', open);
    $$('.fn-blk[data-blk-id="' + CSS.escape(String(k)) + '"]').forEach(function (b) { b.classList.toggle('is-open', i < 0); var h = $('.fn-blk-h', b); if (h) h.setAttribute('aria-expanded', String(i < 0)); });
  }
  function openDrawer() {
    var ov = $('#fn-overlay'); ov.hidden = false; ov.dataset.detail = ''; ov.classList.add('is-drawer');
    ov.innerHTML = '<div class="fn-drawer" role="dialog" aria-modal="true" aria-label="Escolher coleção"><div class="fn-sheet-h"><h3>Coleções</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + sideHtml() + '</div></div>';
    document.body.style.overflow = 'hidden';
    var cur = $('.fn-drawer .fn-set.is-cur'), body = $('.fn-drawer .fn-sheet-b'); if (cur && body) body.scrollTop = Math.max(0, cur.offsetTop - body.clientHeight / 3);
  }
  function pickSet(id) {
    if (!isPk(id) || String(id) !== String(st.set)) pkEdit = false;
    pkSpecies = false;
    dexLimit = 300; st.set = id; st.q = ''; st.status = 'all'; st.sort = 'num'; st.bpage = 0; st.artist = ''; st.collapsedSecs = {};
    try { history.replaceState(null, '', '#' + id); } catch (e) { }
    $('#fn-q').value = '';
    var langs = langsOf(id); if (langs && langs.indexOf(st.lang) < 0) st.lang = 'en';
    var bObj = isCb(id) ? cbBinder(id) : null;
    var ser = isDex(id) ? '__dex'
      : isPk(id) ? '__cb'
        : bObj ? (cbType(bObj) === 'artist' ? '__art' : '__cb')
          : (SET_CATALOG.filter(function (x) { return x.id === setKey(id); })[0] || {}).series;
    var ob = openBlocks();
    if (ser && ob.indexOf(ser) < 0) { ob.push(ser); LS.set('open', ob); }
    closeSheet(); renderAll(); window.scrollTo({ top: 0 });
  }

  // ── avisos ─────────────────────────────────────────────────
  var toastT;
  function toast(msg) { var t = $('#fn-toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }
  function banner() {
    var b = $('#fn-banner');
    if (SHARE) { b.hidden = false; b.innerHTML = '<b>Coleção compartilhada</b> — somente leitura. Mostra o que a pessoa tinha quando gerou o link. <a href="./">Entrar no MyDeck</a>'; return; }
    if (DEMO) { b.hidden = false; b.innerHTML = '<b>Modo demonstração</b> — coleção fictícia só nesta tela. Nada é salvo.'; return; }
    if (!loggedIn()) { b.hidden = false; b.innerHTML = 'Você ainda não entrou. <a href="./">Entre no MyDeck</a> e volte aqui para ver e marcar a sua coleção.'; }
    else b.hidden = true;
    var u = $('#fn-user'); try { var cu = currentUser; u.textContent = cu ? ((cu.user_metadata && (cu.user_metadata.name || cu.user_metadata.full_name)) || (cu.email || '').split('@')[0]) : ''; } catch (e) { }
  }

  // ── helper origem ──────────────────────────────────────────
  function applyOriginValue(dataset, chosenVal) {
    var cSel = findCard(dataset.n);
    if (!cSel) return;
    var val = chosenVal || '';
    if (dataset.lot != null) {
      var kLotO = keyOf(st.set, cSel, dataset.ver);
      var listO = lotsOf(kLotO);
      var idxO = Number(dataset.lot);
      if (listO[idxO]) {
        listO[idxO].origins = val ? [val] : [];
        saveLots(kLotO, listO);
        patchOne(ck(cSel));
      }
    } else {
      var kBase = keyOf(st.set, cSel, dataset.ver);
      var eBase = entryOf(kBase);
      var meta = parseOriginsMeta(eBase.origins);
      var nextOrigins = buildOriginsMeta(val ? [val] : [], meta.cond, meta.lots);
      setEntry(dataset.n, dataset.ver, Math.max(1, eBase.qty), nextOrigins);
    }
  }

  function closeAllOriginMenus() {
    $$('.origem-menu').forEach(function (m) { m.hidden = true; });
    $$('.origem-trigger').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  // ── eventos ────────────────────────────────────────────────
  var qT;
  function bind() {
    $('#fn-q').addEventListener('input', function (e) { clearTimeout(qT); var v = e.target.value; qT = setTimeout(function () { st.q = v; st.bpage = 0; renderBody(); }, 120); });
    $$('.fn-chip[data-status]').forEach(function (b) { b.addEventListener('click', function () { st.status = b.dataset.status; st.bpage = 0; renderControls(); renderBody(); }); });
    $$('#fn-lang button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.lang); }); });
    $('#fn-sort').addEventListener('change', function (e) { st.sort = e.target.value; renderBody(); });
    $$('#fn-view button').forEach(function (b) { b.addEventListener('click', function () { st.view = b.dataset.view; LS.set('view', st.view); renderControls(); renderBody(); }); });
    $('#fn-cols-minus').addEventListener('click', function () { st.cols = Math.max(2, st.cols - 1); LS.set('cols', st.cols); renderControls(); });
    $('#fn-cols-plus').addEventListener('click', function () { st.cols = Math.min(10, st.cols + 1); LS.set('cols', st.cols); renderControls(); });
    $('#fn-setbtn').addEventListener('click', openDrawer);
    $('#fn-more').addEventListener('click', openActions);
    $('#fn-focus').addEventListener('click', function () {
      if (st.view === 'table') {
        st.tableFocus = !st.tableFocus;
        LS.set('tableFocus', st.tableFocus);
        applyFocus();
        window.scrollTo({ top: 0 });
        if (st.tableFocus) toast('Modo foco na tabela: pressione Esc para sair.');
      } else {
        st.focus = !st.focus;
        LS.set('focus', st.focus);
        applyFocus();
        window.scrollTo({ top: 0 });
        if (st.focus) toast('Modo foco: use as setas ← → para trocar de página e Esc para sair.');
      }
    });
    window.addEventListener('resize', applyFocus);
    $('#fn-artist').addEventListener('change', function (e) { st.artist = e.target.value; st.bpage = 0; renderBody(); });
    $('#fn-theme').addEventListener('click', function () {
      var n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('mydeck-theme', n); } catch (e) { }
    });

      function toggleSec(key) {
      if (!key) return;
      if (!st.collapsedSecs) st.collapsedSecs = {};
      st.collapsedSecs[key] = !st.collapsedSecs[key];
      renderBody();
    }

    document.addEventListener('click', function (e) {
      // Sai do modo foco (fichário ou tabela) ao clicar no "‹ MyDeck" do topo esquerdo
      var backBtn = e.target.closest ? e.target.closest('.fn-back') : null;
      if (backBtn && (document.body.classList.contains('fn-focus') || document.body.classList.contains('fn-table-focus'))) {
        e.preventDefault();
        exitFocus();
        return;
      }

      var secBtn = e.target.closest ? e.target.closest('[data-sec-toggle]') : null;
      if (secBtn) {
        e.preventDefault();
        toggleSec(secBtn.dataset.secToggle);
        return;
      }

      // 1. Tratamento do dropdown customizado de origem

      // 1. Tratamento do dropdown customizado de origem
      var origTrigger = e.target.closest ? e.target.closest('.origem-trigger') : null;
      var origOpcao = e.target.closest ? e.target.closest('.origem-opcao') : null;

      if (origTrigger) {
        e.preventDefault();
        e.stopPropagation();
        var box = origTrigger.closest('.origem-control');
        var menu = box ? box.querySelector('.origem-menu') : null;
        var willOpen = menu ? menu.hidden : false;

        closeAllOriginMenus();

        if (menu && willOpen) {
          menu.hidden = false;
          origTrigger.setAttribute('aria-expanded', 'true');
        }
        return;
      }

      if (origOpcao) {
        e.preventDefault();
        e.stopPropagation();
        var boxOp = origOpcao.closest('.origem-control');
        if (boxOp) {
          var valSpan = boxOp.querySelector('.origem-valor');
          if (valSpan) valSpan.textContent = origOpcao.textContent;
          $$('.origem-opcao', boxOp).forEach(function (li) {
            var sel = li === origOpcao;
            li.classList.toggle('is-selected', sel);
            li.setAttribute('aria-selected', sel ? 'true' : 'false');
          });
        }
        closeAllOriginMenus();
        applyOriginValue(origOpcao.dataset, origOpcao.dataset.value);
        return;
      }

      if (!e.target.closest || !e.target.closest('[data-origem-select]')) {
        closeAllOriginMenus();
      }

      async function removeFromCurrentBinder(n, dexNum) {
        var c = findCard(n);
        if (!c || !cur.binder || cbBusy || dexBusy) return;
        if (!DEMO && !loggedIn()) {
          toast('Entre no MyDeck para alterar seus fichários.');
          return;
        }

        var id = st.set;
        var b = cur.binder;

        if (isDex(id)) {
          var d = dexNum != null && dexNum !== '' ? Number(dexNum) : Number(c._dex);
          if (!d) return;
          dexBusy = true;
          try {
            var idsDex = (b.card_ids || []).filter(function (r) {
              return Number(r.dex) !== d;
            });
            var nb = Object.assign({}, b, { card_ids: idsDex });
            if (!DEMO) {
              var savedDex = await saveCustomBinder(nb);
              if (!savedDex) {
                toast('Não foi possível salvar. Tente de novo.');
                return;
              }
              var idxB = (customBinders || []).findIndex(function (x) { return String(x.id) === String(b.id); });
              if (idxB >= 0) customBinders[idxB] = nb;
            } else if (Array.isArray(demoBinders) && demoBinders[0]) {
              demoBinders[0] = nb;
            }
            closeSheet();
            progCache = {};
            loadCur();
            renderHero();
            renderBody();
            renderSide();
            toast('Carta removida da vaga da Pokédex.');
          } finally {
            dexBusy = false;
          }
          return;
        }

        if (isCb(id) && cbType(b) === 'manual') {
          cbBusy = true;
          try {
            var sid = sidOf(id, c);
            var targetDupIdx = c._dupIdx || 0;
            var seenCount = 0;
            var nextIds = (b.card_ids || []).filter(function (r) {
              if (r.set === sid && String(r.n) === String(c.n)) {
                var isTarget = seenCount === targetDupIdx;
                seenCount++;
                return !isTarget;
              }
              return true;
            });

            // Reindexa as chaves mcb: das cópias restantes dessa carta para manter alinhado com _dupIdx
            var nextOwned = Object.assign({}, manualMapOf(b));
            var basePrefix = 'mcb:' + String(b.id) + ':' + sid + ':' + String(c.n);
            var oldByDup = {};
            Object.keys(nextOwned).forEach(function (k) {
              if (k.indexOf(basePrefix + ':') === 0) {
                var verPart = k.slice((basePrefix + ':').length);
                (oldByDup[0] = oldByDup[0] || {})[verPart] = nextOwned[k];
                delete nextOwned[k];
              } else if (k.indexOf(basePrefix + '#d') === 0) {
                var rest = k.slice((basePrefix + '#d').length);
                var colonPos = rest.indexOf(':');
                if (colonPos > 0) {
                  var dIdx = Number(rest.slice(0, colonPos));
                  var verPart2 = rest.slice(colonPos + 1);
                  (oldByDup[dIdx] = oldByDup[dIdx] || {})[verPart2] = nextOwned[k];
                }
                delete nextOwned[k];
              }
            });

            var newIdx = 0;
            for (var oldIdx = 0; oldIdx < seenCount; oldIdx++) {
              if (oldIdx === targetDupIdx) continue;
              var entriesForCopy = oldByDup[oldIdx];
              if (entriesForCopy) {
                var dupSuffix = newIdx > 0 ? ('#d' + newIdx) : '';
                Object.keys(entriesForCopy).forEach(function (verKey) {
                  nextOwned[basePrefix + dupSuffix + ':' + verKey] = entriesForCopy[verKey];
                });
              }
              newIdx++;
            }

            var nextCfg = Object.assign({}, b.filter_config || {}, { manual_owned: nextOwned });
            var savedCb = await cbSave(Object.assign({}, b, { card_ids: nextIds, filter_config: nextCfg }));
            if (!savedCb) {
              toast('Não foi possível salvar. Tente de novo.');
              return;
            }
            manualOwnedMemory[String(b.id)] = Object.assign({}, nextOwned);
            lastManualSaveTs = Date.now();
            closeSheet();
            dropMultiProg();
            refreshAfterCb();
            toast('Carta tirada de “' + plainName(b.name) + '”.');
          } finally {
            cbBusy = false;
          }
        }
      }
      // 2. Tratamento dos demais controles da interface
      var t = e.target.closest('[data-mark],[data-open],[data-pick],[data-close],[data-bnav],[data-pocket],[data-blk],[data-qty],[data-act],[data-dexpick],[data-progmode],[data-lotqty],[data-dellot]');
      if (!t) { if (e.target.id === 'fn-overlay') closeSheet(); return; }
if (t.dataset.progmode != null) {
        e.preventDefault();
        e.stopPropagation();
        setProgMode(st.set, t.dataset.progmode);
        progCache = {};
        renderHero();
        renderSide();
        renderBody();
        return;
      } 
      if (t.dataset.mark != null) { e.preventDefault(); mark(t.dataset.mark, t.dataset.ver); }
      else if (t.dataset.open != null) openDetail(t.dataset.open);
      else if (t.dataset.dexpick != null) { if (!SHARE) openDexPicker(Number(t.dataset.dexpick)); }
      else if (t.dataset.qty != null) {
        var cc = findCard(t.dataset.n);
        if (cc) {
          var kQty = keyOf(st.set, cc, t.dataset.ver), ee = entryOf(kQty), q = Math.max(0, ee.qty + Number(t.dataset.qty));
          var metaQ = parseOriginsMeta(ee.origins);
          if (q === 0 && metaQ.lots.length > 0) {
            var promoted = metaQ.lots.shift();
            var nextOrig = buildOriginsMeta(promoted.origins, promoted.cond, metaQ.lots);
            setEntry(t.dataset.n, t.dataset.ver, promoted.qty, nextOrig);
          } else {
            var nextOrigQ = q > 0 ? buildOriginsMeta(metaQ.plain, metaQ.cond, metaQ.lots) : [];
            setEntry(t.dataset.n, t.dataset.ver, q, nextOrigQ);
          }
        }
      }
      else if (t.dataset.lotqty != null) {
        var cLot = findCard(t.dataset.n);
        if (cLot) {
          var kLot = keyOf(st.set, cLot, t.dataset.ver);
          var list = lotsOf(kLot);
          var idx = Number(t.dataset.lot);
          if (list[idx]) {
            var nq = list[idx].qty + Number(t.dataset.lotqty);
            if (nq <= 0) list.splice(idx, 1);
            else list[idx].qty = nq;
            saveLots(kLot, list);
            patchOne(ck(cLot));
          }
        }
      }
      else if (t.dataset.dellot != null) {
        var cDel = findCard(t.dataset.n);
        if (cDel) {
          var kDel = keyOf(st.set, cDel, t.dataset.ver);
          var listDel = lotsOf(kDel);
          listDel.splice(Number(t.dataset.lot), 1);
          saveLots(kDel, listDel);
          patchOne(ck(cDel));
        }
      }
      else if (t.dataset.act) {
        var a = t.dataset.act;
        if (a === 'addlot') {
          var cAdd = findCard(t.dataset.n);
          if (cAdd) {
            var kAdd = keyOf(st.set, cAdd, t.dataset.ver);
            var eAdd = entryOf(kAdd);
            var metaAdd = parseOriginsMeta(eAdd.origins);
            metaAdd.lots.push({ qty: 1, cond: '', origins: [] });
            var nextOrigAdd = buildOriginsMeta(metaAdd.plain, metaAdd.cond, metaAdd.lots);
            setEntry(t.dataset.n, t.dataset.ver, Math.max(1, eAdd.qty), nextOrigAdd);
          }
        }
        else if (a === 'setcond') {
          if (t.dataset.lot != null) {
            var cSc = findCard(t.dataset.n);
            if (cSc) {
              var kSc = keyOf(st.set, cSc, t.dataset.ver);
              var lSc = lotsOf(kSc);
              var iSc = Number(t.dataset.lot);
              if (lSc[iSc]) {
                lSc[iSc].cond = lSc[iSc].cond === t.dataset.cond ? '' : t.dataset.cond;
                saveLots(kSc, lSc);
                patchOne(ck(cSc));
              }
            }
          } else {
            setCondSync(t.dataset.n, t.dataset.ver, t.dataset.cond);
          }
        }
        else if (a === 'share') doShare();
        else if (a === 'sharerun') runShare();
        else if (a === 'sharecopy') copyShare();
        else if (a === 'sharewa') waShare();
        else if (a === 'copy') doCopy();
        else if (a === 'copyrun') runCopy();
        else if (a === 'print') doPrint();
        else if (a === 'bulk') doBulk();
        else if (a === 'bulkrun') runBulk();
        else if (a === 'bulkundo') runUndoBulk();
        else if (a === 'bulkcond') doBulkCond();
        else if (a === 'bulkcondrun') runBulkCond();
        else if (a === 'bulkcondundo') runUndoBulkCond();
        else if (a === 'progcard') progressCard();
        else if (a === 'dexmore') { dexLimit += 300; renderBody(); }
        else if (a === 'dexnew') openDexNew();
        else if (a === 'dexcreate') dexCreate(t.dataset.kind);
        else if (a === 'dexchoose') dexAssign(Number(t.dataset.dex), t.dataset.dset, t.dataset.dn);
        else if (a === 'dexclear') dexAssign(Number(t.dataset.dex), null, null);
        else if (a === 'dexfill') dexAutoFill();
        else if (a === 'dexaskdelete') askDexDelete(t.dataset.bid);
        else if (a === 'dexdelete') dexDelete(t.dataset.bid);
        else if (a === 'zoomcard') openZoom(t.querySelector('img'));
        else if (a === 'favtoggle') toggleFav(t.dataset.n);
        else if (a === 'binderremove') removeFromCurrentBinder(t.dataset.n, t.dataset.dex);
        else if (a === 'cbmember') openCbMember(t.dataset.n);
        else if (a === 'cbtoggle') cbToggleFromSheet(t.dataset.bid, t.dataset.n);
        else if (a === 'cbnew') openCbNew(t.dataset.withn);
        else if (a === 'cbcreate') cbCreate(t.dataset.withn);
        else if (a === 'cbpreset') cbPreset(t.dataset.key);
        else if (a === 'cbedit') openCbEdit();
        else if (a === 'cbdexpick') setCbIconDex(t.dataset.dex);
        else if (a === 'cbdexclear') setCbIconDex(0);
        else if (a === 'cbcolorreset') {
          var inp1 = $('#fn-cb-color'), inp2 = $('#fn-cb-color-2');
          if (inp1) inp1.value = '#a855f7';
          if (inp2) inp2.value = '#06d6a0';
          t.dataset.reset = '1';
          toast('Cores redefinidas para o padrão.');
        }
        else if (a === 'cbsave') cbSaveEdit();
        else if (a === 'cbaskdelete') askCbDelete();
        else if (a === 'cbdelete') cbDelete();
        else if (a === 'cbadd') openCbAdd();
        else if (a === 'cbaddmore') { cbAddLimit += 60; renderCbAdd((($('#fn-cp-q') || {}).value || '')); }
        else if (a === 'cbpick') cbPick(t.dataset.set, t.dataset.cn);
        else if (a === 'cbbatch') openCbBatchAdd(t.dataset.bid);
        else if (a === 'cbbatchrun') runCbBatchAdd();
        else if (a === 'cbbatchrem') openCbBatchRemove(t.dataset.bid);
        else if (a === 'cbbatchremrun') runCbBatchRemove();
        else if (a === 'artists') openArtists();
        else if (a === 'artbinder') artistBinder(t.dataset.artist);
        else if (a === 'pksize') { $$('#fn-pk-size button').forEach(function (b) { b.classList.toggle('is-on', b === t); }); }
        else if (a === 'pkcreate') pkCreate();
        else if (a === 'pkedit') { pkEdit = !pkEdit; closeSheet(); renderHero(); renderBody(); }
        else if (a === 'pkaddpage') pkAddPage();
        else if (a === 'pkslot') pkSlotTap(Number(t.dataset.pkpage), Number(t.dataset.pkslot));
        else if (a === 'pkchange') openPkPicker();
        else if (a === 'pkremove') pkRemove();
        else if (a === 'pkspecies') openPkSpecies();
        else if (a === 'pkspecpick') pkPickSpecies(Number(t.dataset.dex), t.dataset.name);
        else if (a === 'pkplace') pkPlace(t.dataset.set, t.dataset.cn, t.dataset.ver);
        else if (a === 'sidetoggle') toggleSideCollapsed();
      }
      else if (t.dataset.pick != null) pickSet(t.dataset.pick);
      else if (t.dataset.blk != null) toggleBlock(t.dataset.blk);
      else if (t.dataset.close != null) closeSheet();
      else if (t.dataset.bnav != null) { var step = innerWidth >= 700 ? 2 : 1; st.bpage = Math.max(0, st.bpage + Number(t.dataset.bnav) * step); renderBody(); }
      else if (t.dataset.pocket != null) { st.pocket = t.dataset.pocket; LS.set('pocket', st.pocket); st.bpage = 0; renderBody(); }
    });
    document.addEventListener('change', function (e) {
 if (e.target && e.target.matches && e.target.matches('.fn-qty-input[data-qty-input]')) {
 commitQtyInput(e.target);
 return;
 }
 if (e.target && e.target.id === 'fn-dp-sort' && picker) { picker.sort = e.target.value; renderDexPicker(($('#fn-dp-q') || {}).value || ''); }
 else if (e.target && e.target.id === 'fn-dp-own' && picker) { picker.own = e.target.checked; renderDexPicker(($('#fn-dp-q') || {}).value || ''); }
 });
 document.addEventListener('focusout', function (e) {
 if (e.target && e.target.matches && e.target.matches('.fn-qty-input[data-qty-input]')) {
 commitQtyInput(e.target);
 }
 });

 document.addEventListener('input', function (e) {
      if (e.target && e.target.matches && e.target.matches('.fn-qty-input[data-qty-input]')) {
        e.target.dataset.typed = '1';
        return;
      }
      if (e.target && (e.target.id === 'fn-cb-color' || e.target.id === 'fn-cb-color-2')) {
        var rst = $('#fn-overlay [data-act="cbcolorreset"]');
        if (rst) rst.dataset.reset = '0';
        return;
      }
      if (e.target && e.target.classList && e.target.classList.contains('fn-tsearch')) applyTreeFilter(e.target.closest('.fn-drawer') || $('#fn-side'));
      else if (e.target && e.target.id === 'fn-cb-dex-q') renderCbIconResults(e.target.value);
      else if (e.target && e.target.id === 'fn-dp-q') renderDexPicker(e.target.value);
      else if (e.target && e.target.id === 'fn-cp-q') { cbAddLimit = 60; renderCbAdd(e.target.value); }
      else if (e.target && e.target.id === 'fn-ar-q') renderArtists(e.target.value);
      else if (e.target && e.target.id === 'fn-pks-q') renderPkSpecies(e.target.value);
    });

    document.addEventListener('keydown', function (e) {
if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('[data-sec-toggle]')) {
        e.preventDefault();
        toggleSec(e.target.dataset.secToggle);
        return;
      }
 if (e.key === 'Escape' && $('#fn-zoom')) { e.preventDefault(); closeZoom(true); return; } // fecha só a carta ampliada
 if (e.target && e.target.matches && e.target.matches('.fn-qty-input[data-qty-input]')) {
 if (e.key === 'Enter') {
 e.preventDefault();
 commitQtyInput(e.target);
 e.target.blur();
 return;
 }
 if (e.key === 'Escape') {
 e.preventDefault();
 e.stopPropagation();
 delete e.target.dataset.typed; // cancelou: nada a gravar
 var cEsc = findCard(e.target.dataset.n);
 if (cEsc) {
 var kEsc = keyOf(st.set, cEsc, e.target.dataset.ver);
 if (e.target.dataset.qtyInput === 'lot') {
 var lotEsc = lotsOf(kEsc)[Number(e.target.dataset.lot)];
 e.target.value = lotEsc ? lotEsc.qty : 0;
 } else {
 e.target.value = entryOf(kEsc).qty || 0;
 }
 }
 e.target.blur();
 return;
 }
 }
 if (e.key === 'Escape') {
 var hasOpenOrig = $$('.origem-menu').some(function (m) { return !m.hidden; });
 if (hasOpenOrig) {
 closeAllOriginMenus();
 return;
 }
 if (!$('#fn-overlay').hidden) { closeSheet(); return; }
 if (document.body.classList.contains('fn-focus') || document.body.classList.contains('fn-table-focus')) { exitFocus(); return; }
 }
 if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && st.view === 'binder' && $('#fn-overlay').hidden && document.activeElement.tagName !== 'INPUT') {
 var step = innerWidth >= 700 ? 2 : 1; st.bpage = Math.max(0, st.bpage + (e.key === 'ArrowRight' ? step : -step)); renderBody();
 }
 });
  }

  // ── carregamento de link compartilhado (?s=token) ──────────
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
      var isDexShare = hasCards && ids.some(function (x) { return x && (x.dex != null || x.empty); });
      var metaItem = hasCards ? ids.filter(function (x) { return x && x._manual_meta; })[0] : null;
      var sharedManualOwned = {};
      if (metaItem && metaItem.owned && typeof metaItem.owned === 'object') {
        Object.keys(metaItem.owned).forEach(function (k) {
          var suffix = String(k).replace(/^mcb:[^:]+:/, '');
          sharedManualOwned['mcb:shared:' + suffix] = metaItem.owned[k];
        });
      }
      var binder = hasCards ? {
        id: 'shared',
        name: row.binder_name || (isDexShare ? 'Pokédex compartilhada' : 'Fichário compartilhado'),
        emoji: isDexShare ? '🌐' : '📚',
        filter_config: isDexShare
          ? { type: 'masterdex', dexFrom: ids[0].dex, dexTo: ids[ids.length - 1].dex }
          : { type: 'manual', manual_owned: sharedManualOwned },
        card_ids: ids.filter(function (x) { return x && !x.empty && !x._manual_meta && x.set; })
      } : null;

      SHARE = { keys: keys, entries: entries, dexAnyKeys: dexAnyKeys, dex: isDexShare, binder: binder };
      if (binder) {
        st.set = (isDexShare ? 'dex:' : 'cb:') + 'shared';
        st.view = 'grid';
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
        return b.id + ':' + (b.name || '') + ':' + len + ':' + mLen;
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

/* Fichário (beta) — MyDeck. Folha própria: não depende do style.css do site principal. */
:root{
  --bg:#f1f2f6; --surface:#fff; --surface2:#f6f7fb; --border:#dfe2ec; --border2:#c9cddd;
  --text:#1c1f2e; --text2:#454b63; --muted:#6a7088;
  --accent:#e63946; --accent-soft:rgba(230,57,70,.10); --teal:#06a37f; --teal-soft:rgba(6,163,127,.12);
  --gold:#b98508; --gold-soft:rgba(200,150,10,.14); --blue:#0e7898;
  --r-sm:8px; --r-md:12px; --r-lg:16px;
  --shadow:0 1px 2px rgba(20,24,40,.06),0 4px 14px rgba(20,24,40,.06);
  --cols:3; --top-h:52px;
  --f-body:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  --f-head:'Fraunces',Georgia,serif;
}
[data-theme="dark"]{
  --bg:#0d0f18; --surface:#161a2b; --surface2:#1c2135; --border:#262c45; --border2:#343b5c;
  --text:#eceef7; --text2:#b7bdd6; --muted:#8e96b6;
  --accent:#ff5a67; --accent-soft:rgba(255,90,103,.14); --teal:#22c9a1; --teal-soft:rgba(34,201,161,.14);
  --gold:#ffc83d; --gold-soft:rgba(255,200,61,.14); --blue:#4cc3e6;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 6px 18px rgba(0,0,0,.35);
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--f-body);font-size:15px;line-height:1.4;min-height:100vh;
  padding-bottom:env(safe-area-inset-bottom)}
button,select,input{font:inherit;color:inherit}
button{cursor:pointer}
[hidden]{display:none!important}
.fn-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}

/* ── Scrollbars personalizados (verde --teal) ───────── */
- {
  scrollbar-width: thin;
  scrollbar-color: var(--teal) transparent;
}

*::-webkit-scrollbar {
  width: 8px;
  height: 8px; /* altura para o scroll horizontal no modo tabela */
}

*::-webkit-scrollbar-track {
  background: transparent;
}

*::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, var(--teal), #4fd1b0);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
}

*::-webkit-scrollbar-thumb:horizontal {
  background: linear-gradient(90deg, var(--teal), #4fd1b0);
  border: 2px solid transparent;
  background-clip: content-box;
}

*::-webkit-scrollbar-thumb:hover {
  filter: brightness(1.1);
}

*::-webkit-scrollbar-corner {
  background: transparent;
}

/* ── topo ─────────────────────────────────────────── */
.fn-top{position:sticky;top:0;z-index:40;display:flex;align-items:center;gap:10px;height:var(--top-h);padding:0 14px;
  background:color-mix(in srgb,var(--surface) 92%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--border)}
.fn-back{color:var(--text2);text-decoration:none;font-weight:600;font-size:14px;white-space:nowrap;padding:6px 8px;margin-left:-6px;border-radius:var(--r-sm)}
.fn-back:hover{background:var(--surface2)}
.fn-setbtn{display:flex;align-items:center;gap:10px;min-width:0;flex:1;max-width:460px;margin:0 auto 0 0;padding:6px 12px;border:1px solid var(--border);
  background:var(--surface);border-radius:999px;text-align:left}
.fn-setbtn:hover{border-color:var(--border2)}
.fn-setbtn-emoji{font-size:20px;line-height:1}
.fn-setbtn-txt{display:flex;flex-direction:column;min-width:0;line-height:1.1}
.fn-setbtn-txt small{font-size:10.5px;letter-spacing:.08em;color:var(--muted);font-weight:700}
.fn-setbtn-txt b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-caret{margin-left:auto;color:var(--muted)}
.fn-top-right{display:flex;align-items:center;gap:8px}
.fn-user{font-size:13px;color:var(--text2);max-width:130px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-ico{width:36px;height:36px;border-radius:50%;border:1px solid var(--border);background:var(--surface);font-size:16px}
.fn-banner{background:var(--gold-soft);color:var(--text);border-bottom:1px solid var(--border);padding:10px 14px;font-size:14px;text-align:center}
.fn-banner a{color:var(--accent);font-weight:700}

/* ── layout ───────────────────────────────────────── */
.fn-main{max-width:1280px;margin:0 auto;padding:14px 14px 90px}

/* ── hero ─────────────────────────────────────────── */
.fn-hero{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:16px;box-shadow:var(--shadow)}
.fn-hero-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.fn-hero h1{margin:0;font-family:var(--f-head);font-size:22px;line-height:1.15;font-weight:800}
.fn-hero-sub{margin:4px 0 0;color:var(--muted);font-size:13px}
.fn-pct{font-family:var(--f-head);font-weight:800;font-size:30px;line-height:1;color:var(--teal)}
.fn-pct small{font-size:14px}
.fn-progress{height:10px;background:var(--surface2);border:1px solid var(--border);border-radius:999px;overflow:hidden;margin:14px 0 10px}
.fn-progress>i{display:block;height:100%;background:linear-gradient(90deg,var(--teal),#4fd1b0);border-radius:99px;transition:width .35s}
.fn-stats{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:13px;color:var(--text2)}
.fn-stats b{color:var(--text);font-weight:700}
.fn-stats .fn-miss{color:var(--accent)}
.fn-hero-links{margin-top:10px;display:flex;gap:14px;flex-wrap:wrap;font-size:13px}
.fn-hero-links a{color:var(--blue);font-weight:600;text-decoration:none}
.fn-hero-links a:hover{text-decoration:underline}

/* ── barra de controles (2 linhas, espaçamento e busca comprida) ───── */
.fn-bar{position:sticky;top:var(--top-h);z-index:30;margin:12px -14px 0;padding:12px 16px;display:flex;flex-direction:column;gap:12px;
  background:color-mix(in srgb,var(--bg) 94%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid transparent;transition:transform .22s ease}
.fn-bar.is-stuck{border-bottom-color:var(--border)}

.fn-bar-top,
.fn-bar-bottom{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 20px;width:100%}

/* Linha 1: Barra de busca mais comprida para a direita */
.fn-bar-top .fn-search{flex:2 1 300px;min-width:240px}
.fn-bar-top .fn-chips{flex:1 1 auto;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}
.fn-bar-top .fn-chips::-webkit-scrollbar{display:none}

.fn-search input{width:100%;height:42px;padding:0 14px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);outline:none}
.fn-search input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}

.fn-chip{flex:0 0 auto;height:34px;padding:0 14px;border:1px solid var(--border);background:var(--surface);border-radius:999px;font-weight:600;font-size:13.5px;color:var(--text2)}  
.fn-chip.is-on{background:var(--accent);border-color:var(--accent);color:#fff}

/* Linha 2: Ferramentas e visualizações à esquerda, resto empurrado para a direita com espaçamento */
.fn-bar-left-tools{display:flex;align-items:center;gap:12px 16px;flex-wrap:wrap}
.fn-bar-right{margin-left:auto;display:flex;align-items:center;gap:12px 14px;flex-wrap:wrap}

/* Grupos rotulados: itens do mesmo grupo ficam juntos (8px); entre grupos há mais espaço (20px). Rótulo = texto pequeno em caixa-alta. */
.fn-grp{display:flex;align-items:center;gap:8px;min-width:0}
.fn-lbl,.fn-sel span{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
.fn-grp[hidden]{display:none}
.fn-sel{flex:0 0 auto;display:flex;align-items:center;gap:8px}
.fn-sel select{height:36px;padding:0 8px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);color:var(--text)}

.fn-seg{display:inline-flex;border:1px solid var(--border);border-radius:var(--r-sm);overflow:hidden;background:var(--surface)}
.fn-seg button{height:36px;padding:0 10px;border:0;background:transparent;font-weight:600;font-size:13px;color:var(--text2)}
.fn-seg button.is-on{background:var(--accent);color:#fff}

.fn-step{display:inline-flex;align-items:center;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);overflow:hidden}
.fn-step button{width:34px;height:36px;border:0;background:transparent;font-size:18px;font-weight:700}
.fn-step span{min-width:26px;text-align:center;font-size:13px;font-weight:700;color:var(--text2)}

/* Botão de engrenagem */
#fn-more.fn-gear{width:36px;height:36px;padding:0;border-radius:var(--r-sm);border:1px solid var(--border);background:var(--surface);color:var(--text2);display:inline-flex;align-items:center;justify-content:center}
#fn-more.fn-gear:hover{border-color:var(--border2);color:var(--text)}

/* ── seções e grade ───────────────────────────────── */
.fn-body{margin-top:12px}
.fn-sec{display:flex;align-items:baseline;gap:10px;margin:22px 2px 10px}
.fn-sec h2{margin:0;font-family:var(--f-head);font-size:17px;font-weight:800}
.fn-sec span{font-size:12.5px;color:var(--muted)}
.fn-sec i{flex:1;height:1px;background:var(--border)}
.fn-grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:14px 10px}
.fn-card{display:flex;flex-direction:column;min-width:0}
.fn-img{position:relative;display:block;width:100%;aspect-ratio:63/88;border:0;padding:0;background:var(--surface2);border-radius:7px;overflow:hidden;box-shadow:var(--shadow)}
.fn-img img{display:block;width:100%;height:100%;object-fit:cover;transition:filter .2s,opacity .2s}
.fn-card.is-miss .fn-img img{filter:grayscale(.9) brightness(.92);opacity:.5}
.fn-card.is-part .fn-img img{filter:grayscale(.35);opacity:.85}
.fn-tick{position:absolute;top:6px;right:6px;width:22px;height:22px;border-radius:50%;background:var(--teal);color:#fff;display:grid;place-items:center;font-size:13px;font-weight:700;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.fn-card.is-part .fn-tick{background:var(--gold)}
.fn-card.is-miss .fn-tick{display:none}
.fn-meta{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-top:7px;min-width:0}
.fn-name{font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-price{font-size:12.5px;font-weight:700;color:var(--teal);white-space:nowrap}
.fn-sub{display:flex;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--muted);min-width:0}
.fn-rare{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-vers{display:flex;gap:6px;margin-top:7px;flex-wrap:wrap}
.fn-ver{flex:1 1 0;min-width:34px;height:32px;border-radius:var(--r-sm);border:1.5px solid var(--border2);background:var(--surface);font-weight:700;font-size:12px;color:var(--text2);
  display:inline-flex;align-items:center;justify-content:center;gap:4px;-webkit-tap-highlight-color:transparent}
.fn-ver.is-on{background:var(--teal);border-color:var(--teal);color:#fff}
.fn-ver:disabled{opacity:.5}
.fn-ver:not(.is-on):active{background:var(--teal-soft)}
.fn-empty{padding:40px 10px;text-align:center;color:var(--muted)}

/* raridades */
.rr-hyper{color:#b8860b}.rr-sir{color:#c026d3}.rr-ir{color:#2563eb}.rr-ur{color:#d97706}.rr-dr{color:#0d9488}
[data-theme="dark"] .rr-hyper{color:#facc15}
[data-theme="dark"] .rr-sir{color:#e879f9}
[data-theme="dark"] .rr-ir{color:#60a5fa}
[data-theme="dark"] .rr-ur{color:#fbbf24}
[data-theme="dark"] .rr-dr{color:#2dd4bf}

/* ── tabela ───────────────────────────────────────── */
.fn-tablewrap{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-md);overflow:auto;box-shadow:var(--shadow)}
.fn-table{width:100%;border-collapse:collapse;font-size:13.5px}
.fn-table th{position:sticky;top:0;background:var(--surface2);text-align:left;padding:9px 10px;font-size:12px;color:var(--muted);letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid var(--border)}
.fn-table td{padding:7px 10px;border-bottom:1px solid var(--border);white-space:nowrap}
.fn-table tr:last-child td{border-bottom:0}
.fn-table .t-thumb{width:34px}
.fn-table .t-thumb img{width:34px;border-radius:3px;display:block}
.fn-table .t-miss img{filter:grayscale(1);opacity:.45}

/* ── fichário (páginas) ───────────────────────────── */
.fn-binder-nav{display:flex;align-items:center;justify-content:center;gap:12px;margin:6px 0 12px;flex-wrap:wrap}
.fn-binder-nav button{height:38px;padding:0 16px;border:1px solid var(--border);background:var(--surface);border-radius:var(--r-sm);font-weight:700}
.fn-binder-nav button:disabled{opacity:.4}
.fn-binder-nav .fn-seg button{height:34px;padding:0 10px}
.fn-binder-pg{font-size:13px;color:var(--text2);min-width:150px;text-align:center}
.fn-spread{display:grid;grid-template-columns:1fr;gap:14px}
.fn-page{background:linear-gradient(145deg,#2a2d3d,#1c1e2b);border-radius:var(--r-md);padding:12px;box-shadow:var(--shadow)}
.fn-page-lbl{color:#9aa1bd;font-size:11px;letter-spacing:.1em;margin:0 2px 8px;text-transform:uppercase}
.fn-pocket-grid{display:grid;gap:8px;grid-template-columns:repeat(var(--pc,3),minmax(0,1fr))}
.fn-pocket{position:relative;aspect-ratio:63/88;border-radius:6px;overflow:hidden;background:rgba(255,255,255,.06);border:1px dashed rgba(255,255,255,.18);padding:0;display:block;width:100%}
.fn-pocket img{width:100%;height:100%;object-fit:cover;display:block}
.fn-pocket.is-miss img{filter:grayscale(1) brightness(.8);opacity:.38}
.fn-pocket .fn-slotn{position:absolute;left:5px;bottom:4px;font-size:10.5px;font-weight:700;color:#fff;background:rgba(0,0,0,.55);padding:1px 6px;border-radius:99px}
.fn-pocket .fn-slotv{position:absolute;left:5px;top:4px;font-size:10px;font-weight:800;letter-spacing:.3px;color:#fff;background:rgba(0,0,0,.62);padding:1px 6px;border-radius:99px;border:1px solid rgba(255,255,255,.28)}
.fn-pocket .fn-slotv.v-RH,.fn-pocket .fn-slotv.v-RH2{background:#0a8f6c;border-color:#06d6a0}
.fn-pocket .fn-slotv.v-F{background:#0e6f94;border-color:#118ab2}
.fn-pocket .fn-slotv.v-SP{background:#b3470f;border-color:#ff6b35}
.fn-pocket .fn-tick{width:18px;height:18px;font-size:11px;top:4px;right:4px}
.fn-pocket.is-miss .fn-tick{display:none}
.fn-pocket.is-part .fn-tick{background:var(--gold)}

/* ── folha (seletor de coleção / detalhe) ─────────── */
.fn-overlay{position:fixed;inset:0;z-index:100;background:rgba(10,12,20,.55);display:flex;align-items:flex-end;justify-content:center}
.fn-sheet{width:100%;max-width:640px;max-height:86vh;background:var(--surface);border-radius:20px 20px 0 0;display:flex;flex-direction:column;box-shadow:0 -10px 40px rgba(0,0,0,.35);animation:fn-up .22s ease}
@keyframes fn-up{from{transform:translateY(30px);opacity:.6}to{transform:none;opacity:1}}
.fn-sheet-h{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 10px}
.fn-sheet-h h3{margin:0;font-family:var(--f-head);font-size:18px}
.fn-x{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--surface2);font-size:18px;line-height:1}
.fn-sheet-b{overflow:auto;padding:0 12px 18px}
.fn-detail{padding:4px 16px 20px;display:grid;gap:14px}
.fn-detail-img{width:min(60%,260px);margin:0 auto;aspect-ratio:63/88;border-radius:10px;overflow:hidden;box-shadow:var(--shadow);background:var(--surface2)}
.fn-detail-img img{width:100%;height:100%;object-fit:cover;display:block}
.fn-detail h4{margin:0;font-family:var(--f-head);font-size:20px;text-align:center}
.fn-detail p{margin:2px 0 0;text-align:center;color:var(--muted);font-size:13px}
.fn-toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:200;background:var(--text);color:var(--bg);padding:10px 16px;border-radius:99px;font-size:13.5px;font-weight:600;box-shadow:var(--shadow);max-width:92vw}

/* ── telas maiores ────────────────────────────────── */
@media (min-width:700px){
  :root{--top-h:58px}
  .fn-main{padding:20px 22px 80px}
  .fn-bar{margin:14px -22px 0;padding:14px 22px}
  .fn-hero{padding:20px 22px}
  .fn-hero h1{font-size:28px}
  .fn-pct{font-size:40px}
  .fn-overlay{align-items:center}
  .fn-sheet{border-radius:20px}
  .fn-spread{grid-template-columns:1fr 1fr}
  .fn-grid{gap:18px 14px}
}
@media (max-width:420px){
  .fn-back span{display:none}
  .fn-user{display:none}
  .fn-hero h1{font-size:20px}
  .fn-ver{height:34px}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}

/* ── celular: cartas logo na primeira tela ───────── */
@media (max-width:699px){
  .fn-main{padding:10px 10px 90px}
  .fn-banner{padding:6px 10px;font-size:12.5px}
  .fn-hero{padding:12px 14px;border-radius:14px}
  .fn-hero h1{font-size:19px}
  .fn-hero-sub{font-size:12px;margin-top:2px}
  .fn-pct{font-size:26px}
  .fn-progress{margin:10px 0 8px;height:8px}
  .fn-stats{gap:4px 14px;font-size:12.5px}
  .fn-hero-links{margin-top:6px;font-size:12.5px}
  .fn-bar{
    position: static;
    top: auto;
    transform: none !important;
    margin: 8px 0 0;
    padding: 10px 0;
    gap: 8px;
    background: transparent;
    backdrop-filter: none;
    border-bottom: 0;
  }
  .fn-bar-top .fn-search{flex:1 1 100%}
  .fn-bar-right{margin-left:0}
  .fn-search input{height:38px}
  .fn-chip{height:32px;padding:0 12px;font-size:13px}
  .fn-sel span,.fn-lbl{display:none}
  .fn-bar-top,.fn-bar-bottom{gap:8px 14px}
  .fn-bar-left-tools{gap:8px 14px}
  .fn-bar-right{gap:8px 14px}
  .fn-sel select{height:32px;font-size:13px}
  .fn-seg button{height:34px;padding:0 10px;font-size:12.5px}
  .fn-step button{height:34px;width:32px}
  .fn-sec{margin:16px 2px 8px}
  .fn-grid{gap:12px 8px}
  .fn-name{font-size:12.5px}
  .fn-price{font-size:12px}
  .fn-ver{height:34px;font-size:12px}
}
@media (max-width:699px){
  .fn-binder-nav{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center}
  .fn-binder-nav>button{height:36px;padding:0 12px}
  .fn-binder-pg{min-width:0}
  .fn-binder-nav .fn-seg{grid-column:1 / -1;justify-self:center}
}

/* ── navegação por blocos (barra lateral / gaveta) ── */
.fn-layout{max-width:1640px;margin:0 auto}
.fn-side{display:none}
.fn-tsearch{width:100%;height:38px;padding:0 12px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);outline:none;font-size:14px}
.fn-tsearch:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.fn-tree{margin-top:10px;display:grid;gap:6px}
.fn-blk{border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);overflow:hidden}
.fn-blk-h{display:flex;align-items:center;gap:8px;width:100%;padding:10px 12px;border:0;background:transparent;text-align:left;font-weight:700;font-size:14px}
.fn-blk-h:hover{background:var(--surface2)}
.fn-blk-h .ch{display:inline-block;width:14px;color:var(--muted);transition:transform .18s;font-size:12px}
.fn-blk.is-open>.fn-blk-h .ch{transform:rotate(90deg)}
.fn-blk-h .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-blk-h .n{font-size:12px;font-weight:700;color:var(--muted)}
.fn-blk-h .n b{color:var(--teal)}
.fn-blk-b{display:none;padding:2px 6px 8px}
.fn-blk.is-open>.fn-blk-b{display:block}
.fn-set{display:flex;align-items:center;gap:10px;width:100%;padding:8px 8px;border:0;background:transparent;border-radius:var(--r-sm);text-align:left}
.fn-set:hover{background:var(--surface2)}
.fn-set.is-cur{background:var(--accent-soft);box-shadow:inset 3px 0 0 var(--accent)}
.fn-set .em{width:22px;text-align:center;font-size:17px}
.fn-set .tx{flex:1;min-width:0;line-height:1.2}
.fn-set .tx b{display:block;font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-set .tx small{color:var(--muted);font-size:11.5px}
.fn-set .pc{font-size:12.5px;font-weight:800;color:var(--teal);min-width:36px;text-align:right}
.fn-set .pc.z{color:var(--muted);font-weight:600}
.fn-set .mini{height:4px;border-radius:99px;background:var(--surface2);border:1px solid var(--border);overflow:hidden;margin-top:4px}
.fn-set .mini i{display:block;height:100%;background:var(--teal)}
.fn-tree-empty{padding:14px;color:var(--muted);font-size:13px;text-align:center}
/* gaveta (celular/tablet) */
.fn-overlay.is-drawer{align-items:stretch;justify-content:flex-start}
.fn-drawer{width:min(88vw,380px);height:100%;background:var(--bg);display:flex;flex-direction:column;box-shadow:10px 0 40px rgba(0,0,0,.35);animation:fn-in .22s ease}
@keyframes fn-in{from{transform:translateX(-30px);opacity:.6}to{transform:none;opacity:1}}
.fn-drawer .fn-sheet-h{background:var(--surface);border-bottom:1px solid var(--border)}
.fn-drawer .fn-sheet-b{padding:12px}
.fn-side-toggle{display:none}

@media (min-width:1000px){
  .fn-layout{display:grid;grid-template-columns:310px minmax(0,1fr);align-items:start}
  .fn-side{display:block;position:sticky;top:calc(var(--top-h) + 14px);max-height:calc(100vh - var(--top-h) - 28px);overflow:auto;margin:20px 0 0 22px;padding-right:4px;scrollbar-width:thin}
  .fn-layout .fn-main{max-width:none;margin:0}
  .fn-setbtn{display:none}
  .fn-top{justify-content:flex-start}
  .fn-top-right{margin-left:auto}

  /* Botão recolher/expandir na barra superior */
  .fn-side-toggle{
    display:inline-flex;align-items:center;gap:6px;
    height:34px;padding:0 12px;
    border:1px solid var(--border);border-radius:var(--r-sm);
    background:var(--surface);color:var(--text2);
    font-size:13px;font-weight:700;white-space:nowrap;
  }
  .fn-side-toggle:hover{border-color:var(--border2);background:var(--surface2);color:var(--text)}

  /* Estado recolhido */
  body.fn-side-collapsed .fn-layout{grid-template-columns:minmax(0,1fr)}
  body.fn-side-collapsed .fn-side{display:none}
  body.fn-side-collapsed .fn-side-toggle{border-color:var(--accent);color:var(--accent)}
}

/* Esconde o botão no link compartilhado e nos modos foco */
body.fn-share .fn-side-toggle,
body.fn-focus .fn-side-toggle,
body.fn-table-focus .fn-side-toggle{display:none!important}
.fn-drawer .fn-sheet-b{flex:1;min-height:0;position:relative}

/* ── Fase A: importante, idioma, quantidade e origem ── */
.fn-ver .fn-x2{font-size:10.5px;opacity:.9}
.fn-vblocks{display:grid;gap:10px}
.fn-vb{border:1.5px solid var(--border);border-radius:var(--r-md);padding:10px 12px;background:var(--surface2)}
.fn-vb.is-on{border-color:var(--teal);background:var(--teal-soft)}
.fn-vb-h{display:flex;align-items:center;justify-content:space-between;gap:10px}
.fn-vb-n{font-size:14px;color:var(--text2)}
.fn-vb-n b{display:inline-block;min-width:30px;padding:2px 7px;margin-right:6px;border-radius:6px;background:var(--text);color:var(--bg);font-size:12px;text-align:center}
.fn-q{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--border2);border-radius:99px;background:var(--surface);overflow:hidden}
.fn-q button{width:40px;height:38px;border:0;background:transparent;font-size:20px;font-weight:700;line-height:1}
.fn-q button:active{background:var(--teal-soft)}
.fn-q output{min-width:28px;text-align:center;font-weight:800;font-size:16px}
.fn-q .fn-qty-input{width:46px;height:36px;padding:0 2px;border:0;border-radius:6px;background:transparent;color:var(--text);text-align:center;font-weight:800;font-size:15px;line-height:1;-moz-appearance:textfield;appearance:textfield}
.fn-q .fn-qty-input::-webkit-outer-spin-button,
.fn-q .fn-qty-input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.fn-q .fn-qty-input:focus{outline:none;background:var(--accent-soft)}
.fn-vb-sub .fn-q .fn-qty-input{width:40px;height:32px;font-size:14px}
.fn-orig{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}

.fn-detail-top{display:flex;gap:14px;align-items:flex-start}
.fn-detail-top .fn-detail-img{margin:0;width:min(40%,190px);flex:0 0 auto}
.fn-detail-top .fn-detail-info{flex:1;min-width:0}
.fn-detail-top h4,.fn-detail-top p{text-align:left}
.fn-detail-top h4{font-size:19px;line-height:1.2}
.fn-detail-top p{font-size:13.5px;line-height:1.6}

/* ── Fase B: dashboard, mais ações, artista ── */
.fn-more{height:36px;padding:0 12px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);font-weight:700;font-size:13px;color:var(--text2)}
.fn-more:hover{border-color:var(--border2)}
.fn-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.fn-kpi{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-md);padding:12px 14px;box-shadow:var(--shadow);min-width:0}
.fn-kpi small{display:block;color:var(--muted);font-size:12px;font-weight:600}
.fn-kpi b{display:block;font-family:var(--f-head);font-size:22px;line-height:1.2;margin:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-kpi span{display:block;color:var(--text2);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fn-kpi.k-teal b{color:var(--teal)}.fn-kpi.k-red b{color:var(--accent)}.fn-kpi.k-gold b{color:var(--gold)}.fn-kpi.k-blue b{color:var(--blue)}
.fn-dash h3{margin:22px 2px 10px;font-family:var(--f-head);font-size:17px}
.fn-rrow{display:grid;grid-template-columns:minmax(110px,1.2fr) 3fr auto;gap:10px;align-items:center;padding:8px 2px;border-bottom:1px solid var(--border);font-size:13px}
.fn-rrow .bar{height:8px;border-radius:99px;background:var(--surface2);border:1px solid var(--border);overflow:hidden}
.fn-rrow .bar i{display:block;height:100%;background:var(--teal)}
.fn-rrow .num{color:var(--text2);white-space:nowrap;font-size:12.5px;text-align:right}
.fn-toplist{display:grid;gap:6px}
.fn-topitem{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);text-align:left}
.fn-topitem img{width:36px;border-radius:3px}
.fn-topitem .tx{flex:1;min-width:0;line-height:1.25}
.fn-topitem .tx b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-topitem .tx small{color:var(--muted);font-size:12px}
.fn-topitem .pr{font-weight:800;color:var(--accent);font-size:13.5px}
.fn-acts{display:grid;gap:8px}
.fn-act{display:flex;align-items:center;gap:12px;width:100%;padding:12px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);text-align:left;font-size:14px}
.fn-act:hover{border-color:var(--border2)}
.fn-act .em{font-size:20px}.fn-act b{display:block;font-size:14px}.fn-act small{color:var(--muted);font-size:12px}
.fn-form{display:grid;gap:12px;padding:2px 4px 10px}
.fn-form label{font-size:13px;color:var(--text2);display:grid;gap:6px}
.fn-form select,.fn-form textarea{width:100%;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);color:var(--text);padding:10px;font-size:14px}
.fn-form textarea{min-height:240px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.5}
.fn-btn{height:44px;border:0;border-radius:var(--r-md);background:var(--accent);color:#fff;font-weight:800;font-size:15px}
.fn-btn.is-alt{background:var(--surface2);color:var(--text);border:1px solid var(--border2)}
.fn-btn:disabled{opacity:.55}
.fn-warn{background:var(--gold-soft);border:1px solid var(--gold);border-radius:var(--r-sm);padding:10px;font-size:13px}
@media (min-width:700px){.fn-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:699px){.fn-more span{display:none}.fn-rrow{grid-template-columns:1fr 1fr auto}}

/* Compartilhar (modal das Ferramentas) */
.fn-note{margin:0;font-size:13px;line-height:1.5;color:var(--text2)}
#fn-share-out{display:grid;gap:10px;justify-items:center}
#fn-share-out input{width:100%;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);color:var(--text);padding:10px;font-size:13px}
#fn-share-out .fn-btn{width:100%}
#fn-share-qr{border-radius:8px;background:#fff}

/* ── Modo foco: fichário inteiro na tela ── */
@media (min-width:700px){
  body.fn-focus{--top-h:46px}
  .fn-focus .fn-banner,.fn-focus .fn-hero,.fn-focus .fn-side,.fn-focus .fn-bar-top,.fn-focus .fn-page-lbl,.fn-focus .fn-user,.fn-focus #fn-cols-grp{display:none}
  .fn-focus .fn-layout{display:block;max-width:none}
  .fn-focus .fn-main{padding:6px 14px 10px;max-width:none}
  .fn-focus .fn-bar{position:static;margin:0 -14px;padding:8px 16px;transform:none}
  .fn-focus .fn-bar-bottom{justify-content:center}
  .fn-focus .fn-bar-right{margin-left:0}
  .fn-focus .fn-binder-nav{margin:2px 0 8px;gap:10px}
  .fn-focus .fn-binder-nav button{height:32px}
  .fn-focus .fn-spread{grid-template-columns:repeat(2,max-content);justify-content:center;gap:12px}
  .fn-focus .fn-page{padding:9px}
  .fn-focus .fn-pocket-grid{--g:6px;--avh:calc(100vh - 186px);
    --cw-h:calc((var(--avh) - (var(--pr) - 1) * var(--g)) / var(--pr) * .716);
    --cw-w:calc(((100vw - 28px - 12px - 36px) / 2 - (var(--pc) - 1) * var(--g)) / var(--pc));
    --cw:min(var(--cw-h),var(--cw-w));grid-template-columns:repeat(var(--pc),var(--cw));gap:var(--g);justify-content:center}
  .fn-focus .fn-pocket{width:var(--cw)}
}

.fn-op{display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 12px;border:1px solid var(--border);border-radius:999px;background:var(--surface);color:var(--text);text-decoration:none;font-weight:700;font-size:13px;white-space:nowrap}
.fn-op:hover{border-color:var(--border2)}
@media (max-width:520px){.fn-op span{display:none}.fn-op{padding:0 10px}}
.fn-focus .fn-op{display:none}

/* ── Pokédex (vagas por espécie) ─────────────────────────── */
.fn-dexn{position:absolute;left:6px;top:6px;z-index:2;font-size:10.5px;font-weight:800;color:#fff;background:rgba(0,0,0,.62);padding:1px 6px;border-radius:99px;border:1px solid rgba(255,255,255,.25)}
.fn-ph .fn-img{border:1px dashed var(--border2);background:var(--surface2);box-shadow:none}
.fn-ph .fn-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:14% 8% 22%;opacity:.62;filter:grayscale(.45)}
.fn-pocket.fn-ph img{object-fit:contain;padding:14% 8% 22%;opacity:.62;filter:grayscale(.45)}
.fn-pocket.fn-ph{cursor:pointer}
.fn-more{display:flex;justify-content:center;margin:18px 0 8px}
.fn-more .fn-btn{padding:0 22px}
.fn-dexact{margin-top:14px;display:grid;gap:8px}
.fn-dp{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:10px}
.fn-dp-item{display:flex;flex-direction:column;gap:6px;width:100%;padding:8px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);text-align:left;cursor:pointer;min-width:0}
.fn-dp-item:hover{border-color:var(--border2);transform:translateY(-2px);transition:transform .12s}
.fn-dp-item .im{position:relative;display:block;aspect-ratio:5/7;background:var(--surface2);border-radius:6px;overflow:hidden}
.fn-dp-item img{display:block;width:100%;height:100%;object-fit:contain;flex:none}
.fn-dp-item .bdg{position:absolute;left:5px;top:5px;display:flex;flex-wrap:wrap;gap:4px}
.fn-dp-item .bdg em{font-style:normal;font-weight:800;font-size:11.5px;line-height:1;padding:4px 7px;border-radius:999px;color:#fff;box-shadow:0 1px 5px rgba(0,0,0,.45)}
.fn-dp-item .bdg .cur{background:#ef476f}
.fn-dp-item .bdg .own{background:var(--teal)}
.fn-dp-item .tx{display:block;min-width:0;line-height:1.25}
.fn-dp-item .tx b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-dp-item .tx small{display:block;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-dp-item .pr{font-weight:800;color:var(--accent);font-size:14px}
.fn-dp-item.is-on{border-color:var(--teal);box-shadow:0 0 0 2px var(--teal) inset}
.fn-dp-sub{margin:4px 2px 8px;color:var(--muted);font-size:13.5px;line-height:1.35}
.fn-dp-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.fn-dp-bar input[type=search]{flex:1 1 220px;min-width:0;padding:10px 12px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface2);color:var(--text);font:inherit}
.fn-dp-bar select{padding:10px 12px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface2);color:var(--text);font:inherit}
.fn-dp-own{display:flex;align-items:center;gap:6px;font-size:13.5px;white-space:nowrap}
.fn-dp-foot:not(:empty){position:sticky;bottom:-18px;margin:10px -12px -18px;padding:10px 12px 14px;background:var(--surface);border-top:1px solid var(--border)}
.fn-dp-clear{width:100%;padding:11px;border:1px dashed var(--border2);border-radius:var(--r-md);background:var(--surface);color:#ef476f;font-weight:700;cursor:pointer}
.fn-dp .fn-empty{grid-column:1/-1}
@media (max-width:520px){.fn-dp{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.fn-dp-item{padding:5px;gap:4px}.fn-dp-item .tx b{font-size:12.5px}.fn-dp-item .tx small{font-size:11px}.fn-dp-item .pr{font-size:12.5px}.fn-dp-item .bdg em{font-size:10px;padding:3px 5px}.fn-dp-bar select{flex:1}}
.fn-act:disabled{opacity:.5;cursor:default}

/* ── Meus fichários e Favoritos ── */
.fn-fav{position:absolute;right:6px;bottom:6px;z-index:2;font-size:14px;line-height:1;padding:3px;border-radius:99px;background:rgba(0,0,0,.55);pointer-events:none}
.fn-form input[type="text"],.fn-form input[type="search"]{width:100%;height:42px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);color:var(--text);padding:0 12px;font-size:14px;outline:none}
.fn-form input[type="text"]:focus,.fn-form input[type="search"]:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.fn-form input[type="color"]{width:100%;height:42px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface);padding:3px}
.fn-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fn-sub-h{margin:16px 2px 8px;font-size:13px;color:var(--text2);font-weight:700}

/* ── Link compartilhado (somente leitura) ── */
body.fn-share .fn-side,body.fn-share #fn-more,body.fn-share #fn-user,body.fn-share .fn-ph .fn-vers{display:none!important}
body.fn-share .fn-layout{display:block;max-width:none}
body.fn-share #fn-setbtn{pointer-events:none}
body.fn-share #fn-setbtn .fn-caret{display:none}
body.fn-share .fn-ph .fn-img,body.fn-share .fn-pocket.fn-ph{pointer-events:none}

/* ── Fichário de Pokémon (posições fixas) ── */
/* no fichário de Pokémon só o botão Ferramentas (compartilhar/PDF) fica na barra; busca, filtros, modos e ordem não se aplicam */
body.fn-pk .fn-bar-top,body.fn-pk .fn-bar-left-tools,body.fn-pk .fn-bar-right>:not(#fn-more){display:none}
body.fn-pk .fn-bar{padding-top:0;padding-bottom:0;border:0;background:none}
.fn-pocket.is-empty{background:rgba(255,255,255,.06);border:1px dashed rgba(255,255,255,.18);color:var(--muted);display:grid;place-items:center;aspect-ratio:63/88;cursor:default}.fn-pocket.is-empty.is-edit{cursor:pointer;border-color:var(--accent)}
.fn-pocket.is-empty .fn-plus{font-size:26px;color:var(--accent);font-weight:800;line-height:1}
.fn-pocket.is-empty .fn-slotn{position:absolute;left:5px;top:4px}


/* ── Meus fichários (tela inicial) ── */
body.fn-home .fn-bar{display:none}
.fn-home-h{font-size:16px;font-weight:800;margin:24px 0 6px;color:var(--text);letter-spacing:.02em}
.fn-home-h:first-child{margin-top:4px}
.fn-home-subsec{margin:14px 2px 10px}
.fn-home-subsec h3{margin:0;font-family:var(--f-head);font-size:14.5px;font-weight:700;color:var(--text2)}
.fn-home-subsec:hover h3{color:var(--accent)}
.fn-home-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.fn-hcard{position:relative;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:10px;text-align:left;width:100%;padding:12px 12px 14px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface);color:var(--text);cursor:pointer;font:inherit}
.fn-hcard:hover{border-color:var(--accent)}
.fn-hcard .em{font-size:24px;line-height:1}
/* selo da coleção (substitui o emoji): altura fixa, largura natural, centralizado numa caixa que alinha com os outros ícones */
/* ícones SVG (icones.js): herdam a cor do texto */
.fn-btn:has(>.ico),.fn-ver:has(>.ico),.fn-hero-links a:has(>.ico),.fn-binder-nav button:has(>.ico),.fn-chip:has(>.ico),.fn-dp-clear:has(>.ico){display:inline-flex;align-items:center;justify-content:center;gap:6px}.fn-hero-links a:has(>.ico){gap:5px}
.fn-act .em .ico{color:var(--text2)}
.fn-fav .ico{color:#f5b301}
.fn-top .fn-feedback .ico,a:has(>.ico){vertical-align:middle}
.ico{display:block;flex:0 0 auto}
.fn-set .em .ico,.fn-hcard .em .ico,.fn-dp-item .em .ico{margin:0 auto;color:var(--text2)}
.fn-hcard .em:has(.ico){width:44px;height:44px;flex:0 0 44px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:var(--surface2)}
.fn-setbtn-emoji .ico{color:var(--text2)}
/* miniatura do Pokémon escolhido (colorida de propósito): cabe na mesma caixa dos outros ícones */
img.pk-ico{object-fit:contain;color:transparent}
.fn-hero h1 .h-ico img.pk-ico{margin-top:-6px}
.fn-hero h1 .h-ico{display:inline-flex;vertical-align:-4px;margin-right:10px;color:var(--text2)}
.fn-hero h1 .h-ico .ico{display:block}
.set-ico{display:block;height:24px;width:auto;max-width:44px;object-fit:contain}
.em.has-ico{display:flex;align-items:center;justify-content:center;width:46px;flex:0 0 46px}
.fn-set .em.has-ico{width:42px;flex-basis:42px}
.fn-setbtn-emoji .set-ico{height:20px}
.fn-setbtn-emoji:has(.set-ico){display:flex;align-items:center}
.fn-hcard .tx{min-width:0;display:flex;flex-direction:column}
.fn-hcard .tx b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn-hcard .tx small{font-size:11.5px;color:var(--muted);line-height:1.3;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.fn-hcard .pc{font-weight:800;font-size:13px;color:var(--teal)}
.fn-hcard .pc.z{color:var(--muted)}
.fn-hcard .mini{grid-column:1/-1;height:5px;border-radius:99px;background:var(--surface2);border:1px solid var(--border);overflow:hidden}
.fn-hcard .mini i{display:block;height:100%;background:var(--teal)}
.fn-hcard.is-hint{cursor:default;border-style:dashed;grid-template-columns:auto 1fr;opacity:.85}
.fn-hcard.is-hint:hover{border-color:var(--border)}
.fn-home-row{margin-bottom:6px}

/* Janela maior para adicionar cartas */
.fn-sheet.fn-sheet-wide {
  width: min(1040px, 94vw);
  max-width: 1040px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
}

.fn-sheet.fn-sheet-wide .fn-sheet-b {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

/* Grade proporcional ao espaço disponível */
#fn-cp.fn-dp {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 12px;
  align-content: start;
}

@media (min-width: 700px) {
  #fn-cp.fn-dp {
    grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
    gap: 14px;
  }
}

/* Cada item em formato de carta proporcional */
#fn-cp .fn-dp-item {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: left;
  padding: 8px;
  gap: 6px;
  height: 100%;
}

#fn-cp .fn-dp-item img {
  width: 100%;
  aspect-ratio: 5 / 7;
  height: auto;
  object-fit: cover;
  border-radius: 8px;
}

#fn-cp .fn-dp-item .tx {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

#fn-cp .fn-dp-item .tx b {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

#fn-cp .fn-dp-item .pr {
  margin-top: auto;
  font-size: 12px;
  opacity: 0.9;
}

/* Mensagens de aviso/vazio e botão "Mostrar mais" ocupando todas as colunas */
#fn-cp .fn-empty,
#fn-cp .fn-more {
  grid-column: 1 / -1;
}

/* ── Tags de qualidade da carta (canto superior direito) ── */
.fn-conds {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  pointer-events: none;
}

.fn-card.is-have .fn-img .fn-conds,
.fn-card.is-part .fn-img .fn-conds {
  top: 32px;
}

.fn-pocket .fn-conds {
  top: 4px;
  right: 4px;
  gap: 2px;
}

.fn-pocket.is-have .fn-conds,
.fn-pocket.is-part .fn-conds {
  top: 25px;
}

.fn-cond {
  display: block;
  width: max-content;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 6px;
  color: #fff;
  background: rgba(28, 31, 46, .82);
  border: 1px solid rgba(255, 255, 255, .25);
  box-shadow: 0 1px 4px rgba(0, 0, 0, .35);
  letter-spacing: .03em;
}

.fn-pocket .fn-cond {
  font-size: 9.5px;
  padding: 2px 5px;
}

.fn-cond.c-M{background:#059669;border-color:#34d399}
.fn-cond.c-NM{background:#15803d;border-color:#4ade80}
.fn-cond.c-SP{background:#a16207;border-color:#facc15}
.fn-cond.c-MP{background:#c2410c;border-color:#fb923c}
.fn-cond.c-HP{background:#b91c1c;border-color:#f87171}
.fn-cond.c-D{background:#450a0a;border-color:#ef4444}

.fn-cond-box {
  width: 100%;
  margin-top: 10px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface2);
  display: flex;
  justify-content: center;
  align-items: center;
}

.fn-cond-list {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
}

.fn-cond-btn {
  width: 100%;
  height: 36px;
  padding: 0;
  border-radius: var(--r-sm);
  border: 1px solid var(--border2);
  background: var(--surface);
  color: var(--text2);
  font-size: 12.5px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
}

.fn-binder-nav button:not(:disabled):hover,
#fn-focus:not(.is-on):hover {
  border-color: var(--border2);
  background: var(--surface2);
}

.fn-cond-btn.is-on {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

/* Janela de detalhe / configuração no mesmo tamanho da seleção de cartas */
.fn-sheet.fn-sheet-detail {
  width: min(1140px, 95vw);
  max-width: 1140px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
}

.fn-sheet.fn-sheet-detail .fn-sheet-b {
  overflow: auto;
}

.fn-detail {
  padding: 6px 16px 20px;
  display: grid;
  gap: 16px;
}

.fn-detail-img {
  width: min(72%, 300px);
  margin: 0 auto;
  aspect-ratio: 63 / 88;
  border-radius: 10px;
  overflow: hidden;
  box-shadow: var(--shadow);
  background: var(--surface2);
}

.fn-detail-img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* Carta em foco: a imagem do detalhe é um botão que a amplia sobre a tela */
button.fn-detail-img {
  display: block;
  border: 0;
  padding: 0;
  cursor: zoom-in;
}

#fn-zoom {
  position: fixed;
  inset: 0;
  z-index: 150;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px 16px 68px;
  overflow: hidden;
  overscroll-behavior: contain;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  background: rgba(5, 7, 14, .93);
}

#fn-zoom:focus { outline: none; }

#fn-zoom img {
  display: block;
  flex: none;
  height: min(calc(100vh - 96px), 880px, calc((100vw - 32px) * 88 / 63));
  height: min(calc(100dvh - 96px), 880px, calc((100vw - 32px) * 88 / 63));
  aspect-ratio: 63 / 88;
  object-fit: contain;
  border-radius: 4.5% / 3.3%;
  cursor: zoom-in;
  -webkit-user-drag: none;
}

#fn-zoom.is-in img { cursor: grab; }
#fn-zoom.is-drag, #fn-zoom.is-drag img { cursor: grabbing; }
#fn-zoom.is-smooth img { transition: transform .18s ease; }

.fn-zoom-x, .fn-zoom-bar {
  position: absolute;
  z-index: 1;
  border: 1px solid rgba(255, 255, 255, .2);
  border-radius: 99px;
  background: rgba(20, 24, 38, .85);
  color: #fff;
}

.fn-zoom-x { top: 12px; right: 12px; width: 44px; height: 44px; font-size: 24px; line-height: 1; }

.fn-zoom-bar {
  left: 50%;
  bottom: calc(12px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  display: flex;
  align-items: center;
}

.fn-zoom-bar button { width: 48px; height: 42px; border: 0; background: transparent; color: #fff; font-size: 22px; font-weight: 700; }
.fn-zoom-bar output { min-width: 58px; text-align: center; font-size: 13.5px; font-weight: 700; }

.fn-detail-top {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.fn-detail-top .fn-detail-img {
  width: min(68%, 280px);
  max-width: none;
  margin: 0 auto;
  flex: 0 0 auto;
}

.fn-detail-top .fn-detail-info {
  min-width: 0;
  width: 100%;
}

.fn-detail h4,
.fn-detail-top h4 {
  margin: 0;
  font-family: var(--f-head);
  font-size: 20px;
  line-height: 1.2;
  text-align: center;
}

.fn-detail p,
.fn-detail-top p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.55;
  text-align: center;
}

.fn-dexact {
  margin-top: 12px;
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}

@media (min-width: 820px) {
  .fn-sheet.fn-sheet-detail .fn-sheet-b {
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .fn-sheet.fn-sheet-detail .fn-detail {
    flex: 1;
    min-height: 0;
    grid-template-columns: minmax(320px, 390px) minmax(0, 1fr);
    align-items: start;
    gap: 22px;
    padding: 8px 20px 22px;
  }

  /* Coluna esquerda: imagem maior + descrição/informações da carta */
  .fn-sheet.fn-sheet-detail .fn-detail-top {
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 12px;
    position: sticky;
    top: 0;
  }

  .fn-sheet.fn-sheet-detail .fn-detail-top .fn-detail-img {
    width: 100%;
    max-width: 340px;
  }

  .fn-sheet.fn-sheet-detail .fn-detail-top .fn-detail-info {
    width: 100%;
  }

  .fn-sheet.fn-sheet-detail .fn-detail-top h4,
  .fn-sheet.fn-sheet-detail .fn-detail-top p {
    text-align: center;
  }

  /* Coluna direita: versões, condições, quantidades e botões */
  .fn-sheet.fn-sheet-detail > .fn-sheet-b .fn-detail > :not(.fn-detail-top) {
    min-width: 0;
    max-height: calc(88vh - 88px);
    overflow-y: auto;
    padding-right: 4px;
  }

  .fn-sheet.fn-sheet-detail .fn-vblocks {
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    align-items: start;
    gap: 12px;
  }

  .fn-dexact:has(> :nth-child(2)) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.origem-control {
  position: relative;
  width: 100%;
  margin-top: 6px;
}

.origem-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 11px;
  border-radius: 7px;
  border: 1px solid var(--border2);
  background: var(--surface);
  color: var(--text);
  font-size: 12.5px;
  cursor: pointer;
}

.origem-trigger:hover {
  border-color: var(--accent);
}

.origem-menu {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 4px);
  z-index: 40;
  margin: 0;
  padding: 4px 0;
  list-style: none;
  border-radius: 6px;
  border: 1px solid var(--border2);
  background: var(--surface);
  box-shadow: var(--shadow);
  max-height: 220px;
  overflow-y: auto;
}

.origem-opcao {
  padding: 7px 11px;
  font-size: 12.5px;
  color: var(--text);
  cursor: pointer;
}

.origem-opcao:hover {
  background: var(--accent-soft);
}

.origem-opcao.is-selected {
  background: var(--accent);
  color: #ffffff;
  font-weight: 500;
}

.fn-table-lg tbody tr {
  height: auto;
}

.fn-table-lg tbody td {
  vertical-align: middle;
  padding-top: 12px;
  padding-bottom: 12px;
}

.fn-table-lg .t-thumb img {
  width: 72px;
  height: 100px;
  max-width: none;
  max-height: none;
  object-fit: cover;
  border-radius: 6px;
}

@media (min-width: 900px) {
  .fn-table-lg .t-thumb img {
    width: 88px;
    height: 122px;
  }
}

/* Tabela mais compacta para puxar versões para a esquerda e caber mais colunas */
.fn-table-matrix {
  width: auto;
  min-width: 100%;
  font-size: 13.5px; /* levemente maior que o padrão */
  border-collapse: collapse;
}

.fn-table-matrix th,
.fn-table-matrix td {
  padding: 6px 7px; /* reduzido para ganhar largura horizontal */
  white-space: nowrap;
  vertical-align: middle;
}

/* Diminui bem a distância entre Nome e Raridade */
.fn-table-matrix .t-col-name {
  min-width: 120px;
  max-width: 175px;
  padding-right: 10px;
}

.fn-table-matrix .t-name-btn {
  all: unset;
  cursor: pointer;
  font-weight: 700;
  font-size: 14px;
}

.fn-table-matrix .t-col-rare {
  padding-left: 6px;
  padding-right: 10px;
  font-size: 13px;
}

.fn-table-matrix .t-col-img {
  width: 48px;
  padding-left: 8px;
  padding-right: 6px;
}

.fn-table-matrix .t-col-num {
  width: 62px;
  padding-left: 6px;
  padding-right: 8px;
  font-size: 13px;
}

/* Larguras enxutas por versão (Qualidade | Quantidade | Preço) */
.fn-table-matrix .t-col-cond {
  min-width: 66px;
  text-align: center;
  padding-left: 6px;
  padding-right: 6px;
}

.fn-table-matrix .t-col-qty {
  min-width: 78px;
  text-align: center;
  padding-left: 5px;
  padding-right: 5px;
}

.fn-table-matrix .t-col-price {
  min-width: 66px;
  text-align: right;
  padding-left: 5px;
  padding-right: 8px;
  font-size: 13px;
}

/* Qualidade empilhada uma embaixo da outra com quantidade (ex.: SP ×1, NM ×3) */
.fn-qcond-stack {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.fn-qcond-row {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  line-height: 1.15;
}

.fn-qcond-x {
  font-weight: 700;
  opacity: 0.92;
}

.fn-cond.c-none {
  opacity: 0.55;
}

/* Ajuste interno de quantidade e botão da versão */
.fn-table-matrix .t-qty-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

.fn-table-matrix .t-qty-num {
  font-size: 13.5px;
  font-weight: 700;
}

.fn-table-matrix .t-ver-btn {
  padding: 3px 6px;
  font-size: 12px;
}

/* ── Modo foco: tabela na tela ── */
@media (min-width:700px){
 body.fn-table-focus{--top-h:46px}
 .fn-table-focus .fn-banner,
 .fn-table-focus .fn-hero,
 .fn-table-focus .fn-side,
 .fn-table-focus .fn-bar-top,
 .fn-table-focus .fn-user,
 .fn-table-focus #fn-cols-grp,
 .fn-table-focus .fn-op{display:none}
 .fn-table-focus .fn-layout{display:block;max-width:none}
 .fn-table-focus .fn-main{padding:6px 14px 10px;max-width:none}
 .fn-table-focus .fn-bar{position:static;margin:0 -14px;padding:8px 16px;transform:none}
 .fn-table-focus .fn-bar-bottom{justify-content:center}
 .fn-table-focus .fn-bar-right{margin-left:0}
 .fn-table-focus .fn-body{margin-top:8px}
 .fn-table-focus .fn-tablewrap{max-height:calc(100vh - var(--top-h) - 86px);overflow:auto}
}

/* ── Ajustes de sincronia com o JS atual ───────────────────────────── */

/* Hero: alinhamento da porcentagem + seletor Slots/Cartas */
.fn-hero-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  flex: 0 0 auto;
}
.fn-seg-mini button {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
}
.fn-stats .is-active-metric {
  color: var(--text);
}

/* Tabela matricial: cabeçalhos agrupados, divisórias e estados */
.fn-table-matrix thead tr:first-child th {
  top: 0;
  z-index: 3;
}
.fn-table-matrix thead tr.t-subhead th {
  top: 31px; /* evita sobreposição com a 1ª linha sticky do thead */
  z-index: 2;
  font-size: 10.5px;
  padding-top: 5px;
  padding-bottom: 5px;
}
.fn-table-matrix .t-grp-th {
  text-align: center;
  color: var(--text);
  background: var(--surface2);
}
.fn-table-matrix .t-grp-start {
  border-left: 1px solid var(--border2);
}
.fn-table-matrix .t-dash {
  color: var(--muted);
  opacity: 0.55;
}
.fn-table-matrix .t-qty-num.is-have {
  color: var(--teal);
}
.fn-table-matrix .t-qty-num.is-zero {
  color: var(--muted);
  font-weight: 600;
}

/* Detalhe da carta: sub-lotes de condição (+1 cópia) */
.fn-vb-sub {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--border2) !important; /* corrige contraste no tema claro */
}
.fn-vb-sub .fn-q button {
  width: 34px;
  height: 34px;
  font-size: 17px;
}
.fn-vb-sub .fn-q button[data-dellot] {
  color: var(--accent);
  border-left: 1px solid var(--border);
}

/* Botão Foco ativo */
#fn-focus.is-on {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

/* Célula de versão inexistente na tabela matricial */
.fn-table-matrix td.t-ver-empty {
  background: color-mix(in srgb, var(--surface2) 55%, transparent);
}

/* Preço na tabela matricial */
.fn-table-matrix td.t-price {
  font-weight: 700;
  color: var(--teal);
}

/* Badges de condição dentro do cabeçalho (.fn-hero) */
.fn-stats .fn-cond {
  display: inline-block;
  vertical-align: baseline;
  margin-right: 3px;
  box-shadow: none;
}

/* Complementos de sincronia */
.fn-dp-item.is-clear {
  border-style: dashed;
  border-color: var(--border2);
  justify-content: center;
  text-align: center;
}
.fn-dp-item.is-clear:hover {
  border-color: var(--accent);
}

.fn-pocket.is-empty.is-placeholder {
  opacity: 0.55;
}

.fn-detail p [class^="rr-"] {
  font-weight: 700;
}

/* Evita quebra de linha em nomes longos de compras no dropdown de origem */
.origem-valor {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.origem-chevron {
  flex: 0 0 auto;
  opacity: 0.7;
}

/* Garante cursor pointer nas vagas vazias clicáveis */
button.fn-pocket.is-empty {
  cursor: pointer;
}
button.fn-pocket.is-empty:hover {
  border-color: var(--accent);
}

.fn-sec {
  cursor: pointer;
  user-select: none;
  align-items: center;
}
.fn-sec:hover h2 {
  color: var(--accent);
}
.fn-sec-ch {
  display: inline-block;
  width: 14px;
  font-size: 13px;
  color: var(--muted);
  flex: 0 0 auto;
}
.fn-sec.is-collapsed {
  margin-bottom: 4px;
  opacity: 0.78;
}

/* ── Cores personalizadas dos fichários (cor da gaveta + cor do nome) ── */
.fn-set.has-custom-color {
  border-left: 4px solid var(--fn-c1, var(--border));
  background: color-mix(in srgb, var(--fn-c1, transparent) 10%, transparent);
  margin-bottom: 3px;
}
.fn-set.has-custom-color:hover {
  background: color-mix(in srgb, var(--fn-c1, transparent) 18%, var(--surface2));
}
.fn-set.has-custom-color.is-cur {
  background: color-mix(in srgb, var(--fn-c1, var(--accent)) 22%, transparent);
  box-shadow: inset 3px 0 0 var(--fn-c1, var(--accent));
}
.fn-set.has-custom-color .tx b,
.fn-set.has-custom-color .em .ico {
  color: var(--fn-c2, var(--text));
}

/* Cards na tela inicial (Meus fichários) */
.fn-hcard.has-custom-color {
  border-color: color-mix(in srgb, var(--fn-c1, var(--border)) 55%, var(--border));
  border-left: 5px solid var(--fn-c1, var(--border));
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--fn-c1, transparent) 14%, var(--surface)),
    var(--surface) 75%
  );
}
.fn-hcard.has-custom-color:hover {
  border-color: var(--fn-c1, var(--accent));
}
.fn-hcard.has-custom-color .tx b,
.fn-hcard.has-custom-color .em .ico {
  color: var(--fn-c2, var(--text));
}
.fn-hcard.has-custom-color .em:has(.ico) {
  background: color-mix(in srgb, var(--fn-c1, var(--surface2)) 18%, var(--surface2));
}

/* Cabeçalho (Hero) quando o fichário está aberto */
.fn-hero.has-custom-color {
  border-top: 4px solid var(--fn-c1, var(--border));
  background: linear-gradient(
    160deg,
    color-mix(in srgb, var(--fn-c1, transparent) 14%, var(--surface)),
    var(--surface) 65%
  );
}
.fn-hero.has-custom-color h1,
.fn-hero.has-custom-color h1 .h-ico {
  color: var(--fn-c2, var(--text));
}

/* Linha de cores com botão Padrão centralizado entre as duas barras */
.fn-color-row {
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
  gap: 10px;
}
.fn-color-row > label {
  min-width: 0;
}
.fn-color-reset {
  width: auto;
  height: 42px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  white-space: nowrap;
}
@media (max-width: 440px) {
  .fn-color-row {
    grid-template-columns: 1fr 1fr;
  }
  .fn-color-row > label:first-child {
    order: 1;
  }
  .fn-color-row > label:last-child {
    order: 2;
  }
  .fn-color-reset {
    order: 3;
    grid-column: 1 / -1;
    width: 100%;
  }
}

/* ── Progresso e porcentagem acompanhando a cor do nome nos fichários manuais ── */
.fn-hero.has-custom-color.is-manual-color .fn-pct {
  color: var(--fn-c2, var(--teal));
}
.fn-hero.has-custom-color.is-manual-color .fn-progress > i {
  background: var(--fn-c2, linear-gradient(90deg, var(--teal), #4fd1b0));
}

.fn-set.has-custom-color.is-manual-color .pc:not(.z) {
  color: var(--fn-c2, var(--teal));
}
.fn-set.has-custom-color.is-manual-color .mini i {
  background: var(--fn-c2, var(--teal));
}

.fn-hcard.has-custom-color.is-manual-color .pc:not(.z) {
  color: var(--fn-c2, var(--teal));
}
.fn-hcard.has-custom-color.is-manual-color .mini i {
  background: var(--fn-c2, var(--teal));
}

/* ── Lista visual e pesquisável de coleções (Adicionar em lote) ── */
#fn-batch-set-box {
  display: grid;
  gap: 10px;
}

.fn-batch-set-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px;
  max-height: 310px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  background: var(--bg);
  scrollbar-width: thin;
}

.fn-batch-set-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 11px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface);
  color: var(--text);
  text-align: left;
  transition: border-color 0.14s ease, background-color 0.14s ease, transform 0.1s ease;
}

.fn-batch-set-card:hover {
  border-color: var(--border2);
  background: var(--surface2);
}

.fn-batch-set-card.is-selected {
  border-color: var(--teal);
  background: var(--teal-soft);
}

.fn-batch-set-card .em {
  width: 36px;
  flex: 0 0 36px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.fn-batch-set-card .tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.fn-batch-set-card .tx b {
  font-size: 13.5px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fn-batch-set-card .tx small {
  font-size: 11.5px;
  color: var(--muted);
}

.fn-batch-chk {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--teal);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  display: grid;
  place-items: center;
}

@media (max-width: 520px) {
  .fn-batch-set-grid {
    grid-template-columns: 1fr;
    max-height: 240px;
  }
}

/* Ajuste fino para sprites de Pokémon em fichários personalizados */
.fn-set .em img.pk-ico {
  width: 24px;
  height: 24px;
  margin: 0 auto;
}

.fn-hcard .em img.pk-ico {
  width: 32px;
  height: 32px;
}

.fn-hero h1 .h-ico img.pk-ico {
  width: 34px;
  height: 34px;
  margin-top: -4px;
}

/* ── Seletor de ícone de Pokémon (Criar / Editar fichário) ── */
.fn-ico-field {
  display: grid;
  gap: 8px;
}
.fn-ico-lbl {
  font-size: 13px;
  color: var(--text2);
}
.fn-ico-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface2);
}
.fn-ico-preview > span {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}
.fn-ico-preview > span b {
  font-size: 13.5px;
}
.fn-ico-preview > span small {
  font-size: 11.5px;
  color: var(--muted);
}
.fn-ico-results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 6px;
  max-height: 190px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--bg);
}
.fn-ico-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface);
  text-align: left;
  font-size: 12.5px;
  font-weight: 600;
}
.fn-ico-opt:hover {
  border-color: var(--border2);
  background: var(--surface2);
}
.fn-ico-opt.is-on {
  border-color: var(--teal);
  background: var(--teal-soft);
}
.fn-ico-opt span {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── Balão flutuante (FAB) para criar fichário personalizado ── */
.fn-fab {
  position: fixed;
  right: 20px;
  bottom: calc(20px + env(safe-area-inset-bottom));
  z-index: 45;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--teal);
  color: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28), 0 2px 6px rgba(6, 163, 127, 0.35);
  transition: transform 0.16s ease, filter 0.16s ease, box-shadow 0.16s ease;
  -webkit-tap-highlight-color: transparent;
}

/* Oculta o texto "Novo fichário" em todas as telas, deixando só o "+" */
.fn-fab span {
  display: none;
}

.fn-fab:hover {
  transform: translateY(-2px);
  filter: brightness(1.06);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.32), 0 4px 10px rgba(6, 163, 127, 0.42);
}

.fn-fab:active {
  transform: translateY(0) scale(0.97);
}

.fn-fab .ico {
  color: #fff;
  width: 22px;
  height: 22px;
}

/* No tema escuro, ícone escuro dá ainda mais contraste no verde claro (--teal: #22c9a1) */
[data-theme="dark"] .fn-fab,
[data-theme="dark"] .fn-fab .ico {
  color: #0a0b10;
}

/* Esconde no link compartilhado (somente leitura) e no modo foco */
body.fn-share .fn-fab,
body.fn-focus .fn-fab,
body.fn-table-focus .fn-fab {
  display: none !important;
}

/* Ajuste de margem no celular compacto */
@media (max-width: 520px) {
  .fn-fab {
    right: 16px;
    bottom: calc(16px + env(safe-area-inset-bottom));
    width: 46px;
    height: 46px;
  }
}
