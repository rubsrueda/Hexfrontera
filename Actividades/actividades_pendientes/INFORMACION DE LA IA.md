Objective
- Complete a read-only, code-grounded audit of the real repository explaining what information the AI reads each turn, which rules use it, and how much each factor influences final decisions; deliver the diagnosis in Spanish.
- Cover self, rivals, map, fog/visibility, engine/UI exposure, and weights in mapPlan(), scoring, recruitment, economy, movement, attack, defense, and v4 patterns.
Requirements
- Base every conclusion strictly on code in the files; no assumptions.
- Do not change code yet.
- Answer three points:
1. What information the AI receives/reads each turn about its own troops, cells, resources, gross/net income, upkeep; rivals’ troops, types, cells, resources, income, upkeep, infrastructure, capital, distance/position; visibility/fog filters; map and HF.aiMapProfile.
2. What rules/calculations use that data in js/ai.js and js/ai-learning.js, including mapPlan(), economyCapacity, threat, movement, attack, defense, recruitment, and v4 patterns.
3. Real weight/influence of each factor in final decisions, and which visible/state data is unused or underused.
- Deliver the diagnosis in Spanish.
Decisions
- Phase 3 uses PATTERNS_KEY='ai_patterns_v4', MODEL='seq3-map-v4', package ai_patterns_v4.json.
- mapPlan() army target acts as a floor, not a cap; expansion bias only accelerates below the territory target and does not suppress learned bias except when defending.
- The “no enemy chosen” army cap only applies when no living rivals remain; diplomatic truces must not freeze recruitment.
- Benchmark supports --sizes=small,medium,large and --mapPolicy=off for ablation.
- Audit remains read-only until the diagnosis is delivered.
Work State
Completed
- Phase 3 implementation, tuning, and validation:
- 320 small games: 55 learned vs 47 baseline, 53.9% decided, final territory +14.3%, final value +33.4%; paired value +28.85 (t=3.27), territory +6.91 (t=3.89).
- 192 small/large games: 35 vs 31, 53.0%, final territory +14.1%, final value +30.7%; paired value +43.41 (t=4.58), territory +11.30 (t=4.84), units +1.08 (t=3.05).
- No benchmark errors or internal faults.
- Phase 3 docs updated in IA_APRENDIZAJE_FASES.md; v3 references removed except historical resultados/ai_benchmark_credit.json.
- ai_patterns_v3.json and dist/ai_patterns_v3.json deleted; v4 package is 197,715 bytes and root/dist copies are byte-identical.
- sw.js bumped to federati-v228 and precaches ai_patterns_v4.json.
- ai_learning_test.js, ai_strategy_test.js, ai_benchmark_test.js: TODO OK.
- npm test: 52/61 suites OK; only the 9 preexisting failures (city_names, deficit_global, diplomacy, ranking_history, replay_caster, trade_caravan, trade_raid_ai, unit_level_badge, upkeep).
- npm run build: 79 scripts, 2 CSS, secrets OK; dist/ai_patterns_v4.json matches source.
- Audit reading completed for js/ai.js, js/ai-learning.js, js/engine.js, js/game.js:
- ai.js core sections: analyze, mapPlan, buildThreat, chooseEnemy, guard/choke, naval, scoring, macro, recruit, ships, aiPlay, aiReport.
- ai-learning.js core sections: map profile, signatures, action extraction, credit, pattern levels, persistence, training.
- engine.js core sections: state creation, supply, income/upkeep/preview, fog, start/end turn, actions.
- game.js UI visibility, tooltips, overlays, AI turn trigger.
- Remaining inspection now completed:
- config.js: AI constants, unit costs/upkeep, combat/doctrine, loan/bank, mapgen and veterancy.
- mapgen.js: capital placement, resource generation, guaranteed starting resources, connectivity passes.
- diplomacy.js: threat map, NAP/truce, loans, trade opportunity, treaty willingness.
- diplomacy_ai.js: AI NAP/truce/trade/loan behavior, war target, pre-expiration positioning.
- board.js: fog-based rendering of units and caravans.
- tools/ai-benchmark.mjs: baseline seat masking, MAP_POLICY, size/biome runs, metrics.
- tools/ai-train.mjs: replay ingestion, pattern merge/prune, v4 package output.
Active
- Produce the final Spanish diagnosis with exact file/line evidence, quantified weights, and unused/underused data.
Blocked
- (none)
Next Move
1. Write the final audit in Spanish answering the three requested points.
2. Include exact file/line references, formulas/weights for each factor, and a concrete list of data the AI never reads or reads only indirectly.
3. Do not modify code.
Relevant Files
- C:\DEV\Hexfrontera\js\ai.js: AI analysis, map plan, scoring, recruitment, movement, attack, defense, naval orchestration.
- C:\DEV\Hexfrontera\js\ai-learning.js: map profile, signatures, credit, v4 pattern lookup, training/import.
- C:\DEV\Hexfrontera\js\engine.js: game state, income/upkeep, fog, turn/AI orchestration, actions.
- C:\DEV\Hexfrontera\js\game.js: UI state exposure, visibility checks, tooltips, overlays, AI turn triggering.
- C:\DEV\Hexfrontera\js\board.js: rendering and fog-based visibility of units/caravans.
- C:\DEV\Hexfrontera\js\config.js: economy, upkeep, unit, terrain, and difficulty constants.
- C:\DEV\Hexfrontera\js\mapgen.js: map generation, terrain/resources/capitals.
- C:\DEV\Hexfrontera\js\diplomacy.js: enemy/threat/truce data used by AI.
- C:\DEV\Hexfrontera\js\diplomacy_ai.js: AI diplomacy behavior.
- C:\DEV\Hexfrontera\tools\ai-benchmark.mjs: benchmark harness, map policy masking, size/class breakdown.
- C:\DEV\Hexfrontera\tools\ai-train.mjs: Supabase trainer and v4 package output.
- C:\DEV\Hexfrontera\tester_qa\ai_learning_test.js: Phase 1–3 learning regressions.
- C:\DEV\Hexfrontera\tester_qa\ai_strategy_test.js: strategic/map-awareness regressions.
- C:\DEV\Hexfrontera\IA_APRENDIZAJE_FASES.md: roadmap and Phase 3 evidence.
- C:\DEV\Hexfrontera\ai_patterns_v4.json: trained v4 package used by runtime/benchmark.
Important Context
- Workspace is not a git repo; all changes are uncommitted.
- HF.aiPlay(g, me) at ai.js:2507 sets g.cur, resets _recentActions/_recentActionsAbs, runs diplomacy, analyze, bank, unit play, macro, guard rebuild, recruit, second unit play, bridges, ships, diplomatic pre-expiration positioning.
- engine.js HF.endTurn at line 2894 runs AI for seats 1..n with aiPlay(g, i); startTurn at line 1291 updates threat maps and settle() before aiPlay.
- HF.updateFog(g, seat) at engine.js:2569 uses g.mySeat by default; HF.visible(g, i) at line 2589 is true only for fogMap[i] === 2 or fog === 'NONE'.
- engine.js sets aiNoFog: (o.difficulty === 'hard' || o.difficulty === 'brutal') at line 80; no AI decision logic uses it. js/ai.js only mentions it in HF.aiReport() at line 2582 as a label (vision: g.aiNoFog ? 'full' : 'normal').
- No fogMap or HF.visible references exist in js/ai.js; the AI reads full g.cells regardless of fog. Fog is computed for the human/local seat and consumed mainly by UI/board rendering in game.js/board.js.
- analyze() at ai.js:648 reads: landComponents, distField, waterDistFromCoast, own-coast distance, buildThreat, all units/ships/settlements/cities, ownedLand, safePreview/income, resource stocks, unit power by faction, storms, tree values, frontier, threatened/exposed cities, enemy selection, stance, map profile/plan, raids, siege/war target, bastions, contact/choke, land-blocked state, naval plan, and guard map.
- safePreview() at ai.js:109 returns HF.preview (inc, upkeep, upkeepGold, loan, netFood, netGold); AI uses net.netFood, net.netGold, and gross ctx.income.food/gold/wood, but not the upkeep/upkeepGold/loan fields directly.
- chooseEnemy() at ai.js:470 scores rivals with 40 - power*0.55 - minDist*3.2 + cities*14 + towns*4 + dipThreat*0.15, plus preferred target +18, no-city -10, territory<3 +12. It does not read rival resources, income, upkeep, buildings other than city/town/bastion counts, tech tags, or capital infrastructure.
- mapPlan() at ai.js:600:
- income = max(0, food) + max(0, gold).
- landPerFaction = max(1, land/factions).
- landCapacity = 4 + sqrt(landPerFaction)*0.75.
- economyCapacity = 4 + income/9.
- blend = clamp(0.72 - max(0,turn-10)*0.009, 0.45, 0.72).
- phase = 0.85 turns ≤10, 1.0 ≤30, 1.12 later.
- richness = [0.86,0.94,1.04,1.14][richBucket].
- water = [1.0,0.96,0.84][waterBucket].
- threat = 2 defend, 1 threatened, 0.
- army = round((landCapacity*blend + economyCapacity*(1-blend))*phase*richness*water) + threat, clamped 4..30; capped to 4 + floor(turn/5) only when no living rivals.
- territory share 0.40 early / 0.56 mid / 0.70 late; territory = max(4, round(landPerFaction*share*(0.94+richBucket*0.03))).
- expand: +0.02 if waterBucket>=2; if ownedLand/territory < 0.95, add (0.95-ratio)*0.22; -0.04 if defend/threatened; clamp 0.96..1.14.
- buildThreat() at ai.js:359 projects each rival unit’s movement/attack/shoot range into danger, dangerNow, elite, shoot, attackers, navalDanger; uses unit stats, canStep, terrain, wall embrasures.
- scoreMove() at ai.js:1359: distance gradient (fromDf-toDf)*6; -3 if no progress; own +3, neutral (6+3 if resource)*expandBias, enemy -8; cover; safety; exits -34/-9; friends +2 each up to 6; guard +guard; leaving key fort -min(50,guard*3); own settlement without threat -18; weak ranged/ENG -8 near front; SIE toward siege target *9; retreat +75 and distance *4; naval load/staging/coast; stranded +25; raid goal *7 and +50; offensive convergence to warTarget *3.2; final learned bias 'move'.
- scoreAttack() at ai.js:1456: neutral empty base 14 + res8 + pueblo22 + arbol4 + colina3 + trigo3 + early4 - ARC5 + adjacency4, multiplied by expandBias, plus safety 0.8; returns before learned bias. Non-neutral base 10 + unit 16+tier*7; city +100, bastion +34, pueblo +30, camp +12; resource +4; supplied +6; enemy +6; lastStand -18; fort-leave penalties; cut *1.8; raid goal +45; warTarget +20; exposure -12 or -(55+5*dng); final learned bias 'atk'.
- scoreShoot() ai.js:1523, scoreSiege() 1540, scoreChop() 1554, scoreBoard() 1570, scoreFuse() 1580, holdScore() 1609; evalOption() 1622 assigns trap 7, takeover 95, wonder 130, pack_camp 5, fire 22 on enemy tree else 4, raid 30+min(120,loot)*1.4.
- actUnit() at ai.js:1648 evaluates all HF.options, prefers shoot/siege if positive, compares against holdScore, and returns to a guarded bastion/city after an attack when movement remains.
- macro() at ai.js:1918: max 1 build/turn (2 if wood>110 and food>55; easy 1; navy 1), reserves food-12/wood-6/gold-6 (60/60 for navy), choke bastion priority, naval port settlement, urgent-defense bastion, frontier pueblo from turn 7, roads, direct city with turn>=7 and >100 each or 70 with build bias, requires netFood>0 && netGold>0.
- manageBank() at ai.js:2091: capital city only; buys food on negative net, emergency food, granary <18, wood <18; emergency loan if food<=0 and netFood<0 and loanBias>0.9.
- recruit() at ai.js:2200: maxNew easy 1 else HF.CFG.ai.recruitPerTurn; navy 1; netFood<0 ->1; netFood<-8 or netGold<-8 ->1; food<10 ->0; food<28 and netFood<4 ->1; deficit and not threatened ->0; sustainable=floor((inc.food+inc.gold)/6)+5; armyTarget=max(sustainable, ctx.armyTarget); over-target 6 ->0, 2 ->1; recruitBias>1 adds one capped at 4; over-target 8 ->0, 4 ->1. Candidate province score: BAR uses water/naval distance and navalDanger; land -df*1.6, guard +10, danger≥3 -16, danger*1.5, frontier +3, defend city +8; SIE +6 if enemy cities; ARC +2; learned recruit bias.
- ai-learning.js constants: PATTERNS_KEY='ai_patterns_v4' (line 37), MODEL='seq3-map-v4' (38), MAX_PATTERNS=24000 (41), MIN_SAMPLES=4 (39); credit horizon 4, outcome 0.10, blend 0.75, immediate 0.55, future 0.45 (lines 44–48).
- mapBase (ai-learning.js:226) classifies map by sizeBucket (R≤10/≤16/>16), waterBucket ([26,45]%), richBucket ([30,36,42]%), wheat/gold/wood density buckets, capBucket ([0.9,1.12,1.3]), connBucket ([0.45,0.75,0.92]), faction bucket, and tag MAP:size|rich|wheat|gold|wood|water|cap|conn|faction.
- mapProfile (ai-learning.js:267) caches by seat, fixes capitals on first call, computes capDist, connectivity (reachable land excluding sea/mountain), and nearWheat/Gold/Wood within 3; mapPlan() only consumes land, factions, richBucket, waterBucket.
- coarseBase (ai-learning.js:360) buckets turn 1-5/6-10/11-20/21-30/31+, gold/food [20,60,120,250], wood [15,40,90,180], units [1,3,6,12], cells [4,8,16,30], towns+cities [1,2,4], bastions [1,2,3].
- metricsAll (ai-learning.js:557) value weights: cells 1.0, units 1.5, tiers 0.35, towns 2.5, cities 5.0, bastions 4.0, camps 0.6, roads 0.25, gold 0.02, food 0.025, wood 0.02, income 0.4, unsupplied -0.8, capThreat -2.0, deficit -1.5, loan debt small. relativeValue = own - 0.5 * average living rivals.
- effectiveRate (ai-learning.js:660): Laplace win rate (wins+1)/(total+2) if total≥min; credit average mapped clamp01((avg+1)/2); blend max(0.75, n/(n+4)); credit-only fallback.
- Pattern levels and weights in getBias (ai-learning.js:947): full+history+concrete 1.00/min3; coarse+history+abstract 0.92/min4; coarse+abstract 0.75/min6; phase+abstract 0.58/min8; map+abstract 0.46/min10; coarseBase+abstract 0.34/min8; phaseBase+abstract 0.24/min12; GLOBAL+abstract 0.15/min20.
- actionRate (ai-learning.js:1035) aggregated tiers: coarse 1.00/min4, phase 0.70/min8, map 0.55/min10, coarseBase 0.40/min8, phaseBase 0.28/min12, GLOBAL 0.16/min20.
- rateToBias (ai-learning.js:654): ≤0.5 -> 0.6 + rate*0.8; >0.5 -> 1.0 + (rate-0.5)*1.6; range 0.6..1.8.
- v4 package stats: 1,248 patterns, 264 map patterns, 8 concrete history sequences, 318 coarse aggregates, 544 phase aggregates, 114 global aggregates, 10,318 credit samples, 5,795 wins / 4,523 losses, 56 games, 33 map prefixes, 2,801 actions.
- v4 eligibility: only 8 history patterns; of aggregates, 135/318 coarse, 131/544 phase, 70/264 map, 32/114 global pass their minimum sample thresholds.
- AI does not read rival g.f[*].gold/food/wood, f.economy, enemy upkeep, or enemy income; only military unit power, settlement counts, distance, diplomacy threat, and tags for specific combat/defense rules.
- AI does not use fog/visibility in decisions; game.js UI does (describe, renderInfo, overlays, events, caravans) but line 216’s visibility guard is an empty no-op.
- AI barely uses traps, fire, burn, tombs, caravans, trade routes, wonder state, c.iso, or detailed f.economy breakdowns; some appear only as action scores (trap, fire, wonder, takeover) rather than as strategic inputs.
- diplomacy.js updateThreatMap (1462): threat += pair.len*2 + pair.units.get(other)*5; NAP -30 and secured flank; recent betrayal +40; clamped 0..100.
- diplomacy.js evaluateLoanNeed (1522) uses f.economy.net.gold, f.gold, creditScore, active loans; evaluateTradeOpportunity (1548) uses f.economy.net and partner economy.net.
- diplomacy_ai.js aiDiplomacyPhase (131) uses military power, strongest threat, war target, NAP/truce willingness, trade opportunity, loans; positionForAttack (315) moves idle units toward enemy border.
- Supabase project wwafeitljlxnlvmjtwsjz; trainer env path G:\Otros ordenadores\Computadora GMP Sistemas\D\PROYECTOS\Nexo\.env.local.
- Do not train on game_replays/game_saves; use hf_map_scores.replay_code and finished hf_online_matches.
- Building IDs: ARBOL=1, CAMINO=2, CAMPAMENTO=3, PUEBLO=4, CIUDAD=5, BASTION=6.
+23 thoughts, 51 reads, 26 tools
Diagnóstico de la IA de Hexfrontera
Alcance. Auditoría de solo lectura sobre el repositorio real. No he modificado ningún archivo. Las referencias js/ai.js:600 significan archivo y línea.
Fuentes principales: js/ai.js, js/ai-learning.js, js/engine.js, js/game.js, js/board.js, js/config.js, js/mapgen.js, js/diplomacy.js, js/diplomacy_ai.js, tools/ai-benchmark.mjs, tools/ai-train.mjs y ai_patterns_v4.json.
0. Resumen ejecutivo
1. La IA ve todo el tablero. analyze() recorre g.cells completo y no hay una sola referencia a fogMap, HF.visible, g.fog ni a decisiones basadas en g.aiNoFog dentro de js/ai.js. aiNoFog solo se usa como etiqueta en aiReport() (js/ai.js:2582). La niebla es un mecanismo de UI (js/game.js, js/board.js), no un filtro para la IA.
2. La información propia es buena, pero la economía se lee de forma parcial. La IA conoce unidades, celdas, asentamientos, ingresos brutos y netos, stocks y préstamos. Sin embargo, upkeep, upkeepGold y loan no se leen directamente: solo a través de netFood/netGold. Además, mapPlan() y sustainable usan ingreso bruto, no neto.
3. La información rival es militar y posicional, no económica. El núcleo de ai.js lee unidades, tipos, tiers, celdas, ciudades/pueblos/bastiones, distancia y amenaza diplomática. No lee tesoro, ingresos, upkeep, edificios detallados, capital ni tecnología rival, salvo PIKE_WALL y WALL_EMBRASURES. Solo la capa diplomática (diplomacy_ai.js + diplomacy.js) lee economy.net y gold para comercio y préstamos.
4. El motor decisorio son reglas y constantes, no el aprendizaje. mapPlan() calcula objetivos macro; buildThreat() proyecta amenazas; chooseEnemy() elige rival; scoreMove/Attack/Shoot/Siege/Chop/... puntúan acciones; actUnit() compara con holdScore(); macro(), recruit() y manageBank() gestionan la economía. El aprendizaje v4 multiplica puntuaciones, pero con un peso típico del 0,9–1,2.
5. El plan de mapa tiene un efecto directo estrecho. armyTarget solo actúa como suelo del objetivo de reclutamiento (max(sustainable, armyTarget)), no ordena reclutar. expandBias solo se aplica a tierra neutral en scoreMove() y a ataques contra casillas neutrales vacías en scoreAttack(); está acotado a 0,96–1,14. territoryTarget se calcula pero no se lee en ninguna decisión posterior.
6. El aprendizaje v4 es más fino de lo que su nombre sugiere. Solo 8 patrones de historial concreto pasan los mínimos; la mayor parte del peso es agregado por estado/fase/mapa. Las firmas no ven ingresos ni upkeep: factionSig() lee f.income (js/ai-learning.js:140), pero f.income no se asigna en js/; solo existe f.economy.income. metricsAll() premia ingreso bruto, no neto.
7. Hay sesgos de aprendizaje unilaterales o inertes. getRecruitBias() solo actúa si es > 1; un sesgo negativo no reduce nada. getBuildBias() solo actúa si es > 1; el sesgo de ciudad es inerte por la condición richCity > 100. Las acciones fijas (wonder 130, takeover 95, raid hasta 198), los barcos y las compras del banco no pasan por el sesgo aprendido.
8. Evidencia empírica: la capa Fase 3/v4 mejoró territorio final (+14,1–14,3 %) y valor final (+30,7–33,4 %) frente al baseline en los benchmarks registrados. En el paquete v4, los sesgos medios por patrón favorecen movimiento (+15 %) y construcción (+16,3 %), y penalizan ataque (−6,7 %), tala (−9,7 %), banco (−8,5 %) y disparo (−10,8 %).
1. Qué información recibe y lee la IA cada turno
1.1 Cuándo se ejecuta y qué se congela
HF.endTurn() recorre las facciones IA, llama a startTurn() y después a aiPlay() (js/engine.js:2894-2923). startTurn() actualiza suministro, pagos de préstamos, interdicción de rutas, mapa de amenazas, movimiento/ataque y XP; además llama a settle() (js/engine.js:1291-1355). Después, aiPlay() hace, en este orden:
 1. Diplomacia (HF.aiDiplomacy).
 2. analyze() → construye ctx.
 3. manageBank().
 4. playUnits().
 5. macro().
 6. recruit().
 7. Segundo playUnits().
 8. engineerBridges().
 9. playShips().
