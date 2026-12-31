'use strict';
// Inflación (js/inflation.js + pipeline en js/engine.js), según el diseño de
// Actividades/actividades_pendientes/inflacion.md (Fases 1-3):
//   - I_t por jugador, con inercia, actualizado en startTurn antes de settle.
//   - ratio = casillas propias fuera del radio 2 de una ciudad emisora
//     (ciudad propia sin reconversión y con ruta vial a la capital) / total.
//   - costes × (1 + w·I_t) con redondeoCoste (ceil); producción
//     × max(0, 1 − w·I_t) con redondeoProd (floor). Sin inventar recursos:
//     un coste solo de madera no cobra oro ni comida, y un 0 sigue a 0.
//   - enabled = true (Fase 3 completada; su compuerta manda activar y
//     validar). Con enabled = false: paridad total (mult = 1, I_t quieto).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HF = {};
const logs = [];
const fakeConsole = { log: (...a) => logs.push(a.join(' ')), warn: () => {}, error: console.error };
const sandbox = { console: fakeConsole, HF, window: null };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['util.js', 'config.js', 'data.js', 'mapgen.js', 'names.js', 'engine.js', 'inflation.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox);
HF.updateFog = () => {};
HF.checkEnd = () => {};

const T = HF.T, B = HF.B;
let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const F = inflacion => ({ id: 0, inflacion });

// --- 1. Activación según diseño (Fase 3) ---
ok(HF.configInflacion.enabled === true, 'inflación activada (Fase 3 completada)');
ok(HF.configInflacion.logConsolaDev === false, 'sin log de inflación por turno por defecto');

// --- 2. Redondeos explícitos ---
ok(HF.redondeoCoste(4.1) === 5 && HF.redondeoCoste(4) === 4, 'redondeoCoste = ceil');
ok(HF.redondeoProd(4.9) === 4 && HF.redondeoProd(4) === 4, 'redondeoProd = floor');

// --- 3. aplicarCoste no inventa recursos ---
{
  const c = HF.aplicarCoste({ gold: 10, food: 10 }, F(0.5), 'unidades');
  ok(eq(c, { gold: 15, food: 15 }) && !('wood' in c),
    `coste oro/comida con I=0.5 no cobra madera (${JSON.stringify(c)})`);
  const w = HF.aplicarCoste({ wood: 10 }, F(0.5), 'edificios');
  ok(eq(w, { wood: 15 }), `coste solo madera no cobra oro/comida (${JSON.stringify(w)})`);
  const z = HF.aplicarCoste({ gold: 0, food: 5 }, F(0.5), 'unidades');
  ok(eq(z, { gold: 0, food: 8 }), `un componente a 0 sigue a 0 y 5×1.5 redondea a 8 (${JSON.stringify(z)})`);
  const camino = HF.aplicarCoste({ wood: 10 }, F(0.5), 'caminos');
  ok(eq(camino, { wood: 13 }), `caminos pesan 0.5: 10×1.25 → 13 (${JSON.stringify(camino)})`);
}

// --- 4. mult = 1 es identidad ---
{
  const base = { gold: 10, food: 10 };
  ok(HF.multCoste(F(0), 'unidades') === 1 && HF.multProd(F(0)) === 1, 'I=0 → multiplicadores 1');
  ok(HF.aplicarCoste(base, F(0), 'unidades') === base, 'aplicarCoste con mult=1 devuelve el coste tal cual');
  ok(HF.aplicarProduccion(base, F(0)) === base, 'aplicarProduccion con mult=1 devuelve la producción tal cual');
}

// --- 5. Producción ---
{
  const p = HF.aplicarProduccion({ gold: 10, food: 7, wood: 0 }, F(0.5));
  ok(eq(p, { gold: 5, food: 3, wood: 0 }), `producción con I=0.5 se parte y redondea a la baja (${JSON.stringify(p)})`);
  const p2 = HF.aplicarProduccion({ gold: 10 }, F(0.75));
  ok(eq(p2, { gold: 2 }) && !('food' in p2), `producción no inventa claves (${JSON.stringify(p2)})`);
  ok(HF.multProd(F(5)) === 0.25, 'I_t se sanea al tope 0.75 (multProd = 0.25)');
  ok(HF.multCoste(F(NaN), 'unidades') === 1, 'I_t corrupto (NaN) no encarece nada');
}

// --- 6. Inercia de I_t ---
{
  const f = { id: 0, inflacion: 0, metricaInflacion: { ratioInflacion: 0.5 } };
  ok(HF.actualizarI_t(f) === 0.15, 'ratio 0.5 → I_t sube el máximo por turno (+0.15)');
  f.metricaInflacion.ratioInflacion = 0.07;
  ok(HF.actualizarI_t(f) === 0.15, 'ratio en banda muerta (0.05-0.10) → I_t no se mueve');
  f.metricaInflacion.ratioInflacion = 0;
  ok(Math.abs(HF.actualizarI_t(f) - 0.125) < 1e-9, 'ratio 0 → I_t baja kBaja·bandaBaja (−0.025)');
  f.inflacion = 0.74; f.metricaInflacion.ratioInflacion = 1;
  ok(HF.actualizarI_t(f) === 0.75, 'I_t no pasa del tope 0.75');
  f.inflacion = 0.01; f.metricaInflacion.ratioInflacion = 0;
  ok(HF.actualizarI_t(f) === 0, 'I_t no baja de 0');
}

// --- 7. Métrica: emisores, cobertura y ratio = |P∖C| / |P| ---
{
  let seq = 0;
  const cell = (q, r, extra) => Object.assign(
    { i: seq++, q, r, t: T.LLANO, o: 0, b: 0, cap: 0, sup: 1, comp: 0, res: 0, reconversionRestante: 0 }, extra);
  const base = () => {
    seq = 0;
    const cells = [cell(0, 0, { b: B.CIUDAD, cap: 1 })];
    for (const [q, r] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) cells.push(cell(q, r));
    return cells;
  };
  const at = (cells, q, r) => cells.find(c => c.q === q && c.r === r);

  let cells = base(); cells.push(cell(4, 0));
  let m = HF.calcularMetricaInflacion({ cells }, { id: 0 });
  ok(m.emisoresValidos === 1 && m.totalCasillas === 8 && m.casillasCubiertasPropias === 7 &&
     m.casillasEnInflacion === 1 && m.ratioInflacion === 0.125,
     `casilla lejana sin ciudad: 1/8 en inflación (${JSON.stringify(m)})`);

  cells = base(); cells.push(cell(4, 0, { b: B.CIUDAD }));
  m = HF.calcularMetricaInflacion({ cells }, { id: 0 });
  ok(m.emisoresValidos === 1 && m.casillasEnInflacion === 1,
    'ciudad sin ruta vial a la capital no emite');

  cells = base(); at(cells, 1, 0).b = B.CAMINO;
  cells.push(cell(2, 0, { b: B.CAMINO }), cell(3, 0, { b: B.CAMINO }), cell(4, 0, { b: B.CIUDAD }));
  m = HF.calcularMetricaInflacion({ cells }, { id: 0 });
  ok(m.emisoresValidos === 2 && m.casillasEnInflacion === 0 && m.ratioInflacion === 0,
    `ciudad enlazada por camino emite y cubre su radio (${JSON.stringify(m)})`);

  at(cells, 4, 0).reconversionRestante = 2;
  m = HF.calcularMetricaInflacion({ cells }, { id: 0 });
  ok(m.emisoresValidos === 1 && m.casillasEnInflacion === 2,
    'ciudad en reconversión no emite hasta terminar');

  cells = base(); cells[0].cap = 0;
  m = HF.calcularMetricaInflacion({ cells }, { id: 0 });
  ok(m.totalCasillas === 0 && m.ratioInflacion === 0, 'sin capital propia no hay presión inflacionaria');
}

// --- 8. Pipeline central: buildCost / unitCost / unitUpkeep / income ---
function faction(id, human) {
  return {
    id, name: 'F' + id, alive: true, human, tags: [],
    stock: {}, gold: 0, food: 0, wood: 0, grace: 0, goodStreak: 0,
    deficit: false, loan: null, starvationsInduced: 0, inflacion: 0
  };
}
function makeGame() {
  const R = 6, gr = HF.makeGrid(R);
  const g = {
    R, turn: 1, cur: 0, cells: [], f: [], events: [], undo: [],
    stat: { kills: 0, lost: 0, cuts: 0, deserts: 0, built: 0, captured: 0, recruited: 0 },
    timeline: [], caravans: [], tradeBlocked: {}, storms: [], replayLog: [], rs: 1,
    goal: { type: 'conquer' }, _grid: gr
  };
  for (const d of gr.list) g.cells[d.i] = { i: d.i, q: d.q, r: d.r, t: T.LLANO, o: -1, b: 0, sup: 0, comp: 0, res: 0, reconversionRestante: 0 };
  g.f = [faction(0, true), faction(1, false)];
  const col = gr.list.filter(d => d.q === 0).slice(0, 5);
  col.forEach((d, k) => {
    const c = g.cells[d.i];
    c.o = 0; c.sup = 1; if (k === 0) { c.b = B.CIUDAD; c.cap = 1; c.city = 'Roma'; }
  });
  HF.supply(g);
  HF.initStock(g);
  const prov = g.cells[col[0].i].comp;
  for (const k of Object.keys(g.f[0].stock)) g.f[0].stock[k] = { gold: 500, food: 500, wood: 500 };
  return { g, prov, cells: col.map(d => d.i) };
}
{
  const { g } = makeGame();
  const f = g.f[0];
  ok(eq(HF.buildCost(g, f, B.CAMINO), { wood: 10 }), 'sin inflación el camino cuesta 10 madera');
  f.inflacion = 0.5;
  const camino = HF.buildCost(g, f, B.CAMINO);
  ok(eq(camino, { wood: 13 }) && !('gold' in camino) && !('food' in camino),
    `con I=0.5 el camino cuesta 13 madera y nada más (${JSON.stringify(camino)})`);
  const inf = HF.unitCost(g, f, 'INF');
  ok(eq(inf, { gold: 15, food: 15 }) && !('wood' in inf),
    `con I=0.5 la INF cuesta 15/15 sin madera (${JSON.stringify(inf)})`);
  ok(HF.unitUpkeep(f, { type: 'INF', tier: 1 }, 'up') === 3,
    'con I=0.5 el mantenimiento INF N1 pasa de 2 a 3');
  f.inflacion = 0;
  const inc0 = HF.income(g, f, null);
  f.inflacion = 0.5;
  const inc1 = HF.income(g, f, null);
  ok(['gold', 'food', 'wood'].every(k => inc1[k] === Math.floor(inc0[k] * 0.5)),
    `con I=0.5 el ingreso se parte (${JSON.stringify(inc0)} → ${JSON.stringify(inc1)})`);
}

// --- 9. startTurn: actualiza I_t antes de settle, sin logs, y respeta enabled ---
{
  const { g, cells } = makeGame();
  const f = g.f[0];
  g.cells[cells[4]].reconversionRestante = 2;
  logs.length = 0;
  g.turn = 2;
  HF.startTurn(g, f);
  ok(f.metricaInflacion && f.metricaInflacion.ratioInflacion > 0.10,
    `startTurn mide la métrica (ratio ${f.metricaInflacion && f.metricaInflacion.ratioInflacion})`);
  ok(f.inflacion > 0, `startTurn actualiza I_t (I=${f.inflacion})`);
  ok(g.cells[cells[4]].reconversionRestante === 1, 'la reconversión descuenta 1 por turno');
  ok(!logs.some(l => l.includes('[inflacion]')), 'startTurn no escupe logs de inflación');

  HF.configInflacion.enabled = false;
  const iAntes = f.inflacion;
  g.cells[cells[4]].reconversionRestante = 2;
  g.turn = 3;
  HF.startTurn(g, f);
  ok(f.inflacion === iAntes && g.cells[cells[4]].reconversionRestante === 2,
    'con enabled=false ni I_t ni la reconversión se mueven (paridad)');
  ok(HF.multCoste(F(0.5), 'unidades') === 1 && HF.multProd(F(0.5)) === 1,
    'con enabled=false los multiplicadores son 1');
  HF.configInflacion.enabled = true;
}

// --- 10. Persistencia: inflacion sobrevive a guardar/cargar por facción ---
{
  const { g } = makeGame();
  g.f[0].inflacion = 0.42;
  g.f[1].inflacion = 0.11;
  const saved = HF.deserialize(JSON.parse(JSON.stringify(HF.serialize(g))));
  ok(saved.f[0].inflacion === 0.42 && saved.f[1].inflacion === 0.11,
    `inflacion se guarda y se restaura por facción (${saved.f[0].inflacion}/${saved.f[1].inflacion})`);
}

// --- 11. Banca → inflación (30-12-2026) ---
// presionBanca = V/(V+250); ΔI_banca = 0.10·presionBanca, sumado al
// término territorial antes del clamp ±0.15. Gestionar ciudades/caminos
// (ratio 0 → −0.025) compensa operaciones moderadas; vender en masa sube.
{
  const mk = (ratio, I) => ({ id: 0, inflacion: I || 0, metricaInflacion: { ratioInflacion: ratio } });
  // Sin banca ni expansión (ratio en banda muerta): I se mantiene.
  let f = mk(0.07, 0.2);
  ok(HF.actualizarI_t(f) === 0.2 && f.volumenBancaUltimo === 0,
    'sin banca y ratio en banda: I se mantiene');
  // Territorio gestionado sin banca: baja.
  f = mk(0, 0.2);
  ok(Math.abs(HF.actualizarI_t(f) - 0.175) < 1e-9,
    'territorio gestionado (ratio 0) baja I (−0.025)');
  // Venta en masa con territorio gestionado: sube pese a la gestión.
  f = mk(0, 0);
  HF.registrarVolumenBanca(f, 300);
  const iMasa = HF.actualizarI_t(f);
  ok(iMasa > 0.02 && f.volumenBancaPendiente === 0 && f.volumenBancaUltimo === 300,
    `vender 300 en equivalente-oro sube I pese a gestionar (I=${iMasa.toFixed(4)})`);
  ok(Math.abs(iMasa - (0.10 * 300 / 550 - 0.025)) < 1e-9,
    'fórmula exacta: 0.10·V/(V+250) − 0.025 con V=300');
  // Operación moderada compensada por la gestión: no sube.
  f = mk(0, 0.1);
  HF.registrarVolumenBanca(f, 50); // empréstito de capital
  ok(HF.actualizarI_t(f) < 0.1,
    'empréstito de 50 con territorio gestionado no sube I (compensado)');
  // Proporcional y saturante: más volumen, más presión, con rendimientos
  // decrecientes; y el clamp ±0.15 sigue mandando.
  const presion = V => { const x = mk(0.07, 0); HF.registrarVolumenBanca(x, V); return HF.actualizarI_t(x); };
  ok(presion(100) > presion(50) && presion(1000) > presion(300),
    'la presión crece con el volumen cambiado');
  ok(presion(100000) <= 0.10 + 1e-9, 'la banca sola nunca pasa de kBanca=0.10 por turno');
  f = mk(1, 0); HF.registrarVolumenBanca(f, 100000);
  ok(HF.actualizarI_t(f) === 0.15, 'expansión loca + banca en masa: clamp +0.15 manda');
  // Acumulación de varias operaciones del turno y consumo único.
  f = mk(0.07, 0);
  HF.registrarVolumenBanca(f, 40); HF.registrarVolumenBanca(f, 60);
  ok(f.volumenBancaPendiente === 100, 'el volumen del turno se acumula entre operaciones');
  HF.actualizarI_t(f);
  const iTras = f.inflacion;
  ok(HF.actualizarI_t(f) === iTras, 'el volumen se consume una sola vez (no se recobra)');
  // Con enabled=false no se acumula (paridad).
  HF.configInflacion.enabled = false;
  f = mk(0.07, 0); HF.registrarVolumenBanca(f, 300);
  ok(!f.volumenBancaPendiente, 'con enabled=false la banca no acumula presión');
  HF.configInflacion.enabled = true;
}
// Integración con el motor: bankTrade y empréstito registran volumen, y
// el pendiente sobrevive a guardar/cargar.
{
  const { g, cells } = makeGame();
  const f = g.f[0];
  const cap = cells[0];
  f.volumenBancaPendiente = 0;
  g.cells[cells[1]].res = 3; // recurso MADERA: sin producción de madera la banca no cotiza
  const venta = HF.bankTrade(g, cap, 'wood', 'gold', 10);
  ok(venta.ok && f.volumenBancaPendiente === venta.getQty,
    `vender madera registra su equivalente-oro (${venta.getQty})`);
  const antes = f.volumenBancaPendiente;
  ok(HF.loan(g, cap).ok && f.volumenBancaPendiente === antes + HF.CFG.loan.amount,
    'el empréstito de capital registra su principal como volumen');
  const saved = HF.deserialize(JSON.parse(JSON.stringify(HF.serialize(g))));
  ok(saved.f[0].volumenBancaPendiente === f.volumenBancaPendiente,
    'el volumen pendiente sobrevive a guardar/cargar');
}

// --- 10. Cobertura para el mapa político: territorio protegido ---
// Capital con su disco completo (19 = ella + 18 alrededor), ciudad
// comunicada por camino, ciudad aislada y casilla lejana. Lo pintado
// (coberturaInflacion) y la métrica que alimenta I_t deben coincidir.
{
  let seq = 0;
  const cell = (q, r, extra) => Object.assign(
    { i: seq++, q, r, t: T.LLANO, o: 0, b: 0, cap: 0, sup: 1, comp: 0, res: 0, reconversionRestante: 0 }, extra);
  const cells = [cell(0, 0, { b: B.CIUDAD, cap: 1 })];
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
    if (!q && !r) continue;
    if (HF.hexDist({ q: 0, r: 0 }, { q, r }) <= 2) cells.push(cell(q, r));
  }
  const at = (q, r) => cells.find(c => c.q === q && c.r === r);
  at(1, 0).b = B.CAMINO; at(2, 0).b = B.CAMINO;
  const camino = cell(3, 0, { b: B.CAMINO }); cells.push(camino);
  const comunicada = cell(4, 0, { b: B.CIUDAD }); cells.push(comunicada);
  const aislada = cell(0, 5, { b: B.CIUDAD }); cells.push(aislada);
  const lejana = cell(6, 3); cells.push(lejana);
  const g = { cells }, f = { id: 0 };
  const cob = HF.coberturaInflacion(g, f);
  const m = HF.calcularMetricaInflacion(g, f);
  ok(cob.cubiertas.length === 21 && cob.sinCubrir.length === 2 && cob.totalCasillas === 23,
    `disco capital 19 + camino y ciudad comunicada cubiertos; aislada y lejana fuera (${cob.cubiertas.length}/${cob.sinCubrir.length}/${cob.totalCasillas})`);
  ok(eq(cob.emisores.slice().sort((a, b) => a - b), [0, comunicada.i].sort((a, b) => a - b)),
    'emiten la capital y la ciudad comunicada por camino');
  ok(eq(cob.ciudadesNoEmisoras, [aislada.i]), 'la ciudad aislada consta como no emisora');
  ok(cob.sinCubrir.includes(aislada.i) && cob.sinCubrir.includes(lejana.i) &&
     cob.cubiertas.includes(camino.i) && cob.cubiertas.includes(comunicada.i),
    'sin cubrir: aislada y lejana; cubiertas: camino y ciudad comunicada');
  ok(m.emisoresValidos === cob.emisores.length &&
     m.casillasCubiertasPropias === cob.cubiertas.length &&
     m.casillasEnInflacion === cob.sinCubrir.length &&
     m.totalCasillas === cob.totalCasillas &&
     Math.abs(m.ratioInflacion - cob.sinCubrir.length / cob.totalCasillas) < 1e-12,
    'la métrica coincide exactamente con la cobertura pintada');
  // Ciudad comunicada en reconversión: deja de emitir y de proteger.
  comunicada.reconversionRestante = 2;
  const cob2 = HF.coberturaInflacion(g, f);
  ok(cob2.emisores.length === 1 && cob2.ciudadesNoEmisoras.includes(comunicada.i) &&
     cob2.sinCubrir.includes(comunicada.i),
    'ciudad en reconversión no emite ni se protege a sí misma');
  comunicada.reconversionRestante = 0;
  // Sin capital: nadie emite, todo sin cubrir en el detalle; métrica a cero.
  at(0, 0).cap = 0;
  const cob3 = HF.coberturaInflacion(g, f);
  const m3 = HF.calcularMetricaInflacion(g, f);
  ok(cob3.emisores.length === 0 && cob3.cubiertas.length === 0 &&
     cob3.sinCubrir.length === cob3.totalCasillas && m3.ratioInflacion === 0,
    'sin capital no hay territorio protegido y la métrica sigue a cero');
}

if (fail) { console.error(`\n${fail} comprobaciones CON FALLOS`); process.exit(1); }
console.log('\nInflación: todo OK');
