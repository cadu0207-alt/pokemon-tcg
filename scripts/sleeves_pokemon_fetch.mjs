// Lê, no sleeves.juvian.dev, as marcações de Pokémon/personagem de cada sleeve do catálogo do MyDeck
// e grava em data/sleeves_pokemon.json  →  { "<id juvian>": [{ "slug": "darkrai", "name": "Darkrai" }, ...] }
// O id juvian é o número do arquivo em sleeves-img/<id>.webp (o mesmo usado na importação inicial).
// Roda devagar (3 por vez, com pausa) para não pesar no site do juvian, que autorizou o uso do catálogo.
import { readdirSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';

const BASE = 'https://sleeves.juvian.dev/sleeves/';
const OUT = 'data/sleeves_pokemon.json';
const ids = readdirSync('sleeves-img').map(f => (/^(\d+)\.webp$/.exec(f) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function decode(s) {
  return s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
}
function parse(html) {
  const tags = []; const seen = new Set();
  const re = /<a\b[^>]*href="(?:https:\/\/sleeves\.juvian\.dev)?\/(pokemon|character)\/([^"?#]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const slug = decodeURIComponent(m[2]).toLowerCase(); const name = decode(m[3]);
    if (!name || seen.has(slug)) continue; seen.add(slug); tags.push({ kind: m[1], slug, name });
  }
  return tags;
}
async function get(id) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(BASE + id, { headers: { 'User-Agent': 'MyDeckTCG catalog sync (mydecktcg.com.br)' } });
      if (r.status === 404) return null;
      if (r.ok) return await r.text();
      await sleep(3000 * (t + 1));
    } catch (e) { await sleep(3000 * (t + 1)); }
  }
  throw new Error('falhou ' + id);
}

const todo = ids.filter(id => !(String(id) in out));
console.log('total', ids.length, 'faltando', todo.length);
let i = 0, falhas = 0, sem = 0;
async function worker() {
  while (i < todo.length) {
    const id = todo[i++];
    try {
      const html = await get(id);
      if (html == null) { out[id] = null; continue; }
      if (id === todo[0]) { mkdirSync('data', { recursive: true }); writeFileSync('data/sleeves_pokemon_amostra.html', html.slice(0, 200000)); }
      const tags = parse(html); out[id] = tags; if (!tags.length) sem++;
    } catch (e) { falhas++; console.log(e.message); }
    await sleep(350);
  }
}
await Promise.all([worker(), worker(), worker()]);
mkdirSync('data', { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
console.log('ok', Object.keys(out).length, 'sem marcação', sem, 'falhas', falhas);
