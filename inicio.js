// ================================================================
// MyDeck — Aba "🏠 Início" (inicio.js)
// Criado 23/08/2026 a pedido do Eduardo: primeira aba do menu, com
// Novidades do MyDeck (reaproveita site_updates), Notícias do Mundo
// Pokémon (agora com título/subtítulo/texto — matéria de verdade, não
// mais um textarea solto), Vídeos da Comunidade (TikTok/YouTube
// reproduzidos direto no site, não só linkados), Links Úteis e a
// Revista MyDeck (artigos de verdade).
//
// REVISADO 24/08/2026 (pedido do Eduardo):
// - Corrigido XSS armazenado: todo texto vindo do banco (notícia,
//   comentário, artigo, vídeo, link) passa por inicioEsc()/inicioEscML()
//   antes de entrar no innerHTML. Antes ia direto — qualquer usuário
//   logado podia postar um comentário com HTML/JS e ele executava na
//   tela de quem visse a aba Início.
// - Vídeos (YouTube/TikTok) agora tocam embutidos no site (iframe/embed
//   oficial) em vez de só abrir link em nova aba.
// - Notícia virou "matéria": título + subtítulo (opcionais, mas usados
//   no formulário) + texto, com uma tela de leitura (modal) própria —
//   os comentários vivem lá, não mais espremidos dentro do card do feed.
// - Notícias/Vídeos/Links/Revista deixaram de ser 4 seções separadas e
//   viraram um feed único (loadInicioFeed), ordenado por data (mais novo
//   primeiro) com scroll infinito — ver INICIO_FEED_ITEMS/inicioRenderFeedPage.
//   Vídeo ganhou mais espaço no feed (coluna única, não mais grid).
//
// Publicação de notícias/vídeos/links/artigos acontece só na aba Admin
// (ver home_content_admin.js) por quem tem hasPerm('inicio')
// (staff_access.js). Aqui é só leitura + comentários, abertos a
// qualquer usuário logado.
//
// Depende de sbClient/currentUser/uid() (app.js) e hasPerm() (staff_
// access.js) já definidos — carrega depois dos dois. Back-end: ver
// home_content_setup.sql (tabelas pokemon_news/pokemon_news_views/
// pokemon_news_comments/community_videos/community_links/
// magazine_articles + RPCs fn_register_news_view/fn_news_view_counts)
// + home_content_news_title_24ago2026.sql (colunas title/subtitle
// novas em pokemon_news — rodar depois do setup original).
// ================================================================

const INICIO_MEDIA_LABEL = { image: 'imagem', video: 'vídeo', none: '' };
// Ícone SVG padrão do site (icones.js); sem o conjunto carregado devolve vazio.
const inicioIco = (n, sz) => (typeof MD_ICO === 'function' ? MD_ICO(n, { size: sz || 16 }) : '');
// Títulos cadastrados no painel podem começar com emoji (ex.: "🔔 Avisos do Leilão"): o site não mostra mais emoji de enfeite.
const inicioClean = (t) => String(t == null ? '' : t).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

// ── SEGURANÇA — escape de HTML (corrige XSS 24/08/2026) ────────────
// Qualquer texto que veio do banco (usuário comum inclui: comentário;
// admin inclui: notícia/vídeo/link/artigo) passa por aqui antes de virar
// innerHTML. Sem isso, um comentário tipo "<img src=x onerror=...>"
// executava no navegador de quem visse a aba.
function inicioEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
// Igual, mas preserva quebra de linha (pra texto de matéria/artigo/comentário
// digitado em textarea, onde \n importa pra leitura).
function inicioEscML(s) {
  return inicioEsc(s).replace(/\n/g, '<br>');
}
// URL só entra em href/src se for http(s) — evita "javascript:" etc.
function inicioSafeUrl(u) {
  const s = String(u == null ? '' : u).trim();
  return /^https?:\/\//i.test(s) ? s : '#';
}
// ── TEXTO RICO DA NOTÍCIA (18/12/2026, pedido do Eduardo) ──────────
// O corpo continua texto puro no banco; algumas marcações viram cartas, imagens e links na tela da matéria:
//   [carta URL_DA_IMAGEM | Nome | Legenda | LINK]  → carta clicável (linhas seguidas viram uma grade)
//   [img URL_DA_IMAGEM | Legenda]                   → imagem larga com legenda
//   [botao Texto | LINK]                            → botão de chamada
//   [texto](LINK)                                   → link no meio da frase
// Cada pedaço passa pelo inicioEsc e todo link/imagem pelo inicioSafeHref (só http(s) ou página do próprio site).
// No feed (card e "Leia mais") as marcações somem: inicioPlainBody.
function inicioSafeHref(u) {
  const s = String(u == null ? '' : u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(\.\/)?[\w-]+\.html(#[^\s"'<>]*)?$/i.test(s) || /^[?#][^\s"'<>]*$/.test(s)) return s;
  return '';
}
const INICIO_RICH_LINE = /^\[(carta|img|botao)\s+([^\]]*)\]$/i;
function inicioRichParts(s) { return String(s).split('|').map(x => x.trim()); }
function inicioRichLinkAttrs(href) {
  return 'href="' + inicioEsc(href) + '"' + (/^https?:\/\//i.test(href) && href.indexOf(location.origin) !== 0 ? ' target="_blank" rel="noopener"' : '');
}
function inicioRichInline(line) {
  // escapa primeiro; o link é montado com as partes já escapadas
  return inicioEsc(line).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, txt, url) {
    const raw = url.replace(/&amp;/g, '&');
    const href = inicioSafeHref(raw);
    return href ? '<a class="inicio-rich-link" ' + inicioRichLinkAttrs(href) + ' onclick="event.stopPropagation()">' + txt + '</a>' : txt;
  });
}
function inicioRichCard(p) {
  const img = inicioSafeHref(p[0]), href = inicioSafeHref(p[3] || '');
  if (!/^https?:\/\//i.test(img)) return '';
  const inner = '<img src="' + inicioEsc(img) + '" alt="' + inicioEsc(p[1] || '') + '" loading="lazy" decoding="async">' +
    (p[1] ? '<b>' + inicioEsc(p[1]) + '</b>' : '') + (p[2] ? '<small>' + inicioEsc(p[2]) + '</small>' : '');
  return href ? '<a class="inicio-rich-card has-link" ' + inicioRichLinkAttrs(href) + '>' + inner + '</a>' : '<div class="inicio-rich-card">' + inner + '</div>';
}
function inicioRichBody(body) {
  const lines = String(body == null ? '' : body).split('\n');
  let out = '', cards = [], afterBlock = false;
  const flushCards = () => {
    if (!cards.length) return;
    out += '<div class="inicio-rich-cards' + (cards.length === 1 ? ' is-single' : '') + '">' + cards.join('') + '</div>';
    cards = []; afterBlock = true;
  };
  lines.forEach((line) => {
    const m = INICIO_RICH_LINE.exec(line.trim());
    const kind = m ? m[1].toLowerCase() : '';
    if (kind === 'carta') { const c = inicioRichCard(inicioRichParts(m[2])); if (c) { cards.push(c); return; } }
    flushCards();
    if (kind === 'img') {
      const p = inicioRichParts(m[2]), src = inicioSafeHref(p[0]);
      if (/^https?:\/\//i.test(src)) {
        out += '<figure class="inicio-rich-fig"><img src="' + inicioEsc(src) + '" alt="' + inicioEsc(p[1] || '') + '" loading="lazy" decoding="async">' +
          (p[1] ? '<figcaption>' + inicioEsc(p[1]) + '</figcaption>' : '') + '</figure>';
        afterBlock = true; return;
      }
    }
    if (kind === 'botao') {
      const p = inicioRichParts(m[2]), href = inicioSafeHref(p[1] || '');
      if (href && p[0]) { out += '<a class="inicio-rich-cta" ' + inicioRichLinkAttrs(href) + '>' + inicioEsc(p[0]) + '</a><br>'; afterBlock = true; return; }
    }
    // bloco (cartas/imagem/botão) já tem margem própria: a linha em branco logo depois não vira outro espaço
    if (!line.trim() && afterBlock) return;
    out += inicioRichInline(line) + '<br>'; afterBlock = false;
  });
  flushCards();
  return out.replace(/(<br>)+$/, '');
}
function inicioPlainBody(body) {
  return String(body == null ? '' : body).split('\n')
    .filter(l => !INICIO_RICH_LINE.test(l.trim()))
    .join('\n').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
}

// Corta no espaço mais próximo (não no meio da palavra) — corrigido 24/08/2026,
// o Eduardo reparou "prepa…"/"Reinad…" feio nos cards de notícia antiga (sem
// título — cai no fallback que usa o começo do corpo).
function inicioTruncate(s, max) {
  const str = String(s == null ? '' : s);
  if (str.length <= max) return str;
  const cut = str.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut) + '…';
}

