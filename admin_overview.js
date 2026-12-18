// ================================================================
// MyDeck — Painel Admin: Visão Geral (admin_overview.js, 17/10/2026)
// Três blocos num lugar só, alimentados por UMA chamada (RPC admin_overview, só equipe):
//   • Pendências de todos os módulos (mensagens sem resposta, pagamentos de leilão vencidos, pedidos da Toybox…)
//   • Atividade REAL (quem abriu o site hoje / 7 / 30 dias — antes o cartão "Usuários ativos" contava quem tem ≥1 carta no
//     fichário, o que dava 55 quando só 43 pessoas tinham aberto o site no mês)
//   • Saúde do sistema (jobs do cron, frescor dos preços do ML, push, minigame)
// Depende de sbClient/isAdmin/esc/fmtR (app.js, lojas.js) e de openAdminSection (admin_panel.js).
// ================================================================

function aoAgo(iso) {
  if (!iso) return 'nunca';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'agora';
  if (m < 60) return m + ' min atrás';
  const h = Math.floor(m / 60);
  if (h < 48) return h + ' h atrás';
  return Math.floor(h / 24) + ' dias atrás';
}

async function renderAdminOverview() {
  const holder = document.getElementById('admin-overview-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }
  holder.innerHTML = '<div class="admin-stats-loading">Carregando visão geral…</div>';

  const [{ data, error }, slv] = await Promise.all([
    sbClient.rpc('admin_overview'),
    sbClient.from('sleeves').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  if (error || !data) {
    holder.innerHTML = '<div class="admin-stats-loading">Não foi possível carregar a visão geral' + (error ? ': ' + esc(error.message) : '') + '</div>';
    return;
  }
  const p = data.pending || {}, u = data.usage || {}, h = data.health || {}, m = data.minigame || {};
  const n = function (v) { return +v || 0; };

  // ── pendências (18/12/2026: só o que existe hoje no site — mensagens e sugestões de sleeves) ──
  const items = [
    { n: n(p.feedback_unanswered), label: 'mensagens de usuários sem resposta', act: "openAdminSection('feedback')" },
    { n: n(slv && slv.count), label: 'sugestões de sleeves esperando aprovação', act: "location.href='sleeves.html'" },
  ].filter(function (i) { return i.n > 0; });
  window.__adminOverviewPending = items.reduce(function (t, i) { return t + i.n; }, 0);
  window.__adminFeedbackUnread = n(p.feedback_unanswered);
  const pendHtml = items.length
    ? items.map(function (i) {
        return '<div class="admin-ov-row" role="button" tabindex="0" onclick="' + i.act + '" onkeydown="if(event.key===\'Enter\')this.click()">' +
          '<span class="admin-ov-n">' + i.n + '</span><span>' + i.label + '</span><span class="admin-ov-go">abrir →</span></div>';
      }).join('')
    : '<div class="admin-ov-ok">Nada pendente agora.</div>';

  // ── atividade ──
  const stat = function (v, l) { return '<div class="admin-stat-card"><div class="admin-stat-value">' + v + '</div><div class="admin-stat-label">' + l + '</div></div>'; };
  const usageHtml = '<div class="admin-stats-grid">' +
    stat(n(u.active_1d), 'Abriram o site hoje (24 h)') + stat(n(u.active_7d), 'Ativos em 7 dias') + stat(n(u.active_30d), 'Ativos em 30 dias') +
    stat(n(u.signups_7d), 'Cadastros em 7 dias') + stat(n(u.signups_30d), 'Cadastros em 30 dias') + stat(n(u.total_users), 'Usuários cadastrados') + '</div>' +
    '<div class="admin-stats-loading" style="margin-top:6px">Ativo = abriu alguma aba do site no período (usuário logado). ' + n(u.with_collection) + ' usuários já registraram pelo menos 1 carta no fichário.</div>';

  // ── saúde ──
  const crons = (h.cron || []).filter(function (c) { return c.active; }); // jobs desligados (Mercado Livre) não contam mais
  const badCron = crons.filter(function (c) { return n(c.failures_24h) > 0; }).length;
  const flag = function (ok) { return ok ? '<span class="admin-ov-pill ok">ok</span>' : '<span class="admin-ov-pill bad">atenção</span>'; };
  const cronRows = crons.map(function (c) {
    const bad = !c.active || n(c.failures_24h) > 0;
    return '<tr' + (bad ? ' class="admin-ov-bad"' : '') + '><td>' + esc(c.job) + '</td><td>' + esc(c.schedule) + '</td><td>' + aoAgo(c.last_run) + '</td><td>' + n(c.runs_24h) + '</td><td>' + n(c.failures_24h) + '</td><td>' + (c.active ? esc(c.last_status || '—') : 'desligado') + '</td></tr>';
  }).join('');
  const healthHtml =
    '<div class="admin-ov-health">' +
      '<div>' + flag(badCron === 0) + ' Tarefas agendadas: <b>' + crons.length + '</b>' + (badCron ? ' · <b>' + badCron + ' com falha/desligado</b>' : ' · sem falhas nas últimas 24 h') + '</div>' +
      '<div>' + flag(n(h.push_queue_pending) < 5) + ' Push: <b>' + n(h.push_subscriptions) + '</b> inscrições de <b>' + n(h.push_users) + '</b> pessoas · fila de avisos pendentes: ' + n(h.push_queue_pending) + '</div>' +
      '<div>' + flag(true) + ' Minigame hoje: <b>' + n(m.players_today) + '</b> jogadores · ' + n(m.spawns_today) + ' aparições · ' + n(m.catch_attempts_today) + ' capturas tentadas · ' + n(m.battles_today) + ' batalhas' + (n(m.at_cap_today) ? ' · <b>' + n(m.at_cap_today) + ' no limite diário</b>' : '') + '</div>' +
    '</div>' +
    '<details class="admin-ov-details"><summary>Ver tarefas agendadas</summary><div style="overflow-x:auto"><table class="admin-users-table"><thead><tr><th>Job</th><th>Agenda</th><th>Última execução</th><th>Execuções 24 h</th><th>Falhas 24 h</th><th>Status</th></tr></thead><tbody>' + cronRows + '</tbody></table></div></details>';

  holder.innerHTML =
    '<h4 class="admin-h">Pendências</h4>' + pendHtml +
    '<h4 class="admin-h">Atividade</h4>' + usageHtml +
    '<h4 class="admin-h">Saúde do sistema</h4>' + healthHtml +
    '<div class="admin-stats-loading" style="margin-top:8px">Atualizado ' + aoAgo(data.generated_at) + ' · <a href="#" onclick="renderAdminOverview();return false">atualizar</a></div>';

  if (typeof setAdminSectionBadge === 'function') setAdminSectionBadge('overview', window.__adminOverviewPending);
}
