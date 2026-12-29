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
 * Salida: ai_weights.json (solo si la puerta se supera) + informe por consola.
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
  'recruit','buildTown','buildCity','fuse','retreat','endTurn'];
function features(obs, a) {
  const f = Object.fromEntries(FEATURES.map(k => [k, 0]));
  if (a.type === 'endTurn') f.endTurn = 1;
  else if (a.type === 'recruit') f.recruit = 1;
  else if (a.type === 'build') f[a.buildingName === 'ciudad' ? 'buildCity' : 'buildTown'] = 1;
  else if (a.type === 'unit') {
    const dest = obs.byI ? (obs.byI[a.to] || {}) : ((obs.cells || []).find(c => c.i === a.to) || {});
    if (a.kind === 'fuse') f.fuse = 1;
    else if (a.kind === 'atk' || a.kind === 'fire' || a.kind === 'raid') {
      if (dest.building === 'ciudad' || dest.building === 'pueblo') f.attackCity = 1;
      else f.attackUnit = 1;
    }
    else if (dest.owner == null || dest.owner < 0) f.expand = 1;
    else if (dest.owner === obs.seat && (dest.building === 'ciudad' || dest.building === 'pueblo')) f.garrison = 1;
    else f.advance = 1;
  }
  return f;
}
const score = (w, f) => FEATURES.reduce((s, k) => s + w[k] * f[k], 0);

function playTurn(g, seat, w, record) {
  // Enumerar una vez y aplicar en orden de puntuación, re-enumerando pocas
  // veces: legalActions completo por acción es el cuello de botella.
  for (let round = 0; round < 6 && !g.over && g.cur === seat; round++) {
    const byI = {}; for (const c of g.cells) if (c) byI[c.i] = { i: c.i, owner: c.o,
      building: [null,'arbol','camino','campamento','pueblo','ciudad','bastion'][c.b] || null };
    const obs = { seat, byI };
    const scored = HF.legalActions(g, seat)
      .filter(a => !a.willFail && a.type !== 'treatyPropose' && a.type !== 'loanRequest' && a.type !== 'bank')
      .map(a => ({ a, f: features(obs, a) }))
      .map(x => ({ ...x, sc: score(w, x.f) }))
      .sort((x, y) => y.sc - x.sc);
    let applied = 0;
    for (const { a, f, sc } of scored) {
      if (a.type === 'endTurn' || sc <= 0 || applied >= 25) break;
      const r = HF.applyAction(g, a);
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
/* Partida: aprendiz (pesos w) en seat contra IA interna o contra pesos rivales */
function play(seed, w, seat, rivalW, record) {
  const g = newGame(seed);
  HF.startTurn(g, g.f[0]);
  let guard = 0;
  while (!g.over && g.turn <= MAX_TURNS && guard++ < 500) {
    for (let s = 0; s < 2 && !g.over; s++) {
      if (!g.f[s].alive) continue;
      g.cur = s;
      if (s === seat) playTurn(g, s, w, record);
      else if (rivalW) playTurn(g, s, rivalW, null);
      else HF.aiPlay(g, s);
      HF.checkEnd(g);
    }
    if (!g.over) HF.endTurn(g, () => {});
  }
  let winner = g.over && g.over.winner != null ? g.over.winner : -1;
  if (winner === -1 && g.over && !g.f[0].alive && g.f[1].alive) winner = 1;
  if (winner === -1 && g.over && !g.f[1].alive && g.f[0].alive) winner = 0;
  return { winner, hash: hashState(g), turns: g.turn };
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
    retreat: -10, endTurn: 0 };
}
function evaluate(w, rivalW, games, seed0) {
  let wins = 0, draws = 0, losses = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % 2, r = play(seed0 + i, w, seat, rivalW);
    if (r.winner === seat) wins++; else if (r.winner === -1) draws++; else losses++;
  }
  return { wins, draws, losses, points: wins + draws / 2 };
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
  for (let i = 0; i < 10; i++) {
    const seat = i % 2, record = [];
    const r = play(SEED0 + gen * 100 + i, champion, seat, null, record);
    const sign = r.winner === seat ? 1 : r.winner === -1 ? 0 : -1;
    if (!sign) continue;
    const avg = Object.fromEntries(FEATURES.map(k => [k, 0]));
    for (const f of record) for (const k of FEATURES) avg[k] += f[k] / Math.max(1, record.length);
    for (const k of FEATURES) candidate[k] += sign * avg[k] * 2;
  }
  // Mutación pequeña para explorar patrones nuevos
  for (const k of FEATURES) candidate[k] += (rand() - 0.5) * 4;
  // Puerta: candidato contra campeón, asientos intercambiados
  const gate = evaluate(candidate, champion, GATE_GAMES, SEED0 + 50000 + gen * 1000);
  const pass = gate.points > GATE_GAMES / 2;
  console.log(`[train] gen ${gen}: puerta ${gate.wins}V ${gate.draws}E ${gate.losses}D ` +
    `(${gate.points}/${GATE_GAMES}) ${pass ? 'SUPERADA, nuevo campeón' : 'no supera, se descarta'}`);
  if (pass) {
    champion = candidate;
    fs.writeFileSync(weightsPath, JSON.stringify(
      { model: 'policy-weights-v1', generation: gen, gate, weights: champion }, null, 2));
  }
}
console.log('[train] campeón final:', JSON.stringify(champion));