// 17/10/2026: "há 3 dias" em vez de só 09/10/2026 — dá noção de quão fresco é o conteúdo. Passou de 30 dias
// volta pra data completa. inicioDateTitle() mantém a data exata ao passar o mouse.
function inicioDateLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 0) return d.toLocaleDateString('pt-BR');
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 7) return 'há ' + days + ' dias';
  if (days < 30) { const w = Math.floor(days / 7); return 'há ' + w + (w === 1 ? ' semana' : ' semanas'); }
  return d.toLocaleDateString('pt-BR');
}
function inicioDateTitle(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? ' title="' + inicioEsc(d.toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })) + '"' : '';
}

// ── VÍDEO EMBUTIDO — extrai ID do YouTube/TikTok pra tocar no site ──
function inicioYoutubeId(url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}
function inicioTiktokId(url) {
  if (!url) return null;
  const m = String(url).match(/\/video\/(\d+)/);
  return m ? m[1] : null;
}
// Monta o embed real (iframe do YouTube / embed oficial do TikTok). Se não
// reconhecer a URL, cai num link "▶ Assistir" pra fora — nunca quebra.
function inicioVideoEmbedHtml(platform, url, title) {
  const safeUrl = inicioSafeUrl(url);
  if (platform === 'youtube') {
    const yid = inicioYoutubeId(url);
    if (yid) {
      // 17/10/2026: o iframe só nasce no clique. Antes cada vídeo do feed carregava o player inteiro do YouTube na
      // abertura (6 iframes nos 12 primeiros itens); agora é uma miniatura (~20 KB) com botão de play.
      return '<div class="inicio-video-embed inicio-yt-facade" data-yid="' + yid + '" data-title="' + inicioEsc(title || 'Vídeo') + '" role="button" tabindex="0" ' +
        'aria-label="Reproduzir vídeo: ' + inicioEsc(title || 'Vídeo') + '" onclick="event.stopPropagation();inicioPlayYoutube(this)" ' +
        'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();event.stopPropagation();inicioPlayYoutube(this)}">' +
        '<img src="https://i.ytimg.com/vi/' + yid + '/hqdefault.jpg" alt="" loading="lazy" decoding="async"><span class="inicio-yt-play" aria-hidden="true">▶</span></div>';
    }
  } else if (platform === 'tiktok') {
    const tid = inicioTiktokId(url);
    if (tid) {
      return '<blockquote class="tiktok-embed" cite="' + safeUrl + '" data-video-id="' + tid + '" style="max-width:325px;min-width:245px;margin:0 auto"><section></section></blockquote>';
    }
  }
  const label = platform === 'tiktok' ? 'TikTok' : platform === 'youtube' ? 'YouTube' : 'vídeo';
  return '<a class="inicio-video-fallback" href="' + safeUrl + '" target="_blank" rel="noopener">▶ Assistir no ' + label + '</a>';
}
function inicioPlayYoutube(el) {
  const yid = el.getAttribute('data-yid');
  if (!yid || !/^[A-Za-z0-9_-]{6,}$/.test(yid)) return;
  el.classList.remove('inicio-yt-facade');
  el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('onclick'); el.removeAttribute('onkeydown');
  el.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + yid + '?autoplay=1" title="' + inicioEsc(el.getAttribute('data-title') || 'Vídeo') +
    '" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
  const f = el.querySelector('iframe'); if (f) f.focus();
}
window.inicioPlayYoutube = inicioPlayYoutube;

// O embed.js do TikTok processa <blockquote class="tiktok-embed"> presentes
// no DOM no momento em que ele carrega/roda. Como os cards são inseridos
// via innerHTML depois (SPA), precisa recarregar o script toda vez que
// aparece um TikTok novo na tela — troca a tag antiga por uma nova.
function inicioReloadTiktokEmbed() {
  const old = document.getElementById('inicio-tiktok-embed-script');
  if (old) old.remove();
  const s = document.createElement('script');
  s.id = 'inicio-tiktok-embed-script';
  s.async = true;
  s.src = 'https://www.tiktok.com/embed.js';
  document.body.appendChild(s);
}

// 17/10/2026 (bug "Início vazia pra visitante"): quem chamava renderInicio() na abertura era só o gancho em
// _updateUserChip (fim deste arquivo), disparado pelo evento INITIAL_SESSION do Supabase. Sem sessão salva esse
// evento sai quase na hora — antes deste script instalar o gancho — e a Início ficava só com os títulos. Agora
// também renderiza no DOMContentLoaded; INICIO_LAST evita refazer tudo quando os dois caminhos disparam juntos
// (mesmo usuário, menos de 2,5 s). Troca de conta (uid diferente) sempre re-renderiza.
let INICIO_LAST = { t: 0, uid: undefined };

