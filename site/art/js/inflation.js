(function (G) {
  const HF = G.HF = G.HF || {};

  // ── Configuración de inflación (Fases 2‑3) ──
  // Inicia en false: mantener configInflacion.enabled = false hasta Fase 3.
  // Cuando enabled === true, los multiplicadores se aplican en el pipeline
  // central (buildCost, unitCost, unitUpkeep, income) mediante:
  //   mult_x = 1 + w_x · I_t   (costes)
  //   mult_prod = max(0, 1 − w_prod · I_t)   (producción)
  // El momento de ejecución es al inicio del turno (startTurn), antes de settle().
  HF.configInflacion = {
    enabled: false,                // Activar tras validar Fase 2
    reconversionTurnosBase: 3,     // Turnos iniciales de reconversión tras absorber (para Fase 3)
    maxInflacion: 0.75,            // Tope global (75%) (para Fase 3)
    maxDeltaTurno: 0.15,           // Variación máxima por turno (±0.15) (para Fase 3)
    bandaBaja: 0.05,               // Umbral inferior para descenso (para Fase 3)
    bandaAlta: 0.10,               // Umbral superior para subida (para Fase 3)
    kSube: 1.0,                    // Velocidad de subida (para Fase 3)
    kBaja: 0.5,                    // Velocidad de descenso (para Fase 3)
    logConsolaDev: true,           // Log al inicio del turno en dev (para Fase 3)
    pesos: {
      edificios: 1.0,
      caminos: 0.5,
      unidades: 1.0,
      mantenimiento: 1.0,
      produccion: 1.0,
    },
  };

  // ── Funciones de redondeo explícitas (Fase 1) ──
  // Estas funciones centralizan los redondeos que antes aparecían como
  // Math.ceil / Math.round / Math.floor sueltos por el código. No alteran
  // el comportamiento actual; sirven de contrato para cuando la inflación
  // empiece a aplicarse (Fase 3) y para evitar doble aplicación.
  // redondeoCoste: usado para cualquier costo (edificios, unidades, mantenimiento).
  //   La spec original usa Math.ceil en los descuentos por doctrina y en la comisión.
  HF.redondeoCoste = function (x) {
    return Math.ceil(x);
  };
  // redondeoProd: usado para cualquier producción/ingreso de casilla.
  //   La spec original usa Math.floor para producción (suelo mínimo).
  HF.redondeoProd = function (x) {
    return Math.floor(x);
  };

  // ── Estructuras de costes y producción base reutilizables ──
  // Estos objetos exponen los valores que antes estaban dispersos o calcualdos
  // inline. Sirven como fuente única de verdad para el motor y la UI.
  // En Fase 1 se exponen tal cual (sin multiplicadores de inflación).
  // ------------------------------------------------------------------
  // Costes de edificios (con base, nivel y bonos por doctrina)
  // ------------------------------------------------------------------
  HF.buildingCostBase = function (g, b) {
    const C = HF && HF.BCOST ? HF.BCOST[b] || {} : {};
    return Object.assign({}, C);
  };
  // Coste base por unidad (tipo, sin tier aún multiplicado)
  // ------------------------------------------------------------------
  HF.unitCostBase = function (type) {
    const U = HF && HF.UNITS ? HF.UNITS[type] || {} : {};
    const out = {};
    for (const k of ['gold', 'food', 'wood']) if (U[k] !== undefined) out[k] = U[k];
    return out;
  };
  // Mantenimiento base por unidad (por tipo y tier)
  // ------------------------------------------------------------------
  HF.unitUpkeepBase = function (type, tier, kind) {
    kind = kind || 'up';
    const U = HF && HF.UNITS ? HF.UNITS[type] || {} : {};
    const v = (U[kind] && U[kind][tier - 1] !== undefined ? U[kind][tier - 1] : (U[kind] && U[kind].slice(-1)[0])) || 0;
    return v;
  };
  // Producción base por casilla (terreno + edificio + recursos)
  // ------------------------------------------------------------------
  HF.productionBase = function (g, f, comp) {
    const inc = HF && typeof HF.income === 'function' ? HF.income(g, f, comp) : { gold: 0, food: 0, wood: 0 };
    return inc;
  };
  // Bonos de edificio por recurso (buildingResBonus)
  // ------------------------------------------------------------------
  HF.buildingResBonusBase = function (b) {
    const CFG = HF && HF.CFG ? HF.CFG : {};
    return CFG.buildingResBonus || {};
  };
  // Tabla de tipos de terreno (T)
  // ------------------------------------------------------------------
  HF.terrainTypes = function () {
    return HF && HF.T ? Object.assign({}, HF.T) : {};
  };
  // Tabla de edificios (B)
  // ------------------------------------------------------------------
  HF.buildingTypes = function () {
    return HF && HF.B ? Object.assign({}, HF.B) : {};
  };

  // ── Fase 2: métrica determinista de inflación ──
  // metricaInflacion = {
  //   emisoresValidos, totalCasillas, casillasCubiertasPropias,
  //   casillasEnInflacion, ratioInflacion
  // }
  // - emisoresValidos: celdas propias con edificación vial (isRoad) alcanzables
  //   desde la capital por la red vial propia (BFS por vecinos hexagonales).
  // - casillasCubiertasPropias: celdas propias a hexDist <= 2 de un emisor
  //   válido, excluyendo agua/montaña/río (sin cobertura a través de ellas).
  // - casillasEnInflacion: celdas propias con reconversionRestante > 0.
  // - ratioInflacion: casillasEnInflacion / totalCasillas (0 si total = 0).
  // Sin aleatoriedad, sin fechas de sistema: puro conteo determinista.
  HF.calcularMetricaInflacion = function (g, f) {
    const out = {
      emisoresValidos: 0,
      totalCasillas: 0,
      casillasCubiertasPropias: 0,
      casillasEnInflacion: 0,
      ratioInflacion: 0
    };
    if (!g || !g.cells || !f) return out;
    const cells = g.cells;
    const B_CIUDAD = 5;
    const cap = cells.find(c => c && c.cap === 1 && c.b === B_CIUDAD && c.o === f.id);
    if (!cap) return out;
    for (const c of cells) if (c && c.o === f.id) out.totalCasillas++;
    const own = [];
    for (const c of cells) if (c && c.o === f.id) own.push(c);
    const neighborsOf = cell => own.filter(o => HF.hexDist(cell, o) === 1);
    const ROAD = { 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 };
    const seen = new Set([cap.i]);
    const queue = [cap];
    const emisores = [];
    while (queue.length > 0) {
      const c = queue.shift();
      if (ROAD[c.b]) emisores.push(c);
      for (const n of neighborsOf(c)) {
        if (!seen.has(n.i)) { seen.add(n.i); queue.push(n); }
      }
    }
    out.emisoresValidos = emisores.length;
    const covered = new Set();
    for (const e of emisores) {
      for (const c of own) {
        if (covered.has(c.i)) continue;
        const d = HF.hexDist(e, c);
        if (d > 2) continue;
        if (c.t === 2 || c.t === 3 || c.t === 4) continue;
        covered.add(c.i);
      }
    }
    out.casillasCubiertasPropias = covered.size;
    for (const c of own) if ((c.reconversionRestante | 0) > 0) out.casillasEnInflacion++;
    out.ratioInflacion = out.totalCasillas > 0 ? out.casillasEnInflacion / out.totalCasillas : 0;
    return out;
  };

  // Log de telemetría de la métrica (solo si enabled): nunca rompe el juego.
  HF.reportMetricaInflacion = function (g, f) {
    if (!g || !f || !f.metricaInflacion) return;
    if (!HF.configInflacion || !HF.configInflacion.enabled) return;
    if (HF.telemetry && typeof HF.telemetry.reportEvent === 'function') {
      try {
        HF.telemetry.reportEvent('inflacion_metrica', {
          turn: g.turn,
          faction: f.id,
          emisoresValidos: f.metricaInflacion.emisoresValidos,
          totalCasillas: f.metricaInflacion.totalCasillas,
          casillasCubiertasPropias: f.metricaInflacion.casillasCubiertasPropias,
          casillasEnInflacion: f.metricaInflacion.casillasEnInflacion,
          ratioInflacion: f.metricaInflacion.ratioInflacion
        });
      } catch (e) { /* la telemetría nunca rompe el juego */ }
    }
    if (HF.configInflacion.logConsolaDev && G.console && G.console.log) {
      try {
        G.console.log('[inflacion] turno ' + g.turn + ' facción ' + f.id, f.metricaInflacion);
      } catch (e) { /* noop */ }
    }
  };

  // ── Fase 3: estado acumulado I_t y multiplicadores (ACTIVACIÓN CONTROLADA) ──
  HF.actualizarI_t = function (f) {
    const cfg = HF.configInflacion;
    if (!cfg) return f.inflacion = 0 || 0;
    const r = (f && f.metricaInflacion && f.metricaInflacion.ratioInflacion) || 0;
    let d = cfg.kSube * Math.max(0, r - cfg.bandaAlta) - cfg.kBaja * Math.max(0, cfg.bandaBaja - r);
    d = Math.max(-cfg.maxDeltaTurno, Math.min(cfg.maxDeltaTurno, d));
    const prev = (f.inflacion || 0);
    const I = Math.max(0, Math.min(cfg.maxInflacion, prev + d));
    f.inflacion = I;
    return I;
  };

  // Multiplicador de coste por categoría (edificios|caminos|unidades|mantenimiento)
  HF.multCoste = function (f, kind) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled) return 1;
    const w = cfg.pesos[kind] != null ? cfg.pesos[kind] : 1;
    return 1 + w * ((f && f.inflacion) || 0);
  };

  // Multiplicador de producción
  HF.multProd = function (f) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled) return 1;
    const w = cfg.pesos.produccion != null ? cfg.pesos.produccion : 1;
    return Math.max(0, 1 - w * ((f && f.inflacion) || 0));
  };

  // Aplica el multiplicador de coste a un objeto {gold,food,wood} y redondea.
  HF.aplicarCoste = function (costo, f, kind) {
    if (!costo) return costo;
    const m = HF.multCoste(f, kind);
    if (m === 1) return costo;
    const out = {};
    for (const k of ['gold', 'food', 'wood']) {
      const v = (costo && costo[k] != null) ? costo[k] : 0;
      out[k] = Math.max(1, HF.redondeoCoste(v * m));
    }
    return out;
  };

  // Aplica el multiplicador de producción a un objeto {gold,food,wood} y redondea.
  HF.aplicarProduccion = function (prod, f) {
    if (!prod) return prod;
    const m = HF.multProd(f);
    if (m === 1) return prod;
    const out = {};
    for (const k of ['gold', 'food', 'wood']) {
      const v = (prod && prod[k] != null) ? prod[k] : 0;
      out[k] = HF.redondeoProd(v * m);
    }
    return out;
  };

})(typeof window !== 'undefined' ? window : globalThis);
