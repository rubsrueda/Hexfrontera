# rules_base.md

## 1. Propósito y uso como base para un nuevo juego

**HEXFRONTIER** es un juego híbrido de control territorial táctico con suministros y desarrollo de tribus/cidades estilo *Antiyoy* + *Hexonia*. Es una **bestia propia**, no un clon de Polytopia/Hexonia: el mapa es un organismo vivo donde la maniobra enemiga puede cortar tus líneas de suministro y aislar tus tropas. El objetivo es combinar:
- **Logística implacable**: líneas de suministro que, si se cortan, aislan casillas → deserción escalonada (primero las unidades más caras) → posible bancarrota inducida.
- **Forja de identidad**: elegir tres doctrinas (Alma / Arma / Victoria) mediante un árbol de 3 niveles × 3 opciones = 27 nodos por pilar, 81 nodos totales. Cada nodo tiene un **tag** (variable del motor) que activa o desactiva reglas específicas en `engine.js`.
- **Cero fricción**: todo ocurre en el tablero; sin árbol de tecnología, sin menús infinitos, solo táctica de mesa moderna (estilo Catan × Through the Breach).

El documento aquí define las reglas técnicas, mecánicas y modulares del juego de forma que cualquier equipo pueda reimplementarlo derivando de este archivo, cambiando solo los "knobs" enumerados al final.

---

## 2. Visión general del tablero y mapa

### 2.1 Tablero hexagonal
- Tablero es una cuadrícula hexagonal infinita generada proceduralmente (`HF.makeGrid(R)`, semilla determinista).
- Tamaños disponibles: `small` (R=8), `medium` (R=14), `large` (R=21). Biomas: llano, colina, montaña, río, mar, pantano, archipiélago.
- **6 capas** (de codex):
  1. Terreno (llano/montaña/río/mar/pantano)
  2. Recursos (oro, comida, madera)
  3. Asentamientos (campamento/villaggio/bastión/city)
  4. Unidades (infantería, ingeniero, arquería, caballería, asedio, barco)
  5. Suministro/provincias (conexiones entre casillas)
  6. Doctrinas (efectos pasivos por tag)

### 2.2 Generación determinista
- Semilla: 9 caracteres numéricos (ej. `4242`). Se convierte a entero y se usa en `HF.newGame`, `HF.generateMap`, `HF.rng(k)`.
- RNG: `g._rng = g.rs ? g.rs.get() : HF.rng(g.rs || 1)`; cada turno consume `g.rs++` (determinista).
- Mapas se guardan localmente (`tribe_profile.json`) y se pueden reutilizar por semilla.

### 2.3 Pilares (Doctrinas) — Alma / Arma / Victoria
- Cada pilar tiene **3 niveles jerárquicos** (N1, N2, N3); cada nivel tiene **3 opciones**.
- Total: 3³ = 27 nodos por pilar → 81 nodos totales.
- Selección secuencial: elegir Nivel 1 desbloquea 3 sub-opciones para Nivel 2, que a su vez despliega 3 hojas de Nivel 3. La interfaz muestra flujo secuencial.
- **Cascada**: cambiar un ancestro borra las selecciones de los descendientes (data integrity).
- Cada nodo: id, nombre, icono, **tag** (variable del motor), regla ON (Regla Abierta) y OFF (Regla Cerrada).
- Ejemplo de perfil compilado por `HF.compileTribe(t)`:
```json
{
  "tribe_id": "...",
  "name": "...",
  "color": "#3b82f6",
  "crest": "c01",
  "alma_path": ["A1","A1.1","A1.1.1"],
  "arma_path": ["B1","B1.1","B1.1.1"],
  "victoria_path": ["C1","C1.3","C1.3.1"],
  "active_rules": [tag1, tag2, ...]
}
```
## 3. Mecánica de turnos (ciclo principal)

