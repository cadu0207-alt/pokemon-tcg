// ════════════════════════════════════════════════════════════════════════════════════
// PACOTES DO DIA — 19/12/2026 (Etapa 1 do jogo de abrir pacotes)
// 2 pacotes grátis por dia por conta (dia de São Paulo, zera à meia-noite) das coleções ME01 (meg), ME02 (me02)
// e ME04 (me04). Sem moeda, sem compra, sem prêmio: o valor em R$ é só a tabela de preços do MyDeck.
// Sorteio no servidor pelas RPCs pack_daily_status / pack_open / pack_collection_get (sql/pacotes_do_dia_19dez2026.sql).
// MODO PRÉVIA: se o banco ainda não tem as funções (PGRST202 / "Could not find the function" / 404), o sorteio roda
// aqui no navegador com as mesmas regras e chances, e limite + coleção ficam no localStorage (mydeck_pacotes_previa_v1).
// Entradas: aba #pacotes (menu do computador, menu Mais) e o cartão #inicio-pacotes-slot no Início.
// Todo texto que vira HTML passa por E() (mesmo hábito do inicioEsc).
// ════════════════════════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  // ── coleções e chances (iguais ao contrato da etapa 1) ────────────────────────────
  const SETS = [
    { id: 'meg', code: 'ME01', name: 'Megaevolução', gold: 1260, sar: 101 },
    { id: 'me02', code: 'ME02', name: 'Fogo Fantasmagórico', gold: 1260, sar: 80 },
    { id: 'me04', code: 'ME04', name: 'Caos Ascendente', gold: 1100, sar: 90 },
  ];
  const ODDS = { ir: 9, ur: 12, dr: 5 };
  const DAILY = 2;
  const PREVIEW_KEY = 'mydeck_pacotes_previa_v1';
  const SOUND_KEY = 'mydeck_pacotes_som';
  const SET_KEY = 'mydeck_pacotes_colecao';
  const HIT_BUCKETS = new Set(['ir', 'sar', 'ur', 'gold']);
  const RANK = { common: 0, uncommon: 1, rare: 2, dr: 3, ir: 4, ur: 5, sar: 6, gold: 7 };
  const LABEL = { common: 'Comum', uncommon: 'Incomum', rare: 'Rara', dr: 'Rara Dupla', ur: 'Ultra Rara', ir: 'Ilustração Rara', sar: 'Ilustração Especial Rara', gold: 'Dourada' };
  const SHORT = { common: 'Comum', uncommon: 'Incomum', rare: 'Rara', dr: 'Dupla', ur: 'Ultra', ir: 'IR', sar: 'SAR', gold: 'Dourada' };
  const BIG = new Set(['ir', 'ur', 'sar', 'gold']);   // cartas com suspense, brilho forte, tremida e som
  const RM = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ── utilidades ──────────────────────────────────────────────────────────────────
  const E = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BRL = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const myUid = () => (typeof uid === 'function' ? uid() : null);
  const sb = () => (typeof sbClient !== 'undefined' && sbClient) ? sbClient : null;
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const setById = (id) => SETS.find(s => s.id === id) || SETS[1];
  // ícones no estilo do site (traço 1,8, currentColor)
  const ICO = {
    pack: '<path d="M6 3h12l-1 3H7z"/><rect x="5" y="6" width="14" height="15" rx="2"/><path d="m9 12 3-2 3 2-3 4z"/>',
    sound: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    skip: '<path d="m5 4 10 8-10 8z"/><path d="M19 5v14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/>',
    dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1"/><circle cx="15.5" cy="15.5" r="1"/><circle cx="15.5" cy="8.5" r="1"/><circle cx="8.5" cy="15.5" r="1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.5"/>',
    spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m6 6 2.5 2.5"/><path d="m15.5 15.5 2.5 2.5"/><path d="m18 6-2.5 2.5"/><path d="m8.5 15.5-2.5 2.5"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  };
  const ico = (n, sz) => '<svg class="ico" viewBox="0 0 24 24" width="' + (sz || 18) + '" height="' + (sz || 18) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICO[n] || '') + '</svg>';

  // dia em São Paulo (YYYY-MM-DD) e a próxima meia-noite de lá (Brasil sem horário de verão desde 2019: -03:00)
  function spDay(d) {
    try {
      const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d || new Date());
      const g = (t) => (p.find(x => x.type === t) || {}).value;
      return g('year') + '-' + g('month') + '-' + g('day');
    } catch (e) {
      const t = new Date((d || new Date()).getTime() - 3 * 3600000);
      return t.toISOString().slice(0, 10);
    }
  }
  function nextResetSP() { return new Date(new Date(spDay() + 'T00:00:00-03:00').getTime() + 86400000).toISOString(); }
  function untilTxt(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (!(ms > 0)) return 'em instantes';
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    if (h > 0) return 'em ' + h + ' h ' + String(m).padStart(2, '0') + ' min';
    return m > 0 ? 'em ' + m + ' min' : 'em instantes';
  }
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ok */ } };
  function rnd() {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } catch (e) { return Math.random(); }
  }

  // ── cartas de cada coleção (arrays globais dos cards_*.js — `const` no topo, por isso typeof) ──
  function rawCards(id) {
    if (id === 'meg') return (typeof CARDS_MEG !== 'undefined' && Array.isArray(CARDS_MEG)) ? CARDS_MEG : [];
    if (id === 'me02') return (typeof CARDS_ME02 !== 'undefined' && Array.isArray(CARDS_ME02)) ? CARDS_ME02 : [];
    if (id === 'me04') return (typeof CARDS !== 'undefined' && Array.isArray(CARDS)) ? CARDS : [];
    return [];
  }
  function imgOf(id, c) {
    try {
      if (id === 'meg' && typeof imgMeg === 'function') return imgMeg(c, 'pt');
      if (id === 'me02' && typeof imgMe02 === 'function') return imgMe02(c, 'pt');
      if (id === 'me04' && typeof imgMe04 === 'function') return imgMe04(c, 'pt');
    } catch (e) { /* sem imagem */ }
    return '';
  }
  const thumb = (u) => (typeof imgThumb === 'function' ? imgThumb(u) : u);
  const medium = (u) => (typeof imgMedium === 'function' ? imgMedium(u) : u);
  // raridade do arquivo → bucket do sorteio. 19/12/2026 (revisão): cópia EXATA das regras de scripts/gen_pack_pool.js
  // (normalização + regex na mesma ordem), para a prévia nunca montar um pool diferente do pack_card_pool do banco.
  const normRare = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  const RARE_RULES = [
    ['gold',     /gold|hyper|dourad|mega attack/],
    ['sar',      /^ilustr(acao)? esp(ecial)? rara$|special illustration|^sar$/],
    ['ir',       /^ilustr(acao)? rara$|^illustration rare$|^ir$/],
    ['ur',       /^rara ultra$|^ultra rara$|^ultra rare$|^ur$/],
    ['dr',       /^rara dupla$|^double rare$/],
    ['rare',     /^rara( holo)?$|^rare( holo)?$/],
    ['uncommon', /^incomum$|^uncommon$/],
    ['common',   /^comum$|^common$/],
  ];
  function bucketOf(rare) {
    const r = normRare(rare);
    if (!r) return null;
    const hit = RARE_RULES.find(x => x[1].test(r));
    return hit ? hit[0] : null;
  }
  // Pool local: comuns/incomuns/raras/duplas só das cartas base:true; as secretas (IR/SAR/UR/dourada, base:false
  // nos três arquivos) entram — sem elas o slot de hit nunca sairia. Promos/variantes ficam de fora.
  const LOCAL = {};
  function localSet(id) {
    if (LOCAL[id]) return LOCAL[id];
    const byN = {}, pool = [], B = { common: [], uncommon: [], rare: [], dr: [], ur: [], ir: [], sar: [], gold: [] };
    rawCards(id).forEach(c => {
      if (!c || c.n == null) return;
      const n = String(c.n).trim();
      if (!n || byN[n]) return;   // número repetido fica fora, igual ao gerador
      byN[n] = c;
      const b = bucketOf(c.rare);
      if (!b) return;
      if (!c.base && !HIT_BUCKETS.has(b)) return;
      pool.push({ n, bucket: b });
      B[b].push(n);
    });
    pool.sort((a, b) => cmpN(a.n, b.n));
    const out = { byN, pool, B };
    if (pool.length) LOCAL[id] = out;   // só guarda quando o cards_*.js já carregou
    return out;
  }
  function cmpN(a, b) {
    const x = parseInt(a, 10), y = parseInt(b, 10);
    if (!isNaN(x) && !isNaN(y) && x !== y) return x - y;
    return String(a).localeCompare(String(b));
  }
  function cardOf(id, n) {
    const m = localSet(id).byN;
    const s = String(n);
    return m[s] || m[s.padStart(3, '0')] || m[String(parseInt(s, 10))] || null;
  }
  const priceOf = (c, rev) => Number((rev && c && c.priceRH) || (c && c.price) || 0);

  // ── sorteio local (modo prévia) — espelha pack_open ─────────────────────────────
  function drawLocal(id) {
    const S = setById(id), B = localSet(id).B;
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const revPool = B.common.concat(B.uncommon, B.rare);
    const cards = [];
    const add = (bucketList, slot, rev) => { const n = pick(B[bucketList]); if (n != null) cards.push({ n, slot, reverse: !!rev, bucket: bucketList }); };
    // comuns e incomuns sem repetir dentro do pacote (igual ao pack_draw do .sql)
    const usados = new Set();
    const addUnico = (bucketList) => { const n = pick(B[bucketList].filter(x => !usados.has(x))); if (n != null) { usados.add(n); cards.push({ n, slot: bucketList, reverse: false, bucket: bucketList }); } };
    for (let i = 0; i < 4; i++) addUnico('common');
    for (let i = 0; i < 3; i++) addUnico('uncommon');
    const addRev = (slot) => { const n = pick(revPool); if (n != null) cards.push({ n, slot, reverse: true, bucket: B.common.includes(n) ? 'common' : (B.uncommon.includes(n) ? 'uncommon' : 'rare') }); };
    addRev('reverse');
    // reverse 2: dourada → SAR → IR → reverse comum (bucket vazio cai para o próximo mais comum)
    let r = rnd(), hit = null;
    const g = 1 / S.gold, s = 1 / S.sar, ir = 1 / ODDS.ir;
    if (r < g) hit = 'gold'; else if (r < g + s) hit = 'sar'; else if (r < g + s + ir) hit = 'ir';
    const hitChain = ['gold', 'sar', 'ir'];
    if (hit) { let k = hitChain.indexOf(hit); while (k < hitChain.length && !B[hitChain[k]].length) k++; hit = hitChain[k] || null; }
    if (hit) add(hit, 'hit'); else addRev('hit');
    // rara: UR 1/12 → Dupla 1/5 → Rara
    r = rnd();
    let rb = r < 1 / ODDS.ur ? 'ur' : (r < 1 / ODDS.ur + 1 / ODDS.dr ? 'dr' : 'rare');
    const rareChain = ['ur', 'dr', 'rare'];
    let k = rareChain.indexOf(rb); while (k < rareChain.length && !B[rareChain[k]].length) k++;
    rb = rareChain[k] || 'rare';
    add(rb, 'rare');
    return cards;
  }
  function prevLoad() {
    let all = {};
    try { all = JSON.parse(lsGet(PREVIEW_KEY, '{}')) || {}; } catch (e) { all = {}; }
    if (!all.byUser || typeof all.byUser !== 'object') all = { v: 1, byUser: {} };
    const key = myUid() || 'anon';
    let me = all.byUser[key];
    if (!me || typeof me !== 'object') me = { day: spDay(), opened: 0, col: {} };
    if (me.day !== spDay()) { me.day = spDay(); me.opened = 0; }
    if (!me.col || typeof me.col !== 'object') me.col = {};
    return { all, key, me };
  }
  function prevSave(st) { st.all.byUser[st.key] = st.me; lsSet(PREVIEW_KEY, JSON.stringify(st.all)); }
  function prevStatus() {
    const { me } = prevLoad();
    const opened = Math.min(DAILY, me.opened || 0);
    return { daily_limit: DAILY, opened_today: opened, left: Math.max(0, DAILY - opened), next_reset: nextResetSP() };
  }
  function prevOpen(id) {
    const st = prevLoad();
    if ((st.me.opened || 0) >= DAILY) return { ok: false, error: 'limit' };
    const cards = drawLocal(id);
    if (cards.length < 10) return { ok: false, error: 'bad_set' };
    st.me.opened = (st.me.opened || 0) + 1;
    const col = st.me.col[id] || (st.me.col[id] = {});
    cards.forEach(c => { col[c.n] = (col[c.n] || 0) + 1; });
    prevSave(st);
    return { ok: true, pack_id: 'previa-' + Date.now(), set_id: id, left: Math.max(0, DAILY - st.me.opened), cards };
  }

  // ── servidor ────────────────────────────────────────────────────────────────────
  let MODE = null;            // null = ainda não sabe | 'server' | 'preview'
  const asObj = (d) => { if (typeof d === 'string') { try { return JSON.parse(d); } catch (e) { return null; } } return d; };
  function isMissingFn(err, status) {
    if (status === 404) return true;
    if (!err) return false;
    const msg = String(err.message || '') + ' ' + String(err.details || '') + ' ' + String(err.hint || '');
    return err.code === 'PGRST202' || err.code === '42883' || /could not find the function/i.test(msg);
  }
  async function rpc(name, args) {
    const c = sb();
    if (!c) return { missing: true };
    try {
      const r = await c.rpc(name, args || {});
      if (r.error) return { missing: isMissingFn(r.error, r.status), error: r.error, status: r.status };
      return { data: asObj(r.data) };
    } catch (e) { return { error: e }; }
  }
  async function tablesMissing() {
    try {
      const r = await sb().from('pack_card_pool').select('n').limit(1);
      if (!r.error) return false;
      const msg = String(r.error.message || '');
      return r.error.code === '42P01' || r.error.code === 'PGRST205' || /could not find the table|does not exist/i.test(msg);
    } catch (e) { return false; }
  }
  let ST = null, ST_AT = 0, ST_UID, ST_GEN = 0;   // último status (cache curto)
  async function getStatus(force) {
    const me = myUid() || null;
    if (!force && ST && ST_UID === me && Date.now() - ST_AT < 20000) return ST;
    const g = ++ST_GEN;   // 19/12/2026 (revisão): resposta atrasada (ex.: a de antes do login) não sobrescreve a mais nova
    let out;
    if (MODE === 'preview') out = prevStatus();
    else {
      const r = await rpc('pack_daily_status');
      // sem login, "função não existe" pode ser só falta de permissão: confirma pela tabela antes de entrar na prévia
      if (r.missing && !me && sb() && !(await tablesMissing())) r.missing = false;
      if (r.missing) { MODE = 'preview'; out = prevStatus(); }
      else if (r.error || !r.data) { MODE = 'server'; out = { error: r.error || true, noAuth: !me }; }
      else { MODE = 'server'; out = r.data; }
    }
    if (g === ST_GEN) { ST = out; ST_AT = Date.now(); ST_UID = me; }
    return out;
  }
  const COL = {};      // set → { n: qty }
  async function loadCollection(id, force) {
    if (!force && COL[id]) return COL[id];
    if (MODE === 'preview') { COL[id] = Object.assign({}, prevLoad().me.col[id] || {}); return COL[id]; }
    if (!myUid()) { COL[id] = {}; return COL[id]; }
    const r = await rpc('pack_collection_get', { p_set: id });
    const m = {};
    if (Array.isArray(r.data)) r.data.forEach(x => { if (x && x.n != null) m[String(x.n)] = Number(x.qty) || 0; });
    COL[id] = m;
    return m;
  }
  // lista de cartas da coleção virtual: a do servidor (pack_card_pool) quando existe; senão a local
  const POOL = {};
  async function poolOf(id) {
    if (POOL[id]) return POOL[id];
    const loc = localSet(id).pool;
    if (MODE === 'server' && sb() && myUid()) {
      try {
        const r = await sb().from('pack_card_pool').select('n,bucket').eq('set_id', id);
        if (!r.error && Array.isArray(r.data) && r.data.length) {
          const p = r.data.filter(x => x && x.n != null && cardOf(id, x.n)).map(x => ({ n: String(x.n), bucket: String(x.bucket || '') }));
          p.sort((a, b) => cmpN(a.n, b.n));
          if (p.length) { POOL[id] = p; return p; }
        }
      } catch (e) { /* cai na lista local */ }
    }
    if (loc.length) POOL[id] = loc;
    return loc;
  }
  async function openPack(id) {
    if (MODE === 'preview') return prevOpen(id);
    const r = await rpc('pack_open', { p_set: id });
    if (r.missing) { MODE = 'preview'; return prevOpen(id); }
    // 19/12/2026 (revisão): sem sessão/JWT vencido o PostgREST responde 401 (42501/PGRST301), não {"error":"auth"}
    if (r.error && (r.status === 401 || /^PGRST30/.test(String(r.error.code || '')))) return { ok: false, error: 'auth' };
    if (r.error) return { ok: false, error: 'net' };
    return r.data || { ok: false, error: 'net' };
  }

  // ── som (Web Audio sintetizado, sem arquivo; padrão desligado) ──────────────────
  let AC = null;
  const soundOn = () => lsGet(SOUND_KEY, '0') === '1';
  // 19/12/2026 (revisão): o AudioContext só nasce dentro de um gesto (toque, tecla, botão de som) — ac(true);
  // os efeitos chamam ac() e só usam um contexto que já existe.
  function ac(create) {
    if (!soundOn()) return null;
    if (!AC && !create) return null;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') { const p = AC.resume(); if (p && p.catch) p.catch(() => {}); }   // sem gesto o resume() recusa: sem erro no console
      return AC;
    } catch (e) { return null; }
  }
  function tone(f, d, type, v, delay) {
    const a = ac(); if (!a) return;
    try {
      const t = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v || 0.1, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.02);
    } catch (e) { /* ok */ }
  }
  function noise(d, freq, v) {
    const a = ac(); if (!a) return;
    try {
      const n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), ch = b.getChannelData(0);
      for (let k = 0; k < n; k++) ch[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / n, 2);
      const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
      f.type = 'highpass'; f.frequency.value = freq || 1800; g.gain.value = v || 0.25;
      s.buffer = b; s.connect(f); f.connect(g); g.connect(a.destination); s.start();
    } catch (e) { /* ok */ }
  }
  const SFX = {
    rip() { noise(0.38, 1600, 0.28); tone(180, 0.18, 'triangle', 0.05); },
    flip(i) { tone(380 + i * 26, 0.07, 'square', 0.025); },
    tease() { tone(196, 0.55, 'sine', 0.06); tone(294, 0.55, 'sine', 0.04, 0.12); },
    dr() { tone(659, 0.25, 'triangle', 0.08); tone(880, 0.35, 'triangle', 0.07, 0.09); },
    big(b) {
      const seq = b === 'gold' ? [523, 659, 784, 1047, 1319] : b === 'sar' ? [523, 659, 784, 1047] : [587, 740, 880];
      seq.forEach((f, k) => tone(f, 0.6 + k * 0.12, 'triangle', 0.1, k * 0.11));
      tone(seq[seq.length - 1] * 2, 1.3, 'sine', 0.05, seq.length * 0.11);
      if (b === 'gold' || b === 'sar') noise(0.9, 6000, 0.05);
    },
  };
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ok */ } };

  // ── arte própria do pacote (sem arte oficial: só o código e o nome da coleção) ───
  const EMBLEM = '<svg class="pc-pk-emb" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round">' +
    '<path d="M50 6 61 39 94 50 61 61 50 94 39 61 6 50 39 39z"/><path d="M50 24 56 44 76 50 56 56 50 76 44 56 24 50 44 44z" opacity=".75"/>' +
    '<circle cx="50" cy="50" r="30" opacity=".35"/><circle cx="50" cy="50" r="42" opacity=".18"/></g></svg>';
  function packHTML(set, extraCls) {
    return '<div class="pc-pack pc-set-' + E(set.id) + (extraCls ? ' ' + extraCls : '') + '">' +
      '<div class="pc-pk-cap"><span class="pc-pk-notch"></span></div>' +
      '<div class="pc-pk-body"><div class="pc-pk-face">' +
        '<span class="pc-pk-wm">MyDeck</span>' + EMBLEM +
        '<b class="pc-pk-code">' + E(set.code) + '</b>' +
        '<span class="pc-pk-name">' + E(set.name) + '</span>' +
        '<small class="pc-pk-sub">Pacote do dia · 10 cartas</small>' +
      '</div></div>' +
      '<div class="pc-pk-crimp"></div>' +
    '</div>';
  }

  // ── estado da página ────────────────────────────────────────────────────────────
  let CUR = lsGet(SET_KEY, 'me02');
  if (!SETS.some(s => s.id === CUR)) CUR = 'me02';
  let VIEW = 'col';          // 'col' | 'odds'
  let FILTER = 'all';        // 'all' | 'have' | 'miss'
  let RENDER_GEN = 0;
  let TICK = null;

  const root = () => $('pacotes-root');
  const paneActive = () => !!($('pacotes') && $('pacotes').classList.contains('active'));

  async function renderPacotes() {
    const el = root(); if (!el) return;
    const gen = ++RENDER_GEN;
    if (!el.firstChild) el.innerHTML = '<div class="pc-load">Carregando os pacotes…</div>';
    const st = await getStatus(true);
    if (gen !== RENDER_GEN) return;
    const logged = !!myUid();
    const preview = MODE === 'preview';
    if (!logged && !preview) { el.innerHTML = shellHTML({ login: true }); wire(); renderOdds(); return; }
    if (st && st.error) { el.innerHTML = shellHTML({ fail: true }); wire(); renderOdds(); return; }
    el.innerHTML = shellHTML({ st, preview });
    wire();
    renderOdds();
    renderStage();
    await Promise.all(SETS.map(s => loadCollection(s.id, true)));
    if (gen !== RENDER_GEN) return;
    renderSets();
    renderCollection();
    startTick();
  }

  function shellHTML(o) {
    const head =
      '<header class="pc-head">' +
        '<div class="pc-head-txt"><div class="pc-eyebrow">' + ico('pack', 15) + ' Jogo grátis do MyDeck</div>' +
          '<h2 class="pc-title">Pacotes do dia</h2>' +
          '<p class="pc-sub">Todo dia você ganha 2 pacotes para abrir. Cada carta vai para a sua coleção virtual.</p></div>' +
        '<div class="pc-head-side">' +
          '<div class="pc-count" id="pc-count" aria-live="polite"></div>' +
          soundBtnHTML('pc-snd') +
        '</div>' +
      '</header>';
    const banner = o.preview ? '<div class="pc-preview" role="note">' + ico('info', 16) + '<span><b>Modo prévia:</b> o banco ainda não tem as funções do jogo. O sorteio roda neste aparelho e a coleção fica salva só aqui.</span></div>' : '';
    const fan = '<p class="pc-fan">' + ico('info', 14) + ' Jogo de fã, sem afiliação com The Pokémon Company nem Copag. É grátis: não tem moeda, compra nem prêmio. O valor em R$ é só informação, pela tabela de preços do MyDeck.</p>';
    if (o.login) {
      return '<div class="pc-wrap">' + head +
        '<section class="pc-card pc-login"><div class="pc-mini-wrap pc-mini-lg" aria-hidden="true">' + packHTML(setById(CUR), 'pc-pack-mini') + '</div>' +
          '<div><b>Entre para abrir seus pacotes</b><p>Quem tem conta no MyDeck abre 2 pacotes grátis por dia e monta a coleção virtual de ME01, ME02 e ME04.</p>' +
          '<button type="button" class="pc-btn pc-btn-pri" data-act="login">Entrar ou criar conta</button></div></section>' +
        '<section class="pc-card" id="pc-odds"></section>' + fan + '</div>';
    }
    if (o.fail) {
      return '<div class="pc-wrap">' + head +
        '<section class="pc-card pc-msg"><b>Não deu para carregar os pacotes agora.</b><p>Confira a internet e tente de novo.</p>' +
        '<button type="button" class="pc-btn" data-act="retry">Tentar de novo</button></section>' +
        '<section class="pc-card" id="pc-odds"></section>' + fan + '</div>';
    }
    return '<div class="pc-wrap">' + head + banner +
      '<div class="pc-sets" id="pc-sets" role="radiogroup" aria-label="Escolha a coleção">' + setsHTML() + '</div>' +
      '<section class="pc-stage" id="pc-stage" aria-label="Pacote"></section>' +
      '<div class="pc-tabs" role="tablist">' +
        '<button type="button" role="tab" class="pc-tab' + (VIEW === 'col' ? ' on' : '') + '" aria-selected="' + (VIEW === 'col') + '" data-act="view" data-v="col">' + ico('grid', 16) + ' Minha coleção</button>' +
        '<button type="button" role="tab" class="pc-tab' + (VIEW === 'odds' ? ' on' : '') + '" aria-selected="' + (VIEW === 'odds') + '" data-act="view" data-v="odds">' + ico('dice', 16) + ' Chances</button>' +
      '</div>' +
      '<section class="pc-card" id="pc-col"' + (VIEW === 'col' ? '' : ' hidden') + '></section>' +
      '<section class="pc-card" id="pc-odds"' + (VIEW === 'odds' ? '' : ' hidden') + '></section>' +
      fan + '</div>';
  }
  function soundBtnHTML(id) {
    const on = soundOn();
    return '<button type="button" class="pc-snd' + (on ? ' on' : '') + '" id="' + id + '" data-act="sound" aria-pressed="' + on + '" title="' + (on ? 'Desligar o som' : 'Ligar o som') + '">' +
      ico(on ? 'sound' : 'mute', 18) + '<span>' + (on ? 'Som ligado' : 'Som desligado') + '</span></button>';
  }
  function refreshSoundBtns() {
    const on = soundOn();
    document.querySelectorAll('.pc-snd').forEach(b => {
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Desligar o som' : 'Ligar o som';
      b.innerHTML = ico(on ? 'sound' : 'mute', 18) + '<span>' + (on ? 'Som ligado' : 'Som desligado') + '</span>';
    });
  }
  function setsHTML() {
    return SETS.map(s => {
      const pool = localSet(s.id).pool.length;
      const have = COL[s.id] ? Object.keys(COL[s.id]).filter(n => COL[s.id][n] > 0 && cardOf(s.id, n)).length : 0;
      const on = s.id === CUR;
      return '<button type="button" role="radio" aria-checked="' + on + '" class="pc-set pc-set-' + E(s.id) + (on ? ' on' : '') + '" data-act="set" data-set="' + E(s.id) + '">' +
        '<span class="pc-set-chip"></span>' +
        '<span class="pc-set-txt"><b>' + E(s.code) + '</b><span>' + E(s.name) + '</span>' +
        '<small>' + (pool ? have + ' de ' + pool + ' cartas' : '') + '</small></span></button>';
    }).join('');
  }
  function renderSets() { const el = $('pc-sets'); if (el) el.innerHTML = setsHTML(); }

  function countHTML(st) {
    if (!st || st.error) return '';
    const left = Number(st.left) || 0;
    if (left > 0) return '<span class="pc-count-n">' + left + '</span><span>' + (left === 1 ? 'pacote pronto hoje' : 'pacotes prontos hoje') + '</span>';
    return ico('clock', 16) + '<span>Próximos à meia-noite <small>(' + E(untilTxt(st.next_reset || nextResetSP())) + ')</small></span>';
  }
  function renderStage() {
    const el = $('pc-stage'), st = ST;
    const c = $('pc-count'); if (c) c.innerHTML = countHTML(st);
    if (!el || !st) return;
    const set = setById(CUR), left = Number(st.left) || 0;
    el.innerHTML =
      '<div class="pc-stage-glow"></div>' +
      '<button type="button" class="pc-stage-pack" data-act="open"' + (left > 0 ? '' : ' disabled') + ' aria-label="Abrir um pacote de ' + E(set.code + ' ' + set.name) + '">' + packHTML(set, left > 0 ? 'pc-bob' : 'pc-pack-off') + '</button>' +
      '<div class="pc-stage-info">' +
        (left > 0
          ? '<b>' + E(set.code) + ' · ' + E(set.name) + '</b><span>' + left + ' de ' + (Number(st.daily_limit) || DAILY) + ' pacotes de hoje</span>' +
            '<button type="button" class="pc-btn pc-btn-pri pc-btn-big" data-act="open">' + ico('pack', 18) + ' Abrir pacote</button>'
          : '<b>Você já abriu os pacotes de hoje</b><span>Os próximos chegam à meia-noite (' + E(untilTxt(st.next_reset || nextResetSP())) + ').</span>' +
            '<button type="button" class="pc-btn" data-act="view" data-v="col">' + ico('grid', 16) + ' Ver coleção</button>') +
      '</div>';
  }

  function renderOdds() {
    const el = $('pc-odds'); if (!el) return;
    const s = setById(CUR);
    const rows = [
      ['ir', 'Ilustração Rara', ODDS.ir, 'na 2ª reverse'],
      ['sar', 'Ilustração Especial Rara', s.sar, 'na 2ª reverse'],
      ['gold', 'Dourada', s.gold, 'na 2ª reverse'],
      ['dr', 'Rara Dupla', ODDS.dr, 'na vaga da rara'],
      ['ur', 'Ultra Rara', ODDS.ur, 'na vaga da rara'],
    ];
    const pct = (x) => (100 / x).toLocaleString('pt-BR', { maximumFractionDigits: x > 200 ? 2 : 1 }) + '%';
    el.innerHTML =
      '<div class="pc-sec-h"><h3>' + ico('dice', 18) + ' Chances por pacote · ' + E(s.code) + '</h3><span class="pc-badge">Estimativa da comunidade</span></div>' +
      '<p class="pc-odds-lead">Cada pacote tem 10 cartas: 4 comuns, 3 incomuns, 2 reverse e 1 rara. A 2ª reverse pode virar uma carta de ilustração.</p>' +
      '<div class="pc-table-wrap"><table class="pc-table"><thead><tr><th scope="col">Raridade</th><th scope="col">Chance</th><th scope="col">%</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td><span class="pc-dot pc-b-' + r[0] + '"></span>' + E(r[1]) + '<small>' + E(r[3]) + '</small></td><td>1 em ' + r[2].toLocaleString('pt-BR') + '</td><td>' + pct(r[2]) + '</td></tr>').join('') +
      '</tbody></table></div>' +
      '<p class="pc-note">Números estimados por colecionadores a partir de aberturas reais. O jogo usa estas chances; o pacote de verdade pode variar.</p>';
  }

  async function renderCollection() {
    const el = $('pc-col'); if (!el) return;
    const id = CUR, set = setById(id);
    const pool = await poolOf(id);
    if (id !== CUR || !$('pc-col')) return;
    const col = COL[id] || {};
    let have = 0, value = 0;
    pool.forEach(p => { if ((col[p.n] || 0) > 0) { have++; value += priceOf(cardOf(id, p.n)); } });
    const N = pool.length, pc = N ? Math.round(have / N * 1000) / 10 : 0;
    const list = pool.filter(p => FILTER === 'all' || (FILTER === 'have' ? (col[p.n] || 0) > 0 : !(col[p.n] > 0)));
    const chip = (v, t) => '<button type="button" class="pc-chip' + (FILTER === v ? ' on' : '') + '" data-act="filter" data-f="' + v + '" aria-pressed="' + (FILTER === v) + '">' + t + '</button>';
    el.innerHTML =
      '<div class="pc-sec-h"><h3>' + ico('grid', 18) + ' Coleção virtual · ' + E(set.code) + ' ' + E(set.name) + '</h3></div>' +
      '<div class="pc-master">' +
        '<div class="pc-master-top"><b>' + have + ' de ' + N + '</b><span>' + pc.toLocaleString('pt-BR') + '% do master set</span><span class="pc-master-v">' + BRL(value) + '</span></div>' +
        '<div class="pc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + N + '" aria-valuenow="' + have + '" aria-label="Cartas da coleção"><i style="width:' + (N ? (have / N * 100) : 0) + '%"></i></div>' +
        '<small>Valor somado das cartas diferentes que você tem, pela tabela do MyDeck.</small>' +
      '</div>' +
      '<div class="pc-chips">' + chip('all', 'Todas') + chip('have', 'Tenho') + chip('miss', 'Faltam') + '</div>' +
      (list.length
        ? '<div class="pc-grid">' + list.map(p => {
            const c = cardOf(id, p.n); if (!c) return '';
            const q = col[p.n] || 0, url = imgOf(id, c);
            return '<figure class="pc-gc' + (q ? '' : ' miss') + (NEW.has(id + ':' + p.n) ? ' new' : '') + '" title="' + E('#' + p.n + ' ' + c.name + ' · ' + (LABEL[p.bucket] || c.rare || '')) + '">' +
              '<div class="pc-gc-img"><span class="pc-gc-ph">#' + E(p.n) + '</span>' + (url ? '<img src="' + E(thumb(url)) + '" alt="' + E(c.name) + '" loading="lazy" decoding="async" onerror="this.style.visibility=\'hidden\'">' : '') +
              (q > 1 ? '<span class="pc-gc-q">×' + q + '</span>' : '') + '</div>' +
              '<figcaption><span>#' + E(p.n) + '</span><span class="pc-dot pc-b-' + E(p.bucket) + '"></span></figcaption></figure>';
          }).join('') + '</div>'
        : '<p class="pc-empty">' + (FILTER === 'have' ? 'Nenhuma carta desta coleção ainda. Abra um pacote para começar.' : 'Você tem todas as cartas desta coleção.') + '</p>');
  }
  const NEW = new Set();   // cartas novas do último pacote (destaque na grade)

  // ── eventos da página (delegação) ───────────────────────────────────────────────
  function wire() {
    const el = root(); if (!el || el._pcWired) return;
    el._pcWired = true;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || !el.contains(b) || b.disabled) return;
      const a = b.dataset.act;
      if (a === 'login') { if (typeof _showAuth === 'function') _showAuth(true); }
      else if (a === 'retry') renderPacotes();
      else if (a === 'sound') toggleSound();
      else if (a === 'set') {
        if (b.dataset.set === CUR) return;
        CUR = setById(b.dataset.set).id; lsSet(SET_KEY, CUR); FILTER = 'all';
        renderSets(); renderStage(); renderOdds(); renderCollection();
      } else if (a === 'view') {
        VIEW = b.dataset.v === 'odds' ? 'odds' : 'col';
        el.querySelectorAll('.pc-tab').forEach(t => { const on = t.dataset.v === VIEW; t.classList.toggle('on', on); t.setAttribute('aria-selected', String(on)); });
        const c = $('pc-col'), o = $('pc-odds');
        if (c) c.hidden = VIEW !== 'col'; if (o) o.hidden = VIEW !== 'odds';
        if (!b.classList.contains('pc-tab')) { const t = el.querySelector('.pc-tabs'); if (t) t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }); }
      } else if (a === 'filter') { FILTER = b.dataset.f || 'all'; renderCollection(); }
      else if (a === 'open') startOverlay(CUR);
    });
  }
  function toggleSound() {
    lsSet(SOUND_KEY, soundOn() ? '0' : '1');
    refreshSoundBtns();
    if (soundOn() && ac(true)) tone(660, 0.12, 'triangle', 0.06);
  }
  function startTick() {
    if (TICK) return;
    TICK = setInterval(() => {
      if (!paneActive() && !inicioVisible()) return;
      const st = ST;
      if (st && !st.error && new Date(st.next_reset || 0).getTime() <= Date.now()) {
        getStatus(true).then(() => { if (paneActive() && !OV.el) renderStage(); renderPacotesInicio(true); });
        return;
      }
      // sem pacote: atualiza a contagem até a meia-noite
      if (paneActive() && !OV.el && st && !st.error && !(Number(st.left) > 0)) renderStage();
      if (inicioVisible()) renderPacotesInicio(false, true);
    }, 30000);
  }

  // ══ ABERTURA DO PACOTE (overlay em tela cheia) ═══════════════════════════════════
  const OV = { el: null, set: null, phase: 'idle', cards: [], order: [], idx: 0, busy: false, res: null, prevFocus: null };

  function startOverlay(id) {
    if (OV.el) return;
    const st = ST;
    if (!st || st.error || !(Number(st.left) > 0)) { renderStage(); return; }
    const set = setById(id);
    OV.set = set; OV.prevFocus = document.activeElement;
    const ov = document.createElement('div');
    ov.className = 'pc-ov' + (RM ? ' pc-rm' : '');
    ov.id = 'pc-ov';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Abrindo pacote ' + set.code);
    ov.innerHTML =
      '<div class="pc-ov-bg"></div>' +
      '<div class="pc-ov-top">' +
        '<span class="pc-ov-count" id="pc-ov-count">' + E(set.code + ' · ' + set.name) + '</span>' +
        '<div class="pc-ov-btns">' + soundBtnHTML('pc-ov-snd') +
          '<button type="button" class="pc-ov-btn" data-ov="skip" id="pc-ov-skip" hidden title="Virar todas">' + ico('skip', 18) + '<span>Pular</span></button>' +
          '<button type="button" class="pc-ov-btn pc-ov-x" data-ov="close" aria-label="Fechar">' + ico('x', 20) + '</button>' +
        '</div></div>' +
      '<div class="pc-scene" id="pc-scene" tabindex="-1">' +
        '<div class="pc-tear-wrap" id="pc-tear" role="button" tabindex="0" aria-label="Rasgar o pacote">' + packHTML(set, 'pc-bob') + '<span class="pc-tear-guide" aria-hidden="true"></span></div>' +
        '<div class="pc-pile" id="pc-pile" hidden></div>' +
        '<div class="pc-sum" id="pc-sum" hidden></div>' +
      '</div>' +
      '<div class="pc-hint" id="pc-hint" aria-live="polite">Toque no pacote ou arraste o topo para rasgar</div>';
    document.body.appendChild(ov);
    OV.el = ov; OV.phase = 'pack'; OV.busy = false; OV.cards = []; OV.order = []; OV.idx = 0; OV.res = null;
    document.documentElement.classList.add('pc-lock');
    requestAnimationFrame(() => ov.classList.add('in'));
    ov.addEventListener('click', ovClick);
    ov.addEventListener('keydown', ovKey);
    wireTear($('pc-tear'));
    wirePile($('pc-pile'));
    setTimeout(() => { const t = $('pc-tear'); if (t) t.focus({ preventScroll: true }); }, 60);
  }
  function closeOverlay() {
    const ov = OV.el; if (!ov) return;
    OV.el = null; OV.phase = 'idle';
    ov.removeAttribute('id'); ov.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));   // 19/12/2026 (revisão): reabrir rápido não acha o velho
    ov.classList.remove('in'); ov.classList.add('out');
    document.documentElement.classList.remove('pc-lock');
    setTimeout(() => ov.remove(), RM ? 0 : 260);
    if (paneActive()) { renderStage(); renderSets(); renderCollection(); }
    try { if (OV.prevFocus && OV.prevFocus.focus && document.contains(OV.prevFocus)) OV.prevFocus.focus({ preventScroll: true }); } catch (e) { /* ok */ }
  }
  function hint(t) { const h = $('pc-hint'); if (h) h.textContent = t || ''; }
  function ovCount(t) { const c = $('pc-ov-count'); if (c) c.textContent = t; }

  function ovClick(e) {
    const b = e.target.closest('[data-ov],[data-act="sound"]'); if (!b) return;
    if (b.dataset.act === 'sound') { toggleSound(); return; }
    const a = b.dataset.ov;
    if (a === 'close') closeOverlay();
    else if (a === 'skip') showSummary();
    else if (a === 'next') nextPack();
    else if (a === 'col') { closeOverlay(); VIEW = 'col'; FILTER = 'all'; const t = root() && root().querySelector('.pc-tab[data-v="col"]'); if (t) t.click(); else renderCollection(); setTimeout(() => { const c = $('pc-col'); if (c) c.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }); }, 60); }
  }
  function ovKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeOverlay(); return; }
    if (e.key === 'Tab' && OV.el) {   // mantém o foco dentro da abertura
      const f = Array.from(OV.el.querySelectorAll('button:not([hidden]):not([disabled]),[tabindex="0"]')).filter(x => x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (e.target.closest && e.target.closest('button')) return;   // botão cuida do próprio Enter/Espaço
    e.preventDefault();
    ac(true);
    if (OV.phase === 'pack') rip();
    else if (OV.phase === 'pile') advance(-1);
  }

  // rasgar: toque rápido ou arraste na horizontal (o topo acompanha o dedo)
  function wireTear(t) {
    if (!t) return;
    let x0 = 0, y0 = 0, down = false, moved = 0;
    const pack = t.querySelector('.pc-pack');
    t.addEventListener('pointerdown', (e) => {
      if (OV.phase !== 'pack' || OV.busy || e.button > 0) return;
      down = true; moved = 0; x0 = e.clientX; y0 = e.clientY;
      try { t.setPointerCapture(e.pointerId); } catch (er) { /* ok */ }
      pack.classList.add('pc-held'); ac(true);
    });
    t.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      moved = Math.max(moved, Math.abs(dx), Math.abs(dy));
      const w = pack.offsetWidth || 200;
      const p = Math.max(0, Math.min(1, Math.abs(dx) / (w * 0.7)));
      pack.style.setProperty('--tear', p.toFixed(3));
      pack.style.setProperty('--tdir', dx < 0 ? '-1' : '1');
      if (p >= 1) { down = false; pack.classList.remove('pc-held'); rip(); }
    });
    const up = () => {
      if (!down) return;
      down = false; pack.classList.remove('pc-held');
      const p = parseFloat(pack.style.getPropertyValue('--tear') || '0');
      if (moved < 10 || p > 0.45) rip();
      else pack.style.setProperty('--tear', '0');
    };
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', () => { down = false; pack.classList.remove('pc-held'); pack.style.setProperty('--tear', '0'); });
  }

  async function rip() {
    if (OV.phase !== 'pack' || OV.busy || !OV.el) return;
    OV.busy = true; OV.phase = 'ripping';
    const t = $('pc-tear'), pack = t && t.querySelector('.pc-pack');
    const ov = OV.el, set = OV.set;
    SFX.rip(); buzz(35);
    if (pack) { pack.classList.remove('pc-bob'); pack.classList.add('pc-torn'); }
    hint('');
    const before = Object.assign({}, COL[set.id] || {});
    // pré-carrega as 10 imagens assim que o sorteio chega, enquanto o rasgo ainda está na tela
    const opened = openPack(set.id).then(r => { preload(set.id, r); return r; });
    const [res] = await Promise.all([opened, wait(RM ? 120 : 620)]);
    // o pacote já foi gasto no servidor: atualiza coleção e placar mesmo se a pessoa fechou no meio
    const cards = (res && res.ok) ? applyResult(set.id, res, before) : [];
    if (OV.el !== ov) { if (paneActive()) { renderStage(); renderSets(); renderCollection(); } return; }
    if (!res || !res.ok || !cards.length) {
      OV.busy = false; OV.phase = 'error';
      const msg = res && res.error === 'limit' ? 'Você já abriu os 2 pacotes de hoje. Os próximos chegam à meia-noite.'
        : res && res.error === 'auth' ? 'Sua sessão acabou. Entre de novo para abrir o pacote.'
        : res && res.ok ? 'O pacote abriu, mas as cartas não carregaram aqui. Elas já estão na sua coleção.'
        : 'Não deu para abrir o pacote agora. Tente de novo daqui a pouco.';
      if (res && res.error === 'auth' && typeof _showAuth === 'function') setTimeout(() => { if (OV.el === ov) closeOverlay(); _showAuth(true); }, 1600);
      const sc = $('pc-scene');
      if (sc) sc.insertAdjacentHTML('beforeend', '<div class="pc-err"><b>' + E(msg) + '</b><button type="button" class="pc-btn" data-ov="close">Fechar</button></div>');
      getStatus(true).then(() => { renderPacotesInicio(false, true); });
      return;
    }
    OV.cards = cards;
    OV.order = revealOrder(cards);
    buildPile();
    if (t) setTimeout(() => { if (t.parentNode) t.hidden = true; }, RM ? 0 : 480);
    const sk = $('pc-ov-skip'); if (sk) sk.hidden = false;
    OV.idx = 0; OV.phase = 'pile';
    const sc = $('pc-scene'); if (sc) sc.focus({ preventScroll: true });   // teclado (Espaço/Enter) segue funcionando
    await wait(RM ? 0 : 380);
    if (OV.el !== ov) return;
    OV.busy = false;
    prepTop();
  }

  // imagem da carta virada: arte grande só nas especiais (raras, duplas, ilustrações...); as comuns usam a média, mais leve
  function faceUrl(id, card, bucket, reverse) {
    const u = imgOf(id, card); if (!u) return '';
    return (!reverse && (RANK[bucket] || 0) >= RANK.rare) ? u : medium(u);
  }
  function preload(id, res) {
    if (!res || !res.ok || !Array.isArray(res.cards)) return;
    res.cards.forEach(c => {
      const card = c && cardOf(id, c.n); if (!card) return;
      const u = faceUrl(id, card, String(c.bucket || bucketOf(card.rare)), !!c.reverse);
      if (u) { const im = new Image(); im.decoding = 'async'; im.src = u; }
    });
  }
  function applyResult(id, res, before) {
    const col = COL[id] || (COL[id] = {});
    before = before || {};
    const seen = new Set();
    const cards = (Array.isArray(res.cards) ? res.cards : []).map(c => {
      const card = cardOf(id, c.n);
      const b = String(c.bucket || (card ? bucketOf(card.rare) : 'common'));
      return { n: String(c.n), slot: String(c.slot || ''), reverse: !!c.reverse, bucket: RANK[b] != null ? b : 'common', card };
    }).filter(c => c.card);
    cards.forEach(c => { c.isNew = !(before[c.n] > 0) && !seen.has(c.n); seen.add(c.n); col[c.n] = (col[c.n] || 0) + 1; });
    NEW.clear(); cards.forEach(c => { if (c.isNew) NEW.add(id + ':' + c.n); });
    if (ST && !ST.error) {
      const lim = Number(ST.daily_limit) || DAILY;
      ST.left = Math.max(0, Number(res.left != null ? res.left : (Number(ST.left) || 1) - 1));
      ST.opened_today = lim - ST.left;
    }
    renderPacotesInicio(false, true);
    return cards;
  }
  // comuns → incomuns → 1ª reverse → (hit e rara, a mais alta por último)
  function effRank(c) { return (c.slot === 'hit' && c.reverse) || c.slot === 'reverse' ? -1 : (RANK[c.bucket] || 0); }
  function revealOrder(cards) {
    const w = (c) => c.slot === 'common' ? 0 : c.slot === 'uncommon' ? 1 : c.slot === 'reverse' ? 2 : 3;
    const idx = cards.map((c, i) => i);
    idx.sort((a, b) => {
      const A = cards[a], B = cards[b], wa = w(A), wb = w(B);
      if (wa !== wb) return wa - wb;
      if (wa < 3) return a - b;
      const ra = effRank(A), rb = effRank(B);
      if (ra !== rb) return ra - rb;
      return priceOf(A.card, A.reverse) - priceOf(B.card, B.reverse);
    });
    return idx;
  }
  const fxOf = (c) => (c.reverse && !(c.slot === 'hit' && HIT_BUCKETS.has(c.bucket))) ? 'rev' : (c.bucket === 'dr' || c.bucket === 'rare' || BIG.has(c.bucket) ? c.bucket : '');
  const rarTxt = (c) => (LABEL[c.bucket] || 'Comum') + (c.reverse ? ' · Reverse' : '');

  function buildPile() {
    const pile = $('pc-pile'); if (!pile) return;
    const set = OV.set;
    pile.innerHTML = OV.order.map((ci, k) => {
      const c = OV.cards[ci], fx = fxOf(c), url = faceUrl(set.id, c.card, c.bucket, c.reverse);
      return '<div class="pc-slot' + (fx ? ' fx-' + fx : '') + (BIG.has(fx) ? ' big' : '') + '" data-k="' + k + '" style="z-index:' + (30 - k) + ';--d:' + Math.min(k, 4) + '">' +
        '<div class="pc-glow"></div>' +
        '<div class="pc-tilt"><div class="pc-flip">' +
          '<div class="pc-back"><span class="pc-back-in"><i class="pc-back-wm">MyDeck</i></span></div>' +
          '<div class="pc-face">' +
            '<div class="pc-ph"><b>' + E(c.card.name) + '</b><small>' + E(rarTxt(c)) + '</small></div>' +
            (url ? '<img src="' + E(url) + '" alt="' + E(c.card.name) + '" decoding="async" draggable="false" onerror="this.style.visibility=\'hidden\'">' : '') +
            (fx ? '<i class="pc-holo"></i><i class="pc-glare"></i>' : '') +
          '</div>' +
        '</div></div>' +
        '<div class="pc-tag"><b>' + E(c.card.name) + (c.isNew ? ' <em>Nova</em>' : '') + '</b><span>' + E(rarTxt(c)) + ' · ' + BRL(priceOf(c.card, c.reverse)) + '</span></div>' +
      '</div>';
    }).join('');
    pile.hidden = false;
    requestAnimationFrame(() => pile.classList.add('up'));
  }
  const slotAt = (k) => { const p = $('pc-pile'); return p ? p.querySelector('.pc-slot[data-k="' + k + '"]') : null; };
  const cardAt = (k) => OV.cards[OV.order[k]];

  // prepara a carta de cima: comum vira na hora do toque; hit/rara alta ganha suspense antes
  function prepTop() {
    const s = slotAt(OV.idx), c = cardAt(OV.idx);
    if (!s || !c) return;
    ovCount('Carta ' + (OV.idx + 1) + ' de ' + OV.order.length);
    if (BIG.has(fxOf(c))) {
      s.classList.add('tease'); SFX.tease(); buzz(15);
      hint(OV.idx === OV.order.length - 1 ? 'A última carta está brilhando… toque para revelar' : 'Essa está brilhando… toque para revelar');
    } else hint(OV.idx === 0 ? 'Toque para virar · arraste para passar' : '');
  }
  async function reveal(k) {
    const s = slotAt(k), c = cardAt(k);
    if (!s || !c || s.classList.contains('open')) return;
    const fx = fxOf(c), ov = OV.el;
    OV.busy = true;
    if (BIG.has(fx)) {
      s.classList.add('charge');
      await wait(RM ? 0 : 520);
      if (OV.el !== ov || OV.phase !== 'pile') return;
      s.classList.remove('tease', 'charge');
      s.classList.add('open', 'reveal');
      SFX.big(fx); buzz(fx === 'gold' || fx === 'sar' ? [30, 40, 90] : [25, 35, 50]);
      flash(fx);
      if (!RM) burst(s, fx);
      hint(c.isNew ? 'Carta nova na coleção!' : '');
      await wait(RM ? 120 : 950);
    } else {
      s.classList.add('open');
      if (fx === 'dr') { SFX.dr(); buzz(20); } else SFX.flip(k);
      await wait(RM ? 60 : (fx ? 420 : 260));
    }
    if (OV.el !== ov || OV.phase !== 'pile') return;
    OV.busy = false;
    if (k === OV.order.length - 1) hint('Toque para ver o resumo');
  }
  // um toque: vira a de cima; se já está virada, manda embora e já vira a próxima (comuns andam rápido)
  async function advance(dir) {
    if (OV.busy || OV.phase !== 'pile') return;
    const k = OV.idx, s = slotAt(k);
    if (!s) return;
    if (!s.classList.contains('open')) { await reveal(k); return; }
    if (k >= OV.order.length - 1) { showSummary(); return; }
    s.classList.remove('drag');
    s.style.transform = 'translateX(' + (dir > 0 ? 135 : -135) + '%) rotate(' + (dir > 0 ? 14 : -14) + 'deg)';
    s.classList.add('gone');
    setTimeout(() => { if (s.parentNode) s.hidden = true; }, RM ? 0 : 420);
    OV.idx = k + 1;
    prepTop();
    const n = cardAt(OV.idx);
    if (n && !BIG.has(fxOf(n))) await reveal(OV.idx);
  }
  // arraste na carta de cima (passa para o lado) e brilho que segue o dedo/mouse nas cartas especiais
  function wirePile(p) {
    if (!p) return;
    let x0 = 0, y0 = 0, down = false, dx = 0, raf = 0;
    p.addEventListener('pointerdown', (e) => {
      if (OV.phase !== 'pile' || e.button > 0) return;
      down = true; dx = 0; x0 = e.clientX; y0 = e.clientY;
      try { p.setPointerCapture(e.pointerId); } catch (er) { /* ok */ }
      ac(true);
    });
    p.addEventListener('pointermove', (e) => {
      const s = slotAt(OV.idx); if (!s) return;
      if (down) {
        dx = e.clientX - x0;
        if (s.classList.contains('open') && !OV.busy && Math.abs(dx) > 6 && !RM) { s.classList.add('drag'); s.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 22).toFixed(2) + 'deg)'; }
        return;
      }
      if (e.pointerType !== 'mouse' || RM || !s.classList.contains('open') || !fxOf(cardAt(OV.idx))) return;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = s.getBoundingClientRect();
        const mx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), my = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        s.style.setProperty('--mx', (mx * 100).toFixed(1) + '%'); s.style.setProperty('--my', (my * 100).toFixed(1) + '%');
        s.style.setProperty('--rx', ((0.5 - my) * 14).toFixed(2) + 'deg'); s.style.setProperty('--ry', ((mx - 0.5) * 16).toFixed(2) + 'deg');
      });
    });
    p.addEventListener('pointerleave', () => { const s = slotAt(OV.idx); if (s && !down) { s.style.setProperty('--rx', '0deg'); s.style.setProperty('--ry', '0deg'); } });
    const end = (e, cancel) => {
      if (!down) return;
      down = false;
      const s = slotAt(OV.idx);
      const moved = Math.max(Math.abs(e.clientX - x0), Math.abs(e.clientY - y0));
      if (cancel) { if (s) { s.classList.remove('drag'); s.style.transform = ''; } return; }
      if (s && s.classList.contains('open') && Math.abs(dx) > 60) { advance(dx > 0 ? 1 : -1); return; }
      if (s) { s.classList.remove('drag'); s.style.transform = ''; }
      if (moved < 12) advance(-1);
    };
    p.addEventListener('pointerup', (e) => end(e, false));
    p.addEventListener('pointercancel', (e) => end(e, true));
  }
  function flash(fx) {
    const sc = $('pc-scene'); if (!sc) return;
    const f = document.createElement('div');
    f.className = 'pc-flash fl-' + fx;
    sc.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }
  function burst(slot, fx) {
    const n = fx === 'gold' || fx === 'sar' ? 18 : 10;
    const b = document.createElement('div'); b.className = 'pc-burst bu-' + fx;
    let h = '';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.4, d = 120 + rnd() * 110;
      h += '<i style="--bx:' + (Math.cos(a) * d).toFixed(0) + 'px;--by:' + (Math.sin(a) * d).toFixed(0) + 'px;--bd:' + (rnd() * 0.25).toFixed(2) + 's"></i>';
    }
    b.innerHTML = h; slot.appendChild(b);
    setTimeout(() => b.remove(), 1400);
  }

  function showSummary() {
    if (!OV.el || !OV.cards.length || OV.phase === 'sum') return;
    OV.phase = 'sum'; OV.busy = false;
    const set = OV.set, pile = $('pc-pile'), sum = $('pc-sum');
    if (pile) pile.hidden = true;
    const sk = $('pc-ov-skip'); if (sk) sk.hidden = true;
    hint('');
    ovCount('Resumo do pacote · ' + set.code);
    const list = OV.order.map(i => OV.cards[i]);
    const total = list.reduce((a, c) => a + priceOf(c.card, c.reverse), 0);
    let best = list[0];
    list.forEach(c => { if (effRank(c) > effRank(best) || (effRank(c) === effRank(best) && priceOf(c.card, c.reverse) > priceOf(best.card, best.reverse))) best = c; });
    const news = list.filter(c => c.isNew).length;
    const left = ST && !ST.error ? Number(ST.left) || 0 : 0;
    sum.innerHTML =
      '<div class="pc-sum-in">' +
        '<h3>Seu pacote valeu <span>' + BRL(total) + '</span></h3>' +
        '<p class="pc-sum-best">Melhor carta: <b>' + E(best.card.name) + '</b> · ' + E(rarTxt(best)) + ' · ' + BRL(priceOf(best.card, best.reverse)) + '</p>' +
        '<div class="pc-sum-row">' + list.map(c => {
          const u = imgOf(set.id, c.card), fx = fxOf(c);
          return '<figure class="pc-sc' + (c === best && effRank(best) > 2 ? ' best' : '') + (fx ? ' fx-' + fx : '') + '">' +
            '<div class="pc-sc-img"><span class="pc-gc-ph">#' + E(c.n) + '</span>' + (u ? '<img src="' + E(thumb(u)) + '" alt="' + E(c.card.name) + '" decoding="async" onerror="this.style.visibility=\'hidden\'">' : '') +
            (fx && fx !== 'rev' ? '<i class="pc-holo"></i>' : '') + (c.isNew ? '<em class="pc-sc-new">Nova</em>' : '') + '</div>' +
            '<figcaption><span class="pc-sc-r"><span class="pc-dot pc-b-' + E(c.bucket) + '"></span>' + E(SHORT[c.bucket] || '') + (c.reverse ? ' · R' : '') + '</span><b>' + BRL(priceOf(c.card, c.reverse)) + '</b></figcaption></figure>';
        }).join('') + '</div>' +
        '<p class="pc-sum-note">' + (news ? news + (news === 1 ? ' carta nova' : ' cartas novas') + ' na sua coleção · ' : '') + 'Valor pela tabela de preços do MyDeck, só informativo.</p>' +
        '<div class="pc-sum-btns">' +
          (left > 0 ? '<button type="button" class="pc-btn pc-btn-pri" data-ov="next">' + ico('pack', 18) + ' Abrir o próximo</button>'
                    : '<span class="pc-sum-wait">' + ico('clock', 16) + ' Próximos à meia-noite (' + E(untilTxt((ST && ST.next_reset) || nextResetSP())) + ')</span>') +
          '<button type="button" class="pc-btn" data-ov="col">' + ico('grid', 16) + ' Ver coleção</button>' +
        '</div>' +
      '</div>';
    sum.hidden = false;
    requestAnimationFrame(() => sum.classList.add('on'));
    const f = sum.querySelector('.pc-btn'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 50);
  }
  function nextPack() {
    const id = OV.set && OV.set.id;
    const ov = OV.el; if (!ov) return;
    OV.el = null; ov.remove();
    document.documentElement.classList.remove('pc-lock');
    if (paneActive()) { renderStage(); renderSets(); renderCollection(); }
    if (id) startOverlay(id);
  }

  // ══ CARTÃO NO INÍCIO ═════════════════════════════════════════════════════════════
  const inicioVisible = () => !!($('inicio') && $('inicio').classList.contains('active') && $('inicio-pacotes-slot'));
  let HOME_GEN = 0;
  async function renderPacotesInicio(force, cachedOnly) {
    const slot = $('inicio-pacotes-slot'); if (!slot) return;
    const gen = ++HOME_GEN;
    const st = cachedOnly && ST ? ST : await getStatus(!!force);
    if (gen !== HOME_GEN) return;
    const logged = !!myUid(), preview = MODE === 'preview';
    let line, btn;
    if (!logged && !preview) { line = '2 pacotes grátis por dia para quem tem conta'; btn = 'Abrir'; }
    else if (!st || st.error) { slot.innerHTML = ''; return; }
    else {
      const left = Number(st.left) || 0;
      line = left > 0 ? (left === 1 ? '1 pacote pronto' : left + ' pacotes prontos') : 'Próximos à meia-noite (' + untilTxt(st.next_reset || nextResetSP()) + ')';
      btn = left > 0 ? 'Abrir' : 'Ver coleção';
    }
    slot.innerHTML =
      '<section class="pc-home" aria-label="Pacotes do dia">' +
        '<div class="pc-home-art pc-mini-wrap" aria-hidden="true">' + packHTML(setById(CUR), 'pc-pack-mini') + '</div>' +
        '<div class="pc-home-txt"><span class="pc-home-eb">Jogo grátis</span><b>Pacotes do dia</b><span>' + E(line) + '</span></div>' +
        '<button type="button" class="pc-home-btn" data-pc-home="1">' + E(btn) + '</button>' +
      '</section>';
    startTick();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-pc-home], .pc-home');
    if (!b || !$('inicio-pacotes-slot') || !$('inicio-pacotes-slot').contains(b)) return;
    if (typeof goToTab === 'function') goToTab('pacotes');
    window.scrollTo(0, 0);
  });

  // ── ganchos ─────────────────────────────────────────────────────────────────────
  (function hook() {
    function tryHook() {
      if (typeof window._updateUserChip !== 'function') { setTimeout(tryHook, 50); return; }
      const original = window._updateUserChip;
      window._updateUserChip = function (user) {
        original(user);
        const changed = ST_UID !== (myUid() || null);
        if (changed) { Object.keys(COL).forEach(k => delete COL[k]); Object.keys(POOL).forEach(k => delete POOL[k]); NEW.clear(); }
        renderPacotesInicio(changed);
        if (paneActive() && changed) renderPacotes();
      };
    }
    tryHook();
    document.addEventListener('DOMContentLoaded', () => {
      renderPacotesInicio(false);
      // link direto #pacotes: quem não tem sessão não passa pelo routeFromHash (só roda depois do loadAll)
      if (location.hash === '#pacotes' && !paneActive() && typeof goToTab === 'function') goToTab('pacotes');
    });
  })();

  // 19/12/2026 (revisão): botão Voltar (Android/navegador) com a abertura aberta troca de aba; fecha a abertura junto
  window.addEventListener('popstate', () => { if (OV.el) closeOverlay(); });

  window.renderPacotes = renderPacotes;
  window.renderPacotesInicio = renderPacotesInicio;
  // depuração no console: mostra as cartas de cada coleção que ficaram fora do sorteio por raridade desconhecida
  window.pacotesDebugPool = function () {
    return SETS.map(s => ({ set: s.id, pool: localSet(s.id).pool.length, fora: rawCards(s.id).filter(c => !bucketOf(c.rare)).map(c => c.n + ' ' + c.rare) }));
  };
})();