10. Posicionamiento diplomático previo a expiración de PNA.
(js/ai.js:2507-2531)
Importante: analyze() es una foto del estado al inicio del turno. playUnits() vuelve a recorrer las unidades vivas, pero sigue usando ctx.df, ctx.threat, ctx.guard, ctx.frontier, ctx.enemyUnits, etc. Si una unidad captura una ciudad o mata una unidad, esas estructuras no se recalculan. playShips() sí vuelve a escanear posiciones (js/ai.js:2366-2369). Por tanto, las decisiones dentro del turno pueden apoyarse en amenazas y guarniciones ya obsoletas.
1.2 Tabla de datos leídos
Dato	¿Lo lee el núcleo ai.js?	Dónde / uso
Stock total propio (f.gold/food/wood)	Sí	js/ai.js:699-701, 1921, 2076, 2214
Stock por provincia (f.stock[comp])	Sí, sobre todo capital y candidatas	stockOf() js/ai.js:118-120; banco 2094; build 1750
Ingreso bruto (inc.food/gold/wood)	Sí	safePreview() 109-116; mapPlan() 603-604; scarceRes 698-702; sustainable 2219
Upkeep (upkeep, upkeepGold)	Solo indirecto	HF.preview() js/engine.js:764-767; la IA solo lee netFood/netGold
Préstamo (loan, f.loan)	Indirecto / flag	netGold; manageBank() js/ai.js:2128; firma de aprendizaje L js/ai-learning.js:179
Déficit (f.deficit)	Sí	recruit() js/ai.js:2216; firma js/ai-learning.js:391
Unidades propias	Sí, todas	analyze() 682-685; scoring; naval
Tipo y tier propios	Sí	unitPower() 458-468; buildThreat() 359-439
u.vet, u.xp, u.supply propios	No	Sin referencias en js/ai.js
u.cargo propio	Sí, sobre todo naval	983, 1293, 2397-2406
u.mv / u.at propios	Parcial	mv en 1494, 1691; at solo ingeniero 1703
Asentamientos, ciudades y bastiones propios	Sí	674-690, 846-848
Capital propia	Sí	730-739; banco, guardia, contacto
Tags propios	Sí, unos pocos	263, 273, 284, 2189-2190
f.diplomacy.threatMap / preferredTargets	Sí	472, 495
Unidades rivales	Sí, todas	682-685; buildThreat()
Tipo y tier rivales	Sí	unitPower(), buildThreat()
u.vet/xp/cargo/supply rivales	No	Sin referencias
Territorio rival	Sí	478-494, 886-891
Ciudades/pueblos/bastiones rivales	Sí, como conteo	481-482, 686-688
Capital rival	No como objetivo	c.cap solo se usa en mapProfile() y para la capital propia
Recursos/ingresos/upkeep rivales	No en ai.js; sí en diplomacia	js/diplomacy.js:1522-1582
Edificios rivales detallados	No	Solo tipos ciudad/pueblo/bastión/campamento
Tags rivales	Muy pocos	PIKE_WALL 332; WALL_EMBRASURES 431
Terreno, recurso, edificio, dueño, suministro, componente	Sí	analyze() y scoring
HF.aiMapProfile	Sí	js/ai.js:804-811; mapPlan()
Niebla (fogMap, HF.visible, g.fog)	No	Cero referencias en js/ai.js
Tormentas	Sí, naval	742-752; 2359-2360
Caravanas / rutas comerciales	No	Cero referencias en js/ai.js
Tumbas, trampas, fuego, maravilla	Solo como opciones	evalOption() 1638-1642
g.goal / g.mode	No	Sin referencias en js/ai.js
Dificultad	Solo easy	1930, 2205
g.aiNoFog	Solo etiqueta de reporte	2582
1.3 Su propia facción
analyze() calcula primero componentes de tierra, campo de distancia, distancia al agua, distancia a la costa y amenaza (js/ai.js:648-672). Luego recorre todas las celdas y clasifica:
- myComps, myUnits, myShips, mySettles, myCities.
- enemyUnits, enemyShips, enemySettles, enemyCities.
- ownedLand.
- myPower y powerByFaction.
(js/ai.js:674-721)
Después lee:
- Ingreso bruto y neto con safePreview(g, f, null) (js/ai.js:693). HF.preview() devuelve inc, upkeep, upkeepGold, loan, netFood y netGold (js/engine.js:764-767). La IA guarda todo en ctx.net y ctx.income, pero solo consume netFood, netGold y income.food/gold/wood.
- Recurso escaso combinando stock y 4 turnos de ingreso (js/ai.js:696-705).
- Capital propia: ciudad amurallada de mayor rango; si no, el mejor asentamiento (730-739).
- Tormentas y su siguiente posición (742-753).
- Árboles propios y su valor de tala (755-763).
- Frontera terrestre (765-773).
- Asentamientos amenazados: enemigo a ≤5, dangerNow>0 o shoot>0 (777-790).
- Contacto: unidad enemiga a ≤6 de la capital o de las primeras 6 unidades propias, o pisando frontera (854-879).
- Bloqueo terrestre por bastión/ciudad rival con defensa ≥4 y a ≤8 de unidades propias (881-893).
- Plan naval, cuellos de botella y mapa de guardia (895-897).
Ingresos. HF.income() suma terreno, producción de edificios, recursos, multador de enclave y cosecha de otoño; excluye celdas con árbol, fuego o ceniza (js/engine.js:739-762). No incluye comercio pasivo: las caravanas pagan al llegar. La IA no lee HF.resourceBreakdown() ni el desglose de doctrinas.
Upkeep. HF.preview() calcula netFood = inc.food - upkeep y netGold = inc.gold - upkeepGold - loan. La IA no lee ctx.net.upkeep, ctx.net.upkeepGold ni ctx.net.loan en ninguna decisión; solo ve el resultado neto. Tampoco calcula el upkeep marginal de la unidad que va a reclutar: recruit() usa topes globales y un sustainable aproximado, no el coste real por tipo/tier.
Unidades. La IA lee type, tier, owner, mv y cargo; también debuff en attackPowerOf(). No lee vet, xp, supply ni retreat directamente (el alcance de movimiento sí puede incorporar retreat a través de HF.unitRange). Esto hace que su modelo interno de combate ignore la veteranía.
Economía de provincia. safePreview(g, f, comp) se usa para candidatos de reclutamiento (js/ai.js:2257). stockOf(g, f, comp) se usa para banco y construcción. La IA no compara provincias por rentabilidad ni por upkeep; solo por puntuación de casilla y topes de neto.
1.4 Los rivales
El núcleo de ai.js lee de cada rival:
- Todas sus unidades: posición, tipo, tier, dueño.
- Poder militar agregado por facción (powerByFaction), calculado con unitPower() (js/ai.js:706-714).
- Territorio, ciudades, pueblos y bastiones (js/ai.js:477-484).
- Distancia mínima desde asentamientos propios a territorio rival (485-494).
- Amenaza diplomática (dipThreat) y preferredTargets (495-496).
- En buildThreat(): rango de movimiento, rango de ataque, rango de disparo, poder de ataque, terreno, muros y doctrinas concretas (js/ai.js:359-439).
- En landBlocked: defensa de bastiones/ciudades rivales (886-891).
- En siegeTarget/warTarget: ciudad o asentamiento rival más cercano a las unidades propias (819-844).
- En incursiones: topología de componentes y asentamientos rivales para calcular corte de suministro (cutInfo() 919-973).
- En naval: asentamientos costeros, defensas, componentes, distancias de agua y navalDanger.
Lo que no lee el núcleo:
- f.gold, f.food, f.wood del rival.
- f.economy.income, expenses, net, activeLoans, creditScore.
- Upkeep rival, déficit rival, préstamos rivales.
- Edificios rivales más allá de ciudad/pueblo/bastión/campamento.
- Capital rival como objetivo estratégico.
- Tecnologías/doctrinas rivales salvo PIKE_WALL y WALL_EMBRASURES.
- XP/veteranía, carga, suministro o retirada de unidades rivales.
- Rutas comerciales, caravanas o bloqueos.
La excepción es la capa diplomática. diplomacy_ai.js y diplomacy.js sí leen economía rival:
- evaluateTradeOpportunity() compara el economy.net propio con el de cada rival y busca asimetrías de recursos (js/diplomacy.js:1548-1582).
- evaluateLoanNeed() usa f.economy.net.gold, reservas, creditScore y préstamos activos propios (1522-1546).
- aiDiplomacyPhase() elige prestamista por o.gold (js/diplomacy_ai.js:236-244).
- willingness() usa confianza, amenaza, número de frentes, resp.economy.net.gold < -20, traiciones y tags (js/diplomacy.js:1427-1456).
Pero incluso ahí no se lee el upkeep rival desagregado: solo el neto agregado.
Selección de enemigo. chooseEnemy() puntúa (js/ai.js:470-502):
score = 40
      - power * 0.55
      - minDist * 3.2
      + cities * 14
      + towns * 4
      + dipThreat * 0.15
      + 18 si es preferredTarget
      - 10 si no tiene ciudades
      + 12 si tiene menos de 3 celdas
