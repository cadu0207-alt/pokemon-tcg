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
// (18/12/2026: hoje só updates e inicio; o resto abaixo é histórico) lojas, feedback, marketplace,
// positivo, updates, inicio, leilao (visualização geral, adicionada
// 29/08/2026 — dá pra ver tudo no Leilão/Loja do Leiloeiro, mas não
// edita/exclui carta ou pedido de outro leiloeiro).
// ================================================================

window.__staffPerms = [];
window.__isStaffMember = false;
window.__isSiteAdmin = false;

const STAFF_AREAS = [
  // 18/12/2026: só as áreas que existem hoje (Busca ML, Lojas Confiáveis, Cadastro Positivo e Leilão saíram do site)
  { key: 'updates', label: 'Novidades do MyDeck', hint: 'publicar no mural de novidades da Início (apagar continua só com os admins)' },
  { key: 'inicio', label: 'Conteúdo da Início', hint: 'publicar notícias, vídeos, links e artigos no feed da Início' },
  { key: 'moderacao', label: 'Moderação', hint: 'banir e desbanir contas na lista de Usuários (não vale para a equipe)' }
];

// 18/12/2026: ao recarregar a página o cargo vem do banco (assíncrono). Antes os indicadores eram zerados a cada
// chamada e, se a sessão voltava antes deste arquivo, a aba Admin nunca era mostrada de novo. Agora: só zera quando
// a conta muda, marca __staffLoading enquanto consulta (ninguém é tirado da aba Admin nesse meio-tempo) e sempre
// reaplica a tela no fim (applyStaffUi). Quem decide de verdade continua sendo o banco em cada ação.
let __staffUid = null, __staffPromise = null;
async function loadMyStaffAccess() {
  const me = uid();
  if (me !== __staffUid) {
    window.__isStaffMember = false; window.__staffPerms = []; window.__isSiteAdmin = false;
    __staffUid = me; __staffPromise = null;
  }
  if (!me) { window.__staffLoading = false; return; }
  if (typeof ADMIN_UIDS !== 'undefined' && ADMIN_UIDS.indexOf(me) !== -1) { window.__staffLoading = false; return; } // dono: sempre admin
  if (__staffPromise) return __staffPromise;
  window.__staffLoading = true;
  __staffPromise = (async function () {
    let admin = false, staff = false, perms = [];
    try {
      const r = await sbClient.rpc('am_i_site_admin');
      if (!r.error && r.data === true) admin = true;
    } catch (e) { console.error('[staff_access] am_i_site_admin', e); }
    if (!admin) {
      try {
        const { data, error } = await sbClient.rpc('get_my_staff_access');
        if (error) console.error('[staff_access] get_my_staff_access', error);
        else if (data && data.is_staff) { staff = true; perms = data.permissions || []; }
      } catch (e) { console.error('[staff_access] get_my_staff_access', e); }
    }
    if (uid() === me) { window.__isSiteAdmin = admin; window.__isStaffMember = staff; window.__staffPerms = perms; }
  })();
  try { await __staffPromise; } finally { window.__staffLoading = false; setTimeout(function () { __staffPromise = null; }, 30000); }
}

