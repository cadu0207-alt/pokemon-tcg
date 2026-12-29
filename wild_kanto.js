// ================================================================
// MyDeck — minigame "Pokémon Escondidos": dia a dia (wild_kanto.js)
// ================================================================
// 28/12/2026 (lote 2). Três telas da janela do jogo, carregadas pelo wild_pokemon.js depois que a página aparece:
//   • Fichário de Kanto: 17 páginas de 9 espaços (151 espécies), no lugar da grade da Pokédex;
//   • Agenda: os 20 Pokémon de ontem, hoje e amanhã, e quais tipos cada área do site favorece (wild_agenda no servidor);
//   • Quem é esse Pokémon?: 1 desafio por dia. A resposta só chega depois que o desafio termina (wild_quiz / wild_quiz_guess).
// Também conta as cartas que a pessoa tem de cada Pokémon (só mostra; nunca dá prêmio por marcar carta).
// Não mexe no fichário de cartas do site. Usa window.wpCore, a ponte que o wild_pokemon.js expõe.
// ================================================================
(function () {
  'use strict';
  if (window.wpKanto || !window.wpCore) return;
  const C = window.wpCore, SP = C.species, esc = C.esc, ico = C.ico;
  const bySlug = {}; SP.forEach(m => { bySlug[m.s] = m; });
  const TYPES = { n: 'Normal', f: 'Fogo', w: 'Água', e: 'Elétrico', g: 'Planta', i: 'Gelo', l: 'Lutador', p: 'Veneno', t: 'Terra', v: 'Voador', y: 'Psíquico', b: 'Inseto', r: 'Pedra', h: 'Fantasma', d: 'Dragão' };
  // tipos de cada espécie, na ordem da Pokédex (= wild_species.types)
  const T = 'gp gp gp f f fv w w w b b bv bp bp bp nv nv nv n n nv nv p p e e t t p p pt p p pt n n f f n n pv pv gp gp gp bg bg bp bp t t n n w w l l f f w w wl y y y l l l gp gp gp wp wp rt rt rt f f wy wy e e nv nv nv w wi p p w wi hp hp hp rt y y w w e e gy gy t t l l n p p tr tr n g n w w w w w wy y bv iy e f b n w wv wi n n w e f n rw rw rw rw rv n iv ev fv d d dv y y'.split(' ');
  const typesOf = m => T[m.d - 1] || '';
  const typeText = t => t.split('').map(x => TYPES[x]).join(' e ');
  const got = m => !!C.catches()[m.s];
  const LS = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };

  const st = document.createElement('style');
  st.textContent = `
    .wk-bar { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 0 0 8px; }
    .wk-nav { width: 44px; height: 44px; border-radius: 999px; border: 1px solid var(--wp-bd); background: var(--wp-s1); color: var(--wp-tx); cursor: pointer; display: grid; place-items: center; }
    .wk-nav[disabled] { opacity: .35; cursor: default; }
    .wk-nav.wk-next svg { transform: rotate(180deg); }
    .wk-title { min-width: 168px; font-size: 13px; color: var(--wp-mu); line-height: 1.35; }
    .wk-title b { display: block; font: 700 17px 'Fraunces', Georgia, serif; color: var(--wp-tx); }
    .wk-page { position: relative; max-width: 430px; margin: 0 auto; padding: 14px; border-radius: 16px; border: 1px solid var(--wp-bd2); touch-action: pan-y;
      background: linear-gradient(90deg, color-mix(in srgb, var(--wp-tx) 9%, var(--wp-s2)) 0, var(--wp-s2) 14px, var(--wp-s2) 100%); }
    .wk-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .wk-page.wk-full { border: 2px solid var(--wp-gold); box-shadow: 0 0 0 4px color-mix(in srgb, var(--wp-gold) 18%, transparent), var(--wp-shadow); }
    .wk-seal { display: inline-flex; align-items: center; gap: 5px; margin: 10px 0 0; font-weight: 700; font-size: 13px; color: var(--wp-tx); }
    .wk-seal .wp-ico { color: var(--wp-gold); }
    .wk-left { margin: 10px 0 0; font-size: 13px; color: var(--wp-mu); }
    .wk-slot { position: relative; min-width: 0; padding: 16px 4px 7px; border-radius: 10px; border: 1px solid var(--wp-bd); background: var(--wp-bg); color: var(--wp-tx); font: inherit; text-align: center; cursor: pointer; }
    .wk-slot:hover, .wk-slot:focus-visible { border-color: var(--wp-acc); outline: none; }
    .wk-slot img { width: 100%; max-width: 84px; aspect-ratio: 1; object-fit: contain; display: block; margin: 0 auto; }
    .wk-slot .wp-foil { max-width: 84px; width: 100%; }
    .wk-slot.wk-miss { background: transparent; border-style: dashed; border-color: var(--wp-bd2); }
    .wk-slot.wk-miss img { filter: grayscale(1) contrast(.55); opacity: .3; }
    .wk-slot.wk-miss .wk-n { color: var(--wp-mu); font-weight: 500; }
    .wk-slot.wk-empty { cursor: default; min-height: 90px; display: grid; place-items: center; font-size: 11px; color: var(--wp-mu); }
    .wk-slot.wk-empty:hover { border-color: var(--wp-bd2); }
    .wk-no { position: absolute; top: 4px; left: 6px; font-size: 10.5px; font-weight: 600; color: var(--wp-mu); }
    .wk-n { display: block; margin-top: 3px; font-size: 11.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wk-sh { position: absolute; top: 3px; right: 5px; display: inline-flex; align-items: center; gap: 2px; font-size: 10px; font-weight: 700; color: #9a5cf0; }
    [data-theme="dark"] .wk-sh { color: #c39bff; }
    .wk-dots { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; margin: 10px auto 0; max-width: 430px; }
    .wk-dots button { width: 24px; height: 28px; border: 0; background: none; padding: 0; cursor: pointer; display: grid; place-items: center; }
    .wk-dots i { width: 14px; height: 9px; border-radius: 3px; background: var(--wp-s2); border: 1px solid var(--wp-bd2); }
    .wk-dots .wk-d-some i { background: color-mix(in srgb, var(--wp-ok) 45%, var(--wp-s2)); }
    .wk-dots .wk-d-full i { background: var(--wp-gold); border-color: var(--wp-gold); }
    .wk-dots .wk-d-cur i { outline: 2px solid var(--wp-tx); outline-offset: 2px; }
    @keyframes wk-r { from { transform: perspective(900px) rotateY(-32deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @keyframes wk-l { from { transform: perspective(900px) rotateY(32deg); opacity: .2; } to { transform: none; opacity: 1; } }
    .wk-turn-r { transform-origin: left center; animation: wk-r .28s ease-out; } .wk-turn-l { transform-origin: right center; animation: wk-l .28s ease-out; }
    @media (prefers-reduced-motion: reduce) { .wk-turn-r, .wk-turn-l { animation: none; } }
    .wk-seg { display: inline-flex; gap: 4px; padding: 4px; margin: 0 auto 10px; border-radius: 999px; border: 1px solid var(--wp-bd); background: var(--wp-s1); }
    .wk-seg button { min-height: 36px; padding: 0 16px; border: 0; border-radius: 999px; background: transparent; color: var(--wp-tx2); font: 600 13px 'DM Sans', system-ui, sans-serif; cursor: pointer; }
    .wk-seg button[aria-pressed="true"] { background: var(--wp-acc); color: #fff; }
    .wk-h { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 14px 0 6px; font-size: 14px; font-weight: 700; }
    .wk-h small { font-weight: 500; font-size: 12px; color: var(--wp-mu); }
    .wk-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; }
    .wk-list .wk-slot { padding-top: 10px; } .wk-list .wk-slot img { max-width: 60px; } .wk-list .wk-slot.wk-miss { background: var(--wp-bg); border-style: solid; border-color: var(--wp-bd); }
    .wk-list .wk-slot.wk-miss img { filter: none; opacity: .92; } .wk-list .wk-slot.wk-miss .wk-n { color: var(--wp-tx); font-weight: 700; }
    .wk-has { position: absolute; top: 4px; right: 4px; color: var(--wp-ok); display: grid; }
    .wk-here { position: absolute; top: 4px; left: 5px; color: var(--wp-acc); display: grid; }
    .wk-ty { display: block; font-size: 10.5px; color: var(--wp-mu); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wk-hab { display: grid; gap: 6px; text-align: left; }
    .wk-hab div { display: flex; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--wp-bd); background: var(--wp-s1); font-size: 13px; }
    .wk-hab .wk-on { border-color: var(--wp-acc); } .wk-hab span { color: var(--wp-tx2); text-align: right; }
    .wk-quiz { max-width: 440px; margin: 0 auto; }
    .wk-sil { width: min(230px, 62vw); aspect-ratio: 1; margin: 0 auto 10px; padding: 16px; border-radius: 18px; border: 1px solid var(--wp-bd); background: var(--wp-s1); display: grid; place-items: center; }
    .wk-sil svg, .wk-sil img { width: 100%; height: 100%; object-fit: contain; } .wk-sil path { fill: var(--wp-tx); }
    .wk-clues { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; text-align: left; font-size: 13.5px; line-height: 1.4; }
    .wk-clues li { padding: 9px 12px; border-radius: 10px; background: var(--wp-s1); border: 1px solid var(--wp-bd); } .wk-clues li.wk-lock { color: var(--wp-mu); border-style: dashed; background: none; }
    .wk-in { width: 100%; box-sizing: border-box; min-height: 46px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--wp-bd2); background: var(--wp-bg); color: var(--wp-tx); font: 500 16px 'DM Sans', system-ui, sans-serif; }
    .wk-in:focus { outline: 2px solid var(--wp-acc); outline-offset: 1px; }
    .wk-sug { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 8px 0; min-height: 44px; }
    .wk-sug button { min-height: 42px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--wp-bd2); background: var(--wp-s1); color: var(--wp-tx); font: 600 14px 'DM Sans', system-ui, sans-serif; cursor: pointer; }
    .wk-sug button:hover, .wk-sug button:focus-visible { border-color: var(--wp-acc); }
    .wk-sug button.wk-sure { background: var(--wp-acc); border-color: var(--wp-acc); color: #fff; }
    .wk-tries { font-size: 13px; color: var(--wp-mu); margin: 0 0 8px; }
    .wk-res { font: 700 20px 'Fraunces', Georgia, serif; margin: 4px 0 8px; } .wk-res:focus { outline: none; }
    .wk-info { display: flex; justify-content: center; gap: 6px; flex-wrap: wrap; font-size: 13px; color: var(--wp-tx2); margin: 6px 0; }
    .wk-set { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 44px; padding: 4px 12px; border-top: 1px solid var(--wp-bd); font-size: 13px; text-align: left; }
    .wk-set a { flex: none; }
  `;
  document.head.appendChild(st);

  // ── Agenda ──────────────────────────────────────────────────────
  // Guardada no aparelho só para a tela abrir rápido; o sorteio de quem tem conta é sempre do servidor.
  const KEY_AG = 'wp_agenda_v1';
  let ag = LS.get(KEY_AG, null), agAt = 0, agOff = false;
  const brDay = (add) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + (add || 0) * 864e5));
  const brNight = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(new Date())); return h >= 18 || h < 6; };
  async function loadAgenda() {
    if (agOff || !C.hasClient()) return null;
    if (ag && ag.today === brDay() && Date.now() - agAt < 10 * 60000) return ag;
    try {
      const { data, error } = await C.rpc('wild_agenda');
      if (error) { if (error.code === 'PGRST202') { agOff = true; ag = null; LS.set(KEY_AG, null); } return ag && ag.today === brDay() ? ag : null; }
      if (data && data.days) { ag = data; agAt = Date.now(); LS.set(KEY_AG, ag); }
    } catch (e) { /* sem rede: usa a guardada, se for de hoje */ }
    return ag && ag.today === brDay() ? ag : null;
  }
  const dayOf = iso => (ag && (ag.days || []).find(d => d.day === iso)) || null;
  function habitat() { return ag && (ag.habitats || []).find(h => h.area === C.area()); }
  function likes(m, h) { const t = typesOf(m); return !!(h && t.split('').some(x => h.types.includes(x))) || (brNight() && t.includes('h')); }
  // Visitante (sorteio só decorativo, no aparelho): usa os mesmos 20 do dia e o mesmo peso do habitat
  function pickGuest(rarity) {
    const d = dayOf(brDay()); if (!d) return null;
    const h = habitat(), pool = d.species.map(s => bySlug[s]).filter(m => m && m.r === rarity);
    const w = pool.map(m => likes(m, h) ? 2 : 1); let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x < 0) return pool[i]; }
    return pool[pool.length - 1] || null;
  }
  const dm = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;

  let agDay = 0;
  async function renderAgenda(panel) {
    if (!panel.innerHTML) { panel.innerHTML = '<div class="wp-bp-empty">Carregando…</div>'; agDay = 0; }
    const a = await loadAgenda();
    if (!panel.isConnected) return;
    if (!a) { panel.innerHTML = '<div class="wp-bp-empty">Não deu para abrir a Agenda agora. Tente de novo daqui a pouco.</div>'; return; }
    const iso = brDay(agDay), d = dayOf(iso), h = habitat(), today = agDay === 0;
    const list = d ? d.species.map(s => bySlug[s]).filter(Boolean) : [], own = list.filter(got).length;
    const cell = m => `<button type="button" class="wk-slot ${got(m) ? '' : 'wk-miss'}" data-sp="${m.s}" aria-label="${esc(m.n)}, ${typeText(typesOf(m))}${got(m) ? ', você já tem' : ''}${today && likes(m, h) ? ', aparece mais nesta área' : ''}">
        ${today && likes(m, h) ? `<span class="wk-here" title="Aparece mais nesta área">${ico('paw', 13)}</span>` : ''}${got(m) ? `<span class="wk-has" title="Você já tem">${ico('check', 15)}</span>` : ''}
        <img src="${C.spriteUrl(m.d)}" alt="" loading="lazy" decoding="async"><span class="wk-n">${esc(m.n)}</span><span class="wk-ty">${typeText(typesOf(m))}</span></button>`;
    const grp = (r, t) => { const l = list.filter(m => m.r === r); return `<div class="wk-h"><span>${t}</span><small>você tem ${l.filter(got).length} de ${l.length}</small></div><div class="wk-list">${l.map(cell).join('')}</div>`; };
    panel.innerHTML = `<div class="wk-seg" role="group" aria-label="Dia da Agenda">${[[-1, 'Ontem'], [0, 'Hoje'], [1, 'Amanhã']].map(([n, t]) => `<button type="button" data-d="${n}" aria-pressed="${n === agDay}">${t}</button>`).join('')}</div>
      <div class="wp-sub" style="margin-bottom:4px">${dm(iso)}: 20 Pokémon, iguais para todos. Você já tem ${own}. ${today ? 'Cada um volta em cerca de uma semana.' : agDay > 0 ? 'Começa à meia-noite.' : 'Eles voltam em cerca de uma semana.'}</div>
      ${today && C.lures().length ? `<div class="wk-info wk-lure">${ico('paw', 14)} Com os seus doces, também pode aparecer: ${C.lures().map(s => bySlug[s]).filter(Boolean).map(m => esc(m.n)).join(', ')}.</div>` : ''}
      <div data-agenda-extra></div>
      ${d ? grp('comum', 'Comuns') + grp('rara', 'Raros') + grp('especial', 'Especiais') : '<div class="wp-bp-empty">Esse dia ainda não está na Agenda.</div>'}
      <div class="wk-h"><span>Onde procurar</span><small>${brNight() ? 'de noite, Fantasma aparece mais' : 'das 18h às 6h, Fantasma aparece mais'}</small></div>
      <div class="wp-sub" style="margin-bottom:8px;text-align:left">Os 20 aparecem no site todo. Em cada área, os destes tipos têm o dobro de chance entre os de mesma raridade.</div>
      <div class="wk-hab">${(a.habitats || []).map(x => `<div class="${h && x.area === h.area ? 'wk-on' : ''}"><b>${esc(x.label)}${h && x.area === h.area ? ' (você está aqui)' : ''}</b><span>${x.types.split('').map(t => TYPES[t]).join(', ')}</span></div>`).join('')}</div>`;
    panel.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { agDay = Number(b.dataset.d); renderAgenda(panel); }));
    if (window.wpKanto.agendaExtra) window.wpKanto.agendaExtra(panel.querySelector('[data-agenda-extra]'), agDay);
  }

  // ── Fichário de Kanto ───────────────────────────────────────────
  const PER = 9, PAGES = Math.ceil(SP.length / PER), KEY_PG = 'wp_kanto_page_v1';
  let page = Math.min(PAGES - 1, Math.max(0, Number(LS.get(KEY_PG, 0)) || 0));
  const pageSp = p => SP.slice(p * PER, p * PER + PER);
  const missing = p => pageSp(p).filter(m => !got(m)).length;
  function slotHtml(m) {
    const c = C.catches()[m.s], sh = c ? (c.shiny || 0) : 0;
    const shTag = C.shiny().includes(m.s) && c ? `<span class="wk-sh" title="${sh ? 'Shiny capturado' : 'Existe shiny deste Pokémon'}" style="${sh ? '' : 'opacity:.45'}">${ico('sparkle', 11)}${m.d}S</span>` : '';
    return `<button type="button" class="wk-slot ${c ? 'wk-got' : 'wk-miss'}" data-sp="${m.s}" aria-label="Número ${m.d}, ${esc(m.n)}${c ? ', capturado' : ', falta capturar'}${sh ? ', com shiny' : ''}">
      <span class="wk-no">${m.d}</span>${shTag}${window.wpKanto.badge ? window.wpKanto.badge(m) : ''}
      <img src="${C.spriteUrl(m.d)}" alt="" loading="lazy" decoding="async"><span class="wk-n">${esc(m.n)}</span></button>`;
  }
  function renderBinder(panel, turn, keepFocus) {
    const list = pageSp(page), left = missing(page), full = left === 0;
    let cells = list.map(slotHtml).join('');
    for (let i = list.length; i < PER; i++) cells += '<div class="wk-slot wk-miss wk-empty" aria-hidden="true">livre</div>';
    panel.innerHTML = `<div class="wk-bar">
        <button type="button" class="wk-nav wk-prev" aria-label="Página anterior" ${page === 0 ? 'disabled' : ''}>${ico('back', 20)}</button>
        <div class="wk-title" role="status"><b>Página ${page + 1} de ${PAGES}</b>nº ${list[0].d} a ${list[list.length - 1].d}</div>
        <button type="button" class="wk-nav wk-next" aria-label="Próxima página" ${page === PAGES - 1 ? 'disabled' : ''}>${ico('back', 20)}</button>
      </div>
      <div class="wk-page ${full ? 'wk-full' : ''} ${turn ? 'wk-turn-' + turn : ''}"><div class="wk-grid">${cells}</div>
        ${full ? `<div class="wk-seal">${ico('star', 15)} Página completa</div>` : `<div class="wk-left">${left === 1 ? 'Falta 1' : 'Faltam ' + left} nesta página</div>`}</div>
      <div class="wk-dots" role="group" aria-label="Ir para a página">${Array.from({ length: PAGES }, (_, i) => { const f = missing(i), n = pageSp(i).length; return `<button type="button" data-p="${i}" class="${f === 0 ? 'wk-d-full' : f < n ? 'wk-d-some' : ''} ${i === page ? 'wk-d-cur' : ''}" aria-label="Página ${i + 1}, ${f === 0 ? 'completa' : 'faltam ' + f}" ${i === page ? 'aria-current="page"' : ''}><i></i></button>`; }).join('')}</div>`;
    const goTo = (p, focus) => { if (p < 0 || p >= PAGES || p === page) return; const dir = p > page ? 'r' : 'l'; page = p; LS.set(KEY_PG, p); renderBinder(panel, dir, focus); };
    panel._wkGo = goTo;
    panel.querySelector('.wk-prev').addEventListener('click', () => goTo(page - 1, '.wk-prev'));
    panel.querySelector('.wk-next').addEventListener('click', () => goTo(page + 1, '.wk-next'));
    panel.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => goTo(Number(b.dataset.p), `[data-p="${b.dataset.p}"]`)));
    const pg = panel.querySelector('.wk-page'); let x0 = null, y0 = 0;
    pg.addEventListener('touchstart', e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
    pg.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) goTo(page + (dx < 0 ? 1 : -1)); }, { passive: true });
    if (keepFocus) { let f = panel.querySelector(keepFocus); if (f && f.disabled) f = panel.querySelector('.wk-nav:not([disabled])'); if (f) f.focus({ preventScroll: true }); }
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target && e.target.matches && e.target.matches('input, select, textarea'))) return;
    const panel = document.querySelector('.wp-modal-backdrop .wp-panel-dex');
    if (!panel || !panel._wkGo || panel.offsetParent === null || panel.querySelector('.wp-sp-card')) return;
    e.preventDefault(); e.stopPropagation();
    panel._wkGo(page + (e.key === 'ArrowRight' ? 1 : -1), e.target && e.target.closest && e.target.closest('.wk-nav') ? (e.key === 'ArrowRight' ? '.wk-next' : '.wk-prev') : null);
  }, true);

  // ── Cartas que a pessoa tem de cada Pokémon ─────────────────────
  const canCount = () => !!C.uid() && typeof getOwnedSlotsFlat === 'function' && typeof speciesFromCardName === 'function';
  const setsReady = () => typeof _lazySetsLoaded === 'undefined' || _lazySetsLoaded;
  function loadSets() {
    if (setsReady() || typeof loadLazySets !== 'function') return Promise.resolve();
    return new Promise(ok => { const end = () => { clearTimeout(t); document.removeEventListener('lazy-sets-loaded', end); ok(); }; const t = setTimeout(end, 20000); document.addEventListener('lazy-sets-loaded', end); loadLazySets(); });
  }
  function cardDexes(card) { // o nome manda (vale para cartas com dois Pokémon); o número da carta é a reserva
    const f = [];
    String(card.name || '').split(/\s+(?:&|e)\s+/).forEach(p => {
      const sp = speciesFromCardName(p.replace(/\s*\([^)]*\)/g, '').replace(/-(GX|EX|VMAX|VSTAR|V)\b/g, '').replace(/\s+(GOLD|LV\.X|G)$/, '').replace(/\s+(da|de|do)\s+.*$/, '').trim());
      if (sp && !f.includes(sp.dex)) f.push(sp.dex);
    });
    if (!f.length) { const m = SP.find(x => x.d === Number(card.dex)); if (m && String(card.name).includes(m.n.replace(/[♀♂]/g, ''))) f.push(m.d); }
    return f;
  }
  let cc = null;
  function owned() { // Map(número → { total, sets: Map(coleção → qtd) })
    if (cc && cc.uid === C.uid() && Date.now() - cc.at < 15000) return cc.map;
    const map = new Map();
    try {
      getOwnedSlotsFlat().forEach(s => cardDexes(s.c).forEach(d => {
        if (d < 1 || d > 151) return;
        if (!map.has(d)) map.set(d, { total: 0, sets: new Map() });
        const o = map.get(d); o.total += s.qty; o.sets.set(s.sid, (o.sets.get(s.sid) || 0) + s.qty);
      }));
    } catch (e) { return new Map(); }
    if (map.size) cc = { at: Date.now(), uid: C.uid(), map };
    return map;
  }
  const nCards = n => n === 1 ? '1 carta' : `${n} cartas`;
  // linha do aviso de captura: só com a contagem pronta na hora; senão, só o link
  function cardsLine(m) {
    const o = canCount() && setsReady() ? owned().get(m.d) : null;
    return o ? `Você tem ${nCards(o.total)} de ${esc(m.n)}. ${C.cardsLink(m, 'Ver cartas')}` : C.cardsLink(m, `Ver cartas de ${esc(m.n)}`);
  }
  const setLabel = sid => { const s = typeof SET_CATALOG !== 'undefined' && (SET_CATALOG.find(x => x.id === sid) || SET_CATALOG.find(x => x.id === String(sid).replace(/(jp|cn)$/, ''))); return s ? s.label.split('—').pop().trim() : sid; };

  // Parte do detalhe da espécie que depende da Agenda e das cartas (o cartão em si é do wild_pokemon.js)
  async function speciesExtra(box, m) {
    const cards = box.querySelector('.wp-sp-cards'), info = box.querySelector('.wp-sp-info');
    if (info) info.innerHTML = `<div class="wk-info">Tipo ${typeText(typesOf(m))}</div>`;
    loadAgenda().then(a => {
      if (!a || !info || !info.isConnected) return;
      const d = [0, 1, -1].find(n => { const x = dayOf(brDay(n)); return x && x.species.includes(m.s); });
      if (d !== undefined && d >= 0) info.insertAdjacentHTML('beforeend', `<div class="wk-info">${ico('paw', 14)} Está na Agenda de ${d === 0 ? 'hoje' : 'amanhã'}</div>`);
      if (window.wpKanto.speciesMore) window.wpKanto.speciesMore(info, m);
    });
    if (!cards || !got(m) || !canCount()) return;
    await loadSets(); if (!cards.isConnected) return;
    const o = owned().get(m.d); if (!o) return;
    const sets = [...o.sets].sort((a, b) => b[1] - a[1]);
    cards.innerHTML = `<div class="wk-info"><b>Você tem ${nCards(o.total)} de ${esc(m.n)}</b></div>${C.cardsLink(m, 'Ver todas as cartas')}` + sets.slice(0, 5).map(([sid, n]) =>
      `<div class="wk-set"><span>${esc(setLabel(sid))}<br><small>${nCards(n)}</small></span><a class="wp-cards-link" data-cards="${m.s}" href="fichario-novo.html?${new URLSearchParams({ abrir: String(sid).replace(/(jp|cn)$/, ''), busca: m.n.replace(/[♀♂]/g, '').trim() })}">Ver na coleção</a></div>`).join('') + (sets.length > 5 ? `<div class="wp-sub">e em mais ${sets.length - 5} coleções</div>` : '');
  }

  // ── Quem é esse Pokémon? ────────────────────────────────────────
  let qz = null;
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const names = [...SP].sort((a, b) => a.n.localeCompare(b.n, 'pt-BR'));
  function shareText(q) { return `Quem é esse Pokémon? MyDeck, ${dm(q.day)}: ${q.solved ? `acertei na ${q.tries}ª de ${q.max} tentativas` : `não foi dessa vez (${q.max} tentativas)`}. Tente você também: ${location.origin}/`; }
  async function renderQuiz(panel) {
    if (!C.uid()) { panel.innerHTML = '<div class="wp-bp-empty">O desafio do dia precisa de uma conta: entre para jogar e ganhar pokébolas.</div>'; return; }
    if (!qz || qz.day !== brDay()) {
      panel.innerHTML = '<div class="wp-bp-empty">Carregando…</div>';
      const { data, error } = await C.rpc('wild_quiz').catch(() => ({ error: {} }));
      if (!panel.isConnected) return;
      if (error || !data) { qz = null; panel.innerHTML = '<div class="wp-bp-empty">Não deu para abrir o desafio agora. Tente de novo daqui a pouco.</div>'; return; }
      qz = data;
    }
    const q = qz, m = q.answer && bySlug[q.answer.slug], left = q.max - q.tries, w = q.week || {};
    panel.innerHTML = `<div class="wk-quiz">
      <div class="wk-res" tabindex="-1">${q.done ? (q.solved ? `É ${esc(m.n)}! Você acertou na ${q.tries}ª.` : `Era ${esc(m.n)}. Amanhã tem outro.`) : 'Quem é esse Pokémon?'}</div>
      <div class="wk-sil">${q.done && m ? `<img src="${C.spriteUrl(m.d)}" alt="${esc(m.n)}">` : `<svg viewBox="0 0 160 160" role="img" aria-label="Silhueta de um Pokémon"><path fill-rule="evenodd" d="${String(q.silhouette || '').replace(/[^0-9MLlz\s\-]/g, '')}"/></svg>`}</div>
      ${q.done ? '' : `<p class="wk-tries">${left === 1 ? 'Última tentativa' : `${left} tentativas`}${q.guesses.length ? `. Não é ${q.guesses.map(s => esc((bySlug[s] || {}).n || s)).join(' nem ')}` : ''}.</p>
        <label class="wp-sub" for="wk-in" style="display:block;margin:0 0 4px">Escreva o nome e toque nele</label>
        <input id="wk-in" class="wk-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Nome do Pokémon" maxlength="24"><div class="wk-sug" role="group" aria-label="Sugestões"></div>`}
      <ul class="wk-clues">${[0, 1, 2].map(i => q.clues[i] ? `<li>${esc(q.clues[i])}</li>` : `<li class="wk-lock">Pista ${i + 1}: abre se você errar</li>`).join('')}</ul>
      ${q.done ? `<div class="wp-bp-actions"><button type="button" class="wp-bp-btn wk-share">Compartilhar resultado</button></div><div>${m ? C.cardsLink(m) : ''}</div>` : ''}
      <div class="wp-sub">${w.paid ? 'Você já ganhou a Ultra Ball desta semana.' : `Acertos na semana: ${Math.min(w.hits || 0, w.need)} de ${w.need}. Com ${w.need}, você ganha 1 Ultra Ball.`}<br>De primeira: 1 Great Ball. Na 2ª ou na 3ª: 1 Poké Ball.</div></div>`;
    if (q.done) {
      panel.querySelector('.wk-share').addEventListener('click', async () => {
        const text = shareText(q);
        try { if (navigator.share && C.touch()) { await navigator.share({ text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
        try { await navigator.clipboard.writeText(text); C.toast('check', 'Resultado copiado. É só colar onde quiser; ele não conta a resposta.', true); }
        catch (e) { C.toast('alert', esc(text), true); }
      });
      return;
    }
    const inp = panel.querySelector('.wk-in'), sug = panel.querySelector('.wk-sug'); let busy = false;
    const fill = () => {
      const v = norm(inp.value);
      const hits = v ? names.filter(x => !q.guesses.includes(x.s) && norm(x.n).includes(v)).sort((a, b) => (norm(a.n).startsWith(v) ? 0 : 1) - (norm(b.n).startsWith(v) ? 0 : 1)).slice(0, 6) : [];
      sug.innerHTML = hits.map(x => `<button type="button" data-g="${x.s}">${esc(x.n)}</button>`).join('') || (v ? '<span class="wp-sub">Nenhum Pokémon de Kanto com esse nome.</span>' : '');
    };
    inp.addEventListener('input', fill);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = sug.querySelector('button'); if (b) { e.preventDefault(); if (sug.querySelectorAll('button').length === 1) b.click(); else b.focus(); } } });
    sug.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || busy) return;
      if (!b.classList.contains('wk-sure')) { // um toque escolhe, outro confirma: evita gastar tentativa sem querer
        fill(); const n = sug.querySelector(`[data-g="${b.dataset.g}"]`); if (n) { n.classList.add('wk-sure'); n.textContent = `Responder ${bySlug[b.dataset.g].n}`; n.focus(); } return;
      }
      busy = true; sug.querySelectorAll('button').forEach(x => { x.disabled = true; });
      const { data, error } = await C.rpc('wild_quiz_guess', { p_day: q.day, p_slug: b.dataset.g }).catch(() => ({ error: { message: 'Sem conexão agora. Sua tentativa não foi gasta se o desafio não mudou.' } }));
      if (error || !data) { C.toast('alert', esc((error && error.message) || 'Não deu para responder agora.'), false); qz = null; renderQuiz(panel); return; }
      qz = data;
      if (data.balls) C.setBalls(data.balls);
      const g = data.gained || {}, win = C.rewardText(g);
      if (data.correct) C.toast('gift', `Acertou! ${win}.${g.ultraball ? ' Foram 5 acertos na semana!' : ''}`, true);
      else if (!data.done) C.toast('paw', `Não é ${esc(bySlug[b.dataset.g].n)}. Abriu mais uma pista.`, false);
      await renderQuiz(panel);
      const f = panel.querySelector(data.done ? '.wk-res' : '.wk-in'); if (f) f.focus({ preventScroll: true });
    });
  }

  window.wpKanto = {
    renderBinder: p => renderBinder(p), renderAgenda, renderQuiz, speciesExtra, cardsLine, pickGuest, loadAgenda, typesOf, typeText, brDay, dayOf, bySlug, dm,
    goToSpecies(slug) { const m = bySlug[slug]; if (m) { page = Math.floor((m.d - 1) / PER); LS.set(KEY_PG, page); } },
    available: async () => !!(await loadAgenda()),
  };
  C.ready();
})();
