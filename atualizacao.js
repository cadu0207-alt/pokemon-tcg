/* MyDeck — atualização automática (atualizacao.js, 18/12/2026)
 *
 * Problema: quem deixava o MyDeck aberto (aba ou app no celular em segundo plano) continuava rodando o código
 * antigo depois de um deploy. Em 18/12 a notícia do Oswaldo KATO apareceu com as marcações [carta ...] cruas
 * para o Eduardo, porque a aba dele era de antes do deploy que ensinou o site a desenhar as cartas.
 *
 * Como funciona: o GitHub Pages marca TODOS os arquivos com a hora do último deploy (Last-Modified). Ao abrir,
 * guardamos essa hora; quando a pessoa volta para o site depois de 1 min fora, conferimos de novo. Mudou =
 * teve deploy → recarrega. Não recarrega se houver texto digitado em algum campo (comentário, lance, busca):
 * nesse caso fica para a próxima volta.
 * Toque em notificação com o app aberto em segundo plano: notificacoes.js chama mdUpdateNavigate(url) e, se
 * houver versão nova, a página recarrega já indo para o destino (notícia, leilão).
 */
(function () {
  'use strict';
  var AWAY_MS = 60 * 1000;
  var base = null, pending = false, hiddenAt = 0, navigating = false;

  function stamp() {
    // HEAD não passa pelo service worker (sw.js só trata GET) e no-store ignora o cache do navegador
    return fetch(location.pathname, { method: 'HEAD', cache: 'no-store' })
      .then(function (r) { return r.ok ? (r.headers.get('last-modified') || r.headers.get('etag')) : null; })
      .catch(function () { return null; });
  }
  stamp().then(function (s) { base = s; });

  function check() {
    if (pending) return Promise.resolve(true);
    if (!base) return Promise.resolve(false);
    return stamp().then(function (s) { if (s && s !== base) pending = true; return pending; });
  }

  // texto digitado pela pessoa que se perderia no recarregamento
  function hasTypedText() {
    var els = document.querySelectorAll('textarea, input');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], t = (el.type || 'text').toLowerCase();
      if (el.readOnly || el.disabled) continue;
      if (['text', 'search', 'number', 'email', 'tel', 'url', 'textarea'].indexOf(t) < 0) continue;
      if (el.value && el.value !== el.defaultValue) return true;
    }
    // editor de texto formatado (Admin → Conteúdo da Início)
    var eds = document.querySelectorAll('[contenteditable="true"]');
    for (var j = 0; j < eds.length; j++) if ((eds[j].textContent || '').trim() || eds[j].querySelector('img,table')) return true;
    return false;
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < AWAY_MS) return;
    hiddenAt = 0;
    check().then(function (up) {
      if (!up) return;
      // dá tempo de um toque em notificação (que chega junto com a volta) assumir a navegação
      setTimeout(function () { if (!navigating && !hasTypedText()) location.reload(); }, 1500);
    });
  });

  // Usado pelo toque em notificação: com versão nova, recarrega indo para url; devolve true se assumiu.
  window.mdUpdateNavigate = function (url) {
    return check().then(function (up) {
      if (!up || !url || hasTypedText()) return false;
      navigating = true;
      location.href = url;
      return true;
    });
  };
  window.mdUpdateCheck = check;
})();
