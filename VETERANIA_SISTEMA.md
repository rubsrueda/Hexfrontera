# Sistema de Veteranía y Experiencia — Federati

**Versión:** 1.1  
**Fecha:** 2026-05-12  
**Estado:** Especificación para implementación  
**Archivos afectados:** `js/engine.js`, `js/game.js`, `js/board.js`, `js/ai.js`, `js/config.js`

---

## 1. Objetivo

Añadir progresión persistente a las unidades mediante **experiencia (XP)**. Cada unidad acumula XP por acciones concretas. Al alcanzar **75–100 XP**, se abre una **fase de gestión al inicio del turno** donde el jugador elige una mejora con *trade-off* (bono + penalización). Un dado opcional añade sorpresa sin romper el determinismo del turno de juego.

---

## 2. Reglas Fundamentales

| Regla | Descripción |
|-------|-------------|
| **Determinismo en combate** | El azar **nunca** afecta al resultado de un ataque, movimiento o captura durante el turno. |
| **Azar solo en gestión** | El dado (0–100) se tira **al inicio del turno**, en la pantalla de gestión de veteranos. Solo decide si la unidad asciende automáticamente o el jugador elige manualmente. |
| **No super-unidades** | Cada mejora concede **+1** en un atributo y **−1** en otro (mínimo 1). El poder total se mantiene. |
| **Unidades únicas** | Dos unidades del mismo tipo y tier pueden divergir (una rápida y frágil, otra lenta y dura). |
| **Persistencia** | La XP y las mejoras solo viven en la partida (serialización `HF.serialize`). |

---

## 3. Ganancia de Experiencia (Determinista)

| Acción | XP | Dónde se detecta |
|--------|----|------------------|
| **Eliminar una unidad enemiga** | **+25** | `HF.act()` → tras `kind: 'atk' | 'siege' | 'shoot' | 'raid'` y confirmar que el defensor muere |
| **Capturar un Bastión** (`B.BASTION`) | **+25** | `HF.act()` → tras `kind: 'atk'` y `target.b === B.BASTION` |
| **Capturar una Ciudad** (`B.CIUDAD`) | **+20** | `HF.act()` → tras `kind: 'atk'` y `target.b === B.CIUDAD` |
| **Capturar un Pueblo** (`B.PUEBLO`) | **+15** | `HF.act()` → tras `kind: 'atk'` y `target.b === B.PUEBLO` |
| **Fin de turno** | **+5** | `HF.nextTurn()` → al iniciar turno del jugador, iterar `g.cells` propias |

---

## 4. Estructura de Datos de la Unidad

```javascript
{
  type: 'INF',        // tipo base
  tier: 1,            // 1–4 (N1–N4)
  owner: 0,           // facción
  mv: 1,              // movimiento base (modificable)
  at: 1,              // ataque base (modificable)
  xp: 0,              // 0–100
  vet: {              // mejoras veteranas aplicadas
    atk: 0,           // +1 / −1 acumulado
    def: 0,           // +1 / −1 acumulado
    mv: 0             // +1 / −1 acumulado
  },
  // campos existentes: mv, at, cargo, supply, etc.
}
```

**Regla de tope:** `mv`, `at`, `def` (defensa efectiva) **nunca bajan de 1**. La defensa efectiva se calcula en `cellDefense()` / `unitBaseDef()` sumando `vet.def`.

---

## 5. Umbrales y Mejoras (Trade-Off)

Solo en el rango **75–100 XP**. Al llegar a 75 XP, la unidad entra en "estado veterano" y al siguiente turno del jugador se le presenta la elección.

| Atributo positivo | Atributo negativo (obligatorio) | Efecto neto |
|-------------------|--------------------------------|-------------|
| **+1 Ataque**     | **−1 Defensa** (mín 1)         | Más letal, más frágil |
| **+1 Defensa**    | **−1 Movimiento** (mín 1)      | Más resistente, más lenta |
| **+1 Movimiento** | **−1 Ataque** (mín 1)          | Más rápida, menos daño |
| **+1 Defensa**    | **−1 Ataque** (mín 1)          | Tanque puro |
| **+1 Ataque**     | **−1 Movimiento** (mín 1)      | Golpeadora pesada |
| **+1 Movimiento** | **−1 Defensa** (mín 1)         | Exploradora frágil |