async function renderInicio() {
  // 29/08/2026 (Opção 1 — Início pública): antes exigia currentUser; agora
  // qualquer visitante (logado ou não) vê o feed. Login só é pedido pra
  // interagir (comentar) ou pra entrar nas abas pessoais — ver o gate em
  // go()/app.js e as policies de leitura pública em
  // inicio_publico_setup.sql.
  if (!sbClient) return;
  const me = (typeof uid === 'function' && uid()) || null;
  // 17/10/2026 (cache): voltar pra Início refazia ~10 consultas e jogava a rolagem pro topo. Mesmo usuário e
  // feed já carregado com sucesso (ok) => reaproveita a tela por 3 min (20 s pra quem publica conteúdo, pra ver
  // a própria postagem logo). Dentro de 2,5 s (os dois gatilhos da abertura) pula sempre, carregado ou não.
  const age = Date.now() - INICIO_LAST.t;
  const ttl = (typeof hasPerm === 'function' && hasPerm('inicio')) ? 20000 : 180000;
  if (INICIO_LAST.uid === me && (age < 2500 || (INICIO_LAST.ok && age < ttl))) return;
  INICIO_LAST = { t: Date.now(), uid: me, ok: false };
  closeInicioArticle();
  if (inicioFeedObserver) { inicioFeedObserver.disconnect(); inicioFeedObserver = null; }
  renderInicioWelcome(me);
  renderInicioHero();
  loadInicioUpdates();
  loadInicioFeed();
}

// Mesma lógica de "número de geração" do loadInicioFeed() — evita que uma
// chamada antiga (disparada por um _updateUserChip anterior) sobrescreva
// o resultado de uma chamada mais nova quando o app.js chama renderInicio()
// mais de uma vez em sequência (ex.: INITIAL_SESSION + SIGNED_IN no login).
// ── BOAS-VINDAS (17/10/2026) — só pra visitante sem login ───────────
// Quem chega por link (TikTok, WhatsApp) não via o que o MyDeck é. Faixa curta com 3 benefícios reais
// (abas que existem hoje) e o caminho pra criar conta/entrar; some ao logar e pode ser dispensada por 7 dias.
const INICIO_WELCOME_KEY = 'mydeck_welcome_dismiss';
function inicioWelcomeDismissed() {
  try {
    const t = parseInt(localStorage.getItem(INICIO_WELCOME_KEY) || '0', 10);
    return !!t && Date.now() - t < 7 * 86400000;
  } catch (e) { return false; }
}
function renderInicioWelcome(me) {
  const slot = document.getElementById('inicio-welcome-slot');
  if (!slot) return;
  if (me || inicioWelcomeDismissed()) { slot.innerHTML = ''; return; }
  const ic = (d) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
  const feats = [
    [ic('<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>'), 'Fichários', 'Master sets e fichários do seu jeito. Marque cada carta e monte junto com amigos.'],
    [ic('<path d="M3 3v18h18"/><path d="M7 15v3"/><path d="M12 10v8"/><path d="M17 6v12"/>'), 'Dashboard', 'Progresso de cada coleção e o valor do seu patrimônio ao longo do tempo.'],
    [ic('<rect x="8" y="6" width="12" height="15" rx="2"/><path d="M16 6V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/>'), 'Decks', 'Monte seus decks e veja os decks prontos do meta físico e online.'],
    [ic('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 8h14"/>'), 'Sleeves', 'Organize sua coleção de sleeves e acompanhe o que falta.'],
    [ic('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>'), 'Centralização', 'Meça a centralização da carta pela foto antes de mandar graduar.'],
    [ic('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4"/><path d="m15.4 6.5-6.8 4"/>'), 'Compartilhe', 'Mostre sua coleção por link ou imagem. Cartas em português, inglês e japonês.']
  ];
  slot.innerHTML =
    '<section class="inicio-welcome iw2" aria-label="Boas-vindas ao MyDeck">' +
      '<button type="button" class="inicio-welcome-x" aria-label="Dispensar" onclick="inicioWelcomeDismiss()">' + ic('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>') + '</button>' +
      '<div class="iw2-head">' +
        '<div class="inicio-welcome-eyebrow">Bem-vindo ao MyDeck</div>' +
        '<h2 class="inicio-welcome-title">Sua coleção de Pokémon TCG organizada em um só lugar</h2>' +
        '<p class="iw2-sub">Fichários, decks, sleeves e o valor das suas cartas, juntos em um só site.</p>' +
      '</div>' +
      '<ul class="iw2-grid">' +
        feats.map(f => '<li class="iw2-item"><span class="iw2-ic">' + f[0] + '</span><b>' + f[1] + '</b><span class="iw2-txt">' + f[2] + '</span></li>').join('') +
      '</ul>' +
      '<p class="iw2-sub" style="margin:-10px auto 20px;font-size:13.5px"><b>E tem um jogo:</b> Pokémon de Kanto se escondem pelos cantos do site. Toque quando um aparecer para capturar.</p>' +
      '<div class="inicio-welcome-actions">' +
        '<button type="button" class="inicio-welcome-cta" onclick="inicioWelcomeAuth(\'signup\')">Criar minha conta</button>' +
        '<button type="button" class="inicio-welcome-sec" onclick="inicioWelcomeAuth(\'login\')">Já tenho conta</button>' +
      '</div>' +
    '</section>';
}
function inicioWelcomeAuth(tab) {
  if (typeof _showAuth === 'function') _showAuth(true);
  if (typeof authSwitchTab === 'function') authSwitchTab(tab);
}
function inicioWelcomeDismiss() {
  try { localStorage.setItem(INICIO_WELCOME_KEY, String(Date.now())); } catch (e) { /* ok */ }
  const slot = document.getElementById('inicio-welcome-slot');
  if (slot) slot.innerHTML = '';
}
window.inicioWelcomeAuth = inicioWelcomeAuth; window.inicioWelcomeDismiss = inicioWelcomeDismiss;

let INICIO_HERO_REQ = 0;

// ── HERO — puxa o artigo em destaque da Revista ────────────────────
async function renderInicioHero() {
  const holder = document.getElementById('inicio-hero-wrap');
  if (!holder) return;
  const reqId = ++INICIO_HERO_REQ;

  const { data, error } = await sbClient
    .from('magazine_articles')
    .select('id,title,subtitle,tag,author_uid,published_at')
    .eq('is_featured', true)
    .order('published_at', { ascending: false })
    .limit(1);
  if (reqId !== INICIO_HERO_REQ) return;

  if (error || !data || !data.length) {
    holder.innerHTML = '';
    return;
  }

  const a = data[0];
  const dt = a.published_at ? new Date(a.published_at).toLocaleDateString('pt-BR') : '';
  holder.innerHTML =
    '<div class="inicio-hero">' +
      '<div class="inicio-hero-eyebrow">' + inicioEsc(a.tag || 'Destaque') + ' · Revista MyDeck</div>' +
      '<h2 class="inicio-hero-title">' + inicioEsc(inicioClean(a.title)) + '</h2>' +
      (a.subtitle ? '<div class="inicio-hero-sub">' + inicioEsc(a.subtitle) + '</div>' : '') +
      '<div class="inicio-hero-meta">' + dt + '</div>' +
    '</div>';
}

