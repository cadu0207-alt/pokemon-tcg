/* MyDeck — doces do Pokémon Escondidos pelo progresso nas coleções (29/12/2026).
 *
 * As páginas (Fichários, Sleeves, Moedas, Decks) chamam window.mdCandyProgress(kind, ref, got, tot) sempre que
 * calculam um progresso. Aqui junta tudo, espera alguns segundos e manda numa chamada só para o banco
 * (wild_progress_candies). Quem decide e paga é o servidor: cada marco (10%, 20%... 100%) paga uma vez,
 * coleção com menos de 20 itens não conta, deck só quando completo, e há um teto de 20 doces por dia.
 * O navegador só evita mandar de novo o que já mandou (por conta, no localStorage).
 */
(function () {
  'use strict';
  if (window.mdCandyProgress) return;

  var KINDS = { fichario: 1, sleeves: 1, moedas: 1, deck: 1 };
  var queue = {}, timer = null, busy = false;

  function myUid() { try { return (typeof uid === 'function' && uid()) || null; } catch (e) { return null; } }
  function client() { return (typeof sbClient !== 'undefined' && sbClient) ? sbClient : null; }
  function sentKey() { return 'md_doces_prog_v1:' + myUid(); }
  function loadSent() { try { return JSON.parse(localStorage.getItem(sentKey()) || '{}') || {}; } catch (e) { return {}; } }
  function saveSent(m) { try { localStorage.setItem(sentKey(), JSON.stringify(m)); } catch (e) { } }
  // nível que importa para o servidor: marco de 10% (deck: só completo ou não)
  function level(kind, got, tot) { return kind === 'deck' ? (got >= tot ? 10 : 0) : Math.min(10, Math.floor(got * 10 / tot)); }

  window.mdCandyProgress = function (kind, ref, got, tot) {
    if (!KINDS[kind] || !myUid() || !client()) return;
    ref = String(ref || '').replace(/[^A-Za-z0-9:_.@-]/g, '').slice(0, 80);
    got = Math.max(0, Math.floor(Number(got) || 0)); tot = Math.floor(Number(tot) || 0);
    if (!ref || tot <= 0 || got > tot) return;
    if (kind === 'deck' ? tot < 40 : tot < 20) return;
    var lv = level(kind, got, tot); if (lv <= 0) return;
    var k = kind + '|' + ref, sent = loadSent();
    if ((sent[k] || 0) >= lv) return;
    queue[k] = { kind: kind, ref: ref, got: got, tot: tot, lv: lv };
    clearTimeout(timer); timer = setTimeout(flush, 4000);
  };

  async function flush() {
    if (busy) { clearTimeout(timer); timer = setTimeout(flush, 3000); return; }
    var keys = Object.keys(queue); if (!keys.length || !myUid() || !client()) return;
    var batch = keys.slice(0, 300), items = batch.map(function (k) { return queue[k]; });
    batch.forEach(function (k) { delete queue[k]; });
    busy = true;
    try {
      var r = await client().rpc('wild_progress_candies', { p_items: items.map(function (x) { return { kind: x.kind, ref: x.ref, got: x.got, tot: x.tot }; }) });
      if (r.error || !r.data) return;
      // se bateu o teto do dia, não marca como enviado: tenta de novo outro dia
      if (r.data.room_left > 0) {
        var sent = loadSent();
        items.forEach(function (x) { var k = x.kind + '|' + x.ref; sent[k] = Math.max(sent[k] || 0, x.lv); });
        saveSent(sent);
      }
      if (r.data.gained > 0) show(r.data.gained, r.data.candies);
    } catch (e) { /* sem rede: tenta na próxima vez que o progresso for calculado */ }
    finally { busy = false; if (Object.keys(queue).length) { clearTimeout(timer); timer = setTimeout(flush, 3000); } }
  }

  function show(n, total) {
    var msg = '+' + n + (n === 1 ? ' doce' : ' doces') + ' no Pokémon Escondidos pelo seu progresso' + (typeof total === 'number' ? ' (agora tem ' + total + ')' : '') + '.';
    var el = document.createElement('div');
    el.className = 'md-doce-toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483000;' +
      'max-width:min(92vw,440px);padding:10px 16px;border-radius:999px;background:#1f2a24;color:#fff;font:600 13px/1.35 system-ui,sans-serif;' +
      'box-shadow:0 8px 24px rgba(0,0,0,.3);text-align:center;opacity:0;transition:opacity .25s';
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.style.opacity = '1'; });
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); }, 4200);
  }
})();
