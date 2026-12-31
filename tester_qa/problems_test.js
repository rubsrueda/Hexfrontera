'use strict';
// Problemas (fase 3.2): formato, posición reconstruida exacta, objetivo
// evaluado solo desde el inicio del intento, resultado verificable por
// replay y base medida en banda (ni trivial ni imposible para la IA).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(withBase) {
  const sandbox = {
    console: { log() {}, error: console.error }, HF: {}, Date, Math, JSON, Map, Set,
    Int8Array, Uint8Array, Array, Object, String, Number, Boolean, Error,
    setTimeout, clearTimeout, Buffer, Blob, Response, CompressionStream, DecompressionStream,
    btoa, atob, navigator: { language: 'es' }, localStorage: null,
    location: { protocol: 'https:', hostname: 'federati.org', origin: 'https://federati.org', pathname: '/' },
    document: { addEventListener() {}, visibilityState: 'visible' }
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const files = ['util.js', 'config.js', 'data.js', 'mapgen.js', 'engine.js',
    'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'agent-api.js',
    'progress.js', 'i18n.js', 'names.js', 'replay.js'];
  if (withBase) files.push('problems-base.js');
  files.push('problems.js');
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.HF;
}

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };

const tribe = { name: 'Kragor', color: '#3b82f6', crest: 'c01', human: true,
  alma_path: ['A1', 'A1.1', 'A1.1.1'], arma_path: ['B1', 'B1.1', 'B1.1.1'],
  victoria_path: ['C1', 'C1.3', 'C1.3.1'] };
const rival = Object.assign({}, tribe, { name: 'Rojos', color: '#ef4444', crest: 'c05', human: false });

(async () => {
  // --- Posición sintética: endeudada, objetivo salir de la deuda ---
  const HF = load(false);
  const g = HF.newGame({ mode: 'skirmish', seed: 42, R: 8, biome: 'forest', fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {},
    startRes: { gold: 60, food: 50, wood: 40 }, factions: [tribe, rival] });
  const cap = g.cells.find(c => c && c.cap && c.o === 0);
  ok(HF.loan(g, cap.i).ok, 'préstamo en la capital');
  for (let t = 0; t < 7 && !g.over; t++) { g.cur = 0; HF.aiPlay(g, 0); HF.endTurn(g, HF.aiPlay); }
  const loanTurns = g.f[0].loan ? g.f[0].loan.turns : 0;
  ok(loanTurns > 0, 'la posición nace endeudada (' + loanTurns + ' cuotas)');
  const problem = HF.problems.fromGame(g, { kind: 'debt', limit: loanTurns + 1 },
    { id: 'test-debt', title: 'Salir del agujero', author: 'ia' });
  ok(!HF.problems.validate(problem), 'formato válido');
  ok(HF.problems.objectiveText(problem).indexOf('deuda') >= 0, 'objetivo enunciado sin solución');

  // Abrir reconstruye la posición exacta y no resuelve antes de empezar.
  const attempt = HF.problems.makeGame(problem);
  ok(attempt.turn === g.turn, 'turno de la posición reconstruido');
  ok(HF.problemDebt(attempt, 0) === HF.problemDebt(g, 0), 'deuda reconstruida exacta');
  ok(!attempt.over && HF.problemResult(attempt).done === false, 'no resuelto al abrir');
  ok(attempt.replayLog.length === problem.position.log.length, 'log previo conservado para verificar');

  // Jugar el intento (IA en el asiento del jugador) y verificar por replay.
  let guard = 0;
  while (!attempt.over && guard++ < 20) {
    attempt.cur = 0; HF.aiPlay(attempt, 0); HF.checkEnd(attempt);
    if (!attempt.over) HF.endTurn(attempt, HF.aiPlay);
  }
  const res = HF.problemResult(attempt);
  ok(!!attempt.over && res.done, 'el intento termina con resultado (' + attempt.over.reason + ')');
  ok(res.turnsUsed >= 1 && res.turnsUsed <= res.limit, 'turnos usados dentro del límite');
  const payload = HF.replayPayload(attempt);
  const H = load(false);
  const sim = H.replayStart(JSON.parse(JSON.stringify(payload)));
  let errors = 0;
  for (const t of payload.log) { try { H.replayApply(sim, t); } catch (e) { errors++; } }
  ok(errors === 0, 'resultado verificable: replay 0 errores (' + payload.log.length + ' acciones)');
  ok(!!sim.over && sim.over.won === attempt.over.won, 'el replay da el mismo resultado');

  // Código de enlace: ida y vuelta.
  const code = await HF.problems.encode(problem);
  ok(code[0] === 'z' && code.length < 20000, 'código comprimido apto para enlace corto (' + code.length + ' chars)');
  const back = await HF.problems.decode('#problema=' + code);
  ok(back.id === problem.id && back.objective.kind === 'debt', 'código ida y vuelta');

  // Objetivos: capital/ciudad solo cuentan desde startTurn.
  const HF2 = load(false);
  const g2 = HF2.newGame({ mode: 'skirmish', seed: 7, R: 8, biome: 'plains', fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {},
    startRes: { gold: 60, food: 50, wood: 40 }, factions: [tribe, rival] });
  const rcap = g2.cells.find(c => c && c.cap && c.o === 1);
  g2.goal = { type: 'problem', kind: 'capital', cell: rcap.i, limit: 3, startTurn: g2.turn + 5 };
  rcap.o = 0; // conquistada "antes" de empezar: no debe contar
  ok(HF2.problemEvaluate(g2).done === false, 'objetivo no cuenta antes de startTurn');
  g2.goal.startTurn = g2.turn;
  ok(HF2.problemEvaluate(g2).solved === true, 'capital conquistada resuelve');
  g2.turn += 10;
  ok(HF2.problemEvaluate(g2).solved === false, 'fuera de límite no resuelve');

  // --- Base medida: en banda, variada y reconstruible ---
  const HB = load(true);
  const base = HB.problems.base();
  ok(base.length >= 13, 'base con ' + base.length + ' problemas');
  const kinds = new Set(base.map(p => p.objective.kind));
  ok(kinds.size >= 4 && kinds.has('capital'), 'tipos variados con capital: ' + [...kinds].join(','));
  for (const p of base) {
    ok(!HB.problems.validate(p), p.id + ' válido');
    ok(p.difficulty.solveRate > 0 && p.difficulty.solveRate < 1,
      p.id + ' en banda (' + Math.round(p.difficulty.solveRate * 100) + '%, ' + p.difficulty.label + ')');
    const gg = HB.problems.makeGame(p);
    ok(!gg.over && gg.goal.startTurn === gg.turn, p.id + ' abre en su posición');
  }

  console.log(fail ? 'CON FALLOS: ' + fail : 'TODO OK');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
