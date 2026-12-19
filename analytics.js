// ================================================================
// MyDeck — Métricas de Uso (analytics.js)
// Criado 11/08/2026 a pedido do Eduardo: quais abas do site são mais
// acessadas, qual produto rastreado mais recebe clique rumo ao
// Mercado Livre (+ total geral de cliques), quem são os usuários mais
// ativos, e qual coleção o pessoal mais está montando.
//
// Depende de sbClient/currentUser/uid() (app.js) e isAdmin() (lojas.js).
// Precisa rodar analytics_setup.sql no Supabase antes de funcionar
// (cria tab_visits, ml_product_redirects e as funções admin_* usadas aqui).
// ================================================================

// ── REGISTRO DE VISITA POR ABA ─────────────────────────────────────
// 18/12/2026: quem não está logado também conta (log_anon_view, com um id aleatório só deste navegador).
// O banco ignora a chamada se houver alguém logado, então não conta em dobro.
function mdVisitorIdIdx() {
  try {
    let v = localStorage.getItem('md_vid');
    if (!v || !/^[0-9a-f-]{36}$/i.test(v)) { v = crypto.randomUUID ? crypto.randomUUID() : null; if (v) localStorage.setItem('md_vid', v); }
    return v;
  } catch (e) { return null; }
}
function logAnonTabVisit(tabId) {
  if (!sbClient || !tabId) return;
  const v = mdVisitorIdIdx(); if (!v) return;
  try { sbClient.rpc('log_anon_view', { p_visitor: v, p_tab: tabId }).then(function () {}, function () {}); } catch (e) {}
}
async function logTabVisit(tabId) {
  if (!sbClient || typeof uid !== 'function') return;
  const userId = uid();
  if (!tabId) return;
  if (!userId) { logAnonTabVisit(tabId); return; }
  const today = new Date().toISOString().slice(0, 10);
  try {
    await sbClient.from('tab_visits').upsert(
      { user_id: userId, tab_id: tabId, visit_date: today },
      { onConflict: 'user_id,tab_id,visit_date', ignoreDuplicates: true }
    );
  } catch (e) { /* silencioso — analytics nunca deve travar navegação */ }
}

// ── REGISTRO DE CLIQUE EM PRODUTO (rumo ao Mercado Livre) ──────────
// Chamado pelo onclick do card em lojas.js/renderProductCard. Dispara
// e deixa o link abrir normalmente — não bloqueia a navegação.
// CORRIGIDO 13/08/2026: o catch era .then(function(){},function(){}) —
// engolia QUALQUER erro (RLS, tabela/RPC ausente por analytics_setup.sql
// nunca ter rodado, sessão expirada) sem deixar rastro nenhum.
// RENOMEADO 19/08/2026 (logProductClick → logProductRedirect,
// ml_product_clicks → ml_product_redirects): bloqueadores de anúncio/
// privacidade (uBlock, AdGuard, Brave Shields etc.) derrubam qualquer
// requisição de rede cuja URL contenha a palavra "click" — e o insert
// ia pra /rest/v1/ml_product_clicks, então nem SAÍA do navegador.
// Confirmado nos Logs do Supabase: /rest/v1/tab_visits (outro evento
// de analytics) aparecia aos montes com 201; /rest/v1/ml_product_clicks
// tinha ZERO requisições, mesmo com cliques reais logado. Precisa
// rodar rename_clicks_to_redirects.sql no Supabase pra essa versão
// funcionar (renomeia tabela/policies/RPC).
function logProductRedirect(termId) {
  if (!termId) { console.warn('[analytics] logProductRedirect chamado sem termId'); return; }
  if (!sbClient) { console.warn('[analytics] logProductRedirect: sbClient indisponível'); return; }
  if (typeof uid !== 'function') { console.warn('[analytics] logProductRedirect: uid() indisponível'); return; }
  const userId = uid();
  if (!userId) { console.warn('[analytics] logProductRedirect: usuário não logado, clique não registrado (term_id=' + termId + ')'); return; }
  sbClient.from('ml_product_redirects').insert({ term_id: termId, user_id: userId }).then(
    function(res) {
      if (res && res.error) console.error('[analytics] falha ao gravar clique:', res.error.message, res.error);
    },
    function(err) { console.error('[analytics] falha ao gravar clique (exceção):', err); }
  );
}
// Alias de compatibilidade — caso algum onclick antigo em cache do
// navegador do usuário ainda chame o nome velho antes de recarregar.
function logProductClick(termId) { logProductRedirect(termId); }

