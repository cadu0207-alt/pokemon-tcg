#!/usr/bin/env node
/**
 * gen_pack_pool.js — Gera os INSERTs da tabela `pack_card_pool` (minigame "Pacotes do dia", 19/12/2026)
 * a partir dos arquivos de cartas e cola o resultado em sql/pacotes_do_dia_19dez2026.sql, entre os
 * marcadores "INÍCIO DO POOL GERADO" e "FIM DO POOL GERADO". Pode rodar quantas vezes quiser: só o
 * trecho entre os marcadores muda.
 *
 * Uso:
 *     node scripts/gen_pack_pool.js            # regrava o bloco no .sql e mostra o resumo
 *     node scripts/gen_pack_pool.js --stdout   # só imprime o bloco (não mexe no .sql)
 *     node scripts/gen_pack_pool.js --check    # sai com erro se o .sql estiver desatualizado
 *
 * Regras (as mesmas que o modo prévia do pacotes.js precisa espelhar — ver o topo do .sql):
 *  - Raridade (campo `rare`) vira um "bucket": common, uncommon, rare, dr, ur, ir, sar, gold.
 *    Grafia desconhecida = carta fora do sorteio (aparece no resumo para alguém decidir).
 *  - base:true entra em qualquer bucket.
 *  - base:false entra SÓ nos buckets de secreta (ir, sar, ur, gold): nos cards_*.js as secretas
 *    (numeradas depois da base, ex.: MEG 133–188) vêm marcadas base:false. Comum/incomum/rara/rara dupla
 *    sem base:true seria promo/variante e fica fora.
 *
 * Carrega os arquivos de cartas num sandbox de VM (são JS de verdade, não regex), como
 * snapshot_card_prices.js e build_decks_prontos.js. Coleção nova no jogo = nova linha em COLECOES
 * (e as chances dela em pack_set_odds(), no .sql).
 */

const vm = require('vm');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const SQL_FILE = path.join(RAIZ, 'sql', 'pacotes_do_dia_19dez2026.sql');
const INICIO = '-- >>> INÍCIO DO POOL GERADO';
const FIM = '-- <<< FIM DO POOL GERADO';

// set_id no banco -> arquivo e nome do array global
const COLECOES = [
  { set: 'meg',  file: 'cards/cards_meg.js',  varName: 'CARDS_MEG' },
  { set: 'me02', file: 'cards/cards_me02.js', varName: 'CARDS_ME02' },
  { set: 'me04', file: 'cards/cards_me04.js', varName: 'CARDS' },
];
const BUCKETS = ['common', 'uncommon', 'rare', 'dr', 'ur', 'ir', 'sar', 'gold'];
const SECRETAS = ['ir', 'sar', 'ur', 'gold'];

// minúsculas, sem acento, sem ponto, espaços simples
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();

// ordem importa: dourada antes de tudo ("Mega Hyper Rare" contém "rare"), SAR antes de IR
const REGRAS = [
  ['gold',     /gold|hyper|dourad|mega attack/],
  ['sar',      /^ilustr(acao)? esp(ecial)? rara$|special illustration|^sar$/],
  ['ir',       /^ilustr(acao)? rara$|^illustration rare$|^ir$/],
  ['ur',       /^rara ultra$|^ultra rara$|^ultra rare$|^ur$/],
  ['dr',       /^rara dupla$|^double rare$/],
  ['rare',     /^rara( holo)?$|^rare( holo)?$/],
  ['uncommon', /^incomum$|^uncommon$/],
  ['common',   /^comum$|^common$/],
];
const bucketDe = (rare) => { const r = norm(rare); const hit = REGRAS.find(([, re]) => re.test(r)); return hit ? hit[0] : null; };

