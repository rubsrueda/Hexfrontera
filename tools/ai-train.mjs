#!/usr/bin/env node
/**
 * tools/ai-train.mjs — Entrenamiento de la IA de Hexfrontera con partidas reales.
 *
 * Fuentes (Supabase, proyecto compartido):
 *   1. hf_map_scores.replay_code  → partidas de mapas comunitarios (55 códigos).
 *   2. hf_online_matches (FINISHED) → state_json.replayLog de partidas online.
 *
 * NO usa las tablas game_replays/game_saves: pertenecen a otro juego del mismo
 * proyecto Supabase y su formato no coincide con Hexfrontera.
 *
 * Uso:
 *   node --env-file="G:\...\Nexo\.env.local" tools/ai-train.mjs
 *
 * Variables:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Salida:
 *   ai_patterns_v4.json   (fuente; tools/build.mjs la copia a dist/)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'js');
const OUT = path.join(ROOT, 'ai_patterns_v4.json');

const SUPABASE_URL = String(process.env.SUPABASE_URL || '')
  .replace(/\/+$/, '')
  .replace(/\/rest\/v1$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !KEY) {
  console.error('[ai-train] Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY.');
  console.error('           Ejecuta con --env-file apuntando al .env.local del proyecto Nexo.');
  process.exit(1);
}

/* ---------------------------------------------------------------------------
   1. Cargar el motor del juego en un sandbox Node (sin DOM).
   --------------------------------------------------------------------------- */
const sandbox = {
  console, HF: {}, Date, Math, JSON, Map, Set,
  Int8Array, Int16Array, Int32Array, Uint8Array, Float32Array,
  Array, Object, String, Number, Boolean, Error,
  performance: { now: () => Date.now() },
  Blob, Response, CompressionStream, DecompressionStream,
  TextEncoder, TextDecoder, URL, URLSearchParams,
  setTimeout, clearTimeout,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  crypto: globalThis.crypto
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const FILES = [
  'util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js', 'engine.js', 'inflation.js',
  'diplomacy.js', 'diplomacy_ai.js', 'replay.js', 'progress.js', 'ai-learning.js'
];
for (const f of FILES) {
  const file = path.join(JS, f);
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: f });
}
const HF = sandbox.HF;
const MODEL = HF.aiLearn.MODEL;
// La niebla y la línea temporal no aportan al entrenamiento: ahorran tiempo.
HF.updateFog = () => {};
HF.recordTimeline = () => {};
// HF.checkEnd se conserva real: marca g.over y el ganador al final del replay.

/* ---------------------------------------------------------------------------
   2. Cliente REST de Supabase (service_role; nunca se escribe en el bundle).
   --------------------------------------------------------------------------- */
const headers = {
  apikey: KEY,
  Authorization: 'Bearer ' + KEY,
  Accept: 'application/json'
};

async function rest(table, query) {
  const url = `${SUPABASE_URL}/rest/v1/${table}?${query}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${table}: HTTP ${res.status} ${body.slice(0, 300)}`);
  }
  return res.json();
}

/* ---------------------------------------------------------------------------
   3. Entrenamiento
   --------------------------------------------------------------------------- */
const patterns = {};
const stats = {
  games: 0, decoded: 0, skipped: 0,
  actions: 0, processed: 0, replayed: 0, credited: 0, creditSum: 0,
  mapGames: 0, onlineGames: 0,
  errors: []
};

function addResult(r, source) {
  if (!r) return;
  stats.actions += r.actions || 0;
  stats.processed += r.processed || 0;
  stats.replayed += r.replayed || 0;
  stats.credited += r.credited || 0;
  stats.creditSum += (r.avgCredit || 0) * (r.credited || 0);
  if (r.replayed > 0) stats[source]++;
}

// Mezcla los patrones de una partida sólo si el replay se aplicó de verdad.
// Así no contaminan las partidas que fallan en la primera acción.
function mergePatterns(dst, src) {
  for (const key in src) {
    const s = src[key];
    let d = dst[key];
    if (!d) d = dst[key] = { wins: 0, losses: 0, samples: 0, credit: 0, updatedAt: 0, lastSeen: 0 };
    d.wins += s.wins || 0;
    d.losses += s.losses || 0;
    d.samples = (d.samples || 0) + (s.samples || 0);
    d.credit = Math.round(((d.credit || 0) + (s.credit || 0)) * 10000) / 10000;
    d.updatedAt = Math.max(d.updatedAt || 0, s.updatedAt || 0);
    d.lastSeen = Math.max(d.lastSeen || 0, s.lastSeen || 0);
  }
}