// ── PAINEL ADMIN: ABAS MAIS ACESSADAS ───────────────────────────────
// ── PAINEL ADMIN: GAVETAS RECOLHÍVEIS (18/12/2026) ─────────────────
// Páginas mais acessadas, Coleções mais montadas e Usuários viraram gavetas no estilo das gavetas de
// coleções do fichário: cabeçalho com o total, linhas compactas por dentro. Abrir/fechar fica salvo.
// Só entram as páginas que existem hoje no site.
const ADMIN_PAGES = {
  inicio: 'Início', dash: 'Dashboard', fichario: 'Fichários', decks: 'Decks', sleeves: 'Sleeves', moedas: 'Moedas',
  links: 'Links compartilhados abertos', centralizacao: 'Centralização', perfil: 'Perfil', admin: 'Admin'
};
const ADMIN_PAGE_ICO = { inicio: 'home', dash: 'chart', fichario: 'book', decks: 'layers', sleeves: 'sleeve', moedas: 'moeda', links: 'share', centralizacao: 'target', perfil: 'user', admin: 'lock' };

function adminIco(name, size) {
  try { if (typeof MD_ICO === 'function' && MD_ICO_NAMES.indexOf(name) !== -1) return MD_ICO(name, { size: size || 18 }); } catch (e) {}
  return '<svg viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>';
}
function adminPageIco(tab) {
  const nav = document.querySelector('.tdesk-link[data-tab="' + tab + '"] svg');
  if (nav) { const c = nav.cloneNode(true); c.setAttribute('width', '18'); c.setAttribute('height', '18'); return c.outerHTML; }
  if (tab === 'perfil') return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
  return adminIco(ADMIN_PAGE_ICO[tab] || 'layers', 18);
}
function adminFmt(n) { return (Number(n) || 0).toLocaleString('pt-BR'); }

function adminDrawerOpen(key) { try { return localStorage.getItem('admin_drawer_' + key) === '1'; } catch (e) { return false; } }
function toggleAdminDrawer(key) {
  const el = document.querySelector('.adm-blk[data-drawer="' + key + '"]');
  if (!el) return;
  const open = !el.classList.contains('is-open');
  el.classList.toggle('is-open', open);
  const h = el.querySelector('.adm-blk-h'); if (h) h.setAttribute('aria-expanded', String(open));
  try { localStorage.setItem('admin_drawer_' + key, open ? '1' : '0'); } catch (e) {}
}
window.toggleAdminDrawer = toggleAdminDrawer;

function adminDrawer(key, title, countHtml, bodyHtml) {
  const open = adminDrawerOpen(key);
  return (
    '<div class="adm-blk' + (open ? ' is-open' : '') + '" data-drawer="' + key + '">' +
      '<button type="button" class="adm-blk-h" aria-expanded="' + open + '" onclick="toggleAdminDrawer(\'' + key + '\')">' +
        '<span class="adm-ch" aria-hidden="true"></span><span class="adm-t">' + title + '</span><span class="adm-n">' + countHtml + '</span>' +
      '</button>' +
      '<div class="adm-blk-b">' + bodyHtml + '</div>' +
    '</div>'
  );
}
function adminRow(icoHtml, name, small, value, pct) {
  return (
    '<div class="adm-row">' +
      '<span class="adm-ico">' + icoHtml + '</span>' +
      '<span class="adm-tx"><b>' + name + '</b><small>' + small + '</small>' +
        '<span class="adm-mini"><i style="width:' + Math.max(2, Math.min(100, pct)) + '%"></i></span></span>' +
      '<span class="adm-val">' + value + '</span>' +
    '</div>'
  );
}

