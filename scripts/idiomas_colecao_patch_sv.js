// FERRAMENTA (11/12/2026): aplica o data.json do idiomas_colecao_fetch_promo.js em cards_*.js de QUALQUER formato de linha
// (SV: artist antes/depois do dex/name, dex repetido, aspas simples/duplas). Edita por PROPRIEDADE, não por regex da linha toda:
//   - insere nameEn / nameJp / img logo depois de name:'...'
//   - --rename=1,2,3  troca o name pelo nome PT do tcgdex (preserva sufixos " (IR)" etc.)
//   - artist: só PREENCHE quando a linha não tem (nunca troca/apaga) — a conferência de ilustrador é feita na coleta
//   - cartas sem print JP (--allow-missing) ficam só com nameEn (se diferente do nome PT)
// Uso: node idiomas_colecao_patch_sv.js <cards_*.js> <data.json> [--allow-missing] [--rename=..] [--keep-name=..]
// Idempotente: linha que já tem nameJp: é pulada. Preserva CRLF/LF.
const fs = require('fs');
const [FILE, DATA, ...opts] = process.argv.slice(2);
const opt = (k) => (opts.find((o) => o.startsWith('--' + k + '=')) || '').split('=')[1] || '';
const ALLOW_MISSING = opts.includes('--allow-missing');
const rename = new Set(opt('rename').split(',').filter(Boolean).map(Number));
const keep = new Set(opt('keep-name').split(',').filter(Boolean).map(Number));
const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const raw = fs.readFileSync(FILE, 'utf8');
const crlf = raw.includes('\r\n');
const q = (s) => JSON.stringify(s);
const SUF = /( \([^()]*\))$/; // qualquer sufixo entre parênteses (IR, SAR, Professor Sada...) é preservado
const HALF_ENERGY = /^Energia (Darkness|Metal|Psychic|Fire|Grass|Water|Lightning|Fighting) /; // tcgdex PT traduz só metade — não renomeia
const stats = { rows: 0, jp: 0, noJp: 0, nameEn: 0, renamed: [], artistAdd: 0, skipped: [], unmatchedRows: [] };
const NAME_RE = /(^|,)name:('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/;
const unq = (lit) => (lit[0] === '"' ? JSON.parse(lit) : lit.slice(1, -1).replace(/\\(.)/g, '$1'));
const out = raw.split(crlf ? '\r\n' : '\n').map((ln) => {
  const m = ln.match(/^(\s*)\{n:'([^']+)'/);
  if (!m) return ln;
  const key = m[2];
  const n = parseInt(key, 10);
  const r = d[n] || d[key];
  if (!r) { stats.unmatchedRows.push(key); return ln; }
  if (/(^|,)nameJp:/.test(ln)) { stats.skipped.push(key); return ln; }
  const nm = ln.match(NAME_RE);
  if (!nm) { stats.unmatchedRows.push(key + '(sem name)'); return ln; }
  const local = unq(nm[2]);
  const suf = (local.match(SUF) || [''])[0];
  let name = local;
  if (rename.has(n) && r.pt && !HALF_ENERGY.test(r.pt)) { name = r.pt + suf; stats.renamed.push(key + ': ' + local + ' -> ' + name); }
  const hasJp = !!(r.nameJp && r.img);
  if (!hasJp && !ALLOW_MISSING) throw new Error('sem dado JP para ' + key);
  let add = '';
  if (!keep.has(n) && r.en && r.en !== r.pt && r.en + suf !== name) { add += ',nameEn:' + q(r.en + suf); stats.nameEn++; }
  if (hasJp) { add += ',nameJp:' + q(r.nameJp) + ',img:' + q(r.img); stats.jp++; } else stats.noJp++;
  let res = ln.replace(NAME_RE, (all, pre) => pre + 'name:' + q(name) + add);
  // artist: só preenche se faltar (intl > tcgdex)
  if (!/(^|,)artist:/.test(res)) {
    const art = r.artistIntl || r.artistTcgdex || null;
    if (art) { res = res.replace(/(\{n:'[^']+',)/, '$1artist:' + q(art) + ','); stats.artistAdd++; }
  }
  stats.rows++;
  return res;
});
fs.writeFileSync(FILE, out.join(crlf ? '\r\n' : '\n'));
console.log(JSON.stringify(stats, null, 1));
