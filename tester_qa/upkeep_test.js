'use strict';
// Mantenimiento real por nivel (js/config.js → units.*.up / upGold).
//
// Cubre el fallo reportado: el consumo de una unidad debía reflejarse al
// crearla y, sobre todo, al FUSIONARLA. Se comprueba con el motor real:
//   1. La tabla configurada (INF: comida 2/6/18 · oro 2/6/18, exponencial).
//   2. El HUD (HF.preview) cambia en el acto al fusionar.
//   3. El cierre de turno (settle vía startTurn) descuenta exactamente
//      ingreso − mantenimiento del nivel resultante.
//   4. Toda unidad propia paga, aunque esté fuera del territorio (antes el HUD
//      la sumaba y settle() no la cobraba a ninguna provincia).
//   5. La doctrina ASCETIC_COMMUNE sigue reduciendo −1 la comida de INF/ENG.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HF = {};
const sandbox = { console, HF, window: null };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['util.js', 'config.js', 'data.js', 'engine.js', 'inflation.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox);
// El tablero no existe en la prueba: se neutralizan los ganchos de presentación.
HF.updateFog = () => {};
// Esta suite mide la tabla de mantenimiento: inflación apagada (la suya es
// inflation_test.js); si no, I_t sube en el territorio de juguete y el
// cobro de settle ya no es la tabla cruda.
HF.configInflacion.enabled = false;
const realCheckEnd = HF.checkEnd;
HF.checkEnd = () => {};

const T = HF.T, B = HF.B;
let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };

function faction(id, human, tags) {
  return {
    id, name: 'F' + id, alive: true, human, tags: tags || [],
    stock: {}, gold: 0, food: 0, wood: 0, grace: 0, goodStreak: 0,
    deficit: false, loan: null, starvationsInduced: 0
  };
}

// Territorio mínimo: una columna de 5 casillas propias con ciudad capital.
function makeGame(tags) {
  const R = 6, gr = HF.makeGrid(R);
  const g = {
    R, turn: 1, cur: 0, cells: [], f: [], events: [], undo: [],
    stat: { kills: 0, lost: 0, cuts: 0, deserts: 0, built: 0, captured: 0, recruited: 0 },
    timeline: [], caravans: [], tradeBlocked: {}, storms: [], replayLog: [], rs: 1,
    goal: { type: 'conquer' }, _grid: gr
  };
  for (const d of gr.list) g.cells[d.i] = { i: d.i, q: d.q, r: d.r, t: T.LLANO, o: -1, b: 0, sup: 0, comp: 0, res: 0 };
  g.f = [faction(0, true, tags), faction(1, false)];
  const col = gr.list.filter(d => d.q === 0).slice(0, 5);
  col.forEach((d, k) => {
    const c = g.cells[d.i];
    c.o = 0; c.sup = 1; if (k === 0) { c.b = B.CIUDAD; c.cap = 0; }
  });
  HF.supply(g);
  HF.initStock(g);
  const prov = g.cells[col[0].i].comp;
  for (const k of Object.keys(g.f[0].stock)) g.f[0].stock[k] = { gold: 500, food: 500, wood: 100 };
  return { g, prov, cells: col.map(d => d.i), gr };
}

const preview = (g, f) => HF.preview(g, f, null);

// --- 1. La tabla de configuración es la que se documenta ---
ok(HF.UNITS.INF.up.join(',') === '2,6,18', 'INF comida por nivel = 2/6/18');
ok(HF.UNITS.INF.upGold.join(',') === '2,6,18', 'INF oro por nivel = 2/6/18');

