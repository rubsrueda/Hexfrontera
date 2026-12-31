'use strict';
// Insignia de la unidad veterana en la vista normal (board.js →
// drawUnitLevel): nombre + stats efectivos + cifra de nivel, todo DENTRO de
// su propio hexágono a tamaños normales (24/34/40 px). Regresiones: la cifra
// se pintaba en (x + 0.55·fs, y + 0.55·fs), sobre el vértice sur, y el
// hexágono contiguo la tapaba; después nombre y stats iban bajo la cifra y
// desbordaban el hexágono. Ahora son dos líneas en la banda ancha (nombre
// arriba, stats con la cifra a su derecha en el cuadrante inferior derecho),
// con la fuente adaptada a la anchura interior a su altura y el nombre
// truncado con «…» solo si ni encogiendo cabe.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
let fail = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { console.error('FAIL: ' + msg); fail++; } };

const HF = {};
const store = new Map();
const sandbox = {
  console, HF, window: null,
  navigator: { onLine: false, language: 'es', userAgent: 'unit-level-badge-test' },
  location: { href: 'https://hexfrontier.test/', protocol: 'https:', hostname: 'hexfrontier.test', hash: '' },
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    key: i => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Promise, Date, Math, JSON, performance: { now: () => Date.now() },
  Image: function Image() { this.width = 0; this.height = 0; this.onload = null; this.onerror = null; },
  addEventListener() { }, removeEventListener() { },
  document: { querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() { }, remove() { } }, getContext: () => ({}) }), addEventListener() { }, body: { classList: { toggle() { } } }, documentElement: { lang: 'es', dir: 'ltr', style: {} } }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['util.js', 'config.js', 'data.js', 'i18n.js', 'names.js', 'mapgen.js', 'engine.js', 'inflation.js', 'art.js', 'board.js', 'game.js'])
  vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox);

const P = HF.Board.prototype;
const TILT = (HF.CFG && HF.CFG.view && HF.CFG.view.tilt) || .62;
const CX = 100, CY = 100;

// Media anchura interior del hexágono a una altura dy (misma geometría que
// board.js: banda central vertical + chaflán hacia los vértices).
function halfWidthAt(dy, fs) {
  const hh = fs * TILT, flat = hh * .5, ady = Math.abs(dy);
  if (ady >= hh) return 0;
  if (ady <= flat) return fs * Math.sqrt(3) / 2;
  return fs * Math.sqrt(3) / 2 * (hh - ady) / (hh - flat);
}

function recorder() {
  const ops = [];
  const ctx = {
    ops, font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', textAlign: '', textBaseline: '',
    measureText(s) { const size = +(String(this.font).match(/([\d.]+)px/) || [0, 8])[1]; return { width: String(s).length * size * .62 }; },
    fillText(t, x, y) { ops.push({ op: 'fillText', t, x, y, fill: this.fillStyle, font: this.font, align: this.textAlign }); },
    strokeText(t, x, y) { ops.push({ op: 'strokeText', t, x, y, stroke: this.strokeStyle, width: this.lineWidth, font: this.font, align: this.textAlign }); },
    save() { }, restore() { }
  };
  return ctx;
}

function draw(u, size) {
  const ctx = recorder();
  const geo = P.drawUnitLevel.call(Object.create(P), ctx, u, CX, CY, size);
  return { ctx, geo, ops: ctx.ops, texts: ctx.ops.filter(o => o.op === 'fillText') };
}

// Margen mínimo de una caja de texto dentro del hexágono (negativo = fuera).
function boxRoom(box, size) {
  const hw = box.w / 2, hh = box.h / 2;
  let worst = Infinity;
  for (const [px, py] of [[box.x - hw, box.y - hh], [box.x + hw, box.y - hh], [box.x - hw, box.y + hh], [box.x + hw, box.y + hh]])
    worst = Math.min(worst, halfWidthAt(py - CY, size) - Math.abs(px - CX));
  return worst;
}
const allInside = (geo, size) => geo && geo.lines.every(l => boxRoom(l, size) >= -1e-6);

// 1. La vista normal solo marca unidades veteranas (N2+); N1 no lleva insignia.
{
  ok(typeof P.drawUnitLevel === 'function', 'existe drawUnitLevel()');
  const r = draw({ type: 'INF', tier: 1, owner: 1 }, 40);
  ok(r.geo === null && r.texts.length === 0, 'N1 no dibuja insignia (no hay nada que tapar)');
}

