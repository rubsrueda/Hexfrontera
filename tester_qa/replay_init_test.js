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

if (fail) { console.error(fail + ' fallos'); process.exit(1); }
console.log('TODO OK');
