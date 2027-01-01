(function (G) {
  const HF = G.HF;
  const b64 = s => (typeof G.btoa === 'function' ? G.btoa(s) : Buffer.from(s, 'binary').toString('base64'));
  const unb64 = s => (typeof G.atob === 'function' ? G.atob(s) : Buffer.from(s, 'base64').toString('binary'));
  const url64 = s => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const pack = s => url64(b64(unescape(encodeURIComponent(s))));
  const unpack = s => {
    let x = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (x.length % 4) x += '=';
    return decodeURIComponent(escape(unb64(x)));
  };
  const bytes64 = u8 => {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return url64(b64(s));
  };
  const unbytes64 = s => {
    let x = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (x.length % 4) x += '=';
    const bin = unb64(x), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  };

  // Estado mínimo y reproducible de una partida. Las tribus incluyen sus rutas
  // de credo para que newGame recompile exactamente los mismos tags.
  HF.replayPayload = g => ({
    v: 1,
    setup: {
      mode: g.mode, seed: g.seed, R: g.R, biome: g.biome, fog: g.fog, difficulty: g.difficulty,
      goal: g.goal, meta: g.meta, startRes: g.startRes, customCells: g._customCells || null,
      // Foto del mapa inicial exacto: sin ella la repetición regenera el
      // mapa con el generador actual y se desincroniza si este cambió.
      init: g._replayInit || null,
      factions: g.f.map(f => ({
        name: f.name, color: f.color, crest: f.crest, human: f.human,
        tags: f.tags, alma_path: f.alma_path, arma_path: f.arma_path, victoria_path: f.victoria_path
      }))
    },
    log: (g.replayLog || []).slice()
  });
  // JSON + deflate-raw cuando el navegador lo permite (links de ~1 KB en vez
  // de varios KB); prefijo 'z'. Fallback JSON base64 con prefijo 'j'.
  HF.encodeReplay = async function (payload) {
    const json = JSON.stringify(payload);
    try {
      if (typeof G.CompressionStream === 'function' && typeof G.DecompressionStream === 'function' && typeof G.Blob === 'function' && typeof G.Response === 'function') {
        const stream = new G.Blob([json]).stream().pipeThrough(new G.CompressionStream('deflate'));
        const buf = await new G.Response(stream).arrayBuffer();
        return 'z' + bytes64(new Uint8Array(buf));
      }
    } catch (e) { }
    return 'j' + pack(json);
  };
  HF.decodeReplay = async function (code) {
    code = String(code || '');
    let json;
    if (code[0] === 'z') {
      const bytes = unbytes64(code.slice(1));
      const stream = new G.Blob([bytes]).stream().pipeThrough(new G.DecompressionStream('deflate'));
      json = await new G.Response(stream).text();
    } else if (code[0] === 'j') {
      json = unpack(code.slice(1));
    } else {
      json = unpack(code);   // enlaces antiguos sin prefijo
    }
    const p = JSON.parse(json);
    if (!p || p.v !== 1 || !p.setup || !Array.isArray(p.log)) throw new Error('Repetición no válida');
    return p;
  };

  HF.playReplayFromCode = async function (code, opts) {
    try { HF.playReplay(await HF.decodeReplay(code), opts); }
    catch (e) { console.error(e); HF.go('hub'); HF.toast('Repetición no válida'); }
  };

  // Jugar el mapa de una repetición desde cero: misma semilla y
  // configuración que la partida grabada (foto inicial si la hay).
  HF.startMapFromReplayPayload = function (payload) {
    const setup = Object.assign({}, payload.setup, { mode: 'skirmish', isReplay: false });
    if (setup.init && Array.isArray(setup.init.cells)) setup.customCells = setup.init.cells;
    delete setup.init;
    HF.startGame(HF.newGame(setup));
  };
  HF.playMapFromReplayCode = async function (code) {
    try { HF.startMapFromReplayPayload(await HF.decodeReplay(code)); }
    catch (e) { console.error(e); HF.go('hub'); HF.toast('Mapa no válido'); }
  };
  // Enlace simétrico ?p=CODIGO[&jugar=1]: sin jugar = repetición, con
  // jugar = mapa desde cero. Al abrir el modelo mapa se ofrece ver la
  // repetición asociada, porque el mismo código la guarda.
  HF.openPartidaCode = async function (shortCode, play) {
    if (!HF.cloud || !HF.cloud.resolveShortMap) { HF.toast('Enlaces cortos no disponibles'); return false; }
    const r = await HF.cloud.resolveShortMap(shortCode);
    if (!r || !r.ok || !r.code) { HF.toast((r && r.msg) || 'Enlace no válido', 3200); return false; }
    if (!play) { await HF.playReplayFromCode(r.code, { shortCode: shortCode }); return true; }
    HF.modal(`<h3>🗺️ Jugar este mapa desde cero</h3>
      <p class="dim small">Este enlace también guarda la repetición de la partida: quita <b>&amp;jugar=1</b> de la dirección y la verás. O sigue y juega el mapa.</p>
      <div class="row"><button id="opReplay">🎬 Ver la repetición</button><button id="opPlay" class="pri grow">⚔️ Jugar el mapa</button></div>`, m => {
      m.querySelector('#opReplay').onclick = () => { HF.closeModal(); HF.playReplayFromCode(r.code, { shortCode: shortCode }); };
      m.querySelector('#opPlay').onclick = () => { HF.closeModal(); HF.playMapFromReplayCode(r.code); };
    });
    return true;
  };

  // Aplicación determinista dunha entrada do log. A comparte o visor co
  // replay-caster, que simula a partida unha vez para indexar os acontecementos
  // críticos (capturas, capitais, eliminacións, cerco e victoria).
  HF.replayApply = function (g, t) {
    let r = { ok: true };
    if (t[0] === 1) r = HF.act(g, t[1], t[2], t[3] || undefined);
    else if (t[0] === 2) r = HF.build(g, t[1], t[2]);
    else if (t[0] === 3) r = HF.recruit(g, t[1], t[2], t[3], t[4]);
    else if (t[0] === 4) { HF.replayPhase(g, t[1]); }
    else if (t[0] === 5) r = HF.loan(g, t[1]);
    else if (t[0] === 9) r = HF.sendCargo(g, t[1], t[2], t[3], t[4]);
    else if (t[0] === 10) r = HF.bankExchange(g, t[3], t[1], t[2]);
    else if (t[0] === 11) r = HF.bankTradeLegacy(g, t[1], t[2], t[3], t[4]); // qty antigua
    else if (t[0] === 12) r = HF.bankTrade(g, t[1], t[2], t[3], t[4]); // qty = entregado
    else if (t[0] === 13) r = HF.deleteUnit(g, t[1]); // eliminar unidad propia
    else if (t[0] === 14) r = HF.replayDiplomacy(g, t); // diplomacia: tratados y mercado de préstamos
    else if (t[0] === 15) r = HF.pagarDeuda(g, t[1]); // concesión: pagar toda la deuda
    if (r && !r.ok) throw new Error(r.msg || 'acción no válida');
    return r;
  };

  // Entrada [14, op, …] del replayLog: decisión diplomática registrada en
  // diplomacy.js (proponer/responder/romper tratado, publicar solicitud u
  // oferta, y la firma de un préstamo del mercado que mueve el principal
  // entre tesorerías). Se reaplica con la misma API que la produjo; si en
  // la repetición no se puede reproducir (p. ej. la propuesta ya existe),
  // es un error de reconstrucción y se cuenta como tal, no se tapa.
  HF.replayDiplomacy = function (g, t) {
    const D = HF.Diplomacy;
    if (!D) return { ok: false, msg: 'Diplomacia no cargada' };
    const op = t[1];
    let r = null;
    if (op === 'propose') r = D.proposeTreaty(g, t[2], t[3], t[4], t[5] || {});
    else if (op === 'respond') {
      r = D.respondToTreaty(g, t[2], t[3], t[4], t[5] || undefined);
      // Aceptar un comercio sin ruta viable devuelve success:false pero
      // muta el estado igual que en la partida real: reproducido, no error.
      if (r && ['active', 'rejected', 'negotiating'].indexOf(r.status) >= 0) return { ok: true, status: r.status };
      return { ok: false, msg: 'Respuesta diplomática no reproducible (' + (r && r.status) + ')' };
    }
    else if (op === 'break') r = D.breakTreaty(g, t[2], t[3]);
    else if (op === 'requestLoan') r = D.requestLoan(g, t[2], t[3], t[4], t[5], t[6]);
    else if (op === 'offerLoan') r = D.offerLoan(g, t[2], t[3], t[4], t[5] == null ? undefined : t[5]);
    else if (op === 'loan') {
      const treaty = D._createLoan(g, t[2], t[3], t[4], t[5], t[6]);
      if (!treaty) return { ok: false, msg: 'Préstamo del mercado no reproducible (prestamista sin oro)' };
      if (D._consumeMarket) D._consumeMarket(g, t[7], t[8], t[3], t[2]);
      return { ok: true, treatyId: treaty.id };
    }
    else return { ok: false, msg: 'Acción diplomática desconocida: ' + op };
    if (!r || r.success === false) return { ok: false, msg: (r && r.message) || ('Diplomacia no reproducible: ' + op) };
    return { ok: true, status: r.status };
  };

  // Arranque exacto de una repetición, compartido por el visor, el caster
  // y el entrenamiento. Con foto inicial (setup.init) se reconstruye el
  // mapa que se jugó, con su RNG y tesorerías, SIN startTurn extra: en la
  // partida real startGame no cobra el primer turno, y cobrarlo aquí
  // desincronizaba los recursos. Sin foto (repeticiones antiguas) se
  // mantiene el arranque histórico desde la semilla.
  HF.replayStart = function (payload) {
    const setup = Object.assign({}, payload.setup);
    const init = setup.init || null;
    delete setup.init;
    if (init && Array.isArray(init.cells) && init.cells.length) setup.customCells = init.cells;
    const g = HF.newGame(Object.assign({}, setup, { isReplay: true }));
    if (init) {
      if (init.rs != null) { g.rs = init.rs >>> 0; g._rng = null; }
      if (Array.isArray(init.f)) init.f.forEach((sf, i) => {
        const f = g.f[i];
        if (!f || !sf) return;
        if (sf.stock) f.stock = JSON.parse(JSON.stringify(sf.stock));
        if (HF.syncTotals && f.stock) HF.syncTotals(f);
        else { f.gold = sf.gold; f.food = sf.food; f.wood = sf.wood; }
      });
      HF.supply(g);
    } else {
      HF.startTurn(g, g.f[0]);
    }
    return g;
  };

  // Resumen de una repetición sin reproducirla en pantalla: simula el log
  // una vez en una partida desechable y devuelve ganador, turnos, acciones,
  // facciones y errores de reconstrucción. Así, al abrir un enlace se sabe
  // qué partida es antes de verla, y un enlace viejo sin foto se anuncia
  // como desincronizado desde el principio, con su conteo exacto, en vez
  // de fingir limpieza hasta el final. Con errores, el ganador no es
  // verificable y se devuelve null aunque la simulación crea tener uno.
  HF.replaySummary = function (payload) {
    const log = (payload && payload.log) || [];
    const factions = (((payload || {}).setup || {}).factions || []).map(f => f && f.name).filter(Boolean);
    const sum = {
      actions: log.length, turns: null, winner: null, winnerIdx: null,
      factions, errors: 0, hasInit: !!(((payload || {}).setup || {}).init),
      finished: false
    };
    try {
      const sim = HF.replayStart(payload);
      for (const t of log) { try { HF.replayApply(sim, t); } catch (e) { sum.errors++; } }
      sum.turns = sim.turn;
      sum.finished = !!sim.over;
      if (!sum.errors && sim.over && sim.over.winner != null && sim.f[sim.over.winner]) {
        sum.winnerIdx = sim.over.winner;
        sum.winner = sim.f[sim.over.winner].name;
      }
    } catch (e) { sum.errors = log.length; }
    return sum;
  };

  HF.replayCodePrompt = function () {
    HF.modal(`<h3>🎬 Ver repetición</h3><p class="dim small">Pega el código o el enlace completo que te compartieron (también enlaces de mapa).</p>
      <textarea id="repInput" placeholder="#replay=… o https://…#replay=…" style="min-height:90px"></textarea>
      <div id="repErr" class="neg small"></div><br>
      <div class="row"><button id="repNo">Cancelar</button><button id="repGo" class="pri grow">Reproducir</button></div>`, m => {
      m.querySelector('#repNo').onclick = HF.closeModal;
      m.querySelector('#repGo').onclick = () => {
        const raw = m.querySelector('#repInput').value.trim();
        if (!raw) { m.querySelector('#repErr').textContent = 'Pega un código o enlace.'; return; }
        // El mismo campo acepta enlaces de mapa cortos (?m=XXXXX), enlaces de
        // semilla (?seed=…) y códigos de mapa (v1:…), no solo repeticiones.
        const ref = HF.parseMapRef ? HF.parseMapRef(raw) : null;
        if (ref && (ref.kind === 'shortReplay' || ref.kind === 'partida')) {
          HF.closeModal();
          HF.toast(ref.play ? 'Abriendo mapa…' : 'Abriendo repetición…', 1000);
          Promise.resolve(HF.openPartidaCode(ref.code, !!ref.play))
            .catch(() => HF.toast('No se pudo abrir el enlace', 3200));
          return;
        }
        if (ref && (ref.kind === 'code' || ref.kind === 'id' || ref.kind === 'short' || ref.kind === 'seed')) {
          HF.closeModal();
          if (!HF.manualMapUse) { HF.toast('No se pudo abrir el mapa'); return; }
          Promise.resolve(HF.manualMapUse(raw, 'play')).then(r => {
            if (!r || !r.ok) HF.toast((r && r.msg) || 'No se pudo abrir el mapa', 3200);
          }).catch(() => HF.toast('No se pudo abrir el mapa', 3200));
          return;
        }
        const code = raw.includes('#replay=') ? raw.split('#replay=').pop() : raw;
        if (!code) { m.querySelector('#repErr').textContent = 'Pega un código o enlace.'; return; }
        HF.closeModal(); HF.playReplayFromCode(code);
      };
    });
  };

  HF.playReplay = function (payload, opts) {
    HF.closeModal();
    if (HF.onLeave) { HF.onLeave(); HF.onLeave = null; }
    if (HF.bgm) HF.bgm.stop();
    let g;
    try {
      g = HF.replayStart(payload);
    } catch (e) {
      console.error(e); HF.go('hub'); HF.toast('No se pudo reconstruir la repetición'); return;
    }
    // Vista de ajedrez: ambos bandos visibles.
    g.fog = 'NONE'; g.fogMap = null; HF.updateFog(g);
    // Resumen al abrir: qué partida es antes de verla. Barra bajo el HUD,
    // sin tapar el mapa. Enlace viejo sin foto: aviso honesto con el
    // conteo exacto de acciones que no se reconstruirán.
    const sum = HF.replaySummary(payload);
    const vs = sum.factions.length ? sum.factions.map(n => HF.esc(n)).join(' vs ') : '';
    const sumMain = sum.errors
      ? `⚠️ Repetición desincronizada${sum.hasInit ? '' : ' (grabada sin foto del mapa inicial)'}: ${sum.errors} de ${sum.actions} acciones no se podrán reconstruir; el resultado no es verificable.`
      : `${sum.winner ? '🏆 Victoria de <b>' + HF.esc(sum.winner) + '</b>' : (sum.finished ? 'Partida concluida sin ganador' : 'Partida sin concluir')}${sum.turns != null ? ' · ' + sum.turns + ' turnos' : ''} · ${sum.actions} acciones${vs ? ' · ' + vs : ''}`;
    try {
      document.title = (sum.winner ? 'Victoria de ' + sum.winner : 'Repetición') +
        (sum.turns != null ? ' en ' + sum.turns + ' turnos' : '') + ' · Federati';
    } catch (e) { }
    const el = HF.$('#app');
    el.innerHTML = `<div class="screen game replay">
      <div class="hud-top"><span style="font-size:16px">${HF.t('REPLAY_TITLE')}</span><span id="repTurn">T1</span><button id="repExit">${HF.t('REPLAY_EXIT')}</button></div>
      <div id="repSummary" class="small" style="text-align:center;padding:4px 8px">${sumMain}</div>
      <div class="boardwrap"><canvas id="cv"></canvas><div class="info" id="info"></div></div>
      <div class="hud-bot replay-controls">
        <button id="repReset">⏮</button><button id="repPlayPause" class="pri">⏸</button><button id="repStep">⏩</button>
        <button id="repSpeed">2x</button><div class="grow small dim" id="repCounter">${HF.t('REPLAY_ACTION')} 0 / ${payload.log.length}</div>
      </div>
      <div class="caster-bar" id="casterBar">
        <button id="casterPlay" class="caster-btn" aria-label="Play/Pause">⏸</button>
        <button id="casterMute" class="caster-btn" aria-label="Mute">🔊</button>
        <span class="caster-rate-ico" aria-hidden="true">⏩</span>
        <input id="casterRate" class="caster-rate" type="range" min="0.75" max="1.75" step="0.05" value="1.12" aria-label="Speech rate">
        <button id="casterNext" class="caster-btn" aria-label="Next highlight">⏭</button>
      </div></div>`;
    const q = s => el.querySelector(s);
    let caster = null;
    const board = new HF.Board(q('#cv'), {});
    board.colors = g.f.map(f => f.color); board.game = g; board.mode = 'play'; board.viewMode = 'normal';
    board.bubbles = []; board.cells = g.cells; board.R = g.R; board.fogMap = null;
    board.fit(); board.startAnim();
    HF.onLeave = () => { if (caster) caster.destroy(); board.dispose(); if (HF.bgm) HF.bgm.stop(); };
    const repTurn = q('#repTurn'), repCounter = q('#repCounter'), playBtn = q('#repPlayPause'), speedBtn = q('#repSpeed');
    const casterPlay = q('#casterPlay'), casterMute = q('#casterMute'), casterRate = q('#casterRate'), casterNext = q('#casterNext');
    const log = payload.log || [];
    const SPEEDS = [['1x', 300], ['2x', 150], ['4x', 60]];
    let cursor = 0, timer = 0, speed = 1, playing = true, done = false;
    let skipSurvey = false;                 // el jugador ya pidió repetir/jugar
    const render = () => {
      board.cells = g.cells; board.R = g.R; board.fogMap = null;
      board.draw();
      repTurn.innerHTML = 'T' + g.turn + (g.f[g.cur] ? ' · ' + HF.crestHTML(g.f[g.cur].crest, 16) : '');
      repCounter.textContent = `${HF.t('REPLAY_ACTION')} ${cursor} / ${log.length}`;
      playBtn.textContent = playing ? '⏸' : '▶';
      speedBtn.textContent = SPEEDS[speed][0];
      if (casterPlay) casterPlay.textContent = playing ? '⏸' : '▶';
      if (casterMute && caster) casterMute.textContent = caster.muted ? '🔇' : '🔊';
    };
    const apply = t => HF.replayApply(g, t);
    const stopTimer = () => { if (timer) { clearInterval(timer); timer = 0; } };
    // Una acción que no se reconstruye no detiene la repetición (antes
    // «Solo en una ciudad capital» la paraba y otros errores se tapaban
    // como «benignos»): se cuenta y al final se dice el total, para que
    // una repetición desincronizada no parezca limpia.
    let replayErrors = 0;
    const noteError = e => {
      console.error('Replay', e);
      replayErrors++;
      const msg = (e && e.message) || 'acción no válida';
      if (replayErrors <= 3) HF.toast('⚠️ Repetición: ' + msg, 2000);
      else if (replayErrors === 4) HF.toast('⚠️ Repetición desincronizada: sigo hasta el final y te digo el total', 3000);
    };
    const finish = () => {
      if (done) return; done = true; playing = false; stopTimer(); render();
      HF.modal(`<h3 style="text-align:center">🏆 Partida Concluida</h3>
        <p style="text-align:center">La repetición terminó en el turno <b>${g.turn}</b> · ${log.length} acciones${!replayErrors && sum.winner ? ' · Victoria de <b>' + HF.esc(sum.winner) + '</b>' : ''}${vs ? '<br><span class="dim">' + vs + '</span>' : ''}.</p>
        ${replayErrors ? `<p style="text-align:center" class="neg">⚠️ ${replayErrors} de ${log.length} acciones no se pudieron reconstruir: esta repetición está desincronizada (grabada sin foto del mapa inicial o con otra versión del juego).</p>` : ''}
        <div class="row"><button id="btnReplayRestart">🔄 Repetir</button><button id="btnPlayThisMap" class="pri grow">⚔️ ¿Puedes superarlo? Jugar este mapa</button><button id="btnReplayMenu">🏠 Menú</button></div>`, m => {
        m.querySelector('#btnReplayRestart').onclick = () => { skipSurvey = true; HF.playReplay(payload); };
        m.querySelector('#btnReplayMenu').onclick = () => {
          HF.closeModal(); stopTimer();
          if (HF.onLeave) { HF.onLeave(); HF.onLeave = null; }
          try { history.replaceState(null, '', location.pathname); } catch (e) { }
          HF.go('hub');
        };
        m.querySelector('#btnPlayThisMap').onclick = () => {
          skipSurvey = true;
          HF.closeModal();
          // Enlace simétrico: mismo código, añadiendo &jugar=1.
          try {
            const sc = opts && opts.shortCode;
            history.replaceState(null, '', sc ? location.pathname + '?p=' + sc + '&jugar=1' : location.pathname);
          } catch (e) { }
          try { HF.startMapFromReplayPayload(payload); } catch (e) { console.error(e); HF.go('hub'); }
        };
      });
      // REPLAY_FINISHED: al cerrar el resumen y si no se encadenó otra vista.
      if (HF.EventFeedbackModal) {
        HF.EventFeedbackModal.checkAndRender('REPLAY_FINISHED', {
          delay: 800,
          waitForIdle: true,
          guard: () => !skipSurvey
        });
      }
    };
    const stepOnce = () => {
      if (done) return;
      if (cursor >= log.length) return finish();
      const needSnap = !!caster && !caster._indexed;
      const before = needSnap ? HF.replayCaster.snapshot(g) : null;
      const t = log[cursor++];
      try { apply(t); }
      catch (e) { noteError(e); }
      HF.sfx('click');
      render();
      if (caster) caster.observe(cursor, before, needSnap ? HF.replayCaster.snapshot(g) : null, g, t);
      if (cursor >= log.length) finish();
    };
    // Avance rápido ata un índice do log. O caster usa os índices dos
    // acontecementos para saltar ao seguinte fito sen relatar os pasos medios.
    const jumpTo = target => {
      if (done) return;
      stopTimer();
      const end = Math.max(0, Math.min(log.length, target | 0));
      if (end < cursor) return;
      while (cursor < end) {
        const t = log[cursor++];
        try { apply(t); }
        catch (e) { noteError(e); }
      }
      render();
      if (cursor >= log.length) finish();
    };
    const pulse = () => { if (!playing || done || HF.runtimePaused) return; stepOnce(); };
    const schedule = () => {
      stopTimer(); if (!playing || done) return;
      timer = setInterval(pulse, SPEEDS[speed][1]);
    };
    playBtn.onclick = () => {
      if (done) return;
      // Se o comentarista está a falar, "reproducir" corta a voz e retoma o
      // taboleiro; así o botón físico e o do caster nunca se desincronizan.
      if (caster && caster._speaking) { caster.cancelSpeech(); render(); return; }
      playing = !playing;
      if (caster) caster.setPlaying(playing);
      render(); schedule();
    };
    q('#repStep').onclick = () => { if (done) return; playing = false; stopTimer(); stepOnce(); render(); };
    speedBtn.onclick = () => { speed = (speed + 1) % SPEEDS.length; render(); schedule(); };
    q('#repReset').onclick = () => HF.playReplay(payload);
    q('#repExit').onclick = () => {
      stopTimer(); if (HF.onLeave) { HF.onLeave(); HF.onLeave = null; }
      try { history.replaceState(null, '', location.pathname); } catch (e) { }
      HF.go('hub');
    };

    // Relato áudio: só fala; non pinta texto, subtítulos nin rexistros.
    const rc = (HF.CFG && HF.CFG.replayCaster) || {};
    try {
      if (HF.replayCaster && rc.enabled !== false) {
        caster = HF.replayCaster.create({
          payload: payload, game: g, board: board, lang: HF.lang(),
          focusCell: cell => { if (cell != null) board.centerOn(cell); },
          onPause: () => { if (!playing) return; playing = false; stopTimer(); render(); },
          onResume: () => { if (done || playing) return; playing = true; schedule(); render(); },
          onJump: target => jumpTo(target)
        });
        if (casterRate) casterRate.value = String(caster.rate);
        if (casterPlay) casterPlay.onclick = () => playBtn.click();
        if (casterMute) casterMute.onclick = () => { caster.toggleMute(); render(); };
        if (casterRate) casterRate.oninput = () => caster.setRate(+casterRate.value);
        if (casterNext) casterNext.onclick = () => caster.nextHighlight();
        caster.start();
      } else {
        const bar = q('#casterBar'); if (bar) bar.style.display = 'none';
      }
    } catch (e) {
      console.error('[caster]', e);
      const bar = q('#casterBar'); if (bar) bar.style.display = 'none';
    }
    render();
    schedule();
  };
})(typeof window !== 'undefined' ? window : globalThis);