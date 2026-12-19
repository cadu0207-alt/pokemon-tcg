// MyDeck — registro de visita das páginas separadas (decks, sleeves, fichário novo) e de imagens geradas. 18/12/2026.
// Logado: tab_visits (uma linha por pessoa, por dia, por página — igual às abas da página principal).
// Sem login: log_anon_view com um id aleatório guardado só neste navegador (nenhum dado pessoal).
// Uso: <script defer src="page_visit.js" data-tab="decks"></script>
(function () {
  var me = document.currentScript;
  var TAB = me && me.dataset ? me.dataset.tab : '';
  // 19/12/2026: quem abre um link compartilhado (fichário, sleeves, moedas ou deck) conta em "links", não na página do dono
  try {
    var q = new URLSearchParams(location.search);
    if (/^[0-9a-f]{32}$/.test(q.get('s') || '') || /^[0-9a-f]{32}$/.test(q.get('ds') || '') || (TAB === 'decks' && q.get('pv'))) TAB = 'links';
  } catch (e) {}
  function visitorId() {
    try {
      var v = localStorage.getItem('md_vid');
      if (!v || !/^[0-9a-f-]{36}$/i.test(v)) { v = (crypto.randomUUID ? crypto.randomUUID() : null); if (v) localStorage.setItem('md_vid', v); }
      return v;
    } catch (e) { return null; }
  }
  window.mdVisitorId = visitorId;
  var hasUser = false;
  // imagens geradas (só a contagem)
  window.mdLogImage = function (kind) {
    try { if (typeof sbClient !== 'undefined' && sbClient) sbClient.rpc('log_image_export', { p_kind: kind, p_visitor: hasUser ? null : visitorId() }).then(function () {}, function () {}); } catch (e) {}
  };
  if (!/^(fichario|decks|sleeves|moedas|links)$/.test(TAB || '')) return;
  var done = false;
  function log(session) {
    if (done) return;
    done = true;
    try {
      if (session && session.user) {
        hasUser = true;
        var d = new Date(), today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        sbClient.from('tab_visits').upsert({ user_id: session.user.id, tab_id: TAB, visit_date: today },
          { onConflict: 'user_id,tab_id,visit_date', ignoreDuplicates: true }).then(function () {}, function () {});
      } else {
        var v = visitorId();
        if (v) sbClient.rpc('log_anon_view', { p_visitor: v, p_tab: TAB }).then(function () {}, function () {});
      }
    } catch (e) {}
  }
  function start() {
    if (typeof sbClient === 'undefined' || !sbClient || !sbClient.auth) return;
    try {
      sbClient.auth.getSession().then(function (r) { var s = r && r.data && r.data.session; if (s) hasUser = true; log(s); }, function () {});
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