**Subida de tier (N1→N2, N2→N3):**  
- Opción **sin trade-off** (subida "pura").  
- Consume **todo el XP** (lo pone a 0).  
- Aumenta `tier` +1, recalcula stats base según `HF.UNITS[type]`.

---

## 6. Nombres

**Nombres de veteranos**: "Veterano de [Ciudad]", "Guardián del Bastión X".

El jugador puede escribir un nombre personalizado cuando entra al panel de gestión; el nombre se guarda en `u.name` y se muestra en el mapa y en el panel. Los nombres sugeridos por el sistema aparecen si el jugador deja el campo vacío (ej. "Veterano de [Ciudad]" si la unidad capturó una ciudad).

---

## 7. Flujo de Gestión de Veteranos (Inicio de Turno)

```mermaid
flowchart TD
    A[Inicio turno jugador] --> B{¿Hay unidades con XP ≥ 75?}
    B -- No --> C[Turno normal]
    B -- Sí --> 
      C --> E[Para cada unidad ≥ 75 XP:]
        E --> F[Tirar dado 0-100]
          F -- ≥ 75 --> G [Abrir panel "Gestión de Veteranos"]
          F -- < 75 --> H [No hacer nada; la unidad volverá la próxima ocasión]
          G --> I[Jugador escribe nombre opcional]
          I --> J[Jugador elige entre subir Nivel o bono + penalización]
          J --> K[Unidad cambia en atributos]
```

---

## 8. Interfaz de Usuario

### 8.1 Panel "Gestión de Veteranos" (modal)

```
┌─────────────────────────────────────┐
│ ⭐ GESTIÓN DE VETERANOS — Turno 12  │
├─────────────────────────────────────┤
│ 🟦 INF N1  (XP: 78)  [Dado: 82]    │
│     → Elige atributo + y -:         │
│     [ ] +1 Atq  [ ]−1 Def           │
│     [ ] +1 Def  [ ]−1 Mov           │
│     [ ] +1 Mov  [ ]−1 Atq           │
│     [ ] Subir a N2 (reset XP)       │
│     [Aplicar]                       │
├─────────────────────────────────────┤
│ 🟥 CAB N2  (XP: 85)  [Dado: 41]    │
│     → Elige atributo + y -:         │
│     [ ] +1 Atq  [ ]−1 Def           │
│     [ ] +1 Def  [ ]−1 Mov           │
│     [ ] +1 Mov  [ ]−1 Atq           │
│     [ ] Subir a N3 (reset XP)       │
│     [Aplicar]                       │
└─────────────────────────────────────┘
```

### 8.2 Indicador en mapa (`js/board.js`)

- **Barra de XP** (delgada, 4 px) bajo la unidad: `xp / 100` → color: gris <25, azul 25–49, morado 50–74, dorado 75+.
- **Chevron/estrella** (★) sobre la unidad si `xp ≥ 75`.
- **Mapa de Combate** refleja los valores reales por unidad en Ataque y Defensa.

```
**Detalles:**
 El dado se tira **una vez por unidad** al cambiar el turno.
- El panel si hay se abre y muestra **todas** las unidades del jugador que por XP y azar despues de tirar pueden evolucionar.
- El jugador puede no tomar decisiones **pospone**, la unidad volverá a salir en el siguiente turno si corresponde.
```

---

## 9. Integración con IA (`js/ai.js`)

### 9.1 `unitPower(g, c)`

```javascript
function unitPower(g, c) {
  const u = c.u;
  if (!u) return 0;
  let power = basePower;
  if (u.vet) {
    power += (u.vet.atk || 0) * 1.2;
    power += (u.vet.def || 0) * 1.0;
    power += (u.vet.mv  || 0) * 0.8;
  }
  return power;
}
```

La IA valora más unidades con `vet.def > 0` para guarniciones y `vet.mv > 0` para raids/cortes de suministro.

### 9.2 `autoManageVeterans(g, me)` — Elección automática de la IA

Prioridad (cuando le toca gestionar veteranos):
1. **Subir tier "pura"** si hay XP suficiente y no es max tier.
2. **+1 Defensa −1 Movimiento** (guarnición) — asegura `mv ≥ 1`.
3. **+1 Ataque −1 Defensa** (ofensiva) — asegura `def ≥ 1`.
4. **+1 Movimiento −1 Ataque** (exploración) — asegura `at ≥ 1`.
Nunca deja `mv < 1` o `at < 1`.