// 2. Nombre + stats + cifra, sin quitar información, para N2/N3/N4 a tamaños
//    normales y mayores: el nombre estándar no se trunca y los stats van
//    completos, con fuentes adaptadas y halo oscuro.
{
  const statsOf = { 2: '⚔2🛡2🥾3', 3: '⚔3🛡3🥾3', 4: '⚔4🛡4🥾3' };
  for (const tier of [2, 3, 4]) {
    for (const size of [24, 34, 40, 58]) {
      const r = draw({ type: 'INF', tier, owner: 1 }, size);
      const digit = r.texts.find(o => o.t === String(tier));
      const name = r.texts.find(o => o.t === 'Infantería');
      const stats = r.texts.find(o => o.t === statsOf[tier]);
      ok(r.texts.length === 3 && !!digit && !!name && !!stats,
        `N${tier} @${size}px: nombre, stats y cifra "${tier}" (${r.texts.map(o => o.t).join(' | ')})`);
      const px = r.geo && r.geo.font;
      ok(px >= 7 && px <= Math.min(size * .32, 11) + 1e-9, `N${tier} @${size}px: cifra reducida (${px.toFixed(1)}px ≤ ${Math.min(size * .32, 11).toFixed(1)})`);
      ok(px < size * .5, `N${tier} @${size}px: menor que la fuente antigua 0.5·fs (${(size * .5).toFixed(1)}px)`);
      ok(r.geo.name.font >= 4.5 && r.geo.name.font <= Math.min(size * .25, 9) + 1e-9,
        `N${tier} @${size}px: fuente del nombre adaptada (${r.geo.name.font.toFixed(1)}px)`);
      ok(r.geo.stats.font >= 4.5 && r.geo.stats.font <= Math.min(size * .23, 8) + 1e-9,
        `N${tier} @${size}px: fuente de stats adaptada (${r.geo.stats.font.toFixed(1)}px)`);
      const halo = r.ops.find(o => o.op === 'strokeText' && o.t === String(tier));
      ok(!!halo && halo.width >= Math.max(2, px * .55), `N${tier} @${size}px: halo oscuro que separa la cifra del arte`);
      ok(r.texts.every(o => o.align === 'center'), `N${tier} @${size}px: cada línea centrada en su ancla`);
      ok(name.y < stats.y && digit.y === stats.y && digit.x > stats.x,
        `N${tier} @${size}px: nombre arriba, cifra a la derecha de los stats`);
    }
  }
}

// 3. Las cajas de las tres líneas quedan dentro del hexágono propio.
{
  for (const tier of [2, 3, 4]) {
    for (const size of [24, 34, 40, 58, 80]) {
      const r = draw({ type: 'INF', tier, owner: 1 }, size);
      const worst = Math.min(...r.geo.lines.map(l => boxRoom(l, size)));
      ok(allInside(r.geo, size), `N${tier} @${size}px: nombre, stats y cifra caben en la casilla (margen mínimo ${worst.toFixed(1)}px)`);
      ok(r.geo.x > CX && r.geo.y > CY, `N${tier} @${size}px: la cifra sigue en el cuadrante inferior derecho`);
      ok(r.geo.name.x === CX && r.geo.name.y < CY, `N${tier} @${size}px: el nombre va centrado en la banda ancha`);
    }
  }
  // Todos los tipos, con su nombre completo, a tamaños normales.
  for (const type of ['INF', 'ENG', 'ARC', 'CAB', 'SIE', 'BAR']) {
    for (const size of [24, 34, 40]) {
      const r = draw({ type, tier: 2, owner: 1 }, size);
      ok(allInside(r.geo, size) && r.geo.name.text === HF.UNITS[type].name,
        `${type} @${size}px: «${HF.UNITS[type].name}» completo y la insignia cabe`);
    }
  }
  // Nombre propio largo: se trunca con «…» y aun así cabe; stats y cifra intactos.
  for (const size of [24, 34, 40]) {
    const r = draw({ type: 'CAB', tier: 3, owner: 1, name: 'Alejandro Magno de Macedonia' }, size);
    ok(r.geo.name.text.endsWith('…') && r.geo.name.text.length < 'Alejandro Magno de Macedonia'.length,
      `@${size}px: nombre largo truncado («${r.geo.name.text}»)`);
    ok(allInside(r.geo, size) && r.texts.some(o => o.t === '3') && r.geo.stats.text.startsWith('⚔'),
      `@${size}px: con nombre truncado la insignia cabe y no pierde stats ni cifra`);
  }
}

// 4. A zoom lejano (casilla más pequeña que la cifra) se oculta en vez de
//    desbordar el hexágono.
{
  for (const size of [8, 12, 18]) {
    const r = draw({ type: 'ARC', tier: 3, owner: 1 }, size);
    ok(r.geo === null && r.texts.length === 0, `@${size}px: sin insignia ilegible fuera de la casilla`);
  }
}

// 5. La cifra no usa la posición antigua (0.55·fs a la derecha y abajo).
{
  for (const size of [24, 34, 40, 58]) {
    const r = draw({ type: 'INF', tier: 2, owner: 1 }, size);
    const txt = r.texts.find(o => o.t === '2');
    ok(txt.x < CX + size * .55 && txt.y < CY + size * .55, `@${size}px: ancla interior (${(txt.x - CX).toFixed(1)}, ${(txt.y - CY).toFixed(1)})`);
  }
}

