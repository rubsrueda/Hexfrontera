#!/usr/bin/env node
/** tools/problems-generate.mjs — La IA crea la base de problemas (fase 3.2).
 *
 * Genera posiciones jugando IA contra IA, propone objetivos según el estado
 * (capital, ciudad, sobrevivir, deuda, ganar) y las MIDE jugándolas con un
 * conjunto de solucionadores: IA interna y agente de cierre (con ruido).
 * Descarta basura: lo que el conjunto resuelve siempre (trivial) y lo que
 * nunca resuelve (imposible/roto para la IA). Guarda solo la banda
 * resoluble a veces, con dificultad según tasa de resolución y turnos.
 *
 * Uso: node tools/problems-generate.mjs [--target=12] [--seeds=400] [--trials=10]
 * Salida: js/problems-base.js + resultados/problemas-base.json
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const h = args.find(a => a.startsWith('--' + n + '=')); return h ? Number(h.split('=')[1]) : d; };
const TARGET = opt('target', 12);
const MAX_SEEDS = opt('seeds', 400);
const TRIALS = opt('trials', 10);
const DEBUG = args.includes('--debug');

const quiet = { log() {}, warn() {}, error: console.error };
const sandbox = { console: quiet, HF: {}, Date, Math, JSON, Map, Set, Array, Object,
  String, Number, Boolean, Error, Int8Array, Int16Array, Int32Array, Uint8Array,
  Float32Array, performance: { now: () => Date.now() }, setTimeout, clearTimeout,
  Buffer, navigator: { language: 'es' }, localStorage: null,
  location: { protocol: 'https:', hostname: 'federati.org' },
  document: { addEventListener() {}, visibilityState: 'visible' } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['util.js', 'config.js', 'data.js', 'mapgen.js', 'engine.js',
  'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'agent-api.js',
  'progress.js', 'i18n.js', 'names.js', 'replay.js', 'problems.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), sandbox, { filename: f });
}
const HF = sandbox.HF;

function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

/* Agente de cierre (el de agent-play.html, v2): ataca ciudades/capital,
 * defiende, recluta cerca del frente y construye. Es el solucionador
 * fuerte; la IA interna es el débil. La banda entre ambos es la medida. */
