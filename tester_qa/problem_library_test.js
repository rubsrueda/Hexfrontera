'use strict';
// Biblioteca de problemas (hf_problems): publicación y votos por RPC,
// pool del reto diario desde la biblioteca cacheada y degradación a
// local cuando la RPC/biblioteca aún no responde. Sin botón ni pantalla.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const sandbox = {
    console: { log() {}, error: console.error }, HF: {}, Date, Math, JSON, Map, Set,
    Int8Array, Uint8Array, Array, Object, String, Number, Boolean, Error, Promise,
    setTimeout, clearTimeout, Buffer, Blob, Response, CompressionStream, DecompressionStream,
    btoa, atob, navigator: { language: 'es' }, localStorage: null,
    location: { protocol: 'https:', hostname: 'federati.org', origin: 'https://federati.org', pathname: '/' },
    document: { addEventListener() {}, visibilityState: 'visible' }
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

(async () => {
  const HF = load();
  const store = {};
  HF.store = { get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; return true; }, del: k => { delete store[k]; } };

  const baseCount = HF.problems.base().length;
  ok(HF.problems.pool().length === baseCount, 'sin biblioteca el pool es la base');

  // Biblioteca responde con una fila válida (payload = problema base
  // recodificado con otro id) y una corrupta: entra la válida, la
  // corrupta no rompe nada.
  const donor = JSON.parse(JSON.stringify(HF.problems.base()[0]));
  donor.id = 'remoto-1'; donor.title = 'De la biblioteca';
  const code = await HF.problems.encode(donor);
  HF.cloud = {
    getPublishedProblems: async () => [
      { id: 'remoto-1', title: 'De la biblioteca', author_kind: 'humano',
        objective: donor.objective, payload: code, difficulty: donor.difficulty, votes_down: 2 },
      { id: 'roto-1', title: 'Roto', author_kind: 'humano',
        objective: donor.objective, payload: 'zNoEsUnProblema', difficulty: donor.difficulty, votes_down: 0 }
    ],
    voteProblemDown: async id => ({ ok: true, votes_down: 3, status: 'published' })
  };
  const refreshed = await HF.problems.refreshLibrary();
  ok(refreshed.ok && refreshed.count === 1, 'biblioteca cacheada: 1 válido, corrupto fuera');
  const pool = HF.problems.pool();
  ok(pool.length === baseCount + 1 && pool.some(p => p.id === 'remoto-1' && p.remote),
    'el pool del diario incluye la biblioteca');

  // Biblioteca caída: se conserva la caché, no se vacía el pool.
  HF.cloud.getPublishedProblems = async () => null;
  const degraded = await HF.problems.refreshLibrary();
  ok(!degraded.ok && HF.problems.library().length === 1, 'sin respuesta se conserva la caché');

  // Voto de descarte con RPC: fuera de la caché y del pool.
  const voted = await HF.problems.voteDown({ id: 'remoto-1' });
  ok(voted.ok && voted.votesDown === 3, 'voto registrado en servidor');
  ok(HF.problems.pool().length === baseCount, 'el votado sale del pool');

  // Sin RPC (aún sin aplicar): descarte local honesto.
  await HF.problems.refreshLibrary().catch(() => {});
  HF.cloud.getPublishedProblems = async () => [
    { id: 'remoto-2', title: 'Otro', author_kind: 'humano',
      objective: donor.objective, payload: code, difficulty: donor.difficulty, votes_down: 0 }];
  await HF.problems.refreshLibrary();
  HF.cloud.voteProblemDown = async () => ({ ok: false, missing: true, msg: 'falta la RPC' });
  const local = await HF.problems.voteDown({ id: 'remoto-2' });
  ok(!local.ok && local.local && local.missing, 'sin RPC el descarte es local y se dice');
  ok(!HF.problems.pool().some(p => p.id === 'remoto-2'), 'el descartado local no vuelve al pool');

  // El cliente publica solo por RPC, nunca insert directo (RLS lo deniega),
  // y el voto vive en la tarjeta del reto diario, sin pantalla nueva.
  const cloud = fs.readFileSync(path.join(__dirname, '..', 'js', 'cloud.js'), 'utf8');
  const screens = fs.readFileSync(path.join(__dirname, '..', 'js', 'screens.js'), 'utf8');
  ok(cloud.includes("rpcCheck('fn_hf_publish_problem'") && !cloud.includes("request('/hf_problems?on_conflict"),
    'publicación solo por RPC, sin insert directo');
  ok(cloud.includes("rpcCheck('fn_hf_vote_problem_down'"), 'voto por RPC');
  ok(screens.includes('voteDownDailyProblem') && !screens.includes("go('problems')"),
    'voto dentro del reto diario, sin pantalla nueva');

  // El SQL entregable valida y limita como se promete.
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'hf_problems_rpc_publicar_votos.sql'), 'utf8');
  ok(sql.includes('fn_hf_publish_problem') && sql.includes('fn_hf_vote_problem_down') &&
     sql.includes('hf_problem_votes') && sql.includes('fn_hf_rate_limit') &&
     sql.includes('enable row level security'),
    'SQL con RPC, votos, rate limit y RLS');
  ok(!/create table if not exists public\.(?!hf_)/.test(sql), 'solo tablas hf_*');

  if (fail) { console.error(fail + ' fallos'); process.exit(1); }
  console.log('problem_library_test OK');
})().catch(e => { console.error(e); process.exit(1); });