---

## 10. Archivos a Modificar — Checklist

| Archivo | Cambios |
|---------|---------|
| **`js/engine.js`** | 1. Añadir `xp: 0, vet: {atk:0,def:0,mv:0}` en creación de unidades (líneas ~128, ~2336, editor.js ~45/176).<br>2. Implementar `HF.gainXP(g, cellId, amount)` → `u.xp = Math.min(100, (u.xp||0) + amount)`.<br>3. En `HF.act()`: tras eliminar enemigo (+25), capturar Bastión/Ciudad/Pueblo (+25/20/15).<br>4. En `HF.nextTurn()` / inicio de turno: `+5 XP` a unidades propias vivas con acciones disponibles.<br>5. `HF.checkVeterans(g, playerId)` → devuelve array de `cellId` con `xp ≥ 75`. |
| **`js/game.js`** | 1. Al iniciar turno (`startGame` / `refresh`), si `HF.checkVeterans(g, P).length > 0` → abrir `veteranModal()`.<br>2. `veteranModal()`: UI del panel, tirada de dado, botones de trade-off, aplicar/posponer.<br>3. Aplicar cambios: `u.vet.atk++`, `u.vet.def--`, etc. Validar mínimos (máx 1).<br>4. Si sube tier: `u.tier++`, `u.xp = 0`, recalcular `mv/at` base según `HF.UNITS`. |
| **`js/board.js`** | 1. `drawUnitLevel()` ya existe; añadir `drawVeteranBar()` y `drawChevron()`: barra XP + estrella ★ si `xp ≥ 75`.<br>2. Tooltip en `describe()` incluye `vet` mods (`+atk -def`, etc.). |
| **`js/ai.js`** | 1. `unitPower()` ya incluye `vet` (ver §9).<br>2. `chooseEnemy()` / `buildGuardMap()` ponderan veteranos.<br>3. `autoManageVeterans(g, me)`: lógica de elección IA (ver §9.2). |
| **`site/js/config.js`** (o `js/config.js`) | Añadir bloque `veterancy` (ver §11). |

---

## 11. Configuración (Balance)

En `HF.CFG.veterancy` (nuevo bloque en `js/config.js`, añadido al final del IIFE):

```javascript
veterancy: {
  xpKill: 25,          // experiencia por eliminar una unidad enemiga
  xpCaptureBastion: 25,// experiencia por capturar un bastión
  xpCaptureCity: 20,   // experiencia por capturar una ciudad
  xpCaptureTown: 15,   // experiencia por capturar un pueblo
  xpPerTurn: 5,        // +5 XP al inicio de turno del jugador
  veteranThreshold: 75,// a partir de aquí se gestiona la unidad
  autoPromoteRoll: 75, // 0‑100, ≥ este valor = ascenso automático (opcional)
  allowRollInRanked: false, // desactivado en multijugador competitivo
  minStat: 1           // mv, at, def nunca bajan de 1
}
```

---

## 12. Pruebas de Aceptación

| Escenario | Resultado esperado |
|-----------|--------------------|
| INF N1 elimina 3 enemigos (3 × 25 = 75 XP) | Al siguiente turno, se evalúa en panel de veteranos. |
| Dado sale 80 (≥ 75) | Sale en el panel de veteranos para que el jugador elija Promo a N2, XP = 0, stats base de N2 o modificar atributos. |
| Dado sale 65 (< 75) | No ocurre nada; la unidad volverá a salir en el siguiente turno si corresponde. |
| Unidad con `mv=1` elige −1 Mov | Bloqueado (mín 1), UI avisa y no deja aplicar. |
| Cargar partida guardada | XP y `vet` intactos. |

---

## 13. Referencias de Código Existente

- `HF.act()` — motor de acciones (línea ~1000 en `engine.js`).
- `HF.nextTurn()` / cierre de turno — `game.js` línea ~1300.
- `HF.serialize()` / `HF.deserialize()` — `engine.js` línea ~2000.
- `cellDefense()` / `unitBaseDef()` — `engine.js` y `ai.js`.
- `HF.UNITS` — stats base por tipo y tier (`config.js` / `engine.js`).
- `HF.CFG` — configuración global.
- `js/ai.js` línea 458: `unitPower(g, c)`.
- `js/board.js` línea 582: `drawUnitLevel(ctx, u, x, y, fs)`.
- `js/config.js` sección `units` (líneas 201‑245): stats base por tipo.

