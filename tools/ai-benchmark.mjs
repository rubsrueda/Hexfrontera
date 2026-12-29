#!/usr/bin/env node
/**
 * tools/ai-benchmark.mjs — Benchmark headless de la IA de Hexfrontera.
 *
 * Compara la IA con el paquete de aprendizaje (crédito intermedio incluido)
 * contra la misma IA sin sesgos, en partidas AI-vs-AI con las dos posiciones
 * intercambiadas para neutralizar la ventaja de asiento.
 *
 * Uso:
 *   node tools/ai-benchmark.mjs
 *   node tools/ai-benchmark.mjs --seeds=5 --biomes=plains,forest --turns=30
 *   node tools/ai-benchmark.mjs --sizes=small,large --biomes=plains,archipelago
 *   node tools/ai-benchmark.mjs --mapPolicy=off   (ablation: sin política de mapa)
 *   node tools/ai-benchmark.mjs --json=resultados/ai_benchmark.json
 *
 * Por defecto: 20 semillas × 4 biomas × 2 dificultades = 160 enfrentamientos
 * (320 partidas: cada semilla juega con la IA aprendida en ambos asientos).
 * El tamaño por defecto es pequeño; usa --sizes=small,medium,large para
 * validar la adaptación por clase de mapa.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'js');
const PACKAGE = path.join(ROOT, 'ai_patterns_v4.json');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const hit = args.find(a => a === '--' + name || a.startsWith('--' + name + '='));
  if (!hit) return def;
  const parts = hit.split('=');
  return parts.length > 1 ? parts[1] : true;
};
const SEEDS = Math.max(1, Number(opt('seeds', 20)));
const BIOMES = String(opt('biomes', 'plains,forest,mountains,archipelago')).split(',').map(s => s.trim()).filter(Boolean);
const DIFFS = String(opt('difficulties', 'normal,hard')).split(',').map(s => s.trim()).filter(Boolean);
const TURNS = Math.max(5, Number(opt('turns', 40)));
const SIZES = String(opt('sizes', opt('size', 'small'))).split(',').map(s => s.trim()).filter(Boolean);
const MAP_POLICY = String(opt('mapPolicy', 'on')).toLowerCase() !== 'off';
const JSON_OUT = opt('json', null);

/* ---------------------------------------------------------------------------
   1. Motor en sandbox Node (sin DOM).
   --------------------------------------------------------------------------- */
const sandbox = {
  console, HF: {}, Date, Math, JSON, Map, Set,
  Int8Array, Int16Array, Int32Array, Uint8Array, Float32Array,
  Array, Object, String, Number, Boolean, Error,
  performance: { now: () => Date.now() },
  setTimeout, clearTimeout,
  crypto: globalThis.crypto
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const FILES = [
  'util.js', 'config.js', 'data.js', 'names.js', 'mapgen.js', 'engine.js', 'inflation.js',
  'diplomacy.js', 'diplomacy_ai.js', 'progress.js', 'ai.js', 'ai-learning.js'
];
for (const f of FILES) {
  vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox, { filename: f });
}
const HF = sandbox.HF;
HF.updateFog = () => { };
HF.recordTimeline = () => { };

const pkg = JSON.parse(fs.readFileSync(PACKAGE, 'utf8'));
if (!HF.aiLearn.importPatterns(pkg)) {
  console.error('[benchmark] ai_patterns_v4.json no es compatible con ' + HF.aiLearn.MODEL);
  process.exit(1);
}

// La IA base (sin paquete) se simula devolviendo sesgo neutro para su asiento.
const origBias = {
  getBias: HF.aiLearn.getBias,
  getRecruitBias: HF.aiLearn.getRecruitBias,
  getBuildBias: HF.aiLearn.getBuildBias,
  getLoanBias: HF.aiLearn.getLoanBias
};
for (const name of Object.keys(origBias)) {
  HF.aiLearn[name] = function (g, f) {
    if (g && f && f.id === g._benchBaselineSeat) return 1.0;
    return origBias[name].apply(this, arguments);
  };
}