```
Inicio de turno (startTurn):
  - Recalcular aislamiento (aisladas, conexiones, campamentos automáticos).
  - Cargar ingenieros sin suministro (supply > 0).
  - Procesar préstamos/diplomacia/trade.
  - Para cada facción: asignar movimiento/ataque inicial (mv=1, at=1, retract=0).

Recursos (settle):
  - Cada provincia paga a sus unidades con su propio almacén.
  - Si no cubren mantenimiento → la más cara baja de nivel o deserta.
  - Deserción escalonada: mayor mantenimiento primero; grace period (martyrGrace=2, tombTurns=3).
  - Deficit food/gold → creditStarvation (unidades sin salario desertan).
  - Bancarrota inducida: cada tropa rival muerta por hambruna suma 1; a 3 → victoria INDUCED_BANKRUPTCY.

Fin de ronda (roundEnd):
  - Tumbas: c.tomb--, c.burn--, c.fire--.
  - Esparcimiento de árboles (treeSpreadChance × springTreeMult según estación).
  - Tormentas marinas: nacen en alta mar, avanzan 1 casilla/turno, destruyen barcos cercanos.
  - Caravanas avanzan/entregan al inicio de nueva ronda.
  - g.turn++.
  - startTurn(facción rival).
  - HF.updateFog, recordTimeline, syncCaravans.
  - checkEnd(g): 
    - Eliminaciones (checkElim): facciones caídas → alive=false, wonderTurns=0, trade routes null.
    - Fin de partida: si solo queda una facción viva → dominación total; si ninguna → caída; si hay múltiples con winTag → finish(g, winner, reason, cause).
  - save_rs(g) → replay log.
```

---

## 4. Recursos y economía

- **Recursos base por facción**: gold 30, food 20, wood 25 (HF.CFG.start).
- **Ingresos por casilla propia**:
  - Terreno: LLANO {gold:1}, MONTANA {gold:1}, RIO {food:1}, COLINA {} (terreno).
  - Recursos: ORO {gold:3}, TRIGO {food:3}, MADERA {wood:3}.
  - Edificios: campamento 3→[1,1], pueblo 4→[2,2], ciudad 5→[4,4], bastión 6→[2,2]; producción extra por edificio (buildingResBonus).
  - buildingDef: campamento 0, pueblo 1, ciudad 2, bastión 3.
  - buildingLevel: 0..5; buildingRank: 1..4; buildingCost por tipo.
- **Economía de recursos**: income + resource + terrain + enclave×2; loans (baseInterestRate 10%–50%), bank fee 1.1, credit score impact.
- **Comercio**: rutas terrestres (max 3 parejas), marítimas (max 3), caravanSpeed 4, caravanGold 5, blockTurns 2, neutralRoutes 2, neutralSeaRoutes 1, neutralGold 4, neutralSpeed 3.
- **Loan**: amount 50 oro, perTurn 6 durante 10 turns, interest 10%–50%, collateral types, max 3 active loans/faction.

---

## 5. Provincias y suministro (logística implacable)

- Una provincia vive mientras mantiene una línea terrestre a un asentamiento propio.
- Si la línea se corta → casillas se vuelven **AISLADAS** (no generan recursos ni reclutan).
- **Deserción escalonada**: sin suministro → las unidades más caras (por coste up) bajan de nivel; si no pagan → hambruna.
- **Corte de línea**: cortar una línea enemiga paraliza movimiento rival 1 turno (SUPPLY_RAID).
- **Provincia**: cada casilla propia tiene stock; si no cubre mantenimiento → colapso (massDegrade).
- **Campamento automático**: una provincia propia sin asentamiento, con ≥ `isolatedCampMin` (3) casillas y sin campamento previo, puede generar un campamento automático al recalcular el suministro.
- **IsolatedCampMin**: 3 casillas propias incomunicadas mínimas para fundar campamento.
- **Recompensa por capturas**: capturar una casilla neutra es gratis (EXPANSION_VORACIOUS).
---

## 6. Unidades

