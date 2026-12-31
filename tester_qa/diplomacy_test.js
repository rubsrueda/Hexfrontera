#!/usr/bin/env node
'use strict';
/**
 * tester_qa/diplomacy_test.js
 *
 * Regresión del fallo "enemy.diplomacy.threatMap?.get is not a function" y del
 * bloqueo del fin de turno por la IA diplomática.
 *
 * Cubre:
 *   1. Estado inicial sano (Maps, config real desde HF.CFG.diplomacy).
 *   2. Muchos turnos de IA sin excepciones y con tratados que de verdad se firman
 *      (máximo de activos durante la tanda, no activos en un turno concreto:
 *      al T61 pueden haber expirado todos y eso no es un fallo).
 *   3. Guardar/cargar: `factions` siempre array (nunca Set) y Maps numéricos.
 *   4. Undo: el snapshot conserva amenazas y confianza (no las convierte en {}).
 *   5. Estado heredado con objeto plano y partida v1 (sin diplomacia).
 *   6. Negociación con frontera real adyacente; el Pacto Sagrado sella la
 *      frontera (canStep bloquea en ambos sentidos) y se re-sella cuando los
 *      territorios se tocan DESPUÉS de firmar (expansión por reclutamiento).
 *   7. Comercio: rutas activas y transferencia real de recursos.
 *   8. Préstamos: mercado que se financia y cuotas que se cobran una sola vez.
 *   9. Aislamiento: aunque la diplomacia reviente, el turno termina.
 *  10. Pantalla: panel con DOM simulado de verdad (querySelector(All) sobre
 *      el HTML generado + HF.modal): el botón de proponer PNA está enlazado y
 *      al pulsarlo abre el formulario; overlay PNA sobre frontera real.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = {
  console, HF: {}, Date, Math, JSON, Map, Set, Int8Array, Int16Array,
  Uint8Array, Float32Array, performance: { now: () => Date.now() }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const JS = path.join(__dirname, '..', 'js');
const FILES = ['util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js',
  'engine.js', 'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'diplomacy_ui.js', 'ai.js'];
for (const f of FILES) {
  vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox, { filename: f });
}

const HF = sandbox.HF;
HF.updateFog = () => { };
HF.checkEnd = () => { };
HF.recordTimeline = () => { };

let fail = 0;
const ok = (cond, msg) => {
  if (cond) console.log('ok   ' + msg);
  else { console.error('FAIL: ' + msg); fail++; }
};
const seq = (a, fn) => { try { fn(); return null; } catch (e) { return e; } };

function makeFactions(n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const preset = HF.PRESETS[k % HF.PRESETS.length];
    out.push({
      name: 'F' + k, color: HF.COLORS[k], crest: HF.CRESTS[k], human: k === 0,
      alma_path: preset.alma_path, arma_path: preset.arma_path, victoria_path: preset.victoria_path
    });
  }
  return out;
}
function newGame(seed, n) {
  return HF.newGame({
    R: 8, seed: seed || 1234, biome: 'plains', fog: 'NONE', difficulty: 'normal',
    factions: makeFactions(n || 4)
  });
}
function play(g, turns) {
  const errors = [];
  for (let t = 0; t < turns; t++) {
    try { HF.endTurn(g, HF.aiPlay); }
    catch (e) { errors.push({ turn: g.turn, msg: e.message }); break; }
  }
  return errors;
}
const isNumMap = m => m instanceof Map && Array.from(m.keys()).every(k => typeof k === 'number');

// =====================================================================
// 1. Estado inicial
// =====================================================================
console.log('--- 1. Estado inicial ---');
let g = newGame();
ok(g.treaties instanceof Map, 'g.treaties es un Map');
ok(g.diplomacyConfig && g.diplomacyConfig.nap && g.diplomacyConfig.nap.maxDuration === 30,
  'lee HF.CFG.diplomacy (antes HF.CFG.DIPLOMACY no existía y quedaba {})');
ok(g.f.every(f => isNumMap(f.diplomacy.threatMap)), 'threatMap es Map en todas las facciones');
ok(g.f.every(f => isNumMap(f.diplomacy.trustScores)), 'trustScores es Map en todas las facciones');
ok(g.f.every(f => Array.isArray(f.treaties) && Array.isArray(f.economy.activeLoans)),
  'treaties y economy.activeLoans son arrays');
ok(typeof HF.dipError === 'function' && Object.keys(HF.dipFaults()).length === 0, 'sin fallos registrados al crear');

// =====================================================================
// 2. Tanda larga de IA
// =====================================================================
console.log('--- 2. 60 turnos de IA ---');
let errors = [];
let maxActive = 0;
for (let t = 0; t < 60 && !errors.length; t++) {
  errors = play(g, 1);
  maxActive = Math.max(maxActive, HF.Diplomacy.getAllActive(g).length);
}
ok(errors.length === 0, '60 turnos sin excepciones' + (errors[0] ? ' (' + errors[0].msg + ')' : ''));
ok(Object.keys(HF.dipFaults()).length === 0, 'ningún fallo interno de diplomacia (' + JSON.stringify(HF.dipFaults()) + ')');
ok(g.turn === 61, 'el turno avanza (' + g.turn + ')');
const signed = (g.diplomacyLog || []).filter(e => e.type === 'signed').length;
ok(signed > 0, 'la IA firma tratados de verdad (' + signed + ' firmados)');
const activeAny = HF.Diplomacy.getAllActive(g);
ok(maxActive > 0, 'hubo tratados activos durante la tanda (máx ' + maxActive +
  '; al T61 quedan ' + activeAny.length + ', pueden haber expirado)');
ok(g.treaties.size <= 48, 'el número de tratados está acotado (' + g.treaties.size + ')');
ok(g.f.every(f => f.treaties.length <= 8), 'cada facción respeta el tope de tratados');
ok(g.loanMarket.requests.length <= 8 && g.loanMarket.offers.length <= 8, 'mercado de préstamos acotado');
ok(g.f.every(f => isNumMap(f.diplomacy.threatMap)), 'los threatMap siguen siendo Maps tras 60 turnos');

// =====================================================================
// 3. Guardar y reanudar
// =====================================================================
console.log('--- 3. Serializar / deserializar ---');
const threatBefore = HF.Diplomacy.threatOf(g, 1, 0);
const blob = JSON.parse(JSON.stringify(HF.serialize(g)));
ok(blob.diplomacy && blob.diplomacy.version === 3, 'el guardado usa la versión 3');
ok(blob.diplomacy.treaties.every(([, t]) => Array.isArray(t.factions)), 'las facciones viajan como array, no como Set');
let g2 = null;
const de = seq(0, () => { g2 = HF.deserialize(blob); });
ok(de === null && !!g2, 'deserializa sin lanzar' + (de ? ' (' + de.message + ')' : ''));
if (g2) {
  ok(isNumMap(g2.f[1].diplomacy.threatMap), 'threatMap restaurado como Map');
  ok(g2.f[1].diplomacy.threatMap.get(0) === threatBefore,
    'conserva el valor de amenaza con clave numérica (' + threatBefore + ' → ' +
    g2.f[1].diplomacy.threatMap.get(0) + ')');
  ok(g2.f.every(f => Array.isArray(f.treaties)), 'treaties restaurado como array');
  let anySet = false;
  for (const t of g2.treaties.values()) if (t.factions instanceof Set) anySet = true;
  ok(!anySet, 'ningún tratado conserva un Set en factions');
  ok(g2.f.every(f => f.economy && isNumMap(f.diplomacy.trustScores)), 'economía y confianza restauradas');
  const e2 = play(g2, 15);
  ok(e2.length === 0, '15 turnos tras reanudar sin errores' + (e2[0] ? ' (' + e2[0].msg + ')' : ''));
  ok(typeof HF.canUndo(g2) === 'boolean', 'la partida reanudada es jugable');
}

// =====================================================================
// 4. Undo
// =====================================================================
console.log('--- 4. Deshacer (snapshot JSON) ---');
let g3 = newGame(77);
play(g3, 6);
const threatU = HF.Diplomacy.threatOf(g3, 2, 1);
// Réplica exacta del snapshot del motor (engine.js · snap)
g3.undo.push(JSON.stringify({
  cells: g3.cells.map(c => c && Object.assign({}, c)),
  f: g3.f.map(f => HF.Diplomacy.plainFaction(f)),
  stat: g3.stat, fogMap: null, rl: null
}));
const un = seq(0, () => { ok(HF.undo(g3), 'HF.undo devuelve true'); });
ok(un === null, 'HF.undo no lanza' + (un ? ' (' + un.message + ')' : ''));
ok(g3.f.every(f => isNumMap(f.diplomacy.threatMap)), 'tras deshacer, threatMap vuelve a ser Map');
ok(HF.Diplomacy.threatOf(g3, 2, 1) === threatU, 'las amenazas sobreviven al undo');
const e3 = play(g3, 4);
ok(e3.length === 0, '4 turnos tras deshacer sin el error de threatMap' + (e3[0] ? ' (' + e3[0].msg + ')' : ''));

// =====================================================================
// 5. Estado heredado (objetos planos y partida v1)
// =====================================================================
console.log('--- 5. Compatibilidad con estados antiguos ---');
let g4 = newGame(99);
g4.f[1].diplomacy.threatMap = { 0: 55 };
g4.f[1].diplomacy.trustScores = { 0: 20 };
ok(HF.Diplomacy.threatOf(g4, 1, 0) === 55, 'lee un threatMap plano heredado (55)');
ok(HF.Diplomacy.trustOf(g4, 1, 0) === 20, 'lee un trustScores plano heredado (20)');
const e4 = play(g4, 6);
ok(e4.length === 0, '6 turnos con estado heredado sin errores' + (e4[0] ? ' (' + e4[0].msg + ')' : ''));
ok(isNumMap(g4.f[1].diplomacy.threatMap), 'el estado heredado se migra a Map');

const v1 = JSON.parse(JSON.stringify(HF.serialize(newGame(5))));
delete v1.diplomacy;
delete v1.diplomacyLog;
for (const f of v1.f) { delete f.diplomacy; delete f.treaties; delete f.treatyHistory; delete f.economy; }
let g5 = null;
const de5 = seq(0, () => { g5 = HF.deserialize(v1); });
ok(de5 === null && !!g5, 'carga una partida v1 (sin diplomacia)' + (de5 ? ' (' + de5.message + ')' : ''));
if (g5) {
  ok(g5.treaties instanceof Map && g5.f.every(f => isNumMap(f.diplomacy.threatMap) && f.economy),
    'la partida v1 recibe diplomacia y economía válidas');
  const e5 = play(g5, 8);
  ok(e5.length === 0, '8 turnos tras migrar v1 sin errores' + (e5[0] ? ' (' + e5[0].msg + ')' : ''));
}

// =====================================================================
// 6. Negociación real y Pacto Sagrado (frontera adyacente de verdad)
// =====================================================================
console.log('--- 6. Propuestas, aceptación y bloqueo de ataques ---');
// Par de casillas llanas vecinas: al asignarles dueños 0/1 hay frontera real
// (antes se firmaba entre capitales lejanas y no había frontera que sellar,
// así que "la frontera queda sellada" fallaba o se omitía según la semilla).
function borderPair(g) {
  for (const c of g.cells) {
    if (!c || c.t !== HF.T.LLANO || c.cap || c.u) continue;
    for (const nb of HF.nbs(g, c.i)) {
      const n = g.cells[nb];
      if (n && n.t === HF.T.LLANO && !n.cap && !n.u) return [c, n];
    }
  }
  return null;
}
function adjacentOwners(g, a, b) {
  let k = 0;
  for (const c of g.cells) {
    if (!c || (c.o !== a && c.o !== b)) continue;
    for (const nb of HF.nbs(g, c.i)) {
      const n = g.cells[nb];
      if (n && (n.o === a || n.o === b) && n.o !== c.o) k++;
    }
  }
  return k;
}
// Rival claramente proclive (confianza 95, sin amenaza): la aceptación es
// determinista (willingness >= 90), no depende de la semilla.
function signNAP(g) {
  g.f[1].diplomacy.trustScores.set(0, 95);
  g.f[1].diplomacy.threatMap.clear();
  g.f[1].economy.net.gold = -60;
  return HF.Diplomacy.proposeTreaty(g, 0, 1, HF.TREATY_TYPES.NAP, {
    duration: 10, borderLock: true, visionSharing: true, breakPenalty: 0
  });
}

let g6 = newGame(2024);
const pair6 = borderPair(g6);
ok(!!pair6, 'hay un par de casillas vecinas para la frontera');
const [cellA, cellB] = pair6;
cellA.o = 0; cellB.o = 1;
HF.Diplomacy.ensureCells(g6);
ok(adjacentOwners(g6, 0, 1) > 0, 'los territorios 0 y 1 se tocan antes de firmar');
ok(HF.canStep({ type: 'INF' }, cellB, g6.f[0]) && HF.canStep({ type: 'INF' }, cellA, g6.f[1]),
  'antes de firmar, canStep deja cruzar la frontera');
const prop = signNAP(g6);
ok(prop.success === true, 'la propuesta se crea');
ok(prop.status === 'active', 'la IA acepta el PNA (estado: ' + prop.status + ')');
ok(HF.Diplomacy.hasActiveNAP(g6, 0, 1), 'el PNA queda activo');
const atk = HF.Diplomacy.canAttack(g6, 0, 1, cellA.i, cellB.i);
ok(atk.allowed === false, 'el Pacto Sagrado bloquea el ataque');
ok(/Pacto|PNA/.test(atk.reason), 'el motivo explica el tratado (' + atk.reason + ')');
ok(cellA.borderControl.napLocked && cellB.borderControl.napLocked,
  'la frontera real queda sellada en ambas casillas');
ok(!HF.canStep({ type: 'INF' }, cellB, g6.f[0]) && !HF.canStep({ type: 'INF' }, cellA, g6.f[1]),
  'canStep bloquea cruzar la frontera sellada en ambos sentidos');
const bef = HF.Diplomacy.threatOf(g6, 0, 1);
HF.Diplomacy.updateThreatMap(g6, 0, true);
ok(HF.Diplomacy.threatOf(g6, 0, 1) <= bef + 1, 'el PNA reduce la amenaza percibida');
ok(HF.Diplomacy.breakTreaty(g6, prop.treatyId, 0).success === false,
  'un Pacto Sagrado no se puede romper');
ok(cellA.borderControl.napLocked && cellB.borderControl.napLocked,
  'el intento de ruptura no desella la frontera');

// 6b. Firmar SIN frontera y tocarse después: la expansión (reclutar en una
// casilla neutral pegada al socio del PNA) debe re-sellar en el acto.
console.log('--- 6b. Territorios que se tocan tras firmar el PNA ---');
let g6b = newGame(2025);
ok(adjacentOwners(g6b, 0, 1) === 0, 'al firmar, los territorios 0 y 1 aún no se tocan');
const propB = signNAP(g6b);
ok(propB.status === 'active', 'PNA firmado sin frontera común');
ok(!g6b.cells.some(c => c && c.borderControl && c.borderControl.napLocked),
  'sin frontera común no hay casillas selladas');
// Casilla neutral llana pegada a territorio del socio (1), con un vecino
// convertible en ciudad propia (0) abastecida desde la que reclutar en ella.
let found6b = null;
for (const A of g6b.cells) {
  if (!A || A.o !== -1 || A.t !== HF.T.LLANO || A.u || A.b === HF.B.ARBOL || A.trap != null) continue;
  const nbs = HF.nbs(g6b, A.i).map(i => g6b.cells[i]).filter(Boolean);
  const B = nbs.find(n => n.o === 1 && n.t === HF.T.LLANO);
  const C = nbs.find(n => n !== B && n.t === HF.T.LLANO && !n.cap);
  if (B && C) { found6b = { A, B, C }; break; }
}
ok(!!found6b, 'hay casilla neutral de expansión pegada al socio del PNA');
if (found6b) {
  const { A, B, C } = found6b;
  C.o = 0; C.b = HF.B.CIUDAD; C.cap = 0; C.u = null;
  HF.supply(g6b);
  for (const k in g6b.f[0].stock) {
    g6b.f[0].stock[k].gold = 500; g6b.f[0].stock[k].food = 500;
    g6b.f[0].stock[k].wood = 500; g6b.f[0].stock[k].iron = 500;
  }
  g6b.cur = 0;
  ok(HF.recruitCells(g6b, 'INF').indexOf(A.i) >= 0, 'la casilla neutral es reclutable (expansión real)');
  ok(HF.canStep({ type: 'INF' }, B, g6b.f[0]), 'antes de expandirse, canStep aún deja pisar al socio');
  const rec = HF.recruit(g6b, 'INF', A.i);
  ok(rec.ok === true && A.o === 0, 'reclutar ocupa la casilla neutral (los territorios ya se tocan)');
  ok(A.borderControl.napLocked && B.borderControl.napLocked,
    'la nueva frontera se sella en el acto, sin esperar al turno siguiente');
  ok(!HF.canStep({ type: 'INF' }, B, g6b.f[0]) && !HF.canStep({ type: 'INF' }, A, g6b.f[1]),
    'canStep bloquea la frontera recién creada en ambos sentidos');
}

// =====================================================================
// 7. Comercio: rutas y transferencia real
// =====================================================================
console.log('--- 7. Comercio ---');
let g7 = newGame(4242);
for (const f of g7.f) { f.diplomacy.trustScores.set(0, 90); f.diplomacy.trustScores.set(1, 90); }
g7.f[1].economy.net.food = -20;
g7.f[0].economy.net.gold = -20;
g7.f[0].stock[Object.keys(g7.f[0].stock)[0]].food = 200;
const trade = HF.Diplomacy.proposeTreaty(g7, 0, 1, HF.TREATY_TYPES.TRADE, {
  duration: 20,
  routes: [
    { resource: 'food', fromFaction: 0, toFaction: 1, amountPerTurn: 5 },
    { resource: 'gold', fromFaction: 1, toFaction: 0, amountPerTurn: 5 }
  ]
});
ok(trade.success === true, 'propuesta comercial creada');
const tradeT = g7.treaties.get(trade.treatyId);
if (tradeT && tradeT.status === 'active') {
  ok(tradeT.tradeTerms.routes.length >= 1, 'la ruta comercial se establece (' + tradeT.tradeTerms.routes.length + ')');
  ok(tradeT.tradeTerms.routes.every(r => r.routeCells.length > 0), 'cada ruta tiene camino trazado');
  const to = g7.f[1];
  const foodBefore = to.food || 0;
  const key = Object.keys(to.stock)[0];
  const stockBefore = to.stock[key].food || 0;
  HF.Diplomacy.processTradeTransfers(g7);
  ok((to.stock[key].food || 0) > stockBefore,
    'los recursos se transfieren de verdad (' + stockBefore + ' → ' + to.stock[key].food + ')');
  ok(to.food >= foodBefore, 'los totales de la facción se sincronizan');
  // El neto comercial no se multiplica por el número de provincias.
  const nProv = HF.provinces(g7, to).length;
  HF.startTurn(g7, to);
  ok((to.economy.income.food || 0) <= 5 * 3 + 1,
    'el neto comercial se contabiliza una vez por ruta (provincias: ' + nProv + ', income food: ' + to.economy.income.food + ')');
} else {
  console.log('(informativo) comercio rechazado: ' + (trade.message || trade.status));
  ok(true, 'el rechazo tampoco lanza excepciones');
}

// =====================================================================
// 8. Préstamos
// =====================================================================
console.log('--- 8. Préstamos ---');
let g8 = newGame(31337);
HF.Diplomacy._addGold(g8, g8.f[1], 400);
const req = HF.Diplomacy.requestLoan(g8, 0, 40, 0.2, 'development');
ok(req.success === true, 'solicitud de préstamo publicada');
const made = HF.Diplomacy.processLoanMarket(g8);
ok(made > 0, 'el mercado financia la solicitud (' + made + ')');
const loan = Array.from(g8.treaties.values()).find(t => t.type === HF.TREATY_TYPES.LOAN && t.status === 'active');
ok(!!loan, 'existe un contrato de préstamo activo');
if (loan) {
  ok(g8.f[0].economy.activeLoans.indexOf(loan.id) >= 0, 'el prestatario registra el préstamo');
  const lenderKey = Object.keys(g8.f[1].stock)[0];
  const borrowed = g8.f[0].stock[Object.keys(g8.f[0].stock)[0]].gold || 0;
  ok(borrowed >= 0, 'el oro del prestatario es válido (' + borrowed + ')');
  const beforeBorrower = HF.Diplomacy._stockGold(g8.f[0]);
  const beforeLender = g8.f[1].stock[lenderKey].gold || 0;
  const owed = loan.loanTerms.totalOwed;
  const pay = HF.Diplomacy.processLoanPayments(g8, 0);
  ok(pay.paid > 0, 'se cobra la cuota del préstamo (' + pay.paid + ')');
  ok(HF.Diplomacy._stockGold(g8.f[0]) <= beforeBorrower - pay.paid + 0.001,
    'el prestatario paga exactamente una cuota');
  ok((g8.f[1].stock[lenderKey].gold || 0) >= beforeLender, 'el prestamista recibe el pago');
  ok(owed > 0 && loan.loanTerms.totalOwed < owed, 'la deuda baja con el pago');
}

// 8b. Préstamo vía tratado: el principal se entrega al aceptar.
// Regresión 30-12-2026: _accept solo registraba la deuda (_activateLoan
// sin transferencia) y luego se cobraban cuotas por un oro nunca
// entregado; el mercado (_createLoan) sí transfería. Ahora ambos mueven
// el principal una sola vez y las cuotas devuelven principal + interés.
console.log('--- 8b. Préstamo vía tratado ---');
{
  const gt = newGame(777);
  gt.f[1].human = true; // respuesta manual: sin resolución automática IA
  HF.Diplomacy._addGold(gt, gt.f[1], 400);
  const lenderBefore = HF.Diplomacy._stockGold(gt.f[1]);
  const borrowerBefore = HF.Diplomacy._stockGold(gt.f[0]);
  const prop = HF.Diplomacy.proposeTreaty(gt, 0, 1, HF.TREATY_TYPES.LOAN,
    { amount: 80, rate: 0.1, turns: 10, lender: 1, borrower: 0, duration: 10 });
  ok(prop.success && prop.status === 'negotiating', 'tratado de préstamo propuesto, pendiente');
  ok(HF.Diplomacy._stockGold(gt.f[1]) === lenderBefore &&
     HF.Diplomacy._stockGold(gt.f[0]) === borrowerBefore,
    'proponer no mueve oro: el principal se entrega al aceptar');
  const resp = HF.Diplomacy.respondToTreaty(gt, prop.treatyId, 1, 'accept');
  const t = gt.treaties.get(prop.treatyId);
  ok(resp.success && resp.status === 'active' && !!t, 'tratado de préstamo aceptado y activo');
  ok(HF.Diplomacy._stockGold(gt.f[1]) === lenderBefore - 80,
    'el prestamista entrega el principal (80)');
  ok(HF.Diplomacy._stockGold(gt.f[0]) === borrowerBefore + 80,
    'el prestatario recibe el principal (80)');
  ok(t && t.loanTerms.principalTransferred === true && t.loanTerms.totalOwed === 160,
    'deuda = principal + interés simple (80 × (1+0.1×10) = 160)');
  // Idempotente: reenganchar (deserializar) no vuelve a transferir.
  const gt2 = HF.deserialize(JSON.parse(JSON.stringify(HF.serialize(gt))));
  ok(HF.Diplomacy._stockGold(gt2.f[1]) === lenderBefore - 80 &&
     HF.Diplomacy._stockGold(gt2.f[0]) === borrowerBefore + 80,
    'guardar/cargar no duplica la entrega del principal');
  const pay = HF.Diplomacy.processLoanPayments(gt, 0);
  ok(pay.paid === 16 && t.loanTerms.totalOwed === 144,
    'primera cuota 16 devuelve deuda (160 → 144)');
  ok(HF.Diplomacy._stockGold(gt.f[1]) === lenderBefore - 80 + 16,
    'la cuota vuelve al prestamista');
}
{
  // Prestamista sin oro al aceptar: rechazo sin tocar tesorerías.
  const gt = newGame(778);
  gt.f[1].human = true;
  for (const k of Object.keys(gt.f[1].stock)) gt.f[1].stock[k].gold = 5;
  HF.syncTotals(gt.f[1]);
  const lenderBefore = HF.Diplomacy._stockGold(gt.f[1]);
  const borrowerBefore = HF.Diplomacy._stockGold(gt.f[0]);
  const prop = HF.Diplomacy.proposeTreaty(gt, 0, 1, HF.TREATY_TYPES.LOAN,
    { amount: 80, rate: 0.1, turns: 10, lender: 1, borrower: 0, duration: 10 });
  const resp = HF.Diplomacy.respondToTreaty(gt, prop.treatyId, 1, 'accept');
  ok(!resp.success && resp.status === 'rejected',
    'aceptar sin oro para el principal rechaza el tratado');
  ok(HF.Diplomacy._stockGold(gt.f[1]) === lenderBefore &&
     HF.Diplomacy._stockGold(gt.f[0]) === borrowerBefore &&
     gt.f[0].economy.activeLoans.length === 0,
    'el rechazo no mueve oro ni registra deuda');
}

// =====================================================================
// 9. Aislamiento de fallos: el turno nunca se bloquea
// =====================================================================
console.log('--- 9. Un fallo diplomático no detiene el fin de turno ---');
let g9 = newGame(606);
const turnBefore = g9.turn;
const faultsBefore = g9.aiFaults || 0;
const dipBefore = (HF.dipFaults()['threatMap roto a propósito'] || 0);
const realThreat = HF.Diplomacy.updateThreatMap;
HF.Diplomacy.updateThreatMap = () => { throw new Error('threatMap roto a propósito'); };
const crash = seq(0, () => { HF.endTurn(g9, HF.aiPlay); });
HF.Diplomacy.updateThreatMap = realThreat;
ok(crash === null, 'HF.endTurn no propaga la excepción' + (crash ? ' (' + crash.message + ')' : ''));
ok(g9.turn === turnBefore + 1, 'el turno avanza igualmente (' + turnBefore + ' → ' + g9.turn + ')');
ok(g9.aiFaults > faultsBefore, 'el fallo diplomático mueve g.aiFaults (' + faultsBefore + ' → ' + g9.aiFaults + ')');
ok((HF.dipFaults()['threatMap roto a propósito'] || 0) > dipBefore,
  'el fallo queda registrado para diagnóstico en HF.dipFaults()');
ok(g9.aiFaults - faultsBefore === (HF.dipFaults()['threatMap roto a propósito'] || 0) - dipBefore,
  'g.aiFaults y dipFaults cuentan lo mismo (un solo punto de conteo, sin doble)');
const e9 = play(g9, 3);
ok(e9.length === 0, '3 turnos más sin errores tras restaurar la IA');

// =====================================================================
// 10. Pantalla (DOM simulado de verdad: botones enlazados, no solo HTML)
// =====================================================================
console.log('--- 10. Pantalla de diplomacia ---');
// Elemento mínimo pero honesto: al asignar innerHTML se parsean los
// button/select/input reales del HTML generado (id, data-*, value, checked)
// y querySelector(All) busca sobre ellos. Así bindPanel enlaza los botones
// de verdad y pulsar uno ejecuta su onclick, igual que en el navegador.
// (Antes el host era un objeto sin querySelector: bindPanel lanzaba, el
// catch lo registraba en dipFaults y la sección pasaba mirando solo el HTML.)
function fakeEl(html) {
  const el = {
    nodeType: 1, _html: '', _kids: [], dataset: {}, onclick: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const m = sel.match(/^#([\w-]+)$/) || sel.match(/^\[data-([\w-]+)(?:="([^"]*)")?\]$/);
      if (!m) return [];
      if (sel[0] === '#') return this._kids.filter(k => k.id === m[1]);
      const key = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return this._kids.filter(k => k.dataset[key] != null && (m[2] == null || k.dataset[key] === m[2]));
    },
    click() { if (typeof this.onclick === 'function') this.onclick(); }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html; },
    set(v) {
      this._html = String(v); this._kids = [];
      const tagRe = /<(button|select|input)\b([^>]*)>/g;
      let t;
      while ((t = tagRe.exec(this._html))) {
        const kid = fakeEl('');
        kid.tagName = t[1].toUpperCase();
        const attrs = t[2];
        const id = attrs.match(/\bid="([^"]*)"/); if (id) kid.id = id[1];
        const val = attrs.match(/\bvalue="([^"]*)"/); kid.value = val ? val[1] : '';
        kid.checked = /\bchecked\b/.test(attrs);
        const dre = /\bdata-([\w-]+)="([^"]*)"/g; let d;
        while ((d = dre.exec(attrs))) {
          kid.dataset[d[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = d[2];
        }
        // Un <select> vale su primera opción (o la marcada selected).
        if (kid.tagName === 'SELECT') {
          const rest = this._html.slice(tagRe.lastIndex).split('</select>')[0];
          const opts = Array.from(rest.matchAll(/<option\b([^>]*)>/g));
          const sel = opts.find(o => /\bselected\b/.test(o[1])) || opts[0];
          const ov = sel && sel[1].match(/\bvalue="([^"]*)"/);
          kid.value = ov ? ov[1] : '';
        }
        this._kids.push(kid);
      }
    }
  });
  if (html) el.innerHTML = html;
  return el;
}
// HF.modal/HF.closeModal/HF.toast como en el juego: modal pinta el HTML en un
// elemento y llama al callback que enlaza sus botones.
const modals = [];
let modalClosed = 0;
HF.toast = () => { };
HF.closeModal = () => { modalClosed++; };
HF.modal = (html, cb) => {
  const m = fakeEl(html);
  modals.push(m);
  if (cb) cb(m);
  return m;
};

const g10 = newGame(808);
play(g10, 20);
const dipFaultsBefore10 = JSON.stringify(HF.dipFaults());
const host = fakeEl('');
const uiErr = seq(0, () => HF.DiplomacyUI.renderDiplomacyPanel(g10, 0, host));
ok(uiErr === null, 'el panel se genera sin lanzar' + (uiErr ? ' (' + uiErr.message + ')' : ''));
ok(/dip-panel/.test(host.innerHTML) && /Diplomacia/.test(host.innerHTML), 'el HTML del panel se construye');
ok(/Relaciones/.test(host.innerHTML) && /Tratados activos/.test(host.innerHTML), 'incluye relaciones y tratados');
const napBtns = host.querySelectorAll('[data-act="nap"]');
ok(napBtns.length > 0, 'hay botones de proponer PNA en el panel (' + napBtns.length + ')');
ok(napBtns.every(b => typeof b.onclick === 'function'),
  'bindPanel enlazó los botones PNA de verdad (onclick asignado)');
ok(host.querySelectorAll('[data-act]').every(b => typeof b.onclick === 'function'),
  'todos los botones data-act del panel están enlazados');
const closeBtn = host.querySelector('#dipClose');
ok(!!closeBtn && typeof closeBtn.onclick === 'function', 'el botón de cerrar está enlazado');
// Pulsar "Proponer PNA" debe abrir el formulario de propuesta vía HF.modal.
const modalsBefore = modals.length;
napBtns[0].click();
ok(modals.length === modalsBefore + 1, 'pulsar PNA abre un modal (HF.modal llamado)');
const form = modals[modals.length - 1];
ok(!!form.querySelector('#dipTarget') && !!form.querySelector('#dipSend'),
  'el modal es el formulario de propuesta (objetivo + enviar)');
ok(typeof form.querySelector('#dipSend').onclick === 'function' &&
   typeof form.querySelector('#dipCancel').onclick === 'function',
  'los botones del formulario están enlazados');
// Cancelar cierra y reabre el panel de diplomacia.
form.querySelector('#dipCancel').click();
ok(modalClosed > 0 && modals.length === modalsBefore + 2 &&
   /dip-panel/.test(modals[modals.length - 1].innerHTML),
  'cancelar cierra el formulario y vuelve al panel');
ok(JSON.stringify(HF.dipFaults()) === dipFaultsBefore10,
  'la pantalla no registró ningún fallo interno (dipFaults sin cambios)');

// Overlay PNA sobre frontera real sellada (partida fresca determinista).
let strokes = 0;
const ctx = {
  save() { }, restore() { }, setLineDash() { }, beginPath() { }, moveTo() { }, lineTo() { },
  closePath() { strokes++; }, stroke() { }, fill() { }, fillRect() { }, fillText() { },
  measureText: () => ({ width: 8 }),
  createLinearGradient: () => ({ addColorStop() { } })
};
const g10b = newGame(809);
const pair10 = borderPair(g10b);
pair10[0].o = 0; pair10[1].o = 1;
const prop10 = signNAP(g10b);
ok(prop10.status === 'active' && pair10[0].borderControl.napLocked,
  'PNA con frontera real para el overlay');
const board = {
  colors: g10b.f.map(f => f.color), size: 24, cam: { z: 1 }, W: 900, H: 700, fogMap: null,
  pos: c => [c.q * 10, c.r * 10], toScreen: (x, y) => [x + 400, y + 300]
};
const ov = seq(0, () => HF.DiplomacyUI.drawNAPBorderOverlay(g10b, ctx, board));
ok(ov === null, 'el overlay PNA se pinta sin lanzar' + (ov ? ' (' + ov.message + ')' : ''));
ok(strokes > 0, 'el overlay dibuja las fronteras selladas (' + strokes + ' hexágonos)');

// =====================================================================
// Resumen
// =====================================================================
console.log(fail ? 'CON FALLOS (' + fail + ')' : 'TODO OK');
process.exit(fail ? 1 : 0);