// El asiento base tampoco recibe la política dinámica de mapa (Fase 3): así se
// compara la IA completa (aprendizaje + mapa) contra la IA base anterior.
const origMapProfile = HF.aiMapProfile;
HF.aiMapProfile = function (g, seat) {
  if (!MAP_POLICY) return { ok: false, tag: 'MAP:?' };
  if (g && seat === g._benchBaselineSeat) return { ok: false, tag: 'MAP:?' };
  return origMapProfile.apply(this, arguments);
};

/* ---------------------------------------------------------------------------
   2. Partidas AI-vs-AI.
   --------------------------------------------------------------------------- */
const tribe = () => Object.assign({
  name: 'Bench', color: HF.COLORS[0], crest: HF.CRESTS[0]
}, HF.PRESETS[0]);

function metrics(g, seat) {
  const f = g.f[seat] || {};
  let terr = 0, units = 0, buildings = 0, towns = 0, cities = 0;
  for (const c of g.cells) {
    if (!c) continue;
    if (c.u && c.u.owner === seat) units++;
    if (c.o !== seat) continue;
    terr++;
    if (c.b === HF.B.PUEBLO) { towns++; buildings++; }
    else if (c.b === HF.B.CIUDAD) { cities++; buildings++; }
    else if (c.b === HF.B.BASTION) buildings++;
    else if (c.b === HF.B.CAMPAMENTO) buildings++;
  }
  return {
    terr, units, buildings, towns, cities,
    gold: Math.max(0, f.gold || 0),
    food: Math.max(0, f.food || 0),
    wood: Math.max(0, f.wood || 0),
    value: HF.aiPositionValue(g, seat)
  };
}

function playGame(spec) {
  const g = HF.makeGame({
    size: spec.size, seed: spec.seed, biome: spec.biome,
    fog: 'NONE', difficulty: spec.difficulty, n: spec.size === 'large' ? 4 : 2,
    startRes: { gold: 250, food: 250, wood: 250 }
  }, tribe());
  const profile = origMapProfile(g, spec.learningSeat);
  const classOf = p => {
    if (!p || !p.ok) return 'desconocido';
    if (p.waterBucket >= 2) return 'archipielago';
    const size = ['pequeno', 'mediano', 'grande'][p.sizeBucket] || 'mediano';
    return size + '-' + (p.richBucket >= 2 ? 'rico' : 'pobre');
  };
  // Dos IAs: ninguna es el jugador humano local. Sin replay para que el
  // aprendizaje automático no se dispare al terminar cada partida.
  for (const f of g.f) f.human = false;
  g._benchBaselineSeat = 1 - spec.learningSeat;
  g.noReplay = true;
  g.replayLog = null;
  g.isReplay = true;

  let error = null;
  let snap10 = null, snap15 = null;
  try {
    HF.startTurn(g, g.f[0]);
    let guard = 0;
    while (!g.over && g.turn <= TURNS && guard++ < 500) {
      if (g.f[0].alive) {
        g.cur = 0;
        HF.aiPlay(g, 0);
        HF.checkEnd(g);
      }
      if (g.over) break;
      HF.endTurn(g, HF.aiPlay);
      if (g.turn === 11) snap10 = { a: metrics(g, 0), b: metrics(g, 1) };
      if (g.turn === 16) snap15 = { a: metrics(g, 0), b: metrics(g, 1) };
    }
  } catch (e) {
    error = e.message || String(e);
  }

  const final = { a: metrics(g, 0), b: metrics(g, 1) };
  const winner = g.over && g.over.winner != null ? g.over.winner : -1;
  const learning = spec.learningSeat;
  const baseline = 1 - learning;
  const pick = (snap, seat) => snap ? (seat === 0 ? snap.a : snap.b) : null;
  return {
    seed: spec.seed, size: spec.size, biome: spec.biome, difficulty: spec.difficulty,
    mapProfile: profile.tag, mapClass: classOf(profile),
    learningSeat: learning,
    winner,
    learningWon: winner === learning ? 1 : 0,
    baselineWon: winner === baseline ? 1 : 0,
    draw: winner < 0 ? 1 : 0,
    turns: g.over && g.over.turn != null ? g.over.turn : Math.max(0, g.turn - 1),
    over: !!g.over,
    error,
    faults: g.aiFaults || 0,
    learning: {
      t10: pick(snap10, learning), t15: pick(snap15, learning), final: learning === 0 ? final.a : final.b
    },
    baseline: {
      t10: pick(snap10, baseline), t15: pick(snap15, baseline), final: baseline === 0 ? final.a : final.b
    }
  };
}