---

## 14. Pseudocode de Implementación

### 14.1 Motor de Juego (`js/engine.js`)

```pseudocode
// HF.gainXP: añade experiencia a una unidad en una casilla dada
function HF.gainXP(g, cellId, amount):
    u = g.cells[cellId].u
    if u != null:
        u.xp = min(100, (u.xp or 0) + amount)

// En HF.act (actRaw), tras una acción exitosa:
if kind == 'atk' and defender died:
    // determinar cantidad según objetivo
    if target.b == B.BASTION: amount = HF.CFG.veterancy.xpCaptureBastion
    else if target.b == B.CIUDAD: amount = HF.CFG.veterancy.xpCaptureCity
    else if target.b == B.PUEBLO: amount = HF.CFG.veterancy.xpCaptureTown
    else: amount = HF.CFG.veterancy.xpKill
    HF.gainXP(g, to, amount)

// En HF.nextTurn, al inicio del turno del jugador:
if g.cur == playerSeat:
    for each cell c in g.cells:
        if c.u and c.u.owner == playerSeat:
            c.u.xp = min(100, (c.u.xp or 0) + 5)
    // revisar veteranos
    veterans = HF.checkVeterans(g, playerSeat)

// HF.checkVeterans: devuelve array de cellId con xp >= threshold
function HF.checkVeterans(g, playerId):
    result = []
    for each [ci, c] of Object.entries(g.cells):
        if c.u and c.u.owner == playerId and c.u.xp >= HF.CFG.veterancy.veteranThreshold:
            result.push(ci)
    return result

// Al crear una unidad, incluir xp y vet:
c.u = { type, tier, owner, mv: 1, at: 1, xp: 0, vet: { atk: 0, def: 0, mv: 0 } }

// En unitBaseDef y cellDefense, sumar defensa veterana:
base_defense += (u?.vet?.def || 0)

// En unitPower, añadir bonos veteranos:
if u.vet:
    power += (u.vet.atk or 0) * 1.2
    power += (u.vet.def or 0) * 1.0
    power += (u.vet.mv  or 0) * 0.8
```

---

### 14.2 Lógica de Juego (`js/game.js`)

```pseudocode
// Al iniciar turno (después de HF.endTurn / startTurn):
if HF.checkVeterans(g, playerId).length > 0:
    open veteranModal(g, playerId)

// veteranModal: muestra panel con barra XP, dado, botones de trade-off
function veteranModal(g, playerId):
    // lista unidades con xp >= 75
    units = filter g.cells where c.u.owner == playerId and c.u.xp >= 75
    // para cada unidad: mostrar nombre, dado roll, botones de mejora
    // al aplicar:
    for each unit:
        apply chosen trade-off: u.vet.atk++, u.vet.def--, etc.
        validar mínimos: if u.vet.at < 1: u.vet.at = 1 (y así sucesivamente)
    // al subir de tier:
    if player chooses "Subir a N2 (reset XP)":
        u.tier++
        u.xp = 0
        recalcular mv/at base según HF.UNITS[u.type]
// similar para N3

// Validación de mínimos al aplicar trade-off:
function validarMinimos(u):
    if u.vet.mv < 1: u.vet.mv = 1
    if u.vet.at < 1: u.vet.at = 1
    if u.vet.def < 1: u.vet.def = 1
```

---

### 14.3 Inteligencia Artificial (`js/ai.js`)

```pseudocode
// unitPower ya incluye bonos veteranos (ver §9 del documento)
function unitPower(g, c):
    u = c.u
    if !u: return 0
    power = basePower
    if u.vet:
        power += (u.vet.atk or 0) * 1.2
        power += (u.vet.def or 0) * 1.0
        power += (u.vet.mv  or 0) * 0.8
    return power

// autoManageVeterans: elección IA cuando le toca gestionar veteranos
function autoManageVeterans(g, me):
    for each cell c in g.cells:
        u = c.u
        if u and u.owner == me and u.xp >= 75:
            // 1. intentar subida de tier "pura" si hay XP suficiente y no es max tier
            if u.tier < MAX_TIER and sePuedeSubirTierPuro():
                u.tier++
                u.xp = 0
                recalcularStatsBase(u)   // según HF.UNITS[u.type]
            else:
                // 2. elegir trade-off según prioridad
                prioridad = heurPriority(me, g)   // guarnición, ofensiva, exploración
                segun prioridad:
                    "guarnición":
                        if u.vet.mv > 1:
                            u.vet.def++
                            u.vet.mv--
                    "ofensiva":
                        if u.vet.def > 1:
                            u.vet.atk++
                            u.vet.def--
                    "exploración":
                        if u.vet.at > 1:
                            u.vet.mv++
                            u.vet.at--
                // nunca dejar mv < 1 o at < 1 (ya garantizado por los ifs)
```

