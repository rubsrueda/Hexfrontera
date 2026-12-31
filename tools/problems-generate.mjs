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
 * Uso:
 *   node tools/problems-generate.mjs [--target=12] [--seeds=400] [--trials=10]
 *     Regenera la base desde cero (cuotas por tipo en `want`).
 *   node tools/problems-generate.mjs --append [--add=capital:2,win:2]
 *        [--seed-start=1000] [--seeds=200] [--jobs=4] [--dry-run] [--debug]
 *     Añade problemas a la base existente sin tocar los que ya están.
 *     Para capital/win usa búsqueda focalizada por checkpoints (ver
 *     genSeedSiege): en la pasada normal esos tipos casi nunca salen en
 *     banda — la capital apenas se propone (distancia ≤4 en prefijos
 *     cortos) y cuando se propone el conjunto la resuelve 0/5, igual
 *     que ganar en 25 desde una ventaja temprana (diagnóstico --debug,
 *     semillas 1-60: capital 1 propuesta 0/5, win 3 propuestas 0/5).
 * Salida: js/problems-base.js + resultados/problemas-base.json
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const h = args.find(a => a.startsWith('--' + n + '=')); return h ? Number(h.split('=')[1]) : d; };
const optStr = (n, d) => { const h = args.find(a => a.startsWith('--' + n + '=')); return h ? h.split('=').slice(1).join('=') : d; };
const APPEND = args.includes('--append');
const DRY_RUN = args.includes('--dry-run');
const TARGET = opt('target', 12);
const MAX_SEEDS = opt('seeds', APPEND ? 200 : 400);
const SEED_START = opt('seed-start', APPEND ? 1000 : 1);
const TRIALS = opt('trials', 10);
const JOBS = Math.max(1, Math.min(8, opt('jobs', Math.min(4, os.cpus().length || 1))));
const DEBUG = args.includes('--debug');
const ADD = (() => {
  const out = {};
  for (const part of optStr('add', 'capital:2,win:2').split(',')) {
    const [k, v] = part.split(':');
    if (k && Number(v) > 0) out[k.trim()] = Number(v);
  }
  return out;
})();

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

/* Solucionador de un intento t del conjunto (el mismo de siempre):
 * t%5==0 IA interna; resto agente de cierre con banca y ruido
 * epsilon 0 / 0.08 / 0.18 / 0.3. No cambiar: es la vara de medir. */
function solverFor(t, objective) {
  return t % 5 === 0 ? 'internal'
    : hybrid([0, 0.08, 0.18, 0.3][t % 5 - 1], rng(t * 97 + 13), objective);
}
function varyRng(g, t) {
  g.rs = (g.rs + Math.imul(t + 1, 2654435761)) >>> 0; g._rng = null;
}

/* Mide un problema: TRIALS intentos del conjunto de solucionadores.
 * Devuelve turnos usados por intento (null si no resuelve) o null si
 * la posición no reconstruye. */
function measureTurns(problem, trials) {
  trials = trials || TRIALS;
  const out = [];
  for (let t = 0; t < trials; t++) {
    let g;
    try { g = HF.problems.makeGame(problem); } catch (e) { return null; }
    varyRng(g, t);
    const solver = solverFor(t, problem.objective);
    const deadline = g.goal.startTurn + g.goal.limit;
    let guard = 0;
    while (!g.over && g.turn <= deadline && guard++ < 40) playRound(g, solver);
    const res = HF.problemResult(g);
    out.push(res && res.solved ? res.turnsUsed : null);
  }
  return out;
}
function measure(problem, trials) {
  const turns = measureTurns(problem, trials);
  if (!turns) return null;
  const solvedTurns = turns.filter(x => x != null).sort((a, b) => a - b);
  return {
    solveRate: solvedTurns.length / turns.length, solved: solvedTurns.length,
    trials: turns.length,
    medianTurns: solvedTurns.length ? solvedTurns[Math.floor(solvedTurns.length / 2)] : null
  };
}