/* ---------------------------------------------------------------------------
   3. Agregación.
   --------------------------------------------------------------------------- */
const zero = () => ({ n: 0, learningWins: 0, baselineWins: 0, draws: 0, errors: 0, faults: 0, turns: 0, winsN: 0 });
const add = (agg, r) => {
  agg.n++;
  agg.learningWins += r.learningWon;
  agg.baselineWins += r.baselineWon;
  agg.draws += r.draw;
  if (r.learningWon || r.baselineWon) agg.winsN++;
  agg.turns += r.turns;
  agg.faults += r.faults;
  if (r.error) agg.errors++;
};

const all = zero();
const byBiome = {}, byDiff = {}, bySize = {}, byClass = {};
const rows = [];
const t0 = Date.now();

for (const size of SIZES) {
  bySize[size] = zero();
  for (const biome of BIOMES) {
    if (!byBiome[biome]) byBiome[biome] = zero();
    for (const difficulty of DIFFS) {
      if (!byDiff[difficulty]) byDiff[difficulty] = zero();
      for (let s = 0; s < SEEDS; s++) {
        const seed = 1000 + s * 7919 + biome.length * 131 + difficulty.length * 17;
        for (const learningSeat of [0, 1]) {
          const r = playGame({ seed, size, biome, difficulty, learningSeat });
          rows.push(r);
          add(all, r);
          add(byBiome[biome], r);
          add(byDiff[difficulty], r);
          add(bySize[size], r);
          if (!byClass[r.mapClass]) byClass[r.mapClass] = zero();
          add(byClass[r.mapClass], r);
        }
      }
      const a = byDiff[difficulty];
      console.log(`[benchmark] ${size}/${biome}/${difficulty}: ${a.n} partidas · ` +
        `aprendida ${a.learningWins} · base ${a.baselineWins} · tablas ${a.draws}`);
    }
  }
}

const rate = a => (a.winsN ? a.learningWins / a.winsN : 0);
const pct = v => (100 * v).toFixed(1) + '%';
const avg = (list, fn) => {
  const xs = list.map(fn).filter(v => typeof v === 'number' && isFinite(v));
  return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : 0;
};
const metricAvg = (list, variant, key) => avg(list, r => {
  const m = r[variant].t10 || r[variant].t15 || r[variant].final;
  return m ? m[key] : undefined;
});
const finalAvg = (list, variant, key) => avg(list, r => r[variant].final[key]);

function line(label, a) {
  return `${label.padEnd(18)} ${String(a.n).padStart(5)}  ${pct(rate(a)).padStart(7)}  ` +
    `${String(a.learningWins).padStart(4)}  ${String(a.baselineWins).padStart(4)}  ${String(a.draws).padStart(4)}`;
}

console.log('\n=== IA aprendida vs IA base (AI-vs-AI, asientos intercambiados) ===');
console.log('grupo              partidas  winRate  gana  base  tablas');
console.log(line('TOTAL', all));
for (const b of Object.keys(byBiome)) console.log(line(b, byBiome[b]));
for (const s of Object.keys(bySize)) console.log(line('tam:' + s, bySize[s]));
for (const c of Object.keys(byClass)) console.log(line('clase:' + c, byClass[c]));
for (const d of Object.keys(byDiff)) console.log(line(d, byDiff[d]));

