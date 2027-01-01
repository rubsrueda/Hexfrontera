(function (G) {
  const HF = G.HF;

  // El interceptor ya se instala al cargar js/telemetry.js (antes que este
  // archivo). La llamada es idempotente y deja explícito el punto de arranque
  // exigido por la arquitectura: main.js garantiza la telemetría.
  if (HF.telemetry && HF.telemetry.install) HF.telemetry.install();

  document.addEventListener('contextmenu', e => e.preventDefault());

  // --- Modales: cerrar tocando fuera + animación de entrada/salida --------
  // HF.modal/HF.closeModal viven en js/screens.js; main.js carga el último,
  // así que aquí se envuelven sin tocar aquel archivo. El CSS de las clases
  // hf-modal-in / hf-modal-out lo define la hoja de estilos; sin él, el
  // comportamiento es el de siempre (solo cambia el cierre al tocar fuera).
  //
  // Cierra tocando el fondo (equivale a Cancelar/Cerrar) salvo donde perdería
  // algo: códice/ayuda, fin de partida (resumen y enlaces), diplomacia con
  // propuesta recibida sin responder o formulario de tratado/préstamo en
  // curso, veteranos con elección a medias y formularios con texto escrito
  // (textarea editable o input de texto). Quien abra un modal puede forzar
  // el comportamiento con HF.modal(html, bind, { dismissible: true|false }).
  if (HF.modal && HF.closeModal && !HF._modalWrapped) {
    HF._modalWrapped = true;
    const origModal = HF.modal, origClose = HF.closeModal;
    const modalEl = () => (document.querySelector ? document.querySelector('#modal') : null);
    const reducedMotion = () => {
      try { return !!(G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches); }
      catch (e) { return false; }
    };
    const stickyHTML = html => {
      const h = String(html || '');
      if (/codex-panel|help-panel|id="menu2"|id="btnShareReplay"|Partida Concluida/.test(h)) return true;
      if (/data-acc=|data-rej=|id="dipSend"|id="loanSubmit"|id="vetApply"/.test(h)) return true;
      if (/<textarea(?![^>]*\breadonly\b)/i.test(h)) return true;
      const inputs = h.match(/<input\b[^>]*>/gi) || [];
      return inputs.some(tag => {
        const t = (tag.match(/\btype\s*=\s*["']?([\w-]+)/i) || [])[1];
        return !t || /^(text|email|password|search|tel|url)$/i.test(t);
      });
    };
    let dismissible = false, generation = 0, closeTimer = 0;
    HF.modal = (html, bind, opts) => {
      generation++;                       // cancela un cierre animado en curso
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
      dismissible = opts && typeof opts.dismissible === 'boolean'
        ? opts.dismissible : !stickyHTML(html);
      const m = origModal(html, bind);
      // El bind puede revelar lo que el HTML no decía (clase codex-modal,
      // propuestas de diplomacia ya pintadas): se reevalúa sobre el DOM.
      if (dismissible && m && m.querySelector &&
          m.querySelector('.codex-panel, [data-acc], [data-rej]')) dismissible = false;
      if (m && m.classList) {
        m.classList.remove('hf-modal-out');
        m.classList.add('hf-modal-in');
        if (m.dataset) m.dataset.hfDismissible = dismissible ? '1' : '0';
      }
      return m;
    };
    HF.closeModal = () => {
      const m = modalEl();
      if (!m || !m.classList || typeof m.classList.contains !== 'function' || m.classList.contains('hidden') || !m.innerHTML || reducedMotion()) {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
        generation++;
        if (m && m.classList) m.classList.remove('hf-modal-in', 'hf-modal-out');
        origClose();
        return;
      }
      // Salida animada breve; si entretanto se abre otro modal, la
      // generación cambia y este temporizador ya no lo borra.
      const gen = ++generation;
      m.classList.remove('hf-modal-in');
      m.classList.add('hf-modal-out');
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        closeTimer = 0;
        if (gen !== generation) return;
        origClose();
        m.classList.remove('hf-modal-in', 'hf-modal-out');
      }, 180);
    };
    // Tocar el fondo = tocar #modal mismo, no su tarjeta. pointerdown (no
    // click): el toque que abrió el modal ya pasó cuando este existe, así
    // que no se cierra solo al abrirse.
    document.addEventListener('pointerdown', e => {
      const m = modalEl();
      if (dismissible && m && e.target === m && !m.classList.contains('hidden')) HF.closeModal();
    });
  }

  // Quita la pantalla de carga (splash) que cubre la descarga de scripts.
  const dropBootSplash = () => {
    const b = (document.getElementById ? document.getElementById('boot') : null);
    if (!b) return;
    b.classList.add('is-out');
    G.setTimeout(() => { if (b.parentNode) b.parentNode.removeChild(b); }, 420);
  };

  // Hub: menú principal (y red en segundo plano, sin bloquear).
  let entrySurveyAsked = false;
  const openHub = () => {
    // Si el jugador estaba en la sesión de primer contacto y sale al hub,
    // se considera "salto/salida" del tutorial: se marca como completado
    // para no repetirlo y se envía telemetría.
    if (HF.store.get('session_first_contact')) {
      const s = HF.settings ? HF.settings() : {}; s.showIntroCrawl = false; s.tutorialDone = true; HF.store.set('settings', s);
      HF.store.del('session_first_contact');
      HF.telemetry.reportEvent('cerro_o_salto_intro');
    }
    HF.go('hub');
    dropBootSplash();
    G.setTimeout(() => { try {
      HF.cloud.initIdentity(); HF.cloud.flushQueue();
      // Biblioteca de problemas: refrescar pool y reintentar publicación.
      if (HF.problems) {
        HF.problems.refreshLibrary().catch(() => { });
        HF.problems.flushPublishQueue().catch(() => { });
      }
    } catch (e) { } }, 0);
    G.addEventListener('online', () => { try { HF.cloud.flushQueue(); } catch (e) { } });
    // GAME_ENTRY: una sola vez por sesión y solo si el Hub sigue delante.
    // Si el jugador entró por un enlace directo a partida/replay, no se pregunta.
    if (!entrySurveyAsked) {
      entrySurveyAsked = true;
      G.setTimeout(() => {
        if (HF.currentScreen !== 'hub') return;
        if (HF.EventFeedbackModal) {
          HF.EventFeedbackModal.checkAndRender('GAME_ENTRY', { delay: 700 });
        }
      }, 2600);
    }
  };

  // Arranque: restaurar guardados y decidir si toca la introducción.
  const boot = async () => {
    // Si el runtime i18n no está cargado (pruebas o build mínimo), no bloquea
    // el arranque: el idioma se queda en el de por defecto.
    if (HF.initFirstBootLanguage) await HF.initFirstBootLanguage();
    
    HF.store.recover('savegame_active');
    HF.store.recover('tribe_profile');
    if (!HF.store.get('session_id')) HF.store.set('session_id', 'sess_' + Math.random().toString(36).slice(2));

    // AuthManager: conserva la identidad persistida y valida en segundo plano.
    // No bloquea el arranque ni crea una cuenta nueva si ya hay una.
    if (HF.auth && HF.auth.boot) {
      Promise.resolve(HF.auth.boot()).catch(() => { });
    }

    const hash = location.hash || '';

    // Invitación a sala multijugador (QR en la mesa): federati.org/?sala=ABCDE
    // Abrirla entra directamente en la sala, sin pasar por el tutorial.
    const salaMatch = /[?&]sala=([A-Za-z0-9]{4,5})/.exec(String(location.search || ''));
    const salaCode = salaMatch ? salaMatch[1].toUpperCase() : '';
    if (/^[A-Z0-9]{4,5}$/.test(salaCode)) {
      dropBootSplash();
      HF.toast('Entrando en la sala ' + salaCode + '…', 1600);
      // Limpia el parámetro: recargar no debe reintentar la entrada.
      try { history.replaceState(null, '', location.pathname); } catch (e) { }
      Promise.resolve(HF.online && HF.online.join(salaCode))
        .then(r => {
          HF.go('online');
          if (!r || !r.ok) HF.toast((r && r.msg) || 'No se pudo entrar en la sala', 3400);
          else HF.sfx('good');
        })
        .catch(() => { HF.go('online'); HF.toast('No se pudo entrar en la sala', 3400); });
      return;
    }

    // Enlace simétrico de partida: ?p=X9K2A repetición, ?p=X9K2A&jugar=1
    // mapa desde cero (también ?r=X9K2A&jugar=1). Mismo código base.
    const partida = HF.links && HF.links.partidaFromUrl ? HF.links.partidaFromUrl() : null;
    if (partida) {
      dropBootSplash();
      HF.toast(partida.play ? 'Abriendo mapa compartido…' : 'Abriendo repetición compartida…', 1200);
      Promise.resolve(HF.openPartidaCode(partida.code, partida.play))
        .then(ok => { if (!ok) openHub(); })
        .catch(() => { HF.toast('No se pudo abrir el enlace'); openHub(); });
      return;
    }

    // Enlace corto de repetición: federati.org/?r=X9K2A
    // El código de la partida se guarda en la nube y se resuelve al abrirlo.
    const shortReplayCode = HF.links && HF.links.shortReplayFromUrl ? HF.links.shortReplayFromUrl() : null;
    if (shortReplayCode) {
      dropBootSplash();
      const fail = (msg) => { if (msg) HF.toast(msg, 3200); openHub(); };
      if (!HF.cloud || !HF.cloud.resolveShortMap) return fail('Enlaces cortos no disponibles');
      HF.toast('Abriendo repetición compartida…', 1200);
      HF.cloud.resolveShortMap(shortReplayCode).then(r => {
        if (!r || !r.ok || !r.code) return fail((r && r.msg) || 'Enlace de repetición no válido');
        HF.playReplayFromCode(r.code);
      }).catch(() => fail('No se pudo abrir el enlace'));
      return;
    }

    // Enlace corto de mapa del editor: federati.org/?m=X9K2A
    // El código se resuelve en la nube (tabla pequeña de enlaces).
    const shortMapCode = HF.links && HF.links.shortMapFromUrl ? HF.links.shortMapFromUrl() : null;
    if (shortMapCode) {
      dropBootSplash();
      const fail = (msg) => { if (msg) HF.toast(msg, 3200); openHub(); };
      if (!HF.cloud || !HF.cloud.resolveShortMap) return fail('Enlaces cortos no disponibles');
      HF.toast('Abriendo mapa compartido…', 1200);
      HF.cloud.resolveShortMap(shortMapCode).then(r => {
        if (!r || !r.ok || !r.code) return fail((r && r.msg) || 'Enlace no válido');
        HF.openSharedMap(r.code);
      }).catch(() => fail('No se pudo abrir el enlace'));
      return;
    }

    // Problema compartido: federati.org/?problema=XXXXX (corto, nube) o
    // #problema=z… (posición completa en el enlace, sin servidor).
    const problemInUrl = /[?&]problema=/.test(String(location.search || '')) || hash.startsWith('#problema=');
    if (problemInUrl) {
      dropBootSplash();
      const code = hash.startsWith('#problema=') ? hash.slice(10)
        : (new URLSearchParams(location.search).get('problema') || '');
      HF.toast('Abriendo problema…', 1200);
      Promise.resolve(HF.problems.openCode(code)).then(ok => { if (!ok) openHub(); })
        .catch(() => { HF.toast('Enlace de problema no válido', 3200); openHub(); });
      return;
    }

    // Reto por enlace: federati.org/?c=TOKEN — capital rival en <= N turnos.
    const challengeInUrl = /[?&](?:c|reto)=/.test(String(location.search || '')) || /^#(?:c|reto)=/.test(hash);
    if (challengeInUrl) {
      const spec = HF.links && HF.links.challengeFromUrl ? HF.links.challengeFromUrl() : null;
      dropBootSplash();
      if (!spec) { HF.toast('Enlace de reto no válido'); openHub(); return; }
      try {
        HF.startGame(HF.makeGame(Object.assign({ mode: 'skirmish', meta: { name: 'Reto: capital en ≤ ' + spec.turns + ' turnos', challenge: true } }, spec), HF.loadTribe()));
      } catch (e) { console.error('[links] reto:', e); openHub(); }
      return;
    }

    // Enlace corto de mapa: federati.org/?seed=XXXXXXXXX
    // Se resuelve sin red: la semilla reconstruye el mapa idéntico.
    const seedInUrl = /[?&](?:seed|s)=/.test(String(location.search || '')) || /^#(?:seed|s)=/.test(hash);
    if (seedInUrl) {
      const spec = HF.links && HF.links.fromUrl ? HF.links.fromUrl() : null;
      dropBootSplash();
      if (!spec) {
        HF.toast('Enlace de mapa no válido');
        openHub();
        return;
      }
      const startSeedMap = () => {
        try {
          HF.startGame(HF.makeGame(Object.assign({ mode: 'skirmish', goal: { type: 'conquer' } }, spec), HF.loadTribe()));
        } catch (e) {
          console.error('[links] no se pudo abrir el mapa compartido:', e);
          openHub();
        }
      };
      // Si en este equipo hay repetición guardada de esa semilla, se ofrece:
      // el enlace de mapa no la lleva, pero la asociada conocida sí existe.
      const known = HF.replays && HF.replays.list
        ? HF.replays.list().find(e => e.seed === spec.seed && HF.replays.payload(e.id)) : null;
      if (known) {
        HF.modal(`<h3>🗺️ Jugar este mapa desde cero</h3>
          <p class="dim small">En este equipo tienes guardada una repetición de este mapa (${HF.esc(known.label || 'partida')}).</p>
          <div class="row"><button id="seedReplay">🎬 Ver la repetición</button><button id="seedPlay" class="pri grow">⚔️ Jugar el mapa</button></div>`, m => {
          m.querySelector('#seedReplay').onclick = () => HF.replays.play(known.id);
          m.querySelector('#seedPlay').onclick = () => { HF.closeModal(); startSeedMap(); };
        });
      } else startSeedMap();
      return;
    }

    if (hash.startsWith('#map=')) {
      // Enlace compartido de un mapa publicado en la comunidad.
      dropBootSplash();
      HF.openSharedMap(decodeURIComponent(hash.slice(5)));
      return;
    }
    if (hash.startsWith('#replay=')) {
      dropBootSplash();
      HF.playReplayFromCode(hash.slice(8));
      return;
    }

    // Telemetría: jugador abrió la web
    HF.telemetry.reportEvent('abrio_la_web');

    // Primer contacto: si es primera vez y showIntroCrawl está en SI,
    // tutorial guiado SIEMPRE primero.
    const settings = HF.settings ? HF.settings() : {};
    // tutorialDone separa «hacer el tutorial» de «ver el prólogo»: reactivar
    // el crawl en Ajustes ya no secuestra al veterano al primer contacto.
    const introEnabled = settings.showIntroCrawl !== false && !settings.tutorialDone;
    console.log('[boot] introEnabled=', introEnabled, '| savegame_active=', !!HF.store.get('savegame_active', null));
    if (introEnabled) {
      dropBootSplash();
      console.log('[boot] iniciando primer contacto (tutorial)');
      HF.firstContact();
      return;
    }

    // Reanudación tras F5 / reapertura: solo si el jugador estaba DENTRO de
    // una partida (session_in_game) y hay un guardado válido. Salir al Hub
    // borra la marca, así que el menú no se secuestra.
    const inGame = HF.store.get('session_in_game', false);
    const activeSave = HF.store.get('savegame_active', null);
    if (!activeSave && inGame) HF.store.del('session_in_game');
    if (inGame && activeSave && !activeSave.over) {
      dropBootSplash();
      try {
        HF.startGame(HF.deserialize(activeSave));
        return;
      } catch (e) {
        console.error('[resume] no se pudo reanudar la partida:', e);
        HF.store.del('savegame_active');
        HF.store.del('session_in_game');
        HF.toast(HF.lang() === 'en' ? 'Could not resume the game.' : 'No se pudo reanudar la partida.');
      }
    }
    openHub();
  };

  const ready = HF.platform && HF.platform.ready;
  if (ready && typeof ready.then === 'function') ready.then(boot, boot);
  else boot();

  // El service worker solo tiene sentido en web: en Electron el protocolo es
  // app:// y en Capacitor el bundle ya es local. Cachearlo retrasaría las
  // actualizaciones de la app instalada.
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !(HF.platform && HF.platform.native)) {
    // al activarse una versión nueva, recargar una vez para no quedarse con JS viejo
    const reload = () => { if (!window.__hfSwReload) { window.__hfSwReload = true; location.reload(); } };
    navigator.serviceWorker.register('sw.js').then(reg => {
      // Comprobar actualización al arrancar y al volver a la pestaña: sin
      // esto, una página abierta durante un despliegue sigue jugando con
      // el JS viejo entero (S7BK3: payload sin foto inicial, 98/106
      // acciones irreconstruibles, en una partida abierta desde cero).
      const check = () => { try { reg.update(); } catch (e) { } };
      check();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (nw) nw.addEventListener('statechange', () => { if (nw.state === 'activated') reload(); });
      });
      navigator.serviceWorker.addEventListener('controllerchange', reload);
    }).catch(() => { });
  }
})(window);
