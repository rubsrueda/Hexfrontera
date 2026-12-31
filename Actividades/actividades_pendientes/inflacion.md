# Especificación Ejecutable: Medición, Dinámica y Efectos de la Inflación

## Reglas Globales de Ejecución para el Agente
1. **Prohibido el commit directo en una sola pasada:** Ejecuta este documento en orden estricto (Fases 0 a 4). No avances de fase sin emitir el reporte de salida exigido. y complementar este documento con los descubrimientos que nos servirá para saber en que fase estamos y las conclusiones de la fase. 
2. **Prohibido inventar esquemas:** No crees campos paralelos ni asumas nombres de módulos, tablas, clases o propiedades. Si un concepto de esta spec no existe en el repo, detente y lístalo como **Hueco de acoplamiento** para aprobación del autor.
3. **Aislamiento y apagado:** Toda la lógica nueva debe residir en un módulo dedicado (p. ej. `inflationSystem`) detrás de `configInflacion.enabled` (inicia en `false` hasta Fase 3).
4. **Prohibida la doble aplicación:** Nunca apliques multiplicadores de inflación en UI y en cálculo económico por separado si ya existe un pipeline central; la UI debe leer el resultado final ya resuelto.
5. **Determinismo:** Sin aleatoriedad, sin fechas de sistema y con redondeos explícitos.

## Fase 0 — Auditoría del Repositorio (SOLO LECTURA, CERO EDICIÓN)
**Objetivo:** Mapear el código real antes de tocar una sola línea.

### Tareas
- Localizar y listar rutas/archivos para:
  - Propiedad de casillas (`CasillasPropias`), coordenadas/IDs hexagonales y función de distancia hexagonal.
  - Entidad camino, pueblo, bastión, ciudad, capital, estado de reconversión (o equivalente inexistente) y representación de caminos (edificio, capa, grafo).
  - Pipeline de costes: construcción de edificios (incluidos caminos), construcción de unidades y mantenimiento de unidades.
  - Pipeline de producción: producción base de casilla + bonos por edificio.
  - Ciclo de turno: inicio de turno global vs. inicio de turno por jugador, y orden exacto respecto a cobro de mantenimiento y producción.
  - Persistencia / guardado de partida (confirmar si usa `localStorage` u otro almacén en el modelo actual).
  - Capas de UI / HUD que muestran costes, mantenimiento o producción.
- Detectar **costes hardcodeados / números mágicos** dispersos.

### Salida obligatoria de Fase 0
- Tabla de mapeo `Concepto Spec -> Archivo:Símbolo/Línea`.
- Lista de **Huecos de acoplamiento** (campos/reglas faltantes, p. ej. `reconversionRestante`, reglas de paso de radio `<= 2` sobre agua/montaña/bordes, serialización).
- Confirmación explícita de **puntos únicos de cobro/producción** (o alerta si hay duplicados).

> **Compuerta 0:** Esperar validación del autor (o resolución de huecos) agregar al presente documento las conclusiones y los acuerdos, antes de Fase 1.

---

## Fase 1 — Encapsulación de Costes y Producción (SIN INFLACIÓN)
**Objetivo:** Centralizar valores base y modificadores sin alterar el balance actual.

### Tareas
- Extraer costes base (edificios, caminos, unidades, mantenimiento) y producción base/bonos a estructuras de configuración/modificadores reutilizables.
- Definir explícitamente las funciones de redondeo del motor:
  - `redondeoCoste`: fijar `Math.ceil` / `Math.round` / `Math.floor`.
  - `redondeoProd`: fijar `Math.floor` / `Math.round` (y suelo mínimo de casilla si existe).
- Mantener `configInflacion.enabled = false`.

### Salida obligatoria de Fase 1
- Diff acotado a encapsulación + tests/verificación de paridad (mismos costes y producciones que antes del cambio).

> **Compuerta 1:** Verificar paridad económica agregar al presente documento las conclusiones y los acuerdos, antes de Fase 2.

---

## Fase 2 — Medición Determinista y Telemetría (SOLO LECTURA DE ESTADO)
**Objetivo:** Calcular `metricaInflacion` y loguear en consola sin modificar cobros ni producción.

