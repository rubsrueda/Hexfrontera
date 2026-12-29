/* tester_qa/agent_api_test.js — PROPUESTA (28-12-2026)
   Pruebas de contrato para js/agent-api.js, en el estilo de tools/test_sim.js.
   Uso: node tester_qa/agent_api_test.js
   Criterios: enumeración legal, observación sin fugas de niebla, agente
   aleatorio completa partidas sin excepciones y determinismo con semilla. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const JS = path.join(__dirname, '..', 'js');
const G = {};
G.window = G; G.globalThis = G; G.console = console;
G.setTimeout = setTimeout; G.clearTimeout = clearTimeout;
G.performance = { now: () => Date.now() };
G.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
G.location = { protocol: 'file:' }; G.navigator = { language: 'es' };
const ctx = vm.createContext(G);
const files = ['config.js', 'util.js', 'names.js', 'data.js', 'mapgen.js',
               'diplomacy.js', 'engine.js', 'inflation.js', 'ai.js', 'agent-api.js'];
for (const f of files) {
  try { vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f }); }
  catch (e) { console.log('carga ' + f + ': ' + e.message); process.exit(1); }
}
const HF = ctx.HF;
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'OK  ' : 'FAIL') + ' · ' + m); };

function makeGame(seed, fog) {
  const facs = [0, 1].map(k => {
    const t = HF.defaultTribe(); t.name = 'F' + k; t.human = k === 0; return t;
  });
  return HF.newGame({ R: 9, seed, biome: 'plains', fog: fog || 'FULL',
                      factions: facs, mode: 'skirmish', goal: { type: 'conquer' } });
}

// 1) legalActions enumera y siempre incluye endTurn; fuera de turno, vacío.
{
  const g = makeGame(7);
  g.cur = 1;
  const legal = HF.legalActions(g, 1);
  ok(legal.length > 1, 'legalActions devuelve acciones (' + legal.length + ')');
  ok(legal.some(a => a.type === 'endTurn'), 'endTurn siempre legal');
  ok(HF.legalActions(g, 0).length === 0, 'fuera de turno no se enumera');
  ok(legal.every(a => a.type !== 'unit' || g.cells[a.from].u.owner === 1),
     'solo acciones de unidades propias');
}

// 2) observe no filtra: con niebla, ninguna unidad enemiga fuera de visión,
//    y la observación es JSON puro.
{
  const g = makeGame(11, 'FULL');
  const obs = HF.observe(g, 0);
  const json = JSON.stringify(obs);
  ok(json.length > 0 && JSON.parse(json).turn === g.turn, 'observe es JSON serializable');
  const enemyUnits = obs.cells.filter(c => c.unit && c.unit.owner !== 0);
  ok(enemyUnits.length === 0, 'sin unidades enemigas visibles al inicio con niebla');
  ok(obs.cells.length < g.cells.filter(Boolean).length,
     'la niebla oculta parte del mapa (' + obs.cells.length + ' casillas conocidas)');
  ok(obs.me.gold === g.f[0].gold, 'recursos propios correctos');
}

// 3) Agente aleatorio legal juega turnos completos sin excepciones,
//    enchufado como aiPlay en HF.endTurn.
{
  const g = makeGame(23, 'NONE');
  let s = 99;
  const agente = HF.randomAgent(() => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; });
  let err = null, turns = 0;
  try {
    for (let t = 0; t < 30 && !g.over; t++) {
      HF.endTurn(g, (gg, seat) => HF.runAgent(gg, seat, agente));
      turns++;
    }
  } catch (e) { err = e; }
  ok(!err, '30 rondas con agente externo sin excepciones' + (err ? ' → ' + err.message : ''));
  ok(turns > 0, 'la partida avanzó (' + turns + ' rondas, turno ' + g.turn + ')');
}

// 4) Determinismo: misma semilla + mismo agente => mismo estado serializado.
{
  const run = () => {
    const g = makeGame(31, 'NONE');
    let s = 12345;
    const rand = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const agente = HF.randomAgent(rand);
    for (let t = 0; t < 15 && !g.over; t++) {
      HF.endTurn(g, (gg, seat) => HF.runAgent(gg, seat, agente));
    }
    const ser = HF.serialize(g);
    delete ser.startedAt; delete ser.replayCreatedAt; delete ser.replayId;
    return JSON.stringify(ser);
  };
  ok(run() === run(), 'misma semilla y agente => mismo estado final');
}

console.log(fails ? '\n' + fails + ' FALLOS' : '\nTODO OK');
process.exit(fails ? 1 : 0);