Consecuencias:
- La distancia y las ciudades mandan; el poder pesa moderado; la amenaza diplomática solo aporta 0–15 puntos.
- No hay bonus por capital, economía, debilidad económica o valor estratégico.
- El comentario de cities === 0 dice “casi eliminado: rematar”, pero el signo resta 10; con terr < 3 luego suma 12. El efecto neto es ambiguo y el comentario no coincide con el código.
- chooseEnemy() y pickWarTarget() de diplomacia usan fórmulas distintas (js/diplomacy_ai.js:87-102). La coordinación se hace vía preferredTargets, no vía un objetivo único compartido.
1.5 El mapa y HF.aiMapProfile
HF.aiMapProfile() se define en js/ai-learning.js:267-354. Se cachea por partida y asiento. Calcula:
- mapBase (js/ai-learning.js:226-263):
- R, total, land, sea, water.
- Densidades de trigo, oro y madera.
- sizeBucket: R≤10 pequeño, R≤16 mediano, R>16 grande.
- waterBucket: cortes en 26 % y 45 %.
- richBucket: cortes en 30, 36, 42 %.
- wheatBucket, goldBucket, woodBucket.
- mapProfile (267-354):
- Capital del asiento, fijada en la primera consulta.
- capDist y capDistRatio a la capital rival más cercana.
- capBucket: cortes 0,9 / 1,12 / 1,3.
- connectivity: fracción de tierra alcanzable desde la capital sin mar ni montaña.
- connBucket: cortes 0,45 / 0,75 / 0,92.
- factions y factionBucket.
- nearWheat, nearGold, nearWood a distancia ≤3 de la capital.
- tag: MAP:size|rich|wheat|gold|wood|water|cap|conn|faction.
Lo que usa mapPlan() directamente: solo mp.land, mp.factions, mp.richBucket y mp.waterBucket (js/ai.js:600-645). No usa sizeBucket, capDist, connectivity ni nearWheat/Gold/Wood. Esos datos solo entran en las firmas de aprendizaje a través de mapTag.
Problema de rigidez: mapProfile.factions es g.f.length en la primera consulta (js/ai-learning.js:336), es decir, el número total de facciones, no las vivas. mapPlan() divide el terreno por ese número aunque hayan muerto rivales. Al conquistar, el objetivo territorial no se recalcula al alza. La única excepción es el tope de ejército cuando no queda ningún rival vivo (js/ai.js:623-627).
1.6 Niebla y visibilidad
HF.updateFog(g, seat) calcula g.fogMap para el asiento local (g.mySeat por defecto). HF.visible(g, i) solo es verdadero si fogMap[i] === 2 o fog === 'NONE' (js/engine.js:2569-2589).
La IA no usa nada de esto:
- No hay fogMap, HF.visible ni g.fog en js/ai.js.
- g.aiNoFog se asigna para hard/brutal (js/engine.js:80), pero solo se lee en aiReport() como etiqueta (js/ai.js:2582).
- La niebla sí afecta a la UI:
- game.js la usa para tooltips, eventos, overlays y caravanas (js/game.js:286-345, 1655-1656).
- board.js la usa para convoyes y tormentas (js/board.js:721-735, 1010-1020).
- En game.js:216 hay un guard de visibilidad vacío: if (!HF.visible(...)) { }; no hace nada.
Resultado: la IA ve unidades, ciudades y recursos rivales aunque el jugador humano no los vea. La niebla es asimétrica y no forma parte de la toma de decisiones de la IA.
2. Qué reglas y cálculos usan esos datos
2.1 mapPlan(): objetivos macro
mapPlan() (js/ai.js:600-646) calcula:
income = max(0, food) + max(0, gold)          // bruto, no neto
landPerFaction = max(1, land / factions)
landCapacity = 4 + sqrt(landPerFaction) * 0.75
economyCapacity = 4 + income / 9
blend = clamp(0.72 - max(0, turn-10) * 0.009, 0.45, 0.72)
phase = turn <= 10 ? 0.85 : turn <= 30 ? 1.0 : 1.12
richness = [0.86, 0.94, 1.04, 1.14][richBucket]
water = [1.0, 0.96, 0.84][waterBucket]
threat = stance === 'defend' ? 2 : threatened ? 1 : 0

