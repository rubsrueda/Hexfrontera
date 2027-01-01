(function (G) {
  const HF = G.HF, T = HF.T, B = HF.B;
  if (typeof HF.configInflacion === 'undefined') {
    HF.configInflacion = {
      enabled: true,
      reconversionTurnosBase: 3,
      maxInflacion: 0.75,
      pasoTurno: 0.05,
      umbralSube: 1.25,
      umbralBaja: 1,
      maxDeltaTurno: 0.10,
      logConsolaDev: false,
      pesos: { edificios: 1.0, caminos: 0.5, unidades: 1.0, mantenimiento: 1.0, produccion: 1.0 }
    };
  }
  const SETTLE = { 3: 1, 4: 1, 5: 1, 6: 1 };
  const isSettle = b => !!SETTLE[b];
  HF.isSettle = isSettle;
  const passableT = c => c.t !== T.MAR;
  // f es opcional: la IA y el generador consultan el terreno sin conocer la facción.
  const canStep = (u, c, f) => {
    if (c.fire > 0) return false;                 // PHOSPHORUS_FIRE: la casilla arde y es intransitable
    if (u.type === 'BAR') return isWater(c);
    // CIV_TYPE_THALASSOCRACY: las tropas de tierra se hacen a la mar sin puerto (los ríos ya eran transitables)
    if (c.t === T.MAR) return !!(f && has(f, 'CIV_TYPE_THALASSOCRACY'));
    if (!passableT(c)) return false;
    // DIPLOMACIA: Fronteras selladas por PNA (Pacto Sagrado) son intransitables para enemigos
    if (c.borderControl && c.borderControl.napLocked && f && c.o !== f.id && c.o >= 0) {
      return false;
    }
    // El puente es una mutación permanente del terreno: cualquier unidad de
    // tierra lo cruza como llano, aunque debajo haya río o montaña.
    if (c.br) return true;
    // Solo el Ingeniero cruza ríos y montañas sin camino/puente.
    if (c.t === T.MONTANA) return isRoad(c) || (HF.CFG.mountainUnits || ['ENG']).indexOf(u.type) >= 0;
    if (c.t === T.RIO) return isRoad(c) || u.type === 'ENG';
    return true;
  };
  // camino y todo edificio superior: sin penalización de terreno y transitable por cualquier unidad de tierra
  // Camino y todos los asentamientos civiles/militares son red vial.
  const isRoad = c => !!c && (c.b === B.CAMINO || c.b === B.CAMPAMENTO ||
    c.b === B.PUEBLO || c.b === B.BASTION || c.b === B.CIUDAD);
  const isWater = c => c.t === T.MAR || c.t === T.RIO;
  HF.canStep = canStep;
  // Re-sellar fronteras PNA tras cualquier cambio de dueño de casillas.
  // Sin esto, dos territorios que se tocan DESPUÉS de firmar el PNA quedaban
  // sin napLocked (solo se sellaba al firmar) y canStep dejaba pasar/ataque.
  // aiFault está declarada más abajo (function hoisted en este IIFE).
  const refreshNapLocks = (g, where) => {
    if (!HF.Diplomacy || !HF.Diplomacy.ensureCells) return;
    try { HF.Diplomacy.ensureCells(g); } catch (e) { aiFault(g, where || 'napLocks', e); }
  };
  HF.refreshNapLocks = refreshNapLocks;
  const BUILDABLE_LAND = c => c.t === T.LLANO || c.t === T.COLINA || c.t === T.MONTANA;
  const readyU = u => u.mv > 0 || u.at > 0 || !!(u.cargo && u.cargo.mv > 0);
  HF.ready = readyU;

  HF.hasTag = (f, tag) => f.tags.indexOf(tag) >= 0;
  const has = HF.hasTag;
  // Estaciones globales: 0 primavera, 1 verano, 2 otoño, 3 invierno.
  const SEASONS = ['Primavera', 'Verano', 'Otoño', 'Invierno'];
  const seasonOf = g => Math.floor((g.turn - 1) / (HF.CFG.seasons.length || 6)) % 4;
  HF.season = seasonOf;
  HF.SEASONS = SEASONS;
  HF.seasonName = i => SEASONS[i] || SEASONS[0];
  const chopWood = f => has(f, 'EXTRACTIVE_ENCLAVE') ? HF.CFG.chopWoodEnclave : HF.CFG.chopWood;
  const grid = g => g._grid || (g._grid = HF.makeGrid(g.R));
  HF.nbs = (g, i) => grid(g).nb[i];

  // Cerco táctico: una unidad en campo abierto sin una sola salida queda
  // anulada. Las fortalezas de sillería (Bastión/Ciudad) son inmunes y se
  // resuelven como asedio formal. Se evalúan las 6 direcciones; las que caen
  // fuera del mapa no son una vía de escape.
  HF.isEncircled = function (g, ci) {
    const c = g.cells[ci];
    if (!c || !c.u) return false;
    if (c.b === B.BASTION || c.b === B.CIUDAD) return false;
    const u = c.u, f = g.f[u.owner] || null;
    for (const j of HF.nbs(g, ci)) {
      const n = g.cells[j];
      if (!n) continue;
      // Una unidad enemiga obstruye; la propia o aliada es transitable.
      if (n.u && n.u.owner !== u.owner) continue;
      if (n.fire > 0) continue;
      if (!HF.canStep(u, n, f)) continue;
      return false;                       // al menos una salida libre
    }
    return true;
  };

  const rnd = g => g._rng || (g._rng = HF.rng(g.rs || 1));
  const save_rs = g => { if (g._rng) g.rs = g._rng.get(); };
  HF.rnd = rnd;

  function ev(g, i, txt, kind) { g.events.push({ i, txt, kind: kind || 'info', turn: g.turn }); if (g.events.length > 60) g.events.shift(); }

  // ---------- creación ----------
  // Foto mínima del estado inicial para la repetición. Sin ella, el visor
  // regenera el mapa desde la semilla con el mapgen/config ACTUALES: si el
  // generador cambió desde que se creó la partida (o el cliente llevaba JS
  // cacheado de otra versión), capitales y terreno salen distintos y la
  // repetición se desincroniza desde la primera acción (VEQSV, 29-12-2026:
  // banca registrada en la casilla 194, capital reconstruida en la 213,
  // 232 de 244 acciones imposibles de reconstruir). Con la foto, la
  // repetición arranca del mapa exacto que se jugó.
  HF.replayInitSnapshot = function (g) {
    save_rs(g);
    const cells = [];
    for (const c of g.cells) {
      if (!c) continue;
      if (!c.t && !c.res && !c.b && c.o === -1 && !c.cap && !c.city && !c.u && !c.tomb && !c.br && !c.noCamp) continue;
      const d = { i: c.i };
      if (c.t) d.t = c.t;
      if (c.res) d.res = c.res;
      if (c.b) d.b = c.b;
      d.o = c.o;
      if (c.cap) d.cap = c.cap;
      if (c.city) d.city = c.city;
      if (c.tomb) d.tomb = c.tomb;
      if (c.br) d.br = c.br;
      if (c.noCamp) d.noCamp = c.noCamp;
      if (c.u) d.u = JSON.parse(JSON.stringify(c.u));
      cells.push(d);
    }
    return {
      cells,
      rs: g.rs,
      f: g.f.map(f => ({
        stock: f.stock ? JSON.parse(JSON.stringify(f.stock)) : null,
        gold: f.gold, food: f.food, wood: f.wood
      }))
    };
  };
  // Red de seguridad: si una partida llega a startGame sin foto (camino de
  // creación que no pasó por newGame, estado online sin foto, JS mezclado
  // de dos versiones) y aún no se jugó ninguna acción, la foto se toma
  // ahora, con el mapa inicial todavía intacto. Con acciones ya jugadas
  // no se inventa: devuelve false y la UI avisa al compartir.
  HF.ensureReplayInit = function (g) {
    if (!g || g.isReplay) return false;
    if (g._replayInit) return true;
    if (g.replayLog && g.replayLog.length) return false;
    try { g._replayInit = HF.replayInitSnapshot(g); return true; }
    catch (e) { console.error('[replay] foto inicial', e); return false; }
  };
  HF.newGame = function (o) {
    console.log('newGame - mode:', o.mode, 'fog:', o.fog, 'R:', o.R, 'factions:', o.factions.length);
    const nF = o.factions.length;
    const g = {
      v: 1, mode: o.mode || 'skirmish', seed: o.seed >>> 0, R: o.R, biome: o.biome, fog: o.fog || 'FULL', difficulty: o.difficulty || 'normal',
      aiNoFog: (o.difficulty === 'hard' || o.difficulty === 'brutal'),
      turn: 1, cur: 0, over: null, goal: o.goal || { type: 'conquer' }, meta: o.meta || {}, rs: (o.seed * 7 + 13) >>> 0,
      startedAt: Date.now(),
      f: [], cells: null, fogMap: null, timeline: [], events: [], undo: [],
      caravans: [], tradeBlocked: {}, storms: [],
      replayLog: o.isReplay ? null : [], isReplay: !!o.isReplay, noReplay: !!o.isReplay,
      startRes: o.startRes || HF.CFG.start, _customCells: o.customCells || null,
      stat: { kills: 0, lost: 0, cuts: 0, deserts: 0, isolatedEver: false, built: 0, captured: 0, recruited: 0 },
      // Fase 2: primera partida (tutorial-crisis) y registro económico real
      // (operaciones de banca/préstamos) para el resumen de fin de partida.
      _tutorial: !!o._tutorial, bankOps: []
    };
    let caps;
    const hasCustomUnits = !!(o.customCells && o.customCells.some(d => d && d.u));
    if (o.customCells) {
      const gr = grid(g);
      g.cells = gr.cells.map(c => c ? HF.newCell(c) : null);
      for (const d of o.customCells) {
        const c = g.cells[d.i];
        Object.assign(c, d);
        if (d.u) c.u = Object.assign({}, d.u, { mv: 1, at: 1, tier: Math.max(1, Math.min(4, d.u.tier || 1)) });
      }
      caps = [];
      for (const c of gr.list) { const cc = g.cells[c.i]; if (cc.cap && cc.o >= 0) caps[cc.o] = cc.i; }
    } else {
      const m = HF.generateMap({ R: o.R, seed: o.seed, biome: o.biome, factions: nF });
      g.cells = m.cells; caps = m.caps; g._grid = m.grid;
    }
    g.goalCaps = (caps||[]).map((ci,fi)=> fi>0?ci:null).filter(ci=>ci!=null);
    // Nombres históricos para los asentamientos que ya trae el mapa (las
    // capitales primero). Se evitan repetidos dentro de la misma partida.
    const nameCell = c => {
      if (c && (c.b === B.PUEBLO || c.b === B.CIUDAD) && !c.city) c.city = HF.pickCityName(g);
    };
    for (const ci of (caps || [])) nameCell(g.cells[ci]);
    for (const c of g.cells) nameCell(c);
    const sr = o.startRes || HF.CFG.start;
    o.factions.forEach((fo, k) => {
      const t = { alma_path: fo.alma_path, arma_path: fo.arma_path, victoria_path: fo.victoria_path };
      HF.compileTribe(t);
      g.f.push({
        id: k, name: fo.name, color: fo.color, crest: fo.crest, human: !!fo.human, tags: t.active_rules,
        alma_path: fo.alma_path, arma_path: fo.arma_path, victoria_path: fo.victoria_path,
        gold: sr.gold, food: sr.food, wood: sr.wood, alive: true, grace: 0, wonderTurns: 0, wonderCell: -1,
        starvationsInduced: 0, goodStreak: 0, deficit: false, loan: null
      });
    });
    // Si el mapa ya trae ejércitos, no se generan reclutas iniciales: la batalla empieza tal cual.
    if (!o.customCells || o.giveUnits || !hasCustomUnits) {
      caps.forEach((ci, k) => {
        if (ci == null) return;
        const n = HF.nbs(g, ci).map(j => g.cells[j]).find(c => passableT(c) && !c.u && c.o === k);
        if (n) n.u = { type: 'INF', tier: 1, owner: k, mv: 1, at: 1, xp: 0, vet: { atk: 0, def: 0, mv: 0 } };
      });
    }
    if (o.setup) o.setup(g);
    HF.supply(g);
    HF.initStock(g);
    // DIPLOMACIA: Inicializar estructuras diplomáticas
    if (HF.initDiplomacy) HF.initDiplomacy(g);
    // Inicializar extensiones de diplomacia en facciones
    for (const f of g.f) {
      f.treaties = []; f.treatyHistory = [];
      f.economy = { 
        income: {food:0,gold:0,wood:0,iron:0,population:0}, 
        expenses: {food:0,gold:0,wood:0,iron:0,population:0}, 
        net: {food:0,gold:0,wood:0,iron:0,population:0}, 
        activeLoans: [], loansGiven: [], creditScore: 70, defaultHistory: 0, 
        strategicReserves: {food:0,gold:0,wood:0,iron:0} 
      };
      f.diplomacy = { 
        threatMap: new Map(), preferredTargets: [], securedFlanks: [], 
        tradePartners: [], trustScores: new Map() 
      };
    }
    // Inicializar borderControl y tradeRoutes en celdas
    for (const c of g.cells) if (c) {
      c.borderControl = { owner: c.o, contestedBy: null, napLocked: false };
      c.tradeRoutes = [];
    }
    // Normaliza todo el estado diplomático recién creado (Maps numéricos,
    // arrays, config desde HF.CFG.diplomacy y enlaces facción↔tratado).
    if (HF.Diplomacy) { HF.Diplomacy.ensure(g); HF.Diplomacy.ensureCells(g); }
    HF.updateFog(g);
    HF.recordTimeline(g);
    // El tráfico existe desde el primer turno: los pueblos sin dueño ya tienen
    // sus convoyes en el mapa listos para ser asaltados.
    HF.syncCaravans(g);
    save_rs(g);
    // Foto inicial para que la repetición no dependa de regenerar el mapa.
    if (!o.isReplay) { try { g._replayInit = HF.replayInitSnapshot(g); } catch (e) { g._replayInit = null; } }
    return g;
  };

  // ---------- suministro ----------
  HF.supply = function (g) {
    const cells = g.cells, gr = grid(g), seen = new Set(), infos = [];
    let cuts = 0;
    g._trade = null;   // un cambio de suministro/provincia puede alterar las rutas comerciales
    for (const c0 of gr.list) {
      const c = cells[c0.i];
      if (c.o < 0 || seen.has(c.i)) { if (c.o < 0) { c.sup = 0; c.comp = -1; c.iso = 0; } continue; }
      const comp = [], q = [c.i]; seen.add(c.i);
      while (q.length) {
        const x = q.pop(); comp.push(cells[x]);
        for (const y of gr.nb[x]) if (!seen.has(y) && cells[y].o === c.o) { seen.add(y); q.push(y); }
      }
      // ¿Esta componente ya estaba aislada este turno? Se conserva aunque el
      // campamento automático ya se haya creado, para que el colapso de fin de
      // turno sea consistente si supply() se recalcula varias veces.
      const wasIso = comp.some(x => x.iso === g.turn);
      const wasIsoPending = comp.some(x => x.iso === g.turn - 1);
      const hadSettleBefore = comp.some(x => isSettle(x.b));
      let best = null;
      // una provincia empacada (noCamp) no recibe un campamento gratuito al recalcularse
      if (g.supInit && comp.length >= HF.CFG.isolatedCampMin && !comp.some(x => isSettle(x.b)) && !comp.some(x => x.noCamp)) {
        const inComp = new Set(comp.map(x => x.i));
        let spot = null, sv = -1;
        for (const x of comp) {
          if (x.b > B.ARBOL || x.t === T.RIO || x.t === T.MAR || x.burn > 0 || x.fire > 0) continue;
          const v = gr.nb[x.i].filter(j => inComp.has(j)).length + (x.t === T.MONTANA ? -2 : 0);
          if (v > sv) { sv = v; spot = x; }
        }
        if (spot) {
          spot.b = B.CAMPAMENTO;
          spot.autoCampTurn = g.turn;
          if (c.o === 0) ev(g, spot.i, 'Territorio aislado: nuevo campamento y provincia', 'good');
        }
      }
      const hadRealSettle = comp.some(x => isSettle(x.b) && x.autoCampTurn !== g.turn &&
        !(wasIsoPending && x.autoCampTurn === g.turn - 1));
      const isoNow = !hadSettleBefore || ((wasIso || wasIsoPending) && !hadRealSettle);
      for (const x of comp) if (isSettle(x.b) && (!best || HF.RANK[x.b] > HF.RANK[best.b] || (HF.RANK[x.b] === HF.RANK[best.b] && x.cap && !best.cap))) best = x;
      if (best) for (const x of comp) x.noCamp = 0;   // al integrarse en una provincia, el marcador caduca
      const prevCap = comp.find(x => x.cap && isSettle(x.b));
      if (prevCap && best && HF.RANK[prevCap.b] === HF.RANK[best.b]) best = prevCap;
      const olds = comp.map(x => x.comp);
      for (const x of comp) {
        const was = x.sup;
        x.sup = best ? 1 : 0; x.cap = (x === best) ? 1 : 0; x.comp = comp[0].i;
        x.iso = isoNow ? g.turn : 0;
        if (was === 1 && !x.sup && g.supInit) { cuts++; if (x.o === 0) { g.stat.isolatedEver = true; } }
      }
      infos.push({ o: c.o, id: comp[0].i, olds, sup: !!best, autoCamp: comp.some(x => x.autoCampTurn === g.turn) });
    }
    g.supInit = true;
    if (g.f) for (const f of g.f) if (f.stock) remapStock(f, infos.filter(n => n.o === f.id));
    return cuts;
  };

  // ---------- recursos por provincia ----------
  // al fusionarse o dividirse las provincias, el almacén se reparte según las casillas que aporta cada parte
  function remapStock(f, infos) {
    const ks = ['gold', 'food', 'wood'], out = {};
    // Un campamento automático nace sin tesorería heredada: si el jugador
    // corta una provincia, el nuevo campamento no recibe de golpe el oro y la
    // comida acumulados por la capital. Debe sobrevivir con su propio ingreso.
    const cnt = infos.map(n => { const m = {}; if (n.sup && !n.autoCamp) for (const k of n.olds) if (f.stock[k]) m[k] = (m[k] || 0) + 1; return m; });
    infos.forEach(n => { if (n.sup) out[n.id] = { gold: 0, food: 0, wood: 0 }; });
    const tot = {}; cnt.forEach(m => { for (const k in m) tot[k] = (tot[k] || 0) + m[k]; });
    for (const k in tot) {
      for (const r of ks) {
        let left = f.stock[k][r], bi = -1, bn = 0;
        infos.forEach((n, j) => { const x = cnt[j][k] || 0; if (!x) return; const sh = Math.floor(f.stock[k][r] * x / tot[k]); out[n.id][r] += sh; left -= sh; if (x > bn) { bn = x; bi = j; } });
        if (bi >= 0) out[infos[bi].id][r] += left;
      }
    }
    f.stock = out; syncTotals(f);
  }
  function syncTotals(f) {
    f.gold = 0; f.food = 0; f.wood = 0;
    for (const k in f.stock) { f.gold += f.stock[k].gold; f.food += f.stock[k].food; f.wood += f.stock[k].wood; }
  }
  HF.syncTotals = syncTotals;
  // provincia principal: la del asentamiento de mayor rango
  function mainComp(g, f) {
    let best = null;
    for (const c of g.cells) if (c && c.o === f.id && c.sup && c.cap && (!best || HF.RANK[c.b] > HF.RANK[best.b])) best = c;
    return best ? best.comp : -1;
  }
  function mostProductiveComp(g, f) {
    const main = mainComp(g, f);
    let best = main, score = -Infinity;
    const seen = new Set();
    for (const c of g.cells) {
      if (!c || c.o !== f.id || !c.sup || !c.cap || c.comp == null || seen.has(c.comp)) continue;
      seen.add(c.comp);
      const inc = HF.income(g, f, c.comp);
      const total = (inc.gold || 0) + (inc.food || 0) + (inc.wood || 0);
      if (total > score || (total === score && c.comp === main)) {
        best = c.comp;
        score = total;
      }
    }
    return best;
  }
  HF.initStock = g => {
    for (const f of g.f) {
      if (f.stock) continue;
      f.stock = {}; const m = mainComp(g, f);
      if (m >= 0) f.stock[m] = { gold: f.gold, food: f.food, wood: f.wood };
      syncTotals(f);
      if (m < 0) { f.gold = f.food = f.wood = 0; }
    }
  };
  const stockOf = (f, comp) => f.stock && f.stock[comp];
  // provincia de la que depende cada casilla: la propia si es territorio abastecido, si no la más cercana
  function provMap(g, f) {
    const m = new Int32Array(g.cells.length).fill(-1);
    // Cada casilla propia pertenece a su componente, esté abastecida o no.
    // Así las tropas AISLADAS no drenan la provincia abastecida más cercana:
    // su colapso se resuelve aparte, en settle().
    for (const c of g.cells) if (c && c.o === f.id && c.comp != null) m[c.i] = c.comp;
    // Una unidad propia acampada FUERA del territorio (tumba recuperada en
    // tierra neutral, mapa editado, tropa aliada sobre casilla que aún no es
    // nuestra) también come. Se le asigna la provincia abastecida más cercana:
    // antes el HUD sumaba su mantenimiento pero settle() no lo descontaba de
    // ninguna tesorería, así que nunca se pagaba.
    const strays = [];
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && m[c.i] < 0) strays.push(c);
    if (strays.length) {
      const provs = new Set();
      for (const c of g.cells) if (c && c.o === f.id && c.sup && c.comp != null) provs.add(c.comp);
      if (provs.size) for (const c of strays) {
        let best = -1, bd = Infinity;
        for (const x of g.cells) {
          if (!x || x.o !== f.id || x.comp == null || !provs.has(x.comp)) continue;
          const d = HF.hexDist(c, x);
          if (d < bd || (d === bd && (best < 0 || x.comp < best))) { bd = d; best = x.comp; }
        }
        m[c.i] = best;
      }
    }
    const shipPayer = mostProductiveComp(g, f);
    if (shipPayer >= 0) {
      for (const c of g.cells) if (c && c.u && c.u.owner === f.id && c.u.type === 'BAR') m[c.i] = shipPayer;
    }
    return m;
  }
  HF.provOf = (g, f, c) => (c.o === f.id && c.sup) ? c.comp : provMap(g, f)[c.i];
  HF.provinces = (g, f) => { const s = new Set(); for (const c of g.cells) if (c && c.o === f.id && c.sup) s.add(c.comp); return Array.from(s); };
  HF.stockFor = (g, f, comp) => comp == null || comp < 0 ? { gold: f.gold, food: f.food, wood: f.wood } : (stockOf(f, comp) || { gold: 0, food: 0, wood: 0 });
  const addWood = (g, f, cell, n) => {
    let k = HF.provOf(g, f, cell);
    if (k == null || k < 0) k = mainComp(g, f);   // tala de un árbol aún neutral
    const s = stockOf(f, k);
    if (s) { s.wood += n; syncTotals(f); }
  };

  // ---------- economía ----------
  // mantenimiento por unidad (y su carga, si es un barco); kind = 'up' (comida) o 'upGold'
  const cellUp = (f, c, kind) => { let v = unitUpkeep(f, c.u, kind); if (c.u.cargo) v += unitUpkeep(f, c.u.cargo, kind); return v; };
  // comp (opcional): solo las unidades que dependen de esa provincia
  HF.upkeepOf = (g, f, kind, comp, pm) => {
    let up = 0;
    if (comp != null && !pm) pm = provMap(g, f);
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && (comp == null || pm[c.i] === comp)) up += cellUp(f, c, kind || 'up');
    return up;
  };
  function unitUpkeep(f, u, kind) {
    kind = kind || 'up';
    let v = HF.UNITS[u.type][kind][u.tier - 1] || HF.UNITS[u.type][kind].slice(-1)[0];
    if (u.type === 'CAB') { if (has(f, 'KNIGHTLY_ORDER')) v *= 2; if (kind === 'up' && has(f, 'CIV_TYPE_NOMAD')) v = Math.max(1, v - 1); }
    if ((u.type === 'INF' || u.type === 'ENG') && kind === 'up' && has(f, 'ASCETIC_COMMUNE')) v = Math.max(1, v - 1);
    // Fase 3 (inflación): multiplicador de mantenimiento (redondeo + suelo 1)
    const m = HF.multCoste(f, 'mantenimiento');
    return m === 1 ? v : Math.max(1, HF.redondeoCoste(v * m));
  }
  // Exportado para que la UI (describe) lea de la fuente central (regla 4).
  HF.unitUpkeep = unitUpkeep;
  // Rutas comerciales: pares de asentamientos (PUEBLO/CIUDAD) unidos por una
  // calzada continua (tierra) o por agua (mar). Se eligen las parejas MÁS
  // LEJANAS de cada dominio y se guarda el camino completo para la caravana.
  // Los pueblos SIN DUEÑO forman además un mercado libre: generan convoyes
  // neutrales desde el primer turno, de modo que la guerra al comercio existe
  // aunque nadie haya construido todavía una segunda aldea.
  const NEUTRAL = -1;
  const isTown = c => !!c && (c.b === B.PUEBLO || c.b === B.CIUDAD);
  function tradeEnds(g, f) {
    const out = [];
    for (const c of g.cells) {
      if (!isTown(c)) continue;
      if (c.o === NEUTRAL) { out.push(c); continue; }        // mercado libre
      if (f && c.o === f.id && c.sup) out.push(c);           // socio propio abastecido
    }
    return out;
  }
  // Tierra: las caravanas propias circulan por la red vial (camino y
  // asentamientos). Las neutrales cruzan campo abierto porque nadie les
  // construye calzadas. El mar exige agua y no cruza fuego.
  function tradeWalkable(n, owner, kind) {
    if (!n) return false;
    if (kind === 'sea') {
      if (!isWater(n) || n.fire > 0) return false;
      return owner == null || n.o === owner || n.o === NEUTRAL;
    }
    if (n.fire > 0 || n.burn > 0) return false;
    if (owner == null) return n.t !== T.MAR;
    // Un puente es paso franco para las caravanas: abre la ruta cortada por
    // un río o una cadena montañosa, igual que una calzada.
    return (isRoad(n) || n.br) && (n.o === owner || n.o === NEUTRAL);
  }
  function tradePath(g, s, t, prev, kind) {
    if (kind === 'sea') {
      for (const j of grid(g).nb[t.i]) {
        if (!prev.has(j)) continue;
        const chain = []; let x = j;
        while (x !== undefined && x !== s.i) { chain.push(x); x = prev.get(x); }
        if (x !== s.i) continue;
        return [s.i, ...chain.reverse(), t.i];
      }
      return null;
    }
    if (!prev.has(t.i)) return null;
    const path = []; let x = t.i;
    while (x !== undefined && x !== -1) { path.push(x); x = prev.get(x); }
    return path.reverse();
  }
  function tradePairs(g, f, kind) {
    const gr = grid(g), owner = f ? f.id : null, ends = tradeEnds(g, f), out = [];
    for (const s of ends) {
      const prev = new Map(), q = [];
      if (kind === 'sea') {
        for (const j of gr.nb[s.i]) {
          if (tradeWalkable(g.cells[j], owner, 'sea')) { prev.set(j, s.i); q.push(j); }
        }
      } else { prev.set(s.i, -1); q.push(s.i); }
      for (let h = 0; h < q.length; h++) {
        const x = q[h];
        for (const y of gr.nb[x]) {
          if (prev.has(y) || !tradeWalkable(g.cells[y], owner, kind)) continue;
          prev.set(y, x); q.push(y);
        }
      }
      for (const t of ends) {
        if (t.i <= s.i) continue;
        // El mercado neutral no se duplica como ruta de cada facción, y una
        // ruta de facción siempre toca al menos un asentamiento propio.
        if (!f && (s.o !== NEUTRAL || t.o !== NEUTRAL)) continue;
        if (f && s.o === NEUTRAL && t.o === NEUTRAL) continue;
        const path = tradePath(g, s, t, prev, kind);
        if (path) out.push({ a: s.i, b: t.i, kind, path });
      }
    }
    return out;
  }
  const byLongest = (p, q) => q.path.length - p.path.length || p.a - q.a || p.b - q.b;
  function tradeRoutes(g, f) {
    if (!g._trade) g._trade = {};
    const cached = g._trade[f.id];
    if (cached && cached.turn === g.turn) return cached.routes;
    const maxL = Math.max(0, HF.CFG.commerce.maxRoutes || 3);
    const maxS = Math.max(0, HF.CFG.commerce.maxSeaRoutes || 3);
    const routes = tradePairs(g, f, 'land').sort(byLongest).slice(0, maxL)
      .concat(tradePairs(g, f, 'sea').sort(byLongest).slice(0, maxS));
    g._trade[f.id] = { turn: g.turn, routes };
    return routes;
  }
  HF.tradeRoutes = tradeRoutes;
  // Tráfico de los pueblos sin dueño: convoyes cazables en cualquier partida.
  function neutralRoutes(g) {
    if (!g._trade) g._trade = {};
    const cached = g._trade.neutral;
    if (cached && cached.turn === g.turn) return cached.routes;
    const C = HF.CFG.commerce || {};
    const maxL = Math.max(0, C.neutralRoutes == null ? 2 : C.neutralRoutes);
    const maxS = Math.max(0, C.neutralSeaRoutes == null ? 1 : C.neutralSeaRoutes);
    const routes = tradePairs(g, null, 'land').sort(byLongest).slice(0, maxL)
      .concat(tradePairs(g, null, 'sea').sort(byLongest).slice(0, maxS));
    g._trade.neutral = { turn: g.turn, routes };
    return routes;
  }
  HF.neutralRoutes = neutralRoutes;

  function creditGold(g, cellId, owner, amount) {
    if (!amount) return;
    const c = g.cells[cellId], f = g.f[owner];
    if (!f) return;
    const comp = c && c.comp != null ? c.comp : mainComp(g, f);
    if (f.stock && f.stock[comp]) { f.stock[comp].gold += amount; syncTotals(f); }
    else f.gold = (f.gold || 0) + amount;
    ev(g, cellId, 'Caravana entregada' + cityAt(c) + ': +' + amount + ' oro', 'good');
  }
  // « en Tarraco» (o vacío si la casilla no tiene nombre de ciudad).
  const cityAt = c => (c && c.city) ? ' en ' + c.city : '';
  const RES_ES = { gold: 'oro', food: 'comida', wood: 'madera' };

  // ---------- caravanas físicas ----------
  // Una caravana OCUPA su hexágono: no se puede atravesar, no se apila con
  // otra y hay que asaltarla para quitarla de en medio. Los convoyes neutrales
  // (pueblos sin dueño) son presa libre para cualquiera.
  const blockKey = (owner, r) => owner + ':' + r.kind + ':' + r.a + ':' + r.b;
  function caravanAt(g, cellId) {
    return (g.caravans || []).find(c => !c.dead && c.path[c.pos] === cellId) || null;
  }
  HF.caravanAt = caravanAt;
  HF.caravansAt = (g, cellId) => (g.caravans || []).filter(c => !c.dead && c.path[c.pos] === cellId);
  // ¿La casilla impide el paso de un convoy? Una unidad, otra caravana, fuego
  // o cenizas bloquean el hexágono.
  function caravanBlocked(g, cellId, except) {
    const c = g.cells[cellId];
    if (!c) return true;
    if (c.u) return true;
    if (c.fire > 0 || c.burn > 0) return true;
    return (g.caravans || []).some(k => k !== except && !k.dead && k.path[k.pos] === cellId);
  }
  function firstFreeOnPath(g, car) {
    for (let k = 0; k < car.path.length; k++) if (!caravanBlocked(g, car.path[k], car)) return k;
    return -1;
  }
  // Avanza casilla a casilla: nunca salta por encima de un bloqueo y entrega
  // al llegar a un extremo. El mercado neutral repone su carga.
  function moveCaravan(g, car, speed, f, baseGold) {
    const last = car.path.length - 1;
    let arrived = false;
    for (let k = 0; k < speed && last > 0; k++) {
      let next = car.pos + car.dir;
      if (next > last) { car.dir = -1; next = car.pos - 1; }
      else if (next < 0) { car.dir = 1; next = 1; }
      if (next < 0 || next > last) break;
      if (caravanBlocked(g, car.path[next], car)) break;
      car.pos = next;
      if (car.pos === last || car.pos === 0) { arrived = true; break; }
    }
    if (arrived) {
      const cellId = car.path[car.pos];
      if (f) {
        const amount = Math.max(0, car.gold || 0);
        if (amount) creditGold(g, cellId, f.id, amount);
        car.gold = 0;
      } else car.gold = Math.max(1, baseGold || 4);
      car.dir = car.pos === last ? -1 : 1;
    }
  }
  // Al final de cada ronda: aparecen caravanas para las rutas activas, avanzan
  // y devengan oro; al llegar a un extremo entregan la carga. Es idempotente
  // por turno, así se puede llamar al arrancar, al construir y al cerrar ronda.
  HF.syncCaravans = function (g) {
    if (!g.caravans) g.caravans = [];
    if (!g.tradeBlocked) g.tradeBlocked = {};
    if (g._carTurn === g.turn) return;
    g._carTurn = g.turn;
    const C = HF.CFG.commerce || {};
    const speed = Math.max(1, C.caravanSpeed || 4);
    const nSpeed = Math.max(1, C.neutralSpeed || 3);
    const perTurn = Math.max(1, C.caravanGold || 5);
    const nGold = Math.max(1, C.neutralGold || 4);
    // 1) urcas de carga manuales: navegan y entregan al llegar al puerto.
    //    También ocupan su hexágono: avanzan casilla a casilla y esperan si el
    //    paso está tapado por una unidad u otro convoy.
    for (const car of g.caravans) {
      if (car.kind !== 'cargo' || car.dead) continue;
      const last = car.path.length - 1;
      for (let k = 0; k < speed; k++) {
        const next = (car.pos || 0) + 1;
        if (next > last) break;
        if (caravanBlocked(g, car.path[next], car)) break;
        car.pos = next;
        if (car.pos === last) {
          creditRes(g, car.path[last], car.owner, car.cargo.res, car.cargo.qty);
          car.dead = true;
          break;
        }
      }
    }
    // 2) mercado neutral primero (siempre hay tráfico que cazar) y luego cada
    //    facción viva. Un convoy por ruta; la ruta saqueada queda bloqueada.
    const groups = [{ owner: NEUTRAL, f: null, routes: neutralRoutes(g), speed: nSpeed, gold: nGold }];
    for (const f of g.f) {
      if (!f || f.alive === false) continue;
      groups.push({ owner: f.id, f: f, routes: tradeRoutes(g, f), speed: speed, gold: perTurn });
    }
    for (const grp of groups) {
      const keys = new Set();
      for (const r of grp.routes) {
        const key = blockKey(grp.owner, r);
        keys.add(key);
        let car = g.caravans.find(c => c.owner === grp.owner && c.kind === r.kind && c.a === r.a && c.b === r.b);
        if (!car) {
          if ((g.tradeBlocked[key] || 0) > g.turn) continue;
          car = { key, owner: grp.owner, kind: r.kind, a: r.a, b: r.b, path: r.path.slice(), pos: 0, dir: 1, gold: grp.f ? 0 : grp.gold };
          const p0 = firstFreeOnPath(g, car);
          if (p0 < 0) continue;            // ruta taponada por unidades
          car.pos = p0;
          g.caravans.push(car);
        } else if (car.path.length !== r.path.length || car.path[car.pos] !== r.path[car.pos]) {
          // la red cambió: la caravana reaparece en el primer hueco del recorrido
          car.path = r.path.slice(); car.dir = 1;
          const p0 = firstFreeOnPath(g, car);
          car.pos = p0 < 0 ? 0 : p0;
        }
        car.gold = (car.gold || 0) + grp.gold;
        moveCaravan(g, car, grp.speed, grp.f, nGold);
      }
      for (const car of g.caravans) if (car.owner === grp.owner && car.kind !== 'cargo' && !keys.has(car.key)) car.dead = true;
    }
    g.caravans = g.caravans.filter(c => !c.dead &&
      (c.owner === NEUTRAL || (g.f[c.owner] && g.f[c.owner].alive !== false)));
    for (const k in g.tradeBlocked) if (g.tradeBlocked[k] <= g.turn) delete g.tradeBlocked[k];
  };
  // Asalto: cualquier tropa con ataque disponible se lleva el oro (o la carga)
  // de una unidad comercial enemiga que alcance. La ruta queda bloqueada unas
  // rondas y la caravana desaparece. src: casilla desde la que golpea (la
  // calcula HF.options al ofrecer el asalto; por defecto, la de la unidad).
  // Alcances y puerta costera (INF/ENG cuerpo a cuerpo costero, CAB a 2 o 3
  // con guerra móvil también desde el interior): ver tradeStrikeRange.
  HF.raidCaravan = function (g, from, to, src) {
    const c = g.cells[from], u = c && c.u;
    if (!u || u.owner !== g.cur) return { ok: false, msg: 'No es tu unidad' };
    if (u.at <= 0) return { ok: false, msg: 'Sin ataque disponible' };
    const t = g.cells[to];
    if (!t) return { ok: false, msg: 'Destino no válido' };
    const list = (g.caravans || []).filter(k => !k.dead && k.owner !== u.owner && k.path[k.pos] === to);
    if (!list.length) return { ok: false, msg: 'No hay comercio en esa casilla' };
    // Prioridad: la caravana con más botín.
    list.sort((a, b) => ((b.gold || (b.cargo && b.cargo.qty) || 0) - (a.gold || (a.cargo && a.cargo.qty) || 0)));
    const car = list[0], f = g.f[u.owner];
    const naval = u.type === 'BAR', seaTrade = car.kind !== 'land';
    const origin = src != null && g.cells[src] ? g.cells[src] : c;
    const range = tradeStrikeRange(g, u, origin);
    if (naval && !seaTrade) return { ok: false, msg: 'Un barco no puede asaltar una carreta' };
    // Cuerpo a cuerpo contra una urca (INF/ENG, alcance 1): la casilla de
    // lanzamiento debe tocar agua, o sea solo caen las urcas que navegan
    // pegadas a la costa. Con alcance >1 (CAB/ARC/SIE) no hay puerta costera.
    if (!naval && seaTrade && range <= 1) {
      const isCoastal = HF.nbs(g, origin.i).some(j => {
        const n = g.cells[j];
        return n && isWater(n);
      });
      if (!isCoastal) return { ok: false, msg: 'La infantería no alcanza el mar: hostiga la urca desde la costa con arqueros o asedio' };
    }
    if (t.u && t.u.owner !== u.owner) return { ok: false, msg: 'Una unidad enemiga protege el comercio' };
    if (HF.hexDist(origin, t) > range) return { ok: false, msg: 'El comercio queda fuera de alcance' };
    if (origin !== c && origin.u) return { ok: false, msg: 'La posición de asalto está ocupada' };
    const comp = c.comp != null ? c.comp : mainComp(g, f);
    let loot = 0, res = 'gold';
    if (car.kind === 'cargo') {
      loot = Math.max(0, (car.cargo && car.cargo.qty) || 0);
      res = car.cargo.res;
      if (f.stock && f.stock[comp]) { f.stock[comp][res] += loot; syncTotals(f); }
      else f[res] = (f[res] || 0) + loot;
      ev(g, to, 'Urca capturada: +' + loot + ' ' + (RES_ES[res] || res), 'good');
    } else {
      loot = Math.max(0, car.gold || 0);
      if (f.stock && f.stock[comp]) { f.stock[comp].gold += loot; syncTotals(f); }
      else f.gold = (f.gold || 0) + loot;
      // El mercado neutral no se bloquea: repone convoyes y sigue siendo caza.
      if (car.owner !== NEUTRAL) {
        g.tradeBlocked = g.tradeBlocked || {};
        g.tradeBlocked[blockKey(car.owner, car)] = g.turn + Math.max(0, HF.CFG.commerce.blockTurns || 2);
      }
      const who = car.owner === NEUTRAL ? 'Caravana neutral saqueada'
        : (car.kind === 'sea' ? 'Urca mercante saqueada' : 'Caravana saqueada');
      ev(g, to, who + ': +' + loot + ' oro', 'good');
    }
    g.caravans = g.caravans.filter(k => k !== car);
    // Si el asalto se lanzó desde una casilla alcanzable, la tropa se planta
    // allí: acercarse hasta el convoy forma parte de la misma acción.
    if (origin !== c) { origin.u = u; c.u = null; u.mv = 0; }
    u.at = 0;
    g._trade = null;
    return { ok: true, kind: 'raid', loot, res: res, movedTo: origin.i, owner: car.owner };
  };

  // ---------- carga manual entre puertos ----------
  // Puerto: asentamiento propio con suministro y al menos una casilla de agua
  // adyacente. El stock es por provincia (f.stock[comp]).
  // Un campamento costero también es puerto: es el destino natural del
  // abastecimiento de una colonia incomunicada por tierra.
  HF.isPort = function (g, c) {
    if (!c || !c.sup) return false;
    if (c.b !== B.PUEBLO && c.b !== B.CIUDAD && c.b !== B.CAMPAMENTO) return false;
    return grid(g).nb[c.i].some(j => isWater(g.cells[j]));
  };
  HF.ports = function (g, f) {
    const out = [];
    for (const c of g.cells) if (c && c.o === f.id && HF.isPort(g, c)) out.push(c);
    return out;
  };
  // Camino marítimo entre dos puertos concretos (null si no hay conexión).
  HF.seaPath = function (g, f, aId, bId) {
    const gr = grid(g), a = g.cells[aId], b = g.cells[bId];
    if (!a || !b) return null;
    const owner = f && f.id != null ? f.id : f;
    const prev = new Map(), q = [];
    for (const j of gr.nb[aId]) {
      if (tradeWalkable(g.cells[j], owner, 'sea')) { prev.set(j, aId); q.push(j); }
    }
    for (let h = 0; h < q.length; h++) {
      const x = q[h];
      for (const y of gr.nb[x]) {
        if (prev.has(y) || !tradeWalkable(g.cells[y], owner, 'sea')) continue;
        prev.set(y, x); q.push(y);
      }
    }
    return tradePath(g, a, b, prev, 'sea');
  };
  // ¿Dos casillas están comunicadas por tierra dentro del mismo territorio?
  // Si lo están, no tiene sentido fletar una urca: el jugador debe usar la red
  // vial. Se recorre el territorio propio por tierra (sin cruzar mar).
  HF.landLinked = function (g, owner, aId, bId) {
    if (aId === bId) return true;
    const seen = new Set([aId]), q = [aId];
    while (q.length) {
      const x = q.pop();
      for (const y of HF.nbs(g, x)) {
        if (seen.has(y)) continue;
        const n = g.cells[y];
        if (!n || n.o !== owner || n.t === T.MAR) continue;
        if (y === bId) return true;
        seen.add(y); q.push(y);
      }
    }
    return false;
  };
  function creditRes(g, cellId, owner, res, qty) {
    if (!qty) return;
    const c = g.cells[cellId], f = g.f[owner];
    if (!f) return;
    const comp = c && c.comp != null ? c.comp : mainComp(g, f);
    if (f.stock && f.stock[comp] && f.stock[comp][res] != null) { f.stock[comp][res] += qty; syncTotals(f); }
    else f[res] = (f[res] || 0) + qty;
    ev(g, cellId, 'Carga entregada' + cityAt(c) + ': +' + qty + ' ' + (RES_ES[res] || res), 'good');
  }
  // Crea una urca de carga: viaja sola y es saqueable como el comercio naval.
  // Reglas: zarpa de una ciudad o pueblo y abastece una colonia INCOMUNICADA
  // POR TIERRA (normalmente un campamento costero). Si el destino ya está
  // conectado por tierra, el jugador debe usar la red vial, no el mar.
  HF.sendCargo = function (g, fromId, toId, res, qty) {
    const from = g.cells[fromId], to = g.cells[toId];
    if (!from || !to) return { ok: false, msg: 'Puerto no válido' };
    const f = g.f[from.o];
    if (!f || from.o !== to.o) return { ok: false, msg: 'Los puertos deben ser tuyos' };
    if (['gold', 'food', 'wood'].indexOf(res) < 0) return { ok: false, msg: 'Recurso no válido' };
    if (from.b !== B.PUEBLO && from.b !== B.CIUDAD) return { ok: false, msg: 'La carga debe zarpar de una ciudad o pueblo' };
    if (!HF.isPort(g, from) || !HF.isPort(g, to)) return { ok: false, msg: 'No son puertos: hace falta agua adyacente' };
    if (HF.landLinked(g, f.id, fromId, toId)) return { ok: false, msg: 'Ya están comunicados por tierra: usa la red vial' };
    if (caravanAt(g, fromId)) return { ok: false, msg: 'El puerto está ocupado por un convoy: espera a que zarpe' };
    const path = HF.seaPath(g, f, fromId, toId);
    if (!path) return { ok: false, msg: 'Sin ruta marítima entre los puertos' };
    const comp = from.comp != null ? from.comp : mainComp(g, f);
    const stock = f.stock && f.stock[comp];
    const have = stock ? (stock[res] || 0) : 0;
    const q = Math.max(0, Math.min(50, Math.floor(qty || 0), have));
    if (q <= 0) return { ok: false, msg: 'Sin existencias suficientes' };
    stock[res] = have - q; syncTotals(f);
    if (!g.caravans) g.caravans = [];
    const id = (g.cargoSeq = (g.cargoSeq || 0) + 1);
    g.caravans.push({
      key: 'cargo:' + f.id + ':' + id, owner: f.id, kind: 'cargo',
      path: path.slice(), pos: 0, dir: 1, cargo: { res, qty: q }
    });
    const destName = to.city || HF.BNAME[to.b] || 'el puerto';
    ev(g, fromId, 'Urca de carga: ' + q + ' ' + (RES_ES[res] || res) + ' rumbo a ' + destName, 'info');
    // La repetición reconstruye la partida: registrar el envío manual.
    if (g.replayLog && !g.noReplay) g.replayLog.push([9, fromId, toId, res, q]);
    return { ok: true, qty: q };
  };
  // Destinos válidos para una carga: puertos propios (ciudad, pueblo o
  // campamento costero) a los que NO se llega por tierra desde el origen.
  HF.cargoDests = function (g, f, fromId) {
    const from = g.cells[fromId];
    if (!from || from.o !== f.id || (from.b !== B.PUEBLO && from.b !== B.CIUDAD)) return [];
    if (!HF.isPort(g, from)) return [];
    return HF.ports(g, f).filter(p => p.i !== fromId &&
      !HF.landLinked(g, f.id, fromId, p.i) && HF.seaPath(g, f, fromId, p.i));
  };
  HF.income = (g, f, comp) => {
    const inc = { gold: 0, food: 0, wood: 0 }, C = HF.CFG.income;
    const mult = has(f, 'EXTRACTIVE_ENCLAVE') ? C.enclaveMult : 1;
    const add = (src, m) => { if (src) for (const k in src) inc[k] += src[k] * m; };
    if (has(f, 'CIV_TYPE_SEDENTARY') && (comp == null || comp === mainComp(g, f))) inc.gold += C.sedentaryGold;
    const tName = Object.keys(T), rName = ['', 'ORO', 'TRIGO', 'MADERA'];
    const autumn = seasonOf(g) === 2;
    for (const c of g.cells) {
      if (!c || c.o !== f.id || !c.sup || (comp != null && c.comp !== comp)) continue;
      if (c.b === B.ARBOL) continue; // el árbol bloquea toda producción hasta talarlo
      if (c.burn > 0 || c.fire > 0) continue; // cenizas/fuego: la casilla es improductiva
      add(C.terrain[tName[c.t]], 1);
      if (HF.PROD[c.b]) { inc.gold += HF.PROD[c.b][0]; inc.food += HF.PROD[c.b][1]; }
      if (c.res) {
        const bonus = HF.CFG.buildingResBonus[c.b] || 0;
        const R = C.resource[rName[c.res]];
        for (const k in R) inc[k] += R[k] * mult + bonus;
      }
      // Otoño: la cosecha dorada suma +1 comida por trigo
      if (autumn && c.res === HF.RES.TRIGO) inc.food += HF.CFG.seasons.autumnWheatFood;
    }
    // El comercio ya no da oro pasivo: las caravanas lo devengan al viajar y lo
    // entregan al llegar (HF.syncCaravans), o lo suelta quien las saquea.
    return HF.aplicarProduccion(inc, f);
  };
  HF.preview = (g, f, comp) => {
    const i = HF.income(g, f, comp), u = HF.upkeepOf(g, f, 'up', comp), ug = HF.upkeepOf(g, f, 'upGold', comp);
    const loan = f.loan && f.loan.turns > 0 && (comp == null || f.loan.comp === comp) ? f.loan.perTurn : 0;
    return { inc: i, upkeep: u, upkeepGold: ug, loan, netFood: i.food - u, netGold: i.gold - ug - loan };
  };

  // ---------- desglose detallado de recursos para la pantalla de información ----------
  HF.resourceBreakdown = function (g, f, comp) {
    const C = HF.CFG.income;
    const autumn = seasonOf(g) === 2;
    const mult = has(f, 'EXTRACTIVE_ENCLAVE') ? C.enclaveMult : 1;
    
    const breakdown = {
      income: {
        terrain: { gold: 0, food: 0, wood: 0, detail: {} },
        resources: { gold: 0, food: 0, wood: 0, detail: {} },
        buildings: { gold: 0, food: 0, wood: 0, detail: {} },
        doctrines: { gold: 0, food: 0, wood: 0, detail: {} },
        caravans: { gold: 0, food: 0, wood: 0, detail: {} },
        total: { gold: 0, food: 0, wood: 0 }
      },
      expenses: {
        units: { gold: 0, food: 0, wood: 0, detail: {} },
        loans: { gold: 0, food: 0, wood: 0, detail: {} },
        total: { gold: 0, food: 0, wood: 0 }
      },
      net: { gold: 0, food: 0, wood: 0 }
    };

    const tName = Object.keys(T), rName = ['', 'ORO', 'TRIGO', 'MADERA'];
    const BNAME = HF.BNAME, PROD = HF.PROD;

    // Contadores para el desglose por tipo de terreno
    const terrainCounts = { LLANO: 0, COLINA: 0, MONTANA: 0, RIO: 0, MAR: 0 };
    const resourceCounts = { ORO: 0, TRIGO: 0, MADERA: 0 };
    const buildingCounts = { CAMPAMENTO: 0, PUEBLO: 0, CIUDAD: 0, BASTION: 0, CAMINO: 0 };
    const unitCounts = {};

    for (const c of g.cells) {
      if (!c || c.o !== f.id || !c.sup || (comp != null && c.comp !== comp)) continue;
      if (c.b === B.ARBOL) continue;
      if (c.burn > 0 || c.fire > 0) continue;

      // Terreno base
      const tKey = tName[c.t];
      terrainCounts[tKey] = (terrainCounts[tKey] || 0) + 1;
      const terrainInc = C.terrain[tKey] || {};
      for (const k in terrainInc) {
        breakdown.income.terrain[k] += terrainInc[k];
        breakdown.income.terrain.detail[tKey] = (breakdown.income.terrain.detail[tKey] || { gold: 0, food: 0, wood: 0 });
        breakdown.income.terrain.detail[tKey][k] = (breakdown.income.terrain.detail[tKey][k] || 0) + terrainInc[k];
      }

      // Edificios
      if (c.b && PROD[c.b]) {
        const bName = BNAME[c.b] || 'Desconocido';
        buildingCounts[bName] = (buildingCounts[bName] || 0) + 1;
        breakdown.income.buildings.gold += PROD[c.b][0];
        breakdown.income.buildings.food += PROD[c.b][1];
        breakdown.income.buildings.detail[bName] = breakdown.income.buildings.detail[bName] || { gold: 0, food: 0, count: 0 };
        breakdown.income.buildings.detail[bName].gold += PROD[c.b][0];
        breakdown.income.buildings.detail[bName].food += PROD[c.b][1];
        breakdown.income.buildings.detail[bName].count++;
      }

      // Recursos naturales
      if (c.res) {
        const rKey = rName[c.res];
        resourceCounts[rKey] = (resourceCounts[rKey] || 0) + 1;
        const bonus = HF.CFG.buildingResBonus[c.b] || 0;
        const R = C.resource[rKey] || {};
        for (const k in R) {
          const val = R[k] * mult + bonus;
          breakdown.income.resources[k] += val;
          breakdown.income.resources.detail[rKey] = breakdown.income.resources.detail[rKey] || { gold: 0, food: 0, wood: 0, count: 0 };
          breakdown.income.resources.detail[rKey][k] = (breakdown.income.resources.detail[rKey][k] || 0) + val;
          breakdown.income.resources.detail[rKey].count++;
        }
        // Otoño: +1 comida por trigo
        if (autumn && c.res === HF.RES.TRIGO) {
          breakdown.income.resources.food += HF.CFG.seasons.autumnWheatFood;
          breakdown.income.resources.detail[rKey] = breakdown.income.resources.detail[rKey] || { gold: 0, food: 0, wood: 0, count: 0 };
          breakdown.income.resources.detail[rKey].food += HF.CFG.seasons.autumnWheatFood;
        }
      }
    }

    // Doctrinas que dan ingresos pasivos
    if (has(f, 'CIV_TYPE_SEDENTARY') && (comp == null || comp === mainComp(g, f))) {
      breakdown.income.doctrines.gold += C.sedentaryGold;
      breakdown.income.doctrines.detail['CIV_TYPE_SEDENTARY'] = { gold: C.sedentaryGold, food: 0, wood: 0 };
    }

    // Caravanas (rutas comerciales) - ya se manejan en syncCaravans, aquí solo las contamos
    const routes = HF.tradeRoutes(g, f);
    const trL = routes.filter(r => r.kind === 'land').length;
    const trS = routes.filter(r => r.kind === 'sea').length;
    if (trL > 0 || trS > 0) {
      breakdown.income.caravans.detail = { land: trL, sea: trS };
      // Nota: el oro de caravanas se entrega al llegar, no es ingreso pasivo por turno
    }

    // Totales de ingresos
    for (const k of ['gold', 'food', 'wood']) {
      breakdown.income.total[k] = 
        (breakdown.income.terrain[k] || 0) +
        (breakdown.income.buildings[k] || 0) +
        (breakdown.income.resources[k] || 0) +
        (breakdown.income.doctrines[k] || 0);
    }

    // Gastos: mantenimiento de unidades
    const pm = provMap(g, f);
    for (const c of g.cells) {
      if (!c || !c.u || c.u.owner !== f.id || (comp != null && pm[c.i] !== comp)) continue;
      const u = c.u;
      const typeKey = u.type + (u.tier > 1 ? ' N' + u.tier : '');
      unitCounts[typeKey] = (unitCounts[typeKey] || 0) + 1;
      
      const upFood = unitUpkeep(f, u, 'up');
      const upGold = unitUpkeep(f, u, 'upGold');
      
      breakdown.expenses.units.food += upFood;
      breakdown.expenses.units.gold += upGold;
      breakdown.expenses.units.detail[typeKey] = breakdown.expenses.units.detail[typeKey] || { gold: 0, food: 0, wood: 0, count: 0 };
      breakdown.expenses.units.detail[typeKey].food += upFood;
      breakdown.expenses.units.detail[typeKey].gold += upGold;
      breakdown.expenses.units.detail[typeKey].count++;
    }

    // Préstamos
    const loan = f.loan && f.loan.turns > 0 && (comp == null || f.loan.comp === comp) ? f.loan.perTurn : 0;
    if (loan > 0) {
      breakdown.expenses.loans.gold += loan;
      breakdown.expenses.loans.detail['Préstamo'] = { gold: loan, food: 0, wood: 0, turns: f.loan.turns };
    }

    // Totales de gastos
    for (const k of ['gold', 'food', 'wood']) {
      breakdown.expenses.total[k] = 
        (breakdown.expenses.units[k] || 0) +
        (breakdown.expenses.loans[k] || 0);
    }

    // Netos
    for (const k of ['gold', 'food', 'wood']) {
      breakdown.net[k] = breakdown.income.total[k] - breakdown.expenses.total[k];
    }

    // Añadir contadores para la UI
    breakdown.counts = {
      terrain: terrainCounts,
      resources: resourceCounts,
      buildings: buildingCounts,
      units: unitCounts
    };

    return breakdown;
  };

  // Deja una tumba recordando de quién era y qué unidad cayó: al pisarla su
  // dueño puede recuperarla (5%).
  function layTomb(c, u) {
    c.tomb = HF.CFG.deficit.tombTurns;
    c.tombOwner = u ? u.owner : null;
    c.tombUnit = u ? { type: u.type, tier: u.tier } : null;
  }
  // Primera casilla libre alrededor para devolver la unidad caída.
  function tombSpot(g, f, cell, naval) {
    for (const j of HF.nbs(g, cell.i)) {
      const n = g.cells[j];
      if (!n || n.u) continue;
      if (caravanAt(g, j)) continue;          // el convoy ocupa el hexágono
      const water = n.t === T.MAR || n.t === T.RIO;
      if (naval ? !water : water) continue;
      if (n.o !== f.id && n.o !== -1) continue;
      return n;
    }
    return null;
  }
  // Al pisar la tumba de una unidad propia: se consume y hay un 5% de que
  // ocurra algo (recuperar la unidad, recursos, edificio ≤ bastión o nada).
  function visitTomb(g, u, t, f) {
    if (!(t.tomb > 0)) return null;
    const mine = t.tombOwner === u.owner, info = t.tombUnit;
    // Cualquier visita consume la tumba (evita farmear el 5%).
    t.tomb = 0; t.tombOwner = null; t.tombUnit = null;
    if (!mine || !info) return null;
    const C = HF.CFG.tomb || {};
    if (rnd(g)() >= (C.chance == null ? .05 : C.chance)) return null;
    const roll = rnd(g)();
    const comp = t.comp != null ? t.comp : mainComp(g, f);
    const add = (k, v) => {
      if (f.stock && f.stock[comp] && f.stock[comp][k] != null) { f.stock[comp][k] += v; syncTotals(f); }
      else f[k] = (f[k] || 0) + v;
    };
    const rRec = C.recover == null ? .35 : C.recover;
    const rRes = C.resources == null ? .35 : C.resources;
    const rBld = C.building == null ? .2 : C.building;
    if (roll < rRec) {
      const spot = tombSpot(g, f, t, info.type === 'BAR');
      if (spot) {
        const tier = info.type === 'ENG' && HF.CFG.engineer && HF.CFG.engineer.singleTier ? 1 : info.tier;
        spot.u = { type: info.type, tier, owner: u.owner, mv: 0, at: 0 };
        if (info.type === 'ENG' && HF.CFG.engineer) spot.u.supply = HF.CFG.engineer.supplyTurns;
        ev(g, spot.i, 'Reliquia: recuperas ' + HF.UNITS[info.type].name + ' N' + tier, 'good');
        return 'recover';
      }
    }
    if (roll < rRec + rRes) {
      add('gold', 25); add('food', 15); add('wood', 10);
      ev(g, t.i, 'Reliquia: +25 oro, +15 comida, +10 madera', 'good');
      return 'resources';
    }
    if (roll < rRec + rRes + rBld && !t.b && t.t !== T.MAR && t.t !== T.RIO) {
      const pool = [B.CAMINO, B.CAMPAMENTO, B.PUEBLO, B.BASTION];
      t.b = pool[Math.floor(rnd(g)() * pool.length)];
      g._trade = null;
      ev(g, t.i, 'Reliquia: ' + HF.BNAME[t.b] + ' gratis', 'good');
      return 'building';
    }
    ev(g, t.i, 'La tumba estaba vacía…', 'info');
    return 'nothing';
  }
  HF.visitTomb = visitTomb;   // expuesto para pruebas
  function degradeUnit(g, c, f) {
    const u = c.u;
    if (u.tier > 1) { u.tier--; return 'baja'; }
    layTomb(c, u); c.u = null; if (f.human) { g.stat.deserts++; } return 'deserta';
  }
  // C3.2.1 · INDUCED_BANKRUPTCY: una tropa que muere en una casilla sin suministro
  // acredita a los rivales que llevan la doctrina (el cerco estrangula la economía).
  function creditStarvation(g, victim, cell) {
    if (!cell || (cell.sup && cell.iso !== g.turn)) return;
    for (const o of g.f) {
      if (o.id === victim || !o.alive || !has(o, 'INDUCED_BANKRUPTCY')) continue;
      o.starvationsInduced = (o.starvationsInduced || 0) + 1;
      if (o.human) ev(g, cell.i, 'Bancarrota inducida: tropa rival perdida (' + o.starvationsInduced + '/' + HF.CFG.doctrine.inducedDeaths + ')', 'good');
    }
  }
  // Colapso de un grupo AISLADO: no hay una deserción escalonada, sino una
  // sola pasada por todo el ejército. N1 cae a lápida; N2/N3/N4 bajan un nivel.
  function massDegrade(g, f, comp, label) {
    let any = false;
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && c.comp === comp) {
      // La carga de suministros del ingeniero lo mantiene operativo durante
      // sus turnos de misión, aunque la provincia esté incomunicada.
      if (c.u.type === 'ENG' && (c.u.supply | 0) > 0) continue;
      const nm = HF.UNITS[c.u.type].name, r = degradeUnit(g, c, f);
      if (r === 'deserta') creditStarvation(g, f.id, c);
      if (f.human) ev(g, c.i, label + ': ' + nm + ' ' + r, 'bad');
      any = true;
    }
    return any;
  }
  // cada provincia paga a sus unidades con su propio almacén; si no puede, las más caras bajan de nivel o desertan
  function settle(g, f) {
    if (!f.stock) HF.initStock(g);
    if (HF.Diplomacy) HF.Diplomacy.ensureFaction(f, f.id);
    // Los contadores de economía se reconstruyen en cada turno. Antes nunca se
    // reiniciaban y el neto (usado por la IA para pedir préstamos y comerciar)
    // se inflaba turno tras turno.
    if (f.economy) {
      for (const k of ['food', 'gold', 'wood', 'iron', 'population']) {
        f.economy.income[k] = 0; f.economy.expenses[k] = 0;
      }
    }
    const provs = HF.provinces(g, f), pm = provMap(g, f), mart = [];
    const isoK = new Set(), isoUnsup = new Set();
    for (const c of g.cells) if (c && c.o === f.id && c.iso === g.turn && c.comp != null) {
      isoK.add(c.comp);
      if (!c.sup) isoUnsup.add(c.comp);
    }
    let anyDef = false, rebel = false;
    const upk = (k, kind) => HF.upkeepOf(g, f, kind, k, pm);
    const loanActive = !!(f.loan && f.loan.turns > 0);
    const loanK = loanActive ? (provs.indexOf(f.loan.comp) >= 0 ? f.loan.comp : (provs.length ? provs[0] : -1)) : -1;
    const worstIn = (k, kind) => {
      let w = null, wv = -1;
      for (const c of g.cells) if (c && c.u && c.u.owner === f.id && pm[c.i] === k) { const v = cellUp(f, c, kind); if (v > wv) { wv = v; w = c; } }
      return w;
    };
    // Fase previa: antes de degradar, cubrir el déficit con el superávit global.
    // La capital principal no paga comisión; las capitales secundarias sí
    // (CFG.deficit.commission). Solo se degrada lo que el superávit no cubra.
    const main = mainComp(g, f);
    const fee = (HF.CFG.deficit && +HF.CFG.deficit.commission) || 0.1;
    const nets = new Map();
    for (const k of provs) {
      if (isoK.has(k)) continue;
      const s = f.stock[k] || (f.stock[k] = { gold: 0, food: 0, wood: 0 });
      const inc = HF.income(g, f, k);
      const debt = (loanActive && k === loanK) ? f.loan.perTurn : 0;
      const upFood = upk(k, 'up'), upGold = upk(k, 'upGold');
      // Contabilidad real para la IA (comercio, préstamos) y para el panel
      // económico: antes income/expenses solo reflejaban rutas y deudas, así
      // que el neto era siempre 0 y la diplomacia nunca detectaba carencias.
      if (f.economy) {
        f.economy.income.food += inc.food || 0;
        f.economy.income.gold += inc.gold || 0;
        f.economy.income.wood += inc.wood || 0;
        f.economy.expenses.food += upFood;
        f.economy.expenses.gold += upGold + debt;
      }
      nets.set(k, {
        s: s, inc: inc, debt: debt,
        gold: s.gold + inc.gold - upGold - debt,
        food: s.food + inc.food - upFood
      });
    }
    const cover = (key, need, k, noFee) => {
      let available = 0;
      for (const donor of provs) {
        if (donor === k || isoK.has(donor)) continue;
        const d = nets.get(donor);
        if (d && d[key] > 0) available += d[key];
      }
      if (available <= 0) return 0;
      // Coste exacto: 10% + 1 de comisión, redondeado hacia arriba. La capital
      // principal no paga comisión. Si no hay para el coste completo, NO se
      // transfiere nada: no se pueden inventar recursos ni cubrir a medias.
      const gross = noFee ? need : HF.redondeoCoste(need * (1 + fee) + 1);
      if (available < gross) return 0;
      const credit = need;
      let left = gross;
      for (const donor of provs) {
        if (donor === k || isoK.has(donor)) continue;
        const d = nets.get(donor);
        if (!d || d[key] <= 0) continue;
        const take = Math.min(d[key], left);
        d.s[key] -= take;
        d[key] -= take;
        left -= take;
        if (left <= 0) break;
      }
      const taken = gross - left;
      const n = nets.get(k);
      n.s[key] += credit;
      n[key] += credit;
      if (f.human) {
        const label = key === 'gold' ? 'oro' : 'comida';
        ev(g, null, 'Déficit de ' + label + ' cubierto: ' + credit + ' desde el superávit global (' +
          (noFee ? 'sin comisión' : 'comisión ' + Math.round(fee * 100) + '% + 1') + ', se gastan ' + taken + ')', 'bad');
      }
      return credit;
    };
    // Solo las capitales SECUNDARIAS pueden cubrir su déficit con el superávit
    // global. La capital principal NO se rescata: consume y degrada como dice
    // la regla; si no hay, sus unidades bajan/desertan.
    const order = provs.filter(k => k !== main && nets.has(k));
    for (const k of order) {
      const n = nets.get(k);
      if (n.gold < 0) cover('gold', -n.gold, k, false);
      if (n.food < 0) cover('food', -n.food, k, false);
    }
    for (const k of provs) {
      const s = f.stock[k] || (f.stock[k] = { gold: 0, food: 0, wood: 0 });
      const inc = HF.income(g, f, k);
      s.wood += inc.wood;
      const debt = (loanActive && k === loanK) ? f.loan.perTurn : 0;
      // Componente que fue aislada este turno (incluido el campamento automático):
      // si sus recursos no cubren el mantenimiento, TODO el grupo pierde un nivel.
      if (isoK.has(k)) {
        const goldNeed = upk(k, 'upGold') + debt, foodNeed = upk(k, 'up');
        if (f.economy) {
          f.economy.income.food += inc.food || 0;
          f.economy.income.gold += inc.gold || 0;
          f.economy.income.wood += inc.wood || 0;
          f.economy.expenses.food += foodNeed;
          f.economy.expenses.gold += goldNeed;
        }
        if (s.gold + inc.gold >= goldNeed && s.food + inc.food >= foodNeed) {
          s.gold = s.gold + inc.gold - goldNeed;
          s.food = s.food + inc.food - foodNeed;
        } else {
          massDegrade(g, f, k, 'AISLADO sin recursos');
          s.gold = 0; s.food = 0;
          anyDef = true;
        }
        // El campamento automático ya resolvió su colapso de este turno.
        for (const c of g.cells) if (c && c.o === f.id && c.comp === k) c.iso = 0;
        continue;
      }
      let gold = s.gold + inc.gold - upk(k, 'upGold') - debt, gg = 60;
      while (gold < 0 && gg-- > 0) {
        const worst = worstIn(k, 'upGold');
        if (!worst) break;
        anyDef = true;
        const nm = HF.UNITS[worst.u.type].name, r = degradeUnit(g, worst, f);
        if (r === 'deserta') creditStarvation(g, f.id, worst);
        if (f.human) ev(g, worst.i, 'Sin oro: ' + nm + ' ' + r, 'bad');
        // Quiebra durante un préstamo: la deserción se cobra al doble
        if (debt > 0) {
          const w2 = worstIn(k, 'upGold');
          if (w2) {
            const nm2 = HF.UNITS[w2.u.type].name, r2 = degradeUnit(g, w2, f);
            if (r2 === 'deserta') creditStarvation(g, f.id, w2);
            if (f.human) ev(g, w2.i, 'Quiebra: ' + nm2 + ' ' + r2, 'bad');
          }
        }
        gold = s.gold + inc.gold - upk(k, 'upGold') - debt;
      }
      s.gold = Math.max(0, gold);
      let net = s.food + inc.food - upk(k, 'up');
      if (net < 0) {
        anyDef = true;
        // Sin excepciones por doctrina: el déficit siempre consume y degrada.
        // Consumo secuencial: mayor mantenimiento primero. En cuanto una
        // unidad no puede pagar, la comida llega a 0, esa unidad baja un nivel
        // y TODAS las siguientes también bajan un nivel (las N1 desaparecen).
        // Las bajadas no devuelven comida para pagar a las siguientes.
        const list = [];
        for (const c of g.cells) if (c && c.u && c.u.owner === f.id && pm[c.i] === k) list.push(c);
        list.sort((a, b) => cellUp(f, b, 'up') - cellUp(f, a, 'up'));
        let food = s.food + inc.food, broke = false;
        for (const c of list) {
          if (!c.u) continue;
          const cost = cellUp(f, c, 'up');
          if (!broke && food >= cost) { food -= cost; continue; }
          broke = true;
          food = 0;
          const nm = HF.UNITS[c.u.type].name, r = degradeUnit(g, c, f);
          if (r === 'deserta') creditStarvation(g, f.id, c);
          if (f.human) ev(g, c.i, 'Hambruna: ' + nm + ' ' + r, 'bad');
        }
        net = Math.max(0, food);
      }
      s.food = net;
    }
    // DIPLOMACIA: las rutas activas suman al neto UNA vez por turno. Antes este
    // bloque vivía dentro del bucle de provincias y multiplicaba el valor de
    // cada ruta por el número de provincias de la facción.
    if (HF.Diplomacy && f.economy) {
      try {
        for (const treaty of HF.Diplomacy.getActiveTreaties(g, f.id, HF.TREATY_TYPES.TRADE)) {
          if (!treaty.tradeTerms) continue;
          for (const route of treaty.tradeTerms.routes) {
            if (!route.active) continue;
            const amount = (typeof route.lastTransfer === 'number' && route.lastTransfer >= 0)
              ? route.lastTransfer : route.amountPerTurn;
            if (!amount) continue;
            if (route.toFaction === f.id) f.economy.income[route.resource] += amount;
            else if (route.fromFaction === f.id) f.economy.expenses[route.resource] += amount;
          }
        }
      } catch (e) { aiFault(g, 'settle.comercio', e); }
    }
    for (const k of isoUnsup) {
      if (massDegrade(g, f, k, 'AISLADO sin recursos')) anyDef = true;
    }
    // Unidades propias sen provincia (capital perdida ou fóra do territorio
    // abastecido): séguense cobrando. Se non hai ouro/comida, desertan até
    // desaparecer; antes quedaban sen pagar e sobrevivían. Inclúe as unidades
    // cuxo `comp` xa non está na lista de provincias (capital illada ou
    // provincias recalculadas), que antes non entraban en ningún cobro.
    const provSet = new Set(provs);
    const strays = [];
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && (pm[c.i] < 0 || !provSet.has(pm[c.i]))) strays.push(c);
    if (strays.length) {
      let gold = 0, food = 0;
      for (const k in f.stock) { gold += f.stock[k].gold || 0; food += f.stock[k].food || 0; }
      const pay = (needG, needF) => {
        if (gold < needG || food < needF) return false;
        gold -= needG; food -= needF;
        let ng = needG, nf = needF;
        for (const k in f.stock) {
          const s = f.stock[k];
          const tg = Math.min(s.gold || 0, ng); s.gold -= tg; ng -= tg;
          const tf = Math.min(s.food || 0, nf); s.food -= tf; nf -= tf;
          if (!ng && !nf) break;
        }
        return true;
      };
      for (const c of strays) {
        let guard = 12;
        if (f.economy) {
          f.economy.expenses.gold += cellUp(f, c, 'upGold');
          f.economy.expenses.food += cellUp(f, c, 'up');
        }
    // unidades: coste, mantenimiento por turno según nivel...
    // Nota: el ingeniero con suministro propio (supply > 0) no deserta aunque su
    // provincia haya desaparecido o esté incomunicada.
        while (c.u && guard-- > 0) {
          if (c.u.type === 'ENG' && (c.u.supply | 0) > 0) break;
          const ug = cellUp(f, c, 'upGold'), uf = cellUp(f, c, 'up');
          if (pay(ug, uf)) break;
          anyDef = true;
          const nm = HF.UNITS[c.u.type].name, r = degradeUnit(g, c, f);
          if (r === 'deserta') creditStarvation(g, f.id, c);
          if (f.human) ev(g, c.i, 'Sin provincia: ' + nm + ' ' + r, 'bad');
        }
      }
    }
    // El pago real del préstamo diplomático se cobra en startTurn
    // (processLoanPayments). Aquí solo se refleja en expenses: llamarlo otra vez
    // cobraba DOS veces por turno al prestatario.
    if (f.economy) {
      const loanPayment = f.economy.lastLoanPayment || 0;
      if (loanPayment > 0) {
        f.economy.expenses.gold = (f.economy.expenses.gold || 0) + loanPayment;
        f.economy.lastLoanPayment = 0;
      }
    }
    if (loanActive) {
      f.loan.turns--;
      if (f.loan.turns <= 0) f.loan = null;
    }
    if (mart.length) {
      f.grace++;
      if (f.grace > HF.CFG.deficit.martyrGrace) {
        for (const c of g.cells) if (c && c.u && c.u.owner === f.id && mart.indexOf(pm[c.i]) >= 0) { layTomb(c, c.u); c.u = null; }
        if (f.human) ev(g, null, 'Martirio: las unidades de la provincia perecen', 'bad');
      }
    } else if (!anyDef) f.grace = 0;
    f.deficit = anyDef;
    f.goodStreak = f.deficit ? 0 : f.goodStreak + 1;
    // DIPLOMACIA: Calcular net = income - expenses por recurso
    if (f.economy) {
      for (const res of ['food','gold','wood','iron','population']) {
        f.economy.net[res] = (f.economy.income[res] || 0) - (f.economy.expenses[res] || 0);
      }
    }
    syncTotals(f);
    if (rebel) HF.supply(g);
  }
  function startTurn(g, f) {
    // Recalcular aislamiento con el turno actual antes de cobrar/colapsar.
    // Sin esto, un corte hecho durante la fase anterior podía quedar marcado
    // con el turno viejo y no disparar el colapso al empezar la nueva fase.
    const upBefore = HF.upkeepOf(g, f, 'up', null);
    const foodBefore = f.food || 0;
    const incBefore = (HF.income(g, f, null) || {}).food || 0;
    HF.supply(g);
    
    // DIPLOMACIA: Procesar pagos de préstamos, interdicción de rutas, actualizar mapa de amenazas.
    // Aislado: un dato diplomático corrupto no puede impedir que la facción cobre y juegue.
    if (HF.Diplomacy) {
      try {
        HF.Diplomacy.ensure(g);
        HF.Diplomacy.ensureCells(g);
        HF.Diplomacy.processLoanPayments(g, f.id);
        HF.Diplomacy.checkTradeRouteInterdiction(g);
        HF.Diplomacy.updateThreatMap(g, f.id);
      } catch (e) { aiFault(g, 'startTurn.diplomacia', e); }
    }
    
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id) {
      c.u.mv = 1; c.u.at = 1; c.u.retreat = 0;
      if (c.u.cargo) { c.u.cargo.mv = 1; c.u.cargo.at = 1; c.u.cargo.retreat = 0; }
    }
    // +5 XP al inicio de turno para cada unidad propia con acciones disponibles (usa config)
    const xpGain = HF.CFG.veterancy?.turnStart ?? 5;
    for (const c of g.cells) {
      if (c && c.u && c.u.owner === f.id) {
        c.u.xp = Math.min(100, (c.u.xp || 0) + xpGain);
      }
    }
    // ── Comprobar veteranos al inicio de turno del jugador humano local ──
    if (f.human && f.id === (g.mySeat || 0)) {

      // Elegibilidad de veteranos: XP >= 75.
      // Con XP en [75, 100) solo "sale" si el dado de 3 caras da 3;
      // con XP >= 100 siempre sale.
      const Vcfg = HF.CFG.veterancy || {};
      const threshold = Vcfg.veteranThreshold != null ? Vcfg.veteranThreshold : 75;
      const eligible = [];
      for (const c of g.cells) {
        if (!c || !c.u || c.u.owner !== f.id) continue;
        const xp = c.u.xp || 0;
        if (xp < threshold) continue;
        if (xp >= 100 || Math.floor(Math.random() * 3) + 1 === 3) eligible.push(c.i);
      }
      if (eligible.length > 0 && !g.over && HF.veteranModal) {

        HF.veteranModal(g, f.id, eligible);
      }
    }
    // Carga del ingeniero: se captura el estado de incomunicación ANTES de
    // settle(), porque el colapso de una provincia aislada borra c.iso.
    const isoEng = [];
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && c.u.type === 'ENG' && (c.u.supply | 0) > 0 &&
      (!c.sup || c.iso === g.turn)) isoEng.push(c);
    // Fuera del territorio no hay colapso de provincia: un ingeniero que YA
    // empieza el turno sin carga ni suministro se degrada. Los que agotan la
    // carga en este mismo turno conservan su última jornada de misión.
    const expiredEng = [];
    for (const c of g.cells) if (c && c.u && c.u.owner === f.id && c.u.type === 'ENG' &&
      (c.u.supply | 0) <= 0 && c.o === -1 && !c.sup) expiredEng.push(c);
    // Fase 3 (inflación): (a) avanzar reconversión, (b) medir métrica,
    // (c) actualizar I_t — todo antes de settle.
    if (HF.configInflacion && HF.configInflacion.enabled && typeof HF.calcularMetricaInflacion === 'function') {
      for (const c of g.cells) {
        if (c && c.o === f.id && (c.reconversionRestante | 0) > 0) c.reconversionRestante--;
      }
      const m = HF.calcularMetricaInflacion(g, f);
      f.metricaInflacion = m;
      const I = HF.actualizarI_t(f);
      if (HF.configInflacion.logConsolaDev && G.console && G.console.log) {
        console.log('[inflacion] turno ' + g.turn + ' facción ' + f.id,
          f.metricaInflacion,
          'I_t=' + I + ' deltaMax=' + HF.configInflacion.maxDeltaTurno);
      }
      if (HF.configInflacion.enabled && HF.telemetry && typeof HF.telemetry.reportEvent === 'function') {
        HF.telemetry.reportEvent('inflacion_metrica', {
          turn: g.turn,
          faction: f.id,
          emisoresValidos: m.emisoresValidos,
          totalCasillas: m.totalCasillas,
          casillasCubiertasPropias: m.casillasCubiertasPropias,
          casillasEnInflacion: m.casillasEnInflacion,
          ratioInflacion: m.ratioInflacion,
          volumenBanca: m.volumenBanca || 0,
          ratioTerritorial: m.ratioTerritorial,
          ratioBanca: m.ratioBanca,
          deudaViva: m.deudaViva || 0,
          ingresosOro: m.ingresosOro || 0,
          inflacion: I
        });
      }
    }
    settle(g, f);
    // La carga dura exactamente N turnos incomunicados (config.engineer).
    for (const c of isoEng) {
      if (!c.u || c.u.type !== 'ENG') continue;
      c.u.supply = Math.max(0, (c.u.supply | 0) - 1);
      if (c.u.supply === 0 && f.human) ev(g, c.i, 'Ingeniero: carga de suministros agotada', 'bad');
    }
    for (const c of expiredEng) {
      if (!c.u || c.u.type !== 'ENG') continue;
      const r = degradeUnit(g, c, f);
      if (f.human) ev(g, c.i, 'Ingeniero sin suministros: ' + r, 'bad');
    }
    if (f.human && f.deficit) {
      // Diagnóstico visible: el HUD puede estar mostrando solo la provincia
      // seleccionada; aquí va el total inicial real de la facción.
      ev(g, null, 'Déficit: mantenimiento inicial ' + upBefore + ' · comida ' + foodBefore + ' + ' + incBefore +
        ' · provincias ' + (HF.provinces(g, f) || []).length, 'bad');
    }
  }
  HF.startTurn = startTurn;

  // ---------- combate ----------
  function unitDef(g, u, c) {
    const f = g.f[u.owner], K = HF.CFG.combat, D = HF.UNITS[u.type];
    if (u.type === 'INF' || u.type === 'ENG') {
      // El Ingeniero es nivel único: defensa fija de N1, sin evolución.
      // B1.1.2 · PRAETORIAN_GUARD: el Tier 4 usa sus estadísticas de élite
      const elite = u.tier >= HF.CFG.doctrine.pretorianTier;
      const base = u.type === 'ENG' && HF.CFG.engineer
        ? HF.CFG.engineer.defense
        : (elite ? HF.CFG.doctrine.pretorianDef : u.tier);
      // Un puente desmantela la ventaja del terreno: se combate como llano.
      const ter = c.br ? 0 : 1;
      let d = base + (c.t === T.COLINA ? K.hillDef * ter : 0) + (c.t === T.MONTANA ? K.mountainDef * ter : 0);
      d += (u.vet?.def || 0);
      if (has(f, 'TESTUDO_SHIELD')) {
        let n = 0; for (const j of HF.nbs(g, c.i)) { const x = g.cells[j]; if (x.u && x.u.owner === u.owner && (x.u.type === 'INF' || x.u.type === 'ENG')) n++; }
        d += Math.min(K.testudoMax, n);
      }
      return d;
    }
    if (u.type === 'CAB' && has(f, 'KNIGHTLY_ORDER')) return D.defKnight + u.tier - 1;
    return D.def + u.tier - 1;
  }
  HF.defenseAt = function (g, ci) {
    const c = g.cells[ci];
    // Fase 1: una unidad cercada en campo abierto no puede formar líneas ni
    // replegarse; su defensa efectiva es 0 antes de cualquier bono.
    if (HF.isEncircled(g, ci)) return 0;
    const bd = isSettle(c.b) ? HF.BDEF[c.b] : 0;
    // B3.3.3 · LAST_STAND_FORT: tras absorber el primer asalto, la ciudad resiste con Defensa 1
    if (c.lastStand && c.lastStandTurn === g.turn) return HF.CFG.doctrine.lastStandDef;
    let base;
    if (c.u) { const ud = unitDef(g, c.u, c); base = bd > 0 ? ud + bd : ud; } else base = bd;
    if (c.o >= 0) for (const j of HF.nbs(g, ci)) {
      const n = g.cells[j];
      if (n.o !== c.o) continue;
      if (n.u) base = Math.max(base, unitDef(g, n.u, n));
      if (n.b === B.BASTION) base = Math.max(base, HF.CFG.combat.bastionAura);
    }
    return Math.max(0, base - (c.deg || 0));
  };
  // Desglose para la UI: de dónde sale exactamente la defensa de una casilla.
  // No sustituye a defenseAt (que se llama mucho en options()); replica su fórmula.
  HF.defenseBreakdown = function (g, ci) {
    const c = g.cells[ci];
    if (!c) return { total: 0, detail: '', parts: [], override: null, deg: 0 };
    if (HF.isEncircled(g, ci)) {
      return {
        total: 0,
        detail: 'Cercada en campo abierto (Defensa: 0)',
        parts: [{ label: 'Cercada en campo abierto', value: 0 }],
        override: null,
        deg: 0
      };
    }
    if (c.lastStand && c.lastStandTurn === g.turn) {
      return { total: HF.CFG.doctrine.lastStandDef, detail: 'Último Bastión', parts: [{ label: 'Último Bastión', value: HF.CFG.doctrine.lastStandDef }], override: null, deg: 0 };
    }
    const bd = isSettle(c.b) ? HF.BDEF[c.b] : 0;
    const parts = []; let base = 0;
    if (c.u) {
      const u = c.u, f = g.f[u.owner], D = HF.UNITS[u.type];
      if (u.type === 'INF' || u.type === 'ENG') {
        const elite = u.tier >= HF.CFG.doctrine.pretorianTier;
        const single = u.type === 'ENG' && HF.CFG.engineer;
        const n = single ? HF.CFG.engineer.defense : (elite ? HF.CFG.doctrine.pretorianDef : u.tier);
        parts.push({ label: (u.type === 'ENG' ? 'Ing' : 'Inf') + ' N' + u.tier + (elite ? ' pretoriana' : ''), value: n }); base = n;
        const ter = c.br ? 0 : 1;
        if (c.t === T.COLINA && ter) { parts.push({ label: 'colina', value: HF.CFG.combat.hillDef }); base += HF.CFG.combat.hillDef; }
        if (c.t === T.MONTANA && ter) { parts.push({ label: 'montaña', value: HF.CFG.combat.mountainDef }); base += HF.CFG.combat.mountainDef; }
        if (c.br) parts.push({ label: 'puente', value: 0 });
        if (has(f, 'TESTUDO_SHIELD')) {
          let n2 = 0;
          for (const j of HF.nbs(g, c.i)) { const x = g.cells[j]; if (x.u && x.u.owner === u.owner && (x.u.type === 'INF' || x.u.type === 'ENG')) n2++; }
          const bonus = Math.min(HF.CFG.combat.testudoMax, n2);
          if (bonus > 0) { parts.push({ label: 'testudo', value: bonus }); base += bonus; }
        }
      } else if (u.type === 'CAB' && has(f, 'KNIGHTLY_ORDER')) {
        const n = D.defKnight + u.tier - 1;
        parts.push({ label: D.name + ' N' + u.tier + ' (orden)', value: n }); base = n;
      } else {
        const n = D.def + u.tier - 1;
        parts.push({ label: D.name + ' N' + u.tier, value: n }); base = n;
      }
      if (u.vet) base += (u.vet.def || 0);
      if (bd > 0) { parts.push({ label: HF.BNAME[c.b] || 'edificio', value: bd }); base += bd; }
    } else if (bd > 0) {
      parts.push({ label: HF.BNAME[c.b] || 'edificio', value: bd }); base = bd;
    }
    let total = base, override = null;
    if (c.o >= 0) for (const j of HF.nbs(g, ci)) {
      const n = g.cells[j];
      if (n.o !== c.o) continue;
      if (n.u) {
        const nd = unitDef(g, n.u, n);
        if (nd > total) { total = nd; override = { label: HF.UNITS[n.u.type].name + ' N' + n.u.tier, value: nd }; }
      }
      if (n.b === B.BASTION) {
        const aura = HF.CFG.combat.bastionAura;
        if (aura > total) { total = aura; override = { label: 'aura de bastión', value: aura }; }
      }
    }
    const deg = c.deg || 0;
    if (deg) total = Math.max(0, total - deg);
    let detail;
    if (override) detail = 'base ' + base + ' · ' + override.label + ' ' + override.value + ' prevalece';
    else detail = parts.map(p => p.label + ' ' + p.value).join(' + ') || '0';
    if (deg) detail += ' · −' + deg + ' degradación';
    return { total, detail, parts, override, deg };
  };
  // empate: la unidad que ya está en el nivel máximo gana al atacar a otra del mismo poder
  const beats = (g, u, A, D) => A > D || (A === D && u.tier >= (has(g.f[u.owner], 'ASCETIC_COMMUNE') ? HF.CFG.fuseMaxAscetic : HF.CFG.fuseMax));
  // from = casilla desde la que parte el golpe (para AMBUSH_CAMOUFLAGE y la carga)
  function attackOf(g, u, charge, target, from) {
    const f = g.f[u.owner];
    let a;
    if (u.type === 'ENG') a = HF.CFG.engineer ? HF.CFG.engineer.attack : 0;
    else if (u.type === 'INF') a = u.tier >= HF.CFG.doctrine.pretorianTier ? HF.CFG.doctrine.pretorianAtk : u.tier;
    else {
      a = HF.UNITS[u.type].atk + u.tier - 1;
      if (u.type === 'CAB') {
        const tf = target.o >= 0 ? g.f[target.o] : null;
        if (charge && !(tf && has(tf, 'PIKE_WALL'))) a += HF.CFG.combat.chargeBonus;
      }
    }
    // B3.2.1 · AMBUSH_CAMOUFLAGE
    const fc = from != null ? g.cells[from] : null;
    if (fc && fc.b === B.ARBOL && has(f, 'AMBUSH_CAMOUFLAGE')) a += HF.CFG.doctrine.ambushBonus;
    // B1.2.2 · VANGUARD_SACRIFICE: desgaste temporal del agresor
    if (u.debuff && u.debuffTurn === g.turn) a -= u.debuff;
    // Bono veterano determinista.
    a += (u.vet?.atk || 0);
    return Math.max(0, a);
  }
  HF.attackOf = attackOf;
  function unitRange(g, u, cell) {
    const f = g.f[u.owner], D = HF.UNITS[u.type];
    if (u.type === 'BAR') return D.move + (seasonOf(g) === 1 ? HF.CFG.seasons.summerShipMove : 0);
    if (u.retreat > 0) return 1;   // B2.1.1 · PARTHIAN_RETREAT: solo un paso de retirada
    // INF, ENG y ARC comparten la movilidad base de su ficha (config.units).
    // Línea Pesada ya no aplasta a la infantería a una sola casilla.
    let move = D.move;
    if (u.type === 'ENG') {
      // El Ingeniero avanza 1 casilla SIEMPRE (ni la red vial ni el nudo
      // logístico del asentamiento lo aceleran): es lento y vulnerable.
      if (has(f, 'SCOUT_NETWORK')) move = (HF.CFG.engineer || D).move + 1;
      return move;
    }
    // Cualquier asentamiento es un nudo logístico: garantiza al menos 3 de
    // alcance al partir de él.
    if (cell && cell.b >= B.CAMPAMENTO) move = Math.max(3, move);
    return move;
  }
  HF.unitRange = unitRange;
  function atkRange(g, u) {
    const f = g.f[u.owner], D = HF.UNITS[u.type];
    if (u.type === 'CAB' && has(f, 'TACTIC_MOBILE_WAR')) return D.atkRangeMobile;
    return D.atkRange;
  }
  // Añade experiencia a una unidad en una casilla dada (máx 100).
  HF.gainXP = function (g, cellId, amount) {
    const u = g.cells[cellId] && g.cells[cellId].u;
    if (u != null) {
      u.xp = Math.min(100, (u.xp || 0) + amount);
    }
  };
  // Devuelve array de cellId con xp >= threshold (75 por defecto).
  HF.checkVeterans = function (g, playerId) {
    const result = [];
    for (const [ci, c] of Object.entries(g.cells)) {
      if (c && c.u && c.u.owner === playerId && c.u.xp >= HF.CFG.veterancy.veteranThreshold) {
        result.push(ci);
      }
    }
    return result;
  };;
  // Ficha resumida para la UI (tooltips de reclutamiento). Usa las mismas
  // fórmulas que unitDef/attackOf, sin bonos de terreno ni de casilla.
  HF.unitStats = function (g, type, tier, owner) {
    const D = HF.UNITS[type], t = Math.max(1, Math.min(4, (tier | 0) || 1));
    const f = g && g.f ? g.f[owner == null ? (g.cur || 0) : owner] : null;
    const tag = k => !!(f && has(f, k));
    const elite = t >= HF.CFG.doctrine.pretorianTier;
    let atk, def;
    if (type === 'ENG') {
      atk = HF.CFG.engineer ? HF.CFG.engineer.attack : 0;
      def = HF.CFG.engineer ? HF.CFG.engineer.defense : 1;
    } else if (type === 'INF') {
      atk = elite ? HF.CFG.doctrine.pretorianAtk : t;
      def = elite ? HF.CFG.doctrine.pretorianDef : t;
    } else {
      atk = (D.atk || 0) + t - 1;
      def = (D.def || 0) + t - 1;
      if (type === 'CAB' && tag('KNIGHTLY_ORDER')) def = D.defKnight + t - 1;
    }
    let move = D.move;
    if (type === 'ENG' && HF.CFG.engineer) move = HF.CFG.engineer.move;
    if (type === 'ENG' && tag('SCOUT_NETWORK')) move += 1;
    let range = D.atkRange == null ? 1 : D.atkRange;
    if (type === 'ENG' && HF.CFG.engineer) range = 0;
    if (type === 'CAB' && tag('TACTIC_MOBILE_WAR')) range = D.atkRangeMobile || range;
    return { atk, def, move, atkRange: range, shoot: D.shoot || 0, shootHill: D.shootHill || 0, elite, naval: !!D.naval };
  };
  // Beneficios de un edificio para los tooltips de construcción.
  HF.buildStats = function (b) {
    const P = HF.PROD[b] || [0, 0];
    return {
      cost: HF.BCOST[b] || {},
      gold: P[0] || 0,
      food: P[1] || 0,
      resBonus: HF.CFG.buildingResBonus[b] || 0,
      def: HF.BDEF[b] || 0,
      level: HF.BLEVEL[b] || 0,
      rank: HF.RANK[b] || 0,
      road: isRoad({ b })
    };
  };
  const enemyOf = (g, i, c) => c.o !== i;

  // el barco lleva a una unidad de tierra; puede desembarcarla en una casilla de tierra contigua
  function unloadOptions(g, ci, u, out) {
    const cu = u.cargo, gr = grid(g);
    if (!cu || cu.mv <= 0) return;
    const f = g.f[u.owner];
    for (const y of gr.nb[ci]) {
      const n = g.cells[y];
      if (isWater(n) || !canStep(cu, n, f)) continue;
      if (caravanAt(g, y)) continue;            // el convoy ocupa el hexágono
      if (n.o === u.owner) {
        if (n.u) continue;
        out.set(y, { k: n.b === B.ARBOL ? 'chop' : 'move', ship: true });
      } else {
        if (cu.at <= 0 || (n.u && n.u.owner === u.owner)) continue;
        const A = attackOf(g, cu, false, n, ci), D = HF.defenseAt(g, y);
        out.set(y, { k: 'atk', A, D, ok: beats(g, cu, A, D), from: ci, cost: 1, ship: true });
      }
    }
  }

  // ---------- asalto de comercio ----------
  // Saquear no mide defensa: se gasta el ataque del turno y, si hace falta,
  // la marcha para plantarse junto al convoy (la casilla del convoy no se
  // ocupa). Cada tropa llega a la distancia de su arma (tradeStrikeRange):
  // infantería e ingenieros a 1, cuerpo a cuerpo costero contra las urcas
  // (la casilla de lanzamiento debe tocar agua: solo alcanzan las que
  // navegan pegadas a la costa); caballería a 2 (3 con guerra móvil), sin
  // puerta costera, así que saquea una urca a esa distancia aunque lance
  // desde el interior; arqueros a su alcance de disparo (2, o 3 desde una
  // colina) y asedio a 2, ambos fijos en su casilla; barco de guerra a 1,
  // abordando. Las carretas son presa de tierra (un barco no las asalta) y
  // las urcas caen ante cualquier tropa que las alcance según lo anterior.
  function tradeStrikeRange(g, u, src) {
    const D = HF.UNITS[u.type] || {};
    if (u.type === 'ARC') return Math.max(1, (src && src.t === T.COLINA ? D.shootHill : D.shoot) || 1);
    if (u.type === 'SIE') return Math.max(1, D.shoot || 1);
    if (u.type === 'BAR') return 1;               // abordar exige contacto
    return Math.max(1, atkRange(g, u) || 1);
  }
  function tradeRaidOptions(g, c, u, out, srces) {
    if (!c || !u || u.at <= 0 || !g.caravans || !g.caravans.length) return;
    const naval = u.type === 'BAR';
    // Arqueros y asedio hostigan desde donde están: no se mueven y disparan en
    // la misma acción. Las demás tropas pueden acercarse hasta el convoy.
    const fixed = u.type === 'ARC' || u.type === 'SIE';
    const sources = (fixed ? [c.i] : (srces && srces.length ? srces : [c.i])).filter(i => g.cells[i]);
    for (const car of g.caravans) {
      if (car.dead || car.owner === u.owner) continue;
      const seaTrade = car.kind !== 'land';
      const cid = car.path[car.pos];
      const t = cid != null ? g.cells[cid] : null;
      if (!t) continue;
      // Una unidad enemiga sobre el comercio lo protege: primero hay que vencerla.
      if (t.u && t.u.owner !== u.owner) continue;
      let from = null, best = 0;
      for (const s of sources) {
        const sc = g.cells[s], r = tradeStrikeRange(g, u, sc);
        // Un barco no sube a una calzada.
        if (naval && !seaTrade) continue;
        // Cuerpo a cuerpo (INF/ENG, r=1): solo urcas junto a la costa y
        // lanzando desde una casilla que toque agua. CAB/ARC/SIE (r>1)
        // no pasan esta puerta: su alcance manda, también desde el interior.
        if (seaTrade && !naval && r <= 1) {
          const isCoastal = HF.nbs(g, s).some(j => {
            const n = g.cells[j];
            return n && isWater(n);
          });
          if (!isCoastal) continue;
        }
        if (HF.hexDist(sc, t) > r) continue;
        if (r > best) { best = r; from = s; }
      }
      if (from == null) continue;
      const loot = car.kind === 'cargo' ? ((car.cargo && car.cargo.qty) || 0) : (car.gold || 0);
      const opt = { k: 'raid', from, loot, res: car.cargo ? car.cargo.res : 'gold', target: car.owner };
      const prev = out.get(cid);
      if (!prev) out.set(cid, opt);
      else if (prev.k === 'raid') { if (loot > (prev.loot || 0)) out.set(cid, opt); }
      else putAlt(out, cid, opt);
    }
  }

  function shipOptions(g, ci, u, out) {
    const gr = grid(g), c = g.cells[ci];
    unloadOptions(g, ci, u, out);
    const summer = seasonOf(g) === 1, winter = seasonOf(g) === 3;
    const barMove = HF.UNITS.BAR.move + (summer ? HF.CFG.seasons.summerShipMove : 0);
    let reach = null;
    if (u.mv > 0) {
      const dist = reach = new Map([[ci, 0]]), q = [ci];
      while (q.length) {
        const x = q.shift(), d = dist.get(x);
        if (d >= barMove) continue;
        for (const y of gr.nb[x]) {
          const n = g.cells[y];
          if (dist.has(y) || !isWater(n)) continue;
          if (winter && n.t === T.RIO) continue;   // río helado: los barcos no navegan
          // Ningún convoy se atraviesa: ni enemigo, ni neutral ni propio.
          if (caravanAt(g, y)) continue;
          if (n.u) {
            if (n.u.owner === u.owner && n.u.type === 'BAR' && !n.u.cargo && !u.cargo && HF.CFG.fuseTypes.includes('BAR') && n.u.tier + u.tier <= (has(g.f[u.owner], 'ASCETIC_COMMUNE') ? HF.CFG.fuseMaxAscetic : HF.CFG.fuseMax)) out.set(y, { k: 'fuse' });
            continue;
          }
          dist.set(y, d + 1); out.set(y, { k: 'move' }); q.push(y);
        }
      }
    }
    if (u.at > 0) {
      for (const y of gr.nb[ci]) {
        const n = g.cells[y];
        if (winter && n.t === T.RIO) continue;
        if (n.u && n.u.owner !== u.owner && n.u.type === 'BAR') { const A = HF.UNITS.BAR.atk + u.tier - 1, D = HF.defenseAt(g, y); out.set(y, { k: 'atk', A, D, ok: beats(g, u, A, D), from: ci, cost: 1 }); }
      }
      for (const d of gr.list) {
        const t = g.cells[d.i];
        if (t.i !== ci && HF.hexDist(c, t) <= HF.UNITS.BAR.shoot && t.u && t.u.owner !== u.owner && t.u.type !== 'BAR') out.set(t.i, { k: 'shoot' });
      }
      // Urca enemiga o neutral: el barco de guerra la aborda desde su casilla o
      // desde cualquier agua alcanzable.
      const sources = [ci].concat(reach ? [...reach.keys()].filter(k => k !== ci && !g.cells[k].u && !caravanAt(g, k)) : []);
      tradeRaidOptions(g, c, u, out, sources);
    }
  }

  // Mapa destino -> opción para la unidad en ci
  HF.options = function (g, ci) {
    const c = g.cells[ci], u = c.u, out = new Map();
    if (!u || !readyU(u)) return out;
    if (u.type === 'BAR') { shipOptions(g, ci, u, out); return out; }
    if (u.mv > 0 && HF.CFG.shipCarry) {
      for (const y of grid(g).nb[ci]) {
        const n = g.cells[y];
        if (isWater(n) && n.u && n.u.owner === u.owner && n.u.type === 'BAR' && !n.u.cargo && !caravanAt(g, y)) out.set(y, { k: 'board' });
      }
    }
    const f = g.f[u.owner], gr = grid(g);
    const maxFuse = has(f, 'ASCETIC_COMMUNE') ? HF.CFG.fuseMaxAscetic : HF.CFG.fuseMax, fuseTypes = HF.CFG.fuseTypes;
    const thal = has(f, 'CIV_TYPE_THALASSOCRACY');
    const range = u.mv > 0 ? unitRange(g, u, c) : 0;
    // Presupuesto en cuartos de PA: una arista camino->camino cuesta 0.25.
    const budget = Math.max(0, Math.round(range * 4));
    const roadStep = Math.max(1, Math.round((HF.CFG.roads.fastCost || .25) * 4));
    const dist = new Map([[ci, 0]]), term = new Set();
    const buckets = Array.from({ length: budget + 1 }, () => []);
    buckets[0].push(ci);
    for (let cost = 0; cost <= budget; cost++) {
      const list = buckets[cost];
      for (let bi = 0; bi < list.length; bi++) {
        const x = list[bi];
        if (dist.get(x) !== cost || term.has(x)) continue;
        const xRoad = isRoad(g.cells[x]);
        for (const y of gr.nb[x]) {
          const n = g.cells[y];
          if (!canStep(u, n, f)) continue;
          // CIV_TYPE_THALASSOCRACY: también se navega por agua neutral a 1 paso
          const sea = thal && isWater(n) && (n.o === u.owner || n.o === -1);
          if (u.type === 'SIE' && n.t === T.RIO && !isRoad(n) && !n.br) continue;
          // Misión de ingeniero: puede pisar ríos y montañas NEUTRALES para
          // tender un puente, sin conquistarlas (el terreno muta, no el dueño).
          const engMission = u.type === 'ENG' && n.o === -1 && !n.u &&
            (n.t === T.RIO || n.t === T.MONTANA) && !n.br;
          // La "autopista" solo existe dentro de la red: el paso cuesta 1/4
          // cuando se va de una construcción (camino, campamento, pueblo,
          // bastión o ciudad) a otra. Desde campo abierto se paga un paso
          // completo, de modo que un edificio aislado no alarga el alcance;
          // un campamento en mitad de la red tampoco rompe la marcha.
          const step = (u.retreat > 0) ? 4 : (xRoad && isRoad(n) ? roadStep : 4);
          const nd = cost + step;
          if (nd > budget) continue;
          // El Ingeniero opera en río y montaña sin quedar atascado; el resto
          // ni siquiera puede entrar sin camino.
          const slow = u.type !== 'ENG' && (((n.t === T.RIO && !sea) || n.t === T.MONTANA) && !isRoad(n) && !n.br) ||
            (u.type === 'CAB' && n.t === T.COLINA && !isRoad(n) && !has(f, 'CIV_TYPE_NOMAD') && !has(f, 'TACTIC_MOBILE_WAR'));
          if (n.u && n.u.owner === u.owner) {
            // Tropa aliada: no es un muro y tampoco debe bloquear aunque esté
            // sobre una casilla que aún no sea nuestra. Se paga el coste del
            // terreno/camino, se explora detrás y no se puede terminar encima.
            const old = dist.get(y);
            if (old === undefined || old > nd) {
              dist.set(y, nd);
              if (!slow) buckets[nd].push(y);
            }
            if (fuseTypes.includes(u.type) && n.u.type === u.type && y !== ci) {
              // B1.1.2 · PRAETORIAN_GUARD: dos Tier 3 propios se funden en Tier 4
              const elite = has(f, 'PRAETORIAN_GUARD') && !has(f, 'ASCETIC_COMMUNE') && u.type === 'INF' && u.tier === 3 && n.u.tier === 3 && pretorianCount(g, u.owner) < HF.CFG.doctrine.pretorianMax;
              if (elite) out.set(y, { k: 'fuse', elite: true });
              else if (n.u.tier + u.tier <= maxFuse) out.set(y, { k: 'fuse' });
            }
            continue;   // nunca out.set(y,{k:'move'}) sobre un aliado
          }
          // Un enemigo sigue bloqueando por completo.
          if (n.u) continue;
          // Los convoyes ocupan su hexágono: no se atraviesan, se asaltan.
          if (caravanAt(g, y)) continue;
          if (!sea && n.o !== u.owner && !engMission) continue;
          const old = dist.get(y);
          if (old !== undefined && old <= nd) continue;
          dist.set(y, nd);
          if (n.b === B.ARBOL) { out.set(y, { k: 'chop' }); continue; }
          out.set(y, { k: 'move' });
          if (slow) term.add(y); else buckets[nd].push(y);
        }
      }
    }
    // ataques: desde la casilla actual o desde cualquiera alcanzable (consume movimiento)
    const rng = atkRange(g, u);
    // Puntos de lanzamiento del asalto: la casilla propia y las alcanzables
    // libres. Nunca una casilla ocupada —aliada o no—: la unidad no puede
    // colocarse físicamente encima de un aliado para golpear.
    const launch = u.at > 0 ? [ci, ...[...dist.keys()].filter(k =>
      k !== ci && !term.has(k) && !g.cells[k].u &&
      out.get(k) && out.get(k).k === 'move'
    )] : [];
    for (const from of launch) {
      const stack = [[from, 0, -1, true]];
      while (stack.length) {
        const [x, d, dir, straight] = stack.pop();
        if (d >= rng) continue;
        gr.nb[x].forEach(y => {
          const n = g.cells[y];
          // Un convoy ocupa el hexágono: no se conquista ni se atraviesa, solo
          // se saquea (la opción de asalto la añade tradeRaidOptions).
          if (caravanAt(g, y)) return;
          // Una casilla con un aliado queda fuera del asalto: no se le puede
          // atacar ni sirve de escalón (la unidad acabaría encima de él).
          if (n.u && n.u.owner === u.owner) return;
          if ((n.o === u.owner && !(n.u && n.u.owner !== u.owner)) || !canStep(u, n, f)) return;
          if (n.burn > 0 && n.o !== u.owner) return;      // A3.3.2 · SCORCHED_EARTH: cenizas no capturables
          if (u.type === 'SIE' && n.t === T.RIO && !isRoad(n) && !n.br) return;
          const dirY = dirBetween(g, x, y);
          const st = d === 0 ? true : (straight && dirY === dir);
          const lvl = d + 1;
          const charge = u.type === 'CAB' && lvl === 2 && st && g.cells[x].t === T.LLANO && n.t === T.LLANO;
          const A = attackOf(g, u, charge, n, from), D = HF.defenseAt(g, y);
          const prev = out.get(y);
          const cand = { k: 'atk', A, D, ok: beats(g, u, A, D), from, cost: lvl };
          // sin movimiento solo puede destruir unidades enemigas (no puede ocupar casillas vacías)
          if ((u.mv > 0 || n.u) && (!prev || (prev.k === 'atk' && ((!prev.ok && cand.ok) || (prev.ok === cand.ok && cand.cost < prev.cost))))) {
            if (!prev || prev.k === 'atk') out.set(y, cand);
          }
          if (!n.u && lvl < rng) stack.push([y, lvl, dirY, st]);
        });
      }
    }
    // disparos
    if ((u.type === 'ARC' || u.type === 'SIE') && u.at > 0) {
      const sr = u.type === 'ARC' ? (c.t === T.COLINA ? HF.UNITS.ARC.shootHill : HF.UNITS.ARC.shoot) : HF.UNITS[u.type].shoot;
      for (const d of gr.list) {
        const t = g.cells[d.i];
        if (t.i === ci || HF.hexDist(c, t) > sr) continue;
        if (t.u && t.u.owner !== u.owner) out.set(t.i, { k: 'shoot' });
        else if (u.type === 'SIE' && !t.u && t.o !== u.owner && isSettle(t.b)) out.set(t.i, { k: 'siege' });
      }
    }
    // Asalto de comercio: cualquier tropa con ataque disponible puede cortar
    // las líneas de suministro enemigas. Contra urcas: INF/ENG cuerpo a
    // cuerpo desde la costa, CAB a 2 (3 con guerra móvil) también desde el
    // interior, arqueros/asedio a su alcance de disparo y el barco de guerra
    // abordando a 1 (ver tradeStrikeRange).
    tradeRaidOptions(g, c, u, out, launch);
    doctrineOptions(g, ci, c, u, f, out);
    engineerOptions(g, ci, c, u, f, out);
    return out;
  };

  // ---------- doctrinas: opciones adicionales ----------
  function pretorianCount(g, owner) {
    let n = 0;
    for (const c of g.cells) {
      if (!c || !c.u || c.u.owner !== owner) continue;
      if (c.u.type === 'INF' && c.u.tier >= HF.CFG.doctrine.pretorianTier) n++;
      if (c.u.cargo && c.u.cargo.type === 'INF' && c.u.cargo.tier >= HF.CFG.doctrine.pretorianTier) n++;
    }
    return n;
  }
  function wonderOf(g, f) {
    for (const c of g.cells) if (c && c.o === f.id && c.wonder) return c;
    return null;
  }
  function needsLastStand(g, u, ci) {
    const t = g.cells[ci];
    return !!(t && t.b === B.CIUDAD && t.u && t.o >= 0 && t.o !== u.owner &&
      t.lastStandTurn !== g.turn && has(g.f[t.o], 'LAST_STAND_FORT'));
  }
  // añade una acción sin pisar la que ya ocupa el destino: la UI ofrece alternativas
  function putAlt(out, i, opt) {
    const cur = out.get(i);
    if (!cur) { out.set(i, opt); return; }
    if (!cur.alt) cur.alt = [];
    if (!cur.alt.some(a => a.k === opt.k)) cur.alt.push(opt);
  }
  function doctrineOptions(g, ci, c, u, f, out) {
    const gr = grid(g), D = HF.CFG.doctrine;
    // B3.1.3 · PHOSPHORUS_FIRE: los arqueros pueden incendiar bosques enemigos
    if (u.type === 'ARC' && u.at > 0 && has(f, 'PHOSPHORUS_FIRE')) {
      const sr = c.t === T.COLINA ? HF.UNITS.ARC.shootHill : HF.UNITS.ARC.shoot;
      for (const d of gr.list) {
        const t = g.cells[d.i];
        if (t.i === ci || t.b !== B.ARBOL || t.o < 0 || t.o === u.owner || t.fire > 0) continue;
        if (HF.hexDist(c, t) > sr) continue;
        putAlt(out, t.i, { k: 'fire', from: ci });
      }
    }
    // B3.2.2 · CALTROP_SNARE: trampa invisible en una casilla neutra contigua
    if ((u.type === 'INF' || u.type === 'ENG') && u.at > 0 && has(f, 'CALTROP_SNARE')) {
      const prov = HF.provOf(g, f, c), st = stockOf(f, prov), cost = D.caltropCost;
      if (st && st.gold >= cost.gold) {
        for (const y of gr.nb[ci]) {
          const n = g.cells[y];
          if (n.o !== -1 || n.u || n.trap != null || isSettle(n.b) || isWater(n) || n.burn > 0 || n.fire > 0 || !canStep(u, n, f)) continue;
          putAlt(out, y, { k: 'trap', from: ci, prov, cost });
        }
      }
    }
    // A3.1.2 · PACKABLE_YURTS: desmontar el campamento propio
    if (c.b === B.CAMPAMENTO && c.o === u.owner && u.at > 0 && has(f, 'PACKABLE_YURTS')) out.set(ci, { k: 'pack_camp' });
    // C3.1.1 · HOSTILE_TAKEOVER: sobornar un pueblo o bastión enemigo contiguo
    if (u.at > 0 && has(f, 'HOSTILE_TAKEOVER')) {
      const prov = HF.provOf(g, f, c), st = stockOf(f, prov), cost = D.takeoverCost;
      if (st && st.gold >= cost.gold) {
        for (const y of gr.nb[ci]) {
          const n = g.cells[y];
          if (n.o < 0 || n.o === u.owner || n.cap || (n.b !== B.PUEBLO && n.b !== B.BASTION)) continue;
          putAlt(out, y, { k: 'takeover', from: ci, prov, cost });
        }
      }
    }
    // C2.1.1 · PYRAMID_STAND_15T: erigir la pirámide sobre un bastión propio
    if (has(f, 'PYRAMID_STAND_15T') && u.at > 0 && c.o === u.owner && c.b === B.BASTION && !c.wonder && !wonderOf(g, f)) {
      const prov = HF.provOf(g, f, c), st = stockOf(f, prov), cost = D.wonderCost;
      if (st && st.gold >= cost.gold) out.set(ci, { k: 'wonder', prov, cost });
    }
    // B3.3.3 · LAST_STAND_FORT: marcar los asaltos que la guarnición absorberá
    for (const [i, o] of out) if (o.k === 'atk' && o.ok && needsLastStand(g, u, i)) o.lastStand = true;
  }
  // ---------- ingeniero y puentes ----------
  // El puente es una mutación del TERRENO (c.br), no un edificio: sobrevive al
  // cambio de dueño, la ve todo el mundo y cualquiera puede cruzarlo o
  // destruirlo. Se construye con el ingeniero encima de un río o montaña sin
  // edificio; la demolición la ejecutan ingenieros (encima) o asedio (a rango).
  function engineerOptions(g, ci, c, u, f, out) {
    const E = HF.CFG.engineer;
    if (!E || !E.bridge) return;
    if (u.type === 'ENG' && u.at > 0) {
      if (c.br) {
        if (E.bridge.demolish.indexOf('ENG') >= 0) putAlt(out, ci, { k: 'unbridge', from: ci });
      } else if (!c.b && E.bridge.terrains.indexOf(c.t) >= 0 && (c.o === u.owner || c.o === -1)) {
        const prov = HF.provOf(g, f, c);
        putAlt(out, ci, { k: 'bridge', prov, cost: E.bridge.cost });
      }
    }
    if (u.type === 'SIE' && u.at > 0 && E.bridge.demolish.indexOf('SIE') >= 0) {
      const sr = c.t === T.COLINA ? HF.UNITS.SIE.shootHill : HF.UNITS.SIE.shoot;
      for (const d of grid(g).list) {
        const t = g.cells[d.i];
        if (!t || !t.br || t.i === ci) continue;
        if (HF.hexDist(c, t) > sr) continue;
        putAlt(out, t.i, { k: 'unbridge', from: ci });
      }
    }
  }
  function dirBetween(g, a, b) { return grid(g).nb[a].indexOf(b); }

  function snap(g) {
    // Las facciones llevan Maps (threatMap/trustScores) que JSON convertiría en
    // {} sin avisar: se guardan como objetos con claves numéricas y HF.undo los
    // reconstruye con HF.Diplomacy.ensure. Sin esto, tras deshacer una acción
    // la IA diplomática recibía objetos planos y lanzaba
    // "enemy.diplomacy.threatMap?.get is not a function" al cerrar el turno.
    const facs = (g.f || []).map(f => HF.Diplomacy && HF.Diplomacy.plainFaction
      ? HF.Diplomacy.plainFaction(f) : f);
    g.undo.push(JSON.stringify({
      cells: g.cells.map(c => c && stripCell(c)), f: facs, stat: g.stat,
      fogMap: g.fogMap ? Array.from(g.fogMap) : null, rl: g.replayLog ? g.replayLog.length : null,
      bl: Array.isArray(g.bankOps) ? g.bankOps.length : null
    }));
    if (g.undo.length > 30) g.undo.shift();
  }
  HF.snap = snap;
  function stripCell(c) { const o = Object.assign({}, c); return o; }
  HF.canUndo = g => g.undo.length > 0 && !g.over;
  HF.undo = g => {
    if (!HF.canUndo(g)) return false;
    const s = JSON.parse(g.undo.pop());
    g.cells = s.cells; g.f = s.f; g.stat = s.stat;
    if (HF.Diplomacy) {
      HF.Diplomacy.ensure(g);
      HF.Diplomacy.ensureCells(g);
    }
    if (s.fogMap) g.fogMap = Int8Array.from(s.fogMap);
    if (s.rl != null && g.replayLog) g.replayLog.length = s.rl;
    if (s.bl != null && Array.isArray(g.bankOps)) g.bankOps.length = s.bl;
    HF.supply(g); HF.updateFog(g);
    return true;
  };
  const noUndo = g => { g.undo.length = 0; };

  function kill(g, c, byHuman) {
    if (c.u && c.u.owner === 0) g.stat.lost += 1 + (c.u.cargo ? 1 : 0);
    if (c.u && byHuman) g.stat.kills += 1 + (c.u.cargo ? 1 : 0);
    c.u = null;
  }

  function actRaw(g, from, to, kind) {
    if (g.over) return { ok: false, msg: 'Partida terminada' };
    const c = g.cells[from];
    let u = c.u;
    if (!u || u.owner !== g.cur) return { ok: false, msg: 'No es tu unidad' };
    let opt = HF.options(g, from).get(to);
    if (!opt) return { ok: false, msg: 'Destino no válido' };
    // acción alternativa elegida en la UI (trampa, incendio, soborno...)
    if (kind && kind !== opt.k) {
      const alt = opt.alt && opt.alt.find(a => a.k === kind);
      if (!alt) return { ok: false, msg: 'Acción no disponible' };
      opt = alt;
    }
    // Asalto a caravana: no es un ataque normal, no mueve la unidad.
    if (opt.k === 'raid') {
      const human = !!(g.f[u.owner] && g.f[u.owner].human);
      if (human) snap(g);
      const r = HF.raidCaravan(g, from, to, opt.from);
      if (r.ok) { HF.updateFog(g); HF.checkEnd(g); }
      return r;
    }
    // Defensa en profundidad: el hexágono de un convoy no se ocupa nunca.
    if ((opt.k === 'move' || opt.k === 'atk' || opt.k === 'chop') && caravanAt(g, to)) {
      return { ok: false, msg: 'Un convoy ocupa esa casilla: asáltalo para despejarla' };
    }
    const t = g.cells[to], f = g.f[u.owner], D = HF.CFG.doctrine;
    const human = f.human;
    // si desembarca, la unidad que actúa es la carga y el barco se queda en su casilla
    const shipU = opt.ship ? u : null;
    if (shipU) u = shipU.cargo;
    // Nunca se asalta una casilla con una unidad aliada: evita el fuego amigo
    // y que el atacante acabe físicamente colocado encima de su aliado.
    if (opt.k === 'atk' && t.u && t.u.owner === u.owner) return { ok: false, msg: 'No puedes asaltar una casilla ocupada por un aliado' };
    const vacate = () => { if (shipU) shipU.cargo = null; else c.u = null; };
    if (opt.k === 'board') {
      if (human) snap(g);
      t.u.cargo = u; c.u = null; u.mv = 0;
      bastionFire(g, to, u);
    } else if (opt.k === 'move') {
      if (human) snap(g);
      const wasOwn = c.o === u.owner, safe = t.o === u.owner;
      t.u = u; vacate(); u.mv = u.mv > 1 ? u.mv - 1 : 0; u.retreat = 0;
      visitTomb(g, u, t, f);
      if (u.type === 'SIE') u.at = 0;
      // A3.3.2 · SCORCHED_EARTH: retirarse de una casilla propia hacia territorio seguro la deja en cenizas
      if (has(f, 'SCORCHED_EARTH') && wasOwn && safe && !isSettle(c.b) && !isWater(c)) {
        c.burn = D.scorchedTurns;
        if (human) ev(g, c.i, 'Tierra quemada: cenizas ' + D.scorchedTurns + ' turnos', 'good');
      }
      if (!triggerTrap(g, to, u)) bastionFire(g, to, u);
    } else if (opt.k === 'chop') {
      if (human) snap(g);
      t.u = u; vacate(); t.b = B.NINGUNO;
      addWood(g, f, t, chopWood(f)); u.mv = 0; u.retreat = 0;
      visitTomb(g, u, t, f);
      if (!triggerTrap(g, to, u)) bastionFire(g, to, u);
    } else if (opt.k === 'fuse') {
      if (human) snap(g);
      const DU = HF.UNITS[t.u.type];
      // Coste real de las dos unidades ANTES de fundirlas (con doctrinas y
      // carga del barco incluidas) para poder anunciar el cambio exacto.
      const foodBefore = cellUp(f, t, 'up') + cellUp(f, c, 'up');
      const goldBefore = cellUp(f, t, 'upGold') + cellUp(f, c, 'upGold');
      if (opt.elite) { t.u.tier = D.pretorianTier; t.u.elite = 1; }
      else t.u.tier += u.tier;
      t.u.mv = 0; t.u.at = Math.min(t.u.at, u.at); c.u = null;
      // El consumo se refleja EN EL ACTO y con los valores REALES (unitUpkeep
      // aplica ASCETIC_COMMUNE, KNIGHTLY_ORDER, etc.), no con la tabla cruda:
      // si la doctrina abarata la unidad, el aviso no puede prometer un coste
      // que el HUD nunca va a descontar.
      const foodNow = unitUpkeep(f, t.u, 'up') + (t.u.cargo ? unitUpkeep(f, t.u.cargo, 'up') : 0);
      const goldNow = unitUpkeep(f, t.u, 'upGold') + (t.u.cargo ? unitUpkeep(f, t.u.cargo, 'upGold') : 0);
      const dFood = foodNow - foodBefore, dGold = goldNow - goldBefore;
      const delta = (dFood || dGold)
        ? 'el ejército paga ' + (dFood >= 0 ? '+' : '') + dFood + ' comida' + (dGold ? ' y ' + (dGold >= 0 ? '+' : '') + dGold + ' oro' : '')
        : 'el ejército no paga más que antes';
      ev(g, to, (opt.elite ? 'Pretoriano forjado (Tier 4)' : 'Fusión: ' + DU.name + ' N' + t.u.tier) +
        ' · paga ' + foodNow + ' comida y ' + goldNow + ' oro/turno · ' + delta, human ? 'good' : 'bad');
    } else if (opt.k === 'atk') {
      // B3.3.3 · LAST_STAND_FORT: el primer asalto que supera la defensa es absorbido
      if (opt.lastStand) {
        if (human) snap(g); else noUndo(g);
        if (t.u) { t.u.tier = 1; t.u.elite = 0; }
        t.lastStand = 1; t.lastStandTurn = g.turn;
        u.at = 0; u.mv = 0;
        ev(g, to, 'Último Bastión: la guarnición resiste con Defensa 1', human ? 'bad' : 'good');
        HF.updateFog(g); HF.checkEnd(g);
        return { ok: true, kind: 'atk', held: true };
      }
      if (!opt.ok) return { ok: false, msg: 'Defensa ' + opt.D + ' ≥ ataque ' + opt.A };
      if (!t.u && human) snap(g); else noUndo(g);
      const wasOwner = t.o, wasCap = t.cap, wasCity = t.b === B.CIUDAD, naval = u.type === 'BAR';
      // Sin movimiento restante, o atacando a distancia, destruye al defensor
      // pero no se teletransporta a su casilla: las líneas de unidades siguen
      // bloqueando el avance.
      const stay = !shipU && (u.mv <= 0 || HF.hexDist(c, t) > 1) && !!t.u;
      // B2.1.1 · PARTHIAN_RETREAT: el jinete dispara a distancia y NO avanza a la casilla
      const shot = !stay && !!t.u && u.type === 'CAB' && HF.hexDist(c, t) > 1 && has(f, 'PARTHIAN_RETREAT');
      if (t.u) {
        // B1.2.2 · VANGUARD_SACRIFICE: matar un recluta desgasta al agresor hasta el fin del turno
        if ((t.u.type === 'INF' || t.u.type === 'ENG') && t.u.tier === 1 && t.u.owner >= 0 && has(g.f[t.u.owner], 'VANGUARD_SACRIFICE')) {
          u.debuff = D.vanguardDebuff; u.debuffTurn = g.turn;
          ev(g, to, 'Sacrificio de vanguardia: el atacante pierde ' + D.vanguardDebuff + ' de ataque', t.u.owner === 0 ? 'good' : 'bad');
        }
        kill(g, t, human);
      }
      if (stay) { u.at = 0; u.mv = 0; t.deg = 0; checkElim(g); HF.updateFog(g); HF.checkEnd(g); return { ok: true, kind: 'atk' }; }
      if (shot) {
        // disparo ecuestre: muere el defensor, el jinete se queda y puede retroceder
        u.at = 0; t.deg = 0;
        parthianRetreat(g, u, from);
        checkElim(g); HF.updateFog(g); HF.checkEnd(g);
        return { ok: true, kind: 'atk', shot: true };
      }
      t.u = u; vacate(); u.at = 0; if (opt.from !== from || shipU) u.mv = 0; u.retreat = 0;
      visitTomb(g, u, t, f);
      let chopped = false;
      if (!naval && t.b === B.ARBOL) { t.b = B.NINGUNO; chopped = true; }
      const trapped = triggerTrap(g, to, u);
      if (!trapped) {
        if (!naval && wasOwner !== u.owner) {
          t.conq = wasOwner >= 0 || t.conq;
          if (wasOwner === 0) g.stat.lost++;
          if (human) g.stat.captured++;
          t.o = u.owner; t.cap = 0; t.noCamp = 0;
          refreshNapLocks(g, 'conquista.napLocks');
          // Fase 2 (inflación): absorber territorio rival arranca la
          // reconversión; expandirse a neutral, no.
          if (wasOwner >= 0 && HF.configInflacion && HF.configInflacion.enabled)
            t.reconversionRestante = HF.configInflacion.reconversionTurnosBase;
          t.lastStand = 0; t.lastStandTurn = -1; g._trade = null;
          // el monumento profanado deja de contar para su dueño
          if (t.wonder) { t.wonder = 0; if (wasOwner >= 0) g.f[wasOwner].wonderTurns = 0; }
          ev(g, to, human ? 'Casilla conquistada' : 'Casilla perdida', human ? 'good' : 'bad');
        }
        t.deg = 0;
        const cuts = HF.supply(g);
        if (chopped) addWood(g, f, t, chopWood(f));
        if (human) g.stat.cuts += cuts;
        // A2.3.1 · SACRED_SWAMP: entrar en el río sagrado agota allí el turno
        let swampLock = false;
        if (!naval && t.t === T.RIO && wasOwner >= 0 && wasOwner !== u.owner && has(g.f[wasOwner], 'SACRED_SWAMP')) {
          u.mv = 0; u.at = 0; swampLock = true;
          ev(g, to, 'Marismas sagradas: la unidad queda atascada', human ? 'bad' : 'good');
        }
        // C1.1.1 · DECAPITATION_STRIKE
        if (!naval && has(f, 'DECAPITATION_STRIKE') && wasCap && wasCity && wasOwner >= 0 && wasOwner !== u.owner) decapitate(g, wasOwner);
        checkElim(g);
        // B2.1.1 · PARTHIAN_RETREAT (el pantano sagrado anula la retirada)
        if (!swampLock) parthianRetreat(g, u, to);
      } else if (chopped) addWood(g, f, t, chopWood(f));
      if (!trapped) bastionFire(g, to, u);
    } else if (opt.k === 'shoot') {
      noUndo(g);
      t.deg = (t.deg || 0) + (has(f, 'CHISEL_TIP_ARROWS') ? HF.CFG.combat.shootDegChisel : HF.CFG.combat.shootDeg); t.degBy = u.owner; u.at = 0;
      parthianRetreat(g, u, from);
    } else if (opt.k === 'siege') {
      noUndo(g);
      const downs = HF.CFG.siegeDowngrade;
      t.b = downs[t.b]; if (t.b === B.CIUDAD || !t.b) t.cap = 0; u.at = 0; g._trade = null;
      if (t.wonder && t.b !== B.BASTION) { t.wonder = 0; if (t.o >= 0) g.f[t.o].wonderTurns = 0; }
      const cuts = HF.supply(g); if (human) g.stat.cuts += cuts;
      checkElim(g);
    } else if (opt.k === 'fire') {
      // B3.1.3 · PHOSPHORUS_FIRE
      noUndo(g);
      t.b = B.NINGUNO; t.fire = D.phosphorusBurn; t.tomb = 0; u.at = 0;
      if (t.u) {
        const v = t.u;
        let dest = null;
        for (const j of HF.nbs(g, to)) {
          const x = g.cells[j];
          if (!x.u && !isWater(x) && !(x.fire > 0) && !(x.burn > 0) && (x.o === v.owner || x.o === -1) && canStep(v, x, g.f[v.owner])) { dest = x; break; }
        }
        if (dest) { dest.u = v; t.u = null; }
        else { if (v.owner === 0) g.stat.lost += 1 + (v.cargo ? 1 : 0); t.u = null; }
      }
      ev(g, to, 'Fuego de fósforo: el bosque arde', human ? 'good' : 'bad');
    } else if (opt.k === 'trap') {
      // B3.2.2 · CALTROP_SNARE
      if (human) snap(g); else noUndo(g);
      if (!costOk(stockOf(f, opt.prov), opt.cost)) return { ok: false, msg: 'Oro insuficiente en la provincia' };
      pay(f, opt.prov, opt.cost);
      t.trap = f.id; t.trapTurn = g.turn; t.tomb = 0;
      u.mv = 0; u.at = 0;
      if (human) ev(g, to, 'Trampa colocada', 'good');   // la trampa es invisible para el rival
    } else if (opt.k === 'pack_camp') {
      // A3.1.2 · PACKABLE_YURTS
      if (human) snap(g);
      if (t.b !== B.CAMPAMENTO) return { ok: false, msg: 'No hay campamento que empacar' };
      t.b = B.NINGUNO; t.cap = 0; t.noCamp = 1; g._trade = null;   // reubicar no regala otro campamento
      u.at = 0; u.mv = 0;
      HF.supply(g);
      // la madera se devuelve después de recalcular provincias (puede ir a otra conectada)
      addWood(g, f, t, D.packRefund);
      if (human) ev(g, to, 'Campamento empacado: +' + D.packRefund + ' madera', 'good');
    } else if (opt.k === 'takeover') {
      // C3.1.1 · HOSTILE_TAKEOVER
      if (human) snap(g); else noUndo(g);
      if (!costOk(stockOf(f, opt.prov), opt.cost)) return { ok: false, msg: 'Oro insuficiente en la provincia conectada' };
      const wasOwner = t.o;
      pay(f, opt.prov, opt.cost);
      if (t.u) kill(g, t, human);
      t.o = u.owner; t.cap = 0; t.conq = true; t.deg = 0; t.tomb = 0; t.noCamp = 0; g._trade = null;
      refreshNapLocks(g, 'takeover.napLocks');
      // Fase 2 (inflación): al absorber un territorio rival arranca la reconversión.
      if (HF.configInflacion && HF.configInflacion.enabled) t.reconversionRestante = HF.configInflacion.reconversionTurnosBase;
      // Telemetría de inicio de reconversión (no rompe el juego si falla).
      if (HF.telemetry && typeof HF.telemetry.reportEvent === 'function') {
        try {
          HF.telemetry.reportEvent('inflacion_reconversion_start', {
            cell: t.i, turn: g.turn, faction: u.owner,
            reconversionRestante: t.reconversionRestante
          });
        } catch (e) { /* la telemetría nunca rompe el juego */ }
      }
      t.lastStand = 0; t.lastStandTurn = -1;
      if (t.wonder) { t.wonder = 0; if (wasOwner >= 0) g.f[wasOwner].wonderTurns = 0; }
      u.at = 0; u.mv = 0;
      if (human) g.stat.captured++;
      HF.supply(g); checkElim(g);
      ev(g, to, 'OPA hostil: casilla comprada', human ? 'good' : 'bad');
    } else if (opt.k === 'wonder') {
      // C2.1.1 · PYRAMID_STAND_15T
      if (human) snap(g); else noUndo(g);
      if (!costOk(stockOf(f, opt.prov), opt.cost)) return { ok: false, msg: 'Oro insuficiente en la provincia' };
      pay(f, opt.prov, opt.cost);
      t.wonder = 1; t.wonderAt = g.turn;
      f.wonderCell = t.i; f.wonderTurns = 0;
      u.at = 0; u.mv = 0;
      if (human) ev(g, to, 'Pirámide erigida: resiste ' + D.wonderStandTurns + ' turnos', 'good');
    } else if (opt.k === 'bridge') {
      // El ingeniero tiende un puente sobre el río/montaña que pisa. Mutación
      // permanente del terreno: no cambia el dueño de la casilla.
      if (!HF.CFG.engineer || u.type !== 'ENG') return { ok: false, msg: 'Solo un ingeniero puede construir puentes' };
      if (t.u !== u) return { ok: false, msg: 'El ingeniero debe estar sobre la casilla' };
      if (t.br) return { ok: false, msg: 'Ya hay un puente en esta casilla' };
      if (t.b) return { ok: false, msg: 'La casilla ya tiene una construcción' };
      if ((HF.CFG.engineer.bridge.terrains || []).indexOf(t.t) < 0) return { ok: false, msg: 'Solo se puede construir sobre río o montaña' };
      if (t.o !== u.owner && t.o !== -1) return { ok: false, msg: 'No puedes construir en territorio enemigo' };
      if (HF.CFG.engineer.singleTier) t.u.tier = 1;
      if (!costOk(stockOf(f, opt.prov), opt.cost)) return { ok: false, msg: 'Recursos insuficientes en la provincia' };
      if (human) snap(g); else noUndo(g);
      pay(f, opt.prov, opt.cost);
      t.br = 1; t.brOwner = u.owner; t.brTurn = g.turn;
      u.mv = 0; u.at = 0; g._trade = null;
      if (human) ev(g, to, 'Puente construido: río/montaña transitable para todos', 'good');
    } else if (opt.k === 'unbridge') {
      // Demolición: un ingeniero encima o una catapulta a distancia. El puente
      // vuelve a ser río/montaña intransitable para las tropas normales.
      if (!t.br) return { ok: false, msg: 'No hay puente que destruir' };
      if (u.type === 'ENG') {
        if (from !== to) return { ok: false, msg: 'El ingeniero debe estar sobre el puente' };
      } else if (u.type === 'SIE') {
        const sr = c.t === T.COLINA ? HF.UNITS.SIE.shootHill : HF.UNITS.SIE.shoot;
        if (HF.hexDist(c, t) > sr) return { ok: false, msg: 'El puente está fuera de alcance' };
      } else {
        return { ok: false, msg: 'Esta unidad no puede destruir puentes' };
      }
      if (human) snap(g); else noUndo(g);
      t.br = 0; delete t.brOwner; delete t.brTurn;
      u.at = 0; if (u.type === 'ENG') u.mv = 0;
      g._trade = null;
      if (human) ev(g, to, 'Puente destruido: el paso vuelve a estar cortado', 'good');
    }
    if (opt.k === 'shoot' && t.u) { t.deg = Math.max(t.deg, 1); }
    HF.updateFog(g);
    HF.checkEnd(g);
    return { ok: true, kind: opt.k };
  }
  // Grabador determinista: solo las acciones exitosas entran al log.
  HF.act = function (g, from, to, kind) {
    // DIPLOMACIA: Validar canAttack antes de cualquier acción militar
    // kind puede ser 'atk' (ataque), 'move' (movimiento a casilla enemiga), etc.
    if (kind === 'atk' || kind === 'move') {
      const cFrom = g.cells[from];
      const cTo = g.cells[to];
      if (cFrom && cTo && cFrom.u) {
        const attacker = cFrom.u.owner;
        const defender = cTo.o;
        // Verificar si es movimiento a casilla hostil (defensor diferente y no neutral)
        const isHostileMove = kind === 'move' && defender !== attacker && defender >= 0;
        const isAttack = kind === 'atk';
        if (isAttack || isHostileMove) {
          const check = HF.Diplomacy?.canAttack?.(g, attacker, defender, from, to);
          if (check && !check.allowed) {
            return { ok: false, reason: check.reason };
          }
        }
      }
    }
    const r = actRaw(g, from, to, kind);
    if (r && r.ok && g.replayLog && !g.noReplay) g.replayLog.push(kind ? [1, from, to, kind] : [1, from, to]);
    return r;
  };

  // ---------- doctrinas: efectos de resolución ----------
  // B2.1.1 · PARTHIAN_RETREAT: si hay una casilla propia libre al lado, conserva 1 paso de huida
  function parthianRetreat(g, u, pos) {
    if (!u || u.type !== 'CAB' || !has(g.f[u.owner], 'PARTHIAN_RETREAT')) return;
    const f = g.f[u.owner];
    for (const j of HF.nbs(g, pos)) {
      const x = g.cells[j];
      if (x.u || x.fire > 0 || x.o !== u.owner || !canStep(u, x, f)) continue;
      u.mv = HF.CFG.doctrine.parthianRetreatMv; u.retreat = 1;
      return;
    }
    u.mv = 0; u.retreat = 0;
  }
  // B3.2.2 · CALTROP_SNARE: el primer enemigo que pisa la casilla muere
  function triggerTrap(g, ci, u) {
    const t = g.cells[ci];
    if (t.trap == null || t.trap === u.owner) return false;
    t.trap = null; t.tomb = HF.CFG.doctrine.caltropTomb;
    if (u.owner === 0) g.stat.lost += 1 + (u.cargo ? 1 : 0);
    t.u = null;
    ev(g, ci, 'Trampa: ' + HF.UNITS[u.type].name + ' destruida', u.owner === 0 ? 'bad' : 'good');
    return true;
  }
  // B3.3.1 · WALL_EMBRASURES: el bastión dispara una vez por turno al enemigo que se detiene a 2 casillas
  function bastionFire(g, ci, u) {
    if (!u || u.owner == null) return;
    const t = g.cells[ci];
    for (const j of HF.nbs(g, ci)) {
      for (const k of HF.nbs(g, j)) {
        const b = g.cells[k];
        if (!b || b.b !== B.BASTION || b.o < 0 || b.o === u.owner) continue;
        if (b.firedTurn === g.turn || !has(g.f[b.o], 'WALL_EMBRASURES')) continue;
        if (HF.hexDist(b, t) !== 2) continue;
        b.firedTurn = g.turn;
        t.deg = Math.max(t.deg || 0, HF.CFG.doctrine.wallEmbrasuresDeg);
        // se atribuye al dueño del bastión: la degradación dura hasta que él vuelva a jugar
        t.degBy = b.o;
        ev(g, ci, 'Troneras de muralla: defensa degradada', u.owner === 0 ? 'bad' : 'good');
        return;
      }
    }
  }
  // C1.1.1 · DECAPITATION_STRIKE: la capital perdida desbanda todo el ejército rival
  function decapitate(g, victim) {
    const vf = g.f[victim];
    let n = 0;
    for (const c of g.cells) {
      if (!c || !c.u || c.u.owner !== victim) continue;
      if (victim === 0) g.stat.lost += 1 + (c.u.cargo ? 1 : 0);
      layTomb(c, c.u); c.u = null; n++;
    }
    if (n) ev(g, null, (vf ? vf.name : 'Rival') + ': decapitación, ' + n + ' tropas se desbandan', victim === 0 ? 'bad' : 'good');
  }

  // ---------- reclutar y construir ----------
  const costOk = (s, cost) => !!s && ['gold', 'food', 'wood'].every(k => !cost[k] || s[k] >= cost[k]);
  const pay = (f, comp, cost) => { for (const k of ['gold', 'food', 'wood']) if (cost[k]) f.stock[comp][k] -= cost[k]; syncTotals(f); };
  HF.affordAny = (g, f, cost) => Object.keys(f.stock || {}).some(k => costOk(f.stock[k], cost));
  HF.unitCost = (g, f, type) => {
    const c = Object.assign({}, HF.UNITS[type].cost);
    if (type === 'INF') {
      if (has(f, 'GOV_FEUDAL_NOBILITY')) { c.gold = HF.redondeoCoste(c.gold * .8); c.food = HF.redondeoCoste(c.food * .8); }
      if (has(f, 'MIL_LEVY_SWARM')) { c.gold = HF.redondeoCoste(c.gold / 2); c.food = HF.redondeoCoste(c.food / 2); }
    }
    // Fase 3 (inflación): multiplicador de coste de unidades
    return HF.aplicarCoste(c, f, 'unidades');
  };
  HF.buildCost = (g, f, b) => {
    const c = Object.assign({}, HF.BCOST[b]);
    if ((b === B.PUEBLO || b === B.CIUDAD) && has(f, 'SERFDOM_CHAIN')) c.wood = HF.redondeoCoste(c.wood / 2);
    // Fase 3 (inflación): multiplicador por categoría (caminos pesan menos)
    return HF.aplicarCoste(c, f, b === B.CAMINO ? 'caminos' : 'edificios');
  };
  const clampTier = t => Math.max(1, Math.min(3, t | 0 || 1));
  // El Ingeniero es nivel único: cualquier petición de tier superior se
  // resuelve como N1 (no existe N2/N3).
  const unitTier = (type, tier) => (type === 'ENG' && HF.CFG.engineer && HF.CFG.engineer.singleTier)
    ? 1 : clampTier(tier);
  // coste × rango para el reclutamiento directo de T2/T3
  HF.recruitCost = (g, f, type, tier) => {
    const c = HF.unitCost(g, f, type), n = unitTier(type, tier);
    for (const k in c) c[k] *= n;
    return c;
  };
  // casillas donde se puede reclutar y, para cada una, las provincias que podrían pagarlo
  function recruitScan(g, type, tier) {
    const f = g.f[g.cur], out = new Map(), def = HF.UNITS[type];
    if (!def) return out;
    const t = unitTier(type, tier);
    if (t > 2 && has(f, 'ASCETIC_COMMUNE')) return out;
    const gr = grid(g), srcs = g.cells.filter(c => c && c.o === f.id && c.sup && def.from.indexOf(c.b) >= 0);
    if (!srcs.length) return out;
    const cost = HF.recruitCost(g, f, type, t);
    for (const d of gr.list) {
      const c = g.cells[d.i];
      if (c.u || c.trap != null || c.burn > 0 || c.fire > 0) continue;   // trampas y cenizas bloquean el reclutamiento
      let comps;
      if (def.naval) {
        if (!isWater(c) || (seasonOf(g) === 3 && c.t === T.RIO)) continue;   // río helado
        comps = srcs.filter(s => gr.nb[c.i].indexOf(s.i) >= 0).map(s => s.comp);
      } else {
        const ownedOk = c.o === f.id && c.sup;
        // casilla neutral contigua a territorio propio abastecido
        const border = !ownedOk && c.o === -1 && gr.nb[c.i].some(j => { const m = g.cells[j]; return m && m.o === f.id && m.sup; });
        if ((!ownedOk && !border) || !canStep({ type }, c) || c.b === B.ARBOL || (!ownedOk && isSettle(c.b))) continue;
        const near = s => HF.hexDist(s, c) <= HF.CFG.recruitRadius;
        if (ownedOk) comps = srcs.some(s => s.comp === c.comp && near(s)) ? [c.comp] : [];
        else comps = gr.nb[c.i].map(j => g.cells[j]).filter(m => m && m.o === f.id && m.sup && srcs.some(s => s.comp === m.comp && near(s))).map(m => m.comp);
      }
      comps = Array.from(new Set(comps)).filter(k => costOk(stockOf(f, k), cost));
      if (comps.length) out.set(c.i, comps);
    }
    return out;
  }
  HF.recruitCells = (g, type, tier) => Array.from(recruitScan(g, type, tier).keys());
  HF.recruitScan = recruitScan;
  function recruitRaw(g, type, ci, comp, tier) {
    const f = g.f[g.cur], t = unitTier(type, tier);
    if (g.over) return { ok: false, msg: 'Partida terminada' };
    if (t > 2 && has(f, 'ASCETIC_COMMUNE')) return { ok: false, msg: 'El dogma ascético prohíbe el Tier 3' };
    const comps = recruitScan(g, type, t).get(ci);
    if (!comps || (comp != null && comps.indexOf(comp) < 0)) return { ok: false, msg: 'Casilla no válida o provincia sin recursos' };
    const cost = HF.recruitCost(g, f, type, t);
    if (f.human) snap(g);
    pay(f, comp != null ? comp : comps[0], cost);
    const c = g.cells[ci];
    c.u = { type, tier: t, owner: f.id, mv: 1, at: 1 };
    // El Ingeniero carga suministros al nacer: N turnos de autonomía si queda
    // incomunicado. Se guarda en la propia unidad para que viaje en el save.
    if (type === 'ENG' && HF.CFG.engineer) c.u.supply = HF.CFG.engineer.supplyTurns;
    c.tomb = 0;
    // reclutar en casilla neutral la ocupa y consume el movimiento
    if (!HF.UNITS[type].naval && c.o !== f.id) { c.o = f.id; c.cap = 0; c.u.mv = 0; g._trade = null; refreshNapLocks(g, 'recluta.napLocks'); HF.supply(g); }
    if (f.human) g.stat.recruited++;
    HF.updateFog(g);
    return { ok: true };
  }
  HF.recruit = function (g, type, ci, comp, tier) {
    const r = recruitRaw(g, type, ci, comp, tier);
    if (r && r.ok && g.replayLog && !g.noReplay) {
      const t = tier || 1;
      g.replayLog.push(t > 1 ? [3, type, ci, comp == null ? null : comp, t] : [3, type, ci, comp == null ? null : comp]);
    }
    return r;
  };
  HF.buildCells = function (g, b) {
    const f = g.f[g.cur], out = [], cost = HF.buildCost(g, f, b);
    for (const d of grid(g).list) {
      const c = g.cells[d.i];
      if (c.o !== f.id || !c.sup || !costOk(stockOf(f, c.comp), cost)) continue;
      if (c.burn > 0 || c.fire > 0 || c.trap != null) continue;   // cenizas, fuego o trampas: no se construye
      if (HF.BLEVEL[b] <= HF.BLEVEL[c.b || 0]) continue;
      if (BUILDABLE_LAND(c) || (b === B.CAMINO && c.t === T.RIO)) out.push(c.i);
    }
    return out;
  };
  function buildRaw(g, b, ci) {
    const f = g.f[g.cur];
    if (g.over || !HF.buildCells(g, b).includes(ci)) return { ok: false, msg: 'Casilla no válida o provincia sin recursos' };
    const cost = HF.buildCost(g, f, b);
    if (f.human) snap(g);
    pay(f, g.cells[ci].comp, cost);
    const c = g.cells[ci]; c.b = b;
    // Al fundar un pueblo o una ciudad recibe su nombre histórico (sin repetir
    // dentro de la partida).
    if ((b === B.PUEBLO || b === B.CIUDAD) && !c.city) c.city = HF.pickCityName(g);
    // A1.3.3 · FORTIFIED_ESTATE: el bastión queda operativo en el acto, sin esperar turno
    if (b === B.BASTION && has(f, 'FORTIFIED_ESTATE')) c.builtTurn = g.turn;
    if (f.human) g.stat.built++;
    g._trade = null;   // una calzada nueva puede abrir rutas comerciales
    HF.supply(g); HF.updateFog(g);
    return { ok: true };
  }
  HF.build = function (g, b, ci) {
    const r = buildRaw(g, b, ci);
    if (r && r.ok && g.replayLog && !g.noReplay) g.replayLog.push([2, b, ci, g.cells[ci] ? g.cells[ci].comp : null]);
    return r;
  };
  // Volumen de banca en equivalente-oro → presión inflacionaria del turno
  // (js/inflation.js, HF.registrarVolumenBanca). Se registra al ejecutar la
  // operación, también al reaplicarla en repetición, para que I_t se
  // reconstruya exacto. Sin inflación activa es un no-op.
  function registrarBanca(f, volumenOro) {
    if (HF.registrarVolumenBanca) HF.registrarVolumenBanca(f, volumenOro);
  }
  // Expansión acuario: préstamo de emergencia desde la capital.
  function loanRaw(g, ci) {
    const f = g.f[g.cur], c = g.cells[ci];
    if (!f || !f.alive || g.over) return { ok: false, msg: 'Partida terminada' };
    if (!c || c.o !== f.id || !c.cap || c.b !== B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
    if (f.loan && f.loan.turns > 0) return { ok: false, msg: 'Ya tienes un préstamo activo' };
    f.loan = null;
    const comp = HF.provOf(g, f, c), s = stockOf(f, comp);
    if (!s) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
    if (f.human) snap(g);
    s.gold += HF.CFG.loan.amount; syncTotals(f);
    f.loan = { comp, turns: HF.CFG.loan.turns, perTurn: HF.CFG.loan.perTurn, cell: ci };
    (g.bankOps = g.bankOps || []).push({ seat: f.id, kind: 'loan', turn: g.turn, amount: HF.CFG.loan.amount, perTurn: HF.CFG.loan.perTurn, turns: HF.CFG.loan.turns });
    registrarBanca(f, HF.CFG.loan.amount);
    if (f.human) ev(g, ci, 'Empréstito: +' + HF.CFG.loan.amount + ' oro · deuda ' + HF.CFG.loan.perTurn + '/turno', 'good');
    HF.updateFog(g);
    return { ok: true, amount: HF.CFG.loan.amount, turns: HF.CFG.loan.turns, perTurn: HF.CFG.loan.perTurn };
  }
  HF.loan = function (g, ci) {
    const r = loanRaw(g, ci);
    if (r && r.ok && g.replayLog && !g.noReplay) g.replayLog.push([5, ci]);
    return r;
  };

  // Concesión: pagar TODA la deuda de una —empréstito de capital (banca)
  // y préstamos de jugadores (diplomáticos/de mercado, también en mora)—
  // desde la tesorería de la capital. El sacrificio en oro baja la
  // inflación con la lógica del ratio de banca (inflation.js). Tipo 15
  // en el replayLog; en línea viaja como acción 'pagarDeuda'.
  HF.deudaTotal = function (g, f) {
    return HF.deudaVivaInflacion ? HF.deudaVivaInflacion(g, f) : 0;
  };
  HF.pagarDeuda = function (g, ci) {
    const f = g.f[g.cur], c = g.cells[ci];
    if (!f || !f.alive || g.over) return { ok: false, msg: 'Partida terminada' };
    if (!c || c.o !== f.id || !c.cap || c.b !== B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
    const total = HF.deudaTotal(g, f);
    if (total <= 0) return { ok: false, msg: 'No tienes deuda' };
    const comp = HF.provOf(g, f, c), s = stockOf(f, comp);
    if (!s) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
    if ((s.gold || 0) < total) return { ok: false, msg: 'La capital no tiene oro suficiente: deuda ' + total };
    if (f.human && !g.noReplay) snap(g);
    s.gold -= total; syncTotals(f);
    f.loan = null;
    if (g.treaties && typeof g.treaties.values === 'function') {
      for (const t of Array.from(g.treaties.values())) {
        const ln = t && t.loanTerms;
        if (!t || (t.status !== 'active' && t.status !== 'in_arrears') || !ln || ln.borrower !== f.id) continue;
        const owed = Math.max(0, ln.totalOwed || 0);
        const lender = g.f[ln.lender];
        if (owed > 0 && lender) {
          if (HF.Diplomacy && HF.Diplomacy._addGold) HF.Diplomacy._addGold(g, lender, owed);
          else { lender.gold = (lender.gold || 0) + owed; }
        }
        ln.totalOwed = 0; ln.remainingTurns = 0;
        if (HF.Diplomacy && HF.Diplomacy._closeLoan) HF.Diplomacy._closeLoan(g, t, 'paid');
        else t.status = 'paid';
      }
    }
    const conc = HF.reducirInflacionConcesion
      ? HF.reducirInflacionConcesion(g, f, total) : { reduccion: 0 };
    (g.bankOps = g.bankOps || []).push({ seat: f.id, kind: 'payDebt', turn: g.turn, amount: total });
    if (f.human) ev(g, ci, 'Deuda pagada: −' + total + ' oro · inflación −' + Math.round(conc.reduccion * 100) + '%', 'good');
    if (g.replayLog && !g.noReplay) g.replayLog.push([15, ci]);
    HF.updateFog(g);
    return { ok: true, total: total, reduccion: conc.reduccion, inflacion: f.inflacion || 0 };
  };

  // Valor en oro de una unidad para desmovilizar: coste base × rango,
  // con comida/madera valoradas a precio de banca sin comisión.
  HF.valorDesmovilizacion = function (g, f, u) {
    if (!u || !HF.UNITS[u.type]) return 0;
    const cost = HF.UNITS[u.type].cost || {};
    const tier = Math.max(1, u.tier | 0 || 1);
    let v = (cost.gold || 0) * tier;
    for (const k of ['food', 'wood']) {
      if (!cost[k]) continue;
      const q = HF.bankQuote ? HF.bankQuote(g, f, k) : null;
      v += cost[k] * tier * (q ? q.rate / (q.fee || 1) : 1);
    }
    return Math.round(v);
  };

  // Eliminar una unidad propia. Antes la UI mutaba c.u directamente sin
  // registrarlo y la repetición se desincronizaba (V75E7: reclutar sobre
  // la casilla liberada fallaba al reconstruir). Tipo 13 en el replayLog.
  HF.deleteUnit = function (g, ci) {
    const f = g.f[g.cur], c = g.cells[ci];
    if (g.over) return { ok: false, msg: 'Partida terminada' };
    if (!c || !c.u || c.u.owner !== g.cur) return { ok: false, msg: 'No puedes eliminar esa unidad' };
    if (f.human && !g.noReplay) snap(g);
    // Desmovilizar es concesión: la unidad sacrificada, valorada en oro,
    // baja la inflación con la lógica del ratio de banca.
    const valor = HF.valorDesmovilizacion(g, f, c.u);
    if (c.u.cargo) { const cargo = c.u.cargo; c.u = cargo; cargo.mv = 0; }
    else c.u = null;
    const conc = HF.reducirInflacionConcesion
      ? HF.reducirInflacionConcesion(g, f, valor) : { reduccion: 0 };
    if (g.replayLog && !g.noReplay) g.replayLog.push([13, ci]);
    HF.updateFog(g);
    return { ok: true, valor: valor, reduccion: conc.reduccion, inflacion: f.inflacion || 0 };
  };

  // Banca de la capital: compra cualquier recurso pagando oro.
  // Precio por unidad = (producción de oro / producción del recurso) * fee.
  // Ej.: 45 oro, 22 comida, 24 madera → 50 comida = 45/22 * 1.1 * 50 = 112.5 oro.
  HF.bankQuote = function (g, f, target) {
    if (!g || !f || ['gold', 'food', 'wood'].indexOf(target) < 0) return null;
    const inc = HF.income(g, f, null) || { gold: 0, food: 0, wood: 0 };
    const gold = +inc.gold || 0, prod = +inc[target] || 0;
    if (gold <= 0 || prod <= 0) return null;
    const fee = (HF.CFG && HF.CFG.bank && +HF.CFG.bank.fee) || 1.1;
    return { rate: (gold / prod) * fee, gold: gold, prod: prod, inc: inc, fee: fee };
  };
  HF.bankExchange = function (g, ci, target, qty) {
    if (!g || g.over) return { ok: false, msg: 'Partida terminada' };
    const f = g.f[g.cur], c = g.cells[ci];
    if (!f || !f.alive) return { ok: false, msg: 'Facción no válida' };
    if (!c || c.o !== f.id || !c.cap || c.b !== B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
    if (['gold', 'food', 'wood'].indexOf(target) < 0) return { ok: false, msg: 'Recurso no válido' };
    qty = Math.floor(+qty || 0);
    if (qty <= 0) return { ok: false, msg: 'Cantidad no válida' };
    const q = HF.bankQuote(g, f, target);
    if (!q) return { ok: false, msg: 'No produces ese recurso' };
    const comp = HF.provOf(g, f, c), s = stockOf(f, comp);
    if (!s) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
    const exact = Math.round(q.rate * qty * 1000) / 1000;
    const cost = HF.redondeoCoste(exact);
    if ((s.gold || 0) < cost) return { ok: false, msg: 'La capital no tiene oro suficiente' };
    if (f.human && !g.noReplay) snap(g);
    s.gold -= cost;
    s[target] = (s[target] || 0) + qty;
    syncTotals(f);
    const RN = { gold: 'oro', food: 'comida', wood: 'madera' };
    if (f.human) ev(g, ci, 'Banca: +' + qty + ' ' + RN[target] + ' por ' + cost + ' oro', 'good');
    HF.updateFog(g);
    if (g.replayLog && !g.noReplay) g.replayLog.push([10, target, qty, ci]);
    (g.bankOps = g.bankOps || []).push({ seat: f.id, kind: 'bank', turn: g.turn, give: 'gold', get: target, qty: cost, getQty: qty });
    // Gastar oro en recursos no suma al ratio de banca: solo cuenta el
    // oro OBTENIDO (regla de Ruben 01-01-2027).
    return { ok: true, cost: cost, exact: exact, qty: qty, target: target, rate: q.rate };
  };

  // Banca completa: cualquier dirección (oro→recurso, recurso→oro,
  // recurso→recurso). Antes la venta vivía en la UI sin registrarse en el
  // replayLog: la repetición se desincronizaba y daba errores inexistentes.
  // SEMÁNTICA ÚNICA (29-12-2026, pedido de Ruben): qty es SIEMPRE la
  // cantidad que se ENTREGA, en los tres sentidos. Se descuenta qty exacto
  // y se acredita lo cotizado por bankTradeQuote (redondeo a la baja de lo
  // recibido). Se registra [12, ci, give, get, qtyEntregada]; el [11]
  // antiguo (qty = recibido en recurso→recurso) se reproduce con
  // bankTradeLegacy para no romper repeticiones anteriores.
  HF.bankTradeQuote = function (g, f, give, get, qty) {
    qty = Math.floor(+qty || 0);
    if (qty <= 0 || give === get) return null;
    if (['gold', 'food', 'wood'].indexOf(give) < 0 || ['gold', 'food', 'wood'].indexOf(get) < 0) return null;
    const qGive = give === 'gold' ? null : HF.bankQuote(g, f, give);
    const qGet = get === 'gold' ? null : HF.bankQuote(g, f, get);
    if (give !== 'gold' && !qGive) return null;
    if (get !== 'gold' && !qGet) return null;
    let getQty;
    if (give === 'gold') getQty = Math.floor(qty / qGet.rate);
    else if (get === 'gold') getQty = Math.floor(qty * qGive.rate);
    else getQty = Math.floor(qty * qGive.rate / qGet.rate);
    return { giveQty: qty, getQty: getQty, qGive: qGive, qGet: qGet };
  };
  HF.bankTrade = function (g, ci, give, get, qty) {
    if (!g || g.over) return { ok: false, msg: 'Partida terminada' };
    const f = g.f[g.cur], c = g.cells[ci];
    if (!f || !f.alive) return { ok: false, msg: 'Facción no válida' };
    if (!c || c.o !== f.id || !c.cap || c.b !== B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
    qty = Math.floor(+qty || 0);
    if (qty <= 0) return { ok: false, msg: 'Cantidad no válida' };
    if (give === get) return { ok: false, msg: 'Recurso no válido' };
    const comp = HF.provOf ? HF.provOf(g, f, c) : (c.comp != null ? c.comp : 0);
    const stock = f.stock && f.stock[comp];
    if (!stock) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
    const q = HF.bankTradeQuote(g, f, give, get, qty);
    if (!q) return { ok: false, msg: 'No produces ese recurso' };
    if ((stock[give] || 0) < qty) return { ok: false, msg: 'No tienes suficiente recurso' };
    if (q.getQty <= 0) return { ok: false, msg: 'Cantidad insuficiente para recibir 1 unidad' };
    if (f.human && !g.noReplay) snap(g);
    stock[give] -= qty;
    stock[get] = (stock[get] || 0) + q.getQty;
    syncTotals(f);
    const RN = { gold: 'oro', food: 'comida', wood: 'madera' };
    if (f.human) ev(g, ci, 'Banca: -' + qty + ' ' + RN[give] + ' → +' + q.getQty + ' ' + RN[get], 'good');
    HF.updateFog(g);
    if (g.replayLog && !g.noReplay) g.replayLog.push([12, ci, give, get, qty]);
    (g.bankOps = g.bankOps || []).push({ seat: f.id, kind: 'bank', turn: g.turn, give: give, get: get, qty: qty, getQty: q.getQty });
    // Solo el oro obtenido suma al ratio de banca: recurso→oro suma lo
    // recibido; oro→recurso y recurso→recurso no obtienen oro.
    registrarBanca(f, get === 'gold' ? q.getQty : 0);
    return { ok: true, qty: qty, give: give, get: get, getQty: q.getQty, target: get };
  };
  // Semántica antigua solo para repeticiones [11] ya grabadas:
  // recurso→oro qty=entregado; recurso→recurso qty=recibido.
  HF.bankTradeLegacy = function (g, ci, give, get, qty) {
    if (get === 'gold') return HF.bankTrade(g, ci, give, get, qty);
    if (!g || g.over) return { ok: false, msg: 'Partida terminada' };
    const f = g.f[g.cur], c = g.cells[ci];
    if (!f || !f.alive || !c || c.o !== f.id || !c.cap || c.b !== B.CIUDAD) return { ok: false, msg: 'Solo en una ciudad capital' };
    qty = Math.floor(+qty || 0);
    const comp = c.comp != null ? c.comp : 0;
    const stock = f.stock && f.stock[comp];
    if (!stock) return { ok: false, msg: 'La capital no tiene tesorería conectada' };
    const qGive = HF.bankQuote(g, f, give), qGet = HF.bankQuote(g, f, get);
    if (!qGive || !qGet) return { ok: false, msg: 'No produces ese recurso' };
    const oroNecesario = Math.ceil(Math.round(qGet.rate * qty * 1000) / 1000);
    const giveNeeded = Math.ceil(oroNecesario / qGive.rate);
    if ((stock[give] || 0) < giveNeeded) return { ok: false, msg: 'No tienes suficiente recurso' };
    const oroObtenido = Math.floor(giveNeeded * qGive.rate);
    if (oroObtenido < oroNecesario) return { ok: false, msg: 'No se obtiene suficiente oro para la compra' };
    stock[give] -= giveNeeded;
    stock.gold = (stock.gold || 0) + oroObtenido - oroNecesario;
    stock[get] = (stock[get] || 0) + qty;
    syncTotals(f);
    registrarBanca(f, Math.max(0, oroObtenido - oroNecesario));
    HF.updateFog(g);
    return { ok: true, qty: qty, target: get, giveNeeded: giveNeeded };
  };

  // ---------- Resumen económico de fin de partida ----------
  // La tesis del juego: parece de combate y es de recursos/deuda. La banca
  // paga por escasez (precio = producción de oro / producción del recurso
  // × fee): lo que apenas produces vale mucho. Estas funciones son puras
  // (solo leen el estado) para poder probarlas en Node sin navegador.
  HF.bankOpsOf = function (g, seat) {
    return (Array.isArray(g && g.bankOps) ? g.bankOps : []).filter(o => o && o.seat === seat);
  };
  HF.economicSummary = function (g, seat) {
    seat = seat == null ? (g.mySeat || 0) : seat;
    const f = g.f[seat];
    if (!f) return null;
    const pv = HF.preview(g, f, null);
    const stock = HF.stockFor(g, f, null);
    let cells = 0, cities = 0, towns = 0, units = 0;
    for (const c of g.cells) {
      if (!c) continue;
      if (c.o === seat) { cells++; if (c.b === B.CIUDAD) cities++; else if (c.b === B.PUEBLO) towns++; }
      if (c.u && c.u.owner === seat) units++;
    }
    const ops = HF.bankOpsOf(g, seat);
    const bank = ops.filter(o => o.kind === 'bank');
    const loans = ops.filter(o => o.kind === 'loan');
    const sum = (list, k, res) => list.filter(o => o[k] === res).reduce((a, o) => a + (k === 'give' ? o.qty : o.getQty), 0);
    // Mejor rival por ingreso total: la comparación que explica el resultado.
    let rival = null;
    g.f.forEach((rf, k) => {
      if (k === seat || !rf) return;
      const ri = HF.income(g, rf, null);
      const total = ri.gold + ri.food + ri.wood;
      const rcells = g.cells.filter(c => c && c.o === k).length;
      if (!rival || total > rival.incomeTotal) rival = { seat: k, name: rf.name, income: ri, incomeTotal: total, cells: rcells, alive: rf.alive !== false };
    });
    return {
      seat: seat, turn: g.turn, stock: stock, income: pv.inc,
      net: { gold: pv.netGold, food: pv.netFood, wood: pv.inc.wood },
      upkeepGold: pv.upkeepGold, upkeepFood: pv.upkeep,
      cells: cells, cities: cities, towns: towns, units: units,
      bankOps: bank.length,
      bankGiven: { gold: sum(bank, 'give', 'gold'), food: sum(bank, 'give', 'food'), wood: sum(bank, 'give', 'wood') },
      bankGot: { gold: sum(bank, 'get', 'gold'), food: sum(bank, 'get', 'food'), wood: sum(bank, 'get', 'wood') },
      loansTaken: loans.length,
      loanBorrowed: loans.reduce((a, o) => a + (o.amount || 0), 0),
      loanActive: f.loan && f.loan.turns > 0 ? { turns: f.loan.turns, perTurn: f.loan.perTurn } : null,
      rival: rival
    };
  };
  // ---------- niebla ----------
  HF.updateFog = function (g, seat) {
    console.log('updateFog - fog:', g.fog, 'fogMap:', g.fogMap ? 'exists' : 'null', 'cells:', g.cells ? g.cells.length : 0);
    // En red cada cliente calcula su propia niebla; el estado serializado no la
    // incluye. `seat` permite forzar una facción concreta.
    const me = seat == null ? (g.mySeat || 0) : seat;
    const n = g.cells.length;
    if (!g.fogMap) g.fogMap = new Int8Array(n);
    if (g.fog === 'NONE') { g.fogMap.fill(2); return; }
    if (g.fog === 'EXPLORED') { g.fogMap.fill(1); }
    const gr = grid(g);
    for (let i = 0; i < n; i++) if (g.fogMap[i] === 2) g.fogMap[i] = g.fog === 'EXPLORED' ? 1 : 0;
    const mark = (c, r) => { for (const d of gr.list) if (HF.hexDist(c, d) <= r) g.fogMap[d.i] = 2; };
    for (const c of gr.list) {
      const x = g.cells[c.i];
      let r = 0;
      if (x.o === me) r = 1;
      if (x.u && x.u.owner === me) r = Math.max(r, 1 + (x.t === T.COLINA ? 1 : 0));
      if (x.o === me && (x.b === B.CIUDAD || x.b === B.PUEBLO || x.b === B.BASTION)) r = 2;
      if (r) mark(x, r);
    }
    if (g.fog === 'EXPLORED') { /* el terreno descubierto se mantiene visible aunque sin unidades enemigas */ }
    // Log final de estado de niebla
    const fogMap = g.fogMap || new Int8Array(n);
    const count = { 0: 0, 1: 0, 2: 0 };
    for (let i = 0; i < n; i++) count[fogMap[i]] = (count[fogMap[i]] || 0) + 1;
    console.log('updateFog final - fogMap state:', count);
  };
  HF.visible = (g, i) => g.fog === 'NONE' || (g.fogMap && g.fogMap[i] === 2);
  // Primer contacto: dos unidades de bandos distintos se encuentran (a 1
  // casilla, o 2 si una está en colina). No cuenta la visión de las ciudades:
  // con niebla desactivada, cualquier enemigo lejano dispararía el cambio.
  HF.hasContact = function (g, seat) {
    const me = seat == null ? (g.mySeat || 0) : seat;
    const mine = [], foes = [];
    for (const c of g.cells) if (c && c.u) (c.u.owner === me ? mine : foes).push(c);
    if (!mine.length || !foes.length) return false;
    for (const a of mine) {
      const r = a.t === T.COLINA ? 2 : 1;
      for (const b of foes) if (HF.hexDist(a, b) <= r) return true;
    }
    return false;
  };

  // ---------- fin de partida ----------
  function checkElim(g) {
    for (const f of g.f) {
      if (!f.alive) continue;
      if (!g.cells.some(c => c && c.o === f.id && c.b === B.CIUDAD)) {
        f.alive = false; f.wonderTurns = 0; f.wonderCell = -1; f.loan = null; g._trade = null;
        for (const c of g.cells) if (c && c.o === f.id) { c.o = -1; c.cap = 0; c.u = null; c.sup = 0; c.wonder = 0; c.trap = null; c.lastStand = 0; c.noCamp = 0; }
        for (const c of g.cells) if (c && c.trap === f.id) c.trap = null;   // las trampas caen con su dueño
        refreshNapLocks(g, 'eliminacion.napLocks');
        ev(g, null, f.name + ' ha sido eliminado', f.human ? 'bad' : 'good');
      }
    }
    HF.supply(g);
  }
  const landCount = g => g.cells.filter(c => c && c.t !== T.MAR).length;
  HF.territory = (g, i) => g.cells.filter(c => c && c.o === i).length;
  HF.checkEnd = function (g) {
    if (g.over) return;
    if (g.online) {
      const alive = g.f.filter(f => f.alive);
      if (g.f.length > 1 && alive.length === 1) return finish(g, alive[0].id, 'Dominación total');
      if (!alive.length) return finish(g, -1, 'Todas las civilizaciones han caído');
      for (const f of alive) {
        const w = HF.winTag(g, f);
        if (w) return finish(g, f.id, w);
      }
      return;
    }
    const me = g.f[0];
    if (!me.alive) return finish(g, -1, 'Tu civilización ha caído');
    // En un problema manda el objetivo enunciado, no la dominación genérica.
    if (g.goal && g.goal.type === 'problem') {
      const pr = HF.problemEvaluate(g);
      if (pr && pr.done) return finish(g, pr.solved ? 0 : -1, pr.reason);
      return;
    }
    if (g.f.slice(1).every(f => !f.alive) && g.f.length > 1) return finish(g, 0, 'Dominación total');
    for (const f of g.f) {
      if (!f.alive) continue;
      const w = HF.winTag(g, f);
      if (w) return finish(g, f.id, w);
    }
    const gl = g.goal || {};
    if (gl.type === 'survive' && g.turn > gl.n) return finish(g, 0, 'Has sobrevivido ' + gl.n + ' turnos');
    if (gl.type === 'gold' && me.gold >= gl.n) return finish(g, 0, 'Has acumulado ' + gl.n + ' de oro');
    if (gl.type === 'territory' && HF.territory(g, 0) >= gl.n) return finish(g, 0, 'Territorio de ' + gl.n + ' casillas');
    if (gl.type === 'city' && g.cells.filter(c => c && c.o === 0 && c.b === B.CIUDAD).length >= gl.n) return finish(g, 0, 'Ciudades suficientes');
    if (gl.type === 'maxTurns' && g.turn > gl.n) return finish(g, -1, 'Se acabó el tiempo');
    if (gl.type === 'capital') {
      const caps = g.goalCaps || [];
      if (caps.some(ci => g.cells[ci] && g.cells[ci].o === 0)) return finish(g, 0, 'Reto logrado: capital conquistada en ' + g.turn + ' turnos');
      if (g.turn > gl.n) return finish(g, -1, 'Reto no logrado: la capital sigue en pie tras ' + gl.n + ' turnos');
    }
    if (has(me, 'WIN_BLITZKRIEG') && g.turn > HF.CFG.win.blitzTurn) return finish(g, -1, 'Blitzkrieg: demasiado lento');
  };
  // ---------- problemas (fase 3.2) ----------
  // Un problema es una posición guardada con objetivo y límite de turnos.
  // goal: {type:'problem', kind, cell?, startTurn, limit}
  // kind: capital | city | survive | debt | win. El objetivo se enuncia,
  // nunca la solución. Solo se evalúa desde startTurn: el log previo que
  // reconstruye la posición no puede resolverlo antes de empezar.
  HF.problemDebt = function (g, seat) {
    const f = g && g.f && g.f[seat || 0];
    if (!f) return 0;
    let n = 0;
    if (f.loan && f.loan.turns > 0) n += f.loan.turns * (f.loan.perTurn || 0);
    const ids = (f.economy && f.economy.activeLoans) || [];
    if (g.treaties && typeof g.treaties.get === 'function') {
      for (const id of ids) {
        const t = g.treaties.get(id);
        if (t && t.status === 'active' && t.loanTerms) n += Math.max(0, t.loanTerms.remaining || 0);
      }
    } else if (ids.length) n += ids.length;
    return n;
  };
  HF.problemEvaluate = function (g) {
    const gl = (g && g.goal) || {};
    if (gl.type !== 'problem') return null;
    const start = gl.startTurn || g.turn, limit = Math.max(1, gl.limit || 1);
    const used = Math.max(0, Math.min(limit, g.turn - start + 1));
    const base = { kind: gl.kind, limit, startTurn: start, turnsUsed: used, done: false, solved: false };
    if (g.turn < start) return base;
    if (!g.f[0].alive) return Object.assign(base, { done: true, reason: 'Problema no resuelto: tu civilización ha caído' });
    let met = false, reason = '';
    if (gl.kind === 'capital' || gl.kind === 'city') {
      const c = gl.cell != null ? g.cells[gl.cell] : null;
      met = !!(c && c.o === 0);
      reason = gl.kind === 'capital' ? 'Problema resuelto: capital conquistada' : 'Problema resuelto: ciudad conquistada';
    } else if (gl.kind === 'survive') {
      const cap = gl.cell != null ? g.cells[gl.cell] : null;
      met = g.turn >= start + limit && (!cap || cap.o === 0) &&
        (!gl.minTerritory || HF.territory(g, 0) >= gl.minTerritory);
      if (met) base.turnsUsed = limit;
      reason = 'Problema resuelto: has sobrevivido ' + limit + ' turnos';
    } else if (gl.kind === 'debt') {
      const cap = gl.cell != null ? g.cells[gl.cell] : null;
      met = HF.problemDebt(g, 0) <= 0 && (!cap || cap.o === 0) &&
        (!gl.minGold || g.f[0].gold >= gl.minGold);
      reason = 'Problema resuelto: sin deuda y con la capital';
    } else if (gl.kind === 'win') {
      met = g.f.length > 1 && g.f.slice(1).every(f => !f.alive);
      reason = 'Problema resuelto: victoria';
    }
    if (met && (gl.kind === 'survive' || g.turn <= start + limit - 1)) {
      return Object.assign(base, { done: true, solved: true, reason: reason + ' en ' + base.turnsUsed + ' turnos' });
    }
    if ((gl.kind === 'survive' || gl.kind === 'debt') && gl.cell != null && g.cells[gl.cell] && g.cells[gl.cell].o !== 0) {
      return Object.assign(base, { done: true, reason: 'Problema no resuelto: la capital ha caído' });
    }
    if (g.turn > start + limit - 1) {
      return Object.assign(base, { done: true, turnsUsed: limit, reason: 'Problema no resuelto en ' + limit + ' turnos' });
    }
    return base;
  };
  HF.problemResult = function (g) {
    const pr = HF.problemEvaluate(g);
    if (!pr) return null;
    if (g.over) { pr.done = true; pr.solved = !!g.over.won; }
    return pr;
  };
  HF.challengeResult = function (g) {
    const gl = (g && g.goal) || {};
    if (gl.type !== 'capital') return null;
    const caps = g.goalCaps || [];
    const taken = caps.some(ci => g.cells[ci] && g.cells[ci].o === 0);
    return { type:'capital', turns: gl.n, turn: g.turn, achieved: taken && g.turn <= gl.n,
      done: !!g.over, won: !!(g.over && g.over.won) };
  };
  HF.winTag = (g, f) => {
    // C2.1.1 · PYRAMID_STAND_15T: el monumento intacto durante N turnos da la partida
    if (has(f, 'PYRAMID_STAND_15T') && (f.wonderTurns || 0) >= HF.CFG.doctrine.wonderStandTurns) return 'Pirámide Eterna: ' + HF.CFG.doctrine.wonderStandTurns + ' turnos en pie';
    // C3.2.1 · INDUCED_BANKRUPTCY: el cerco mata N tropas rivales y quiebra su economía
    if (has(f, 'INDUCED_BANKRUPTCY') && (f.starvationsInduced || 0) >= HF.CFG.doctrine.inducedDeaths) return 'Bancarrota inducida: ' + HF.CFG.doctrine.inducedDeaths + ' tropas rivales perdidas por cerco';
    if (has(f, 'WIN_SURVIVAL_T50') && g.turn > HF.CFG.win.survivalTurn) return 'Has resistido ' + HF.CFG.win.survivalTurn + ' turnos';
    if (has(f, 'WIN_GOLD_ACCUMULATE') && f.gold >= HF.CFG.win.gold) return 'Banca Central: ' + HF.CFG.win.gold + ' de oro';
    if (has(f, 'WIN_HEGEMONY_MAP') && HF.territory(g, f.id) / landCount(g) >= HF.CFG.win.hegemony) return 'Hegemonía territorial';
    if (has(f, 'GOLDEN_ERA_STREAK') && f.goodStreak >= HF.CFG.win.goldenEra) return 'Edad Dorada';
    return null;
  };
  function finish(g, winner, reason, cause) {
    const endedAt = Date.now();
    if (!(g.startedAt > 0)) g.startedAt = endedAt;
    g.over = {
      winner, reason, turn: g.turn, won: winner === 0,
      elapsedMs: Math.max(0, endedAt - g.startedAt),
      cause: cause || deriveCause(reason)
    };
    g.endedAt = endedAt;
    HF.recordTimeline(g);
  }
  // Palabra corta por la que terminó la partida (usada en el resumen final).
  function deriveCause(reason) {
    if (!reason) return 'Derrota';
    if (reason.toLowerCase().includes('caido')) return 'Caída';
    if (reason.toLowerCase().includes('tiempo')) return 'Tiempo';
    if (reason.toLowerCase().includes('blitz')) return 'Blitz';
    if (reason.toLowerCase().includes('dominacion')) return 'Dominación';
    if (reason.toLowerCase().includes('piramide')) return 'Pirámide';
    if (reason.toLowerCase().includes('bancarrota')) return 'Bancarrota';
    if (reason.toLowerCase().includes('oro')) return 'Oro';
    if (reason.toLowerCase().includes('ciudad')) return 'Ciudades';
    if (reason.toLowerCase().includes('sobrevivir')) return 'Sobrevive';
    if (reason.toLowerCase().includes('territorio')) return 'Territorio';
    return 'Derrota';
  }
  HF.formatGameDuration = function (ms) {
    const totalSeconds = Math.max(0, Math.floor((+ms || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor(totalSeconds % 3600 / 60);
    const seconds = totalSeconds % 60;
    if (hours) return hours + ' h ' + minutes + ' min ' + seconds + ' s';
    if (minutes) return minutes + ' min ' + seconds + ' s';
    return seconds + ' s';
  };
  HF.recordTimeline = g => {
    g.timeline.push({ t: g.turn, terr: g.f.map(f => HF.territory(g, f.id)), gold: g.f.map(f => f.gold), units: g.f.map(f => g.cells.filter(c => c && c.u && c.u.owner === f.id).length) });
  };

  // ---------- turnos ----------
  // ---------- tormentas marinas (peligro ambiental) ----------
  // Nacen sólo en mar abierto (distancia a costa >= 2), avanzan 1 casilla por
  // turno en una dirección fija, viven 3-6 turnos y se disipan al tocar costa.
  // Si comparten casilla con un barco en alta mar lo hunden; en aguas costeras
  // (distancia <= 1) el barco se resguarda.
  const stormCfg = () => (HF.CFG && HF.CFG.storm) || {};

  /** Distancia en anillos desde una casilla de agua hasta la primera tierra. */
  HF.coastDistance = function (g, i, cap) {
    const cells = g.cells, gr = grid(g), max = cap || 6;
    if (!cells[i]) return max + 1;
    if (cells[i].t !== T.MAR) return 0;         // ya es tierra: distancia 0
    let ring = [i], d = 0;
    const seen = {};
    seen[i] = 1;
    while (ring.length && d <= max) {
      d++;
      const next = [];
      for (const idx of ring) {
        for (const j of gr.nb[idx]) {
          const n = cells[j];
          if (!n) continue;
          if (n.t !== T.MAR) return d;          // tierra o río: costa alcanzada
          if (seen[j]) continue;
          seen[j] = 1;
          next.push(j);
        }
      }
      ring = next;
    }
    return max + 1;                             // mar abierto (o borde del mapa)
  };

  /** Índice del vecino de c en la dirección d (o null si se sale del mapa). */
  function stormNeighbor(g, c, d) {
    if (!c || !d) return null;
    const gr = grid(g), q = c.q + d[0], r = c.r + d[1];
    for (const j of gr.nb[c.i]) {
      const n = g.cells[j];
      if (n && n.q === q && n.r === r) return j;
    }
    return null;
  }

  const isNavalUnit = u => !!(u && HF.UNITS[u.type] && HF.UNITS[u.type].naval);

  /** Hunde la unidad naval de la casilla si está en alta mar. */
  function stormHit(g, c) {
    const u = c && c.u;
    if (!isNavalUnit(u)) return false;
    const lethal = stormCfg().lethalCoastDist == null ? 2 : stormCfg().lethalCoastDist;
    if (HF.coastDistance(g, c.i, 4) < lethal) return false;   // resguardo costero
    const name = (HF.UNITS[u.type] && HF.UNITS[u.type].name) || 'Barco';
    c.u = null;                                   // el mar se lo traga (sin tumba)
    if (u.owner === 0) g.stat.lost += 1 + (u.cargo ? 1 : 0);
    ev(g, c.i, '⛈ La tormenta hunde ' + name + (u.cargo ? ' con su carga' : '') + ' en alta mar', 'bad');
    return true;
  }

  /** Crea una tormenta si el azar lo decide y hay mar abierto disponible. */
  function stormSpawn(g, r) {
    const cfg = stormCfg();
    if (cfg.enabled === false) return null;
    if (g.storms.length >= (cfg.max || 3)) return null;
    if (r() >= (cfg.spawnChance == null ? 0.35 : cfg.spawnChance)) return null;

    const gr = grid(g);
    const min = cfg.minCoastDist == null ? 2 : cfg.minCoastDist;
    const gap = cfg.minGap == null ? 2 : cfg.minGap;
    const free = [];
    for (const d of gr.list) {
      const c = g.cells[d.i];
      if (!c || c.t !== T.MAR) continue;
      if (HF.coastDistance(g, d.i, 4) < min) continue;                 // sólo alta mar
      if (g.storms.some(s => s.i === d.i)) continue;
      if (g.storms.some(s => HF.hexDist(gr.cells[s.i] || c, c) < gap)) continue;
      free.push(d.i);
    }
    if (!free.length) return null;

    const i = free[r.int(free.length)];
    const c = g.cells[i];
    const dirs = [];
    for (let k = 0; k < HF.DIRS.length; k++) if (stormNeighbor(g, c, HF.DIRS[k]) != null) dirs.push(k);
    if (!dirs.length) return null;

    const lo = cfg.minLife || 3, hi = Math.max(lo, cfg.maxLife || 6);
    const s = {
      id: (g._stormId = (g._stormId || 0) + 1),
      i: i,
      dir: dirs[r.int(dirs.length)],
      life: lo + r.int((hi - lo) + 1),
      born: g.turn
    };
    g.storms.push(s);
    ev(g, i, '⛈ Se forma una tormenta en alta mar', 'info');
    return s;
  }

  /** Avanza un turno todas las tormentas y decide nacimientos nuevos. */
  HF.stormStep = function (g) {
    if (!g || g.over || !g.cells) return;
    const cfg = stormCfg();
    if (cfg.enabled === false) return;
    const r = rnd(g);
    if (!g.storms) g.storms = [];

    const keep = [];
    for (const s of g.storms) {
      const c = g.cells[s.i];
      const j = c ? stormNeighbor(g, c, HF.DIRS[s.dir]) : null;
      const n = j == null ? null : g.cells[j];
      if (!n || n.t !== T.MAR) continue;      // choca con la costa: se disipa
      s.i = j;
      stormHit(g, n);
      s.life -= 1;
      if (s.life > 0) keep.push(s);
    }
    g.storms = keep;

    // Nacimientos al final, para que la tormenta nueva no avance al nacer.
    const born = stormSpawn(g, r);
    if (born) stormHit(g, g.cells[born.i]);
  };

  /** Tormenta que ocupa una casilla, o null. */
  HF.stormAt = function (g, i) {
    if (!g || !g.storms) return null;
    for (const s of g.storms) if (s.i === i) return s;
    return null;
  };

  function roundEnd(g) {
    // fin de ronda: tumbas, cenizas y fuegos
    for (const c of g.cells) if (c) {
      if (c.tomb > 0) c.tomb--;
      if (c.burn > 0) c.burn--;
      if (c.fire > 0) c.fire--;
    }
    // C2.1.1 · PYRAMID_STAND_15T: contar solo si el monumento sigue en pie y en manos de su dueño
    for (const f of g.f) {
      if (!f.alive) { f.wonderTurns = 0; f.wonderCell = -1; continue; }
      if (f.wonderCell == null || f.wonderCell < 0) { const w = wonderOf(g, f); f.wonderCell = w ? w.i : -1; }
      const wc = f.wonderCell >= 0 ? g.cells[f.wonderCell] : null;
      if (wc && wc.wonder && wc.o === f.id && wc.b === B.BASTION) f.wonderTurns = (f.wonderTurns || 0) + 1;
      else { f.wonderTurns = 0; f.wonderCell = -1; }
    }
    const gr = grid(g), r = rnd(g), add = [];
    const spread = HF.CFG.treeSpreadChance * (seasonOf(g) === 0 ? HF.CFG.seasons.springTreeMult : 1);
    for (const d of gr.list) {
      const c = g.cells[d.i];
      if (c.b !== B.ARBOL) continue;
      for (const j of gr.nb[c.i]) {
        const n = g.cells[j];
        if ((n.t === T.LLANO || n.t === T.COLINA) && !n.b && !n.u && !(n.burn > 0) && !(n.fire > 0) && n.trap == null && r() < spread) add.push(n.i);
      }
    }
    for (const i of add) g.cells[i].b = B.ARBOL;
    // Peligro ambiental: tormentas en alta mar (antes de cerrar la ronda, para
    // que los avisos queden en el turno que termina).
    HF.stormStep(g);
    // DIPLOMACIA: entregar los recursos del comercio una vez por ronda.
    if (HF.Diplomacy) {
      try { HF.Diplomacy.processTradeTransfers(g); }
      catch (e) { aiFault(g, 'roundEnd.comercio', e); }
    }
    g.turn++;
    // Caravanas: aparecen/avanzan/entregan al empezar la ronda nueva.
    HF.syncCaravans(g);
    startTurn(g, g.f[0]);
    HF.updateFog(g);
    HF.recordTimeline(g);
    HF.checkEnd(g);
    save_rs(g);
  }
  // Cierre de ronda multijugador: sin IA. roundEnd ya cobra a la facción 0;
  // aquí se arranca el turno de las demás facciones humanas.
  HF.mpEndRound = function (g) {
    if (!g || g.over) return g;
    noUndo(g);
    roundEnd(g);
    for (let i = 1; i < g.f.length; i++) if (g.f[i] && g.f[i].alive) startTurn(g, g.f[i]);
    HF.updateFog(g);
    HF.checkEnd(g);
    return g;
  };
  // Marca [4] con el estado RNG exacto. Así la repetición no depende de las
  // tiradas internas de la IA: al llegar a cada frontera de fase se restaura.
  // Antes se guardaba solo [4] y, si el RNG divergía por árboles/tumbas/
  // tormentas, la repetición se desincronizaba en pocos turnos.
  const markPhase = g => {
    if (!g.replayLog || g.noReplay) return;
    save_rs(g);
    g.replayLog.push([4, g.rs]);
  };
  HF.endTurn = function (g, aiPlay) {
    if (g.over) return;
    clearDeg(g, 0);
    noUndo(g);
    markPhase(g);
    if (HF.Diplomacy) {
      try { HF.Diplomacy.ensure(g); HF.Diplomacy.ensureCells(g); HF.Diplomacy.updateAllThreatMaps(g); }
      catch (e) { aiFault(g, 'endTurn.amenazas', e); }
    }
    let deferMark = false;
    for (let i = 1; i < g.f.length; i++) {
      const f = g.f[i];
      if (!f.alive || g.over) continue;
      g.cur = i;
      // Cada fase se aísla: si una facción falla, el cierre de turno continúa.
      // Antes una excepción en la IA diplomática detenía TODA la ronda.
      try { startTurn(g, f); } catch (e) { aiFault(g, 'startTurn', e); }
      try { if (aiPlay) aiPlay(g, i); } catch (e) { aiFault(g, 'aiPlay', e); }
      try { clearDeg(g, i); checkElim(g); HF.checkEnd(g); } catch (e) { aiFault(g, 'endTurn', e); }
      if (aiPlay) {
        // La marca de la última fase de IA se difiere hasta después de la
        // diplomacia de cierre: así la firma de un préstamo del mercado
        // [14,'loan',…] queda ANTES de la marca [4] que en la repetición
        // dispara roundEnd, igual que en la partida real el principal se
        // mueve antes de cobrar el turno siguiente (si quedara después,
        // el prestatario humano pagaría su primera cuota un turno tarde
        // en la repetición). La diplomacia no consume RNG, así que la
        // marca guarda el mismo estado que antes.
        const moreAI = !g.over && g.f.slice(i + 1).some(x => x && x.alive);
        if (moreAI || g.over) markPhase(g); else deferMark = true;
      }
    }
    g.cur = 0;
    if (g.over) { save_rs(g); return; }
    // DIPLOMACIA: expiraciones, mercado de préstamos y tratados pendientes.
    if (HF.Diplomacy) {
      try {
        HF.Diplomacy.processExpirations(g);
        HF.Diplomacy.processLoanMarket(g);
      } catch (e) { aiFault(g, 'endTurn.diplomacia', e); }
    }
    if (deferMark) markPhase(g);
    roundEnd(g);
  };
  // Registra un fallo de fase sin detener la partida. La UI puede leer
  // HF.dipFaults() para diagnóstico; el turno sigue su curso.
  function aiFault(g, where, e) {
    // Con diplomacia cargada, dipError(where, e, g) es quien mueve
    // g.aiFaults (un solo punto de conteo para fallos IA y diplomáticos);
    // sin ella se cuenta aquí. Antes los catch diplomáticos llamaban a
    // dipError sin g y el contador nunca se movía por esa vía.
    if (HF.dipError) HF.dipError(where, e, g);
    else {
      g.aiFaults = (g.aiFaults || 0) + 1;
      if (typeof console !== 'undefined') console.error('[IA] ' + where + ':', e);
    }
  }
  HF.aiFault = aiFault;
  // En reproducción no se ejecuta la IA: las acciones ya vienen en el log.
  // [4, rng] avanza exactamente una fase (jugador o rival) y restaura el RNG.
  HF.replayPhase = function (g, rngState) {
    if (!g) return;
    if (rngState != null) { g.rs = rngState >>> 0; g._rng = null; }
    const who = g.cur;
    if (who === 0) {
      clearDeg(g, 0); noUndo(g);
      // Espejo de endTurn: amenazas y sellado de fronteras antes de las
      // fases de IA (la voluntad de firmar un tratado propuesto en una
      // fase se calcula con el mapa de amenazas de este momento).
      if (HF.Diplomacy) {
        try { HF.Diplomacy.ensure(g); HF.Diplomacy.ensureCells(g); HF.Diplomacy.updateAllThreatMaps(g); }
        catch (e) { aiFault(g, 'replayPhase.amenazas', e); }
      }
    } else {
      clearDeg(g, who);
      checkElim(g);
      HF.checkEnd(g);
      if (g.over) { save_rs(g); return; }
    }
    let next = -1;
    for (let i = who + 1; i < g.f.length; i++) if (g.f[i].alive) { next = i; break; }
    if (next < 0) {
      g.cur = 0;
      if (!g.over) {
        // Espejo de endTurn: las expiraciones diplomáticas son
        // deterministas desde el estado reproducido (tratados [14]) y
        // deben correr antes de roundEnd; sin esto un comercio expirado
        // seguía transfiriendo recursos en la repetición. El mercado de
        // préstamos NO se re-ejecuta: su firma viaja como [14,'loan',…].
        if (HF.Diplomacy) {
          try {
            HF.Diplomacy.processExpirations(g);
            if (HF.Diplomacy._expireLoanMarket) HF.Diplomacy._expireLoanMarket(g);
          }
          catch (e) { aiFault(g, 'replayPhase.diplomacia', e); }
        }
        roundEnd(g);
      }
    }
    else { g.cur = next; startTurn(g, g.f[next]); }
  };
  function capitulate(g, c) {
    const u = c.u;
    if (!u) return;
    const f = g.f[u.owner], name = (HF.UNITS[u.type] && HF.UNITS[u.type].name) || 'Unidad';
    const human = !!(f && f.human);
    if (u.tier > 1) {
      const from = u.tier;
      u.tier -= 1;
      u.elite = 0;
      ev(g, c.i, 'Cerco: ' + name + ' N' + from + ' capitula y baja a N' + u.tier, human ? 'bad' : 'good');
    } else {
      layTomb(c, u);
      c.u = null;
      if (u.owner === 0) g.stat.lost += 1 + (u.cargo ? 1 : 0);
      ev(g, c.i, 'Cerco: ' + name + ' N1 capitula y deja una tumba', human ? 'bad' : 'good');
    }
  }
  function clearDeg(g, who) {
    const fall = [];
    for (const c of g.cells) {
      if (!c) continue;
      if (c.deg && c.degBy === who) c.deg = 0;
      // Fase 3: al cerrar el turno del propietario, la unidad que sigue
      // cercada capitula. Las fortalezas ya devolvieron false en isEncircled.
      if (c.u && c.u.owner === who && HF.isEncircled(g, c.i)) fall.push(c);
    }
    for (const c of fall) capitulate(g, c);
  }

  // ---------- guardado ----------
  HF.serialize = g => {
    const o = {};
    save_rs(g);
    if (HF.Diplomacy) { try { HF.Diplomacy.ensure(g); } catch (e) { aiFault(g, 'serialize', e); } }
    for (const k of Object.keys(g)) if (k[0] !== '_' && k !== 'undo' && k !== 'fogMap' && k !== 'isReplay' && k !== 'noReplay') o[k] = g[k];
    if (HF.Diplomacy && HF.Diplomacy.plainFaction) o.f = g.f.map(HF.Diplomacy.plainFaction);
    // Inflación acumulada por jugador (Fase 3). Se guardan 0 por defecto si no hay.
    if (Array.isArray(o.f)) for (const f of o.f) {
      f.inflacion = f.inflacion != null ? f.inflacion : 0;
      f.volumenBancaPendiente = f.volumenBancaPendiente != null ? f.volumenBancaPendiente : 0;
    }
    if (Array.isArray(o.f)) o.f.forEach((f, i) => {
      if (g.f[i] && g.f[i].inflCap != null) f.inflCap = g.f[i].inflCap;
      if (g.f[i] && g.f[i].inflScale != null) f.inflScale = g.f[i].inflScale;
    });
    // La identidad del historial debe sobrevivir al guardar/reanudar.
    if (g.replayId) o.replayId = g.replayId;
    if (g.replayCreatedAt) o.replayCreatedAt = g.replayCreatedAt;
    o.fogMap = g.fogMap ? Array.from(g.fogMap) : null;
    if (g._customCells) o._customCells = g._customCells;
    if (g._replayInit) o._replayInit = g._replayInit;
    if (g._problem) o._problem = g._problem;
    o.cells = g.cells.map(c => {
      if (!c) return null;
      const d = { i: c.i, q: c.q, r: c.r };
      for (const k of ['t', 'res', 'b', 'o', 'cap', 'tomb', 'deg', 'sup', 'conq',
        'burn', 'fire', 'wonder', 'wonderAt', 'lastStand', 'lastStandTurn', 'builtTurn', 'firedTurn', 'noCamp', 'iso', 'autoCampTurn', 'city', 'br', 'brOwner', 'brTurn',
        'reconversionRestante']) if (c[k]) d[k] = c[k];
      // El dueño 0 es un valor válido: se guarda aparte de la lista anterior.
      if (c.tombOwner != null) d.tombOwner = c.tombOwner;
      if (c.tombUnit) d.tombUnit = c.tombUnit;
      if (c.comp !== undefined) d.comp = c.comp;
      if (c.degBy != null) d.degBy = c.degBy;         // el dueño 0 es un valor válido
      if (c.brOwner != null) d.brOwner = c.brOwner;   // el dueño 0 es válido
      if (c.trap != null) d.trap = c.trap;           // el dueño 0 es un valor válido
      if (c.trapTurn != null) d.trapTurn = c.trapTurn;
      // DIPLOMACIA: guardar borderControl y tradeRoutes
      if (c.borderControl) d.borderControl = {...c.borderControl};
      if (c.tradeRoutes) d.tradeRoutes = c.tradeRoutes.map(r => ({...r}));
      d.o = c.o; if (c.u) d.u = c.u;
      return d;
    });
    // DIPLOMACIA: serializar tratados, mercado de préstamos y config.
    // Versión 3: las facciones viajan como arrays (nunca como Set, que rompía
    // `treaty.factions.includes` al reanudar la partida).
    if (g.treaties instanceof Map) {
      o.diplomacy = {
        version: 3,
        treaties: Array.from(g.treaties.entries()).map(([id, t]) => [id, {
          ...t,
          factions: Array.from(t.factions || []),
          negotiationLog: Array.isArray(t.negotiationLog) ? t.negotiationLog.map(e => ({ ...e })) : [],
          napTerms: t.napTerms ? { ...t.napTerms } : null,
          tradeTerms: t.tradeTerms ? {
            totalValuePerTurn: t.tradeTerms.totalValuePerTurn || 0,
            routes: (t.tradeTerms.routes || []).map(r => ({ ...r, routeCells: Array.isArray(r.routeCells) ? r.routeCells.slice() : [] }))
          } : null,
          loanTerms: t.loanTerms ? { ...t.loanTerms, collateral: t.loanTerms.collateral ? { ...t.loanTerms.collateral } : null } : null
        }]),
        nextTreatyId: g.nextTreatyId,
        loanMarket: {
          offers: (g.loanMarket.offers || []).map(o => ({ ...o })),
          requests: (g.loanMarket.requests || []).map(r => ({ ...r })),
          nextOfferId: g.loanMarket.nextOfferId,
          nextRequestId: g.loanMarket.nextRequestId
        },
        diplomacyConfig: { ...g.diplomacyConfig },
        log: (g.diplomacyLog || []).slice(-40)
      };
    }
    return o;
  };
  HF.deserialize = o => {
    // Acepta tanto el objeto ya parseado como el JSON en texto que llega por
    // la nube/online, y falla con un mensaje claro si el guardado no sirve.
    if (typeof o === 'string') {
      try { o = JSON.parse(o); } catch (e) { throw new Error('Guardado ilegible'); }
    }
    if (!o || typeof o !== 'object' || !Array.isArray(o.f) || !Array.isArray(o.cells)) {
      throw new Error('Guardado incompatible');
    }
    const g = Object.assign({}, o); g.undo = []; g._resumed = true;
    for (const f of g.f) {
      if (f.starvationsInduced == null) f.starvationsInduced = 0;
      if (f.wonderCell == null) f.wonderCell = -1;
      if (f.wonderTurns == null) f.wonderTurns = 0;
      if (f.loan == null || !(f.loan.turns > 0)) f.loan = null;
    }
    // Inflación acumulada por jugador (Fase 3). Se restaura si se guardó.
    g.f.forEach((f, i) => {
      f.inflacion = o.f[i] && o.f[i].inflacion != null ? o.f[i].inflacion : 0;
      f.volumenBancaPendiente = o.f[i] && o.f[i].volumenBancaPendiente != null ? o.f[i].volumenBancaPendiente : 0;
      if (o.f[i] && o.f[i].inflCap != null) f.inflCap = o.f[i].inflCap;
      if (o.f[i] && o.f[i].inflScale != null) f.inflScale = o.f[i].inflScale;
    });
    for (const f of g.f) {
      if (f.starvationsInduced == null) f.starvationsInduced = 0;
      if (f.wonderCell == null) f.wonderCell = -1;
      if (f.wonderTurns == null) f.wonderTurns = 0;
      if (f.loan == null || !(f.loan.turns > 0)) f.loan = null;
    }
    g.cells = o.cells.map(c => c && Object.assign(HF.newCell(c), c));
    // Partidas guardadas antes de los nombres de ciudad: se bautizan ahora.
    for (const c of g.cells) if (c && (c.b === B.PUEBLO || c.b === B.CIUDAD) && !c.city) c.city = HF.pickCityName(g);
    // Ingenieros de guardados antiguos: reciben su carga de suministros.
    for (const c of g.cells) if (c && c.u && c.u.type === 'ENG' && c.u.supply == null && HF.CFG.engineer) {
      c.u.supply = HF.CFG.engineer.supplyTurns;
    }
    for (const c of g.cells) if (c && c.u && c.u.pa !== undefined) { c.u.mv = c.u.at = c.u.pa; delete c.u.pa; }
    g.fogMap = o.fogMap ? Int8Array.from(o.fogMap) : null;
    g._customCells = o._customCells || null;
    g._replayInit = o._replayInit || null;
    g._problem = o._problem || null;
    g.supInit = false;
    HF.supply(g); g.supInit = true;
    HF.initStock(g);

    // DIPLOMACIA: una sola vía de restauración para v2 y v3. `ensure` reconstruye
    // los Maps con claves numéricas, normaliza `factions` a ARRAY (el bug del Set
    // rompía `factions.includes`) y repara enlaces facción↔tratado.
    const dip = o.diplomacy;
    if (dip && (dip.version === 2 || dip.version === 3)) {
      g.treaties = dip.treaties;
      g.nextTreatyId = dip.nextTreatyId;
      g.loanMarket = dip.loanMarket;
      g.diplomacyConfig = dip.diplomacyConfig;
      if (Array.isArray(dip.log)) g.diplomacyLog = dip.log.slice(-40);
    } else {
      // Savegame v1 (anterior a la diplomacia): estructuras vacías.
      g.treaties = new Map();
      g.nextTreatyId = 1;
      g.loanMarket = { offers: [], requests: [], nextOfferId: 0, nextRequestId: 0 };
      g.diplomacyConfig = {};
      g.diplomacyLog = [];
    }
    if (HF.Diplomacy) {
      HF.Diplomacy.ensure(g);
      HF.Diplomacy.ensureCells(g);
      if (dip && (dip.version === 2 || dip.version === 3)) {
        // Reenganchar préstamos vivos a la economía de cada facción.
        for (const t of g.treaties.values()) {
          if (t.type !== 'loan_contract' || t.status !== 'active') continue;
          HF.Diplomacy._activateLoan(g, t);
        }
      }
    }
    return g;
  };
  HF.stars = g => {
    if (!g.over || !g.over.won) return 0;
    const m = g.meta || {};
    let s = 1;
    if (g.turn <= (m.par || 30)) s++;
    const ch = m.challenge;
    const okc = ch === 'NO_ISOLATED' ? !g.stat.isolatedEver : ch === 'NO_DESERT' ? g.stat.deserts === 0 : ch === 'CUT2' ? g.stat.cuts >= 2 : true;
    if (okc) s++;
    return s;
  };
  // Exponer startTurn para que el replay pueda inicializar el primer turno correctamente
  HF.startTurn = startTurn;
})(typeof window !== 'undefined' ? window : globalThis);
