// ================================================================
// MyDeck — Pokémon Escondidos: MODO SOLO (Kanto)
// ================================================================
// Mapa com 8 cidades de ginásio e a 9ª, Kanto, com a Liga (4 da Elite + campeão). Cada Pokémon luta com poderes do(s)
// seu(s) tipo(s) (3 por tipo: fraco, médio e forte) e os atributos da mochila valem na força.
//
// 23/12/2026 (item 18): o modo solo passou para o SERVIDOR. O progresso fica na conta (wild_solo_progress), as etapas e
// os rivais vêm do banco (wild_solo_stages) e cada rodada é decidida no servidor (solo_start / solo_turn), com o mesmo
// motor da batalha entre treinadores. Ginásios e campeão pagam bolas na primeira vitória. Este arquivo só mostra e
// manda as escolhas; nada que ele faça muda o resultado. Precisa de conta. O progresso antigo do aparelho
// (localStorage, protótipo) é importado uma vez: o inicial e a trilha de Pewter (sem o ginásio, que tem de ser vencido).
// Quem não quiser ver o botão neste aparelho abre o site com ?solo=0 (?solo=1 traz de volta).
//
// As regras (parte de cima) também rodam no Node, para calibrar e simular: scripts/wild_solo_calibrar.js e
// scripts/wild_batalha_simular.js. Mantenha-as iguais às do servidor (wp_tb_rules, wp_tb_round, wp_tb_damage,
// wp_tb_ai, wp_tb_kill_move, wp_type_mult) — a mesma rodada serve à batalha entre treinadores e ao modo solo.
// ================================================================
(function () {
  'use strict';

  // ── Tipos (os 15 da primeira geração) ─────────────────────────
  const TYPES = {
    n: { name: 'Normal', color: '#a8a77a', moves: ['Tapa', 'Investida', 'Fúria Total'] },
    f: { name: 'Fogo', color: '#ee8130', moves: ['Faísca', 'Labareda', 'Incêndio'] },
    w: { name: 'Água', color: '#6390f0', moves: ['Respingo', 'Jato', 'Maré Cheia'] },
    e: { name: 'Elétrico', color: '#f7d02c', moves: ['Estalo', 'Descarga', 'Tempestade'] },
    g: { name: 'Planta', color: '#7ac74c', moves: ['Folha Cortante', 'Chuva de Folhas', 'Floresta Viva'] },
    i: { name: 'Gelo', color: '#96d9d6', moves: ['Geada', 'Estaca de Gelo', 'Nevasca'] },
    l: { name: 'Lutador', color: '#c22e28', moves: ['Soco Ligeiro', 'Golpe Duplo', 'Punho de Ferro'] },
    p: { name: 'Veneno', color: '#a33ea1', moves: ['Picada', 'Névoa Tóxica', 'Maré Venenosa'] },
    t: { name: 'Terra', color: '#e2bf65', moves: ['Punhado de Areia', 'Tremor', 'Fenda'] },
    v: { name: 'Voador', color: '#a98ff3', moves: ['Bicada', 'Rajada', 'Ciclone'] },
    y: { name: 'Psíquico', color: '#f95587', moves: ['Pulso Mental', 'Onda Mental', 'Colapso Mental'] },
    b: { name: 'Inseto', color: '#a6b91a', moves: ['Mordiscada', 'Enxame', 'Praga'] },
    r: { name: 'Pedra', color: '#b6a136', moves: ['Pedregulho', 'Deslizamento', 'Avalanche'] },
    h: { name: 'Fantasma', color: '#735797', moves: ['Arrepio', 'Sombra', 'Pesadelo'] },
    d: { name: 'Dragão', color: '#6f35fc', moves: ['Sopro', 'Garra Antiga', 'Fúria do Dragão'] },
  };
  // posição = número na Pokédex - 1
  const MON_TYPES = ('gp gp gp f f fv w w w b b bv bp bp bp nv nv nv n n nv nv p p e e t t p p pt p p pt n n f f n n pv pv gp gp gp bg bg bp bp ' +
    't t n n w w l l f f w w wl y y y l l l gp gp gp wp wp rt rt rt f f wy wy e e nv nv nv w wi p p w wi hp hp hp rt y y w w e e gy gy t t l l n p p tr tr n g n w w w w w wy y bv iy e f b n w wv wi n n w e f n rw rw rw rw rv n iv ev fv d d dv y y').split(' ');
  // vantagem (strong) e desvantagem (weak) de cada tipo de golpe contra os tipos do alvo
  const CHART = {
    n: ['', 'rh'], f: ['gib', 'fwrd'], w: ['ftr', 'wgd'], e: ['wv', 'egdt'], g: ['wtr', 'fgpvbd'], i: ['gtvd', 'wif'],
    l: ['nir', 'pvybh'], p: ['g', 'ptrh'], t: ['fepr', 'gbv'], v: ['glb', 'er'], y: ['lp', 'y'], b: ['gy', 'flpvh'],
    r: ['fivb', 'lt'], h: ['hy', 'n'], d: ['d', ''],
  };

  // ── Números do combate ────────────────────────────────────────
  // IGUAIS aos do servidor: wp_tb_rules() guarda estes números e a tabela do rival; wp_tb_damage, wp_tb_ai e
  // wp_tb_round fazem as mesmas contas (batalha entre treinadores e modo solo). Se mudar aqui, gere o JSON com
  // node scripts/wild_batalha_simular.js --sql, troque no SQL e rode a simulação e scripts/wild_solo_calibrar.js.
  // 23/12/2026 (balanço da batalha). Antes: poder 20/32/55, custo 0/1/3, energia inicial 1, defesa segura 50% (podia
  // defender toda rodada), variação ±15%, vida 100 + 0,8 × HP, Ataque ÷ 200, Defesa ÷ 300, Agilidade ÷ 100.
  const RULES = {
    power: [20, 45, 72], cost: [0, 2, 3], maxEnergy: 5, startEnergy: 2, regen: 1,
    advantage: 1.5, disadvantage: 0.67, // 23/12/2026 (item 18): vantagem igual à do servidor (wp_type_mult)
    defend: 0.4,       // quem se defende leva 40% do dano (segura 60%)...
    defendEnergy: 1,   // ...ganha +1 de energia além do +1 da rodada...
    defendTwice: false, // ...e não pode se defender de novo na rodada seguinte
    spread: 0.2, critMult: 1.5,
    critDiv: 250, // chance de crítico = Crítico ÷ 250
    heal: 0.2,    // quem derruba um rival recupera 20% da vida (se ainda houver rival)
    maxRounds: 60,
    // força: cada ponto acima de 50 vale menos que antes, para a média maior ajudar sem decidir sozinha
    hpBase: 150, hpMult: 0.4,  // vida = 150 + 0,4 × HP
    atkDiv: 330,  // dano × (1 + (Ataque − 50) ÷ 330)
    defDiv: 500,  // dano recebido × (1 − (Defesa − 50) ÷ 500)
    spdDiv: 200,  // chance de bater primeiro = 50% + (diferença de Agilidade ÷ 200), entre 10% e 90%
  };
  // Como o rival escolhe (wp_tb_ai). Primeiro olha se derruba com um golpe (chance AI.kill = base + peso × esperteza,
  // até 100%; considera a defesa do outro). Senão sorteia pela tabela do estado em que está.
  // Estado = (o outro tem energia para o forte? 6 : 0) + (o outro pode se defender? 3 : 0) + (minha energia: 0 = só o
  // fraco, 1 = dá o médio, 2 = dá o forte). Pesos [fraco, médio, forte, defender]; jogadas impossíveis valem 0.
  // "esperteza" (0 a 1; a batalha entre treinadores usa 1): mistura a tabela "sem pensar" (bate com o que tiver, nunca
  // se defende) com a tabela treinada (scripts/wild_batalha_ia_treinar.js), que é a mais difícil de explorar.
  const AI = {
    kill: [0.3, 0.6],
    naive: [1, 2, 4, 0],
    table: [
      [0, 33, 33, 33], [12, 16, 36, 36], [0, 0, 72, 28],
      [25, 25, 25, 26], [0, 44, 40, 15], [25, 0, 33, 42],
      [0, 33, 33, 33], [12, 16, 36, 36], [0, 0, 72, 28],
      [0, 33, 33, 33], [38, 0, 29, 34], [0, 44, 56, 0],
    ],
  };

  const STARTERS = [1, 4, 7];
  const STARTER_STAT = 60; // igual para todos (o servidor soma +2 por insígnia: wp_solo_starter_stat)

  // posições do nosso mapa (desenho próprio): o caminho serpenteia na ordem em que as cidades vão abrir
  const CITIES = [
    { name: 'Pewter', gym: 'r' }, { name: 'Cerulean', gym: 'w' },
    { name: 'Vermilion', gym: 'e' }, { name: 'Celadon', gym: 'g' },
    { name: 'Fuchsia', gym: 'p' }, { name: 'Saffron', gym: 'y' },
    { name: 'Cinnabar', gym: 'f' }, { name: 'Viridian', gym: 't' },
    { name: 'Kanto', gym: null },
  ];

  const typesOf = dex => MON_TYPES[dex - 1].split('');
  function multiplier(moveType, targetTypes) {
    const [strong, weak] = CHART[moveType];
    const score = targetTypes.reduce((s, t) => s + (strong.includes(t) ? 1 : 0) - (weak.includes(t) ? 1 : 0), 0);
    return score > 0 ? RULES.advantage : score < 0 ? RULES.disadvantage : 1;
  }
  // Cada espaço (fraco, médio, forte) usa um dos tipos do Pokémon; sem escolha, alterna começando pelo primeiro.
  function defaultSlots(dex) {
    const t = typesOf(dex);
    return [t[0], t[1] || t[0], t[0]];
  }
  const flatStats = v => ({ hp: v, atk: v, def: v, spd: v, crit: v });
  function makeFighter(dex, stats, extra) {
    const maxHp = Math.round(RULES.hpBase + stats.hp * RULES.hpMult);
    return Object.assign({ dex, types: typesOf(dex), stats: { hp: stats.hp, atk: stats.atk, def: stats.def, spd: stats.spd, crit: stats.crit }, slots: defaultSlots(dex), maxHp, hp: maxHp, energy: RULES.startEnergy, g: false }, extra);
  }
  const rivalsOf = list => list.map(r => makeFighter(r.dex, flatStats(r.level)));

  // smart: esperteza do rival (modo solo: coluna smart da etapa; batalha entre treinadores: 1)
  function createBattle(team, foes, smart) {
    return { team, foes, p: 0, f: 0, winner: null, rounds: 0, smart: smart == null ? 1 : smart };
  }
  const active = (b, side) => (side === 'p' ? b.team[b.p] : b.foes[b.f]);
  const canDefend = f => RULES.defendTwice || !f.g; // g = se defendeu na rodada anterior

  // dano sem sorte (sem variação nem crítico) — wp_tb_damage
  function baseDamage(attacker, target, slot) {
    return RULES.power[slot] * (1 + (attacker.stats.atk - 50) / RULES.atkDiv) * (1 - (target.stats.def - 50) / RULES.defDiv) *
      multiplier(attacker.slots[slot], target.types);
  }
  function computeDamage(attacker, target, slot, rng) {
    const type = attacker.slots[slot];
    const mult = multiplier(type, target.types);
    const crit = rng() < attacker.stats.crit / RULES.critDiv;
    const dmg = baseDamage(attacker, target, slot) * (1 - RULES.spread + rng() * RULES.spread * 2) * (crit ? RULES.critMult : 1);
    return { type, mult, crit, dmg: Math.max(1, Math.round(dmg)) };
  }
  // dano médio, com o crítico na média — wp_tb_expected
  const expectedDamage = (attacker, target, slot) => baseDamage(attacker, target, slot) * (1 + attacker.stats.crit / RULES.critDiv * (RULES.critMult - 1));
  // golpe mais barato que derruba mesmo na variação mais baixa (e mesmo com o outro defendendo, se ele puder) — wp_tb_kill_move
  function killMove(me, you) {
    for (const k of [0, 1, 2]) {
      if (me.energy >= RULES.cost[k] && expectedDamage(me, you, k) * (1 - RULES.spread) * (canDefend(you) ? RULES.defend : 1) >= you.hp) return k;
    }
    return -1;
  }
  function aiState(me, you) {
    return (you.energy >= RULES.cost[2] ? 6 : 0) + (canDefend(you) ? 3 : 0) + (me.energy >= RULES.cost[2] ? 2 : me.energy >= RULES.cost[1] ? 1 : 0);
  }
  // Escolha do rival — wp_tb_ai (mesma ordem de sorteios não importa; mesmas chances)
  function aiChoose(me, you, smart, rng) {
    const s = smart == null ? 1 : Number(smart);
    if (rng() < Math.min(1, AI.kill[0] + AI.kill[1] * s)) { const k = killMove(me, you); if (k >= 0) return { type: 'move', slot: k }; }
    const q = Math.max(0, Math.min(1, s));
    const row = AI.table[aiState(me, you)];
    const rowSum = row.reduce((a, b) => a + b, 0), naiveSum = AI.naive.reduce((a, b) => a + b, 0);
    const w = [0, 1, 2, 3].map(i => (1 - q) * AI.naive[i] / naiveSum + q * row[i] / rowSum);
    for (const k of [0, 1, 2]) if (me.energy < RULES.cost[k]) w[k] = 0;
    if (!canDefend(me)) w[3] = 0;
    const tot = w.reduce((a, b) => a + b, 0);
    if (tot <= 0) return { type: 'move', slot: 0 };
    let x = rng() * tot;
    for (let i = 0; i < 4; i++) { x -= w[i]; if (x < 0 && w[i] > 0) return i < 3 ? { type: 'move', slot: i } : { type: 'defend' }; }
    for (let i = 3; i >= 0; i--) if (w[i] > 0) return i < 3 ? { type: 'move', slot: i } : { type: 'defend' };
  }
  const rivalChoose = (b, rng) => aiChoose(active(b, 'f'), active(b, 'p'), b.smart, rng || Math.random);

  // jogada válida? (o servidor recusa as mesmas)
  function legal(b, action) {
    const me = active(b, 'p');
    if (!action) return false;
    if (action.type === 'move') return [0, 1, 2].includes(action.slot) && me.energy >= RULES.cost[action.slot];
    if (action.type === 'defend') return canDefend(me);
    if (action.type === 'switch') return action.index !== b.p && !!b.team[action.index] && b.team[action.index].hp > 0;
    return false;
  }

  // Uma rodada — wp_tb_round. Troca primeiro (quem entra leva o golpe), escudos antes dos golpes, a Agilidade pesa em
  // quem bate antes, quem caiu não age; depois energia, a marca de quem se defendeu, a cura e quem entra.
  function playRound(b, action, rng) {
    rng = rng || Math.random;
    if (b.winner || !legal(b, action)) return [];
    const pickF = rivalChoose(b, rng);
    const events = [];
    b.rounds++;
    if (action.type === 'switch') {
      active(b, 'p').g = false;
      b.p = action.index; active(b, 'p').g = false;
      events.push({ kind: 'switch', side: 'p', index: b.p });
    }
    const fighters = { p: active(b, 'p'), f: active(b, 'f') };
    const picks = { p: action, f: pickF };
    const guard = { p: action.type === 'defend', f: pickF.type === 'defend' };
    for (const side of ['p', 'f']) if (guard[side]) events.push({ kind: 'defend', side });
    const lead = Math.max(-0.4, Math.min(0.4, (fighters.p.stats.spd - fighters.f.stats.spd) / RULES.spdDiv));
    const order = rng() < 0.5 + lead ? ['p', 'f'] : ['f', 'p'];
    for (const side of order) {
      const pick = picks[side], other = side === 'p' ? 'f' : 'p';
      const me = fighters[side], target = fighters[other];
      if (pick.type !== 'move' || me.hp <= 0 || target.hp <= 0) continue; // quem caiu não age
      me.energy -= RULES.cost[pick.slot];
      const hit = computeDamage(me, target, pick.slot, rng);
      if (guard[other]) hit.dmg = Math.max(1, Math.round(hit.dmg * RULES.defend));
      target.hp = Math.max(0, target.hp - hit.dmg);
      events.push({ kind: 'move', side, slot: pick.slot, name: TYPES[hit.type].moves[pick.slot], type: hit.type, mult: hit.mult, crit: hit.crit, dmg: hit.dmg, guarded: !!guard[other], hp: target.hp, fainted: target.hp === 0 });
    }
    // energia: +1 por rodada, +1 para quem se defendeu; g marca quem se defendeu (não pode repetir na próxima)
    for (const side of ['p', 'f']) {
      fighters[side].energy = Math.min(RULES.maxEnergy, fighters[side].energy + RULES.regen + (guard[side] ? RULES.defendEnergy : 0));
      fighters[side].g = guard[side];
    }
    const you = fighters.p, foe = fighters.f;
    if (foe.hp === 0 && you.hp > 0 && b.f + 1 < b.foes.length) {
      const before = you.hp;
      you.hp = Math.min(you.maxHp, you.hp + Math.round(you.maxHp * RULES.heal));
      if (you.hp > before) events.push({ kind: 'heal', side: 'p', hp: you.hp, amount: you.hp - before });
    }
    if (foe.hp === 0) {
      const k = b.foes.findIndex(x => x.hp > 0);
      if (k < 0) b.winner = 'p'; else { b.f = k; b.foes[k].g = false; events.push({ kind: 'enter', side: 'f', index: k }); }
    }
    if (you.hp === 0 && !b.winner) {
      const k = b.team.findIndex(x => x.hp > 0);
      if (k < 0) b.winner = 'f'; else { b.p = k; b.team[k].g = false; events.push({ kind: 'enter', side: 'p', index: k }); }
    }
    // salvaguarda: luta longa demais termina por vida restante (%)
    if (!b.winner && b.rounds >= RULES.maxRounds) {
      const pct = list => list.reduce((n, x) => n + x.hp / x.maxHp, 0);
      b.winner = pct(b.team) >= pct(b.foes) ? 'p' : 'f';
    }
    if (b.winner) events.push({ kind: 'end', winner: b.winner });
    return events;
  }

  const LOGIC = { TYPES, MON_TYPES, CHART, RULES, AI, STARTERS, STARTER_STAT, CITIES, typesOf, multiplier, defaultSlots, flatStats, makeFighter, rivalsOf, createBattle, canDefend, baseDamage, computeDamage, expectedDamage, killMove, aiState, aiChoose, rivalChoose, legal, playRound, active };
  if (typeof module !== 'undefined' && module.exports) { module.exports = LOGIC; return; }

  // ================================================================
  // Telas
  // ================================================================
  const FLAG = 'wp_solo_beta';
  const query = new URLSearchParams(location.search);
  try {
    if (query.get('solo') === '1') localStorage.setItem(FLAG, '1');
    if (query.get('solo') === '0') localStorage.setItem(FLAG, '0');
  } catch (e) { }
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch (e) { return true; } };

  const api = () => window.wpSoloApi;
  const client = () => (typeof sbClient !== 'undefined' && sbClient ? sbClient : null);
  const uid = () => (api() && api().uid()) || null;
  async function rpc(name, args) {
    const c = client();
    if (!c) throw new Error('Sem conexão com o servidor.');
    const { data, error } = await c.rpc(name, args || {});
    if (error) throw new Error(error.message || 'Erro no servidor.');
    return data;
  }
  // progresso antigo (protótipo, no aparelho): lido só para importar uma vez; a conta passa a valer
  const legacyKey = () => `wp_solo_v1:${uid() || 'visitante'}`;
  const LEGACY_DONE = 'wp_solo_v1_importado';
  function legacySave() {
    try {
      for (const k of [legacyKey(), 'wp_solo_v1:visitante']) {
        const v = JSON.parse(localStorage.getItem(k) || 'null');
        if (v && v.starter) return { key: k, starter: Number(v.starter), done: Number(v.done) || 0, slots: v.slots || {} };
      }
    } catch (e) { }
    return null;
  }
  const PREFS = () => `wp_solo_time:${uid()}`; // time e golpes que a pessoa montou (o servidor guarda o último que lutou)
  const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS())) || null; } catch (e) { return null; } };
  const writePrefs = () => { try { localStorage.setItem(PREFS(), JSON.stringify({ team: prefs.team, slots: prefs.slots })); } catch (e) { } };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const species = dex => api().species().find(m => m.d === dex) || { n: `#${dex}`, s: '' };
  const sprite = dex => api().spriteUrl(dex);
  const typeTag = t => (TYPES[t] ? `<span class="ws-type" style="--c:${TYPES[t].color}">${TYPES[t].name}</span>` : '');
  const BALL_NAME = { pokeball: 'Poké Ball', greatball: 'Great Ball', ultraball: 'Ultra Ball' };
  const rewardText = r => Object.entries(r || {}).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${BALL_NAME[t] || t}`).join(' + ');
  const ico = {
    bolt: '<svg class="ws-ico" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></svg>',
    shield: '<svg class="ws-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/></svg>',
    swords: '<svg class="ws-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5 18 3h3v3l-3.5 3.5"/><path d="m5 14 4 4M7 17l-3 3M3 19l2 2"/></svg>',
    gift: '<svg class="ws-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>',
  };

  let root = null, body = null, st = null, owned = [], token = 0, mapa = null, prefs = { team: ['starter'], slots: {} };
  const dropMap = () => { if (mapa) { mapa.destroy(); mapa = null; } };

  const style = document.createElement('style');
  style.textContent = `
    .ws-open { display: block; width: 100%; margin: 0 0 14px; padding: 11px 14px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--wp-gold) 53%, transparent); background: linear-gradient(135deg, color-mix(in srgb, var(--wp-gold) 13%, transparent), color-mix(in srgb, var(--wp-blue) 13%, transparent)); color: var(--wp-tx); font: 700 14px 'DM Sans', sans-serif; cursor: pointer; }
    .wp-modal-backdrop.ws-backdrop { position: fixed; inset: 0; z-index: 10005; background: var(--wp-backdrop); display: flex; align-items: flex-end; justify-content: center; padding: 24px 0 0; }
    .ws-sheet { width: 100%; max-width: 560px; height: min(94vh, 780px); height: min(94dvh, 780px); display: flex; flex-direction: column; background: var(--wp-bg); color: var(--wp-tx); border: 1px solid var(--wp-bd); border-bottom: 0; border-radius: 22px 22px 0 0; font-family: 'DM Sans', sans-serif; animation: ws-up .38s cubic-bezier(.2,.9,.3,1.15); overflow: hidden; box-shadow: 0 40px 0 var(--wp-bg); }
    @keyframes ws-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
    .ws-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid color-mix(in srgb, var(--wp-tx) 7%, transparent); }
    .ws-head h3 { flex: 1; margin: 0; font: 700 19px 'Fraunces', Georgia, serif; color: var(--wp-tx); }
    .ws-head button { background: none; border: 1px solid color-mix(in srgb, var(--wp-tx) 13%, transparent); color: var(--wp-tx2); border-radius: 999px; padding: 6px 12px; cursor: pointer; font: inherit; font-size: 13px; }
    .ws-body { flex: 1; overflow-y: auto; padding: 14px; }
    .ws-note { font-size: 12.5px; color: var(--wp-mu); line-height: 1.5; margin: 0 0 12px; }
    .ws-type { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; color: #181818; background: var(--c); }
    .ws-btn { padding: 11px 14px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--wp-tx) 13%, transparent); background: var(--wp-s2); color: var(--wp-tx); font: 700 14px 'DM Sans', sans-serif; cursor: pointer; }
    .ws-btn:disabled { opacity: .4; cursor: default; }
    .ws-primary { background: var(--wp-acc); color: #fff; border-color: var(--wp-acc); width: 100%; border-radius: 999px; }
    .ws-sticky { position: sticky; bottom: 0; box-shadow: 0 -10px 14px var(--wp-bg); }
    .ws-mapa .wm-caixa { max-width: min(430px, calc((94vh - 235px) * .7826)); max-width: min(430px, calc((94dvh - 235px) * .7826)); min-width: 280px; }
    /* 18/12/2026: computador = janela grande no centro; celular = tela inteira, com botão de sair */
    @media (min-width: 761px) {
      .wp-modal-backdrop.ws-backdrop { align-items: center; padding: 3vh 24px; }
      .ws-sheet { max-width: 1000px; height: min(94vh, 1000px); height: min(94dvh, 1000px); border-bottom: 1px solid var(--wp-bd); border-radius: 22px; box-shadow: var(--wp-shadow); animation: ws-pop .25s ease-out; }
      .ws-mapa .wm-caixa { max-width: min(680px, calc((94dvh - 230px) * .7826)); }
      .ws-body { padding: 18px 28px; }
      .ws-body > *:not(.ws-mapa) { max-width: 760px; margin-left: auto !important; margin-right: auto !important; }
      .ws-body > .ws-btn { display: block; }
      .ws-head { padding: 14px 20px; }
    }
    @keyframes ws-pop { from { transform: scale(.97); opacity: 0; } to { transform: none; opacity: 1; } }
    @media (max-width: 760px) {
      .wp-modal-backdrop.ws-backdrop { padding: 0; align-items: stretch; }
      .ws-sheet { max-width: none; height: 100vh; height: 100dvh; border: 0; border-radius: 0; box-shadow: none; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); }
      .ws-mapa .wm-caixa { max-width: min(560px, calc((100dvh - 190px) * .7826)); min-width: 260px; }
    }
    .ws-head .ws-exit { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; }
    .ws-mapa .ws-city.ws-locked { cursor: default; }
    .ws-soon { text-align: center; margin: 10px 0; }
    .ws-cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .ws-card { text-align: center; background: var(--wp-s1); border: 2px solid color-mix(in srgb, var(--wp-tx) 7%, transparent); border-radius: 14px; padding: 10px 6px; cursor: pointer; color: inherit; font: inherit; }
    .ws-card img { width: 72px; height: 72px; object-fit: contain; }
    .ws-card b { display: block; font-size: 13px; margin: 4px 0; }
    .ws-trail { display: flex; flex-direction: column; gap: 8px; }
    .ws-step { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; padding: 10px 12px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--wp-tx) 8%, transparent); background: var(--wp-s1); color: inherit; font: inherit; cursor: pointer; }
    .ws-step:disabled { opacity: .4; cursor: default; }
    .ws-step.ws-next { border-color: var(--wp-gold); }
    .ws-step.ws-gym { background: linear-gradient(135deg, color-mix(in srgb, var(--wp-gold) 9%, transparent), #b6a13633); }
    .ws-num { width: 30px; height: 30px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--wp-s2); font-weight: 700; font-size: 13px; }
    .ws-step img { width: 34px; height: 34px; object-fit: contain; }
    .ws-step .ws-grow { flex: 1; font-size: 13px; }
    .ws-roster { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; margin-bottom: 12px; }
    .ws-pick { position: relative; padding: 8px 4px; }
    .ws-pick img { width: 52px; height: 52px; }
    .ws-pick.ws-on { border-color: var(--wp-gold); }
    .ws-order { position: absolute; top: 4px; left: 6px; background: var(--wp-gold); color: #1a1300; border-radius: 999px; width: 18px; height: 18px; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
    .ws-avg { font-size: 11px; color: var(--wp-mu); }
    .ws-member { background: var(--wp-s1); border-radius: 12px; padding: 8px 10px; margin-bottom: 8px; font-size: 12px; }
    .ws-slotrow { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 5px; }
    .ws-slotrow select { background: var(--wp-s2); color: var(--wp-tx); border: 1px solid color-mix(in srgb, var(--wp-tx) 13%, transparent); border-radius: 8px; padding: 4px 6px; font: inherit; }
    .ws-stage { position: relative; height: 300px; border-radius: 14px; overflow: hidden; background: linear-gradient(#1b2a4a, #243b2f); }
    .ws-side { position: absolute; width: 48%; }
    .ws-side.ws-p { left: 2%; bottom: 8px; }
    .ws-side.ws-f { right: 2%; top: 8px; }
    .ws-side img { display: block; margin: 0 auto; width: 110px; height: 110px; object-fit: contain; animation: ws-idle 1.8s ease-in-out infinite; }
    @keyframes ws-idle { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(.98, 1.04); } }
    .ws-info { background: var(--wp-bg)cc; border-radius: 10px; padding: 5px 8px; font-size: 12px; }
    .ws-hp { height: 8px; background: var(--wp-s2); border-radius: 4px; overflow: hidden; margin: 3px 0; }
    .ws-hp i { display: block; height: 100%; background: var(--wp-ok); transition: width .35s; }
    .ws-hp i.ws-low { background: var(--wp-acc); }
    .ws-energy { letter-spacing: 2px; color: var(--wp-gold); font-size: 11px; }
    .ws-lunge-p { animation: ws-lunge-p .36s ease !important; }
    .ws-lunge-f { animation: ws-lunge-f .36s ease !important; }
    @keyframes ws-lunge-p { 45% { transform: translate(46px, -26px) scale(1.08); } }
    @keyframes ws-lunge-f { 45% { transform: translate(-46px, 26px) scale(1.08); } }
    .ws-shake { animation: ws-shake .42s linear !important; filter: brightness(1.9) saturate(.4); }
    @keyframes ws-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-10px); } 40% { transform: translateX(9px); } 60% { transform: translateX(-7px); } 80% { transform: translateX(5px); } }
    .ws-faint { animation: ws-faint .6s ease-in forwards !important; }
    @keyframes ws-faint { to { transform: translateY(46px) rotate(14deg); opacity: 0; } }
    .ws-shield img { filter: drop-shadow(0 0 10px #9be7ff) drop-shadow(0 0 4px var(--wp-blue)); }
    .ws-float { position: absolute; left: 50%; top: 34%; transform: translateX(-50%); font-weight: 800; font-size: 26px; color: var(--wp-gold); text-shadow: 0 2px 0 #000, 0 0 6px #000; pointer-events: none; animation: ws-float .9s ease-out forwards; }
    @keyframes ws-float { to { transform: translate(-50%, -46px); opacity: 0; } }
    .ws-log { min-height: 38px; text-align: center; font-size: 13px; margin: 8px 0; color: var(--wp-tx2); }
    .ws-moves { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ws-moves .ws-btn { text-align: left; padding: 9px 10px; }
    .ws-moves small { display: flex; justify-content: space-between; align-items: center; margin-top: 4px; font-weight: 400; font-size: 11px; color: var(--wp-mu); }
    .ws-good { color: var(--wp-ok) !important; } .ws-bad { color: var(--wp-acc) !important; }
    .ws-result { text-align: center; padding: 20px 8px; }
    .ws-result h4 { font-size: 26px; margin: 0 0 8px; }
    .ws-badge { width: 90px; height: 90px; margin: 10px auto; display: block; }

    /* ── Seu time e combate no estilo do site (18/12/2026) ── */
    .ws-sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin: 0 0 10px; }
    .ws-sec-head h4 { margin: 0; font: 700 17px 'Fraunces', Georgia, serif; color: var(--wp-tx); }
    .ws-sec-head span { font-size: 12px; color: var(--wp-mu); }
    .ws-tags { display: inline-flex; flex-wrap: wrap; justify-content: center; gap: 4px; }
    .ws-team-layout { display: grid; gap: 18px; }
    .ws-body > .ws-team-layout { max-width: none !important; }
    @media (min-width: 761px) {
      .ws-team-layout { grid-template-columns: minmax(0, 1fr) 340px; align-items: start; }
      .ws-team-side { position: sticky; top: 0; }
    }
    .ws-team-pick, .ws-team-side { background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 16px; padding: 14px; }
    .ws-roster { grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 10px; margin: 0; }
    .ws-card.ws-pick { background: var(--wp-bg); border: 1px solid var(--wp-bd); border-radius: 14px; padding: 12px 6px 10px; display: flex; flex-direction: column; align-items: center; gap: 4px; transition: border-color .15s, transform .15s, box-shadow .15s; }
    .ws-card.ws-pick:hover { border-color: var(--wp-acc); transform: translateY(-2px); }
    .ws-card.ws-pick b { margin: 0; font-size: 13px; color: var(--wp-tx); }
    .ws-pick img { width: 60px; height: 60px; }
    .ws-pick.ws-on { border: 2px solid var(--wp-acc); box-shadow: 0 0 0 3px color-mix(in srgb, var(--wp-acc) 14%, transparent); padding: 11px 5px 9px; }
    .ws-order { background: var(--wp-acc) !important; color: #fff !important; width: 20px !important; height: 20px !important; }
    .ws-pick .ws-order { top: 6px; left: 6px; }
    .ws-avg { font-size: 11px; color: var(--wp-mu); }
    .ws-rivals { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; margin: 0 0 14px; border-radius: 12px; background: var(--wp-bg); border: 1px solid var(--wp-bd); font-size: 12.5px; }
    .ws-rivals-lbl { font-weight: 700; color: var(--wp-tx); }
    .ws-rivals-n { margin-left: auto; color: var(--wp-mu); }
    .ws-member { background: var(--wp-bg); border: 1px solid var(--wp-bd); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; font-size: 12.5px; }
    .ws-member-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
    .ws-member-head .ws-order { position: static; flex: none; border-radius: 999px; display: grid; place-items: center; font-size: 11px; font-weight: 700; }
    .ws-member-head img { width: 34px; height: 34px; object-fit: contain; }
    .ws-member-head b { font-size: 14px; color: var(--wp-tx); }
    .ws-member-head .ws-tags { margin-left: auto; }
    .ws-slotrow { padding: 5px 0; border-top: 1px solid var(--wp-bd); margin-top: 4px; }
    .ws-slot-lbl { color: var(--wp-mu); font-weight: 600; white-space: nowrap; }
    .ws-slot-move { color: var(--wp-tx); font-weight: 600; text-align: right; }
    .ws-slotrow select { background: var(--wp-s1); color: var(--wp-tx); border: 1px solid var(--wp-bd); border-radius: 8px; padding: 5px 8px; max-width: 190px; }
    .ws-team-side .ws-primary { margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: none; }
    .ws-btn { border-color: var(--wp-bd); background: var(--wp-s1); color: var(--wp-tx); }
    .ws-primary { background: var(--wp-acc); border-color: var(--wp-acc); color: #fff; }
    .ws-primary:hover { filter: brightness(1.06); }
    /* combate */
    .ws-battle { display: grid; gap: 16px; }
    .ws-body > .ws-battle { max-width: none !important; }
    @media (min-width: 761px) { .ws-battle { grid-template-columns: minmax(0, 1fr) 300px; align-items: start; } }
    .ws-stage { height: clamp(280px, 58vh, 560px); border-radius: 16px; border: 1px solid var(--wp-bd); box-shadow: var(--wp-shadow); background: radial-gradient(ellipse 30% 9% at 28% 86%, rgba(0,0,0,.28), transparent 70%), radial-gradient(ellipse 26% 8% at 72% 44%, rgba(0,0,0,.22), transparent 70%), linear-gradient(#8fd0f2 0%, #cfeefc 46%, #a8d98a 46.5%, #6fb85a 100%); }
    [data-theme="dark"] .ws-stage { background: radial-gradient(ellipse 30% 9% at 28% 86%, rgba(0,0,0,.35), transparent 70%), radial-gradient(ellipse 26% 8% at 72% 44%, rgba(0,0,0,.3), transparent 70%), linear-gradient(#1b2a4a 0%, #2c4a6e 46%, #2f5a35 46.5%, #1f3b24 100%); }
    .ws-side { width: 46%; }
    .ws-side.ws-p { left: 3%; bottom: 12px; }
    .ws-side.ws-f { right: 3%; top: 12px; }
    .ws-side img { width: clamp(110px, 20vh, 170px); height: clamp(110px, 20vh, 170px); }
    .ws-stage .ws-info { background: color-mix(in srgb, var(--wp-bg) 92%, transparent); color: var(--wp-tx); border: 1px solid var(--wp-bd); border-radius: 12px; padding: 8px 10px; box-shadow: var(--wp-shadow); }
    .ws-info b { font-size: 13px; }
    .ws-hp { height: 8px; background: var(--wp-s2); }
    .ws-hptext { font-weight: 700; font-variant-numeric: tabular-nums; }
    .ws-energy { color: var(--wp-gold); }
    .ws-float { color: var(--wp-acc); text-shadow: 0 2px 0 var(--wp-bg), 0 0 6px var(--wp-bg); }
    .ws-log { min-height: 44px; display: block; text-align: center; padding: 10px 12px; margin: 10px 0 0; border-radius: 12px; background: var(--wp-s1); border: 1px solid var(--wp-bd); color: var(--wp-tx); }
    .ws-battle-side { background: var(--wp-s1); border: 1px solid var(--wp-bd); border-radius: 16px; padding: 14px; }
    .ws-battle-side .ws-moves { grid-template-columns: 1fr; }
    @media (max-width: 760px) { .ws-battle-side .ws-moves { grid-template-columns: 1fr 1fr; } .ws-battle-side { padding: 10px; } }
    .ws-moves .ws-btn { background: var(--wp-bg); border: 1px solid var(--wp-bd); border-left-width: 5px; border-radius: 12px; padding: 11px 12px; transition: transform .12s, box-shadow .12s; }
    .ws-moves .ws-btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: var(--wp-shadow); }
    .ws-moves .ws-btn[data-defend] { border-left-color: var(--wp-mu); display: block; }
    .ws-moves small { color: var(--wp-mu); }
    @media (prefers-reduced-motion: reduce) { .ws-sheet, .ws-side img, .ws-float { animation: none; } }
  
    .ws-head button { display: inline-flex; align-items: center; gap: 6px; border-color: var(--wp-bd); }
    .ws-head button:hover { border-color: var(--wp-acc); color: var(--wp-acc); }
    .ws-ico { vertical-align: -3px; }
`;
  document.head.appendChild(style);  style.textContent += `
    .ws-starter { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; margin: 0 0 12px; border-radius: 12px; background: var(--wp-s1, rgba(127,127,127,.12)); }
    .ws-starter img { width: 52px; height: 52px; object-fit: contain; }
    .ws-starter-info { flex: 1; min-width: 180px; display: grid; gap: 3px; font-size: 13px; }
    .ws-starter-info span { font-size: 12px; opacity: .8; }
    .ws-xpbar { display: block; height: 6px; border-radius: 99px; background: color-mix(in srgb, currentColor 15%, transparent); overflow: hidden; opacity: 1 !important; }
    .ws-xpbar i { display: block; height: 100%; background: var(--wp-gold, #e0a100); }
    .ws-starter-acts { display: flex; gap: 6px; flex-wrap: wrap; }
    .ws-xp { display: grid; gap: 6px; margin: 10px auto; max-width: 360px; text-align: left; }
    .ws-xp-row { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 8px 10px; border-radius: 10px; background: var(--wp-s1, rgba(127,127,127,.12)); font-size: 13px; }
    .ws-xp-row b { color: var(--wp-gold); }
    .ws-xp-row small { grid-column: 1 / -1; opacity: .75; font-size: 11px; }
    .ws-reward { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: var(--wp-gold); }
    .ws-banner { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; margin: 0 0 12px; border-radius: 12px; border: 1px solid var(--wp-gold); background: color-mix(in srgb, var(--wp-gold) 10%, transparent); font-size: 13px; }
    .ws-banner .ws-grow { flex: 1; }
    .ws-banner .ws-btn { padding: 7px 12px; font-size: 13px; }
    .ws-err { color: var(--wp-acc); font-size: 13px; text-align: center; margin: 8px 0; }
    .ws-switch { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .ws-switch .ws-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; font-size: 12px; }
    .ws-switch img { width: 26px; height: 26px; object-fit: contain; }
    .ws-step.ws-champ { background: linear-gradient(135deg, color-mix(in srgb, var(--wp-gold) 18%, transparent), color-mix(in srgb, var(--wp-acc) 12%, transparent)); }
  `;

  const badgeSvg = (city) => {
    const c = CITIES[city - 1], t = c && c.gym ? TYPES[c.gym] : null;
    return `<svg class="ws-badge" viewBox="0 0 100 100" aria-label="Insígnia de ${esc(c ? c.name : '')}"><polygon points="50,4 90,28 90,72 50,96 10,72 10,28" fill="${t ? t.color : '#ffd34d'}" stroke="#ffd166" stroke-width="5"/><polygon points="50,22 72,50 50,78 28,50" fill="#ffffff" opacity=".55"/></svg>`;
  };

  function close() { token++; dropMap(); if (root) { root.remove(); root = null; } }
  async function open() {
    if (root) return;
    root = document.createElement('div');
    root.className = 'wp-modal-backdrop ws-backdrop'; // a classe do minigame também pausa o relógio da aparição
    root.innerHTML = `<div class="ws-sheet" role="dialog" aria-modal="true" aria-label="Modo solo">
      <div class="ws-head"><h3>Modo solo</h3><button type="button" data-go="map"><svg class="ws-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg> Mapa</button><button type="button" class="ws-exit" data-go="close" aria-label="Sair do modo solo"><svg class="ws-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg> Sair</button></div>
      <div class="ws-body"></div></div>`;
    document.body.appendChild(root);
    body = root.querySelector('.ws-body');
    root.querySelector('[data-go="close"]').addEventListener('click', close);
    root.querySelector('[data-go="map"]').addEventListener('click', () => { if (st) showMap(); });
    if (!uid() || !client()) {
      screen('Modo solo', `<div class="ws-result"><h4>Entre na sua conta</h4><p class="ws-note">O modo solo guarda o progresso e os prêmios na sua conta. Entre no site e abra de novo.</p></div>`);
      return;
    }
    await reload(true);
    if (root && st) showMap();
  }
  function screen(title, html) {
    token++;
    dropMap();
    root.querySelector('h3').textContent = title;
    body.innerHTML = html;
    body.scrollTop = 0;
  }
  function showError(e, retry) {
    screen('Modo solo', `<div class="ws-result"><h4>Não deu certo</h4><p class="ws-err">${esc(e && e.message ? e.message : e)}</p><button type="button" class="ws-btn ws-primary" data-go="retry">Tentar de novo</button></div>`);
    body.querySelector('[data-go="retry"]').addEventListener('click', retry || (() => reload(true).then(() => st && showMap())));
  }

  // Lê o estado na conta. Na primeira vez, traz o progresso antigo do aparelho (uma vez só).
  async function reload(first) {
    if (first) screen('Modo solo', '<p class="ws-note">Carregando seu progresso…</p>');
    try {
      st = await rpc('solo_state');
      const old = legacySave(), flag = `${LEGACY_DONE}:${uid()}`;
      let seen = false;
      try { seen = !!localStorage.getItem(flag); } catch (e) { }
      if (st && !(st.progress && st.progress.imported) && old && !seen) {
        st = await rpc('solo_import_local', { p_starter: old.starter, p_done: old.done });
        try { localStorage.setItem(flag, '1'); } catch (e) { }
        if (!loadPrefs()) { prefs = { team: ['starter'], slots: old.slots || {} }; writePrefs(); }
      }
    } catch (e) { st = null; showError(e); return; }
    prefs = { team: ['starter'], slots: {} };
    const saved = loadPrefs();
    if (saved) prefs = { team: saved.team || ['starter'], slots: saved.slots || {} };
    else if (st.progress && Array.isArray(st.progress.last_team) && st.progress.last_team.length) {
      prefs.team = st.progress.last_team.map(m => m.id);
      st.progress.last_team.forEach(m => { prefs.slots[m.id] = m.slots; });
    }
  }
  const progress = () => (st && st.progress) || { starter: null, done: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const stagesOf = city => (st.stages || []).filter(s => s.city === city);
  const cityOpen = city => stagesOf(city).some(s => s.open);
  const cityWon = city => { const list = stagesOf(city); return list.length > 0 && list.every(s => s.won); };

  function showMap() {
    const badges = CITIES.map((c, i) => i).filter(i => i < 8 && cityWon(i + 1)); // a Liga (9ª) não é insígnia
    const opens = CITIES.map((c, i) => i).filter(i => cityOpen(i + 1));
    const next = opens.filter(i => !badges.includes(i)).pop();
    const target = next != null ? next : 0;
    const s = st.session;
    screen('Kanto', `${s ? `<div class="ws-banner"><span class="ws-grow">Você tem uma luta em andamento.</span><button type="button" class="ws-btn" data-go="resume">Continuar</button><button type="button" class="ws-btn" data-go="forfeit">Desistir</button></div>` : ''}
      <p class="ws-note">O progresso fica na sua conta. Ginásios e o campeão dão bolas na primeira vitória.${st.progress && st.progress.battles_today ? ` Combates hoje: ${st.progress.battles_today} de ${st.daily_max}.` : ''}</p>
      <div class="ws-mapa"></div>
      <p class="ws-note ws-soon" aria-live="polite">Insígnias: ${st.badges} de 8${st.champion ? ' · Campeão de Kanto' : ''}</p>
      <button type="button" class="ws-btn ws-primary" data-go="city">${progress().starter ? `Ir para ${CITIES[target].name}` : 'Começar em Pewter'}</button>`);
    const enter = i => (progress().starter ? showTrail(i + 1) : showStarter());
    body.querySelector('[data-go="city"]').addEventListener('click', () => enter(target));
    if (s) {
      body.querySelector('[data-go="resume"]').addEventListener('click', () => showBattle(s));
      body.querySelector('[data-go="forfeit"]').addEventListener('click', async () => {
        try { await rpc('solo_forfeit', { p_session: s.session_id }); } catch (e) { }
        await reload(); if (root && st) showMap();
      });
    }
    if (!window.wsMapa) return; // sem o desenho do mapa, o botão continua levando à cidade
    mapa = window.wsMapa.render(body.querySelector('.ws-mapa'), {
      cities: CITIES, badges, open: opens, types: TYPES,
      onCity: i => {
        if (opens.includes(i)) return enter(i);
        body.querySelector('.ws-soon').textContent = i === 8
          ? `A Liga abre com as 8 insígnias. Você tem ${st.badges}.`
          : `${CITIES[i].name} abre quando você vencer o ginásio de ${CITIES[i - 1].name}.`;
      },
    });
  }

  function showStarter() {
    screen('Escolha seu inicial', `<p class="ws-note">Todos começam com um destes, com ${st.starter_stat} em cada atributo (+2 a cada insígnia). A escolha não muda depois.</p>
      <div class="ws-cards">${STARTERS.map(d => `<button type="button" class="ws-card" data-dex="${d}"><img src="${sprite(d)}" alt=""><b>${esc(species(d).n)}</b>${typesOf(d).map(typeTag).join(' ')}</button>`).join('')}</div>
      <p class="ws-note" style="margin-top:12px">O ginásio de Pewter é de Pedra: Água e Planta têm vantagem nele. Quem começa com Fogo vai precisar capturar ajuda no minigame.</p>`);
    body.querySelectorAll('[data-dex]').forEach(b => b.addEventListener('click', async () => {
      body.querySelectorAll('[data-dex]').forEach(x => { x.disabled = true; });
      try { st = await rpc('solo_choose_starter', { p_dex: Number(b.dataset.dex) }); } catch (e) { showError(e); return; }
      prefs.team = ['starter']; writePrefs();
      showTrail(1);
    }));
  }

  const foeTypesOf = foes => [...new Set(foes.flatMap(f => (f.dex ? typesOf(f.dex) : [])))];
  function showTrail(city) {
    const list = stagesOf(city), c = CITIES[city - 1];
    const rows = list.map(s => {
      const boss = s.kind !== 'trail', next = s.open && !s.won;
      const top = s.foes.reduce((m, f) => Math.max(m, f.level), 0);
      const prize = !s.won && rewardText(s.reward);
      return `<button type="button" class="ws-step ${next ? 'ws-next' : ''} ${boss ? 'ws-gym' : ''} ${s.kind === 'champion' ? 'ws-champ' : ''}" data-stage="${s.stage}" ${s.open ? '' : 'disabled'}>
        <span class="ws-num">${s.won ? '✓' : boss ? '★' : s.stage}</span>
        <span class="ws-grow"><b>${esc(s.name)}</b><br>${foeTypesOf(s.foes).map(typeTag).join(' ')} <span class="ws-avg">força ${top}</span>${prize ? `<br><span class="ws-reward">${ico.gift} ${esc(prize)}</span>` : ''}</span>
        ${s.foes.map(f => (f.dex ? `<img src="${sprite(f.dex)}" alt="${esc(species(f.dex).n)}">` : '')).join('')}</button>`;
    }).join('');
    const trail = list.filter(s => s.kind === 'trail'), wins = trail.filter(s => s.won).length;
    const note = city === 9
      ? (st.champion ? 'Você é o Campeão de Kanto. Dá pra repetir as lutas quando quiser.' : 'Vença a Elite em ordem e depois o campeão.')
      : cityWon(city) ? `Você já tem a insígnia de ${c.name}. Dá pra repetir os combates quando quiser.`
        : `${wins} de ${trail.length} combates vencidos. O ginásio abre depois do último.`;
    screen(city === 9 ? 'Liga de Kanto' : c.name, `<p class="ws-note">${note}</p><div class="ws-trail">${rows}</div>`);
    body.querySelectorAll('[data-stage]').forEach(b => b.addEventListener('click', () => showTeam(city, Number(b.dataset.stage))));
    const nextEl = body.querySelector('.ws-next');
    if (nextEl) nextEl.scrollIntoView({ block: 'center' });
  }

  // lista do que a pessoa pode levar: o inicial e a mochila do minigame
  function roster() {
    const list = [{ id: 'starter', dex: progress().starter, stats: flatStats(st.starter_stat), nick: null }];
    owned.forEach(e => list.push({ id: e.id, dex: e.dex, stats: e, nick: e.nickname }));
    return list;
  }
  const avgOf = s => Math.round((s.hp + s.atk + s.def + s.spd + s.crit) / 5);
  function slotsFor(item) {
    const t = typesOf(item.dex), saved = prefs.slots[item.id];
    return saved && saved.length === 3 && saved.every(x => t.includes(x)) ? saved.slice() : defaultSlots(item.dex);
  }

  // 29/12/2026: o inicial ganha XP nas lutas e com doces e evolui (300 XP, depois 900), com +5 em tudo por evolução
  function starterPanel() {
    const pr = progress(); if (!pr.starter) return '';
    const xp = Number(pr.starter_xp) || 0, need = pr.starter_need, candies = (api() && api().candies && api().candies()) || 0;
    const nextDex = need ? Number(pr.starter) + 1 : null, ready = need && xp >= need;
    return `<div class="ws-starter">
      <img src="${sprite(pr.starter)}" alt="">
      <div class="ws-starter-info"><b>Seu inicial: ${esc(species(pr.starter).n)}</b>
        <span>${need ? `XP ${xp}/${need} para virar ${esc(species(nextDex).n)}` : `Forma final · XP ${xp}`} · ${st.starter_stat} em cada atributo</span>
        ${need ? `<span class="ws-xpbar"><i style="width:${Math.min(100, Math.round(xp * 100 / need))}%"></i></span>` : ''}</div>
      <div class="ws-starter-acts">
        <button type="button" class="ws-btn" data-starter="feed" ${candies < 1 ? 'disabled' : ''} title="Você tem ${candies} ${candies === 1 ? 'doce' : 'doces'}">Dar 1 doce (+50 XP)</button>
        ${need ? `<button type="button" class="ws-btn ${ready ? 'ws-primary' : ''}" data-starter="evolve" ${ready ? '' : 'disabled'}>Evoluir</button>` : ''}
      </div></div>`;
  }
  function bindStarterPanel(redraw) {
    const feed = body.querySelector('[data-starter="feed"]'), evo = body.querySelector('[data-starter="evolve"]');
    if (feed) feed.addEventListener('click', async () => {
      if (feed.dataset.confirm !== '1') { feed.dataset.confirm = '1'; feed.textContent = 'Usar 1 doce?'; return; }
      feed.disabled = true;
      try {
        const r = await rpc('solo_starter_feed', { p_qty: 1 });
        if (api() && api().setCandies) api().setCandies(r.candies);
        st.progress.starter_xp = r.xp;
      } catch (e) { alert(e.message || 'Não deu para dar o doce agora.'); }
      redraw();
    });
    if (evo) evo.addEventListener('click', async () => {
      if (evo.dataset.confirm !== '1') { evo.dataset.confirm = '1'; evo.textContent = 'Evoluir agora? Não tem volta'; return; }
      evo.disabled = true;
      try {
        await rpc('solo_starter_evolve');
        st = await rpc('solo_state');
      } catch (e) { alert(e.message || 'Não deu para evoluir agora.'); }
      redraw();
    });
  }

  async function showTeam(city, stageNo) {
    screen('Seu time', '<p class="ws-note">Carregando a mochila…</p>');
    const mine = token;
    try { owned = (await api().backpack()) || []; } catch (e) { owned = []; }
    if (mine !== token || !root) return;
    const all = roster();
    prefs.team = prefs.team.filter(id => all.some(r => r.id === id)).slice(0, 3);
    if (!prefs.team.length) prefs.team = ['starter'];
    renderTeam(city, stageNo);
  }
  function renderTeam(city, stageNo, errMsg) {
    const keep = body.scrollTop;
    const all = roster(), stage = stagesOf(city).find(s => s.stage === stageNo);
    const foeTypes = foeTypesOf(stage.foes);
    const sorted = all.slice().sort((a, b) => (a.id === 'starter' ? -1 : b.id === 'starter' ? 1 : avgOf(b.stats) - avgOf(a.stats)));
    const chosen = prefs.team.map(id => all.find(r => r.id === id));
    screen('Seu time', `<div class="ws-team-layout">
      <section class="ws-team-pick">
        ${starterPanel()}
        <div class="ws-sec-head"><h4>Seus Pokémon</h4><span>${sorted.length} disponíveis · toque para colocar ou tirar</span></div>
        ${owned.length ? '' : '<p class="ws-note">Capture Pokémon no minigame para ter mais opções.</p>'}
        <div class="ws-roster">${sorted.map(r => {
          const pos = prefs.team.indexOf(r.id);
          return `<button type="button" class="ws-card ws-pick ${pos >= 0 ? 'ws-on' : ''}" data-id="${esc(r.id)}" aria-pressed="${pos >= 0}">${pos >= 0 ? `<span class="ws-order">${pos + 1}</span>` : ''}<img src="${sprite(r.dex)}" alt=""><b>${esc(r.nick || species(r.dex).n)}</b><span class="ws-tags">${typesOf(r.dex).map(typeTag).join('')}</span><span class="ws-avg">média ${avgOf(r.stats)}</span></button>`;
        }).join('')}</div>
      </section>
      <aside class="ws-team-side">
        <div class="ws-rivals"><span class="ws-rivals-lbl">${esc(stage.name)}</span><span class="ws-tags">${foeTypes.map(typeTag).join('')}</span><span class="ws-rivals-n">${stage.foes.length} Pokémon · força ${stage.foes.reduce((m, f) => Math.max(m, f.level), 0)}</span></div>
        <div class="ws-sec-head"><h4>Seu time</h4><span>${chosen.length}/3 · na ordem em que entram</span></div>
        ${chosen.map((r, i) => {
          const slots = slotsFor(r), types = typesOf(r.dex);
          return `<div class="ws-member"><div class="ws-member-head"><span class="ws-order">${i + 1}</span><img src="${sprite(r.dex)}" alt=""><b>${esc(r.nick || species(r.dex).n)}</b><span class="ws-tags">${types.map(typeTag).join('')}</span></div>${['Fraco', 'Médio', 'Forte'].map((label, s) => `<div class="ws-slotrow"><span class="ws-slot-lbl">${label}${RULES.cost[s] ? ` · ${RULES.cost[s]} ${ico.bolt}` : ''}</span>${types.length > 1
            ? `<select data-member="${esc(r.id)}" data-slot="${s}" aria-label="Golpe ${label.toLowerCase()}">${types.map(t => `<option value="${t}" ${slots[s] === t ? 'selected' : ''}>${TYPES[t].moves[s]} (${TYPES[t].name})</option>`).join('')}</select>`
            : `<span class="ws-slot-move">${TYPES[types[0]].moves[s]} ${typeTag(types[0])}</span>`}</div>`).join('')}</div>`;
        }).join('')}
        ${errMsg ? `<p class="ws-err">${esc(errMsg)}</p>` : ''}
        <button type="button" class="ws-btn ws-primary ws-sticky" data-go="fight">${ico.swords} Lutar</button>
      </aside>
    </div>`);
    body.scrollTop = keep;
    bindStarterPanel(() => renderTeam(city, stageNo));
    body.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.id, pos = prefs.team.indexOf(id);
      if (pos >= 0) { if (prefs.team.length > 1) prefs.team.splice(pos, 1); }
      else if (prefs.team.length < 3) prefs.team.push(id);
      writePrefs();
      renderTeam(city, stageNo);
    }));
    body.querySelectorAll('select[data-member]').forEach(sel => sel.addEventListener('change', () => {
      const item = all.find(r => r.id === sel.dataset.member), slots = slotsFor(item);
      slots[Number(sel.dataset.slot)] = sel.value;
      prefs.slots[item.id] = slots;
      writePrefs();
    }));
    body.querySelector('[data-go="fight"]').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      const team = prefs.team.map(id => ({ id, slots: slotsFor(all.find(r => r.id === id)) }));
      try {
        const view = await rpc('solo_start', { p_city: city, p_stage: stageNo, p_team: team });
        if (root) showBattle(view);
      } catch (err) { if (root) renderTeam(city, stageNo, err.message); }
    });
  }

  // ── Luta: quem decide é o servidor (solo_turn); aqui só animamos os eventos que ele devolve ──
  const clone = o => JSON.parse(JSON.stringify(o));
  function showBattle(view) {
    const stage = stagesOf(view.city).find(s => s.stage === view.stage) || { name: 'Luta', kind: 'trail' };
    let cur = clone(view), busy = false;
    const moveName = (t, s) => ((cur.moves && cur.moves[t]) || (TYPES[t] && TYPES[t].moves) || [])[s] || '';
    const typesArr = f => String(f.types || 'n').split('');
    screen(stage.name, `
      <div class="ws-battle">
        <div class="ws-battle-main">
          <div class="ws-stage">
            <div class="ws-side ws-f" data-side="f"></div>
            <div class="ws-side ws-p" data-side="p"></div>
          </div>
          <div class="ws-log" role="status">Escolha um golpe.</div>
        </div>
        <div class="ws-battle-side"><div class="ws-sec-head"><h4>Golpes</h4><span>energia: ● cheia · ○ vazia</span></div><div class="ws-moves"></div><div class="ws-switch"></div>
          <button type="button" class="ws-btn" data-go="giveup" style="margin-top:12px;width:100%">Desistir</button></div>
      </div>`);
    const mine = token;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const alive = () => mine === token && root;
    const sideEl = s => body.querySelector(`[data-side="${s}"]`);
    const act = s => (s === 'p' ? cur.team[cur.p] : cur.foes[cur.f]);
    const nameOf = (s, f) => esc(f.name || species(f.dex).n) + (s === 'f' ? ' rival' : '');
    function drawSide(s) {
      const f = act(s), list = s === 'p' ? cur.team : cur.foes, left = list.filter(x => x.hp > 0).length;
      const info = `<div class="ws-info"><b>${nameOf(s, f)}</b> ${typesArr(f).map(typeTag).join(' ')}<div class="ws-hp"><i style="width:${100 * f.hp / f.max}%" class="${f.hp / f.max < .3 ? 'ws-low' : ''}"></i></div><span class="ws-hptext">${f.hp}/${f.max}</span> <span class="ws-energy">${'●'.repeat(f.energy)}${'○'.repeat(Math.max(0, RULES.maxEnergy - f.energy))}</span> <span class="ws-avg" title="Pokémon de pé no time">×${left}</span>${f.g && !RULES.defendTwice ? ` <span class="ws-avg" title="Defendeu na rodada passada: não pode defender agora">${ico.shield}</span>` : ''}</div>`;
      const img = `<img src="${sprite(f.dex)}" alt="${nameOf(s, f)}">`;
      sideEl(s).innerHTML = s === 'p' ? img + info : info + img;
    }
    function setHp(s, f, hp) {
      f.hp = hp;
      const bar = sideEl(s).querySelector('.ws-hp i');
      if (!bar) return;
      bar.style.width = `${100 * hp / f.max}%`;
      bar.classList.toggle('ws-low', hp / f.max < .3);
      sideEl(s).querySelector('.ws-hptext').textContent = `${hp}/${f.max}`;
    }
    function drawMoves(locked) {
      const me = act('p'), foe = act('f');
      const box = body.querySelector('.ws-moves');
      box.innerHTML = [0, 1, 2].map(s => {
        const t = me.slots[s], m = multiplier(t, typesArr(foe));
        return `<button type="button" class="ws-btn" data-slot="${s}" ${locked || me.energy < RULES.cost[s] ? 'disabled' : ''} style="border-left:4px solid ${TYPES[t].color}">${esc(moveName(t, s))}<small><span class="${m > 1 ? 'ws-good' : m < 1 ? 'ws-bad' : ''}">${m > 1 ? '▲ vantagem' : m < 1 ? '▼ pouco efeito' : TYPES[t].name}</span><span>${RULES.cost[s] ? `${RULES.cost[s]} ${ico.bolt}` : 'livre'}</span></small></button>`;
      }).join('') + (() => {
        const tired = me.g && !RULES.defendTwice; // defendeu na rodada passada: não pode repetir
        return `<button type="button" class="ws-btn" data-defend="1" ${locked || tired ? 'disabled' : ''} ${tired ? 'title="Você se defendeu na rodada passada"' : ''}>${ico.shield} Defender<small><span>${tired ? 'só na próxima rodada' : `segura ${Math.round(100 - RULES.defend * 100)}%`}</span><span>+${RULES.defendEnergy} ${ico.bolt}</span></small></button>`;
      })();
      box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => turn(b.dataset.defend ? { type: 'defend' } : { type: 'move', slot: Number(b.dataset.slot) })));
      const sw = body.querySelector('.ws-switch');
      const others = cur.team.map((f, i) => ({ f, i })).filter(x => x.i !== cur.p && x.f.hp > 0);
      sw.innerHTML = others.length ? `<span class="ws-avg" style="width:100%">Trocar (o rival ataca quem entra):</span>${others.map(x => `<button type="button" class="ws-btn" data-switch="${x.i}" ${locked ? 'disabled' : ''}><img src="${sprite(x.f.dex)}" alt="">${esc(x.f.name)} ${x.f.hp}/${x.f.max}</button>`).join('')}` : '';
      sw.querySelectorAll('[data-switch]').forEach(b => b.addEventListener('click', () => turn({ type: 'switch', index: Number(b.dataset.switch) })));
    }
    async function turn(action) {
      if (busy) return;
      busy = true;
      drawMoves(true);
      const log = body.querySelector('.ws-log');
      let res;
      try { res = await rpc('solo_turn', { p_session: cur.session_id, p_action: action }); }
      catch (e) { busy = false; if (alive()) { log.textContent = e.message; drawMoves(false); } return; }
      if (!alive()) return;
      for (const ev of res.events || []) {
        if (!alive()) return;
        if (ev.kind === 'defend') {
          sideEl(ev.side).classList.add('ws-shield');
          log.textContent = `${ev.side === 'p' ? 'Você' : 'O rival'} se defende.`;
          await wait(450);
        } else if (ev.kind === 'switch' || ev.kind === 'enter') {
          cur[ev.side] = ev.index;
          drawSide(ev.side);
          log.innerHTML = `<b>${nameOf(ev.side, act(ev.side))}</b> entra na luta.`;
          await wait(600);
        } else if (ev.kind === 'move') {
          const other = ev.side === 'p' ? 'f' : 'p', attacker = act(ev.side), f = act(other);
          log.innerHTML = `<b>${nameOf(ev.side, attacker)}</b>: ${esc(ev.name || moveName(ev.type, ev.slot))}!`;
          const img = sideEl(ev.side).querySelector('img');
          img.classList.add(`ws-lunge-${ev.side}`);
          await wait(260);
          if (!alive()) return;
          const victim = sideEl(other).querySelector('img');
          victim.classList.add('ws-shake');
          sideEl(other).insertAdjacentHTML('beforeend', `<span class="ws-float">-${ev.dmg}</span>`);
          setHp(other, f, ev.hp);
          const extra = [ev.crit ? 'Golpe crítico!' : '', ev.mult > 1 ? 'Vantagem de tipo!' : ev.mult < 1 ? 'Pouco efeito.' : '', ev.guarded ? `O escudo segurou ${Math.round(100 - RULES.defend * 100)}%.` : ''].filter(Boolean).join(' ');
          if (extra) log.insertAdjacentHTML('beforeend', `<br>${extra}`);
          await wait(520);
          if (!alive()) return;
          img.classList.remove(`ws-lunge-${ev.side}`);
          victim.classList.remove('ws-shake');
          if (ev.fainted) { victim.classList.add('ws-faint'); log.innerHTML = `<b>${nameOf(other, f)}</b> desmaiou.`; await wait(750); }
        } else if (ev.kind === 'heal') {
          setHp(ev.side, act(ev.side), ev.hp);
          log.innerHTML = `<b>${nameOf(ev.side, act(ev.side))}</b> recuperou ${ev.amount} de vida.`;
          await wait(550);
        } else if (ev.kind === 'timeout') {
          log.textContent = 'O tempo da luta acabou.';
          await wait(700);
        }
      }
      if (!alive()) return;
      cur = clone(res);
      if (res.status === 'done') { await wait(350); if (alive()) finish(res, stage); return; }
      for (const s of ['p', 'f']) { sideEl(s).classList.remove('ws-shield'); drawSide(s); }
      log.textContent = 'Sua vez.';
      busy = false;
      drawMoves(false);
    }
    body.querySelector('[data-go="giveup"]').addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      let res = null;
      try { res = await rpc('solo_forfeit', { p_session: cur.session_id }); } catch (e) { }
      if (alive()) finish({ result: (res && res.result) || { winner: 'f' }, city: cur.city, stage: cur.stage }, stage);
    });
    drawSide('p'); drawSide('f'); drawMoves(false);
  }

  async function finish(res, stage) {
    const r = res.result || { winner: res.winner };
    const won = r.winner === 'p', city = res.city;
    if (r.balls && api() && typeof api().setBalls === 'function') api().setBalls(r.balls);
    const prize = r.first && rewardText(r.reward);
    // 29/12/2026: XP para cada Pokémon da mochila que lutou (vitória 30, derrota lutada 10)
    const xpList = Array.isArray(r.xp) ? r.xp : [];
    if (xpList.length && api() && typeof api().setXp === 'function') api().setXp(xpList);
    const xpHtml = xpList.length ? `<div class="ws-xp">${xpList.map(x => {
      const sp = x.id === 'starter' ? species(x.dex) : (api().species().find(m => m.s === x.slug) || { n: x.slug });
      const ready = x.need && x.xp >= x.need;
      return `<div class="ws-xp-row"><span>${esc(sp.n)}</span><b>+${Number(x.gained) || 0} XP</b><small>${x.need ? (ready ? (x.id === 'starter' ? 'pronto para evoluir: escolha o time e toque em Evoluir' : 'pronto para evoluir na mochila!') : `${x.xp}/${x.need} para evoluir`) : `${x.xp} XP`}</small></div>`;
    }).join('')}</div>` : '';
    screen(won ? 'Vitória' : 'Derrota', `<div class="ws-result">
      <h4>${won ? (r.champion ? 'Campeão de Kanto!' : r.badge ? 'Ginásio vencido!' : 'Você venceu!') : 'Não foi dessa vez'}</h4>
      ${won && r.badge ? `${badgeSvg(r.badge)}<p><b>Insígnia de ${esc(CITIES[r.badge - 1].name)}</b> conquistada. Seu inicial ficou mais forte (+2 em tudo).</p>` : ''}
      ${prize ? `<p class="ws-reward" style="font-size:14px;justify-content:center">${ico.gift} ${esc(prize)} na sua conta</p>` : ''}
      ${xpHtml}
      <p class="ws-note">${won ? (r.badge && r.badge < 8 ? `${esc(CITIES[r.badge].name)} está aberta no mapa.` : r.badge === 8 ? 'A Liga de Kanto está aberta no mapa.' : stage.kind === 'trail' && r.first ? 'O próximo combate está liberado.' : '') : 'Dicas: veja o tipo dos rivais e leve quem tem vantagem. Quando o rival tem 3 de energia, o forte dele ameaça: defender na hora certa segura 60% do dano. Quem acabou de se defender não pode repetir — é a hora do seu forte. Pokémon com média maior, capturados e treinados no minigame, batem mais forte.'}</p>
      <button type="button" class="ws-btn ws-primary" data-go="next">${won ? 'Continuar' : 'Mudar o time e tentar de novo'}</button></div>`);
    const btn = body.querySelector('[data-go="next"]');
    btn.disabled = true;
    await reload();
    if (!root || !st) return;
    btn.disabled = false;
    btn.addEventListener('click', () => {
      if (!won) return showTeam(city, res.stage);
      if (r.badge && r.badge < 8) return showMap();
      showTrail(city);
    });
  }

  window.wsSolo = { enabled, open, close, logic: LOGIC };
})();
