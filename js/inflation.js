(function (G) {
  const HF = G.HF = G.HF || {};

  // ── Configuración de inflación (Fase 3, activada) ──
  // Diseño: Actividades/actividades_pendientes/inflacion.md. La Fase 3
  // (I_t con inercia + multiplicadores en el pipeline central) está
  // completada y su compuerta manda activar con enabled = true y validar
  // en partida; con enabled = false hay paridad total (mult = 1, I_t no
  // se actualiza ni se descuenta la reconversión).
  // Cuando enabled === true, los multiplicadores se aplican en el pipeline
  // central (buildCost, unitCost, unitUpkeep, income) mediante:
  //   mult_x = 1 + w_x · I_t   (costes)
  //   mult_prod = max(0, 1 − w_prod · I_t)   (producción)
  // El momento de ejecución es al inicio del turno (startTurn), antes de settle().
  HF.configInflacion = {
    enabled: true,                 // Fase 3 completada: activación controlada
    reconversionTurnosBase: 3,     // Turnos iniciales de reconversión tras absorber
    maxInflacion: 0.50,            // Tope global (50%; era 75%, reducido 31-12-2026: en simulación I vivía en el tope desde T11)
    maxDeltaTurno: 0.10,           // Variación máxima por turno (±0.10; era ±0.15)
    bandaBaja: 0.05,               // Umbral inferior para descenso
    bandaAlta: 0.10,               // Umbral superior para subida
    kSube: 0.7,                    // Velocidad de subida (era 1.0)
    kBaja: 0.5,                    // Velocidad de descenso
    // Banca → inflación (decisión de Ruben, 30-12-2026): cambiar recursos
    // en la banca o tomar el empréstito de capital alimenta la presión
    // inflacionaria en proporción al volumen en equivalente-oro del turno.
    //   presionBanca = V / (V + bancaVolumenRef)        (0..1, saturante)
    //   ΔI_banca     = kBanca · presionBanca
    // ΔI_banca se SUMA al ΔI territorial antes del clamp ±maxDeltaTurno:
    // vender madera en masa para crecer encarece la economía, y gestionar
    // ciudades/caminos (ratio bajo → término territorial negativo, hasta
    // −0.025/turno) compensa operaciones moderadas. Ejemplos con V en oro:
    // empréstito 50 → +0.017; venta de 100 → +0.029; venta de 300 → +0.055
    // (antes del término territorial y del clamp). Sin banca, ΔI_banca = 0.
    kBanca: 0.10,                  // Peso máximo de la banca en ΔI por turno
    bancaVolumenRef: 250,          // Volumen (oro) que da presionBanca = 0.5
    logConsolaDev: false,          // Log por turno solo en depuración explícita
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
  // Según la spec (inflacion.md, Fase 2):
  // - P = casillas propias (totalCasillas).
  // - EmisoresValidos (E): CIUDADES propias con reconversionRestante === 0
  //   y ruta vial continua propia hasta la Capital (BFS por casillas
  //   propias con edificación vial: camino/campamento/pueblo/ciudad/
  //   bastión). La Capital entra salvo reconversión.
  // - CasillasCubiertas (C): casillas propias a hexDist <= 2 de un emisor
  //   (distancia geométrica de grilla, sin atravesar ni excluir terreno).
  // - casillasEnInflacion = |P \ C|; ratioInflacion = |P \ C| / |P|
  //   (0 si |P| = 0). Sin capital propia no hay emisores ni presión: la
  //   métrica devuelve ceros (caso no cubierto por la spec).
  // Sin aleatoriedad, sin fechas de sistema: puro conteo determinista.
  // Detalle de cobertura para pintar el territorio protegido en el mapa
  // político (idea de Ruben, 30-12-2026): misma cuenta que la métrica,
  // con los índices de casilla de cada conjunto. Fuente única: la métrica
  // se deriva de aquí, así lo pintado y lo que alimenta I_t no divergen.
  // - emisores: ciudades propias comunicadas (ruta vial propia continua
  //   hasta la capital por camino/campamento/pueblo/ciudad/bastión) y sin
  //   reconversión pendiente. La capital emite si no está en reconversión.
  // - cubiertas: casillas propias a hexDist <= 2 de un emisor (19 por
  //   ciudad aislada: ella y las 18 de alrededor; solo cuentan las propias).
  // - sinCubrir: casillas propias fuera de todo radio; son las del ratio.
  // - ciudadesNoEmisoras: ciudades propias que no emiten (sin ruta vial a
  //   la capital o en reconversión).
  // Sin capital propia no emite nadie: todo el territorio queda sin cubrir.
  HF.coberturaInflacion = function (g, f) {
    const out = { emisores: [], cubiertas: [], sinCubrir: [], ciudadesNoEmisoras: [], totalCasillas: 0, capital: -1 };
    if (!g || !g.cells || !f) return out;
    const cells = g.cells;
    const B_CIUDAD = 5;
    const own = cells.filter(c => c && c.o === f.id);
    out.totalCasillas = own.length;
    const cap = cells.find(c => c && c.cap === 1 && c.b === B_CIUDAD && c.o === f.id);
    const emisores = [];
    if (cap) {
      out.capital = cap.i;
      const ROAD = { 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 };
      const byCoord = new Map();
      for (const c of own) byCoord.set(c.q + ',' + c.r, c);
      const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
      const seen = new Set();
      if (ROAD[cap.b]) {
        seen.add(cap.i);
        const queue = [cap];
        while (queue.length > 0) {
          const c = queue.shift();
          if (c.b === B_CIUDAD && (c.reconversionRestante | 0) === 0) emisores.push(c);
          for (const [dq, dr] of DIRS) {
            const n = byCoord.get((c.q + dq) + ',' + (c.r + dr));
            if (n && ROAD[n.b] && !seen.has(n.i)) { seen.add(n.i); queue.push(n); }
          }
        }
      }
    }
    const emisorIdx = new Set(emisores.map(c => c.i));
    out.emisores = emisores.map(c => c.i);
    out.ciudadesNoEmisoras = own
      .filter(c => c.b === B_CIUDAD && !emisorIdx.has(c.i)).map(c => c.i);
    const covered = new Set();
    for (const e of emisores)
      for (const c of own)
        if (!covered.has(c.i) && HF.hexDist(e, c) <= 2) covered.add(c.i);
    out.cubiertas = own.filter(c => covered.has(c.i)).map(c => c.i);
    out.sinCubrir = own.filter(c => !covered.has(c.i)).map(c => c.i);
    return out;
  };

  HF.calcularMetricaInflacion = function (g, f) {
    const out = {
      emisoresValidos: 0,
      totalCasillas: 0,
      casillasCubiertasPropias: 0,
      casillasEnInflacion: 0,
      ratioInflacion: 0
    };
    if (!g || !g.cells || !f) return out;
    const cob = HF.coberturaInflacion(g, f);
    // Sin capital propia no hay presión (caso no cubierto por la spec):
    // la métrica sigue devolviendo ceros aunque el detalle pinte todo
    // el territorio sin cubrir.
    if (cob.capital < 0) return out;
    out.emisoresValidos = cob.emisores.length;
    out.totalCasillas = cob.totalCasillas;
    out.casillasCubiertasPropias = cob.cubiertas.length;
    out.casillasEnInflacion = cob.sinCubrir.length;
    out.ratioInflacion = cob.totalCasillas > 0 ? cob.sinCubrir.length / cob.totalCasillas : 0;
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
  // I_t saneado: un valor corrupto (NaN, negativo, sobre el tope) nunca
  // debe traducirse en costes absurdos.
  // Primera partida (acuario): f.inflCap/f.inflScale reducen tope y pesos
  // SOLO en esa partida (simulación 31-12: con tope 0,75 el novato gana 0%
  // y el 98% se congela; con 0,25 y pesos 0,5 la economía vive). El balance
  // general no se toca: sin estos campos, todo es como siempre.
  const capDe = f => {
    const cfg = HF.configInflacion;
    const base = cfg && cfg.maxInflacion != null ? cfg.maxInflacion : 0.50;
    return f && typeof f.inflCap === 'number' && isFinite(f.inflCap) ? Math.min(base, Math.max(0, f.inflCap)) : base;
  };
  const escalaDe = f => f && typeof f.inflScale === 'number' && isFinite(f.inflScale)
    ? Math.max(0, Math.min(1, f.inflScale)) : 1;
  const inflacionDe = function (f) {
    const I = f && typeof f.inflacion === 'number' && isFinite(f.inflacion) ? f.inflacion : 0;
    return Math.max(0, Math.min(capDe(f), I));
  };

  // Acumula el volumen de banca del turno en equivalente-oro. Lo llaman
  // bankTrade/bankExchange/bankTradeLegacy y el empréstito de capital al
  // ejecutarse (también en repetición: las acciones [5]/[10]/[11]/[12] se
  // reaplican y acumulan lo mismo, así I_t se reconstruye exacto). El
  // pendiente viaja en el guardado y en el snapshot de undo.
  HF.registrarVolumenBanca = function (f, volumenOro) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled || !f) return 0;
    const v = typeof volumenOro === 'number' && isFinite(volumenOro) ? Math.max(0, volumenOro) : 0;
    const prev = typeof f.volumenBancaPendiente === 'number' && isFinite(f.volumenBancaPendiente)
      ? Math.max(0, f.volumenBancaPendiente) : 0;
    f.volumenBancaPendiente = prev + v;
    return f.volumenBancaPendiente;
  };

  HF.actualizarI_t = function (f) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled || !f) return inflacionDe(f);
    const rRaw = f.metricaInflacion && f.metricaInflacion.ratioInflacion;
    const r = typeof rRaw === 'number' && isFinite(rRaw) ? Math.max(0, Math.min(1, rRaw)) : 0;
    let d = escalaDe(f) * cfg.kSube * Math.max(0, r - cfg.bandaAlta) - cfg.kBaja * Math.max(0, cfg.bandaBaja - r);
    // Presión de banca del turno anterior, consumida una sola vez aquí.
    const V = typeof f.volumenBancaPendiente === 'number' && isFinite(f.volumenBancaPendiente)
      ? Math.max(0, f.volumenBancaPendiente) : 0;
    const presionBanca = V > 0 ? V / (V + cfg.bancaVolumenRef) : 0;
    d += escalaDe(f) * cfg.kBanca * presionBanca;
    f.volumenBancaPendiente = 0;
    f.volumenBancaUltimo = V;
    f.presionBancaUltima = presionBanca;
    if (f.metricaInflacion) {
      f.metricaInflacion.volumenBanca = V;
      f.metricaInflacion.presionBanca = presionBanca;
    }
    d = Math.max(-cfg.maxDeltaTurno, Math.min(cfg.maxDeltaTurno, d));
    const I = Math.max(0, Math.min(capDe(f), inflacionDe(f) + d));
    f.inflacion = I;
    return I;
  };

  // Multiplicador de coste por categoría (edificios|caminos|unidades|mantenimiento)
  HF.multCoste = function (f, kind) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled) return 1;
    const w = cfg.pesos[kind] != null ? cfg.pesos[kind] : 1;
    return 1 + escalaDe(f) * w * inflacionDe(f);
  };

  // Multiplicador de producción
  HF.multProd = function (f) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled) return 1;
    const w = cfg.pesos.produccion != null ? cfg.pesos.produccion : 1;
    return Math.max(0, 1 - escalaDe(f) * w * inflacionDe(f));
  };

  // Aplica el multiplicador de coste a un objeto {gold,food,wood} y redondea.
  // Solo escala los recursos presentes y positivos: un coste sin madera no
  // cobra madera y un componente a 0 sigue a 0 (el suelo max(1, …) de la
  // spec es por componente cobrado, no una invención de recursos).
  HF.aplicarCoste = function (costo, f, kind) {
    if (!costo) return costo;
    const m = HF.multCoste(f, kind);
    if (m === 1) return costo;
    const out = {};
    for (const k of Object.keys(costo)) {
      const v = costo[k];
      out[k] = typeof v === 'number' && v > 0 ? Math.max(1, HF.redondeoCoste(v * m)) : v;
    }
    return out;
  };

  // Aplica el multiplicador de producción a un objeto {gold,food,wood} y
  // redondea a la baja, conservando claves y ceros tal cual.
  HF.aplicarProduccion = function (prod, f) {
    if (!prod) return prod;
    const m = HF.multProd(f);
    if (m === 1) return prod;
    const out = {};
    for (const k of Object.keys(prod)) {
      const v = prod[k];
      out[k] = typeof v === 'number' && v > 0 ? HF.redondeoProd(v * m) : v;
    }
    return out;
  };

})(typeof window !== 'undefined' ? window : globalThis);
