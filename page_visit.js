// MyDeck — registro de visita das páginas separadas (decks, sleeves, fichário novo). 18/12/2026.
// Mesmo formato da aba Início (tab_visits: uma linha por pessoa logada, por dia, por página), para a aba Admin
// contar essas páginas em "Páginas mais acessadas". Uso: <script defer src="page_visit.js" data-tab="decks"></script>
(function () {
  var me = document.currentScript;
  var TAB = me && me.dataset ? me.dataset.tab : '';
  if (!/^(fichario|decks|sleeves)$/.test(TAB || '')) return;
  var done = false;
  function log(session) {
    if (done || !session || !session.user) return;
    done = true;
    var d = new Date(), today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    try {
      sbClient.from('tab_visits').upsert({ user_id: session.user.id, tab_id: TAB, visit_date: today },
        { onConflict: 'user_id,tab_id,visit_date', ignoreDuplicates: true }).then(function () {}, function () {});
    } catch (e) {}
  }
  function start() {
    if (typeof sbClient === 'undefined' || !sbClient || !sbClient.auth) return;
    try {
      sbClient.auth.getSession().then(function (r) { log(r && r.data && r.data.session); }, function () {});
      sbClient.auth.onAuthStateChange(function (_e, session) { log(session); });
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
