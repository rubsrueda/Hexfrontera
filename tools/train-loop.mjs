#!/usr/bin/env node
/** tools/train-loop.mjs — Bucle de aprendizaje de Federati (28-12-2026).
 * Como ajedrez/Go: auto-juego + imitación del ganador + puerta de calidad.
 *
 * 1. Determinismo: misma semilla dos veces debe dar el mismo hash final.
 *    Si no, aborta: sin determinismo no hay aprendizaje fiable.
 * 2. Agente parametrizado por pesos (política lineal sobre rasgos de la
 *    acción legal). Juega contra la IA interna y contra el campeón vigente,
 *    asientos intercambiados.
 * 3. Imitación: de cada partida se aprende del ganador —los rasgos de las
 *    acciones que eligió suben de peso; los del perdedor bajan—.
 * 4. Evolución: mutaciones del campeón compiten; solo sustituye al campeón
 *    quien lo vence en la puerta (seat-swap, N partidas). Nunca se publica
 *    una versión peor.
 *
 * Uso: node tools/train-loop.mjs [--generations=20] [--games=40] [--seeds=100]
 *      node tools/train-loop.mjs --human   (suma las partidas humanas)
 * Salida: ai_weights.json (solo si la puerta se supera) + informe por consola.
 *
 * --human: lee de Supabase (tabla hf_learn_rows, ver
 * supabase/hf_learn_rows.sql) las decisiones humanas de partidas terminadas
 * e imita al ganador con más peso que el auto-juego. Necesita la clave
 * service_role en la variable de entorno SUPABASE_SERVICE_ROLE_KEY (nunca
 * en el repo); SUPABASE_URL opcional. Sin clave o sin tabla, avisa y sigue
 * solo con auto-juego. --human-file=filas.json lee filas exportadas (pruebas).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const h = args.find(a => a.startsWith('--' + n + '=')); return h ? Number(h.split('=')[1]) : d; };
const GENERATIONS = opt('generations', 20);
const GATE_GAMES = opt('games', 40);
const SEED0 = opt('seeds', 1000);
const MAX_TURNS = opt('turns', 60);
const RADIUS = opt('radius', 12);
const HUMAN = args.includes('--human') || args.some(a => a.startsWith('--human-file='));
const HUMAN_LR = opt('human-lr', 10);   // imitación humana: 5x el auto-juego (2)
const NIGHTLY = args.includes('--nightly'); // CI nocturno: sin filas humanas nuevas no entrena

/* Motor headless, mismo patrón que tools/ai-benchmark.mjs */
const quiet = { log(){}, warn(){}, error: console.error };
const sandbox = { console: quiet, HF: {}, Date, Math, JSON, Map, Set, Array, Object,
  String, Number, Boolean, Error, Int8Array, Int16Array, Int32Array,
  Uint8Array, Float32Array, performance: { now: () => Date.now() },
  setTimeout, clearTimeout, crypto: globalThis.crypto };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['util.js','config.js','data.js','names.js','mapgen.js',
  'engine.js','inflation.js','diplomacy.js','diplomacy_ai.js','progress.js',
  'ai.js','ai-learning.js','agent-api.js']) {
  const p = path.join(ROOT, 'js', f);
  if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: f });
}
const HF = sandbox.HF;
HF.updateFog = () => {}; HF.recordTimeline = () => {};

/* RNG propio sembrado: el entrenamiento también debe ser reproducible */
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

/* Rasgos de una acción legal: lo que la política aprende a valorar */
const FEATURES = ['attackCity','attackUnit','expand','advance','garrison',
  'recruit','buildTown','buildCity','fuse','retreat','endTurn',
  // Economía (esencia del juego): banca, deuda, poda y escasez
  'bankSellWood','bankSellFood','bankBuyWood','bankBuyFood','loan','chop',
  // Contexto de fase
  'earlyExpand','lateAttack','earlyEconomy'];