// Mostra/esconde a aba Admin e, se a página foi recarregada em #admin, volta para ela.
function applyStaffUi() {
  if (typeof updateAdminTabVisibility === 'function') updateAdminTabVisibility();
  if (typeof isAdmin !== 'function' || !isAdmin()) return;
  const pane = document.getElementById('admin');
  const wantsAdmin = (location.hash || '').replace(/^#/, '').split('/')[0] === 'admin';
  if (pane && pane.classList.contains('active')) { if (typeof renderAdminTab === 'function') renderAdminTab(); }
  else if (wantsAdmin && typeof goToTab === 'function') goToTab('admin');
}
window.applyStaffUi = applyStaffUi;

// hasPerm('lojas') → true pro Eduardo sempre, ou pra quem tem essa área
// marcada em staff_access.permissions. Use isso (em vez de isAdminEditor
// puro) nas ações que a equipe pode ganhar permissão de fazer.
function hasPerm(area) {
  if (typeof isAdminEditor === 'function' && isAdminEditor()) return true;
  return window.__staffPerms.indexOf(area) !== -1;
}
window.hasPerm = hasPerm;

// ── PAINEL DA EQUIPE (só admins) ─────────────────────────────────────
// 18/12/2026: lista compacta. Cada pessoa abre um editor (Editar) com nome, função, observação,
// permissões e o cargo de Admin. Adicionar fica atrás de um botão pequeno. Tudo validado no banco:
// update_staff_member, site_admin_set, add_staff_member, remove_staff_member (só admin).
let __staffRows = [];
let __staffAdmins = {};

async function renderStaffAccessPanel() {
  const holder = document.getElementById('staff-access-wrap');
  if (!holder) return;
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando equipe...</div>';

  const { data, error } = await sbClient
    .from('staff_access')
    .select('uid,email,display_name,role_title,note,permissions,created_at')
    .order('created_at', { ascending: true });
  if (error) { holder.innerHTML = '<div class="admin-stats-loading">Erro ao carregar a equipe (' + esc(error.message) + ')</div>'; return; }

  __staffRows = data || [];
  __staffAdmins = {};
  try {
    const ar = await sbClient.rpc('site_admin_list');
    (ar.data || []).forEach(function (a) { __staffAdmins[a.user_id] = true; });
  } catch (e) {}

  const me = uid();
  const rowsHtml = __staffRows.map(function (s) {
    const isAdm = !!__staffAdmins[s.uid];
    const id = esc(s.uid);
    const perms = (s.permissions || []).map(function (k) {
      const a = STAFF_AREAS.find(function (x) { return x.key === k; });
      return a ? a.label : null;
    }).filter(Boolean);
    const resumo = isAdm ? 'Acesso completo' : (perms.length ? perms.join(' · ') : 'Só visualização');
    return (
      '<div class="st-row" data-staff-row="' + id + '">' +
        '<div class="st-main">' +
          '<div class="st-line1">' +
            '<span class="st-name">' + esc(s.display_name || s.email) + '</span>' +
            (isAdm ? '<span class="staff-role-badge">Admin</span>' : '') +
            (s.role_title ? '<span class="st-role">' + esc(s.role_title) + '</span>' : '') +
            (s.uid === me ? '<span class="staff-me">você</span>' : '') +
          '</div>' +
          '<div class="st-line2">' + esc(s.email) + ' · ' + esc(resumo) + '</div>' +
          (s.note ? '<div class="st-note">' + esc(s.note) + '</div>' : '') +
        '</div>' +
        '<button class="st-edit" onclick="openStaffEditor(\'' + id + '\')" title="Editar">' +
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>' +
          '<span>Editar</span></button>' +
        '<div class="st-editor" hidden></div>' +
      '</div>'
    );
  }).join('');

  holder.innerHTML =
    '<div class="st-top">' +
      '<span class="st-count">' + __staffRows.length + (__staffRows.length === 1 ? ' pessoa' : ' pessoas') + ' na equipe</span>' +
      '<button class="st-add-toggle" onclick="toggleStaffAdd()">' +
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>' +
        '<span>Adicionar</span></button>' +
    '</div>' +
    '<div class="st-add" id="staff-add-box" hidden>' +
      '<input id="staff-add-email" type="email" maxlength="120" placeholder="E-mail usado no login">' +
      '<input id="staff-add-name" maxlength="40" placeholder="Nome (opcional)">' +
      '<button class="st-btn st-btn-accent" onclick="addStaffMemberClick()">Adicionar</button>' +
      '<div class="st-hint">A pessoa precisa ter entrado no site pelo menos uma vez. Ela começa só visualizando a aba Admin.</div>' +
      '<div id="staff-add-status" class="st-status"></div>' +
    '</div>' +
    '<div class="st-list">' + (__staffRows.length ? rowsHtml : '<div class="st-empty">Ninguém na equipe ainda.</div>') + '</div>';
}

function toggleStaffAdd() {
  const box = document.getElementById('staff-add-box');
  if (!box) return;
  box.hidden = !box.hidden;
  if (!box.hidden) { const e = document.getElementById('staff-add-email'); if (e) e.focus(); }
}
window.toggleStaffAdd = toggleStaffAdd;

function openStaffEditor(staffUid) {
  const row = document.querySelector('[data-staff-row="' + staffUid + '"]');
  const s = __staffRows.find(function (r) { return r.uid === staffUid; });
  if (!row || !s) return;
  const ed = row.querySelector('.st-editor');
  if (!ed.hidden) { ed.hidden = true; ed.innerHTML = ''; row.classList.remove('st-open'); return; }
  document.querySelectorAll('#staff-access-wrap .st-editor').forEach(function (x) { x.hidden = true; x.innerHTML = ''; });
  document.querySelectorAll('#staff-access-wrap .st-row').forEach(function (x) { x.classList.remove('st-open'); });

  const isMe = staffUid === uid();
  const isAdm = !!__staffAdmins[staffUid];
  const checks = STAFF_AREAS.map(function (a) {
    const on = (s.permissions || []).indexOf(a.key) !== -1 ? ' checked' : '';
    return '<label class="staff-perm-check" title="' + esc(a.hint) + '"><input type="checkbox" data-area="' + a.key + '"' + on + '> ' + esc(a.label) + '</label>';
  }).join('');

  ed.innerHTML =
    '<div class="st-grid">' +
      '<label class="st-field"><span>Nome</span><input class="st-in-name" maxlength="40" value="' + esc(s.display_name || '') + '" placeholder="' + esc(s.email) + '"></label>' +
      '<label class="st-field"><span>Função</span><input class="st-in-role" maxlength="40" value="' + esc(s.role_title || '') + '" placeholder="Ex.: Moderação, Conteúdo"></label>' +
      '<label class="st-field st-wide"><span>Observação</span><textarea class="st-in-note" maxlength="300" rows="2" placeholder="Anotações internas sobre essa pessoa">' + esc(s.note || '') + '</textarea></label>' +
    '</div>' +
    '<div class="st-field st-wide"><span>Cargo</span>' +
      '<label class="st-switch' + (isMe ? ' st-disabled' : '') + '" title="' + (isMe ? 'Você não pode mudar o seu próprio cargo' : '') + '">' +
        '<input type="checkbox" class="st-in-admin"' + (isAdm ? ' checked' : '') + (isMe ? ' disabled' : '') + '>' +
        '<span class="st-switch-ui"></span><span>Admin (acesso completo, inclusive gerenciar a equipe)</span></label>' +
    '</div>' +
    '<div class="st-field st-wide st-perms"' + (isAdm ? ' hidden' : '') + '><span>Permissões</span><div class="staff-perm-grid">' + checks + '</div></div>' +
    '<div class="st-actions">' +
      (isMe ? '' : '<button class="st-btn st-btn-danger" onclick="removeStaffMember(\'' + esc(staffUid) + '\')">Remover da equipe</button>') +
      '<span class="st-spacer"></span>' +
      '<button class="st-btn" onclick="openStaffEditor(\'' + esc(staffUid) + '\')">Cancelar</button>' +
      '<button class="st-btn st-btn-accent" onclick="saveStaffMember(\'' + esc(staffUid) + '\')">Salvar</button>' +
    '</div>' +
    '<div class="st-status"></div>';
  ed.hidden = false;
  row.classList.add('st-open');
  const adm = ed.querySelector('.st-in-admin');
  adm.addEventListener('change', function () { ed.querySelector('.st-perms').hidden = adm.checked; });
}
window.openStaffEditor = openStaffEditor;

const STAFF_ERROS = {
  not_staff: 'Essa pessoa precisa estar na equipe.',
  owner_locked: 'O dono do site sempre continua Admin e na equipe.',
  self_change: 'Você não pode mudar o seu próprio cargo nem se remover.',
  name_too_long: 'O nome pode ter até 40 caracteres.',
  role_too_long: 'A função pode ter até 40 caracteres.',
  note_too_long: 'A observação pode ter até 300 caracteres.',
  user_not_found: 'Essa pessoa ainda não entrou no site nenhuma vez. Peça para ela entrar em mydecktcg.com.br e tente de novo.',
  'not authorized': 'Você não tem permissão para isso.'
};
function staffErro(e) { return STAFF_ERROS[e && e.message] || ('Erro: ' + (e && e.message)); }

async function saveStaffMember(staffUid) {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  const row = document.querySelector('[data-staff-row="' + staffUid + '"]');
  if (!row) return;
  const ed = row.querySelector('.st-editor');
  const status = ed.querySelector('.st-status');
  const name = ed.querySelector('.st-in-name').value;
  const role = ed.querySelector('.st-in-role').value;
  const note = ed.querySelector('.st-in-note').value;
  const perms = Array.from(ed.querySelectorAll('.st-perms input:checked')).map(function (el) { return el.dataset.area; });
  const admBox = ed.querySelector('.st-in-admin');
  const wantAdmin = admBox.checked;
  const wasAdmin = !!__staffAdmins[staffUid];

  if (!admBox.disabled && wantAdmin !== wasAdmin) {
    const quem = (name.trim() || (__staffRows.find(function (r) { return r.uid === staffUid; }) || {}).email || 'essa pessoa');
    const msg = wantAdmin
      ? 'Tornar ' + quem + ' Admin? Ela vai poder fazer tudo na aba Admin, inclusive adicionar, remover e dar o cargo de Admin para outras pessoas.'
      : 'Tirar o cargo de Admin de ' + quem + '? Ela continua na equipe, com as permissões marcadas.';
    if (!confirm(msg)) return;
  }

  status.textContent = 'Salvando...';
  const r1 = await sbClient.rpc('update_staff_member', { p_uid: staffUid, p_display_name: name, p_role_title: role, p_note: note, p_permissions: perms });
  if (r1.error) { status.textContent = staffErro(r1.error); return; }
  if (!admBox.disabled && wantAdmin !== wasAdmin) {
    const r2 = await sbClient.rpc('site_admin_set', { p_uid: staffUid, p_admin: wantAdmin });
    if (r2.error) { status.textContent = 'Dados salvos, mas o cargo não mudou: ' + staffErro(r2.error); return; }
  }
  renderStaffAccessPanel();
}
window.saveStaffMember = saveStaffMember;

async function addStaffMemberClick() {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  const emailEl = document.getElementById('staff-add-email');
  const nameEl = document.getElementById('staff-add-name');
  const statusEl = document.getElementById('staff-add-status');
  const email = (emailEl && emailEl.value || '').trim();
  if (!email) { if (statusEl) statusEl.textContent = 'Digite um e-mail.'; return; }
  if (statusEl) statusEl.textContent = 'Adicionando...';
  const { error } = await sbClient.rpc('add_staff_member', { p_email: email, p_display_name: (nameEl && nameEl.value || '').trim().slice(0, 40) || null });
  if (error) { if (statusEl) statusEl.textContent = staffErro(error); return; }
  renderStaffAccessPanel();
}
window.addStaffMemberClick = addStaffMemberClick;

async function removeStaffMember(staffUid) {
  if (typeof isAdminEditor !== 'function' || !isAdminEditor()) return;
  if (!confirm('Remover essa pessoa da equipe? Ela perde o acesso à aba Admin e, se for Admin, perde o cargo também.')) return;
  const { error } = await sbClient.rpc('remove_staff_member', { p_uid: staffUid });
  if (error) { alert(staffErro(error)); return; }
  renderStaffAccessPanel();
}
window.removeStaffMember = removeStaffMember;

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
      loadMyStaffAccess().then(applyStaffUi, applyStaffUi);
    };
    // a sessão pode ter voltado antes deste arquivo carregar: consulta e aplica a tela do mesmo jeito
    if (currentUser) loadMyStaffAccess().then(applyStaffUi, applyStaffUi);
  }
  tryHook();
})();