---

### 14.4 Tablero (`js/board.js`)

```pseudocode
// drawVeteranBar: barra delgada bajo la unidad que muestra xp/100
function drawVeteranBar(ctx, u, x, y, fs):
    barWidth = fs * 4   // 4 px de alto, ancho proporcional a xp
    barHeight = 2
    // colores según umbral
    if u.xp >= 75: color = GOLD
    else if u.xp >= 50: color = PURPLE
    else if u.xp >= 25: color = BLUE
    else: color = GRAY
    // dibujar rectángulo centrado bajo el hexágono
    ctx.fillStyle = color
    ctx.fillRect(x - barWidth/2, y + fs*0.5, barWidth * (u.xp/100), barHeight)

// dibujar chevron ★ si xp >= 75
function drawChevron(ctx, u, x, y, fs):
    if u.xp < 75: return
    ctx.fillStyle = YELLOW
    // un pequeño ★ de 3x3px en la parte superior del hexágono
    ctx.fillRect(x - fs*0.3, y - fs*0.3, fs*0.6, fs*0.6) // simplificado

// En drawUnitLevel, después de la cifra del tier, llamar a drawVeteranBar y drawChevron
// en describe(cell) incluir: tipo, tier, XP, y mods veteranos (if u.vet: `+atk -def`, etc.)
```

---

## 15. Nombres de Veteranos (Personalización)

### 15.1 Campo `name` en la unidad

Cada unidad puede llevar un nombre propio, independiente de su tipo y tier. Se guarda en `u.name` (string o `null`). Es opcional: las unidades sin nombre muestran solo su tipo y nivel (`INF N2`).

```javascript
{
  type: 'INF', tier: 2, owner: 0, mv: 1, at: 1,
  xp: 80,
  vet: { atk: +1, def: -1, mv: 0 },
  name: "Guardián de Aravia"   // null si no tiene nombre
}
```

### 15.2 Dónde se introduce

En el modal de la sección 8.1, cada unidad veterana muestra un `input` de texto con `u.name` (o vacío). Al pulsar **Aplicar**:

```pseudocode
function setVeteranName(g, cellId, nuevoNombre):
    u = g.cells[cellId].u
    if u == null: return
    txt = trim(nuevoNombre)
    u.name = (txt == "") ? null : txt.slice(0, 24)   // límite de 24 caracteres
```

- Si el jugador deja el campo vacío → `u.name = null`.
- El nombre se pinta en `board.js` junto al tier (ver §8.2) y en el tooltip de `describe()` (ver §19.3).
- Persiste en el save porque `u` se serializa tal cual (`HF.serialize`).

### 15.3 Nombres sugeridos por el sistema

Si el jugador no escribe nada, el sistema puede proponer (solo sugerencia, nunca imponer):

| Origen de la XP | Nombre sugerido |
|-----------------|-----------------|
| Capturó una Ciudad | `Veterano de <nombre ciudad>` |
| Capturó un Bastión | `Guardián del Bastión <q>,<r>` |
| Capturó un Pueblo | `Defensor de <nombre pueblo>` |
| Solo bajas / turnos | `Veterano N<tier>` |

El programador puede omitir esta tabla en la primera versión: no es requisito funcional, solo “nice to have” cosmético.

---

## 16. Determinismo en Movimiento, Combate y Ataque/Defensa por Unidad

**Regla fundamental:** el azar **nunca** afecta al resultado de un ataque, movimiento o captura durante el turno. El único azar es el dado (0–100) que se tira **solo** en la pantalla de gestión de veteranos al inicio del turno.

### 16.1 Ataque efectivo (por unidad, sin azar)

