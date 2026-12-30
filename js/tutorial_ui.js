/**
 * Tutorial Sugerencias - Acciones de UI
 * 
 * Usa el sistema nativo de burbujas del juego (HF.bubbleAt) que renderiza en canvas
 * y persiste hasta que el jugador hace clic en el tablero.
 * Acciones:
 * - limpiar_resaltados
 * - resaltar_casilla
 * - mostrar_animacion
 * - crear_burbuja (usa HF.bubbleAt nativo)
 * - ocultar_burbuja (usa HF.clearTutorialBubbles nativo)
 */

(function () {
    'use strict';

    const HF = window.HF || (window.HF = {});

    // ============================================
    // ESTADO UI
    // ============================================
    let highlightedCells = new Set();
    let animationElements = [];

    // ============================================
    // HELPERS
    // ============================================
    function getBoard() {
        return HF.cur ? HF.cur().board : null;
    }

    function getGameState() {
        return HF.cur ? HF.cur().g : null;
    }

    function resolveCellId(payload, key, flowPayload) {
        const val = payload[key];
        if (!val) return -1;
        
        if (val === 'AUTO_SELECTED') {
            return HF.tutorialSelectedCell ?? -1;
        }
        if (val === 'AUTO_CAPITAL') {
            // Capital city cell for bank suggestions (fallback to campamento if no city)
            const g = getGameState();
            if (g && g.f && g.f[0]) {
                let capital = -1;
                for (let i = 0; i < g.cells.length; i++) {
                    const c = g.cells[i];
                    if (c && c.b === HF.B?.CIUDAD && c.cap && c.o === 0) return i;
                    if (capital === -1 && c && c.b === HF.B?.CAMPAMENTO && c.o === 0) capital = i;
                }
                if (capital >= 0) return capital;
            }
            return -1;
        }
        if (val === 'AUTO_SPAWN') {
            return flowPayload.casilla_spawn_id ?? flowPayload.casilla_id ?? -1;
        }
        if (val === 'AUTO_TRIGO') {
            return flowPayload.casilla_trigo_id ?? -1;
        }
        if (val === 'AUTO_ORO') {
            return flowPayload.casilla_oro_id ?? -1;
        }
        if (val === 'AUTO_MADERA') {
            return flowPayload.casilla_madera_id ?? -1;
        }
        if (val === 'AUTO_ATTACK_TARGET') {
            return flowPayload.objetivo_id ?? -1;
        }
        if (val === 'AUTO_SUPPORT_UNIT') {
            return flowPayload.apoyo_id ?? -1;
        }
        if (val === 'AUTO_ENEMY_ON_RESOURCE') {
            return flowPayload.unidad_enemiga_id ?? -1;
        }
        if (val === 'AUTO_KEY_POSITION') {
            return flowPayload.unidad_id ?? -1;
        }
        if (val === 'AUTO_VETERAN_UNIT') {
            return flowPayload.unidad_id ?? -1;
        }
        if (val === 'AUTO_CITY_SPOT') {
            return flowPayload.casilla_id ?? -1;
        }
        if (val === 'AUTO_BASTION_SPOT') {
            return flowPayload.casilla_id ?? -1;
        }
        if (val === 'AUTO_ISOLATED_RESOURCE') {
            return flowPayload.recurso_id ?? -1;
        }
        if (val === 'AUTO_BLOCKING_TREE') {
            return flowPayload.arbol_id ?? -1;
        }
        if (val === 'AUTO_BLOCKING_UNIT') {
            return flowPayload.bloqueador_id ?? -1;
        }
        if (val === 'AUTO_FOG_CELL') {
            return flowPayload.casilla_niebla_id ?? -1;
        }
        if (val === 'AUTO_DANGER_UNIT') {
            return flowPayload.unidad_en_peligro_id ?? -1;
        }
        if (val === 'AUTO_ENEMY_SHIP') {
            return flowPayload.barco_enemigo_id ?? -1;
        }
        if (val === 'AUTO_UNCOVERED_COAST') {
            return flowPayload.costa_id ?? -1;
        }
        
        if (Array.isArray(val)) return val;
        return Number(val);
    }

    function resolveCellIds(payload, flowPayload) {
        const ids = [];
        const val = payload.casilla_ids;
        if (!val) return ids;
        
        if (val === 'AUTO') {
            const keys = ['casilla_id', 'casilla_spawn_id', 'casilla_trigo_id', 'casilla_oro_id', 'casilla_madera_id',
                         'objetivo_id', 'apoyo_id', 'unidad_enemiga_id', 'unidad_id', 'recurso_id', 
                         'arbol_id', 'bloqueador_id', 'casilla_niebla_id', 'unidad_en_peligro_id',
                         'barco_enemigo_id', 'costa_id', 'enemigo_adyacente_id', 'amenaza_id'];
            for (const k of keys) {
                if (flowPayload[k] !== undefined) {
                    ids.push(flowPayload[k]);
                }
            }
            return ids;
        }
        
        if (Array.isArray(val)) {
            return val.map(v => resolveCellId({ [key]: v }, key, flowPayload));
        }
        
        const resolved = resolveCellId(payload, 'casilla_ids', flowPayload);
        if (resolved >= 0) ids.push(resolved);
        return ids;
    }

    // ============================================
    // ACCIONES UI
    // ============================================

    const UI_ACTIONS = {};

    // 1. limpiar_resaltados
    UI_ACTIONS.limpiar_resaltados = function (payload, flowPayload) {
        console.log('[tutorial:UI] limpiar_resaltados');
        const board = getBoard();
        if (!board) return;
        
        for (const idx of highlightedCells) {
            board.over.delete(idx);
        }
        highlightedCells.clear();
        board.draw();
    };

    // 2. resaltar_casilla
    UI_ACTIONS.resaltar_casilla = function (payload, flowPayload) {
        console.log('[tutorial:UI] resaltar_casilla', payload, 'flowPayload keys:', Object.keys(flowPayload || {}));
        const board = getBoard();
        if (!board) return;
        
        const cellIds = resolveCellIds(payload, flowPayload);
        console.log('[tutorial:UI] resaltar_casilla: resolved cellIds =', cellIds);
        if (cellIds.length === 0) { console.log('[tutorial:UI] resaltar_casilla: no cellIds resolved'); return; }
        
        for (const idx of cellIds) {
            if (idx >= 0 && idx < board.cells.length) {
                board.over.set(idx, {
                    fill: 'rgba(245, 185, 66, 0.45)',
                    stroke: '#F5B942',
                    lineWidth: 3
                });
                highlightedCells.add(idx);
            }
        }
        board.draw();
    };

    // 3. mostrar_animacion
    UI_ACTIONS.mostrar_animacion = function (payload, flowPayload) {
        console.log('[tutorial:UI] mostrar_animacion', payload);
        const board = getBoard();
        const g = getGameState();
        if (!board || !g) return;
        
        const fromId = resolveCellId(payload, 'from_id', flowPayload);
        const toId = resolveCellId(payload, 'to_id', flowPayload);
        
        if (fromId < 0 || toId < 0) return;
        
        const fromCell = board.cells[fromId];
        const toCell = board.cells[toId];
        if (!fromCell || !toCell) return;
        
        const svg = board.svg;
        if (!svg) { console.log('[tutorial:UI] mostrar_animacion: no svg'); return; }
        
        const fromPt = { x: fromCell.cx, y: fromCell.cy };
        const toPt = { x: toCell.cx, y: toCell.cy };
        
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', fromPt.x);
        line.setAttribute('y1', fromPt.y);
        line.setAttribute('x2', fromPt.x);
        line.setAttribute('y2', fromPt.y);
        line.setAttribute('stroke', '#F5B942');
        line.setAttribute('stroke-width', '3');
        line.setAttribute('stroke-dasharray', '8,4');
        line.setAttribute('opacity', '0.8');
        line.classList.add('tutorial-animation-line');
        svg.appendChild(line);
        
        const angle = Math.atan2(toPt.y - fromPt.y, toPt.x - fromPt.x);
        const arrowSize = 12;
        const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        const ax = toPt.x;
        const ay = toPt.y;
        arrow.setAttribute('points', 
            `${ax},${ay} ` +
            `${ax - arrowSize * Math.cos(angle - Math.PI/6)},${ay - arrowSize * Math.sin(angle - Math.PI/6)} ` +
            `${ax - arrowSize * Math.cos(angle + Math.PI/6)},${ay - arrowSize * Math.sin(angle + Math.PI/6)}`
        );
        arrow.setAttribute('fill', '#F5B942');
        arrow.classList.add('tutorial-animation-arrow');
        svg.appendChild(arrow);
        
        animationElements.push(line, arrow);
        
        const duration = 600;
        const startTime = performance.now();
        
        function animateLine(time) {
            const elapsed = time - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const eased = 1 - Math.pow(1 - progress, 3);
            
            const curX = fromPt.x + (toPt.x - fromPt.x) * eased;
            const curY = fromPt.y + (toPt.y - fromPt.y) * eased;
            
            line.setAttribute('x2', curX);
            line.setAttribute('y2', curY);
            
            if (progress < 1) {
                requestAnimationFrame(animateLine);
            } else {
                setTimeout(() => {
                    let fadeOut = 1;
                    const fadeDuration = 500;
                    const fadeStart = performance.now();
                    
                    function fade(time) {
                        const elapsed = time - fadeStart;
                        fadeOut = 1 - Math.min(elapsed / fadeDuration, 1);
                        line.setAttribute('opacity', fadeOut * 0.8);
                        arrow.setAttribute('opacity', fadeOut);
                        if (fadeOut > 0) {
                            requestAnimationFrame(fade);
                        } else {
                            line.remove();
                            arrow.remove();
                            animationElements = animationElements.filter(el => el !== line && el !== arrow);
                        }
                    }
                    requestAnimationFrame(fade);
                }, 2000);
            }
        }
        requestAnimationFrame(animateLine);
    };

    // 4. crear_burbuja - USA SISTEMA NATIVO HF.bubbleAt
    UI_ACTIONS.crear_burbuja = function (payload, flowPayload) {
        console.log('[tutorial:UI] crear_burbuja called', {payload, flowPayloadKeys: Object.keys(flowPayload || {})});
        
        const g = getGameState();
        if (!g) { console.log('[tutorial:UI] crear_burbuja: no game state'); return; }
        
        // Resolver texto (i18n)
        let texto = payload.texto;
        if (!texto && payload.texto_key) {
            if (typeof HF.t === 'function') {
                texto = HF.t(payload.texto_key) || payload.texto_key;
            } else {
                texto = payload.texto_key;
            }
        }
        // Interpolación de cifras reales del payload: {clave} -> valor.
        if (texto && flowPayload) {
            texto = String(texto).replace(/\{(\w+)\}/g, (m0, k) =>
                flowPayload[k] !== undefined ? String(flowPayload[k]) : m0);
        }
        console.log('[tutorial:UI] crear_burbuja: texto resolved =', texto);
        if (!texto) { console.log('[tutorial:UI] crear_burbuja: no texto'); return; }
        
        // Resolver casilla para posicionar
        let casillaId = payload.casilla_id;
        if (casillaId === undefined && flowPayload) {
            const keys = ['casilla_id', 'casilla_spawn_id', 'casilla_trigo_id', 'casilla_oro_id', 'casilla_madera_id',
                         'objetivo_id', 'apoyo_id', 'unidad_enemiga_id', 'unidad_id', 'recurso_id', 
                         'arbol_id', 'bloqueador_id', 'casilla_niebla_id', 'unidad_en_peligro_id'];
            for (const k of keys) {
                if (flowPayload[k] !== undefined) {
                    casillaId = flowPayload[k];
                    console.log('[tutorial:UI] crear_burbuja: found casillaId from', k, '=', casillaId);
                    break;
                }
            }
        }
        
        console.log('[tutorial:UI] crear_burbuja: calling HF.bubbleAt at cell', casillaId, 'text:', texto);
        
        // USAR SISTEMA NATIVO - burbuja persistente en canvas
        // Usamos setTimeout(0) para que la burbuja se dibuje después de que el
        // clic del jugador termine de procesarse (el board la borra en su listener click).
        const crearBurbuja = () => {
            if (typeof HF.bubbleAt === 'function' && casillaId !== undefined && casillaId >= 0) {
                HF.bubbleAt(g, casillaId, texto, 'tutorial', 999);
            } else if (typeof HF.bubbleAt === 'function') {
                // Fallback: mostrar en centro del mapa si no hay casilla válida
                const board = getBoard();
                if (board) {
                    for (let i = 0; i < g.cells.length; i++) {
                        const c = g.cells[i];
                        if (c && c.o === 0 && HF.visible(g, i)) {
                            HF.bubbleAt(g, i, texto, 'tutorial', 999);
                            break;
                        }
                    }
                }
            } else {
                console.warn('[tutorial:UI] HF.bubbleAt not available');
            }
        };
        setTimeout(crearBurbuja, 0);
    };

    // 5. ocultar_burbuja - USA SISTEMA NATIVO HF.clearTutorialBubbles
    UI_ACTIONS.ocultar_burbuja = function (payload, flowPayload) {
        console.log('[tutorial:UI] ocultar_burbuja');
        if (typeof HF.clearTutorialBubbles === 'function') {
            HF.clearTutorialBubbles();
        }
    };

    // ============================================
    // LIMPIEZA COMPLETA
    // ============================================
    function clearAll() {
        UI_ACTIONS.ocultar_burbuja({}, {});
        UI_ACTIONS.limpiar_resaltados({}, {});
        for (const el of animationElements) {
            if (el && el.parentNode) el.remove();
        }
        animationElements = [];
    }

    // ============================================
    // EJECUTOR DE SECUENCIA DE ACCIONES
    // ============================================
    function executeActions(actions, flowPayload) {
        console.log('[tutorial:UI] executeActions', actions.map(a => a.accion_id), 'flowPayload keys:', Object.keys(flowPayload || {}));
        for (const action of actions) {
            console.log('[tutorial:UI] executing', action.accion_id, 'orden:', action.orden, 'params:', action.parametros);
            const fn = UI_ACTIONS[action.accion_id];
            if (fn) {
                try {
                    fn(action.parametros || {}, flowPayload);
                } catch (e) {
                    console.warn('[tutorial_ui] Error ejecutando', action.accion_id, ':', e);
                }
            } else {
                console.warn('[tutorial_ui] Acción no implementada:', action.accion_id);
            }
        }
    }

    // ============================================
    // API PÚBLICA
    // ============================================
    HF.tutorialUI = {
        executeActions,
        clearAll,
        actions: UI_ACTIONS,
        getHighlightedCells: () => Array.from(highlightedCells),
    };

    HF.tutorialSetSelectedCell = function(idx) {
        HF.tutorialSelectedCell = idx;
    };

})();