army = round((landCapacity * blend + economyCapacity * (1 - blend))
             * phase * richness * water) + threat
army = clamp(army, 4, 30)
if no living rivals: army = min(army, 4 + floor(turn / 5))

share = turn <= 10 ? 0.40 : turn <= 30 ? 0.56 : 0.70
territory = max(4, round(landPerFaction * share
             * (0.94 + richBucket * 0.03)))

expand = 1
if waterBucket >= 2: expand += 0.02
ratio = ownedLand / max(1, territory)
if ratio < 0.95: expand += (0.95 - ratio) * 0.22
if stance === 'defend' || threatened: expand -= 0.04
expand = clamp(expand, 0.96, 1.14)
Cómo se usa realmente:
- ctx.armyTarget = plan.army (js/ai.js:808).
- En recruit(): armyTarget = max(sustainable, ctx.armyTarget) (2225). Es un suelo, no un techo. Si la economía sostiene más, manda sustainable; si el mapa es grande/rico, el objetivo sube y evita que el ejército se recorte por “sobre objetivo”. No fuerza reclutamiento: los topes de comida, neto, déficit y maxNew siguen mandando.
- ctx.expandBias = plan.expand (810).
- Solo se usa en:
- scoreMove() al entrar en tierra neutral: (6 + (res ? 3 : 0)) * expandBias (1366).
- scoreAttack() al atacar una casilla neutral vacía: s *= expandBias (1475).
- ctx.territoryTarget = plan.territory (809) no se lee después. El objetivo territorial solo influye dentro de mapPlan() para calcular expand vía ownedLand / territory.
Efecto práctico: mapPlan() no es una política territorial completa. Es un ajuste de techo de ejército y un pequeño sesgo hacia tierra neutral. No cambia ataques contra enemigos, defensa, construcción ni reclutamiento por sí mismo.
Órdenes de magnitud: en un mapa pequeño con 60 celdas de tierra por facción e ingreso bruto 20, el objetivo de ejército ronda 7–9; en uno grande con 200 celdas e ingreso 40, ronda 12–15. El clamp 4–30 y el +2 de defensa pueden moverlo unos pocos puntos. El efecto se acumula a lo largo de la partida, sobre todo cuando el ejército está por encima de sustainable pero por debajo del objetivo del mapa: ahí puede convertir un turno de 1 recluta en 3.
2.2 buildThreat(): amenaza proyectada
buildThreat() (js/ai.js:359-439) recorre cada unidad rival y calcula:
- move = HF.unitRange(g, eu, c).
- ar = attackRangeOf(g, eu).
- sr = shootRangeOf(g, eu, c).
- base = attackPowerOf(g, eu, null, ei).
- eliteAtk = eu.tier >= maxFuse(...).
Luego hace BFS de las casillas alcanzables como origen del golpe, respetando canStep, sin atravesar unidades rivales y sin mar para unidades terrestres. Para cada origen:
- danger[t]: mayor ataque cuerpo a cuerpo/asedio que alcanza t.
- dangerNow[t]: ataque que alcanza t sin moverse.
- elite[t]: alguna amenaza es de nivel máximo.
- shoot[t]: disparos que degradan la defensa; suma doble si el origen es la posición actual.
- attackers[t]: número de unidades rivales que pueden golpear t.
- navalDanger[t]: mayor ataque de barco rival.
Además, un bastión enemigo con WALL_EMBRASURES añade shoot a distancia 2 (430-437).
Uso real:
- safetyPenalty() usa dangerNow, danger, elite y shoot (js/ai.js:1342-1356).
- holdScore() usa dangerNow y elite (1613).
- scoreAttack() usa danger y elite en la exposición (1512-1516).
- buildGuardMap() usa distancia a unidades enemigas y enemyShips, no attackers.
- recruit() usa danger y navalDanger para puntuar provincias (2275-2276).
- planRaids/naval usan danger, elite y navalDanger.
Limitaciones:
- attackers se calcula pero no lo consume ninguna regla. La amenaza es el máximo ataque, no la suma de ataques. Cinco N1 pueden parecer una sola N1 para safetyPenalty(); el conteo de enemigos solo aparece en buildGuardMap() como foes.
- unitBaseDef() y attackPowerOf() no incluyen u.vet, así que subestiman a unidades veteranas.
- attackPowerOf() aproxima la carga de caballería con target.t === LLANO, no con el flag real de carga del motor; tampoco modela AMBUSH_CAMOUFLAGE.
- cellDefense() no considera c.br (puente) para anular la ventaja de terreno, ni u.vet.def. El motor sí lo hace (js/engine.js:1377-1416, 1489-1510).
2.3 chooseEnemy(): elección de rival
Fórmula exacta en js/ai.js:495:
score = 40 - power*0.55 - minDist*3.2 + cities*14 + towns*4 + dipThreat*0.15
Ajustes:
- preferredTargets +18 (496).
- Sin ciudades −10 (497).
- Territorio <3 +12 (498).
- canAttackFaction() filtra PNA/treguas (476).
Qué pesa:
- Una ciudad vale +14; un pueblo o bastión +4.
- Un hex de distancia vale −3,2.
- 10 puntos de poder valen −5,5.
- La amenaza diplomática máxima (100) solo aporta +15.
- El objetivo preferido +18 puede compensar una ciudad y bastante distancia.
Qué no pesa: economía rival, capital, upkeep, tecnología, calidad de tropas más allá del poder agregado, o valor estratégico de eliminar al rival. El resultado es un objetivo “débil y cercano con ciudades”, no necesariamente el más peligroso ni el más rentable.
2.4 Puntuación de acciones
Movimiento (scoreMove(), js/ai.js:1359-1453)
s = (fromDf - toDf) * 6
if (toDf >= fromDf) s -= 3
if (t.o === me) s += 3
else if (t.o === -1) s += (6 + (res ? 3 : 0)) * expandBias
else s -= 8