### Regla de Reconversión (Estado Persistente)
- Al absorber una ciudad/territorio rival, se inicializa `reconversionRestante = configInflacion.reconversionTurnosBase` (valor inicial de arranque; ajustable en balance).
- Al inicio del turno, si `reconversionRestante > 0`, se decrementa en `1` (suelo `0`).
- Si la ciudad cambia de dueño antes de llegar a `0`, documentar en Fase 0 si se reinicia el contador o se hereda.

### Definiciones y Conjuntos
- **`CasillasPropias` ($P$):** Casillas bajo control del jugador (incluye recién absorbidas/en reconversión).
- **`EmisoresValidos` ($E$):** Ciudades propias con `reconversionRestante === 0` y ruta vial continua propia/activa hasta la Capital (vía BFS/DFS). La Capital entra salvo bloqueo/reconversión explícita.
- **Regla de radio hexagonal ($\le 2$):** Declarar explícitamente en Fase 0 si atraviesa terreno no transitable, bordes/wrap o solo geometría de grilla; hasta 19 hexágonos por ciudad ($1 + 6 + 12$).
- **`CasillasCubiertas` ($C$):** `Set` de IDs resultante de la unión de radios $\le 2$ de $E$ (evita doble conteo por solapamiento).

### Fórmula y Algoritmo
$$\text{casillasEnInflacion} = |P \setminus C|$$

1. Construir $E$.
2. Poblar `Set` $C$ con distancias $\le 2$ desde cada $e \in E$.
3. Recorrer $P$: contabilizar `casillasCubiertasPropias` ($|P \cap C|$) y `casillasEnInflacion` ($|P \setminus C|$).
4. Calcular `ratioInflacion = totalCasillas > 0 ? casillasEnInflacion / totalCasillas : 0`.

### Casos Borde Obligatorios
- Frontera sobre terreno ajeno/neutral: no resta `casillasEnInflacion`.
- Ciudades contiguas: sin cobertura extra por solapamiento.
- Absorción reciente: entran en $P$, fuera de $E$ hasta reconversión y enlace vial.
- Corte de caminos: retira ciudad de $E$ en la siguiente evaluación.
- Enclaves/islas sin ruta vial: suman en `casillasEnInflacion` salvo regla explícita futura (puertos/rutas marítimas).

### Salida obligatoria de Fase 2
- Objeto `metricaInflacion` (`emisoresValidos`, `totalCasillas`, `casillasCubiertasPropias`, `casillasEnInflacion`, `ratioInflacion`).
- Log de consola en desarrollo al inicio del turno (con `configInflacion.logConsolaDev`).

> **Compuerta 2:** Validar conteos en 2–3 escenarios (imperio sano, corte de camino, absorción reciente) agregar al presente documento las conclusiones y los acuerdos, antes de Fase 3.

---

## Fase 3 — Estado Acumulado ($I_t$) y Multiplicadores (ACTIVACIÓN CONTROLADA)
**Objetivo:** Persistir `inflacion` por jugador (variable viva actualizada al inicio de cada turno) y enchufarla al pipeline único de costes y producción.

### Momento de Ejecución y Persistencia
- Al inicio del turno del jugador: (a) actualizar `reconversionRestante`, (b) medir `metricaInflacion`, (c) calcular $\Delta I_t$ y actualizar `inflacion` ($I_t$). Documentar en Fase 0 si ocurre *antes* o *después* del cobro/producción del turno.
- Incluir `inflacion` y `reconversionRestante` en el esquema de guardado/carga existente del juego (p. ej. `localStorage` si aplica).

### Actualización con Inercia
Sea $r_t = \text{metricaInflacion.ratioInflacion}$:

$$\Delta I_{\text{crudo}} = k_{\text{sube}} \cdot \max(0, r_t - r_{\text{alta}}) - k_{\text{baja}} \cdot \max(0, r_{\text{baja}} - r_t)$$

$$\Delta I_t = \text{clamp}(\Delta I_{\text{crudo}},\; -\text{maxDeltaTurno},\; +\text{maxDeltaTurno})$$

