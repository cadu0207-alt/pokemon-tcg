// 01/01/2027 — Gera data/indice_cartas.json: a "impressão digital" da arte de cada carta do catálogo, usada pela
// página de teste de escaneamento (scanner-teste.html) para reconhecer a carta pela imagem.
//
// Roda na automação do GitHub (.github/workflows/indice_cartas.yml). Passos:
//  1) sobe um servidor local com o site e abre scanner-teste.html num navegador sem tela (Playwright), só para
//     usar o catálogo e o endereço de imagem de cada carta exatamente como o site usa (getBinderImg);
//  2) baixa cada imagem para a memória, recorta a área da arte, reduz para 32×32 e calcula a impressão digital
//     com scanner-hash.js (o mesmo arquivo que o celular usa);
//  3) grava só o índice. As imagens não são salvas em lugar nenhum.
// É incremental: cartas cujo endereço de imagem não mudou reaproveitam a impressão digital do índice anterior.
//
// Variáveis: SERIES="ME,SV" (padrão) escolhe as séries; SERIES=TODAS pega o catálogo inteiro. LIMITE=n para testes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'indice_cartas.json');
const OUT_URLS = path.join(ROOT, 'data', 'indice_cartas_urls.json'); // só para a próxima execução (o celular não baixa)
const hash = require(path.join(ROOT, 'scanner-hash.js'));
const sharp = require('sharp');
const { chromium } = require('playwright');

const SERIES = (process.env.SERIES || 'ME,SV').toUpperCase();
const LIMITE = Number(process.env.LIMITE) || 0;
const PARALELO = 8;

// ── 1) catálogo e endereços das imagens ─────────────────────────────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.gz': 'application/gzip' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage();
// o navegador não precisa de nada de fora (imagens, banco, fontes): só o catálogo local
await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
await page.goto(`${base}/scanner-teste.html`);
await page.waitForFunction(() => window.__scanner && typeof SET_CARDS_MAP !== 'undefined', null, { timeout: 60000 });
await page.evaluate(() => window.__scanner.catalog());
const lista = await page.evaluate((series) => {
  const COPIAS = { cel30jp: 1, cel30cn: 1, zsv10pt5cn: 1, rsv10pt5cn: 1 };
  const serieDe = {}; (typeof SET_CATALOG !== 'undefined' ? SET_CATALOG : []).forEach((s) => { serieDe[s.id] = String(s.series || '').toUpperCase(); });
  const out = [];
  Object.keys(SET_CARDS_MAP).forEach((sid) => {
    if (COPIAS[sid]) return;
    if (series !== 'TODAS' && !series.split(',').includes(serieDe[sid] || '')) return;
    let cs = []; try { cs = SET_CARDS_MAP[sid]() || []; } catch (e) { return; }
    cs.forEach((c) => {
      let url = ''; try { url = getBinderImg(c, sid) || c.img || ''; } catch (e) { url = c.img || ''; }
      if (/^https:\/\//.test(url)) out.push({ k: sid + '|' + c.n, url });
    });
  });
  return out;
}, SERIES);
await browser.close();
server.close();

// duplicatas (mesma carta listada duas vezes) ficam uma só
const vistos = new Set();
let cartas = lista.filter((x) => (vistos.has(x.k) ? false : (vistos.add(x.k), true)));
console.log(`Catálogo (${SERIES}): ${cartas.length} cartas` + (LIMITE ? ` (teste: só ${LIMITE})` : ''));
if (LIMITE) cartas = cartas.slice(0, LIMITE);

// ── 2) índice anterior (para não baixar de novo o que não mudou) ────────────
const anterior = new Map();
try {
  const old = JSON.parse(fs.readFileSync(OUT, 'utf8')), urls = JSON.parse(fs.readFileSync(OUT_URLS, 'utf8'));
  old.k.forEach((k, i) => anterior.set(k, { u: urls[k], p: old.p.substr(i * 16, 16), c: Array.from(Buffer.from(old.c, 'base64').subarray(i * 32, i * 32 + 32)) }));
} catch (e) { /* primeira vez */ }

function urlCurta(u) { return u.replace(/^https:\/\//, ''); }
// versão menor da imagem, quando a fonte oferece (menos download, mesma arte)
function versaoMenor(u) {
  if (/limitlesstcg\.nyc3\.cdn\.digitaloceanspaces\.com/.test(u)) return u.replace(/_LG\.png$/, '_SM.png');
  if (/images\.pokemontcg\.io/.test(u)) return u.replace(/_hires\.png$/, '.png');
  return u;
}
async function baixar(u) {
  if (process.env.IMG_TESTE) return fs.readFileSync(process.env.IMG_TESTE); // só para testar o script sem internet
  for (const tentativa of [versaoMenor(u), u]) {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(tentativa, { headers: { 'user-agent': 'MyDeck-indice-cartas/1.0 (+https://mydecktcg.com.br)' }, signal: AbortSignal.timeout(20000) });
        if (r.status === 404) break;
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) { await new Promise((res) => setTimeout(res, 800 * (i + 1))); }
    }
    if (tentativa === u) break;
  }
  return null;
}
async function impressao(buf) {
  const img = sharp(buf).removeAlpha();
  const meta = await img.metadata();
  const W = meta.width, H = meta.height;
  const a = hash.ART;
  const px = await sharp(buf).removeAlpha()
    .extract({ left: Math.round(W * a.x), top: Math.round(H * a.y), width: Math.round(W * a.w), height: Math.round(H * a.h) })
    .resize(hash.N, hash.N, { fit: 'fill', kernel: 'cubic' })
    .raw().toBuffer();
  return hash.features(px, 3);
}

// ── 3) baixa, calcula e grava ───────────────────────────────────────────────
const res = new Array(cartas.length);
let feitas = 0, novas = 0, falhas = 0, fila = 0;
async function trabalhador() {
  while (fila < cartas.length) {
    const i = fila++, c = cartas[i], u = urlCurta(c.url), ant = anterior.get(c.k);
    if (ant && ant.u === u) { res[i] = { k: c.k, u, p: ant.p, c: ant.c }; }
    else {
      const buf = await baixar(c.url);
      if (buf) {
        try { const f = await impressao(buf); res[i] = { k: c.k, u, p: f.p, c: f.c }; novas++; }
        catch (e) { falhas++; }
      } else falhas++;
    }
    if (++feitas % 250 === 0) console.log(`  ${feitas}/${cartas.length} (novas ${novas}, falhas ${falhas})`);
  }
}
await Promise.all(Array.from({ length: PARALELO }, trabalhador));

const ok = res.filter(Boolean);
const saida = {
  v: 1,
  gerado: new Date().toISOString(),
  series: SERIES,
  art: hash.ART,
  k: ok.map((x) => x.k),
  p: ok.map((x) => x.p).join(''),
  c: Buffer.from(ok.flatMap((x) => x.c)).toString('base64')
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(saida));
fs.writeFileSync(OUT_URLS, JSON.stringify(Object.fromEntries(ok.map((x) => [x.k, x.u]))));
console.log(`Índice: ${ok.length} cartas (${novas} calculadas agora, ${falhas} sem imagem) → ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
if (!ok.length) process.exit(1);