// 6. draw(): la insignia va en la pasada final, después del edificio del
//    hexágono del sur que antes la tapaba, y sus cajas caen en la casilla propia.
{
  const T = HF.T, B = HF.B;
  const paint = [];
  const ctx = new Proxy({
    measureText(s) { const size = +(String(this.font).match(/([\d.]+)px/) || [0, 8])[1]; return { width: String(s).length * size * .62 }; },
    createRadialGradient() { return { addColorStop() { } }; },
    createLinearGradient() { return { addColorStop() { } }; },
    fillText(t, x, y) { paint.push({ op: 'text', t, x, y, font: this.font, fill: this.fillStyle, idx: paint.length }); },
    strokeText(t, x, y) { paint.push({ op: 'stroke', t, x, y, idx: paint.length }); }
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol') return undefined;
      return function () { };
    },
    set(target, key, val) { target[key] = val; return true; }
  });
  const cells = new Array(49).fill(null);
  const north = { i: 24, q: 0, r: 0, t: T.LLANO, o: 0, b: 0, res: 0, u: { type: 'INF', tier: 2, owner: 0, mv: 1, at: 1 } };
  const south = { i: 25, q: 0, r: 1, t: T.LLANO, o: 1, b: B.CIUDAD, res: 0, u: { type: 'ARC', tier: 1, owner: 1, mv: 1, at: 1 } };
  cells[24] = north; cells[25] = south;
  const game = { turn: 1, cur: 0, mySeat: 0, cells, f: [], caravans: [], storms: [] };
  const board = Object.create(P);
  Object.assign(board, {
    ctx, dpr: 1, cam: { x: 0, y: 0, z: 1 }, size: 24, R: 3, cells, game, W: 400, H: 400,
    fogMap: null, over: new Map(), sel: -1, drag: null, mode: 'play', viewMode: 'normal',
    colors: ['#3b82f6', '#ef4444'], parts: null, bubbles: null, _order: null,
    fx: [], pulses: [], _shakeUntil: 0, hop: null
  });
  for (const k of ['pos', 'toScreen', '_level', '_lift', '_neighbor']) board[k] = P[k];
  board._shore = () => false;
  board._drawClouds = board._drawParts = board._drawStorms = board._drawCaravans = board._drawCoastalExtrusion = () => { };
  P.draw.call(board);

  const badge = ['2', 'Infantería', '⚔2🛡2🥾3']
    .map(t => paint.find(o => o.op === 'text' && o.t === t && /Plus Jakarta/.test(o.font)));
  const lvl = badge[0];
  const city = paint.find(o => o.op === 'text' && o.t === HF.BICON[B.CIUDAD]);
  ok(badge.every(Boolean) && !!city, 'draw() pinta nombre, stats, cifra y el edificio del hexágono contiguo');
  ok(badge.every(o => o && city && o.idx > city.idx), 'la insignia se pinta en la pasada final, DESPUÉS del edificio del sur');

  const fs2 = board.size * board.cam.z;
  const [nx, ny0] = board.toScreen(...board.pos(north));
  const [sx, sy0] = board.toScreen(...board.pos(south));
  const ny = ny0 - board._level(north), sy2 = sy0 - board._level(south);
  const cornersOf = o => {
    if (!o) return [];
    const px = +(o.font.match(/([\d.]+)px/) || [0, 0])[1];
    const hw = String(o.t).length * px * .62 / 2, hh = px / 2;
    return [[o.x - hw, o.y - hh], [o.x + hw, o.y - hh], [o.x - hw, o.y + hh], [o.x + hw, o.y + hh]];
  };
  const inHex = (px2, py2, cx, cy) => Math.abs(py2 - cy) < fs2 * TILT && Math.abs(px2 - cx) <= halfWidthAt(py2 - cy, fs2);
  ok(badge.every(o => o && cornersOf(o).every(([x2, y2]) => inHex(x2, y2, nx, ny))),
    'draw(): nombre, stats y cifra caen dentro de la casilla propia');
  ok(badge.every(o => o && !cornersOf(o).some(([x2, y2]) => inHex(x2, y2, sx, sy2))),
    'draw(): la insignia no invade el hexágono contiguo del sur');

  // En la vista de recursos las unidades van atenuadas: la insignia se omite.
  paint.length = 0;
  board.viewMode = 'resource';
  P.draw.call(board);
  ok(!paint.some(o => o.op === 'text' && ['2', 'Infantería', '⚔2🛡2🥾3'].includes(o.t)),
    'vista de recursos: sin insignia a plena opacidad');
}

if (fail) { console.error(`\n${fail} comprobaciones CON FALLOS`); process.exit(1); }
console.log('\nInsignia de unidad en el mapa: todo OK');
