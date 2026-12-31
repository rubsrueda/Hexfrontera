/* ===========================================================================
 * problems.js — Problemas (fase 3.2)
 * ---------------------------------------------------------------------------
 * Un problema es una posición guardada para siempre, con objetivo claro y
 * límite de turnos, contra la IA (hoy) o contra otro humano (después).
 * Formato v1:
 *   { v:1, kind:'problem', id, title, author:'ia'|'humano', authorName?,
 *     objective:{kind:'capital'|'city'|'survive'|'debt'|'win', cell?, limit},
 *     difficulty:{label, solveRate, trials, medianTurns},
 *     position:{ setup, log } }
 * La posición es el payload de repetición (setup con foto inicial + log
 * previo): abrirla reconstruye el estado exacto —tesorería, deuda,
 * inflación, diplomacia— y las acciones del jugador se añaden al mismo
 * log, así que el resultado se verifica reproduciendo la partida entera.
 * El objetivo se enuncia; la solución no se dice.
 * Sin servidor: el problema viaja comprimido en el enlace (#problema=…)
 * y, si la nube responde, también como enlace corto (?problema=XXXXX)
 * reutilizando la tabla/RPC de enlaces cortos. La biblioteca persistente
 * es hf_problems (supabase/hf_problems.sql) con publicación y votos por
 * RPC (supabase/hf_problems_rpc_publicar_votos.sql); si la RPC aún no
 * existe, todo degrada a local/enlace sin romper el reto diario.
 * No hay botón ni pantalla de problemas: los base y los candidatos
 * marcados por el jugador forman parte del pool del reto diario
 * (js/progress.js) y un problema compartido se abre por su enlace o
 * pegándolo en la pantalla del reto diario. Crear: «Marcar como
 * problema» en el menú de partida (sugerencias del sistema, filtro IA).
 * =========================================================================== */