s += coverScore(t)
s += safetyPenalty(...)
if exits <= 1: s -= 34
else if exits === 2: s -= 9
s += min(6, friends * 2)
if guard[to]: s += guard[to]
if leaving key fort: s -= min(50, guard[from] * 3)
if own settlement && !threatened: s -= 18
if weak ranged/ENG at front: s -= 8
if ARC/SIE:
  if toDf < 2: s -= 18
  else if toDf <= pref+1: s += 5
if SIE && siegeTarget: s += (d0 - d1) * 9
if nowLethal: s += 75
if nowLethal || lethal(danger): s += (toDf - fromDf) * 4
if naval load cell: coast distance ±8/-3; staging *7; coast +10
if stranded: +25
if raid: +7 per hex to goal; +50 at goal
if offensive && warTarget: +3.2 per hex
s *= aiBiasFor(..., 'move')
coverScore(): ciudad 15, bastión 17, pueblo 10, campamento 2, camino 3 (1319-1327).
df es la distancia por tierra al territorio enemigo o a un pueblo neutral (distField(), 147-165). Por eso el gradiente (fromDf - toDf) * 6 es un “avanzar hacia el enemigo/pueblo neutral”: cada hex que acerca suma +6; cada hex que aleja resta −6.
Pesos típicos: el gradiente de distancia es moderado; la seguridad, la retirada, la guardia y las salidas pueden dominarlo. Un nowLethal añade +75 y la penalización de seguridad puede llegar a −90−8·now; una retirada suele ganar. Una guardia de 30 puede compensar cinco hexes de distancia. Salir de un bastión clave puede costar −50.
Ataque (scoreAttack(), js/ai.js:1456-1521)
Contra casilla neutral vacía (1462-1478):
if SIE: return -8
s = 14
  + (res ? 8 : 0)
  + (pueblo ? 22 : 0)
  + (árbol ? 4 : 0)
  + (colina ? 3 : 0)
  + (trigo ? 3 : 0)
  + (turn <= 10 ? 4 : 0)
  - (ARC ? 5 : 0)
  + (adyacente a propio ? 4 : 0)
s *= expandBias
s += safetyPenalty(..., 0.8)
return s       // sin sesgo aprendido
Contra casilla no neutral (1479-1520):
s = 10
if (t.u) s += 16 + t.u.tier * 7
if (t.b === CIUDAD) s += 100
else if (t.b === BASTION) s += 34
else if (t.b === PUEBLO) s += 30
else if (t.b === CAMPAMENTO) s += 12
if (t.res) s += 4
if (t.o >= 0 && t.sup) s += 6
if (t.u && t.o === 0) s += 2        // sesgo menor hacia el asiento 0
if (t.o === enemy) s += 6
if (lastStand) s -= 18

// guarnición:
if (guard[from] && fort):
  if friends > 0: s -= 8
  else if canReturn: s -= 4
  else: s -= min(45, guard[from] * 2)
  if canReturn: s += 6

cut = cutInfo(...).v
if (cut) s += cut * 1.8
if (raid && raid.goal === to) s += 45
if (warTarget === to) s += 20

defAfter = cellDefense(to)
if lethal(defAfter, danger[to], elite[to]):
  if (cut >= 40 || raid || s > 70) s -= 12
  else s -= (55 + 5 * danger[to])

s *= aiBiasFor(..., 'atk')
Pesos típicos:
- N1 contra ciudad enemiga con unidad: 10 + 33 + 100 + 4 + 6 + 6 = 159 antes de penalizaciones. Sigue siendo altísimo tras −12/−55 y tras el sesgo 0,93.
- N1 contra bastión: 10 + 33 + 34 + 4 + 6 + 6 = 93.
- N1 contra pueblo: 89.
- N1 contra campamento: 71.
- N1 contra unidad en campo: 59.
- Casilla neutral con pueblo, recurso, colina, trigo, fase temprana y adyacencia: 14 + 22 + 8 + 3 + 3 + 4 + 4 = 58; ×1,14 = 66.
La ciudad es el objetivo dominante. El cut * 1.8 puede ser enorme si el corte vale 40–100; por eso el código permite sacrificar la unidad si cut >= 40, hay raid o s > 70.
Disparo (scoreShoot(), js/ai.js:1523-1538)
s = 16 + (t.u ? t.u.tier * 5 : 0)
if (t.o === enemy) s += 6
if (t.b === CIUDAD || t.b === BASTION) s += 12
if (t.u && t.u.type === 'SIE') s += 8
if (t.u && t.u.tier >= 3) s += 6
if (guard[from] || cover >= 10) s += 8
if (u.type === 'ARC') s += 4
s *= aiBiasFor(..., 'shoot')
Típico: 21–31 base, hasta ~75 con bonuses. No hay penalización de seguridad: dispara desde donde está.
Asedio (scoreSiege(), js/ai.js:1540-1552)
s = 30
if CIUDAD: +55
else if BASTION: +35
else if PUEBLO: +28
if (guard[from] || cover >= 10) +8
s *= aiBiasFor(..., 'siege')
Típico: 58–93. Es una de las acciones más altas; el Asedio va a la ciudad.
Tala (scoreChop(), js/ai.js:1554-1568)
s = 5
if leaving key fort: -25
if (t.res) +18
if (trees[to]) +7 * trees[to]
if wood < 20: +14
else if wood < 45: +6
else if wood > 120: -6
if naval load cell: -12
s += safetyPenalty(..., 0.8)
s *= aiBiasFor(..., 'chop')
Típico: 24–58, salvo que la seguridad o la guarnición lo hundan.
Embarque (scoreBoard(), js/ai.js:1570-1578)
if no naval: 2
if already on target component: -5
if stranded: 130
if load cell: 80
if needTransport: 25
else: 2
Sin sesgo aprendido.
Fusión (scoreFuse(), js/ai.js:1580-1607)
if near siege city && same type:
  fused = min(maxFuse, u.tier + t.u.tier)
  atk = fused >= pretorianTier ? pretorianAtk : fused
  if atk > defensa ciudad: 32
  else: 16
if !pressed: -5
if not settlement: -5
if pressed: 12 * aiBiasFor(..., 'fuse')
La fusión está pensada para superar la defensa de una ciudad, no como estrategia general.
Mantener posición (holdScore(), js/ai.js:1609-1620)
s = 0
if lethal(dangerNow): -25
if guard[ci]: +min(24, guard[ci])
if settlement && (defend || guard): +5
if guard && fort: +8
if ARC/SIE: +3
if trees[ci]: -8
Típico: 0–32; negativo si hay amenaza letal inmediata.
Opciones fijas (evalOption(), js/ai.js:1622-1646)
Acción	Puntuación
trap	7
takeover	95
wonder	130
pack_camp	5
fire	22 si árbol enemigo, si no 4
raid	30 + min(120, loot) * 1.4 → hasta 198
Estas puntuaciones no pasan por el sesgo aprendido. Si la opción está disponible, puede ganar a casi cualquier ataque que no sea una ciudad.
actUnit() y playUnits()
actUnit() (1648-1696):
- Evalúa todas las opciones de HF.options, incluidas alternativas.
- Si hay disparo/asedio positivo y la casilla actual no es letal, fuerza esa acción: el arquero/asedio no se reposiciona.
- Si no, compara la mejor acción con holdScore().
- Solo actúa si best.score > hold y no se cumple best.score <= 0 && hold >= 0.
- Tras atacar desde un bastión/ciudad con guarnición, si queda movimiento y el ataque fue adyacente, vuelve al bastión (1687-1694).
playUnits() (1713-1738) ordena por tipo: SIE, ARC, CAB, INF, ENG; da varias pasadas (MAX_ROUNDS); los barcos no se juegan aquí.
Consecuencia: el umbral holdScore es una parte real del peso. Una acción de +6 puede no ejecutarse si la guarnición vale 10; un disparo de 21 sí. La retirada de +75 suele superar cualquier guarnición.
2.5 Reclutamiento (recruit(), js/ai.js:2200-2292)
maxNew = easy ? 1 : CFG.ai.recruitPerTurn (3)

if navyNeed: maxNew = 1
if netFood < 0: maxNew = min(maxNew, 1)
if netFood < -8 || netGold < -8: maxNew = min(maxNew, 1)
if food < 10: maxNew = 0
else if food < 28 && netFood < 4: maxNew = min(maxNew, 1)
if deficit && !threatened: maxNew = 0

sustainable = floor((inc.food + inc.gold) / 6) + 5
armyTarget = max(sustainable, ctx.armyTarget)
overTarget = myUnits - armyTarget

if overTarget >= 6: maxNew = 0
else if overTarget >= 2: maxNew = min(maxNew, 1)