// --- 2. Dos N1 → N2: el consumo cambia al fusionar, no al cerrar el turno ---
{
  const { g, cells, prov } = makeGame();
  const [a, b, c] = cells.slice(1);
  g.cells[a].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  g.cells[b].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  let pv = preview(g, g.f[0]);
  ok(pv.upkeep === 4 && pv.upkeepGold === 4, `2×INF N1 cuestan 4 comida y 4 oro (${pv.upkeep}/${pv.upkeepGold})`);

  ok(HF.options(g, a).get(b) && HF.options(g, a).get(b).k === 'fuse', 'la fusión N1+N1 está disponible');
  const r = HF.act(g, a, b);
  ok(r.ok && g.cells[b].u.tier === 2, 'la fusión crea una INF N2');
  ok(!g.cells[a].u, 'la unidad de origen desaparece');
  ok(g.events.some(e => e.i === b && /paga 6 comida y 6 oro\/turno/.test(e.txt)),
    'el aviso de fusión anuncia el mantenimiento nuevo (6 comida / 6 oro)');
  ok(g.events.some(e => e.i === b && /el ejército paga \+2 comida y \+2 oro/.test(e.txt)),
    'el aviso dice cuánto sube el consumo TOTAL del ejército (+2 comida y +2 oro)');

  pv = preview(g, g.f[0]);
  ok(pv.upkeep === 6, `tras fusionar, el HUD pasa a 6 de comida (${pv.upkeep})`);
  ok(pv.upkeepGold === 6, `tras fusionar, el HUD queda en 6 de oro (${pv.upkeepGold})`);
  ok(HF.upkeepOf(g, g.f[0], 'up', prov) === 6, 'la provincia también cuenta 6 de comida');
  ok(HF.upkeepOf(g, g.f[0], 'upGold', prov) === 6, 'la provincia también cuenta 6 de oro');

  // --- 3. Cobro real al empezar el turno ---
  const f = g.f[0], inc = HF.income(g, f, prov), before = Object.assign({}, f.stock[prov]);
  g.turn = 2;
  HF.startTurn(g, f);
  const after = f.stock[prov];
  ok(after.food === before.food + inc.food - 6,
    `se descuentan 6 de comida (${before.food} + ${inc.food} → ${after.food})`);
  ok(after.gold === before.gold + inc.gold - 6,
    `se descuentan 6 de oro (${before.gold} + ${inc.gold} → ${after.gold})`);

  // --- 4. N2 + N1 → N3 ---
  g.cells[c].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  ok(HF.options(g, c).get(b) && HF.options(g, c).get(b).k === 'fuse', 'la fusión N1+N2 está disponible');
  const r2 = HF.act(g, c, b);
  ok(r2.ok && g.cells[b].u.tier === 3, 'la fusión crea una INF N3');
  pv = preview(g, g.f[0]);
  ok(pv.upkeep === 18 && pv.upkeepGold === 18, `N3 cuesta 18 comida y 18 oro (${pv.upkeep}/${pv.upkeepGold})`);
}

// --- 5. Una unidad propia fuera del territorio también paga ---
{
  const { g, prov, gr } = makeGame();
  const col = gr.list.filter(d => d.q === 0).slice(0, 3);
  g.cells[col[1].i].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  // tropa "perdida" en tierra neutral (p. ej. reliquia recuperada)
  const stray = gr.list.find(d => d.q === 4 && d.r === 0);
  g.cells[stray.i].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  HF.supply(g);

  const pv = preview(g, g.f[0]);
  ok(pv.upkeep === 4 && pv.upkeepGold === 4, `el HUD suma las dos unidades (${pv.upkeep}/${pv.upkeepGold})`);
  ok(HF.upkeepOf(g, g.f[0], 'up', prov) === 4, 'la provincia asume también la unidad perdida (comida)');
  ok(HF.upkeepOf(g, g.f[0], 'upGold', prov) === 4, 'la provincia asume también la unidad perdida (oro)');

  const f = g.f[0], inc = HF.income(g, f, prov), before = Object.assign({}, f.stock[prov]);
  g.turn = 2;
  HF.startTurn(g, f);
  ok(f.stock[prov].food === before.food + inc.food - 4, 'se cobran las 4 comidas, no 2');
  ok(f.stock[prov].gold === before.gold + inc.gold - 4, 'se cobran los 4 oros, no 2');
}

