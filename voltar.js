/* MyDeck — botão "voltar" do celular fecha a janela aberta (29/12/2026).
 *
 * Vale para index.html (Início, Dashboard, Perfil, Admin...) e decks.html. Fichário, Sleeves e Moedas
 * já têm o próprio controle de "voltar" e não carregam este arquivo.
 *
 * Como funciona: um observador vê quando uma janela (modal, folha, painel, tela de login) fica visível e
 * cria uma entrada no histórico. O "voltar" do aparelho consome essa entrada e fecha a janela de cima,
 * sem trocar de página. Se a janela for fechada pelo ✕, pelo fundo ou pelo Esc, a entrada é consumida com
 * history.back(), para o histórico não acumular passos vazios.
 *
 * Precisa carregar ANTES do app.js: o ouvinte de popstate daqui roda primeiro e impede que o
 * roteador de abas (routeFromHash) trate esse "voltar" como troca de aba.
 */
(function () {
  'use strict';
  if (window.__mdVoltar) return;
  window.__mdVoltar = true;

  // Só no celular/tablet (tela estreita ou toque).
  var mq = window.matchMedia ? window.matchMedia('(max-width: 900px), (pointer: coarse)') : null;
  function mobile() { return !!(mq && mq.matches); }

  // Janelas conhecidas e como fechá-las do mesmo jeito que o ✕ ou o fundo fecham.
  var KNOWN = [
    { q: '#inicio-article-modal', close: function () { if (typeof window.closeInicioArticle === 'function') window.closeInicioArticle(); } },
    { q: '#auth-overlay', close: function () { if (typeof window.authClose === 'function') window.authClose(); } },
    { q: '#notif-panel', close: function () { if (typeof window.notifClosePanel === 'function') window.notifClosePanel(); } },
    { q: '#msheetBackdrop.show', close: function () { if (typeof window.closeMSheet === 'function') window.closeMSheet(); } },
    { q: '.ov.open', close: function (el) { if (el.id && typeof window.closeModal === 'function') window.closeModal(el.id); } }
  ];
  // Qualquer outra janela: diálogo modal ou overlay de folha (decks).
  var GENERIC = '.fn-overlay, [aria-modal="true"]';
  var CLOSE_BTN = '[data-close], .inicio-modal-close, .mc-btn, [aria-label="Fechar"], [title="Fechar"]';
  var ALL = KNOWN.map(function (k) { return k.q; }).join(', ') + ', ' + GENERIC;

  function visible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  }
  function openList() {
    var found = Array.prototype.filter.call(document.querySelectorAll(ALL), visible);
    // tira o que está dentro de outra janela já encontrada (ex.: o cartão aria-modal dentro do fundo)
    return found.filter(function (el) { return !found.some(function (o) { return o !== el && o.contains(el); }); });
  }

  function closeEl(el) {
    for (var i = 0; i < KNOWN.length; i++) {
      if (el.matches(KNOWN[i].q)) { KNOWN[i].close(el); if (!visible(el)) return; }
    }
    var btns = el.querySelectorAll(CLOSE_BTN);
    for (var j = 0; j < btns.length; j++) {
      if (visible(btns[j])) { btns[j].click(); if (!visible(el)) return; break; }
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (!visible(el)) return;
    if (el.classList.contains('fn-overlay')) el.hidden = true;
  }

  var stack = [];      // janelas abertas, na ordem em que abriram
  var ignorePops = 0;  // "voltar" que nós mesmos disparamos ao fechar pelo ✕
  var ignoreTimer = null;

  function scan() {
    scheduled = false;
    var cur = openList();
    // fechadas pela própria interface (✕, fundo, Esc, ou outra ação)
    var closed = stack.filter(function (el) { return cur.indexOf(el) < 0; });
    if (closed.length) {
      stack = stack.filter(function (el) { return cur.indexOf(el) >= 0; });
      // só desfaz as entradas se a atual ainda for nossa (se a janela fechou porque a pessoa foi para outra aba,
      // voltar no histórico desfaria essa navegação). history.go(-n) dispara um único popstate.
      if (history.state && history.state.mdVoltar) {
        var n = Math.min(closed.length, history.state.mdVoltar);
        ignorePops = 1;
        clearTimeout(ignoreTimer);
        ignoreTimer = setTimeout(function () { ignorePops = 0; }, 1500);
        history.go(-n);
      }
    }
    // recém-abertas
    if (!mobile()) return;
    cur.forEach(function (el) {
      if (stack.indexOf(el) >= 0) return;
      stack.push(el);
      try { origPush({ mdVoltar: stack.length }, '', location.href); } catch (e) { }
    });
  }
  var scheduled = false;
  var lateT = null;
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(scan); }
    // janelas com animação (visibility/opacity) só ficam visíveis depois da transição: confere de novo
    clearTimeout(lateT); lateT = setTimeout(schedule2, 450);
  }
  function schedule2() { if (!scheduled) { scheduled = true; requestAnimationFrame(scan); } }

  // Se uma janela fecha porque a pessoa navegou de dentro dela (ex.: um item da folha "Mais" troca de aba),
  // a navegação ocupa o lugar da entrada da janela em vez de empilhar outra — sem passo extra no "voltar".
  var origPush = history.pushState.bind(history);
  history.pushState = function (st, t, u) {
    if (!(st && st.mdVoltar) && history.state && history.state.mdVoltar && stack.length && !visible(stack[stack.length - 1])) {
      stack.pop();
      return history.replaceState(st, t, u);
    }
    return origPush(st, t, u);
  };

  window.addEventListener('popstate', function (e) {
    if (ignorePops > 0) { ignorePops--; e.stopImmediatePropagation(); return; }
    // limpa da pilha o que já não está aberto
    stack = stack.filter(visible);
    if (!stack.length) return; // nada aberto: segue o fluxo normal (troca de aba)
    e.stopImmediatePropagation();
    var top = stack.pop();
    closeEl(top);
  });

  function start() {
    new MutationObserver(schedule).observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden']
    });
    document.addEventListener('transitionend', schedule2, true);
    schedule();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