if recruitBias > 1 && maxNew < 4: maxNew = min(maxNew + 1, 4)
if overTarget >= 8: maxNew = 0
else if overTarget >= 4: maxNew = 1
Puntuación de provincia candidata:
- Barco: 24 - (wd >= BIG ? 12 : wd) * 1.2; +4 si hay targetComp; −3·navalDanger.
- Tierra: -df * 1.6; +10 si guard; −16 si danger >= 3; −1.5·danger; +3 si frontera; +8 si defensa y ciudad propia.
- Asedio: +6 si hay ciudades enemigas.
- Arquero: +2.
- Sesgo aprendido por tipo/casilla (2285).
Composición (wantedTypes(), 2156-2197): se basa en contar unidades propias por tipo y en reglas:
- En defensa: SIE si hay ciudad objetivo y no hay; ARC hasta la mitad de INF si hay contacto/amenaza; INF; BAR si hay barcos enemigos.
- En ataque: SIE; ARC hasta 1/3 de INF +1; CAB si doctrina móvil/nómada y hay excedente; ENG si no hay y hay frontera/doctrina; BAR si hace falta transporte; INF.
Lo que no hace: no mira la composición del ejército rival, no calcula el upkeep marginal de la unidad que va a reclutar y no usa un sesgo negativo para reclutar menos. El recruitBias > 1 puede saltarse el tope de food < 10 o el de déficit, porque se aplica después; el motor todavía puede rechazar la unidad por coste, pero la IA lo intenta. Es un sesgo unilateral.
2.6 Construcción y banca
macro() (js/ai.js:1918-2086):
- Máximo 1 construcción/turno; 2 si wood > 110 && food > 55; 1 en easy; 1 si necesidad naval.
- Reservas: comida −12, madera −6, oro −6; con necesidad naval, 60/60.
- Prioridad:
1. Bastión en cuello de botella (chokeActive && chokeReady), con bonus +40.
2. Puerto naval si falta flota.
3. Bastión de defensa urgente si stance === defend o threatened.
4. Pueblo de producción en frontera desde turno 7.
5. Calzadas.
6. Ciudad directa desde turno 7 si hay >100 de cada recurso y netos positivos.
- No construye campamentos pagados: los crea HF.supply automáticamente en componentes aisladas.
Sesgo aprendido de construcción: solo se usa si buildBias > 1:
- Bastión: umbral 10 → 8.
- Pueblo: 12 → 10.
- Camino: permite hasta maxBuilds + 1 (máx. 3).
- Ciudad: cityWealth 100 → 70, pero es inerte: richCity exige antes >100 en los tres recursos (2076), así que el bloque interior nunca se ejecuta con 70–100. El sesgo de ciudad no cambia nada.
- ARBOL y CAMPAMENTO se pueden aprender, pero getBuildBias() nunca se llama con esos tipos.
manageBank() (2091-2134):
- Solo opera en la capital si es ciudad.
- Compra comida si netFood < 0: necesidad min(40, ceil(-netFood*2)+5), tipos de cambio máximos 6 o 4,2.
- Compra comida de emergencia si stock ≤0.
- Colchón de granero si comida <18 y oro >45.
- Compra madera si madera <18 y oro >55.
- Préstamo de emergencia si no hay préstamo, comida ≤0, netFood < 0 y loanBias > 0.9.
- No compra en otras provincias ni compara rentabilidad futura; no usa sesgo aprendido para las compras, solo para el préstamo.
2.7 Defensa
La defensa se compone de:
- buildThreat(): amenaza proyectada.
- buildGuardMap() (js/ai.js:504-533): solo considera asentamientos propios a ≤6 de un enemigo, o fortalezas críticas en cuello/frontera. Valor:
- Sin unidad: +14 ciudad, +10 bastión, +6 otros.
- Ciudad +6; capital +5; crítico +16; proximidad +2·(5−near); enemigos +3·foes (máx. 9); barcos enemigos a ≤5 +4.
- Tope 30 si está vacío, 12 si ya hay unidad.
- holdScore(): +guardia hasta 24, +8 en fortaleza con guardia, −25 si letal inmediato.
- safetyPenalty(): −90−8·now si letal ahora; −22−3·dng si letal a un movimiento; −max(0,dng−def)·2 si no; −min(18, shoot·3).
- scoreMove(): guardia +, salir de fortaleza −min(50, guard·3), retirada +75.
- stance: myPower < targetPower * 0.8 → defend; si no, attack (js/ai.js:792-800).
- threatened: asentamiento a ≤5 de enemigo, dangerNow > 0 o shoot > 0 (777-790).
Limitaciones: exposedCities se calcula pero no se usa; la defensa de asentamientos profundos no existe si el enemigo está a >6 y no es crítico; attackers no se usa; la defensa no lee economía ni refuerzos disponibles más allá de la guardia.
2.8 Naval
navalPlan() (js/ai.js:1053-1260) usa:
- Componentes de tierra, distancias de agua y costa.
- Asentamientos costeros enemigos, defensa, cutInfo, danger, landBlocked.
- shipsWanted, needTransport, stranded, flank, raidCell, targetHasSettle.
Puntuaciones:
- Playa: cellTargetValue + 12 si unidad enemiga + cut*2 − def*14 − danger*2.5 − waterDist*2; −25 si flank y casilla propia; −6 si ya hay tropa.
- scoreBoard(): 130 si stranded, 80 si load cell, 25 si needTransport, −5 si ya está en el componente objetivo.
- shipNavScore(): distancia *12 o *10; +40 si hay playa y antes no; +14 si hay playa; −14 si no; tormenta −90 / −30; costa −10/+4; navalDanger * 3.
No hay sesgo aprendido en la navegación ni en el desembarco. La tormenta solo se lee para barcos; las unidades terrestres no consultan ctx.storm.
2.9 Diplomacia
aiDiplomacyPhase() (js/diplomacy_ai.js:131-284):
- Actualiza el mapa de amenazas.
- Calcula poder militar propio y máximo rival; losing = myPower < maxEnemyPower * 0.7.
- pickWarTarget(): 40 − power*0.5 − dist*2 + cities*12 + (terr<5 ? 8 : 0) + preferred*15 (87-102).
- PNA con el flanco peligroso: amenaza ≥35, o ≥20 si va perdiendo; willingness ≥42; 70 % de probabilidad.
- PNA con vecino fiable: 30 % de probabilidad.
- Tregua si va perdiendo, amenaza ≥55 y willingness ≥30.
- Comercio si evaluateTradeOpportunity().value > 25, partner no PNA, willingness ≥38; cantidades limitadas por maxValuePerRoute.
- Préstamo si evaluateLoanNeed(): netGold < -30 o reservas <15; cantidad 40–150; tipo máximo según creditScore; prestamista el rival más rico no hostil.
- Renovación de PNA y posicionamiento previo a expiración (289-345): si expira en ≤3 turnos y amenaza ≥55, mueve hasta 3 unidades ociosas hacia la frontera.
updateThreatMap() (js/diplomacy.js:1462-1486):
threat = pair.len * 2 + pair.units.get(other) * 5
if NAP: threat -= 30
if betrayal reciente (<10 turnos): threat += 40
threat = clamp(threat, 0, 100)
willingness() (1427-1456): confianza −50 +45 − amenaza*0.35 + bonus por frentes (1/2/3 → +5/+15/+25) +10 si economy.net.gold < -20 −30 si traición reciente + tags (CONCORDIA_TREATY +20, PAX_IMPERIALIS +15, TRIBUTE_RIDERS +10, TERROR_DOCTRINE −20, BOOTY_ECONOMY −15) +10 si tregua.
La diplomacia puede vetar guerras (PNA/tregua) y cambiar preferredTargets, además de inyectar oro con préstamos. Es una influencia real, aunque separada del núcleo táctico.
2.10 Aprendizaje v4 (js/ai-learning.js)
Constantes:
- PATTERNS_KEY = 'ai_patterns_v4' (37).
- MODEL = 'seq3-map-v4' (38).
- MIN_SAMPLES = 4 (39).
- MAX_PATTERNS = 24000 (41).
- Crédito: horizonte 4, peso de resultado 0.10, mezcla de crédito 0.75, inmediato 0.55, futuro 0.45 (44-48).
Firmas:
- factionSig() (131-184): turno, fase, estación, oro/comida/madera en buckets de 15, nG/nF/nW con Math.sign(f.income...) (campo muerto), conteo de unidades por tipo/tier, edificios, celdas/15, amenaza a capital, préstamo, primeros 3 tags, déficit.
- coarseBase() (360-393): turno 1-5/6-10/11-20/21-30/31+, estación, oro/comida [20,60,120,250], madera [15,40,90,180], unidades [1,3,6,12], celdas [4,8,16,30], pueblos+ciudades [1,2,4], bastiones [1,2,3], capThreat, déficit, préstamo.
- phaseBase(): PHearly/mid/late|S<season>.
- mapTag(): los 9 buckets del perfil.
- abstractFromArgs() (525-549): mv:, atk:, shoot:, siege:, chop:, fuse:, board:, raid:, bld:, rec:, loan, cargo:, bank:.
- sigsFor() cachea por startedAt:seed:turn:f.id:_aiActionSeq (397-419). _aiActionSeq sube una vez por aiPlay, no por acción.
Niveles de getBias() (934-966):
Nivel	Peso	Mínimo
full + historial concreto	1.00	3
coarse + historial abstracto	0.92	4
coarse + abstracto	0.75	6
phase + abstracto	0.58	8
map + abstracto	0.46	10
coarseBase + abstracto	0.34	8
phaseBase + abstracto	0.24	12
GLOBAL + abstracto	0.15	20
Se usa el primer nivel que tenga muestras suficientes. No se combinan niveles. El nivel map es el quinto; si existe un patrón coarse o phase aplicable, el mapa nunca se consulta. Con 318 patrones coarse y 544 phase en v4, es probable que muchos patrones de mapa queden tapados.
Conversión tasa → sesgo (654-656):
rate <= 0.5: bias = 0.6 + rate * 0.8
rate > 0.5:  bias = 1.0 + (rate - 0.5) * 1.6
Rango 0,6–1,8; 0,5 → 1,0.
Tasa efectiva (660-674):
rateWin = (wins+1)/(wins+losses+2) si total >= min
rateCredit = clamp01((credit/(n+2) + 1)/2) si n >= min
w = max(0.75, n/(n+4))
rate = rateWin*(1-w) + rateCredit*w
El crédito pesa como mínimo 75 %, aunque haya muchas partidas. El resultado final solo pesa 0,10 en el crédito (creditAdvantages, 714-716). Por tanto, el aprendizaje es sobre todo valor de posición a corto plazo, no victorias/derrotas.
Valor de posición (metricsAll, 557-634):
value = cells*1.0
      + units*1.5
      + tiers*0.35
      + towns*2.5
      + cities*5.0
      + bastions*4.0
      + camps*0.6
      + roads*0.25
      + gold*0.02
      + food*0.025
      + wood*0.02
      + income*0.4
      - unsupplied*0.8
      - capThreat*2.0
      - deficit*1.5
      - loanDebt