async function renderAdminTabStats() {
  const holder = document.getElementById('admin-tab-analytics-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }
  holder.innerHTML = '<div class="admin-stats-loading">Carregando páginas...</div>';
  const { data, error } = await sbClient.rpc('admin_tab_stats', { days: 30 });
  if (error) { holder.innerHTML = adminDrawer('paginas', 'Páginas mais acessadas', '', '<div class="adm-empty">Erro ao carregar (' + esc(error.message) + ')</div>'); return; }

  // todas as páginas do site aparecem, mesmo sem visitas ainda (Decks e Sleeves começaram a contar em 18/12/2026)
  const byTab = {};
  (data || []).forEach(function (r) { byTab[r.tab_id] = r; });
  const rows = Object.keys(ADMIN_PAGES).map(function (k) {
    const r = byTab[k] || {};
    const logged = Number(r.total) || 0, anon = Number(r.anon_total) || 0;
    return { tab_id: k, logged: logged, anon: anon, sum: logged + anon,
      recent: (Number(r.recent) || 0) + (Number(r.anon_recent) || 0),
      people: Number(r.unique_users) || 0, visitors: Number(r.anon_visitors) || 0 };
  }).sort(function (a, b) { return b.sum - a.sum; });
  const total = rows.reduce(function (t, r) { return t + r.sum; }, 0);
  const max = Math.max.apply(null, [0].concat(rows.map(function (r) { return r.sum; })));
  const body = rows.map(function (r) {
      const parts = [adminFmt(r.logged) + ' logados', adminFmt(r.anon) + ' sem login', adminFmt(r.recent) + ' em 30 dias'];
      if (!r.sum) parts.splice(0, 3, 'Ainda sem visitas registradas');
      return adminRow(adminPageIco(r.tab_id), esc(ADMIN_PAGES[r.tab_id]), parts.join(' · '), adminFmt(r.sum), max ? r.sum / max * 100 : 0);
    }).join('') +
    '<div class="adm-foot">Uma visita por pessoa, por dia, por página. Quem não está logado é contado pelo navegador, sem dados pessoais. Visitas sem login, Decks e Sleeves começaram a contar em 18/12/2026; Moedas e links compartilhados abertos (por quem recebeu o link), em 19/12/2026.</div>';
  holder.innerHTML = adminDrawer('paginas', 'Páginas mais acessadas', '<b>' + adminFmt(total) + '</b> visitas', body);
}

function adminSetInfo(id) {
  let entry = null;
  try { if (typeof SET_CATALOG !== 'undefined') entry = SET_CATALOG.find(function (s) { return s.id === id; }); } catch (e) {}
  const label = entry ? String(entry.label || '') : '';
  const parts = label.split(' — ');
  const name = parts.length > 1 ? parts.slice(1).join(' — ') : (label || String(id).toUpperCase());
  const head = parts[0] || '';
  const m = head.match(/^([^(]+)\(([^)]+)\)/);
  let sigla = '';
  try { if (typeof LMT_CODES !== 'undefined' && LMT_CODES[id]) sigla = LMT_CODES[id]; } catch (e) {}
  const code = m ? m[1].trim() : (head || String(id).toUpperCase());
  if (!sigla && m) sigla = m[2].trim();
  const siglaTxt = sigla && sigla !== code ? sigla + ' · ' + code : code;
  let hasImg = false;
  try { hasImg = id === 'cel30' || (typeof LMT_CODES !== 'undefined' && !!LMT_CODES[id]); } catch (e) {}
  return { name: name, sigla: siglaTxt, img: hasImg ? 'site-imagens/colecoes/' + id + '.png' : '' };
}

async function renderAdminSetDistribution() {
  const holder = document.getElementById('admin-set-distribution-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }
  holder.innerHTML = '<div class="admin-stats-loading">Carregando coleções...</div>';
  const { data, error } = await sbClient.rpc('admin_set_distribution');
  if (error) { holder.innerHTML = adminDrawer('colecoes', 'Coleções mais montadas', '', '<div class="adm-empty">Erro ao carregar (' + esc(error.message) + ')</div>'); return; }

  const rows = (data || []).filter(function (r) { return r.set_id && /^[a-z0-9]{2,20}$/i.test(r.set_id); });
  const max = rows.length ? Math.max.apply(null, rows.map(function (r) { return Number(r.collectors) || 0; })) : 0;
  const body = rows.length
    ? '<input class="adm-search" type="search" placeholder="Buscar coleção" oninput="filterAdminDrawer(this)">' +
      rows.map(function (r) {
        const s = adminSetInfo(r.set_id);
        const ico = s.img ? '<img alt="" loading="lazy" decoding="async" src="' + esc(s.img) + '">' : adminIco('layers', 18);
        return adminRow(ico, esc(s.name), esc(s.sigla) + ' · ' + adminFmt(r.cards_marked) + ' cartas marcadas',
          adminFmt(r.collectors), max ? r.collectors / max * 100 : 0).replace('class="adm-row"', 'class="adm-row" data-find="' + esc((s.name + ' ' + s.sigla + ' ' + r.set_id).toLowerCase()) + '"');
      }).join('') + '<div class="adm-foot">Número à direita: quantas pessoas marcaram cartas da coleção.</div>'
    : '<div class="adm-empty">Nenhuma carta marcada ainda.</div>';
  holder.innerHTML = adminDrawer('colecoes', 'Coleções mais montadas', '<b>' + rows.length + '</b> coleções', body);
}

function filterAdminDrawer(inp) {
  const q = String(inp.value || '').trim().toLowerCase();
  inp.parentNode.querySelectorAll('.adm-row').forEach(function (r) { r.hidden = !!q && (r.dataset.find || '').indexOf(q) === -1; });
}
window.filterAdminDrawer = filterAdminDrawer;

// ── PAINEL ADMIN: USUÁRIOS (com banimento) ─────────────────────────
// Banir: só admins e quem tem a permissão de Moderação. O botão é só atalho; quem decide é a função de borda
// admin-ban-user + mod_ban_set no banco (não bane a si mesmo, admins nem equipe).
let adminUsersRows = [], adminUsersSort = { key: 'last_seen', dir: -1 }, adminUsersLimit = 25, adminUsersQuery = '';

function canBanUsers() {
  return (typeof isAdminEditor === 'function' && isAdminEditor()) || (typeof hasPerm === 'function' && hasPerm('moderacao'));
}

function adminUsersFiltered() {
  const q = adminUsersQuery.trim().toLowerCase();
  const rows = adminUsersRows.filter(function (u) {
    if (q === 'banidos') return !!u.banned;
    return !q || String(u.email || '').toLowerCase().indexOf(q) !== -1;
  });
  const k = adminUsersSort.key, d = adminUsersSort.dir;
  rows.sort(function (a, b) {
    let x = a[k], y = b[k];
    if (k === 'last_seen' || k === 'signed_up_at') { x = x ? new Date(x).getTime() : 0; y = y ? new Date(y).getTime() : 0; }
    else if (k === 'email') { x = String(x || '').toLowerCase(); y = String(y || '').toLowerCase(); return x < y ? -d : (x > y ? d : 0); }
    else { x = +x || 0; y = +y || 0; }
    return (x - y) * d;
  });
  return rows;
}

function adminUsersRender() {
  const holder = document.getElementById('admin-userlist-body');
  if (!holder) return;
  const all = adminUsersFiltered();
  const rows = all.slice(0, adminUsersLimit);
  const mod = canBanUsers();
  const arrow = function (k) { return adminUsersSort.key === k ? (adminUsersSort.dir === 1 ? ' ↑' : ' ↓') : ''; };
  const th = function (k, label) { return '<th class="adm-th" onclick="adminUsersSortBy(\'' + k + '\')">' + label + arrow(k) + '</th>'; };
  const rowsHtml = rows.map(function (u) {
    const signup = u.signed_up_at ? new Date(u.signed_up_at).toLocaleDateString('pt-BR') : '-';
    const lastSeen = u.last_seen ? new Date(u.last_seen + 'T12:00:00').toLocaleDateString('pt-BR') : 'nunca voltou';
    const id = esc(u.user_id);
    let act = '';
    if (mod && !u.is_team && u.user_id !== uid()) {
      act = u.banned
        ? '<button class="adm-ban adm-unban" onclick="adminBanUser(\'' + id + '\', false)">Desbanir</button>'
        : '<button class="adm-ban" onclick="adminBanUser(\'' + id + '\', true)">Banir</button>';
    }
    return '<tr' + (u.banned ? ' class="adm-banned"' : '') + '>' +
      '<td class="adm-email">' + esc(u.email || '(sem e-mail)') +
        (u.banned ? ' <span class="adm-tag" title="' + esc(u.ban_reason || 'Sem motivo informado') + '">Banido</span>' : '') +
        (u.is_team ? ' <span class="adm-tag adm-tag-team">Equipe</span>' : '') + '</td>' +
      '<td>' + signup + '</td><td>' + lastSeen + '</td><td>' + adminFmt(u.cards_collected) + '</td><td>' + adminFmt(u.decks_count) + '</td>' +
      (mod ? '<td class="adm-act">' + act + '</td>' : '') + '</tr>';
  }).join('');
  const cols = mod ? 6 : 5;
  holder.innerHTML =
    '<div class="adm-table-wrap"><table class="admin-users-table" id="admin-users-table"><thead><tr>' +
      th('email', 'E-mail') + th('signed_up_at', 'Cadastro') + th('last_seen', 'Última visita') + th('cards_collected', 'Cartas') + th('decks_count', 'Decks') +
      (mod ? '<th></th>' : '') +
    '</tr></thead><tbody>' + (rowsHtml || '<tr><td colspan="' + cols + '">Nenhum usuário encontrado.</td></tr>') + '</tbody></table></div>' +
    '<div class="adm-foot">Mostrando ' + rows.length + ' de ' + all.length +
      (all.length > rows.length ? ' · <a href="#" onclick="adminUsersMore();return false">mostrar mais 25</a>' : '') + '</div>';
}
function adminUsersSortBy(key) {
  adminUsersSort = { key: key, dir: adminUsersSort.key === key ? -adminUsersSort.dir : (key === 'email' ? 1 : -1) };
  adminUsersLimit = 25;
  adminUsersRender();
}
function adminUsersMore() { adminUsersLimit += 25; adminUsersRender(); }

async function renderAdminUserList() {
  const holder = document.getElementById('admin-userlist-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }
  holder.innerHTML = '<div class="admin-stats-loading">Carregando usuários...</div>';
  const { data, error } = await sbClient.rpc('admin_list_users');
  if (error) { holder.innerHTML = adminDrawer('usuarios', 'Usuários', '', '<div class="adm-empty">Erro ao carregar (' + esc(error.message) + ')</div>'); return; }

  adminUsersRows = data || [];
  adminUsersLimit = 25; adminUsersQuery = '';
  const banned = adminUsersRows.filter(function (u) { return u.banned; }).length;
  const body = adminUsersRows.length
    ? '<input id="admin-userlist-search" class="adm-search" type="search" placeholder="Filtrar por e-mail (ou digite banidos)" oninput="filterAdminUserList(this.value)">' +
      '<div id="admin-userlist-body"></div>'
    : '<div class="adm-empty">Nenhum usuário ainda.</div>';
  holder.innerHTML = adminDrawer('usuarios', 'Usuários',
    '<b>' + adminFmt(adminUsersRows.length) + '</b>' + (banned ? ' · ' + banned + (banned === 1 ? ' banido' : ' banidos') : ''), body);
  if (adminUsersRows.length) adminUsersRender();
}

function filterAdminUserList(query) {
  adminUsersQuery = query || '';
  adminUsersLimit = 25;
  adminUsersRender();
}

async function adminBanUser(userId, ban) {
  if (!canBanUsers()) return;
  const u = adminUsersRows.find(function (x) { return x.user_id === userId; });
  if (!u) return;
  let reason = null;
  if (ban) {
    reason = prompt('Banir ' + (u.email || 'esta conta') + '?\n\nA pessoa não consegue mais entrar no site (quem estiver conectado sai em até 1 hora).\n\nMotivo (opcional, só a equipe vê):', '');
    if (reason === null) return;
  } else if (!confirm('Desbanir ' + (u.email || 'esta conta') + '? A pessoa volta a poder entrar no site.')) return;

  try {
    const { data, error } = await sbClient.functions.invoke('admin-ban-user', { body: { user_id: userId, ban: !!ban, reason: reason ? String(reason).slice(0, 300) : null } });
    let msg = data && data.error;
    if (error && !msg) {
      try { const j = error.context && typeof error.context.json === 'function' ? await error.context.json() : null; msg = j && j.error; } catch (e) {}
    }
    if (error || !data || !data.ok) { alert(msg || 'Não foi possível concluir. Tente de novo.'); return; }
  } catch (e) { alert('Não foi possível concluir. Tente de novo.'); return; }
  if (typeof toast === 'function') toast(ban ? 'Conta banida.' : 'Conta desbanida.');
  renderAdminUserList();
  if (typeof renderAdminStats === 'function') renderAdminStats();
}
window.adminBanUser = adminBanUser;

// ── HOOKS ────────────────────────────────────────────────────────
(function hookAnalyticsIntoApp() {
  function tryHook() {
    if (typeof window.go !== 'function') { setTimeout(tryHook, 50); return; }
    const originalGo = window.go;
    window.go = function (id, el) {
      originalGo(id, el);
      logTabVisit(id);
      // GA4 (04/09/2026): pageview virtual por aba. Sem isso o gtag só
      // disparava 1x por sessão (config no boot) — trocar de aba aqui é
      // tudo client-side, então o GA nunca via Fichário/Leilão/etc.
      // separado da Início. Mesmo gate de window.go, sem exigir login
      // (diferente do logTabVisit acima) — GA já sabe filtrar por evento.
      if (typeof gtag === 'function') {
        gtag('event', 'page_view', {
          page_title: document.title,
          page_location: location.href,
          page_path: '/' + id
        });
      }
    };
    // a primeira aba aberta (antes deste gancho existir) também conta
    setTimeout(function () {
      const pane = document.querySelector('#pg-app .pane.active');
      if (pane && pane.id) logTabVisit(pane.id);
    }, 2500);
  }
  tryHook();
})();
