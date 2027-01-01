/* FEDERATI · Sistema de aprendizaje de la IA (ai-learning) - v4
   Analiza partidas terminadas (replays) y genera tácticas probabilísticas
   para mejorar la toma de decisiones de la IA en:

   - Reclutamiento (qué unidades, cuántas, cuándo)
   - Construcción (qué edificios, dónde, cuándo)
   - Banca (préstamos, cambio de recursos)
   - Veteranía (fusión de unidades, gestión de experiencia)
   - Doctrinas (qué combinaciones funcionan mejor)
   - Expansión (cuándo y dónde expandir territorio)

   Modelo secuencial v4:
   - La unidad de aprendizaje es la ACCIÓN dentro de una SECUENCIA de hasta
     3 acciones del mismo turno/facción.
   - El estado incluye la fase de partida (early/mid/late) y, desde la Fase 3,
     el perfil espacial del mapa (tamaño, riqueza, densidades, agua,
     conectividad, distancia entre capitales y facciones).
   - Las acciones se aprenden en dos formas:
       · concreta: coordenadas exactas (para el mismo mapa/estado);
       · abstracta: tipo de unidad + tipo de objetivo (para generalizar entre
         mapas: "mover infantería a trigo neutral", "construir camino", ...).
   - Se guardan niveles exacto, grueso+mapa, grueso, fase+mapa, fase, mapa y
     global. Así el sesgo funciona aunque haya pocos datos exactos.
   - Fase 2: cada acción recibe además un crédito intermedio (ventaja) por el
     cambio de valor de la posición: territorio, ejército, edificios, ingresos,
     bajas, suministro y amenaza a la capital. El resultado final (victoria o
     derrota) es sólo un ajuste pequeño, no la única señal.
   - Fase 3: el perfil del mapa condiciona el sesgo aprendido y alimenta un
     objetivo dinámico de tamaño de ejército y expansión.

   Cada partida terminada sirve de entrenamiento automático.
*/
(function (G) {
  'use strict';
  const HF = G.HF, B = HF.B, T = HF.T;

  const PATTERNS_KEY = 'ai_patterns_v4';
  const MODEL = 'seq3-map-v4';
  const MIN_SAMPLES = 4;
  const WINDOW = 3;
  const MAX_PATTERNS = 24000;

  /* Fase 2 · asignación de crédito intermedio */
  const CREDIT_HORIZON = 4;          // turnos hacia delante para valorar una acción
  const CREDIT_OUTCOME_WEIGHT = 0.10; // peso del resultado final (victoria/derrota)
  const CREDIT_BLEND = 0.75;         // peso mínimo del crédito frente a wins/losses
  const CREDIT_IMMEDIATE = 0.55;     // peso del delta inmediato de la acción
  const CREDIT_FUTURE = 0.45;        // peso del delta a CREDIT_HORIZON turnos

  const emptyStore = () => ({ v: 4, model: MODEL, updated: 0, patterns: {}, meta: {} });

  /* =====================================================================
     0. Utilidades internas
     ===================================================================== */
  const grid = g => g._grid || (g._grid = HF.makeGrid(g.R));
  const seasonOf = g => (HF.season ? HF.season(g) : 0);

  // El paquete entrenado puede pesar cientos de kB. Se parsea una sola vez y
  // se reutiliza durante toda la partida: getBias se llama cientos de veces
  // por turno y no puede releer localStorage cada vez.
  let cache = null;

  const loadPatterns = () => {
    if (cache) return cache;
    try {
      const raw = HF.store.get(PATTERNS_KEY, null);
      if (raw && typeof raw === 'object' && raw.v === 4 && raw.model === MODEL) {
        cache = raw;
        return raw;
      }
    } catch (e) { /* ignorar */ }
    cache = emptyStore();
    return cache;
  };

  const patternWeight = p => Math.max(
    (p.wins || 0) + (p.losses || 0),
    p.samples || 0
  );

  const savePatterns = (store) => {
    try {
      const keys = Object.keys(store.patterns || {});
      if (keys.length > MAX_PATTERNS) {
        keys.sort((a, b) => {
          const sa = patternWeight(store.patterns[a]), sb = patternWeight(store.patterns[b]);
          if (sa !== sb) return sb - sa;
          return (store.patterns[b].updatedAt || 0) - (store.patterns[a].updatedAt || 0);
        });
        for (let k = MAX_PATTERNS; k < keys.length; k++) delete store.patterns[keys[k]];
      }
      store.updated = Date.now();
      cache = store;
      if (!HF.store.set(PATTERNS_KEY, store)) throw new Error('localStorage lleno');
      return true;
    } catch (e) {
      try {
        const keys = Object.keys(store.patterns || {});
        const half = Math.max(1, Math.floor(keys.length / 2));
        keys.sort((a, b) => {
          const sa = patternWeight(store.patterns[a]), sb = patternWeight(store.patterns[b]);
          if (sa !== sb) return sb - sa;
          return (store.patterns[b].updatedAt || 0) - (store.patterns[a].updatedAt || 0);
        });
        const keep = {};
        for (let i = 0; i < half; i++) keep[keys[i]] = store.patterns[keys[i]];
        store.patterns = keep;
        store.updated = Date.now();
        cache = store;
        return HF.store.set(PATTERNS_KEY, store);
      } catch (e2) { return false; }
    }
  };

  /* =====================================================================
     1. Huellas de estado y acción
     ===================================================================== */

  const turnPhase = g => {
    const t = g.turn || 1;
    if (t <= 10) return 'early';   // Turnos 1-10: apertura, expansión inicial
    if (t <= 30) return 'mid';     // Turnos 11-30: medio juego, consolidación
    return 'late';                 // Turnos 31+: fin de juego, victoria definitiva
  };

  // Firma de fase sin mapa, usada como respaldo cuando el perfil del mapa aún
  // no tiene muestras suficientes. La firma pública añade el perfil espacial.
  const phaseBase = g => 'PH' + turnPhase(g) + '|S' + seasonOf(g);
  const phaseSig = (g, seat) => phaseBase(g) + '|' + mapTag(g, seat);

  const factionSig = (g, f) => {
    const me = f.id;
    const parts = [];
    parts.push('T' + Math.min(50, g.turn));
    parts.push('P' + turnPhase(g));
    parts.push('S' + seasonOf(g));
    parts.push('G' + Math.floor(Math.max(0, f.gold || 0) / 15));
    parts.push('F' + Math.floor(Math.max(0, f.food || 0) / 15));
    parts.push('W' + Math.floor(Math.max(0, f.wood || 0) / 15));
    const inc = f.income || { food: 0, gold: 0, wood: 0 };
    parts.push('nG' + Math.sign(inc.gold || 0));
    parts.push('nF' + Math.sign(inc.food || 0));
    parts.push('nW' + Math.sign(inc.wood || 0));
    const counts = {};
    for (const c of g.cells) {
      if (c && c.u && c.u.owner === me) {
        const k = c.u.type + c.u.tier;
        counts[k] = (counts[k] || 0) + 1;
      }
    }
    const typeOrder = ['INF1', 'INF2', 'INF3', 'ARC1', 'ARC2', 'ARC3',
      'CAB1', 'CAB2', 'CAB3', 'SIE1', 'SIE2', 'SIE3', 'ENG1', 'BAR1'];
    parts.push('U' + typeOrder.map(t => (counts[t] || 0)).join(','));
    let camps = 0, towns = 0, cities = 0, bastions = 0, roads = 0;
    for (const c of g.cells) {
      if (c && c.o === me) {
        if (c.b === B.CAMPAMENTO) camps++;
        else if (c.b === B.PUEBLO) towns++;
        else if (c.b === B.CIUDAD) cities++;
        else if (c.b === B.BASTION) bastions++;
        else if (c.b === B.CAMINO) roads++;
      }
    }
    parts.push('E' + camps + ',' + towns + ',' + cities + ',' + bastions + ',' + roads);
    let myCells = 0;
    let capThreat = 0;
    for (const c of g.cells) {
      if (c && c.o === me) myCells++;
      if (c && c.cap && c.o === me && c.b === B.CIUDAD) {
        const gr = grid(g);
        for (const nb of gr.nb[c.i]) {
          const n = g.cells[nb];
          if (n && n.u && n.u.owner !== me && n.u.owner >= 0) capThreat = 1;
        }
      }
    }
    parts.push('X' + Math.floor(myCells / 15));
    parts.push('K' + capThreat);
    parts.push('L' + (f.loan ? 1 : 0));
    const tags = (f.tags || []).slice(0, 3).sort().join(',');
    parts.push('D' + tags);
    parts.push('def' + (f.deficit ? 1 : 0));
    return parts.join('|');
  };

  const bucket = (v, cuts) => {
    v = Math.max(0, v || 0);
    let i = 0;
    while (i < cuts.length && v >= cuts[i]) i++;
    return i;
  };

  /* =====================================================================
     1a. Perfil espacial del mapa (Fase 3)
     ---------------------------------------------------------------------
     El perfil se calcula una vez por partida y asiento, y se cachea en el
     propio estado. No contiene reglas por mapa: sólo rasgos normalizados y
     agrupados en buckets (tamaño, riqueza, densidades, agua, conectividad,
     distancia entre capitales y número de facciones). Esos buckets viajan en
     las firmas de aprendizaje y alimentan el objetivo dinámico de ejército y
     expansión de js/ai.js.
     ===================================================================== */

  const MAP_DEFAULT = Object.freeze({
    ok: false, R: 0, total: 0, land: 0, sea: 0,
    water: 0, waterBucket: 1,
    wheat: 0, gold: 0, wood: 0, resources: 0,
    rich: 0, richBucket: 1,
    wheatDensity: 0, goldDensity: 0, woodDensity: 0,
    wheatBucket: 1, goldBucket: 1, woodBucket: 1,
    sizeBucket: 1, capDist: 0, capDistRatio: 0, capBucket: 1,
    connectivity: 0, connBucket: 1,
    factions: 2, factionBucket: 0,
    near: 0, nearWheat: 0, nearGold: 0, nearWood: 0,
    tag: 'MAP:?'
  });

  const mapCache = g => {
    if (!g._aiMapCache || typeof g._aiMapCache !== 'object') {
      g._aiMapCache = { base: null, seats: Object.create(null), caps: null };
    }
    return g._aiMapCache;
  };

  // Rasgos que dependen sólo del mapa, no del asiento.
  const mapBase = g => {
    const cache = mapCache(g);
    if (cache.base) return cache.base;
    const cells = g.cells || [];
    let total = 0, sea = 0, wheat = 0, gold = 0, wood = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c) continue;
      total++;
      if (c.t === T.MAR) { sea++; continue; }
      if (c.res === HF.RES.TRIGO) wheat++;
      else if (c.res === HF.RES.ORO) gold++;
      else if (c.res === HF.RES.MADERA) wood++;
    }
    const land = Math.max(0, total - sea);
    const R = g.R || (total ? Math.round(Math.sqrt(total / 3)) : 0);
    const resources = wheat + gold + wood;
    const base = {
      R, total, land, sea,
      water: total ? sea / total : 0,
      wheat, gold, wood, resources,
      rich: land ? resources / land : 0,
      wheatDensity: land ? wheat / land : 0,
      goldDensity: land ? gold / land : 0,
      woodDensity: land ? wood / land : 0
    };
    // Tamaño por radio: pequeño R<=10, mediano R<=16, grande R>16.
    base.sizeBucket = R <= 10 ? 0 : R <= 16 ? 1 : 2;
    // Agua: normal / costero / archipiélago.
    base.waterBucket = bucket(base.water * 100, [26, 45]);
    // Riqueza total y mezcla de recursos, en porcentaje del terreno.
    base.richBucket = bucket(base.rich * 100, [30, 36, 42]);
    base.wheatBucket = bucket(base.wheatDensity * 100, [13, 18, 23]);
    base.goldBucket = bucket(base.goldDensity * 100, [6, 10, 14]);
    base.woodBucket = bucket(base.woodDensity * 100, [7, 9, 11]);
    cache.base = base;
    return base;
  };

  // Perfil completo del asiento: añade capital, distancia al rival más cercano,
  // conectividad terrestre desde la capital y recursos próximos.
  const mapProfile = (g, seat) => {
    if (!g || !g.cells || !g.cells.length) return MAP_DEFAULT;
    const sid = seat == null ? (g.cur || 0) : (seat | 0);
    const cache = mapCache(g);
    if (cache.seats[sid]) return cache.seats[sid];
    const base = mapBase(g);

    // Las capitales se fijan en la primera consulta para que un cambio de
    // propietario posterior no altere el perfil ya cacheado.
    if (!cache.caps) {
      const caps = [];
      for (const c of g.cells) {
        if (c && c.cap && c.o >= 0 && c.b === B.CIUDAD) caps[c.o] = c.i;
      }
      cache.caps = caps;
    }
    const caps = cache.caps;
    let cap = caps[sid];
    if (cap == null) {
      for (const c of g.cells) if (c && c.o === sid && c.b === B.CIUDAD) { cap = c.i; break; }
    }
    if (cap == null) {
      for (const c of g.cells) if (c && c.o === sid) { cap = c.i; break; }
    }
    const capCell = cap != null ? g.cells[cap] : null;

    let capDist = 0;
    if (capCell) {
      let best = Infinity;
      for (let k = 0; k < caps.length; k++) {
        if (k === sid || caps[k] == null) continue;
        const other = g.cells[caps[k]];
        if (!other) continue;
        const d = HF.hexDist(capCell, other);
        if (d < best) best = d;
      }
      if (best !== Infinity) capDist = best;
    }

    // Conectividad: fracción del terreno alcanzable desde la capital sin
    // cruzar mar ni montaña. Un archipiélago baja mucho; una llanura no.
    let reach = 0;
    if (capCell && typeof HF.nbs === 'function') {
      const seen = new Set([cap]);
      const q = [cap];
      while (q.length) {
        const x = q.pop();
        reach++;
        for (const y of HF.nbs(g, x)) {
          if (seen.has(y)) continue;
          const n = g.cells[y];
          if (!n || n.t === T.MAR || n.t === T.MONTANA) continue;
          seen.add(y); q.push(y);
        }
      }
    }
    const connectivity = base.land ? Math.min(1, reach / base.land) : 0;

    let nearWheat = 0, nearGold = 0, nearWood = 0;
    if (capCell) {
      for (const c of g.cells) {
        if (!c || c.t === T.MAR) continue;
        if (HF.hexDist(capCell, c) > 3) continue;
        if (c.res === HF.RES.TRIGO) nearWheat++;
        else if (c.res === HF.RES.ORO) nearGold++;
        else if (c.res === HF.RES.MADERA) nearWood++;
      }
    }

    const factions = (g.f && g.f.length) || 2;
    const capDistRatio = base.R ? capDist / base.R : 0;
    const capBucket = bucket(capDistRatio, [0.9, 1.12, 1.3]);
    const connBucket = bucket(connectivity, [0.45, 0.75, 0.92]);
    const factionBucket = Math.min(3, Math.max(0, factions - 2));
    const p = Object.assign({}, base, {
      ok: true,
      capDist, capDistRatio, capBucket,
      connectivity, connBucket,
      factions, factionBucket,
      near: nearWheat + nearGold + nearWood,
      nearWheat, nearGold, nearWood,
      tag: 'MAP:' + base.sizeBucket + '|' + base.richBucket + '|' +
        base.wheatBucket + '|' + base.goldBucket + '|' + base.woodBucket + '|' +
        base.waterBucket + '|' + capBucket + '|' + connBucket + '|' + factionBucket
    });
    cache.seats[sid] = p;
    return p;
  };

  const mapTag = (g, seat) => mapProfile(g, seat).tag;

  // Huella deliberadamente gruesa: agrupa partidas/mapas parecidos para que
  // los patrones abstractos tengan suficientes muestras.
  const coarseBase = (g, f) => {
    const me = f.id;
    const t = g.turn || 1;
    const tb = t <= 5 ? '1-5' : t <= 10 ? '6-10' : t <= 20 ? '11-20' : t <= 30 ? '21-30' : '31+';
    let units = 0, cells = 0, towns = 0, cities = 0, bastions = 0, capThreat = 0;
    for (const c of g.cells) {
      if (!c) continue;
      if (c.u && c.u.owner === me) units++;
      if (c.o === me) {
        cells++;
        if (c.b === B.PUEBLO) towns++;
        else if (c.b === B.CIUDAD) cities++;
        else if (c.b === B.BASTION) bastions++;
        if (c.cap && c.b === B.CIUDAD) {
          const gr = grid(g);
          for (const nb of gr.nb[c.i]) {
            const n = g.cells[nb];
            if (n && n.u && n.u.owner !== me && n.u.owner >= 0) capThreat = 1;
          }
        }
      }
    }
    return 'TB' + tb + '|S' + seasonOf(g) +
      '|g' + bucket(f.gold, [20, 60, 120, 250]) +
      '|f' + bucket(f.food, [20, 60, 120, 250]) +
      '|w' + bucket(f.wood, [15, 40, 90, 180]) +
      '|u' + bucket(units, [1, 3, 6, 12]) +
      '|x' + bucket(cells, [4, 8, 16, 30]) +
      '|e' + bucket(towns + cities, [1, 2, 4]) +
      '|b' + bucket(bastions, [1, 2, 3]) +
      '|k' + capThreat +
      '|d' + (f.deficit ? 1 : 0) +
      '|l' + (f.loan ? 1 : 0);
  };

  // Firma gruesa pública: estado + perfil del mapa. El estado sin mapa queda
  // como respaldo para mapas nuevos o con pocas muestras.
  const coarseSig = (g, f) => coarseBase(g, f) + '|' + mapTag(g, f.id);

  // Las firmas se recalculan al cambiar de turno o al ejecutarse una acción,
  // no por cada candidato que puntúa la IA. Sin esta caché, un turno con
  // cientos de movimientos posibles recorre el mapa varias veces por candidato.
  let sigCache = null;
  const sigsFor = (g, f) => {
    const key = (g.startedAt || 0) + ':' + (g.seed || 0) + ':' + (g.turn || 0) + ':' + f.id + ':' +
      (g._aiActionSeq || 0);
    if (sigCache && sigCache.key === key) return sigCache;
    const profile = mapProfile(g, f.id);
    sigCache = {
      key,
      full: factionSig(g, f),
      coarse: coarseSig(g, f),
      coarseBase: coarseBase(g, f),
      ph: phaseSig(g, f.id),
      phBase: phaseBase(g),
      map: profile.tag,
      profile
    };
    return sigCache;
  };

  const bname = b => ({
    1: 'tree', 2: 'road', 3: 'camp', 4: 'town', 5: 'city', 6: 'bastion'
  }[b] || (b ? 'b' + b : 'none'));

  const tname = t => ({
    0: 'plains', 1: 'hills', 2: 'mount', 3: 'river', 4: 'sea'
  }[t] || ('t' + t));

  const resname = r => (
    r === HF.RES.TRIGO ? 'wheat' :
      r === HF.RES.ORO ? 'gold' :
        r === HF.RES.MADERA ? 'wood' : (r ? 'res' + r : null)
  );

  const unitTag = u => (u ? String(u.type || '?') + (u.tier || 1) : '?');

  const targetTag = (g, fIdx, to) => {
    const t = g.cells[to];
    if (!t) return 'void';
    if (t.u) {
      if (t.u.owner === fIdx) return 'ownunit:' + unitTag(t.u);
      if (t.u.owner >= 0) return 'enemy:' + unitTag(t.u);
    }
    const r = resname(t.res);
    const b = t.b ? bname(t.b) : null;
    const ter = tname(t.t);
    const base = b || ter;
    if (t.o === fIdx) return 'own:' + base + (r ? '+' + r : '');
    if (t.o === -1) return 'neutral:' + base + (r ? '+' + r : '');
    return 'enemy:' + base + (r ? '+' + r : '');
  };

  const actionSig = (kind, from, to, extra1, extra2) => {
    const p = [kind];
    if (from != null) p.push('f' + from);
    if (to != null) p.push('t' + to);
    if (extra1 != null) p.push('x1' + extra1);
    if (extra2 != null) p.push('x2' + extra2);
    return p.join(':');
  };

  const kindNames = {
    1: 'move', 2: 'build', 3: 'recruit', 4: 'end',
    5: 'loan', 9: 'cargo', 10: 'bank', 14: 'diplomacy'
  };

  // Convierte una entrada del replayLog en una firma concreta + metadatos.
  const normalizeAction = entry => {
    const kind = entry[0];
    if (kind === 4) return { end: true };
    // Diplomacia [14,…]: se aplica al reconstruir (mueve tesorerías), pero
    // no es una acción del espacio de la IA aprendida (la decide
    // diplomacy_ai por reglas y la firma del mercado ni siquiera es del
    // asiento en curso): sin muestra, para no enseñar patrones k14 basura.
    if (kind === 14) return { end: false, skip: true, concreteKind: 14, kindName: 'diplomacy' };
    const kindName = kindNames[kind] || ('k' + kind);
    let from = null, to = null, extra1 = null, extra2 = null, actKind = null;
    if (kind === 1) {
      from = entry[1]; to = entry[2];
      actKind = entry[3] || 'move';
      extra1 = actKind !== 'move' ? actKind : null;
    } else if (kind === 2) {
      from = entry[1]; to = entry[2]; extra1 = entry[3];
    } else if (kind === 3) {
      from = entry[1]; to = entry[2]; extra1 = entry[3];
      extra2 = entry[4] != null && entry[4] > 1 ? entry[4] : null;
    } else if (kind === 5) {
      from = entry[1];
    } else if (kind === 9) {
      from = entry[1]; to = entry[2]; extra1 = entry[3]; extra2 = entry[4];
    } else if (kind === 10) {
      from = entry[1]; to = entry[2]; extra1 = entry[3];
    }
    return {
      end: false, concreteKind: kind, kindName, from, to, extra1, extra2, actKind,
      aSig: actionSig(kindName, from, to, extra1, extra2)
    };
  };

  // Firma abstracta a partir de una acción normalizada (aprendizaje).
  const abstractAction = (g, fIdx, act) => {
    if (!act || act.end) return null;
    const k = act.concreteKind;
    if (k === 1) {
      const ut = unitTag(g.cells[act.from] && g.cells[act.from].u);
      const tt = targetTag(g, fIdx, act.to);
      const ak = act.actKind || 'move';
      if (ak === 'move') return 'mv:' + ut + ':' + tt;
      if (ak === 'atk') return 'atk:' + ut + ':' + tt;
      if (ak === 'shoot') return 'shoot:' + ut + ':' + tt;
      if (ak === 'siege') return 'siege:' + ut + ':' + tt;
      if (ak === 'chop') return 'chop:' + ut + ':' + tt;
      if (ak === 'fuse') return 'fuse:' + ut + ':' + tt;
      if (ak === 'board') return 'board:' + ut;
      if (ak === 'raid') return 'raid:' + ut + ':' + tt;
      return 'act:' + ak + ':' + ut + ':' + tt;
    }
    if (k === 2) {
      const t = g.cells[act.to];
      return 'bld:' + bname(act.from) + ':' + (t ? tname(t.t) : '?');
    }
    if (k === 3) return 'rec:' + String(act.from || '?') + (act.extra2 || 1);
    if (k === 5) return 'loan';
    if (k === 9) return 'cargo:' + (resname(act.extra1) || '?');
    if (k === 10) return 'bank:' + (resname(act.from) || '?');
    return act.kindName + ':' + (act.from != null ? act.from : '?');
  };

  // Firma abstracta a partir de los argumentos que usa la IA en vivo.
  const abstractFromArgs = (g, fIdx, kindName, from, to, extra1, extra2) => {
    if (kindName === 'move') {
      const ut = unitTag(g.cells[from] && g.cells[from].u);
      const tt = targetTag(g, fIdx, to);
      const ak = extra1 || 'move';
      if (ak === 'move') return 'mv:' + ut + ':' + tt;
      if (ak === 'atk') return 'atk:' + ut + ':' + tt;
      if (ak === 'shoot') return 'shoot:' + ut + ':' + tt;
      if (ak === 'siege') return 'siege:' + ut + ':' + tt;
      if (ak === 'chop') return 'chop:' + ut + ':' + tt;
      if (ak === 'fuse') return 'fuse:' + ut + ':' + tt;
      if (ak === 'board') return 'board:' + ut;
      if (ak === 'raid') return 'raid:' + ut + ':' + tt;
      return 'act:' + ak + ':' + ut + ':' + tt;
    }
    if (kindName === 'build') {
      const t = g.cells[to];
      return 'bld:' + bname(from) + ':' + (t ? tname(t.t) : '?');
    }
    if (kindName === 'recruit') return 'rec:' + String(from || '?') + (extra2 || 1);
    if (kindName === 'loan') return 'loan';
    if (kindName === 'cargo') return 'cargo:' + (resname(extra1) || '?');
    if (kindName === 'bank') return 'bank:' + (resname(from) || '?');
    return null;
  };

  /* =====================================================================
     1b. Valor de posición y crédito intermedio (Fase 2)
     ===================================================================== */

  // Métricas objetivas por facción. Se calculan en una sola pasada por el mapa
  // y se usan para medir qué cambia una acción, sin esperar al resultado final.
  const metricsAll = g => {
    const n = g.f ? g.f.length : 0;
    const out = [];
    for (let s = 0; s < n; s++) {
      out.push({
        alive: !!(g.f[s] && g.f[s].alive),
        cells: 0, units: 0, tiers: 0,
        towns: 0, cities: 0, bastions: 0, camps: 0, roads: 0,
        unsupplied: 0, capThreat: 0,
        gold: 0, food: 0, wood: 0, income: 0,
        deficit: false, loanDebt: 0, value: 0
      });
    }
    const gr = grid(g);
    for (const c of g.cells) {
      if (!c) continue;
      if (c.u && out[c.u.owner]) {
        const m = out[c.u.owner];
        m.units++;
        m.tiers += Math.max(0, (c.u.tier || 1) - 1);
        if (c.u.cargo) {
          m.units++;
          m.tiers += Math.max(0, (c.u.cargo.tier || 1) - 1);
        }
      }
      if (c.o < 0 || !out[c.o]) continue;
      const m = out[c.o];
      m.cells++;
      if (c.sup === 0) m.unsupplied++;
      if (c.b === B.PUEBLO) m.towns++;
      else if (c.b === B.CIUDAD) m.cities++;
      else if (c.b === B.BASTION) m.bastions++;
      else if (c.b === B.CAMPAMENTO) m.camps++;
      else if (c.b === B.CAMINO) m.roads++;
      if (c.cap && c.b === B.CIUDAD) {
        for (const nb of gr.nb[c.i]) {
          const nc = g.cells[nb];
          if (nc && nc.u && nc.u.owner !== c.o && nc.u.owner >= 0) { m.capThreat++; break; }
        }
      }
    }
    for (let s = 0; s < n; s++) {
      const f = g.f[s], m = out[s];
      if (!f) continue;
      m.gold = Math.max(0, f.gold || 0);
      m.food = Math.max(0, f.food || 0);
      m.wood = Math.max(0, f.wood || 0);
      let inc = { gold: 0, food: 0, wood: 0 };
      if (HF.income) {
        try { inc = HF.income(g, f, null) || inc; } catch (e) { /* economía aún no lista */ }
      }
      m.income = (inc.gold || 0) + (inc.food || 0) + (inc.wood || 0);
      m.deficit = !!f.deficit;
      m.loanDebt = f.loan && f.loan.turns > 0
        ? Math.min(4, ((f.loan.perTurn || 0) * (f.loan.turns || 0)) * 0.03)
        : 0;
      // Territorio, ejército y asentamientos pesan más que el oro guardado:
      // acumular recursos no es un fin en sí mismo.
      m.value =
        m.cells * 1.0 +
        m.units * 1.5 +
        m.tiers * 0.35 +
        m.towns * 2.5 +
        m.cities * 5.0 +
        m.bastions * 4.0 +
        m.camps * 0.6 +
        m.roads * 0.25 +
        m.gold * 0.02 +
        m.food * 0.025 +
        m.wood * 0.02 +
        m.income * 0.4 -
        m.unsupplied * 0.8 -
        m.capThreat * 2.0 -
        (m.deficit ? 1.5 : 0) -
        m.loanDebt;
    }
    return out;
  };

  // Valor relativo: lo propio menos la media de los rivales vivos. Así una
  // baja enemiga también cuenta como buena aunque no se gane territorio.
  const relativeValueFrom = (ms, seat) => {
    const own = ms[seat] ? ms[seat].value : 0;
    let sum = 0, n = 0;
    for (let s = 0; s < ms.length; s++) {
      if (s === seat) continue;
      if (ms[s] && ms[s].alive) { sum += ms[s].value; n++; }
    }
    return own - (n ? 0.5 * (sum / n) : 0);
  };

  const relativeValue = (g, seat) => relativeValueFrom(metricsAll(g), seat);

  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

  // Convierte una tasa [0,1] en sesgo [0.6, 1.8] con 0.5 => 1.0. Antes el
  // punto neutro caía en 1.2 y cualquier patrón con muestras subía la acción.
  const rateToBias = rate => (
    rate <= 0.5 ? 0.6 + rate * 0.8 : 1.0 + (rate - 0.5) * 1.6
  );

  // Tasa efectiva de un patrón: usa crédito intermedio cuando hay muestras
  // suficientes y cae a wins/losses si el paquete es antiguo o aún es escaso.
  const effectiveRate = (wins, losses, credit, samples, min) => {
    const total = wins + losses;
    const n = samples || 0;
    let rateWin = null;
    if (total >= min) rateWin = (wins + 1) / (total + 2);
    if (n >= min && n > 0) {
      // Media de crédito suavizada: 0 => 0.5, +1 => casi 1, -1 => casi 0.
      const avg = credit / (n + 2);
      const rateCredit = clamp01((avg + 1) / 2);
      if (rateWin == null) return rateCredit;
      const w = Math.max(CREDIT_BLEND, n / (n + 4));
      return rateWin * (1 - w) + rateCredit * w;
    }
    return rateWin;
  };

  // Crédito intermedio bruto de una acción: cuánto mejora el valor relativo de
  // la facción en el instante y en los siguientes CREDIT_HORIZON turnos.
  const creditForSample = (samples, s, i) => {
    // Última observación de la misma facción dentro de la ventana de crédito.
    let future = s.vAfter;
    for (let j = samples.length - 1; j > i; j--) {
      if (samples[j].fIdx !== s.fIdx) continue;
      if (samples[j].turn > s.turn + CREDIT_HORIZON) continue;
      future = samples[j].vAfter;
      break;
    }
    const immediate = s.vAfter - s.vBefore;
    const horizon = future - s.vBefore;
    const scale = Math.max(5, Math.abs(s.vBefore) * 0.08);
    return CREDIT_IMMEDIATE * Math.tanh(immediate / scale) +
      CREDIT_FUTURE * Math.tanh(horizon / (scale * 1.5));
  };

  // Convierte los créditos brutos en ventajas: se resta la media de la misma
  // facción y fase. Así una acción sólo destaca si es mejor que lo que esa
  // facción suele conseguir, no por jugar en una partida ganada o por ser
  // "constructiva" en términos absolutos.
  const creditAdvantages = (samples, credits, winnerSeat, loserSeat) => {
    const byPhase = {}, bySeat = {};
    const add = (map, key, v) => {
      const g = map[key] || (map[key] = { sum: 0, n: 0 });
      g.sum += v; g.n++;
    };
    for (let i = 0; i < samples.length; i++) {
      add(byPhase, samples[i].fIdx + '|' + samples[i].ph, credits[i]);
      add(bySeat, samples[i].fIdx, credits[i]);
    }
    return samples.map((s, i) => {
      const gp = byPhase[s.fIdx + '|' + s.ph];
      const gs = bySeat[s.fIdx];
      const mean = gp && gp.n >= 2 ? gp.sum / gp.n : (gs && gs.n >= 2 ? gs.sum / gs.n : 0);
      const advantage = credits[i] - mean;
      let outcome = 0;
      if (winnerSeat != null && winnerSeat >= 0) outcome = s.fIdx === winnerSeat ? 1 : -1;
      else if (loserSeat != null && loserSeat >= 0) outcome = s.fIdx === loserSeat ? -1 : 0;
      return Math.max(-1, Math.min(1, advantage + CREDIT_OUTCOME_WEIGHT * outcome));
    });
  };

  /* =====================================================================
     2. Registro de patrones desde un replay terminado
     ===================================================================== */

  const applyEntry = (sim, entry) => {
    if (HF.replayApply) return HF.replayApply(sim, entry);
    let r = { ok: true };
    if (entry[0] === 1) r = HF.act(sim, entry[1], entry[2], entry[3] || undefined);
    else if (entry[0] === 2) r = HF.build(sim, entry[1], entry[2]);
    else if (entry[0] === 3) r = HF.recruit(sim, entry[1], entry[2], entry[3], entry[4]);
    else if (entry[0] === 4) HF.replayPhase(sim, entry[1]);
    else if (entry[0] === 5) r = HF.loan(sim, entry[1]);
    else if (entry[0] === 9) r = HF.sendCargo(sim, entry[1], entry[2], entry[3], entry[4]);
    else if (entry[0] === 10) r = HF.bankExchange(sim, entry[3], entry[1], entry[2]);
    else if (entry[0] === 11) r = HF.bankTradeLegacy(sim, entry[1], entry[2], entry[3], entry[4]);
    else if (entry[0] === 12) r = HF.bankTrade(sim, entry[1], entry[2], entry[3], entry[4]);
    else if (entry[0] === 13) r = HF.deleteUnit(sim, entry[1]);
    else if (entry[0] === 14) r = HF.replayDiplomacy ? HF.replayDiplomacy(sim, entry) : { ok: true };
    else if (entry[0] === 15) r = HF.pagarDeuda(sim, entry[1]);
    if (r && !r.ok) throw new Error(r.msg || 'acción no válida');
    return r;
  };

  const makeSim = payload => {
    const sim = HF.replayStart ? HF.replayStart(payload)
      : HF.newGame(Object.assign({}, payload.setup, { isReplay: true }));
    sim.fog = 'NONE';
    sim.fogMap = null;
    sim.noReplay = true;
    if (HF.updateFog) HF.updateFog(sim);
    return sim;
  };

  const payloadFromGame = g => {
    if (HF.replayPayload) return HF.replayPayload(g);
    return {
      setup: {
        mode: g.mode, seed: g.seed, R: g.R, biome: g.biome, fog: g.fog,
        difficulty: g.difficulty, goal: g.goal, meta: g.meta, startRes: g.startRes,
        customCells: g._customCells || null,
        factions: (g.f || []).map(f => ({
          name: f.name, color: f.color, crest: f.crest, human: f.human,
          tags: f.tags, alma_path: f.alma_path, arma_path: f.arma_path,
          victoria_path: f.victoria_path
        }))
      },
      log: (g.replayLog || []).slice()
    };
  };

  const bump = (patterns, key, label, now, credit) => {
    let p = patterns[key];
    const isNew = !p;
    if (!p) p = patterns[key] = { wins: 0, losses: 0, samples: 0, credit: 0, updatedAt: 0, lastSeen: 0 };
    if (label) p[label] = (p[label] || 0) + 1;
    if (typeof credit === 'number' && isFinite(credit)) {
      p.samples = (p.samples || 0) + 1;
      p.credit = Math.round(((p.credit || 0) + credit) * 10000) / 10000;
    }
    p.updatedAt = now;
    p.lastSeen = now;
    return isNew;
  };

  const processPayload = (payload, opts) => {
    opts = opts || {};
    if (!payload || !payload.setup || !Array.isArray(payload.log)) {
      return { actions: 0, processed: 0, added: 0, replayed: 0, credited: 0, avgCredit: 0, winnerSeat: null };
    }
    let sim;
    try { sim = makeSim(payload); } catch (e) {
      return { actions: 0, processed: 0, added: 0, replayed: 0, credited: 0, avgCredit: 0, winnerSeat: null, error: e.message };
    }
    const patterns = opts.patterns || {};
    const samples = [];
    let recentC = [], recentA = [];
    let actions = 0, replayed = 0, lastError = null;
    let metrics = metricsAll(sim);

    for (const entry of payload.log) {
      if (!Array.isArray(entry)) continue;
      const fIdx = sim.cur;
      const f = sim.f && sim.f[fIdx];
      if (!f) break;
      const act = normalizeAction(entry);
      let sample = null;
      if (!act.end && !act.skip) {
        actions++;
        const abs = abstractAction(sim, fIdx, act);
        const profile = mapProfile(sim, fIdx);
        sample = {
          full: factionSig(sim, f),
          coarse: coarseSig(sim, f),
          coarseBase: coarseBase(sim, f),
          ph: phaseSig(sim, fIdx),
          phBase: phaseBase(sim),
          map: profile.tag,
          histC: recentC.length ? recentC.join('→') : '∅',
          histA: recentA.length ? recentA.join('→') : '∅',
          concrete: act.aSig,
          abstract: abs,
          fIdx,
          turn: sim.turn || 1,
          vBefore: relativeValueFrom(metrics, fIdx),
          vAfter: 0
        };
      }
      try {
        applyEntry(sim, entry);
        replayed++;
      } catch (e) {
        lastError = e.message || String(e);
        break;
      }
      metrics = metricsAll(sim);
      // Sólo se aprende de acciones que el motor reprodujo con éxito.
      if (sample) {
        sample.vAfter = relativeValueFrom(metrics, fIdx);
        samples.push(sample);
        recentC.push(act.aSig);
        if (recentC.length > WINDOW) recentC.shift();
        if (sample.abstract) {
          recentA.push(sample.abstract);
          if (recentA.length > WINDOW) recentA.shift();
        }
      }
      if (act.end) { recentC = []; recentA = []; }
    }

    let winnerSeat = opts.winnerSeat;
    if (winnerSeat === undefined) {
      winnerSeat = null;
      if (sim.over) {
        if (sim.over.winner != null) winnerSeat = sim.over.winner;
        else if (sim.over.won === true) winnerSeat = 0;
      }
    }
    const loserSeat = opts.loserSeat != null ? opts.loserSeat : null;
    const now = Date.now();
    let processed = 0, added = 0, credited = 0, creditSum = 0;
    const rawCredits = samples.map((s, i) => creditForSample(samples, s, i));
    const credits = creditAdvantages(samples, rawCredits, winnerSeat, loserSeat);

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      let label = null;
      if (winnerSeat != null && winnerSeat >= 0) label = s.fIdx === winnerSeat ? 'wins' : 'losses';
      else if (loserSeat != null && loserSeat >= 0) label = s.fIdx === loserSeat ? 'losses' : null;
      const credit = credits[i];
      credited++;
      creditSum += credit;

      // Nivel 1: estado completo + secuencia concreta + acción concreta.
      if (bump(patterns, s.full + '||' + s.histC + '||' + s.concrete, label, now, credit)) added++;
      if (s.abstract) {
        // Nivel 2: estado grueso + mapa + secuencia abstracta + acción abstracta.
        if (bump(patterns, s.coarse + '||' + s.histA + '||' + s.abstract, label, now, credit)) added++;
        // Nivel 3: estado grueso + mapa + acción abstracta (sin secuencia).
        if (bump(patterns, s.coarse + '||*||' + s.abstract, label, now, credit)) added++;
        // Nivel 4: fase + mapa + acción abstracta.
        if (bump(patterns, s.ph + '||*||' + s.abstract, label, now, credit)) added++;
        // Nivel 5: perfil del mapa + acción abstracta (agregado por clase).
        if (bump(patterns, s.map + '||*||' + s.abstract, label, now, credit)) added++;
        // Nivel 6: estado grueso sin mapa (respaldo para mapas nuevos).
        if (bump(patterns, s.coarseBase + '||*||' + s.abstract, label, now, credit)) added++;
        // Nivel 7: fase sin mapa (respaldo para mapas nuevos).
        if (bump(patterns, s.phBase + '||*||' + s.abstract, label, now, credit)) added++;
        // Nivel 8: acción abstracta global.
        if (bump(patterns, 'GLOBAL||*||' + s.abstract, label, now, credit)) added++;
      }
      processed++;
    }

    if (opts.save) {
      const store = opts.store || loadPatterns();
      store.patterns = patterns;
      store.v = 4;
      store.model = MODEL;
      store.meta = Object.assign({}, store.meta, {
        model: MODEL,
        lastLearn: now,
        totalActions: (store.meta && store.meta.totalActions ? store.meta.totalActions : 0) + actions
      });
      savePatterns(store);
    }

    return {
      actions, processed, added, replayed, winnerSeat, error: lastError,
      credited, avgCredit: credited ? creditSum / credited : 0
    };
  };

  HF.aiLearn = {
    enabled: true,
    MODEL: MODEL,
    CREDIT_HORIZON: CREDIT_HORIZON,

    learnFromGame: function (g) {
      if (!this.enabled || !g || !g.replayLog || !g.replayLog.length) return null;
      const won = g.over
        ? (g.over.winner != null ? g.over.winner : (g.over.won === true ? 0 : null))
        : null;
      if (won == null) return null;
      const store = loadPatterns();
      const r = processPayload(payloadFromGame(g), {
        patterns: store.patterns,
        winnerSeat: won,
        save: true,
        store
      });
      store.meta = Object.assign({}, store.meta, { lastGame: Date.now() });
      savePatterns(store);
      return r;
    },

    // API de entrenamiento por lotes (Node): no guarda en localStorage.
    learnFromPayload: function (payload, opts) {
      return processPayload(payload, opts);
    },

    getBias: function (g, f, kindName, from, to, extra1, extra2) {
      if (!this.enabled) return 1.0;
      const store = loadPatterns();
      const patterns = store.patterns || {};
      const sg = sigsFor(g, f);
      const full = sg.full;
      const coarse = sg.coarse;
      const ph = sg.ph;
      const concrete = actionSig(kindName, from, to, extra1, extra2);
      const abstract = abstractFromArgs(g, f.id, kindName, from, to, extra1, extra2);
      const histC = (g._recentActions || []).join('→') || '∅';
      const histA = (g._recentActionsAbs || []).join('→') || '∅';

      const levels = [
        { key: full + '||' + histC + '||' + concrete, w: 1.00, min: 3 },
        { key: coarse + '||' + histA + '||' + abstract, w: 0.92, min: 4 },
        { key: coarse + '||*||' + abstract, w: 0.75, min: 6 },
        { key: ph + '||*||' + abstract, w: 0.58, min: 8 },
        { key: sg.map + '||*||' + abstract, w: 0.46, min: 10 },
        { key: sg.coarseBase + '||*||' + abstract, w: 0.34, min: 8 },
        { key: sg.phBase + '||*||' + abstract, w: 0.24, min: 12 },
        { key: 'GLOBAL||*||' + abstract, w: 0.15, min: 20 }
      ];
      for (const lv of levels) {
        if (!lv.key || lv.key.indexOf('null') >= 0) continue;
        const p = patterns[lv.key];
        if (!p) continue;
        const rate = effectiveRate(p.wins || 0, p.losses || 0, p.credit || 0, p.samples || 0, lv.min);
        if (rate == null) continue;
        return (1 + (rateToBias(rate) - 1) * lv.w) * weightFactor(featureFor(g, kindName, extra1));
      }
      return weightFactor(featureFor(g, kindName, extra1));
    },

    getRecommendations: function (g, f, kindFilter, limit) {
      if (limit == null) limit = 5;
      const store = loadPatterns();
      const patterns = store.patterns || {};
      const sg = sigsFor(g, f);
      const prefixes = [sg.full + '||', sg.coarse + '||', sg.coarseBase + '||'];
      const results = [];
      for (const key in patterns) {
        if (key.indexOf('||*||') >= 0) continue;    // agregados
        if (key.indexOf('GLOBAL||') === 0) continue;
        if (!prefixes.some(p => key.indexOf(p) === 0)) continue;
        const rest = key.slice(key.lastIndexOf('||') + 2);
        const action = rest;
        const p = patterns[key];
        if (patternWeight(p) < MIN_SAMPLES) continue;
        if (kindFilter && action.indexOf(kindFilter + ':') !== 0) continue;
        const rate = effectiveRate(p.wins || 0, p.losses || 0, p.credit || 0, p.samples || 0, MIN_SAMPLES);
        if (rate == null) continue;
        const parts = key.split('||');
        const history = parts.length >= 3 ? parts[parts.length - 2] : '∅';
        const n = p.samples || 0;
        results.push({
          action, history,
          wins: p.wins || 0, losses: p.losses || 0,
          credit: p.credit || 0, samples: n,
          creditAvg: n ? (p.credit || 0) / n : 0,
          rate, total: (p.wins || 0) + (p.losses || 0)
        });
      }
      results.sort((a, b) => b.rate - a.rate || b.samples - a.samples);
      return results.slice(0, limit);
    },

    stats: function () {
      const store = loadPatterns();
      const patterns = store.patterns || {};
      let total = 0, wins = 0, losses = 0, exact = 0, sequences = 0, mapPatterns = 0;
      let creditPatterns = 0, creditSamples = 0, creditSum = 0;
      for (const k in patterns) {
        const p = patterns[k];
        total += (p.wins || 0) + (p.losses || 0);
        wins += p.wins || 0;
        losses += p.losses || 0;
        const n = p.samples || 0;
        if (n > 0) { creditPatterns++; creditSamples += n; creditSum += p.credit || 0; }
        if (k.indexOf('MAP:') === 0 && k.indexOf('||*||') > 0) mapPatterns++;
        if (k.indexOf('||*||') < 0 && k.indexOf('GLOBAL||') !== 0) {
          sequences++;
          if (k.indexOf('TB') !== 0 && k.indexOf('PH') !== 0 && k.indexOf('MAP:') !== 0) exact++;
        }
      }
      return {
        model: store.model,
        patterns: Object.keys(patterns).length,
        exactPatterns: exact,
        sequencePatterns: sequences,
        mapPatterns,
        totalSamples: total,
        winRate: total ? (wins / total) : 0,
        creditPatterns,
        creditSamples,
        avgCredit: creditSamples ? (creditSum / creditSamples) : 0,
        updated: store.updated,
        meta: store.meta || {}
      };
    },

    actionRate: function (patterns, coarse, ph, actionPrefix, sigs) {
      const sg = sigs || sigCache;
      const coarseBaseKey = sg ? sg.coarseBase : coarse;
      const phBaseKey = sg ? sg.phBase : ph;
      const levels = [
        { pfx: coarse + '||*||' + actionPrefix, w: 1.00, min: 4 },
        { pfx: ph + '||*||' + actionPrefix, w: 0.70, min: 8 },
        { pfx: (sg ? sg.map : 'MAP:?') + '||*||' + actionPrefix, w: 0.55, min: 10 },
        { pfx: coarseBaseKey + '||*||' + actionPrefix, w: 0.40, min: 8 },
        { pfx: phBaseKey + '||*||' + actionPrefix, w: 0.28, min: 12 },
        { pfx: 'GLOBAL||*||' + actionPrefix, w: 0.16, min: 20 }
      ];
      for (const lv of levels) {
        let total = 0, wins = 0, credit = 0, samples = 0;
        for (const key in patterns) {
          if (key.indexOf(lv.pfx) !== 0) continue;
          const p = patterns[key];
          total += (p.wins || 0) + (p.losses || 0);
          wins += p.wins || 0;
          credit += p.credit || 0;
          samples += p.samples || 0;
        }
        const rate = effectiveRate(wins, total - wins, credit, samples, lv.min);
        if (rate == null) continue;
        return 1 + (rateToBias(rate) - 1) * lv.w;
      }
      return 1.0;
    },

    getRecruitBias: function (g, f) {
      if (!this.enabled) return 1.0;
      const store = loadPatterns();
      const sg = sigsFor(g, f);
      return this.actionRate(store.patterns || {}, sg.coarse, sg.ph, 'rec:', sg) * weightFactor('recruit');
    },

    getBuildBias: function (g, f, buildingType) {
      if (!this.enabled) return 1.0;
      const store = loadPatterns();
      const map = {
        ARBOL: 'tree', CAMINO: 'road', CAMPAMENTO: 'camp',
        PUEBLO: 'town', CIUDAD: 'city', BASTION: 'bastion'
      };
      const name = typeof buildingType === 'number' ? bname(buildingType) : map[buildingType];
      if (!name) return 1.0;
      const sg = sigsFor(g, f);
      return this.actionRate(store.patterns || {}, sg.coarse, sg.ph, 'bld:' + name + ':', sg) * weightFactor(name === 'city' ? 'buildCity' : 'buildTown');
    },

    getLoanBias: function (g, f) {
      if (!this.enabled) return 1.0;
      const store = loadPatterns();
      const sg = sigsFor(g, f);
      return this.actionRate(store.patterns || {}, sg.coarse, sg.ph, 'loan', sg) * weightFactor('loan');
    },

    // Pesos de política (ai_weights.json): carga manual para pruebas/Node.
    setWeights: function (data) { return setWeights(data); },
    weights: function () { return policyWeights ? Object.assign({}, policyWeights) : null; },
    weightFactor: function (feature) { return weightFactor(feature); },

    importPatterns: function (data) {
      if (!data || data.v !== 4 || data.model !== MODEL || !data.patterns) return false;
      // La caché en memoria manda aunque localStorage esté lleno o bloqueado.
      cache = data;
      try { HF.store.set(PATTERNS_KEY, data); } catch (e) { /* sin persistencia */ }
      return true;
    }
  };

  /* =====================================================================
     2b. Pesos de política entrenados (ai_weights.json)
     ---------------------------------------------------------------------
     tools/train-loop.mjs entrena una política lineal (auto-juego + partidas
     humanas) y escribe ai_weights.json tras superar la puerta de calidad.
     Hasta ahora el juego no lo cargaba: entrenar no cambiaba al rival.
     Aquí se carga y sesga las decisiones: cada peso se compara con su
     valor de partida (champion0 del train-loop) y la desviación se
     convierte en un factor multiplicativo acotado [0.5, 2]. Si el archivo
     falta o está corrupto, factor 1: la IA usa sus reglas base.
     ===================================================================== */
  const WEIGHT_DEFAULTS = {
    attackCity: 100, attackUnit: 60, expand: 30, advance: 20, garrison: 50,
    recruit: 25, buildTown: 35, buildCity: 45, fuse: 5, retreat: -10,
    endTurn: 0, bankSellWood: 40, bankSellFood: 30, bankBuyWood: 20,
    bankBuyFood: 15, loan: 25, chop: 35, earlyExpand: 20, lateAttack: 20,
    earlyEconomy: 15
  };
  let policyWeights = null;

  const setWeights = data => {
    const w = data && typeof data === 'object'
      ? (data.weights && typeof data.weights === 'object' ? data.weights : data)
      : null;
    if (!w) return false;
    const clean = {};
    for (const k in WEIGHT_DEFAULTS) {
      if (typeof w[k] === 'number' && isFinite(w[k])) clean[k] = w[k];
    }
    if (!Object.keys(clean).length) return false;
    policyWeights = clean;
    return true;
  };

  // Factor para un rasgo: 1 si no hay pesos o el peso es el de partida.
  const weightFactor = feature => {
    if (!policyWeights || policyWeights[feature] == null) return 1.0;
    const dev = (policyWeights[feature] - (WEIGHT_DEFAULTS[feature] || 0)) / 100;
    return Math.max(0.5, Math.min(2.0, 1 + dev));
  };

  // Qué rasgo de la política corresponde a la acción que puntúa la IA.
  const featureFor = (g, kindName, extra1) => {
    const turn = (g && g.turn) || 1;
    if (kindName === 'recruit') return 'recruit';
    if (kindName === 'loan') return 'loan';
    if (kindName === 'bank') return 'bankBuyWood';
    if (kindName === 'build') return 'buildTown';
    if (kindName === 'move') {
      if (extra1 === 'atk' || extra1 === 'shoot' || extra1 === 'siege' || extra1 === 'raid') {
        return turn > 15 ? 'lateAttack' : 'attackUnit';
      }
      if (extra1 === 'chop') return 'chop';
      if (extra1 === 'fuse') return 'fuse';
      return turn <= 10 ? 'earlyExpand' : 'expand';
    }
    return null;
  };

  const loadWeights = () => {
    try {
      if (typeof G.fetch !== 'function' || typeof G.location === 'undefined') return;
      G.fetch('ai_weights.json', { cache: 'no-store' })
        .then(r => (r && r.ok ? r.json() : null))
        .then(data => { if (data) setWeights(data); })
        .catch(() => { /* sin pesos: reglas base */ });
    } catch (e) { /* nunca romper el arranque */ }
  };
  loadWeights();

  /* =====================================================================
     3. Carga del paquete entrenado (ai_patterns_v4.json)
     ===================================================================== */
  const loadBundled = () => {
    try {
      if (typeof G.fetch !== 'function' || typeof G.location === 'undefined') return;
      const existing = HF.store.get(PATTERNS_KEY, null);
      if (existing && existing.v === 4 && existing.model === MODEL &&
        existing.patterns && Object.keys(existing.patterns).length) return;
      G.fetch('ai_patterns_v4.json', { cache: 'no-store' })
        .then(r => (r && r.ok ? r.json() : null))
        .then(data => { if (data) HF.aiLearn.importPatterns(data); })
        .catch(() => { /* sin paquete: la IA usa sus reglas base */ });
    } catch (e) { /* nunca romper el arranque */ }
  };
  loadBundled();

  /* =====================================================================
     4. Integración automática al terminar una partida
     ===================================================================== */
  const origCheckEnd = HF.checkEnd;
  if (typeof origCheckEnd === 'function') {
    HF.checkEnd = function (g) {
      const r = origCheckEnd(g);
      // Una sola vez por partida. Se difiere al siguiente tick para que la
      // acción que cerró la partida ya esté dentro de replayLog (el motor la
      // registra después de checkEnd).
      if (g.over && g.replayLog && g.replayLog.length && !g.isReplay && !g._aiLearned) {
        g._aiLearned = true;
        const run = () => {
          try { HF.aiLearn.learnFromGame(g); } catch (e) {
            console.warn('[ai-learning] learnFromGame falló:', e);
          }
        };
        if (typeof G.setTimeout === 'function') G.setTimeout(run, 0);
        else run();
      }
      return r;
    };
  }

  /* =====================================================================
     5. Exponer para consola (solo desarrollo)
     ===================================================================== */
  G.aiLearnStats = () => HF.aiLearn.stats();
  G.aiLearnRecommend = (g, f) => HF.aiLearn.getRecommendations(g, f);
  G.aiLearnBias = (g, f, kind, from, to, e1, e2) => HF.aiLearn.getBias(g, f, kind, from, to, e1, e2);

  // Firmas canónicas compartidas con engine.js y ai.js.
  HF.aiActionSig = actionSig;
  HF.aiAbstractAction = abstractFromArgs;
  HF.aiCoarseSig = coarseSig;
  HF.aiCoarseBase = coarseBase;
  HF.aiPhaseSig = phaseSig;
  HF.aiPhaseBase = phaseBase;
  HF.aiMapProfile = mapProfile;
  HF.aiMapBase = mapBase;
  HF.aiMapTag = mapTag;
  HF.aiPositionMetrics = metricsAll;
  HF.aiPositionValue = relativeValue;
  HF.aiLearn.resetCache = function () { cache = null; };

  HF.aiBiasFor = function (g, me, kind, ci, to, extra1, extra2) {
    const f = g.f && g.f[me];
    if (!f) return 1.0;
    return HF.aiLearn.getBias(g, f, kind, ci, to, extra1, extra2);
  };

})(typeof window !== 'undefined' ? window : globalThis);
