'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js', 'federatiAPI.js'), 'utf8');
const load = (sandbox, file) => vm.runInContext(fs.readFileSync(path.join(root, 'js', file), 'utf8'), sandbox);
function create(search) {
  const sandbox = { console, URLSearchParams, location: { search }, document: {
    getElementById: () => ({ classList: { contains: () => !sandbox.modalOpen } }),
    querySelectorAll: () => sandbox.overlayOpen ? [{ getClientRects: () => [1] }] : []
  } };
  sandbox.window = sandbox;
  sandbox.HF = {};
  vm.createContext(sandbox);
  for (const file of ['util.js', 'config.js', 'data.js', 'engine.js', 'inflation.js']) load(sandbox, file);
  sandbox.HF.art = { onLoad() {}, preload() {} };
  load(sandbox, 'board.js');
  vm.runInContext(source, sandbox);
  return sandbox;
}

for (const query of ['', '?qa=false', '?qa=0', '?other=1']) {
  assert.strictEqual(create(query).federatiAPI, undefined, 'la API no debe activarse por defecto');
}
assert.ok(create('?qa=true').federatiAPI);

const win = create('?qa=1'), HF = win.HF, api = win.federatiAPI;
assert.strictEqual(api.obtenerEstadoGeneral().pantallaActual, 'intro');
assert.throws(() => api.obtenerEstado(), /No hay una partida activa/);
assert.strictEqual(api.obtenerMapa().length, 0);
assert.strictEqual(api.clicHexagono(0, 0).ok, false);

const cells = [
  { i: 0, q: 0, r: 0, t: HF.T.LLANO, o: 0, b: HF.B.CIUDAD, cap: 1, sup: 1,
    u: { type: 'INF', tier: 2, owner: 0, mv: 1, vet: { atk: 1, def: -1 } } },
  { i: 1, q: 1, r: 0, t: HF.T.COLINA, o: 1, b: HF.B.BASTION, sup: 0,
    u: { type: 'CAB', tier: 1, owner: 1, mv: 1 } },
  { i: 2, q: 2, r: 0, t: HF.T.LLANO, o: 1, b: HF.B.CIUDAD, cap: 1, sup: 1,
    u: { type: 'INF', tier: 3, owner: 1, mv: 1 } },
  { i: 3, q: 3, r: 0, t: HF.T.MAR, o: -1, b: 0, sup: 0 }
];
const g = { cells, f: [{ id: 0, tags: [] }, { id: 1, tags: [] }], fog: 'FULL', fogMap: [2, 1, 0, 2],
  turn: 3, cur: 0, mode: 'campaign', meta: { act: 0, level: 0 }, caravans: [] };
const board = Object.create(HF.Board.prototype);
Object.assign(board, { cells, R: 3, size: 24, W: 800, H: 600, cam: { x: 0, y: 0, z: 1 },
  cv: { getBoundingClientRect: () => ({ left: 30, top: 50, width: 400, height: 300 }) },
  draw() {}, h: { onTap(i) { ctx.st.sel = i; } } });
const ctx = { g, board, st: { sel: -1, busy: false, opts: new Map(), pending: null, drawer: null },
  playerSeat: () => 0, objectiveText: () => 'Controla 14 casillas' };
HF.cur = () => ctx;
HF.stockFor = () => ({ gold: 30, food: 20, wood: 10 });
HF.preview = () => ({ inc: { gold: 8, food: 4, wood: 2 }, upkeepGold: 3, upkeep: 1, loan: 2 });
const basic = api.obtenerEstado();
assert.strictEqual(JSON.stringify(basic), JSON.stringify({
  turno: 3, recursos: { oro: 30, trigo: 20, madera: 10 },
  casillasControladas: 1, estadoPartida: 'jugando'
}));
let state = api.obtenerEstadoGeneral();
assert.strictEqual(state.misionId, '1-1');
assert.strictEqual(state.casillasControladas, 1);
assert.strictEqual(state.recursos.oroBalance, 3);
assert.strictEqual(state.recursos.trigoBalance, 3);
assert.strictEqual(state.recursos.maderaBalance, 2);

let map = api.obtenerMapa();
assert.strictEqual(map.length, 3, 'no incluye casillas sin explorar');
const hidden = map.find(c => c.q === 1);
assert.strictEqual(hidden.visible, false);
assert.strictEqual(hidden.dueno, null);
assert.strictEqual(hidden.edificio, null);
assert.strictEqual(hidden.unidad, null);
assert.strictEqual(hidden.aislada, null);
cells[1].u.type = 'SIE';
assert.strictEqual(api.obtenerMapa().find(c => c.q === 1).unidad, null);
assert.strictEqual(map[0].unidad.ataque, 3);
assert.strictEqual(map[0].unidad.defensa, 1);
assert.strictEqual(map[0].edificio, 'ciudad');
assert.strictEqual(map.find(c => c.q === 3).aislada, false);
cells[3].res = HF.RES.ORO;
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).terreno, 'oro');
assert.strictEqual(api.centrarEn(2, 0).ok, false);
assert.strictEqual(api.clicHexagono(2, 0).ok, false);
assert.strictEqual(api.clicHexagono('0', 0).ok, false);
assert.strictEqual(api.clicHexagono(0, 0).ok, true);
assert.strictEqual(ctx.st.sel, 0);
assert.strictEqual(api.obtenerMapa()[0].unidad.seleccionada, true);

