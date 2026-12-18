#!/usr/bin/env node
'use strict';
/**
 * tester_qa/ai_benchmark_test.js
 *
 * Regresión mínima del benchmark headless de las Fases 2 y 3:
 *   1. El comparador se ejecuta sin errores ni fallos internos.
 *   2. Juega las dos posiciones (asientos intercambiados).
 *   3. Reporta victorias, métricas de expansión y clases de mapa.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let fail = 0;
const ok = (cond, msg) => {
  if (cond) console.log('ok   ' + msg);
  else { console.error('FAIL: ' + msg); fail++; }
};

console.log('--- Benchmark headless ---');
const res = spawnSync(process.execPath, [
  path.join(ROOT, 'tools', 'ai-benchmark.mjs'),
  '--seeds=1', '--biomes=plains', '--difficulties=normal', '--turns=12'
], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
const out = (res.stdout || '') + (res.stderr || '');
ok(res.status === 0, 'el benchmark termina sin errores' + (res.status !== 0 ? ' (código ' + res.status + ')' : ''));
ok(/IA aprendida vs IA base/.test(out), 'compara IA aprendida contra IA base');
ok(/TOTAL\s+2\s+/.test(out), 'juega las dos posiciones (2 partidas)');
ok(/Métricas medias/.test(out), 'reporta métricas de expansión');
ok(/Comparación pareada/.test(out) && /Valor final/.test(out), 'reporta comparación pareada por semilla/bioma/dificultad');
ok(/0 errores/.test(out) && /0 fallos internos/.test(out), 'sin errores ni fallos internos');

if (fail) console.log('\n--- salida del benchmark ---\n' + out.trim());
console.log(fail ? 'CON FALLOS (' + fail + ')' : 'TODO OK');
process.exit(fail ? 1 : 0);
