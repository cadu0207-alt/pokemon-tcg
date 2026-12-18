// ================================================================
// MyDeck — Acesso da Equipe (staff_access.js)
// Criado 21/08/2026 a pedido do Eduardo: dar visualização total da aba
// Admin pro Caio e pro André, sem que eles editem nada por padrão, e uma
// telinha (dentro da própria aba Admin) onde o Eduardo marca, pessoa por
// pessoa, quais ações específicas cada um pode fazer.
//
// Depende de sbClient, currentUser, uid(), isAdminEditor() (lojas.js) já
// definidos — precisa carregar depois de lojas.js e antes de
// admin_panel.js (que chama renderStaffAccessPanel dentro de renderAdminTab).
//
// Back-end: ver staff_access_setup.sql (tabela staff_access + RPCs
// get_my_staff_access/add_staff_member/set_staff_permissions/
// remove_staff_member + policies adicionais nas tabelas de cada área).
//
// Áreas com permissão granular hoje: lojas, feedback, marketplace,
// positivo, updates, inicio, leilao (visualização geral, adicionada
// 29/08/2026 — dá pra ver tudo no Leilão/Loja do Leiloeiro, mas não
// edita/exclui carta ou pedido de outro leiloeiro).
// ================================================================

window.__staffPerms = [];
window.__isStaffMember = false;
window.__isSiteAdmin = false;

const STAFF_AREAS = [
  // 18/12/2026: só as áreas que existem hoje (Busca ML, Lojas Confiáveis, Cadastro Positivo e Leilão saíram do site)
  { key: 'feedback', label: 'Mensagens de usuários', hint: 'responder as mensagens enviadas pela barra "Fale com o MyDeck"' },
  { key: 'updates', label: 'Novidades do MyDeck', hint: 'publicar no mural de novidades da Início (apagar continua só com os admins)' },
  { key: 'inicio', label: 'Conteúdo da Início', hint: 'publicar notícias, vídeos, links e artigos no feed da Início' }
];

async function loadMyStaffAccess() {
  window.__isStaffMember = false;
  window.__staffPerms = [];
  window.__isSiteAdmin = false;
  if (!uid()) return;
  if (typeof ADMIN_UIDS !== 'undefined' && ADMIN_UIDS.indexOf(uid()) !== -1) return; // dono: sempre admin
  try {
    // 18/12/2026: cargo de Admin dado pelo painel (tabela site_admins)
    const r = await sbClient.rpc('am_i_site_admin');
    if (!r.error && r.data === true) { window.__isSiteAdmin = true; return; }
  } catch (e) { console.error('[staff_access] am_i_site_admin', e); }
  try {
    const { data, error } = await sbClient.rpc('get_my_staff_access');
    if (error) { console.error('[staff_access] get_my_staff_access', error); return; }
    if (data && data.is_staff) {
      window.__isStaffMember = true;
      window.__staffPerms = data.permissions || [];
    }
  } catch (e) {
    console.error('[staff_access] get_my_staff_access', e);
  }
}

// hasPerm('lojas') → true pro Eduardo sempre, ou pra quem tem essa área
// marcada em staff_access.permissions. Use isso (em vez de isAdminEditor
// puro) nas ações que a equipe pode ganhar permissão de fazer.
function hasPerm(area) {
  if (typeof isAdminEditor === 'function' && isAdminEditor()) return true;
  return window.__staffPerms.indexOf(area) !== -1;
}
window.hasPerm = hasPerm;

