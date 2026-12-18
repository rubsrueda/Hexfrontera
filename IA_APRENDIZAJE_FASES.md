# IA de aprendizaje · Estado y hoja de ruta por fases

**Proyecto:** Hexfrontera / Federati  
**Módulo:** `js/ai-learning.js`  
**Modelo:** `seq3-map-v4`  
**Paquete:** `ai_patterns_v4.json`  
**Última actualización:** 2026-12-14  
**Alcance:** aprendizaje offline con Node.js + Supabase. Sin botones ni pantallas de entrenamiento para el jugador.

---

## 1. Resumen ejecutivo

La IA ya no aprende solo “gané/perdí”. Aprende **secuencias de acciones**, las condiciona a la **fase de la partida**, recibe **crédito intermedio** por lo que cada acción produce en el tablero y, desde la Fase 3, adapta **ejército y expansión al perfil espacial del mapa**:

- Ventana deslizante de las **3 últimas acciones** de la facción.
- Fase `early` (turnos 1–10), `mid` (11–30) y `late` (31+).
- Acciones abstractas que generalizan entre mapas: `rec:INF1`, `mv:INF1:neutral:plains+wheat`, `bld:road:plains`, `atk:INF1:enemy:city`, etc.
- Crédito por acción basado en territorio, ejército, edificios, ingresos, bajas, suministro y amenaza a la capital.
- Perfil de mapa normalizado (tamaño, agua, riqueza, densidades de trigo/oro/madera, distancia entre capitales, conectividad y facciones) incluido en las firmas y cacheado por partida/asiento.
- Objetivo dinámico de ejército y territorio, y sesgo de expansión calculados desde ese perfil, sin reglas por mapa concreto.
- El resultado final (victoria/derrota) es solo un ajuste pequeño del crédito, no la única señal.
- Sesgos probabilísticos aplicados a las decisiones reales de la IA.
- Paquete `ai_patterns_v4.json` cargado automáticamente al arrancar el juego y precacheado por el service worker.
- Entrenador reproducible desde Supabase: `tools/ai-train.mjs`.
- Benchmark AI-vs-AI reproducible: `tools/ai-benchmark.mjs`, con desglose por tamaño y clase de mapa.

**Estado:** Fases 1, 2 y 3 operativas y validadas. El siguiente trabajo recomendado es ampliar la base de repeticiones y calibrar el objetivo de ejército con ingresos netos reales.

---

## 2. Estado actual

### 2.1. Qué aprende

| Bloque | Qué se registra | Dónde se usa |
|---|---|---|
| Reclutamiento | tipo de unidad, nivel, provincia, recursos y fase | `recruit()` en `js/ai.js` |
| Construcción | edificio, terreno, fase y estado económico | `getBuildBias()` |
| Banca | préstamo solicitado, recurso comprado | `getLoanBias()` |
| Movimiento | unidad, origen, destino, tipo de destino (propio/neutral/enemigo, terreno, recurso) | `scoreMove()` |
| Combate | ataque, disparo, asedio, tala, fusión, abordaje | `scoreAttack/Shoot/Siege/Chop/Fuse()` |
| Secuencia | 3 acciones anteriores del mismo turno/facción | `getBias()` |
| Crédito | ventaja de la acción por delta de valor inmediato y a 4 turnos | `getBias()`, `actionRate()` |
| Mapa | radio, tierra/agua, densidades de trigo/oro/madera, distancia entre capitales, conectividad y facciones | `HF.aiMapProfile()`, `mapPlan()` en `js/ai.js` |

### 2.2. Modelo de datos

Clave de patrón:

```text
<estado>||<historial>||<acción>
```

Niveles de generalización, de más específico a más general:

1. **Exacto:** estado completo + secuencia concreta + acción concreta. Peso 1,00; mínimo 3 muestras.
2. **Grueso + mapa + secuencia:** estado resumido + `MAP:…` + secuencia abstracta + acción abstracta. Peso 0,92; mínimo 4.
3. **Grueso + mapa agregado:** estado resumido + `MAP:…` + `*` + acción abstracta. Peso 0,75; mínimo 6.
4. **Fase agregada:** `PHearly/mid/late|S<estación>` + `*` + acción abstracta. Peso 0,58; mínimo 8.
5. **Perfil de mapa agregado:** `MAP:…` + `*` + acción abstracta. Peso 0,46; mínimo 10.
6. **Grueso sin mapa:** estado resumido (sin perfil) + `*` + acción abstracta. Peso 0,34; mínimo 8.
7. **Fase sin mapa:** `PH…` sin perfil + `*` + acción abstracta. Peso 0,24; mínimo 12.
8. **Global:** `GLOBAL||*||acción`. Peso 0,15; mínimo 20.

