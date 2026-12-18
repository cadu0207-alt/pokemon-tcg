/* MyDeck — texto formatado (18/12/2026)
 * 1) mdSanitizeHtml(html): limpa HTML vindo do editor ou do banco antes de ir para a tela. Usa o DOMPurify
 *    (vendor/purify-*.min.js) com uma lista fechada de etiquetas e atributos. Estilos: só cor, cor de fundo,
 *    alinhamento e recuo. Links: só http(s), mailto e páginas do próprio site; os de fora abrem em outra aba.
 *    Imagens: só https. Classes: só as do próprio site (inicio-rich-*, mdx-*).
 * 2) mdxEditorHtml / mdxInit / mdxGetHtml / mdxGetText / mdxClear: editor no estilo do Word para a aba Admin
 *    (Conteúdo da Início): faixa de ferramentas, área de página, contador de palavras. Colar texto do Word ou
 *    de sites passa pela mesma limpeza; colar ou arrastar imagem envia o arquivo (window.mdxUploadImage).
 * O banco também recusa script, on*=, javascript: etc. (gatilho texto_html_guard) como defesa extra.
 */
(function () {
  'use strict';

  // ── LIMPEZA ─────────────────────────────────────────────────────────────────────────────────────
  var TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'sub', 'sup', 'mark',
    'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div',
    'figure', 'figcaption', 'small', 'code', 'pre'];
  var ATTRS = ['href', 'src', 'alt', 'title', 'style', 'colspan', 'rowspan', 'class', 'target', 'rel'];
  var STYLE_OK = { 'color': 1, 'background-color': 1, 'text-align': 1, 'margin-left': 1, 'padding-left': 1 };
  var CSS_VAL = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.\s,%]+\)|[a-z-]{3,20}|-?\d{1,3}(\.\d+)?(px|em|rem|%))$/i;

  function safeHref(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s) || /^mailto:[^\s"'<>]+$/i.test(s)) return s;
    if (/^(\.\/)?[\w-]+\.html([?#][^\s"'<>]*)?$/i.test(s) || /^[?#][^\s"'<>]*$/.test(s)) return s;
    return '';
  }
  function cleanStyle(v) {
    var out = [];
    String(v || '').split(';').forEach(function (d) {
      var i = d.indexOf(':'); if (i < 0) return;
      var k = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim().replace(/\s*!important$/i, '');
      if (STYLE_OK[k] && CSS_VAL.test(val) && !/url|expression|var\(/i.test(val)) out.push(k + ':' + val);
    });
    return out.join(';');
  }
  var hooked = false;
  function hook() {
    if (hooked || !window.DOMPurify) return;
    hooked = true;
    DOMPurify.addHook('uponSanitizeAttribute', function (node, data) {
      var n = data.attrName;
      if (n === 'style') { data.attrValue = cleanStyle(data.attrValue); if (!data.attrValue) data.keepAttr = false; }
      else if (n === 'class') {
        var c = String(data.attrValue || '').split(/\s+/).filter(function (x) { return /^(inicio-rich-[a-z-]+|mdx-[a-z-]+|has-link|is-single)$/.test(x); }).join(' ');
        data.attrValue = c; if (!c) data.keepAttr = false;
      }
      else if (n === 'href') { var h = safeHref(data.attrValue); if (!h) data.keepAttr = false; else data.attrValue = h; }
      else if (n === 'src') { if (!/^https:\/\//i.test(String(data.attrValue || '').trim())) data.keepAttr = false; }
      else if (n === 'target' || n === 'rel') data.keepAttr = false; // recolocados abaixo
    });
    DOMPurify.addHook('afterSanitizeAttributes', function (node) {
      if (node.tagName === 'A' && node.getAttribute('href')) {
        var h = node.getAttribute('href');
        if (/^https?:\/\//i.test(h) && h.indexOf(location.origin) !== 0) { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer'); }
      }
      if (node.tagName === 'IMG') { node.setAttribute('loading', 'lazy'); node.setAttribute('decoding', 'async'); if (!node.getAttribute('src')) node.remove(); }
    });
  }
  function fallbackText(html) { // sem o DOMPurify carregado: mostra só o texto, nunca HTML
    var d = document.createElement('div'); d.textContent = String(html || '').replace(/<[^>]*>/g, ' ');
    return d.innerHTML;
  }
  function mdSanitizeHtml(html) {
    if (!window.DOMPurify) return fallbackText(html);
    hook();
    return DOMPurify.sanitize(String(html || ''), {
      ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS.concat(['loading', 'decoding']), ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|[\w.-]+\.html|[?#])/i, KEEP_CONTENT: true
    });
  }
  // texto puro a partir do HTML (para o feed, a busca e os avisos)
  function mdHtmlToText(html) {
    var d = document.createElement('div'); d.innerHTML = mdSanitizeHtml(html);
    d.querySelectorAll('br').forEach(function (b) { b.replaceWith('\n'); });
    d.querySelectorAll('th,td').forEach(function (b) { b.append(' '); });
    d.querySelectorAll('p,h2,h3,h4,li,blockquote,tr,figure,div').forEach(function (b) { b.append('\n'); });
    return (d.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  window.mdSanitizeHtml = mdSanitizeHtml;
  window.mdHtmlToText = mdHtmlToText;

  // ── EDITOR ──────────────────────────────────────────────────────────────────────────────────────
  var SV = function (d, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 16) + '" height="' + (s || 16) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var IC = {
    undo: SV('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    redo: SV('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
    bold: SV('<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>'),
    italic: SV('<path d="M19 4h-9"/><path d="M14 20H5"/><path d="M15 4 9 20"/>'),
    underline: SV('<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>'),
    strike: SV('<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>'),
    sub: SV('<path d="m4 5 8 8"/><path d="m12 5-8 8"/><path d="M20 19h-4c0-1.5.44-2 1.5-2.5S20 15.33 20 14c0-.47-.17-.93-.48-1.29a2.11 2.11 0 0 0-2.62-.44c-.42.24-.74.62-.9 1.07"/>'),
    sup: SV('<path d="m4 19 8-8"/><path d="m12 19-8-8"/><path d="M20 12h-4c0-1.5.44-2 1.5-2.5S20 8.33 20 7c0-.47-.17-.93-.48-1.29a2.11 2.11 0 0 0-2.62-.44c-.42.24-.74.62-.9 1.07"/>'),
    color: SV('<path d="M4 20h16"/><path d="m6 16 6-12 6 12"/><path d="M8 12h8"/>'),
    mark: SV('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
    left: SV('<path d="M15 12H3"/><path d="M17 18H3"/><path d="M21 6H3"/>'),
    center: SV('<path d="M17 12H7"/><path d="M19 18H5"/><path d="M21 6H3"/>'),
    right: SV('<path d="M21 12H9"/><path d="M21 18H7"/><path d="M21 6H3"/>'),
    justify: SV('<path d="M3 12h18"/><path d="M3 18h18"/><path d="M3 6h18"/>'),
    ul: SV('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>'),
    ol: SV('<path d="M10 6h11"/><path d="M10 12h11"/><path d="M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>'),
    outdent: SV('<path d="m7 8-4 4 4 4"/><path d="M21 12H11"/><path d="M21 6H11"/><path d="M21 18H11"/>'),
    indent: SV('<path d="m3 8 4 4-4 4"/><path d="M21 12H11"/><path d="M21 6H11"/><path d="M21 18H11"/>'),
    quote: SV('<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2H4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .01-1 1.03V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2h-4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>'),
    link: SV('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
    unlink: SV('<path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><path d="M8 2v3"/><path d="M2 8h3"/><path d="M16 22v-3"/><path d="M22 16h-3"/>'),
    image: SV('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>'),
    card: SV('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6"/><circle cx="12" cy="13" r="3"/>'),
    cta: SV('<rect x="3" y="7" width="18" height="10" rx="5"/><path d="M8 12h8"/>'),
    table: SV('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>'),
    hr: SV('<path d="M3 12h18"/>'),
    imgSm: SV('<rect x="8" y="8" width="8" height="8" rx="1"/>'),
    imgMd: SV('<rect x="6" y="6" width="12" height="12" rx="1.5"/>'),
    imgBg: SV('<rect x="4" y="4" width="16" height="16" rx="1.5"/>'),
    imgLg: SV('<rect x="2" y="3" width="20" height="18" rx="2"/>'),
    flLeft: SV('<rect x="3" y="5" width="9" height="8" rx="1"/><path d="M15 6h6"/><path d="M15 10h6"/><path d="M3 17h18"/>'),
    flCenter: SV('<rect x="7" y="4" width="10" height="9" rx="1"/><path d="M3 17h18"/><path d="M6 21h12"/>'),
    flRight: SV('<rect x="12" y="5" width="9" height="8" rx="1"/><path d="M3 6h6"/><path d="M3 10h6"/><path d="M3 17h18"/>'),
    caption: SV('<rect x="3" y="3" width="18" height="12" rx="2"/><path d="M7 19h10"/>'),
    alt: SV('<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>'),
    swap: SV('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'),
    trash: SV('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
    clear: SV('<path d="M4 7V4h16v3"/><path d="M5 20h6"/><path d="M13 4 8 20"/><path d="m15 15 5 5"/><path d="m20 15-5 5"/>')
  };
  var COLORS = ['#24211c', '#655f53', '#e63946', '#c2410c', '#b07a00', '#06a37f', '#257de0', '#7c3aed', '#db2777'];
  var MARKS = ['#fff3a3', '#ffd6a5', '#c7f5d9', '#cfe7ff', '#f3d1ff', '#ffd1dc'];

  function btn(cmd, ico, title, extra) { return '<button type="button" class="mdx-b" data-cmd="' + cmd + '" title="' + title + '" aria-label="' + title + '"' + (extra || '') + '>' + ico + '</button>'; }
  function grp(label, inner) { return '<div class="mdx-g" role="group" aria-label="' + label + '"><div class="mdx-gi">' + inner + '</div><div class="mdx-gl">' + label + '</div></div>'; }

  function mdxEditorHtml(id, placeholder, maxChars) {
    var sw = function (list, cmd) { return '<div class="mdx-pal" hidden>' + list.map(function (c) { return '<button type="button" class="mdx-sw" data-cmd="' + cmd + '" data-val="' + c + '" style="background:' + c + '" title="' + c + '" aria-label="' + c + '"></button>'; }).join('') + '<button type="button" class="mdx-sw mdx-sw-none" data-cmd="' + cmd + '" data-val="" title="Sem cor" aria-label="Sem cor">×</button></div>'; };
    return '<div class="mdx" id="' + id + '-mdx" data-max="' + (maxChars || 20000) + '">' +
      '<div class="mdx-bar" role="toolbar" aria-label="Formatação do texto">' +
        grp('Desfazer', btn('undo', IC.undo, 'Desfazer (Ctrl+Z)') + btn('redo', IC.redo, 'Refazer (Ctrl+Y)')) +
        grp('Estilo', '<select class="mdx-sel" data-cmd="block" aria-label="Estilo do parágrafo"><option value="p">Normal</option><option value="h2">Título 1</option><option value="h3">Título 2</option><option value="h4">Título 3</option><option value="blockquote">Citação</option><option value="pre">Código</option></select>') +
        grp('Fonte', btn('bold', IC.bold, 'Negrito (Ctrl+B)') + btn('italic', IC.italic, 'Itálico (Ctrl+I)') + btn('underline', IC.underline, 'Sublinhado (Ctrl+U)') + btn('strikeThrough', IC.strike, 'Tachado') +
          btn('subscript', IC.sub, 'Subscrito') + btn('superscript', IC.sup, 'Sobrescrito') +
          '<span class="mdx-pw">' + btn('pal-color', IC.color, 'Cor da fonte') + sw(COLORS, 'foreColor') + '</span>' +
          '<span class="mdx-pw">' + btn('pal-mark', IC.mark, 'Cor do realce') + sw(MARKS, 'hiliteColor') + '</span>') +
        grp('Parágrafo', btn('justifyLeft', IC.left, 'Alinhar à esquerda') + btn('justifyCenter', IC.center, 'Centralizar') + btn('justifyRight', IC.right, 'Alinhar à direita') + btn('justifyFull', IC.justify, 'Justificar') +
          btn('insertUnorderedList', IC.ul, 'Marcadores') + btn('insertOrderedList', IC.ol, 'Numeração') + btn('outdent', IC.outdent, 'Diminuir recuo') + btn('indent', IC.indent, 'Aumentar recuo')) +
        grp('Inserir', btn('link', IC.link, 'Link (Ctrl+K)') + btn('unlink', IC.unlink, 'Remover link') + btn('image', IC.image, 'Imagem') + btn('card', IC.card, 'Carta') + btn('cta', IC.cta, 'Botão de chamada') +
          btn('table', IC.table, 'Tabela') + btn('hr', IC.hr, 'Linha horizontal')) +
        grp('Limpar', btn('removeFormat', IC.clear, 'Limpar formatação')) +
      '</div>' +
      // 18/12/2026: aba "Imagem" — aparece ao clicar numa imagem do texto (como "Formato da Imagem" do Word)
      '<div class="mdx-imgbar" role="toolbar" aria-label="Imagem selecionada" hidden>' +
        '<span class="mdx-imgbar-t">Imagem</span>' +
        grp('Tamanho', btn('img-sz-p', IC.imgSm, 'Pequena (1/3)') + btn('img-sz-m', IC.imgMd, 'Média (1/2)') + btn('img-sz-g', IC.imgBg, 'Grande (3/4)') + btn('img-sz-', IC.imgLg, 'Largura inteira')) +
        grp('Posição', btn('img-al-esq', IC.flLeft, 'À esquerda, com texto ao lado') + btn('img-al-', IC.flCenter, 'No centro') + btn('img-al-dir', IC.flRight, 'À direita, com texto ao lado')) +
        grp('Editar', btn('img-cap', IC.caption, 'Legenda') + btn('img-alt', IC.alt, 'Texto alternativo (acessibilidade)') + btn('img-swap', IC.swap, 'Trocar imagem') + btn('img-del', IC.trash, 'Remover imagem')) +
      '</div>' +
      '<div class="mdx-page"><div class="mdx-ed inicio-article-full-body" id="' + id + '" contenteditable="true" role="textbox" aria-multiline="true" aria-label="' + placeholder + '" data-ph="' + placeholder + '" spellcheck="true" lang="pt-BR"></div></div>' +
      '<div class="mdx-status"><span class="mdx-count">0 palavras · 0 caracteres</span><span class="mdx-msg"></span></div>' +
      '<input type="file" accept="image/*" class="mdx-file" hidden>' +
    '</div>';
  }

  function exec(cmd, val) { try { document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor'); } catch (e) { } document.execCommand(cmd, false, val); }
  function insertHtml(ed, html) { ed.focus(); restoreSel(ed); document.execCommand('insertHTML', false, mdSanitizeHtml(html)); }
  var saved = {};
  function saveSel(ed) { var s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) saved[ed.id] = s.getRangeAt(0).cloneRange(); }
  function restoreSel(ed) { var r = saved[ed.id]; if (!r) return; var s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function msg(root, t, bad) { var m = root.querySelector('.mdx-msg'); m.textContent = t || ''; m.classList.toggle('is-bad', !!bad); }
  function count(root) {
    var ed = root.querySelector('.mdx-ed'), txt = (ed.innerText || '').trim(), words = txt ? txt.split(/\s+/).length : 0, max = +root.dataset.max;
    var c = root.querySelector('.mdx-count'); c.textContent = words + (words === 1 ? ' palavra' : ' palavras') + ' · ' + txt.length + ' caracteres' + (txt.length > max ? ' (máx. ' + max + ')' : '');
    c.classList.toggle('is-bad', txt.length > max);
    ed.classList.toggle('is-empty', !txt && !ed.querySelector('img,table,hr'));
  }
  function syncState(root) {
    root.querySelectorAll('.mdx-b[data-cmd]').forEach(function (b) {
      var c = b.dataset.cmd; if (!/^(bold|italic|underline|strikeThrough|subscript|superscript|justify\w+|insert\w+List)$/.test(c)) return;
      var on = false; try { on = document.queryCommandState(c); } catch (e) { }
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on);
    });
    var sel = root.querySelector('.mdx-sel'); var v = 'p';
    try { v = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, ''); } catch (e) { }
    if (['p', 'h2', 'h3', 'h4', 'blockquote', 'pre'].indexOf(v) < 0) v = 'p'; sel.value = v;
  }

  function askLink(ed) {
    saveSel(ed);
    var cur = ''; var s = getSelection(); var a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement); a = a && a.closest('a'); if (a) cur = a.getAttribute('href') || '';
    var url = prompt('Endereço do link (https://… ou uma página do site, ex.: decks.html):', cur || 'https://');
    if (url === null) return; url = url.trim(); if (!url) return;
    if (!safeHref(url)) { alert('Use um endereço que comece com https:// (ou uma página do site, como decks.html).'); return; }
    ed.focus(); restoreSel(ed);
    if (getSelection().isCollapsed && !a) insertHtml(ed, '<a href="' + esc(url) + '">' + esc(url) + '</a>&nbsp;');
    else exec('createLink', url);
  }
  async function pickImage(root, ed) {
    saveSel(ed);
    var how = window.mdxUploadImage ? confirm('Enviar uma imagem do seu computador?\n\nOK = escolher arquivo · Cancelar = colar o endereço de uma imagem') : false;
    if (how) { var f = root.querySelector('.mdx-file'); f.onchange = function () { var file = f.files && f.files[0]; f.value = ''; if (file) uploadInsert(root, ed, file); }; f.click(); return; }
    var url = prompt('Endereço da imagem (https://…):', 'https://'); if (!url) return; url = url.trim();
    if (!/^https:\/\//i.test(url)) { alert('A imagem precisa de um endereço https://'); return; }
    var cap = prompt('Legenda (opcional):', '') || '';
    insertHtml(ed, '<figure class="inicio-rich-fig"><img src="' + esc(url) + '" alt="' + esc(cap) + '">' + (cap ? '<figcaption>' + esc(cap) + '</figcaption>' : '') + '</figure><p><br></p>');
  }
  async function uploadInsert(root, ed, file) {
    if (!window.mdxUploadImage) { msg(root, 'Envio de imagem indisponível aqui.', true); return; }
    msg(root, 'Enviando a imagem…');
    try { var url = await window.mdxUploadImage(file); insertHtml(ed, '<figure class="inicio-rich-fig"><img src="' + esc(url) + '" alt=""></figure><p><br></p>'); msg(root, 'Imagem inserida.'); count(root); }
    catch (e) { msg(root, 'Não deu para enviar a imagem: ' + (e && e.message ? e.message : e), true); }
  }
  function askCard(ed) {
    saveSel(ed);
    var img = prompt('Imagem da carta (endereço https://…):', 'https://'); if (!img) return; img = img.trim();
    if (!/^https:\/\//i.test(img)) { alert('A imagem precisa de um endereço https://'); return; }
    var nome = prompt('Nome da carta:', '') || '', leg = prompt('Legenda (opcional, ex.: coleção e número):', '') || '';
    var link = (prompt('Link ao tocar (opcional):', '') || '').trim(); if (link && !safeHref(link)) { alert('Link ignorado: use https:// ou uma página do site.'); link = ''; }
    var inner = '<img src="' + esc(img) + '" alt="' + esc(nome) + '">' + (nome ? '<b>' + esc(nome) + '</b>' : '') + (leg ? '<small>' + esc(leg) + '</small>' : '');
    insertHtml(ed, '<div class="inicio-rich-cards is-single">' + (link ? '<a class="inicio-rich-card has-link" href="' + esc(link) + '">' + inner + '</a>' : '<div class="inicio-rich-card">' + inner + '</div>') + '</div><p><br></p>');
  }
  function askCta(ed) {
    saveSel(ed);
    var t = prompt('Texto do botão:', 'Saiba mais'); if (!t) return;
    var link = (prompt('Link do botão (https://… ou página do site):', 'https://') || '').trim();
    if (!safeHref(link)) { alert('Use um endereço que comece com https:// (ou uma página do site).'); return; }
    insertHtml(ed, '<p><a class="inicio-rich-cta" href="' + esc(link) + '">' + esc(t) + '</a></p><p><br></p>');
  }
  function askTable(ed) {
    saveSel(ed);
    var r = parseInt(prompt('Quantas linhas?', '3'), 10), c = parseInt(prompt('Quantas colunas?', '3'), 10);
    if (!(r > 0 && c > 0)) return; r = Math.min(r, 30); c = Math.min(c, 8);
    var h = '<table class="mdx-table"><thead><tr>' + Array(c).fill('<th>Título</th>').join('') + '</tr></thead><tbody>';
    for (var i = 1; i < r; i++) h += '<tr>' + Array(c).fill('<td><br></td>').join('') + '</tr>';
    insertHtml(ed, h + '</tbody></table><p><br></p>');
  }

  // ── edição de imagem do texto (18/12/2026) ──
  var SZ = ['mdx-sz-p', 'mdx-sz-m', 'mdx-sz-g'], AL = ['mdx-al-esq', 'mdx-al-dir'];
  function figOf(img) {
    var f = img.closest('figure');
    if (f) return f;
    if (img.closest('.inicio-rich-card')) return null; // imagem de carta: só troca/remove
    f = document.createElement('figure'); f.className = 'inicio-rich-fig';
    var a = img.parentElement && img.parentElement.tagName === 'A' && img.parentElement.childNodes.length === 1 ? img.parentElement : img;
    a.parentNode.insertBefore(f, a); f.appendChild(a); return f;
  }
  function selImg(root) { return root.querySelector('.mdx-ed img.mdx-img-sel'); }
  function showImgBar(root, img) {
    root.querySelectorAll('.mdx-ed img.mdx-img-sel').forEach(function (i) { if (i !== img) { i.classList.remove('mdx-img-sel'); if (!i.className) i.removeAttribute('class'); } });
    var bar = root.querySelector('.mdx-imgbar');
    if (!img) { bar.hidden = true; return; }
    img.classList.add('mdx-img-sel'); bar.hidden = false;
    var f = img.closest('figure'), card = !!img.closest('.inicio-rich-card');
    bar.querySelectorAll('[data-cmd^="img-sz-"],[data-cmd^="img-al-"],[data-cmd="img-cap"]').forEach(function (b) {
      b.disabled = card;
      var c = b.dataset.cmd, on = false;
      if (!card && c.indexOf('img-sz-') === 0) { var v = c.slice(7); on = v ? !!(f && f.classList.contains('mdx-sz-' + v)) : !(f && SZ.some(function (k) { return f.classList.contains(k); })); }
      if (!card && c.indexOf('img-al-') === 0) { var w = c.slice(7); on = w ? !!(f && f.classList.contains('mdx-al-' + w)) : !(f && AL.some(function (k) { return f.classList.contains(k); })); }
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on);
    });
  }
  async function imgCmd(root, ed, c) {
    var img = selImg(root); if (!img) return;
    if (c === 'img-del') { var box = img.closest('figure') || img.closest('.inicio-rich-cards') || img; box.remove(); showImgBar(root, null); count(root); return; }
    if (c === 'img-alt') { var t = prompt('Texto alternativo (descreve a imagem para quem usa leitor de tela):', img.getAttribute('alt') || ''); if (t !== null) img.setAttribute('alt', t.trim()); return; }
    if (c === 'img-swap') {
      var up = window.mdxUploadImage ? confirm('Trocar por uma imagem do seu computador?\n\nOK = escolher arquivo · Cancelar = colar o endereço de uma imagem') : false;
      if (up) {
        var fi = root.querySelector('.mdx-file');
        fi.onchange = async function () {
          var file = fi.files && fi.files[0]; fi.value = ''; if (!file) return;
          msg(root, 'Enviando a imagem…');
          try { var u = await window.mdxUploadImage(file); img.src = u; msg(root, 'Imagem trocada.'); } catch (e) { msg(root, 'Não deu para enviar a imagem: ' + (e && e.message ? e.message : e), true); }
        };
        fi.click(); return;
      }
      var url = prompt('Endereço da nova imagem (https://…):', img.getAttribute('src') || 'https://'); if (!url) return; url = url.trim();
      if (!/^https:\/\//i.test(url)) { alert('A imagem precisa de um endereço https://'); return; }
      img.src = url; msg(root, 'Imagem trocada.'); return;
    }
    var f = figOf(img); if (!f) return;
    if (c === 'img-cap') {
      var cap = f.querySelector('figcaption');
      var txt = prompt('Legenda (deixe vazio para tirar):', cap ? cap.textContent : ''); if (txt === null) return; txt = txt.trim();
      if (!txt) { if (cap) cap.remove(); }
      else { if (!cap) { cap = document.createElement('figcaption'); f.appendChild(cap); } cap.textContent = txt; }
    } else if (c.indexOf('img-sz-') === 0) { SZ.forEach(function (k) { f.classList.remove(k); }); if (c.slice(7)) f.classList.add('mdx-sz-' + c.slice(7)); }
    else if (c.indexOf('img-al-') === 0) { AL.forEach(function (k) { f.classList.remove(k); }); if (c.slice(7)) f.classList.add('mdx-al-' + c.slice(7)); }
    showImgBar(root, img); count(root);
  }

  function mdxInit(id) {
    var root = document.getElementById(id + '-mdx'); if (!root || root.dataset.ready) return; root.dataset.ready = '1';
    var ed = root.querySelector('.mdx-ed');
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { }
    root.querySelector('.mdx-bar').addEventListener('mousedown', function (e) { if (e.target.closest('.mdx-b,.mdx-sw')) e.preventDefault(); }); // não tira a seleção do texto
    root.querySelector('.mdx-imgbar').addEventListener('mousedown', function (e) { if (e.target.closest('.mdx-b')) e.preventDefault(); });
    ed.addEventListener('click', function (e) { var im = e.target.closest('img'); showImgBar(root, im && ed.contains(im) ? im : null); });
    ed.addEventListener('keydown', function (e) {
      var im = selImg(root); if (!im) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); imgCmd(root, ed, 'img-del'); }
      else if (e.key === 'Escape') showImgBar(root, null);
      else showImgBar(root, null);
    });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('.mdx-b,.mdx-sw'); if (!b) return;
      var c = b.dataset.cmd;
      if (c.indexOf('img-') === 0) { imgCmd(root, ed, c); return; }
      root.querySelectorAll('.mdx-pal').forEach(function (p) { if (!b.parentElement.contains(p) || b.classList.contains('mdx-sw')) p.hidden = true; });
      if (c === 'pal-color' || c === 'pal-mark') { var p = b.parentElement.querySelector('.mdx-pal'); p.hidden = !p.hidden; return; }
      ed.focus();
      if (c === 'foreColor' || c === 'hiliteColor') exec(c, b.dataset.val || (c === 'foreColor' ? 'inherit' : 'transparent'));
      else if (c === 'link') askLink(ed);
      else if (c === 'image') pickImage(root, ed);
      else if (c === 'card') askCard(ed);
      else if (c === 'cta') askCta(ed);
      else if (c === 'table') askTable(ed);
      else if (c === 'hr') insertHtml(ed, '<hr><p><br></p>');
      else if (c === 'removeFormat') { exec('removeFormat'); exec('formatBlock', '<p>'); }
      else exec(c);
      count(root); syncState(root);
    });
    root.querySelector('.mdx-sel').addEventListener('change', function (e) { ed.focus(); restoreSel(ed); exec('formatBlock', '<' + e.target.value + '>'); syncState(root); });
    ed.addEventListener('keyup', function () { saveSel(ed); syncState(root); });
    ed.addEventListener('mouseup', function () { saveSel(ed); syncState(root); });
    ed.addEventListener('blur', function () { saveSel(ed); });
    ed.addEventListener('input', function () { count(root); });
    ed.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); askLink(ed); }
      if (e.key === 'Tab' && ed.contains(getSelection().anchorNode) && getSelection().anchorNode.parentElement && getSelection().anchorNode.parentElement.closest('li')) { e.preventDefault(); exec(e.shiftKey ? 'outdent' : 'indent'); }
    });
    // colar: imagem vira envio; texto do Word/sites entra limpo
    ed.addEventListener('paste', function (e) {
      e.stopPropagation();
      var dt = e.clipboardData; if (!dt) return;
      var img = Array.prototype.find.call(dt.items || [], function (it) { return it.kind === 'file' && /^image\//.test(it.type); });
      if (img) { e.preventDefault(); uploadInsert(root, ed, img.getAsFile()); return; }
      var html = dt.getData('text/html');
      e.preventDefault();
      if (html) {
        html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<o:p>\s*<\/o:p>/g, '').replace(/class="?Mso\w*"?/g, '');
        document.execCommand('insertHTML', false, mdSanitizeHtml(html));
      } else {
        var t = dt.getData('text/plain') || '';
        document.execCommand('insertHTML', false, t.split(/\n{2,}/).map(function (par) { return '<p>' + esc(par).replace(/\n/g, '<br>') + '</p>'; }).join(''));
      }
      count(root);
    });
    ed.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.some.call(e.dataTransfer.items || [], function (i) { return i.kind === 'file'; })) { e.preventDefault(); e.stopPropagation(); } });
    ed.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /^image\//.test(f.type)) { e.preventDefault(); e.stopPropagation(); uploadInsert(root, ed, f); }
    });
    document.addEventListener('click', function (e) { if (!root.contains(e.target)) root.querySelectorAll('.mdx-pal').forEach(function (p) { p.hidden = true; }); });
    count(root);
  }
  function mdxGetHtml(id) {
    var ed = document.getElementById(id); if (!ed) return '';
    var h = mdSanitizeHtml(ed.innerHTML.replace(/\s?mdx-img-sel/g, '').replace(/ class=""/g, '')).replace(/(<p><br><\/p>\s*)+$/i, '').trim();
    return mdHtmlToText(h) || /<(img|table|hr)\b/i.test(h) ? h : '';
  }
  function mdxGetText(id) { return mdHtmlToText(mdxGetHtml(id)); }
  function mdxClear(id) { var ed = document.getElementById(id); if (ed) { ed.innerHTML = ''; var r = document.getElementById(id + '-mdx'); if (r) count(r); } }
  function mdxSetHtml(id, html) {
    var ed = document.getElementById(id); if (!ed) return;
    ed.innerHTML = mdSanitizeHtml(html || '');
    var r = document.getElementById(id + '-mdx'); if (r) { showImgBar(r, null); count(r); }
  }
  function mdxCheck(id) { var r = document.getElementById(id + '-mdx'); return !r || mdxGetText(id).length <= +r.dataset.max; }

  window.mdxEditorHtml = mdxEditorHtml; window.mdxInit = mdxInit;
  window.mdxGetHtml = mdxGetHtml; window.mdxGetText = mdxGetText; window.mdxClear = mdxClear; window.mdxCheck = mdxCheck; window.mdxSetHtml = mdxSetHtml;
})();
