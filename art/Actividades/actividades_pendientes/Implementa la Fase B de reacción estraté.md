Implementa la Fase B de reacción estratégica en `js/ai.js` apoyándote en `ctx.metrics` (Fase A), sin alterar los tests existentes ni romper las reglas de sostenibilidad económica ni los invariantes acordados:
- `mapPlan()` army target actúa como piso, no como tope rígido.
- `expandBias` acelera cuando va por detrás del objetivo/ritmo territorial sin anular la defensa ni los bias aprendidos v4 (salvo al defender).
- El tope de ejército por "sin enemigos elegidos" solo aplica cuando no quedan rivales vivos; las treguas diplomáticas no deben congelar el reclutamiento.
- Mantén intactos los campos y reportes de Fase A (`ctx.metrics` y `HF.aiReport()`).

### Reglas de actuación (Fase B) a integrar con moderación y guardas económicas:
1. **Ritmo urbano realista (ventana T7 → T9 y posterior):**
   - No fuerces de forma artificial ni en déficit una ciudad en el T7 si aún falta economía; considera el T7 como punto de control de preparación y el **T9** como hito objetivo realista para la primera ciudad nueva (y ~1–2/turno después solo cuando haya recursos y `netFood > 0 && netGold > 0`, respetando reservas mínimas de `macro()`).
   - Si el ritmo urbano va retrasado y la economía está sana (`netFood > 0 && netGold > 0` con colchón), prioriza fundar ciudad/asentamiento en casillas con **trigo → madera/oro** por encima de reclutamiento extra no urgente.
2. **Ritmo de expansión en apertura (`opening` / pre-contacto):**
   - Cuando `landGainTurn < expectedLandGain` (o `gapLand` es negativo) y no haya amenaza letal inmediata ni déficit crítico, aumenta moderadamente la inclinación a ganar casillas útiles priorizando **trigo → oro/madera → árboles → vacías**, evitando movimientos sin ganancia o mal cubiertos.
3. **Contacto, brecha y control de gasto (`contact` / `push` / ir por detrás):**
   - Si el rival lleva ventaja territorial/productiva o en fase de `contact`/`push`, prioriza cerrar brechas defensivas, cortar líneas/territorio enemigo y evitar que `ownArmyUpkeep` / `ownArmyCost` crezca sin control frente al rival o deje los balances netos en negativo.
   - En defensa/línea, favorece sostener posiciones duras con estructuras/bastiones y unidades económicas cuando convenga ahorrar, concentrando fuerza y apoyo de arqueros en puntos de ruptura o flancos abiertos para avanzar en territorio enemigo.

### Validación obligatoria:
- Verifica que la IA no entre en bucles de déficit ni rompa las reglas de sostenibilidad.
- Ejecuta los tests de IA (`ai_strategy_test.js`, `ai_learning_test.js`, `ai_benchmark_test.js`), `npm test` (confirmando que solo persisten las 9 fallas preexistentes) y una corrida de benchmark comparativa (`small`, `medium`, `large`) frente a la línea base de Fase A, reportando en español qué cambió, qué métricas mejoraron y si hubo algún efecto adverso.