Fórmula real del motor (`engine.js`, función `attackOf`, líneas ~1454–1465) más el bono veterano:

```javascript
function effectiveAttack(g, u, target, from) {
  let a;
  if (u.type === 'ENG') {
    a = HF.CFG.engineer ? HF.CFG.engineer.attack : 0;
  } else if (u.type === 'INF') {
    a = u.tier >= HF.CFG.doctrine.pretorianTier
      ? HF.CFG.doctrine.pretorianAtk
      : u.tier;
  } else {
    a = HF.UNITS[u.type].atk + u.tier - 1;
    if (u.type === 'CAB' && target && target.t === HF.T.LLANO) {
      const tf = target.o >= 0 ? g.f[target.o] : null;
      if (!(tf && has(tf, 'PIKE_WALL'))) a += HF.CFG.combat.chargeBonus;
    }
  }
  return a + (u.vet?.atk || 0);   // ← bono veterano determinista
}
```

> El ENG **no** escala con tier (`singleTier`) y su defensa tampoco; por eso no se le aplican mejoras de tier, solo `vet`.

### 16.2 Defensa efectiva (por unidad + terreno + edificio)

Fórmula real (`engine.js`, `defenseBreakdown` ~1404‑1410 y `cellDefense` ~1349‑1351):

```javascript
function effectiveDefense(g, u, c) {
  if (u.type === 'INF' || u.type === 'ENG') {
    const elite = u.tier >= HF.CFG.doctrine.pretorianTier;
    const single = u.type === 'ENG' && HF.CFG.engineer;
    const base = single
      ? HF.CFG.engineer.defense
      : (elite ? HF.CFG.doctrine.pretorianDef : u.tier);
    let d = base;
    if (c.t === HF.T.COLINA)  d += HF.CFG.combat.hillDef;
    if (c.t === HF.T.MONTANA) d += HF.CFG.combat.mountainDef;
    if (has(g.f[u.owner], 'TESTUDO_SHIELD') && c.t === HF.T.LLANO) d += 1;
    return d + (u.vet?.def || 0);
  }
  // ARC/CAB/SIE/BAR
  const D = HF.UNITS[u.type];
  let d = (D.def || 0) + u.tier - 1;
  if (u.type === 'CAB' && has(g.f[u.owner], 'KNIGHTLY_ORDER')) d = D.defKnight || d;
  if (u.type === 'CAB' && u.tier >= HF.CFG.doctrine.pretorianTier) d += 1;
  return Math.max(0, d + (u.vet?.def || 0));
}
```

> La defensa efectiva **nunca** se permite por debajo de 1 en el cálculo final del combate (`Math.max(0, …)` para el caso extremo; en la UI se muestra mínimo 1). El bono `vet.def` se suma **después** del terreno y del edificio, igual que hace `cellDefense`.

### 16.3 Movimiento efectivo (por unidad, sin azar)

```javascript
function effectiveMovement(g, u) {
  const D = HF.UNITS[u.type];
  let m = D.move;
  if (u.type === 'BAR' && g.season === 'verano') m += 1;  // verano naval (si existe)
  return Math.max(1, m + (u.vet?.mv || 0));
}
```

> El movimiento se usa en `HF.options()` para calcular las casillas alcanzables. Se recalcula **por unidad** en cada consulta; no hay tirada.

### 16.4 El dado solo existe en la gestión de veteranos

| Momento | ¿Usa dado? |
|---------|-----------|
| Ataque (cuerpo a cuerpo, asedio, disparo, abordaje) | **No** |
| Defensa / captura de edificio | **No** |
| Movimiento y generación de opciones | **No** |
| Cálculo de suministro / ingresos | **No** |
| **Abrir panel de veteranos al inicio de turno** | **Sí** (`Math.random()` 0‑100) |

El dado solo decide si la unidad **entra o no** en el panel; nunca altera `effectiveAttack`, `effectiveDefense` o `effectiveMovement` durante el turno.

---
## 17. Ataque / Defensa / Movimiento que varían por Unidad

Dos unidades del **mismo tipo y tier** pueden divergir porque cada una guarda sus propios modificadores `vet`. Los valores efectivos se calculan **por unidad**, no por tipo global.

### 17.1 Ejemplo visual

