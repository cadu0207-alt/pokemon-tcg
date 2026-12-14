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

// Nomes amigáveis pra cada aba — bate com os ids dos <div class="pane">
// em index.html (o mesmo id passado pra go(id, el)).
const TAB_LABELS = {
  dash: '📊 Dashboard',
  fichario: '📚 Fichário',
  gastos: '💸 Gastos',
  cartas: '📈 Compra/Venda',
  preco: '💰 Preço Justo',
  lojas: '🔎 Busca de Promoções ML',
  mk: '🧸 Loja Toybox',
  mercado: '🏪 Lojas Confiáveis',
  positivo: '✅ Cadastro Positivo',
  iniciantes: '🔰 Iniciantes',
  centralizacao: '🎯 Avaliação de Centralização',
  admin: '🔐 Admin'
};

// ── REGISTRO DE VISITA POR ABA ─────────────────────────────────────
async function logTabVisit(tabId) {
  if (!sbClient || typeof uid !== 'function') return;
  const userId = uid();
  if (!userId || !tabId) return;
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
function barRowHtml(label, value, maxValue, extra) {
  const pct = maxValue > 0 ? Math.max(4, Math.round((value / maxValue) * 100)) : 0;
  return (
    '<div class="admin-bar-row">' +
      '<div class="admin-bar-lbl">' + label + '</div>' +
      '<div class="admin-bar-track"><div class="admin-bar-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="admin-bar-val">' + value + (extra ? ' <span style="opacity:.6">' + extra + '</span>' : '') + '</div>' +
    '</div>'
  );
}

async function renderAdminTabStats() {
  const holder = document.getElementById('admin-tab-analytics-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando abas mais acessadas...</div>';

  const { data, error } = await sbClient.rpc('admin_tab_stats', { days: 30 });
  if (error) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">📍 Abas Mais Acessadas</div>' +
      '<div class="admin-stats-loading">Erro ao carregar — rodou o analytics_setup.sql no Supabase? (' + error.message + ')</div>';
    return;
  }

  const rows = (data || []).slice().sort(function(a, b) { return b.total - a.total; });
  if (!rows.length) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">📍 Abas Mais Acessadas</div>' +
      '<div class="admin-stats-loading">Ainda sem dados — vai se preenchendo conforme o pessoal navega pelas abas.</div>';
    return;
  }

  const maxTotal = Math.max.apply(null, rows.map(function(r) { return r.total; }));
  const barsHtml = rows.map(function(r) {
    const label = TAB_LABELS[r.tab_id] || r.tab_id;
    // tab_id/set_id vêm de linhas gravadas pelo próprio usuário: sempre esc() antes do innerHTML.
    return barRowHtml(esc(label), r.total, maxTotal, r.recent + ' nos últ. 30d · ' + r.unique_users + ' usuário(s)');
  }).join('');

  holder.innerHTML =
    '<div class="sec-title" style="margin-top:28px">📍 Abas Mais Acessadas</div>' +
    '<div class="admin-stats-loading" style="margin-bottom:10px">Contagem por usuário logado, 1x por dia por aba — a partir de 11/08/2026.</div>' +
    '<div class="admin-bars">' + barsHtml + '</div>';
}

// ── PAINEL ADMIN: PRODUTOS MAIS CLICADOS (Mercado Livre) ───────────
// RENOMEADA 19/08/2026 (renderAdminProductClicks → renderAdminProductRedirects,
// admin-product-clicks-wrap → admin-product-redirects-wrap,
// admin_product_click_stats → admin_product_redirect_stats): mesma
// causa do logProductRedirect acima — "click" na URL da RPC também
// cai em filtro de bloqueador. Ver comentário em logProductRedirect.
async function renderAdminProductRedirects() {
  const holder = document.getElementById('admin-product-redirects-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando cliques...</div>';

  const { data, error } = await sbClient.rpc('admin_product_redirect_stats', { days: 30 });
  if (error) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">🛒 Cliques rumo ao Mercado Livre</div>' +
      '<div class="admin-stats-loading">Erro ao carregar — rodou o analytics_setup.sql no Supabase? (' + error.message + ')</div>';
    return;
  }

  const s = data || {};
  const items = (s.items || []).slice(0, 15);

  const totalsHtml =
    '<div class="admin-stats-grid" style="margin-bottom:14px">' +
      '<div class="admin-stat-card"><div class="admin-stat-value">' + (s.total_clicks ?? 0) + '</div><div class="admin-stat-label">Cliques totais p/ ML</div></div>' +
      '<div class="admin-stat-card"><div class="admin-stat-value">' + (s.total_clicks_recent ?? 0) + '</div><div class="admin-stat-label">Cliques (30 dias)</div></div>' +
    '</div>';

  if (!items.length) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">🛒 Cliques rumo ao Mercado Livre</div>' +
      totalsHtml +
      '<div class="admin-stats-loading">Nenhum clique registrado ainda.</div>';
    return;
  }

  const maxClicks = Math.max.apply(null, items.map(function(i) { return i.clicks; }));
  const barsHtml = items.map(function(i) {
    const label = esc(i.label || 'produto removido') + (i.collection ? ' <span style="opacity:.55">· ' + esc(i.collection) + '</span>' : '');
    return barRowHtml(label, i.clicks, maxClicks, i.clicks_recent + ' nos últ. 30d');
  }).join('');

  holder.innerHTML =
    '<div class="sec-title" style="margin-top:28px">🛒 Cliques rumo ao Mercado Livre</div>' +
    totalsHtml +
    '<div class="admin-bars">' + barsHtml + '</div>';
}

