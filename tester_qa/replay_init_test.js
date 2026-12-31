'use strict';
// Repetición con foto del mapa inicial: una partida limpia (banca y
// préstamo incluidos) debe reproducirse con 0 errores y el mismo estado
// final, aunque el generador de mapas cambie después (semilla/bioma
// distintos en el payload). Regresión VEQSV (29-12-2026): sin foto, la
// capital se reconstruía en otra casilla y 232/244 acciones fallaban.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const sandbox = {
    console: { log() {}, error: console.error }, HF: {}, Date, Math, JSON, Map, Set,
    Int8Array, Uint8Array, Array, Object, String, Number, Boolean, Error,
    setTimeout, clearTimeout, Buffer,
    navigator: { language: 'es' }, localStorage: null,
    location: { protocol: 'https:', hostname: 'federati.org' },
    document: { addEventListener() {}, visibilityState: 'visible' }
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['util.js', 'config.js', 'data.js', 'mapgen.js', 'engine.js',
    'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'progress.js',
    'i18n.js', 'names.js', 'replay.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.HF;
}

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };
const hash = g => JSON.stringify(g.cells.map(c => c ? [c.t, c.res, c.b, c.o, c.cap, c.u ? [c.u.type, c.u.tier, c.u.owner] : null] : null)) +
  JSON.stringify(g.f.map(f => [f.gold, f.food, f.wood, f.alive]));

const tribe = {
  name: 'Kragor', color: '#3b82f6', crest: 'c01', human: true,
  alma_path: ['A1', 'A1.1', 'A1.1.1'], arma_path: ['B1', 'B1.1', 'B1.1.1'],
  victoria_path: ['C1', 'C1.3', 'C1.3.1']
};
const rival = Object.assign({}, tribe, { name: 'Rojos', color: '#ef4444', crest: 'c05', human: false });

