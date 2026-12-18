// ================================================================
// MyDeck — Painel Admin unificado (admin_panel.js)
// Criado 11/08/2026 a pedido do Eduardo: antes, as ferramentas de admin
// (estatísticas do site, mensagens de usuários, publicar atualização,
// aprovar Loja Confiável, aprovar Cadastro Positivo, cadastrar produto/
// cupom do Mercado Livre) ficavam ESPALHADAS e MISTURADAS dentro das
// abas públicas (Dashboard, Lojas & Ofertas, Lojas Confiáveis, Cadastro
// Positivo) — só escondidas por isAdmin(), mas ainda ocupando o mesmo
// espaço/DOM que qualquer usuário comum carregava.
//
// Este arquivo NÃO reimplementa nada — só:
//   1. Mostra/esconde a aba "🔐 Admin" (nav-tab-admin) conforme isAdmin().
//   2. Quando a aba abre, chama as funções de render que já existiam
//      espalhadas pelos outros arquivos, agora todas escritas dentro dos
//      containers que moraram pra dentro da aba Admin (index.html):
//        admin-stats-wrap    → admin_stats.js      (renderAdminStats)
//        admin-feedback-wrap → feedback.js         (renderAdminFeedback)
//        admin-updates-wrap  → updates.js           (renderUpdatesAdminForm)
//        mkt-pending-wrap    → marketplace.js       (renderStoreLists)
//        pc-pending-wrap     → positivo.js          (renderPositiveLists)
//        lojas-admin         → lojas_admin_collapse.js (renderAdminPanel)
//
// Depende de isAdmin() (lojas.js) e _updateUserChip()/go() (app.js) já
// definidos — precisa carregar por último, depois de todos os arquivos
// acima.
// ================================================================

function updateAdminTabVisibility() {
  const btn = document.getElementById('nav-tab-admin');
  if (!btn) return;
  const show = typeof isAdmin === 'function' && isAdmin();
  btn.style.display = show ? '' : 'none';
  // ESPELHO 12/08/2026: mesmo toggle no botão "🔐 Admin" do menu desktop novo.
  const deskBtn = document.getElementById('desk-tab-admin');
  if (deskBtn) deskBtn.style.display = show ? '' : 'none';
  // ESPELHO 29/08/2026: mesmo toggle no item "Admin" dentro da folha "Mais"
  // do menu mobile novo (.msheet).
  const sheetBtn = document.getElementById('msheet-tab-admin');
  if (sheetBtn) sheetBtn.style.display = show ? '' : 'none';
  if (!show) {
    // Se por algum motivo a aba Admin estava ativa (ex: sessão expirou/
    // trocou de conta) e o usuário deixou de ser admin, volta pro Dashboard
    // em vez de deixar uma aba vazia e inacessível ativa.
    const pane = document.getElementById('admin');
    if (pane && pane.classList.contains('active') && typeof goToTab === 'function') {
      goToTab('dash');
    }
  }
}

// ================================================================
// Seções colapsáveis da aba Admin (23/08/2026)
// Pedido do Eduardo: cada bloco poder minimizar. Generaliza o mesmo
// padrão de header clicável + corpo escondido que lojas_admin_collapse.js
// já usa nos cards de produto — aqui aplicado à seção inteira (ver
// os wrappers .admin-section no index.html).
//
// Regra de abertura ao entrar na aba: se o Eduardo já decidiu manualmente
// pra essa seção (tem valor salvo no localStorage), respeita a escolha
// dele. Senão, abre sozinha só quem tiver pendência (badge > 0) — o
// resto nasce fechado. Os módulos que carregam pendências (feedback.js,
// marketplace.js, positivo.js) expõem a contagem em window.__adminXxx
// antes de renderAdminTab() chegar em applyAdminSectionStates().
// ================================================================

const ADMIN_SECTION_PENDING_VAR = {
  overview: '__adminOverviewPending',
  feedback: '__adminFeedbackUnread'
};

function adminSectionStorageKey(key) { return 'admin_sec_open_' + key; }

function toggleAdminSection(key) {
  const el = document.getElementById('asec-' + key);
  if (!el) return;
  const open = !el.classList.contains('admin-sec-open');
  el.classList.toggle('admin-sec-open', open);
  try { localStorage.setItem(adminSectionStorageKey(key), open ? '1' : '0'); } catch (e) { /* localStorage indisponível — ignora */ }
  if (open && typeof adminLoadSection === 'function') adminLoadSection(key);
}
window.toggleAdminSection = toggleAdminSection;

