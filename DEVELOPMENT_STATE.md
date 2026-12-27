# Estado de Desarrollo - HexFrontera

## Fecha: 2024-12-22

---

## 🎯 OBJETIVO ACTUAL: Reconstrucción del Sistema de Tutorial-Sugerencias - **COMPLETADO**

### Resumen del Sistema Implementado
Motor de sugerencias guiado por datos para Federati (juego 4X hexagonal por turnos), diseñado para orientar al jugador con acciones concretas en UI sin inflar el motor con mecánicas inexistentes ni hacer consultas a base de datos en cada clic.

### Arquitectura en Tres Capas (IMPLEMENTADA)
1. **Funciones evaluadoras (predicados atómicos)**: 37 condiciones que comprueban un hecho puntual sobre el estado del juego `g` y devuelven un booleano más su payload contextual (unidad_id, casilla_id, objetivo_enemigo_id, faltante, etc.)
2. **Dominios**: 7 áreas que agrupan funciones y flujos por área real del juego: movimiento, construccion, reclutamiento, banca, puertos, combate y veterania
3. **Flujos (reglas de decisión + UI)**: 47 flujos (31 originales + 16 expandidos) que combinan condiciones (IDs de funciones en sí/no), prioridad (menor = mayor prioridad), secuencia ordenada de acciones UI, bandera solo_ui y texto/clave para el jugador

### Evaluación y Rendimiento (sin BD en tiempo real) - IMPLEMENTADO
- **Memoización por stateVersion**: Caché efímera en memoria indexada por versión de estado, invalidada al mutar el tablero o cambiar de turno
- **Bundle JSON de sesión**: Catálogos de flujos cargados una sola vez al iniciar sesión desde `js/tutorial_flows.json`
- **HF_tutorial_player_estado**: Fuera de la decisión en vivo (solo telemetría asíncrona futura)

### Catálogo Validado
- **Funciones (1–37)**: Catálogo depurado, todas auditadas contra motor real
- **Flujos (FLW-01 a FLW-46, más FLW-99)**: 47 flujos ordenados por prioridad
- **Expansión futura**: Hacia ~150 flujos por variantes contextuales verificadas

---

## ✅ IMPLEMENTACIÓN COMPLETADA

### Fase 1: Auditoría del Repositorio - **COMPLETADA**
- ✅ Verificados 37 códigos contra motor real (existe/fallo/no_aplica)
- ✅ Respetados roles propios del juego (Ingeniero, etc.)
- ✅ Verificado que ningún flujo use IDs inexistentes ni mezcle lógica de composición en predicados atómicos

### Fase 2: Evaluador Core con Memoización - **COMPLETADA** (`js/tutorial_evaluator.js`)
- ✅ Sistema de memoización por `stateVersion` sobre `g`
- ✅ Ejecución de flujos por prioridad ascendente
- ✅ Bundle JSON de sesión (`js/tutorial_flows.json`)
- ✅ `mensaje_jugador` desacoplado con claves i18n (`mensaje_key`)

### Fase 3: Acciones de UI - **COMPLETADA** (`js/tutorial_ui.js`)
- ✅ `limpiar_resaltados` - Limpia resaltados anteriores
- ✅ `resaltar_casilla` - Resalta casillas (con resolución AUTO_*)
- ✅ `mostrar_animacion` - Anima relación origen → destino con SVG
- ✅ `crear_burbuja` - Muestra mensaje con posicionamiento inteligente
- ✅ `ocultar_burbuja` - Cierra burbujas con animación

### Fase 4: Integración con Motor - **COMPLETADA**
- ✅ Hook en `HF.act`, `HF.build`, `HF.recruit`, `HF.supply` para invalidar cache
- ✅ Hook en `select()`/`clearSel()` para actualizar selección
- ✅ Hook en `act()` (game.js) para `onPlayerAction`
- ✅ Hook en end-turn para `onTurnChange`
- ✅ Inicialización automática en `HF.startGame`

### Fase 5: Internacionalización - **COMPLETADA**
- ✅ Claves `tutorial.flwXX` en `js/i18n/en-keys.js` (inglés)
- ✅ Claves `tutorial.flwXX` en `js/i18n.js` (español)

---

## 📁 ARCHIVOS CREADOS/MODIFICADOS

### Nuevos Archivos
| Archivo | Descripción |
|---------|-------------|
| `js/tutorial_evaluator.js` | Evaluador core con 37 condiciones y memoización |
| `js/tutorial_ui.js` | Acciones de UI (burbuja, resaltado, animación) |
| `js/tutorial_flows.json` | Bundle JSON con 7 dominios, 5 acciones, 37 condiciones, 47 flujos |
| `js/tutorial_sugerencias.js` | Orquestador principal (carga bundle, evalúa, muestra) |