function features(obs, a) {
  const f = Object.fromEntries(FEATURES.map(k => [k, 0]));
  if (a.type === 'endTurn') f.endTurn = 1;
  else if (a.type === 'recruit') f.recruit = 1;
  else if (a.type === 'build') f[a.buildingName === 'ciudad' ? 'buildCity' : 'buildTown'] = 1;
  else if (a.type === 'bank') { f[a.target === 'wood' ? 'bankBuyWood' : 'bankBuyFood'] = 1; if (obs.turn <= 10) f.earlyEconomy = 1; }
  else if (a.type === 'bankTrade') {
    if (a.give === 'wood') f.bankSellWood = 1;
    else if (a.give === 'food') f.bankSellFood = 1;
    else if (a.get === 'wood') f.bankBuyWood = 1;
    else if (a.get === 'food') f.bankBuyFood = 1;
    if (obs.turn <= 10) f.earlyEconomy = 1;
  }
  else if (a.type === 'capitalLoan') { f.loan = 1; if (obs.turn <= 10) f.earlyEconomy = 1; }
  else if (a.type === 'unit') {
    const dest = obs.byI ? (obs.byI[a.to] || {}) : ((obs.cells || []).find(c => c.i === a.to) || {});
    if (a.kind === 'fuse') f.fuse = 1;
    else if (a.kind === 'chop') { f.chop = 1; if (obs.turn <= 10) f.earlyEconomy = 1; }
    else if (a.kind === 'atk' || a.kind === 'fire' || a.kind === 'raid') {
      if (dest.building === 'ciudad' || dest.building === 'pueblo') f.attackCity = 1;
      else f.attackUnit = 1;
      if (obs.turn > 15) f.lateAttack = 1;
    }
    else if (dest.owner == null || dest.owner < 0) { f.expand = 1; if (obs.turn <= 10) f.earlyExpand = 1; }
    else if (dest.owner === obs.seat && (dest.building === 'ciudad' || dest.building === 'pueblo')) f.garrison = 1;
    else f.advance = 1;
  }
  return f;
}
const score = (w, f) => FEATURES.reduce((s, k) => s + (w[k]||0) * (f[k]||0), 0);

function playTurn(g, seat, w, record) {
  // Enumerar una vez y aplicar en orden de puntuación, re-enumerando pocas
  // veces: legalActions completo por acción es el cuello de botella.
  for (let round = 0; round < 6 && !g.over && g.cur === seat; round++) {
    const byI = {}; for (const c of g.cells) if (c) byI[c.i] = { i: c.i, owner: c.o,
      building: [null,'arbol','camino','campamento','pueblo','ciudad','bastion'][c.b] || null };
    const obs = { seat, byI, turn: g.turn };
    const legal = HF.legalActions(g, seat);
    // Acciones de banca en ambas direcciones (legalActions solo enumera compra):
    const cap = g.cells.find(c => c && c.o === seat && c.cap && c.b === HF.B.CIUDAD);
    if (cap && HF.bankTrade) {
      const f0 = g.f[seat];
      for (const give of ['wood','food']) {
        const q = HF.bankQuote && HF.bankQuote(g, f0, give);
        // Vender solo si el ratio es favorable (escasez) y hay stock
        if (q && q.rate >= 3 && (f0[give] || 0) >= 10)
          legal.push({ type: 'bankTrade', cell: cap.i, give, get: 'gold', qty: 10 });
      }
    }
    const scored = legal
      .filter(a => !a.willFail && a.type !== 'treatyPropose' && a.type !== 'loanRequest')
      .map(a => ({ a, f: features(obs, a) }))
      .map(x => ({ ...x, sc: score(w, x.f) }))
      .sort((x, y) => y.sc - x.sc);
    let applied = 0;
    for (const { a, f, sc } of scored) {
      if (a.type === 'endTurn' || sc <= 0 || applied >= 25) break;
      const r = a.type === 'bankTrade' ? HF.bankTrade(g, a.cell, a.give, a.get, a.qty)
              : a.type === 'bank' ? HF.bankTrade(g, a.cell, 'gold', a.target, a.qty)
              : HF.applyAction(g, a);
      if (r && r.ok) { applied++; if (record) record.push(f); }
      if (g.over) break;
    }
    if (!applied) break;
  }
}