ctx.st.opts.set(3, { k: 'move' });
ctx.st.opts.set(1, { k: 'atk', ok: true });
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, 'mover');
assert.strictEqual(api.obtenerMapa().find(c => c.q === 1).accionValida, null);
ctx.st.opts.set(3, { k: 'atk', ok: false });
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, null);
ctx.st.opts.set(3, { k: 'fuse', alt: [{ k: 'shoot' }] });
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, 'atacar');
ctx.st.opts.set(3, { k: 'fuse' });
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, null);
ctx.st.pending = { kind: 'build', cells: new Set([3]) };
ctx.st.drawer = 'build';
assert.strictEqual(api.obtenerEstadoGeneral().menuAbierto, 'construir');
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, 'construir');
ctx.st.pending.kind = 'unit';
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, null);
win.modalOpen = true;
assert.strictEqual(api.clicHexagono(0, 0).ok, false);
assert.strictEqual(api.obtenerMapa().find(c => c.q === 3).accionValida, null);
win.modalOpen = false;
win.overlayOpen = true;
assert.strictEqual(api.clicHexagono(0, 0).ok, false);
win.overlayOpen = false;
g.online = {};
let room = { game_phase: 'TURN_BASED', active_player: 'other', players_data: [
  { player_id: 'me', seat: 1 }, { player_id: 'other', seat: 2 }
] };
HF.online = { room: () => room, playerId: () => 'me', players: r => r.players_data };
HF.onlineResult = () => null;
assert.strictEqual(api.obtenerEstado().estadoPartida, 'jugando');
assert.strictEqual(api.obtenerEstadoGeneral().faccionActiva, 'rival');
assert.strictEqual(api.clicHexagono(0, 0).ok, false);
room.active_player = 'me';
assert.strictEqual(api.obtenerEstadoGeneral().faccionActiva, 'jugador');
assert.strictEqual(api.clicHexagono(0, 0).ok, true);
room.game_phase = 'SIMULTANEOUS';
assert.strictEqual(api.obtenerEstadoGeneral().faccionActiva, 'simultanea');
HF.onlineResult = () => ({ won: false });
assert.strictEqual(api.obtenerEstado().estadoPartida, 'derrota');
g.online = null;

// Compatibilidad con tableros antiguos aún presentes en la caché del navegador.
ctx.playerSeat = 1;
g.mySeat = 0;
g.cur = 1;
assert.strictEqual(api.obtenerEstado().casillasControladas, 2);
assert.strictEqual(api.obtenerMapa().find(c => c.q === 0).dueno, 'rival');
assert.strictEqual(api.clicHexagono(0, 0).ok, true);
delete ctx.playerSeat;
delete ctx.objectiveText;
g.mySeat = 1;
g.goal = { type: 'territory', n: 14 };
assert.strictEqual(api.obtenerEstadoGeneral().objetivoTexto, 'Controla 14 casillas');
assert.strictEqual(api.obtenerEstado().casillasControladas, 2);
assert.strictEqual(api.clicHexagono(0, 0).ok, true);
delete g.mySeat;
g.cur = 0;
assert.strictEqual(api.obtenerEstado().casillasControladas, 1);
ctx.playerSeat = () => 0;
ctx.objectiveText = () => 'Controla 14 casillas';

const first = api.obtenerMapa().find(c => c.q === 3);
board.zoomAt(2, 200, 150);
const zoomed = api.obtenerMapa().find(c => c.q === 3);
assert.notStrictEqual(first.px, zoomed.px);
const rect = board.cv.getBoundingClientRect();
assert.strictEqual(board.hit((zoomed.px - rect.left) * board.W / rect.width,
  (zoomed.py - rect.top) * board.H / rect.height), (3 + board.R) * (2 * board.R + 1) + board.R);
assert.strictEqual(api.centrarEn(3, 0).ok, true);
const centered = api.obtenerMapa().find(c => c.q === 3);
assert.strictEqual(centered.px, 230);
assert.strictEqual(centered.py, 200);

g.fog = 'NONE';
assert.strictEqual(api.obtenerMapa().length, 4);
assert.strictEqual(api.obtenerMapa().find(c => c.q === 2).edificio, 'ciudad');
assert.strictEqual(api.obtenerMapa().find(c => c.q === 1).unidad.movimientosRestantes, 1);
g.over = { won: true };
assert.strictEqual(api.obtenerEstadoGeneral().pantallaActual, 'victoria');
assert.strictEqual(api.obtenerEstado().estadoPartida, 'victoria');
assert.strictEqual(api.clicHexagono(0, 0).ok, false);
g.over = { won: false };
assert.strictEqual(api.obtenerEstado().estadoPartida, 'derrota');

console.log('TODO OK: federatiAPI');