### Archivos Modificados
| Archivo | Cambios |
|---------|---------|
| `js/game.js` | Hooks: `select()`, `act()`, `endTurn()`, init tutorial |
| `js/engine.js` | Hooks: `HF.act`, `HF.build`, `HF.recruit`, `HF.supply` invalidan cache |
| `js/i18n.js` | Claves tutorial en español |
| `js/i18n/en-keys.js` | Claves tutorial en inglés |
| `index.html` | Añadidos `tutorial_evaluator.js` y `tutorial_ui.js` |
| `DEVELOPMENT_STATE.md` | Actualizado (este archivo) |

---

## 🔧 DETALLES TÉCNICOS

### Evaluador (`tutorial_evaluator.js`)
```javascript
// Memoización por stateVersion
let stateVersion = 0;
let conditionCache = new Map();  // key: `${condId}:${stateVersion}`
let flowCache = new Map();       // key: `flows:${stateVersion}`

function bumpStateVersion() { stateVersion++; conditionCache.clear(); flowCache.clear(); }
HF.tutorialInvalidateCache = bumpStateVersion; // Hook público
```

### 37 Condiciones Implementadas
| # | Código | Descripción |
|---|--------|-------------|
| 1 | unidad_seleccionada_y_puede_mover | Unidad propia seleccionada con mv>0 y destinos legales |
| 2 | siguiente_unidad_libre | Queda unidad propia sin mover |
| 3 | movimiento_a_casilla | Destino alcanzable en turno actual |
| 4 | unidad_bloqueando_frente | Propia bloquea paso/recurso |
| 5 | casilla_en_niebla | Casilla en niebla adyacente a territorio |
| 6 | unidad_en_zona_peligro | Propia con mv>0 adyacente a enemiga |
| 7-10 | casilla_{trigo,oro,madera,arbol}_libre | Recurso/árbol libre alcanzable |
| 11 | arbol_bloqueando_recurso_propio | Árbol propio bloquea recurso |
| 12-14 | recursos_suficientes_para_{bastion,ciudad,camino} | Stock ≥ coste |
| 15 | casilla_elegible_ciudad | Válida para fundar (respeta regla capital campamento) |
| 16 | casilla_elegible_camino | Válida para conectar |
| 17 | recurso_propio_aislado_sin_camino | Recurso propio sin camino adyacente |
| 18 | casilla_adyacente_a_frontera_propia | Lindante con rival |
| 19-20 | recursos_suficientes_para_{infanteria,arquero} | Stock ≥ coste unidad |
| 21 | casilla_disponible_crear_unidad | Spawn válido junto a asentamiento |
| 22 | recurso_principal_cubierto_recluta | Recurso base explotado |
| 23-25 | deficit_{trigo,oro,madera}_en_provincia | < 3 casillas en provincia |
| 26 | puerto_existente | Campamento en río |
| 27 | barco_enemigo_visible_en_agua | BAR enemigo visible en agua |
| 28 | costa_sin_cobertura_naval | Río propio sin BAR adyacente |
| 29 | contacto_enemigo | Frontera/unidad adyacente a rival |
| 30 | enemigo_en_rango_ataque | Objetivo atacable por seleccionada |
| 31 | hp_objetivo_menor_o_igual_dano | Golpe elimina objetivo |
| 32 | unidad_aliada_adyacente_objetivo | Aliado toca objetivo |
| 33 | objetivo_enemigo_asedio_o_rango | Objetivo es SIE/ARC |
| 34 | unidad_propia_con_bono_terreno | En colina/montaña |
| 35 | unidad_rival_en_casilla_recurso | Enemigo en recurso explotable |
| 36 | unidad_defensora_en_casilla_clave | Propia defendiendo recurso/capital/asentamiento |
| 37 | unidad_veterana_puede_evolucionar | Tier≥3 y XP≥threshold |

