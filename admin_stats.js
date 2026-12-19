// ================================================================
// MyDeck — Mini Dashboard Admin (admin_stats.js)
// Mostra, só pra conta do Eduardo, um resumo rápido de cadastros e uso
// (cadastros na semana, usuários ativos, cartas coletadas, produtos
// rastreados, último cadastro, última carta coletada, gráfico de
// acessos x cadastros por dia) direto na aba Dashboard — sem precisar
// abrir o SQL Editor toda vez. Depende de isAdmin()/sbClient já
// definidos em lojas.js (carregado antes deste arquivo).
// ================================================================

function fmtStatDate(iso) {
  if (!iso) return 'ainda não';
  const d = new Date(iso);
  return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

async function renderAdminStats() {
  const holder = document.getElementById('admin-stats-wrap');
  if (!holder) return;
  if (typeof isAdmin !== 'function' || !isAdmin()) { holder.innerHTML = ''; return; }

  holder.innerHTML = '<div class="admin-stats-loading">Carregando estatísticas do site...</div>';

  const { data, error } = await sbClient.rpc('admin_dashboard_stats');
  if (error) {
    holder.innerHTML = '<div class="admin-stats-loading">Erro ao carregar estatísticas: ' + esc(error.message) + '</div>';
    return;
  }

  // 19/12/2026: números por área do site (cartas, decks, sleeves, moedas, compartilhamento, perfis e minigame)
  const s = data || {};
  const f = function (v) { return v == null ? '-' : Number(v).toLocaleString('pt-BR'); };
  const pessoas = function (v) { return v == null ? '' : f(v) + (Number(v) === 1 ? ' pessoa' : ' pessoas'); };
  const pct = function (a, b) { return (+b ? Math.round(+a * 100 / +b) : 0) + '%'; };
  const L = s.links || {};
  const groups = [
    { t: 'Usuários e perfis', items: [
      { label: 'Usuários cadastrados', value: f(s.total_users), sub: f(s.signups_7d) + ' em 7 dias · ' + f(s.signups_30d) + ' em 30 dias' },
      { label: 'Perfis públicos', value: f(s.public_profiles), sub: f(s.banned_users) + (Number(s.banned_users) === 1 ? ' conta banida' : ' contas banidas') },
      { label: 'Capturas no minigame', value: f(s.wild_catches_total), sub: pessoas(s.wild_players) + ' jogando' }
    ] },
    { t: 'Cartas e fichários', items: [
      { label: 'Cartas marcadas', value: f(s.total_cards_collected), sub: f(s.cards_copies) + ' cópias · ' + pessoas(s.active_users) },
      { label: 'Com qualidade marcada', value: f(s.cards_with_cond), sub: pct(s.cards_with_cond, s.total_cards_collected) + ' das cartas marcadas' },
      { label: 'Cartas graduadas', value: f(s.cards_graded), sub: 'PSA, CGC, BGS…' },
      { label: 'Com origem anotada', value: f(s.cards_with_origin), sub: pct(s.cards_with_origin, s.total_cards_collected) + ' das cartas marcadas' },
      { label: 'Fichários personalizados', value: f(s.custom_binders_total), sub: pessoas(s.binder_users) },
      { label: 'Fichários cooperativos', value: f(s.coop_binders), sub: pessoas(s.coop_people) + ' participando' }
    ] },
    { t: 'Decks', items: [
      { label: 'Decks criados', value: f(s.decks_total), sub: pessoas(s.deck_users) },
      { label: 'Decks com 60 cartas', value: f(s.decks_complete), sub: pct(s.decks_complete, s.decks_total) + ' dos decks' },
      { label: 'Formato Expanded', value: f(s.decks_expanded), sub: f((+s.decks_total || 0) - (+s.decks_expanded || 0)) + ' Standard' }
    ] },
    { t: 'Sleeves', items: [
      { label: 'Sleeves na coleção', value: f(s.sleeves_owned), sub: f(s.sleeves_unique) + ' diferentes · ' + pessoas(s.sleeve_users) },
      { label: 'Com qualidade ou origem', value: f(s.sleeves_with_cond), sub: pct(s.sleeves_with_cond, s.sleeves_unique) + ' dos sleeves marcados' },
      { label: 'Fichários de sleeves', value: f(s.sleeve_binders_total), sub: 'sem contar Favoritos' },
      { label: 'Catálogo de sleeves', value: f(s.sleeves_catalog), sub: f(s.sleeves_pending) + ' sugest' + (Number(s.sleeves_pending) === 1 ? 'ão pendente' : 'ões pendentes') }
    ] },
    { t: 'Moedas', items: [
      { label: 'Moedas na coleção', value: f(s.coins_owned), sub: f(s.coins_unique) + ' diferentes · ' + pessoas(s.coin_users) },
      { label: 'Com qualidade ou origem', value: f(s.coins_with_cond), sub: pct(s.coins_with_cond, s.coins_unique) + ' das moedas marcadas' },
      { label: 'Fichários de moedas', value: f(s.coin_binders_total), sub: 'sem contar Favoritos' },
      { label: 'Catálogo de moedas', value: f(s.coins_catalog), sub: f(s.coins_pending) + ' sugest' + (Number(s.coins_pending) === 1 ? 'ão pendente' : 'ões pendentes') }
    ] },
    { t: 'Compartilhamento', items: [
      { label: 'Links de fichários', value: f(L.ficharios) },
      { label: 'Links de sleeves', value: f(L.sleeves) },
      { label: 'Links de moedas', value: f(L.moedas) },
      { label: 'Links de decks', value: f(L.decks) },
      { label: 'Imagens geradas', value: f(s.images_total) }
    ] }
  ];

  const card = function (i) {
    return '<div class="admin-stat-card">' +
      '<div class="admin-stat-value">' + i.value + '</div>' +
      '<div class="admin-stat-label">' + i.label + '</div>' +
      (i.sub ? '<div class="admin-stat-sub">' + esc(i.sub) + '</div>' : '') +
    '</div>';
  };
  const groupsHtml = groups.map(function (g) {
    return '<h4 class="admin-stats-h">' + g.t + '</h4><div class="admin-stats-grid">' + g.items.map(card).join('') + '</div>';
  }).join('');

  holder.innerHTML = groupsHtml +
    '<div class="admin-stats-lastrow">' +
      '<span>Último cadastro: <strong>' + fmtStatDate(s.last_signup_at) + '</strong></span>' +
      '<span>Última carta marcada: <strong>' + fmtStatDate(s.last_card_at) + '</strong></span>' +
      '<span>Último sleeve marcado: <strong>' + fmtStatDate(s.last_sleeve_at) + '</strong></span>' +
      '<span>Última moeda marcada: <strong>' + fmtStatDate(s.last_coin_at) + '</strong></span>' +
      '<span>Último deck salvo: <strong>' + fmtStatDate(s.last_deck_at) + '</strong></span>' +
    '</div>' +
    '<div id="admin-usage-chart-wrap" class="uc-wrap"></div>';

  renderAdminUsageChart();
}

// ── GRÁFICO DE USO (refeito 18/12/2026) ─────────────────────────────
// Logados, visitantes sem login, cadastros e imagens geradas por dia, num eixo só (todos são contagens diárias).
// Período 7/30/90 dias, séries liga/desliga pela legenda, cruz + quadro ao passar o dedo/mouse e tabela.
const USAGE_SERIES = [
  { key: 'visits', label: 'Logados', cls: 's1' },
  { key: 'anon_visits', label: 'Sem login', cls: 's2' },
  { key: 'signups', label: 'Cadastros', cls: 's3' },
  { key: 'images', label: 'Imagens geradas', cls: 's4' }
];
let usageDays = 30, usageRows = [], usageHidden = {};
try { usageDays = +localStorage.getItem('admin_usage_days') || 30; usageHidden = JSON.parse(localStorage.getItem('admin_usage_hidden') || '{}') || {}; } catch (e) {}
if ([7, 30, 90].indexOf(usageDays) === -1) usageDays = 30;

function usageNiceMax(v) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  const step = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return step * p;
}
function usageDate(d, opts) { return new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', opts); }

async function renderAdminUsageChart() {
  const holder = document.getElementById('admin-usage-chart-wrap');
  if (!holder) return;
  holder.innerHTML = '<div class="admin-stats-loading">Carregando gráfico de uso...</div>';
  const { data, error } = await sbClient.rpc('admin_usage_timeline', { days: usageDays });
  if (error) { holder.innerHTML = '<div class="admin-stats-loading">Erro ao carregar o gráfico: ' + esc(error.message) + '</div>'; return; }
  usageRows = data || [];
  drawUsageChart();
}

function setUsageDays(d) {
  usageDays = d; try { localStorage.setItem('admin_usage_days', String(d)); } catch (e) {}
  renderAdminUsageChart();
}
function toggleUsageSeries(k) {
  usageHidden[k] = !usageHidden[k];
  if (USAGE_SERIES.every(function (s) { return usageHidden[s.key]; })) usageHidden[k] = false; // sempre fica uma
  try { localStorage.setItem('admin_usage_hidden', JSON.stringify(usageHidden)); } catch (e) {}
  drawUsageChart();
}
window.setUsageDays = setUsageDays; window.toggleUsageSeries = toggleUsageSeries;

function drawUsageChart() {
  const holder = document.getElementById('admin-usage-chart-wrap');
  if (!holder) return;
  const rows = usageRows, n = rows.length;
  const f = function (v) { return (Number(v) || 0).toLocaleString('pt-BR'); };
  const totals = {}; USAGE_SERIES.forEach(function (s) { totals[s.key] = rows.reduce(function (t, r) { return t + (+r[s.key] || 0); }, 0); });
  const shown = USAGE_SERIES.filter(function (s) { return !usageHidden[s.key]; });

  const periodHtml = [7, 30, 90].map(function (d) {
    return '<button type="button" class="uc-chip' + (d === usageDays ? ' on' : '') + '" onclick="setUsageDays(' + d + ')">' + d + ' dias</button>';
  }).join('');
  const legendHtml = USAGE_SERIES.map(function (s) {
    return '<button type="button" class="uc-leg' + (usageHidden[s.key] ? ' off' : '') + '" aria-pressed="' + !usageHidden[s.key] + '" onclick="toggleUsageSeries(\'' + s.key + '\')">' +
      '<i class="uc-sw ' + s.cls + '"></i><span>' + s.label + '</span><b>' + f(totals[s.key]) + '</b></button>';
  }).join('');

  if (!n) { holder.innerHTML = '<div class="uc-head"><span class="uc-title">Uso do site</span><span class="uc-period">' + periodHtml + '</span></div><div class="adm-empty">Sem dados no período.</div>'; return; }

  const W = 760, H = 230, L = 34, R = 40, T = 14, B = 28;
  const maxV = usageNiceMax(Math.max.apply(null, [1].concat(shown.map(function (s) { return Math.max.apply(null, rows.map(function (r) { return +r[s.key] || 0; })); }))));
  const x = function (i) { return L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - R); };
  const y = function (v) { return T + (1 - v / maxV) * (H - T - B); };

  let grid = '';
  for (let k = 0; k <= 4; k++) {
    const v = maxV * k / 4, yy = y(v).toFixed(1);
    grid += '<line class="uc-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '"/>' +
      '<text class="uc-ax" x="' + (L - 6) + '" y="' + (+yy + 3.5) + '" text-anchor="end">' + (Number.isInteger(v) ? v : v.toFixed(1)).toLocaleString('pt-BR') + '</text>';
  }
  const ticks = Math.min(n, usageDays <= 7 ? 7 : 6);
  let xl = '';
  for (let k = 0; k < ticks; k++) {
    const i = Math.round(k * (n - 1) / Math.max(1, ticks - 1));
    xl += '<text class="uc-ax" x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle') + '">' +
      usageDate(rows[i].day, usageDays <= 7 ? { weekday: 'short', day: '2-digit' } : { day: '2-digit', month: 'short' }) + '</text>';
  }
  // fins de semana levemente marcados
  let wk = '';
  const band = n > 1 ? (W - L - R) / (n - 1) : 0;
  rows.forEach(function (r, i) {
    const wd = new Date(r.day + 'T12:00:00').getDay();
    if (wd === 0 || wd === 6) wk += '<rect class="uc-wk" x="' + (x(i) - band / 2).toFixed(1) + '" y="' + T + '" width="' + band.toFixed(1) + '" height="' + (H - T - B) + '"/>';
  });

  let paths = '', ends = [];
  shown.forEach(function (s, si) {
    const pts = rows.map(function (r, i) { return [x(i), y(+r[s.key] || 0)]; });
    const d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    if (si === 0) paths += '<path class="uc-area ' + s.cls + '" d="' + d + ' L' + x(n - 1).toFixed(1) + ' ' + y(0) + ' L' + x(0).toFixed(1) + ' ' + y(0) + ' Z"/>';
    paths += '<path class="uc-line ' + s.cls + '" d="' + d + '"/>';
    const last = pts[n - 1];
    paths += '<circle class="uc-end ' + s.cls + '" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4"/>';
    ends.push({ y: last[1], v: +rows[n - 1][s.key] || 0, cls: s.cls });
  });
  // valores do último dia à direita, afastados para não encavalar
  ends.sort(function (a, b) { return a.y - b.y; });
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;
  const endLbl = ends.map(function (e) { return '<text class="uc-endlbl" x="' + (W - R + 8) + '" y="' + (e.y + 4).toFixed(1) + '">' + f(e.v) + '</text>'; }).join('');

  const tableRows = rows.slice().reverse().map(function (r) {
    return '<tr><td>' + usageDate(r.day, { weekday: 'short', day: '2-digit', month: '2-digit' }) + '</td>' +
      USAGE_SERIES.map(function (s) { return '<td>' + f(r[s.key]) + '</td>'; }).join('') + '</tr>';
  }).join('');

  holder.innerHTML =
    '<div class="uc-head"><span class="uc-title">Uso do site</span><span class="uc-period">' + periodHtml + '</span></div>' +
    '<div class="uc-legend">' + legendHtml + '</div>' +
    '<div class="uc-plot">' +
      '<svg class="uc-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Uso do site por dia nos últimos ' + usageDays + ' dias">' +
        wk + grid + paths + endLbl + xl +
        '<line class="uc-cross" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" style="display:none"/>' +
        '<g class="uc-dots"></g>' +
        '<rect class="uc-hit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '"/>' +
      '</svg>' +
      '<div class="uc-tip" hidden></div>' +
    '</div>' +
    '<details class="uc-table"><summary>Ver tabela</summary><div class="adm-table-wrap"><table class="admin-users-table"><thead><tr><th>Dia</th>' +
      USAGE_SERIES.map(function (s) { return '<th>' + s.label + '</th>'; }).join('') + '</tr></thead><tbody>' + tableRows + '</tbody></table></div></details>' +
    '<div class="adm-foot">Logados: uma vez por dia por conta. Sem login: uma vez por dia por navegador (começou em 18/12/2026). Imagens: geradas nos fichários e nas sleeves (começou em 18/12/2026).</div>';

  // cruz + quadro
  const plot = holder.querySelector('.uc-plot'), svg = holder.querySelector('.uc-svg'), hit = holder.querySelector('.uc-hit');
  const cross = holder.querySelector('.uc-cross'), dots = holder.querySelector('.uc-dots'), tip = holder.querySelector('.uc-tip');
  function show(ev) {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const i = Math.max(0, Math.min(n - 1, Math.round((p.x - L) / Math.max(1, (W - L - R)) * (n - 1))));
    const xi = x(i);
    cross.setAttribute('x1', xi); cross.setAttribute('x2', xi); cross.style.display = '';
    dots.innerHTML = shown.map(function (s) { return '<circle class="uc-dot ' + s.cls + '" cx="' + xi + '" cy="' + y(+rows[i][s.key] || 0) + '" r="4.5"/>'; }).join('');
    tip.innerHTML = '<div class="uc-tip-d">' + (function (t) { return t.charAt(0).toUpperCase() + t.slice(1); })(usageDate(rows[i].day, { weekday: 'long', day: '2-digit', month: 'long' })) + '</div>' +
      shown.map(function (s) { return '<div class="uc-tip-r"><i class="uc-sw ' + s.cls + '"></i><span>' + s.label + '</span><b>' + f(rows[i][s.key]) + '</b></div>'; }).join('');
    tip.hidden = false;
    const box = plot.getBoundingClientRect(), px = xi / W * box.width;
    const tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(box.width - tw, px + (px > box.width / 2 ? -tw - 12 : 12))) + 'px';
  }
  function hide() { cross.style.display = 'none'; dots.innerHTML = ''; tip.hidden = true; }
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);
}