| Tipo | Coste | Up (mantenimiento) | UpGold | From | Move | Attack/Range | Defense | Naval |
|------|-------|--------------------|--------|------|------|-------------|----------|-------|
| INF | {gold:10, food:10} | [2, 6, 18] | [2, 6, 18] | [3, 4, 5, 6] | 3 | atkRange: 1 | def: 0 | — |
| ENG | {gold:25, food:10, wood:10} | [4, 4, 4] | [5, 5, 5] | [3, 4, 5, 6] | 1 | 0 | 1 | shipCarry=true |
| ARC | {gold:20, wood:10} | [2, 6, 18] | [2, 6, 18] | [4, 5, 6] | 3 | 1 | 0 | shoot: 2, shootHill: 3 |
| CAB | {gold:30, food:30} | [3, 9, 27] | [3, 9, 27] | [5] | 6 | 2 | 1 | defKnight: 2 |
| SIE | {gold:50, wood:50, food:30} | [3, 9, 27] | [3, 9, 27] | [4, 5, 6] | 2 | 1 | 0 | shoot: 2, shootHill: 3 |
| BAR | {gold:60, wood:60} | [3, 9, 27] | [3, 9, 27] | [3, 4, 5, 6] | 5 | 2 | 1 | naval=true |

- **Movimiento**: casillas propias; terreno bonificación (colina +1, montaña +2 def para INF/ENG; puente anula bono).
- **Niveles (tier)**: 1..3 (fuseMax=3; con ASCETIC_COMMUNE solo hasta 2; PRAETORIAN_GUARD permite Tier 4). Fusionar suma el tier de ambas unidades; mv=0; at=min(ataques restantes).
- **Ingeniero**: singleTier=true, no evoluciona, no ataca, no conquista, noCapture=true, supplyTurns=3, bridge (terrains [2,3], cost wood15+gold10, demolish ENG/SIE).
- **Barco**: naval=true, move 5, atk 2, def 1, shoot 2, cargo transport 1 unidad de tierra.

---

## 7. Combate y resolución de acciones

- `actRaw(g, from, to, kind)`: ejecuta acción elegida (move/atk/shoot/chop/siege/fuse/raid/trap/etc.). Validación de `canAttack` antes de combate.
- **Atacar**: si `to.u` existe y dueño es tuyo → mueve unidad; si casilla enemiga → combate. Defensa calculada por `unitDef()`: base + terreno + testudo + knight + bastion aura − deg.
- **Disparo**: arqueros proyectiles (B3.1.3 PHOSPHORUS_FIRE), caballeros parthian retreat (B2.1.1 PARTHIAN_RETREAT), etc.
- **Captura/Cut**: capturar casilla → t.o = owner, t.cap=0, t.noCamp=0, t.lastStand=0, trade routes=null, wonder reset.
- **Tumba**: pisar tumba consume y hay 5% recuperar; si no hay suministro → desertar.
- **Fusión**: `fuse` combina dos unidades del mismo tipo en una casilla; consume el coste real de ambas antes de fusionar; tier += u.tier; mv=0; at=min(ataques restantes).
- **Tomb decay**: c.tomb>0 decrementa; c.burn/c.fire decrementa.
- **Degradación**: attack degrade (shootDeg=1, shootDegChisel=2), siege downgrade (siegeDowngrade: 5→4, 4→3, 3→0, 6→3).

---

## 8. Edificios y construcción

- Tipos: CAMPAMENTO (lvl 3), PUEBLO (4), CIUDAD (5), BASTIÓN (6).
- Coste por tipo, producción [gold,food], bonus recurso (buildingResBonus: 2→1, 3→2, 4→3, 6→4, 5→5), defensa (buildingDef: 3→1, 4→1, 5→2, 6→3), nivel (buildingLevel 0..5), rango (buildingRank 1..4), coste de mejoras (buildingCost).
- Un edificio solo puede sustituirse por uno de nivel superior (`buildingLevel` 0..5, `buildingRank` 1..4).
- Edificios tienen `cap` (propiedad), `sup` (stock), `comp` (componente).
- Edad: cada casilla propia pierde un nivel si no paga mantenimiento.
---

## 9. Doctrinas (catálogo de 81 nodos)

