// FERRAMENTA (04/10/2026): aplica o data.json do idiomas_colecao_fetch.js num cards_*.js (nameEn/nameJp/img/artist). Preserva CRLF/LF.
// Aceita linhas com dex repetido e colunas alinhadas (ME03). Flags: --rename=82,83 --keep-name=122 --type=83:Item:#5C6BC0
// Aplica os dados coletados (mset_fetch.js) num cards_*.js: nameEn / nameJp / img, nomes PT errados e artist.
// Uso: node mset_patch.js <arquivo cards_*.js> <data.json> [--rename=082,083,...] [--keep-name=122,113,115] [--type=083:Item:#5C6BC0]
const fs = require('fs');
const [FILE, DATA, ...opts] = process.argv.slice(2);
const opt = (k) => (opts.find((o) => o.startsWith('--' + k + '=')) || '').split('=')[1] || '';
const rename = new Set(opt('rename').split(',').filter(Boolean).map(Number));
const keep = new Set(opt('keep-name').split(',').filter(Boolean).map(Number));
const typeFix = Object.fromEntries(opt('type').split(';').filter(Boolean).map((x) => { const [n, t, c] = x.split(':'); return [+n, { t, c }]; }));
const ALLOW_MISSING = opts.includes('--allow-missing'); // promos: cartas sem print JP ficam só com PT/EN
const ART_ADD_ONLY = opts.includes('--artist-add-only'); // só preenche artist faltando; nunca troca/apaga
const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const raw = fs.readFileSync(FILE, 'utf8');
const crlf = raw.includes('\r\n');
const q = (s) => JSON.stringify(s);
const SUF = /( \((?:IR|UR|SAR|F)\))$/;
const stats = { rows: 0, nameEn: 0, renamed: [], artistFix: 0, artistAdd: 0, artistDel: [], typeFix: [] };
const out = raw.split(crlf ? '\r\n' : '\n').map((ln) => {
  // 11/12/2026: aceita também artist ANTES do dex (formato do cards_meg.js)
  const m0 = ln.match(/^(\s*\{n:'(\d{3})',)(artist:(?:'[^']*'|"[^"]*"),)?((?:dex:\d+,)+)?(artist:(?:'[^']*'|"[^"]*"),)?name:('([^']*)'|"([^"]*)")(,.*)$/);
  const artFirst = !!(m0 && m0[3]);
  const m = m0 && [m0[0], m0[1], m0[2], m0[4], m0[3] || m0[5], m0[6], m0[7], m0[8], m0[9]];
  if (!m) return ln;
  const n = +m[2]; const r = d[n];
  const noJp = !r || !r.nameJp || !r.img;
  if (noJp && !ALLOW_MISSING) throw new Error('sem dado JP para ' + n);
  if (!r) return ln;
  const local = m[6] !== undefined ? m[6] : m[7];
  const suf = (local.match(SUF) || [''])[0];
  let name = local;
  if (rename.has(n)) { name = r.pt + suf; stats.renamed.push(m[2] + ': ' + local + ' -> ' + name); }
  let nameEn = '';
  if (!keep.has(n) && r.en && r.en !== r.pt && r.en + suf !== name) { nameEn = ',nameEn:' + q(r.en + suf); stats.nameEn++; }
  // ilustrador (intl = jp = tcgdex na maioria; intl é a referência)
  const had = m[4] ? m[4].slice(7, -1).replace(/^['"]|['"]$/g, '') : null;
  const next = r.artistIntl || null;
  let art = m[4] || '';
  if (ART_ADD_ONLY && had) { /* mantém */ } else if (had !== next) { art = next ? 'artist:' + q(next) + ',' : ''; if (!next) stats.artistDel.push(m[2]); else if (had) stats.artistFix++; else stats.artistAdd++; }
  let rest = m[8];
  if (typeFix[n]) {
    rest = rest.replace(/,(\s*)type:'[^']*',(\s*)color:'#[0-9A-Fa-f]{6}'/, `,$1type:'${typeFix[n].t}',$2color:'${typeFix[n].c}'`);
    stats.typeFix.push(m[2] + ' -> ' + typeFix[n].t);
  }
  stats.rows++;
  // dex repetido (ex.: "dex:167,dex:167,") vira um só
  const dexPart = m[3] ? m[3].match(/dex:\d+,/)[0] : '';
  return m[1] + (artFirst ? art + dexPart : dexPart + art) + 'name:' + q(name) + nameEn + (noJp ? '' : ',nameJp:' + q(r.nameJp) + ',img:' + q(r.img)) + rest;
});
fs.writeFileSync(FILE, out.join(crlf ? '\r\n' : '\n'));
console.log(JSON.stringify(stats, null, 1));