relativeValue = own − 0.5 * media de rivales vivos (638-646). El ingreso es bruto (HF.income), no neto; el upkeep no se resta. Las unidades suman 1,5 cada una aunque su mantenimiento sea alto.
Datos v4:
- 1.248 patrones.
- 264 de mapa.
- 8 secuencias de historial concreto.
- 318 agregados coarse.
- 544 agregados phase.
- 114 globales.
- 10.318 muestras de crédito.
- 5.795 victorias / 4.523 derrotas.
- 56 partidas.
- 33 prefijos de mapa.
- 2.801 acciones.
Elegibles según mínimos: 8 de historial, 135/318 coarse, 131/544 phase, 70/264 map, 32/114 global.
Distribución de sesgos de los patrones elegibles (p10 / mediana / p90):
- phase: 0,911 / 1,066 / 1,241.
- coarse: 0,909 / 1,161 / 1,214.
- map: 0,904 / 1,044 / 1,232.
- global: 0,930 / 0,995 / 1,178.
- historial: 0,905 / 0,954 / 1,168.
Sesgo medio por tipo de acción (media no ponderada por uso):
Acción	Patrones	Media	Positivos	Negativos
mv:	210	1,150	182	28
atk:	89	0,933	1	88
rec:	38	1,010	21	16
bld:	22	1,163	17	5
chop:	10	0,903	0	10
bank:	4	0,915	0	4
shoot:	3	0,892	0	3
La lectura: el paquete v4 aprendió a moverse más, construir algo más, y a atacar/talar/banquear/disparar menos. Pero son medias de patrones, no de decisiones; muchas quedan por debajo del mínimo o son tapadas por niveles superiores.
3. Peso real de cada factor en la decisión final
3.1 Jerarquía real
De mayor a menor influencia:
1. Restricciones duras y disponibilidad. HF.options decide qué acciones existen; canAttackFaction() veta guerras; los costes de reclutamiento/construcción y el espacio de HF.recruitScan/buildCells pueden eliminar opciones. Ningún sesgo aprendido puede crear una acción imposible.
2. Constantes grandes de puntuación. Ciudad +100, maravilla 130, takeover 95, raid hasta 198, retirada +75, guardia ±30/50, penalización de seguridad −90−8·now, exposición −55−5·dng.
3. Amenaza y supervivencia. dangerNow/elite pueden forzar retirada; holdScore y safetyPenalty son el principal freno a movimientos agresivos.
4. Distancia y expansión. +6 por hex hacia el objetivo, +6/+9 por tierra neutral, +9 por hex de Asedio hacia la ciudad, +3,2 por hex de convergencia ofensiva, +7 por hex de raid.
5. Sesgo aprendido. Multiplica la puntuación; típicamente 0,9–1,2; puede decidir empates, pero rara vez supera una diferencia de 50–100 puntos.
6. Plan de mapa. armyTarget influye en el reclutamiento a lo largo de varios turnos; expandBias solo en tierra neutral.
7. Niebla. Cero.
3.2 Tabla de pesos por factor
Factor	Dónde entra	Magnitud típica	Influencia real
Restricciones de opciones/costes/tratados	HF.options, canAttackFaction, HF.recruit, HF.build	Elimina opciones	Muy alta, puede anular cualquier score
Ataque a ciudad	scoreAttack +100	100–160 puntos	Dominante
Maravilla / takeover / raid	evalOption fijo	95–198	Muy alta si está disponible; sin aprendizaje
Retirada	scoreMove +75	+75–90	Muy alta
Seguridad letal	safetyPenalty	−90−8·now	Muy alta
Guardia / abandonar fortaleza	guard, scoreMove, holdScore	+6–30 / −3–50	Alta
Salidas / cerco	scoreMove	−34 / −9	Alta
Distancia al objetivo	scoreMove	±6 por hex	Moderada
Tierra neutral / recurso	scoreMove	+6/+9 ×expandBias	Moderada-baja
Ataque a unidad	scoreAttack	+16+7·tier (23–37)	Moderada
Bastión / pueblo / campamento	scoreAttack	+34/+30/+12	Moderada
Corte logístico	scoreAttack	cut*1.8	Alta si hay corte
Exposición tras ataque	scoreAttack	−12 o −55−5·dng	Alta
Disparo	scoreShoot	21–75	Moderada-alta
Asedio	scoreSiege	58–93	Alta contra ciudades
Tala	scoreChop	24–58	Moderada
holdScore	actUnit	0–32, −25	Umbral real
Sesgo aprendido	aiBiasFor	0,9–1,2 típico; 0,6–1,8 extremo	Baja-moderada; decide empates
expandBias	scoreMove/scoreAttack neutral	0,96–1,14	Baja (±4–14 % de 6–58 puntos)
armyTarget	recruit	Unos pocos units de objetivo	Moderada a macro
Upkeep	Solo vía netFood/netGold	Variable	Moderada, pero sin desglose
Economía rival	Solo diplomacia	Variable	Baja en el núcleo, media en diplomacia
Niebla	Ninguna	0	Nula
3.3 Cuánto puede cambiar el sesgo aprendido
El sesgo se aplica como multiplicador:
score_final = score_base * bias
Con bias 0,9–1,2:
- Una acción de 10 puntos cambia ±1–2 puntos.
- Una acción de 50 puntos cambia ±5–10 puntos.
- Una acción de 150 puntos cambia ±15–30 puntos.
Por eso el aprendizaje puede decidir entre dos opciones cercanas (por ejemplo, dos movimientos que difieren en 3–10 puntos), pero no suele cambiar un ataque a ciudad de 159 puntos por un movimiento de 6. El sesgo de ataque v4 (0,933) reduce la ciudad a ~148, todavía muy por encima de casi todo.
Inversión de signo en puntuaciones negativas: s *= bias también se aplica a scores negativos. Si un movimiento vale −20 y el aprendizaje le asigna un sesgo “bueno” de 1,2, pasa a −24 (peor); si le asigna 0,8, pasa a −16 (mejor). Es decir, en acciones negativas el signo del efecto se invierte respecto a la intención del modelo. actUnit suele filtrar las acciones negativas si hold >= 0, pero no siempre (por ejemplo, cuando hold también es negativo por amenaza letal).
3.4 Aprendizaje inerte o asimétrico
Estos son los puntos más importantes para entender el peso real:
 1. f.income está muerto. factionSig() lee f.income (js/ai-learning.js:140), pero en js/ no hay ninguna asignación a f.income; solo existe f.economy.income. Por tanto, nG/nF/nW quedan en 0. Las firmas más específicas no ven ingresos reales.
 2. metricsAll() premia ingreso bruto, no neto. m.income = inc.gold + inc.food + inc.wood (608) y suma income * 0.4 (627). No resta upkeep ni préstamos. Un ejército caro puede parecer bueno por el territorio que produce, aunque su neto sea negativo.
 3. getRecruitBias() solo funciona si es >1. if (recruitBias > 1.0 && maxNew < 4) maxNew++ (2231). Un sesgo negativo no reduce el reclutamiento. Además, se aplica después de los topes de comida/déficit, así que un sesgo positivo puede intentar una unidad extra por encima del tope (el motor aún puede rechazarla por coste).
 4. getBuildBias() solo funciona si es >1. Los umbrales bajan, pero un sesgo negativo no los sube. ARBOL y CAMPAMENTO se aprenden pero nunca se consultan. El sesgo de ciudad es inerte por richCity > 100.
 5. Las acciones fijas no pasan por el aprendizaje. wonder 130, takeover 95, raid hasta 198, trap 7, fire 22, pack_camp 5 se asignan directamente en evalOption() (1638-1642). El modelo no puede aprender a evitarlas.
 6. Los barcos y las compras del banco tampoco. scoreBoard() y shipNavScore() no llaman a aiBiasFor; manageBank() solo usa getLoanBias() para el préstamo de emergencia.
 7. El ataque a casilla neutral vacía no usa sesgo aprendido. scoreAttack() retorna antes de aiBiasFor (1477). Solo usa expandBias. El aprendizaje de ataque no influye en la expansión contra tierra vacía.
 8. El nivel map es el quinto de ocho. Si hay un patrón coarse o phase aplicable, el mapa no se consulta. Los 264 patrones de mapa pueden quedar tapados por agregados más generales.
 9. Solo hay 8 patrones de historial concreto. El modelo llamado “secuencial” es, en la práctica, un modelo de buckets de estado/fase/mapa. La secuencia de acciones apenas pesa.