(function (G) {
  const HF = G.HF;
  const KINDS = ['capital', 'city', 'survive', 'debt', 'win'];
  let current = null;

  function validate(p) {
    if (!p || p.v !== 1 || p.kind !== 'problem') return 'Problema no válido';
    const o = p.objective || {};
    if (KINDS.indexOf(o.kind) < 0) return 'Objetivo no válido';
    if (!(o.limit >= 1 && o.limit <= 30)) return 'Límite de turnos no válido';
    if ((o.kind === 'capital' || o.kind === 'city') && !(o.cell >= 0)) return 'Objetivo sin casilla';
    const pos = p.position || {};
    if (!pos.setup || !Array.isArray(pos.log)) return 'Posición no válida';
    if (!pos.setup.init) return 'Posición sin foto inicial';
    return null;
  }

  function objectiveText(p) {
    const o = (p && p.objective) || p || {};
    const limit = o.limit || '?';
    return {
      capital: 'Conquista la capital rival en ≤ ' + limit + ' turnos',
      city: 'Conquista la ciudad señalada en ≤ ' + limit + ' turnos',
      survive: 'Sobrevive ' + limit + ' turnos con tu capital' +
        (o.minTerritory ? ' y al menos ' + o.minTerritory + ' casillas' : ''),
      debt: 'Sal de la deuda en ≤ ' + limit + ' turnos con tu capital' +
        (o.minGold ? ' y al menos ' + o.minGold + ' de oro' : ''),
      win: 'Gana la partida en ≤ ' + limit + ' turnos'
    }[o.kind] || 'Resuelve la posición';
  }

  function difficultyText(p) {
    const d = (p && p.difficulty) || {};
    if (d.solveRate == null) return 'sin medir';
    return (d.label || '') + ' · la IA lo resuelve el ' + Math.round(d.solveRate * 100) + '% de las veces';
  }

  // Posición -> partida jugable. Reconstruye con el log previo y convierte
  // el estado en intento del jugador: mismo log (para verificar), contador
  // de intento limpio y objetivo evaluándose desde este turno.
  function makeGame(p, opts) {
    opts = opts || {};
    const err = validate(p);
    if (err) throw new Error(err);
    const payload = JSON.parse(JSON.stringify(p.position));
    payload.setup.goal = {
      type: 'problem', kind: p.objective.kind, cell: p.objective.cell,
      limit: p.objective.limit, minGold: p.objective.minGold,
      minTerritory: p.objective.minTerritory, startTurn: 9999 // se fija al llegar a la posición; antes no se evalúa
    };
    payload.setup.meta = { problem: true, problemId: p.id || null, name: p.title || 'Problema' };
    if (opts.daily) payload.setup.meta.daily = opts.daily;
    const g = HF.replayStart(payload);
    let errors = 0;
    for (const t of payload.log) { try { HF.replayApply(g, t); } catch (e) { errors++; } }
    if (errors) throw new Error('La posición no se reconstruye (' + errors + ' errores)');
    g.mode = opts.daily ? 'daily' : 'problem';
    g.goal.startTurn = g.turn;
    g.meta = payload.setup.meta;
    g.over = null;
    g.isReplay = false; g.noReplay = false;
    g.replayLog = payload.log.slice();
    g._replayInit = payload.setup.init;
    g._problem = JSON.parse(JSON.stringify(p));
    g.cur = 0;
    g.startedAt = Date.now();
    g.stat = { kills: 0, lost: 0, cuts: 0, deserts: 0, isolatedEver: false, built: 0, captured: 0, recruited: 0 };
    g.timeline = []; HF.recordTimeline(g);
    g.events = [];
    current = p;
    return g;
  }

  // Partida viva -> problema (lo usa «Marcar como problema»). La
  // posición es el estado actual exacto.
  function fromGame(g, objective, opts) {
    opts = opts || {};
    const payload = HF.replayPayload(g);
    const p = {
      v: 1, kind: 'problem',
      id: opts.id || ('p' + Date.now().toString(36)),
      title: opts.title || 'Problema',
      author: opts.author || 'humano',
      authorName: opts.authorName || null,
      objective: objective,
      difficulty: opts.difficulty || { label: null, solveRate: null, trials: 0, medianTurns: null },
      position: { setup: payload.setup, log: payload.log }
    };
    const err = validate(p);
    if (err) throw new Error(err);
    return p;
  }

  // Código comprimido (mismo formato z… que las repeticiones: la nube de
  // enlaces cortos lo acepta sin cambios).
  async function encode(p) {
    const err = validate(p);
    if (err) throw new Error(err);
    return HF.encodeReplay(p);
  }
  async function decode(code) {
    code = String(code || '').trim();
    if (code.includes('#problema=')) code = code.split('#problema=').pop();
    if (code.includes('problema=')) code = code.split('problema=').pop().split('&')[0];
    let json;
    if (code[0] === 'z') {
      const bytes = (function (s) {
        let x = s.replace(/-/g, '+').replace(/_/g, '/');
        while (x.length % 4) x += '=';
        const bin = atob(x), u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return u;
      })(code.slice(1));
      json = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
    } else if (code[0] === 'j') {
      let x = code.slice(1).replace(/-/g, '+').replace(/_/g, '/');
      while (x.length % 4) x += '=';
      json = decodeURIComponent(escape(atob(x)));
    } else throw new Error('Código de problema no válido');
    const p = JSON.parse(json);
    const err = validate(p);
    if (err) throw new Error(err);
    return p;
  }

  function play(p, opts) {
    try {
      HF.startGame(makeGame(p, opts));
      return true;
    } catch (e) {
      console.error('[problemas]', e);
      HF.toast(e.message || 'No se pudo abrir el problema', 3200);
      return false;
    }
  }

  async function openCode(code) {
    code = String(code || '').trim();
    // Enlace corto (?problema=XXXXX): se resuelve en la nube como los mapas.
    if (/^[A-Za-z0-9]{4,10}$/.test(code) && HF.cloud && HF.cloud.resolveShortMap) {
      const r = await HF.cloud.resolveShortMap(code);
      if (!r || !r.ok || !r.code) throw new Error((r && r.msg) || 'Enlace de problema no válido');
      code = r.code;
    }
    return play(await decode(code));
  }

  async function shareUrls(g) {
    const p = (g && g.kind === 'problem' ? g : (g && g._problem)) || current;
    if (g && g.kind === 'problem') g = null;
    if (!p) return null;
    const code = await encode(p);
    let problemUrl = '';
    if (HF.cloud && HF.cloud.shortenMap) {
      try {
        const r = await HF.cloud.shortenMap(code, p.title || 'Problema');
        if (r && r.ok && r.code && HF.shareUrl) problemUrl = HF.shareUrl('problema', r.code);
      } catch (e) { }
    }
    if (!problemUrl) {
      const base = HF.shareBase ? HF.shareBase() : (G.location ? G.location.origin + G.location.pathname : '');
      problemUrl = base + '#problema=' + code;
    }
    let resultUrl = '';
    if (g && g.over && HF.encodeReplay) {
      const rcode = await HF.encodeReplay(HF.replayPayload(g));
      if (HF.cloud && HF.cloud.shortenMap) {
        try {
          const r = await HF.cloud.shortenMap(rcode, 'Resultado: ' + (p.title || 'Problema'));
          if (r && r.ok && r.code && HF.links) resultUrl = HF.links.shortReplayUrl(r.code);
        } catch (e) { }
      }
      if (!resultUrl) {
        const base = HF.shareBase ? HF.shareBase() : (G.location ? G.location.origin + G.location.pathname : '');
        resultUrl = base + '#replay=' + rcode;
      }
    }
    return { problemUrl, resultUrl };
  }

  async function share(g) {
    const urls = await shareUrls(g);
    if (!urls) return HF.toast('No hay problema que compartir');
    const p = (g && g.kind === 'problem' ? g : (g && g._problem)) || current;
    if (g && g.kind === 'problem') g = null;
    const res = g && g.over && HF.problemResult ? HF.problemResult(g) : null;
    const copy = txt => {
      try { navigator.clipboard.writeText(txt).then(() => HF.toast('Enlace copiado', 2400)); }
      catch (e) { HF.toast('Copia el enlace del cuadro', 2400); }
    };
    HF.modal(`<h3>♟️ ${HF.esc(p.title || 'Problema')}</h3>
      <div class="dim small">${HF.esc(objectiveText(p))} · ${HF.esc(difficultyText(p))}</div>
      ${res ? `<div style="margin-top:6px">${res.solved ? '🏆 Resuelto' : 'No resuelto'} en ${res.turnsUsed} turnos</div>` : ''}
      <div class="dim small" style="margin-top:8px">Problema (quien lo abra juega la misma posición):</div>
      <textarea readonly style="min-height:52px;margin-top:4px">${HF.esc(urls.problemUrl)}</textarea>
      ${urls.resultUrl ? `<div class="dim small" style="margin-top:8px">Resultado verificable (repetición completa):</div>
      <textarea readonly style="min-height:52px;margin-top:4px">${HF.esc(urls.resultUrl)}</textarea>` : ''}
      <div class="row" style="margin-top:8px"><button id="cpProb" class="pri grow">Copiar problema</button>${urls.resultUrl ? '<button id="cpRes" class="grow">Copiar resultado</button>' : ''}<button id="xProb">Cerrar</button></div>`, m => {
      m.querySelector('#cpProb').onclick = () => copy(urls.problemUrl);
      const cr = m.querySelector('#cpRes');
      if (cr) cr.onclick = () => copy(urls.resultUrl);
      m.querySelector('#xProb').onclick = HF.closeModal;
    });
  }


  /* =======================================================================
   * Creación por jugadores: marcar una posición como problema.
   * El sistema deduce y sugiere objetivos según el estado (deuda, ciudad
   * o capital alcanzable, amenaza sobre la capital, ventaja para ganar)
   * y el jugador elige entre las sugerencias o ajusta tipo y límite.
   * Nunca se dice la solución: la sugerencia enuncia hechos del estado.
   * Al guardar, la IA mide el problema jugándolo con el mismo conjunto
   * de solucionadores que creó la base (IA interna débil + agente de
   * cierre fuerte con ruido y fase de banca): trivial o imposible no
   * entra al pool; en banda entra como candidato local al pool del
   * reto diario y se comparte por enlace igual que los de base.
   * Reto de crear: los días 1 y 16 el reto diario es crear un problema
   * que pase el filtro (js/progress.js, HF.recordProblemCreated), desde
   * una posición marcada o desde el editor de mapas. Los creados quedan
   * candidatos locales/compartibles y se intenta publicarlos en
   * hf_problems; si la tabla no responde, quedan en cola local.
   * ===================================================================== */

  function suggestObjectives(g) {
    const out = [];
    if (!g || !g.f || !g.f[0] || !g.f[0].alive) return out;
    const me = g.f[0];
    const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(n)));
    const ownCap = g.cells.find(c => c && c.cap && c.o === 0);
    const myUnits = g.cells.filter(c => c && c.u && c.u.owner === 0);
    const distTo = cell => myUnits.length
      ? Math.min.apply(null, myUnits.map(u => HF.hexDist(u, cell))) : 99;
    const terr0 = HF.territory(g, 0);
    const terrEnemy = Math.max.apply(null, g.f.slice(1).map(f => HF.territory(g, f.id)).concat([0]));
    const debt = HF.problemDebt ? HF.problemDebt(g, 0) : 0;
    const loanTurns = me.loan ? me.loan.turns : 0;

    if (debt > 0 && ownCap) {
      out.push({ objective: { kind: 'debt', cell: ownCap.i, limit: clamp(loanTurns + 1, 2, 12), minGold: 50 },
        reason: 'Tienes deuda activa: ' + debt + ' de oro por pagar' });
    }
    const rivalCaps = g.cells.filter(c => c && c.cap && c.o > 0)
      .sort((a, b) => distTo(a) - distTo(b));
    if (rivalCaps.length && distTo(rivalCaps[0]) <= 10 && myUnits.length >= 2) {
      const d = distTo(rivalCaps[0]);
      out.push({ objective: { kind: 'capital', cell: rivalCaps[0].i, limit: clamp(d + 5, 6, 15) },
        reason: 'La capital rival está a ' + d + ' casillas de tu unidad más cercana' });
    }
    const rivalCities = g.cells.filter(c => c && c.o > 0 && !c.cap &&
        (c.b === HF.B.CIUDAD || c.b === HF.B.PUEBLO))
      .sort((a, b) => distTo(a) - distTo(b));
    if (rivalCities.length && distTo(rivalCities[0]) <= 8 && myUnits.length >= 2) {
      const d = distTo(rivalCities[0]);
      out.push({ objective: { kind: 'city', cell: rivalCities[0].i, limit: clamp(d + 3, 4, 10) },
        reason: 'Hay una ciudad rival a ' + d + ' casillas de tu unidad más cercana' });
    }
    const enemyNearCap = ownCap && g.cells.some(c => c && c.u && c.u.owner > 0 && HF.hexDist(c, ownCap) <= 3);
    if (ownCap && (enemyNearCap || terr0 < terrEnemy)) {
      out.push({ objective: { kind: 'survive', cell: ownCap.i, limit: 8, minTerritory: terr0 },
        reason: enemyNearCap ? 'Hay unidades rivales a 3 casillas o menos de tu capital'
          : 'El rival te supera en territorio (' + terrEnemy + ' contra ' + terr0 + ')' });
    }
    out.push({ objective: { kind: 'win', limit: terr0 > terrEnemy * 1.2 ? 15 : 25 },
      reason: terr0 > terrEnemy ? 'Llevas ventaja de territorio (' + terr0 + ' contra ' + terrEnemy + ')'
        : 'La partida entera, desde esta posición' });
    if (ownCap && !out.some(s => s.objective.kind === 'survive')) {
      out.push({ objective: { kind: 'survive', cell: ownCap.i, limit: 8, minTerritory: terr0 },
        reason: 'Aguantar sin perder la capital ni territorio' });
    }
    return out;
  }

  /* Solucionadores de medición: los mismos que usa
   * tools/problems-generate.mjs para crear la base. */
  function solverRng(seed) {
    let s = seed >>> 0 || 1;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  }
  function closingAgent(epsilon, rand, objective) {
    return {
      name: 'cierre-v2',
      chooseAction(obs, legal) {
        if (epsilon && rand() < epsilon) {
          const opts = legal.filter(a => a.type !== 'endTurn');
          if (opts.length) return opts[Math.floor(rand() * opts.length)];
        }
        const byI = {}; obs.cells.forEach(c => { byI[c.i] = c; });
        const seat = obs.seat;
        let enemyCap = null; const myCities = [], enemyUnits = [];
        obs.cells.forEach(c => {
          if (objective && objective.cell != null && c.i === objective.cell) enemyCap = c;
          else if (!objective && c.capital && c.owner !== seat && c.owner >= 0) enemyCap = c;
          if (c.owner === seat && (c.building === 'ciudad' || c.building === 'pueblo')) myCities.push(c);
          if (c.unit && c.unit.owner !== seat) enemyUnits.push(c);
        });
        const dist = (a, b) => (!a || !b) ? 99 : (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
        const threatened = city => enemyUnits.some(e => dist(e, city) <= 3);
        let best = null, bestScore = -1e9;
        for (const a of legal) {
          let s = 0, to, from;
          if (a.type === 'unit') {
            to = byI[a.to]; from = byI[a.from]; if (!to) continue;
            if (a.kind === 'atk') {
              if (a.willFail) continue;
              s = 1000;
              if (to.capital) s += 5000;
              else if (to.building === 'ciudad') s += 2500;
              else if (to.building === 'pueblo' || to.building === 'bastion') s += 1200;
              if (to.unit) s += 300 + to.unit.tier * 100;
            } else if (a.kind === 'move') {
              s = 100;
              if (to.owner === -1) s += 60;
              if (to.owner !== seat && to.owner >= 0) s += 150;
              if (enemyCap) s += (30 - dist(to, enemyCap)) * 8;
              if (myCities.some(c => c.i === to.i && threatened(c) && !c.unit)) s += 900;
              if (from && from.building === 'ciudad' && threatened(from) && to.i !== from.i) s -= 800;
            } else if (a.kind === 'fuse') {
              s = enemyUnits.some(e => dist(e, to) <= 3) || (enemyCap && dist(to, enemyCap) <= 4) ? 950 : 250;
            } else if (a.kind === 'chop') s = 40;
            else s = 10;
          } else if (a.type === 'recruit') {
            to = byI[a.cell]; if (!to) continue;
            s = 500;
            if (obs.me.food < 40) s -= 350;
            if (obs.me.food < 15) s -= 400;
            if (a.unit === 'INF') s += 220;
            else if (a.unit === 'ARC') s += 100;
            else if (a.unit === 'CAB') s += 60;
            else if (a.unit === 'SIE') s += obs.turn > 15 ? 90 : -100;
            else s -= 200;
            if (a.tier > 1) s -= 150 * (a.tier - 1);
            if (enemyCap) s += (30 - dist(to, enemyCap)) * 4;
            if (myCities.some(c => threatened(c) && dist(to, c) <= 2)) s += 250;
          } else if (a.type === 'build') {
            const towns = myCities.filter(c => c.building === 'pueblo').length;
            s = a.buildingName === 'ciudad' ? 800 : a.buildingName === 'pueblo' ? (towns < 6 ? 780 : 550)
              : a.buildingName === 'bastion' ? 350 : a.buildingName === 'campamento' ? 300 : 50;
            if (objective && (objective.kind === 'capital' || objective.kind === 'city' || objective.kind === 'win')) s -= 350;
          } else if (a.type === 'bank') s = obs.me.food < 30 && a.target === 'food' ? 450 : -100;
          else if (a.type === 'capitalLoan') s = (obs.me.gold < 50 && obs.turn > 10) ? 200 : -100;
          else if (a.type === 'treatyRespond') s = a.response === 'reject' ? 400 : -400;
          else if (a.type === 'endTurn') s = 0;
          else s = -100;
          if (s > bestScore) { bestScore = s; best = a; }
        }
        return bestScore > 0 ? best : { type: 'endTurn' };
      }
    };
  }
  function bankPhase(g, seat, objective) {
    seat = seat || 0;
    const f = g.f[seat];
    const cap = g.cells.find(c => c && c.o === seat && c.cap && c.b === HF.B.CIUDAD);
    if (!cap) return;
    // En un problema de deuda, pedir otro préstamo al salir del anterior
    // sabotearía la medición: el solucionador no se reendeuda.
    if (!(objective && objective.kind === 'debt') &&
        !(f.loan && f.loan.turns > 0) && f.gold < 90) HF.loan(g, cap.i);
    for (const give of ['wood', 'food']) {
      const q = HF.bankQuote && HF.bankQuote(g, f, give);
      if (q && q.rate >= 2.5 && f[give] > 20) HF.bankTrade(g, cap.i, give, 'gold', Math.min(40, f[give] - 10));
    }
    if (f.food < 45 && f.gold > 30) HF.bankTrade(g, cap.i, 'gold', 'food', Math.min(60, f.gold - 10));
  }
  function playSolverRound(g, solver) {
    if (g.over) return;
    g.cur = 0;
    if (solver === 'internal') HF.aiPlay(g, 0);
    else solver(g, 0);
    HF.checkEnd(g);
    if (!g.over) HF.endTurn(g, HF.aiPlay);
  }
  function measureTrial(problem, t) {
    const g = makeGame(problem);
    g.noReplay = true; // simulación: no graba aprendizaje ni repetición
    g.rs = (g.rs + Math.imul(t + 1, 2654435761)) >>> 0; g._rng = null;
    let solver = 'internal';
    if (t % 5 !== 0) {
      const agent = closingAgent([0, 0.08, 0.18, 0.3][t % 5 - 1], solverRng(t * 97 + 13), problem.objective);
      solver = (gg, seat) => { bankPhase(gg, seat, problem.objective); HF.runAgent(gg, seat, agent, 180); };
    }
    const deadline = g.goal.startTurn + g.goal.limit;
    let guard = 0;
    while (!g.over && g.turn <= deadline && guard++ < 40) playSolverRound(g, solver);
    const res = HF.problemResult(g);
    return res && res.solved ? res.turnsUsed : null;
  }
  function measureResult(turns, trials) {
    turns.sort((a, b) => a - b);
    const rate = turns.length / trials;
    return {
      solveRate: rate, solved: turns.length, trials,
      medianTurns: turns.length ? turns[Math.floor(turns.length / 2)] : null,
      label: rate >= 0.66 ? 'fácil' : rate >= 0.34 ? 'medio' : 'difícil',
      verdict: rate >= 1 ? 'trivial' : rate <= 0 ? 'imposible' : 'banda'
    };
  }
  // Mide un problema jugándolo. Devuelve dificultad + veredicto del
  // filtro IA: 'trivial' (siempre), 'imposible' (nunca) o 'banda'.
  function measure(problem, trials) {
    trials = trials || 10;
    const turns = [];
    for (let t = 0; t < trials; t++) {
      const used = measureTrial(problem, t);
      if (used != null) turns.push(used);
    }
    return measureResult(turns, trials);
  }
  async function measureAsync(problem, trials, onProgress) {
    trials = trials || 10;
    const turns = [];
    for (let t = 0; t < trials; t++) {
      const used = measureTrial(problem, t);
      if (used != null) turns.push(used);
      if (onProgress) onProgress(t + 1, trials);
      await new Promise(r => setTimeout(r, 0)); // no congelar la pantalla
    }
    return measureResult(turns, trials);
  }

  /* Candidatos locales al pool del reto diario (sin servidor). Cuando
   * hf_problems esté aplicado, estos mismos problemas se publican ahí
   * y el pool pasa a ser el de la biblioteca, con votos de descarte. */
  function candidates() {
    if (!HF.store) return [];
    const list = HF.store.get('problem_candidates', []);
    if (!Array.isArray(list)) return [];
    return list.filter(p => !validate(p) && p.difficulty &&
      p.difficulty.solveRate > 0 && p.difficulty.solveRate < 1);
  }
  function saveCandidate(p) {
    if (!HF.store) return false;
    const list = candidates().filter(x => x.id !== p.id);
    list.unshift(p);
    return HF.store.set('problem_candidates', list.slice(0, 30));
  }

  /* Biblioteca publicada (hf_problems): se lee al arrancar, se decodifica
   * y se cachea en local para que el pool del reto diario sea síncrono.
   * Si la biblioteca no responde se conserva la caché; si responde, manda
   * ella (un problema descartado por votos sale del pool). Los votados
   * por este jugador no vuelven a salirle. */
  function discardedLocal() {
    if (!HF.store) return [];
    const list = HF.store.get('problem_discarded_local', []);
    return Array.isArray(list) ? list : [];
  }
  function library() {
    if (!HF.store) return [];
    const list = HF.store.get('problem_library', []);
    if (!Array.isArray(list)) return [];
    const down = discardedLocal();
    return list.filter(p => !validate(p) && p.difficulty &&
      p.difficulty.solveRate > 0 && p.difficulty.solveRate < 1 &&
      down.indexOf(p.id) < 0);
  }
  async function refreshLibrary() {
    if (!HF.cloud || !HF.cloud.getPublishedProblems) return { ok: false, count: library().length };
    let rows = null;
    try { rows = await HF.cloud.getPublishedProblems(50); } catch (e) { rows = null; }
    if (!Array.isArray(rows)) return { ok: false, count: library().length };
    const out = [];
    for (const row of rows) {
      try {
        const p = await decode(row.payload);
        // La fila manda en título/objetivo/dificultad: es lo validado.
        p.id = row.id; p.title = row.title || p.title;
        p.author = row.author_kind || p.author;
        p.objective = row.objective || p.objective;
        p.difficulty = row.difficulty || p.difficulty;
        p.remote = true; p.votesDown = row.votes_down || 0;
        if (!validate(p) && p.difficulty &&
            p.difficulty.solveRate > 0 && p.difficulty.solveRate < 1) out.push(p);
      } catch (e) { /* fila corrupta: fuera, no rompe el pool */ }
    }
    out.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (HF.store) HF.store.set('problem_library', out.slice(0, 50));
    return { ok: true, count: out.length };
  }
  // Pool completo del reto diario: base IA + biblioteca publicada +
  // candidatos locales, sin duplicar ids (la biblioteca manda sobre el
  // candidato local del mismo problema ya publicado).
  function pool() {
    const seen = new Set(), out = [];
    for (const p of (HF.problemBase || []).concat(library(), candidates())) {
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id); out.push(p);
    }
    return out;
  }
  // Voto de descarte desde el reto diario. Con RPC: voto en servidor y
  // fuera de la caché local. Sin RPC (aún sin aplicar): descarte local
  // para que no le vuelva a salir a este jugador, dicho tal cual.
  async function voteDown(p) {
    const id = p && p.id;
    if (!id) return { ok: false, msg: 'Problema no válido' };
    let r = null;
    if (HF.cloud && HF.cloud.voteProblemDown) {
      try { r = await HF.cloud.voteProblemDown(id); } catch (e) { r = null; }
    }
    const down = discardedLocal();
    if (down.indexOf(id) < 0) down.push(id);
    if (HF.store) {
      HF.store.set('problem_discarded_local', down.slice(-200));
      const list = HF.store.get('problem_library', []);
      if (Array.isArray(list)) HF.store.set('problem_library', list.filter(x => x.id !== id));
    }
    if (r && r.ok) return { ok: true, votesDown: r.votes_down, status: r.status };
    if (r && r.already) return { ok: true, already: true };
    return { ok: false, local: true, missing: !!(r && r.missing),
      msg: (r && r.msg) || 'Voto no registrado en el servidor; descartado en este dispositivo' };
  }

  /* Publicación en la biblioteca hf_problems, preparada sin romper si
   * la tabla aún no existe o no admite escritura desde el cliente:
   * se intenta vía nube y, si no sale, el problema queda en cola local
   * (problem_publish_queue) para reintentarlo; mientras tanto funciona
   * como candidato local y por enlace. */
  function publishQueue() {
    if (!HF.store) return [];
    const list = HF.store.get('problem_publish_queue', []);
    return Array.isArray(list) ? list : [];
  }
  async function publish(p) {
    const err = validate(p);
    if (err) return { ok: false, queued: false, msg: err };
    let code = '';
    try { code = await encode(p); } catch (e) { /* sin código no se publica */ }
    if (code && HF.cloud && HF.cloud.publishProblem) {
      try {
        const r = await HF.cloud.publishProblem(p, code);
        if (r && r.ok) {
          if (HF.store) HF.store.set('problem_publish_queue',
            publishQueue().filter(x => x.id !== p.id));
          return { ok: true, queued: false };
        }
      } catch (e) { /* cae a la cola */ }
    }
    if (HF.store) {
      const queue = publishQueue().filter(x => x.id !== p.id);
      queue.unshift(p);
      HF.store.set('problem_publish_queue', queue.slice(0, 30));
    }
    return { ok: false, queued: true };
  }

  // Reintenta la cola de publicación (p. ej. al arrancar, cuando la
  // RPC ya exista). Lo que siga sin salir queda en cola, sin ruido.
  async function flushPublishQueue() {
    const queue = publishQueue();
    let done = 0;
    for (const p of queue) {
      const r = await publish(p);
      if (r && r.ok) done++;
    }
    return { ok: true, published: done, pending: publishQueue().length };
  }

  // Modal de marcado desde la partida: sugerencias del sistema, el
  // jugador elige tipo y ajusta límite y título; al confirmar, la IA
  // mide y dice el veredicto antes de meterlo en el pool.
  function mark(g) {
    if (!g || g.over) return HF.toast('La partida ya terminó');
    if (g.online) return HF.toast('En partida en línea no se puede marcar un problema');
    const suggestions = suggestObjectives(g);
    if (!suggestions.length) return HF.toast('Esta posición no da para un problema');
    const rows = suggestions.map((s, i) =>
      `<label style="display:block;padding:8px;border:1px solid var(--line,#334);border-radius:8px;margin-top:6px;cursor:pointer">
        <input type="radio" name="probObj" value="${i}"${i === 0 ? ' checked' : ''}>
        <b>${HF.esc(objectiveText(s.objective))}</b>
        <div class="dim small">${HF.esc(s.reason)}</div></label>`).join('');
    HF.modal(`<h3>♟️ Marcar como problema</h3>
      <div class="dim small">Guarda esta posición con un objetivo. Quien lo abra juega la misma situación contra la IA; el objetivo se enuncia, la solución no se dice. Al guardar, la IA lo mide jugándolo: si es trivial o imposible no entra en el reto diario, pero podrás compartirlo por enlace.</div>
      ${rows}
      <div class="row" style="margin-top:10px;gap:6px;align-items:center">
        <label class="small">Límite (turnos)</label>
        <input id="probLimit" type="number" min="1" max="30" value="${suggestions[0].objective.limit}" style="width:72px">
      </div>
      <label class="small" style="display:block;margin-top:8px">Título</label>
      <input id="probTitle" maxlength="48" placeholder="Nombre del problema" style="width:100%">
      <div class="row" style="margin-top:10px"><button id="probOk" class="pri grow">Guardar y medir</button><button id="probCancel">Cancelar</button></div>`, m => {
      const limitInput = m.querySelector('#probLimit');
      m.querySelectorAll('input[name=probObj]').forEach(r => {
        r.onchange = () => { limitInput.value = suggestions[+r.value].objective.limit; };
      });
      m.querySelector('#probCancel').onclick = HF.closeModal;
      m.querySelector('#probOk').onclick = async () => {
        const chosen = suggestions[+(m.querySelector('input[name=probObj]:checked') || {}).value || 0];
        const objective = Object.assign({}, chosen.objective,
          { limit: Math.max(1, Math.min(30, +limitInput.value || chosen.objective.limit)) });
        const title = (m.querySelector('#probTitle').value || '').trim() || 'Problema de ' + (g.f[0].name || 'la partida');
        let problem;
        try {
          problem = fromGame(g, objective, { title, author: 'humano' });
        } catch (e) { return HF.toast(e.message || 'No se pudo guardar la posición', 3200); }
        HF.modal(`<h3>♟️ ${HF.esc(title)}</h3>
          <div class="dim small">${HF.esc(objectiveText(problem))}</div>
          <p id="probMeasuring">La IA lo está midiendo jugándolo…</p>`, () => {});
        let mres;
        try {
          mres = await measureAsync(problem, 10, (done, total) => {
            const el = document.querySelector('#probMeasuring');
            if (el) el.textContent = 'La IA lo está midiendo jugándolo… ' + done + '/' + total;
          });
        } catch (e) { return HF.toast('No se pudo medir: ' + (e.message || e), 3600); }
        problem.difficulty = { label: mres.label, solveRate: mres.solveRate, trials: mres.trials, medianTurns: mres.medianTurns };
        const inBand = mres.verdict === 'banda';
        const saved = inBand && saveCandidate(problem);
        // Reto de crear (días 1 y 16): si hoy toca y está en banda,
        // cuenta como diario. Publicación preparada: si hf_problems
        // responde se publica; si no, queda en cola local sin romper.
        const created = inBand && HF.recordProblemCreated ? HF.recordProblemCreated(problem) : null;
        if (inBand) publish(problem).catch(() => {});
        const verdict = mres.verdict === 'trivial'
          ? 'La IA lo resuelve siempre (' + mres.solved + '/' + mres.trials + '): es trivial y no entra en el reto diario. Prueba un límite menor u otro objetivo.'
          : mres.verdict === 'imposible'
            ? 'La IA no lo resuelve nunca (' + mres.solved + '/' + mres.trials + '): parece imposible y no entra en el reto diario. Prueba un límite mayor u otro objetivo.'
            : 'Está en banda: la IA lo resuelve el ' + Math.round(mres.solveRate * 100) + '% de las veces (' + mres.label +
              (mres.medianTurns ? ', mediana ' + mres.medianTurns + ' turnos' : '') + ').' +
              (saved ? ' Entra como candidato al pool de tu reto diario.' : ' No se pudo guardar localmente; compártelo por enlace.') +
              (created && created.official ? ' 🏆 Cuenta como reto diario de hoy ' + created.medal + '.' : '');
        HF.modal(`<h3>♟️ ${HF.esc(title)}</h3>
          <div class="dim small">${HF.esc(objectiveText(problem))} · ${HF.esc(difficultyText(problem))}</div>
          <p>${HF.esc(verdict)}</p>
          <div class="dim small">Puedes compartirlo por enlace igualmente: quien lo abra juega la misma posición.</div>
          <div class="row" style="margin-top:10px"><button id="probShare" class="pri grow">Compartir</button><button id="probPlay" class="grow">Jugarlo</button><button id="probClose">Cerrar</button></div>`, mm => {
          mm.querySelector('#probShare').onclick = () => share(problem);
          mm.querySelector('#probPlay').onclick = () => { HF.closeModal(); play(problem); };
          mm.querySelector('#probClose').onclick = HF.closeModal;
        });
      };
    });
  }

  HF.problems = {
    validate, objectiveText, difficultyText, makeGame, fromGame,
    encode, decode, play, openCode, share, shareUrls,
    suggestObjectives, measure, measureAsync, candidates, saveCandidate, mark,
    publish, publishQueue, flushPublishQueue, library, refreshLibrary, pool, voteDown,
    base: () => HF.problemBase || [],
    current: () => current
  };

})(window);