function newGame(seed) {
  const facs = [0, 1].map(k => { const t = HF.defaultTribe(); t.name = 'IA' + k; t.human = false; return t; });
  const g = HF.newGame({ R: RADIUS, seed, biome: 'plains', fog: 'NONE',
    difficulty: 'normal', factions: facs, mode: 'skirmish',
    goal: { type: 'conquer' }, startRes: { gold: 250, food: 250, wood: 250 } });
  g.noReplay = true; g.replayLog = null; g.isReplay = true;
  return g;
}
function hashState(g) {
  let h = 2166136261;
  for (const c of g.cells) { if (!c) continue;
    h = Math.imul(h ^ (c.o + 2), 16777619);
    if (c.u) h = Math.imul(h ^ (c.u.owner * 31 + c.u.hp), 16777619);
    if (c.b) h = Math.imul(h ^ c.b, 16777619);
  }
  return (h >>> 0).toString(16);
}
function positionScore(g, seat) {
  const f = g.f[seat] || {}; let terr=0,cities=0,towns=0,units=0;
  for (const c of g.cells) { if (!c) continue;
    if (c.u && c.u.owner===seat) units++;
    if (c.o!==seat) continue; terr++;
    if (c.b===HF.B.CIUDAD) cities++; else if (c.b===HF.B.PUEBLO) towns++; }
  const inc = (HF.income && HF.income(g,f,null)) || {};
  return terr*2 + cities*25 + towns*10 + units*3 +
    ((f.gold||0)+(f.food||0)+(f.wood||0))/50 + ((inc.gold||0)+(inc.food||0))/10;
}
/* Partida: aprendiz (pesos w) en seat contra IA interna o contra pesos rivales */
function play(seed, w, seat, rivalW, record, recordRival) {
  const g = newGame(seed);
  HF.startTurn(g, g.f[0]);
  let guard = 0;
  while (!g.over && g.turn <= MAX_TURNS && guard++ < 500) {
    for (let s = 0; s < 2 && !g.over; s++) {
      if (!g.f[s].alive) continue;
      g.cur = s;
      if (s === seat) playTurn(g, s, w, record);
      else if (rivalW) playTurn(g, s, rivalW, recordRival || null);
      else HF.aiPlay(g, s);
      HF.checkEnd(g);
    }
    if (!g.over) HF.endTurn(g, () => {});
  }
  let winner = g.over && g.over.winner != null ? g.over.winner : -1;
  if (winner === -1 && g.over && !g.f[0].alive && g.f[1].alive) winner = 1;
  if (winner === -1 && g.over && !g.f[1].alive && g.f[0].alive) winner = 0;
  const pos = [0,1].map(positionScore.bind(null, g));
  return { winner, hash: hashState(g), turns: g.turn, pos };
}

/* 1. Puerta de determinismo */
const d1 = play(SEED0, champion0(), 0, null), d2 = play(SEED0, champion0(), 0, null);
if (d1.hash !== d2.hash) {
  console.error(`[train] NO determinista: semilla ${SEED0} da ${d1.hash} y ${d2.hash}. ` +
    'Arregla la fuente de varianza antes de entrenar.');
  process.exit(2);
}
console.log('[train] determinismo OK', d1.hash);

function champion0() {
  return { attackCity: 100, attackUnit: 60, expand: 30, advance: 20,
    garrison: 50, recruit: 25, buildTown: 35, buildCity: 45, fuse: 5,
    retreat: -10, endTurn: 0, bankSellWood: 40, bankSellFood: 30,
    bankBuyWood: 20, bankBuyFood: 15, loan: 25, chop: 35,
    earlyExpand: 20, lateAttack: 20, earlyEconomy: 15 };
}
function evaluate(w, rivalW, games, seed0) {
  let wins = 0, draws = 0, losses = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % 2, r = play(seed0 + i, w, seat, rivalW);
    if (r.winner === seat) wins++; else if (r.winner === -1) draws++; else losses++;
  }
  return { wins, draws, losses, points: wins + draws / 2 };
}


/* 2b. Partidas humanas (hf_learn_rows): imitación del ganador.
 * Cada fila es una decisión registrada en vivo con su economía y won.
 * Se agrupa por partida y resultado para que una partida larga no pese
 * más que una corta: se promedia el vector de rasgos por grupo. */
function rowFeatures(r) {
  const f = Object.fromEntries(FEATURES.map(k => [k, 0]));
  const d = r.detail || {}, eco = r.eco || {}, turn = r.turn || 1;
  if (r.kind === 'recruit') f.recruit = 1;
  else if (r.kind === 'build') f[d.building === 5 ? 'buildCity' : 'buildTown'] = 1; // HF.B.CIUDAD=5
  else if (r.kind === 'loan') { f.loan = 1; if (turn <= 10) f.earlyEconomy = 1; }
  // Pedir un préstamo diplomático es la misma decisión económica que el
  // préstamo de la banca: endeudarse para seguir jugando.
  else if (r.kind === 'diplomacy' && d.op === 'requestLoan') { f.loan = 1; if (turn <= 10) f.earlyEconomy = 1; }
  else if (r.kind === 'bank') {
    if (d.give === 'wood') f.bankSellWood = 1;
    else if (d.give === 'food') f.bankSellFood = 1;
    else if ((d.get || d.target) === 'wood') f.bankBuyWood = 1;
    else if ((d.get || d.target) === 'food') f.bankBuyFood = 1;
    if (turn <= 10) f.earlyEconomy = 1;
  } else if (r.kind === 'unit') {
    const mk = d.moveKind;
    if (mk === 'chop') { f.chop = 1; if (turn <= 10) f.earlyEconomy = 1; }
    else if (mk === 'fuse') f.fuse = 1;
    else if (mk === 'atk' || mk === 'shoot' || mk === 'siege' || mk === 'raid') {
      f.attackUnit = 1; if (turn > 15) f.lateAttack = 1;
    } else if (turn <= 10) { f.expand = 1; f.earlyExpand = 1; }
    else f.advance = 1;
  }
  // Contexto económico: vender con ratio alto es la jugada de escasez.
  if ((eco.bankWoodRate || 0) >= 3 && r.kind === 'bank' && d.give === 'wood') f.bankSellWood = 1.5;
  if ((eco.bankFoodRate || 0) >= 3 && r.kind === 'bank' && d.give === 'food') f.bankSellFood = 1.5;
  return f;
}