function carregar(c) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, c.file), 'utf8') + `;this.__c=${c.varName};`, ctx, { filename: c.file });
  if (!Array.isArray(ctx.__c)) throw new Error(`${c.file}: ${c.varName} não é um array`);
  return ctx.__c;
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function gerar() {
  const resumo = [];
  const partes = [];
  for (const c of COLECOES) {
    const lista = carregar(c);
    const grafias = {};
    const conta = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
    const fora = [];
    const linhas = [];
    const vistos = new Set();
    for (const carta of lista) {
      const n = String(carta.n || '').trim();
      const b = bucketDe(carta.rare);
      const g = `${carta.rare} → ${b || '??'}${carta.base ? '' : ' (base:false)'}`;
      grafias[g] = (grafias[g] || 0) + 1;
      if (!n) { fora.push(`(sem número) ${carta.name}: sem campo n`); continue; }
      if (vistos.has(n)) { fora.push(`${n} ${carta.name}: número repetido`); continue; }
      if (!b) { fora.push(`${n} ${carta.name}: raridade desconhecida "${carta.rare}"`); continue; }
      if (!carta.base && !SECRETAS.includes(b)) { fora.push(`${n} ${carta.name}: ${b} sem base:true`); continue; }
      vistos.add(n);
      conta[b]++;
      linhas.push(`(${q(c.set)},${q(n)},${q(b)})`);
    }
    resumo.push({ set: c.set, file: c.file, total: lista.length, pool: linhas.length, conta, grafias, fora });
    const txtConta = BUCKETS.map((b) => `${b} ${conta[b]}`).join(', ');
    partes.push(`-- ${c.set} (${c.file}): ${linhas.length} de ${lista.length} cartas no pool — ${txtConta}; fora: ${fora.length}`);
    if (fora.length) fora.forEach((f) => partes.push(`--   fora: ${f}`));
    if (linhas.length) {
      const blocos = [];
      for (let i = 0; i < linhas.length; i += 8) blocos.push('  ' + linhas.slice(i, i + 8).join(', '));
      partes.push('insert into public.pack_card_pool (set_id, n, bucket) values');
      partes.push(blocos.join(',\n'));
      partes.push('on conflict (set_id, n) do update set bucket = excluded.bucket;');
    }
    // tira do pool o que saiu do arquivo (carta renumerada/removida)
    const nums = [...vistos].map(q).join(',');
    partes.push(`delete from public.pack_card_pool p where p.set_id = ${q(c.set)} and p.n <> all (array[${nums}]::text[]);`);
    partes.push('');
  }
  const bloco = [
    `${INICIO} por scripts/gen_pack_pool.js — não editar à mão; para refazer: node scripts/gen_pack_pool.js`,
    ...partes,
    FIM,
  ].join('\n');
  return { bloco, resumo };
}

function imprimirResumo(resumo) {
  for (const r of resumo) {
    console.error(`\n${r.set} (${r.file}): ${r.pool}/${r.total} no pool`);
    console.error('  buckets: ' + BUCKETS.map((b) => `${b}=${r.conta[b]}`).join(' '));
    console.error('  grafias: ' + Object.entries(r.grafias).map(([g, k]) => `${g} ×${k}`).join(' | '));
    console.error('  fora: ' + (r.fora.length ? r.fora.join(' | ') : 'nenhuma'));
    const vazios = BUCKETS.filter((b) => !r.conta[b]);
    if (vazios.length) console.error('  ATENÇÃO bucket vazio (sorteio cai para o próximo mais comum): ' + vazios.join(', '));
  }
}

const { bloco, resumo } = gerar();
const args = process.argv.slice(2);
if (args.includes('--stdout')) {
  process.stdout.write(bloco + '\n');
  imprimirResumo(resumo);
  process.exit(0);
}
const sql = fs.readFileSync(SQL_FILE, 'utf8');
const i = sql.indexOf(INICIO), f = sql.indexOf(FIM);
if (i < 0 || f < 0 || f < i) {
  console.error(`Não achei os marcadores "${INICIO}" / "${FIM}" em ${path.relative(RAIZ, SQL_FILE)}.`);
  process.exit(1);
}
const novo = sql.slice(0, i) + bloco + sql.slice(f + FIM.length);
if (args.includes('--check')) {
  if (novo !== sql) { console.error('Pool do .sql desatualizado: rode node scripts/gen_pack_pool.js'); process.exit(1); }
  console.error('Pool do .sql em dia.');
  process.exit(0);
}
fs.writeFileSync(SQL_FILE, novo);
imprimirResumo(resumo);
console.error(`\nPool gravado em ${path.relative(RAIZ, SQL_FILE)}.`);