// --- 6. ASCETIC_COMMUNE: −1 comida por unidad (nunca por debajo de 1) ---
{
  const { g, cells } = makeGame(['ASCETIC_COMMUNE']);
  const [a, b] = cells.slice(1);
  g.cells[a].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  g.cells[b].u = { type: 'INF', tier: 1, owner: 0, mv: 1, at: 1 };
  HF.act(g, a, b);
  const pv = preview(g, g.f[0]);
  ok(g.cells[b].u.tier === 2 && pv.upkeep === 5 && pv.upkeepGold === 6,
    `con ASCETIC, INF N2 paga 5 comida (−1) y 6 oro (${pv.upkeep}/${pv.upkeepGold})`);
  // 2×N1 con ASCETIC = 2×(2−1) = 2 comida y N2 = 6−1 = 5: el total sube +3
  // comida (y +2 oro). El aviso debe decir la verdad (5/6), no la tabla cruda.
  ok(g.events.some(e => /paga 5 comida y 6 oro\/turno/.test(e.txt) && /el ejército paga \+3 comida y \+2 oro/.test(e.txt)),
    'con ASCETIC el aviso refleja el coste real y cuánto sube el total');
}

// --- 7. Los barcos dependen de la capital que más produce, no de la más cercana ---
{
  const { g, gr, prov: mainProv } = makeGame();
  const newCapital = gr.list.find(d => d.q === 3 && d.r === 0);
  const sea = gr.list.find(d => d.q === 4 && d.r === 0);
  const low = g.cells[newCapital.i];
  low.o = 0;
  low.sup = 1;
  low.b = B.CIUDAD;
  low.cap = 1;
  g.cells[sea.i].t = T.MAR;
  g.cells[sea.i].o = -1;
  g.cells[sea.i].u = { type: 'BAR', tier: 1, owner: 0, mv: 1, at: 1 };

  HF.supply(g);
  const lowProv = low.comp;
  ok(lowProv !== mainProv, 'la capital nueva constituye otra provincia');
  ok(HF.upkeepOf(g, g.f[0], 'up', mainProv) === 3,
    'la provincia más productiva asume la comida del barco');
  ok(HF.upkeepOf(g, g.f[0], 'upGold', mainProv) === 3,
    'la provincia más productiva asume el oro del barco');
  ok(HF.upkeepOf(g, g.f[0], 'up', lowProv) === 0,
    'la capital recién creada no intenta pagar el barco');

  g.f[0].stock[mainProv] = { gold: 20, food: 20, wood: 0 };
  g.f[0].stock[lowProv] = { gold: 0, food: 0, wood: 0 };
  g.turn = 2;
  HF.startTurn(g, g.f[0]);
  ok(g.cells[sea.i].u && g.cells[sea.i].u.tier === 1,
    'el barco sobrevive aunque la provincia cercana no tenga reservas');
}

// --- 8. El fin guarda y formatea la duración total ---
{
  const { g } = makeGame();
  const now = Date.now();
  g.startedAt = now - 3723000;
  g.f[1].alive = false;
  HF.checkEnd = realCheckEnd;
  HF.checkEnd(g);
  ok(g.over && g.over.elapsedMs >= 3723000 && g.over.elapsedMs < 3728000,
    'el resultado conserva los milisegundos transcurridos');
  ok(g.endedAt >= g.startedAt, 'la partida registra la marca temporal de cierre');
  ok(HF.formatGameDuration(3723000) === '1 h 2 min 3 s',
    'la duración se resume en horas, minutos y segundos');
  ok(HF.formatGameDuration(65000) === '1 min 5 s' && HF.formatGameDuration(-1) === '0 s',
    'la duración corta y los valores negativos se formatean con seguridad');
}

if (fail) { console.error(`\n${fail} comprobaciones CON FALLOS`); process.exit(1); }
console.log('\nMantenimiento por nivel: todo OK');
