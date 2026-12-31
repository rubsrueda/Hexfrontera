'use strict';
// Marcar una posición como problema: el sistema sugiere objetivos según
// el estado, el jugador elige/ajusta, la IA mide al guardar (trivial o
// imposible no entra al pool; en banda entra como candidato local al
// reto diario) y se comparte por enlace como los de base.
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
  return sandbox.HF;
}

let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };

const tribe = { name: 'Kragor', color: '#3b82f6', crest: 'c01', human: true,
  alma_path: ['A1', 'A1.1', 'A1.1.1'], arma_path: ['B1', 'B1.1', 'B1.1.1'],
  victoria_path: ['C1', 'C1.3', 'C1.3.1'] };
const rival = Object.assign({}, tribe, { name: 'Rojos', color: '#ef4444', crest: 'c05', human: false });

(async () => {
  const HF = load();
  // Posición endeudada tras unos turnos, como la marcaría un jugador.
  const g = HF.newGame({ mode: 'skirmish', seed: 42, R: 8, biome: 'forest', fog: 'NONE',
    difficulty: 'normal', goal: { type: 'conquer' }, meta: {},
    startRes: { gold: 60, food: 50, wood: 40 }, factions: [tribe, rival] });
  const cap = g.cells.find(c => c && c.cap && c.o === 0);
  ok(HF.loan(g, cap.i).ok, 'préstamo en la capital');
  for (let t = 0; t < 5 && !g.over; t++) { g.cur = 0; HF.aiPlay(g, 0); HF.endTurn(g, HF.aiPlay); }

  // Sugerencias deducidas del estado: deuda primero, tipos sin repetir,
  // límites razonables y motivos con hechos (sin decir la solución).
  const sug = HF.problems.suggestObjectives(g);
  ok(sug.length >= 2, 'sugerencias: ' + sug.map(s => s.objective.kind).join(','));
  ok(sug[0].objective.kind === 'debt', 'con deuda activa sugiere salir de la deuda');
  ok(/deuda/.test(sug[0].reason), 'motivo con el hecho: ' + sug[0].reason);
  ok(new Set(sug.map(s => s.objective.kind)).size === sug.length, 'un objetivo por tipo');
  ok(sug.every(s => s.objective.limit >= 1 && s.objective.limit <= 30), 'límites razonables');
  ok(sug.some(s => s.objective.kind === 'win') && sug.some(s => s.objective.kind === 'survive'),
    'siempre hay ganar y sobrevivir para elegir');

  // Marcar: autor humano, título del jugador, límite ajustado.
  const objective = Object.assign({}, sug[0].objective, { limit: sug[0].objective.limit + 2 });
  const marked = HF.problems.fromGame(g, objective, { title: 'Mi posición', author: 'humano' });
  ok(!HF.problems.validate(marked) && marked.author === 'humano' && marked.title === 'Mi posición',
    'problema marcado válido, autor humano');
  const attempt = HF.problems.makeGame(marked);
  ok(attempt.turn === g.turn && HF.problemDebt(attempt, 0) === HF.problemDebt(g, 0),
    'la posición marcada se reconstruye exacta');

  // Filtro IA: trivial e imposible fuera; un problema de base, en banda.
  const trivial = HF.problems.fromGame(g, { kind: 'survive', cell: cap.i, limit: 1, minTerritory: 1 },
    { title: 'Trivial', author: 'humano' });
  const mt = HF.problems.measure(trivial, 5);
  ok(mt.verdict === 'trivial' && mt.solveRate === 1, 'trivial detectado (' + mt.solved + '/' + mt.trials + ')');
  const rcap = g.cells.find(c => c && c.cap && c.o === 1);
  const impossible = HF.problems.fromGame(g, { kind: 'capital', cell: rcap.i, limit: 1 },
    { title: 'Imposible', author: 'humano' });
  const mi = HF.problems.measure(impossible, 5);
  ok(mi.verdict === 'imposible' && mi.solveRate === 0, 'imposible detectado (' + mi.solved + '/' + mi.trials + ')');
  const base = HF.problems.base()[0];
  const mb = await HF.problems.measureAsync(base, 10);
  ok(mb.verdict === 'banda' && mb.solveRate > 0 && mb.solveRate < 1,
    'base en banda al remediar (' + mb.solved + '/' + mb.trials + ', ' + mb.label + ')');

  // Candidatos locales: solo en banda; entran al pool del reto diario.
  const store = {};
  HF.store = { get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; return true; },
    del: k => { delete store[k]; } };
  const candidate = JSON.parse(JSON.stringify(base));
  candidate.id = 'humano-test-1'; candidate.title = 'Problema marcado de prueba'; candidate.author = 'humano';
  ok(HF.problems.saveCandidate(candidate), 'candidato en banda guardado localmente');
  const out = JSON.parse(JSON.stringify(base));
  out.id = 'humano-test-2'; out.difficulty = { label: 'fácil', solveRate: 1, trials: 5, medianTurns: 1 };
  HF.problems.saveCandidate(out);
  const cands = HF.problems.candidates();
  ok(cands.length === 1 && cands[0].id === 'humano-test-1', 'fuera de banda no es candidato');
  let seenCandidate = false, problemDays = 0;
  for (let i = 0; i < 30; i++) {
    const d = new Date(2026, 11, 30 + i);
    const k = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    const ch = HF.dailyChallenge(k);
    if (ch.kind === 'problem') { problemDays++; if (ch.problem.id === 'humano-test-1') seenCandidate = true; }
  }
  ok(seenCandidate, 'el candidato sale en el pool del reto diario (' + problemDays + ' días de problema en 30)');

  // Sin botón ni pantalla nuevos: marcar vive en el menú de partida.
  const game = fs.readFileSync(path.join(__dirname, '..', 'js', 'game.js'), 'utf8');
  const screens = fs.readFileSync(path.join(__dirname, '..', 'js', 'screens.js'), 'utf8');
  ok(game.includes('Marcar como problema') && game.includes('HF.problems.mark(g)'),
    'acción en el menú de partida');
  ok(!screens.includes('id="problems"') && !screens.includes("go('problems')"),
    'hub sin botón nuevo');

  console.log(fail ? 'CON FALLOS: ' + fail : 'TODO OK');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