// ── PAINEL ADMIN: DISTRIBUIÇÃO POR COLEÇÃO/SET ─────────────────────
async function renderAdminSetDistribution() {
  const holder = document.getElementById('admin-set-distribution-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando coleções...</div>';

  const { data, error } = await sbClient.rpc('admin_set_distribution');
  if (error) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">📚 Coleções Mais Montadas</div>' +
      '<div class="admin-stats-loading">Erro ao carregar — rodou o analytics_setup.sql no Supabase? (' + error.message + ')</div>';
    return;
  }

  const rows = data || [];
  if (!rows.length) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">📚 Coleções Mais Montadas</div>' +
      '<div class="admin-stats-loading">Nenhuma carta marcada ainda.</div>';
    return;
  }

  const maxCollectors = Math.max.apply(null, rows.map(function(r) { return r.collectors; }));
  const barsHtml = rows.map(function(r) {
    return barRowHtml(esc(r.set_id), r.collectors, maxCollectors, r.cards_marked + ' carta(s) marcada(s)');
  }).join('');

  holder.innerHTML =
    '<div class="sec-title" style="margin-top:28px">📚 Coleções Mais Montadas <span style="opacity:.6;font-size:11px">(por nº de colecionadores)</span></div>' +
    '<div class="admin-bars">' + barsHtml + '</div>';
}

// ── PAINEL ADMIN: USUÁRIOS ──────────────────────────────────────────
// Lista de usuários (17/10/2026): ordena clicando no cabeçalho e mostra 25 por vez ("mostrar mais") — com 200+ contas a
// tabela inteira virava uma rolagem enorme, sem como achar quem voltou recentemente ou quem tem mais cartas.
let adminUsersRows = [], adminUsersSort = { key: 'last_seen', dir: -1 }, adminUsersLimit = 25, adminUsersQuery = '';

function adminUsersFiltered() {
  const q = adminUsersQuery.trim().toLowerCase();
  const rows = adminUsersRows.filter(function (u) { return !q || String(u.email || '').toLowerCase().indexOf(q) !== -1; });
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
  const arrow = function (k) { return adminUsersSort.key === k ? (adminUsersSort.dir === 1 ? ' ▲' : ' ▼') : ''; };
  const th = function (k, label) { return '<th style="cursor:pointer" onclick="adminUsersSortBy(\'' + k + '\')">' + label + arrow(k) + '</th>'; };
  const rowsHtml = rows.map(function (u) {
    const signup = u.signed_up_at ? new Date(u.signed_up_at).toLocaleDateString('pt-BR') : '-';
    const lastSeen = u.last_seen ? new Date(u.last_seen).toLocaleDateString('pt-BR') : 'nunca voltou';
    return '<tr><td>' + esc(u.email || '(sem e-mail)') + '</td><td>' + signup + '</td><td>' + lastSeen + '</td><td>' + (u.cards_collected ?? 0) + '</td><td>' + (u.purchases_count ?? 0) + '</td></tr>';
  }).join('');
  holder.innerHTML =
    '<div style="overflow-x:auto"><table class="admin-users-table" id="admin-users-table"><thead><tr>' +
      th('email', 'E-mail') + th('signed_up_at', 'Cadastro') + th('last_seen', 'Última visita') + th('cards_collected', 'Cartas') + th('purchases_count', 'Compras') +
    '</tr></thead><tbody>' + (rowsHtml || '<tr><td colspan="5">Nenhum usuário encontrado.</td></tr>') + '</tbody></table></div>' +
    '<div class="admin-stats-loading" style="margin-top:8px">Mostrando ' + rows.length + ' de ' + all.length +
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
  if (error) {
    holder.innerHTML =
      '<div class="sec-title" style="margin-top:28px">👥 Usuários</div>' +
      '<div class="admin-stats-loading">Erro ao carregar — rodou o analytics_setup.sql no Supabase? (' + esc(error.message) + ')</div>';
    return;
  }

  adminUsersRows = data || [];
  adminUsersLimit = 25; adminUsersQuery = '';
  if (!adminUsersRows.length) {
    holder.innerHTML = '<div class="sec-title" style="margin-top:28px">👥 Usuários</div><div class="admin-stats-loading">Nenhum usuário ainda.</div>';
    return;
  }

  holder.innerHTML =
    '<div class="sec-title" style="margin-top:28px">👥 Usuários <span style="opacity:.6;font-size:11px">(' + adminUsersRows.length + ')</span></div>' +
    '<input id="admin-userlist-search" placeholder="🔎 Filtrar por e-mail..." oninput="filterAdminUserList(this.value)" style="width:100%;box-sizing:border-box;margin:8px 0 12px;padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font:inherit">' +
    '<div id="admin-userlist-body"></div>';
  adminUsersRender();
}

function filterAdminUserList(query) {
  adminUsersQuery = query || '';
  adminUsersLimit = 25;
  adminUsersRender();
}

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
  }
  tryHook();
})();