Las firmas gruesa y de fase incluyen el perfil de mapa; los niveles 6 y 7 son el *fallback* para mapas nuevos o clases con pocas muestras.

Cada patrón guarda:

```json
{
  "wins": 0,
  "losses": 0,
  "samples": 0,
  "credit": 0,
  "updatedAt": 0,
  "lastSeen": 0
}
```

`wins`/`losses` se mantienen por compatibilidad. `samples` y `credit` son la señal nueva de la Fase 2.

#### Crédito intermedio

Valor de posición por facción (`HF.aiPositionMetrics` / `HF.aiPositionValue`):

```text
valor = territorio + 1,5·unidades + 0,35·niveles
      + 2,5·pueblos + 5·ciudades + 4·bastiones
      + 0,6·campamentos + 0,25·caminos
      + 0,02·oro + 0,025·comida + 0,02·madera + 0,4·ingresos
      − 0,8·casillas sin suministro − 2·amenaza a la capital
      − 1,5·déficit − deuda de préstamo
```

El valor que se usa para el crédito es **relativo**: lo propio menos la media de los rivales vivos. Así una baja enemiga también cuenta aunque no se conquiste territorio.

Para cada acción aceptada:

```text
crédito_bruto = 0,55 · tanh(delta_inmediato / escala)
              + 0,45 · tanh(delta_a_4_turnos / (1,5·escala))
ventaja       = crédito_bruto − media(crédito_bruto de la misma facción y fase)
crédito       = clamp(ventaja + 0,10 · resultado_final, −1, +1)
```

- El delta inmediato mide lo que cambia la acción en el acto.
- El delta a 4 turnos mide si la posición sigue mejorando o se deshace.
- Restar la media por facción/fase convierte el crédito en una **ventaja**: una acción solo destaca si es mejor que lo habitual para esa facción, no por jugar en una partida ganada.
- La victoria/derrota solo aporta ±0,10. No puede convertir por sí sola una acción mala en buena.

Sesgo resultante:

```text
tasa = mezcla(crédito, wins/losses)   // el crédito pesa ≥ 75 % cuando hay muestras
sesgo = 0,6 .. 1,8                    // 0,5 de tasa => 1,0 (neutro)
```

El sesgo se pondera por nivel, de 1,00 en el patrón exacto a 0,15 en `GLOBAL`.

#### Perfil de mapa (Fase 3)

`HF.aiMapProfile(g, seat)` calcula una vez por partida y asiento un perfil normalizado y lo cachea en `g._aiMapCache`. No hay reglas por mapa concreto: solo rasgos agrupados en *buckets*.

- Radio `R`, casillas totales, tierra y mar.
- Recursos totales y densidades de trigo, oro y madera sobre la tierra.
- `sizeBucket`: pequeño `R ≤ 10`, mediano `R ≤ 16`, grande `R > 16`.
- `waterBucket` por porcentaje de mar, con cortes 26 % y 45 %.
- `richBucket` por recursos sobre tierra, con cortes 30/36/42 %.
- `wheatBucket` 13/18/23 %, `goldBucket` 6/10/14 %, `woodBucket` 7/9/11 %.
- Distancia a la capital rival más cercana, normalizada por `R`; `capBucket` con cortes 0,90/1,12/1,30.
- Conectividad terrestre desde la capital sin cruzar mar ni montaña; `connBucket` 0,45/0,75/0,92.
- Número de facciones (`factionBucket` 0–3) y recursos a distancia ≤ 3 de la capital.

La etiqueta que viaja en las firmas es:

```text
MAP:<size>|<rich>|<wheat>|<gold>|<wood>|<water>|<cap>|<conn>|<facciones>
```

Si el mapa aún no está disponible se usa `MAP:?` y el aprendizaje cae a los niveles sin mapa.