/* Medición de asedio: una sola pasada por intento registra en qué turno
 * cae la capital rival y en qué turno el rival se queda sin ciudades
 * (ganar). Vale para ambos objetivos porque el conjunto juega igual:
 * el agente de cierre apunta a la misma capital (objetivo capital con
 * cell, o win sin cell -> busca la capital rival), la penalización a
 * construir es la misma y la banca también; ni la IA interna ni el
 * agente leen goal.limit. Por eso la tasa a un límite L es exacta
 * derivándola de los turnos: resuelto en ≤L si turnsUsed ≤ L.
 * Ojo: si el rival llega a tener >1 ciudad, ganar ya no se deriva de
 * esta pasada (la partida de capital se cierra al caer la capital y
 * en la de ganar seguiría); se marca winUnknown y ese candidato no
 * se acepta como win por esta vía.
 * El problema de entrada lleva objetivo capital con el límite máximo. */
function measureSiege(problem, trials) {
  trials = trials || TRIALS;
  const capCell = problem.objective.cell;
  const out = [];
  for (let t = 0; t < trials; t++) {
    let g;
    try { g = HF.problems.makeGame(problem); } catch (e) { return null; }
    varyRng(g, t);
    const solver = solverFor(t, problem.objective);
    const start = g.goal.startTurn, limit = g.goal.limit;
    let capTurn = null, winTurn = null, winUnknown = false;
    const rivalCities = () => g.cells.filter(c => c && c.o === 1 && c.b === HF.B.CIUDAD).length;
    const record = (turnsUsed) => {
      if (rivalCities() > 1) winUnknown = true;
      if (capTurn == null && g.cells[capCell] && g.cells[capCell].o === 0) capTurn = turnsUsed;
      if (winTurn == null && (!g.f[1].alive || rivalCities() === 0)) winTurn = turnsUsed;
    };
    let guard = 0;
    while (!g.over && g.turn < start + limit && guard++ < 40) {
      const used = g.turn - start + 1;
      g.cur = 0;
      if (solver === 'internal') HF.aiPlay(g, 0);
      else solver(g, 0);
      record(used);
      HF.checkEnd(g);
      if (!g.over) {
        HF.endTurn(g, HF.aiPlay);
        record(used); // lo que caiga en el turno rival cuenta en ese turno
      }
    }
    out.push({ cap: capTurn, win: winUnknown ? null : winTurn, winUnknown });
  }
  return out;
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

/* Agente de prefijo de asedio (SOLO genera posiciones, no mide):
 * recluta piezas capaces de batir la defensa de una ciudad (INF N3,
 * CAB N2), fusiona, dispara/asedia la capital y marcha hacia ella.
 * El agente de cierre casi nunca crea esas piezas (recluta INF N1 y
 * se muere de hambre), así que sin este régimen las posiciones de
 * capital/ganar nacen imposibles para el conjunto medidor. */
function siegePlay(g, seat) {
  seat = seat || 0;
  bankPhase(g, seat, null);
  for (let step = 0; step < 180 && !g.over; step++) {
    const legal = HF.legalActions(g, seat);
    if (!legal.length) break;
    const cap = g.cells.find(c => c && c.cap && c.o === 1);
    const myU = g.cells.filter(c => c && c.u && c.u.owner === seat);
    const towns = g.cells.filter(c => c && c.o === seat && c.b === HF.B.PUEBLO).length;
    const dist = (a, b) => (!a || !b) ? 99 : HF.hexDist(a, b);
    let best = null, bestScore = 0;
    for (const a of legal) {
      let s = -1000;
      if (a.type === 'unit') {
        const to = g.cells[a.to], from = g.cells[a.from];
        if (!to || !from) continue;
        const u = from.u;
        if (a.kind === 'atk') {
          if (a.willFail) continue;
          s = 1000 + (to.cap && to.o === 1 ? 10000 : to.b === HF.B.CIUDAD ? 5000
            : (to.b === HF.B.PUEBLO || to.b === HF.B.BASTION) ? 3000 : 0)
            + (to.u ? 300 + to.u.tier * 200 : 0);
        } else if (a.kind === 'shoot') s = (to.cap && to.o === 1) ? 8000 : to.b === HF.B.CIUDAD ? 4000 : 600;
        else if (a.kind === 'siege') s = (to.cap && to.o === 1) ? 9000 : 4500;
        else if (a.kind === 'fuse') {
          const rt = (u ? u.tier : 1) + (to.u ? to.u.tier : 1);
          s = rt >= 3 ? 6000 : rt === 2 ? 1800 : 300;
          if (cap && dist(to, cap) <= 4) s += 1000;
        } else if (a.kind === 'move') {
          s = 100 + (dist(from, cap) - dist(to, cap)) * 150;
          if (to.o === -1) s += 50;
          if (to.o === 1) s += 100;
          if (u && (u.tier >= 3 || u.type === 'CAB')) s += (dist(from, cap) - dist(to, cap)) * 100;
        } else if (a.kind === 'chop') s = 60;
        else if (a.kind === 'raid') s = 900;
        else s = 10;
      } else if (a.type === 'recruit') {
        const to = g.cells[a.cell];
        if (!to || myU.length >= 9) continue;
        const d = dist(to, cap);
        if (a.unit === 'INF' && a.tier === 3) s = 4200 - d * 60;
        else if (a.unit === 'CAB' && a.tier === 2) s = 4000 - d * 60;
        else if (a.unit === 'CAB' && a.tier === 1) s = 2600 - d * 60;
        else if (a.unit === 'INF' && a.tier === 2) s = 2100 - d * 40;
        else if (a.unit === 'SIE' && a.tier === 1) s = 2300 - d * 40;
        else if (a.unit === 'ARC' && a.tier === 2) s = 1900 - d * 40;
        else if (a.unit === 'INF' && a.tier === 1) s = (myU.length < 5 ? 1500 : 700) - d * 30;
        else continue;
        if (g.f[seat].food < 35) s -= 1200;
      } else if (a.type === 'build') {
        s = a.buildingName === 'ciudad' ? 1300
          : a.buildingName === 'pueblo' ? (towns < 6 ? 1100 : 500)
          : a.buildingName === 'campamento' ? 650
          : a.buildingName === 'camino' ? 80 : -500;
      } else if (a.type === 'treatyRespond') s = a.response === 'reject' ? 400 : -400;
      else if (a.type === 'endTurn') s = 0;
      if (s > bestScore) { bestScore = s; best = a; }
    }
    if (!best) break;
    const r = HF.applyAction(g, best);
    if (!r || !r.ok) break;
  }
}

/* Elige el límite que deja la tasa en banda y más cerca de medio,
 * a partir de los turnos de resolución de los TRIALS intentos. */
function chooseLimit(turns, minLimit, maxLimit) {
  let best = null;
  for (let limit = minLimit; limit <= maxLimit; limit++) {
    const solved = turns.filter(x => x != null && x <= limit).sort((a, b) => a - b);
    const rate = solved.length / turns.length;
    if (rate <= 0 || rate >= 1) continue;
    const score = Math.abs(rate - 0.45) + 0.01 * Math.max(0, limit - 15);
    if (!best || score < best.score) {
      best = { limit, solved: solved.length, trials: turns.length, solveRate: rate,
        medianTurns: solved[Math.floor(solved.length / 2)], score };
    }
  }
  return best;
}

const SIEGE_LIMITS = { capital: [5, 15], win: [6, 20] };

/* Búsqueda focalizada capital/ganar para una semilla: prefijo largo
 * con ventaja (cierre fuerte, mezcla con asedio, rival pasivo unos
 * turnos), checkpoints cuando la posición madura, cribado de 5
 * intentos y confirmación con TRIALS intentos en banda estricta.
 * Devuelve {problem, kind, seed, turn, regime, stats} o null. */
function genSeedSiege(seed, allowed) {
  const stats = { checkpoints: 0, screens: 0, screenHits: 0, fulls: 0 };
  const regime = seed % 6;
  const biome = BIOMES[seed % BIOMES.length];
  const R = regime === 4 ? 7 : (seed % 2 ? 7 : 8);
  const startRes = regime === 3 ? { gold: 100, food: 80, wood: 60 }
    : seed % 7 === 0 ? { gold: 170, food: 140, wood: 110 }
    : { gold: 140, food: 110, wood: 90 };
  const g = HF.newGame({ mode: 'skirmish', seed: seed * 7919 + 13, R, biome, fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {}, startRes, factions: [tribe, rival] });
  const cap0 = g.cells.find(c => c && c.cap && c.o === 1);
  const objective = cap0 ? { kind: 'capital', cell: cap0.i } : null;
  const checkpointTurns = [6, 7, 8, 9, 10, 11, 13, 15, 17, 19];
  let lastScreenTurn = -9;
  for (let t = 0; t < 21 && !g.over; t++) {
    const passive = (regime === 2 || regime === 5) && t < 3;
    const siege = (regime === 1 || regime === 4 || regime === 5) && t >= 7;
    if (siege) playRound(g, siegePlay, passive ? () => {} : undefined);
    else playRound(g, hybrid(0, rng(seed * 31 + t), objective), passive ? () => {} : undefined);
    if (g.over || !g.f[0].alive || !g.f[1].alive) break;
    const rc = g.cells.find(c => c && c.cap && c.o === 1);
    if (!rc) break; // la capital cayó en el prefijo: semilla gastada
    const myU = g.cells.filter(c => c && c.u && c.u.owner === 0);
    const near = myU.filter(u => HF.hexDist(u, rc) <= 6);
    const defCap = HF.defenseAt(g, rc.i);
    const capable = near.some(u => {
      const atk = u.u.type === 'INF' ? u.u.tier : u.u.type === 'CAB' ? u.u.tier + 1 : 0;
      return atk > defCap;
    });
    const scheduled = checkpointTurns.includes(g.turn);
    if (!scheduled && !(capable && g.turn >= 6)) continue;
    if (g.turn - lastScreenTurn < 2 || stats.screens >= 5) continue;
    const terr0 = HF.territory(g, 0), terr1 = HF.territory(g, 1);
    const rivalCities = g.cells.filter(c => c && c.o === 1 && c.b === HF.B.CIUDAD).length;
    if (terr0 < Math.max(30, terr1 * 1.35) || myU.length < 2 || !near.length
        || rivalCities > 2 || defCap > 5) continue;
    stats.checkpoints++;
    lastScreenTurn = g.turn;
    const probe = HF.problems.fromGame(g,
      { kind: 'capital', cell: rc.i, limit: SIEGE_LIMITS.win[1] },
      { id: 'cand', title: 'Problema', author: 'ia' });
    const screen = measureSiege(probe, Math.min(5, TRIALS));
    stats.screens++;
    if (!screen) continue;
    const potential = allowed.filter(kind => {
      const turns = screen.map(x => kind === 'capital' ? x.cap : x.win);
      return turns.some(x => x != null && x <= SIEGE_LIMITS[kind][1]);
    });
    if (DEBUG) console.log('cand', seed, 'r' + regime, 'R' + R, biome, 'T' + g.turn,
      'terr', terr0 + '/' + terr1, 'U', myU.length, 'defCap', defCap,
      'screen cap', screen.map(x => x.cap).join(','), 'win', screen.map(x => x.win).join(','));
    if (!potential.length) continue;
    stats.screenHits++;
    const full = measureSiege(probe, TRIALS);
    stats.fulls++;
    if (!full) continue;
    // Tipo preferido primero (allowed viene ordenado por cuota que falta);
    // si el preferido no entra en banda, se prueba el otro con la misma
    // medición completa. Una posición, un problema.
    for (const kind of allowed) {
      const turns = full.map(x => kind === 'capital' ? x.cap : x.win);
      const chosen = chooseLimit(turns, SIEGE_LIMITS[kind][0], SIEGE_LIMITS[kind][1]);
      if (!chosen) continue;
      const problem = HF.problems.fromGame(g,
        kind === 'capital' ? { kind, cell: rc.i, limit: chosen.limit } : { kind, limit: chosen.limit },
        { id: 'cand', title: 'Problema', author: 'ia' });
      problem.difficulty = { label: label(chosen.solveRate), solveRate: chosen.solveRate,
        trials: chosen.trials, medianTurns: chosen.medianTurns };
      return { problem, kind, seed, turn: g.turn, regime, R, biome, stats,
        solved: chosen.solved, limit: chosen.limit };
    }
  }
  return { problem: null, seed, regime, R, biome, stats };
}

/* Pasada normal para una semilla (la de siempre): prefijo corto con
 * regímenes de ventaja y candidatos según el estado. Devuelve el
 * primer problema en banda de un tipo permitido, o null. */
function genSeedNormal(seed, allowed) {
  const stats = { measured: 0, discarded: 0 };
  const biome = BIOMES[seed % BIOMES.length];
  const prefixTurns = 3 + (seed % 4) + (seed % 6 === 1 || seed % 6 === 4 ? 3 : 0) + (seed % 6 === 0 ? 4 : 0);
  const startRes = seed % 3 === 0 ? { gold: 140, food: 110, wood: 90 }
    : seed % 3 === 1 ? { gold: 100, food: 80, wood: 60 } : { gold: 70, food: 60, wood: 50 };
  const g = HF.newGame({ mode: 'skirmish', seed: seed * 7919 + 13, R: 8, biome, fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {}, startRes, factions: [tribe, rival] });
  if (seed % 6 === 4 || seed % 4 === 0) {
    const cap = g.cells.find(c => c && c.cap && c.o === 0);
    if (cap) HF.loan(g, cap.i);
  }
  const regime = seed % 6;
  const ownCap0 = g.cells.find(c => c && c.cap && c.o === 0);
  const rivalStrong = hybrid(0, rng(seed * 31), ownCap0 ? { cell: ownCap0.i } : null);
  for (let t = 0; t < prefixTurns && !g.over; t++) {
    if (regime === 0 || regime === 3) playRound(g, hybrid(0, rng(seed * 31 + t), null));
    else if (regime === 1 || regime === 4) playRound(g, () => {}, rivalStrong);
    else playRound(g, 'internal');
  }
  if (g.over || !g.f[0].alive || !g.f[1].alive) return { problem: null, seed, stats };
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
  if (rivalCap && distTo(rivalCap) <= 6 && myUnits.length >= 3 && g.f[0].food >= 20) {
    candidates.push({ kind: 'capital', cell: rivalCap.i, limit: 12 });
  }
  if (enemyNearCap && ownCap) candidates.push({ kind: 'survive', cell: ownCap.i, limit: 10, minTerritory: terr0 + 10 });
  if (debt > 0 && loanTurns >= 2 && loanTurns <= 6 && ownCap && (terr0 < terr1 || g.f[0].gold < 40 || enemyNearCap)) {
    candidates.push({ kind: 'debt', cell: ownCap.i, limit: loanTurns + 1, minGold: 50 });
  }
  if (terr0 > terr1 * 1.3 && myUnits.length >= 4) candidates.push({ kind: 'win', limit: 20 });
  for (const objective of candidates) {
    if (!allowed.includes(objective.kind)) continue;
    const problem = HF.problems.fromGame(g, objective,
      { id: 'cand', title: 'Problema', author: 'ia' });
    const t0 = Date.now();
    let m = measure(problem, Math.min(5, TRIALS));
    stats.measured++;
    if (m && m.solveRate > 0 && m.solveRate < 1 && TRIALS > 5) m = measure(problem, TRIALS);
    if (DEBUG) console.log('cand', seed, objective.kind, objective.limit,
      m && (m.solved + '/' + m.trials), Date.now() - t0, 'ms');
    if (!m || m.solveRate <= 0 || m.solveRate >= 1) { stats.discarded++; continue; }
    problem.difficulty = { label: label(m.solveRate), solveRate: m.solveRate,
      trials: m.trials, medianTurns: m.medianTurns };
    return { problem, kind: objective.kind, seed, turn: g.turn, biome, stats,
      solved: m.solved, limit: objective.limit };
  }
  return { problem: null, seed, stats };
}

function genSeed(seed, allowed) {
  const siegeOnly = allowed.every(k => k === 'capital' || k === 'win');
  return siegeOnly ? genSeedSiege(seed, allowed) : genSeedNormal(seed, allowed);
}

function loadBase() {
  const file = path.join(ROOT, 'js', 'problems-base.js');
  if (!fs.existsSync(file)) return [];
  const box = { window: { HF: {} } };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(file, 'utf8'), box, { filename: 'problems-base.js' });
  const base = box.window.HF.problemBase;
  if (!Array.isArray(base)) throw new Error('js/problems-base.js no define problemBase');
  return base;
}