async function trainMapScores() {
  console.log('[ai-train] Leyendo hf_map_scores…');
  const rows = await rest(
    'hf_map_scores',
    'select=id,map_key,player_id,won,turns,score,replay_code&replay_code=not.is.null&order=created_at.asc'
  );
  console.log(`[ai-train]   ${rows.length} filas con replay_code`);
  const seen = new Set();
  let i = 0;
  for (const row of rows) {
    i++;
    const code = String(row.replay_code || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    stats.games++;
    try {
      const payload = await HF.decodeReplay(code);
      stats.decoded++;
      const humanSeat = Array.isArray(payload.setup && payload.setup.factions)
        ? payload.setup.factions.findIndex(f => f && f.human)
        : -1;
      const seat = humanSeat >= 0 ? humanSeat : 0;
      const local = {};
      const opts = { patterns: local };
      if (row.won === true) opts.winnerSeat = seat;
      else if (row.won === false) opts.loserSeat = seat;
      const r = HF.aiLearn.learnFromPayload(payload, opts);
      if (r.replayed < 1) { stats.skipped++; if (stats.errors.length < 20) stats.errors.push(`map ${row.id}: 0 aplicadas${r.error ? ' · ' + r.error : ''}`); continue; }
      mergePatterns(patterns, local);
      addResult(r, 'mapGames');
      if (i % 10 === 0 || i === rows.length) {
        console.log(`[ai-train]   ${i}/${rows.length} · acciones ${stats.actions}`);
      }
    } catch (e) {
      stats.skipped++;
      if (stats.errors.length < 12) stats.errors.push(`map ${row.id}: ${e.message}`);
    }
  }
}

async function trainOnlineMatches() {
  console.log('[ai-train] Leyendo hf_online_matches FINISHED…');
  const rows = await rest(
    'hf_online_matches',
    'select=id,room_code,actions,state_json,setup_json,status&status=eq.FINISHED&order=id.asc'
  );
  console.log(`[ai-train]   ${rows.length} partidas terminadas`);
  for (const row of rows) {
    stats.games++;
    try {
      const state = typeof row.state_json === 'string' ? JSON.parse(row.state_json) : row.state_json;
      if (!state || !Array.isArray(state.replayLog) || !state.replayLog.length) {
        stats.skipped++;
        continue;
      }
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
      if (!setup.seed || !setup.R || !setup.factions.length) {
        stats.skipped++;
        continue;
      }
      const payload = { v: 1, setup, log: state.replayLog };
      const local = {};
      const opts = { patterns: local };
      if (state.over) {
        if (state.over.winner != null) opts.winnerSeat = state.over.winner;
        else if (state.over.won === true) opts.winnerSeat = 0;
      }
      const r = HF.aiLearn.learnFromPayload(payload, opts);
      if (r.replayed < 1) { stats.skipped++; continue; }
      mergePatterns(patterns, local);
      stats.decoded++;
      addResult(r, 'onlineGames');
      console.log(`[ai-train]   online ${row.id}: ${r.actions} acciones, ${r.replayed} aplicadas, ganador ${r.winnerSeat}`);
    } catch (e) {
      stats.skipped++;
      if (stats.errors.length < 12) stats.errors.push(`online ${row.id}: ${e.message}`);
    }
  }
}

async function main() {
  const t0 = Date.now();
  await trainMapScores();
  await trainOnlineMatches();

  // Poda: las firmas con 1-2 muestras nunca alcanzan el mínimo del sesgo (3)
  // y sólo engordan el paquete. Se conservan las que ya pueden influir o están
  // cerca (>= 3 muestras con crédito o resultado) para que los próximos
  // entrenamientos sumen.
  let pruned = 0;
  for (const k of Object.keys(patterns)) {
    const p = patterns[k];
    const n = Math.max((p.wins || 0) + (p.losses || 0), p.samples || 0);
    if (!p || n < 3) { delete patterns[k]; pruned++; }
  }
  const keys = Object.keys(patterns);
  let wins = 0, losses = 0, creditSamples = 0, creditSum = 0, creditPatterns = 0;
  for (const k of keys) {
    wins += patterns[k].wins || 0;
    losses += patterns[k].losses || 0;
    const cs = patterns[k].samples || 0;
    if (cs > 0) { creditPatterns++; creditSamples += cs; creditSum += patterns[k].credit || 0; }
  }
  const avgCredit = creditSamples ? creditSum / creditSamples : 0;
  const store = {
    v: 4,
    model: MODEL,
    updated: Date.now(),
    patterns,
    meta: {
      model: MODEL,
      source: 'supabase:hf_map_scores+hf_online_matches',
      generatedAt: new Date().toISOString(),
      games: stats.games,
      decoded: stats.decoded,
      skipped: stats.skipped,
      mapGames: stats.mapGames,
      onlineGames: stats.onlineGames,
      actions: stats.actions,
      processed: stats.processed,
      replayed: stats.replayed,
      credited: stats.credited,
      creditHorizon: HF.aiLearn.CREDIT_HORIZON,
      creditPatterns,
      creditSamples,
      avgCredit,
      pruned,
      wins,
      losses,
      ms: Date.now() - t0
    }
  };
  const json = JSON.stringify(store);
  fs.writeFileSync(OUT, json);
  const distDir = path.join(ROOT, 'dist');
  if (fs.existsSync(distDir)) fs.writeFileSync(path.join(distDir, 'ai_patterns_v4.json'), json);

  const kb = n => (n / 1024).toFixed(1) + ' kB';
  console.log('\n[ai-train] ==========================================');
  console.log(`[ai-train] PARTIDAS:            ${stats.games} (decodificadas ${stats.decoded}, omitidas ${stats.skipped})`);
  console.log(`[ai-train]   mapas:             ${stats.mapGames}`);
  console.log(`[ai-train]   online:            ${stats.onlineGames}`);
  console.log(`[ai-train] ACCIONES VISTAS:     ${stats.actions}`);
  console.log(`[ai-train] ACCIONES ETIQUETADAS:${stats.processed}`);
  console.log(`[ai-train] ENTRADAS APLICADAS:  ${stats.replayed}`);
  console.log(`[ai-train] CRÉDITO MEDIO:       ${avgCredit.toFixed(3)} (${creditSamples} muestras con crédito en ${creditPatterns} patrones)`);
  console.log(`[ai-train] PATRONES:            ${keys.length} (${wins} wins / ${losses} losses, podados ${pruned})`);
  console.log(`[ai-train] ARCHIVO:             ${path.relative(ROOT, OUT)} · ${kb(json.length)}`);
  console.log(`[ai-train] TIEMPO:              ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log('[ai-train] ==========================================');
  if (stats.errors.length) {
    console.log('\n[ai-train] Primeros errores:');
    for (const e of stats.errors) console.log('  - ' + e);
  }
}

main().catch(e => { console.error('[ai-train] Error fatal:', e); process.exit(1); });