async function logSiteVisit() {
  if (!sbClient || typeof uid !== 'function') return;
  const userId = uid();
  if (!userId) return;
  const today = new Date().toISOString().slice(0, 10);
  await sbClient.from('site_visits').upsert(
    { user_id: userId, visit_date: today },
    { onConflict: 'user_id,visit_date', ignoreDuplicates: true }
  );
}

(function hookAdminStatsIntoDash() {
  function tryHook() {
    if (typeof window.go !== 'function' || typeof window._updateUserChip !== 'function') {
      setTimeout(tryHook, 50);
      return;
    }
    // ADMIN 11/08/2026: renderAdminStats() não é mais disparado ao abrir o
    // Dashboard — agora só roda quando a aba Admin abre (admin_panel.js /
    // renderAdminTab()), pra não misturar consulta de admin com a tela que
    // todo usuário vê.
    const originalUpdateChip = window._updateUserChip;
    window._updateUserChip = function (user) {
      originalUpdateChip(user);
      if (user) logSiteVisit();
    };
  }
  tryHook();
})();

// ADMIN 11/08/2026: o disparo automático no load (quando o Dashboard já
// abre ativo) saiu daqui — quem decide quando renderAdminStats() roda agora
// é só a aba Admin (admin_panel.js/renderAdminTab()).
