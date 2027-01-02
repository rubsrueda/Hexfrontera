// La version del cache debe subir en cada release: si no, el navegador sigue
// sirviendo el JS viejo y los cambios de arte/tamaÃ±os no llegan a la partida.
const C = 'federati-v269';
const FILES = [
  './', 'index.html', 'css/style.css', 'manifest.json', 'icon.svg', 'ai_patterns_v4.json', 'ai_weights.json',
  'fonts/plus-jakarta-sans-latin.woff2', 'fonts/plus-jakarta-sans-latin-ext.woff2', 'fonts/plus-jakarta-sans-cyrillic.woff2',
  'js/util.js', 'js/telemetry.js', 'js/platform.js', 'js/storage.js', 'js/config.js', 'js/security.js', 'js/music.js', 'js/art.js', 'js/artdata.js', 'js/art-campamento.js', 'js/data.js', 'js/links.js', 'js/mapgen.js',
  'js/engine.js', 'js/ai.js', 'js/agent-api.js', 'js/learn-live.js', 'js/board.js', 'js/cloud.js', 'js/auth.js', 'js/progress.js', 'js/i18n.js',
  // packs de idioma (pantallas + mensajes de unidades) y capa de traducción de UI
  'js/i18n/en-keys.js', 'js/i18n/phrases.en.js', 'js/i18n/phrases.fr.js', 'js/i18n/phrases.de.js',
  'js/i18n/phrases.it.js', 'js/i18n/phrases.pt.js', 'js/i18n/phrases.ru.js', 'js/i18n/phrases.zh.js',
  'js/i18n/phrases.ja.js', 'js/i18n/phrases.ko.js', 'js/i18n/phrases.ar.js', 'js/i18n/phrases.hi.js',
  'js/i18n/phrases.bn.js', 'js/i18n/survey-i18n.js', 'js/i18n/ui-layer.js',
  'js/names.js',
  // scripts que index.html carga y faltaban en cache (CI en rojo, 29-12-2026)
  'js/inflation.js', 'js/tutorial_evaluator.js', 'js/tutorial_ui.js', 'js/tutorial_sugerencias.js', 'js/ai-learning.js', 'js/help/help-data.js', 'js/help/sections/01-fundamentos.js', 'js/help/sections/02-recursos.js', 'js/help/sections/03-asentamientos.js', 'js/help/sections/04-suministro.js', 'js/help/sections/05-combate.js', 'js/help/sections/06-unidades.js', 'js/help/sections/07-ingeniero.js', 'js/help/sections/08-barcos.js', 'js/help/sections/09-estaciones.js', 'js/help/sections/10-tormentas.js', 'js/help/sections/11-comercio.js', 'js/help/sections/12-diplomacia.js', 'js/help/sections/13-banca.js', 'js/help/sections/14-veterania.js', 'js/help/sections/15-victoria.js', 'js/help/sections/16-credo.js', 'js/help/sections/17-deficit.js', 'js/help/sections/18-interfaz.js', 'js/help/sections/19-partida.js', 'js/help/help-ui.js',
  'js/banter_data.js', 'js/banter.js', 'js/screens.js', 'js/payment.js', 'js/feedback.js', 'js/event-feedback-langs.js', 'js/event-feedback.js', 'js/diplomacy.js', 'js/diplomacy_ai.js', 'js/diplomacy_ui.js', 'js/qr.js', 'js/online.js', 'js/game.js', 'js/federatiAPI.js', 'js/editor.js', 'js/maps.js', 'js/replay.js', 'js/replay-caster-langs.js', 'js/replay-caster.js', 'js/replays.js', 'js/problems-base.js', 'js/problems.js', 'js/main.js',
  // pantalla de introducciÃ³n / lore (especificacion_pantalla_lore.md)
  'js/ui/components/lore-screen/lore-data.js', 'js/ui/components/lore-screen/LoreScreen.js', 'js/ui/components/lore-screen/lore-screen.css',
  'art/escena.png', 'art/pantalla.png', 'art/mapa.png', 'art/informacion.png', 'art/botones.png', 'art/tormenta.png',
  // arte que no va incrustado en artdata.js (el resto son data URIs)
  'art/nube.png', 'art/arbol.png', 'art/carreta.png', 'art/urca.png',
  'art/boton-reto-diario.png', 'art/boton-reproducir.png', 'art/boton-mapa.png', 'art/boton-historial.png',
  'art/boton-noticias.png', 'art/boton-codice.png', 'art/boton-campana.png', 'art/boton-reclutar.png',
  'art/boton-construir.png', 'art/boton-estadisticas.png', 'art/fondo.png',
  'assets/crests/c01.webp', 'assets/crests/c02.webp', 'assets/crests/c03.webp', 'assets/crests/c04.webp',
  'assets/crests/c05.webp', 'assets/crests/c06.webp', 'assets/crests/c07.webp', 'assets/crests/c08.webp',
  'assets/crests/c09.webp', 'assets/crests/c10.webp', 'assets/crests/c11.webp', 'assets/crests/c12.webp',
  'assets/ui/build.webp', 'assets/ui/recruit.webp', 'assets/ui/map.webp', 'assets/ui/campaign.webp',
  'assets/ui/history.webp', 'assets/ui/news.webp', 'assets/ui/stats.webp', 'assets/ui/gold.webp',
  'assets/ui/wheat.webp', 'assets/ui/wood.webp', 'assets/ui/codex.webp'
];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); });