- Codificado en `js/data.js` (RAW tabla id|nombre|tag) y `HF.DOCT[id]`.
- Cada nodo: id, nombre, tag, level (profundidad n.n.n), parent (padre).
- `HF.IMPL[pilar][tag]` = efecto real (ON) o texto de catálogo (OFF).
- `HF.ROUTE[pilar.tag]` = ruta de ramificación (hijo de rama con efecto).
- `HF.CATALOG[tag]` = solo catálogo (sin gancho motor).
- Compilación: `HF.compileTribe(t)` → `t.active_rules = [tags of alma_path + arma_path + victoria_path]`.
- `HF.validPath(p, letter)` valida que el path tenga 3 niveles, ids con letra correcta y padres encadenados.
- Presets definidos en `HF.PRESETS` (5 arrays de 9 ids cada uno que mapean a alma/arma/victoria).
- Ejemplos de tags y efectos:
  - CIV_TYPE_SEDENTARY: ciudades fijas, +3 oro/turno.
  - CIV_TYPE_NOMAD: capital móvil 1 hex/turno, sin murallas.
  - EXTRACTIVE_ENCLAVE: recursos dobles rendimiento.
  - TACTIC_HEAVY_LINE: infantería comparte bono defensivo +1 mutuo, mueven 1 casilla/turno.
  - TACTIC_MOBILE_WAR: caballería alcance 3, sin penalización colina.
  - VICTORY_DOMINATION: conquistar capitales = objetivo prioritario.
  - VICTORY_WONDER: construir Monumento Histórico.
  - WIN_BLITZKRIEG: ganar antes del turno 15.
  - WIN_GOLD_ACCUMULATE: acumular 500 oro.
  - WIN_SURVIVAL_T50: sobrevivir hasta turno 50.
  - WIN_HEGEMONY_MAP: controlar 75% mapa.
  - INDUCED_BANKRUPTCY: 3 tropas rivales muertas por cerco → victoria.
  - PYRAMID_STAND_15T: pirámide intacta 15 turnos → victoria.

---

## 10. Victoria y derrota

Victoria (winTag) comprobada en `checkEnd`:
- **Dominación total**: conquistar capitales enemigas (antes del turno 15 si WIN_BLITZKRIEG).
- **Guerra Relámpago**: ganar antes del turno 15; si pasa turno 16 sin ganar, moral colapsa (pierdes).
- **Colapso en dominó**: capturar ciudad hace que granjas vecinas rindan solas (3 turnos).
- **Rendición por Shock**: destruir 3 tropas enemigas en un turno → rival cede 2 casillas.
- **Guerra de Desgaste**: destruir 100% cuarteles/tropas enemigas.
- **Trascendencia**: construir Monumento Histórico intacto durante 15 turnos (PYRAMID_STAND_15T).
- **Edad Dorada**: saldo positivo 30 turnos seguidos (GOLDEN_ERA_STREAK).
- **Hegemonía territorial**: controlar 75% hexágonos (WIN_HEGEMONY_MAP).
- **Supervivencia**: resistir hasta turno 50 (WIN_SURVIVAL_T50).
- **Banca Central**: acumular 500 oro (WIN_GOLD_ACCUMULATE).
- **Asfixia logística**: 70% territorio enemigo AISLADO (WIN_LOGISTIC_CHOKE).
- **Bancarrota inducida**: 3 tropas rivales muertas por hambruna en aislamiento (INDUCED_BANKRUPTCY).
- **Pax Imperialis**: tras 60% mapa, cuenta atrás 10 turnos (PAX_IMPERIALIS).
- Otros winTags por doctrina C2/C3: Gran Jubileo, Faro Continental, Bastión Inconmovible, Concordia Treaty, Extorsión Network, Gold Protectorate.

Derrota (`finish` / `deriveCause`):
- Tu civilización ha caído → Derrota.
- Todas las civilizaciones han caído → Caída.
- Blitzkrieg demasiado lento → Blitz.
- Se acabó el tiempo → Tiempo.
- Conquista total → Dominación.