// ── PAINEL DE GESTÃO (só o Eduardo vê e mexe) ──────────────────────
async function renderStaffAccessPanel() {
  const holder = document.getElementById('staff-access-wrap');
  if (!holder) return;
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando equipe...</div>';

  const { data, error } = await sbClient
    .from('staff_access')
    .select('uid,email,display_name,permissions,created_at')
    .order('created_at', { ascending: true });

  if (error) {
    holder.innerHTML =
      '<div class="admin-stats-loading">Erro ao carregar — rodou o staff_access_setup.sql no Supabase? (' + error.message + ')</div>';
    return;
  }

  const rows = data || [];
  // 18/12/2026: quem da equipe já tem o cargo de Admin
  const admins = {};
  try {
    const ar = await sbClient.rpc('site_admin_list');
    (ar.data || []).forEach(function (a) { admins[a.user_id] = true; });
  } catch (e) {}
  const me = uid();

  const rowsHtml = rows.map(function (s) {
    const isAdm = !!admins[s.uid];
    const isMe = s.uid === me;
    const id = esc(s.uid);
    const checks = STAFF_AREAS.map(function (a) {
      const checked = (s.permissions || []).indexOf(a.key) !== -1 ? ' checked' : '';
      return (
        '<label class="staff-perm-check" title="' + esc(a.hint) + '">' +
          '<input type="checkbox" data-uid="' + id + '" data-area="' + a.key + '"' + checked + '> ' + esc(a.label) +
        '</label>'
      );
    }).join('');
    const roleBtn = isMe
      ? ''
      : '<button class="btn-mini' + (isAdm ? '' : ' btn-mini-accent') + '" onclick="toggleSiteAdmin(\'' + id + '\',' + (!isAdm) + ')">' + (isAdm ? 'Tirar cargo de Admin' : 'Tornar Admin') + '</button>';
    const sub = esc(s.email) + (isAdm
      ? ' · Admin: pode tudo na aba Admin, inclusive gerenciar a equipe'
      : ' · vê tudo na aba Admin' + ((s.permissions || []).length ? '' : ' (só visualização — nenhuma permissão marcada)'));
    return (
      '<div class="ml-term-card" data-staff-row="' + id + '">' +
        '<div class="ml-term-hdr">' +
          '<span class="ml-term-name">' + esc(s.display_name || s.email) +
            (isAdm ? ' <span class="staff-role-badge">Admin</span>' : '') + (isMe ? ' <span class="staff-me">(você)</span>' : '') + '</span>' +
          '<span class="ml-term-actions">' +
            roleBtn +
            (isAdm ? '' : '<button class="btn-mini" onclick="saveStaffPermissions(\'' + id + '\')">Salvar permissões</button>') +
            (isMe ? '' : '<button class="btn-mini btn-mini-danger" onclick="removeStaffMember(\'' + id + '\')">Remover</button>') +
          '</span>' +
        '</div>' +
        '<div class="ml-term-sub">' + sub + '</div>' +
        (isAdm ? '' : '<div class="staff-perm-grid">' + checks + '</div>') +
      '</div>'
    );
  }).join('');

  holder.innerHTML =
    '<div class="ml-add-hint">Adicione pelo e-mail que a pessoa usa pra logar no site (Google) — ela precisa ter feito login pelo menos uma vez antes. Por padrão ela só visualiza a aba Admin; marque as caixinhas pra liberar ações específicas, ou use Tornar Admin para dar acesso completo.</div>' +
    '<div class="ml-add-term">' +
      '<input id="staff-add-email" placeholder="email@exemplo.com">' +
      '<input id="staff-add-name" placeholder="Nome (opcional)">' +
      '<button class="btn-add" onclick="addStaffMemberClick()">Adicionar à equipe</button>' +
    '</div>' +
    '<div id="staff-add-status" style="font-size:11px;color:var(--muted);margin-top:4px"></div>' +
    '<div class="ml-terms-list" style="margin-top:12px">' +
      (rows.length ? rowsHtml : '<div class="ml-loading">Ninguém adicionado ainda.</div>') +
    '</div>';
}

async function addStaffMemberClick() {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  const emailEl = document.getElementById('staff-add-email');
  const nameEl = document.getElementById('staff-add-name');
  const statusEl = document.getElementById('staff-add-status');
  const email = (emailEl && emailEl.value || '').trim();
  if (!email) { if (statusEl) statusEl.textContent = 'Digite um e-mail.'; return; }

  if (statusEl) statusEl.textContent = 'Adicionando...';
  const { error } = await sbClient.rpc('add_staff_member', {
    p_email: email,
    p_display_name: (nameEl && nameEl.value || '').trim() || null
  });

  if (error) {
    if (statusEl) {
      statusEl.textContent = error.message === 'user_not_found'
        ? 'Essa pessoa ainda não fez login no site nenhuma vez — peça pra ela entrar em mydecktcg.com.br pelo menos uma vez e tente de novo.'
        : 'Erro: ' + error.message;
    }
    return;
  }

  if (emailEl) emailEl.value = '';
  if (nameEl) nameEl.value = '';
  if (statusEl) statusEl.textContent = 'Adicionado — visualização liberada, sem nenhuma permissão de edição ainda.';
  renderStaffAccessPanel();
}
window.addStaffMemberClick = addStaffMemberClick;