for (const [seed, biome] of [[42, 'forest'], [818512020, 'plains']]) {
  const HF = load();
  const g = HF.newGame({
    mode: 'skirmish', seed, R: 9, biome, fog: 'FULL', difficulty: 'easy',
    goal: { type: 'conquer' }, meta: {}, startRes: { gold: 30, food: 20, wood: 25 },
    factions: [tribe, rival]
  });
  // Sin startTurn: igual que startGame en la partida real.
  const cap = g.cells.find(c => c && c.cap && c.o === 0);
  ok(HF.loan(g, cap.i).ok, seed + ' préstamo en la capital');
  HF.bankTrade(g, cap.i, 'wood', 'gold', 5);
  ok(HF.bankTrade(g, cap.i, 'gold', 'food', 20).ok, seed + ' banca oro→comida');
  HF.bankTrade(g, cap.i, 'food', 'wood', 5);
  HF.bankExchange(g, cap.i, 'wood', 3);
  const rc = HF.recruitCells(g, 'INF', 1)[0];
  if (rc != null) HF.recruit(g, 'INF', rc, null, 1);
  for (let t = 0; t < 8 && !g.over; t++) HF.endTurn(g, HF.aiPlay);

  const payload = HF.replayPayload(g);
  ok(!!(payload.setup.init && payload.setup.init.cells.length), seed + ' payload lleva foto inicial');

  const replay = p => {
    const H = load();
    const sim = H.replayStart(p);
    let errors = 0;
    for (const t of p.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
    return { errors, sim };
  };
  const r1 = replay(payload);
  ok(r1.errors === 0, seed + ' replay 0 errores (' + payload.log.length + ' acciones)');
  ok(hash(g) === hash(r1.sim), seed + ' estado final idéntico');

  // Si el generador cambia, la foto manda: semilla y bioma ya no importan.
  const p2 = JSON.parse(JSON.stringify(payload));
  p2.setup.seed = 31337; p2.setup.biome = 'archipelago';
  const r2 = replay(p2);
  ok(r2.errors === 0 && hash(g) === hash(r2.sim), seed + ' replay exacto aunque cambie el mapgen');
}

// --- Caminos de creación -> payload con foto -> replay 0 errores ---
// Regresión S7BK3 (29-12-2026): partida nueva compartida sin foto.
{
  const check = (label, make) => {
    const HF = load();
    const g = make(HF);
    const cap = g.cells.find(c => c && c.cap && c.o === 0);
    if (cap) { HF.bankTrade(g, cap.i, 'wood', 'gold', 3); HF.bankTrade(g, cap.i, 'gold', 'food', 10); }
    for (let t = 0; t < 4 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
    const payload = HF.replayPayload(g);
    ok(!!(payload.setup.init && payload.setup.init.cells.length), label + ': payload con foto');
    const H = load();
    const sim = H.replayStart(JSON.parse(JSON.stringify(payload)));
    let errors = 0;
    for (const t of payload.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
    ok(errors === 0, label + ': replay 0 errores (' + payload.log.length + ' acciones)');
    return { HF, g, payload };
  };
  // Escaramuza exacta de S7BK3: R8 bosque, niebla FULL, normal.
  check('escaramuza S7BK3', HF => HF.makeGame(
    { mode: 'skirmish', seed: 682965649, size: 'small', biome: 'forest', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe));
  // Campaña (spec de HF.campaign vía makeGame).
  check('campaña', HF => HF.makeGame(HF.campaign[5], tribe));
  // Tutorial / primer contacto (spec de firstContact).
  check('tutorial', HF => HF.makeGame(
    { mode: 'skirmish', size: 'small', seed: 818512020, R: 9, biome: 'plains', fog: 'FULL', difficulty: 'easy', goal: { type: 'conquer' }, _tutorial: true }, tribe));
  // Editor / mapa comunitario con customCells.
  check('editor', HF => {
    const base = HF.makeGame({ mode: 'skirmish', seed: 7, size: 'small', biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe);
    const cells = base._replayInit.cells;
    return HF.makeGame({ mode: 'community', seed: 7, size: 'large', n: 2, R: 8, biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' }, customCells: cells }, tribe);
  });
  // Online: estado serializado por el host y deserializado en el cliente.
  check('online serialize', HF => {
    const g = HF.makeGame({ mode: 'skirmish', seed: 99, size: 'small', biome: 'forest', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe);
    return HF.deserialize(JSON.parse(JSON.stringify(HF.serialize(g))));
  });
  // Rescate: partida sin foto y sin acciones -> ensureReplayInit la toma.
  {
    const HF = load();
    const g = HF.makeGame({ mode: 'skirmish', seed: 682965649, size: 'small', biome: 'forest', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe);
    g._replayInit = null;
    ok(HF.ensureReplayInit(g) === true && !!g._replayInit, 'rescate sin foto antes de jugar');
    const cap = g.cells.find(c => c && c.cap && c.o === 0);
    HF.bankTrade(g, cap.i, 'gold', 'food', 10);
    for (let t = 0; t < 3 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
    const payload = HF.replayPayload(g);
    const H = load(); const sim = H.replayStart(JSON.parse(JSON.stringify(payload)));
    let errors = 0;
    for (const t of payload.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
    ok(errors === 0, 'rescate: replay 0 errores');
    // Con acciones ya jugadas no se inventa la foto.
    const g2 = HF.makeGame({ mode: 'skirmish', seed: 5, size: 'small', biome: 'plains', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe);
    g2._replayInit = null; g2.replayLog.push([4, 0]);
    ok(HF.ensureReplayInit(g2) === false && !g2._replayInit, 'sin foto y con acciones: no se inventa');
  }
}

// --- Resumen al abrir (fase 3.1): ganador/turnos/acciones/facciones ---
{
  const HF = load();
  const g = HF.makeGame(
    { mode: 'skirmish', seed: 682965649, size: 'small', biome: 'forest', fog: 'FULL', difficulty: 'normal', goal: { type: 'conquer' } }, tribe);
  const cap = g.cells.find(c => c && c.cap && c.o === 0);
  HF.loan(g, cap.i);
  HF.bankTrade(g, cap.i, 'wood', 'gold', 3);
  HF.bankTrade(g, cap.i, 'gold', 'food', 10);
  for (let t = 0; t < 30 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
  const payload = JSON.parse(JSON.stringify(HF.replayPayload(g)));
  const sum = HF.replaySummary(payload);
  ok(sum.hasInit && sum.errors === 0, 'resumen limpio: con foto y 0 errores');
  ok(sum.actions === payload.log.length && sum.turns === g.turn,
    'resumen: ' + sum.actions + ' acciones, ' + sum.turns + ' turnos');
  ok(sum.factions.length === 2 && sum.factions[0] === 'Kragor', 'resumen: facciones ' + sum.factions.join(' vs '));
  if (g.over && g.f[g.over.winner]) ok(sum.finished && sum.winner === g.f[g.over.winner].name,
    'resumen: ganador verificable ' + sum.winner);
  else ok(sum.winner === null, 'resumen: sin ganador inventado (finished=' + sum.finished + ')');

  // Enlace viejo sin foto: conteo honesto y ganador no verificable.
  const old = JSON.parse(JSON.stringify(payload));
  old.setup.init = null;
  old.setup.seed = 31337; old.setup.biome = 'archipelago'; // generador distinto, como VEQSV
  const sumOld = HF.replaySummary(old);
  ok(!sumOld.hasInit, 'resumen viejo: detecta que falta la foto');
  if (sumOld.errors > 0) ok(sumOld.winner === null,
    'resumen viejo: ' + sumOld.errors + '/' + sumOld.actions + ' irreconstruibles, ganador no verificable');
  else console.log('ok   resumen viejo: sin foto pero reconstruye (semilla compatible)');
}

// Regresión V75E7 (30-12-2026): eliminar una unidad propia y reclutar
// sobre su casilla debe reproducirse; antes la UI mutaba c.u sin
// registrarlo y 20/193 acciones fallaban al reconstruir.
{
  const HF = load();
  const g = HF.newGame({ mode: 'skirmish', seed: 818512020, R: 9, biome: 'plains',
    fog: 'FULL', difficulty: 'easy', goal: { type: 'conquer' }, meta: {},
    factions: [tribe, rival] });
  const unit = g.cells.find(c => c && c.u && c.u.owner === 0);
  ok(HF.deleteUnit(g, unit.i).ok && !g.cells[unit.i].u, 'deleteUnit elimina la unidad propia');
  ok(g.replayLog.some(t => t[0] === 13 && t[1] === unit.i), 'deleteUnit queda en el replayLog (tipo 13)');
  for (let t = 0; t < 4 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
  const payload = JSON.parse(JSON.stringify(HF.replayPayload(g)));
  const sum = HF.replaySummary(payload);
  ok(sum.hasInit && sum.errors === 0, 'replay con deleteUnit: 0 errores');
}

// Regresión préstamo diplomático (30-12-2026): el mercado firmaba un
// loan_contract al cerrar la ronda moviendo el principal entre tesorerías
// sin registrarlo en el replayLog (seed 42 T7: humano 64→24 prestando 40
// a la IA; la repetición no movía ese oro y la banca de la IA fallaba).
// Toda decisión diplomática que muta estado/tesorería viaja como tipo 14:
// proponer/responder/romper tratado (penalidad incluida), publicar
// solicitud/oferta y la firma del mercado. Aquí: humano prestatario
// (primera cuota al empezar su siguiente turno), PNA con penalidad roto,
// comercio con transferencias y expiración, oferta y solicitud de la IA.
{
  const HF = load();
  const g = HF.newGame({ mode: 'skirmish', seed: 42, R: 9, biome: 'forest',
    fog: 'FULL', difficulty: 'easy', goal: { type: 'conquer' }, meta: {},
    startRes: { gold: 200, food: 60, wood: 60 }, factions: [tribe, rival] });
  ok(HF.Diplomacy.requestLoan(g, 0, 40, 0.2, 'development', null).success,
    'diplomacia: solicitud de préstamo del humano publicada');
  const nap = HF.Diplomacy.proposeTreaty(g, 0, 1, HF.TREATY_TYPES.NAP,
    { duration: 6, borderLock: true, breakPenalty: 15 });
  ok(nap.status === 'active', 'diplomacia: PNA con penalidad aceptado');
  const trade = HF.Diplomacy.proposeTreaty(g, 0, 1, HF.TREATY_TYPES.TRADE,
    { duration: 6, routes: [
      { resource: 'food', fromFaction: 0, toFaction: 1, amountPerTurn: 3 },
      { resource: 'gold', fromFaction: 1, toFaction: 0, amountPerTurn: 2 }] });
  ok(trade.status === 'active', 'diplomacia: comercio aceptado');
  for (let t = 0; t < 3 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
  ok(g.replayLog.some(e => e[0] === 14 && e[1] === 'loan' && e[2] === 1 && e[3] === 0),
    'diplomacia: firma del mercado (IA→humano) en el replayLog tipo 14');
  const goldBeforeBreak = g.f[0].gold;
  ok(HF.Diplomacy.breakTreaty(g, nap.treatyId, 0).success &&
    g.f[0].gold === goldBeforeBreak - 15,
    'diplomacia: ruptura del PNA paga la penalidad de 15');
  for (let t = 0; t < 6 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
  const payload = JSON.parse(JSON.stringify(HF.replayPayload(g)));
  const H = load();
  const sim = H.replayStart(payload);
  let errors = 0;
  for (const t of payload.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
  ok(errors === 0, 'diplomacia: replay 0 errores (' + payload.log.length + ' acciones)');
  ok(hash(g) === hash(sim), 'diplomacia: estado final idéntico (tesorerías incluidas)');
}

// Regresión préstamo vía tratado (30-12-2026): aceptar entrega el
// principal; la repetición reaplica [14,'propose'] + [14,'respond'] y
// debe mover el mismo oro y cobrar las mismas cuotas, 0 errores.
{
  const HF = load();
  const g = HF.newGame({ mode: 'skirmish', seed: 42, R: 9, biome: 'forest',
    fog: 'FULL', difficulty: 'easy', goal: { type: 'conquer' }, meta: {},
    startRes: { gold: 200, food: 60, wood: 60 }, factions: [tribe, rival] });
  g.f[1].human = true; // aceptación manual registrada como respond
  const lenderBefore = HF.Diplomacy._stockGold(g.f[1]);
  const borrowerBefore = HF.Diplomacy._stockGold(g.f[0]);
  const prop = HF.Diplomacy.proposeTreaty(g, 0, 1, HF.TREATY_TYPES.LOAN,
    { amount: 80, rate: 0.1, turns: 10, lender: 1, borrower: 0, duration: 10 });
  const resp = HF.Diplomacy.respondToTreaty(g, prop.treatyId, 1, 'accept');
  ok(resp.status === 'active' &&
     HF.Diplomacy._stockGold(g.f[1]) === lenderBefore - 80 &&
     HF.Diplomacy._stockGold(g.f[0]) === borrowerBefore + 80,
    'tratado: el principal se entrega al aceptar (80)');
  for (let t = 0; t < 4 && !g.over; t++) HF.endTurn(g, HF.aiPlay);
  const payload = JSON.parse(JSON.stringify(HF.replayPayload(g)));
  ok(payload.log.some(e => e[0] === 14 && e[1] === 'respond' && e[4] === 'accept'),
    'tratado: la aceptación viaja en el replayLog tipo 14');
  const H = load();
  const sim = H.replayStart(payload);
  let errors = 0;
  for (const t of payload.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
  ok(errors === 0, 'tratado: replay 0 errores (' + payload.log.length + ' acciones)');
  ok(hash(g) === hash(sim), 'tratado: estado final idéntico (principal y cuotas)');
  ok(g.f[0].inflacion === sim.f[0].inflacion &&
     (g.f[0].volumenBancaPendiente || 0) === (sim.f[0].volumenBancaPendiente || 0),
    'banca→inflación: I_t y volumen pendiente idénticos en replay');
}

if (fail) { console.error(fail + ' fallos'); process.exit(1); }
console.log('TODO OK');
