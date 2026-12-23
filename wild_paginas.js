// ================================================================
// MyDeck — minigame "Pokémon Escondidos" nas páginas separadas (wild_paginas.js)
// ================================================================
// 23/12/2026 (correção do celular): o minigame só carregava na Início (index.html). No celular a pessoa passa o
// tempo no Fichário, Sleeves, Moedas e Decks, que são páginas separadas, e nunca via Pokémon. Este arquivo:
//   • carrega wild_pokemon.js depois que a página aparece (mesmo esquema "ocioso" da Início). Só a captura,
//     mochila, missões e batalha; o modo solo (wild_solo*.js) fica só na Início;
//   • não carrega em link compartilhado (?s=, coleção de outra pessoa) nem na demonstração (?demo);
//   • ajusta a posição do botão dos jogos para não ficar por cima do botão "+" (.fn-fab) dessas páginas, e esconde
//     o jogo enquanto uma janela da página (folha, zoom) está aberta.
// sbClient/currentUser vêm do app.js, que todas essas páginas já carregam (mesmo login da Início).
// ================================================================
(function () {
  'use strict';
  if (window.MD_WP_STANDALONE) return; // incluído duas vezes
  window.MD_WP_STANDALONE = true;

  try {
    var q = new URLSearchParams(location.search);
    if (q.get('s') || /[?&]demo\b/.test(location.search)) return;
  } catch (e) { /* segue */ }

  // Seletor das janelas próprias destas páginas. O mesmo está em wild_pokemon.js (wpPageOverlayOpen).
  var OVERLAYS = '.fn-overlay:not([hidden]), #fn-zoom, #sl-zoom, .dk-pr-zoom';
  var JOGO = '.wp-launcher, .wp-panel, .wp-spawn, .wp-intro, .wp-ballpicker';
  var css = [
    // fichario-novo.css não tem --surface3 (o jogo usa para fundos internos): mesmos valores do style.css
    // (html:root pesa mais que o :root do wild_pokemon.js, que entra depois)
    'html:root { --wp-s2: #e3dccb; } html[data-theme="dark"]:root { --wp-s2: #2b2b2b; }',
    // botão dos jogos acima do "+" (fn-fab: 48 px a 20 px do fundo), menu e canto direito de aparição acima dele
    'body.wp-standalone .wp-launcher { right: 18px; bottom: calc(80px + env(safe-area-inset-bottom, 0px)); }',
    'body.wp-standalone .wp-panel { bottom: calc(142px + env(safe-area-inset-bottom, 0px)); }',
    'body.wp-standalone .wp-spawn.wp-br { bottom: calc(146px + env(safe-area-inset-bottom, 0px)); }',
    // sem a barra de baixo da Início, o canto esquerdo pode descer
    'body.wp-standalone .wp-spawn.wp-bl { bottom: calc(24px + env(safe-area-inset-bottom, 0px)); }',
    // o canto de cima ficava sobre o cabeçalho e a barra de busca/filtros (fixos no topo): desce para o meio
    'body.wp-standalone .wp-spawn.wp-tl { top: 42%; }',
    // aviso do jogo no mesmo lugar do aviso da página (sem a barra da Início não precisa subir; a 84 px ficaria
    // por cima do botão dos jogos)
    '@media (max-width: 900px) { body.wp-standalone .wp-toast { bottom: calc(24px + env(safe-area-inset-bottom, 0px)); } }',
    // janela da página aberta ou modo foco: o jogo sai da frente (regras separadas: um navegador sem :has() descarta
    // só a primeira)
    'body.wp-standalone:has(' + OVERLAYS + ') :is(' + JOGO + ') { display: none !important; }',
    'body.wp-standalone:is(.fn-focus, .fn-table-focus) :is(.wp-launcher, .wp-panel) { display: none !important; }'
  ].join('\n');

  function start() {
    if (window.__wpLoaderStarted) return;
    window.__wpLoaderStarted = true;
    document.body.classList.add('wp-standalone');
    var st = document.createElement('style');
    st.id = 'wp-standalone-style';
    st.textContent = css;
    document.head.appendChild(st);
    var e = document.createElement('script');
    e.src = 'wild_pokemon.js';
    e.async = false;
    document.body.appendChild(e);
  }
  function soon() { (window.requestIdleCallback || function (f) { setTimeout(f, 300); })(start, { timeout: 1500 }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(soon, 0); });
  else soon();
})();