10. El crédito domina el resultado. effectiveRate() mezcla como mínimo 75 % de crédito (CREDIT_BLEND = 0.75); el resultado final solo pesa 0,10. Es un aprendizaje de valor de posición, no de victoria.
3.5 Evidencia empírica
Los benchmarks registrados de la capa Fase 3/v4:
- 320 partidas pequeñas: 55 victorias vs 47 derrotas en partidas decididas (53,9 % de victorias). Territorio final +14,3 %; valor final +33,4 %. Diferencias pareadas: valor +28,85 (t=3,27); territorio +6,91 (t=3,89).
- 192 partidas pequeñas/grandes: 35 vs 31 (53,0 % de victorias en decididas). Territorio final +14,1 %; valor final +30,7 %. Pareadas: valor +43,41 (t=4,58); territorio +11,30 (t=4,84); unidades +1,08 (t=3,05).
- Sin errores de benchmark ni fallos internos.
Esto muestra que una capa de sesgos pequeños, aplicada durante 30–50 turnos, puede tener un efecto macro grande. Pero no aísla mapPlan del aprendizaje; el harness permite --mapPolicy=off para esa ablación, aunque en esta auditoría no se ejecutaron partidas nuevas.
4. Datos no usados o infrautilizados
4.1 Nunca leídos por el núcleo ai.js
- Niebla/visibilidad: fogMap, HF.visible, g.fog, aiNoFog (salvo etiqueta de reporte).
- Economía rival: f.gold/food/wood, f.economy.income/expenses/net, upkeep, déficit, préstamos, creditScore.
- Capital rival como objetivo o valor estratégico.
- Edificios rivales detallados: solo cuenta ciudad/pueblo/bastión/campamento; no lee carreteras, puertos, producción ni doctrinas.
- Tecnología/doctrinas rivales: solo PIKE_WALL y WALL_EMBRASURES.
- XP/veteranía, suministro, carga o retirada de unidades rivales.
- Caravanas, rutas comerciales, tradeBlocked.
- Tumbas, trampas, fuego, maravillas como estado estratégico; solo aparecen como opciones con score fijo.
- g.goal / g.mode: la IA no adapta su estrategia a objetivos de victoria distintos de conquista.
- Dificultad hard/brutal: no cambia la lógica; solo easy limita reclutamiento/construcción.
4.2 Leídos pero con peso mínimo o indirecto
- Upkeep propio: solo a través de netFood/netGold; no se lee el desglose ni el upkeep marginal.
- Ingreso bruto: se usa en mapPlan, sustainable y metricsAll; el neto no se usa en esas fórmulas.
- Poder enemigo agregado: powerByFaction se usa para stance y chooseEnemy; enemyPower se calcula y no se usa.
- attackers: se calcula en buildThreat() y no se consume.
- exposedCities: se calcula y no se usa.
- territoryTarget: se calcula y no se usa fuera de mapPlan.
- threat.shoot: solo sirve para marcar threatened y para safetyPenalty; no se usa para priorizar arqueros enemigos.
- Perfil de mapa: capDist, connectivity, nearWheat/Gold/Wood, sizeBucket no se usan directamente en mapPlan; solo en el tag de aprendizaje.
- Tormentas: solo naval; no afectan a unidades terrestres.
- Estación: usada en ingresos, movimiento naval y firmas; no en mapPlan.
- scarceRes: solo para puntuar asentamientos; no para banca ni para decisiones de recursos a largo plazo.
4.3 Leídos por UI/diplomacia, no por el núcleo
- Niebla: game.js y board.js.
- Economía rival: diplomacy.js para comercio/préstamos; no para atacar o defender.
- Rutas comerciales: diplomacia; no para saquear o bloquear.
- Tooltips, overlays, eventos: UI.
4.4 Riesgos de diseño detectados
 1. Asimetría de información: la IA ve todo el tablero; el jugador humano no. En hard/brutal no cambia nada: aiNoFog es una etiqueta.
 2. Modelo de combate interno aproximado: ignora veteranía, ambush y puentes; puede valorar mal ataques y amenazas.
 3. Amenaza como máximo, no suma: attackers sin usar; un enjambre de unidades débiles se subestima.
 4. Economía bruta: mapPlan/sustainable/metricsAll usan ingreso bruto; el upkeep solo aparece en los topes de neto. Esto puede producir ejércitos sobredimensionados y oscilaciones de reclutamiento.
 5. Reclutamiento sin coste marginal: no calcula el upkeep de la unidad concreta; usa /6 + 5 como aproximación.
 6. Banca estrecha: solo capital; no compara provincias ni rentabilidad futura.
 7. Sesgo de reclutamiento/construcción unilateral: solo premia, no penaliza; el sesgo positivo de reclutamiento puede saltarse topes de comida/déficit.
 8. Sesgo de ciudad inerte: el umbral 70 no se alcanza por richCity > 100.
 9. Aprendizaje ciego a ingresos/upkeep: f.income muerto; metricsAll bruto.
10. Nivel de mapa tapado: el mapa es el quinto nivel; los agregados coarse/phase suelen ganar.
11. Secuencia mínima: solo 8 patrones de historial; el “seq3” es casi un modelo de estado.
12. Objetivo de guerra miope: ciudad/asentamiento más cercano, no capital ni valor económico.
13. Sin guerra económica: no ataca caravanas, rutas ni la economía rival; solo corta suministro por topología.
14. Sin adaptación al objetivo de victoria: g.goal no se lee.
15. Snapshot obsoleto: ctx no se recalcula tras las acciones del turno; el segundo playUnits() puede usar amenazas/guardias antiguas.
5. Diagnóstico final
La IA de Hexfrontera no sufre de falta de información del tablero: ve todas las celdas, unidades y recursos, incluso a través de la niebla. Su problema es de miopía económica y estratégica:
- Lee bien el presente táctico (unidades, distancias, amenazas, guarniciones), pero lee mal la economía (upkeep, neto real, capital rival, rutas comerciales).
- Su motor principal son reglas hand-coded; el aprendizaje v4 es un ajuste fino que, en la práctica, mueve decisiones cercanas y no las grandes.
- El plan de mapa es un ajuste macro estrecho: sube el techo de ejército y sesga ligeramente la ocupación de tierra neutral, pero no dirige la guerra, la defensa ni la economía.
- El aprendizaje tiene tres problemas estructurales: firmas sin ingresos/upkeep, crédito basado en valor bruto y sesgos unilaterales/inertes en reclutamiento y construcción.
- Hay datos ya calculados por el motor que la IA simplemente ignora: upkeep desglosado, economía rival, capital rival, caravanas, rutas, tumbas, maravillas, XP/veteranía, suministro propio y objetivo de victoria.
Si el objetivo es que la IA “juegue mejor” sin reescribirla, los puntos de mayor retorno serían: leer el neto real y el upkeep marginal, permitir sesgos negativos en reclutamiento/construcción, corregir f.income y el sesgo de ciudad, usar attackers/exposedCities/territoryTarget, y dar peso estratégico a la capital y a la economía rival. Pero eso ya sería otra fase; esta auditoría es solo diagnóstica y no ha modificado código.
6. Anexo: mapa de evidencia
Función / bloque	Archivo:líneas
safePreview	js/ai.js:109-116
distField	js/ai.js:147-165
cellDefense, lethal, attackPowerOf	js/ai.js:290-343
buildThreat	js/ai.js:359-439
chooseEnemy	js/ai.js:470-502
buildGuardMap	js/ai.js:504-533
mapPlan	js/ai.js:600-646
analyze	js/ai.js:648-899
cutInfo	js/ai.js:919-973
navalPlan	js/ai.js:1053-1260
scoreMove	js/ai.js:1359-1453
scoreAttack	js/ai.js:1456-1521
scoreShoot / scoreSiege / scoreChop	js/ai.js:1523-1568
scoreBoard / scoreFuse / holdScore	js/ai.js:1570-1620
evalOption / actUnit	js/ai.js:1622-1696
playUnits	js/ai.js:1713-1738
macro	js/ai.js:1918-2086
manageBank	js/ai.js:2091-2134
wantedTypes / recruit	js/ai.js:2156-2292
playShips	js/ai.js:2366-2502
aiPlay	js/ai.js:2507-2531
aiReport (aiNoFog)	js/ai.js:2560-2582
Constantes de aprendizaje	js/ai-learning.js:37-48
factionSig	js/ai-learning.js:131-184
mapBase / mapProfile	js/ai-learning.js:226-354
coarseBase / sigsFor	js/ai-learning.js:360-419
Firmas de acción	js/ai-learning.js:435-549
metricsAll / relativeValue	js/ai-learning.js:557-648
rateToBias / effectiveRate	js/ai-learning.js:654-674
Crédito	js/ai-learning.js:678-718
getBias	js/ai-learning.js:934-966
actionRate	js/ai-learning.js:1035-1062
getRecruitBias / getBuildBias / getLoanBias	js/ai-learning.js:1064-1089
HF.aiBiasFor	js/ai-learning.js:1162-1166
HF.income / HF.preview	js/engine.js:739-768
unitDef / defenseAt / attackOf	js/engine.js:1377-1510
updateFog / HF.visible	js/engine.js:2569-2589
startTurn / settle	js/engine.js:1020-1355
endTurn	js/engine.js:2894-2923
Guard vacío de visibilidad	js/game.js:216
Tooltips/overlays con niebla	js/game.js:286-345
Caravanas con niebla	js/board.js:721-735
Tormentas con niebla	js/board.js:1010-1020
Unidades y mantenimiento	js/config.js:201-245
Constantes de IA	js/config.js:382-389
Capitales/recursos garantizados	js/mapgen.js:140-185
Amenaza diplomática	js/diplomacy.js:1462-1486
Préstamo/comercio	js/diplomacy.js:1522-1583
willingness	js/diplomacy.js:1427-1456
Guerra/diplomacia IA	js/diplomacy_ai.js:87-345
Conclusión de la auditoría: la IA está bien alimentada de información táctica y mal alimentada de información económica/estratégica; su comportamiento final está dominado por reglas y constantes, con el aprendizaje y el plan de mapa como capas de ajuste fino. No se ha modificado ningún archivo.