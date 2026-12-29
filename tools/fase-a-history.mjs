#!/usr/bin/env node
/**
 * tools/fase-a-history.mjs — Reconstrucción de solo lectura de las métricas
 * de Fase A en partidas antiguas.
 *
 * Fuentes (Supabase, mismas que tools/ai-train.mjs):
 *   1. hf_map_scores.replay_code      → 55 replays de mapas comunitarios.
 *   2. hf_online_matches (FINISHED)   → partidas online terminadas.
 *
 * Qué hace:
 *   - Decodifica cada replay con el motor actual.
 *   - Lo reproduce fase a fase sin ejecutar la IA.
 *   - Al inicio de cada ronda (cuando `g.cur === 0`) toma una foto limpia de
 *     las dos primeras facciones y calcula `HF.aiAnalysis(g, seat).metrics`.
 *   - Guarda solo métricas derivadas; NO guarda `replay_code` ni estados
 *     completos. Las partidas con más de dos facciones se contabilizan pero no
 *     entran en la comparación (el rival principal puede no ser el humano).
 *   - Si el replay deja de ser compatible, se detiene en la última ronda
 *     completa. No se inventan turnos posteriores.
 *
 * Requisitos:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   (pueden cargarse con --env-file de Node, como en tools/ai-train.mjs)
 *
 * Uso:
 *   node --env-file=".../.env.local" tools/fase-a-history.mjs
 *   node --env-file=".../.env.local" tools/fase-a-history.mjs --out=resultados/fase_a_historico.json
 *   node --env-file=".../.env.local" tools/fase-a-history.mjs --horizon=12 --limit=10
 *
 * Salida:
 *   resultados/fase_a_historico.json
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'js');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const hit = args.find(a => a === '--' + name || a.startsWith('--' + name + '='));
  if (!hit) return def;
  const parts = hit.split('=');
  return parts.length > 1 ? parts[1] : true;
};
const HORIZON = Math.max(1, Number(opt('horizon', 12)));
const LIMIT = Math.max(0, Number(opt('limit', 0))) || Infinity;
const OUT = path.resolve(ROOT, String(opt('out', 'resultados/fase_a_historico.json')));
const MAX_G_TURN = HORIZON + 1; // fila de timeline = inicio del turno siguiente

const URL_BASE = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error('[fase-a-history] Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY.');
  console.error('  Usa: node --env-file=".../.env.local" tools/fase-a-history.mjs');
  process.exit(1);
}

/* ---------------------------------------------------------------------------
   1. Motor en sandbox Node (sin DOM).
   ------------------------------------------------------------------------- */
const sandbox = {
  console, HF: {}, Date, Math, JSON, Map, Set,
  Int8Array, Int16Array, Int32Array, Uint8Array, Float32Array,
  Array, Object, String, Number, Boolean, Error,
  performance: { now: () => Date.now() },
  Blob, Response, CompressionStream, DecompressionStream,
  TextEncoder, TextDecoder, URL, URLSearchParams,
  setTimeout, clearTimeout, crypto: globalThis.crypto,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary')
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const FILES = [
  'util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js', 'engine.js', 'inflation.js',
  'diplomacy.js', 'diplomacy_ai.js', 'replay.js', 'progress.js', 'ai.js'
];
for (const f of FILES) {
  vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox, { filename: f });
}
const HF = sandbox.HF;
HF.updateFog = () => { };