`mapPlan()` en `js/ai.js` convierte el perfil en objetivos dinámicos:

```text
landCapacity    = 4 + 0,75·√(tierra_por_facción)
economyCapacity = 4 + (ingresos_comida + ingresos_oro) / 9
blend           = 0,72 → 0,45 según avanza la partida
objetivo_ejército = redondeo((landCapacity·blend + economyCapacity·(1−blend))
                    · fase · riqueza · agua) + amenaza, entre 4 y 30
objetivo_territorio = tierra_por_facción · (0,40 / 0,56 / 0,70) · ajuste_riqueza
sesgo_expansión = 1 + impulso si vamos por detrás del objetivo − 0,04 si toca defender
```

- `fase` vale 0,85 / 1,00 / 1,12; `riqueza` 0,86–1,14; `agua` 1,00 / 0,96 / 0,84.
- El objetivo de ejército actúa como **suelo**: sube el techo en mapas grandes o ricos, pero no recorta por debajo de lo que la economía ya sostiene.
- El sesgo de expansión se limita a 0,96–1,14 y solo acelera cuando vamos por detrás del objetivo territorial; así no anula el sesgo aprendido de las partidas reales.
- Sin rivales vivos se aplica un tope de ejército para no sobredimensionar.

### 2.3. Fuentes de datos reales

Se entrenó con:

- `hf_map_scores.replay_code`: **55** códigos de repetición.
- `hf_online_matches` con estado `FINISHED`: **1** partida (no aportó prefijo reproducible).
- `game_replays` / `game_saves`: **descartadas**. Pertenecen a otro juego del mismo proyecto Supabase y su formato no coincide con Hexfrontera.

Resultado del último entrenamiento:

```text
Partidas procesadas:        56
Con prefijo reproducible:   33
Acciones vistas:            2.830
Acciones etiquetadas:       2.801
Entradas del log aplicadas: 3.133
Patrones útiles:            1.248
Patrones con perfil de mapa: 264
Muestras con crédito:      10.318 (a nivel de patrón)
Crédito medio:              0,016
Wins / losses:              5.795 / 4.523
Paquete:                    ai_patterns_v4.json · 193,1 kB
```

> **Limitación importante:** el motor actual no reconstruye el 100 % de las repeticiones antiguas. La simulación diverge por cambios de versión del mapa, eventos no registrados o estados que el log no captura. Solo se aprende del prefijo que el motor reproduce con éxito. Esto es intencional: no se contamina el modelo con estados inventados.

### 2.4. Integración en el juego

- `js/engine.js` registra las acciones **solo si el motor las acepta**.
- Registra dos historiales: concreto (`_recentActions`) y abstracto (`_recentActionsAbs`).
- `HF.aiPlay()` reinicia ambos historiales al empezar cada turno de IA.
- `js/ai.js` consulta `HF.aiBiasFor()` en las funciones de puntuación.
- El aprendizaje **reproduce el log** de la partida y calcula el valor de posición antes y después de cada acción aceptada. No se añadió instrumentación pesada al bucle de juego: el replay ya es la fuente de verdad.
- Al terminar una partida real, `HF.checkEnd` dispara una sola vez `learnFromGame()` y guarda los patrones en `localStorage`.
- Al arrancar, `js/ai-learning.js` intenta cargar `ai_patterns_v4.json`; si el navegador ya tiene un paquete válido, lo reutiliza.
- `sw.js` precachea `ai_patterns_v4.json` con la versión de caché `federati-v228`.
- `tools/build.mjs` copia el JSON a `dist/`.

### 2.5. Herramientas

| Herramienta | Uso |
|---|---|
| `tools/ai-train.mjs` | Entrena desde Supabase y genera `ai_patterns_v4.json` |
| `tools/ai-benchmark.mjs` | Benchmark AI-vs-AI: IA aprendida vs IA sin sesgos, por tamaño y clase de mapa |
| `tester_qa/ai_learning_test.js` | Regresión de firmas, perfil de mapa, historial, crédito, sesgos y paquete |
| `tester_qa/ai_benchmark_test.js` | Regresión mínima del benchmark |
| `tester_qa/ai_strategy_test.js` | Regresión estratégica de la IA |
| `npm run build` | Build de producción con el paquete incluido |
| `npm test` | Suite completa |

