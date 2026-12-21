(function () {
  const T = HF.T;
  const RES = HF.RES;
  const B = HF.B;
  const P = 0;

  // ============================================
  // ESTADO EN MEMORIA - Se carga una vez al iniciar partida
  // No se consulta SQL en cada clic
  // ============================================
  let REGLAS_ACTIVAS = [];      // Lista de reglas cargadas desde SQL
  let ESTADO_JUGADOR = null;    // Estado actual del jugador en memoria
  let SUGERENCIA_ACTIVA = false; // Interruptor global (showIntroCrawl)

  // ============================================
  // FUNCIONES DE EVALUACIÓN DE CONDICIONES (37 condiciones)
  // Cada condición es una función pura que recibe (g, estado) y devuelve bool
  // ============================================
  const CONDICIONES = {
    // 1
    'unidad_seleccionada_y_puede_mover': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      const c = g.cells[sel];
      return c && c.u && c.u.owner === P && c.u.mv > 0;
    },
    // 2
    'siguiente_unidad_libre': (g, estado) => {
      if (!estado) return false;
      return estado.unidades_sin_mover > 0;
    },
    // 3
    'movimiento_a_casilla': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      return true; // El destino válido se verifica al ejecutar
    },
    // 4
    'unidad_bloqueando_frente': (g, estado) => {
      // Unidad propia que bloquea paso o recurso de otra
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner === P && c.u.mv > 0) {
          // Ver si hay casilla propia adyacente con recurso o unidad enemiga
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) {
              if (o.res && o.res !== RES.NINGUNO) return true;
              if (o.u && o.u.owner !== P && o.u.owner !== -1) return true;
            }
          }
        }
      }
      return false;
    },
    // 5
    'casilla_en_niebla': (g, estado) => {
      // Nieblas completas: fogMap[i] === 0
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && g.fogMap && g.fogMap[i] === 0) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 6
    'unidad_en_zona_peligro': (g, estado) => {
      // Unidad expuesta a ataque rival en el siguiente turno
      // Simplificado: unidad propia adyacente a casilla con unidad enemiga
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner === P && c.u.mv > 0) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.u && o.u.owner !== P && o.u.owner !== -1 && Math.abs(i - j) === 1) {
              return true;
            }
          }
        }
      }
      return false;
    },
    // 7
    'casilla_trigo_libre': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.res === RES.TRIGO && c.o === -1 && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 8
    'casilla_oro_libre': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.res === RES.ORO && c.o === -1 && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 9
    'casilla_madera_libre': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.res === RES.MADERA && c.o === -1 && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 10
    'casilla_arbol_libre': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.b === B.ARBOL && c.o === -1 && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 11
    'arbol_bloqueando_recurso_propio': (g, estado) => {
      if (!estado || estado.arboles_bloqueando_recurso_propio <= 0) return false;
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.b === B.ARBOL && c.o === P && c.res && c.res !== RES.NINGUNO) return true;
      }
      return false;
    },
    // 12
    'recursos_suficientes_para_bastion': (g, estado) => {
      const f = g.f && g.f[P];
      if (!f || !f.stock) return false;
      const s = f.stock;
      return (s.gold || 0) >= 10 && (s.trigo || 0) >= 5 && (s.madera || 0) >= 5;
    },
    // 13
    'recursos_suficientes_para_ciudad': (g, estado) => {
      const f = g.f && g.f[P];
      if (!f || !f.stock) return false;
      const s = f.stock;
      return (s.gold || 0) >= 20 && (s.trigo || 0) >= 10 && (s.madera || 0) >= 10;
    },
    // 14
    'recursos_suficientes_para_camino': (g, estado) => {
      const f = g.f && g.f[P];
      if (!f || !f.stock) return false;
      const s = f.stock;
      return (s.gold || 0) >= 5 && (s.trigo || 0) >= 2;
    },
    // 15
    'casilla_elegible_ciudad': (g, estado) => {
      // Simplificado: buscar casilla propia sin edificio adyacente a otra propia
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && !c.b && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && o.b && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 16
    'casilla_elegible_camino': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && !c.b && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 17
    'recurso_propio_aislado_sin_camino': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.res && c.res !== RES.NINGUNO && !c.b) {
          // Ver si no tiene camino adyacente
          let tieneCamino = false;
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && o.b === B.CAMINO && Math.abs(i - j) === 1) {
              tieneCamino = true;
              break;
            }
          }
          if (!tieneCamino) return true;
        }
      }
      return false;
    },
    // 18
    'casilla_adyacente_a_frontera_propia': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && !c.b && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o !== P && o.o !== -1 && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 19
    'recursos_suficientes_para_infanteria': (g, estado) => {
      const f = g.f && g.f[P];
      if (!f || !f.stock) return false;
      const s = f.stock;
      return (s.gold || 0) >= 5 && (s.trigo || 0) >= 5;
    },
    // 20
    'recursos_suficientes_para_arquero': (g, estado) => {
      const f = g.f && g.f[P];
      if (!f || !f.stock) return false;
      const s = f.stock;
      return (s.gold || 0) >= 8 && (s.trigo || 0) >= 8;
    },
    // 21
    'casilla_disponible_crear_unidad': (g, estado) => {
      // Casilla propia sin unidad cerca de asentamiento
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && !c.b && !c.u) {
          for (let j = 0; j < g.cells.length; j++) {
            const o = g.cells[j];
            if (o && o.o === P && o.b && Math.abs(i - j) === 1) return true;
          }
        }
      }
      return false;
    },
    // 22
    'recurso_principal_cubierto_recluta': (g, estado) => {
      // Simplificado: hay recurso propio disponible
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.res && c.res !== RES.NINGUNO && !c.b) return true;
      }
      return false;
    },
    // 23
    'deficit_trigo_en_provincia': (g, estado) => {
      // Simplificado: hay menos trigo del necesario
      let trigo = 0;
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.res === RES.TRIGO) trigo++;
      }
      return trigo < 3;
    },
    // 24
    'deficit_oro_en_provincia': (g, estado) => {
      let oro = 0;
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.res === RES.ORO) oro++;
      }
      return oro < 3;
    },
    // 25
    'deficit_madera_en_provincia': (g, estado) => {
      let madera = 0;
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.res === RES.MADERA) madera++;
      }
      return madera < 3;
    },
    // 26
    'puerto_existente': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.b === B.CAMPAMENTO && c.o === P && c.t === T.RIO) return true;
      }
      return false;
    },
    // 27
    'barco_enemigo_visible_en_agua': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner !== P && c.u.owner !== -1 && c.u.type === 'ENG' && c.u.type === 'ENG') {
          // Simplificado: busca barco enemigo
          return true;
        }
      }
      return false;
    },
    // 28
    'costa_sin_cobertura_naval': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.o === P && c.t === T.RIO && !c.u) return true;
      }
      return false;
    },
    // 29
    'contacto_enemigo': (g, estado) => {
      if (!estado) return false;
      return estado.contacto_enemigo === true;
    },
    // 30
    'enemigo_en_rango_ataque': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      const c = g.cells[sel];
      if (!c || !c.u || c.u.owner !== P || c.u.at <= 0) return false;
      for (let j = 0; j < g.cells.length; j++) {
        const o = g.cells[j];
        if (o && o.u && o.u.owner !== P && o.u.owner !== -1 && Math.abs(i - j) === 1) return true;
      }
      return false;
    },
    // 31
    'hp_objetivo_menor_o_igual_dano': (g, estado) => {
      // Simplificado: hay enemigo con vida baja
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner !== P && c.u.owner !== -1) return true;
      }
      return false;
    },
    // 32
    'unidad_aliada_adyacente_objetivo': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      const c = g.cells[sel];
      if (!c || !c.u || c.u.owner !== P) return false;
      for (let j = 0; j < g.cells.length; j++) {
        const o = g.cells[j];
        if (o && o.u && o.u.owner === P && o.u.owner !== c.u.owner && Math.abs(sel - j) === 1) return true;
      }
      return false;
    },
    // 33
    'objetivo_enemigo_asedio_o_rango': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      const c = g.cells[sel];
      if (!c || !c.u || c.u.owner !== P) return false;
      for (let j = 0; j < g.cells.length; j++) {
        const o = g.cells[j];
        if (o && o.u && o.u.owner !== P && o.u.owner !== -1 && Math.abs(sel - j) === 1) return true;
      }
      return false;
    },
    // 34
    'unidad_propia_con_bono_terreno': (g, estado) => {
      const sel = HF.getSelectedCell ? HF.getSelectedCell() : -1;
      if (sel < 0) return false;
      const c = g.cells[sel];
      if (!c || !c.u || c.u.owner !== P) return false;
      return c.t === T.COLINA || c.t === T.MONTANA;
    },
    // 35
    'unidad_rival_en_casilla_recurso': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner !== P && c.u.owner !== -1 && c.res && c.res !== RES.NINGUNO) return true;
      }
      return false;
    },
    // 36
    'unidad_defensora_en_casilla_clave': (g, estado) => {
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c && c.u && c.u.owner === P && (c.res && c.res !== RES.NINGUNO)) return true;
      }
      return false;
    },
    // 37
    'unidad_veterana_puede_evolucionar': (g, estado) => {
      if (!estado) return false;
      return estado.unidades_veteranas_evolucionables > 0;
    }
  };

  // ============================================
  // CARGA DE REGLAS DESDE SQL (una sola vez al iniciar)
  // ============================================
  let REGLAS_CARGADAS = false;

  async function cargarReglasDesdeSupabase() {
    if (REGLAS_CARGADAS) return;
    try {
      // Aquí se haría la llamada a Supabase para obtener las reglas
      // Por ahora, las reglas se insertan directamente en el SQL
      REGLAS_CARGADAS = true;
    } catch (e) {
      console.warn('[tutorial_sugerencias] No se pudieron cargar reglas:', e);
    }
  }

  // ============================================
  // EVALUACIÓN DE REGLAS
  // ============================================
  function obtenerSugerencia(g, estado) {
    if (!REGLAS_CARGADAS) return null;

    for (const regla of REGLAS_ACTIVAS) {
      const condicion = CONDICIONES[regla.condicion_tipo];
      if (!condicion) continue;

      try {
        if (condicion(g, estado)) {
          return {
            accion: regla.accion_id,
            parametros: regla.accion_parametros || {},
            texto: regla.instruccion_texto,
            prioridad: regla.prioridad
          };
        }
      } catch (e) {
        console.warn('[tutorial_sugerencias] Error evaluando regla:', regla.nombre, e);
      }
    }
    return null;
  }

  // ============================================
  // RENDERIZADO DE SUGERENCIA (UI)
  // ============================================
  let BURBUJA_ACTUAL = null;
  let RESALTADOS_ACTIVOS = [];

  function mostrarBurbuja(texto, casillaIdx) {
    ocultarBurbuja();
    if (!casillaIdx && casillaIdx !== 0) return;

    const g = HF.cur ? HF.cur().g : null;
    if (!g) return;

    const b = HF.cur ? HF.cur().board : null;
    if (!b) return;

    const c = g.cells[casillaIdx];
    if (!c) return;

    const burbuja = document.createElement('div');
    burbuja.id = 'hf-tutorial-burbuja';
    burbuja.style.cssText = `
      position: fixed;
      top: 60px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(20, 30, 50, 0.95);
      border: 2px solid #F5B942;
      color: #F5B942;
      padding: 8px 14px;
      border-radius: 6px;
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
      font-weight: 700;
      z-index: 1500;
      pointer-events: none;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0,0,0,0.4);
    `;
    burbuja.textContent = texto;
    document.body.appendChild(burbuja);
    BURBUJA_ACTUAL = burbuja;

    // Resaltar casilla si corresponde
    if (casillaIdx >= 0) {
      const cell = b.cells[casillaIdx];
      if (cell) {
        b.over.set(casillaIdx, {
          fill: 'rgba(245,185,66,.45)',
          stroke: '#F5B942'
        });
        b.draw();
        RESALTADOS_ACTIVOS.push(casillaIdx);
      }
    }
  }

  function ocultarBurbuja() {
    if (BURBUJA_ACTUAL) {
      BURBUJA_ACTUAL.remove();
      BURBUJA_ACTUAL = null;
    }
    limpiarResaltados();
  }

  function limpiarResaltados() {
    const b = HF.cur ? HF.cur().board : null;
    if (!b) return;
    for (const idx of RESALTADOS_ACTIVOS) {
      b.over.delete(idx);
    }
    RESALTADOS_ACTIVOS = [];
    b.draw();
  }

  // ============================================
  // FUNCIÓN PRINCIPAL: Evaluar y mostrar sugerencia
  // Se llama cada vez que el jugador hace una acción
  // ============================================
  function evaluarYMostrarSugerencia(g, estadoJugador) {
    if (!SUGERENCIA_ACTIVA) return;
    if (!g || !estadoJugador) return;

    const sugerencia = obtenerSugerencia(g, estadoJugador);
    if (!sugerencia) {
      ocultarBurbuja();
      return;
    }

    // Ejecutar acción de UI
    if (sugerencia.accion === 'mover_unidad') {
      // La burbuja ya se muestra con el texto
      // El resaltado de casilla se hace si hay parámetros
      if (sugerencia.parametros && sugerencia.parametros.destino_id !== undefined) {
        // Ya se resalta en mostrarBurbuja
      }
    }

    mostrarBurbuja(sugerencia.texto, sugerencia.parametros && sugerencia.parametros.casilla_id !== undefined ? sugerencia.parametros.casilla_id : -1);
  }

  // ============================================
  // API PÚBLICA
  // ============================================
  HF.tutorialSugerencias = {
    cargarReglas: cargarReglasDesdeSupabase,
    activar: () => { SUGERENCIA_ACTIVA = true; },
    desactivar: () => { SUGERENCIA_ACTIVA = false; ocultarBurbuja(); },
    evaluar: evaluarYMostrarSugerencia,
    limpiar: ocultarBurbuja
  };

})();