`finish(g, winner, reason, cause)`: establece `g.over = {winner, reason, turn, won, elapsedMs, cause}`, guarda timeline.
---

## 11. Mecánicas especiales

- **Caminos (roads)**: multiplican movimiento y conectan rutas comerciales; fastCost 0.25.
- **Comercio**: maxRoutes terrestres 3, marítimas 3, caravanSpeed 4, caravanGold 5, blockTurns 2, neutralRoutes 2, neutralSeaRoutes 1, neutralGold 4, neutralSpeed 3.
- **Tormentas marinas**: spawnChance 0.35, max 3, minLife 3–6 turnos, minGap 2, minCoastDist 2, lethalCoastDist 2.
- **Estaciones**: primavera/verano/otoño/invierno; treeSpreadChance 0.08 × springTreeMult 2; seasons length 6.
- **Puentes (bridge)**: ingeniero cruza ríos/montañas sin camino; cost wood15+gold10; demolish ENG/SIE; terrains [2,3] (río/montaña).
- **Árboles**: talar madera (chopWood 10 / 20 enclave), treeSpreadChance 0.08, springTreeMult 2.
- **Pantanos (swamps)**: marismas sagradas agota enemigo; flota doméstica (+1 comida/estabilidad por barco costera); barcos fuera fronteras sufren atrición; ciudades en islas inmunes a sabotaje/catapultas.
- **Estepa (steppe)**: jinetes disparan a misma casilla aniquilan tropa enemiga (STEPPE_BARRAGE); fantasma de la estepa no defendible; retirada fingida (FEIGNED_RETREAT).
- **Emboscada**: atacar desde bosque ignora defensa rival (BORDER_AMBUSH); camuflaje de emboscada +2 ataque sorpresa (AMBUSH_CAMOUFLAGE).
- **Fuego de ensenada (cove blaze)**: prender fuego a puertos enemigos bloquea tesorería 1 turno.
- **Balística incendiaria**: proyectiles incendian granjas enemigas impactadas (INCENDIARY_BALLISTICS).
- **Zapadores minadores**: ignoran defensas de empalizada cruzando debajo (MINING_SAPPERS).
- **Asedio**: catapultas destruyen murallas/torres a 2 casillas (MIL_SIEGE_ENGINEERING); máquinas requieren 1 turno ensamblaje (inmóviles).
- **Troneras de muralla**: torres disparan flechas defensivas a 2 casillas (WALL_EMBRASURES).
- **Último bastión**: ciudad con guarnición absorbe primer asalto superando defensa (LAST_STAND_FORT).
- **Tumba**: pisar tumba consume; 5% chance recuperar; sin suministro → desertar.
- **Trampa invisible (caltrop snare)**: colocar trampa en casilla neutra contigua; mata primer paso (5 oro).
- **Escaramuza personalizada**: botón "Nueva Partida" genera partidas con tamaño mapa, biomas, IA rivales, condiciones.

---

## 12. Persistencia y portabilidad

