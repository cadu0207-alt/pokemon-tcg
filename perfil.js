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
    ['colecao', 'Coleção de cartas e fichários'],
    ['sleeves', 'Sleeves'],
    ['decks', 'Quantidade de decks'],
    ['minigame', 'Pokémon capturados e batalhas'],
    ['membro', 'Data em que entrou no MyDeck'],
    ['estado', 'Estado (UF)'],
    ['bio', 'Bio'],
  ];
  const DEFAULT_SHOW = { nivel: true, conquistas: true, colecao: true, sleeves: true, decks: true, minigame: true, membro: true, estado: false, bio: true };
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

  // ── tiles do resumo ──
  function tiles(d, own) {
    const t = [];
    const go = (js) => own ? ` role="button" tabindex="0" data-go="${js}"` : '';
    if (d.cartas_unicas != null) t.push(`<div class="pf-tile"${go('fich')}><span class="pf-ti">${ico('layers')}</span><b>${n0(d.cartas_unicas)}</b><span>cartas diferentes</span><small>${n0(d.cartas_total)} no total · ${n0(d.colecoes)} coleç${d.colecoes == 1 ? 'ão' : 'ões'}</small></div>`);
    if (own && d.valor_colecao != null) t.push(`<div class="pf-tile"${go('dash')}><span class="pf-ti">${ico('coins')}</span><b>${Number(d.valor_colecao).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}</b><span>valor estimado</span><small>só você vê</small></div>`);
    if (d.ficharios != null) t.push(`<div class="pf-tile"${go('fich')}><span class="pf-ti">${ico('book')}</span><b>${n0(d.ficharios)}</b><span>fichários personalizados</span></div>`);
    if (d.decks != null) t.push(`<div class="pf-tile"${go('decks')}><span class="pf-ti">${ico('box')}</span><b>${n0(d.decks)}</b><span>decks</span></div>`);
    if (d.sleeves_unicos != null) t.push(`<div class="pf-tile"${go('sleeves')}><span class="pf-ti">${ico('folder')}</span><b>${n0(d.sleeves_unicos)}</b><span>sleeves diferentes</span><small>${n0(d.sleeves_total)} no total · ${n0(d.ficharios_sleeves)} fichário${d.ficharios_sleeves == 1 ? '' : 's'}</small></div>`);
    if (d.pkm_especies != null) t.push(`<div class="pf-tile"${go('wild')}><span class="pf-ti">${ico('pokeball')}</span><b>${n0(d.pkm_especies)}</b><span>espécies capturadas</span><small>${n0(d.pkm_capturas)} capturas no total</small></div>`);
    if (d.vitorias != null) {
      const tot = (d.vitorias || 0) + (d.derrotas || 0);
      t.push(`<div class="pf-tile"${go('wild')}><span class="pf-ti">${ico('bolt')}</span><b>${n0(d.vitorias)}<em> V</em> · ${n0(d.derrotas)}<em> D</em></b><span>batalhas</span><small>${tot ? Math.round(d.vitorias / tot * 100) + '% de vitórias' : 'nenhuma batalha ainda'}</small></div>`);
    }
    if (d.ilhas_pontos != null) t.push(`<div class="pf-tile"${go('ilhas')}><span class="pf-ti">${ico('map')}</span><b>${n0(d.ilhas_pontos)}</b><span>pontos nas Ilhas</span></div>`);
    if (d.conq_feitas != null) t.push(`<div class="pf-tile"${go('dash')}><span class="pf-ti">${ico('trophy')}</span><b>${n0(d.conq_feitas)}<em>/${n0(d.conq_total)}</em></b><span>conquistas</span><small>${n0(d.sets_completos)} set${d.sets_completos == 1 ? '' : 's'} completo${d.sets_completos == 1 ? '' : 's'}</small></div>`);
    if (own && d.dias_ativos != null) t.push(`<div class="pf-tile"><span class="pf-ti">${ico('calendar')}</span><b>${n0(d.dias_ativos)}</b><span>dias ativos</span><small>${n0(d.comentarios)} comentário${d.comentarios == 1 ? '' : 's'} no feed</small></div>`);
    return t.join('');
  }

  function conquistasHtml(d) {
    if (!Array.isArray(d.conq_recentes)) return '';
    const it = d.conq_recentes.map(a => `<li><span class="pf-ach-i">${E(a.i || '🏅')}</span><div><b>${E(a.t)}</b><small>${E(a.d || '')}</small></div><time>${a.em ? new Date(a.em).toLocaleDateString('pt-BR') : ''}</time></li>`).join('');
    return `<section class="pf-card"><h3>${ico('trophy', 16)} Conquistas recentes</h3>${it ? `<ul class="pf-ach">${it}</ul>` : '<p class="pf-empty">Nenhuma conquista ainda.</p>'}</section>`;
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
        ${d.is_public && d.public_token ? `<button type="button" class="pf-btn" data-act="share">${ico('share', 15)} Compartilhar</button>` : ''}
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
    return `<section class="pf-card pf-priv"><h3>${ico('lock', 16)} Privacidade</h3>
      <label class="pf-sw"><input type="checkbox" id="pf-public" ${d.is_public ? 'checked' : ''}><span class="pf-sw-ui"></span><span><b>Perfil público</b><small>Quem tiver o link vê só o que você marcar abaixo. E-mail, endereço, WhatsApp e valores nunca aparecem.</small></span></label>
      <div class="pf-show ${d.is_public ? '' : 'off'}">
        ${SHOW_OPTS.map(([k, l]) => `<label class="pf-chk"><input type="checkbox" data-show="${k}" ${sh[k] ? 'checked' : ''} ${d.is_public ? '' : 'disabled'}><span>${E(l)}</span></label>`).join('')}
      </div>
      ${link ? `<div class="pf-link"><input type="text" readonly value="${E(link)}" aria-label="Link do perfil público"><button type="button" class="pf-btn" data-act="copy">${ico('clipboard', 15)} Copiar</button></div>
      <div class="pf-link-acts"><button type="button" class="pf-lnk" data-act="preview">Ver como os outros veem</button><button type="button" class="pf-lnk" data-act="newlink">Gerar novo link</button></div>` : ''}
    </section>`;
  }

  function contaHtml() {
    const row = (act, ic, t, s) => `<button type="button" class="pf-row" data-act="${act}"><span class="pf-row-i">${ico(ic, 17)}</span><span><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span><span class="pf-row-go">›</span></button>`;
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const muted = localStorage.getItem('xp_muted') === '1';
    return `<section class="pf-card pf-conta"><h3>${ico('settings', 16)} Conta</h3>
      ${row('endereco', 'pin', 'Endereço e WhatsApp', 'Usados em leilões, rifas e envios')}
      ${row('notif', 'bell', 'Notificações', 'Avisos no site, no celular e por e-mail')}
      ${row('senha', 'lock', 'Trocar senha', '')}
      ${row('tema', dark ? 'sun' : 'moon', 'Tema', dark ? 'Escuro — tocar para usar o claro' : 'Claro — tocar para usar o escuro')}
      ${row('som', 'bell', 'Sons de XP', muted ? 'Desligados' : 'Ligados')}
      ${row('sair', 'undo', 'Sair da conta', '')}
      <div class="pf-legal"><a href="termos-de-uso.html">Termos de uso</a><a href="politica-privacidade.html">Política de privacidade</a></div>
    </section>`;
  }

  function renderOwn() {
    const d = st;
    root().innerHTML = `${heroHtml(d, true)}
      ${checklistHtml(d)}
      <h3 class="pf-sec">${ico('chart', 16)} Resumo</h3>
      <div class="pf-tiles">${tiles(d, true)}</div>
      <div class="pf-cols">
        <div>${conquistasHtml(d)}</div>
        <div>${privHtml(d)}${contaHtml()}</div>
      </div>`;
  }

  function renderPublic(d) {
    const logged = !!myUid();
    root().innerHTML = `<div class="pf-pub-tag">${ico('globe', 14)} Perfil de treinador no MyDeck</div>
      ${heroHtml(d, false)}
      ${tiles(d, false) ? `<h3 class="pf-sec">${ico('chart', 16)} Resumo</h3><div class="pf-tiles">${tiles(d, false)}</div>` : ''}
      ${conquistasHtml(d)}
      ${logged ? '' : `<section class="pf-card pf-cta"><b>Organize sua coleção também</b><p>Marque suas cartas, monte decks e fichários e capture Pokémon no MyDeck.</p><button type="button" class="pf-btn pf-btn-pri" data-act="signup">Criar conta grátis</button></section>`}`;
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
      sbClient.from('user_addresses').select('full_name,whatsapp').eq('user_id', myUid()).maybeSingle(),
    ]);
    if (error || !data) { renderMsg('Não foi possível carregar seu perfil agora. Tente de novo em instantes.'); return; }
    st = data;
    st._enderecoOk = !!(addr && addr.data && addr.data.full_name && addr.data.whatsapp);
    renderOwn();
    syncChip();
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
    document.querySelectorAll('#perfil-root [data-show]').forEach(c => { sh[c.dataset.show] = c.checked; });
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
  function openEdit(focusAvatar) {
    closeEd();
    const caps = Array.isArray(st.capturados) ? st.capturados : [];
    const m = document.createElement('div');
    m.id = 'pf-ed'; m.className = 'pf-ov';
    m.innerHTML = `<div class="pf-modal" role="dialog" aria-modal="true" aria-label="Editar perfil">
      <button type="button" class="pf-x" data-ed="close" aria-label="Fechar">${ico('x', 18)}</button>
      <h3>Editar perfil</h3>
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
      <div class="pf-f" id="pf-ed-avwrap"><span>Avatar <small>(Pokémon que você já capturou)</small></span>
        ${caps.length ? `<input id="pf-ed-busca" type="search" placeholder="Buscar Pokémon…" autocomplete="off">
          <div class="pf-avs" id="pf-ed-avs">
            <button type="button" class="pf-avo ${st.avatar_dex ? '' : 'sel'}" data-dex="" title="Sem avatar"><span class="pf-ini">${E(String(st.nome || '?').charAt(0).toUpperCase())}</span></button>
            ${caps.map(c => `<button type="button" class="pf-avo ${st.avatar_dex == c.dex ? 'sel' : ''}" data-dex="${Number(c.dex)}" data-n="${E(String(c.nome || '').toLowerCase())}" title="${E(c.nome)}"><img src="${sprite(c.dex)}" alt="" loading="lazy"></button>`).join('')}
          </div>` : `<p class="pf-empty">Você ainda não capturou nenhum Pokémon. Abra o minigame (botão 🎮 no canto) e capture o primeiro!</p>`}
      </div>
      <div class="pf-ed-foot"><button type="button" class="pf-btn" data-ed="close">Cancelar</button><button type="button" class="pf-btn pf-btn-pri" data-ed="save">Salvar</button></div>
    </div>`;
    document.body.appendChild(m);
    document.addEventListener('keydown', edKey);
    let dex = st.avatar_dex || null;
    m.addEventListener('click', async (e) => {
      if (e.target === m) { closeEd(); return; }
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
    if (focusAvatar) { const w = m.querySelector('#pf-ed-avwrap'); if (w) setTimeout(() => w.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50); }
    else m.querySelector('#pf-ed-nome').focus();
  }

  // ── navegação a partir dos tiles/checklist ──
  function goTo(k) {
    if (k === 'fich') { location.href = 'fichario-novo.html'; return; }
    if (k === 'decks') { location.href = 'decks.html'; return; }
    if (k === 'sleeves') { location.href = 'sleeves.html'; return; }
    if (k === 'ilhas') { location.href = 'ilhas/'; return; }
    if (k === 'dash' && typeof goToTab === 'function') { goToTab('dash'); return; }
    if (k === 'wild') { const l = document.querySelector('.wp-launcher'); if (l) l.click(); else say('Abra o minigame pelo botão 🎮 no canto da tela.', 'info'); return; }
    if (k === 'endereco' && typeof openProfileModal === 'function') openProfileModal(() => renderPerfil());
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); say('Link copiado.'); }
    catch (e) { const i = document.querySelector('#perfil-root .pf-link input'); if (i) { i.select(); document.execCommand('copy'); say('Link copiado.'); } }
  }

  async function onAct(a, el) {
    if (a === 'edit') return openEdit(false);
    if (a === 'avatar') return openEdit(true);
    if (a === 'login' || a === 'signup') { if (typeof _showAuth === 'function') { _showAuth(true); if (a === 'signup' && typeof authSwitchTab === 'function') authSwitchTab('signup'); } return; }
    if (a === 'copy') return copy(publicUrl(st.public_token));
    if (a === 'share') {
      const url = publicUrl(st.public_token);
      if (navigator.share) { try { await navigator.share({ title: 'Meu perfil no MyDeck', url }); } catch (e) { } return; }
      return copy(url);
    }
    if (a === 'preview') { location.hash = 'perfil/' + st.public_token; return; }
    if (a === 'newlink') {
      if (!confirm('Gerar um link novo? O link atual deixa de funcionar.')) return;
      const { data, error } = await sbClient.rpc('profile_new_link');
      if (error) return say(errMsg(error), 'error');
      st.public_token = data; renderOwn(); say('Link novo gerado.'); return;
    }
    if (a === 'endereco') return goTo('endereco');
    if (a === 'notif') { if (typeof notifOpenPanel === 'function') notifOpenPanel(); return; }
    if (a === 'senha') { if (typeof showNewPasswordModal === 'function') showNewPasswordModal(); return; }
    if (a === 'tema') { if (typeof toggleTheme === 'function') toggleTheme(); renderOwn(); return; }
    if (a === 'som') { if (typeof xpToggleMute === 'function') xpToggleMute(); else localStorage.setItem('xp_muted', localStorage.getItem('xp_muted') === '1' ? '0' : '1'); renderOwn(); return; }
    if (a === 'sair') { if (typeof signOut === 'function') signOut(); return; }
  }

  document.addEventListener('click', (e) => {
    const r = root(); if (!r || !r.contains(e.target)) return;
    const b = e.target.closest('[data-act],[data-go]'); if (!b) return;
    if (b.dataset.act) onAct(b.dataset.act, b); else goTo(b.dataset.go);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const b = e.target.closest && e.target.closest('#perfil-root .pf-tile[data-go]'); if (!b) return;
    e.preventDefault(); goTo(b.dataset.go);
  });
  document.addEventListener('change', (e) => {
    const r = root(); if (!r || !r.contains(e.target) || !st) return;
    if (e.target.id === 'pf-public') {
      const on = e.target.checked;
      save({ is_public: on, show: currentShow() }, true).then(ok => { if (ok) { renderOwn(); say(on ? 'Perfil público ativado.' : 'Perfil agora é só seu.'); } else e.target.checked = !on; });
      return;
    }
    if (e.target.dataset.show) {
      clearTimeout(saveT);
      saveT = setTimeout(() => save({ show: currentShow() }, true).then(ok => ok && say('Privacidade atualizada.')), 400);
    }
  });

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
  window.perfilOnAuth = function (user) {
    if (!user) st = null;
    wireChip();
    if (user) loadChipAvatar();
    if (document.getElementById('perfil')?.classList.contains('active')) renderPerfil();
  };
  document.addEventListener('DOMContentLoaded', wireChip);
})();