// abre uma seção (e rola até ela) — usado pelos atalhos da Visão Geral
function openAdminSection(key) {
  const el = document.getElementById('asec-' + key);
  if (!el) return;
  el.classList.add('admin-sec-open');
  try { localStorage.setItem(adminSectionStorageKey(key), '1'); } catch (e) { /* ignora */ }
  if (typeof adminLoadSection === 'function') adminLoadSection(key);
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.openAdminSection = openAdminSection;

function setAdminSectionBadge(key, count) {
  const el = document.getElementById('asec-badge-' + key);
  if (!el) return;
  if (count > 0) {
    el.textContent = count;
    el.style.display = 'flex';
  } else {
    el.textContent = '';
    el.style.display = 'none';
  }
}

function applyAdminSectionStates() {
  document.querySelectorAll('.admin-section').forEach(function (el) {
    const key = el.id.replace(/^asec-/, '');
    const pendingVar = ADMIN_SECTION_PENDING_VAR[key];
    const pendingCount = pendingVar ? (window[pendingVar] || 0) : 0;
    setAdminSectionBadge(key, pendingCount);

    let stored = null;
    try { stored = localStorage.getItem(adminSectionStorageKey(key)); } catch (e) { /* ignora */ }
    // a Visão Geral nasce aberta (é a tela inicial do painel); as demais só abrem sozinhas se houver pendência
    const open = stored !== null ? stored === '1' : (key === 'overview' ? true : pendingCount > 0);
    // Lojas Confiáveis e Cadastro Positivo saíram do menu (17/10/2026): a seção só aparece enquanto houver pendência
    el.classList.toggle('admin-sec-open', open);
  });
}

// ── CARGA SOB DEMANDA (17/10/2026) ────────────────────────────────────────────────────────────────────────
// Antes, abrir a aba Admin disparava ~9 consultas de uma vez (inclusive as de Lojas Confiáveis e Cadastro Positivo, recursos
// já aposentados), mesmo com todas as seções recolhidas. Agora só a Visão Geral carrega ao entrar; cada seção carrega na
// primeira vez que é aberta (e de novo a cada visita à aba). Os selos de pendência vêm da Visão Geral (1 consulta só).
const ADMIN_SECTION_LOADERS = {
  staff: async function () { if (typeof renderStaffAccessPanel === 'function') renderStaffAccessPanel(); },
  stats: async function () {
    if (typeof renderAdminStats === 'function') renderAdminStats();
    if (typeof renderAdminTabStats === 'function') renderAdminTabStats();
    if (typeof renderAdminSetDistribution === 'function') renderAdminSetDistribution();
    if (typeof renderAdminUserList === 'function') renderAdminUserList();
  },
  feedback: async function () { if (typeof renderAdminFeedback === 'function') renderAdminFeedback(); },
  updates: async function () { if (typeof renderUpdatesAdminForm === 'function') renderUpdatesAdminForm(); },
  inicio: async function () { if (typeof renderHomeContentAdmin === 'function') renderHomeContentAdmin(); }
};

async function adminLoadSection(key) {
  const el = document.getElementById('asec-' + key);
  const loader = ADMIN_SECTION_LOADERS[key];
  if (!el || !loader || el.dataset.loaded === '1') return;
  el.dataset.loaded = '1';
  try { await loader(); } catch (e) { console.error('[admin] seção ' + key, e); el.dataset.loaded = ''; }
}
window.adminLoadSection = adminLoadSection;

async function renderAdminTab() {
  if (typeof isAdmin !== 'function' || !isAdmin()) {
    // Segurança extra: mesmo que alguém force go('admin', ...) via console,
    // os containers ficam vazios pra quem não é o Eduardo.
    ['admin-overview-wrap', 'admin-stats-wrap', 'admin-tab-analytics-wrap', 'admin-product-redirects-wrap',
     'admin-set-distribution-wrap', 'admin-userlist-wrap', 'admin-feedback-wrap',
     'admin-updates-wrap', 'home-content-admin-wrap', 'lojas-admin', 'mkt-pending-list', 'pc-pending-list',
     'staff-access-wrap']
      .forEach(function (id) { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
    return;
  }

  // nova visita à aba: tudo volta a "não carregado" (as seções abertas recarregam já, as fechadas só quando abrirem)
  document.querySelectorAll('.admin-section').forEach(function (el) { el.dataset.loaded = ''; });

  // a Visão Geral abastece os selos de pendência (mensagens, Lojas Confiáveis, Cadastro Positivo) numa consulta só
  if (typeof renderAdminOverview === 'function') {
    try { await renderAdminOverview(); } catch (e) { console.error('[admin] visão geral', e); }
  }
  applyAdminSectionStates();
  document.querySelectorAll('.admin-section.admin-sec-open').forEach(function (el) {
    adminLoadSection(el.id.replace(/^asec-/, ''));
  });
}

(function hookAdminTabVisibility() {
  function tryHook() {
    if (typeof window._updateUserChip !== 'function') { setTimeout(tryHook, 50); return; }
    const original = window._updateUserChip;
    window._updateUserChip = function (user) {
      original(user);
      updateAdminTabVisibility();
    };
    // Cobre o caso de já estar logado quando este arquivo carrega.
    updateAdminTabVisibility();
  }
  tryHook();
})();

// 18/12/2026: a página de Admin não mostra emojis (pedido da Alice). Qualquer texto que chegue nela —
// dos módulos ou do banco — passa por aqui; campos de digitação ficam intactos.
(function adminSemEmojis() {
  const RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]\s?/gu;
  const SKIP = { INPUT: 1, TEXTAREA: 1, SCRIPT: 1, STYLE: 1 };
  function limpa(root) {
    if (!root) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentNode && SKIP[n.parentNode.nodeName]) || (n.parentNode && n.parentNode.isContentEditable) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    let t; while ((t = w.nextNode())) { if (RE.test(t.nodeValue)) { RE.lastIndex = 0; t.nodeValue = t.nodeValue.replace(RE, ''); } RE.lastIndex = 0; }
    root.querySelectorAll && root.querySelectorAll('[placeholder],[title]').forEach(el => {
      ['placeholder', 'title'].forEach(a => { const v = el.getAttribute(a); if (v && RE.test(v)) { RE.lastIndex = 0; el.setAttribute(a, v.replace(RE, '')); } RE.lastIndex = 0; });
    });
  }
  function start() {
    const pane = document.getElementById('admin'); if (!pane) return;
    limpa(pane);
    let agendado = false;
    new MutationObserver(() => { if (agendado) return; agendado = true; requestAnimationFrame(() => { agendado = false; limpa(pane); }); })
      .observe(pane, { childList: true, subtree: true, characterData: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