let INICIO_UPDATES_REQ = 0;

// ── NOVIDADES DO MYDECK — reaproveita site_updates ──────────────────
async function loadInicioUpdates() {
  const holder = document.getElementById('inicio-updates-wrap');
  if (!holder) return;
  const reqId = ++INICIO_UPDATES_REQ;
  const cachedUp = inicioCacheGet('updates');
  if (cachedUp && cachedUp.length && !holder.querySelector('.inicio-shelf')) inicioDrawUpdates(holder, cachedUp);
  else if (!holder.querySelector('.inicio-shelf')) holder.innerHTML = '<div class="admin-stats-loading">Carregando...</div>';

  const { data, error } = await sbClient
    .from('site_updates')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(6);
  if (reqId !== INICIO_UPDATES_REQ) return;

  if (error) { if (!holder.querySelector('.inicio-shelf')) holder.innerHTML = '<div class="admin-stats-loading">Erro ao carregar.</div>'; return; }

  const rows = data || [];
  if (!rows.length) { holder.innerHTML = '<div class="admin-stats-loading">Nenhuma novidade publicada ainda.</div>'; return; }
  inicioCacheSet('updates', rows.map(function (u) { return { title: u.title, message: u.message, created_at: u.created_at }; }));
  inicioDrawUpdates(holder, rows);
}
// 29/12/2026: os cartões das Novidades abrem a novidade inteira (antes não eram clicáveis e o texto ficava cortado em 2 linhas).
let INICIO_UPDATES_ROWS = [];
function inicioDrawUpdates(holder, rows) {
  INICIO_UPDATES_ROWS = rows.slice();
  holder.innerHTML = '<div class="inicio-shelf">' + rows.map(function (u, i) {
    const dt = inicioDateLabel(u.created_at);
    return (
      '<div class="inicio-update-card" role="button" tabindex="0" data-upd="' + i + '" aria-label="Abrir novidade: ' + inicioEsc(inicioClean(u.title)) + '">' +
        '<div class="inicio-update-title">' + inicioEsc(inicioClean(u.title)) + '</div>' +
        (u.message ? '<div class="inicio-update-msg">' + inicioEsc(inicioClean(u.message)) + '</div>' : '') +
        '<div class="inicio-update-date">' + dt + '</div>' +
      '</div>'
    );
  }).join('') + '</div>';
}

function openInicioUpdate(i) {
  const u = INICIO_UPDATES_ROWS[i];
  const modal = document.getElementById('inicio-article-modal');
  if (!u || !modal) return;
  const dt = u.created_at ? new Date(u.created_at).toLocaleDateString('pt-BR') : '';
  modal.innerHTML =
    '<div class="inicio-modal-backdrop" onclick="closeInicioArticle()"></div>' +
    '<div class="inicio-modal-card" role="dialog" aria-modal="true" aria-labelledby="inicio-upd-title">' +
      '<button type="button" class="inicio-modal-close" onclick="closeInicioArticle()" title="Fechar" aria-label="Fechar">✕</button>' +
      '<div class="inicio-article-tag-row">Novidades do MyDeck' + (dt ? ' · ' + dt : '') + '</div>' +
      '<h2 class="inicio-article-full-title" id="inicio-upd-title">' + inicioEsc(inicioClean(u.title) || 'Novidade') + '</h2>' +
      (u.message ? '<div class="inicio-article-full-body">' + inicioRichBody(inicioClean(u.message)) + '</div>' : '') +
    '</div>';
  modal.style.display = '';
  document.body.classList.add('inicio-modal-open');
  document.addEventListener('keydown', inicioModalEscHandler);
  const c = modal.querySelector('.inicio-modal-close'); if (c) c.focus();
}
window.openInicioUpdate = openInicioUpdate;
document.addEventListener('click', function (e) {
  const card = e.target.closest && e.target.closest('#inicio-updates-wrap .inicio-update-card[data-upd]');
  if (card) openInicioUpdate(+card.dataset.upd);
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest && e.target.closest('#inicio-updates-wrap .inicio-update-card[data-upd]');
  if (card) { e.preventDefault(); openInicioUpdate(+card.dataset.upd); }
});

// ── FEED ÚNICO — 24/08/2026 (pedido do Eduardo) ─────────────────────
// Antes eram 4 seções separadas (Notícias / Vídeos / Links / Revista),
// cada uma com sua própria lista. Agora tudo entra num feed só, ordenado
// por data (mais novo primeiro), com scroll infinito — o usuário rola pra
// ver o que é mais antigo em vez de navegar seção por seção. Cada tipo de
// item mantém sua cara própria (a notícia abre matéria+comentários, o
// vídeo toca embutido — um pouco maior que antes — link e artigo da
// revista ficam mais compactos), só a ordem que virou uma linha do tempo
// única.
let INICIO_NEWS_CACHE = {}; // id -> row da notícia, pra abrir o modal sem re-buscar
let INICIO_FEED_ITEMS = []; // merge de notícia/vídeo/link/artigo, já ordenado por data desc
let INICIO_FEED_RENDERED = 0;
let INICIO_FEED_COMMENT_COUNTS = {};
const INICIO_FEED_PAGE = 12;
let inicioFeedObserver = null;

// 24/08/2026 (bug "o feed não carregou"): _updateUserChip() no app.js roda
// em TODO evento do onAuthStateChange do Supabase — não só no login, mas
// também em SIGNED_IN+INITIAL_SESSION disparando quase juntos ao abrir a
// página. Isso chama renderInicio()/loadInicioFeed() mais de uma vez em
// sequência rápida. Como loadInicioFeed() tem vários "await" (4 selects +
// contagem de comentários) antes de finalmente reescrever o innerHTML, a
// chamada MAIS ANTIGA podia terminar DEPOIS da mais nova e sobrescrever
// o feed já renderizado com um resultado obsoleto no meio da corrida —
// e se essa sobrescrita acontecesse num instante infeliz, a tela ficava
// em branco (sem "Carregando...", sem "Nada publicado", sem erro nenhum).
// INICIO_FEED_REQ é um número de geração: cada chamada guarda o valor que
// pegou ao entrar; se ele mudou (uma chamada mais nova já começou) antes
// de mexer no DOM, a chamada velha desiste em vez de escrever por cima.
let INICIO_FEED_REQ = 0;

// 18/11/2026: os feeds de Compra/Venda ("À venda agora"/"Procurando comprar") saíram da Início junto com a aba Venda de Produtos (escondida).

