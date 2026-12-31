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
 * es hf_problems (supabase/hf_problems.sql), aún sin aplicar.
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
  function makeGame(p) {
    const err = validate(p);
    if (err) throw new Error(err);
    const payload = JSON.parse(JSON.stringify(p.position));
    payload.setup.goal = {
      type: 'problem', kind: p.objective.kind, cell: p.objective.cell,
      limit: p.objective.limit, minGold: p.objective.minGold,
      minTerritory: p.objective.minTerritory, startTurn: 9999 // se fija al llegar a la posición; antes no se evalúa
    };
    payload.setup.meta = { problem: true, problemId: p.id || null, name: p.title || 'Problema' };
    const g = HF.replayStart(payload);
    let errors = 0;
    for (const t of payload.log) { try { HF.replayApply(g, t); } catch (e) { errors++; } }
    if (errors) throw new Error('La posición no se reconstruye (' + errors + ' errores)');
    g.mode = 'problem';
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

  // Partida viva -> problema (creación por jugadores, siguiente paso; el
  // formato ya lo sostiene). La posición es el estado actual exacto.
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

  function play(p) {
    try {
      HF.startGame(makeGame(p));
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
    const p = (g && g._problem) || current;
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
    const p = (g && g._problem) || current;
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

  HF.problems = {
    validate, objectiveText, difficultyText, makeGame, fromGame,
    encode, decode, play, openCode, share, shareUrls,
    base: () => HF.problemBase || [],
    current: () => current
  };

  // Biblioteca inicial: los problemas base medidos por la IA.
  if (HF.screen) HF.screen('problems', el => {
    const list = HF.problems.base().slice().sort((a, b) => (b.difficulty.solveRate || 0) - (a.difficulty.solveRate || 0));
    el.innerHTML = `<div class="screen">
      <div class="hub-header"><button id="backHub">←</button><h1>Problemas</h1><span></span></div>
      <div class="dim small" style="text-align:center;padding:0 12px">Posiciones guardadas con objetivo y límite de turnos, contra la IA. La dificultad está medida: la IA los juega y solo quedan los que resuelve a veces.</div>
      <div style="padding:10px;display:grid;gap:8px;max-width:640px;margin:0 auto;width:100%">
        ${list.map((p, i) => `<button class="card" data-p="${i}" style="text-align:left">
          <b>♟️ ${HF.esc(p.title)}</b>
          <div class="small">${HF.esc(objectiveText(p))}</div>
          <div class="dim small">${HF.esc(difficultyText(p))}${p.difficulty && p.difficulty.medianTurns ? ' · mediana ' + p.difficulty.medianTurns + ' turnos' : ''} · autor: ${p.author === 'ia' ? 'IA' : HF.esc(p.authorName || 'jugador')}</div>
        </button>`).join('') || '<div class="dim" style="text-align:center">Aún no hay problemas base.</div>'}
        <div class="card">
          <b>Abrir un problema compartido</b>
          <textarea id="probCode" placeholder="Pega el enlace o el código" style="min-height:52px;margin-top:6px"></textarea>
          <button id="probOpen" class="pri" style="width:100%;margin-top:6px">Jugar</button>
        </div>
      </div></div>`;
    el.querySelector('#backHub').onclick = () => HF.go('hub');
    el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => play(list[+b.dataset.p]));
    el.querySelector('#probOpen').onclick = async () => {
      const code = el.querySelector('#probCode').value.trim();
      if (!code) return HF.toast('Pega un enlace o código');
      try { await openCode(code); } catch (e) { HF.toast(e.message || 'Problema no válido', 3200); }
    };
  });
})(window);