const rest = async q => {
  const r = await fetch(`${URL_BASE}/rest/v1/${q}`, {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 240)}`);
  return r.json();
};

/* ---------------------------------------------------------------------------
   2. Foto compacta de una facción.
   ------------------------------------------------------------------------- */
function compactSeat(g, seat, tag) {
  const a = HF.aiAnalysis(g, seat);
  if (!a || !a.metrics) return null;
  const m = a.metrics;
  return {
    turn: g.turn - 1,               // turno completo; 0 = estado inicial
    seat,
    tag,
    phase: m.phaseMode,
    gain: m.landGainTurn,
    expected: m.expectedLandGain,
    newCities: m.newCitiesTotal,
    milestone: m.cityMilestoneMet,
    gapLand: m.gapLand.diff,
    ownLand: m.gapLand.own,
    rivalLand: m.gapLand.rival,
    prodGold: m.gapProd.own.gross.gold,
    prodFood: m.gapProd.own.gross.food,
    netGold: m.gapProd.own.net.gold,
    netFood: m.gapProd.own.net.food,
    rivalProdGold: m.gapProd.rival.gross.gold,
    rivalProdFood: m.gapProd.rival.gross.food,
    upkeepGold: m.ownArmyUpkeep.gold,
    upkeepFood: m.ownArmyUpkeep.food,
    rivalUpkeepGold: m.rivalArmyUpkeep.gold,
    costGold: m.ownArmyCost.gold,
    costFood: m.ownArmyCost.food,
    units: m.ownArmyCost.units,
    rivalCostGold: m.rivalArmyCost.gold,
    rivalUnits: m.rivalArmyCost.units,
    contact: !!m.contact.active,
    contactTurn: m.contact.turn
  };
}

function snapshot(g, tag) {
  const out = [];
  for (const seat of [0, 1]) {
    if (g.f[seat] && g.f[seat].alive) {
      const s = compactSeat(g, seat, tag);
      if (s) out.push(s);
    }
  }
  return out;
}

/* ---------------------------------------------------------------------------
   3. Reproducción de un payload.
   ------------------------------------------------------------------------- */
function replayPayload(payload) {
  const g = HF.newGame(Object.assign({}, payload.setup, { isReplay: true }));
  g.fog = 'NONE';
  g.fogMap = null;
  HF.updateFog(g);

  const samples = [];
  let applied = 0;
  let phases = 0;
  let error = null;

  // Estado inicial (turno 0). No se usa para el ritmo, pero documenta el
  // punto de partida y permite detectar replays incompatibles desde el inicio.
  samples.push(...snapshot(g, 'initial'));

  for (let idx = 0; idx < payload.log.length; idx++) {
    const entry = payload.log[idx];
    try {
      if (entry[0] === 4) {
        HF.replayPhase(g, entry[1]);
        phases++;
        if (g.cur === 0) {
          if (g.over) break;
          const last = samples.length ? samples[samples.length - 1].turn : 0;
          if (g.turn - 1 > last && g.turn <= MAX_G_TURN) {
            samples.push(...snapshot(g, 'roundStart'));
          }
        }
      } else {
        HF.replayApply(g, entry);
        applied++;
      }
      if (g.over || g.turn > MAX_G_TURN) break;
    } catch (e) {
      error = {
        idx,
        kind: entry[0],
        turn: g.turn,
        cur: g.cur,
        msg: e.message || String(e)
      };
      break;
    }
  }

  const maxTurn = samples.reduce((m, s) => Math.max(m, s.turn), 0);
  return {
    samples,
    applied,
    phases,
    error,
    maxTurn,
    finalTurn: g.turn,
    over: !!g.over
  };
}

/* ---------------------------------------------------------------------------
   4. Fuentes.
   ------------------------------------------------------------------------- */
const mapRows = await rest(
  'hf_map_scores?select=id,map_key,won,turns,score,created_at,replay_code' +
  '&replay_code=not.is.null&order=created_at.asc'
);
const onlineRows = await rest(
  'hf_online_matches?select=id,room_code,status,created_at,state_json' +
  '&status=eq.FINISHED&order=id.asc'
);

const games = [];
const errors = {};
const source = {
  mapScores: mapRows.length,
  onlineFinished: onlineRows.length,
  decoded: 0,
  decodeErrors: 0,
  twoFaction: 0,
  wonTrue: 0
};

const bump = (obj, key) => { obj[key] = (obj[key] || 0) + 1; };

let processed = 0;
for (const row of mapRows) {
  if (processed >= LIMIT) break;
  processed++;
  let payload;
  try {
    payload = await HF.decodeReplay(String(row.replay_code || '').trim());
    source.decoded++;
  } catch (e) {
    source.decodeErrors++;
    bump(errors, 'decode: ' + e.message);
    continue;
  }
  if (row.won === true) source.wonTrue++;
  const r = replayPayload(payload);
  const nF = payload.setup.factions ? payload.setup.factions.length : 0;
  if (nF === 2) source.twoFaction++;
  if (r.error) bump(errors, r.error.msg);

  // Solo las partidas de dos facciones entran en la comparación AI↔humano.
  if (nF !== 2) continue;
  games.push({
    id: String(row.id || '').slice(0, 8),
    source: 'map_score',
    created: row.created_at || null,
    won: row.won === true,
    metaTurns: row.turns || null,
    R: payload.setup.R,
    biome: payload.setup.biome,
    nF,
    custom: !!(payload.setup.customCells && payload.setup.customCells.length),
    maxTurn: r.maxTurn,
    finalTurn: r.finalTurn,
    over: r.over,
    error: r.error,
    samples: r.samples
  });
  console.log(`[fase-a-history] ${games.length}  ${row.id.slice(0, 8)}  ` +
    `turnos ${r.maxTurn}  ${r.error ? 'ERR ' + r.error.msg : 'ok'}`);
}

// La partida online se documenta aunque no sea reconstruible: su timeline
// antigua solo tiene {t, gold, terr, units}, sin land/cities.
for (const row of onlineRows) {
  let payload = null;
  let state = null;
  try {
    state = typeof row.state_json === 'string' ? JSON.parse(row.state_json) : row.state_json;
    const setup = {
      mode: state.mode || 'skirmish',
      seed: state.seed,
      R: state.R,
      biome: state.biome,
      fog: 'NONE',
      difficulty: state.difficulty || 'normal',
      goal: state.goal,
      meta: state.meta,
      startRes: state.startRes,
      factions: (state.f || []).map(f => ({
        name: f.name, color: f.color, crest: f.crest, human: !!f.human,
        alma_path: f.alma_path, arma_path: f.arma_path, victoria_path: f.victoria_path
      }))
    };
    payload = { v: 1, setup, log: state.replayLog || [] };
  } catch (e) {
    bump(errors, 'online state: ' + e.message);
    continue;
  }
  const r = replayPayload(payload);
  if (r.error) bump(errors, r.error.msg);
  games.push({
    id: 'online:' + String(row.room_code || row.id),
    source: 'online',
    created: row.created_at || null,
    won: !!(state.over && state.over.won),
    metaTurns: state.over && state.over.turn != null ? state.over.turn : null,
    R: state.R,
    biome: state.biome,
    nF: (state.f || []).length,
    custom: false,
    maxTurn: r.maxTurn,
    finalTurn: r.finalTurn,
    over: r.over,
    error: r.error,
    oldTimeline: Array.isArray(state.timeline)
      ? { rows: state.timeline.length, fields: Object.keys(state.timeline[0] || {}) }
      : null,
    samples: r.samples
  });
}

/* ---------------------------------------------------------------------------
   5. Cobertura y salida.
   ------------------------------------------------------------------------- */
const coverage = {};
for (let t = 1; t <= HORIZON; t++) {
  coverage[t] = games.filter(g => g.samples.some(s => s.turn === t && s.seat === 0)).length;
}
const meta = {
  generatedAt: new Date().toISOString(),
  horizon: HORIZON,
  source,
  decodedGames: source.decoded,
  analyzedTwoFaction: games.filter(g => g.source === 'map_score').length,
  coverage,
  errors,
  note: 'Métricas reconstruidas con el motor actual; se detiene en la última ronda completa si el replay diverge. No se guardan códigos de replay.'
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ meta, games }, null, 1));
console.log('\n[fase-a-history] escrito ' + path.relative(ROOT, OUT));
console.log('[fase-a-history] fuentes:', JSON.stringify(meta.source));
console.log('[fase-a-history] cobertura:', JSON.stringify(coverage));
console.log('[fase-a-history] errores:', JSON.stringify(errors));