async function saveStaffPermissions(staffUid) {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  const row = document.querySelector('[data-staff-row="' + staffUid + '"]');
  if (!row) return;
  const perms = Array.from(row.querySelectorAll('input[type=checkbox]:checked')).map(function (el) { return el.dataset.area; });

  const { error } = await sbClient.rpc('set_staff_permissions', { p_uid: staffUid, p_permissions: perms });
  if (error) { alert('Erro ao salvar permissões: ' + error.message); return; }
  renderStaffAccessPanel();
}
window.saveStaffPermissions = saveStaffPermissions;

async function removeStaffMember(staffUid) {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  if (!confirm('Remover essa pessoa da equipe? Ela perde acesso à aba Admin (visualização e edição).')) return;
  const { error } = await sbClient.rpc('remove_staff_member', { p_uid: staffUid });
  if (error) { alert('Erro ao remover: ' + error.message); return; }
  renderStaffAccessPanel();
}
window.removeStaffMember = removeStaffMember;

// 18/12/2026: dar/tirar o cargo de Admin pelo painel. O banco (site_admin_set) confere tudo de novo:
// só admin faz, só para quem está na equipe, o dono nunca perde e ninguém mexe no próprio cargo.
const SITE_ADMIN_ERROS = {
  not_staff: 'Essa pessoa precisa estar na equipe antes de virar Admin.',
  owner_locked: 'O dono do site sempre continua Admin.',
  self_change: 'Você não pode mudar o seu próprio cargo.',
  'not authorized': 'Você não tem permissão para isso.'
};
async function toggleSiteAdmin(staffUid, makeAdmin) {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  const row = document.querySelector('[data-staff-row="' + staffUid + '"]');
  const nome = row ? (row.querySelector('.ml-term-name').firstChild.textContent || '').trim() : 'essa pessoa';
  const msg = makeAdmin
    ? 'Tornar ' + nome + ' Admin? Ela vai poder fazer tudo na aba Admin, inclusive adicionar, remover e dar o cargo de Admin para outras pessoas da equipe.'
    : 'Tirar o cargo de Admin de ' + nome + '? Ela continua na equipe, só com as permissões marcadas.';
  if (!confirm(msg)) return;
  const { error } = await sbClient.rpc('site_admin_set', { p_uid: staffUid, p_admin: !!makeAdmin });
  if (error) { alert(SITE_ADMIN_ERROS[error.message] || ('Erro: ' + error.message)); return; }
  renderStaffAccessPanel();
}
window.toggleSiteAdmin = toggleSiteAdmin;

// ── HOOKS ────────────────────────────────────────────────────────
// Encadeia no _updateUserChip (app.js), igual admin_panel.js — mas
// precisa carregar ANTES dele pra loadMyStaffAccess() já ter rodado
// quando updateAdminTabVisibility()/renderAdminTab() forem chamados.
(function hookStaffAccess() {
  function tryHook() {
    if (typeof window._updateUserChip !== 'function') { setTimeout(tryHook, 50); return; }
    const original = window._updateUserChip;
    window._updateUserChip = function (user) {
      original(user);
      loadMyStaffAccess().then(function () {
        if (typeof updateAdminTabVisibility === 'function') updateAdminTabVisibility();
        const pane = document.getElementById('admin');
        if (pane && pane.classList.contains('active') && typeof renderAdminTab === 'function') renderAdminTab();
      });
    };
    if (currentUser) loadMyStaffAccess();
  }
  tryHook();
})();
