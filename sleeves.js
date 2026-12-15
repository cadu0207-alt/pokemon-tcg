/* Página Sleeves — catálogo de sleeves com coleção, metas e sugestões (aprovadas por admin).
 * Tabelas: sleeves, user_sleeves, sleeve_goals (sql/sleeves_15dez2026.sql). */
(function () {
  'use strict';
  var REGIONS = ['Japão', 'Ocidente', 'Brasil', 'Outras'];
  var CATS = ['Pokémon Center', 'Torneio ou evento', 'Produto', 'Promocional', 'Outra'];
  var PAGE = 48;

  function $(s, el) { return (el || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function loggedIn() { try { return !!uid(); } catch (e) { return false; } }

  var all = [], owned = {}, goals = {}, admin = false, limit = PAGE, loaded = false, user = '';
  var f = { q: '', region: '', cat: '', series: '', year: '', own: '', sort: 'new' };
  var toastT;
  function toast(m) { var t = $('#sl-toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }

  // ── dados ──
  async function loadCatalog() {
    var rows = [], from = 0, step = 1000;
    for (;;) {
      var r = await sbClient.from('sleeves').select('*').order('created_at', { ascending: false }).range(from, from + step - 1);
      if (r.error) { console.error('[sleeves]', r.error); $('#sl-count').textContent = /sleeves|schema cache|does not exist/i.test(r.error.message || '') ? 'O banco ainda não tem as tabelas de sleeves (rode o SQL sleeves_15dez2026).' : 'Não foi possível carregar o catálogo.'; return; }
      rows = rows.concat(r.data || []);
      if (!r.data || r.data.length < step) break;
      from += step;
    }
    all = rows; loaded = true;
  }
  async function loadMine() {
    owned = {}; goals = {}; admin = false;
    if (!loggedIn()) return;
    var res = await Promise.all([
      sbClient.from('user_sleeves').select('sleeve_id').eq('user_id', uid()),
      sbClient.from('sleeve_goals').select('series').eq('user_id', uid()),
      sbClient.rpc('mk_is_admin')
    ]);
    (res[0].data || []).forEach(function (x) { owned[x.sleeve_id] = 1; });
    (res[1].data || []).forEach(function (x) { goals[x.series] = 1; });
    admin = res[2].data === true;
  }
  function approved() { return all.filter(function (s) { return s.status === 'approved'; }); }

  // ── filtros ──
  function matches() {
    var words = norm(f.q).split(/\s+/).filter(Boolean);
    var list = approved().filter(function (s) {
      if (f.region && s.region !== f.region) return false;
      if (f.cat && s.category !== f.cat) return false;
      if (f.series && s.series !== f.series) return false;
      if (f.year && String(s.year) !== f.year) return false;
      if (f.own === 'have' && !owned[s.id]) return false;
      if (f.own === 'miss' && owned[s.id]) return false;
      if (words.length) { var t = norm(s.name + ' ' + s.series); for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false; }
      return true;
    });
    list.sort(f.sort === 'name' ? function (a, b) { return a.name.localeCompare(b.name, 'pt-BR'); }
      : function (a, b) { var d = (b.year || 0) - (a.year || 0); return f.sort === 'old' ? -d || a.name.localeCompare(b.name, 'pt-BR') : d || a.name.localeCompare(b.name, 'pt-BR'); });
    return list;
  }
  function fillSelects() {
    var ap = approved();
    function opts(sel, vals, label, keep) {
      var cur = f[keep];
      $(sel).innerHTML = '<option value="">' + label + '</option>' + vals.map(function (v) { return '<option value="' + esc(v) + '"' + (String(v) === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
    }
    var uniq = function (k) { var m = {}; ap.forEach(function (s) { if (s[k] != null && s[k] !== '') m[s[k]] = 1; }); return Object.keys(m); };
    opts('#sl-region', REGIONS.filter(function (r) { return uniq('region').indexOf(r) >= 0; }), 'Todas', 'region');
    opts('#sl-cat', CATS.filter(function (c) { return uniq('category').indexOf(c) >= 0; }), 'Todas', 'cat');
    opts('#sl-series', uniq('series').sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); }), 'Todas', 'series');
    opts('#sl-year', uniq('year').sort(function (a, b) { return b - a; }), 'Todos', 'year');
  }

  // ── telas ──
  function seriesStats(name) {
    var list = approved().filter(function (s) { return s.series === name; });
    return { total: list.length, have: list.filter(function (s) { return owned[s.id]; }).length };
  }
  function renderHero() {
    var ap = approved(), have = ap.filter(function (s) { return owned[s.id]; }).length;
    $('#sl-hero').innerHTML = '<div class="sl-hero-top"><div><h1>Sleeves</h1><p class="fn-hero-sub">Catálogo de sleeves de Pokémon TCG. Marque as que você tem e siga séries para acompanhar suas metas.</p></div>' +
      (loggedIn() ? '<div><span class="sl-bigstat">' + have + '</span> <span class="fn-hero-sub">de ' + ap.length + ' no catálogo</span></div>' : '') + '</div>' +
      (loggedIn() ? '' : '<div class="fn-hero-links"><a href="./">Entre no MyDeck</a> para marcar suas sleeves, seguir séries e sugerir novas.</div>');
  }
  function renderGoals() {
    var names = Object.keys(goals).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
    var html = names.map(function (n) {
      var s = seriesStats(n), p = s.total ? Math.round(s.have * 100 / s.total) : 0;
      return '<div class="sl-goal"><div class="sl-goal-row"><button type="button" data-series="' + esc(n) + '" title="Filtrar por esta série">' + esc(n) + '</button>' +
        '<button type="button" class="sl-x" data-unfollow="' + esc(n) + '" aria-label="Deixar de seguir ' + esc(n) + '">×</button></div>' +
        '<div class="sl-bar-bg" role="progressbar" aria-valuenow="' + p + '" aria-valuemin="0" aria-valuemax="100"><div class="sl-bar-fg" style="width:' + p + '%"></div></div><small>' + s.have + ' de ' + s.total + (p === 100 ? ' · completa!' : '') + '</small></div>';
    }).join('');
    $('#sl-side').innerHTML = '<h3 class="sl-side-h">Minhas metas</h3>' + (html || '<p class="sl-note">' + (loggedIn() ? 'Escolha uma série no filtro e toque em “Seguir série” para criar uma meta.' : '<a href="./">Entre</a> para criar metas.') + '</p>');
    $('#sl-goals-m').innerHTML = names.map(function (n) { var s = seriesStats(n); return '<button type="button" class="fn-chip" data-series="' + esc(n) + '">' + esc(n) + ' · ' + s.have + '/' + s.total + '</button>'; }).join('');
    var b = $('#sl-follow');
    b.hidden = !f.series || !loggedIn();
    if (!b.hidden) b.textContent = goals[f.series] ? '✓ Seguindo esta série' : '+ Seguir série';
  }
  function tile(s, pend) {
    var img = '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="' + esc(s.name) + '" data-fb="' + esc(s.name) + '" src="' + esc(s.image_url) + '">';
    return '<div class="sl-card' + (owned[s.id] ? ' is-have' : '') + '"><button type="button" class="sl-img" data-zoom="' + esc(s.id) + '" aria-label="Ampliar ' + esc(s.name) + '">' + img + '</button>' +
      '<p class="sl-name">' + esc(s.name) + '</p><div class="sl-meta">' + esc(s.series) + (s.year ? ' · ' + s.year : '') + '<br>' + esc(s.region) + ' · ' + esc(s.category) + '</div>' +
      (pend ? '<div class="sl-row" style="margin-top:8px">' + (admin ? '<button type="button" class="fn-chip is-on" data-approve="' + esc(s.id) + '">Aprovar</button>' : '') + '<button type="button" class="fn-chip" data-reject="' + esc(s.id) + '">' + (admin ? 'Recusar' : 'Cancelar') + '</button></div>'
        : '<button type="button" class="sl-own" data-own="' + esc(s.id) + '" aria-pressed="' + !!owned[s.id] + '">' + (owned[s.id] ? '✓ Eu tenho' : 'Marcar como minha') + '</button>') + '</div>';
  }
  function renderGrid() {
    var list = matches();
    $('#sl-count').textContent = loaded ? (approved().length ? list.length + ' sleeve(s)' : '') : $('#sl-count').textContent;
    $('#sl-grid').innerHTML = list.slice(0, limit).map(function (s) { return tile(s); }).join('') ||
      '<div class="sl-empty">' + (loaded && !approved().length ? 'O catálogo ainda está vazio. Use “+ Sugerir sleeve” para começar.' : loaded ? 'Nenhuma sleeve com esses filtros.' : 'Carregando…') + '</div>';
    $('#sl-more').hidden = list.length <= limit;
  }
  function renderPending() {
    var list = all.filter(function (s) { return s.status === 'pending' && (admin || s.submitted_by === (loggedIn() ? uid() : null)); }), box = $('#sl-pending');
    box.hidden = !list.length;
    if (list.length) box.innerHTML = '<h3>' + (admin ? 'Sugestões para aprovar (' : 'Suas sugestões esperando aprovação (') + list.length + ')</h3><div class="sl-grid">' + list.map(function (s) { return tile(s, true); }).join('') + '</div>';
  }
  function renderAll() { renderHero(); fillSelects(); renderGoals(); renderPending(); renderGrid(); }

  // ── janelas ──
  function sheet(title, html) {
    var ov = $('#sl-overlay');
    ov.innerHTML = '<div class="fn-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="fn-sheet-h"><h3>' + esc(title) + '</h3><button class="fn-x" type="button" data-close aria-label="Fechar">×</button></div><div class="fn-sheet-b">' + html + '</div></div>';
    ov.hidden = false;
  }
  function closeSheet() { $('#sl-overlay').hidden = true; }
  function zoom(id) {
    var s = all.filter(function (x) { return x.id === id; })[0]; if (!s) return;
    sheet(s.name, '<img class="sl-big" referrerpolicy="no-referrer" alt="' + esc(s.name) + '" src="' + esc(s.image_url) + '"><div class="sl-note">' + esc(s.series) + (s.year ? ' · ' + s.year : '') + ' · ' + esc(s.region) + ' · ' + esc(s.category) + '</div>');
  }
  function suggest() {
    if (!loggedIn()) { toast('Entre no MyDeck para sugerir sleeves.'); return; }
    var series = Object.keys(approved().reduce(function (m, s) { m[s.series] = 1; return m; }, {}));
    sheet('Sugerir sleeve', '<form class="sl-form" id="sl-form" autocomplete="off">' +
      '<label>Nome<input name="name" required minlength="2" maxlength="120"></label>' +
      '<label>Série<input name="series" required maxlength="80" list="sl-series-dl"></label><datalist id="sl-series-dl">' + series.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<label>Região<select name="region">' + REGIONS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Categoria<select name="category">' + CATS.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Ano (opcional)<input name="year" type="number" min="1996" max="2100" inputmode="numeric"></label>' +
      '<label>Foto da sleeve (do seu aparelho)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label>ou endereço da imagem (https://…)<input name="image_url" type="url" pattern="https://.+" maxlength="500"></label>' +
      '<img class="sl-prev" id="sl-prev" alt="" hidden referrerpolicy="no-referrer">' +
      '<div class="sl-note">Use só imagens que você tem direito de usar (suas próprias fotos, por exemplo). A foto é reduzida antes do envio. A sugestão só aparece para todos depois que um administrador aprovar.</div>' +
      '<div class="sl-row"><button type="submit" class="fn-chip is-on" id="sl-send">Enviar sugestão</button></div></form>');
    var inp = $('#sl-form [name=image_url]'), fi = $('#sl-form [name=file]'), pv = $('#sl-prev'), prevUrl = '';
    inp.addEventListener('change', function () { pv.hidden = !/^https:\/\//i.test(inp.value); pv.src = pv.hidden ? '' : inp.value; });
    fi.addEventListener('change', function () {
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      var file = fi.files[0]; prevUrl = file ? URL.createObjectURL(file) : '';
      pv.hidden = !file; pv.src = prevUrl;
    });
    $('#sl-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(e.target), btn = $('#sl-send'), file = fi.files[0], path = '';
      var typed = String(d.get('image_url')).trim();
      if (!file && !/^https:\/\/\S{4,}$/i.test(typed)) { toast('Envie uma foto ou informe o endereço da imagem.'); return; }
      btn.disabled = true;
      var imageUrl = typed;
      if (file) {
        btn.textContent = 'Enviando…';
        try {
          var blob = await shrink(file);
          path = uid() + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + (blob.type === 'image/webp' ? '.webp' : '.jpg');
          var up = await sbClient.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
          if (up.error) throw up.error;
          imageUrl = sbClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        } catch (err) {
          console.error('[sleeves]', err); btn.disabled = false; btn.textContent = 'Enviar sugestão';
          toast(/bucket|not found|policy|row-level/i.test((err && err.message) || '') ? 'O banco ainda não está pronto para envio de fotos (rode o SQL sleeves).' : 'Não foi possível enviar a foto. Use JPEG, PNG ou WEBP.');
          return;
        }
      }
      var row = { name: String(d.get('name')).trim(), series: String(d.get('series')).trim(), region: d.get('region'), category: d.get('category'),
        year: d.get('year') ? +d.get('year') : null, image_url: imageUrl, submitted_by: uid(), status: admin ? 'approved' : 'pending' };
      var r = await sbClient.from('sleeves').insert(row).select('*');
      btn.disabled = false; btn.textContent = 'Enviar sugestão';
      if (r.error || !r.data || !r.data[0]) {
        if (path) removeFile(imageUrl); toast(/20 sugest/.test((r.error && r.error.message) || '') ? 'Você já tem 20 sugestões esperando aprovação.' : 'Não foi possível enviar. Confira os campos.'); console.error('[sleeves]', r.error); return; }
      all.unshift(r.data[0]); closeSheet(); toast(admin ? 'Sleeve adicionada ao catálogo.' : 'Sugestão enviada. Obrigado! Ela aparece depois da aprovação.'); renderAll();
    });
  }

  // ── imagens enviadas ──
  var BUCKET = 'sleeves', MAXSIDE = 900;
  // reduz a foto (lado maior 900 px) e converte para WEBP (ou JPEG); fica bem abaixo de 1 MB
  function shrink(file) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, MAXSIDE / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (w) {
          if (w && w.type === 'image/webp') return ok(w);
          c.toBlob(function (j) { j ? ok(j) : no(new Error('imagem inválida')); }, 'image/jpeg', 0.88);
        }, 'image/webp', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); no(new Error('imagem inválida')); };
      img.src = url;
    });
  }
  function ownPath(url) {
    var m = /\/storage\/v1\/object\/public\/sleeves\/(.+)$/.exec(String(url || ''));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function removeFile(url) {
    var p = ownPath(url);
    if (p) sbClient.storage.from(BUCKET).remove([p]).then(function () { }, function () { });
  }

  // ── ações ──
  async function toggleOwn(id) {
    if (!loggedIn()) { toast('Entre no MyDeck para marcar suas sleeves.'); return; }
    var had = !!owned[id];
    if (had) delete owned[id]; else owned[id] = 1;
    renderAll();
    var r = had ? await sbClient.from('user_sleeves').delete().eq('user_id', uid()).eq('sleeve_id', id)
      : await sbClient.from('user_sleeves').insert({ user_id: uid(), sleeve_id: id });
    if (r.error) { if (had) owned[id] = 1; else delete owned[id]; renderAll(); toast('Não foi possível salvar. Tente de novo.'); }
  }
  async function setGoal(name, on) {
    if (!loggedIn()) { toast('Entre no MyDeck para criar metas.'); return; }
    if (on) goals[name] = 1; else delete goals[name];
    renderGoals();
    var r = on ? await sbClient.from('sleeve_goals').insert({ user_id: uid(), series: name })
      : await sbClient.from('sleeve_goals').delete().eq('user_id', uid()).eq('series', name);
    if (r.error) { if (on) delete goals[name]; else goals[name] = 1; renderGoals(); toast('Não foi possível salvar a meta.'); }
  }
  async function moderate(id, ok) {
    var s = all.filter(function (x) { return x.id === id; })[0]; if (!s) return;
    if (!ok && !confirm('Remover “' + s.name + '”?')) return;
    var r = ok ? await sbClient.from('sleeves').update({ status: 'approved' }).eq('id', id).select('id')
      : await sbClient.from('sleeves').delete().eq('id', id).select('id');
    if (r.error || !r.data || !r.data.length) { toast('Não foi possível concluir.'); return; }
    if (ok) s.status = 'approved'; else { all = all.filter(function (x) { return x.id !== id; }); removeFile(s.image_url); }
    renderAll();
  }

  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act],[data-own],[data-zoom],[data-close],[data-series],[data-unfollow],[data-approve],[data-reject]');
      if (!t) { if (e.target.id === 'sl-overlay') closeSheet(); return; }
      var d = t.dataset;
      if (d.close != null) closeSheet();
      else if (d.act === 'suggest') suggest();
      else if (d.act === 'follow') setGoal(f.series, !goals[f.series]);
      else if (d.own) toggleOwn(d.own);
      else if (d.zoom) zoom(d.zoom);
      else if (d.series) { f.series = d.series; $('#sl-series').value = d.series; limit = PAGE; renderGoals(); renderGrid(); }
      else if (d.unfollow) setGoal(d.unfollow, false);
      else if (d.approve) moderate(d.approve, true);
      else if (d.reject) moderate(d.reject, false);
    });
    var qT; $('#sl-q').addEventListener('input', function (e) { clearTimeout(qT); qT = setTimeout(function () { f.q = e.target.value; limit = PAGE; renderGrid(); }, 200); });
    [['region', '#sl-region'], ['cat', '#sl-cat'], ['series', '#sl-series'], ['year', '#sl-year'], ['own', '#sl-own'], ['sort', '#sl-sort']].forEach(function (p) {
      $(p[1]).addEventListener('change', function (e) { f[p[0]] = e.target.value; limit = PAGE; renderGoals(); renderGrid(); });
    });
    $('#sl-more').addEventListener('click', function () { limit += PAGE; renderGrid(); });
    $('#sl-theme').addEventListener('click', function () {
      var n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('mydeck-theme', n); } catch (e) { }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });
    document.addEventListener('error', function (e) {
      var i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.fb) return;
      var s = document.createElement('span'); s.className = 'sl-ph'; s.textContent = i.dataset.fb; i.replaceWith(s);
    }, true);
  }

  function boot() {
    bind(); renderHero(); renderGoals();
    loadCatalog().then(function () { return loadMine(); }).then(renderAll);
    // o login chega de forma assíncrona
    setInterval(function () {
      var u = loggedIn() ? uid() : '';
      if (u === user) return; user = u;
      $('#sl-user').textContent = u ? (currentUser.email || '').split('@')[0] : '';
      if (loaded) loadMine().then(renderAll);
    }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
