'use strict';
// Fase 2: tutorial-crisis de la primera partida (semilla de HF.firstContact)
// + resumen económico de fin de partida. Motor real, sin navegador.
// Tesis: escasez de madera -> banca paga caro -> recursos/deuda, no combate.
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

const tribe = { name: 'Kragor', color: '#3b82f6', crest: 'c01', human: true,
  alma_path: ['A1', 'A1.1', 'A1.1.1'], arma_path: ['B1', 'B1.1', 'B1.1.1'],
  victoria_path: ['C1', 'C1.3', 'C1.3.1'] };
const rival = Object.assign({}, tribe, { name: 'Rojos', color: '#ef4444', crest: 'c05', human: false });
const spec = { mode: 'skirmish', seed: 818512020, R: 9, biome: 'plains', fog: 'FULL',
  difficulty: 'easy', goal: { type: 'conquer' }, meta: {}, factions: [tribe, rival] };

const HF = load();
const g = HF.newGame(Object.assign({}, spec, { _tutorial: true }));
ok(g._tutorial === true, 'newGame conserva _tutorial');

// Paso 1: escasez total de madera, banca sin cotización.
let cr = HF.tutorialCrisis(g, 0);
ok(cr.active && cr.step === 'capture-wood', 'turno 1: paso tomar madera');
ok(cr.income.wood === 0 && cr.income.gold > 0, `escasez presente (💰+${cr.income.gold} 🪵+0)`);
ok(cr.woodRate === null && HF.bankQuote(g, g.f[0], 'wood') === null, 'sin producción de madera la banca no la cotiza');
const woodCell = g.cells[cr.woodCellIdx];
ok(woodCell && woodCell.res === HF.RES.MADERA && woodCell.o !== 0, 'objetivo marcado es casilla de madera ajena');
const unit = g.cells.find(c => c && c.u && c.u.owner === 0);
ok(HF.options(g, unit.i).has(cr.woodCellIdx), 'la madera marcada es alcanzable en el turno 1');

// Tomarla: ingreso de madera pequeño frente al oro -> ratio alto.
const rAct = HF.act(g, unit.i, cr.woodCellIdx, 'atk');
ok(rAct.ok && g.cells[cr.woodCellIdx].o === 0, 'unidad toma la casilla de madera');
cr = HF.tutorialCrisis(g, 0);
ok(cr.step === 'sell-wood' && cr.income.wood > 0 && cr.income.wood < cr.income.gold,
  `paso vender: 🪵+${cr.income.wood} frente a 💰+${cr.income.gold}`);
ok(cr.woodRate > 3, `madera escasa cara: 1🪵→${cr.woodRate.toFixed(2)}💰`);
ok(cr.sell10Gold === Math.floor(10 * cr.woodRate) && cr.sell10Gold >= 40,
  `10🪵 → ${cr.sell10Gold}💰 en banca`);
ok(cr.capitalIdx >= 0 && g.cells[cr.capitalIdx].cap, 'capital localizada para la banca');

// Vender en la capital: efecto visible en oro, paso hecho.
const goldBefore = g.f[0].gold, woodBefore = g.f[0].wood;
const rBank = HF.bankTrade(g, cr.capitalIdx, 'wood', 'gold', 10);
ok(rBank.ok && rBank.getQty === cr.sell10Gold, 'bankTrade vende 10🪵 al ratio cotizado');
ok(g.f[0].gold === goldBefore + rBank.getQty && g.f[0].wood === woodBefore - 10,
  `efecto en tesorería: 💰${goldBefore}→${g.f[0].gold}, 🪵${woodBefore}→${g.f[0].wood}`);
cr = HF.tutorialCrisis(g, 0);
ok(cr.step === 'done' && cr.lastSale && cr.lastSale.qty === 10 && cr.lastSale.getQty === rBank.getQty,
  'paso hecho con la venta real registrada');
ok(cr.loanTerms.amount > 0 && cr.loanTerms.perTurn > 0, 'términos del empréstito para la guía de deuda');

// Préstamo: deuda registrada.
const rLoan = HF.loan(g, cr.capitalIdx);
ok(rLoan.ok && g.f[0].loan && g.f[0].loan.perTurn === HF.CFG.loan.perTurn, 'empréstito en la capital');
cr = HF.tutorialCrisis(g, 0);
ok(cr.hasLoan === true, 'crisis refleja la deuda activa');

// Resumen económico con cifras reales.
const es = HF.economicSummary(g, 0);
ok(es.income.wood === cr.income.wood && es.stock.gold === g.f[0].gold, 'resumen: ingresos y reservas finales');
ok(es.cells === g.cells.filter(c => c && c.o === 0).length && es.cities >= 1, 'resumen: territorio y ciudades');
ok(es.bankOps === 1 && es.bankGiven.wood === 10 && es.bankGot.gold === rBank.getQty, 'resumen: operaciones de banca');
ok(es.loansTaken === 1 && es.loanBorrowed === HF.CFG.loan.amount && es.loanActive.perTurn === HF.CFG.loan.perTurn,
  'resumen: deuda/préstamos');
ok(es.rival && es.rival.income && es.rival.cells > 0, 'resumen: comparación con el rival');

// Deshacer la última acción con snap (préstamo) no deja deuda fantasma en el resumen.
HF.undo(g);
const es2 = HF.economicSummary(g, 0);
ok(es2.loansTaken === 0, 'undo trunca el registro económico');

// Fuera de la primera partida / tras el turno 3 no hay crisis.
const HF2 = load();
const g2 = HF2.newGame(Object.assign({}, spec));
ok(HF2.tutorialCrisis(g2, 0).active === false, 'partida normal: sin tutorial-crisis');
g.turn = 4;
ok(HF.tutorialCrisis(g, 0).active === false, 'turno 4: la guía de crisis termina');

console.log('\n' + (fail ? 'CON FALLOS (' + fail + ')' : 'TODO OK'));
process.exit(fail ? 1 : 0);