```text
INF N1 (base: atk 0, def 0, mv 3)

Unidad A – “Exploradora”   xp 80  vet: {atk: 0, def: -1, mv: +1}
  effectiveAttack   = 0 + 0 = 0 → min 1 → 1
  effectiveDefense  = 0 + (-1) = -1 → min 1 → 1
  effectiveMovement = 3 + 1 = 4

Unidad B – “Tanque”        xp 80  vet: {atk: -1, def: +1, mv: 0}
  effectiveAttack   = 0 + (-1) = -1 → min 1 → 1
  effectiveDefense  = 0 + 1 = 1
  effectiveMovement = 3 + 0 = 3
```

En combate, cada unidad usa **sus propios** valores efectivos.  
En el mapa (`board.js`), el tooltip y el “Mapa de Combate” muestran los valores reales de **esa** unidad (base + vet), no los del tipo genérico.

### 17.2 Tooltip unificado (`describe()` en `board.js`)

```pseudocode
function describe(cell):
    u = cell.u
    if !u: return "Casilla vacía"
    txt = u.type + " N" + u.tier
    if u.name: txt += " — " + u.name
    txt += " XP:" + (u.xp || 0)
    if u.vet:
        txt += " | Atq:" + effectiveAttack(u)
        txt += " | Def:" + effectiveDefense(g, u, cell)
        txt += " | Mov:" + effectiveMovement(u)
    return txt
```

> El programador solo debe llamar a las tres funciones deterministas ya definidas (§16) para mostrar siempre el estado real de **esa** unidad.

---

## 18. Fusión (Merge) de Unidades y su Interacción con Veteranía

La fusión (`kind: 'fuse'` en `HF.act()` / `HF.options()`) permite unir dos unidades del **mismo tipo y tier** para crear una de **tier + 1**.

### 18.1 Reglas actuales del motor (líneas ~2300‑2350 `engine.js`)

- Solo unidades **idénticas**: mismo `type` y mismo `tier`.
- Ambas deben estar adyacentes y pertenecer al mismo `owner`.
- La fusión consume **ambas** unidades y crea una nueva en la casilla de la primera.
- La nueva unidad recibe `tier + 1`, `mv = 1`, `at = 1` (base según `HF.UNITS`).

### 18.2 Interacción con XP y Veteranía

| Campo | Qué ocurre en la fusión |
|-------|------------------------|
| `xp` | **Se descarta** (se pone a 0). La nueva unidad empieza sin XP. |
| `vet` | **Se descarta**. La nueva unidad empieza con `{atk:0, def:0, mv:0}`. |
| `name` | **Se descarta**. El nombre personalizado no se hereda. |

> Rationale: la fusión ya es un “salto de nivel” gratuito (paga mantenimiento, no XP). Permitir arrastrar `vet` crearía super‑unidades y rompería el equilibrio.

### 18.3 Pseudocódigo del merge con veteranía

```pseudocode
// En HF.act(), kind == 'fuse':
if u1.type == u2.type and u1.tier == u2.tier:
    // crear unidad fusionada
    newUnit = {
        type: u1.type,
        tier: u1.tier + 1,
        owner: u1.owner,
        mv: 1, at: 1,
        xp: 0,
        vet: { atk: 0, def: 0, mv: 0 },
        name: null
    }
    // colocar en casilla de u1, borrar u2
    cell1.u = newUnit
    cell2.u = null
```

El programador **no** necesita copiar `vet` ni `xp`; simplemente sobrescribe con la plantilla de arriba.

---
## 19. Orden de Implementación y Checklist Final

### 19.1 Secuencia recomendada (4‑5 commits atómicos)