// 18/12/2026 (carregamento): cópia local do último feed/novidades, só conteúdo público (o mesmo que qualquer visitante vê)
function inicioCacheGet(k) {
  try { const v = JSON.parse(localStorage.getItem('md_inicio_' + k) || 'null'); return v && Date.now() - v.t < 7 * 86400000 ? v.d : null; } catch (e) { return null; }
}
function inicioCacheSet(k, d) {
  try { localStorage.setItem('md_inicio_' + k, JSON.stringify({ t: Date.now(), d: d })); } catch (e) { /* cheio ou bloqueado: segue sem cache */ }
}
function inicioApplyFeed(items, counts) {
  const holder = document.getElementById('inicio-feed-wrap');
  if (!holder) return;
  INICIO_FEED_ITEMS = items;
  INICIO_FEED_RENDERED = 0;
  INICIO_NEWS_CACHE = {};
  INICIO_FEED_COMMENT_COUNTS = counts || {};
  items.forEach(function (it) { if (it.kind === 'news') INICIO_NEWS_CACHE[it.row.id] = it.row; });
  if (inicioFeedObserver) { inicioFeedObserver.disconnect(); inicioFeedObserver = null; }
  holder.innerHTML = '<div class="inicio-feed"></div>';
  inicioRenderFeedPage();
  inicioSetupFeedObserver();
}

async function loadInicioFeed() {
  const holder = document.getElementById('inicio-feed-wrap');
  if (!holder) return;
  const reqId = ++INICIO_FEED_REQ;
  inicioPriorityImgUsed = false;
  // 18/12/2026 (carregamento): mostra na hora o último feed carregado neste aparelho e atualiza por baixo
  const cached = inicioCacheGet('feed');
  if (cached && Array.isArray(cached.items) && cached.items.length && !holder.querySelector('.inicio-feed')) {
    inicioApplyFeed(cached.items, cached.counts || {});
  } else if (!holder.querySelector('.inicio-feed')) {
    holder.innerHTML = '<div class="admin-stats-loading">Carregando...</div>';
  }

  try {
    const [newsRes, videoRes, linkRes, artRes] = await Promise.all([
      sbClient.from('pokemon_news').select('id,title,subtitle,body,body_html,media_type,media_url,author_uid,published_at').order('published_at', { ascending: false }).limit(30),
      sbClient.from('community_videos').select('id,platform,video_url,title,handle,created_at').order('created_at', { ascending: false }).limit(15),
      sbClient.from('community_links').select('id,title,url,category,icon,created_at').order('created_at', { ascending: false }).limit(15),
      sbClient.from('magazine_articles').select('id,title,subtitle,tag,is_featured,published_at').order('published_at', { ascending: false }).limit(15)
    ]);
    if (reqId !== INICIO_FEED_REQ) return; // uma chamada mais nova já assumiu

    const items = [];
    (newsRes.data || []).forEach(function (n) { items.push({ kind: 'news', date: n.published_at, row: n }); });
    (videoRes.data || []).forEach(function (v) { items.push({ kind: 'video', date: v.created_at, row: v }); });
    (linkRes.data || []).forEach(function (l) { items.push({ kind: 'link', date: l.created_at, row: l }); });
    (artRes.data || []).forEach(function (a) { items.push({ kind: 'article', date: a.published_at, row: a }); });
    items.sort(function (a, b) { return new Date(b.date || 0) - new Date(a.date || 0); });

    if (!items.length) { INICIO_FEED_ITEMS = []; holder.innerHTML = '<div class="admin-stats-loading">Nada publicado ainda.</div>'; return; }

    // 18/12/2026: desenha o feed já; a contagem de comentários chega depois e só atualiza os números
    const sameAsShown = JSON.stringify(items.map(function (it) { return it.kind + it.row.id; })) === JSON.stringify((INICIO_FEED_ITEMS || []).map(function (it) { return it.kind + it.row.id; }));
    if (!sameAsShown || !holder.querySelector('.inicio-feed')) inicioApplyFeed(items, INICIO_FEED_COMMENT_COUNTS || {});
    else { INICIO_FEED_ITEMS = items; items.forEach(function (it) { if (it.kind === 'news') INICIO_NEWS_CACHE[it.row.id] = it.row; }); if (!inicioFeedObserver) inicioSetupFeedObserver(); }
    inicioOpenSharedNews();
    INICIO_LAST.ok = true; // feed carregado de verdade: liberado pro cache de renderInicio()

    const newsIds = items.filter(function (it) { return it.kind === 'news'; }).map(function (it) { return it.row.id; });
    const counts = {};
    if (newsIds.length) {
      try {
        const { data: cdata } = await sbClient.from('pokemon_news_comments').select('news_id').in('news_id', newsIds);
        (cdata || []).forEach(function (c) { counts[c.news_id] = (counts[c.news_id] || 0) + 1; });
      } catch (e) { /* silencioso — comentário é só decoração aqui */ }
    }
    if (reqId !== INICIO_FEED_REQ) return;
    INICIO_FEED_COMMENT_COUNTS = counts;
    newsIds.forEach(function (id) {
      const el = document.querySelector('.inicio-news-card[data-news-id="' + id + '"] .inicio-news-comment-toggle');
      const n = counts[id] || 0;
      if (el) el.innerHTML = inicioIco('message', 14) + ' ' + n + ' comentário' + (n === 1 ? '' : 's');
    });
    inicioCacheSet('feed', { items: items.slice(0, INICIO_FEED_PAGE * 2), counts: counts });
  } catch (e) {
    if (reqId !== INICIO_FEED_REQ) return;
    console.error('[inicio] falha ao carregar o feed:', e);
    holder.innerHTML = '<div class="admin-stats-loading">Não foi possível carregar o feed agora. <a href="#" onclick="loadInicioFeed();return false;">Tentar de novo</a>.</div>';
  }
}

// Renderiza a próxima leva do feed já carregado em memória (INICIO_FEED_ITEMS)
// — scroll infinito sem re-buscar do banco a cada rolagem.
function inicioRenderFeedPage() {
  const list = document.querySelector('#inicio-feed-wrap .inicio-feed');
  if (!list) return;
  const slice = INICIO_FEED_ITEMS.slice(INICIO_FEED_RENDERED, INICIO_FEED_RENDERED + INICIO_FEED_PAGE);
  if (!slice.length) return;

  try {
    let hasTiktok = false;
    const html = slice.map(function (it) {
      if (it.kind === 'video' && it.row.platform === 'tiktok') hasTiktok = true;
      // notícia com vídeo embutido (25/08/2026) também pode ser um TikTok
      if (it.kind === 'news' && it.row.media_type === 'video' && inicioTiktokId(it.row.media_url)) hasTiktok = true;
      return inicioRenderFeedItem(it);
    }).join('');
    list.insertAdjacentHTML('beforeend', html);
    if (hasTiktok) inicioReloadTiktokEmbed();

    // Registra visualização (1x por usuário) só das notícias que acabaram de
    // entrar na tela — silencioso, admin lê a soma via fn_news_view_counts.
    // 03/10/2026: só logado. A função já ignorava visitante (auth.uid() nulo => return), então cada
    // notícia na tela gerava 1 requisição inútil por visita anônima — e agora visitante nem tem
    // permissão de executar essa RPC (revisão das funções abertas do banco).
    if (typeof uid === 'function' && uid()) {
      slice.filter(function (it) { return it.kind === 'news'; }).forEach(function (it) {
        sbClient.rpc('fn_register_news_view', { p_news_id: it.row.id }).then(function () {}, function () {});
      });
    }

    INICIO_FEED_RENDERED += slice.length;
    const sentinel = document.getElementById('inicio-feed-sentinel');
    if (sentinel) sentinel.style.display = INICIO_FEED_RENDERED >= INICIO_FEED_ITEMS.length ? 'none' : '';
  } catch (e) {
    // Uma linha de dado malformada não pode derrubar o feed inteiro em
    // silêncio — melhor logar e deixar o resto do que já renderizou visível.
    console.error('[inicio] falha ao renderizar um item do feed:', e);
    INICIO_FEED_RENDERED += slice.length;
  }
}