async function loadHumanRows() {
  const fileArg = args.find(a => a.startsWith('--human-file='));
  if (fileArg) {
    try {
      const rows = JSON.parse(fs.readFileSync(fileArg.split('=')[1], 'utf8'));
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      console.error('[train] --human-file ilegible:', e.message);
      return null;
    }
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('[train] --human sin SUPABASE_SERVICE_ROLE_KEY en el entorno: ' +
      'no puedo leer hf_learn_rows. Sigo solo con auto-juego.');
    return null;
  }
  const base = (process.env.SUPABASE_URL || 'https://wwafeitljxnlvmjtwsjz.supabase.co').replace(/\/$/, '');
  const url = base + '/rest/v1/hf_learn_rows?human=eq.true&won=not.is.null' +
    '&select=id,created_at,game_id,turn,seat,kind,detail,eco,won&order=id.asc&limit=50000';
  try {
    const res = await fetch(url, { headers: { apikey: key, Authorization: 'Bearer ' + key } });
    if (!res.ok) {
      console.error(`[train] --human: Supabase respondió ${res.status} al leer hf_learn_rows` +
        (res.status === 404 ? ' (¿falta aplicar supabase/hf_learn_rows.sql?)' : '') +
        '. Sigo solo con auto-juego.');
      return null;
    }
    return await res.json();
  } catch (e) {
    console.error('[train] --human: error de red leyendo hf_learn_rows:', e.message,
      'Sigo solo con auto-juego.');
    return null;
  }
}

// Devuelve grupos {avg, sign, n}: rasgos medios de cada partida humana
// ganada (sign +1, imitar) o perdida (sign -1, alejarse).
function humanGroups(rows) {
  const groups = new Map();
  for (const r of rows || []) {
    if (r.won !== true && r.won !== false) continue;
    const id = (r.game_id || r.game || '?') + '|' + (r.won ? 'W' : 'L');
    if (!groups.has(id)) groups.set(id, { sum: Object.fromEntries(FEATURES.map(k => [k, 0])), n: 0, sign: r.won ? 1 : -1 });
    const g = groups.get(id), f = rowFeatures(r);
    for (const k of FEATURES) g.sum[k] += f[k] || 0;
    g.n++;
  }
  return [...groups.values()].filter(g => g.n > 0)
    .map(g => ({ avg: Object.fromEntries(FEATURES.map(k => [k, g.sum[k] / g.n])), sign: g.sign, n: g.n }));
}

/* Marca de agua: no re-entrenar sobre las mismas filas cada noche.
 * ai_learn_state.json guarda el último id procesado; solo se actualiza
 * cuando se procesaron filas nuevas. */
