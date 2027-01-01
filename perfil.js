// ════════════════════════════════════════════════════════════════════════════════════
// PERFIL — 17/12/2026
// Abre ao clicar no seu nome no topo (#user-chip). Mostra um resumo de tudo do site (nível,
// conquistas, coleção, fichários, decks, sleeves, minigame), deixa editar nome/avatar/bio/estado,
// escolher o que fica público (link secreto #perfil/<token>) e reúne as opções da conta.
// Dados: RPCs profile_me / profile_save / profile_new_link / profile_public (sql/perfil_17dez2026.sql).
// Todo texto vindo do banco passa por esc() antes de virar HTML.
// ════════════════════════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
  const SHOW_OPTS = [
    ['nivel', 'Nível, XP e posição no ranking'],
    ['conquistas', 'Conquistas'],
    ['colecao', 'Coleções e fichários de cartas (dá para abrir e ver as cartas)'],
    ['sleeves', 'Sleeves: séries e fichários (dá para abrir e ver)'],
    ['moedas', 'Moedas: quantas tem e séries completas'],
    ['decks', 'Decks (dá para abrir e ver as cartas)'],
    ['minigame', 'Pokémon capturados e batalhas'],
    ['membro', 'Data em que entrou no MyDeck'],
    ['estado', 'Estado (UF)'],
    ['bio', 'Bio'],
    ['dias', 'Dias ativos e comentários no feed'],
  ];
  const DEFAULT_SHOW = { nivel: true, conquistas: true, colecao: true, sleeves: true, moedas: true, decks: true, minigame: true, membro: true, estado: false, bio: true, dias: true };
  const TOKEN_RE = /^[A-Za-z0-9_-]{20,40}$/;
  const NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ0-9 ._#-]{3,30}$/;

  let st = null;          // dados de profile_me
  let busy = false;
  let saveT = null;

  const E = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const ico = (n, sz) => (typeof MD_ICO === 'function' ? MD_ICO(n, { size: sz || 18 }) : '');
  const n0 = (v) => Number(v || 0).toLocaleString('pt-BR');
  const say = (m, t) => (typeof toast === 'function' ? toast(m, t || 'success') : alert(m));
  const myUid = () => (typeof uid === 'function' ? uid() : null);
  const root = () => document.getElementById('perfil-root');
  const sprite = (dex) => `assets/wild/${Number(dex)}.webp`;
  const fmtMes = (iso) => { try { return new Date(iso).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); } catch (e) { return ''; } };
  const tokenFromHash = () => { const m = (location.hash || '').match(/^#perfil\/([A-Za-z0-9_-]{20,40})$/); return m ? m[1] : null; };
  const publicUrl = (tok) => location.origin + location.pathname + '#perfil/' + tok;
  const titleFor = (lvl) => (typeof xpTitleForLevel === 'function' ? xpTitleForLevel(lvl) : 'Treinador');
  const xpInfo = (lvl, xp) => (typeof xpProgressInfo === 'function' ? xpProgressInfo(lvl, xp) : { pct: 0, next: 0 });
  const errMsg = (e) => (e && (e.message || e.details)) || 'Não deu certo agora. Tente de novo.';

  function avatarHtml(d, cls) {
    if (d.avatar_dex) return `<img class="${cls}" src="${sprite(d.avatar_dex)}" alt="">`;
    const ch = String(d.nome || '?').trim().charAt(0).toUpperCase();
    return `<span class="${cls} pf-ini">${E(ch)}</span>`;
  }

  // ── progresso das coleções (mesmos dados de cartas e a mesma regra de vagas do Dashboard) ──
  const cardIdx = {};
  function cardsOf(sid) {
    try { return (typeof SET_CARDS_MAP !== 'undefined' && SET_CARDS_MAP[sid]) ? (SET_CARDS_MAP[sid]() || []) : []; } catch (e) { return []; }
  }
  function cardIn(sid, n) {
    let m = cardIdx[sid];
    if (!m || m._len !== cardsOf(sid).length) { m = {}; const cs = cardsOf(sid); cs.forEach(c => { m[String(c.n)] = c; }); m._len = cs.length; cardIdx[sid] = m; }
    return m[String(n)] || null;
  }
  function versOf(c, sid) { try { return (getSlots(c, sid) || []).map(x => x.ver); } catch (e) { return []; } }
  function setInfo(id) {
    const lang = (id.match(/-([a-z]{2})$/) || [])[1] || '';
    const base = lang ? id.slice(0, -3) : id;
    const cat = (typeof SET_CATALOG !== 'undefined' && SET_CATALOG.find(x => x.id === base)) || (window.LEGACY_SETS || []).find(x => x.id === base) || null;
    const meta = (typeof SET_META !== 'undefined' && SET_META[base]) || null;
    const label = (cat && cat.label) || (meta && String(meta.label).replace(/^\S+\s/, '')) || base.toUpperCase();
    return { base, lang, label: label + (lang ? ' · ' + lang.toUpperCase() : ''), emoji: (cat && cat.emoji) || '', cor: (cat && cat.color) || (meta && meta.color) || '' };
  }
  function prog(tot, col) { return { tot, col, pct: tot ? Math.floor(col / tot * 100) : null, done: !!tot && col >= tot }; }
  const byProg = (a, b) => (b.done - a.done) || ((b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct)) || String(a.nome).localeCompare(String(b.nome), 'pt-BR');

  // ícones iguais aos das páginas: imagem da coleção, sprite do Pokémon do fichário, ícone da série
  const ERAS = ['Mega Evolução', 'Escarlate e Violeta', 'Espada e Escudo', 'Sol e Lua', 'X e Y', 'Preto e Branco', 'HeartGold e SoulSilver', 'Platina', 'Diamante e Pérola', 'Ex', 'e-Card', 'Neo', 'Clássica'];
  const plain = (s) => String(s || '').replace(/^[^\wÀ-ú(]+/, '').trim() || String(s || '').trim();
  const sprImg = (d) => `<img class="pf-spr" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${d <= 151 ? 'assets/wild/' + d + '.webp' : 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork/' + d + '.png'}">`;
  function setIcoHtml(base) {
    const ok = base === 'cel30' || (typeof LMT_CODES !== 'undefined' && LMT_CODES[base]);
    return ok ? `<img class="pf-setimg" alt="" loading="lazy" decoding="async" src="site-imagens/colecoes/${E(base)}.png">` : ico('layers', 22);
  }
  function domDex(cartas) {
    const cnt = {}; let pk = 0;
    (cartas || []).forEach(x => { const c = cardIn(x.set, x.n); if (c && c.dex) { pk++; cnt[c.dex] = (cnt[c.dex] || 0) + 1; } });
    let best = null, bc = 0; Object.keys(cnt).forEach(k => { if (cnt[k] > bc) { bc = cnt[k]; best = Number(k); } });
    return pk > 0 && bc > pk / 2 ? best : null;
  }
  function cbIcoHtml(b) {
    if (Number(b.dex) > 0) return sprImg(Number(b.dex));
    if (b.fav) return ico('star', 22);
    if (b.tipo === 'artist') return ico('palette', 22);
    if (b.tipo === 'pokemon') return ico('pokeball', 22);
    if (b.tipo === 'masterdex' || b.tipo === 'formasdex') return ico('pokedex', 22);
    if (b.tipo === 'preset') return ico('crown', 22);
    const d = domDex(b.cartas); return d ? sprImg(d) : ico('book', 22);
  }
  const seriesIco = (x) => ico(ERAS.indexOf(x.nome) >= 0 ? 'calendar' : x.cat === 'Torneio ou evento' ? 'trophy' : 'sparkles', 22);

  function listas(d) {
    const L = d.listas || {}, R = {};
    if (L.colecoes) R.colecoes = Object.keys(L.colecoes).map(id => {
      const inf = setInfo(id), has = new Set(L.colecoes[id] || []), cards = cardsOf(inf.base);
      let tot = 0, col = 0;
      cards.forEach(c => versOf(c, inf.base).forEach(v => { tot++; if (has.has(c.n + ':' + v)) col++; }));
      return Object.assign({ kind: 'set', ref: id, nome: plain(inf.label), ico: setIcoHtml(inf.base), marcadas: has.size }, prog(tot, col));
    }).sort(byProg);
    if (L.ficharios) R.ficharios = L.ficharios.map(b => {
      const t = b.tipo || 'manual', base = { kind: 'cb', ref: b.id, nome: plain(b.nome), ico: cbIcoHtml(Object.assign({}, b, { tipo: t })), cor: b.cor, cor2: b.cor2, fav: b.fav, tipo: t };
      // 23/12/2026: Pokédex conta sobre todas as espécies da faixa (espaços sem carta escolhida também faltam)
      if (t === 'masterdex' || t === 'formasdex') { const tot = Math.max(Number(b.dex_total) || 0, (b.cartas || []).length); return Object.assign(base, { tag: 'Pokédex', marcadas: b.dex_tem, unid: t === 'formasdex' ? 'formas' : 'espécies' }, prog(tot, Math.min(b.dex_tem || 0, tot))); }
      if (t === 'pokemon') return Object.assign(base, { tag: 'Pokémon', marcadas: (b.tem || []).length }, prog(0, 0));
      const has = new Set(b.tem || []), hasArr = b.tem || [];
      let tot = 0, col = 0;
      (b.cartas || []).forEach(x => {
        const c = cardIn(x.set, x.n), vs = c ? versOf(c, x.set) : [];
        if (vs.length) vs.forEach(v => { tot++; if (has.has(x.set + ':' + x.n + ':' + v)) col++; });
        else { tot++; const pre = x.set + ':' + x.n + ':'; if (hasArr.some(k => k.indexOf(pre) === 0)) col++; }
      });
      return Object.assign(base, { marcadas: has.size }, prog(tot, col));
    }).sort((a, b) => (b.done - a.done) || (b.fav - a.fav) || byProg(a, b));
    if (L.decks) R.decks = L.decks.map(x => ({ kind: 'deck', ref: x.id, nome: plain(x.nome), ico: ico('box', 22), formato: x.formato, total: x.total }));
    if (L.series) R.series = L.series.map(x => Object.assign({ kind: 'series', ref: x.nome, nome: plain(x.nome), ico: seriesIco(x) }, prog(x.total, x.tem))).sort(byProg);
    if (L.ficharios_sleeves) R.fsleeves = L.ficharios_sleeves.map(x => Object.assign({ kind: 'sb', ref: x.id, nome: plain(x.nome), ico: ico(x.fav ? 'star' : 'book', 22), cor: x.cor, cor2: x.cor2, fav: x.fav }, prog(x.total, x.tem))).sort((a, b) => (b.done - a.done) || (b.fav - a.fav) || byProg(a, b));
    return R;
  }

  // ── quadros do resumo (ordem pedida: coleções, fichários, decks, séries, sleeves personalizados, cartas, valor, demais) ──
  function tiles(d, own, R) {
    const t = [];
    const go = (k) => ` role="button" tabindex="0" data-go="${k}"`;
    const doneTile = (k, ic, list, lblDone, lblTot) => {
      const done = list.filter(x => x.done).length;
      t.push(`<div class="pf-tile pf-tile-done"${go(k)}><span class="pf-ti">${ico(ic)}</span><b>${n0(done)}<em> ${done === 1 ? lblDone[0] : lblDone[1]}</em></b><span>${lblTot(list.length)}</span>${list.length ? `<div class="pf-mini"><i style="width:${list.length ? Math.round(done / list.length * 100) : 0}%"></i></div>` : ''}</div>`);
    };
    if (R.colecoes) doneTile('s-colecoes', 'layers', R.colecoes, ['completa', 'completas'], n => `de ${n0(n)} coleç${n === 1 ? 'ão' : 'ões'}`);
    if (R.ficharios) doneTile('s-ficharios', 'book', R.ficharios, ['completo', 'completos'], n => `de ${n0(n)} personalizado${n === 1 ? '' : 's'}`);
    if (R.decks) {
      const std = R.decks.filter(x => x.formato !== 'expanded').length;
      t.push(`<div class="pf-tile"${go('s-decks')}><span class="pf-ti">${ico('box')}</span><b>${n0(R.decks.length)}</b><span>deck${R.decks.length === 1 ? '' : 's'}</span><small>${R.decks.length ? `${n0(std)} Standard · ${n0(R.decks.length - std)} Expanded` : 'nenhum deck ainda'}</small></div>`);
    }
    if (R.series) doneTile('s-series', 'folder', R.series, ['completa', 'completas'], n => `de ${n0(n)} série${n === 1 ? '' : 's'} de sleeves`);
    if (R.fsleeves) doneTile('s-fsleeves', 'folder', R.fsleeves, ['completo', 'completos'], n => `de ${n0(n)} fichário${n === 1 ? '' : 's'} de sleeves`);
    if (d.cartas_unicas != null) t.push(`<div class="pf-tile"${own ? go('fich') : ''}><span class="pf-ti">${ico('layers')}</span><b>${n0(d.cartas_unicas)}</b><span>cartas diferentes</span><small>${n0(d.cartas_total)} no total</small></div>`);
    // 19/12/2026: moedas no lugar do valor estimado
    if (d.moedas_unicas != null) t.push(`<div class="pf-tile"${own ? go('moedas') : ''}><span class="pf-ti">${ico('moeda')}</span><b>${n0(d.moedas_unicas)}</b><span>moeda${d.moedas_unicas == 1 ? '' : 's'} diferente${d.moedas_unicas == 1 ? '' : 's'}</span><small>${d.moedas_unicas ? `${n0(d.moedas_total)} no total · ${n0(d.moedas_series)} série${d.moedas_series == 1 ? '' : 's'} completa${d.moedas_series == 1 ? '' : 's'}` : 'nenhuma moeda ainda'}</small></div>`);
    if (d.vitorias != null) {
      const tot = (d.vitorias || 0) + (d.derrotas || 0);
      t.push(`<div class="pf-tile"${own ? go('wild') : ''}><span class="pf-ti">${ico('bolt')}</span><b>${n0(d.vitorias)}<em> V</em> · ${n0(d.derrotas)}<em> D</em></b><span>batalhas</span><small>${tot ? Math.round(d.vitorias / tot * 100) + '% de vitórias' : 'nenhuma batalha ainda'}</small></div>`);
    }
    if (d.ilhas_pontos != null) t.push(`<div class="pf-tile"${own ? go('ilhas') : ''}><span class="pf-ti">${ico('map')}</span><b>${n0(d.ilhas_pontos)}</b><span>pontos nas Ilhas</span></div>`);
    if (d.conq_feitas != null) t.push(`<div class="pf-tile"${own ? go('dash') : ''}><span class="pf-ti">${ico('trophy')}</span><b>${n0(d.conq_feitas)}<em>/${n0(d.conq_total)}</em></b><span>conquistas</span></div>`);
    if (d.dias_ativos != null) t.push(`<div class="pf-tile"><span class="pf-ti">${ico('calendar')}</span><b>${n0(d.dias_ativos)}</b><span>dias ativos</span><small>${n0(d.comentarios)} comentário${d.comentarios == 1 ? '' : 's'} no feed</small></div>`);
    return t.join('');
  }

  // ── seções com cada coleção, fichário, deck e série (clicáveis) ──
  const SHOW_MAX = 12;
  const openAll = {};
  // 31/12/2026: cada item pode ser público (aparece no perfil) ou privado (só o dono vê)
  const VIS_CAT = { set: 'colecao', cb: 'colecao', deck: 'decks', series: 'sleeves', sb: 'sleeves' };
  const visKey = (x) => x.kind + ':' + x.ref;
  function visHtml(x) {
    const cat = VIS_CAT[x.kind]; if (!cat || !st) return '';
    const secOff = (Object.assign({}, DEFAULT_SHOW, st.show || {}))[cat] === false;
    const priv = (st.hidden || []).indexOf(visKey(x)) >= 0;
    if (secOff) return `<button type="button" class="pf-vis is-priv is-sec" data-act="priv" title="Essa seção inteira está oculta em Privacidade">${ico('lock', 13)}<span>Seção oculta no perfil</span></button>`;
    return `<button type="button" class="pf-vis${priv ? ' is-priv' : ''}" data-vis="${E(visKey(x))}" aria-pressed="${priv}" title="${priv ? 'Só você vê. Toque para mostrar no perfil.' : 'Aparece no seu perfil. Toque para deixar privado.'}">${ico(priv ? 'lock' : 'globe', 13)}<span>${priv ? 'Privado' : 'Público'}</span></button>`;
  }
  function itemHtml(x, own) {
    if (own && VIS_CAT[x.kind]) {
      const priv = st && (st.hidden || []).indexOf(visKey(x)) >= 0;
      return `<div class="pf-itw${priv ? ' is-priv' : ''}">${itemHtml(x, false)}${visHtml(x)}</div>`;
    }
    const hex = (c) => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '';
    const c1 = hex(x.cor), c2 = hex(x.cor2) || c1;
    const style = c1 || c2 ? ` style="${c1 ? '--pf-c1:' + c1 + ';' : ''}${c2 ? '--pf-c2:' + c2 : ''}"` : '';
    let sub, bar = '', pc = '';
    if (x.kind === 'deck') sub = `${n0(x.total)} carta${x.total == 1 ? '' : 's'} · ${x.formato === 'expanded' ? 'Expanded' : 'Standard'}`;
    else if (x.tot) { sub = `${n0(x.col)}/${n0(x.tot)}${x.unid ? ' ' + x.unid : ''}`; pc = `<span class="pf-pc${x.pct ? '' : ' z'}">${x.pct}%</span>`; bar = `<div class="pf-bar"><i style="width:${Math.min(100, x.pct)}%"></i></div>`; }
    else sub = `${n0(x.marcadas || 0)} marcada${x.marcadas == 1 ? '' : 's'}`;
    const badge = x.done ? `<span class="pf-done">${ico('check', 12)} ${x.kind === 'cb' || x.kind === 'sb' ? 'Completo' : 'Completa'}</span>` : '';
    const cls = `pf-it${x.done ? ' is-done' : ''}${c1 || c2 ? ' has-c' : ''}`;
    const inner = `<span class="pf-it-ico">${x.ico || ''}</span><span class="pf-it-tx"><b>${E(x.nome)}</b><small>${sub}</small>${badge}</span>${pc}${bar}`;
    if (x.noOpen) return `<div class="${cls} pf-it-off" title="Esse tipo de fichário só pode ser visto pelo dono"${style}>${inner}</div>`;
    return `<button type="button" class="${cls}" data-open="${x.kind}" data-ref="${E(x.ref)}"${style}>${inner}</button>`;
  }
  function sectionHtml(id, ic, title, list, emptyMsg, own) {
    if (!list) return '';
    const all = openAll[id] || list.length <= SHOW_MAX;
    const items = (all ? list : list.slice(0, SHOW_MAX)).map(x => itemHtml(x, own)).join('');
    return `<section class="pf-sect" id="pf-${id}"><h3 class="pf-sec">${ico(ic, 16)} ${title} <span class="pf-cnt">${n0(list.length)}</span></h3>
      ${list.length ? `<div class="pf-items">${items}</div>${all ? '' : `<button type="button" class="pf-btn pf-more" data-more="${id}">Ver tod${id === 's-decks' || id === 's-ficharios' || id === 's-fsleeves' ? 'os' : 'as'} (${n0(list.length)})</button>`}` : `<p class="pf-empty">${emptyMsg}</p>`}
    </section>`;
  }
  function sectionsHtml(R, own) {
    return sectionHtml('s-colecoes', 'layers', 'Coleções', R.colecoes, own ? 'Você ainda não marcou cartas em nenhuma coleção.' : 'Nenhuma coleção ainda.', own)
      + sectionHtml('s-ficharios', 'book', 'Fichários personalizados', R.ficharios, own ? 'Nenhum fichário personalizado ainda.' : 'Nenhum fichário ainda.', own)
      + sectionHtml('s-decks', 'box', 'Decks', R.decks, own ? 'Nenhum deck salvo ainda.' : 'Nenhum deck ainda.', own)
      + sectionHtml('s-series', 'folder', 'Séries de sleeves', R.series, own ? 'Você ainda não marcou sleeves em nenhuma série.' : 'Nenhuma série ainda.', own)
      + sectionHtml('s-fsleeves', 'folder', 'Fichários de sleeves', R.fsleeves, own ? 'Nenhum fichário de sleeves ainda.' : 'Nenhum fichário de sleeves ainda.', own);
  }

  // conquistas agrupadas pelo que existe hoje no site (leilão e loja estão parados: só aparecem se já desbloqueadas)
  const ACH_GROUPS = [
    { id: 'colecao', t: 'Coleção', ic: 'layers', cats: ['geral'] },
    { id: 'marcos', t: 'Marcos de sets', ic: 'crown', cats: ['marco'] },
    { id: 'set_complete', t: 'Sets completos', ic: 'check', cats: ['set_complete'] },
    { id: 'master_set', t: 'Master Sets', ic: 'star', cats: ['master_set'] },
    { id: 'capturas', t: 'Minigame: capturas', ic: 'pokeball', cats: ['wild_catch'] },
    { id: 'batalhas', t: 'Minigame: batalhas', ic: 'bolt', cats: ['wild_battle'] },
    { id: 'arquivo', t: 'Leilão e loja', ic: 'box', cats: ['leilao', 'loja'], arquivo: true },
  ];
  function setOrder(code) {
    try { const i = (typeof SET_CATALOG !== 'undefined' ? SET_CATALOG : []).findIndex(x => x.id === code); return i < 0 ? 999 : i; } catch (e) { return 999; }
  }
  function conquistasHtml(d) {
    if (!Array.isArray(d.conquistas)) {
      if (!Array.isArray(d.conq_recentes)) return '';
      d = Object.assign({}, d, { conquistas: d.conq_recentes.map(a => ({ t: a.t, d: a.d, em: a.em, cat: 'geral', xp: 0 })) });
    }
    const tot = d.conq_totais || {};
    const groups = ACH_GROUPS.map(g => {
      const items = d.conquistas.filter(a => g.cats.indexOf(a.cat) >= 0 || (g.id === 'colecao' && !ACH_GROUPS.some(x => x.cats.indexOf(a.cat) >= 0)));
      items.sort((a, b) => (a.set || b.set) ? setOrder(a.set) - setOrder(b.set) : ((a.xp || 0) - (b.xp || 0)));
      return Object.assign({}, g, { items, total: g.cats.reduce((n, c) => n + (tot[c] || 0), 0) });
    }).filter(g => g.items.length);
    const fmt = (iso) => iso ? new Date(iso).toLocaleDateString('pt-BR') : '';
    const body = groups.map(g => `<div class="pf-achg">
        <h4>${ico(g.ic, 15)} ${E(g.t)}${g.arquivo ? ' <em>(encerrados)</em>' : ''}<span>${n0(g.items.length)}${g.total && !g.arquivo ? '/' + n0(g.total) : ''}</span></h4>
        <ul class="pf-ach">${g.items.map(a => `<li><span class="pf-ach-i">${ico('trophy', 17)}</span><div><b>${E(a.t || 'Conquista')}</b><small>${E(a.d || '')}</small></div><time>${fmt(a.em)}</time></li>`).join('')}</ul>
      </div>`).join('');
    const feitas = d.conquistas.length;
    return `<section class="pf-card pf-achs"><h3>${ico('trophy', 16)} Conquistas <span class="pf-cnt">${n0(feitas)}${d.conq_total ? '/' + n0(d.conq_total) : ''}</span></h3>
      ${body || '<p class="pf-empty">Nenhuma conquista ainda.</p>'}</section>`;
  }


  function heroHtml(d, own) {
    const lvl = d.level;
    let lvlLine = '';
    if (lvl != null) {
      const inf = xpInfo(lvl, d.total_xp || 0);
      lvlLine = `<div class="pf-lvl"><span class="pf-lvl-pill">Nv. ${n0(lvl)}</span><span>${E(titleFor(lvl))}</span>${d.rank ? `<span class="pf-dot">·</span><span>#${n0(d.rank)} no ranking</span>` : ''}</div>
        <div class="pf-xp"><i style="width:${inf.pct}%"></i></div><div class="pf-xp-t">${n0(d.total_xp)} XP${inf.next ? ` · faltam ${n0(Math.max(0, inf.next - (d.total_xp || 0)))} para o nível ${n0(lvl + 1)}` : ''}</div>`;
    }
    const meta = [];
    if (d.membro_desde) meta.push(`${ico('calendar', 14)} No MyDeck desde ${E(fmtMes(d.membro_desde))}`);
    if (d.uf) meta.push(`${ico('pin', 14)} ${E(d.uf)}`);
    const bio = d.bio ? `<p class="pf-bio">${E(d.bio)}</p>` : (own ? `<p class="pf-bio pf-bio-empty">Conte um pouco sobre você: o que coleciona, seu Pokémon favorito…</p>` : '');
    const acts = own ? `<div class="pf-acts">
        <button type="button" class="pf-btn pf-btn-pri" data-act="edit">${ico('pencil', 15)} Editar perfil</button>
        <button type="button" class="pf-btn" data-act="share">${ico('share', 15)} Compartilhar</button>
        <label class="pf-sw pf-quickpub" title="Quem tiver o link vê só o que você escolher em Privacidade"><input type="checkbox" id="pf-quickpub" ${d.is_public ? 'checked' : ''}><span class="pf-sw-ui"></span><span><b>Perfil público</b></span></label>
      </div>` : '';
    return `<section class="pf-hero">
      ${own ? `<button type="button" class="pf-av-btn" data-act="avatar" title="Trocar avatar">${avatarHtml(d, 'pf-av')}<span class="pf-av-edit">${ico('pencil', 13)}</span></button>` : `<div class="pf-av-btn">${avatarHtml(d, 'pf-av')}</div>`}
      <div class="pf-hero-info">
        <h2 class="pf-name">${E(d.nome || 'Treinador')}</h2>
        ${lvlLine}
        ${meta.length ? `<div class="pf-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>` : ''}
        ${bio}
      </div>
      ${acts}
    </section>`;
  }

  // ── checklist "o que falta" ──
  function checklistHtml(d) {
    const items = [
      [!!d.avatar_dex, 'Escolher um Pokémon como avatar', 'avatar'],
      [!!d.bio, 'Escrever uma bio', 'edit'],
      [!!d.uf, 'Informar seu estado', 'edit'],
      [!!d._enderecoOk, 'Cadastrar endereço e WhatsApp (leilões e envios)', 'endereco'],
      [d.cartas_unicas > 0, 'Marcar a primeira carta da coleção', 'fich'],
      [d.decks > 0, 'Montar o primeiro deck', 'decks'],
      [d.sleeves_unicos > 0, 'Marcar o primeiro sleeve', 'sleeves'],
      [d.pkm_especies > 0, 'Capturar o primeiro Pokémon', 'wild'],
    ];
    const done = items.filter(i => i[0]).length;
    if (done === items.length) return '';
    const pct = Math.round(done / items.length * 100);
    return `<section class="pf-card pf-check"><h3>${ico('target', 16)} Seu perfil está ${pct}% completo</h3>
      <div class="pf-xp pf-xp-s"><i style="width:${pct}%"></i></div>
      <ul>${items.map(i => `<li class="${i[0] ? 'ok' : ''}">${i[0] ? ico('check', 15) : `<span class="pf-ring"></span>`}${i[0] ? `<span>${E(i[1])}</span>` : `<button type="button" data-go="${i[2]}" data-act="${i[2] === 'avatar' || i[2] === 'edit' ? i[2] : ''}">${E(i[1])}</button>`}</li>`).join('')}</ul></section>`;
  }

  function privHtml(d) {
    const sh = Object.assign({}, DEFAULT_SHOW, d.show || {});
    const link = d.is_public && d.public_token ? publicUrl(d.public_token) : '';
    return `<div class="pf-priv">
      <label class="pf-sw"><input type="checkbox" id="pf-public" ${d.is_public ? 'checked' : ''}><span class="pf-sw-ui"></span><span><b>Perfil público</b><small>Quem tiver o link vê só o que você marcar abaixo. E-mail, endereço, WhatsApp e valores nunca aparecem.</small></span></label>
      <div class="pf-show ${d.is_public ? '' : 'off'}">
        ${SHOW_OPTS.map(([k, l]) => `<label class="pf-chk"><input type="checkbox" data-show="${k}" ${sh[k] ? 'checked' : ''} ${d.is_public ? '' : 'disabled'}><span>${E(l)}</span></label>`).join('')}
      </div>
      ${link ? `<div class="pf-link"><input type="text" readonly value="${E(link)}" aria-label="Link do perfil público"><button type="button" class="pf-btn" data-act="copy">${ico('clipboard', 15)} Copiar</button></div>
      <div class="pf-link-acts"><button type="button" class="pf-lnk" data-act="preview">Ver como os outros veem</button><button type="button" class="pf-lnk" data-act="newlink">Gerar novo link</button></div>` : ''}
      <small class="pf-note">As mudanças desta aba são salvas na hora.</small>
    </div>`;
  }

  function contaHtml() {
    const row = (act, ic, t, sub) => `<button type="button" class="pf-row" data-act="${act}"><span class="pf-row-i">${ico(ic, 17)}</span><span><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="pf-row-go">›</span></button>`;
    const muted = localStorage.getItem('xp_muted') === '1';
    return `<div class="pf-conta">
      ${row('senha', 'lock', 'Trocar senha', '')}
      ${row('som', 'bell', 'Sons de XP', muted ? 'Desligados — tocar para ligar' : 'Ligados — tocar para desligar')}
      <button type="button" class="pf-row pf-row-danger" data-act="apagar"><span class="pf-row-i">${ico('trash', 17)}</span><span><b>Excluir conta</b><small>Apaga sua conta e todos os seus dados para sempre</small></span><span class="pf-row-go">›</span></button>
      <div class="pf-del" id="pf-del" hidden>
        <b>Excluir sua conta permanentemente?</b>
        <p>Isso apaga, sem volta: suas cartas marcadas, fichários, Pokédex, sleeves, moedas, decks, compras registradas, perfil, XP, conquistas, Pokémon do minigame e notificações. Links que você compartilhou deixam de abrir. Não dá para desfazer nem recuperar depois.</p>
        <label for="pf-del-in">Para confirmar, digite <code>EXCLUIR</code></label>
        <input id="pf-del-in" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="EXCLUIR">
        <div class="pf-del-msg" id="pf-del-msg" role="alert" hidden></div>
        <div class="pf-del-acts"><button type="button" class="pf-btn" data-act="apagar-cancelar">Cancelar</button><button type="button" class="pf-btn pf-btn-danger" data-act="apagar-ok" disabled>Excluir minha conta</button></div>
      </div>
      <div class="pf-legal"><a href="termos-de-uso.html">Termos de uso</a><a href="politica-privacidade.html">Política de privacidade</a></div>
    </div>`;
  }

  // 24/12/2026: exclusão permanente da conta (confirmação digitando EXCLUIR; o servidor confere de novo)
  document.addEventListener('input', e => {
    if (e.target && e.target.id === 'pf-del-in') {
      const ok = e.target.value.trim().toUpperCase() === 'EXCLUIR';
      const b = document.querySelector('[data-act="apagar-ok"]'); if (b) b.disabled = !ok;
    }
  });
  async function deleteAccount() {
    const inp = document.getElementById('pf-del-in'), msg = document.getElementById('pf-del-msg'), btn = document.querySelector('[data-act="apagar-ok"]');
    const word = (inp && inp.value || '').trim().toUpperCase();
    if (word !== 'EXCLUIR') return;
    const show = t => { if (msg) { msg.textContent = t; msg.hidden = false; } };
    if (btn) { btn.disabled = true; btn.textContent = 'Excluindo…'; }
    try {
      const { data, error } = await sbClient.rpc('account_delete', { p_confirm: word });
      if (error) throw error;
      if (!data || data.ok !== true) {
        const m = (data && data.motivos) || [];
        show('Não foi possível excluir pelo site porque ' + (m.length ? m.join(', ') : 'há registros ligados à sua conta') + '. Fale com a equipe pelo botão “Opinar” que fazemos a exclusão para você.');
        if (btn) { btn.disabled = false; btn.textContent = 'Excluir minha conta'; }
        return;
      }
      try { await sbClient.auth.signOut({ scope: 'local' }); } catch (e) { }
      try { Object.keys(localStorage).forEach(k => { if (/^(mydeck|fn-|sl-|dash_|fichario|xp_|sb-)/i.test(k)) localStorage.removeItem(k); }); } catch (e) { }
      location.replace('./?conta=excluida');
    } catch (e) {
      show('Não foi possível excluir agora. Tente de novo em instantes.');
      if (btn) { btn.disabled = false; btn.textContent = 'Excluir minha conta'; }
    }
  }

  let lastPublic = null;
  function renderOwn() {
    const d = st, R = listas(d);
    root().innerHTML = `${heroHtml(d, true)}
      ${checklistHtml(d)}
      <h3 class="pf-sec">${ico('chart', 16)} Resumo</h3>
      <div class="pf-tiles">${tiles(d, true, R)}</div>
      <p class="pf-vis-hint">${ico('globe', 14)} Em cada coleção, fichário e deck você escolhe: <b>Público</b> aparece no seu perfil, <b>Privado</b> só você vê.</p>
      ${sectionsHtml(R, true)}
      <div class="pf-ach-wrap">${conquistasHtml(d)}</div>`;
  }

  function renderPublic(d) {
    lastPublic = d;
    const logged = !!myUid(), R = listas(Object.assign({}, d, { listas: d.listas || {} }));
    (R.ficharios || []).forEach(x => { if (['manual', 'preset', 'artist', 'masterdex', 'formasdex'].indexOf(x.tipo) < 0) x.noOpen = true; });
    const tl = tiles(d, false, R);
    root().innerHTML = `<div class="pf-pub-tag">${ico('globe', 14)} Perfil de treinador no MyDeck</div>
      ${heroHtml(d, false)}
      ${tl ? `<h3 class="pf-sec">${ico('chart', 16)} Resumo</h3><div class="pf-tiles">${tl}</div>` : ''}
      ${sectionsHtml(R, false)}
      ${conquistasHtml(d)}
      ${logged ? '' : `<section class="pf-card pf-cta"><b>Organize sua coleção também</b><p>Marque suas cartas, monte decks e fichários e capture Pokémon no MyDeck.</p><button type="button" class="pf-btn pf-btn-pri" data-act="signup">Criar conta grátis</button></section>`}`;
  }
  function rerender() { if (tokenFromHash()) { if (lastPublic) renderPublic(lastPublic); } else if (st && st.listas) renderOwn(); }
  document.addEventListener('lazy-sets-loaded', () => { if (document.getElementById('perfil')?.classList.contains('active')) rerender(); });

  // abrir um item: na sua conta vai direto para a página; no perfil público abre o link só leitura
  async function openItem(kind, ref) {
    const tok = tokenFromHash();
    if (!tok) {
      const it = (st && st.listas && (st.listas.ficharios || []).find(b => b.id === ref)) || null;
      const pre = it ? ({ masterdex: 'dex:', formasdex: 'dex:', pokemon: 'pk:' }[it.tipo] || 'cb:') : '';
      const url = { set: 'fichario-novo.html#' + String(ref).replace(/-[a-z]{2}$/, ''), cb: 'fichario-novo.html#' + pre + ref,
        deck: 'decks.html?d=' + encodeURIComponent(ref), series: 'sleeves.html#s=' + encodeURIComponent(ref), sb: 'sleeves.html#b=' + encodeURIComponent(ref) }[kind];
      if (url) location.href = url;
      return;
    }
    if (busy) return; busy = true;
    try {
      const { data, error } = await sbClient.rpc('profile_open', { p_token: tok, p_kind: kind, p_ref: String(ref) });
      if (error || !data || !/^(fichario-novo|sleeves|decks)\.html\?[A-Za-z0-9=&_-]+$/.test(data)) {
        say(kind === 'cb' ? 'Esse tipo de fichário ainda não pode ser aberto pelo perfil.' : 'Não foi possível abrir agora.', 'error'); return;
      }
      location.href = data;
    } finally { busy = false; }
  }

  function renderMsg(html) { root().innerHTML = `<section class="pf-card pf-msg">${html}</section>`; }

  async function waitClient() {
    for (let i = 0; i < 40 && (typeof sbClient === 'undefined' || !sbClient); i++) await new Promise(r => setTimeout(r, 150));
    return typeof sbClient !== 'undefined' && !!sbClient;
  }

  async function renderPerfil() {
    const el = root(); if (!el) return;
    const tok = tokenFromHash();
    if (!(await waitClient())) { renderMsg('Não foi possível conectar agora. Tente recarregar a página.'); return; }
    try { if (typeof loadLazySets === 'function') loadLazySets(); } catch (e) { }
    if (tok) {
      el.innerHTML = '<div class="pf-load">Carregando perfil…</div>';
      const { data, error } = await sbClient.rpc('profile_public', { p_token: tok });
      if (error || !data) { renderMsg(`<b>Perfil não encontrado</b><p>O link pode ter mudado ou o perfil deixou de ser público.</p>`); return; }
      renderPublic(data); return;
    }
    if (!myUid()) {
      renderMsg(`<b>Entre na sua conta para ver seu perfil</b><p>Seu nível, conquistas, coleção e configurações ficam aqui.</p><button type="button" class="pf-btn pf-btn-pri" data-act="login">Entrar</button>`);
      return;
    }
    if (!st) el.innerHTML = '<div class="pf-load">Carregando seu perfil…</div>';
    const [{ data, error }, addr] = await Promise.all([
      sbClient.rpc('profile_me'),
      sbClient.from('user_addresses').select('full_name,whatsapp,cep,logradouro,numero,bairro,cidade,uf').eq('user_id', myUid()).maybeSingle(),
    ]);
    if (error || !data) { renderMsg('Não foi possível carregar seu perfil agora. Tente de novo em instantes.'); return; }
    st = data;
    st._end = (addr && addr.data) || {};
    st._enderecoOk = !!(st._end.full_name && st._end.whatsapp);
    renderOwn();
    syncChip();
    if (pendingEdit) { const t = pendingEdit; pendingEdit = null; openEdit(t); }
  }

  // avatar do topo = Pokémon escolhido
  function syncChip() {
    const av = document.getElementById('user-avatar');
    if (av && st && st.avatar_dex) { av.src = sprite(st.avatar_dex); av.style.display = ''; av.classList.add('pf-chip-av'); }
  }
  async function loadChipAvatar() {
    if (!myUid() || !(await waitClient())) return;
    const { data } = await sbClient.from('profile_settings').select('avatar_dex').eq('user_id', myUid()).maybeSingle();
    if (data && data.avatar_dex) { st = st || {}; st.avatar_dex = data.avatar_dex; syncChip(); }
  }

  // ── salvar privacidade/edição ──
  function currentShow() {
    const sh = Object.assign({}, DEFAULT_SHOW, st.show || {});
    document.querySelectorAll('#pf-ed [data-show]').forEach(c => { sh[c.dataset.show] = c.checked; });
    return sh;
  }
  async function save(patch, quiet) {
    const p = Object.assign({ avatar_dex: st.avatar_dex || null, bio: st.bio || null, uf: st.uf || null, is_public: !!st.is_public, show: Object.assign({}, DEFAULT_SHOW, st.show || {}) }, patch);
    const { data, error } = await sbClient.rpc('profile_save', { p_avatar_dex: p.avatar_dex, p_bio: p.bio, p_uf: p.uf, p_is_public: p.is_public, p_show: p.show });
    if (error) { say(errMsg(error), 'error'); return false; }
    Object.assign(st, { avatar_dex: p.avatar_dex, bio: p.bio ? p.bio.trim() : null, uf: p.uf, is_public: p.is_public, show: p.show });
    if (data && data.public_token) st.public_token = data.public_token;
    if (!quiet) say('Perfil salvo.');
    return true;
  }

  // ── modal de edição ──
  function closeEd() { const m = document.getElementById('pf-ed'); if (m) m.remove(); document.removeEventListener('keydown', edKey); }
  function edKey(e) { if (e.key === 'Escape') closeEd(); }
  // endereço e WhatsApp (mesma tabela e as mesmas regras do "Meu Perfil" do leilão/rifa)
  async function saveEnvio(m) {
    const v = (id) => (m.querySelector(id).value || '').trim();
    const row = { full_name: v('#pf-ed-fn'), cep: v('#pf-ed-cep'), logradouro: v('#pf-ed-rua'), numero: v('#pf-ed-num'), bairro: v('#pf-ed-bairro'), cidade: v('#pf-ed-cid'), uf: v('#pf-ed-euf') };
    const waRaw = v('#pf-ed-wa'), wa = waRaw.replace(/\D/g, '');
    const before = st._end || {};
    const same = ['full_name', 'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'].every(k => (row[k] || '') === (before[k] || '')) && wa === String(before.whatsapp || '').replace(/\D/g, '');
    if (same) return true;
    const any = wa || Object.keys(row).some(k => row[k]);
    if (!any) return true;
    if (!row.full_name) { say('Informe seu nome completo em "Envio e contato".', 'error'); return false; }
    if (wa.length !== 10 && wa.length !== 11) { say('Informe um WhatsApp válido, com DDD — ex: (85) 98888-7777.', 'error'); return false; }
    if (row.cep && !/^\d{5}-?\d{3}$/.test(row.cep)) { say('CEP inválido.', 'error'); return false; }
    const whatsapp = typeof aucPhoneMask === 'function' ? aucPhoneMask(wa) : (wa.length === 11 ? `(${wa.slice(0, 2)}) ${wa.slice(2, 7)}-${wa.slice(7)}` : `(${wa.slice(0, 2)}) ${wa.slice(2, 6)}-${wa.slice(6)}`);
    const up = { user_id: myUid(), full_name: row.full_name, cep: row.cep || null, logradouro: row.logradouro || null, numero: row.numero || null, bairro: row.bairro || null, cidade: row.cidade || null, uf: row.uf || null, whatsapp, updated_at: new Date().toISOString() };
    const { data, error } = await sbClient.from('user_addresses').upsert(up, { onConflict: 'user_id' }).select();
    if (error) { say('Não foi possível salvar o endereço agora.', 'error'); return false; }
    st._end = (Array.isArray(data) && data[0]) || up;
    st._enderecoOk = !!(st._end.full_name && st._end.whatsapp);
    try { if (typeof userProfile !== 'undefined') userProfile = st._end; } catch (e) { }
    try { if (typeof aucAddress !== 'undefined') aucAddress = st._end; } catch (e) { }
    return true;
  }

  function openEdit(tab) {
    tab = ['perfil', 'envio', 'priv', 'notif', 'conta'].indexOf(tab) >= 0 ? tab : (tab === 'avatar' ? 'perfil' : 'perfil');
    const focusAvatar = arguments[0] === 'avatar';
    st._end = st._end || {};
    closeEd();
    const caps = Array.isArray(st.capturados) ? st.capturados : [];
    const m = document.createElement('div');
    m.id = 'pf-ed'; m.className = 'pf-ov';
    m.innerHTML = `<div class="pf-modal" role="dialog" aria-modal="true" aria-label="Editar perfil">
      <button type="button" class="pf-x" data-ed="close" aria-label="Fechar">${ico('x', 18)}</button>
      <h3>Editar perfil</h3>
      <div class="pf-tabs" role="tablist">
        <button type="button" role="tab" data-tab="perfil">Perfil</button>
        <button type="button" role="tab" data-tab="envio">Envio e contato</button>
        <button type="button" role="tab" data-tab="priv">Privacidade</button>
        <button type="button" role="tab" data-tab="notif">Notificações</button>
        <button type="button" role="tab" data-tab="conta">Conta</button>
      </div>
      <div class="pf-pane" data-pane="perfil">
      <label class="pf-f"><span>Nome de exibição</span>
        <div class="pf-name-row"><input id="pf-ed-nome" maxlength="30" value="${E(st.nome || '')}" autocomplete="off"><button type="button" class="pf-btn" data-ed="sortear" title="Sortear um nome">${ico('repeat', 15)} Sortear</button></div>
        <small>Escreva o seu (3 a 30 caracteres: letras, números, espaço e . _ - #) ou sorteie um. Nomes ofensivos, reservados ou já usados são recusados.</small>
      </label>
      <label class="pf-f"><span>Bio <em id="pf-ed-cnt">${(st.bio || '').length}/160</em></span>
        <textarea id="pf-ed-bio" maxlength="160" rows="3" placeholder="O que você coleciona, seu Pokémon favorito…">${E(st.bio || '')}</textarea>
        <small>Sem links.</small>
      </label>
      <label class="pf-f"><span>Estado</span>
        <select id="pf-ed-uf"><option value="">Não informar</option>${UFS.map(u => `<option ${st.uf === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
      </label>
      <div class="pf-f" id="pf-ed-avwrap-slot"></div>
      </div>
      <div class="pf-pane" data-pane="envio" hidden>
      <fieldset class="pf-fs" id="pf-ed-envio"><legend>Endereço e WhatsApp <small>só você e quem envia seus pedidos veem</small></legend>
        <div class="pf-grid2">
          <label class="pf-f pf-span2"><span>Nome completo</span><input id="pf-ed-fn" maxlength="120" autocomplete="name" value="${E(st._end.full_name || '')}"></label>
          <label class="pf-f"><span>WhatsApp</span><input id="pf-ed-wa" inputmode="tel" autocomplete="tel" placeholder="(85) 98888-7777" value="${E(st._end.whatsapp || '')}"></label>
          <label class="pf-f"><span>CEP</span><input id="pf-ed-cep" inputmode="numeric" autocomplete="postal-code" maxlength="9" placeholder="00000-000" value="${E(st._end.cep || '')}"></label>
          <label class="pf-f pf-span2"><span>Rua</span><input id="pf-ed-rua" maxlength="160" autocomplete="address-line1" value="${E(st._end.logradouro || '')}"></label>
          <label class="pf-f"><span>Número</span><input id="pf-ed-num" maxlength="20" value="${E(st._end.numero || '')}"></label>
          <label class="pf-f"><span>Bairro</span><input id="pf-ed-bairro" maxlength="80" value="${E(st._end.bairro || '')}"></label>
          <label class="pf-f"><span>Cidade</span><input id="pf-ed-cid" maxlength="80" autocomplete="address-level2" value="${E(st._end.cidade || '')}"></label>
          <label class="pf-f"><span>UF</span><select id="pf-ed-euf"><option value="">—</option>${UFS.map(u => `<option ${st._end.uf === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        </div>
        <small class="pf-note">Usados em leilões, rifas e envios. Não aparecem no perfil público.</small>
      </fieldset>
      </div>
      <div class="pf-pane" data-pane="priv" hidden id="pf-ed-priv">${privHtml(st)}</div>
      <div class="pf-pane" data-pane="notif" hidden id="pf-ed-notif" data-notif-settings>${typeof notifSettingsHtml === 'function' ? notifSettingsHtml() : ''}</div>
      <div class="pf-pane" data-pane="conta" hidden id="pf-ed-conta">${contaHtml()}</div>
      <div class="pf-f" id="pf-ed-avwrap"><span>Avatar <small>(Pokémon que você já capturou)</small></span>
        ${caps.length ? `<input id="pf-ed-busca" type="search" placeholder="Buscar Pokémon…" autocomplete="off">
          <div class="pf-avs" id="pf-ed-avs">
            <button type="button" class="pf-avo ${st.avatar_dex ? '' : 'sel'}" data-dex="" title="Sem avatar"><span class="pf-ini">${E(String(st.nome || '?').charAt(0).toUpperCase())}</span></button>
            ${caps.map(c => `<button type="button" class="pf-avo ${st.avatar_dex == c.dex ? 'sel' : ''}" data-dex="${Number(c.dex)}" data-n="${E(String(c.nome || '').toLowerCase())}" title="${E(c.nome)}"><img src="${sprite(c.dex)}" alt="" loading="lazy"></button>`).join('')}
          </div>` : `<p class="pf-empty">Você ainda não capturou nenhum Pokémon. Abra o minigame (botão 🎮 no canto) e capture o primeiro!</p>`}
      </div>
      <div class="pf-ed-foot"><button type="button" class="pf-btn" data-ed="close">Cancelar</button><button type="button" class="pf-btn pf-btn-pri" data-ed="save">Salvar</button></div>
    </div>`;
    // o avatar fica na aba Perfil
    const avw = m.querySelector('#pf-ed-avwrap'), slot = m.querySelector('#pf-ed-avwrap-slot');
    slot.replaceWith(avw);
    document.body.appendChild(m);
    document.addEventListener('keydown', edKey);
    const showTab = (t) => {
      m.querySelectorAll('.pf-tabs [data-tab]').forEach(x => { const on = x.dataset.tab === t; x.classList.toggle('is-on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
      m.querySelectorAll('.pf-pane').forEach(x => { x.hidden = x.dataset.pane !== t; });
      m.querySelector('.pf-ed-foot').hidden = t === 'priv' || t === 'conta' || t === 'notif';
      if (t === 'notif' && typeof notifPushRefreshState === 'function') notifPushRefreshState();
      m.querySelector('.pf-modal').scrollTop = 0;
    };
    m._showTab = showTab;
    showTab(tab);
    let dex = st.avatar_dex || null;
    m.addEventListener('click', async (e) => {
      if (e.target === m) { closeEd(); return; }
      const tb = e.target.closest('[data-tab]'); if (tb) { showTab(tb.dataset.tab); return; }
      const ab = e.target.closest('[data-act]'); if (ab) { onAct(ab.dataset.act, ab); return; }
      const b = e.target.closest('[data-ed],[data-dex]'); if (!b) return;
      if (b.dataset.dex !== undefined) {
        dex = b.dataset.dex ? Number(b.dataset.dex) : null;
        m.querySelectorAll('.pf-avo.sel').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); return;
      }
      const a = b.dataset.ed;
      if (a === 'close') closeEd();
      if (a === 'sortear' && typeof xpGenerateRandomName === 'function') m.querySelector('#pf-ed-nome').value = xpGenerateRandomName();
      if (a === 'save') {
        if (busy) return; busy = true; b.disabled = true;
        try {
          const nome = m.querySelector('#pf-ed-nome').value.replace(/\s+/g, ' ').trim();
          if (nome !== st.nome) {
            if (!NAME_RE.test(nome) || !/[A-Za-zÀ-ÿ]/.test(nome)) { say('Nome inválido: use de 3 a 30 letras, números, espaço e . _ - #', 'error'); return; }
            const { error } = await sbClient.from('profiles').update({ display_name: nome }).eq('user_id', myUid());
            if (error) { say(errMsg(error), 'error'); return; }
            st.nome = nome;
            if (typeof xpState === 'object' && xpState) xpState.myProfile = { display_name: nome };
          }
          const bio = m.querySelector('#pf-ed-bio').value.trim();
          if (/(https?:\/\/|www\.|\.com|\.br\b)/i.test(bio)) { say('Links não são permitidos na bio.', 'error'); return; }
          if (!(await saveEnvio(m))) return;
          const ok = await save({ avatar_dex: dex, bio: bio || null, uf: m.querySelector('#pf-ed-uf').value || null });
          if (ok) { closeEd(); renderOwn(); syncChip(); }
        } finally { busy = false; b.disabled = false; }
      }
    });
    m.querySelector('#pf-ed-bio').addEventListener('input', (e) => { m.querySelector('#pf-ed-cnt').textContent = e.target.value.length + '/160'; });
    const busca = m.querySelector('#pf-ed-busca');
    if (busca) busca.addEventListener('input', () => {
      const q = busca.value.trim().toLowerCase();
      m.querySelectorAll('.pf-avo[data-n]').forEach(o => { o.style.display = !q || o.dataset.n.includes(q) ? '' : 'none'; });
    });
    const cepIn = m.querySelector('#pf-ed-cep');
    cepIn.addEventListener('input', () => { const d = cepIn.value.replace(/\D/g, '').slice(0, 8); cepIn.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d; });
    m.addEventListener('change', onPrivChange);
    if (tab === 'envio') m.querySelector('#pf-ed-fn').focus();
    else if (focusAvatar) { const w = m.querySelector('#pf-ed-avwrap'); if (w) setTimeout(() => w.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50); }
    else if (tab === 'perfil') m.querySelector('#pf-ed-nome').focus();
  }

  function refreshEdPanes() {
    const p = document.getElementById('pf-ed-priv'); if (p) p.innerHTML = privHtml(st);
    const c = document.getElementById('pf-ed-conta'); if (c) c.innerHTML = contaHtml();
  }

  // ── compartilhar: gera o link (o mesmo da área de Privacidade) com QR code ──
  function closeSh() { const m = document.getElementById('pf-sh'); if (m) m.remove(); }
  function openShare() {
    closeSh();
    const m = document.createElement('div');
    m.id = 'pf-sh'; m.className = 'pf-ov';
    const draw = () => {
      const on = st.is_public && st.public_token, url = on ? publicUrl(st.public_token) : '';
      m.innerHTML = `<div class="pf-modal pf-sh" role="dialog" aria-modal="true" aria-label="Compartilhar perfil">
        <button type="button" class="pf-x" data-sh="close" aria-label="Fechar">${ico('x', 18)}</button>
        <h3>Compartilhar perfil</h3>
        ${on ? `<p class="pf-note">Quem abrir o link vê só o que está marcado em Privacidade. E-mail, endereço, WhatsApp e valores nunca aparecem.</p>
          <div class="pf-link"><input type="text" readonly value="${E(url)}" aria-label="Link do perfil"><button type="button" class="pf-btn pf-btn-pri" data-sh="copy">${ico('clipboard', 15)} Copiar</button></div>
          <canvas id="pf-sh-qr" width="200" height="200" aria-label="QR code do link"></canvas>
          <div class="pf-sh-acts">
            <button type="button" class="pf-btn" data-sh="wa">${ico('message', 15)} Enviar pelo WhatsApp</button>
            ${navigator.share ? `<button type="button" class="pf-btn" data-sh="native">${ico('share', 15)} Mais opções</button>` : ''}
            <button type="button" class="pf-btn" data-sh="view">${ico('globe', 15)} Ver como os outros veem</button>
          </div>
          <button type="button" class="pf-lnk" data-sh="priv">Escolher o que aparece</button>`
        : `<p class="pf-note">Seu perfil está fechado: só você vê. Para compartilhar, ele precisa ficar público. Quem abrir o link vê só o que estiver marcado em Privacidade (dá para mudar depois). E-mail, endereço, WhatsApp e valores nunca aparecem.</p>
          <div class="pf-sh-acts"><button type="button" class="pf-btn pf-btn-pri" data-sh="publish">${ico('link', 15)} Tornar público e gerar link</button><button type="button" class="pf-btn" data-sh="priv">Ver opções de privacidade</button></div>`}
      </div>`;
      const qr = m.querySelector('#pf-sh-qr');
      const drawQr = () => { if (!qr.isConnected) return; if (window.QRCode && QRCode.toCanvas) QRCode.toCanvas(qr, url, { width: 200, margin: 1, color: { dark: '#24211c', light: '#ffffff' } }, function () { }); else qr.remove(); };
      // a janela só entra na página depois de draw(); desenha no próximo quadro, quando o canvas já está nela
      if (qr) setTimeout(() => { if (window.QRCode || typeof window.mdLazy !== 'function') drawQr(); else window.mdLazy(drawQr); }, 0);
    };
    draw();
    document.body.appendChild(m);
    m.addEventListener('click', async (e) => {
      if (e.target === m) { closeSh(); return; }
      const b = e.target.closest('[data-sh]'); if (!b) return;
      const a = b.dataset.sh, url = st.public_token ? publicUrl(st.public_token) : '';
      if (a === 'close') closeSh();
      else if (a === 'copy') copy(url);
      else if (a === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent('Meu perfil no MyDeck: ' + url), '_blank', 'noopener');
      else if (a === 'native') { try { await navigator.share({ title: 'Meu perfil no MyDeck', url }); } catch (err) { } }
      else if (a === 'view') { closeSh(); location.hash = 'perfil/' + st.public_token; }
      else if (a === 'priv') { closeSh(); openEdit('priv'); }
      else if (a === 'publish') {
        if (busy) return; busy = true; b.disabled = true;
        try { if (await save({ is_public: true, show: Object.assign({}, DEFAULT_SHOW, st.show || {}) }, true)) { renderOwn(); draw(); say('Perfil público ativado.'); } }
        finally { busy = false; b.disabled = false; }
      }
    });
    const esc2 = (e) => { if (e.key === 'Escape') { closeSh(); document.removeEventListener('keydown', esc2); } };
    document.addEventListener('keydown', esc2);
  }

  // ── navegação a partir dos tiles/checklist ──
  function goTo(k) {
    if (/^s-/.test(k)) { const el = document.getElementById('pf-' + k); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (k === 'fich') { location.href = 'fichario-novo.html'; return; }
    if (k === 'decks') { location.href = 'decks.html'; return; }
    if (k === 'sleeves') { location.href = 'sleeves.html'; return; }
    if (k === 'moedas') { location.href = 'moedas.html'; return; }
    if (k === 'ilhas') { location.href = 'ilhas/'; return; }
    if (k === 'dash' && typeof goToTab === 'function') { goToTab('dash'); return; }
    if (k === 'wild') { const l = document.querySelector('.wp-launcher'); if (l) l.click(); else say('Abra o minigame pelo botão 🎮 no canto da tela.', 'info'); return; }
    if (k === 'endereco') { openEdit('envio'); return; }
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); say('Link copiado.'); }
    catch (e) { const i = document.querySelector('#pf-ed .pf-link input, #pf-sh .pf-link input, #perfil-root .pf-link input'); if (i) { i.select(); document.execCommand('copy'); say('Link copiado.'); } }
  }

  async function onAct(a, el) {
    if (a === 'edit') return openEdit('perfil');
    if (a === 'avatar') return openEdit('avatar');
    if (a === 'priv') return openEdit('priv');
    if (a === 'login' || a === 'signup') { if (typeof _showAuth === 'function') { _showAuth(true); if (a === 'signup' && typeof authSwitchTab === 'function') authSwitchTab('signup'); } return; }
    if (a === 'copy') return copy(publicUrl(st.public_token));
    if (a === 'share') return openShare();
    if (a === 'preview') { closeEd(); location.hash = 'perfil/' + st.public_token; return; }
    if (a === 'newlink') {
      if (!confirm('Gerar um link novo? O link atual deixa de funcionar.')) return;
      const { data, error } = await sbClient.rpc('profile_new_link');
      if (error) return say(errMsg(error), 'error');
      st.public_token = data; refreshEdPanes(); say('Link novo gerado.'); return;
    }
    if (a === 'endereco') return goTo('endereco');
    if (a === 'notif') { closeEd(); if (typeof notifOpenPanel === 'function') setTimeout(notifOpenPanel, 0); return; }
    if (a === 'senha') { closeEd(); if (typeof showNewPasswordModal === 'function') showNewPasswordModal(); return; }
    if (a === 'apagar') { const box = document.getElementById('pf-del'); if (box) { box.hidden = false; const i = document.getElementById('pf-del-in'); if (i) { i.value = ''; i.focus(); } } return; }
    if (a === 'apagar-cancelar') { const box = document.getElementById('pf-del'); if (box) box.hidden = true; return; }
    if (a === 'apagar-ok') { deleteAccount(); return; }
    if (a === 'som') { if (typeof xpToggleMute === 'function') xpToggleMute(); else localStorage.setItem('xp_muted', localStorage.getItem('xp_muted') === '1' ? '0' : '1'); refreshEdPanes(); return; }
  }

  const visBusy = {};
  async function toggleVis(ref, btn) {
    if (!st || visBusy[ref]) return;
    const prev = (st.hidden || []).slice(), hide = prev.indexOf(ref) < 0;
    visBusy[ref] = true;
    st.hidden = hide ? prev.concat([ref]) : prev.filter(x => x !== ref);
    renderOwn();
    try {
      const { data, error } = await sbClient.rpc('profile_set_hidden', { p_ref: ref, p_hidden: hide });
      if (error || !Array.isArray(data)) throw error || new Error('sem resposta');
      st.hidden = data;
      say(hide ? 'Agora é privado: não aparece no seu perfil.' : 'Agora é público: aparece no seu perfil.');
    } catch (err) {
      st.hidden = prev;
      say('Não foi possível mudar agora. Tente de novo.', 'error');
    } finally {
      visBusy[ref] = false;
      if (!tokenFromHash()) renderOwn();
    }
  }

  document.addEventListener('click', (e) => {
    const r = root(); if (!r || !r.contains(e.target)) return;
    const b = e.target.closest('[data-vis],[data-act],[data-go],[data-open],[data-more]'); if (!b) return;
    if (b.dataset.vis) { toggleVis(b.dataset.vis, b); return; }
    if (b.dataset.open) { openItem(b.dataset.open, b.dataset.ref); return; }
    if (b.dataset.more) { openAll[b.dataset.more] = true; rerender(); return; }
    if (b.dataset.act) onAct(b.dataset.act, b); else goTo(b.dataset.go);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const b = e.target.closest && e.target.closest('#perfil-root .pf-tile[data-go]'); if (!b) return;
    e.preventDefault(); goTo(b.dataset.go);
  });
  document.addEventListener('change', e => { if (e.target && e.target.id === 'pf-quickpub') onPrivChange(e); });
  function onPrivChange(e) {
    if (!st) return;
    if (e.target.id === 'pf-quickpub') {
      const on = e.target.checked; e.target.disabled = true;
      save({ is_public: on, show: Object.assign({}, DEFAULT_SHOW, st.show || {}) }, true).then(ok => {
        e.target.disabled = false;
        if (ok) { refreshEdPanes(); renderOwn(); say(on ? 'Perfil público ativado.' : 'Perfil agora é só seu.'); } else e.target.checked = !on;
      });
      return;
    }
    if (e.target.id === 'pf-public') {
      const on = e.target.checked;
      save({ is_public: on, show: currentShow() }, true).then(ok => { if (ok) { refreshEdPanes(); renderOwn(); say(on ? 'Perfil público ativado.' : 'Perfil agora é só seu.'); } else e.target.checked = !on; });
      return;
    }
    if (e.target.dataset && e.target.dataset.show) {
      clearTimeout(saveT);
      saveT = setTimeout(() => save({ show: currentShow() }, true).then(ok => ok && say('Privacidade atualizada.')), 400);
    }
  }

  // clicar no nome/nível do topo abre o perfil (o botão de sair continua sendo só "sair")
  function wireChip() {
    const chip = document.getElementById('user-chip'); if (!chip || chip.dataset.pfWired) return;
    chip.dataset.pfWired = '1';
    chip.setAttribute('role', 'button'); chip.setAttribute('tabindex', '0'); chip.title = 'Meu perfil';
    chip.classList.add('pf-chip');
    chip.addEventListener('click', (e) => {
      if (e.target.closest('button[onclick*="signOut"]')) return;
      e.preventDefault(); e.stopPropagation();
      if (location.hash === '#perfil') renderPerfil(); else if (typeof goToTab === 'function') goToTab('perfil');
    }, true);
    chip.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === chip) { e.preventDefault(); goToTab('perfil'); } });
  }

  // mudou o hash entre #perfil e #perfil/<token> sem trocar de aba
  window.addEventListener('hashchange', () => {
    if (/^#perfil(\/|$)/.test(location.hash) && document.getElementById('perfil')?.classList.contains('active')) renderPerfil();
  });

  window.renderPerfil = renderPerfil;
  // 18/12/2026: abre Editar perfil numa aba (ex.: Notificações, pelo sino). Se o perfil ainda não carregou, abre a aba
  // Perfil e mostra o editor assim que os dados chegarem.
  let pendingEdit = null;
  window.perfilOpenEdit = function (tab) {
    if (!myUid()) { if (typeof _showAuth === 'function') _showAuth(true); return; }
    if (st) { openEdit(tab); return; }
    pendingEdit = tab;
    if (typeof goToTab === 'function') goToTab('perfil');
  };
  window.perfilOnAuth = function (user) {
    if (!user) st = null;
    wireChip();
    if (user) loadChipAvatar();
    if (document.getElementById('perfil')?.classList.contains('active')) renderPerfil();
  };
  document.addEventListener('DOMContentLoaded', wireChip);
})();