function inicioSetupFeedObserver() {
  const sentinel = document.getElementById('inicio-feed-sentinel');
  if (!sentinel || typeof IntersectionObserver === 'undefined') return;
  if (inicioFeedObserver) inicioFeedObserver.disconnect();
  sentinel.style.display = INICIO_FEED_RENDERED >= INICIO_FEED_ITEMS.length ? 'none' : '';
  inicioFeedObserver = new IntersectionObserver(function (entries) {
    if (entries.some(function (e) { return e.isIntersecting; })) inicioRenderFeedPage();
  }, { rootMargin: '400px' });
  inicioFeedObserver.observe(sentinel);
}

function inicioRenderFeedItem(it) {
  if (it.kind === 'news') return inicioFeedNewsCard(it.row);
  if (it.kind === 'video') return inicioFeedVideoCard(it.row);
  if (it.kind === 'link') return inicioFeedLinkCard(it.row);
  if (it.kind === 'article') return inicioFeedArticleCard(it.row);
  return '';
}

// 25/08/2026 (pedido do Eduardo): notícia com media_type 'video' só mostrava
// a etiqueta "🎥 vídeo" no card, sem tocar de verdade — agora, se der pra
// reconhecer a URL (YouTube/TikTok), o vídeo entra embutido igual aos cards
// de Vídeos da Comunidade. Se não reconhecer, cai em string vazia e o card
// fica como estava (só a etiqueta).
function inicioNewsVideoEmbed(url, title) {
  if (inicioYoutubeId(url)) return inicioVideoEmbedHtml('youtube', url, title);
  if (inicioTiktokId(url)) return inicioVideoEmbedHtml('tiktok', url, title);
  return '';
}

// 17/10/2026: a 1ª imagem do feed é o maior elemento visível da Início (LCP) — carrega já e com prioridade;
// as demais continuam preguiçosas.
let inicioPriorityImgUsed = false;
function inicioImgLoadAttrs() {
  if (!inicioPriorityImgUsed && INICIO_FEED_RENDERED === 0) { inicioPriorityImgUsed = true; return 'loading="eager" fetchpriority="high"'; }
  return 'loading="lazy"';
}

function inicioFeedNewsCard(n) {
  const dt = inicioDateLabel(n.published_at);
  const videoEmbed = n.media_type === 'video' && n.media_url ? inicioNewsVideoEmbed(n.media_url, n.title) : '';
  // 17/10/2026: a etiqueta "🖼 imagem" não dizia nada ao leitor — só aparece quando é vídeo que não deu pra
  // embutir (aí o card não mostra o vídeo e a etiqueta explica o que falta).
  const mediaTag = (n.media_type === 'video' && n.media_url && !videoEmbed) ? (INICIO_MEDIA_LABEL.video || '') : '';
  const thumbBlock = n.media_type === 'image' && n.media_url
    ? '<div class="inicio-news-media-wrap">' +
        '<img class="inicio-news-media-bg" src="' + inicioSafeUrl(n.media_url) + '" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
        '<img class="inicio-news-media" src="' + inicioSafeUrl(n.media_url) + '" alt="' + inicioEsc(n.title || '') + '" ' + inicioImgLoadAttrs() + ' decoding="async">' +
      '</div>'
    : '';
  const commentN = INICIO_FEED_COMMENT_COUNTS[n.id] || 0;
  const title = n.title ? inicioEsc(inicioClean(n.title)) : inicioEsc(inicioTruncate(inicioPlainBody(n.body), 70));

  // 25/08/2026 (pedido do Eduardo — "deixar mais texto ... leia mais com
  // botão discreto"): antes cortava em 110 caracteres sem jeito de ler o
  // resto sem abrir a matéria inteira. Agora mostra bem mais (220) e, se
  // ainda sobrar texto, um botão discreto "Leia mais" expande o card no
  // próprio feed — sem precisar abrir o modal só pra terminar de ler.
  const SNIPPET_LEN = 220;
  const hasBody = !!(n.title && n.body);
  const bodyStr = inicioPlainBody(n.body); // sem as marcações de carta/imagem/link (essas só aparecem na matéria aberta)
  const needsExpand = hasBody && bodyStr.length > SNIPPET_LEN;
  const snippetBlock = hasBody
    ? '<div class="inicio-news-snippet-wrap">' +
        '<div class="inicio-news-snippet inicio-news-snippet-short">' + inicioEsc(inicioTruncate(bodyStr, SNIPPET_LEN)) + '</div>' +
        (needsExpand
          ? '<div class="inicio-news-snippet inicio-news-snippet-full" style="display:none">' + inicioEscML(bodyStr) + '</div>' +
            '<button type="button" class="inicio-news-expand-btn" onclick="event.stopPropagation();inicioToggleNewsExcerpt(this)">Leia mais ▾</button>'
          : '') +
      '</div>'
    : '';

  return (
    '<div class="inicio-news-card" data-news-id="' + n.id + '" onclick="openInicioArticle(\'' + n.id + '\')" role="button" tabindex="0" onkeydown="if(event.key===\'Enter\')openInicioArticle(\'' + n.id + '\')">' +
      (mediaTag ? '<div class="inicio-news-tag">' + mediaTag + '</div>' : '') +
      videoEmbed +
      thumbBlock +
      '<div class="inicio-news-title">' + title + '</div>' +
      (n.subtitle ? '<div class="inicio-news-sub">' + inicioEsc(n.subtitle) + '</div>' : '') +
      snippetBlock +
      '<div class="inicio-news-foot">' +
        '<span class="inicio-news-date"' + inicioDateTitle(n.published_at) + '>' + dt + '</span>' +
        '<span class="inicio-news-foot-right">' +
          '<span class="inicio-news-comment-toggle">' + inicioIco('message', 14) + ' ' + commentN + ' comentário' + (commentN === 1 ? '' : 's') + '</span>' +
          '<button type="button" class="inicio-news-share-btn" onclick="event.stopPropagation();inicioShareNews(\'' + n.id + '\')" title="Compartilhar esta notícia" aria-label="Compartilhar esta notícia">' + inicioIco('share', 14) + ' Compartilhar</button>' +
        '</span>' +
      '</div>' +
    '</div>'
  );
}

