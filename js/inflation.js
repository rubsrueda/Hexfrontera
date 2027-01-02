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
    // Rediseño de Ruben (01-01-2027), sustituye el recorte v265: dos
    // ratios simétricos, cada uno mueve I ±0,05/turno y se suman solo si
    // ocurren el mismo turno. Tope 0,75: llegar ahí es ignorar las
    // señales; gestionando, baja tanto como sube.
    //   TERRITORIO: ratio = casillas sin proteger / casillas protegidas
    //     (protegida = propia a hexDist <= 2 de una ciudad emisora:
    //     comunicada por ruta vial a la capital y sin reconversión;
    //     corrección de Ruben 01-01-2027: cuentan las casillas, ej.
    //     25 sin proteger / 16 protegidas = 1,56 > 1 → +0,05)
    //   BANCA: ratio = (deuda viva + oro obtenido por cambios/préstamos
    //     este turno) / ingresos totales por turno valorados en oro
    //   ratio > 1 → +0,05 · ratio < 1 → −0,05 · ratio = 1 → 0
    //   (umbral bajado de 1,25 a 1 por Ruben, 01-01-2027: sin banda muerta)
    maxInflacion: 0.75,
    pasoTurno: 0.05,
    umbralSube: 1,
    umbralBaja: 1,
    maxDeltaTurno: 0.10,           // suma de las dos presiones (para logs)
    logConsolaDev: false,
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


  // Deuda viva en oro: empréstito de capital (cuotas restantes) +
  // préstamos diplomáticos/de mercado donde la facción es prestataria
  // (totalOwed). Es el primer término del ratio de banca.
  HF.deudaVivaInflacion = function (g, f) {
    if (!f) return 0;
    let n = 0;
    if (f.loan && f.loan.turns > 0) n += f.loan.turns * (f.loan.perTurn || 0);
    if (g && g.treaties && typeof g.treaties.values === 'function') {
      for (const t of g.treaties.values()) {
        const ln = t && t.loanTerms;
        if (t && (t.status === 'active' || t.status === 'in_arrears') && ln && ln.borrower === f.id)
          n += Math.max(0, ln.totalOwed || 0);
      }
    }
    return n;
  };

  // Ingresos totales por turno valorados en oro: cada recurso se valora
  // a su precio de banca sin comisión (producción de oro / producción
  // del recurso). Se usa el ingreso bruto (antes del multiplicador de
  // producción de la propia inflación) para que el denominador no se
  // encoja al subir I y el ratio no se retroalimente.
  HF.ingresosOroInflacion = function (g, f) {
    if (!g || !f || typeof HF.income !== 'function' || !Array.isArray(f.tags)) return 0;
    let inc;
    try { inc = HF.income(g, f, null) || {}; } catch (e) { return 0; }
    const m = HF.multProd ? HF.multProd(f) : 1;
    const gross = k => {
      const v = Math.max(0, +inc[k] || 0);
      return m > 0 ? v / m : v;
    };
    const gold = gross('gold'), food = gross('food'), wood = gross('wood');
    let total = gold;
    if (food > 0 && gold > 0) total += food * (gold / food);
    if (wood > 0 && gold > 0) total += wood * (gold / wood);
    return total;
  };

  // Paso simétrico de un ratio (regla de Ruben): >1 sube, <1 baja, =1 estable.
  HF.pasoRatioInflacion = function (ratio) {
    const cfg = HF.configInflacion || {};
    const paso = cfg.pasoTurno != null ? cfg.pasoTurno : 0.05;
    const sube = cfg.umbralSube != null ? cfg.umbralSube : 1;
    const baja = cfg.umbralBaja != null ? cfg.umbralBaja : 1;
    if (typeof ratio !== 'number' || isNaN(ratio)) return 0;
    if (ratio > sube) return paso;
    if (ratio < baja) return -paso;
    return 0;
  };

  HF.calcularMetricaInflacion = function (g, f) {
    const out = {
      emisoresValidos: 0,
      totalCasillas: 0,
      casillasCubiertasPropias: 0,
      casillasEnInflacion: 0,
      ratioInflacion: 0,
      ciudadesGestionadas: 0,
      ciudadesSinGestionar: 0,
      ratioTerritorial: 0,
      deudaViva: 0,
      oroObtenidoBanca: 0,
      ingresosOro: 0,
      ratioBanca: 0
    };
    if (!g || !g.cells || !f) return out;
    const cob = HF.coberturaInflacion(g, f);
    out.emisoresValidos = cob.emisores.length;
    out.totalCasillas = cob.totalCasillas;
    out.casillasCubiertasPropias = cob.cubiertas.length;
    out.casillasEnInflacion = cob.sinCubrir.length;
    out.ratioInflacion = cob.totalCasillas > 0 ? cob.sinCubrir.length / cob.totalCasillas : 0;
    out.ciudadesGestionadas = cob.emisores.length;
    out.ciudadesSinGestionar = cob.ciudadesNoEmisoras.length;
    // Ratio territorial por casillas (Ruben, 01-01-2027): sin proteger /
    // protegidas. Sin ninguna protegida y con territorio propio, infinito.
    out.ratioTerritorial = out.casillasCubiertasPropias > 0
      ? out.casillasEnInflacion / out.casillasCubiertasPropias
      : (out.casillasEnInflacion > 0 ? Infinity : 0);
    out.deudaViva = HF.deudaVivaInflacion(g, f);
    const pendiente = typeof f.volumenBancaPendiente === 'number' && isFinite(f.volumenBancaPendiente)
      ? Math.max(0, f.volumenBancaPendiente) : 0;
    out.oroObtenidoBanca = pendiente;
    out.ingresosOro = HF.ingresosOroInflacion(g, f);
    const numerador = out.deudaViva + pendiente;
    out.ratioBanca = out.ingresosOro > 0
      ? numerador / out.ingresosOro
      : (numerador > 0 ? Infinity : 0);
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
    const base = cfg && cfg.maxInflacion != null ? cfg.maxInflacion : 0.75;
    return f && typeof f.inflCap === 'number' && isFinite(f.inflCap) ? Math.min(base, Math.max(0, f.inflCap)) : base;
  };
  const escalaDe = f => f && typeof f.inflScale === 'number' && isFinite(f.inflScale)
    ? Math.max(0, Math.min(1, f.inflScale)) : 1;
  const inflacionDe = function (f) {
    const I = f && typeof f.inflacion === 'number' && isFinite(f.inflacion) ? f.inflacion : 0;
    return Math.max(0, Math.min(capDe(f), I));
  };

  // Acumula el ORO OBTENIDO en banca este turno (cambios recurso→oro y principal de préstamos; gastar oro en recursos no suma). Lo llaman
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


  // Concesiones (Ruben, 01-01-2027): sacrificio activo con funciones que
  // ya existen —pagar toda la deuda de una (banca + jugadores) o
  // desmovilizar una unidad valorada en oro—. Sin entregar recursos ni
  // ceder ciudades: eso no existe en el juego. La reducción usa la misma
  // lógica de la banca: ratio = sacrificio en oro / ingresos por turno
  // valorados en oro; cada 1,0 de ratio baja un paso (0,05), sin pasar
  // de la inflación actual. Además, al desaparecer la deuda, el ratio
  // de banca de los turnos siguientes ya no presiona al alza.
  HF.reducirInflacionConcesion = function (g, f, sacrificioOro) {
    const cfg = HF.configInflacion;
    const antes = inflacionDe(f);
    if (!cfg || !cfg.enabled || !f) return { reduccion: 0, ratio: 0, inflacion: antes };
    const sac = typeof sacrificioOro === 'number' && isFinite(sacrificioOro)
      ? Math.max(0, sacrificioOro) : 0;
    if (sac <= 0 || antes <= 0) return { reduccion: 0, ratio: 0, inflacion: antes };
    const ingresos = HF.ingresosOroInflacion(g, f);
    const ratio = ingresos > 0 ? sac / ingresos : 1;
    const paso = cfg.pasoTurno != null ? cfg.pasoTurno : 0.05;
    const reduccion = Math.min(antes, escalaDe(f) * paso * ratio);
    f.inflacion = Math.max(0, antes - reduccion);
    f.inflacionDeltaUltimo = -reduccion;
    f.inflacionCausaUltima = { territorial: 0, banca: 0, concesion: -reduccion };
    return { reduccion: reduccion, ratio: ratio, inflacion: f.inflacion };
  };

  HF.actualizarI_t = function (f) {
    const cfg = HF.configInflacion;
    if (!cfg || !cfg.enabled || !f) return inflacionDe(f);
    const m = f.metricaInflacion || {};
    // Oro obtenido en banca este turno: se consume una sola vez aquí.
    // La métrica ya lo incluyó en ratioBanca; si no hay métrica (tests
    // antiguos), el pendiente se consume igual para no recobrarlo.
    const oro = typeof f.volumenBancaPendiente === 'number' && isFinite(f.volumenBancaPendiente)
      ? Math.max(0, f.volumenBancaPendiente) : 0;
    f.volumenBancaPendiente = 0;
    f.volumenBancaUltimo = oro;
    const dTerr = HF.pasoRatioInflacion(m.ratioTerritorial);
    const dBanca = HF.pasoRatioInflacion(m.ratioBanca);
    const d = escalaDe(f) * (dTerr + dBanca);
    const antes = inflacionDe(f);
    const I = Math.max(0, Math.min(capDe(f), antes + d));
    f.inflacion = I;
    f.inflacionDeltaUltimo = I - antes;
    f.inflacionCausaUltima = { territorial: escalaDe(f) * dTerr, banca: escalaDe(f) * dBanca };
    if (f.metricaInflacion) {
      f.metricaInflacion.volumenBanca = oro;
      f.metricaInflacion.deltaTerritorial = f.inflacionCausaUltima.territorial;
      f.metricaInflacion.deltaBanca = f.inflacionCausaUltima.banca;
      f.metricaInflacion.deltaTotal = f.inflacionDeltaUltimo;
    }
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
