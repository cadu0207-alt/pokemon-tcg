// FERRAMENTA (11/12/2026): coleta PT/EN/JP para coleções de PROMOS (ex.: MEP), cujas cartas têm prints JP espalhados por vários sets
// (M1S, M2, MP, M6a...). Para cada carta intl escolhe, entre TODOS os prints JP, o que tem o MESMO ilustrador (prefere MP, depois a ordem listada).
// Uso: node idiomas_colecao_fetch_promo.js <LIMITLESS> <slugTcgdex> <n1,n2,...|1-117,120> <prefixo>   ex.: MEP mep 1-117,120 mep
// Gera <prefixo>_data.json (mesmo formato do idiomas_colecao_fetch.js; cartas sem print JP com o mesmo ilustrador ficam SEM nameJp/img).
const fs = require('fs');
const [LIM, SLUG, LIST, PREFIX] = process.argv.slice(2);
const SP = __dirname + '/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0' };
const get = async (u, asJson) => {
  for (let a = 0; a < 4; a++) {
    try { const r = await fetch(u, { headers: UA }); if (r.ok) return asJson ? await r.json() : await r.text(); } catch (e) {}
    await sleep(1200);
  }
  return null;
};
const ART = /card-text-artist[^>]*>\s*Illustrated by\s*<a[^>]*>\s*([^<]+?)\s*<\/a>/;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const nums = [];
LIST.split(',').forEach((p) => { const m = p.match(/^(\d+)-(\d+)$/); if (m) for (let i = +m[1]; i <= +m[2]; i++) nums.push(i); else nums.push(+p); });

(async () => {
  const ptSet = await get(`https://api.tcgdex.net/v2/pt/sets/${SLUG}`, true);
  const enSet = await get(`https://api.tcgdex.net/v2/en/sets/${SLUG}`, true);
  const pt = Object.fromEntries(ptSet.cards.map((c) => [+c.localId, c.name]));
  const en = Object.fromEntries(enSet.cards.map((c) => [+c.localId, c.name]));
  const out = {}; const notes = []; const problems = [];
  for (const n of nums) {
    const rec = { n, pt: pt[n] || null, en: en[n] || null };
    const html = await get(`https://limitlesstcg.com/cards/${LIM}/${n}`);
    if (!html) { notes.push(`#${n}: página intl não carregou`); out[n] = rec; continue; }
    rec.artistIntl = (html.match(ART) || [])[1] || null;
    const i = html.indexOf('JP. Prints');
    const seg = i >= 0 ? html.slice(i, html.indexOf('</table>', i)) : '';
    const opts = [...seg.matchAll(/href="\/cards\/jp\/([A-Za-z0-9]+)\/(\d+)"/g)].map((m) => m[1] + '/' + m[2]);
    opts.sort((a, b) => (a.startsWith('MP/') ? 0 : 1) - (b.startsWith('MP/') ? 0 : 1));
    const t = await get(`https://api.tcgdex.net/v2/en/sets/${SLUG}/${String(n).padStart(3, '0')}`, true);
    rec.artistTcgdex = t ? t.illustrator || null : undefined;
    let found = null; let fallback = null;
    for (const o of opts.slice(0, 8)) {
      const [s, num] = o.split('/');
      const h = await get(`https://limitlesstcg.com/cards/jp/${s}/${num}`);
      if (!h) continue;
      const a = (h.match(ART) || [])[1] || null;
      const nameJp = ((h.match(/<title>([^<]*)<\/title>/) || [])[1] || '').split(' - ')[0].trim();
      const img = `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${s}/${s}_${num}_R_JP_LG.png`;
      if (!fallback) fallback = { ref: o, nameJp, artistJp: a, img };
      const refArt = rec.artistIntl || rec.artistTcgdex; // intl às vezes vem sem ilustrador (secretas/sets novos) — cai pro tcgdex
      if (a && refArt && norm(a) === norm(refArt)) {
        try { const hh = await fetch(img, { method: 'HEAD' }); if (hh.ok && /image/.test(hh.headers.get('content-type') || '')) { found = { ref: o, nameJp, artistJp: a, img, imgOk: true }; break; } } catch (e) {}
      }
      await sleep(100);
    }
    if (found) Object.assign(rec, found);
    else notes.push(`#${n} (${pt[n] || en[n]}): ${opts.length ? 'nenhum print JP com o mesmo ilustrador (' + opts.length + ' testados; 1º = ' + (fallback ? fallback.ref + ' por "' + fallback.artistJp + '"' : '?') + ')' : 'SEM print JP'} — intl "${rec.artistIntl}"`);
    if (rec.artistTcgdex !== undefined && (rec.artistTcgdex || null) !== (rec.artistIntl || null)) problems.push(`#${n}: ilustrador intl "${rec.artistIntl}" != tcgdex "${rec.artistTcgdex}"`);
    out[n] = rec;
    await sleep(120);
  }
  fs.writeFileSync(SP + PREFIX + '_data.json', JSON.stringify(out, null, 1));
  const ok = Object.values(out).filter((r) => r.img).length;
  console.log(`cartas ${nums.length} | com JP ${ok} | sem JP ${nums.length - ok}`);
  console.log('NOTAS:'); notes.forEach((x) => console.log(' *', x));
  console.log('PROBLEMAS:', problems.length); problems.slice(0, 40).forEach((x) => console.log(' -', x));
})();
