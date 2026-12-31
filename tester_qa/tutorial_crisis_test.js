'use strict';
// Banca discreta (corrección de Ruben, 30-12-2026): una sola burbuja
// suave por partida, sin cifras que resuelvan la jugada; FLW-47/49
// desactivados. Los predicados del evaluador siguen existiendo.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const sandbox = {
    console: { log() {}, error: console.error }, HF: {}, Date, Math, JSON, Map, Set,
    Int8Array, Uint8Array, Array, Object, String, Number, Boolean, Error,
    setTimeout, clearTimeout, setInterval, clearInterval, Buffer,
    navigator: { language: 'es' }, localStorage: null,
    location: { protocol: 'https:', hostname: 'federati.org' },
    document: { addEventListener() {}, visibilityState: 'visible' }
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['util.js', 'config.js', 'data.js', 'mapgen.js', 'engine.js',
    'inflation.js', 'diplomacy.js', 'diplomacy_ai.js', 'ai.js', 'progress.js',
    'i18n.js', 'names.js', 'replay.js', 'tutorial_evaluator.js']) {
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
const spec = { mode: 'skirmish', seed: 818512020, R: 9, biome: 'plains', fog: 'FULL',
  difficulty: 'easy', goal: { type: 'conquer' }, meta: {}, factions: [tribe, rival] };

const HF = load();
const ev = HF.tutorialEvaluator;
const bundle = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'js', 'tutorial_flows.json'), 'utf8'));
const flows = bundle.flujos.filter(f => ['FLW-47', 'FLW-48', 'FLW-49'].includes(f.codigo_flujo));
ok(flows.length === 3, 'bundle: FLW-47/48/49 presentes');
ok(bundle.condiciones.some(c => c.codigo === 'escasez_madera_sin_produccion') &&
   bundle.condiciones.some(c => c.codigo === 'banca_madera_ratio_favorable') &&
   bundle.condiciones.some(c => c.codigo === 'oro_bajo_emprestito_disponible'),
   'bundle: 3 condiciones de banca catalogadas');

const g = HF.newGame(Object.assign({}, spec, { _tutorial: true }));
const cond = id => { ev.invalidate(); return ev.evalCondition(id, g); };

// FLW-47: escasez total de madera al empezar.
let r = cond('escasez_madera_sin_produccion');
ok(r.ok && r.payload.ingreso_madera === 0 && r.payload.ingreso_oro > 0,
  `FLW-47 dispara: oro+${r.payload.ingreso_oro} madera+0`);
const woodIdx = r.payload.casilla_madera_id;
ok(g.cells[woodIdx].res === HF.RES.MADERA && g.cells[woodIdx].o !== 0, 'FLW-47 marca casilla de madera ajena');
const unit = g.cells.find(c => c && c.u && c.u.owner === 0);
ok(HF.options(g, unit.i).has(woodIdx), 'la madera marcada es alcanzable en el turno 1');
ok(!cond('banca_madera_ratio_favorable').ok, 'FLW-48 no dispara sin producción de madera');
let matched = ev.evalAllFlows(flows, g).map(x => x.flow.codigo_flujo);
ok(!matched.includes('FLW-47') && !matched.includes('FLW-49'),
  'evaluador: FLW-47/49 desactivados, no insisten');

// Tomarla: escasez relativa -> ratio favorable.
ok(HF.act(g, unit.i, woodIdx, 'atk').ok && g.cells[woodIdx].o === 0, 'unidad toma la casilla de madera');
ok(!cond('escasez_madera_sin_produccion').ok, 'FLW-47 deja de disparar al producir madera');
r = cond('banca_madera_ratio_favorable');
ok(r.ok && r.payload.ratio_madera >= 3, `FLW-48 dispara: 1 madera -> ${r.payload.ratio_madera} oro`);
ok(r.payload.vende_madera === 10 && r.payload.recibe_oro >= 40,
  `FLW-48 cifras reales: vende ${r.payload.vende_madera} recibe ${r.payload.recibe_oro}`);
const capIdx = r.payload.capital_id;
matched = ev.evalAllFlows(flows, g).map(x => x.flow.codigo_flujo);
ok(matched[0] === 'FLW-48', 'evaluador: FLW-48 gana tras tomar la madera');

// Vender: la venta queda registrada al ratio anunciado.
const goldBefore = g.f[0].gold;
const rBank = HF.bankTrade(g, capIdx, 'wood', 'gold', 10);
ok(rBank.ok && rBank.getQty === r.payload.recibe_oro && g.f[0].gold === goldBefore + rBank.getQty,
  'bankTrade vende al ratio que anunció el flujo');

// FLW-49: oro bajo sin deuda -> empréstito; con deuda o con oro, no.
g.f[0].gold = 20;
r = cond('oro_bajo_emprestito_disponible');
ok(r.ok && r.payload.prestamo_importe === HF.CFG.loan.amount &&
   r.payload.prestamo_coste_turno === HF.CFG.loan.perTurn,
  `FLW-49 dispara con ${r.payload.oro_stock} oro: +${r.payload.prestamo_importe} a ${r.payload.prestamo_coste_turno}/turno`);
const rLoan = HF.loan(g, capIdx);
ok(rLoan.ok && g.f[0].loan, 'empréstito en la capital');
ok(!cond('oro_bajo_emprestito_disponible').ok, 'FLW-49 no dispara con deuda activa');
g.f[0].loan = null; g.f[0].gold = 500;
ok(!cond('oro_bajo_emprestito_disponible').ok, 'FLW-49 no dispara con oro de sobra');

// Interpolación de cifras en el texto de la burbuja.
const flow48 = flows.find(f => f.codigo_flujo === 'FLW-48');
ok(flow48.activa && flow48.prioridad >= 20, 'FLW-48 activo con prioridad baja');
ok(!/\{|\d/.test(flow48.mensaje_jugador), 'mensaje FLW-48 sin cifras: no resuelve la jugada');
ok(!flows.find(f => f.codigo_flujo === 'FLW-47').activa &&
   !flows.find(f => f.codigo_flujo === 'FLW-49').activa, 'FLW-47/49 desactivados en el bundle');
const sugSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'tutorial_sugerencias.js'), 'utf8');
ok(sugSrc.includes('bankHintShownFor'), 'banca: una sola burbuja por partida');

// Resumen económico de fin de partida (se queda, no es tutorial).
const es = HF.economicSummary(g, 0);
ok(es.bankOps === 1 && es.bankGiven.wood === 10 && es.bankGot.gold === rBank.getQty, 'resumen: operaciones de banca');
ok(es.loansTaken === 1 && es.loanBorrowed === HF.CFG.loan.amount, 'resumen: deuda/préstamos');
ok(es.rival && es.rival.cells > 0, 'resumen: comparación con el rival');
HF.undo(g);
ok(HF.economicSummary(g, 0).loansTaken === 0, 'undo trunca el registro económico');

// Sin panel paralelo: game.js ya no pinta crisis propia.
const gameSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'game.js'), 'utf8');
ok(!gameSrc.includes('hfCrisis') && !gameSrc.includes('crisisRender'), 'game.js sin panel de crisis paralelo');
ok(gameSrc.includes('crisisChip'), 'chip de banca del HUD conservado, discreto');
ok(!gameSrc.includes('ecoCard') && !gameSrc.includes('Federati se gana'),
  'resumen final sin tarjeta económica ni frase de tesis');
ok(!gameSrc.includes('crSell'), 'modal de banca sin venta preseleccionada');

console.log('\n' + (fail ? 'CON FALLOS (' + fail + ')' : 'TODO OK'));
process.exit(fail ? 1 : 0);