// Expande/recolhe o texto da notícia sem abrir a matéria inteira. stopPropagation
// no onclick do botão (feito no HTML) evita que o clique também dispare o
// onclick do card (que abriria o modal).
window.inicioToggleNewsExcerpt = function (btn) {
  const wrap = btn.closest('.inicio-news-snippet-wrap');
  if (!wrap) return;
  const short = wrap.querySelector('.inicio-news-snippet-short');
  const full = wrap.querySelector('.inicio-news-snippet-full');
  if (!short || !full) return;
  const isExpanded = full.style.display !== 'none';
  full.style.display = isExpanded ? 'none' : '';
  short.style.display = isExpanded ? '' : 'none';
  btn.textContent = isExpanded ? 'Leia mais ▾' : 'Ler menos ▴';
};

// Vídeo no feed único ganhou mais espaço que no grid antigo (pedido do
// Eduardo — "o vídeo pode aumentar um pouco o tamanho"): o feed é uma
// coluna só (não mais grid de várias colunas), então o embed 16:9 usa a
// largura inteira da coluna (até 720px, ver .inicio-feed no style.css).
function inicioFeedVideoCard(v) {
  const dt = inicioDateLabel(v.created_at);
  const plat = v.platform === 'tiktok' ? 'TikTok' : 'YouTube';
  return (
    '<div class="inicio-video-card inicio-feed-video-card">' +
      '<div class="inicio-video-plat">' + plat + '</div>' +
      inicioVideoEmbedHtml(v.platform, v.video_url, v.title) +
      '<div class="inicio-video-title">' + inicioEsc(v.title) + '</div>' +
      '<div class="inicio-feed-item-foot">' +
        (v.handle ? '<span class="inicio-video-handle">' + inicioEsc(v.handle) + '</span>' : '<span></span>') +
        '<span class="inicio-news-date">' + dt + '</span>' +
      '</div>' +
    '</div>'
  );
}

function inicioFeedLinkCard(l) {
  const dt = inicioDateLabel(l.created_at);
  return (
    '<a class="inicio-feed-link-card" href="' + inicioSafeUrl(l.url) + '" target="_blank" rel="noopener">' +
      '<span class="inicio-chip-ic">' + (l.icon ? inicioEsc(l.icon) : inicioIco('link', 16)) + '</span>' +
      '<span class="inicio-feed-link-main">' +
        '<span class="inicio-feed-link-title">' + inicioEsc(l.title) + '</span>' +
        (l.category ? '<span class="inicio-feed-link-cat">' + inicioEsc(l.category) + '</span>' : '') +
      '</span>' +
      '<span class="inicio-news-date">' + dt + '</span>' +
    '</a>'
  );
}

function inicioFeedArticleCard(a) {
  const dt = inicioDateLabel(a.published_at);
  return (
    '<div class="inicio-article-row inicio-feed-article-card' + (a.is_featured ? ' inicio-article-featured' : '') + '">' +
      '<div class="inicio-article-tag">' + inicioEsc(a.tag || 'Revista') + (a.is_featured ? ' · Capa' : '') + '</div>' +
      '<div class="inicio-article-title">' + inicioEsc(inicioClean(a.title)) + '</div>' +
      (a.subtitle ? '<div class="inicio-article-sub">' + inicioEsc(a.subtitle) + '</div>' : '') +
      '<div class="inicio-article-date">' + dt + '</div>' +
    '</div>'
  );
}

// Atualiza só o contador de comentários do card já renderizado no feed —
// evita re-buscar/re-renderizar o feed inteiro (perderia a posição do
// scroll) só porque um comentário foi postado/apagado.
async function inicioRefreshNewsCommentCount(newsId) {
  let n = 0;
  try {
    const { count } = await sbClient.from('pokemon_news_comments').select('id', { count: 'exact', head: true }).eq('news_id', newsId);
    n = count || 0;
  } catch (e) { return; }
  INICIO_FEED_COMMENT_COUNTS[newsId] = n;
  const el = document.querySelector('.inicio-news-card[data-news-id="' + newsId + '"] .inicio-news-comment-toggle');
  if (el) el.innerHTML = inicioIco('message', 14) + ' ' + n + ' comentário' + (n === 1 ? '' : 's');
}

// ── MODAL DE MATÉRIA — leitura completa + comentários ───────────────
// Antes os comentários viviam espremidos dentro do card do feed (toggle
// inline). Agora a matéria abre numa tela própria: título, subtítulo,
// texto completo, mídia embutida e os comentários logo abaixo, com mais
// espaço e sem competir com o resto do feed.
async function openInicioArticle(newsId) {
  let n = INICIO_NEWS_CACHE[newsId];
  if (!n) {
    const { data } = await sbClient.from('pokemon_news').select('id,title,subtitle,body,body_html,media_type,media_url,author_uid,published_at').eq('id', newsId).limit(1);
    n = data && data[0];
  }
  const modal = document.getElementById('inicio-article-modal');
  if (!modal || !n) return;

  const dt = n.published_at ? new Date(n.published_at).toLocaleDateString('pt-BR') : '';
  const mediaBlock = n.media_type === 'image' && n.media_url
    ? '<img class="inicio-article-media" src="' + inicioSafeUrl(n.media_url) + '" alt="">'
    : n.media_type === 'video' && n.media_url
      ? inicioVideoEmbedHtml(inicioYoutubeId(n.media_url) ? 'youtube' : inicioTiktokId(n.media_url) ? 'tiktok' : 'outro', n.media_url, n.title)
      : '';
  const hasTiktok = n.media_type === 'video' && inicioTiktokId(n.media_url);

  modal.innerHTML =
    '<div class="inicio-modal-backdrop" onclick="closeInicioArticle()"></div>' +
    '<div class="inicio-modal-card" role="dialog" aria-modal="true">' +
      '<button type="button" class="inicio-modal-close" onclick="closeInicioArticle()" title="Fechar" aria-label="Fechar">✕</button>' +
      '<div class="inicio-article-tag-row">Notícia do Mundo Pokémon · ' + dt + '</div>' +
      '<button type="button" class="inicio-news-share-btn inicio-article-share-btn" onclick="inicioShareNews(\'' + n.id + '\')" title="Compartilhar esta notícia">' + inicioIco('share', 14) + ' Compartilhar</button>' +
      '<h2 class="inicio-article-full-title">' + inicioEsc(inicioClean(n.title) || 'Notícia') + '</h2>' +
      (n.subtitle ? '<div class="inicio-article-full-sub">' + inicioEsc(n.subtitle) + '</div>' : '') +
      (mediaBlock ? '<div class="inicio-article-media-wrap">' + mediaBlock + '</div>' : '') +
      // 18/12/2026: texto formatado (editor do Admin) passa pela limpeza do rich_text.js; os antigos seguem como antes
      '<div class="inicio-article-full-body' + (n.body_html ? ' is-html' : '') + '">' + (n.body_html && typeof mdSanitizeHtml === 'function' ? mdSanitizeHtml(n.body_html) : inicioRichBody(n.body)) + '</div>' +
      '<div class="inicio-comments-section">' +
        '<div class="inicio-comments-heading">' + inicioIco('message', 16) + ' Comentários</div>' +
        '<div class="inicio-comments" id="inicio-comments-' + n.id + '"></div>' +
      '</div>' +
    '</div>';

  modal.style.display = '';
  document.body.classList.add('inicio-modal-open');
  document.addEventListener('keydown', inicioModalEscHandler);
  if (hasTiktok) inicioReloadTiktokEmbed();

  await loadInicioCommentsList(n.id);
}
window.openInicioArticle = openInicioArticle;