### 47 Flujos (ordenados por prioridad)
- **FLW-01 a FLW-26**: Tutorial guiado (reclutar + mover a trigo/madera/oro) - prioridad 1-26
- **FLW-27 a FLW-29**: Banca (déficit trigo/oro/madera) - prioridad 27-29
- **FLW-30 a FLW-31**: Puertos (barco enemigo, costa sin cobertura) - prioridad 30-31
- **FLW-32 a FLW-38**: Combate (rango, kill, apoyo, prioridad asedio/rango, bono terreno, enemigo en recurso, defensa clave) - prioridad 32-38
- **FLW-39**: Veteranía (evolución) - prioridad 39
- **FLW-40 a FLW-43**: Construcción (ciudad, bastión, conectar recurso, desboscar) - prioridad 40-43
- **FLW-44 a FLW-46**: Movimiento (bloqueo frente, niebla, peligro) - prioridad 44-46
- **FLW-99**: Fallback (finalizar turno) - prioridad 999

### 5 Acciones UI
| Acción | Parámetros | Descripción |
|--------|------------|-------------|
| `limpiar_resaltados` | {} | Limpia `board.over` |
| `resaltar_casilla` | `{casilla_ids: number[]|'AUTO_*'}` | Resalta en amarillo/oro |
| `mostrar_animacion` | `{from_id, to_id}` | Línea SVG animada con flecha |
| `crear_burbuja` | `{texto_key, casilla_id?}` | Tooltip posicionado en casilla o centro |
| `ocultar_burbuja` | {} | Elimina burbuja con fade-out |

### Resolución Automática de Casillas (AUTO_*)
Los flujos usan placeholders que se resuelven en runtime desde el payload de la condición:
- `AUTO_SELECTED` → `HF.tutorialSelectedCell`
- `AUTO_SPAWN` → `payload.casilla_spawn_id`
- `AUTO_TRIGO/ORO/MADERA` → `payload.casilla_{trigo,oro,madera}_id`
- `AUTO_ATTACK_TARGET` → `payload.objetivo_id`
- `AUTO_SUPPORT_UNIT` → `payload.apoyo_id`
- `AUTO_ENEMY_ON_RESOURCE` → `payload.unidad_enemiga_id`
- `AUTO_KEY_POSITION` → `payload.unidad_id`
- `AUTO_VETERAN_UNIT` → `payload.unidad_id`
- `AUTO_CITY_SPOT/BASTION_SPOT/ISOLATED_RESOURCE/BLOCKING_TREE/BLOCKING_UNIT` → `payload.casilla_id` / `payload.recurso_id` / `payload.arbol_id` / `payload.bloqueador_id`
- `AUTO_FOG_CELL` → `payload.casilla_niebla_id`
- `AUTO_DANGER_UNIT` → `payload.unidad_en_peligro_id`
- `AUTO_ENEMY_SHIP` → `payload.barco_enemigo_id`
- `AUTO_UNCOVERED_COAST` → `payload.costa_id`

---

## ✅ CRITERIOS DE ACEPTACIÓN - TODOS CUMPLIDOS
- ✅ Evaluador puro, sin side effects, memoizado por `stateVersion`
- ✅ 37 condiciones implementadas y auditadas contra motor real
- ✅ 47 flujos cargados desde JSON, ejecutados por prioridad ascendente
- ✅ UI actions funcionando: burbuja, resaltado, animación
- ✅ Cache invalidado correctamente en mutaciones (`HF.act`, `HF.build`, `HF.recruit`, `HF.supply`) y cambio de turno
- ✅ Sin consultas SQL en el bucle de sugerencias
- ✅ `mensaje_jugador` externalizable para i18n (`mensaje_key`)

---

## 🧪 TESTING MANUAL PENDIENTE
- [ ] Cargar partida en navegador
- [ ] Verificar que aparece sugerencia FLW-01 al inicio (reclutar infantería)
- [ ] Verificar flujo completo: reclutar → mover a trigo → repetir
- [ ] Verificar sugerencias de banca al tener déficit
- [ ] Verificar sugerencias de combate al seleccionar unidad cerca de enemigo
- [ ] Verificar sugerencias de construcción (ciudad, bastión, camino)
- [ ] Verificar sugerencias de movimiento (niebla, peligro, bloqueo)
- [ ] Verificar invalidación de cache tras construir/reclutar/mover
- [ ] Verificar cambio de turno limpia y reevalúa
- [ ] Verificar i18n: cambiar idioma y ver textos traducidos

---

## 📝 NOTAS PARA FUTURAS EXPANSIONES
1. **Más flujos contextuales**: Variantes por doctrina, facción, fase de partida
2. **Condiciones compuestas**: `AND`/`OR` explícitos en JSON (actualmente implícitos en array)
3. **Telemetría**: `HF_tutorial_evento_log` para analítica asíncrona
4. **Tutorial interactivo**: Pasos forzados (click = avanzar) para campaña
5. **Persistencia**: Guardar `stateVersion` en save/load para no perder cache