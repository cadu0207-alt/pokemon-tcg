// Gera decks_prontos.js: arquétipos do meta Standard com listas prontas.
//  - Torneios físicos: limitlesstcg.com/decks (participação e pontos) + 1 lista de exemplo por arquétipo.
//  - Torneios online: API do play.limitlesstcg.com (uso, taxa de vitória, top 8, títulos e tendência).
// O custo de cada lista usa o preço mais barato da carta (pelo nome, em qualquer coleção) em cards/*.js.
// Uso: node scripts/build_decks_prontos.js [dias=14]
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..');
const DAYS = Number(process.argv[2]) || 14;
const UA = { 'User-Agent': 'MyDeck-decks-prontos/1.0' };
const PLAY = 'https://play.limitlesstcg.com/api';
const LT = 'https://limitlesstcg.com';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, json) {
  for (let a = 0; a < 4; a++) {
    try { const r = await fetch(url, { headers: UA }); if (r.ok) return json ? r.json() : r.text(); if (r.status === 404) return null; } catch (e) { }
    await sleep(1000 * (a + 1));
  }
  return null;
}
async function pool(items, n, fn) { let i = 0; const out = []; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

// ---------- preços ----------
const keyName = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const PRICE = {};
for (const f of fs.readdirSync(path.join(ROOT, 'cards'))) {
  if (!/^cards_[a-z0-9]+\.js$/.test(f) || /_(jp|cn)\.js$/.test(f)) continue;
  const sid = f.slice(6, -3), ctx = {}; vm.createContext(ctx);
  try { vm.runInContext(fs.readFileSync(path.join(ROOT, 'cards', f), 'utf8') + `;this.__c=typeof CARDS_${sid.toUpperCase()}!=='undefined'?CARDS_${sid.toUpperCase()}:(typeof CARDS!=='undefined'?CARDS:null);`, ctx); } catch (e) { continue; }
  for (const c of ctx.__c || []) {
    const p = Number(c.price); if (!(p > 0)) continue;
    for (const nm of [c.nameEn, c.name]) { const k = keyName(nm); if (k && (PRICE[k] == null || p < PRICE[k])) PRICE[k] = p; }
  }
}
const BASIC_ENERGY = /^(basic )?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/i;
function cost(list) {
  let total = 0, missing = 0;
  for (const c of list) {
    if (BASIC_ENERGY.test(c.name)) continue; // energia básica: custo desprezível
    const p = PRICE[keyName(c.name)];
    if (p == null) missing += c.count; else total += p * c.count;
  }
  return { cost: Math.round(total * 100) / 100, semPreco: missing };
}
// lista compacta: [qtd, nome, set, número, grupo]
function flat(dl) {
  const out = [];
  for (const [g, k] of [['P', 'pokemon'], ['T', 'trainer'], ['E', 'energy']]) for (const c of (dl[k] || [])) out.push({ count: c.count, name: c.name, set: c.set, number: c.number, g });
  return out;
}
const pack = l => l.map(c => [c.count, c.name, c.set, c.number, c.g]);

// ---------- torneios físicos ----------
async function fisicos() {
  const h = await get(LT + '/decks');
  if (!h) return null;
  const tbl = h.slice(h.indexOf('<table'), h.indexOf('</table>'));
  const rows = [...tbl.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m => m[1]).filter(r => r.includes('/decks/'));
  const info = (h.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  const decks = rows.slice(0, 10).map(r => {
    const id = r.match(/href="\/decks\/(\d+)"/)[1];
    const name = r.match(/href="\/decks\/\d+">([^<]*)/)[1].trim() + ' ' + ((r.match(/class="annotation">([^<]*)/) || [])[1] || '').trim();
    const icons = [...r.matchAll(/src="([^"]+\.png)"/g)].map(m => m[1]);
    const tds = [...r.matchAll(/<td>([^<]*)<\/td>/g)].map(m => m[1].trim());
    return { id, name: name.trim(), icons, points: Number(tds[1]) || 0, share: parseFloat(tds[2]) || 0, url: LT + '/decks/' + id };
  });
  await pool(decks, 3, async d => {
    const p = await get(d.url); if (!p) return;
    const lid = (p.match(/href="\/decks\/list\/(\d+)"/) || [])[1]; if (!lid) return;
    const l = await get(LT + '/decks/list/' + lid); if (!l) return;
    const cards = [...l.matchAll(/<div class="decklist-card"[^>]*data-set="([^"]*)" data-number="([^"]*)"[^>]*data-type="([^"]*)" data-name="([^"]*)"[\s\S]*?class="card-count">(\d+)/g)]
      .map(m => ({ set: m[1], number: m[2], g: m[3] === 'pokemon' ? 'P' : m[3] === 'trainer' ? 'T' : 'E', name: m[4].replace(/&#039;|&#39;/g, "'").replace(/&amp;/g, '&'), count: Number(m[5]) }));
    const who = ((l.match(/<meta property="og:description" content="([^"]*)"/) || [])[1] || '').replace(/^.*?decklist by /, '');
    d.list = pack(cards); d.origem = who; d.listUrl = LT + '/decks/list/' + lid; Object.assign(d, cost(cards));
  });
  return { info, decks };
}

// ---------- torneios online ----------
async function online() {
  const since = Date.now() - DAYS * 864e5;
  let tours = [];
  for (let page = 1; page <= 20; page++) {
    const t = await get(`${PLAY}/tournaments?game=PTCG&format=STANDARD&limit=100&page=${page}`, true);
    if (!t || !t.length) break;
    tours.push(...t);
    if (new Date(t[t.length - 1].date).getTime() < since) break;
  }
  tours = tours.filter(t => new Date(t.date).getTime() >= since && t.players >= 16);
  console.log('torneios online:', tours.length);
  const mid = Date.now() - DAYS * 864e5 / 2;
  const A = {}; let jogadores = 0;
  await pool(tours, 4, async t => {
    const st = await get(`${PLAY}/tournaments/${t.id}/standings`, true); if (!st) return;
    const recent = new Date(t.date).getTime() >= mid;
    for (const s of st) {
      if (!s.deck || !s.deck.id || s.deck.id === 'other') continue;
      jogadores++;
      const a = A[s.deck.id] || (A[s.deck.id] = { id: s.deck.id, name: s.deck.name, icons: s.deck.icons || [], n: 0, w: 0, l: 0, t: 0, top8: 0, titulos: 0, rec: 0, old: 0, best: null });
      const r = s.record || {}; a.n++; a.w += r.wins || 0; a.l += r.losses || 0; a.t += r.ties || 0;
      if (recent) a.rec++; else a.old++;
      if (s.placing && s.placing <= 8) a.top8++;
      if (s.placing === 1) a.titulos++;
      if (s.decklist && s.placing) {
        const score = t.players / s.placing; // melhor colocação no maior torneio
        if (!a.best || score > a.best.score) a.best = { score, dl: s.decklist, origem: `${s.name} — ${s.placing}º de ${t.players} em ${t.name} (${t.date.slice(0, 10)})`, url: `https://play.limitlesstcg.com/tournament/${t.id}/player/${s.player}/decklist` };
      }
    }
  });
  const decks = Object.values(A).filter(a => a.best).map(a => {
    const cards = flat(a.best.dl), jogos = a.w + a.l + a.t;
    return {
      id: a.id, name: a.name, icons: a.icons.map(i => `https://r2.limitlesstcg.net/pokemon/gen9/${i}.png`),
      uso: a.n, share: Math.round(a.n / jogadores * 10000) / 100,
      winrate: jogos ? Math.round((a.w + a.t / 3) / jogos * 1000) / 10 : 0, w: a.w, l: a.l, t: a.t,
      top8: a.top8, titulos: a.titulos,
      tendencia: a.old ? Math.round((a.rec / a.old - 1) * 100) : null,
      list: pack(cards), origem: a.best.origem, listUrl: a.best.url, ...cost(cards)
    };
  }).sort((x, y) => y.uso - x.uso);
  return { torneios: tours.length, jogadores, dias: DAYS, decks };
}

(async () => {
  const [f, o] = [await fisicos(), await online()];
  const out = { geradoEm: new Date().toISOString(), fisicos: f, online: o };
  fs.writeFileSync(path.join(ROOT, 'teste', 'decks_prontos.js'),
    '// Gerado por scripts/build_decks_prontos.js — não editar à mão. Fonte: Limitless TCG.\n' +
    '// list: [qtd, nome, set, número, grupo P/T/E]\nwindow.MD_DECKS_PRONTOS = ' + JSON.stringify(out) + ';\n');
  console.log('físicos:', f && f.decks.length, '| online arquétipos:', o.decks.length);
})();
