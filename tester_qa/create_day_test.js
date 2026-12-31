'use strict';
// Reto de crear (días 1 y 16) dentro del reto diario, publicación
// preparada con cola local y editor como problema.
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
    document: { addEventListener() {}, visibilityState: 'visible', querySelector: () => null }
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const files = ['util.js', 'config.js', 'data.js', 'mapgen.js', 'engine.js',
    'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'agent-api.js',
    'progress.js', 'i18n.js', 'names.js', 'replay.js', 'problems-base.js', 'problems.js'];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox, { filename: f });
  }
  sandbox.HF.screen = () => {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'editor.js'), 'utf8'),
    sandbox, { filename: 'editor.js' });
  return sandbox.HF;
}

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };

(async () => {
  const HF = load();
  const store = {};
  HF.store = { get: (k, d) => (k in store ? store[k] : d),
    set: (k, v) => { store[k] = v; return true; }, del: k => { delete store[k]; } };

  // Días de crear: 1 y 16, dentro del diario, sin botón ni pantalla aparte.
  ok(HF.isCreateDay(20270101) && HF.isCreateDay(20270116) && !HF.isCreateDay(20270102),
    'días de crear: 1 y 16');
  ok(HF.dailyChallenge(20270101).kind === 'create', '1 ene sale reto de crear');
  ok(HF.dailyChallenge(20270116).kind === 'create', '16 ene sale reto de crear');
  ok(HF.dailyChallenge(20261230).kind === 'problem', '30 dic sigue saliendo problema');
  const screens = fs.readFileSync(path.join(__dirname, '..', 'js', 'screens.js'), 'utf8');
  ok(!screens.includes('id="problems"') && screens.includes('createEditor'),
    'crear vive en la pantalla del diario, sin botón nuevo en el hub');

  // Registro: solo en día de crear y solo en banda; medalla por dificultad.
  const base = HF.problems.base()[0];
  const mk = (id, rate) => Object.assign(JSON.parse(JSON.stringify(base)),
    { id, title: 'Creado ' + id, author: 'humano',
      difficulty: { label: 'x', solveRate: rate, trials: 10, medianTurns: 3 } });
  ok(HF.recordProblemCreated(mk('c0', 0.2), 20270102) === null, 'fuera de día de crear no cuenta');
  ok(HF.recordProblemCreated(mk('c1', 1), 20270101) === null, 'trivial no cuenta');
  ok(HF.recordProblemCreated(mk('c2', 0), 20270101) === null, 'imposible no cuenta');
  const r1 = HF.recordProblemCreated(mk('c3', 0.2), 20270101);
  ok(r1 && r1.official && r1.medal === '🥇', 'difícil en banda: oficial con oro');
  let d = HF.dailyState();
  ok(d.date === 20270101 && d.attempts === 1 && d.history[0].kind === 'create' &&
    d.history[0].problemId === 'c3' && d.streak === 1, 'historial y racha del día de crear');
  const r2 = HF.recordProblemCreated(mk('c4', 0.5), 20270101);
  ok(r2 && !r2.official && r2.medal === null, 'segundo creado el mismo día es práctica');
  const r3 = HF.recordProblemCreated(mk('c5', 0.8), 20270116);
  ok(r3 && r3.official && r3.medal === '🥉', 'fácil en banda: oficial con bronce');

  // Publicación preparada: sin nube que responda, cola local sin romper;
  // con nube que acepta, sale de la cola.
  HF.cloud = null;
  const p1 = mk('pub-1', 0.4);
  const q1 = await HF.problems.publish(p1);
  ok(!q1.ok && q1.queued && HF.problems.publishQueue().some(x => x.id === 'pub-1'),
    'sin hf_problems, queda en cola local');
  HF.cloud = { publishProblem: async () => ({ ok: true }) };
  const q2 = await HF.problems.publish(p1);
  ok(q2.ok && !HF.problems.publishQueue().some(x => x.id === 'pub-1'),
    'con nube que acepta, se publica y sale de la cola');

  // Editor como problema: mapa construido -> partida -> sugerencias ->
  // problema válido que se reconstruye exacto.
  const R = 7;
  const grid = HF.makeGrid(R);
  const cells = grid.cells.map(c => c && HF.newCell(c));
  const list = grid.list;
  const cap0 = cells[list[0].i], cap1 = cells[list[list.length - 1].i];
  cap0.b = HF.B.CIUDAD; cap0.cap = 1; cap0.o = 0;
  cap1.b = HF.B.CIUDAD; cap1.cap = 1; cap1.o = 1;
  cap0.u = { type: 'INF', tier: 2, owner: 0, mv: 1, at: 1 };
  const r = HF.mapToGame(R, cells, 7);
  ok(!r.error && r.game && r.game.f[0].alive, 'mapa del editor convertido en partida');
  const sug = HF.problems.suggestObjectives(r.game);
  ok(sug.length >= 2, 'sugerencias sobre la posición del editor: ' +
    sug.map(s => s.objective.kind).join(','));
  const prob = HF.problems.fromGame(r.game, sug[0].objective,
    { title: 'Del editor', author: 'humano' });
  ok(!HF.problems.validate(prob), 'problema del editor válido');
  const attempt = HF.problems.makeGame(prob);
  ok(attempt.cells.filter(c => c && c.cap).length === 2, 'la posición del editor se reconstruye');
  const editor = fs.readFileSync(path.join(__dirname, '..', 'js', 'editor.js'), 'utf8');
  ok(editor.includes('id="prob"') && editor.includes('HF.mapToProblem'),
    'botón Problema en la barra del editor, sin pantalla paralela');

  console.log(fail ? 'CON FALLOS: ' + fail : 'TODO OK');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