Comando de entrenamiento:

```powershell
cd C:\DEV\Hexfrontera
node --env-file="G:\Otros ordenadores\Computadora GMP Sistemas\D\PROYECTOS\Nexo\.env.local" tools/ai-train.mjs
npm run build
```

Benchmark completo:

```powershell
cd C:\DEV\Hexfrontera
npm run bench:ai
# muestra reducida:
node tools/ai-benchmark.mjs --seeds=5 --biomes=plains,forest --turns=30
# validación por tamaño y clase de mapa:
node tools/ai-benchmark.mjs --seeds=8 --sizes=small,large --biomes=plains,forest,archipelago --json=resultados/ai_benchmark_mapclasses.json
# ablación sin política de mapa (para aislar el efecto del aprendizaje):
node tools/ai-benchmark.mjs --seeds=8 --sizes=small --mapPolicy=off
```

El entrenador usa `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. Esas credenciales **nunca** entran al bundle ni al cliente.

### 2.6. Verificación

- `tester_qa/ai_learning_test.js`: **TODO OK** (incluye perfil, caché, firmas, niveles y sesgo por clase de mapa).
- `tester_qa/ai_benchmark_test.js`: **TODO OK**.
- `tester_qa/ai_strategy_test.js`: **TODO OK** (objetivos de ejército/territorio dependientes del mapa).
- `npm test`: **52/61 suites OK**. Las 9 suites que fallan (`city_names`, `deficit_global`, `diplomacy`, `ranking_history`, `replay_caster`, `trade_caravan`, `trade_raid_ai`, `unit_level_badge`, `upkeep`) ya fallaban antes de la Fase 2; no son regresiones de este trabajo.
- `npm run build`: 79 scripts, 2 CSS, secretos OK, `ai_patterns_v4.json` copiado a `dist/` con SHA-256 idéntico al fuente.

Benchmark pequeño (320 partidas: 20 semillas × 4 biomas × 2 dificultades, asientos intercambiados, límite de 40 turnos):

```text
Partidas decididas: 102  (55 aprendida / 47 base)
WinRate decisivo:    53,9 %
Tablas por límite:   218
Territorio T10:      33,63 vs 30,07   (+11,8 %)
Unidades T10:         9,40 vs  8,84   (+6,4 %)
Edificios T15:        4,47 vs  4,43   (+0,8 %)
Oro T10:             73,78 vs 73,66   (+0,2 %)
Comida T10:         203,91 vs 201,69  (+1,1 %)
Madera T10:         315,19 vs 279,58  (+12,7 %)
Territorio final:    55,09 vs 48,19   (+14,3 %)
Unidades final:      10,00 vs  9,46   (+5,8 %)
Valor final:        115,19 vs 86,34   (+33,4 %)
```

Comparación pareada (160 pares):

```text
Métrica            pares  a favor  en contra  empates  dif. media      t
Valor final          160       99         61        0      +28,85   3,27
Territorio final     160       96         57        7       +6,91   3,89
Unidades final       160       85         65       10       +0,54   1,89
```

Valor y territorio son significativos (t > 1,96); las unidades mejoran pero quedan por debajo del umbral en esta muestra. Resultado completo: `resultados/ai_benchmark_map.json`.

Validación multi-tamaño (192 partidas: 8 semillas × 3 biomas × 2 dificultades × pequeño/grande):

```text
Partidas decididas:  66  (35 aprendida / 31 base)
WinRate decisivo:    53,0 %
Tablas por límite:   81
Territorio T10:      44,06 vs 39,76   (+10,8 %)
Unidades T10:        10,27 vs  9,66   (+6,4 %)
Edificios T15:        4,78 vs  4,83   (−1,1 %)
Oro T10:            133,16 vs 128,81  (+3,4 %)
Comida T10:         197,17 vs 190,11  (+3,7 %)
Madera T10:         585,35 vs 529,65  (+10,5 %)
Territorio final:    91,39 vs 80,09   (+14,1 %)
Unidades final:      14,93 vs 13,84   (+7,8 %)
Valor final:        184,86 vs 141,46  (+30,7 %)
```

```text
Métrica            pares  a favor  en contra  empates  dif. media      t
Valor final           96       69         27        0      +43,41   4,58
Territorio final      96       67         28        1      +11,30   4,84
Unidades final        96       58         32        6       +1,08   3,05
```

Por tamaño: pequeño 18/18, grande 17/13. Por clase: pequeño-pobre 11/10, pequeño-rico 3/6, archipiélago 9/5, grande-pobre 12/10, grande-rico 0/0 (2 tablas). Resultado completo: `resultados/ai_benchmark_mapclasses.json`.

La ablación con `--mapPolicy=off` mostró que una primera versión de la política espacial anulaba parte del sesgo aprendido en mapas pequeños. Se corrigió haciendo que los objetivos del mapa actúen como suelo y que el sesgo de expansión solo acelere por debajo del objetivo, nunca frene el aprendizaje salvo en defensa.

### 2.7. Deuda técnica conocida

1. **Determinismo de repeticiones:** muchas repeticiones no se reconstruyen completas. Hay que versionar el setup y guardar snapshots o checksums.
2. **Etiquetado de resultado:** en `hf_map_scores` solo hay partidas ganadas por el jugador humano. El crédito intermedio reduce el sesgo, pero el término de resultado ±0,10 sigue favoreciendo ligeramente al asiento humano.
3. **Patrones exactos:** casi ningún estado exacto se repite entre mapas; en v4 solo hay 8 secuencias exactas. Mandan los niveles grueso + mapa, fase y perfil agregado.
4. **Partida online:** la única `FINISHED` no reprodujo su setup. Habrá que guardar el setup completo y la versión del motor.
5. **Ventana de crédito:** 4 turnos es una elección inicial. Habrá que calibrarla con más datos y por fase.
6. **Benchmark:** muchas partidas de 40 turnos quedan en tablas. El benchmark acepta `--turns=60`; falta fijar una métrica de desempate por valor cuando se agota el tiempo.
7. **Tamaño y poda:** el paquete se poda a patrones con ≥3 muestras (de crédito o de resultado). Bien para el cliente; el entrenador conserva todo hasta la poda final.
8. **Cortes del perfil de mapa:** los *buckets* son una primera calibración (radio, agua, riqueza, densidades, conectividad). Habrá que revisarlos cuando haya más mapas por clase.
9. **Clases poco representadas:** la validación multi-tamaño solo vio 2 partidas grande-rico y 3/6 en pequeño-rico. Faltan datos reales de esas clases antes de sacar conclusiones fuertes.
10. **Ingresos netos:** `economyCapacity` usa ingresos brutos de comida y oro. Calibrar con ingresos netos de mantenimiento para afinar el objetivo de ejército en el medio juego.

---

## 3. Hoja de ruta

### Fase 1 · Secuencias y fase de partida — **COMPLETADA**

**Objetivo:** que la IA aprenda “qué acción conviene después de qué acciones”, no acciones aisladas.

Entregables:

- [x] Ventana de 3 acciones por turno/facción.
- [x] Fase `early` / `mid` / `late`.
- [x] Firmas concretas y abstractas.
- [x] Sesgos en reclutamiento, construcción, banca y combate.
- [x] Entrenador desde `hf_map_scores` + `hf_online_matches`.
- [x] Paquete `ai_patterns_v4.json` y carga automática.
- [x] Pruebas de regresión.

Criterios de aceptación:

- [x] Las firmas del motor, el replay y el aprendizaje coinciden.
- [x] Solo se registran acciones aceptadas.
- [x] El historial se reinicia en cada turno de IA.
- [x] El sesgo responde a patrones abstractos (>1 premia, <1 penaliza).
- [x] El build incluye el paquete y no expone secretos.
- [x] Sin botones de entrenamiento para el jugador.

---

### Fase 2 · Asignación de crédito intermedio — **COMPLETADA**

**Problema:** una acción se etiquetaba como buena o mala solo por el resultado final. Si la IA perdía, todas sus acciones del turno 3 se marcaban como malas, aunque algunas fueran correctas.

**Objetivo:** dar crédito a acciones concretas por lo que producen a corto y medio plazo.

Modelo implementado:

- Valor de posición por facción con territorio, unidades, niveles, asentamientos, caminos, recursos, ingresos, suministro, amenaza a la capital, déficit y deuda.
- Valor relativo frente a la media de rivales vivos.
- Crédito inmediato + crédito a 4 turnos, normalizado con `tanh`.
- Ventaja por facción y fase: se resta la media de crédito de la misma facción/fase.
- Resultado final como ajuste de ±0,10, no como señal principal.
- `wins`/`losses` se mantienen; `credit`/`samples` se añaden al patrón.
- `getBias()` y `actionRate()` usan crédito cuando hay muestras suficientes y caen a `wins/losses` si no.
- Punto neutro corregido: una tasa de 0,5 devuelve sesgo 1,0 (antes devolvía 1,2).
- Entrenador y fusión de patrones actualizados para sumar crédito y muestras.
- Poda por `max(wins+losses, samples) >= 3`.

Tareas:

- [x] Métricas de estado por acción: recursos, territorio, unidades, edificios, bajas, suministro y amenaza.
- [x] Delta inmediato y delta a 4 turnos por acción aceptada.
- [x] `bump()` acumula `credit` y `samples`.
- [x] `getBias()` y `actionRate()` usan crédito con *fallback* a resultado.
- [x] Benchmark headless AI-vs-AI con asientos intercambiados.
- [x] Comparación IA aprendida vs IA sin paquete y calibración inicial.

Criterios de aceptación:

- [x] La IA con crédito intermedio gana más o empata en el benchmark, sin perder expansión.
- [x] Las acciones no suben solo por aparecer en partidas ganadas: el crédito se centra por facción/fase y el resultado pesa ±0,10.
- [x] El entrenamiento sigue siendo reproducible con un comando.
- [x] `npm test` no añade fallos nuevos.

Resultado del benchmark: **54 vs 44 victorias decididas (55,1 %)**, territorio T10 **+10,8 %**, unidades T10 **+5,7 %**, valor final **+34,7 %**. Comparación pareada (160 pares): valor final **+29,92** (t = 3,63), territorio final **+5,61** (t = 3,50), unidades final **+0,80** (t = 2,35).

Esfuerzo real: **1 jornada de implementación + calibración inicial**.

Riesgos residuales:

- Sobreajuste a mapas pequeños.
- Recompensas intermedias contradictorias (expandir mucho y quedarse sin comida).
- Datos insuficientes en fases tardías: mitigado con niveles agregados y suavizado.

---

### Fase 3 · Conocimiento espacial del mapa — **COMPLETADA**

**Problema:** la IA no sabía si el mapa era pequeño y rico o grande y pobre. Reclutaba y expandía con la misma plantilla en ambos casos, y el benchmark de la Fase 2 estaba validado casi solo en mapas pequeños.

**Objetivo:** que la decisión “cuántas unidades y cuánto expandirse” dependa de la geografía, los recursos y la conectividad del mapa, sin reglas hardcodeadas por mapa concreto.

Modelo implementado:

- Perfil normalizado `HF.aiMapProfile(g, seat)` calculado una vez por partida/asiento y cacheado.
- Rasgos: radio, tierra/mar, densidades de trigo/oro/madera, distancia entre capitales, conectividad desde la capital, recursos cercanos y número de facciones.
- Todo agrupado en *buckets* (`sizeBucket`, `richBucket`, `waterBucket`, etc.) para generalizar entre mapas parecidos.
- Etiqueta `MAP:<size>|<rich>|<wheat>|<gold>|<wood>|<water>|<cap>|<conn>|<facciones>` incluida en las firmas gruesa y de fase.
- Ocho niveles de consulta: exacto, grueso + mapa + secuencia, grueso + mapa, fase, perfil de mapa, grueso sin mapa, fase sin mapa y `GLOBAL`.
- `mapPlan()` calcula objetivo de ejército, objetivo de territorio y sesgo de expansión a partir del perfil, la fase, los ingresos y la amenaza.
- El objetivo de ejército actúa como suelo del reclutamiento; no recorta por debajo de lo que la economía ya sostiene.
- El sesgo de expansión solo acelera cuando vamos por detrás del objetivo y no anula el sesgo aprendido.
- El benchmark acepta `--sizes=small,medium,large`, desglosa por tamaño y clase de mapa y permite la ablación `--mapPolicy=off`.

Tareas:

- [x] Crear `HF.aiMapProfile(g, seat)` con features normalizadas y caché por partida/asiento.
- [x] Añadir el perfil a la firma gruesa y a la fase, con `MAP:?` como respaldo.
- [x] Entrenar y validar con mapas pequeños, grandes, pobres, ricos y archipiélagos.
- [x] Añadir objetivos dinámicos de ejército y territorio y sesgo de expansión.
- [x] Benchmark por tamaño y clase de mapa, con asientos intercambiados.
- [x] Medir economía y expansión para detectar hambre por sobrexpansión.
- [x] Ablación para separar el efecto de la política de mapa del aprendizaje.
- [x] Paquete `ai_patterns_v4.json` (`seq3-map-v4`), carga automática y precacheo.

Criterios de aceptación:

- [x] La IA ajusta ejército y expansión al mapa sin reglas por mapa concreto.
- [x] El perfil se calcula una vez y se reutiliza; el coste es despreciable.
- [x] La política espacial no borra la ventaja aprendida de la Fase 2.
- [x] Hay mejora medible en mapas grandes y archipiélagos.
- [x] `npm test` no añade fallos nuevos y el build no expone secretos.

Resultados:

- Benchmark pequeño (320 partidas): **55 vs 47** decididas (53,9 %), territorio final **+14,3 %**, valor final **+33,4 %**; pareado valor **+28,85** (t = 3,27), territorio **+6,91** (t = 3,89).
- Benchmark multi-tamaño (192 partidas): **35 vs 31** decididas (53,0 %), territorio final **+14,1 %**, valor final **+30,7 %**; pareado valor **+43,41** (t = 4,58), territorio **+11,30** (t = 4,84), unidades **+1,08** (t = 3,05).
- Por tamaño: pequeño 18/18, grande 17/13. Por clase: pequeño-pobre 11/10, pequeño-rico 3/6, archipiélago 9/5, grande-pobre 12/10, grande-rico 0/0 (2 tablas).

Esfuerzo real: **1 jornada de implementación + calibración**.

Riesgos residuales:

- Clases con pocas muestras: pequeño-rico y grande-rico aún no permiten conclusiones fuertes.
- El perfil usa ingresos brutos; falta calibrar el objetivo con ingresos netos de mantenimiento.
- Los cortes de los *buckets* son una primera calibración y pueden sobreajustar mapas concretos.
- Cambios de `mapgen` obligan a recalcular perfiles y reentrenar.
- La política adapta el tamaño del ejército en archipiélagos, pero no añade una estrategia naval dedicada.

---

## 4. Orden de trabajo recomendado

```text
Fase 1 · secuencias y fase (hecha)
   ↓
