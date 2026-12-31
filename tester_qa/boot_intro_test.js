#!/usr/bin/env node
/**
 * tester_qa/boot_intro_test.js
 *
 * Verdad actual del arranque (decisión de Ruben, 30-12-2026):
 *   · El lore de 5 pantallas existió y fue peor: el jugador no quería leerlo.
 *     Hoy NO se muestra al abrir; queda voluntario desde Ajustes (y el Códice),
 *     para quien entra a posta. Quizá en el futuro sea un vídeo impactante.
 *   · Lo primero al abrir es el TUTORIAL (HF.firstContact), si showIntroCrawl
 *     no está desactivado. Si lo está: menú (o reanudar partida en curso).
 *   · showLoreIntro ya no existe como ajuste: ningún valor heredado de ese
 *     toggle muerto puede cambiar el arranque ni disparar el lore.
 *
 * Comprueba el orden real de js/main.js y que Ajustes ofrece la introducción
 * voluntaria sin prometer lore automático (sin toggle showLoreIntro).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MAIN = path.join(ROOT, 'js', 'main.js');

function runScenario(opts) {
  const calls = { go: [], show: [], firstContact: 0, sharedMap: 0, replay: 0, startGame: 0 };
  const stored = Object.assign({}, opts.store || {});

  const docHandlers = {};
  global.document = {
    getElementById: () => null,
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    removeEventListener: () => { },
    body: { classList: { add() { }, remove() { } } }
  };
  global.location = {
    search: opts.search || '',
    hash: opts.hash || '',
    protocol: 'file:',
    href: 'file:///hexfrontier/index.html'
  };
  // En Node 24 `navigator` es un getter global: hay que redefinirlo.
  Object.defineProperty(global, 'navigator', { value: {}, configurable: true, writable: true });
  global.addEventListener = () => { };
  global.setTimeout = setTimeout;

  const HF = {
    telemetry: { install() { }, reportEvent() { } },
    store: {
      recover() { },
      get: (k, d) => (k in stored ? stored[k] : d),
      set: (k, v) => { stored[k] = v; },
      del: k => { delete stored[k]; }
    },
    settings: () => Object.assign({}, opts.settings),
    go: name => calls.go.push(name),
    cloud: { initIdentity() { }, flushQueue() { } },
    openSharedMap: () => { calls.sharedMap++; },
    playReplayFromCode: () => { calls.replay++; },
    startGame: () => { calls.startGame++; },
    deserialize: save => save,
    toast: () => { },
    lang: () => 'es',
    platform: { ready: null },
    sfx: () => { },
    // Tutorial de primer contacto: en el juego crea la partida guiada.
    firstContact: () => { calls.firstContact++; },
    // Lore presente y cargado: aun así el arranque no debe mostrarlo.
    LoreScreen: {
      onComplete() { },
      show(id) { calls.show.push(id); }
    }
  };
  global.window = { HF, location: global.location, setTimeout, addEventListener: () => { } };

  eval(fs.readFileSync(MAIN, 'utf8'));
  return calls;
}

let fails = 0;
const check = (cond, msg) => { if (!cond) fails++; console.log((cond ? '  ok   ' : '  FAIL ') + msg); };

console.log('=== boot_intro_test · tutorial primero, lore voluntario ===');

console.log('\n[A] jugador nuevo (showIntroCrawl por defecto)');
let r = runScenario({ settings: { showIntroCrawl: true } });
check(r.firstContact === 1, 'lo primero es el tutorial (firstContact)');
check(r.show.length === 0, 'el lore NO se muestra al abrir');
check(r.go.filter(g => g === 'hub').length === 0, 'el menú no se abre antes que el tutorial');

console.log('\n[B] toggle heredado showLoreIntro=true (muerto): no cambia nada');
r = runScenario({ settings: { showIntroCrawl: true, showLoreIntro: true } });
check(r.firstContact === 1, 'sigue yendo el tutorial primero');
check(r.show.length === 0, 'showLoreIntro=true ya no dispara el lore al arrancar');

console.log('\n[C] tutorial desactivado (showIntroCrawl=false)');
r = runScenario({ settings: { showIntroCrawl: false, showLoreIntro: true } });
check(r.firstContact === 0, 'no se fuerza el tutorial');
check(r.show.length === 0, 'tampoco aparece el lore');
check(r.go.filter(g => g === 'hub').length === 1, 'el menú se abre directamente');

console.log('\n[D] enlace compartido #map=…');
r = runScenario({ settings: { showIntroCrawl: true }, hash: '#map=v1:abc' });
check(r.sharedMap === 1, 'se abre el mapa compartido');
check(r.firstContact === 0 && r.show.length === 0, 'ni tutorial ni lore interrumpen el enlace');

console.log('\n[E] reanudación tras F5 dentro de una partida');
r = runScenario({
  settings: { showIntroCrawl: false },
  store: { session_in_game: true, savegame_active: { over: false } }
});
check(r.startGame === 1, 'se reanuda la partida en curso');
check(r.firstContact === 0 && r.show.length === 0, 'ni tutorial ni lore al reanudar');

console.log('\n[F] introducción accesible a posta desde Ajustes (sin prometer automático)');
const screens = fs.readFileSync(path.join(ROOT, 'js', 'screens.js'), 'utf8');
const util = fs.readFileSync(path.join(ROOT, 'js', 'util.js'), 'utf8');
check(/id="lorePreview"/.test(screens), 'Ajustes tiene el botón de ver la introducción');
check(/lorePreview\.onclick[\s\S]{0,200}HF\.LoreScreen\.show\('imperio'\)/.test(screens),
  'ese botón abre la introducción de lore (voluntaria)');
check(!/data-k="showLoreIntro"/.test(screens), 'Ajustes ya no tiene el toggle muerto showLoreIntro');
check(!/Se muestran al abrir el juego/.test(screens),
  'Ajustes ya no promete lore automático al abrir');
check(/Voluntaria: no se muestra al abrir el juego/.test(screens),
  'Ajustes dice la verdad: introducción voluntaria, tutorial primero');
check(!/showLoreIntro/.test(util), 'showLoreIntro ya no es un ajuste por defecto');

console.log('\n' + (fails ? '=== CON FALLOS: ' + fails + ' ===' : '=== OK · tutorial primero, lore solo a posta ==='));
process.exitCode = fails ? 1 : 0;