console.log('\n--- Métricas medias (aprendida / base) ---');
const pairs = [
  ['Territorio T10', metricAvg(rows, 'learning', 'terr'), metricAvg(rows, 'baseline', 'terr')],
  ['Unidades T10', metricAvg(rows, 'learning', 'units'), metricAvg(rows, 'baseline', 'units')],
  ['Edificios T15', metricAvg(rows, 'learning', 'buildings'), metricAvg(rows, 'baseline', 'buildings')],
  ['Oro T10', metricAvg(rows, 'learning', 'gold'), metricAvg(rows, 'baseline', 'gold')],
  ['Comida T10', metricAvg(rows, 'learning', 'food'), metricAvg(rows, 'baseline', 'food')],
  ['Madera T10', metricAvg(rows, 'learning', 'wood'), metricAvg(rows, 'baseline', 'wood')],
  ['Territorio final', finalAvg(rows, 'learning', 'terr'), finalAvg(rows, 'baseline', 'terr')],
  ['Unidades final', finalAvg(rows, 'learning', 'units'), finalAvg(rows, 'baseline', 'units')],
  ['Valor final', finalAvg(rows, 'learning', 'value'), finalAvg(rows, 'baseline', 'value')]
];
for (const [label, l, b] of pairs) {
  const delta = b ? ((l - b) / Math.abs(b)) * 100 : 0;
  console.log(`${label.padEnd(18)} ${l.toFixed(2).padStart(9)} / ${b.toFixed(2).padStart(8)}  ` +
    `(${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%)`);
}

// Cada semilla/bioma/dificultad juega dos partidas con los asientos
// intercambiados. La diferencia pareada elimina el efecto del mapa concreto.
function pairedStats(list, key) {
  const groups = new Map();
  for (const r of list) {
    if (r.error) continue;
    const k = r.size + '|' + r.seed + '|' + r.biome + '|' + r.difficulty;
    let g = groups.get(k);
    if (!g) { g = { sum: 0, n: 0 }; groups.set(k, g); }
    g.sum += r.learning.final[key] - r.baseline.final[key];
    g.n++;
  }
  const diffs = [];
  for (const g of groups.values()) if (g.n === 2) diffs.push(g.sum / g.n);
  const n = diffs.length;
  const mean = n ? diffs.reduce((s, v) => s + v, 0) / n : 0;
  const variance = n > 1 ? diffs.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const t = sd > 0 ? mean / (sd / Math.sqrt(n)) : 0;
  return {
    n, mean, sd, t,
    wins: diffs.filter(v => v > 0).length,
    losses: diffs.filter(v => v < 0).length,
    ties: diffs.filter(v => v === 0).length
  };
}
const paired = {
  value: pairedStats(rows, 'value'),
  terr: pairedStats(rows, 'terr'),
  units: pairedStats(rows, 'units')
};

console.log('\n--- Comparación pareada (misma semilla/bioma/dificultad) ---');
console.log('métrica            pares  a favor  en contra  empates   dif.media      t');
for (const [label, k] of [['Valor final', 'value'], ['Territorio final', 'terr'], ['Unidades final', 'units']]) {
  const p = paired[k];
  console.log(`${label.padEnd(18)} ${String(p.n).padStart(5)}  ${String(p.wins).padStart(7)}  ` +
    `${String(p.losses).padStart(9)}  ${String(p.ties).padStart(7)}  ${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(2).padStart(8)}  ` +
    `${p.t.toFixed(2).padStart(6)}`);
}

const seconds = (Date.now() - t0) / 1000;
console.log(`\n[benchmark] ${rows.length} partidas · ${all.errors} errores · ` +
  `${all.faults} fallos internos · ${seconds.toFixed(1)} s`);

if (JSON_OUT) {
  const out = path.resolve(ROOT, String(JSON_OUT));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({
    generatedAt: new Date().toISOString(),
    model: HF.aiLearn.MODEL,
    config: { seeds: SEEDS, biomes: BIOMES, difficulties: DIFFS, turns: TURNS, sizes: SIZES },
    totals: all,
    byBiome, byDiff, bySize, byClass,
    averages: Object.fromEntries(pairs.map(([label, l, b]) => [label, { learning: l, baseline: b }])),
    paired,
    games: rows
  }, null, 2));
  console.log('[benchmark] JSON: ' + path.relative(ROOT, out));
}

if (all.errors || all.faults) process.exitCode = 1;
