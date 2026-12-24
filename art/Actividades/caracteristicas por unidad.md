Perfecto. He analizado a fondo el código y aquí tienes la respuesta detallada a tus preguntas:

## Análisis de los atributos de unidad (ataque, defensa, movimiento)

### 1. ¿Son globales según la clasificación del tipo o residen en cada unidad?

**Es una combinación de ambos:**

- **Propiedades base son GLOBALES** (definidas en `js/config.js`, sección `units`, líneas 201-245):
  - Cada tipo de unidad (INF, ENG, ARC, CAB, SIE, BAR) tiene sus valores base fijos en la configuración:
    - `INF`: `move: 3`, `atkRange: 1`, `atk: (implícito)`, `def: 0`
    - `ENG`: `move: 1`, `atkRange: 0`, `def: 1`, `singleTier: true`
    - `ARC`: `move: 3`, `atkRange: 1`, `atk: 1`, `def: 0`, `shoot: 2`, `shootHill: 3`
    - `CAB`: `move: 6`, `atkRange: 2`, `atk: 2`, `def: 1`, `defKnight: 2`
    - `SIE`: `move: 2`, `atkRange: 1`, `atk: 1`, `def: 0`, `shoot: 2`, `shootHill: 3`
    - `BAR`: `move: 5`, `atk: 2`, `def: 1`

- **Pero el valor real de cada unidad INSTANCIA depende de `u.tier`** (su nivel, 1-4). En `engine.js` línea 1460: `a = HF.UNITS[u.type].atk + u.tier - 1` y defensa similar. El `u.tier` se almacena por unidad individual (`c.u = { type: 'INF', tier: 1, owner: k, mv: 1, at: 1 }`).

### 2. ¿Qué tan difícil sería moverse para que residen en cada unidad?

El atributo `move` determina las casillas que una unidad puede recorrer por turno ("casillas propias"):

| Tipo | `move` | Dificultad | Comentario |
|------|--------|------------|------------|
| **CAB** (Caballería) | **6** | ✅ **Muy fácil** | Mayor movilidad del juego |
| **BAR** (Barco) | **5** | ✅ Fácil | Movimiento naval + bonificación verano |
| **INF** (Infantería) | **3** | ⚖️ Media | El tipo base del imperio |
| **ARC** (Arquero) | **3** | ⚖️ Media | Mismo movimiento que infantería |
| **SIE** (Asedio) | **2** | ❌ Difícil | Movimiento lento |
| **ENG** (Ingeniero) | **1** | ❌ **Muy difícil** | "Siempre avanza 1 casilla" - el más lento |

### 3. ¿Puedo tener dos unidades iguales con atributos distintos?

**Sí, totalmente posible.** Dos unidades con el mismo `u.type` pueden tener atributos diferentes por varias razones:

1. **Distinto `u.tier` (nivel)**: Dos INF, una N1 y otra N2 tendrán diferentes ataque/defensa:
   - INF N1: ataque = `0 + 1 - 1 = 0`, defensa = `0 + 1 - 1 = 0` (según config)
   - INF N2: ataque = `0 + 2 - 1 = 1`, defensa = `0 + 2 - 1 = 1`

2. **Estado élite (Pretoriano)**: Si `u.tier >= 4` y la doctrina `pretorianTier: 4` está activa, usan `pretorianAtk: 4, pretorianDef: 4` fijos.

3. **Bonos de doctrina**: Cada facción tiene su árbol de doctrinas (Alma/Arma/Victoria) que pueden modificar ataque, defensa o movimiento. Ej: `CIV_TYPE_SEDENTARY: "+3 oro por turno"` o `KNIGHTLY_ORDER: "Caballería defensa 2 y mantenimiento x2"`.

4. **Casos especiales por tipo**:
   - **ENG**: `singleTier: true` - nunca evoluciona, defensa fija 1, ataque siempre 0
   - **ARC**: Tiene `shoot` y `shootHill` para ataque a distancia
   - **BAR**: Navío con `naval: true`, puede transportar 1 unidad de tierra
   - **SIE**: Puede atacar edificios a 2 casillas

5. **Fusión (merge)**: Dos unidades del mismo tipo y tier idéntico pueden fusionarse en una de tier superior (ej. INF N1 + INF N1 → INF N2), resultando en atributos diferentes.

## Resumen

- Los **valores base** (movimiento, rango de ataque, defensa base) vienen definidos **globalmente por tipo** en `CFG.units` (config.js), pero...
- **Cada unidad individual** tiene su propio `u.tier` (1-4) que modifica sus atributos reales, y las doctrinas activas por facción pueden añadir bonificaciones adicionales.
- **Dos unidades iguales** (mismo `u.type`) pueden tener atributos distintos si tienen **tier diferente**, si una es **élite/Pretoriana**, o si su **facción tiene doctrinas activas** distintas.
- El **movimiento es más fácil** para caballería (6 casillas) y **más difícil** para ingenieros (1 casilla) y asedio (2 casillas), según su definición en la configuración.
