/* Fichário — interface do MyDeck.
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
  // Cartas em inglês e japonês têm preço em dólar (prices_en.js, prices_jp.js, priceUsd); o real ao lado usa a cotação do site (USD_BRL, app.js).
  var fmtBr = function (v) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var brlDeUsd = function (v) { return 'R$ ' + fmtBr(v * (typeof USD_BRL === 'number' ? USD_BRL : 5.7)); };
  var usdTxt = function (v) { return 'US$ ' + fmtBr(v); };
  var usdComReal = function (v) { return usdTxt(v) + ' (' + brlDeUsd(v) + ')'; };
  var money = function (v) {
    if (v == null || isNaN(v)) return '—';
    return CUR === '$' ? usdComReal(v) : 'R$ ' + fmtBr(v);
  };
  var money0 = function (v) { return CUR !== '$' && v >= 100 ? 'R$ ' + Math.round(v).toLocaleString('pt-BR') : money(v); };
  function usdSource(lang) {
    if (lang === 'en') return typeof PRICES_EN !== 'undefined' ? PRICES_EN : null;
    if (lang === 'jp') return typeof PRICES_JP !== 'undefined' ? PRICES_JP : null;
    return null;
  }
  function usdTable(sid, lang) { var src = usdSource(lang); return (src && src.sets[sid]) || null; }
  function usdPrice(sid, lang, c, ver) {
    var t = usdTable(sid, lang), e = t && t[c.n]; if (!e) return null;
    if (ver) return e[ver] != null ? e[ver] : null;
    var k = ['N', 'F', 'SP', 'RH'].filter(function (x) { return e[x] != null; })[0];
    return k ? e[k] : null;
  }
  var cambioPedido = false;
  function pedirCambio() {
    if (cambioPedido || typeof fetchCambio !== 'function') return;
    cambioPedido = true;
    var antes = USD_BRL;
    fetchCambio().then(function () { if (USD_BRL !== antes) renderAll(); });
  }

  var DEMO = /[?&]demo\b/.test(location.search);
  var VERSION_NAME = { N: 'Normal', RH: 'Reverse Holo', RH2: 'Reverse Holo 2', F: 'Foil / Holo', SP: 'Especial' };
  var GROUP_NAME = { ME: 'Mega Evolução', SV: 'Escarlate & Violeta' };

  // ── qualidade / estado da carta (100% via banco / origins) ──
  var COND_PREFIX = 'cond:';
  var LOT_PREFIX = 'lot:';
  // 18/12/2026: carta graduada (slab) — empresa e nota, por cópia. Base: "grade:{"e":"PSA","n":"10"}"; lote: campo "g".
  var GRADE_PREFIX = 'grade:';
  var GRADERS = ['PSA', 'BGS', 'CGC', 'TAG', 'ACE', 'SGC', 'Outra'];
  var GRADER_NAME = { PSA: 'PSA', BGS: 'Beckett (BGS)', CGC: 'CGC', TAG: 'TAG', ACE: 'ACE', SGC: 'SGC', Outra: 'Outra' };
  function gradeNotes(e) {
    var out = [];
    if (e === 'BGS') out.push('10 Black Label');
    if (e === 'CGC' || e === 'TAG') out.push('10 Pristine');
    for (var v = 10; v >= 1; v -= 0.5) { if (e === 'PSA' && v % 1) continue; out.push(String(v).replace('.', ',')); }
    return out;
  }
  function cleanGrade(g) {
    if (!g || typeof g !== 'object') return null;
    var e = GRADERS.indexOf(g.e) >= 0 ? g.e : '';
    var n = String(g.n || '').slice(0, 20);
    if (!e) return null;
    return { e: e, n: gradeNotes(e).indexOf(n) >= 0 ? n : '' };
  }
  // 18/12/2026: outra variação da cópia (assinada, alterada, erro de impressão…), texto livre curto. Base: "var:texto"; lote: campo "v".
  var VAR_PREFIX = 'var:';
  var VAR_SUGGEST = ['Assinada', 'Textless', 'Alterada', 'Pre release', 'Edition one', 'Shadowless', 'Oversize', 'Staff', 'Misprint'];
  function cleanVar(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function gradeLabel(g) { return g ? (g.e === 'Outra' ? 'Graduada' : g.e) + (g.n ? ' ' + g.n : '') : ''; }
  var CARD_CONDITIONS = [
    { code: 'M', label: 'Nova' },
    { code: 'NM', label: 'Praticamente Nova' },
    { code: 'SP', label: 'Usada Levemente' },
    { code: 'MP', label: 'Usada Moderadamente' },
    { code: 'HP', label: 'Muito Usada' },
    { code: 'D', label: 'Danificada' }
  ];

  // 18/12/2026: desconto no valor pela qualidade (mesma tabela de app.js COND_FACTOR)
  var COND_FACTOR = window.MD_COND_FACTOR || { M: 1, NM: 1, SP: 0.85, MP: 0.7, HP: 0.5, D: 0.3 };
  function condFactor(code) { return COND_FACTOR[code] != null ? COND_FACTOR[code] : 1; }
  function condDiscLabel(code) { var f = condFactor(code); return f >= 1 ? 'valor cheio' : '−' + Math.round((1 - f) * 100) + '% no valor'; }
  function isValidCond(code) {
    return CARD_CONDITIONS.some(function (x) { return x.code === code; });
  }

  function isMetaOrigin(o) {
    var s = String(o || '');
    return s.indexOf(COND_PREFIX) === 0 || s.indexOf(LOT_PREFIX) === 0 || s.indexOf(GRADE_PREFIX) === 0 || s.indexOf(VAR_PREFIX) === 0;
  }

  function parseOriginsMeta(origins) {
    var plain = [];
    var cond = '';
    var lots = [];
    var grade = null, variant = '';
    (origins || []).forEach(function (o) {
      var s = String(o || '');
      if (!s) return;
      if (s.indexOf(VAR_PREFIX) === 0) {
        variant = cleanVar(s.slice(VAR_PREFIX.length));
      } else if (s.indexOf(GRADE_PREFIX) === 0) {
        try { grade = cleanGrade(JSON.parse(s.slice(GRADE_PREFIX.length))); } catch (e) { }
      } else if (s.indexOf(COND_PREFIX) === 0) {
        var cd = s.slice(COND_PREFIX.length);
        if (isValidCond(cd)) cond = cd;
      } else if (s.indexOf(LOT_PREFIX) === 0) {
        try {
          var obj = JSON.parse(s.slice(LOT_PREFIX.length));
          if (obj && (Number(obj.q) || 0) > 0) {
            lots.push({
              qty: Math.max(1, Number(obj.q) || 1),
              cond: isValidCond(obj.c) ? obj.c : '',
              grade: cleanGrade(obj.g),
              variant: cleanVar(obj.v),
              origins: Array.isArray(obj.o) ? obj.o.filter(function (x) { return x && !isMetaOrigin(x); }) : []
            });
          }
        } catch (e) { }
      } else {
        plain.push(s);
      }
    });
    return { plain: plain, cond: cond, lots: lots, grade: grade, variant: variant };
  }

  // extra: objeto com .grade e .variant (o meta da base ou o próprio lote) — preserva graduação e variação
  function buildOriginsMeta(plainOrigins, cond, lots, extra) {
    extra = extra || {};
    var out = (plainOrigins || []).filter(function (o) { return o && !isMetaOrigin(o); });
    if (isValidCond(cond)) out.push(COND_PREFIX + cond);
    var gB = cleanGrade(extra.grade); if (gB) out.push(GRADE_PREFIX + JSON.stringify(gB));
    var vB = cleanVar(extra.variant); if (vB) out.push(VAR_PREFIX + vB);
    (lots || []).forEach(function (it) {
      var q = Number(it.qty) || 0;
      if (q <= 0) return;
      var payload = { q: q };
      if (isValidCond(it.cond)) payload.c = it.cond;
      var gL = cleanGrade(it.grade); if (gL) payload.g = gL;
      var vL = cleanVar(it.variant); if (vL) payload.v = vL;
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
    var nextOrigins = buildOriginsMeta(meta.plain, meta.cond, cleanLots, meta);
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
    var nextOrigins = buildOriginsMeta(meta.plain, nextCode, meta.lots, meta);
    setEntry(n, ver, e.qty, nextOrigins);
  }

  var varOpen = {}; // caixa "Outra variação" aberta ainda sem texto (por cópia)
  function setGradeSync(n, ver, lotIdx, field, value) {
    var c = findCard(n); if (!c || SHARE) return;
    var key = keyOf(st.set, c, ver);
    if (lotIdx != null && lotIdx !== '') {
      var list = lotsOf(key), i = Number(lotIdx);
      if (!list[i]) return;
      if (field === 'var') list[i].variant = value; else list[i].grade = nextGrade(list[i].grade, field, value);
      saveLots(key, list);
      patchOne(ck(c));
      return;
    }
    var e = entryOf(key); if (e.qty <= 0) return;
    var meta = parseOriginsMeta(e.origins);
    setEntry(n, ver, e.qty, buildOriginsMeta(meta.plain, meta.cond, meta.lots, field === 'var' ? { grade: meta.grade, variant: value } : { grade: nextGrade(meta.grade, field, value), variant: meta.variant }));
  }
  function nextGrade(g, field, value) {
    if (field === 'toggle') return g ? null : { e: 'PSA', n: '' };
    var out = Object.assign({ e: 'PSA', n: '' }, g || {});
    if (field === 'e') { out.e = value; if (gradeNotes(value).indexOf(out.n) < 0) out.n = ''; }
    if (field === 'n') out.n = value;
    return cleanGrade(out);
  }
  function gradeOf(key) {
    var e = entryOf(key);
    if (!e || e.qty <= 0) return null;
    return parseOriginsMeta(e.origins).grade;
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

    var grades = [];
    for (var gi = 0; gi < sl.length; gi++) {
      var gk = keyOf(id, c, sl[gi].ver), g0 = gradeOf(gk);
      if (g0 && grades.indexOf(gradeLabel(g0)) < 0) grades.push(gradeLabel(g0));
      lotsOf(gk).forEach(function (l) { if (l.grade && grades.indexOf(gradeLabel(l.grade)) < 0) grades.push(gradeLabel(l.grade)); if (l.variant && grades.indexOf(l.variant) < 0) grades.push(l.variant); });
      var e0 = entryOf(gk), v0 = e0 && e0.qty > 0 ? parseOriginsMeta(e0.origins).variant : '';
      if (v0 && grades.indexOf(v0) < 0) grades.push(v0);
    }
    if (!codes.length && !grades.length) return '';

    var rank = { M: 0, NM: 1, SP: 2, MP: 3, HP: 4, D: 5 };
    codes.sort(function (a, b) {
      return (rank[a] != null ? rank[a] : 99) - (rank[b] != null ? rank[b] : 99);
    });

    return '<div class="fn-conds">' + grades.map(function (gl) {
      return '<span class="fn-cond c-grade" title="Carta graduada: ' + esc(gl) + '">' + esc(gl) + '</span>';
    }).join('') + codes.map(function (code) {
      return '<span class="fn-cond c-' + esc(code) + '" title="' + esc(condLabel(code)) + '">' + esc(code) + '</span>';
    }).join('') + '</div>';
  }

  // 23/12/2026: filtro por origem (de onde a carta veio). '__none' = cartas que você tem sem origem anotada.
  function cardOrigins(id, c) {
    var out = [], has = false;
    if (!c) return { list: out, has: false };
    slotsOf(id, c).forEach(function (s) {
      var k = keyOf(id, c, s.ver), e = entryOf(k);
      if (!e || !(e.qty > 0)) return;
      has = true;
      var m = parseOriginsMeta(e.origins);
      m.plain.concat.apply(m.plain, m.lots.map(function (l) { return l.origins || []; })).forEach(function (o) {
        o = String(o || '').trim(); if (o && out.indexOf(o) < 0) out.push(o);
      });
    });
    return { list: out, has: has };
  }
  function cardHasOrigin(id, c, o) {
    var r = cardOrigins(id, c);
    if (!r.has) return false;
    if (o === '__none') return !r.list.length;
    var lo = o.toLowerCase();
    return r.list.some(function (x) { return x.toLowerCase() === lo; });
  }
  function originScopeCards() {
    if (isDex(st.set)) return Object.keys(cur.byDex || {}).map(function (k) { return cur.byDex[k]; }).filter(Boolean);
    return cur.cards || [];
  }
  function fillOrigins() {
    var w = $('#fn-origin-wrap'), sel = $('#fn-origin'); if (!w || !sel) return;
    if (SHARE) { w.hidden = true; st.origin = ''; return; }
    var cnt = {}, names = {}, none = 0;
    originScopeCards().forEach(function (c) {
      var r = cardOrigins(st.set, c); if (!r.has) return;
      if (!r.list.length) { none++; return; }
      var seen = {};
      r.list.forEach(function (o) { var k = o.toLowerCase(); if (seen[k]) return; seen[k] = 1; cnt[k] = (cnt[k] || 0) + 1; if (!names[k]) names[k] = o; });
    });
    var keys = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || names[a].localeCompare(names[b], 'pt'); });
    w.hidden = !keys.length;
    if (!keys.length) { if (st.origin) { st.origin = ''; } return; }
    var cur0 = st.origin;
    sel.innerHTML = '<option value="">Todas</option>' + keys.map(function (k) { return '<option value="' + esc(names[k]) + '">' + esc(names[k]) + ' (' + cnt[k] + ')</option>'; }).join('') +
      (none ? '<option value="__none">Sem origem anotada (' + none + ')</option>' : '');
    var ok = !cur0 || cur0 === '__none' && none || keys.some(function (k) { return k === cur0.toLowerCase(); });
    if (!ok) st.origin = '';
    sel.value = st.origin ? (st.origin === '__none' ? '__none' : names[st.origin.toLowerCase()]) : '';
    w.classList.toggle('is-on', !!st.origin);
  }

  // 22/12/2026: filtro por qualidade (toque numa etiqueta do cabeçalho)
  function cardHasCond(id, c, code) {
    if (!c || !code) return false;
    return slotsOf(id, c).some(function (s) {
      var k = keyOf(id, c, s.ver), e = entryOf(k);
      if (e && e.qty > 0 && condOf(k) === code) return true;
      return lotsOf(k).some(function (l) { return (Number(l.qty) || 0) > 0 && l.cond === code; });
    });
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
      (scope.species || []).forEach(function (sp) {
        var c = scope.byDex && scope.byDex[dexSlotKeyOf(sp)];
        if (!c) return;
        slotsOf(scope.id, c).forEach(function (s) {
          tallyByKey(keyOf(scope.id, c, s.ver));
        });
      });
    }
else if (scope && scope.kind === 'pk') {
      var pkScopeId = scope.id || st.set;
      (scope.pages || []).forEach(function (pg) {
        (pg || []).forEach(function (sl) {
          if (!sl || !sl.c || !sl.r) return;
          tallyByKey(keyOf(pkScopeId, sl.c, sl.r.ver));
        });
      });
    }
else {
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
        if (scope && scope.kind === 'pk') { parts.push('<span><b class="fn-cond c-' + esc(q.code) + '">' + esc(q.code) + '</b> ' + n + '</span>'); return; }
        var on = st.cond === q.code;
        parts.push('<button type="button" class="fn-cstat' + (on ? ' is-on' : '') + '" data-condf="' + esc(q.code) + '" aria-pressed="' + on + '" title="' + esc((on ? 'Mostrar todas as cartas' : 'Mostrar só as cartas ' + q.code + ' · ' + q.label)) + '"><b class="fn-cond c-' + esc(q.code) + '">' + esc(q.code) + '</b> ' + n + (on ? ' <i aria-hidden="true">×</i>' : '') + '</button>');
      }
    });

    return parts.join('');
  }

  // 23/12/2026: no celular a grade tem no máximo 5 cartas por linha (mais que isso fica ilegível)
  function maxCols() { return innerWidth < 420 ? 4 : innerWidth < 640 ? 5 : 10; }
  function effCols() { return Math.max(2, Math.min(st.cols, maxCols())); }
  addEventListener('resize', function () { try { document.documentElement.style.setProperty('--cols', effCols()); var v = $('#fn-cols-val'); if (v) v.textContent = effCols(); } catch (e) { } });

  // ── estado ─────────────────────────────────────────────────
  var defCols = innerWidth < 480 ? 3 : innerWidth < 800 ? 4 : innerWidth < 1200 ? 6 : 7;
  var st = {
  set: (location.hash || '').replace('#', '') || 'home',
  q: '', status: 'all', cond: '', sort: 'num',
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
  // coleções com lista própria em outro idioma, mostrada dentro da coleção principal (numeração e marcações próprias)
  var REGION_SETS = { cel30: { jp: 'cel30jp', cn: 'cel30cn' }, zsv10pt5: { cn: 'zsv10pt5cn' }, rsv10pt5: { cn: 'rsv10pt5cn' } };
  var BASE_OF = {};
  Object.keys(REGION_SETS).forEach(function (b) { Object.keys(REGION_SETS[b]).forEach(function (l) { BASE_OF[REGION_SETS[b][l]] = b; }); });
  var FAMILY = Object.keys(REGION_SETS).concat(Object.keys(BASE_OF));
  var REGION = { pt: 'cel30', en: 'cel30', jp: 'cel30jp', cn: 'cel30cn' };
  function setKey(id) { return BASE_OF[id] || id; }
  // versões em japonês/chinês são a mesma carta em outro idioma: não contam de novo nas listas por ilustrador
  function isLangCopy(id) { return !!BASE_OF[id]; }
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

  function getDexMode(id) {
    var map = st.dexModes || {};
    var k = progScopeId(id);
    return map[k] === 'var' ? 'var' : 'orig';
  }

  function setDexMode(id, mode) {
    var m = mode === 'var' ? 'var' : 'orig';
    var next = Object.assign({}, st.dexModes || {});
    next[progScopeId(id)] = m;
    st.dexModes = next;
    LS.set('dexModes', next);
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
  // A cópia em memória só vale enquanto há gravação em andamento; depois vale o que veio do banco.
  var fila = manualSaveQueues[bid];
  if (!SHARE && manualOwnedMemory[bid] && (DEMO || (fila && (fila.inFlight || fila.dirty)))) {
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

  var latest = anyCustomBinderById(bid) || b;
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

// Diferença entre o que já está confirmado (base) e o que a pessoa vê (next).
function manualDelta(base, next) {
  var set = {}, remove = [];
  Object.keys(next).forEach(function (k) { if (JSON.stringify(base[k]) !== JSON.stringify(next[k])) set[k] = next[k]; });
  Object.keys(base).forEach(function (k) { if (!(k in next)) remove.push(k); });
  return { set: set, remove: remove };
}

// Manda só a diferença (função cb_apply_owned): o que outro aparelho marcou continua lá.
async function persistManualOwned(target, base, next) {
  if (!DEMO && typeof sbClient !== 'undefined' && sbClient && loggedIn()) {
    var d = manualDelta(base, next);
    var res = await sbClient.rpc('cb_apply_owned', { p_binder: target.id, p_set: d.set, p_remove: d.remove });
    var row = Array.isArray(res.data) ? res.data[0] : res.data;
    return (!res.error && row) ? row : null;
  }
  return await cbSave(Object.assign({}, target, { filter_config: Object.assign({}, target.filter_config || {}, { manual_owned: next }) }));
}

// Marcações do servidor + o que foi tocado enquanto a gravação estava a caminho.
function manualMerge(saved, sent, current) {
  var map = Object.assign({}, (saved.filter_config && saved.filter_config.manual_owned) || {});
  var d = manualDelta(sent, current);
  d.remove.forEach(function (k) { delete map[k]; });
  return Object.assign(map, d.set);
}

function flushManualBinderQueue(bid) {
  var q = manualSaveQueues[bid];
  if (!q || q.inFlight) return;

  q.inFlight = true;
  q.dirty = false;

var target = anyCustomBinderById(bid);
  if (!target) {
    q.inFlight = false;
    return;
  }

  var snapshotMap = Object.assign({}, manualMapOf(target));
  persistManualOwned(target, q.lastConfirmedMap || {}, snapshotMap).then(function (saved) {
    lastManualSaveTs = Date.now();
    if (saved) {
      var freshest = anyCustomBinderById(bid) || target;
      var freshestMap = manualMerge(saved, snapshotMap, manualMapOf(freshest));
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
      q.lastConfirmedMap = Object.assign({}, (saved.filter_config && saved.filter_config.manual_owned) || snapshotMap);
    } else {
      if (!q.dirty && q.lastConfirmedMap) {
        applyManualBinderLocal(target, Object.assign({}, q.lastConfirmedMap));
        if ((isCb(st.set) || isPk(st.set)) && cur.binder && String(cur.binder.id) === bid) {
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
 var latest = anyCustomBinderById(bid) || b;

  if (!manualSaveQueues[bid]) {
    manualSaveQueues[bid] = {
      inFlight: false,
      dirty: false,
      lastConfirmedMap: Object.assign({}, manualMapOf(latest))
    };
  }
  var qa = manualSaveQueues[bid];
  if (!qa.inFlight && !qa.dirty) qa.lastConfirmedMap = Object.assign({}, manualMapOf(latest)); // parada: a base é o que está carregado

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

function anyCustomBinderById(id) {
  var sid = String(id);
  return cbById(sid) || pkBinders().filter(function (b) { return String(b.id) === sid; })[0] || null;
}

function has(key) {
  if (String(key).indexOf('mcb:') === 0) {
    var parts = String(key).split(':');
    var b = anyCustomBinderById(parts[1]);
    return !!(b && manualEntryByKey(b, key));
  }
  if (DEMO) return demoSet.has(key);
  if (SHARE) return SHARE.keys.has(key);
  return typeof collected !== 'undefined' && collected.has(key);
}

async function saveManualMapBatch(b, nextMap) {
  if (!b || SHARE) return null;
  var bid = String(b.id);
  var latest = anyCustomBinderById(bid) || b;
  var prevMap = Object.assign({}, manualMapOf(latest));

  if (!manualSaveQueues[bid]) {
    manualSaveQueues[bid] = { inFlight: false, dirty: false, lastConfirmedMap: prevMap };
  }
  var fila = manualSaveQueues[bid];
  var base = (fila.inFlight || fila.dirty) && fila.lastConfirmedMap ? fila.lastConfirmedMap : prevMap;
  fila.dirty = false;

  applyManualBinderLocal(latest, nextMap);

  var saved = await persistManualOwned(latest, base, Object.assign({}, nextMap));
  lastManualSaveTs = Date.now();

  if (saved) {
    var freshest = anyCustomBinderById(bid) || latest;
    var freshestMap = manualMerge(saved, nextMap, manualMapOf(freshest));
    manualSaveQueues[bid].lastConfirmedMap = Object.assign({}, (saved.filter_config && saved.filter_config.manual_owned) || nextMap);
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
    return merged;
  } else {
    applyManualBinderLocal(latest, prevMap);
    return null;
  }
}

function entryOf(key) {
  if (String(key).indexOf('mcb:') === 0) {
    var parts = String(key).split(':');
    var b = anyCustomBinderById(parts[1]);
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
    if (isLangCopy(sid)) return '';
    var l = effLang(sid); return l === 'pt' ? '' : '-' + l;
  }
  function dexSlotKey(dexId, sid, n, ver, formId) {
    var base = slotKey(sid + ':', n, ver);
    var prefix = 'dex-' + String(dexId || 'shared') + (formId ? '@' + String(formId) : '');
    return prefix + ':' + base;
  }
  function resolveDexKey(dexId, sid, n, ver, formId) {
    var base = slotKey(sid + ':', n, ver);
    if (dexId && formId) {
      var formKey = 'dex-' + String(dexId) + '@' + String(formId) + ':' + base;
      if (has(formKey)) return formKey;
      if (SHARE && SHARE.dexAnyKeys) {
        var hitForm = SHARE.dexAnyKeys.get(String(formId) + '@' + base);
        if (hitForm) return hitForm;
      }
      return null;
    }
    if (dexId && has('dex-' + String(dexId) + ':' + base)) return 'dex-' + String(dexId) + ':' + base;
    if (SHARE) {
      if (has('dex-shared:' + base)) return 'dex-shared:' + base;
      if (SHARE.dexAnyKeys) {
        var hit = SHARE.dexAnyKeys.get(base);
        if (hit) return hit;
      }
    }
    return null;
  }
  function hasDexSlot(dexId, sid, n, ver, formId) {
    return !!resolveDexKey(dexId, sid, n, ver, formId);
  }
function isManualStandaloneBinder(b) {
  if (!b) return false;
  var t = cbType(b);
  // Todos os fichários personalizados (incluindo Favoritos, Artistas, Presets) e Pokémon são isolados
  return t !== 'masterdex' && t !== 'formasdex';
}

function activeManualBinder(id) {
  var targetId = id || st.set;
  if (isCb(targetId)) {
    var b = (cur.binder && 'cb:' + String(cur.binder.id) === String(targetId))
      ? cur.binder
      : cbBinder(targetId);
    return isManualStandaloneBinder(b) ? b : null;
  }
  if (isPk(targetId)) {
    var pb = (cur.binder && 'pk:' + String(cur.binder.id) === String(targetId))
      ? cur.binder
      : pkBinder(targetId);
    return isManualStandaloneBinder(pb) ? pb : null;
  }
  return null;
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
    var fId = (c && c._formId) || null;
    if (SHARE) {
      var resolved = resolveDexKey(bid, sid, String(c.n), ver, fId);
      return resolved || dexSlotKey(bid, sid, String(c.n), ver, fId);
    }
    return dexSlotKey(bid, sid, String(c.n), ver, fId);
  }
  var mb = activeManualBinder(id);
  if (mb) {
    return 'mcb:' + String(mb.id) + ':' + manualSlotKey(sid, c, ver);
  }
  return slotKey(sid + (c._k ? '' : langSfx(sid)) + ':', String(c.n), ver);
}

  function priceOf(id, c, sl) {
    var base = (sl && sl.price != null) ? sl.price : c.price;
    if (c._k || effLang(sidOf(id, c)) === 'pt') return base || 0;
    // coleção com preço em dólar no idioma: vale só o dólar (nunca misturar com o real do português)
    var sid = sidOf(id, c), lg = effLang(sid);
    if (usdTable(sid, lg)) return usdPrice(sid, lg, c, sl && sl.ver) || 0;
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
    if (isLangCopy(id)) return id.slice(-2);
    // na coleção principal, o idioma que tem lista própria não vale (senão marcaria a lista PT como chinesa)
    return l.indexOf(st.lang) >= 0 && !(REGION_SETS[id] && REGION_SETS[id][st.lang]) ? st.lang : 'pt';
  }
  var LANG_LABELS = { pt: 'Português', en: 'Inglês', jp: 'Japonês', cn: 'Chinês' };
  var LANG_SHORT = { pt: 'PT', en: 'EN', jp: 'JP', cn: 'CN' };

  function setAvailLangs(sid) {
    if (isLangCopy(sid)) return [sid.slice(-2)];
    var l = langsOf(sid);
    if (!Array.isArray(l) || !l.length) return ['pt'];
    var reg = REGION_SETS[sid] || {};
    return l.filter(function (x) { return !reg[x]; });
  }

  function normCardLang(sid, lang) {
    var avail = setAvailLangs(sid);
    return (lang && avail.indexOf(lang) >= 0) ? lang : avail[0];
  }

  function langSfxFor(sid, lang) {
    if (isLangCopy(sid)) return '';
    var l = normCardLang(sid, lang);
    return l === 'pt' ? '' : '-' + l;
  }

  function lgOf(id, c) {
    if (c && c._lang) return c._lang;
    return c && c._k ? 'pt' : effLang(sidOf(id, c));
  }
  function i18n(c, id) {
    try {
      var lg = lgOf(id, c), r = cardI18n(c, lg);
      var sid = sidOf(id, c);
      if (!c._k && usdTable(sid, lg) && (lg !== 'en' || c.priceUsd == null)) { r.price = usdPrice(sid, lg, c); r.symbol = '$'; }
      return r;
    } catch (e) { return { name: c.name, price: c.price, symbol: 'R$' }; }
  }
  function priceFmt(c, id) {
    var i = i18n(c, id); if (i.price == null || isNaN(i.price)) return '—';
    if (!i.price && /sv\w*cn$/.test(sidOf(id, c))) return '—'; // lista chinesa sem fonte de preço
    return i.symbol === '$' ? usdTxt(i.price) : money0(i.price);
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
  function isFormasDexBinder(b) { return !!(b && b.filter_config && b.filter_config.type === 'formasdex'); }
  function isRegionalDexBinder(b) { return !!(b && b.filter_config && !isFormasDexBinder(b) && (b.filter_config.dexFrom != null || b.filter_config.dexTo != null)); }
  function formasCatalog() { return (typeof POKEDEX_FORMAS !== 'undefined' && Array.isArray(POKEDEX_FORMAS)) ? POKEDEX_FORMAS : []; }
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
    // total impresso na carta (set_totais.js); null = a carta não imprime total, então mostra só o número
    var impresso = window.SET_PRINTED_TOTAL;
    if (impresso) {
      if (impresso.hasOwnProperty(sid)) return impresso[sid] ? String(impresso[sid]) : '';
      if (impresso.hasOwnProperty(key)) return impresso[key] ? String(impresso[key]) : '';
    }
    var meta = (typeof SET_META !== 'undefined' && SET_META && SET_META[key]) || {};
    var cat = (typeof SET_CATALOG !== 'undefined' && Array.isArray(SET_CATALOG))
      ? (SET_CATALOG.filter(function (x) { return x.id === sid || x.id === key; })[0] || {})
      : {};
    var sd = (sid === st.set && cur && cur.d) ? cur.d : setData(sid);

    // 1. Prioriza o total oficial do set (ex.: 128 em M2a) antes de contar o array completo
    var tot = meta.baseTotal || meta.total || meta.cardCount || meta.baseCount
      || cat.baseTotal || cat.total || cat.cardCount || cat.baseCount
      || (sd && (sd.baseTotal || sd.total || sd.cardCount || sd.baseCount));

    if (tot != null && tot !== '') {
      var cleanTot = String(tot).split('/')[0];
      return normalizeCardNumToken(cleanTot);
    }

    // 2. Se não houver metadado explícito, tenta contar apenas as cartas marcadas como base
    try {
      var arr = (sd && Array.isArray(sd.cards))
        ? sd.cards
        : ((typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP[sid]) ? (SET_CARDS_MAP[sid]() || []) : []);
      if (arr.length) {
        var baseArr = arr.filter(function (c) { return c && c.base === true; });
        var count = baseArr.length > 0 ? baseArr.length : arr.length;
        return normalizeCardNumToken(count);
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
    // galerias imprimem o prefixo nos dois lados: TG01/TG30, GG01/GG70, SV001/SV122
    var gal = /^(TG|GG|SV)(\d+)$/i.exec(raw);
    if (gal && tot) totPad = gal[1] + padLigaNum(tot, gal[2].length).slice(-gal[2].length);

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
      var list = (customBinders || []).filter(function (b) {
        var t = b && b.filter_config && b.filter_config.type;
        return t === 'masterdex' || t === 'formasdex';
      });
      list.sort(function (a, b) {
        var aNat = !isRegionalDexBinder(a) && !isFormasDexBinder(a);
        var bNat = !isRegionalDexBinder(b) && !isFormasDexBinder(b);
        if (aNat && bNat) return binderCardCount(b) - binderCardCount(a);
        if (aNat !== bNat) return aNat ? -1 : 1;
        var aForm = isFormasDexBinder(a), bForm = isFormasDexBinder(b);
        if (aForm !== bForm) return aForm ? -1 : 1;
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
  function normFormId(item, fallbackIdx) {
    if (!item) return null;
    if (item.formId) return String(item.formId);
    if (item._slotKey && String(item._slotKey) !== String(item.dex)) return String(item._slotKey);
    // Se for uma forma/variação sem formId explícito no catálogo, gera um ID determinístico
    if (item.category || item.sprite || fallbackIdx != null) {
      var slug = normTxt(item.name || '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      return String(item.dex) + ':var:' + (slug || fallbackIdx || 1);
    }
    return null;
  }

  function dexSlotKeyOf(item) {
    if (!item) return '';
    if (item._slotKey) return String(item._slotKey);
    var fId = normFormId(item);
    return fId ? String(fId) : String(item.dex != null ? item.dex : '');
  }

  function dexRange(b) { var f = b.filter_config || {}; return { from: f.dexFrom || 1, to: f.dexTo || (typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL.length : 1025) }; }

  // Monta a lista de vagas de uma Pokédex (Originais ou Originais + Variações)
  function dexSpeciesForBinder(b) {
    if (!b) return [];
    if (isFormasDexBinder(b)) {
      return formasCatalog().map(function (f, idx) {
        var fId = normFormId(f, idx + 1);
        return Object.assign({}, f, { formId: fId, _slotKey: fId });
      });
    }
    if (typeof POKEDEX_NACIONAL === 'undefined') return [];

    var rg = dexRange(b);
    var baseList = POKEDEX_NACIONAL.filter(function (sp) {
      return sp.dex >= rg.from && sp.dex <= rg.to;
    }).map(function (sp) {
      return Object.assign({}, sp, { formId: null, _slotKey: String(sp.dex) });
    });

    if (getDexMode('dex:' + b.id) !== 'var') {
      return baseList;
    }

    // Agrupa as formas alternativas pelo número da Pokédex (sp.dex) garantindo formId único em cada uma
    var formasByDex = {};
    formasCatalog().forEach(function (f, idx) {
      var d = Number(f.dex);
      if (d >= rg.from && d <= rg.to) {
        var fId = normFormId(f, idx + 1);
        var cloned = Object.assign({}, f, { formId: fId, _slotKey: fId });
        (formasByDex[d] = formasByDex[d] || []).push(cloned);
      }
    });

    // Intercala cada forma logo após seu Pokémon original
    var merged = [];
    baseList.forEach(function (sp) {
      merged.push(sp);
      var extras = formasByDex[Number(sp.dex)];
      if (extras && extras.length) {
        extras.forEach(function (f) { merged.push(f); });
      }
    });
    return merged;
  }

  function dexResolve(b) {
    var memo = {}, cards = [], byDex = {}, miss = 0;
    var isForm = isFormasDexBinder(b);
    var includeVars = isForm || getDexMode('dex:' + b.id) === 'var';

    (b.card_ids || []).forEach(function (r) {
      // No modo "Originais", ignora cartas vinculadas a formId para não misturar no total
      if (!includeVars && r.formId) return;

      if (!(r.set in memo)) { try { memo[r.set] = SET_CARDS_MAP[r.set]() || []; } catch (e) { memo[r.set] = []; } }
      var card = memo[r.set].filter(function (x) { return String(x.n) === String(r.n); })[0];
      if (!card) { miss++; return; }

      var slotKey = r.formId ? String(r.formId) : String(r.dex);
      var c = Object.assign({}, card, {
        _set: r.set,
        _k: r.set + '~' + card.n + '~slot:' + slotKey,
        _dex: Number(r.dex),
        _formId: r.formId ? String(r.formId) : null,
        _slotKey: slotKey
      });
      cards.push(c);
      byDex[slotKey] = c;
    });
    return { cards: cards, byDex: byDex, pending: miss };
  }

  function loadDex() {
    var b = dexBinder(st.set);
    cur.binder = b; cur.pending = 0; cur.byDex = {}; cur.species = [];
    if (!b) { cur.d = null; cur.cards = []; return; }
    if (isFormasDexBinder(b)) {
      var rF = dexResolve(b);
      cur.cards = rF.cards; cur.byDex = rF.byDex; cur.pending = rF.pending;
      cur.species = formasCatalog();
      cur.d = { label: b.name, cards: rF.cards, sections: [], dex: true, formas: true };
      return;
    }
    if (typeof POKEDEX_NACIONAL === 'undefined') { cur.d = null; cur.cards = []; return; }
    var r = dexResolve(b);
    cur.cards = r.cards; cur.byDex = r.byDex; cur.pending = r.pending;
    cur.species = dexSpeciesForBinder(b);
    cur.d = { label: b.name, cards: r.cards, sections: [], dex: true };
    if (DEMO && !demoSet.size) cur.cards.forEach(function (c) { slotsOf(st.set, c).forEach(function (s) { if (window.__fnSeed() < 0.45) demoSet.add(keyOf(st.set, c, s.ver)); }); });
  }
  function dexOwned(c) {
    if (!c) return false;
    return slotsOf(st.set, c).some(function (s) {
      return has(keyOf(st.set, c, s.ver));
    });
  }
  function dexCalc(b) {
    var spList = dexSpeciesForBinder(b);
    var r = dexResolve(b), totSp = spList.length;
    var ownSp = 0, completeSp = 0, filled = 0, gotSlots = 0, totSlots = 0;
    var bid = b.id || 'shared', A = newVal(true);

    r.cards.forEach(function (c) {
      filled++;
      var sl = slotsOf('dex:' + bid, c), any = false, all = sl.length > 0;
      sl.forEach(function (s) {
        totSlots++;
        var k = keyOf('dex:' + bid, c, s.ver);
        if (has(k)) {
          gotSlots++;
          any = true;
          valAdd(A, c, s, k, true, typeof collectedQty !== 'undefined' ? collectedQty.get(k) : null);
        } else {
          all = false;
          valAdd(A, c, s, k, false);
        }
      });
      if (any) ownSp++;
      if (all) completeSp++;
    });

    var emptySp = Math.max(0, totSp - filled);
    var effectiveTotSlots = totSlots + emptySp;

    var mode = getProgMode('dex:' + b.id);
    var pct = 0;
    if (mode === 'cards') {
      pct = totSp > 0 ? Math.round((ownSp / totSp) * 100) : 0;
      if (ownSp > 0 && pct === 0) pct = 1;
    } else {
      pct = effectiveTotSlots > 0 ? Math.round((gotSlots / effectiveTotSlots) * 100) : 0;
      if (gotSlots > 0 && pct === 0) pct = 1;
    }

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
      vals: A
    };
  }

  // 22/12/2026: guarda o progresso de Pokédex e personalizados para o Dashboard (tabela binder_progress, só do próprio usuário)
  var progSent = {}, progQueue = {}, progT = null;
  try { progSent = JSON.parse(localStorage.getItem('mydeck-binder-prog-sent') || '{}') || {}; } catch (e) { progSent = {}; }
  // valor estimado de cada fichário (preço em reais do site × cópias pela qualidade, como no Dashboard).
  // iso=true: as marcações ficam só no fichário (Pokédex e personalizados isolados), então os itens vão junto
  // para o Dashboard somar sem contar duas vezes a mesma carta que também está nas coleções.
  function newVal(iso) { return { v: 0, f: 0, it: {}, iso: !!iso, seen: {} }; }
  function valAdd(A, c, s, key, owned, entry) {
    if (!A || !c) return;
    var p = Number(s && s.price != null ? s.price : c.price) || 0;
    if (!owned) { A.f += p; return; }
    if (A.seen[key]) return; A.seen[key] = 1;
    var u = typeof mdCondUnits === 'function' ? mdCondUnits(entry || { qty: 1 }) : 1;
    A.v += p * u;
    if (A.iso) {
      var sid = String(c._set || c._setId || ''), lg = c._lang && c._lang !== 'pt' ? '-' + c._lang : '';
      var bk = sid + lg + ':' + String(c.n) + ':' + String(s && s.ver || 'N');
      var o = A.it[bk] || [0, p]; o[0] += u; A.it[bk] = o;
    }
  }
  function r2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function recordProg(kind, b, got, tot, pct, extra, A) {
    if (SHARE || DEMO || !b || !/^[0-9a-f-]{36}$/i.test(String(b.id)) || !loggedIn()) return;
    // 29/12/2026: doces do Pokémon Escondidos por marcos de progresso (só fichários meus; o servidor paga uma vez)
    if (window.mdCandyProgress && !isCoopOther(b)) window.mdCandyProgress('fichario', kind + ':' + b.id, got, tot);
    var nm = String(plainName(b.name) || (b.filter_config && b.filter_config.artist) || 'Sem nome').replace(/[<>]/g, '').trim().slice(0, 120) || 'Sem nome';
    var row = { binder_id: String(b.id), kind: kind, name: nm, got: got | 0, tot: tot | 0, pct: Math.max(0, Math.min(100, pct | 0)), extra: extra == null ? null : extra | 0,
      val: r2(A && A.v), falta: r2(A && A.f), items: A && A.iso ? A.it : null };
    var sig = [row.kind, row.name, row.got, row.tot, row.pct, row.extra, row.val, row.falta, row.items ? Object.keys(row.items).length : '-', 'v2'].join('|');
    if (progSent[uid() + ':' + row.binder_id] === sig) return;
    progQueue[row.binder_id] = { row: row, sig: sig };
    clearTimeout(progT); progT = setTimeout(flushProg, 2500);
  }
  async function flushProg() {
    var items = Object.keys(progQueue).map(function (k) { return progQueue[k]; }); progQueue = {};
    if (!items.length || !loggedIn()) return;
    var rows = items.map(function (x) { return x.row; });
    try {
      var r = await sbClient.rpc('binder_progress_save', { p_rows: rows });
      if (r.error) { console.warn('[fichario] progresso', r.error.message); return; }
      items.forEach(function (x) { progSent[uid() + ':' + x.row.binder_id] = x.sig; });
      try { localStorage.setItem('mydeck-binder-prog-sent', JSON.stringify(progSent)); } catch (e) { }
    } catch (e) { }
  }
  function dexProg(b) {
    var mode = getProgMode('dex:' + b.id);
    var dMode = getDexMode('dex:' + b.id);
    var key = 'dex:' + b.id + ':' + mode + ':' + dMode;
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
    recordProg('dex', b, out.got, out.tot, out.pct, out.filled, c.vals);
    return (progCache[key] = out);
  }
  function dexArt(d, spriteId) {
    var id = spriteId || d;
    return (!spriteId && d <= 151)
      ? 'assets/wild/' + d + '.webp'
      : 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork/' + id + '.png';
  }
  window.__fnArtFb = function (img, d, spriteId) {
    var id = spriteId || d;
    var s = img.dataset.fb || '0';
    if (s === '0') { img.dataset.fb = '1'; img.src = 'https://raw.githubusercontent.com/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork/' + id + '.png'; }
    else if (s === '1') { img.dataset.fb = '2'; img.src = 'https://raw.githubusercontent.com/PokeAPI/sprites@master/sprites/pokemon/' + id + '.png'; }
    else if (s === '2' && spriteId && d && String(spriteId) !== String(d)) { img.dataset.fb = '3'; img.src = dexArt(d); }
    else img.style.display = 'none';
  };
  function artImg(d, spriteId) {
    var hasFb = spriteId || d > 151;
    var fbAttr = hasFb ? ' onerror="__fnArtFb(this,' + d + (spriteId ? ',' + spriteId : '') + ')"' : '';
    return '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + esc(dexArt(d, spriteId)) + '"' + fbAttr + '>';
  }
  function dexCardCollected(c) {
    if (!c) return false;
    var sl = slotsOf(st.set, c);
    if (!sl.length) return false;
    var check = function (s) {
      return has(keyOf(st.set, c, s.ver));
    };
    return getProgMode(st.set) === 'cards' ? sl.some(check) : sl.every(check);
  }
  function dexVisible() {
    var parsed = parseCardNumberQuery(st.q), hasQuery = !!(parsed.targetNum || parsed.words.length), out = [];
    cur.species.forEach(function (sp) {
      var c = cur.byDex[dexSlotKeyOf(sp)], col = dexCardCollected(c);
      if (hasQuery) {
        if (parsed.targetNum && !c) return;
        var hay = sp.name + ' ' + sp.dex + (sp.category ? ' ' + sp.category : '') + (c ? ' ' + c.name + ' ' + (c.nameEn || '') + ' ' + c.n + ' ' + c._set + ' ' + setLabelOf(c._set) + (SHARE ? '' : ' ' + cardOrigins(st.set, c).list.join(' ')) : '');
        var setTot = c ? setTotalOf(c._set) : '';
        if (!matchCardSearch(parsed, hay, c ? c.n : '', setTot)) return;
      }
      if (st.status === 'miss' && col) return;
      if (st.status === 'have' && !col) return;
      if (st.cond && !cardHasCond(st.set, c, st.cond)) return;
      if (st.origin && !cardHasOrigin(st.set, c, st.origin)) return;
      out.push({ sp: sp, c: c });
    });
    return out;
  }
  function dexTile(x) {
    if (x.c) return cardHtml(x.c);
    var sp = x.sp;
    var fAttr = sp.formId ? ' data-dexform="' + esc(sp.formId) + '"' : '';
    return '<article class="fn-card is-miss fn-ph" data-dexph="' + sp.dex + '"' + fAttr + '>' +
      '<button type="button" class="fn-img" data-dexpick="' + sp.dex + '"' + fAttr + ' aria-label="Escolher a carta de ' + esc(sp.name) + '">' +
        artImg(sp.dex, sp.sprite) +
        '<span class="fn-dexn">#' + sp.dex + '</span>' +
      '</button>' +
      '<div class="fn-meta"><span class="fn-name">' + esc(sp.name) + '</span></div>' +
      '<div class="fn-sub"><span>' + esc(sp.category || 'sem carta escolhida') + '</span></div>' +
      '<div class="fn-vers"><button type="button" class="fn-ver" data-dexpick="' + sp.dex + '"' + fAttr + '>+ Escolher carta</button></div>' +
    '</article>';
  }
  function formasSections(vis) {
    var order = [], map = {};
    vis.forEach(function (x) {
      var cat = (x.sp && x.sp.category) || 'Outras Formas';
      if (!map[cat]) { map[cat] = []; order.push(cat); }
      map[cat].push(x);
    });
    return order.map(function (cat) { return { title: cat, items: map[cat] }; });
  }
  function renderDex() {
    if (!cur.binder) return '<div class="fn-empty">' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para ver a sua Pokédex.') + '</div>';
    var vis = dexVisible(); if (!vis.length) return '<div class="fn-empty">Nenhuma espécie com esse filtro.</div>';
    if (st.view === 'binder') return renderBinder(vis);
    if (st.view === 'table') return renderTable(vis);

    if (isFormasDexBinder(cur.binder)) {
      var fSecs = formasSections(vis);
      var isCardModeForm = getProgMode(st.set) === 'cards';
      return fSecs.map(function (s) {
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[s.title]);
        var got = 0, tot = s.items.length;
        s.items.forEach(function (x) { if (x.c && dexCardCollected(x.c)) got++; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(s.title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<span>' + got + '/' + tot + (isCardModeForm ? ' formas' : ' completas') + '</span>' +
          '<i></i>' +
          '</div>';
        var gridHtml = isCollapsed ? '' : '<div class="fn-grid">' + s.items.map(dexTile).join('') + '</div>';
        return headHtml + gridHtml;
      }).join('');
    }

    if (!isRegionalDexBinder(cur.binder)) {
      var secs = dexSections(vis);
      var isCardModeDex = getProgMode(st.set) === 'cards';
      return secs.map(function (s) {
        var isCollapsed = !!(st.collapsedSecs && st.collapsedSecs[s.title]);
        var got = 0, tot = s.items.length;
        s.items.forEach(function (x) { if (x.c && dexCardCollected(x.c)) got++; });
        var headHtml =
          '<div class="fn-sec' + (isCollapsed ? ' is-collapsed' : '') + '" role="button" tabindex="0" data-sec-toggle="' + esc(s.title) + '" aria-expanded="' + (!isCollapsed) + '">' +
          '<span class="fn-sec-ch" aria-hidden="true">' + (isCollapsed ? '▸' : '▾') + '</span>' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<span>' + got + '/' + tot + (isCardModeDex ? ' espécies' : ' completas') + '</span>' +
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
    var b = cur.binder, isForm = isFormasDexBinder(b), unitPl = isForm ? 'formas' : 'espécies';
    var t = cur.species.length, own = 0, empty = 0, gotSlots = 0, totSlots = 0;
    var bid = (b && b.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var isCardMode = getProgMode(st.set) === 'cards';

    cur.species.forEach(function (sp) {
      var c = cur.byDex[dexSlotKeyOf(sp)];
      if (!c) { empty++; return; }
      var sl = slotsOf(st.set, c), any = false;
      sl.forEach(function (s) {
        totSlots++;
        if (has(keyOf(st.set, c, s.ver))) {
          gotSlots++;
          any = true;
        }
      });
      if (any) own++;
    });

    var chosen = t - empty;
    var effectiveTotSlots = totSlots + empty;
    var pct = 0;
    if (isCardMode) {
      pct = t ? Math.round((own / t) * 100) : 0;
      if (own > 0 && pct === 0) pct = 1;
    } else {
      pct = effectiveTotSlots ? Math.round((gotSlots / effectiveTotSlots) * 100) : 0;
      if (gotSlots > 0 && pct === 0) pct = 1;
    }

    var done = t > 0 && own >= t;
    var rem = t - own;
    var name = b ? b.name.replace(/^[^\wÀ-ú(]+/, '') : 'Pokédex';
    var isVarMode = !isForm && getDexMode(st.set) === 'var';
    var modeToggleHtml = (b && !isForm)
      ? '<div class="fn-seg fn-seg-mini" role="group" aria-label="Exibir espécies">' +
          '<button type="button" data-dexmode="orig" class="' + (!isVarMode ? 'is-on' : '') + '">Originais</button>' +
          '<button type="button" data-dexmode="var" class="' + (isVarMode ? 'is-on' : '') + '">Variações</button>' +
        '</div>'
      : '';

    $('#fn-hero').innerHTML =
      '<div class="fn-hero-top">' +
        '<div>' +
          '<h1>' + esc(name) + '</h1>' +
          '<p class="fn-hero-sub">' + (isForm ? 'Pokédex de Formas · ' : isVarMode ? 'Pokédex (Originais + Variações) · ' : 'Pokédex · ') + t + ' ' + unitPl + ' · progresso isolado desta Pokédex</p>' +
        '</div>' +
        '<div class="fn-hero-right">' +
          '<div class="fn-pct">' + pct + '<small>%</small></div>' +
          modeToggleHtml +
        '</div>' +
      '</div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' +
        (b ? (
          '<span class="is-active-metric"><b>' + own + '</b>/' + t + ' ' + unitPl + '</span>' +
          '<span>Com carta escolhida <b>' + chosen + '</b></span>' +
          (empty ? '<span>Slots sem carta <b>' + empty + '</b></span>' : '') +
          (done ? '<span><b style="color:var(--teal)">Pokédex completa</b></span>' : '<span><b>' + rem + '</b> ' + unitPl + ' restantes</span>')
        ) : '<span>' + (loggedIn() || DEMO ? 'Carregando a sua Pokédex…' : 'Entre no MyDeck para carregar a sua Pokédex.') + '</span>') +
        condCountsHtml({ kind: 'dex', id: st.set, bid: bid, species: cur.species, byDex: cur.byDex }) +
      '</div>' +
      (b && !SHARE ? '<div class="fn-hero-links"><a href="#" data-act="cbedit">' + I('pencil', 14) + ' Editar fichário</a></div>' : '');

    $('#fn-setbtn-emoji').innerHTML = b ? bIco(b, 22, 'masterdex') : MD_ICO('pokedex', { size: 22 });
    $('#fn-setbtn-code').textContent = isForm ? 'Formas' : 'Pokédex';
    $('#fn-setbtn-name').textContent = name;
  }

  function dexTreeHtml() {
    var bs = dexBinders();
    var isOpen = openBlocks().indexOf('__dex') >= 0 || isDex(st.set);
    var isNat = function (b) { return !isRegionalDexBinder(b) && !isFormasDexBinder(b); };
    var natBinders = bs.filter(isNat);
    var formasBinders = bs.filter(isFormasDexBinder);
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

    var totalFormas = formasCatalog().length;
    if (formasBinders.length) {
      formasBinders.forEach(function (fb) {
        var pForm = dexProg(fb);
        var nmForm = fb.name.replace(/^[^\wÀ-ú(]+/, '') || 'Pokédex de Formas';
        var subForm = 'Formas · ' + (totalFormas || pForm.tot) + ' variações';
        rows.push('<button type="button" class="fn-set has-custom-color is-manual-color' + ('dex:' + fb.id === st.set ? ' is-cur' : '') + '"' + binderColors(fb) +
          ' data-pick="dex:' + esc(fb.id) + '" data-find="' + esc(normTxt(nmForm + ' formas mega alola galar hisui paldea gigantamax pokedex')) + '">' +
          '<span class="em">' + bIco(fb, 18, 'masterdex') + '</span>' +
          '<span class="tx"><b>' + esc(nmForm) + '</b><small>' + esc(subForm) + '</small>' +
          '<div class="mini"><i style="width:' + pForm.pct + '%"></i></div></span>' +
          '<span class="pc' + (pForm.pct ? '' : ' z') + '">' + pForm.pct + '%</span></button>');
      });
    }

    bs.filter(function (b) { return isRegionalDexBinder(b); }).forEach(function (b) {
      var rg = dexRange(b);
      var g = genRanges.filter(function (x) { return x.from === rg.from && x.to === rg.to; })[0];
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

    rows.push('<button type="button" class="fn-set" data-act="dexnew" data-find="nova pokedex regiao criar kanto johto hoenn sinnoh unova kalos alola galar paldea formas">' +
      '<span class="em">' + MD_ICO('plus', { size: 18 }) + '</span><span class="tx"><b>Nova Pokédex</b><small>Formas ou por região</small></span></button>');

    var countShown = natBinders.length + formasBinders.length + bs.filter(function (b) { return isRegionalDexBinder(b); }).length;

    return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="__dex">' +
      '<button type="button" class="fn-blk-h" data-blk="__dex" aria-expanded="' + isOpen + '">' +
      '<span class="ch">▸</span><span class="t">Pokédex</span>' +
      '<span class="n">' + countShown + '</span>' +
      '</button><div class="fn-blk-b">' + rows.join('') + '</div></section>';
  }

  function openDexNew() {
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para criar a sua Pokédex.'); return; }
    var have = dexBinders();
    var natList = have.filter(function (b) { return !isRegionalDexBinder(b) && !isFormasDexBinder(b); });
    var opts = [
      { k: 'nat', t: 'Master Set Nacional', s: '1025 espécies (+ variações alternáveis)', done: natList.length > 0, existing: natList[0] || null }
    ];
    (typeof POKEDEX_GEN_RANGES !== 'undefined' ? POKEDEX_GEN_RANGES : []).forEach(function (g) {
      var ex = have.filter(function (b) { return isRegionalDexBinder(b) && b.filter_config.dexFrom === g.from && b.filter_config.dexTo === g.to; })[0] || null;
      opts.push({ k: String(g.gen), t: g.label, s: (g.to - g.from + 1) + ' slots (#' + g.from + '–#' + g.to + ')', done: !!ex, existing: ex });
    });
    openSheet('<p class="fn-note">Cada slot começa com a arte do Pokémon. Você escolhe a carta que quer em cada um.</p><div class="fn-acts">' + opts.map(function (o) {
      var delBtn = o.existing
        ? '<button type="button" class="fn-ver" data-act="dexaskdelete" data-bid="' + esc(o.existing.id) + '" title="Excluir esta Pokédex">' + I('trash', 14) + ' Excluir</button>'
        : '';
      return '<div class="fn-dp-item' + (o.done ? ' is-on' : '') + '">' +
        '<button type="button" style="all:unset;cursor:pointer;display:flex;align-items:center;gap:10px;flex:1" data-act="dexcreate" data-kind="' + o.k + '"' + (o.done ? ' disabled' : '') + '>' +
        '<span class="em" style="width:30px;text-align:center">' + MD_ICO(o.k === 'formas' ? 'sparkles' : 'pokedex', { size: 20 }) + '</span>' +
        '<span class="tx"><b>' + esc(o.t) + '</b><small>' + (o.done ? 'Você já tem esta Pokédex' : esc(o.s)) + '</small></span>' +
        '</button>' + delBtn + '</div>';
    }).join('') + '</div>', 'Criar Pokédex');
  }
  async function dexCreate(kind) {
    var payload;
    if (kind === 'nat') payload = { name: '🌐 Master Set Nacional (1025)', emoji: '🌐', layout: 3, filter_config: { type: 'masterdex' }, card_ids: [], cover_color: '#118ab2' };
    else if (kind === 'formas') {
      if (!formasCatalog().length) { toast('Catálogo de formas ainda carregando. Tente de novo em instantes.'); return; }
      payload = { name: '✨ Pokédex de Formas', emoji: '✨', layout: 3, filter_config: { type: 'formasdex' }, card_ids: [], cover_color: '#9b5de5' };
    } else {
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
      note: 'As suas coleções normais e as cartas escolhidas nos slots não serão apagadas.',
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

  function dexCands(d, formId) {
    var list = (dexIndex()[d] || []).slice();
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var rank = function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }),
          own = slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, formId); });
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
  function formCardScore(c, sp) {
    if (!sp || !sp.formId) return 0;
    var hay = normTxt((c.name || '') + ' ' + (c.nameEn || ''));
    var kws = Array.isArray(sp.keywords) ? sp.keywords : [];
    return kws.some(function (k) { return hay.indexOf(normTxt(k)) >= 0; }) ? 1 : 0;
  }
  function openDexPicker(d, formId) {
    if (!cur.binder) return;
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para escolher cartas.'); return; }
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var sp = cur.species.filter(function (x) {
      return formId ? String(x.formId || '') === String(formId) : (!x.formId && Number(x.dex) === Number(d));
    })[0] || { dex: d, formId: formId || null, _slotKey: formId ? String(formId) : String(d), name: '#' + d };
    var resolvedFormId = sp.formId || formId || null;
    var list = dexCands(d, resolvedFormId);
    if (resolvedFormId) {
      var formOnly = list.filter(function (x) { return formCardScore(x.c, sp) > 0; });
      if (formOnly.length) list = formOnly;
      list.sort(function (a, b) {
        var sa = formCardScore(a.c, sp), sb = formCardScore(b.c, sp);
        if (sa !== sb) return sb - sa;
        return 0;
      });
    }
    picker = { dex: d, formId: resolvedFormId, sp: sp, list: list, name: sp.name, sort: resolvedFormId ? 'form' : 'price-asc', own: false };
    var sortOpts = (formId ? '<option value="form">Mais relevante (forma)</option>' : '') +
      '<option value="price-asc">Menor preço</option><option value="price-desc">Maior preço</option><option value="set">Coleção</option><option value="num">Número</option>';
    openSheet('<p class="fn-dp-sub" id="fn-dp-count"></p>' +
      '<div class="fn-dp-bar"><input id="fn-dp-q" type="search" placeholder="Buscar: sv3 125, obf 125, ex…" autocomplete="off" enterkeyhint="search" aria-label="Buscar nesta espécie">' +
      '<select id="fn-dp-sort" aria-label="Ordenar">' + sortOpts + '</select>' +
      '<label class="fn-dp-own"><input type="checkbox" id="fn-dp-own">Só as que tenho</label></div>' +
      '<div class="fn-dp" id="fn-dp"></div><div class="fn-dp-foot" id="fn-dp-foot"></div>', '#' + d + ' ' + sp.name, function (ov) { var sh = ov.querySelector('.fn-sheet'); if (sh) sh.classList.add('fn-sheet-wide'); });
    renderDexPicker('');
  }
  function renderDexPicker(q) {
    var box = $('#fn-dp'); if (!box || !picker) return;
    var bid = (cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared';
    var parsed = parseCardNumberQuery(q);
    var cur0 = cur.byDex[dexSlotKeyOf(picker.sp)];
    var order = {}; SET_CATALOG.forEach(function (x, i) { order[x.id] = i; });
    var rows = picker.list.map(function (x) {
      var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
      return {
        x: x,
        c: c,
        fScore: formCardScore(x.c, picker.sp),
        own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, picker.formId); }),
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
      if (picker.sort === 'form') return (b.fScore - a.fScore) || ((pr(a) == null ? 1e12 : pr(a)) - (pr(b) == null ? 1e12 : pr(b))) || ord(a) - ord(b);
      if (picker.sort === 'price-desc') return (pr(b) == null ? -1 : pr(b)) - (pr(a) == null ? -1 : pr(a));
      if (picker.sort === 'set') return ord(a) - ord(b) || num(a) - num(b);
      if (picker.sort === 'num') return num(a) - num(b) || ord(a) - ord(b);
      return (pr(a) == null ? 1e12 : pr(a)) - (pr(b) == null ? 1e12 : pr(b)) || ord(a) - ord(b);
    });
    var cnt = $('#fn-dp-count');
    if (cnt) cnt.textContent = (items.length === picker.list.length ? picker.list.length + ' carta(s) desta espécie em todas as coleções do site.' : items.length + ' de ' + picker.list.length + ' carta(s) com esse filtro.') + ' Toque na carta para escolher qual ocupa o slot.';
    var html = '';
    if (!items.length) html += '<div class="fn-empty">' + (picker.list.length ? 'Nenhuma carta com essa busca. Tente só o código da coleção (ex: <b>sv3</b>) ou só o número.' : 'Ainda não há carta cadastrada dessa espécie.') + '</div>';
    var fAttr = picker.formId ? ' data-dexform="' + esc(picker.formId) + '"' : '';
    html += items.slice(0, 120).map(function (r) {
      var x = r.x, c = r.c, on = cur0 && cur0._set === x.set && String(cur0.n) === String(x.c.n);
      var im = ''; try { var raw = imgRaw(null, '', c); im = typeof imgMedium === 'function' ? imgMedium(raw) : raw; } catch (e) { im = imgSrc(null, '', c); }
      return '<button type="button" class="fn-dp-item' + (on ? ' is-on' : '') + '" data-act="dexchoose" data-dex="' + picker.dex + '"' + fAttr + ' data-dset="' + esc(x.set) + '" data-dn="' + esc(x.c.n) + '" title="' + esc(i18n(c, '').name) + ' — ' + esc(x.set.toUpperCase()) + ' ' + esc(cardNumFmt(c)) + '">' +
        '<span class="im"><img loading="lazy" decoding="async" alt="' + esc(i18n(c, '').name) + '" src="' + esc(im) + '">' + (on || r.own ? '<span class="bdg">' + (on ? '<em class="cur">atual</em>' : '') + (r.own ? '<em class="own">tenho</em>' : '') + '</span>' : '') + '</span>' +
        '<span class="tx"><b>' + esc(i18n(c, '').name) + '</b><small>' + esc(setLabelOf(x.set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(c)) + '</small><small>' + esc(rareLabel(x.c.rare)) + '</small></span><span class="pr">' + esc(priceFmt(c, '')) + '</span></button>';
    }).join('');
    if (items.length > 120) html += '<div class="fn-empty">Mostrando 120 de ' + items.length + '. Refine a busca.</div>';
    box.innerHTML = html;
    var foot = $('#fn-dp-foot');
    if (foot) foot.innerHTML = cur0 ? '<button type="button" class="fn-dp-clear" data-act="dexclear" data-dex="' + picker.dex + '"' + fAttr + '>' + I('trash', 14) + ' deixar este slot vazio (volta para a imagem padrão)</button>' : '';
  }
  var dexBusy = false;
  async function dexAssign(d, set, n, formId) {
    var b = cur.binder; if (!b || dexBusy) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    dexBusy = true;
    try {
      var targetSlotKey = formId ? String(formId) : String(d);
      var ids = (b.card_ids || []).filter(function (r) {
        var rSlotKey = r.formId ? String(r.formId) : String(r.dex);
        return rSlotKey !== targetSlotKey;
      });
      if (set) {
        var entry = { set: set, n: n, dex: d };
        if (formId) entry.formId = String(formId);
        ids.push(entry);
      }
      var nb = Object.assign({}, b, { card_ids: ids });
      if (!DEMO) {
        var saved = await saveCustomBinder(nb);
        if (!saved) { toast('Não foi possível salvar. Tente de novo.'); return; }
        var i = (customBinders || []).findIndex(function (x) { return x.id === b.id; }); if (i >= 0) customBinders[i] = nb;
      } else demoBinders[0] = nb;
      closeSheet(); picker = null; dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide();
      toast(set ? 'Carta do slot atualizada.' : 'Slot sem carta.');
    } finally { dexBusy = false; }
  }
  function dexListText() {
    var b = cur.binder, vis = dexVisible(), got = 0, isForm = isFormasDexBinder(b);
    var rows = vis.map(function (x) {
      var own = dexOwned(x.c); if (own) got++;
      return (own ? '✅' : '❌') + ' *' + x.sp.dex + '* ' + x.sp.name + (x.c ? ' — ' + i18n(x.c, st.set).name + ' _(' + setLabelOf(x.c._set).split('—')[0].trim() + ' ' + cardNumFmt(x.c) + ')_' : '');
    });
    return '🎩✨ *' + (b ? b.name : 'Pokédex') + '* ✨🎩\n' + filterLabel() + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 ' + (isForm ? 'Formas' : 'Espécies') + ': *' + got + '/' + vis.length + '*';
  }
  function dexShareRefs() {
    var isForm = isFormasDexBinder(cur.binder);
    var isVar = !isForm && getDexMode(st.set) === 'var';
    var byDex = {};
    (cur.binder.card_ids || []).forEach(function (r) {
      if (!isForm && !isVar && r.formId) return;
      var k = r.formId ? String(r.formId) : String(r.dex);
      byDex[k] = r;
    });
    var rg = dexRange(cur.binder);
    var list = cur.species.map(function (sp) {
      var k = sp.formId ? String(sp.formId) : String(sp.dex);
      var r = byDex[k];
      if (r) {
        var outRef = { set: r.set, n: r.n, dex: sp.dex };
        if (sp.formId) outRef.formId = sp.formId;
        return outRef;
      }
      var emptyRef = { dex: sp.dex, name: sp.name, empty: true };
      if (sp.formId) emptyRef.formId = sp.formId;
      return emptyRef;
    });
    list.push({ _dex_meta: true, dexFrom: rg.from, dexTo: rg.to, formas: isForm, dexMode: isVar ? 'var' : 'orig' });
    return list;
  }

  // ── Personalizados e Favoritos ──────────────────────────
  var demoCb = null, demoSeq = 0, cbBusy = false, cbAllIdx = null;
  function isCb(id) { return /^cb:/.test(String(id)); }
  function cbType(b) { return (b && b.filter_config && b.filter_config.type) || ''; }
  function cbIsFav(b) { return !!(b && b.filter_config && b.filter_config.favorites === true && (DEMO || !b.user_id || !loggedIn() || b.user_id === uid())); }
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
  // 18/12/2026: fichário de outra pessoa em que eu coopero (não fui eu que criei) → sub-aba "Cooperando"
  function isCoopOther(b) { return !!(b && !DEMO && !SHARE && b.user_id && typeof uid === 'function' && uid() && b.user_id !== uid()); }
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
  }  async function cbSave(p) {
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
    // fichário com organização própria abre nela (uma vez; depois vale o que escolher em "Ordenar")
    if (savedOrder() && st.autoOrder !== st.set) { st.sort = 'custom'; st.autoOrder = st.set; }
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
  // ── organização personalizada (modo foco dos fichários personalizados) ──
  // A ordem fica em filter_config.custom_order: uma chave por bolso (carta + versão).
  var orderMemory = {};   // ordem ainda não confirmada no banco (null = restaurar)
  var orderQueues = {};
  var orderPicked = null; // carta escolhida com um toque, à espera do destino
  var orderKeys = [];     // ordem dos bolsos como está na tela
  var orderDrag = null;

  function canOrganize() { return !SHARE && isCb(st.set) && !!cur.binder; }
  function slotOrderKey(c, ver) { return String(ck(c)) + '|' + ver; }
  function savedOrder() {
    if (!canOrganize()) return null;
    var bid = String(cur.binder.id);
    var o = (bid in orderMemory) ? orderMemory[bid] : (cur.binder.filter_config || {}).custom_order;
    return Array.isArray(o) && o.length ? o : null;
  }
  function orderRank() {
    var rank = {};
    (savedOrder() || []).forEach(function (k, i) { rank[k] = i; });
    return function (k) { return k in rank ? rank[k] : 1e9; }; // carta nova vai para o fim
  }
  function orderBusy() {
    return Object.keys(orderQueues).some(function (k) { return orderQueues[k].inFlight || orderQueues[k].dirty; });
  }
  function applyOrderLocal(bid, order) {
    var latest = anyCustomBinderById(bid) || cur.binder;
    if (!latest) return;
    var cfg = Object.assign({}, latest.filter_config || {});
    if (order) cfg.custom_order = order; else delete cfg.custom_order;
    var nb = Object.assign({}, latest, { filter_config: cfg });
    var list = DEMO ? demoCb : (typeof customBinders !== 'undefined' ? customBinders : null);
    var i = (list || []).findIndex(function (x) { return String(x.id) === bid; });
    if (i >= 0) list[i] = nb;
    if (cur.binder && String(cur.binder.id) === bid) cur.binder = nb;
  }
  // Lê o filter_config atual e troca só a ordem, para não apagar o que mudou em outro aparelho.
  async function persistOrder(bid, order) {
    if (DEMO) return true;
    if (!loggedIn()) return false;
    for (var tryN = 0; tryN < 3; tryN++) {
      var r = await sbClient.from('custom_binders').select('filter_config,updated_at').eq('id', bid).limit(1);
      if (r.error || !r.data || !r.data[0]) return false;
      var cfg = Object.assign({}, r.data[0].filter_config || {});
      if (order) cfg.custom_order = order; else delete cfg.custom_order;
      var nowAt = new Date().toISOString();
      var w = await sbClient.from('custom_binders').update({ filter_config: cfg, updated_at: nowAt })
        .eq('id', bid).eq('updated_at', r.data[0].updated_at).select('id');
      if (w.error) return false;
      if (w.data && w.data.length) { var lb = anyCustomBinderById(bid); if (lb) lb.updated_at = nowAt; return true; }
      // alguém gravou entre a leitura e a gravação: lê de novo
    }
    return false;
  }
  async function flushOrder(bid) {
    var q = orderQueues[bid];
    if (!q || q.inFlight) return;
    // espera as marcações em andamento, que gravam na mesma coluna
    var m = manualSaveQueues[bid];
    if (m && (m.inFlight || m.dirty)) { setTimeout(function () { flushOrder(bid); }, 300); return; }
    q.inFlight = true; q.dirty = false;
    var order = orderMemory[bid], ok = false;
    try { ok = await persistOrder(bid, order); } catch (e) { console.error('[ordem]', e); }
    q.inFlight = false; lastManualSaveTs = Date.now();
    if (q.dirty) { flushOrder(bid); return; }
    if (ok) { applyOrderLocal(bid, order); delete orderMemory[bid]; return; }
    delete orderMemory[bid];
    toast('Não foi possível salvar a ordem. Tente de novo.');
    renderControls(); renderBody();
  }
  function setOrder(order) {
    var bid = String(cur.binder.id);
    orderMemory[bid] = order;
    var q = orderQueues[bid] || (orderQueues[bid] = { inFlight: false, dirty: false });
    q.dirty = true;
    flushOrder(bid);
  }
  // Troca duas cartas de bolso; soltar num bolso vazio leva a carta para o fim.
  function moveSlot(from, to) {
    var keys = orderKeys.slice(), a = keys.indexOf(from);
    if (a < 0 || from === to) return;
    if (to == null) { keys.splice(a, 1); keys.push(from); }
    else {
      var b = keys.indexOf(to);
      if (b < 0) return;
      keys[a] = to; keys[b] = from;
    }
    var rest = (savedOrder() || []).filter(function (k) { return keys.indexOf(k) < 0; }); // cartas que ainda não carregaram
    st.sort = 'custom'; st.autoOrder = st.set;
    setOrder(keys.concat(rest));
    renderControls(); renderBody();
  }
  function tapSlot(key) {
    if (orderPicked == null) { if (key != null) { orderPicked = key; renderBody(); } return; }
    var from = orderPicked; orderPicked = null;
    if (from === key) renderBody(); else moveSlot(from, key);
  }
  function setOrganize(on) {
    st.organize = on && canOrganize();
    orderPicked = null; endOrderDrag();
    if (st.organize) {
      // organizar sempre com o fichário inteiro, sem filtros
      st.q = ''; st.status = 'all'; st.cond = ''; st.artist = ''; st.origin = ''; $('#fn-q').value = '';
      if (savedOrder()) st.sort = 'custom';
      toast('Arraste uma carta até outra para trocar de lugar, ou toque nas duas.');
    }
    renderControls(); renderBody();
  }
  function resetOrder() {
    if (!savedOrder() || !confirm('Apagar a organização personalizada deste fichário?')) return;
    orderPicked = null; st.sort = 'num';
    setOrder(null);
    renderControls(); renderBody();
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
      var el = e.target.closest('[data-ok],[data-oend]');
      if (!el) return;
      if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      endOrderDrag();
      orderDrag = { id: e.pointerId, key: el.dataset.ok != null ? el.dataset.ok : null, x: e.clientX, y: e.clientY, img: el.querySelector('img'), ghost: null, over: null };
    });
    document.addEventListener('pointermove', function (e) {
      var d = orderDrag;
      if (!d || e.pointerId !== d.id || d.key == null) return;
      if (!d.ghost) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 8) return;
        d.ghost = document.createElement('img');
        d.ghost.className = 'fn-ghost'; d.ghost.alt = '';
        d.ghost.src = d.img.src; d.ghost.style.width = d.img.offsetWidth + 'px';
        document.body.appendChild(d.ghost);
      }
      e.preventDefault();
      d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
      var t = orderTarget(e), nav = t && t.dataset.bnav != null && !t.disabled ? t.dataset.bnav : null;
      if (nav !== d.over) { // segurar sobre Anterior/Próxima vira a página
        clearTimeout(d.flipT); d.over = nav;
        if (nav != null) d.flipT = setTimeout(function flip() {
          var b = $('[data-bnav="' + nav + '"]', $('#fn-body'));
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
      if (dragged) { orderPicked = null; moveSlot(d.key, to); }
      else tapSlot(to);
    });
    document.addEventListener('pointercancel', endOrderDrag);
    document.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      if (e.target.closest('[data-organize]')) { setOrganize(!st.organize); return; }
      if (e.target.closest('[data-order-reset]')) { resetOrder(); return; }
      // teclado (Enter/Espaço): o toque e o mouse já são tratados pelos eventos de ponteiro
      var el = st.organize && e.detail === 0 && e.target.closest('[data-ok],[data-oend]');
      if (el) tapSlot(el.dataset.ok != null ? el.dataset.ok : null);
    });
  }

 function cbProg(b) {
    var mode = getProgMode('cb:' + b.id);
    var key = 'cb:' + b.id + ':' + mode; if (progCache[key] !== undefined) return progCache[key];
    var r = cbResolve(b), tot = 0, got = 0, cardsAny = 0;
    var scopeId = isManualStandaloneBinder(b) ? ('cb:' + b.id) : '', A = newVal(!!scopeId);
    r.cards.forEach(function (c) {
      var any = false;
      slotsOf('', c).forEach(function (s) {
        tot++;
        var k = keyOf(scopeId, c, s.ver);
        if (has(k)) { got++; any = true; valAdd(A, c, s, k, true, scopeId ? manualEntryByKey(b, k) : (typeof collectedQty !== 'undefined' ? collectedQty.get(k) : null)); }
        else valAdd(A, c, s, k, false);
      });
      if (any) cardsAny++;
    });
    var num = mode === 'cards' ? cardsAny : got;
    var den = mode === 'cards' ? r.cards.length : tot;
  var out = { got: got, tot: tot, cards: r.cards.length, cardsAny: cardsAny, pct: den ? Math.round(num / den * 100) : 0 };
  if (r.pending) return out;
  recordProg('cb', b, mode === 'cards' ? cardsAny : got, mode === 'cards' ? r.cards.length : tot, out.pct, r.cards.length, A);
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
    function cbRow(b) {
      var p = cbProg(b), nm = plainName(b.name) || 'Sem nome';
      var isManual = cbType(b) === 'manual';
      return '<button type="button" class="fn-set has-custom-color' + (isManual ? ' is-manual-color' : '') + ('cb:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) + ' data-pick="cb:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' ' + cbKind(b))) + '">' +
        '<span class="em">' + bIco(b, 18) + '</span>' +
        '<span class="tx"><b>' + esc(nm) + '</b><small>' + p.cards + ' carta' + (p.cards === 1 ? '' : 's') + (cbIsFav(b) ? ' · favoritas' : '') + coopTagC(b) + '</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span>' +
        '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>';
    }
    var mineCb = bs.filter(function (b) { return !isCoopOther(b); }), coopCb = bs.filter(isCoopOther);
    var minePk = pks.filter(function (b) { return !isCoopOther(b); }), coopPk = pks.filter(isCoopOther);
    function pkRow(b) {
      var p = pkProg(b), nm = plainName(b.name) || 'Sem nome';
      return '<button type="button" class="fn-set has-custom-color is-manual-color' + ('pk:' + b.id === st.set ? ' is-cur' : '') + '"' + binderColors(b) + ' data-pick="pk:' + esc(b.id) + '" data-find="' + esc(normTxt(nm + ' pokemon fichario')) + '">' +
        '<span class="em">' + pkIco(b, 18) + '</span>' +
        '<span class="tx"><b>' + esc(nm) + '</b><small>' + p.filled + ' carta' + (p.filled === 1 ? '' : 's') + ' · Pokémon</small>' +
        '<div class="mini"><i style="width:' + p.pct + '%"></i></div></span>' +
        '<span class="pc' + (p.pct ? '' : ' z') + '">' + p.pct + '%</span></button>';
    }
    var hasCoop = coopCb.length + coopPk.length > 0;
    var ord = homeGeraisSorted(), rowOf = function (it) { return it.kind === 'pk' ? pkRow(it.b) : cbRow(it.b); };
    var mineRows = ord.filter(function (it) { return !isCoopOther(it.b); }).map(rowOf).join('');
    var coopRows = ord.filter(function (it) { return isCoopOther(it.b); }).map(rowOf).join('');
    var rows = (hasCoop ? '<div class="fn-tree-sub">Meus</div>' : '') + mineRows;
    rows += '<button type="button" class="fn-set" data-act="cbnew" data-find="novo fichario personalizado criar"><span class="em">' + MD_ICO('plus', { size: 18 }) + '</span><span class="tx"><b>Novo fichário</b><small>Escolher cartas</small></span></button>';
    if (hasCoop) rows += '<div class="fn-tree-sub">Cooperando</div>' + coopRows;
    var totCount = bs.length + pks.length;
    return '<section class="fn-blk' + (isOpen ? ' is-open' : '') + '" data-blk-id="__cb">' +
      '<button type="button" class="fn-blk-h" data-blk="__cb" aria-expanded="' + isOpen + '">' +
      '<span class="ch">▸</span><span class="t">Personalizados</span>' +
      '<span class="n">' + totCount + '</span>' +
      '</button><div class="fn-blk-b">' + rows + '</div></section>';
  }

  function artTreeHtml() {
    var bs = sortHomeBinders(artBinders(), st.homeSort, function (b) { return cbProg(b).cards; }, function (b) { return cbProg(b).pct; }, false);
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
    var nm = plainName(b.name) || 'Sem nome', nsets = new Set((cur.cards || []).map(function (c) { return setKey(sidOf(st.set, c)); })).size, manual = cbType(b) === 'manual', isArtistBinder = cbType(b) === 'artist';
    $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1><span class="h-ico">' + bIco(b, 26) + '</span>' + esc(nm) + '</h1><p class="fn-hero-sub">' + esc(cbKind(b)) + coopHeroC(b) + ' · ' + t.cards + ' carta' + (t.cards === 1 ? '' : 's') + (nsets > 1 ? ' de ' + nsets + ' coleções' : '') + '</p></div>' +
      '<div class="fn-hero-right"><div class="fn-pct">' + pct + '<small>%</small></div>' +
      '<div class="fn-seg fn-seg-mini" role="group" aria-label="Base do progresso">' +
      '<button type="button" data-progmode="slots" class="' + (!isCardMode ? 'is-on' : '') + '">Slots</button>' +
      '<button type="button" data-progmode="cards" class="' + (isCardMode ? 'is-on' : '') + '">Cartas</button>' +
      '</div></div></div>' +
      '<div class="fn-progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct + '%"></i></div>' +
      '<div class="fn-stats">' + (t.slots ? '<span' + (!isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.got + '</b>/' + t.slots + ' slots</span><span' + (isCardMode ? ' class="is-active-metric"' : '') + '><b>' + t.cardsAny + '</b>/' + t.cards + ' cartas</span>' + ((isCardMode ? t.cardsAny >= t.cards : t.got >= t.slots) ? '<span><b style="color:var(--teal)">Fichário completo</b></span>' : '<span><b>' + (isCardMode ? (t.cards - t.cardsAny) + '</b> cartas restantes' : (t.slots - t.got) + '</b> slots restantes') + '</span>')
        : '<span>' + (manual ? (cur.pending ? 'Carregando as cartas…' : 'Este fichário ainda não tem cartas. Use “Adicionar cartas” ou o botão “Guardar em fichário” de qualquer carta.') : 'Nenhuma carta nas suas coleções ativas para esta sugestão.') + '</span>') + condCountsHtml({ kind: 'set', id: st.set, cards: cur.cards }) + '</div>' +
(!SHARE ? '<div class="fn-hero-links">' + (manual ? (t.cards > 0 ? '<a href="#" data-act="cbadd">' + I('pencil', 14) + ' Editar cartas</a>' : '<a href="#" data-act="cbadd">' + I('plus', 14) + ' Adicionar cartas</a>') : '') + '<a href="#" data-act="cbedit">' + I('settings', 14) + ' Editar fichário</a>' + (manual && !DEMO ? '<a href="#" data-act="coop">' + I('share', 14) + (coopC[b.id] ? ' Pessoas (' + coopC[b.id].people + ')' : ' Cooperar') + '</a>' : '') + '</div>' : '');    $('#fn-setbtn-emoji').innerHTML = bIco(b, 22); $('#fn-setbtn-code').textContent = cbIsFav(b) ? 'Favoritos' : isArtistBinder ? 'Artista' : 'Personalizado'; $('#fn-setbtn-name').textContent = nm;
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
    var raw = b.created_at || b.updated_at || b.createdAt || (b.filter_config && b.filter_config.created_at);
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

  // 24/12/2026: a mesma ordem da tela inicial (seletor “Ordenar”) vale para o menu lateral
  function homeGeraisSorted() {
    var geraisItems = [];
    cbOnlyBinders().forEach(function (b) {
      var p = cbProg(b);
      geraisItems.push({ kind: 'cb', b: b, p: p, count: p.cards, pct: p.pct });
    });
    pkBinders().forEach(function (b) {
      var p = pkProg(b);
      geraisItems.push({ kind: 'pk', b: b, p: p, count: p.filled, pct: p.pct });
    });

    return geraisItems.slice().sort(function (ia, ib) {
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
  }

  function renderHome() {
    var out = '';
    if (!SHARE && !loggedIn() && !DEMO) return '<div class="fn-empty">Entre no MyDeck para ver e montar os seus fichários. <a href="./">Entrar</a></div>';

    // 1. Sub-aba Gerais (mistura fichários personalizados + fichários de Pokémon e ordena juntos)
    var sortedGerais = homeGeraisSorted();

    // "Meus": os que eu criei. "Cooperando": os de outras pessoas em que eu coopero.
    var geraisTiles = '', coopTiles = '', fav = favBinder(), geraisCount = 0, coopCount = 0;
    function tileOf(it) {
      var b = it.b, p = it.p, nm = plainName(b.name) || 'Sem nome';
      return it.kind === 'pk'
        ? homeTile('pk:' + b.id, pkIco(b, 24), nm, p.filled + ' carta' + (p.filled === 1 ? '' : 's') + ' · Pokémon', p.pct, b)
        : homeTile('cb:' + b.id, bIco(b, 24), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · ' + cbKind(b) + coopTagC(b), p.pct, b);
    }
    sortedGerais.forEach(function (it) {
      if (isCoopOther(it.b)) { coopTiles += tileOf(it); coopCount++; }
      else { geraisTiles += tileOf(it); geraisCount++; }
    });
    if (!fav) {
      geraisTiles += '<div class="fn-hcard is-hint"><span class="em">' + I('star', 24) + '</span><span class="tx"><b>Favoritos</b><small>Abra uma carta e toque em “Favoritar”: o fichário Favoritos aparece aqui.</small></span></div>';
    }

    // 2. Sub-aba Pokédex
    var dexTiles = '', dexList = sortHomeBinders(
      dexBinders().filter(function (b) { return !isCoopOther(b); }),
      st.homeSort,
      function (b) { return dexProg(b).filled; },
      function (b) { return dexProg(b).pct; },
      false
    );
    dexList.forEach(function (b) {
      var p = dexProg(b), nm = b.name.replace(/^[^\wÀ-ú(]+/, '');
      var isCardDex = getProgMode('dex:' + b.id) === 'cards';
      var subDex = isCardDex
        ? ('Pokédex · ' + p.got + '/' + p.tot + ' espécies')
        : ('Pokédex · ' + p.gotSlots + '/' + p.totSlots + ' slots');
      dexTiles += homeTile('dex:' + b.id, bIco(b, 24, 'masterdex'), nm, subDex, p.pct, b);
    });

    // 3. Sub-aba Artistas
    var artTiles = '', artList = sortHomeBinders(
      artBinders().filter(function (b) { return !isCoopOther(b); }),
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
        '<select id="fn-home-sort" aria-label="Ordenar fichários" style="background:var(--surface);color:var(--text);border:1px solid var(--border, rgba(255,255,255,.12));border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer">' +
          sortOpts.map(function (o) {
            return '<option value="' + o.v + '"' + (st.homeSort === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
          }).join('') +
        '</select>' +
      '</label>' +
    '</div>';

    dexBinders().concat(artBinders()).filter(isCoopOther).forEach(function (b) {
      var isDex = dexBinders().indexOf(b) >= 0, p = isDex ? dexProg(b) : cbProg(b), nm = plainName(b.name) || 'Sem nome';
      coopTiles += isDex ? homeTile('dex:' + b.id, bIco(b, 24, 'masterdex'), nm, 'Pokédex · ' + p.got + '/' + p.tot + ' espécies' + coopTagC(b), p.pct, b)
                         : homeTile('cb:' + b.id, bIco(b, 24, 'artist'), nm, p.cards + ' carta' + (p.cards === 1 ? '' : 's') + ' · Artista' + coopTagC(b), p.pct, b);
      coopCount++;
    });
    out += homeSubSection('__home_gerais', 'Meus', geraisTiles, geraisCount);
    if (coopCount) out += homeSubSection('__home_coop', 'Cooperando', coopTiles, coopCount);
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
openSheet('<p class="fn-note">' + esc(i18n(c, st.set).name) + ' · ' + esc(cardNumFmt(c, st.set)) + '</p><div class="fn-dp">' + rows + '</div>', 'Guardar em fichário');  }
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
        (cbType(b) === 'manual' && isCb(st.set) && !SHARE && cbMergeSources(b).length ? '<button type="button" class="fn-btn is-alt" data-act="cbmerge">' + I('layers', 14) + ' Mesclar com outro fichário</button>' : '') +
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
    if (!DEMO && b.user_id && b.user_id !== uid()) { coopCurC = b; coopLeaveC(); return; }
    openDeleteConfirm({
      title: 'Excluir fichário',
      name: plainName(b.name) || 'Sem nome',
      kind: isDex(st.set) ? 'Pokédex' : (isPk(st.set) ? 'Fichário de Pokémon' : cbKind(b)),
      note: 'As suas marcações de cartas na coleção não serão apagadas, apenas este fichário.' + (coopC[b.id] ? ' Ele some também para as outras pessoas do fichário cooperativo.' : ''),
      confirmAct: 'cbdelete'
    });
  }
  async function cbDelete() {
    var b = cur.binder; if (!b || cbBusy) return;
    if (!DEMO && b.user_id && b.user_id !== uid()) return;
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

  // ── mesclar fichários personalizados (29/12/2026) ──
  // Traz para o fichário aberto (destino) as cartas e marcações de outro fichário personalizado (origem).
  // Carta que já está no destino não ganha outro bolso; marcações iguais somam (ou ficam as do destino).
  // A gravação é uma única operação no banco (cb_merge_apply): nada fica pela metade.
  function cbMergeSources(b) {
    return cbOnlyBinders().filter(function (x) { return x && String(x.id) !== String(b.id) && cbType(x) === 'manual'; });
  }
  function openCbMerge() {
    var b = cur.binder; if (!b || cbType(b) !== 'manual') return;
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    if (!DEMO && !loggedIn()) { toast('Entre no MyDeck para mesclar fichários.'); return; }
    var list = cbMergeSources(b);
    if (!list.length) { toast('Você não tem outro fichário personalizado para juntar a este.'); return; }
    var opts = list.map(function (x) {
      var n = Array.isArray(x.card_ids) ? x.card_ids.length : 0;
      return '<option value="' + esc(x.id) + '">' + esc(plainName(x.name) || 'Sem nome') + ' — ' + n + ' carta' + (n === 1 ? '' : 's') + (isCoopOther(x) ? ' (cooperativo)' : '') + '</option>';
    }).join('');
    openSheet(
      '<div class="fn-form fn-merge">' +
        '<p class="fn-note">As cartas do fichário escolhido entram em <b>' + esc(plainName(b.name) || 'este fichário') + '</b>, com as marcações (quantidade, qualidade, origem). Cartas que já estão aqui não são repetidas.</p>' +
        '<label>Juntar as cartas de<select id="fn-merge-src">' + opts + '</select></label>' +
        '<fieldset class="fn-merge-mode"><legend>Carta marcada nos dois fichários</legend>' +
          '<label><input type="radio" name="fn-merge-mode" value="sum" checked> Somar as cópias</label>' +
          '<label><input type="radio" name="fn-merge-mode" value="keep"> Manter a marcação deste fichário</label>' +
        '</fieldset>' +
        '<label class="fn-merge-del" id="fn-merge-del-w"><input type="checkbox" id="fn-merge-del"> <span>Excluir o fichário de origem depois de juntar</span></label>' +
        '<p class="fn-note" id="fn-merge-info"></p>' +
        '<button type="button" class="fn-btn" data-act="cbmergego">Juntar neste fichário</button>' +
      '</div>',
      'Mesclar fichários',
      function (ov) {
        var sh0 = ov.querySelector('.fn-sheet'); if (sh0) sh0.classList.add('is-merge');
        var sel = ov.querySelector('#fn-merge-src');
        // "Voltar" da confirmação: reabre com o que já tinha sido escolhido
        var pend = (typeof mergePending !== 'undefined' && mergePending && String(mergePending.tid) === String(b.id)) ? mergePending : null;
        if (pend) {
          if (sel.querySelector('option[value="' + String(pend.sid).replace(/"/g, '') + '"]')) sel.value = String(pend.sid);
          var rk = ov.querySelector('input[name="fn-merge-mode"][value="' + (pend.mode === 'keep' ? 'keep' : 'sum') + '"]'); if (rk) rk.checked = true;
        }
        var upd = function () {
          var src = cbById(sel.value); var can = !!src && !isCoopOther(src) && !cbIsFav(src);
          var w = ov.querySelector('#fn-merge-del-w'), cb = ov.querySelector('#fn-merge-del');
          w.hidden = !can; if (!can) cb.checked = false;
          var info = ov.querySelector('#fn-merge-info');
          info.textContent = !src ? '' : isCoopOther(src) ? 'Esse fichário é de outra pessoa: as cartas são copiadas e ele continua como está.' : cbIsFav(src) ? 'Favoritos continua existindo depois de juntar.' : '';
        };
        sel.addEventListener('change', upd); upd();
        if (pend && pend.del && !ov.querySelector('#fn-merge-del-w').hidden) ov.querySelector('#fn-merge-del').checked = true;
      }
    );
  }
  function mergeOwnedEntry(tE, sE, mode) {
    if (!tE) return sE;
    if (mode !== 'sum') return tE;
    var tq = Math.max(1, Number(tE.qty) || 1), sq = Math.max(1, Number(sE.qty) || 1);
    var tm = parseOriginsMeta(tE.origins), sm = parseOriginsMeta(sE.origins);
    var sLots = sm.lots.reduce(function (a, l) { return a + (Number(l.qty) || 0); }, 0);
    var lots = tm.lots.concat(sm.lots);
    // as cópias "soltas" da origem viram um lote, para não perder a qualidade/graduação/variação delas
    var sBase = Math.max(0, sq - sLots);
    if (sBase > 0) lots.push({ qty: sBase, cond: sm.cond, grade: sm.grade, variant: sm.variant, origins: sm.plain });
    return Object.assign({}, tE, { qty: tq + sq, origins: buildOriginsMeta(tm.plain, tm.cond, lots, tm) });
  }
  function cbMergePlan(t, s, mode) {
    var tIds = Array.isArray(t.card_ids) ? t.card_ids : [], sIds = Array.isArray(s.card_ids) ? s.card_ids : [];
    var pk = function (r) { var lg = normCardLang(r.set, r.lang); return r.set + ':' + String(r.n) + (lg !== 'pt' ? '@' + lg : ''); };
    var tCount = {}; tIds.forEach(function (r) { if (r && r.set && r.n != null) { var k = pk(r); tCount[k] = (tCount[k] || 0) + 1; } });
    var sSeen = {}, add = [];
    sIds.forEach(function (r) {
      if (!r || !r.set || r.n == null) return;
      var k = pk(r), i = sSeen[k] || 0; sSeen[k] = i + 1;
      // a i-ésima cópia da origem vira a i-ésima do destino; só cria bolso novo se o destino tiver menos cópias
      if (i >= (tCount[k] || 0)) { var ref = { set: r.set, n: String(r.n) }; var lg = normCardLang(r.set, r.lang); if (lg !== 'pt') ref.lang = lg; add.push(ref); }
    });
    var tMap = ((t.filter_config || {}).manual_owned) || {}, sMap = ((s.filter_config || {}).manual_owned) || {};
    var sPre = 'mcb:' + String(s.id) + ':', tPre = 'mcb:' + String(t.id) + ':';
    var set = {}, both = 0, fresh = 0;
    Object.keys(sMap).forEach(function (k) {
      if (k.indexOf(sPre) !== 0 || !sMap[k]) return;
      var nk = tPre + k.slice(sPre.length);
      if (tMap[nk]) { both++; if (mode === 'sum') set[nk] = mergeOwnedEntry(tMap[nk], sMap[k], mode); }
      else { fresh++; set[nk] = sMap[k]; }
    });
    return { add: add, set: set, both: both, fresh: fresh };
  }
  // 29/12/2026: depois de escolher, mostra um resumo para confirmar (confirmed=false); só grava no "Confirmar".
  var mergePending = null;
  async function cbMergeGo(confirmed) {
    var t0 = cur.binder; if (!t0 || cbBusy) return;
    var src, mode, del;
    if (confirmed) {
      if (!mergePending || String(mergePending.tid) !== String(t0.id)) { openCbMerge(); return; }
      src = cbById(mergePending.sid); mode = mergePending.mode; del = mergePending.del;
      if (!src) { toast('Esse fichário não está mais disponível.'); openCbMerge(); return; }
    } else {
      src = cbById((($('#fn-merge-src') || {}).value) || ''); if (!src) { toast('Escolha o fichário.'); return; }
      mode = (($('#fn-overlay input[name="fn-merge-mode"]:checked') || {}).value) === 'keep' ? 'keep' : 'sum';
      del = !!(($('#fn-merge-del') || {}).checked) && !isCoopOther(src) && !cbIsFav(src);
    }
    del = del && !isCoopOther(src) && !cbIsFav(src);
    var busyQ = [t0.id, src.id].some(function (id) { var q = manualSaveQueues[String(id)]; return q && (q.inFlight || q.dirty); });
    if (busyQ) { toast('Aguarde as últimas marcações salvarem e tente de novo.'); return; }
    var btn = $('#fn-overlay [data-act="cbmergego"]'); if (btn) { btn.disabled = true; btn.textContent = 'Conferindo…'; }
    var btnOk = $('#fn-overlay [data-act="cbmergeok"]'); if (btnOk) { btnOk.disabled = true; btnOk.textContent = 'Juntando…'; }
    cbBusy = true;
    try {
      var t = t0, s = src;
      if (!DEMO) {
        // versão atual do banco (outra pessoa pode ter mudado um dos dois)
        var r = await sbClient.from('custom_binders').select('*').in('id', [t0.id, src.id]);
        if (r.error || !r.data || r.data.length < 2) { toast('Não foi possível ler os fichários. Tente de novo.'); return; }
        t = r.data.filter(function (x) { return String(x.id) === String(t0.id); })[0];
        s = r.data.filter(function (x) { return String(x.id) === String(src.id); })[0];
      }
      var plan = cbMergePlan(t, s, mode);
      if (!plan.add.length && !Object.keys(plan.set).length && !del) { toast('Nada novo para juntar: tudo já está neste fichário.'); return; }
      if (!confirmed) {
        mergePending = { tid: t.id, sid: s.id, mode: mode, del: del };
        var tn = esc(plainName(t.name) || 'este fichário'), sn = esc(plainName(s.name) || 'Sem nome');
        var nNew = plan.add.length, nFresh = plan.fresh, nBoth = plan.both;
        var li = [];
        li.push('<li><b>' + nNew + '</b> carta' + (nNew === 1 ? ' nova entra' : 's novas entram') + ' em ' + tn + '</li>');
        if (nFresh) li.push('<li><b>' + nFresh + '</b> marcaç' + (nFresh === 1 ? 'ão vem' : 'ões vêm') + ' junto</li>');
        if (nBoth) li.push('<li><b>' + nBoth + '</b> carta' + (nBoth === 1 ? '' : 's') + ' marcada' + (nBoth === 1 ? '' : 's') + ' nos dois: ' + (mode === 'sum' ? 'as cópias serão somadas' : 'fica a marcação de ' + tn) + '</li>');
        li.push('<li>' + (del ? '<b>' + sn + ' será excluído</b> depois de juntar. Isso não dá para desfazer.' : sn + ' continua como está.') + '</li>');
        openSheet(
          '<div class="fn-form fn-merge">' +
            '<p class="fn-note">Juntar <b>' + sn + '</b> em <b>' + tn + '</b>?</p>' +
            '<ul class="fn-merge-sum">' + li.join('') + '</ul>' +
            '<button type="button" class="fn-btn' + (del ? ' is-danger' : '') + '" data-act="cbmergeok">' + (del ? 'Juntar e excluir ' + sn : 'Confirmar') + '</button>' +
            '<button type="button" class="fn-btn is-alt" data-act="cbmerge">Voltar</button>' +
          '</div>',
          'Confirmar mesclagem',
          function (ov) { var sh1 = ov.querySelector('.fn-sheet'); if (sh1) sh1.classList.add('is-merge'); }
        );
        return;
      }
      mergePending = null;
      var saved;
      if (DEMO) {
        saved = Object.assign({}, t, { card_ids: (t.card_ids || []).concat(plan.add), filter_config: Object.assign({}, t.filter_config || {}, { manual_owned: Object.assign({}, (t.filter_config || {}).manual_owned || {}, plan.set) }) });
        var di = demoCb.findIndex(function (x) { return x.id === t.id; }); if (di >= 0) demoCb[di] = saved;
        if (del) demoCb = demoCb.filter(function (x) { return x.id !== s.id; });
      } else {
        var res = await sbClient.rpc('cb_merge_apply', { p_target: t.id, p_source: s.id, p_add: plan.add, p_set: plan.set, p_delete: del });
        if (res.error) { toast((res.error.message && /fichário|mesclar|carta|marca|dono|permiss|grande/i.test(res.error.message)) ? res.error.message : 'Não foi possível juntar os fichários. Tente de novo.'); return; }
        saved = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!saved) { toast('Não foi possível juntar os fichários. Tente de novo.'); return; }
        var ti = customBinders.findIndex(function (x) { return String(x.id) === String(t.id); }); if (ti >= 0) customBinders[ti] = saved;
        if (del) {
          var si = customBinders.findIndex(function (x) { return String(x.id) === String(s.id); }); if (si >= 0) customBinders.splice(si, 1);
          try { var pi = pinnedBinders.indexOf(String(s.id)); if (pi >= 0) { pinnedBinders.splice(pi, 1); savePinnedBinders(); } } catch (e) { }
        }
      }
      var tid = String(t.id);
      delete manualOwnedMemory[tid];
      if (manualSaveQueues[tid]) manualSaveQueues[tid].lastConfirmedMap = Object.assign({}, ((saved.filter_config || {}).manual_owned) || {});
      cur.binder = saved;
      closeSheet(); dropMultiProg(); refreshAfterCb();
      var parts = [];
      parts.push(plan.add.length ? plan.add.length + ' carta' + (plan.add.length === 1 ? ' nova' : 's novas') : 'nenhuma carta nova');
      if (plan.both) parts.push(plan.both + ' marcaç' + (plan.both === 1 ? 'ão' : 'ões') + (mode === 'sum' ? ' somada' + (plan.both === 1 ? '' : 's') : ' mantida' + (plan.both === 1 ? '' : 's') + ' como estava' + (plan.both === 1 ? '' : 'm')));
      toast('Fichários juntados: ' + parts.join(', ') + '.' + (del ? ' O fichário de origem foi excluído.' : ''));
    } finally {
      cbBusy = false;
      var b2 = $('#fn-overlay [data-act="cbmergego"]'); if (b2) { b2.disabled = false; b2.textContent = 'Juntar neste fichário'; }
      var b3 = $('#fn-overlay [data-act="cbmergeok"]'); if (b3) b3.disabled = false;
    }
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
            hay: normTxt(c.name + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameZh || c.nameCn || '') + ' ' + c.n + ' ' + sid + ' ' + lbl + ' ' + (c.rare || ''))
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
        var hay = normTxt((c.name || '') + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameZh || c.nameCn || ''));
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
var batchRefreshFn = null;
var batchAddSub = -1; // 31/12/2026: subdivisão da coleção no lote (-1 = coleção inteira)
var batchCandFn = null;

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
        '<div class="fn-batchrem-subs" id="fn-batch-subs" hidden></div>' +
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

  // 31/12/2026: subdivisões da coleção escolhida (as mesmas seções do fichário da coleção, ex.: Coleção Clássica)
  function addSecOk(sec, c) { try { return !!sec.filter(c); } catch (e) { return false; } }
  function addSubsList() {
    var all = batchCardsBySet(batchSelectedSetId, batchSelectedLang);
    if (!all.length) return [];
    var sd = null; try { sd = setData(all[0].set); } catch (e) { }
    var secs = (sd && Array.isArray(sd.sections)) ? sd.sections : [];
    if (secs.length < 2) return [];
    var out = secs.map(function (sec, i) {
      var n = 0; all.forEach(function (it) { if (addSecOk(sec, it.c)) n++; });
      return { i: i, lbl: secKey(sec.lbl) || sec.lbl, count: n, sec: sec };
    }).filter(function (x) { return x.count > 0; });
    return out.length > 1 ? out : [];
  }
  function renderBatchAddSubs() {
    var box = $('#fn-batch-subs'); if (!box) return;
    var subs = addSubsList();
    if (!subs.some(function (x) { return x.i === batchAddSub; })) batchAddSub = -1;
    if (!subs.length) { box.hidden = true; box.innerHTML = ''; return; }
    var total = batchCardsBySet(batchSelectedSetId, batchSelectedLang).length;
    box.hidden = false;
    box.innerHTML = '<span class="fn-lbl">Parte da coleção</span><div class="fn-batchrem-subs-row" role="group" aria-label="Parte da coleção">' +
      '<button type="button" class="fn-chip' + (batchAddSub === -1 ? ' is-on' : '') + '" data-add-sub="-1" aria-pressed="' + (batchAddSub === -1) + '">Coleção inteira <small>' + total + '</small></button>' +
      subs.map(function (x) {
        return '<button type="button" class="fn-chip' + (batchAddSub === x.i ? ' is-on' : '') + '" data-add-sub="' + x.i + '" aria-pressed="' + (batchAddSub === x.i) + '">' + esc(x.lbl) + ' <small>' + x.count + '</small></button>';
      }).join('') + '</div>';
  }
  function currentSubLabel() {
    if (batchAddSub < 0) return '';
    var sb = addSubsList().filter(function (x) { return x.i === batchAddSub; })[0];
    return sb ? sb.lbl : '';
  }

  function currentBatchCandidates() {
    var activeBtn = $('#fn-batch-mode-seg button.is-on');
    var mode = (activeBtn && activeBtn.dataset.batchmode) || 'set';
    if (mode === 'pokemon') {
      var qVal = (($('#fn-batch-pk-q') || {}).value || '').trim();
      return batchCardsByPokemonName(qVal, batchSelectedLang);
    }
    var all = batchCardsBySet(batchSelectedSetId, batchSelectedLang);
    if (batchAddSub < 0) return all;
    var sub = addSubsList().filter(function (x) { return x.i === batchAddSub; })[0];
    if (!sub) return all;
    return all.filter(function (it) { return addSecOk(sub.sec, it.c); });
  }
  batchCandFn = currentBatchCandidates;

  batchRefreshFn = function () { refreshBatchPreview(); };
  // 24/12/2026: Enter na busca (nome do Pokémon ou coleção) = "Adicionar cartas em lote"
  ['#fn-batch-pk-q', '#fn-batch-set-q'].forEach(function (sel) {
    var inp = $(sel); if (!inp) return;
    inp.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      var go = $('#fn-batch-go');
      if (sel === '#fn-batch-set-q' && !batchSelectedSetId) { var first = $('#fn-batch-set-list [data-batchset], #fn-batch-set-list button'); if (first) first.click(); }
      if (go && !go.disabled) runCbBatchAdd();
    });
  });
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

    var subLbl = (((($('#fn-batch-mode-seg button.is-on') || {}).dataset || {}).batchmode || 'set') === 'set') ? currentSubLabel() : '';
    prevEl.innerHTML =
      'Encontradas <b>' + list.length + '</b> carta' + (list.length === 1 ? '' : 's') +
      (subLbl ? ' de <b>' + esc(subLbl) + '</b>' : '') +
      ' em <b>' + esc(LANG_LABELS[batchSelectedLang]) + '</b> (<b>' + newCount + '</b> nova' + (newCount === 1 ? '' : 's') + ' para adicionar a <b>' + esc(plainName(curBinder.name)) + '</b>).';
    goBtn.disabled = newCount === 0;
  }

  $('#fn-batch-lang-seg').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-batchlang]');
    if (!btn) return;
    batchSelectedLang = btn.dataset.batchlang;
    $$('#fn-batch-lang-seg button').forEach(function (bBtn) { bBtn.classList.toggle('is-on', bBtn === btn); });
    renderBatchSetList((($('#fn-batch-set-q') || {}).value || ''));
    renderBatchAddSubs();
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
    if (batchSelectedSetId !== card.dataset.batchSetid) batchAddSub = -1;
    batchSelectedSetId = card.dataset.batchSetid;
    renderBatchSetList((($('#fn-batch-set-q') || {}).value || ''));
    renderBatchAddSubs();
    refreshBatchPreview();
  });

  $('#fn-batch-subs').addEventListener('click', function (e) {
    var bt = e.target.closest('[data-add-sub]');
    if (!bt) return;
    batchAddSub = Number(bt.dataset.addSub);
    renderBatchAddSubs();
    refreshBatchPreview();
  });

  $('#fn-batch-set-q').addEventListener('input', function (e) {
    renderBatchSetList(e.target.value);
  });

  $('#fn-batch-pk-q').addEventListener('input', refreshBatchPreview);

  batchAddSub = -1;
  renderBatchSetList('');
  renderBatchAddSubs();
  refreshBatchPreview();
}

async function runCbBatchAdd() {
  var b = cbById(cbPickBid);
  if (!b) return;
  var activeBtn = $('#fn-batch-mode-seg button.is-on');
  var mode = (activeBtn && activeBtn.dataset.batchmode) || 'set';
  var list = batchCandFn ? batchCandFn() : (mode === 'pokemon'
    ? batchCardsByPokemonName((($('#fn-batch-pk-q') || {}).value || '').trim(), batchSelectedLang)
    : batchCardsBySet(batchSelectedSetId, batchSelectedLang));

  var goBtn = $('#fn-batch-go');
  if (goBtn) { goBtn.disabled = true; goBtn.textContent = 'Adicionando…'; }

  var res = await cbBatchAddRefs(b.id, list);
  if (res) {
    // 24/12/2026: a janela continua aberta para adicionar outro lote em seguida (o aviso mostra o que ainda falta)
    if (goBtn) { goBtn.disabled = false; goBtn.textContent = 'Adicionar cartas em lote'; }
    try { if (batchRefreshFn) batchRefreshFn(); } catch (e) { }
    if ($('#fn-cp')) renderCbAdd((($('#fn-cp-q') || {}).value || ''));
  } else if (goBtn) {
    goBtn.disabled = false;
    goBtn.textContent = 'Adicionar cartas em lote';
  }
}

// 31/12/2026: a barra de filtros (busca, mostrar, ver, idioma, ordenar) é fixa no topo e, em janelas menores, ocupa
// boa parte da tela. Ao rolar para baixo ela sobe e some; ao rolar para cima (ou voltar ao topo) ela volta.
(function () {
  var bar = null, lastY = 0, ticking = false;
  function onScroll() {
    ticking = false;
    bar = bar || document.getElementById('fn-bar'); if (!bar) return;
    var y = window.scrollY || document.documentElement.scrollTop || 0, dy = y - lastY;
    if (Math.abs(dy) < 6) return;
    var past = y > bar.offsetHeight + 160;
    // não esconde com algo aberto dentro da barra (campo de busca focado, lista do "Ordenar")
    var busy = bar.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    bar.classList.toggle('is-away', dy > 0 && past && !busy);
    lastY = y;
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
})();
var batchRemSelectedSetId = '';
var batchRemSub = -1; // 31/12/2026: subdivisão da coleção (-1 = coleção inteira)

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
        '<div class="fn-batchrem-subs" id="fn-batchrem-subs" hidden></div>' +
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

  // 31/12/2026: subdivisões da coleção escolhida (as mesmas seções do fichário da coleção, ex.: Coleção Clássica)
  var remMemo = {};
  function remCardOf(r) {
    if (!(r.set in remMemo)) {
      var m = {};
      try { (SET_CARDS_MAP[r.set]() || []).forEach(function (x) { m[String(x.n)] = x; }); } catch (e) { }
      remMemo[r.set] = m;
    }
    return remMemo[r.set][String(r.n)] || null;
  }
  function remSetRefs() {
    var rawIds = Array.isArray(b.card_ids) ? b.card_ids : [], out = [];
    for (var j = 0; j < rawIds.length; j++) {
      var r = rawIds[j];
      if (r && r.set && (r.set + ':' + normCardLang(r.set, r.lang)) === batchRemSelectedSetId) out.push(j);
    }
    return out;
  }
  function remSecFilterOk(sec, c) { try { return !!sec.filter(c); } catch (e) { return false; } }
  // seções com pelo menos uma carta do fichário: [{ i, lbl, count }]
  function remSubsList() {
    var sel = presentSets.filter(function (x) { return x.id === batchRemSelectedSetId; })[0];
    if (!sel) return [];
    var sd = null; try { sd = setData(sel.sid); } catch (e) { }
    var secs = (sd && Array.isArray(sd.sections)) ? sd.sections : [];
    if (secs.length < 2) return [];
    var rawIds = Array.isArray(b.card_ids) ? b.card_ids : [], refs = remSetRefs();
    var out = secs.map(function (sec, i) {
      var n = 0;
      refs.forEach(function (j) { var c = remCardOf(rawIds[j]); if (c && remSecFilterOk(sec, c)) n++; });
      return { i: i, lbl: secKey(sec.lbl) || sec.lbl, count: n, sec: sec };
    }).filter(function (x) { return x.count > 0; });
    return out.length > 1 ? out : [];
  }
  function renderBatchRemSubs() {
    var box = $('#fn-batchrem-subs'); if (!box) return;
    var subs = remSubsList();
    if (!subs.some(function (x) { return x.i === batchRemSub; })) batchRemSub = -1;
    if (!subs.length) { box.hidden = true; box.innerHTML = ''; return; }
    var total = remSetRefs().length;
    box.hidden = false;
    box.innerHTML = '<span class="fn-lbl">Parte da coleção</span><div class="fn-batchrem-subs-row" role="group" aria-label="Parte da coleção">' +
      '<button type="button" class="fn-chip' + (batchRemSub === -1 ? ' is-on' : '') + '" data-rem-sub="-1" aria-pressed="' + (batchRemSub === -1) + '">Coleção inteira <small>' + total + '</small></button>' +
      subs.map(function (x) {
        return '<button type="button" class="fn-chip' + (batchRemSub === x.i ? ' is-on' : '') + '" data-rem-sub="' + x.i + '" aria-pressed="' + (batchRemSub === x.i) + '">' + esc(x.lbl) + ' <small>' + x.count + '</small></button>';
      }).join('') + '</div>';
  }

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
      var refs = remSetRefs();
      if (batchRemSub < 0) return refs;
      var sub = remSubsList().filter(function (x) { return x.i === batchRemSub; })[0];
      if (!sub) return refs;
      return refs.filter(function (j) { var c = remCardOf(rawIds[j]); return c && remSecFilterOk(sub.sec, c); });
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
    var subTxt = '';
    if (((($('#fn-batchrem-mode-seg button.is-on') || {}).dataset || {}).remmode || 'set') === 'set' && batchRemSub >= 0) {
      var sb = remSubsList().filter(function (x) { return x.i === batchRemSub; })[0];
      if (sb) subTxt = ' (só <b>' + esc(sb.lbl) + '</b>)';
    }
    prevEl.innerHTML =
      'Serão removidas <b>' + matches.length + '</b> carta' + (matches.length === 1 ? '' : 's') + subTxt +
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
    if (batchRemSelectedSetId !== card.dataset.remSetid) batchRemSub = -1;
    batchRemSelectedSetId = card.dataset.remSetid;
    renderBatchRemSetList();
    renderBatchRemSubs();
    refreshRemPreview();
  });

  $('#fn-batchrem-subs').addEventListener('click', function (e) {
    var bt = e.target.closest('[data-rem-sub]');
    if (!bt) return;
    batchRemSub = Number(bt.dataset.remSub);
    renderBatchRemSubs();
    refreshRemPreview();
  });

  $('#fn-batchrem-pk-q').addEventListener('input', refreshRemPreview);

  window.__fnBatchRemIndexes = currentRemIndexes;
  renderBatchRemSetList();
  renderBatchRemSubs();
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
  // 18/12/2026 (pedido do Eduardo, notícias): link fichario-novo.html#artista:<nome> abre "Meus artistas" já filtrado
  // nesse ilustrador — a pessoa toca em "+ Fichário" e monta o próprio. O st.set desse hash cai em 'home' no boot.
  function openArtistFromLink() {
    var m = /^#artista:(.+)$/.exec(location.hash || ''); if (!m) return;
    var nm = ''; try { nm = decodeURIComponent(m[1]); } catch (e) { nm = m[1]; }
    nm = nm.replace(/[<>"]/g, '').trim().slice(0, 80); if (!nm) return;
    try { history.replaceState(history.state, '', location.pathname + location.search + '#home'); } catch (e) { }
    openArtists();
    var q = $('#fn-ar-q'); if (q) q.value = nm;
    renderArtists(nm);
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
      if (window.mdLogImage) window.mdLogImage('fichario');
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
      var slotKey = dexSlotKeyOf(sp);
      if (cur.byDex[slotKey]) return;
      var allCands = (idx[sp.dex] || []).map(function (x) {
        var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n });
        return {
          set: x.set,
          c: c,
          fScore: formCardScore(x.c, sp),
          own: slotsOf('', c).some(function (s) { return hasDexSlot(bid, x.set, x.c.n, s.ver, sp.formId); })
        };
      });
      // Se a vaga tem formId (seja na Pokédex de Formas ou no modo Variações), filtra pela forma correspondente
      var cands = sp.formId ? allCands.filter(function (x) { return x.fScore > 0; }) : allCands;
      if (!cands.length) return;
      var owned = cands.filter(function (x) { return x.own; }), pr = function (x) { return (typeof x.c.price === 'number' && x.c.price > 0) ? x.c.price : Infinity; };
      var pick = owned.length ? owned.reduce(function (m, x) { return pr(x) > pr(m) ? x : m; }, owned[0]) : cands.reduce(function (m, x) { return pr(x) < pr(m) ? x : m; }, cands[0]);
      var ref = { set: pick.set, n: String(pick.c.n), dex: sp.dex };
      if (sp.formId) ref.formId = String(sp.formId);
      ids.push(ref); added++;
    });
    if (!added) { toast('Nenhum slot vazio com carta disponível para preencher.'); return; }
    if (!confirm('Preencher ' + added + ' slot' + (added > 1 ? 's' : '') + ' vazio' + (added > 1 ? 's' : '') + '? Em cada um entra a carta mais valiosa que você já tem daquela espécie ou, se não tiver nenhuma, a mais barata. Os slots que você já escolheu não mudam.')) return;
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
closeSheet(); dropMultiProg(); loadCur(); renderHero(); renderBody(); renderSide(); toast(added + ' slot' + (added > 1 ? 's preenchidos.' : ' preenchido.'));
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
    var pkScopeId = 'pk:' + String(b.id);
    var out = pages.map(function (pg) {
      return pg.map(function (r) {
        if (!r || !r.set) return null; filled++;
        if (!(r.set in memo)) { var m = {}; try { (SET_CARDS_MAP[r.set]() || []).forEach(function (x) { m[String(x.n)] = x; }); } catch (e) { m = null; } memo[r.set] = m; }
        var card = memo[r.set] && memo[r.set][String(r.n)]; if (!card) { miss++; return { r: r, c: null }; }
        var k = r.set + '~' + card.n, c = Object.assign({}, card, { _set: r.set, _setId: r.set, _k: k });
        if (!seen[k]) { seen[k] = c; cards.push(c); } else c = seen[k];
        if (has(keyOf(pkScopeId, c, r.ver))) got++;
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
    if (r.pending) return out;
    var A = newVal(false), pkScope = 'pk:' + String(b.id);
    r.pages.forEach(function (pg) { pg.forEach(function (x) {
      if (!x || !x.c) return;
      var sl = (getSlots(x.c, x.c._setId) || []).filter(function (s) { return s.ver === x.r.ver; })[0] || { ver: x.r.ver, price: x.c.price };
      var k = keyOf(pkScope, x.c, x.r.ver), own = has(k);
      valAdd(A, x.c, sl, k, own, own && typeof collectedQty !== 'undefined' ? collectedQty.get(k) : null);
    }); });
    recordProg('pk', b, out.got, out.filled, out.pct, null, A); return (progCache[key] = out);
  }
  function renderPkHero() {
    var b = cur.binder;
    if (!b) { $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1>Fichário de Pokémon</h1><p class="fn-hero-sub">' + (loggedIn() || DEMO ? 'Carregando…' : 'Entre no MyDeck para ver os seus fichários.') + '</p></div></div>'; $('#fn-setbtn-emoji').innerHTML = MD_ICO('pokeball', { size: 22 }); $('#fn-setbtn-code').textContent = 'Pokémon'; $('#fn-setbtn-name').textContent = 'Personalizados'; return; }
    var r = cur.pk, pages = pkPages(b), per = pages[0].length, total = pages.length * per, pct = r.filled ? Math.round(r.got / r.filled * 100) : 0, sp = (b.filter_config || {}).name;
    $('#fn-hero').innerHTML = '<div class="fn-hero-top"><div><h1><span class="h-ico">' + pkIco(b, 26) + '</span>' + esc(plainName(b.name) || 'Sem nome') + '</h1><p class="fn-hero-sub">Fichário de Pokémon' + (sp ? ' · ' + esc(sp) : '') + ' · ' + pages.length + ' página' + (pages.length === 1 ? '' : 's') + ' de ' + binderSizeLabel(b.layout || 3) + '</p></div><div class="fn-pct">' + pct + '<small>%</small></div></div>' +
      '<div class="fn-progress"><i style="width:' + pct + '%"></i></div><div class="fn-stats"><span><b>' + r.got + '</b>/' + r.filled + ' cartas colocadas que você tem</span><span>Slots preenchidos <b>' + r.filled + '</b>/' + total + '</span>' + condCountsHtml({ kind: 'pk', id: st.set, pages: r.pages }) + '</div>' +
      (!SHARE ? '<div class="fn-hero-links"><a href="#" data-act="pkedit">' + (pkEdit ? I('check') + ' Terminar edição' : I('pencil') + ' Editar posições') + '</a><a href="#" data-act="cbedit">' + I('settings', 14) + ' Nome / excluir</a></div>' : '') +
      (pkEdit ? '<div class="fn-warn" style="margin-top:10px">Modo edição: toque num slot vazio para escolher a carta, ou numa carta para trocá-la ou tirá-la. Tudo é salvo na hora.</div>' : '');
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
              ? '<button type="button" class="fn-pocket is-empty" data-act="pkslot" data-pkpage="' + i + '" data-pkslot="' + j + '" aria-label="Slot ' + (j + 1) + ' vazio"><span class="fn-slotn">' + (j + 1) + '</span><span>+</span></button>'
              : '<div class="fn-pocket is-empty is-placeholder" aria-hidden="true"><span class="fn-slotn">' + (j + 1) + '</span></div>';
          }
          var c = sl.c;
          if (!c) return '<div class="fn-pocket is-miss"><span class="fn-slotn">' + esc(cardNumFmt({ n: sl.r.n }, sl.r.set)) + '</span></div>';
         var on = has(keyOf(st.set, c, sl.r.ver)), kId = ck(c);
          var attrs = pkEdit
            ? 'data-act="pkslot" data-pkpage="' + i + '" data-pkslot="' + j + '"'
            : 'data-n="' + esc(kId) + '" data-ver="' + esc(sl.r.ver) + '" data-open="' + esc(kId) + '"';
          return '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + '" ' + attrs + ' aria-label="' + esc(i18n(c, '').name) + '">' +
            '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '">' +
            '<span class="fn-slotn">' + esc(cardNumFmt(c)) + '</span><span class="fn-slotv v-' + esc(sl.r.ver) + '">' + esc(sl.r.ver) + '</span>' +
           '<span class="fn-tick">✓</span>' + cardCondBadge(st.set, c, sl.r.ver) + '</button>';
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
openSheet('<p class="fn-note">' + esc(card ? i18n(card, '').name + ' · ' + cardNumFmt(card) + ' · ' + sl.ver : 'Slot ' + (j + 1)) + '</p><div class="fn-acts">' +      '<button type="button" class="fn-act" data-act="pkchange"><span class="em">' + I('repeat', 20) + '</span><span><b>Trocar a carta</b><small>Escolher outra carta ou versão para este slot</small></span></button>' +
      '<button type="button" class="fn-act" data-act="pkremove"><span class="em">' + I('x', 20) + '</span><span><b>Tirar do slot</b><small>O slot fica vazio (a sua marcação da carta não muda)</small></span></button>' +
      (card ? '<button type="button" class="fn-act" data-open="' + esc(ck(card)) + '"><span class="em">' + I('search', 20) + '</span><span><b>Ver / marcar a carta</b><small>Quantidade, origem e versões</small></span></button>' : '') + '</div>', 'Slot ' + (j + 1) + ' · página ' + (pg + 1));
  }
  function openPkPicker() {
    var b = cur.binder; if (!b || !pkTarget) return;
    if (cur.pending > 0) { toast('Ainda carregando todas as coleções. Tente de novo em instantes.'); return; }
    var dex = (b.filter_config || {}).dex;
    if (dex == null || pkSpecies) { openPkSpecies(); return; }
    var sp = (typeof POKEDEX_NACIONAL !== 'undefined' ? POKEDEX_NACIONAL : []).filter(function (x) { return x.dex === dex; })[0];
    openSheet('<div class="fn-form"><p class="fn-note"><b>#' + dex + ' ' + esc((sp && sp.name) || (b.filter_config.name || '')) + '</b> · slot ' + (pkTarget.slot + 1) + ' da página ' + (pkTarget.page + 1) + ' · <a href="#" data-act="pkspecies">outro Pokémon</a></p></div><div class="fn-dp" id="fn-pkp"></div>', 'Escolher a carta');
    renderPkPicker(dex);
  }
  function renderPkPicker(dex) {
    var box = $('#fn-pkp'); if (!box) return; var list = dexIndex()[dex] || [], rows = [];
    list.forEach(function (x) { var c = Object.assign({}, x.c, { _set: x.set, _k: x.set + '~' + x.c.n }); slotsOf('', c).forEach(function (s) { rows.push({ c: c, ver: s.ver, own: has(keyOf('', c, s.ver)), p: priceOf('', c, s) }); }); });
    rows.sort(function (a, b) { return (b.own ? 1 : 0) - (a.own ? 1 : 0) || (a.p || 1e9) - (b.p || 1e9); });
    if (!rows.length) { box.innerHTML = '<div class="fn-empty">Ainda não há carta desse Pokémon no catálogo.</div>'; return; }
    box.innerHTML = rows.map(function (r) {
return '<button type="button" class="fn-dp-item' + (r.own ? ' is-on' : '') + '" data-act="pkplace" data-set="' + esc(r.c._set) + '" data-cn="' + esc(r.c.n) + '" data-ver="' + esc(r.ver) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', r.c)) + '"><span class="tx"><b>' + esc(i18n(r.c, '').name) + (r.own ? ' ✓' : '') + '</b><small>' + esc(setLabelOf(r.c._set).split('—')[0].trim()) + ' · ' + esc(cardNumFmt(r.c)) + ' · ' + esc(VERSION_NAME[r.ver] || r.ver) + (r.own ? '' : ' · você ainda não tem') + '</small></span><span class="pr">' + esc(money(r.p)) + '</span></button>';    }).join('');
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
    if (await pkSavePages(pages)) { closeSheet(); pkRefresh(); toast('Slot esvaziado.'); }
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
      closeSheet(); dropMultiProg(); pickSet('pk:' + saved.id); pkEdit = true; renderHero(); renderBody(); toast('Toque num slot vazio para escolher a carta.');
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
    var curLang = effLang(st.set);
    CUR = (usdTable(st.set, curLang) || (curLang === 'en' && cur.cards.some(function (c) { return c.priceUsd != null; }))) ? '$' : 'R$';
    if (CUR === '$') pedirCambio();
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
        var hay = c.name + ' ' + c.n + ' ' + (c.nameEn || '') + ' ' + (c.nameJp || '') + ' ' + (c.nameZh || c.nameCn || '') + ' ' + (c.type || '') + ' ' + rareLabel(c.rare) + ' ' + (c.rare || '') + (SHARE ? '' : ' ' + cardOrigins(id, c).list.join(' '));
        if (!matchCardSearch(parsed, hay, c.n, setTotalOf(sid))) return false;
      }
      if (st.artist && c.artist !== st.artist) return false;
      if (st.status !== 'all') {
        var s = stateOf(id, c);
        var isCol = isCardMode ? (s.have > 0) : (s.tot > 0 && s.st === 'have');
        if (st.status === 'miss' && isCol) return false;
        if (st.status === 'have' && !isCol) return false;
      }
      if (st.cond && !cardHasCond(id, c, st.cond)) return false;
      if (st.origin && !cardHasOrigin(id, c, st.origin)) return false;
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
    if (st.sort === 'custom') {
      var rank = orderRank();
      var first = function (c) { return Math.min.apply(null, slotsOf(id, c).map(function (s) { return rank(slotOrderKey(c, s.ver)); }).concat(1e9)); };
      by.custom = function (a, b) { return first(a) - first(b) || by.num(a, b); };
    }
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
      var addBtn = on && !SHARE;
      return (addBtn ? '<span class="fn-vgrp">' : '') + '<button type="button" class="fn-ver' + (on ? ' is-on' : '') + '" data-mark="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" aria-pressed="' + on + '" aria-label="' + esc(nm0 + ' — ' + nm + (on ? ' (coletada' + (totQ > 1 ? ', ' + totQ + ' cópias' : '') + ')' : ' (faltando)')) + '">' +
        (on && !addBtn ? '✓ ' : '') + s.ver + (totQ > 1 ? ' <span class="fn-x2">×' + totQ + '</span>' : '') + '</button>' +
        // 18/12/2026: atalho para somar mais uma cópia sem abrir a carta
        (addBtn ? '<button type="button" class="fn-ver-add" data-qty="1" data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '" title="Mais uma cópia" aria-label="' + esc('Mais uma cópia de ' + nm0 + ' — ' + nm) + '">+</button></span>' : '');
    }).join('') + '</div>';
  }
  function cardHtml(c) {
    var id = st.set, s = stateOf(id, c), r = rareCls(c.rare), nm = i18n(c, id).name, kId = ck(c);
    var isCardMode = getProgMode(id) === 'cards';
    var cardSt = (isCardMode && s.have > 0) ? 'have' : s.st;
    return '<article class="fn-card is-' + cardSt + '" data-n="' + esc(kId) + '">' +
      '<button type="button" class="fn-img" data-open="' + esc(kId) + '" aria-label="Ver ' + esc(nm) + '">' +
      (c._dex ? '<span class="fn-dexn">#' + c._dex + (c._formId ? ' · ' + esc((cur.species.filter(function (s) { return String(s.formId) === String(c._formId); })[0] || {}).name || 'Forma') : '') + '</span>' : '') +
      '<img loading="lazy" decoding="async" alt="' + esc(nm) + '" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
      (isFav(c) ? '<span class="fn-fav" title="Nos seus Favoritos" aria-hidden="true">' + I('star', 12, { fill: true }) + '</span>' : '') +
      '<span class="fn-tick" aria-hidden="true">' + (cardSt === 'part' ? '½' : '✓') + '</span>' +
      cardCondBadge(id, c) + '</button>' +
      '<div class="fn-meta"><span class="fn-name" title="' + esc(nm) + '">' + esc(nm) + '</span><span class="fn-price">' + esc(priceFmt(c, id)) + brlSub(c, id) + '</span></div>' +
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

  function brlSub(c, id) {
    var i = i18n(c, id);
    return i.symbol === '$' && i.price > 0 ? '<small>' + esc(brlDeUsd(i.price)) + '</small>' : '';
  }

  function verPriceFmt(id, c, sl) {
    var val = priceOf(id, c, sl);
    // versão sem preço em dólar (ex.: Poké Ball, reverse japonês): não repetir o preço da versão comum
    if (!val && !c._k && usdTable(sidOf(id, c), effLang(sidOf(id, c)))) return '—';
    if (val == null || isNaN(Number(val)) || Number(val) <= 0) return priceFmt(c, id);
    var i = i18n(c, id);
    if (i.symbol === '$') {
      return usdComReal(Number(val));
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
            var tfAttr = sp.formId ? ' data-dexform="' + esc(sp.formId) + '"' : '';
            return '<tr class="t-miss fn-ph" data-dexph="' + sp.dex + '"' + tfAttr + '>' +
              '<td class="t-thumb t-col-img">' + artImg(sp.dex, sp.sprite) + '</td>' +
              '<td class="t-col-num">#' + sp.dex + '</td>' +
              '<td class="t-col-name"><button type="button" class="t-name-btn" data-dexpick="' + sp.dex + '"' + tfAttr + '>' + esc(sp.name) + '</button><br><small style="color:var(--muted)">' + esc(sp.category || 'sem carta escolhida') + '</small></td>' +
              '<td class="t-col-rare">—</td>' +
              '<td colspan="' + (dVers.length * 3) + '" class="t-grp-start"><button type="button" class="fn-ver" data-dexpick="' + sp.dex + '"' + tfAttr + '>+ Escolher carta</button></td></tr>';
          }
          var own = dexOwned(c), kId = ck(c), nm0 = i18n(c, id).name;
          return '<tr data-n="' + esc(kId) + '" class="' + (!own ? 't-miss' : '') + '">' +
            '<td class="t-thumb t-col-img"><img loading="lazy" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '"></td>' +
            '<td class="t-col-num">#' + sp.dex + '</td>' +
            '<td class="t-col-name"><button type="button" class="t-name-btn" data-open="' + esc(kId) + '">' + esc(sp.name) + '</button><br><small style="color:var(--muted)">' + esc(nm0) + ' · ' + esc(cardNumFmt(c, id)) + '</small></td>' +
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
          '<td class="t-col-num">' + esc(cardNumFmt(c, id)) + '</td>' +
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
      // 22/12/2026: no modo "Cartas" cada carta ocupa um bolso só (a 1ª versão); outras versões só aparecem se estiverem marcadas
      var soCartas = getProgMode(id) === 'cards';
      cur.view.forEach(function (c) {
        var sl = slotsOf(id, c);
        if (soCartas && sl.length > 1) {
          var tem = sl.filter(function (s) { return has(keyOf(id, c, s.ver)); });
          sl = tem.length ? tem : sl.slice(0, 1);
        }
        sl.forEach(function (s) { items.push({ c: c, ver: s.ver }); });
      });
      if (!items.length) return emptyMsg();
    }
    var organizing = !!st.organize && canOrganize() && !dexVis;
    if (!dexVis && st.sort === 'custom') {
      var rank = orderRank();
      items.sort(function (a, b) { return rank(slotOrderKey(a.c, a.ver)) - rank(slotOrderKey(b.c, b.ver)); });
    }
    orderKeys = dexVis ? [] : items.map(function (x) { return slotOrderKey(x.c, x.ver); });

    var pages = Math.max(1, Math.ceil(items.length / per));
    var two = innerWidth >= 700, step = two ? 2 : 1;
    if (st.bpage >= pages) st.bpage = Math.max(0, pages - 1);
    st.bpage = st.bpage - (st.bpage % step);
    var p0 = st.bpage;

    function emptyPocket(idx, pageIdx) {
      var canAddManual = !SHARE && isCb(id) && cur.binder && cbType(cur.binder) === 'manual';
      var canAddPk = !SHARE && isPk(id) && cur.binder;

      if (organizing) {
        return '<button type="button" class="fn-pocket is-empty" data-oend="1" aria-label="Mover para o fim">' +
          '<span class="fn-slotn">' + (idx + 1) + '</span></button>';
      }

      if (canAddManual) {
        return '<button type="button" class="fn-pocket is-empty" data-act="cbadd" aria-label="Adicionar carta">' +
          '<span class="fn-slotn">' + (idx + 1) + '</span>' +
          '<span aria-hidden="true">+</span>' +
          '</button>';
      }

      if (canAddPk) {
        return '<button type="button" class="fn-pocket is-empty" data-act="pkslot" data-pkpage="' + pageIdx + '" data-pkslot="' + idx + '" aria-label="Escolher carta para o slot ' + (idx + 1) + '">' +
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
            var bfAttr = it.sp.formId ? ' data-dexform="' + esc(it.sp.formId) + '"' : '';
            return '<button type="button" class="fn-pocket is-miss fn-ph" data-dexpick="' + it.sp.dex + '"' + bfAttr + ' aria-label="Escolher a carta de ' + esc(it.sp.name) + '">' +
              artImg(it.sp.dex, it.sp.sprite) + '<span class="fn-slotn">#' + it.sp.dex + '</span></button>';
          }
          if (dexVis) {
            var cd = it.c;
            return '<button type="button" class="fn-pocket is-' + (dexOwned(cd) ? 'have' : 'miss') + '" data-n="' + esc(ck(cd)) + '" data-open="' + esc(ck(cd)) + '" aria-label="' + esc(i18n(cd, id).name) + '">' +
              '<img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(cur.d, id, cd)) + '">' +
              '<span class="fn-slotn">#' + it.sp.dex + '</span><span class="fn-tick">✓</span>' + cardCondBadge(id, cd) + '</button>';
          }
          var c = it.c, on = has(keyOf(id, c, it.ver)), kId = ck(c), oKey = slotOrderKey(c, it.ver);
          var act = organizing ? '" data-ok="' + esc(oKey) + '" aria-pressed="' + (orderPicked === oKey) : '" data-open="' + esc(kId);
          return '<button type="button" class="fn-pocket is-' + (on ? 'have' : 'miss') + (organizing && orderPicked === oKey ? ' is-picked' : '') + '" data-n="' + esc(kId) + '" data-ver="' + esc(it.ver) + act + '" aria-label="' + esc(i18n(c, id).name + ' — ' + (VERSION_NAME[it.ver] || it.ver) + (on ? ' (coletada)' : ' (faltando)')) + '">' +
            '<img loading="lazy" decoding="async" draggable="false" alt="" src="' + esc(imgSrc(cur.d, id, c)) + '">' +
            '<span class="fn-slotn">' + esc(cardNumFmt(c, id)) + '</span><span class="fn-slotv v-' + esc(it.ver) + '">' + esc(it.ver) + '</span>' +
            '<span class="fn-tick">✓</span>' + cardCondBadge(id, c, it.ver) + '</button>';
        }).join('') + '</div></div>';
    }

    var lbl = two ? 'Páginas ' + (p0 + 1) + (p0 + 2 <= pages ? '–' + (p0 + 2) : '') + ' de ' + pages : 'Página ' + (p0 + 1) + ' de ' + pages;
    var orderBtns = canOrganize() && !dexVis
      ? '<button type="button" class="fn-org' + (organizing ? ' is-on' : '') + '" data-organize aria-pressed="' + organizing + '">' + (organizing ? '✓ Concluir' : '⇄ Organizar') + '</button>' +
        (organizing && savedOrder() ? '<button type="button" class="fn-org" data-order-reset>Restaurar ordem</button>' : '')
      : '';
    return '<div class="fn-binder-nav"><button type="button" data-bnav="-1"' + (p0 <= 0 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<span class="fn-binder-pg">' + lbl + '</span><button type="button" data-bnav="1"' + (p0 + step >= pages ? ' disabled' : '') + '>Próxima ›</button>' + orderBtns +
      '<div class="fn-seg fn-seg-soft" id="fn-pocket" role="group" aria-label="Bolsos por página">' +
      POCKETS.map(function (p) { return '<button type="button" data-pocket="' + p.id + '" class="' + (p.id === P.id ? 'is-on' : '') + '">' + p.label + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="fn-spread' + (organizing ? ' is-organizing' : '') + '" style="--pr:' + Math.ceil(per / cols) + '">' + page(p0) + (two ? page(p0 + 1) : '') + '</div>';
  }
  function renderDashView() {
    var id = st.set, own = 0, miss = 0, ownN = 0, missN = 0, bestO = null, bestM = null, ver = {}, rar = {}, missing = [];
    if (!cur.cards.length) return emptyMsg();
    cur.cards.forEach(function (c) {
      var rl = rareLabel(c.rare); rar[rl] = rar[rl] || { got: 0, tot: 0, rank: rareRank(c.rare) };
      slotsOf(id, c).forEach(function (sl) {
        var p = priceOf(id, c, sl), k = has(keyOf(id, c, sl.ver)); rar[rl].tot++;
        if (k) { var kk = keyOf(id, c, sl.ver); own += p * (gradeOf(kk) ? 1 : condFactor(condOf(kk))); ownN++; rar[rl].got++; ver[sl.ver] = (ver[sl.ver] || 0) + 1; if (!bestO || p > bestO.p) bestO = { c: c, v: sl.ver, p: p }; }
        else { miss += p; missN++; missing.push({ c: c, v: sl.ver, p: p }); if (!bestM || p > bestM.p) bestM = { c: c, v: sl.ver, p: p }; }
      });
    });
    var tot = own + miss, pv = tot ? Math.round(own / tot * 100) : 0;
    var kpi = function (cls, t, v, sub) { return '<div class="fn-kpi ' + cls + '"><small>' + t + '</small><b>' + esc(v) + '</b><span>' + esc(sub) + '</span></div>'; };
var line = function (x) { return i18n(x.c, id).name + ' ' + cardNumFmt(x.c, id) + ' · ' + x.v; };    var html = '<div class="fn-dash"><div class="fn-kpis">' +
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
return '<button type="button" class="fn-topitem" data-open="' + esc(ck(x.c)) + '"><img loading="lazy" alt="" src="' + esc(imgSrc(cur.d, id, x.c)) + '"><span class="tx"><b>' + esc(i18n(x.c, id).name) + '</b><small>' + esc(cardNumFmt(x.c, id)) + ' · ' + esc(rareLabel(x.c.rare)) + ' · ' + esc(x.v) + '</small></span><span class="pr">' + esc(money(x.p)) + '</span></button>';    }).join('') + '</div>';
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
    if (isLangCopy(st.set)) return cur.d && cur.d.note ? ' · ' + cur.d.note : '';
    var l = effLang(st.set); if (SHARE && l !== 'pt') return ' · coleção em ' + ({ en: 'inglês', jp: 'japonês', cn: 'chinês' }[l] || l); return l === 'pt' ? '' : ' · coleção em ' + ({ en: 'inglês', jp: 'japonês', cn: 'chinês' }[l] || l) + ' (marcações separadas; ' + (CUR === '$' ? 'numeração' : l === 'en' ? 'preços' : 'numeração e preços') + ' de referência do português)';
  }
  // Data da atualização de preços escondida por enquanto (pedido de 14/12/2026). Para voltar: true.
  var MOSTRAR_DATA_PRECO = false;
  function dataPreco(iso) { return MOSTRAR_DATA_PRECO ? ' de ' + iso.split('-').reverse().join('/') : ''; }
  // Origem dos preços em dólar e cotação; a data (price_updated_at.js, prices_*.js) só com a chave acima.
  function priceNote() {
    var l = effLang(st.set), src = usdTable(st.set, l) && usdSource(l);
    if (CUR === '$' && src) return (l === 'jp' ? ' · preços das cartas japonesas nos EUA (TCGplayer)' : ' · preços dos EUA (TCGplayer)') + dataPreco(src.updated) + ' · US$ 1 = R$ ' + fmtBr(typeof USD_BRL === 'number' ? USD_BRL : 5.7);
    if (!MOSTRAR_DATA_PRECO || typeof PRICE_UPDATED_AT === 'undefined' || !PRICE_UPDATED_AT[st.set] || typeof formatPriceUpdatedAt !== 'function') return '';
    return ' · preços de ' + formatPriceUpdatedAt(st.set);
  }
  function hexRgb(h) { h = String(h || '').replace('#', ''); return h.length === 6 ? [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] : null; }
  function relLum(c) { return c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (a, v, i) { return a + v * [0.2126, 0.7152, 0.0722][i]; }, 0); }
  function inkOn(hex, bg) {
    var c = hexRgb(hex); if (!c) return '';
    var lb = relLum(bg);
    for (var k = 0; k <= 20; k++) {
      var f = 1 - k * 0.04, x = c.map(function (v) { return Math.round(v * f); });
      var lx = relLum(x); if ((lb + 0.05) / (lx + 0.05) >= 4.5) return 'rgb(' + x.join(',') + ')';
    }
    return '';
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
      // 24/12/2026: no tema claro o nome usa a cor escolhida escurecida só o necessário para ler bem (contraste 4,5:1)
      var ink = inkOn(c2 || c1, [245, 239, 228]);
      if (ink) hero.style.setProperty('--fn-ink-l', ink); else hero.style.removeProperty('--fn-ink-l');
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
      '<div class="fn-hero-top"><div><h1>' + esc(nameOnly) + '</h1><p class="fn-hero-sub">' + esc(label.split('—')[0].trim()) + (meta.releaseDate ? ' · lançada em ' + esc(meta.releaseDate) : '') + ' · ' + t.cards + ' cartas' + priceNote() + langNote() + '</p></div>' +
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
    try { fillOrigins(); } catch (e) { }
    if (homeQ) setTimeout(function () { try { applyHomeFilter(homeQ); } catch (e) { } }, 0);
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
    var hasOrder = !!savedOrder(), customOpt = $('option[value="custom"]', sortSel);
    customOpt.hidden = customOpt.disabled = !hasOrder;
    if (!hasOrder && st.sort === 'custom') st.sort = 'num';
    if (sw) sw.hidden = isDex(st.set);
    sortSel.value = st.sort;
    sortSel.disabled = isDex(st.set);
    var arts = []; cur.cards.forEach(function (c) { if (c.artist && arts.indexOf(c.artist) < 0) arts.push(c.artist); });
    arts.sort(function (a, b) { return a.localeCompare(b, 'pt'); });
    var aw = $('#fn-artist-wrap'), as = $('#fn-artist'); aw.hidden = !arts.length;
    if (arts.length) { as.innerHTML = '<option value="">Todos</option>' + arts.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + '</option>'; }).join(''); as.value = arts.indexOf(st.artist) >= 0 ? st.artist : ''; if (as.value !== st.artist) st.artist = as.value; }
    else st.artist = '';
    fillOrigins();
    applyFocus();
    $('#fn-cols-val').textContent = effCols();
    $('#fn-cols-grp').style.display = st.view === 'grid' ? '' : 'none';
    document.documentElement.style.setProperty('--cols', effCols());
  }
  function applyFocus() {
    var canBinder = st.view === 'binder' && innerWidth >= 700;
    var canTable = st.view === 'table' && innerWidth >= 700;
    var onBinder = canBinder && st.focus;
    var onTable = canTable && st.tableFocus;

    document.body.classList.toggle('fn-focus', onBinder);
    document.body.classList.toggle('fn-table-focus', onTable);
    if (!onBinder && st.organize) { st.organize = false; orderPicked = null; endOrderDrag(); renderBody(); }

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
    rotuloVoltar();
  }
  function renderAll() { resetDexIconCache(); loadCur(); renderHero(); renderControls(); renderBody(); renderSide(); rotuloVoltar(); }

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
        var gotSec = $$('.fn-card.is-have', gridEl).length;
        var spanSec = $('span:not(.fn-sec-ch)', secEl);
        if (spanSec) {
          var isCardModeSec = getProgMode(st.set) === 'cards';
          if (isDex(st.set) && isFormasDexBinder(cur.binder)) {
            spanSec.textContent = gotSec + '/' + totSec + (isCardModeSec ? ' formas' : ' completas');
          } else if (isDex(st.set) && !isRegionalDexBinder(cur.binder)) {
            spanSec.textContent = gotSec + '/' + totSec + (isCardModeSec ? ' espécies' : ' completas');
          } else {
            spanSec.textContent = gotSec + '/' + totSec + ' cartas';
          }
        }
      }
    }
    var baseSetId = setKey(st.set);
    delete progCache[st.set];
    delete progCache[baseSetId];
    delete progCache[baseSetId + ':slots'];
    delete progCache[baseSetId + ':cards'];
    delete progCache[st.set + ':slots'];
    delete progCache[st.set + ':cards'];
    dropMultiProg();
    var ov = $('#fn-overlay');
    if (!ov.hidden && ov.dataset.detail === String(kId)) openDetail(kId, true);

    cancelAnimationFrame(patchOne._raf);
    patchOne._raf = requestAnimationFrame(function () {
      renderHero();
      renderSide();
    });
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

var slotSaveQueues = {};

function applyCollectionLocal(key, qty, origins) {
  if (qty <= 0) {
    if (typeof collected !== 'undefined') collected.delete(key);
    if (typeof collectedQty !== 'undefined') collectedQty.delete(key);
  } else {
    if (typeof collected !== 'undefined') collected.add(key);
    if (typeof collectedQty !== 'undefined') {
      collectedQty.set(key, { qty: qty, origins: Array.isArray(origins) ? origins.slice() : [] });
    }
  }
}

function flushSlotQueue(key) {
  var q = slotSaveQueues[key];
  if (!q || q.inFlight) return;

  q.inFlight = true;
  q.dirty = false;

  var snapQty = q.targetQty;
  var snapOrigins = q.targetOrigins.slice();
  var kId = q.kId;

  Promise.resolve(saveSlot(key, snapQty, snapOrigins)).then(function (ok) {
    if (ok === false) throw new Error('saveSlot falhou'); // saveSlot não lança: devolve false
    q.lastConfirmed = { qty: snapQty, origins: snapOrigins };
  }).catch(function () {
    // Só reverte se não houver outra alteração mais recente na fila
    if (!q.dirty && q.lastConfirmed) {
      applyCollectionLocal(key, q.lastConfirmed.qty, q.lastConfirmed.origins);
      if (kId) patchOne(kId);
    }
    toast('Não foi possível salvar. Tente de novo.');
  }).finally(function () {
    q.inFlight = false;
    if (q.dirty) {
      flushSlotQueue(key);
    }
  });
}

function setEntryByKey(key, qty, origins, kIdOpt) {
  if (SHARE) return;
  if (String(key).indexOf('mcb:') === 0) {
    var parts = String(key).split(':');
    var mb = anyCustomBinderById(parts[1]);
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

  var nextQty = Math.max(0, Number(qty) || 0);
  var nextOrigins = Array.isArray(origins) ? origins.slice() : [];

  // Fila parada: relê o último estado salvo, que pode ter mudado por fora ("marcar várias", desfazer)
  var queued = slotSaveQueues[key];
  if (!queued || (!queued.inFlight && !queued.dirty)) {
    var prev = entryOf(key);
    slotSaveQueues[key] = {
      inFlight: false,
      dirty: false,
      kId: kIdOpt || null,
      targetQty: nextQty,
      targetOrigins: nextOrigins,
      lastConfirmed: { qty: prev.qty || 0, origins: (prev.origins || []).slice() }
    };
  } else {
    if (kIdOpt) slotSaveQueues[key].kId = kIdOpt;
    slotSaveQueues[key].targetQty = nextQty;
    slotSaveQueues[key].targetOrigins = nextOrigins;
  }

  // 1. Atualiza estado em memória e redesenha a UI na hora (0ms de espera)
  applyCollectionLocal(key, nextQty, nextOrigins);
  if (kIdOpt) patchOne(kIdOpt);

  // 2. Enfileira o envio ao Supabase em segundo plano
  slotSaveQueues[key].dirty = true;
  flushSlotQueue(key);
}

  function setLang(l) {
    progCache = {}; LS.set('lang', l);
    var base = setKey(st.set), reg = REGION_SETS[base], own = !!(reg && reg[l]);
    try { localStorage.setItem('ficLang', own ? 'pt' : l); } catch (e) { }
    if (reg) {
      st.lang = own ? 'pt' : l;
      var target = own ? reg[l] : base;
      if (target !== st.set) { st.set = target; try { history.replaceState(history.state, '', '#' + target); } catch (e) { } }
    } else st.lang = l;
    renderAll();
  }

  function setEntry(n, ver, qty, origins) {
    var c = findCard(n); if (!c || SHARE) return;
    var kId = ck(c), key = keyOf(st.set, c, ver);
    setEntryByKey(key, qty, origins, kId);
  }

  // 19/12/2026: detalhe só para ver (link compartilhado), no visual do site
  function verRO(id, c) {
    return '<div class="fn-vblocks fn-ro">' + slotsOf(id, c).map(function (s) {
      var key = keyOf(id, c, s.ver), e = entryOf(key), totQ = totalQtyOf(key), on = totQ > 0;
      var lines = [];
      if (e.qty > 0) { var m0 = parseOriginsMeta(e.origins); lines.push({ cond: condOf(key), qty: e.qty, grade: m0.grade, variant: m0.variant }); }
      lotsOf(key).forEach(function (l) { if ((Number(l.qty) || 0) > 0) lines.push({ cond: l.cond || '', qty: Number(l.qty), grade: l.grade, variant: l.variant }); });
      var rows = on ? '<ul class="fn-ro-list">' + lines.map(function (it) {
        var tag = it.grade ? '<span class="fn-cond c-grade">' + esc(gradeLabel(it.grade)) + '</span>'
          : it.cond ? '<span class="fn-cond c-' + esc(it.cond) + '">' + esc(it.cond) + '</span>' : '<span class="fn-cond c-none">—</span>';
        var txt = it.grade ? 'Graduada' : it.cond ? condLabel(it.cond) : 'Sem qualidade marcada';
        return '<li>' + tag + '<span class="fn-ro-txt">' + esc(txt) + (it.variant ? '<small>' + esc(it.variant) + '</small>' : '') + '</span><b class="fn-ro-q">×' + it.qty + '</b></li>';
      }).join('') + '</ul>' : '<p class="fn-ro-miss">Ainda não está na coleção.</p>';
      return '<div class="fn-vb fn-ro-vb' + (on ? ' is-on' : '') + '"><div class="fn-vb-h"><span class="fn-vb-n"><b>' + esc(s.ver) + '</b>' + esc(VERSION_NAME[s.ver] || s.ver) + '</span>' +
        '<span class="fn-ro-pill' + (on ? ' is-on' : '') + '">' + (on ? '✓ ' + (totQ > 1 ? totQ + ' cópias' : '1 cópia') : 'Falta') + '</span></div>' + rows + '</div>';
    }).join('') + '</div>';
  }
  function renderGradeBar(grade, extraAttrs) {
    var on = !!grade;
    var opts = function (list, cur, names) {
      return list.map(function (v) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(names ? names[v] : v) + '</option>'; }).join('');
    };
    return '<div class="fn-grade' + (on ? ' is-on' : '') + '">' +
      '<label class="fn-grade-tg"><input type="checkbox" data-grade-field="toggle"' + extraAttrs + (on ? ' checked' : '') + '><span>Carta graduada</span></label>' +
      (on ? '<div class="fn-grade-sel">' +
        '<label><small>Empresa</small><select data-grade-field="e"' + extraAttrs + '>' + opts(GRADERS, grade.e, GRADER_NAME) + '</select></label>' +
        '<label><small>Nota</small><select data-grade-field="n"' + extraAttrs + '><option value="">—</option>' + opts(gradeNotes(grade.e), grade.n) + '</select></label>' +
      '</div>' : '') +
    '</div>';
  }
  function renderVarBar(variant, extraAttrs) {
    var on = !!variant || !!varOpen[extraAttrs];
    return '<div class="fn-grade fn-var' + (on ? ' is-on' : '') + '">' +
      '<label class="fn-grade-tg"><input type="checkbox" data-var-toggle="1"' + extraAttrs + (on ? ' checked' : '') + '><span>Outra variação</span></label>' +
      (on ? '<div class="fn-var-in"><input type="text" maxlength="60" placeholder="Qual? Ex.: assinada pelo ilustrador, textless…" value="' + esc(variant || '') + '" data-grade-field="var"' + extraAttrs + ' aria-label="Qual é a variação desta cópia">' +
        '<div class="fn-var-sug">' + VAR_SUGGEST.map(function (t) { return '<button type="button" class="' + (t === variant ? 'is-on' : '') + '" data-var-pick="' + esc(t) + '"' + extraAttrs + '>' + esc(t) + '</button>'; }).join('') + '</div></div>' : '') +
    '</div>';
  }
  function renderCondBar(curCond, extraAttrs, grade, variant) {
    return '<div class="fn-cond-box"><div class="fn-cond-t">Qualidade</div><div class="fn-cond-list">' +
      CARD_CONDITIONS.map(function (q) {
        var isOn = curCond === q.code;
        return '<button type="button" class="fn-cond-btn' + (isOn ? ' is-on' : '') + '" data-act="setcond"' + extraAttrs + ' data-cond="' + esc(q.code) + '" title="' + esc(q.label + ' · ' + condDiscLabel(q.code)) + '">' + esc(q.code) + '</button>';
      }).join('') +
      '</div><small class="fn-cond-hint">' + (grade ? 'Graduada: vale o preço cheio (sem desconto de qualidade)' : curCond ? esc(condLabel(curCond)) + ' · ' + esc(condDiscLabel(curCond)) : 'Sem qualidade marcada: vale o menor preço NM') + '</small>' +
      renderGradeBar(grade, extraAttrs) + renderVarBar(variant, extraAttrs) + '</div>';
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
    var options = [{ value: '', label: 'Sem origem' }];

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
      // 18/12/2026: o próprio campo é digitável; a lista abaixo sugere e filtra
      '<input type="text" class="origem-field" maxlength="60" autocomplete="off" role="combobox" aria-expanded="false" aria-label="Origem desta cópia" placeholder="Origem (escolha ou digite)" value="' + esc(curOrig) + '" data-orig="' + esc(curOrig) + '" data-origem-input="1"' + (extraAttrs || '') + '>' +
      '<span class="origem-chevron" aria-hidden="true">⌄</span>' +
      '<ul class="origem-menu" role="listbox" hidden>' + menuHtml + '</ul>' +
      '</div>' +
      '</div>';
  }
  function cleanOrigin(v) {
    var t = String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    return t.replace(/^(cond|lot|grade|var):/i, '$1 ');
  }
  function saveWrittenOrigin(inp) {
    if (!inp) return;
    var v = cleanOrigin(inp.value);
    if (v === (inp.dataset.orig || '')) { inp.value = v; return; }
    inp.dataset.orig = v; inp.value = v;
    applyOriginValue(inp.dataset, v);
  }
  function filterOriginMenu(inp) {
    var box = inp.closest('.origem-control'), menu = box && box.querySelector('.origem-menu');
    if (!menu) return;
    var q = inp.value.trim().toLowerCase(), typed = q && q !== (inp.dataset.orig || '').toLowerCase();
    $$('.origem-opcao', menu).forEach(function (li) {
      var v = li.dataset.value || '';
      li.hidden = typed ? (!v || li.textContent.toLowerCase().indexOf(q) < 0) : false;
    });
    menu.classList.toggle('is-empty', !$$('.origem-opcao', menu).some(function (li) { return !li.hidden; }));
  }
  function openOriginMenu(inp) {
    var box = inp.closest('.origem-control'), menu = box && box.querySelector('.origem-menu');
    if (!menu || !menu.hidden) return;
    closeAllOriginMenus();
    filterOriginMenu(inp);
    menu.hidden = false; inp.setAttribute('aria-expanded', 'true');
  }

  function verBlocks(id, c) {
    var kId = ck(c);
    var addCopyStyle = 'padding:4px 8px;font-size:11px;line-height:1.2;width:auto;display:inline-flex;align-items:center;gap:4px;margin-top:8px';
    return '<div class="fn-vblocks">' + slotsOf(id, c).map(function (s) {
      var key = keyOf(id, c, s.ver), e = entryOf(key), lots = lotsOf(key);
      var on = e.qty > 0 || lots.length > 0;
      var at = ' data-n="' + esc(kId) + '" data-ver="' + esc(s.ver) + '"';
      var curCond = condOf(key);
      var metaE = parseOriginsMeta(e.origins);
      var condBar = on ? renderCondBar(curCond, at, metaE.grade, metaE.variant) : '';
      var origBar = on ? renderOriginBar(e.origins, at) : '';

      function qtyInputHtml(kind, val, extraAttrs, ariaLbl) {
 var safeVal = Math.max(0, parseInt(val, 10) || 0);
 return '<input type="number" class="fn-qty-input" inputmode="numeric" min="0" step="1" value="' + safeVal + '" data-qty-input="' + esc(kind) + '"' + extraAttrs + ' aria-label="' + esc(ariaLbl || 'Quantidade de cópias') + '">';
 }

 var extraHtml = lots.map(function (lot, idx) {
 var lotAt = at + ' data-lot="' + idx + '"';
 return '<div class="fn-vb-sub">' +
 '<div class="fn-vb-h"><span class="fn-vb-n"><b>' + esc(s.ver) + '</b>Cópia #' + (idx + 2) + '</span>' +
 '<span class="fn-q">' +
 '<button type="button" data-lotqty="-1"' + lotAt + ' aria-label="Menos uma cópia">−</button>' +
 qtyInputHtml('lot', lot.qty, lotAt, 'Quantidade da condição #' + (idx + 2) + ' de ' + s.ver) +
 '<button type="button" data-lotqty="1"' + lotAt + ' aria-label="Mais uma cópia">+</button>' +
 '<button type="button" data-dellot="1"' + lotAt + ' aria-label="Remover esta condição">×</button>' +
 '</span></div>' +
 renderCondBar(lot.cond, lotAt, lot.grade, lot.variant) +
 renderOriginBar(lot.origins, lotAt) +
 '</div>';
 }).join('');

 var addLotBtn = on
 ? '<button type="button" class="fn-btn is-alt fn-vb-addlot" data-act="addlot"' + at + ' title="Mais uma cópia desta versão com outra qualidade, graduação ou origem">+ Cópia com outra qualidade</button>'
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
 var nextOrig = buildOriginsMeta(promoted.origins, promoted.cond, metaQ.lots, promoted);
 setEntry(dataset.n, dataset.ver, promoted.qty, nextOrig);
 } else {
 var nextOrigQ = q > 0 ? buildOriginsMeta(metaQ.plain, metaQ.cond, metaQ.lots, metaQ) : [];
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
return (s.st === 'have' ? '✅' : s.st === 'part' ? '🟡' : '❌') + ' ' + (icons[c.type || ''] || '🃏') + ' *' + cardNumFmt(c, id) + '* ' + i18n(c, id).name + (c.rare ? ' _(' + rareLabel(c.rare) + ')_' : '') + (multi ? ' _(' + setLabelOf(c._set).split('—')[0].trim() + ')_' : '') + ' [' + parts + ']' + (dp ? ' — 💰 ' + money(dp) : '');    });
    var pct = slotsTotal ? Math.round(slotsCol / slotsTotal * 100) : 0;
    var head = '🎩✨ *' + label + '* ✨🎩\n' + filterLabel() + (st.q ? ' · busca: "' + st.q + '"' : '') + '\n📅 ' + new Date().toLocaleDateString('pt-BR') + '\n━━━━━━━━━━━━━━━━━━';
    return head + '\n' + rows.join('\n') + '\n━━━━━━━━━━━━━━━━━━\n📦 Cartas completas: *' + complete + '/' + rows.length + '*\n🎯 Versões (master set): *' + slotsCol + '/' + slotsTotal + '* (' + pct + '%)';
  }
  function openActions() {
    var n = cur.view.length;
    var shareImgBtn = '<button type="button" class="fn-act" data-act="shareimg"><span class="em">' + I('image', 20) + '</span><span><b>Gerar imagem do fichário</b><small>Cria uma imagem única com as cartas (coletadas, faltantes ou todas) para baixar ou enviar</small></span></button>';
    var bulkCondBtn = '<button type="button" class="fn-act" data-act="bulkcond"><span class="em">' + I('tag', 20) + '</span><span><b>Qualidade em lote</b><small>Define M, NM, SP, MP, HP ou D nas cópias visíveis: só as sem qualidade, todas ou trocando uma por outra (dá para desfazer)</small></span></button>';
    var unbulkToolBtn = '<button type="button" class="fn-act" data-act="unbulk"><span class="em">' + I('x', 20) + '</span><span><b>Desmarcar várias de uma vez</b><small>Base set, secretas, tudo ou uma raridade: desmarca as cartas visíveis coletadas (dá para desfazer)</small></span></button>';

    if (isDex(st.set)) {
      var nv = dexVisible().length;
      openSheet('<div class="fn-acts">' +
        '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar Pokédex</b><small>Link e QR code só para ver; os slots que faltam aparecem com a arte do Pokémon</small></span></button>' +
        '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + nv + ' espécie' + (nv === 1 ? '' : 's') + ' como estão na tela, com ✅ e ❌, pronto para colar no WhatsApp</small></span></button>' +
        shareImgBtn +
      '<button type="button" class="fn-act" data-act="dexfill"><span class="em">' + I('sparkles', 20) + '</span><span><b>Preencher slots vazios</b><small>Escolhe uma carta para cada slot sem carta (a mais valiosa que você tem, ou a mais barata). Não mexe nas que você já escolheu</small></span></button>' +
      '<button type="button" class="fn-act" data-act="bulk"><span class="em">' + I('check', 20) + '</span><span><b>Marcar várias de uma vez</b><small>Tudo ou uma raridade: marca como coletadas as cartas visíveis nesta Pokédex (dá para desfazer)</small></span></button>' +
      '<button type="button" class="fn-act" data-act="unbulk"><span class="em">' + I('x', 20) + '</span><span><b>Desmarcar várias de uma vez</b><small>Tudo ou uma raridade: desmarca as cartas visíveis coletadas nesta Pokédex (dá para desfazer)</small></span></button>' +
      bulkCondBtn +
      extraTools() + '</div>', 'Ferramentas');
    return;
  }
  if (isPk(st.set)) {
    openSheet('<div class="fn-acts"><button type="button" class="fn-act" data-act="pkedit"><span class="em">' + I('pencil', 20) + '</span><span><b>Editar posições</b><small>Escolher, trocar e tirar cartas dos slots, e adicionar páginas</small></span></button>' +
      '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar fichário</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
      shareImgBtn +
      '<button type="button" class="fn-act" data-act="cbedit"><span class="em">' + I('settings', 20) + '</span><span><b>Nome / excluir</b><small>Renomear ou excluir este fichário</small></span></button>' + extraTools() + '</div>', 'Ferramentas');
    return;
  }
  if (isCb(st.set)) {
    var isManualCbTool = cur.binder && cbType(cur.binder) === 'manual';
    var hasCardsInCb = isManualCbTool && Array.isArray(cur.binder.card_ids) && cur.binder.card_ids.length > 0;
    var batchAddToolBtn = isManualCbTool
      ? '<button type="button" class="fn-act" data-act="cbbatch" data-bid="' + esc(cur.binder.id) + '"><span class="em">' + I('plus', 20) + '</span><span><b>Adicionar cartas em lote</b><small>Adiciona todas as cartas de uma coleção principal ou por nome de Pokémon</small></span></button>'
      : '';
    var batchRemToolBtn = hasCardsInCb
      ? '<button type="button" class="fn-act" data-act="cbbatchrem" data-bid="' + esc(cur.binder.id) + '"><span class="em">' + I('trash', 20) + '</span><span><b>Remover cartas em lote</b><small>Remove todas as cartas de uma coleção, por nome de Pokémon ou todas do fichário (dá para desfazer)</small></span></button>'
      : '';
    openSheet('<div class="fn-acts">' +
      batchAddToolBtn +
      batchRemToolBtn +
      (isManualCbTool && cbMergeSources(cur.binder).length ? '<button type="button" class="fn-act" data-act="cbmerge"><span class="em">' + I('layers', 20) + '</span><span><b>Mesclar com outro fichário</b><small>Junta neste as cartas e marcações de outro fichário personalizado</small></span></button>' : '') +
      (isManualCbTool && !DEMO ? '<button type="button" class="fn-act" data-act="coop"><span class="em">' + I('share', 20) + '</span><span><b>' + (coopC[cur.binder.id] ? 'Fichário cooperativo' : 'Cooperar com outra pessoa') + '</b><small>' + (coopC[cur.binder.id] ? 'Ver as pessoas, gerar o link de convite ou sair' : 'Gera um link para até 4 pessoas marcarem e editarem este fichário com você') + '</small></span></button>' : '') +
      '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar fichário</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
      '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + n + ' carta' + (n === 1 ? '' : 's') + ' como estão na tela, pronto para colar no WhatsApp</small></span></button>' +
      shareImgBtn +
      '<button type="button" class="fn-act" data-act="bulk"><span class="em">' + I('check', 20) + '</span><span><b>Marcar várias de uma vez</b><small>Marca como coletadas as cartas visíveis deste fichário</small></span></button>' +
      unbulkToolBtn +
      bulkCondBtn +
      '<button type="button" class="fn-act" data-act="cbedit"><span class="em">' + I('pencil', 20) + '</span><span><b>Editar fichário</b><small>Nome, cor ou excluir</small></span></button>' + extraTools() + '</div>', 'Ferramentas');
    return;
  }
  openSheet('<div class="fn-acts">' +
    '<button type="button" class="fn-act" data-act="share"><span class="em">' + I('link', 20) + '</span><span><b>Compartilhar coleção</b><small>Gera um link (e QR code) só para ver, sem precisar de login</small></span></button>' +
    '<button type="button" class="fn-act" data-act="copy"><span class="em">' + I('clipboard', 20) + '</span><span><b>Copiar lista (texto)</b><small>' + n + ' carta' + (n === 1 ? '' : 's') + ' como estão na tela, pronto para colar no WhatsApp</small></span></button>' +
    shareImgBtn +
    '<button type="button" class="fn-act" data-act="bulk"><span class="em">' + I('check', 20) + '</span><span><b>Marcar várias de uma vez</b><small>Base set, secretas, tudo ou uma raridade: marca como coletadas as cartas visíveis (dá para desfazer)</small></span></button>' +
    unbulkToolBtn +
    bulkCondBtn +
    extraTools() +
    '</div>', 'Ferramentas');
 }
 function extraTools() {
 return '';
 }
  // 22/12/2026: filtros ativos podem ir junto no link (parâmetros f_* na URL, aplicados por quem abre)
  function defaultSort() { return isCb(st.set) ? 'dex' : 'num'; }
  function activeFilters() {
    var out = [], sel = $('#fn-sort');
    if (st.status !== 'all') out.push({ k: 'f_st', v: st.status, t: st.status === 'miss' ? 'Só faltantes' : 'Só coletadas' });
    if (st.cond) out.push({ k: 'f_qc', v: st.cond, t: 'Qualidade ' + st.cond });
    if (st.q) out.push({ k: 'f_q', v: st.q.slice(0, 60), t: 'Busca “' + st.q.slice(0, 30) + '”' });
    if (st.artist) out.push({ k: 'f_ar', v: st.artist.slice(0, 80), t: 'Artista ' + st.artist });
    if (!isDex(st.set) && !isPk(st.set) && st.sort && st.sort !== defaultSort()) {
      var o = sel && sel.querySelector('option[value="' + st.sort + '"]');
      out.push({ k: 'f_or', v: st.sort, t: 'Ordem: ' + (o ? o.textContent : st.sort) });
    }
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
      if ((v = q.get('f_st')) && /^(miss|have)$/.test(v)) st.status = v;
      if ((v = q.get('f_qc')) && CARD_CONDITIONS.some(function (c) { return c.code === v; })) st.cond = v;
      if ((v = q.get('f_q'))) { st.q = v.slice(0, 60); var qi = $('#fn-q'); if (qi) qi.value = st.q; }
      if ((v = q.get('f_ar'))) st.artist = v.slice(0, 80);
      if ((v = q.get('f_or')) && /^[a-z-]{2,12}$/.test(v)) st.sort = v;
    } catch (e) { }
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
      filtersBoxHtml() +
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
      if (isCb(st.set) || isPk(st.set)) {
        var mOwned = isManualStandaloneBinder(cur.binder) ? manualMapOf(cur.binder) : {};
        shareCards = shareCards.concat([{
          _manual_meta: true,
          bid: String(cur.binder.id),
          owned: mOwned,
          progMode: getProgMode(st.set)
        }]);
      }
      var payload = isDex(st.set)
        ? { user_id: uid(), view_mode: 'grid', layout: layout, card_ids: dexShareRefs(), binder_name: cur.binder.name }
        : (isCb(st.set) || isPk(st.set)) ? { user_id: uid(), view_mode: 'grid', layout: layout, card_ids: shareCards, binder_name: cur.binder.name }
          : { user_id: uid(), set_key: isLangCopy(st.set) ? st.set : setKey(st.set) + langSfx(st.set), view_mode: mode, layout: layout };
      var r = await sbClient.from('binder_shares').insert(payload).select('token').single();
      if (r.error || !r.data) throw new Error('x');
      shareUrl = withFilters(new URL('?s=' + r.data.token, location.href).href);
      $('#fn-share-url').value = shareUrl; $('#fn-share-out').hidden = false; go.hidden = true;
      var qr = $('#fn-share-qr'); if (qr && window.QRCode) QRCode.toCanvas(qr, shareUrl, { width: 220, margin: 1, color: { dark: '#24211c', light: '#ffffff' } }, function () { });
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

  // ── Compartilhar como Imagem Única (Grade de Cartas) ──────────
  function collectItemsForImage(filterMode) {
    var id = st.set;
    var items = [];
    var condRank = { M: 0, NM: 1, SP: 2, MP: 3, HP: 4, D: 5 };

    function metaFromKeys(keys) {
      var qty = 0;
      var conds = [];
      (keys || []).forEach(function (k) {
        if (!k) return;
        qty += totalQtyOf(k);
        var cd = condOf(k);
        if (cd && conds.indexOf(cd) < 0) conds.push(cd);
        lotsOf(k).forEach(function (l) {
          if (l.cond && conds.indexOf(l.cond) < 0) conds.push(l.cond);
        });
      });
      conds.sort(function (a, b) {
        return (condRank[a] != null ? condRank[a] : 99) - (condRank[b] != null ? condRank[b] : 99);
      });
      return { qty: qty, conds: conds };
    }

    if (isDex(id)) {
      cur.species.forEach(function (sp) {
        var c = cur.byDex[dexSlotKeyOf(sp)];
        var owned = c ? dexOwned(c) : false;
        if (filterMode === 'have' && !owned) return;
        if (filterMode === 'miss' && owned) return;
        var imgUrl = c ? imgSrc(cur.d, id, c, false) : dexArt(sp.dex, sp.sprite);
        var code = '#' + sp.dex + (c ? ' · ' + setLabelOf(c._set).split('—')[0].trim() : '');
        var keys = [];
        if (c) {
          slotsOf(id, c).forEach(function (s) {
            keys.push(keyOf(id, c, s.ver));
          });
        }
        var meta = metaFromKeys(keys);
        items.push({
          name: c ? i18n(c, id).name : sp.name,
          code: code,
          img: imgUrl,
          owned: owned,
          isEmptyDex: !c,
          qty: meta.qty,
          conds: meta.conds
        });
      });
      return items;
    }

 if (isPk(id) && cur.pk) {
      cur.pk.pages.forEach(function (pg) {
        pg.forEach(function (sl) {
          if (!sl || !sl.c) return;
          var k = keyOf(id, sl.c, sl.r.ver);
          var owned = has(k);
          if (filterMode === 'have' && !owned) return;
          if (filterMode === 'miss' && owned) return;
          var meta = metaFromKeys([k]);
          items.push({
            name: i18n(sl.c, '').name,
            code: setLabelOf(sl.c._set).split('—')[0].trim() + ' ' + cardNumFmt(sl.c) + ' · ' + sl.r.ver,
            img: imgSrc(null, '', sl.c, false),
            owned: owned,
            qty: meta.qty,
            conds: meta.conds
          });
        });
      });
      return items;
    }

    var isCardMode = getProgMode(id) === 'cards';
    cur.cards.forEach(function (c) {
      var s = stateOf(id, c);
      var owned = isCardMode ? (s.have > 0) : (s.tot > 0 && s.st === 'have');
      if (filterMode === 'have' && !owned) return;
      if (filterMode === 'miss' && owned) return;
      var sid = sidOf(id, c);
      var setPrefix = isCb(id) ? (setLabelOf(sid).split('—')[0].trim() + ' ') : '';
      var keys = slotsOf(id, c).map(function (sl) { return keyOf(id, c, sl.ver); });
      var meta = metaFromKeys(keys);
      items.push({
        name: i18n(c, id).name,
        code: setPrefix + cardNumFmt(c, id),
        img: imgSrc(cur.d, id, c, false),
        owned: owned,
        qty: meta.qty,
        conds: meta.conds
      });
    });
    return items;
  }

 function calcSquareGridCols(totalItems) {
    if (totalItems <= 1) return 1;
    if (totalItems === 2) return 2;
    if (totalItems <= 4) return 2;
    // Compensa a altura maior da carta (~1.57x a largura) para aproximar largura e altura do canvas (1:1)
    var idealCols = Math.round(Math.sqrt(totalItems * 1.45));
    return Math.max(3, Math.min(12, idealCols));
  }

  function doShareImg() {
    var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
    var title = (isDex(st.set) || isCb(st.set) || isPk(st.set)) && cur.binder
      ? plainName(cur.binder.name)
      : (cat.label || st.set);

    var html =
      '<div class="fn-form">' +
        '<p class="fn-note">Gera uma imagem única em alta qualidade com as cartas de <b>' + esc(title) + '</b> em grade quadrada automática.</p>' +
        '<label>Quais cartas incluir' +
          '<select id="fn-simg-filter">' +
            '<option value="miss"' + (st.status === 'miss' ? ' selected' : '') + '>Só faltantes</option>' +
            '<option value="have"' + (st.status === 'have' ? ' selected' : '') + '>Só coletadas</option>' +
            '<option value="all"' + (st.status === 'all' ? ' selected' : '') + '>Todas (coletadas e faltantes)</option>' +
          '</select>' +
        '</label>' +
        '<div id="fn-simg-opts" style="display:flex;flex-direction:column;gap:8px">' +
          '<label class="fn-dp-own" style="display:flex;align-items:center;gap:8px;cursor:pointer">' +
            '<input type="checkbox" id="fn-simg-qty" checked>' +
            '<span>Mostrar quantidade de cartas (ex.: ×2)</span>' +
          '</label>' +
          '<label class="fn-dp-own" style="display:flex;align-items:center;gap:8px;cursor:pointer">' +
            '<input type="checkbox" id="fn-simg-cond" checked>' +
            '<span>Mostrar tag de qualidade (M, NM, SP…)</span>' +
          '</label>' +
        '</div>' +
        '<div class="fn-warn" id="fn-simg-info"></div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
          '<button type="button" class="fn-btn" id="fn-simg-go" data-act="shareimgrun">' + I('download', 14) + ' Baixar PNG</button>' +
          '<button type="button" class="fn-btn is-alt" id="fn-simg-copy" data-act="shareimgcopy">' + I('copy', 14) + ' Copiar imagem</button>' +
        '</div>' +
      '</div>';

    openSheet(html, 'Gerar imagem do fichário');

    var upd = function () {
      var mode = $('#fn-simg-filter').value;
      var list = collectItemsForImage(mode);
      var info = $('#fn-simg-info');
      var go = $('#fn-simg-go');
      var optsBox = $('#fn-simg-opts');
      var qtyChk = $('#fn-simg-qty');
      var condChk = $('#fn-simg-cond');

      var isMissOnly = mode === 'miss';
      if (optsBox) optsBox.style.opacity = isMissOnly ? '0.45' : '1';
      if (qtyChk) qtyChk.disabled = isMissOnly;
      if (condChk) condChk.disabled = isMissOnly;

    var copyBtn = $('#fn-simg-copy');
      if (!list.length) {
        info.innerHTML = 'Nenhuma carta encontrada neste filtro.';
        go.disabled = true;
        if (copyBtn) copyBtn.disabled = true;
      } else {
        var autoCols = calcSquareGridCols(list.length);
        var autoRows = Math.ceil(list.length / autoCols);
        info.innerHTML = 'Serão renderizadas <b>' + list.length + '</b> carta' + (list.length === 1 ? '' : 's') +
          ' (grade automática <b>' + autoCols + '×' + autoRows + '</b>).';
        go.disabled = false;
        if (copyBtn) copyBtn.disabled = false;
      }
    };
    $('#fn-simg-filter').addEventListener('change', upd);
    upd();
  }
  function toCorsSafeCanvasUrl(url) {
    if (!url) return '';
    // URLs relativas, data: ou blob: já estão na mesma origem
    if (!/^https?:\/\//i.test(url)) return url;
    try {
      var u = new URL(url, location.href);
      if (u.origin === location.origin) return u.href;
      // Roteia imagens externas via proxy público com CORS habilitado (wsrv.nl)
      return 'https://wsrv.nl/?url=' + encodeURIComponent(u.href) + '&output=png';
    } catch (e) {
      return url;
    }
  }

  function withCorsTag(src, attempt) {
    if (!src || /^(data:|blob:)/i.test(src)) return src;
    var sep = src.indexOf('?') >= 0 ? '&' : '?';
    return attempt > 0 ? (src + sep + '_cors_retry=' + attempt) : (src + sep + '_cors=1');
  }

  function loadImgForCanvas(url) {
    return new Promise(function (resolve) {
      if (!url) { resolve(null); return; }

      function tryLoad(src, timeoutMs, nextFallback) {
        var done = false;
        var img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';

        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          img.onload = img.onerror = null;
          if (nextFallback) nextFallback();
          else resolve(null);
        }, timeoutMs);

        img.onload = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
          else if (nextFallback) nextFallback();
          else resolve(null);
        };
        img.onerror = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (nextFallback) nextFallback();
          else resolve(null);
        };
        img.src = src;
      }

      var proxied = toCorsSafeCanvasUrl(url);
      if (proxied && proxied !== url) {
        // 1º tenta via proxy CORS (timeout 6s); se falhar/atrasar, tenta URL original com CORS
        tryLoad(withCorsTag(proxied, 0), 6000, function () {
          tryLoad(withCorsTag(url, 1), 6000, null);
        });
      } else {
        tryLoad(withCorsTag(url, 0), 6000, null);
      }
    });
  }

  function triggerBlobDownload(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 10000);
  }

  async function runShareImg(outputMode) {
    var actionMode = outputMode || 'download'; // 'download' | 'copy'
    var filterSel = $('#fn-simg-filter');
    var go = $('#fn-simg-go');
    var copyBtn = $('#fn-simg-copy');
    if (!filterSel || !go) return;

    var mode = filterSel.value;
    var showQty = mode !== 'miss' && !!(($('#fn-simg-qty') || {}).checked);
    var showCond = mode !== 'miss' && !!(($('#fn-simg-cond') || {}).checked);
    var COND_COLORS = {
      M:  { bg: '#06d6a0', fg: '#0a0b10' },
      NM: { bg: '#22c55e', fg: '#0a0b10' },
      SP: { bg: '#3b82f6', fg: '#ffffff' },
      MP: { bg: '#f59e0b', fg: '#0a0b10' },
      HP: { bg: '#f97316', fg: '#0a0b10' },
      D:  { bg: '#ef4444', fg: '#ffffff' }
    };
    var items = collectItemsForImage(mode);
    if (!items.length) { toast('Nenhuma carta para gerar.'); return; }

    var cols = calcSquareGridCols(items.length);

    go.disabled = true;
    go.textContent = 'Carregando imagens (0/' + items.length + ')…';

    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;

      // Carrega imagens em lotes de 12 para não travar a rede
      var loadedImgs = new Array(items.length);
      for (var i = 0; i < items.length; i += 12) {
        var batch = items.slice(i, i + 12);
        var resBatch = await Promise.all(batch.map(function (it) { return loadImgForCanvas(it.img); }));
        for (var j = 0; j < resBatch.length; j++) {
          loadedImgs[i + j] = resBatch[j];
        }
        go.textContent = 'Carregando imagens (' + Math.min(items.length, i + 12) + '/' + items.length + ')…';
      }

      go.textContent = 'Montando grade…';

      // Dimensões base da grade (proporção mais quadrada e espaçamento com maior respiro)
      var pad = 36;
      var headerH = 88;
      var footerH = 44;
      var gapX = 24;
      var gapY = 28;
      var cardW = 200;
      var labelH = 36;

      var rows = Math.ceil(items.length / cols);

      // Protege contra limite máximo de largura/altura do <canvas> em navegadores
      var maxCanvasSide = 15000;
      var estCellH = Math.round(cardW * 1.395) + labelH;
      var estCw = pad * 2 + cols * cardW + (cols - 1) * gapX;
      var estCh = headerH + rows * estCellH + (rows - 1) * gapY + footerH;
      var maxEst = Math.max(estCw, estCh);

      if (maxEst > maxCanvasSide && rows > 0 && cols > 0) {
        var scale = maxCanvasSide / maxEst;
        cardW = Math.max(54, Math.floor(cardW * scale));
        gapX = Math.max(8, Math.round(gapX * scale));
        gapY = Math.max(10, Math.round(gapY * scale));
      }

      var cardImgH = Math.round(cardW * 1.395); // Proporção padrão carta Pokémon (63x88mm)
      var cellH = cardImgH + labelH;

      var cw = pad * 2 + cols * cardW + (cols - 1) * gapX;
      var ch = headerH + rows * cellH + (rows - 1) * gapY + footerH;

      var cv = document.createElement('canvas');
      cv.width = cw;
      cv.height = ch;
      var ctx = cv.getContext('2d');

      // Fundo escuro elegante
      var bg = ctx.createLinearGradient(0, 0, 0, ch);
      bg.addColorStop(0, '#141726');
      bg.addColorStop(1, '#0a0b10');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cw, ch);

      // Cabeçalho
      var cat = SET_CATALOG.filter(function (x) { return x.id === setKey(st.set); })[0] || {};
      var title = (isDex(st.set) || isCb(st.set) || isPk(st.set)) && cur.binder
        ? plainName(cur.binder.name)
        : (cat.label || st.set);
      var filterTxt = mode === 'have' ? 'COLETADAS' : mode === 'miss' ? 'FALTANTES' : 'TODAS AS CARTAS';

      ctx.textBaseline = 'top';
      ctx.fillStyle = '#ffffff';
      ctx.font = "700 28px 'Bebas Neue', sans-serif";
      ctx.fillText(String(title).toUpperCase().slice(0, 48), pad, 22);

      ctx.fillStyle = mode === 'have' ? '#06d6a0' : mode === 'miss' ? '#ff5d73' : '#ffd166';
      ctx.font = "700 14px 'Space Mono', monospace";
      ctx.fillText(filterTxt + ' · ' + items.length + (items.length === 1 ? ' CARTA' : ' CARTAS'), pad, 54);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#8b92ab';
      ctx.font = "700 14px 'Space Mono', monospace";
      ctx.fillText('MYDECK TCG', cw - pad, 28);
      ctx.textAlign = 'left';

      // Desenha cada carta na grade
      items.forEach(function (it, idx) {
        var col = idx % cols;
        var row = Math.floor(idx / cols);
        var x = pad + col * (cardW + gapX);
        var y = headerH + row * (cellH + gapY);

        // Moldura / slot da carta
        rrect(ctx, x, y, cardW, cardImgH, 10);
        ctx.fillStyle = '#1c2033';
        ctx.fill();

        var img = loadedImgs[idx];
        ctx.save();
        rrect(ctx, x, y, cardW, cardImgH, 10);
        ctx.clip();

        // No modo "Todas", deixa as faltantes levemente opacas para destacar as coletadas
        //if (mode === 'all' && !it.owned) {
        //  ctx.globalAlpha = 0.42;
        //}

        if (img) {
          ctx.drawImage(img, x, y, cardW, cardImgH);
        } else {
          ctx.fillStyle = '#252a42';
          ctx.fillRect(x, y, cardW, cardImgH);
          ctx.fillStyle = '#9aa1b9';
          ctx.font = "12px sans-serif";
          ctx.textAlign = 'center';
          ctx.fillText(it.name.slice(0, 20), x + cardW / 2, y + cardImgH / 2);
          ctx.textAlign = 'left';
        }
        ctx.restore();

        // Selo de status no canto superior direito quando exibir "Todas"
        if (mode === 'all') {
          var badgeR = Math.max(8, Math.round(12 * (cardW / 180)));
          var bx = x + cardW - badgeR - 6;
          var by = y + badgeR + 6;
          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fillStyle = it.owned ? '#06d6a0' : '#ff5d73';
          ctx.fill();
          ctx.fillStyle = '#0a0b10';
          ctx.font = '700 ' + Math.max(10, Math.round(13 * (cardW / 180))) + 'px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(it.owned ? '✓' : '✕', bx, by + 1);
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
        }

        // Badge de quantidade no canto inferior direito (troque > 0 por > 1 se não quiser mostrar ×1)
        var reservedRightW = 0;
        if (showQty && it.qty > 0) {
          var qScale = cardW / 180;
          var qFont = Math.max(11, Math.round(14 * qScale));
          var qTxt = '×' + it.qty;
          ctx.font = "700 " + qFont + "px 'Space Mono', monospace";
          var qPadX = Math.max(6, Math.round(8 * qScale));
          var qH = Math.max(20, Math.round(24 * qScale));
          var qW = Math.ceil(ctx.measureText(qTxt).width) + qPadX * 2;
          var qx = x + cardW - qW - 6;
          var qy = y + cardImgH - qH - 6;

          rrect(ctx, qx, qy, qW, qH, Math.round(6 * qScale));
          ctx.fillStyle = 'rgba(10, 11, 16, 0.9)';
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = 'rgba(255, 209, 102, 0.6)';
          ctx.stroke();

          ctx.fillStyle = '#ffd166';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(qTxt, qx + qW / 2, qy + qH / 2 + 0.5);
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';

          reservedRightW = qW + 6;
        }

        // Tags de qualidade no canto inferior esquerdo da carta
        if (showCond && it.conds && it.conds.length) {
          var cScale = cardW / 180;
          var cFont = Math.max(10, Math.round(12.5 * cScale));
          var cPadX = Math.max(5, Math.round(7 * cScale));
          var cH = Math.max(19, Math.round(23 * cScale));
          var cGap = Math.max(4, Math.round(5 * cScale));
          var cx = x + 6;
          var cy = y + cardImgH - cH - 6;
          var maxRightX = x + cardW - 6 - reservedRightW;

          ctx.font = "700 " + cFont + "px 'Space Mono', monospace";
          it.conds.forEach(function (cd) {
            var pal = COND_COLORS[cd] || { bg: '#2b3048', fg: '#ffffff' };
            var cW = Math.ceil(ctx.measureText(cd).width) + cPadX * 2;
            if (cx + cW > maxRightX) return;

            rrect(ctx, cx, cy, cW, cH, Math.round(5 * cScale));
            ctx.fillStyle = pal.bg;
            ctx.fill();

            ctx.fillStyle = pal.fg;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(cd, cx + cW / 2, cy + cH / 2 + 0.5);

            cx += cW + cGap;
          });
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
        }

        // Legenda abaixo da carta (Número/Código + Nome)
        var codeFontSize = Math.max(9, Math.round(11 * (cardW / 180)));
        ctx.fillStyle = '#e2e6f3';
        ctx.font = "700 " + codeFontSize + "px 'Space Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText(String(it.code).slice(0, 24), x + cardW / 2, y + cardImgH + 6);

        ctx.fillStyle = '#8b92ab';
        ctx.font = codeFontSize + "px sans-serif";
        ctx.fillText(String(it.name).slice(0, 26), x + cardW / 2, y + cardImgH + 20);
        ctx.textAlign = 'left';
      });

      // Rodapé
      ctx.fillStyle = '#565d74';
      ctx.font = "12px 'Space Mono', monospace";
      ctx.fillText('mydecktcg.com.br · ' + new Date().toLocaleDateString('pt-BR'), pad, ch - 24);

      var blob = await new Promise(function (r) {
        try { cv.toBlob(r, 'image/png'); } catch (e) { r(null); }
      });
      if (!blob) throw new Error('Falha ao exportar PNG (imagem bloqueada por CORS ou canvas grande demais)');
      if (window.mdLogImage) window.mdLogImage('fichario');

      var fileName = 'mydeck-' + String(st.set).replace(/[^\w-]/g, '_') + '-' + mode + '.png';

      if (actionMode === 'copy') {
        if (navigator.clipboard && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          closeSheet();
          toast('Imagem copiada para a área de transferência!');
          return;
        }
        // Fallback caso o navegador não suporte copiar imagem binária
        triggerBlobDownload(blob, fileName);
        closeSheet();
        toast('Seu navegador não permite copiar imagem direto — baixei o PNG.');
        return;
      }

      // Modo download direto (funciona tanto no desktop quanto no celular sem abrir share sheet)
      triggerBlobDownload(blob, fileName);
      closeSheet();
      toast('Imagem gerada e baixada!');
    } catch (err) {
      console.error('[shareimg]', err);
      toast('Não foi possível gerar a imagem (bloqueio de imagem externa ou excesso de cartas).');
      var icoFn = typeof I === 'function' ? I : function () { return ''; };
      if (go && document.body.contains(go)) {
        go.disabled = false;
        go.innerHTML = icoFn('download', 14) + ' Baixar PNG';
      }
      if (copyBtn && document.body.contains(copyBtn)) {
        copyBtn.disabled = false;
        copyBtn.innerHTML = icoFn('copy', 14) + ' Copiar imagem';
      }
    }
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
      else if (isDex(st.set)) {
        var dexCardsForPrint = dexVisible().map(function (x) { return x.c; }).filter(Boolean);
        Promise.resolve(printBinder(dexCardsForPrint.map(function (c) { return Object.assign({}, c, { _setId: c._set }); }), function (c) { return c._setId; }, cur.binder.name, only));
      }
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
  function bulkVisibleCards() {
    if (isDex(st.set)) {
      return dexVisible().map(function (x) { return x.c; }).filter(Boolean);
    }
    return cur.view || [];
  }

  function doBulk() {
    if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
    var cardsList = bulkVisibleCards();
    if (!cardsList.length) { toast('Nenhuma carta visível para marcar.'); return; }
    var rs = {}; cardsList.forEach(function (c) { if (c.rare) rs[c.rare] = (rs[c.rare] || 0) + 1; });
    var keys = Object.keys(rs).sort(function (a, b) { return rareRank(b) - rareRank(a); });
    var nBase = cardsList.filter(bulkMatch('g:base')).length, nSec = cardsList.filter(bulkMatch('g:sec')).length;
    var pl = function (n) { return ' (' + n + ' carta' + (n > 1 ? 's' : '') + ')'; };
    var opts = '';
    if (!isDex(st.set) && nBase && nSec) opts += '<option value="g:base">Base set inteiro' + pl(nBase) + '</option><option value="g:sec">Secretas' + pl(nSec) + '</option>';
    opts += '<option value="g:all">Tudo que está na tela' + pl(cardsList.length) + '</option>';
    if (keys.length) opts += '<option disabled>— ou por raridade —</option>' + keys.map(function (k) { return '<option value="r:' + esc(k) + '">' + esc(rareLabel(k)) + pl(rs[k]) + '</option>'; }).join('');
    var body = '<div class="fn-form"><label>O que marcar<select id="fn-bulk-r">' + opts + '</select></label>' +
      '<div class="fn-warn" id="fn-bulk-info"></div><button type="button" class="fn-btn" id="fn-bulk-go" data-act="bulkrun">Marcar como coletadas</button><button type="button" class="fn-btn is-alt" data-close>Cancelar</button></div>';
    openSheet(body, 'Marcar várias de uma vez');
    var bid = isDex(st.set) ? ((cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared') : '';
    var isFormas = isDex(st.set) && cur.binder && cur.binder.filter_config && cur.binder.filter_config.type === 'formasdex';
    var itemLabel = isDex(st.set) ? (isFormas ? 'forma' : 'espécie') : 'carta';
    var itemLabelPl = isDex(st.set) ? (isFormas ? 'formas' : 'espécies') : 'cartas';
    var upd = function () {
      var r = $('#fn-bulk-r').value, n = 0, cards = 0;
      cardsList.filter(bulkMatch(r)).forEach(function (c) {
        var t = 0, mkKey = bulkSlotKey(st.set, c, bid);
        slotsOf(st.set, c).forEach(function (x) { if (!has(mkKey(x.ver))) t++; });
        if (t) cards++; n += t;
      });
      $('#fn-bulk-info').innerHTML = n ? 'Vai marcar <b>' + n + (n > 1 ? ' versões' : ' versão') + '</b> em <b>' + cards + ' ' + (cards > 1 ? itemLabelPl : itemLabel) + '</b> como coletadas (1 cópia cada). Só as cartas que estão visíveis agora, respeitando busca e filtros.' : 'Todas as cartas visíveis dessa opção já estão marcadas.';
      $('#fn-bulk-go').disabled = !n;
    };
    $('#fn-bulk-r').addEventListener('change', upd); upd();
  }
  // "Marcar várias" grava a MESMA chave que a marcação carta a carta (keyOf); prefixar aqui
  // (ex.: 'col:me04:me04:015:F') deixava a carta sem aparecer como coletada.
  function bulkSlotKey(id, c, bid) {
    var sid = sidOf(id, c);
    return function (ver) {
      if (isDex(id)) return resolveDexKey(bid, sid, c.n, ver, c._formId) || keyOf(id, c, ver);
      return keyOf(id, c, ver);
    };
  }

  function invalidateProgScope(scopeId) {
    Object.keys(progCache).forEach(function (k) {
      if (!scopeId || k.indexOf(scopeId + ':') === 0) delete progCache[k];
    });
  }

  function clearProgFor(setId) {
    if (!setId) return;
    var baseId = setKey(setId);
    delete progCache[setId];
    delete progCache[baseId];
    delete progCache[setId + ':slots'];
    delete progCache[setId + ':cards'];
    delete progCache[baseId + ':slots'];
    delete progCache[baseId + ':cards'];
  }

  async function runBulk() {
    var sel = $('#fn-bulk-r'); if (!sel) return; var rare = sel.value, id = st.set, keys = [], seen = {};
    var bid = isDex(id) ? ((cur.binder && cur.binder.id) || String(id).replace(/^dex:/, '') || 'shared') : '';
    bulkVisibleCards().filter(bulkMatch(rare)).forEach(function (c) {
      var mkKey = bulkSlotKey(id, c, bid);
      slotsOf(id, c).forEach(function (x) {
        var k = mkKey(x.ver);
        if (!seen[k] && !has(k)) { seen[k] = true; keys.push(k); }
      });
    });
    if (!keys.length) { toast('Já estão todas marcadas.'); closeSheet(); return; }
    var go = $('#fn-bulk-go'); if (go) { go.disabled = true; go.textContent = 'Marcando…'; }
    if (DEMO) { keys.forEach(function (k) { demoSet.add(k); }); closeSheet(); clearProgFor(id); dropMultiProg(); renderAll(); bulkDone(keys, keys.length, false); return; }
    if (!loggedIn()) { toast('Entre no MyDeck para marcar suas cartas.'); closeSheet(); return; }
    var mb = activeManualBinder(id);
    if (mb) {
      var mapBulk = Object.assign({}, manualMapOf(mb));
      keys.forEach(function (k) { mapBulk[k] = { qty: 1, origins: [] }; });
      var okBulk = await saveManualMapBatch(mb, mapBulk);
      closeSheet(); clearProgFor(id); dropMultiProg(); renderAll();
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
    closeSheet(); clearProgFor(id); dropMultiProg(); renderAll();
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
          closeSheet(); dropMultiProg(); renderAll();
          toast('Marcação desfeita (' + keys.length + (keys.length === 1 ? ' versão' : ' versões') + ').');
        }

	else {
          closeSheet();
          toast('Não foi possível desfazer. Tente de novo.');
        }
      } else {
        closeSheet();
      }
      return;
    }

    if (DEMO) { keys.forEach(function (k) { demoSet.delete(k); demoQty.delete(k); }); lastBulk = null; closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll(); toast('Marcação desfeita.'); return; }
    if (!loggedIn()) { closeSheet(); return; }
    var removed = [], failed = false;
    for (var i = 0; i < keys.length; i += 50) {
      var chunk = keys.slice(i, i + 50), res;
      try { res = await sbClient.from('collection').delete().eq('user_id', uid()).in('slot_key', chunk); } catch (e) { res = { error: e }; }
      if (res && res.error) { failed = true; console.error(res.error); break; }
      chunk.forEach(function (k) { collected.delete(k); collectedQty.delete(k); }); removed = removed.concat(chunk);
    }
    lastBulk = failed ? keys.filter(function (k) { return removed.indexOf(k) < 0; }) : null;
    closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
    toast(failed ? 'Desfiz ' + removed.length + ' de ' + keys.length + '. Houve um erro.' : 'Marcação desfeita (' + removed.length + (removed.length === 1 ? ' versão' : ' versões') + ').');
  }

  function unbulkVisibleCards() {
    if (isDex(st.set)) {
      return dexVisible().map(function (x) { return x.c; }).filter(Boolean);
    }
    return cur.view || [];
  }

  function doUnbulk() {
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
  var mb = activeManualBinder(st.set);
  if (mb && !DEMO && !loggedIn()) { toast('Entre no MyDeck para desmarcar suas cartas.'); return; }

  var cardsList = unbulkVisibleCards();
    if (!cardsList.length) { toast('Nenhuma carta visível para desmarcar.'); return; }

    var rs = {};
    cardsList.forEach(function (c) { if (c.rare) rs[c.rare] = (rs[c.rare] || 0) + 1; });
    var keys = Object.keys(rs).sort(function (a, b) { return rareRank(b) - rareRank(a); });
    var nBase = cardsList.filter(bulkMatch('g:base')).length;
    var nSec = cardsList.filter(bulkMatch('g:sec')).length;
    var pl = function (n) { return ' (' + n + ' carta' + (n > 1 ? 's' : '') + ')'; };

    var opts = '';
    if (!isDex(st.set) && nBase && nSec) {
      opts += '<option value="g:base">Base set inteiro' + pl(nBase) + '</option>' +
              '<option value="g:sec">Secretas' + pl(nSec) + '</option>';
    }
    opts += '<option value="g:all">Tudo que está na tela' + pl(cardsList.length) + '</option>';
    if (keys.length) {
      opts += '<option disabled>— ou por raridade —</option>' +
        keys.map(function (k) { return '<option value="r:' + esc(k) + '">' + esc(rareLabel(k)) + pl(rs[k]) + '</option>'; }).join('');
    }

    var body = '<div class="fn-form"><label>O que desmarcar<select id="fn-unbulk-r">' + opts + '</select></label>' +
      '<div class="fn-warn" id="fn-unbulk-info"></div>' +
      '<button type="button" class="fn-btn" id="fn-unbulk-go" data-act="unbulkrun">Desmarcar como coletadas</button>' +
      '<button type="button" class="fn-btn is-alt" data-close>Cancelar</button></div>';
    openSheet(body, 'Desmarcar várias de uma vez');

  var bid = isDex(st.set) ? ((cur.binder && cur.binder.id) || String(st.set).replace(/^dex:/, '') || 'shared') : '';
    var isFormas = isDex(st.set) && cur.binder && cur.binder.filter_config && cur.binder.filter_config.type === 'formasdex';
    var itemLabel = isDex(st.set) ? (isFormas ? 'forma' : 'espécie') : 'carta';
    var itemLabelPl = isDex(st.set) ? (isFormas ? 'formas' : 'espécies') : 'cartas';
    var upd = function () {
      var r = $('#fn-unbulk-r').value, n = 0, cards = 0;
      cardsList.filter(bulkMatch(r)).forEach(function (c) {
        var t = 0;
        var sid = c._set || sidOf(st.set, c);
        slotsOf(st.set, c).forEach(function (x) {
          var k = isDex(st.set) ? (resolveDexKey(bid, sid, c.n, x.ver, c._formId) || keyOf(st.set, c, x.ver)) : keyOf(st.set, c, x.ver);
          if (has(k)) t++;
        });
        if (t) cards++;
        n += t;
      });
      $('#fn-unbulk-info').innerHTML = n
        ? 'Vai desmarcar <b>' + n + (n > 1 ? ' versões' : ' versão') + '</b> em <b>' + cards + ' ' + (cards > 1 ? itemLabelPl : itemLabel) + '</b>. Só o que está visível agora, respeitando busca e filtros.'
        : 'Nenhuma ' + itemLabel + ' visível dessa opção está marcada como coletada.';
      var go = $('#fn-unbulk-go');
      go.disabled = !n; go.dataset.n = n; go.textContent = 'Desmarcar como coletadas'; delete go.dataset.confirmar; // trocou a opção: pede confirmação de novo
    };
    $('#fn-unbulk-r').addEventListener('change', upd);
    upd();
  }

  // 1º toque só pergunta; o 2º desmarca. O intervalo evita que um toque duplo confirme sozinho.
  function confirmUnbulk(bt) {
    if (!bt.dataset.confirmar) {
      var n = Number(bt.dataset.n) || 0;
      bt.dataset.confirmar = Date.now();
      bt.textContent = 'Sim, desmarcar ' + n + (n === 1 ? ' versão' : ' versões');
      $('#fn-unbulk-info').innerHTML = '<b>Tem certeza?</b> ' + n + (n === 1 ? ' versão vai ser desmarcada' : ' versões vão ser desmarcadas') + '. Depois de fechar a próxima janela não dá mais para desfazer.';
      return;
    }
    if (Date.now() - Number(bt.dataset.confirmar) < 600) return;
    runUnbulk();
  }

  async function runUnbulk() {
  var sel = $('#fn-unbulk-r'); if (!sel) return;

  var rare = sel.value, id = st.set, snapshots = [], seen = {};
  var bid = isDex(id) ? ((cur.binder && cur.binder.id) || String(id).replace(/^dex:/, '') || 'shared') : '';

  unbulkVisibleCards().filter(bulkMatch(rare)).forEach(function (c) {
    var sid = c._set || sidOf(id, c);
    slotsOf(id, c).forEach(function (x) {
      var k = isDex(id) ? (resolveDexKey(bid, sid, c.n, x.ver, c._formId) || keyOf(id, c, x.ver)) : keyOf(id, c, x.ver);
      if (seen[k] || !has(k)) return;
      seen[k] = true;
      var e = entryOf(k);
      snapshots.push({
        key: k,
        qty: Math.max(1, Number(e.qty) || 1),
        origins: Array.isArray(e.origins) ? e.origins.slice() : []
      });
    });
  });

  if (!snapshots.length) { toast('Nenhuma carta marcada para desmarcar.'); closeSheet(); return; }
  var go = $('#fn-unbulk-go'); if (go) { go.disabled = true; go.textContent = 'Desmarcando…'; }

if (DEMO) {
    snapshots.forEach(function (it) { demoSet.delete(it.key); demoQty.delete(it.key); });
    var mbDemo = activeManualBinder(id);
    if (mbDemo) {
      var mapDemo = Object.assign({}, manualMapOf(mbDemo));
      snapshots.forEach(function (it) { delete mapDemo[it.key]; });
      applyManualBinderLocal(mbDemo, mapDemo);
    }
    closeSheet(); clearProgFor(id); dropMultiProg(); renderAll();
    unbulkDone(snapshots, snapshots.length, false);
    return;
  }

  if (!loggedIn()) { toast('Entre no MyDeck para desmarcar suas cartas.'); closeSheet(); return; }

  var mb = activeManualBinder(id);
  if (mb) {
    var mapUnbulk = Object.assign({}, manualMapOf(mb));
    snapshots.forEach(function (it) { delete mapUnbulk[it.key]; });
    var okUnbulk = await saveManualMapBatch(mb, mapUnbulk);
    closeSheet(); clearProgFor(id); dropMultiProg(); renderAll();
    unbulkDone(okUnbulk ? snapshots : [], snapshots.length, !okUnbulk);
    return;
  }

    var done = 0, failed = false, okItems = [];
    for (var i = 0; i < snapshots.length; i += 50) {
      var chunk = snapshots.slice(i, i + 50);
      var chunkKeys = chunk.map(function (it) { return it.key; });
      var prevChunk = chunk.map(function (it) {
        return collectedQty.has(it.key)
          ? Object.assign({}, collectedQty.get(it.key), { origins: (collectedQty.get(it.key).origins || []).slice() })
          : null;
      });

      chunkKeys.forEach(function (k) { collected.delete(k); collectedQty.delete(k); });

      var res;
      try {
        res = await sbClient.from('collection').delete().eq('user_id', uid()).in('slot_key', chunkKeys);
      } catch (e) { res = { error: e }; }

      if (res && res.error) {
        chunk.forEach(function (it, idx) {
          collected.add(it.key);
          if (prevChunk[idx]) collectedQty.set(it.key, prevChunk[idx]);
          else collectedQty.set(it.key, { qty: it.qty, origins: it.origins });
        });
        failed = true;
        console.error(res.error);
        break;
      }

      done += chunk.length;
      okItems = okItems.concat(chunk);
      if (go) go.textContent = 'Desmarcando… ' + done + '/' + snapshots.length;
    }

    closeSheet(); clearProgFor(id); dropMultiProg(); renderAll();
    unbulkDone(okItems, snapshots.length, failed);
  }

  var lastUnbulk = null;
  function unbulkDone(okItems, total, failed) {
    lastUnbulk = okItems.slice();
    if (!okItems.length) { toast('Não foi possível desmarcar. Tente de novo.'); return; }
    openSheet('<div class="fn-form"><p class="fn-note"><b>' + okItems.length + (okItems.length === 1 ? ' versão desmarcada.' : ' versões desmarcadas.') + '</b>' +
      (failed ? '<br>Houve um erro e só desmarquei ' + okItems.length + ' de ' + total + '. Você pode tentar de novo.' : '') +
      '<br>Se foi sem querer, dá para desfazer agora e restaurar as marcações (junto com quantidades, qualidades e origens).</p>' +
      '<button type="button" class="fn-btn is-alt" data-act="unbulkundo">' + I('undo', 14) + ' Desfazer esta desmarcação</button>' +
      '<button type="button" class="fn-btn" data-close>Fechar</button></div>', 'Desmarcação concluída');
  }

  async function runUndoUnbulk() {
  var items = lastUnbulk || [];
  if (!items.length) { closeSheet(); return; }
  var btn = $('#fn-overlay [data-act="unbulkundo"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Desfazendo…'; }

  if (DEMO) {
    items.forEach(function (it) {
      demoSet.add(it.key);
      demoQty.set(it.key, { qty: it.qty, origins: it.origins });
    });
    var firstKeyDemo = String(items[0].key || '');
    if (firstKeyDemo.indexOf('mcb:') === 0) {
      var bidDemo = firstKeyDemo.split(':')[1];
      var mbDemo = cbById(bidDemo);
      if (mbDemo) {
        var mapUndoDemo = Object.assign({}, manualMapOf(mbDemo));
        items.forEach(function (it) {
          mapUndoDemo[it.key] = {
            qty: Math.max(1, Number(it.qty) || 1),
            origins: Array.isArray(it.origins) ? it.origins.slice() : []
          };
        });
        applyManualBinderLocal(mbDemo, mapUndoDemo);
      }
    }
    lastUnbulk = null; closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
    toast('Desmarcação desfeita.');
    return;
  }

  if (!loggedIn()) { closeSheet(); return; }

  if (String(items[0].key).indexOf('mcb:') === 0) {
    var bid = String(items[0].key).split(':')[1];
    var mb = cbById(bid);
    if (mb) {
      var mapUndo = Object.assign({}, manualMapOf(mb));
      items.forEach(function (it) {
        mapUndo[it.key] = {
          qty: Math.max(1, Number(it.qty) || 1),
          origins: Array.isArray(it.origins) ? it.origins.slice() : []
        };
      });
      var savedUndo = await saveManualMapBatch(mb, mapUndo);
      if (savedUndo) {
        lastUnbulk = null;
        closeSheet(); dropMultiProg(); renderAll();
        toast('Desmarcação desfeita (' + items.length + (items.length === 1 ? ' versão' : ' versões') + ').');
      }
	else {
        if (btn) { btn.disabled = false; btn.innerHTML = I('undo', 14) + ' Desfazer esta desmarcação'; }
        toast('Não foi possível desfazer. Tente de novo.');
      }
    } else {
      closeSheet();
    }
    return;
  }

  var restored = [], failed = false;
  for (var i = 0; i < items.length; i += 50) {
    var chunk = items.slice(i, i + 50), res;
    var prevChunk = chunk.map(function (it) {
      return {
        hadSet: collected.has(it.key),
        prevVal: collectedQty.has(it.key)
          ? Object.assign({}, collectedQty.get(it.key), { origins: (collectedQty.get(it.key).origins || []).slice() })
          : null
      };
    });

    chunk.forEach(function (it) {
      collected.add(it.key);
      collectedQty.set(it.key, { qty: it.qty, origins: it.origins });
    });

    try {
      res = await sbClient.from('collection').upsert(chunk.map(function (it) {
        return { slot_key: it.key, user_id: uid(), quantity: it.qty, origins: it.origins };
      }), { onConflict: 'user_id,slot_key' });
    } catch (e) { res = { error: e }; }

    if (res && res.error) {
      chunk.forEach(function (it, idx) {
        if (!prevChunk[idx].hadSet) collected.delete(it.key);
        if (prevChunk[idx].prevVal) collectedQty.set(it.key, prevChunk[idx].prevVal);
        else collectedQty.delete(it.key);
      });
      failed = true;
      console.error(res.error);
      break;
    }
    restored = restored.concat(chunk);
  }

   lastUnbulk = failed ? items.filter(function (it) { return !restored.some(function (r) { return r.key === it.key; }); }) : null;
    closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
    toast(failed ? 'Restaurei ' + restored.length + ' de ' + items.length + '. Houve um erro.' : 'Desmarcação desfeita (' + restored.length + (restored.length === 1 ? ' versão' : ' versões') + ').');
  }

  var lastBulkCond = null;

function bulkCondTargets() {
  var id = st.set, targets = [], seen = {};
  function pushTarget(key, kId, ver) {
    if (!key || seen[key]) return;
    var e = entryOf(key);
    var lots = lotsOf(key);
    var hasBase = e && e.qty > 0;
    var activeLots = lots.filter(function (l) { return (Number(l.qty) || 0) > 0; });
    if (!hasBase && !activeLots.length) return;
    seen[key] = true;
    var totalCopies = (hasBase ? e.qty : 0) + activeLots.reduce(function (acc, l) { return acc + (Number(l.qty) || 0); }, 0);
    targets.push({ key: key, kId: kId || '', copies: totalCopies, ver: ver || '' });
  }

  if (isDex(id)) {
    var bid = (cur.binder && cur.binder.id) || String(id).replace(/^dex:/, '') || 'shared';
    dexVisible().forEach(function (x) {
      var c = x.c;
      if (!c) return;
      var sid = c._set || sidOf(id, c);
      slotsOf(id, c).forEach(function (s) {
        var rk = resolveDexKey(bid, sid, c.n, s.ver, c._formId) || keyOf(id, c, s.ver);
        pushTarget(rk, ck(c), s.ver);
      });
    });
  } else {
    (cur.view || []).forEach(function (c) {
      slotsOf(id, c).forEach(function (s) {
        pushTarget(keyOf(id, c, s.ver), ck(c), s.ver);
      });
    });
  }
  return targets;
}

// 18/12/2026: filtro de quais cópias recebem a qualidade em lote
function bulkCondFilter() {
  var f = $('#fn-bulkcond-f'), v = $('#fn-bulkcond-v'), g = $('#fn-bulkcond-g');
  return { which: f ? f.value : 'all', ver: v ? v.value : '', skipGraded: g ? g.checked : true };
}
function bulkCopyMatches(cond, grade, flt, code) {
  if (flt.skipGraded && grade) return false;
  if ((cond || '') === code) return false; // já está com essa qualidade
  if (flt.which === 'all') return true;
  if (flt.which === 'none') return !cond;
  return cond === flt.which;
}
// quantas cópias deste slot mudariam (0 = slot fica de fora)
function bulkCondHits(t, code, flt) {
  if (flt.ver && t.ver !== flt.ver) return 0;
  var e = entryOf(t.key), meta = parseOriginsMeta(e.origins), n = 0;
  if (e.qty > 0 && bulkCopyMatches(meta.cond, meta.grade, flt, code)) n += e.qty;
  meta.lots.forEach(function (l) { var q = Number(l.qty) || 0; if (q > 0 && bulkCopyMatches(l.cond, l.grade, flt, code)) n += q; });
  return n;
}
function buildCondOriginsForTarget(key, code, flt) {
  var e = entryOf(key);
  var meta = parseOriginsMeta(e.origins);
  flt = flt || { which: 'all', ver: '', skipGraded: false };
  var nextCond = e.qty > 0 && bulkCopyMatches(meta.cond, meta.grade, flt, code) ? code : meta.cond;
  var nextLots = meta.lots.map(function (l) {
    if ((Number(l.qty) || 0) <= 0 || !bulkCopyMatches(l.cond, l.grade, flt, code)) return l;
    return Object.assign({}, l, { cond: code });
  });
  return buildOriginsMeta(meta.plain, nextCond, nextLots, meta);
}

function doBulkCond() {
  if (SHARE) { toast('Somente leitura: este link só mostra a coleção.'); return; }
  var targets = bulkCondTargets();
  if (!targets.length) { toast('Nenhuma carta/cópia coletada visível para atualizar qualidade.'); return; }
  var opts = CARD_CONDITIONS.map(function (q) {
    return '<option value="' + esc(q.code) + '"' + (q.code === 'NM' ? ' selected' : '') + '>' + esc(q.code + ' · ' + q.label) + '</option>';
  }).join('');
  var whichOpts = '<option value="none" selected>Só as sem qualidade marcada</option>' +
    '<option value="all">Todas as cópias</option>' +
    CARD_CONDITIONS.map(function (q) { return '<option value="' + esc(q.code) + '">Só as que estão como ' + esc(q.code + ' · ' + q.label) + '</option>'; }).join('');
  var vers = [];
  targets.forEach(function (t) { if (t.ver && vers.indexOf(t.ver) < 0) vers.push(t.ver); });
  var verSel = vers.length > 1 ? '<label>Versão<select id="fn-bulkcond-v"><option value="">Todas as versões</option>' +
    vers.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v + ' · ' + (VERSION_NAME[v] || v)) + '</option>'; }).join('') + '</select></label>' : '';
  var body = '<div class="fn-form"><label>Nova qualidade<select id="fn-bulkcond-r">' + opts + '</select></label>' +
    '<label>Aplicar em<select id="fn-bulkcond-f">' + whichOpts + '</select></label>' + verSel +
    '<label class="fn-chk"><input type="checkbox" id="fn-bulkcond-g" checked> Não mexer nas cartas graduadas</label>' +
    '<div class="fn-warn" id="fn-bulkcond-info"></div>' +
    '<button type="button" class="fn-btn" id="fn-bulkcond-go" data-act="bulkcondrun">Aplicar qualidade</button>' +
    '<button type="button" class="fn-btn is-alt" data-close>Cancelar</button></div>';
  openSheet(body, 'Qualidade em lote', function (ov) {
    function upd() {
      var code = $('#fn-bulkcond-r').value, flt = bulkCondFilter(), slots = 0, cps = 0;
      targets.forEach(function (t) { var h = bulkCondHits(t, code, flt); if (h) { slots++; cps += h; } });
      var info = $('#fn-bulkcond-info'), go = $('#fn-bulkcond-go');
      info.innerHTML = cps ? 'Vai marcar <b>' + cps + '</b> cópia' + (cps === 1 ? '' : 's') + ' como <b>' + esc(code) + '</b> em <b>' + slots + '</b> ' + (slots === 1 ? 'slot visível' : 'slots visíveis') + ' agora. Quantidades e origens continuam iguais.'
        : 'Nenhuma cópia visível se encaixa nesse filtro.';
      go.disabled = !cps;
    }
    ['#fn-bulkcond-r', '#fn-bulkcond-f', '#fn-bulkcond-v', '#fn-bulkcond-g'].forEach(function (sel) { var el = $(sel); if (el) el.addEventListener('change', upd); });
    upd();
  });
}

async function runBulkCond() {
  var sel = $('#fn-bulkcond-r'); if (!sel) return;
  var code = sel.value;
  if (!isValidCond(code)) { toast('Escolha uma qualidade válida.'); return; }
  var flt = bulkCondFilter();
  var targets = bulkCondTargets().filter(function (t) { return bulkCondHits(t, code, flt) > 0; });
  if (!targets.length) { toast('Nenhuma cópia visível se encaixa nesse filtro.'); return; }

  var go = $('#fn-bulkcond-go'); if (go) { go.disabled = true; go.textContent = 'Salvando…'; }

 var snapshots = targets.map(function (t) {
    var e = entryOf(t.key);
    return {
      key: t.key,
      kId: t.kId,
      qty: Math.max(1, e.qty || 0),
      origins: (e.origins || []).slice(),
      nextOrigins: buildCondOriginsForTarget(t.key, code, flt)
    };
  });

  if (DEMO) {
    snapshots.forEach(function (s) {
      if (s.qty > 0 || (s.nextOrigins && s.nextOrigins.length)) {
        demoSet.add(s.key);
        demoQty.set(s.key, { qty: s.qty, origins: s.nextOrigins });
      }
    });
    closeSheet();
    clearProgFor(st.set);
    dropMultiProg();
    renderAll();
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
    closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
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

closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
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
        closeSheet(); dropMultiProg(); renderAll();
        toast('Qualidade em lote desfeita (' + items.length + (items.length === 1 ? ' slot' : ' slots') + ').');
      }else {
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
    lastBulkCond = null; closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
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
  closeSheet(); clearProgFor(st.set); dropMultiProg(); renderAll();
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
  // 24/12/2026: setas no detalhe para ir à carta anterior/próxima (mesma ordem e filtros da tela)
  function detNavList() {
    var out = [], seen = {};
    if (!isDex(st.set) && Array.isArray(cur.view) && cur.view.length && cur.view[0] && cur.view[0].n != null) {
      cur.view.forEach(function (c) { var k = String(ck(c)); if (!seen[k]) { seen[k] = 1; out.push(k); } });
      return out;
    }
    $$('#fn-body [data-open]').forEach(function (el) { var k = String(el.dataset.open); if (k && !seen[k]) { seen[k] = 1; out.push(k); } });
    return out;
  }
  function detNavHtml(kId) {
    var l = detNavList(), i = l.indexOf(String(kId));
    if (i < 0 || l.length < 2) return '';
    var arrow = function (d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (d < 0 ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6') + '"/></svg>'; };
    return '<div class="fn-detnav"><button type="button" class="fn-detnav-b is-prev" data-detnav="' + esc(l[i - 1] || '') + '"' + (i > 0 ? '' : ' disabled') + ' aria-label="Carta anterior">' + arrow(-1) + '</button>' +
      '<span class="fn-detnav-c">' + (i + 1) + ' de ' + l.length + '</span>' +
      '<button type="button" class="fn-detnav-b is-next" data-detnav="' + esc(l[i + 1] || '') + '"' + (i < l.length - 1 ? '' : ' disabled') + ' aria-label="Próxima carta">' + arrow(1) + '</button></div>';
  }
  function placeDetNav(kId) {
    var sh = $('#fn-overlay .fn-sheet'); if (!sh) return;
    var old = $('.fn-detnav', sh); if (old) old.remove();
    var h = detNavHtml(kId); if (h) sh.insertAdjacentHTML('beforeend', h);
  }
  function detGo(dir) {
    var ov = $('#fn-overlay'); if (!ov || ov.hidden || !ov.dataset.detail) return;
    var b = $('#fn-overlay .fn-detnav-b.' + (dir < 0 ? 'is-prev' : 'is-next')); if (b && !b.disabled) b.click();
  }
  function openDetail(n, keep) {
    var c = findCard(n); if (!c) return;
    var id = st.set, kId = ck(c), info = i18n(c, id), r = rareCls(c.rare), title = info.name + ' · ' + cardNumFmt(c, id);
    var sub = [rareLabel(c.rare), c.type, c.artist ? 'ilustração: ' + c.artist : ''].filter(Boolean).join(' · ');

    // Só habilita remoção em fichários personalizados (manuais/favoritos) ou Pokédex; nunca em coleções normais
    var isCustomManualBinder = isCb(id) && cur.binder && cbType(cur.binder) === 'manual';
    var isDexBinder = isDex(id) && cur.binder && c._dex != null;
    var canRemoveFromBinder = !SHARE && (isCustomManualBinder || isDexBinder);

    var favBtnHtml = '<button type="button" class="fn-btn is-alt" data-act="favtoggle" data-n="' + esc(kId) + '">' +
      (isFav(c) ? I('star', 14, { fill: true }) + ' Favorita' : I('star') + ' Favoritar') +
    '</button>';

    var dexFormAttr = (isDexBinder && c._formId) ? ' data-dexform="' + esc(c._formId) + '"' : '';
    var secondaryBtnHtml = canRemoveFromBinder
      ? '<button type="button" class="fn-btn is-alt" style="color:var(--accent, #ff5d73)" data-act="binderremove" data-n="' + esc(kId) + '"' +
          (isDexBinder ? ' data-dex="' + esc(c._dex) + '"' + dexFormAttr : '') + '>' +
          I('trash', 14) + ' Remover de “' + esc(plainName(cur.binder.name)) + '”' +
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
          (c.nameZh ? '<p lang="zh-Hans">' + esc(c.nameZh) + '</p>' : '') +
          '<p>' + (sub ? '<span class="' + r + '">' + esc(sub) + '</span><br>' : '') +
            (mypNum(id, c) ? '' : 'Preço de referência: <b>' + esc(priceFmt(c, id)) + '</b>' + (i18n(c, id).symbol === '$' && i18n(c, id).price > 0 ? ' (' + esc(brlDeUsd(i18n(c, id).price)) + ')' : '')) +
            (isCb(id) ? '<br>Coleção: <b>' + esc(setLabelOf(c._set)) + '</b>' : '') +
          '</p>' +
        '</div>' +
      '</div>' +
      comQuadroMyp(id, c, SHARE ? verRO(id, c) : verBlocks(id, c)) +
      detailActionsHtml +
(!SHARE && isDex(id) && c._dex ? '<div class="fn-dexact fn-dexslot"><p class="fn-note">Slot #' + c._dex + ' da Pokédex · ' + esc(setLabelOf(c._set).split('—')[0].trim()) + '</p><button type="button" class="fn-btn is-alt" data-dexpick="' + c._dex + '"' + dexFormAttr + '>' + I('repeat', 14) + ' Trocar a carta deste slot</button></div>' : '') +    '</div>';

    if (keep) {
      var b = $('#fn-overlay .fn-sheet-b');
      if (b) {
        b.innerHTML = html;
        var h3 = $('#fn-overlay .fn-sheet-h h3'); if (h3) h3.textContent = title;
        var shKeep = $('#fn-overlay .fn-sheet'); if (shKeep) shKeep.classList.add('fn-sheet-detail');
        $('#fn-overlay').dataset.detail = String(kId); placeDetNav(kId);
        return;
      }
    }
    openSheet(html, title, function (ov) {
      ov.dataset.detail = String(kId);
      var sh = ov.querySelector('.fn-sheet');
      if (sh) sh.classList.add('fn-sheet-detail');
    });
    $('#fn-overlay').dataset.detail = String(kId);
    placeDetNav(kId);
  }

  // ── quadro oficial de preço da MYP Cards (Coleção Clássica dos 30 Anos) ──
  // número da carta no MYP Cards, conforme https://mypcards.com/pokemon/incorporar
  var MYP_CLASSICA = { '4/102': 456300, '5/109': 456301, '11/101': 456302, '11/113': 456303, '18/132': 456304, '19/109': 456305, '25/111': 456306,
    '33/181': 456307, '41/122': 456308, '43/146': 456309, '47/127': 456310, '050/185': 456311, '57/111': 456312, '58/102': 456313, '69/132': 456314,
    '85/124': 456315, '89/149': 456316, '94/102': 456317, '99/102': 456318, '100/102': 456319, '101/101': 456320, '106/105': 456321, '106/106': 456322,
    '106/160': 456323, '108/115': 456324, '114/264': 456325, '123/172': 456326, '138/202': 456327, '149/147': 456328, '203/193': 456329 };
  // É a mesma moldura que o código oficial deles cria, colocada direto: por ser de outro endereço, não enxerga o
  // login nem a coleção, e nenhum script da MYP roda na nossa página. O sandbox impede que ela troque a nossa página.
  function mypNum(id, c) {
    return sidOf(id, c) === 'cel30' && c.rare === 'Coleção Clássica' && lgOf(id, c) === 'pt' && MYP_CLASSICA[c.n];
  }
  function mypQuadro(id, c) {
    var num = mypNum(id, c);
    if (!num) return '';
    var tema = document.documentElement.getAttribute('data-theme') === 'dark' ? 'escuro' : 'claro';
    return '<iframe class="fn-myp" title="Preço na MYP Cards" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="https://mypcards.com/embed/carta/' + num + '?tema=' + tema + '&imagem=nao" style="display:block;width:100%;height:160px;border:0;margin:12px 0 0;color-scheme:light dark"></iframe>';
  }

  // Nas cartas com quadro, ele fica junto das versões: no computador, na coluna da direita.
  function comQuadroMyp(id, c, versoes) {
    var quadro = mypQuadro(id, c);
    return quadro ? '<div class="fn-detail-side">' + versoes + quadro + '</div>' : versoes;
  }

  // A própria moldura avisa a altura de que precisa (no celular o quadro quebra em mais linhas).
  window.addEventListener('message', function (e) {
    var f = $('#fn-overlay iframe.fn-myp'), d = e.data;
    if (!f || e.origin !== 'https://mypcards.com' || e.source !== f.contentWindow || !d || d.tipo !== 'myp-widget-altura') return;
    if (d.altura > 0 && d.altura < 600) f.style.height = Math.ceil(d.altura) + 'px';
  });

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
    if (tot && !SHARE && !DEMO && window.mdCandyProgress && loggedIn()) window.mdCandyProgress('fichario', 'set:' + id, got, tot);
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

  function sideHtml() { return '<input class="fn-tsearch" type="search" placeholder="Buscar coleção ou carta…" autocomplete="off" aria-label="Buscar coleção ou carta"><div class="fn-tree">' + treeHtml() + '</div><div class="fn-tcards" hidden></div>'; }
  // 23/12/2026: a busca do menu também procura cartas em todas as coleções (abre a coleção já com a carta aberta)
  var tcIdx = null;
  function tcIndex() {
    if (tcIdx) return tcIdx;
    var ok = {}; SET_CATALOG.forEach(function (x) { ok[x.id] = 1; });
    tcIdx = [];
    Object.keys(SET_CARDS_MAP).forEach(function (sid) {
      if (!ok[sid]) return;
      var arr = []; try { arr = SET_CARDS_MAP[sid]() || []; } catch (e) { }
      arr.forEach(function (c) { tcIdx.push({ c: c, sid: sid, t: normTxt(i18n(Object.assign({ _set: sid }, c), sid).name + ' ' + (c.nameEn || '')), n: String(c.n).toLowerCase().replace(/^0+/, '') }); });
    });
    return tcIdx;
  }
  function normTxt(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function tcOwned(c, sid) {
    try { return (getSlots(c, sid) || []).some(function (s) { return collected.has(slotKey(sid + ':', c.n, s.ver)); }); } catch (e) { return false; }
  }
  function renderTreeCards(root, q) {
    var box = $('.fn-tcards', root); if (!box) return;
    if (q.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
    var words = normTxt(q).split(/\s+/).filter(Boolean), num = /^\d+[a-z]*$/i.test(q) ? q.toLowerCase().replace(/^0+/, '') : null, hits = [];
    var idx = tcIndex();
    for (var i = 0; i < idx.length && hits.length < 200; i++) {
      var x = idx[i];
      if (words.every(function (w) { return x.t.indexOf(w) >= 0; }) || (num && x.n === num)) hits.push(x);
    }
    if (!hits.length) { box.hidden = true; box.innerHTML = ''; return; }
    var nq = normTxt(q);
    hits.forEach(function (x) { x.own = tcOwned(x.c, x.sid); });
    hits.sort(function (a, b) { return (b.own ? 1 : 0) - (a.own ? 1 : 0) || (a.t.indexOf(nq) === 0 ? 0 : 1) - (b.t.indexOf(nq) === 0 ? 0 : 1) || (Number(b.c.price) || 0) - (Number(a.c.price) || 0); });
    var show = hits.slice(0, 12);
    box.innerHTML = '<div class="fn-tc-h">Cartas <span>' + (hits.length >= 200 ? '200+' : hits.length) + '</span></div>' + show.map(function (x) {
      var c = Object.assign({ _set: x.sid }, x.c), own = x.own, lbl = setLabelOf(x.sid).split('—');
      return '<button type="button" class="fn-tc" data-tcset="' + esc(x.sid) + '" data-tcn="' + esc(x.c.n) + '"><img loading="lazy" decoding="async" alt="" src="' + esc(imgSrc(null, '', c)) + '" onerror="this.style.visibility=\'hidden\'">' +
        '<span class="tx"><b>' + esc(i18n(c, x.sid).name) + '</b><small>' + esc((lbl[1] || lbl[0]).trim()) + ' · ' + esc(cardNumFmt(c)) + '</small></span>' + (own ? '<span class="own" title="Você tem">✓</span>' : '') + '</button>';
    }).join('') + (hits.length > 12 ? '<div class="fn-tc-more">Mostrando 12. Escreva mais do nome ou o número para achar a carta.</div>' : '');
    box.hidden = false;
  }
  // 24/12/2026: em "Meus fichários" a mesma busca filtra os cartões (personalizados, cooperando, Pokédex, artistas, coleções)
  var homeQ = '';
  function applyHomeFilter(q) {
    homeQ = q = normTxt(q || '');
    var body = $('#fn-body'); if (!body || !isHome(st.set)) return;
    $$('.fn-home-grid', body).forEach(function (g) {
      var any = false;
      $$('.fn-hcard', g).forEach(function (c) {
        var ok = !q || (!c.classList.contains('is-hint') && normTxt(c.textContent).indexOf(q) >= 0);
        c.hidden = !ok; if (ok) any = true;
      });
      g.hidden = !!q && !any;
      var h = g.previousElementSibling; if (h && (h.classList.contains('fn-home-subsec') || h.classList.contains('fn-home-h'))) h.hidden = !!q && !any;
    });
    var msg = $('#fn-home-nores', body);
    var none = !!q && !$$('.fn-hcard', body).some(function (c) { return !c.hidden; });
    if (none && !msg) { msg = document.createElement('p'); msg.id = 'fn-home-nores'; msg.className = 'fn-note'; body.insertBefore(msg, body.firstChild); }
    if (msg) { msg.hidden = !none; if (none) msg.textContent = 'Nenhum fichário ou coleção com “' + q + '”. As cartas encontradas aparecem na busca do menu.'; }
  }
  function openCardFromTree(sid, n) {
    pickSet(sid);
    var tries = 0;
    (function go() {
      var c = (cur.cards || []).filter(function (x) { return String(x.n) === String(n); })[0];
      if (c) { openDetail(ck(c)); return; }
      if (++tries < 30) setTimeout(go, 150);
    })();
  }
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
    try { renderTreeCards(root, inp.value.trim()); } catch (e) { }
    try { applyHomeFilter(q); } catch (e) { }
    $$('.fn-blk', root).forEach(function (b) {
      var any = false;
      $$('.fn-set', b).forEach(function (r) { var ok = !q || r.dataset.find.indexOf(q) >= 0; r.hidden = !ok; if (ok) any = true; });
      b.hidden = !!q && !any; if (q && any) b.classList.add('is-open');
      $$('.fn-tree-sub', b).forEach(function (sub) {
        var vis = false, n = sub.nextElementSibling;
        while (n && !n.classList.contains('fn-tree-sub')) { if (n.classList.contains('fn-set') && !n.hidden) { vis = true; break; } n = n.nextElementSibling; }
        sub.hidden = !!q && !vis;
      });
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
    dexLimit = 300; st.set = id; st.q = ''; st.status = 'all'; st.cond = ''; st.origin = ''; st.sort = isCb(id) ? 'dex' : 'num'; st.bpage = 0; st.artist = ''; st.collapsedSecs = {};
    st.organize = false; st.autoOrder = ''; orderPicked = null; endOrderDrag();
    try { history.replaceState(history.state, '', '#' + id); } catch (e) { }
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
    rotuloVoltar();
  }

  // ── botão voltar (o do topo e o do aparelho): um passo por vez ──
  // carta ou janela aberta → fecha; modo foco → volta ao fichário; coleção ou fichário → Meus fichários; Meus fichários → sai.
  function emFoco() { return document.body.classList.contains('fn-focus') || document.body.classList.contains('fn-table-focus'); }
  function dentroDeAlgum() { return !SHARE && !isHome(st.set); }
  function temOndeVoltar() { var ov = $('#fn-overlay'); return !!$('#fn-zoom') || !!(ov && !ov.hidden) || emFoco() || dentroDeAlgum(); }
  function voltarUm() {
    var ov = $('#fn-overlay');
    if ($('#fn-zoom')) { closeZoom(true); return true; }
    if (ov && !ov.hidden) { closeSheet(); return true; }
    if (emFoco()) { exitFocus(); return true; }
    if (dentroDeAlgum()) { pickSet('home'); return true; }
    return false;
  }
  // O voltar do aparelho só chega à página se houver uma entrada a mais no histórico.
  function folhaAberta() { var ov = $('#fn-overlay'); return !!$('#fn-zoom') || !!(ov && !ov.hidden); }
  function armarVoltar() {
    rotuloVoltar();
    if (!temOndeVoltar()) return;
    var hs = history.state || {};
    try {
      if (!hs.fnVoltar && !hs.fnDet) { history.replaceState({ fnBase: 1 }, '', location.href); history.pushState({ fnVoltar: 1 }, '', location.href); hs = history.state; }
      // 18/12/2026: detalhe (ou outra janela) aberto ganha a sua própria entrada, criada no toque do usuário.
      // O Chrome pula no "voltar" entradas criadas sem toque, por isso não dependemos da que é recriada no popstate.
      if (folhaAberta() && !hs.fnDet) history.pushState({ fnVoltar: 1, fnDet: 1 }, '', location.href);
    } catch (e) { }
  }
  function rotuloVoltar() {
    var a = $('.fn-back'); if (!a) return;
    var txt = emFoco() ? 'Voltar' : dentroDeAlgum() ? 'Fichários' : 'MyDeck';
    var span = a.querySelector('span'); if (span && span.textContent !== txt) span.textContent = txt;
    var dica = txt === 'MyDeck' ? 'Voltar ao MyDeck' : txt === 'Fichários' ? 'Voltar aos meus fichários' : 'Sair do modo foco';
    a.title = dica; a.setAttribute('aria-label', dica);
  }
  window.addEventListener('popstate', function (e) {
    var es = e.state || {};
    if (es.fnDet) return; // avançou de volta para a entrada do detalhe: nada a fazer
    if (es.fnVoltar) { // voltou da entrada do detalhe
      if ($('#fn-zoom')) { closeZoom(true); if (folhaAberta()) { try { history.pushState({ fnVoltar: 1, fnDet: 1 }, '', location.href); } catch (err) { } } }
      else if (folhaAberta()) closeSheet();
      else history.back(); // a janela já tinha sido fechada no ×: segue um passo
      rotuloVoltar();
      return;
    }
    if (!es.fnBase) return; // só quando o aparelho voltou da entrada extra
    if (voltarUm()) {
      armarVoltar();
      try { history.replaceState(history.state, '', '#' + st.set); } catch (err) { }
    } else history.back(); // nada para fechar aqui: segue para a página anterior
  });
  ['click', 'keyup'].forEach(function (ev) { document.addEventListener(ev, function () { setTimeout(armarVoltar, 0); }, true); });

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
      var nextOrigins = buildOriginsMeta(val ? [val] : [], meta.cond, meta.lots, meta);
      setEntry(dataset.n, dataset.ver, Math.max(1, eBase.qty), nextOrigins);
    }
  }

  function closeAllOriginMenus() {
    $$('.origem-menu').forEach(function (m) { m.hidden = true; });
    $$('.origem-field').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  // ── eventos ────────────────────────────────────────────────
  var qT;
  function bind() {
    bindOrder();
    $('#fn-q').addEventListener('input', function (e) { clearTimeout(qT); var v = e.target.value; qT = setTimeout(function () { st.q = v; st.bpage = 0; renderBody(); }, 120); });
    $$('.fn-chip[data-status]').forEach(function (b) { b.addEventListener('click', function () { st.status = b.dataset.status; st.bpage = 0; renderControls(); renderBody(); }); });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-condf]'); if (!b) return;
      st.cond = st.cond === b.dataset.condf ? '' : b.dataset.condf; st.bpage = 0;
      renderBody(); renderHero();
    });
    $$('#fn-lang button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.lang); }); });
    $('#fn-sort').addEventListener('change', function (e) { st.sort = e.target.value; renderBody(); });
    $$('#fn-view button').forEach(function (b) { b.addEventListener('click', function () { st.view = b.dataset.view; LS.set('view', st.view); renderControls(); renderBody(); }); });
    $('#fn-cols-minus').addEventListener('click', function () { st.cols = Math.max(2, effCols() - 1); LS.set('cols', st.cols); renderControls(); });
    $('#fn-cols-plus').addEventListener('click', function () { st.cols = Math.min(maxCols(), effCols() + 1); LS.set('cols', st.cols); renderControls(); });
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
    document.addEventListener('click', function (e) {
      var nb = e.target.closest && e.target.closest('[data-detnav]');
      if (nb) { e.preventDefault(); e.stopPropagation(); if (!nb.disabled && nb.dataset.detnav) { var sb = $('#fn-overlay .fn-sheet-b'); if (sb) sb.scrollTop = 0; openDetail(nb.dataset.detnav, true); } return; }
    }, true);
    document.addEventListener('keydown', function (e) {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || $('#fn-zoom')) return;
      if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
      var ov = $('#fn-overlay'); if (!ov || ov.hidden || !ov.dataset.detail) return;
      e.preventDefault(); e.stopImmediatePropagation(); detGo(e.key === 'ArrowLeft' ? -1 : 1);
    }, true);
    // deslizar para o lado no detalhe (celular)
    var swX = null, swY = null;
    document.addEventListener('touchstart', function (e) { var ov = $('#fn-overlay'); if (!ov || ov.hidden || !ov.dataset.detail || $('#fn-zoom') || !e.target.closest('.fn-detail-top')) { swX = null; return; } swX = e.touches[0].clientX; swY = e.touches[0].clientY; }, { passive: true });
    document.addEventListener('touchend', function (e) { if (swX == null) return; var t = e.changedTouches[0], dx = t.clientX - swX, dy = t.clientY - swY; swX = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) detGo(dx < 0 ? 1 : -1); }, { passive: true });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-tcset]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var root = b.closest('.fn-drawer') || $('#fn-side'), inp = root && $('.fn-tsearch', root);
      if (inp) { inp.value = ''; applyTreeFilter(root); }
      openCardFromTree(b.dataset.tcset, b.dataset.tcn);
    }, true);
    $('#fn-origin').addEventListener('change', function (e) { st.origin = e.target.value; st.bpage = 0; $('#fn-origin-wrap').classList.toggle('is-on', !!st.origin); renderBody(); });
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
      if (backBtn && (emFoco() || dentroDeAlgum())) {
        e.preventDefault();
        if (emFoco()) exitFocus(); else pickSet('home');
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
      var origField = e.target.closest ? e.target.closest('.origem-field') : null;
      var origOpcao = e.target.closest ? e.target.closest('.origem-opcao') : null;
      if (origField) { e.stopPropagation(); openOriginMenu(origField); return; }

      if (origOpcao) {
        e.preventDefault();
        e.stopPropagation();
        var boxOp = origOpcao.closest('.origem-control');
        if (boxOp) {
          var fld = boxOp.querySelector('.origem-field');
          if (fld) { fld.value = origOpcao.dataset.value || ''; fld.dataset.orig = fld.value; fld.blur(); }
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

      async function removeFromCurrentBinder(n, dexNum, dexFormId) {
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
          var fId = dexFormId || c._formId || null;
          if (!d && !fId) return;
          var targetSlotKey = fId ? String(fId) : String(d);
          dexBusy = true;
          try {
            var idsDex = (b.card_ids || []).filter(function (r) {
              var rSlotKey = r.formId ? String(r.formId) : String(r.dex);
              return rSlotKey !== targetSlotKey;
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
            toast('Carta removida do slot da Pokédex.');
          } finally {
            dexBusy = false;
          }
          return;
        }

      if (isCb(id) && cbType(b) === 'manual') {
          if (hasAnyManualQueueBusy()) {
            toast('Aguarde o salvamento atual terminar antes de remover.');
            return;
          }
          cbBusy = true;
          try {
            var sid = sidOf(id, c);
            var cLang = normCardLang(sid, c._lang);
            var matchingIndices = [];
            (b.card_ids || []).forEach(function (r, idxR) {
              if (r.set === sid && String(r.n) === String(c.n) && normCardLang(sid, r.lang) === cLang) {
                matchingIndices.push(idxR);
              }
            });
            var seenCount = matchingIndices.length;
            var targetDupIdx = Math.max(0, Math.min(seenCount - 1, Number(c._dupIdx) || 0));
            var removeRawIndex = matchingIndices[targetDupIdx];
            var nextIds = (b.card_ids || []).filter(function (_r, idxR) {
              return idxR !== removeRawIndex;
            });

            // Reindexa as chaves mcb: das cópias restantes dessa carta para manter alinhado com _dupIdx
            var nextOwned = Object.assign({}, manualMapOf(b));
            var langPart = cLang !== 'pt' ? ('@' + cLang) : '';
            var basePrefix = 'mcb:' + String(b.id) + ':' + sid + ':' + String(c.n) + langPart;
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
      var t = e.target.closest('[data-mark],[data-open],[data-pick],[data-close],[data-bnav],[data-pocket],[data-blk],[data-qty],[data-act],[data-dexpick],[data-progmode],[data-dexmode],[data-lotqty],[data-dellot]');
      if (!t) { if (e.target.id === 'fn-overlay') closeSheet(); return; }
      if (t.dataset.dexmode != null) {
        e.preventDefault();
        e.stopPropagation();
        setDexMode(st.set, t.dataset.dexmode);
        st.bpage = 0;
        progCache = {};
        loadCur();
        renderHero();
        renderSide();
        renderBody();
        return;
      }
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
      else if (t.dataset.dexpick != null) { if (!SHARE) openDexPicker(Number(t.dataset.dexpick), t.dataset.dexform || null); }
      else if (t.dataset.qty != null) {
        var cc = findCard(t.dataset.n);
        if (cc) {
          var kQty = keyOf(st.set, cc, t.dataset.ver), ee = entryOf(kQty), q = Math.max(0, ee.qty + Number(t.dataset.qty));
          var metaQ = parseOriginsMeta(ee.origins);
          if (q === 0 && metaQ.lots.length > 0) {
            var promoted = metaQ.lots.shift();
            var nextOrig = buildOriginsMeta(promoted.origins, promoted.cond, metaQ.lots, promoted);
            setEntry(t.dataset.n, t.dataset.ver, promoted.qty, nextOrig);
          } else {
            var nextOrigQ = q > 0 ? buildOriginsMeta(metaQ.plain, metaQ.cond, metaQ.lots, metaQ) : [];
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
            var nextOrigAdd = buildOriginsMeta(metaAdd.plain, metaAdd.cond, metaAdd.lots, metaAdd);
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
        else if (a === 'coop') openCoopC();
        else if (a === 'coopnew') coopNewC();
        else if (a === 'coopcopy') coopCopyC();
        else if (a === 'coopwa') coopWaC();
        else if (a === 'coopoff') coopRevokeC();
        else if (a === 'coopleave') coopLeaveC();
        else if (a === 'coopjoin') coopJoinC();
        else if (a === 'coopkick') coopKickC(t.dataset.u, t.dataset.n);
        else if (a === 'sharerun') runShare();
        else if (a === 'sharecopy') copyShare();
        else if (a === 'sharewa') waShare();
        else if (a === 'copy') doCopy();
        else if (a === 'copyrun') runCopy();
       else if (a === 'shareimg') doShareImg();
        else if (a === 'shareimgrun') runShareImg('download');
        else if (a === 'shareimgcopy') runShareImg('copy');
        else if (a === 'print') doPrint();
        else if (a === 'bulk') doBulk();
        else if (a === 'bulkrun') runBulk();
        else if (a === 'bulkundo') runUndoBulk();
        else if (a === 'unbulk') doUnbulk();
        else if (a === 'unbulkrun') confirmUnbulk(t);
        else if (a === 'unbulkundo') runUndoUnbulk();
        else if (a === 'bulkcond') doBulkCond();
        else if (a === 'bulkcondrun') runBulkCond();
        else if (a === 'bulkcondundo') runUndoBulkCond();
        else if (a === 'progcard') progressCard();
        else if (a === 'dexmore') { dexLimit += 300; renderBody(); }
        else if (a === 'dexnew') openDexNew();
        else if (a === 'dexcreate') dexCreate(t.dataset.kind);
        else if (a === 'dexchoose') dexAssign(Number(t.dataset.dex), t.dataset.dset, t.dataset.dn, t.dataset.dexform || null);
        else if (a === 'dexclear') dexAssign(Number(t.dataset.dex), null, null, t.dataset.dexform || null);
        else if (a === 'dexfill') dexAutoFill();
        else if (a === 'dexaskdelete') askDexDelete(t.dataset.bid);
        else if (a === 'dexdelete') dexDelete(t.dataset.bid);
        else if (a === 'zoomcard') openZoom(t.querySelector('img'));
        else if (a === 'favtoggle') {
          var cFav = findCard(t.dataset.n);
          toggleFav(t.dataset.n, cFav ? (cFav._lang || effLang(st.set)) : effLang(st.set));
        }
        else if (a === 'binderremove') removeFromCurrentBinder(t.dataset.n, t.dataset.dex, t.dataset.dexform || null);
        else if (a === 'cbmember') openCbMember(t.dataset.n);
        else if (a === 'cbtoggle') {
          var cCb = findCard(t.dataset.n);
          cbToggleFromSheet(t.dataset.bid, t.dataset.n, cCb ? (cCb._lang || effLang(st.set)) : effLang(st.set));
        }
        else if (a === 'cbnew') openCbNew(t.dataset.withn);
        else if (a === 'cbcreate') cbCreate(t.dataset.withn);
        else if (a === 'cbpreset') cbPreset(t.dataset.key);
        else if (a === 'cbedit') openCbEdit();
        else if (a === 'cbdexpick') setCbIconDex(t.dataset.dex);
        else if (a === 'cbdexclear') setCbIconDex(0);
        else if (a === 'cbcolorreset') {
          var inp1 = $('#fn-cb-color'), inp2 = $('#fn-cb-color-2');
          var hex1 = $('#fn-cb-color-hex'), hex2 = $('#fn-cb-color-2-hex');
          if (inp1) inp1.value = '#a855f7';
          if (hex1) hex1.value = '#a855f7';
          if (inp2) inp2.value = '#06d6a0';
          if (hex2) hex2.value = '#06d6a0';
          t.dataset.reset = '1';
          toast('Cores redefinidas para o padrão.');
        }
        else if (a === 'cbsave') cbSaveEdit();
        else if (a === 'cbaskdelete') askCbDelete();
        else if (a === 'cbmerge') openCbMerge();
        else if (a === 'cbmergego') cbMergeGo(false);
        else if (a === 'cbmergeok') cbMergeGo(true);
        else if (a === 'cbdelete') cbDelete();
        else if (a === 'cbadd') openCbAdd();
        else if (a === 'cbaddlang') {
          cbAddLang = t.dataset.lang || 'pt';
          cbAddLimit = 60;
          $$('#fn-cp-lang button').forEach(function (bBtn) { bBtn.classList.toggle('is-on', bBtn === t); });
          renderCbAdd((($('#fn-cp-q') || {}).value || ''));
        }
        else if (a === 'cbaddmore') { cbAddLimit += 60; renderCbAdd((($('#fn-cp-q') || {}).value || '')); }
        else if (a === 'cbpick') cbPick(t.dataset.set, t.dataset.cn, t.dataset.lang);
        else if (a === 'cbbatch') openCbBatchAdd(t.dataset.bid);
        else if (a === 'cbbatchrun') runCbBatchAdd();
        else if (a === 'cbbatchrem') openCbBatchRemove(t.dataset.bid);
        else if (a === 'cbbatchremrun') runCbBatchRemove();
        else if (a === 'cbbatchremundo') runUndoBatchRemove();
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
    document.addEventListener('keydown', function (e) {
      if (!e.target || !e.target.matches || !e.target.matches('input[data-origem-input]')) return;
      if (e.key === 'Enter') { e.preventDefault(); closeAllOriginMenus(); saveWrittenOrigin(e.target); e.target.blur(); }
      else if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        e.target.value = e.target.dataset.orig || ''; closeAllOriginMenus(); e.target.blur();
      }
    });
    document.addEventListener('focusin', function (e) {
      if (e.target && e.target.matches && e.target.matches('.origem-field')) openOriginMenu(e.target);
    });
    document.addEventListener('input', function (e) {
      if (!e.target || !e.target.matches || !e.target.matches('.origem-field')) return;
      var box = e.target.closest('.origem-control'), menu = box && box.querySelector('.origem-menu');
      if (menu && menu.hidden) openOriginMenu(e.target); else filterOriginMenu(e.target);
    });
    // sair do campo salva o que foi digitado (a lista não tira o foco ao ser tocada)
    document.addEventListener('focusout', function (e) {
      if (!e.target || !e.target.matches || !e.target.matches('.origem-field')) return;
      var inp = e.target;
      setTimeout(function () {
        if (document.activeElement === inp) return;
        closeAllOriginMenus();
        if (inp.isConnected) saveWrittenOrigin(inp);
      }, 0);
    });
    document.addEventListener('mousedown', function (e) {
      if (e.target.closest && e.target.closest('.origem-menu')) e.preventDefault();
    });
    // 18/12/2026: sugestões de "Outra variação" (Assinada, Alterada…)
    document.addEventListener('click', function (e) {
      var pk = e.target.closest ? e.target.closest('[data-var-pick]') : null;
      if (!pk) return;
      e.preventDefault();
      var d = pk.dataset;
      setGradeSync(d.n, d.ver, d.lot, 'var', d.varPick);
    });
    document.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'fn-home-sort') {
        st.homeSort = e.target.value;
        LS.set('homeSort', st.homeSort);
        renderBody();
        renderSide();
        return;
      }
      if (e.target && (e.target.id === 'fn-cb-color-hex' || e.target.id === 'fn-cb-color-2-hex')) {
        var fixed = normHex(e.target.value);
        if (fixed) {
          e.target.value = fixed;
        } else {
          // Se digitou algo inválido, restaura o valor atual do input color
          var pair = e.target.id === 'fn-cb-color-hex' ? $('#fn-cb-color') : $('#fn-cb-color-2');
          if (pair) e.target.value = pair.value;
        }
        return;
      }
 if (e.target && e.target.matches && e.target.matches('.fn-qty-input[data-qty-input]')) {
 commitQtyInput(e.target);
 return;
 }
      if (e.target && e.target.matches && e.target.matches('[data-var-toggle]')) {
        var vd = e.target.dataset, vk = ' data-n="' + esc(vd.n) + '" data-ver="' + esc(vd.ver) + '"' + (vd.lot != null ? ' data-lot="' + vd.lot + '"' : '');
        if (e.target.checked) { varOpen[vk] = true; var cV = findCard(vd.n); if (cV) patchOne(ck(cV)); setTimeout(function () { var inp = document.querySelector('#fn-overlay input[data-grade-field="var"][data-n="' + CSS.escape(vd.n) + '"][data-ver="' + CSS.escape(vd.ver) + '"]' + (vd.lot != null ? '[data-lot="' + vd.lot + '"]' : ':not([data-lot])')); if (inp) inp.focus(); }, 60); }
        else { delete varOpen[vk]; setGradeSync(vd.n, vd.ver, vd.lot, 'var', ''); var cV2 = findCard(vd.n); if (cV2) patchOne(ck(cV2)); }
        return;
      }
      if (e.target && e.target.matches && e.target.matches('[data-grade-field]')) {
        var gd = e.target.dataset;
        setGradeSync(gd.n, gd.ver, gd.lot, gd.gradeField, gd.gradeField === 'toggle' ? '' : e.target.value);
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
      if (e.target && (
        e.target.id === 'fn-cb-color' || e.target.id === 'fn-cb-color-2' ||
        e.target.id === 'fn-cb-color-hex' || e.target.id === 'fn-cb-color-2-hex'
      )) {
        var rst = $('#fn-overlay [data-act="cbcolorreset"]');
        if (rst) rst.dataset.reset = '0';

        // Sincroniza Seletor Visual -> Campo Hexadecimal
        if (e.target.id === 'fn-cb-color' && $('#fn-cb-color-hex')) {
          $('#fn-cb-color-hex').value = e.target.value;
        } else if (e.target.id === 'fn-cb-color-2' && $('#fn-cb-color-2-hex')) {
          $('#fn-cb-color-2-hex').value = e.target.value;
        }

        // Sincroniza Campo Hexadecimal -> Seletor Visual (se o hex digitado for válido)
        if (e.target.id === 'fn-cb-color-hex') {
          var valid1 = normHex(e.target.value);
          if (valid1 && $('#fn-cb-color')) $('#fn-cb-color').value = valid1;
        } else if (e.target.id === 'fn-cb-color-2-hex') {
          var valid2 = normHex(e.target.value);
          if (valid2 && $('#fn-cb-color-2')) $('#fn-cb-color-2').value = valid2;
        }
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
 if (st.organize) { setOrganize(false); return; }
 if (document.body.classList.contains('fn-focus') || document.body.classList.contains('fn-table-focus')) { exitFocus(); return; }
 }
 var ae = document.activeElement;
 var isTypingField = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
 if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && st.view === 'binder' && $('#fn-overlay').hidden && !isTypingField) {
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
            var headPart = k.slice(0, colonIdx);
            var basePart = k.slice(colonIdx + 1);
            var atIdx = headPart.indexOf('@');
            var mapLookup = atIdx > 0 ? (headPart.slice(atIdx + 1) + '@' + basePart) : basePart;
            if (!dexAnyKeys.has(mapLookup)) dexAnyKeys.set(mapLookup, k);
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
      var isDexShare = hasCards && ids.some(function (x) { return x && (x.dex != null || x.empty || x._dex_meta); });
      var metaItem = hasCards ? ids.filter(function (x) { return x && x._manual_meta; })[0] : null;
var dexMetaItem = hasCards ? ids.filter(function (x) { return x && x._dex_meta; })[0] : null;
var isFormasShare = isDexShare && ((dexMetaItem && dexMetaItem.formas) || ids.some(function (x) { return x && x.formId; }));

      var sharedManualOwned = {};
      if (metaItem && metaItem.owned && typeof metaItem.owned === 'object') {
        Object.keys(metaItem.owned).forEach(function (k) {
          var suffix = String(k).replace(/^mcb:[^:]+:/, '');
          sharedManualOwned['mcb:shared:' + suffix] = metaItem.owned[k];
        });
      }

      var dexFromVal = 1, dexToVal = 1025;
      if (isDexShare) {
        if (dexMetaItem && dexMetaItem.dexFrom != null && dexMetaItem.dexTo != null) {
          dexFromVal = Number(dexMetaItem.dexFrom);
          dexToVal = Number(dexMetaItem.dexTo);
        } else {
          var dexNums = ids.map(function (x) { return x && Number(x.dex); }).filter(function (n) { return isFinite(n) && n > 0; });
          if (dexNums.length) {
            dexFromVal = Math.min.apply(null, dexNums);
            dexToVal = Math.max.apply(null, dexNums);
          }
        }
      }

      var binder = hasCards ? {
        id: 'shared',
        name: row.binder_name || (isFormasShare ? 'Pokédex de Formas compartilhada' : isDexShare ? 'Pokédex compartilhada' : 'Fichário compartilhado'),
        emoji: isFormasShare ? '✨' : isDexShare ? '🌐' : '📚',
        filter_config: isDexShare
          ? (isFormasShare ? { type: 'formasdex' } : { type: 'masterdex', dexFrom: dexFromVal, dexTo: dexToVal })
          : { type: 'manual', manual_owned: sharedManualOwned },
        card_ids: ids.filter(function (x) { return x && !x.empty && !x._manual_meta && !x._dex_meta && x.set; })
      } : null;

      SHARE = { keys: keys, entries: entries, dexAnyKeys: dexAnyKeys, dex: isDexShare, binder: binder };
      if (binder) {
        st.set = (isDexShare ? 'dex:' : 'cb:') + 'shared';
        st.view = 'grid';
        st.pocket = { 2: '4', 3: '9', 4: '16', 6: '20b', 7: '12' }[row.layout] || '9';
        if (isDexShare && dexMetaItem && dexMetaItem.dexMode === 'var') {
          st.dexModes = Object.assign({}, st.dexModes || {}, { 'dex:shared': 'var' });
        }
        if (!isDexShare && metaItem && metaItem.progMode === 'cards') {
          st.progModes = Object.assign({}, st.progModes || {}, { 'cb:shared': 'cards' });
        }
      }
      else {
        var m = raw.match(/^(.*?)(?:-(en|jp|cn))?$/);
        var base = (m && m[1]) || 'me04';
        var lang = (m && m[2]) || 'pt';
        st.set = isLangCopy(base) || SET_CATALOG.some(function (x) { return x.id === base; }) ? base : 'me04';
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

function hasAnySlotQueueBusy() {
  return Object.keys(slotSaveQueues).some(function (k) {
    return slotSaveQueues[k] && (slotSaveQueues[k].inFlight || slotSaveQueues[k].dirty);
  });
}

 function onData() {
    logVisit();
  clearTimeout(dataT);
  dataT = setTimeout(function () {
    if (new URLSearchParams(location.search).get('s') && !SHARE) return;
    if (cbBusy || dexBusy || orderBusy() || hasAnyManualQueueBusy() || hasAnySlotQueueBusy() || Object.keys(busy).some(function (k) { return !!busy[k]; })) return;
      if (Date.now() - lastManualSaveTs < 1500) return;
      banner();
      if (engineReady()) { cleanupAndEnsureNatDex(); resetDexIconCache(); progCache = {}; loadCur(); renderHero(); renderBody(); renderSide(); }
      // "Meus artistas" aberto (ex.: pelo link #artista:) antes da coleção chegar: refaz a contagem "X de Y cartas"
      if ($('#fn-ar') && artistList) { artistList = artistStats(); var arq = $('#fn-ar-q'); renderArtists(arq ? arq.value : ''); }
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
  var oldOff = false;
  // Escarlate e Violeta e as coleções antigas chegam depois do arranque. O app.js só as busca para quem está logado,
  // então visitante, demonstração e link compartilhado ficavam em "Carregando…" para sempre.
  // Devolve true quando é preciso esperar as cartas antes de desenhar (o boot roda de novo quando chegam).
  function waitLazySets() {
    if (typeof loadLazySets !== 'function' || _lazySetsLoaded) return false;
    var want = location.hash.slice(1);
    var missing = !!want && want !== 'home' && !/^(dex|cb|pk):/.test(want) && !(SET_CARDS_MAP[want] && SET_CARDS_MAP[want]().length);
    var wait = DEMO || missing || !!new URLSearchParams(location.search).get('s');
    document.addEventListener('lazy-sets-loaded', wait ? boot : onData, { once: true });
    if (wait) $('#fn-body').innerHTML = '<div class="fn-empty">Carregando as cartas…</div>';
    loadLazySets();
    return wait;
  }
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (DEMO || SHARE || !loggedIn() || !hiddenAt || Date.now() - hiddenAt < 15000) return;
    if (cbBusy || dexBusy || ($('#fn-overlay') && !$('#fn-overlay').hidden) || hasAnyManualQueueBusy() || hasAnySlotQueueBusy()) return;
    Promise.resolve(loadCustomBinders()).then(function () { manualOwnedMemory = {}; onData(); });
  });
  window.mdOnQueued = function () { toast('Sem conexão: guardei a marcação e envio quando a internet voltar.'); };

  var visitLogged = false;
  function logVisit() {
    if (visitLogged || DEMO || !sbClient || typeof uid !== 'function' || !uid()) return;
    visitLogged = true;
    sbClient.from('tab_visits').upsert({ user_id: uid(), tab_id: 'fichario', visit_date: new Date().toISOString().slice(0, 10) },
      { onConflict: 'user_id,tab_id,visit_date', ignoreDuplicates: true }).then(function () { }, function () { visitLogged = false; });
  }

  // ── fichário cooperativo (cartas): até 5 pessoas marcam e editam o mesmo fichário personalizado ──
  var coopC = {}, coopCurC = null, coopUrlC = '', coopPollTC = null, coopPollingC = false, coopTokC = null, coopInviteC = null, coopBooted = false;
  try { var ct0 = new URLSearchParams(location.search).get('coop'); if (/^[0-9a-f]{32}$/.test(ct0 || '')) coopTokC = ct0; } catch (e) { }
  async function loadCoopC() {
    coopC = {};
    if (DEMO || SHARE || !loggedIn()) { window.mdCoopIds = {}; return; }
    var r = await sbClient.rpc('coop_mine', { p_kind: 'cards' });
    (r.data || []).forEach(function (x) { coopC[x.binder_id] = x; });
    try { (customBinders || []).forEach(function (b) { if (b && b.user_id && b.user_id !== uid() && !coopC[b.id]) coopC[b.id] = { binder_id: b.id, people: 2, owner_name: 'outra pessoa', is_owner: false }; }); } catch (e) { }
    var ids = {}; Object.keys(coopC).forEach(function (k) { ids[k] = true; }); window.mdCoopIds = ids;
  }
  function coopTagC(b) { var c = b && coopC[b.id]; return c ? ' · cooperativo (' + c.people + ')' : ''; }
  function coopHeroC(b) { var c = b && coopC[b.id]; return !c ? '' : c.is_owner ? ' · cooperativo, ' + c.people + ' pessoas' : ' · cooperativo com ' + c.owner_name; }
  function coopLinkC(tok) { return new URL('fichario-novo.html?coop=' + encodeURIComponent(tok), location.href).href; }
  async function openCoopC() {
    var b = cur.binder; if (!b || DEMO || SHARE || cbType(b) !== 'manual') return;
    if (!loggedIn()) { toast('Entre no MyDeck para cooperar.'); return; }
    coopCurC = b; coopUrlC = '';
    openSheet('<div class="fn-form"><p class="fn-note">Carregando…</p></div>', 'Fichário cooperativo');
    var r = await sbClient.rpc('coop_info', { p_kind: 'cards', p_binder: b.id });
    if (r.error || !r.data) { console.error('[fichario] coop', r.error); openSheet('<div class="fn-form"><p class="fn-note">Não foi possível carregar. Tente de novo.</p></div>', 'Fichário cooperativo'); return; }
    renderCoopC(r.data);
  }
  function renderCoopC(d) {
    var b = coopCurC, people = 1 + (d.members || []).length, inv = d.invite, max = d.max || 5;
    // 30/12/2026: quem tem perfil público ganha o botão "Ver perfil" (abre o perfil em outra aba)
    var perfilBtn = function (tok, me) {
      return (tok && !me && /^[A-Za-z0-9_-]{20,40}$/.test(tok)) ? '<a class="fn-chip fn-coop-perfil" href="./#perfil/' + encodeURIComponent(tok) + '" target="_blank" rel="noopener">' + (typeof I === 'function' ? I('user', 14) : '') + 'Ver perfil</a>' : '';
    };
    var who = function (name, tag, me, kick) {
      return '<div class="fn-coop-p"><span class="fn-coop-av">' + esc((name || '?').charAt(0).toUpperCase()) + '</span><span class="fn-coop-n"><b>' + esc(name) + (me ? ' (você)' : '') + '</b><small>' + tag + '</small></span>' + (kick || '') + '</div>';
    };
    var list = who(d.owner.name, 'Dono', d.owner.is_me, perfilBtn(d.owner.perfil, d.owner.is_me)) + (d.members || []).map(function (m) {
      return who(m.name, 'Participa desde ' + new Date(m.joined_at).toLocaleDateString('pt-BR'), m.is_me,
        perfilBtn(m.perfil, m.is_me) + (d.is_owner && m.user_id ? '<button type="button" class="fn-chip" data-act="coopkick" data-u="' + esc(m.user_id) + '" data-n="' + esc(m.name) + '">Tirar</button>' : ''));
    }).join('');
    if (inv) coopUrlC = coopLinkC(inv.token);
    openSheet('<div class="fn-form">' +
      '<p class="fn-note">Todas as pessoas veem e mudam o mesmo fichário: marcar, desmarcar, adicionar ou tirar cartas, nome e cor. Só o dono exclui o fichário. A coleção principal de cada pessoa continua separada.</p>' +
      '<div class="fn-coop-list"><span class="fn-lbl">Pessoas · ' + people + ' de ' + max + '</span>' + list + '</div>' +
      (people >= max ? '<div class="fn-warn">O fichário já tem o máximo de pessoas.</div>'
        : inv ? '<label>Link de convite (vale até ' + new Date(inv.expires_at).toLocaleDateString('pt-BR') + ')<input id="fn-coop-url" type="text" readonly value="' + esc(coopUrlC) + '"></label>' +
            '<canvas id="fn-coop-qr" width="200" height="200"></canvas>' +
            '<div class="fn-row"><button type="button" class="fn-btn" data-act="coopcopy">' + I('clipboard', 14) + ' Copiar link</button><button type="button" class="fn-btn is-alt" data-act="coopwa">' + I('message', 14) + ' Enviar pelo WhatsApp</button></div>' +
            '<div class="fn-row"><button type="button" class="fn-chip" data-act="coopnew">Gerar outro link</button><button type="button" class="fn-chip" data-act="coopoff">Cancelar links</button></div>'
          : '<button type="button" class="fn-btn" data-act="coopnew">' + I('link', 14) + ' Gerar link de convite</button><p class="fn-note">O link vale 7 dias e serve para até ' + (max - people) + ' pessoa' + (max - people === 1 ? '' : 's') + '. Quem abrir precisa entrar com a conta do MyDeck.</p>') +
      (!d.is_owner ? '<button type="button" class="fn-btn is-alt" data-act="coopleave">Sair deste fichário</button>' : '') +
      '</div>', 'Fichário cooperativo · ' + (plainName(b.name) || 'Sem nome'));
    var qr = $('#fn-coop-qr'); if (qr && window.QRCode) QRCode.toCanvas(qr, coopUrlC, { width: 200, margin: 1, color: { dark: '#24211c', light: '#ffffff' } }, function () { }); else if (qr) qr.hidden = true;
  }
  async function refreshCoopSheetC() { var b = coopCurC; if (!b) return; var i = await sbClient.rpc('coop_info', { p_kind: 'cards', p_binder: b.id }); if (i.data) renderCoopC(i.data); }
  async function coopNewC() {
    var b = coopCurC; if (!b) return;
    var r = await sbClient.rpc('coop_create_invite', { p_kind: 'cards', p_binder: b.id });
    if (r.error) { toast(/Muitos/.test(r.error.message || '') ? 'Muitos links seguidos. Aguarde um pouco.' : 'Não foi possível gerar o link.'); return; }
    refreshCoopSheetC();
  }
  function coopCopyC() {
    if (!coopUrlC) return; var done = function () { toast('Link copiado!'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(coopUrlC).then(done, function () { var i = $('#fn-coop-url'); if (i) { i.select(); try { document.execCommand('copy'); } catch (e) { } } done(); });
    else { var i = $('#fn-coop-url'); if (i) { i.select(); try { document.execCommand('copy'); } catch (e) { } } done(); }
  }
  function coopWaC() { if (coopUrlC) window.open('https://wa.me/?text=' + encodeURIComponent('Vamos completar juntos o fichário “' + (coopCurC ? plainName(coopCurC.name) : '') + '” no MyDeck? Entre por aqui: ' + coopUrlC), '_blank', 'noopener'); }
  async function coopRevokeC() {
    var b = coopCurC; if (!b || !confirm('Cancelar os links de convite? Quem já entrou continua no fichário.')) return;
    var r = await sbClient.rpc('coop_revoke_invites', { p_kind: 'cards', p_binder: b.id });
    if (r.error) { toast('Não foi possível cancelar.'); return; }
    toast('Links cancelados.'); refreshCoopSheetC();
  }
  async function coopKickC(u, name) {
    var b = coopCurC; if (!b || !u || !confirm('Tirar ' + (name || 'esta pessoa') + ' do fichário?')) return;
    var r = await sbClient.rpc('coop_remove_member', { p_kind: 'cards', p_binder: b.id, p_user: u });
    if (r.error) { toast('Não foi possível tirar.'); return; }
    toast('Pessoa removida.'); await loadCoopC(); renderAll(); refreshCoopSheetC();
  }
  async function coopLeaveC() {
    var b = coopCurC || cur.binder; if (!b || !confirm('Sair do fichário “' + (plainName(b.name) || 'Sem nome') + '”? Ele some da sua lista; as outras pessoas continuam com ele.')) return;
    var r = await sbClient.rpc('coop_leave', { p_kind: 'cards', p_binder: b.id });
    if (r.error) { toast('Não foi possível sair.'); return; }
    closeSheet();
    try { var i = customBinders.findIndex(function (x) { return String(x.id) === String(b.id); }); if (i >= 0) customBinders.splice(i, 1); } catch (e) { }
    await loadCoopC(); progCache = {}; toast('Você saiu do fichário.'); pickSet('home');
  }
  // convite: fichario-novo.html?coop=<token>
  function clearCoopParamC() { try { var u = new URL(location.href); u.searchParams.delete('coop'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { } }
  async function handleCoopInviteC() {
    if (!coopTokC || SHARE || DEMO) return;
    if (!loggedIn()) { openSheet('<div class="fn-form"><p class="fn-note">Você recebeu um convite para um fichário cooperativo. <a href="./">Entre no MyDeck</a> e abra o link de novo para aceitar.</p></div>', 'Convite'); return; }
    var tok = coopTokC; coopTokC = null;
    var r = await sbClient.rpc('coop_invite_info', { p_token: tok }), d = r.data;
    if (r.error || !d || !d.ok) { clearCoopParamC(); openSheet('<div class="fn-form"><p class="fn-note">' + (d && d.reason === 'expirado' ? 'Este convite expirou. Peça um link novo para quem convidou você.' : 'Este convite não vale mais.') + '</p></div>', 'Convite'); return; }
    if (d.kind === 'sleeves') { location.replace('sleeves.html?coop=' + encodeURIComponent(tok)); return; }
    clearCoopParamC();
    if (d.already) { pickSet('cb:' + d.binder_id); toast('Você já participa deste fichário.'); return; }
    coopInviteC = tok;
    openSheet('<div class="fn-form"><p class="fn-note"><b>' + esc(d.owner_name) + '</b> convidou você para o fichário <b>“' + esc(plainName(d.name) || 'Sem nome') + '”</b>.</p>' +
      '<p class="fn-note">Vocês vão marcar e editar o mesmo fichário: o que um marcar aparece para o outro. Hoje ele tem ' + d.people + ' pessoa' + (d.people === 1 ? '' : 's') + ' (máximo ' + d.max + '). A sua coleção principal continua só sua.</p>' +
      (d.people >= d.max ? '<div class="fn-warn">O fichário já está cheio.</div>' : '<button type="button" class="fn-btn" data-act="coopjoin">Entrar no fichário</button>') + '</div>', 'Convite para cooperar');
  }
  async function coopJoinC() {
    var tok = coopInviteC; if (!tok) return; coopInviteC = null;
    var r = await sbClient.rpc('coop_join', { p_token: tok });
    if (r.error || !r.data) { toast((r.error && r.error.message) || 'Não foi possível entrar.'); return; }
    closeSheet();
    await Promise.resolve(loadCustomBinders()); await loadCoopC(); progCache = {};
    pickSet('cb:' + r.data.binder_id); toast('Pronto! Agora vocês completam este fichário juntos.');
  }
  // a versão do banco substitui a da tela (marcações e cartas que a outra pessoa mudou)
  function applyCoopRowC(row) {
    var bid = String(row.id);
    delete manualOwnedMemory[bid];
    if (manualSaveQueues[bid]) manualSaveQueues[bid].lastConfirmedMap = Object.assign({}, (row.filter_config && row.filter_config.manual_owned) || {});
    try { var i = customBinders.findIndex(function (x) { return String(x.id) === bid; }); if (i >= 0) customBinders[i] = row; } catch (e) { }
    var here = cur.binder && String(cur.binder.id) === bid;
    progCache = {};
    if (here && isCb(st.set)) { loadCur(); renderAll(); } else renderSide();
  }
  window.mdCoopConflict = function (id) {
    setTimeout(async function () {
      var r = await sbClient.from('custom_binders').select('*').eq('id', id).limit(1);
      if (r.data && r.data[0]) applyCoopRowC(r.data[0]);
      toast('Outra pessoa mudou este fichário agora. Atualizei a tela — faça de novo.');
    }, 700);
  };
  // atualização automática do fichário cooperativo aberto
  async function coopPollC() {
    if (coopPollingC || document.hidden || SHARE || DEMO || !loggedIn()) return;
    if (!isCb(st.set) || !cur.binder || !coopC[cur.binder.id]) return;
    var bid = String(cur.binder.id), oq = (typeof orderQueues !== 'undefined' && orderQueues) ? orderQueues[bid] : null;
    if (cbBusy || hasAnyManualQueueBusy() || (oq && (oq.inFlight || oq.dirty))) return; // espera as gravações daqui
    coopPollingC = true;
    try {
      var r = await sbClient.from('custom_binders').select('*').eq('id', bid).limit(1);
      if (r.error) return;
      if (!r.data || !r.data[0]) {
        try { var i = customBinders.findIndex(function (x) { return String(x.id) === bid; }); if (i >= 0) customBinders.splice(i, 1); } catch (e) { }
        await loadCoopC(); toast('Você não participa mais deste fichário.'); pickSet('home'); return;
      }
      var row = r.data[0];
      if (row.updated_at !== cur.binder.updated_at && !cbBusy && !hasAnyManualQueueBusy() && cur.binder && String(cur.binder.id) === bid) applyCoopRowC(row);
    } finally { coopPollingC = false; }
  }
  function startCoopPollC() {
    if (coopPollTC || SHARE || DEMO) return;
    coopPollTC = setInterval(coopPollC, 5000);
    setInterval(function () { if (loggedIn() && !document.hidden) loadCoopC().then(function () { renderSide(); }); }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) coopPollC(); });
  }
  // espera o login e os fichários chegarem uma vez (o app.js costuma carregá-los antes desta página)
  function coopBootC() {
    if (coopBooted || SHARE || DEMO) return; coopBooted = true;
    var n = 0, t = setInterval(async function () {
      n++;
      var ready = loggedIn() && typeof customBinders !== 'undefined' && Array.isArray(customBinders) && (customBinders.length > 0 || n > 10);
      if (!ready && n < 40) return;
      clearInterval(t);
      if (loggedIn()) { await loadCoopC(); renderSide(); if (isCb(st.set)) renderAll(); }
      handleCoopInviteC(); startCoopPollC();
    }, 400);
  }

  // 18/12/2026: ?carta=<número> abre direto o detalhe da carta (vem da busca do topo do site)
  var cardLinkDone = false;
  function openCardFromLink() {
    if (cardLinkDone) return;
    var qs = new URLSearchParams(location.search), want = qs.get('carta');
    if (!want) { cardLinkDone = true; return; }
    var tries = 0;
    (function attempt() {
      var c = (cur.cards || []).filter(function (x) { return String(parseInt(x.n, 10)) === String(parseInt(want, 10)) || String(x.n) === want; })[0];
      if (c) {
        cardLinkDone = true;
        qs.delete('carta');
        try { history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs.toString() : '') + location.hash); } catch (e) { }
        openDetail(ck(c));
        return;
      }
      if (++tries < 60) setTimeout(attempt, 150); else cardLinkDone = true;
    })();
  }
  // 28/12/2026 (minigame): "Ver cartas" de um Pokémon. Sem coleção, abre a busca do menu com o nome (as que a pessoa tem vêm
  // primeiro); com coleção, abre a coleção já filtrada. Só navega: não marca nada.
  function buscarCartas(sid, nome) {
    nome = String(nome || '').slice(0, 60);
    if (sid && SET_CATALOG.some(function (s) { return s.id === setKey(sid); })) {
      pickSet(sid);
      if (nome) { st.q = nome; $('#fn-q').value = nome; renderBody(); }
      return;
    }
    if (!nome) return;
    closeSheet(); openDrawer();
    // as coleções antigas carregam depois: refaz a busca quando chegarem
    if (typeof _lazySetsLoaded !== 'undefined' && !_lazySetsLoaded && typeof loadLazySets === 'function') {
      document.addEventListener('lazy-sets-loaded', function () {
        tcIdx = null;
        var i2 = $('.fn-drawer .fn-tsearch'); if (i2 && i2.value === nome) applyTreeFilter($('.fn-drawer'));
      }, { once: true });
      loadLazySets();
    }
    var inp = $('.fn-drawer .fn-tsearch'); if (!inp) return;
    inp.value = nome; applyTreeFilter($('.fn-drawer'));
    var h = $('.fn-drawer .fn-sheet-h h3'); if (h) h.textContent = 'Cartas de ' + nome;
    var bx = $('.fn-drawer .fn-sheet-b'); if (bx) bx.scrollTop = 0;
  }
  window.fnBuscarCartas = buscarCartas;
  function buscaDoLink() {
    var qs = new URLSearchParams(location.search), sid = qs.get('abrir'), nome = qs.get('busca') || qs.get('cartas');
    if (!sid && !nome) return;
    qs.delete('abrir'); qs.delete('busca'); qs.delete('cartas');
    try { history.replaceState(history.state, '', location.pathname + (qs.toString() ? '?' + qs.toString() : '') + location.hash); } catch (e) { }
    buscarCartas(sid, nome);
  }
  function boot() {
    if (!engineReady()) { setTimeout(boot, 50); return; }
    if (!oldOff) { neutralizeOldRenderers(); oldOff = true; }
    if (waitLazySets()) return;
    var tok = new URLSearchParams(location.search).get('s');
    if (tok) {
      bind();
      loadShare(tok).then(function (ok) { banner(); if (ok) { applyLinkFilters(); renderAll(); } else $('#fn-body').innerHTML = '<div class="fn-empty">Este link de compartilhamento não é válido ou foi apagado. <a href="./">Ir para o MyDeck</a></div>'; });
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

    // 22/12/2026: ao recarregar um fichário personalizado, a ordem padrão é a da Pokédex (como quando ele é aberto pelo menu)
    if (isCb(st.set) && st.sort === 'num') st.sort = defaultSort();
    ensureFab();
    bind(); banner(); renderAll();
    coopBootC();
    openArtistFromLink();
    openCardFromLink();
    buscaDoLink();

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
            .order('updated_at', { ascending: false, nullsFirst: false })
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
        await loadCoopC();
        renderAll();
        handleCoopInviteC(); startCoopPollC();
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
  return !!(cbBusy || dexBusy || manualInFlight || orderBusy() || hasAnySlotQueueBusy() || Object.keys(busy).some(function (k) { return !!busy[k]; }));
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