function closingAgent(epsilon, rand, objective) {
  return {
    name: 'cierre-v2',
    chooseAction(obs, legal) {
      if (epsilon && rand() < epsilon) {
        const opts = legal.filter(a => a.type !== 'endTurn');
        if (opts.length) return opts[Math.floor(rand() * opts.length)];
      }
      const byI = {}; obs.cells.forEach(c => { byI[c.i] = c; });
      const seat = obs.seat;
      let enemyCap = null; const myCities = [], enemyUnits = [];
      obs.cells.forEach(c => {
        if (objective && objective.cell != null && c.i === objective.cell) enemyCap = c;
        else if (!objective && c.capital && c.owner !== seat && c.owner >= 0) enemyCap = c;
        if (c.owner === seat && (c.building === 'ciudad' || c.building === 'pueblo')) myCities.push(c);
        if (c.unit && c.unit.owner !== seat) enemyUnits.push(c);
      });
      const dist = (a, b) => (!a || !b) ? 99 : (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
      const threatened = city => enemyUnits.some(e => dist(e, city) <= 3);
      let best = null, bestScore = -1e9;
      for (const a of legal) {
        let s = 0, to, from;
        if (a.type === 'unit') {
          to = byI[a.to]; from = byI[a.from]; if (!to) continue;
          if (a.kind === 'atk') {
            if (a.willFail) continue;
            s = 1000;
            if (to.capital) s += 5000;
            else if (to.building === 'ciudad') s += 2500;
            else if (to.building === 'pueblo' || to.building === 'bastion') s += 1200;
            if (to.unit) s += 300 + to.unit.tier * 100;
          } else if (a.kind === 'move') {
            s = 100;
            if (to.owner === -1) s += 60;
            if (to.owner !== seat && to.owner >= 0) s += 150;
            if (enemyCap) s += (30 - dist(to, enemyCap)) * 8;
            if (myCities.some(c => c.i === to.i && threatened(c) && !c.unit)) s += 900;
            if (from && from.building === 'ciudad' && threatened(from) && to.i !== from.i) s -= 800;
          } else if (a.kind === 'fuse') {
            s = enemyUnits.some(e => dist(e, to) <= 3) || (enemyCap && dist(to, enemyCap) <= 4) ? 950 : 250;
          } else if (a.kind === 'chop') s = 40;
          else s = 10;
        } else if (a.type === 'recruit') {
          to = byI[a.cell]; if (!to) continue;
          s = 500;
          if (obs.me.food < 40) s -= 350;
          if (obs.me.food < 15) s -= 400;
          if (a.unit === 'INF') s += 220;
          else if (a.unit === 'ARC') s += 100;
          else if (a.unit === 'CAB') s += 60;
          else if (a.unit === 'SIE') s += obs.turn > 15 ? 90 : -100;
          else s -= 200;
          if (a.tier > 1) s -= 150 * (a.tier - 1);
          if (enemyCap) s += (30 - dist(to, enemyCap)) * 4;
          if (myCities.some(c => threatened(c) && dist(to, c) <= 2)) s += 250;
        } else if (a.type === 'build') {
          const towns = myCities.filter(c => c.building === 'pueblo').length;
          s = a.buildingName === 'ciudad' ? 800 : a.buildingName === 'pueblo' ? (towns < 6 ? 780 : 550)
            : a.buildingName === 'bastion' ? 350 : a.buildingName === 'campamento' ? 300 : 50;
          if (objective && (objective.kind === 'capital' || objective.kind === 'city' || objective.kind === 'win')) s -= 350;
        } else if (a.type === 'bank') s = obs.me.food < 30 && a.target === 'food' ? 450 : -100;
        else if (a.type === 'capitalLoan') s = (obs.me.gold < 50 && obs.turn > 10) ? 200 : -100;
        else if (a.type === 'treatyRespond') s = a.response === 'reject' ? 400 : -400;
        else if (a.type === 'endTurn') s = 0;
        else s = -100;
        if (s > bestScore) { bestScore = s; best = a; }
      }
      return bestScore > 0 ? best : { type: 'endTurn' };
    }
  };
}

const tribe = { name: 'Kragor', color: '#3b82f6', crest: 'c01', human: true,
  alma_path: ['A1', 'A1.1', 'A1.1.1'], arma_path: ['B1', 'B1.1', 'B1.1.1'],
  victoria_path: ['C1', 'C1.3', 'C1.3.1'] };
const rival = { ...tribe, name: 'Rojos', color: '#ef4444', crest: 'c05', human: false };

/* Fase de banca del solucionador fuerte: préstamo y venta por escasez
 * antes de mover. Sin esto el agente de cierre no usa la esencia del
 * juego y todo objetivo de conquista sale imposible. */
function bankPhase(g, seat, objective) {
  seat = seat || 0;
  const f = g.f[seat];
  const cap = g.cells.find(c => c && c.o === seat && c.cap && c.b === HF.B.CIUDAD);
  if (!cap) return;
  // En un problema de deuda no se pide otro préstamo (ver js/problems.js).
  if (!(objective && objective.kind === 'debt') &&
      !(f.loan && f.loan.turns > 0) && f.gold < 90) HF.loan(g, cap.i);
  for (const give of ['wood', 'food']) {
    const q = HF.bankQuote && HF.bankQuote(g, f, give);
    if (q && q.rate >= 2.5 && f[give] > 20) HF.bankTrade(g, cap.i, give, 'gold', Math.min(40, f[give] - 10));
  }
  if (f.food < 45 && f.gold > 30) HF.bankTrade(g, cap.i, 'gold', 'food', Math.min(60, f.gold - 10));
}

function hybrid(epsilon, rand, objective) {
  const agent = closingAgent(epsilon, rand, objective);
  return (g, seat) => { bankPhase(g, seat, objective); HF.runAgent(g, seat, agent, 180); };
}
function playRound(g, solver, rivalPlay) {
  if (g.over) return;
  g.cur = 0;
  if (solver === 'internal') HF.aiPlay(g, 0);
  else if (typeof solver === 'function') solver(g, 0);
  else { bankPhase(g, 0, null); HF.runAgent(g, 0, solver, 180); }
  HF.checkEnd(g);
  if (!g.over) HF.endTurn(g, rivalPlay || HF.aiPlay);
}

/* Mide un problema: TRIALS intentos del conjunto de solucionadores.
 * Devuelve {solveRate, medianTurns, solved, trials} o null si no reconstruye. */
function measure(problem, trials) {
  trials = trials || TRIALS;
  let solved = 0; const turns = [];
  for (let t = 0; t < trials; t++) {
    let g;
    try { g = HF.problems.makeGame(problem); } catch (e) { return null; }
    // Variación entre intentos: flujo RNG y solucionador/ruido distintos.
    g.rs = (g.rs + Math.imul(t + 1, 2654435761)) >>> 0; g._rng = null;
    const solver = t % 5 === 0 ? 'internal'
      : hybrid([0, 0.08, 0.18, 0.3][t % 5 - 1], rng(t * 97 + 13), problem.objective);
    const deadline = g.goal.startTurn + g.goal.limit;
    let guard = 0;
    while (!g.over && g.turn <= deadline && guard++ < 40) playRound(g, solver);
    const res = HF.problemResult(g);
    if (res && res.solved) { solved++; turns.push(res.turnsUsed); }
  }
  turns.sort((a, b) => a - b);
  return {
    solveRate: solved / trials, solved, trials,
    medianTurns: turns.length ? turns[Math.floor(turns.length / 2)] : null
  };
}

function label(rate) { return rate >= 0.66 ? 'fácil' : rate >= 0.34 ? 'medio' : 'difícil'; }

const BIOMES = ['plains', 'forest', 'mountains', 'forest', 'plains'];
const TITLES = {
  capital: ['La capital a la vista', 'Golpe a la corona', 'La puerta de la capital', 'Corona o nada'],
  city: ['La ciudad señalada', 'Un bastión menos', 'La plaza fronteriza', 'Tomar la plaza', 'La ciudad del río', 'La plaza del norte', 'El último bastión'],
  survive: ['Aguantar la línea', 'Tres turnos de infierno', 'No caer', 'La última muralla'],
  debt: ['Salir del agujero', 'Deuda y territorio', 'Pagar y seguir', 'La losa'],
  win: ['Rematar la partida', 'El último empujón', 'Cerrar la frontera', 'Victoria cercana']
};
const want = { capital: 2, city: 7, survive: 2, debt: 3, win: 1 };
const got = { capital: 0, city: 0, survive: 0, debt: 0, win: 0 };
const problems = [];
let measured = 0, discarded = 0;

for (let seed = 1; seed <= MAX_SEEDS && problems.length < TARGET; seed++) {
  const biome = BIOMES[seed % BIOMES.length];
  const prefixTurns = 3 + (seed % 4) + (seed % 6 === 1 || seed % 6 === 4 ? 3 : 0) + (seed % 6 === 0 ? 4 : 0);
  const startRes = seed % 3 === 0 ? { gold: 140, food: 110, wood: 90 }
    : seed % 3 === 1 ? { gold: 100, food: 80, wood: 60 } : { gold: 70, food: 60, wood: 50 };
  const g = HF.newGame({ mode: 'skirmish', seed: seed * 7919 + 13, R: 8, biome, fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {}, startRes, factions: [tribe, rival] });
  // Algunos candidatos nacen endeudados: préstamo al principio, posición después.
  if (seed % 6 === 4 || seed % 4 === 0) {
    const cap = g.cells.find(c => c && c.cap && c.o === 0);
    if (cap) HF.loan(g, cap.i);
  }
  // Régimen del prefijo: posiciones con ventaja construida dan banda.
  // 0: jugador fuerte (conquista/ganar) · 1: rival fuerte (sobrevivir/deuda)
  // 2: equilibrado IA contra IA.
  const regime = seed % 6;
  const ownCap0 = g.cells.find(c => c && c.cap && c.o === 0);
  const rivalStrong = hybrid(0, rng(seed * 31), ownCap0 ? { cell: ownCap0.i } : null);
  for (let t = 0; t < prefixTurns && !g.over; t++) {
    if (regime === 0 || regime === 3) playRound(g, hybrid(0, rng(seed * 31 + t), null));
    else if (regime === 1 || regime === 4) playRound(g, () => {}, rivalStrong); // jugador pasivo: rival a las puertas
    else playRound(g, 'internal');
  }
  if (g.over || !g.f[0].alive || !g.f[1].alive) continue;

  const terr0 = HF.territory(g, 0), terr1 = HF.territory(g, 1);
  const myUnits = g.cells.filter(c => c && c.u && c.u.owner === 0);
  const distTo = cell => Math.min(...myUnits.map(u => HF.hexDist(u, cell)), 99);
  const rivalCap = g.cells.find(c => c && c.cap && c.o === 1);
  const rivalCities = g.cells.filter(c => c && c.o !== 0 && (c.b === HF.B.CIUDAD || c.b === HF.B.PUEBLO) && !c.cap)
    .sort((a, b) => distTo(a) - distTo(b));
  const debt = HF.problemDebt(g, 0);
  const loanTurns = g.f[0].loan ? g.f[0].loan.turns : 0;

  const candidates = [];
  const ownCap = g.cells.find(c => c && c.cap && c.o === 0);
  const enemyNearCap = ownCap && g.cells.some(c => c && c.u && c.u.owner === 1 && HF.hexDist(c, ownCap) <= 3);
  if (rivalCities.length && distTo(rivalCities[0]) <= 6 && myUnits.length >= 3 && g.f[0].food >= 20) {
    candidates.push({ kind: 'city', cell: rivalCities[0].i, limit: 8 });
    candidates.push({ kind: 'city', cell: rivalCities[0].i, limit: 6 });
  }
  if (rivalCap && distTo(rivalCap) <= 4 && myUnits.length >= 3 && g.f[0].food >= 20) candidates.push({ kind: 'capital', cell: rivalCap.i, limit: 15 });
  if (enemyNearCap && ownCap) candidates.push({ kind: 'survive', cell: ownCap.i, limit: 10, minTerritory: terr0 + 10 });
  if (debt > 0 && loanTurns >= 2 && loanTurns <= 6 && ownCap && (terr0 < terr1 || g.f[0].gold < 40 || enemyNearCap)) {
    candidates.push({ kind: 'debt', cell: ownCap.i, limit: loanTurns + 1, minGold: 50 });
  }
  if (terr0 > terr1 * 1.3 && myUnits.length >= 4) candidates.push({ kind: 'win', limit: 25 });

  for (const objective of candidates) {
    if (problems.length >= TARGET) break;
    if (got[objective.kind] >= (want[objective.kind] || 0)) continue;
    // No repetir el mismo tipo dos veces seguidas si faltan otros.
    const problem = HF.problems.fromGame(g, objective, {
      id: 'base-' + (problems.length + 1), title: 'Problema', author: 'ia'
    });
    const t0 = Date.now();
    let m = measure(problem, Math.min(5, TRIALS)); measured++;
    if (m && m.solveRate > 0 && m.solveRate < 1 && TRIALS > 5) m = measure(problem, TRIALS);
    if (DEBUG) console.log('cand', seed, objective.kind, objective.limit, m && (m.solved + '/' + m.trials), Date.now() - t0, 'ms');
    if (DEBUG && !m) { try { HF.problems.makeGame(problem); } catch (e) { console.log('  recon:', e.message); } }
    if (!m || m.solveRate <= 0 || m.solveRate >= 1) { discarded++; continue; }
    problem.title = TITLES[objective.kind][got[objective.kind] % TITLES[objective.kind].length];
    problem.difficulty = { label: label(m.solveRate), solveRate: m.solveRate, trials: m.trials, medianTurns: m.medianTurns };
    problems.push(problem);
    got[objective.kind]++;
    console.log('ok', problem.id, objective.kind, 'lim', objective.limit,
      'solve', m.solved + '/' + m.trials, 'mediana', m.medianTurns, 'semilla', seed, biome, 'T' + g.turn);
    break; // una posición, un problema
  }
}

console.log('medidos', measured, 'descartados (trivial/imposible)', discarded, 'guardados', problems.length, got);
if (!problems.length) { console.error('Sin problemas en banda'); process.exit(1); }

const header = '/* Problemas base medidos por la IA (tools/problems-generate.mjs).\n' +
  ' * No editar a mano: regenerar con el generador. Cada problema es una\n' +
  ' * posición guardada (setup con foto + log previo) con objetivo, límite\n' +
  ' * y dificultad medida jugándola con el conjunto de solucionadores. */\n';
fs.writeFileSync(path.join(ROOT, 'js', 'problems-base.js'),
  header + '(function (G) { G.HF.problemBase = ' + JSON.stringify(problems) + '; })(window);\n');
fs.mkdirSync(path.join(ROOT, 'resultados'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'resultados', 'problemas-base.json'), JSON.stringify(
  problems.map(p => ({ id: p.id, title: p.title, objective: p.objective, difficulty: p.difficulty })), null, 2));
console.log('js/problems-base.js', Math.round(fs.statSync(path.join(ROOT, 'js', 'problems-base.js')).size / 1024), 'KB');
