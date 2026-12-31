'use strict';
// Reto diario como pool de tipos: los problemas base no tienen botón ni
// pantalla aparte; salen dentro del reto diario (ciclo de 3 días: dos
// problemas y una partida clásica), rotando sin repetirse hasta agotarse,
// con intento oficial, medalla por límite y turnos del intento.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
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
    'progress.js', 'i18n.js', 'names.js', 'replay.js', 'problems-base.js', 'problems.js'];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.HF;
}

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };
const keyOf = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

const HF = load();
const base = HF.problems.base();
ok(base.length === 13, 'base de 13 problemas en el pool');
ok(base.filter(p => p.objective.kind === 'capital').length >= 1, 'pool con problema de capital');

// Sin botón ni pantalla aparte.
const screens = fs.readFileSync(path.join(__dirname, '..', 'js', 'screens.js'), 'utf8');
const problems = fs.readFileSync(path.join(__dirname, '..', 'js', 'problems.js'), 'utf8');
ok(!screens.includes('id="problems"') && !screens.includes("go('problems')"), 'hub sin botón Problemas');
ok(!problems.includes("screen('problems'"), 'sin pantalla de problemas');
ok(screens.includes('probCode') && screens.includes('openCode'), 'pegar enlace/código dentro del reto diario');

// Pool en 19 días: 11 problemas sin repetirse, 6 clásicas y 2 días de
// crear (1 y 16 de enero pisan el ciclo problema/clásica).
const start = new Date(2026, 11, 30);
let nProblem = 0, nClassic = 0, nCreate = 0;
const seen = new Map();
for (let i = 0; i < 19; i++) {
  const d = new Date(start); d.setDate(d.getDate() + i);
  const ch = HF.dailyChallenge(keyOf(d));
  if (ch.kind === 'problem') { nProblem++; seen.set(ch.problem.id, (seen.get(ch.problem.id) || 0) + 1); }
  else if (ch.kind === 'create') { nCreate++; }
  else { nClassic++; ok(ch.spec && ch.spec.mode === 'daily' && ch.spec.goal.type === 'conquer', 'clásica ' + ch.key + ' es conquista diaria'); }
}
ok(nProblem === 11 && nClassic === 6 && nCreate === 2,
  'ciclo 19 días: ' + nProblem + ' problemas, ' + nClassic + ' clásicas, ' + nCreate + ' de crear');
ok(seen.size === 11 && [...seen.values()].every(v => v === 1), 'los problemas del ciclo rotan sin repetirse');

// Determinista por fecha y el reto puede salir problema.
ok(HF.dailyChallenge(20261230).kind === 'problem', '2026-12-30 sale problema: ' + HF.dailyChallenge(20261230).name);
ok(HF.dailyChallenge(20261231).kind === 'conquer', '2026-12-31 sale partida clásica');
ok(HF.dailyChallenge(20261230).problem.id === HF.dailyChallenge(new Date(2026, 11, 30)).problem.id, 'misma fecha, mismo problema');

// Problema diario: modo diario, meta diaria y resultado oficial con
// turnos del intento (no el turno absoluto de la posición).
const store = {};
HF.store = { get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; }, del: k => { delete store[k]; } };
let submitted = null;
HF.cloud = { playerId: () => 'test', submitDailyScore: s => { submitted = s; return Promise.resolve({ ok: true }); },
  saveProfileCloud: () => Promise.resolve() };
const ch = HF.dailyChallenge(20261230);
const g = HF.problems.makeGame(ch.problem, { daily: ch.key });
ok(g.mode === 'daily' && g.meta.daily === ch.key && g.meta.problem === true, 'problema diario en modo diario');
ok(g.goal.type === 'problem' && !g.over, 'objetivo de problema vivo');
const startTurn = g.goal.startTurn;
g.turn = startTurn + 1; // resuelto en 2 turnos del intento
g.over = { won: true, winner: 0, reason: 'test', turn: g.turn };
const res = HF.recordResult(g);
ok(res.official === true && res.turnsUsed === 2, 'oficial con turnos del intento (' + res.turnsUsed + ')');
ok(!!res.medal && res.medal === HF.dailyMedal(g, 2), 'medalla según límite: ' + res.medal);
const d = HF.dailyState();
ok(d.attempts === 1 && d.best === 2 && d.history[0].kind === 'problem' && d.history[0].problemId === ch.problem.id,
  'historial diario guarda el problema');
ok(submitted && submitted.date_key === ch.key && submitted.turns === 2, 'ranking diario recibe turnos del intento');

// Segundo intento el mismo día: práctica, no oficial.
const g2 = HF.problems.makeGame(ch.problem, { daily: ch.key });
g2.over = { won: true, winner: 0, reason: 'test', turn: g2.turn };
ok(HF.recordResult(g2).official === false, 'segundo intento es práctica');

// Problema compartido por enlace: no es diario y no cuenta oficial.
const shared = HF.problems.makeGame(ch.problem);
ok(shared.mode === 'problem' && !shared.meta.daily, 'problema compartido fuera del diario');

// El problema sobrevive a guardar/reanudar (para compartir tras reanudar).
const resumed = HF.deserialize(JSON.parse(JSON.stringify(HF.serialize(g))));
ok(resumed._problem && resumed._problem.id === ch.problem.id, '_problem persiste en el guardado');
ok(resumed.mode === 'daily' && resumed.meta.daily === ch.key, 'guardado conserva el diario');

console.log(fail ? 'CON FALLOS: ' + fail : 'TODO OK');
process.exit(fail ? 1 : 0);
