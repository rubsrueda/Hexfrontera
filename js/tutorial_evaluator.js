/**
 * Tutorial Sugerencias - Evaluador Core con Memoización
 * 
 * Motor de sugerencias guiado por datos para Federati.
 * - Predicados atómicos (37 condiciones) sobre estado real del tablero (g)
 * - Memoización por stateVersion para evitar recálculos en cada clic
 * - Flujos ejecutados por prioridad ascendente
 * - Cero consultas SQL en tiempo real
 */

(function () {
    'use strict';

    // ============================================
    // CONSTANTES Y REFERENCIAS AL MOTOR
    // ============================================
    const HF = window.HF || (window.HF = {});
    const G = window.G || {};

    // Se poblarán cuando engine.js cargue
    let T, B, RES, UNITS, CFG;
    function bindEngine() {
        if (HF.T && HF.B && HF.RES) {
            T = HF.T; B = HF.B; RES = HF.RES; UNITS = HF.UNITS; CFG = HF.CFG;
            return true;
        }
        return false;
    }

    // ============================================
    // ESTADO DE MEMOIZACIÓN
    // ============================================
    let stateVersion = 0;
    let conditionCache = new Map();  // key: `${condId}:${stateVersion}` -> { result, payload }
    let flowCache = new Map();       // key: `flows:${stateVersion}` -> [{flow, matched, payload}]

    // Incrementar versión al mutar tablero o cambiar turno
    function bumpStateVersion() {
        stateVersion++;
        conditionCache.clear();
        flowCache.clear();
    }

    // Hook para invalidar cache - llamar desde engine.js tras mutaciones
    HF.tutorialInvalidateCache = bumpStateVersion;

    // ============================================
    // HELPERS DE ACCESO AL ESTADO
    // ============================================
    function getPlayerFaction(g) {
        // Jugador humano = asiento del cliente (0 en local, g.mySeat en online)
        return g.f && (g.mySeat != null ? g.f[g.mySeat] : g.f[0]);
    }

    function getSelectedCell(g) {
        // La selección vive en game.js -> st.sel
        // Exponemos un getter que el game.js puede setear
        return HF.tutorialSelectedCell ?? -1;
    }

    function setSelectedCell(idx) {
        HF.tutorialSelectedCell = idx;
    }

    function getGrid(g) {
        // Use the same pattern as engine.js line 59: g._grid || (g._grid = HF.makeGrid(g.R))
        if (!g._grid && HF.makeGrid && g.R) {
            g._grid = HF.makeGrid(g.R);
        }
        const grid = g._grid;
        return grid;
    }

    function hexDist(g, a, b) {
        return HF.hexDist ? HF.hexDist(g.cells[a], g.cells[b]) : 999;
    }

    function isRoad(cell) {
        return cell && cell.b === B.CAMINO;
    }

    function isSettle(b) {
        return b === B.CAMPAMENTO || b === B.PUEBLO || b === B.BASTION || b === B.CIUDAD;
    }

    function isWater(cell) {
        return cell && (cell.t === T.RIO || cell.t === T.MAR);
    }

    // ============================================
    // FUNCIONES EVALUADORAS (37 PREDICADOS ATÓMICOS)
    // Cada una devuelve: { ok: boolean, payload: {...} }
    // ============================================

    const CONDITIONS = {};

    // 1. unidad_seleccionada_y_puede_mover
    CONDITIONS.unidad_seleccionada_y_puede_mover = (g) => {
        const sel = getSelectedCell(g);
        console.log('[cond] unidad_seleccionada_y_puede_mover: sel =', sel);
        if (sel < 0) return { ok: false, payload: { reason: 'no_selection' } };
        const c = g.cells[sel];
        console.log('[cond] unidad_seleccionada_y_puede_mover: c =', c ? { o: c.o, u: !!c.u, b: c.b } : null);
        if (!c || !c.u || c.u.owner !== 0) return { ok: false, payload: { reason: 'invalid_cell' } };
        const u = c.u;
        const opts = HF.options ? HF.options(g, sel) : new Map();
        console.log('[cond] unidad_seleccionada_y_puede_mover: u.mv =', u.mv, 'opts.size =', opts.size);
        const canMove = u.mv > 0 && opts.size > 0;
        return { ok: canMove, payload: canMove ? { unidad_id: sel, destinos: Array.from(opts.keys()) } : { reason: u.mv <= 0 ? 'no_mv' : 'no_opts' } };
    };

    // 2. siguiente_unidad_libre
    CONDITIONS.siguiente_unidad_libre = (g) => {
        let count = 0;
        let firstId = -1;
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.u && c.u.owner === 0 && c.u.mv > 0) {
                count++;
                if (firstId === -1) firstId = i;
            }
        }
        return { ok: count > 0, payload: { unidades_sin_mover: count, primera_unidad_id: firstId } };
    };

    // 3. movimiento_a_casilla
    CONDITIONS.movimiento_a_casilla = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        const moveTargets = Array.from(opts.entries()).filter(([_, v]) => v.k === 'move').map(([k]) => k);
        return { ok: moveTargets.length > 0, payload: { destinos_validos: moveTargets } };
    };

    // 4. unidad_bloqueando_frente
    CONDITIONS.unidad_bloqueando_frente = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || !c.u || c.u.owner !== 0 || c.u.mv <= 0) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (!o) continue;
                if (o.o === 0 && o.res && o.res !== RES.NINGUNO && !o.u) {
                    return { ok: true, payload: { bloqueador_id: i, recurso_bloqueado_id: j, recurso: o.res } };
                }
                if (o.u && o.u.owner !== 0 && o.u.owner !== -1) {
                    return { ok: true, payload: { bloqueador_id: i, enemigo_adyacente_id: j } };
                }
            }
        }
        return { ok: false };
    };

    // 5. casilla_en_niebla
    CONDITIONS.casilla_en_niebla = (g) => {
        if (!g.fogMap) return { ok: false };
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            if (g.fogMap[i] === 0) {
                for (const j of gr.nb[i] || []) {
                    const o = g.cells[j];
                    if (o && o.o === 0) {
                        return { ok: true, payload: { casilla_niebla_id: i, adyacente_a: j } };
                    }
                }
            }
        }
        return { ok: false };
    };

    // 6. unidad_en_zona_peligro
    CONDITIONS.unidad_en_zona_peligro = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || !c.u || c.u.owner !== 0 || c.u.mv <= 0) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.u && o.u.owner !== 0 && o.u.owner !== -1) {
                    return { ok: true, payload: { unidad_en_peligro_id: i, amenaza_id: j, tipo_amenaza: o.u.type } };
                }
            }
        }
        return { ok: false };
    };

    // 7. casilla_trigo_libre
    CONDITIONS.casilla_trigo_libre = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();

        for (const [targetId, opt] of opts) {
            const c = g.cells[targetId];
            // Acepta 'move' (celda vacía) o 'chop' (celda con árbol + recurso)
            if (c && c.res === RES.TRIGO && !c.u && (opt.k === 'move' || opt.k === 'chop')) {
                return { ok: true, payload: { casilla_trigo_id: targetId, unidad_origen_id: sel } };
            }
        }
        // Si no encontró en opciones de HF.options, buscar en rango de movimiento
        const base = g.cells[sel];
        if (base && base.u) {
            const moveRange = (UNITS && UNITS[base.u.type] && UNITS[base.u.type].move) || 2;
            for (let i = 0; i < g.cells.length; i++) {
                const c = g.cells[i];
                if (!c || c.res !== RES.TRIGO || c.u || c.o === 0) continue;
                const d = HF.hexDist ? HF.hexDist(base, c) : 999;
                if (d <= moveRange) {
                    return { ok: true, payload: { casilla_trigo_id: i, unidad_origen_id: sel } };
                }
            }
        }
        console.log('[tutorial:cond:07] No reachable trigo found');
        return { ok: false };
    };

    // 8. casilla_oro_libre
    CONDITIONS.casilla_oro_libre = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();

        for (const [targetId, opt] of opts) {
            const c = g.cells[targetId];
            if (c && c.res === RES.ORO && !c.u && (opt.k === 'move' || opt.k === 'chop')) {
                return { ok: true, payload: { casilla_oro_id: targetId, unidad_origen_id: sel } };
            }
        }
        // Si no encontró en opciones de HF.options, buscar en rango de movimiento
        const base = g.cells[sel];
        if (base && base.u) {
            const moveRange = (UNITS && UNITS[base.u.type] && UNITS[base.u.type].move) || 2;
            for (let i = 0; i < g.cells.length; i++) {
                const c = g.cells[i];
                if (!c || c.res !== RES.ORO || c.u || c.o === 0) continue;
                const d = HF.hexDist ? HF.hexDist(base, c) : 999;
                if (d <= moveRange) {
                    return { ok: true, payload: { casilla_oro_id: i, unidad_origen_id: sel } };
                }
            }
        }
        console.log('[tutorial:cond:08] No reachable oro found');
        return { ok: false };
    };

    // 9. casilla_madera_libre
    CONDITIONS.casilla_madera_libre = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        for (const [targetId, opt] of opts) {
            const c = g.cells[targetId];
            if (c && c.res === RES.MADERA && !c.u && (opt.k === 'move' || opt.k === 'chop')) {
                return { ok: true, payload: { casilla_madera_id: targetId, unidad_origen_id: sel } };
            }
        }
        // Si no encontró en opciones de HF.options, buscar en rango de movimiento
        const base = g.cells[sel];
        if (base && base.u) {
            const moveRange = (UNITS && UNITS[base.u.type] && UNITS[base.u.type].move) || 2;
            for (let i = 0; i < g.cells.length; i++) {
                const c = g.cells[i];
                if (!c || c.res !== RES.MADERA || c.u || c.o === 0) continue;
                const d = HF.hexDist ? HF.hexDist(base, c) : 999;
                if (d <= moveRange) {
                    return { ok: true, payload: { casilla_madera_id: i, unidad_origen_id: sel } };
                }
            }
        }
        console.log('[tutorial:cond:09] No reachable madera found');
        return { ok: false };
    };

    // 10. casilla_arbol_libre
    CONDITIONS.casilla_arbol_libre = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.b !== B.ARBOL || c.o !== -1 || c.u) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0 && o.u && o.u.mv > 0) {
                    return { ok: true, payload: { casilla_arbol_id: i, unidad_origen_id: j } };
                }
            }
        }
        return { ok: false };
    };

    // 11. arbol_bloqueando_recurso_propio
    CONDITIONS.arbol_bloqueando_recurso_propio = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.b !== B.ARBOL || c.o !== 0) continue;
            if (c.res && c.res !== RES.NINGUNO) {
                return { ok: true, payload: { arbol_id: i, recurso_bloqueado: c.res } };
            }
            const gr = getGrid(g);
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0 && o.res && o.res !== RES.NINGUNO && !isRoad(o)) {
                    return { ok: true, payload: { arbol_id: i, recurso_adyacente_id: j, recurso: o.res } };
                }
            }
        }
        return { ok: false };
    };

    // 12. recursos_suficientes_para_bastion
    CONDITIONS.recursos_suficientes_para_bastion = (g) => {
        const f = getPlayerFaction(g);
        if (!f || !f.stock) return { ok: false };
        const cost = HF.BCOST?.[B.BASTION] || { gold: 10, food: 5, wood: 5 };
        const ok = (f.gold || 0) >= cost.gold && (f.food || 0) >= cost.food && (f.wood || 0) >= cost.wood;
        return { ok, payload: ok ? { oro: f.gold, trigo: f.food, madera: f.wood, coste: cost } : { faltante: { oro: Math.max(0, cost.gold - (f.gold||0)), trigo: Math.max(0, cost.food - (f.food||0)), madera: Math.max(0, cost.wood - (f.wood||0)) } } };
    };

    // 13. recursos_suficientes_para_ciudad
    CONDITIONS.recursos_suficientes_para_ciudad = (g) => {
        const f = getPlayerFaction(g);
        if (!f || !f.stock) return { ok: false };
        const cost = HF.BCOST?.[B.CIUDAD] || { gold: 20, food: 10, wood: 10 };
        const ok = (f.gold || 0) >= cost.gold && (f.food || 0) >= cost.food && (f.wood || 0) >= cost.wood;
        return { ok, payload: ok ? { oro: f.gold, trigo: f.food, madera: f.wood, coste: cost } : { faltante: { oro: Math.max(0, cost.gold - (f.gold||0)), trigo: Math.max(0, cost.food - (f.food||0)), madera: Math.max(0, cost.wood - (f.wood||0)) } } };
    };

    // 14. recursos_suficientes_para_camino
    CONDITIONS.recursos_suficientes_para_camino = (g) => {
        const f = getPlayerFaction(g);
        if (!f || !f.stock) return { ok: false };
        const cost = HF.BCOST?.[B.CAMINO] || { gold: 5, food: 2, wood: 0 };
        const ok = (f.gold || 0) >= cost.gold && (f.food || 0) >= cost.food;
        return { ok, payload: ok ? { oro: f.gold, trigo: f.food, coste: cost } : { faltante: { oro: Math.max(0, cost.gold - (f.gold||0)), trigo: Math.max(0, cost.food - (f.food||0)) } } };
    };

    // 15. casilla_elegible_ciudad
    CONDITIONS.casilla_elegible_ciudad = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || c.b || c.u) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0 && isSettle(o.b)) {
                    const prov = HF.provOf ? HF.provOf(g, { id: 0 }, c) : null;
                    if (prov) {
                        const capital = HF.getProvinceCapital ? HF.getProvinceCapital(g, { id: 0 }, prov) : null;
                        if (capital && capital.b === B.CAMPAMENTO && capital !== c) continue;
                    }
                    return { ok: true, payload: { casilla_id: i, adyacente_a: j, edificio_adyacente: o.b } };
                }
            }
        }
        return { ok: false };
    };

    // 16. casilla_elegible_camino
    CONDITIONS.casilla_elegible_camino = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || c.b || c.u) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0) {
                    return { ok: true, payload: { casilla_id: i, conecta_con: j } };
                }
            }
        }
        return { ok: false };
    };

    // 17. recurso_propio_aislado_sin_camino
    CONDITIONS.recurso_propio_aislado_sin_camino = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || !c.res || c.res === RES.NINGUNO || c.b) continue;
            let tieneCamino = false;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0 && isRoad(o)) { tieneCamino = true; break; }
            }
            if (!tieneCamino) {
                return { ok: true, payload: { recurso_id: i, recurso: c.res } };
            }
        }
        return { ok: false };
    };

    // 18. casilla_adyacente_a_frontera_propia
    CONDITIONS.casilla_adyacente_a_frontera_propia = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || c.b || c.u) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o !== 0 && o.o !== -1) {
                    return { ok: true, payload: { casilla_id: i, frontera_con: o.o, casilla_frontera: j } };
                }
            }
        }
        return { ok: false };
    };

    // 19. recursos_suficientes_para_infanteria
    CONDITIONS.recursos_suficientes_para_infanteria = (g) => {
        const f = getPlayerFaction(g);
        console.log('[cond] recursos_suficientes_para_infanteria: f.gold', f?.gold, 'f.food', f?.food, 'f.wood', f?.wood);
        if (!f || !f.stock) return { ok: false };
        const cost = UNITS?.INF?.cost || { gold: 5, food: 5 };
        const ok = (f.gold || 0) >= cost.gold && (f.food || 0) >= cost.food;
        console.log('[cond] recursos_suficientes_para_infanteria: ok =', ok, 'cost.gold', cost.gold, 'cost.food', cost.food);
        return { ok, payload: ok ? { oro: f.gold, trigo: f.food, coste: cost } : { faltante: { oro: Math.max(0, cost.gold - (f.gold||0)), trigo: Math.max(0, cost.food - (f.food||0)) } } };
    };

    // 20. recursos_suficientes_para_arquero
    CONDITIONS.recursos_suficientes_para_arquero = (g) => {
        const f = getPlayerFaction(g);
        if (!f || !f.stock) return { ok: false };
        const cost = UNITS?.ARC?.cost || { gold: 8, food: 8 };
        const ok = (f.gold || 0) >= cost.gold && (f.food || 0) >= cost.food;
        return { ok, payload: ok ? { oro: f.gold, trigo: f.food, coste: cost } : { faltante: { oro: Math.max(0, cost.gold - (f.gold||0)), trigo: Math.max(0, cost.food - (f.food||0)) } } };
    };

    // 21. casilla_disponible_crear_unidad
    CONDITIONS.casilla_disponible_crear_unidad = (g) => {
        // Ensure game state is valid
        if (!g || !g.cells) return { ok: false };
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || c.b || c.u) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o === 0 && isSettle(o.b)) {
                    return { ok: true, payload: { casilla_spawn_id: i, edificio_origen_id: j, edificio_tipo: o.b } };
                }
            }
        }
        return { ok: false };
    };

    // 22. recurso_principal_cubierto_recluta
    CONDITIONS.recurso_principal_cubierto_recluta = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.o === 0 && c.res && c.res !== RES.NINGUNO && isSettle(c.b)) {
                return { ok: true, payload: { recurso_id: i, recurso: c.res, edificio: c.b } };
            }
        }
        return { ok: false };
    };

    // 23. deficit_trigo_en_provincia
    CONDITIONS.deficit_trigo_en_provincia = (g) => {
        const f = getPlayerFaction(g);
        if (!f) return { ok: false };
        const provs = HF.provinces ? HF.provinces(g, f) : [];
        for (const prov of provs) {
            let trigo = 0;
            for (const idx of prov.cells || []) {
                const c = g.cells[idx];
                if (c && c.o === 0 && c.res === RES.TRIGO) trigo++;
            }
            if (trigo < 3) {
                return { ok: true, payload: { provincia: prov.comp || prov.id, trigo_actual: trigo, umbral: 3 } };
            }
        }
        return { ok: false };
    };

    // 24. deficit_oro_en_provincia
    CONDITIONS.deficit_oro_en_provincia = (g) => {
        const f = getPlayerFaction(g);
        if (!f) return { ok: false };
        const provs = HF.provinces ? HF.provinces(g, f) : [];
        for (const prov of provs) {
            let oro = 0;
            for (const idx of prov.cells || []) {
                const c = g.cells[idx];
                if (c && c.o === 0 && c.res === RES.ORO) oro++;
            }
            if (oro < 3) {
                return { ok: true, payload: { provincia: prov.comp || prov.id, oro_actual: oro, umbral: 3 } };
            }
        }
        return { ok: false };
    };

    // 25. deficit_madera_en_provincia
    CONDITIONS.deficit_madera_en_provincia = (g) => {
        const f = getPlayerFaction(g);
        if (!f) return { ok: false };
        const provs = HF.provinces ? HF.provinces(g, f) : [];
        for (const prov of provs) {
            let madera = 0;
            for (const idx of prov.cells || []) {
                const c = g.cells[idx];
                if (c && c.o === 0 && c.res === RES.MADERA) madera++;
            }
            if (madera < 3) {
                return { ok: true, payload: { provincia: prov.comp || prov.id, madera_actual: madera, umbral: 3 } };
            }
        }
        return { ok: false };
    };

    // 25b. produce_trigo - jugador produce trigo (tiene al menos 1 casilla propia con trigo)
    CONDITIONS.produce_trigo = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.o === 0 && c.res === RES.TRIGO) {
                return { ok: true, payload: { casilla_trigo_id: i } };
            }
        }
        return { ok: false };
    };

    // 25c. produce_oro - jugador produce oro
    CONDITIONS.produce_oro = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.o === 0 && c.res === RES.ORO) {
                return { ok: true, payload: { casilla_oro_id: i } };
            }
        }
        return { ok: false };
    };

    // 25d. produce_madera - jugador produce madera
    CONDITIONS.produce_madera = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.o === 0 && c.res === RES.MADERA) {
                return { ok: true, payload: { casilla_madera_id: i } };
            }
        }
        return { ok: false };
    };

    // 26. puerto_existente
    CONDITIONS.puerto_existente = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.b === B.CAMPAMENTO && c.o === 0 && c.t === T.RIO) {
                return { ok: true, payload: { puerto_id: i } };
            }
        }
        return { ok: false };
    };

    // 27. barco_enemigo_visible_en_agua
    CONDITIONS.barco_enemigo_visible_en_agua = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.u && c.u.owner !== 0 && c.u.owner !== -1 && c.u.type === 'BAR' && isWater(c)) {
                if (!g.fogMap || g.fogMap[i] > 0) {
                    return { ok: true, payload: { barco_enemigo_id: i, owner: c.u.owner } };
                }
            }
        }
        return { ok: false };
    };

    // 28. costa_sin_cobertura_naval
    CONDITIONS.costa_sin_cobertura_naval = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0 || c.t !== T.RIO) continue;
            let tieneBarco = false;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.u && o.u.owner === 0 && o.u.type === 'BAR') { tieneBarco = true; break; }
            }
            if (!tieneBarco) {
                return { ok: true, payload: { costa_id: i } };
            }
        }
        return { ok: false };
    };

    // 29. contacto_enemigo
    CONDITIONS.contacto_enemigo = (g) => {
        const gr = getGrid(g);
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || c.o !== 0) continue;
            for (const j of gr.nb[i] || []) {
                const o = g.cells[j];
                if (o && o.o !== 0 && o.o !== -1) {
                    return { ok: true, payload: { propia_id: i, enemiga_id: j, owner_enemigo: o.o } };
                }
                if (o && o.u && o.u.owner !== 0 && o.u.owner !== -1) {
                    return { ok: true, payload: { propia_id: i, unidad_enemiga_id: j, owner_enemigo: o.u.owner } };
                }
            }
        }
        return { ok: false };
    };

    // 30. enemigo_en_rango_ataque
    CONDITIONS.enemigo_en_rango_ataque = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const c = g.cells[sel];
        if (!c || !c.u || c.u.owner !== 0 || !c.u.at) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        for (const [targetId, opt] of opts) {
            if ((opt.k === 'atk' || opt.k === 'shoot' || opt.k === 'siege') && opt.ok) {
                return { ok: true, payload: { unidad_atacante_id: sel, objetivo_id: targetId, tipo_accion: opt.k, danio: opt.A, defensa: opt.D } };
            }
        }
        return { ok: false };
    };

    // 31. hp_objetivo_menor_o_igual_dano
    CONDITIONS.hp_objetivo_menor_o_igual_dano = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const c = g.cells[sel];
        if (!c || !c.u || c.u.owner !== 0 || !c.u.at) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        for (const [targetId, opt] of opts) {
            if ((opt.k === 'atk' || opt.k === 'shoot' || opt.k === 'siege') && opt.ok) {
                const target = g.cells[targetId];
                if (target && target.u && target.u.hp <= opt.A) {
                    return { ok: true, payload: { objetivo_id: targetId, hp_objetivo: target.u.hp, danio_estimado: opt.A, eliminara: true } };
                }
            }
        }
        return { ok: false };
    };

    // 32. unidad_aliada_adyacente_objetivo
    CONDITIONS.unidad_aliada_adyacente_objetivo = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const c = g.cells[sel];
        if (!c || !c.u || c.u.owner !== 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        for (const [targetId, opt] of opts) {
            if ((opt.k === 'atk' || opt.k === 'shoot') && opt.ok) {
                const target = g.cells[targetId];
                if (!target || !target.u) continue;
                const gr = getGrid(g);
                for (const j of gr.nb[targetId] || []) {
                    const adj = g.cells[j];
                    if (adj && adj.u && adj.u.owner === 0 && j !== sel) {
                        return { ok: true, payload: { objetivo_id: targetId, apoyo_id: j, tipo_apoyo: adj.u.type } };
                    }
                }
            }
        }
        return { ok: false };
    };

    // 33. objetivo_enemigo_asedio_o_rango
    CONDITIONS.objetivo_enemigo_asedio_o_rango = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const c = g.cells[sel];
        if (!c || !c.u || c.u.owner !== 0) return { ok: false };
        const opts = HF.options ? HF.options(g, sel) : new Map();
        for (const [targetId, opt] of opts) {
            if (opt.k === 'atk' && opt.ok) {
                const target = g.cells[targetId];
                if (target && target.u && (target.u.type === 'SIE' || target.u.type === 'ARC')) {
                    return { ok: true, payload: { objetivo_id: targetId, tipo_objetivo: target.u.type } };
                }
            }
        }
        return { ok: false };
    };

    // 34. unidad_propia_con_bono_terreno
    CONDITIONS.unidad_propia_con_bono_terreno = (g) => {
        const sel = getSelectedCell(g);
        if (sel < 0) return { ok: false };
        const c = g.cells[sel];
        if (!c || !c.u || c.u.owner !== 0) return { ok: false };
        const bono = c.t === T.COLINA ? 'colina' : (c.t === T.MONTANA ? 'montana' : null);
        if (bono) {
            return { ok: true, payload: { unidad_id: sel, terreno: c.t, bono_tipo: bono } };
        }
        return { ok: false };
    };

    // 35. unidad_rival_en_casilla_recurso
    CONDITIONS.unidad_rival_en_casilla_recurso = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.u && c.u.owner !== 0 && c.u.owner !== -1 && c.res && c.res !== RES.NINGUNO) {
                return { ok: true, payload: { unidad_enemiga_id: i, recurso: c.res, owner: c.u.owner } };
            }
        }
        return { ok: false };
    };

    // 36. unidad_defensora_en_casilla_clave
    CONDITIONS.unidad_defensora_en_casilla_clave = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (!c || !c.u || c.u.owner !== 0) continue;
            const esClave = (c.res && c.res !== RES.NINGUNO) || c.cap || (c.b && isSettle(c.b));
            if (esClave) {
                return { ok: true, payload: { unidad_id: i, tipo_casilla: c.res ? 'recurso' : (c.cap ? 'capital' : 'asentamiento'), recurso: c.res, edificio: c.b } };
            }
        }
        return { ok: false };
    };

    // 37. unidad_veterana_puede_evolucionar
    CONDITIONS.unidad_veterana_puede_evolucionar = (g) => {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.u && c.u.owner === 0 && c.u.tier && c.u.tier >= 3 && c.u.xp && c.u.xp >= (c.u.tier * 100)) {
                return { ok: true, payload: { unidad_id: i, tier_actual: c.u.tier, xp: c.u.xp, siguiente_tier: c.u.tier + 1 } };
            }
        }
        return { ok: false };
    };

    // ============================================
    // BANCA / DEUDA (crisis económica como flujos dinámicos)
    // La tesis: lo escaso se vende caro; la deuda financia el crecimiento.
    // ============================================
    function seatOf(g) { return g.mySeat != null ? g.mySeat : 0; }
    function capitalIdx(g, seat) {
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            if (c && c.cap && c.o === seat && c.b === B.CIUDAD) return i;
        }
        return -1;
    }

    // 38. escasez_madera_sin_produccion: ingreso de madera 0 con oro positivo
    // y una casilla de madera ajena alcanzable/cercana que tomar.
    CONDITIONS.escasez_madera_sin_produccion = (g) => {
        const seat = seatOf(g), f = getPlayerFaction(g);
        if (!f || g.over) return { ok: false };
        const inc = HF.income ? HF.income(g, f, null) : null;
        if (!inc || inc.wood > 0 || inc.gold <= 0) return { ok: false };
        const cap = capitalIdx(g, seat);
        const reach = new Set();
        for (const c of g.cells) {
            if (c && c.u && c.u.owner === seat && HF.options) {
                try { for (const i of HF.options(g, c.i).keys()) reach.add(i); } catch (e) {}
            }
        }
        let best = -1, bestD = 1e9;
        for (const c of g.cells) {
            if (!c || c.res !== RES.MADERA || c.o === seat) continue;
            const d = (reach.has(c.i) ? 0 : 100) + (cap >= 0 ? hexDist(g, cap, c.i) : 0);
            if (d < bestD) { bestD = d; best = c.i; }
        }
        if (best < 0) return { ok: false };
        return { ok: true, payload: { casilla_madera_id: best, ingreso_oro: inc.gold,
            ingreso_comida: inc.food, ingreso_madera: 0, capital_id: cap } };
    };

    // 39. banca_madera_ratio_favorable: la banca paga >=3 oro por madera
    // (escasez) y hay madera en stock para vender en la capital.
    CONDITIONS.banca_madera_ratio_favorable = (g) => {
        const seat = seatOf(g), f = getPlayerFaction(g);
        if (!f || g.over || !HF.bankQuote) return { ok: false };
        const cap = capitalIdx(g, seat);
        if (cap < 0) return { ok: false };
        const q = HF.bankQuote(g, f, 'wood');
        if (!q || q.rate < 3) return { ok: false };
        const stock = HF.stockFor ? HF.stockFor(g, f, null) : { wood: f.wood || 0 };
        const vende = Math.min(10, stock.wood || 0);
        if (vende < 1) return { ok: false };
        const quote = HF.bankTradeQuote ? HF.bankTradeQuote(g, f, 'wood', 'gold', vende) : null;
        const recibe = quote ? quote.getQty : Math.floor(vende * q.rate);
        if (recibe < 1) return { ok: false };
        return { ok: true, payload: { capital_id: cap, ratio_madera: Math.round(q.rate * 10) / 10,
            vende_madera: vende, recibe_oro: recibe,
            ingreso_madera: q.inc.wood, ingreso_oro: q.inc.gold, stock_madera: stock.wood } };
    };

    // 40. oro_bajo_emprestito_disponible: oro en stock por debajo del importe
    // del empréstito, sin deuda activa y con capital donde pedirlo.
    CONDITIONS.oro_bajo_emprestito_disponible = (g) => {
        const seat = seatOf(g), f = getPlayerFaction(g);
        if (!f || g.over) return { ok: false };
        if (f.loan && f.loan.turns > 0) return { ok: false };
        const cap = capitalIdx(g, seat);
        if (cap < 0) return { ok: false };
        const terms = (CFG && CFG.loan) || { amount: 50, perTurn: 6, turns: 10 };
        const stock = HF.stockFor ? HF.stockFor(g, f, null) : { gold: f.gold || 0 };
        if ((stock.gold || 0) >= terms.amount) return { ok: false };
        return { ok: true, payload: { capital_id: cap, oro_stock: stock.gold || 0,
            prestamo_importe: terms.amount, prestamo_coste_turno: terms.perTurn,
            prestamo_turnos: terms.turns, prestamo_total: terms.perTurn * terms.turns } };
    };

    // ============================================
    // EVALUADOR CON MEMOIZACIÓN
    // ============================================
    function evalCondition(condId, g) {
        const key = `${condId}:${stateVersion}`;
        if (conditionCache.has(key)) {
            const cached = conditionCache.get(key);
            if (!cached.ok) console.log('[tutorial:eval] CACHE HIT:', condId, '->', cached);
            return cached;
        }

        const fn = CONDITIONS[condId];
        if (!fn) {
            const result = { ok: false, payload: { error: `Condición no implementada: ${condId}` } };
            conditionCache.set(key, result);
            console.log('[tutorial:eval] MISSING:', condId, '->', result);
            return result;
        }

        try {
            const result = fn(g);
            conditionCache.set(key, result);
            if (!result.ok) console.log('[tutorial:eval]', condId, '->', result);
            return result;
        } catch (e) {
            console.warn('Error evaluando', condId, ':', e);
            const result = { ok: false, payload: { error: e.message } };
            conditionCache.set(key, result);
            return result;
        }
    }

    // ============================================
    // EJECUCIÓN DE FLUJOS
    // ============================================
    function evalFlow(flow, g) {
        const payloads = {};
        for (const cond of flow.condiciones) {
            const result = evalCondition(cond.condicion_id, g);
            const expected = cond.esperado !== false;
            if (result.ok !== expected) {
                console.log('[tutorial:flow]', flow.codigo_flujo, 'check', cond.condicion_id, '(esperado=' + expected + ') -> ok=' + result.ok);
                console.log('[tutorial:flow]', flow.codigo_flujo, 'FALLÓ en', cond.condicion_id);
                return { matched: false, payload: null };
            }
            if (result.payload) {
                Object.assign(payloads, result.payload);
            }
        }
        return { matched: true, payload: payloads };
    }

    function evalAllFlows(flows, g) {
        const key = `flows:${stateVersion}`;
        if (flowCache.has(key)) return flowCache.get(key);

        const results = [];
        for (const flow of flows) {
            if (!flow.activa) continue;
            const evalResult = evalFlow(flow, g);
            if (evalResult.matched) {
                results.push({ flow, ...evalResult });
            }
        }
        results.sort((a, b) => a.flow.prioridad - b.flow.prioridad);

        flowCache.set(key, results);
        return results;
    }

    // ============================================
    // API PÚBLICA
    // ============================================
    HF.tutorialEvaluator = {
        init: function() {
            if (!bindEngine()) {
                setTimeout(() => HF.tutorialEvaluator.init(), 50);
                return;
            }
        },
        invalidate: bumpStateVersion,
        getStateVersion: () => stateVersion,
        setSelectedCell,
        getSelectedCell: () => HF.tutorialSelectedCell,
        evalCondition,
        evalFlow,
        evalAllFlows,
        CONDITIONS,
    };

    if (typeof HF !== 'undefined' && HF.T) {
        HF.tutorialEvaluator.init();
    } else {
        const checkReady = setInterval(() => {
            if (HF.T) {
                clearInterval(checkReady);
                HF.tutorialEvaluator.init();
            }
        }, 50);
    }

})();