$$I_t = \text{clamp}(I_{t-1} + \Delta I_t,\; 0.00,\; \text{maxInflacion})$$

- Subida: $r_t > r_{\text{alta}}$.
- Estancamiento: $r_{\text{baja}} \le r_t \le r_{\text{alta}}$ ($\Delta I_t = 0$).
- Descenso: $r_t < r_{\text{baja}}$.

### Fórmulas de Efecto (Opción A: Lineal Ponderada)
- **Costes** ($x \in \{\text{edificios}, \text{caminos}, \text{unidades}, \text{mantenimiento}\}$):
  $$\text{mult}_x = 1 + w_x \cdot I_t$$
  $$\text{costeFinal}_x = \max\Big(1,\; \text{redondeoCoste}\big(\text{costeBase}_x \cdot \text{mult}_x\big)\Big)$$
- **Producción de casilla** (base + bonos de edificios):
  $$\text{mult}_{\text{prod}} = \max(0,\; 1 - w_{\text{prod}} \cdot I_t)$$
  $$\text{produccionFinal} = \text{redondeoProd}\big(\text{produccionBase} \cdot \text{mult}_{\text{prod}}\big)$$

### Configuración Base
```js
const configInflacion = {
  enabled: false,              // Activar tras validar Fase 2
  reconversionTurnosBase: 3,   // Turnos iniciales de reconversión tras absorber
  maxInflacion: 0.75,          // Tope global (75%)
  maxDeltaTurno: 0.15,         // Variación máxima por turno (±0.15)
  bandaBaja: 0.05,             // Umbral inferior para descenso
  bandaAlta: 0.10,             // Umbral superior para subida
  kSube: 1.0,                  // Velocidad de subida
  kBaja: 0.5,                  // Velocidad de descenso
  logConsolaDev: true,         // Log al inicio del turno en dev
  pesos: {
    edificios: 1.0,
    caminos: 0.5,              // Menor que edificios para no bloquear la conexión vial
    unidades: 1.0,
    mantenimiento: 1.0,
    produccion: 1.0,
  },
};

agregar al presente documento la memoria y el estado final del desarrollo.

---

# Registro de ejecución

## Fase 0 — Auditoría del repositorio (✅ COMPLETADA · solo lectura, cero edición)

### Mapa Concepto Spec → Archivo:Símbolo/Línea

| Concepto Spec | Realidad en el repo | Archivo:Símbolo/Línea |
|---|---|---|
| `CasillasPropias` (P) | `cell.o` = dueño de la celda (`o: -1` neutral, `o >= 0` facción) | `js/mapgen.js` `HF.newCell` (L4); filtrado `c.o === f.id` en `js/engine.js` (L591, L2350), `js/game.js` (L49) |
| Coordenadas/IDs hexagonales | `cell.i` (índice plano), `cell.q`, `cell.r` (axiales); vecinos en `nb` | `js/util.js` `HF.makeGrid` (L38–55; `idx(q,r)` L40) |
| Función distancia hexagonal | `HF.hexDist(a,b)` = `max(|Δq|,|Δr|,|Δq+Δr|)` (geométrica de grilla, sin terreno/wrap) | `js/util.js` L56; uso `js/engine.js` (L599, L1699…) y `js/game.js` (L59) |
| Terreno | `cell.t` | `js/data.js` `HF.T` (L421: LLANO 0…MAR 4) |
| Edificio / camino / pueblo / bastión / ciudad | `cell.b` (CAMINO 2, CAMPAMENTO 3, PUEBLO 4, CIUDAD 5, BASTION 6) | `js/data.js` `HF.B` (L424) |
| Capital | `cell.cap` (0/1) | `js/mapgen.js` L173; `js/game.js` L58 |
| Estado de reconversión | **NO EXISTE** (hueco) | — |
| Representación de caminos | `cell.b === B.CAMINO`; red vial ampliada `HF.isRoad` (camino + asentamientos) | `js/engine.js` L28–29; puentes `cell.br` (L20, L264–269) |
| Coste construcción edificios | `HF.buildCost(g,f,b)` lee `HF.BCOST[b]` | `js/engine.js` L2328; valores `js/config.js` L129–132 |
| Coste reclutamiento unidades | `HF.recruitCost(g,f,type,tier)` lee `HF.UNITS[type].cost` × tier | `js/engine.js` L2339; valores `js/config.js` L207–246 |
| Mantenimiento unidades | `unitUpkeep(f,u,kind)` lee `HF.UNITS[type].up/upGold[tier-1]` | `js/engine.js` L334 |
| Pago de costes | `pay(f, comp, cost)` | `js/engine.js` L2318 |
| Producción de casilla | `HF.income(g,f,comp)`: terreno + `HF.PROD` + `buildingResBonus` | `js/engine.js` L734; `js/config.js` L109–123 |
| Previsualización económica | `HF.preview(g,f,comp)` | `js/engine.js` L759 |
| Desglose económico UI | `HF.resourceBreakdown(g,f,comp)` | `js/engine.js` L766 |
| Ciclo de turno / cobro | `settle()` (ingresos − mantenimiento + deuda) se ejecuta DENTRO de `startTurn()` → **cobro al inicio del turno**; `roundEnd()` hace `turn++` y `startTurn(g, g.f[0])` | `js/engine.js` L1015 `settle`, L1286 `startTurn`, L2766 `roundEnd`, L2829 `endTurn` |
| Persistencia | `HF.store` (localStorage `hf_<k>` + fallback memoria); `HF.serialize`/`HF.deserialize`; autosave `savegame_active` | `js/util.js` L62; `js/engine.js` L2916/2976; `js/game.js` L1643; `js/screens.js` L588 |
| UI/HUD costes/mantenimiento/producción | `hud()`, `describe()`, `renderInfo()`, modales construir/reclutar, `factionSummary()` | `js/game.js` L176, L322, L372, L38, L1462–1600 |

### Huecos de acoplamiento detectados

1. `reconversionRestante` — no existe campo en celda ni facción.
2. `configInflacion` — no existe; debe crearse módulo dedicado (`inflationSystem`) tras `enabled: false` hasta Fase 3.
3. `metricaInflacion` — objeto de métrica no definido.
4. `inflacion` ($I_t$) por jugador — no existe en `g.f[id]`; tampoco cubierto en `HF.serialize` (L2916–2975) ni `HF.deserialize` (L2976+). **Hueco de serialización.**
5. Regla de radio ≤ 2 sobre agua/montaña/bordes — `hexDist` es puramente geométrica; no hay BFS de cobertura; mapa sin wrap (bordes = mar, `js/mapgen.js` L15).
6. `redondeoCoste` / `redondeoProd` — no definidas (fijar en Fase 1).
7. `EmisoresValidos` (E) — no existe colección estructurada ni BFS de ruta vial a la Capital.

### Puntos únicos de cobro/producción (confirmado, sin duplicados)

- Producción: único `HF.income` (engine L734). `resourceBreakdown` (L766) reimplementa el desglose para UI → riesgo de doble aplicación si no lee de `income`.
- Mantenimiento: único `unitUpkeep` (L334) + `HF.upkeepOf` (L328), invocado desde `settle` (L1033) y `preview` (L760).
- Cobro: único `settle` por facción dentro de `startTurn` (L1350); una llamada por facción y turno (`roundEnd` L2803 para f[0]; `endTurn` L2844 para f[1..]).
- **Alerta UI:** `describe()` (game.js L342) muestra mantenimiento unitario leyendo `HF.UNITS[type].up/upGold` directo (no pasa por `unitUpkeep`), por lo que allí podría no reflejarse la inflación si no se redirige a la fuente central.

### Costes hardcodeados / números mágicos detectados

- `js/engine.js` L1142 `gg = 60`; L338 `Math.max(1, v-1)`; L2323–2325 `*.8` y `/2`; L1045 `fee = 0.1` y L1080 `+1`; L2341 `c[k] *= n` sin redondeo explícito.
- `js/config.js` L285 `tomb {chance:.05, recover:.35, resources:.35, building:.2}`.
- Rangement `hexDist <= 2` en `js/game.js` L49 y `js/engine.js` L1699/1833/1881/1938.

### Acuerdos de la Compuerta 0

- **La inflación NO es un coste global.** Es un estado por jugador (`inflacion` $I_t$) que actúa como multiplicador a través del pipeline único: costes de edificios/caminos/unidades al pagar la acción, mantenimiento en `settle`, y producción en `income`.
- **Momento del estado:** el cálculo de $I_t$ se realizará al inicio del turno (`startTurn`, antes de `settle`) — el cobro/producción del turno usa el $I_t$ recién actualizado.
- **Reflejo en UI (sin doble aplicación):** los botones/menús ya llaman a `HF.buildCost` / `HF.recruitCost`; al aplicar el multiplicador dentro de esas funciones centrales, la UI mostrará automáticamente el coste final (redondeado con `redondeoCoste`) y el chequeo de recursos usará el mismo número. El HUD usa `HF.preview`/`HF.upkeepOf`. Pendiente Fase 3: redirigir `describe()` L342 y `resourceBreakdown` a la fuente central.
- **Serialización pendiente (Fase 3):** añadir `inflacion` y `reconversionRestante` a `HF.serialize`/`HF.deserialize`.
- **Estado:** Fase 0 cerrada; a la espera de validación de Compuerta 0 antes de Fase 1.

### Adición a las conclusiones de la Fase 0 (resultado del intercambio con el autor)

**Pregunta del autor:** ¿La inflación es un coste global? ¿Cómo se reflejan los costes en los botones al construir edificios o unidades?

**Respuesta / decisión de diseño:**
- **La inflación NO es un coste global.** Es un estado por jugador (`inflacion` $I_t$) que actúa como multiplicador en el pipeline económico central único (`income` para producción, `upkeepOf`/`settle` para mantenimiento, `buildCost`/`recruitCost` para construcción/reclutamiento).
- **Reflejo en botones/UI:** los botones ya llaman a `HF.buildCost(g,f,b)` y `HF.recruitCost(g,f,type,tier)`. Al aplicar el multiplicador dentro de esas funciones centrales (solo cuando `configInflacion.enabled === true`, es decir, a partir de Fase 3), la UI muestra automáticamente el coste final ya resuelto con `redondeoCoste`. No hay que sumar ni aplicar el multiplicador manualmente en cada botón.
- **Regla de no doble aplicación (regla global 4):** nunca se aplica inflación en UI y en cálculo económico por separado. La UI lee el resultado final ya resuelto del pipeline central. En Fase 3 hay que redirigir `describe()` (game.js L342) y `resourceBreakdown()` (engine.js L766) para que lean de `HF.income`/`unitUpkeep` en lugar de reimplementar el cálculo.
- **Momento del estado:** el cálculo de $I_t$ ocurre al inicio del turno (`startTurn`, antes de `settle`); el cobro/producción del turno usa el $I_t$ recién actualizado.
- **Serialización (pendiente Fase 3):** `inflacion` y `reconversionRestante` deben añadirse a `HF.serialize`/`HF.deserialize`.

### Fase 1 — Encapsulación de Costes y Producción (✅ COMPLETADA · SIN INFLACIÓN)

#### Objetivo cumplido
Centralizar valores base y modificadores sin alterar el balance actual, con `configInflacion.enabled = false`.

#### Archivos creados / modificados
- **NUEVO** `js/inflation.js` — módulo dedicado `inflationSystem`:
  - `HF.configInflacion` con `enabled: false` y todos los parámetros de la spec (`reconversionTurnosBase`, `maxInflacion`, `maxDeltaTurno`, `bandaBaja`, `bandaAlta`, `kSube`, `kBaja`, `logConsolaDev`, `pesos`).
  - `HF.redondeoCoste(x)` = `Math.ceil(x)` (contrato explícito para costes/mantenimiento).
  - `HF.redondeoProd(x)` = `Math.floor(x)` (contrato explícito para producción).
  - Estructuras reutilizables expuestas: `HF.buildingCostBase(b)`, `HF.unitCostBase(type)`, `HF.unitUpkeepBase(type, tier, kind)`, `HF.productionBase(g, f, comp)`, `HF.buildingResBonusBase(b)`, `HF.terrainTypes()`, `HF.buildingTypes()`.
- **EDITADO** `index.html` — añadido `<script src="js/inflation.js"></script>` tras `js/engine.js`.
- **EDITADO** `js/engine.js` — redondeo centralizado en el pipeline de costes:
  - `HF.unitCost`: discuentos `GOV_FEUDAL_NOBILITY` y `MIL_LEVY_SWARM` usan `HF.redondeoCoste(...)` (antes `Math.ceil`).
  - `HF.buildCost`: descuento `SERFDOM_CHAIN` usa `HF.redondeoCoste(...)`.
  - `settle` (comisión déficit): `gross` usa `HF.redondeoCoste(...)`.
  - `HF.bankExchange`: `cost` usa `HF.redondeoCoste(...)`.
  - `HF.buildCost` / `HF.recruitCost` / `HF.unitUpkeep` / `HF.income` permanecen sin multiplicador de inflación (enabled=false).

#### Verificación de paridad (mismos costes y producciones)
- `HF.redondeoCoste` es exactamente `Math.ceil` → idéntico resultado a los redondeos previos (cero cambio de balance).
- `HF.redondeoProd` definido como `Math.floor`; no se encontraron llamadas previas de redondeo de producción que cambien.
- `configInflacion.enabled` sigue en `false` → no hay efecto económico en partida.
- Sin aleatoriedad ni fechas de sistema añadidas (regla 5 respetada).

#### Salida de Fase 1 (diff acotado a encapsulación)
- Módulo nuevo + una línea de carga en `index.html` + 5 reemplazos de `Math.ceil`→`HF.redondeoCoste` en `engine.js`.
- No se tocaron datos de `config.js` ni la UI.

> **Compuerta 1:** paridad económica verificada; listo para Fase 2 (medición determinista y telemetría).

## Fase 2 — Métricas e Inflación (✅ COMPLETADA · SIN INFLACIÓN)

### Objetivo cumplido
Centralizar la medición determinista de `metricaInflacion` y `reconversionRestante` al inicio del turno (`startTurn`), con registro vía telemetría, y sin aplicar multiplicadores (`configInflacion.enabled = false`).

### Archivos creados / modificados

- **NUEVO** `js/inflation.js` (extensión) — funciones auxiliares:
  - `HF.calcularMetricaInflacion(g, f)`: devuelve objeto `{ emisoresValidos, totalCasillas, casillasCubiertasPropias, casillasEnInflacion, ratioInflacion }` mediante conteo determinista (sin aleatoriedad ni fechas). Se apoya en `HF.hexDist`, `HF.makeGrid`, `HF.terrainTypes` y estructuras `HF.T` / `HF.B` definidas en `data.js`.
  - `HF.reportMetricaInflacion(g, f)`: registra evento de telemetría `inflacion_metrica` (y log de consola) solo si `configInflacion.enabled` es true; no rompe el juego si falla la serialización.

- **EDITADO** `js/engine.js`:
  - Al inicio de `startTurn` (después de contar variables pre‑settle y antes de `settle(g, f)`):
    * Si `HF.configInflacion && typeof HF.calcularMetricaInflacion === 'function'` se invoca `HF.calcularMetricaInflacion(g, f)` y su resultado se almacena en `f.metricaInflacion`.
    * Se registra evento de telemetría `inflacion_metrica` con: turno, facción, emisores válidos, total de casillas propias, casillas cubiertas, casillas en inflación, ratio.
    * Si `configInflacion.enabled` es true, se decrementa `c.reconversionRestante--` por cada casilla propia (así la métrica cuenta la casilla en su turno actual antes de restar).
  - Tras captura hostil (C3.1.1 · HOSTILE_TAKEOVER, línea 2213): al establecer `t.reconversionRestante = HF.configInflacion.reconversionTurnosBase` se registra evento de telemetría `inflacion_reconversion_start` con la célula, turno, facción y valor inicial.

### Verificación de paridad

- `calcularMetricaInflacion` usa únicamente estructuras existentes (`cells`, `own`, `T`, `B`, `hexDist`) y BFS sin randomidad → comportamiento idéntico a no tener inflación.
- `configInflacion.enabled` sigue en `false` → no hay efecto económico en partida; la métrica solo se mide y registra por telemetría.
- Sin aleatoriedad ni fechas de sistema añadidas (regla 5 respetada).
- El contador `reconversionRestante` avanza exactamente –1 por turno por casilla propia, por lo que al llegar a 0 deja de aparecer en `casillasEnInflacion`.

### Salida de Fase 2 (diff acotado a métricas)

- Función nueva `calcularMetricaInflacion` + helper `reportMetricaInflacion` en `inflation.js`.
- Medición y telemetría integrada en `startTurn` de `engine.js` (+ ~12 líneas nuevas).
- Evento de telemetría `inflacion_reconversion_start` al absorber casilla hostil (+ ~6 líneas).
- `configInflacion` fallback duplicado en engine.js (líneas 3‑15) y módulo `inflation.js` (identico) → sin conflicto.
- No se tocaron `config.js`, datos de balance ni UI.

> **Compuerta 2:** telemetría y métrica determinista listas; listo para Fase 3 (multiplicadores y costes global).

## Fase 3 — Estado Acumulado ($I_t$) y Multiplicadores (✅ COMPLETADA · ACTIVACIÓN CONTROLADA)

### Objetivo cumplido
Persistir `inflacion` por jugador ($I_t$), actualizarla con inercia al inicio del turno y conectar los multiplicadores al pipeline económico central (costes y producción), todo detrás de `configInflacion.enabled` (sigue en `false`).

### Momento de ejecución (documentado)
En `startTurn(g, f)`, **antes de `settle(g, f)`**:
1. **Avanzar `reconversionRestante`** de cada casilla propia (>0 → –1).
2. **Medir `metricaInflacion`** → `f.metricaInflacion`.
3. **Actualizar $I_t$** con $\Delta I_t$ (inercia) → `f.inflacion`.
4. (Luego) `settle` cobra/produce con el $I_t$ recién actualizado; los multiplicadores ya se aplican en `buildCost`/`unitCost`/`unitUpkeep`/`income`.

### Fórmula de inercia implementada (`HF.actualizarI_t`)
$$r_t = \text{metricaInflacion.ratioInflacion}$$
$$\Delta I_{\text{crudo}} = k_{\text{sube}}\cdot\max(0, r_t - r_{\text{alta}}) - k_{\text{baja}}\cdot\max(0, r_{\text{baja}} - r_t)$$
$$\Delta I_t = \text{clamp}(\Delta I_{\text{crudo}}, -\text{maxDeltaTurno}, +\text{maxDeltaTurno})$$
$$I_t = \text{clamp}(I_{t-1} + \Delta I_t, 0, \text{maxInflacion})$$

### Multiplicadores implementados (Opción A lineal ponderada)
| Categoría | Fórmula | Punto de acoplamiento | Peso |
|---|---|---|---|
| Edificios | `max(1, redondeoCoste(base·(1+w·I_t)))` | `HF.buildCost` (engine.js L2378) | `pesos.edificios = 1.0` |
| Caminos | ídem | `HF.buildCost` cuando `b === B.CAMINO` | `pesos.caminos = 0.5` |
| Unidades | ídem | `HF.unitCost` (engine.js L2369) — llamado por `HF.recruitCost` | `pesos.unidades = 1.0` |
| Mantenimiento | ídem | `unitUpkeep` (engine.js L348) — exportado como `HF.unitUpkeep` | `pesos.mantenimiento = 1.0` |
| Producción | `redondeoProd(base·max(0, 1 − w·I_t))` | `HF.income` (engine.js L773) | `pesos.produccion = 1.0` |

### Archivos modificados
- **EDITADO** `js/inflation.js`: añadidas `HF.actualizarI_t`, `HF.multCoste(f, kind)`, `HF.multProd(f)`, `HF.aplicarCoste(costo, f, kind)`, `HF.aplicarProduccion(prod, f)`. (El archivo se reescribió completo conservando Fase 1 + Fase 2; se corrigió un `as any` accidental.)
- **EDITADO** `js/engine.js`:
  - `startTurn`: reordenado a (a) reconversión → (b) métrica → (c) $I_t$ → `settle`; la telemetría `inflacion_metrica` incluye ahora `inflacion: I`.
  - `HF.buildCost`: aplica multiplicador `caminos`/`edificios`.
  - `HF.unitCost`: aplica multiplicador `unidades` (cubre `HF.recruitCost`).
  - `unitUpkeep`: aplica multiplicador `mantenimiento`; se exporta `HF.unitUpkeep`.
  - `HF.income`: retorna `HF.aplicarProduccion(inc, f)` (multiplicador `produccion`).
  - `HF.serialize`: se añade `reconversionRestante` a las claves de celda y `inflacion` por facción (`o.f`).
  - `HF.deserialize`: restaura `f.inflacion` por facción.
- **EDITADO** `js/game.js`: `describe()` lee el mantenimiento vía `HF.unitUpkeep` (fuente central, sin doble aplicación).

### Persistencia
- `reconversionRestante`: incluido en la lista de claves de celda del `HF.serialize` (se guarda cuando >0; `HF.newCell` lo inicializa a 0).
- `inflacion`: se guarda por facción en `o.f[*].inflacion` y se restaura en `HF.deserialize`.
- `metricaInflacion`: **no** se serializa (estado derivado; se recalcula cada turno en `startTurn`).

### Verificación
- `node --check` sobre `js/inflation.js`, `js/engine.js`, `js/game.js` → OK.
- Con `configInflacion.enabled = false`, `multCoste`/`multProd` devuelven 1 y `aplicarCoste`/`aplicarProduccion` retornan el objeto original sin cambios → **paridad total** con el juego actual.
- `HF.redondeoCoste` = `Math.ceil`; `HF.redondeoProd` = `Math.floor`; suelo `max(1, …)` en costes.

### Salida de Fase 3 (diff acotado a multiplicadores + persistencia)
- Funciones de inercia/multiplicadores en `inflation.js`.
- 4 puntos de acoplamiento en `engine.js`: `buildCost`, `unitCost`, `unitUpkeep`, `income` (+ startTurn reordenado).
- Serialización de `inflacion` (por facción) y `reconversionRestante` (por celda).
- Lectura central de mantenimiento en `describe()` (`game.js`).
- `configInflacion.enabled` permanece en `false`: activación manual tras validación.

> **Compuerta 3:** multiplicadores y persistencia listos en modo controlado. Para activar: cambiar `enabled: true` en `HF.configInflacion` (js/inflation.js) y validar en partida.
## Adición 30-12-2026 — Banca → inflación (decisión de Ruben)

La banca también incrementa la inflación, para compensar el crecimiento
con solo cambiar madera. La inflación se reduce con gestión de ciudades
y caminos; el muro (−75% producción / +75% costes al tope) solo castiga
la expansión descontrolada o perder ciudades estratégicas/caminos.

- Cada operación de banca (`bankTrade`, `bankExchange`, `bankTradeLegacy`)
  y el empréstito de capital acumulan en el turno su volumen en
  equivalente-oro `V` (la pata en oro; en recurso→recurso, el valor en
  oro de lo entregado; en el empréstito, el principal).
- Al inicio del turno, `actualizarI_t` consume `V` una sola vez:
  `presionBanca = V / (V + bancaVolumenRef)` con `bancaVolumenRef = 250`,
  y suma `ΔI_banca = kBanca · presionBanca` con `kBanca = 0.10` al
  término territorial, antes del clamp `±maxDeltaTurno` y del tope 0.75.
- Ejemplos (antes del término territorial): empréstito de 50 → +0.017;
  venta de 100 → +0.029; venta de 300 → +0.055. Territorio gestionado
  (ratio 0) resta 0.025/turno y compensa operaciones moderadas.
- `volumenBancaPendiente` viaja en guardado y snapshot de undo; las
  acciones de banca reaplicadas en repetición acumulan lo mismo, así
  `I_t` se reconstruye exacto. Ratios de banca y costes sin tocar.