Fase 2 · crédito intermedio (hecha)
   ↓
Benchmark headless + calibración (hecho)
   ↓
Fase 3 · perfil espacial del mapa (hecha)
   ↓
Ampliar repeticiones por clase + calibrar ingresos netos (siguiente)
```

La Fase 3 se apoyó en el benchmark estable de la Fase 2. La ablación `--mapPolicy=off` fue clave: sin ella, una política espacial demasiado restrictiva habría parecido una mejora del aprendizaje cuando en realidad lo estaba diluyendo.

---

## 5. Operación y mantenimiento

### Reentrenar

```powershell
cd C:\DEV\Hexfrontera
node --env-file="G:\Otros ordenadores\Computadora GMP Sistemas\D\PROYECTOS\Nexo\.env.local" tools/ai-train.mjs
npm run build
```

### Benchmark

```powershell
cd C:\DEV\Hexfrontera
npm run bench:ai
# Muestra reducida:
node tools/ai-benchmark.mjs --seeds=5 --biomes=plains,forest --turns=30
# Guardar resultados:
node tools/ai-benchmark.mjs --json=resultados/ai_benchmark.json
# Validación por tamaño y clase de mapa:
node tools/ai-benchmark.mjs --seeds=8 --sizes=small,large --biomes=plains,forest,archipelago --json=resultados/ai_benchmark_mapclasses.json
# Ablación sin política de mapa:
node tools/ai-benchmark.mjs --seeds=8 --sizes=small --mapPolicy=off
```

### Comprobar el paquete

```powershell
node -e "const d=require('./ai_patterns_v4.json'); console.log(d.model, Object.keys(d.patterns||{}).length, d.meta.creditSamples, d.meta.mapGames)"
```

### Consola de desarrollo (no visible para el jugador)

```js
aiLearnStats()
aiLearnRecommend(g, g.f[1])
aiLearnBias(g, g.f[1], 'move', from, to, 'atk')
HF.aiCoarseSig(g, g.f[1])
HF.aiPhaseSig(g)
HF.aiMapProfile(g, 1)
HF.aiPositionValue(g, 1)
HF.aiPositionMetrics(g)
```

### Checklist antes de publicar

- [ ] `node tester_qa/ai_learning_test.js` → TODO OK.
- [ ] `node tester_qa/ai_benchmark_test.js` → TODO OK.
- [ ] `node tester_qa/ai_strategy_test.js` → TODO OK.
- [ ] `npm test` sin fallos nuevos respecto a la línea base de 9 suites.
- [ ] `npm run build` con secretos OK.
- [ ] `dist/ai_patterns_v4.json` presente y byte-idéntico al fuente, con el modelo `seq3-map-v4`, `meta.creditSamples > 0` y `meta.mapGames > 0`.
- [ ] `sw.js` precachea `ai_patterns_v4.json` y usa una versión de caché nueva.
- [ ] Probar una partida real: la IA recluta, construye y se mueve sin errores en consola.
- [ ] Borrar archivos temporales de `tools/_*.mjs` si se generaron durante el análisis.

---

## 6. Registro de decisiones

| Fecha | Decisión | Motivo |
|---|---|---|
| 2026-12-14 | No usar `game_replays` ni `game_saves` | Pertenecen a otro juego; formato incompatible |
| 2026-12-14 | Entrenar con `hf_map_scores.replay_code` | Es la única fuente real de Hexfrontera |
| 2026-12-14 | Modelo abstracto en lugar de coordenadas exactas | Las coordenadas no generalizan entre mapas |
| 2026-12-14 | Ventana de 3 acciones | Captura secuencias sin explotar el número de patrones |
| 2026-12-14 | Sin UI de entrenamiento | El entrenamiento es una operación de desarrollo |
| 2026-12-14 | Paquete podado a ≥3 muestras | El cliente no necesita patrones que nunca alcanzan el mínimo |
| 2026-12-14 | Crédito por valor de posición, no solo por resultado | Distinguir acciones buenas dentro de partidas perdidas |
| 2026-12-14 | Centrar el crédito por facción y fase | Evitar que una partida ganada premie todas las acciones |
| 2026-12-14 | Resultado final con peso ±0,10 | Mantener la señal de victoria sin dominar el crédito |
| 2026-12-14 | Sesgo neutro en tasa 0,5 | Antes cualquier patrón con muestras subía la acción un 20 % |
| 2026-12-14 | Perfil de mapa en buckets, no por mapa concreto | Generalizar entre mapas parecidos y evitar sobreajuste |
| 2026-12-14 | Cachear el perfil por partida/asiento | Se consulta en cada decisión; recalcularlo sería caro e inestable |
| 2026-12-14 | Objetivo de ejército como suelo, no como techo | Una primera versión recortaba el ejército y anulaba el sesgo aprendido |
| 2026-12-14 | Expansión solo acelera por debajo del objetivo | No frenar el sesgo aprendido de la Fase 2 salvo en defensa |
| 2026-12-14 | Subir a `ai_patterns_v4.json` / `seq3-map-v4` | Las firmas y niveles nuevos invalidan el paquete anterior |
| 2026-12-14 | Benchmark con `--mapPolicy=off` | Aislar el efecto de la política espacial del aprendizaje |

---

## 7. Definición de “hecho” por fase

**Fase 1:** la IA aprende secuencias y fases de partidas reales, aplica sesgos y el paquete viaja en el build. ✅

**Fase 2:** la IA distingue acciones buenas de malas dentro de una misma partida, el benchmark lo demuestra y no hay regresiones. ✅

**Fase 3:** la IA adapta ejército y expansión al tamaño, riqueza, agua y conectividad del mapa; el benchmark lo demuestra en mapas pequeños y grandes, sin regresiones en la suite. ✅