const statePath = path.join(ROOT, 'ai_learn_state.json');
let learnState = { lastId: 0, lastCreatedAt: null, totalRows: 0, totalGroups: 0, updatedAt: null };
if (fs.existsSync(statePath)) { try { learnState = { ...learnState, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch {} }

let human = [];
if (HUMAN) {
  const allRows = await loadHumanRows();
  if (!allRows && NIGHTLY) {
    console.log('[train] nocturno: sin acceso a hf_learn_rows (¿falta el secret SUPABASE_SERVICE_ROLE_KEY?). No entreno; esto no es un fallo.');
    process.exit(0);
  }
  if (allRows) {
    const rows = allRows.filter(r => r.id == null || Number(r.id) > (learnState.lastId || 0));
    human = humanGroups(rows);
    const wins = human.filter(g => g.sign > 0).length;
    console.log(`[train] partidas humanas: ${rows.length} filas nuevas (${allRows.length} en total, marca de agua id>${learnState.lastId || 0}), ${human.length} grupos ` +
      `(${wins} ganadas a imitar, ${human.length - wins} perdidas a evitar), peso x${HUMAN_LR}`);
    if (!rows.length) {
      console.log('[train] sin filas humanas nuevas desde la marca de agua: nada que aprender esta noche.');
      if (NIGHTLY) process.exit(0);
    } else {
      const maxId = Math.max(learnState.lastId || 0, ...rows.map(r => Number(r.id) || 0));
      const lastRow = rows[rows.length - 1];
      learnState = { lastId: maxId, lastCreatedAt: lastRow.created_at || learnState.lastCreatedAt,
        totalRows: (learnState.totalRows || 0) + rows.length,
        totalGroups: (learnState.totalGroups || 0) + human.length,
        updatedAt: new Date().toISOString() };
      fs.writeFileSync(statePath, JSON.stringify(learnState, null, 2) + '\n');
      console.log(`[train] marca de agua actualizada: id<=${maxId} procesado (${learnState.totalRows} filas acumuladas).`);
    }
  }
}

/* 2-4. Generaciones: imitación del ganador + mutación + puerta */
let champion = champion0();
const weightsPath = path.join(ROOT, 'ai_weights.json');
if (fs.existsSync(weightsPath)) {
  try { champion = { ...champion, ...JSON.parse(fs.readFileSync(weightsPath, 'utf8')).weights }; } catch {}
}
const rand = rng(SEED0);
for (let gen = 1; gen <= GENERATIONS; gen++) {
  // Imitación: jugar contra la IA interna registrando acciones; si el
  // aprendiz gana, reforzar sus rasgos; si pierde, reforzar lo contrario
  // de lo que hizo (aprender del contrincante que ganó).
  const candidate = { ...champion };
  // Aprendiz contra aprendiz (mutante), registrando AMBOS: gane quien gane,
  // sus acciones se refuerzan. Empate: refuerza proporcional al que va
  // por delante en posición (territorio/ciudades/economía).
  for (let i = 0; i < opt('train', 10); i++) {
    const seat = i % 2, recA = [], recB = [];
    const rival = { ...champion };
    for (const k of FEATURES) rival[k] = (rival[k]||0) + (rand() - 0.5) * 10;
    const r = play(SEED0 + gen * 100 + i, champion, seat, rival, recA, recB);
    let wA, wB;
    if (r.winner === seat) { wA = 1; wB = -1; }
    else if (r.winner === 1 - seat) { wA = -1; wB = 1; }
    else {
      const diff = (r.pos[seat] - r.pos[1 - seat]);
      const scale = Math.max(-1, Math.min(1, diff / 100));
      wA = scale; wB = -scale;
    }
    const apply = (rec, sign) => {
      if (!sign || !rec.length) return;
      const avg = Object.fromEntries(FEATURES.map(k => [k, 0]));
      for (const f of rec) for (const k of FEATURES) avg[k] += (f[k]||0) / rec.length;
      for (const k of FEATURES) candidate[k] = (candidate[k]||0) + sign * avg[k] * 2;
    };
    apply(recA, wA); apply(recB, wB);
  }
  // Imitación humana: el ganador humano manda más que el auto-juego.
  for (const g of human) {
    for (const k of FEATURES) candidate[k] = (candidate[k]||0) + g.sign * g.avg[k] * HUMAN_LR;
  }
  // Mutación pequeña para explorar patrones nuevos
  for (const k of FEATURES) candidate[k] = (candidate[k]||0) + (rand() - 0.5) * 4;
  // Puerta: candidato contra campeón, asientos intercambiados
  const gate = evaluate(candidate, champion, GATE_GAMES, SEED0 + 50000 + gen * 1000);
  const pass = gate.points > GATE_GAMES / 2;
  console.log(`[train] gen ${gen}: puerta ${gate.wins}V ${gate.draws}E ${gate.losses}D ` +
    `(${gate.points}/${GATE_GAMES}) ${pass ? 'SUPERADA, nuevo campeón' : 'no supera, se descarta'}`);
  if (pass) {
    champion = candidate;
    fs.writeFileSync(weightsPath, JSON.stringify(
      { model: 'policy-weights-v2', generation: gen, gate, weights: champion }, null, 2));
  }
}
console.log('[train] campeón final:', JSON.stringify(champion));
console.log('[train] resumen: ' + (human.length ? human.length + ' grupos humanos imitados' : 'sin imitación humana') + '; pesos en ai_weights.json solo cambian si la puerta se supera.');
