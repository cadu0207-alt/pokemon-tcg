// 01/01/2027 — Escanear cartas pela câmera (página de TESTE, fora do menu do site).
// Como funciona: a câmera mostra um retângulo-guia; a cada ~1 s o leitor de texto (Tesseract, roda no aparelho)
// lê a faixa de baixo da carta procurando o número impresso ("025/182"). O total (182) aponta as coleções possíveis
// (set_totais.js) e o número aponta a carta; o nome lido no topo desempata quando duas coleções têm o mesmo total.
// A carta entra na fila quando a mesma leitura se repete duas vezes seguidas. Na revisão a pessoa confere versão,
// quantidade e troca alguma carta lida errado, e salva num fichário personalizado (cb_add_cards + cb_apply_owned).
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var TESS_BASE = new URL('vendor/tesseract-5.1.1/', location.href).href;
  var LANG_COPIES = { cel30jp: 1, cel30cn: 1, zsv10pt5cn: 1, rsv10pt5cn: 1 };

  var state = {
    lang: 'pt',
    stream: null,
    running: false,
    busy: false,
    worker: null,
    workerLoading: null,
    items: [],          // {id, sid, c, lang, ver, qty, alts:[{sid,c}], unsure}
    lastKey: '',        // última leitura (para exigir 2 leituras iguais seguidas)
    lastAddedKey: '',   // evita repetir a mesma carta sem ela sair da frente da câmera
    catalogReady: false,
    binders: [],
    seq: 0
  };

  // ── utilidades ───────────────────────────────────────────────
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  function brl(v) { return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function status(msg) { var el = $('#sc-status'); if (el) el.textContent = msg; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function bigrams(s) { var out = []; for (var i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2)); return out; }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    var A = bigrams(a), B = bigrams(b); if (!A.length || !B.length) return 0;
    var m = {}, hit = 0; A.forEach(function (g) { m[g] = (m[g] || 0) + 1; });
    B.forEach(function (g) { if (m[g] > 0) { m[g]--; hit++; } });
    return (2 * hit) / (A.length + B.length);
  }
  // quanto o nome da carta aparece no texto lido (procura a melhor "janela" do mesmo tamanho)
  function nameScore(name, text) {
    var n = norm(name).replace(/ /g, ''), t = norm(text).replace(/ /g, '');
    if (!n || !t) return 0;
    if (t.indexOf(n) >= 0) return 1;
    var best = 0, L = n.length;
    for (var i = 0; i + Math.max(3, L - 2) <= t.length; i++) {
      for (var d = -1; d <= 1; d++) {
        var w = t.substr(i, L + d); if (w.length < 3) continue;
        var s = dice(n, w); if (s > best) best = s;
      }
    }
    return best;
  }

  // ── catálogo ─────────────────────────────────────────────────
  function setIds() {
    if (typeof SET_CARDS_MAP === 'undefined') return [];
    return Object.keys(SET_CARDS_MAP).filter(function (id) { return !LANG_COPIES[id]; });
  }
  function cardsOf(sid) { try { return SET_CARDS_MAP[sid]() || []; } catch (e) { return []; } }
  function setLabel(sid) {
    var e = (typeof SET_CATALOG !== 'undefined') ? SET_CATALOG.find(function (x) { return x.id === sid; }) : null;
    return e ? e.label : sid.toUpperCase();
  }
  function setOrder(sid) {
    if (typeof SET_CATALOG === 'undefined') return 999;
    var i = SET_CATALOG.findIndex(function (x) { return x.id === sid; });
    return i < 0 ? 999 : i;
  }
  function cardName(c, lang) { return (lang === 'en' && c.nameEn) ? c.nameEn : c.name; }
  function imgOf(c, sid, lang) {
    try { if (typeof getBinderImg === 'function') return getBinderImg(c, sid, lang === 'en' ? 'en' : undefined) || c.img; } catch (e) { }
    return c.img;
  }
  function slotsOf(c, sid) {
    try { if (typeof getSlots === 'function') { var s = getSlots(c, sid); if (s && s.length) return s; } } catch (e) { }
    return [{ ver: c.base ? 'N' : 'SP', price: c.price }];
  }
  function priceOf(it) {
    var sl = slotsOf(it.c, it.sid).filter(function (s) { return s.ver === it.ver; })[0];
    var p = (it.lang === 'en' && it.c.price_en != null) ? it.c.price_en : (sl && sl.price != null ? sl.price : it.c.price);
    return Number(p) || 0;
  }
  function verLabel(v) {
    return ({ N: 'Normal', RH: 'Reverse', RH2: 'Reverse 2', F: 'Foil', SP: 'Especial', H: 'Holo' })[v] || v;
  }

  // candidatas a partir do número e total impressos
  function candidatesFor(num, total) {
    var tot = window.SET_PRINTED_TOTAL || {}, out = [];
    var n = parseInt(num, 10);
    setIds().forEach(function (sid) {
      if (Number(tot[sid]) !== Number(total)) return;
      cardsOf(sid).forEach(function (c) { if (parseInt(c.n, 10) === n && /^\d+$/.test(String(c.n))) out.push({ sid: sid, c: c }); });
    });
    return out;
  }
  function rankByName(cands, text, lang) {
    return cands.map(function (x) {
      var s = Math.max(nameScore(cardName(x.c, lang), text), nameScore(x.c.name, text), x.c.nameEn ? nameScore(x.c.nameEn, text) : 0);
      return { sid: x.sid, c: x.c, score: s };
    }).sort(function (a, b) { return (b.score - a.score) || (setOrder(a.sid) - setOrder(b.sid)); });
  }

  // busca manual (nome, "025/182" ou "025")
  function manualSearch(q) {
    q = String(q || '').trim(); if (q.length < 2) return [];
    var m = q.match(/^(\d{1,3})\s*\/\s*(\d{2,3})$/);
    if (m) return candidatesFor(m[1], m[2]).slice(0, 30);
    var onlyNum = /^\d{1,3}$/.test(q) ? parseInt(q, 10) : null, nq = norm(q), out = [];
    setIds().forEach(function (sid) {
      cardsOf(sid).forEach(function (c) {
        if (onlyNum != null ? parseInt(c.n, 10) === onlyNum : (norm(c.name).indexOf(nq) >= 0 || (c.nameEn && norm(c.nameEn).indexOf(nq) >= 0))) out.push({ sid: sid, c: c });
      });
    });
    out.sort(function (a, b) { return setOrder(a.sid) - setOrder(b.sid); });
    return out.slice(0, 40);
  }

  function loadCatalog() {
    return new Promise(function (resolve) {
      var done = false;
      function fin() { if (done) return; done = true; state.catalogReady = true; resolve(); }
      document.addEventListener('lazy-sets-loaded', fin, { once: true });
      try { if (typeof loadLazySets === 'function') loadLazySets(); else fin(); } catch (e) { fin(); }
      setTimeout(fin, 20000);
    });
  }

  // ── leitor de texto ──────────────────────────────────────────
  function getWorker() {
    if (state.worker) return Promise.resolve(state.worker);
    if (state.workerLoading) return state.workerLoading;
    if (typeof Tesseract === 'undefined') return Promise.reject(new Error('leitor indisponível'));
    status('Baixando o leitor de texto (só na primeira vez)…');
    state.workerLoading = Tesseract.createWorker('eng', 1, {
      workerPath: TESS_BASE + 'worker.min.js',
      corePath: TESS_BASE,
      langPath: TESS_BASE + 'lang',
      workerBlobURL: false
    }).then(function (w) { state.worker = w; return w; });
    return state.workerLoading;
  }

  // recorta uma parte da imagem (em frações do retângulo da carta), aumenta e deixa em tons de cinza com mais contraste
  function crop(src, box, fx, fy, fw, fh, outW) {
    var sx = box.x + box.w * fx, sy = box.y + box.h * fy, sw = box.w * fw, sh = box.h * fh;
    var scale = outW / sw, cv = document.createElement('canvas');
    cv.width = Math.round(sw * scale); cv.height = Math.round(sh * scale);
    var g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    var im = g.getImageData(0, 0, cv.width, cv.height), d = im.data, min = 255, max = 0, i, v;
    for (i = 0; i < d.length; i += 4) { v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = v; if (v < min) min = v; if (v > max) max = v; }
    var span = Math.max(40, max - min);
    for (i = 0; i < d.length; i += 4) { v = (d[i] - min) * 255 / span; d[i] = d[i + 1] = d[i + 2] = v; }
    g.putImageData(im, 0, 0);
    return cv;
  }

  async function ocr(canvas, digits) {
    var w = await getWorker();
    await w.setParameters(digits
      ? { tessedit_char_whitelist: '0123456789/', tessedit_pageseg_mode: '11' }
      : { tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' });
    var r = await w.recognize(canvas);
    return (r && r.data && r.data.text) || '';
  }

  function parseNumbers(text) {
    var out = [], re = /(\d{1,3})\s*\/\s*(\d{2,3})/g, m;
    while ((m = re.exec(text))) out.push({ n: m[1], total: m[2] });
    return out;
  }

  // lê uma imagem (quadro da câmera ou foto) e devolve a carta mais provável + alternativas
  // ── índice de imagens (data/indice_cartas.json, gerado pela automação do GitHub) ──
  var IDX = null, idxLoading = null;
  function loadIndex() {
    if (IDX || idxLoading) return idxLoading || Promise.resolve(IDX);
    idxLoading = fetch('data/indice_cartas.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !Array.isArray(j.k) || !j.k.length || typeof mdCardHash === 'undefined') return null;
      var n = j.k.length, bin = atob(j.c), cols = new Uint8Array(bin.length), nib = new Uint8Array(n * 16), pos = {};
      for (var i = 0; i < bin.length; i++) cols[i] = bin.charCodeAt(i);
      for (i = 0; i < n * 16; i++) nib[i] = parseInt(j.p[i], 16);
      j.k.forEach(function (k, i2) { pos[k] = i2; });
      IDX = { keys: j.k, nib: nib, cols: cols, pos: pos, art: j.art || mdCardHash.ART, n: n, name: null };
      return IDX;
    }).catch(function () { return null; });
    return idxLoading;
  }
  var POP4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  function idxDist(f, fn, i) {
    var h = 0, c = 0, o = i * 16, q = i * 32, k;
    for (k = 0; k < 16; k++) h += POP4[fn[k] ^ IDX.nib[o + k]];
    for (k = 0; k < 32; k++) c += Math.abs(f.c[k] - IDX.cols[q + k]);
    return h / 64 + 0.35 * Math.min(1, c / (32 * 60));
  }
  // impressão digital da arte da carta que está no retângulo. A carta quase nunca fica exatamente encaixada, então
  // calcula também para o retângulo um pouco deslocado e um pouco maior/menor, e usa a variação que mais combinar.
  var VARIANTES = (function () {
    var out = [];
    [1, 0.94, 1.06].forEach(function (s) { [-0.05, 0, 0.05].forEach(function (dx) { [-0.05, 0, 0.05].forEach(function (dy) { out.push([s, dx, dy]); }); }); });
    return out;
  })();
  function frameFeatures(src, box) {
    if (!IDX) return null;
    var a = IDX.art, N = mdCardHash.N, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
    var g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    return VARIANTES.map(function (v) {
      var w = box.w * v[0], h = box.h * v[0];
      var b = { x: box.x + (box.w - w) / 2 + box.w * v[1], y: box.y + (box.h - h) / 2 + box.h * v[2], w: w, h: h };
      g.drawImage(src, b.x + b.w * a.x, b.y + b.h * a.y, b.w * a.w, b.h * a.h, 0, 0, N, N);
      var f = mdCardHash.features(g.getImageData(0, 0, N, N).data, 4), fn = [];
      for (var i = 0; i < 16; i++) fn.push(parseInt(f.p[i], 16));
      f.nib = fn;
      return f;
    });
  }
  function featDist(feats, i) {
    var m = 9; for (var k = 0; k < feats.length; k++) { var d = idxDist(feats[k], feats[k].nib, i); if (d < m) m = d; }
    return m;
  }
  function cardByKey(key) {
    var p = key.indexOf('|'), sid = key.slice(0, p), n = key.slice(p + 1);
    var c = cardsOf(sid).filter(function (x) { return String(x.n) === n; })[0];
    return c ? { sid: sid, c: c } : null;
  }
  // procura no catálogo inteiro as artes mais parecidas
  function imageSearch(f, limit) {
    var best = [], i, d;
    for (i = 0; i < IDX.n; i++) {
      d = featDist(f, i);
      if (best.length < limit || d < best[best.length - 1].d) {
        best.push({ i: i, d: d }); best.sort(function (x, y) { return x.d - y.d; }); if (best.length > limit) best.pop();
      }
    }
    return best.map(function (b) { var x = cardByKey(IDX.keys[b.i]); return x ? { sid: x.sid, c: x.c, d: b.d } : null; }).filter(Boolean);
  }
  var IMG_OK = 0.27, IMG_SURE = 0.2;

  // cartas cujo nome aparece no texto lido (usado quando o número não dá para ler)
  var NAME_LIST = null;
  function cardsByNameText(text) {
    if (!NAME_LIST) {
      var m = {};
      setIds().forEach(function (sid) { cardsOf(sid).forEach(function (c) {
        [c.name, c.nameEn].forEach(function (nm) { var k = norm(nm); if (k.length >= 4) (m[k] = m[k] || []).push({ sid: sid, c: c }); });
      }); });
      NAME_LIST = Object.keys(m).map(function (k) { return { k: k, list: m[k] }; });
    }
    var t = norm(text).replace(/ /g, ''); if (t.length < 4) return { score: 0, list: [] };
    var best = 0, hits = [];
    NAME_LIST.forEach(function (e) {
      // nomes curtos só valem se aparecerem inteiros (senão "Nessa" aparece em qualquer texto embaralhado)
      var sc = nameScore(e.k, t), L = e.k.replace(/ /g, '').length;
      if (L < 8 ? sc < 1 : sc < 0.85) return;
      if (sc > best + 0.001) { best = sc; hits = e.list.slice(); }
      else if (Math.abs(sc - best) <= 0.001) hits = hits.concat(e.list);
    });
    return { score: best, list: hits };
  }
  // foto: se a imagem é praticamente só a carta (proporção de carta), dá para comparar a arte também
  function photoIsCard(box) { var r = box.w / box.h; return r > 0.64 && r < 0.8; }

  // foto com mais coisa em volta (fichário, mesa, outras cartas): procura onde está a carta testando retângulos
  // com proporção de carta em vários tamanhos e posições, e fica com o que mais combina com alguma arte do índice.
  // Devolve o retângulo da carta (para ler número e nome só dentro dele) e a melhor leitura pela imagem.
  function findCardInPhoto(img, W, H) {
    if (!IDX) return null;
    if (!IDX.name) IDX.name = IDX.keys.map(function (k) { var x = cardByKey(k); return x ? norm(x.c.name).replace(/ (ex|gx|v|vmax|vstar)?\b.*$/, '').slice(0, 14) : k; });
    var R = 63 / 88, a = IDX.art, N = mdCardHash.N, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
    var g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    function feat(b) {
      g.drawImage(img, b.x + b.w * a.x, b.y + b.h * a.y, b.w * a.w, b.h * a.h, 0, 0, N, N);
      var f = mdCardHash.features(g.getImageData(0, 0, N, N).data, 4), fn = [];
      for (var i = 0; i < 16; i++) fn.push(parseInt(f.p[i], 16));
      f.nib = fn; return f;
    }
    // só a impressão digital (pHash) para a varredura grossa: rápido; a cor entra no refinamento
    // melhor e segunda melhor carta (de nome diferente): numa carta de verdade a melhor se destaca da segunda;
    // num pedaço qualquer da foto (mesa, carta vizinha cortada) as duas ficam parecidas
    function bestFor(f) {
      var d1 = 9, i1 = -1, d2 = 9;
      for (var i = 0; i < IDX.n; i++) {
        var d = idxDist(f, f.nib, i);
        if (d < d1) { if (i1 >= 0 && IDX.name[i1] !== IDX.name[i]) d2 = d1; d1 = d; i1 = i; }
        else if (d < d2 && IDX.name[i] !== IDX.name[i1]) d2 = d;
      }
      return { d: d1, i: i1, q: d1 / Math.max(d2, 0.001) };
    }
    var boxes = [], h, w, x, y;
    for (h = H * 0.3; h <= H * 1.001; h *= 1.15) {
      w = h * R; if (w > W) { w = W; h = w / R; }
      var stepX = Math.max(1, w * 0.12), stepY = Math.max(1, h * 0.12);
      for (y = 0; y + h <= H + 1; y += stepY) for (x = 0; x + w <= W + 1; x += stepX) boxes.push({ x: x, y: y, w: w, h: h });
      if (w >= W) break;
    }
    if (boxes.length > 400) { // fotos muito grandes: prioriza retângulos perto do centro
      var cx = W / 2, cy = H / 2;
      boxes.sort(function (p, q) { return (Math.abs(p.x + p.w / 2 - cx) + Math.abs(p.y + p.h / 2 - cy)) - (Math.abs(q.x + q.w / 2 - cx) + Math.abs(q.y + q.h / 2 - cy)); });
      boxes = boxes.slice(0, 400);
    }
    var top = null;
    // quem fotografa uma carta costuma deixá-la perto do centro: retângulos longe do centro perdem um pouco
    function centro(b) { return 0.5 * (Math.abs(b.x + b.w / 2 - W / 2) / W + Math.abs(b.y + b.h / 2 - H / 2) / H); }
    function better(r, t) { return !t || (r.s < t.s - 0.01) || (Math.abs(r.s - t.s) <= 0.01 && r.d < t.d); }
    boxes.forEach(function (b) { var r = bestFor(feat(b)); r.s = r.q + 0.8 * centro(b); if (better(r, top)) top = { d: r.d, i: r.i, q: r.q, s: r.s, box: b }; });
    if (!top) return null;
    // refinamento em volta do melhor retângulo
    var b0 = top.box;
    [0.92, 0.96, 1, 1.04, 1.08].forEach(function (sc) {
      [-0.04, -0.02, 0, 0.02, 0.04].forEach(function (dx) { [-0.04, -0.02, 0, 0.02, 0.04].forEach(function (dy) {
        var bw = b0.w * sc, bh = b0.h * sc, b = { x: b0.x + (b0.w - bw) / 2 + b0.w * dx, y: b0.y + (b0.h - bh) / 2 + b0.h * dy, w: bw, h: bh };
        if (b.x < 0 || b.y < 0 || b.x + b.w > W + 1 || b.y + b.h > H + 1) return;
        var r = bestFor(feat(b)); r.s = r.q + 0.8 * centro(b); if (better(r, top)) top = { d: r.d, i: r.i, q: r.q, s: r.s, box: b };
      }); });
    });
    return top;
  }

  async function identify(src, box, wholeImage) {
    if (wholeImage && !photoIsCard(box) && IDX) {
      // foto com coisas em volta: acha a carta primeiro e passa a tratar só o retângulo dela
      var found = findCardInPhoto(src, box.w, box.h);
      if (found && found.d < IMG_OK) {
        var fb = frameFeatures(src, found.box), hitsP = imageSearch(fb, 6);
        if (hitsP.length && hitsP[0].d < IMG_OK && (!hitsP[1] || hitsP[1].d - hitsP[0].d > 0.03 || hitsP[1].c.name === hitsP[0].c.name)) {
          return { nums: [], best: hitsP[0], alts: hitsP.slice(1, 6), unsure: hitsP[0].d > IMG_SURE, how: 'imagem' };
        }
      }
      if (found && found.d < 0.4) { box = found.box; wholeImage = false; }
    }
    var feat = (!wholeImage || photoIsCard(box)) ? frameFeatures(src, box) : null;
    var numText = wholeImage
      ? await ocr(crop(src, box, 0, 0.55, 1, 0.45, 1400), true)
      : await ocr(crop(src, box, 0, 0.885, 1, 0.105, 1200), true);
    var nums = parseNumbers(numText), cands = [];
    nums.forEach(function (p) { candidatesFor(p.n, p.total).forEach(function (x) { cands.push(x); }); });
    if (!cands.length) {
      // sem número: primeiro o NOME (é grande e costuma dar para ler); a arte escolhe entre as cartas com esse nome
      var nt = wholeImage
        ? await ocr(crop(src, box, 0, 0, 1, photoIsCard(box) ? 0.12 : 0.5, 1400), false)
        : await ocr(crop(src, box, 0.02, 0.02, 0.8, 0.11, 1000), false);
      var byName = cardsByNameText(nt);
      if (byName.score >= 0.8 && byName.list.length) {
        var lst = byName.list.slice();
        if (feat) lst.forEach(function (x) { var i = IDX.pos[x.sid + '|' + x.c.n]; x.d = i == null ? 1 : featDist(feat, i); });
        lst.sort(function (a, b) { return ((a.d == null ? 1 : a.d) - (b.d == null ? 1 : b.d)) || (setOrder(a.sid) - setOrder(b.sid)); });
        var sure = feat && lst[0].d < IMG_OK && (!lst[1] || lst[1].d - lst[0].d > 0.04);
        return { nums: nums, best: lst[0], alts: lst.slice(1, 12), unsure: !sure, how: sure ? 'nome + imagem' : 'nome' };
      }
      // nem número nem nome: só pela arte, com exigência maior (no catálogo inteiro há artes parecidas por acaso)
      if (feat) {
        var hits = imageSearch(feat, 6);
        if (hits.length && hits[0].d < IMG_OK) {
          var claro = hits[0].d < 0.22 && (!hits[1] || hits[1].d - hits[0].d > 0.05 || hits[1].c.name === hits[0].c.name);
          // sem certeza: entra marcada para conferir, com as outras parecidas em "Não é essa?"
          return { nums: nums, best: hits[0], alts: hits.slice(1, 6), unsure: !claro || hits[0].d > 0.15, how: 'imagem' };
        }
      }
      return { nums: nums };
    }
    var nameText = wholeImage
      ? await ocr(crop(src, box, 0, 0, 1, 0.5, 1400), false)
      : await ocr(crop(src, box, 0.02, 0.02, 0.8, 0.11, 1000), false);
    var ranked = rankByName(cands, nameText, state.lang);
    if (feat) {
      // número lido pode ser de outra carta (foto tremida, carta vizinha): se a arte aponta outra carta com
      // clareza e nenhuma das cartas do número combina com a arte, vale a arte
      var g0 = imageSearch(feat, 2), candBest = 9;
      ranked.forEach(function (x) { var i = IDX.pos[x.sid + '|' + x.c.n]; if (i != null) candBest = Math.min(candBest, featDist(feat, i)); });
      if (g0.length && g0[0].d < IMG_SURE && candBest > g0[0].d + 0.12) {
        return { nums: nums, best: g0[0], alts: ranked.slice(0, 5), unsure: true, how: 'imagem' };
      }
    }
    if (feat && ranked.length > 1) {
      // número aponta mais de uma carta: a imagem decide (o nome só desempata se a imagem não ajudar)
      ranked.forEach(function (x) { var i = IDX.pos[x.sid + '|' + x.c.n]; x.d = i == null ? 1 : featDist(feat, i); });
      ranked.sort(function (a, b) { return (a.d - b.d) || (b.score - a.score); });
      var clear = ranked[0].d < IMG_OK && ranked[1].d - ranked[0].d > 0.05;
      if (clear) return { nums: nums, best: ranked[0], alts: ranked.slice(1, 6), unsure: false, how: 'número + imagem' };
      ranked.sort(function (a, b) { return (b.score - a.score) || (a.d - b.d); });
    }
    return { nums: nums, best: ranked[0], alts: ranked.slice(1, 6), unsure: ranked.length > 1 && ranked[0].score < 0.5 && ranked[0].score - ranked[1].score < 0.2, how: 'número' };
  }

  // ── câmera ───────────────────────────────────────────────────
  function guideBoxInVideo() {
    var v = $('#sc-video'), g = $('#sc-guide'), cam = $('#sc-cam');
    var vw = v.videoWidth, vh = v.videoHeight; if (!vw || !vh) return null;
    var cr = cam.getBoundingClientRect(), gr = g.getBoundingClientRect();
    var scale = Math.max(cr.width / vw, cr.height / vh);
    var ox = (cr.width - vw * scale) / 2, oy = (cr.height - vh * scale) / 2;
    return {
      x: Math.max(0, (gr.left - cr.left - ox) / scale),
      y: Math.max(0, (gr.top - cr.top - oy) / scale),
      w: Math.min(vw, gr.width / scale),
      h: Math.min(vh, gr.height / scale)
    };
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status('Este navegador não deixa usar a câmera. Use “Usar uma foto”.'); return; }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) {
      status(e && e.name === 'NotAllowedError' ? 'A câmera foi bloqueada. Libere a câmera para o site nas configurações do navegador.' : 'Não foi possível abrir a câmera. Use “Usar uma foto”.');
      return;
    }
    var v = $('#sc-video'); v.srcObject = state.stream;
    try { await v.play(); } catch (e) { }
    $('#sc-start').hidden = true; $('#sc-cam').classList.add('is-on');
    $('#sc-off').hidden = false; $('#sc-snap').disabled = false;
    try {
      var tr = state.stream.getVideoTracks()[0], caps = tr && tr.getCapabilities ? tr.getCapabilities() : {};
      $('#sc-torch').hidden = !caps.torch;
    } catch (e) { $('#sc-torch').hidden = true; }
    status('Encaixe a carta no retângulo.');
    state.running = true;
    loop();
  }
  function stopCamera() {
    state.running = false;
    if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); });
    state.stream = null; $('#sc-video').srcObject = null;
    $('#sc-start').hidden = false; $('#sc-cam').classList.remove('is-on');
    $('#sc-off').hidden = true; $('#sc-snap').disabled = true; $('#sc-torch').hidden = true;
    $('#sc-torch').setAttribute('aria-pressed', 'false');
    status('Câmera desligada.');
  }

  async function scanOnce(manual) {
    if (state.busy) return;
    var v = $('#sc-video'), box = guideBoxInVideo(); if (!box) return;
    state.busy = true;
    try {
      if (!state.catalogReady) status('Carregando as coleções…');
      await catalogPromise;
      await getWorker();
      var res = await identify(v, box, false);
      if (!res.best) {
        state.lastKey = '';
        if (!res.nums.length) state.lastAddedKey = '';   // carta saiu da frente: a mesma pode entrar de novo
        status(res.nums.length ? 'Li ' + res.nums[0].n + '/' + res.nums[0].total + ', mas não achei essa carta no catálogo.' : 'Procurando o número da carta… aproxime e evite reflexo.');
        return;
      }
      var key = res.best.sid + ':' + res.best.c.n;
      if (key === state.lastAddedKey && !manual) { status('Já está na fila. Troque de carta.'); return; }
      if (manual || key === state.lastKey) {
        addItem(res.best, res.alts, res.unsure);
        state.lastAddedKey = key; state.lastKey = '';
        status('✓ ' + cardName(res.best.c, state.lang) + ' (' + res.best.c.n + ')' + (res.how === 'imagem' ? ' reconhecida pela imagem' : ' entrou na fila') + '.');
        try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) { }
        var cam = $('#sc-cam'); cam.classList.add('is-hit'); setTimeout(function () { cam.classList.remove('is-hit'); }, 700);
      } else {
        state.lastKey = key;
        status('Lendo ' + cardName(res.best.c, state.lang) + '…');
      }
    } catch (e) {
      console.error('[scanner]', e);
      status('Não consegui ler agora. Tente de novo.');
    } finally { state.busy = false; }
  }

  async function loop() {
    while (state.running) {
      if (!document.hidden) await scanOnce(false);
      await sleep(350);
    }
  }

  // ── foto: a pessoa encaixa a carta no retângulo (arrastar e ampliar), como na câmera ──
  var ph = { img: null, s: 1, tx: 0, ty: 0, ptrs: {}, pinch: null };
  function photoApply() {
    var el = $('#sc-photo'); if (!el) return;
    el.style.transform = 'translate(' + ph.tx + 'px,' + ph.ty + 'px) scale(' + ph.s + ')';
  }
  // posiciona a foto para que o retângulo b (em pixels da foto) fique exatamente no retângulo-guia
  function photoFitBox(b) {
    var cam = $('#sc-cam').getBoundingClientRect(), gr = $('#sc-guide').getBoundingClientRect();
    ph.s = gr.height / b.h;
    ph.tx = (gr.left - cam.left) - b.x * ph.s;
    ph.ty = (gr.top - cam.top) - b.y * ph.s;
    photoApply();
  }
  function photoFitAll() {
    var cam = $('#sc-cam').getBoundingClientRect(), W = ph.img.naturalWidth, H = ph.img.naturalHeight;
    ph.s = Math.min(cam.width / W, cam.height / H);
    ph.tx = (cam.width - W * ph.s) / 2; ph.ty = (cam.height - H * ph.s) / 2;
    photoApply();
  }
  function guideBoxInPhoto() {
    if (!ph.img) return null;
    var cam = $('#sc-cam').getBoundingClientRect(), gr = $('#sc-guide').getBoundingClientRect();
    return { x: (gr.left - cam.left - ph.tx) / ph.s, y: (gr.top - cam.top - ph.ty) / ph.s, w: gr.width / ph.s, h: gr.height / ph.s };
  }
  function closePhoto() {
    ph.img = null;
    var el = $('#sc-photo'); el.hidden = true; el.removeAttribute('src');
    $('#sc-cam').classList.remove('is-on', 'is-photo');
    $('#sc-start').hidden = false; $('#sc-off').hidden = true; $('#sc-snap').disabled = true;
    status('Toque em “Ligar câmera” para começar.');
  }
  async function readPhoto() {
    if (state.busy || !ph.img) return;
    var box = guideBoxInPhoto(); if (!box) return;
    state.busy = true;
    try {
      status('Lendo a foto…');
      await catalogPromise; await getWorker(); await loadIndex();
      var res = await identify(ph.img, box, false);
      if (res.best) {
        addItem(res.best, res.alts, res.unsure);
        status('✓ ' + cardName(res.best.c, state.lang) + ' (' + res.best.c.n + ')' + (res.how === 'imagem' ? ' reconhecida pela imagem' : ' entrou na fila') + (res.unsure ? ' — confira na revisão.' : '.'));
        var cam = $('#sc-cam'); cam.classList.add('is-hit'); setTimeout(function () { cam.classList.remove('is-hit'); }, 700);
      } else {
        status(res.nums.length ? 'Li ' + res.nums[0].n + '/' + res.nums[0].total + ', mas não achei essa carta. Ajuste a foto e toque em ler.' : 'Não reconheci. Arraste e amplie a foto até a carta encaixar no retângulo e toque em ler.');
      }
    } catch (e) { console.error('[scanner]', e); status('Não consegui ler a foto.'); }
    finally { state.busy = false; }
  }
  function scanPhoto(file) {
    if (!file) return;
    if (state.stream) stopCamera();
    var url = URL.createObjectURL(file), el = $('#sc-photo');
    el.onload = async function () {
      ph.img = el;
      $('#sc-start').hidden = true; el.hidden = false;
      $('#sc-cam').classList.add('is-on', 'is-photo');
      $('#sc-off').hidden = false; $('#sc-snap').disabled = false;
      var W = el.naturalWidth, H = el.naturalHeight;
      if (photoIsCard({ w: W, h: H })) { photoFitBox({ x: 0, y: 0, w: W, h: H }); return readPhoto(); }
      photoFitAll();
      status('Procurando a carta na foto…');
      try {
        await catalogPromise; await loadIndex();
        var f = findCardInPhoto(el, W, H);
        if (f && f.q < 0.7 && f.d < 0.2) { photoFitBox(f.box); return readPhoto(); }
      } catch (e) { }
      status('Arraste e amplie a foto até a carta encaixar no retângulo, depois toque em ler.');
    };
    el.onerror = function () { status('Não consegui abrir essa imagem.'); };
    el.src = url;
  }
  // arrastar (1 dedo / mouse), pinça (2 dedos) e roda do mouse para ampliar
  (function () {
    var cam = document.getElementById('sc-cam');
    function zoomAt(cx, cy, k) {
      var ns = Math.max(0.05, Math.min(40, ph.s * k)); k = ns / ph.s;
      ph.tx = cx - (cx - ph.tx) * k; ph.ty = cy - (cy - ph.ty) * k; ph.s = ns; photoApply();
    }
    function local(e) { var r = cam.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    cam.addEventListener('pointerdown', function (e) {
      if (!ph.img || e.target.closest('button,label,.sc-cam-bar,.sc-cam-foot')) return;
      cam.setPointerCapture(e.pointerId); ph.ptrs[e.pointerId] = local(e);
      var ids = Object.keys(ph.ptrs);
      if (ids.length === 2) { var a = ph.ptrs[ids[0]], b = ph.ptrs[ids[1]]; ph.pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    cam.addEventListener('pointermove', function (e) {
      if (!ph.img || !ph.ptrs[e.pointerId]) return;
      var p = local(e), prev = ph.ptrs[e.pointerId], ids = Object.keys(ph.ptrs);
      ph.ptrs[e.pointerId] = p;
      if (ids.length === 1) { ph.tx += p.x - prev.x; ph.ty += p.y - prev.y; photoApply(); }
      else if (ids.length === 2 && ph.pinch) {
        var a = ph.ptrs[ids[0]], b = ph.ptrs[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / ph.pinch); ph.pinch = d;
      }
    });
    function up(e) { delete ph.ptrs[e.pointerId]; if (Object.keys(ph.ptrs).length < 2) ph.pinch = null; }
    cam.addEventListener('pointerup', up); cam.addEventListener('pointercancel', up);
    cam.addEventListener('wheel', function (e) {
      if (!ph.img) return; e.preventDefault();
      var p = local(e); zoomAt(p.x, p.y, e.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });
  })();

  // ── fila ─────────────────────────────────────────────────────
  function addItem(best, alts, unsure) {
    var key = best.sid + ':' + best.c.n + ':' + state.lang;
    var ex = state.items.filter(function (it) { return it.sid + ':' + it.c.n + ':' + it.lang === key; })[0];
    if (ex) { ex.qty++; render(); return; }
    state.newId = state.seq + 1;
    state.items.unshift({
      id: ++state.seq, sid: best.sid, c: best.c, lang: state.lang,
      ver: slotsOf(best.c, best.sid)[0].ver, qty: 1,
      alts: (alts || []).map(function (a) { return { sid: a.sid, c: a.c }; }), unsure: !!unsure
    });
    render();
  }
  function total() { return state.items.reduce(function (s, it) { return s + priceOf(it) * it.qty; }, 0); }
  function count() { return state.items.reduce(function (s, it) { return s + it.qty; }, 0); }

  function render() {
    var n = count();
    $('#sc-count').textContent = n + (n === 1 ? ' carta' : ' cartas');
    $('#sc-total').textContent = brl(total());
    $('#sc-total2').textContent = brl(total());
    $('#sc-review').disabled = !n;
    $('#sc-review').textContent = n ? 'Revisar e salvar ' + n + (n === 1 ? ' carta' : ' cartas') : 'Revisar e salvar';
    $('#sc-strip').innerHTML = state.items.map(function (it) {
      return '<button type="button" class="sc-thumb' + (it.unsure ? ' is-unsure' : '') + (it.id === state.newId ? ' is-new' : '') + '" data-open="' + it.id + '" title="' + esc(cardName(it.c, it.lang)) + '">' +
        '<img src="' + esc(imgOf(it.c, it.sid, it.lang)) + '" alt="" loading="lazy">' +
        (it.qty > 1 ? '<span class="sc-q">' + it.qty + '</span>' : '') + '</button>';
    }).join('') || '<p class="sc-empty">As cartas lidas aparecem aqui.</p>';
    renderList();
    updateSave();
    state.newId = 0;
  }

  function renderList() {
    var box = $('#sc-list'); if (!box) return;
    if (!state.items.length) { box.innerHTML = '<p class="sc-empty">Nenhuma carta na fila.</p>'; return; }
    box.innerHTML = state.items.map(function (it) {
      var vers = slotsOf(it.c, it.sid);
      return '<div class="sc-row' + (it.unsure ? ' is-unsure' : '') + '" data-id="' + it.id + '">' +
        '<img src="' + esc(imgOf(it.c, it.sid, it.lang)) + '" alt="" loading="lazy">' +
        '<div class="sc-row-info">' +
          '<b>' + esc(cardName(it.c, it.lang)) + '</b>' +
          '<small>' + esc(setLabel(it.sid)) + ' · ' + esc(it.c.n) + ' · ' + (it.lang === 'en' ? 'EN' : 'PT') + '</small>' +
          (it.unsure ? '<small class="sc-warn">Confira: o nome não bateu bem com a leitura.</small>' : '') +
          '<div class="sc-row-ctl">' +
            (vers.length > 1 ? '<select data-ver="' + it.id + '" aria-label="Versão">' + vers.map(function (s) { return '<option value="' + esc(s.ver) + '"' + (s.ver === it.ver ? ' selected' : '') + '>' + esc(verLabel(s.ver)) + '</option>'; }).join('') + '</select>' : '<span class="sc-ver">' + esc(verLabel(it.ver)) + '</span>') +
            '<span class="sc-qty"><button type="button" data-dec="' + it.id + '" aria-label="Menos uma">−</button><b>' + it.qty + '</b><button type="button" data-inc="' + it.id + '" aria-label="Mais uma">+</button></span>' +
            '<span class="sc-price">' + brl(priceOf(it) * it.qty) + '</span>' +
          '</div>' +
          (it.alts.length ? '<div class="sc-alts"><span>Não é essa?</span>' + it.alts.map(function (a, i) { return '<button type="button" data-alt="' + it.id + ':' + i + '">' + esc(cardName(a.c, it.lang)) + ' · ' + esc(a.sid.toUpperCase()) + '</button>'; }).join('') + '</div>' : '') +
        '</div>' +
        '<button type="button" class="sc-del" data-del="' + it.id + '" aria-label="Tirar da fila">×</button>' +
      '</div>';
    }).join('');
  }

  function itemById(id) { return state.items.filter(function (x) { return x.id === Number(id); })[0]; }

  // ── fichários e salvar ───────────────────────────────────────
  async function session() {
    try { var r = await sbClient.auth.getSession(); return r && r.data && r.data.session; } catch (e) { return null; }
  }
  async function loadBinders() {
    var sel = $('#sc-binder'), s = await session();
    sel.innerHTML = '';
    if (!s) {
      $('#sc-user').innerHTML = '<a href="./">Entrar</a>';
      var o = document.createElement('option'); o.value = ''; o.textContent = 'Entre no MyDeck para salvar'; sel.appendChild(o);
      updateSave(); return;
    }
    var { data, error } = await sbClient.from('custom_binders').select('id,name,emoji,filter_config').eq('user_id', s.user.id).order('created_at', { ascending: true });
    state.binders = (error || !data) ? [] : data.filter(function (b) { return ((b.filter_config || {}).type || 'manual') === 'manual'; });
    if (!state.binders.length) {
      var o2 = document.createElement('option'); o2.value = ''; o2.textContent = 'Crie um fichário personalizado antes'; sel.appendChild(o2);
    }
    var last = ''; try { last = localStorage.getItem('sc-binder') || ''; } catch (e) { }
    state.binders.forEach(function (b) {
      var o = document.createElement('option'); o.value = b.id;
      o.textContent = ((b.emoji && !/^(pk|dex):/.test(b.emoji)) ? b.emoji + ' ' : '') + (b.name || 'Fichário');
      if (b.id === last) o.selected = true;
      sel.appendChild(o);
    });
    updateSave();
  }
  function updateSave() {
    var btn = $('#sc-save'); if (!btn) return;
    btn.disabled = !count() || !$('#sc-binder').value || state.saving;
  }

  async function save() {
    var bid = $('#sc-binder').value; if (!bid || !count() || state.saving) return;
    var msg = $('#sc-save-msg'); state.saving = true; updateSave(); msg.textContent = 'Salvando…';
    try { localStorage.setItem('sc-binder', bid); } catch (e) { }
    try {
      var refs = state.items.map(function (it) { var r = { set: it.sid, n: String(it.c.n) }; if (it.lang !== 'pt') r.lang = it.lang; return r; });
      var add = await sbClient.rpc('cb_add_cards', { p_binder: bid, p_refs: refs });
      if (add.error) throw add.error;
      var row = Array.isArray(add.data) ? add.data[0] : add.data;
      var owned = ((row && row.filter_config) || {}).manual_owned || {}, set = {};
      state.items.forEach(function (it) {
        var k = 'mcb:' + bid + ':' + it.sid + ':' + String(it.c.n) + (it.lang !== 'pt' ? '@' + it.lang : '') + ':' + it.ver;
        var cur = set[k] || owned[k], q = cur ? (Number(cur.qty) || 1) : 0;
        set[k] = { qty: q + it.qty, origins: (cur && Array.isArray(cur.origins)) ? cur.origins : [] };
      });
      var ap = await sbClient.rpc('cb_apply_owned', { p_binder: bid, p_set: set, p_remove: [] });
      if (ap.error) throw ap.error;
      var n = count();
      state.items = []; render();
      msg.innerHTML = '✓ ' + n + (n === 1 ? ' carta salva' : ' cartas salvas') + '. <a href="fichario-novo.html#cb:' + encodeURIComponent(bid) + '">Abrir o fichário</a>';
    } catch (e) {
      console.error('[scanner] salvar', e);
      msg.textContent = (e && e.message) ? 'Não foi possível salvar: ' + e.message : 'Não foi possível salvar. Tente de novo.';
    } finally { state.saving = false; updateSave(); }
  }

  // ── eventos ──────────────────────────────────────────────────
  function openSheet() {
    if ($('#sc-sheet-bg').hidden) { try { history.pushState({ scSheet: 1 }, ''); } catch (e) { } }
    document.body.style.overflow = 'hidden';
    $('#sc-sheet-bg').hidden = false; $('#sc-save-msg').textContent = ''; renderList(); loadBinders(); }
  function closeSheet(fromPop) {
    if ($('#sc-sheet-bg').hidden) return;
    $('#sc-sheet-bg').hidden = true; document.body.style.overflow = '';
    if (!fromPop && history.state && history.state.scSheet) { try { history.back(); } catch (e) { } }
  }
  window.addEventListener('popstate', function () { closeSheet(true); });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button,[data-open]'); if (!t) return;
    if (t.id === 'sc-on') return startCamera();
    if (t.id === 'sc-paste') return pasteFromButton();
    if (t.id === 'sc-theme') {
      var nt = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', nt); try { localStorage.setItem('mydeck-theme', nt); } catch (e) { }
      return;
    }
    if (t.id === 'sc-torch') {
      var on = t.getAttribute('aria-pressed') !== 'true', trk = state.stream && state.stream.getVideoTracks()[0];
      if (trk) trk.applyConstraints({ advanced: [{ torch: on }] }).then(function () { t.setAttribute('aria-pressed', String(on)); }).catch(function () { });
      return;
    }
    if (t.id === 'sc-off') return ph.img ? closePhoto() : stopCamera();
    if (t.id === 'sc-snap') return ph.img ? readPhoto() : scanOnce(true);
    if (t.id === 'sc-review' || t.dataset.open) return openSheet();
    if (t.id === 'sc-close') return closeSheet();
    if (t.id === 'sc-save') return save();
    if (t.dataset.lang) {
      state.lang = t.dataset.lang;
      document.querySelectorAll('.sc-seg button').forEach(function (b) { var on = b === t; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
      state.lastKey = state.lastAddedKey = '';
      return;
    }
    var it;
    if (t.dataset.inc && (it = itemById(t.dataset.inc))) { it.qty++; return render(); }
    if (t.dataset.dec && (it = itemById(t.dataset.dec))) { it.qty = Math.max(1, it.qty - 1); return render(); }
    if (t.dataset.del) { state.items = state.items.filter(function (x) { return x.id !== Number(t.dataset.del); }); state.lastAddedKey = ''; return render(); }
    if (t.dataset.alt) {
      var p = t.dataset.alt.split(':'); it = itemById(p[0]); var a = it && it.alts[Number(p[1])];
      if (!a) return;
      var old = { sid: it.sid, c: it.c };
      it.sid = a.sid; it.c = a.c; it.ver = slotsOf(a.c, a.sid)[0].ver; it.unsure = false;
      it.alts[Number(p[1])] = old;
      return render();
    }
    if (t.dataset.pick) {
      var r = lastResults[Number(t.dataset.pick)]; if (!r) return;
      state.items.unshift({ id: ++state.seq, sid: r.sid, c: r.c, lang: state.lang, ver: slotsOf(r.c, r.sid)[0].ver, qty: 1, alts: [], unsure: false });
      $('#sc-q').value = ''; $('#sc-results').innerHTML = '';
      return render();
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'sc-file') { scanPhoto(t.files && t.files[0]); t.value = ''; return; }
    if (t.id === 'sc-binder') return updateSave();
    if (t.dataset.ver) { var it = itemById(t.dataset.ver); if (it) { it.ver = t.value; render(); } }
  });
  var lastResults = [], qTimer = null;
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'sc-q') return;
    clearTimeout(qTimer);
    qTimer = setTimeout(async function () {
      await catalogPromise;
      lastResults = manualSearch(e.target.value);
      $('#sc-results').innerHTML = lastResults.map(function (r, i) {
        return '<button type="button" data-pick="' + i + '"><img src="' + esc(imgOf(r.c, r.sid, state.lang)) + '" alt="" loading="lazy"><span><b>' + esc(cardName(r.c, state.lang)) + '</b><small>' + esc(setLabel(r.sid)) + ' · ' + esc(r.c.n) + '</small></span></button>';
      }).join('') || (e.target.value.trim().length >= 2 ? '<p class="sc-empty">Nada encontrado.</p>' : '');
    }, 250);
  });
  // colar (Ctrl+V / menu Colar) e arrastar uma imagem para a página, sem precisar salvar o arquivo antes
  function imageFromItems(items) {
    for (var i = 0; i < (items || []).length; i++) { var it = items[i]; if (it.kind === 'file' && /^image\//.test(it.type)) return it.getAsFile(); }
    return null;
  }
  document.addEventListener('paste', function (e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'file') return;
    var f = imageFromItems(e.clipboardData && e.clipboardData.items);
    if (f) { e.preventDefault(); if (!$('#sc-sheet-bg').hidden) closeSheet(); scanPhoto(f); }
    else if (e.clipboardData && e.clipboardData.getData('text')) status('Copie a imagem da carta (não o link) e cole aqui.');
  });
  async function pasteFromButton() {
    if (!navigator.clipboard || !navigator.clipboard.read) { status('Use Ctrl+V (ou segure e toque em Colar) para colar a imagem.'); return; }
    try {
      var list = await navigator.clipboard.read();
      for (var i = 0; i < list.length; i++) {
        var type = list[i].types.filter(function (t) { return /^image\//.test(t); })[0];
        if (type) { var blob = await list[i].getType(type); return scanPhoto(new File([blob], 'colada', { type: type })); }
      }
      status('Não há imagem copiada. Copie a imagem da carta e tente de novo.');
    } catch (e) { status('O navegador não deixou ler a área de transferência. Use Ctrl+V na página.'); }
  }
  var cam0 = document.getElementById('sc-cam');
  ['dragenter', 'dragover'].forEach(function (ev) { cam0.addEventListener(ev, function (e) { e.preventDefault(); cam0.classList.add('is-drop'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { cam0.addEventListener(ev, function () { cam0.classList.remove('is-drop'); }); });
  cam0.addEventListener('drop', function (e) {
    e.preventDefault();
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && /^image\//.test(f.type)) scanPhoto(f); else status('Solte uma imagem da carta aqui.');
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#sc-sheet-bg').hidden) closeSheet(); });
  $('#sc-sheet-bg').addEventListener('click', function (e) { if (e.target.id === 'sc-sheet-bg') closeSheet(); });
  window.addEventListener('pagehide', function () { if (state.stream) stopCamera(); });

  var catalogPromise = loadCatalog();
  loadIndex();
  render();
  session().then(async function (s) {
    if (s) {
      var u = $('#sc-user'), nm = '';
      try { var pr = await sbClient.from('profiles').select('display_name').eq('user_id', s.user.id).maybeSingle(); nm = (pr.data && pr.data.display_name) || ''; } catch (e) { }
      u.textContent = nm;
    }
    else $('#sc-user').innerHTML = '<a href="./">Entrar</a>';
  });
  window.__scanner = { photoFitBox: function(b){photoFitBox(b);}, readPhoto: function(){return readPhoto();}, findCardInPhoto: function(i,w,h){return findCardInPhoto(i,w,h);}, idx: function(){return IDX;}, featDist: function(f,i){return featDist(f,i);}, state: state, identify: identify, loadIndex: loadIndex, imageSearch: imageSearch, frameFeatures: frameFeatures, candidatesFor: candidatesFor, manualSearch: manualSearch, addItem: addItem, catalog: function () { return catalogPromise; } };
})();