function writeBase(problems) {
  const header = '/* Problemas base medidos por la IA (tools/problems-generate.mjs).\n' +
    ' * No editar a mano: regenerar con el generador. Cada problema es una\n' +
    ' * posición guardada (setup con foto + log previo) con objetivo, límite\n' +
    ' * y dificultad medida jugándola con el conjunto de solucionadores. */\n';
  fs.writeFileSync(path.join(ROOT, 'js', 'problems-base.js'),
    header + '(function (G) { G.HF.problemBase = ' + JSON.stringify(problems) + '; })(window);\n');
  fs.mkdirSync(path.join(ROOT, 'resultados'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'resultados', 'problemas-base.json'), JSON.stringify(
    problems.map(p => ({ id: p.id, title: p.title, objective: p.objective, difficulty: p.difficulty })), null, 2));
  console.log('js/problems-base.js',
    Math.round(fs.statSync(path.join(ROOT, 'js', 'problems-base.js')).size / 1024), 'KB');
}

function countsByKind(problems) {
  const out = { capital: 0, city: 0, survive: 0, debt: 0, win: 0 };
  for (const p of problems) out[p.objective.kind] = (out[p.objective.kind] || 0) + 1;
  return out;
}

async function main() {
  const existing = APPEND ? loadBase() : [];
  const want = APPEND ? ADD : { capital: 2, city: 7, survive: 2, debt: 3, win: 2 };
  const problems = existing.slice();
  const got = {}; // añadidos en esta pasada, por tipo
  for (const k of Object.keys(want)) got[k] = 0;
  const totalWant = Object.values(want).reduce((a, b) => a + b, 0);
  const targetTotal = APPEND ? existing.length + totalWant : TARGET;
  const seenPos = new Set(existing.map(p =>
    p.position.setup.seed + '|' + p.objective.kind + '|' + p.position.log.length));
  let nextId = 1 + problems.reduce((mx, p) => {
    const n = /^base-(\d+)$/.exec(p.id || '');
    return n ? Math.max(mx, Number(n[1])) : mx;
  }, 0);
  const totals = { seeds: 0, checkpoints: 0, screens: 0, screenHits: 0, fulls: 0, measured: 0, discarded: 0 };
  const remaining = () => Object.keys(want).filter(k => got[k] < want[k])
    .sort((a, b) => (want[b] - got[b]) - (want[a] - got[a]));
  const done = () => APPEND
    ? Object.keys(want).every(k => got[k] >= want[k])
    : problems.length >= targetTotal;

  const accept = (res) => {
    if (!res || !res.problem) return false;
    const kind = res.kind;
    if (got[kind] == null || got[kind] >= want[kind]) {
      console.log('descartado por cuota ya cubierta', kind, 'semilla', res.seed);
      return false;
    }
    const key = res.problem.position.setup.seed + '|' + kind + '|' + res.problem.position.log.length;
    if (seenPos.has(key)) {
      console.log('descartado por posición repetida', kind, 'semilla', res.seed);
      return false;
    }
    seenPos.add(key);
    const kindCount = countsByKind(problems)[kind] || 0;
    res.problem.id = 'base-' + (nextId++);
    res.problem.title = TITLES[kind][kindCount % TITLES[kind].length];
    problems.push(res.problem);
    got[kind]++;
    console.log('ok', res.problem.id, kind, 'lim', res.limit,
      'solve', res.solved + '/' + TRIALS, 'mediana', res.problem.difficulty.medianTurns,
      'semilla', res.seed, res.biome || '', 'T' + res.turn,
      res.regime != null ? 'régimen ' + res.regime : '', res.R ? 'R' + res.R : '');
    return true;
  };
  const addStats = (res) => {
    totals.seeds++;
    if (res && res.stats) for (const k of Object.keys(totals)) {
      if (k !== 'seeds' && res.stats[k]) totals[k] += res.stats[k];
    }
  };

  if (APPEND) {
    console.log('append: base actual', existing.length, countsByKind(existing),
      'añadir', want, 'semillas', SEED_START + '..' + (SEED_START + MAX_SEEDS - 1), 'jobs', JOBS);
  }

  if (!APPEND || JOBS === 1) {
    for (let seed = SEED_START; seed < SEED_START + MAX_SEEDS && !done(); seed++) {
      const res = genSeed(seed, remaining());
      addStats(res);
      accept(res);
    }
  } else {
    // Pool de workers: cada uno busca en una semilla entera (prefijo +
    // checkpoints + medición); el principal reparte semillas y aplica
    // las cuotas al aceptar.
    await new Promise((resolve, reject) => {
      const workers = [];
      let nextSeed = SEED_START, inFlight = 0, finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        for (const w of workers) w.terminate();
        resolve();
      };
      const dispatch = (w) => {
        if (done() || nextSeed >= SEED_START + MAX_SEEDS) {
          if (inFlight === 0) finish();
          return;
        }
        inFlight++;
        w.postMessage({ seed: nextSeed++, allowed: remaining() });
      };
      for (let i = 0; i < JOBS; i++) {
        const w = new Worker(fileURLToPath(import.meta.url), { argv: args });
        workers.push(w);
        w.on('message', (res) => {
          inFlight--;
          addStats(res);
          if (totals.seeds % 10 === 0) {
            console.log('… semillas', totals.seeds, 'checkpoints', totals.checkpoints,
              'cribados', totals.screens, 'hits', totals.screenHits,
              'completas', totals.fulls, 'añadidos', got);
          }
          accept(res);
          if (done() && inFlight === 0) finish();
          else dispatch(w);
        });
        w.on('error', reject);
        dispatch(w);
      }
      if (!workers.length) finish();
    });
  }

  console.log('semillas probadas', totals.seeds, 'checkpoints', totals.checkpoints,
    'cribados', totals.screens, 'hits de cribado', totals.screenHits,
    'mediciones completas', totals.fulls,
    'medidos (normal)', totals.measured, 'descartados', totals.discarded);
  console.log('base final', problems.length, countsByKind(problems),
    APPEND ? ('añadidos ' + JSON.stringify(got) + ' de ' + JSON.stringify(want)) : '');
  if (!problems.length) { console.error('Sin problemas en banda'); process.exit(1); }
  if (DRY_RUN) console.log('dry-run: no se escribe nada');
  else writeBase(problems);
  if (APPEND && !done()) {
    console.error('INCOMPLETO: cuota no cubierta tras', MAX_SEEDS, 'semillas');
    process.exit(3);
  }
}

if (!isMainThread) {
  parentPort.on('message', ({ seed, allowed }) => {
    try {
      parentPort.postMessage(genSeed(seed, allowed));
    } catch (e) {
      parentPort.postMessage({ problem: null, seed, error: String(e && e.message || e), stats: {} });
    }
  });
} else {
  main().catch(e => { console.error(e); process.exit(1); });
}