- Perfil de tribu persistente: `HF.loadTribe()`, `HF.saveTribe(t)`, `HF.normalizeProfile`, `HF.validateProfile`.
- Perfil por defecto: `defaultTribe()` (local, color #3b82f6, crest c01, paths A1/A1.1/A1.1.1, B1/B1.1/B1.1.1, C1/C1.3/C1.3.1, active_rules=[]).
- Guardado: `HF.store.set('tribe_profile', profile)`.
- Serialización: `HF.deserialize(data)` / `HF.serialize(g)`.
- Multiplayer v5 online (Electron + Supabase backend) opcional; lógica central funciona en local.
---

## 13. Modularidad — Knobs para derivar un nuevo juego

Las siguientes secciones son **modulares** y pueden cambiarse sin afectar el resto:

| Knob | Dónde | Qué modificar |
|------|-------|---------------|
| Tamaño del mapa (R) | `HF.SIZES` / `makeGame(spec)` | `spec.size` (small/medium/large) |
| Bioma | `biome` param | `mapgen` probabilities |
| Tormentas | `CFG.storm` | spawnChance, max, minLife, maxLife, minGap, minCoastDist, lethalCoastDist |
| Puente ingeniero | `CFG.engineer.bridge` | cost, terrains, demolish list |
| Árboles | `CFG.chopWood`, `treeSpreadChance`, `springTreeMult` | % madera, probabilidad |
| Caballería | `CFG.combat.hillDef/mountainDef`, TACTIC_MOBILE_WAR | velocidad, penalización |
| Fusión | `CFG.unite` (fuseMax, fuseTypes) | nivel máximo, tipos fusibles |
| Reclutamiento | `CFG.recruit` (recruitRadius, recruitPerTurn, easy) | radio, frecuencia, fácil |
| Coste unidades | `UNITS[tipo].cost` | gold/food/wood |
| Mantenimiento | `UNITS[tipo].up`, `upGold` | nivel de evolución |
| Logística | `CFG.commerce`, `CFG.debt`, `CFG.ship` | rutas, caravana, intereses |
| Diplomacia | `CFG.diplomacy` | pactos, tratados, préstamos, confianza decay |
| Victoria | `g.goal`, `HF.winTag`, `win.*` | objetivos finales |
| Suministro | `CFG.supply`, `bank`, `deficit`, `loan` | aislamiento, banco, deuda |
| Estaciones | `CFG.seasons` | estaciones |
| IA | `ai` (recruitPerTurn, archerEvery, siegeEvery, ships, settlementsBase) | comportamiento IA |

---

## 14. Referencias clave (archivos del repositorio)

- `js/config.js` — parámetros globales (CFG: vista, share, security, payment, music, storm, commerce, diplomacy, etc.)
- `js/data.js` — RAW tabla id|nombre|tag; HF.DOCT; HF.PILLARS; HF.defaultTribe; HF.compileTribe; HF.validPath; HF.ROUTE; HF.doctrineInfo; HF.CATALOG.
- `js/engine.js` — core: `HF.newGame`, `HF.startTurn`, `HF.endTurn`, `HF.roundEnd`, `HF.checkEnd`, `HF.act`, `HF.build`, `HF.recruit`, `HF.supply`, `HF.provinces`, `HF.settlement`, `HF.income`, `HF.isEncircled`, `HF.canStep`, `HF.territory`, `HF.upkeepOf`, `HF.massDegrade`, `HF.kill`, `HF.raidCaravan`, `HF.undo`, `HF.recordTimeline`, `HF.dailySpec`, `HF.dailyKey`, `HF.dailyState`, `HF.dailyName`, `HF.medal`, `HF.campaign`.
- `site/js/i18n/*.js` — frases de UI.
- `resultados/01_diagnostico_arquitecto.md` — auditoría de arquitectura.
- `arquitectura.md` — ciclo de turnos, contratos principales.
- `federati_manual.html` — manual completo (levels, buildings, doctrines, victory, advanced tactics).

---

## 15. Notas finales

- El motor es **determinista**: semilla → RNG → estado reproducible. No requiere servidor para jugar localmente.
- Los "tags" son variables del motor; el sistema solo revisa si un tag está en `active_rules` para habilitar o alterar métodos de cálculo correspondientes.
- Para crear una **derivada** del juego: copia la estructura de datos (`data.js`, `config.js`, `engine.js`, `screens.js`), cambia solo los knobs en `CFG` y `UNITS`, redefine los objetivos/goals en `checkEnd`/`finish`, y adapta las UI/menús. Mantén siempre la tabla de nodos (RAW) y los tags vinculados a `HF.DOCT`.

--- 

Este documento sirve como **base de reglas** para un nuevo juego que parte de HEXFRONTIER: define el tablero, las capas, los recursos, las unidades, las doctrinas, el ciclo de turnos, la economía, la logística, el combate, la persistencia y los puntos de entrada para derivación.

*Creado a partir del análisis del repositorio Hexfrontera (engine.js, data.js, config.js, arquitectura.md, federati_manual.html, rules.md).*