| Paso | Archivos | Qué se hace | Test rápido |
|------|----------|-------------|-------------|
| 1 | `engine.js` | Añadir `xp:0, vet:{atk:0,def:0,mv:0}` en **todas** las creaciones de unidad (líneas ~128, ~2336, editor.js ~45/176). Implementar `HF.gainXP`, `HF.checkVeterans`. | Consola: crear INF, llamar `HF.gainXP(g, ci, 30)` → `u.xp === 30`. |
| 2 | `engine.js` + `game.js` | En `HF.act()` (eliminar/capturar) → `HF.gainXP`. En `HF.nextTurn()` → +5 XP y `HF.checkVeterans`. | Simular 3 kills → siguiente turno abre lista de veteranos. |
| 3 | `game.js` | `veteranModal()`: UI, dado 0‑100, botones trade‑off, validación mínimos, subida tier, persistencia `u.name`. | Click “+1 Atq / −1 Def” → `u.vet.atk=1, u.vet.def=-1` y UI bloquea si `mv<1`. |
| 4 | `board.js` | `drawVeteranBar`, `drawChevron`, tooltip `describe()` con `effectiveAttack/Defense/Movement`. | Ver barra dorada y ★ en unidad con XP≥75. |
| 5 | `ai.js` | `unitPower` con `vet`, `autoManageVeterans` (prioridades guarnición/ofensiva/exploración). | IA elige correctamente según rol de la unidad. |
| 6 | `config.js` | Añadir bloque `veterancy` (valores exactos §11). | Cambiar `xpKill` → recargar → partida refleja nuevo valor. |

### 19.2 Funciones nuevas que **solo** hay que escribir (no existen hoy)

| Función | Archivo | Firma | Qué hace |
|---------|---------|-------|----------|
| `HF.gainXP` | `engine.js` | `(g, cellId, amount) → void` | Suma XP, cap 100. |
| `HF.checkVeterans` | `engine.js` | `(g, playerId) → number[]` | Devuelve `cellId` con `xp ≥ 75`. |
| `veteranModal` | `game.js` | `(g, playerId) → Promise` | Muestra panel, devuelve cuando se cierra. |
| `setVeteranName` | `game.js` | `(g, cellId, string) → void` | Guarda `u.name`. |
| `drawVeteranBar` / `drawChevron` | `board.js` | `(ctx, u, x, y, fs) → void` | Dibuja barra y ★. |
| `autoManageVeterans` | `ai.js` | `(g, me) → void` | IA gestiona sus veteranos. |

### 19.3 Pruebas de regresión mínimas (ejecutar tras cada commit)

```text
1. Nueva partida: verificar que cada INF inicial tiene xp:0, vet:{atk:0,def:0,mv:0}.
2. Matar 3 enemigos con misma INF → xp = 75.
3. Fin de turno → +5 xp → 80.
4. Siguiente turno: panel abre, dado ≥ 75, elijo +1 Def / −1 Mov → vet.def=1, vet.mv=-1.
5. Comprobar en mapa: barra dorada, ★, tooltip muestra Atq/Def/Mov reales.
6. Guardar + cargar partida → xp, vet, name intactos.
7. Fusión: dos INF N1 → INF N2, xp=0, vet={0,0,0}, name=null.
8. IA: verificar que `unitPower` sube con vet.def > 0 para guarniciones.
```
---

## 20. Referencia Rápida de Código Existente (Líneas Clave)

| Qué buscar | Archivo | Línea aprox. |
|------------|---------|-------------|
| Creación unidad inicial | `engine.js` | 128, 2336 |
| `HF.act()` (acciones) | `engine.js` | ~1000 |
| `HF.nextTurn()` | `engine.js` | ~1300 |
| `cellDefense` / `unitBaseDef` | `engine.js` | 1349, 1404 |
| `attackOf` / `attackPowerOf` | `engine.js` / `ai.js` | 1454, 322 |
| `unitPower` | `ai.js` | 458 |
| `drawUnitLevel` | `board.js` | 582 |
| `HF.UNITS` stats base | `config.js` | 201‑245 |
| `HF.CFG.doctrine` (pretoriano) | `config.js` | sección `doctrine` |
| `HF.serialize` / `deserialize` | `engine.js` | ~2000 |

Con esta tabla el programador puede **saltar** directamente a la línea sin buscar.

---

## 21. Fin del documento

El sistema de veteranía queda totalmente especificado:

- **Datos** → `xp`, `vet`, `name` por unidad.
- **Ganancia** → determinista (25/20/15/5).
- **Gestión** → panel al inicio de turno, dado 0‑100, trade‑off o subida tier.
- **IA** → valora `vet` en `unitPower` y elige coherente.
- **UI** → barra, chevron, tooltip con valores reales por unidad.
- **Fusión** → resetea XP/vet/name.
- **Persistencia** → serialización automática.

Un programador con este documento puede abrir los archivos listados, escribir las 7 funciones nuevas, conectar los 4‑5 puntos de llamada y tener el sistema funcionando en **≈4 h** (humano) / **≈30 min** (IA con acceso al repo).

---