// 11/12/2026 (pedido do Eduardo): compartilhar notícia. O link é <site>/?noticia=<id> — ao abrir, a matéria já aparece em tela
// (ver inicioOpenSharedNews, chamada ao fim do loadInicioFeed). Celular: folha nativa de compartilhar; computador: copia o link.
function inicioNewsShareUrl(newsId) {
  return location.origin + location.pathname + '?noticia=' + encodeURIComponent(newsId);
}
async function inicioShareNews(newsId) {
  const n = INICIO_NEWS_CACHE[newsId] || {};
  const title = inicioClean(n.title || '') || 'Notícia do Mundo Pokémon';
  const url = inicioNewsShareUrl(newsId);
  if (navigator.share) {
    try { await navigator.share({ title: title, text: title + ' — MyDeck', url: url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; /* cai pro copiar link */ }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(url);
    else { const ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    if (typeof toast === 'function') toast('Link da notícia copiado!');
  } catch (e) {
    window.prompt('Copie o link da notícia:', url);
  }
}
window.inicioShareNews = inicioShareNews;

// Abre sozinha a matéria quando a pessoa chega por um link compartilhado (?noticia=<id>). Roda 1x por carregamento de página.
let INICIO_SHARED_NEWS_DONE = false;
function inicioOpenSharedNews() {
  if (INICIO_SHARED_NEWS_DONE) return;
  INICIO_SHARED_NEWS_DONE = true;
  let id = null;
  try { id = new URLSearchParams(location.search).get('noticia'); } catch (e) { }
  if (!id || !/^[0-9a-fA-F-]{8,64}$/.test(id)) return;
  openInicioArticle(id);
}

function inicioModalEscHandler(e) { if (e.key === 'Escape') closeInicioArticle(); }

function closeInicioArticle() {
  const modal = document.getElementById('inicio-article-modal');
  if (modal) { modal.style.display = 'none'; modal.innerHTML = ''; }
  document.body.classList.remove('inicio-modal-open');
  document.removeEventListener('keydown', inicioModalEscHandler);
}
window.closeInicioArticle = closeInicioArticle;

async function loadInicioCommentsList(newsId) {
  const holder = document.getElementById('inicio-comments-' + newsId);
  if (!holder) return;
  holder.innerHTML = '<div class="admin-stats-loading">Carregando comentários...</div>';

  const { data, error } = await sbClient
    .from('pokemon_news_comments')
    .select('id,user_id,body,created_at')
    .eq('news_id', newsId)
    .order('created_at', { ascending: true });

  if (error) { holder.innerHTML = '<div class="admin-stats-loading">Erro ao carregar comentários.</div>'; return; }

  const rows = data || [];
  const myUid = uid();
  const listHtml = rows.map(function (c) {
    const dt = c.created_at ? new Date(c.created_at).toLocaleDateString('pt-BR') : '';
    const mine = myUid && c.user_id === myUid;
    return (
      '<div class="inicio-comment-item">' +
        '<div class="inicio-comment-hdr">' +
          '<span class="inicio-comment-date">' + dt + '</span>' +
          (mine ? '<button class="update-item-del" title="Apagar" onclick="deleteInicioComment(\'' + c.id + '\',\'' + newsId + '\')">✕</button>' : '') +
        '</div>' +
        '<div class="inicio-comment-text">' + inicioEscML(c.body) + '</div>' +
      '</div>'
    );
  }).join('');

  holder.innerHTML =
    '<div class="inicio-comment-list">' + (listHtml || '<div class="admin-stats-loading">Seja o primeiro a comentar.</div>') + '</div>' +
    '<div class="inicio-comment-form">' +
      '<textarea id="inicio-comment-input-' + newsId + '" placeholder="Escreva um comentário..." maxlength="500"></textarea>' +
      '<button class="btn-mini" onclick="postInicioComment(\'' + newsId + '\')">Comentar</button>' +
    '</div>';
}

async function postInicioComment(newsId) {
  if (!uid()) { alert('Faça login pra comentar.'); return; }
  const input = document.getElementById('inicio-comment-input-' + newsId);
  if (!input) return;
  const body = input.value.trim();
  if (!body) return;
  if (body.length > 500) { alert('Comentário muito longo (máx. 500 caracteres).'); return; }

  const { error } = await sbClient.from('pokemon_news_comments').insert({ news_id: newsId, user_id: uid(), body: body });
  if (error) { alert('Erro ao comentar: ' + error.message); return; }
  input.value = '';
  await loadInicioCommentsList(newsId);
  inicioRefreshNewsCommentCount(newsId); // atualiza só o contador no card do feed, sem re-renderizar tudo
}
window.postInicioComment = postInicioComment;

async function deleteInicioComment(commentId, newsId) {
  if (!confirm('Apagar esse comentário?')) return;
  const { error } = await sbClient.from('pokemon_news_comments').delete().eq('id', commentId);
  if (error) { alert('Erro ao apagar: ' + error.message); return; }
  await loadInicioCommentsList(newsId);
  inicioRefreshNewsCommentCount(newsId);
}
window.deleteInicioComment = deleteInicioComment;

// ── HOOKS ────────────────────────────────────────────────────────────
(function hookInicioIntoApp() {
  function tryHook() {
    if (typeof window._updateUserChip !== 'function') { setTimeout(tryHook, 50); return; }
    const original = window._updateUserChip;
    window._updateUserChip = function (user) {
      original(user);
      // 29/08/2026: a Início é pública agora — renderiza pra qualquer
      // visitante, logado ou não (antes só renderizava com user, e
      // limpava tudo no logout). Fecha modal/observer de uma sessão
      // anterior antes de recarregar, pra não vazar estado (ex.: botão
      // de apagar em comentário que não é mais "meu").
      // (17/10/2026: o fechamento do modal/observer foi pra dentro de renderInicio, depois da checagem
      // INICIO_LAST — senão uma chamada descartada deixava o scroll infinito sem observer.)
      renderInicio();
    };
  }
  tryHook();
  // 17/10/2026: garante a primeira renderização mesmo se o evento de sessão já passou (ver INICIO_LAST).
  document.addEventListener('DOMContentLoaded', function () {
    const pane = document.getElementById('inicio');
    if (pane && pane.classList.contains('active')) renderInicio();
  });
})();
