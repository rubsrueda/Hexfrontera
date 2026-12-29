#!/usr/bin/env node
'use strict';
/**
 * tester_qa/ai_learning_test.js
 *
 * Regresión de la Fase 1 del aprendizaje de la IA:
 *   1. Las firmas de acción son las mismas en motor, replay y aprendizaje.
 *   2. Sólo se registran acciones aceptadas por el motor.
 *   3. El historial secuencial se reinicia en cada turno de IA.
 *   4. El sesgo lee patrones abstractos y devuelve valores > 1 / < 1.
 *   5. El paquete ai_patterns_v4.json se importa y no rompe getBias.
 *   6. El entrenamiento por payload genera secuencias y fases.
 *   7. Fase 3: perfil espacial del mapa, firmas con mapa y objetivos dinámicos.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = {
  console, HF: {}, Date, Math, JSON, Map, Set, Int8Array, Int16Array, Int32Array,
  Uint8Array, Float32Array, Array, Object, String, Number, Boolean, Error,
  performance: { now: () => Date.now() }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const JS = path.join(__dirname, '..', 'js');
const FILES = ['util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js',
  'engine.js', 'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'replay.js', 'progress.js',
  'ai.js', 'ai-learning.js'];
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox, { filename: f });

const HF = sandbox.HF;
HF.updateFog = () => { };
HF.checkEnd = () => { };
HF.recordTimeline = () => { };

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };
const tribe = () => Object.assign({ name: 'Prueba', color: HF.COLORS[0], crest: HF.CRESTS[0] }, HF.PRESETS[0]);
function makeGame(spec) {
  return HF.makeGame(Object.assign({
    size: 'small', seed: 4242, biome: 'plains', fog: 'NONE', difficulty: 'normal', n: 2,
    startRes: { gold: 300, food: 300, wood: 300 }
  }, spec), tribe());
}

// =====================================================================
// 1. Firmas canónicas
// =====================================================================
console.log('--- 1. Firmas de acción ---');
{
  ok(typeof HF.aiActionSig === 'function', 'HF.aiActionSig existe');
  ok(HF.aiActionSig('move', 10, 20, 'atk', null) === 'move:f10:t20:x1atk', 'firma concreta de ataque');
  const g = makeGame({ seed: 1 });
  g.cur = 1;
  ok(HF.aiCoarseSig(g, g.f[1]).indexOf('TB') === 0, 'la firma gruesa empieza por TB');
  ok(/^PH(early|mid|late)\|S\d+\|MAP:/.test(HF.aiPhaseSig(g)), 'la fase es early/mid/late + estación + mapa');
  const moveCell = g.cells.find(c => c && c.u && c.u.owner === 1);
  const target = HF.nbs(g, moveCell.i).map(i => g.cells[i]).find(c => c && !c.u && c.t !== HF.T.MAR);
  if (target) {
    const abs = HF.aiAbstractAction(g, 1, 'move', moveCell.i, target.i, null, null);
    ok(/^mv:INF1:/.test(abs), 'acción abstracta de movimiento: ' + abs);
  } else ok(false, 'no se encontró destino para probar la firma abstracta');
}

// =====================================================================
// 1b. Perfil espacial del mapa (Fase 3)
// =====================================================================
console.log('--- 1b. Perfil espacial y objetivos dinámicos ---');
{
  const rich = makeGame({ size: 'small', seed: 111, biome: 'plains' });
  const poor = makeGame({ size: 'small', seed: 112, biome: 'forest' });
  const large = makeGame({ size: 'large', seed: 113, biome: 'plains', n: 4 });
  const arch = makeGame({ size: 'small', seed: 114, biome: 'archipelago' });
  const pRich = HF.aiMapProfile(rich, 1);
  const pPoor = HF.aiMapProfile(poor, 1);
  const pLarge = HF.aiMapProfile(large, 1);
  const pArch = HF.aiMapProfile(arch, 1);
  ok(!!pRich && pRich.ok && pRich.tag.indexOf('MAP:') === 0, 'el perfil del mapa existe y tiene etiqueta');
  ok(pLarge.sizeBucket === 2 && pRich.sizeBucket === 0, 'el tamaño se agrupa por radio (pequeño/grande)');
  ok(pRich.richBucket >= pPoor.richBucket, 'la riqueza distingue llanura de bosque');
  ok(pArch.waterBucket > pRich.waterBucket, 'el archipiélago se marca como mapa con mucha agua');
  ok(pArch.connectivity < pRich.connectivity, 'el archipiélago baja la conectividad terrestre');
  ok(HF.aiMapProfile(rich, 1) === pRich, 'el perfil se calcula una vez y se cachea');
  ok(HF.aiCoarseSig(large, large.f[1]).indexOf(pLarge.tag) > 0, 'la firma gruesa incluye el perfil del mapa');
  ok(HF.aiPhaseSig(large, 1).indexOf(pLarge.tag) > 0, 'la firma de fase incluye el perfil del mapa');
  const aRich = HF.aiAnalysis(rich, 1);
  const aLarge = HF.aiAnalysis(large, 1);
  const aArch = HF.aiAnalysis(arch, 1);
  ok(aLarge.armyTarget > aRich.armyTarget, 'el objetivo de ejército crece con el mapa (' +
    aRich.armyTarget + ' → ' + aLarge.armyTarget + ')');
  ok(aLarge.territoryTarget > aRich.territoryTarget, 'el objetivo territorial crece con el mapa (' +
    aRich.territoryTarget + ' → ' + aLarge.territoryTarget + ')');
  ok(aArch.armyTarget <= aLarge.armyTarget, 'el archipiélago no pide un ejército mayor que el mapa grande');
  ok(aLarge.expandBias >= 0.8 && aLarge.expandBias <= 1.2, 'el sesgo de expansión está acotado (' + aLarge.expandBias.toFixed(2) + ')');
}

// =====================================================================
// 2. Sólo acciones exitosas
// =====================================================================
console.log('--- 2. Registro sólo de acciones exitosas ---');
{
  const g = makeGame({ seed: 2 });
  g._recentActions = [];
  g._recentActionsAbs = [];
  const empty = g.cells.find(c => c && !c.u && c.t !== HF.T.MAR);
  const r = HF.act(g, empty.i, empty.i, 'move');
  ok(!r.ok, 'el motor rechaza mover desde una casilla sin unidad');
  ok(g._recentActions.length === 0 && g._recentActionsAbs.length === 0, 'una acción rechazada no entra al historial');
}

// =====================================================================
// 3. Historial secuencial y reinicio de turno
// =====================================================================
console.log('--- 3. Historial secuencial ---');
{
  const g = makeGame({ seed: 3 });
  g.cur = 1;
  g._recentActions = ['viejo'];
  g._recentActionsAbs = ['viejo'];
  let played = false;
  try { HF.aiPlay(g, 1); played = true; } catch (e) { console.error('  excepción: ' + e.message); }
  ok(played, 'aiPlay termina sin excepciones');
  ok(Array.isArray(g._recentActions) && g._recentActions.indexOf('viejo') < 0, 'el historial concreto se reinicia al empezar el turno de IA');
  ok(Array.isArray(g._recentActionsAbs) && g._recentActionsAbs.indexOf('viejo') < 0, 'el historial abstracto se reinicia al empezar el turno de IA');
  ok(g._recentActions.length <= 3 && g._recentActionsAbs.length <= 3, 'la ventana no supera 3 acciones');
}

// =====================================================================
// 4. Sesgo abstracto
// =====================================================================
console.log('--- 4. Sesgo abstracto ---');
{
  const g = makeGame({ seed: 4 });
  g.cur = 1;
  const f = g.f[1];
  const coarse = HF.aiCoarseSig(g, f);
  const phase = HF.aiPhaseSig(g);
  const patterns = {};
  const add = (key, w, l) => { patterns[key] = { wins: w, losses: l, updatedAt: 1, lastSeen: 1 }; };
  add(coarse + '||∅||rec:INF1', 12, 1);
  add(coarse + '||*||rec:INF1', 12, 1);
  add(phase + '||*||rec:INF1', 12, 1);
  add('GLOBAL||*||rec:INF1', 12, 1);
  add(coarse + '||*||rec:ARC1', 1, 12);
  add('GLOBAL||*||rec:ARC1', 1, 12);
  add('GLOBAL||*||atk:INF1:neutral:tree', 0, 14);
  const moveCell = g.cells.find(c => c && c.u && c.u.owner === 1);
  const wheat = g.cells.find(c => c && c.o === -1 && c.res === HF.RES.TRIGO);
  const moveAbs = (wheat && moveCell)
    ? HF.aiAbstractAction(g, 1, 'move', moveCell.i, wheat.i, null, null)
    : null;
  if (moveAbs) {
    add(coarse + '||*||' + moveAbs, 12, 0);
    add('GLOBAL||*||' + moveAbs, 24, 0);
  }
  ok(HF.aiLearn.importPatterns({ v: 4, model: HF.aiLearn.MODEL, updated: 1, patterns }), 'se importa un paquete sintético');

  const good = HF.aiBiasFor(g, 1, 'recruit', 'INF', 0, null, null);
  const bad = HF.aiBiasFor(g, 1, 'recruit', 'ARC', 0, null, null);
  ok(good > 1.2, 'reclutar INF con historial ganador sube el sesgo (' + good.toFixed(2) + ')');
  ok(bad < 0.9, 'reclutar ARC con historial perdedor baja el sesgo (' + bad.toFixed(2) + ')');
  ok(HF.aiLearn.getRecruitBias(g, f) >= 1, 'el sesgo agregado de reclutamiento no penaliza la categoría');

  if (moveAbs) {
    const mv = HF.aiBiasFor(g, 1, 'move', moveCell.i, wheat.i, null, null);
    ok(mv > 1.2, 'mover infantería a trigo neutral sube el sesgo (' + moveAbs + ' → ' + mv.toFixed(2) + ')');
  } else ok(false, 'no hay trigo neutral para probar el sesgo de movimiento');

  // Nivel de agregado por perfil de mapa: debe funcionar aunque no haya
  // patrones exactos/gruesos para esta partida.
  const mapPatterns = {};
  const mapTag = HF.aiMapProfile(g, 1).tag;
  mapPatterns[mapTag + '||*||rec:INF1'] = { wins: 20, losses: 0, updatedAt: 1, lastSeen: 1 };
  mapPatterns[mapTag + '||*||rec:ARC1'] = { wins: 0, losses: 20, updatedAt: 1, lastSeen: 1 };
  ok(HF.aiLearn.importPatterns({ v: 4, model: HF.aiLearn.MODEL, updated: 1, patterns: mapPatterns }), 'se importa un paquete por perfil de mapa');
  const mapInf = HF.aiBiasFor(g, 1, 'recruit', 'INF', 0, null, null);
  const mapArc = HF.aiBiasFor(g, 1, 'recruit', 'ARC', 0, null, null);
  ok(mapInf > 1.1, 'el perfil del mapa premia reclutar INF (' + mapInf.toFixed(2) + ')');
  ok(mapArc < 0.9, 'el perfil del mapa penaliza reclutar ARC (' + mapArc.toFixed(2) + ')');

  ok(HF.aiLearn.getBuildBias(g, f, 'PUEBLO') === 1, 'sin patrones de construcción el sesgo es neutro');
}

// =====================================================================
// 4b. Crédito intermedio
// =====================================================================
console.log('--- 4b. Crédito intermedio ---');
{
  const g = makeGame({ seed: 40 });
  g.cur = 1;
  const f = g.f[1];
  const coarse = HF.aiCoarseSig(g, f);
  const patterns = {};
  const add = (key, w, l, c, n) => {
    patterns[key] = { wins: w, losses: l, credit: c || 0, samples: n || 0, updatedAt: 1, lastSeen: 1 };
  };
  // Muchas derrotas, pero crédito positivo: debe premiar la acción.
  add(coarse + '||*||rec:INF1', 0, 60, 120, 60);
  add('GLOBAL||*||rec:INF1', 0, 60, 120, 60);
  // Muchas victorias, pero crédito negativo: debe penalizar la acción.
  add(coarse + '||*||rec:ARC1', 60, 0, -60, 60);
  add('GLOBAL||*||rec:ARC1', 60, 0, -60, 60);
  ok(HF.aiLearn.importPatterns({ v: 4, model: HF.aiLearn.MODEL, updated: 1, patterns }), 'se importa un paquete con crédito');

  const inf = HF.aiBiasFor(g, 1, 'recruit', 'INF', 0, null, null);
  const arc = HF.aiBiasFor(g, 1, 'recruit', 'ARC', 0, null, null);
  ok(inf > 1.15, 'el crédito positivo pesa más que las derrotas (' + inf.toFixed(2) + ')');
  ok(arc < 0.85, 'el crédito negativo pesa más que las victorias (' + arc.toFixed(2) + ')');
  ok(HF.aiLearn.getRecruitBias(g, f) > 1, 'el sesgo agregado de reclutamiento usa el crédito (' + HF.aiLearn.getRecruitBias(g, f).toFixed(2) + ')');

  // El valor de posición debe subir al reclutar y al ganar territorio.
  const g2 = makeGame({ seed: 41 });
  g2.cur = 0;
  const v0 = HF.aiPositionValue(g2, 0);
  const cap = g2.cells.find(c => c && c.o === 0 && c.b === HF.B.CIUDAD);
  if (cap) {
    HF.recruit(g2, 'INF', cap.i);
    const v1 = HF.aiPositionValue(g2, 0);
    ok(v1 > v0, 'el valor de posición sube al reclutar (' + v0.toFixed(2) + ' → ' + v1.toFixed(2) + ')');
    const empty = g2.cells.find(c => c && c.o === -1 && c.t !== HF.T.MAR && !c.u && !c.b);
    if (empty) {
      empty.o = 0; empty.sup = 1;
      const v2 = HF.aiPositionValue(g2, 0);
      ok(v2 > v1, 'el valor de posición sube al ganar territorio (' + v1.toFixed(2) + ' → ' + v2.toFixed(2) + ')');
    } else ok(false, 'no hay casilla neutral para probar territorio');
  } else ok(false, 'la facción no tiene capital para probar el valor de posición');
}

// =====================================================================
// 5. Paquete entrenado real
// =====================================================================
console.log('--- 5. Paquete entrenado ---');
{
  const file = path.join(__dirname, '..', 'ai_patterns_v4.json');
  if (fs.existsSync(file)) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    HF.aiLearn.resetCache();
    ok(data.model === HF.aiLearn.MODEL, 'el paquete usa el modelo actual (' + data.model + ' / ' + HF.aiLearn.MODEL + ')');
    ok(HF.aiLearn.importPatterns(data), 'ai_patterns_v4.json se importa');
    const st = HF.aiLearn.stats();
    ok(st.patterns > 0, 'el paquete contiene patrones (' + st.patterns + ')');
    ok(st.creditSamples > 0, 'el paquete contiene crédito intermedio (' + st.creditSamples + ' muestras)');
    const g = makeGame({ seed: 5 });
    g.cur = 1;
    const b = HF.aiBiasFor(g, 1, 'move', g.cells.find(c => c && c.u && c.u.owner === 1).i, 0, null, null);
    ok(typeof b === 'number' && isFinite(b) && b >= 0.6 && b <= 1.8, 'el sesgo con datos reales es finito y acotado (' + b.toFixed(2) + ')');
  } else {
    ok(false, 'falta ai_patterns_v4.json (ejecuta tools/ai-train.mjs)');
  }
}

// =====================================================================
// 6. Entrenamiento por payload
// =====================================================================
console.log('--- 6. Entrenamiento por payload ---');
{
  const g = makeGame({ seed: 6 });
  // Acciones reales y verificables: reclutar en la capital de cada facción.
  const log = [];
  for (let seat = 0; seat < 2; seat++) {
    g.cur = seat;
    const cap = g.cells.find(c => c && c.o === seat && c.b === HF.B.CIUDAD);
    if (!cap) continue;
    const r = HF.recruit(g, 'INF', cap.i);
    if (r.ok) log.push([3, 'INF', cap.i, null]);
    log.push([4]);
  }
  ok(log.length >= 2, 'se construyó un log sintético (' + log.length + ' entradas)');
  const payload = { v: 1, setup: Object.assign({}, HF.replayPayload(g).setup, { isReplay: false }), log };
  // replayPayload necesita replayLog; se usa el setup del juego real.
  const full = HF.replayPayload(g);
  full.log = log;
  const local = {};
  const r = HF.aiLearn.learnFromPayload(full, { patterns: local, winnerSeat: 0 });
  ok(r.replayed > 0, 'el payload se reproduce (' + r.replayed + ' entradas)');
  ok(r.credited === r.processed && r.credited > 0, 'cada acción procesada recibe crédito (' + r.credited + ')');
  ok(Object.keys(local).some(k => k.indexOf('||*||rec:INF1') > 0), 'se generaron patrones abstractos de reclutamiento');
  const glob = local['GLOBAL||*||rec:INF1'];
  ok(glob && glob.samples === r.credited && glob.credit > 0, 'el crédito acumulado es positivo y tiene muestras');
  // La facción perdedora también aprende: su reclutamiento tiene crédito
  // positivo aunque el resultado final sea derrota.
  const lost = Object.keys(local)
    .filter(k => k.indexOf('GLOBAL||*||rec:INF1') === 0)
    .map(k => local[k])[0];
  ok(lost && lost.credit > 0 && lost.losses > 0, 'una acción buena en una partida perdida conserva crédito positivo');
}

// =====================================================================
// 7. Aprendizaje automático de una partida en memoria
// =====================================================================
console.log('--- 7. learnFromGame ---');
{
  const g = makeGame({ seed: 7 });
  g.cur = 0;
  const cap = g.cells.find(c => c && c.o === 0 && c.b === HF.B.CIUDAD);
  const log = [];
  if (cap) {
    const r = HF.recruit(g, 'INF', cap.i);
    if (r.ok) log.push([3, 'INF', cap.i, null]);
  }
  log.push([4]);
  g.replayLog = log;
  g.over = { winner: 0, won: true };
  g.isReplay = false;
  const before = HF.aiLearn.stats().patterns;
  let r = null;
  try { r = HF.aiLearn.learnFromGame(g); } catch (e) { console.error('  excepción: ' + e.message); }
  ok(r && r.replayed > 0, 'la partida en memoria se reproduce (' + (r ? r.replayed : 0) + ' entradas)');
  ok(HF.aiLearn.stats().patterns > before, 'se añadieron patrones al store');
}

// =====================================================================
// 8. Partida real con el paquete cargado
// =====================================================================
console.log('--- 8. Simulación con patrones reales ---');
{
  const g = makeGame({ seed: 8, startRes: { gold: 400, food: 400, wood: 400 } });
  const startTerr = g.cells.filter(c => c && c.o === 1).length;
  let err = null;
  for (let t = 0; t < 10 && !g.over; t++) {
    try { HF.endTurn(g, HF.aiPlay); } catch (e) { err = e; break; }
  }
  ok(!err, '10 turnos con sesgos activos sin excepciones' + (err ? ': ' + err.message : ''));
  const nowTerr = g.cells.filter(c => c && c.o === 1).length;
  ok(nowTerr > startTerr, 'la IA sigue expandiéndose con el paquete cargado (' + startTerr + ' → ' + nowTerr + ')');
}

console.log(fail ? 'CON FALLOS (' + fail + ')' : 'TODO OK');
process.exit(fail ? 1 : 0);
